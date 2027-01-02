require("dotenv").config();
const http = require("http");
const fs = require("fs");
const path = require("path");
const pg = require("pg");
pg.types.setTypeParser(1082, (val) => val);
const { Pool } = pg;
const adminApi = require("./admin-api");
const customerApi = require("./customer-api");
const partyApi = require("./party-api");
const budgetApi = require("./budget-api");
const cstEnqApi = require("./cst-enq-api");
const enquiryDbApi = require("./enquiry-db-api");
const crmEmpApi = require("./crm-emp-api");
const crmFollowupApi = require("./crm-followup-api");
const leadApi = require("./lead-api");
const crmLeadV3Api = require("./crm-lead-v3-api");
const vhcBasicApi = require("./vhc-basic-api");
const transactionApi = require("./transaction-api");
const accountModuleApi = require("./accountmodule-api");
const taxMasterApi = require("./tax-master-api");
const gstModuleApi = require("./gst-module-api");
const taxComplianceApi = require("./tax-compliance-master-api");
const departmentMasterApi = require("./department-master-api");
const employeeMasterApi = require("./employee-master-api");
const stdMastersApi = require("./std-masters-api");
const vehicleMasterV2Api = require("./vehicle-master-v2-api");
const masterRelationshipApi = require("./master-relationship-api");
const transportOtcApi = require("./transport-otc-api");
const securityEngine = require("./security-engine");
const guards = require("./security-guards");
const totp2fa = require("./totp-2fa");
const activityAudit = require("./activity-audit");
const geoPincodeApi = require("./geo-pincode-api");
const adminSeedApi = require("./admin-seed-api");
const { DEMO_USER, handleDemoRequest } = require("./preview-demo");

const PORT = process.env.PORT || 3000;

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

let pool;
const mockPool = {
    query: async () => ({ rows: [], rowCount: 0 }),
    connect: async () => ({
        query: async () => ({ rows: [], rowCount: 0 }),
        release: () => {}
    }),
    on: () => {},
    end: async () => {}
};

const hasDatabaseConfig = !missingDbVars.length || Boolean(process.env.DATABASE_URL);

if (hasDatabaseConfig) {
    try {
        const sslCertPath = path.join(__dirname, "prod-ca-2021.crt");
        const poolConfig = process.env.DATABASE_URL
            ? {
                connectionString: process.env.DATABASE_URL,
                connectionTimeoutMillis: 15000,
                idleTimeoutMillis: 30000,
                query_timeout: 20000,
                statement_timeout: 20000,
                keepAlive: true,
                keepAliveInitialDelayMillis: 10000,
                max: 10
            }
            : {
                host: process.env.DB_HOST.trim(),
                port: Number(process.env.DB_PORT),
                database: process.env.DB_NAME.trim(),
                user: process.env.DB_USER.trim(),
                password: process.env.DB_PASSWORD,
                ssl: fs.existsSync(sslCertPath)
                    ? {
                        rejectUnauthorized: true,
                        ca: fs.readFileSync(sslCertPath, "utf8")
                    }
                    : undefined,
                connectionTimeoutMillis: 15000,
                idleTimeoutMillis: 30000,
                query_timeout: 20000,
                statement_timeout: 20000,
                keepAlive: true,
                keepAliveInitialDelayMillis: 10000,
                max: 10
            };
        pool = new Pool(poolConfig);
        console.log("DATABASE HOST:", process.env.DB_HOST || "(DATABASE_URL)");
        console.log("DATABASE USER:", process.env.DB_USER || "(DATABASE_URL)");
        pool.query("SELECT 1")
            .then(() => {
                console.log("DATABASE CONNECTED SUCCESSFULLY");
            })
            .catch(err => {
                console.warn("DATABASE CONNECTION FAILED (falling back to mock):", err.message);
            });
        pool.on("error", (err) => {
            console.error("DB Pool Warning:", err.message);
        });
    } catch (err) {
        console.warn("DB not connected — mock active:", err.message);
        pool = mockPool;
    }
} else {
    console.warn("DB not connected — mock active (missing:", missingDbVars.join(", ") + ")");
    pool = mockPool;
}

const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8"
};

function sendJson(res, status, data) {
    if (res.headersSent || res.destroyed) return;
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
    });
    res.end(JSON.stringify(data));
}

function isDbUnavailableError(err) {
    const code = String(err?.code || "").toUpperCase();
    return [
        "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "EPIPE",
        "57P01", "57P02", "57P03", "08000", "08001", "08003", "08004",
        "08006", "53300", "53400", "57014"
    ].includes(code) || /connection terminated|connection refused|too many clients|server closed the connection/i.test(String(err?.message || ""));
}

function readBody(req, maxBytes = 65536) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let totalBytes = 0;
        let settled = false;
        const fail = (err) => {
            if (settled) return;
            settled = true;
            chunks.length = 0;
            reject(err);
        };
        req.on("data", chunk => {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            totalBytes += buf.length;
            if (totalBytes > maxBytes) {
                fail(Object.assign(new Error("REQUEST TOO LARGE"), { statusCode: 413 }));
                req.destroy();
                return;
            }
            chunks.push(buf);
        });
        req.on("error", err => fail(err));
        req.on("aborted", () => fail(Object.assign(new Error("REQUEST ABORTED"), { statusCode: 400 })));
        req.on("end", () => {
            if (settled) return;
            settled = true;
            const raw = chunks.length ? Buffer.concat(chunks, totalBytes).toString("utf8") : "";
            chunks.length = 0;
            if (!raw.trim()) return resolve({});
            try {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object") {
                    req._auditBody = activityAudit.sanitizeValue(parsed);
                }
                resolve(parsed);
            } catch {
                reject(Object.assign(new Error("INVALID JSON BODY"), { statusCode: 400 }));
            }
        });
    });
}


const crypto = require("node:crypto");
const { promisify } = require("node:util");
const scrypt = promisify(crypto.scrypt);
const sessions = new Map();
const attempts = new Map();
const sessionAge = 8 * 60 * 60 * 1000;
const cookie = (token, req) => {
    const isHttps = req?.headers?.["x-forwarded-proto"] === "https" || req?.socket?.encrypted;
    const attrs = isHttps ? "SameSite=None; Secure" : "SameSite=Lax";
    return `erp_session=${token}; Path=/; HttpOnly; ${attrs}; Max-Age=${token ? 28800 : 0}`;
};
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
    const activeAdmin = await pool.query("SELECT user_id FROM public.user_master WHERE is_super_admin=TRUE AND is_active=TRUE LIMIT 1");
    if (activeAdmin.rowCount) { console.log("SUPER ADMIN ACCOUNT ALREADY CONFIGURED IN DATABASE"); return; }
    const username = (process.env.SUPER_ADMIN_USERNAME || "").trim().toLowerCase();
    const password = process.env.SUPER_ADMIN_PASSWORD || "";
    if (!username || !password) return;
    if (!/^[a-z0-9_.-]{1,80}$/.test(username) || password.length < 12 || password.length > 256) {
        console.error("SUPER ADMIN BOOTSTRAP SKIPPED: CONFIGURED USERNAME OR PASSWORD FORMAT IS INVALID");
        return;
    }
    const existing = await pool.query("SELECT user_id, is_super_admin, is_active FROM public.user_master WHERE LOWER(TRIM(username))=$1", [username]);
    if (existing.rowCount) {
        if (!existing.rows[0].is_super_admin || !existing.rows[0].is_active) throw new Error("SUPER ADMIN USERNAME CONFLICT");
        console.log("SUPER ADMIN ALREADY EXISTS"); return;
    }
    await pool.query(`INSERT INTO public.user_master (full_name, username, password_hash, is_super_admin, can_create_company, is_active) VALUES ($1,$2,$3,TRUE,TRUE,TRUE) ON CONFLICT DO NOTHING`, [username.replace(/[_.-]/g," ").toUpperCase(),username,await hashPassword(password)]);
    console.log("SUPER ADMIN INITIALIZATION COMPLETE");
}
function sessionToken(req) { return (req.headers.cookie || "").match(/(?:^|;\s*)erp_session=([a-f0-9]{64})(?:;|$)/)?.[1]; }
function sessionHash(token) { return crypto.createHash("sha256").update(String(token)).digest("hex"); }
async function persistSession(token, session) {
    if (!token || !session || session.isDemo) return;
    sessions.set(token, session);
    await pool.query(
        `INSERT INTO public.erp_sessions(token_hash,user_id,expires_at,company_id,branch_id,mode,is_demo,updated_at)
         VALUES($1,$2,to_timestamp($3 / 1000.0),$4,$5,$6,$7,NOW())
         ON CONFLICT(token_hash) DO UPDATE SET user_id=EXCLUDED.user_id,expires_at=EXCLUDED.expires_at,
         company_id=EXCLUDED.company_id,branch_id=EXCLUDED.branch_id,mode=EXCLUDED.mode,is_demo=EXCLUDED.is_demo,updated_at=NOW()`,
        [sessionHash(token),session.userId,session.expires,session.companyId||null,session.branchId||null,session.mode||"admin",!!session.isDemo]
    );
}
const userCache = new Map();
const securityMeCache = new Map();
let businessTypesCache = null;

async function revokeSession(token) {
    if (!token) return;
    const prev = sessions.get(token);
    sessions.delete(token);
    if (prev?.userId) userCache.delete(String(prev.userId));
    await pool.query("DELETE FROM public.erp_sessions WHERE token_hash=$1",[sessionHash(token)]);
}
async function getSession(req) {
    const token = sessionToken(req);
    if (!token) return null;
    let session = sessions.get(token);
    if (!session) {
        const stored = await pool.query(
            "SELECT user_id,expires_at,company_id,branch_id,mode,is_demo,updated_at FROM public.erp_sessions WHERE token_hash=$1 AND expires_at>NOW()",
            [sessionHash(token)]
        );
        if (!stored.rowCount) return null;
        const row=stored.rows[0];
        session={userId:Number(row.user_id),expires:new Date(row.expires_at).getTime(),companyId:row.company_id==null?null:Number(row.company_id),branchId:row.branch_id==null?null:Number(row.branch_id),mode:row.mode,isDemo:row.is_demo===true,loginAt:row.updated_at?new Date(row.updated_at).toISOString():new Date().toISOString()};
        sessions.set(token,session);
    }
    if (session.expires <= Date.now()) { await revokeSession(token); return null; }
    if (session.isDemo && !hasDatabaseConfig) return { token, session, user: DEMO_USER };
    const uKey = String(session.userId);
    const cachedUser = userCache.get(uKey);
    if (cachedUser && cachedUser.exp > Date.now()) {
        return { token, session, user: cachedUser.user };
    }
    const r = await pool.query("SELECT user_id, full_name, username, is_super_admin, can_create_company, is_active, COALESCE(totp_enabled,FALSE) AS totp_enabled FROM public.user_master WHERE user_id=$1 AND is_active=TRUE", [session.userId]);
    if (!r.rowCount) { userCache.delete(uKey); await revokeSession(token); return null; }
    userCache.set(uKey, { user: r.rows[0], exp: Date.now() + 15000 });
    return { token, session, user:r.rows[0] };
}
const companyAccessCache = new Map();
async function hasCompanyAccess(user, cid) {
    if (!Number.isSafeInteger(cid) || cid < 1 || cid > 2147483647) return false;
    const cacheKey = `${user?.user_id || 0}:${user?.is_super_admin === true ? 1 : 0}:${cid}`;
    const hit = companyAccessCache.get(cacheKey);
    if (hit && hit.exp > Date.now()) return true;

    // SUPERADMIN is a system-wide role. Do not require a user_company_access
    // mapping for this account; confirm the requested company actually exists.
    if (user?.is_super_admin === true) {
        const company = await pool.query(
            "SELECT 1 FROM public.company_master WHERE company_id=$1",
            [cid]
        );
        const ok = company.rowCount > 0;
        if (ok) companyAccessCache.set(cacheKey, { exp: Date.now() + 30000 });
        return ok;
    }

    // Standard users must have an active company assignment.
    const r = await pool.query(
        `SELECT c.company_id
         FROM public.company_master c
         WHERE c.company_id=$1
           AND EXISTS (
               SELECT 1
               FROM public.user_company_access a
               WHERE a.company_id=c.company_id
                 AND a.user_id=$2
                 AND a.is_active=TRUE
           )`,
        [cid, user.user_id]
    );
    const ok = r.rowCount > 0;
    if (ok) companyAccessCache.set(cacheKey, { exp: Date.now() + 30000 });
    return ok;
}

