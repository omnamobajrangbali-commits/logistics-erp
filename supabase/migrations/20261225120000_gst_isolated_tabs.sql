-- =====================================================================
-- RAJA LOGISTICS ERP · FINANCE & TAX COMPLIANCE · GST-001
-- Isolated GST Classification Tabs (1-to-1 Table per Tab)
-- Rules:
--   1. Each tab owns its own table (tab_key, record_id, version).
--   2. System presets (is_system_preset = TRUE) are strictly read-only.
--   3. Post-entry overrides live in gst_tab_overrides (source untouched).
--   4. Outward (GSTR-1/3.1) and Inward (ITC/RCM/Reversals) stay isolated.
-- Non-destructive: keeps all existing GST-001 tables untouched.
-- =====================================================================

-- 1. OUTWARD SUPPLY TAB (Auto ID: OG0001 / OS0001)
CREATE TABLE IF NOT EXISTS public.gst_tab_outward (
  id                          BIGSERIAL PRIMARY KEY,
  company_id                  BIGINT NOT NULL,
  tab_key                     TEXT NOT NULL DEFAULT 'outward' CHECK (tab_key = 'outward'),
  classification_code         TEXT NOT NULL,
  classification_name         TEXT NOT NULL,
  nature_of_supply            TEXT NOT NULL CHECK (nature_of_supply IN ('GOODS','SERVICES')),
  type_of_supply              TEXT NOT NULL CHECK (type_of_supply IN ('OUTWARD_TAXABLE','OUTWARD_ZERO_RATED','OUTWARD_NIL_EXEMPT','OUTWARD_NON_GST')),
  gstr3b_bucket               TEXT NOT NULL DEFAULT '3.1(a)',
  hsn_code                    TEXT NOT NULL DEFAULT '',
  sac_code                    TEXT NOT NULL DEFAULT '',
  zero_rated_classification   TEXT NOT NULL DEFAULT 'NOT_APPLICABLE' CHECK (zero_rated_classification IN ('NOT_APPLICABLE','WITH_PAYMENT_OF_TAX','WITHOUT_PAYMENT_LUT_BOND')),
  export_sez_classification   TEXT NOT NULL DEFAULT 'NOT_APPLICABLE' CHECK (export_sez_classification IN ('NOT_APPLICABLE','EXPORT_GOODS','EXPORT_SERVICES','SEZ_WITH_TAX','SEZ_WITHOUT_TAX','DEEMED_EXPORT')),
  igst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (igst_rate >= 0 AND igst_rate <= 100),
  cgst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (cgst_rate >= 0 AND cgst_rate <= 50),
  sgst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (sgst_rate >= 0 AND sgst_rate <= 50),
  cess_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (cess_rate >= 0 AND cess_rate <= 400),
  effective_from              DATE NOT NULL,
  remarks                     TEXT NOT NULL DEFAULT '',
  is_system_preset            BOOLEAN NOT NULL DEFAULT FALSE,
  cloned_from_id              BIGINT NULL,
  cloned_from_code            TEXT NULL,
  is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
  version                     INTEGER NOT NULL DEFAULT 1,
  created_by                  TEXT NOT NULL DEFAULT '',
  updated_by                  TEXT NOT NULL DEFAULT '',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, classification_code)
);
CREATE INDEX IF NOT EXISTS idx_gst_tab_outward_co_nat ON public.gst_tab_outward (company_id, nature_of_supply, is_active);
CREATE INDEX IF NOT EXISTS idx_gst_tab_outward_co_eff ON public.gst_tab_outward (company_id, effective_from DESC);

