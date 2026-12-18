-- Additive schema alignment for CRM ENQ-01.
-- The current ENQ-01 API and form use these fields; earlier enquiry foundation
-- migrations created only the transport-core columns. Existing rows are retained.

ALTER TABLE public.enquiries
    ADD COLUMN IF NOT EXISTS enquiry_number VARCHAR(40),
    ADD COLUMN IF NOT EXISTS enquiry_date DATE,
    ADD COLUMN IF NOT EXISTS enquiry_time VARCHAR(20),
    ADD COLUMN IF NOT EXISTS enquiry_status VARCHAR(30),
    ADD COLUMN IF NOT EXISTS customer_code VARCHAR(60),
    ADD COLUMN IF NOT EXISTS customer_type VARCHAR(60),
    ADD COLUMN IF NOT EXISTS credit_status_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS enquiry_source VARCHAR(120),
    ADD COLUMN IF NOT EXISTS reference_person VARCHAR(160),
    ADD COLUMN IF NOT EXISTS source_remarks TEXT,
    ADD COLUMN IF NOT EXISTS received_by_emp_id VARCHAR(80),
    ADD COLUMN IF NOT EXISTS handled_by_emp_id VARCHAR(80),
    ADD COLUMN IF NOT EXISTS assigned_branch VARCHAR(180),
    ADD COLUMN IF NOT EXISTS assigned_department VARCHAR(120),
    ADD COLUMN IF NOT EXISTS commodity_name VARCHAR(200),
    ADD COLUMN IF NOT EXISTS total_quantity_tons NUMERIC(14,3),
    ADD COLUMN IF NOT EXISTS is_liquid BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS tanker_spec VARCHAR(160),
    ADD COLUMN IF NOT EXISTS kl_capacity NUMERIC(14,3),
    ADD COLUMN IF NOT EXISTS dimension_unit VARCHAR(10) NOT NULL DEFAULT 'ft',
    ADD COLUMN IF NOT EXISTS weight_per_unit NUMERIC(14,3),
    ADD COLUMN IF NOT EXISTS transit_insurance_by VARCHAR(60),
    ADD COLUMN IF NOT EXISTS toll_border_tax_terms VARCHAR(60),
    ADD COLUMN IF NOT EXISTS special_vehicle_demand VARCHAR(120),
    ADD COLUMN IF NOT EXISTS special_vehicle_permit_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS special_vehicle_permit_details VARCHAR(200),
    ADD COLUMN IF NOT EXISTS special_driver_training_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS special_driver_training_details VARCHAR(200),
    ADD COLUMN IF NOT EXISTS damage_tolerance_limit VARCHAR(120),
    ADD COLUMN IF NOT EXISTS damage_penalty_rate VARCHAR(120),
    ADD COLUMN IF NOT EXISTS max_liability_cap VARCHAR(120),
    ADD COLUMN IF NOT EXISTS total_expected_volume VARCHAR(120),
    ADD COLUMN IF NOT EXISTS expected_vehicle_count INTEGER,
    ADD COLUMN IF NOT EXISTS dispatch_pattern VARCHAR(80),
    ADD COLUMN IF NOT EXISTS dispatch_frequency_notes VARCHAR(250),
    ADD COLUMN IF NOT EXISTS return_load_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS return_turnaround_time VARCHAR(120),
    ADD COLUMN IF NOT EXISTS billing_milestone VARCHAR(60),
    ADD COLUMN IF NOT EXISTS pod_requirement VARCHAR(60),
    ADD COLUMN IF NOT EXISTS loading_points JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS unloading_points JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(120),
    ADD COLUMN IF NOT EXISTS modified_by VARCHAR(120),
    ADD COLUMN IF NOT EXISTS modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Backfill only missing snapshots; never replace values already recorded.
