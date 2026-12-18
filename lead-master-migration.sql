-- =====================================================================
-- RAJA LOGISTICS ERP — STANDALONE LEAD MANAGEMENT SCHEMA (LDM-01)
-- Purely separate from Enquiry, Quotation, CRM Desk & Customer Master.
-- Idempotent migration (safe to run multiple times on PostgreSQL/Supabase).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.lead_import_batches (
    batch_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    file_name VARCHAR(255),
    entry_method VARCHAR(32) NOT NULL DEFAULT 'excel_upload',
    total_rows INTEGER NOT NULL DEFAULT 0,
    inserted_count INTEGER NOT NULL DEFAULT 0,
    duplicate_hold_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    uploaded_by VARCHAR(120),
    uploaded_by_user_id BIGINT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.leads (
    lead_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    branch_id BIGINT,
    lead_code VARCHAR(40) NOT NULL,
    lead_source VARCHAR(120) DEFAULT '',
    company_name VARCHAR(240) DEFAULT '',
    contact_person_name VARCHAR(180) DEFAULT '',
    contact_number VARCHAR(60) DEFAULT '',
    address TEXT DEFAULT '',
    -- Raw lead-supplied additional info (preserved only, NEVER drives decisions until verified)
    additional_info TEXT DEFAULT '',
    additional_info_verified BOOLEAN NOT NULL DEFAULT FALSE,
    -- Workflow / Verification state (never assumed verified without follow-up)
    entry_method VARCHAR(32) NOT NULL DEFAULT 'manual',
    verification_status VARCHAR(40) NOT NULL DEFAULT 'Unverified',
    priority_code VARCHAR(80),
    latest_outcome VARCHAR(140),
    latest_remark TEXT,
    last_followup_at TIMESTAMPTZ,
    followup_count INTEGER NOT NULL DEFAULT 0,
    import_batch_id BIGINT REFERENCES public.lead_import_batches(batch_id) ON DELETE SET NULL,
    merged_into_lead_id BIGINT REFERENCES public.leads(lead_id) ON DELETE SET NULL,
    created_by VARCHAR(120),
    created_by_user_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(120),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_company_code
    ON public.leads (company_id, lead_code);
CREATE INDEX IF NOT EXISTS ix_leads_company_status
    ON public.leads (company_id, verification_status, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_leads_company_batch
    ON public.leads (company_id, import_batch_id);

CREATE TABLE IF NOT EXISTS public.lead_followups (
    followup_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
    followup_date DATE NOT NULL DEFAULT CURRENT_DATE,
    outcome VARCHAR(140) DEFAULT '',
    remarks TEXT DEFAULT '',
    assigned_priority VARCHAR(80),
    recorded_by VARCHAR(120),
    recorded_by_user_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_lead_followups_lead
    ON public.lead_followups (company_id, lead_id, created_at DESC);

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

CREATE TABLE IF NOT EXISTS public.lead_priority_options (
    priority_id SERIAL PRIMARY KEY,
    priority_code VARCHAR(40) NOT NULL UNIQUE,
    priority_label VARCHAR(120) NOT NULL,
    display_order INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- Predefined 18 placeholder dropdown values (exact labels to be finalized separately)
INSERT INTO public.lead_priority_options (priority_code, priority_label, display_order) VALUES
    ('P-01', 'Priority 01 (Unassigned Final Label)', 1),
    ('P-02', 'Priority 02 (Unassigned Final Label)', 2),
    ('P-03', 'Priority 03 (Unassigned Final Label)', 3),
    ('P-04', 'Priority 04 (Unassigned Final Label)', 4),
    ('P-05', 'Priority 05 (Unassigned Final Label)', 5),
    ('P-06', 'Priority 06 (Unassigned Final Label)', 6),
    ('P-07', 'Priority 07 (Unassigned Final Label)', 7),
    ('P-08', 'Priority 08 (Unassigned Final Label)', 8),
    ('P-09', 'Priority 09 (Unassigned Final Label)', 9),
    ('P-10', 'Priority 10 (Unassigned Final Label)', 10),
    ('P-11', 'Priority 11 (Unassigned Final Label)', 11),
    ('P-12', 'Priority 12 (Unassigned Final Label)', 12),
    ('P-13', 'Priority 13 (Unassigned Final Label)', 13),
    ('P-14', 'Priority 14 (Unassigned Final Label)', 14),
    ('P-15', 'Priority 15 (Unassigned Final Label)', 15),
    ('P-16', 'Priority 16 (Unassigned Final Label)', 16),
    ('P-17', 'Priority 17 (Unassigned Final Label)', 17),
    ('P-18', 'Priority 18 (Unassigned Final Label)', 18)
ON CONFLICT (priority_code) DO NOTHING;
