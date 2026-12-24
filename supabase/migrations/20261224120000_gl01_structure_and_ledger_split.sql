-- Non-destructive migration: Separate GL-01 Account Structure (Grouping) from Posting Ledgers
-- Zero rows are deleted, renamed, or altered in public.gl_accounts.
-- All existing UUID primary keys, gl_code values, and Vehicle Master foreign keys remain intact.

BEGIN;

-- 1. Optional metadata comments documenting the 2-layer architecture on public.gl_accounts
COMMENT ON TABLE public.gl_accounts IS
  'Backing table for GL-01 Account Structure (is_group = TRUE) and Posting Ledger Master (is_group = FALSE). Existing rows preserved for full backward compatibility with Vehicle Master (VHC-01..04) and gl_account_usage.';

COMMENT ON COLUMN public.gl_accounts.is_group IS
  'TRUE = GL-01 Account Structure / Grouping node (3-field minimal master: Parent, Name, Auto Code). FALSE = Posting Ledger Master entry mapped to a GL-01 group via parent_gl_id.';

-- 2. Read-only architectural view: GL-01 Account Structure / Grouping Master (only groups & headings)
CREATE OR REPLACE VIEW public.gl_structure_groups AS
SELECT
  g.id,
  g.company_id,
  g.gl_code,
  g.account_name,
  g.account_type,
  g.parent_gl_id,
  g.parent_group,
  g.status,
  g.created_at,
  g.updated_at,
  (SELECT COUNT(*)::int FROM public.gl_accounts c WHERE c.company_id = g.company_id AND c.parent_gl_id = g.id AND c.is_group = TRUE) AS child_group_count,
  (SELECT COUNT(*)::int FROM public.gl_accounts l WHERE l.company_id = g.company_id AND l.parent_gl_id = g.id AND l.is_group = FALSE) AS ledger_count
FROM public.gl_accounts g
WHERE g.is_group = TRUE;

-- 3. Read-only architectural view: Posting Ledger Master (mapped to GL-01 codes)
CREATE OR REPLACE VIEW public.gl_posting_ledgers AS
SELECT
  l.id,
  l.company_id,
  l.gl_code,
  l.account_name AS ledger_name,
  l.account_type,
  l.parent_gl_id AS gl_group_id,
  g.gl_code AS gl_group_code,
  COALESCE(g.account_name, l.parent_group) AS gl_group_name,
  l.normal_balance,
  l.sub_ledger_type,
  l.gst_applicable,
  l.tds_section,
  l.allow_manual_journal,
  l.status,
  l.created_at,
  l.updated_at
FROM public.gl_accounts l
LEFT JOIN public.gl_accounts g
  ON g.company_id = l.company_id
 AND g.id = l.parent_gl_id
WHERE l.is_group = FALSE;

-- 4. Relax code check note: application layer accepts both 2-digit (-01) and legacy 3-digit (-001) child codes.
-- No existing constraint restricts gl_code format in SQL, so existing 1100-001..5300-003 codes stay untouched.

-- 5. Sync GL-01 & Ledger Master resource description (non-destructive upsert)
INSERT INTO public.erp_resources (resource_code, module_code, resource_name, resource_type, parent_resource_code, display_order)
VALUES ('FIN_GL_MASTER', 'FIN', 'Chart of Accounts & Ledger Master', 'FORM', NULL, 10)
ON CONFLICT (resource_code) DO UPDATE
SET resource_name = EXCLUDED.resource_name,
    is_active = TRUE;

COMMIT;