UPDATE public.enquiries
SET enquiry_number = COALESCE(
        NULLIF(enquiry_number, ''),
        'ENQ-' || TO_CHAR(COALESCE(enquiry_datetime, created_at, NOW()), 'YYYY') || '-' || LPAD(enquiry_id::text, 4, '0')
    ),
    enquiry_status = COALESCE(NULLIF(enquiry_status, ''), INITCAP(COALESCE(NULLIF(status, ''), 'OPEN'))),
    customer_code = COALESCE(NULLIF(customer_code, ''), (
        SELECT c.customer_code FROM public.customers c
        WHERE c.company_id = enquiries.company_id AND c.customer_id = enquiries.customer_id
    )),
    commodity_name = COALESCE(NULLIF(commodity_name, ''), NULLIF(material_nature, '')),
    total_quantity_tons = COALESCE(total_quantity_tons, weight_ton),
    enquiry_source = COALESCE(NULLIF(enquiry_source, ''), NULLIF(lead_source, '')),
    enquiry_date = COALESCE(enquiry_date, COALESCE(enquiry_datetime, created_at, NOW())::date),
    modified_at = COALESCE(modified_at, created_at, NOW());

ALTER TABLE public.enquiries
    ALTER COLUMN enquiry_date SET DEFAULT CURRENT_DATE,
    ALTER COLUMN enquiry_date SET NOT NULL,
    ALTER COLUMN enquiry_status SET DEFAULT 'Open',
    ALTER COLUMN enquiry_status SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_enquiries_company_enquiry_number
    ON public.enquiries (company_id, enquiry_number)
    WHERE enquiry_number IS NOT NULL AND enquiry_number <> '';

CREATE INDEX IF NOT EXISTS ix_enquiries_company_customer_status
    ON public.enquiries (company_id, customer_id, enquiry_status, enquiry_id DESC);

-- Use the active CST-01 table as the one Customer Master source.
-- The previous FK pointed at the unused legacy customer_master table.
ALTER TABLE public.enquiries
    DROP CONSTRAINT IF EXISTS enquiries_customer_id_fkey;
ALTER TABLE public.enquiries
    ADD CONSTRAINT enquiries_customer_id_fkey
    FOREIGN KEY (customer_id) REFERENCES public.customers(customer_id) ON DELETE RESTRICT;

-- Preserve follow-up history and enforce the intended CRM relationships.
ALTER TABLE public.customer_followups
    DROP CONSTRAINT IF EXISTS customer_followups_customer_id_fkey,
    DROP CONSTRAINT IF EXISTS customer_followups_enquiry_id_fkey;
ALTER TABLE public.customer_followups
    ADD CONSTRAINT customer_followups_customer_id_fkey
        FOREIGN KEY (customer_id) REFERENCES public.customers(customer_id) ON DELETE RESTRICT,
    ADD CONSTRAINT customer_followups_enquiry_id_fkey
        FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT;

ALTER TABLE public.enquiry_followups
    DROP CONSTRAINT IF EXISTS enquiry_followups_enquiry_id_fkey;
ALTER TABLE public.enquiry_followups
    ADD CONSTRAINT enquiry_followups_enquiry_id_fkey
    FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT;

-- Keep the legacy status column and ENQ-01 status snapshot aligned.
CREATE OR REPLACE FUNCTION public.sync_enquiry_status_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.enquiry_status IS NULL OR NEW.enquiry_status = '' THEN
            NEW.enquiry_status := INITCAP(COALESCE(NULLIF(NEW.status, ''), 'OPEN'));
        END IF;
        NEW.status := UPPER(NEW.enquiry_status);
    ELSE
        IF NEW.enquiry_status IS DISTINCT FROM OLD.enquiry_status THEN
            NEW.status := UPPER(NEW.enquiry_status);
        ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
            NEW.enquiry_status := INITCAP(NEW.status);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_enquiry_status_columns ON public.enquiries;
CREATE TRIGGER trg_sync_enquiry_status_columns
BEFORE INSERT OR UPDATE OF enquiry_status, status ON public.enquiries
FOR EACH ROW EXECUTE FUNCTION public.sync_enquiry_status_columns();
