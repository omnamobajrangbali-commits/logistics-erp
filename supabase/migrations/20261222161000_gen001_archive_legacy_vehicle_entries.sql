-- GEN-001 replacement: preserve the former sample master records before clearing.
-- Explicit legacy columns keep this safe after the active table receives new columns.
-- This is idempotent and never deletes archive rows.
CREATE TABLE IF NOT EXISTS public.mst_vehicles_legacy_gen001
    AS SELECT vehicle_id,company_id,vehicle_code,registration_no,chassis_no,engine_no,
              manufacturer_id,model_name,variant,manufacturing_year,vehicle_colour,status,
              created_at,created_by,modified_at,modified_by
       FROM public.mst_vehicles WITH NO DATA;

INSERT INTO public.mst_vehicles_legacy_gen001
    (vehicle_id,company_id,vehicle_code,registration_no,chassis_no,engine_no,
     manufacturer_id,model_name,variant,manufacturing_year,vehicle_colour,status,
     created_at,created_by,modified_at,modified_by)
SELECT v.vehicle_id,v.company_id,v.vehicle_code,v.registration_no,v.chassis_no,v.engine_no,
       v.manufacturer_id,v.model_name,v.variant,v.manufacturing_year,v.vehicle_colour,v.status,
       v.created_at,v.created_by,v.modified_at,v.modified_by
FROM public.mst_vehicles v
WHERE NOT EXISTS (
    SELECT 1 FROM public.mst_vehicles_legacy_gen001 old
    WHERE old.vehicle_id = v.vehicle_id
);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_manufacturers_legacy_gen001
    AS SELECT manufacturer_id,company_id,manufacturer_code,manufacturer_name,status,
              created_at,created_by,modified_at,modified_by
       FROM public.mst_vehicle_manufacturers WITH NO DATA;

INSERT INTO public.mst_vehicle_manufacturers_legacy_gen001
    (manufacturer_id,company_id,manufacturer_code,manufacturer_name,status,
     created_at,created_by,modified_at,modified_by)
SELECT m.manufacturer_id,m.company_id,m.manufacturer_code,m.manufacturer_name,m.status,
       m.created_at,m.created_by,m.modified_at,m.modified_by
FROM public.mst_vehicle_manufacturers m
WHERE NOT EXISTS (
    SELECT 1 FROM public.mst_vehicle_manufacturers_legacy_gen001 old
    WHERE old.manufacturer_id = m.manufacturer_id
);

DELETE FROM public.mst_vehicles;
DELETE FROM public.mst_vehicle_manufacturers;
