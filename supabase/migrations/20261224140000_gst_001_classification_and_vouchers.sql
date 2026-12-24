-- =========================================================================
-- RAJA LOGISTICS ERP · FINANCE & TAX COMPLIANCE (05FINANCE / module_code='FIN')
-- Migration: GST-001 Classification Master, Effective-Date Rates,
--            Ledger Master GST Configuration, Purchase/Sales Vouchers,
--            Double-Entry GL Postings, GST Transaction Detail Register
--            & Audit Trail.
-- Safe & non-destructive: preserves all existing GL accounts & transactions.
-- =========================================================================

-- TASK 1: Rename existing module FIN display name (module_code stays 'FIN')
INSERT INTO public.erp_modules (module_code, module_name, parent_module_code, display_order)
VALUES ('FIN', 'Finance & Tax Compliance', NULL, 5)
ON CONFLICT (module_code) DO UPDATE
SET module_name = 'Finance & Tax Compliance';

-- TASK 2 & 3: GST Classification Master (GST-001)
CREATE TABLE IF NOT EXISTS public.gst_classifications (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  classification_code VARCHAR(32) NOT NULL,
  classification_name VARCHAR(180) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  supply_nature VARCHAR(16) NOT NULL CHECK (supply_nature IN ('GOODS', 'SERVICES')),
  transaction_nature VARCHAR(16) NOT NULL CHECK (transaction_nature IN ('INWARD', 'OUTWARD', 'BOTH')),
  gst_treatment VARCHAR(20) NOT NULL CHECK (gst_treatment IN ('TAXABLE', 'EXEMPT', 'NIL_RATED', 'NON_GST', 'ZERO_RATED')),
  hsn_code VARCHAR(20) NOT NULL DEFAULT '',
  sac_code VARCHAR(20) NOT NULL DEFAULT '',
  rcm_applicable VARCHAR(16) NOT NULL DEFAULT 'NO' CHECK (rcm_applicable IN ('YES', 'NO', 'CONDITIONAL')),
  itc_eligibility VARCHAR(16) NOT NULL DEFAULT 'ELIGIBLE' CHECK (itc_eligibility IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL')),
  section_17_5_applicable VARCHAR(16) NOT NULL DEFAULT 'NO' CHECK (section_17_5_applicable IN ('YES', 'NO', 'CONDITIONAL')),
  section_17_5_note TEXT NOT NULL DEFAULT '',
  place_of_supply_treatment VARCHAR(48) NOT NULL DEFAULT 'LOCATION_OF_RECIPIENT',
  tax_liability VARCHAR(16) NOT NULL DEFAULT 'SUPPLIER' CHECK (tax_liability IN ('SUPPLIER', 'RECIPIENT')),
  applicable_invoice_type VARCHAR(48) NOT NULL DEFAULT 'TAX_INVOICE',
  cgst_act_section VARCHAR(80) NOT NULL DEFAULT '',
  cgst_rules VARCHAR(80) NOT NULL DEFAULT '',
  notification_number VARCHAR(80) NOT NULL DEFAULT '',
  notification_date DATE,
  effective_from DATE NOT NULL,
  effective_to DATE,
  created_by INTEGER,
  updated_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, classification_code),
  UNIQUE (id, company_id),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX IF NOT EXISTS idx_gst_classifications_company_active
  ON public.gst_classifications (company_id, is_active, transaction_nature, supply_nature);

-- Effective-date-based GST Rate History (never hardcode GST rates)
CREATE TABLE IF NOT EXISTS public.gst_classification_rates (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  gst_classification_id BIGINT NOT NULL,
  gst_rate NUMERIC(6,3) NOT NULL CHECK (gst_rate >= 0 AND gst_rate <= 100),
  cgst_rate NUMERIC(6,3) NOT NULL CHECK (cgst_rate >= 0 AND cgst_rate <= 100),
  sgst_rate NUMERIC(6,3) NOT NULL CHECK (sgst_rate >= 0 AND sgst_rate <= 100),
  igst_rate NUMERIC(6,3) NOT NULL CHECK (igst_rate >= 0 AND igst_rate <= 100),
  cess_rate NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (cess_rate >= 0 AND cess_rate <= 100),
  notification_number VARCHAR(80) NOT NULL DEFAULT '',
  notification_date DATE,
  effective_from DATE NOT NULL,
  effective_to DATE,
  remarks TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (gst_classification_id, company_id) REFERENCES public.gst_classifications(id, company_id) ON DELETE RESTRICT,
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX IF NOT EXISTS idx_gst_class_rates_effective
  ON public.gst_classification_rates (company_id, gst_classification_id, is_active, effective_from DESC);

-- Audit trail for GST classification, rate, ledger mapping, and voucher changes
CREATE TABLE IF NOT EXISTS public.gst_classification_audit_log (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  entity_type VARCHAR(32) NOT NULL CHECK (entity_type IN ('CLASSIFICATION', 'RATE', 'LEDGER_GST_MAP', 'VOUCHER')),
  entity_id VARCHAR(64) NOT NULL,
  action VARCHAR(24) NOT NULL CHECK (action IN ('CREATE', 'UPDATE', 'RATE_ADD', 'RATE_UPDATE', 'ACTIVATE', 'DEACTIVATE', 'DELETE', 'CANCEL')),
  before_data JSONB,
  after_data JSONB,
  changed_by INTEGER,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gst_audit_company_entity
  ON public.gst_classification_audit_log (company_id, entity_type, changed_at DESC);

-- TASK 4: Extend existing Ledger Master (gl_accounts) non-destructively
ALTER TABLE public.gl_accounts
  ADD COLUMN IF NOT EXISTS default_gst_classification_id BIGINT REFERENCES public.gst_classifications(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS default_itc_treatment VARCHAR(16),
  ADD COLUMN IF NOT EXISTS gst_effective_from DATE,
  ADD COLUMN IF NOT EXISTS gst_effective_to DATE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_gl_accounts_default_itc'
  ) THEN
    ALTER TABLE public.gl_accounts
      ADD CONSTRAINT chk_gl_accounts_default_itc
      CHECK (default_itc_treatment IS NULL OR default_itc_treatment IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL'));
  END IF;
END $$;

-- Multi-classification Ledger mapping (allows one Ledger to carry multiple GST classifications over time)
CREATE TABLE IF NOT EXISTS public.ledger_gst_mappings (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  ledger_id UUID NOT NULL,
  gst_classification_id BIGINT NOT NULL,
  itc_treatment VARCHAR(16) NOT NULL DEFAULT 'ELIGIBLE' CHECK (itc_treatment IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL')),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  effective_from DATE NOT NULL,
  effective_to DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (ledger_id, company_id) REFERENCES public.gl_accounts(id, company_id) ON DELETE RESTRICT,
  FOREIGN KEY (gst_classification_id, company_id) REFERENCES public.gst_classifications(id, company_id) ON DELETE RESTRICT,
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX IF NOT EXISTS idx_ledger_gst_mappings_lookup
  ON public.ledger_gst_mappings (company_id, ledger_id, is_active, is_default DESC);

-- TASK 5: Purchase & Sales Vouchers + Balanced Double-Entry Postings
CREATE TABLE IF NOT EXISTS public.finance_vouchers (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  financial_year VARCHAR(12) NOT NULL,
  voucher_type VARCHAR(16) NOT NULL CHECK (voucher_type IN ('PURCHASE', 'SALES')),
  voucher_no VARCHAR(40) NOT NULL,
  voucher_date DATE NOT NULL,
  invoice_number VARCHAR(64) NOT NULL,
  invoice_date DATE NOT NULL,
  party_id INTEGER,
  party_ledger_id UUID NOT NULL,
  party_name VARCHAR(180) NOT NULL DEFAULT '',
  party_gstin VARCHAR(20) NOT NULL DEFAULT '',
  supplier_state_code VARCHAR(2) NOT NULL DEFAULT '',
  place_of_supply_state_code VARCHAR(2) NOT NULL,
  supply_scope VARCHAR(16) NOT NULL CHECK (supply_scope IN ('INTRA_STATE', 'INTER_STATE')),
  taxable_total NUMERIC(18,2) NOT NULL DEFAULT 0,
  cgst_total NUMERIC(18,2) NOT NULL DEFAULT 0,
  sgst_total NUMERIC(18,2) NOT NULL DEFAULT 0,
  igst_total NUMERIC(18,2) NOT NULL DEFAULT 0,
  cess_total NUMERIC(18,2) NOT NULL DEFAULT 0,
  rcm_tax_total NUMERIC(18,2) NOT NULL DEFAULT 0,
  invoice_total NUMERIC(18,2) NOT NULL DEFAULT 0,
  narration TEXT NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'CANCELLED')),
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (party_ledger_id, company_id) REFERENCES public.gl_accounts(id, company_id) ON DELETE RESTRICT,
  UNIQUE (company_id, voucher_no),
  UNIQUE (id, company_id)
);
CREATE INDEX IF NOT EXISTS idx_finance_vouchers_company_date
  ON public.finance_vouchers (company_id, financial_year, voucher_type, voucher_date DESC);

CREATE TABLE IF NOT EXISTS public.finance_voucher_postings (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  voucher_id BIGINT NOT NULL REFERENCES public.finance_vouchers(id) ON DELETE RESTRICT,
  line_no INTEGER NOT NULL,
  ledger_id UUID NOT NULL,
  debit_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debit_amount >= 0),
  credit_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),
  posting_type VARCHAR(32) NOT NULL,
  narration VARCHAR(240) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (ledger_id, company_id) REFERENCES public.gl_accounts(id, company_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_finance_voucher_postings_voucher
  ON public.finance_voucher_postings (company_id, voucher_id);

-- TASK 6 & 8: GST Transaction Detail Register (Ready for GSTR-1, 3B, 2B, ITC, RCM, HSN/SAC Summary)
CREATE TABLE IF NOT EXISTS public.gst_transaction_details (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  financial_year VARCHAR(12) NOT NULL,
  voucher_id BIGINT NOT NULL REFERENCES public.finance_vouchers(id) ON DELETE RESTRICT,
  voucher_type VARCHAR(16) NOT NULL CHECK (voucher_type IN ('PURCHASE', 'SALES')),
  ledger_id UUID NOT NULL,
  gst_classification_id BIGINT NOT NULL,
  gst_rate_id BIGINT REFERENCES public.gst_classification_rates(id) ON DELETE RESTRICT,
  counterparty_gstin VARCHAR(20) NOT NULL DEFAULT '',
  gstin_validation_status VARCHAR(24) NOT NULL DEFAULT 'UNREGISTERED',
  hsn_sac_code VARCHAR(20) NOT NULL DEFAULT '',
  supply_nature VARCHAR(16) NOT NULL DEFAULT 'SERVICES',
  gst_treatment VARCHAR(20) NOT NULL DEFAULT 'TAXABLE',
  taxable_value NUMERIC(18,2) NOT NULL DEFAULT 0,
  gst_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
  cgst_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
  sgst_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
  igst_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
  cess_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
  cgst_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  sgst_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  igst_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  cess_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  rcm_status VARCHAR(16) NOT NULL DEFAULT 'NO' CHECK (rcm_status IN ('YES', 'NO', 'CONDITIONAL')),
  itc_eligibility VARCHAR(16) NOT NULL DEFAULT 'INELIGIBLE' CHECK (itc_eligibility IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL', 'NOT_APPLICABLE')),
  section_17_5_flag VARCHAR(16) NOT NULL DEFAULT 'NO',
  itc_decision_reason VARCHAR(240) NOT NULL DEFAULT '',
  itc_claimed_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  place_of_supply VARCHAR(64) NOT NULL,
  supply_scope VARCHAR(16) NOT NULL CHECK (supply_scope IN ('INTRA_STATE', 'INTER_STATE')),
  invoice_number VARCHAR(64) NOT NULL,
  invoice_date DATE NOT NULL,
  transaction_date DATE NOT NULL,
  gstr2b_match_status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  override_applied BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (ledger_id, company_id) REFERENCES public.gl_accounts(id, company_id) ON DELETE RESTRICT,
  FOREIGN KEY (gst_classification_id, company_id) REFERENCES public.gst_classifications(id, company_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_gst_tx_company_period
  ON public.gst_transaction_details (company_id, financial_year, voucher_type, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_gst_tx_hsn_sac
  ON public.gst_transaction_details (company_id, hsn_sac_code);
CREATE INDEX IF NOT EXISTS idx_gst_tx_rcm_itc
  ON public.gst_transaction_details (company_id, rcm_status, itc_eligibility);
CREATE INDEX IF NOT EXISTS idx_gst_tx_gstin
  ON public.gst_transaction_details (company_id, counterparty_gstin);
