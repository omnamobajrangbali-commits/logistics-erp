-- ============================================================================
-- RAJA LOGISTICS ERP — ENQUIRY FORM (ENQ-01) NORMALIZED DATABASE ARCHITECTURE
-- Idempotent, Non-Destructive PostgreSQL / Supabase Migration
--
-- Principles:
--   1. Preserves 100% of existing public.enquiries columns and saved records.
--   2. Reuses existing ERP Masters (customers, leads, lead_sources,
--      lead_channels, employees, branch_master, company_master).
--   3. Creates 12 dedicated reusable Master tables with full audit metadata
--      (PK, master_code, master_name, description, status, created_by/at,
--      modified_by/at) and unique constraints preventing duplicates.
--   4. Stores Yes/No flags as native BOOLEAN columns (no dummy Masters).
--   5. Stores multi-record sections in 6 normalized child tables + 1 audit table
--      linked via FK to public.enquiries(enquiry_id) ON DELETE RESTRICT.
--   6. Preserves historical enquiries when a Master becomes Inactive.
-- ============================================================================

-- Helper trigger function to maintain modified_at timestamp
CREATE OR REPLACE FUNCTION public.enq_touch_modified_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.modified_at := NOW();
    RETURN NEW;
END;
$$;

-- ============================================================================
-- PART 1: DEDICATED REUSABLE MASTER TABLES (12 MASTERS)
-- ============================================================================

