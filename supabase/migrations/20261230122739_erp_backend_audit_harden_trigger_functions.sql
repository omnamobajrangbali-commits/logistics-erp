-- Restrict internal event-trigger privileges without disabling the trigger.
SET LOCAL lock_timeout = '3s';
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
-- These four functions were inspected: their table references are schema-qualified
-- and all other functions/types are built-ins.
ALTER FUNCTION public.create_default_branch_for_company() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.enq_touch_modified_at() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.generate_customer_code() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.sync_enquiry_status_columns() SET search_path = pg_catalog, public, pg_temp;
