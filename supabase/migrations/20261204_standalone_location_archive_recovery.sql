-- QRoute: standalone stop / terminal archive recovery
--
-- Extends the existing Route Management archive system without changing the
-- public.manage_transit_record wrapper or the route archive table structure.
--
-- Design:
--   * Existing route archives continue to use route_archive_operations and
--     route_archive_location_snapshots.
--   * Standalone stop/terminal soft-delete transitions receive their own full
--     before/after operation record in route_management_internal.
--   * Route archival sets a transaction-local guard while archiving exclusive
--     locations, preventing duplicate standalone snapshots.
--   * The same route/route_stops advisory lock is acquired before point
--     is_deleted updates, so route membership writes and archive operations
--     remain serialized.
--   * Restoration requires an exact archived-row match. It restores lifecycle
--     fields only and preserves every other field.
--   * An already-restored row can be reconciled only when it exactly matches
--     the original full-row snapshot.
--   * Internal snapshot data remains inaccessible directly to API roles.
--
-- Run once in the intended Supabase project as the database owner.

BEGIN;

-- -----------------------------------------------------------------------------
-- Preflight: preserve and extend the installed route archive mechanism.
-- -----------------------------------------------------------------------------
DO $preflight$
BEGIN
    IF to_regclass('route_management_internal.route_archive_operations') IS NULL
       OR to_regclass('route_management_internal.route_archive_location_snapshots') IS NULL
    THEN
        RAISE EXCEPTION
            'Existing route archive tables are missing. Apply the route archive capture migration first.';
    END IF;

    IF to_regprocedure('route_management_internal.capture_route_archive()') IS NULL
       OR to_regprocedure('route_management_internal.lock_route_management_mutations()') IS NULL
    THEN
        RAISE EXCEPTION
            'Existing route archive / mutation-lock functions are missing. No changes were applied.';
    END IF;

    IF to_regclass('public.routes') IS NULL
       OR to_regclass('public.route_stops') IS NULL
       OR to_regclass('public.stops') IS NULL
       OR to_regclass('public.terminals') IS NULL
       OR to_regclass('public.user_roles') IS NULL
    THEN
        RAISE EXCEPTION
            'Required QRoute Route Management tables are missing. No changes were applied.';
    END IF;
END;
$preflight$;

-- -----------------------------------------------------------------------------
-- 1. Dedicated operation record for a standalone stop or terminal archive.
--    This is intentionally separate from route_archive_operations because a
--    standalone point does not belong to a route archive operation.
-- -----------------------------------------------------------------------------
CREATE TABLE route_management_internal.route_archive_standalone_location_operations (
    standalone_archive_operation_id uuid PRIMARY KEY
        DEFAULT pg_catalog.gen_random_uuid(),

    snapshot_version smallint NOT NULL DEFAULT 1,

    entity_type text NOT NULL,
    entity_id bigint NOT NULL,

    archived_by uuid NULL,
    archived_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),

    original_row jsonb NOT NULL,
    archived_row jsonb NOT NULL,

    restored_by uuid NULL,
    restored_at timestamptz NULL,
    restoration_result jsonb NULL,

    CONSTRAINT route_archive_standalone_location_snapshot_version_check
        CHECK (snapshot_version = 1),

    CONSTRAINT route_archive_standalone_location_entity_type_check
        CHECK (entity_type IN ('stop', 'terminal')),

    CONSTRAINT route_archive_standalone_location_entity_id_check
        CHECK (entity_id > 0),

    CONSTRAINT route_archive_standalone_location_original_row_check
        CHECK (pg_catalog.jsonb_typeof(original_row) = 'object'),

    CONSTRAINT route_archive_standalone_location_archived_row_check
        CHECK (pg_catalog.jsonb_typeof(archived_row) = 'object'),

    CONSTRAINT route_archive_standalone_location_restoration_result_check
        CHECK (
            restoration_result IS NULL
            OR pg_catalog.jsonb_typeof(restoration_result) = 'object'
        ),

    CONSTRAINT route_archive_standalone_location_restore_pair_check
        CHECK ((restored_by IS NULL) = (restored_at IS NULL))
);

