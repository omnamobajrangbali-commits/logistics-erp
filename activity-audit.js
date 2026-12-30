"use strict";

const crypto = require("node:crypto");
const ExcelJS = require("exceljs");

const MAX_MEMORY_ROWS = 600;
const memoryLog = [];
let memorySeq = 1;
let schemaReady = false;
let schemaPromise = null;

const SENSITIVE_KEY_RE = /(password|passwd|pwd|totp|backup[_-]?code|cookie|token|session|authorization|api[_-]?key|secret|challenge|private[_-]?key|credential|password_hash|salt)/i;
const IGNORED_DIFF_KEYS = new Set(["csrf", "tcode_command", "_csrf", "timestamp", "ts"]);

const ALLOWED_CATEGORIES = new Set(["AUTH", "FORM_ACTION", "EXCEL_IO", "APPROVAL", "EXPORT", "SECURITY", "NAVIGATION"]);
const ALLOWED_EVENT_TYPES = new Set([
    "LOGIN_SUCCESS", "LOGIN_FAILED", "LOGOUT", "FORM_OPEN",
    "CREATE", "UPDATE", "DELETE", "BULK_DELETE", "STATUS_CHANGE",
    "EXCEL_IMPORT", "EXCEL_EXPORT", "APPROVE", "REJECT"
]);

function safeSessionId(tokenOrHash) {
    if (!tokenOrHash) return null;
    const raw = String(tokenOrHash);
    if (/^[a-f0-9]{64}$/i.test(raw)) return raw.slice(0, 24);
    return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 24);
}

function getClientIp(req) {
    const fwd = String(req?.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
    const raw = fwd || String(req?.socket?.remoteAddress || "").trim();
    return raw.slice(0, 64) || null;
}

function getUserAgent(req) {
    return String(req?.headers?.["user-agent"] || "").trim().slice(0, 240) || null;
}

function isSensitiveKey(key) {
    return SENSITIVE_KEY_RE.test(String(key || ""));
}

function sanitizeValue(value, depth = 0) {
    if (value === null || value === undefined) return value;
    if (typeof value === "boolean" || typeof value === "number") {
        return Number.isFinite(value) || typeof value === "boolean" ? value : null;
    }
    if (typeof value === "string") {
        return value.length > 360 ? value.slice(0, 360) + "…" : value;
    }
    if (value instanceof Date) return value.toISOString();
    if (depth >= 3) return "[Object]";
    if (Array.isArray(value)) {
        const sliced = value.slice(0, 20).map(item => sanitizeValue(item, depth + 1));
        if (value.length > 20) sliced.push(`…(+${value.length - 20} more)`);
        return sliced;
    }
    if (typeof value === "object") {
        const out = {};
        let count = 0;
        for (const [k, v] of Object.entries(value)) {
            if (isSensitiveKey(k) || IGNORED_DIFF_KEYS.has(k)) continue;
            if (count >= 40) {
                out["…"] = "truncated";
                break;
            }
            out[k] = sanitizeValue(v, depth + 1);
            count++;
        }
        return out;
    }
    return String(value).slice(0, 200);
}

function sanitizeChangedFields(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const out = {};
    let count = 0;
    for (const [key, val] of Object.entries(input)) {
        if (isSensitiveKey(key) || IGNORED_DIFF_KEYS.has(key)) continue;
        if (count >= 40) break;
        if (val && typeof val === "object" && !Array.isArray(val) && ("old" in val || "new" in val)) {
            out[key] = {
                old: sanitizeValue(val.old, 1),
                new: sanitizeValue(val.new, 1)
            };
        } else {
            out[key] = sanitizeValue(val, 1);
        }
        count++;
    }
    return Object.keys(out).length ? out : null;
}

function computeDiff(before, after) {
    const b = before && typeof before === "object" ? before : {};
    const a = after && typeof after === "object" ? after : {};
    const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
    const diff = {};
    for (const key of keys) {
        if (isSensitiveKey(key) || IGNORED_DIFF_KEYS.has(key)) continue;
        const oldVal = sanitizeValue(b[key] === undefined ? null : b[key], 1);
        const newVal = sanitizeValue(a[key] === undefined ? null : a[key], 1);
        if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
            diff[key] = { old: oldVal, new: newVal };
        }
        if (Object.keys(diff).length >= 40) break;
    }
    return Object.keys(diff).length ? diff : null;
}

function bodyToChangedFields(body, eventType) {
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(body)) {
        if (isSensitiveKey(k) || IGNORED_DIFF_KEYS.has(k)) continue;
        if (v === undefined) continue;
        if (count >= 35) break;
        const cleanVal = sanitizeValue(v, 1);
        if (eventType === "DELETE" || eventType === "BULK_DELETE") {
            out[k] = { old: cleanVal, new: null };
        } else if (eventType === "CREATE" || eventType === "EXCEL_IMPORT") {
            out[k] = { old: null, new: cleanVal };
        } else {
            out[k] = { old: "—", new: cleanVal };
        }
        count++;
    }
    return Object.keys(out).length ? out : null;
}

function safeExcelCell(value) {
    if (value === null || value === undefined) return "";
    if (typeof value === "number") return Number.isFinite(value) ? value : "";
    if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
    const s = value instanceof Date ? value.toISOString() : String(value);
    if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
    return s;
}

