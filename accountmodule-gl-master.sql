-- RAJA ERP · Chart of Accounts (GL Master)
CREATE TABLE IF NOT EXISTS public.gl_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id integer NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 gl_code varchar(40) NOT NULL,
 account_name varchar(180) NOT NULL,
 account_type varchar(12) NOT NULL CHECK(account_type IN ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
 parent_group varchar(180),
 parent_gl_id uuid REFERENCES public.gl_accounts(id) ON DELETE RESTRICT,
 is_group boolean NOT NULL DEFAULT false,
 normal_balance varchar(6) NOT NULL CHECK(normal_balance IN ('DEBIT','CREDIT')),
 sub_ledger_type varchar(10) NOT NULL DEFAULT 'NONE' CHECK(sub_ledger_type IN ('NONE','VEHICLE','CUSTOMER','VENDOR','EMPLOYEE','BANK')),
 gst_applicable boolean NOT NULL DEFAULT false,
 tds_section varchar(12),
 allow_manual_journal boolean NOT NULL DEFAULT true,
 status varchar(8) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,gl_code), UNIQUE(id,company_id),
 CHECK(normal_balance=CASE WHEN account_type IN ('ASSET','EXPENSE') THEN 'DEBIT' ELSE 'CREDIT' END)
);
CREATE INDEX IF NOT EXISTS idx_gl_accounts_company_tree ON public.gl_accounts(company_id,parent_gl_id,gl_code);
CREATE INDEX IF NOT EXISTS idx_gl_accounts_company_search ON public.gl_accounts(company_id,account_name,gl_code);
CREATE TABLE IF NOT EXISTS public.gl_account_usage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id integer NOT NULL REFERENCES public.company_master(company_id) ON DELETE RESTRICT,
 gl_account_id uuid NOT NULL, financial_year varchar(12),
 source_module varchar(40) NOT NULL, source_record_id varchar(100) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(gl_account_id,company_id) REFERENCES public.gl_accounts(id,company_id) ON DELETE RESTRICT,
 UNIQUE(company_id,source_module,source_record_id,gl_account_id)
);
CREATE INDEX IF NOT EXISTS idx_gl_account_usage_account ON public.gl_account_usage(company_id,gl_account_id);
INSERT INTO public.erp_modules(module_code,module_name,parent_module_code,display_order) VALUES('FIN','FINANCE',NULL,5) ON CONFLICT(module_code) DO NOTHING;
INSERT INTO public.erp_resources(resource_code,module_code,resource_name,resource_type,parent_resource_code,display_order) VALUES('FIN_GL_MASTER','FIN','Chart of Accounts (GL Master)','FORM',NULL,10) ON CONFLICT(resource_code) DO UPDATE SET module_code=EXCLUDED.module_code,resource_name=EXCLUDED.resource_name,is_active=TRUE;
INSERT INTO public.erp_actions(action_code,action_name,display_order) VALUES('VIEW','View',10),('ENTRY','Create',20),('EDIT','Edit',30),('ACTIVATE','Activate',40),('DEACTIVATE','Deactivate',50),('SEED','Seed Defaults',60) ON CONFLICT(action_code) DO NOTHING;
INSERT INTO public.erp_resource_actions(resource_code,action_code) SELECT 'FIN_GL_MASTER',x.action_code FROM (VALUES('VIEW'),('ENTRY'),('EDIT'),('ACTIVATE'),('DEACTIVATE'),('SEED')) x(action_code) ON CONFLICT DO NOTHING;

-- Grant GL maintenance permissions to existing Finance/Admin roles if role_name is present.
DO $gl$
BEGIN
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='erp_roles' AND column_name='role_name') THEN
  EXECUTE 'INSERT INTO public.erp_role_permissions(company_id,role_id,resource_code,action_code,is_allowed,updated_by) SELECT r.company_id,r.role_id,''FIN_GL_MASTER'',a.action_code,TRUE,COALESCE((SELECT MIN(user_id) FROM public.user_master WHERE is_super_admin=TRUE),1) FROM public.erp_roles r CROSS JOIN (VALUES(''VIEW''),(''ENTRY''),(''EDIT''),(''ACTIVATE''),(''DEACTIVATE''),(''SEED'')) a(action_code) WHERE r.is_active=TRUE AND LOWER(TRIM(r.role_name)) IN (''finance'',''finance admin'',''admin'',''administrator'') ON CONFLICT(role_id,company_id,resource_code,action_code) DO UPDATE SET is_allowed=TRUE';
 END IF;
END
$gl$;
