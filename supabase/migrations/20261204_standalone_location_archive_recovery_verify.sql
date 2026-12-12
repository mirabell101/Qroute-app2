-- QRoute: read-only verification for standalone stop/terminal archive recovery.
-- Run after applying 20261204_standalone_location_archive_recovery.sql.

-- 1. Tables, triggers, RLS and direct table privileges.
SELECT
    namespace.nspname AS schema_name,
    relation.relname AS table_name,
    pg_catalog.pg_get_userbyid(relation.relowner) AS table_owner,
    relation.relrowsecurity AS rls_enabled,
    relation.relforcerowsecurity AS rls_forced,
    has_table_privilege('anon', relation.oid, 'SELECT') AS anon_can_select,
    has_table_privilege('authenticated', relation.oid, 'SELECT') AS authenticated_can_select,
    has_table_privilege('service_role', relation.oid, 'SELECT') AS service_role_can_select,
    has_table_privilege('anon', relation.oid, 'INSERT') AS anon_can_insert,
    has_table_privilege('authenticated', relation.oid, 'INSERT') AS authenticated_can_insert,
    has_table_privilege('service_role', relation.oid, 'INSERT') AS service_role_can_insert,
    (
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'name', policy.policyname,
                    'roles', policy.roles,
                    'command', policy.cmd,
                    'using', policy.qual,
                    'with_check', policy.with_check
                )
                ORDER BY policy.policyname
            ),
            '[]'::jsonb
        )
        FROM pg_catalog.pg_policies AS policy
        WHERE policy.schemaname = namespace.nspname
          AND policy.tablename = relation.relname
    ) AS rls_policies
FROM pg_catalog.pg_class AS relation
JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
WHERE namespace.nspname = 'route_management_internal'
  AND relation.relname IN (
      'route_archive_operations',
      'route_archive_location_snapshots',
      'route_archive_standalone_location_operations'
  )
ORDER BY relation.relname;

-- 2. Confirm trigger presence and target tables.
SELECT
    table_row.relname AS table_name,
    trigger_row.tgname AS trigger_name,
    pg_catalog.pg_get_triggerdef(trigger_row.oid, true) AS trigger_definition,
    function_row.proname AS trigger_function,
    function_row.prosecdef AS function_security_definer,
    function_row.proconfig AS function_settings
FROM pg_catalog.pg_trigger AS trigger_row
JOIN pg_catalog.pg_class AS table_row
    ON table_row.oid = trigger_row.tgrelid
JOIN pg_catalog.pg_namespace AS table_schema
    ON table_schema.oid = table_row.relnamespace
JOIN pg_catalog.pg_proc AS function_row
    ON function_row.oid = trigger_row.tgfoid
WHERE NOT trigger_row.tgisinternal
  AND table_schema.nspname = 'public'
  AND table_row.relname IN ('routes', 'stops', 'terminals')
  AND trigger_row.tgname IN (
      'trg_capture_route_archive',
      'trg_capture_standalone_stop_archive',
      'trg_capture_standalone_terminal_archive',
      'lock_route_management_stop_archive_updates',
      'lock_route_management_terminal_archive_updates'
  )
ORDER BY table_row.relname, trigger_row.tgname;

-- 3. Confirm public RPC security and grants.
SELECT
    p.proname AS function_name,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
    pg_catalog.pg_get_userbyid(p.proowner) AS owner,
    p.prosecdef AS security_definer,
    p.proconfig AS function_settings,
    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
    has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_can_execute
FROM pg_catalog.pg_proc AS p
JOIN pg_catalog.pg_namespace AS n
    ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'get_route_archive_recovery_status',
      'reinstate_archived_route',
      'reconcile_restored_route_archive',
      'get_standalone_location_archive_recovery_status',
      'reinstate_standalone_location'
  )
ORDER BY p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid);

-- 4. Confirm no client policies were added to the standalone operation table.
SELECT *
FROM pg_catalog.pg_policies
WHERE schemaname = 'route_management_internal'
  AND tablename = 'route_archive_standalone_location_operations';

-- Expected:
--   * The new operation table has RLS enabled and no policies.
--   * anon/authenticated/service_role have no direct SELECT/INSERT privilege.
--   * The two standalone capture triggers and two statement-level lock triggers exist.
--   * The two public RPCs are SECURITY DEFINER, anon=false, authenticated=true.
--   * Route archive functions remain present with their existing permissions.
--
-- Do not test the restore RPC in SQL Editor unless it has a real authenticated
-- admin JWT context. Test through the authenticated Route Management API.