function formatDuration(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, "0")}m`;
    if (mins > 0) return `${mins}m ${String(secs).padStart(2, "0")}s`;
    return `${secs}s`;
}

function parseDateParam(val, isEnd = false) {
    if (!val) return null;
    const s = String(val).trim();
    if (!s) return null;
    // Allow YYYY-MM-DD or full ISO / datetime-local
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const iso = isEnd ? `${s}T23:59:59.999Z` : `${s}T00:00:00.000Z`;
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function deriveFormCode(urlPath, body) {
    const p = String(urlPath || "").toLowerCase();
    if (p.startsWith("/api/auth/") || p.startsWith("/api/admin/2fa/")) return "AUTH";
    if (p.startsWith("/api/admin/activity")) return "AUD-01";
    if (p.startsWith("/api/admin/")) return "ADM-01";
    if (p.startsWith("/api/vehicle-master-v2")) {
        if (/categor|catalog|lookup|group/.test(p)) return "VHC-CAT";
        return "VHC-01";
    }
    if (p.startsWith("/api/vhc-basic")) return "VHC-01";
    if (p.startsWith("/api/finance/gl-accounts")) return "GL-01";
    if (p.startsWith("/api/finance/gst-classifications")) return "GST-001";
    if (p.startsWith("/api/finance/vouchers")) {
        const vt = String(body?.voucher_type || body?.voucherType || p).toUpperCase();
        return vt.includes("SAL") ? "VCH-SAL" : "VCH-PUR";
    }
    if (p.startsWith("/api/finance/tax-master") || p.startsWith("/api/tax-compliance")) return "TAX-01";
    if (p.startsWith("/api/lead")) return "LDM-01";
    if (p.startsWith("/api/customer") || p.startsWith("/api/cst-enq")) return "CST-01";
    if (p.startsWith("/api/party")) return "PRT-01";
    if (p.startsWith("/api/department-master")) return "DEP-01";
    if (p.startsWith("/api/emp-master")) return "EMP-01";
    if (p.startsWith("/api/budget")) return "BUD-01";
    if (p.startsWith("/api/master-relationships/group-export")) return "DOC-01";
    if (p.startsWith("/api/master-relationships")) return "MRM-01";
    if (p.startsWith("/api/branches")) return "BRN-01";
    if (p.startsWith("/api/company") || p.startsWith("/api/companies")) return "CMP-01";
    if (p.startsWith("/api/enquiry")) return "ENQ-01";
    if (p.startsWith("/api/otc/")) {
        if (p.includes("enquir")) return "ENQ-01";
        if (p.includes("quot")) return "QTN-01";
        if (p.includes("indent")) return "IND-01";
        if (p.includes("/lr")) return "LR-01";
        if (p.includes("trip")) return "TRP-01";
        if (p.includes("pod")) return "POD-01";
        return "OTC-01";
    }
    const stdMatch = p.match(/^\/api\/std-masters\/([a-z0-9_-]+)/);
    if (stdMatch) {
        const slug = stdMatch[1].toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 18);
        return slug === "EXPORT" || slug === "IMPORT" ? "STD-MST" : `STD-${slug}`;
    }
    if (p.startsWith("/api/transactions")) return "TXN-01";
    return "SYS-01";
}

function extractRecordIdentity(urlPath, body, responseData) {
    const p = String(urlPath || "");
    const b = body && typeof body === "object" ? body : {};
    const r = responseData && typeof responseData === "object" ? responseData : {};
    const rec = r.record || r.data || r.company || r.row || r.vehicle || r.account || {};
    let recordId = b.id ?? b.record_id ?? b.recordId ?? b.userId ?? b.companyId ?? b.branchId ?? b.vehicle_pk ?? b.roleId
        ?? r.id ?? r.record_id ?? r.userId ?? r.roleId ?? r.enquiryId ?? r.vehicle_pk
        ?? rec.id ?? rec.company_id ?? rec.branch_id ?? rec.vehicle_pk ?? null;
    if (recordId === null) {
        const m = p.match(/\/([0-9]+|[0-9a-f]{8}-[0-9a-f-]{27})(?:\/|$)/i);
        if (m) recordId = m[1];
    }
    const recordCode = b.code ?? b.record_code ?? b.recordCode ?? b.registration_number ?? b.reg_no ?? b.gl_code
        ?? b.voucher_no ?? b.employee_code ?? b.dept_code ?? b.branch_code ?? b.party_code ?? b.customer_code
        ?? b.hsn_sac ?? b.groupCode ?? b.formCode ?? b.username
        ?? rec.registration_number ?? rec.gl_code ?? rec.voucher_no ?? rec.branch_code ?? rec.code
        ?? (Array.isArray(b.ids) ? `${b.ids.length} items` : null)
        ?? (Array.isArray(b.formCodes) ? `${b.formCodes.length} forms` : null)
        ?? null;
    return {
        recordId: recordId != null ? String(recordId).slice(0, 80) : null,
        recordCode: recordCode != null ? String(recordCode).slice(0, 100) : null
    };
}

function deriveActionMeta(method, urlPath, body) {
    const m = String(method || "GET").toUpperCase();
    const p = String(urlPath || "").toLowerCase();
    const b = body && typeof body === "object" ? body : {};
    const formCode = deriveFormCode(p, b);

    let category = "FORM_ACTION";
    let eventType = "UPDATE";

    if (p.startsWith("/api/admin/activity/export")) {
        category = "EXPORT";
        eventType = "EXCEL_EXPORT";
    } else if (p.startsWith("/api/admin/")) {
        category = "SECURITY";
        if (p.includes("export")) eventType = "EXCEL_EXPORT";
        else if (p.includes("save") || p.includes("create")) eventType = b.userId || b.roleId || b.id ? "UPDATE" : "CREATE";
        else if (p.includes("status") || p.includes("2fa")) eventType = "STATUS_CHANGE";
        else if (m === "DELETE") eventType = "DELETE";
        else eventType = "UPDATE";
    } else if (/group-export|export\.xlsx|\/export(\b|\/|\?)|download-excel|\.xlsx|\.docx/i.test(p)) {
        category = /group-export|activity\/export/.test(p) ? "EXPORT" : "EXCEL_IO";
        eventType = "EXCEL_EXPORT";
    } else if (/\/import(\b|\/)|upload-excel|excel-import|import-excel/i.test(p)) {
        category = "EXCEL_IO";
        eventType = "EXCEL_IMPORT";
    } else if (/bulk[-_]?delete/i.test(p) || (m === "DELETE" && Array.isArray(b.ids) && b.ids.length > 1) || (m === "POST" && /delete/i.test(p) && Array.isArray(b.ids) && b.ids.length > 1)) {
        eventType = "BULK_DELETE";
    } else if (/\/approve\b|action.*approve/i.test(p) || String(b.action || "").toUpperCase() === "APPROVE") {
        category = "APPROVAL";
        eventType = "APPROVE";
    } else if (/\/reject\b|action.*reject/i.test(p) || String(b.action || "").toUpperCase() === "REJECT") {
        category = "APPROVAL";
        eventType = "REJECT";
    } else if (/\/status\b|\/toggle\b|\/activate\b|\/deactivate\b/i.test(p)) {
        eventType = "STATUS_CHANGE";
    } else if (m === "DELETE" || /\/delete(\b|\/)/i.test(p)) {
        eventType = "DELETE";
    } else if (m === "PUT" || m === "PATCH" || /\/update(\b|\/)/i.test(p)) {
        eventType = "UPDATE";
    } else if (m === "POST") {
        eventType = (b.id || b.userId || b.roleId || b.vehicle_pk || b.companyId && p.includes("/companies/")) ? "UPDATE" : "CREATE";
    } else {
        return null; // skip regular GET/HEAD
    }

    const { recordId, recordCode } = extractRecordIdentity(urlPath, b, null);
    const verbMap = {
        CREATE: "Created",
        UPDATE: "Updated",
        DELETE: "Deleted",
        BULK_DELETE: "Bulk deleted",
        STATUS_CHANGE: "Changed status on",
        EXCEL_IMPORT: "Imported Excel into",
        EXCEL_EXPORT: "Exported",
        APPROVE: "Approved",
        REJECT: "Rejected"
    };
    const verb = verbMap[eventType] || "Updated";
    let targetLabel = formCode;
    if (p.includes("/group-export")) {
        const gLabel = b.groupCode || b.groupName || "group";
        const modeLabel = b.mode === "guide" ? "Guide" : "Data";
        targetLabel = `Group ${gLabel} ${modeLabel}`;
    } else if (p.includes("/api/admin/users/permissions")) {
        targetLabel = "User Permissions (ADM-01)";
    } else if (p.includes("/api/admin/users/save")) {
        targetLabel = `User ${b.username || b.fullName || ""}`.trim();
    } else if (p.includes("/api/admin/roles/save")) {
        targetLabel = `Role ${b.roleName || ""}`.trim();
    } else if (recordCode) {
        targetLabel = `${formCode} · ${recordCode}`;
    } else if (recordId) {
        targetLabel = `${formCode} #${recordId}`;
    }

    let summary = `${verb} ${targetLabel}`;
    if (eventType === "STATUS_CHANGE" && b.status !== undefined) {
        summary += ` (status: ${String(b.status).slice(0, 40)})`;
    } else if (eventType === "STATUS_CHANGE" && typeof b.enabled === "boolean") {
        summary += ` (enabled: ${b.enabled ? "TRUE" : "FALSE"})`;
    } else if (eventType === "EXCEL_EXPORT" && b.format) {
        summary += ` (.${String(b.format).replace(/^\./, "").toLowerCase()})`;
    }

    return {
        category,
        eventType,
        formCode,
        recordId,
        recordCode,
        summary: summary.slice(0, 300),
        changedFields: bodyToChangedFields(b, eventType)
    };
}

