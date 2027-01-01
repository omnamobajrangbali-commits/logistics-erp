"use strict";

const crmEmpApi = require("./crm-emp-api");
const enquiryDbApi = require("./enquiry-db-api");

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

const STANDARD_KYC_LABELS = {
    pan: "PAN",
    gstin: "GSTIN",
    tan: "TAN",
    cin_llpin: "CIN / LLPIN",
    address_proof: "Address Proof",
    udyam: "Udyam Registration",
    iec: "IEC Number",
    epfo: "EPFO",
    esic: "ESIC",
    master_agreement: "Master Agreement"
};

const TAB_IDS = ["tab1", "tab2", "tab3", "tab4", "tab5", "tab6"];

const ALLOWED_ATTACHMENT_MIME = new Set([
    "application/pdf",
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp"
]);

const VERIFICATION_STATUSES = new Set(["Pending", "Verified", "Rejected", "Requested", "Overridden"]);
const RISK_REMARKS = new Set(["Clear", "Minor Issue", "High Risk"]);

let cstSchemaReady = false;
let cstSchemaPromise = null;

async function ensureCstSchema(pool) {
    if (cstSchemaReady) return;
    if (cstSchemaPromise) return cstSchemaPromise;
    cstSchemaPromise = (async () => {
        try {
            const statements = [
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS maker_checked_by_name VARCHAR(120)`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS maker_checked_at TIMESTAMPTZ`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS verified_by_user_id BIGINT`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS address_proof_number VARCHAR(120)`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS tab_verification_status JSONB NOT NULL DEFAULT '{}'::jsonb`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS other_documents JSONB NOT NULL DEFAULT '[]'::jsonb`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS additional_doc_requests JSONB NOT NULL DEFAULT '[]'::jsonb`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS verification_remarks TEXT`,
                `ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS superadmin_override JSONB NOT NULL DEFAULT '{}'::jsonb`,
                `CREATE TABLE IF NOT EXISTS public.customer_doc_types (
                    doc_type_id BIGSERIAL PRIMARY KEY,
                    company_id BIGINT REFERENCES public.company_master(company_id) ON DELETE CASCADE,
                    type_name VARCHAR(120) NOT NULL,
                    is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
                    is_active BOOLEAN NOT NULL DEFAULT TRUE,
                    created_by VARCHAR(120),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
                `CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_doc_types_company_name ON public.customer_doc_types (COALESCE(company_id, 0), LOWER(type_name))`,
                `INSERT INTO public.customer_doc_types (company_id, type_name, is_system_default, is_active, created_by)
                 VALUES
                    (NULL, 'Board Resolution', TRUE, TRUE, 'SYSTEM'),
                    (NULL, 'ISO Certificate', TRUE, TRUE, 'SYSTEM'),
                    (NULL, 'Trade License', TRUE, TRUE, 'SYSTEM'),
                    (NULL, 'FSSAI License', TRUE, TRUE, 'SYSTEM'),
                    (NULL, 'MSME / Shop Act', TRUE, TRUE, 'SYSTEM'),
                    (NULL, 'Authorized Signatory ID', TRUE, TRUE, 'SYSTEM'),
                    (NULL, 'Insurance Policy', TRUE, TRUE, 'SYSTEM'),
                    (NULL, 'Bank Solvency Certificate', TRUE, TRUE, 'SYSTEM'),
                    (NULL, 'NDA / SLA', TRUE, TRUE, 'SYSTEM')
                 ON CONFLICT DO NOTHING`,
                `ALTER TABLE public.cst_customer_documents ADD COLUMN IF NOT EXISTS is_mandatory BOOLEAN NOT NULL DEFAULT FALSE`,
                `CREATE INDEX IF NOT EXISTS idx_cst_customer_documents_queue ON public.cst_customer_documents (company_id, customer_id, is_active, verification_status)`
            ];
            for (const sql of statements) {
                await pool.query(sql);
            }
            cstSchemaReady = true;
        } catch (err) {
            cstSchemaPromise = null;
            console.error("[CST SCHEMA ERROR]", err?.code || "", err?.message || err);
            throw err;
        }
    })();
    return cstSchemaPromise;
}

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
    const name = cleanStr(raw.name || raw.file_name, 180);
    const type = cleanStr(raw.type || raw.mime_type, 80).toLowerCase();
    const size = Number(raw.size || raw.file_size) || 0;
    const documentId = cleanNum(raw.document_id || raw.documentId || raw.fileId, null);
    const fileUrl = cleanStr(raw.file_url || raw.fileUrl, 500) || null;
    const storagePath = cleanStr(raw.storage_path || raw.storagePath, 400) || null;
    let dataUrl = null;
    const rawData = raw.dataUrl || raw.file_data_url;
    if (typeof rawData === "string" && rawData.length > 0) {
        if (rawData.length > 2900000) {
            throw Object.assign(new Error("ATTACHMENT FILE TOO LARGE (MAX 2 MB PER FILE)"), { statusCode: 400 });
        }
        const match = rawData.match(/^data:([a-z0-9/+.-]+);base64,/i);
        if (!match || !ALLOWED_ATTACHMENT_MIME.has(match[1].toLowerCase())) {
            throw Object.assign(new Error("INVALID ATTACHMENT FORMAT (ONLY PDF, JPG, PNG, WEBP ALLOWED)"), { statusCode: 400 });
        }
        dataUrl = rawData;
    }
    if (!name && !dataUrl && !fileUrl && !documentId) return null;
    return {
        name: name || "attachment",
        type: type || "application/octet-stream",
        size: Math.max(0, Math.min(size, 5 * 1024 * 1024)),
        dataUrl,
        document_id: documentId || undefined,
        file_url: fileUrl || undefined,
        storage_path: storagePath || undefined
    };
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
                checkerRemark: "",
                verifiedBy: ""
            };
        } else {
            const vStatus = VERIFICATION_STATUSES.has(item.verificationStatus) ? item.verificationStatus : "Pending";
            const rRemark = RISK_REMARKS.has(item.riskRemark) ? item.riskRemark : "Clear";
            out[key] = {
                applicable: true,
                docNumber: cleanStr(item.docNumber, 80).toUpperCase(),
                attachment: sanitizeAttachment(item.attachment),
                verificationStatus: vStatus,
                riskRemark: rRemark,
                checkerRemark: cleanStr(item.checkerRemark, 400),
                verifiedBy: cleanStr(item.verifiedBy, 80) || (vStatus !== "Pending" ? actorName : "")
            };
        }
    }
    return out;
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
            checkerRemark: "",
            verifiedBy: ""
        };
    }
    const vStatus = VERIFICATION_STATUSES.has(src.verificationStatus) ? src.verificationStatus : "Pending";
    const rRemark = RISK_REMARKS.has(src.riskRemark) ? src.riskRemark : "Clear";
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
        checkerRemark: cleanStr(src.checkerRemark, 400),
        verifiedBy: cleanStr(src.verifiedBy, 80) || (vStatus !== "Pending" ? actorName : "")
    };
}

function sanitizeOtherDocuments(raw, actorName) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 25).map((item, idx) => {
        const o = item && typeof item === "object" ? item : {};
        const docKey = cleanStr(o.docKey || o.doc_key, 80) || `other_${idx + 1}`;
        const vStatus = VERIFICATION_STATUSES.has(o.verificationStatus) ? o.verificationStatus : "Pending";
        return {
            docKey,
            docName: cleanStr(o.docName || o.doc_name, 160),
            docType: cleanStr(o.docType || o.doc_type, 100),
            docNumber: cleanStr(o.docNumber || o.doc_number, 100).toUpperCase(),
            attachment: sanitizeAttachment(o.attachment),
            verificationStatus: vStatus,
            checkerRemark: cleanStr(o.checkerRemark || o.checker_remark, 400),
            verifiedBy: cleanStr(o.verifiedBy, 80) || (vStatus !== "Pending" ? actorName : "")
        };
    }).filter(o => o.docName || o.docType || o.docNumber || o.attachment);
}

function sanitizeAdditionalDocRequests(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 25).map((item, idx) => {
        const r = item && typeof item === "object" ? item : {};
        const docKey = cleanStr(r.docKey || r.doc_key, 80) || `req_${idx + 1}`;
        const vStatus = VERIFICATION_STATUSES.has(r.verificationStatus || r.verification_status)
            ? (r.verificationStatus || r.verification_status)
            : "Requested";
        return {
            docKey,
            docName: cleanStr(r.docName || r.doc_name, 180),
            docNumber: cleanStr(r.docNumber || r.doc_number, 100).toUpperCase(),
            isMandatory: Boolean(r.isMandatory ?? r.is_mandatory),
            checkerRemark: cleanStr(r.checkerRemark || r.checker_remark, 500),
            attachment: sanitizeAttachment(r.attachment),
            verificationStatus: vStatus,
            requestedBy: cleanStr(r.requestedBy || r.requested_by, 120),
            requestedAt: cleanStr(r.requestedAt || r.requested_at, 60),
            verifiedBy: cleanStr(r.verifiedBy || r.verified_by, 120),
            verifiedAt: cleanStr(r.verifiedAt || r.verified_at, 60)
        };
    }).filter(r => r.docName);
}

function sanitizeTabVerificationStatus(rawStatus, rawLegacyChecks, actorName, actorUserId) {
    const src = rawStatus && typeof rawStatus === "object" ? rawStatus : {};
    const leg = rawLegacyChecks && typeof rawLegacyChecks === "object" ? rawLegacyChecks : {};
    const statusOut = {};
    const legacyOut = {};
    const nowIso = new Date().toISOString();
    for (const tabId of TAB_IDS) {
        const item = src[tabId] && typeof src[tabId] === "object" ? src[tabId] : {};
        const makerChecked = item.makerChecked !== undefined ? Boolean(item.makerChecked) : Boolean(leg[tabId]);
        const checkerStatus = ["Pending", "Approved", "Rejected"].includes(item.checkerStatus) ? item.checkerStatus : "Pending";
        statusOut[tabId] = {
            makerChecked,
            makerBy: makerChecked ? (cleanStr(item.makerBy, 120) || actorName) : "",
            makerUserId: makerChecked ? (cleanNum(item.makerUserId, actorUserId) || actorUserId || null) : null,
            makerAt: makerChecked ? (cleanStr(item.makerAt, 60) || nowIso) : "",
            checkerStatus,
            checkerRemark: cleanStr(item.checkerRemark, 500),
            checkerBy: checkerStatus !== "Pending" ? cleanStr(item.checkerBy, 120) : "",
            checkerUserId: checkerStatus !== "Pending" ? cleanNum(item.checkerUserId, null) : null,
            checkerAt: checkerStatus !== "Pending" ? cleanStr(item.checkerAt, 60) : ""
        };
        legacyOut[tabId] = makerChecked;
    }
    return { statusOut, legacyOut };
}

function decodeDataUrl(dataUrl) {
    if (typeof dataUrl !== "string") return null;
    const match = dataUrl.match(/^data:([a-z0-9/+.-]+);base64,(.+)$/i);
    if (!match) return null;
    return {
        mimeType: match[1].toLowerCase(),
        buffer: Buffer.from(match[2], "base64")
    };
}

async function tryUploadToSupabaseStorage({ cid, customerId, docKey, attachment }) {
    const supabaseUrl = cleanStr(process.env.SUPABASE_URL, 300).replace(/\/+$/, "");
    const serviceKey = cleanStr(process.env.SUPABASE_SERVICE_ROLE_KEY, 500);
    if (!supabaseUrl || !serviceKey || !attachment?.dataUrl || typeof fetch !== "function") {
        return null;
    }
    const decoded = decodeDataUrl(attachment.dataUrl);
    if (!decoded) return null;
    const safeFile = cleanStr(attachment.name || "document", 120).replace(/[^a-zA-Z0-9._-]+/g, "_") || "document";
    const safeKey = cleanStr(docKey || "doc", 60).replace(/[^a-zA-Z0-9._-]+/g, "_");
    const storagePath = `company-${cid}/cust-${customerId}/${safeKey}-${Date.now()}-${safeFile}`;
    try {
        const res = await fetch(`${supabaseUrl}/storage/v1/object/customer-kyc-docs/${storagePath}`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${serviceKey}`,
                apikey: serviceKey,
                "Content-Type": decoded.mimeType,
                "x-upsert": "true"
            },
            body: decoded.buffer
        });
        if (!res.ok) return null;
        return {
            storagePath,
            remoteUrl: `${supabaseUrl}/storage/v1/object/authenticated/customer-kyc-docs/${storagePath}`
        };
    } catch {
        return null;
    }
}

