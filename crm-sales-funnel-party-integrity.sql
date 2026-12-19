-- Enforce one authoritative party per enquiry: an existing Customer OR an active Lead.
-- Preflight confirmed the production enquiries table currently has no rows.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.enquiries'::regclass
          AND conname = 'enquiries_sales_funnel_party_integrity'
    ) THEN
        ALTER TABLE public.enquiries
            ADD CONSTRAINT enquiries_sales_funnel_party_integrity
            CHECK (
                (source_type = 'lead' AND lead_id IS NOT NULL AND customer_id IS NULL)
                OR
                (source_type = 'customer' AND customer_id IS NOT NULL AND lead_id IS NULL)
            ) NOT VALID;
    END IF;
END $$;

ALTER TABLE public.enquiries
    VALIDATE CONSTRAINT enquiries_sales_funnel_party_integrity;