async function ensureSchema(pool, hasDatabaseConfig = true) {
    if (!hasDatabaseConfig || !pool) return;
    if (schemaReady) return;
    if (schemaPromise) return schemaPromise;
    schemaPromise = (async () => {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.erp_user_activity_log (
                id BIGSERIAL PRIMARY KEY,
                event_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                user_id TEXT,
                username TEXT,
                full_name TEXT,
                session_id TEXT,
                company_id INTEGER,
                branch_id INTEGER,
                financial_year TEXT,
                category TEXT NOT NULL,
                event_type TEXT NOT NULL,
                form_code TEXT,
                record_id TEXT,
                record_code TEXT,
                summary TEXT NOT NULL,
                changed_fields JSONB,
                ip_address TEXT,
                user_agent TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_erp_ual_user_time
                ON public.erp_user_activity_log (user_id, event_time DESC);
            CREATE INDEX IF NOT EXISTS idx_erp_ual_company_form_time
                ON public.erp_user_activity_log (company_id, form_code, event_time DESC);
            CREATE INDEX IF NOT EXISTS idx_erp_ual_session_time
                ON public.erp_user_activity_log (session_id, event_time ASC);
            CREATE INDEX IF NOT EXISTS idx_erp_ual_event_time
                ON public.erp_user_activity_log (event_time DESC);
        `);
        schemaReady = true;
    })().catch(err => {
        schemaPromise = null;
        throw err;
    });
    return schemaPromise;
}

function pushMemory(row) {
    memoryLog.unshift({
        id: String(memorySeq++),
        event_time: new Date().toISOString(),
        ...row
    });
    if (memoryLog.length > MAX_MEMORY_ROWS) memoryLog.length = MAX_MEMORY_ROWS;
}

async function logActivity(pool, evt, hasDatabaseConfig = true) {
    try {
        const category = ALLOWED_CATEGORIES.has(String(evt?.category || "").toUpperCase())
            ? String(evt.category).toUpperCase()
            : "FORM_ACTION";
        const eventType = ALLOWED_EVENT_TYPES.has(String(evt?.eventType || evt?.event_type || "").toUpperCase())
            ? String(evt.eventType || evt.event_type).toUpperCase()
            : "UPDATE";
        const safeRow = {
            user_id: evt?.userId != null ? String(evt.userId).slice(0, 64) : (evt?.user_id != null ? String(evt.user_id).slice(0, 64) : null),
            username: evt?.username ? String(evt.username).slice(0, 100) : null,
            full_name: evt?.fullName ? String(evt.fullName).slice(0, 160) : (evt?.full_name ? String(evt.full_name).slice(0, 160) : null),
            session_id: evt?.sessionId ? String(evt.sessionId).slice(0, 64) : (evt?.session_id ? String(evt.session_id).slice(0, 64) : null),
            company_id: Number.isSafeInteger(Number(evt?.companyId ?? evt?.company_id)) && Number(evt?.companyId ?? evt?.company_id) > 0
                ? Number(evt?.companyId ?? evt?.company_id) : null,
            branch_id: Number.isSafeInteger(Number(evt?.branchId ?? evt?.branch_id)) && Number(evt?.branchId ?? evt?.branch_id) > 0
                ? Number(evt?.branchId ?? evt?.branch_id) : null,
            financial_year: evt?.financialYear ? String(evt.financialYear).slice(0, 24) : (evt?.financial_year ? String(evt.financial_year).slice(0, 24) : null),
            category,
            event_type: eventType,
            form_code: evt?.formCode ? String(evt.formCode).slice(0, 40) : (evt?.form_code ? String(evt.form_code).slice(0, 40) : null),
            record_id: evt?.recordId != null ? String(evt.recordId).slice(0, 80) : (evt?.record_id != null ? String(evt.record_id).slice(0, 80) : null),
            record_code: evt?.recordCode != null ? String(evt.recordCode).slice(0, 100) : (evt?.record_code != null ? String(evt.record_code).slice(0, 100) : null),
            summary: String(evt?.summary || `${eventType} ${evt?.formCode || ""}`.trim()).slice(0, 320),
            changed_fields: sanitizeChangedFields(evt?.changedFields ?? evt?.changed_fields),
            ip_address: evt?.ipAddress ? String(evt.ipAddress).slice(0, 64) : (evt?.ip_address ? String(evt.ip_address).slice(0, 64) : null),
            user_agent: evt?.userAgent ? String(evt.userAgent).slice(0, 240) : (evt?.user_agent ? String(evt.user_agent).slice(0, 240) : null)
        };

        if (!hasDatabaseConfig || !pool) {
            pushMemory(safeRow);
            return;
        }
        await ensureSchema(pool, hasDatabaseConfig);
        await pool.query(
            `INSERT INTO public.erp_user_activity_log (
                user_id, username, full_name, session_id,
                company_id, branch_id, financial_year,
                category, event_type, form_code,
                record_id, record_code, summary, changed_fields,
                ip_address, user_agent
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16)`,
            [
                safeRow.user_id, safeRow.username, safeRow.full_name, safeRow.session_id,
                safeRow.company_id, safeRow.branch_id, safeRow.financial_year,
                safeRow.category, safeRow.event_type, safeRow.form_code,
                safeRow.record_id, safeRow.record_code, safeRow.summary,
                safeRow.changed_fields ? JSON.stringify(safeRow.changed_fields) : null,
                safeRow.ip_address, safeRow.user_agent
            ]
        );
    } catch (err) {
        console.warn("[ACTIVITY AUDIT WRITE WARNING]", err?.code || "", err?.message || err);
    }
}

async function getActivitySummary(pool, authSession, { hasDatabaseConfig = true, activeSessionsMap = null } = {}) {
    let activeAdmins = 0;
    let failedAttemptsToday = 0;
    let lastSyncAt = new Date().toISOString();

    if (hasDatabaseConfig && pool) {
        try {
            await ensureSchema(pool, hasDatabaseConfig);
            const [admRes, failRes, syncRes] = await Promise.all([
                pool.query(`
                    SELECT COUNT(DISTINCT s.user_id)::int AS cnt
                    FROM public.erp_sessions s
                    JOIN public.user_master u ON u.user_id = s.user_id
                    WHERE s.expires_at > NOW() AND u.is_active = TRUE AND u.is_super_admin = TRUE
                `),
                pool.query(`
                    SELECT COUNT(*)::int AS cnt
                    FROM public.erp_user_activity_log
                    WHERE event_type = 'LOGIN_FAILED'
                      AND event_time >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'
                `),
                pool.query(`SELECT MAX(event_time) AS last_at FROM public.erp_user_activity_log`)
            ]);
            activeAdmins = Number(admRes.rows[0]?.cnt || 0);
            failedAttemptsToday = Number(failRes.rows[0]?.cnt || 0);
            if (syncRes.rows[0]?.last_at) {
                lastSyncAt = new Date(syncRes.rows[0].last_at).toISOString();
            }
        } catch (err) {
            console.warn("[ACTIVITY SUMMARY WARNING]", err?.code || "", err?.message || err);
        }
    } else {
        const nowMs = Date.now();
        if (activeSessionsMap && activeSessionsMap instanceof Map) {
            const ids = new Set();
            for (const s of activeSessionsMap.values()) {
                if (s && s.expires > nowMs) ids.add(String(s.userId));
            }
            activeAdmins = ids.size;
        }
        const dayStart = new Date();
        dayStart.setHours(0, 0, 0, 0);
        failedAttemptsToday = memoryLog.filter(r => r.event_type === "LOGIN_FAILED" && new Date(r.event_time) >= dayStart).length;
        if (memoryLog[0]?.event_time) lastSyncAt = memoryLog[0].event_time;
    }

    let currentUserSession = null;
    if (authSession?.user && authSession?.session) {
        currentUserSession = {
            userId: String(authSession.user.user_id || ""),
            username: String(authSession.user.username || ""),
            fullName: String(authSession.user.full_name || authSession.user.username || ""),
            isSuperAdmin: authSession.user.is_super_admin === true,
            sessionId: safeSessionId(authSession.token),
            loginAt: authSession.session.loginAt || new Date().toISOString()
        };
    }

    return {
        activeAdmins,
        failedAttemptsToday,
        lastSyncAt,
        currentUserSession
    };
}

function filterMemorySessions(filters, scopeUser, activeSessionsMap) {
    const map = new Map();
    const fromIso = parseDateParam(filters.from, false);
    const toIso = parseDateParam(filters.to, true);
    const userIdFilter = scopeUser ? String(scopeUser.user_id) : String(filters.userId || "").trim();
    const statusFilter = String(filters.status || "all").toLowerCase();

    for (const row of memoryLog) {
        if (!row.session_id) continue;
        if (userIdFilter && String(row.user_id || "") !== userIdFilter && !String(row.username || "").toLowerCase().includes(userIdFilter.toLowerCase())) {
            continue;
        }
        if (!map.has(row.session_id)) {
            map.set(row.session_id, {
                sessionId: row.session_id,
                userId: row.user_id,
                username: row.username,
                fullName: row.full_name,
                companyId: row.company_id,
                branchId: row.branch_id,
                ipAddress: row.ip_address,
                userAgent: row.user_agent,
                loginTime: null,
                logoutTime: null,
                lastEventTime: row.event_time,
                formsVisitedCount: 0,
                actionsCount: 0,
                isActive: false
            });
        }
        const s = map.get(row.session_id);
        if (row.event_time < (s.loginTime || row.event_time) || !s.loginTime) {
            if (row.event_type === "LOGIN_SUCCESS") s.loginTime = row.event_time;
        }
        if (row.event_type === "LOGIN_SUCCESS") {
            s.loginTime = row.event_time;
            s.companyId = s.companyId || row.company_id;
            s.branchId = s.branchId || row.branch_id;
        } else if (row.event_type === "LOGOUT") {
            s.logoutTime = row.event_time;
        } else if (row.event_type === "FORM_OPEN" || row.category === "NAVIGATION") {
            s.formsVisitedCount++;
        } else if (row.category !== "AUTH") {
            s.actionsCount++;
        }
        if (row.event_time > s.lastEventTime) s.lastEventTime = row.event_time;
        if (row.company_id) s.companyId = row.company_id;
        if (row.branch_id) s.branchId = row.branch_id;
    }

    const activeIds = new Set();
    if (activeSessionsMap && activeSessionsMap instanceof Map) {
        const nowMs = Date.now();
        for (const [tok, sess] of activeSessionsMap.entries()) {
            if (sess && sess.expires > nowMs) activeIds.add(safeSessionId(tok));
        }
    }

    const nowMs = Date.now();
    let list = [...map.values()].map(s => {
        const loginAt = s.loginTime || s.lastEventTime;
        const isActive = !s.logoutTime && activeIds.has(s.sessionId);
        const endMs = s.logoutTime ? new Date(s.logoutTime).getTime() : (isActive ? nowMs : new Date(s.lastEventTime).getTime());
        const durationSec = Math.max(0, Math.floor((endMs - new Date(loginAt).getTime()) / 1000));
        return {
            ...s,
            loginTime: loginAt,
            isActive,
            status: isActive ? "ACTIVE" : (s.logoutTime ? "LOGGED_OUT" : "ENDED"),
            durationSec,
            durationLabel: isActive ? `Active · ${formatDuration(durationSec)}` : formatDuration(durationSec)
        };
    }).filter(s => {
        if (fromIso && s.loginTime < fromIso) return false;
        if (toIso && s.loginTime > toIso) return false;
        if (statusFilter === "active" && !s.isActive) return false;
        if (statusFilter === "logged_out" && s.isActive) return false;
        return true;
    }).sort((a, b) => (a.loginTime < b.loginTime ? 1 : -1));

    const limit = Math.min(500, Math.max(1, Number(filters.limit) || 100));
    list = list.slice(0, limit);

    const uniqueUserSet = new Set(list.map(x => String(x.userId || x.username || "")).filter(Boolean));
    const failedAttempts = memoryLog.filter(r => {
        if (r.event_type !== "LOGIN_FAILED") return false;
        if (userIdFilter && String(r.user_id || "") !== userIdFilter && !String(r.username || "").toLowerCase().includes(userIdFilter.toLowerCase())) return false;
        if (fromIso && r.event_time < fromIso) return false;
        if (toIso && r.event_time > toIso) return false;
        return true;
    }).length;
    const formsVisited = list.reduce((sum, x) => sum + Number(x.formsVisitedCount || 0), 0);
    const totalActions = list.reduce((sum, x) => sum + Number(x.actionsCount || 0), 0);
    const activeCount = list.filter(x => x.isActive).length;

    return {
        sessions: list,
        totalLogins: list.length,
        activeCount,
        summary: {
            totalLogins: list.length,
            uniqueUsers: uniqueUserSet.size,
            formsVisited,
            totalActions,
            failedAttempts,
            activeCount
        }
    };
}

async function getLoginSessions(pool, filters = {}, { hasDatabaseConfig = true, scopeUser = null, activeSessionsMap = null } = {}) {
    if (!hasDatabaseConfig || !pool) {
        return filterMemorySessions(filters, scopeUser, activeSessionsMap);
    }
    await ensureSchema(pool, hasDatabaseConfig);
    const limit = Math.min(500, Math.max(1, Number(filters.limit) || 100));
    const userIdFilter = scopeUser ? String(scopeUser.user_id) : String(filters.userId || "").trim();
    const fromIso = parseDateParam(filters.from, false);
    const toIso = parseDateParam(filters.to, true);
    const statusFilter = String(filters.status || "all").toLowerCase();

    const where = ["l.session_id IS NOT NULL"];
    const params = [];
    if (userIdFilter) {
        params.push(userIdFilter);
        where.push(`(l.user_id = $${params.length} OR LOWER(COALESCE(l.username,'')) LIKE '%' || LOWER($${params.length}) || '%')`);
    }
    if (fromIso) {
        params.push(fromIso);
        where.push(`l.event_time >= $${params.length}::timestamptz`);
    }
    if (toIso) {
        params.push(toIso);
        where.push(`l.event_time <= $${params.length}::timestamptz`);
    }

    const activeTokensRes = await pool.query(`SELECT token_hash FROM public.erp_sessions WHERE expires_at > NOW()`);
    const activeShortIds = new Set(activeTokensRes.rows.map(r => safeSessionId(r.token_hash)));

    const res = await pool.query(
        `SELECT
            l.session_id,
            MAX(l.user_id) AS user_id,
            MAX(l.username) AS username,
            MAX(l.full_name) AS full_name,
            MAX(l.company_id) AS company_id,
            MAX(l.branch_id) AS branch_id,
            MAX(l.ip_address) AS ip_address,
            MAX(l.user_agent) AS user_agent,
            COALESCE(MIN(CASE WHEN l.event_type = 'LOGIN_SUCCESS' THEN l.event_time END), MIN(l.event_time)) AS login_time,
            MAX(CASE WHEN l.event_type = 'LOGOUT' THEN l.event_time END) AS logout_time,
            MAX(l.event_time) AS last_event_time,
            COUNT(*) FILTER (WHERE l.event_type = 'FORM_OPEN' OR l.category = 'NAVIGATION')::int AS forms_visited_count,
            COUNT(*) FILTER (WHERE l.category NOT IN ('AUTH','NAVIGATION') AND l.event_type <> 'FORM_OPEN')::int AS actions_count
         FROM public.erp_user_activity_log l
         WHERE ${where.join(" AND ")}
         GROUP BY l.session_id
         ORDER BY login_time DESC
         LIMIT $${params.length + 1}`,
        [...params, limit]
    );

    const failWhere = ["event_type = 'LOGIN_FAILED'"];
    const failParams = [];
    if (userIdFilter) {
        failParams.push(userIdFilter);
        failWhere.push(`(user_id = $${failParams.length} OR LOWER(COALESCE(username,'')) LIKE '%' || LOWER($${failParams.length}) || '%')`);
    }
    if (fromIso) {
        failParams.push(fromIso);
        failWhere.push(`event_time >= $${failParams.length}::timestamptz`);
    }
    if (toIso) {
        failParams.push(toIso);
        failWhere.push(`event_time <= $${failParams.length}::timestamptz`);
    }
    const failRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM public.erp_user_activity_log WHERE ${failWhere.join(" AND ")}`, failParams);
    const failedAttempts = Number(failRes.rows[0]?.cnt || 0);

    const nowMs = Date.now();
    let sessions = res.rows.map(r => {
        const loginIso = r.login_time ? new Date(r.login_time).toISOString() : null;
        const logoutIso = r.logout_time ? new Date(r.logout_time).toISOString() : null;
        const lastIso = r.last_event_time ? new Date(r.last_event_time).toISOString() : loginIso;
        const isActive = !logoutIso && activeShortIds.has(r.session_id);
        const startMs = loginIso ? new Date(loginIso).getTime() : nowMs;
        const endMs = logoutIso ? new Date(logoutIso).getTime() : (isActive ? nowMs : (lastIso ? new Date(lastIso).getTime() : nowMs));
        const durationSec = Math.max(0, Math.floor((endMs - startMs) / 1000));
        return {
            sessionId: r.session_id,
            userId: r.user_id,
            username: r.username,
            fullName: r.full_name,
            companyId: r.company_id,
            branchId: r.branch_id,
            ipAddress: r.ip_address,
            userAgent: r.user_agent,
            loginTime: loginIso,
            logoutTime: logoutIso,
            lastEventTime: lastIso,
            formsVisitedCount: Number(r.forms_visited_count || 0),
            actionsCount: Number(r.actions_count || 0),
            isActive,
            status: isActive ? "ACTIVE" : (logoutIso ? "LOGGED_OUT" : "ENDED"),
            durationSec,
            durationLabel: isActive ? `Active · ${formatDuration(durationSec)}` : formatDuration(durationSec)
        };
    });

    if (statusFilter === "active") sessions = sessions.filter(s => s.isActive);
    else if (statusFilter === "logged_out") sessions = sessions.filter(s => !s.isActive);

    const uniqueUserSet = new Set(sessions.map(x => String(x.userId || x.username || "")).filter(Boolean));
    const formsVisited = sessions.reduce((sum, x) => sum + Number(x.formsVisitedCount || 0), 0);
    const totalActions = sessions.reduce((sum, x) => sum + Number(x.actionsCount || 0), 0);
    const activeCount = sessions.filter(x => x.isActive).length;

    return {
        sessions,
        totalLogins: sessions.length,
        activeCount,
        summary: {
            totalLogins: sessions.length,
            uniqueUsers: uniqueUserSet.size,
            formsVisited,
            totalActions,
            failedAttempts,
            activeCount
        }
    };
}

function filterMemoryActions(filters, scopeUser) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const userIdFilter = scopeUser ? String(scopeUser.user_id) : String(filters.userId || "").trim();
    const sessionIdFilter = String(filters.sessionId || "").trim();
    const formCodeFilter = String(filters.formCode || "").trim().toUpperCase();
    const eventTypeFilter = String(filters.eventType || "").trim().toUpperCase();
    const categoryFilter = String(filters.category || "").trim().toUpperCase();
    const q = String(filters.q || "").trim().toLowerCase();
    const fromIso = parseDateParam(filters.from, false);
    const toIso = parseDateParam(filters.to, true);

    const formCodesSet = new Set();
    for (const r of memoryLog) if (r.form_code) formCodesSet.add(r.form_code);

    const matched = memoryLog.filter(r => {
        if (userIdFilter && String(r.user_id || "") !== userIdFilter && !String(r.username || "").toLowerCase().includes(userIdFilter.toLowerCase())) return false;
        if (sessionIdFilter && r.session_id !== sessionIdFilter) return false;
        if (formCodeFilter && String(r.form_code || "").toUpperCase() !== formCodeFilter) return false;
        if (eventTypeFilter && String(r.event_type || "").toUpperCase() !== eventTypeFilter) return false;
        if (categoryFilter && String(r.category || "").toUpperCase() !== categoryFilter) return false;
        if (fromIso && r.event_time < fromIso) return false;
        if (toIso && r.event_time > toIso) return false;
        if (q) {
            const hay = `${r.username || ""} ${r.full_name || ""} ${r.form_code || ""} ${r.event_type || ""} ${r.record_code || ""} ${r.record_id || ""} ${r.summary || ""}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const isAsc = String(filters.sort || "desc").toLowerCase() === "asc";
    matched.sort((a, b) => {
        if (a.event_time === b.event_time) return 0;
        return isAsc ? (a.event_time > b.event_time ? 1 : -1) : (a.event_time < b.event_time ? 1 : -1);
    });

    const total = matched.length;
    const start = (page - 1) * limit;
    return {
        actions: matched.slice(start, start + limit),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        formCodes: [...formCodesSet].sort()
    };
}

async function getFormActions(pool, filters = {}, { hasDatabaseConfig = true, scopeUser = null } = {}) {
    if (!hasDatabaseConfig || !pool) {
        return filterMemoryActions(filters, scopeUser);
    }
    await ensureSchema(pool, hasDatabaseConfig);
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const offset = (page - 1) * limit;

    const userIdFilter = scopeUser ? String(scopeUser.user_id) : String(filters.userId || "").trim();
    const sessionIdFilter = String(filters.sessionId || "").trim();
    const formCodeFilter = String(filters.formCode || "").trim().toUpperCase();
    const eventTypeFilter = String(filters.eventType || "").trim().toUpperCase();
    const categoryFilter = String(filters.category || "").trim().toUpperCase();
    const q = String(filters.q || "").trim();
    const fromIso = parseDateParam(filters.from, false);
    const toIso = parseDateParam(filters.to, true);

    const where = ["1=1"];
    const params = [];
    if (userIdFilter) {
        params.push(userIdFilter);
        where.push(`(user_id = $${params.length} OR LOWER(COALESCE(username,'')) LIKE '%' || LOWER($${params.length}) || '%')`);
    }
    if (sessionIdFilter) {
        params.push(sessionIdFilter);
        where.push(`session_id = $${params.length}`);
    }
    if (formCodeFilter) {
        params.push(formCodeFilter);
        where.push(`UPPER(COALESCE(form_code,'')) = $${params.length}`);
    }
    if (eventTypeFilter) {
        params.push(eventTypeFilter);
        where.push(`UPPER(COALESCE(event_type,'')) = $${params.length}`);
    }
    if (categoryFilter) {
        params.push(categoryFilter);
        where.push(`UPPER(COALESCE(category,'')) = $${params.length}`);
    }
    if (fromIso) {
        params.push(fromIso);
        where.push(`event_time >= $${params.length}::timestamptz`);
    }
    if (toIso) {
        params.push(toIso);
        where.push(`event_time <= $${params.length}::timestamptz`);
    }
    if (q) {
        params.push(`%${q}%`);
        const idx = params.length;
        where.push(`(COALESCE(username,'') ILIKE $${idx} OR COALESCE(full_name,'') ILIKE $${idx} OR COALESCE(form_code,'') ILIKE $${idx} OR COALESCE(record_code,'') ILIKE $${idx} OR COALESCE(record_id,'') ILIKE $${idx} OR COALESCE(summary,'') ILIKE $${idx})`);
    }

    const isAsc = String(filters.sort || "desc").toLowerCase() === "asc";
    const orderSql = isAsc ? "event_time ASC, id ASC" : "event_time DESC, id DESC";
    const whereSql = where.join(" AND ");
    const [countRes, rowsRes, fcRes] = await Promise.all([
        pool.query(`SELECT COUNT(*)::int AS cnt FROM public.erp_user_activity_log WHERE ${whereSql}`, params),
        pool.query(
            `SELECT id::text, event_time, user_id, username, full_name, session_id,
                    company_id, branch_id, financial_year,
                    category, event_type, form_code, record_id, record_code,
                    summary, changed_fields, ip_address, user_agent
             FROM public.erp_user_activity_log
             WHERE ${whereSql}
             ORDER BY ${orderSql}
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, offset]
        ),
        pool.query(`SELECT DISTINCT form_code FROM public.erp_user_activity_log WHERE form_code IS NOT NULL AND form_code <> '' ORDER BY form_code ASC LIMIT 200`)
    ]);

    const total = Number(countRes.rows[0]?.cnt || 0);
    return {
        actions: rowsRes.rows.map(r => ({
            ...r,
            event_time: r.event_time ? new Date(r.event_time).toISOString() : null
        })),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        formCodes: fcRes.rows.map(r => r.form_code)
    };
}

