BEGIN;

-- ============================================================================
-- QRoute Map Reports: persistent target-action history and guarded management
--
-- Scope:
--   * Archive / Reinstate only.
--   * Each target action is immediately transactional and report-linked.
--   * Confirm (Reviewed) requires a successful action for that exact report.
--   * Dismiss requires an administrator note and notifies only that reporter.
--   * Target actions notify distinct eligible reporters of that exact target.
--   * Existing route/standalone archive and recovery functions remain the
--     source of truth for whether reinstatement is safe.
--
-- Community Reports and submit_map_report() are intentionally untouched.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. Preconditions: fail before changing anything if the expected platform
--    tables, RPCs, or Map Management audit category are not present.
-- ---------------------------------------------------------------------------
DO $preflight$
DECLARE
    v_missing text[] := ARRAY[]::text[];
BEGIN
    IF pg_catalog.to_regclass('public.map_reports') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.map_reports');
    END IF;
    IF pg_catalog.to_regclass('public.profiles') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.profiles');
    END IF;
    IF pg_catalog.to_regclass('public.user_roles') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.user_roles');
    END IF;
    IF pg_catalog.to_regclass('public.admin_action_categories') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.admin_action_categories');
    END IF;
    IF pg_catalog.to_regclass('public.admin_audit_logs') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.admin_audit_logs');
    END IF;
    IF pg_catalog.to_regclass('public.user_notifications') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.user_notifications');
    END IF;

    IF pg_catalog.to_regprocedure('public.manage_transit_record(text,text,bigint,jsonb)') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.manage_transit_record(text,text,bigint,jsonb)');
    END IF;
    IF pg_catalog.to_regprocedure('public.get_route_archive_recovery_status()') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.get_route_archive_recovery_status()');
    END IF;
    IF pg_catalog.to_regprocedure('public.reinstate_archived_route(bigint)') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.reinstate_archived_route(bigint)');
    END IF;
    IF pg_catalog.to_regprocedure('public.get_standalone_location_archive_recovery_status()') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.get_standalone_location_archive_recovery_status()');
    END IF;
    IF pg_catalog.to_regprocedure('public.reinstate_standalone_location(text,bigint)') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.reinstate_standalone_location(text,bigint)');
    END IF;

    IF pg_catalog.cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Map Reports target-management migration prerequisites are missing: %',
            pg_catalog.array_to_string(v_missing, ', ')
            USING ERRCODE = '55000';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.admin_action_categories AS category_row
        WHERE category_row.category_key = 'map_management'
          AND category_row.is_active IS TRUE
    ) THEN
        RAISE EXCEPTION 'The active Map Management audit category is missing.'
            USING ERRCODE = '55000';
    END IF;

    -- These are the existing Map Reports target and actor columns used by the
    -- current submission and review RPCs. Checking them here makes schema
    -- drift fail clearly instead of surfacing later during function creation.
    IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute AS attribute_row
        WHERE attribute_row.attrelid = 'public.map_reports'::regclass
          AND attribute_row.attname = 'id'
          AND attribute_row.atttypid = 'bigint'::regtype
          AND attribute_row.attnum > 0
          AND NOT attribute_row.attisdropped
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute AS attribute_row
        WHERE attribute_row.attrelid = 'public.map_reports'::regclass
          AND attribute_row.attname = 'reporter_id'
          AND attribute_row.attnum > 0
          AND NOT attribute_row.attisdropped
    ) OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute AS attribute_row
        WHERE attribute_row.attrelid = 'public.map_reports'::regclass
          AND attribute_row.attname = 'target_snapshot'
          AND attribute_row.attnum > 0
          AND NOT attribute_row.attisdropped
    ) THEN
        RAISE EXCEPTION 'public.map_reports does not have the expected ID, reporter, or target snapshot columns.'
            USING ERRCODE = '55000';
    END IF;
END;
$preflight$;

