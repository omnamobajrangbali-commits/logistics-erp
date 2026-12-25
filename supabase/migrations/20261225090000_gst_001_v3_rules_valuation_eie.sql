-- GST-001 v3: Non-GST freeze, Eligible ITC default YES, Schedules I/II/III,
-- Valuation Rules master, E-Invoice / E-Way Bill classification master,
-- and transaction-level Table 4(D)(1) / 4(D)(2) reconciliation fields.
-- Non-destructive & idempotent migration.

ALTER TABLE public.gst_classifications
  ADD COLUMN IF NOT EXISTS is_non_gst_supply BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS eligible_itc_applicable VARCHAR(8) NOT NULL DEFAULT 'YES',
  ADD COLUMN IF NOT EXISTS schedule_classification VARCHAR(24) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS schedule_clause VARCHAR(48) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS valuation_rule_code VARCHAR(40) NOT NULL DEFAULT 'SEC_15_1_TX_VALUE',
  ADD COLUMN IF NOT EXISTS einvoice_rule_id BIGINT,
  ADD COLUMN IF NOT EXISTS eway_rule_id BIGINT;

-- Ensure deprecated POS column remains optional/default for Party/Ledger separation
ALTER TABLE public.gst_classifications
  ALTER COLUMN place_of_supply_treatment SET DEFAULT 'LOCATION_OF_RECIPIENT';

-- Backfill non-GST flag on existing rows
UPDATE public.gst_classifications
SET is_non_gst_supply = TRUE,
    eligible_itc_applicable = 'NO'
WHERE gst_treatment = 'NON_GST'
   OR nature_of_supply IN ('OUTWARD_NON_GST', 'INWARD_NON_GST');

-- Valuation Rules Master (CGST Sec 15(1) default + Rules 27–35)
CREATE TABLE IF NOT EXISTS public.gst_valuation_rules (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  rule_code VARCHAR(40) NOT NULL,
  rule_name VARCHAR(160) NOT NULL,
  legal_section VARCHAR(80) NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by INTEGER,
  updated_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, rule_code)
);

-- Separate E-Invoice & E-Way Bill Classification Master
CREATE TABLE IF NOT EXISTS public.gst_einvoice_eway_rules (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  rule_code VARCHAR(32) NOT NULL,
  rule_name VARCHAR(160) NOT NULL,
  rule_category VARCHAR(16) NOT NULL CHECK (rule_category IN ('EINVOICE', 'EWAY_BILL', 'BOTH')),
  einvoice_applicable VARCHAR(12) NOT NULL DEFAULT 'NO' CHECK (einvoice_applicable IN ('YES', 'NO', 'EXEMPT')),
  einvoice_supply_type VARCHAR(16) NOT NULL DEFAULT 'B2B',
  einvoice_doc_type VARCHAR(12) NOT NULL DEFAULT 'INV',
  einvoice_exemption_reason VARCHAR(240) NOT NULL DEFAULT '',
  eway_applicable VARCHAR(12) NOT NULL DEFAULT 'NO' CHECK (eway_applicable IN ('YES', 'NO', 'EXEMPT')),
  eway_threshold_amount NUMERIC(14,2) NOT NULL DEFAULT 50000,
  eway_supply_type VARCHAR(16) NOT NULL DEFAULT 'OUTWARD',
  eway_sub_supply_type VARCHAR(32) NOT NULL DEFAULT 'SUPPLY',
  eway_doc_type VARCHAR(24) NOT NULL DEFAULT 'TAX_INVOICE',
  eway_exempt_reason VARCHAR(240) NOT NULL DEFAULT '',
  legal_reference VARCHAR(120) NOT NULL DEFAULT '',
  effective_from DATE NOT NULL,
  effective_to DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by INTEGER,
  updated_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, rule_code),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

-- Transaction-level GST details (Table 4(D)(1), 4(D)(2), Schedule, Valuation & Recon status)
ALTER TABLE public.gst_transaction_details
  ADD COLUMN IF NOT EXISTS is_non_gst_supply BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS schedule_classification VARCHAR(24) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS valuation_rule_code VARCHAR(40) NOT NULL DEFAULT 'SEC_15_1_TX_VALUE',
  ADD COLUMN IF NOT EXISTS itc_reclaimed_4d1 NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS itc_ineligible_16_4_pos_4d2 NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reconciliation_status VARCHAR(24) NOT NULL DEFAULT 'PENDING';

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_gst_cls_non_gst_sched ON public.gst_classifications (company_id, is_non_gst_supply, schedule_classification);
CREATE INDEX IF NOT EXISTS idx_gst_cls_val_rule ON public.gst_classifications (company_id, valuation_rule_code);
CREATE INDEX IF NOT EXISTS idx_gst_val_rules_company ON public.gst_valuation_rules (company_id, is_active, is_default DESC);
CREATE INDEX IF NOT EXISTS idx_gst_eie_company ON public.gst_einvoice_eway_rules (company_id, rule_category, is_active);
CREATE INDEX IF NOT EXISTS idx_gst_tx_recon_status ON public.gst_transaction_details (company_id, reconciliation_status, gstr2b_match_status);