CREATE UNIQUE INDEX route_archive_one_open_standalone_location_operation
    ON route_management_internal.route_archive_standalone_location_operations
       (entity_type, entity_id)
    WHERE restored_at IS NULL;

CREATE INDEX route_archive_standalone_location_history_idx
    ON route_management_internal.route_archive_standalone_location_operations
       (entity_type, entity_id, archived_at DESC);

ALTER TABLE route_management_internal.route_archive_standalone_location_operations
    ENABLE ROW LEVEL SECURITY;

-- No direct access for API roles. SECURITY DEFINER functions owned by postgres
-- are the only application path to these snapshots.
REVOKE ALL ON TABLE
    route_management_internal.route_archive_standalone_location_operations
    FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Capture standalone point archives.
--
-- The capture function is called by row-level AFTER UPDATE triggers. The
-- is_deleted statement triggers below acquire the shared advisory lock before
-- row locks are taken, avoiding lock-order inversion with route_stops writes.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION route_management_internal.capture_standalone_location_archive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := COALESCE(NEW.deleted_by, auth.uid());
    v_actor_role text;
    v_entity_type text;
    v_now timestamptz := pg_catalog.clock_timestamp();
    v_previous_route_archive_context text :=
        pg_catalog.current_setting('qroute.route_archive_capture', true);
BEGIN
    -- This transition is owned by the parent route archive operation. Its
    -- original/archived rows are captured in route_archive_location_snapshots.
    IF v_previous_route_archive_context = 'on' THEN
        RETURN NEW;
    END IF;

    -- Match the existing route archive transition semantics.
    IF OLD.is_deleted IS TRUE OR NEW.is_deleted IS NOT TRUE THEN
        RETURN NEW;
    END IF;

    -- Standalone map-location archival is an administrator-only mutation.
    IF auth.uid() IS NOT NULL THEN
        SELECT role_row.role::text
        INTO v_actor_role
        FROM public.user_roles AS role_row
        WHERE role_row.user_id = auth.uid();

        IF v_actor_role IS DISTINCT FROM 'admin' THEN
            RAISE EXCEPTION
                'Administrator access is required to archive a standalone stop or terminal.'
                USING ERRCODE = '42501';
        END IF;
    ELSIF COALESCE(auth.role(), '') IS DISTINCT FROM 'service_role' THEN
        RAISE EXCEPTION
            'An authenticated administrator or trusted service role is required to archive a standalone stop or terminal.'
            USING ERRCODE = '42501';
    END IF;

    v_entity_type := CASE TG_TABLE_NAME
        WHEN 'stops' THEN 'stop'
        WHEN 'terminals' THEN 'terminal'
        ELSE NULL
    END;

    IF v_entity_type IS NULL THEN
        RAISE EXCEPTION
            'Standalone archive capture was attached to an unsupported table.';
    END IF;

    -- A pending route-level location snapshot owns the recovery of this point.
    -- Do not create a second, overlapping recovery operation.
    IF EXISTS (
        SELECT 1
        FROM route_management_internal.route_archive_location_snapshots AS snapshot
        INNER JOIN route_management_internal.route_archive_operations AS route_operation
            ON route_operation.archive_operation_id = snapshot.archive_operation_id
        WHERE snapshot.entity_type = v_entity_type
          AND snapshot.entity_id = NEW.id
          AND snapshot.restore_status = 'pending'
          AND route_operation.reinstated_at IS NULL
    ) THEN
        RAISE EXCEPTION
            'This location is already covered by an open route archive recovery operation. Restore or reconcile that route archive first.'
            USING ERRCODE = '55000';
    END IF;

    -- Do not allow another open standalone operation for the same location.
    IF EXISTS (
        SELECT 1
        FROM route_management_internal.route_archive_standalone_location_operations AS existing_operation
        WHERE existing_operation.entity_type = v_entity_type
          AND existing_operation.entity_id = NEW.id
          AND existing_operation.restored_at IS NULL
    ) THEN
        RAISE EXCEPTION
            'This location already has an open standalone archive operation. Review its recovery status before archiving it again.'
            USING ERRCODE = '55000';
    END IF;

    INSERT INTO route_management_internal.route_archive_standalone_location_operations (
        entity_type,
        entity_id,
        archived_by,
        archived_at,
        original_row,
        archived_row
    )
    VALUES (
        v_entity_type,
        NEW.id,
        v_actor,
        COALESCE(NEW.deleted_at, v_now),
        pg_catalog.to_jsonb(OLD),
        pg_catalog.to_jsonb(NEW)
    );

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION
    route_management_internal.capture_standalone_location_archive()
    FROM PUBLIC, anon, authenticated, service_role;