async function hasBranchAccess(user, cid, bid) {
    if (!Number.isSafeInteger(cid) || cid < 1 || !Number.isSafeInteger(bid) || bid < 1) return false;
    const companyOk = await hasCompanyAccess(user,cid);
    if (!companyOk) return false;
    if (user.is_super_admin) {
        const r=await pool.query("SELECT 1 FROM public.branch_master WHERE company_id=$1 AND branch_id=$2 AND is_active=TRUE",[cid,bid]);
        return r.rowCount>0;
    }
    const r=await pool.query("SELECT 1 FROM public.user_branch_access WHERE company_id=$1 AND branch_id=$2 AND user_id=$3 AND is_active=TRUE",[cid,bid,user.user_id]);
    return r.rowCount>0;
}
async function resolveAuthorizedCompanyId(req, user, session, explicitCid = 0) {
    const candidates = [];
    const exp = Number(explicitCid || 0);
    if (Number.isSafeInteger(exp) && exp > 0) candidates.push(exp);
    const hdr = Number(req?.headers?.["x-company-id"] || 0);
    if (Number.isSafeInteger(hdr) && hdr > 0) candidates.push(hdr);
    try {
        const parsed = new URL(req.url || "/", "http://localhost");
        const qCid = Number(parsed.searchParams.get("cid") || parsed.searchParams.get("companyId") || 0);
        if (Number.isSafeInteger(qCid) && qCid > 0) candidates.push(qCid);
    } catch {}
    const sCid = Number(session?.companyId || 0);
    if (Number.isSafeInteger(sCid) && sCid > 0) candidates.push(sCid);
    for (const cid of candidates) {
        if (await hasCompanyAccess(user, cid)) return cid;
    }
    return 0;
}
function deny(res, status, message, extra) {
    const payload = (extra && typeof extra === "object" && !Array.isArray(extra))
        ? { ...extra, success: false, message }
        : { success: false, message };
    return sendJson(res, status, payload);
}
setInterval(()=>{ const now=Date.now(); for(const [k,v] of sessions) if(v.expires<=now) sessions.delete(k); for(const [k,v] of attempts) if(v.until<=now) attempts.delete(k); },60000).unref();
initializeSuperAdmin().catch(e=>console.error("SUPER ADMIN SETUP FAILED:",e.message));

