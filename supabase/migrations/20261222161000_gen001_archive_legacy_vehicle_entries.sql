-- GEN-001 replacement: preserve the former sample master records before clearing
-- the active register. This is idempotent and never deletes archive rows.
CREATE TABLE IF NOT EXISTS public.mst_vehicles_legacy_gen001
    AS SELECT * FROM public.mst_vehicles WITH NO DATA;

INSERT INTO public.mst_vehicles_legacy_gen001
SELECT v.*
FROM public.mst_vehicles v
WHERE NOT EXISTS (
    SELECT 1 FROM public.mst_vehicles_legacy_gen001 old
    WHERE old.vehicle_id = v.vehicle_id
);

CREATE TABLE IF NOT EXISTS public.mst_vehicle_manufacturers_legacy_gen001
    AS SELECT * FROM public.mst_vehicle_manufacturers WITH NO DATA;

INSERT INTO public.mst_vehicle_manufacturers_legacy_gen001
SELECT m.*
FROM public.mst_vehicle_manufacturers m
WHERE NOT EXISTS (
    SELECT 1 FROM public.mst_vehicle_manufacturers_legacy_gen001 old
    WHERE old.manufacturer_id = m.manufacturer_id
);

DELETE FROM public.mst_vehicles;
DELETE FROM public.mst_vehicle_manufacturers;
