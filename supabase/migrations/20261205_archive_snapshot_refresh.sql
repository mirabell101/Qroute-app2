-- QRoute: refresh archive snapshots on a subsequent archive cycle
-- Date: 2026-12-05
--
-- Design:
--   * Archiving a currently available (not deleted) route, stop, or terminal
--     starts a fresh recovery baseline from its current live row.
--   * Any prior open operation for the same record is closed as SUPERSEDED.
--     Its snapshot data is retained; it is not treated as a successful restore.
--   * When a location changes archive ownership between a route archive and a
--     standalone archive, the old pending location snapshot is marked
--     superseded before the new owner captures its snapshot.
--   * Shared route locations remain excluded from route-owned location capture.
--   * Exact full-row checks in the existing restore/reconcile RPCs are kept.
--   * The existing advisory lock (913713, 42001) remains the serialization
--     boundary for archive and route-membership mutations.
--
-- Apply once as the database owner in the intended Supabase project.

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Preflight
-- -----------------------------------------------------------------------------
DO $preflight$
BEGIN
    IF to_regclass('route_management_internal.route_archive_operations') IS NULL
       OR to_regclass('route_management_internal.route_archive_location_snapshots') IS NULL
       OR to_regclass('route_management_internal.route_archive_standalone_location_operations') IS NULL
    THEN
        RAISE EXCEPTION
            'The route and standalone archive tables must already exist. No changes were applied.';
    END IF;

    IF to_regprocedure('route_management_internal.capture_route_archive()') IS NULL
       OR to_regprocedure('route_management_internal.capture_standalone_location_archive()') IS NULL
       OR to_regprocedure('route_management_internal.lock_route_management_mutations()') IS NULL
    THEN
        RAISE EXCEPTION
            'The existing archive capture and mutation-lock functions must exist. No changes were applied.';
    END IF;

    IF to_regprocedure('public.get_route_archive_recovery_status()') IS NULL
       OR to_regprocedure('public.get_standalone_location_archive_recovery_status()') IS NULL
       OR to_regprocedure('public.reinstate_archived_route(bigint)') IS NULL
       OR to_regprocedure('public.reconcile_restored_route_archive(bigint)') IS NULL
       OR to_regprocedure('public.reinstate_standalone_location(text,bigint)') IS NULL
    THEN
        RAISE EXCEPTION
            'The existing archive recovery RPCs must exist. No changes were applied.';
    END IF;
END;
$preflight$;

-- -----------------------------------------------------------------------------
-- 1. Permit an explicit superseded state for route-owned location snapshots.
--    Superseded snapshots are historical only: restore/reconcile procedures
--    already process pending snapshots exclusively.
-- -----------------------------------------------------------------------------
ALTER TABLE route_management_internal.route_archive_location_snapshots
    DROP CONSTRAINT IF EXISTS route_archive_location_snapshots_restore_status_check;

ALTER TABLE route_management_internal.route_archive_location_snapshots
    ADD CONSTRAINT route_archive_location_snapshots_restore_status_check
    CHECK (
        restore_status = ANY (
            ARRAY[
                'pending'::text,
                'restored'::text,
                'skipped_changed'::text,
                'missing'::text,
                'superseded'::text
            ]
        )
    );

-- Keep the original actor/timestamp pairing for real restorations while also
-- permitting a trusted service-role archive to close an older operation as
-- superseded without fabricating an actor UUID. The result JSON identifies the
-- supersession explicitly.
ALTER TABLE route_management_internal.route_archive_operations
    DROP CONSTRAINT IF EXISTS route_archive_reinstatement_pair_check;

ALTER TABLE route_management_internal.route_archive_operations
    ADD CONSTRAINT route_archive_reinstatement_pair_check
    CHECK (
        (reinstated_by IS NULL AND reinstated_at IS NULL)
        OR (
            reinstated_at IS NOT NULL
            AND (
                reinstated_by IS NOT NULL
                OR reinstatement_result ->> 'status' = 'superseded'
            )
        )
    );

