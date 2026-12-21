"use strict";

const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { generateSecret, generateURI, verify } = require("otplib");
const QRCode = require("qrcode");

const scrypt = promisify(crypto.scrypt);

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const MAX_2FA_ATTEMPTS = 5;
const BACKUP_CODE_COUNT = 8;

const pendingChallenges = new Map();
const failed2faAttempts = new Map();

let schemaEnsured = false;

function getEncryptionKey() {
 const raw=String(process.env.TOTP_ENCRYPTION_KEY||process.env.SESSION_SECRET||process.env.JWT_SECRET||process.env.DATABASE_URL||process.env.DB_PASSWORD||"").trim();
 if(!raw)throw new Error("TOTP_ENCRYPTION_KEY or a stable server session secret is required");
 return crypto.createHash("sha256").update(raw,"utf8").digest();
}

function encryptSecret(plainSecret) {
    const key = getEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(String(plainSecret), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decryptSecret(payload) {
    const parts = String(payload || "").split(":");
    if (parts.length !== 4 || parts[0] !== "v1") {
        throw new Error("INVALID ENCRYPTED TOTP SECRET FORMAT");
    }
    const iv = Buffer.from(parts[1], "hex");
    const tag = Buffer.from(parts[2], "hex");
    const ciphertext = Buffer.from(parts[3], "hex");
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

function hashToken(token) {
    return crypto.createHash("sha256").update(String(token), "utf8").digest("hex");
}

function normalizeTotpCode(raw) {
    return String(raw || "").replace(/\s+/g, "").trim();
}

function normalizeBackupCode(raw) {
    return String(raw || "").replace(/[\s-]+/g, "").trim().toUpperCase();
}

async function hashBackupCode(normalizedCode) {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = await scrypt(normalizedCode, salt, 32);
    return `${salt}:${derived.toString("hex")}`;
}

async function verifyBackupCodeHash(normalizedCode, savedHash) {
    const [salt, hex] = String(savedHash || "").split(":");
    if (!/^[a-f0-9]{32}$/.test(salt || "") || !/^[a-f0-9]{64}$/.test(hex || "")) {
        return false;
    }
    const derived = await scrypt(normalizedCode, salt, 32);
    return crypto.timingSafeEqual(derived, Buffer.from(hex, "hex"));
}

function generateBackupCodes(count = BACKUP_CODE_COUNT) {
    const codes = [];
    for (let i = 0; i < count; i++) {
        const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
        codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
    }
    return codes;
}

async function hashBackupCodeList(plainCodes) {
    const hashes = [];
    for (const c of plainCodes) {
        hashes.push(await hashBackupCode(normalizeBackupCode(c)));
    }
    return JSON.stringify(hashes);
}

async function ensureSchema(pool) {
    if (schemaEnsured) return;
    const required = {
        totp_secret: "text",
        totp_enabled: "boolean",
        totp_backup_codes: "text",
        totp_last_step: "bigint"
    };
    const inspect = async () => {
        const result = await pool.query(
            "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='user_master' AND column_name = ANY($1::text[])",
            [Object.keys(required)]
        );
        return new Map(result.rows.map(row => [row.column_name, row.data_type]));
    };
    let found = await inspect();
    let missing = Object.keys(required).filter(name => !found.has(name));
    if (missing.length) {
        try {
            await pool.query(`
                ALTER TABLE public.user_master
                    ADD COLUMN IF NOT EXISTS totp_secret TEXT,
                    ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
                    ADD COLUMN IF NOT EXISTS totp_backup_codes TEXT,
                    ADD COLUMN IF NOT EXISTS totp_last_step BIGINT
            `);
        } catch (err) {
            err.message = `TOTP DATABASE MIGRATION REQUIRED. Missing columns: ${missing.join(", ")}. ${err.message}`;
            throw err;
        }
        found = await inspect();
        missing = Object.keys(required).filter(name => !found.has(name));
    }
    const wrongTypes = Object.entries(required)
        .filter(([name, type]) => found.has(name) && found.get(name) !== type)
        .map(([name, type]) => `${name} expected ${type}, found ${found.get(name)}`);
    if (missing.length || wrongTypes.length) {
        const err = new Error(`TOTP DATABASE SCHEMA INVALID. Missing: ${missing.join(", ") || "none"}. Type mismatches: ${wrongTypes.join("; ") || "none"}.`);
        err.code = "TOTP_SCHEMA_INVALID";
        err.statusCode = 503;
        throw err;
    }
    schemaEnsured = true;
}

function createChallenge({ userId, username, mode }) {
    pruneExpired();
    if (pendingChallenges.size > 10000) {
        throw new Error("TOO MANY PENDING LOGIN CHALLENGES");
    }
    const token = crypto.randomBytes(32).toString("hex");
    const record = {
        userId: Number(userId),
        username: String(username || ""),
        mode: String(mode || "admin"),
        expires: Date.now() + CHALLENGE_TTL_MS
    };
    pendingChallenges.set(hashToken(token), record);
    return { challengeToken: token, expiresInMs: CHALLENGE_TTL_MS };
}

function getChallenge(token) {
    if (!/^[a-f0-9]{64}$/.test(String(token || ""))) return null;
    const key = hashToken(token);
    const record = pendingChallenges.get(key);
    if (!record) return null;
    if (record.expires <= Date.now()) {
        pendingChallenges.delete(key);
        return null;
    }
    return { key, ...record };
}

function consumeChallenge(token) {
    if (!/^[a-f0-9]{64}$/.test(String(token || ""))) return;
    pendingChallenges.delete(hashToken(token));
}

function checkLockout(userId) {
    const k = String(userId);
    const rec = failed2faAttempts.get(k);
    const now = Date.now();
    if (!rec) return { locked: false, remainingMs: 0, count: 0 };
    if (rec.lockedUntil && rec.lockedUntil > now) {
        return { locked: true, remainingMs: rec.lockedUntil - now, count: rec.count };
    }
    if (rec.windowUntil <= now || (rec.lockedUntil && rec.lockedUntil <= now)) {
        failed2faAttempts.delete(k);
        return { locked: false, remainingMs: 0, count: 0 };
    }
    return { locked: false, remainingMs: 0, count: rec.count };
}

function recordFailedAttempt(userId) {
    const k = String(userId);
    const now = Date.now();
    let rec = failed2faAttempts.get(k);
    if (!rec || rec.windowUntil <= now) {
        rec = { count: 0, windowUntil: now + LOCKOUT_WINDOW_MS, lockedUntil: 0 };
    }
    rec.count += 1;
    if (rec.count >= MAX_2FA_ATTEMPTS) {
        rec.lockedUntil = now + LOCKOUT_WINDOW_MS;
        rec.windowUntil = rec.lockedUntil;
    }
    failed2faAttempts.set(k, rec);
    return rec;
}

function clearFailedAttempts(userId) {
    failed2faAttempts.delete(String(userId));
}

function pruneExpired() {
    const now = Date.now();
    for (const [k, v] of pendingChallenges) {
        if (v.expires <= now) pendingChallenges.delete(k);
    }
    for (const [k, v] of failed2faAttempts) {
        if (v.windowUntil <= now && (!v.lockedUntil || v.lockedUntil <= now)) {
            failed2faAttempts.delete(k);
        }
    }
}

setInterval(pruneExpired, 60000).unref();

async function verifyTotpWithWindow(plainSecret,code){
 const normalized=normalizeTotpCode(code);if(!/^\d{6}$/.test(normalized))return{valid:false};
 try{
  const result=await verify({secret:plainSecret,token:normalized,epochTolerance:30});
  if(!result||result.valid!==true)return{valid:false};
  const matchedStep=Number(result.timeStep);
  if(!Number.isSafeInteger(matchedStep)||matchedStep<0)return{valid:false};
  return{valid:true,timeStep:matchedStep};
 }catch{return{valid:false};}
}

async function setupForAdmin({ pool, user }) {
    await ensureSchema(pool);
    const current=await pool.query("SELECT totp_enabled FROM public.user_master WHERE user_id=$1 AND is_active=TRUE AND is_super_admin=TRUE",[user.user_id]);
    if(!current.rowCount)throw Object.assign(new Error("ACTIVE SUPER ADMIN NOT FOUND"),{statusCode:404});
    if(current.rows[0].totp_enabled===true)throw Object.assign(new Error("TWO-FACTOR AUTHENTICATION IS ALREADY ENABLED"),{statusCode:409});
    const secret = generateSecret();
    const accountLabel = String(user.username || `admin-${user.user_id}`);
    const otpauthUrl = generateURI({
        issuer: "RAJA ERP",
        label: accountLabel,
        secret
    });
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl, {
        errorCorrectionLevel: "M",
        margin: 1,
        width: 220
    });
    const encrypted = encryptSecret(secret);
    const saved = await pool.query(
        `UPDATE public.user_master
            SET totp_secret = $1,
                totp_enabled = FALSE,
                totp_backup_codes = NULL,
                totp_last_step = NULL
          WHERE user_id = $2 AND is_active=TRUE AND is_super_admin=TRUE
            AND COALESCE(totp_enabled,FALSE)=FALSE
          RETURNING user_id`,
        [encrypted, user.user_id]
    );
    if (!saved.rowCount) throw Object.assign(new Error("2FA SETUP STATE CHANGED. RELOAD ADMIN SECURITY SETTINGS."), { statusCode: 409 });
    return {
        success: true,
        secret,
        otpauthUrl,
        qrCodeDataUrl,
        totpEnabled: false
    };
}

async function enableForAdmin({ pool, user, code, auditFn }) {
    await ensureSchema(pool);
    const r = await pool.query(
        "SELECT user_id, totp_secret, totp_enabled FROM public.user_master WHERE user_id=$1 AND is_active=TRUE",
        [user.user_id]
    );
    if (!r.rowCount || !r.rows[0].totp_secret) {
        return { ok: false, status: 400, message: "2FA SETUP NOT STARTED. RUN SETUP FIRST." };
    }
    if (r.rows[0].totp_enabled === true) return { ok:false,status:409,message:"TWO-FACTOR AUTHENTICATION IS ALREADY ENABLED." };
    let plainSecret;
    try {
        plainSecret = decryptSecret(r.rows[0].totp_secret);
    } catch {
        return { ok: false, status: 500, message: "UNABLE TO DECRYPT 2FA SECRET. RE-RUN SETUP." };
    }
    const lock=checkLockout(user.user_id);
    if(lock.locked)return{ok:false,status:429,message:"TOO MANY 2FA ATTEMPTS. LOCKED FOR 15 MINUTES."};
    const verified=await verifyTotpWithWindow(plainSecret,code);
    if(!verified.valid){const fail=recordFailedAttempt(user.user_id);return{ok:false,status:fail.lockedUntil>Date.now()?429:401,message:fail.lockedUntil>Date.now()?"TOO MANY 2FA ATTEMPTS. LOCKED FOR 15 MINUTES.":"INVALID 6-DIGIT AUTHENTICATOR CODE."};
    }
    const backupCodes = generateBackupCodes(BACKUP_CODE_COUNT);
    const backupHashesJson = await hashBackupCodeList(backupCodes);

    const updated = await pool.query(
        `UPDATE public.user_master
            SET totp_enabled = TRUE,
                totp_last_step = $1,
                totp_backup_codes = $2
          WHERE user_id = $3 AND is_active=TRUE AND is_super_admin=TRUE AND COALESCE(totp_enabled,FALSE)=FALSE
            AND (totp_last_step IS NULL OR totp_last_step < $1)
          RETURNING user_id`,
        [verified.timeStep, backupHashesJson, user.user_id]
    );
    if (!updated.rowCount) return { ok:false,status:409,message:"2FA SETUP EXPIRED OR CODE ALREADY USED. GENERATE A NEW QR CODE." };
    clearFailedAttempts(user.user_id);
    if (typeof auditFn === "function") {
        await auditFn(pool, null, user.user_id, "ADMIN_2FA_ENABLED", { totpEnabled: Boolean(r.rows[0].totp_enabled) }, { totpEnabled: true });
    }
    return {
        ok: true,
        body: {
            success: true,
            totpEnabled: true,
            backupCodes
        }
    };
}


async function startEnrollment({ pool, challengeToken }) {
    await ensureSchema(pool);
    const challenge = getChallenge(challengeToken);
    if (!challenge || challenge.mode !== "enroll") {
        return { ok: false, status: 401, message: "ENROLLMENT CHALLENGE EXPIRED. SIGN IN AGAIN." };
    }
    const r = await pool.query(
        "SELECT user_id, full_name, username, is_super_admin FROM public.user_master WHERE user_id=$1 AND is_active=TRUE",
        [challenge.userId]
    );
    const user = r.rows[0];
    if (!user || user.is_super_admin !== true) {
        consumeChallenge(challengeToken);
        return { ok: false, status: 403, message: "SUPER ADMIN ACCESS REQUIRED." };
    }
    const setup = await setupForAdmin({ pool, user });
    return { ok: true, body: { ...setup, challengeToken, expiresInMs: Math.max(0, challenge.expires - Date.now()) } };
}

async function completeEnrollment({ pool, challengeToken, code }) {
    await ensureSchema(pool);
    const challenge = getChallenge(challengeToken);
    if (!challenge || challenge.mode !== "enroll") {
        return { ok: false, status: 401, message: "ENROLLMENT CHALLENGE EXPIRED. SIGN IN AGAIN." };
    }
    const lock = checkLockout(challenge.userId);
    if (lock.locked) {
        const mins = Math.max(1, Math.ceil(lock.remainingMs / 60000));
        return { ok: false, status: 429, message: `TOO MANY 2FA ATTEMPTS. LOCKED FOR ${mins} MIN.` };
    }
    const r = await pool.query(
        "SELECT user_id, full_name, username, is_super_admin, can_create_company, totp_secret, totp_enabled FROM public.user_master WHERE user_id=$1 AND is_active=TRUE",
        [challenge.userId]
    );
    const user = r.rows[0];
    if (!user || user.is_super_admin !== true || user.totp_enabled === true || !user.totp_secret) {
        consumeChallenge(challengeToken);
        return { ok: false, status: 401, message: "2FA ENROLLMENT IS NOT AVAILABLE FOR THIS ACCOUNT." };
    }
    let secret;
    try { secret = decryptSecret(user.totp_secret); }
    catch { return { ok: false, status: 500, message: "2FA SECRET UNAVAILABLE. RESTART ENROLLMENT." }; }
    const verified = await verifyTotpWithWindow(secret, code);
    if (!verified.valid) {
        const fail = recordFailedAttempt(user.user_id);
        return { ok: false, status: fail.lockedUntil > Date.now() ? 429 : 401,
            message: fail.lockedUntil > Date.now() ? "TOO MANY 2FA ATTEMPTS. LOCKED FOR 15 MINUTES." : "INVALID 6-DIGIT AUTHENTICATOR CODE." };
    }
    const backupCodes = generateBackupCodes(BACKUP_CODE_COUNT);
    const backupHashesJson = await hashBackupCodeList(backupCodes);
    const updated = await pool.query(
        `UPDATE public.user_master SET totp_enabled=TRUE, totp_last_step=$1, totp_backup_codes=$2
          WHERE user_id=$3 AND is_active=TRUE AND is_super_admin=TRUE AND COALESCE(totp_enabled,FALSE)=FALSE
          RETURNING user_id`,
        [verified.timeStep, backupHashesJson, user.user_id]
    );
    if (!updated.rowCount) return { ok: false, status: 409, message: "2FA ENROLLMENT STATE CHANGED. SIGN IN AGAIN." };
    consumeChallenge(challengeToken);
    clearFailedAttempts(user.user_id);
    return { ok: true, body: {
        success: true, totpEnabled: true, backupCodes,
        user: { user_id:user.user_id, full_name:user.full_name, username:user.username,
            is_super_admin:user.is_super_admin, can_create_company:user.can_create_company }
    }};
}

async function verifySecondFactor({ pool, challengeToken, code, isBackupCode }) {
    await ensureSchema(pool);
    const challenge = getChallenge(challengeToken);
    if (!challenge) {
        return { ok: false, status: 401, message: "LOGIN SESSION EXPIRED. PLEASE SIGN IN AGAIN." };
    }
    const lock = checkLockout(challenge.userId);
    if (lock.locked) {
        const mins = Math.max(1, Math.ceil(lock.remainingMs / 60000));
        return { ok: false, status: 429, message: `TOO MANY 2FA ATTEMPTS. LOCKED FOR ${mins} MIN.` };
    }

    const r = await pool.query(
        `SELECT user_id, full_name, username, is_super_admin, can_create_company,
                totp_secret, totp_enabled, totp_backup_codes, totp_last_step
           FROM public.user_master
          WHERE user_id = $1 AND is_active = TRUE`,
        [challenge.userId]
    );
    const u = r.rows[0];
    if (!u || u.is_super_admin !== true || u.totp_enabled !== true || !u.totp_secret) {
        consumeChallenge(challengeToken);
        return { ok: false, status: 401, message: "TWO-FACTOR AUTHENTICATION IS NOT ACTIVE FOR THIS ACCOUNT." };
    }

    const rawCode = String(code || "").trim();
    const tryBackup = isBackupCode === true;

    if (tryBackup) {
        const normBackup = normalizeBackupCode(rawCode);
        if (!/^[A-F0-9]{8,12}$/.test(normBackup)) {
            const fail = recordFailedAttempt(u.user_id);
            const msg = fail.lockedUntil > Date.now()
                ? "TOO MANY 2FA ATTEMPTS. LOCKED FOR 15 MINUTES."
                : "INVALID BACKUP CODE.";
            return { ok: false, status: fail.lockedUntil > Date.now() ? 429 : 401, message: msg };
        }
        let savedList = [];
        try {
            savedList = JSON.parse(u.totp_backup_codes || "[]");
            if (!Array.isArray(savedList)) savedList = [];
        } catch {
            savedList = [];
        }
        let matchedIdx = -1;
        for (let i = 0; i < savedList.length; i++) {
            if (await verifyBackupCodeHash(normBackup, savedList[i])) {
                matchedIdx = i;
                break;
            }
        }
        if (matchedIdx < 0) {
            const fail = recordFailedAttempt(u.user_id);
            const msg = fail.lockedUntil > Date.now()
                ? "TOO MANY 2FA ATTEMPTS. LOCKED FOR 15 MINUTES."
                : "INVALID OR ALREADY USED BACKUP CODE.";
            return { ok: false, status: fail.lockedUntil > Date.now() ? 429 : 401, message: msg };
        }
        savedList.splice(matchedIdx, 1);
        await pool.query(
            "UPDATE public.user_master SET totp_backup_codes = $1 WHERE user_id = $2",
            [JSON.stringify(savedList), u.user_id]
        );
        consumeChallenge(challengeToken);
        clearFailedAttempts(u.user_id);
        return {
            ok: true,
            mode: challenge.mode,
            remainingBackupCodes: savedList.length,
            user: {
                user_id: u.user_id,
                full_name: u.full_name,
                username: u.username,
                is_super_admin: u.is_super_admin,
                can_create_company: u.can_create_company
            }
        };
    }

    let plainSecret;
    try {
        plainSecret = decryptSecret(u.totp_secret);
    } catch {
        return { ok: false, status: 500, message: "2FA SECRET UNAVAILABLE. CONTACT SYSTEM ADMIN." };
    }
    const verified = await verifyTotpWithWindow(plainSecret, rawCode);
    if (!verified.valid) {
        const fail = recordFailedAttempt(u.user_id);
        const msg = fail.lockedUntil > Date.now()
            ? "TOO MANY 2FA ATTEMPTS. LOCKED FOR 15 MINUTES."
            : "INVALID 6-DIGIT AUTHENTICATOR CODE.";
        return { ok: false, status: fail.lockedUntil > Date.now() ? 429 : 401, message: msg };
    }

    if (u.totp_last_step !== null && u.totp_last_step !== undefined && verified.timeStep <= Number(u.totp_last_step)) {
        const fail = recordFailedAttempt(u.user_id);
        const msg = fail.lockedUntil > Date.now()
            ? "TOO MANY 2FA ATTEMPTS. LOCKED FOR 15 MINUTES."
            : "CODE ALREADY USED. WAIT FOR THE NEXT 30-SECOND CODE.";
        return { ok: false, status: fail.lockedUntil > Date.now() ? 429 : 401, message: msg };
    }

    const updated = await pool.query(
        `UPDATE public.user_master
            SET totp_last_step = $1
          WHERE user_id = $2
            AND (totp_last_step IS NULL OR totp_last_step < $1)
          RETURNING user_id`,
        [verified.timeStep, u.user_id]
    );
    if (!updated.rowCount) {
        const fail = recordFailedAttempt(u.user_id);
        const msg = fail.lockedUntil > Date.now()
            ? "TOO MANY 2FA ATTEMPTS. LOCKED FOR 15 MINUTES."
            : "CODE ALREADY USED. WAIT FOR THE NEXT 30-SECOND CODE.";
        return { ok: false, status: fail.lockedUntil > Date.now() ? 429 : 401, message: msg };
    }

    consumeChallenge(challengeToken);
    clearFailedAttempts(u.user_id);
    return {
        ok: true,
        mode: challenge.mode,
        user: {
            user_id: u.user_id,
            full_name: u.full_name,
            username: u.username,
            is_super_admin: u.is_super_admin,
            can_create_company: u.can_create_company
        }
    };
}

module.exports = {
    ensureSchema,
    createChallenge,
    setupForAdmin,
    enableForAdmin,
    startEnrollment,
    completeEnrollment,
    verifySecondFactor,
    verifyTotpWithWindow,
    encryptSecret,
    decryptSecret
};
