require("dotenv").config();
const http = require("http");
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");
const adminApi = require("./admin-api");
const securityApi = require("./security-api");
const customerApi = require("./customer-api");
const transactionApi = require("./transaction-api");
const transactionAdminApi =
    require("./transaction-admin-api");
const securityEngine = require("./security-engine");
const guards = require("./security-guards");

const PORT = process.env.PORT || 3001;

// DATABASE CONNECTION CONFIGURATION

const requiredDbVars = [
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_USER",
    "DB_PASSWORD"
];

const missingDbVars = requiredDbVars.filter(
    key => !process.env[key]
);

if (missingDbVars.length) {
    console.error(
        "MISSING DATABASE SETTINGS:",
        missingDbVars.join(", ")
    );
    process.exit(1);
}

const pool = new Pool({
    host: process.env.DB_HOST.trim(),
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME.trim(),
    user: process.env.DB_USER.trim(),
    password: process.env.DB_PASSWORD,

    ssl: {
        rejectUnauthorized: true,
        ca: fs.readFileSync(
            path.join(__dirname, "prod-ca-2021.crt"),
            "utf8"
        )
    },

    connectionTimeoutMillis: 10000,
    max: 5
});

console.log("DATABASE HOST:", process.env.DB_HOST);
console.log("DATABASE USER:", process.env.DB_USER);

// AUTOMATIC DATABASE CONNECTION TEST

pool.query("SELECT 1")
    .then(() => {
        console.log("DATABASE CONNECTED SUCCESSFULLY");
    })
    .catch(err => {
        console.error(
            "DATABASE CONNECTION FAILED:",
            err.message
        );
    });


pool.on("error", (err) => {
    console.error("DB Pool Warning:", err.message);
});

const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8"
};

function sendJson(res, status, data) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data));
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let body = "";
        req.on("data", chunk => { body += chunk.toString(); if (body.length > 65536) { reject(new Error("REQUEST TOO LARGE")); req.destroy(); } });
        req.on("error", reject);
        req.on("end", () => {
            try { resolve(JSON.parse(body)); } catch { reject(new Error("INVALID_JSON")); }
        });
    });
}


