
"use strict";

// ============================================
// CUSTOMER MASTER API
// PHASE 01 - CUSTOMER PROFILE MANAGEMENT
// ============================================

const fields = [
    "customer_name",
    "trade_name",
    "customer_group",
    "business_constitution",
    "nature_of_business",
    "pan",
    "cin_llpin",
    "udyam_number"
];

const labels = {
    customer_name: "Customer Name",
    trade_name: "Trade Name",
    customer_group: "Customer Group",
    business_constitution: "Constitution of Business",
    nature_of_business: "Nature of Business",
    pan: "PAN Number",
    cin_llpin: "CIN / LLPIN",
    udyam_number: "UDYAM Number"
};

const clean = v =>
    typeof v === "string"
        ? v.trim() || null
        : null;

const present = v =>
    v !== null &&
    v !== undefined &&
    String(v).trim() !== "";


// ============================================
// 01. FETCH COMPLETE CUSTOMER PROFILE
// ============================================

async function profile(db, cid, id) {

    const result = await db.query(
        `SELECT *
         FROM public.customer_master
         WHERE company_id = $1
         AND customer_id = $2`,
        [cid, id]
    );

    if (!result.rowCount) {
        return null;
    }

    const customer = result.rows[0];

    const [
        contacts,
        addresses,
        gst,
        rules
    ] = await Promise.all([

        db.query(
            `SELECT *
             FROM public.customer_contacts
             WHERE company_id = $1
             AND customer_id = $2
             AND is_active = TRUE
             ORDER BY contact_id`,
            [cid, id]
        ),

        db.query(
            `SELECT *
             FROM public.customer_addresses
             WHERE company_id = $1
             AND customer_id = $2
             AND is_active = TRUE
             ORDER BY address_id`,
            [cid, id]
        ),

        db.query(
            `SELECT *
             FROM public.customer_gst_registrations
             WHERE company_id = $1
             AND customer_id = $2
             AND is_active = TRUE
             ORDER BY gst_registration_id`,
            [cid, id]
        ),

        db.query(
            `SELECT
                field_key,
                field_label,
                applicability_rule
             FROM public.customer_field_rules
             WHERE company_id = $1
             AND is_active = TRUE
             AND include_in_completeness = TRUE
             ORDER BY display_order, rule_id`,
            [cid]
        )

    ]);


// ============================================
// 02. PROFILE COMPLETENESS CALCULATION
// ============================================

    const configured = rules.rows.length > 0;

    const applicable = configured

        ? rules.rows.filter(r =>
            fields.includes(r.field_key) &&
            JSON.stringify(
                r.applicability_rule || {}
            ) === "{}"
        )

        : [
            "customer_name",
            "business_constitution",
            "nature_of_business"
        ].map(k => ({
            field_key: k,
            field_label: labels[k]
        }));


    const pending = applicable.filter(
        r => !present(customer[r.field_key])
    );


    return {

        customer,

        contacts: contacts.rows,

        addresses: addresses.rows,

        gstRegistrations: gst.rows,

        completeness: {

            scope: "BASIC_PROFILE_ONLY",

            total: applicable.length,

            completed:
                applicable.length - pending.length,

            percentage: applicable.length

                ? Math.round(
                    100 *
                    (
                        applicable.length -
                        pending.length
                    ) /
                    applicable.length
                )

                : null,

            pending: pending.map(r => ({

                key: r.field_key,

                label: r.field_label

            }))

        }

    };

}


// ============================================
// 03. CUSTOMER API ROUTER
// ============================================