-- ---------------------------------------------------------------------------
-- 1. Private immutable action ledger.
--
--    The ledger is deliberately outside the public API schema. No client role
--    receives direct access; administrator RPCs expose only the fields needed
--    by the Reports details modal.
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS map_reports_internal AUTHORIZATION postgres;
ALTER SCHEMA map_reports_internal OWNER TO postgres;
REVOKE ALL ON SCHEMA map_reports_internal FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE map_reports_internal.target_action_history (
    action_id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    map_report_id bigint NOT NULL,
    target_type text NOT NULL
        CHECK (target_type IN ('route', 'stop', 'terminal')),
    target_id bigint NOT NULL CHECK (target_id > 0),
    action text NOT NULL
        CHECK (action IN ('archive', 'reinstate')),
    admin_user_id uuid NOT NULL,
    admin_display_name_snapshot text NOT NULL,
    admin_note text NOT NULL
        CHECK (
            pg_catalog.char_length(admin_note) BETWEEN 1 AND 2000
            AND admin_note ~ '[^[:space:]]'
        ),
    performed_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    notification_recipient_count integer NOT NULL DEFAULT 0
        CHECK (notification_recipient_count >= 0),
    CONSTRAINT target_action_history_report_fk
        FOREIGN KEY (map_report_id)
        REFERENCES public.map_reports(id)
        ON DELETE RESTRICT
);

ALTER TABLE map_reports_internal.target_action_history OWNER TO postgres;
ALTER TABLE map_reports_internal.target_action_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE map_reports_internal.target_action_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE map_reports_internal.target_action_history
    FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX target_action_history_report_time_idx
    ON map_reports_internal.target_action_history
       (map_report_id, performed_at DESC, action_id DESC);

COMMENT ON TABLE map_reports_internal.target_action_history IS
    'Private immutable action history for Archive/Reinstate operations performed from a specific Map Report.';

-- ---------------------------------------------------------------------------
-- 2. Read-only target-management state for one exact Map Report.
--
--    availableAction is Archive for a present, non-archived target, and
--    Reinstate only when the existing full-row archive recovery check allows
--    it. Missing, legacy, changed, or route-owned standalone locations have
--    no action. Finalized reports have no available action.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_map_report_target_management_state(
    p_report_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_role text;
    v_report public.map_reports%ROWTYPE;

    v_target_type text;
    v_target_id bigint;
    v_target_name text;
    v_target_exists boolean := false;
    v_target_is_deleted boolean;
    v_available_action text;

    v_recovery jsonb := '[]'::jsonb;
    v_can_reinstate boolean := false;
    v_history jsonb := '[]'::jsonb;
    v_can_confirm boolean := false;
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

    IF p_report_id IS NULL OR p_report_id <= 0 THEN
        RAISE EXCEPTION 'A valid Map Report ID is required.'
            USING ERRCODE = '22023';
    END IF;

    SELECT report_row.*
    INTO v_report
    FROM public.map_reports AS report_row
    WHERE report_row.id = p_report_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Map report not found.'
            USING ERRCODE = 'P0002';
    END IF;

    IF (
        CASE WHEN v_report.terminal_id IS NOT NULL THEN 1 ELSE 0 END
        + CASE WHEN v_report.stop_id IS NOT NULL THEN 1 ELSE 0 END
        + CASE WHEN v_report.route_id IS NOT NULL THEN 1 ELSE 0 END
    ) <> 1 THEN
        RAISE EXCEPTION 'The Map Report does not identify exactly one target.'
            USING ERRCODE = '22023';
    END IF;

    IF v_report.terminal_id IS NOT NULL THEN
        v_target_type := 'terminal';
        v_target_id := v_report.terminal_id;

        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.terminals AS target_row
        WHERE target_row.id = v_target_id;
        v_target_exists := FOUND;

    ELSIF v_report.stop_id IS NOT NULL THEN
        v_target_type := 'stop';
        v_target_id := v_report.stop_id;

        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.stops AS target_row
        WHERE target_row.id = v_target_id;
        v_target_exists := FOUND;

    ELSE
        v_target_type := 'route';
        v_target_id := v_report.route_id;

        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.routes AS target_row
        WHERE target_row.id = v_target_id;
        v_target_exists := FOUND;
    END IF;

    IF v_target_name IS NULL OR pg_catalog.btrim(v_target_name) = '' THEN
        v_target_name := NULLIF(
            pg_catalog.btrim(v_report.target_snapshot ->> 'name'),
            ''
        );
    END IF;

    IF v_report.status = 'Pending' AND v_target_exists THEN
        IF v_target_is_deleted IS FALSE THEN
            v_available_action := 'archive';

        ELSIF v_target_is_deleted IS TRUE AND v_target_type = 'route' THEN
            v_recovery := COALESCE(
                public.get_route_archive_recovery_status(),
                '[]'::jsonb
            );

            SELECT COALESCE(
                pg_catalog.bool_or(
                    COALESCE((recovery_row.value ->> 'canReinstate')::boolean, false)
                ),
                false
            )
            INTO v_can_reinstate
            FROM pg_catalog.jsonb_array_elements(v_recovery)
                 AS recovery_row(value)
            WHERE (recovery_row.value ->> 'routeId')::bigint = v_target_id;

            IF v_can_reinstate THEN
                v_available_action := 'reinstate';
            END IF;

        ELSIF v_target_is_deleted IS TRUE
              AND v_target_type IN ('stop', 'terminal') THEN
            v_recovery := COALESCE(
                public.get_standalone_location_archive_recovery_status(),
                '[]'::jsonb
            );

            SELECT COALESCE(
                pg_catalog.bool_or(
                    COALESCE((recovery_row.value ->> 'canRestore')::boolean, false)
                ),
                false
            )
            INTO v_can_reinstate
            FROM pg_catalog.jsonb_array_elements(v_recovery)
                 AS recovery_row(value)
            WHERE recovery_row.value ->> 'entityType' = v_target_type
              AND (recovery_row.value ->> 'entityId')::bigint = v_target_id;

            IF v_can_reinstate THEN
                v_available_action := 'reinstate';
            END IF;
        END IF;
    END IF;

    SELECT COALESCE(
        pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
                'actionId', history_row.action_id,
                'action', history_row.action,
                'adminUserId', history_row.admin_user_id,
                'adminDisplayName', history_row.admin_display_name_snapshot,
                'adminNote', history_row.admin_note,
                'performedAt', history_row.performed_at,
                'notificationRecipientCount', history_row.notification_recipient_count
            )
            ORDER BY history_row.performed_at ASC, history_row.action_id ASC
        ),
        '[]'::jsonb
    )
    INTO v_history
    FROM map_reports_internal.target_action_history AS history_row
    WHERE history_row.map_report_id = v_report.id
      AND history_row.target_type = v_target_type
      AND history_row.target_id = v_target_id;

    SELECT EXISTS (
        SELECT 1
        FROM map_reports_internal.target_action_history AS history_row
        WHERE history_row.map_report_id = v_report.id
          AND history_row.target_type = v_target_type
          AND history_row.target_id = v_target_id
    ) AND v_report.status = 'Pending'
    INTO v_can_confirm;

    RETURN pg_catalog.jsonb_build_object(
        'reportId', v_report.id,
        'reportStatus', v_report.status,
        'targetType', v_target_type,
        'targetId', v_target_id,
        'targetName', v_target_name,
        'targetExists', v_target_exists,
        'isArchived', CASE WHEN v_target_exists THEN v_target_is_deleted ELSE NULL END,
        'availableAction', v_available_action,
        'canConfirm', v_can_confirm,
        'actionHistory', v_history
    );
