"use strict";

const ExcelJS = require("exceljs");

const FOLLOWUP_OUTCOMES = [
    "Contact successful",
    "Contact unsuccessful",
    "Number not reachable",
    "Company provided additional information",
    "Company expressed interest",
    "Information found irrelevant",
    "Further follow-up required"
];

const TEMPLATE_HEADERS = [
    "Lead ID (Auto)",
    "Lead Source",
    "Company Name",
    "Contact Person Name",
    "Contact Person Contact Number",
    "Address"
];

let schemaEnsured = false;
let schemaPromise = null;
let schemaLastFailedAt = 0;
const SCHEMA_RETRY_COOLDOWN_MS = 30000;

function cleanStr(val, maxLen = 250) {
    if (val === undefined || val === null) return "";
    return String(val).replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function cleanText(val, maxLen = 4000) {
    if (val === undefined || val === null) return "";
    return String(val).trim().slice(0, maxLen);
}

function normPhone(val) {
    const digits = String(val || "").replace(/\D+/g, "");
    if (!digits) return "";
    return digits.length > 10 ? digits.slice(-10) : digits;
}

function normName(val) {
    return String(val || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normCompanyName(val) {
    let s = String(val || "").toLowerCase().trim();
    if (!s) return "";
    s = s.replace(/&/g, " and ");
    s = s.replace(/[().,/_-]+/g, " ").replace(/\s+/g, " ").trim();
    // Normalize common Indian/international legal suffixes only at the end of the company name.
    s = s.replace(/\b(?:private\s+limited|pvt\s+limited|private\s+ltd|pvt\s+ltd|p\s+ltd|p\s+limited|pvtltd)\s*$/i, " pvtltd");
    s = s.replace(/\b(?:limited|ltd)\s*$/i, " ltd");
    s = s.replace(/\b(?:limited\s+liability\s+partnership|l\s*l\s*p)\s*$/i, " llp");
    return s.replace(/[^a-z0-9]/g, "");
}

function formatDateDMY(val) {
    if (!val) return new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" }).replace(/\//g, "-");
    const d = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
    return d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" }).replace(/\//g, "-");
}

function classifyImportErrorReason(reason) {
    const text = String(reason || "").trim().toUpperCase();
    if (/^READY(\b|:|\s|$)/.test(text)) return "ready";
    if (text.startsWith("DUPLICATE [") || text.startsWith("POSSIBLE DUPLICATE")) return "duplicate";
    if (text.startsWith("EXACT DUPLICATE")) {
        // Legacy rows: keep Company/Number under errors, Person/Address under duplicate.
        if (/(company|contact\s*number|phone)/i.test(text)) return "errors";
        return "duplicate";
    }
    return "errors";
}

function getImportErrorType(reason) {
    const raw = String(reason || "").trim();
    const upper = raw.toUpperCase();
    const cat = classifyImportErrorReason(raw);
    if (cat === "ready") return "Ready to Send";
    if (upper.startsWith("ERROR [COMPANY + NUMBER]") || upper.startsWith("ERROR [FULL MATCH]")) return "Company + Number";
    if (upper.startsWith("ERROR [COMPANY]")) return "Company Name";
    if (upper.startsWith("ERROR [NUMBER]")) return "Contact Number";
    if (upper.startsWith("DUPLICATE [PERSON + ADDRESS]")) return "Person + Address";
    if (upper.startsWith("DUPLICATE [PERSON]")) return "Contact Person";
    if (upper.startsWith("DUPLICATE [ADDRESS]")) return "Address";
    if (upper.startsWith("POSSIBLE DUPLICATE")) return "Contact Person";
    if (upper.startsWith("EXACT DUPLICATE")) {
        const hasCo = /company/i.test(raw);
        const hasPh = /(contact\s*number|phone)/i.test(raw);
        const hasAddr = /address/i.test(raw);
        if (hasCo && hasPh) return "Company + Number";
        if (hasCo) return "Company Name";
        if (hasPh) return "Contact Number";
        if (hasAddr) return "Address";
        return "Company Name";
    }
    const body = raw.replace(/^ERROR\s*:?\s*/i, "").trim();
    if (/empty row/i.test(body)) return "Empty Row";
    if (/company name is required/i.test(body)) return "Missing Company Name";
    if (/invalid contact number/i.test(body)) return "Invalid Contact Number";
    if (/lead source/i.test(body)) return "Unknown / Inactive Lead Source";
    const firstSentence = body.split(".")[0].trim();
    return (firstSentence || "Validation Error").slice(0, 44);
}

function isHardBlockedMatch(dup) {
    return Boolean(dup && (dup.hard_block || dup.match_type === "company_number_match" || dup.match_type === "full_exact_match"));
}

function isHardBlockedReason(reason) {
    const upper = String(reason || "").trim().toUpperCase();
    return upper.startsWith("ERROR [COMPANY + NUMBER]") || upper.startsWith("ERROR [FULL MATCH]");
}

function formatUploadCode(batchId, uploadCode) {
    const clean = String(uploadCode || "").trim();
    if (clean) return clean;
    return batchId ? `UPLOAD-${String(batchId).padStart(3, "0")}` : "MANUAL";
}

function formatStageLabel(stage) {
    const s = String(stage || "CALL_VERIFICATION").trim().toUpperCase();
    if (s === "OPEN") return "OPEN LEADS";
    if (s === "CLOSED") return "CLOSED";
    return "CALL VERIFICATION";
}

function formatMatchReference(ex, fallbackUploadCode = "") {
    const dateStr = formatDateDMY(ex.uploaded_at || ex.created_at);
    const upCode = ex.upload_code
        ? String(ex.upload_code).trim()
        : (ex.import_batch_id ? formatUploadCode(ex.import_batch_id, "") : (fallbackUploadCode || "MANUAL ENTRY"));
    const leadLabel = ex.lead_code
        ? `Lead ID ${ex.lead_code}`
        : (ex.same_upload_row_no ? `Row #${ex.same_upload_row_no}` : "Existing Lead");
    const stagePart = ex.lead_stage ? ` · Stage: ${formatStageLabel(ex.lead_stage)}` : "";
    return `Dated ${dateStr} · Upload ID ${upCode} · ${leadLabel}${stagePart}`;
}

function detectDuplicateMatch(candidate, existingLeads, currentUploadCode = "") {
    const cCompany = normCompanyName(candidate.company_name);
    const cPhone = normPhone(candidate.contact_number);
    const cPerson = normName(candidate.contact_person_name);
    const cAddress = normName(candidate.address);
    let best = null;
    let bestRank = 0;

    for (const ex of existingLeads) {
        if (ex.verification_status === "Duplicate Rejected" || ex.verification_status === "Merged") continue;
        const eCompany = normCompanyName(ex.company_name);
        const ePhone = normPhone(ex.contact_number);
        const ePerson = normName(ex.contact_person_name);
        const eAddress = normName(ex.address);

        // Lead Source is intentionally IGNORED per business rule.
        const companyMatch = Boolean(cCompany) && cCompany === eCompany;
        const phoneMatch = cPhone.length === 10 && ePhone.length === 10 && cPhone === ePhone;
        const personMatch = Boolean(cPerson) && cPerson === ePerson;
        const addressMatch = Boolean(cAddress) && cAddress === eAddress;

        if (!companyMatch && !phoneMatch && !personMatch && !addressMatch) continue;

        let rank = 0;
        let matchType = "";
        let matchClass = "";
        let category = "duplicate";
        let hardBlock = false;
        let prefix = "";
        let detail = "";

        const ref = formatMatchReference(ex, currentUploadCode);

        if (companyMatch && phoneMatch && personMatch && addressMatch) {
            rank = 6;
            matchType = "full_exact_match";
            matchClass = "exact";
            category = "errors";
            hardBlock = true;
            prefix = "ERROR [COMPANY + NUMBER]";
            detail = `${ref} — Exact full-row match (Company Name, Contact Person, Contact Number & Address all matched). Change Company Name or Contact Number before pushing.`;
        } else if (companyMatch && phoneMatch) {
            rank = 5;
            matchType = "company_number_match";
            matchClass = "exact";
            category = "errors";
            hardBlock = true;
            prefix = "ERROR [COMPANY + NUMBER]";
            detail = `${ref} — Company Name & Contact Number both matched. Clarification required: change Company Name or Contact Number before pushing.`;
        } else if (companyMatch) {
            rank = 4;
            matchType = "company_match";
            matchClass = "error_company";
            category = "errors";
            hardBlock = false;
            prefix = "ERROR [COMPANY]";
            detail = `${ref} — Company Name matched ("${ex.company_name || ""}"). Verify before pushing or edit Company Name.`;
        } else if (phoneMatch) {
            rank = 3;
            matchType = "phone_match";
            matchClass = "error_phone";
            category = "errors";
            hardBlock = false;
            prefix = "ERROR [NUMBER]";
            detail = `${ref} — Contact Number matched (${ex.contact_number || ""}). Verify before pushing or edit Contact Number.`;
        } else if (personMatch && addressMatch) {
            rank = 2;
            matchType = "person_address_match";
            matchClass = "possible";
            category = "duplicate";
            hardBlock = false;
            prefix = "DUPLICATE [PERSON + ADDRESS]";
            detail = `${ref} — Contact Person & Address both matched.`;
        } else if (personMatch) {
            rank = 1;
            matchType = "person_match";
            matchClass = "possible";
            category = "duplicate";
            hardBlock = false;
            prefix = "DUPLICATE [PERSON]";
            detail = `${ref} — Contact Person matched ("${ex.contact_person_name || ""}").`;
        } else {
            rank = 1;
            matchType = "address_match";
            matchClass = "possible";
            category = "duplicate";
            hardBlock = false;
            prefix = "DUPLICATE [ADDRESS]";
            detail = `${ref} — Address matched.`;
        }

        if (rank > bestRank) {
            bestRank = rank;
            best = {
                matched_lead_id: ex.lead_id || null,
                matched_lead_code: ex.lead_code || (ex.same_upload_row_no ? `Row #${ex.same_upload_row_no}` : ""),
                matched_company_name: ex.company_name || "",
                matched_upload_code: ex.upload_code || currentUploadCode || "",
                matched_date: formatDateDMY(ex.uploaded_at || ex.created_at),
                match_type: matchType,
                match_class: matchClass,
                category,
                hard_block: hardBlock,
                reason_prefix: prefix,
                match_reason: detail,
                fields: { company: companyMatch, phone: phoneMatch, person: personMatch, address: addressMatch }
            };
            if (rank === 6) break;
        }
    }
    return best;
}

async function buildXlsxTemplate() {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "RAJA ERP";
    workbook.subject = "Lead Import Template";
    workbook.title = "RAJA ERP Lead Import Template";
    workbook.created = new Date();
    workbook.modified = new Date();
    workbook.views = [{ x: 0, y: 0, width: 18000, height: 9000, firstSheet: 0, activeTab: 0 }];

    const sheet = workbook.addWorksheet("Leads_Template", {
        views: [{ state: "frozen", ySplit: 1, showGridLines: false }]
    });
    sheet.columns = [
        { header: TEMPLATE_HEADERS[0], key: "lead_id", width: 18 },
        { header: TEMPLATE_HEADERS[1], key: "lead_source", width: 24 },
        { header: TEMPLATE_HEADERS[2], key: "company_name", width: 32 },
        { header: TEMPLATE_HEADERS[3], key: "contact_person_name", width: 30 },
        { header: TEMPLATE_HEADERS[4], key: "contact_number", width: 30 },
        { header: TEMPLATE_HEADERS[5], key: "address", width: 46 }
    ];
    sheet.getRow(1).height = 34;
    sheet.getRow(1).eachCell(cell => {
        cell.font = { name: "Aptos", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF173A58" } };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        cell.border = {
            top: { style: "thin", color: { argb: "FFCBD5E1" } },
            left: { style: "thin", color: { argb: "FFCBD5E1" } },
            bottom: { style: "medium", color: { argb: "FF0F2940" } },
            right: { style: "thin", color: { argb: "FFCBD5E1" } }
        };
    });
    sheet.addRow(["", "", "", "", "", ""]);
    sheet.getRow(2).height = 22;
    sheet.getRow(2).eachCell(cell => {
        cell.font = { name: "Aptos", size: 10, color: { argb: "FF334155" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
        cell.alignment = { vertical: "top", wrapText: true };
        cell.border = { bottom: { style: "hair", color: { argb: "FFE2E8F0" } } };
    });
    sheet.getColumn(5).numFmt = "@";
    sheet.autoFilter = { from: "A1", to: "F1" };
    sheet.properties.defaultRowHeight = 20;

    const notes = workbook.addWorksheet("Instructions", { views: [{ showGridLines: false }] });
    notes.columns = [{ width: 112 }];
    notes.getCell("A1").value = "RAJA ERP  |  LEAD IMPORT GUIDE";
    notes.getCell("A1").font = { name: "Aptos Display", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
    notes.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF173A58" } };
    notes.getRow(1).height = 34;
    [
        "1. Keep the six column headers on Leads_Template unchanged and in the same order.",
        "2. Leave Lead ID (Auto) blank. RAJA ERP creates the Lead ID after a valid row is imported.",
        "3. Enter a Lead Source name or code from Lead Source Master. Leave it blank if not known.",
        "4. Enter Company Name, Contact Person Name, Contact Person Contact Number and Address.",
        "5. Contact Person Name alone is never treated as a duplicate.",
        "6. The ERP checks exact normalized Company Name, last 10 Contact Number digits and exact normalized Address during upload.",
        "7. Do not enter sample or dummy leads. Start entering real lead rows below the header."
    ].forEach((value, index) => {
        const cell = notes.getCell(index + 3, 1);
        cell.value = value;
        cell.font = { name: "Aptos", size: 11, color: { argb: "FF334155" } };
        cell.alignment = { vertical: "middle", wrapText: true };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 ? "FFFFFFFF" : "FFF1F5F9" } };
        notes.getRow(index + 3).height = 30;
    });
    return workbook.xlsx.writeBuffer();
}

function buildCsvTemplate() {
    const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const sample = ["", "", "", "", "", ""];
    return "\uFEFF" + TEMPLATE_HEADERS.map(esc).join(",") + "\r\n" + sample.map(esc).join(",") + "\r\n";
}

function isDbConnectionError(err) {
    const code = String(err?.code || "");
    const msg = String(err?.message || "");
    return ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "57P01", "57P02", "57P03", "08000", "08003", "08006"].includes(code)
        || /timeout|connection terminated|could not connect|ECONNRESET/i.test(msg);
}

// Run single-statement DDL queries so connection poolers (e.g., Supabase pgBouncer) execute every step cleanly.
async function refreshImportBatchCounts(db, companyId, batchId) {
    await db.query(
        `UPDATE public.lead_import_batches b
         SET inserted_count = (
                 SELECT COUNT(*)::int FROM public.leads l
                 WHERE l.company_id = b.company_id AND l.import_batch_id = b.batch_id
             ),
             duplicate_hold_count = (
                 SELECT COUNT(*)::int FROM public.lead_import_errors e
                 WHERE e.company_id = b.company_id AND e.batch_id = b.batch_id
                   AND e.review_status = 'Pending'
                   AND (
                       UPPER(TRIM(e.error_reason)) LIKE 'DUPLICATE [%'
                       OR UPPER(TRIM(e.error_reason)) LIKE 'POSSIBLE DUPLICATE%'
                       OR (
                           UPPER(TRIM(e.error_reason)) LIKE 'EXACT DUPLICATE%'
                           AND UPPER(e.error_reason) NOT LIKE '%COMPANY%'
                           AND UPPER(e.error_reason) NOT LIKE '%CONTACT NUMBER%'
                           AND UPPER(e.error_reason) NOT LIKE '%PHONE%'
                       )
                   )
             ),
             error_count = (
                 SELECT COUNT(*)::int FROM public.lead_import_errors e
                 WHERE e.company_id = b.company_id AND e.batch_id = b.batch_id
                   AND e.review_status = 'Pending'
                   AND NOT (
                       UPPER(TRIM(e.error_reason)) = 'READY'
                       OR UPPER(TRIM(e.error_reason)) LIKE 'READY %'
                       OR UPPER(TRIM(e.error_reason)) LIKE 'READY:%'
                       OR UPPER(TRIM(e.error_reason)) LIKE 'DUPLICATE [%'
                       OR UPPER(TRIM(e.error_reason)) LIKE 'POSSIBLE DUPLICATE%'
                       OR (
                           UPPER(TRIM(e.error_reason)) LIKE 'EXACT DUPLICATE%'
                           AND UPPER(e.error_reason) NOT LIKE '%COMPANY%'
                           AND UPPER(e.error_reason) NOT LIKE '%CONTACT NUMBER%'
                           AND UPPER(e.error_reason) NOT LIKE '%PHONE%'
                       )
                   )
             )
         WHERE b.company_id = $1 AND b.batch_id = $2`,
        [companyId, batchId]
    );
}

async function ensureSchema(pool) {
    if (schemaEnsured) return;
    if (schemaPromise) return schemaPromise;
    if (schemaLastFailedAt && (Date.now() - schemaLastFailedAt < SCHEMA_RETRY_COOLDOWN_MS)) {
        return;
    }
    schemaPromise = (async () => {
        // Fast path: skip heavy ALTER TABLE locks if core tables & columns already exist.
        let needsFullMigration = true;
        try {
            const check = await pool.query(`
                SELECT
                    to_regclass('public.lead_sources') IS NOT NULL AS has_sources,
                    to_regclass('public.lead_import_batches') IS NOT NULL AS has_batches,
                    to_regclass('public.lead_import_daily_counters') IS NOT NULL AS has_counters,
                    to_regclass('public.leads') IS NOT NULL AS has_leads,
                    to_regclass('public.lead_audit_log') IS NOT NULL AS has_audit,
                    to_regclass('public.lead_followups') IS NOT NULL AS has_followups,
                    to_regclass('public.lead_field_visits') IS NOT NULL AS has_visits,
                    to_regclass('public.lead_field_visit_routes') IS NOT NULL AS has_routes,
                    to_regclass('public.lead_business_profiles') IS NOT NULL AS has_bp,
                    to_regclass('public.lead_business_profile_audit') IS NOT NULL AS has_bp_audit,
                    to_regclass('public.lead_duplicate_reviews') IS NOT NULL AS has_dup,
                    to_regclass('public.lead_business_profile_options') IS NOT NULL AS has_bpo,
                    to_regclass('public.lead_priority_options') IS NOT NULL AS has_prio,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'lead_stage'
                    ) AS has_lead_stage,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'is_archived'
                    ) AS has_is_archived,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_import_batches' AND column_name = 'upload_code'
                    ) AS has_upload_code,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_followups' AND column_name = 'call_outcome'
                    ) AS has_call_outcome,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_business_profiles' AND column_name = 'route_records'
                    ) AS has_route_records,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_business_profiles' AND column_name = 'modified_at'
                    ) AS has_bp_modified_at,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_business_profiles' AND column_name = 'modified_by'
                    ) AS has_bp_modified_by,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_business_profiles' AND column_name = 'customer_code'
                    ) AS has_bp_customer_code,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_business_profiles' AND column_name = 'email_id'
                    ) AS has_bp_email_id,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_business_profiles' AND column_name = 'additional_contact'
                    ) AS has_bp_additional_contact,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'lead_business_profiles' AND column_name = 'designation'
                    ) AS has_bp_designation
            `);
            const c = check.rows[0] || {};
            if (
                c.has_sources && c.has_batches && c.has_counters && c.has_leads &&
                c.has_audit && c.has_followups && c.has_visits && c.has_routes &&
                c.has_bp && c.has_bp_audit && c.has_dup && c.has_bpo && c.has_prio &&
                c.has_lead_stage && c.has_is_archived && c.has_upload_code &&
                c.has_call_outcome && c.has_route_records && c.has_bp_modified_at && c.has_bp_modified_by &&
                c.has_bp_customer_code && c.has_bp_email_id && c.has_bp_additional_contact && c.has_bp_designation
            ) {
                needsFullMigration = false;
            }
        } catch (checkErr) {
            console.warn("[LEAD SCHEMA FAST-CHECK WARN]", checkErr?.message || checkErr);
        }

        const performanceIndexes = [
            `CREATE INDEX IF NOT EXISTS ix_leads_company_stage_active ON public.leads (company_id, lead_stage) WHERE COALESCE(is_archived, FALSE) = FALSE`,
            `CREATE INDEX IF NOT EXISTS ix_lead_followups_latest ON public.lead_followups (company_id, lead_id, created_at DESC, followup_id DESC)`
        ];

        if (!needsFullMigration) {
            for (const idxSql of performanceIndexes) {
                try { await pool.query(idxSql); } catch (idxErr) {
                    console.warn("[LEAD SCHEMA INDEX WARN]", idxErr?.message || idxErr);
                }
            }
            schemaEnsured = true;
            schemaLastFailedAt = 0;
            return;
        }

        const criticalStatements = [
            `CREATE TABLE IF NOT EXISTS public.lead_sources (
                source_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                source_code VARCHAR(40) NOT NULL,
                source_name VARCHAR(120) NOT NULL,
                source_description TEXT NOT NULL DEFAULT '',
                status VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                created_by VARCHAR(120),
                created_by_user_id BIGINT,
                modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                modified_by VARCHAR(120),
                modified_by_user_id BIGINT
            )`,
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_lead_sources_company_code ON public.lead_sources (company_id, source_code)`,
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_lead_sources_company_name ON public.lead_sources (company_id, LOWER(TRIM(source_name)))`,
            `CREATE INDEX IF NOT EXISTS ix_lead_sources_company_status ON public.lead_sources (company_id, status, source_name)`,
            `CREATE TABLE IF NOT EXISTS public.lead_import_batches (
                batch_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                file_name VARCHAR(255),
                entry_method VARCHAR(32) NOT NULL DEFAULT 'excel_upload',
                total_rows INTEGER NOT NULL DEFAULT 0,
                inserted_count INTEGER NOT NULL DEFAULT 0,
                duplicate_hold_count INTEGER NOT NULL DEFAULT 0,
                error_count INTEGER NOT NULL DEFAULT 0,
                uploaded_by VARCHAR(120),
                uploaded_by_user_id BIGINT,
                uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_import_daily_counters (
                company_id BIGINT NOT NULL,
                upload_date DATE NOT NULL,
                last_number INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (company_id, upload_date)
            )`,
            `CREATE TABLE IF NOT EXISTS public.leads (
                lead_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                branch_id BIGINT,
                lead_code VARCHAR(40) NOT NULL,
                source_id BIGINT REFERENCES public.lead_sources(source_id) ON DELETE SET NULL,
                lead_source VARCHAR(120) DEFAULT '',
                company_name VARCHAR(240) DEFAULT '',
                contact_person_name VARCHAR(180) DEFAULT '',
                contact_number VARCHAR(60) DEFAULT '',
                address TEXT DEFAULT '',
                additional_info TEXT DEFAULT '',
                additional_info_verified BOOLEAN NOT NULL DEFAULT FALSE,
                entry_method VARCHAR(32) NOT NULL DEFAULT 'manual',
                verification_status VARCHAR(40) NOT NULL DEFAULT 'Unverified',
                priority_code VARCHAR(80),
                latest_outcome VARCHAR(140),
                latest_remark TEXT,
                last_followup_at TIMESTAMPTZ,
                followup_count INTEGER NOT NULL DEFAULT 0,
                import_batch_id BIGINT REFERENCES public.lead_import_batches(batch_id) ON DELETE SET NULL,
                merged_into_lead_id BIGINT REFERENCES public.leads(lead_id) ON DELETE SET NULL,
                created_by VARCHAR(120),
                created_by_user_id BIGINT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_by VARCHAR(120),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_audit_log (
                audit_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                field_name VARCHAR(80) NOT NULL,
                old_value TEXT DEFAULT '',
                new_value TEXT DEFAULT '',
                change_source VARCHAR(60) NOT NULL DEFAULT 'Manual Edit',
                modified_by VARCHAR(120),
                modified_by_user_id BIGINT,
                modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_followups (
                followup_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                followup_date DATE NOT NULL DEFAULT CURRENT_DATE,
                next_followup_date DATE,
                outcome VARCHAR(140) DEFAULT '',
                remarks TEXT DEFAULT '',
                assigned_priority VARCHAR(80),
                recorded_by VARCHAR(120),
                recorded_by_user_id BIGINT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_field_visits (
                visit_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE RESTRICT,
                visit_code VARCHAR(40) NOT NULL,
                visit_date DATE NOT NULL DEFAULT CURRENT_DATE,
                visited_by VARCHAR(120),
                visited_by_user_id BIGINT,
                person_met VARCHAR(180) DEFAULT '',
                designation VARCHAR(120) DEFAULT '',
                nature_of_business VARCHAR(200) DEFAULT '',
                industry_sector VARCHAR(180) DEFAULT '',
                main_products TEXT DEFAULT '',
                transport_requirement TEXT DEFAULT '',
                existing_transport_arrangement TEXT DEFAULT '',
                current_transport_problems TEXT DEFAULT '',
                business_expectation TEXT DEFAULT '',
                discussion_details TEXT DEFAULT '',
                remarks TEXT DEFAULT '',
                info_reliability VARCHAR(30) DEFAULT '',
                created_by VARCHAR(120),
                created_by_user_id BIGINT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_field_visit_routes (
                route_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                visit_id BIGINT NOT NULL REFERENCES public.lead_field_visits(visit_id) ON DELETE CASCADE,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE RESTRICT,
                pickup_location VARCHAR(240) DEFAULT '',
                delivery_location VARCHAR(240) DEFAULT '',
                frequency VARCHAR(140) DEFAULT '',
                approx_load VARCHAR(140) DEFAULT '',
                vehicle_requirement VARCHAR(140) DEFAULT '',
                reliability VARCHAR(30) DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_business_profiles (
                business_profile_id BIGSERIAL PRIMARY KEY, company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                profile_data JSONB NOT NULL DEFAULT '{}'::jsonb, route_records JSONB NOT NULL DEFAULT '[]'::jsonb,
                recorded_by VARCHAR(120), recorded_by_user_id BIGINT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                modified_by VARCHAR(120), modified_by_user_id BIGINT, modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                UNIQUE(company_id,lead_id)
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_business_profile_audit (
                audit_id BIGSERIAL PRIMARY KEY, business_profile_id BIGINT NOT NULL,
                company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                previous_profile_data JSONB NOT NULL DEFAULT '{}'::jsonb, updated_profile_data JSONB NOT NULL DEFAULT '{}'::jsonb,
                previous_routes JSONB NOT NULL DEFAULT '[]'::jsonb, updated_routes JSONB NOT NULL DEFAULT '[]'::jsonb,
                modified_by VARCHAR(120), modified_by_user_id BIGINT, modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_duplicate_reviews (
                review_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                matched_lead_id BIGINT REFERENCES public.leads(lead_id) ON DELETE SET NULL,
                match_type VARCHAR(40) NOT NULL DEFAULT 'word_match',
                match_reason TEXT DEFAULT '',
                review_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
                checker_remark TEXT DEFAULT '',
                reviewed_by VARCHAR(120),
                reviewed_by_user_id BIGINT,
                reviewed_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_business_profile_options (
                option_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                field_no SMALLINT NOT NULL CHECK (field_no BETWEEN 1 AND 60),
                option_value VARCHAR(180) NOT NULL,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                created_by VARCHAR(120),
                created_by_user_id BIGINT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE TABLE IF NOT EXISTS public.lead_priority_options (
                priority_id SERIAL PRIMARY KEY,
                priority_code VARCHAR(40) NOT NULL UNIQUE,
                priority_label VARCHAR(120) NOT NULL,
                display_order INTEGER NOT NULL DEFAULT 1,
                is_active BOOLEAN NOT NULL DEFAULT TRUE
            )`
        ];

        const optionalMigrations = [
            `ALTER TABLE public.lead_import_batches ADD COLUMN IF NOT EXISTS upload_code VARCHAR(64)`,
            `ALTER TABLE public.lead_import_batches ALTER COLUMN upload_code TYPE VARCHAR(64)`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS source_id BIGINT REFERENCES public.lead_sources(source_id) ON DELETE SET NULL`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS lead_stage VARCHAR(32) NOT NULL DEFAULT 'CALL_VERIFICATION'`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archived_by VARCHAR(120)`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archived_reason TEXT`,
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_company_code ON public.leads (company_id, lead_code)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_status ON public.leads (company_id, verification_status, created_at DESC)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_batch ON public.leads (company_id, import_batch_id)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_source ON public.leads (company_id, source_id)`,
            `CREATE INDEX IF NOT EXISTS ix_lead_audit_lead ON public.lead_audit_log (company_id, lead_id, modified_at DESC)`,
            `ALTER TABLE public.lead_followups ADD COLUMN IF NOT EXISTS next_followup_date DATE`,
            `ALTER TABLE public.lead_followups ADD COLUMN IF NOT EXISTS call_outcome VARCHAR(140) DEFAULT ''`,
            `ALTER TABLE public.lead_followups ADD COLUMN IF NOT EXISTS business_classification VARCHAR(140) DEFAULT ''`,
            `CREATE INDEX IF NOT EXISTS ix_lead_followups_lead ON public.lead_followups (company_id, lead_id, created_at DESC)`,
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_lead_field_visits_code ON public.lead_field_visits (company_id, visit_code)`,
            `CREATE INDEX IF NOT EXISTS ix_lead_field_visits_lead ON public.lead_field_visits (company_id, lead_id, visit_date DESC, created_at DESC)`,
            `CREATE INDEX IF NOT EXISTS ix_lead_visit_routes_visit ON public.lead_field_visit_routes (company_id, visit_id)`,
            // Additive compatibility migration for older Business Profile table versions.
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS route_records JSONB NOT NULL DEFAULT '[]'::jsonb`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS modified_by VARCHAR(120)`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS modified_by_user_id BIGINT`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS record_date TIMESTAMPTZ`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS last_modified_by VARCHAR(120)`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS last_modified_by_user_id BIGINT`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS last_modified_date TIMESTAMPTZ`,
            `UPDATE public.lead_business_profiles
             SET modified_at = COALESCE(last_modified_date, record_date, modified_at),
                 modified_by = COALESCE(last_modified_by, recorded_by, modified_by),
                 modified_by_user_id = COALESCE(last_modified_by_user_id, recorded_by_user_id, modified_by_user_id)
             WHERE (
                 (modified_at IS NULL AND (last_modified_date IS NOT NULL OR record_date IS NOT NULL))
                 OR (modified_by IS NULL AND (last_modified_by IS NOT NULL OR recorded_by IS NOT NULL))
                 OR (modified_by_user_id IS NULL AND (last_modified_by_user_id IS NOT NULL OR recorded_by_user_id IS NOT NULL))
             )`,
            `CREATE INDEX IF NOT EXISTS ix_lead_business_profiles_company ON public.lead_business_profiles(company_id,modified_at DESC)`,
            // Additive compatibility for earlier audit-table layouts.
            `ALTER TABLE public.lead_business_profile_audit ADD COLUMN IF NOT EXISTS business_profile_id BIGINT`,
            `ALTER TABLE public.lead_business_profile_audit ADD COLUMN IF NOT EXISTS previous_routes JSONB NOT NULL DEFAULT '[]'::jsonb`,
            `ALTER TABLE public.lead_business_profile_audit ADD COLUMN IF NOT EXISTS updated_routes JSONB NOT NULL DEFAULT '[]'::jsonb`,
            `CREATE INDEX IF NOT EXISTS ix_lead_business_profile_audit_lead ON public.lead_business_profile_audit(company_id,lead_id,modified_at DESC)`,
            `CREATE INDEX IF NOT EXISTS ix_lead_dup_reviews_company_status ON public.lead_duplicate_reviews (company_id, review_status, created_at DESC)`,
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_obp_profile_option_value ON public.lead_business_profile_options (company_id, field_no, LOWER(TRIM(option_value)))`,
            `CREATE INDEX IF NOT EXISTS ix_obp_profile_options_active ON public.lead_business_profile_options (company_id, field_no, is_active, option_value)`,
            // Customer Business Foundation identity extensions (permanent Customer ID + additional contact details).
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS customer_code VARCHAR(40)`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS email_id VARCHAR(180) NOT NULL DEFAULT ''`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS additional_contact VARCHAR(120) NOT NULL DEFAULT ''`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS designation VARCHAR(120) NOT NULL DEFAULT ''`,
            `UPDATE public.lead_business_profiles SET customer_code = 'CUST-' || LPAD(business_profile_id::text, 4, '0') WHERE customer_code IS NULL OR TRIM(customer_code) = ''`,
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_lbp_company_customer_code ON public.lead_business_profiles (company_id, customer_code) WHERE customer_code IS NOT NULL`,
            `DO $$ DECLARE cname text; BEGIN
                FOR cname IN
                    SELECT con.conname FROM pg_constraint con
                    JOIN pg_class rel ON rel.oid = con.conrelid
                    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
                    WHERE nsp.nspname = 'public' AND rel.relname = 'lead_business_profile_options'
                      AND con.contype = 'c' AND pg_get_constraintdef(con.oid) ILIKE '%field_no%'
                LOOP
                    EXECUTE format('ALTER TABLE public.lead_business_profile_options DROP CONSTRAINT IF EXISTS %I', cname);
                END LOOP;
                ALTER TABLE public.lead_business_profile_options ADD CONSTRAINT chk_obp_option_field_no CHECK (field_no BETWEEN 1 AND 60);
             END $$`,
            ...performanceIndexes,
            // Remove meaningless P-01..P-18 placeholder priority options; keep priority unassigned until finalized.
            `DELETE FROM public.lead_priority_options WHERE priority_label ILIKE '%Unassigned Final Label%' OR priority_label ILIKE '%To be finalized%'`
        ];

        for (const sql of criticalStatements) {
            await pool.query(sql);
        }
        for (const sql of optionalMigrations) {
            try {
                await pool.query(sql);
            } catch (migErr) {
                console.warn("[LEAD SCHEMA MIGRATION WARN]", migErr?.code || "", migErr?.message || migErr);
            }
        }
        schemaEnsured = true;
        schemaLastFailedAt = 0;
    })().catch(err => {
        schemaPromise = null;
        schemaLastFailedAt = Date.now();
        throw err;
    });
    return schemaPromise;
}

async function generateNextLeadCode(client, companyId) {
    const year = new Date().getFullYear();
    const prefix = `LD-${year}-`;
    const r = await client.query(
        `SELECT lead_code FROM public.leads WHERE company_id = $1 AND lead_code LIKE $2`,
        [companyId, `${prefix}%`]
    );
    let maxSeq = 0;
    for (const row of r.rows) {
        const tail = String(row.lead_code || "").slice(prefix.length);
        const n = parseInt(tail, 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

async function generateNextSourceCode(client, companyId) {
    const prefix = "LS-";
    const r = await client.query(
        `SELECT source_code FROM public.lead_sources WHERE company_id = $1 AND source_code LIKE $2`,
        [companyId, `${prefix}%`]
    );
    let maxSeq = 0;
    for (const row of r.rows) {
        const tail = String(row.source_code || "").slice(prefix.length);
        const n = parseInt(tail, 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

async function generateNextCustomerCode(client, companyId) {
    const prefix = "CUST-";
    const r = await client.query(
        `SELECT customer_code FROM public.lead_business_profiles WHERE company_id = $1 AND customer_code LIKE $2`,
        [companyId, `${prefix}%`]
    );
    let maxSeq = 0;
    for (const row of r.rows) {
        const tail = String(row.customer_code || "").slice(prefix.length);
        const n = parseInt(tail, 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

async function generateNextVisitCode(client, companyId) {
    const year = new Date().getFullYear();
    const prefix = `VIS-${year}-`;
    const r = await client.query(
        `SELECT visit_code FROM public.lead_field_visits WHERE company_id = $1 AND visit_code LIKE $2`,
        [companyId, `${prefix}%`]
    );
    let maxSeq = 0;
    for (const row of r.rows) {
        const tail = String(row.visit_code || "").slice(prefix.length);
        const n = parseInt(tail, 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

const VALID_RELIABILITY = new Set(["", "Confirmed", "Approximate", "Unconfirmed"]);

function validateImportRow(raw, activeSourceMap, options = {}) {
    const allowUnlistedSource = options.allowUnlistedSource !== false;
    const lead_source = cleanStr(raw.lead_source ?? raw["Lead Source"], 120);
    const company_name = cleanStr(raw.company_name ?? raw["Company Name"], 240);
    const contact_person_name = cleanStr(raw.contact_person_name ?? raw["Contact Person Name"], 180);
    const contact_number = cleanStr(raw.contact_number ?? raw["Contact Person Contact Number"], 60);
    const address = cleanText(raw.address ?? raw["Address"], 2000);
    const additional_info = "";
    const errors = [];
    const warnings = [];

    if (!company_name && !contact_person_name && !contact_number) {
        return {
            isEmpty: true,
            errors: [],
            warnings: [],
            lead_source, company_name, contact_person_name, contact_number, address, additional_info, matchedSource: null
        };
    }
    if (!company_name) errors.push("Company Name is required.");
    if (contact_number) {
        const digits = contact_number.replace(/\D+/g, "");
        if (!/^[0-9+()\s-]+$/.test(contact_number) || digits.length < 7 || digits.length > 15) {
            errors.push("Invalid contact number format (expected 7–15 digits).");
        }
    }
    let matchedSource = null;
    if (lead_source) {
        matchedSource = activeSourceMap.get(lead_source.toLowerCase()) || null;
        if (!matchedSource) {
            if (allowUnlistedSource) {
                warnings.push(`Unlisted Lead Source "${lead_source}" kept as text.`);
            } else {
                errors.push(`Unknown or inactive Lead Source "${lead_source}". Create/activate it in MASTER → Lead Source Master first.`);
            }
        }
    } else {
        warnings.push("Lead Source is blank (optional, can be assigned later).");
    }
    return {
        isEmpty: false,
        errors,
        warnings,
        lead_source, company_name, contact_person_name, contact_number, address, additional_info, matchedSource
    };
}

async function recordLeadAuditDiff(client, { companyId, leadId, oldRow, newValues, changeSource, actor, actorId }) {
    const fields = [
        ["lead_source", "Lead Source"],
        ["company_name", "Company Name"],
        ["contact_person_name", "Contact Person Name"],
        ["contact_number", "Contact Person Contact Number"],
        ["address", "Address"],
        ["additional_info", "Additional Information"]
    ];
    const entries = [];
    for (const [key, label] of fields) {
        const prev = String(oldRow?.[key] ?? "").trim();
        const next = String(newValues?.[key] ?? "").trim();
        if (prev !== next) {
            await client.query(
                `INSERT INTO public.lead_audit_log (
                    company_id, lead_id, field_name, old_value, new_value, change_source, modified_by, modified_by_user_id
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
                [companyId, leadId, label, prev, next, changeSource, actor, actorId]
            );
            entries.push({ field_name: label, old_value: prev, new_value: next });
        }
    }
    return entries;
}

async function getPriorities(pool) {
    const r = await pool.query(
        `SELECT priority_code, priority_label, display_order, is_active
         FROM public.lead_priority_options
         WHERE is_active = TRUE
           AND priority_label NOT ILIKE '%Unassigned Final Label%'
           AND priority_label NOT ILIKE '%To be finalized%'
         ORDER BY display_order ASC`
    );
    return r.rows;
}

async function getActiveSources(pool, companyId) {
    const r = await pool.query(
        `SELECT source_id, source_code, source_name, source_description, status
         FROM public.lead_sources
         WHERE company_id = $1 AND status = 'Active'
         ORDER BY LOWER(source_name) ASC`,
        [companyId]
    );
    return r.rows;
}

function getActiveCompanyId(req, session, parsedUrl) {
    const fromSession = Number(session?.companyId || session?.active_company_id || 0);
    if (fromSession > 0) return fromSession;
    const fromQuery = Number(parsedUrl?.searchParams?.get("company_id") || 0);
    if (fromQuery > 0) return fromQuery;
    const fromHdr = Number(req.headers["x-company-id"] || 0);
    return fromHdr > 0 ? fromHdr : 0;
}

async function handleRequest({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess }) {
    const isLeadSourcesRoute = urlPath === "/api/lead-sources" || urlPath.startsWith("/api/lead-sources/");
    const isLeadsRoute = urlPath === "/api/leads" || urlPath.startsWith("/api/leads/");
    if (!isLeadSourcesRoute && !isLeadsRoute) return false;

    const parsedUrl = new URL(req.url, "http://localhost");
    const method = req.method;

    // Template downloads do not require DB mutation.
    if (method === "GET" && urlPath === "/api/leads/template.xlsx") {
        const buffer = await buildXlsxTemplate();
        res.writeHead(200, {
            "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": 'attachment; filename="RAJA_ERP_Lead_Import_Template.xlsx"',
            "Content-Length": buffer.length,
            "Cache-Control": "no-store"
        });
        res.end(buffer);
        return true;
    }

    if (method === "GET" && urlPath === "/api/leads/template.csv") {
        const csv = buildCsvTemplate();
        res.writeHead(200, {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="RAJA_ERP_Lead_Import_Template.csv"',
            "Cache-Control": "no-store"
        });
        res.end(csv);
        return true;
    }

    try {
        const companyId = getActiveCompanyId(req, session, parsedUrl);
        if (!companyId) {
            return deny(res, 400, "SELECT AN ACTIVE COMPANY FIRST");
        }
        if (typeof hasCompanyAccess === "function" && !(await hasCompanyAccess(user, companyId))) {
            return deny(res, 403, "NO ACCESS TO SELECTED COMPANY");
        }

        if (method === "GET") {
            await ensureSchema(pool).catch(err => {
                console.warn("[LEAD SCHEMA READ WARN]", err?.code || "", err?.message || err);
            });
        } else {
            await ensureSchema(pool);
        }
        const actor = cleanStr(user?.full_name || user?.username || "SYSTEM", 120);
        const actorId = user?.user_id ? Number(user.user_id) : null;
        const activeBranchId = Number(session?.branchId || session?.active_branch_id || 0) || null;

        // =============================================================
        // OPEN LEAD BUSINESS PROFILE — COMPANY-SCOPED DYNAMIC DROPDOWN MASTER
        // =============================================================
        if (urlPath === "/api/leads/business-profile-options" && method === "GET") {
            const r = await pool.query(
                `SELECT field_no, option_value FROM public.lead_business_profile_options
                 WHERE company_id = $1 AND is_active = TRUE
                 ORDER BY field_no ASC, LOWER(option_value) ASC`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, options: r.rows });
        }

        if (urlPath === "/api/leads/business-profile-options" && method === "POST") {
            const body = await readBody(req, 64 * 1024);
            const fieldNo = Number(body.field_no);
            const optionValue = cleanStr(body.option_value, 180);
            if (!Number.isInteger(fieldNo) || fieldNo < 1 || fieldNo > 60) return deny(res, 400, "INVALID BUSINESS PROFILE FIELD");
            if (!optionValue) return deny(res, 400, "OPTION VALUE IS REQUIRED");
            const r = await pool.query(
                `INSERT INTO public.lead_business_profile_options
                    (company_id, field_no, option_value, created_by, created_by_user_id)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT DO NOTHING
                 RETURNING option_id, field_no, option_value, is_active, created_at`,
                [companyId, fieldNo, optionValue, actor, actorId]
            );
            let option = r.rows[0];
            if (!option) {
                const existing = await pool.query(
                    `SELECT option_id, field_no, option_value, is_active, created_at
                     FROM public.lead_business_profile_options
                     WHERE company_id = $1 AND field_no = $2 AND LOWER(TRIM(option_value)) = LOWER(TRIM($3))
                     LIMIT 1`,
                    [companyId, fieldNo, optionValue]
                );
                option = existing.rows[0];
            }
            return sendJson(res, 200, { success: true, option });
        }

        // =============================================================
        // LEAD SOURCE MASTER ROUTES (/api/lead-sources*)
        // =============================================================

        // Open Lead Business Profile endpoints — strictly reconciled to lead_stage = 'OPEN'.
        if (method === "GET" && urlPath === "/api/leads/business-profiles") {
            let r;
            try {
                r = await pool.query(
                    `SELECT l.lead_id, l.lead_code, l.source_id,
                            COALESCE(ls.source_name, l.lead_source, '') AS lead_source,
                            l.company_name, l.contact_person_name, l.contact_number, l.address,
                            l.verification_status, l.import_batch_id,
                            COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END) AS upload_code,
                            COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage,
                            COALESCE(latest_followup.call_outcome, '') AS call_outcome,
                            COALESCE(latest_followup.business_classification, '') AS business_classification,
                            COALESCE(latest_followup.remarks, l.latest_remark, '') AS latest_remark,
                            latest_followup.next_followup_date,
                            l.last_followup_at, l.updated_at, l.created_at,
                            (bp.business_profile_id IS NOT NULL) AS has_business_profile,
                            bp.business_profile_id,
                            COALESCE(NULLIF(TRIM(bp.customer_code), ''), CASE WHEN bp.business_profile_id IS NOT NULL THEN 'CUST-' || LPAD(bp.business_profile_id::text, 4, '0') ELSE NULL END) AS customer_code,
                            COALESCE(bp.email_id, '') AS email_id,
                            COALESCE(bp.additional_contact, '') AS additional_contact,
                            COALESCE(bp.designation, '') AS designation,
                            bp.modified_at AS bp_updated_at,
                            COALESCE(bp.modified_by, bp.recorded_by, '') AS bp_recorded_by,
                            CASE WHEN bp.route_records IS NOT NULL AND jsonb_typeof(bp.route_records) = 'array' THEN jsonb_array_length(bp.route_records) ELSE 0 END AS bp_route_count
                     FROM public.leads l
                     LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                     LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                     LEFT JOIN public.lead_business_profiles bp ON bp.company_id = l.company_id AND bp.lead_id = l.lead_id
                     LEFT JOIN (
                         SELECT DISTINCT ON (f.company_id, f.lead_id)
                                f.company_id, f.lead_id, f.call_outcome, f.business_classification, f.outcome, f.remarks, f.next_followup_date
                         FROM public.lead_followups f
                         WHERE f.company_id = $1
                         ORDER BY f.company_id, f.lead_id, f.created_at DESC, f.followup_id DESC
                     ) latest_followup ON latest_followup.company_id = l.company_id AND latest_followup.lead_id = l.lead_id
                     WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE AND COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'OPEN'
                     ORDER BY (bp.business_profile_id IS NOT NULL) ASC, l.updated_at DESC NULLS LAST, l.lead_id DESC LIMIT 5000`,
                    [companyId]
                );
            } catch (primaryErr) {
                const pgCode = String(primaryErr?.code || "");
                console.error("[OBP OPEN LEADS PRIMARY QUERY ERROR]", {
                    companyId, code: pgCode, table: primaryErr?.table || null,
                    column: primaryErr?.column || null, message: primaryErr?.message || String(primaryErr)
                });
                if (pgCode === "42P01" || pgCode === "42703") {
                    r = await pool.query(
                        `SELECT l.lead_id, l.lead_code, l.source_id,
                                COALESCE(l.lead_source, '') AS lead_source,
                                l.company_name, l.contact_person_name, l.contact_number, l.address,
                                l.verification_status, l.import_batch_id,
                                CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END AS upload_code,
                                COALESCE(l.lead_stage, 'OPEN') AS lead_stage,
                                '' AS call_outcome, '' AS business_classification,
                                COALESCE(l.latest_remark, '') AS latest_remark,
                                NULL::date AS next_followup_date,
                                l.last_followup_at, l.updated_at, l.created_at,
                                FALSE AS has_business_profile,
                                NULL::bigint AS business_profile_id,
                                NULL::varchar AS customer_code,
                                '' AS email_id,
                                '' AS additional_contact,
                                '' AS designation,
                                NULL::timestamptz AS bp_updated_at,
                                '' AS bp_recorded_by,
                                0 AS bp_route_count
                         FROM public.leads l
                         WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE AND COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'OPEN'
                         ORDER BY l.updated_at DESC NULLS LAST, l.lead_id DESC LIMIT 5000`,
                        [companyId]
                    );
                } else {
                    throw primaryErr;
                }
            }

            const profileDoneCount = r.rows.filter(x => x.has_business_profile).length;
            const pendingProfileCount = r.rows.length - profileDoneCount;
            let sum = {
                open_count: r.rows.length,
                closed_count: 0,
                pending_call_count: 0,
                profile_completed_count: profileDoneCount,
                pending_profile_count: pendingProfileCount
            };
            try {
                const sumRes = await pool.query(
                    `SELECT
                        COUNT(*) FILTER (WHERE COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'OPEN')::int AS open_count,
                        COUNT(*) FILTER (WHERE COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'CLOSED')::int AS closed_count,
                        COUNT(*) FILTER (WHERE COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'CALL_VERIFICATION')::int AS pending_call_count
                     FROM public.leads l
                     WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE`,
                    [companyId]
                );
                if (sumRes.rows[0]) {
                    sum = {
                        ...sum,
                        open_count: Number(sumRes.rows[0].open_count ?? r.rows.length),
                        closed_count: Number(sumRes.rows[0].closed_count ?? 0),
                        pending_call_count: Number(sumRes.rows[0].pending_call_count ?? 0)
                    };
                }
            } catch (sumErr) {
                console.warn("[OBP OPEN LEADS SUMMARY WARN]", sumErr?.code || "", sumErr?.message || sumErr);
            }
            return sendJson(res, 200, {
                success: true,
                leads: r.rows,
                summary: sum
            });
        }
        // Dedicated Entry Register endpoint for saved Business Profiles (OBP-01 → 02 · Entry Register).
        if (method === "GET" && urlPath === "/api/leads/business-profiles/register") {
            let r;
            try {
                r = await pool.query(
                    `SELECT bp.business_profile_id, bp.lead_id, bp.profile_data, bp.route_records,
                            COALESCE(NULLIF(TRIM(bp.customer_code), ''), 'CUST-' || LPAD(bp.business_profile_id::text, 4, '0')) AS customer_code,
                            COALESCE(bp.email_id, '') AS email_id,
                            COALESCE(bp.additional_contact, '') AS additional_contact,
                            COALESCE(bp.designation, '') AS designation,
                            CASE WHEN bp.route_records IS NOT NULL AND jsonb_typeof(bp.route_records) = 'array' THEN jsonb_array_length(bp.route_records) ELSE 0 END AS route_count,
                            COALESCE(bp.recorded_by, '') AS recorded_by,
                            COALESCE(bp.modified_by, bp.recorded_by, '') AS modified_by,
                            bp.created_at AS bp_created_at,
                            bp.modified_at AS bp_updated_at,
                            l.lead_code, l.source_id,
                            COALESCE(ls.source_name, l.lead_source, '') AS lead_source,
                            l.company_name, l.contact_person_name, l.contact_number, l.address,
                            COALESCE(l.lead_stage, 'OPEN') AS lead_stage,
                            l.import_batch_id,
                            COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END) AS upload_code
                     FROM public.lead_business_profiles bp
                     INNER JOIN public.leads l ON l.company_id = bp.company_id AND l.lead_id = bp.lead_id
                     LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                     LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                     WHERE bp.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE
                     ORDER BY bp.modified_at DESC NULLS LAST, bp.business_profile_id DESC LIMIT 5000`,
                    [companyId]
                );
            } catch (regErr) {
                const pgCode = String(regErr?.code || "");
                console.error("[OBP REGISTER QUERY ERROR]", {
                    companyId, code: pgCode, table: regErr?.table || null,
                    column: regErr?.column || null, message: regErr?.message || String(regErr)
                });
                if (pgCode === "42P01") {
                    r = { rows: [] };
                } else {
                    throw regErr;
                }
            }
            let pendingOpenLeads = 0;
            try {
                const pendingRes = await pool.query(
                    `SELECT COUNT(*)::int AS pending_open_leads
                     FROM public.leads l
                     LEFT JOIN public.lead_business_profiles bp ON bp.company_id = l.company_id AND bp.lead_id = l.lead_id
                     WHERE l.company_id = $1
                       AND COALESCE(l.is_archived, FALSE) = FALSE
                       AND COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'OPEN'
                       AND bp.business_profile_id IS NULL`,
                    [companyId]
                );
                pendingOpenLeads = Number(pendingRes.rows[0]?.pending_open_leads || 0);
            } catch (pendErr) {
                console.warn("[OBP REGISTER PENDING COUNT WARN]", pendErr?.code || "", pendErr?.message || pendErr);
            }
            const rows = r.rows.map(row => {
                const pd = (row.profile_data && typeof row.profile_data === "object") ? row.profile_data : {};
                return {
                    ...row,
                    industry: Array.isArray(pd["1"]) ? pd["1"].join(", ") : String(pd["1"] || ""),
                    nature_of_business: Array.isArray(pd["2"]) ? pd["2"].join(", ") : String(pd["2"] || ""),
                    nature_of_goods: Array.isArray(pd["5"]) ? pd["5"].join(", ") : String(pd["5"] || ""),
                    goods_movement_type: String(pd["7"] || ""),
                    requirement_frequency: String(pd["8"] || ""),
                    expected_monthly_trips: pd["9"] ?? "",
                    expected_monthly_quantity: pd["10"] ?? "",
                    vehicle_type: Array.isArray(pd["12"]) ? pd["12"].join(", ") : String(pd["12"] || ""),
                    mode_of_transport: Array.isArray(pd["4"]) ? pd["4"].join(", ") : String(pd["4"] || ""),
                    load_type: String(pd["15"] || ""),
                    origin_location: String(pd["17"] || ""),
                    destination_location: String(pd["18"] || ""),
                    current_arrangement: String(pd["29"] || ""),
                    problems: Array.isArray(pd["30"]) ? pd["30"].join(", ") : String(pd["30"] || ""),
                    observation_remarks: String(pd["35"] || ""),
                    next_date: String(pd["37"] || ""),
                    bidding_tendering: String(pd["44"] || ""),
                    bidding_online: String(pd["45"] || ""),
                    bidding_portal_link: String(pd["46"] || ""),
                    dangerous_goods: String(pd["47"] || ""),
                    dangerous_goods_class: Array.isArray(pd["48"]) ? pd["48"].join(", ") : String(pd["48"] || ""),
                    dg_remarks: String(pd["49"] || ""),
                    assessment: String(pd["36"] || ""),
                    monthly_value: pd["33"] || "",
                    annual_value: pd["34"] || ""
                };
            });
            const highPotential = rows.filter(x => x.assessment === "High Business Potential").length;
            const withNextDate = rows.filter(x => Boolean(String(x.next_date || "").trim())).length;
            const biddingCount = rows.filter(x => String(x.bidding_tendering || "").toLowerCase() === "yes").length;
            const dgCount = rows.filter(x => String(x.dangerous_goods || "").toLowerCase() === "yes").length;
            const totalRoutes = rows.reduce((sum, x) => sum + Number(x.route_count || 0), 0);
            return sendJson(res, 200, {
                success: true,
                entries: rows,
                summary: {
                    total_profiles: rows.length,
                    high_potential: highPotential,
                    with_next_date: withNextDate,
                    bidding_count: biddingCount,
                    dg_count: dgCount,
                    total_routes: totalRoutes,
                    pending_open_leads: pendingOpenLeads
                }
            });
        }
        const businessProfileMatch = urlPath.match(/^\/api\/leads\/(\d+)\/business-profile$/);
        if(businessProfileMatch){
            const leadId=Number(businessProfileMatch[1]);
            if(!Number.isSafeInteger(leadId)||leadId<1)return deny(res,400,"INVALID LEAD ID");
            if(method==="GET"){
                const lr=await pool.query(
                    `SELECT l.lead_id,l.lead_code,l.source_id,COALESCE(ls.source_name,l.lead_source,'') AS lead_source,
                            l.company_name,l.contact_person_name,l.contact_number,l.address,
                            COALESCE(l.lead_stage,'CALL_VERIFICATION') AS lead_stage,
                            COALESCE(NULLIF(TRIM(b.upload_code),''),CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-'||LPAD(l.import_batch_id::text,3,'0') ELSE 'MANUAL' END) AS upload_code
                     FROM public.leads l
                     LEFT JOIN public.lead_sources ls ON ls.company_id=l.company_id AND ls.source_id=l.source_id
                     LEFT JOIN public.lead_import_batches b ON b.company_id=l.company_id AND b.batch_id=l.import_batch_id
                     WHERE l.company_id=$1 AND l.lead_id=$2 AND COALESCE(l.is_archived,FALSE)=FALSE`,
                    [companyId,leadId]
                );
                if(!lr.rowCount)return deny(res,404,"OPEN LEAD NOT FOUND");
                const bp=(await pool.query("SELECT * FROM public.lead_business_profiles WHERE company_id=$1 AND lead_id=$2",[companyId,leadId])).rows[0]||null;
                const audit=(await pool.query("SELECT audit_id,previous_profile_data,updated_profile_data,modified_by,modified_at FROM public.lead_business_profile_audit WHERE company_id=$1 AND lead_id=$2 ORDER BY modified_at DESC LIMIT 100",[companyId,leadId])).rows;
                const leadAudit=(await pool.query("SELECT audit_id,field_name,old_value,new_value,modified_by,modified_at FROM public.lead_audit_log WHERE company_id=$1 AND lead_id=$2 ORDER BY modified_at DESC LIMIT 100",[companyId,leadId])).rows;
                const leadRow=lr.rows[0];
                const custCode=bp?(String(bp.customer_code||"").trim()||("CUST-"+String(bp.business_profile_id).padStart(4,"0"))):null;
                return sendJson(res,200,{
                    success:true,
                    lead:{
                        ...(bp||{}),
                        ...leadRow,
                        lead_id:leadId,
                        customer_code:custCode,
                        email_id:bp?.email_id||"",
                        additional_contact:bp?.additional_contact||"",
                        designation:bp?.designation||"",
                        profile_data:bp?.profile_data||{}
                    },
                    routes:bp?.route_records||[],
                    auditHistory:audit,
                    leadAuditHistory:leadAudit
                });
            }
            if(method==="POST"||method==="PUT"){
                const body=await readBody(req,2*1024*1024),client=await pool.connect();
                try{
                    await client.query("BEGIN");
                    await client.query("SET LOCAL statement_timeout = '20000'");
                    await client.query("SELECT pg_advisory_xact_lock(hashtext('cust_foundation:' || $1::text))",[companyId]);
                    const oldRes=await client.query("SELECT lead_id,lead_code,source_id,lead_source,company_name,contact_person_name,contact_number,address,COALESCE(lead_stage,'OPEN') AS lead_stage FROM public.leads WHERE company_id=$1 AND lead_id=$2 AND COALESCE(is_archived,FALSE)=FALSE FOR UPDATE",[companyId,leadId]);
                    if(!oldRes.rowCount){await client.query("ROLLBACK");return deny(res,404,"OPEN LEAD NOT FOUND");}
                    const old=oldRes.rows[0];
                    const rawSourceId=(body.source_id!==undefined&&body.source_id!==null&&body.source_id!=="")?Number(body.source_id):null;
                    let resolvedSourceId=old.source_id||null;
                    let resolvedSourceName=cleanStr(body.lead_source,120)||String(old.lead_source||"");
                    if(rawSourceId!==null){
                        if(!Number.isSafeInteger(rawSourceId)||rawSourceId<1){await client.query("ROLLBACK");return deny(res,400,"INVALID LEAD SOURCE SELECTION");}
                        const srcRes=await client.query("SELECT source_id,source_name,status FROM public.lead_sources WHERE company_id=$1 AND source_id=$2",[companyId,rawSourceId]);
                        if(!srcRes.rows.length){await client.query("ROLLBACK");return deny(res,400,"SELECTED LEAD SOURCE NOT FOUND");}
                        const srcRow=srcRes.rows[0];
                        if(srcRow.status!=="Active"&&Number(old.source_id)!==Number(srcRow.source_id)){await client.query("ROLLBACK");return deny(res,400,"SELECTED LEAD SOURCE IS INACTIVE. SELECT AN ACTIVE SOURCE.");}
                        resolvedSourceId=srcRow.source_id;
                        resolvedSourceName=srcRow.source_name;
                    }
                    const data={lead_source:resolvedSourceName,company_name:cleanStr(body.company_name,240),contact_person_name:cleanStr(body.contact_person_name,180),contact_number:String(old.contact_number||""),address:cleanText(body.address,1000)};
                    if(!data.company_name){await client.query("ROLLBACK");return deny(res,400,"COMPANY NAME IS REQUIRED");}
                    for(const key of Object.keys(data))if(String(old[key]||"")!==data[key])await client.query("INSERT INTO public.lead_audit_log(company_id,lead_id,field_name,old_value,new_value,change_source,modified_by,modified_by_user_id) VALUES($1,$2,$3,$4,$5,'Customer Business Foundation',$6,$7)",[companyId,leadId,key,String(old[key]||""),data[key],actor,actorId]);
                    const updated=await client.query("UPDATE public.leads SET source_id=$3,lead_source=$4,company_name=$5,contact_person_name=$6,contact_number=$7,address=$8,updated_by=$9,updated_at=NOW() WHERE company_id=$1 AND lead_id=$2 RETURNING lead_id,lead_code,source_id,lead_source,company_name,contact_person_name,contact_number,address,COALESCE(lead_stage,'OPEN') AS lead_stage",[companyId,leadId,resolvedSourceId,data.lead_source,data.company_name,data.contact_person_name,data.contact_number,data.address,actor]);
                    let bp=(await client.query("SELECT * FROM public.lead_business_profiles WHERE company_id=$1 AND lead_id=$2 FOR UPDATE",[companyId,leadId])).rows[0]||null;
                    if(body.lead_only!==true){
                        const emailId=cleanStr(body.email_id,180);
                        const additionalContact=cleanStr(body.additional_contact,120);
                        const designation=cleanStr(body.designation,120);
                        const pd=body.profile_data&&typeof body.profile_data==="object"&&!Array.isArray(body.profile_data)?body.profile_data:{};
                        const rr=Array.isArray(body.route_records)?body.route_records.slice(0,100).map(x=>({origin_location:cleanStr(x.origin_location,240),destination_location:cleanStr(x.destination_location,240),route_remarks:cleanText(x.route_remarks,1000)})):[];
                        const previousProfileData=bp?.profile_data||{};
                        const previousRoutes=Array.isArray(bp?.route_records)?bp.route_records:[];
                        const custCode=(bp?.customer_code&&String(bp.customer_code).trim())?String(bp.customer_code).trim():(await generateNextCustomerCode(client,companyId));
                        const saved=await client.query(`INSERT INTO public.lead_business_profiles(company_id,lead_id,customer_code,email_id,additional_contact,designation,profile_data,route_records,recorded_by,recorded_by_user_id,modified_by,modified_by_user_id,modified_at)
                            VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$9,$10,NOW())
                            ON CONFLICT(company_id,lead_id) DO UPDATE SET customer_code=COALESCE(NULLIF(TRIM(public.lead_business_profiles.customer_code),''),EXCLUDED.customer_code),email_id=EXCLUDED.email_id,additional_contact=EXCLUDED.additional_contact,designation=EXCLUDED.designation,profile_data=EXCLUDED.profile_data,route_records=EXCLUDED.route_records,modified_by=EXCLUDED.modified_by,modified_by_user_id=EXCLUDED.modified_by_user_id,modified_at=NOW() RETURNING *`,
                            [companyId,leadId,custCode,emailId,additionalContact,designation,JSON.stringify(pd),JSON.stringify(rr),actor,actorId]);
                        bp=saved.rows[0];
                        // Match the live audit-table schema: profile id and both route snapshots are required.
                        await client.query(`INSERT INTO public.lead_business_profile_audit(
                            business_profile_id,company_id,lead_id,previous_profile_data,updated_profile_data,
                            previous_routes,updated_routes,modified_by,modified_by_user_id
                        ) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9)`,
                        [bp.business_profile_id,companyId,leadId,JSON.stringify(previousProfileData),JSON.stringify(pd),
                         JSON.stringify(previousRoutes),JSON.stringify(rr),actor,actorId]);
                    }
                    await client.query("COMMIT");
                    const audit=(await pool.query("SELECT audit_id,previous_profile_data,updated_profile_data,modified_by,modified_at FROM public.lead_business_profile_audit WHERE company_id=$1 AND lead_id=$2 ORDER BY modified_at DESC LIMIT 100",[companyId,leadId])).rows;
                    const leadAudit=(await pool.query("SELECT audit_id,field_name,old_value,new_value,modified_by,modified_at FROM public.lead_audit_log WHERE company_id=$1 AND lead_id=$2 ORDER BY modified_at DESC LIMIT 100",[companyId,leadId])).rows;
                    return sendJson(res,200,{success:true,lead:updated.rows[0],profile:bp||{business_profile_id:null,customer_code:null,email_id:"",additional_contact:"",designation:"",profile_data:{}},routes:bp?.route_records||[],auditHistory:audit,leadAuditHistory:leadAudit});
                }catch(err){try{await client.query("ROLLBACK");}catch{}throw err;}finally{client.release();}
            }
            if(method==="DELETE"){
                const client=await pool.connect();
                try{
                    await client.query("BEGIN");
                    await client.query("SET LOCAL statement_timeout = '20000'");
                    const existing=await client.query("SELECT business_profile_id,lead_id FROM public.lead_business_profiles WHERE company_id=$1 AND lead_id=$2 FOR UPDATE",[companyId,leadId]);
                    if(!existing.rowCount){await client.query("ROLLBACK");return deny(res,404,"BUSINESS PROFILE ENTRY NOT FOUND");}
                    const bpId=existing.rows[0].business_profile_id;
                    await client.query("DELETE FROM public.lead_business_profiles WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                    await client.query("INSERT INTO public.lead_audit_log(company_id,lead_id,field_name,old_value,new_value,change_source,modified_by,modified_by_user_id) VALUES($1,$2,'business_profile_id',$3,'DELETED','Entry Register',$4,$5)",[companyId,leadId,String(bpId),actor,actorId]);
                    await client.query("COMMIT");
                    return sendJson(res,200,{success:true,deleted_profile_id:bpId,lead_id:leadId,lead_preserved:true,message:"Business Profile entry deleted. Lead is back in Pending Open Leads."});
                }catch(err){try{await client.query("ROLLBACK");}catch{}throw err;}finally{client.release();}
            }
            return deny(res,405,"METHOD NOT ALLOWED");
        }
        // Superadmin-only: remove upload history and staged rows, never Lead Master records.
        if(method==="POST"&&urlPath==="/api/leads/import-batches/clear-history"){
            if(user?.is_super_admin!==true)return deny(res,403,"SUPERADMIN ONLY");
            const body=await readBody(req,64*1024);
            if(body.confirm!=="CLEAR_UPLOAD_HISTORY")return deny(res,400,"EXPLICIT HISTORY CLEAR CONFIRMATION REQUIRED");
            const client=await pool.connect();
            try{
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const ids=(await client.query("SELECT batch_id FROM public.lead_import_batches WHERE company_id=$1 FOR UPDATE",[companyId])).rows.map(x=>Number(x.batch_id));
                let staging=0;
                if(ids.length)staging=(await client.query("DELETE FROM public.lead_import_errors WHERE company_id=$1 AND batch_id=ANY($2::bigint[])",[companyId,ids])).rowCount;
                const batches=await client.query("DELETE FROM public.lead_import_batches WHERE company_id=$1",[companyId]);
                await client.query("COMMIT");
                return sendJson(res,200,{success:true,deleted_batches:batches.rowCount,deleted_staging_rows:staging,leads_preserved:true});
            }catch(err){try{await client.query("ROLLBACK");}catch{}throw err;}finally{client.release();}
        }

        if (isLeadSourcesRoute) {
            if (method === "GET" && urlPath === "/api/lead-sources") {
                const q = cleanStr(parsedUrl.searchParams.get("q") || "", 120).toLowerCase();
                const statusFilter = cleanStr(parsedUrl.searchParams.get("status") || "", 20);
                const params = [companyId];
                const where = ["ls.company_id = $1"];
                if (statusFilter === "Active" || statusFilter === "Inactive") {
                    params.push(statusFilter);
                    where.push(`ls.status = $${params.length}`);
                }
                const r = await pool.query(
                    `SELECT ls.*,
                            (SELECT COUNT(*)::int FROM public.leads l WHERE l.company_id = ls.company_id AND l.source_id = ls.source_id) AS lead_count
                     FROM public.lead_sources ls
                     WHERE ${where.join(" AND ")}
                     ORDER BY LOWER(ls.source_name) ASC, ls.source_id ASC`,
                    params
                );
                const sources = !q ? r.rows : r.rows.filter(s =>
                    [s.source_code, s.source_name, s.source_description, s.status]
                        .some(v => String(v || "").toLowerCase().includes(q))
                );
                return sendJson(res, 200, { success: true, sources });
            }

            const oneSrc = urlPath.match(/^\/api\/lead-sources\/(\d+)$/);
            if (method === "GET" && oneSrc) {
                const sourceId = Number(oneSrc[1]);
                const r = await pool.query(
                    `SELECT * FROM public.lead_sources WHERE company_id = $1 AND source_id = $2`,
                    [companyId, sourceId]
                );
                if (!r.rows.length) return deny(res, 404, "LEAD SOURCE NOT FOUND");
                return sendJson(res, 200, { success: true, source: r.rows[0] });
            }

            if (method === "POST" && urlPath === "/api/lead-sources/save") {
                const body = await readBody(req, 512 * 1024);
                const sourceName = cleanStr(body.source_name, 120);
                const sourceDescription = cleanText(body.source_description, 1000);
                const status = body.status === "Inactive" ? "Inactive" : "Active";

                if (!sourceName) {
                    return deny(res, 400, "SOURCE NAME IS REQUIRED");
                }

                const client = await pool.connect();
                try {
                    await client.query("BEGIN");
                    await client.query("SET LOCAL statement_timeout = '20000'");
                    if (body.source_id) {
                        const sourceId = Number(body.source_id);
                        if (!Number.isSafeInteger(sourceId) || sourceId < 1) {
                            await client.query("ROLLBACK");
                            return deny(res, 400, "INVALID SOURCE ID");
                        }
                        const dup = await client.query(
                            `SELECT source_id FROM public.lead_sources
                             WHERE company_id = $1 AND LOWER(TRIM(source_name)) = LOWER(TRIM($2)) AND source_id <> $3`,
                            [companyId, sourceName, sourceId]
                        );
                        if (dup.rows.length) {
                            await client.query("ROLLBACK");
                            return deny(res, 409, "A LEAD SOURCE WITH THIS NAME ALREADY EXISTS");
                        }
                        const upd = await client.query(
                            `UPDATE public.lead_sources
                             SET source_name = $1,
                                 source_description = $2,
                                 status = $3,
                                 modified_by = $4,
                                 modified_by_user_id = $5,
                                 modified_at = NOW()
                             WHERE company_id = $6 AND source_id = $7
                             RETURNING *`,
                            [sourceName, sourceDescription, status, actor, actorId, companyId, sourceId]
                        );
                        if (!upd.rows.length) {
                            await client.query("ROLLBACK");
                            return deny(res, 404, "LEAD SOURCE NOT FOUND");
                        }
                        // Keep mirrored label in sync on linked leads
                        await client.query(
                            `UPDATE public.leads SET lead_source = $1 WHERE company_id = $2 AND source_id = $3`,
                            [sourceName, companyId, sourceId]
                        );
                        await client.query("COMMIT");
                        return sendJson(res, 200, { success: true, source: upd.rows[0] });
                    }

                    const dup = await client.query(
                        `SELECT source_id FROM public.lead_sources
                         WHERE company_id = $1 AND LOWER(TRIM(source_name)) = LOWER(TRIM($2))`,
                        [companyId, sourceName]
                    );
                    if (dup.rows.length) {
                        await client.query("ROLLBACK");
                        return deny(res, 409, "A LEAD SOURCE WITH THIS NAME ALREADY EXISTS");
                    }

                    const sourceCode = await generateNextSourceCode(client, companyId);
                    const ins = await client.query(
                        `INSERT INTO public.lead_sources (
                            company_id, source_code, source_name, source_description, status,
                            created_by, created_by_user_id, modified_by, modified_by_user_id
                         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$6,$7)
                         RETURNING *`,
                        [companyId, sourceCode, sourceName, sourceDescription, status, actor, actorId]
                    );
                    await client.query("COMMIT");
                    return sendJson(res, 201, { success: true, source: ins.rows[0] });
                } catch (err) {
                    try { await client.query("ROLLBACK"); } catch {}
                    if (err?.code === "23505") {
                        return deny(res, 409, "A LEAD SOURCE WITH THIS NAME OR CODE ALREADY EXISTS");
                    }
                    throw err;
                } finally {
                    client.release();
                }
            }

            const srcStatusMatch = urlPath.match(/^\/api\/lead-sources\/(\d+)\/status$/);
            if (method === "POST" && srcStatusMatch) {
                const sourceId = Number(srcStatusMatch[1]);
                const body = await readBody(req, 64 * 1024);
                const nextStatus = body.status === "Inactive" ? "Inactive" : (body.status === "Active" ? "Active" : null);
                if (!nextStatus) return deny(res, 400, "STATUS MUST BE ACTIVE OR INACTIVE");
                const upd = await pool.query(
                    `UPDATE public.lead_sources
                     SET status = $1, modified_by = $2, modified_by_user_id = $3, modified_at = NOW()
                     WHERE company_id = $4 AND source_id = $5
                     RETURNING *`,
                    [nextStatus, actor, actorId, companyId, sourceId]
                );
                if (!upd.rows.length) return deny(res, 404, "LEAD SOURCE NOT FOUND");
                return sendJson(res, 200, { success: true, source: upd.rows[0] });
            }

            return deny(res, 404, "LEAD SOURCE API ROUTE NOT FOUND");
        }

        // =============================================================
        // LEAD MANAGEMENT ROUTES (/api/leads*)
        // =============================================================

        // GET metadata (dynamic active sources from Lead Source Master, outcomes, finalized priorities, template headers)
        if (method === "GET" && urlPath === "/api/leads/meta") {
            const [sources, priorities] = await Promise.all([
                getActiveSources(pool, companyId),
                getPriorities(pool)
            ]);
            return sendJson(res, 200, {
                success: true,
                sources,
                outcomes: FOLLOWUP_OUTCOMES,
                priorities,
                templateHeaders: TEMPLATE_HEADERS
            });
        }

        // GET permanently saved import errors (company-scoped)
        if (method === "GET" && urlPath === "/api/leads/import-errors") {
            await pool.query(`CREATE TABLE IF NOT EXISTS public.lead_import_errors AS
                SELECT batch_id, company_id FROM public.lead_import_batches WHERE FALSE`);
            await pool.query(`ALTER TABLE public.lead_import_errors
                ADD COLUMN IF NOT EXISTS error_id BIGSERIAL,
                ADD COLUMN IF NOT EXISTS row_no INTEGER,
                ADD COLUMN IF NOT EXISTS row_data JSONB NOT NULL DEFAULT '{}'::jsonb,
                ADD COLUMN IF NOT EXISTS error_reason TEXT NOT NULL DEFAULT '',
                ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'Pending',
                ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
                ADD COLUMN IF NOT EXISTS reviewed_by TEXT`);
            await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS lead_import_errors_pk ON public.lead_import_errors(error_id)`);
            const batchParam = cleanStr(parsedUrl.searchParams.get("batch_id") || parsedUrl.searchParams.get("upload_code") || "", 64);
            let r;
            if (batchParam) {
                const numericId = /^\d+$/.test(batchParam) ? Number(batchParam) : 0;
                const legacyMatch = !numericId ? batchParam.match(/^UPLOAD-0*(\d+)$/i) : null;
                const resolvedId = numericId > 0 && Number.isSafeInteger(numericId)
                    ? numericId
                    : (legacyMatch ? Number(legacyMatch[1]) : 0);
                const owned = await pool.query(
                    `SELECT b.batch_id,
                            COALESCE(NULLIF(TRIM(b.upload_code), ''), 'UPLOAD-' || LPAD(b.batch_id::text, 3, '0')) AS upload_code,
                            b.file_name, b.total_rows, b.inserted_count, b.duplicate_hold_count, b.error_count, b.uploaded_at,
                            (SELECT COUNT(*)::int FROM public.leads l
                             WHERE l.company_id = b.company_id AND l.import_batch_id = b.batch_id) AS actual_saved_count
                     FROM public.lead_import_batches b
                     WHERE b.company_id = $1
                       AND (
                           ($2::bigint > 0 AND b.batch_id = $2::bigint)
                           OR UPPER(TRIM(COALESCE(NULLIF(b.upload_code, ''), 'UPLOAD-' || LPAD(b.batch_id::text, 3, '0')))) = UPPER($3)
                       )
                     LIMIT 1`,
                    [companyId, resolvedId, batchParam]
                );
                if (!owned.rows.length) return deny(res, 404, "UPLOAD NOT FOUND");
                const batchRow = owned.rows[0];
                const batchId = Number(batchRow.batch_id);
                const uploadCode = formatUploadCode(batchId, batchRow.upload_code);
                r = await pool.query(
                    `SELECT e.error_id, e.batch_id,
                            $3::text AS upload_code,
                            e.row_no, e.row_data, e.error_reason, e.review_status, e.created_at
                     FROM public.lead_import_errors e
                     INNER JOIN public.lead_import_batches b ON b.batch_id = e.batch_id AND b.company_id = e.company_id
                     WHERE e.company_id = $1 AND e.batch_id = $2
                       AND LOWER(COALESCE(NULLIF(TRIM(e.review_status), ''), 'Pending')) = 'pending'
                     ORDER BY e.row_no ASC, e.error_id ASC LIMIT 2000`,
                    [companyId, batchId, uploadCode]
                );
                // Auto-heal legacy staged rows flagged solely for Unknown/Inactive Lead Source.
                const legacySourceRows = r.rows.filter(item => /unknown or inactive lead source/i.test(String(item.error_reason || "")));
                if (legacySourceRows.length) {
                    const [srcRes, existingRes] = await Promise.all([
                        pool.query(`SELECT source_id, source_code, source_name, status FROM public.lead_sources WHERE company_id = $1`, [companyId]),
                        pool.query(
                            `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                                    l.verification_status, COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage, l.import_batch_id, l.created_at,
                                    COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE NULL END) AS upload_code,
                                    b.uploaded_at
                             FROM public.leads l
                             LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                             WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE`,
                            [companyId]
                        )
                    ]);
                    const activeSourceMap = new Map();
                    for (const src of srcRes.rows) if (src.status === "Active") {
                        activeSourceMap.set(String(src.source_name || "").toLowerCase().trim(), src);
                        activeSourceMap.set(String(src.source_code || "").toLowerCase().trim(), src);
                    }
                    const working = [...existingRes.rows];
                    for (const item of legacySourceRows) {
                        const raw = item.row_data || {};
                        const v = validateImportRow(raw, activeSourceMap, { allowUnlistedSource: true });
                        let nextReason = "READY TO SEND";
                        if (v.isEmpty) nextReason = "ERROR: Empty row skipped. Add the required lead details.";
                        else if (v.errors.length) nextReason = "ERROR: " + v.errors.join(" ");
                        else {
                            const dup = detectDuplicateMatch({
                                company_name: v.company_name, contact_person_name: v.contact_person_name,
                                contact_number: v.contact_number, address: v.address
                            }, working, uploadCode);
                            if (dup) nextReason = `${dup.reason_prefix}: ${dup.match_reason}`;
                            working.push({
                                company_name: v.company_name, contact_person_name: v.contact_person_name,
                                contact_number: v.contact_number, address: v.address,
                                upload_code: uploadCode, uploaded_at: item.created_at || new Date(),
                                same_upload_row_no: item.row_no, lead_code: "", verification_status: "Unverified"
                            });
                        }
                        item.error_reason = nextReason;
                        await pool.query(
                            `UPDATE public.lead_import_errors SET error_reason = $1 WHERE company_id = $2 AND error_id = $3`,
                            [nextReason, companyId, item.error_id]
                        );
                    }
                    await refreshImportBatchCounts(pool, companyId, batchId);
                }
                const rows = r.rows.map(item => ({
                    ...item,
                    batch_id: batchId,
                    upload_code: uploadCode,
                    error_type: getImportErrorType(item.error_reason),
                    category: classifyImportErrorReason(item.error_reason),
                    hard_block: isHardBlockedReason(item.error_reason)
                }));
                const counts = {
                    ready: 0, duplicate: 0, errors: 0,
                    ready_pending: 0, duplicate_pending: 0, errors_pending: 0,
                    returned_rows: rows.length
                };
                const typeMap = new Map();
                for (const item of rows) {
                    const cat = item.category;
                    counts[cat] = (counts[cat] || 0) + 1;
                    counts[`${cat}_pending`] = (counts[`${cat}_pending`] || 0) + 1;
                    const tKey = `${cat}::${item.error_type}`;
                    const entry = typeMap.get(tKey) || { category: cat, label: item.error_type, count: 0, pending_count: 0 };
                    entry.count++;
                    entry.pending_count++;
                    typeMap.set(tKey, entry);
                }
                const errorTypes = Array.from(typeMap.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
                return sendJson(res, 200, {
                    success: true,
                    batch: { ...batchRow, batch_id: batchId, upload_code: uploadCode },
                    errors: rows,
                    counts,
                    error_types: errorTypes
                });
            }
            r = await pool.query(
                `SELECT e.error_id, e.batch_id,
                        COALESCE(NULLIF(TRIM(b.upload_code), ''), 'UPLOAD-' || LPAD(e.batch_id::text, 3, '0')) AS upload_code,
                        e.row_no, e.row_data, e.error_reason, e.review_status, e.created_at
                 FROM public.lead_import_errors e
                 LEFT JOIN public.lead_import_batches b ON b.batch_id = e.batch_id AND b.company_id = e.company_id
                 WHERE e.company_id = $1 AND e.review_status = 'Pending'
                 ORDER BY e.batch_id DESC, e.row_no ASC, e.error_id ASC LIMIT 2000`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, errors: r.rows });
        }


        // POST approve a corrected pending import row. It becomes a Lead only after validation and a fresh duplicate check.
        const importErrorApproveMatch = urlPath.match(/^\/api\/leads\/import-errors\/(\d+)\/approve$/);
        if (method === "POST" && importErrorApproveMatch) {
            const errorId = Number(importErrorApproveMatch[1]);
            const body = await readBody(req, 1024 * 1024);
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                await client.query("SELECT pg_advisory_xact_lock(hashtext('lead_identity:' || $1::text))", [companyId]);
                const pending = await client.query(
                    `SELECT * FROM public.lead_import_errors
                     WHERE company_id = $1 AND error_id = $2 AND review_status IN ('Pending','Deleted')
                     FOR UPDATE`,
                    [companyId, errorId]
                );
                if (!pending.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "IMPORT ROW NOT FOUND OR ALREADY APPROVED");
                }
                const original = pending.rows[0];
                const raw = { ...(original.row_data || {}), ...(body.row_data || {}) };
                const srcRes = await client.query(
                    `SELECT source_id, source_code, source_name, status FROM public.lead_sources WHERE company_id = $1`,
                    [companyId]
                );
                const sourceMap = new Map();
                for (const source of srcRes.rows) if (source.status === "Active") {
                    sourceMap.set(String(source.source_name || "").toLowerCase().trim(), source);
                    sourceMap.set(String(source.source_code || "").toLowerCase().trim(), source);
                }
                const allowUnlistedSource = body.allow_unlisted_source !== false;
                const v = validateImportRow(raw, sourceMap, { allowUnlistedSource });
                if (v.isEmpty || v.errors.length) {
                    await client.query("ROLLBACK");
                    return sendJson(res, 400, { success: false, errors: v.errors.length ? v.errors : ["Row is empty."], message: (v.errors.length ? v.errors : ["Row is empty."]).join(" ") });
                }
                const existing = await client.query(
                    `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                            l.verification_status, COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage, l.import_batch_id, l.created_at,
                            COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE NULL END) AS upload_code,
                            b.uploaded_at
                     FROM public.leads l
                     LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                     WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE`,
                    [companyId]
                );
                const dup = detectDuplicateMatch({
                    company_name: v.company_name, contact_person_name: v.contact_person_name,
                    contact_number: v.contact_number, address: v.address
                }, existing.rows);
                if (dup && isHardBlockedMatch(dup)) {
                    await client.query("ROLLBACK");
                    return sendJson(res, 409, { success: false, duplicate: true, hard_block: true, duplicateMatch: dup,
                        message: `${dup.match_reason}` });
                }
                if (dup && body.confirm_possible_unique !== true) {
                    await client.query("ROLLBACK");
                    return sendJson(res, 409, { success: false, duplicate: true, hard_block: false, duplicateMatch: dup,
                        message: `${dup.match_reason} Confirm karein ki yeh push karna hai.` });
                }
                const leadCode = await generateNextLeadCode(client, companyId);
                const sourceId = v.matchedSource ? v.matchedSource.source_id : null;
                const sourceName = v.matchedSource ? v.matchedSource.source_name : v.lead_source;
                const note = cleanText(body.note || body.message || body.remark, 1000);
                const ins = await client.query(
                    `INSERT INTO public.leads (
                        company_id, branch_id, lead_code, source_id, lead_source, company_name,
                        contact_person_name, contact_number, address, additional_info, latest_remark,
                        additional_info_verified, entry_method, verification_status, import_batch_id,
                        created_by, created_by_user_id, updated_by
                     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULLIF($11,''),FALSE,'excel_upload','Unverified',$12,$13,$14,$13)
                     RETURNING *`,
                    [companyId, activeBranchId, leadCode, sourceId, sourceName, v.company_name,
                     v.contact_person_name, v.contact_number, v.address, v.additional_info, note,
                     original.batch_id, actor, actorId]
                );
                await client.query(
                    `UPDATE public.lead_import_errors SET review_status = 'Approved', reviewed_at = NOW(), reviewed_by = $1
                     WHERE company_id = $2 AND error_id = $3`,
                    [actor, companyId, errorId]
                );
                await refreshImportBatchCounts(client, companyId, original.batch_id);
                await client.query("COMMIT");
                const batchMeta = await pool.query(`SELECT upload_code FROM public.lead_import_batches WHERE company_id=$1 AND batch_id=$2`, [companyId, original.batch_id]);
                return sendJson(res, 201, { success: true, lead: ins.rows[0], upload_code: formatUploadCode(original.batch_id, batchMeta.rows[0]?.upload_code) });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // GET import batches history
        if (method === "GET" && urlPath === "/api/leads/import-batches") {
            const r = await pool.query(
                `SELECT b.batch_id, b.company_id, b.file_name, b.entry_method, b.total_rows,
                    b.inserted_count AS inserted_count,
                    b.duplicate_hold_count AS duplicate_hold_count,
                    b.error_count AS error_count,
                    (SELECT COUNT(*)::int FROM public.leads l
                     WHERE l.company_id=b.company_id AND l.import_batch_id=b.batch_id) AS actual_saved_count,
                    b.uploaded_by, b.uploaded_by_user_id, b.uploaded_at,
                    COALESCE(NULLIF(TRIM(b.upload_code), ''), 'UPLOAD-' || LPAD(b.batch_id::text, 3, '0')) AS upload_code,
                    (SELECT COUNT(*)::int FROM public.lead_import_errors e
                     WHERE e.company_id=b.company_id AND e.batch_id=b.batch_id AND e.review_status='Pending') AS pending_rows,
                    (SELECT COUNT(*)::int FROM public.lead_import_errors e
                     WHERE e.company_id=b.company_id AND e.batch_id=b.batch_id AND e.review_status='Pending'
                       AND (
                           UPPER(TRIM(e.error_reason)) = 'READY'
                           OR UPPER(TRIM(e.error_reason)) LIKE 'READY %'
                           OR UPPER(TRIM(e.error_reason)) LIKE 'READY:%'
                       )) AS pending_ready_rows,
                    (SELECT COUNT(*)::int FROM public.lead_import_errors e
                     WHERE e.company_id=b.company_id AND e.batch_id=b.batch_id AND e.review_status='Pending'
                       AND (
                           UPPER(TRIM(e.error_reason)) LIKE 'DUPLICATE [%'
                           OR UPPER(TRIM(e.error_reason)) LIKE 'POSSIBLE DUPLICATE%'
                           OR (
                               UPPER(TRIM(e.error_reason)) LIKE 'EXACT DUPLICATE%'
                               AND UPPER(e.error_reason) NOT LIKE '%COMPANY%'
                               AND UPPER(e.error_reason) NOT LIKE '%CONTACT NUMBER%'
                               AND UPPER(e.error_reason) NOT LIKE '%PHONE%'
                           )
                       )) AS pending_duplicate_rows,
                    (SELECT COUNT(*)::int FROM public.lead_import_errors e
                     WHERE e.company_id=b.company_id AND e.batch_id=b.batch_id AND e.review_status='Pending'
                       AND NOT (
                           UPPER(TRIM(e.error_reason)) = 'READY'
                           OR UPPER(TRIM(e.error_reason)) LIKE 'READY %'
                           OR UPPER(TRIM(e.error_reason)) LIKE 'READY:%'
                           OR UPPER(TRIM(e.error_reason)) LIKE 'DUPLICATE [%'
                           OR UPPER(TRIM(e.error_reason)) LIKE 'POSSIBLE DUPLICATE%'
                           OR (
                               UPPER(TRIM(e.error_reason)) LIKE 'EXACT DUPLICATE%'
                               AND UPPER(e.error_reason) NOT LIKE '%COMPANY%'
                               AND UPPER(e.error_reason) NOT LIKE '%CONTACT NUMBER%'
                               AND UPPER(e.error_reason) NOT LIKE '%PHONE%'
                           )
                       )) AS pending_error_rows,
                    (SELECT COUNT(*)::int FROM public.leads l
                     WHERE l.company_id=b.company_id AND l.import_batch_id=b.batch_id AND COALESCE(l.is_archived,FALSE)=FALSE) AS active_linked_leads,
                    (SELECT COUNT(*)::int FROM public.leads l
                     WHERE l.company_id=b.company_id AND l.import_batch_id=b.batch_id AND COALESCE(l.is_archived,FALSE)=TRUE) AS archived_linked_leads,
                    (SELECT COUNT(*)::int FROM public.lead_import_errors e
                     WHERE e.company_id=b.company_id AND e.batch_id=b.batch_id AND e.review_status='Deleted') AS deleted_staging_rows
                 FROM public.lead_import_batches b
                 WHERE b.company_id = $1 ORDER BY b.uploaded_at DESC LIMIT 50`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, batches: r.rows });
        }

        // Preview scoped cleanup for one upload. This never touches Lead Master records.
        const uploadCleanupMatch = urlPath.match(/^\/api\/leads\/import-batches\/(\d+)\/cleanup-preview$/);
        if (method === "GET" && uploadCleanupMatch) {
            const batchId = Number(uploadCleanupMatch[1]);
            const owned = await pool.query(`SELECT batch_id, COALESCE(NULLIF(TRIM(upload_code), ''), 'UPLOAD-' || LPAD(batch_id::text, 3, '0')) AS upload_code, total_rows FROM public.lead_import_batches WHERE company_id=$1 AND batch_id=$2`,[companyId,batchId]);
            if (!owned.rows.length) return deny(res,404,"UPLOAD NOT FOUND");
            const counts = await pool.query(`SELECT COUNT(*) FILTER (WHERE review_status='Pending')::int AS pending_rows,
                COUNT(*) FILTER (WHERE review_status='Pending' AND (
                    UPPER(TRIM(error_reason)) = 'READY'
                    OR UPPER(TRIM(error_reason)) LIKE 'READY %'
                    OR UPPER(TRIM(error_reason)) LIKE 'READY:%'
                ))::int AS ready_rows,
                COUNT(*) FILTER (WHERE review_status='Pending' AND UPPER(TRIM(error_reason)) LIKE 'EXACT DUPLICATE%')::int AS exact_duplicates,
                COUNT(*) FILTER (WHERE review_status='Pending' AND UPPER(TRIM(error_reason)) LIKE 'POSSIBLE DUPLICATE%')::int AS possible_matches,
                COUNT(*) FILTER (WHERE review_status='Pending' AND NOT (
                    UPPER(TRIM(error_reason)) = 'READY'
                    OR UPPER(TRIM(error_reason)) LIKE 'READY %'
                    OR UPPER(TRIM(error_reason)) LIKE 'READY:%'
                    OR UPPER(TRIM(error_reason)) LIKE 'EXACT DUPLICATE%'
                    OR UPPER(TRIM(error_reason)) LIKE 'POSSIBLE DUPLICATE%'
                ))::int AS error_rows
                FROM public.lead_import_errors WHERE company_id=$1 AND batch_id=$2`,[companyId,batchId]);
            return sendJson(res,200,{success:true,batch:owned.rows[0],cleanup:counts.rows[0],
                protected_leads:(await pool.query(`SELECT COUNT(*)::int AS count FROM public.leads WHERE company_id=$1 AND import_batch_id=$2`,[companyId,batchId])).rows[0].count,
                note:"Cleanup removes only pending staged rows for this upload. Existing Lead Master records are protected."});
        }

        // Delete selected pending staging rows from one upload only.
        const uploadRowsDeleteMatch = urlPath.match(/^\/api\/leads\/import-batches\/(\d+)\/rows\/delete$/);
        if (method === "POST" && uploadRowsDeleteMatch) {
            const batchId = Number(uploadRowsDeleteMatch[1]);
            const body = await readBody(req,1024*1024);
            const ids = [...new Set((Array.isArray(body.error_ids)?body.error_ids:[]).map(Number).filter(n=>Number.isSafeInteger(n)&&n>0))];
            if (!ids.length && body.all_pending !== true) return deny(res,400,"SELECT PENDING ROWS TO DELETE");
            const owned = await pool.query(`SELECT batch_id, upload_code FROM public.lead_import_batches WHERE company_id=$1 AND batch_id=$2`,[companyId,batchId]);
            if (!owned.rows.length) return deny(res,404,"UPLOAD NOT FOUND");
            const deleted = await pool.query(
                `UPDATE public.lead_import_errors SET review_status='Deleted', reviewed_at=NOW(), reviewed_by=$1
                 WHERE company_id=$2 AND batch_id=$3 AND review_status='Pending'
                   AND ($4::boolean OR error_id=ANY($5::bigint[])) RETURNING error_id`,
                [actor,companyId,batchId,body.all_pending===true,ids]);
            await refreshImportBatchCounts(pool, companyId, batchId);
            return sendJson(res,200,{success:true,deleted_count:deleted.rowCount,upload_code:formatUploadCode(batchId,owned.rows[0].upload_code)});
        }

        // Finalize selected upload cleanup only after explicit confirmation; Lead Master is intentionally untouched.
        const uploadCleanupMatchPost = urlPath.match(/^\/api\/leads\/import-batches\/(\d+)\/cleanup$/);
        if (method === "POST" && uploadCleanupMatchPost) {
            const batchId = Number(uploadCleanupMatchPost[1]);
            const body = await readBody(req,1024*1024);
            if (body.confirm !== true) return deny(res,400,"EXPLICIT CLEANUP CONFIRMATION REQUIRED");
            const owned = await pool.query(`SELECT batch_id FROM public.lead_import_batches WHERE company_id=$1 AND batch_id=$2`,[companyId,batchId]);
            if (!owned.rows.length) return deny(res,404,"UPLOAD NOT FOUND");
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const deleted = await client.query(
                    `UPDATE public.lead_import_errors SET review_status='Deleted', reviewed_at=NOW(), reviewed_by=$1
                     WHERE company_id=$2 AND batch_id=$3 AND review_status='Pending' RETURNING error_id`,
                    [actor,companyId,batchId]);
                // Soft-archive only leads created by this exact upload. Keep follow-ups and audit history intact.
                const archived = await client.query(
                    `UPDATE public.leads SET is_archived=TRUE, archived_at=NOW(), archived_by=$1,
                        archived_reason=$2, updated_by=$1, updated_at=NOW()
                     WHERE company_id=$3 AND import_batch_id=$4 AND COALESCE(is_archived,FALSE)=FALSE
                     RETURNING lead_id`,
                    [actor,`Upload cleanup: UPLOAD-${String(batchId).padStart(3,"0")}`,companyId,batchId]);
                await refreshImportBatchCounts(client, companyId, batchId);
                await client.query("COMMIT");
                return sendJson(res,200,{success:true,deleted_count:deleted.rowCount,archived_leads:archived.rowCount,
                    upload_code:`UPLOAD-${String(batchId).padStart(3,"0")}`,
                    message:"Pending upload rows cleared and linked leads archived. Follow-up and audit history preserved."});
            } catch(err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally { client.release(); }
        }

        // Delete an entire staged upload batch in one click; Lead Master rows are preserved (ON DELETE SET NULL).
        const uploadBatchDeleteMatch = urlPath.match(/^\/api\/leads\/import-batches\/(\d+)\/delete$/);
        if (method === "POST" && uploadBatchDeleteMatch) {
            const batchId = Number(uploadBatchDeleteMatch[1]);
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const owned = await client.query(
                    `SELECT batch_id, upload_code FROM public.lead_import_batches WHERE company_id=$1 AND batch_id=$2 FOR UPDATE`,
                    [companyId, batchId]
                );
                if (!owned.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "UPLOAD NOT FOUND");
                }
                const uploadCode = formatUploadCode(batchId, owned.rows[0].upload_code);
                const delRows = await client.query(
                    `DELETE FROM public.lead_import_errors WHERE company_id=$1 AND batch_id=$2`,
                    [companyId, batchId]
                );
                await client.query(
                    `DELETE FROM public.lead_import_batches WHERE company_id=$1 AND batch_id=$2`,
                    [companyId, batchId]
                );
                await client.query("COMMIT");
                return sendJson(res, 200, {
                    success: true,
                    deleted_batch_id: batchId,
                    upload_code: uploadCode,
                    deleted_staging_rows: delRows.rowCount,
                    leads_preserved: true,
                    message: `${uploadCode} deleted (${delRows.rowCount} staged row(s) removed). Saved Lead Master records are preserved.`
                });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // Bulk accept selected staged rows from one upload. Exact duplicates are never force-approved.
        const uploadAcceptMatch = urlPath.match(/^\/api\/leads\/import-batches\/(\d+)\/rows\/accept$/);
        if (method === "POST" && uploadAcceptMatch) {
            const batchId = Number(uploadAcceptMatch[1]);
            const body = await readBody(req, 2 * 1024 * 1024);
            const ids = [...new Set((Array.isArray(body.error_ids) ? body.error_ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
            if (!ids.length) return deny(res,400,"SELECT AT LEAST ONE ROW TO ACCEPT");
            if (ids.length > 500) return deny(res,400,"BULK ACCEPT LIMIT IS 500 ROWS");
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                await client.query("SELECT pg_advisory_xact_lock(hashtext('lead_identity:' || $1::text))",[companyId]);
                const owned = await client.query(`SELECT batch_id, upload_code FROM public.lead_import_batches WHERE company_id=$1 AND batch_id=$2 FOR UPDATE`,[companyId,batchId]);
                if (!owned.rows.length) { await client.query("ROLLBACK"); return deny(res,404,"UPLOAD NOT FOUND"); }
                const selected = await client.query(
                    `SELECT error_id,row_no,row_data,error_reason FROM public.lead_import_errors
                     WHERE company_id=$1 AND batch_id=$2 AND error_id=ANY($3::bigint[]) AND review_status='Pending'
                     ORDER BY row_no FOR UPDATE`,[companyId,batchId,ids]);
                if (!selected.rows.length) { await client.query("ROLLBACK"); return deny(res,404,"NO SELECTED PENDING ROWS FOUND"); }
                if (selected.rows.length !== ids.length) {
                    await client.query("ROLLBACK");
                    return deny(res,409,"ONE OR MORE SELECTED ROWS ARE NO LONGER PENDING. REFRESH AND TRY AGAIN.");
                }
                const srcRes = await client.query(`SELECT source_id,source_code,source_name,status FROM public.lead_sources WHERE company_id=$1`,[companyId]);
                const sourceMap = new Map();
                for (const source of srcRes.rows) if (source.status === "Active") {
                    sourceMap.set(String(source.source_name||"").toLowerCase().trim(),source);
                    sourceMap.set(String(source.source_code||"").toLowerCase().trim(),source);
                }
                const existing = await client.query(
                    `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                            l.verification_status, COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage, l.import_batch_id, l.created_at,
                            COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE NULL END) AS upload_code,
                            b.uploaded_at
                     FROM public.leads l
                     LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                     WHERE l.company_id=$1 AND COALESCE(l.is_archived,FALSE)=FALSE`,[companyId]);
                const working = [...existing.rows];
                const batchUploadCode = formatUploadCode(batchId, owned.rows[0].upload_code);
                const allowUnlistedSource = body.allow_unlisted_source !== false;
                const outcomes = [];
                let accepted=0, exact=0, possible=0, invalid=0;
                for (const row of selected.rows) {
                    const raw = row.row_data || {};
                    const v = validateImportRow(raw, sourceMap, { allowUnlistedSource });
                    if (v.isEmpty || v.errors.length) {
                        invalid++;
                        outcomes.push({error_id:row.error_id,status:"pending",reason:v.errors.join(" ")||"Row is empty."});
                        continue;
                    }
                    const dup = detectDuplicateMatch({company_name:v.company_name,contact_person_name:v.contact_person_name,
                        contact_number:v.contact_number,address:v.address}, working, batchUploadCode);
                    if (dup && isHardBlockedMatch(dup)) {
                        exact++;
                        outcomes.push({error_id:row.error_id,status:"blocked_exact_duplicate",reason:dup.match_reason,match:dup});
                        continue;
                    }
                    if (dup && body.confirm_possible_unique !== true) {
                        possible++;
                        outcomes.push({error_id:row.error_id,status:"needs_confirmation",reason:dup.match_reason,match:dup});
                        continue;
                    }
                    const leadCode = await generateNextLeadCode(client,companyId);
                    const sourceId = v.matchedSource ? v.matchedSource.source_id : null;
                    const sourceName = v.matchedSource ? v.matchedSource.source_name : v.lead_source;
                    const note = cleanText(body.note || body.message || body.remark, 1000);
                    const ins = await client.query(
                        `INSERT INTO public.leads(company_id,branch_id,lead_code,source_id,lead_source,company_name,
                            contact_person_name,contact_number,address,additional_info,latest_remark,additional_info_verified,
                            entry_method,verification_status,import_batch_id,created_by,created_by_user_id,updated_by)
                         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULLIF($11,''),FALSE,'excel_upload','Unverified',$12,$13,$14,$13)
                         RETURNING lead_id,lead_code`,
                        [companyId,activeBranchId,leadCode,sourceId,sourceName,v.company_name,v.contact_person_name,
                         v.contact_number,v.address,v.additional_info,note,batchId,actor,actorId]);
                    await client.query(
                        `UPDATE public.lead_import_errors SET review_status='Approved',reviewed_at=NOW(),reviewed_by=$1
                         WHERE company_id=$2 AND error_id=$3`,[actor,companyId,row.error_id]);
                    working.push({lead_id:ins.rows[0].lead_id,lead_code:ins.rows[0].lead_code,import_batch_id:batchId,
                        upload_code:batchUploadCode,created_at:new Date(),
                        company_name:v.company_name,contact_person_name:v.contact_person_name,
                        contact_number:v.contact_number,address:v.address,verification_status:"Unverified"});
                    accepted++;
                    outcomes.push({error_id:row.error_id,status:"accepted",lead:ins.rows[0]});
                }
                await refreshImportBatchCounts(client, companyId, batchId);
                await client.query("COMMIT");
                return sendJson(res,200,{success:true,upload_code:formatUploadCode(batchId,owned.rows[0].upload_code),
                    accepted_count:accepted,blocked_exact:exact,needs_confirmation:possible,still_invalid:invalid,outcomes});
            } catch(err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally { client.release(); }
        }

        // GET duplicate reviews queue
        if (method === "GET" && urlPath === "/api/leads/duplicates") {
            const r = await pool.query(
                `SELECT dr.*,
                        l.lead_code, l.source_id,
                        COALESCE(ls.source_code, '') AS source_code,
                        COALESCE(ls.source_name, l.lead_source, '') AS lead_source,
                        l.company_name, l.contact_person_name, l.contact_number, l.address,
                        l.additional_info, l.verification_status, l.created_by, l.created_at AS lead_created_at,
                        ml.lead_code AS matched_lead_code, ml.company_name AS matched_company_name,
                        ml.contact_person_name AS matched_contact_person_name, ml.contact_number AS matched_contact_number,
                        ml.address AS matched_address
                 FROM public.lead_duplicate_reviews dr
                 JOIN public.leads l ON l.lead_id = dr.lead_id
                 LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                 LEFT JOIN public.leads ml ON ml.lead_id = dr.matched_lead_id
                 WHERE dr.company_id = $1
                 ORDER BY (CASE WHEN dr.review_status = 'Pending' THEN 0 ELSE 1 END), dr.created_at DESC`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, reviews: r.rows });
        }

        // GET search leads for Field Visit & quick lookup (searches Lead ID, Company, Contact Person, Phone, Address)
        if (method === "GET" && urlPath === "/api/leads/search") {
            const q = cleanStr(parsedUrl.searchParams.get("q") || "", 120).toLowerCase();
            const r = await pool.query(
                `SELECT l.lead_id, l.lead_code, l.source_id,
                        COALESCE(ls.source_code, '') AS source_code,
                        COALESCE(ls.source_name, l.lead_source, '') AS source_name,
                        l.company_name, l.contact_person_name, l.contact_number, l.address,
                        l.verification_status, l.priority_code, l.created_at,
                        (SELECT COUNT(*)::int FROM public.lead_field_visits v WHERE v.company_id = l.company_id AND v.lead_id = l.lead_id) AS visit_count
                 FROM public.leads l
                 LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                 WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE
                 ORDER BY l.created_at DESC
                 LIMIT 200`,
                [companyId]
            );
            const matches = !q ? r.rows.slice(0, 30) : r.rows.filter(l =>
                [l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address, l.source_name]
                    .some(v => String(v || "").toLowerCase().includes(q))
            ).slice(0, 40);
            return sendJson(res, 200, { success: true, leads: matches });
        }

        // Transfer approved leads without deleting lead or follow-up history.
        const approveOpenMatch = urlPath.match(/^\/api\/leads\/(\d+)\/approve-stage$/);
        if (method === "POST" && approveOpenMatch) {
            const leadId = Number(approveOpenMatch[1]);
            const body = await readBody(req, 1024 * 1024);
            const callOutcome = cleanStr(body.call_outcome, 140);
            const classification = cleanStr(body.business_classification, 140);
            const remarks = cleanText(body.remarks, 4000);
            const nextDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.next_followup_date || "")) ? String(body.next_followup_date) : null;
            const leadStatus = String(body.lead_status || "Open").toLowerCase() === "close" ? "CLOSED" : "OPEN";
            if (!callOutcome) return deny(res, 400, "SELECT CALL STATUS BEFORE APPROVING.");
            if (callOutcome === "Contact Successful" && !classification) return deny(res, 400, "SELECT CONVERSATION OUTCOME.");
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const current = await client.query("SELECT lead_id, lead_stage FROM public.leads WHERE company_id=$1 AND lead_id=$2 AND COALESCE(is_archived,FALSE)=FALSE FOR UPDATE", [companyId, leadId]);
                if (!current.rowCount) { await client.query("ROLLBACK"); return deny(res, 404, "LEAD NOT FOUND."); }
                if (current.rows[0].lead_stage === "OPEN" || current.rows[0].lead_stage === "CLOSED") { await client.query("ROLLBACK"); return deny(res, 409, "LEAD HAS ALREADY LEFT CALL VERIFICATION."); }
                await client.query("INSERT INTO public.lead_followups (company_id,lead_id,followup_date,next_followup_date,outcome,remarks,call_outcome,business_classification,recorded_by,recorded_by_user_id) VALUES ($1,$2,CURRENT_DATE,$3,$4,$5,$6,$7,$8,$9)", [companyId,leadId,nextDate,classification || callOutcome,remarks,callOutcome,classification,actor,actorId]);
                await client.query("UPDATE public.leads SET lead_stage=$1, latest_outcome=$2, latest_remark=$3, last_followup_at=NOW(), followup_count=followup_count+1, updated_by=$4, updated_at=NOW() WHERE company_id=$5 AND lead_id=$6", [leadStatus,classification || callOutcome,remarks,actor,companyId,leadId]);
                await client.query("INSERT INTO public.lead_audit_log (company_id,lead_id,field_name,old_value,new_value,change_source,modified_by,modified_by_user_id) VALUES ($1,$2,'lead_stage','CALL_VERIFICATION',$3,'Call Verification Approval',$4,$5)", [companyId,leadId,leadStatus,actor,actorId]);
                await client.query("COMMIT");
                return sendJson(res,200,{success:true,lead_id:leadId,lead_stage:leadStatus});
            } catch (err) { await client.query('ROLLBACK'); throw err; } finally { client.release(); }
        }

        // Atomic BULK APPROVE from Call Verification (handles 100s of leads in 1 request / 1 transaction)
        if (method === "POST" && urlPath === "/api/leads/bulk-approve-stage") {
            const body = await readBody(req, 5 * 1024 * 1024);
            const rawItems = Array.isArray(body.items) ? body.items : [];
            if (!rawItems.length) return deny(res, 400, "SELECT AT LEAST ONE LEAD TO APPROVE.");
            if (rawItems.length > 1000) return deny(res, 400, "BULK APPROVE LIMIT IS 1000 LEADS.");

            const seenIds = new Set();
            const candidates = [];
            const rowErrors = [];
            for (const raw of rawItems) {
                const leadId = Number(raw?.lead_id);
                if (!Number.isSafeInteger(leadId) || leadId <= 0) {
                    rowErrors.push({ lead_id: raw?.lead_id ?? null, reason: "Invalid Lead ID." });
                    continue;
                }
                if (seenIds.has(leadId)) continue;
                seenIds.add(leadId);

                const callOutcome = cleanStr(raw?.call_outcome, 140);
                const classification = cleanStr(raw?.business_classification, 140);
                const remarks = cleanText(raw?.remarks, 4000);
                const nextDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.next_followup_date || "")) ? String(raw.next_followup_date) : null;
                const leadStatus = String(raw?.lead_status || "Open").toLowerCase() === "close" ? "CLOSED" : "OPEN";

                if (!callOutcome) {
                    rowErrors.push({ lead_id: leadId, reason: "Select Call Status before approving." });
                    continue;
                }
                if (callOutcome === "Contact Successful" && !classification) {
                    rowErrors.push({ lead_id: leadId, reason: "Select Conversation Outcome." });
                    continue;
                }
                if ((callOutcome === "Switch Off" || callOutcome === "Call Cut" || classification === "Requested Callback") && !nextDate) {
                    rowErrors.push({ lead_id: leadId, reason: "Next Follow-up Date is required." });
                    continue;
                }
                candidates.push({ leadId, callOutcome, classification, outcome: classification || callOutcome, remarks, nextDate, leadStatus });
            }

            if (!candidates.length) {
                return sendJson(res, 200, {
                    success: true,
                    summary: { approved: 0, open: 0, closed: 0, failed: rowErrors.length, already_moved: 0 },
                    errors: rowErrors.slice(0, 100),
                    message: "0 lead(s) approved; " + rowErrors.length + " skipped."
                });
            }

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const targetIds = candidates.map(c => c.leadId);
                const currentRes = await client.query(
                    `SELECT lead_id, lead_code, lead_stage
                     FROM public.leads
                     WHERE company_id = $1 AND lead_id = ANY($2::bigint[]) AND COALESCE(is_archived, FALSE) = FALSE
                     FOR UPDATE`,
                    [companyId, targetIds]
                );
                const leadById = new Map();
                for (const row of currentRes.rows) leadById.set(Number(row.lead_id), row);

                const toApprove = [];
                let alreadyMoved = 0, openCount = 0, closedCount = 0;
                for (const item of candidates) {
                    const row = leadById.get(item.leadId);
                    if (!row) {
                        rowErrors.push({ lead_id: item.leadId, reason: "Lead not found or archived." });
                        continue;
                    }
                    const stage = String(row.lead_stage || "CALL_VERIFICATION").toUpperCase();
                    if (stage === "OPEN" || stage === "CLOSED") {
                        alreadyMoved++;
                        rowErrors.push({ lead_id: item.leadId, lead_code: row.lead_code, reason: "Lead has already left Call Verification." });
                        continue;
                    }
                    toApprove.push({ ...item, leadCode: row.lead_code });
                    if (item.leadStatus === "CLOSED") closedCount++;
                    else openCount++;
                }

                if (toApprove.length) {
                    await client.query(
                        `INSERT INTO public.lead_followups (
                            company_id, lead_id, followup_date, next_followup_date, outcome, remarks,
                            call_outcome, business_classification, recorded_by, recorded_by_user_id
                         )
                         SELECT $1, t.lead_id, CURRENT_DATE, t.next_date, t.outcome, t.remarks,
                                t.call_outcome, t.classification, $2, $3
                         FROM UNNEST(
                            $4::bigint[], $5::date[], $6::text[], $7::text[], $8::text[], $9::text[]
                         ) AS t(lead_id, next_date, outcome, remarks, call_outcome, classification)`,
                        [
                            companyId,
                            actor,
                            actorId,
                            toApprove.map(x => x.leadId),
                            toApprove.map(x => x.nextDate),
                            toApprove.map(x => x.outcome),
                            toApprove.map(x => x.remarks),
                            toApprove.map(x => x.callOutcome),
                            toApprove.map(x => x.classification)
                        ]
                    );
                    await client.query(
                        `UPDATE public.leads l
                         SET lead_stage = t.stage,
                             latest_outcome = t.outcome,
                             latest_remark = t.remarks,
                             last_followup_at = NOW(),
                             followup_count = COALESCE(l.followup_count, 0) + 1,
                             updated_by = $2,
                             updated_at = NOW()
                         FROM UNNEST(
                            $3::bigint[], $4::text[], $5::text[], $6::text[]
                         ) AS t(lead_id, stage, outcome, remarks)
                         WHERE l.company_id = $1 AND l.lead_id = t.lead_id`,
                        [
                            companyId,
                            actor,
                            toApprove.map(x => x.leadId),
                            toApprove.map(x => x.leadStatus),
                            toApprove.map(x => x.outcome),
                            toApprove.map(x => x.remarks)
                        ]
                    );
                    await client.query(
                        `INSERT INTO public.lead_audit_log (
                            company_id, lead_id, field_name, old_value, new_value,
                            change_source, modified_by, modified_by_user_id
                         )
                         SELECT $1, t.lead_id, 'lead_stage', 'CALL_VERIFICATION', t.stage,
                                'Call Verification Approval', $2, $3
                         FROM UNNEST($4::bigint[], $5::text[]) AS t(lead_id, stage)`,
                        [
                            companyId,
                            actor,
                            actorId,
                            toApprove.map(x => x.leadId),
                            toApprove.map(x => x.leadStatus)
                        ]
                    );
                }

                await client.query("COMMIT");
                const approved = toApprove.length;
                const failed = rowErrors.length;
                return sendJson(res, 200, {
                    success: true,
                    summary: { approved, open: openCount, closed: closedCount, failed, already_moved: alreadyMoved },
                    errors: rowErrors.slice(0, 100),
                    message: `${approved} lead(s) approved (${openCount} Open, ${closedCount} Closed)` + (failed ? `; ${failed} skipped.` : ".")
                });
            } catch (err) {
                await client.query("ROLLBACK");
                throw err;
            } finally {
                client.release();
            }
        }

        if (method === "GET" && urlPath === "/api/leads/call-queue") {
            const r = await pool.query(
                `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                        l.import_batch_id,
                        COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END) AS upload_code,
                        COALESCE(ls.source_name, l.lead_source, '') AS source_name,
                        COALESCE(f.call_outcome, '') AS call_outcome,
                        COALESCE(f.business_classification, '') AS business_classification,
                        f.next_followup_date,
                        COALESCE(f.remarks, l.latest_remark, '') AS latest_remark,
                        l.last_followup_at, l.created_at
                 FROM public.leads l
                 LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                 LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                 LEFT JOIN LATERAL (
                     SELECT call_outcome, business_classification, next_followup_date, remarks
                     FROM public.lead_followups
                     WHERE company_id = l.company_id AND lead_id = l.lead_id
                     ORDER BY created_at DESC, followup_id DESC LIMIT 1
                 ) f ON TRUE
                 WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE
                   AND COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'CALL_VERIFICATION'
                 ORDER BY l.created_at DESC, l.lead_id DESC`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, leads: r.rows });
        }

        // Frozen Action Done history (all leads that left Call Verification into OPEN or CLOSED).
        if (method === "GET" && urlPath === "/api/leads/action-done") {
            const r = await pool.query(
                `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                        l.import_batch_id,
                        COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END) AS upload_code,
                        COALESCE(ls.source_name, l.lead_source, '') AS source_name,
                        COALESCE(l.lead_stage, 'OPEN') AS lead_stage,
                        COALESCE(f.call_outcome, '') AS call_outcome,
                        COALESCE(f.business_classification, '') AS business_classification,
                        f.next_followup_date,
                        COALESCE(f.remarks, l.latest_remark, '') AS latest_remark,
                        COALESCE(f.recorded_by, l.updated_by, '') AS action_by,
                        COALESCE(l.last_followup_at, l.updated_at, l.created_at) AS action_at,
                        l.created_at
                 FROM public.leads l
                 LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                 LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                 LEFT JOIN LATERAL (
                     SELECT call_outcome, business_classification, next_followup_date, remarks, recorded_by
                     FROM public.lead_followups
                     WHERE company_id = l.company_id AND lead_id = l.lead_id
                     ORDER BY created_at DESC, followup_id DESC LIMIT 1
                 ) f ON TRUE
                 WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE
                   AND COALESCE(l.lead_stage, 'CALL_VERIFICATION') IN ('OPEN', 'CLOSED')
                 ORDER BY COALESCE(l.last_followup_at, l.updated_at, l.created_at) DESC, l.lead_id DESC
                 LIMIT 5000`,
                [companyId]
            );
            const openCount = r.rows.filter(x => x.lead_stage === "OPEN").length;
            const closedCount = r.rows.filter(x => x.lead_stage === "CLOSED").length;
            return sendJson(res, 200, {
                success: true,
                leads: r.rows,
                summary: { total: r.rows.length, open_count: openCount, closed_count: closedCount }
            });
        }

        if (method === "GET" && urlPath === "/api/leads/call-verification/export.xlsx") {
            const scope = String(parsedUrl.searchParams.get("scope") || "call_verification").trim().toLowerCase();
            const batchFilter = String(parsedUrl.searchParams.get("batch_id") || "").trim();
            if (scope === "bp_register") {
                const bpParams = [companyId];
                const bpWhere = [`bp.company_id = $1`, `COALESCE(l.is_archived, FALSE) = FALSE`];
                if (batchFilter && batchFilter.toUpperCase() !== "ALL") {
                    if (batchFilter.toUpperCase() === "MANUAL") {
                        bpWhere.push(`l.import_batch_id IS NULL`);
                    } else {
                        bpParams.push(batchFilter.toUpperCase());
                        bpWhere.push(`UPPER(COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END)) = $${bpParams.length}`);
                    }
                }
                const bpRes = await pool.query(
                    `SELECT bp.business_profile_id, bp.profile_data, bp.route_records,
                            COALESCE(bp.modified_by, bp.recorded_by, '') AS modified_by,
                            bp.modified_at,
                            l.lead_code,
                            COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END) AS upload_code,
                            COALESCE(ls.source_name, l.lead_source, '') AS source_name,
                            l.company_name, l.contact_person_name, l.contact_number, l.address
                     FROM public.lead_business_profiles bp
                     INNER JOIN public.leads l ON l.company_id = bp.company_id AND l.lead_id = bp.lead_id
                     LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                     LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                     WHERE ${bpWhere.join(" AND ")}
                     ORDER BY bp.modified_at DESC NULLS LAST, bp.business_profile_id DESC`,
                    bpParams
                );
                if (!bpRes.rows.length) {
                    return sendJson(res, 404, { success: false, empty: true, message: "Entry Register mein abhi koi Business Profile saved nahi hai — export karne ke liye list khali hai." });
                }
                const fmtVal = v => Array.isArray(v) ? v.join(", ") : String(v ?? "");
                const wb = new ExcelJS.Workbook();
                const ws = wb.addWorksheet("BP Entry Register", { views: [{ state: "frozen", ySplit: 1 }] });
                const headers = ["Profile ID", "Upload ID", "Lead ID", "Lead Source", "Company Name", "Contact Person", "Contact Number", "Industry Sector", "Nature of Business", "Nature of Goods", "Goods Movement Type", "Origin Location", "Destination Location", "Extra Routes", "Vehicle Type Requirement", "Requirement Frequency", "Current Transport Arrangement", "Expected Monthly Trips", "Expected Monthly Quantity", "Current Transportation Problems", "Bidding / Tendering", "Online Bidding Mode", "Bidding Portal Link", "Dangerous Goods (DG)", "DG Class / Category", "DG / Compliance Remarks", "Observation / Remarks", "Next Date", "Updated By", "Updated Date"];
                ws.columns = headers.map((header, i) => ({ header, width: [14, 18, 16, 18, 28, 20, 16, 22, 22, 22, 20, 22, 22, 12, 24, 22, 24, 14, 18, 32, 18, 20, 32, 18, 28, 30, 34, 14, 18, 16][i] }));
                ws.getRow(1).height = 30;
                ws.getRow(1).eachCell(c => { c.font={name:"Aptos",size:10,bold:true,color:{argb:"FFFFFFFF"}}; c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF0F172A"}}; c.alignment={vertical:"middle",horizontal:"center",wrapText:true}; });
                for (const row of bpRes.rows) {
                    const pd = (row.profile_data && typeof row.profile_data === "object") ? row.profile_data : {};
                    const rCount = Array.isArray(row.route_records) ? row.route_records.length : 0;
                    const xRow = ws.addRow([
                        "BP-" + row.business_profile_id,
                        row.upload_code || "MANUAL",
                        row.lead_code,
                        row.source_name,
                        row.company_name,
                        row.contact_person_name,
                        row.contact_number,
                        fmtVal(pd["1"]),
                        fmtVal(pd["2"]),
                        fmtVal(pd["5"]),
                        fmtVal(pd["7"]),
                        fmtVal(pd["17"]),
                        fmtVal(pd["18"]),
                        rCount,
                        fmtVal(pd["12"]),
                        fmtVal(pd["8"]),
                        fmtVal(pd["29"]),
                        fmtVal(pd["9"]),
                        fmtVal(pd["10"]),
                        fmtVal(pd["30"]),
                        fmtVal(pd["44"]),
                        fmtVal(pd["45"]),
                        fmtVal(pd["46"]),
                        fmtVal(pd["47"]),
                        fmtVal(pd["48"]),
                        fmtVal(pd["49"]),
                        fmtVal(pd["35"]),
                        fmtVal(pd["37"]),
                        row.modified_by || "",
                        row.modified_at ? new Date(row.modified_at).toISOString().slice(0, 10) : ""
                    ]);
                    xRow.eachCell(c => { c.alignment = { vertical: "top", wrapText: true }; });
                    xRow.getCell(7).numFmt = "@";
                }
                ws.autoFilter = { from: "A1", to: "AD" + Math.max(2, ws.rowCount) };
                const buffer = await wb.xlsx.writeBuffer();
                res.writeHead(200,{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":"attachment; filename=\"RAJA_ERP_BP_Entry_Register.xlsx\"","Content-Length":buffer.length,"Cache-Control":"no-store"});
                res.end(Buffer.from(buffer));
                return true;
            }
            const params = [companyId];
            const where = [`l.company_id = $1`, `COALESCE(l.is_archived, FALSE) = FALSE`];
            if (scope === "action_done") {
                where.push(`COALESCE(l.lead_stage, 'CALL_VERIFICATION') IN ('OPEN', 'CLOSED')`);
            } else if (scope === "open") {
                where.push(`COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'OPEN'`);
            } else if (scope !== "all") {
                where.push(`COALESCE(l.lead_stage, 'CALL_VERIFICATION') = 'CALL_VERIFICATION'`);
            }
            if (batchFilter && batchFilter.toUpperCase() !== "ALL") {
                if (batchFilter.toUpperCase() === "MANUAL") {
                    where.push(`l.import_batch_id IS NULL`);
                } else {
                    params.push(batchFilter.toUpperCase());
                    where.push(`UPPER(COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END)) = $${params.length}`);
                }
            }
            const r = await pool.query(
                `SELECT l.lead_code,
                        COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END) AS upload_code,
                        COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage,
                        COALESCE(ls.source_name, l.lead_source, '') AS source_name,
                        l.company_name, l.contact_person_name, l.contact_number, l.address,
                        COALESCE(f.call_outcome, '') AS call_outcome,
                        COALESCE(f.business_classification, '') AS business_classification,
                        f.next_followup_date,
                        COALESCE(f.remarks, l.latest_remark, '') AS remarks,
                        COALESCE(f.recorded_by, l.updated_by, '') AS action_by,
                        COALESCE(l.last_followup_at, l.updated_at, l.created_at) AS action_at
                 FROM public.leads l
                 LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                 LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                 LEFT JOIN LATERAL (
                     SELECT call_outcome, business_classification, next_followup_date, remarks, recorded_by
                     FROM public.lead_followups
                     WHERE company_id = l.company_id AND lead_id = l.lead_id
                     ORDER BY created_at DESC, followup_id DESC LIMIT 1
                 ) f ON TRUE
                 WHERE ${where.join(" AND ")}
                 ORDER BY l.created_at DESC, l.lead_id DESC`,
                params
            );
            if (!r.rows.length) {
                const label = scope === "open" ? "Open Leads" : scope === "action_done" ? "Action Done" : "Call Verification";
                return sendJson(res, 404, { success: false, empty: true, message: `${label} mein abhi koi data nahi hai — export karne ke liye list khali hai.` });
            }
            const wb = new ExcelJS.Workbook();
            if (scope === "action_done" || scope === "open") {
                const isOpen = scope === "open";
                const ws = wb.addWorksheet(isOpen ? "Open Leads" : "Action Done", { views: [{ state: "frozen", ySplit: 1 }] });
                const headers = ["Upload ID", "Stage", "Lead ID", "Lead Source", "Company Name", "Contact Person", "Contact Number", "Address", "Call Status", "Conversation Outcome", "Remarks", "Next Follow-up Date", "Approved By", "Approved Date"];
                ws.columns = headers.map((header, i) => ({ header, width: [22, 12, 16, 20, 30, 24, 18, 38, 16, 28, 34, 18, 20, 20][i] }));
                ws.getRow(1).height = 30;
                ws.getRow(1).eachCell(c => { c.font={name:"Aptos",size:10,bold:true,color:{argb:"FFFFFFFF"}}; c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF173A58"}}; c.alignment={vertical:"middle",horizontal:"center",wrapText:true}; });
                for (const lead of r.rows) {
                    const row = ws.addRow([
                        lead.upload_code || "MANUAL",
                        lead.lead_stage,
                        lead.lead_code,
                        lead.source_name,
                        lead.company_name,
                        lead.contact_person_name,
                        lead.contact_number,
                        lead.address,
                        lead.call_outcome==="Contact Successful"?"Received":lead.call_outcome==="Invalid Number"?"Invalid":lead.call_outcome||"",
                        lead.business_classification||"",
                        lead.remarks||"",
                        lead.next_followup_date?new Date(lead.next_followup_date).toISOString().slice(0,10):"",
                        lead.action_by||"",
                        lead.action_at?new Date(lead.action_at).toISOString().slice(0,10):""
                    ]);
                    row.eachCell(c => { c.alignment={vertical:"top",wrapText:true}; });
                    row.getCell(7).numFmt="@";
                }
                ws.autoFilter = { from: "A1", to: "N" + Math.max(2, ws.rowCount) };
                const fname = isOpen ? "RAJA_ERP_Open_Leads.xlsx" : "RAJA_ERP_Lead_Action_Done.xlsx";
                const buffer = await wb.xlsx.writeBuffer();
                res.writeHead(200,{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":`attachment; filename="${fname}"`,"Content-Length":buffer.length,"Cache-Control":"no-store"});
                res.end(Buffer.from(buffer));
                return true;
            }
            const ws = wb.addWorksheet("Call Verification", { views: [{ state: "frozen", ySplit: 1 }] });
            const headers = ["Lead ID","Lead Source","Company Name","Contact Person","Contact Number","Address","Call Status","Lead Status","Conversation Outcome","Remarks","Next Follow-up Date","Action"];
            ws.columns = headers.map((header,i) => ({ header, width: [18,22,30,25,20,38,18,15,30,36,20,14][i] }));
            ws.getRow(1).height = 32;
            ws.getRow(1).eachCell(c => { c.font={name:"Aptos",size:10,bold:true,color:{argb:"FFFFFFFF"}}; c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF173A58"}}; c.alignment={vertical:"middle",horizontal:"center",wrapText:true}; c.protection={locked:true}; });
            for (const lead of r.rows) {
                const row=ws.addRow([lead.lead_code,lead.source_name,lead.company_name,lead.contact_person_name,lead.contact_number,lead.address,lead.call_outcome==="Contact Successful"?"Received":lead.call_outcome==="Invalid Number"?"Invalid":lead.call_outcome||"",lead.call_outcome==="Invalid Number"||lead.business_classification==="Not Interested"?"Close":"Open",lead.business_classification||"",lead.remarks||"",lead.next_followup_date?new Date(lead.next_followup_date).toISOString().slice(0,10):"","SAVE"]);
                row.eachCell((c,n)=>{ c.protection={locked:n<=6}; c.alignment={vertical:"top",wrapText:true}; if(n<=6)c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFF1F5F9"}}; });
                row.getCell(5).numFmt="@";
            }
            const last=Math.max(2,ws.rowCount);
            for(let n=2;n<=last;n++){
                ws.getCell("G"+n).dataValidation={type:"list",allowBlank:true,formulae:['"Switch Off,Invalid,Call Cut,Received"']};
                ws.getCell("H"+n).dataValidation={type:"list",allowBlank:true,formulae:['"Open,Close"']};
                ws.getCell("I"+n).dataValidation={type:"list",allowBlank:true,formulae:['"Transport Requirement Available,Requested Company Visit,Requested Callback,No Current Requirement,Not Interested,Wrong Contact Person,Existing Transporter"']};
                ws.getCell("L"+n).dataValidation={type:"list",allowBlank:false,formulae:['"SAVE,DELETE"']};
            }
            ws.autoFilter={from:"A1",to:"L"+last};
            await ws.protect("147258",{selectLockedCells:true,selectUnlockedCells:true,autoFilter:true,sort:true});
            const buffer=await wb.xlsx.writeBuffer();
            res.writeHead(200,{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":"attachment; filename=\"RAJA_ERP_Lead_Call_Verification.xlsx\"","Content-Length":buffer.length,"Cache-Control":"no-store"});
            res.end(Buffer.from(buffer));
            return true;
        }

        if (method === "POST" && urlPath === "/api/leads/call-verification/import") {
            const body = await readBody(req, 5 * 1024 * 1024);
            const rows = Array.isArray(body.rows) ? body.rows.slice(0, 5000) : [];
            if (!rows.length) return deny(res, 400, "NO CALL VERIFICATION ROWS RECEIVED");
            const results = [];
            let saved = 0, deleted = 0, errors = 0, alreadyActioned = 0;
            const validStatuses = new Set(["Switch Off", "Invalid", "Call Cut", "Received", "Contact Successful", "Invalid Number"]);
            const normCode = val => cleanStr(String(val ?? "").replace(/\u00a0/g, " "), 40).toUpperCase();
            const codes = [...new Set(rows.map(r => normCode(r?.lead_id)).filter(Boolean))];
            let matchedByFallback = 0;
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const foundRes = codes.length
                    ? await client.query(
                        `SELECT l.lead_id, l.lead_code, COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage,
                                COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END) AS upload_code
                         FROM public.leads l
                         LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                         WHERE l.company_id = $1 AND UPPER(TRIM(l.lead_code)) = ANY($2::text[]) AND COALESCE(l.is_archived, FALSE) = FALSE`,
                        [companyId, codes]
                    )
                    : { rows: [] };
                const leadByCode = new Map();
                for (const r of foundRes.rows) leadByCode.set(normCode(r.lead_code), r);

                // Safe fallback: if any SAVE row's Lead ID is missing (e.g. re-uploaded batch with new Lead IDs),
                // match uniquely by normalized Company Name + last-10-digit Contact Number.
                const hasUnmatchedWithMeta = rows.some(item => {
                    const c = normCode(item?.lead_id);
                    const act = cleanStr(item?.action || "SAVE", 12).toUpperCase();
                    return act === "SAVE" && !leadByCode.get(c) && normCompanyName(item?.company_name) && normPhone(item?.contact_number);
                });
                const leadByCompanyPhone = new Map();
                const ambiguousKeys = new Set();
                if (hasUnmatchedWithMeta) {
                    const activeRes = await client.query(
                        `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_number,
                                COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage,
                                COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE 'MANUAL' END) AS upload_code
                         FROM public.leads l
                         LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                         WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE`,
                        [companyId]
                    );
                    for (const r of activeRes.rows) {
                        const ck = normCompanyName(r.company_name);
                        const pk = normPhone(r.contact_number);
                        if (!ck || !pk) continue;
                        const key = ck + "|" + pk;
                        if (leadByCompanyPhone.has(key)) ambiguousKeys.add(key);
                        else leadByCompanyPhone.set(key, r);
                    }
                }

                const deleteIds = [];
                const followups = []; // arrays for UNNEST
                const latestLeadUpdates = new Map(); // lead_id -> { outcome, remark }

                for (const item of rows) {
                    const rawCode = cleanStr(String(item?.lead_id ?? "").replace(/\u00a0/g, " "), 40);
                    const code = normCode(rawCode);
                    const action = cleanStr(item?.action || "SAVE", 12).toUpperCase();
                    let matchedLead = leadByCode.get(code) || null;
                    let usedFallback = false;
                    if (!matchedLead && action === "SAVE") {
                        const ck = normCompanyName(item?.company_name);
                        const pk = normPhone(item?.contact_number);
                        const key = ck && pk ? (ck + "|" + pk) : "";
                        if (key && leadByCompanyPhone.has(key) && !ambiguousKeys.has(key)) {
                            matchedLead = leadByCompanyPhone.get(key);
                            usedFallback = true;
                        }
                    }
                    if (!matchedLead) {
                        errors++;
                        results.push({
                            lead_id: rawCode,
                            status: "error",
                            reason: (rawCode ? `Lead ID "${rawCode}"` : "Blank Lead ID") + " not found or archived. Export fresh .xlsx from Call Verification."
                        });
                        continue;
                    }
                    const stage = String(matchedLead.lead_stage || "CALL_VERIFICATION").toUpperCase();
                    if (stage === "OPEN" || stage === "CLOSED") {
                        alreadyActioned++;
                        errors++;
                        results.push({
                            lead_id: matchedLead.lead_code || rawCode,
                            status: "error",
                            already_actioned: true,
                            reason: `Already actioned (${formatStageLabel(stage)}) — ${matchedLead.lead_code || rawCode} (${matchedLead.upload_code || "MANUAL"}) is locked in 05 · Action Done. Duplicate update skipped.`
                        });
                        continue;
                    }
                    const id = Number(matchedLead.lead_id);
                    if (usedFallback) matchedByFallback++;
                    if (action === "DELETE") {
                        deleteIds.push(id);
                        deleted++;
                        results.push({ lead_id: rawCode, status: "deleted" });
                        continue;
                    }
                    if (action !== "SAVE") {
                        errors++;
                        results.push({ lead_id: rawCode, status: "error", reason: "Action must be SAVE or DELETE." });
                        continue;
                    }
                    const status = cleanStr(item?.call_status, 40);
                    const classification = cleanStr(item?.conversation_outcome, 140);
                    if (!validStatuses.has(status)) {
                        errors++;
                        results.push({ lead_id: rawCode, status: "error", reason: "Invalid Call Status." });
                        continue;
                    }
                    if ((status === "Received" || status === "Contact Successful") && !classification) {
                        errors++;
                        results.push({ lead_id: rawCode, status: "error", reason: "Conversation Outcome is required for Received calls." });
                        continue;
                    }
                    const callOutcome = status === "Received" ? "Contact Successful" : status === "Invalid" ? "Invalid Number" : status;
                    const nextDate = /^\d{4}-\d{2}-\d{2}$/.test(String(item?.next_followup_date || "")) ? String(item.next_followup_date) : null;
                    const remarks = cleanText(item?.remarks, 4000);
                    const outcomeLabel = classification || callOutcome;
                    followups.push({ id, nextDate, outcome: outcomeLabel, remarks, callOutcome, classification });
                    const prev = latestLeadUpdates.get(id) || { count: 0, outcome: outcomeLabel, remarks: "" };
                    latestLeadUpdates.set(id, {
                        count: prev.count + 1,
                        outcome: outcomeLabel,
                        remarks: remarks || prev.remarks
                    });
                    saved++;
                    results.push({ lead_id: rawCode, status: "saved" });
                }

                if (deleteIds.length) {
                    const uniqueDelIds = [...new Set(deleteIds)];
                    await client.query(
                        `UPDATE public.leads
                         SET is_archived = TRUE, archived_at = NOW(), archived_by = $1,
                             archived_reason = 'Archived from Call Verification Excel',
                             updated_by = $1, updated_at = NOW()
                         WHERE company_id = $2 AND lead_id = ANY($3::bigint[])`,
                        [actor, companyId, uniqueDelIds]
                    );
                }
                if (followups.length) {
                    await client.query(
                        `INSERT INTO public.lead_followups (
                            company_id, lead_id, followup_date, next_followup_date, outcome, remarks,
                            call_outcome, business_classification, recorded_by, recorded_by_user_id
                         )
                         SELECT $1, t.lead_id, CURRENT_DATE, t.next_date, t.outcome, t.remarks,
                                t.call_outcome, t.classification, $2, $3
                         FROM UNNEST(
                            $4::bigint[], $5::date[], $6::text[], $7::text[], $8::text[], $9::text[]
                         ) AS t(lead_id, next_date, outcome, remarks, call_outcome, classification)`,
                        [
                            companyId,
                            actor,
                            actorId,
                            followups.map(f => f.id),
                            followups.map(f => f.nextDate),
                            followups.map(f => f.outcome),
                            followups.map(f => f.remarks),
                            followups.map(f => f.callOutcome),
                            followups.map(f => f.classification)
                        ]
                    );
                    const updEntries = Array.from(latestLeadUpdates.entries());
                    await client.query(
                        `UPDATE public.leads l
                         SET latest_outcome = t.outcome,
                             latest_remark = COALESCE(NULLIF(t.remarks, ''), l.latest_remark),
                             last_followup_at = NOW(),
                             followup_count = COALESCE(l.followup_count, 0) + t.cnt,
                             verification_status = CASE WHEN l.verification_status = 'Duplicate Hold' THEN l.verification_status ELSE 'Verified' END,
                             updated_by = $2,
                             updated_at = NOW()
                         FROM UNNEST($3::bigint[], $4::text[], $5::text[], $6::int[]) AS t(lead_id, outcome, remarks, cnt)
                         WHERE l.company_id = $1 AND l.lead_id = t.lead_id`,
                        [
                            companyId,
                            actor,
                            updEntries.map(([id]) => id),
                            updEntries.map(([, u]) => u.outcome),
                            updEntries.map(([, u]) => u.remarks),
                            updEntries.map(([, u]) => u.count)
                        ]
                    );
                }
                await client.query("COMMIT");
                return sendJson(res, 200, { success: true, summary: { saved, deleted, errors, already_actioned: alreadyActioned, matched_by_fallback: matchedByFallback }, results });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }
        // GET cross-lead Follow-up register (CRM -> Lead Management -> Lead Follow-up)
        if (method === "GET" && urlPath === "/api/leads/followups") {
            const r = await pool.query(
                `SELECT f.*, l.lead_code, l.company_name, l.contact_person_name, l.contact_number,
                        COALESCE(ls.source_name, l.lead_source, '') AS source_name
                 FROM public.lead_followups f
                 JOIN public.leads l ON l.company_id = f.company_id AND l.lead_id = f.lead_id
                 LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                 WHERE f.company_id = $1
                 ORDER BY f.created_at DESC
                 LIMIT 250`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, followups: r.rows });
        }

        // GET cross-lead Field Visit register (CRM -> Lead Management -> Field Visit)
        if (method === "GET" && urlPath === "/api/leads/field-visits") {
            const r = await pool.query(
                `SELECT v.*, l.lead_code, l.company_name, l.contact_person_name, l.contact_number
                 FROM public.lead_field_visits v
                 JOIN public.leads l ON l.company_id = v.company_id AND l.lead_id = v.lead_id
                 WHERE v.company_id = $1
                 ORDER BY v.visit_date DESC, v.created_at DESC
                 LIMIT 200`,
                [companyId]
            );
            const visitIds = r.rows.map(x => x.visit_id);
            const routesByVisit = new Map();
            if (visitIds.length) {
                const rt = await pool.query(
                    `SELECT * FROM public.lead_field_visit_routes WHERE company_id = $1 AND visit_id = ANY($2::bigint[]) ORDER BY route_id ASC`,
                    [companyId, visitIds]
                );
                for (const row of rt.rows) {
                    const list = routesByVisit.get(Number(row.visit_id)) || [];
                    list.push(row);
                    routesByVisit.set(Number(row.visit_id), list);
                }
            }
            const visits = r.rows.map(v => ({ ...v, routes: routesByVisit.get(Number(v.visit_id)) || [] }));
            return sendJson(res, 200, { success: true, visits });
        }

        // GET list of leads
        if (method === "GET" && urlPath === "/api/leads") {
            const q = cleanStr(parsedUrl.searchParams.get("q") || "", 120).toLowerCase();
            const statusFilter = cleanStr(parsedUrl.searchParams.get("status") || "", 40);
            const priorityFilter = cleanStr(parsedUrl.searchParams.get("priority") || "", 80);

            const params = [companyId];
            const where = ["l.company_id = $1"];
            if (statusFilter === "Archived") {
                where.push(`COALESCE(l.is_archived, FALSE) = TRUE`);
            } else {
                where.push(`COALESCE(l.is_archived, FALSE) = FALSE`);
                if (statusFilter) {
                    params.push(statusFilter);
                    where.push(`l.verification_status = $${params.length}`);
                }
            }
            if (priorityFilter) {
                if (priorityFilter === "__UNASSIGNED__") {
                    where.push(`(l.priority_code IS NULL OR l.priority_code = '')`);
                } else {
                    params.push(priorityFilter);
                    where.push(`l.priority_code = $${params.length}`);
                }
            }
            const r = await pool.query(
                `SELECT l.*,
                        COALESCE(ls.source_code, '') AS source_code,
                        COALESCE(ls.source_name, l.lead_source, '') AS source_name,
                        COALESCE(ls.source_name, l.lead_source, '') AS lead_source_display,
                        ls.status AS source_status,
                        (SELECT COUNT(*)::int FROM public.lead_field_visits v WHERE v.company_id = l.company_id AND v.lead_id = l.lead_id) AS visit_count
                 FROM public.leads l
                 LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                 WHERE ${where.join(" AND ")}
                 ORDER BY l.created_at DESC`,
                params
            );
            const rows = !q ? r.rows : r.rows.filter(l =>
                [l.lead_code, l.source_code, l.source_name, l.lead_source, l.company_name, l.contact_person_name, l.contact_number, l.address, l.latest_outcome, l.latest_remark]
                    .some(v => String(v || "").toLowerCase().includes(q))
            );

            const countRes = await pool.query(
                `SELECT
                    COUNT(*) FILTER (WHERE COALESCE(is_archived, FALSE) = FALSE)::int AS total_count,
                    COUNT(*) FILTER (WHERE COALESCE(is_archived, FALSE) = FALSE AND verification_status = 'Unverified')::int AS unverified_count,
                    COUNT(*) FILTER (WHERE COALESCE(is_archived, FALSE) = FALSE AND verification_status = 'Verified')::int AS verified_count,
                    COUNT(*) FILTER (WHERE COALESCE(is_archived, FALSE) = FALSE AND verification_status = 'Duplicate Hold')::int AS duplicate_hold_count,
                    COUNT(*) FILTER (WHERE COALESCE(is_archived, FALSE) = FALSE AND verification_status IN ('Merged', 'Duplicate Rejected'))::int AS closed_duplicate_count,
                    COUNT(*) FILTER (WHERE COALESCE(is_archived, FALSE) = TRUE)::int AS archived_count
                 FROM public.leads WHERE company_id = $1`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, leads: rows, summary: countRes.rows[0] || {} });
        }

        // GET / POST Field Visits for a specific Lead ID (1-to-many, never overwrites previous visits)
        const visitMatch = urlPath.match(/^\/api\/leads\/(\d+)\/field-visits$/);
        if (method === "GET" && visitMatch) {
            const leadId = Number(visitMatch[1]);
            const vRes = await pool.query(
                `SELECT * FROM public.lead_field_visits WHERE company_id = $1 AND lead_id = $2 ORDER BY visit_date DESC, created_at DESC`,
                [companyId, leadId]
            );
            const visitIds = vRes.rows.map(x => x.visit_id);
            const routesByVisit = new Map();
            if (visitIds.length) {
                const rt = await pool.query(
                    `SELECT * FROM public.lead_field_visit_routes WHERE company_id = $1 AND visit_id = ANY($2::bigint[]) ORDER BY route_id ASC`,
                    [companyId, visitIds]
                );
                for (const row of rt.rows) {
                    const list = routesByVisit.get(Number(row.visit_id)) || [];
                    list.push(row);
                    routesByVisit.set(Number(row.visit_id), list);
                }
            }
            const visits = vRes.rows.map(v => ({ ...v, routes: routesByVisit.get(Number(v.visit_id)) || [] }));
            return sendJson(res, 200, { success: true, visits });
        }

        if (method === "POST" && visitMatch) {
            const leadId = Number(visitMatch[1]);
            const body = await readBody(req, 2 * 1024 * 1024);
            const visitDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.visit_date || ""))
                ? String(body.visit_date)
                : new Date().toISOString().slice(0, 10);
            const infoReliability = VALID_RELIABILITY.has(String(body.info_reliability || "")) ? String(body.info_reliability || "") : "";
            const rawRoutes = Array.isArray(body.routes) ? body.routes.slice(0, 30) : [];
            const routes = rawRoutes
                .map(r => ({
                    pickup_location: cleanStr(r.pickup_location, 240),
                    delivery_location: cleanStr(r.delivery_location, 240),
                    frequency: cleanStr(r.frequency, 140),
                    approx_load: cleanStr(r.approx_load, 140),
                    vehicle_requirement: cleanStr(r.vehicle_requirement, 140),
                    reliability: VALID_RELIABILITY.has(String(r.reliability || "")) ? String(r.reliability || "") : ""
                }))
                .filter(r => r.pickup_location || r.delivery_location || r.frequency || r.approx_load || r.vehicle_requirement);

            const vagueRoutes = routes.filter(r =>
                /^(all\s*india|pan\s*india|everywhere|anywhere)$/i.test(r.pickup_location) ||
                /^(all\s*india|pan\s*india|everywhere|anywhere)$/i.test(r.delivery_location)
            );
            if (vagueRoutes.length) {
                return deny(res, 400, "AVOID VAGUE 'ALL INDIA' ROUTES — ENTER SPECIFIC PICKUP AND DELIVERY LOCATIONS (OR LEAVE BLANK IF UNKNOWN).");
            }

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const cur = await client.query(
                    `SELECT lead_id, lead_code FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                    [companyId, leadId]
                );
                if (!cur.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "LEAD NOT FOUND");
                }
                const visitCode = await generateNextVisitCode(client, companyId);
                const ins = await client.query(
                    `INSERT INTO public.lead_field_visits (
                        company_id, lead_id, visit_code, visit_date, visited_by, visited_by_user_id,
                        person_met, designation, nature_of_business, industry_sector, main_products,
                        transport_requirement, existing_transport_arrangement, current_transport_problems,
                        business_expectation, discussion_details, remarks, info_reliability,
                        created_by, created_by_user_id
                     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$5,$6)
                     RETURNING *`,
                    [
                        companyId, leadId, visitCode, visitDate,
                        cleanStr(body.visited_by, 120) || actor, actorId,
                        cleanStr(body.person_met, 180),
                        cleanStr(body.designation, 120),
                        cleanStr(body.nature_of_business, 200),
                        cleanStr(body.industry_sector, 180),
                        cleanText(body.main_products, 1000),
                        cleanText(body.transport_requirement, 1500),
                        cleanText(body.existing_transport_arrangement, 1000),
                        cleanText(body.current_transport_problems, 1500),
                        cleanText(body.business_expectation, 1500),
                        cleanText(body.discussion_details, 4000),
                        cleanText(body.remarks, 2000),
                        infoReliability
                    ]
                );
                const visit = ins.rows[0];
                const savedRoutes = [];
                for (const r of routes) {
                    const rIns = await client.query(
                        `INSERT INTO public.lead_field_visit_routes (
                            company_id, visit_id, lead_id, pickup_location, delivery_location,
                            frequency, approx_load, vehicle_requirement, reliability
                         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
                        [companyId, visit.visit_id, leadId, r.pickup_location, r.delivery_location, r.frequency, r.approx_load, r.vehicle_requirement, r.reliability]
                    );
                    savedRoutes.push(rIns.rows[0]);
                }
                await client.query("COMMIT");
                return sendJson(res, 201, {
                    success: true,
                    visit: { ...visit, lead_code: cur.rows[0].lead_code, routes: savedRoutes }
                });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // GET single lead with follow-up history, visits (with routes), audit log & duplicate reviews
        const oneMatch = urlPath.match(/^\/api\/leads\/(\d+)$/);
        if (method === "GET" && oneMatch) {
            const leadId = Number(oneMatch[1]);
            const r = await pool.query(
                `SELECT l.*,
                        COALESCE(ls.source_code, '') AS source_code,
                        COALESCE(ls.source_name, l.lead_source, '') AS source_name,
                        ls.status AS source_status
                 FROM public.leads l
                 LEFT JOIN public.lead_sources ls ON ls.company_id = l.company_id AND ls.source_id = l.source_id
                 WHERE l.company_id = $1 AND l.lead_id = $2`,
                [companyId, leadId]
            );
            if (!r.rows.length) return deny(res, 404, "LEAD NOT FOUND");
            const fu = await pool.query(
                `SELECT * FROM public.lead_followups WHERE company_id = $1 AND lead_id = $2 ORDER BY created_at DESC`,
                [companyId, leadId]
            );
            const dr = await pool.query(
                `SELECT dr.*, ml.lead_code AS matched_lead_code, ml.company_name AS matched_company_name
                 FROM public.lead_duplicate_reviews dr
                 LEFT JOIN public.leads ml ON ml.lead_id = dr.matched_lead_id
                 WHERE dr.company_id = $1 AND dr.lead_id = $2
                 ORDER BY dr.created_at DESC`,
                [companyId, leadId]
            );
            const audit = await pool.query(
                `SELECT * FROM public.lead_audit_log WHERE company_id = $1 AND lead_id = $2 ORDER BY modified_at DESC`,
                [companyId, leadId]
            );
            const vRes = await pool.query(
                `SELECT * FROM public.lead_field_visits WHERE company_id = $1 AND lead_id = $2 ORDER BY visit_date DESC, created_at DESC`,
                [companyId, leadId]
            );
            const visitIds = vRes.rows.map(x => x.visit_id);
            const routesByVisit = new Map();
            if (visitIds.length) {
                const rt = await pool.query(
                    `SELECT * FROM public.lead_field_visit_routes WHERE company_id = $1 AND visit_id = ANY($2::bigint[]) ORDER BY route_id ASC`,
                    [companyId, visitIds]
                );
                for (const row of rt.rows) {
                    const list = routesByVisit.get(Number(row.visit_id)) || [];
                    list.push(row);
                    routesByVisit.set(Number(row.visit_id), list);
                }
            }
            const visits = vRes.rows.map(v => ({ ...v, routes: routesByVisit.get(Number(v.visit_id)) || [] }));
            return sendJson(res, 200, {
                success: true,
                lead: r.rows[0],
                followups: fu.rows,
                duplicateReviews: dr.rows,
                auditLog: audit.rows,
                visits
            });
        }

        // Atomic BULK DELETE / SAFE ARCHIVE (handles 100s of selected leads in one transaction)
        if (method === "POST" && urlPath === "/api/leads/bulk-delete") {
            const body = await readBody(req, 1024 * 1024);
            const ids = [...new Set((Array.isArray(body.lead_ids) ? body.lead_ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
            if (!ids.length) return deny(res, 400, "SELECT AT LEAST ONE LEAD TO DELETE");
            if (ids.length > 1000) return deny(res, 400, "BULK DELETE LIMIT IS 1000 LEADS");
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const existing = await client.query(
                    `SELECT lead_id, lead_code, verification_status
                     FROM public.leads
                     WHERE company_id = $1 AND lead_id = ANY($2::bigint[])`,
                    [companyId, ids]
                );
                if (!existing.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "NO MATCHING LEADS FOUND");
                }
                const targetIds = existing.rows.map(r => Number(r.lead_id));
                const refRes = await client.query(
                    `SELECT l.lead_id
                     FROM public.leads l
                     WHERE l.company_id = $1 AND l.lead_id = ANY($2::bigint[])
                       AND (
                           EXISTS (SELECT 1 FROM public.lead_followups f WHERE f.company_id = $1 AND f.lead_id = l.lead_id)
                           OR EXISTS (SELECT 1 FROM public.lead_field_visits v WHERE v.company_id = $1 AND v.lead_id = l.lead_id)
                           OR EXISTS (SELECT 1 FROM public.lead_duplicate_reviews d WHERE d.company_id = $1 AND (d.lead_id = l.lead_id OR d.matched_lead_id = l.lead_id))
                           OR EXISTS (SELECT 1 FROM public.lead_audit_log a WHERE a.company_id = $1 AND a.lead_id = l.lead_id)
                       )`,
                    [companyId, targetIds]
                );
                const archiveSet = new Set(refRes.rows.map(r => Number(r.lead_id)));
                const archiveIds = targetIds.filter(id => archiveSet.has(id));
                const deleteIds = targetIds.filter(id => !archiveSet.has(id));

                if (archiveIds.length) {
                    await client.query(
                        `UPDATE public.leads
                         SET is_archived = TRUE,
                             archived_at = NOW(),
                             archived_by = $1,
                             archived_reason = 'Bulk archived from Lead Call Verification (history preserved)',
                             updated_by = $1,
                             updated_at = NOW()
                         WHERE company_id = $2 AND lead_id = ANY($3::bigint[])`,
                        [actor, companyId, archiveIds]
                    );
                }
                if (deleteIds.length) {
                    await client.query(
                        `UPDATE public.leads SET merged_into_lead_id = NULL
                         WHERE company_id = $1 AND merged_into_lead_id = ANY($2::bigint[])`,
                        [companyId, deleteIds]
                    );
                    await client.query(
                        `DELETE FROM public.leads
                         WHERE company_id = $1 AND lead_id = ANY($2::bigint[])`,
                        [companyId, deleteIds]
                    );
                }
                await client.query("COMMIT");
                return sendJson(res, 200, {
                    success: true,
                    total_processed: targetIds.length,
                    archived_count: archiveIds.length,
                    deleted_count: deleteIds.length,
                    message: `${targetIds.length} lead(s) removed (${deleteIds.length} deleted, ${archiveIds.length} safely archived).`
                });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // DELETE lead (SAFE ARCHIVE if referenced by follow-ups, visits, duplicate reviews, or audit log; permanent delete only if unreferenced)
        const delMatch = urlPath.match(/^\/api\/leads\/(\d+)(?:\/delete)?$/);
        if ((method === "DELETE" && oneMatch) || (method === "POST" && urlPath.match(/^\/api\/leads\/(\d+)\/delete$/))) {
            const leadId = Number((delMatch || oneMatch)[1]);
            if (!Number.isSafeInteger(leadId) || leadId < 1) return deny(res, 400, "INVALID LEAD ID");

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const existing = await client.query(
                    `SELECT lead_id, lead_code, verification_status, is_archived FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                    [companyId, leadId]
                );
                if (!existing.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "LEAD NOT FOUND");
                }
                const refRes = await client.query(
                    `SELECT
                        (SELECT COUNT(*)::int FROM public.lead_followups WHERE company_id = $1 AND lead_id = $2) AS fu_cnt,
                        (SELECT COUNT(*)::int FROM public.lead_field_visits WHERE company_id = $1 AND lead_id = $2) AS visit_cnt,
                        (SELECT COUNT(*)::int FROM public.lead_duplicate_reviews WHERE company_id = $1 AND (lead_id = $2 OR matched_lead_id = $2)) AS dup_cnt,
                        (SELECT COUNT(*)::int FROM public.lead_audit_log WHERE company_id = $1 AND lead_id = $2) AS audit_cnt`,
                    [companyId, leadId]
                );
                const refs = refRes.rows[0] || {};
                const totalRefs = Number(refs.fu_cnt || 0) + Number(refs.visit_cnt || 0) + Number(refs.dup_cnt || 0) + Number(refs.audit_cnt || 0);
                if (totalRefs > 0) {
                    const upd = await client.query(
                        `UPDATE public.leads
                         SET is_archived = TRUE,
                             archived_at = NOW(),
                             archived_by = $1,
                             archived_reason = 'Archived via Delete action (historical records preserved)',
                             updated_by = $1,
                             updated_at = NOW()
                         WHERE company_id = $2 AND lead_id = $3
                         RETURNING *`,
                        [actor, companyId, leadId]
                    );
                    await client.query(
                        `INSERT INTO public.lead_audit_log (company_id, lead_id, field_name, old_value, new_value, change_source, modified_by, modified_by_user_id)
                         VALUES ($1,$2,'Record Status',$3,'Archived','Archive',$4,$5)`,
                        [companyId, leadId, existing.rows[0].verification_status || "Active", actor, actorId]
                    );
                    await client.query("COMMIT");
                    return sendJson(res, 200, {
                        success: true,
                        mode: "archived",
                        lead: upd.rows[0],
                        deleted_lead_id: leadId,
                        deleted_lead_code: existing.rows[0].lead_code,
                        message: `Lead ${existing.rows[0].lead_code} has linked history (follow-ups/visits/reviews/audit) and was safely archived instead of destroyed.`
                    });
                }
                await client.query(
                    `UPDATE public.leads SET merged_into_lead_id = NULL WHERE company_id = $1 AND merged_into_lead_id = $2`,
                    [companyId, leadId]
                );
                await client.query(
                    `DELETE FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                    [companyId, leadId]
                );
                await client.query("COMMIT");
                return sendJson(res, 200, {
                    success: true,
                    mode: "deleted",
                    deleted_lead_id: leadId,
                    deleted_lead_code: existing.rows[0].lead_code,
                    message: `Lead ${existing.rows[0].lead_code} deleted.`
                });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // POST manual save (create or edit ONLY the 6 Lead Master fields + optional unverified additional info)
        if (method === "POST" && urlPath === "/api/leads/save") {
            const body = await readBody(req, 2 * 1024 * 1024);
            const rawSourceId = body.source_id !== undefined && body.source_id !== null && body.source_id !== "" ? Number(body.source_id) : null;
            const companyName = cleanStr(body.company_name, 240);
            const contactName = cleanStr(body.contact_person_name, 180);
            const contactNumber = cleanStr(body.contact_number, 60);
            const address = cleanText(body.address, 2000);
            const additionalInfo = cleanText(body.additional_info, 4000);

            if (!companyName && !contactName && !contactNumber) {
                return deny(res, 400, "ENTER AT LEAST COMPANY NAME, CONTACT PERSON NAME, OR CONTACT NUMBER");
            }
            if (rawSourceId !== null && (!Number.isSafeInteger(rawSourceId) || rawSourceId < 1)) {
                return deny(res, 400, "INVALID LEAD SOURCE SELECTION");
            }

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                await client.query("SELECT pg_advisory_xact_lock(hashtext('lead_identity:' || $1::text))", [companyId]);

                let existingLead = null;
                if (body.lead_id) {
                    const leadId = Number(body.lead_id);
                    const curRes = await client.query(
                        `SELECT * FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                        [companyId, leadId]
                    );
                    if (!curRes.rows.length) {
                        await client.query("ROLLBACK");
                        return deny(res, 404, "LEAD NOT FOUND");
                    }
                    existingLead = curRes.rows[0];
                }

                let resolvedSourceId = null;
                let resolvedSourceName = "";
                let resolvedSourceCode = "";
                if (rawSourceId !== null) {
                    const srcRes = await client.query(
                        `SELECT source_id, source_code, source_name, status FROM public.lead_sources
                         WHERE company_id = $1 AND source_id = $2`,
                        [companyId, rawSourceId]
                    );
                    if (!srcRes.rows.length) {
                        await client.query("ROLLBACK");
                        return deny(res, 400, "SELECTED LEAD SOURCE NOT FOUND");
                    }
                    const srcRow = srcRes.rows[0];
                    const keepingSameInactive = existingLead && Number(existingLead.source_id) === Number(srcRow.source_id);
                    if (srcRow.status !== "Active" && !keepingSameInactive) {
                        await client.query("ROLLBACK");
                        return deny(res, 400, "SELECTED LEAD SOURCE IS INACTIVE. SELECT AN ACTIVE SOURCE.");
                    }
                    resolvedSourceId = srcRow.source_id;
                    resolvedSourceName = srcRow.source_name;
                    resolvedSourceCode = srcRow.source_code;
                } else if (existingLead && body.lead_source) {
                    resolvedSourceName = cleanStr(body.lead_source, 120);
                }

                if (existingLead) {
                    const changeSource = cleanStr(body.change_source, 60) || "Manual Edit";
                    const auditChanges = await recordLeadAuditDiff(client, {
                        companyId,
                        leadId: existingLead.lead_id,
                        oldRow: existingLead,
                        newValues: {
                            lead_source: resolvedSourceName,
                            company_name: companyName,
                            contact_person_name: contactName,
                            contact_number: contactNumber,
                            address,
                            additional_info: additionalInfo
                        },
                        changeSource,
                        actor,
                        actorId
                    });
                    const upd = await client.query(
                        `UPDATE public.leads
                         SET source_id = $1, lead_source = $2, company_name = $3, contact_person_name = $4,
                             contact_number = $5, address = $6, additional_info = $7,
                             updated_by = $8, updated_at = NOW()
                         WHERE company_id = $9 AND lead_id = $10
                         RETURNING *`,
                        [resolvedSourceId, resolvedSourceName, companyName, contactName, contactNumber, address, additionalInfo, actor, companyId, existingLead.lead_id]
                    );
                    await client.query("COMMIT");
                    return sendJson(res, 200, {
                        success: true,
                        lead: { ...upd.rows[0], source_code: resolvedSourceCode, source_name: resolvedSourceName },
                        auditChanges,
                        duplicateMatch: null
                    });
                }

                const existingRes = await client.query(
                    `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                            l.verification_status, COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage, l.import_batch_id, l.created_at,
                            COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE NULL END) AS upload_code,
                            b.uploaded_at
                     FROM public.leads l
                     LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                     WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE`,
                    [companyId]
                );
                const dup = detectDuplicateMatch(
                    { company_name: companyName, contact_person_name: contactName, contact_number: contactNumber, address },
                    existingRes.rows
                );
                if (dup) {
                    await client.query("ROLLBACK");
                    return sendJson(res, 409, { success: false, duplicate: true, hard_block: isHardBlockedMatch(dup), duplicateMatch: dup,
                        message: dup.match_reason });
                }
                const leadCode = await generateNextLeadCode(client, companyId);
                const openDirectly = Boolean(body.open_directly);
                const initStatus = dup ? "Duplicate Hold" : (openDirectly ? "Verified" : "Unverified");
                const initStage = openDirectly ? "OPEN" : "CALL_VERIFICATION";
                const entryMethod = openDirectly ? "qualification_direct" : "manual";

                const ins = await client.query(
                    `INSERT INTO public.leads (
                        company_id, branch_id, lead_code, source_id, lead_source, company_name,
                        contact_person_name, contact_number, address, additional_info,
                        additional_info_verified, entry_method, verification_status, lead_stage,
                        created_by, created_by_user_id, updated_by
                     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE,$11,$12,$13,$14,$15,$14)
                     RETURNING *`,
                    [companyId, activeBranchId, leadCode, resolvedSourceId, resolvedSourceName, companyName, contactName, contactNumber, address, additionalInfo, entryMethod, initStatus, initStage, actor, actorId]
                );
                const saved = ins.rows[0];
                if (dup) {
                    await client.query(
                        `INSERT INTO public.lead_duplicate_reviews (company_id, lead_id, matched_lead_id, match_type, match_reason, review_status)
                         VALUES ($1, $2, $3, $4, $5, 'Pending')`,
                        [companyId, saved.lead_id, dup.matched_lead_id, dup.match_type, dup.match_reason]
                    );
                }
                await client.query("COMMIT");
                return sendJson(res, 201, {
                    success: true,
                    lead: { ...saved, source_code: resolvedSourceCode, source_name: resolvedSourceName },
                    duplicateMatch: dup
                });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // POST preview row-level validation & duplicates before bulk Excel import (read-only check)
        if (method === "POST" && urlPath === "/api/leads/import/check") {
            const body = await readBody(req, 8 * 1024 * 1024);
            const rows = Array.isArray(body.rows) ? body.rows : [];
            const [existingRes, srcRes] = await Promise.all([
                pool.query(
                    `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                            l.verification_status, COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage, l.import_batch_id, l.created_at,
                            COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE NULL END) AS upload_code,
                            b.uploaded_at
                     FROM public.leads l
                     LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                     WHERE l.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE`,
                    [companyId]
                ),
                pool.query(
                    `SELECT source_id, source_code, source_name, status FROM public.lead_sources WHERE company_id = $1`,
                    [companyId]
                )
            ]);
            const activeSourceMap = new Map();
            for (const s of srcRes.rows) {
                if (s.status === "Active") {
                    activeSourceMap.set(String(s.source_name || "").toLowerCase().trim(), s);
                    activeSourceMap.set(String(s.source_code || "").toLowerCase().trim(), s);
                }
            }
            const working = [...existingRes.rows];
            const preview = rows.slice(0, 1000).map((raw, idx) => {
                const v = validateImportRow(raw, activeSourceMap, { allowUnlistedSource: true });
                if (v.isEmpty) {
                    return { rowNo: idx + 1, status: "empty", errors: [], warnings: [], reason: "Row is completely blank (no company, contact name, or contact number)." };
                }
                if (v.errors.length) {
                    return {
                        rowNo: idx + 1,
                        status: "invalid",
                        errors: v.errors,
                        warnings: v.warnings,
                        reason: v.errors.join(" "),
                        lead_source: v.lead_source,
                        company_name: v.company_name,
                        contact_person_name: v.contact_person_name,
                        contact_number: v.contact_number,
                        address: v.address,
                        additional_info: v.additional_info
                    };
                }
                const dup = detectDuplicateMatch({ company_name: v.company_name, contact_person_name: v.contact_person_name, contact_number: v.contact_number, address: v.address }, working);
                if (!dup) working.push({ lead_id: null, lead_code: `ROW-${idx + 1}`, company_name: v.company_name, contact_person_name: v.contact_person_name, contact_number: v.contact_number, address: v.address, verification_status: "Unverified" });
                return {
                    rowNo: idx + 1,
                    status: dup ? (dup.category === "errors" ? "error" : "duplicate") : "ready",
                    errors: [],
                    warnings: v.warnings,
                    duplicateReason: dup ? dup.match_reason : "",
                    matchType: dup ? dup.match_type : "",
                    matchClass: dup ? dup.match_class : "",
                    hardBlock: dup ? isHardBlockedMatch(dup) : false,
                    category: dup ? dup.category : "ready",
                    lead_source: v.matchedSource ? v.matchedSource.source_name : v.lead_source,
                    company_name: v.company_name,
                    contact_person_name: v.contact_person_name,
                    contact_number: v.contact_number,
                    address: v.address,
                    additional_info: v.additional_info
                };
            });
            return sendJson(res, 200, { success: true, preview });
        }

        // POST upload: stage every row for review. Nothing enters Lead Master until an explicit approve action.
        if (method === "POST" && urlPath === "/api/leads/import") {
            const body = await readBody(req, 8 * 1024 * 1024);
            const rows = Array.isArray(body.rows) ? body.rows.slice(0, 1000) : [];
            if (!rows.length) return deny(res, 400, "NO LEAD ROWS PROVIDED FOR IMPORT");
            const fileName = cleanStr(body.file_name || "Excel Paste", 240);
            const entryMethod = body.entry_method === "excel_paste" ? "excel_paste" : "excel_upload";
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL lock_timeout = '5000'");
                await client.query("SET LOCAL statement_timeout = '90000'");
                await client.query("SELECT pg_advisory_xact_lock(hashtext('lead_identity:' || $1::text))", [companyId]);
                const dailyCounter = await client.query(
                    `INSERT INTO public.lead_import_daily_counters (company_id, upload_date, last_number)
                     VALUES ($1, (NOW() AT TIME ZONE 'Asia/Kolkata')::date, 1)
                     ON CONFLICT (company_id, upload_date)
                     DO UPDATE SET last_number = public.lead_import_daily_counters.last_number + 1
                     RETURNING upload_date, last_number, TO_CHAR(upload_date, 'YYYYMMDD') AS date_part`,
                    [companyId]
                );
                const rowCounter = dailyCounter.rows[0] || {};
                const dailyNumber = Number(rowCounter.last_number || 1);
                let datePart = String(rowCounter.date_part || "").replace(/\D/g, "").slice(0, 8);
                if (datePart.length !== 8) {
                    const d = rowCounter.upload_date instanceof Date
                        ? rowCounter.upload_date
                        : new Date(rowCounter.upload_date || Date.now());
                    datePart = Number.isNaN(d.getTime())
                        ? new Date().toISOString().slice(0, 10).replace(/-/g, "")
                        : d.toISOString().slice(0, 10).replace(/-/g, "");
                }
                const uploadCode = `UPLOAD-${datePart}-${String(dailyNumber).padStart(3, "0")}`.slice(0, 64);
                const batchIns = await client.query(
                    `INSERT INTO public.lead_import_batches (company_id, file_name, entry_method, total_rows, uploaded_by, uploaded_by_user_id, upload_code)
                     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
                    [companyId, fileName, entryMethod, rows.length, actor, actorId, uploadCode]
                );
                const batch = batchIns.rows[0];
                await client.query(`CREATE TABLE IF NOT EXISTS public.lead_import_errors AS SELECT batch_id, company_id FROM public.lead_import_batches WHERE FALSE`);
                await client.query(`ALTER TABLE public.lead_import_errors
                    ADD COLUMN IF NOT EXISTS error_id BIGSERIAL,
                    ADD COLUMN IF NOT EXISTS row_no INTEGER,
                    ADD COLUMN IF NOT EXISTS row_data JSONB NOT NULL DEFAULT '{}'::jsonb,
                    ADD COLUMN IF NOT EXISTS error_reason TEXT NOT NULL DEFAULT '',
                    ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'Pending',
                    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
                    ADD COLUMN IF NOT EXISTS reviewed_by TEXT`);
                await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS lead_import_errors_pk ON public.lead_import_errors(error_id)`);
                const [srcRes, existingRes] = await Promise.all([
                    client.query(`SELECT source_id, source_code, source_name, status FROM public.lead_sources WHERE company_id = $1`, [companyId]),
                    client.query(`SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                                         l.verification_status, COALESCE(l.lead_stage, 'CALL_VERIFICATION') AS lead_stage, l.import_batch_id, l.created_at,
                                         COALESCE(NULLIF(TRIM(b.upload_code), ''), CASE WHEN l.import_batch_id IS NOT NULL THEN 'UPLOAD-' || LPAD(l.import_batch_id::text, 3, '0') ELSE NULL END) AS upload_code,
                                         b.uploaded_at
                                  FROM public.leads l
                                  LEFT JOIN public.lead_import_batches b ON b.company_id = l.company_id AND b.batch_id = l.import_batch_id
                                  WHERE l.company_id = $1 AND COALESCE(l.is_archived,FALSE) = FALSE`, [companyId])
                ]);
                const sourceMap = new Map();
                for (const src of srcRes.rows) if (src.status === "Active") {
                    sourceMap.set(String(src.source_name || "").toLowerCase().trim(), src);
                    sourceMap.set(String(src.source_code || "").toLowerCase().trim(), src);
                }
                const working = [...existingRes.rows];
                let duplicateHoldCount = 0, errorCount = 0, readyCount = 0;
                const stagedRows = [];
                for (let idx = 0; idx < rows.length; idx++) {
                    const raw = rows[idx] || {};
                    const v = validateImportRow(raw, sourceMap, { allowUnlistedSource: true });
                    let reason = "READY TO SEND";
                    if (v.isEmpty) { reason = "ERROR: Empty row skipped. Add the required lead details."; errorCount++; }
                    else if (v.errors.length) { reason = "ERROR: " + v.errors.join(" "); errorCount++; }
                    else {
                        const dup = detectDuplicateMatch({
                            company_name:v.company_name, contact_person_name:v.contact_person_name,
                            contact_number:v.contact_number, address:v.address
                        }, working, uploadCode);
                        if (dup) {
                            reason = `${dup.reason_prefix}: ${dup.match_reason}`;
                            if (dup.category === "duplicate") duplicateHoldCount++;
                            else errorCount++;
                        } else {
                            readyCount++;
                        }
                        // Also compare subsequent rows inside the same Excel against this row.
                        working.push({
                            company_name: v.company_name,
                            contact_person_name: v.contact_person_name,
                            contact_number: v.contact_number,
                            address: v.address,
                            upload_code: uploadCode,
                            uploaded_at: new Date(),
                            same_upload_row_no: idx + 2,
                            lead_code: "",
                            verification_status: "Unverified"
                        });
                    }
                    stagedRows.push(client.query(
                        `INSERT INTO public.lead_import_errors (batch_id,company_id,row_no,row_data,error_reason,review_status)
                         VALUES ($1,$2,$3,$4::jsonb,$5,'Pending')`,
                        [batch.batch_id,companyId,idx+2,JSON.stringify(raw),reason]
                    ));
                }
                await Promise.all(stagedRows);
                await client.query(
                    `UPDATE public.lead_import_batches SET inserted_count=0, duplicate_hold_count=$1, error_count=$2
                     WHERE batch_id=$3 AND company_id=$4`,
                    [duplicateHoldCount,errorCount,batch.batch_id,companyId]
                );
                await client.query("COMMIT");
                return sendJson(res,201,{success:true,batch:{...batch,upload_code:uploadCode,inserted_count:0,duplicate_hold_count:duplicateHoldCount,error_count:errorCount},
                    summary:{total:rows.length,ready:readyCount,duplicates_held:duplicateHoldCount,invalid_errors:errorCount,added:0},
                    message:"Upload staged. Review and push rows from Upload Review."});
            } catch(err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally { client.release(); }
        }

        // POST record follow-up verification attempt (separate immutable row in lead_followups)
        const fuMatch = urlPath.match(/^\/api\/leads\/(\d+)\/followups$/);
        if (method === "POST" && fuMatch) {
            const leadId = Number(fuMatch[1]);
            const body = await readBody(req, 1024 * 1024);
            const callOutcome = cleanStr(body.call_outcome, 140);
            const businessClassification = cleanStr(body.business_classification, 140);
            const outcome = businessClassification || callOutcome || cleanStr(body.outcome, 140);
            const remarks = cleanText(body.remarks, 4000);
            const priorityCode = cleanStr(body.priority_code, 80) || null;
            const markAdditionalVerified = Boolean(body.mark_additional_verified);
            const followupDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.followup_date || ""))
                ? String(body.followup_date)
                : new Date().toISOString().slice(0, 10);
            const nextFollowupDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.next_followup_date || ""))
                ? String(body.next_followup_date)
                : null;

            if (!outcome && !remarks && !priorityCode) {
                return deny(res, 400, "RECORD AN OUTCOME OR REMARK");
            }

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const cur = await client.query(
                    `SELECT * FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                    [companyId, leadId]
                );
                if (!cur.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "LEAD NOT FOUND");
                }
                const ins = await client.query(
                    `INSERT INTO public.lead_followups (
                        company_id, lead_id, followup_date, next_followup_date, outcome, remarks, assigned_priority, call_outcome, business_classification, recorded_by, recorded_by_user_id
                     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
                    [companyId, leadId, followupDate, nextFollowupDate, outcome, remarks, priorityCode, callOutcome, businessClassification, actor, actorId]
                );
                const nextStatus = cur.rows[0].verification_status === "Duplicate Hold"
                    ? "Duplicate Hold"
                    : "Verified";
                const upd = await client.query(
                    `UPDATE public.leads
                     SET verification_status = $1,
                         latest_outcome = COALESCE(NULLIF($2, ''), latest_outcome),
                         latest_remark = COALESCE(NULLIF($3, ''), latest_remark),
                         priority_code = COALESCE($4, priority_code),
                         additional_info_verified = CASE WHEN $5 THEN TRUE ELSE additional_info_verified END,
                         last_followup_at = NOW(),
                         followup_count = followup_count + 1,
                         updated_by = $6,
                         updated_at = NOW()
                     WHERE company_id = $7 AND lead_id = $8
                     RETURNING *`,
                    [nextStatus, businessClassification || outcome, remarks, priorityCode, markAdditionalVerified, actor, companyId, leadId]
                );
                await client.query("COMMIT");
                return sendJson(res, 201, { success: true, followup: ins.rows[0], lead: upd.rows[0] });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // POST bulk approve duplicate reviews in one transaction (single DB round-trip set)
        if (method === "POST" && urlPath === "/api/leads/duplicates/resolve-bulk") {
            const body = await readBody(req, 1024 * 1024);
            const ids = [...new Set((Array.isArray(body.review_ids) ? body.review_ids : [])
                .map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
            const remark = cleanText(body.remark, 1000);
            if (!ids.length) return deny(res, 400, "SELECT AT LEAST ONE DUPLICATE REVIEW");
            if (ids.length > 1000) return deny(res, 400, "BULK APPROVAL LIMIT IS 1000");
            if (!remark) return deny(res, 400, "CHECKER REMARK IS REQUIRED");

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const selected = await client.query(
                    `SELECT dr.review_id, dr.lead_id, dr.matched_lead_id,
                            l.company_name, l.contact_person_name, l.contact_number, l.address,
                            ml.lead_code AS matched_lead_code, ml.company_name AS matched_company_name,
                            ml.contact_person_name AS matched_contact_person_name,
                            ml.contact_number AS matched_contact_number, ml.address AS matched_address
                     FROM public.lead_duplicate_reviews dr
                     JOIN public.leads l ON l.company_id = dr.company_id AND l.lead_id = dr.lead_id
                     LEFT JOIN public.leads ml ON ml.lead_id = dr.matched_lead_id
                     WHERE dr.company_id = $1 AND dr.review_id = ANY($2::bigint[])
                       AND dr.review_status = 'Pending'
                     FOR UPDATE OF dr`,
                    [companyId, ids]
                );
                if (selected.rows.length !== ids.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 409, "ONE OR MORE REVIEWS ARE NO LONGER PENDING. REFRESH AND TRY AGAIN.");
                }
                const exactDuplicate = selected.rows.find(row => {
                    const match = detectDuplicateMatch({
                        company_name: row.company_name, contact_person_name: row.contact_person_name,
                        contact_number: row.contact_number, address: row.address
                    }, [{
                        lead_id: row.matched_lead_id, lead_code: row.matched_lead_code,
                        company_name: row.matched_company_name, contact_person_name: row.matched_contact_person_name,
                        contact_number: row.matched_contact_number, address: row.matched_address
                    }]);
                    return match && match.match_class === "exact";
                });
                if (exactDuplicate) {
                    await client.query("ROLLBACK");
                    return deny(res, 409, "EXACT DUPLICATE CANNOT BE APPROVED AS UNIQUE. Keep it out of Lead Master.");
                }
                const leadIds = selected.rows.map(row => row.lead_id);
                await client.query(
                    `UPDATE public.leads
                     SET verification_status = 'Unverified', updated_by = $1, updated_at = NOW()
                     WHERE company_id = $2 AND lead_id = ANY($3::bigint[])`,
                    [actor, companyId, leadIds]
                );
                const updated = await client.query(
                    `UPDATE public.lead_duplicate_reviews
                     SET review_status = 'Approved Unique', checker_remark = $1,
                         reviewed_by = $2, reviewed_by_user_id = $3, reviewed_at = NOW()
                     WHERE company_id = $4 AND review_id = ANY($5::bigint[])
                       AND review_status = 'Pending'
                     RETURNING review_id`,
                    [remark, actor, actorId, companyId, ids]
                );
                if (updated.rows.length !== ids.length) throw new Error("Bulk approval count mismatch.");
                await client.query("COMMIT");
                return sendJson(res, 200, { success: true, approved_count: updated.rows.length });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // POST resolve duplicate review (Approve as Unique / Merge / Reject Duplicate)
        const dupMatch = urlPath.match(/^\/api\/leads\/duplicates\/(\d+)\/resolve$/);
        if (method === "POST" && dupMatch) {
            const reviewId = Number(dupMatch[1]);
            const body = await readBody(req, 1024 * 1024);
            const action = cleanStr(body.action, 40);
            const remark = cleanText(body.remark, 1000);
            if (!["approve_unique", "merge", "reject_duplicate"].includes(action)) {
                return deny(res, 400, "INVALID DUPLICATE RESOLUTION ACTION");
            }
            if ((action === "reject_duplicate" || action === "approve_unique") && !remark) {
                return deny(res, 400, "CHECKER REMARK IS REQUIRED");
            }

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SET LOCAL statement_timeout = '20000'");
                const revRes = await client.query(
                    `SELECT * FROM public.lead_duplicate_reviews WHERE company_id = $1 AND review_id = $2`,
                    [companyId, reviewId]
                );
                if (!revRes.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "DUPLICATE REVIEW RECORD NOT FOUND");
                }
                const rev = revRes.rows[0];
                if (action === "approve_unique") {
                    const candidateRes = await client.query(
                        `SELECT l.company_name, l.contact_person_name, l.contact_number, l.address,
                                ml.lead_code AS matched_lead_code, ml.company_name AS matched_company_name,
                                ml.contact_person_name AS matched_contact_person_name,
                                ml.contact_number AS matched_contact_number, ml.address AS matched_address
                         FROM public.leads l
                         LEFT JOIN public.leads ml ON ml.lead_id = $3
                         WHERE l.company_id = $1 AND l.lead_id = $2`,
                        [companyId, rev.lead_id, rev.matched_lead_id]
                    );
                    const row = candidateRes.rows[0];
                    const exact = row && detectDuplicateMatch({
                        company_name: row.company_name, contact_person_name: row.contact_person_name,
                        contact_number: row.contact_number, address: row.address
                    }, [{
                        lead_id: rev.matched_lead_id, lead_code: row.matched_lead_code,
                        company_name: row.matched_company_name, contact_person_name: row.matched_contact_person_name,
                        contact_number: row.matched_contact_number, address: row.matched_address
                    }]);
                    if (exact && exact.match_class === "exact") {
                        await client.query("ROLLBACK");
                        return deny(res, 409, "EXACT DUPLICATE CANNOT BE APPROVED AS UNIQUE. Keep it out of Lead Master.");
                    }
                }
                let reviewStatus = "Approved Unique";
                if (action === "approve_unique") {
                    reviewStatus = "Approved Unique";
                    await client.query(
                        `UPDATE public.leads SET verification_status = 'Unverified', updated_by = $1, updated_at = NOW()
                         WHERE company_id = $2 AND lead_id = $3`,
                        [actor, companyId, rev.lead_id]
                    );
                } else if (action === "merge") {
                    reviewStatus = "Merged";
                    const srcRes = await client.query(
                        `SELECT * FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                        [companyId, rev.lead_id]
                    );
                    const src = srcRes.rows[0];
                    if (src && rev.matched_lead_id) {
                        const note = `Merged from ${src.lead_code} (${src.lead_source || "No source"}): ${src.contact_person_name || ""} ${src.contact_number || ""} ${src.additional_info || ""}`.trim();
                        await client.query(
                            `UPDATE public.leads
                             SET additional_info = CASE
                                    WHEN COALESCE(additional_info, '') = '' THEN $1
                                    ELSE additional_info || E'\n' || $1
                                 END,
                                 updated_by = $2, updated_at = NOW()
                             WHERE company_id = $3 AND lead_id = $4`,
                            [note, actor, companyId, rev.matched_lead_id]
                        );
                    }
                    await client.query(
                        `UPDATE public.leads
                         SET verification_status = 'Merged', merged_into_lead_id = $1, latest_remark = $2,
                             updated_by = $3, updated_at = NOW()
                         WHERE company_id = $4 AND lead_id = $5`,
                        [rev.matched_lead_id, remark || "Merged into existing lead", actor, companyId, rev.lead_id]
                    );
                } else if (action === "reject_duplicate") {
                    reviewStatus = "Rejected Duplicate";
                    await client.query(
                        `UPDATE public.leads
                         SET verification_status = 'Duplicate Rejected', latest_remark = $1,
                             updated_by = $2, updated_at = NOW()
                         WHERE company_id = $3 AND lead_id = $4`,
                        [remark, actor, companyId, rev.lead_id]
                    );
                }

                const updRev = await client.query(
                    `UPDATE public.lead_duplicate_reviews
                     SET review_status = $1, checker_remark = $2, reviewed_by = $3, reviewed_by_user_id = $4, reviewed_at = NOW()
                     WHERE company_id = $5 AND review_id = $6
                     RETURNING *`,
                    [reviewStatus, remark, actor, actorId, companyId, reviewId]
                );
                await client.query("COMMIT");
                return sendJson(res, 200, { success: true, review: updRev.rows[0] });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        return deny(res, 404, "LEAD API ROUTE NOT FOUND");
    } catch (err) {
        console.error("[LEAD API ERROR]", {
            method, urlPath,
            code: err?.code || null,
            detail: err?.detail || null,
            constraint: err?.constraint || null,
            table: err?.table || null,
            column: err?.column || null,
            schema: err?.schema || null,
            message: err?.message || String(err),
            stack: err?.stack || null
        });
        if (err?.statusCode) {
            return deny(res, err.statusCode, err.message);
        }
        const code = String(err?.code || "");
        if (code === "57014" || code === "55P03" || isDbConnectionError(err)) {
            return deny(res, 503, "DATABASE TIMED OUT OR TEMPORARILY UNAVAILABLE. PLEASE RETRY.");
        }
        return deny(res, 500, `LEAD API ERROR: ${cleanStr(err?.message || "DATABASE REQUEST FAILED", 180)}`);
    }
}

module.exports = { ensureSchema, handleRequest, FOLLOWUP_OUTCOMES, TEMPLATE_HEADERS };
