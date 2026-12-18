-- ============================================================
-- RAJA LOGISTICS ERP — CRM & LEAD MANAGEMENT SCHEMA MIGRATION
-- Includes:
--   1. public.lead_sources (MASTER -> Lead Source Master)
--   2. public.leads (6-field Lead Master + safe archive flags)
--   3. public.lead_audit_log (immutable Lead correction history)
--   4. public.lead_followups (immutable Lead Follow-up log)
--   5. public.lead_field_visits + public.lead_field_visit_routes
--   6. public.lead_duplicate_reviews
--   7. public.lead_import_batches
--   8. public.customer_followups (CRM -> Customer Follow-up)
--   9. public.enquiry_followups (CRM -> Enquiry Follow-up)
-- Additive & idempotent: preserves all existing records.
-- ============================================================

-- 1. LEAD SOURCE MASTER (MASTER -> Lead Source Master)
CREATE TABLE IF NOT EXISTS public.lead_sources (
    source_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    source_code VARCHAR(40) NOT NULL,
    source_name VARCHAR(120) NOT NULL,
    source_description TEXT DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by VARCHAR(120),
    created_by_user_id BIGINT,
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120),
    modified_by_user_id BIGINT
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_lead_sources_company_code
    ON public.lead_sources (company_id, source_code);

CREATE UNIQUE INDEX IF NOT EXISTS ux_lead_sources_company_name_ci
    ON public.lead_sources (company_id, LOWER(TRIM(source_name)));

CREATE INDEX IF NOT EXISTS ix_lead_sources_company_status
    ON public.lead_sources (company_id, status, source_name);

