SET LOCAL lock_timeout = '3s';
-- Reuse the existing verified unique index; this does not rewrite business records.
ALTER TABLE public.lead_import_errors ADD CONSTRAINT lead_import_errors_pk PRIMARY KEY USING INDEX lead_import_errors_pk;