-- The existing lock trigger function uses (913713, 42001), the same advisory
-- lock used by route archival and route_stops relationship mutations.
DROP TRIGGER IF EXISTS lock_route_management_stop_archive_updates
    ON public.stops;
CREATE TRIGGER lock_route_management_stop_archive_updates
    BEFORE UPDATE OF is_deleted ON public.stops
    FOR EACH STATEMENT
    EXECUTE FUNCTION route_management_internal.lock_route_management_mutations();

DROP TRIGGER IF EXISTS lock_route_management_terminal_archive_updates
    ON public.terminals;
CREATE TRIGGER lock_route_management_terminal_archive_updates
    BEFORE UPDATE OF is_deleted ON public.terminals
    FOR EACH STATEMENT
    EXECUTE FUNCTION route_management_internal.lock_route_management_mutations();

DROP TRIGGER IF EXISTS trg_capture_standalone_stop_archive
    ON public.stops;
CREATE TRIGGER trg_capture_standalone_stop_archive
    AFTER UPDATE OF is_deleted ON public.stops
    FOR EACH ROW
    WHEN (OLD.is_deleted IS DISTINCT FROM TRUE AND NEW.is_deleted IS TRUE)
    EXECUTE FUNCTION route_management_internal.capture_standalone_location_archive();

DROP TRIGGER IF EXISTS trg_capture_standalone_terminal_archive
    ON public.terminals;
CREATE TRIGGER trg_capture_standalone_terminal_archive
    AFTER UPDATE OF is_deleted ON public.terminals
    FOR EACH ROW
    WHEN (OLD.is_deleted IS DISTINCT FROM TRUE AND NEW.is_deleted IS TRUE)
    EXECUTE FUNCTION route_management_internal.capture_standalone_location_archive();

-- -----------------------------------------------------------------------------
-- 3. Extend the existing route archive capture function with an explicit
--    context guard. This prevents its exclusive stop/terminal updates from
--    producing standalone snapshots as well as route-owned snapshots.
--
--    Route archive operations also refuse to archive an exclusive location
--    that has an unresolved standalone operation but has been manually
--    reactivated. This avoids two open recovery owners for the same row.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION route_management_internal.capture_route_archive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := COALESCE(NEW.deleted_by, auth.uid());
    v_operation_at timestamptz := pg_catalog.clock_timestamp();
    v_archived_at timestamptz := COALESCE(
        NEW.deleted_at,
        pg_catalog.clock_timestamp()
    );
    v_operation_id uuid;
    v_location record;
    v_location_after jsonb;
    v_previous_route_archive_context text :=
        pg_catalog.current_setting('qroute.route_archive_capture', true);