const crypto = require("node:crypto");
const { promisify } = require("node:util");
const scrypt = promisify(crypto.scrypt);
const sessions = new Map();
const attempts = new Map();
const adminOtpSendLimits = new Map();
const adminOtpVerifyLimits = new Map();
const pendingAdminEmailOtps = new Map();
function adminOtpLimit(map, key, max, windowMs, cooldownMs = 0) {
    const now = Date.now();
    let item = map.get(key);
    if (!item || now - item.startedAt >= windowMs) {
        item = { count: 0, startedAt: now, lastAt: 0 };
        map.set(key, item);
    }
    if (item.count >= max || (cooldownMs && now - item.lastAt < cooldownMs)) return false;
    item.count++;
    item.lastAt = now;
    return true;
}
function maskAdminEmail(value) {
    const parts = String(value || "").split("@");
    if (parts.length !== 2) return "registered email";
    const name = parts[0];
    return (name.length > 2 ? name.slice(0, 2) : name.slice(0, 1)) + "****@" + parts[1];
}
function adminEmailOtpHash(otp) {
    return crypto.createHmac("sha256", process.env.RESEND_API_KEY || "missing-key").update(String(otp)).digest();
}
const sessionAge = 8 * 60 * 60 * 1000;
const cookie = token => `erp_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${token ? 28800 : 0}`;
async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    return salt + ":" + (await scrypt(password, salt, 64)).toString("hex");
}
async function verifyPassword(password, saved) {
    const [salt, hash] = String(saved || "").split(":");
    if (!/^[a-f0-9]{32}$/.test(salt || "") || !/^[a-f0-9]{128}$/.test(hash || "")) return false;
    return crypto.timingSafeEqual(await scrypt(password, salt, 64), Buffer.from(hash, "hex"));
}
async function initializeSuperAdmin() {
    const username = (process.env.SUPER_ADMIN_USERNAME || "").trim().toLowerCase();
    const password = process.env.SUPER_ADMIN_PASSWORD || "";
    if (!username || !password) return;
    if (!/^[a-z0-9_.-]{1,80}$/.test(username) || password.length < 12 || password.length > 256) throw new Error("INVALID SUPER ADMIN SETUP");
    const existing = await pool.query("SELECT user_id, is_super_admin, is_active FROM public.user_master WHERE LOWER(TRIM(username))=$1", [username]);
    if (existing.rowCount) {
        if (!existing.rows[0].is_super_admin || !existing.rows[0].is_active) throw new Error("SUPER ADMIN USERNAME CONFLICT");
        console.log("SUPER ADMIN ALREADY EXISTS"); return;
    }
    await pool.query(`INSERT INTO public.user_master (full_name, username, password_hash, is_super_admin, can_create_company, is_active) VALUES ($1,$2,$3,TRUE,TRUE,TRUE) ON CONFLICT DO NOTHING`, [username.replace(/[_.-]/g," ").toUpperCase(),username,await hashPassword(password)]);
    console.log("SUPER ADMIN INITIALIZATION COMPLETE");
}
function sessionToken(req) { return (req.headers.cookie || "").match(/(?:^|;\s*)erp_session=([a-f0-9]{64})(?:;|$)/)?.[1]; }
async function getSession(req) {
    const token = sessionToken(req), session = sessions.get(token);
    if (!session || session.expires <= Date.now()) { sessions.delete(token); return null; }
    const r = await pool.query("SELECT user_id, full_name, username, is_super_admin, can_create_company FROM public.user_master WHERE user_id=$1 AND is_active=TRUE", [session.userId]);
    if (!r.rowCount) { sessions.delete(token); return null; }
    return { token, session, user:r.rows[0] };
}
async function hasCompanyAccess(user, cid) {
    if (!Number.isSafeInteger(cid) || cid < 1 || cid > 2147483647) return false;
    const r = await pool.query(`SELECT c.company_id FROM public.company_master c WHERE c.company_id=$1 AND EXISTS (SELECT 1 FROM public.user_company_access a WHERE a.company_id=c.company_id AND a.user_id=$2 AND a.is_active=TRUE)`, [cid,user.user_id]);
    return r.rowCount > 0;
}
function deny(res, status, message) { return sendJson(res,status,{success:false,message}); }
setInterval(()=>{ const now=Date.now(); for(const [k,v] of sessions) if(v.expires<=now) sessions.delete(k); for(const [k,v] of attempts) if(v.until<=now) attempts.delete(k); },60000).unref();
initializeSuperAdmin().catch(e=>console.error("SUPER ADMIN SETUP FAILED:",e.message));

