-- =====================================================================
-- RAJA LOGISTICS ERP · MASTER · TAX COMPLIANCE MASTER (TCM-01)
-- & TAX & REGULATORY MODULE -> GST SUBMODULE (GST-REG)
-- Non-destructive isolated tables with presets & version locking.
-- =====================================================================

-- 1. ACCOUNTING STANDARDS MASTER (Ind AS / AS)
CREATE TABLE IF NOT EXISTS public.tcm_accounting_standards (
  id                BIGSERIAL PRIMARY KEY,
  company_id        BIGINT NOT NULL,
  record_code       TEXT NOT NULL,
  standard_type     TEXT NOT NULL CHECK (standard_type IN ('IND_AS','AS','ICDS','GUIDANCE_NOTE')),
  standard_number   TEXT NOT NULL,
  title             TEXT NOT NULL,
  applicability     TEXT NOT NULL DEFAULT 'ALL',
  effective_from    DATE NOT NULL,
  authority_ref     TEXT NOT NULL DEFAULT '',
  description       TEXT NOT NULL DEFAULT '',
  is_system_preset  BOOLEAN NOT NULL DEFAULT FALSE,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  version           INTEGER NOT NULL DEFAULT 1,
  created_by        TEXT NOT NULL DEFAULT '',
  updated_by        TEXT NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, record_code)
);

-- 2. COMPANIES ACT MASTER (Companies Act, 2013)
CREATE TABLE IF NOT EXISTS public.tcm_companies_act (
  id                BIGSERIAL PRIMARY KEY,
  company_id        BIGINT NOT NULL,
  record_code       TEXT NOT NULL,
  category          TEXT NOT NULL CHECK (category IN ('SECTION','RULE','SCHEDULE','SECRETARIAL_STD','MCA_NOTIFICATION')),
  section_no        TEXT NOT NULL,
  title             TEXT NOT NULL,
  applicability     TEXT NOT NULL DEFAULT 'ALL_COMPANIES',
  filing_form       TEXT NOT NULL DEFAULT '',
  effective_from    DATE NOT NULL,
  description       TEXT NOT NULL DEFAULT '',
  is_system_preset  BOOLEAN NOT NULL DEFAULT FALSE,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  version           INTEGER NOT NULL DEFAULT 1,
  created_by        TEXT NOT NULL DEFAULT '',
  updated_by        TEXT NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, record_code)
);

-- 3. GST STATUTORY CLASSIFICATION · LEVEL 1 (Service Ledger & Item Ledger)
-- Includes HSN/SAC Evidence & Approval Workflow
CREATE TABLE IF NOT EXISTS public.tcm_gst_service_item (
  id                    BIGSERIAL PRIMARY KEY,
  company_id            BIGINT NOT NULL,
  record_code           TEXT NOT NULL,
  gst_applicable        TEXT NOT NULL CHECK (gst_applicable IN ('YES','NO')),
  exclusion_section     TEXT NOT NULL DEFAULT 'NONE',
  supply_type           TEXT NOT NULL CHECK (supply_type IN ('GOODS','SERVICES')),
  internal_code         TEXT NOT NULL DEFAULT '',
  classification_name   TEXT NOT NULL,
  description           TEXT NOT NULL DEFAULT '',
  hsn_sac_code          TEXT NOT NULL DEFAULT '',
  evidence_source_type  TEXT NOT NULL DEFAULT 'NONE',
  evidence_ref_no       TEXT NOT NULL DEFAULT '',
  evidence_date         DATE NULL,
  evidence_link         TEXT NOT NULL DEFAULT '',
  evidence_summary      TEXT NOT NULL DEFAULT '',
  verification_status   TEXT NOT NULL DEFAULT 'DRAFT' CHECK (verification_status IN ('DRAFT','PENDING_REVIEW','APPROVED','REJECTED')),
  verified_by           TEXT NOT NULL DEFAULT '',
  verified_at           TIMESTAMPTZ NULL,
  approval_remarks      TEXT NOT NULL DEFAULT '',
  tax_type              TEXT NOT NULL DEFAULT 'TAXABLE' CHECK (tax_type IN ('TAXABLE','EXEMPT','NIL_RATED','NON_GST')),
  igst_rate             NUMERIC(8,4) NOT NULL DEFAULT 0,
  cgst_rate             NUMERIC(8,4) NOT NULL DEFAULT 0,
  sgst_rate             NUMERIC(8,4) NOT NULL DEFAULT 0,
  cess_rate             NUMERIC(8,4) NOT NULL DEFAULT 0,
  rate_notification_no  TEXT NOT NULL DEFAULT '',
  effective_from        DATE NOT NULL,
  is_system_preset      BOOLEAN NOT NULL DEFAULT FALSE,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  version               INTEGER NOT NULL DEFAULT 1,
  created_by            TEXT NOT NULL DEFAULT '',
  updated_by            TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, record_code)
);

