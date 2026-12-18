-- CST-01 maker/checker and durable document archive (additive migration).
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS created_by_user_id bigint REFERENCES public.user_master(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS maker_checked_by bigint REFERENCES public.user_master(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS maker_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS verified_by_user_id bigint REFERENCES public.user_master(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS tab_verification_status jsonb NOT NULL DEFAULT
    '{"tab1":{"confirmed":false},"tab2":{"confirmed":false},"tab3":{"confirmed":false},"tab4":{"confirmed":false},"tab5":{"confirmed":false}}'::jsonb;

CREATE TABLE IF NOT EXISTS public.cst_customer_documents (
  document_id bigserial PRIMARY KEY,
  company_id integer NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  customer_id bigint NOT NULL REFERENCES public.customers(customer_id) ON DELETE CASCADE,
  tab_key text NOT NULL DEFAULT 'tab4',
  document_key text NOT NULL,
  document_name text NOT NULL,
  document_type text,
  document_number text,
  applicable boolean NOT NULL DEFAULT true,
  file_name text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/jpg','image/png','image/webp')),
  file_size bigint NOT NULL CHECK (file_size >= 0 AND file_size <= 5242880),
  file_content bytea NOT NULL,
  file_url text NOT NULL,
  uploaded_by bigint REFERENCES public.user_master(user_id) ON DELETE SET NULL,
  uploaded_by_name text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  verification_status text NOT NULL DEFAULT 'Pending'
    CHECK (verification_status IN ('Pending','Verified','Rejected','Correction Required')),
  verified_by bigint REFERENCES public.user_master(user_id) ON DELETE SET NULL,
  verified_by_name text,
  verified_at timestamptz,
  verifier_remark text,
  request_id bigint REFERENCES public.cst_customer_document_requests(request_id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS cst_customer_documents_customer_idx
  ON public.cst_customer_documents(company_id, customer_id, is_active, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS cst_customer_documents_request_idx
  ON public.cst_customer_documents(request_id) WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.cst_customer_document_types (
  document_type_id bigserial PRIMARY KEY,
  type_code text NOT NULL UNIQUE,
  type_name text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.cst_customer_document_types(type_code,type_name) VALUES
 ('CONTRACT','Contract / Agreement'),
 ('LICENSE','License / Registration'),
 ('CERTIFICATE','Certificate'),
 ('INSURANCE','Insurance'),
 ('BANK','Banking Document'),
 ('TAX','Tax Document'),
 ('SAFETY','Safety / Compliance'),
 ('OTHER','Other')
ON CONFLICT (type_code) DO NOTHING;

ALTER TABLE public.cst_customer_document_requests
  ADD COLUMN IF NOT EXISTS document_type text,
  ADD COLUMN IF NOT EXISTS uploaded_document_id bigint REFERENCES public.cst_customer_documents(document_id) ON DELETE SET NULL;

ALTER TABLE public.cst_customer_verification_checks
  ADD COLUMN IF NOT EXISTS tab_key text,
  ADD COLUMN IF NOT EXISTS verified_by_user_id bigint REFERENCES public.user_master(user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS document_id bigint REFERENCES public.cst_customer_documents(document_id) ON DELETE SET NULL;

ALTER TABLE public.cst_customer_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cst_customer_document_types ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cst_customer_documents_service_all ON public.cst_customer_documents;
CREATE POLICY cst_customer_documents_service_all ON public.cst_customer_documents
  FOR ALL TO service_role USING (true) WITH CHECK (true);
GRANT ALL ON public.cst_customer_documents TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.cst_customer_documents_document_id_seq TO service_role;
REVOKE ALL ON public.cst_customer_documents FROM anon, authenticated;
REVOKE ALL ON public.cst_customer_document_types FROM anon, authenticated;
DROP POLICY IF EXISTS cst_customer_document_types_read_active ON public.cst_customer_document_types;
CREATE POLICY cst_customer_document_types_read_active ON public.cst_customer_document_types
  FOR SELECT TO authenticated USING (is_active = TRUE);
GRANT SELECT ON public.cst_customer_document_types TO authenticated;