END;
$function$;

ALTER FUNCTION public.admin_get_map_report_target_management_state(bigint)
    OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_get_map_report_target_management_state(bigint)
    FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_map_report_target_management_state(bigint)
    TO authenticated;

COMMENT ON FUNCTION public.admin_get_map_report_target_management_state(bigint) IS
    'Returns the exact target state, safe Archive/Reinstate availability, and immutable action history for one Map Report.';

-- ---------------------------------------------------------------------------
-- 3. Apply Archive / Reinstate immediately and atomically for one Map Report.
--
--    This wrapper enforces admin-only access and the required note, delegates
--    the actual lifecycle change to the existing Route Management functions,
--    writes the report-linked action ledger and Map Management audit event,
--    and notifies each distinct eligible reporter for the exact target.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_apply_map_report_target_action(
    p_report_id bigint,
    p_action text,
    p_admin_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid := auth.uid();
    v_role text;
    v_report public.map_reports%ROWTYPE;

    v_action text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_action, '')));
    v_admin_note text := NULLIF(
        pg_catalog.regexp_replace(
            COALESCE(p_admin_note, ''),
            '^[[:space:]]+|[[:space:]]+$',
            '',
            'g'
        ),
        ''
    );
    v_admin_display_name text;

    v_target_type text;
    v_target_id bigint;
    v_target_name text;
    v_target_is_deleted boolean;
    v_target_label text;

    v_recovery jsonb := '[]'::jsonb;
    v_can_reinstate boolean := false;

    v_action_id uuid := pg_catalog.gen_random_uuid();
    v_performed_at timestamptz;
    v_category_id uuid;
    v_audit_id uuid;
    v_notification_count integer := 0;
    v_action_verb text;
    v_notification_type text;
    v_notification_title text;
    v_notification_message text;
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

    IF EXISTS (
        SELECT 1
        FROM public.profiles AS actor_profile
        WHERE actor_profile.id = v_actor
          AND actor_profile.is_deleted IS TRUE
    ) THEN
        RAISE EXCEPTION 'A deleted account cannot perform administrative actions.'
            USING ERRCODE = '42501';
    END IF;

    IF p_report_id IS NULL OR p_report_id <= 0 THEN
        RAISE EXCEPTION 'A valid Map Report ID is required.'
            USING ERRCODE = '22023';
    END IF;

    IF v_action NOT IN ('archive', 'reinstate') THEN
        RAISE EXCEPTION 'The target action must be archive or reinstate.'
            USING ERRCODE = '22023';
    END IF;

    IF v_admin_note IS NULL THEN
        RAISE EXCEPTION 'An administrator note is required for every target action.'
            USING ERRCODE = '22023';
    END IF;

    IF pg_catalog.char_length(v_admin_note) > 2000 THEN
        RAISE EXCEPTION 'The administrator note cannot exceed 2000 characters.'
            USING ERRCODE = '22023';
    END IF;

    -- Share the same lock used by route archive/recovery and route_stops
    -- relationship mutations. The nested lifecycle RPCs take this lock too;
    -- transaction-scoped advisory locks are safely re-entrant.
    PERFORM pg_catalog.pg_advisory_xact_lock(913713, 42001);

    SELECT report_row.*
    INTO v_report
    FROM public.map_reports AS report_row
    WHERE report_row.id = p_report_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Map report not found.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_report.status IS DISTINCT FROM 'Pending' THEN
        RAISE EXCEPTION 'Only pending Map Reports can have target actions.'
            USING ERRCODE = '22023';
    END IF;

    IF (
        CASE WHEN v_report.terminal_id IS NOT NULL THEN 1 ELSE 0 END
        + CASE WHEN v_report.stop_id IS NOT NULL THEN 1 ELSE 0 END
        + CASE WHEN v_report.route_id IS NOT NULL THEN 1 ELSE 0 END
    ) <> 1 THEN
        RAISE EXCEPTION 'The Map Report does not identify exactly one target.'
            USING ERRCODE = '22023';
    END IF;

    IF v_report.terminal_id IS NOT NULL THEN
        v_target_type := 'terminal';
        v_target_id := v_report.terminal_id;

        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.terminals AS target_row
        WHERE target_row.id = v_target_id
        FOR UPDATE;

    ELSIF v_report.stop_id IS NOT NULL THEN
        v_target_type := 'stop';
        v_target_id := v_report.stop_id;

        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.stops AS target_row
        WHERE target_row.id = v_target_id
        FOR UPDATE;

    ELSE
        v_target_type := 'route';
        v_target_id := v_report.route_id;

        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.routes AS target_row
        WHERE target_row.id = v_target_id
        FOR UPDATE;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The reported target no longer exists.'
            USING ERRCODE = 'P0002';
    END IF;

    v_target_name := COALESCE(
        NULLIF(pg_catalog.btrim(v_target_name), ''),
        NULLIF(pg_catalog.btrim(v_report.target_snapshot ->> 'name'), ''),
        '#' || v_target_id::text
    );
    v_target_label := pg_catalog.initcap(v_target_type) || ': ' || v_target_name;

    IF v_action = 'archive' THEN
        IF v_target_is_deleted IS DISTINCT FROM FALSE THEN
            RAISE EXCEPTION 'The reported target is already archived or has an inconsistent deletion state.'
                USING ERRCODE = '22023';
        END IF;

        -- Existing Route Management archive logic remains authoritative.
        -- Any eligibility failure from that function/trigger aborts this
        -- entire report action, including its history, audit, and notices.
        PERFORM public.manage_transit_record(
            v_target_type,
            'archive',
            v_target_id,
            '{}'::jsonb
        );

    ELSE
        IF v_target_is_deleted IS DISTINCT FROM TRUE THEN
            RAISE EXCEPTION 'The reported target is not currently archived.'
                USING ERRCODE = '22023';
        END IF;

        IF v_target_type = 'route' THEN
            v_recovery := COALESCE(
                public.get_route_archive_recovery_status(),
                '[]'::jsonb
            );

            SELECT COALESCE(
                pg_catalog.bool_or(
                    COALESCE((recovery_row.value ->> 'canReinstate')::boolean, false)
                ),
                false
            )
            INTO v_can_reinstate
            FROM pg_catalog.jsonb_array_elements(v_recovery)
                 AS recovery_row(value)
            WHERE (recovery_row.value ->> 'routeId')::bigint = v_target_id;

            IF NOT v_can_reinstate THEN
                RAISE EXCEPTION 'The archived route cannot be safely reinstated.'
                    USING ERRCODE = '55000';
            END IF;

            PERFORM public.reinstate_archived_route(v_target_id);

        ELSE
            v_recovery := COALESCE(
                public.get_standalone_location_archive_recovery_status(),
                '[]'::jsonb
            );

            SELECT COALESCE(
                pg_catalog.bool_or(
                    COALESCE((recovery_row.value ->> 'canRestore')::boolean, false)
                ),
                false
            )
            INTO v_can_reinstate
            FROM pg_catalog.jsonb_array_elements(v_recovery)
                 AS recovery_row(value)
            WHERE recovery_row.value ->> 'entityType' = v_target_type
              AND (recovery_row.value ->> 'entityId')::bigint = v_target_id;

            IF NOT v_can_reinstate THEN
                RAISE EXCEPTION 'The archived location cannot be safely reinstated as a standalone record.'
                    USING ERRCODE = '55000';
            END IF;

            PERFORM public.reinstate_standalone_location(v_target_type, v_target_id);
        END IF;
    END IF;

    -- Verify the lifecycle RPC produced the expected state before recording
    -- a successful Map Reports action.
    IF v_target_type = 'terminal' THEN
        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.terminals AS target_row
        WHERE target_row.id = v_target_id;
    ELSIF v_target_type = 'stop' THEN
        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.stops AS target_row
        WHERE target_row.id = v_target_id;
    ELSE
        SELECT target_row.name, target_row.is_deleted
        INTO v_target_name, v_target_is_deleted
        FROM public.routes AS target_row
        WHERE target_row.id = v_target_id;
    END IF;

    IF NOT FOUND
       OR (v_action = 'archive' AND v_target_is_deleted IS DISTINCT FROM TRUE)
       OR (v_action = 'reinstate' AND v_target_is_deleted IS DISTINCT FROM FALSE)
    THEN
        RAISE EXCEPTION 'The target lifecycle operation did not reach the expected state.'
            USING ERRCODE = '40001';
    END IF;

    v_target_name := COALESCE(
        NULLIF(pg_catalog.btrim(v_target_name), ''),
        NULLIF(pg_catalog.btrim(v_report.target_snapshot ->> 'name'), ''),
        '#' || v_target_id::text
    );
    v_target_label := pg_catalog.initcap(v_target_type) || ': ' || v_target_name;

    SELECT NULLIF(pg_catalog.btrim(profile_row.display_name), '')
    INTO v_admin_display_name
    FROM public.profiles AS profile_row
    WHERE profile_row.id = v_actor;

    v_admin_display_name := COALESCE(v_admin_display_name, 'Administrator');
    v_performed_at := pg_catalog.clock_timestamp();

    INSERT INTO map_reports_internal.target_action_history (
        action_id,
        map_report_id,
        target_type,
        target_id,
        action,
        admin_user_id,
        admin_display_name_snapshot,
        admin_note,
        performed_at,
        notification_recipient_count
    )
    VALUES (
        v_action_id,
        v_report.id,
        v_target_type,
        v_target_id,
        v_action,
        v_actor,
        v_admin_display_name,
        v_admin_note,
        v_performed_at,
        0
    );

    SELECT category_row.id
    INTO v_category_id
    FROM public.admin_action_categories AS category_row
    WHERE category_row.category_key = 'map_management'
      AND category_row.is_active IS TRUE
    FOR SHARE;

    IF v_category_id IS NULL THEN
        RAISE EXCEPTION 'The Map Management audit category is missing or inactive.'
            USING ERRCODE = 'P0001';
    END IF;

    v_action_verb := CASE WHEN v_action = 'archive' THEN 'archived' ELSE 'reinstated' END;

    INSERT INTO public.admin_audit_logs (
        admin_user_id,
        admin_display_name,
        admin_username,
        category_id,
        action_key,
        action_title,
        description,
        target_type,
        target_id,
        target_label,
        metadata
    )
    VALUES (
        v_actor,
        v_admin_display_name,
        NULL,
        v_category_id,
        CASE
            WHEN v_action = 'archive' THEN 'map_report_target_archived'
            ELSE 'map_report_target_reinstated'
        END,
        CASE
            WHEN v_action = 'archive' THEN 'Map report target archived'
            ELSE 'Map report target reinstated'
        END,
        pg_catalog.format(
            '%s through Map Report #%s. Administrator note: %s',
            pg_catalog.initcap(v_action_verb),
            v_report.id,
            v_admin_note
        ),
        v_target_type,
        v_target_id::text,
        v_target_label,
        pg_catalog.jsonb_build_object(
            'map_report_id', v_report.id,
            'target_action_id', v_action_id,
            'target_type', v_target_type,
            'target_id', v_target_id,
            'target_name', v_target_name,
            'action', v_action,
            'admin_note', v_admin_note,
            'report_reason', v_report.reason,
            'previous_report_status', v_report.status
        )
    )
    RETURNING id INTO v_audit_id;

    v_notification_type := CASE
        WHEN v_action = 'archive' THEN 'map_report_target_archived'
        ELSE 'map_report_target_reinstated'
    END;
    v_notification_title := CASE
        WHEN v_action = 'archive' THEN 'Reported target archived'
        ELSE 'Reported target reinstated'
    END;
    v_notification_message := pg_catalog.format(
        'The %s "%s" you reported was %s after review.',
        v_target_type,
        v_target_name,
        v_action_verb
    );

    -- Notify one row per distinct eligible reporter for this exact target.
    -- Other Map Reports remain Pending; this action does not alter their rows.
    WITH target_reporters AS (
        SELECT DISTINCT report_row.reporter_id AS user_id
        FROM public.map_reports AS report_row
        WHERE report_row.reporter_id IS NOT NULL
          AND (
              (v_target_type = 'terminal' AND report_row.terminal_id = v_target_id)
              OR (v_target_type = 'stop' AND report_row.stop_id = v_target_id)
              OR (v_target_type = 'route' AND report_row.route_id = v_target_id)
          )
    )
    INSERT INTO public.user_notifications (
        recipient_user_id,
        category,
        notification_type,
        title,
        message,
        reason,
        related_entity_type,
        related_entity_id,
        metadata,
        deduplication_key,
        created_at
    )
    SELECT
        profile_row.id,
        'map_management',
        v_notification_type,
        v_notification_title,
        v_notification_message,
        v_admin_note,
        'map_report',
        v_report.id::text,
        pg_catalog.jsonb_build_object(
            'audit_log_id', v_audit_id,
            'target_action_id', v_action_id,
            'map_report_id', v_report.id,
            'target_type', v_target_type,
            'target_id', v_target_id,
            'target_name', v_target_name,
            'action', v_action,
            'admin_note', v_admin_note,
            'report_reason', v_report.reason,
            'occurred_at', v_performed_at
        ),
        'map_reports:target_action:' || v_action_id::text,
        v_performed_at
    FROM target_reporters AS reporter_row
    INNER JOIN public.profiles AS profile_row
        ON profile_row.id = reporter_row.user_id
    INNER JOIN public.user_roles AS role_row
        ON role_row.user_id = profile_row.id
    WHERE role_row.role::text = 'registered_user'
      AND COALESCE(profile_row.is_deleted, false) IS FALSE
    ON CONFLICT (recipient_user_id, deduplication_key)
    DO NOTHING;

    GET DIAGNOSTICS v_notification_count = ROW_COUNT;

    UPDATE map_reports_internal.target_action_history AS history_row
    SET notification_recipient_count = v_notification_count
    WHERE history_row.action_id = v_action_id;

    RETURN pg_catalog.jsonb_build_object(
        'actionId', v_action_id,
        'reportId', v_report.id,
        'targetType', v_target_type,
        'targetId', v_target_id,
        'action', v_action,
        'performedAt', v_performed_at,
        'notificationRecipientCount', v_notification_count,
        'canConfirm', true
    );
