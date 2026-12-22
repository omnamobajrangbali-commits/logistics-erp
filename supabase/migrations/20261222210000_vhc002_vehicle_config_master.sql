-- VHC-002: Vehicle Registration, Acquisition & Body Configuration Master
-- Additive only: connects strictly to GEN-001 public.mst_vehicles(vehicle_id).
-- Preserves all historical registration, acquisition, body, document, inspection and approval records.
-- No accounting, purchase amounts, GST calculations, payments, depreciation or maintenance fields.

CREATE SEQUENCE IF NOT EXISTS public.mst_vhc002_body_code_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS public.mst_vhc002_insp_code_seq START WITH 1 INCREMENT BY 1 NO CYCLE;

-- Safely expand copy_type check on mst_vehicle_documents to allow ATTESTED_COPY and add rejection_reason
ALTER TABLE public.mst_vehicle_documents
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.mst_vehicle_documents'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%copy_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.mst_vehicle_documents DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.mst_vehicle_documents
    ADD CONSTRAINT mst_vehicle_documents_copy_type_chk
    CHECK (copy_type IN ('ORIGINAL','DUPLICATE','CERTIFIED_COPY','ATTESTED_COPY','SCANNED_COPY'));
END $$;

-- Independent VHC-002 body configuration records (versioned; never overwrite history)
CREATE TABLE IF NOT EXISTS public.mst_vhc002_body_configs (
  body_config_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  body_config_code VARCHAR(24) NOT NULL UNIQUE
    DEFAULT ('BDY-' || LPAD(nextval('public.mst_vhc002_body_code_seq')::text, 4, '0')),
  company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
  revision_no INTEGER NOT NULL DEFAULT 1,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(12) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),

  -- Section 03: Body Identity & Construction
  body_type_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  body_manufacturer_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  body_model VARCHAR(120),
  body_serial_number VARCHAR(120),
  body_manufacturing_year INTEGER CHECK (body_manufacturing_year IS NULL OR body_manufacturing_year BETWEEN 1900 AND 2100),
  body_installation_date DATE,
  body_construction_type_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  body_material_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  body_certificate_number VARCHAR(120),
  certificate_issue_date DATE,
  certificate_issuing_authority VARCHAR(180),
  form_22a_reference VARCHAR(160),
  type_approval_reference VARCHAR(160),

  -- Section 04: Dimensions & Server-Calculated Capacity
  dimension_unit VARCHAR(12) NOT NULL DEFAULT 'Feet' CHECK (dimension_unit IN ('Feet','Inch','Metre')),
  capacity_mode VARCHAR(16) NOT NULL DEFAULT 'RECTANGULAR' CHECK (capacity_mode IN ('RECTANGULAR','COMPARTMENT')),
  internal_length NUMERIC(12,3) CHECK (internal_length IS NULL OR internal_length >= 0),
  internal_width NUMERIC(12,3) CHECK (internal_width IS NULL OR internal_width >= 0),
  internal_height NUMERIC(12,3) CHECK (internal_height IS NULL OR internal_height >= 0),
  external_length NUMERIC(12,3) CHECK (external_length IS NULL OR external_length >= 0),
  external_width NUMERIC(12,3) CHECK (external_width IS NULL OR external_width >= 0),
  external_height NUMERIC(12,3) CHECK (external_height IS NULL OR external_height >= 0),
  internal_capacity_cft NUMERIC(14,3) NOT NULL DEFAULT 0,
  internal_capacity_cbm NUMERIC(14,3) NOT NULL DEFAULT 0,

  -- Section 05: Configuration & Functionality
  loading_arrangement_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  unloading_arrangement_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  door_configuration_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  compartment_count INTEGER CHECK (compartment_count IS NULL OR compartment_count >= 1),
  hydraulic_system VARCHAR(20) NOT NULL DEFAULT 'Not Applicable' CHECK (hydraulic_system IN ('Yes','No','Not Applicable')),
  refrigeration_system VARCHAR(20) NOT NULL DEFAULT 'Not Applicable' CHECK (refrigeration_system IN ('Yes','No','Not Applicable')),
  temperature_control VARCHAR(20) NOT NULL DEFAULT 'Not Applicable' CHECK (temperature_control IN ('Applicable','Not Applicable')),
  special_body_equipment TEXT,
  body_configuration_remarks TEXT,

  -- Section 06: Hazardous Goods Compatibility (Never auto-approved)
  hazmat_compatibility VARCHAR(25) NOT NULL DEFAULT 'No' CHECK (hazmat_compatibility IN ('No','Yes','Subject to Approval')),
  un_number VARCHAR(24),
  un_proper_shipping_name VARCHAR(200),
  hazard_class_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  subsidiary_risk VARCHAR(120),
  packing_group VARCHAR(24),
  permitted_hazmat_id UUID REFERENCES public.mst_vehicle_reference_options(option_id),
  tank_material_lining VARCHAR(160),
  tank_design_reference VARCHAR(160),
  hazmat_approval_number VARCHAR(120),
  hazmat_issuing_authority VARCHAR(160),
  hazmat_certificate_validity DATE,
  hazmat_verification_status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (hazmat_verification_status IN ('Pending','Verified','Rejected')),
  hazmat_remarks TEXT,

  change_reason TEXT,
  superseded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
  modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  modified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS mst_vhc002_body_current_uq
  ON public.mst_vhc002_body_configs (company_id, vehicle_id) WHERE is_current;
