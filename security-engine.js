"use strict";

// ============================================
// UNIVERSAL ERP SECURITY ENGINE
// ============================================

async function checkPermission(
    pool,
    userId,
    companyId,
    resourceCode,
    actionCode
) {

    const effectiveActionCode = actionCode === "CREATE" ? "ENTRY" : actionCode;

    const result = await pool.query(`

        WITH actor AS (

            SELECT user_id, is_super_admin

            FROM public.user_master

            WHERE user_id = $1
            AND is_active = TRUE

        ),

        company_access AS (

            SELECT 1

            FROM public.user_company_access

            WHERE user_id = $1
            AND company_id = $2
            AND is_active = TRUE

        ),

        valid_resource AS (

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

        ),

        individual AS (

            SELECT is_allowed

            FROM public.erp_user_permissions

            WHERE user_id = $1
            AND company_id = $2
            AND resource_code = $3
            AND action_code = $4

        ),

        role_result AS (

            SELECT BOOL_AND(rp.is_allowed) AS allowed

            FROM public.erp_user_roles ur

            JOIN public.erp_roles ro
                ON ro.role_id = ur.role_id
                AND ro.company_id = ur.company_id

            JOIN public.erp_role_permissions rp
                ON rp.role_id = ur.role_id
                AND rp.company_id = ur.company_id

            WHERE ur.user_id = $1
            AND ur.company_id = $2
            AND ur.is_active = TRUE
            AND ro.is_active = TRUE

            AND rp.resource_code = $3
            AND rp.action_code = $4

        )

        SELECT CASE

            WHEN NOT EXISTS (
                SELECT 1 FROM actor
            ) THEN FALSE

            WHEN NOT EXISTS (
                SELECT 1 FROM valid_resource
            ) THEN FALSE

            WHEN EXISTS (
                SELECT 1 FROM actor
                WHERE is_super_admin = TRUE
            ) THEN TRUE

            WHEN NOT EXISTS (
                SELECT 1 FROM company_access
            ) THEN FALSE

            ELSE COALESCE(

                (SELECT is_allowed FROM individual),

                (SELECT allowed FROM role_result),

                FALSE

            )

        END AS allowed

    `, [

        userId,
        companyId,
        resourceCode,
        effectiveActionCode

    ]);

    return result.rows[0]?.allowed === true;
}


// ============================================
// REQUIRED BACKEND PERMISSION
// ============================================

async function requirePermission(
    pool,
    userId,
    companyId,
    resourceCode,
    actionCode
) {

    const allowed = await checkPermission(

        pool,
        userId,
        companyId,
        resourceCode,
        actionCode

    );

    if (!allowed) {

        const error = new Error(
            "ACCESS DENIED"
        );

        error.statusCode = 403;

        throw error;
    }

    return true;
}


// ============================================
// FIELD PERMISSION ENGINE
// ============================================

async function getFieldPermissions(
    pool,
    userId,
    companyId,
    resourceCode
) {

    const result = await pool.query(`

        WITH actor AS (

            SELECT u.is_super_admin

            FROM public.user_master u

            WHERE u.user_id = $1
              AND u.is_active = TRUE
              AND (
                    u.is_super_admin = TRUE
                    OR EXISTS (
                        SELECT 1
                        FROM public.user_company_access ca
                        WHERE ca.user_id = u.user_id
                          AND ca.company_id = $2
                          AND ca.is_active = TRUE
                    )
              )

        ),

        role_fields AS (

            SELECT

                fp.field_key,

                BOOL_AND(fp.can_view) AS can_view,

                BOOL_AND(fp.can_edit) AS can_edit

            FROM public.erp_user_roles ur

            JOIN public.erp_roles ro
                ON ro.role_id = ur.role_id
                AND ro.company_id = ur.company_id

            JOIN public.erp_role_field_permissions fp
                ON fp.role_id = ur.role_id
                AND fp.company_id = ur.company_id

            WHERE ur.user_id = $1
            AND ur.company_id = $2

            AND ur.is_active = TRUE
            AND ro.is_active = TRUE

            AND fp.resource_code = $3

            GROUP BY fp.field_key

        ),

        resolved AS (

            SELECT

                f.field_key,
                f.field_name,
                f.field_group,

                CASE

                    WHEN NOT EXISTS (
                        SELECT 1 FROM actor
                    ) THEN FALSE

                    WHEN EXISTS (
                        SELECT 1 FROM actor
                        WHERE is_super_admin = TRUE
                    ) THEN TRUE

                    ELSE COALESCE(

                        up.can_view,

                        rf.can_view,

                        NOT f.is_sensitive

                    )

                END AS can_view,

                CASE

                    WHEN NOT EXISTS (
                        SELECT 1 FROM actor
                    ) THEN FALSE

                    WHEN EXISTS (
                        SELECT 1 FROM actor
                        WHERE is_super_admin = TRUE
                    ) THEN TRUE

                    ELSE COALESCE(

                        up.can_edit,

                        rf.can_edit,

                        NOT f.is_sensitive

                    )

                END AS can_edit

            FROM public.erp_resource_fields f

            LEFT JOIN public.erp_field_permissions up
                ON up.resource_code = f.resource_code
                AND up.field_key = f.field_key
                AND up.user_id = $1
                AND up.company_id = $2

            LEFT JOIN role_fields rf
                ON rf.field_key = f.field_key

            WHERE f.resource_code = $3
            AND f.is_active = TRUE

        )

        SELECT

            field_key,
            field_name,
            field_group,
            can_view,

            (can_view AND can_edit) AS can_edit

        FROM resolved

    `, [

        userId,
        companyId,
        resourceCode

    ]);

    return Object.fromEntries(

        result.rows.map(row => [

            row.field_key,

            {
                can_view: row.can_view,
                can_edit: row.can_edit
            }

        ])

    );
}


