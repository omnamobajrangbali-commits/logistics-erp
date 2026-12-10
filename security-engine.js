"use strict";

// ============================================
// CENTRAL ERP SECURITY ENGINE
// ============================================

async function checkPermission(
    db,
    userId,
    companyId,
    resourceCode,
    actionCode
) {

    const result = await db.query(`

        SELECT CASE

            WHEN u.user_id IS NULL
                THEN FALSE

            WHEN u.is_active IS NOT TRUE
                THEN FALSE

            WHEN NOT EXISTS (

                SELECT 1
                FROM public.user_company_access ca

                WHERE ca.user_id = u.user_id
                AND ca.company_id = $2
                AND ca.is_active = TRUE

            ) THEN FALSE

            WHEN NOT EXISTS (

                SELECT 1

                FROM public.erp_resource_actions ra

                JOIN public.erp_resources r
                    ON r.resource_code = ra.resource_code

                JOIN public.erp_modules m
                    ON m.module_code = r.module_code

                JOIN public.erp_actions a
                    ON a.action_code = ra.action_code

                WHERE ra.resource_code = $3
                AND ra.action_code = $4

                AND ra.is_active = TRUE
                AND r.is_active = TRUE
                AND m.is_active = TRUE
                AND a.is_active = TRUE

            ) THEN FALSE

            WHEN u.is_super_admin = TRUE
                THEN TRUE

            ELSE COALESCE(

                (
                    SELECT p.is_allowed

                    FROM public.erp_user_permissions p

                    WHERE p.company_id = $2
                    AND p.user_id = u.user_id
                    AND p.resource_code = $3
                    AND p.action_code = $4
                ),

                (
                    SELECT BOOL_AND(p.is_allowed)

                    FROM public.erp_user_roles ur

                    JOIN public.erp_roles r
                        ON r.company_id = ur.company_id
                        AND r.role_id = ur.role_id

                    JOIN public.erp_role_permissions p
                        ON p.company_id = ur.company_id
                        AND p.role_id = ur.role_id

                    WHERE ur.company_id = $2
                    AND ur.user_id = u.user_id

                    AND ur.is_active = TRUE
                    AND r.is_active = TRUE

                    AND p.resource_code = $3
                    AND p.action_code = $4
                ),

                FALSE

            )

        END AS allowed

        FROM public.user_master u

        WHERE u.user_id = $1

    `, [

        userId,
        companyId,
        resourceCode,
        actionCode

    ]);

    return result.rows[0]?.allowed === true;

}


// ============================================
// REQUIRE RESOURCE PERMISSION
// ============================================

async function requirePermission(
    db,
    user,
    companyId,
    resourceCode,
    actionCode
) {

    const allowed = await checkPermission(

        db,
        user.user_id,
        companyId,
        resourceCode,
        actionCode

    );

    if (!allowed) {

        const error = new Error(

            "ACCESS DENIED: " +
            resourceCode +
            " / " +
            actionCode

        );

        error.statusCode = 403;

        throw error;

    }

    return true;

}


// ============================================
// REGISTER NEW ERP RESOURCE
// ============================================

async function registerResource(db, config) {

    const {

        moduleCode,
        resourceCode,
        resourceName,
        resourceType = "FORM",
        displayOrder = 0,
        actions = ["VIEW"]

    } = config;

    const client = await db.connect();

    try {

        await client.query("BEGIN");

        const actionList = [...new Set(actions)];

        if (!actionList.length) {

            throw new Error("RESOURCE ACTIONS REQUIRED");

        }

        const validActions = await client.query(`

            SELECT action_code

            FROM public.erp_actions

            WHERE action_code = ANY($1::text[])
            AND is_active = TRUE

        `, [actionList]);

        if (validActions.rowCount !== actionList.length) {

            throw new Error("INVALID RESOURCE ACTION");

        }

        await client.query(`

            INSERT INTO public.erp_resources (

                resource_code,
                module_code,
                resource_name,
                resource_type,
                display_order

            )

            VALUES ($1,$2,$3,$4,$5)

            ON CONFLICT (resource_code)
            DO NOTHING

        `, [

            resourceCode,
            moduleCode,
            resourceName,
            resourceType,
            displayOrder

        ]);

        const registered = await client.query(`

            SELECT module_code, resource_type

            FROM public.erp_resources

            WHERE resource_code = $1

        `, [resourceCode]);

        if (

            registered.rows[0]?.module_code !== moduleCode ||

            registered.rows[0]?.resource_type !== resourceType

        ) {

            throw new Error("RESOURCE CODE CONFLICT");

        }

        for (const action of actionList) {

            await client.query(`

                INSERT INTO public.erp_resource_actions (

                    resource_code,
                    action_code

                )

                VALUES ($1,$2)

                ON CONFLICT DO NOTHING

            `, [

                resourceCode,
                action

            ]);

        }

        await client.query("COMMIT");

        return true;

    } catch (error) {

        await client.query("ROLLBACK");

        throw error;

    } finally {

        client.release();

    }

}


// ============================================
// FETCH EFFECTIVE USER PERMISSIONS
// ============================================

async function getUserPermissions(
    db,
    userId,
    companyId
) {

    const result = await db.query(`

        SELECT

            m.module_code,
            m.module_name,
            r.resource_code,
            r.resource_name,
            r.resource_type,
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

    `);

    const permissions = [];

    for (const row of result.rows) {

        const allowed = await checkPermission(

            db,
            userId,
            companyId,
            row.resource_code,
            row.action_code

        );

        if (allowed) {

            permissions.push(row);

        }

    }

    return permissions;

}


// ============================================
// EXPORT CENTRAL SECURITY FUNCTIONS
// ============================================

module.exports = {

    checkPermission,

    requirePermission,

    registerResource,

    getUserPermissions

};