BEGIN
    IF OLD.is_deleted IS TRUE OR NEW.is_deleted IS NOT TRUE THEN
        RETURN NEW;
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(913713, 42001);

    IF NEW.is_active IS TRUE THEN
        RAISE EXCEPTION
            'A route must be inactive when archived.'
            USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM route_management_internal.route_archive_operations AS existing_operation
        WHERE existing_operation.route_id = NEW.id
          AND existing_operation.reinstated_at IS NULL
    ) THEN
        RAISE EXCEPTION
            'This route already has an open archive operation. Review its recovery record before archiving again.'
            USING ERRCODE = '55000';
    END IF;

    -- A point that has been manually reactivated while its standalone archive
    -- operation remains open cannot safely be captured by a route archive too.
    -- Match the route archive's exclusive-location rule exactly.
    IF EXISTS (
        SELECT 1
        FROM public.route_stops AS own_link
        INNER JOIN public.stops AS stop_row
            ON stop_row.id = own_link.stop_id
        INNER JOIN route_management_internal.route_archive_standalone_location_operations AS standalone_operation
            ON standalone_operation.entity_type = 'stop'
           AND standalone_operation.entity_id = stop_row.id
           AND standalone_operation.restored_at IS NULL
        WHERE own_link.route_id = NEW.id
          AND stop_row.is_deleted IS FALSE
          AND NOT EXISTS (
              SELECT 1
              FROM public.route_stops AS other_link
              WHERE other_link.stop_id = stop_row.id
                AND other_link.route_id <> NEW.id
          )
    ) OR EXISTS (
        SELECT 1
        FROM public.route_stops AS own_link
        INNER JOIN public.terminals AS terminal_row
            ON terminal_row.id = own_link.terminal_id
        INNER JOIN route_management_internal.route_archive_standalone_location_operations AS standalone_operation
            ON standalone_operation.entity_type = 'terminal'
           AND standalone_operation.entity_id = terminal_row.id
           AND standalone_operation.restored_at IS NULL
        WHERE own_link.route_id = NEW.id
          AND terminal_row.is_deleted IS FALSE
          AND NOT EXISTS (
              SELECT 1
              FROM public.route_stops AS other_link
              WHERE other_link.terminal_id = terminal_row.id
                AND other_link.route_id <> NEW.id
          )
    ) THEN
        RAISE EXCEPTION
            'An exclusive route location has an unresolved standalone archive operation. Reconcile that location before archiving this route.'
            USING ERRCODE = '55000';
    END IF;

    INSERT INTO route_management_internal.route_archive_operations (
        route_id,
        archived_by,
        archived_at,
        route_before,
        route_archived_after
    )
    VALUES (
        NEW.id,
        v_actor,
        v_operation_at,
        pg_catalog.to_jsonb(OLD),
        pg_catalog.to_jsonb(NEW)
    )
    RETURNING archive_operation_id
    INTO v_operation_id;

    -- Suppress standalone location capture only while this route archive
    -- function performs its own exclusive-location updates. The setting is
    -- transaction-local and restored even if a nested operation raises.
    PERFORM pg_catalog.set_config(
        'qroute.route_archive_capture',
        'on',
        true
    );

    BEGIN
        -- STOP LOCATIONS
        -- Any other route_stops association counts as shared, regardless of
        -- the other route's active, banned, or deleted state.
        FOR v_location IN
            SELECT
                stop_row.id,
                pg_catalog.to_jsonb(stop_row) AS before_row
            FROM public.stops AS stop_row
            WHERE stop_row.is_deleted IS FALSE
              AND EXISTS (
                  SELECT 1
                  FROM public.route_stops AS own_link
                  WHERE own_link.route_id = NEW.id
                    AND own_link.stop_id = stop_row.id
              )
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.route_stops AS other_link
                  WHERE other_link.stop_id = stop_row.id
                    AND other_link.route_id <> NEW.id
              )
            ORDER BY stop_row.id
            FOR UPDATE OF stop_row
        LOOP
            UPDATE public.stops AS target_stop
            SET
                is_deleted = TRUE,
                deleted_at = COALESCE(target_stop.deleted_at, v_archived_at),
                deleted_by = v_actor,
                is_active = FALSE
            WHERE target_stop.id = v_location.id
              AND target_stop.is_deleted IS FALSE
            RETURNING pg_catalog.to_jsonb(target_stop)
            INTO v_location_after;

            IF FOUND THEN
                INSERT INTO route_management_internal.route_archive_location_snapshots (
                    archive_operation_id,
                    entity_type,
                    entity_id,
                    original_row,
                    archived_row
                )
                VALUES (
                    v_operation_id,
                    'stop',
                    v_location.id,
                    v_location.before_row,
                    v_location_after
                );
            END IF;
        END LOOP;

        -- TERMINAL LOCATIONS
        FOR v_location IN
            SELECT
                terminal_row.id,
                pg_catalog.to_jsonb(terminal_row) AS before_row
            FROM public.terminals AS terminal_row
            WHERE terminal_row.is_deleted IS FALSE
              AND EXISTS (
                  SELECT 1
                  FROM public.route_stops AS own_link
                  WHERE own_link.route_id = NEW.id
                    AND own_link.terminal_id = terminal_row.id
              )
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.route_stops AS other_link
                  WHERE other_link.terminal_id = terminal_row.id
                    AND other_link.route_id <> NEW.id
              )
            ORDER BY terminal_row.id
            FOR UPDATE OF terminal_row
        LOOP
            UPDATE public.terminals AS target_terminal
            SET
                is_deleted = TRUE,
                deleted_at = COALESCE(target_terminal.deleted_at, v_archived_at),
                deleted_by = v_actor,
                is_active = FALSE
            WHERE target_terminal.id = v_location.id
              AND target_terminal.is_deleted IS FALSE
            RETURNING pg_catalog.to_jsonb(target_terminal)
            INTO v_location_after;

            IF FOUND THEN
                INSERT INTO route_management_internal.route_archive_location_snapshots (
                    archive_operation_id,
                    entity_type,
                    entity_id,
                    original_row,
                    archived_row
                )
                VALUES (
                    v_operation_id,
                    'terminal',
                    v_location.id,
                    v_location.before_row,
                    v_location_after
                );
            END IF;
        END LOOP;

        PERFORM pg_catalog.set_config(
            'qroute.route_archive_capture',
            COALESCE(v_previous_route_archive_context, 'off'),
            true
        );
    EXCEPTION
        WHEN OTHERS THEN
            PERFORM pg_catalog.set_config(
                'qroute.route_archive_capture',
                COALESCE(v_previous_route_archive_context, 'off'),
                true
            );
            RAISE;
    END;

    RETURN NEW;
