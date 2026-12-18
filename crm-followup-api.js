"use strict";

const CUSTOMER_FOLLOWUP_ACTIVITIES = [
    "General Account Follow-up",
    "Enquiry Follow-up",
    "Call / Discussion",
    "Service Feedback",
    "Complaint / Issue",
    "Resolved / Closed"
];

const ENQUIRY_FOLLOWUP_ACTIVITIES = [
    "Enquiry Call / Discussion",
    "Rate / Quotation Follow-up",
    "Requirement Clarification",
    "Site / Route Verification",
    "Negotiation",
    "Decision Pending",
    "Final Outcome Recorded"
];

let schemaReady = false;
let schemaPromise = null;

function cleanStr(val, maxLen = 250) {
    if (val === undefined || val === null) return "";
    return String(val).replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function cleanText(val, maxLen = 4000) {
    if (val === undefined || val === null) return "";
    return String(val).trim().slice(0, maxLen);
}

function isDbConnectionError(err) {
    const code = String(err?.code || "");
    const msg = String(err?.message || "");
    return (
        code === "ECONNREFUSED" ||
        code === "ETIMEDOUT" ||
        code === "ENOTFOUND" ||
        code === "57P01" ||
        code === "57P03" ||
        code === "08006" ||
        code === "08001" ||
        /timeout|connection terminated|connect ECONN/i.test(msg)
    );
}

async function ensureSchema(pool) {
    if (schemaReady) return;
    if (schemaPromise) return schemaPromise;
    schemaPromise = (async () => {
        const statements = [
            `CREATE TABLE IF NOT EXISTS public.customer_followups (
                followup_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                customer_id BIGINT NOT NULL,
                enquiry_id BIGINT,
                enquiry_number VARCHAR(60) DEFAULT '',
                activity_type VARCHAR(100) NOT NULL,
                next_followup_date DATE,
                remarks TEXT NOT NULL,
                is_done BOOLEAN NOT NULL DEFAULT FALSE,
                is_archived BOOLEAN NOT NULL DEFAULT FALSE,
                logged_by VARCHAR(120),
                logged_by_user_id BIGINT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE INDEX IF NOT EXISTS ix_customer_followups_company ON public.customer_followups (company_id, is_archived, created_at DESC)`,
            `CREATE INDEX IF NOT EXISTS ix_customer_followups_customer ON public.customer_followups (company_id, customer_id)`,
            `CREATE TABLE IF NOT EXISTS public.enquiry_followups (
                followup_id BIGSERIAL PRIMARY KEY,
                company_id BIGINT NOT NULL,
                enquiry_id BIGINT NOT NULL,
                followup_date DATE NOT NULL DEFAULT CURRENT_DATE,
                activity_type VARCHAR(100) NOT NULL,
                remarks TEXT NOT NULL,
                next_followup_date DATE,
                logged_by VARCHAR(120),
                logged_by_user_id BIGINT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`,
            `CREATE INDEX IF NOT EXISTS ix_enquiry_followups_enquiry ON public.enquiry_followups (company_id, enquiry_id, created_at DESC)`
        ];
        for (const sql of statements) {
            await pool.query(sql);
        }
        schemaReady = true;
    })().catch(err => {
        schemaPromise = null;
        throw err;
    });
    return schemaPromise;
}

async function handleRequest({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess }) {
    const isCustomerFu = urlPath === "/api/crm/customer-followups" || urlPath.startsWith("/api/crm/customer-followups/");
    const isEnquiryFu = urlPath === "/api/crm/enquiry-followups" || urlPath.startsWith("/api/crm/enquiry-followups/");
    if (!isCustomerFu && !isEnquiryFu) return false;

    const cid = Number(session?.companyId);
    if (!Number.isSafeInteger(cid) || cid < 1) return deny(res, 400, "ACTIVE COMPANY REQUIRED");
    if (!await hasCompanyAccess(user, cid)) return deny(res, 403, "COMPANY ACCESS DENIED");

    const actor = cleanStr(user?.full_name || user?.username || ("USER-" + user?.user_id), 120);
    const actorId = Number(user?.user_id) || null;
    const parsedUrl = new URL(req.url, "http://localhost");
    const method = req.method;

    try {
        await ensureSchema(pool);

        // ============================================================
        // CUSTOMER FOLLOW-UP META (CRM -> Customer Relationship Mgmt)
        // ============================================================
        if (method === "GET" && urlPath === "/api/crm/customer-followups/meta") {
            return sendJson(res, 200, {
                success: true,
                activities: CUSTOMER_FOLLOWUP_ACTIVITIES,
                enquiryActivities: ENQUIRY_FOLLOWUP_ACTIVITIES
            });
        }

        // LIST CUSTOMER FOLLOW-UPS (joined to Customer Master)
        if (method === "GET" && urlPath === "/api/crm/customer-followups") {
            const customerIdFilter = Number(parsedUrl.searchParams.get("customer_id") || 0) || null;
            const includeArchived = parsedUrl.searchParams.get("include_archived") === "true";
            let rows = [];
            try {
                const r = await pool.query(
                    `SELECT cf.*,
                            c.customer_code,
                            c.customer_name,
                            COALESCE(NULLIF(e.enquiry_number, ''), 'ENQ-' || e.enquiry_id::text) AS enquiry_number,
                            COALESCE(NULLIF(e.enquiry_status, ''), INITCAP(COALESCE(e.status, 'OPEN'))) AS enquiry_status
                     FROM public.customer_followups cf
                     LEFT JOIN public.customers c ON c.company_id = cf.company_id AND c.customer_id = cf.customer_id
                     LEFT JOIN public.enquiries e ON e.company_id = cf.company_id AND e.enquiry_id = cf.enquiry_id
                     WHERE cf.company_id = $1
                       AND ($2::boolean OR cf.is_archived = FALSE)
                       AND ($3::bigint IS NULL OR cf.customer_id = $3)
                     ORDER BY cf.created_at DESC
                     LIMIT 300`,
                    [cid, includeArchived, customerIdFilter]
                );
                rows = r.rows;
            } catch (err) {
                if (err?.code === "42P01") {
                    const r = await pool.query(
                        `SELECT cf.*, '' AS customer_code, '' AS customer_name, '' AS enquiry_status
                         FROM public.customer_followups cf
                         WHERE cf.company_id = $1
                           AND ($2::boolean OR cf.is_archived = FALSE)
                           AND ($3::bigint IS NULL OR cf.customer_id = $3)
                         ORDER BY cf.created_at DESC
                         LIMIT 300`,
                        [cid, includeArchived, customerIdFilter]
                    );
                    rows = r.rows;
                } else {
                    throw err;
                }
            }
            return sendJson(res, 200, {
                success: true,
                followups: rows,
                activities: CUSTOMER_FOLLOWUP_ACTIVITIES
            });
        }

        // SAVE CUSTOMER FOLLOW-UP (enforces Customer Master ID & Enquiry ownership)
        if (method === "POST" && urlPath === "/api/crm/customer-followups/save") {
            const body = await readBody(req, 512 * 1024);
            const customerId = Number(body.customer_id || 0);
            if (!Number.isSafeInteger(customerId) || customerId < 1) {
                return deny(res, 400, "SELECT A VALID CUSTOMER FROM CUSTOMER MASTER");
            }
            const activityType = cleanStr(body.activity_type, 100);
            if (!CUSTOMER_FOLLOWUP_ACTIVITIES.includes(activityType)) {
                return deny(res, 400, "SELECT A VALID FOLLOW-UP ACTIVITY");
            }
            const remarks = cleanText(body.remarks, 2000);
            if (!remarks) return deny(res, 400, "CUSTOMER FEEDBACK / FOLLOW-UP NOTE IS REQUIRED");

            const nextDate = cleanStr(body.next_followup_date, 20) || null;
            if (nextDate && !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
                return deny(res, 400, "INVALID NEXT FOLLOW-UP DATE");
            }

            // Validate Customer exists in Customer Master
            const custRes = await pool.query(
                `SELECT customer_id, customer_code, customer_name FROM public.customers WHERE company_id = $1 AND customer_id = $2`,
                [cid, customerId]
            );
            if (!custRes.rowCount) {
                return deny(res, 404, "SELECTED CUSTOMER NOT FOUND IN CUSTOMER MASTER");
            }
            const customer = custRes.rows[0];

            // Validate optional Linked Enquiry belongs to THIS Customer ID
            let enquiryId = body.enquiry_id ? Number(body.enquiry_id) : null;
            let enquiryNumber = "";
            if (enquiryId !== null) {
                if (!Number.isSafeInteger(enquiryId) || enquiryId < 1) {
                    return deny(res, 400, "INVALID ENQUIRY SELECTION");
                }
                const enqRes = await pool.query(
                    `SELECT enquiry_id, enquiry_number, customer_id FROM public.enquiries WHERE company_id = $1 AND enquiry_id = $2`,
                    [cid, enquiryId]
                );
                if (!enqRes.rowCount) {
                    return deny(res, 404, "SELECTED ENQUIRY NOT FOUND");
                }
                if (Number(enqRes.rows[0].customer_id) !== customerId) {
                    return deny(res, 400, "LINKED ENQUIRY DOES NOT BELONG TO THE SELECTED CUSTOMER");
                }
                enquiryNumber = enqRes.rows[0].enquiry_number || `ENQ-${enqRes.rows[0].enquiry_id}`;
            }

            const ins = await pool.query(
                `INSERT INTO public.customer_followups (
                    company_id, customer_id, enquiry_id, enquiry_number, activity_type,
                    next_followup_date, remarks, is_done, is_archived, logged_by, logged_by_user_id
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE,FALSE,$8,$9)
                 RETURNING *`,
                [cid, customerId, enquiryId, enquiryNumber, activityType, nextDate, remarks, actor, actorId]
            );
            return sendJson(res, 201, {
                success: true,
                followup: {
                    ...ins.rows[0],
                    customer_code: customer.customer_code,
                    customer_name: customer.customer_name
                }
            });
        }

        // TOGGLE OPEN / DONE ON CUSTOMER FOLLOW-UP
        const cfToggleMatch = urlPath.match(/^\/api\/crm\/customer-followups\/(\d+)\/toggle$/);
        if (method === "POST" && cfToggleMatch) {
            const fid = Number(cfToggleMatch[1]);
            const upd = await pool.query(
                `UPDATE public.customer_followups
                 SET is_done = NOT is_done, updated_at = NOW()
                 WHERE company_id = $1 AND followup_id = $2 AND is_archived = FALSE
                 RETURNING *`,
                [cid, fid]
            );
            if (!upd.rowCount) return deny(res, 404, "CUSTOMER FOLLOW-UP NOT FOUND");
            return sendJson(res, 200, { success: true, followup: upd.rows[0] });
        }

        // ARCHIVE CUSTOMER FOLLOW-UP (preserves audit history)
        const cfArchMatch = urlPath.match(/^\/api\/crm\/customer-followups\/(\d+)\/archive$/);
        if (method === "POST" && cfArchMatch) {
            const fid = Number(cfArchMatch[1]);
            const upd = await pool.query(
                `UPDATE public.customer_followups
                 SET is_archived = TRUE, updated_at = NOW()
                 WHERE company_id = $1 AND followup_id = $2
                 RETURNING *`,
                [cid, fid]
            );
            if (!upd.rowCount) return deny(res, 404, "CUSTOMER FOLLOW-UP NOT FOUND");
            return sendJson(res, 200, { success: true, followup: upd.rows[0] });
        }

        // ============================================================
        // ENQUIRY FOLLOW-UPS (SEPARATE, LINKED STRICTLY TO ENQUIRY ID)
        // ============================================================
        if (method === "GET" && urlPath === "/api/crm/enquiry-followups") {
            const enquiryIdFilter = Number(parsedUrl.searchParams.get("enquiry_id") || 0) || null;
            let rows = [];
            try {
                const r = await pool.query(
                    `SELECT ef.*, COALESCE(NULLIF(e.enquiry_number, ''), 'ENQ-' || e.enquiry_id::text) AS enquiry_number,
                            e.customer_name,
                            COALESCE(NULLIF(e.enquiry_status, ''), INITCAP(COALESCE(e.status, 'OPEN'))) AS enquiry_status
                     FROM public.enquiry_followups ef
                     LEFT JOIN public.enquiries e ON e.company_id = ef.company_id AND e.enquiry_id = ef.enquiry_id
                     WHERE ef.company_id = $1
                       AND ($2::bigint IS NULL OR ef.enquiry_id = $2)
                     ORDER BY ef.created_at DESC
                     LIMIT 300`,
                    [cid, enquiryIdFilter]
                );
                rows = r.rows;
            } catch (err) {
                if (err?.code === "42P01") {
                    const r = await pool.query(
                        `SELECT ef.*, '' AS enquiry_number, '' AS customer_name, '' AS enquiry_status
                         FROM public.enquiry_followups ef
                         WHERE ef.company_id = $1
                           AND ($2::bigint IS NULL OR ef.enquiry_id = $2)
                         ORDER BY ef.created_at DESC
                         LIMIT 300`,
                        [cid, enquiryIdFilter]
                    );
                    rows = r.rows;
                } else {
                    throw err;
                }
            }
            return sendJson(res, 200, {
                success: true,
                followups: rows,
                activities: ENQUIRY_FOLLOWUP_ACTIVITIES
            });
        }

        if (method === "POST" && urlPath === "/api/crm/enquiry-followups/save") {
            const body = await readBody(req, 512 * 1024);
            const enquiryId = Number(body.enquiry_id || 0);
            if (!Number.isSafeInteger(enquiryId) || enquiryId < 1) {
                return deny(res, 400, "SELECT A VALID ENQUIRY RECORD");
            }
            const activityType = cleanStr(body.activity_type, 100);
            if (!ENQUIRY_FOLLOWUP_ACTIVITIES.includes(activityType)) {
                return deny(res, 400, "SELECT A VALID ENQUIRY FOLLOW-UP ACTIVITY");
            }
            const remarks = cleanText(body.remarks, 2000);
            if (!remarks) return deny(res, 400, "ENQUIRY FOLLOW-UP REMARKS REQUIRED");
            const followupDate = cleanStr(body.followup_date, 20) || new Date().toISOString().slice(0, 10);
            const nextDate = cleanStr(body.next_followup_date, 20) || null;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(followupDate)) return deny(res, 400, "INVALID FOLLOW-UP DATE");
            if (nextDate && !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return deny(res, 400, "INVALID NEXT FOLLOW-UP DATE");

            const enqRes = await pool.query(
                `SELECT enquiry_id, enquiry_number, customer_name,
                        COALESCE(NULLIF(enquiry_status, ''), INITCAP(COALESCE(status, 'OPEN'))) AS enquiry_status
                 FROM public.enquiries WHERE company_id = $1 AND enquiry_id = $2`,
                [cid, enquiryId]
            );
            if (!enqRes.rowCount) return deny(res, 404, "SELECTED ENQUIRY NOT FOUND");
            const enq = { ...enqRes.rows[0], enquiry_number: enqRes.rows[0].enquiry_number || `ENQ-${enqRes.rows[0].enquiry_id}` };

            const ins = await pool.query(
                `INSERT INTO public.enquiry_followups (
                    company_id, enquiry_id, followup_date, activity_type, remarks,
                    next_followup_date, logged_by, logged_by_user_id
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                 RETURNING *`,
                [cid, enquiryId, followupDate, activityType, remarks, nextDate, actor, actorId]
            );

            // Optional explicit enquiry status update
            const nextStatus = cleanStr(body.enquiry_status, 40);
            const ALLOWED_ENQ_STATUS = new Set(["Draft", "Open", "In Progress", "Quoted", "Won", "Lost", "Closed", "Cancelled"]);
            if (nextStatus && ALLOWED_ENQ_STATUS.has(nextStatus)) {
                await pool.query(
                    `UPDATE public.enquiries SET enquiry_status = $1, status = UPPER($1) WHERE company_id = $2 AND enquiry_id = $3`,
                    [nextStatus, cid, enquiryId]
                );
                enq.enquiry_status = nextStatus;
            }

            return sendJson(res, 201, {
                success: true,
                followup: {
                    ...ins.rows[0],
                    enquiry_number: enq.enquiry_number,
                    customer_name: enq.customer_name,
                    enquiry_status: enq.enquiry_status
                }
            });
        }

        return deny(res, 404, "CRM FOLLOW-UP API NOT FOUND");
    } catch (err) {
        console.error("[CRM FOLLOW-UP API ERROR]", method, urlPath, err?.code || "", err?.message || err);
        if (isDbConnectionError(err)) {
            return deny(res, 503, "DATABASE TEMPORARILY UNAVAILABLE. PLEASE TRY AGAIN.");
        }
        if (err?.code === "42P01") {
            return deny(res, 404, "REQUIRED DATABASE TABLE NOT INITIALIZED.");
        }
        return deny(res, err?.statusCode || 500, err?.statusCode ? err.message : "DATABASE OPERATION FAILED");
    }
}

module.exports = {
    handleRequest,
    ensureSchema,
    CUSTOMER_FOLLOWUP_ACTIVITIES,
    ENQUIRY_FOLLOWUP_ACTIVITIES
};
