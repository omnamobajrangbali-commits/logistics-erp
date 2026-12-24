-- ============================================================================
-- RAJA ERP · Schema Drift Reconciliation & Single-Source-of-Truth Registry
-- Migration: 20261224000000_schema_reconciliation_notes.sql
-- Non-destructive & idempotent: preserves all existing data/tables.
-- ============================================================================
--
-- 1. VEHICLE MASTER CONSOLIDATION (GEN-001 / VHC-002 vs VHC-01..04)
--    - ACTIVE (Production): public.erp_vehicles, erp_vehicle_body,
--      erp_vehicle_compliance, erp_vehicle_compliance_catalog,
--      erp_vehicle_maintenance, erp_vehicle_accounting, erp_vehicle_dropdowns
--      Served by: vhc-basic-api.js + vhc-basic.js (T-Codes: VHC-01..04, VHC-REG).
--    - LEGACY / SUPERSEDED (Archived on disk, do NOT drop until data audit):
--      public.mst_vehicles (UUID-based GEN-001 / VHC-002 migrations).
--      The old `vehicle-master.js` UI reference in GEN-001 metadata is retired
--      in favor of `vhc-basic.js` (`window.erpForms.openVehicleMaster`).
--
-- 2. CUSTOMER / PARTY IDENTITY BOUNDARIES
--    - public.party_master (PRT-01, party-api.js): Unified reusable legal entity
--      registry supporting Customer, Supplier, Transporter, Consignor & Consignee
--      roles (used by VHC-04 dealer/fabricator lookups).
--    - public.customers (CST-01, cst-enq-api.js, crm-followup-api.js): Active
--      operational Customer Master with maker-checker documents & follow-ups.
--    - public.customer_master (legacy server.js /api/customers/:cid,
--      /api/enquiry/customers, POST /api/enquiry): Retained solely for legacy
--      enquiry endpoints; new development must target `party_master` / `customers`.
--
-- 3. FINANCE CHART OF ACCOUNTS (GL-01) ↔ VEHICLE ACCOUNTING (VHC-04)
--    - public.gl_accounts is the single source of truth for GL ledgers.
--    - public.erp_vehicle_accounting stores both UUID foreign-key candidates
--      (*_gl_account_id) and display strings (*_gl_code) for API compatibility.
--    - Startup auto-DDL runs via server.js runStartupSchemas() including
--      accountModuleApi.ensureSchema(pool).
-- ============================================================================

-- Safe schema evolution on erp_vehicle_accounting for GL account UUID links
DO $$
BEGIN
  IF to_regclass('public.erp_vehicle_accounting') IS NOT NULL THEN
    ALTER TABLE public.erp_vehicle_accounting
      ADD COLUMN IF NOT EXISTS asset_gl_account_id UUID,
      ADD COLUMN IF NOT EXISTS accum_dep_gl_account_id UUID,
      ADD COLUMN IF NOT EXISTS dep_expense_gl_account_id UUID,
      ADD COLUMN IF NOT EXISTS loan_liability_gl_account_id UUID;
  END IF;
END $$;

-- Track applied reconciliation & keep GEN-001 metadata free of missing vehicle-master.js
DO $$
BEGIN
  IF to_regclass('public.erp_resources') IS NOT NULL
     AND to_regclass('public.erp_modules') IS NOT NULL THEN
    INSERT INTO public.erp_modules (module_code, module_name, parent_module_code, display_order)
    VALUES
      ('CMP', 'COMPANY & BRANCH', NULL, 1),
      ('CRM', 'CRM', NULL, 2),
      ('MST', 'MASTER DATA', NULL, 3),
      ('FIN', 'FINANCE', NULL, 5),
      ('RPT', 'REPORTS & ANALYTICS', NULL, 6),
      ('BUD', 'BUDGET & PERFORMANCE', NULL, 7),
      ('ADM', 'ADMINISTRATION', NULL, 8)
    ON CONFLICT (module_code) DO NOTHING;

    INSERT INTO public.erp_resources (resource_code, module_code, resource_name, resource_type, parent_resource_code, display_order)
    VALUES
      ('MST_COMPANY',     'CMP', 'Company Master (CMP-00 / CMP-01)',     'FORM', NULL, 10),
      ('MST_BRANCH',      'MST', 'Branch Master (BRN-01)',               'FORM', NULL, 20),
      ('CRM_LEAD',        'CRM', 'Lead Management (LDM-01)',             'FORM', NULL, 10),
      ('MST_PARTY',       'MST', 'Party Master (PRT-01)',                'FORM', NULL, 30),
      ('MST_CUSTOMER',    'MST', 'Customer Master (CST-01)',             'FORM', NULL, 40),
      ('MST_LEAD_SOURCE', 'MST', 'Lead Source Master (LSM-01)',          'FORM', NULL, 50),
      ('MST_EMPLOYEE',    'MST', 'Employee Master (EMP-01)',             'FORM', NULL, 60),
      ('MST_VEHICLE',     'MST', 'Vehicle Master (VHC-01..04 / VHC-REG)','FORM', NULL, 70),
      ('FIN_GL_MASTER',   'FIN', 'Chart of Accounts (GL-01)',            'FORM', NULL, 10),
      ('RPT_ANALYTICS',   'RPT', 'Reports & Analytics (RPT-01)',         'FORM', NULL, 10),
      ('BUD_PERFORMANCE', 'BUD', 'Budget & Performance (BUD-01)',        'FORM', NULL, 10),
      ('ADM_SECURITY',    'ADM', 'Administration (ADM-01)',              'FORM', NULL, 10)
    ON CONFLICT (resource_code) DO UPDATE SET
      module_code = EXCLUDED.module_code,
      resource_name = EXCLUDED.resource_name,
      is_active = TRUE;
  END IF;