END;
$function$;

-- -----------------------------------------------------------------------------
-- 4. Admin-only recovery status for standalone stops and terminals.
--    Snapshot JSON is never returned. A row can be restored only when its
--    current full row exactly matches archived_row. An already-restored row
--    can be reconciled only when it exactly matches original_row.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_standalone_location_archive_recovery_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_role text;
    v_result jsonb;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT role_row.role::text
    INTO v_role
    FROM public.user_roles AS role_row
    WHERE role_row.user_id = v_actor;

    IF v_role IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'Administrator access required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
        pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
                'archiveOperationId', operation.standalone_archive_operation_id,
                'entityType', operation.entity_type,
                'entityId', operation.entity_id,
                'entityName', COALESCE(
                    NULLIF(stop_row.name, ''),
                    NULLIF(terminal_row.name, ''),
                    'Unavailable location'
                ),
                'archivedAt', operation.archived_at,
                'canRestore', (
                    current_state.current_row IS NOT NULL
                    AND current_state.current_row
                        IS NOT DISTINCT FROM operation.archived_row
                ),
                'canReconcile', (
                    current_state.current_row IS NOT NULL
                    AND current_state.current_row
                        IS NOT DISTINCT FROM operation.original_row
                ),
                'recoveryStatus', CASE
                    WHEN current_state.current_row IS NULL
                        THEN 'missing'
                    WHEN current_state.current_row
                         IS NOT DISTINCT FROM operation.archived_row
                        THEN 'ready'
                    WHEN current_state.current_row
                         IS NOT DISTINCT FROM operation.original_row
                        THEN 'already_restored'
                    ELSE 'changed'
                END,
                'reason', CASE
                    WHEN current_state.current_row IS NULL
                        THEN 'The location no longer exists. No record will be recreated automatically.'
                    WHEN current_state.current_row
                         IS NOT DISTINCT FROM operation.archived_row
                        THEN 'The full current row exactly matches the archived snapshot and can be safely restored.'
                    WHEN current_state.current_row
                         IS NOT DISTINCT FROM operation.original_row
                        THEN 'The location already exactly matches its original row. Recovery history can be reconciled without changing the location.'
                    ELSE 'The location changed after it was archived. Automatic restoration is blocked to protect later changes.'
                END,
                'linkedRouteCount', route_usage.linked_route_count,
                'linkedRoutes', route_usage.linked_routes
            )
            ORDER BY operation.archived_at DESC,
                     operation.entity_type,
                     operation.entity_id
        ),
        '[]'::jsonb
    )
    INTO v_result
    FROM route_management_internal.route_archive_standalone_location_operations AS operation
    LEFT JOIN public.stops AS stop_row
        ON operation.entity_type = 'stop'
       AND stop_row.id = operation.entity_id
    LEFT JOIN public.terminals AS terminal_row
        ON operation.entity_type = 'terminal'
       AND terminal_row.id = operation.entity_id
    LEFT JOIN LATERAL (
        SELECT CASE
            WHEN operation.entity_type = 'stop'
                THEN pg_catalog.to_jsonb(stop_row)
            ELSE pg_catalog.to_jsonb(terminal_row)
        END AS current_row
    ) AS current_state ON TRUE
    LEFT JOIN LATERAL (
        SELECT
            pg_catalog.count(DISTINCT route_row.id)::integer
                AS linked_route_count,
            COALESCE(
                pg_catalog.jsonb_agg(
                    pg_catalog.jsonb_build_object(
                        'id', route_row.id,
                        'name', route_row.name
                    )
                    ORDER BY route_row.name, route_row.id
                ),
                '[]'::jsonb
            ) AS linked_routes
        FROM public.route_stops AS route_stop
        INNER JOIN public.routes AS route_row
            ON route_row.id = route_stop.route_id
        WHERE (
            operation.entity_type = 'stop'
            AND route_stop.stop_id = operation.entity_id
        ) OR (
            operation.entity_type = 'terminal'
            AND route_stop.terminal_id = operation.entity_id
        )
    ) AS route_usage ON TRUE
    WHERE operation.restored_at IS NULL;

    RETURN v_result;
