-- GEN-001 Vehicle Foundation linked records.
-- Additive only: the existing vehicle identity table and legacy archives are preserved.
ALTER TABLE public.mst_vehicles
  ADD COLUMN IF NOT EXISTS original_factory_class VARCHAR(120),
  ADD COLUMN IF NOT EXISTS original_factory_variant VARCHAR(120),
  ADD COLUMN IF NOT EXISTS original_manufacturing_country VARCHAR(100),
  ADD COLUMN IF NOT EXISTS record_stage VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by BIGINT REFERENCES public.user_master(user_id);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_registrations (
 registration_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
 registration_type VARCHAR(20) NOT NULL CHECK(registration_type IN ('TEMPORARY','PERMANENT')), registration_number VARCHAR(40) NOT NULL,
 issue_date DATE, valid_until DATE, registration_state VARCHAR(100), registering_authority VARCHAR(160), rc_reference VARCHAR(120),
 is_current BOOLEAN NOT NULL DEFAULT TRUE, change_reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
 CHECK(valid_until IS NULL OR issue_date IS NULL OR valid_until>=issue_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicle_registrations_number_uq ON public.mst_vehicle_registrations(company_id,UPPER(BTRIM(registration_number)));
CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicle_registrations_current_type_uq ON public.mst_vehicle_registrations(company_id,vehicle_id,registration_type) WHERE is_current;
CREATE INDEX IF NOT EXISTS mst_vehicle_registrations_vehicle_idx ON public.mst_vehicle_registrations(company_id,vehicle_id,created_at DESC);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_acquisitions (
 acquisition_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
 acquisition_type VARCHAR(20) NOT NULL CHECK(acquisition_type IN ('PURCHASE','TRANSFER','LEASE','OTHER')),
 acquisition_date DATE, invoice_number VARCHAR(100), invoice_date DATE, seller_supplier_name VARCHAR(180), seller_gstin VARCHAR(15),
 taxable_value NUMERIC(14,2), cgst_amount NUMERIC(14,2), sgst_amount NUMERIC(14,2), igst_amount NUMERIC(14,2), total_amount NUMERIC(14,2),
 purchase_order_reference VARCHAR(100), currency_code VARCHAR(3) NOT NULL DEFAULT 'INR', remarks TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
 modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), modified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
 CHECK(taxable_value IS NULL OR taxable_value>=0), CHECK(cgst_amount IS NULL OR cgst_amount>=0),
 CHECK(sgst_amount IS NULL OR sgst_amount>=0), CHECK(igst_amount IS NULL OR igst_amount>=0), CHECK(total_amount IS NULL OR total_amount>=0)
);
CREATE INDEX IF NOT EXISTS mst_vehicle_acquisitions_vehicle_idx ON public.mst_vehicle_acquisitions(company_id,vehicle_id,acquisition_date DESC);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_ownership_history (
 ownership_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT, owner_name VARCHAR(180) NOT NULL,
 owner_type VARCHAR(30) NOT NULL, owner_pan VARCHAR(10), owner_gstin VARCHAR(15), effective_from DATE NOT NULL, effective_to DATE,
 is_current BOOLEAN NOT NULL DEFAULT TRUE, change_reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
 CHECK(effective_to IS NULL OR effective_to>=effective_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicle_ownership_current_uq ON public.mst_vehicle_ownership_history(company_id,vehicle_id) WHERE is_current;
CREATE INDEX IF NOT EXISTS mst_vehicle_ownership_vehicle_idx ON public.mst_vehicle_ownership_history(company_id,vehicle_id,effective_from DESC);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_asset_ownership (
 asset_ownership_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT, asset_owner_name VARCHAR(180) NOT NULL,
 asset_owner_type VARCHAR(30), effective_from DATE NOT NULL, effective_to DATE, is_current BOOLEAN NOT NULL DEFAULT TRUE,
 change_reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
 CHECK(effective_to IS NULL OR effective_to>=effective_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicle_asset_ownership_current_uq ON public.mst_vehicle_asset_ownership(company_id,vehicle_id) WHERE is_current;

CREATE TABLE IF NOT EXISTS public.mst_vehicle_document_types (
 document_type_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 document_category VARCHAR(40) NOT NULL, document_type_name VARCHAR(120) NOT NULL, is_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
 requires_validity BOOLEAN NOT NULL DEFAULT FALSE, status VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Inactive')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
 UNIQUE(company_id,document_category,document_type_name)
);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_documents (
 document_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), document_code VARCHAR(24) NOT NULL,
 company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
 document_category VARCHAR(40) NOT NULL, document_type_id UUID REFERENCES public.mst_vehicle_document_types(document_type_id) ON DELETE RESTRICT,
 document_name VARCHAR(180) NOT NULL, document_number VARCHAR(120), document_date DATE, issuing_authority VARCHAR(180),
 valid_from DATE, valid_until DATE,
 copy_type VARCHAR(24) NOT NULL DEFAULT 'SCANNED_COPY' CHECK(copy_type IN ('ORIGINAL','DUPLICATE','CERTIFIED_COPY','SCANNED_COPY')),
 verification_status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK(verification_status IN ('PENDING','VERIFIED','REJECTED','NOT_REQUIRED')),
 original_filename VARCHAR(255), content_type VARCHAR(120), file_size_bytes BIGINT, file_sha256 VARCHAR(64), file_data BYTEA,
 remarks TEXT, uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), uploaded_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
 verified_at TIMESTAMPTZ, verified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT, verification_remarks TEXT,
 CHECK(valid_until IS NULL OR valid_from IS NULL OR valid_until>=valid_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicle_documents_code_uq ON public.mst_vehicle_documents(company_id,document_code);
CREATE INDEX IF NOT EXISTS mst_vehicle_documents_vehicle_idx ON public.mst_vehicle_documents(company_id,vehicle_id,uploaded_at DESC);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_verification_checks (
 check_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT, check_code VARCHAR(50) NOT NULL,
 check_label VARCHAR(120) NOT NULL, check_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
 CHECK(check_status IN ('PENDING','VERIFIED','REJECTED','NOT_APPLICABLE')),
 verified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT, verified_at TIMESTAMPTZ, remarks TEXT,
 rejection_reason TEXT, evidence_document_id UUID REFERENCES public.mst_vehicle_documents(document_id) ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 modified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT, UNIQUE(company_id,vehicle_id,check_code)
);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_approval_history (
 approval_event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
 event_type VARCHAR(20) NOT NULL CHECK(event_type IN ('DRAFT_SAVED','SUBMITTED','IN_REVIEW','APPROVED','REJECTED','RESUBMITTED')),
 from_status VARCHAR(20), to_status VARCHAR(20) NOT NULL, remarks TEXT, event_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 event_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS mst_vehicle_approval_history_vehicle_idx ON public.mst_vehicle_approval_history(company_id,vehicle_id,event_at DESC);

DO $$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY['mst_vehicle_registrations','mst_vehicle_acquisitions','mst_vehicle_ownership_history','mst_vehicle_asset_ownership','mst_vehicle_document_types','mst_vehicle_documents','mst_vehicle_verification_checks','mst_vehicle_approval_history']
 LOOP EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t); END LOOP;
END $$;

UPDATE public.mst_form_register SET description='Vehicle foundation: factory identity, technical DNA, acquisition, ownership, registration history, documents, verification and approval workflow.' WHERE form_code='GEN-001';