async function buildActivityExportWorkbook(pool, filters = {}, opts = {}) {
    const [sessData, actData] = await Promise.all([
        getLoginSessions(pool, { ...filters, limit: 500 }, opts),
        getFormActions(pool, { ...filters, page: 1, limit: 200 }, opts)
    ]);

    const wb = new ExcelJS.Workbook();
    wb.creator = "RAJA ERP Audit Trail (AUD-01)";
    wb.created = new Date();

    const styleHeader = (row) => {
        row.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
        row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF173C5D" } };
        row.alignment = { vertical: "middle", horizontal: "left" };
        row.height = 24;
    };

    const wsSummary = wb.addWorksheet("SUMMARY");
    wsSummary.columns = [
        { header: "Metric", key: "metric", width: 28 },
        { header: "Value", key: "value", width: 28 }
    ];
    styleHeader(wsSummary.getRow(1));
    const sm = sessData.summary || {};
    wsSummary.addRow({ metric: "Report Generated (ISO)", value: safeExcelCell(new Date().toISOString()) });
    wsSummary.addRow({ metric: "Filter From", value: safeExcelCell(filters.from || "ALL") });
    wsSummary.addRow({ metric: "Filter To", value: safeExcelCell(filters.to || "ALL") });
    wsSummary.addRow({ metric: "Filter User ID", value: safeExcelCell(filters.userId || "ALL") });
    wsSummary.addRow({ metric: "Filter Form Code", value: safeExcelCell(filters.formCode || "ALL") });
    wsSummary.addRow({ metric: "Filter Event Type", value: safeExcelCell(filters.eventType || "ALL") });
    wsSummary.addRow({ metric: "Total Logins", value: Number(sm.totalLogins ?? sessData.totalLogins ?? 0) });
    wsSummary.addRow({ metric: "Unique Users", value: Number(sm.uniqueUsers ?? 0) });
    wsSummary.addRow({ metric: "Active Sessions", value: Number(sm.activeCount ?? sessData.activeCount ?? 0) });
    wsSummary.addRow({ metric: "Forms Visited", value: Number(sm.formsVisited ?? 0) });
    wsSummary.addRow({ metric: "Total Actions", value: Number(sm.totalActions ?? 0) });
    wsSummary.addRow({ metric: "Failed Login Attempts", value: Number(sm.failedAttempts ?? 0) });
    wsSummary.views = [{ state: "frozen", ySplit: 1 }];

    const wsSessions = wb.addWorksheet("LOGIN_SESSIONS");
    wsSessions.columns = [
        { header: "Date", key: "date", width: 14 },
        { header: "Login Time (ISO)", key: "loginTime", width: 24 },
        { header: "Logout / Status", key: "status", width: 22 },
        { header: "Duration", key: "durationLabel", width: 16 },
        { header: "User ID", key: "userId", width: 12 },
        { header: "Username", key: "username", width: 18 },
        { header: "Full Name", key: "fullName", width: 22 },
        { header: "Company ID", key: "companyId", width: 12 },
        { header: "Branch ID", key: "branchId", width: 12 },
        { header: "IP Address", key: "ipAddress", width: 18 },
        { header: "Forms Visited", key: "formsVisitedCount", width: 14 },
        { header: "Actions Count", key: "actionsCount", width: 14 },
        { header: "Session Ref", key: "sessionId", width: 26 }
    ];
    styleHeader(wsSessions.getRow(1));
    for (const s of sessData.sessions) {
        wsSessions.addRow({
            date: safeExcelCell(s.loginTime ? String(s.loginTime).slice(0, 10) : ""),
            loginTime: safeExcelCell(s.loginTime || ""),
            status: safeExcelCell(s.isActive ? "ACTIVE SESSION" : (s.logoutTime || "ENDED")),
            durationLabel: safeExcelCell(s.durationLabel),
            userId: safeExcelCell(s.userId || ""),
            username: safeExcelCell(s.username || ""),
            fullName: safeExcelCell(s.fullName || ""),
            companyId: safeExcelCell(s.companyId ?? ""),
            branchId: safeExcelCell(s.branchId ?? ""),
            ipAddress: safeExcelCell(s.ipAddress || ""),
            formsVisitedCount: Number(s.formsVisitedCount || 0),
            actionsCount: Number(s.actionsCount || 0),
            sessionId: safeExcelCell(s.sessionId || "")
        });
    }
    wsSessions.views = [{ state: "frozen", ySplit: 1 }];
    wsSessions.autoFilter = "A1:M1";

    const wsActions = wb.addWorksheet("ACTIVITY_TIMELINE");
    wsActions.columns = [
        { header: "Time (ISO)", key: "event_time", width: 24 },
        { header: "User ID", key: "user_id", width: 12 },
        { header: "Username", key: "username", width: 16 },
        { header: "Session Ref", key: "session_id", width: 26 },
        { header: "Company ID", key: "company_id", width: 12 },
        { header: "Branch ID", key: "branch_id", width: 12 },
        { header: "FY", key: "financial_year", width: 12 },
        { header: "Category", key: "category", width: 14 },
        { header: "Form Code", key: "form_code", width: 14 },
        { header: "Action", key: "event_type", width: 16 },
        { header: "Record Code", key: "record_code", width: 20 },
        { header: "Summary", key: "summary", width: 42 },
        { header: "Changed Fields (JSON)", key: "changed_fields", width: 46 },
        { header: "IP Address", key: "ip_address", width: 18 }
    ];
    styleHeader(wsActions.getRow(1));
    for (const a of actData.actions) {
        wsActions.addRow({
            event_time: safeExcelCell(a.event_time || ""),
            user_id: safeExcelCell(a.user_id || ""),
            username: safeExcelCell(a.username || ""),
            session_id: safeExcelCell(a.session_id || ""),
            company_id: safeExcelCell(a.company_id ?? ""),
            branch_id: safeExcelCell(a.branch_id ?? ""),
            financial_year: safeExcelCell(a.financial_year || ""),
            category: safeExcelCell(a.category || ""),
            form_code: safeExcelCell(a.form_code || ""),
            event_type: safeExcelCell(a.event_type || ""),
            record_code: safeExcelCell(a.record_code || a.record_id || ""),
            summary: safeExcelCell(a.summary || ""),
            changed_fields: safeExcelCell(a.changed_fields ? JSON.stringify(a.changed_fields) : ""),
            ip_address: safeExcelCell(a.ip_address || "")
        });
    }
    wsActions.views = [{ state: "frozen", ySplit: 1 }];
    wsActions.autoFilter = "A1:N1";

    return await wb.xlsx.writeBuffer();
}

module.exports = {
    ensureSchema,
    safeSessionId,
    getClientIp,
    getUserAgent,
    sanitizeValue,
    sanitizeChangedFields,
    computeDiff,
    deriveActionMeta,
    deriveFormCode,
    logActivity,
    getActivitySummary,
    getLoginSessions,
    getFormActions,
    buildActivityExportWorkbook,
    safeExcelCell,
    formatDuration,
    _memoryLog: memoryLog
};