// ============================================
// FILTER UNAUTHORIZED RESPONSE FIELDS
// ============================================

function filterReadableFields(
    record,
    permissions,
    systemFields = []
) {

    if (!record) return record;

    const allowed = new Set(systemFields);

    return Object.fromEntries(

        Object.entries(record).filter(

            ([field]) =>

                allowed.has(field) ||

                permissions[field]?.can_view === true

        )

    );
}


// ============================================
// VALIDATE INCOMING FIELDS
// ============================================

function validateWritableFields(
    input,
    permissions,
    systemFields = []
) {

    const allowed = new Set(systemFields);

    for (const field of Object.keys(input)) {

        if (allowed.has(field)) continue;

        if (permissions[field]?.can_edit !== true) {

            const error = new Error(

                "FIELD ACCESS DENIED: " + field

            );

            error.statusCode = 403;

            throw error;
        }
    }

    return true;
}


async function getAllFieldPermissions(
    pool,
    userId,
    companyId,
    resourceCodes = []
) {
    const codes = Array.from(new Set(
        (Array.isArray(resourceCodes) ? resourceCodes : [])
            .map(c => String(c || "").trim())
            .filter(Boolean)
    ));
    if (!codes.length) return {};

    const result = await pool.query(`
        WITH actor AS (
            SELECT u.is_super_admin
            FROM public.user_master u
            WHERE u.user_id = $1
              AND u.is_active = TRUE
              AND (
                    u.is_super_admin = TRUE
                    OR EXISTS (
                        SELECT 1
                        FROM public.user_company_access ca
                        WHERE ca.user_id = u.user_id
                          AND ca.company_id = $2
                          AND ca.is_active = TRUE
                    )
              )
        ),
        role_fields AS (
            SELECT
                fp.resource_code,
                fp.field_key,
                BOOL_AND(fp.can_view) AS can_view,
                BOOL_AND(fp.can_edit) AS can_edit
            FROM public.erp_user_roles ur
            JOIN public.erp_roles ro
                ON ro.role_id = ur.role_id
                AND ro.company_id = ur.company_id
            JOIN public.erp_role_field_permissions fp
                ON fp.role_id = ur.role_id
                AND fp.company_id = ur.company_id
            WHERE ur.user_id = $1
              AND ur.company_id = $2
              AND ur.is_active = TRUE
              AND ro.is_active = TRUE
              AND fp.resource_code = ANY($3::text[])
            GROUP BY fp.resource_code, fp.field_key
        ),
        resolved AS (
            SELECT
                f.resource_code,
                f.field_key,
                CASE
                    WHEN NOT EXISTS (SELECT 1 FROM actor) THEN FALSE
                    WHEN EXISTS (SELECT 1 FROM actor WHERE is_super_admin = TRUE) THEN TRUE
                    ELSE COALESCE(up.can_view, rf.can_view, NOT f.is_sensitive)
                END AS can_view,
                CASE
                    WHEN NOT EXISTS (SELECT 1 FROM actor) THEN FALSE
                    WHEN EXISTS (SELECT 1 FROM actor WHERE is_super_admin = TRUE) THEN TRUE
                    ELSE COALESCE(up.can_edit, rf.can_edit, NOT f.is_sensitive)
                END AS can_edit
            FROM public.erp_resource_fields f
            LEFT JOIN public.erp_field_permissions up
                ON up.resource_code = f.resource_code
                AND up.field_key = f.field_key
                AND up.user_id = $1
                AND up.company_id = $2
            LEFT JOIN role_fields rf
                ON rf.resource_code = f.resource_code
                AND rf.field_key = f.field_key
            WHERE f.resource_code = ANY($3::text[])
              AND f.is_active = TRUE
        )
        SELECT
            resource_code,
            field_key,
            can_view,
            (can_view AND can_edit) AS can_edit
        FROM resolved
    `, [userId, companyId, codes]);

    const grouped = {};
    for (const code of codes) grouped[code] = {};
    for (const row of result.rows) {
        if (!grouped[row.resource_code]) grouped[row.resource_code] = {};
        grouped[row.resource_code][row.field_key] = {
            can_view: row.can_view,
            can_edit: row.can_edit
        };
    }
    return grouped;
}


