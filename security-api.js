"use strict";
const management = require("./security-management");

const {

    getUserPermissions

} = require("./security-engine");


// ============================================
// CENTRAL SECURITY ADMINISTRATION API
// ============================================

module.exports = async function securityApi({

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


// ============================================
// SUPER ADMIN AUTHORIZATION
// ============================================

    if (

        session.mode !== "admin" ||

        !user.is_super_admin

    ) {

        return deny(

            res,

            403,

            "SECURITY ADMINISTRATION ACCESS DENIED"

        );

    }


    if (urlPath === "/api/admin/security/manage") return management({req,res,urlPath,user,session,pool,readBody,sendJson,deny});

    const query = new URL(

        req.url,

        "http://localhost"

    ).searchParams;


    const validUserId = id =>

        /^[1-9]\d{0,18}$/.test(id) &&

        BigInt(id) <= 9223372036854775807n;


    const validCompanyId = id =>

        Number.isSafeInteger(id) &&

        id > 0 &&

        id <= 2147483647;


// ============================================
// FETCH DYNAMIC MODULES AND RESOURCES
// ============================================

if (

    req.method === "GET" &&

    urlPath === "/api/admin/security/resources"

) {

    const [modules, resources] = await Promise.all([

        pool.query(`

            SELECT
                module_code,
                module_name,
                parent_module_code,
                display_order

            FROM public.erp_modules

            WHERE is_active = TRUE

            ORDER BY display_order, module_name

        `),

        pool.query(`

            SELECT

                m.module_code,
                m.module_name,
                m.parent_module_code,

                r.resource_code,
                r.resource_name,
                r.resource_type,
                r.parent_resource_code,

                a.action_code,
                a.action_name

            FROM public.erp_resource_actions ra

            JOIN public.erp_resources r
                ON r.resource_code = ra.resource_code

            JOIN public.erp_modules m
                ON m.module_code = r.module_code

            JOIN public.erp_actions a
                ON a.action_code = ra.action_code

            WHERE ra.is_active = TRUE
            AND r.is_active = TRUE
            AND m.is_active = TRUE
            AND a.is_active = TRUE

            ORDER BY

                m.display_order,

                r.display_order,

                r.resource_code,

                a.display_order

        `)

    ]);

    return sendJson(res, 200, {

        success: true,

        modules: modules.rows,

        resources: resources.rows

    });

}
// ============================================
// 02. FETCH USER PERMISSIONS
// ============================================

    if (

        req.method === "GET" &&

        urlPath === "/api/admin/security/permissions"

    ) {

        const userId = String(

            query.get("userId") || ""

        );

        const companyId = Number(

            query.get("companyId")

        );

        if (

            !validUserId(userId) ||

            !validCompanyId(companyId)

        ) {

            return deny(res, 400, "INVALID USER OR COMPANY");

        }


        const access = await pool.query(`

            SELECT 1

            FROM public.user_company_access

            WHERE user_id = $1
            AND company_id = $2
            AND is_active = TRUE

        `, [userId, companyId]);


        if (!access.rowCount) {

            return deny(res, 403, "ASSIGN COMPANY ACCESS FIRST");

        }


        const result = await pool.query(`

            SELECT

                resource_code,
                action_code,
                is_allowed

            FROM public.erp_user_permissions

            WHERE user_id = $1
            AND company_id = $2

        `, [userId, companyId]);


        return sendJson(res, 200, {

            success: true,

            permissions: result.rows,

            effectivePermissions:

                await getUserPermissions(

                    pool,

                    userId,

                    companyId

                )

        });

    }


// ============================================
// 03. SAVE USER PERMISSIONS
// ============================================

    if (

        req.method === "POST" &&

        urlPath === "/api/admin/security/save"

    ) {

        let data;

        try {

            data = await readBody(req);

        } catch {

            return deny(res, 400, "INVALID REQUEST");

        }

        const userId = String(data?.userId || "");

        const companyId = Number(data?.companyId);

        const permissions = data?.permissions;


        if (

            !validUserId(userId) ||

            !validCompanyId(companyId) ||

            !Array.isArray(permissions) ||

            permissions.length > 1000

        ) {

            return deny(

                res,

                400,

                "INVALID PERMISSION DATA"

            );

        }


        for (const p of permissions) {

            if (

                !p ||

                typeof p.resource_code !== "string" ||

                typeof p.action_code !== "string" ||

                (

                    p.is_allowed !== null &&

                    typeof p.is_allowed !== "boolean"

                )

            ) {

                return deny(

                    res,

                    400,

                    "INVALID PERMISSION"

                );

            }

        }


        const client = await pool.connect();

        try {

            await client.query("BEGIN");


            // RECHECK ADMINISTRATOR AUTHORITY

            const actor = await client.query(`

                SELECT is_super_admin, is_active

                FROM public.user_master

                WHERE user_id = $1

                FOR UPDATE

            `, [user.user_id]);


            if (

                !actor.rows[0]?.is_super_admin ||

                !actor.rows[0]?.is_active

            ) {

                await client.query("ROLLBACK");

                return deny(res, 403, "ADMIN ACCESS DENIED");

            }


            // CHECK TARGET USER

            const target = await client.query(`

                SELECT user_id, is_super_admin, is_active

                FROM public.user_master

                WHERE user_id = $1

            `, [userId]);


            if (!target.rowCount || !target.rows[0].is_active) {

                await client.query("ROLLBACK");

                return deny(res, 404, "USER NOT FOUND");

            }


            if (target.rows[0].is_super_admin) {

                await client.query("ROLLBACK");

                return deny(

                    res,

                    403,

                    "SUPER ADMIN PERMISSIONS ARE PROTECTED"

                );

            }


            // CHECK COMPANY ACCESS

            const access = await client.query(`

                SELECT 1

                FROM public.user_company_access

                WHERE user_id = $1
                AND company_id = $2
                AND is_active = TRUE

                FOR UPDATE

            `, [userId, companyId]);


            if (!access.rowCount) {

                await client.query("ROLLBACK");

                return deny(

                    res,

                    403,

                    "ASSIGN COMPANY ACCESS FIRST"

                );

            }


            // SAVE EACH PERMISSION

            for (const p of permissions) {

                const validResource = await client.query(`

                    SELECT 1

                    FROM public.erp_resource_actions ra

                    JOIN public.erp_resources r
                        ON r.resource_code = ra.resource_code

                    JOIN public.erp_modules m
                        ON m.module_code = r.module_code

                    JOIN public.erp_actions a
                        ON a.action_code = ra.action_code

                    WHERE ra.resource_code = $1
                    AND ra.action_code = $2

                    AND ra.is_active = TRUE
                    AND r.is_active = TRUE
                    AND m.is_active = TRUE
                    AND a.is_active = TRUE

                `, [

                    p.resource_code,

                    p.action_code

                ]);


                if (!validResource.rowCount) {

                    await client.query("ROLLBACK");

                    return deny(

                        res,

                        400,

                        "INVALID RESOURCE OR ACTION"

                    );

                }


                const old = await client.query(`

                    SELECT is_allowed

                    FROM public.erp_user_permissions

                    WHERE company_id = $1
                    AND user_id = $2
                    AND resource_code = $3
                    AND action_code = $4

                `, [

                    companyId,
                    userId,
                    p.resource_code,
                    p.action_code

                ]);


                const before =

                    old.rows[0]?.is_allowed ?? null;


                if (before === p.is_allowed) {

                    continue;

                }


                // NULL = INHERIT ROLE PERMISSION

                if (p.is_allowed === null) {

                    await client.query(`

                        DELETE FROM public.erp_user_permissions

                        WHERE company_id = $1
                        AND user_id = $2
                        AND resource_code = $3
                        AND action_code = $4

                    `, [

                        companyId,
                        userId,
                        p.resource_code,
                        p.action_code

                    ]);

                } else {

                    await client.query(`

                        INSERT INTO public.erp_user_permissions (

                            company_id,
                            user_id,
                            resource_code,
                            action_code,
                            is_allowed,
                            updated_by,
                            updated_at

                        )

                        VALUES ($1,$2,$3,$4,$5,$6,NOW())

                        ON CONFLICT (

                            company_id,
                            user_id,
                            resource_code,
                            action_code

                        )

                        DO UPDATE SET

                            is_allowed = EXCLUDED.is_allowed,

                            updated_by = EXCLUDED.updated_by,

                            updated_at = NOW()

                    `, [

                        companyId,
                        userId,
                        p.resource_code,
                        p.action_code,
                        p.is_allowed,
                        user.user_id

                    ]);

                }


                // AUTOMATIC SECURITY AUDIT HISTORY

                await client.query(`

                    INSERT INTO public.erp_security_audit (

                        company_id,
                        target_user_id,
                        resource_code,
                        action_code,
                        event_type,
                        old_value,
                        new_value,
                        changed_by

                    )

                    VALUES (

                        $1,$2,$3,$4,
                        'PERMISSION_CHANGED',
                        $5::jsonb,
                        $6::jsonb,
                        $7

                    )

                `, [

                    companyId,
                    userId,
                    p.resource_code,
                    p.action_code,

                    JSON.stringify(before),

                    JSON.stringify(p.is_allowed),

                    user.user_id

                ]);

            }


            await client.query("COMMIT");


            return sendJson(res, 200, {

                success: true,

                message: "PERMISSIONS SAVED SUCCESSFULLY"

            });


        } catch (error) {

            try {

                await client.query("ROLLBACK");

            } catch {}


            console.error(

                "SECURITY SAVE ERROR:",

                error.code || error.message

            );


            return deny(

                res,

                500,

                "UNABLE TO SAVE PERMISSIONS"

            );


        } finally {

            client.release();

        }

    }


    return deny(res, 404, "SECURITY API NOT FOUND");

};