-- 1. Nature of Goods Master
CREATE TABLE IF NOT EXISTS public.mst_nature_of_goods (
    nature_of_goods_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_nature_of_goods_code ON public.mst_nature_of_goods (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_nature_of_goods_name ON public.mst_nature_of_goods (COALESCE(company_id, 0), LOWER(master_name));

-- 2. Goods Category Master
CREATE TABLE IF NOT EXISTS public.mst_goods_categories (
    goods_category_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_goods_categories_code ON public.mst_goods_categories (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_goods_categories_name ON public.mst_goods_categories (COALESCE(company_id, 0), LOWER(master_name));

-- 3. Physical Form Master (drives conditional cargo classification logic)
CREATE TABLE IF NOT EXISTS public.mst_physical_forms (
    physical_form_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_physical_forms_code ON public.mst_physical_forms (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_physical_forms_name ON public.mst_physical_forms (COALESCE(company_id, 0), LOWER(master_name));

-- 4. Packaging Type Master
CREATE TABLE IF NOT EXISTS public.mst_packaging_types (
    packaging_type_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    description TEXT,
    applicable_form_code VARCHAR(40),
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_packaging_types_code ON public.mst_packaging_types (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_packaging_types_name ON public.mst_packaging_types (COALESCE(company_id, 0), LOWER(master_name));

-- 5. Quantity Unit Master
CREATE TABLE IF NOT EXISTS public.mst_quantity_units (
    quantity_unit_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    unit_symbol VARCHAR(20) NOT NULL,
    unit_dimension VARCHAR(30) NOT NULL DEFAULT 'WEIGHT' CHECK (unit_dimension IN ('WEIGHT', 'VOLUME', 'COUNT', 'LENGTH', 'OTHER')),
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_quantity_units_code ON public.mst_quantity_units (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_quantity_units_name ON public.mst_quantity_units (COALESCE(company_id, 0), LOWER(master_name));

-- 6. Vehicle Type Master
CREATE TABLE IF NOT EXISTS public.mst_vehicle_types (
    vehicle_type_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    capacity_tons NUMERIC(10,2),
    length_ft NUMERIC(8,2),
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_vehicle_types_code ON public.mst_vehicle_types (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_vehicle_types_name ON public.mst_vehicle_types (COALESCE(company_id, 0), LOWER(master_name));

-- 7. Vehicle Body Type Master
CREATE TABLE IF NOT EXISTS public.mst_vehicle_body_types (
    vehicle_body_type_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_vehicle_body_types_code ON public.mst_vehicle_body_types (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_vehicle_body_types_name ON public.mst_vehicle_body_types (COALESCE(company_id, 0), LOWER(master_name));

-- 8. Equipment Type Master (Loading / Unloading Handling Equipment)
CREATE TABLE IF NOT EXISTS public.mst_equipment_types (
    equipment_type_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_equipment_types_code ON public.mst_equipment_types (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_equipment_types_name ON public.mst_equipment_types (COALESCE(company_id, 0), LOWER(master_name));

-- 9. Enquiry Document Type Master (separate from CST-01 KYC customer_doc_types)
CREATE TABLE IF NOT EXISTS public.mst_document_types (
    document_type_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    doc_category VARCHAR(40) NOT NULL DEFAULT 'OPERATIONAL' CHECK (doc_category IN ('COMMERCIAL', 'REGULATORY', 'HAZMAT', 'OPERATIONAL', 'OTHER')),
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_document_types_code ON public.mst_document_types (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_document_types_name ON public.mst_document_types (COALESCE(company_id, 0), LOWER(master_name));

-- 10. Payment Terms Master
CREATE TABLE IF NOT EXISTS public.mst_payment_terms (
    payment_term_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    credit_days_default INTEGER NOT NULL DEFAULT 0 CHECK (credit_days_default >= 0),
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_payment_terms_code ON public.mst_payment_terms (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_payment_terms_name ON public.mst_payment_terms (COALESCE(company_id, 0), LOWER(master_name));

-- 11. Rate Basis Master
CREATE TABLE IF NOT EXISTS public.mst_rate_basis (
    rate_basis_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_rate_basis_code ON public.mst_rate_basis (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_rate_basis_name ON public.mst_rate_basis (COALESCE(company_id, 0), LOWER(master_name));

-- 12. Cargo Hazard Classification Master (UN Classes 1-9)
CREATE TABLE IF NOT EXISTS public.mst_hazard_classifications (
    hazard_class_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    un_class_code VARCHAR(20),
    placard_label VARCHAR(80),
    risk_level VARCHAR(20) NOT NULL DEFAULT 'HIGH' CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_hazard_classifications_code ON public.mst_hazard_classifications (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_hazard_classifications_name ON public.mst_hazard_classifications (COALESCE(company_id, 0), LOWER(master_name));

-- ============================================================================
-- PART 2: IDEMPOTENT SYSTEM DEFAULTS SEEDING FOR ALL 12 MASTERS
-- ============================================================================

INSERT INTO public.mst_nature_of_goods (company_id, master_code, master_name, description) VALUES
    (NULL, 'NOG-GEN', 'General Cargo', 'Standard non-specialized dry freight'),
    (NULL, 'NOG-BLK', 'Bulk Cargo', 'Unpackaged loose or bulk commodities'),
    (NULL, 'NOG-LIQ', 'Liquid Cargo', 'Packaged or bulk liquid commodities'),
    (NULL, 'NOG-FRG', 'Fragile Goods', 'Breakable or impact-sensitive goods'),
    (NULL, 'NOG-PER', 'Perishable Goods', 'Short shelf-life or agro-perishable goods'),
    (NULL, 'NOG-TMP', 'Temperature-Controlled Goods', 'Reefer / insulated cold-chain cargo'),
    (NULL, 'NOG-HAZ', 'Hazardous Goods', 'Dangerous or regulated hazmat cargo'),
    (NULL, 'NOG-ODC', 'Over-Dimensional Cargo (ODC)', 'Heavy or oversized project cargo'),
    (NULL, 'NOG-HVL', 'High-Value Goods', 'High-value insured cargo requiring escort/GPS'),
    (NULL, 'NOG-BOX', 'Boxed / Carton Goods', 'Standard boxed commercial goods'),
    (NULL, 'NOG-PLT', 'Palletized Goods', 'Unitized cargo on pallets'),
    (NULL, 'NOG-BAG', 'Bagged Goods', 'Cargo packed in PP/jute/kraft bags')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_goods_categories (company_id, master_code, master_name, description) VALUES
    (NULL, 'CAT-RAW', 'Industrial Raw Material', 'Manufacturing inputs and raw feedstocks'),
    (NULL, 'CAT-FIN', 'Finished Goods', 'Ready-for-sale manufactured goods'),
    (NULL, 'CAT-FMCG', 'FMCG & Consumer Goods', 'Fast-moving consumer products'),
    (NULL, 'CAT-STL', 'Iron & Steel Products', 'Coils, TMT bars, sheets, pipes, structural steel'),
    (NULL, 'CAT-CEM', 'Cement & Building Materials', 'Cement, tiles, bricks, aggregates, sanitaryware'),
    (NULL, 'CAT-CHM', 'Chemicals & Solvents', 'Industrial and specialty chemicals'),
    (NULL, 'CAT-PET', 'Petroleum & Lubricants', 'Fuel, diesel, bitumen, lube oils'),
    (NULL, 'CAT-PHR', 'Pharmaceuticals & Healthcare', 'Medicines, medical devices, lab supplies'),
    (NULL, 'CAT-AGR', 'Agriculture & Agro Products', 'Grains, pulses, fertilizers, seeds'),
    (NULL, 'CAT-ELC', 'Electronics & Electricals', 'Panels, appliances, cables, components'),
    (NULL, 'CAT-AUT', 'Automobile & Auto Parts', 'OEM components, tyres, spares'),
    (NULL, 'CAT-GAS', 'Industrial Gases', 'Compressed, liquefied, or cryogenic gases'),
    (NULL, 'CAT-TXT', 'Textiles & Garments', 'Yarn, fabric, apparel bales')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_physical_forms (company_id, master_code, master_name, description) VALUES
    (NULL, 'SOLID', 'Solid Goods', 'Dry, discrete, bagged, boxed, palletized or bulk solid cargo'),
    (NULL, 'PACKAGED_LIQUID', 'Packaged Liquid Cargo', 'Liquids packed in drums, jerrycans, barrels, bottles or IBC tanks'),
    (NULL, 'BULK_LIQUID', 'Bulk Liquid Cargo', 'Unpackaged liquid transported in tank trucks / ISO tanks'),
    (NULL, 'GASEOUS', 'Gaseous Cargo', 'Compressed, liquefied, cryogenic or dissolved gases'),
    (NULL, 'SEMI_SOLID', 'Semi-Solid Cargo', 'Pastes, grease, resin, bitumen, slurry, gels or viscous cargo')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_packaging_types (company_id, master_code, master_name, applicable_form_code, description) VALUES
    (NULL, 'PKG-LOOSE', 'Loose / Unpackaged', 'SOLID', 'No outer packaging'),
    (NULL, 'PKG-BAG', 'PP / Jute / Kraft Bags', 'SOLID', 'Standard 25kg/50kg sacks or jumbo FIBC bags'),
    (NULL, 'PKG-BOX', 'Carton / Corrugated Boxes', 'SOLID', 'Standard cardboard/corrugated cartons'),
    (NULL, 'PKG-CRT', 'Wooden Crates / Cases', 'SOLID', 'Heavy-duty crated industrial goods'),
    (NULL, 'PKG-PLT', 'Palletized', 'SOLID', 'Wooden/plastic pallets with stretch wrap'),
    (NULL, 'PKG-COIL', 'Rolls / Coils / Bundles', 'SOLID', 'Strapped steel coils, paper reels or bundles'),
    (NULL, 'PKG-SDRM', 'Steel Drums (200L/210L)', 'PACKAGED_LIQUID', 'MS/SS drums for liquids or pastes'),
    (NULL, 'PKG-PDRM', 'Plastic Drums / Carboys', 'PACKAGED_LIQUID', 'HDPE drums, jerrycans and carboys'),
    (NULL, 'PKG-IBC', 'IBC Tank (1000L)', 'PACKAGED_LIQUID', 'Intermediate Bulk Container tote tanks'),
    (NULL, 'PKG-TNK', 'Bulk Tanker', 'BULK_LIQUID', 'Road tanker (SS316 / MS / lined)'),
    (NULL, 'PKG-ISO', 'ISO Tank Container', 'BULK_LIQUID', 'Intermodal ISO tank container'),
    (NULL, 'PKG-CYL', 'Pressurized Gas Cylinders', 'GASEOUS', 'High-pressure gas cylinders / cascades'),
    (NULL, 'PKG-BUL', 'Cryogenic / Gas Bullet Tank', 'GASEOUS', 'Bulk pressurized or vacuum-insulated bullet'),
    (NULL, 'PKG-BKT', 'Pails / Buckets / Tins', 'SEMI_SOLID', 'Industrial grease/paste/paint containers')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_quantity_units (company_id, master_code, master_name, unit_symbol, unit_dimension, description) VALUES
    (NULL, 'UOM-MT', 'Metric Ton', 'MT', 'WEIGHT', '1000 kilograms'),
    (NULL, 'UOM-KG', 'Kilogram', 'KG', 'WEIGHT', 'Standard SI mass unit'),
    (NULL, 'UOM-QTL', 'Quintal', 'QTL', 'WEIGHT', '100 kilograms'),
    (NULL, 'UOM-KL', 'Kilolitre', 'KL', 'VOLUME', '1000 litres'),
    (NULL, 'UOM-LTR', 'Litre', 'LTR', 'VOLUME', 'Standard liquid volume unit'),
    (NULL, 'UOM-CBM', 'Cubic Meter', 'CBM', 'VOLUME', 'Volumetric measurement in cubic meters'),
    (NULL, 'UOM-CFT', 'Cubic Feet', 'CFT', 'VOLUME', 'Volumetric measurement in cubic feet'),
    (NULL, 'UOM-NOS', 'Pieces / Numbers', 'NOS', 'COUNT', 'Discrete item count'),
    (NULL, 'UOM-CTN', 'Cartons / Boxes', 'CTN', 'COUNT', 'Box/carton count'),
    (NULL, 'UOM-BAG', 'Bags', 'BAG', 'COUNT', 'Bag/sack count'),
    (NULL, 'UOM-DRM', 'Drums / Barrels', 'DRM', 'COUNT', 'Drum/barrel count'),
    (NULL, 'UOM-CYL', 'Cylinders', 'CYL', 'COUNT', 'Gas cylinder count'),
    (NULL, 'UOM-PLT', 'Pallets', 'PLT', 'COUNT', 'Pallet count')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_vehicle_types (company_id, master_code, master_name, capacity_tons, length_ft, description) VALUES
    (NULL, 'VEH-ACE', 'Pickup / Tata Ace', 1.00, 7.00, 'Light intra-city delivery pickup'),
    (NULL, 'VEH-407', '407 / LCV', 2.50, 10.00, 'Light commercial vehicle'),
    (NULL, 'VEH-709', '709 / ICV', 4.50, 14.00, 'Intermediate commercial vehicle'),
    (NULL, 'VEH-17FT', '17 FT Truck', 5.00, 17.00, 'Standard 17-foot carrier'),
    (NULL, 'VEH-19FT', '19 FT Truck', 7.00, 19.00, 'Standard 19-foot carrier'),
    (NULL, 'VEH-20FT', '20 FT Container / Truck', 9.00, 20.00, '20-foot closed/open truck'),
    (NULL, 'VEH-22FT', '22 FT Truck', 10.00, 22.00, '22-foot carrier'),
    (NULL, 'VEH-32SXL', '32 FT SXL Container', 7.50, 32.00, 'Single-axle 32-foot container'),
    (NULL, 'VEH-32MXL', '32 FT MXL Container', 15.00, 32.00, 'Multi-axle 32-foot container'),
    (NULL, 'VEH-12W', '12-Wheeler Truck', 21.00, 22.00, 'Heavy 12-wheel rigid truck'),
    (NULL, 'VEH-14W', '14-Wheeler Truck', 25.00, 24.00, 'Heavy 14-wheel rigid truck'),
    (NULL, 'VEH-16W', '16-Wheeler Truck', 28.00, 26.00, 'Heavy 16-wheel rigid truck'),
    (NULL, 'VEH-18W', '18-Wheeler Trailer', 35.00, 40.00, '40-foot heavy trailer'),
    (NULL, 'VEH-22W', '22-Wheeler Trailer', 40.00, 40.00, 'High-capacity heavy trailer'),
    (NULL, 'VEH-TNK', 'Liquid Tanker', 24.00, NULL, 'Dedicated bulk liquid tanker'),
    (NULL, 'VEH-GTH', 'Gas Bullet Tanker', 18.00, NULL, 'Pressurized/cryogenic gas tanker'),
    (NULL, 'VEH-RFR', 'Reefer Truck', 10.00, 20.00, 'Refrigerated cold-chain truck'),
    (NULL, 'VEH-TIP', 'Tipper / Dumper', 18.00, NULL, 'Bulk tipping carrier')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_vehicle_body_types (company_id, master_code, master_name, description) VALUES
    (NULL, 'BDY-OPEN', 'Open Body', 'Standard open-top carrier'),
    (NULL, 'BDY-CLOS', 'Closed Body', 'Weather-protected rigid enclosed body'),
    (NULL, 'BDY-CONT', 'Container Body', 'Sealed metal container box'),
    (NULL, 'BDY-HIGH', 'High-Side Body', 'Elevated side rails for bulky dry cargo'),
    (NULL, 'BDY-FLAT', 'Flatbed Trailer', 'Open deck flatbed for coils/machinery/ODC'),
    (NULL, 'BDY-LOWB', 'Low-Bed / Semi-Low-Bed', 'Low-clearance trailer for tall ODC'),
    (NULL, 'BDY-TANK-MS', 'MS Tanker Body', 'Mild steel liquid tanker'),
    (NULL, 'BDY-TANK-SS', 'SS316 / Lined Tanker', 'Stainless steel / food / chemical-grade tanker'),
    (NULL, 'BDY-GAS', 'Pressurized Gas Bullet', 'UN-certified pressurized/cryogenic vessel'),
    (NULL, 'BDY-RFR', 'Refrigerated (Reefer)', 'Active temperature-controlled body'),
    (NULL, 'BDY-INS', 'Insulated Body', 'Passive thermal-insulated carrier'),
    (NULL, 'BDY-TIP', 'Tipper / Dumper Body', 'Hydraulic rear-tipping bulk body'),
    (NULL, 'BDY-CURT', 'Curtain-Sider', 'Side-loading curtain-walled body')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_equipment_types (company_id, master_code, master_name, description) VALUES
    (NULL, 'EQP-FLK', 'Forklift', 'Diesel/electric pallet forklift'),
    (NULL, 'EQP-HYD', 'Hydra Crane', 'Mobile pick-and-carry crane'),
    (NULL, 'EQP-CRN', 'Mobile / Tower Crane', 'Heavy lift crane for ODC/coils'),
    (NULL, 'EQP-PLT', 'Pallet Jack / Stacker', 'Manual or battery pallet mover'),
    (NULL, 'EQP-RMP', 'Loading Ramp / Dock Leveler', 'Truck-bed dock transition ramp'),
    (NULL, 'EQP-TLF', 'Tail Lift', 'Hydraulic vehicle tailgate lift'),
    (NULL, 'EQP-PMP', 'Chemical / Liquid Transfer Pump', 'Bulk tanker loading/unloading pump'),
    (NULL, 'EQP-CMP', 'Gas Compressor / Manifold', 'Pressurized gas unloading manifold'),
    (NULL, 'EQP-CNV', 'Conveyor Belt', 'Bag/carton loading conveyor'),
    (NULL, 'EQP-CHP', 'Chain Pulley / Hoist', 'Overhead manual/electric hoist')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_document_types (company_id, master_code, master_name, doc_category, description) VALUES
    (NULL, 'DOC-INV', 'Tax Invoice', 'COMMERCIAL', 'GST sales/dispatch invoice'),
    (NULL, 'DOC-EWB', 'E-Way Bill', 'REGULATORY', 'GST electronic way bill'),
    (NULL, 'DOC-DC', 'Delivery Challan', 'COMMERCIAL', 'Non-billing dispatch challan'),
    (NULL, 'DOC-PKL', 'Packing List', 'COMMERCIAL', 'Itemized package and weight manifest'),
    (NULL, 'DOC-PO', 'Purchase Order / Work Order', 'COMMERCIAL', 'Customer PO / contract authorization'),
    (NULL, 'DOC-LR', 'LR / Consignment Note', 'OPERATIONAL', 'Lorry receipt / transport contract'),
    (NULL, 'DOC-WB', 'Weighbridge Slip', 'OPERATIONAL', 'Gross/tare/net weight ticket'),
    (NULL, 'DOC-INS', 'Transit Insurance Policy', 'COMMERCIAL', 'Marine/transit cargo insurance cover note'),
    (NULL, 'DOC-MSDS', 'MSDS / SDS Sheet', 'HAZMAT', 'Material Safety Data Sheet for hazardous goods'),
    (NULL, 'DOC-PESO', 'PESO / Explosive License', 'HAZMAT', 'Petroleum & Explosives Safety Org permit'),
    (NULL, 'DOC-TRMC', 'TREMCARD (Emergency Card)', 'HAZMAT', 'Transport Emergency Card for hazmat driver'),
    (NULL, 'DOC-CYLC', 'Gas Cylinder / Tank Test Cert', 'HAZMAT', 'Hydrotest & pressure vessel certification'),
    (NULL, 'DOC-PRM', 'ODC / Special Route Permit', 'REGULATORY', 'State RTO / highway special movement permit'),
    (NULL, 'DOC-FIT', 'Vehicle Fitness / Hazmat Endorsement', 'REGULATORY', 'Tanker calibration and driver endorsement')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_payment_terms (company_id, master_code, master_name, credit_days_default, description) VALUES
    (NULL, 'PAY-ADV', '100% Advance', 0, 'Full freight payable before dispatch'),
    (NULL, 'PAY-PADV', 'Part Advance + Balance on POD', 0, 'Advance at loading, balance on proof of delivery'),
    (NULL, 'PAY-TOPAY', 'To Pay / On Delivery', 0, 'Collectible from consignee on delivery'),
    (NULL, 'PAY-POD', 'On POD Submission', 0, 'Payable upon verified POD handover'),
    (NULL, 'PAY-C07', '7 Days Credit', 7, 'Net 7 days from invoice/POD'),
    (NULL, 'PAY-C15', '15 Days Credit', 15, 'Net 15 days from invoice/POD'),
    (NULL, 'PAY-C30', '30 Days Credit', 30, 'Net 30 days from invoice/POD'),
    (NULL, 'PAY-C45', '45 Days Credit', 45, 'Net 45 days from invoice/POD'),
    (NULL, 'PAY-C60', '60 Days Credit', 60, 'Net 60 days from invoice/POD'),
    (NULL, 'PAY-MON', 'Monthly Consolidated Billing', 30, 'Monthly settlement cycle')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_rate_basis (company_id, master_code, master_name, description) VALUES
    (NULL, 'RB-TRIP', 'Per Trip / FTL', 'Fixed rate per full vehicle trip'),
    (NULL, 'RB-MT', 'Per Metric Ton (MT)', 'Rate multiplied by actual/charged MT'),
    (NULL, 'RB-KG', 'Per Kilogram (KG)', 'Rate multiplied by chargeable KG'),
    (NULL, 'RB-KM', 'Per Kilometer (KM)', 'Distance-based freight rate'),
    (NULL, 'RB-KL', 'Per Kilolitre (KL)', 'Bulk liquid volume freight rate'),
    (NULL, 'RB-LTR', 'Per Litre', 'Liquid litre-based freight rate'),
    (NULL, 'RB-CBM', 'Per Cubic Meter (CBM)', 'Volumetric freight basis'),
    (NULL, 'RB-CFT', 'Per Cubic Feet (CFT)', 'CFT volume freight basis'),
    (NULL, 'RB-CYL', 'Per Cylinder', 'Rate per gas cylinder moved'),
    (NULL, 'RB-MON', 'Monthly Fixed Contract', 'Dedicated vehicle monthly retainer'),
    (NULL, 'RB-LUMP', 'Lump Sum', 'Single negotiated project freight')
ON CONFLICT DO NOTHING;

INSERT INTO public.mst_hazard_classifications (company_id, master_code, master_name, un_class_code, placard_label, risk_level, description) VALUES
    (NULL, 'HZ-1', 'Class 1 · Explosives', '1', 'EXPLOSIVE', 'CRITICAL', 'Mass explosion, projection or fire hazard substances'),
    (NULL, 'HZ-2.1', 'Class 2.1 · Flammable Gas', '2.1', 'FLAMMABLE GAS', 'CRITICAL', 'LPG, propane, hydrogen, acetylene'),
    (NULL, 'HZ-2.2', 'Class 2.2 · Non-Flammable Compressed Gas', '2.2', 'NON-FLAMMABLE GAS', 'MEDIUM', 'Nitrogen, oxygen, CO2, argon'),
    (NULL, 'HZ-2.3', 'Class 2.3 · Toxic Gas', '2.3', 'TOXIC GAS', 'CRITICAL', 'Chlorine, ammonia, toxic compressed gases'),
    (NULL, 'HZ-3', 'Class 3 · Flammable Liquids', '3', 'FLAMMABLE LIQUID', 'HIGH', 'Petrol, diesel, solvents, paints, ethanol'),
    (NULL, 'HZ-4.1', 'Class 4.1 · Flammable Solids', '4.1', 'FLAMMABLE SOLID', 'HIGH', 'Self-reactive solids and desensitized explosives'),
    (NULL, 'HZ-4.2', 'Class 4.2 · Spontaneously Combustible', '4.2', 'SPONTANEOUSLY COMBUSTIBLE', 'CRITICAL', 'Pyrophoric or self-heating materials'),
    (NULL, 'HZ-4.3', 'Class 4.3 · Dangerous When Wet', '4.3', 'DANGEROUS WHEN WET', 'CRITICAL', 'Materials emitting flammable gas in contact with water'),
    (NULL, 'HZ-5.1', 'Class 5.1 · Oxidizing Substances', '5.1', 'OXIDIZER', 'HIGH', 'Nitrates, peroxides, oxygen-releasing agents'),
    (NULL, 'HZ-5.2', 'Class 5.2 · Organic Peroxides', '5.2', 'ORGANIC PEROXIDE', 'CRITICAL', 'Thermally unstable oxidizing compounds'),
    (NULL, 'HZ-6.1', 'Class 6.1 · Toxic / Poisonous Substances', '6.1', 'TOXIC', 'CRITICAL', 'Pesticides, industrial poisons, cyanides'),
    (NULL, 'HZ-6.2', 'Class 6.2 · Infectious Substances', '6.2', 'INFECTIOUS SUBSTANCE', 'HIGH', 'Bio-medical or pathogen-containing materials'),
    (NULL, 'HZ-7', 'Class 7 · Radioactive Material', '7', 'RADIOACTIVE', 'CRITICAL', 'Ionizing radiation sources requiring AERB permits'),
    (NULL, 'HZ-8', 'Class 8 · Corrosive Substances', '8', 'CORROSIVE', 'HIGH', 'Acids, alkalis, batteries, caustic soda'),
    (NULL, 'HZ-9', 'Class 9 · Miscellaneous Dangerous Goods', '9', 'MISCELLANEOUS DG', 'MEDIUM', 'Lithium batteries, dry ice, environmentally hazardous goods')
ON CONFLICT DO NOTHING;

-- ============================================================================
-- PART 3: ADDITIVE RELATIONAL COLUMNS ON public.enquiries (NO BREAKING CHANGES)
-- ============================================================================

ALTER TABLE public.enquiries
    -- Master Foreign Key columns (ON DELETE RESTRICT protects history)
    ADD COLUMN IF NOT EXISTS primary_nature_of_goods_id BIGINT REFERENCES public.mst_nature_of_goods(nature_of_goods_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS primary_goods_category_id BIGINT REFERENCES public.mst_goods_categories(goods_category_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS primary_physical_form_id BIGINT REFERENCES public.mst_physical_forms(physical_form_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS primary_packaging_type_id BIGINT REFERENCES public.mst_packaging_types(packaging_type_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS primary_quantity_unit_id BIGINT REFERENCES public.mst_quantity_units(quantity_unit_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS vehicle_type_id BIGINT REFERENCES public.mst_vehicle_types(vehicle_type_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS vehicle_body_type_id BIGINT REFERENCES public.mst_vehicle_body_types(vehicle_body_type_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS payment_term_id BIGINT REFERENCES public.mst_payment_terms(payment_term_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS rate_basis_id BIGINT REFERENCES public.mst_rate_basis(rate_basis_id) ON DELETE RESTRICT,

    -- Proper-typed fixed/numeric/date transaction fields
    ADD COLUMN IF NOT EXISTS load_type_code VARCHAR(20),
    ADD COLUMN IF NOT EXISTS expected_rate_amount NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS currency_code CHAR(3) NOT NULL DEFAULT 'INR',
    ADD COLUMN IF NOT EXISTS rate_validity_date DATE,
    ADD COLUMN IF NOT EXISTS expected_delivery_date DATE,
    ADD COLUMN IF NOT EXISTS total_gross_weight_kg NUMERIC(14,3),
    ADD COLUMN IF NOT EXISTS total_package_count INTEGER,
    ADD COLUMN IF NOT EXISTS total_liquid_volume_kl NUMERIC(14,3),

    -- Native BOOLEAN Yes/No flags (no separate dummy Master tables)
    ADD COLUMN IF NOT EXISTS multiple_pickup_points BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS multiple_delivery_points BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS stackable_cargo BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS fragile_cargo BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS fragile_handling_requirements TEXT,
    ADD COLUMN IF NOT EXISTS loading_labour_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS loading_labour_count INTEGER,
    ADD COLUMN IF NOT EXISTS unloading_labour_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS unloading_labour_count INTEGER,
    ADD COLUMN IF NOT EXISTS loading_equipment_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS unloading_equipment_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS night_transportation_allowed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS vehicle_tracking_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS tracking_mode VARCHAR(60),
    ADD COLUMN IF NOT EXISTS delivery_appointment_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS delivery_appointment_notes TEXT,
    ADD COLUMN IF NOT EXISTS goods_transit_insurance_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS insurance_declared_value NUMERIC(16,2),
    ADD COLUMN IF NOT EXISTS hazardous_goods BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS customer_bidding_tendering BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS bidding_mode VARCHAR(30),
    ADD COLUMN IF NOT EXISTS bidding_portal_url VARCHAR(500);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enquiries'::regclass AND conname = 'chk_enquiries_load_type_code') THEN
        ALTER TABLE public.enquiries ADD CONSTRAINT chk_enquiries_load_type_code
            CHECK (load_type_code IS NULL OR load_type_code IN ('FTL', 'PTL', 'BOTH', 'ODC', 'CONTAINER', 'TANKER'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enquiries'::regclass AND conname = 'chk_enquiries_bidding_mode') THEN
        ALTER TABLE public.enquiries ADD CONSTRAINT chk_enquiries_bidding_mode
            CHECK (bidding_mode IS NULL OR bidding_mode IN ('ONLINE', 'OFFLINE', 'BOTH'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enquiries'::regclass AND conname = 'chk_enquiries_nonneg_metrics') THEN
        ALTER TABLE public.enquiries ADD CONSTRAINT chk_enquiries_nonneg_metrics
            CHECK (
                (expected_rate_amount IS NULL OR expected_rate_amount >= 0)
                AND (total_gross_weight_kg IS NULL OR total_gross_weight_kg >= 0)
                AND (total_package_count IS NULL OR total_package_count >= 0)
                AND (total_liquid_volume_kl IS NULL OR total_liquid_volume_kl >= 0)
                AND (loading_labour_count IS NULL OR loading_labour_count >= 0)
                AND (unloading_labour_count IS NULL OR unloading_labour_count >= 0)
                AND (insurance_declared_value IS NULL OR insurance_declared_value >= 0)
            );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_enquiries_vehicle_type_id ON public.enquiries (company_id, vehicle_type_id) WHERE vehicle_type_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_enquiries_physical_form_id ON public.enquiries (company_id, primary_physical_form_id) WHERE primary_physical_form_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_enquiries_hazardous ON public.enquiries (company_id, hazardous_goods) WHERE hazardous_goods = TRUE;

-- ============================================================================
-- PART 4: NORMALIZED CHILD TABLES (1:N FROM public.enquiries)
-- ============================================================================

-- 1. Enquiry Pickup Locations (supports Multiple Pickup Points = Yes)
CREATE TABLE IF NOT EXISTS public.enquiry_pickup_locations (
    pickup_location_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    enquiry_id BIGINT NOT NULL REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT,
    sequence_no INTEGER NOT NULL DEFAULT 1 CHECK (sequence_no >= 1),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    location_name VARCHAR(180),
    address_line TEXT,
    landmark VARCHAR(220),
    city VARCHAR(120),
    district VARCHAR(120),
    state VARCHAR(120),
    pin_code CHAR(6),
    contact_person VARCHAR(160),
    contact_phone VARCHAR(30),
    loading_responsibility VARCHAR(60),
    accessibility_notes VARCHAR(250),
    approx_loading_hours NUMERIC(6,2) CHECK (approx_loading_hours IS NULL OR approx_loading_hours >= 0),
    placement_datetime TIMESTAMPTZ,
    appointment_required BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_enq_pickup_enquiry ON public.enquiry_pickup_locations (company_id, enquiry_id, sequence_no) WHERE is_active = TRUE;

-- 2. Enquiry Delivery Locations (supports Multiple Delivery Points = Yes)
CREATE TABLE IF NOT EXISTS public.enquiry_delivery_locations (
    delivery_location_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    enquiry_id BIGINT NOT NULL REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT,
    sequence_no INTEGER NOT NULL DEFAULT 1 CHECK (sequence_no >= 1),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    location_name VARCHAR(180),
    address_line TEXT,
    landmark VARCHAR(220),
    city VARCHAR(120),
    district VARCHAR(120),
    state VARCHAR(120),
    pin_code CHAR(6),
    contact_person VARCHAR(160),
    contact_phone VARCHAR(30),
    unloading_responsibility VARCHAR(60),
    accessibility_notes VARCHAR(250),
    approx_unloading_hours NUMERIC(6,2) CHECK (approx_unloading_hours IS NULL OR approx_unloading_hours >= 0),
    delivery_deadline TIMESTAMPTZ,
    eway_bill_responsibility VARCHAR(60),
    appointment_required BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_enq_delivery_enquiry ON public.enquiry_delivery_locations (company_id, enquiry_id, sequence_no) WHERE is_active = TRUE;

-- 3. Enquiry Cargo Items (supports Solid, Packaged Liquid, Bulk Liquid, Gaseous, Semi-Solid)
CREATE TABLE IF NOT EXISTS public.enquiry_cargo_items (
    cargo_item_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    enquiry_id BIGINT NOT NULL REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT,
    line_no INTEGER NOT NULL DEFAULT 1 CHECK (line_no >= 1),
    item_name VARCHAR(200) NOT NULL,
    hsn_code VARCHAR(20),
    nature_of_goods_id BIGINT REFERENCES public.mst_nature_of_goods(nature_of_goods_id) ON DELETE RESTRICT,
    goods_category_id BIGINT REFERENCES public.mst_goods_categories(goods_category_id) ON DELETE RESTRICT,
    physical_form_id BIGINT REFERENCES public.mst_physical_forms(physical_form_id) ON DELETE RESTRICT,
    packaging_type_id BIGINT REFERENCES public.mst_packaging_types(packaging_type_id) ON DELETE RESTRICT,
    quantity NUMERIC(14,3) CHECK (quantity IS NULL OR quantity >= 0),
    quantity_unit_id BIGINT REFERENCES public.mst_quantity_units(quantity_unit_id) ON DELETE RESTRICT,
    gross_weight_kg NUMERIC(14,3) CHECK (gross_weight_kg IS NULL OR gross_weight_kg >= 0),
    net_weight_kg NUMERIC(14,3) CHECK (net_weight_kg IS NULL OR net_weight_kg >= 0),
    -- Independent Hazardous flag (works for Solid, Packaged Liquid, Bulk Liquid, Gaseous, Semi-Solid)
    is_hazardous BOOLEAN NOT NULL DEFAULT FALSE,

    -- Solid Goods conditional attributes
    package_count INTEGER CHECK (package_count IS NULL OR package_count >= 0),
    length_val NUMERIC(10,3) CHECK (length_val IS NULL OR length_val >= 0),
    width_val NUMERIC(10,3) CHECK (width_val IS NULL OR width_val >= 0),
    height_val NUMERIC(10,3) CHECK (height_val IS NULL OR height_val >= 0),
    dimension_unit VARCHAR(10) DEFAULT 'ft',
    weight_per_unit_kg NUMERIC(14,3) CHECK (weight_per_unit_kg IS NULL OR weight_per_unit_kg >= 0),
    is_stackable BOOLEAN NOT NULL DEFAULT FALSE,
    is_fragile BOOLEAN NOT NULL DEFAULT FALSE,
    fragile_handling_notes TEXT,

    -- Packaged Liquid conditional attributes
    container_count INTEGER CHECK (container_count IS NULL OR container_count >= 0),
    container_capacity NUMERIC(14,3) CHECK (container_capacity IS NULL OR container_capacity >= 0),
    container_capacity_unit_id BIGINT REFERENCES public.mst_quantity_units(quantity_unit_id) ON DELETE RESTRICT,
    total_liquid_quantity NUMERIC(14,3) CHECK (total_liquid_quantity IS NULL OR total_liquid_quantity >= 0),

    -- Bulk Liquid conditional attributes
    tanker_capacity_kl NUMERIC(14,3) CHECK (tanker_capacity_kl IS NULL OR tanker_capacity_kl >= 0),
    tanker_count INTEGER CHECK (tanker_count IS NULL OR tanker_count >= 0),
    compartment_required BOOLEAN NOT NULL DEFAULT FALSE,
    compartment_count INTEGER CHECK (compartment_count IS NULL OR compartment_count >= 0),
    loading_facility_type VARCHAR(120),
    unloading_facility_type VARCHAR(120),
    product_compatibility_notes TEXT,

    -- Gaseous Cargo conditional attributes
    gas_storage_form VARCHAR(30) CHECK (gas_storage_form IS NULL OR gas_storage_form IN ('COMPRESSED', 'LIQUEFIED', 'CRYOGENIC', 'DISSOLVED')),
    cylinder_tank_type VARCHAR(120),
    cylinder_count INTEGER CHECK (cylinder_count IS NULL OR cylinder_count >= 0),
    pressure_rating_bar NUMERIC(10,2) CHECK (pressure_rating_bar IS NULL OR pressure_rating_bar >= 0),
    valve_fitting_spec VARCHAR(120),

    -- Semi-Solid Cargo conditional attributes
    storage_temperature_c NUMERIC(6,2),
    viscosity_grade VARCHAR(80),
    handling_instructions TEXT,

    remarks TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_enq_cargo_enquiry ON public.enquiry_cargo_items (company_id, enquiry_id, line_no) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS ix_enq_cargo_form ON public.enquiry_cargo_items (company_id, physical_form_id) WHERE physical_form_id IS NOT NULL;

-- 4. Enquiry Hazardous Cargo Assessment (independent of physical form!)
CREATE TABLE IF NOT EXISTS public.enquiry_hazardous_assessments (
    hazard_assessment_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    enquiry_id BIGINT NOT NULL REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT,
    cargo_item_id BIGINT REFERENCES public.enquiry_cargo_items(cargo_item_id) ON DELETE SET NULL,
    hazard_class_id BIGINT NOT NULL REFERENCES public.mst_hazard_classifications(hazard_class_id) ON DELETE RESTRICT,
    un_number VARCHAR(20),
    proper_shipping_name VARCHAR(200),
    packing_group VARCHAR(10) CHECK (packing_group IS NULL OR packing_group IN ('I', 'II', 'III', 'NA')),
    flash_point_celsius NUMERIC(8,2),
    chemical_state_notes TEXT,
    msds_available BOOLEAN NOT NULL DEFAULT FALSE,
    msds_reference_no VARCHAR(100),
    peso_permit_required BOOLEAN NOT NULL DEFAULT FALSE,
    peso_permit_no VARCHAR(100),
    tremcard_required BOOLEAN NOT NULL DEFAULT FALSE,
    special_driver_training_required BOOLEAN NOT NULL DEFAULT FALSE,
    emergency_contact_name VARCHAR(160),
    emergency_contact_phone VARCHAR(30),
    ppe_equipment_notes TEXT,
    spill_containment_notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_enq_haz_enquiry ON public.enquiry_hazardous_assessments (company_id, enquiry_id) WHERE is_active = TRUE;

-- 5. Enquiry Equipment Requirements (multiple loading/unloading equipment per enquiry)
CREATE TABLE IF NOT EXISTS public.enquiry_equipment_requirements (
    equipment_req_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    enquiry_id BIGINT NOT NULL REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT,
    stage VARCHAR(20) NOT NULL DEFAULT 'LOADING' CHECK (stage IN ('LOADING', 'UNLOADING', 'BOTH')),
    equipment_type_id BIGINT NOT NULL REFERENCES public.mst_equipment_types(equipment_type_id) ON DELETE RESTRICT,
    quantity_required INTEGER NOT NULL DEFAULT 1 CHECK (quantity_required >= 1),
    capacity_spec VARCHAR(120),
    provided_by VARCHAR(30) NOT NULL DEFAULT 'CUSTOMER' CHECK (provided_by IN ('CUSTOMER', 'TRANSPORTER', 'THIRD_PARTY')),
    remarks TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_enq_eqp_enquiry ON public.enquiry_equipment_requirements (company_id, enquiry_id) WHERE is_active = TRUE;

-- 6. Enquiry Documents (multiple attachments & regulatory/hazmat docs per enquiry)
CREATE TABLE IF NOT EXISTS public.enquiry_documents (
    enquiry_document_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    enquiry_id BIGINT NOT NULL REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT,
    document_type_id BIGINT NOT NULL REFERENCES public.mst_document_types(document_type_id) ON DELETE RESTRICT,
    document_number VARCHAR(120),
    document_name VARCHAR(200) NOT NULL,
    file_url TEXT,
    storage_path TEXT,
    mime_type VARCHAR(120),
    file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
    is_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
    issue_date DATE,
    expiry_date DATE,
    verification_status VARCHAR(30) NOT NULL DEFAULT 'Pending' CHECK (verification_status IN ('Pending', 'Verified', 'Rejected', 'Expired')),
    remarks TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    uploaded_by VARCHAR(120),
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120),
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_enq_docs_enquiry ON public.enquiry_documents (company_id, enquiry_id) WHERE is_active = TRUE;

-- 7. Enquiry Field-Wise Audit Log (immutable history)
CREATE TABLE IF NOT EXISTS public.enquiry_audit_log (
    audit_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT NOT NULL,
    enquiry_id BIGINT NOT NULL REFERENCES public.enquiries(enquiry_id) ON DELETE RESTRICT,
    action_type VARCHAR(30) NOT NULL,
    table_name VARCHAR(80) NOT NULL,
    record_id VARCHAR(60),
    field_name VARCHAR(120) NOT NULL,
    old_value JSONB,
    new_value JSONB,
    changed_by VARCHAR(120),
    changed_by_user_id BIGINT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_enq_audit_enquiry ON public.enquiry_audit_log (company_id, enquiry_id, changed_at DESC);

-- ============================================================================
-- PART 5: SAFE ONE-TIME BACKFILL FROM EXISTING JSONB POINTS (NON-DESTRUCTIVE)
-- ============================================================================

INSERT INTO public.enquiry_pickup_locations (
    company_id, enquiry_id, sequence_no, is_primary,
    landmark, city, state, pin_code, loading_responsibility,
    accessibility_notes, created_by
)
SELECT
    e.company_id,
    e.enquiry_id,
    p.ord::int,
    (p.ord = 1),
    NULLIF(TRIM(p.elem->>'addressLandmark'), ''),
    NULLIF(TRIM(p.elem->>'city'), ''),
    NULLIF(TRIM(p.elem->>'state'), ''),
    CASE WHEN COALESCE(p.elem->>'pinCode', '') ~ '^\d{6}$' THEN p.elem->>'pinCode' ELSE NULL END,
    NULLIF(TRIM(p.elem->>'loadingResponsibility'), ''),
    NULLIF(TRIM(p.elem->>'accessibility'), ''),
    COALESCE(NULLIF(e.created_by, ''), 'MIGRATION')
FROM public.enquiries e
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e.loading_points, '[]'::jsonb)) WITH ORDINALITY AS p(elem, ord)
WHERE NOT EXISTS (
    SELECT 1 FROM public.enquiry_pickup_locations existing
    WHERE existing.company_id = e.company_id AND existing.enquiry_id = e.enquiry_id
);

INSERT INTO public.enquiry_delivery_locations (
    company_id, enquiry_id, sequence_no, is_primary,
    landmark, city, state, pin_code, unloading_responsibility,
    accessibility_notes, eway_bill_responsibility, created_by
)
SELECT
    e.company_id,
    e.enquiry_id,
    p.ord::int,
    (p.ord = 1),
    NULLIF(TRIM(p.elem->>'addressLandmark'), ''),
    NULLIF(TRIM(p.elem->>'city'), ''),
    NULLIF(TRIM(p.elem->>'state'), ''),
    CASE WHEN COALESCE(p.elem->>'pinCode', '') ~ '^\d{6}$' THEN p.elem->>'pinCode' ELSE NULL END,
    NULLIF(TRIM(p.elem->>'unloadingResponsibility'), ''),
    NULLIF(TRIM(p.elem->>'accessibility'), ''),
    NULLIF(TRIM(p.elem->>'ewayBillResponsibility'), ''),
    COALESCE(NULLIF(e.created_by, ''), 'MIGRATION')
FROM public.enquiries e
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e.unloading_points, '[]'::jsonb)) WITH ORDINALITY AS p(elem, ord)
WHERE NOT EXISTS (
    SELECT 1 FROM public.enquiry_delivery_locations existing
    WHERE existing.company_id = e.company_id AND existing.enquiry_id = e.enquiry_id
);

-- Update multiple_pickup_points / multiple_delivery_points flags where > 1 row exists
UPDATE public.enquiries e
SET multiple_pickup_points = TRUE
WHERE (SELECT COUNT(*) FROM public.enquiry_pickup_locations p WHERE p.enquiry_id = e.enquiry_id AND p.is_active = TRUE) > 1
  AND e.multiple_pickup_points = FALSE;

UPDATE public.enquiries e
SET multiple_delivery_points = TRUE
WHERE (SELECT COUNT(*) FROM public.enquiry_delivery_locations d WHERE d.enquiry_id = e.enquiry_id AND d.is_active = TRUE) > 1
  AND e.multiple_delivery_points = FALSE;

-- ============================================================================
-- PART 6: READ-ONLY REPORTING VIEW (PRESERVES INACTIVE MASTER LABELS)
-- ============================================================================

CREATE OR REPLACE VIEW public.vw_enquiry_normalized_summary AS
SELECT
    e.enquiry_id,
    e.company_id,
    e.enquiry_number,
    e.enquiry_date,
    e.enquiry_status,
    e.source_type,
    e.customer_id,
    c.customer_name AS master_customer_name,
    e.lead_id,
    l.lead_code AS master_lead_code,
    e.received_by_employee_id,
    rec.employee_name AS received_by_employee_name,
    e.handled_by_employee_id,
    han.employee_name AS handled_by_employee_name,
    e.primary_nature_of_goods_id,
    nog.master_name AS nature_of_goods_name,
    nog.status AS nature_of_goods_status,
    e.primary_goods_category_id,
    gc.master_name AS goods_category_name,
    e.primary_physical_form_id,
    pf.master_code AS physical_form_code,
    pf.master_name AS physical_form_name,
    e.primary_packaging_type_id,
    pkg.master_name AS packaging_type_name,
    e.primary_quantity_unit_id,
    qu.unit_symbol AS quantity_unit_symbol,
    e.vehicle_type_id,
    vt.master_name AS vehicle_type_name,
    e.vehicle_body_type_id,
    vbt.master_name AS vehicle_body_type_name,
    e.payment_term_id,
    pt.master_name AS payment_term_name,
    e.rate_basis_id,
    rb.master_name AS rate_basis_name,
    e.hazardous_goods,
    e.multiple_pickup_points,
    e.multiple_delivery_points,
    e.stackable_cargo,
    e.fragile_cargo,
    e.loading_labour_required,
    e.unloading_labour_required,
    e.loading_equipment_required,
    e.unloading_equipment_required,
    e.night_transportation_allowed,
    e.vehicle_tracking_required,
    e.delivery_appointment_required,
    e.goods_transit_insurance_required,
    (SELECT COUNT(*) FROM public.enquiry_pickup_locations p WHERE p.enquiry_id = e.enquiry_id AND p.is_active = TRUE) AS pickup_location_count,
    (SELECT COUNT(*) FROM public.enquiry_delivery_locations d WHERE d.enquiry_id = e.enquiry_id AND d.is_active = TRUE) AS delivery_location_count,
    (SELECT COUNT(*) FROM public.enquiry_cargo_items ci WHERE ci.enquiry_id = e.enquiry_id AND ci.is_active = TRUE) AS cargo_item_count,
    (SELECT COUNT(*) FROM public.enquiry_hazardous_assessments ha WHERE ha.enquiry_id = e.enquiry_id AND ha.is_active = TRUE) AS hazard_assessment_count,
    (SELECT COUNT(*) FROM public.enquiry_equipment_requirements eq WHERE eq.enquiry_id = e.enquiry_id AND eq.is_active = TRUE) AS equipment_req_count,
    (SELECT COUNT(*) FROM public.enquiry_documents ed WHERE ed.enquiry_id = e.enquiry_id AND ed.is_active = TRUE) AS document_count
FROM public.enquiries e
LEFT JOIN public.customers c ON c.customer_id = e.customer_id
LEFT JOIN public.leads l ON l.lead_id = e.lead_id
LEFT JOIN public.employees rec ON rec.employee_id = e.received_by_employee_id
LEFT JOIN public.employees han ON han.employee_id = e.handled_by_employee_id
LEFT JOIN public.mst_nature_of_goods nog ON nog.nature_of_goods_id = e.primary_nature_of_goods_id
LEFT JOIN public.mst_goods_categories gc ON gc.goods_category_id = e.primary_goods_category_id
LEFT JOIN public.mst_physical_forms pf ON pf.physical_form_id = e.primary_physical_form_id
LEFT JOIN public.mst_packaging_types pkg ON pkg.packaging_type_id = e.primary_packaging_type_id
LEFT JOIN public.mst_quantity_units qu ON qu.quantity_unit_id = e.primary_quantity_unit_id
LEFT JOIN public.mst_vehicle_types vt ON vt.vehicle_type_id = e.vehicle_type_id
LEFT JOIN public.mst_vehicle_body_types vbt ON vbt.vehicle_body_type_id = e.vehicle_body_type_id
LEFT JOIN public.mst_payment_terms pt ON pt.payment_term_id = e.payment_term_id
LEFT JOIN public.mst_rate_basis rb ON rb.rate_basis_id = e.rate_basis_id;

-- ============================================================================
-- PART 7: ENQUIRY TYPE MASTER (13TH MASTER) & COMPLETE A–L FIELD COLUMNS
-- ============================================================================

-- 13. Enquiry Type Master (Spot / Regular / Contract / Project / Trial / Tender)
CREATE TABLE IF NOT EXISTS public.mst_enquiry_types (
    enquiry_type_id BIGSERIAL PRIMARY KEY,
    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
    master_code VARCHAR(40) NOT NULL,
    master_name VARCHAR(160) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    modified_by VARCHAR(120) NOT NULL DEFAULT 'SYSTEM',
    modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_enquiry_types_code ON public.mst_enquiry_types (COALESCE(company_id, 0), UPPER(master_code));
CREATE UNIQUE INDEX IF NOT EXISTS uq_mst_enquiry_types_name ON public.mst_enquiry_types (COALESCE(company_id, 0), LOWER(master_name));

INSERT INTO public.mst_enquiry_types (company_id, master_code, master_name, description) VALUES
    (NULL, 'ENQ-SPOT', 'Spot', 'One-time ad-hoc shipment enquiry'),
    (NULL, 'ENQ-REG', 'Regular', 'Recurring scheduled dispatch requirement'),
    (NULL, 'ENQ-CONT', 'Contract', 'Annual or fixed-term freight contract'),
    (NULL, 'ENQ-PROJ', 'Project', 'Multi-trip project / ODC movement'),
    (NULL, 'ENQ-TRIAL', 'Trial', 'Pilot or trial lane evaluation'),
    (NULL, 'ENQ-TEND', 'Tender', 'Formal RFQ / bidding / tender submission')
ON CONFLICT DO NOTHING;

-- Complete A–L additive columns on public.enquiries
ALTER TABLE public.enquiries
    -- A. Identification
    ADD COLUMN IF NOT EXISTS enquiry_type_id BIGINT REFERENCES public.mst_enquiry_types(enquiry_type_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS business_profile_id BIGINT,
    ADD COLUMN IF NOT EXISTS customer_reference_no VARCHAR(100),
    -- C. Vehicle Requirement
    ADD COLUMN IF NOT EXISTS vehicle_category VARCHAR(80),
    ADD COLUMN IF NOT EXISTS body_length_ft NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS body_width_ft NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS body_height_ft NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS required_payload_capacity NUMERIC(12,3),
    ADD COLUMN IF NOT EXISTS payload_unit_id BIGINT REFERENCES public.mst_quantity_units(quantity_unit_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS axle_configuration VARCHAR(60),
    ADD COLUMN IF NOT EXISTS special_body_requirement TEXT,
    ADD COLUMN IF NOT EXISTS vehicle_equipment_requirement TEXT,
    ADD COLUMN IF NOT EXISTS vehicle_remarks TEXT,
    -- D. Route summary
    ADD COLUMN IF NOT EXISTS preferred_route TEXT,
    ADD COLUMN IF NOT EXISTS route_restrictions TEXT,
    -- E. Loading & Unloading
    ADD COLUMN IF NOT EXISTS loading_responsibility VARCHAR(60),
    ADD COLUMN IF NOT EXISTS unloading_responsibility VARCHAR(60),
    ADD COLUMN IF NOT EXISTS loading_labour_arrangement_by VARCHAR(60),
    ADD COLUMN IF NOT EXISTS unloading_labour_arrangement_by VARCHAR(60),
    ADD COLUMN IF NOT EXISTS loading_charges_responsibility VARCHAR(60),
    ADD COLUMN IF NOT EXISTS unloading_charges_responsibility VARCHAR(60),
    ADD COLUMN IF NOT EXISTS loading_time_requirement VARCHAR(80),
    ADD COLUMN IF NOT EXISTS unloading_time_requirement VARCHAR(80),
    ADD COLUMN IF NOT EXISTS waiting_detention_conditions TEXT,
    ADD COLUMN IF NOT EXISTS loading_unloading_remarks TEXT,
    -- F. Transportation & Delivery
    ADD COLUMN IF NOT EXISTS required_pickup_date DATE,
    ADD COLUMN IF NOT EXISTS delivery_schedule VARCHAR(120),
    ADD COLUMN IF NOT EXISTS transportation_frequency VARCHAR(80),
    ADD COLUMN IF NOT EXISTS vehicle_reporting_time VARCHAR(40),
    ADD COLUMN IF NOT EXISTS transit_time_requirement VARCHAR(80),
    ADD COLUMN IF NOT EXISTS delivery_time_window VARCHAR(80),
    ADD COLUMN IF NOT EXISTS special_delivery_instructions TEXT,
    -- G. Documentation & Compliance (native BOOLEANs)
    ADD COLUMN IF NOT EXISTS tax_invoice_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS eway_bill_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS eway_bill_generated_by VARCHAR(60),
    ADD COLUMN IF NOT EXISTS einvoice_available BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS delivery_challan_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS lr_gr_required BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS weighment_slip_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS permit_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS other_documents_required TEXT,
    ADD COLUMN IF NOT EXISTS document_responsibility VARCHAR(60),
    ADD COLUMN IF NOT EXISTS documentation_remarks TEXT,
    -- H. Insurance & Liability
    ADD COLUMN IF NOT EXISTS insurance_arranged_by VARCHAR(60),
    ADD COLUMN IF NOT EXISTS insurance_coverage_requirement VARCHAR(160),
    ADD COLUMN IF NOT EXISTS insurance_policy_available BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS liability_terms TEXT,
    ADD COLUMN IF NOT EXISTS damage_loss_responsibility VARCHAR(120),
    ADD COLUMN IF NOT EXISTS insurance_remarks TEXT,
    -- I. Commercial Requirements
    ADD COLUMN IF NOT EXISTS freight_payment_responsibility VARCHAR(60),
    ADD COLUMN IF NOT EXISTS credit_period_days INTEGER,
    ADD COLUMN IF NOT EXISTS billing_frequency VARCHAR(60),
    ADD COLUMN IF NOT EXISTS loading_charges_amount NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS unloading_charges_amount NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS detention_charges_text VARCHAR(160),
    ADD COLUMN IF NOT EXISTS other_additional_charges VARCHAR(240),
    ADD COLUMN IF NOT EXISTS gst_requirement VARCHAR(80),
    ADD COLUMN IF NOT EXISTS commercial_remarks TEXT,
    -- J. Expected Business / Opportunity Details
    ADD COLUMN IF NOT EXISTS expected_monthly_trips INTEGER,
    ADD COLUMN IF NOT EXISTS expected_monthly_quantity NUMERIC(14,3),
    ADD COLUMN IF NOT EXISTS monthly_quantity_unit_id BIGINT REFERENCES public.mst_quantity_units(quantity_unit_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS expected_monthly_value NUMERIC(16,2),
    ADD COLUMN IF NOT EXISTS expected_annual_value NUMERIC(16,2),
    ADD COLUMN IF NOT EXISTS expected_business_start_date DATE,
    ADD COLUMN IF NOT EXISTS expected_contract_duration INTEGER,
    ADD COLUMN IF NOT EXISTS contract_duration_unit VARCHAR(30),
    ADD COLUMN IF NOT EXISTS business_potential VARCHAR(60),
    ADD COLUMN IF NOT EXISTS other_business_opportunities TEXT,
    ADD COLUMN IF NOT EXISTS opportunity_remarks TEXT,
    -- K. Follow-up & Internal Assessment
    ADD COLUMN IF NOT EXISTS fleet_availability_status VARCHAR(60),
    ADD COLUMN IF NOT EXISTS vehicle_req_assessment VARCHAR(60),
    ADD COLUMN IF NOT EXISTS route_feasibility VARCHAR(60),
    ADD COLUMN IF NOT EXISTS cargo_handling_feasibility VARCHAR(60),
    ADD COLUMN IF NOT EXISTS compliance_assessment VARCHAR(60),
    ADD COLUMN IF NOT EXISTS internal_costing_status VARCHAR(60),
    ADD COLUMN IF NOT EXISTS expected_cost NUMERIC(16,2),
    ADD COLUMN IF NOT EXISTS expected_profitability VARCHAR(120),
    ADD COLUMN IF NOT EXISTS quotation_prep_status VARCHAR(60),
    ADD COLUMN IF NOT EXISTS next_followup_date DATE,
    ADD COLUMN IF NOT EXISTS lost_reason VARCHAR(200),
    ADD COLUMN IF NOT EXISTS internal_remarks TEXT,
    -- L. System Information
    ADD COLUMN IF NOT EXISTS enquiry_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS linked_quotation_id BIGINT,
    ADD COLUMN IF NOT EXISTS is_draft BOOLEAN NOT NULL DEFAULT FALSE;

-- Complete B1–B6 additive columns on public.enquiry_cargo_items
ALTER TABLE public.enquiry_cargo_items
    ADD COLUMN IF NOT EXISTS cargo_description TEXT,
    ADD COLUMN IF NOT EXISTS cargo_classification VARCHAR(30) DEFAULT 'ORDINARY',
    ADD COLUMN IF NOT EXISTS cargo_handling_type VARCHAR(30) DEFAULT 'PACKAGED',
    ADD COLUMN IF NOT EXISTS special_handling_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS goods_value NUMERIC(16,2),
    ADD COLUMN IF NOT EXISTS container_material VARCHAR(120),
    ADD COLUMN IF NOT EXISTS leakage_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS liquid_category VARCHAR(120),
    ADD COLUMN IF NOT EXISTS tanker_material_requirement VARCHAR(120),
    ADD COLUMN IF NOT EXISTS loading_facility_available BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS unloading_facility_available BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS pumping_requirement BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS hose_connection_requirement VARCHAR(160),
    ADD COLUMN IF NOT EXISTS temperature_control_required BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS gas_category VARCHAR(120),
    ADD COLUMN IF NOT EXISTS cylinder_capacity NUMERIC(14,3),
    ADD COLUMN IF NOT EXISTS cylinder_capacity_unit_id BIGINT REFERENCES public.mst_quantity_units(quantity_unit_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS special_vehicle_requirement VARCHAR(200),
    ADD COLUMN IF NOT EXISTS loading_method VARCHAR(120),
    ADD COLUMN IF NOT EXISTS unloading_method VARCHAR(120);

-- Complete B7 additive columns on public.enquiry_hazardous_assessments
ALTER TABLE public.enquiry_hazardous_assessments
    ADD COLUMN IF NOT EXISTS hazardous_product_name VARCHAR(200),
    ADD COLUMN IF NOT EXISTS subsidiary_risk VARCHAR(120),
    ADD COLUMN IF NOT EXISTS physical_state VARCHAR(60),
    ADD COLUMN IF NOT EXISTS msds_file_url TEXT,
    ADD COLUMN IF NOT EXISTS special_transport_requirements TEXT,
    ADD COLUMN IF NOT EXISTS verification_status VARCHAR(40) NOT NULL DEFAULT 'Pending Verification',
    ADD COLUMN IF NOT EXISTS verification_remarks TEXT;

