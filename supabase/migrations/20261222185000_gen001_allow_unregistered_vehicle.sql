-- GEN-001 permits vehicles that have not yet received temporary or permanent registration.
-- The effective registration number is maintained in mst_vehicle_registrations.
ALTER TABLE public.mst_vehicles ALTER COLUMN registration_no DROP NOT NULL;
