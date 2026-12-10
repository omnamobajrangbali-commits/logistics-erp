"use strict";

const {
    checkPermission
} = require("./security-engine");

module.exports = async function transactionApi({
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

    const companyId = Number(session.companyId);
    const userId = user.user_id;

    // COMPANY SESSION SECURITY

    if (
        session.mode !== "select" ||
        !companyId ||
        !await hasCompanyAccess(user, companyId)
    ) {
        return deny(
            res, 403, "COMPANY ACCESS DENIED"
        );
    }

    // =========================================
    // LIST AUTHORIZED TRANSACTIONS
    // =========================================

    if (
        req.method === "GET" &&
        urlPath === "/api/transactions"
    ) {

        const result = await pool.query(`

            SELECT

                t.transaction_id,
                t.transaction_code,
                t.transaction_name,
                t.resource_code,
                t.action_code,
                t.target_view,
                t.execution_mode,
                t.description,

                r.module_code,
                m.module_name,

                EXISTS (

                    SELECT 1
                    FROM public.erp_transaction_favorites f

                    WHERE f.transaction_id =
                          t.transaction_id

                    AND f.company_id = $1
                    AND f.user_id = $2

                ) AS is_favorite

            FROM public.erp_transaction_codes t

            JOIN public.erp_resources r
                ON r.resource_code = t.resource_code

            JOIN public.erp_modules m
                ON m.module_code = r.module_code

            JOIN public.erp_resource_actions ra
                ON ra.resource_code = t.resource_code
                AND ra.action_code = t.action_code

            JOIN public.erp_actions a
                ON a.action_code = t.action_code

            WHERE t.is_active = TRUE
            AND r.is_active = TRUE
            AND m.is_active = TRUE
            AND ra.is_active = TRUE
            AND a.is_active = TRUE

            ORDER BY

                m.display_order,
                r.display_order,
                t.display_order,
                t.transaction_code

        `, [companyId, userId]);

        const transactions = [];

        for (const row of result.rows) {

            const allowed = await checkPermission(
                pool,
                userId,
                companyId,
                row.resource_code,
                row.action_code
            );

            if (allowed) {
                transactions.push(row);
            }
        }

        return sendJson(res, 200, {
            success: true,
            transactions
        });
    }

    // =========================================
    // EXECUTE TRANSACTION CODE
    // =========================================

    if (
        req.method === "POST" &&
        urlPath === "/api/transactions/execute"
    ) {

        const data = await readBody(req);

        const code = String(
            data.transactionCode || ""
        ).trim().toUpperCase();

        if (!/^[A-Z][A-Z0-9_]{1,29}$/.test(code)) {

            return deny(
                res, 400, "INVALID TRANSACTION CODE"
            );
        }

        const result = await pool.query(`

            SELECT *

            FROM public.erp_transaction_codes

            WHERE transaction_code = $1
            AND is_active = TRUE

        `, [code]);

        if (!result.rowCount) {

            return deny(
                res, 404, "TRANSACTION NOT FOUND"
            );
        }

        const transaction = result.rows[0];

        const allowed = await checkPermission(

            pool,

            userId,

            companyId,

            transaction.resource_code,

            transaction.action_code

        );

        await pool.query(`

            INSERT INTO
                public.erp_transaction_history

            (
                company_id,
                user_id,
                transaction_id,
                execution_status
            )

            VALUES ($1,$2,$3,$4)

        `, [

            companyId,

            userId,

            transaction.transaction_id,

            allowed ? "AUTHORIZED" : "DENIED"

        ]);

        if (!allowed) {

            return deny(
                res, 403, "TRANSACTION ACCESS DENIED"
            );
        }

        return sendJson(res, 200, {

            success: true,

            transaction: {

                transactionCode:
                    transaction.transaction_code,

                transactionName:
                    transaction.transaction_name,

                resourceCode:
                    transaction.resource_code,

                actionCode:
                    transaction.action_code,

                targetView:
                    transaction.target_view,

                executionMode:
                    transaction.execution_mode

            }

        });
    }

    // =========================================
    // ADD / REMOVE FAVORITES
    // =========================================

    if (
        req.method === "POST" &&
        urlPath === "/api/transactions/favorite"
    ) {

        const data = await readBody(req);

        const code = String(
            data.transactionCode || ""
        ).trim().toUpperCase();

        if (typeof data.isFavorite !== "boolean") {

            return deny(
                res, 400, "INVALID FAVORITE REQUEST"
            );
        }

        const result = await pool.query(`

            SELECT *

            FROM public.erp_transaction_codes

            WHERE transaction_code = $1
            AND is_active = TRUE

        `, [code]);

        if (!result.rowCount) {

            return deny(
                res, 404, "TRANSACTION NOT FOUND"
            );
        }

        const t = result.rows[0];

        if (!await checkPermission(
            pool,
            userId,
            companyId,
            t.resource_code,
            t.action_code
        )) {

            return deny(
                res, 403, "ACCESS DENIED"
            );
        }

        if (data.isFavorite) {

            await pool.query(`

                INSERT INTO
                    public.erp_transaction_favorites

                (
                    company_id,
                    user_id,
                    transaction_id
                )

                VALUES ($1,$2,$3)

                ON CONFLICT DO NOTHING

            `, [
                companyId,
                userId,
                t.transaction_id
            ]);

        } else {

            await pool.query(`

                DELETE FROM
                    public.erp_transaction_favorites

                WHERE company_id = $1
                AND user_id = $2
                AND transaction_id = $3

            `, [
                companyId,
                userId,
                t.transaction_id
            ]);
        }

        return sendJson(res, 200, {
            success: true
        });
    }

    // =========================================
    // RECENT TRANSACTIONS
    // =========================================

    if (
        req.method === "GET" &&
        urlPath === "/api/transactions/recent"
    ) {

        const result = await pool.query(`

            SELECT

                t.transaction_code,
                t.transaction_name,
                t.resource_code,
                t.action_code,

                MAX(h.executed_at) AS last_used

            FROM public.erp_transaction_history h

            JOIN public.erp_transaction_codes t
                ON t.transaction_id =
                   h.transaction_id

            WHERE h.company_id = $1
            AND h.user_id = $2
            AND h.execution_status = 'AUTHORIZED'
            AND t.is_active = TRUE

            GROUP BY

                t.transaction_code,
                t.transaction_name,
                t.resource_code,
                t.action_code

            ORDER BY last_used DESC

            LIMIT 30

        `, [companyId, userId]);

        const transactions = [];

        for (const t of result.rows) {

            if (await checkPermission(
                pool,
                userId,
                companyId,
                t.resource_code,
                t.action_code
            )) {

                transactions.push(t);
            }

            if (transactions.length >= 10) break;
        }

        return sendJson(res, 200, {
            success: true,
            transactions
        });
    }

    return deny(
        res, 404, "TRANSACTION API NOT FOUND"
    );
};
