-- GEN-001 Vehicle Identity Master foundation
-- Company scope is included because RAJA ERP is multi-company. Existing vehicle
-- type/body type masters and their Enquiry foreign keys are intentionally untouched.

CREATE SEQUENCE IF NOT EXISTS public.mst_vehicle_code_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS public.mst_vehicle_manufacturer_code_seq START WITH 1 INCREMENT BY 1 NO CYCLE;

CREATE TABLE IF NOT EXISTS public.mst_vehicle_manufacturers (
    manufacturer_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    manufacturer_code VARCHAR(20) NOT NULL UNIQUE
        DEFAULT ('MFR' || LPAD(nextval('public.mst_vehicle_manufacturer_code_seq')::text, 3, '0')),
    manufacturer_name VARCHAR(120) NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
    CONSTRAINT mst_vehicle_manufacturers_company_id_id_uq UNIQUE (company_id, manufacturer_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicle_manufacturers_name_ci_uq
    ON public.mst_vehicle_manufacturers (company_id, LOWER(BTRIM(manufacturer_name)));

CREATE TABLE IF NOT EXISTS public.mst_vehicles (
    vehicle_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    vehicle_code VARCHAR(20) NOT NULL UNIQUE
        DEFAULT ('VHC' || LPAD(nextval('public.mst_vehicle_code_seq')::text, 4, '0')),
    registration_no VARCHAR(40) NOT NULL,
    chassis_no VARCHAR(80) NOT NULL,
    engine_no VARCHAR(80) NOT NULL,
    manufacturer_id UUID NOT NULL,
    model_name VARCHAR(120) NOT NULL,
    variant VARCHAR(120),
    manufacturing_year INTEGER NOT NULL
        CHECK (manufacturing_year BETWEEN 1900 AND EXTRACT(YEAR FROM NOW())::INTEGER + 1),
    vehicle_colour VARCHAR(60),
    status VARCHAR(10) NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
    CONSTRAINT mst_vehicles_company_manufacturer_fk
        FOREIGN KEY (company_id, manufacturer_id)
        REFERENCES public.mst_vehicle_manufacturers(company_id, manufacturer_id)
        ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicles_registration_ci_uq
    ON public.mst_vehicles (company_id, UPPER(BTRIM(registration_no)));
CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicles_chassis_ci_uq
    ON public.mst_vehicles (company_id, UPPER(BTRIM(chassis_no)));
CREATE UNIQUE INDEX IF NOT EXISTS mst_vehicles_engine_ci_uq
    ON public.mst_vehicles (company_id, UPPER(BTRIM(engine_no)));
CREATE INDEX IF NOT EXISTS mst_vehicles_company_status_idx
    ON public.mst_vehicles (company_id, status, vehicle_code);
CREATE INDEX IF NOT EXISTS mst_vehicles_company_manufacturer_idx
    ON public.mst_vehicles (company_id, manufacturer_id);

CREATE TABLE IF NOT EXISTS public.mst_form_register (
    form_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    form_code VARCHAR(20) NOT NULL UNIQUE,
    form_name VARCHAR(160) NOT NULL,
    module_code VARCHAR(20) NOT NULL,
    module_name VARCHAR(100) NOT NULL,
    description TEXT,
    route_component_reference VARCHAR(240) NOT NULL,
    database_table_reference VARCHAR(240) NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.mst_form_register
    (form_code, form_name, module_code, module_name, description,
     route_component_reference, database_table_reference, status)
VALUES
    ('GEN-001', 'Vehicle Identity Master', 'MST', 'Master Data',
     'Permanent vehicle identity and manufacturer reference register.',
     'T-CODE: GEN-001; window.erpForms.openVehicleMaster; vehicle-master.js',
     'public.mst_vehicles; public.mst_vehicle_manufacturers',
     'Active')
ON CONFLICT (form_code) DO UPDATE SET
    form_name = EXCLUDED.form_name,
    module_code = EXCLUDED.module_code,
    module_name = EXCLUDED.module_name,
    description = EXCLUDED.description,
    route_component_reference = EXCLUDED.route_component_reference,
    database_table_reference = EXCLUDED.database_table_reference,
    status = 'Active';

ALTER TABLE public.mst_vehicle_manufacturers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mst_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mst_form_register ENABLE ROW LEVEL SECURITY;