const server = http.createServer(async (req, res) => {
    const urlPath = req.url.split("?")[0];
    try {
        // A direct T-Code URL requires a valid server-side login and authorized company.
        // Multi-tab URLs with ?cid=... remain allowed whenever the signed-in user has access to that company.
        if (req.method === "GET" && urlPath === "/") {
            const requestedUrl = new URL(req.url, "http://localhost");
            if (requestedUrl.searchParams.has("tcode")) {
                const routeSession = await getSession(req);
                const requestedTcode = String(requestedUrl.searchParams.get("tcode") || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
                const isSystemAdminRoute = requestedTcode === "CMP-00" || requestedTcode === "ADM-01";
                const paramCid = Number(requestedUrl.searchParams.get("cid") || 0);
                let authorized = false;
                if (isSystemAdminRoute) {
                    authorized = Boolean(routeSession?.user?.is_super_admin);
                } else if (routeSession?.user && routeSession?.session) {
                    if (routeSession.session.companyId && routeSession.session.branchId) {
                        authorized = true;
                    } else if (Number.isSafeInteger(paramCid) && paramCid > 0 && await hasCompanyAccess(routeSession.user, paramCid)) {
                        authorized = true;
                    }
                }
                if (!authorized) {
                    res.writeHead(302, { Location: "/", "Cache-Control": "no-store" });
                    return res.end();
                }
            }
        }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (urlPath.includes("/excel/parse") || urlPath.includes("/excel/import")) {
        const rssMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
        console.log(`[EXCEL MEM] ${req.method} ${urlPath} rss=${rssMb}MB`);
    }
        // ============================================
// ERP LAUNCHER - SERVER HEALTH CHECK
// ============================================

if (req.method === "GET" && urlPath === "/health") {

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");

    // Lightweight keep-alive endpoint: independent of PostgreSQL and initialization.
    return sendJson(res, 200, { ready: true });
}
if (req.method === "GET" && urlPath === "/api/health") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");
    const checkDb = req.url.includes("db=1");
    if (!checkDb) {
        return sendJson(res, 200, {
            ok: true,
            ready: true,
            dbConfigured: hasDatabaseConfig,
            uptimeSec: Math.round(process.uptime())
        });
    }
    try {
        await pool.query("SELECT 1");
        return sendJson(res, 200, { ok: true, ready: true, db: "ok", uptimeSec: Math.round(process.uptime()) });
    } catch {
        return sendJson(res, 503, { ok: false, ready: false, db: "error" });
    }
}
    if (req.method === "GET" && urlPath === "/favicon.ico") {
        res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=86400" });
        return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#173a58"/><path d="M12 39h40v8H12zM17 20h30l5 15H12z" fill="#fff"/><circle cx="21" cy="49" r="5" fill="#f4b942"/><circle cx="44" cy="49" r="5" fill="#f4b942"/><path d="M24 25h16l3 8H21z" fill="#173a58"/></svg>');
    }
    if (urlPath.startsWith("/api/")) {
        if (!["GET","HEAD"].includes(req.method)) {
            // Same-origin JSON requests only; no cross-site form submissions.
            let originMismatch = false;
            if (req.headers.origin) {
                try {
                    const originHost = new URL(req.headers.origin).host;
                    const fwdHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim();
                    originMismatch = originHost !== req.headers.host && (!fwdHost || originHost !== fwdHost);
                } catch {
                    originMismatch = true;
                }
            }
            if (req.headers["sec-fetch-site"] === "cross-site" || originMismatch) return deny(res,403,"INVALID REQUEST ORIGIN");
            if (req.method === "POST" && !/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "")) return deny(res,415,"JSON REQUIRED");
        }
        if (req.method === "POST" && urlPath === "/api/auth/login") {
            const d = await readBody(req);
            const name = String(d.username || "").trim().toLowerCase();
            const pw = typeof d.password === "string" ? d.password : "";
            if (!/^[a-z0-9_.-]{1,80}$/.test(name) || !pw || pw.length>256 || d.mode!=="admin") return deny(res,400,"INVALID LOGIN DETAILS");
            const rawForwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
            const clientIp = rawForwarded || String(req.socket?.remoteAddress || "unknown").trim();
            const userKey = `u:${clientIp}:${name}`;
            const ipKey = `ip:${clientIp}`;
            const now = Date.now();
            if (attempts.size > 2000) {
                for (const [k, v] of attempts.entries()) {
                    if (!v || v.until <= now) attempts.delete(k);
                }
            }
            const bumpLimit = (k, maxCount) => {
                let rec = attempts.get(k);
                if (!rec || rec.until <= now) { rec = { count: 0, until: now + 15 * 60000 }; attempts.set(k, rec); }
                if (rec.count >= maxCount) return false;
                rec.count++;
                return true;
            };
            if (!bumpLimit(userKey, 8) || !bumpLimit(ipKey, 30)) {
                activityAudit.logActivity(pool, {
                    username: name,
                    category: "AUTH",
                    eventType: "LOGIN_FAILED",
                    formCode: "AUTH",
                    summary: `Login rate-limited for user ${name}`,
                    ipAddress: activityAudit.getClientIp(req),
                    userAgent: activityAudit.getUserAgent(req)
                }, hasDatabaseConfig);
                return deny(res, 429, "TOO MANY ATTEMPTS. TRY AGAIN LATER.");
            }
            const key = userKey;
            await totp2fa.ensureSchema(pool).catch(()=>{});
            const r = await pool.query("SELECT user_id, full_name, username, password_hash, is_super_admin, can_create_company, COALESCE(totp_enabled, FALSE) AS totp_enabled FROM public.user_master WHERE LOWER(TRIM(username))=$1 AND is_active=TRUE",[name]);
            const u=r.rows[0];
            const valid=await verifyPassword(pw,u?.password_hash || "0".repeat(32)+":"+"0".repeat(128));
            if(!u || !valid) {
                activityAudit.logActivity(pool, {
                    userId: u?.user_id ?? null,
                    username: u?.username || name,
                    fullName: u?.full_name || null,
                    category: "AUTH",
                    eventType: "LOGIN_FAILED",
                    formCode: "AUTH",
                    summary: `Failed login attempt for user ${name}`,
                    ipAddress: activityAudit.getClientIp(req),
                    userAgent: activityAudit.getUserAgent(req)
                }, hasDatabaseConfig);
                return deny(res,401,"INVALID USER ID OR PASSWORD");
            }
            // TEMPORARY OPERATING POLICY: RAJA ERP is Superadmin-only until
            // delegated users and role-based workflows are formally enabled.
            if (u.is_super_admin !== true) {
                activityAudit.logActivity(pool, {
                    userId: u.user_id,
                    username: u.username,
                    fullName: u.full_name,
                    category: "AUTH",
                    eventType: "LOGIN_FAILED",
                    formCode: "AUTH",
                    summary: `Blocked login for non-superadmin user ${u.username}`,
                    ipAddress: activityAudit.getClientIp(req),
                    userAgent: activityAudit.getUserAgent(req)
                }, hasDatabaseConfig);
                return deny(res, 403, "SUPERADMIN ONLY: USER ACCESS IS TEMPORARILY DISABLED.");
            }
            attempts.delete(key);
            if(u.totp_enabled===true){
                const {challengeToken,expiresInMs}=totp2fa.createChallenge({userId:u.user_id,username:u.username,mode:"admin"});
                return sendJson(res,200,{success:true,requires2FA:true,challengeToken,expiresInMs,username:u.username});
            }
            const token=crypto.randomBytes(32).toString("hex");
            const loginAt=new Date().toISOString();
            await revokeSession(sessionToken(req));
            await persistSession(token,{userId:u.user_id,expires:Date.now()+sessionAge,companyId:null,branchId:null,mode:"admin",loginAt});
            activityAudit.logActivity(pool, {
                userId: u.user_id,
                username: u.username,
                fullName: u.full_name,
                sessionId: activityAudit.safeSessionId(token),
                category: "AUTH",
                eventType: "LOGIN_SUCCESS",
                formCode: "AUTH",
                summary: `Signed in as ${u.username}`,
                ipAddress: activityAudit.getClientIp(req),
                userAgent: activityAudit.getUserAgent(req)
            }, hasDatabaseConfig);
            res.setHeader("Set-Cookie",cookie(token,req));
            return sendJson(res,200,{success:true,loginAt,sessionId:activityAudit.safeSessionId(token),user:{user_id:u.user_id,full_name:u.full_name,username:u.username,is_super_admin:u.is_super_admin,can_create_company:u.can_create_company}});
        }
        if (req.method === "POST" && urlPath === "/api/admin/2fa/verify") {
            const d = await readBody(req);
            const result = await totp2fa.verifySecondFactor({
                pool,
                challengeToken: d.challengeToken,
                code: d.code || d.backupCode || "",
                isBackupCode: Boolean(d.isBackupCode || (d.backupCode && !d.code))
            });
            if (!result.ok) {
                activityAudit.logActivity(pool, {
                    category: "AUTH",
                    eventType: "LOGIN_FAILED",
                    formCode: "AUTH",
                    summary: `Failed 2FA verification (${result.message || "invalid code"})`,
                    ipAddress: activityAudit.getClientIp(req),
                    userAgent: activityAudit.getUserAgent(req)
                }, hasDatabaseConfig);
                return deny(res, result.status, result.message);
            }
            await revokeSession(sessionToken(req));
            const token = crypto.randomBytes(32).toString("hex");
            const loginAt = new Date().toISOString();
            await persistSession(token, {
                userId: result.user.user_id,
                expires: Date.now() + sessionAge,
                companyId: null,
                branchId: null,
                mode: "admin",
                loginAt
            });
            activityAudit.logActivity(pool, {
                userId: result.user.user_id,
                username: result.user.username,
                fullName: result.user.full_name,
                sessionId: activityAudit.safeSessionId(token),
                category: "AUTH",
                eventType: "LOGIN_SUCCESS",
                formCode: "AUTH",
                summary: `Signed in with 2FA as ${result.user.username}`,
                ipAddress: activityAudit.getClientIp(req),
                userAgent: activityAudit.getUserAgent(req)
            }, hasDatabaseConfig);
            res.setHeader("Set-Cookie", cookie(token, req));
            const payload = { success: true, loginAt, sessionId: activityAudit.safeSessionId(token), user: result.user };
            if (typeof result.remainingBackupCodes === "number") {
                payload.remainingBackupCodes = result.remainingBackupCodes;
            }
            return sendJson(res, 200, payload);
        }
        if(req.method==="GET" && urlPath==="/api/preview-status") {
            return sendJson(res,200,{success:true,previewDemoAvailable:!hasDatabaseConfig});
        }
        if(req.method==="GET" && urlPath==="/api/admin/activity/summary") {
            let safeAuth = null;
            try { safeAuth = await getSession(req); } catch {}
            const summary = await activityAudit.getActivitySummary(pool, safeAuth, {
                hasDatabaseConfig,
                activeSessionsMap: sessions
            });
            return sendJson(res, 200, { success: true, ...summary });
        }
        if(req.method==="POST" && urlPath==="/api/auth/preview-demo") {
            if(hasDatabaseConfig) return deny(res,403,"PREVIEW DEMO MODE IS DISABLED");
            await revokeSession(sessionToken(req));
            const token=crypto.randomBytes(32).toString("hex");
            const loginAt=new Date().toISOString();
            sessions.set(token,{userId:DEMO_USER.user_id,expires:Date.now()+sessionAge,companyId:null,branchId:null,mode:"admin",isDemo:true,loginAt});
            activityAudit.logActivity(pool, {
                userId: DEMO_USER.user_id,
                username: DEMO_USER.username,
                fullName: DEMO_USER.full_name,
                sessionId: activityAudit.safeSessionId(token),
                category: "AUTH",
                eventType: "LOGIN_SUCCESS",
                formCode: "AUTH",
                summary: `Signed in to Preview Demo as ${DEMO_USER.username}`,
                ipAddress: activityAudit.getClientIp(req),
                userAgent: activityAudit.getUserAgent(req)
            }, hasDatabaseConfig);
            res.setHeader("Set-Cookie",cookie(token,req));
            return sendJson(res,200,{success:true,loginAt,sessionId:activityAudit.safeSessionId(token),user:DEMO_USER});
        }
        if(req.method==="POST" && urlPath==="/api/auth/logout") {
            const token = sessionToken(req);
            let logoutUser = null;
            let logoutSess = null;
            if (token) {
                try {
                    const existing = await getSession(req);
                    logoutUser = existing?.user || null;
                    logoutSess = existing?.session || null;
                } catch {}
            }
            // Expire the browser cookie immediately, even if the database is temporarily unavailable.
            res.setHeader("Set-Cookie", cookie("", req));
            try {
                await revokeSession(token);
                if (token) {
                    activityAudit.logActivity(pool, {
                        userId: logoutUser?.user_id ?? logoutSess?.userId ?? null,
                        username: logoutUser?.username || null,
                        fullName: logoutUser?.full_name || null,
                        sessionId: activityAudit.safeSessionId(token),
                        companyId: logoutSess?.companyId || null,
                        branchId: logoutSess?.branchId || null,
                        category: "AUTH",
                        eventType: "LOGOUT",
                        formCode: "AUTH",
                        summary: `Signed out${logoutUser?.username ? " (" + logoutUser.username + ")" : ""}`,
                        ipAddress: activityAudit.getClientIp(req),
                        userAgent: activityAudit.getUserAgent(req)
                    }, hasDatabaseConfig);
                }
                return sendJson(res, 200, { success: true });
            } catch (err) {
                console.error("LOGOUT SESSION REVOCATION FAILED:", err?.message || err);
                // The browser is already signed out locally; allow a retry to finish DB revocation.
                return sendJson(res, 503, { success: false, message: "SESSION REVOCATION TEMPORARILY UNAVAILABLE" });
            }
        }
        const authSession=await getSession(req);
        if(!authSession) return deny(res,401,"ERP LOGIN REQUIRED");
        const {token:authToken,user,session}=authSession;
        req.erpUser=user;
        req.erpSession=session;
        const auditSkip = urlPath.startsWith("/api/auth/")
            || urlPath === "/api/admin/2fa/verify"
            || urlPath === "/api/admin/activity/summary"
            || urlPath === "/api/admin/activity/logins"
            || urlPath === "/api/admin/activity/actions"
            || urlPath === "/api/activity/me/logins"
            || urlPath === "/api/activity/me/actions"
            || urlPath === "/api/activity/visit"
            || urlPath.startsWith("/api/admin/seed/jobs/");
        if (!auditSkip) {
            res.on("finish", () => {
                if (res.statusCode < 200 || res.statusCode >= 300) return;
                const isExportGet = (req.method === "GET" || req.method === "HEAD")
                    && /export\.xlsx|\/export(\b|\/|\?)|download-excel|group-export/i.test(urlPath);
                if ((req.method === "GET" || req.method === "HEAD") && !isExportGet) return;
                const meta = isExportGet
                    ? {
                        category: "EXPORT",
                        eventType: "EXCEL_EXPORT",
                        formCode: activityAudit.deriveFormCode(urlPath, req._auditBody),
                        recordId: null,
                        recordCode: null,
                        summary: `Exported ${activityAudit.deriveFormCode(urlPath, req._auditBody)} report (.xlsx)`,
                        changedFields: null
                    }
                    : activityAudit.deriveActionMeta(req.method, urlPath, req._auditBody || req.erpBody || null);
                if (!meta) return;
                const headerCompanyId = Number(req.headers["x-company-id"] || session.companyId || req._auditBody?.companyId || 0) || null;
                const headerBranchId = Number(req.headers["x-branch-id"] || session.branchId || req._auditBody?.branchId || 0) || null;
                const headerFy = String(req.headers["x-financial-year"] || req._auditBody?.financialYear || "").trim().slice(0, 24) || null;
                activityAudit.logActivity(pool, {
                    userId: user.user_id,
                    username: user.username,
                    fullName: user.full_name,
                    sessionId: activityAudit.safeSessionId(authToken),
                    companyId: headerCompanyId,
                    branchId: headerBranchId,
                    financialYear: headerFy,
                    category: meta.category,
                    eventType: meta.eventType,
                    formCode: meta.formCode,
                    recordId: meta.recordId,
                    recordCode: meta.recordCode,
                    summary: meta.summary,
                    changedFields: meta.changedFields,
                    ipAddress: activityAudit.getClientIp(req),
                    userAgent: activityAudit.getUserAgent(req)
                }, hasDatabaseConfig);
            });
        }
        // Authenticated form/screen visit tracking (never trusts client-supplied user identity).
        if (req.method === "POST" && urlPath === "/api/activity/visit") {
            let d = {};
            try { d = await readBody(req, 4096); } catch { return deny(res, 400, "INVALID REQUEST"); }
            const formCode = String(d?.formCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32) || "SYS-01";
            const formName = String(d?.formName || formCode).trim().slice(0, 120);
            const visitCid = Number(req.headers["x-company-id"] || d?.companyId || session.companyId || 0) || null;
            const visitBid = Number(req.headers["x-branch-id"] || d?.branchId || session.branchId || 0) || null;
            const visitFy = String(req.headers["x-financial-year"] || d?.financialYear || "").trim().slice(0, 24) || null;
            await activityAudit.logActivity(pool, {
                userId: user.user_id,
                username: user.username,
                fullName: user.full_name,
                sessionId: activityAudit.safeSessionId(authToken),
                companyId: visitCid,
                branchId: visitBid,
                financialYear: visitFy,
                category: "NAVIGATION",
                eventType: "FORM_OPEN",
                formCode,
                recordCode: formCode,
                summary: `Opened ${formCode}${formName && formName !== formCode ? " · " + formName : ""}`,
                ipAddress: activityAudit.getClientIp(req),
                userAgent: activityAudit.getUserAgent(req)
            }, hasDatabaseConfig);
            return sendJson(res, 200, { success: true });
        }
        // Self-scoped activity audit routes (any authenticated user can inspect ONLY their own login history & actions).
        if (urlPath.startsWith("/api/activity/me/")) {
            const parsedQ = new URL(req.url, "http://127.0.0.1").searchParams;
            const filters = {
                from: parsedQ.get("from") || "",
                to: parsedQ.get("to") || "",
                status: parsedQ.get("status") || "all",
                sessionId: parsedQ.get("sessionId") || "",
                formCode: parsedQ.get("formCode") || "",
                eventType: parsedQ.get("eventType") || "",
                q: parsedQ.get("q") || "",
                sort: parsedQ.get("sort") || "desc",
                page: parsedQ.get("page") || 1,
                limit: parsedQ.get("limit") || 50
            };
            const scopeOpts = { hasDatabaseConfig, scopeUser: user, activeSessionsMap: sessions };
            if (req.method === "GET" && urlPath === "/api/activity/me/logins") {
                const data = await activityAudit.getLoginSessions(pool, filters, scopeOpts);
                return sendJson(res, 200, { success: true, ...data });
            }
            if (req.method === "GET" && urlPath === "/api/activity/me/actions") {
                const data = await activityAudit.getFormActions(pool, filters, scopeOpts);
                return sendJson(res, 200, { success: true, ...data });
            }
            if (req.method === "GET" && urlPath === "/api/activity/me/export.xlsx") {
                const buf = await activityAudit.buildActivityExportWorkbook(pool, filters, scopeOpts);
                const stamp = new Date().toISOString().slice(0, 10);
                const safeUser = String(user.username || "user").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 32);
                res.writeHead(200, {
                    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "Content-Disposition": `attachment; filename="RAJA_ERP_My_Activity_${safeUser}_${stamp}.xlsx"`,
                    "Cache-Control": "no-store"
                });
                return res.end(Buffer.from(buf));
            }
            return deny(res, 404, "ACTIVITY API NOT FOUND");
        }
        if(!hasDatabaseConfig && session.isDemo) {
            const handled=await handleDemoRequest({req,res,urlPath,session,readBody,sendJson,deny});
            if(handled!==false) return;
            // Allow real Excel template downloads (blank/sample) in preview mode using empty read-only pool
            if (req.method === "GET") {
                const parsedQ = new URL(req.url, "http://localhost").searchParams;
                const emptyPool = {
                    async query() { return { rows: [], rowCount: 0 }; },
                    async connect() { return { async query() { return { rows: [], rowCount: 0 }; }, release() {} }; }
                };
                const demoCtx = {
                    req, res, urlPath, user, session, pool: emptyPool,
                    readBody, sendJson, deny,
                    resolveAuthorizedCompanyId: async () => 1,
                    hasCompanyAccess: async () => true,
                    securityEngine
                };
                if (/^\/api\/std-masters\/[^/]+\/excel\/template$/i.test(urlPath)) {
                    return await stdMastersApi.handle(demoCtx);
                }
                if (urlPath === "/api/department-master" && parsedQ.get("format") === "template") {
                    return await departmentMasterApi.handle(demoCtx);
                }
                if (urlPath === "/api/emp-master/excel/template" || urlPath === "/api/emp-master/excel/sample") {
                    return await employeeMasterApi.handle(demoCtx);
                }
                if (urlPath === "/api/vehicle-master-v2/excel/template") {
                    return await vehicleMasterV2Api.handle(demoCtx);
                }
                if (/^\/api\/geo\/pincode\/[^/]+\/?$/i.test(urlPath)) {
                    return await geoPincodeApi.handle({ ...demoCtx, skipPersist: true });
                }
            }
        }
        if (!hasDatabaseConfig && session.isDemo && /^\/api\/geo\/pincode\/bulk\/?$/i.test(urlPath) && req.method === "POST") {
            return await geoPincodeApi.handle({
                req, res, urlPath, user, session, pool: null,
                readBody, sendJson, deny,
                resolveAuthorizedCompanyId: async () => 1,
                skipPersist: true
            });
        }
        if (!hasDatabaseConfig && session.isDemo && (urlPath === "/api/crm-leads" || urlPath.startsWith("/api/crm-leads/"))) {
            const handled = await crmLeadV3Api.handleRequest({
                req, res, urlPath, user, session, pool: null,
                readBody, sendJson, deny,
                hasCompanyAccess: async () => true,
                hasDatabaseConfig: false
            });
            if (handled !== false) return handled;
        }
        if (/^\/api\/geo\/pincode\/[^/]+\/?$/i.test(urlPath)) {
            return await geoPincodeApi.handle({
                req, res, urlPath, user, session, pool,
                readBody, sendJson, deny, resolveAuthorizedCompanyId,
                skipPersist: !hasDatabaseConfig
            });
        }
        // GL Master, Tax Master, GST Classification (GST-001), and Vouchers have their own Finance/Admin RBAC checks; keep these exceptions scoped to these APIs only.
        if(urlPath.startsWith("/api/finance/gl-accounts")) return await accountModuleApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        if(urlPath.startsWith("/api/finance/tax-master")) return await taxMasterApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        if(urlPath.startsWith("/api/finance/gst-classifications") || urlPath.startsWith("/api/finance/vouchers")) return await gstModuleApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        if(urlPath.startsWith("/api/tax-compliance")) return await taxComplianceApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        if(urlPath.startsWith("/api/department-master")) return await departmentMasterApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        if(urlPath.startsWith("/api/emp-master")) return await employeeMasterApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess,securityEngine});
        if(urlPath.startsWith("/api/std-masters")) return await stdMastersApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        if(urlPath.startsWith("/api/vehicle-master-v2")) return await vehicleMasterV2Api.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        if(urlPath.startsWith("/api/master-relationships")) return await masterRelationshipApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        if(urlPath.startsWith("/api/otc")) return await transportOtcApi.handle({req,res,urlPath,user,session,pool,readBody,sendJson,deny,resolveAuthorizedCompanyId,hasCompanyAccess});
        // Enforce the temporary Superadmin-only policy for every protected API,
        // including direct module/API requests and sessions created before this change.
        if (user?.is_super_admin !== true) {
            return deny(res, 403, "SUPERADMIN ONLY: THIS ERP IS CURRENTLY OPERATED BY THE SYSTEM SUPERADMIN.");
        }
        if (urlPath.startsWith("/api/admin/seed/")) {
            return await adminSeedApi.handle({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId, hasCompanyAccess });
        }
        if(urlPath.startsWith("/api/admin/")) {
                    const out = await adminApi({req,res,urlPath,user,session,pool,sessions,readBody,hashPassword,verifyPassword,sendJson,deny,hasDatabaseConfig,authToken});
                    if(req.method!=="GET" && req.method!=="HEAD"){
                        userCache.clear();
                        companyAccessCache.clear();
                        securityMeCache.clear();
                    }
                    return out;
                }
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
        // BRANCH CONTEXT AND BRANCH MASTER
        if (urlPath === "/api/branches" && req.method === "GET") {
            const cid=await resolveAuthorizedCompanyId(req,user,session);
            if(session.mode!=="admin" || !cid) return deny(res,403,"COMPANY ACCESS DENIED");
            const branchViewFields=await guards.authorize(pool,user,cid,"MST_BRANCH","VIEW");
            const canAssignBranches=user.is_super_admin || await securityEngine.checkPermission(pool,user.user_id,cid,"MST_BRANCH","ASSIGN");
            const branches=await pool.query(`
                SELECT b.branch_id,b.branch_code,b.branch_name,
                       CASE WHEN b.uses_company_billing_name THEN COALESCE(NULLIF(c.trade_display_name,''),c.company_legal_name) ELSE b.billing_name END AS billing_name,
                       CASE WHEN b.uses_company_address THEN c.registered_city ELSE b.city END AS city,
                       CASE WHEN b.uses_company_address THEN c.registered_state ELSE b.state END AS state,
                       b.is_default,b.is_active,b.uses_company_address,b.uses_company_billing_name,b.uses_company_contact
                FROM public.branch_master b
                JOIN public.company_master c ON c.company_id=b.company_id
                WHERE b.company_id=$1
                  AND ($2::boolean OR EXISTS(
                    SELECT 1 FROM public.user_branch_access a
                    WHERE a.company_id=b.company_id AND a.branch_id=b.branch_id
                      AND a.user_id=$3 AND a.is_active=TRUE
                  ))
                ORDER BY b.is_default DESC,b.branch_name
            `,[cid,canAssignBranches,user.user_id]);
            const users=canAssignBranches ? (await pool.query(`
                SELECT u.user_id::text,u.full_name,u.username
                FROM public.user_master u
                JOIN public.user_company_access a ON a.user_id=u.user_id
                WHERE a.company_id=$1 AND a.is_active=TRUE AND u.is_active=TRUE
                  AND u.is_super_admin=FALSE
                ORDER BY u.full_name
            `,[cid])).rows : [];
            const userAccess=canAssignBranches ? (await pool.query("SELECT branch_id,user_id::text FROM public.user_branch_access WHERE company_id=$1 AND is_active=TRUE",[cid])).rows : [];
            return sendJson(res,200,{success:true,branches:branches.rows.map(row=>guards.filterReadableFields(row,branchViewFields,["branch_id","branch_code"])),assignableUsers:users,userAccess});
        }
        if (req.method === "GET" && /^\/api\/branches\/\d+$/.test(urlPath)) {
            const cid=await resolveAuthorizedCompanyId(req,user,session),bid=Number(urlPath.split("/")[3]);
            if(session.mode!=="admin" || !cid || !await hasBranchAccess(user,cid,bid)) return deny(res,403,"BRANCH ACCESS DENIED");
            const fp=await guards.authorize(pool,user,cid,"MST_BRANCH","VIEW");
            const result=await pool.query("SELECT branch_id,company_id,branch_code,branch_name,billing_name,address_line1,address_line2,pincode,city,state,country,contact_number,email,is_default,is_active,uses_company_address,uses_company_billing_name,uses_company_contact FROM public.branch_master WHERE company_id=$1 AND branch_id=$2",[cid,bid]);
            if(!result.rowCount) return deny(res,404,"BRANCH NOT FOUND");
            return sendJson(res,200,{success:true,branch:guards.filterReadableFields(result.rows[0],fp,["branch_id","company_id","branch_code","is_default","is_active"])});
        }
        if (urlPath === "/api/branches/update" && req.method === "POST") {
            const cid=await resolveAuthorizedCompanyId(req,user,session);
            if(session.mode!=="admin" || !cid) return deny(res,403,"COMPANY ACCESS DENIED");
            const fp=await guards.authorize(pool,user,cid,"MST_BRANCH","EDIT");
            const d=await readBody(req),bid=Number(d.branchId);
            if(!Number.isSafeInteger(bid)||bid<1) return deny(res,400,"INVALID BRANCH");
            const name=String(d.branchName||"").trim(),billingInput=String(d.billingName||"").trim();
            const useCompanyAddress=d.useCompanyAddress!==false;
            const addressInput=String(d.addressLine1||"").trim(),cityInput=String(d.city||"").trim(),stateInput=String(d.state||"").trim();
            const pincodeInput=String(d.pincode||"").trim(),phoneInput=String(d.contactNumber||"").trim(),emailInput=String(d.email||"").trim();
            if(!name||name.length>120||billingInput.length>160) return deny(res,400,"VALID BRANCH NAME OR BILLING NAME");
            if(!useCompanyAddress&&(!addressInput||addressInput.length>250||!cityInput||cityInput.length>100||!stateInput||stateInput.length>100)) return deny(res,400,"BRANCH ADDRESS, CITY AND STATE ARE REQUIRED WHEN COMPANY ADDRESS IS NOT USED");
            if(pincodeInput&&!/^\d{5,10}$/.test(pincodeInput)) return deny(res,400,"INVALID PIN CODE");
            if(emailInput&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput)||emailInput.length>160)) return deny(res,400,"INVALID EMAIL");
            const input={branchName:name,billingName:billingInput,useCompanyAddress,addressLine1:addressInput,addressLine2:String(d.addressLine2||"").trim(),pincode:pincodeInput,city:cityInput,state:stateInput,country:String(d.country||"India").trim(),contactNumber:phoneInput,email:emailInput};
            guards.validateMapped(input,{branchName:"branch_name",billingName:"billing_name",useCompanyAddress:"uses_company_address",addressLine1:"address_line1",addressLine2:"address_line2",pincode:"pincode",city:"city",state:"state",country:"country",contactNumber:"contact_number",email:"email"},fp);
            const db=await pool.connect();
            try{
                await db.query("BEGIN");
                const old=await db.query("SELECT branch_id,is_default FROM public.branch_master WHERE company_id=$1 AND branch_id=$2 AND is_active=TRUE FOR UPDATE",[cid,bid]);
                if(!old.rowCount) throw Object.assign(Error("BRANCH NOT FOUND"),{statusCode:404});
                const company=(await db.query("SELECT company_legal_name,trade_display_name,registered_address_line1,registered_address_line2,registered_pin,registered_city,registered_state,registered_country,official_contact_number,official_email FROM public.company_master WHERE company_id=$1",[cid])).rows[0];
                if(!company) throw Object.assign(Error("COMPANY NOT FOUND"),{statusCode:404});
                const billing=billingInput||company.trade_display_name||company.company_legal_name;
                const address=useCompanyAddress?company.registered_address_line1:addressInput;
                const address2=useCompanyAddress?company.registered_address_line2:(input.addressLine2||null);
                const pincode=useCompanyAddress?company.registered_pin:(pincodeInput||null);
                const city=useCompanyAddress?company.registered_city:cityInput;
                const state=useCompanyAddress?company.registered_state:stateInput;
                const country=useCompanyAddress?(company.registered_country||"India"):(input.country||"India");
                const phone=phoneInput||company.official_contact_number||null,email=emailInput||company.official_email||null;
                const updated=await db.query("UPDATE public.branch_master SET branch_name=$3,billing_name=$4,address_line1=$5,address_line2=$6,pincode=$7,city=$8,state=$9,country=$10,contact_number=$11,email=$12,uses_company_address=$13,uses_company_billing_name=$14,uses_company_contact=$15,updated_at=NOW() WHERE company_id=$1 AND branch_id=$2 RETURNING branch_id,branch_code,branch_name,billing_name,is_default",[cid,bid,name,billing,address,address2,pincode,city,state,country,phone,email,useCompanyAddress,!billingInput,!phoneInput&&!emailInput]);
                await db.query("INSERT INTO public.erp_security_audit(company_id,event_type,new_value,changed_by,remarks) VALUES($1,'BRANCH_UPDATED',$2::jsonb,$3,$4)",[cid,JSON.stringify(updated.rows[0]),user.user_id,"BRANCH MASTER"]);
                await db.query("COMMIT");
                return sendJson(res,200,{success:true,branch:updated.rows[0]});
            }catch(e){try{await db.query("ROLLBACK")}catch{}return deny(res,e.statusCode||500,e.message||"BRANCH UPDATE FAILED")}
            finally{db.release()}
        }
        if (urlPath === "/api/branches/bulk-delete" && req.method === "POST") {
            const cid=await resolveAuthorizedCompanyId(req,user,session);
            if(session.mode!=="admin" || !cid) return deny(res,403,"COMPANY ACCESS DENIED");
            await guards.authorize(pool,user,cid,"MST_BRANCH","DELETE");
            const d=await readBody(req,8*1024*1024);
            const ids=[...new Set((Array.isArray(d?.ids)?d.ids:[]).map(Number).filter(n=>Number.isSafeInteger(n)&&n>0))];
            if(!ids.length) return deny(res,400,"NO BRANCH IDS PROVIDED");
            const skipped=[];
            let deletedCount=0;
            for(let i=0;i<ids.length;i+=500){
                const batch=ids.slice(i,i+500);
                const defRes=await pool.query("SELECT branch_id,branch_name FROM public.branch_master WHERE company_id=$1 AND branch_id=ANY($2::bigint[]) AND is_default=TRUE",[cid,batch]);
                for(const b of defRes.rows) skipped.push({id:b.branch_id,code:b.branch_name,reason:"Default Head Office branch cannot be deleted"});
                const del=await pool.query("UPDATE public.branch_master SET is_active=FALSE,updated_at=NOW() WHERE company_id=$1 AND branch_id=ANY($2::bigint[]) AND is_default=FALSE AND is_active=TRUE RETURNING branch_id",[cid,batch]);
                deletedCount+=del.rowCount;
            }
            return sendJson(res,200,{success:true,deletedCount,skipped,message:`Deleted ${deletedCount} branch(es)`+(skipped.length?`, skipped ${skipped.length} default branch.`:"." )});
        }
        if (urlPath === "/api/branches/assign" && req.method === "POST") {
            const cid=await resolveAuthorizedCompanyId(req,user,session);
            if(session.mode!=="admin" || !cid) return deny(res,403,"COMPANY ACCESS DENIED");
            await guards.authorize(pool,user,cid,"MST_BRANCH","ASSIGN");
            const d=await readBody(req),bid=Number(d.branchId);
            if(!Number.isSafeInteger(bid)||bid<1||!Array.isArray(d.userIds)||d.userIds.length>200) return deny(res,400,"INVALID BRANCH ASSIGNMENT");
            const ids=[...new Set(d.userIds.map(String))];
            if(ids.some(x=>!/^[1-9][0-9]{0,18}$/.test(x))) return deny(res,400,"INVALID USER ID");
            const db=await pool.connect();
            try {
                await db.query("BEGIN");
                const branch=await db.query("SELECT branch_id FROM public.branch_master WHERE company_id=$1 AND branch_id=$2 AND is_active=TRUE FOR UPDATE",[cid,bid]);
                if(!branch.rowCount) throw Object.assign(Error("BRANCH NOT FOUND"),{statusCode:404});
                if(ids.length){
                    const valid=await db.query("SELECT u.user_id::text FROM public.user_master u JOIN public.user_company_access a ON a.user_id=u.user_id WHERE a.company_id=$1 AND a.is_active AND u.is_active AND NOT u.is_super_admin AND u.user_id=ANY($2::bigint[])",[cid,ids]);
                    if(valid.rowCount!==ids.length) throw Object.assign(Error("ONE OR MORE USERS DO NOT HAVE ACTIVE COMPANY ACCESS"),{statusCode:400});
                }
                const assigned=[...new Set([...ids,String(user.user_id)])];
                await db.query("UPDATE public.user_branch_access SET is_active=FALSE WHERE company_id=$1 AND branch_id=$2 AND NOT(user_id=ANY($3::bigint[]))",[cid,bid,assigned]);
                await db.query("INSERT INTO public.user_branch_access(company_id,branch_id,user_id,assigned_by) SELECT $1,$2,x,$3 FROM unnest($4::bigint[]) x ON CONFLICT(company_id,branch_id,user_id) DO UPDATE SET is_active=TRUE,assigned_by=EXCLUDED.assigned_by,assigned_at=now()",[cid,bid,user.user_id,assigned]);
                await db.query("INSERT INTO public.erp_security_audit(company_id,event_type,new_value,changed_by,remarks) VALUES($1,'BRANCH_ACCESS_UPDATED',$2::jsonb,$3,$4)",[cid,JSON.stringify({branchId:bid,userIds:assigned}),user.user_id,"BRANCH MASTER"]);
                await db.query("COMMIT");
                return sendJson(res,200,{success:true,assignedUserCount:assigned.length});
            } catch(e) {
                try{await db.query("ROLLBACK");}catch{}
                return deny(res,e.statusCode||500,e.message||"BRANCH ASSIGNMENT FAILED");
            } finally {db.release();}
        }
        if (urlPath === "/api/branch/context" && req.method === "GET") {
            const cid=await resolveAuthorizedCompanyId(req,user,session);
            if(session.mode!=="admin" || !cid) return deny(res,403,"COMPANY ACCESS DENIED");
            const [branches, usersRes] = await Promise.all([
                pool.query(`
                    SELECT b.branch_id,b.branch_code,b.branch_name,b.billing_name,b.city,b.state,b.is_default
                    FROM public.branch_master b
                    WHERE b.company_id=$1 AND b.is_active=TRUE
                      AND ($2::boolean OR EXISTS(
                        SELECT 1 FROM public.user_branch_access a
                        WHERE a.company_id=b.company_id AND a.branch_id=b.branch_id
                          AND a.user_id=$3 AND a.is_active=TRUE
                      ))
                    ORDER BY b.is_default DESC,b.branch_name
                `,[cid,!!user.is_super_admin,user.user_id]),
                user.is_super_admin ? pool.query(`
                    SELECT u.user_id::text,u.full_name,u.username
                    FROM public.user_master u
                    JOIN public.user_company_access a ON a.user_id=u.user_id
                    WHERE a.company_id=$1 AND a.is_active=TRUE AND u.is_active=TRUE
                      AND u.is_super_admin=FALSE
                    ORDER BY u.full_name
                `,[cid]) : Promise.resolve({ rows: [] })
            ]);
            const users = usersRes.rows || [];
            const active=branches.rows.find(b=>String(b.branch_id)===String(session.branchId)) || branches.rows.find(b=>b.is_default) || branches.rows[0] || null;
            if(active && (!session.companyId || !session.branchId || String(session.companyId)===String(cid))) {
                const changed = String(session.companyId) !== String(cid) || String(session.branchId) !== String(active.branch_id);
                session.companyId=cid;
                session.branchId=active.branch_id;
                if (changed) await persistSession(authToken,session);
            }
            return sendJson(res,200,{success:true,companyId:cid,activeBranch:active,branches:branches.rows,assignableUsers:users});
        }
        if (urlPath === "/api/branch/print-context" && req.method === "GET") {
            const cid=await resolveAuthorizedCompanyId(req,user,session),bid=Number(req.headers["x-branch-id"]||session.branchId||0);
            if(session.mode!=="admin" || !cid || !await hasBranchAccess(user,cid,bid)) return deny(res,403,"BRANCH ACCESS DENIED");
            const result=await pool.query(`
                SELECT c.company_legal_name,c.trade_display_name,c.pan AS company_pan,c.gstin AS company_gstin,
                       c.registered_address_line1,c.registered_address_line2,c.registered_pin,c.registered_city,c.registered_state,c.registered_country,
                       c.official_contact_number AS company_contact_number,c.official_email AS company_email,c.company_website,
                       b.branch_id,b.branch_code,b.branch_name,
                       CASE WHEN b.uses_company_billing_name THEN COALESCE(NULLIF(c.trade_display_name,''),c.company_legal_name) ELSE b.billing_name END AS billing_name,
                       CASE WHEN b.uses_company_address THEN c.registered_address_line1 ELSE b.address_line1 END AS address_line1,
                       CASE WHEN b.uses_company_address THEN c.registered_address_line2 ELSE b.address_line2 END AS address_line2,
                       CASE WHEN b.uses_company_address THEN c.registered_pin ELSE b.pincode END AS pincode,
                       CASE WHEN b.uses_company_address THEN c.registered_city ELSE b.city END AS city,
                       CASE WHEN b.uses_company_address THEN c.registered_state ELSE b.state END AS state,
                       CASE WHEN b.uses_company_address THEN c.registered_country ELSE b.country END AS country,
                       CASE WHEN b.uses_company_contact THEN c.official_contact_number ELSE COALESCE(b.contact_number,c.official_contact_number) END AS contact_number,
                       CASE WHEN b.uses_company_contact THEN c.official_email ELSE COALESCE(b.email,c.official_email) END AS email,
                       b.is_default
                FROM public.branch_master b
                JOIN public.company_master c ON c.company_id=b.company_id
                WHERE b.company_id=$1 AND b.branch_id=$2 AND b.is_active=TRUE
            `,[cid,bid]);
            if(!result.rowCount) return deny(res,404,"ACTIVE BRANCH NOT FOUND");
            const row=result.rows[0];
            return sendJson(res,200,{success:true,printContext:{
                company:{legalName:row.company_legal_name,displayName:row.trade_display_name,pan:row.company_pan,gstin:row.company_gstin,address:{line1:row.registered_address_line1,line2:row.registered_address_line2,pincode:row.registered_pin,city:row.registered_city,state:row.registered_state,country:row.registered_country},phone:row.company_contact_number,email:row.company_email,website:row.company_website},
                branch:{id:row.branch_id,code:row.branch_code,name:row.branch_name,billingName:row.billing_name,address:{line1:row.address_line1,line2:row.address_line2,pincode:row.pincode,city:row.city,state:row.state,country:row.country},phone:row.contact_number,email:row.email,isHeadOffice:row.is_default}
            }});
        }
        if (urlPath === "/api/branch/select" && req.method === "POST") {
            const d=await readBody(req),bid=Number(d.branchId),cid=await resolveAuthorizedCompanyId(req,user,session,Number(d.companyId||0));
            if(!cid || !Number.isSafeInteger(bid)||!await hasBranchAccess(user,cid,bid)) return deny(res,403,"BRANCH ACCESS DENIED");
            session.companyId=cid;
            session.branchId=bid;
            await persistSession(authToken,session);
            const r=await pool.query("SELECT b.branch_id,b.branch_code,b.branch_name,b.billing_name,b.address_line1,b.address_line2,b.pincode,b.city,b.state,b.country,b.contact_number,b.email,b.uses_company_address,b.uses_company_billing_name,b.uses_company_contact,c.company_legal_name,c.trade_display_name,c.registered_address_line1 AS company_address_line1,c.registered_address_line2 AS company_address_line2,c.registered_pin AS company_pin,c.registered_city AS company_city,c.registered_state AS company_state,c.registered_country AS company_country,c.official_contact_number AS company_contact_number,c.official_email AS company_email FROM public.branch_master b JOIN public.company_master c ON c.company_id=b.company_id WHERE b.company_id=$1 AND b.branch_id=$2",[cid,bid]);
            return sendJson(res,200,{success:true,branch:r.rows[0]});
        }
        if (urlPath === "/api/branches/create" && req.method === "POST") {
            const cid=await resolveAuthorizedCompanyId(req,user,session);
            if(session.mode!=="admin" || !cid) return deny(res,403,"COMPANY ACCESS DENIED");
            const branchWriteFields=await guards.authorize(pool,user,cid,"MST_BRANCH","CREATE");
            const d=await readBody(req);
            const name=String(d.branchName||"").trim(),billingInput=String(d.billingName||"").trim();
            const useCompanyAddress=d.useCompanyAddress!==false;
            const addressInput=String(d.addressLine1||"").trim(),cityInput=String(d.city||"").trim(),stateInput=String(d.state||"").trim();
            const pincodeInput=String(d.pincode||"").trim(),phoneInput=String(d.contactNumber||"").trim(),emailInput=String(d.email||"").trim();
            if(!name||name.length>120||billingInput.length>160) return deny(res,400,"VALID BRANCH NAME OR BILLING NAME");
            if(!useCompanyAddress&&(!addressInput||addressInput.length>250||!cityInput||cityInput.length>100||!stateInput||stateInput.length>100)) return deny(res,400,"BRANCH ADDRESS, CITY AND STATE ARE REQUIRED WHEN COMPANY ADDRESS IS NOT USED");
            if(pincodeInput&&!/^\d{5,10}$/.test(pincodeInput)) return deny(res,400,"INVALID PIN CODE");
            if(emailInput&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput)||emailInput.length>160)) return deny(res,400,"INVALID EMAIL");
            const branchInput=Object.fromEntries(Object.entries({branchName:name,billingName:billingInput,useCompanyAddress,addressLine1:addressInput,addressLine2:d.addressLine2,pincode:pincodeInput,city:cityInput,state:stateInput,country:d.country||"India",contactNumber:phoneInput,email:emailInput}).filter(([,v])=>v!==undefined&&v!==null&&String(v).trim()!==""));
            guards.validateMapped(branchInput,{branchName:"branch_name",billingName:"billing_name",useCompanyAddress:"uses_company_address",addressLine1:"address_line1",addressLine2:"address_line2",pincode:"pincode",city:"city",state:"state",country:"country",contactNumber:"contact_number",email:"email"},branchWriteFields);
            if(!Array.isArray(d.userIds)||d.userIds.length>200) return deny(res,400,"INVALID BRANCH USER ASSIGNMENTS");
            const ids=[...new Set(d.userIds.map(String))];
            if(ids.length && !user.is_super_admin) await guards.authorize(pool,user,cid,"MST_BRANCH","ASSIGN");
            if(ids.some(x=>!/^[1-9][0-9]{0,18}$/.test(x))) return deny(res,400,"INVALID USER ID");
            const db=await pool.connect();
            try {
                await db.query("BEGIN");
                if(ids.length){
                    const valid=await db.query("SELECT u.user_id::text FROM public.user_master u JOIN public.user_company_access a ON a.user_id=u.user_id WHERE a.company_id=$1 AND a.is_active AND u.is_active AND NOT u.is_super_admin AND u.user_id=ANY($2::bigint[])",[cid,ids]);
                    if(valid.rowCount!==ids.length) throw Object.assign(Error("ONE OR MORE USERS DO NOT HAVE ACTIVE COMPANY ACCESS"),{statusCode:400});
                }
                const company=(await db.query("SELECT company_legal_name,trade_display_name,registered_address_line1,registered_address_line2,registered_pin,registered_city,registered_state,registered_country,official_contact_number,official_email FROM public.company_master WHERE company_id=$1 FOR UPDATE",[cid])).rows[0];
                if(!company) throw Object.assign(Error("COMPANY NOT FOUND"),{statusCode:404});
                const billing=billingInput||company.trade_display_name||company.company_legal_name;
                const address=useCompanyAddress?company.registered_address_line1:addressInput;
                const address2=useCompanyAddress?company.registered_address_line2:(String(d.addressLine2||"").trim()||null);
                const pincode=useCompanyAddress?company.registered_pin:(pincodeInput||null);
                const city=useCompanyAddress?company.registered_city:cityInput;
                const state=useCompanyAddress?company.registered_state:stateInput;
                const country=useCompanyAddress?company.registered_country:(String(d.country||"India").trim());
                const phone=phoneInput||company.official_contact_number||null,email=emailInput||company.official_email||null;
                const saved=await db.query("INSERT INTO public.branch_master(company_id,branch_name,billing_name,address_line1,address_line2,pincode,city,state,country,contact_number,email,is_default,uses_company_address,uses_company_billing_name,uses_company_contact,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,false,$12,$13,$14,$15) RETURNING branch_id,branch_code,branch_name,billing_name,is_default",[cid,name,billing,address,address2,pincode,city,state,country,phone,email,useCompanyAddress,!billingInput,!phoneInput&&!emailInput,user.user_id]);
                const bid=saved.rows[0].branch_id;
                const assigned=[...new Set([...ids,String(user.user_id)])];
                await db.query(`
                    INSERT INTO public.user_branch_access(company_id,branch_id,user_id,assigned_by)
                    SELECT $1,$2,x,$3 FROM unnest($4::bigint[]) x
                    ON CONFLICT(company_id,branch_id,user_id) DO UPDATE SET is_active=true,assigned_by=EXCLUDED.assigned_by,assigned_at=now()
                `,[cid,bid, user.user_id, assigned]);
                await db.query("INSERT INTO public.erp_security_audit(company_id,event_type,new_value,changed_by,remarks) VALUES($1,'BRANCH_CREATED',$2::jsonb,$3,$4)",[cid,JSON.stringify(saved.rows[0]),user.user_id,"BRANCH MASTER"]);
                await db.query("COMMIT");
                return sendJson(res,201,{success:true,branch:saved.rows[0]});
            } catch(e) {
                try{await db.query("ROLLBACK");}catch{}
                return deny(res,e.statusCode||(e.code==="23505"?409:500),e.statusCode?e.message:e.code==="23505"?"BRANCH NAME ALREADY EXISTS":"BRANCH SAVE FAILED");
            } finally {db.release();}
        }
        if(req.method==="GET" && urlPath==="/api/security/me") {
            const cid=await resolveAuthorizedCompanyId(req,user,session);
            if(session.mode!=="admin" || !cid)return deny(res,403,"COMPANY ACCESS DENIED");
            const sKey = `${user.user_id}:${cid}`;
            const cached = securityMeCache.get(sKey);
            if (cached && cached.exp > Date.now()) {
                return sendJson(res, 200, cached.payload);
            }
            const permissions=await securityEngine.getUserPermissions(pool,user.user_id,cid);
            const resourceCodes=[...new Set(permissions.map(p=>p.resource_code))];
            const fields=await securityEngine.getAllFieldPermissions(pool,user.user_id,cid,resourceCodes);
            const payload={success:true,companyId:cid,isSuperAdmin:user.is_super_admin,permissions,fields};
            securityMeCache.set(sKey, { payload, exp: Date.now() + 20000 });
            return sendJson(res,200,payload);
        }
        // ============================================