END;
$function$;

ALTER FUNCTION public.admin_apply_map_report_target_action(bigint, text, text)
    OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_apply_map_report_target_action(bigint, text, text)
    FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_apply_map_report_target_action(bigint, text, text)
    TO authenticated;

COMMENT ON FUNCTION public.admin_apply_map_report_target_action(bigint, text, text) IS
    'Atomically archives or safely reinstates the exact target of one pending Map Report, recording its required note, audit event, action history, and target-reporter notifications.';

-- ---------------------------------------------------------------------------
-- 4. Replace Map Report status update rules without changing its API contract.
--
--    Reviewed is Confirm and is accepted only after a successful target action
--    exists for this exact report/target. Dismissed requires a nonblank note
--    and sends one notification only to this report''s eligible reporter.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_map_report_status(
    p_report_id bigint,
    p_new_status text,
    p_admin_note text
)
RETURNS TABLE(
    report_id bigint,
    report_status text,
    reviewer_id uuid,
    reviewed_at timestamptz,
    saved_admin_note text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_admin_id uuid := auth.uid();
    v_role text;
    v_report public.map_reports%ROWTYPE;

    v_category_id uuid;
    v_admin_display_name text;
    v_admin_username text;

    v_target_type text;
    v_target_id bigint;
    v_target_name text;
    v_target_label text;

    v_admin_note text := NULLIF(
        pg_catalog.regexp_replace(
            COALESCE(p_admin_note, ''),
            '^[[:space:]]+|[[:space:]]+$',
            '',
            'g'
        ),
        ''
    );
    v_now timestamptz := pg_catalog.clock_timestamp();
BEGIN
    IF v_admin_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT role_row.role::text
    INTO v_role
    FROM public.user_roles AS role_row
    WHERE role_row.user_id = v_admin_id;

    IF v_role IS DISTINCT FROM 'admin' THEN
        RAISE EXCEPTION 'Administrator access is required.'
            USING ERRCODE = '42501';
    END IF;

    IF p_report_id IS NULL OR p_report_id <= 0 THEN
        RAISE EXCEPTION 'A valid Map Report ID is required.'
            USING ERRCODE = '22023';
    END IF;

    IF p_new_status IS NULL OR p_new_status NOT IN ('Reviewed', 'Dismissed') THEN
        RAISE EXCEPTION 'The new status must be Reviewed or Dismissed.'
            USING ERRCODE = '22023';
    END IF;

    IF v_admin_note IS NOT NULL
       AND pg_catalog.char_length(v_admin_note) > 2000 THEN
        RAISE EXCEPTION 'The administrator note cannot exceed 2000 characters.'
            USING ERRCODE = '22023';
    END IF;

    IF p_new_status = 'Dismissed' AND v_admin_note IS NULL THEN
        RAISE EXCEPTION 'An administrator note is required to dismiss a Map Report.'
            USING ERRCODE = '22023';
    END IF;

    SELECT report_row.*
    INTO v_report
    FROM public.map_reports AS report_row
    WHERE report_row.id = p_report_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Map report not found.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_report.status IS DISTINCT FROM 'Pending' THEN
        RAISE EXCEPTION 'Only pending Map Reports can be confirmed or dismissed.'
            USING ERRCODE = '22023';
    END IF;

    IF (
        CASE WHEN v_report.terminal_id IS NOT NULL THEN 1 ELSE 0 END
        + CASE WHEN v_report.stop_id IS NOT NULL THEN 1 ELSE 0 END
        + CASE WHEN v_report.route_id IS NOT NULL THEN 1 ELSE 0 END
    ) <> 1 THEN
        RAISE EXCEPTION 'The Map Report does not identify exactly one target.'
            USING ERRCODE = '22023';
    END IF;

    IF v_report.terminal_id IS NOT NULL THEN
        v_target_type := 'terminal';
        v_target_id := v_report.terminal_id;
    ELSIF v_report.stop_id IS NOT NULL THEN
        v_target_type := 'stop';
        v_target_id := v_report.stop_id;
    ELSE
        v_target_type := 'route';
        v_target_id := v_report.route_id;
    END IF;

    IF p_new_status = 'Reviewed'
       AND NOT EXISTS (
            SELECT 1
            FROM map_reports_internal.target_action_history AS history_row
            WHERE history_row.map_report_id = v_report.id
              AND history_row.target_type = v_target_type
              AND history_row.target_id = v_target_id
       ) THEN
        RAISE EXCEPTION 'A Map Report can be confirmed only after a successful target action.'
            USING ERRCODE = '55000';
    END IF;

    v_target_name := NULLIF(
        pg_catalog.btrim(v_report.target_snapshot ->> 'name'),
        ''
    );
    v_target_label := pg_catalog.initcap(v_target_type)
        || ': '
        || COALESCE(v_target_name, '#' || v_target_id::text);

    UPDATE public.map_reports AS report_row
    SET
        status = p_new_status,
        reviewed_by = v_admin_id,
        reviewed_at = v_now,
        admin_note = v_admin_note,
        updated_at = v_now
    WHERE report_row.id = p_report_id;

    SELECT category_row.id
    INTO v_category_id
    FROM public.admin_action_categories AS category_row
    WHERE category_row.category_key = 'map_management'
      AND category_row.is_active IS TRUE
    FOR SHARE;

    IF v_category_id IS NULL THEN
        RAISE EXCEPTION 'The Map Management audit category is missing or inactive.'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT
        NULLIF(pg_catalog.btrim(profile_row.display_name), ''),
        NULLIF(pg_catalog.btrim(profile_row.username), '')
    INTO
        v_admin_display_name,
        v_admin_username
    FROM public.profiles AS profile_row
    WHERE profile_row.id = v_admin_id;

    v_admin_display_name := COALESCE(
        v_admin_display_name,
        v_admin_username,
        'Administrator'
    );

    INSERT INTO public.admin_audit_logs (
        admin_user_id,
        admin_display_name,
        admin_username,
        category_id,
        action_key,
        action_title,
        description,
        target_type,
        target_id,
        target_label,
        metadata
    )
    VALUES (
        v_admin_id,
        v_admin_display_name,
        v_admin_username,
        v_category_id,
        'map_report_status_updated',
        CASE
            WHEN p_new_status = 'Reviewed' THEN 'Map report confirmed'
            ELSE 'Map report dismissed'
        END,
        pg_catalog.format(
            'Map report #%s for %s changed from Pending to %s.',
            v_report.id,
            v_target_label,
            p_new_status
        ),
        'map_report',
        v_report.id::text,
        v_target_label,
        pg_catalog.jsonb_build_object(
            'map_report_id', v_report.id,
            'report_target_type', v_target_type,
            'report_target_id', v_target_id,
            'reason', v_report.reason,
            'previous_status', v_report.status,
            'new_status', p_new_status,
            'admin_note', v_admin_note,
            'context_route_id', v_report.context_route_id
        )
    );

    IF p_new_status = 'Dismissed' THEN
        INSERT INTO public.user_notifications (
            recipient_user_id,
            category,
            notification_type,
            title,
            message,
            reason,
            related_entity_type,
            related_entity_id,
            metadata,
            deduplication_key,
            created_at
        )
        SELECT
            profile_row.id,
            'map_management',
            'map_report_dismissed',
            'Map report dismissed',
            pg_catalog.format(
                'Your map report for %s was dismissed after review.',
                v_target_label
            ),
            v_admin_note,
            'map_report',
            v_report.id::text,
            pg_catalog.jsonb_build_object(
                'map_report_id', v_report.id,
                'target_type', v_target_type,
                'target_id', v_target_id,
                'target_label', v_target_label,
                'report_reason', v_report.reason,
                'admin_note', v_admin_note,
                'new_status', p_new_status,
                'occurred_at', v_now
            ),
            'map_reports:dismissed:' || v_report.id::text,
            v_now
        FROM public.profiles AS profile_row
        INNER JOIN public.user_roles AS role_row
            ON role_row.user_id = profile_row.id
        WHERE profile_row.id = v_report.reporter_id
          AND role_row.role::text = 'registered_user'
          AND COALESCE(profile_row.is_deleted, false) IS FALSE
        ON CONFLICT (recipient_user_id, deduplication_key)
        DO NOTHING;

    END IF;

    RETURN QUERY
    SELECT
        report_row.id,
        report_row.status,
        report_row.reviewed_by,
        report_row.reviewed_at,
        report_row.admin_note
    FROM public.map_reports AS report_row
    WHERE report_row.id = p_report_id;
END;
$function$;

ALTER FUNCTION public.admin_update_map_report_status(bigint, text, text)
    OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_update_map_report_status(bigint, text, text)
    FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_update_map_report_status(bigint, text, text)
    TO authenticated;

COMMENT ON FUNCTION public.admin_update_map_report_status(bigint, text, text) IS
    'Confirms a pending Map Report only after its exact target has a successful action, or dismisses it with a required note and reporter-only notification.';

COMMIT;
