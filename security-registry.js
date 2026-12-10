"use strict";

async function registerResource(pool, config) {

    const client = await pool.connect();

    try {

        await client.query("BEGIN");

        await client.query(`

            INSERT INTO public.erp_modules
            (
                module_code,
                module_name,
                parent_module_code,
                display_order
            )

            VALUES ($1,$2,$3,$4)

            ON CONFLICT (module_code)

            DO UPDATE SET

                module_name = EXCLUDED.module_name,
                parent_module_code =
                    EXCLUDED.parent_module_code,
                display_order = EXCLUDED.display_order

        `, [

            config.moduleCode,
            config.moduleName,
            config.parentModuleCode || null,
            config.moduleOrder || 0

        ]);

        await client.query(`

            INSERT INTO public.erp_resources
            (
                resource_code,
                module_code,
                resource_name,
                resource_type,
                parent_resource_code,
                display_order
            )

            VALUES ($1,$2,$3,$4,$5,$6)

            ON CONFLICT (resource_code)

            DO UPDATE SET

                module_code = EXCLUDED.module_code,
                resource_name = EXCLUDED.resource_name,
                resource_type = EXCLUDED.resource_type,
                parent_resource_code =
                    EXCLUDED.parent_resource_code,
                display_order = EXCLUDED.display_order

        `, [

            config.resourceCode,
            config.moduleCode,
            config.resourceName,
            config.resourceType || "FORM",
            config.parentResourceCode || null,
            config.resourceOrder || 0

        ]);

        for (const action of config.actions || []) {

            await client.query(`

                INSERT INTO public.erp_actions
                (
                    action_code,
                    action_name
                )

                VALUES ($1,$2)

                ON CONFLICT (action_code)

                DO UPDATE SET
                    action_name = EXCLUDED.action_name

            `, [

                action.code,
                action.name

            ]);

            await client.query(`

                INSERT INTO public.erp_resource_actions
                (
                    resource_code,
                    action_code
                )

                VALUES ($1,$2)

                ON CONFLICT
                (resource_code, action_code)

                DO NOTHING

            `, [

                config.resourceCode,
                action.code

            ]);
        }

        for (const field of config.fields || []) {

            await client.query(`

                INSERT INTO public.erp_resource_fields
                (
                    resource_code,
                    field_key,
                    field_name,
                    field_group,
                    is_sensitive,
                    display_order
                )

                VALUES ($1,$2,$3,$4,$5,$6)

                ON CONFLICT
                (resource_code, field_key)

                DO UPDATE SET

                    field_name = EXCLUDED.field_name,

                    field_group = EXCLUDED.field_group,

                    is_sensitive = EXCLUDED.is_sensitive,

                    display_order = EXCLUDED.display_order

            `, [

                config.resourceCode,

                field.key,

                field.name,

                field.group || "GENERAL",

                field.sensitive === true,

                field.order || 0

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

module.exports = {
    registerResource
};
