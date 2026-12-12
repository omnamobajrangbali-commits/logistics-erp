
"use strict";

// Central administration. All authorization is checked on the server.
module.exports = async function adminApi({
    req,
    res,
    urlPath,
    user,
    session,
    pool,
    sessions,
    readBody,
    hashPassword,
    sendJson,
    deny
}) {
    if (session.mode !== "admin" || !user.is_super_admin) {
        return deny(res, 403, "ADMINISTRATION ACCESS DENIED");
    }

    if (req.method === "GET" && urlPath === "/api/admin/users") {
        const [users, companies, access] = await Promise.all([
            pool.query(`
                SELECT
                    user_id::text,
                    full_name,
                    username,
                    is_super_admin,
                    can_create_company,
                    is_active
                FROM public.user_master
                ORDER BY full_name, username
            `),
            pool.query(`
                SELECT company_id, company_legal_name
                FROM public.company_master
                ORDER BY company_legal_name
            `),
            pool.query(`
                SELECT user_id::text, company_id
                FROM public.user_company_access
                WHERE is_active = TRUE
                ORDER BY company_id
            `)
        ]);

        return sendJson(res, 200, {
            success: true,
            currentUserId: String(user.user_id),
            users: users.rows,
            companies: companies.rows,
            access: access.rows
        });
    }

    if (req.method !== "POST" || urlPath !== "/api/admin/users/save") {
        return deny(res, 404, "ADMIN API NOT FOUND");
    }

    let d;

    try {
        d = await readBody(req);
    } catch {
        return deny(res, 400, "INVALID REQUEST");
    }

    if (!d || typeof d !== "object" || Array.isArray(d)) {
        return deny(res, 400, "INVALID REQUEST");
    }

    const id = d.userId == null ? null : String(d.userId);

    const fullName =
        typeof d.fullName === "string"
            ? d.fullName.trim()
            : "";

    const username =
        typeof d.username === "string"
            ? d.username.trim().toLowerCase()
            : "";

    const password =
        typeof d.password === "string"
            ? d.password
            : "";

    if (
        id !== null &&
        (!/^[1-9]\d{0,18}$/.test(id) ||
            BigInt(id) > 9223372036854775807n)
    ) {
        return deny(res, 400, "INVALID USER ID");
    }

    if (
        !fullName ||
        fullName.length > 150 ||
        !/^[a-z0-9_.-]{1,80}$/.test(username)
    ) {
        return deny(res, 400, "ENTER A VALID NAME AND USER ID");
    }

    if (
        (id === null || password !== "") &&
        (password.length < 12 || password.length > 256)
    ) {
        return deny(res, 400, "PASSWORD MUST BE 12–256 CHARACTERS");
    }

    if (
        typeof d.isActive !== "boolean" ||
        typeof d.canCreateCompany !== "boolean" ||
        !Array.isArray(d.companyIds) ||
        d.companyIds.length > 5000 ||
        d.companyIds.some(cid =>
            !Number.isSafeInteger(cid) ||
            cid < 1 ||
            cid > 2147483647
        )
    ) {
        return deny(res, 400, "INVALID ACCESS SETTINGS");
    }

    const companyIds = [...new Set(d.companyIds)];

    const newHash = password
        ? await hashPassword(password)
        : null;

    const client = await pool.connect();

    let savedId;
    let wasSelf = false;

    try {
        await client.query("BEGIN");

        // Recheck authority inside the transaction.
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

            return deny(
                res,
                403,
                "ADMINISTRATION ACCESS DENIED"
            );
        }

        const validCompanies = await client.query(`
            SELECT company_id
            FROM public.company_master
            WHERE company_id = ANY($1::int[])
        `, [companyIds]);

        if (validCompanies.rowCount !== companyIds.length) {
            await client.query("ROLLBACK");

            return deny(
                res,
                400,
                "ONE OR MORE COMPANIES NO LONGER EXIST"
            );
        }

        if (id === null) {
            const r = await client.query(`
                INSERT INTO public.user_master
                    (
                        full_name,
                        username,
                        password_hash,
                        is_super_admin,
                        can_create_company,
                        is_active
                    )
                VALUES ($1, $2, $3, FALSE, $4, $5)
                RETURNING user_id::text
            `, [
                fullName,
                username,
                newHash,
                d.canCreateCompany,
                d.isActive
            ]);

            savedId = r.rows[0].user_id;

        } else {
            const r = await client.query(`
                SELECT
                    user_id::text,
                    username,
                    is_super_admin
                FROM public.user_master
                WHERE user_id = $1
                FOR UPDATE
            `, [id]);

            const target = r.rows[0];

            if (!target) {
                await client.query("ROLLBACK");

                return deny(res, 404, "USER NOT FOUND");
            }

            wasSelf = id === String(user.user_id);

            // Protect the super administrator account.
            if (
                target.is_super_admin &&
                (
                    !wasSelf ||
                    username !== target.username ||
                    !d.isActive ||
                    !d.canCreateCompany
                )
            ) {
                await client.query("ROLLBACK");

                return deny(
                    res,
                    403,
                    "PROTECTED SUPER ADMIN ACCOUNT"
                );
            }

            await client.query(`
                UPDATE public.user_master
                SET
                    full_name = $1,
                    username = $2,
                    password_hash = COALESCE($3, password_hash),
                    can_create_company = $4,
                    is_active = $5
                WHERE user_id = $6
            `, [
                fullName,
                username,
                newHash,
                d.canCreateCompany,
                d.isActive,
                id
            ]);

            savedId = id;
        }

        await client.query(`
            UPDATE public.user_company_access
            SET is_active = FALSE
            WHERE user_id = $1
            AND NOT (company_id = ANY($2::int[]))
        `, [savedId, companyIds]);

        await client.query(`
            INSERT INTO public.user_company_access
                (user_id, company_id, is_active)
            SELECT $1, cid, TRUE
            FROM unnest($2::int[]) AS t(cid)
            ON CONFLICT (user_id, company_id)
            DO UPDATE SET is_active = TRUE
        `, [savedId, companyIds]);

        await client.query("COMMIT");

    } catch (err) {
        try {
            await client.query("ROLLBACK");
        } catch {}

        if (err.code === "23505") {
            return deny(res, 409, "USER ID ALREADY EXISTS");
        }

        console.error(
            "ADMIN USER SAVE FAILED:",
            err.code || "ERROR"
        );

        return deny(res, 500, "UNABLE TO SAVE USER");

    } finally {
        client.release();
    }

    // Revoke existing sessions after account/permission changes.
    const reLogin = wasSelf && Boolean(newHash);

    for (const [token, s] of sessions) {
        if (
            String(s.userId) === savedId &&
            (!wasSelf || reLogin)
        ) {
            sessions.delete(token);
        }
    }

    return sendJson(res, 200, {
        success: true,
        userId: savedId,
        reLogin,
        message: "USER SAVED SUCCESSFULLY"
    });
};