-- 2. INWARD SUPPLY TAB (Auto ID: IG0001 / IS0001)
CREATE TABLE IF NOT EXISTS public.gst_tab_inward (
  id                          BIGSERIAL PRIMARY KEY,
  company_id                  BIGINT NOT NULL,
  tab_key                     TEXT NOT NULL DEFAULT 'inward' CHECK (tab_key = 'inward'),
  classification_code         TEXT NOT NULL,
  classification_name         TEXT NOT NULL,
  nature_of_supply            TEXT NOT NULL CHECK (nature_of_supply IN ('GOODS','SERVICES')),
  eligible_itc                TEXT NOT NULL DEFAULT 'YES' CHECK (eligible_itc IN ('YES','NO')),
  itc_available_type          TEXT NOT NULL DEFAULT 'ALL_OTHER_ITC' CHECK (itc_available_type IN ('NOT_APPLICABLE','IMPORT_OF_GOODS','IMPORT_OF_SERVICES','INWARD_RCM','INWARD_ISD','ALL_OTHER_ITC')),
  gstr3b_bucket               TEXT NOT NULL DEFAULT '4(A)(5)',
  hsn_code                    TEXT NOT NULL DEFAULT '',
  sac_code                    TEXT NOT NULL DEFAULT '',
  igst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (igst_rate >= 0 AND igst_rate <= 100),
  cgst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (cgst_rate >= 0 AND cgst_rate <= 50),
  sgst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (sgst_rate >= 0 AND sgst_rate <= 50),
  cess_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (cess_rate >= 0 AND cess_rate <= 400),
  is_proportionate_ineligible TEXT NOT NULL DEFAULT 'NO' CHECK (is_proportionate_ineligible IN ('YES','NO')),
  is_common_gst_itc           TEXT NOT NULL DEFAULT 'NO' CHECK (is_common_gst_itc IN ('YES','NO')),
  itc_reversed_type           TEXT NOT NULL DEFAULT 'NONE' CHECK (itc_reversed_type IN ('NONE','RULE_38','RULE_42','RULE_43','SECTION_17_5','OTHERS')),
  rcm_applicable              TEXT NOT NULL DEFAULT 'NO' CHECK (rcm_applicable IN ('YES','NO')),
  is_non_gst_supply           BOOLEAN NOT NULL DEFAULT FALSE,
  effective_from              DATE NOT NULL,
  remarks                     TEXT NOT NULL DEFAULT '',
  is_system_preset            BOOLEAN NOT NULL DEFAULT FALSE,
  cloned_from_id              BIGINT NULL,
  cloned_from_code            TEXT NULL,
  is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
  version                     INTEGER NOT NULL DEFAULT 1,
  created_by                  TEXT NOT NULL DEFAULT '',
  updated_by                  TEXT NOT NULL DEFAULT '',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, classification_code)
);
CREATE INDEX IF NOT EXISTS idx_gst_tab_inward_co_nat ON public.gst_tab_inward (company_id, nature_of_supply, is_active);
CREATE INDEX IF NOT EXISTS idx_gst_tab_inward_co_eff ON public.gst_tab_inward (company_id, effective_from DESC);

-- 3. SECTION & RULE MASTER TAB (Auto ID: SR-0001)
CREATE TABLE IF NOT EXISTS public.gst_tab_section_rules (
  id                          BIGSERIAL PRIMARY KEY,
  company_id                  BIGINT NOT NULL,
  tab_key                     TEXT NOT NULL DEFAULT 'section_rules' CHECK (tab_key = 'section_rules'),
  rule_code                   TEXT NOT NULL,
  rule_title                  TEXT NOT NULL,
  category                    TEXT NOT NULL CHECK (category IN ('CGST_SECTION','CGST_RULE','SCHEDULE_I','SCHEDULE_II','SCHEDULE_III','VALUATION_RULE','NOTIFICATION')),
  legal_reference             TEXT NOT NULL DEFAULT '',
  applies_to                  TEXT NOT NULL DEFAULT 'BOTH' CHECK (applies_to IN ('OUTWARD','INWARD','BOTH')),
  tax_effect                  TEXT NOT NULL DEFAULT 'STANDARD',
  description                 TEXT NOT NULL DEFAULT '',
  effective_from              DATE NOT NULL,
  is_system_preset            BOOLEAN NOT NULL DEFAULT FALSE,
  cloned_from_id              BIGINT NULL,
  cloned_from_code            TEXT NULL,
  is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
  version                     INTEGER NOT NULL DEFAULT 1,
  created_by                  TEXT NOT NULL DEFAULT '',
  updated_by                  TEXT NOT NULL DEFAULT '',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, rule_code)
);
CREATE INDEX IF NOT EXISTS idx_gst_tab_sr_co_cat ON public.gst_tab_section_rules (company_id, category, is_active);

-- 4. E-WAY BILL CONFIGURATION TAB (Auto ID: EWB-0001)
CREATE TABLE IF NOT EXISTS public.gst_tab_eway_config (
  id                          BIGSERIAL PRIMARY KEY,
  company_id                  BIGINT NOT NULL,
  tab_key                     TEXT NOT NULL DEFAULT 'eway_config' CHECK (tab_key = 'eway_config'),
  config_code                 TEXT NOT NULL,
  config_name                 TEXT NOT NULL,
  eway_applicable             TEXT NOT NULL DEFAULT 'YES' CHECK (eway_applicable IN ('YES','NO')),
  threshold_amount            NUMERIC(14,2) NOT NULL DEFAULT 50000 CHECK (threshold_amount >= 0),
  supply_type                 TEXT NOT NULL DEFAULT 'OUTWARD',
  sub_supply_type             TEXT NOT NULL DEFAULT 'SUPPLY',
  doc_type                    TEXT NOT NULL DEFAULT 'TAX_INVOICE',
  exempt_reason               TEXT NOT NULL DEFAULT '',
  legal_reference             TEXT NOT NULL DEFAULT '',
  effective_from              DATE NOT NULL,
  is_system_preset            BOOLEAN NOT NULL DEFAULT FALSE,
  cloned_from_id              BIGINT NULL,
  cloned_from_code            TEXT NULL,
  is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
  version                     INTEGER NOT NULL DEFAULT 1,
  created_by                  TEXT NOT NULL DEFAULT '',
  updated_by                  TEXT NOT NULL DEFAULT '',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, config_code)
);
CREATE INDEX IF NOT EXISTS idx_gst_tab_ewb_co ON public.gst_tab_eway_config (company_id, is_active);

