ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS call_outcome VARCHAR(80),
  ADD COLUMN IF NOT EXISTS business_classification VARCHAR(100),
  ADD COLUMN IF NOT EXISTS work_bucket VARCHAR(40),
  ADD COLUMN IF NOT EXISTS next_followup_date DATE;
ALTER TABLE public.lead_followups
  ADD COLUMN IF NOT EXISTS call_outcome VARCHAR(80),
  ADD COLUMN IF NOT EXISTS business_classification VARCHAR(100),
  ADD COLUMN IF NOT EXISTS work_bucket VARCHAR(40);
ALTER TABLE public.lead_duplicate_reviews ALTER COLUMN match_type SET DEFAULT 'exact_name';
CREATE INDEX IF NOT EXISTS ix_leads_company_work_bucket ON public.leads (company_id, work_bucket, next_followup_date);
