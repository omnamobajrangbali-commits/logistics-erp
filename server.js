require("dotenv").config();
const http = require("http");
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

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
    ".html": "text/html",
    ".css": "text/css",
    ".js": "application/javascript"
};

function sendJson(res, status, data) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data));
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let body = "";
        req.on("data", chunk => body += chunk.toString());
        req.on("end", () => {
            try { resolve(JSON.parse(body)); } catch { reject(new Error("INVALID_JSON")); }
        });
    });
}
// =========================================
// SUPER ADMIN ACCOUNT INITIALIZATION
// =========================================

const crypto = require("node:crypto");

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");

    const hash = crypto.scryptSync(
        password,
        salt,
        64
    ).toString("hex");

    return salt + ":" + hash;
}

async function initializeSuperAdmin() {

    const username = (
        process.env.SUPER_ADMIN_USERNAME || ""
    ).trim().toLowerCase();

    const password =
        process.env.SUPER_ADMIN_PASSWORD || "";

    if (!username || !password) {
        console.log("SUPER ADMIN SETUP VARIABLES NOT PROVIDED");
        return;
    }

    try {

        const existing = await pool.query(
            `SELECT user_id, is_super_admin, is_active
             FROM public.user_master
             WHERE LOWER(TRIM(username)) = $1`,
            [username]
        );

        if (existing.rows.length > 0) {

            const user = existing.rows[0];

            if (user.is_super_admin && user.is_active) {
                console.log("SUPER ADMIN ALREADY EXISTS");
            } else {
                console.error("SUPER ADMIN USERNAME CONFLICT");
            }

            return;
        }

        if (!/^[a-z0-9_.-]+$/.test(username)) {
            throw new Error("INVALID ADMIN USERNAME");
        }

        if (password.length < 8) {
            throw new Error("ADMIN PASSWORD MUST HAVE AT LEAST 8 CHARACTERS");
        }

        const passwordHash = hashPassword(password);

        await pool.query(
            `INSERT INTO public.user_master (
                full_name,
                username,
                password_hash,
                is_super_admin,
                can_create_company,
                is_active
            )
            VALUES ($1, $2, $3, TRUE, TRUE, TRUE)
            ON CONFLICT DO NOTHING`,
            [
                username.replace(/[_.-]/g, " ").toUpperCase(),
                username,
                passwordHash
            ]
        );

        console.log("SUPER ADMIN INITIALIZATION COMPLETE");

    } catch (error) {

        console.error(
            "SUPER ADMIN SETUP FAILED:",
            error.message
        );

    }
}

initializeSuperAdmin();
// =========================================
// ERP PASSWORD VERIFICATION & SESSION
// =========================================

const erpSessions = new Map();

function verifyPassword(password, savedHash) {
    try {
        const [salt, originalHash] = savedHash.split(":");

        if (!salt || !originalHash) return false;

        const calculatedHash = crypto.scryptSync(
            password,
            salt,
            64
        );

        const storedHash = Buffer.from(originalHash, "hex");

        if (calculatedHash.length !== storedHash.length) {
            return false;
        }

        return crypto.timingSafeEqual(
            calculatedHash,
            storedHash
        );

    } catch {
        return false;
    }
}

function createErpSession(userId) {

    const token = crypto.randomBytes(32).toString("hex");

    erpSessions.set(token, {
        userId: userId,
        expiresAt: Date.now() + 8 * 60 * 60 * 1000
    });

    return token;
}

async function getErpSession(req) {

    const cookies = req.headers.cookie || "";

    const match = cookies.match(
        /(?:^|;\s*)erp_session=([a-f0-9]{64})(?:;|$)/
    );

    if (!match) return null;

    const token = match[1];
    const session = erpSessions.get(token);

    if (!session) return null;

    if (session.expiresAt <= Date.now()) {
        erpSessions.delete(token);
        return null;
    }

    const result = await pool.query(`
        SELECT user_id, full_name, username,
               is_super_admin, can_create_company
        FROM public.user_master
        WHERE user_id = $1
        AND is_active = TRUE
    `, [session.userId]);

    if (!result.rows.length) {
        erpSessions.delete(token);
        return null;
    }

    return {
        token,
        user: result.rows[0]
    };
}

async function hasCompanyAccess(user, companyId) {

    if (user.is_super_admin) return true;

    const result = await pool.query(`
        SELECT access_id
        FROM public.user_company_access
        WHERE user_id = $1
        AND company_id = $2
        AND is_active = TRUE
    `, [user.user_id, companyId]);

    return result.rows.length > 0;
}

// REMOVE EXPIRED SESSIONS

