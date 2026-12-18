"use strict";

const crmEmpApi = require("./crm-emp-api");

const KYC_KEYS = [
    "pan",
    "gstin",
    "tan",
    "cin_llpin",
    "address_proof",
    "udyam",
    "iec",
    "epfo",
    "esic",
    "master_agreement"
];

const ALLOWED_ATTACHMENT_MIME = new Set([
    "application/pdf",
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp"
]);

const VERIFICATION_STATUSES = new Set(["Pending", "Verified", "Rejected"]);
const RISK_REMARKS = new Set(["Clear", "Minor Issue", "High Risk"]);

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
    return { name, type: type || "application/octet-stream", size: Math.max(0, Math.min(size, 5 * 1024 * 1024)), dataUrl, fileId: Number(raw.fileId || raw.id) || null, fileUrl: cleanStr(raw.fileUrl, 500) || null };
}

function sanitizeKycDocs(raw, actorName) {
    const src = raw && typeof raw === "object" ? raw : {};
    const out = {};
    for (const key of KYC_KEYS) {
        const item = src[key] && typeof src[key] === "object" ? src[key] : {};
        const applicable = item.applicable === true || item.applicable === "true" || item.applicable === "YES";
        if (!applicable) {
            out[key] = {
                applicable: false,
                docNumber: "",
                attachment: null,
                verificationStatus: "Pending",
                riskRemark: "Clear",
                verifiedBy: ""
            };
        } else {
            const vStatus = "Pending";
            const rRemark = "Clear";
            out[key] = {
                applicable: true,
                docNumber: cleanStr(item.docNumber, 80).toUpperCase(),
                attachment: sanitizeAttachment(item.attachment),
                verificationStatus: vStatus,
                riskRemark: rRemark,
                verifiedBy: ""
            };
        }
    }
    out.otherDocuments = Array.isArray(src.otherDocuments) ? src.otherDocuments.slice(0, 50).map((item, index) => ({
        documentKey: cleanStr(item?.documentKey, 80) || "OTHER_" + (index + 1),
        name: cleanStr(item?.name, 180),
        documentType: cleanStr(item?.documentType, 80) || "OTHER",
        documentNumber: cleanStr(item?.documentNumber, 100).toUpperCase(),
        attachment: sanitizeAttachment(item?.attachment)
    })).filter(item => item.name) : [];
    return out;
}

async function persistCustomerFile(db, options) {
    const attachment = options.attachment;
    if (!attachment) return null;
    if (!attachment.dataUrl) return attachment;
    const match = attachment.dataUrl.match(/^data:([a-z0-9/+.-]+);base64,([a-z0-9+/=]+)$/i);
    if (!match || !ALLOWED_ATTACHMENT_MIME.has(match[1].toLowerCase())) throw Object.assign(new Error("INVALID DOCUMENT FILE FORMAT"), { statusCode: 400 });
    const buffer = Buffer.from(match[2], "base64");
    if (!buffer.length || buffer.length > 5 * 1024 * 1024) throw Object.assign(new Error("DOCUMENT FILE MUST BE 5 MB OR SMALLER"), { statusCode: 400 });
    const saved = await db.query("INSERT INTO public.cst_customer_documents (company_id,customer_id,tab_key,document_key,document_name,document_type,document_number,applicable,file_name,mime_type,file_size,file_content,file_url,uploaded_by,uploaded_by_name,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING document_id",
        [options.cid,options.customerId,options.tabKey || "tab4",options.documentKey,options.documentName,options.documentType || null,options.documentNumber || null,options.applicable !== false,attachment.name,match[1].toLowerCase(),buffer.length,buffer,"/api/cst/customers/"+options.customerId+"/documents/__ID__/content",options.userId || null,options.actorName || "ERP USER",options.requestId || null]);
    const fileId = Number(saved.rows[0].document_id);
    const fileUrl = "/api/cst/customers/"+options.customerId+"/documents/"+fileId+"/content";
    await db.query("UPDATE public.cst_customer_documents SET file_url=$3 WHERE company_id=$1 AND customer_id=$2 AND document_id=$4",[options.cid,options.customerId,fileUrl,fileId]);
    return { name:attachment.name,type:match[1].toLowerCase(),size:buffer.length,fileId,fileUrl };
}

function sanitizeBankDetails(raw, actorName) {
    const src = raw && typeof raw === "object" ? raw : {};
    const applicable = src.applicable === true || src.applicable === "true" || src.applicable === "YES";
    if (!applicable) {
        return {
            applicable: false,
            bankName: "",
            accountNumber: "",
            accountType: "Current",
            ifscCode: "",
            rtgsNeftCode: "",
            cancelledCheque: null,
            verificationStatus: "Pending",
            riskRemark: "Clear",
            verifiedBy: ""
        };
    }
    const vStatus = "Pending";
    const rRemark = "Clear";
    return {
        applicable: true,
        bankName: cleanStr(src.bankName, 160),
        accountNumber: cleanStr(src.accountNumber, 60),
        accountType: cleanStr(src.accountType, 40) || "Current",
        ifscCode: cleanStr(src.ifscCode, 20).toUpperCase(),
        rtgsNeftCode: cleanStr(src.rtgsNeftCode, 30).toUpperCase(),
        cancelledCheque: sanitizeAttachment(src.cancelledCheque),
        verificationStatus: vStatus,
        riskRemark: rRemark,
        verifiedBy: ""
    };
}

function sanitizeBranchAddresses(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 30).map(item => {
        const b = item && typeof item === "object" ? item : {};
        return {
            locationName: cleanStr(b.locationName, 120),
            pinCode: cleanStr(b.pinCode, 10),
            address: cleanStr(b.address, 300),
            city: cleanStr(b.city, 100),
            district: cleanStr(b.district, 100),
            state: cleanStr(b.state, 100),
            country: cleanStr(b.country, 80) || "India"
        };
    }).filter(b => b.locationName || b.address || b.pinCode || b.city);
}

function sanitizePoints(raw, type) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 20).map(pt => {
        const p = pt && typeof pt === "object" ? pt : {};
        const base = {
            pinCode: cleanStr(p.pinCode, 10),
            city: cleanStr(p.city, 100),
            state: cleanStr(p.state, 100),
            addressLandmark: cleanStr(p.addressLandmark, 300),
            accessibility: cleanStr(p.accessibility, 120),
            approxHours: cleanStr(p.approxHours, 40)
        };
        if (type === "loading") {
            base.loadingResponsibility = cleanStr(p.loadingResponsibility, 60) || "Customer";
            base.placementDateTime = cleanStr(p.placementDateTime, 40);
        } else {
            base.unloadingResponsibility = cleanStr(p.unloadingResponsibility, 60) || "Customer";
            base.deliveryDeadline = cleanStr(p.deliveryDeadline, 40);
            base.ewayBillResponsibility = cleanStr(p.ewayBillResponsibility, 60) || "Customer";
        }
        return base;
    });
}

async function fetchCompanyContext(db, cid) {
    const r = await db.query(
        `SELECT company_id, company_legal_name, trade_display_name, gstin, pan,
                registered_address_line1, registered_address_line2, registered_pin,
                registered_city, registered_state, registered_country,
                official_contact_number, official_email
         FROM public.company_master WHERE company_id = $1`,
        [cid]
    );
    return r.rows[0] || null;
}

