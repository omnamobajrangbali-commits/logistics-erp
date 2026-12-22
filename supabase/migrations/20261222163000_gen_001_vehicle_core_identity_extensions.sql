-- GEN-001 Vehicle Core Identity Register extensions.
-- The earlier GEN-001 sample records were archived in mst_vehicles_legacy_gen001
-- and mst_vehicle_manufacturers_legacy_gen001 before the active tables were cleared.
-- This migration does not delete or rewrite legacy archive rows.

ALTER TABLE public.mst_vehicles
    ADD COLUMN IF NOT EXISTS original_fuel_type_id UUID,
    ADD COLUMN IF NOT EXISTS original_engine_type_id UUID,
    ADD COLUMN IF NOT EXISTS engine_capacity_cc INTEGER,
    ADD COLUMN IF NOT EXISTS engine_power_value NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS engine_power_unit VARCHAR(12),
    ADD COLUMN IF NOT EXISTS original_axle_configuration_id UUID,
    ADD COLUMN IF NOT EXISTS original_axle_count SMALLINT,
    ADD COLUMN IF NOT EXISTS original_wheel_count SMALLINT,
    ADD COLUMN IF NOT EXISTS original_transmission_type_id UUID,
    ADD COLUMN IF NOT EXISTS original_gvw_kg NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS original_payload_kg NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS original_vehicle_class_id UUID,
    ADD COLUMN IF NOT EXISTS original_vehicle_category_id UUID,
    ADD COLUMN IF NOT EXISTS manufacturing_plant VARCHAR(160),
    ADD COLUMN IF NOT EXISTS registration_date DATE,
    ADD COLUMN IF NOT EXISTS registering_authority VARCHAR(160),
    ADD COLUMN IF NOT EXISTS registration_state VARCHAR(100),
    ADD COLUMN IF NOT EXISTS rc_reference VARCHAR(120),
    ADD COLUMN IF NOT EXISTS homologation_reference VARCHAR(120),
    ADD COLUMN IF NOT EXISTS verification_status VARCHAR(20) NOT NULL DEFAULT 'Pending',
    ADD COLUMN IF NOT EXISTS verified_by BIGINT REFERENCES public.user_master(user_id),
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.mst_vehicle_reference_options (
    option_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    option_type VARCHAR(40) NOT NULL,
    option_code VARCHAR(24) NOT NULL,
    option_name VARCHAR(120) NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by BIGINT NOT NULL REFERENCES public.user_master(user_id),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by BIGINT REFERENCES public.user_master(user_id),
    UNIQUE(company_id, option_type, option_code)
);

CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicle_reference_options_name_ci_uq
    ON public.mst_vehicle_reference_options(company_id, option_type, LOWER(BTRIM(option_name)));
CREATE INDEX IF NOT EXISTS mst_vehicle_reference_options_lookup_idx
    ON public.mst_vehicle_reference_options(company_id, option_type, status, option_name);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='mst_vehicles_original_fuel_type_fk') THEN
        ALTER TABLE public.mst_vehicles ADD CONSTRAINT mst_vehicles_original_fuel_type_fk FOREIGN KEY(original_fuel_type_id) REFERENCES public.mst_vehicle_reference_options(option_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='mst_vehicles_original_engine_type_fk') THEN
        ALTER TABLE public.mst_vehicles ADD CONSTRAINT mst_vehicles_original_engine_type_fk FOREIGN KEY(original_engine_type_id) REFERENCES public.mst_vehicle_reference_options(option_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='mst_vehicles_original_axle_configuration_fk') THEN
        ALTER TABLE public.mst_vehicles ADD CONSTRAINT mst_vehicles_original_axle_configuration_fk FOREIGN KEY(original_axle_configuration_id) REFERENCES public.mst_vehicle_reference_options(option_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='mst_vehicles_original_transmission_type_fk') THEN
        ALTER TABLE public.mst_vehicles ADD CONSTRAINT mst_vehicles_original_transmission_type_fk FOREIGN KEY(original_transmission_type_id) REFERENCES public.mst_vehicle_reference_options(option_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='mst_vehicles_original_vehicle_class_fk') THEN
        ALTER TABLE public.mst_vehicles ADD CONSTRAINT mst_vehicles_original_vehicle_class_fk FOREIGN KEY(original_vehicle_class_id) REFERENCES public.mst_vehicle_reference_options(option_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='mst_vehicles_original_vehicle_category_fk') THEN
        ALTER TABLE public.mst_vehicles ADD CONSTRAINT mst_vehicles_original_vehicle_category_fk FOREIGN KEY(original_vehicle_category_id) REFERENCES public.mst_vehicle_reference_options(option_id);
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.mst_vehicle_identity_audit (
    audit_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
    field_name VARCHAR(80) NOT NULL,
    old_value TEXT,
    new_value TEXT,
    change_reason TEXT NOT NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    changed_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS mst_vehicle_identity_audit_vehicle_idx
    ON public.mst_vehicle_identity_audit(company_id, vehicle_id, changed_at DESC);

ALTER TABLE public.mst_vehicle_reference_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mst_vehicle_identity_audit ENABLE ROW LEVEL SECURITY;

UPDATE public.mst_form_register
SET form_name='Vehicle Core Identity Register',
    description='Permanent factory identity, original technical DNA, legal identity references and controlled audit history.',
    database_table_reference='public.mst_vehicles; public.mst_vehicle_manufacturers; public.mst_vehicle_reference_options; public.mst_vehicle_identity_audit',
    status='Active'
WHERE form_code='GEN-001';