const server = http.createServer(async (req, res) => {
    const urlPath = req.url.split("?")[0];
    try {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
        // ============================================
// ERP LAUNCHER - SERVER HEALTH CHECK
// ============================================

if (req.method === "GET" && urlPath === "/health") {

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");

    try {

        await pool.query("SELECT 1");

        return sendJson(res, 200, {
            ready: true
        });

    } catch (error) {

        return sendJson(res, 503, {
            ready: false
        });

    }
}
    if (urlPath.startsWith("/api/")) {
        if (!["GET","HEAD"].includes(req.method)) {
            // Same-origin JSON requests only; no cross-site form submissions.
            if (req.headers["sec-fetch-site"] === "cross-site" || (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)) return deny(res,403,"INVALID REQUEST ORIGIN");
            if (req.method === "POST" && !/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "")) return deny(res,415,"JSON REQUIRED");
        }

        if (req.method === "POST" && urlPath === "/api/auth/admin-email-otp/send") {
            const apiKey = process.env.RESEND_API_KEY || "";
            const toEmail = String(process.env.ADMIN_OTP_EMAIL || "").trim().toLowerCase();
            const fromEmail = String(process.env.ADMIN_OTP_FROM || "").trim();
            if (!apiKey || !/^\\S+@\\S+\\.\\S+$/.test(toEmail) || !/^.+<[^<>]+@[^<>]+>$/.test(fromEmail) || !process.env.SUPER_ADMIN_USERNAME) {
                return deny(res, 503, "ADMIN EMAIL OTP IS NOT CONFIGURED. CHECK RENDER ENVIRONMENT VARIABLES.");
            }
            const ip = String(req.socket?.remoteAddress || "unknown");
            if (!adminOtpLimit(adminOtpSendLimits, ip, 5, 15 * 60 * 1000, 60 * 1000)) {
                return deny(res, 429, "OTP REQUEST LIMIT REACHED. PLEASE WAIT BEFORE TRYING AGAIN.");
            }
            const otp = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
            const otpHash = adminEmailOtpHash(otp);
            try {
                const response = await fetch("https://api.resend.com/emails", {
                    method: "POST",
                    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
                    body: JSON.stringify({
                        from: fromEmail,
                        to: [toEmail],
                        subject: "RAJA ERP Administrator Login OTP",
                        text: "Your RAJA ERP administrator login OTP is " + otp + ". It expires in 5 minutes. Do not share this code with anyone.",
                        html: "<div style=\"font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #dbe3ed;border-radius:12px\"><h2 style=\"color:#174a78\">RAJA ERP</h2><p>Your administrator login verification code is:</p><div style=\"font-size:32px;font-weight:700;letter-spacing:8px;padding:16px 0\">" + otp + "</div><p>This code expires in 5 minutes. Do not share it with anyone.</p></div>"
                    })
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok || !result.id) {
                    console.error("RESEND ADMIN OTP SEND FAILED:", response.status, result.message || result.name || "UNKNOWN");
                    return deny(res, 502, "EMAIL OTP COULD NOT BE SENT. CHECK RESEND SENDER DOMAIN AND ACCOUNT.");
                }
                pendingAdminEmailOtps.set("system-admin", { hash: otpHash, expires: Date.now() + 5 * 60 * 1000 });
                return sendJson(res, 200, { success: true, message: "OTP SENT TO REGISTERED ADMIN EMAIL.", emailMasked: maskAdminEmail(toEmail) });
            } catch (error) {
                console.error("RESEND ADMIN OTP SEND ERROR:", error.message);
                return deny(res, 502, "EMAIL OTP SERVICE IS TEMPORARILY UNAVAILABLE.");
            }
        }
        if (req.method === "POST" && urlPath === "/api/auth/admin-email-otp/verify") {
            const d = await readBody(req);
            const otp = typeof d.otp === "string" ? d.otp.trim() : "";
            const username = String(process.env.SUPER_ADMIN_USERNAME || "").trim().toLowerCase();
            const pending = pendingAdminEmailOtps.get("system-admin");
            if (!process.env.RESEND_API_KEY || !process.env.ADMIN_OTP_EMAIL || !username) {
                return deny(res, 503, "ADMIN EMAIL OTP IS NOT CONFIGURED. CHECK RENDER ENVIRONMENT VARIABLES.");
            }
            if (!/^[0-9]{6}$/.test(otp)) return deny(res, 400, "ENTER THE 6-DIGIT OTP.");
            const ip = String(req.socket?.remoteAddress || "unknown");
            if (!adminOtpLimit(adminOtpVerifyLimits, ip, 8, 15 * 60 * 1000)) {
                return deny(res, 429, "TOO MANY OTP ATTEMPTS. REQUEST A NEW OTP LATER.");
            }
            if (!pending || pending.expires <= Date.now()) {
                pendingAdminEmailOtps.delete("system-admin");
                return deny(res, 401, "OTP IS EXPIRED. REQUEST A NEW OTP.");
            }
            const submittedHash = adminEmailOtpHash(otp);
            if (!crypto.timingSafeEqual(submittedHash, pending.hash)) {
                return deny(res, 401, "OTP IS INVALID.");
            }
            pendingAdminEmailOtps.delete("system-admin");
            const found = await pool.query(
                "SELECT user_id, full_name, username, is_super_admin, can_create_company FROM public.user_master WHERE LOWER(TRIM(username))=$1 AND is_active=TRUE AND is_super_admin=TRUE",
                [username]
            );
            const user = found.rows[0];
            if (!user) return deny(res, 403, "ACTIVE SYSTEM ADMINISTRATOR ACCOUNT NOT FOUND.");
            sessions.delete(sessionToken(req));
            const token = crypto.randomBytes(32).toString("hex");
            sessions.set(token, { userId: user.user_id, expires: Date.now() + sessionAge, companyId: null, mode: "admin" });
            res.setHeader("Set-Cookie", cookie(token));
            adminOtpVerifyLimits.delete(ip);
            return sendJson(res, 200, { success: true, user });
        }

        if (req.method === "POST" && urlPath === "/api/auth/login") {
            const d = await readBody(req);
            const name = String(d.username || "").trim().toLowerCase();
            const pw = typeof d.password === "string" ? d.password : "";
            if (!/^[a-z0-9_.-]{1,80}$/.test(name) || !pw || pw.length>256 || !["create","select"].includes(d.mode)) return deny(res,400,"INVALID LOGIN DETAILS");
            const key = name, now = Date.now();
            let limit = attempts.get(key);
            if (!limit || limit.until <= now) { limit={count:0,until:now+15*60000}; attempts.set(key,limit); }
            if (limit.count>=8 || attempts.size>10000) return deny(res,429,"TOO MANY ATTEMPTS. TRY AGAIN LATER.");
            limit.count++;
            const r = await pool.query("SELECT user_id, full_name, username, password_hash, is_super_admin, can_create_company FROM public.user_master WHERE LOWER(TRIM(username))=$1 AND is_active=TRUE",[name]);
            const u=r.rows[0];
            const valid=await verifyPassword(pw,u?.password_hash || "0".repeat(32)+":"+"0".repeat(128));
            if(!u || !valid) return deny(res,401,"INVALID USER ID OR PASSWORD");
            if(d.mode==="create" && !u.is_super_admin && !u.can_create_company) return deny(res,403,"COMPANY CREATION NOT PERMITTED");
            if(d.mode==="admin" && !u.is_super_admin) return deny(res,403,"ADMINISTRATION ACCESS DENIED");
            attempts.delete(key); sessions.delete(sessionToken(req));
            const token=crypto.randomBytes(32).toString("hex");
            sessions.set(token,{userId:u.user_id,expires:now+sessionAge,companyId:null,mode:d.mode});
            res.setHeader("Set-Cookie",cookie(token));
            delete u.password_hash;
            return sendJson(res,200,{success:true,user:u});
        }
        if(req.method==="POST" && urlPath==="/api/auth/logout") {
            sessions.delete(sessionToken(req)); res.setHeader("Set-Cookie",cookie("")); return sendJson(res,200,{success:true});
        }
        const authSession=await getSession(req);
        if(!authSession) return deny(res,401,"ERP LOGIN REQUIRED");
        const {user,session}=authSession;
        req.erpUser=user;
        // TRANSACTION CODE ADMINISTRATION

if (

    urlPath === "/api/admin/transactions" ||

    urlPath.startsWith(
        "/api/admin/transactions/"
    )

) {

    return await transactionAdminApi({

        req,
        res,
        urlPath,
        user,
        session,
        pool,
        readBody,
        sendJson,
        deny

    });

}
        // ============================================
// CENTRAL SECURITY ADMINISTRATION
// ============================================

if (urlPath.startsWith("/api/admin/security/")) {

    return await securityApi({

        req,
        res,
        urlPath,
        user,
        session,
        pool,
        readBody,
        sendJson,
        deny

    });

}
        if(urlPath.startsWith("/api/admin/")) {
            return await adminApi({req,res,urlPath,user,session,pool,sessions,readBody,hashPassword,sendJson,deny});
        }
        if(session.mode==="admin") return deny(res,403,"USE COMPANY LOGIN FOR COMPANY OPERATIONS");
        // ============================================
// CENTRAL TRANSACTION CODE API
// ============================================

if (
    urlPath === "/api/transactions" ||
    urlPath.startsWith("/api/transactions/")
) {

    return await transactionApi({

        req,
        res,
        urlPath,
        user,
        session,
        pool,
        readBody,
        sendJson,
        deny,
        hasCompanyAccess

    });

}
        if(req.method==="GET" && urlPath==="/api/security/me") {
            const cid=session.companyId;
            if(session.mode!=="select" || !await hasCompanyAccess(user,cid))return deny(res,403,"COMPANY ACCESS DENIED");
            const permissions=await securityEngine.getUserPermissions(pool,user.user_id,cid);
            const fields={};
            for(const resource of new Set(permissions.map(p=>p.resource_code)))fields[resource]=await securityEngine.getFieldPermissions(pool,user.user_id,cid,resource);
            return sendJson(res,200,{success:true,companyId:cid,isSuperAdmin:user.is_super_admin,permissions,fields});
        }
        // ============================================
// CUSTOMER MASTER API
// ============================================

if (
    urlPath === "/api/customer-master" ||
    urlPath.startsWith("/api/customer-master/")
) {

    return await customerApi({

        req,
        res,
        urlPath,
        user,
        session,
        pool,
        readBody,
        sendJson,
        deny,
        hasCompanyAccess

    });

}
        if(req.method==="POST" && urlPath==="/api/auth/select-company") {
            const d=await readBody(req), cid=Number(d.companyId);
            if(session.mode!=="select" || !await hasCompanyAccess(user,cid)) return deny(res,403,"COMPANY ACCESS DENIED");
            const r=await pool.query("SELECT company_id,company_legal_name,trade_display_name,business_type FROM public.company_master WHERE company_id=$1",[cid]);
            if(!r.rowCount) return deny(res,404,"COMPANY NOT FOUND");
            session.companyId=cid;
            const permissions=await securityEngine.getUserPermissions(pool,user.user_id,cid);
            return sendJson(res,200,{success:true,company:r.rows[0],permissions,isSuperAdmin:user.is_super_admin});
        }
        if(urlPath==="/api/company" || urlPath.startsWith("/api/lookup/")) {
            if(session.mode!=="create" || (!user.is_super_admin && !user.can_create_company)) return deny(res,403,"COMPANY CREATION NOT PERMITTED");
        }
        if(req.method==="GET" && urlPath==="/api/companies") {
            const r=await pool.query(`SELECT c.company_id,c.company_legal_name,c.trade_display_name,c.business_type FROM public.company_master c WHERE EXISTS (SELECT 1 FROM public.user_company_access a WHERE a.company_id=c.company_id AND a.user_id=$1 AND a.is_active=TRUE) ORDER BY c.company_id DESC`,[user.user_id]);
            return sendJson(res,200,{success:true,companies:r.rows});
        }
        const match=urlPath.match(/^\/api\/(?:customers|enquiries)\/(\d+)$/);
        if(urlPath.startsWith("/api/customers/") || urlPath.startsWith("/api/enquiries/")) {
            const cid=Number(match?.[1]);
            if(session.companyId!==cid || !await hasCompanyAccess(user,cid)) return deny(res,403,"COMPANY ACCESS DENIED");
        }
        if(req.method==="GET" && urlPath.startsWith("/api/financial-years/")) {
            const cid=Number(urlPath.split("/")[3]);
            if(session.companyId!==cid || !await hasCompanyAccess(user,cid)) return deny(res,403,"COMPANY ACCESS DENIED");
            await pool.query(`WITH f AS (SELECT EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'Asia/Kolkata') - INTERVAL '3 months')::int AS y) INSERT INTO public.financial_year_master(company_id,financial_year,start_date,end_date) SELECT $1,y::text||'-'||RIGHT((y+1)::text,2),MAKE_DATE(y,4,1),MAKE_DATE(y+1,3,31) FROM f ON CONFLICT(company_id,financial_year) DO NOTHING`,[cid]);
            const r=await pool.query(`SELECT id,financial_year,start_date::text,end_date::text,status,(NOW() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN start_date AND end_date AS is_current FROM public.financial_year_master WHERE company_id=$1 ORDER BY start_date DESC`,[cid]);
            return sendJson(res,200,{success:true,years:r.rows});
        }
        if(req.method==="POST" && urlPath==="/api/enquiry") {
            const d=await readBody(req); const cid=Number(d.companyId);
            if(session.companyId!==cid || !await hasCompanyAccess(user,cid)) return deny(res,403,"COMPANY ACCESS DENIED");
            if(!d||typeof d!=="object"||Array.isArray(d))return deny(res,400,"INVALID REQUEST");
            const fp=await guards.authorize(pool,user,cid,guards.ENQUIRY,"CREATE");
            guards.validateMapped(d,guards.enquiryFields,fp,["companyId"]);
            req.erpBody=d;
        }
    }
    // 1. GET COMPANIES
    // GET BUSINESS TYPE MASTER
if (req.method === "GET" && urlPath === "/api/business-types") {
    try {
        const r = await pool.query(`
           SELECT
    id,
    business_type,
    theme_color,
    theme_dark_color,
    theme_light_color,
    image_key
            FROM public.business_type_master
            WHERE is_active = TRUE
            ORDER BY business_type ASC
        `);

        return sendJson(res, 200, {
            success: true,
            businessTypes: r.rows
        });

    } catch (err) {
        return sendJson(res, 500, {
            success: false,
            message: "Error loading business types"
        });
    }
}
    // 2. SAVE COMPANY
    if (req.method === "POST" && urlPath === "/api/company") {
        try {
            const d = await readBody(req);
            const sql = `INSERT INTO company_master (
                company_legal_name, trade_display_name, business_constitution, business_type,
                commencement_date, cin_llpin, pan, tan, gstin, gst_registration_type,
                gst_registration_date, msme_udyam_number, iec_code, registered_address_line1,
                registered_address_line2, registered_pin, registered_city, registered_state,
                registered_country, communication_address_line1, communication_address_line2,
                communication_pin, communication_city, communication_state, communication_country,
                official_contact_number, official_email, company_website
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)
            RETURNING company_id, company_legal_name`;

            const vals = [
                d.companyLegalName, d.companyDisplayName || null, d.companyConstitution, d.companyBusinessType,
                d.companyStartDate || null, d.companyCIN || null, d.companyPAN, d.companyTAN || null,
                d.companyGSTIN || null, d.companyGSTType || null, d.companyGSTDate || null, d.companyMSME || null,
                d.companyIEC || null, d.registeredAddress1, d.registeredAddress2 || null, d.registeredPIN,
                d.registeredCity, d.registeredState, d.registeredCountry || "India", d.communicationAddress1 || null,
                d.communicationAddress2 || null, d.communicationPIN || null, d.communicationCity || null,
                d.communicationState || null, d.communicationCountry || "India", d.companyContact,
                d.companyEmail, d.companyWebsite || null
            ];
            const client = await pool.connect();
            let r;
            try {
                await client.query("BEGIN");
                r = await client.query(sql, vals);
                await client.query("INSERT INTO public.user_company_access(user_id,company_id) VALUES ($1,$2) ON CONFLICT(user_id,company_id) DO NOTHING",[req.erpUser.user_id,r.rows[0].company_id]);
                await client.query("COMMIT");
            } catch(e) { await client.query("ROLLBACK"); throw e; }
            finally { client.release(); }
            return sendJson(res, 201, { success: true, message: "Company saved!", company: r.rows[0] });
        } catch (err) {
            return deny(res,err.statusCode||500,err.statusCode?err.message:"DATABASE OPERATION FAILED");
        }
    }

    // 3. GET CUSTOMERS
    if (req.method === "GET" && urlPath.startsWith("/api/customers/")) {
        try {
            const cid = Number(urlPath.split("/")[3]);
            const fp=await guards.authorize(pool,req.erpUser,cid,guards.CUSTOMER,"VIEW");
            const r=await pool.query("SELECT * FROM customer_master WHERE company_id=$1 ORDER BY customer_id",[cid]);
            return sendJson(res,200,{success:true,customers:r.rows.map(row=>guards.filterReadableFields(row,fp,['customer_id']))});
        } catch (err) {
            return deny(res,err.statusCode||500,err.statusCode?err.message:"DATABASE OPERATION FAILED");
        }
    }

    // 4. GET ENQUIRIES
    if (req.method === "GET" && urlPath.startsWith("/api/enquiries/")) {
        try {
            const cid = Number(urlPath.split("/")[3]);
            const fp=await guards.authorize(pool,req.erpUser,cid,guards.ENQUIRY,"VIEW");
            const r=await pool.query("SELECT * FROM enquiries WHERE company_id=$1 ORDER BY enquiry_id DESC",[cid]);
            return sendJson(res,200,{success:true,enquiries:r.rows.map(row=>guards.filterReadableFields(row,fp,['enquiry_id','customer_id']))});
        } catch (err) {
            return deny(res,err.statusCode||500,err.statusCode?err.message:"DATABASE OPERATION FAILED");
        }
    }

    // 5. SAVE ENQUIRY
    if (req.method === "POST" && urlPath === "/api/enquiry") {
        try {
            const d = req.erpBody;
            const cid = Number(d.companyId);
            const cname=typeof d.customerName==='string'?d.customerName.trim():'';
            if(!cname)return deny(res,400,"CUSTOMER NAME REQUIRED");
            const view=await guards.authorize(pool,req.erpUser,cid,guards.CUSTOMER,"VIEW");
            if(!view.customer_name?.can_view)return deny(res,403,"CUSTOMER NAME ACCESS DENIED");
            const client=await pool.connect();
            try {
            await client.query("BEGIN");
            await client.query("SELECT pg_advisory_xact_lock($1::int,$2::int)",[62104,cid]);

            let cust = await client.query(
                "SELECT customer_id FROM customer_master WHERE company_id = $1 AND LOWER(customer_name) = LOWER($2)",
                [cid, cname]
            );

            let customerId;
            if (cust.rows.length > 0) {
                customerId = cust.rows[0].customer_id;
            } else {
                const fp=await guards.authorize(client,req.erpUser,cid,guards.CUSTOMER,"CREATE");
                const input=Object.fromEntries(Object.entries(d).filter(([k])=>Object.hasOwn(guards.customerFromEnquiry,k)));
                guards.validateMapped(input,guards.customerFromEnquiry,fp);
                const nc = await client.query(
                    "INSERT INTO customer_master (company_id, customer_name, contact_person, mobile, designation, email, city, state, pincode) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING customer_id",
                    [cid, cname, d.contactPerson, d.mobile, d.designation || null, d.email || null, d.fromCity || null, d.fromState || null, d.fromPin]
                );
                customerId = nc.rows[0].customer_id;
            }

            const enq = await client.query(
                `INSERT INTO enquiries (
                    company_id, customer_id, customer_name, contact_person, mobile, designation, email,
                    from_pincode, from_city, from_state, from_landmark, to_pincode, to_city, to_state,
                    to_landmark, material_nature, material_size, weight_ton, truck_type, load_type, lead_source
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING enquiry_id`,
                [
                    cid, customerId, cname, d.contactPerson, d.mobile, d.designation || null, d.email || null,
                    d.fromPin, d.fromCity || null, d.fromState || null, d.fromLandmark || null,
                    d.toPin, d.toCity || null, d.toState || null, d.toLandmark || null,
                    d.materialNature, d.materialSize || null, d.weightTon ? Number(d.weightTon) : null,
                    d.truckType || null, d.loadType || "FTL", d.leadSource || null
                ]
            );

            await client.query("COMMIT");
            return sendJson(res, 201, {
                success: true,
                message: "Enquiry Saved & Customer Synced!",
                enquiryId: enq.rows[0].enquiry_id
            });
            } catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
        } catch (err) {
            return deny(res,err.statusCode||500,err.statusCode?err.message:"DATABASE OPERATION FAILED");
        }
    }

    // 6. CIN & GSTIN LOOKUP
    if (req.method === "GET" && urlPath.startsWith("/api/lookup/")) {
        const val = urlPath.split("/")[3].toUpperCase().trim();
        try {
            const ex = await pool.query(`SELECT c.* FROM public.company_master c WHERE (c.cin_llpin=$1 OR c.gstin=$1) AND EXISTS (SELECT 1 FROM public.user_company_access a WHERE a.company_id=c.company_id AND a.user_id=$2 AND a.is_active=TRUE) LIMIT 1`, [val,req.erpUser.user_id]);
            if (ex.rows.length > 0) return sendJson(res, 200, { success: true, source: "DATABASE", data: ex.rows[0] });
        } catch {}

        const cinStates = { WB: "West Bengal", DL: "Delhi", MH: "Maharashtra", KA: "Karnataka", TN: "Tamil Nadu", GJ: "Gujarat" };
        const gstStates = { "19": "West Bengal", "07": "Delhi", "27": "Maharashtra", "29": "Karnataka", "33": "Tamil Nadu", "24": "Gujarat" };
        const cinTypes = { PTC: "Private Limited Company", PLC: "Public Limited Company", LLP: "Limited Liability Partnership" };
        const panTypes = { C: "Private Limited Company", P: "Proprietorship", F: "Partnership / LLP" };

        let extracted = {};
        if (val.length === 21) {
            extracted.registered_state = cinStates[val.substring(6, 8)] || "";
            extracted.business_constitution = cinTypes[val.substring(12, 15)] || "";
        } else if (val.length === 15) {
            extracted.pan = val.substring(2, 12);
            extracted.registered_state = gstStates[val.substring(0, 2)] || "";
            extracted.business_constitution = panTypes[extracted.pan[3]] || "";
        }
        return sendJson(res, 200, { success: true, source: "AUTO_DECODED", data: extracted });
    }

    // 7. PIN CODE API
    if (req.method === "GET" && urlPath.startsWith("/api/pincode/")) {
        try {
            const pin = urlPath.split("/")[3];
            const apiRes = await fetch("https://api." + "postalpincode.in/pincode/" + pin);
            const text = await apiRes.text();
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            return res.end(text);
        } catch {
            return sendJson(res, 502, { error: "PIN API failed" });
        }
    }

    if (urlPath.startsWith("/api/")) return deny(res,404,"API NOT FOUND");
    
// 8. STATIC FILES
const file = urlPath === "/" ? "index.html" : path.basename(urlPath);

const allowedFiles = [

    "index.html",
    "style.css",
    "script.js",
    "gateway.css",

    "admin.html",
    "admin.css",
    "admin.js",

    "customer.css",
    "customer.js",

    "security-admin.css",
    "security-admin.js",
    "workspace-security.js",

    "transaction.css",
    "transaction-engine.js",
    "transaction-admin.js"

];
if (!allowedFiles.includes(file)) {
    res.writeHead(404);
    return res.end("Not found");
}

        fs.readFile(path.join(__dirname, file), (err, content) => {
        if (err) { res.writeHead(404); return res.end("Not found"); }
        res.writeHead(200, { "Content-Type": mimeTypes[path.extname(file)] || "text/plain" });
        res.end(content);
    });
    } catch (err) {
        console.error("REQUEST FAILED:",err.message);
        if (!res.headersSent && !res.destroyed) deny(res,err.statusCode||500,err.statusCode?err.message:"REQUEST FAILED");
    }
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("LOGISTICS ERP RUNNING ON http://127.0.0.1:" + PORT);
});