function mapArchivedCustomerDocument(row) {
    if (!row) return null;
    const { file_content: fileContent, ...metadata } = row;
    const rawKey = cleanStr(metadata.document_key, 100);
    const normalizedKey = rawKey.toLowerCase();
    const category = metadata.tab_key && metadata.tab_key !== "tab4"
        ? metadata.tab_key
        : (normalizedKey === "bank_cancelled_cheque" ? "bank_cheque" : "standard");
    const key = normalizedKey === "bank_cancelled_cheque" ? "cancelled_cheque" : normalizedKey;
    return {
        ...metadata,
        doc_category: category,
        doc_key: key,
        doc_name: metadata.document_name,
        doc_type: metadata.document_type,
        doc_number: metadata.document_number,
        is_mandatory: Boolean(metadata.is_mandatory || normalizedKey === "pan"),
        checker_remark: metadata.verifier_remark,
        uploaded_by: metadata.uploaded_by_name,
        uploaded_by_user_id: metadata.uploaded_by,
        verified_by: metadata.verified_by_name,
        verified_by_user_id: metadata.verified_by,
        storage_path: null,
        has_file: Boolean(fileContent),
        file_url: metadata.file_url || (metadata.document_id ? `/api/cst/documents/${metadata.document_id}/download` : null)
    };
}

async function upsertCustomerDocument(db, {
    cid, customerId, docCategory, docKey, docName, docType = null, docNumber = null,
    applicable = true, isMandatory = false, attachment = null,
    verificationStatus = "Pending", checkerRemark = null, actorName, actorUserId,
    verifiedBy = null, verifiedByUserId = null, verifiedAt = null
}) {
    const suppliedId = Number(attachment?.document_id || attachment?.documentId || attachment?.fileId || 0);
    let previous = null;
    if (suppliedId > 0) {
        const byId = await db.query(
            `SELECT * FROM public.cst_customer_documents
             WHERE company_id = $1 AND customer_id = $2 AND document_id = $3`,
            [cid, customerId, suppliedId]
        );
        previous = byId.rows[0] || null;
    }
    if (!previous) {
        const existing = await db.query(
            `SELECT * FROM public.cst_customer_documents
             WHERE company_id = $1 AND customer_id = $2
               AND (LOWER(document_key) = LOWER($3) OR ($3 = 'cancelled_cheque' AND LOWER(document_key) = 'bank_cancelled_cheque'))
               AND is_active = TRUE
             ORDER BY uploaded_at DESC, document_id DESC LIMIT 1`,
            [cid, customerId, docKey]
        );
        previous = existing.rows[0] || null;
    }

    const decoded = attachment?.dataUrl ? decodeDataUrl(attachment.dataUrl) : null;
    if (attachment?.dataUrl && !decoded) {
        throw Object.assign(new Error("INVALID DOCUMENT FILE FORMAT"), { statusCode: 400 });
    }
    if (decoded && (!decoded.buffer.length || decoded.buffer.length > 5 * 1024 * 1024)) {
        throw Object.assign(new Error("DOCUMENT FILE MUST BE 5 MB OR SMALLER"), { statusCode: 400 });
    }

    const statusMap = { Requested: "Pending", Overridden: "Verified" };
    const safeStatus = statusMap[verificationStatus] || verificationStatus || "Pending";
    if (!["Pending", "Verified", "Rejected", "Correction Required"].includes(safeStatus)) {
        throw Object.assign(new Error("INVALID DOCUMENT VERIFICATION STATUS"), { statusCode: 400 });
    }

    if (!decoded && !previous) return null;
    if (!decoded && previous) {
        const updated = await db.query(
            `UPDATE public.cst_customer_documents
             SET tab_key = $1, document_name = $2, document_type = $3, document_number = $4,
                 applicable = $5, is_mandatory = $6, verification_status = $7,
                 verifier_remark = COALESCE($8, verifier_remark),
                 verified_by = COALESCE($9, verified_by),
                 verified_by_name = COALESCE($10, verified_by_name),
                 verified_at = COALESCE($11, verified_at)
             WHERE company_id = $12 AND customer_id = $13 AND document_id = $14
             RETURNING *`,
            [docCategory, cleanStr(docName, 180) || docKey, nullableStr(docType, 120),
             nullableStr(docNumber, 120), Boolean(applicable), Boolean(isMandatory), safeStatus,
             nullableStr(checkerRemark, 500), verifiedByUserId || null, nullableStr(verifiedBy, 120),
             verifiedAt || null, cid, customerId, previous.document_id]
        );
        return mapArchivedCustomerDocument(updated.rows[0]);
    }

    if (previous) {
        await db.query(
            `UPDATE public.cst_customer_documents SET is_active = FALSE
             WHERE company_id = $1 AND customer_id = $2
               AND (LOWER(document_key) = LOWER($3) OR ($3 = 'cancelled_cheque' AND LOWER(document_key) = 'bank_cancelled_cheque'))
               AND is_active = TRUE`,
            [cid, customerId, docKey]
        );
    }
    const fileName = cleanStr(attachment?.name || "document", 255);
    const mimeType = cleanStr(decoded.mimeType || attachment?.type, 120).toLowerCase();
    if (!ALLOWED_ATTACHMENT_MIME.has(mimeType)) {
        throw Object.assign(new Error("INVALID DOCUMENT FILE FORMAT"), { statusCode: 400 });
    }
    const inserted = await db.query(
        `INSERT INTO public.cst_customer_documents (
            company_id, customer_id, tab_key, document_key, document_name, document_type,
            document_number, applicable, is_mandatory, file_name, mime_type, file_size,
            file_content, file_url, uploaded_by, uploaded_by_name, verification_status,
            verified_by, verified_by_name, verified_at, verifier_remark, is_active
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'',$14,$15,$16,$17,$18,$19,$20,TRUE)
         RETURNING *`,
        [cid, customerId, docCategory, docKey, cleanStr(docName, 180) || docKey,
         nullableStr(docType, 120), nullableStr(docNumber, 120), Boolean(applicable),
         Boolean(isMandatory), fileName, mimeType, decoded.buffer.length, decoded.buffer,
         actorUserId || null, cleanStr(actorName, 120) || "ERP USER", safeStatus,
         verifiedByUserId || null, nullableStr(verifiedBy, 120), verifiedAt || null,
         nullableStr(checkerRemark, 500)]
    );
    const saved = inserted.rows[0];
    const fileUrl = `/api/cst/documents/${saved.document_id}/download`;
    const linked = await db.query(
        `UPDATE public.cst_customer_documents SET file_url = $1
         WHERE company_id = $2 AND customer_id = $3 AND document_id = $4 RETURNING *`,
        [fileUrl, cid, customerId, saved.document_id]
    );
    return mapArchivedCustomerDocument(linked.rows[0]);
}

async function fetchCustomerDocumentsMeta(db, cid, customerIds) {
    if (!customerIds.length) return new Map();
    const r = await db.query(
        `SELECT *
         FROM public.cst_customer_documents
         WHERE company_id = $1 AND customer_id = ANY($2::bigint[]) AND is_active = TRUE
         ORDER BY uploaded_at DESC, document_id DESC`,
        [cid, customerIds]
    );
    const map = new Map();
    for (const raw of r.rows) {
        const row = mapArchivedCustomerDocument(raw);
        const key = Number(row.customer_id);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(row);
    }
    return map;
}