-- 5. E-INVOICE CONFIGURATION TAB (Auto ID: EINV-0001)
CREATE TABLE IF NOT EXISTS public.gst_tab_einvoice_config (
  id                          BIGSERIAL PRIMARY KEY,
  company_id                  BIGINT NOT NULL,
  tab_key                     TEXT NOT NULL DEFAULT 'einvoice_config' CHECK (tab_key = 'einvoice_config'),
  config_code                 TEXT NOT NULL,
  config_name                 TEXT NOT NULL,
  einvoice_applicable         TEXT NOT NULL DEFAULT 'YES' CHECK (einvoice_applicable IN ('YES','NO')),
  supply_type                 TEXT NOT NULL DEFAULT 'B2B',
  doc_type                    TEXT NOT NULL DEFAULT 'INV',
  exemption_reason            TEXT NOT NULL DEFAULT '',
  turnover_note               TEXT NOT NULL DEFAULT '',
  legal_reference             TEXT NOT NULL DEFAULT '',
  effective_from              DATE NOT NULL,
  is_system_preset            BOOLEAN NOT NULL DEFAULT FALSE,
  cloned_from_id              BIGINT NULL,
  cloned_from_code            TEXT NULL,
  is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
  version                     INTEGER NOT NULL DEFAULT 1,
  created_by                  TEXT NOT NULL DEFAULT '',
  updated_by                  TEXT NOT NULL DEFAULT '',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, config_code)
);
CREATE INDEX IF NOT EXISTS idx_gst_tab_einv_co ON public.gst_tab_einvoice_config (company_id, is_active);

-- 6. GST RATE & HSN/SAC MASTER TAB (Auto ID: HR-0001)
CREATE TABLE IF NOT EXISTS public.gst_tab_hsn_sac_rates (
  id                          BIGSERIAL PRIMARY KEY,
  company_id                  BIGINT NOT NULL,
  tab_key                     TEXT NOT NULL DEFAULT 'hsn_sac_rates' CHECK (tab_key = 'hsn_sac_rates'),
  rate_code                   TEXT NOT NULL,
  nature_of_supply            TEXT NOT NULL CHECK (nature_of_supply IN ('GOODS','SERVICES')),
  hsn_sac_code                TEXT NOT NULL,
  description                 TEXT NOT NULL,
  igst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (igst_rate >= 0 AND igst_rate <= 100),
  cgst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (cgst_rate >= 0 AND cgst_rate <= 50),
  sgst_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (sgst_rate >= 0 AND sgst_rate <= 50),
  cess_rate                   NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (cess_rate >= 0 AND cess_rate <= 400),
  notification_no             TEXT NOT NULL DEFAULT '',
  effective_from              DATE NOT NULL,
  is_system_preset            BOOLEAN NOT NULL DEFAULT FALSE,
  cloned_from_id              BIGINT NULL,
  cloned_from_code            TEXT NULL,
  is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
  version                     INTEGER NOT NULL DEFAULT 1,
  created_by                  TEXT NOT NULL DEFAULT '',
  updated_by                  TEXT NOT NULL DEFAULT '',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, rate_code)
);
CREATE INDEX IF NOT EXISTS idx_gst_tab_hsr_co_code ON public.gst_tab_hsn_sac_rates (company_id, hsn_sac_code, effective_from DESC);

-- 7. OVERRIDES & POST-ENTRY RECLASSIFICATION LOG (Auto ID: OVR-0001)
-- Never mutates original voucher/master records or system presets.
CREATE TABLE IF NOT EXISTS public.gst_tab_overrides (
  id                          BIGSERIAL PRIMARY KEY,
  company_id                  BIGINT NOT NULL,
  tab_key                     TEXT NOT NULL DEFAULT 'overrides' CHECK (tab_key = 'overrides'),
  override_code               TEXT NOT NULL,
  source_tab_key              TEXT NOT NULL CHECK (source_tab_key IN ('outward','inward','section_rules','eway_config','einvoice_config','hsn_sac_rates','voucher')),
  source_record_id            TEXT NOT NULL,
  source_code                 TEXT NOT NULL DEFAULT '',
  override_field              TEXT NOT NULL DEFAULT 'RECLASSIFICATION',
  previous_value              TEXT NOT NULL DEFAULT '',
  override_value              TEXT NOT NULL DEFAULT '',
  reason                      TEXT NOT NULL,
  effective_from              DATE NOT NULL,
  status                      TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','APPLIED','REJECTED')),
  before_snapshot             JSONB NULL,
  after_snapshot              JSONB NULL,
  is_system_preset            BOOLEAN NOT NULL DEFAULT FALSE,
  version                     INTEGER NOT NULL DEFAULT 1,
  created_by                  TEXT NOT NULL DEFAULT '',
  updated_by                  TEXT NOT NULL DEFAULT '',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, override_code)
);
CREATE INDEX IF NOT EXISTS idx_gst_tab_ovr_co_src ON public.gst_tab_overrides (company_id, source_tab_key, source_record_id);
CREATE INDEX IF NOT EXISTS idx_gst_tab_ovr_co_status ON public.gst_tab_overrides (company_id, status, effective_from DESC);