module.exports = async function customerApi({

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

}) {


// ============================================
// 04. COMPANY-WISE ACCESS CONTROL
// ============================================

    const cid = session.companyId;

    if (
        session.mode !== "select" ||
        !Number.isSafeInteger(cid) ||
        !await hasCompanyAccess(user, cid)
    ) {

        return deny(
            res,
            403,
            "COMPANY ACCESS DENIED"
        );

    }


// ============================================
// 05. SEARCH CUSTOMER
// ============================================

    if (
        req.method === "GET" &&
        urlPath === "/api/customer-master"
    ) {

        const q = (
            new URL(
                req.url,
                "http://localhost"
            ).searchParams.get("q") || ""
        ).trim().slice(0, 150);


        const r = await pool.query(

            `SELECT
                customer_id,
                customer_code,
                customer_name,
                trade_name,
                customer_status,
                pan

             FROM public.customer_master

             WHERE company_id = $1

             AND (

                $2 = ''

                OR strpos(
                    LOWER(customer_name),
                    LOWER($2)
                ) > 0

                OR strpos(
                    LOWER(COALESCE(customer_code,'')),
                    LOWER($2)
                ) > 0

                OR strpos(
                    LOWER(COALESCE(pan,'')),
                    LOWER($2)
                ) > 0

                OR strpos(
                    LOWER(COALESCE(trade_name,'')),
                    LOWER($2)
                ) > 0

                OR EXISTS (

                    SELECT 1

                    FROM public.customer_gst_registrations g

                    WHERE g.company_id = $1

                    AND g.customer_id =
                        customer_master.customer_id

                    AND g.is_active = TRUE

                    AND LOWER(g.gstin) = LOWER($2)

                )

             )

             ORDER BY customer_name, customer_id

             LIMIT 100`,

            [cid, q]

        );


        return sendJson(res, 200, {

            success: true,

            customers: r.rows,

            limit: 100

        });

    }


// ============================================
// 06. FETCH INDIVIDUAL CUSTOMER
// ============================================

    const match = urlPath.match(
        /^\/api\/customer-master\/(\d+)$/
    );


    if (req.method === "GET" && match) {

        const id = Number(match[1]);

        if (
            !Number.isSafeInteger(id) ||
            id < 1 ||
            id > 2147483647
        ) {

            return deny(
                res,
                400,
                "INVALID CUSTOMER ID"
            );

        }

        const p = await profile(pool, cid, id);

        return p

            ? sendJson(res, 200, {
                success: true,
                ...p
            })

            : deny(
                res,
                404,
                "CUSTOMER NOT FOUND"
            );

    }


// ============================================
// 07. SAVE CUSTOMER
// CREATE + UPDATE
// ============================================

    if (
        req.method !== "POST" ||
        urlPath !== "/api/customer-master/save"
    ) {

        return deny(
            res,
            404,
            "CUSTOMER API NOT FOUND"
        );

    }


    let d;

    try {

        d = await readBody(req);

    } catch {

        return deny(
            res,
            400,
            "INVALID REQUEST"
        );

    }


    if (
        !d ||
        typeof d !== "object" ||
        Array.isArray(d)
    ) {

        return deny(
            res,
            400,
            "INVALID REQUEST"
        );

    }


    const id = d.customer_id == null

        ? null

        : Number(d.customer_id);


    if (
        id !== null &&
        (
            !Number.isSafeInteger(id) ||
            id < 1 ||
            id > 2147483647
        )
    ) {

        return deny(
            res,
            400,
            "INVALID CUSTOMER ID"
        );

    }


// ============================================
// 08. FIELD VALIDATION
// ============================================

    const patch = {};

    for (const k of fields) {

        if (
            Object.prototype.hasOwnProperty.call(d, k)
        ) {

            if (
                d[k] !== null &&
                typeof d[k] !== "string"
            ) {

                return deny(
                    res,
                    400,
                    "INVALID FIELD: " + k
                );

            }

            patch[k] = clean(d[k]);

            if (
                patch[k] &&
                patch[k].length > 250
            ) {

                return deny(
                    res,
                    400,
                    "FIELD TOO LONG: " + k
                );

            }

        }

    }


// ============================================
// 09. PAN VALIDATION
// ============================================

    if (patch.pan) {

        patch.pan = patch.pan.toUpperCase();

        if (
            !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(
                patch.pan
            )
        ) {

            return deny(
                res,
                400,
                "INVALID PAN FORMAT"
            );

        }

    }


// ============================================
// 10. DATABASE TRANSACTION
// ============================================

    const db = await pool.connect();

    try {

        await db.query("BEGIN");


        await db.query(
            `SELECT pg_advisory_xact_lock(
                $1::int,
                $2::int
            )`,
            [62104, cid]
        );


        const old = id === null

            ? null

            : (

                await db.query(

                    `SELECT *

                     FROM public.customer_master

                     WHERE company_id = $1

                     AND customer_id = $2

                     FOR UPDATE`,

                    [cid, id]

                )

            ).rows[0];


        if (id !== null && !old) {

            await db.query("ROLLBACK");

            return deny(
                res,
                404,
                "CUSTOMER NOT FOUND"
            );

        }


        const next = {

            ...old,

            ...patch

        };


        if (!present(next.customer_name)) {

            await db.query("ROLLBACK");

            return deny(
                res,
                400,
                "CUSTOMER NAME REQUIRED"
            );

        }


// ============================================
// 11. DUPLICATE CUSTOMER DETECTION
// ============================================

        const dup = await db.query(

            `SELECT customer_id

             FROM public.customer_master

             WHERE company_id = $1

             AND (
                $2::int IS NULL
                OR customer_id <> $2
             )

             AND (

                LOWER(TRIM(customer_name)) =
                LOWER(TRIM($3))

                OR (

                    $4::text IS NOT NULL

                    AND UPPER(TRIM(pan)) = $4

                )

             )

             LIMIT 1`,

            [
                cid,
                id,
                next.customer_name,
                next.pan || null
            ]

        );


        if (dup.rowCount) {

            await db.query("ROLLBACK");

            return deny(

                res,

                409,

                "POSSIBLE DUPLICATE CUSTOMER: ID " +
                dup.rows[0].customer_id

            );

        }


        const vals = fields.map(
            k => next[k] ?? null
        );

        let saved;


// ============================================
// 12. CREATE NEW CUSTOMER
// ============================================

        if (id === null) {

            saved = (

                await db.query(

                    `INSERT INTO public.customer_master (

                        company_id,

                        ${fields.join(",")},

                        creation_source,

                        created_by,

                        updated_by,

                        updated_at

                    )

                    VALUES (

                        $1,

                        ${fields.map(
                            (_, i) => "$" + (i + 2)
                        ).join(",")},

                        'CUSTOMER_MASTER',

                        $10,

                        $10,

                        NOW()

                    )

                    RETURNING *`,

                    [
                        cid,
                        ...vals,
                        user.user_id
                    ]

                )

            ).rows[0];

        }


// ============================================
// 13. UPDATE EXISTING CUSTOMER
// ============================================

        else {

            saved = (

                await db.query(

                    `UPDATE public.customer_master

                     SET

                     ${fields.map(
                         (k, i) =>
                             k + "=$" + (i + 3)
                     ).join(",")},

                     updated_by = $11,

                     updated_at = NOW()

                     WHERE company_id = $1

                     AND customer_id = $2

                     RETURNING *`,

                    [
                        cid,
                        id,
                        ...vals,
                        user.user_id
                    ]

                )

            ).rows[0];

        }


// ============================================
// 14. AUTOMATIC FIELD-WISE AUDIT HISTORY
// ============================================

        for (const k of fields) {

            const before = old?.[k] ?? null;

            const after = saved[k] ?? null;


            if (before === after) {

                continue;

            }


            await db.query(

                `INSERT INTO public.customer_audit_log (

                    company_id,

                    customer_id,

                    action_type,

                    table_name,

                    record_id,

                    field_name,

                    old_value,

                    new_value,

                    source_module,

                    changed_by

                )

                VALUES (

                    $1,

                    $2,

                    $3,

                    'customer_master',

                    $4,

                    $5,

                    $6::jsonb,

                    $7::jsonb,

                    'CUSTOMER_MASTER',

                    $8

                )`,

                [

                    cid,

                    saved.customer_id,

                    id === null
                        ? "CREATE"
                        : "UPDATE",

                    String(saved.customer_id),

                    k,

                    JSON.stringify(before),

                    JSON.stringify(after),

                    user.user_id

                ]

            );

        }


// ============================================
// 15. RETURN UPDATED PROFILE
// ============================================

        const p = await profile(
            db,
            cid,
            saved.customer_id
        );


        await db.query("COMMIT");


        return sendJson(

            res,

            id === null ? 201 : 200,

            {

                success: true,

                ...p

            }

        );

    }


// ============================================
// 16. ERROR HANDLING
// ============================================

    catch (e) {

        try {

            await db.query("ROLLBACK");

        } catch {}


        if (e.code === "23505") {

            return deny(
                res,
                409,
                "DUPLICATE CUSTOMER"
            );

        }


        console.error(

            "CUSTOMER SAVE FAILED",

            e.code || e.message

        );


        return deny(
            res,
            500,
            "CUSTOMER SAVE FAILED"
        );

    }


// ============================================
// 17. RELEASE DATABASE CONNECTION
// ============================================

    finally {

        db.release();

    }

};
