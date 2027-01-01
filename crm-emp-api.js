"use strict";

const { registerResource } = require("./security-registry");

const ALLOWED_ATTACHMENT_MIME = new Set([
    "application/pdf",
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp"
]);

const EMPLOYEE_STATUSES = new Set(["Active", "Inactive"]);
const CHANNEL_STATUSES = new Set(["Active", "Inactive"]);
const LEAD_SOURCE_TYPES = new Set(["Paid", "Organic", "Referral", "Direct"]);
const PAYMENT_FREQUENCIES = new Set(["Monthly", "Weekly", "Quarterly", "Yearly", "One-time"]);
const PAYMENT_STATUSES = new Set(["Pending", "Paid", "Partially Paid"]);
const PLANNING_PERIODS = new Set(["Monthly", "Weekly", "Quarterly"]);
const PLANNING_STATUSES = new Set(["Draft", "Approved", "Active", "Closed"]);

let schemaEnsured = false;
let schemaPromise = null;

function cleanStr(val, maxLen = 250) {
    if (val === undefined || val === null) return "";
    return String(val).trim().slice(0, maxLen);
}

function nullableStr(val, maxLen = 250) {
    const s = cleanStr(val, maxLen);
    return s === "" ? null : s;
}

function cleanNum(val, fallback = null) {
    if (val === undefined || val === null || val === "") return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
}

function cleanInt(val, fallback = null) {
    if (val === undefined || val === null || val === "") return fallback;
    const n = Number(val);
    return Number.isInteger(n) ? n : (Number.isFinite(n) ? Math.trunc(n) : fallback);
}

function nullableDate(val) {
    const s = cleanStr(val, 20);
    if (!s) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        throw Object.assign(new Error("INVALID DATE FORMAT (USE YYYY-MM-DD)"), { statusCode: 400 });
    }
    return s;
}

function sanitizeAttachment(raw) {
    if (!raw || typeof raw !== "object") return null;
    const name = cleanStr(raw.name, 180);
    const type = cleanStr(raw.type, 80).toLowerCase();
    const size = Number(raw.size) || 0;
    let dataUrl = null;
    if (typeof raw.dataUrl === "string" && raw.dataUrl.length > 0) {
        if (raw.dataUrl.length > 750000) {
            throw Object.assign(new Error("ATTACHMENT FILE TOO LARGE (MAX 500 KB PER FILE)"), { statusCode: 400 });
        }
        const match = raw.dataUrl.match(/^data:([a-z0-9/+.-]+);base64,/i);
        if (!match || !ALLOWED_ATTACHMENT_MIME.has(match[1].toLowerCase())) {
            throw Object.assign(new Error("INVALID ATTACHMENT FORMAT (ONLY PDF, JPG, PNG, WEBP ALLOWED)"), { statusCode: 400 });
        }
        dataUrl = raw.dataUrl;
    }
    if (!name) return null;
    return {
        name,
        type: type || "application/octet-stream",
        size: Math.max(0, Math.min(size, 5 * 1024 * 1024)),
        dataUrl
    };
}

function formatBranchCode(branch) {
    if (!branch) return "";
    if (branch.branch_code) return String(branch.branch_code);
    if (branch.branch_id) return "RJ-BR-" + String(branch.branch_id).padStart(4, "0");
    return "";
}

function formatBranchLabel(branch) {
    if (!branch) return "";
    const code = formatBranchCode(branch);
    const name = cleanStr(branch.branch_name, 140);
    const cityState = [cleanStr(branch.city, 80), cleanStr(branch.state, 80)].filter(Boolean).join(", ");
    const kind = branch.is_default ? "HEAD OFFICE" : "BRANCH";
    const statusSuffix = branch.is_active === false ? " (INACTIVE)" : "";
    return [code, name, cityState, kind].filter(Boolean).join(" | ") + statusSuffix;
}

