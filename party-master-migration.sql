-- ============================================================================
-- RAJA LOGISTICS ERP — PARTY MASTER FOUNDATION
-- Separate, reusable company-wide party identity for Customer, Supplier,
-- Transporter, Consignor, Consignee and other business roles.
-- Additive + idempotent. Does NOT migrate, rename or delete existing customers
-- or CRM leads. Existing Customer Master and Lead records remain untouched.
-- Apply only after reviewing the migration in the target database.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.party_master (
    party_id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    party_code VARCHAR(40) NOT NULL,
    legal_name VARCHAR(240) NOT NULL,
    trade_name VARCHAR(240),
    constitution VARCHAR(80),
    industry_sector VARCHAR(160),
    nature_of_business TEXT,
    pan VARCHAR(10),
    cin_llpin VARCHAR(32),
    udyam_number VARCHAR(32),
    tan_number VARCHAR(10),
    primary_email VARCHAR(180),
    primary_phone VARCHAR(30),
    website VARCHAR(240),
    party_status VARCHAR(24) NOT NULL DEFAULT 'Active'
        CHECK (party_status IN ('Active','On Hold','Blocked','Inactive')),
    remarks TEXT,
    created_by_user_id BIGINT,
    updated_by_user_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT party_master_company_code_uq UNIQUE (company_id, party_code)
);

-- Composite company/party key makes cross-company child references impossible.
CREATE UNIQUE INDEX IF NOT EXISTS ux_party_master_company_party
    ON public.party_master (company_id, party_id);

DO $party$
DECLARE child_table TEXT;
BEGIN
    FOREACH child_table IN ARRAY ARRAY[
        'party_roles',
        'party_contacts',
        'party_addresses',
        'party_tax_registrations',
        'party_accounting_profiles',
        'party_supplier_profiles',
        'party_documents'
    ] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = child_table || '_company_party_fk'
              AND conrelid = format('public.%I', child_table)::regclass
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (company_id, party_id) REFERENCES public.party_master(company_id, party_id) ON DELETE CASCADE',
                child_table,
                child_table || '_company_party_fk'
            );
        END IF;
    END LOOP;
END $party$;

CREATE UNIQUE INDEX IF NOT EXISTS ux_party_master_company_pan
    ON public.party_master (company_id, UPPER(TRIM(pan)))
    WHERE pan IS NOT NULL AND TRIM(pan) <> '';

CREATE INDEX IF NOT EXISTS ix_party_master_company_name
    ON public.party_master (company_id, LOWER(TRIM(legal_name)));

CREATE INDEX IF NOT EXISTS ix_party_master_company_status
    ON public.party_master (company_id, party_status, legal_name);

-- A single party may hold several business roles at the same time.
CREATE TABLE IF NOT EXISTS public.party_roles (
    party_role_id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    party_id BIGINT NOT NULL REFERENCES public.party_master(party_id) ON DELETE CASCADE,
    role_code VARCHAR(24) NOT NULL
        CHECK (role_code IN ('CUSTOMER','SUPPLIER','TRANSPORTER','CONSIGNOR','CONSIGNEE','OTHER')),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    effective_from DATE,
    effective_to DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT party_roles_company_party_role_uq UNIQUE (company_id, party_id, role_code)
);

CREATE INDEX IF NOT EXISTS ix_party_roles_company_role
    ON public.party_roles (company_id, role_code, is_active, party_id);