async function syncAllCustomerDocuments(db, {
    cid, customerId, actorName, actorUserId, kycDocs, bankDetails, otherDocs, additionalRequests
}) {
    for (const key of KYC_KEYS) {
        const item = kycDocs[key];
        if (!item) continue;
        if (!item.applicable) {
            await db.query(
                 `UPDATE public.cst_customer_documents SET is_active = FALSE
                 WHERE company_id = $1 AND customer_id = $2
                   AND tab_key IN ('standard','tab4') AND LOWER(document_key) = LOWER($3) AND is_active = TRUE`,
                [cid, customerId, key]
            );
            continue;
        }
        const saved = await upsertCustomerDocument(db, {
            cid,
            customerId,
            docCategory: "standard",
            docKey: key,
            docName: STANDARD_KYC_LABELS[key] || key.toUpperCase(),
            docType: "Standard Statutory",
            docNumber: item.docNumber,
            applicable: true,
            isMandatory: key === "pan",
            attachment: item.attachment,
            verificationStatus: item.verificationStatus || "Pending",
            checkerRemark: item.checkerRemark || null,
            actorName,
            actorUserId
        });
        if (saved && item.attachment) {
            item.attachment = {
                name: saved.file_name || item.attachment.name,
                type: saved.mime_type || item.attachment.type,
                size: Number(saved.file_size || item.attachment.size || 0),
                document_id: saved.document_id,
                file_url: saved.file_url,
                storage_path: saved.storage_path || undefined
            };
        }
    }

    if (!bankDetails.applicable) {
        await db.query(
             `UPDATE public.cst_customer_documents SET is_active = FALSE
             WHERE company_id = $1 AND customer_id = $2 AND is_active = TRUE
               AND (tab_key = 'bank_cheque' OR (tab_key = 'tab4' AND LOWER(document_key) = 'bank_cancelled_cheque'))`,
            [cid, customerId]
        );
    } else {
        const savedChq = await upsertCustomerDocument(db, {
            cid,
            customerId,
            docCategory: "bank_cheque",
            docKey: "cancelled_cheque",
            docName: "Bank Cancelled Cheque",
            docType: bankDetails.bankName || "Bank Compliance",
            docNumber: bankDetails.accountNumber || bankDetails.ifscCode || "",
            applicable: true,
            isMandatory: false,
            attachment: bankDetails.cancelledCheque,
            verificationStatus: bankDetails.verificationStatus || "Pending",
            checkerRemark: bankDetails.checkerRemark || null,
            actorName,
            actorUserId
        });
        if (savedChq && bankDetails.cancelledCheque) {
            bankDetails.cancelledCheque = {
                name: savedChq.file_name || bankDetails.cancelledCheque.name,
                type: savedChq.mime_type || bankDetails.cancelledCheque.type,
                size: Number(savedChq.file_size || bankDetails.cancelledCheque.size || 0),
                document_id: savedChq.document_id,
                file_url: savedChq.file_url,
                storage_path: savedChq.storage_path || undefined
            };
        }
    }

    const activeOtherKeys = [];
    for (let i = 0; i < otherDocs.length; i++) {
        const od = otherDocs[i];
        activeOtherKeys.push(od.docKey);
        const savedOd = await upsertCustomerDocument(db, {
            cid,
            customerId,
            docCategory: "other",
            docKey: od.docKey,
            docName: od.docName || `Other Document ${i + 1}`,
            docType: od.docType || "Other",
            docNumber: od.docNumber,
            applicable: true,
            isMandatory: false,
            attachment: od.attachment,
            verificationStatus: od.verificationStatus || "Pending",
            checkerRemark: od.checkerRemark || null,
            actorName,
            actorUserId
        });
        if (savedOd && od.attachment) {
            od.attachment = {
                name: savedOd.file_name || od.attachment.name,
                type: savedOd.mime_type || od.attachment.type,
                size: Number(savedOd.file_size || od.attachment.size || 0),
                document_id: savedOd.document_id,
                file_url: savedOd.file_url,
                storage_path: savedOd.storage_path || undefined
            };
        }
    }
    if (activeOtherKeys.length) {
        await db.query(
            "UPDATE public.cst_customer_documents SET is_active = FALSE WHERE company_id = $1 AND customer_id = $2 AND tab_key = 'other' AND NOT (document_key = ANY($3::text[])) AND is_active = TRUE",
            [cid, customerId, activeOtherKeys]
        );
    } else {
        await db.query(
            "UPDATE public.cst_customer_documents SET is_active = FALSE WHERE company_id = $1 AND customer_id = $2 AND tab_key = 'other' AND is_active = TRUE",
            [cid, customerId]
        );
    }

    for (const reqDoc of additionalRequests) {
        const savedReq = await upsertCustomerDocument(db, {
            cid,
            customerId,
            docCategory: "additional_request",
            docKey: reqDoc.docKey,
            docName: reqDoc.docName,
            docType: "Additional Request",
            docNumber: reqDoc.docNumber || null,
            applicable: true,
            isMandatory: Boolean(reqDoc.isMandatory),
            attachment: reqDoc.attachment,
            verificationStatus: reqDoc.attachment && reqDoc.verificationStatus === "Requested" ? "Pending" : (reqDoc.verificationStatus || "Requested"),
            checkerRemark: reqDoc.checkerRemark || null,
            actorName,
            actorUserId
        });
        if (savedReq) {
            reqDoc.verificationStatus = savedReq.verification_status;
            if (reqDoc.attachment) {
                reqDoc.attachment = {
                    name: savedReq.file_name || reqDoc.attachment.name,
                    type: savedReq.mime_type || reqDoc.attachment.type,
                    size: Number(savedReq.file_size || reqDoc.attachment.size || 0),
                    document_id: savedReq.document_id,
                    file_url: savedReq.file_url,
                    storage_path: savedReq.storage_path || undefined
                };
            }
        }
    }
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

    try {
    if (urlPath.startsWith("/api/cst/")) {
        try {
            await ensureCstSchema(pool);
        } catch (err) {
            if (err?.code === "42P01") {
                return deny(res, 404, "CUSTOMER MASTER TABLE NOT INITIALIZED");
            }
            return deny(res, 500, `CUSTOMER SCHEMA ERROR: ${cleanStr(err?.message || "DATABASE ERROR", 160)}`);
        }
    }

    // -----------------------------------------
    // CST-01: OTHERS DOCUMENT TYPES LOOKUP
    // -----------------------------------------
    if (req.method === "GET" && urlPath === "/api/cst/doc-types") {
        if (!await canDo("MST_CUSTOMER", "VIEW")) return deny(res, 403, "CUSTOMER VIEW ACCESS DENIED");
        const r = await pool.query(
            `SELECT doc_type_id, company_id, type_name, is_system_default
             FROM public.customer_doc_types
             WHERE is_active = TRUE AND (company_id IS NULL OR company_id = $1)
             ORDER BY is_system_default DESC, type_name ASC`,
            [cid]
        );
        return sendJson(res, 200, { success: true, docTypes: r.rows });
    }

    if (req.method === "POST" && urlPath === "/api/cst/doc-types") {
        if (!await canDo("MST_CUSTOMER", "ENTRY")) return deny(res, 403, "CUSTOMER CREATE ACCESS DENIED");
        const d = await readBody(req, 64 * 1024);
        const typeName = cleanStr(d?.type_name || d?.typeName, 120);
        if (!typeName) return deny(res, 400, "DOCUMENT TYPE NAME IS REQUIRED");
        const dup = await pool.query(
            `SELECT doc_type_id, company_id, type_name, is_system_default
             FROM public.customer_doc_types
             WHERE is_active = TRUE AND (company_id IS NULL OR company_id = $1) AND LOWER(type_name) = LOWER($2)
             LIMIT 1`,
            [cid, typeName]
        );
        if (dup.rowCount) {
            return sendJson(res, 200, { success: true, docType: dup.rows[0] });
        }
        const ins = await pool.query(
            `INSERT INTO public.customer_doc_types (company_id, type_name, is_system_default, is_active, created_by)
             VALUES ($1, $2, FALSE, TRUE, $3)
             RETURNING doc_type_id, company_id, type_name, is_system_default`,
            [cid, typeName, actorName]
        );
        return sendJson(res, 201, { success: true, docType: ins.rows[0] });
    }

    // -----------------------------------------
    // CST-01: BINARY DOCUMENT PREVIEW / DOWNLOAD
    // -----------------------------------------
    const docDownloadMatch = urlPath.match(/^\/api\/cst\/documents\/(\d+)\/download$/);
    if (req.method === "GET" && docDownloadMatch) {
        if (!await canDo("MST_CUSTOMER", "VIEW")) return deny(res, 403, "DOCUMENT ACCESS DENIED");
        const docId = Number(docDownloadMatch[1]);
        const r = await pool.query(
            `SELECT document_id, file_name, mime_type, file_content, file_url
             FROM public.cst_customer_documents
             WHERE company_id = $1 AND document_id = $2`,
            [cid, docId]
        );
        if (!r.rowCount) return deny(res, 404, "DOCUMENT NOT FOUND");
        const row = r.rows[0];
        const params = new URL(req.url, "http://localhost").searchParams;
        const inline = params.get("preview") === "1";
        const safeName = cleanStr(row.file_name || `document-${docId}`, 180).replace(/["\r\n]/g, "_");
        const decoded = row.file_content ? {
            mimeType: cleanStr(row.mime_type, 120) || "application/octet-stream",
            buffer: Buffer.from(row.file_content)
        } : null;
        if (!decoded) return deny(res, 404, "DOCUMENT FILE PAYLOAD NOT FOUND");
        res.writeHead(200, {
            "Content-Type": row.mime_type || decoded.mimeType || "application/octet-stream",
            "Content-Length": String(decoded.buffer.length),
            "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${safeName}"`,
            "Cache-Control": "private, max-age=300"
        });
        res.end(decoded.buffer);
        return true;
    }

    // -----------------------------------------
    // CST-01: VERIFICATION DESK CHECKER QUEUE
    // -----------------------------------------
    if (req.method === "GET" && urlPath === "/api/cst/verification-queue") {
        if (!await canDo("MST_CUSTOMER", "VIEW")) return deny(res, 403, "VERIFICATION QUEUE ACCESS DENIED");
        const params = new URL(req.url, "http://localhost").searchParams;
        const vFilter = cleanStr(params.get("status"), 30).toLowerCase();
        const q = cleanStr(params.get("q"), 120).toLowerCase();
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
             WHERE c.company_id = $1
               AND ($2 = '' OR strpos(lower(coalesce(c.customer_code,'') || ' ' || coalesce(c.customer_name,'') || ' ' || coalesce(c.pan_number,'') || ' ' || coalesce(c.gstin_number,'') || ' ' || coalesce(c.maker_checked_by_name,'') || ' ' || coalesce(b.branch_name,'')), $2) > 0)
               AND ($3 = '' OR lower(coalesce(c.overall_verification_status,'Pending')) = $3)
             ORDER BY CASE lower(coalesce(c.overall_verification_status,'Pending'))
                 WHEN 'pending' THEN 1
                 WHEN 'rejected' THEN 2
                 ELSE 3 END,
                 c.modified_at DESC, c.customer_id DESC
             LIMIT 200`,
            [cid, q, vFilter]
        );
        const ids = r.rows.map(row => row.customer_id);
        const docsMap = await fetchCustomerDocumentsMeta(pool, cid, ids);
        const queue = r.rows.map(row => {
            const docs = docsMap.get(Number(row.customer_id)) || [];
            const tabStatus = row.tab_verification_status && typeof row.tab_verification_status === "object" ? row.tab_verification_status : {};
            const legacyTabs = row.tab_verifications && typeof row.tab_verifications === "object" ? row.tab_verifications : {};
            const confirmedTabs = ["tab1", "tab2", "tab3", "tab4", "tab5"].filter(tid =>
                Boolean(tabStatus[tid]?.makerChecked ?? legacyTabs[tid])
            ).length;
            const attachedCount = docs.filter(d => d.has_file).length;
            const pendingDocsCount = docs.filter(d => d.verification_status === "Pending").length;
            const rejectedDocsCount = docs.filter(d => d.verification_status === "Rejected").length;
            const requestedDocsCount = docs.filter(d => d.verification_status === "Requested").length;
            const verifiedDocsCount = docs.filter(d => d.verification_status === "Verified" || d.verification_status === "Overridden").length;
            return {
                ...enrichCustomerRow(row),
                documents: docs,
                confirmed_tabs_count: confirmedTabs,
                attached_docs_count: attachedCount,
                pending_docs_count: pendingDocsCount,
                rejected_docs_count: rejectedDocsCount,
                requested_docs_count: requestedDocsCount,
                verified_docs_count: verifiedDocsCount
            };
        });
        const companyContext = await fetchCompanyContext(pool, cid);
        return sendJson(res, 200, { success: true, queue, companyContext });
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
             WHERE c.company_id = $1
               AND ($2 = '' OR strpos(lower(coalesce(c.customer_code,'') || ' ' || coalesce(c.customer_name,'') || ' ' || coalesce(c.trade_name,'') || ' ' || coalesce(c.customer_type,'') || ' ' || coalesce(c.primary_contact_person,'') || ' ' || coalesce(c.mobile_number,'') || ' ' || coalesce(c.city,'') || ' ' || coalesce(c.state,'') || ' ' || coalesce(c.pan_number,'') || ' ' || coalesce(c.gstin_number,'') || ' ' || coalesce(b.branch_name,'') || ' ' || coalesce(b.branch_code,'')), $2) > 0)
               AND ($3 = '' OR lower(coalesce(c.customer_status,'')) = lower($3))
             ORDER BY c.customer_id DESC
             LIMIT 200`,
            [cid, q, statusFilter]
        );
        const docsMap = await fetchCustomerDocumentsMeta(pool, cid, r.rows.map(row => row.customer_id));
        const customers = r.rows.map(row => ({
            ...enrichCustomerRow(row),
            documents: docsMap.get(Number(row.customer_id)) || []
        }));
        const companyContext = await fetchCompanyContext(pool, cid);
        return sendJson(res, 200, { success: true, customers, companyContext });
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
        const docsMap = await fetchCustomerDocumentsMeta(pool, cid, [id]);
        const companyContext = await fetchCompanyContext(pool, cid);
        return sendJson(res, 200, {
            success: true,
            customer: { ...enrichCustomerRow(r.rows[0]), documents: docsMap.get(id) || [] },
            companyContext
        });
    }

    if (req.method === "POST" && urlPath === "/api/cst/customers/bulk-delete") {
        if (!await canDo("MST_CUSTOMER", "EDIT")) return deny(res, 403, "CUSTOMER DELETE ACCESS DENIED");
        const d = await readBody(req, 8 * 1024 * 1024);
        const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
        if (!ids.length) return deny(res, 400, "NO CUSTOMER IDS PROVIDED");
        let deletedCount = 0;
        for (let i = 0; i < ids.length; i += 500) {
            const batch = ids.slice(i, i + 500);
            const r = await pool.query(
                `UPDATE public.customers
                 SET customer_status = 'Inactive', updated_at = NOW()
                 WHERE company_id = $1 AND customer_id = ANY($2::bigint[])
                 RETURNING customer_id`,
                [cid, batch]
            );
            deletedCount += r.rowCount;
        }
        return sendJson(res, 200, { success: true, deletedCount, skipped: [], message: `Deactivated ${deletedCount} customer(s).` });
    }

    // -----------------------------------------
    // CST-01: SAVE CUSTOMER (SINGLE-ROW + CUSTOMER_DOCUMENTS + MAKER-CHECKER)
    // -----------------------------------------
    if (req.method === "POST" && urlPath === "/api/cst/customers/save") {
        const d = await readBody(req, 12 * 1024 * 1024);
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
        if (kycDocs.pan.applicable) {
            if (!kycDocs.pan.docNumber) return deny(res, 400, "PAN NUMBER IS REQUIRED WHEN PAN IS APPLICABLE");
            if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(kycDocs.pan.docNumber)) {
                return deny(res, 400, "INVALID PAN FORMAT (E.G. ABCDE1234F)");
            }
        }
        if (kycDocs.gstin.applicable && kycDocs.gstin.docNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(kycDocs.gstin.docNumber)) {
            return deny(res, 400, "INVALID GSTIN FORMAT");
        }

        const bankDetails = sanitizeBankDetails(d.bank_details, actorName);
        const otherDocs = sanitizeOtherDocuments(d.other_documents, actorName);
        const additionalRequests = sanitizeAdditionalDocRequests(d.additional_doc_requests);
        const branchAddresses = sanitizeBranchAddresses(d.branch_addresses);
        const { statusOut: tabVerificationStatus, legacyOut: tabVerifications } = sanitizeTabVerificationStatus(
            d.tab_verification_status,
            d.tab_verifications,
            actorName,
            user.user_id
        );
        const anyMakerChecked = ["tab1", "tab2", "tab3", "tab4", "tab5"].some(k => tabVerificationStatus[k]?.makerChecked);
        const makerCheckedByUserId = anyMakerChecked ? (Number(d.maker_checked_by_user_id) || Number(user.user_id) || null) : null;
        const makerCheckedByName = anyMakerChecked ? (cleanStr(d.maker_checked_by_name, 120) || actorName) : null;

        const creditDays = Math.max(0, Math.trunc(cleanNum(d.credit_days, 0) || 0));
        const creditLimit = Math.max(0, cleanNum(d.credit_limit, 0) || 0);
        const turnover2y = cleanNum(d.turnover_last_2_years, null);
        const projectedMonthly = cleanNum(d.projected_monthly_business, null);
        const overallStatus = VERIFICATION_STATUSES.has(d.overall_verification_status) ? d.overall_verification_status : "Pending";
        const verifiedBy = overallStatus === "Pending" ? cleanStr(d.verified_by, 80) : (cleanStr(d.verified_by, 80) || actorName);

        const db = await pool.connect();
        try {
            await db.query("BEGIN");
            await db.query("SET LOCAL statement_timeout = '20000'");
            await db.query("SELECT pg_advisory_xact_lock($1::int, $2::int)", [71401, cid]);

            const resolvedBranch = await resolveCompanyBranchId(db, d.branch_id);
            const resolvedBranchId = resolvedBranch ? resolvedBranch.branch_id : (session.branchId || null);

            let saved;
            if (isEdit) {
                const custId = Number(d.customer_id);
                if (!Number.isSafeInteger(custId) || custId < 1) throw Object.assign(new Error("INVALID CUSTOMER ID"), { statusCode: 400 });
                const existing = await db.query(
                    "SELECT customer_id, branch_id, overall_verification_status, verification_date, created_by_user_id FROM public.customers WHERE company_id = $1 AND customer_id = $2",
                    [cid, custId]
                );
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
                        address_proof_number = $58,
                        udyam_number = $35, iec_number = $36, epfo_number = $37, esic_number = $38,
                        master_agreement_number = $39, kyc_documents = $40::jsonb, bank_details = $41::jsonb,
                        other_documents = $59::jsonb, additional_doc_requests = $60::jsonb,
                        payment_terms = $42, credit_days = $43, credit_limit = $44, default_currency = $45,
                        tds_applicable = $46, tds_section = $47, gst_treatment = $48, default_billing_cycle = $49,
                        turnover_last_2_years = $50, projected_monthly_business = $51,
                        tab_verifications = $52::jsonb, tab_verification_status = $61::jsonb,
                        maker_checked_by = $62,
                        maker_checked_by_name = $64,
                        maker_checked_at = CASE WHEN $62 IS NOT NULL THEN COALESCE(maker_checked_at, NOW()) ELSE NULL END,
                        modified_by = $53, modified_at = NOW(),
                        overall_verification_status = $54, verified_by = $55,
                        verification_date = CASE WHEN $56::boolean THEN NOW() WHEN $54 = 'Pending' THEN NULL ELSE verification_date END,
                        verified_by_user_id = CASE WHEN $56::boolean THEN $63 ELSE verified_by_user_id END,
                        verified_at = CASE WHEN $56::boolean THEN NOW() WHEN $54 = 'Pending' THEN NULL ELSE verified_at END
                     WHERE company_id = $1 AND customer_id = $2
                     RETURNING *`,
                    [
                        cid, custId,
                        customerName, nullableStr(d.customer_type, 60), nullableStr(d.legal_entity_type, 60), nullableStr(d.trade_name, 250),
                        nullableStr(d.group_parent_company, 250), cleanStr(d.customer_status, 30) || "Active", nullableStr(d.customer_since, 20), nullableStr(d.industry_sector, 120),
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
                        finalBranchId,
                        nullableStr(kycDocs.address_proof.docNumber, 120),
                        JSON.stringify(otherDocs), JSON.stringify(additionalRequests), JSON.stringify(tabVerificationStatus),
                        makerCheckedByUserId, Number(user.user_id) || null, makerCheckedByName
                    ]
                );
                saved = r.rows[0];
            } else {
                const yr = new Date().getFullYear();
                const nextSeqRes = await db.query(
                    `SELECT COALESCE(MAX(NULLIF((regexp_match(customer_code, '([0-9]+)$'))[1], '')::bigint), 0) + 1 AS next_seq
                     FROM public.customers WHERE company_id = $1`,
                    [cid]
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
                        pan_number, gstin_number, tan_number, cin_llpin_number, address_proof_number,
                        udyam_number, iec_number, epfo_number, esic_number,
                        master_agreement_number, kyc_documents, bank_details, other_documents, additional_doc_requests,
                        payment_terms, credit_days, credit_limit, default_currency,
                        tds_applicable, tds_section, gst_treatment, default_billing_cycle,
                        turnover_last_2_years, projected_monthly_business,
                        tab_verifications, tab_verification_status,
                        created_by, created_by_user_id, created_at,
                        maker_checked_by, maker_checked_by_name, maker_checked_at,
                        modified_by, modified_at,
                        overall_verification_status, verified_by, verification_date,
                        verified_by_user_id, verified_at
                     ) VALUES (
                        $1, $2, $3,
                        $4, $5, $6, $7,
                        $8, $9, $10, $11,
                        $12, $13, $14,
                        $15, $16, $17, $18,
                        $19, $20, $21, $22,
                        $23, $24, $25, $26,
                        $27, $28, $29, $30, $31::jsonb,
                        $32, $33, $34, $35, $57,
                        $36, $37, $38, $39,
                        $40, $41::jsonb, $42::jsonb, $58::jsonb, $59::jsonb,
                        $43, $44, $45, $46,
                        $47, $48, $49, $50,
                        $51, $52,
                        $53::jsonb, $60::jsonb,
                        $54, $61, NOW(),
                        $62, $63, CASE WHEN $62 IS NOT NULL THEN NOW() ELSE NULL END,
                        $54, NOW(),
                        $55, $56, CASE WHEN $55 <> 'Pending' THEN NOW() ELSE NULL END,
                        CASE WHEN $55 <> 'Pending' THEN $61 ELSE NULL END,
                        CASE WHEN $55 <> 'Pending' THEN NOW() ELSE NULL END
                     ) RETURNING *`,
                    [
                        cid, resolvedBranchId, customerCode,
                        customerName, nullableStr(d.customer_type, 60), nullableStr(d.legal_entity_type, 60), nullableStr(d.trade_name, 250),
                        nullableStr(d.group_parent_company, 250), cleanStr(d.customer_status, 30) || "Active", nullableStr(d.customer_since, 20), nullableStr(d.industry_sector, 120),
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
                        overallStatus, nullableStr(verifiedBy, 80),
                        nullableStr(kycDocs.address_proof.docNumber, 120),
                        JSON.stringify(otherDocs), JSON.stringify(additionalRequests), JSON.stringify(tabVerificationStatus),
                        Number(user.user_id) || null, makerCheckedByUserId, makerCheckedByName
                    ]
                );
                saved = r.rows[0];
            }

            await syncAllCustomerDocuments(db, {
                cid,
                customerId: saved.customer_id,
                actorName,
                actorUserId: Number(user.user_id) || null,
                kycDocs,
                bankDetails,
                otherDocs,
                additionalRequests
            });

            await db.query(
                `UPDATE public.customers
                 SET kyc_documents = $1::jsonb, bank_details = $2::jsonb, other_documents = $3::jsonb, additional_doc_requests = $4::jsonb
                 WHERE company_id = $5 AND customer_id = $6`,
                [JSON.stringify(kycDocs), JSON.stringify(bankDetails), JSON.stringify(otherDocs), JSON.stringify(additionalRequests), cid, saved.customer_id]
            );

            const joined = await db.query(
                `SELECT c.*, b.branch_code, b.branch_name, b.city AS branch_city, b.state AS branch_state, b.is_default AS branch_is_default, b.is_active AS branch_is_active
                 FROM public.customers c
                 LEFT JOIN public.branch_master b ON b.company_id = c.company_id AND b.branch_id = c.branch_id
                 WHERE c.company_id = $1 AND c.customer_id = $2`,
                [cid, saved.customer_id]
            );
            const docsMap = await fetchCustomerDocumentsMeta(db, cid, [saved.customer_id]);
            await db.query("COMMIT");
            const companyContext = await fetchCompanyContext(pool, cid);
            return sendJson(res, isEdit ? 200 : 201, {
                success: true,
                customer: { ...enrichCustomerRow(joined.rows[0] || saved), documents: docsMap.get(Number(saved.customer_id)) || [] },
                companyContext
            });
        } catch (err) {
            try { await db.query("ROLLBACK"); } catch {}
            return deny(res, err.statusCode || 500, err.statusCode ? err.message : (err.message || "CUSTOMER SAVE FAILED"));
        } finally {
            db.release();
        }
    }

    // -----------------------------------------
    // CST-01: CUSTOMER VERIFICATION DESK ACTIONS (CHECKER + SUPERADMIN OVERRIDE)
    // -----------------------------------------
    const cstVerifyMatch = urlPath.match(/^\/api\/cst\/customers\/(\d+)\/verify$/);
    if (req.method === "POST" && cstVerifyMatch) {
        const custId = Number(cstVerifyMatch[1]);
        const d = await readBody(req, 12 * 1024 * 1024);
        if (!d || typeof d !== "object") return deny(res, 400, "INVALID REQUEST BODY");
        const action = cleanStr(d.action, 50);
        if (!action) return deny(res, 400, "VERIFICATION ACTION IS REQUIRED");

        const db = await pool.connect();
        try {
            await db.query("BEGIN");
            await db.query("SET LOCAL statement_timeout = '20000'");
            const curRes = await db.query("SELECT * FROM public.customers WHERE company_id = $1 AND customer_id = $2 FOR UPDATE", [cid, custId]);
            if (!curRes.rowCount) {
                await db.query("ROLLBACK");
                return deny(res, 404, "CUSTOMER NOT FOUND");
            }
            const cur = curRes.rows[0];

            // Future-ready RBAC: Superadmin bypasses Maker-Checker restriction for single-login operation
            if (action !== "submit_additional_doc" && !user.is_super_admin) {
                const permitted = (await canDo("MST_CUSTOMER", "VERIFY")) || (await canDo("MST_CUSTOMER", "EDIT"));
                if (!permitted) {
                    await db.query("ROLLBACK");
                    return deny(res, 403, "CHECKER VERIFICATION ACCESS DENIED");
                }
                if (cur.created_by_user_id && Number(cur.created_by_user_id) === Number(user.user_id)) {
                    await db.query("ROLLBACK");
                    return deny(res, 403, "SELF-VERIFICATION BLOCKED: ANOTHER CHECKER MUST VERIFY THIS ENTRY");
                }
            }

            const kycDocs = cur.kyc_documents && typeof cur.kyc_documents === "object" ? { ...cur.kyc_documents } : {};
            const bankDetails = cur.bank_details && typeof cur.bank_details === "object" ? { ...cur.bank_details } : {};
            const otherDocs = Array.isArray(cur.other_documents) ? [...cur.other_documents] : [];
            const additionalRequests = Array.isArray(cur.additional_doc_requests) ? [...cur.additional_doc_requests] : [];
            const tabVerificationStatus = cur.tab_verification_status && typeof cur.tab_verification_status === "object"
                ? { ...cur.tab_verification_status }
                : {};
            let overallStatus = cur.overall_verification_status || "Pending";
            let verificationRemarks = cur.verification_remarks || null;
            let superadminOverride = cur.superadmin_override && typeof cur.superadmin_override === "object" ? { ...cur.superadmin_override } : {};
            const nowIso = new Date().toISOString();

            if (action === "approve_doc" || action === "reject_doc") {
                const isReject = action === "reject_doc";
                const remark = cleanStr(d.remark, 500);
                if (isReject && !remark) throw Object.assign(new Error("REJECTION REMARK IS REQUIRED"), { statusCode: 400 });
                const docId = cleanNum(d.document_id, null);
                const newDocStatus = isReject ? "Rejected" : "Verified";

                const docRes = docId
                    ? await db.query(
                        `UPDATE public.cst_customer_documents
                         SET verification_status = $1, verifier_remark = $2,
                             verified_by = $4, verified_by_name = $3, verified_at = NOW()
                         WHERE company_id = $5 AND customer_id = $6 AND document_id = $7 AND is_active = TRUE
                         RETURNING *,
                                   CASE WHEN tab_key = 'tab4' AND LOWER(document_key) = 'bank_cancelled_cheque' THEN 'bank_cheque'
                                        WHEN tab_key = 'tab4' THEN 'standard' ELSE tab_key END AS doc_category,
                                   CASE WHEN LOWER(document_key) = 'bank_cancelled_cheque' THEN 'cancelled_cheque'
                                        ELSE LOWER(document_key) END AS doc_key,
                                   document_name AS doc_name, document_type AS doc_type, document_number AS doc_number,
                                   verifier_remark AS checker_remark, uploaded_by_name AS uploaded_by,
                                   uploaded_by AS uploaded_by_user_id, verified_by_name AS verified_by,
                                   verified_by AS verified_by_user_id`,
                        [newDocStatus, nullableStr(remark, 500), actorName, Number(user.user_id) || null, cid, custId, docId]
                    )
                    : await db.query(
                        `UPDATE public.cst_customer_documents
                         SET verification_status = $1, verifier_remark = $2,
                             verified_by = $4, verified_by_name = $3, verified_at = NOW()
                         WHERE company_id = $5 AND customer_id = $6 AND tab_key IN ($7, 'tab4')
                           AND (LOWER(document_key) = LOWER($8) OR ($8 = 'cancelled_cheque' AND LOWER(document_key) = 'bank_cancelled_cheque'))
                           AND is_active = TRUE
                         RETURNING *,
                                   CASE WHEN tab_key = 'tab4' AND LOWER(document_key) = 'bank_cancelled_cheque' THEN 'bank_cheque'
                                        WHEN tab_key = 'tab4' THEN 'standard' ELSE tab_key END AS doc_category,
                                   CASE WHEN LOWER(document_key) = 'bank_cancelled_cheque' THEN 'cancelled_cheque'
                                        ELSE LOWER(document_key) END AS doc_key,
                                   document_name AS doc_name, document_type AS doc_type, document_number AS doc_number,
                                   verifier_remark AS checker_remark, uploaded_by_name AS uploaded_by,
                                   uploaded_by AS uploaded_by_user_id, verified_by_name AS verified_by,
                                   verified_by AS verified_by_user_id`,
                        [newDocStatus, nullableStr(remark, 500), actorName, Number(user.user_id) || null, cid, custId, cleanStr(d.doc_category, 40), cleanStr(d.doc_key, 80)]
                    );
                if (!docRes.rowCount) throw Object.assign(new Error("DOCUMENT RECORD NOT FOUND"), { statusCode: 404 });
                const uDoc = docRes.rows[0];
                if (uDoc.doc_category === "standard" && kycDocs[uDoc.doc_key]) {
                    kycDocs[uDoc.doc_key] = { ...kycDocs[uDoc.doc_key], verificationStatus: newDocStatus, checkerRemark: remark, verifiedBy: actorName };
                } else if (uDoc.doc_category === "bank_cheque") {
                    bankDetails.verificationStatus = newDocStatus;
                    bankDetails.checkerRemark = remark;
                    bankDetails.verifiedBy = actorName;
                } else if (uDoc.doc_category === "other") {
                    const idx = otherDocs.findIndex(o => o.docKey === uDoc.doc_key);
                    if (idx >= 0) otherDocs[idx] = { ...otherDocs[idx], verificationStatus: newDocStatus, checkerRemark: remark, verifiedBy: actorName };
                } else if (uDoc.doc_category === "additional_request") {
                    const idx = additionalRequests.findIndex(r => r.docKey === uDoc.doc_key);
                    if (idx >= 0) additionalRequests[idx] = { ...additionalRequests[idx], verificationStatus: newDocStatus, checkerRemark: remark || additionalRequests[idx].checkerRemark, verifiedBy: actorName, verifiedAt: nowIso };
                }
                if (isReject) {
                    overallStatus = "Rejected";
                    verificationRemarks = `${uDoc.doc_name}: ${remark}`;
                }
            } else if (action === "approve_tab" || action === "reject_tab") {
                const tabId = cleanStr(d.tab_id, 20);
                if (!TAB_IDS.includes(tabId)) throw Object.assign(new Error("INVALID TAB IDENTIFIER"), { statusCode: 400 });
                const isReject = action === "reject_tab";
                const remark = cleanStr(d.remark, 500);
                if (isReject && !remark) throw Object.assign(new Error("TAB REJECTION REMARK IS REQUIRED"), { statusCode: 400 });
                const prev = tabVerificationStatus[tabId] && typeof tabVerificationStatus[tabId] === "object" ? tabVerificationStatus[tabId] : {};
                tabVerificationStatus[tabId] = {
                    ...prev,
                    makerChecked: Boolean(prev.makerChecked ?? cur.tab_verifications?.[tabId]),
                    checkerStatus: isReject ? "Rejected" : "Approved",
                    checkerRemark: remark,
                    checkerBy: actorName,
                    checkerUserId: Number(user.user_id) || null,
                    checkerAt: nowIso
                };
                if (isReject) {
                    overallStatus = "Rejected";
                    verificationRemarks = `${tabId.toUpperCase()}: ${remark}`;
                }
            } else if (action === "request_additional_doc") {
                const docName = cleanStr(d.doc_name, 180);
                if (!docName) throw Object.assign(new Error("REQUESTED DOCUMENT NAME IS REQUIRED"), { statusCode: 400 });
                const remark = cleanStr(d.remark, 500);
                const isMandatory = Boolean(d.is_mandatory);
                const docKey = cleanStr(d.doc_key, 80) || `req_${Date.now()}`;
                const savedReq = await upsertCustomerDocument(db, {
                    cid,
                    customerId: custId,
                    docCategory: "additional_request",
                    docKey,
                    docName,
                    docType: "Additional Request",
                    docNumber: null,
                    applicable: true,
                    isMandatory,
                    attachment: null,
                    verificationStatus: "Requested",
                    checkerRemark: remark || "Additional compliance document requested by Checker",
                    actorName,
                    actorUserId: Number(user.user_id) || null
                });
                const idx = additionalRequests.findIndex(r => r.docKey === docKey);
                const reqEntry = {
                    docKey,
                    docName,
                    docNumber: "",
                    isMandatory,
                    checkerRemark: remark,
                    attachment: null,
                    verificationStatus: "Requested",
                    requestedBy: actorName,
                    requestedAt: nowIso,
                    document_id: savedReq.document_id
                };
                if (idx >= 0) additionalRequests[idx] = reqEntry;
                else additionalRequests.push(reqEntry);
                overallStatus = "Pending";
                verificationRemarks = remark || `Additional Document Requested: ${docName}`;
            } else if (action === "submit_additional_doc") {
                const docKey = cleanStr(d.doc_key, 80);
                if (!docKey) throw Object.assign(new Error("DOCUMENT KEY IS REQUIRED"), { statusCode: 400 });
                const att = sanitizeAttachment(d.attachment);
                const docNumber = cleanStr(d.doc_number, 100).toUpperCase();
                if (!att && !docNumber) throw Object.assign(new Error("DOCUMENT NUMBER OR FILE ATTACHMENT IS REQUIRED"), { statusCode: 400 });
                const idx = additionalRequests.findIndex(r => r.docKey === docKey);
                const reqName = idx >= 0 ? additionalRequests[idx].docName : cleanStr(d.doc_name, 180) || "Additional Document";
                const isMandatory = idx >= 0 ? Boolean(additionalRequests[idx].isMandatory) : false;
                const savedSub = await upsertCustomerDocument(db, {
                    cid,
                    customerId: custId,
                    docCategory: "additional_request",
                    docKey,
                    docName: reqName,
                    docType: "Additional Request",
                    docNumber,
                    applicable: true,
                    isMandatory,
                    attachment: att,
                    verificationStatus: "Pending",
                    checkerRemark: idx >= 0 ? additionalRequests[idx].checkerRemark : null,
                    actorName,
                    actorUserId: Number(user.user_id) || null
                });
                if (idx >= 0) {
                    additionalRequests[idx] = {
                        ...additionalRequests[idx],
                        docNumber,
                        attachment: att ? { name: savedSub.file_name || att.name, type: savedSub.mime_type || att.type, size: Number(savedSub.file_size || att.size || 0), document_id: savedSub.document_id, file_url: savedSub.file_url } : additionalRequests[idx].attachment,
                        verificationStatus: "Pending"
                    };
                }
            } else if (action === "approve_customer") {
                const remark = cleanStr(d.remark, 500);
                overallStatus = "Verified";
                verificationRemarks = remark || "Approved by Verification Desk";
                await db.query(
                    `UPDATE public.cst_customer_documents
                     SET verification_status = 'Verified', verified_by = $4, verified_by_name = $3, verified_at = NOW()
                     WHERE company_id = $1 AND customer_id = $2 AND verification_status = 'Pending' AND is_active = TRUE`,
                    [cid, custId, actorName, Number(user.user_id) || null]
                );
                for (const k of KYC_KEYS) {
                    if (kycDocs[k]?.applicable && kycDocs[k].verificationStatus === "Pending") {
                        kycDocs[k].verificationStatus = "Verified";
                        kycDocs[k].verifiedBy = actorName;
                    }
                }
                if (bankDetails.applicable && bankDetails.verificationStatus === "Pending") {
                    bankDetails.verificationStatus = "Verified";
                    bankDetails.verifiedBy = actorName;
                }
                otherDocs.forEach(od => {
                    if (od.verificationStatus === "Pending") { od.verificationStatus = "Verified"; od.verifiedBy = actorName; }
                });
                additionalRequests.forEach(reqDoc => {
                    if (reqDoc.verificationStatus === "Pending") { reqDoc.verificationStatus = "Verified"; reqDoc.verifiedBy = actorName; reqDoc.verifiedAt = nowIso; }
                });
                ["tab1", "tab2", "tab3", "tab4", "tab5"].forEach(tid => {
                    const prev = tabVerificationStatus[tid] || {};
                    if (prev.makerChecked) {
                        tabVerificationStatus[tid] = { ...prev, checkerStatus: "Approved", checkerBy: actorName, checkerUserId: Number(user.user_id) || null, checkerAt: nowIso };
                    }
                });
            } else if (action === "reject_customer") {
                const remark = cleanStr(d.remark, 600);
                if (!remark) throw Object.assign(new Error("REJECTION REMARK IS REQUIRED TO RETURN ENTRY TO MAKER"), { statusCode: 400 });
                overallStatus = "Rejected";
                verificationRemarks = remark;
            } else if (action === "superadmin_override") {
                if (!user.is_super_admin) {
                    const canOverride = await canDo("MST_CUSTOMER", "VERIFY");
                    if (!canOverride) throw Object.assign(new Error("SUPERADMIN / MANAGEMENT OVERRIDE ACCESS REQUIRED"), { statusCode: 403 });
                }
                const reason = cleanStr(d.override_reason, 600);
                const declarationAtt = sanitizeAttachment(d.declaration_attachment);
                if (!reason) throw Object.assign(new Error("OVERRIDE JUSTIFICATION REASON IS REQUIRED"), { statusCode: 400 });
                if (!declarationAtt || !declarationAtt.dataUrl) {
                    throw Object.assign(new Error("SIGNED DECLARATION DOCUMENT ATTACHMENT (PDF/JPG) IS MANDATORY FOR SUPERADMIN OVERRIDE"), { statusCode: 400 });
                }
                const savedDecl = await upsertCustomerDocument(db, {
                    cid,
                    customerId: custId,
                    docCategory: "override_declaration",
                    docKey: "signed_declaration",
                    docName: "Signed Management Override Declaration",
                    docType: "Signed Declaration",
                    docNumber: cleanStr(d.declaration_ref, 80) || "OVERRIDE-DECL",
                    applicable: true,
                    isMandatory: true,
                    attachment: declarationAtt,
                    verificationStatus: "Overridden",
                    checkerRemark: reason,
                    actorName,
                    actorUserId: Number(user.user_id) || null,
                    verifiedBy: actorName,
                    verifiedByUserId: Number(user.user_id) || null,
                    verifiedAt: nowIso
                });
                await db.query(
                    `UPDATE public.cst_customer_documents
                     SET verification_status = CASE WHEN verification_status IN ('Pending','Rejected') THEN 'Verified' ELSE verification_status END,
                         verified_by = COALESCE(verified_by, $4),
                         verified_by_name = COALESCE(verified_by_name, $3),
                         verified_at = COALESCE(verified_at, NOW())
                     WHERE company_id = $1 AND customer_id = $2 AND tab_key <> 'override_declaration' AND is_active = TRUE`,
                    [cid, custId, actorName, Number(user.user_id) || null]
                );
                overallStatus = "Verified";
                verificationRemarks = `SUPERADMIN OVERRIDE APPROVED: ${reason}`;
                superadminOverride = {
                    overridden: true,
                    reason,
                    document_id: savedDecl.document_id,
                    file_name: savedDecl.file_name || declarationAtt.name,
                    file_url: savedDecl.file_url,
                    overridden_by: actorName,
                    overridden_by_user_id: Number(user.user_id) || null,
                    overridden_at: nowIso
                };
            } else {
                throw Object.assign(new Error("UNSUPPORTED VERIFICATION ACTION"), { statusCode: 400 });
            }

            const upd = await db.query(
                `UPDATE public.customers
                 SET kyc_documents = $3::jsonb,
                     bank_details = $4::jsonb,
                     other_documents = $5::jsonb,
                     additional_doc_requests = $6::jsonb,
                     tab_verification_status = $7::jsonb,
                     overall_verification_status = $8,
                     verification_remarks = $9,
                     superadmin_override = $10::jsonb,
                     verified_by = CASE WHEN $8 <> 'Pending' THEN $11 ELSE verified_by END,
                     verified_by_user_id = CASE WHEN $8 <> 'Pending' THEN $12 ELSE verified_by_user_id END,
                     verified_at = CASE WHEN $8 <> 'Pending' THEN NOW() ELSE verified_at END,
                     verification_date = CASE WHEN $8 <> 'Pending' THEN NOW() ELSE verification_date END,
                     modified_by = $11,
                     modified_at = NOW()
                 WHERE company_id = $1 AND customer_id = $2
                 RETURNING *`,
                [
                    cid, custId,
                    JSON.stringify(kycDocs),
                    JSON.stringify(bankDetails),
                    JSON.stringify(otherDocs),
                    JSON.stringify(additionalRequests),
                    JSON.stringify(tabVerificationStatus),
                    overallStatus,
                    verificationRemarks,
                    JSON.stringify(superadminOverride),
                    actorName,
                    Number(user.user_id) || null
                ]
            );
            const joined = await db.query(
                `SELECT c.*, b.branch_code, b.branch_name, b.city AS branch_city, b.state AS branch_state, b.is_default AS branch_is_default, b.is_active AS branch_is_active
                 FROM public.customers c
                 LEFT JOIN public.branch_master b ON b.company_id = c.company_id AND b.branch_id = c.branch_id
                 WHERE c.company_id = $1 AND c.customer_id = $2`,
                [cid, custId]
            );
            const docsMap = await fetchCustomerDocumentsMeta(db, cid, [custId]);
            await db.query("COMMIT");
            return sendJson(res, 200, {
                success: true,
                customer: { ...enrichCustomerRow(joined.rows[0] || upd.rows[0]), documents: docsMap.get(custId) || [] }
            });
        } catch (err) {
            try { await db.query("ROLLBACK"); } catch {}
            return deny(res, err.statusCode || 500, err.statusCode ? err.message : (err.message || "VERIFICATION ACTION FAILED"));
        } finally {
            db.release();
        }
    }

    // -----------------------------------------
    // ENQ-01: LIST / SEARCH ENQUIRIES
    // -----------------------------------------
    if (req.method === "GET" && urlPath === "/api/enq/enquiries") {
        if (!await canDo("OPS_ENQUIRY", "VIEW")) return deny(res, 403, "ENQUIRY VIEW ACCESS DENIED");
        if (!user?.is_super_admin && session.branchId && !await hasBranchAccess(user, cid, session.branchId)) {
            return deny(res, 403, "BRANCH ACCESS DENIED");
        }
        await crmEmpApi.ensureSchema(pool);
        await enquiryDbApi.ensureSchema(pool);
        const params = new URL(req.url, "http://localhost").searchParams;
        const q = cleanStr(params.get("q"), 120).toLowerCase();
        const statusFilter = cleanStr(params.get("status"), 30);
        const customerIdFilter = cleanNum(params.get("customer_id"), null);
        const leadIdFilter = cleanNum(params.get("lead_id"), null);
        const r = await pool.query(
            `SELECT e.*,
                    c.customer_code AS linked_customer_code,
                    COALESCE(l.lead_code, c.customer_code, e.customer_code) AS linked_source_code,
                    l.lead_code AS linked_lead_code,
                    ls.source_name AS linked_lead_source_name,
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
                    ab.is_active AS assigned_branch_is_active,
                    et.master_name AS enquiry_type_name,
                    gc.master_name AS cargo_category_name,
                    COALESCE(NULLIF(e.from_city,''), e.from_pincode) AS origin_display,
                    COALESCE(NULLIF(e.to_city,''), e.to_pincode) AS destination_display
             FROM public.enquiries e
             LEFT JOIN public.customers c ON c.company_id = e.company_id AND c.customer_id = e.customer_id
             LEFT JOIN public.leads l ON l.company_id = e.company_id AND l.lead_id = e.lead_id
             LEFT JOIN public.lead_sources ls ON ls.company_id = e.company_id AND ls.source_id = e.lead_source_id
             LEFT JOIN public.lead_channels lc ON lc.company_id = e.company_id AND lc.channel_id = e.lead_channel_id
             LEFT JOIN public.employees rec_emp ON rec_emp.company_id = e.company_id AND rec_emp.employee_id = e.received_by_employee_id
             LEFT JOIN public.employees han_emp ON han_emp.company_id = e.company_id AND han_emp.employee_id = e.handled_by_employee_id
             LEFT JOIN public.mst_enquiry_types et ON et.enquiry_type_id = e.enquiry_type_id
             LEFT JOIN public.mst_goods_categories gc ON gc.goods_category_id = e.primary_goods_category_id
             LEFT JOIN public.branch_master ab
               ON ab.company_id = e.company_id
              AND ab.branch_id = COALESCE(
                  e.assigned_branch_id,
                  e.branch_id,
                  (SELECT bm.branch_id FROM public.branch_master bm WHERE bm.company_id = e.company_id AND bm.is_active = TRUE ORDER BY bm.is_default DESC, bm.branch_id ASC LIMIT 1)
              )
             WHERE e.company_id = $1
               AND ($2 = '' OR strpos(lower(coalesce(e.enquiry_number,'') || ' ' || coalesce(e.customer_name,'') || ' ' || coalesce(e.customer_code,'') || ' ' || coalesce(e.commodity_name,'') || ' ' || coalesce(e.load_type,'') || ' ' || coalesce(e.enquiry_source,'') || ' ' || coalesce(e.lead_source,'') || ' ' || coalesce(l.lead_code,'') || ' ' || coalesce(l.company_name,'') || ' ' || coalesce(lc.channel_name,'') || ' ' || coalesce(han_emp.employee_name,'') || ' ' || coalesce(ab.branch_name,'') || ' ' || coalesce(ab.branch_code,'')), $2) > 0)
               AND ($3 = '' OR lower(coalesce(e.enquiry_status,'')) = lower($3))
               AND ($4::bigint IS NULL OR e.customer_id = $4)
               AND ($5::bigint IS NULL OR e.lead_id = $5)
             ORDER BY e.enquiry_id DESC
             LIMIT 200`,
            [cid, q, statusFilter, customerIdFilter, leadIdFilter]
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
        await enquiryDbApi.ensureSchema(pool);
        const relations = await enquiryDbApi.hydrateEnquiryRelations(pool, cid, id);
        return sendJson(res, 200, {
            success: true,
            enquiry: {
                ...row,
                ...(relations || {}),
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
    // ENQ-01: QUICK-CREATE MINIMUM LEAD RECORD
    // -----------------------------------------
    if (req.method === "POST" && urlPath === "/api/enq/enquiries/create-lead") {
        if (!await canDo("OPS_ENQUIRY", "ENTRY")) return deny(res, 403, "ENQUIRY CREATE ACCESS DENIED");
        const d = await readBody(req, 64 * 1024);
        const companyName = cleanStr(d?.company_name, 240);
        const contactPerson = cleanStr(d?.contact_person_name, 180);
        const contactNumber = cleanStr(d?.contact_number, 60);
        const address = cleanStr(d?.address, 1000);
        const sourceId = d?.source_id ? Number(d.source_id) : null;
        if (!companyName) return deny(res, 400, "COMPANY NAME IS REQUIRED TO CREATE LEAD");
        if (!contactPerson) return deny(res, 400, "CONTACT PERSON IS REQUIRED TO CREATE LEAD");
        if (!contactNumber) return deny(res, 400, "CONTACT NUMBER IS REQUIRED TO CREATE LEAD");
        let sourceName = "";
        if (sourceId) {
            const sr = await pool.query("SELECT source_id, source_name FROM public.lead_sources WHERE company_id=$1 AND source_id=$2", [cid, sourceId]);
            if (!sr.rowCount) return deny(res, 404, "SELECTED ENQUIRY SOURCE NOT FOUND");
            sourceName = sr.rows[0].source_name || "";
        }
        const yr = new Date().getFullYear();
        const seqR = await pool.query("SELECT COALESCE(MAX(lead_id),0)+1 AS seq FROM public.leads WHERE company_id=$1", [cid]);
        const leadCode = `LD-${yr}-${String(Number(seqR.rows[0]?.seq || 1)).padStart(4, "0")}`;
        const actorName = cleanStr(user.full_name || user.username || "SYSTEM", 120);
        const ins = await pool.query(
            `INSERT INTO public.leads (
                company_id, branch_id, lead_code, source_id, lead_source,
                company_name, contact_person_name, contact_number, address,
                entry_method, verification_status, created_by, created_by_user_id, updated_by
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'enquiry_quick_add','Unverified',$10,$11,$10)
             RETURNING lead_id, lead_code, source_id, lead_source, company_name, contact_person_name, contact_number, address, verification_status`,
            [cid, session.branchId || null, leadCode, sourceId, sourceName, companyName, contactPerson, contactNumber, address, actorName, user.user_id || null]
        );
        return sendJson(res, 201, { success: true, lead: ins.rows[0] });
    }

    // -----------------------------------------
    // ENQ-01: SAVE ENQUIRY (STRICT CUSTOMER, CHANNEL, EMPLOYEE & BRANCH LINKS)
    // -----------------------------------------
    if (req.method === "POST" && urlPath === "/api/enq/enquiries/save") {
        await crmEmpApi.ensureSchema(pool);
        await enquiryDbApi.ensureSchema(pool);
        const d = await readBody(req, 512 * 1024);
        if (!d || typeof d !== "object" || Array.isArray(d)) return deny(res, 400, "INVALID REQUEST BODY");

        const isEdit = Boolean(d.enquiry_id);
        if (!await canDo("OPS_ENQUIRY", isEdit ? "EDIT" : "ENTRY")) {
            return deny(res, 403, isEdit ? "ENQUIRY EDIT ACCESS DENIED" : "ENQUIRY CREATE ACCESS DENIED");
        }
        if (session.branchId && !await hasBranchAccess(user, cid, session.branchId)) {
            return deny(res, 403, "BRANCH ACCESS DENIED");
        }

        let custId = Number(d.customer_id || 0) || null;
        let leadId = Number(d.lead_id || 0) || null;
        let subjectType = cleanStr(d.subject_type || (leadId ? "lead" : "customer"), 20).toLowerCase();
        if (!["lead", "customer"].includes(subjectType)) return deny(res, 400, "SELECT A LEAD OR CUSTOMER");
        if (subjectType === "lead") {
            if (!Number.isSafeInteger(leadId) || leadId < 1) return deny(res, 400, "SELECT A VALID LEAD");
            custId = null;
        } else {
            if (!Number.isSafeInteger(custId) || custId < 1) return deny(res, 400, "REGISTERED CUSTOMER OR ACTIVE LEAD MUST BE SELECTED");
            leadId = null;
        }

        const isDraft = Boolean(d.is_draft);
        const loadingPoints = sanitizePoints(d.loading_points, "loading");
        const unloadingPoints = sanitizePoints(d.unloading_points, "unloading");
        if (!isDraft) {
            if (!loadingPoints.length) return deny(res, 400, "AT LEAST ONE PICKUP LOCATION IS REQUIRED");
            if (!unloadingPoints.length) return deny(res, 400, "AT LEAST ONE DELIVERY LOCATION IS REQUIRED");
        }
        for (const lp of loadingPoints) {
            if ((!isDraft || lp.pinCode) && !/^\d{6}$/.test(lp.pinCode)) return deny(res, 400, "VALID 6-DIGIT PIN CODE REQUIRED FOR ALL PICKUP LOCATIONS");
        }
        for (const up of unloadingPoints) {
            if ((!isDraft || up.pinCode) && !/^\d{6}$/.test(up.pinCode)) return deny(res, 400, "VALID 6-DIGIT PIN CODE REQUIRED FOR ALL DELIVERY LOCATIONS");
        }

        const commodityName = cleanStr(d.commodity_name, 200) || (isDraft ? "Draft Cargo" : "");
        if (!commodityName) return deny(res, 400, "GOODS / COMMODITY NAME IS REQUIRED");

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
        let assignedBranchId = d.assigned_branch_id === "" || d.assigned_branch_id == null ? null : Number(d.assigned_branch_id);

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
            await db.query("SET LOCAL statement_timeout = '20000'");
            await db.query("SELECT pg_advisory_xact_lock($1::int, $2::int)", [71402, cid]);

            let existingEnq = null;
            if (isEdit) {
                const enqId = Number(d.enquiry_id);
                if (!Number.isSafeInteger(enqId) || enqId < 1) throw Object.assign(new Error("INVALID ENQUIRY ID"), { statusCode: 400 });
                const exRes = await db.query(
                    "SELECT * FROM public.enquiries WHERE company_id = $1 AND enquiry_id = $2",
                    [cid, enqId]
                );
                if (!exRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "ENQUIRY NOT FOUND");
                }
                existingEnq = exRes.rows[0];
            }

            if (isEdit && !d.subject_type) {
                subjectType = existingEnq.source_type || (existingEnq.lead_id ? "lead" : "customer");
                leadId = subjectType === "lead" ? Number(existingEnq.lead_id) : null;
                custId = subjectType === "customer" ? Number(existingEnq.customer_id) : null;
            }
            let c = null;
            let linkedLead = null;
            let partyAddress = cleanStr(d.party_address, 1200);
            if (subjectType === "lead") {
                const leadRes = await db.query(
                    `SELECT l.lead_id, l.company_id, l.branch_id, l.lead_code, l.source_id,
                            l.lead_source, l.company_name, l.contact_person_name, l.contact_number,
                            l.address, l.verification_status, l.is_archived
                     FROM public.leads l
                     WHERE l.company_id = $1 AND l.lead_id = $2`,
                    [cid, leadId]
                );
                if (!leadRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "LINKED LEAD NOT FOUND IN LEAD MANAGEMENT");
                }
                linkedLead = leadRes.rows[0];
                if (linkedLead.is_archived || ["Merged", "Duplicate Hold", "Duplicate Rejected"].includes(linkedLead.verification_status)) {
                    await db.query("ROLLBACK");
                    return deny(res, 409, "ONLY AN ACTIVE LEAD CAN BE CONVERTED TO AN ENQUIRY");
                }
                c = {
                    customer_id: null, customer_code: linkedLead.lead_code,
                    customer_name: linkedLead.company_name || linkedLead.contact_person_name || linkedLead.lead_code,
                    customer_type: "Lead", primary_contact_person: linkedLead.contact_person_name || "",
                    mobile_number: linkedLead.contact_number || "", email_address: "",
                    customer_status: "Lead", payment_terms: null, credit_days: null,
                    credit_limit: null, default_currency: "INR",
                    overall_verification_status: linkedLead.verification_status || "Unverified"
                };
                if (!partyAddress) partyAddress = linkedLead.address || "";
                if (!assignedBranchId) assignedBranchId = linkedLead.branch_id || session.branchId || null;
            } else {
                const custRes = await db.query(
                    `SELECT customer_id, customer_code, customer_name, customer_type,
                            primary_contact_person, mobile_number, email_address, registered_address,
                            customer_status, payment_terms, credit_days, credit_limit,
                            default_currency, overall_verification_status
                     FROM public.customers WHERE company_id = $1 AND customer_id = $2`,
                    [cid, custId]
                );
                if (!custRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "LINKED CUSTOMER NOT FOUND IN CUSTOMER MASTER (CST-01)");
                }
                c = custRes.rows[0];
                if (String(c.customer_status || "").toLowerCase() === "blocked") {
                    await db.query("ROLLBACK");
                    return deny(res, 403, "CUSTOMER IS BLOCKED IN CUSTOMER MASTER");
                }
                if (!partyAddress) partyAddress = c.registered_address || "";
            }

            let leadSourceId = linkedLead ? (Number(linkedLead.source_id || 0) || null) : (Number(d.lead_source_id || 0) || null);
            let leadSourceName = linkedLead?.lead_source || "";
            if (leadSourceId) {
                const sourceRes = await db.query(
                    `SELECT source_id, source_name, status FROM public.lead_sources
                     WHERE company_id = $1 AND source_id = $2`,
                    [cid, leadSourceId]
                );
                if (!sourceRes.rowCount) {
                    await db.query("ROLLBACK");
                    return deny(res, 404, "LINKED LEAD SOURCE NOT FOUND IN LEAD SOURCE MASTER");
                }
                if (String(sourceRes.rows[0].status || "").toLowerCase() !== "active" && !isEdit && !linkedLead) {
                    await db.query("ROLLBACK");
                    return deny(res, 400, "INACTIVE LEAD SOURCE CANNOT BE LINKED TO A NEW ENQUIRY");
                }
                leadSourceName = sourceRes.rows[0].source_name;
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
            // Preserve legacy channel text when no Lead Source Master record is linked.
            leadSourceName = leadSourceName || enquirySourceText || "";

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
            const contactPerson = cleanStr(d.contact_person, 160) || c.primary_contact_person || "";
            const mobile = cleanStr(d.mobile, 30) || c.mobile_number || "";
            const email = cleanStr(d.email, 180) || c.email_address || "";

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
                     FROM public.enquiries WHERE company_id = $1`,
                    [cid]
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

            const linkedFields = await db.query(
                `UPDATE public.enquiries
                 SET source_type = $1, lead_id = $2, lead_source_id = $3,
                     party_address = $4, lead_source = NULLIF($5, '')
                 WHERE company_id = $6 AND enquiry_id = $7
                 RETURNING source_type, lead_id, lead_source_id, party_address`,
                [subjectType, leadId, leadSourceId, partyAddress, leadSourceName, cid, saved.enquiry_id]
            );
            saved = { ...saved, ...(linkedFields.rows[0] || {}) };
            await enquiryDbApi.syncEnquiryRelations(db, {
                cid,
                enqId: saved.enquiry_id,
                d,
                existingEnq,
                actorName,
                actorUserId: user.user_id,
                loadingPoints,
                unloadingPoints
            });
            const normHeader = await db.query(
                "SELECT * FROM public.enquiries WHERE company_id = $1 AND enquiry_id = $2",
                [cid, saved.enquiry_id]
            );
            if (normHeader.rowCount) {
                saved = { ...saved, ...normHeader.rows[0] };
            }
            await db.query("COMMIT");
            const relations = await enquiryDbApi.hydrateEnquiryRelations(pool, cid, saved.enquiry_id);
            return sendJson(res, isEdit ? 200 : 201, {
                success: true,
                enquiry: {
                    ...saved,
                    ...(relations || {}),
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
    } catch (err) {
        console.error("[CST/ENQ API ERROR]", req.method, urlPath, err?.code || "", err?.message || err);
        if (err?.code === "42P01") {
            return deny(res, 404, "REQUIRED TABLE NOT INITIALIZED IN DATABASE");
        }
        const code = String(err?.code || "");
        if (code === "57014" || code === "55P03" || code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "08006" || code === "08001" || code === "57P03") {
            return deny(res, 503, "DATABASE TIMED OUT OR TEMPORARILY UNAVAILABLE");
        }
        return deny(res, err?.statusCode || 500, err?.statusCode ? err.message : `DATABASE ERROR: ${cleanStr(err?.message || "REQUEST FAILED", 160)}`);
    }
};
