"use strict";

module.exports = async function transactionAdminApi({

    req,
    res,
    urlPath,
    user,
    session,
    pool,
    readBody,
    sendJson,
    deny

}) {

    if (
        session.mode !== "admin" ||
        !user.is_super_admin
    ) {

        return deny(
            res, 403, "ADMIN ACCESS DENIED"
        );
    }

    // REGISTERED TRANSACTIONS

    if (
        req.method === "GET" &&
        urlPath === "/api/admin/transactions"
    ) {

        const [transactions, resources] =
            await Promise.all([

                pool.query(`

                    SELECT *

                    FROM public.erp_transaction_codes

                    ORDER BY
                        display_order,
                        transaction_code

                `),

                pool.query(`

                    SELECT

                        m.module_code,
                        m.module_name,
                        r.resource_code,
                        r.resource_name,
                        a.action_code,
                        a.action_name

                    FROM public.erp_resource_actions ra

                    JOIN public.erp_resources r
                        ON r.resource_code =
                           ra.resource_code

                    JOIN public.erp_modules m
                        ON m.module_code =
                           r.module_code

                    JOIN public.erp_actions a
                        ON a.action_code =
                           ra.action_code

                    WHERE ra.is_active = TRUE
                    AND r.is_active = TRUE
                    AND m.is_active = TRUE
                    AND a.is_active = TRUE

                    ORDER BY

                        m.display_order,
                        r.display_order,
                        a.display_order

                `)

            ]);

        return sendJson(res, 200, {

            success: true,

            transactions: transactions.rows,

            resources: resources.rows

        });
    }

    // SAVE TRANSACTION

    if (

        req.method === "POST" &&

        urlPath === "/api/admin/transactions/save"

    ) {

        const d = await readBody(req);

        const code = String(
            d.transaction_code || ""
        ).trim().toUpperCase();

        const name = String(
            d.transaction_name || ""
        ).trim();

        const target = String(
            d.target_view || ""
        ).trim().toUpperCase();

        const mode = String(
            d.execution_mode || "DISPLAY"
        ).trim().toUpperCase();

        if (

            !/^[A-Z][A-Z0-9_]{1,29}$/.test(code) ||

            !name ||

            name.length > 200 ||

            !/^[A-Z][A-Z0-9_]{1,79}$/.test(target) ||

            !/^[A-Z][A-Z0-9_]{1,29}$/.test(mode) ||

            typeof d.is_active !== "boolean"

        ) {

            return deny(
                res, 400,
                "INVALID TRANSACTION CONFIGURATION"
            );
        }

        const order = Number(
            d.display_order || 0
        );

        if (

            !Number.isInteger(order) ||

            order < 0 ||

            order > 2147483647

        ) {

            return deny(
                res, 400, "INVALID DISPLAY ORDER"
            );
        }

        const db = await pool.connect();

        try {

            await db.query("BEGIN");

            const actor = await db.query(`

                SELECT user_id

                FROM public.user_master

                WHERE user_id = $1
                AND is_active = TRUE
                AND is_super_admin = TRUE

                FOR UPDATE

            `, [user.user_id]);

            if (!actor.rowCount) {

                await db.query("ROLLBACK");

                return deny(
                    res, 403, "ADMIN ACCESS DENIED"
                );
            }

            const valid = await db.query(`

                SELECT 1

                FROM public.erp_resource_actions ra

                JOIN public.erp_resources r
                    ON r.resource_code =
                       ra.resource_code

                JOIN public.erp_modules m
                    ON m.module_code =
                       r.module_code

                JOIN public.erp_actions a
                    ON a.action_code =
                       ra.action_code

                WHERE ra.resource_code = $1
                AND ra.action_code = $2

                AND ra.is_active = TRUE
                AND r.is_active = TRUE
                AND m.is_active = TRUE
                AND a.is_active = TRUE

            `, [

                d.resource_code,
                d.action_code

            ]);

            if (!valid.rowCount) {

                await db.query("ROLLBACK");

                return deny(
                    res, 400,
                    "INVALID RESOURCE OR ACTION"
                );
            }

            const old = await db.query(`

                SELECT *

                FROM public.erp_transaction_codes

                WHERE transaction_code = $1

                FOR UPDATE

            `, [code]);

            const result = await db.query(`

                INSERT INTO
                    public.erp_transaction_codes

                (

                    transaction_code,
                    transaction_name,
                    resource_code,
                    action_code,
                    target_view,
                    execution_mode,
                    description,
                    display_order,
                    is_active,
                    created_by

                )

                VALUES (
                    $1,$2,$3,$4,$5,
                    $6,$7,$8,$9,$10
                )

                ON CONFLICT (transaction_code)

                DO UPDATE SET

                    transaction_name =
                        EXCLUDED.transaction_name,

                    resource_code =
                        EXCLUDED.resource_code,

                    action_code =
                        EXCLUDED.action_code,

                    target_view =
                        EXCLUDED.target_view,

                    execution_mode =
                        EXCLUDED.execution_mode,

                    description =
                        EXCLUDED.description,

                    display_order =
                        EXCLUDED.display_order,

                    is_active =
                        EXCLUDED.is_active,

                    updated_at = NOW()

                RETURNING *

            `, [

                code,

                name,

                d.resource_code,

                d.action_code,

                target,

                mode,

                String(
                    d.description || ""
                ).slice(0,2000),

                order,

                d.is_active,

                user.user_id

            ]);

            await db.query(`

                INSERT INTO
                    public.erp_security_audit

                (

                    resource_code,
                    action_code,
                    event_type,
                    old_value,
                    new_value,
                    changed_by

                )

                VALUES (

                    $1,

                    $2,

                    'TRANSACTION_CODE_SAVED',

                    $3::jsonb,

                    $4::jsonb,

                    $5

                )

            `, [

                d.resource_code,

                d.action_code,

                JSON.stringify(
                    old.rows[0] || null
                ),

                JSON.stringify(
                    result.rows[0]
                ),

                user.user_id

            ]);

            await db.query("COMMIT");

            return sendJson(res, 200, {

                success: true,

                transaction:
                    result.rows[0],

                message:
                    "TRANSACTION SAVED SUCCESSFULLY"

            });

        } catch (error) {

            await db.query("ROLLBACK");

            console.error(
                "TRANSACTION SAVE ERROR:",
                error.message
            );

            return deny(
                res, 500,
                "TRANSACTION SAVE FAILED"
            );

        } finally {

            db.release();
        }
    }

    return deny(
        res, 404,
        "TRANSACTION ADMIN API NOT FOUND"
    );
};
