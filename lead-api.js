"use strict";

const fs = require("node:fs");
const path = require("node:path");

const CALL_OUTCOMES = ["Switch Off", "Call Cut", "Not Reachable", "Invalid Number", "Wrong Contact Person", "Contact Successful"];
const BUSINESS_CLASSIFICATIONS = ["Transport Requirement Available", "Requested Company Visit", "Requested Callback", "No Current Requirement", "Not Interested", "Wrong Contact Person", "Existing Transporter"];
const FOLLOWUP_OUTCOMES = CALL_OUTCOMES;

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
    if (digits.length < 10) return "";
    return digits.slice(-10);
}

function normName(val) {
    return String(val || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function normAddress(val) {
    return String(val || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

// Duplicate keys are exact normalized Company Name, last-10-digit Contact Number, or exact normalized Address. Contact Person alone is never a duplicate key.
function detectDuplicateMatch(candidate, existingLeads) {
    const cNameNorm = normName(candidate.company_name);
    const cAddress = normAddress(candidate.address);
    const cPhone = normPhone(candidate.contact_number);

    for (const ex of existingLeads) {
        const eNameNorm = normName(ex.company_name);
        const eAddress = normAddress(ex.address);
        const ePhone = normPhone(ex.contact_number);
        let matchType = "";
        let matchReason = "";
        if (cNameNorm && eNameNorm && cNameNorm === eNameNorm) {
            matchType = "exact_name";
            matchReason = `Company name exactly matches ${ex.lead_code} (${ex.company_name})`;
        } else if (cPhone && ePhone && cPhone === ePhone) {
            matchType = "exact_phone";
            matchReason = `Contact number (last 10 digits) exactly matches ${ex.lead_code} (${ex.company_name})`;
        } else if (cAddress && eAddress && cAddress === eAddress) {
            matchType = "exact_address";
            matchReason = `Address exactly matches ${ex.lead_code} (${ex.company_name || "No Company Name"})`;
        }
        if (matchType) {
            return {
                matched_lead_id: ex.lead_id,
                matched_lead_code: ex.lead_code,
                matched_company_name: ex.company_name,
                match_type: matchType,
                match_reason: matchReason
            };
        }
    }
    return null;
}

function xmlEscape(val) {
    return String(val ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function buildSpreadsheetXml() {
    const sampleRow = ["", "", "", "", "", ""];
    const headerCells = TEMPLATE_HEADERS.map(h => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join("");
    const sampleCells = sampleRow.map(v => `<Cell ss:StyleID="smp"><Data ss:Type="String">${xmlEscape(v)}</Data></Cell>`).join("");
    const noteLines = [
        "1. Do NOT rename, remove, or reorder the 6 header columns on the 'Leads_Template' sheet.",
        "2. Leave Column 1 (Lead ID - Auto) blank; the ERP generates the Lead ID after a valid row is saved.",
        "3. Enter a Source Name or Source Code from MASTER → Lead Source Master in Column 2; leave blank if not known.",
        "4. Fill Company Name, Contact Person Name, Contact Number and Address in Columns 3–6. Leave unknown details blank; do not enter fake values.",
        "5. Potential duplicates are NOT deleted; they are placed in Duplicate Review for a user decision.",
        "6. Manual Entry, Excel Upload and Direct Copy-Paste all save to the same Lead Master database.",
        "7. Start entering real lead rows below the header. The template contains no sample company or dummy lead."
    ];
    const noteRows = noteLines.map(t => `<Row><Cell><Data ss:Type="String">${xmlEscape(t)}</Data></Cell></Row>`).join("");

    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Calibri" ss:Size="11"/></Style>
  <Style ss:ID="hdr">
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#173A58" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
   </Borders>
  </Style>
  <Style ss:ID="smp">
   <Font ss:FontName="Calibri" ss:Size="10" ss:Italic="1" ss:Color="#475569"/>
   <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Leads_Template">
  <Table>
   <Column ss:Width="150"/>
   <Column ss:Width="220"/>
   <Column ss:Width="170"/>
   <Column ss:Width="190"/>
   <Column ss:Width="280"/>
   <Column ss:Width="260"/>
   <Row ss:Height="22">${headerCells}</Row>
   <Row>${sampleCells}</Row>
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Instructions">
  <Table>
   <Column ss:Width="680"/>
   <Row><Cell ss:StyleID="hdr"><Data ss:Type="String">RAJA ERP — STANDARD LEAD IMPORT TEMPLATE INSTRUCTIONS</Data></Cell></Row>
   ${noteRows}
  </Table>
 </Worksheet>
</Workbook>`;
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
async function ensureSchema(pool) {
    if (schemaEnsured) return;
    if (schemaPromise) return schemaPromise;
    schemaPromise = (async () => {
        const statements = [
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
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS source_id BIGINT REFERENCES public.lead_sources(source_id) ON DELETE SET NULL`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archived_by VARCHAR(120)`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS archived_reason TEXT`,
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_company_code ON public.leads (company_id, lead_code)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_status ON public.leads (company_id, verification_status, created_at DESC)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_batch ON public.leads (company_id, import_batch_id)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_source ON public.leads (company_id, source_id)`,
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
            `CREATE INDEX IF NOT EXISTS ix_lead_audit_lead ON public.lead_audit_log (company_id, lead_id, modified_at DESC)`,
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
            `ALTER TABLE public.lead_followups ADD COLUMN IF NOT EXISTS next_followup_date DATE`,
            `ALTER TABLE public.lead_followups ADD COLUMN IF NOT EXISTS call_outcome VARCHAR(80)`,
            `ALTER TABLE public.lead_followups ADD COLUMN IF NOT EXISTS business_classification VARCHAR(100)`,
            `ALTER TABLE public.lead_followups ADD COLUMN IF NOT EXISTS work_bucket VARCHAR(40)`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS call_outcome VARCHAR(80)`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS business_classification VARCHAR(100)`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS work_bucket VARCHAR(40)`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS next_followup_date DATE`,
            `ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS lead_status VARCHAR(10) NOT NULL DEFAULT 'Open'`,
            `UPDATE public.leads SET lead_status = CASE WHEN call_outcome = 'Invalid Number' OR business_classification = 'Not Interested' THEN 'Close' ELSE 'Open' END`,
            `UPDATE public.leads SET work_bucket = CASE WHEN call_outcome = 'Invalid Number' THEN 'Invalid' WHEN call_outcome IN ('Switch Off','Call Cut') THEN call_outcome WHEN call_outcome = 'Contact Successful' THEN COALESCE(NULLIF(business_classification,''),'Received') ELSE 'Uncalled' END WHERE COALESCE(work_bucket,'') IN ('Retry Queue','Hot / Priority','Field Visit Queue','Callback Queue','Hold / Future','Closed')`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_work_bucket ON public.leads (company_id, work_bucket, next_followup_date)`,
            `CREATE INDEX IF NOT EXISTS ix_lead_followups_lead ON public.lead_followups (company_id, lead_id, created_at DESC)`,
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
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_lead_field_visits_code ON public.lead_field_visits (company_id, visit_code)`,
            `CREATE INDEX IF NOT EXISTS ix_lead_field_visits_lead ON public.lead_field_visits (company_id, lead_id, visit_date DESC, created_at DESC)`,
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
            `CREATE INDEX IF NOT EXISTS ix_lead_visit_routes_visit ON public.lead_field_visit_routes (company_id, visit_id)`,
            `CREATE TABLE IF NOT EXISTS public.lead_duplicate_reviews (
                review_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                matched_lead_id BIGINT REFERENCES public.leads(lead_id) ON DELETE SET NULL,
                match_type VARCHAR(40) NOT NULL DEFAULT 'exact_name',
                match_reason TEXT DEFAULT '',
                review_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
                checker_remark TEXT DEFAULT '',
                reviewed_by VARCHAR(120),
                reviewed_by_user_id BIGINT,
                reviewed_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE INDEX IF NOT EXISTS ix_lead_dup_reviews_company_status ON public.lead_duplicate_reviews (company_id, review_status, created_at DESC)`,
            `CREATE TABLE IF NOT EXISTS public.lead_business_profiles (
                business_profile_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                profile_data JSONB NOT NULL DEFAULT '{}'::jsonb,
                current_transport_problems JSONB NOT NULL DEFAULT '[]'::jsonb,
                recorded_by VARCHAR(120),
                recorded_by_user_id BIGINT,
                record_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                last_modified_by VARCHAR(120),
                last_modified_by_user_id BIGINT,
                last_modified_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                UNIQUE(company_id, lead_id)
            )`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS profile_data JSONB NOT NULL DEFAULT '{}'::jsonb`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS current_transport_problems JSONB NOT NULL DEFAULT '[]'::jsonb`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS recorded_by_user_id BIGINT`,
            `ALTER TABLE public.lead_business_profiles ADD COLUMN IF NOT EXISTS last_modified_by_user_id BIGINT`,
            `CREATE INDEX IF NOT EXISTS ix_lead_business_profiles_company ON public.lead_business_profiles(company_id, lead_id)`,
            `CREATE TABLE IF NOT EXISTS public.lead_business_profile_routes (
                route_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                business_profile_id BIGINT NOT NULL REFERENCES public.lead_business_profiles(business_profile_id) ON DELETE CASCADE,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                origin_location VARCHAR(300) NOT NULL DEFAULT '',
                destination_location VARCHAR(300) NOT NULL DEFAULT '',
                route_remarks TEXT NOT NULL DEFAULT '',
                display_order INTEGER NOT NULL DEFAULT 1,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE INDEX IF NOT EXISTS ix_lead_business_profile_routes_profile ON public.lead_business_profile_routes(company_id, business_profile_id, display_order)`,
            `CREATE TABLE IF NOT EXISTS public.lead_business_profile_audit (
                audit_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                business_profile_id BIGINT NOT NULL REFERENCES public.lead_business_profiles(business_profile_id) ON DELETE CASCADE,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                previous_profile_data JSONB NOT NULL DEFAULT '{}'::jsonb,
                updated_profile_data JSONB NOT NULL DEFAULT '{}'::jsonb,
                previous_routes JSONB NOT NULL DEFAULT '[]'::jsonb,
                updated_routes JSONB NOT NULL DEFAULT '[]'::jsonb,
                modified_by VARCHAR(120),
                modified_by_user_id BIGINT,
                modified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE INDEX IF NOT EXISTS ix_lead_business_profile_audit_profile ON public.lead_business_profile_audit(company_id, business_profile_id, modified_at DESC)`,
            `CREATE TABLE IF NOT EXISTS public.lead_priority_options (
                priority_id SERIAL PRIMARY KEY,
                priority_code VARCHAR(40) NOT NULL UNIQUE,
                priority_label VARCHAR(120) NOT NULL,
                display_order INTEGER NOT NULL DEFAULT 1,
                is_active BOOLEAN NOT NULL DEFAULT TRUE
            )`,
            // Remove meaningless P-01..P-18 placeholder priority options; keep priority unassigned until finalized.
            `DELETE FROM public.lead_priority_options WHERE priority_label ILIKE '%Unassigned Final Label%' OR priority_label ILIKE '%To be finalized%'`
        ];
        for (const sql of statements) {
            await pool.query(sql);
        }
        schemaEnsured = true;
    })().catch(err => {
        schemaPromise = null;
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

function validateImportRow(raw, activeSourceMap) {
    const lead_source = cleanStr(raw.lead_source, 120);
    const company_name = cleanStr(raw.company_name, 240);
    const contact_person_name = cleanStr(raw.contact_person_name, 180);
    const contact_number = cleanStr(raw.contact_number, 60);
    const address = cleanText(raw.address, 2000);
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
    if (!company_name) {
        errors.push("Company Name is required.");
    }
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
            errors.push(`Unknown or inactive Lead Source "${lead_source}". Create/activate it in MASTER → Lead Source Master first.`);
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

    // Template downloads do not require DB mutation
    // Serve the genuine macro-enabled lead template (embedded VBA project + worksheet button).
    if (method === "GET" && urlPath === "/api/leads/template.xlsm") {
        const templatePath = path.join(__dirname, "public", "templates", "RAJA_ERP_Lead_Import_Template.xlsm");
        if (!fs.existsSync(templatePath)) {
            res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
            res.end("The macro-enabled Excel template is being prepared. Please try again shortly.");
            return true;
        }
        const workbook = fs.readFileSync(templatePath);
        res.writeHead(200, {
            "Content-Type": "application/vnd.ms-excel.sheet.macroEnabled.12",
            "Content-Disposition": 'attachment; filename="RAJA_ERP_Lead_Import_Template.xlsm"',
            "Content-Length": workbook.length,
            "Cache-Control": "no-store"
        });
        res.end(workbook);
        return true;
    }

    if (method === "GET" && urlPath === "/api/leads/template.xls") {
        const xml = buildSpreadsheetXml();
        res.writeHead(200, {
            "Content-Type": "application/vnd.ms-excel; charset=utf-8",
            "Content-Disposition": 'attachment; filename="RAJA_ERP_Lead_Import_Template.xls"',
            "Cache-Control": "no-store"
        });
        res.end(xml);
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

        await ensureSchema(pool);
        const actor = cleanStr(user?.full_name || user?.username || "SYSTEM", 120);
        const actorId = user?.user_id ? Number(user.user_id) : null;
        const activeBranchId = Number(session?.branchId || session?.active_branch_id || 0) || null;

        // =============================================================
        // LEAD SOURCE MASTER ROUTES (/api/lead-sources*)
        // =============================================================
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


        // Open Lead Business Profile: open leads only.
        if (method === "GET" && urlPath === "/api/leads/business-profiles") {
            const r = await pool.query(
                `SELECT l.lead_id, l.lead_code, l.source_id, l.lead_source, l.company_name, l.contact_person_name,
                        l.contact_number, l.address, l.lead_status,
                        bp.business_profile_id, (COALESCE(bp.profile_data, '{}'::jsonb) || jsonb_build_object('29', COALESCE(bp.current_transport_problems, '[]'::jsonb))) AS profile_data, bp.recorded_by, bp.record_date,
                        bp.last_modified_by, bp.last_modified_date
                 FROM public.leads l
                 LEFT JOIN public.lead_business_profiles bp
                   ON bp.company_id = l.company_id AND bp.lead_id = l.lead_id
                 WHERE l.company_id = $1 AND COALESCE(l.is_archived,FALSE)=FALSE
                   AND l.lead_status = 'Open'
                 ORDER BY l.created_at DESC`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, leads: r.rows });
        }

        const businessProfileMatch = urlPath.match(/^\/api\/leads\/(\d+)\/business-profile$/);
        if (method === "GET" && businessProfileMatch) {
            const leadId = Number(businessProfileMatch[1]);
            const r = await pool.query(
                `SELECT l.lead_id, l.lead_code, l.source_id, l.lead_source, l.company_name, l.contact_person_name,
                        l.contact_number, l.address, l.lead_status,
                        bp.business_profile_id, (COALESCE(bp.profile_data, '{}'::jsonb) || jsonb_build_object('29', COALESCE(bp.current_transport_problems, '[]'::jsonb))) AS profile_data, bp.recorded_by, bp.record_date,
                        bp.last_modified_by, bp.last_modified_date
                 FROM public.leads l
                 LEFT JOIN public.lead_business_profiles bp
                   ON bp.company_id = l.company_id AND bp.lead_id = l.lead_id
                 WHERE l.company_id = $1 AND l.lead_id = $2
                   AND COALESCE(l.is_archived,FALSE)=FALSE AND l.lead_status='Open'`,
                [companyId, leadId]
            );
            if (!r.rows.length) return deny(res, 404, "OPEN LEAD NOT FOUND");
            const routeRows = r.rows[0].business_profile_id
                ? await pool.query(
                    `SELECT route_id, origin_location, destination_location, route_remarks, display_order
                     FROM public.lead_business_profile_routes
                     WHERE company_id=$1 AND business_profile_id=$2
                     ORDER BY display_order, route_id`,
                    [companyId, r.rows[0].business_profile_id]
                  )
                : { rows: [] };
            const auditHistory = r.rows[0].business_profile_id
                ? await pool.query(
                    `SELECT audit_id, previous_profile_data, updated_profile_data, previous_routes, updated_routes, modified_by, modified_at
                     FROM public.lead_business_profile_audit
                     WHERE company_id=$1 AND business_profile_id=$2 ORDER BY modified_at DESC LIMIT 50`,
                    [companyId, r.rows[0].business_profile_id]
                  )
                : { rows: [] };
            const leadAuditHistory = await pool.query(
                `SELECT field_name, old_value, new_value, modified_by, modified_at
                 FROM public.lead_audit_log WHERE company_id=$1 AND lead_id=$2
                 ORDER BY modified_at DESC LIMIT 50`,
                [companyId, leadId]
            );
            return sendJson(res, 200, { success: true, lead: r.rows[0], routes: routeRows.rows, auditHistory: auditHistory.rows, leadAuditHistory: leadAuditHistory.rows });
        }

        if (method === "POST" && businessProfileMatch) {
            const leadId = Number(businessProfileMatch[1]);
            const body = await readBody(req, 2 * 1024 * 1024);
            const companyName = cleanStr(body.company_name, 240);
            const leadSource = cleanStr(body.lead_source, 120);
            const contactPerson = cleanStr(body.contact_person_name, 180);
            const address = cleanText(body.address, 2000);
            const contactNumber = cleanStr(body.contact_number, 60);
            const rawRoutes = Array.isArray(body.route_records) ? body.route_records.slice(0, 100) : [];
            const routeRecords = rawRoutes.map((route, index) => ({
                origin_location: cleanStr(route?.origin_location, 300),
                destination_location: cleanStr(route?.destination_location, 300),
                route_remarks: cleanText(route?.route_remarks, 1500),
                display_order: index + 1
            })).filter(route => route.origin_location || route.destination_location || route.route_remarks);
            const rawProfileData = body.profile_data && typeof body.profile_data === "object" && !Array.isArray(body.profile_data) ? body.profile_data : {};
            const profileData = Object.fromEntries(Object.entries(rawProfileData).filter(([key]) => (/^(?:[1-9]|1[0-9]|2[0-8]|3[0-6])$/.test(key) && key !== "29") || key === "29_other"));
            const transportProblems = Array.isArray(rawProfileData["29"]) ? rawProfileData["29"].filter(v => typeof v === "string").slice(0, 40) : [];
            if (!companyName) return deny(res, 400, "COMPANY NAME IS REQUIRED");

            const normalizeExact = value => String(value || "").toLowerCase().replace(/[^a-z0-9\s]/g," ").replace(/\s+/g," ").trim();
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const current = await client.query(
                    `SELECT * FROM public.leads WHERE company_id=$1 AND lead_id=$2
                     AND COALESCE(is_archived,FALSE)=FALSE AND lead_status='Open' FOR UPDATE`,
                    [companyId, leadId]
                );
                if (!current.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "OPEN LEAD NOT FOUND");
                }
                const old = current.rows[0];
                const companyChanged = normalizeExact(old.company_name) !== normalizeExact(companyName);
                const addressChanged = normalizeExact(old.address) !== normalizeExact(address);
                if (companyChanged || addressChanged) {
                    const candidates = await client.query(
                        `SELECT lead_id, lead_code, company_name, address FROM public.leads
                         WHERE company_id=$1 AND lead_id<>$2 AND COALESCE(is_archived,FALSE)=FALSE`,
                        [companyId, leadId]
                    );
                    const duplicate = candidates.rows.find(row =>
                        (companyChanged && normalizeExact(companyName) && normalizeExact(companyName) === normalizeExact(row.company_name)) ||
                        (addressChanged && normalizeExact(address) && normalizeExact(address) === normalizeExact(row.address))
                    );
                    if (duplicate) {
                        await client.query("ROLLBACK");
                        return deny(res, 409, `EXACT DUPLICATE: Company Name or Address matches ${duplicate.lead_code} (${duplicate.company_name}).`);
                    }
                }
                const leadUpdate = await client.query(
                    `UPDATE public.leads SET lead_source=$1, source_id=CASE WHEN COALESCE(lead_source,'')<>$1 THEN NULL ELSE source_id END,
                        company_name=$2, contact_person_name=$3, contact_number=$4, address=$5, updated_by=$6, updated_at=NOW()
                     WHERE company_id=$7 AND lead_id=$8 RETURNING lead_id, lead_code, source_id, lead_source, company_name,
                        contact_person_name, contact_number, address, lead_status`,
                    [leadSource, companyName, contactPerson, contactNumber, address, actor, companyId, leadId]
                );
                if (body.lead_only === true) {
                    await recordLeadAuditDiff(client, {
                        companyId, leadId, oldRow: old,
                        newValues: { lead_source: leadSource, company_name: companyName,
                            contact_person_name: contactPerson, contact_number: contactNumber,
                            address: address, additional_info: old.additional_info },
                        changeSource: "Open Lead Information Correction", actor, actorId
                    });
                    await client.query("COMMIT");
                    return sendJson(res, 200, { success: true, lead: leadUpdate.rows[0], profile: null, routes: [] });
                }
                const previousProfile = await client.query(
                    `SELECT business_profile_id, profile_data, current_transport_problems FROM public.lead_business_profiles
                     WHERE company_id=$1 AND lead_id=$2 FOR UPDATE`,
                    [companyId, leadId]
                );
                const previousRoutes = previousProfile.rows.length
                    ? await client.query(
                        `SELECT origin_location, destination_location, route_remarks, display_order
                         FROM public.lead_business_profile_routes WHERE company_id=$1 AND business_profile_id=$2 ORDER BY display_order, route_id`,
                        [companyId, previousProfile.rows[0].business_profile_id]
                      )
                    : { rows: [] };
                const saved = await client.query(
                    `INSERT INTO public.lead_business_profiles
                        (company_id, lead_id, profile_data, current_transport_problems, recorded_by, recorded_by_user_id, record_date, last_modified_by, last_modified_by_user_id, last_modified_date)
                     VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,$6,NOW(),$5,$6,NOW())
                     ON CONFLICT (company_id, lead_id) DO UPDATE SET
                        profile_data=EXCLUDED.profile_data, current_transport_problems=EXCLUDED.current_transport_problems,
                        last_modified_by=EXCLUDED.last_modified_by, last_modified_by_user_id=EXCLUDED.last_modified_by_user_id, last_modified_date=NOW()
                     RETURNING business_profile_id, lead_id, recorded_by, record_date, last_modified_by, last_modified_date, profile_data, current_transport_problems`,
                    [companyId, leadId, JSON.stringify(profileData), JSON.stringify(transportProblems), actor, actorId]
                );
                await client.query("DELETE FROM public.lead_business_profile_routes WHERE company_id=$1 AND business_profile_id=$2", [companyId, saved.rows[0].business_profile_id]);
                for (const route of routeRecords) {
                    await client.query(
                        `INSERT INTO public.lead_business_profile_routes
                            (company_id, business_profile_id, lead_id, origin_location, destination_location, route_remarks, display_order)
                         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
                        [companyId, saved.rows[0].business_profile_id, leadId, route.origin_location, route.destination_location, route.route_remarks, route.display_order]
                    );
                }
                await client.query(
                    `INSERT INTO public.lead_business_profile_audit
                        (company_id, business_profile_id, lead_id, previous_profile_data, updated_profile_data,
                         previous_routes, updated_routes, modified_by, modified_by_user_id)
                     VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9)`,
                    [companyId, saved.rows[0].business_profile_id, leadId,
                     JSON.stringify({ ...(previousProfile.rows[0]?.profile_data || {}), "29": previousProfile.rows[0]?.current_transport_problems || [] }), JSON.stringify({ ...profileData, "29": transportProblems }),
                     JSON.stringify(previousRoutes.rows), JSON.stringify(routeRecords), actor, actorId]
                );
                await recordLeadAuditDiff(client, {
                    companyId, leadId, oldRow: old,
                    newValues: { lead_source: leadSource, company_name: companyName,
                        contact_person_name: contactPerson, contact_number: contactNumber, address: address, additional_info: old.additional_info },
                    changeSource: "Open Lead Business Profile", actor, actorId
                });
                await client.query("COMMIT");
                return sendJson(res, 200, { success: true, lead: leadUpdate.rows[0], profile: saved.rows[0], routes: routeRecords });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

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

        // GET import batches history
        if (method === "GET" && urlPath === "/api/leads/import-batches") {
            const r = await pool.query(
                `SELECT * FROM public.lead_import_batches WHERE company_id = $1 ORDER BY uploaded_at DESC LIMIT 50`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, batches: r.rows });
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
                 WHERE dr.company_id = $1 AND COALESCE(l.is_archived, FALSE) = FALSE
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

        // Genuine ExcelJS .xlsx export for Lead Call Verification.
        if (method === "GET" && urlPath === "/api/leads/call-verification/export.xlsx") {
            const ExcelJS = require("exceljs");
            const r = await pool.query(
                `SELECT l.lead_code, COALESCE(ls.source_name,l.lead_source,'') AS lead_source,
                        l.company_name, l.contact_person_name, l.contact_number, l.address,
                        l.call_outcome, l.business_classification, l.latest_remark, l.next_followup_date,
                        l.lead_status
                 FROM public.leads l LEFT JOIN public.lead_sources ls ON ls.company_id=l.company_id AND ls.source_id=l.source_id
                 WHERE l.company_id=$1 AND COALESCE(l.is_archived,FALSE)=FALSE
                 ORDER BY l.created_at DESC LIMIT 5000`, [companyId]
            );
            const workbook = new ExcelJS.Workbook();
            workbook.creator = "RAJA LOGISTICS ERP";
            workbook.subject = "Lead Call Verification";
            workbook.created = new Date();
            const sheet = workbook.addWorksheet("Call Verification", { views: [{ state: "frozen", ySplit: 1 }] });
            sheet.columns = [
                { header:"Lead ID", key:"lead_id", width:20 },
                { header:"Lead Source", key:"lead_source", width:24 },
                { header:"Company Name", key:"company_name", width:32 },
                { header:"Contact Person", key:"contact_person", width:24 },
                { header:"Contact Number", key:"contact_number", width:20 },
                { header:"Address", key:"address", width:42 },
                { header:"Call Status", key:"call_status", width:18 },
                { header:"Lead Status", key:"lead_status", width:15 },
                { header:"Conversation Outcome", key:"conversation_outcome", width:34 },
                { header:"Remarks", key:"remarks", width:38 },
                { header:"Next Follow-up Date", key:"next_followup_date", width:22 },
                { header:"Action", key:"action", width:14 }
            ];
            const callLabel = row => row.call_outcome === "Contact Successful" ? "Received" : row.call_outcome === "Invalid Number" ? "Invalid" : ["Switch Off","Call Cut"].includes(row.call_outcome) ? row.call_outcome : "";
            r.rows.forEach(row => {
                const values = [row.lead_code,row.lead_source,row.company_name,row.contact_person_name,row.contact_number,row.address,callLabel(row),row.lead_status || "Open",row.business_classification || "",row.latest_remark || "",row.next_followup_date ? new Date(String(row.next_followup_date).slice(0,10)+"T00:00:00Z") : null,"Save"];
                const added = sheet.addRow(values);
                added.eachCell((cell,col) => { cell.protection = { locked: col <= 6 }; });
                added.getCell(11).numFmt = "dd-mm-yyyy";
            });
            const header = sheet.getRow(1);
            header.height = 24;
            header.eachCell(cell => { cell.font={bold:true,color:{argb:"FFFFFFFF"}};cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF173A58"}};cell.alignment={vertical:"middle",wrapText:true};cell.protection={locked:true}; });
            sheet.autoFilter = { from:"A1", to:"L"+Math.max(1,r.rows.length+1) };
            const validations = [
                ["G","\"Switch Off,Invalid,Call Cut,Received\""],
                ["H","\"Open,Close\""],
                ["I","\"Transport Requirement Available,Requested Company Visit,Requested Callback,No Current Requirement,Not Interested,Wrong Contact Person,Existing Transporter\""],
                ["L","\"Save,Delete\""]
            ];
            for(const [col,formulae] of validations) for(let row=2;row<=Math.max(5000,r.rows.length+1);row++){const cell=sheet.getCell(col+row);cell.protection={locked:false};cell.dataValidation={type:"list",allowBlank:true,formulae:[formulae],showErrorMessage:true,errorTitle:"Invalid value",error:"Choose a value from the dropdown."};}
            for(let row=2;row<=Math.max(5000,r.rows.length+1);row++){const cell=sheet.getCell("K"+row);cell.protection={locked:false};cell.dataValidation={type:"date",operator:"between",formulae:["DATE(2020,1,1)","DATE(2099,12,31)"],allowBlank:true,showErrorMessage:true,errorTitle:"Invalid date",error:"Enter a valid date (dd-mm-yyyy)."};}
            await sheet.protect("147258",{selectLockedCells:true,selectUnlockedCells:true,autoFilter:true,sort:true});
            const buffer=await workbook.xlsx.writeBuffer();
            res.writeHead(200,{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":'attachment; filename="RAJA_ERP_Call_Verification.xlsx"',"Content-Length":buffer.length,"Cache-Control":"no-store"});
            res.end(Buffer.from(buffer));return true;
        }

        // Import call verification actions by Lead ID. Unknown IDs are rejected per row; no positional matching.
        if (method === "POST" && urlPath === "/api/leads/call-verification/import") {
            const body = await readBody(req, 8 * 1024 * 1024);
            const rows = Array.isArray(body.rows) ? body.rows.slice(0, 5000) : [];
            if (!rows.length) return deny(res, 400, "NO CALL VERIFICATION ROWS PROVIDED");
            const results = [];
            const validCalls = new Set(["Switch Off","Invalid","Call Cut","Received"]);
            const validOutcomes = new Set(BUSINESS_CLASSIFICATIONS);
            const roleText = String(user?.role || user?.user_role || user?.designation || user?.access_level || "").toLowerCase();
            const isSuperAdmin = user?.is_super_admin === true || user?.is_superadmin === true || /super[ _-]?admin/.test(roleText);
            for (let i=0;i<rows.length;i++) {
                const row=rows[i]||{}, leadCode=cleanStr(row.lead_id,60), action=cleanStr(row.action,20).toUpperCase() || "SAVE";
                if (!leadCode) { results.push({rowNo:i+2,status:"error",reason:"Lead ID is required."}); continue; }
                const leadRes=await pool.query("SELECT lead_id,lead_code FROM public.leads WHERE company_id=$1 AND lead_code=$2 AND COALESCE(is_archived,FALSE)=FALSE",[companyId,leadCode]);
                if (!leadRes.rows.length) { results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Lead ID not found or already inactive. No action applied."}); continue; }
                const leadId=leadRes.rows[0].lead_id;
                if (action==="DELETE") {
                    const delClient=await pool.connect();
                    try {
                        await delClient.query("BEGIN");
                        const current=await delClient.query("SELECT lead_id,lead_code FROM public.leads WHERE company_id=$1 AND lead_id=$2 AND COALESCE(is_archived,FALSE)=FALSE FOR UPDATE",[companyId,leadId]);
                        if(!current.rows.length){await delClient.query("ROLLBACK");results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Lead no longer active."});continue;}
                        if(isSuperAdmin){
                            await delClient.query("UPDATE public.leads SET merged_into_lead_id=NULL WHERE company_id=$1 AND merged_into_lead_id=$2",[companyId,leadId]);
                            await delClient.query("DELETE FROM public.lead_field_visit_routes WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                            await delClient.query("DELETE FROM public.customer_followups WHERE enquiry_id IN (SELECT enquiry_id FROM public.enquiries WHERE company_id=$1 AND lead_id=$2)",[companyId,leadId]);
                            await delClient.query("DELETE FROM public.enquiry_followups WHERE enquiry_id IN (SELECT enquiry_id FROM public.enquiries WHERE company_id=$1 AND lead_id=$2)",[companyId,leadId]);
                            await delClient.query("DELETE FROM public.enquiries WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                            await delClient.query("DELETE FROM public.lead_field_visits WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                            await delClient.query("DELETE FROM public.lead_duplicate_reviews WHERE company_id=$1 AND (lead_id=$2 OR matched_lead_id=$2)",[companyId,leadId]);
                            await delClient.query("DELETE FROM public.lead_audit_log WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                            await delClient.query("DELETE FROM public.leads WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                            await delClient.query("COMMIT");
                            results.push({rowNo:i+2,lead_id:leadCode,status:"deleted",reason:"Permanently deleted by Superadmin."});
                        }else{
                            await delClient.query("UPDATE public.leads SET is_archived=TRUE,archived_at=NOW(),archived_by=$1,archived_reason='Deactivated by Call Verification Excel action',updated_by=$1,updated_at=NOW() WHERE company_id=$2 AND lead_id=$3",[actor,companyId,leadId]);
                            await delClient.query("UPDATE public.lead_duplicate_reviews SET review_status='Archived',checker_remark='Lead deactivated by Call Verification Excel action',reviewed_by=$1,reviewed_by_user_id=$2,reviewed_at=NOW() WHERE company_id=$3 AND lead_id=$4 AND review_status='Pending'",[actor,actorId,companyId,leadId]);
                            await delClient.query("COMMIT");
                            results.push({rowNo:i+2,lead_id:leadCode,status:"deactivated",reason:"Lead deactivated; history preserved."});
                        }
                    } catch(err){try{await delClient.query("ROLLBACK");}catch{} results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:cleanStr(err.message,180)});}
                    finally{delClient.release();}
                    continue;
                }
                if (action!=="SAVE") { results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Action must be SAVE or DELETE."}); continue; }
                const callStatus=cleanStr(row.call_status,40), outcome=cleanStr(row.conversation_outcome,100), requestedLeadStatus=cleanStr(row.lead_status,10);
                const remarks=cleanText(row.remarks,4000), nextDate=String(row.next_followup_date||"").trim();
                if(!["Open","Close"].includes(requestedLeadStatus)){results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Invalid Lead Status."});continue;}
                if(!validCalls.has(callStatus)){results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Invalid Call Status."});continue;}
                if(callStatus==="Received"&&!validOutcomes.has(outcome)){results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Received requires a valid Conversation Outcome."});continue;}
                if(callStatus!=="Received"&&outcome){results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Conversation Outcome is only allowed for Received."});continue;}
                if((callStatus==="Switch Off"||callStatus==="Call Cut"||outcome==="Requested Callback")&&!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)){results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Valid Next Follow-up Date is required."});continue;}
                if(nextDate&&!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)){results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Next Follow-up Date must be YYYY-MM-DD."});continue;}
                const parsedDate = nextDate ? new Date(nextDate + "T00:00:00Z") : null;
                const validCalendarDate = !nextDate || (parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0,10) === nextDate);
                if (!validCalendarDate) { results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:"Next Follow-up Date is not a valid calendar date."}); continue; }
                const callOutcome=callStatus==="Received"?"Contact Successful":callStatus==="Invalid"?"Invalid Number":callStatus;
                const leadStatus=requestedLeadStatus;
                const workBucket=callStatus==="Received"?(outcome||"Received"):callStatus==="Invalid"?"Invalid":callStatus;
                const tx=await pool.connect();
                try{
                    await tx.query("BEGIN");
                    await tx.query(`INSERT INTO public.lead_followups(company_id,lead_id,followup_date,next_followup_date,outcome,remarks,assigned_priority,recorded_by,recorded_by_user_id,call_outcome,business_classification,work_bucket)
                        VALUES($1,$2,CURRENT_DATE,$3,$4,$5,$6,$7,$8,$4,$9,$6)`,[companyId,leadId,nextDate||null,callOutcome,remarks,workBucket,actor,actorId,outcome||null]);
                    await tx.query(`UPDATE public.leads SET call_outcome=$1,business_classification=$2,work_bucket=$3,lead_status=$4,next_followup_date=$5,latest_outcome=$1,latest_remark=$6,last_followup_at=NOW(),followup_count=followup_count+1,updated_by=$7,updated_at=NOW() WHERE company_id=$8 AND lead_id=$9`,[callOutcome,outcome||null,workBucket,leadStatus,nextDate||null,remarks,actor,companyId,leadId]);
                    await tx.query("COMMIT");results.push({rowNo:i+2,lead_id:leadCode,status:"saved"});
                }catch(err){try{await tx.query("ROLLBACK");}catch{}results.push({rowNo:i+2,lead_id:leadCode,status:"error",reason:cleanStr(err.message,180)});}
                finally{tx.release();}
            }
            return sendJson(res,200,{success:true,results,summary:{saved:results.filter(x=>x.status==="saved").length,deleted:results.filter(x=>x.status==="deleted").length,errors:results.filter(x=>x.status==="error").length}});
        }

        // GET call-verification buckets; Field Visit remains a separate activity.
        if (method === "GET" && urlPath === "/api/leads/call-queue") {
            const r = await pool.query(
                `SELECT l.lead_id, l.lead_code, l.company_name, l.contact_person_name, l.contact_number, l.address,
                        COALESCE(ls.source_name,l.lead_source,'') AS source_name, l.lead_source, l.call_outcome, l.business_classification, l.work_bucket, l.lead_status, l.next_followup_date,
                        l.latest_remark, l.last_followup_at, l.created_at
                 FROM public.leads l LEFT JOIN public.lead_sources ls ON ls.company_id=l.company_id AND ls.source_id=l.source_id WHERE l.company_id=$1 AND COALESCE(l.is_archived,FALSE)=FALSE
                 ORDER BY CASE WHEN work_bucket IS NULL THEN 0 ELSE 1 END, next_followup_date NULLS FIRST, created_at DESC
                 LIMIT 1000`, [companyId]
            );
            return sendJson(res, 200, { success: true, leads: r.rows });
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

        // DELETE lead (SAFE ARCHIVE if referenced by follow-ups, visits, duplicate reviews, or audit log; permanent delete only if unreferenced)
        const delMatch = urlPath.match(/^\/api\/leads\/(\d+)(?:\/delete)?$/);
        if ((method === "DELETE" && oneMatch) || (method === "POST" && urlPath.match(/^\/api\/leads\/(\d+)\/delete$/))) {
            const leadId = Number((delMatch || oneMatch)[1]);
            if (!Number.isSafeInteger(leadId) || leadId < 1) return deny(res, 400, "INVALID LEAD ID");

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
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
                const roleText = String(user?.role || user?.user_role || user?.designation || user?.access_level || "").toLowerCase();
                const isSuperAdmin = user?.is_super_admin === true || user?.is_superadmin === true || /super[ _-]?admin/.test(roleText);
                if (isSuperAdmin) {
                    await client.query("UPDATE public.leads SET merged_into_lead_id=NULL WHERE company_id=$1 AND merged_into_lead_id=$2",[companyId,leadId]);
                    await client.query("DELETE FROM public.lead_field_visit_routes WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                    await client.query("DELETE FROM public.customer_followups WHERE enquiry_id IN (SELECT enquiry_id FROM public.enquiries WHERE company_id=$1 AND lead_id=$2)",[companyId,leadId]);
                    await client.query("DELETE FROM public.enquiry_followups WHERE enquiry_id IN (SELECT enquiry_id FROM public.enquiries WHERE company_id=$1 AND lead_id=$2)",[companyId,leadId]);
                    await client.query("DELETE FROM public.enquiries WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                    await client.query("DELETE FROM public.lead_field_visits WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                    await client.query("DELETE FROM public.lead_duplicate_reviews WHERE company_id=$1 AND (lead_id=$2 OR matched_lead_id=$2)",[companyId,leadId]);
                    await client.query("DELETE FROM public.lead_audit_log WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                    await client.query("DELETE FROM public.leads WHERE company_id=$1 AND lead_id=$2",[companyId,leadId]);
                    await client.query("COMMIT");
                    return sendJson(res,200,{success:true,mode:"deleted",deleted_lead_id:leadId,deleted_lead_code:existing.rows[0].lead_code,message:"Lead permanently deleted by Superadmin."});
                }
                if (!isSuperAdmin) {
                    const upd = await client.query(
                        `UPDATE public.leads
                         SET is_archived=TRUE, archived_at=NOW(), archived_by=$1,
                             archived_reason='Deactivated via Delete action (history preserved)',
                             updated_by=$1, updated_at=NOW()
                         WHERE company_id=$2 AND lead_id=$3 RETURNING *`,
                        [actor,companyId,leadId]
                    );
                    await client.query(
                        `INSERT INTO public.lead_audit_log (company_id,lead_id,field_name,old_value,new_value,change_source,modified_by,modified_by_user_id)
                         VALUES ($1,$2,'Record Status',$3,'Deactivated','Deactivate',$4,$5)`,
                        [companyId,leadId,existing.rows[0].verification_status || "Active",actor,actorId]
                    );
                    await client.query(
                        `UPDATE public.lead_duplicate_reviews SET review_status='Archived',
                         checker_remark='Lead deactivated by user action',reviewed_by=$1,
                         reviewed_by_user_id=$2,reviewed_at=NOW()
                         WHERE company_id=$3 AND lead_id=$4 AND review_status='Pending'`,
                        [actor,actorId,companyId,leadId]
                    );
                    await client.query("COMMIT");
                    return sendJson(res,200,{success:true,mode:"deactivated",lead:upd.rows[0],deleted_lead_id:leadId,deleted_lead_code:existing.rows[0].lead_code,message:"Lead deactivated; linked history preserved."});
                }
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
                    await client.query(
                        `UPDATE public.lead_duplicate_reviews
                         SET review_status = 'Archived', checker_remark = 'Lead archived by user action',
                             reviewed_by = $1, reviewed_by_user_id = $2, reviewed_at = NOW()
                         WHERE company_id = $3 AND lead_id = $4 AND review_status = 'Pending'`,
                        [actor, actorId, companyId, leadId]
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

            if (!companyName) {
                return deny(res, 400, "COMPANY NAME IS REQUIRED");
            }
            if (rawSourceId !== null && (!Number.isSafeInteger(rawSourceId) || rawSourceId < 1)) {
                return deny(res, 400, "INVALID LEAD SOURCE SELECTION");
            }

            const client = await pool.connect();
            try {
                await client.query("BEGIN");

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
                    const duplicateCandidates = await client.query(
                        `SELECT lead_id, lead_code, company_name, contact_number, address, verification_status
                         FROM public.leads
                         WHERE company_id = $1 AND lead_id <> $2 AND COALESCE(is_archived, FALSE) = FALSE`,
                        [companyId, existingLead.lead_id]
                    );
                    const editDuplicate = detectDuplicateMatch(
                        { company_name: companyName, contact_number: contactNumber, address },
                        duplicateCandidates.rows
                    );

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
                    if (editDuplicate) {
                        const pendingReview = await client.query(
                            `UPDATE public.lead_duplicate_reviews
                             SET matched_lead_id = $1, match_type = $2, match_reason = $3,
                                 review_status = 'Pending', checker_remark = NULL,
                                 reviewed_by = NULL, reviewed_by_user_id = NULL, reviewed_at = NULL
                             WHERE review_id = (
                                 SELECT review_id FROM public.lead_duplicate_reviews
                                 WHERE company_id = $4 AND lead_id = $5 AND review_status = 'Pending'
                                 ORDER BY created_at DESC LIMIT 1
                             )
                             RETURNING review_id`,
                            [editDuplicate.matched_lead_id, editDuplicate.match_type, editDuplicate.match_reason, companyId, existingLead.lead_id]
                        );
                        if (!pendingReview.rows.length) {
                            await client.query(
                                `INSERT INTO public.lead_duplicate_reviews
                                 (company_id, lead_id, matched_lead_id, match_type, match_reason, review_status)
                                 VALUES ($1, $2, $3, $4, $5, 'Pending')`,
                                [companyId, existingLead.lead_id, editDuplicate.matched_lead_id, editDuplicate.match_type, editDuplicate.match_reason]
                            );
                        }
                        await client.query(
                            `UPDATE public.leads SET verification_status = 'Duplicate Hold'
                             WHERE company_id = $1 AND lead_id = $2`,
                            [companyId, existingLead.lead_id]
                        );
                    } else {
                        await client.query(
                            `UPDATE public.lead_duplicate_reviews
                             SET review_status = 'Approved Unique', checker_remark = 'Edited; exact duplicate check passed',
                                 reviewed_by = $1, reviewed_by_user_id = $2, reviewed_at = NOW()
                             WHERE company_id = $3 AND lead_id = $4 AND review_status = 'Pending'`,
                            [actor, actorId, companyId, existingLead.lead_id]
                        );
                        await client.query(
                            `UPDATE public.leads SET verification_status = 'Unverified'
                             WHERE company_id = $1 AND lead_id = $2 AND verification_status = 'Duplicate Hold'`,
                            [companyId, existingLead.lead_id]
                        );
                    }
                    const finalLead = await client.query(
                        `SELECT * FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                        [companyId, existingLead.lead_id]
                    );
                    await client.query("COMMIT");
                    return sendJson(res, 200, {
                        success: true,
                        lead: { ...finalLead.rows[0], source_code: resolvedSourceCode, source_name: resolvedSourceName },
                        auditChanges,
                        duplicateMatch: editDuplicate
                    });
                }

                const existingRes = await client.query(
                    `SELECT lead_id, lead_code, company_name, contact_number, address, verification_status
                     FROM public.leads WHERE company_id = $1 AND COALESCE(is_archived, FALSE) = FALSE`,
                    [companyId]
                );
                const dup = detectDuplicateMatch(
                    { company_name: companyName, contact_number: contactNumber, address },
                    existingRes.rows
                );
                const leadCode = await generateNextLeadCode(client, companyId);
                const initStatus = dup ? "Duplicate Hold" : "Unverified";

                const ins = await client.query(
                    `INSERT INTO public.leads (
                        company_id, branch_id, lead_code, source_id, lead_source, company_name,
                        contact_person_name, contact_number, address, additional_info,
                        additional_info_verified, entry_method, verification_status,
                        created_by, created_by_user_id, updated_by
                     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE,'manual',$11,$12,$13,$12)
                     RETURNING *`,
                    [companyId, activeBranchId, leadCode, resolvedSourceId, resolvedSourceName, companyName, contactName, contactNumber, address, additionalInfo, initStatus, actor, actorId]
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
                    `SELECT lead_id, lead_code, company_name, contact_number, address, verification_status
                     FROM public.leads WHERE company_id = $1 AND COALESCE(is_archived, FALSE) = FALSE`,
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
                const v = validateImportRow(raw, activeSourceMap);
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
                const dup = detectDuplicateMatch({ company_name: v.company_name, contact_number: v.contact_number, address: v.address }, working);
                working.push({
                    lead_id: null,
                    lead_code: `ROW-${idx + 1}`,
                    company_name: v.company_name,
                    contact_number: v.contact_number,
                    address: v.address,
                    verification_status: "Unverified"
                });
                return {
                    rowNo: idx + 1,
                    status: dup ? "duplicate_hold" : "ready",
                    errors: [],
                    warnings: v.warnings,
                    duplicateReason: dup ? dup.match_reason : "",
                    matchType: dup ? dup.match_type : "",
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

        // POST bulk import commit (validates rows strictly, reports rowErrors, maps Lead Source Master, holds duplicates)
        if (method === "POST" && urlPath === "/api/leads/import") {
            const body = await readBody(req, 8 * 1024 * 1024);
            const rows = Array.isArray(body.rows) ? body.rows.slice(0, 1000) : [];
            if (!rows.length) return deny(res, 400, "NO LEAD ROWS PROVIDED FOR IMPORT");
            const fileName = cleanStr(body.file_name || "Excel Paste", 240);
            const entryMethod = body.entry_method === "excel_paste" ? "excel_paste" : "excel_upload";

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const batchIns = await client.query(
                    `INSERT INTO public.lead_import_batches (company_id, file_name, entry_method, total_rows, uploaded_by, uploaded_by_user_id)
                     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
                    [companyId, fileName, entryMethod, rows.length, actor, actorId]
                );
                const batch = batchIns.rows[0];

                const srcRes = await client.query(
                    `SELECT source_id, source_code, source_name, status FROM public.lead_sources WHERE company_id = $1`,
                    [companyId]
                );
                const activeSourceMap = new Map();
                for (const s of srcRes.rows) {
                    if (s.status === "Active") {
                        activeSourceMap.set(String(s.source_name || "").toLowerCase().trim(), s);
                        activeSourceMap.set(String(s.source_code || "").toLowerCase().trim(), s);
                    }
                }

                const existingRes = await client.query(
                    `SELECT lead_id, lead_code, company_name, contact_number, address, verification_status, is_archived
                     FROM public.leads WHERE company_id = $1`,
                    [companyId]
                );
                const working = existingRes.rows.filter(x => !x.is_archived);
                const year = new Date().getFullYear();
                const prefix = `LD-${year}-`;
                let maxSeq = 0;
                for (const row of existingRes.rows) {
                    if (String(row.lead_code || "").startsWith(prefix)) {
                        const n = parseInt(String(row.lead_code).slice(prefix.length), 10);
                        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
                    }
                }

                let insertedCount = 0;
                let duplicateHoldCount = 0;
                let errorCount = 0;
                const rowErrors = [];

                for (let idx = 0; idx < rows.length; idx++) {
                    const raw = rows[idx];
                    const v = validateImportRow(raw, activeSourceMap);
                    if (v.isEmpty) {
                        errorCount++;
                        rowErrors.push({ rowNo: idx + 1, reason: "Empty row skipped." });
                        continue;
                    }
                    if (v.errors.length) {
                        errorCount++;
                        rowErrors.push({ rowNo: idx + 1, reason: v.errors.join(" ") });
                        continue;
                    }

                    const resolvedSourceId = v.matchedSource ? v.matchedSource.source_id : null;
                    const resolvedSourceName = v.matchedSource ? v.matchedSource.source_name : "";

                    const dup = raw.approve_unique === true ? null : detectDuplicateMatch({ company_name: v.company_name, contact_number: v.contact_number, address: v.address }, working);
                    maxSeq += 1;
                    const leadCode = `${prefix}${String(maxSeq).padStart(4, "0")}`;
                    const initStatus = dup ? "Duplicate Hold" : "Unverified";

                    const ins = await client.query(
                        `INSERT INTO public.leads (
                            company_id, branch_id, lead_code, source_id, lead_source, company_name,
                            contact_person_name, contact_number, address, additional_info,
                            additional_info_verified, entry_method, verification_status,
                            import_batch_id, created_by, created_by_user_id, updated_by
                         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE,$11,$12,$13,$14,$15,$14)
                         RETURNING lead_id, lead_code, company_name, contact_number, address, verification_status`,
                        [companyId, activeBranchId, leadCode, resolvedSourceId, resolvedSourceName, v.company_name, v.contact_person_name, v.contact_number, v.address, v.additional_info, entryMethod, initStatus, batch.batch_id, actor, actorId]
                    );
                    const created = ins.rows[0];
                    working.push(created);
                    insertedCount++;

                    if (dup) {
                        duplicateHoldCount++;
                        await client.query(
                            `INSERT INTO public.lead_duplicate_reviews (company_id, lead_id, matched_lead_id, match_type, match_reason, review_status)
                             VALUES ($1, $2, $3, $4, $5, 'Pending')`,
                            [companyId, created.lead_id, dup.matched_lead_id, dup.match_type, dup.match_reason]
                        );
                    }
                }

                await client.query(
                    `UPDATE public.lead_import_batches
                     SET inserted_count = $1, duplicate_hold_count = $2, error_count = $3
                     WHERE batch_id = $4`,
                    [insertedCount, duplicateHoldCount, errorCount, batch.batch_id]
                );
                await client.query("COMMIT");
                return sendJson(res, 201, {
                    success: true,
                    batch: { ...batch, inserted_count: insertedCount, duplicate_hold_count: duplicateHoldCount, error_count: errorCount },
                    rowErrors
                });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // POST immutable Level A / Level B call-verification event.
        const fuMatch = urlPath.match(/^\/api\/leads\/(\d+)\/followups$/);
        if (method === "POST" && fuMatch) {
            const leadId = Number(fuMatch[1]);
            const body = await readBody(req, 1024 * 1024);
            const callOutcome = cleanStr(body.call_outcome || body.outcome, 80);
            const classification = cleanStr(body.business_classification, 100);
            const remarks = cleanText(body.remarks, 4000);
            const followupDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.followup_date || "")) ? String(body.followup_date) : new Date().toISOString().slice(0, 10);
            const nextFollowupDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.next_followup_date || "")) ? String(body.next_followup_date) : null;
            if (!CALL_OUTCOMES.includes(callOutcome)) return deny(res, 400, "SELECT A VALID CALL OUTCOME");
            if (callOutcome === "Contact Successful" && !BUSINESS_CLASSIFICATIONS.includes(classification)) return deny(res, 400, "SELECT A BUSINESS CLASSIFICATION");
            if (callOutcome !== "Contact Successful" && classification) return deny(res, 400, "BUSINESS CLASSIFICATION IS ONLY ALLOWED AFTER CONTACT SUCCESSFUL");
            const needsNextDate = ["Switch Off", "Call Cut"].includes(callOutcome) || classification === "Requested Callback";
            if (needsNextDate && !nextFollowupDate) return deny(res, 400, "NEXT FOLLOW-UP DATE IS REQUIRED FOR THIS OUTCOME");
            const leadStatus = callOutcome === "Invalid Number" || classification === "Not Interested" ? "Close" : "Open";
            let workBucket = callOutcome === "Contact Successful" ? (classification || "Received") : callOutcome === "Invalid Number" ? "Invalid" : callOutcome;
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const cur = await client.query(`SELECT * FROM public.leads WHERE company_id = $1 AND lead_id = $2 AND COALESCE(is_archived,FALSE)=FALSE`, [companyId, leadId]);
                if (!cur.rows.length) { await client.query("ROLLBACK"); return deny(res, 404, "LEAD NOT FOUND"); }
                const ins = await client.query(
                    `INSERT INTO public.lead_followups (
                        company_id, lead_id, followup_date, next_followup_date, outcome, remarks,
                        assigned_priority, recorded_by, recorded_by_user_id, call_outcome, business_classification, work_bucket
                     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$5,$10,$7) RETURNING *`,
                    [companyId, leadId, followupDate, nextFollowupDate, callOutcome, remarks, workBucket, actor, actorId, classification || null]
                );
                const upd = await client.query(
                    `UPDATE public.leads SET call_outcome=$1, business_classification=$2, work_bucket=$3, lead_status=$4,
                        next_followup_date=$5, latest_outcome=$1, latest_remark=$6, last_followup_at=NOW(),
                        followup_count=followup_count+1, updated_by=$7, updated_at=NOW()
                     WHERE company_id=$8 AND lead_id=$9 RETURNING *`,
                    [callOutcome, classification || null, workBucket, leadStatus, nextFollowupDate, remarks, actor, companyId, leadId]
                );
                await client.query("COMMIT");
                return sendJson(res, 201, { success: true, followup: ins.rows[0], lead: upd.rows[0] });
            } catch (err) { try { await client.query("ROLLBACK"); } catch {} throw err; }
            finally { client.release(); }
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
                const revRes = await client.query(
                    `SELECT * FROM public.lead_duplicate_reviews WHERE company_id = $1 AND review_id = $2`,
                    [companyId, reviewId]
                );
                if (!revRes.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "DUPLICATE REVIEW RECORD NOT FOUND");
                }
                const rev = revRes.rows[0];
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
        console.error("[LEAD API ERROR]", method, urlPath, err?.code || "", err?.message || err);
        if (err?.statusCode) {
            return deny(res, err.statusCode, err.message);
        }
        if (isDbConnectionError(err)) {
            return deny(res, 503, "DATABASE CONNECTION UNAVAILABLE. PLEASE VERIFY POSTGRESQL/SUPABASE SETTINGS.");
        }
        return deny(res, 500, `LEAD API ERROR: ${cleanStr(err?.message || "DATABASE REQUEST FAILED", 180)}`);
    }
}

module.exports = { ensureSchema, handleRequest, FOLLOWUP_OUTCOMES, TEMPLATE_HEADERS };
