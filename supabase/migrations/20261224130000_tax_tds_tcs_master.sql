-- Pre-seeded TDS & TCS Master (Fixed Identity vs. Date-Effective Rate Rules)
-- Non-destructive & idempotent. No external live tax API dependency.

BEGIN;

CREATE TABLE IF NOT EXISTS public.tax_section_master (
  id BIGSERIAL PRIMARY KEY,
  category VARCHAR(24) NOT NULL CHECK (category IN ('Domestic TDS', 'Foreign TDS', 'TCS')),
  code VARCHAR(24) NOT NULL,
  old_section VARCHAR(64) NOT NULL DEFAULT '',
  new_section_2025 VARCHAR(64) NOT NULL DEFAULT '',
  nature_of_payment TEXT NOT NULL DEFAULT '',
  default_return_form VARCHAR(40) NOT NULL DEFAULT '',
  responsible_deductor TEXT NOT NULL DEFAULT '',
  deduction_trigger VARCHAR(12) NOT NULL DEFAULT 'BOTH' CHECK (deduction_trigger IN ('CREDIT', 'PAYMENT', 'BOTH')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  remarks TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (category, code, old_section, new_section_2025)
);

CREATE INDEX IF NOT EXISTS idx_tax_section_master_code ON public.tax_section_master (code);
CREATE INDEX IF NOT EXISTS idx_tax_section_master_category ON public.tax_section_master (category, is_active);

CREATE TABLE IF NOT EXISTS public.tax_rate_rules (
  id BIGSERIAL PRIMARY KEY,
  tax_section_id BIGINT NOT NULL REFERENCES public.tax_section_master(id) ON DELETE RESTRICT,
  resident_status VARCHAR(16) NOT NULL DEFAULT 'BOTH' CHECK (resident_status IN ('RESIDENT', 'NON_RESIDENT', 'BOTH')),
  rate_raw TEXT NOT NULL DEFAULT '',
  rate_individual_huf NUMERIC(8, 4),
  rate_others NUMERIC(8, 4),
  threshold_raw TEXT NOT NULL DEFAULT '',
  threshold_single NUMERIC(18, 2),
  threshold_annual NUMERIC(18, 2),
  threshold_period VARCHAR(16) NOT NULL DEFAULT 'NONE' CHECK (threshold_period IN ('PER_TX', 'PER_MONTH', 'ANNUAL', 'EXCESS_OVER', 'NONE')),
  no_pan_rate_fallback NUMERIC(8, 4) NOT NULL DEFAULT 20.0000,
  effective_from DATE NOT NULL DEFAULT DATE '2025-04-01',
  effective_to DATE,
  needs_manual_review BOOLEAN NOT NULL DEFAULT FALSE,
  parse_note TEXT NOT NULL DEFAULT '',
  is_seed BOOLEAN NOT NULL DEFAULT FALSE,
  created_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE INDEX IF NOT EXISTS idx_tax_rate_rules_lookup
  ON public.tax_rate_rules (tax_section_id, resident_status, effective_from DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tax_rate_rules_seed_unique
  ON public.tax_rate_rules (tax_section_id, effective_from, resident_status)
  WHERE is_seed = TRUE;

INSERT INTO public.erp_modules (module_code, module_name, parent_module_code, display_order)
VALUES ('FIN', 'FINANCE', NULL, 5)
ON CONFLICT (module_code) DO NOTHING;

INSERT INTO public.erp_resources (resource_code, module_code, resource_name, resource_type, parent_resource_code, display_order)
VALUES ('FIN_TAX_MASTER', 'FIN', 'TDS & TCS Master (Compliance & Taxes)', 'FORM', NULL, 20)
ON CONFLICT (resource_code) DO UPDATE
SET module_code = EXCLUDED.module_code,
    resource_name = EXCLUDED.resource_name,
    is_active = TRUE;

COMMIT;