-- Multiple contacts and addresses are supported; transactions can later select
-- an address/contact without forcing consignor/consignee choices into this master.
CREATE TABLE IF NOT EXISTS public.party_contacts (
    contact_id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    party_id BIGINT NOT NULL REFERENCES public.party_master(party_id) ON DELETE CASCADE,
    contact_name VARCHAR(180) NOT NULL,
    designation VARCHAR(120),
    department VARCHAR(120),
    phone VARCHAR(30),
    alternate_phone VARCHAR(30),
    email VARCHAR(180),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_party_contacts_party
    ON public.party_contacts (company_id, party_id, is_active, contact_id);

CREATE TABLE IF NOT EXISTS public.party_addresses (
    address_id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    party_id BIGINT NOT NULL REFERENCES public.party_master(party_id) ON DELETE CASCADE,
    address_type VARCHAR(24) NOT NULL DEFAULT 'REGISTERED'
        CHECK (address_type IN ('REGISTERED','BILLING','PICKUP','DELIVERY','WAREHOUSE','OFFICE','OTHER')),
    address_label VARCHAR(120),
    address_line1 VARCHAR(240) NOT NULL,
    address_line2 VARCHAR(240),
    landmark VARCHAR(180),
    city VARCHAR(120),
    district VARCHAR(120),
    state VARCHAR(120),
    state_code VARCHAR(4),
    pincode VARCHAR(10),
    country VARCHAR(80) NOT NULL DEFAULT 'India',
    latitude NUMERIC(10,7),
    longitude NUMERIC(10,7),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_party_addresses_party
    ON public.party_addresses (company_id, party_id, is_active, address_type);

CREATE TABLE IF NOT EXISTS public.party_tax_registrations (
    tax_registration_id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    party_id BIGINT NOT NULL REFERENCES public.party_master(party_id) ON DELETE CASCADE,
    registration_type VARCHAR(24) NOT NULL
        CHECK (registration_type IN ('GSTIN','TAN','IEC','OTHER')),
    registration_number VARCHAR(40) NOT NULL,
    state_code VARCHAR(4),
    effective_from DATE,
    effective_to DATE,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT party_tax_registration_number_uq
        UNIQUE (company_id, registration_type, registration_number)
);

CREATE INDEX IF NOT EXISTS ix_party_tax_registrations_party
    ON public.party_tax_registrations (company_id, party_id, is_active);

CREATE TABLE IF NOT EXISTS public.party_accounting_profiles (
    accounting_profile_id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    party_id BIGINT NOT NULL REFERENCES public.party_master(party_id) ON DELETE CASCADE,
    ledger_name VARCHAR(180),
    accounting_group VARCHAR(120),
    payment_terms VARCHAR(40),
    credit_limit NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    credit_days INTEGER NOT NULL DEFAULT 0 CHECK (credit_days >= 0),
    billing_currency VARCHAR(8),
    tds_applicable BOOLEAN,
    tcs_applicable BOOLEAN,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT party_accounting_profiles_party_uq UNIQUE (company_id, party_id)
);

CREATE TABLE IF NOT EXISTS public.party_supplier_profiles (
    supplier_profile_id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    party_id BIGINT NOT NULL REFERENCES public.party_master(party_id) ON DELETE CASCADE,
    supply_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
    goods_or_services_description TEXT,
    payment_terms VARCHAR(40),
    bank_name VARCHAR(160),
    bank_account_name VARCHAR(180),
    bank_account_number_encrypted TEXT,
    bank_ifsc VARCHAR(11),
    verification_status VARCHAR(24) NOT NULL DEFAULT 'Pending'
        CHECK (verification_status IN ('Pending','In Review','Verified','Rejected','On Hold')),
    verified_by_user_id BIGINT,
    verified_at TIMESTAMPTZ,
    verification_remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT party_supplier_profiles_party_uq UNIQUE (company_id, party_id)
);

CREATE TABLE IF NOT EXISTS public.party_documents (
    document_id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE CASCADE,
    party_id BIGINT NOT NULL REFERENCES public.party_master(party_id) ON DELETE CASCADE,
    document_type VARCHAR(80) NOT NULL,
    document_number VARCHAR(120),
    file_name VARCHAR(255),
    storage_path TEXT,
    mime_type VARCHAR(120),
    file_size BIGINT,
    availability_status VARCHAR(24) NOT NULL DEFAULT 'Pending'
        CHECK (availability_status IN ('Available','Not Available','Will Submit Later','Pending')),
    reason TEXT,
    verification_status VARCHAR(24) NOT NULL DEFAULT 'Pending'
        CHECK (verification_status IN ('Pending','Verified','Rejected','Expired')),
    uploaded_by_user_id BIGINT,
    uploaded_at TIMESTAMPTZ,
    verified_by_user_id BIGINT,
    verified_at TIMESTAMPTZ,
    remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_party_documents_party
    ON public.party_documents (company_id, party_id, verification_status, document_type);


-- Keep all Party Master tables closed to direct anon/authenticated Data API access.
-- The authenticated ERP server uses its private PostgreSQL connection and enforces
-- company scope plus MST_PARTY action/field permissions in party-api.js.
ALTER TABLE public.party_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_tax_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_accounting_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_supplier_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.party_documents ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.party_master IS
    'Reusable company-wide Party Master identity. Role assignments are maintained separately in party_roles.';
COMMENT ON TABLE public.party_roles IS
    'A party may be Customer, Supplier, Transporter, Consignor and/or Consignee independently.';
COMMENT ON TABLE public.party_addresses IS
    'Reusable party addresses. Transaction-level consignor/consignee address overrides remain transaction data.';