END;
$function$;

-- -----------------------------------------------------------------------------
-- 5. Admin-only standalone stop/terminal reinstatement.
--
--    If the current row equals archived_row, restore only is_active,
--    is_deleted, deleted_at, and deleted_by from original_row.
--    If it already equals original_row, reconcile metadata without changing
--    the public table. Any other state fails closed with SQLSTATE 40001.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reinstate_standalone_location(
    p_entity_type text,
    p_entity_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_role text;
    v_entity_type text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_entity_type, '')));
    v_operation route_management_internal.route_archive_standalone_location_operations%ROWTYPE;
    v_current_row jsonb;
    v_name text;
    v_now timestamptz := pg_catalog.clock_timestamp();
    v_reconciled boolean := FALSE;
BEGIN
    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT role_row.role::text
    INTO v_role
    FROM public.user_roles AS role_row
    WHERE role_row.user_id = v_actor;

    IF v_role IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'Administrator access required.'
            USING ERRCODE = '42501';
    END IF;

    IF v_entity_type NOT IN ('stop', 'terminal')
       OR p_entity_id IS NULL
       OR p_entity_id <= 0
    THEN
        RAISE EXCEPTION 'A valid stop/terminal type and positive ID are required.'
            USING ERRCODE = '22023';
    END IF;

    -- Serialize with route archive and route_stops relationship mutations.
    PERFORM pg_catalog.pg_advisory_xact_lock(913713, 42001);

    SELECT operation_row.*
    INTO v_operation
    FROM route_management_internal.route_archive_standalone_location_operations AS operation_row
    WHERE operation_row.entity_type = v_entity_type
      AND operation_row.entity_id = p_entity_id
      AND operation_row.restored_at IS NULL
    ORDER BY operation_row.archived_at DESC
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'No open standalone archive operation exists for this location. It may be a legacy archive or may belong to a route archive operation.'
            USING ERRCODE = '55000';
    END IF;

    IF v_entity_type = 'stop' THEN
        SELECT
            pg_catalog.to_jsonb(stop_row),
            stop_row.name
        INTO
            v_current_row,
            v_name
        FROM public.stops AS stop_row
        WHERE stop_row.id = p_entity_id
        FOR UPDATE;
    ELSE
        SELECT
            pg_catalog.to_jsonb(terminal_row),
            terminal_row.name
        INTO
            v_current_row,
            v_name
        FROM public.terminals AS terminal_row
        WHERE terminal_row.id = p_entity_id
        FOR UPDATE;
    END IF;

    IF NOT FOUND OR v_current_row IS NULL THEN
        RAISE EXCEPTION
            'The archived location no longer exists. No record was recreated.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_current_row IS NOT DISTINCT FROM v_operation.original_row THEN
        -- The row has already been restored exactly; close only the recovery
        -- operation. This does not modify stops or terminals.
        v_reconciled := TRUE;

    ELSIF v_current_row IS NOT DISTINCT FROM v_operation.archived_row THEN
        -- Restore lifecycle state only. Exact full-row equality above proves
        -- all non-lifecycle values still match the archived snapshot.
        IF v_entity_type = 'stop' THEN
            UPDATE public.stops AS stop_row
            SET
                is_active = (v_operation.original_row ->> 'is_active')::boolean,
                is_deleted = (v_operation.original_row ->> 'is_deleted')::boolean,
                deleted_at = (v_operation.original_row ->> 'deleted_at')::timestamptz,
                deleted_by = (v_operation.original_row ->> 'deleted_by')::uuid
            WHERE stop_row.id = p_entity_id;
        ELSE
            UPDATE public.terminals AS terminal_row
            SET
                is_active = (v_operation.original_row ->> 'is_active')::boolean,
                is_deleted = (v_operation.original_row ->> 'is_deleted')::boolean,
                deleted_at = (v_operation.original_row ->> 'deleted_at')::timestamptz,
                deleted_by = (v_operation.original_row ->> 'deleted_by')::uuid
            WHERE terminal_row.id = p_entity_id;
        END IF;

    ELSE
        RAISE EXCEPTION
            'The location changed after it was archived. Automatic restoration is blocked to protect later changes.'
            USING ERRCODE = '40001';
    END IF;

    UPDATE route_management_internal.route_archive_standalone_location_operations AS operation_row
    SET
        restored_by = v_actor,
        restored_at = v_now,
        restoration_result = pg_catalog.jsonb_build_object(
            'entity_type', v_entity_type,
            'entity_id', p_entity_id,
            'entity_name', v_name,
            'reconciled', v_reconciled,
            'records_changed', NOT v_reconciled,
            'completed_at', v_now
        )
    WHERE operation_row.standalone_archive_operation_id =
          v_operation.standalone_archive_operation_id
      AND operation_row.restored_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'The standalone archive operation was already completed by another request.'
            USING ERRCODE = '40001';
    END IF;

    RETURN pg_catalog.jsonb_build_object(
        'id', p_entity_id,
        'entityType', v_entity_type,
        'archiveOperationId', v_operation.standalone_archive_operation_id,
        'status', CASE WHEN v_reconciled THEN 'reconciled' ELSE 'reinstated' END,
        'recordsChanged', NOT v_reconciled,
        'reinstatedAt', v_now
    );
END;
$function$;

-- -----------------------------------------------------------------------------
-- 6. Public RPC permissions. Each function performs its own administrator
--    check; snapshot tables remain inaccessible directly to all API roles.
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION
    public.get_standalone_location_archive_recovery_status()
    FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION
    public.get_standalone_location_archive_recovery_status()
    TO authenticated;

REVOKE ALL ON FUNCTION
    public.reinstate_standalone_location(text, bigint)
    FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION
    public.reinstate_standalone_location(text, bigint)
    TO authenticated;

COMMIT;