// ============================================
// ALL EFFECTIVE FORM PERMISSIONS (SINGLE QUERY)
// ============================================

async function getUserPermissions(
    pool,
    userId,
    companyId
) {
    const result = await pool.query(`
        WITH actor AS (
            SELECT user_id, is_super_admin
            FROM public.user_master
            WHERE user_id = $1
              AND is_active = TRUE
        ),
        company_access AS (
            SELECT 1
            FROM public.user_company_access
            WHERE user_id = $1
              AND company_id = $2
              AND is_active = TRUE
        ),
        role_perms AS (
            SELECT
                rp.resource_code,
                rp.action_code,
                BOOL_AND(rp.is_allowed) AS allowed
            FROM public.erp_user_roles ur
            JOIN public.erp_roles ro
                ON ro.role_id = ur.role_id
                AND ro.company_id = ur.company_id
            JOIN public.erp_role_permissions rp
                ON rp.role_id = ur.role_id
                AND rp.company_id = ur.company_id
            WHERE ur.user_id = $1
              AND ur.company_id = $2
              AND ur.is_active = TRUE
              AND ro.is_active = TRUE
            GROUP BY rp.resource_code, rp.action_code
        ),
        evaluated AS (
            SELECT
                m.module_code,
                m.module_name,
                m.display_order AS m_order,
                r.resource_code,
                r.resource_name,
                r.display_order AS r_order,
                a.action_code,
                a.action_name,
                a.display_order AS a_order,
                CASE
                    WHEN NOT EXISTS (SELECT 1 FROM actor) THEN FALSE
                    WHEN EXISTS (SELECT 1 FROM actor WHERE is_super_admin = TRUE) THEN TRUE
                    WHEN NOT EXISTS (SELECT 1 FROM company_access) THEN FALSE
                    ELSE COALESCE(up.is_allowed, rp.allowed, FALSE)
                END AS is_allowed
            FROM public.erp_resource_actions ra
            JOIN public.erp_resources r
                ON r.resource_code = ra.resource_code
            JOIN public.erp_modules m
                ON m.module_code = r.module_code
            JOIN public.erp_actions a
                ON a.action_code = ra.action_code
            LEFT JOIN public.erp_user_permissions up
                ON up.user_id = $1
                AND up.company_id = $2
                AND up.resource_code = ra.resource_code
                AND up.action_code = ra.action_code
            LEFT JOIN role_perms rp
                ON rp.resource_code = ra.resource_code
                AND rp.action_code = ra.action_code
            WHERE ra.is_active = TRUE
              AND r.is_active = TRUE
              AND m.is_active = TRUE
              AND a.is_active = TRUE
        )
        SELECT
            module_code,
            module_name,
            resource_code,
            resource_name,
            action_code,
            action_name,
            is_allowed
        FROM evaluated
        WHERE is_allowed = TRUE
        ORDER BY m_order, r_order, a_order
    `, [userId, companyId]);

    return result.rows;
}


module.exports = {

    checkPermission,

    requirePermission,

    getFieldPermissions,

    getAllFieldPermissions,

    filterReadableFields,

    validateWritableFields,

    getUserPermissions

};