async function ensureSchema(pool) {
    if (!pool || typeof pool.query !== "function") return;
    if (schemaEnsured) return;
    if (schemaPromise) return schemaPromise;

    schemaPromise = (async () => {
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS public.employees (
                    employee_id BIGSERIAL PRIMARY KEY,
                    company_id BIGINT NOT NULL,
                    employee_code VARCHAR(32) NOT NULL,
                    employee_name VARCHAR(180) NOT NULL,
                    mobile_number VARCHAR(30),
                    email VARCHAR(180),
                    department VARCHAR(120) NOT NULL,
                    designation VARCHAR(120),
                    assigned_branch_id BIGINT,
                    status VARCHAR(20) NOT NULL DEFAULT 'Active',
                    created_by VARCHAR(120),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_by VARCHAR(120),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    CONSTRAINT uq_employees_company_code UNIQUE (company_id, employee_code)
                );
                CREATE INDEX IF NOT EXISTS idx_employees_company_status ON public.employees (company_id, status);

                CREATE TABLE IF NOT EXISTS public.lead_channels (
                    channel_id BIGSERIAL PRIMARY KEY,
                    company_id BIGINT NOT NULL,
                    channel_code VARCHAR(32) NOT NULL,
                    channel_name VARCHAR(180) NOT NULL,
                    lead_source_type VARCHAR(40) NOT NULL DEFAULT 'Paid',
                    channel_category VARCHAR(120),
                    description TEXT,
                    status VARCHAR(20) NOT NULL DEFAULT 'Active',
                    platform_provider VARCHAR(140),
                    agency_vendor_name VARCHAR(160),
                    campaign_name VARCHAR(180),
                    platform_account_ref VARCHAR(160),
                    contact_person VARCHAR(160),
                    contact_number VARCHAR(40),
                    email VARCHAR(180),
                    target_location VARCHAR(220),
                    target_customer_type VARCHAR(140),
                    promoted_service VARCHAR(180),
                    target_market_description TEXT,
                    amount_to_be_paid NUMERIC(14,2),
                    payment_frequency VARCHAR(40) DEFAULT 'Monthly',
                    payment_terms VARCHAR(200),
                    effective_from DATE,
                    effective_to DATE,
                    payment_status VARCHAR(40) DEFAULT 'Pending',
                    payment_remarks TEXT,
                    expected_enquiries INTEGER,
                    expected_final_conversations INTEGER,
                    planning_period VARCHAR(40) DEFAULT 'Monthly',
                    target_start_date DATE,
                    target_end_date DATE,
                    responsible_employee_id BIGINT,
                    responsible_department VARCHAR(120),
                    assigned_branch_id BIGINT,
                    approved_by VARCHAR(160),
                    internal_remarks TEXT,
                    agreement_doc JSONB,
                    invoice_doc JSONB,
                    created_by VARCHAR(120),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_by VARCHAR(120),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    CONSTRAINT uq_lead_channels_company_code UNIQUE (company_id, channel_code)
                );
                CREATE INDEX IF NOT EXISTS idx_lead_channels_company_status ON public.lead_channels (company_id, status);

                CREATE TABLE IF NOT EXISTS public.lead_channel_planning_history (
                    planning_id BIGSERIAL PRIMARY KEY,
                    company_id BIGINT NOT NULL,
                    channel_id BIGINT NOT NULL REFERENCES public.lead_channels(channel_id) ON DELETE CASCADE,
                    planning_code VARCHAR(32) NOT NULL,
                    planning_month VARCHAR(40) NOT NULL,
                    planned_amount NUMERIC(14,2),
                    expected_enquiries INTEGER,
                    expected_final_conversations INTEGER,
                    planning_status VARCHAR(30) NOT NULL DEFAULT 'Draft',
                    remarks TEXT,
                    created_by VARCHAR(120),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    CONSTRAINT uq_lch_planning_company_code UNIQUE (company_id, planning_code)
                );
                CREATE INDEX IF NOT EXISTS idx_lch_planning_channel ON public.lead_channel_planning_history (company_id, channel_id, planning_id DESC);

                ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS lead_channel_id BIGINT;
                ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS received_by_employee_id BIGINT;
                ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS handled_by_employee_id BIGINT;
                ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS assigned_branch_id BIGINT;
            `);

            // Register CRM_LEAD_CHANNEL and HRA_EMPLOYEE in ERP security catalog safely
            const stdActions = [
                { code: "ENTRY", name: "Entry / Create", order: 1 },
                { code: "VIEW", name: "View / Read", order: 2 },
                { code: "EDIT", name: "Edit / Update", order: 3 }
            ];
            await registerResource(pool, {
                moduleCode: "CRM",
                moduleName: "CRM",
                moduleOrder: 2,
                resourceCode: "CRM_LEAD_CHANNEL",
                resourceName: "Lead Channel Master (LCH-01)",
                resourceType: "FORM",
                resourceOrder: 15,
                actions: stdActions
            }).catch(() => {});

            await registerResource(pool, {
                moduleCode: "HRA",
                moduleName: "HR & Administration",
                moduleOrder: 7,
                resourceCode: "HRA_EMPLOYEE",
                resourceName: "Employee Master (EMP-01)",
                resourceType: "FORM",
                resourceOrder: 10,
                actions: stdActions
            }).catch(() => {});

            schemaEnsured = true;
        } catch (err) {
            schemaPromise = null;
            console.error("CRM/EMP SCHEMA ENSURE WARNING:", err.message);
        }
    })();

    return schemaPromise;
}

async function handleRequest(ctx) {
    const {
        req, res, urlPath, user, session, pool,
        readBody, sendJson, deny, hasCompanyAccess, securityEngine
    } = ctx;

    const matchPrefix = (
        urlPath === "/api/employees" ||
        urlPath.startsWith("/api/employees/") ||
        urlPath === "/api/lead-channels" ||
        urlPath.startsWith("/api/lead-channels/") ||
        urlPath === "/api/crm/assignment-branches"
    );
    if (!matchPrefix) return false;

    if (!session || session.mode !== "admin" || !user) {
        return deny(res, 401, "SESSION EXPIRED. PLEASE SIGN IN AGAIN.");
    }
    const cid = Number(session.companyId);
    if (!cid || !await hasCompanyAccess(user, cid)) {
        return deny(res, 403, "COMPANY ACCESS DENIED");
    }

    await ensureSchema(pool);

    const canDo = async (resource, action) => {
        if (user.is_super_admin) return true;
        try {
            return await securityEngine.checkPermission(pool, user.user_id, cid, resource, action);
        } catch {
            return false;
        }
    };

    const canReadAssignmentData = async (primaryResource) => {
        if (await canDo(primaryResource, "VIEW")) return true;
        if (await canDo("OPS_ENQUIRY", "VIEW") || await canDo("OPS_ENQUIRY", "ENTRY") || await canDo("OPS_ENQUIRY", "EDIT")) return true;
        if (await canDo("CRM_LEAD_CHANNEL", "VIEW") || await canDo("CRM_LEAD_CHANNEL", "ENTRY") || await canDo("CRM_LEAD_CHANNEL", "EDIT")) return true;
        return false;
    };

    const actorName = cleanStr(user.full_name || user.username || String(user.user_id), 120);
    const params = new URL(req.url, "http://localhost").searchParams;

    // ---------------------------------------------------------
    // 1. ASSIGNMENT BRANCHES (EXISTING BRANCH MASTER)
    // ---------------------------------------------------------
    if (req.method === "GET" && urlPath === "/api/crm/assignment-branches") {
        const includeId = Number(params.get("includeId")) || 0;
        const statusFilter = cleanStr(params.get("status"), 20).toLowerCase();
        const r = await pool.query(
            `SELECT branch_id, branch_code, branch_name, city, state, is_default, is_active
             FROM public.branch_master
             WHERE company_id = $1
               AND (
                   $2 = 'all'
                   OR ($2 = 'inactive' AND is_active = FALSE)
                   OR ($2 <> 'inactive' AND (is_active = TRUE OR branch_id = $3))
               )
             ORDER BY is_default DESC, branch_name ASC`,
            [cid, statusFilter || "active", includeId]
        );
        const branches = r.rows.map(b => ({
            ...b,
            branch_code: formatBranchCode(b),
            display_label: formatBranchLabel(b)
        }));
        return sendJson(res, 200, { success: true, branches });
    }

    // ---------------------------------------------------------
    // 2. EMPLOYEE MASTER (EMP-01)
    // ---------------------------------------------------------
    if (req.method === "GET" && urlPath === "/api/employees") {
        if (!await canReadAssignmentData("HRA_EMPLOYEE")) {
            return deny(res, 403, "EMPLOYEE VIEW ACCESS DENIED");
        }
        const q = cleanStr(params.get("q"), 100).toLowerCase();
        const statusFilter = cleanStr(params.get("status"), 20);
        const includeId = Number(params.get("includeId")) || 0;

        const r = await pool.query(
            `SELECT e.*,
                    b.branch_code, b.branch_name, b.city AS branch_city,
                    b.state AS branch_state, b.is_default AS branch_is_default, b.is_active AS branch_is_active
             FROM public.employees e
             LEFT JOIN public.branch_master b
               ON b.company_id = e.company_id AND b.branch_id = e.assigned_branch_id
             WHERE e.company_id = $1
               AND (
                   $2 = ''
                   OR strpos(lower(
                       coalesce(e.employee_code, '') || ' ' ||
                       coalesce(e.employee_name, '') || ' ' ||
                       coalesce(e.department, '') || ' ' ||
                       coalesce(e.designation, '') || ' ' ||
                       coalesce(e.mobile_number, '') || ' ' ||
                       coalesce(e.email, '') || ' ' ||
                       coalesce(b.branch_name, '')
                   ), $2) > 0
               )
               AND (
                   $3 = '' OR lower($3) = 'all'
                   OR lower(coalesce(e.status, 'Active')) = lower($3)
                   OR ($4 > 0 AND e.employee_id = $4)
               )
             ORDER BY (lower(coalesce(e.status, 'Active')) = 'active') DESC, e.employee_id ASC`,
            [cid, q, statusFilter, includeId]
        );
        const employees = r.rows.map(row => ({
            ...row,
            assigned_branch_label: row.assigned_branch_id
                ? formatBranchLabel({
                    branch_id: row.assigned_branch_id,
                    branch_code: row.branch_code,
                    branch_name: row.branch_name,
                    city: row.branch_city,
                    state: row.branch_state,
                    is_default: row.branch_is_default,
                    is_active: row.branch_is_active
                })
                : ""
        }));
        return sendJson(res, 200, { success: true, employees });
    }

    const empGetMatch = urlPath.match(/^\/api\/employees\/(\d+)$/);
    if (req.method === "GET" && empGetMatch) {
        if (!await canReadAssignmentData("HRA_EMPLOYEE")) {
            return deny(res, 403, "EMPLOYEE VIEW ACCESS DENIED");
        }
        const empId = Number(empGetMatch[1]);
        const r = await pool.query(
            `SELECT e.*,
                    b.branch_code, b.branch_name, b.city AS branch_city,
                    b.state AS branch_state, b.is_default AS branch_is_default, b.is_active AS branch_is_active
             FROM public.employees e
             LEFT JOIN public.branch_master b
               ON b.company_id = e.company_id AND b.branch_id = e.assigned_branch_id
             WHERE e.company_id = $1 AND e.employee_id = $2`,
            [cid, empId]
        );
        if (!r.rowCount) return deny(res, 404, "EMPLOYEE NOT FOUND");
        const row = r.rows[0];
        return sendJson(res, 200, {
            success: true,
            employee: {
                ...row,
                assigned_branch_label: row.assigned_branch_id
                    ? formatBranchLabel({
                        branch_id: row.assigned_branch_id,
                        branch_code: row.branch_code,
                        branch_name: row.branch_name,
                        city: row.branch_city,
                        state: row.branch_state,
                        is_default: row.branch_is_default,
                        is_active: row.branch_is_active
                    })
                    : ""
            }
        });
    }

    if (req.method === "POST" && urlPath === "/api/employees/save") {
        const d = await readBody(req, 128 * 1024);
        if (!d || typeof d !== "object" || Array.isArray(d)) return deny(res, 400, "INVALID REQUEST BODY");

        const isEdit = Boolean(d.employee_id);
        if (!user.is_super_admin && !await canDo("HRA_EMPLOYEE", isEdit ? "EDIT" : "ENTRY")) {
            return deny(res, 403, isEdit ? "EMPLOYEE EDIT ACCESS DENIED" : "EMPLOYEE CREATE ACCESS DENIED");
        }

        const empName = cleanStr(d.employee_name, 180);
        const department = cleanStr(d.department, 120);
        const status = cleanStr(d.status, 20) || "Active";
        const branchIdInput = d.assigned_branch_id === "" || d.assigned_branch_id == null ? null : Number(d.assigned_branch_id);

        if (!empName) return deny(res, 400, "EMPLOYEE NAME IS REQUIRED");
        if (!department) return deny(res, 400, "DEPARTMENT IS REQUIRED");
        if (!EMPLOYEE_STATUSES.has(status)) return deny(res, 400, "INVALID EMPLOYEE STATUS");
        if (branchIdInput !== null && (!Number.isSafeInteger(branchIdInput) || branchIdInput < 1)) {
            return deny(res, 400, "INVALID ASSIGNED BRANCH");
        }

        const mobile = nullableStr(d.mobile_number, 30);
        if (mobile && !/^\+?[0-9() -]{7,20}$/.test(mobile)) {
            return deny(res, 400, "INVALID MOBILE NUMBER");
        }
        const email = nullableStr(d.email, 180);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return deny(res, 400, "INVALID EMAIL ADDRESS");
        }

        const db = await pool.connect();
        try {
            await db.query("BEGIN");
            await db.query("SELECT pg_advisory_xact_lock($1::int, $2::int)", [71405, cid]);

            let br;
            if (branchIdInput !== null) {
                br = await db.query(
                    `SELECT branch_id, branch_code, branch_name, city, state, is_default, is_active
                     FROM public.branch_master
                     WHERE company_id = $1 AND branch_id = $2`,
                    [cid, branchIdInput]
                );
            } else {
                const fallbackId = session?.branchId ? Number(session.branchId) : 0;
                br = await db.query(
                    `SELECT branch_id, branch_code, branch_name, city, state, is_default, is_active
                     FROM public.branch_master
                     WHERE company_id = $1 AND is_active = TRUE
                     ORDER BY (branch_id = $2) DESC, is_default DESC, branch_id ASC
                     LIMIT 1`,
                    [cid, fallbackId]
                );
            }
            if (!br.rowCount) {
                await db.query("ROLLBACK");
                return deny(res, 404, "SELECTED BRANCH NOT FOUND IN BRANCH MASTER");
            }
            const branchId = br.rows[0].branch_id;

            let existing = null;
            if (isEdit) {
                const empId = Number(d.employee_id);
                if (!Number.isSafeInteger(empId) || empId < 1) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INVALID EMPLOYEE ID");
                }
                const exRes = await db.query(
                    "SELECT * FROM public.employees WHERE company_id = $1 AND employee_id = $2",
                    [cid, empId]
                );
                if (!exRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "EMPLOYEE NOT FOUND");
                }
                existing = exRes.rows[0];
            }

            if (!br.rows[0].is_active && (!existing || Number(existing.assigned_branch_id) !== branchId)) {
                await db.query("ROLLBACK");
                return deny(res, 400, "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED");
            }

            let saved;
            if (isEdit) {
                const upd = await db.query(
                    `UPDATE public.employees SET
                        employee_name = $3,
                        mobile_number = $4,
                        email = $5,
                        department = $6,
                        designation = $7,
                        assigned_branch_id = $8,
                        status = $9,
                        updated_by = $10,
                        updated_at = NOW()
                     WHERE company_id = $1 AND employee_id = $2
                     RETURNING *`,
                    [
                        cid, Number(d.employee_id),
                        empName, mobile, email, department,
                        nullableStr(d.designation, 120),
                        branchId, status, actorName
                    ]
                );
                saved = upd.rows[0];
            } else {
                const yr = new Date().getFullYear();
                const seqRes = await db.query(
                    `SELECT COALESCE(MAX(NULLIF((regexp_match(employee_code, '([0-9]+)$'))[1], '')::bigint), 0) + 1 AS next_seq
                     FROM public.employees WHERE company_id = $1 AND employee_code LIKE $2`,
                    [cid, `EMP-${yr}-%`]
                );
                const nextSeq = Number(seqRes.rows[0]?.next_seq || 1);
                const empCode = `EMP-${yr}-${String(nextSeq).padStart(4, "0")}`;
                const ins = await db.query(
                    `INSERT INTO public.employees (
                        company_id, employee_code, employee_name, mobile_number, email,
                        department, designation, assigned_branch_id, status,
                        created_by, updated_by
                     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
                     RETURNING *`,
                    [
                        cid, empCode, empName, mobile, email,
                        department, nullableStr(d.designation, 120),
                        branchId, status, actorName
                    ]
                );
                saved = ins.rows[0];
            }

            await db.query("COMMIT");
            return sendJson(res, isEdit ? 200 : 201, {
                success: true,
                employee: {
                    ...saved,
                    branch_code: br.rows[0].branch_code,
                    branch_name: br.rows[0].branch_name,
                    branch_city: br.rows[0].city,
                    branch_state: br.rows[0].state,
                    branch_is_default: br.rows[0].is_default,
                    branch_is_active: br.rows[0].is_active,
                    assigned_branch_label: formatBranchLabel(br.rows[0])
                }
            });
        } catch (err) {
            try { await db.query("ROLLBACK"); } catch {}
            return deny(res, err.statusCode || 500, err.statusCode ? err.message : (err.message || "EMPLOYEE SAVE FAILED"));
        } finally {
            db.release();
        }
    }

    if (req.method === "POST" && urlPath === "/api/employees/toggle-status") {
        if (!user.is_super_admin && !await canDo("HRA_EMPLOYEE", "EDIT")) {
            return deny(res, 403, "EMPLOYEE STATUS EDIT ACCESS DENIED");
        }
        const d = await readBody(req, 32 * 1024);
        const empId = Number(d?.employee_id);
        if (!Number.isSafeInteger(empId) || empId < 1) return deny(res, 400, "INVALID EMPLOYEE ID");
        const targetStatus = cleanStr(d?.status, 20);
        if (targetStatus && !EMPLOYEE_STATUSES.has(targetStatus)) return deny(res, 400, "INVALID STATUS");

        const r = await pool.query(
            `UPDATE public.employees
             SET status = CASE
                     WHEN $3 <> '' THEN $3
                     WHEN lower(coalesce(status, 'Active')) = 'active' THEN 'Inactive'
                     ELSE 'Active'
                 END,
                 updated_by = $4,
                 updated_at = NOW()
             WHERE company_id = $1 AND employee_id = $2
             RETURNING *`,
            [cid, empId, targetStatus, actorName]
        );
        if (!r.rowCount) return deny(res, 404, "EMPLOYEE NOT FOUND");
        return sendJson(res, 200, { success: true, employee: r.rows[0] });
    }

    if (req.method === "POST" && urlPath === "/api/employees/bulk-delete") {
        if (!user.is_super_admin && !await canDo("HRA_EMPLOYEE", "EDIT")) {
            return deny(res, 403, "EMPLOYEE DELETE ACCESS DENIED");
        }
        const d = await readBody(req, 8 * 1024 * 1024);
        const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "NO EMPLOYEE IDS PROVIDED");
        let deletedCount = 0;
        for (let i = 0; i < ids.length; i += 500) {
            const batch = ids.slice(i, i + 500);
            const r = await pool.query(
                `UPDATE public.employees
                 SET status = 'Inactive', updated_by = $3, updated_at = NOW()
                 WHERE company_id = $1 AND employee_id = ANY($2::bigint[])
                 RETURNING employee_id`,
                [cid, batch, actorName]
            );
            deletedCount += r.rowCount;
        }
        return sendJson(res, 200, { success: true, deletedCount, skipped: [], message: `Deactivated ${deletedCount} employee(s).` });
    }

    // ---------------------------------------------------------
    // 3. CRM — LEAD CHANNEL MASTER (LCH-01)
    // ---------------------------------------------------------
    if (req.method === "GET" && urlPath === "/api/lead-channels") {
        if (!await canReadAssignmentData("CRM_LEAD_CHANNEL")) {
            return deny(res, 403, "LEAD CHANNEL VIEW ACCESS DENIED");
        }
        const q = cleanStr(params.get("q"), 120).toLowerCase();
        const statusFilter = cleanStr(params.get("status"), 20);
        const includeId = Number(params.get("includeId")) || 0;

        const r = await pool.query(
            `SELECT lc.*,
                    emp.employee_code AS responsible_employee_code,
                    emp.employee_name AS responsible_employee_name,
                    emp.department AS responsible_employee_department,
                    emp.status AS responsible_employee_status,
                    b.branch_code, b.branch_name, b.city AS branch_city,
                    b.state AS branch_state, b.is_default AS branch_is_default, b.is_active AS branch_is_active,
                    (SELECT COUNT(*)::int FROM public.lead_channel_planning_history p WHERE p.company_id = lc.company_id AND p.channel_id = lc.channel_id) AS planning_count
             FROM public.lead_channels lc
             LEFT JOIN public.employees emp
               ON emp.company_id = lc.company_id AND emp.employee_id = lc.responsible_employee_id
             LEFT JOIN public.branch_master b
               ON b.company_id = lc.company_id AND b.branch_id = lc.assigned_branch_id
             WHERE lc.company_id = $1
               AND (
                   $2 = ''
                   OR strpos(lower(
                       coalesce(lc.channel_code, '') || ' ' ||
                       coalesce(lc.channel_name, '') || ' ' ||
                       coalesce(lc.lead_source_type, '') || ' ' ||
                       coalesce(lc.channel_category, '') || ' ' ||
                       coalesce(lc.platform_provider, '') || ' ' ||
                       coalesce(lc.campaign_name, '') || ' ' ||
                       coalesce(emp.employee_name, '') || ' ' ||
                       coalesce(b.branch_name, '')
                   ), $2) > 0
               )
               AND (
                   $3 = '' OR lower($3) = 'all'
                   OR lower(coalesce(lc.status, 'Active')) = lower($3)
                   OR ($4 > 0 AND lc.channel_id = $4)
               )
             ORDER BY (lower(coalesce(lc.status, 'Active')) = 'active') DESC, lc.channel_id DESC`,
            [cid, q, statusFilter, includeId]
        );
        const channels = r.rows.map(row => ({
            ...row,
            assigned_branch_label: row.assigned_branch_id
                ? formatBranchLabel({
                    branch_id: row.assigned_branch_id,
                    branch_code: row.branch_code,
                    branch_name: row.branch_name,
                    city: row.branch_city,
                    state: row.branch_state,
                    is_default: row.branch_is_default,
                    is_active: row.branch_is_active
                })
                : ""
        }));
        return sendJson(res, 200, { success: true, channels });
    }

    const lchGetMatch = urlPath.match(/^\/api\/lead-channels\/(\d+)$/);
    if (req.method === "GET" && lchGetMatch) {
        if (!await canReadAssignmentData("CRM_LEAD_CHANNEL")) {
            return deny(res, 403, "LEAD CHANNEL VIEW ACCESS DENIED");
        }
        const channelId = Number(lchGetMatch[1]);
        const r = await pool.query(
            `SELECT lc.*,
                    emp.employee_code AS responsible_employee_code,
                    emp.employee_name AS responsible_employee_name,
                    emp.department AS responsible_employee_department,
                    emp.status AS responsible_employee_status,
                    b.branch_code, b.branch_name, b.city AS branch_city,
                    b.state AS branch_state, b.is_default AS branch_is_default, b.is_active AS branch_is_active
             FROM public.lead_channels lc
             LEFT JOIN public.employees emp
               ON emp.company_id = lc.company_id AND emp.employee_id = lc.responsible_employee_id
             LEFT JOIN public.branch_master b
               ON b.company_id = lc.company_id AND b.branch_id = lc.assigned_branch_id
             WHERE lc.company_id = $1 AND lc.channel_id = $2`,
            [cid, channelId]
        );
        if (!r.rowCount) return deny(res, 404, "LEAD CHANNEL NOT FOUND");
        const histRes = await pool.query(
            `SELECT * FROM public.lead_channel_planning_history
             WHERE company_id = $1 AND channel_id = $2
             ORDER BY planning_month DESC, planning_id DESC`,
            [cid, channelId]
        );
        const row = r.rows[0];
        return sendJson(res, 200, {
            success: true,
            channel: {
                ...row,
                assigned_branch_label: row.assigned_branch_id
                    ? formatBranchLabel({
                        branch_id: row.assigned_branch_id,
                        branch_code: row.branch_code,
                        branch_name: row.branch_name,
                        city: row.branch_city,
                        state: row.branch_state,
                        is_default: row.branch_is_default,
                        is_active: row.branch_is_active
                    })
                    : ""
            },
            planningHistory: histRes.rows
        });
    }

    if (req.method === "POST" && urlPath === "/api/lead-channels/save") {
        const d = await readBody(req, 2 * 1024 * 1024);
        if (!d || typeof d !== "object" || Array.isArray(d)) return deny(res, 400, "INVALID REQUEST BODY");

        const isEdit = Boolean(d.channel_id);
        if (!await canDo("CRM_LEAD_CHANNEL", isEdit ? "EDIT" : "ENTRY")) {
            return deny(res, 403, isEdit ? "LEAD CHANNEL EDIT ACCESS DENIED" : "LEAD CHANNEL CREATE ACCESS DENIED");
        }

        const channelName = cleanStr(d.channel_name, 180);
        if (!channelName) return deny(res, 400, "CHANNEL NAME IS REQUIRED");

        const sourceType = cleanStr(d.lead_source_type, 40) || "Paid";
        if (!LEAD_SOURCE_TYPES.has(sourceType)) return deny(res, 400, "INVALID LEAD SOURCE TYPE");

        const status = cleanStr(d.status, 20) || "Active";
        if (!CHANNEL_STATUSES.has(status)) return deny(res, 400, "INVALID CHANNEL STATUS");

        const paymentFreq = cleanStr(d.payment_frequency, 40) || "Monthly";
        if (!PAYMENT_FREQUENCIES.has(paymentFreq)) return deny(res, 400, "INVALID PAYMENT FREQUENCY");

        const paymentStatus = cleanStr(d.payment_status, 40) || "Pending";
        if (!PAYMENT_STATUSES.has(paymentStatus)) return deny(res, 400, "INVALID PAYMENT STATUS");

        const planningPeriod = cleanStr(d.planning_period, 40) || "Monthly";
        if (!PLANNING_PERIODS.has(planningPeriod)) return deny(res, 400, "INVALID PLANNING PERIOD");

        const amountToBePaid = cleanNum(d.amount_to_be_paid, null);
        const expectedEnquiries = cleanInt(d.expected_enquiries, null);
        const expectedFinalConvs = cleanInt(d.expected_final_conversations, null);
        for (const num of [amountToBePaid, expectedEnquiries, expectedFinalConvs]) {
            if (num !== null && num < 0) return deny(res, 400, "NUMERIC PLANNING VALUES CANNOT BE NEGATIVE");
        }

        const effFrom = nullableDate(d.effective_from);
        const effTo = nullableDate(d.effective_to);
        const targetStart = nullableDate(d.target_start_date);
        const targetEnd = nullableDate(d.target_end_date);

        const respEmpId = d.responsible_employee_id === "" || d.responsible_employee_id == null ? null : Number(d.responsible_employee_id);
        const branchId = d.assigned_branch_id === "" || d.assigned_branch_id == null ? null : Number(d.assigned_branch_id);

        const agreementDoc = sanitizeAttachment(d.agreement_doc);
        const invoiceDoc = sanitizeAttachment(d.invoice_doc);

        const db = await pool.connect();
        try {
            await db.query("BEGIN");
            await db.query("SELECT pg_advisory_xact_lock($1::int, $2::int)", [71406, cid]);

            let existing = null;
            if (isEdit) {
                const channelId = Number(d.channel_id);
                if (!Number.isSafeInteger(channelId) || channelId < 1) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INVALID CHANNEL ID");
                }
                const exRes = await db.query(
                    "SELECT * FROM public.lead_channels WHERE company_id = $1 AND channel_id = $2",
                    [cid, channelId]
                );
                if (!exRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "LEAD CHANNEL NOT FOUND");
                }
                existing = exRes.rows[0];
            }

            let respDept = nullableStr(d.responsible_department, 120);
            if (respEmpId !== null) {
                if (!Number.isSafeInteger(respEmpId) || respEmpId < 1) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INVALID RESPONSIBLE EMPLOYEE");
                }
                const empRes = await db.query(
                    "SELECT employee_id, department, status FROM public.employees WHERE company_id = $1 AND employee_id = $2",
                    [cid, respEmpId]
                );
                if (!empRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "RESPONSIBLE EMPLOYEE NOT FOUND IN EMPLOYEE MASTER");
                }
                const emp = empRes.rows[0];
                if (String(emp.status).toLowerCase() !== "active" && (!existing || Number(existing.responsible_employee_id) !== respEmpId)) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED");
                }
                respDept = emp.department;
            } else {
                respDept = null;
            }

            let finalBranchId = branchId;
            let resolvedBrRow = null;
            if (branchId !== null) {
                if (!Number.isSafeInteger(branchId) || branchId < 1) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INVALID ASSIGNED BRANCH");
                }
                const brRes = await db.query(
                    "SELECT branch_id, branch_code, branch_name, city, state, is_default, is_active FROM public.branch_master WHERE company_id = $1 AND branch_id = $2",
                    [cid, branchId]
                );
                if (!brRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "ASSIGNED BRANCH NOT FOUND IN BRANCH MASTER");
                }
                if (!brRes.rows[0].is_active && (!existing || Number(existing.assigned_branch_id) !== branchId)) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED");
                }
                resolvedBrRow = brRes.rows[0];
            } else {
                const fallbackId = session?.branchId ? Number(session.branchId) : 0;
                const defBr = await db.query(
                    `SELECT branch_id, branch_code, branch_name, city, state, is_default, is_active
                     FROM public.branch_master
                     WHERE company_id = $1 AND is_active = TRUE
                     ORDER BY (branch_id = $2) DESC, is_default DESC, branch_id ASC
                     LIMIT 1`,
                    [cid, fallbackId]
                );
                if (defBr.rowCount) {
                    resolvedBrRow = defBr.rows[0];
                    finalBranchId = resolvedBrRow.branch_id;
                }
            }

            let saved;
            if (isEdit) {
                const upd = await db.query(
                    `UPDATE public.lead_channels SET
                        channel_name = $3, lead_source_type = $4, channel_category = $5, description = $6, status = $7,
                        platform_provider = $8, agency_vendor_name = $9, campaign_name = $10, platform_account_ref = $11,
                        contact_person = $12, contact_number = $13, email = $14,
                        target_location = $15, target_customer_type = $16, promoted_service = $17, target_market_description = $18,
                        amount_to_be_paid = $19, payment_frequency = $20, payment_terms = $21, effective_from = $22, effective_to = $23,
                        payment_status = $24, payment_remarks = $25,
                        expected_enquiries = $26, expected_final_conversations = $27, planning_period = $28, target_start_date = $29, target_end_date = $30,
                        responsible_employee_id = $31, responsible_department = $32, assigned_branch_id = $33, approved_by = $34, internal_remarks = $35,
                        agreement_doc = $36::jsonb, invoice_doc = $37::jsonb,
                        updated_by = $38, updated_at = NOW()
                     WHERE company_id = $1 AND channel_id = $2
                     RETURNING *`,
                    [
                        cid, Number(d.channel_id),
                        channelName, sourceType, nullableStr(d.channel_category, 120), nullableStr(d.description, 1000), status,
                        nullableStr(d.platform_provider, 140), nullableStr(d.agency_vendor_name, 160), nullableStr(d.campaign_name, 180), nullableStr(d.platform_account_ref, 160),
                        nullableStr(d.contact_person, 160), nullableStr(d.contact_number, 40), nullableStr(d.email, 180),
                        nullableStr(d.target_location, 220), nullableStr(d.target_customer_type, 140), nullableStr(d.promoted_service, 180), nullableStr(d.target_market_description, 1000),
                        amountToBePaid, paymentFreq, nullableStr(d.payment_terms, 200), effFrom, effTo,
                        paymentStatus, nullableStr(d.payment_remarks, 600),
                        expectedEnquiries, expectedFinalConvs, planningPeriod, targetStart, targetEnd,
                        respEmpId, respDept, finalBranchId, nullableStr(d.approved_by, 160), nullableStr(d.internal_remarks, 1000),
                        agreementDoc ? JSON.stringify(agreementDoc) : null,
                        invoiceDoc ? JSON.stringify(invoiceDoc) : null,
                        actorName
                    ]
                );
                saved = upd.rows[0];
            } else {
                const yr = new Date().getFullYear();
                const seqRes = await db.query(
                    `SELECT COALESCE(MAX(NULLIF((regexp_match(channel_code, '([0-9]+)$'))[1], '')::bigint), 0) + 1 AS next_seq
                     FROM public.lead_channels WHERE company_id = $1 AND channel_code LIKE $2`,
                    [cid, `LCH-${yr}-%`]
                );
                const nextSeq = Number(seqRes.rows[0]?.next_seq || 1);
                const channelCode = `LCH-${yr}-${String(nextSeq).padStart(4, "0")}`;
                const ins = await db.query(
                    `INSERT INTO public.lead_channels (
                        company_id, channel_code, channel_name, lead_source_type, channel_category, description, status,
                        platform_provider, agency_vendor_name, campaign_name, platform_account_ref, contact_person, contact_number, email,
                        target_location, target_customer_type, promoted_service, target_market_description,
                        amount_to_be_paid, payment_frequency, payment_terms, effective_from, effective_to, payment_status, payment_remarks,
                        expected_enquiries, expected_final_conversations, planning_period, target_start_date, target_end_date,
                        responsible_employee_id, responsible_department, assigned_branch_id, approved_by, internal_remarks,
                        agreement_doc, invoice_doc, created_by, updated_by
                     ) VALUES (
                        $1,$2,$3,$4,$5,$6,$7,
                        $8,$9,$10,$11,$12,$13,$14,
                        $15,$16,$17,$18,
                        $19,$20,$21,$22,$23,$24,$25,
                        $26,$27,$28,$29,$30,
                        $31,$32,$33,$34,$35,
                        $36::jsonb,$37::jsonb,$38,$38
                     ) RETURNING *`,
                    [
                        cid, channelCode, channelName, sourceType, nullableStr(d.channel_category, 120), nullableStr(d.description, 1000), status,
                        nullableStr(d.platform_provider, 140), nullableStr(d.agency_vendor_name, 160), nullableStr(d.campaign_name, 180), nullableStr(d.platform_account_ref, 160),
                        nullableStr(d.contact_person, 160), nullableStr(d.contact_number, 40), nullableStr(d.email, 180),
                        nullableStr(d.target_location, 220), nullableStr(d.target_customer_type, 140), nullableStr(d.promoted_service, 180), nullableStr(d.target_market_description, 1000),
                        amountToBePaid, paymentFreq, nullableStr(d.payment_terms, 200), effFrom, effTo,
                        paymentStatus, nullableStr(d.payment_remarks, 600),
                        expectedEnquiries, expectedFinalConvs, planningPeriod, targetStart, targetEnd,
                        respEmpId, respDept, finalBranchId, nullableStr(d.approved_by, 160), nullableStr(d.internal_remarks, 1000),
                        agreementDoc ? JSON.stringify(agreementDoc) : null,
                        invoiceDoc ? JSON.stringify(invoiceDoc) : null,
                        actorName
                    ]
                );
                saved = ins.rows[0];
            }

            await db.query("COMMIT");
            return sendJson(res, isEdit ? 200 : 201, {
                success: true,
                channel: {
                    ...saved,
                    branch_code: resolvedBrRow?.branch_code || null,
                    branch_name: resolvedBrRow?.branch_name || null,
                    assigned_branch_label: resolvedBrRow ? formatBranchLabel(resolvedBrRow) : ""
                }
            });
        } catch (err) {
            try { await db.query("ROLLBACK"); } catch {}
            return deny(res, err.statusCode || 500, err.statusCode ? err.message : (err.message || "LEAD CHANNEL SAVE FAILED"));
        } finally {
            db.release();
        }
    }

    // Add Monthly Planning History Record (append-only history: never overwrites previous months)
    const lchPlanMatch = urlPath.match(/^\/api\/lead-channels\/(\d+)\/planning$/);
    if (req.method === "POST" && lchPlanMatch) {
        if (!await canDo("CRM_LEAD_CHANNEL", "EDIT") && !await canDo("CRM_LEAD_CHANNEL", "ENTRY")) {
            return deny(res, 403, "LEAD CHANNEL PLANNING ACCESS DENIED");
        }
        const channelId = Number(lchPlanMatch[1]);
        const d = await readBody(req, 64 * 1024);
        if (!d || typeof d !== "object" || Array.isArray(d)) return deny(res, 400, "INVALID REQUEST BODY");

        const planningMonth = cleanStr(d.planning_month, 40);
        if (!planningMonth) return deny(res, 400, "PLANNING MONTH IS REQUIRED");

        const plannedAmount = cleanNum(d.planned_amount, null);
        const expectedEnq = cleanInt(d.expected_enquiries, null);
        const expectedConvs = cleanInt(d.expected_final_conversations, null);
        for (const n of [plannedAmount, expectedEnq, expectedConvs]) {
            if (n !== null && n < 0) return deny(res, 400, "PLANNING VALUES CANNOT BE NEGATIVE");
        }

        const planningStatus = cleanStr(d.planning_status, 30) || "Draft";
        if (!PLANNING_STATUSES.has(planningStatus)) return deny(res, 400, "INVALID PLANNING STATUS");

        const db = await pool.connect();
        try {
            await db.query("BEGIN");
            await db.query("SELECT pg_advisory_xact_lock($1::int, $2::int)", [71407, cid]);

            const chCheck = await db.query(
                "SELECT channel_id FROM public.lead_channels WHERE company_id = $1 AND channel_id = $2",
                [cid, channelId]
            );
            if (!chCheck.rowCount) {
                await db.query("ROLLBACK");
                return deny(res, 404, "LEAD CHANNEL NOT FOUND");
            }

            if (d.planning_id && d.status_only) {
                const pid = Number(d.planning_id);
                const upd = await db.query(
                    `UPDATE public.lead_channel_planning_history
                     SET planning_status = $4
                     WHERE company_id = $1 AND channel_id = $2 AND planning_id = $3
                     RETURNING *`,
                    [cid, channelId, pid, planningStatus]
                );
                if (!upd.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "PLANNING RECORD NOT FOUND");
                }
                await db.query("COMMIT");
                return sendJson(res, 200, { success: true, planningRecord: upd.rows[0] });
            }

            const yr = new Date().getFullYear();
            const seqRes = await db.query(
                `SELECT COALESCE(MAX(NULLIF((regexp_match(planning_code, '([0-9]+)$'))[1], '')::bigint), 0) + 1 AS next_seq
                 FROM public.lead_channel_planning_history WHERE company_id = $1 AND planning_code LIKE $2`,
                [cid, `PLN-${yr}-%`]
            );
            const nextSeq = Number(seqRes.rows[0]?.next_seq || 1);
            const planningCode = `PLN-${yr}-${String(nextSeq).padStart(4, "0")}`;

            const ins = await db.query(
                `INSERT INTO public.lead_channel_planning_history (
                    company_id, channel_id, planning_code, planning_month,
                    planned_amount, expected_enquiries, expected_final_conversations,
                    planning_status, remarks, created_by
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
                 RETURNING *`,
                [
                    cid, channelId, planningCode, planningMonth,
                    plannedAmount, expectedEnq, expectedConvs,
                    planningStatus, nullableStr(d.remarks, 500), actorName
                ]
            );

            await db.query("COMMIT");
            return sendJson(res, 201, { success: true, planningRecord: ins.rows[0] });
        } catch (err) {
            try { await db.query("ROLLBACK"); } catch {}
            return deny(res, err.statusCode || 500, err.statusCode ? err.message : (err.message || "PLANNING RECORD SAVE FAILED"));
        } finally {
            db.release();
        }
    }

    return false;
}

module.exports = {
    ensureSchema,
    handleRequest,
    formatBranchLabel,
    formatBranchCode
};