CREATE INDEX IF NOT EXISTS mst_vhc002_body_vehicle_idx
  ON public.mst_vhc002_body_configs (company_id, vehicle_id, revision_no DESC);

-- Separate compartment-wise capacity rows for irregular bodies, tankers & multi-compartment bodies
CREATE TABLE IF NOT EXISTS public.mst_vhc002_body_compartments (
  compartment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  body_config_id UUID NOT NULL REFERENCES public.mst_vhc002_body_configs(body_config_id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
  compartment_no INTEGER NOT NULL,
  compartment_label VARCHAR(80),
  shape_type VARCHAR(24) NOT NULL DEFAULT 'Rectangular' CHECK (shape_type IN ('Rectangular','Cylindrical','Elliptical','Tank','Irregular')),
  dimension_unit VARCHAR(12) NOT NULL DEFAULT 'Feet' CHECK (dimension_unit IN ('Feet','Inch','Metre')),
  length_val NUMERIC(12,3) CHECK (length_val IS NULL OR length_val >= 0),
  width_val NUMERIC(12,3) CHECK (width_val IS NULL OR width_val >= 0),
  height_val NUMERIC(12,3) CHECK (height_val IS NULL OR height_val >= 0),
  diameter_val NUMERIC(12,3) CHECK (diameter_val IS NULL OR diameter_val >= 0),
  declared_litres NUMERIC(14,2) CHECK (declared_litres IS NULL OR declared_litres >= 0),
  capacity_cft NUMERIC(14,3) NOT NULL DEFAULT 0,
  capacity_cbm NUMERIC(14,3) NOT NULL DEFAULT 0,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mst_vhc002_comp_body_idx
  ON public.mst_vhc002_body_compartments (company_id, body_config_id, compartment_no);

-- Section 07: Independent Physical Body Inspections (certificate vs measured dimensions)
CREATE TABLE IF NOT EXISTS public.mst_vhc002_inspections (
  inspection_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_code VARCHAR(24) NOT NULL UNIQUE
    DEFAULT ('INS-' || LPAD(nextval('public.mst_vhc002_insp_code_seq')::text, 4, '0')),
  company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
  body_config_id UUID REFERENCES public.mst_vhc002_body_configs(body_config_id) ON DELETE SET NULL,
  inspection_date DATE NOT NULL,
  inspection_location VARCHAR(180),
  inspector_name VARCHAR(160),
  inspector_employee_id VARCHAR(60),

  body_type_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
  body_manufacturer_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
  body_serial_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
  internal_dim_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
  external_dim_verification VARCHAR(20) NOT NULL DEFAULT 'Pending',
  body_mounting_compatibility VARCHAR(20) NOT NULL DEFAULT 'Pending',
  structural_condition VARCHAR(20) NOT NULL DEFAULT 'Pending',
  loading_mechanism_condition VARCHAR(20) NOT NULL DEFAULT 'Pending',
  unloading_mechanism_condition VARCHAR(20) NOT NULL DEFAULT 'Pending',
  door_locking_condition VARCHAR(20) NOT NULL DEFAULT 'Pending',
  hydraulic_inspection VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
  refrigeration_inspection VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
  compartment_inspection VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',
  hazmat_construction_verification VARCHAR(20) NOT NULL DEFAULT 'Not Applicable',

  -- Physically measured dimensions (stored separately from certificate-declared dimensions)
  measured_unit VARCHAR(12) NOT NULL DEFAULT 'Feet' CHECK (measured_unit IN ('Feet','Inch','Metre')),
  measured_internal_length NUMERIC(12,3),
  measured_internal_width NUMERIC(12,3),
  measured_internal_height NUMERIC(12,3),
  measured_external_length NUMERIC(12,3),
  measured_external_width NUMERIC(12,3),
  measured_external_height NUMERIC(12,3),
  measured_capacity_cft NUMERIC(14,3) NOT NULL DEFAULT 0,
  measured_capacity_cbm NUMERIC(14,3) NOT NULL DEFAULT 0,

  inspection_result VARCHAR(16) NOT NULL DEFAULT 'Pending' CHECK (inspection_result IN ('Pending','Pass','Fail')),
  inspection_remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS mst_vhc002_insp_vehicle_idx
  ON public.mst_vhc002_inspections (company_id, vehicle_id, inspection_date DESC, created_at DESC);

-- Section 08 & 09: Governance & Final Approval snapshot per vehicle_id
CREATE TABLE IF NOT EXISTS public.mst_vhc002_governance (
  governance_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
  vehicle_id UUID NOT NULL REFERENCES public.mst_vehicles(vehicle_id) ON DELETE RESTRICT,
  overall_verification_status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (overall_verification_status IN ('Pending','Verified','Rejected')),
  physical_inspection_status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (physical_inspection_status IN ('Pending','Pass','Fail')),
  document_verification_status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (document_verification_status IN ('Pending','Verified','Rejected')),
  approval_status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (approval_status IN ('Pending','Approved','Rejected')),
  approved_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  approval_remarks TEXT,
  record_status VARCHAR(12) NOT NULL DEFAULT 'Active' CHECK (record_status IN ('Active','Inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by BIGINT NOT NULL REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
  modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  modified_by BIGINT REFERENCES public.user_master(user_id) ON DELETE RESTRICT,
  UNIQUE (company_id, vehicle_id)
);

ALTER TABLE public.mst_vhc002_body_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mst_vhc002_body_compartments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mst_vhc002_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mst_vhc002_governance ENABLE ROW LEVEL SECURITY;

INSERT INTO public.mst_form_register
  (form_code, form_name, module_code, module_name, description, route_component_reference, database_table_reference, status)
VALUES
  ('VHC-002', 'Vehicle Registration, Acquisition & Body Configuration Master', 'MST', 'Master Data',
   'Independent registration history, documentary acquisition, versioned body configuration, auto-calculated CFT/CBM capacity, hazmat compliance, physical inspection, document register and approval governance linked to GEN-001 vehicle_id.',
   'T-CODE: VHC-002; window.erpForms.openVehicleConfig; vhc002-master.js',
   'public.mst_vhc002_body_configs; public.mst_vhc002_body_compartments; public.mst_vhc002_inspections; public.mst_vhc002_governance; public.mst_vehicle_registrations; public.mst_vehicle_acquisitions; public.mst_vehicle_documents',
   'Active')
ON CONFLICT (form_code) DO UPDATE SET
  form_name = EXCLUDED.form_name,
  module_code = EXCLUDED.module_code,
  module_name = EXCLUDED.module_name,
  description = EXCLUDED.description,
  route_component_reference = EXCLUDED.route_component_reference,
  database_table_reference = EXCLUDED.database_table_reference,
  status = 'Active';
