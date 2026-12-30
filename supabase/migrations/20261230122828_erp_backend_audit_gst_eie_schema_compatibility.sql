-- Preserve every legacy GST rule and its original descriptive/legal metadata.
-- Structured fields without a source value deliberately remain NULL pending review.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
ALTER TABLE public.gst_einvoice_eway_rules
  ADD COLUMN IF NOT EXISTS rule_category varchar(16),
  ADD COLUMN IF NOT EXISTS einvoice_applicable varchar(12),
  ADD COLUMN IF NOT EXISTS einvoice_supply_type varchar(16),
  ADD COLUMN IF NOT EXISTS einvoice_doc_type varchar(12),
  ADD COLUMN IF NOT EXISTS einvoice_exemption_reason varchar(240),
  ADD COLUMN IF NOT EXISTS eway_applicable varchar(12),
  ADD COLUMN IF NOT EXISTS eway_threshold_amount numeric(14,2),
  ADD COLUMN IF NOT EXISTS eway_supply_type varchar(16),
  ADD COLUMN IF NOT EXISTS eway_sub_supply_type varchar(32),
  ADD COLUMN IF NOT EXISTS eway_doc_type varchar(24),
  ADD COLUMN IF NOT EXISTS eway_exempt_reason varchar(240),
  ADD COLUMN IF NOT EXISTS legal_reference varchar(120),
  ADD COLUMN IF NOT EXISTS effective_from date,
  ADD COLUMN IF NOT EXISTS effective_to date,
  ADD COLUMN IF NOT EXISTS created_by integer,
  ADD COLUMN IF NOT EXISTS updated_by integer;
-- Only information with an exact, lossless legacy equivalent is backfilled.
UPDATE public.gst_einvoice_eway_rules SET rule_category = category WHERE rule_category IS NULL;
ALTER TABLE public.gst_einvoice_eway_rules ALTER COLUMN rule_category SET NOT NULL;
ALTER TABLE public.gst_einvoice_eway_rules DROP CONSTRAINT IF EXISTS gst_einvoice_eway_rules_category_check;
ALTER TABLE public.gst_einvoice_eway_rules
  ADD CONSTRAINT gst_einvoice_eway_rules_category_check CHECK (category IN ('EINVOICE','EWAY_BILL','BOTH')),
  ADD CONSTRAINT gst_einvoice_eway_rules_rule_category_check CHECK (rule_category IN ('EINVOICE','EWAY_BILL','BOTH')),
  ADD CONSTRAINT gst_einvoice_eway_rules_categories_match CHECK (rule_category = category),
  ADD CONSTRAINT gst_einvoice_eway_rules_einvoice_applicable_check CHECK (einvoice_applicable IN ('YES','NO','EXEMPT')),
  ADD CONSTRAINT gst_einvoice_eway_rules_eway_applicable_check CHECK (eway_applicable IN ('YES','NO','EXEMPT')),
  ADD CONSTRAINT gst_einvoice_eway_rules_threshold_nonnegative CHECK (eway_threshold_amount >= 0),
  ADD CONSTRAINT gst_einvoice_eway_rules_effective_range_check CHECK (effective_to IS NULL OR effective_from IS NOT NULL AND effective_to >= effective_from);
-- Keep both old and new API representations compatible, including BOTH.
CREATE OR REPLACE FUNCTION public.erp_sync_gst_eie_category() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.rule_category IS NULL THEN NEW.rule_category := NEW.category;
    ELSIF NEW.category IS NULL THEN NEW.category := NEW.rule_category;
    END IF;
  ELSE
    IF NEW.rule_category IS DISTINCT FROM OLD.rule_category AND NEW.category IS NOT DISTINCT FROM OLD.category THEN
      NEW.category := NEW.rule_category;
    ELSIF NEW.category IS DISTINCT FROM OLD.category AND NEW.rule_category IS NOT DISTINCT FROM OLD.rule_category THEN
      NEW.rule_category := NEW.category;
    END IF;
  END IF;
  IF NEW.category IS DISTINCT FROM NEW.rule_category THEN
    RAISE EXCEPTION 'GST rule category and legacy category must agree' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.erp_sync_gst_eie_category() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER erp_sync_gst_eie_category BEFORE INSERT OR UPDATE OF category, rule_category
ON public.gst_einvoice_eway_rules FOR EACH ROW EXECUTE FUNCTION public.erp_sync_gst_eie_category();
CREATE INDEX IF NOT EXISTS idx_gst_eie_company ON public.gst_einvoice_eway_rules (company_id, rule_category, is_active);
