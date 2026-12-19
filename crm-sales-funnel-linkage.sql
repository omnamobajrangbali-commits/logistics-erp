-- Additive Sales Funnel linkage: Lead -> Enquiry -> Customer.
-- Existing Customer-linked enquiries remain source_type='customer'.
ALTER TABLE public.enquiries
    ADD COLUMN IF NOT EXISTS source_type VARCHAR(20) NOT NULL DEFAULT 'customer',
    ADD COLUMN IF NOT EXISTS lead_id BIGINT,
    ADD COLUMN IF NOT EXISTS lead_source_id BIGINT,
    ADD COLUMN IF NOT EXISTS party_address TEXT;

UPDATE public.enquiries
SET source_type = CASE WHEN lead_id IS NOT NULL THEN 'lead' ELSE 'customer' END
WHERE source_type IS NULL OR source_type NOT IN ('lead', 'customer');

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.enquiries'::regclass
          AND conname = 'enquiries_lead_id_fkey'
    ) THEN
        ALTER TABLE public.enquiries
            ADD CONSTRAINT enquiries_lead_id_fkey
            FOREIGN KEY (lead_id) REFERENCES public.leads(lead_id) ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.enquiries'::regclass
          AND conname = 'enquiries_lead_source_id_fkey'
    ) THEN
        ALTER TABLE public.enquiries
            ADD CONSTRAINT enquiries_lead_source_id_fkey
            FOREIGN KEY (lead_source_id) REFERENCES public.lead_sources(source_id) ON DELETE SET NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.enquiries'::regclass
          AND conname = 'enquiries_source_type_check'
    ) THEN
        ALTER TABLE public.enquiries
            ADD CONSTRAINT enquiries_source_type_check
            CHECK (source_type IN ('lead', 'customer'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_enquiries_company_lead
    ON public.enquiries (company_id, lead_id, enquiry_id DESC)
    WHERE lead_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_enquiries_company_lead_source
    ON public.enquiries (company_id, lead_source_id)
    WHERE lead_source_id IS NOT NULL;