// BUDGET & PERFORMANCE API
if (urlPath.startsWith("/api/budget/")) {
    return await budgetApi({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess });
}

// PARTY MASTER API — company-wide reusable business-party register
if (urlPath === "/api/party-master" || urlPath.startsWith("/api/party-master/")) {
    return await partyApi.handleRequest({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess });
}

// VHC-01 VEHICLE MASTER API (Simple basic fields + conditional Own/Hired)
if (urlPath === "/api/vhc-basic" || urlPath.startsWith("/api/vhc-basic/")) {
    return await vhcBasicApi({ req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess });
}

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

if (urlPath === "/api/enq/masters" || urlPath.startsWith("/api/enq/masters/")) {
    const handled = await enquiryDbApi.handleMasterRequest({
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
    if (handled !== false) return handled;
}

if (urlPath.startsWith("/api/cst/") || urlPath.startsWith("/api/enq/")) {
    const handled = await cstEnqApi({
        req,
        res,
        urlPath,
        user,
        session,
        pool,
        readBody,
        sendJson,
        deny,
        hasCompanyAccess,
        hasBranchAccess,
        securityEngine
    });
    if (handled !== false) return handled;
}

if (
    urlPath === "/api/employees" ||
    urlPath.startsWith("/api/employees/") ||
    urlPath === "/api/lead-channels" ||
    urlPath.startsWith("/api/lead-channels/") ||
    urlPath === "/api/crm/assignment-branches"
) {
    const handled = await crmEmpApi.handleRequest({
        req,
        res,
        urlPath,
        user,
        session,
        pool,
        readBody,
        sendJson,
        deny,
        hasCompanyAccess,
        securityEngine
    });
    if (handled !== false) return handled;
}

if (
    urlPath === "/api/crm-leads" ||
    urlPath.startsWith("/api/crm-leads/")
) {
    const handled = await crmLeadV3Api.handleRequest({
        req,
        res,
        urlPath,
        user,
        session,
        pool,
        readBody,
        sendJson,
        deny,
        hasCompanyAccess,
        hasDatabaseConfig
    });
    if (handled !== false) return handled;
}

if (
    urlPath === "/api/leads" ||
    urlPath.startsWith("/api/leads/") ||
    urlPath === "/api/lead-sources" ||
    urlPath.startsWith("/api/lead-sources/")
) {
    const handled = await leadApi.handleRequest({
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
    if (handled !== false) return handled;
}

if (
    urlPath === "/api/crm/customer-followups" ||
    urlPath.startsWith("/api/crm/customer-followups/") ||
    urlPath === "/api/crm/enquiry-followups" ||
    urlPath.startsWith("/api/crm/enquiry-followups/")
) {
    const handled = await crmFollowupApi.handleRequest({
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
    if (handled !== false) return handled;
}
        // Dynamic, company-scoped lookup master used by Enquiry fields.
        if (urlPath === "/api/lookup-master" && req.method === "GET") {
            const params = new URL(req.url,"http://localhost").searchParams;
            const type = String(params.get("type") || "").toUpperCase();
            const q = String(params.get("q") || "").trim().slice(0,100);
            const customerTypes = ["COMPANY_TYPE","NATURE_OF_BUSINESS"];
            const enquiryTypes = ["LEAD_SOURCE","MATERIAL","PACKAGING","LOAD_TYPE","TRUCK_TYPE"];
            if (customerTypes.includes(type)) await guards.authorize(pool,user,session.companyId,guards.CUSTOMER,"VIEW");
            else if (enquiryTypes.includes(type)) await guards.authorize(pool,user,session.companyId,guards.ENQUIRY,"VIEW");
            else return deny(res,400,"INVALID LOOKUP TYPE");
            const r = await pool.query("SELECT lookup_id,lookup_type,lookup_value FROM public.erp_lookup_values WHERE company_id=$1 AND lookup_type=$2 AND is_active=TRUE AND ($3='' OR strpos(lower(lookup_value),lower($3))>0) ORDER BY lookup_value LIMIT 20",[session.companyId,type,q]);
            return sendJson(res,200,{success:true,values:r.rows});
        }
        if (urlPath === "/api/lookup-master" && req.method === "POST") {
            const d = await readBody(req);
            const type = String(d?.type || "").toUpperCase();
            const value = typeof d?.value === "string" ? d.value.trim().replace(/\s+/g," ") : "";
            const customerTypes = ["COMPANY_TYPE","NATURE_OF_BUSINESS"];
            const enquiryTypes = ["LEAD_SOURCE","MATERIAL","PACKAGING","LOAD_TYPE","TRUCK_TYPE"];
            if (customerTypes.includes(type)) await guards.authorize(pool,user,session.companyId,guards.CUSTOMER,"CREATE");
            else if (enquiryTypes.includes(type)) await guards.authorize(pool,user,session.companyId,guards.ENQUIRY,"CREATE");
            else return deny(res,400,"INVALID LOOKUP TYPE");
            if (!value || value.length>120) return deny(res,400,"INVALID MASTER VALUE");
            const r = await pool.query("INSERT INTO public.erp_lookup_values(company_id,lookup_type,lookup_value,created_by) VALUES($1,$2,$3,$4) ON CONFLICT(company_id,lookup_type,normalized_value) DO UPDATE SET is_active=TRUE RETURNING lookup_id,lookup_type,lookup_value",[session.companyId,type,value,user.user_id]);
            return sendJson(res,201,{success:true,value:r.rows[0]});
        }
        if (req.method === "GET" && urlPath === "/api/enquiry/customers") {
            const fp = await guards.authorize(pool,user,session.companyId,guards.CUSTOMER,"VIEW");
            const q = (new URL(req.url,"http://localhost").searchParams.get("q") || "").trim().slice(0,100);
            const searchable = ["customer_name","customer_code","trade_name","customer_group","business_constitution","nature_of_business","contact_person","mobile","contact_phone","designation","email","city","state","pincode","company_email","company_phone","company_address","pan","gstin","cin_llpin","udyam_number","tan_number","epfo_registration_number","esic_registration_number","iec_number","factory_licence_number","shops_establishment_number","trade_licence_number","fssai_licence_number","pollution_consent_number"];
            const cols = searchable.filter(k=>fp[k]?.can_view);
            const where = cols.map(k=>`strpos(lower(coalesce(${k}::text,'')),lower($2))>0`).join(" OR ") || "FALSE";
            if(!await hasBranchAccess(user,session.companyId,session.branchId)) return deny(res,403,"BRANCH ACCESS DENIED");
            const r = await pool.query(`SELECT customer_id,customer_code,customer_name,trade_name,contact_person,mobile,designation,email,business_constitution,pincode,city,state,company_email,company_phone,company_address FROM public.customer_master WHERE company_id=$1 AND branch_id=$3 AND ($2='' OR ${where}) ORDER BY customer_name LIMIT 20`,[session.companyId,q,session.branchId]);
            return sendJson(res,200,{success:true,customers:r.rows.map(row=>guards.filterReadableFields(row,fp,["customer_id","customer_code"]))});
        }
        if(req.method==="POST" && urlPath==="/api/auth/select-company") {
            const d=await readBody(req), cid=Number(d.companyId);
            if(session.mode!=="admin") return deny(res,403,"LOGIN REQUIRED");
            const [r, branchAccess, accessOk] = await Promise.all([
                pool.query("SELECT company_id,company_legal_name,trade_display_name,business_type FROM public.company_master WHERE company_id=$1",[cid]),
                pool.query("SELECT b.branch_id FROM public.branch_master b LEFT JOIN public.user_branch_access a ON a.company_id=b.company_id AND a.branch_id=b.branch_id AND a.user_id=$2 AND a.is_active=TRUE WHERE b.company_id=$1 AND b.is_active=TRUE AND ($3::boolean OR a.user_id IS NOT NULL) ORDER BY (b.is_default AND ($3::boolean OR a.user_id IS NOT NULL)) DESC,b.branch_id LIMIT 1",[cid,user.user_id,!!user.is_super_admin]),
                user.is_super_admin ? Promise.resolve(true) : hasCompanyAccess(user,cid)
            ]);
            if(!r.rowCount) return deny(res,404,"COMPANY NOT FOUND");
            if(!user.is_super_admin && !accessOk) return deny(res,403,"COMPANY ACCESS DENIED");
            if(!branchAccess.rowCount) return deny(res,403,"NO ACTIVE BRANCH ACCESS. CONTACT COMPANY ADMINISTRATOR.");

            const nextBranchId = branchAccess.rows[0].branch_id;
            const sessionChanged = String(session.companyId) !== String(cid) || String(session.branchId) !== String(nextBranchId);
            session.companyId=cid;
            session.branchId=nextBranchId;

            const sKey = `${user.user_id}:${cid}`;
            const cachedSec = securityMeCache.get(sKey);
            const [permissions] = await Promise.all([
                (cachedSec && cachedSec.exp > Date.now())
                    ? Promise.resolve(cachedSec.payload.permissions)
                    : securityEngine.getUserPermissions(pool,user.user_id,cid),
                user.is_super_admin
                    ? pool.query("INSERT INTO public.user_company_access(user_id,company_id,is_active) VALUES ($1,$2,TRUE) ON CONFLICT(user_id,company_id) DO UPDATE SET is_active=TRUE WHERE public.user_company_access.is_active IS DISTINCT FROM TRUE",[user.user_id,cid])
                    : Promise.resolve(),
                sessionChanged ? persistSession(authToken,session) : Promise.resolve()
            ]);
            return sendJson(res,200,{success:true,company:r.rows[0],permissions,isSuperAdmin:user.is_super_admin});
        }
        if(urlPath==="/api/company" || urlPath.startsWith("/api/lookup/")) {
            if(session.mode!=="admin" || !user.is_super_admin) return deny(res,403,"ADMINISTRATION ACCESS DENIED");
        }
        if(urlPath.startsWith("/api/company/") && session.mode!=="admin") return deny(res,403,"COMPANY ACCESS REQUIRED");
        if(req.method==="GET" && urlPath==="/api/companies") {
            const r=await pool.query(`SELECT c.company_id,c.company_legal_name,c.trade_display_name,c.business_type,c.pan,c.gstin,c.registered_city,c.registered_state,c.official_email,c.official_contact_number FROM public.company_master c WHERE ($1::boolean OR EXISTS(SELECT 1 FROM public.user_company_access a WHERE a.company_id=c.company_id AND a.user_id=$2 AND a.is_active=TRUE)) ORDER BY c.company_id DESC`,[!!user.is_super_admin,user.user_id]);
            const companies=await Promise.all(r.rows.map(async company=>{
                const canEdit=!!user.is_super_admin || await securityEngine.checkPermission(pool,user.user_id,company.company_id,"MST_COMPANY","EDIT");
                const canView=!!user.is_super_admin || canEdit || await securityEngine.checkPermission(pool,user.user_id,company.company_id,"MST_COMPANY","VIEW");
                return {...company,can_view:canView,can_edit:canEdit};
            }));
            return sendJson(res,200,{success:true,companies});
        }
        const companyDetailMatch=urlPath.match(/^\/api\/company\/(\d+)$/);
        if(req.method==="GET"&&companyDetailMatch){
            const id=Number(companyDetailMatch[1]);
            if(!Number.isSafeInteger(id)||id<1) return deny(res,400,"INVALID COMPANY");
            if(!user.is_super_admin && (!await hasCompanyAccess(user,id) || (!await securityEngine.checkPermission(pool,user.user_id,id,"MST_COMPANY","VIEW") && !await securityEngine.checkPermission(pool,user.user_id,id,"MST_COMPANY","EDIT")))) return deny(res,403,"COMPANY VIEW ACCESS DENIED");
            const result=await pool.query("SELECT * FROM public.company_master WHERE company_id=$1",[id]);
            if(!result.rowCount) return deny(res,404,"COMPANY NOT FOUND");
            return sendJson(res,200,{success:true,company:result.rows[0]});
        }
        if(req.method==="POST"&&urlPath==="/api/company/update"){
            const d=await readBody(req),id=Number(d.companyId);
            if(!Number.isSafeInteger(id)||id<1) return deny(res,400,"INVALID COMPANY");
            if(!user.is_super_admin && (!await hasCompanyAccess(user,id) || !await securityEngine.checkPermission(pool,user.user_id,id,"MST_COMPANY","EDIT"))) return deny(res,403,"COMPANY EDIT ACCESS DENIED");
            const required=["companyLegalName","companyConstitution","companyBusinessType","companyPAN","registeredAddress1","registeredPIN","registeredCity","registeredState","companyContact","companyEmail"];
            if(required.some(k=>typeof d[k]!=="string"||!d[k].trim())) return deny(res,400,"PLEASE FILL ALL REQUIRED COMPANY FIELDS");
            const vals=[d.companyLegalName.trim(),d.companyDisplayName||null,d.companyConstitution,d.companyBusinessType,d.companyStartDate||null,d.companyCIN||null,d.companyPAN.trim().toUpperCase(),d.companyTAN||null,d.companyGSTIN||null,d.companyGSTType||null,d.companyGSTDate||null,d.companyMSME||null,d.companyIEC||null,d.registeredAddress1.trim(),d.registeredAddress2||null,d.registeredPIN.trim(),d.registeredCity.trim(),d.registeredState.trim(),d.registeredCountry||"India",d.communicationAddress1||null,d.communicationAddress2||null,d.communicationPIN||null,d.communicationCity||null,d.communicationState||null,d.communicationCountry||"India",d.companyContact.trim(),d.companyEmail.trim(),d.companyWebsite||null];
            const db=await pool.connect();
            try{
                await db.query("BEGIN");
                const updated=await db.query(`UPDATE public.company_master SET company_legal_name=$2,trade_display_name=$3,business_constitution=$4,business_type=$5,commencement_date=$6,cin_llpin=$7,pan=$8,tan=$9,gstin=$10,gst_registration_type=$11,gst_registration_date=$12,msme_udyam_number=$13,iec_code=$14,registered_address_line1=$15,registered_address_line2=$16,registered_pin=$17,registered_city=$18,registered_state=$19,registered_country=$20,communication_address_line1=$21,communication_address_line2=$22,communication_pin=$23,communication_city=$24,communication_state=$25,communication_country=$26,official_contact_number=$27,official_email=$28,company_website=$29 WHERE company_id=$1 RETURNING company_id,company_legal_name,trade_display_name,business_type`,[id,...vals]);
                if(!updated.rowCount) throw Object.assign(Error("COMPANY NOT FOUND"),{statusCode:404});
                await db.query("UPDATE public.branch_master SET updated_at=NOW() WHERE company_id=$1 AND is_default=TRUE",[id]);
                await db.query("INSERT INTO public.erp_security_audit(company_id,event_type,new_value,changed_by,remarks) VALUES($1,'COMPANY_UPDATED',$2::jsonb,$3,$4)",[id,JSON.stringify(updated.rows[0]),user.user_id,"COMPANY MASTER"]);
                await db.query("COMMIT");
                return sendJson(res,200,{success:true,message:"Company updated!",company:updated.rows[0]});
            }catch(e){try{await db.query("ROLLBACK")}catch{}return deny(res,e.statusCode||(e.code==="23505"?409:500),e.statusCode?e.message:e.code==="23505"?"COMPANY PAN / GSTIN ALREADY EXISTS":"COMPANY UPDATE FAILED")}
            finally{db.release()}
        }
        const match=urlPath.match(/^\/api\/(?:customers|enquiries)\/(\d+)$/);
        if(urlPath.startsWith("/api/customers/") || urlPath.startsWith("/api/enquiries/")) {
            const cid=Number(match?.[1]);
            if(session.companyId!==cid || !await hasCompanyAccess(user,cid)) return deny(res,403,"COMPANY ACCESS DENIED");
        }
        if(req.method==="GET" && urlPath.startsWith("/api/financial-years/")) {
            const rawCid=Number(urlPath.split("/")[3]);
            const cid=await resolveAuthorizedCompanyId(req,user,session,rawCid);
            if(session.mode!=="admin" || !cid || cid!==rawCid) return deny(res,403,"COMPANY ACCESS DENIED");
            let r=await pool.query(`SELECT id,financial_year,start_date::text,end_date::text,status,(NOW() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN start_date AND end_date AS is_current FROM public.financial_year_master WHERE company_id=$1 ORDER BY start_date DESC`,[cid]);
            if(!r.rows.some(y=>y.is_current)){
                await pool.query(`WITH f AS (SELECT EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'Asia/Kolkata') - INTERVAL '3 months')::int AS y) INSERT INTO public.financial_year_master(company_id,financial_year,start_date,end_date) SELECT $1,y::text||'-'||RIGHT((y+1)::text,2),MAKE_DATE(y,4,1),MAKE_DATE(y+1,3,31) FROM f ON CONFLICT(company_id,financial_year) DO NOTHING`,[cid]);
                r=await pool.query(`SELECT id,financial_year,start_date::text,end_date::text,status,(NOW() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN start_date AND end_date AS is_current FROM public.financial_year_master WHERE company_id=$1 ORDER BY start_date DESC`,[cid]);
            }
            return sendJson(res,200,{success:true,years:r.rows});
        }
        if(req.method==="POST" && urlPath==="/api/enquiry") {
            const d=await readBody(req);
            if(!d||typeof d!=="object"||Array.isArray(d))return deny(res,400,"INVALID REQUEST");
            const cid=Number(d.companyId);
            if(session.companyId!==cid || !await hasCompanyAccess(user,cid)) return deny(res,403,"COMPANY ACCESS DENIED");
            if(!await hasBranchAccess(user,cid,session.branchId)) return deny(res,403,"BRANCH ACCESS DENIED");
            const fp=await guards.authorize(pool,user,cid,guards.ENQUIRY,"CREATE");
            guards.validateMapped(d,guards.enquiryFields,fp,["companyId","customerId","companyType","companyEmail","companyPhone","companyAddress","customerPin","customerCity","customerState"]);
            for (const [key,label] of [["customerName","CUSTOMER NAME"],["contactPerson","CONTACT PERSON"],["mobile","MOBILE NUMBER"],["fromPin","LOADING PIN CODE"],["toPin","UNLOADING PIN CODE"],["materialNature","MATERIAL / COMMODITY"]]) {
                if (typeof d[key] !== "string" || !d[key].trim()) return deny(res,400,label+" REQUIRED");
            }
            if (!/^\d{6}$/.test(d.fromPin.trim()) || !/^\d{6}$/.test(d.toPin.trim())) return deny(res,400,"VALID 6-DIGIT PIN CODES REQUIRED");
            if (!/^\+?[0-9() -]{7,20}$/.test(d.mobile.trim())) return deny(res,400,"INVALID MOBILE NUMBER");
            req.erpBody=d;
        }
    }
    // 1. GET COMPANIES
    // GET BUSINESS TYPE MASTER
if (req.method === "GET" && urlPath === "/api/business-types") {
    try {
        if (businessTypesCache && businessTypesCache.exp > Date.now()) {
            return sendJson(res, 200, businessTypesCache.payload);
        }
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
        const payload = {
            success: true,
            businessTypes: r.rows
        };
        businessTypesCache = { payload, exp: Date.now() + 5 * 60 * 1000 };
        return sendJson(res, 200, payload);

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
                const headOffice=(await client.query("INSERT INTO public.branch_master(company_id,branch_name,billing_name,address_line1,address_line2,pincode,city,state,country,contact_number,email,is_default,uses_company_address,uses_company_billing_name,uses_company_contact,created_by) SELECT company_id,'Head Office',COALESCE(NULLIF(trade_display_name,''),company_legal_name),registered_address_line1,registered_address_line2,registered_pin,registered_city,registered_state,COALESCE(registered_country,'India'),official_contact_number,official_email,TRUE,TRUE,TRUE,TRUE,$2 FROM public.company_master WHERE company_id=$1 RETURNING branch_id",[r.rows[0].company_id,req.erpUser.user_id])).rows[0];
                if(!headOffice) throw new Error("HEAD OFFICE CREATION FAILED");
                await client.query("INSERT INTO public.user_company_access(user_id,company_id) VALUES ($1,$2) ON CONFLICT(user_id,company_id) DO NOTHING",[req.erpUser.user_id,r.rows[0].company_id]);
                await client.query("INSERT INTO public.user_branch_access(company_id,branch_id,user_id,assigned_by) VALUES($1,$2,$3,$3) ON CONFLICT(company_id,branch_id,user_id) DO UPDATE SET is_active=TRUE",[r.rows[0].company_id,headOffice.branch_id,req.erpUser.user_id]);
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
            const activeSession = req.erpSession;
            if (!activeSession) return deny(res,401,"ERP LOGIN REQUIRED");
            const cid = Number(urlPath.split("/")[3]);
            const fp=await guards.authorize(pool,req.erpUser,cid,guards.CUSTOMER,"VIEW");
            if(!await hasBranchAccess(req.erpUser,cid,activeSession.branchId)) return deny(res,403,"BRANCH ACCESS DENIED");
            const r=await pool.query("SELECT * FROM customer_master WHERE company_id=$1 AND branch_id=$2 ORDER BY customer_id",[cid,activeSession.branchId]);
            return sendJson(res,200,{success:true,customers:r.rows.map(row=>guards.filterReadableFields(row,fp,['customer_id']))});
        } catch (err) {
            return deny(res,err.statusCode||500,err.statusCode?err.message:"DATABASE OPERATION FAILED");
        }
    }

    // 4. GET ENQUIRIES
    if (req.method === "GET" && urlPath.startsWith("/api/enquiries/")) {
        try {
            const activeSession = req.erpSession;
            if (!activeSession) return deny(res,401,"ERP LOGIN REQUIRED");
            const cid = Number(urlPath.split("/")[3]);
            const fp=await guards.authorize(pool,req.erpUser,cid,guards.ENQUIRY,"VIEW");
            if(!await hasBranchAccess(req.erpUser,cid,activeSession.branchId)) return deny(res,403,"BRANCH ACCESS DENIED");
            const r=await pool.query("SELECT e.*,b.branch_code,b.branch_name,b.billing_name FROM enquiries e LEFT JOIN public.branch_master b ON b.company_id=e.company_id AND b.branch_id=e.branch_id WHERE e.company_id=$1 AND e.branch_id=$2 ORDER BY e.enquiry_id DESC",[cid,activeSession.branchId]);
            return sendJson(res,200,{success:true,enquiries:r.rows.map(row=>guards.filterReadableFields(row,fp,['enquiry_id','customer_id','branch_id','created_branch_id','branch_code','branch_name','billing_name']))});
        } catch (err) {
            return deny(res,err.statusCode||500,err.statusCode?err.message:"DATABASE OPERATION FAILED");
        }
    }

    // 5. SAVE ENQUIRY
    if (req.method === "POST" && urlPath === "/api/enquiry") {
        try {
            const activeSession = req.erpSession;
            if (!activeSession) return deny(res,401,"ERP LOGIN REQUIRED");
            const d = req.erpBody;
            const cid = Number(d.companyId);
            const cname = typeof d.customerName === "string" ? d.customerName.trim() : "";
            if (!cname && !d.customerId) return deny(res,400,"CUSTOMER NAME REQUIRED");
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                await client.query("SELECT pg_advisory_xact_lock($1::int,$2::int)",[62104,cid]);
                let customerId = d.customerId == null || d.customerId === "" ? null : Number(d.customerId);
                let customerName = cname;
                if (customerId !== null) {
                    if (!Number.isSafeInteger(customerId) || customerId < 1) { await client.query("ROLLBACK"); return deny(res,400,"INVALID CUSTOMER"); }
                    const customerViewFp = await guards.authorize(client,req.erpUser,cid,guards.CUSTOMER,"VIEW");
                    if (customerViewFp.customer_name?.can_view !== true) { await client.query("ROLLBACK"); return deny(res,403,"CUSTOMER NAME VIEW NOT PERMITTED"); }
                    const selected = await client.query("SELECT customer_id,customer_name FROM public.customer_master WHERE company_id=$1 AND customer_id=$2 AND branch_id=$3",[cid,customerId,activeSession.branchId]);
                    if (!selected.rowCount) { await client.query("ROLLBACK"); return deny(res,404,"CUSTOMER NOT FOUND"); }
                    customerName = selected.rows[0].customer_name;
                } else {
                    const existing = await client.query("SELECT customer_id,customer_name,branch_id FROM public.customer_master WHERE company_id=$1 AND lower(trim(customer_name))=lower(trim($2))",[cid,cname]);
                    if (existing.rowCount && String(existing.rows[0].branch_id)!==String(activeSession.branchId)) { await client.query("ROLLBACK"); return deny(res,409,"CUSTOMER EXISTS IN ANOTHER BRANCH. SWITCH TO THAT BRANCH TO USE IT."); }
                    if (existing.rowCount) {
                        customerId = existing.rows[0].customer_id;
                        customerName = existing.rows[0].customer_name;
                    } else {
                        const input = Object.fromEntries(Object.entries({
                            customerName:cname,contactPerson:d.contactPerson,mobile:d.mobile,designation:d.designation,email:d.email,
                            customerPin:d.customerPin,customerCity:d.customerCity,customerState:d.customerState,companyType:d.companyType,
                            companyEmail:d.companyEmail,companyPhone:d.companyPhone,companyAddress:d.companyAddress
                        }).filter(([,v])=>v!==undefined && v!==null && String(v).trim()!==""));
                        const customerFp = await guards.authorize(client,req.erpUser,cid,guards.CUSTOMER,"CREATE");
                        guards.validateMapped(input,guards.customerFromEnquiry,customerFp);
                        const created = await client.query(
                            "INSERT INTO public.customer_master(company_id,branch_id,created_branch_id,customer_name,business_constitution,contact_person,mobile,designation,email,city,state,pincode,company_email,company_phone,company_address,creation_source,created_by,updated_by,updated_at) VALUES($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'ENQUIRY',$15,$15,NOW()) RETURNING customer_id",
                            [cid,activeSession.branchId,cname,d.companyType||null,d.contactPerson||null,d.mobile||null,d.designation||null,d.email||null,d.customerCity||null,d.customerState||null,d.customerPin||null,d.companyEmail||null,d.companyPhone||null,d.companyAddress||null,req.erpUser.user_id]
                        );
                        customerId = created.rows[0].customer_id;
                        await client.query(
                            "INSERT INTO public.customer_audit_log(company_id,customer_id,action_type,table_name,record_id,field_name,new_value,source_module,changed_by) VALUES($1,$2,'CREATE','customer_master',$3,'customer_name',$4::jsonb,'OPS_ENQUIRY',$5)",
                            [cid,customerId,String(customerId),JSON.stringify(cname),req.erpUser.user_id]
                        );
                    }
                }
                const trucks = d.noOfTrucks === "" || d.noOfTrucks == null ? null : Number(d.noOfTrucks);
                const rate = d.expectedRate === "" || d.expectedRate == null ? null : Number(d.expectedRate);
                const height = d.cargoHeight === "" || d.cargoHeight == null ? null : Number(d.cargoHeight);
                const width = d.cargoWidth === "" || d.cargoWidth == null ? null : Number(d.cargoWidth);
                const length = d.cargoLength === "" || d.cargoLength == null ? null : Number(d.cargoLength);
                const weight = d.weightTon === "" || d.weightTon == null ? null : Number(d.weightTon);
                if (trucks !== null && (!Number.isInteger(trucks) || trucks < 1 || trucks > 10000)) { await client.query("ROLLBACK"); return deny(res,400,"INVALID TRUCK COUNT"); }
                for (const n of [rate,height,width,length,weight]) if (n !== null && (!Number.isFinite(n) || n < 0)) { await client.query("ROLLBACK"); return deny(res,400,"INVALID NUMERIC VALUE"); }
                const saved = await client.query(
                    `INSERT INTO public.enquiries(
                        company_id,branch_id,created_branch_id,customer_id,customer_name,contact_person,mobile,designation,email,
                        from_pincode,from_city,from_state,from_landmark,to_pincode,to_city,to_state,to_landmark,
                        material_nature,packaging_type,cargo_height,cargo_width,cargo_length,material_size,weight_ton,
                        truck_type,no_of_trucks,load_type,lead_source,expected_loading_date,expected_rate,enquiry_datetime
                    ) VALUES (
                        $1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
                        $21,$22,$23,$24,$25,$26,$27,$28,$29,NOW()
                    ) RETURNING enquiry_id,enquiry_datetime`,
                    [cid,activeSession.branchId,customerId,customerName,d.contactPerson||null,d.mobile||null,d.designation||null,d.email||null,
                     d.fromPin||null,d.fromCity||null,d.fromState||null,d.fromLandmark||null,d.toPin||null,d.toCity||null,d.toState||null,d.toLandmark||null,
                     d.materialNature||null,d.packagingType||null,height,width,length,d.materialSize||null,weight,d.truckType||null,trucks,d.loadType||null,d.leadSource||null,
                     d.expectedLoadingDate||null,rate]
                );
                await client.query("COMMIT");
                return sendJson(res,201,{success:true,message:"ENQUIRY SAVED",enquiryId:saved.rows[0].enquiry_id,enquiryDateTime:saved.rows[0].enquiry_datetime,customerId});
            } catch(e) { await client.query("ROLLBACK"); throw e; }
            finally { client.release(); }
        } catch(err) {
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

    // 7. PIN CODE API (DB-ONLY — online postal fetch restricted strictly to PIN-01 create/sync & Admin Bulk Seeder)
    if (req.method === "GET" && urlPath.startsWith("/api/pincode/")) {
        try {
            const pin = String(urlPath.split("/")[3] || "").trim();
            if (!/^\d{6}$/.test(pin)) return sendJson(res, 400, { success: false, message: "INVALID PIN CODE" });
            const activeSess = typeof session !== "undefined" && session ? session : await getSession(req);
            const activeUser = typeof user !== "undefined" && user ? user : activeSess?.user;
            const cid = activeSess && activeUser ? await resolveAuthorizedCompanyId(req, activeUser, activeSess) : null;
            if (!cid) return sendJson(res, 404, { success: false, code: "PIN_NOT_FOUND", message: `Add PIN ${pin} in PIN-01 first` });
            const data = await geoPincodeApi.resolvePincode(pool, cid, pin, { dbOnly: true });
            const legacyPayload = [{
                Status: "Success",
                Message: "Resolved from PostgreSQL PIN-01",
                PostOffice: [{
                    Name: data.area_name || data.city_name || pin,
                    District: data.district_name || data.city_name || "",
                    Block: data.city_name || data.district_name || "",
                    State: data.state_name || "",
                    Country: data.country_name || "India",
                    Pincode: data.pin_code
                }]
            }];
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            return res.end(JSON.stringify(legacyPayload));
        } catch (err) {
            const status = err?.statusCode === 404 ? 404 : 502;
            return sendJson(res, status, {
                success: false,
                code: err?.code || "PIN_NOT_FOUND",
                message: err?.message || `Add PIN in PIN-01 first`
            });
        }
    }

    if (urlPath.startsWith("/api/")) return deny(res,404,"API NOT FOUND");

// 8. STATIC FILES
const file = urlPath === "/" ? "index.html" : path.basename(urlPath);

const allowedFiles = [

    "index.html",
    "style.css",
    "preview-client.js",
    "script.js",
    "gateway.css",

    "admin.html",
    "admin.css",
    "admin.js",
    "workspace-security.js",

    "transaction.css",
    "transaction-engine.js",
    "transaction-admin.js",
    "erp-forms.js",
    "erp-forms.css",
    "lead-master.js",
    "lead-management-v2.js",
    "crm-lead-v3.js",
    "crm-lead-v3.css",
    "app-select.css",
    "app-select.js",
    "master-options.js",
    "enquiry-entry.js",
    "enquiry-entry.css",
    "transport-otc.js",
    "transport-otc.css",
    "lead-management-v2.css",
    "branch-context.js",
    "branch.css",
    "budget.html",
    "budget.css",
    "budget.js",
    "vhc-basic.js",
    "vhc-basic.css",
    "accountmodule.js",
    "accountmodule.css",
    "tax-master.js",
    "tax-master.css",
    "gst-module.js",
    "gst-module.css",
    "gst-tabs-ui.js",
    "tax-compliance-master.js",
    "bulk-select.js",
    "department-master.js",
    "department-master.css",
    "employee-master.js",
    "employee-master.css",
    "form-completion-nav.js",
    "form-completion-nav.css",
    "master-relationship-engine.js",
    "master-quick-create.js",
    "master-quick-create.css",
    "master-relationship-map.js",
    "master-relationship-map.css",
    "master-guide.js",
    "master-guide.css",
    "std-masters-schema.js",
    "std-masters.js",
    "std-masters.css",
    "bulk-select.css",
    "unified-erp-form.css",
    "erp-shortcuts.js",
    "erp-shortcuts.css",
    "vehicle-master-v2-schema.js",
    "vehicle-master-v2.js",
    "vehicle-master-v2.css",
    "missing-field-tracker.js",
    "missing-field-tracker.css",
    "refresh-feedback.js",
    "activity-audit-ui.css",
    "activity-audit-ui.js",
    "pin-autofill.js"

];
if (urlPath.startsWith("/api/")) {
    return deny(res, 404, "API ENDPOINT NOT FOUND");
}
if (!allowedFiles.includes(file)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    return res.end("Not found");
}

const fullStaticPath = path.join(__dirname, file);
const ext = path.extname(file).toLowerCase();
const staticCache = (ext === ".css" || ext === ".js") ? "public, max-age=300" : "no-store";
fs.readFile(fullStaticPath, (err, content) => {
    if (res.headersSent || res.destroyed) return;
    if (err) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        return res.end("Not found");
    }
    res.writeHead(200, {
        "Content-Type": mimeTypes[ext] || "application/octet-stream",
        "Cache-Control": staticCache
    });
    res.end(content);
});
    } catch (err) {
        const isDbDown = isDbUnavailableError(err);
        const statusCode = err?.statusCode || (isDbDown ? 503 : 500);
        const msg = err?.statusCode
            ? err.message
            : (isDbDown ? "DATABASE TEMPORARILY UNAVAILABLE. PLEASE RETRY." : "REQUEST FAILED");
        console.error("REQUEST FAILED:", statusCode, err?.code || "", err?.message || err);
        if (!res.headersSent && !res.destroyed) deny(res, statusCode, msg);
    }
});

process.on("unhandledRejection", (reason) => {
    console.error("UNHANDLED PROMISE REJECTION:", reason?.stack || reason?.message || reason);
});

process.on("uncaughtException", (err) => {
    console.error("UNCAUGHT EXCEPTION:", err?.stack || err?.message || err);
});

// Keep HTTP connections alive longer than reverse proxies (Render/ALB/Cloudflare ~60s)
// to prevent intermittent 502 Bad Gateway responses from reused closed sockets.
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

async function runStartupSchemas() {
    if (!hasDatabaseConfig) return;
    const tasks = [
        ["CRM/EMP", () => crmEmpApi.ensureSchema(pool)],
        ["ENQUIRY DB", () => enquiryDbApi.ensureSchema(pool)],
        ["LEAD", () => leadApi.ensureSchema(pool)],
        ["CRM LEAD V3", () => crmLeadV3Api.ensureSchema(pool)],
        ["CRM Follow-up", () => crmFollowupApi.ensureSchema(pool)],
        ["TOTP 2FA", () => totp2fa.ensureSchema(pool)],
        ["PARTY MASTER", () => partyApi.ensureSchema(pool)],
        ["GL MASTER", () => accountModuleApi.ensureSchema(pool)],
        ["TAX MASTER", () => taxMasterApi.ensureSchema(pool).then(() => taxMasterApi.seedFromDefaultFile(pool))],
        ["GST-001", () => gstModuleApi.ensureSchema(pool)],
        ["TAX-COMPLIANCE-MASTER", () => taxComplianceApi.ensureSchema(pool)],
        ["VHC-01", () => vhcBasicApi.ensureSchema(pool)],
        ["STD MASTERS", () => stdMastersApi.ensureSchema(pool)],
        ["PIN-01 GEO BACKFILL", () => geoPincodeApi.ensurePinBackfill(pool)],
        ["DEPARTMENT MASTER", () => departmentMasterApi.ensureSchema(pool)],
        ["EMPLOYEE MASTER", () => employeeMasterApi.ensureSchema(pool)],
        ["TRANSPORT OTC (QTN-01..SET-01)", () => transportOtcApi.ensureSchema(pool)],
        ["ACTIVITY AUDIT (AUD-01)", () => activityAudit.ensureSchema(pool, hasDatabaseConfig)]
    ];
    for (const [label, fn] of tasks) {
        try {
            await fn();
        } catch (err) {
            console.warn(`${label} schema check warning:`, err?.code || "", err?.message || err);
        }
    }
}

server.listen(PORT, "0.0.0.0", () => {
    console.log("LOGISTICS ERP RUNNING ON http://127.0.0.1:" + PORT);
    runStartupSchemas();
});