setInterval(() => {
    const now = Date.now();

    for (const [token, session] of erpSessions) {
        if (session.expiresAt <= now) {
            erpSessions.delete(token);
        }
    }
}, 60000).unref();
const server = http.createServer(async (req, res) => {
    const urlPath = req.url.split("?")[0];
        // ERP TEMPORARY LOGIN SECURITY
    const auth = req.headers.authorization || "";
    const username = process.env.ERP_USERNAME;
    const password = process.env.ERP_PASSWORD;

    if (!username || !password) {
        res.writeHead(503);
        return res.end("ERP Security Not Configured");
    }

    const expectedAuth = "Basic " +
        Buffer.from(username + ":" + password).toString("base64");

    if (auth !== expectedAuth) {
        res.writeHead(401, {
            "WWW-Authenticate": 'Basic realm="Logistics ERP"',
            "Content-Type": "text/plain"
        });
        return res.end("Login Required");
    }

    // 1. GET COMPANIES
    // GET BUSINESS TYPE MASTER
if (req.method === "GET" && urlPath === "/api/business-types") {
    try {
        const r = await pool.query(`
            SELECT id, business_type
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
    if (req.method === "GET" && urlPath === "/api/companies") {
        try {
            const r = await pool.query("SELECT * FROM company_master ORDER BY company_id DESC");
            return sendJson(res, 200, { success: true, companies: r.rows });
        } catch (err) {
            return sendJson(res, 500, { success: false, message: "Error loading companies" });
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
            const r = await pool.query(sql, vals);
            return sendJson(res, 201, { success: true, message: "Company saved!", company: r.rows[0] });
        } catch (err) {
            return sendJson(res, 500, { success: false, message: err.message });
        }
    }

    // 3. GET CUSTOMERS
    if (req.method === "GET" && urlPath.startsWith("/api/customers/")) {
        try {
            const cid = Number(urlPath.split("/")[3]);
            const r = await pool.query("SELECT * FROM customer_master WHERE company_id = $1 ORDER BY customer_name", [cid]);
            return sendJson(res, 200, { success: true, customers: r.rows });
        } catch (err) {
            return sendJson(res, 500, { success: false, message: err.message });
        }
    }

    // 4. GET ENQUIRIES
    if (req.method === "GET" && urlPath.startsWith("/api/enquiries/")) {
        try {
            const cid = Number(urlPath.split("/")[3]);
            const r = await pool.query("SELECT * FROM enquiries WHERE company_id = $1 ORDER BY enquiry_id DESC", [cid]);
            return sendJson(res, 200, { success: true, enquiries: r.rows });
        } catch (err) {
            return sendJson(res, 500, { success: false, message: err.message });
        }
    }

    // 5. SAVE ENQUIRY
    if (req.method === "POST" && urlPath === "/api/enquiry") {
        try {
            const d = await readBody(req);
            const cid = Number(d.companyId);
            const cname = String(d.customerName).trim();

            let cust = await pool.query(
                "SELECT customer_id FROM customer_master WHERE company_id = $1 AND LOWER(customer_name) = LOWER($2)",
                [cid, cname]
            );

            let customerId;
            if (cust.rows.length > 0) {
                customerId = cust.rows[0].customer_id;
            } else {
                const nc = await pool.query(
                    "INSERT INTO customer_master (company_id, customer_name, contact_person, mobile, designation, email, city, state, pincode) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING customer_id",
                    [cid, cname, d.contactPerson, d.mobile, d.designation || null, d.email || null, d.fromCity || null, d.fromState || null, d.fromPin]
                );
                customerId = nc.rows[0].customer_id;
            }

            const enq = await pool.query(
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

            return sendJson(res, 201, {
                success: true,
                message: "Enquiry Saved & Customer Synced!",
                enquiryId: enq.rows[0].enquiry_id
            });
        } catch (err) {
            return sendJson(res, 500, { success: false, message: err.message });
        }
    }

    // 6. CIN & GSTIN LOOKUP
    if (req.method === "GET" && urlPath.startsWith("/api/lookup/")) {
        const val = urlPath.split("/")[3].toUpperCase().trim();
        try {
            const ex = await pool.query("SELECT * FROM company_master WHERE cin_llpin = $1 OR gstin = $1 LIMIT 1", [val]);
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

    // 8. STATIC FILES
    const file = urlPath === "/" ? "index.html" : path.basename(urlPath);
    const allowedFiles = ["index.html", "style.css", "script.js"];

if (!allowedFiles.includes(file)) {
    res.writeHead(404);
    return res.end("Not found");
}
    fs.readFile(path.join(__dirname, file), (err, content) => {
        if (err) { res.writeHead(404); return res.end("Not found"); }
        res.writeHead(200, { "Content-Type": mimeTypes[path.extname(file)] || "text/plain" });
        res.end(content);
    });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("RAJA LOGISTICS ERP RUNNING ON http://127.0.0.1:" + PORT);
});