END $$;

-- Sync erp_transaction_codes with active TCODE_DIRECTORY entries
DO $$
BEGIN
  IF to_regclass('public.erp_transaction_codes') IS NOT NULL THEN
    INSERT INTO public.erp_transaction_codes
      (transaction_code, transaction_name, resource_code, action_code, target_view, execution_mode, description, display_order)
    VALUES
      ('CMP_00',  'Create Company',                'MST_COMPANY',     'CREATE', 'companyCreationPanel',     'CREATE',  'Register a new company', 10),
      ('CMP_01',  'Company Master',                'MST_COMPANY',     'VIEW',   'companyAccessPanel',       'DISPLAY', 'View/edit companies', 20),
      ('ADM_01',  'Administration',                'ADM_SECURITY',    'VIEW',   'admin.html',               'DISPLAY', 'Users, roles & security', 30),
      ('LDM_01',  'Lead Management',               'CRM_LEAD',        'VIEW',   'openLeadMaster',           'DISPLAY', 'Lead register & verification', 40),
      ('PRT_01',  'Party Master',                  'MST_PARTY',       'VIEW',   'openPartyMaster',          'DISPLAY', 'Reusable business parties', 50),
      ('CST_01',  'Customer Master',               'MST_CUSTOMER',    'VIEW',   'openCustomerMaster',       'DISPLAY', 'Customer KYC & master', 60),
      ('LSM_01',  'Lead Source Master',            'MST_LEAD_SOURCE', 'VIEW',   'openLeadSourceMaster',     'DISPLAY', 'Central lead sources', 70),
      ('EMP_01',  'Employee Master',               'MST_EMPLOYEE',    'VIEW',   'openEmployeeMaster',       'DISPLAY', 'Employee directory', 80),
      ('BRN_01',  'Branch Master',                 'MST_BRANCH',      'VIEW',   'openBranchMaster',         'DISPLAY', 'Company branch locations', 90),
      ('VHC_01',  'Vehicle Physical Form',         'MST_VEHICLE',     'VIEW',   'openVehicleMaster',        'DISPLAY', 'erp_vehicles basic + body (vhc-basic.js)', 100),
      ('VHC_02',  'Vehicle Compliance Form',       'MST_VEHICLE',     'VIEW',   'openVehicleCompliance',    'DISPLAY', 'Compliance checklist', 110),
      ('VHC_03',  'Vehicle Maintenance Form',      'MST_VEHICLE',     'VIEW',   'openVehicleMaintenance',   'DISPLAY', 'Maintenance & expense GLs', 120),
      ('VHC_04',  'Vehicle Accounting Form',       'MST_VEHICLE',     'VIEW',   'openVehicleAccounting',    'DISPLAY', 'Asset cost, loan & COA GLs', 130),
      ('VHC_REG', 'Vehicle Master Register',       'MST_VEHICLE',     'VIEW',   'openVehicleRegister',      'DISPLAY', 'Unified register of all 4 forms', 140),
      ('GL_01',   'Chart of Accounts (GL Master)', 'FIN_GL_MASTER',   'VIEW',   'openGlMaster',             'DISPLAY', 'Excel-style COA & GL hierarchy', 150),
      ('RPT_01',  'Reports & Analytics',           'RPT_ANALYTICS',   'VIEW',   'openReportWorkspace',      'DISPLAY', 'KPI & summary reports', 160),
      ('BUD_01',  'Budget & Performance',          'BUD_PERFORMANCE', 'VIEW',   'budget.html',              'DISPLAY', 'Annual budgets & forecasts', 170)
    ON CONFLICT (transaction_code) DO UPDATE SET
      transaction_name = EXCLUDED.transaction_name,
      resource_code = EXCLUDED.resource_code,
      target_view = EXCLUDED.target_view,
      description = EXCLUDED.description,
      display_order = EXCLUDED.display_order,
      updated_at = NOW();
  END IF;
END $$;

-- Retire stale vehicle-master.js reference in erp_development_register if present
DO $$
BEGIN
  IF to_regclass('public.erp_development_register') IS NOT NULL THEN
    UPDATE public.erp_development_register
    SET ui_reference = 'T-CODE: VHC-01..04, VHC-REG; window.erpForms.openVehicleMaster; vhc-basic.js (replaces legacy vehicle-master.js)',
        database_table_reference = 'ACTIVE: public.erp_vehicles, erp_vehicle_body, erp_vehicle_compliance, erp_vehicle_maintenance, erp_vehicle_accounting | LEGACY: public.mst_vehicles (archived)'
    WHERE ui_reference ILIKE '%vehicle-master.js%';
  END IF;
END $$;