-- 4. GST STATUTORY CLASSIFICATION · LEVEL 2 (Recipient & Supplier Level)
CREATE TABLE IF NOT EXISTS public.tcm_gst_party_level (
  id                    BIGSERIAL PRIMARY KEY,
  company_id            BIGINT NOT NULL,
  record_code           TEXT NOT NULL,
  classification_name   TEXT NOT NULL,
  party_role            TEXT NOT NULL CHECK (party_role IN ('SUPPLIER','RECIPIENT','BOTH')),
  registration_type     TEXT NOT NULL,
  default_pos_rule      TEXT NOT NULL DEFAULT 'LOCATION_OF_RECIPIENT',
  rcm_applicable        TEXT NOT NULL DEFAULT 'NO' CHECK (rcm_applicable IN ('YES','NO','CONDITIONAL')),
  lut_bond_applicable   TEXT NOT NULL DEFAULT 'NO' CHECK (lut_bond_applicable IN ('YES','NO')),
  zero_rated_eligible   TEXT NOT NULL DEFAULT 'NO' CHECK (zero_rated_eligible IN ('YES','NO')),
  section_ref           TEXT NOT NULL DEFAULT '',
  effective_from        DATE NOT NULL,
  remarks               TEXT NOT NULL DEFAULT '',
  is_system_preset      BOOLEAN NOT NULL DEFAULT FALSE,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  version               INTEGER NOT NULL DEFAULT 1,
  created_by            TEXT NOT NULL DEFAULT '',
  updated_by            TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, record_code)
);

-- 5. GST STATUTORY CLASSIFICATION · LEVEL 3 (Voucher Level)
CREATE TABLE IF NOT EXISTS public.tcm_gst_voucher_level (
  id                    BIGSERIAL PRIMARY KEY,
  company_id            BIGINT NOT NULL,
  record_code           TEXT NOT NULL,
  classification_name   TEXT NOT NULL,
  voucher_type          TEXT NOT NULL,
  direction             TEXT NOT NULL CHECK (direction IN ('OUTWARD','INWARD','BOTH')),
  einvoice_required     TEXT NOT NULL DEFAULT 'NO' CHECK (einvoice_required IN ('YES','NO','CONDITIONAL')),
  eway_bill_required    TEXT NOT NULL DEFAULT 'NO' CHECK (eway_bill_required IN ('YES','NO','CONDITIONAL')),
  eway_threshold        NUMERIC(14,2) NOT NULL DEFAULT 50000,
  gstr1_table           TEXT NOT NULL DEFAULT '',
  gstr3b_table          TEXT NOT NULL DEFAULT '',
  rcm_voucher           TEXT NOT NULL DEFAULT 'NO' CHECK (rcm_voucher IN ('YES','NO')),
  section_ref           TEXT NOT NULL DEFAULT '',
  effective_from        DATE NOT NULL,
  remarks               TEXT NOT NULL DEFAULT '',
  is_system_preset      BOOLEAN NOT NULL DEFAULT FALSE,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  version               INTEGER NOT NULL DEFAULT 1,
  created_by            TEXT NOT NULL DEFAULT '',
  updated_by            TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, record_code)
);

CREATE INDEX IF NOT EXISTS idx_tcm_as_co ON public.tcm_accounting_standards (company_id, standard_type);
CREATE INDEX IF NOT EXISTS idx_tcm_ca_co ON public.tcm_companies_act (company_id, category);
CREATE INDEX IF NOT EXISTS idx_tcm_gsi_co ON public.tcm_gst_service_item (company_id, gst_applicable, verification_status);
CREATE INDEX IF NOT EXISTS idx_tcm_gpl_co ON public.tcm_gst_party_level (company_id, party_role);
CREATE INDEX IF NOT EXISTS idx_tcm_gvl_co ON public.tcm_gst_voucher_level (company_id, direction);
