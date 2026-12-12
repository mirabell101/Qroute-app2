BEGIN;

-- ============================================================================
-- QRoute My Map Reports
--
-- Users may read only a safe projection of their own Map Reports. The read RPC
-- derives the reporter identity from auth.uid(); it accepts no user ID input.
-- Internal administrator notes and reviewer account IDs are not returned.
-- Existing submission and administrator review RPCs are not modified.
-- ============================================================================

DO $preflight$
DECLARE
    v_missing text[] := ARRAY[]::text[];
    v_column text;
BEGIN
    IF pg_catalog.to_regclass('public.map_reports') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.map_reports');
    END IF;

    IF pg_catalog.to_regclass('public.user_roles') IS NULL THEN
        v_missing := pg_catalog.array_append(v_missing, 'public.user_roles');
    END IF;

    IF pg_catalog.cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'My Map Reports prerequisites are missing: %',
            pg_catalog.array_to_string(v_missing, ', ')
            USING ERRCODE = '55000';
    END IF;

    FOREACH v_column IN ARRAY ARRAY[
        'id',
        'reporter_id',
        'terminal_id',
        'stop_id',
        'route_id',
        'context_route_id',
        'reason',
        'description',
        'target_snapshot',
        'status',
        'reviewed_at',
        'created_at',
        'updated_at'
    ] LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_attribute AS attribute_row
            WHERE attribute_row.attrelid = 'public.map_reports'::regclass
              AND attribute_row.attname = v_column
              AND attribute_row.attnum > 0
              AND NOT attribute_row.attisdropped
        ) THEN
            v_missing := pg_catalog.array_append(
                v_missing,
                'public.map_reports.' || v_column
            );
        END IF;
    END LOOP;

    IF pg_catalog.cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'My Map Reports schema is missing required columns: %',
            pg_catalog.array_to_string(v_missing, ', ')
            USING ERRCODE = '55000';
    END IF;
END;
$preflight$;

-- ---------------------------------------------------------------------------
-- 1. Remove direct client access to map_reports.
--
-- Map report submission remains through submit_map_report(). Admin reads and
-- writes remain on the existing authenticated Express/service-role path.
-- No authenticated browser feature should directly select or mutate this
-- table; user report history is exposed only through the owner-scoped RPC.
-- ---------------------------------------------------------------------------
ALTER TABLE public.map_reports ENABLE ROW LEVEL SECURITY;

DO $policies$
DECLARE
    v_policy record;
BEGIN
    -- Remove any existing permissive SELECT or ALL policy. PostgreSQL combines
    -- permissive policies with OR, so leaving an older broad policy in place
    -- could defeat an owner-only policy added later.
    FOR v_policy IN
        SELECT policy_row.policyname
        FROM pg_catalog.pg_policies AS policy_row
        WHERE policy_row.schemaname = 'public'
          AND policy_row.tablename = 'map_reports'
          AND policy_row.cmd IN ('SELECT', 'ALL')
    LOOP
        EXECUTE pg_catalog.format(
            'DROP POLICY %I ON public.map_reports',
            v_policy.policyname
        );
    END LOOP;
END;
$policies$;

-- Strip table-level grants and any earlier column-level SELECT grants from
-- browser roles. A service-role backend remains unaffected by these revokes.
REVOKE ALL PRIVILEGES ON TABLE public.map_reports
    FROM PUBLIC, anon, authenticated;

DO $column_grants$
DECLARE
    v_column text;
BEGIN
    FOR v_column IN
        SELECT attribute_row.attname
        FROM pg_catalog.pg_attribute AS attribute_row
        WHERE attribute_row.attrelid = 'public.map_reports'::regclass
          AND attribute_row.attnum > 0
          AND NOT attribute_row.attisdropped
    LOOP
        EXECUTE pg_catalog.format(
            'REVOKE SELECT (%I) ON TABLE public.map_reports FROM PUBLIC, anon, authenticated',
            v_column
        );
    END LOOP;
END;
$column_grants$;

-- Defense in depth if a future migration grants SELECT to authenticated again.
-- Direct browser table privileges remain revoked by this migration.
CREATE POLICY map_reports_select_own
    ON public.map_reports
    FOR SELECT
    TO authenticated
    USING (reporter_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Owner-scoped read RPC.
--
-- Important privacy properties:
--   * No p_user_id parameter exists.
--   * auth.uid() is the only source of reporter identity.
--   * Only registered_user and admin roles may call it.
--   * The projection excludes reviewed_by and admin_note.
--   * Results are ordered newest first, with ID as a stable tie-breaker.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_map_reports()
RETURNS TABLE (
    id bigint,
    terminal_id bigint,
    stop_id bigint,
    route_id bigint,
    context_route_id bigint,
    reason text,
    description text,
    target_snapshot jsonb,
    status text,
    reviewed_at timestamptz,
    created_at timestamptz,
    updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_user_id uuid := auth.uid();
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required to view Map Reports.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.user_roles AS role_row
        WHERE role_row.user_id = v_user_id
          AND role_row.role::text IN ('registered_user', 'admin')
    ) THEN
        RAISE EXCEPTION 'Only registered users may view Map Reports.'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT
        report_row.id,
        report_row.terminal_id,
        report_row.stop_id,
        report_row.route_id,
        report_row.context_route_id,
        report_row.reason::text,
        report_row.description,
        report_row.target_snapshot,
        report_row.status::text,
        report_row.reviewed_at,
        report_row.created_at,
        report_row.updated_at
    FROM public.map_reports AS report_row
    WHERE report_row.reporter_id = v_user_id
    ORDER BY
        report_row.created_at DESC,
        report_row.id DESC;
END;
$function$;

ALTER FUNCTION public.get_my_map_reports() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_map_reports()
    FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_map_reports()
    TO authenticated;

COMMENT ON FUNCTION public.get_my_map_reports() IS
    'Returns a safe Map Reports projection for auth.uid() only; does not accept a caller-supplied reporter ID.';

COMMIT;
