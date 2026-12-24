-- GST-001 · GST Classification Master (Outward & Inward Separate, Schedules, Valuation, PoS, e-Invoice/e-Way, Rate History & Audit)
-- Non-destructive & idempotent.

BEGIN;

CREATE TABLE IF NOT EXISTS public.gst_classifications (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL,
  classification_code VARCHAR(32) NOT NULL,
  supply_direction VARCHAR(10) NOT NULL CHECK (supply_direction IN ('OUTWARD', 'INWARD')),
  classification_name VARCHAR(200) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  linked_mapped_id VARCHAR(32) NOT NULL DEFAULT '',

  -- Inward Question #1: (6) Non GST Supply (if TRUE, entire inward row frozen)
  is_non_gst BOOLEAN NOT NULL DEFAULT FALSE,

  -- Outward Nature of Supplies (GSTR-3B 3.1) / Inward reference
  nature_of_supply VARCHAR(120) NOT NULL DEFAULT '',

  -- Goods / Services selector (drives HSN vs SAC exclusively)
  goods_or_services VARCHAR(12) NOT NULL DEFAULT 'GOODS' CHECK (goods_or_services IN ('GOODS', 'SERVICES')),
  hsn_code VARCHAR(16) NOT NULL DEFAULT '',
  sac_code VARCHAR(16) NOT NULL DEFAULT '',

  -- Outward zero-rated controls (enabled ONLY for (b) Zero Rated)
  zero_rated_type VARCHAR(64) NOT NULL DEFAULT 'NOT_APPLICABLE',
  export_sez_type VARCHAR(64) NOT NULL DEFAULT 'NOT_APPLICABLE',

  -- CGST Schedules I, II, III & Valuation Rules (default Sec 15(1))
  schedule_ref VARCHAR(40) NOT NULL DEFAULT 'NORMAL_SEC_7',
  schedule_sub_item VARCHAR(180) NOT NULL DEFAULT '',
  valuation_rule VARCHAR(80) NOT NULL DEFAULT 'SEC_15_1_TRANSACTION_VALUE',

  -- Inward-only RCM & Table 4 Eligible ITC (YES default; NO disables 4(A))
  is_rcm BOOLEAN NOT NULL DEFAULT FALSE,
  eligible_itc BOOLEAN NOT NULL DEFAULT TRUE,
  itc_available_type VARCHAR(120) NOT NULL DEFAULT '',
  itc_reversed_type VARCHAR(120) NOT NULL DEFAULT 'NONE',
  law_note TEXT NOT NULL DEFAULT '',

  -- Linked e-Invoice / e-Way Bill classification codes (configured in separate tab)
  einvoice_supply_type VARCHAR(32) NOT NULL DEFAULT '',
  eway_rule_code VARCHAR(32) NOT NULL DEFAULT '',

  -- Current effective-date tax rate snapshot (CGST & SGST auto = IGST / 2)
  igst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
  cgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
  sgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
  cess_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,

  created_by INTEGER,
  updated_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, classification_code)
);

CREATE INDEX IF NOT EXISTS idx_gst_class_company_dir
  ON public.gst_classifications (company_id, supply_direction, status);

CREATE TABLE IF NOT EXISTS public.gst_classification_rates (
  id BIGSERIAL PRIMARY KEY,
  classification_id BIGINT NOT NULL REFERENCES public.gst_classifications(id) ON DELETE CASCADE,
  company_id BIGINT NOT NULL,
  igst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
  cgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
  sgst_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
  cess_rate NUMERIC(8, 4) NOT NULL DEFAULT 0,
  effective_from DATE NOT NULL,
  effective_to DATE,
  notification_ref VARCHAR(120) NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE INDEX IF NOT EXISTS idx_gst_class_rates_lookup
  ON public.gst_classification_rates (classification_id, effective_from DESC);

CREATE TABLE IF NOT EXISTS public.gst_classification_audit (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL,
  classification_id BIGINT,
  classification_code VARCHAR(32) NOT NULL DEFAULT '',
  action VARCHAR(32) NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  old_value JSONB,
  new_value JSONB,
  changed_by INTEGER,
  changed_by_name VARCHAR(120) NOT NULL DEFAULT '',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gst_class_audit_company
  ON public.gst_classification_audit (company_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS public.gst_pos_rules (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL,
  rule_code VARCHAR(32) NOT NULL,
  section_ref VARCHAR(40) NOT NULL,
  supply_type VARCHAR(16) NOT NULL CHECK (supply_type IN ('GOODS', 'SERVICES')),
  scenario_name VARCHAR(255) NOT NULL,
  pos_determined_by VARCHAR(255) NOT NULL,
  auto_treatment VARCHAR(255) NOT NULL,
  ledger_trigger VARCHAR(255) NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, rule_code)
);

ALTER TABLE public.gst_pos_rules ALTER COLUMN scenario_name TYPE VARCHAR(255);
ALTER TABLE public.gst_pos_rules ALTER COLUMN pos_determined_by TYPE VARCHAR(255);
ALTER TABLE public.gst_pos_rules ALTER COLUMN auto_treatment TYPE VARCHAR(255);
ALTER TABLE public.gst_pos_rules ALTER COLUMN ledger_trigger TYPE VARCHAR(255);

CREATE TABLE IF NOT EXISTS public.gst_einvoice_eway_rules (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL,
  category VARCHAR(16) NOT NULL CHECK (category IN ('EINVOICE', 'EWAY_BILL')),
  rule_code VARCHAR(32) NOT NULL,
  rule_name VARCHAR(180) NOT NULL,
  applies_when VARCHAR(255) NOT NULL DEFAULT '',
  portal_code VARCHAR(64) NOT NULL DEFAULT '',
  threshold_rule VARCHAR(160) NOT NULL DEFAULT '',
  exemption_note TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, rule_code)
);

ALTER TABLE public.gst_einvoice_eway_rules ALTER COLUMN applies_when TYPE VARCHAR(255);

INSERT INTO public.erp_modules (module_code, module_name, parent_module_code, display_order)
VALUES ('FIN', 'FINANCE', NULL, 5)
ON CONFLICT (module_code) DO NOTHING;

INSERT INTO public.erp_resources (resource_code, module_code, resource_name, resource_type, parent_resource_code, display_order)
VALUES ('FIN_GST_CLASS', 'FIN', 'GST Classification Master (GST-001)', 'FORM', NULL, 30)
ON CONFLICT (resource_code) DO UPDATE SET
  module_code = EXCLUDED.module_code,
  resource_name = EXCLUDED.resource_name,
  is_active = TRUE;

COMMIT;
