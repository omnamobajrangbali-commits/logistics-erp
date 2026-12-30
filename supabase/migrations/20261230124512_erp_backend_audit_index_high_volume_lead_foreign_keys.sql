SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
-- Add targeted leading-column indexes for the highest-row-count missing FK indexes.
CREATE INDEX IF NOT EXISTS idx_audit_lead_audit_log_lead_id ON public.lead_audit_log (lead_id);
CREATE INDEX IF NOT EXISTS idx_audit_lead_followups_lead_id ON public.lead_followups (lead_id);
CREATE INDEX IF NOT EXISTS idx_audit_leads_merged_into_lead_id ON public.leads (merged_into_lead_id);
CREATE INDEX IF NOT EXISTS idx_audit_leads_source_id ON public.leads (source_id);
CREATE INDEX IF NOT EXISTS idx_audit_leads_import_batch_id ON public.leads (import_batch_id);
