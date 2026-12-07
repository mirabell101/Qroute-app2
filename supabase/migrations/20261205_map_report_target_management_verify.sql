-- Run after 20261205_map_report_target_management.sql.
-- This checks installation/security metadata only. It does not execute an
-- archive, restore, confirm, dismiss, or notification-producing action.

-- 1. Public RPCs must be SECURITY DEFINER with an empty search_path,
--    callable by authenticated only (not anon or service_role).
SELECT
    procedure_row.proname AS function_name,
    pg_catalog.pg_get_function_identity_arguments(procedure_row.oid) AS arguments,
    pg_catalog.pg_get_userbyid(procedure_row.proowner) AS owner,
    procedure_row.prosecdef AS security_definer,
    procedure_row.proconfig AS function_settings,
    has_function_privilege('anon', procedure_row.oid, 'EXECUTE') AS anon_can_execute,
    has_function_privilege('authenticated', procedure_row.oid, 'EXECUTE') AS authenticated_can_execute,
    has_function_privilege('service_role', procedure_row.oid, 'EXECUTE') AS service_role_can_execute
FROM pg_catalog.pg_proc AS procedure_row
JOIN pg_catalog.pg_namespace AS namespace_row
    ON namespace_row.oid = procedure_row.pronamespace
WHERE namespace_row.nspname = 'public'
  AND procedure_row.proname IN (
      'admin_get_map_report_target_management_state',
      'admin_apply_map_report_target_action',
      'admin_update_map_report_status'
  )
ORDER BY procedure_row.proname;

-- 2. Private action history must have RLS enabled/forced and no direct
--    privileges for API roles.
SELECT
    namespace_row.nspname AS schema_name,
    table_row.relname AS table_name,
    table_row.relrowsecurity AS rls_enabled,
    table_row.relforcerowsecurity AS rls_forced,
    has_table_privilege('anon', table_row.oid, 'SELECT') AS anon_can_select,
    has_table_privilege('authenticated', table_row.oid, 'SELECT') AS authenticated_can_select,
    has_table_privilege('service_role', table_row.oid, 'SELECT') AS service_role_can_select,
    has_schema_privilege('anon', namespace_row.oid, 'USAGE') AS anon_schema_usage,
    has_schema_privilege('authenticated', namespace_row.oid, 'USAGE') AS authenticated_schema_usage,
    has_schema_privilege('service_role', namespace_row.oid, 'USAGE') AS service_role_schema_usage
FROM pg_catalog.pg_class AS table_row
JOIN pg_catalog.pg_namespace AS namespace_row
    ON namespace_row.oid = table_row.relnamespace
WHERE namespace_row.nspname = 'map_reports_internal'
  AND table_row.relname = 'target_action_history';

-- 3. The required Map Management audit category must remain active.
SELECT
    category_row.id,
    category_row.category_key,
    category_row.is_active
FROM public.admin_action_categories AS category_row
WHERE category_row.category_key = 'map_management';

-- Expected:
--   * Exactly 3 public RPC rows are returned.
--   * Each RPC is owned by postgres, SECURITY DEFINER, and search_path="".
--   * anon_can_execute=false, authenticated_can_execute=true,
--     service_role_can_execute=false for all 3 RPCs.
--   * target_action_history has rls_enabled=true and rls_forced=true.
--   * All API role table/schema access flags are false.
--   * The map_management category is active.
--
-- Do not manually call the action/status RPCs from SQL Editor: they require a
-- real authenticated administrator JWT context and mutate live records.