-- 2. LEAD IMPORT BATCH HISTORY
CREATE TABLE IF NOT EXISTS public.lead_import_batches (
    batch_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    branch_id BIGINT,
    file_name VARCHAR(255) DEFAULT 'Excel Paste',
    entry_method VARCHAR(32) NOT NULL DEFAULT 'excel_paste',
    total_rows INTEGER NOT NULL DEFAULT 0,
    inserted_count INTEGER NOT NULL DEFAULT 0,
    duplicate_hold_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    uploaded_by VARCHAR(120),
    uploaded_by_user_id BIGINT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. LEAD MASTER (6 STANDARD FIELDS + ARCHIVE METADATA)
CREATE TABLE IF NOT EXISTS public.leads (
    lead_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    branch_id BIGINT,
    lead_code VARCHAR(40) NOT NULL,
    source_id BIGINT REFERENCES public.lead_sources(source_id) ON DELETE SET NULL,
    lead_source VARCHAR(120) DEFAULT '',
    company_name VARCHAR(240) DEFAULT '',
    contact_person_name VARCHAR(180) DEFAULT '',
    contact_number VARCHAR(60) DEFAULT '',
    address TEXT DEFAULT '',
    additional_info TEXT DEFAULT '',
    additional_info_verified BOOLEAN NOT NULL DEFAULT FALSE,
    entry_method VARCHAR(32) NOT NULL DEFAULT 'manual',
    verification_status VARCHAR(40) NOT NULL DEFAULT 'Unverified',
    priority_code VARCHAR(80),
    latest_outcome VARCHAR(140),
    latest_remark TEXT,
    last_followup_at TIMESTAMPTZ,
    followup_count INTEGER NOT NULL DEFAULT 0,
    import_batch_id BIGINT REFERENCES public.lead_import_batches(batch_id) ON DELETE SET NULL,
    merged_into_lead_id BIGINT REFERENCES public.leads(lead_id) ON DELETE SET NULL,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    archived_at TIMESTAMPTZ,
    archived_by VARCHAR(120),
    archived_reason TEXT,
    created_by VARCHAR(120),
    created_by_user_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(120),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS source_id BIGINT REFERENCES public.lead_sources(source_id) ON DELETE SET NULL;
ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS archived_by VARCHAR(120);
ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS archived_reason TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_company_code
    ON public.leads (company_id, lead_code);

CREATE INDEX IF NOT EXISTS ix_leads_company_status
    ON public.leads (company_id, is_archived, verification_status, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_leads_company_batch
    ON public.leads (company_id, import_batch_id);

CREATE INDEX IF NOT EXISTS ix_leads_company_source
    ON public.leads (company_id, source_id);

-- 4. IMMUTABLE LEAD AUDIT LOG (FIELD-LEVEL CORRECTION HISTORY)
CREATE TABLE IF NOT EXISTS public.lead_audit_log (
    audit_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
    field_name VARCHAR(80) NOT NULL,
    old_value TEXT DEFAULT '',
    new_value TEXT DEFAULT '',
    change_source VARCHAR(60) NOT NULL DEFAULT 'Manual Edit',
    modified_by VARCHAR(120),
    modified_by_user_id BIGINT,
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_lead_audit_lead
    ON public.lead_audit_log (company_id, lead_id, modified_at DESC);

-- 5. IMMUTABLE LEAD FOLLOW-UPS (SEPARATE FROM CUSTOMER & ENQUIRY FOLLOW-UPS)
CREATE TABLE IF NOT EXISTS public.lead_followups (
    followup_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
    followup_date DATE NOT NULL DEFAULT CURRENT_DATE,
    next_followup_date DATE,
    outcome VARCHAR(140) DEFAULT '',
    remarks TEXT DEFAULT '',
    assigned_priority VARCHAR(80),
    recorded_by VARCHAR(120),
    recorded_by_user_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.lead_followups
    ADD COLUMN IF NOT EXISTS next_followup_date DATE;

CREATE INDEX IF NOT EXISTS ix_lead_followups_lead
    ON public.lead_followups (company_id, lead_id, created_at DESC);

-- 6. FIELD VISIT / INFORMATION COLLECTION (1-TO-MANY PER LEAD)
CREATE TABLE IF NOT EXISTS public.lead_field_visits (
    visit_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE RESTRICT,
    visit_code VARCHAR(40) NOT NULL,
    visit_date DATE NOT NULL DEFAULT CURRENT_DATE,
    visited_by VARCHAR(120),
    visited_by_user_id BIGINT,
    person_met VARCHAR(180) DEFAULT '',
    designation VARCHAR(120) DEFAULT '',
    nature_of_business VARCHAR(200) DEFAULT '',
    industry_sector VARCHAR(180) DEFAULT '',
    main_products TEXT DEFAULT '',
    transport_requirement TEXT DEFAULT '',
    existing_transport_arrangement TEXT DEFAULT '',
    current_transport_problems TEXT DEFAULT '',
    business_expectation TEXT DEFAULT '',
    discussion_details TEXT DEFAULT '',
    remarks TEXT DEFAULT '',
    info_reliability VARCHAR(30) DEFAULT '',
    created_by VARCHAR(120),
    created_by_user_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_lead_field_visits_code
    ON public.lead_field_visits (company_id, visit_code);

CREATE INDEX IF NOT EXISTS ix_lead_field_visits_lead
    ON public.lead_field_visits (company_id, lead_id, visit_date DESC, created_at DESC);

-- 7. FIELD VISIT ROUTES (MULTIPLE SPECIFIC ROUTES PER VISIT)
CREATE TABLE IF NOT EXISTS public.lead_field_visit_routes (
    route_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    visit_id BIGINT NOT NULL REFERENCES public.lead_field_visits(visit_id) ON DELETE CASCADE,
    lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE RESTRICT,
    pickup_location VARCHAR(240) DEFAULT '',
    delivery_location VARCHAR(240) DEFAULT '',
    frequency VARCHAR(140) DEFAULT '',
    approx_load VARCHAR(140) DEFAULT '',
    vehicle_requirement VARCHAR(140) DEFAULT '',
    reliability VARCHAR(30) DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_lead_visit_routes_visit
    ON public.lead_field_visit_routes (company_id, visit_id);

-- 8. DUPLICATE REVIEW QUEUE
CREATE TABLE IF NOT EXISTS public.lead_duplicate_reviews (
    review_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
    matched_lead_id BIGINT REFERENCES public.leads(lead_id) ON DELETE SET NULL,
    match_type VARCHAR(40) NOT NULL DEFAULT 'word_match',
    match_reason TEXT DEFAULT '',
    review_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
    checker_remark TEXT DEFAULT '',
    reviewed_by VARCHAR(120),
    reviewed_by_user_id BIGINT,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_lead_dup_reviews_company_status
    ON public.lead_duplicate_reviews (company_id, review_status, created_at DESC);

-- 9. LEAD PRIORITY OPTIONS (NO PLACEHOLDER P-01..P-18 VALUES)
CREATE TABLE IF NOT EXISTS public.lead_priority_options (
    priority_id SERIAL PRIMARY KEY,
    priority_code VARCHAR(40) NOT NULL UNIQUE,
    priority_label VARCHAR(120) NOT NULL,
    display_order INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

DELETE FROM public.lead_priority_options
WHERE priority_label ILIKE '%Unassigned Final Label%'
   OR priority_label ILIKE '%To be finalized%';

-- 10. CUSTOMER FOLLOW-UPS (SEPARATE FROM LEAD & ENQUIRY FOLLOW-UPS)
CREATE TABLE IF NOT EXISTS public.customer_followups (
    followup_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    customer_id BIGINT NOT NULL,
    enquiry_id BIGINT,
    enquiry_number VARCHAR(60) DEFAULT '',
    activity_type VARCHAR(100) NOT NULL,
    next_followup_date DATE,
    remarks TEXT NOT NULL,
    is_done BOOLEAN NOT NULL DEFAULT FALSE,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    logged_by VARCHAR(120),
    logged_by_user_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_customer_followups_company
    ON public.customer_followups (company_id, is_archived, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_customer_followups_customer
    ON public.customer_followups (company_id, customer_id);

-- 11. ENQUIRY FOLLOW-UPS (LINKED STRICTLY TO ENQUIRY ID)
CREATE TABLE IF NOT EXISTS public.enquiry_followups (
    followup_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    enquiry_id BIGINT NOT NULL,
    followup_date DATE NOT NULL DEFAULT CURRENT_DATE,
    activity_type VARCHAR(100) NOT NULL,
    remarks TEXT NOT NULL,
    next_followup_date DATE,
    logged_by VARCHAR(120),
    logged_by_user_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_enquiry_followups_enquiry
    ON public.enquiry_followups (company_id, enquiry_id, created_at DESC);
