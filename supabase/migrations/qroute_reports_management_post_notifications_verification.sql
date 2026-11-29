-- Run after installing qroute_reports_management_post_notifications.sql.
-- Read-only verification of the function, trigger, and execute permissions.

SELECT
    to_regprocedure(
        'public.admin_set_reported_post_visibility(uuid,boolean,uuid)'
    ) AS reports_visibility_rpc,
    to_regprocedure(
        'public.notify_reports_management_post_hidden_from_audit_log()'
    ) AS notification_trigger_function,
    EXISTS (
        SELECT 1
        FROM pg_catalog.pg_trigger AS trigger_row
        JOIN pg_catalog.pg_class AS table_row
            ON table_row.oid = trigger_row.tgrelid
        JOIN pg_catalog.pg_namespace AS schema_row
            ON schema_row.oid = table_row.relnamespace
        WHERE schema_row.nspname = 'public'
          AND table_row.relname = 'admin_audit_logs'
          AND trigger_row.tgname =
              'zzzzzz_notify_reports_management_post_hidden_audit'
          AND NOT trigger_row.tgisinternal
          AND trigger_row.tgenabled = 'O'
    ) AS notification_trigger_enabled,
    has_function_privilege(
        'service_role',
        'public.admin_set_reported_post_visibility(uuid,boolean,uuid)',
        'EXECUTE'
    ) AS service_role_can_execute_rpc,
    has_function_privilege(
        'authenticated',
        'public.admin_set_reported_post_visibility(uuid,boolean,uuid)',
        'EXECUTE'
    ) AS authenticated_can_execute_rpc;

SELECT
    trigger_row.tgname AS trigger_name,
    trigger_row.tgenabled AS trigger_state,
    pg_catalog.pg_get_triggerdef(trigger_row.oid) AS trigger_definition,
    pg_catalog.pg_get_functiondef(trigger_row.tgfoid) AS trigger_function_definition
FROM pg_catalog.pg_trigger AS trigger_row
JOIN pg_catalog.pg_class AS table_row
    ON table_row.oid = trigger_row.tgrelid
JOIN pg_catalog.pg_namespace AS schema_row
    ON schema_row.oid = table_row.relnamespace
WHERE schema_row.nspname = 'public'
  AND table_row.relname = 'admin_audit_logs'
  AND trigger_row.tgname =
      'zzzzzz_notify_reports_management_post_hidden_audit'
  AND NOT trigger_row.tgisinternal;