ALTER TABLE route_management_internal.route_archive_standalone_location_operations
    DROP CONSTRAINT IF EXISTS route_archive_standalone_location_restore_pair_check;

ALTER TABLE route_management_internal.route_archive_standalone_location_operations
    ADD CONSTRAINT route_archive_standalone_location_restore_pair_check
    CHECK (
        (restored_by IS NULL AND restored_at IS NULL)
        OR (
            restored_at IS NOT NULL
            AND (
                restored_by IS NOT NULL
                OR restoration_result ->> 'status' = 'superseded'
            )
        )
    );

-- -----------------------------------------------------------------------------
-- 2. Private helper: transfer a location's recovery ownership to a newer
--    archive operation.
--
--    This does not modify the public stop/terminal row. It closes any older
--    standalone operation and marks any pending route-owned location snapshots
--    superseded. Their full JSON snapshots remain intact for historical audit.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION route_management_internal.supersede_location_archive_owners(
    p_entity_type text,
    p_entity_id bigint,
    p_actor uuid,
    p_replacement_owner text,
    p_replacement_operation_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_now timestamptz := pg_catalog.clock_timestamp();
BEGIN
    IF p_entity_type IS NULL
       OR p_entity_type NOT IN ('stop', 'terminal')
       OR p_entity_id IS NULL
       OR p_entity_id <= 0
       OR p_replacement_owner IS NULL
       OR p_replacement_operation_id IS NULL
    THEN
        RAISE EXCEPTION
            'A valid location and replacement archive operation are required.'
            USING ERRCODE = '22023';
    END IF;

    -- Callers already hold this transaction lock. Taking it here as well makes
    -- the ownership-transfer helper safe if another trusted internal caller is
    -- added in the future.
    PERFORM pg_catalog.pg_advisory_xact_lock(913713, 42001);

    UPDATE route_management_internal.route_archive_location_snapshots AS snapshot
    SET
        restore_status = 'superseded',
        restore_note = pg_catalog.format(
            'Superseded when a newer %s archive operation (%s) took ownership of this location. The historical snapshot was retained.',
            p_replacement_owner,
            p_replacement_operation_id::text
        )
    WHERE snapshot.entity_type = p_entity_type
      AND snapshot.entity_id = p_entity_id
      AND snapshot.restore_status = 'pending';

    UPDATE route_management_internal.route_archive_standalone_location_operations AS operation
    SET
        restored_by = p_actor,
        restored_at = v_now,
        restoration_result = pg_catalog.jsonb_build_object(
            'status', 'superseded',
            'entity_type', p_entity_type,
            'entity_id', p_entity_id,
            'superseded_by_owner', p_replacement_owner,
            'superseded_by_operation_id', p_replacement_operation_id,
            'records_changed', false,
            'completed_at', v_now
        )
    WHERE operation.entity_type = p_entity_type
      AND operation.entity_id = p_entity_id
      AND operation.restored_at IS NULL;
END;
$function$;

ALTER FUNCTION route_management_internal.supersede_location_archive_owners(
    text, bigint, uuid, text, uuid
) OWNER TO postgres;

REVOKE ALL ON FUNCTION route_management_internal.supersede_location_archive_owners(
    text, bigint, uuid, text, uuid
) FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Standalone stop/terminal capture.
--
--    A new false -> true transition always captures OLD as the current
--    pre-archive baseline. Any older standalone or route-owned location
--    snapshots are superseded first; no exact match to an older snapshot is
--    required because this is an explicit new archive action by an admin.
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
    v_operation_id uuid := pg_catalog.gen_random_uuid();
    v_previous_route_archive_context text :=
        pg_catalog.current_setting('qroute.route_archive_capture', true);
BEGIN
    -- Route archive owns the child location transition. The route trigger calls
    -- the ownership-transfer helper itself before updating its exclusive points.
    IF v_previous_route_archive_context = 'on' THEN
        RETURN NEW;
    END IF;

    IF OLD.is_deleted IS TRUE OR NEW.is_deleted IS NOT TRUE THEN
        RETURN NEW;
    END IF;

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

    PERFORM pg_catalog.pg_advisory_xact_lock(913713, 42001);

    -- The location is now being archived independently. Older pending route
    -- snapshots no longer own its next restoration, and an earlier standalone
    -- operation is superseded by this new full-row baseline.
    PERFORM route_management_internal.supersede_location_archive_owners(
        v_entity_type,
        NEW.id,
        v_actor,
        'standalone_location_archive',
        v_operation_id
    );

    INSERT INTO route_management_internal.route_archive_standalone_location_operations (
        standalone_archive_operation_id,
        entity_type,
        entity_id,
        archived_by,
        archived_at,
        original_row,
        archived_row
    )
    VALUES (
        v_operation_id,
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

ALTER FUNCTION route_management_internal.capture_standalone_location_archive()
    OWNER TO postgres;

REVOKE ALL ON FUNCTION
    route_management_internal.capture_standalone_location_archive()
    FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Route archive capture.
--
--    When a route is currently available and is archived again, its previous
--    open operation is superseded without comparing the current route against
--    the old original/archive rows. OLD is the new cycle's authoritative
--    original row. The current full row and newly archived full row are stored
--    in a fresh operation.
--
--    Only locations exclusive to this route are archived. Shared locations are
--    never modified by this function.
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
    v_operation_id uuid := pg_catalog.gen_random_uuid();
    v_previous_operation route_management_internal.route_archive_operations%ROWTYPE;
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

    -- A current false -> true deletion transition is an explicit new archive
    -- cycle. The current OLD row becomes the new baseline even if it differs
    -- from an earlier archive's original snapshot (for example, a renamed route).
    SELECT operation_row.*
    INTO v_previous_operation
    FROM route_management_internal.route_archive_operations AS operation_row
    WHERE operation_row.route_id = NEW.id
      AND operation_row.reinstated_at IS NULL
    ORDER BY operation_row.archived_at DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
        UPDATE route_management_internal.route_archive_location_snapshots AS snapshot
        SET
            restore_status = 'superseded',
            restore_note = pg_catalog.format(
                'Superseded when route %s was archived again. The new archive operation captures the current route and current exclusive locations.',
                NEW.id
            )
        WHERE snapshot.archive_operation_id =
              v_previous_operation.archive_operation_id
          AND snapshot.restore_status = 'pending';

        UPDATE route_management_internal.route_archive_operations AS operation_row
        SET
            reinstated_by = v_actor,
            reinstated_at = v_operation_at,
            reinstatement_result = pg_catalog.jsonb_build_object(
                'status', 'superseded',
                'route_id', NEW.id,
                'superseded_by_archive_operation_id', v_operation_id,
                'records_changed', false,
                'reason', 'A subsequent archive captured the route''s current available state as a new recovery baseline.',
                'completed_at', v_operation_at
            )
        WHERE operation_row.archive_operation_id =
              v_previous_operation.archive_operation_id
          AND operation_row.reinstated_at IS NULL;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'The previous route archive operation changed during snapshot refresh.'
                USING ERRCODE = '40001';
        END IF;
    END IF;

    INSERT INTO route_management_internal.route_archive_operations (
        archive_operation_id,
        route_id,
        archived_by,
        archived_at,
        route_before,
        route_archived_after
    )
    VALUES (
        v_operation_id,
        NEW.id,
        v_actor,
        v_operation_at,
        pg_catalog.to_jsonb(OLD),
        pg_catalog.to_jsonb(NEW)
    );

    -- Suppress standalone child capture only while this route operation
    -- archives its own exclusive points. Ownership is transferred explicitly
    -- by supersede_location_archive_owners() before each child update.
    PERFORM pg_catalog.set_config(
        'qroute.route_archive_capture',
        'on',
        true
    );

    BEGIN
        -- STOP LOCATIONS: any other route_stops association makes a stop shared,
        -- regardless of the other route's active, banned, or deleted state.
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
            PERFORM route_management_internal.supersede_location_archive_owners(
                'stop',
                v_location.id,
                v_actor,
                'route_archive',
                v_operation_id
            );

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

        -- TERMINAL LOCATIONS: same exclusive-membership rule as stops.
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
            PERFORM route_management_internal.supersede_location_archive_owners(
                'terminal',
                v_location.id,
                v_actor,
                'route_archive',
                v_operation_id
            );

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

ALTER FUNCTION route_management_internal.capture_route_archive()
    OWNER TO postgres;

REVOKE ALL ON FUNCTION
    route_management_internal.capture_route_archive()
    FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Recovery status: only snapshots still owned by this open route operation
--    contribute to changed/missing/reconciliation counts. Superseded snapshots
--    remain in history but cannot block the current recovery operation.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_route_archive_recovery_status()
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
                'routeId', route_row.id,
                'archiveOperationId', operation.archive_operation_id,
                'archivedAt', operation.archived_at,
                'canReinstate', (
                    operation.archive_operation_id IS NOT NULL
                    AND route_row.is_deleted IS TRUE
                    AND pg_catalog.to_jsonb(route_row)
                        IS NOT DISTINCT FROM operation.route_archived_after
                ),
                'canReconcile', (
                    operation.archive_operation_id IS NOT NULL
                    AND route_row.is_deleted IS FALSE
                    AND pg_catalog.to_jsonb(route_row)
                        IS NOT DISTINCT FROM operation.route_before
                    AND location_stats.changed_from_original_count = 0
                    AND location_stats.missing_from_original_count = 0
                ),
                'recoveryStatus', CASE
                    WHEN operation.archive_operation_id IS NULL
                        THEN 'legacy_archive'
                    WHEN route_row.is_deleted IS FALSE
                         AND pg_catalog.to_jsonb(route_row)
                            IS NOT DISTINCT FROM operation.route_before
                         AND location_stats.changed_from_original_count = 0
                         AND location_stats.missing_from_original_count = 0
                        THEN 'already_restored_untracked'
                    WHEN route_row.is_deleted IS FALSE
                         AND pg_catalog.to_jsonb(route_row)
                            IS NOT DISTINCT FROM operation.route_before
                        THEN 'already_restored_needs_review'
                    WHEN route_row.is_deleted IS FALSE
                        THEN 'route_state_changed'
                    WHEN pg_catalog.to_jsonb(route_row)
                         IS DISTINCT FROM operation.route_archived_after
                        THEN 'route_changed'
                    WHEN location_stats.changed_location_count > 0
                         OR location_stats.missing_location_count > 0
                        THEN 'locations_need_review'
                    ELSE 'ready'
                END,
                'reason', CASE
                    WHEN operation.archive_operation_id IS NULL
                        THEN 'No recovery snapshot exists. This route was archived before archive tracking was installed.'
                    WHEN route_row.is_deleted IS FALSE
                         AND pg_catalog.to_jsonb(route_row)
                            IS NOT DISTINCT FROM operation.route_before
                         AND location_stats.changed_from_original_count = 0
                         AND location_stats.missing_from_original_count = 0
                        THEN 'The route and all location snapshots still owned by this operation match their exact original rows. Recovery history can be finalized without changing route or location data.'
                    WHEN route_row.is_deleted IS FALSE
                         AND pg_catalog.to_jsonb(route_row)
                            IS NOT DISTINCT FROM operation.route_before
                        THEN 'The route matches its original row, but one or more location snapshots still owned by this operation do not match their original rows. Manual review is required.'
                    WHEN route_row.is_deleted IS FALSE
                        THEN 'The route is no longer archived and no longer matches its original pre-archive row. Manual review is required.'
                    WHEN pg_catalog.to_jsonb(route_row)
                         IS DISTINCT FROM operation.route_archived_after
                        THEN 'The route changed after it was archived. Automatic reinstatement is blocked to protect later changes.'
                    WHEN location_stats.changed_location_count > 0
                         OR location_stats.missing_location_count > 0
                        THEN 'The route can be reinstated, but changed or missing locations still owned by this operation will be left untouched.'
                    ELSE 'The route matches its archive snapshot and can be safely reinstated.'
                END,
                'locationSnapshotCount', location_stats.location_snapshot_count,
                'changedLocationCount', location_stats.changed_location_count,
                'missingLocationCount', location_stats.missing_location_count,
                'changedFromOriginalCount', location_stats.changed_from_original_count,
                'missingFromOriginalCount', location_stats.missing_from_original_count
            )
            ORDER BY route_row.id
        ),
        '[]'::jsonb
    )
    INTO v_result
    FROM public.routes AS route_row
    LEFT JOIN LATERAL (
        SELECT operation_row.*
        FROM route_management_internal.route_archive_operations AS operation_row
        WHERE operation_row.route_id = route_row.id
          AND operation_row.reinstated_at IS NULL
        ORDER BY operation_row.archived_at DESC
        LIMIT 1
    ) AS operation ON TRUE
    LEFT JOIN LATERAL (
        SELECT
            pg_catalog.count(*)::integer AS location_snapshot_count,
            pg_catalog.count(*) FILTER (
                WHERE location_row.current_row IS NOT NULL
                  AND location_row.current_row IS DISTINCT FROM location_row.archived_row
            )::integer AS changed_location_count,
            pg_catalog.count(*) FILTER (
                WHERE location_row.current_row IS NULL
            )::integer AS missing_location_count,
            pg_catalog.count(*) FILTER (
                WHERE location_row.current_row IS NOT NULL
                  AND location_row.current_row IS DISTINCT FROM location_row.original_row
            )::integer AS changed_from_original_count,
            pg_catalog.count(*) FILTER (
                WHERE location_row.current_row IS NULL
            )::integer AS missing_from_original_count
        FROM (
            SELECT
                snapshot.original_row,
                snapshot.archived_row,
                CASE
                    WHEN snapshot.entity_type = 'stop'
                        THEN pg_catalog.to_jsonb(stop_row)
                    ELSE pg_catalog.to_jsonb(terminal_row)
                END AS current_row
            FROM route_management_internal.route_archive_location_snapshots AS snapshot
            LEFT JOIN public.stops AS stop_row
                ON snapshot.entity_type = 'stop'
               AND stop_row.id = snapshot.entity_id
            LEFT JOIN public.terminals AS terminal_row
                ON snapshot.entity_type = 'terminal'
               AND terminal_row.id = snapshot.entity_id
            WHERE snapshot.archive_operation_id = operation.archive_operation_id
              AND snapshot.restore_status = 'pending'
        ) AS location_row
    ) AS location_stats ON TRUE
    WHERE route_row.is_deleted IS TRUE
       OR operation.archive_operation_id IS NOT NULL;

    RETURN v_result;
END;
$function$;

ALTER FUNCTION public.get_route_archive_recovery_status()
    OWNER TO postgres;

REVOKE ALL ON FUNCTION public.get_route_archive_recovery_status()
    FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_route_archive_recovery_status()
    TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. Function comments document the new lifecycle semantics.
-- -----------------------------------------------------------------------------
COMMENT ON FUNCTION route_management_internal.capture_route_archive() IS
'Captures route archive snapshots. A new archive of a currently available route supersedes its previous open archive operation and captures a fresh baseline from the current route and exclusive locations. Shared locations are never archived by the route.';

COMMENT ON FUNCTION route_management_internal.capture_standalone_location_archive() IS
'Captures standalone stop/terminal archive snapshots. A new archive of a currently available location supersedes its previous recovery owners and captures a fresh full-row baseline.';

COMMENT ON FUNCTION route_management_internal.supersede_location_archive_owners(text, bigint, uuid, text, uuid) IS
'Privately transfers a stop/terminal recovery baseline to a newer archive operation while retaining prior snapshots as superseded history.';

COMMIT;
