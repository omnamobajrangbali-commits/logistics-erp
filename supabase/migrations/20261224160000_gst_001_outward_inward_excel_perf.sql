-- ============================================================================
-- RAJA_LOGISTICS_ERP · GST-001 Upgrade (Outward/Inward, GSTR-3B, Performance)
-- Non-destructive migration: preserves all existing IDs, rates & transactions.
-- TDS & TCS Classification Masters remain separate (reserved for future).
-- ============================================================================

ALTER TABLE public.gst_classifications
  ADD COLUMN IF NOT EXISTS nature_of_supply VARCHAR(40) NOT NULL DEFAULT 'OUTWARD_TAXABLE',
  ADD COLUMN IF NOT EXISTS gstr3b_category VARCHAR(16) NOT NULL DEFAULT '3.1(a)',
  ADD COLUMN IF NOT EXISTS zero_rated_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN IF NOT EXISTS export_sez_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN IF NOT EXISTS itc_available_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN IF NOT EXISTS itc_reversal_classification VARCHAR(32) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS itc_restriction_reference TEXT NOT NULL DEFAULT '';

-- Allow NOT_APPLICABLE on Outward rows without dropping historical data
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gst_classifications_itc_eligibility_check') THEN
    ALTER TABLE public.gst_classifications DROP CONSTRAINT gst_classifications_itc_eligibility_check;
  END IF;
  ALTER TABLE public.gst_classifications
    ADD CONSTRAINT gst_classifications_itc_eligibility_check
    CHECK (itc_eligibility IN ('ELIGIBLE', 'INELIGIBLE', 'RESTRICTED', 'PARTIAL', 'NOT_APPLICABLE'));
END $$;

-- Relax deprecated columns (tax_liability, applicable_invoice_type) so inserts no longer depend on them
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='gst_classifications' AND column_name='tax_liability') THEN
    ALTER TABLE public.gst_classifications ALTER COLUMN tax_liability DROP NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='gst_classifications' AND column_name='applicable_invoice_type') THEN
    ALTER TABLE public.gst_classifications ALTER COLUMN applicable_invoice_type DROP NOT NULL;
  END IF;
END $$;

-- Backfill nature_of_supply & gstr3b_category cleanly for any existing records
UPDATE public.gst_classifications
SET
  nature_of_supply = CASE
    WHEN transaction_nature = 'OUTWARD' AND gst_treatment = 'ZERO_RATED' THEN 'OUTWARD_ZERO_RATED'
    WHEN transaction_nature = 'OUTWARD' AND gst_treatment IN ('EXEMPT','NIL_RATED') THEN 'OUTWARD_NIL_EXEMPT'
    WHEN transaction_nature = 'OUTWARD' AND gst_treatment = 'NON_GST' THEN 'OUTWARD_NON_GST'
    WHEN transaction_nature = 'OUTWARD' THEN 'OUTWARD_TAXABLE'
    WHEN rcm_applicable = 'YES' THEN 'INWARD_RCM'
    WHEN gst_treatment IN ('EXEMPT','NIL_RATED') THEN 'INWARD_EXEMPT_NIL'
    WHEN gst_treatment = 'NON_GST' THEN 'INWARD_NON_GST'
    ELSE 'INWARD_TAXABLE'
  END,
  gstr3b_category = CASE
    WHEN transaction_nature = 'OUTWARD' AND gst_treatment = 'ZERO_RATED' THEN '3.1(b)'
    WHEN transaction_nature = 'OUTWARD' AND gst_treatment IN ('EXEMPT','NIL_RATED') THEN '3.1(c)'
    WHEN transaction_nature = 'OUTWARD' AND gst_treatment = 'NON_GST' THEN '3.1(e)'
    WHEN transaction_nature = 'OUTWARD' THEN '3.1(a)'
    WHEN rcm_applicable = 'YES' THEN '3.1(d)'
    WHEN section_17_5_applicable = 'YES' THEN '4(D)(1)'
    ELSE '4(A)(5)'
  END,
  itc_available_classification = CASE
    WHEN transaction_nature = 'OUTWARD' THEN 'NOT_APPLICABLE'
    WHEN rcm_applicable = 'YES' THEN 'INWARD_RCM'
    ELSE 'ALL_OTHER_ITC'
  END,
  itc_reversal_classification = CASE
    WHEN section_17_5_applicable = 'YES' THEN 'SECTION_17_5'
    ELSE 'NONE'
  END
WHERE gstr3b_category = '3.1(a)' AND transaction_nature IN ('INWARD', 'OUTWARD');

-- Enrich GST transaction detail table with GSTR-3B & distinct ITC reversal tracking
ALTER TABLE public.gst_transaction_details
  ADD COLUMN IF NOT EXISTS nature_of_supply VARCHAR(40) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gstr3b_category VARCHAR(16) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS itc_available_classification VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN IF NOT EXISTS itc_reversal_classification VARCHAR(32) NOT NULL DEFAULT 'NONE';

-- Performance indexes for pagination, search, lookup, and safe bulk delete checks
CREATE INDEX IF NOT EXISTS idx_gst_classifications_dir_status ON public.gst_classifications (company_id, transaction_nature, is_active, nature_of_supply);
CREATE INDEX IF NOT EXISTS idx_gst_classifications_hsn ON public.gst_classifications (company_id, hsn_code);
CREATE INDEX IF NOT EXISTS idx_gst_classifications_sac ON public.gst_classifications (company_id, sac_code);
CREATE INDEX IF NOT EXISTS idx_gst_classifications_name ON public.gst_classifications (company_id, classification_name);
CREATE INDEX IF NOT EXISTS idx_gst_tx_cls_ref ON public.gst_transaction_details (company_id, gst_classification_id);
CREATE INDEX IF NOT EXISTS idx_ledger_gst_map_cls_ref ON public.ledger_gst_mappings (company_id, gst_classification_id);
