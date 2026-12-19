-- Open Lead Business Profile (Sections A-F, fields 1-43)
CREATE TABLE IF NOT EXISTS public.lead_business_profiles (
  business_profile_id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL,
  lead_id BIGINT NOT NULL UNIQUE REFERENCES public.leads(lead_id) ON DELETE CASCADE,
  profile_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  current_transport_problems JSONB NOT NULL DEFAULT '[]'::jsonb,
  recorded_by VARCHAR(120),
  record_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_modified_by VARCHAR(120),
  last_modified_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT lead_business_profiles_company_lead_unique UNIQUE (company_id, lead_id),
  CONSTRAINT lead_business_profiles_profile_data_object CHECK (jsonb_typeof(profile_data) = 'object'),
  CONSTRAINT lead_business_profiles_transport_problems_array_check CHECK (jsonb_typeof(current_transport_problems) = 'array')
);
CREATE INDEX IF NOT EXISTS ix_lead_business_profiles_company
  ON public.lead_business_profiles (company_id, last_modified_date DESC);
ALTER TABLE public.lead_business_profiles ENABLE ROW LEVEL SECURITY;
