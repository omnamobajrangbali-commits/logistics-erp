-- ============================================================================
-- RAJA LOGISTICS ERP — CUSTOMER MASTER (CST-01) & VERIFICATION DESK MIGRATION
-- Idempotent PostgreSQL / Supabase Migration Script
-- ============================================================================

-- 1. Supabase Storage Bucket for KYC & Verification Attachments
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'customer-kyc-docs',
            'customer-kyc-docs',
            false,
            5242880,
            ARRAY['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']
        )
        ON CONFLICT (id) DO UPDATE SET
            file_size_limit = COALESCE(storage.buckets.file_size_limit, EXCLUDED.file_size_limit),
            allowed_mime_types = COALESCE(storage.buckets.allowed_mime_types, EXCLUDED.allowed_mime_types);
    END IF;
END $$;

-- Storage RLS Policies (Safe creation when storage.objects exists)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'raja_erp_kyc_docs_select'
        ) THEN
            CREATE POLICY raja_erp_kyc_docs_select ON storage.objects
                FOR SELECT TO authenticated
                USING (bucket_id = 'customer-kyc-docs');
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'raja_erp_kyc_docs_insert'
        ) THEN
            CREATE POLICY raja_erp_kyc_docs_insert ON storage.objects
                FOR INSERT TO authenticated
                WITH CHECK (bucket_id = 'customer-kyc-docs');
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'raja_erp_kyc_docs_update'
        ) THEN
            CREATE POLICY raja_erp_kyc_docs_update ON storage.objects
                FOR UPDATE TO authenticated
                USING (bucket_id = 'customer-kyc-docs');
        END IF;
    END IF;
END $$;

-- 2. Future-Ready RBAC, Maker-Checker & Tab Verification Columns on public.customers
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS maker_checked_by VARCHAR(120);
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS maker_checked_at TIMESTAMPTZ;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS verified_by_user_id BIGINT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS address_proof_number VARCHAR(120);
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS tab_verification_status JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS other_documents JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS additional_doc_requests JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS verification_remarks TEXT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS superadmin_override JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. Others Document Type Lookup Table
CREATE TABLE IF NOT EXISTS public.customer_doc_types (
    doc_type_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    type_name VARCHAR(120) NOT NULL,
    is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_doc_types_company_name
    ON public.customer_doc_types (COALESCE(company_id, 0), LOWER(type_name));

INSERT INTO public.customer_doc_types (company_id, type_name, is_system_default, is_active, created_by)
VALUES
    (NULL, 'Board Resolution', TRUE, TRUE, 'SYSTEM'),
    (NULL, 'ISO Certificate', TRUE, TRUE, 'SYSTEM'),
    (NULL, 'Trade License', TRUE, TRUE, 'SYSTEM'),
    (NULL, 'FSSAI License', TRUE, TRUE, 'SYSTEM'),
    (NULL, 'MSME / Shop Act', TRUE, TRUE, 'SYSTEM'),
    (NULL, 'Authorized Signatory ID', TRUE, TRUE, 'SYSTEM'),
    (NULL, 'Insurance Policy', TRUE, TRUE, 'SYSTEM'),
    (NULL, 'Bank Solvency Certificate', TRUE, TRUE, 'SYSTEM'),
    (NULL, 'NDA / SLA', TRUE, TRUE, 'SYSTEM')
ON CONFLICT DO NOTHING;

-- 4. Structured Customer Documents Table (Permanent Attachment Metadata + Storage Link + Data URL Fallback)
CREATE TABLE IF NOT EXISTS public.customer_documents (
    document_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    customer_id BIGINT NOT NULL REFERENCES public.customers(customer_id) ON DELETE CASCADE,
    doc_category VARCHAR(40) NOT NULL,
    doc_key VARCHAR(80) NOT NULL,
    doc_name VARCHAR(180) NOT NULL,
    doc_type VARCHAR(120),
    doc_number VARCHAR(120),
    applicable BOOLEAN NOT NULL DEFAULT TRUE,
    is_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
    file_url TEXT,
    storage_path TEXT,
    file_name VARCHAR(255),
    mime_type VARCHAR(120),
    file_size BIGINT,
    file_data_url TEXT,
    verification_status VARCHAR(30) NOT NULL DEFAULT 'Pending',
    checker_remark TEXT,
    uploaded_by VARCHAR(120),
    uploaded_by_user_id BIGINT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verified_by VARCHAR(120),
    verified_by_user_id BIGINT,
    verified_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_documents_cust_cat_key
    ON public.customer_documents (company_id, customer_id, doc_category, doc_key);

CREATE INDEX IF NOT EXISTS idx_customer_documents_queue
    ON public.customer_documents (company_id, customer_id, verification_status);