module.exports = async function handleCstEnqApi({
    req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess, hasBranchAccess, securityEngine
}) {
    const cid = Number(session?.companyId);
    if (!Number.isSafeInteger(cid) || cid < 1) return deny(res, 400, "ACTIVE COMPANY REQUIRED");
    if (!await hasCompanyAccess(user, cid)) return deny(res, 403, "COMPANY ACCESS DENIED");

    const actorName = cleanStr(user.username || user.full_name || ("USER-" + user.user_id), 80).toUpperCase();

    async function canDo(resource, action) {
        if (user.is_super_admin) return true;
        return await securityEngine.checkPermission(pool, user.user_id, cid, resource, action);
    }

    function enrichCustomerRow(row) {
        if (!row) return row;
        const label = row.branch_id
            ? crmEmpApi.formatBranchLabel({
                branch_id: row.branch_id,
                branch_code: row.branch_code,
                branch_name: row.branch_name,
                city: row.branch_city,
                state: row.branch_state,
                is_default: row.branch_is_default,
                is_active: row.branch_is_active
            })
            : "";
        return { ...row, branch_label: label };
    }

    async function resolveCompanyBranchId(dbClient, requestedBranchId) {
        if (requestedBranchId !== undefined && requestedBranchId !== null && requestedBranchId !== "") {
            const bid = Number(requestedBranchId);
            if (!Number.isSafeInteger(bid) || bid < 1) {
                throw Object.assign(new Error("INVALID BRANCH SELECTION"), { statusCode: 400 });
            }
            const brRes = await dbClient.query(
                "SELECT branch_id, branch_code, branch_name, city, state, is_default, is_active FROM public.branch_master WHERE company_id = $1 AND branch_id = $2",
                [cid, bid]
            );
            if (!brRes.rowCount) {
                throw Object.assign(new Error("SELECTED BRANCH NOT FOUND IN BRANCH MASTER"), { statusCode: 404 });
            }
            return brRes.rows[0];
        }
        if (session.branchId) {
            const sesRes = await dbClient.query(
                "SELECT branch_id, branch_code, branch_name, city, state, is_default, is_active FROM public.branch_master WHERE company_id = $1 AND branch_id = $2 AND is_active = TRUE",
                [cid, Number(session.branchId)]
            );
            if (sesRes.rowCount) return sesRes.rows[0];
        }
        const defRes = await dbClient.query(
            "SELECT branch_id, branch_code, branch_name, city, state, is_default, is_active FROM public.branch_master WHERE company_id = $1 AND is_active = TRUE ORDER BY is_default DESC, branch_id ASC LIMIT 1",
            [cid]
        );
        return defRes.rows[0] || null;
    }

    // Private, company-scoped document download / preview.
    const cstFileMatch = urlPath.match(/^\/api\/cst\/customers\/(\d+)\/documents\/(\d+)\/content$/);
    if (req.method === "GET" && cstFileMatch) {
        if (!await canDo("MST_CUSTOMER", "VIEW")) return deny(res,403,"CUSTOMER DOCUMENT ACCESS DENIED");
        const customerId=Number(cstFileMatch[1]), documentId=Number(cstFileMatch[2]);
        const file=await pool.query("SELECT file_name,mime_type,file_content FROM public.cst_customer_documents WHERE company_id=$1 AND customer_id=$2 AND document_id=$3 AND is_active=TRUE",[cid,customerId,documentId]);
        if (!file.rowCount) return deny(res,404,"CUSTOMER DOCUMENT NOT FOUND");
        const row=file.rows[0], download=new URL(req.url,"http://localhost").searchParams.get("download")==="1";
        res.writeHead(200,{"Content-Type":row.mime_type,"Content-Length":row.file_content.length,"Content-Disposition":(download?"attachment":"inline")+"; filename="+JSON.stringify(row.file_name),"X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"});
        return res.end(row.file_content);
    }

    if (req.method === "GET" && urlPath === "/api/cst/document-types") {
        if (!await canDo("MST_CUSTOMER","VIEW")) return deny(res,403,"CUSTOMER LOOKUP ACCESS DENIED");
        const types=await pool.query("SELECT type_code,type_name FROM public.cst_customer_document_types WHERE is_active=TRUE ORDER BY type_name");
        return sendJson(res,200,{success:true,types:types.rows});
    }

    // -----------------------------------------
    // CST-01: LIST / SEARCH CUSTOMERS
    // -----------------------------------------
    if (req.method === "GET" && urlPath === "/api/cst/customers") {
        if (!await canDo("MST_CUSTOMER", "VIEW")) return deny(res, 403, "CUSTOMER VIEW ACCESS DENIED");
        const params = new URL(req.url, "http://localhost").searchParams;
        const q = cleanStr(params.get("q"), 120).toLowerCase();
        const statusFilter = cleanStr(params.get("status"), 30);
        const r = await pool.query(
            `SELECT c.customer_id,c.company_id,c.branch_id,c.customer_code,c.customer_name,c.trade_name,
                    c.customer_type,c.primary_contact_person,c.mobile_number,c.city,c.state,c.customer_status,
                    c.overall_verification_status,c.payment_terms,c.credit_days,c.credit_limit,c.customer_source,
                    latest_verification.decision_reason AS rejection_reason,
                    b.branch_code,b.branch_name,b.city AS branch_city,b.state AS branch_state,
                    b.is_default AS branch_is_default,b.is_active AS branch_is_active
             FROM public.customers c
             LEFT JOIN public.branch_master b
               ON b.company_id = c.company_id
              AND b.branch_id = COALESCE(
                  c.branch_id,
                  (SELECT bm.branch_id FROM public.branch_master bm WHERE bm.company_id = c.company_id AND bm.is_active = TRUE ORDER BY bm.is_default DESC, bm.branch_id ASC LIMIT 1)
              )
             LEFT JOIN LATERAL (
                 SELECT decision_reason FROM public.cst_customer_verification_decisions d
                 WHERE d.company_id=c.company_id AND d.customer_id=c.customer_id
                 ORDER BY d.decision_id DESC LIMIT 1
             ) latest_verification ON TRUE
             WHERE c.company_id = $1
               AND ($2 = '' OR strpos(lower(coalesce(c.customer_code,'') || ' ' || coalesce(c.customer_name,'') || ' ' || coalesce(c.trade_name,'') || ' ' || coalesce(c.customer_type,'') || ' ' || coalesce(c.primary_contact_person,'') || ' ' || coalesce(c.mobile_number,'') || ' ' || coalesce(c.city,'') || ' ' || coalesce(c.state,'') || ' ' || coalesce(b.branch_name,'') || ' ' || coalesce(b.branch_code,'')), $2) > 0)
               AND ($3 = '' OR lower(coalesce(c.customer_status,'')) = lower($3))
             ORDER BY c.customer_id DESC
             LIMIT 200`,
            [cid, q, statusFilter]
        );
        const companyContext = await fetchCompanyContext(pool, cid);
        return sendJson(res, 200, { success: true, customers: r.rows.map(enrichCustomerRow), companyContext });
    }

    // -----------------------------------------
    // CST-01: GET SINGLE CUSTOMER
    // -----------------------------------------
    const cstGetMatch = urlPath.match(/^\/api\/cst\/customers\/(\d+)$/);
    if (req.method === "GET" && cstGetMatch) {
        if (!await canDo("MST_CUSTOMER", "VIEW")) return deny(res, 403, "CUSTOMER VIEW ACCESS DENIED");
        const id = Number(cstGetMatch[1]);
        const r = await pool.query(
            `SELECT c.*,
                    b.branch_code,
                    b.branch_name,
                    b.city AS branch_city,
                    b.state AS branch_state,
                    b.is_default AS branch_is_default,
                    b.is_active AS branch_is_active
             FROM public.customers c
             LEFT JOIN public.branch_master b
               ON b.company_id = c.company_id
              AND b.branch_id = COALESCE(
                  c.branch_id,
                  (SELECT bm.branch_id FROM public.branch_master bm WHERE bm.company_id = c.company_id AND bm.is_active = TRUE ORDER BY bm.is_default DESC, bm.branch_id ASC LIMIT 1)
              )
             WHERE c.company_id = $1 AND c.customer_id = $2`,
            [cid, id]
        );
        if (!r.rowCount) return deny(res, 404, "CUSTOMER NOT FOUND");
        const documentRequests=await pool.query("SELECT request_id,document_category,document_name,document_type,request_reason,request_status,is_mandatory,attachment,uploaded_document_id,requested_at FROM public.cst_customer_document_requests WHERE company_id=$1 AND customer_id=$2 ORDER BY request_id DESC",[cid,id]);
        const companyContext = await fetchCompanyContext(pool, cid);
        return sendJson(res, 200, { success: true, customer: enrichCustomerRow(r.rows[0]), documentRequests:documentRequests.rows, companyContext });
    }

    // -----------------------------------------
    // CST-01: DELETE CUSTOMER
    // -----------------------------------------
    if (req.method === "POST" && urlPath === "/api/cst/customers/delete") {
        if (!await canDo("MST_CUSTOMER", "DELETE")) return deny(res, 403, "CUSTOMER DELETE ACCESS DENIED");
        const d = await readBody(req, 32 * 1024);
        const customerId = Number(d?.customer_id);
        if (!Number.isSafeInteger(customerId) || customerId < 1) return deny(res, 400, "INVALID CUSTOMER ID");
        const linked = await pool.query(
            "SELECT COUNT(*)::int AS total FROM public.enquiries WHERE company_id = $1 AND customer_id = $2",
            [cid, customerId]
        );
        if (Number(linked.rows[0]?.total || 0) > 0) {
            return deny(res, 409, "CUSTOMER IS LINKED TO ENQUIRIES. REMOVE OR REASSIGN THOSE ENQUIRIES BEFORE DELETING.");
        }
        const deleted = await pool.query(
            "DELETE FROM public.customers WHERE company_id = $1 AND customer_id = $2 RETURNING customer_id, customer_code, customer_name",
            [cid, customerId]
        );
        if (!deleted.rowCount) return deny(res, 404, "CUSTOMER NOT FOUND");
        return sendJson(res, 200, { success: true, deleted: deleted.rows[0] });
    }

    // -----------------------------------------
    // CST-01: SAVE CUSTOMER (SINGLE-ROW ARCHITECTURE)
    // -----------------------------------------
    if (req.method === "POST" && urlPath === "/api/cst/customers/save") {
        const d = await readBody(req, 16 * 1024 * 1024);
        if (!d || typeof d !== "object" || Array.isArray(d)) return deny(res, 400, "INVALID REQUEST BODY");

        const isEdit = Boolean(d.customer_id);
        if (!await canDo("MST_CUSTOMER", isEdit ? "EDIT" : "ENTRY")) {
            return deny(res, 403, isEdit ? "CUSTOMER EDIT ACCESS DENIED" : "CUSTOMER CREATE ACCESS DENIED");
        }

        const customerName = cleanStr(d.customer_name, 250);
        const primaryContact = cleanStr(d.primary_contact_person, 160);
        const mobileNumber = cleanStr(d.mobile_number, 30);
        const emailAddress = cleanStr(d.email_address, 180).toLowerCase();

        if (!customerName) return deny(res, 400, "CUSTOMER NAME IS REQUIRED");
        if (!primaryContact) return deny(res, 400, "PRIMARY CONTACT PERSON IS REQUIRED");
        if (!mobileNumber || !/^\+?[0-9() -]{7,20}$/.test(mobileNumber)) return deny(res, 400, "VALID MOBILE NUMBER IS REQUIRED");
        if (!emailAddress || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress)) return deny(res, 400, "VALID EMAIL ADDRESS IS REQUIRED");

        const pinCode = nullableStr(d.pin_code, 10);
        if (pinCode && !/^\d{6}$/.test(pinCode)) return deny(res, 400, "PIN CODE MUST BE 6 DIGITS");

        const kycDocs = sanitizeKycDocs(d.kyc_documents, actorName);
        if (kycDocs.pan.applicable && kycDocs.pan.docNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(kycDocs.pan.docNumber)) {
            return deny(res, 400, "INVALID PAN FORMAT (E.G. ABCDE1234F)");
        }
        if (kycDocs.gstin.applicable && kycDocs.gstin.docNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(kycDocs.gstin.docNumber)) {
            return deny(res, 400, "INVALID GSTIN FORMAT");
        }

        const bankDetails = sanitizeBankDetails(d.bank_details, actorName);
        if (!kycDocs.pan.applicable || !kycDocs.pan.docNumber || !kycDocs.pan.attachment) return deny(res,400,"PAN NUMBER AND FILE ATTACHMENT ARE MANDATORY");
        for (const key of KYC_KEYS) {
            const item=kycDocs[key];
            if(item?.applicable && (!item.docNumber || !item.attachment)) return deny(res,400,key.toUpperCase()+" DOCUMENT NUMBER AND FILE ATTACHMENT ARE REQUIRED WHEN APPLICABLE");
        }
        for (const item of kycDocs.otherDocuments || []) {
            if(!item.name || !item.documentNumber || !item.attachment) return deny(res,400,"OTHER DOCUMENT NAME, NUMBER AND FILE ARE REQUIRED");
        }
        if(bankDetails.applicable && (!bankDetails.bankName || !bankDetails.accountNumber || !bankDetails.ifscCode || !bankDetails.cancelledCheque)) return deny(res,400,"BANK NAME, ACCOUNT NUMBER, IFSC AND CANCELLED CHEQUE FILE ARE REQUIRED WHEN APPLICABLE");
        const branchAddresses = sanitizeBranchAddresses(d.branch_addresses);
        const makerTabs = ["tab1","tab2","tab3","tab4","tab5"];
        const rawMakerStatus = d.tab_verification_status || d.tab_verifications || {};
        const tabVerifications = Object.fromEntries(makerTabs.map(key => [key, Boolean(rawMakerStatus[key]?.confirmed ?? rawMakerStatus[key])]));

        const creditDays = Math.max(0, Math.trunc(cleanNum(d.credit_days, 0) || 0));
        const creditLimit = Math.max(0, cleanNum(d.credit_limit, 0) || 0);
        const turnover2y = cleanNum(d.turnover_last_2_years, null);
        const projectedMonthly = cleanNum(d.projected_monthly_business, null);
        const overallStatus = "Pending"; // Entry saves can never approve or verify a customer.\n        const verifiedBy = null;

        const db = await pool.connect();
        try {
            await db.query("BEGIN");
            await db.query("SELECT pg_advisory_xact_lock($1::int, $2::int)", [71401, cid]);

            const duplicateExcludeId = isEdit && Number.isSafeInteger(Number(d.customer_id)) ? Number(d.customer_id) : null;
            const duplicateCheck = await db.query(
                `SELECT customer_id, customer_code, customer_name,
                        CASE
                            WHEN lower(btrim(customer_name)) = lower(btrim($3)) THEN 'CUSTOMER NAME'
                            WHEN $4 <> '' AND upper(btrim(coalesce(pan_number, ''))) = $4 THEN 'PAN NUMBER'
                            ELSE 'GSTIN'
                        END AS duplicate_field
                 FROM public.customers
                 WHERE company_id = $1
                   AND ($2::int IS NULL OR customer_id <> $2)
                   AND (
                       lower(btrim(customer_name)) = lower(btrim($3))
                       OR ($4 <> '' AND upper(btrim(coalesce(pan_number, ''))) = $4)
                       OR ($5 <> '' AND upper(btrim(coalesce(gstin_number, ''))) = $5)
                   )
                 ORDER BY customer_id
                 LIMIT 1`,
                [
                    cid,
                    duplicateExcludeId,
                    customerName,
                    kycDocs.pan.applicable ? cleanStr(kycDocs.pan.docNumber, 20).toUpperCase() : "",
                    kycDocs.gstin.applicable ? cleanStr(kycDocs.gstin.docNumber, 20).toUpperCase() : ""
                ]
            );
            if (duplicateCheck.rowCount) {
                const dup = duplicateCheck.rows[0];
                throw Object.assign(
                    new Error(dup.duplicate_field + " ALREADY EXISTS: " + dup.customer_code + " · " + dup.customer_name),
                    { statusCode: 409 }
                );
            }

            const resolvedBranch = await resolveCompanyBranchId(db, d.branch_id);
            const resolvedBranchId = resolvedBranch ? resolvedBranch.branch_id : (session.branchId || null);

            let saved;
            if (isEdit) {
                const custId = Number(d.customer_id);
                if (!Number.isSafeInteger(custId) || custId < 1) throw Object.assign(new Error("INVALID CUSTOMER ID"), { statusCode: 400 });
                const existing = await db.query("SELECT customer_id, branch_id, overall_verification_status, verification_date FROM public.customers WHERE company_id = $1 AND customer_id = $2", [cid, custId]);
                if (!existing.rowCount) throw Object.assign(new Error("CUSTOMER NOT FOUND"), { statusCode: 404 });
                const finalBranchId = d.branch_id !== undefined && d.branch_id !== null && d.branch_id !== ""
                    ? resolvedBranchId
                    : (existing.rows[0].branch_id || resolvedBranchId);

                const shouldStampVerify = overallStatus !== "Pending" && (!existing.rows[0].verification_date || existing.rows[0].overall_verification_status !== overallStatus);
                const r = await db.query(
                    `UPDATE public.customers SET
                        branch_id = $57,
                        customer_name = $3, customer_type = $4, legal_entity_type = $5, trade_name = $6,
                        group_parent_company = $7, customer_status = $8, customer_since = $9, industry_sector = $10,
                        website = $11, customer_category = $12, customer_source = $13,
                        primary_contact_person = $14, designation = $15, mobile_number = $16, alternate_mobile = $17,
                        email_address = $18, alternate_email = $19, landline = $20, whatsapp_number = $21,
                        pin_code = $22, registered_address = $23, same_as_registered = $24, billing_address = $25,
                        state = $26, district = $27, city = $28, country = $29, branch_addresses = $30::jsonb,
                        pan_number = $31, gstin_number = $32, tan_number = $33, cin_llpin_number = $34,
                        udyam_number = $35, iec_number = $36, epfo_number = $37, esic_number = $38,
                        master_agreement_number = $39, kyc_documents = $40::jsonb, bank_details = $41::jsonb,
                        payment_terms = $42, credit_days = $43, credit_limit = $44, default_currency = $45,
                        tds_applicable = $46, tds_section = $47, gst_treatment = $48, default_billing_cycle = $49,
                        turnover_last_2_years = $50, projected_monthly_business = $51,
                        tab_verifications = $52::jsonb, modified_by = $53, modified_at = NOW(),
                        overall_verification_status = $54, verified_by = $55,
                        verification_date = CASE WHEN $56::boolean THEN NOW() WHEN $54 = 'Pending' THEN NULL ELSE verification_date END
                     WHERE company_id = $1 AND customer_id = $2
                     RETURNING *`,
                    [
                        cid, custId,
                        customerName, nullableStr(d.customer_type, 60), nullableStr(d.legal_entity_type, 60), nullableStr(d.trade_name, 250),
                        nullableStr(d.group_parent_company, 250), "Pending Verification", nullableStr(d.customer_since, 20), nullableStr(d.industry_sector, 120),
                        nullableStr(d.website, 250), nullableStr(d.customer_category, 5), nullableStr(d.customer_source, 120),
                        primaryContact, nullableStr(d.designation, 120), mobileNumber, nullableStr(d.alternate_mobile, 30),
                        emailAddress, nullableStr(d.alternate_email, 180), nullableStr(d.landline, 30), nullableStr(d.whatsapp_number, 30),
                        pinCode, nullableStr(d.registered_address, 600), Boolean(d.same_as_registered), nullableStr(d.billing_address, 600),
                        nullableStr(d.state, 100), nullableStr(d.district, 100), nullableStr(d.city, 100), cleanStr(d.country, 80) || "India", JSON.stringify(branchAddresses),
                        nullableStr(kycDocs.pan.docNumber, 20), nullableStr(kycDocs.gstin.docNumber, 20), nullableStr(kycDocs.tan.docNumber, 20), nullableStr(kycDocs.cin_llpin.docNumber, 30),
                        nullableStr(kycDocs.udyam.docNumber, 40), nullableStr(kycDocs.iec.docNumber, 30), nullableStr(kycDocs.epfo.docNumber, 40), nullableStr(kycDocs.esic.docNumber, 40),
                        nullableStr(kycDocs.master_agreement.docNumber, 60), JSON.stringify(kycDocs), JSON.stringify(bankDetails),
                        cleanStr(d.payment_terms, 40) || "Credit", creditDays, creditLimit, cleanStr(d.default_currency, 10) || "INR",
                        Boolean(d.tds_applicable), d.tds_applicable ? nullableStr(d.tds_section, 20) : null, nullableStr(d.gst_treatment, 40), nullableStr(d.default_billing_cycle, 40),
                        turnover2y, projectedMonthly,
                        JSON.stringify(tabVerifications), actorName,
                        overallStatus, nullableStr(verifiedBy, 80), shouldStampVerify,
                        finalBranchId
                    ]
                );
                saved = r.rows[0];
                await db.query(
                    "UPDATE public.cst_customer_verification_checks SET check_status='Not Checked', evidence_summary=NULL, verifier_remark='Customer master data changed; re-verification required.', verified_by=NULL, verified_by_name=NULL, verified_at=NULL, updated_at=NOW() WHERE company_id=$1 AND customer_id=$2",
                    [cid, custId]
                );
                await db.query(
                    "INSERT INTO public.cst_customer_verification_audit(company_id,customer_id,event_type,event_data,actor_user_id,actor_name) VALUES($1,$2,'CUSTOMER_DATA_UPDATED',$3::jsonb,$4,$5)",
                    [cid,custId,JSON.stringify({message:"Customer data edited; previous verification checks reset."}),user.user_id,actorName]
                );
            } else {
                const yr = new Date().getFullYear();
                const nextSeqRes = await db.query(
                    `SELECT COALESCE(MAX(NULLIF((regexp_match(customer_code, '([0-9]+)$'))[1], '')::bigint), 0) + 1 AS next_seq
                     FROM public.customers WHERE company_id = $1 AND customer_code LIKE $2`,
                    [cid, `CST-${yr}-%`]
                );
                const seqNum = Number(nextSeqRes.rows[0]?.next_seq || 1);
                const customerCode = `CST-${yr}-${String(seqNum).padStart(4, "0")}`;
                const r = await db.query(
                    `INSERT INTO public.customers (
                        company_id, branch_id, customer_code,
                        customer_name, customer_type, legal_entity_type, trade_name,
                        group_parent_company, customer_status, customer_since, industry_sector,
                        website, customer_category, customer_source,
                        primary_contact_person, designation, mobile_number, alternate_mobile,
                        email_address, alternate_email, landline, whatsapp_number,
                        pin_code, registered_address, same_as_registered, billing_address,
                        state, district, city, country, branch_addresses,
                        pan_number, gstin_number, tan_number, cin_llpin_number,
                        udyam_number, iec_number, epfo_number, esic_number,
                        master_agreement_number, kyc_documents, bank_details,
                        payment_terms, credit_days, credit_limit, default_currency,
                        tds_applicable, tds_section, gst_treatment, default_billing_cycle,
                        turnover_last_2_years, projected_monthly_business,
                        tab_verifications, created_by, created_at, modified_by, modified_at,
                        overall_verification_status, verified_by, verification_date
                     ) VALUES (
                        $1, $2, $3,
                        $4, $5, $6, $7,
                        $8, $9, $10, $11,
                        $12, $13, $14,
                        $15, $16, $17, $18,
                        $19, $20, $21, $22,
                        $23, $24, $25, $26,
                        $27, $28, $29, $30, $31::jsonb,
                        $32, $33, $34, $35,
                        $36, $37, $38, $39,
                        $40, $41::jsonb, $42::jsonb,
                        $43, $44, $45, $46,
                        $47, $48, $49, $50,
                        $51, $52,
                        $53::jsonb, $54, NOW(), $54, NOW(),
                        $55, $56, CASE WHEN $55 <> 'Pending' THEN NOW() ELSE NULL END
                     ) RETURNING *`,
                    [
                        cid, resolvedBranchId, customerCode,
                        customerName, nullableStr(d.customer_type, 60), nullableStr(d.legal_entity_type, 60), nullableStr(d.trade_name, 250),
                        nullableStr(d.group_parent_company, 250), "Pending Verification", nullableStr(d.customer_since, 20), nullableStr(d.industry_sector, 120),
                        nullableStr(d.website, 250), nullableStr(d.customer_category, 5), nullableStr(d.customer_source, 120),
                        primaryContact, nullableStr(d.designation, 120), mobileNumber, nullableStr(d.alternate_mobile, 30),
                        emailAddress, nullableStr(d.alternate_email, 180), nullableStr(d.landline, 30), nullableStr(d.whatsapp_number, 30),
                        pinCode, nullableStr(d.registered_address, 600), Boolean(d.same_as_registered), nullableStr(d.billing_address, 600),
                        nullableStr(d.state, 100), nullableStr(d.district, 100), nullableStr(d.city, 100), cleanStr(d.country, 80) || "India", JSON.stringify(branchAddresses),
                        nullableStr(kycDocs.pan.docNumber, 20), nullableStr(kycDocs.gstin.docNumber, 20), nullableStr(kycDocs.tan.docNumber, 20), nullableStr(kycDocs.cin_llpin.docNumber, 30),
                        nullableStr(kycDocs.udyam.docNumber, 40), nullableStr(kycDocs.iec.docNumber, 30), nullableStr(kycDocs.epfo.docNumber, 40), nullableStr(kycDocs.esic.docNumber, 40),
                        nullableStr(kycDocs.master_agreement.docNumber, 60), JSON.stringify(kycDocs), JSON.stringify(bankDetails),
                        cleanStr(d.payment_terms, 40) || "Credit", creditDays, creditLimit, cleanStr(d.default_currency, 10) || "INR",
                        Boolean(d.tds_applicable), d.tds_applicable ? nullableStr(d.tds_section, 20) : null, nullableStr(d.gst_treatment, 40), nullableStr(d.default_billing_cycle, 40),
                        turnover2y, projectedMonthly,
                        JSON.stringify(tabVerifications), actorName,
                        overallStatus, nullableStr(verifiedBy, 80)
                    ]
                );
                saved = r.rows[0];
            }
            const makerConfirmed = makerTabs.some(key => tabVerifications[key]);
            const tabStatusJson = Object.fromEntries(makerTabs.map(key => [key, { confirmed:tabVerifications[key], confirmed_by:tabVerifications[key] ? Number(user.user_id) : null, confirmed_at:tabVerifications[key] ? new Date().toISOString() : null }]));
            for (const key of KYC_KEYS) {
                const item = kycDocs[key];
                if (item?.attachment?.dataUrl) item.attachment = await persistCustomerFile(db,{cid,customerId:saved.customer_id,tabKey:"tab4",documentKey:key.toUpperCase(),documentName:key.replace(/_/g," ").toUpperCase(),documentNumber:item.docNumber,attachment:item.attachment,userId:user.user_id,actorName});
            }
            if (bankDetails.cancelledCheque?.dataUrl) bankDetails.cancelledCheque = await persistCustomerFile(db,{cid,customerId:saved.customer_id,tabKey:"tab4",documentKey:"BANK_CANCELLED_CHEQUE",documentName:"Cancelled Cheque",documentNumber:bankDetails.accountNumber,documentType:"BANK",attachment:bankDetails.cancelledCheque,userId:user.user_id,actorName});
            for (const item of kycDocs.otherDocuments || []) {
                if (item.attachment?.dataUrl) item.attachment = await persistCustomerFile(db,{cid,customerId:saved.customer_id,tabKey:"tab4",documentKey:item.documentKey,documentName:item.name,documentType:item.documentType,documentNumber:item.documentNumber,attachment:item.attachment,userId:user.user_id,actorName});
            }
            await db.query("UPDATE public.customers SET kyc_documents=$3::jsonb,bank_details=$4::jsonb,created_by_user_id=CASE WHEN $8 THEN created_by_user_id ELSE COALESCE(created_by_user_id,$5) END,maker_checked_by=CASE WHEN $6 THEN $5 ELSE maker_checked_by END,maker_checked_at=CASE WHEN $6 THEN NOW() ELSE maker_checked_at END,tab_verification_status=$7::jsonb,verified_by_user_id=NULL,verified_at=NULL WHERE company_id=$1 AND customer_id=$2",[cid,saved.customer_id,JSON.stringify(kycDocs),JSON.stringify(bankDetails),user.user_id,makerConfirmed,JSON.stringify(tabStatusJson),isEdit]);
            const autoVerifyDefs=[["AUTO_CONTACT_PERSON","Contact Person · Auto-Verified on Entry"],["AUTO_MOBILE","Mobile · Auto-Verified on Entry"],["AUTO_EMAIL","Email · Auto-Verified on Entry"],["AUTO_CUSTOMER_SOURCE","Customer Source · Auto-Verified on Entry"],["AUTO_CREDIT_TERMS","Credit Terms · Auto-Verified on Entry"]];
            for(const [key,label] of autoVerifyDefs) await db.query(
                `INSERT INTO public.cst_customer_verification_checks(company_id,customer_id,check_key,check_label,required,check_status)
                 VALUES($1,$2,$3,$4,FALSE,'Verified') ON CONFLICT(company_id,customer_id,check_key) DO UPDATE SET
                 required=FALSE,check_label=EXCLUDED.check_label,check_status='Verified',verified_by=NULL,verified_by_name='SYSTEM',verified_at=NOW(),updated_at=NOW()`,
                [cid,saved.customer_id,key,label]
            );
            const joined = await db.query(
                `SELECT c.*, b.branch_code, b.branch_name, b.city AS branch_city, b.state AS branch_state, b.is_default AS branch_is_default, b.is_active AS branch_is_active
                 FROM public.customers c
                 LEFT JOIN public.branch_master b ON b.company_id = c.company_id AND b.branch_id = c.branch_id
                 WHERE c.company_id = $1 AND c.customer_id = $2`,
                [cid, saved.customer_id]
            );
            await db.query("COMMIT");
            const companyContext = await fetchCompanyContext(pool, cid);
            return sendJson(res, isEdit ? 200 : 201, { success: true, customer: enrichCustomerRow(joined.rows[0] || saved), companyContext });
        } catch (err) {
            try { await db.query("ROLLBACK"); } catch {}
            return deny(res, err.statusCode || 500, err.statusCode ? err.message : (err.message || "CUSTOMER SAVE FAILED"));
        } finally {
            db.release();
        }
    }


    // -----------------------------------------
    // CST-01: INDEPENDENT CUSTOMER VERIFICATION WORKFLOW
    // -----------------------------------------
    const cstVerificationMatch = urlPath.match(/^\/api\/cst\/customers\/(\d+)\/verification$/);
    if (req.method === "GET" && cstVerificationMatch) {
        if (!await canDo("MST_CUSTOMER", "VIEW")) return deny(res, 403, "CUSTOMER VIEW ACCESS DENIED");
        const customerId = Number(cstVerificationMatch[1]);
        const customerResult = await pool.query(
            "SELECT * FROM public.customers WHERE company_id=$1 AND customer_id=$2",
            [cid, customerId]
        );
        if (!customerResult.rowCount) return deny(res, 404, "CUSTOMER NOT FOUND");
        const customer = customerResult.rows[0];
        const kyc = customer.kyc_documents && typeof customer.kyc_documents === "object" ? customer.kyc_documents : {};
        const bank = customer.bank_details && typeof customer.bank_details === "object" ? customer.bank_details : {};
        const makerStatus = customer.tab_verification_status && typeof customer.tab_verification_status === "object" ? customer.tab_verification_status : {};
        const makerConfirmed = tab => Boolean(makerStatus[tab]?.confirmed ?? customer.tab_verifications?.[tab]);
        const onlyFilled = value => Object.fromEntries(Object.entries(value).filter(([key,item]) => item !== null && item !== undefined && !(typeof item === "string" && item.trim() === "")));
        const contactSummary=onlyFilled({primary_contact_person:customer.primary_contact_person,mobile_number:customer.mobile_number,email_address:customer.email_address,designation:customer.designation,alternate_mobile:customer.alternate_mobile,alternate_email:customer.alternate_email,landline:customer.landline,whatsapp_number:customer.whatsapp_number});
        const addressSummary=onlyFilled({registered_address:customer.registered_address,city:customer.city,district:customer.district,state:customer.state,pin_code:customer.pin_code,country:customer.country,billing_address:customer.billing_address,branch_addresses:Array.isArray(customer.branch_addresses)?customer.branch_addresses:[]});
        const creditSummary=onlyFilled({payment_terms:customer.payment_terms,credit_days:customer.credit_days,credit_limit:customer.credit_limit,default_currency:customer.default_currency,tds_applicable:customer.tds_applicable,tds_section:customer.tds_section,gst_treatment:customer.gst_treatment,default_billing_cycle:customer.default_billing_cycle,turnover_last_2_years:customer.turnover_last_2_years,projected_monthly_business:customer.projected_monthly_business});
        const kycSummary=Object.fromEntries(Object.entries(kyc).filter(([key,item])=>key!=="otherDocuments"&&item?.applicable).map(([key,item])=>[key,onlyFilled({document_number:item.docNumber,file_name:item.attachment?.name,file_url:item.attachment?.fileUrl})]));
        const bankSummary=bank.applicable?onlyFilled({bank_name:bank.bankName,account_number:bank.accountNumber,account_type:bank.accountType,ifsc_code:bank.ifscCode,rtgs_neft_code:bank.rtgsNeftCode,cancelled_cheque:bank.cancelledCheque?.name}):{};
        const customDocSummary=(kyc.otherDocuments||[]).filter(item=>item?.name).map(item=>onlyFilled({name:item.name,document_type:item.documentType,document_number:item.documentNumber,file_name:item.attachment?.name}));
        const tab4Summary={documents:kycSummary,bank:bankSummary,otherDocuments:customDocSummary};
        const addressValue=[customer.registered_address,customer.city,customer.district,customer.state,customer.pin_code,customer.country].filter(Boolean).join(", ");
        const docDefs = [
            ["TAB1_BASIC_IDENTITY","01 · Basic Identity",makerConfirmed("tab1")&&Boolean(customer.customer_name),JSON.stringify(onlyFilled({customer_name:customer.customer_name,trade_name:customer.trade_name,customer_type:customer.customer_type,legal_entity_type:customer.legal_entity_type,industry_sector:customer.industry_sector,website:customer.website,customer_category:customer.customer_category,customer_source:customer.customer_source}))],
            ["TAB2_CONTACT_DETAILS","02 · Contact Details",makerConfirmed("tab2")&&Object.keys(contactSummary).length>0,JSON.stringify(contactSummary)],
            ["TAB3_ADDRESS_LOCATIONS","03 · Address & Locations",makerConfirmed("tab3")&&Object.keys(addressSummary).length>0,JSON.stringify(addressSummary)],
            ["TAB4_STATUTORY_KYC_BANK","04 · Statutory KYC & Bank Details",makerConfirmed("tab4")&&(Object.keys(kycSummary).length>0||Object.keys(bankSummary).length>0||customDocSummary.length>0),JSON.stringify(tab4Summary)],
            ["TAB5_CREDIT_TERMS","05 · Credit & Financial Terms",makerConfirmed("tab5")&&Object.keys(creditSummary).length>0,JSON.stringify(creditSummary)],
            ["CUSTOMER_NAME","Customer legal name",makerConfirmed("tab1")&&Boolean(customer.customer_name),customer.customer_name||""],
            ["REGISTERED_ADDRESS","Registered address",makerConfirmed("tab3")&&Boolean(addressValue),addressValue],
            ["PAN_DOCUMENT","PAN",makerConfirmed("tab4")&&!!kyc.pan?.applicable,kyc.pan?.docNumber||customer.pan_number||""],
            ["GSTIN_DOCUMENT","GSTIN",makerConfirmed("tab4")&&!!kyc.gstin?.applicable,kyc.gstin?.docNumber||customer.gstin_number||""],
            ["TAN_DOCUMENT","TAN",makerConfirmed("tab4")&&!!kyc.tan?.applicable,kyc.tan?.docNumber||customer.tan_number||""],
            ["CIN_LLPIN_DOCUMENT","CIN / LLPIN",makerConfirmed("tab4")&&!!kyc.cin_llpin?.applicable,kyc.cin_llpin?.docNumber||customer.cin_llpin_number||""],
            ["ADDRESS_PROOF_DOCUMENT","Address Proof",makerConfirmed("tab4")&&!!kyc.address_proof?.applicable,kyc.address_proof?.docNumber||""],
            ["UDYAM_DOCUMENT","Udyam Registration",makerConfirmed("tab4")&&!!kyc.udyam?.applicable,kyc.udyam?.docNumber||customer.udyam_number||""],
            ["BANK_CANCELLED_CHEQUE","Bank cancelled cheque",makerConfirmed("tab4")&&!!bank.applicable,[bank.bankName,bank.accountNumber,bank.ifscCode].filter(Boolean).join(" · ")]
        ];
        for (const [index,item] of (kyc.otherDocuments || []).entries()) {
            if (makerConfirmed("tab4") && item?.name) docDefs.push(["OTHER_DOCUMENT_"+(index+1),item.name,true,item.documentNumber || ""]);
        }
        await pool.query(
            "UPDATE public.cst_customer_verification_checks SET required=FALSE WHERE company_id=$1 AND customer_id=$2 AND (check_key IN ('TAB1_BASIC_IDENTITY','TAB2_CONTACT_DETAILS','TAB3_ADDRESS_LOCATIONS','TAB4_STATUTORY_KYC_BANK','TAB5_CREDIT_TERMS','CUSTOMER_NAME','REGISTERED_ADDRESS','CONTACT_PERSON','PRIMARY_CONTACT_DETAILS','PRIMARY_CONTACT','CONTACT_DETAILS','PAN_DOCUMENT','GSTIN_DOCUMENT','CIN_LLPIN_DOCUMENT','UDYAM_DOCUMENT','TAN_DOCUMENT','ADDRESS_PROOF_DOCUMENT','IEC_DOCUMENT','EPFO_DOCUMENT','ESIC_DOCUMENT','MASTER_AGREEMENT_DOCUMENT','BANK_DETAILS','BANK_CANCELLED_CHEQUE') OR check_key LIKE 'OTHER_DOCUMENT_%')",
            [cid,customerId]
        );
        for (const [key,label,required,enteredValue] of docDefs) {
            if(!required) continue;
            await pool.query(
                `INSERT INTO public.cst_customer_verification_checks(company_id,customer_id,check_key,check_label,required,evidence_summary)
                 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(company_id,customer_id,check_key) DO UPDATE SET
                 check_label=EXCLUDED.check_label,required=EXCLUDED.required,evidence_summary=EXCLUDED.evidence_summary,
                 check_status='Not Checked',verifier_remark=NULL,verified_by=NULL,verified_by_name=NULL,verified_by_user_id=NULL,verified_at=NULL,updated_at=NOW()`,
                [cid,customerId,key,label,required,enteredValue]
            );
        }
        const autoDefs=[["AUTO_CONTACT_PERSON","Contact Person · Auto-Verified on Entry"],["AUTO_MOBILE","Mobile · Auto-Verified on Entry"],["AUTO_EMAIL","Email · Auto-Verified on Entry"],["AUTO_CUSTOMER_SOURCE","Customer Source · Auto-Verified on Entry"],["AUTO_CREDIT_TERMS","Credit Terms · Auto-Verified on Entry"]];
        for(const [key,label] of autoDefs) await pool.query(
            `INSERT INTO public.cst_customer_verification_checks(company_id,customer_id,check_key,check_label,required,check_status)
             VALUES($1,$2,$3,$4,FALSE,'Verified') ON CONFLICT(company_id,customer_id,check_key) DO UPDATE SET required=FALSE,check_label=EXCLUDED.check_label,check_status='Verified'`,
            [cid,customerId,key,label]
        );
        const [checks, requests, decisions, audit] = await Promise.all([
            pool.query("SELECT * FROM public.cst_customer_verification_checks WHERE company_id=$1 AND customer_id=$2 ORDER BY check_id", [cid, customerId]),
            pool.query("SELECT * FROM public.cst_customer_document_requests WHERE company_id=$1 AND customer_id=$2 ORDER BY request_id DESC", [cid, customerId]),
            pool.query("SELECT * FROM public.cst_customer_verification_decisions WHERE company_id=$1 AND customer_id=$2 ORDER BY decision_id DESC LIMIT 20", [cid, customerId]),
            pool.query("SELECT * FROM public.cst_customer_verification_audit WHERE company_id=$1 AND customer_id=$2 ORDER BY audit_id DESC LIMIT 100", [cid, customerId])
        ]);
        const documentCheckKeys = new Set(["TAB1_BASIC_IDENTITY","TAB2_CONTACT_DETAILS","TAB3_ADDRESS_LOCATIONS","TAB4_STATUTORY_KYC_BANK","TAB5_CREDIT_TERMS","CUSTOMER_NAME","REGISTERED_ADDRESS","PAN_DOCUMENT","GSTIN_DOCUMENT","TAN_DOCUMENT","CIN_LLPIN_DOCUMENT","ADDRESS_PROOF_DOCUMENT","UDYAM_DOCUMENT","BANK_CANCELLED_CHEQUE"]);
        const requiredChecks = checks.rows.filter(x => x.required && (documentCheckKeys.has(String(x.check_key||"").toUpperCase()) || String(x.check_key||"").startsWith("CUSTOM_REQUEST_") || String(x.check_key||"").startsWith("OTHER_DOCUMENT_")));
        const checkedCount = requiredChecks.filter(x => x.check_status !== "Not Checked").length;
        const verifiedCount = requiredChecks.filter(x => x.check_status === "Verified").length;
        const percent = requiredChecks.length ? Math.round((verifiedCount / requiredChecks.length) * 100) : 0;
        return sendJson(res, 200, {
            success: true, customer, is_super_admin: Boolean(user.is_super_admin),
            progress: { total: requiredChecks.length, checked: verifiedCount, verified: verifiedCount, attempted: checkedCount, percent, remaining: requiredChecks.length - verifiedCount },
            checks: checks.rows, documentRequests: requests.rows, decisions: decisions.rows, audit: audit.rows
        });
    }

    if (req.method === "POST" && urlPath === "/api/cst/customers/verification/check") {
        if (!await canDo("MST_CUSTOMER", "EDIT")) return deny(res, 403, "CUSTOMER VERIFICATION ACCESS DENIED");
        const d = await readBody(req, 32 * 1024);
        const customerId = Number(d?.customer_id);
        const key = cleanStr(d?.check_key, 80).toUpperCase();
        const label = cleanStr(d?.check_label, 160);
        const allowed = new Set(["Not Checked","Verified","Rejected","Correction Required","Unable to Verify","Not Applicable"]);
        const checkStatus = allowed.has(d?.check_status) ? d.check_status : "";
        const remark = cleanStr(d?.verifier_remark, 2000);
        const evidence = cleanStr(d?.evidence_summary, 1000);
        const validCheckKeys=new Set(["TAB1_BASIC_IDENTITY","TAB2_CONTACT_DETAILS","TAB3_ADDRESS_LOCATIONS","TAB4_STATUTORY_KYC_BANK","TAB5_CREDIT_TERMS","CUSTOMER_NAME","REGISTERED_ADDRESS","PAN_DOCUMENT","GSTIN_DOCUMENT","TAN_DOCUMENT","CIN_LLPIN_DOCUMENT","ADDRESS_PROOF_DOCUMENT","UDYAM_DOCUMENT","BANK_CANCELLED_CHEQUE"]);
        if (!Number.isSafeInteger(customerId) || customerId < 1 || !key || !label || !checkStatus || (!validCheckKeys.has(key)&&!/^CUSTOM_REQUEST_\d+$/.test(key)&&!key.startsWith("OTHER_DOCUMENT_"))) return deny(res,400,"CUSTOMER, VALID DOCUMENT CHECK AND STATUS REQUIRED");
        if (checkStatus === "Rejected" && !remark) return deny(res,400,"VERIFIER REMARK IS REQUIRED WHEN A DOCUMENT DOES NOT MATCH");
        if (checkStatus === "Verified" && !evidence) return deny(res,400,"ENTERED VALUE / EVIDENCE REFERENCE IS REQUIRED BEFORE MATCHING");
        const customerResult = await pool.query("SELECT customer_id,created_by,created_by_user_id,kyc_documents,bank_details FROM public.customers WHERE company_id=$1 AND customer_id=$2", [cid, customerId]);
        if (!customerResult.rowCount) return deny(res, 404, "CUSTOMER NOT FOUND");
        const customerRow=customerResult.rows[0];
        const creator = cleanStr(customerRow.created_by, 120).toLowerCase();
        const actorKeys = [cleanStr(user.username,120), cleanStr(user.full_name,120)].filter(Boolean).map(x => x.toLowerCase());
        const isEntryCreator = (Number(customerRow.created_by_user_id) > 0 && Number(customerRow.created_by_user_id) === Number(user.user_id)) || (creator && actorKeys.includes(creator));
        if (isEntryCreator && !user.is_super_admin) return deny(res, 403, "ENTRY CREATOR CANNOT VERIFY THEIR OWN CUSTOMER ENTRY");
        if(checkStatus==="Verified" && !user.is_super_admin){
        const k=customerRow.kyc_documents&&typeof customerRow.kyc_documents==="object"?customerRow.kyc_documents:{};
            const bank=customerRow.bank_details&&typeof customerRow.bank_details==="object"?customerRow.bank_details:{};
            const hasFile = x => !!(x && typeof x === "object" && (Number(x.fileId || x.id) > 0 || Boolean(x.fileUrl) || Boolean(x.dataUrl)));
            const requiredFileByKey={
                PAN_DOCUMENT:hasFile(k.pan?.attachment)&&Boolean(k.pan?.docNumber),
                GSTIN_DOCUMENT:hasFile(k.gstin?.attachment)&&Boolean(k.gstin?.docNumber),
                TAN_DOCUMENT:hasFile(k.tan?.attachment)&&Boolean(k.tan?.docNumber),
                ADDRESS_PROOF_DOCUMENT:hasFile(k.address_proof?.attachment)&&Boolean(k.address_proof?.docNumber),
                CIN_LLPIN_DOCUMENT:hasFile(k.cin_llpin?.attachment)&&Boolean(k.cin_llpin?.docNumber),
                UDYAM_DOCUMENT:hasFile(k.udyam?.attachment)&&Boolean(k.udyam?.docNumber),
                BANK_CANCELLED_CHEQUE:hasFile(bank.cancelledCheque)
            };
            if(key==="CUSTOMER_NAME"&&!([k.pan?.attachment,k.gstin?.attachment,k.cin_llpin?.attachment].some(hasFile))) return deny(res,409,"LEGAL NAME CANNOT BE MATCHED UNTIL A SUPPORTING KYC DOCUMENT IS UPLOADED");
            if(key==="REGISTERED_ADDRESS"&&!hasFile(k.address_proof?.attachment)) return deny(res,409,"REGISTERED ADDRESS CANNOT BE MATCHED UNTIL ADDRESS PROOF IS UPLOADED");
            if(Object.prototype.hasOwnProperty.call(requiredFileByKey,key)&&!requiredFileByKey[key]) return deny(res,409,"DOCUMENT NUMBER AND FILE ATTACHMENT ARE REQUIRED BEFORE MATCHING THIS CHECK");
            if(key.startsWith("OTHER_DOCUMENT_")){
                const otherFile=await pool.query("SELECT document_id FROM public.cst_customer_documents WHERE company_id=$1 AND customer_id=$2 AND document_key=$3 AND is_active=TRUE ORDER BY document_id DESC LIMIT 1",[cid,customerId,key]);
                if(!otherFile.rowCount) return deny(res,409,"UPLOAD THE CUSTOM DOCUMENT BEFORE VERIFYING IT");
            }
            if(key.startsWith("CUSTOM_REQUEST_")){
                const requestId=Number(key.slice("CUSTOM_REQUEST_".length));
                const reqFile=await pool.query("SELECT attachment FROM public.cst_customer_document_requests WHERE company_id=$1 AND customer_id=$2 AND request_id=$3",[cid,customerId,requestId]);
                if(!reqFile.rowCount||!hasFile(reqFile.rows[0].attachment)) return deny(res,409,"UPLOAD THE REQUESTED DOCUMENT BEFORE MATCHING THIS CHECK");
            }
        }
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const saved = await client.query(
                `INSERT INTO public.cst_customer_verification_checks
                 (company_id,customer_id,check_key,check_label,check_status,evidence_summary,verifier_remark,verified_by,verified_by_name,verified_at,updated_at,tab_key,verified_by_user_id)
                 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $5='Not Checked' THEN NULL ELSE NOW() END,NOW(),$10,$11)
                 ON CONFLICT(company_id,customer_id,check_key) DO UPDATE SET
                   check_label=EXCLUDED.check_label,check_status=EXCLUDED.check_status,
                   evidence_summary=EXCLUDED.evidence_summary,verifier_remark=EXCLUDED.verifier_remark,
                   verified_by=CASE WHEN EXCLUDED.check_status='Not Checked' THEN NULL ELSE EXCLUDED.verified_by END,
                   verified_by_name=CASE WHEN EXCLUDED.check_status='Not Checked' THEN NULL ELSE EXCLUDED.verified_by_name END,
                   verified_at=CASE WHEN EXCLUDED.check_status='Not Checked' THEN NULL ELSE NOW() END,
                   verified_by_user_id=CASE WHEN EXCLUDED.check_status='Not Checked' THEN NULL ELSE EXCLUDED.verified_by_user_id END,tab_key=EXCLUDED.tab_key,updated_at=NOW()
                 RETURNING * `,
                [cid,customerId,key,label,checkStatus,evidence||null,remark||null,user.user_id,actorName,key.startsWith("TAB1")||key==="CUSTOMER_NAME"?"tab1":key.startsWith("TAB2")?"tab2":key.startsWith("TAB3")||key==="REGISTERED_ADDRESS"?"tab3":key.startsWith("TAB5")?"tab5":"tab4",user.user_id]
            );
            await client.query(
                "INSERT INTO public.cst_customer_verification_audit(company_id,customer_id,event_type,event_data,actor_user_id,actor_name) VALUES($1,$2,'CHECK_UPDATED',$3::jsonb,$4,$5)",
                [cid,customerId,JSON.stringify({check_key:key,check_label:label,check_status:checkStatus,evidence_summary:evidence,verifier_remark:remark}),user.user_id,actorName]
            );
            const summary = await client.query(
                "SELECT COUNT(*) FILTER (WHERE required)::int AS total, COUNT(*) FILTER (WHERE required AND check_status <> 'Not Checked')::int AS checked, COUNT(*) FILTER (WHERE required AND check_status='Verified')::int AS verified, COUNT(*) FILTER (WHERE required AND check_status IN ('Rejected','Correction Required'))::int AS rejected FROM public.cst_customer_verification_checks WHERE company_id=$1 AND customer_id=$2",
                [cid,customerId]
            );
            const p=summary.rows[0];
            const requestState=await client.query(
                "SELECT (SELECT COUNT(*) FROM public.cst_customer_document_requests WHERE company_id=$1 AND customer_id=$2 AND is_mandatory AND request_status IN ('Requested','Not Provided'))::int + (SELECT COUNT(*) FROM public.cst_customer_verification_checks WHERE company_id=$1 AND customer_id=$2 AND required=TRUE AND check_key LIKE 'CUSTOM_REQUEST_%' AND check_status<>'Verified')::int AS open_mandatory",
                [cid,customerId]
            );
            const hasPendingMandatoryRequest=Number(requestState.rows[0]?.open_mandatory||0)>0;
            const overall = hasPendingMandatoryRequest ? "Pending Documents" : (Number(p.rejected)>0 ? "Correction Required" : "Pending");
            await client.query("UPDATE public.customers SET overall_verification_status=$3,customer_status=CASE WHEN $3='Correction Required' THEN 'Inactive' ELSE customer_status END,verified_by=NULL,verified_by_user_id=NULL,verified_at=NULL,verification_date=NULL WHERE company_id=$1 AND customer_id=$2",[cid,customerId,overall]);
            const verifiedTabKey=key.startsWith("TAB1")||key==="CUSTOMER_NAME"?"tab1":key.startsWith("TAB2")?"tab2":key.startsWith("TAB3")||key==="REGISTERED_ADDRESS"?"tab3":key.startsWith("TAB5")?"tab5":"tab4";
            await client.query("UPDATE public.customers SET tab_verification_status=jsonb_set(COALESCE(tab_verification_status,'{}'::jsonb),ARRAY[$3::text],COALESCE(tab_verification_status-> $3,'{}'::jsonb) || jsonb_build_object('verification_status',$4,'verified_by_user_id',$5,'verified_at',CASE WHEN $4='Not Checked' THEN NULL ELSE NOW() END),TRUE) WHERE company_id=$1 AND customer_id=$2",[cid,customerId,verifiedTabKey,checkStatus,user.user_id]);
            const documentKeyByCheck={PAN_DOCUMENT:"PAN",GSTIN_DOCUMENT:"GSTIN",TAN_DOCUMENT:"TAN",CIN_LLPIN_DOCUMENT:"CIN_LLPIN",ADDRESS_PROOF_DOCUMENT:"ADDRESS_PROOF",UDYAM_DOCUMENT:"UDYAM",BANK_CANCELLED_CHEQUE:"BANK_CANCELLED_CHEQUE"};
            if(key.startsWith("OTHER_DOCUMENT_")) documentKeyByCheck[key]=key;
            if(documentKeyByCheck[key]) await client.query("UPDATE public.cst_customer_documents SET verification_status=$4,verified_by=$5,verified_by_name=$6,verified_at=CASE WHEN $4='Pending' THEN NULL ELSE NOW() END,verifier_remark=$7 WHERE company_id=$1 AND customer_id=$2 AND document_key=$3 AND is_active=TRUE AND document_id=(SELECT MAX(document_id) FROM public.cst_customer_documents WHERE company_id=$1 AND customer_id=$2 AND document_key=$3)",[cid,customerId,documentKeyByCheck[key],checkStatus==="Verified"?"Verified":checkStatus==="Rejected"?"Rejected":"Pending",user.user_id,actorName,remark||null]);
            if(key.startsWith("CUSTOM_REQUEST_")){
                const requestId=Number(key.slice("CUSTOM_REQUEST_".length));
                await client.query("UPDATE public.cst_customer_documents SET verification_status=$4,verified_by=$5,verified_by_name=$6,verified_at=CASE WHEN $4='Pending' THEN NULL ELSE NOW() END,verifier_remark=$7 WHERE company_id=$1 AND customer_id=$2 AND request_id=$3 AND document_id=(SELECT MAX(document_id) FROM public.cst_customer_documents WHERE company_id=$1 AND customer_id=$2 AND request_id=$3)",[cid,customerId,requestId,checkStatus==="Verified"?"Verified":checkStatus==="Rejected"?"Rejected":"Pending",user.user_id,actorName,remark||null]);
                if(checkStatus==="Rejected"||checkStatus==="Correction Required") await client.query("UPDATE public.cst_customer_document_requests SET request_status='Rejected',response_note=$4,resolved_by=$5,resolved_by_name=$6,resolved_at=NOW(),updated_at=NOW() WHERE company_id=$1 AND customer_id=$2 AND request_id=$3",[cid,customerId,requestId,remark||"Document requires correction.",user.user_id,actorName]);
            }
            await client.query("COMMIT");
            return sendJson(res,200,{success:true,check:saved.rows[0],overall_verification_status:overall,progress:{total:Number(p.total),checked:Number(p.verified),verified:Number(p.verified),attempted:Number(p.checked),percent:Number(p.total)?Math.round(Number(p.verified)*100/Number(p.total)):0,remaining:Number(p.total)-Number(p.verified)}});
        } catch(err) {
            try { await client.query("ROLLBACK"); } catch {}
            return deny(res,err.statusCode||500,err.message||"VERIFICATION CHECK SAVE FAILED");
        } finally { client.release(); }
    }

    if (req.method === "POST" && urlPath === "/api/cst/customers/verification/document-request") {
        if (!await canDo("MST_CUSTOMER", "EDIT")) return deny(res,403,"CUSTOMER VERIFICATION ACCESS DENIED");
        const d=await readBody(req,2*1024*1024), customerId=Number(d?.customer_id);
        const category=cleanStr(d?.document_category,100), documentName=cleanStr(d?.document_name,180), reason=cleanStr(d?.request_reason,2000);
        const isMandatory=d?.is_mandatory !== false;
        if(!Number.isSafeInteger(customerId)||customerId<1||!category||!documentName||!reason) return deny(res,400,"CUSTOMER, DOCUMENT CATEGORY, DOCUMENT NAME AND REASON REQUIRED");
        const c=await pool.query("SELECT customer_id FROM public.customers WHERE company_id=$1 AND customer_id=$2",[cid,customerId]);
        if(!c.rowCount) return deny(res,404,"CUSTOMER NOT FOUND");
        const client=await pool.connect();
        try {
            await client.query("BEGIN");
            const saved=await client.query(
                "INSERT INTO public.cst_customer_document_requests(company_id,customer_id,document_category,document_name,request_reason,is_mandatory,requested_by,requested_by_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
                [cid,customerId,category,documentName,reason,isMandatory,user.user_id,actorName]
            );
            await client.query("INSERT INTO public.cst_customer_verification_checks(company_id,customer_id,check_key,check_label,required) VALUES($1,$2,$3,$4,$5) ON CONFLICT(company_id,customer_id,check_key) DO NOTHING",
                [cid,customerId,"CUSTOM_REQUEST_"+saved.rows[0].request_id,documentName,isMandatory]);
            await client.query("UPDATE public.customers SET overall_verification_status='Pending Documents',customer_status='Inactive',verified_by=NULL,verification_date=NULL WHERE company_id=$1 AND customer_id=$2",[cid,customerId]);
            await client.query("INSERT INTO public.cst_customer_verification_audit(company_id,customer_id,event_type,event_data,actor_user_id,actor_name) VALUES($1,$2,'DOCUMENT_REQUESTED',$3::jsonb,$4,$5)",[cid,customerId,JSON.stringify({request_id:saved.rows[0].request_id,document_category:category,document_name:documentName,request_reason:reason,notification_status:"CUSTOMER_DOCUMENTS_REQUIRED"}),user.user_id,actorName]);
            await client.query("COMMIT");
            return sendJson(res,201,{success:true,documentRequest:saved.rows[0]});
        } catch(err) { try{await client.query("ROLLBACK");}catch{} return deny(res,500,err.message||"DOCUMENT REQUEST FAILED"); }
        finally { client.release(); }
    }

    if (req.method === "POST" && urlPath === "/api/cst/customers/verification/document-request/update") {
        if (!await canDo("MST_CUSTOMER", "EDIT")) return deny(res,403,"CUSTOMER VERIFICATION ACCESS DENIED");
        const d=await readBody(req,2*1024*1024), requestId=Number(d?.request_id);
        const nextStatus=cleanStr(d?.request_status,40), responseNote=cleanStr(d?.response_note,2000);
        const attachment=sanitizeAttachment(d?.attachment);
        if(!Number.isSafeInteger(requestId)||requestId<1||!["Received","Not Provided","Accepted Exception","Rejected"].includes(nextStatus)) return deny(res,400,"INVALID DOCUMENT REQUEST UPDATE");
        if(["Not Provided","Accepted Exception","Rejected"].includes(nextStatus)&&!responseNote) return deny(res,400,"RESPONSE NOTE REQUIRED");
        if(nextStatus==="Accepted Exception" && !user.is_super_admin) return deny(res,403,"ACCEPTING A MISSING DOCUMENT AS AN EXCEPTION REQUIRES SENIOR ADMIN AUTHORIZATION");
        const customerId=Number(d.customer_id);
        if(!Number.isSafeInteger(customerId)||customerId<1) return deny(res,400,"INVALID CUSTOMER ID");
        const requestRow=await pool.query("SELECT document_category,document_name,document_type,attachment,uploaded_document_id FROM public.cst_customer_document_requests WHERE company_id=$1 AND customer_id=$2 AND request_id=$3",[cid,customerId,requestId]);
        if(!requestRow.rowCount) return deny(res,404,"DOCUMENT REQUEST NOT FOUND");
        if(nextStatus==="Received"&&!attachment&&!requestRow.rows[0].uploaded_document_id&&!requestRow.rows[0].attachment?.fileId&&!requestRow.rows[0].attachment?.dataUrl) return deny(res,400,"UPLOAD THE REQUESTED DOCUMENT BEFORE MARKING IT RECEIVED");
        let savedAttachment=attachment;
        let uploadedDocumentId=requestRow.rows[0].uploaded_document_id||null;
        if(attachment?.dataUrl){
            savedAttachment=await persistCustomerFile(pool,{cid,customerId,tabKey:"tab4",documentKey:"CUSTOM_REQUEST_"+requestId,documentName:requestRow.rows[0].document_name,documentType:requestRow.rows[0].document_type||requestRow.rows[0].document_category,attachment,userId:user.user_id,actorName,requestId});
            uploadedDocumentId=savedAttachment.fileId;
        }
        const r=await pool.query(
            "UPDATE public.cst_customer_document_requests SET request_status=$4,response_note=$5,attachment=COALESCE($8::jsonb,attachment),uploaded_document_id=COALESCE($9,uploaded_document_id),resolved_by=$6,resolved_by_name=$7,resolved_at=NOW(),updated_at=NOW() WHERE company_id=$1 AND customer_id=$2 AND request_id=$3 RETURNING *",
            [cid,customerId,requestId,nextStatus,responseNote||null,user.user_id,actorName,savedAttachment?JSON.stringify(savedAttachment):null,uploadedDocumentId]
        );
        if(!r.rowCount) return deny(res,404,"DOCUMENT REQUEST NOT FOUND");
        if(nextStatus==="Received"){
            await pool.query("UPDATE public.cst_customer_verification_checks SET check_status='Not Checked',verifier_remark=NULL,verified_by=NULL,verified_by_name=NULL,verified_by_user_id=NULL,verified_at=NULL,updated_at=NOW() WHERE company_id=$1 AND customer_id=$2 AND check_key=$3",[cid,customerId,"CUSTOM_REQUEST_"+requestId]);
        }
        await pool.query("INSERT INTO public.cst_customer_verification_audit(company_id,customer_id,event_type,event_data,actor_user_id,actor_name) VALUES($1,$2,'DOCUMENT_REQUEST_UPDATED',$3::jsonb,$4,$5)",[cid,customerId,JSON.stringify({request_id:requestId,request_status:nextStatus,response_note:responseNote}),user.user_id,actorName]);
        return sendJson(res,200,{success:true,documentRequest:r.rows[0]});
    }

    if (req.method === "POST" && urlPath === "/api/cst/customers/verification/decision") {
        if (!await canDo("MST_CUSTOMER", "EDIT")) return deny(res, 403, "CUSTOMER VERIFICATION ACCESS DENIED");
        const d = await readBody(req, 2 * 1024 * 1024);
        const customerId = Number(d?.customer_id);
        const decision = cleanStr(d?.decision_status, 40);
        const reason = cleanStr(d?.decision_reason, 2000);
        const overrideRemark = cleanStr(d?.override_remark, 2000);
        let overrideAttachment = sanitizeAttachment(d?.override_attachment);
        if (!Number.isSafeInteger(customerId) || customerId < 1 || !["Approved", "Hold", "Rejected", "Approved with Exception"].includes(decision)) {
            return deny(res, 400, "VALID CUSTOMER AND FINAL DECISION REQUIRED");
        }
        if (["Hold", "Rejected"].includes(decision) && !reason) return deny(res,400,"DECISION REASON IS REQUIRED FOR HOLD OR REJECT");
        if (decision === "Approved with Exception" && (!overrideRemark || !overrideAttachment?.dataUrl)) return deny(res,400,"MANAGEMENT OVERRIDE REQUIRES DECLARATION ATTACHMENT AND OVERRIDE REMARK");
        if (decision === "Approved with Exception" && !user.is_super_admin) {
            return deny(res, 403, "EXCEPTION APPROVAL REQUIRES SENIOR ADMIN AUTHORIZATION");
        }
        const c = await pool.query(
            "SELECT customer_id, created_by, created_by_user_id FROM public.customers WHERE company_id=$1 AND customer_id=$2",
            [cid, customerId]
        );
        if (!c.rowCount) return deny(res, 404, "CUSTOMER NOT FOUND");
        const creator = cleanStr(c.rows[0].created_by, 120).toLowerCase();
        const actorKeys = [cleanStr(user.username,120), cleanStr(user.full_name,120)].filter(Boolean).map(x => x.toLowerCase());
        const isEntryCreator = (Number(c.rows[0].created_by_user_id) > 0 && Number(c.rows[0].created_by_user_id) === Number(user.user_id)) || (creator && actorKeys.includes(creator));
        if (isEntryCreator && !user.is_super_admin) return deny(res, 403, "ENTRY CREATOR CANNOT APPROVE THEIR OWN CUSTOMER ENTRY");

        const checks = await pool.query(
            "SELECT check_status FROM public.cst_customer_verification_checks WHERE company_id=$1 AND customer_id=$2 AND required=TRUE",
            [cid, customerId]
        );
        const allApproved = checks.rowCount > 0 && checks.rows.every(x => x.check_status === "Verified");
        const rejectedChecks = checks.rows.some(x => x.check_status === "Rejected");
        const requests = await pool.query(
            "SELECT request_id,document_name,is_mandatory,request_status FROM public.cst_customer_document_requests WHERE company_id=$1 AND customer_id=$2 AND request_status IN ('Requested','Not Provided')",
            [cid,customerId]
        );
        const mandatoryOpen=requests.rows.some(x=>x.is_mandatory);
        if (decision === "Approved" && (!allApproved || rejectedChecks || mandatoryOpen)) return deny(res,409,"APPROVAL BLOCKED: ALL REQUIRED DOCUMENT CHECKS MUST MATCH AND MANDATORY REQUESTS MUST BE RESOLVED.");
        if (decision === "Approved with Exception" && !user.is_super_admin) return deny(res,403,"MANAGEMENT OVERRIDE REQUIRES SUPER ADMIN AUTHORIZATION");

        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            if(overrideAttachment?.dataUrl){
                overrideAttachment=await persistCustomerFile(client,{cid,customerId,tabKey:"tab4",documentKey:"MANAGEMENT_OVERRIDE",documentName:"Management Signed Declaration",documentType:"MANAGEMENT",attachment:overrideAttachment,userId:user.user_id,actorName});
            }
            const saved = await client.query(
                "INSERT INTO public.cst_customer_verification_decisions(company_id,customer_id,decision_status,decision_reason,missing_documents,approved_by,approved_by_name,override_remark,override_attachment) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9::jsonb) RETURNING *",
                [cid,customerId,decision,reason || (decision==="Approved"?"All mandatory documents matched.":overrideRemark),JSON.stringify(requests.rows),user.user_id,actorName,overrideRemark||null,overrideAttachment?JSON.stringify(overrideAttachment):null]
            );
            if(decision==="Approved with Exception"&&overrideAttachment?.fileId) await client.query("UPDATE public.cst_customer_documents SET verification_status='Verified',verified_by=$3,verified_by_name=$4,verified_at=NOW(),verifier_remark=$5 WHERE company_id=$1 AND customer_id=$2 AND document_id=$6",[cid,customerId,user.user_id,actorName,overrideRemark||reason||"Management declaration accepted.",overrideAttachment.fileId]);
            const customerStatus = ["Approved","Approved with Exception"].includes(decision) ? "Active" : decision === "Rejected" ? "Blocked" : "Inactive";
            await client.query(
                "UPDATE public.customers SET customer_status=$3,overall_verification_status=$4,verified_by=$5,verified_by_user_id=$6,verified_at=NOW(),verification_date=NOW() WHERE company_id=$1 AND customer_id=$2",
                [cid,customerId,customerStatus,decision,actorName,user.user_id]
            );
            await client.query(
                "INSERT INTO public.cst_customer_verification_audit(company_id,customer_id,event_type,event_data,actor_user_id,actor_name) VALUES($1,$2,'FINAL_DECISION',$3::jsonb,$4,$5)",
                [cid, customerId, JSON.stringify({decision_status:decision,decision_reason:reason,customer_status:customerStatus,missing_documents:requests.rows}), user.user_id, actorName]
            );
            await client.query("COMMIT");
            return sendJson(res, 200, {success:true, decision:saved.rows[0], customer_status:customerStatus, overall_verification_status:decision});
        } catch (err) {
            try { await client.query("ROLLBACK"); } catch {}
            return deny(res, 500, err.message || "FINAL DECISION FAILED");
        } finally {
            client.release();
        }
    }

    // -----------------------------------------
    // ENQ-01: LIST / SEARCH ENQUIRIES
    // -----------------------------------------
    if (req.method === "GET" && urlPath === "/api/enq/enquiries") {
        if (!await canDo("OPS_ENQUIRY", "VIEW")) return deny(res, 403, "ENQUIRY VIEW ACCESS DENIED");
        if (session.branchId && !await hasBranchAccess(user, cid, session.branchId)) {
            return deny(res, 403, "BRANCH ACCESS DENIED");
        }
        await crmEmpApi.ensureSchema(pool);
        const params = new URL(req.url, "http://localhost").searchParams;
        const q = cleanStr(params.get("q"), 120).toLowerCase();
        const statusFilter = cleanStr(params.get("status"), 30);
        const r = await pool.query(
            `SELECT e.*,
                    c.customer_code AS linked_customer_code,
                    c.customer_status AS linked_customer_status,
                    c.payment_terms AS linked_payment_terms,
                    c.credit_days AS linked_credit_days,
                    c.credit_limit AS linked_credit_limit,
                    lc.channel_code AS linked_channel_code,
                    lc.channel_name AS linked_channel_name,
                    lc.lead_source_type AS linked_channel_source_type,
                    lc.status AS linked_channel_status,
                    rec_emp.employee_code AS received_by_code,
                    rec_emp.employee_name AS received_by_name,
                    rec_emp.department AS received_by_department,
                    rec_emp.status AS received_by_status,
                    han_emp.employee_code AS handled_by_code,
                    han_emp.employee_name AS handled_by_name,
                    han_emp.department AS handled_by_department,
                    han_emp.status AS handled_by_status,
                    ab.branch_code AS assigned_branch_code,
                    ab.branch_name AS assigned_branch_name,
                    ab.city AS assigned_branch_city,
                    ab.state AS assigned_branch_state,
                    ab.is_default AS assigned_branch_is_default,
                    ab.is_active AS assigned_branch_is_active
             FROM public.enquiries e
             LEFT JOIN public.customers c ON c.company_id = e.company_id AND c.customer_id = e.customer_id
             LEFT JOIN public.lead_channels lc ON lc.company_id = e.company_id AND lc.channel_id = e.lead_channel_id
             LEFT JOIN public.employees rec_emp ON rec_emp.company_id = e.company_id AND rec_emp.employee_id = e.received_by_employee_id
             LEFT JOIN public.employees han_emp ON han_emp.company_id = e.company_id AND han_emp.employee_id = e.handled_by_employee_id
             LEFT JOIN public.branch_master ab
               ON ab.company_id = e.company_id
              AND ab.branch_id = COALESCE(
                  e.assigned_branch_id,
                  e.branch_id,
                  (SELECT bm.branch_id FROM public.branch_master bm WHERE bm.company_id = e.company_id AND bm.is_active = TRUE ORDER BY bm.is_default DESC, bm.branch_id ASC LIMIT 1)
              )
             WHERE e.company_id = $1
               AND ($2 = '' OR strpos(lower(coalesce(e.enquiry_number,'') || ' ' || coalesce(e.customer_name,'') || ' ' || coalesce(e.customer_code,'') || ' ' || coalesce(e.commodity_name,'') || ' ' || coalesce(e.load_type,'') || ' ' || coalesce(e.enquiry_source,'') || ' ' || coalesce(lc.channel_name,'') || ' ' || coalesce(han_emp.employee_name,'') || ' ' || coalesce(ab.branch_name,'') || ' ' || coalesce(ab.branch_code,'')), $2) > 0)
               AND ($3 = '' OR lower(coalesce(e.enquiry_status,'')) = lower($3))
             ORDER BY e.enquiry_id DESC
             LIMIT 200`,
            [cid, q, statusFilter]
        );
        const enquiries = r.rows.map(row => ({
            ...row,
            assigned_branch_label: (row.assigned_branch_id || row.assigned_branch_code || row.assigned_branch_name)
                ? crmEmpApi.formatBranchLabel({
                    branch_id: row.assigned_branch_id || row.branch_id,
                    branch_code: row.assigned_branch_code,
                    branch_name: row.assigned_branch_name,
                    city: row.assigned_branch_city,
                    state: row.assigned_branch_state,
                    is_default: row.assigned_branch_is_default,
                    is_active: row.assigned_branch_is_active
                })
                : (row.assigned_branch || "")
        }));
        return sendJson(res, 200, { success: true, enquiries });
    }

    // -----------------------------------------
    // ENQ-01: GET SINGLE ENQUIRY
    // -----------------------------------------
    const enqGetMatch = urlPath.match(/^\/api\/enq\/enquiries\/(\d+)$/);
    if (req.method === "GET" && enqGetMatch) {
        if (!await canDo("OPS_ENQUIRY", "VIEW")) return deny(res, 403, "ENQUIRY VIEW ACCESS DENIED");
        await crmEmpApi.ensureSchema(pool);
        const id = Number(enqGetMatch[1]);
        const r = await pool.query(
            `SELECT e.*,
                    c.customer_code AS linked_customer_code,
                    c.customer_status AS linked_customer_status,
                    c.payment_terms AS linked_payment_terms,
                    c.credit_days AS linked_credit_days,
                    c.credit_limit AS linked_credit_limit,
                    c.overall_verification_status AS linked_verification_status,
                    lc.channel_code AS linked_channel_code,
                    lc.channel_name AS linked_channel_name,
                    lc.lead_source_type AS linked_channel_source_type,
                    lc.status AS linked_channel_status,
                    rec_emp.employee_code AS received_by_code,
                    rec_emp.employee_name AS received_by_name,
                    rec_emp.department AS received_by_department,
                    rec_emp.status AS received_by_status,
                    han_emp.employee_code AS handled_by_code,
                    han_emp.employee_name AS handled_by_name,
                    han_emp.department AS handled_by_department,
                    han_emp.status AS handled_by_status,
                    ab.branch_code AS assigned_branch_code,
                    ab.branch_name AS assigned_branch_name,
                    ab.city AS assigned_branch_city,
                    ab.state AS assigned_branch_state,
                    ab.is_default AS assigned_branch_is_default,
                    ab.is_active AS assigned_branch_is_active
             FROM public.enquiries e
             LEFT JOIN public.customers c ON c.company_id = e.company_id AND c.customer_id = e.customer_id
             LEFT JOIN public.lead_channels lc ON lc.company_id = e.company_id AND lc.channel_id = e.lead_channel_id
             LEFT JOIN public.employees rec_emp ON rec_emp.company_id = e.company_id AND rec_emp.employee_id = e.received_by_employee_id
             LEFT JOIN public.employees han_emp ON han_emp.company_id = e.company_id AND han_emp.employee_id = e.handled_by_employee_id
             LEFT JOIN public.branch_master ab
               ON ab.company_id = e.company_id
              AND ab.branch_id = COALESCE(
                  e.assigned_branch_id,
                  e.branch_id,
                  (SELECT bm.branch_id FROM public.branch_master bm WHERE bm.company_id = e.company_id AND bm.is_active = TRUE ORDER BY bm.is_default DESC, bm.branch_id ASC LIMIT 1)
              )
             WHERE e.company_id = $1 AND e.enquiry_id = $2`,
            [cid, id]
        );
        if (!r.rowCount) return deny(res, 404, "ENQUIRY NOT FOUND");
        const row = r.rows[0];
        return sendJson(res, 200, {
            success: true,
            enquiry: {
                ...row,
                assigned_branch_label: (row.assigned_branch_id || row.assigned_branch_code || row.assigned_branch_name)
                    ? crmEmpApi.formatBranchLabel({
                        branch_id: row.assigned_branch_id || row.branch_id,
                        branch_code: row.assigned_branch_code,
                        branch_name: row.assigned_branch_name,
                        city: row.assigned_branch_city,
                        state: row.assigned_branch_state,
                        is_default: row.assigned_branch_is_default,
                        is_active: row.assigned_branch_is_active
                    })
                    : (row.assigned_branch || "")
            }
        });
    }

    // -----------------------------------------
    // ENQ-01: SAVE ENQUIRY (STRICT CUSTOMER, CHANNEL, EMPLOYEE & BRANCH LINKS)
    // -----------------------------------------
    if (req.method === "POST" && urlPath === "/api/enq/enquiries/save") {
        await crmEmpApi.ensureSchema(pool);
        const d = await readBody(req, 512 * 1024);
        if (!d || typeof d !== "object" || Array.isArray(d)) return deny(res, 400, "INVALID REQUEST BODY");

        const isEdit = Boolean(d.enquiry_id);
        if (!await canDo("OPS_ENQUIRY", isEdit ? "EDIT" : "ENTRY")) {
            return deny(res, 403, isEdit ? "ENQUIRY EDIT ACCESS DENIED" : "ENQUIRY CREATE ACCESS DENIED");
        }
        if (session.branchId && !await hasBranchAccess(user, cid, session.branchId)) {
            return deny(res, 403, "BRANCH ACCESS DENIED");
        }

        const custId = Number(d.customer_id);
        if (!Number.isSafeInteger(custId) || custId < 1) {
            return deny(res, 400, "REGISTERED CUSTOMER FROM CUSTOMER MASTER (CST-01) MUST BE SELECTED");
        }

        const loadingPoints = sanitizePoints(d.loading_points, "loading");
        const unloadingPoints = sanitizePoints(d.unloading_points, "unloading");
        if (!loadingPoints.length) return deny(res, 400, "AT LEAST ONE LOADING POINT IS REQUIRED");
        if (!unloadingPoints.length) return deny(res, 400, "AT LEAST ONE UNLOADING POINT IS REQUIRED");
        for (const lp of loadingPoints) {
            if (!/^\d{6}$/.test(lp.pinCode)) return deny(res, 400, "VALID 6-DIGIT PIN CODE REQUIRED FOR ALL LOADING POINTS");
        }
        for (const up of unloadingPoints) {
            if (!/^\d{6}$/.test(up.pinCode)) return deny(res, 400, "VALID 6-DIGIT PIN CODE REQUIRED FOR ALL UNLOADING POINTS");
        }

        const commodityName = cleanStr(d.commodity_name, 200);
        if (!commodityName) return deny(res, 400, "COMMODITY / MATERIAL NAME IS REQUIRED");

        const isLiquid = Boolean(d.is_liquid);
        const returnLoadAllowed = Boolean(d.return_load_allowed);
        const expectedVehicles = d.expected_vehicle_count === "" || d.expected_vehicle_count == null ? null : Math.max(1, Math.trunc(Number(d.expected_vehicle_count)));
        const totalQty = cleanNum(d.total_quantity_tons, null);
        const klCap = isLiquid ? cleanNum(d.kl_capacity, null) : null;
        const cLen = !isLiquid ? cleanNum(d.cargo_length, null) : null;
        const cWid = !isLiquid ? cleanNum(d.cargo_width, null) : null;
        const cHgt = !isLiquid ? cleanNum(d.cargo_height, null) : null;
        const unitWt = !isLiquid ? cleanNum(d.weight_per_unit, null) : null;

        for (const num of [totalQty, klCap, cLen, cWid, cHgt, unitWt]) {
            if (num !== null && num < 0) return deny(res, 400, "NUMERIC MEASUREMENTS CANNOT BE NEGATIVE");
        }

        const leadChannelId = d.lead_channel_id === "" || d.lead_channel_id == null ? null : Number(d.lead_channel_id);
        const recEmpId = d.received_by_employee_id === "" || d.received_by_employee_id == null ? null : Number(d.received_by_employee_id);
        const hanEmpId = d.handled_by_employee_id === "" || d.handled_by_employee_id == null ? null : Number(d.handled_by_employee_id);
        const assignedBranchId = d.assigned_branch_id === "" || d.assigned_branch_id == null ? null : Number(d.assigned_branch_id);

        for (const [val, label] of [
            [leadChannelId, "LEAD CHANNEL"],
            [recEmpId, "RECEIVED BY EMPLOYEE"],
            [hanEmpId, "HANDLED BY EMPLOYEE"],
            [assignedBranchId, "ASSIGNED BRANCH"]
        ]) {
            if (val !== null && (!Number.isSafeInteger(val) || val < 1)) {
                return deny(res, 400, `INVALID ${label} SELECTION`);
            }
        }

        const db = await pool.connect();
        try {
            await db.query("BEGIN");
            await db.query("SELECT pg_advisory_xact_lock($1::int, $2::int)", [71402, cid]);

            let existingEnq = null;
            if (isEdit) {
                const enqId = Number(d.enquiry_id);
                if (!Number.isSafeInteger(enqId) || enqId < 1) throw Object.assign(new Error("INVALID ENQUIRY ID"), { statusCode: 400 });
                const exRes = await db.query(
                    "SELECT enquiry_id, lead_channel_id, received_by_employee_id, handled_by_employee_id, assigned_branch_id FROM public.enquiries WHERE company_id = $1 AND enquiry_id = $2",
                    [cid, enqId]
                );
                if (!exRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "ENQUIRY NOT FOUND");
                }
                existingEnq = exRes.rows[0];
            }

            const custRes = await db.query(
                `SELECT customer_id, customer_code, customer_name, customer_type,
                        primary_contact_person, mobile_number, email_address,
                        customer_status, payment_terms, credit_days, credit_limit,
                        default_currency, overall_verification_status
                 FROM public.customers
                 WHERE company_id = $1 AND customer_id = $2`,
                [cid, custId]
            );
            if (!custRes.rowCount) {
                await db.query("ROLLBACK");
                return deny(res, 404, "LINKED CUSTOMER NOT FOUND IN CUSTOMER MASTER (CST-01)");
            }
            const c = custRes.rows[0];
            if (String(c.customer_status || "").toLowerCase() === "blocked") {
                await db.query("ROLLBACK");
                return deny(res, 403, "CUSTOMER IS BLOCKED IN CUSTOMER MASTER");
            }

            // Resolve Lead Channel Master (if selected)
            let enquirySourceText = nullableStr(d.enquiry_source, 120);
            if (leadChannelId !== null) {
                const chRes = await db.query(
                    "SELECT channel_id, channel_code, channel_name, lead_source_type, status FROM public.lead_channels WHERE company_id = $1 AND channel_id = $2",
                    [cid, leadChannelId]
                );
                if (!chRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "SELECTED ENQUIRY SOURCE NOT FOUND IN LEAD CHANNEL MASTER");
                }
                const ch = chRes.rows[0];
                if (String(ch.status).toLowerCase() !== "active" && (!existingEnq || Number(existingEnq.lead_channel_id) !== leadChannelId)) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INACTIVE LEAD CHANNEL CANNOT BE NEWLY SELECTED");
                }
                enquirySourceText = `${ch.channel_name} (${ch.lead_source_type} · ${ch.channel_code})`.slice(0, 120);
            }

            // Resolve Received By & Handled By Employees + Auto Department
            let recEmp = null;
            if (recEmpId !== null) {
                const rEmpRes = await db.query(
                    "SELECT employee_id, employee_code, employee_name, department, status FROM public.employees WHERE company_id = $1 AND employee_id = $2",
                    [cid, recEmpId]
                );
                if (!rEmpRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "RECEIVED BY EMPLOYEE NOT FOUND IN EMPLOYEE MASTER");
                }
                recEmp = rEmpRes.rows[0];
                if (String(recEmp.status).toLowerCase() !== "active" && (!existingEnq || Number(existingEnq.received_by_employee_id) !== recEmpId)) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED (RECEIVED BY)");
                }
            }

            let hanEmp = null;
            if (hanEmpId !== null) {
                const hEmpRes = await db.query(
                    "SELECT employee_id, employee_code, employee_name, department, status FROM public.employees WHERE company_id = $1 AND employee_id = $2",
                    [cid, hanEmpId]
                );
                if (!hEmpRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "HANDLED BY EMPLOYEE NOT FOUND IN EMPLOYEE MASTER");
                }
                hanEmp = hEmpRes.rows[0];
                if (String(hanEmp.status).toLowerCase() !== "active" && (!existingEnq || Number(existingEnq.handled_by_employee_id) !== hanEmpId)) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INACTIVE EMPLOYEE CANNOT BE NEWLY ASSIGNED (HANDLED BY)");
                }
            }

            const recEmpText = recEmp
                ? `${recEmp.employee_code} | ${recEmp.employee_name}`.slice(0, 80)
                : (recEmpId === null ? null : nullableStr(d.received_by_emp_id, 80));
            const hanEmpText = hanEmp
                ? `${hanEmp.employee_code} | ${hanEmp.employee_name}`.slice(0, 80)
                : (hanEmpId === null ? null : nullableStr(d.handled_by_emp_id, 80));
            const autoDepartment = hanEmp?.department || recEmp?.department || (recEmpId === null && hanEmpId === null ? null : nullableStr(d.assigned_department, 120));

            // Resolve Assigned Branch from existing Branch Master (auto-default to active / Head Office branch if omitted)
            let finalAssignedBranchId = assignedBranchId;
            let assignedBranchText = nullableStr(d.assigned_branch, 180);
            const brObj = await resolveCompanyBranchId(db, assignedBranchId);
            if (brObj) {
                if (assignedBranchId !== null && !brObj.is_active && (!existingEnq || Number(existingEnq.assigned_branch_id) !== assignedBranchId)) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INACTIVE BRANCH CANNOT BE NEWLY ASSIGNED");
                }
                finalAssignedBranchId = brObj.branch_id;
                assignedBranchText = crmEmpApi.formatBranchLabel(brObj).slice(0, 120);
            }

            const creditSnapshot = {
                customer_status: c.customer_status,
                payment_terms: c.payment_terms,
                credit_days: c.credit_days,
                credit_limit: c.credit_limit,
                default_currency: c.default_currency,
                overall_verification_status: c.overall_verification_status
            };

            const firstLoad = loadingPoints[0] || {};
            const firstUnload = unloadingPoints[0] || {};
            const contactPerson = cleanStr(d.contact_person, 160) || c.primary_contact_person;
            const mobile = cleanStr(d.mobile, 30) || c.mobile_number;
            const email = cleanStr(d.email, 180) || c.email_address;

            let saved;
            if (isEdit) {
                const enqId = Number(d.enquiry_id);
                const r = await db.query(
                    `UPDATE public.enquiries SET
                        enquiry_status = $3,
                        customer_id = $4, customer_code = $5, customer_name = $6, customer_type = $7,
                        contact_person = $8, mobile = $9, email = $10, credit_status_snapshot = $11::jsonb,
                        enquiry_source = $12, reference_person = $13, source_remarks = $14,
                        received_by_emp_id = $15, handled_by_emp_id = $16, assigned_branch = $17, assigned_department = $18,
                        load_type = $19, commodity_name = $20, total_quantity_tons = $21, material_nature = $22, packaging_type = $23,
                        is_liquid = $24, tanker_spec = $25, kl_capacity = $26,
                        cargo_length = $27, cargo_width = $28, cargo_height = $29, dimension_unit = $30, weight_per_unit = $31,
                        transit_insurance_by = $32, toll_border_tax_terms = $33, special_vehicle_demand = $34,
                        special_vehicle_permit_required = $35, special_vehicle_permit_details = $36,
                        special_driver_training_required = $37, special_driver_training_details = $38,
                        damage_tolerance_limit = $39, damage_penalty_rate = $40, max_liability_cap = $41,
                        total_expected_volume = $42, expected_vehicle_count = $43, dispatch_pattern = $44, dispatch_frequency_notes = $45,
                        return_load_allowed = $46, return_turnaround_time = $47, billing_milestone = $48, pod_requirement = $49,
                        loading_points = $50::jsonb, unloading_points = $51::jsonb,
                        from_pincode = $52, from_city = $53, from_state = $54, to_pincode = $55, to_city = $56, to_state = $57,
                        weight_ton = $21, truck_type = $34, no_of_trucks = $43, lead_source = $12,
                        lead_channel_id = $59, received_by_employee_id = $60, handled_by_employee_id = $61, assigned_branch_id = $62,
                        modified_by = $58, modified_at = NOW()
                     WHERE company_id = $1 AND enquiry_id = $2
                     RETURNING *`,
                    [
                        cid, enqId,
                        cleanStr(d.enquiry_status, 30) || "Open",
                        c.customer_id, c.customer_code, c.customer_name, nullableStr(c.customer_type, 60),
                        contactPerson, mobile, email, JSON.stringify(creditSnapshot),
                        enquirySourceText, nullableStr(d.reference_person, 160), nullableStr(d.source_remarks, 500),
                        recEmpText, hanEmpText, assignedBranchText, autoDepartment,
                        nullableStr(d.load_type, 60), commodityName, totalQty, nullableStr(d.material_nature, 60), nullableStr(d.packaging_type, 60),
                        isLiquid, isLiquid ? nullableStr(d.tanker_spec, 160) : null, klCap,
                        cLen, cWid, cHgt, cleanStr(d.dimension_unit, 10) || "ft", unitWt,
                        nullableStr(d.transit_insurance_by, 60), nullableStr(d.toll_border_tax_terms, 60), nullableStr(d.special_vehicle_demand, 120),
                        Boolean(d.special_vehicle_permit_required), d.special_vehicle_permit_required ? nullableStr(d.special_vehicle_permit_details, 200) : null,
                        Boolean(d.special_driver_training_required), d.special_driver_training_required ? nullableStr(d.special_driver_training_details, 200) : null,
                        nullableStr(d.damage_tolerance_limit, 120), nullableStr(d.damage_penalty_rate, 120), nullableStr(d.max_liability_cap, 120),
                        nullableStr(d.total_expected_volume, 120), expectedVehicles, nullableStr(d.dispatch_pattern, 80), nullableStr(d.dispatch_frequency_notes, 250),
                        returnLoadAllowed, returnLoadAllowed ? nullableStr(d.return_turnaround_time, 120) : null, nullableStr(d.billing_milestone, 60), nullableStr(d.pod_requirement, 60),
                        JSON.stringify(loadingPoints), JSON.stringify(unloadingPoints),
                        firstLoad.pinCode || null, firstLoad.city || null, firstLoad.state || null, firstUnload.pinCode || null, firstUnload.city || null, firstUnload.state || null,
                        actorName,
                        leadChannelId, recEmpId, hanEmpId, finalAssignedBranchId
                    ]
                );
                if (!r.rowCount) throw Object.assign(new Error("ENQUIRY NOT FOUND"), { statusCode: 404 });
                saved = r.rows[0];
            } else {
                const yr = new Date().getFullYear();
                const nextSeqRes = await db.query(
                    `SELECT COALESCE(MAX(NULLIF((regexp_match(enquiry_number, '([0-9]+)$'))[1], '')::bigint), 0) + 1 AS next_seq
                     FROM public.enquiries WHERE company_id = $1 AND enquiry_number LIKE $2`,
                    [cid, `ENQ-${yr}-%`]
                );
                const seqNum = Number(nextSeqRes.rows[0]?.next_seq || 1);
                const enquiryNumber = `ENQ-${yr}-${String(seqNum).padStart(4, "0")}`;
                const nowTime = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
                const r = await db.query(
                    `INSERT INTO public.enquiries (
                        company_id, branch_id, created_branch_id, enquiry_number, enquiry_date, enquiry_time, enquiry_datetime, enquiry_status,
                        customer_id, customer_code, customer_name, customer_type, contact_person, mobile, email, credit_status_snapshot,
                        enquiry_source, reference_person, source_remarks,
                        received_by_emp_id, handled_by_emp_id, assigned_branch, assigned_department,
                        load_type, commodity_name, total_quantity_tons, material_nature, packaging_type,
                        is_liquid, tanker_spec, kl_capacity,
                        cargo_length, cargo_width, cargo_height, dimension_unit, weight_per_unit,
                        transit_insurance_by, toll_border_tax_terms, special_vehicle_demand,
                        special_vehicle_permit_required, special_vehicle_permit_details,
                        special_driver_training_required, special_driver_training_details,
                        damage_tolerance_limit, damage_penalty_rate, max_liability_cap,
                        total_expected_volume, expected_vehicle_count, dispatch_pattern, dispatch_frequency_notes,
                        return_load_allowed, return_turnaround_time, billing_milestone, pod_requirement,
                        loading_points, unloading_points,
                        from_pincode, from_city, from_state, to_pincode, to_city, to_state,
                        weight_ton, truck_type, no_of_trucks, lead_source,
                        lead_channel_id, received_by_employee_id, handled_by_employee_id, assigned_branch_id,
                        created_by, modified_by, modified_at
                     ) VALUES (
                        $1, $2, $2, $3, CURRENT_DATE, $4, NOW(), $5,
                        $6, $7, $8, $9, $10, $11, $12, $13::jsonb,
                        $14, $15, $16,
                        $17, $18, $19, $20,
                        $21, $22, $23, $24, $25,
                        $26, $27, $28,
                        $29, $30, $31, $32, $33,
                        $34, $35, $36,
                        $37, $38,
                        $39, $40,
                        $41, $42, $43,
                        $44, $45, $46, $47,
                        $48, $49, $50, $51,
                        $52::jsonb, $53::jsonb,
                        $54, $55, $56, $57, $58, $59,
                        $23, $36, $45, $14,
                        $61, $62, $63, $64,
                        $60, $60, NOW()
                     ) RETURNING *`,
                    [
                        cid, finalAssignedBranchId || session.branchId || null, enquiryNumber, cleanStr(d.enquiry_time, 20) || nowTime, cleanStr(d.enquiry_status, 30) || "Open",
                        c.customer_id, c.customer_code, c.customer_name, nullableStr(c.customer_type, 60), contactPerson, mobile, email, JSON.stringify(creditSnapshot),
                        enquirySourceText, nullableStr(d.reference_person, 160), nullableStr(d.source_remarks, 500),
                        recEmpText, hanEmpText, assignedBranchText, autoDepartment,
                        nullableStr(d.load_type, 60), commodityName, totalQty, nullableStr(d.material_nature, 60), nullableStr(d.packaging_type, 60),
                        isLiquid, isLiquid ? nullableStr(d.tanker_spec, 160) : null, klCap,
                        cLen, cWid, cHgt, cleanStr(d.dimension_unit, 10) || "ft", unitWt,
                        nullableStr(d.transit_insurance_by, 60), nullableStr(d.toll_border_tax_terms, 60), nullableStr(d.special_vehicle_demand, 120),
                        Boolean(d.special_vehicle_permit_required), d.special_vehicle_permit_required ? nullableStr(d.special_vehicle_permit_details, 200) : null,
                        Boolean(d.special_driver_training_required), d.special_driver_training_required ? nullableStr(d.special_driver_training_details, 200) : null,
                        nullableStr(d.damage_tolerance_limit, 120), nullableStr(d.damage_penalty_rate, 120), nullableStr(d.max_liability_cap, 120),
                        nullableStr(d.total_expected_volume, 120), expectedVehicles, nullableStr(d.dispatch_pattern, 80), nullableStr(d.dispatch_frequency_notes, 250),
                        returnLoadAllowed, returnLoadAllowed ? nullableStr(d.return_turnaround_time, 120) : null, nullableStr(d.billing_milestone, 60), nullableStr(d.pod_requirement, 60),
                        JSON.stringify(loadingPoints), JSON.stringify(unloadingPoints),
                        firstLoad.pinCode || null, firstLoad.city || null, firstLoad.state || null, firstUnload.pinCode || null, firstUnload.city || null, firstUnload.state || null,
                        actorName,
                        leadChannelId, recEmpId, hanEmpId, finalAssignedBranchId
                    ]
                );
                saved = r.rows[0];
            }

            await db.query("COMMIT");
            return sendJson(res, isEdit ? 200 : 201, {
                success: true,
                enquiry: {
                    ...saved,
                    assigned_branch_code: brObj?.branch_code || null,
                    assigned_branch_name: brObj?.branch_name || null,
                    assigned_branch_label: brObj ? crmEmpApi.formatBranchLabel(brObj) : (saved.assigned_branch || "")
                }
            });
        } catch (err) {
            try { await db.query("ROLLBACK"); } catch {}
            return deny(res, err.statusCode || 500, err.statusCode ? err.message : (err.message || "ENQUIRY SAVE FAILED"));
        } finally {
            db.release();
        }
    }

    return false;
};
