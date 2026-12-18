"use strict";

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
    "Lead Source",
    "Company Name",
    "Contact Person Name",
    "Contact Person Contact Number",
    "Address",
    "Additional Information (Unverified)"
];

const NOISE_WORDS = new Set([
    "pvt", "ltd", "limited", "private", "llp", "inc", "co", "company", "corp", "corporation",
    "ms", "m", "s", "india", "indian", "enterprises", "enterprise", "industries", "industry",
    "traders", "trading", "logistics", "transport", "transports", "services", "service",
    "solutions", "group", "and", "the", "of", "for", "shri", "shree", "sri", "new", "global",
    "international", "associates", "agencies", "agency", "works", "brothers", "bros", "sons"
]);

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
    if (!digits) return "";
    return digits.length > 10 ? digits.slice(-10) : digits;
}

function normName(val) {
    return String(val || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function extractSignificantWords(name) {
    return normName(name)
        .split(" ")
        .filter(w => w.length >= 3 && !NOISE_WORDS.has(w));
}

function detectDuplicateMatch(candidate, existingLeads) {
    const cNameNorm = normName(candidate.company_name);
    const cPhone = normPhone(candidate.contact_number);
    const cWords = extractSignificantWords(candidate.company_name);

    for (const ex of existingLeads) {
        if (ex.verification_status === "Duplicate Rejected" || ex.verification_status === "Merged") continue;
        const ePhone = normPhone(ex.contact_number);
        if (cPhone && cPhone.length >= 7 && ePhone && cPhone === ePhone) {
            return {
                matched_lead_id: ex.lead_id,
                matched_lead_code: ex.lead_code,
                matched_company_name: ex.company_name,
                match_type: "exact_phone",
                match_reason: `Contact number matches ${ex.lead_code} (${ex.company_name || "No Company Name"})`
            };
        }
        const eNameNorm = normName(ex.company_name);
        if (cNameNorm && eNameNorm && cNameNorm === eNameNorm) {
            return {
                matched_lead_id: ex.lead_id,
                matched_lead_code: ex.lead_code,
                matched_company_name: ex.company_name,
                match_type: "exact_name",
                match_reason: `Company name matches ${ex.lead_code} (${ex.company_name})`
            };
        }
    }

    if (cWords.length > 0) {
        for (const ex of existingLeads) {
            if (ex.verification_status === "Duplicate Rejected" || ex.verification_status === "Merged") continue;
            const eWords = extractSignificantWords(ex.company_name);
            if (!eWords.length) continue;
            const eSet = new Set(eWords);
            const shared = cWords.filter(w => eSet.has(w));
            if (shared.length > 0) {
                return {
                    matched_lead_id: ex.lead_id,
                    matched_lead_code: ex.lead_code,
                    matched_company_name: ex.company_name,
                    match_type: "word_match",
                    match_reason: `Matched word "${shared[0].toUpperCase()}" with ${ex.lead_code} (${ex.company_name})`
                };
            }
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
    const sampleRow = [
        "",
        "Sample Steel Industries Pvt Ltd",
        "Rajesh Sharma",
        "9876543210",
        "Plot 14, Industrial Area, Raipur, Chhattisgarh",
        "Submitted online inquiry (unverified)"
    ];
    const headerCells = TEMPLATE_HEADERS.map(h => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join("");
    const sampleCells = sampleRow.map(v => `<Cell ss:StyleID="smp"><Data ss:Type="String">${xmlEscape(v)}</Data></Cell>`).join("");
    const noteLines = [
        "1. Do NOT rename, remove, or reorder the 6 header columns on the 'Leads_Template' sheet.",
        "2. Enter a Source Name or Source Code from Lead Source Master in Column 1 (leave blank if not known).",
        "3. All fields are optional during import — leave blank if unavailable (do not enter fake values).",
        "4. Lead ID, entry date, and verification status are generated automatically by the ERP on upload.",
        "5. Column 6 'Additional Information (Unverified)' is preserved separately and NEVER triggers priority or decisions automatically.",
        "6. Potential duplicates (matching phone or company name word) are NOT deleted; they are placed in the Duplicate Review tab for verification.",
        "7. Delete the sample row before uploading, or keep only your real lead rows."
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
    const sample = [
        "",
        "Sample Steel Industries Pvt Ltd",
        "Rajesh Sharma",
        "9876543210",
        "Plot 14, Industrial Area, Raipur, Chhattisgarh",
        "Submitted online inquiry (unverified)"
    ];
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
            `CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_company_code ON public.leads (company_id, lead_code)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_status ON public.leads (company_id, verification_status, created_at DESC)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_batch ON public.leads (company_id, import_batch_id)`,
            `CREATE INDEX IF NOT EXISTS ix_leads_company_source ON public.leads (company_id, source_id)`,
            `CREATE TABLE IF NOT EXISTS public.lead_followups (
                followup_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                lead_id BIGINT NOT NULL REFERENCES public.leads(lead_id) ON DELETE CASCADE,
                followup_date DATE NOT NULL DEFAULT CURRENT_DATE,
                outcome VARCHAR(140) DEFAULT '',
                remarks TEXT DEFAULT '',
                assigned_priority VARCHAR(80),
                recorded_by VARCHAR(120),
                recorded_by_user_id BIGINT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE INDEX IF NOT EXISTS ix_lead_followups_lead ON public.lead_followups (company_id, lead_id, created_at DESC)`,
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
            `CREATE INDEX IF NOT EXISTS ix_lead_dup_reviews_company_status ON public.lead_duplicate_reviews (company_id, review_status, created_at DESC)`,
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
                 WHERE dr.company_id = $1
                 ORDER BY (CASE WHEN dr.review_status = 'Pending' THEN 0 ELSE 1 END), dr.created_at DESC`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, reviews: r.rows });
        }

        // GET list of leads
        if (method === "GET" && urlPath === "/api/leads") {
            const q = cleanStr(parsedUrl.searchParams.get("q") || "", 120).toLowerCase();
            const statusFilter = cleanStr(parsedUrl.searchParams.get("status") || "", 40);
            const priorityFilter = cleanStr(parsedUrl.searchParams.get("priority") || "", 80);

            const params = [companyId];
            const where = ["l.company_id = $1"];
            if (statusFilter) {
                params.push(statusFilter);
                where.push(`l.verification_status = $${params.length}`);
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
                        ls.status AS source_status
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
                    COUNT(*)::int AS total_count,
                    COUNT(*) FILTER (WHERE verification_status = 'Unverified')::int AS unverified_count,
                    COUNT(*) FILTER (WHERE verification_status = 'Verified')::int AS verified_count,
                    COUNT(*) FILTER (WHERE verification_status = 'Duplicate Hold')::int AS duplicate_hold_count,
                    COUNT(*) FILTER (WHERE verification_status IN ('Merged', 'Duplicate Rejected'))::int AS closed_duplicate_count
                 FROM public.leads WHERE company_id = $1`,
                [companyId]
            );
            return sendJson(res, 200, { success: true, leads: rows, summary: countRes.rows[0] || {} });
        }

        // GET single lead with follow-up history & duplicate reviews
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
            return sendJson(res, 200, { success: true, lead: r.rows[0], followups: fu.rows, duplicateReviews: dr.rows });
        }

        // DELETE lead (safely cleans up related follow-ups, duplicate reviews, and merge references inside transaction)
        const delMatch = urlPath.match(/^\/api\/leads\/(\d+)(?:\/delete)?$/);
        if ((method === "DELETE" && oneMatch) || (method === "POST" && urlPath.match(/^\/api\/leads\/(\d+)\/delete$/))) {
            const leadId = Number((delMatch || oneMatch)[1]);
            if (!Number.isSafeInteger(leadId) || leadId < 1) return deny(res, 400, "INVALID LEAD ID");

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const existing = await client.query(
                    `SELECT lead_id, lead_code FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                    [companyId, leadId]
                );
                if (!existing.rows.length) {
                    await client.query("ROLLBACK");
                    return deny(res, 404, "LEAD NOT FOUND");
                }
                await client.query(
                    `UPDATE public.leads SET merged_into_lead_id = NULL WHERE company_id = $1 AND merged_into_lead_id = $2`,
                    [companyId, leadId]
                );
                await client.query(
                    `UPDATE public.lead_duplicate_reviews SET matched_lead_id = NULL WHERE company_id = $1 AND matched_lead_id = $2`,
                    [companyId, leadId]
                );
                await client.query(
                    `DELETE FROM public.lead_duplicate_reviews WHERE company_id = $1 AND lead_id = $2`,
                    [companyId, leadId]
                );
                await client.query(
                    `DELETE FROM public.lead_followups WHERE company_id = $1 AND lead_id = $2`,
                    [companyId, leadId]
                );
                await client.query(
                    `DELETE FROM public.leads WHERE company_id = $1 AND lead_id = $2`,
                    [companyId, leadId]
                );
                await client.query("COMMIT");
                return sendJson(res, 200, { success: true, deleted_lead_id: leadId, deleted_lead_code: existing.rows[0].lead_code });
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
                        duplicateMatch: null
                    });
                }

                const existingRes = await client.query(
                    `SELECT lead_id, lead_code, company_name, contact_number, verification_status
                     FROM public.leads WHERE company_id = $1`,
                    [companyId]
                );
                const dup = detectDuplicateMatch(
                    { company_name: companyName, contact_number: contactNumber },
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

        // POST preview duplicates before bulk Excel import (read-only check)
        if (method === "POST" && urlPath === "/api/leads/import/check") {
            const body = await readBody(req, 8 * 1024 * 1024);
            const rows = Array.isArray(body.rows) ? body.rows : [];
            const existingRes = await pool.query(
                `SELECT lead_id, lead_code, company_name, contact_number, verification_status
                 FROM public.leads WHERE company_id = $1`,
                [companyId]
            );
            const working = [...existingRes.rows];
            const preview = rows.slice(0, 1000).map((raw, idx) => {
                const lead_source = cleanStr(raw.lead_source, 120);
                const company_name = cleanStr(raw.company_name, 240);
                const contact_person_name = cleanStr(raw.contact_person_name, 180);
                const contact_number = cleanStr(raw.contact_number, 60);
                const address = cleanText(raw.address, 2000);
                const additional_info = cleanText(raw.additional_info, 4000);
                if (!company_name && !contact_person_name && !contact_number) {
                    return { rowNo: idx + 1, status: "empty", reason: "No company name, contact name, or contact number" };
                }
                const dup = detectDuplicateMatch({ company_name, contact_number }, working);
                working.push({
                    lead_id: null,
                    lead_code: `ROW-${idx + 1}`,
                    company_name,
                    contact_number,
                    verification_status: "Unverified"
                });
                return {
                    rowNo: idx + 1,
                    status: dup ? "duplicate_hold" : "ready",
                    duplicateReason: dup ? dup.match_reason : "",
                    matchType: dup ? dup.match_type : "",
                    lead_source, company_name, contact_person_name, contact_number, address, additional_info
                };
            });
            return sendJson(res, 200, { success: true, preview });
        }

        // POST bulk import commit (maps Lead Source text to Lead Source Master when matched, auto unique Lead IDs, never deletes duplicates)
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
                const srcByKey = new Map();
                for (const s of srcRes.rows) {
                    if (s.status === "Active") {
                        srcByKey.set(String(s.source_name || "").toLowerCase().trim(), s);
                        srcByKey.set(String(s.source_code || "").toLowerCase().trim(), s);
                    }
                }

                const existingRes = await client.query(
                    `SELECT lead_id, lead_code, company_name, contact_number, verification_status
                     FROM public.leads WHERE company_id = $1`,
                    [companyId]
                );
                const working = [...existingRes.rows];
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

                for (const raw of rows) {
                    const rawSourceText = cleanStr(raw.lead_source, 120);
                    const matchedSrc = rawSourceText ? srcByKey.get(rawSourceText.toLowerCase()) : null;
                    const resolvedSourceId = matchedSrc ? matchedSrc.source_id : null;
                    const resolvedSourceName = matchedSrc ? matchedSrc.source_name : rawSourceText;

                    const companyName = cleanStr(raw.company_name, 240);
                    const contactName = cleanStr(raw.contact_person_name, 180);
                    const contactNumber = cleanStr(raw.contact_number, 60);
                    const address = cleanText(raw.address, 2000);
                    const additionalInfo = cleanText(raw.additional_info, 4000);

                    if (!companyName && !contactName && !contactNumber) {
                        errorCount++;
                        continue;
                    }

                    const dup = detectDuplicateMatch({ company_name: companyName, contact_number: contactNumber }, working);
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
                         RETURNING lead_id, lead_code, company_name, contact_number, verification_status`,
                        [companyId, activeBranchId, leadCode, resolvedSourceId, resolvedSourceName, companyName, contactName, contactNumber, address, additionalInfo, entryMethod, initStatus, batch.batch_id, actor, actorId]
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
                    batch: { ...batch, inserted_count: insertedCount, duplicate_hold_count: duplicateHoldCount, error_count: errorCount }
                });
            } catch (err) {
                try { await client.query("ROLLBACK"); } catch {}
                throw err;
            } finally {
                client.release();
            }
        }

        // POST record follow-up verification attempt (separate immutable row in lead_followups)
        const fuMatch = urlPath.match(/^\/api\/leads\/(\d+)\/followups$/);
        if (method === "POST" && fuMatch) {
            const leadId = Number(fuMatch[1]);
            const body = await readBody(req, 1024 * 1024);
            const outcome = cleanStr(body.outcome, 140);
            const remarks = cleanText(body.remarks, 4000);
            const priorityCode = cleanStr(body.priority_code, 80) || null;
            const markAdditionalVerified = Boolean(body.mark_additional_verified);
            const followupDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.followup_date || ""))
                ? String(body.followup_date)
                : new Date().toISOString().slice(0, 10);

            if (!outcome && !remarks && !priorityCode) {
                return deny(res, 400, "RECORD AN OUTCOME OR REMARK");
            }

            const client = await pool.connect();
            try {
                await client.query("BEGIN");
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
                        company_id, lead_id, followup_date, outcome, remarks, assigned_priority, recorded_by, recorded_by_user_id
                     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
                    [companyId, leadId, followupDate, outcome, remarks, priorityCode, actor, actorId]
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
                    [nextStatus, outcome, remarks, priorityCode, markAdditionalVerified, actor, companyId, leadId]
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
