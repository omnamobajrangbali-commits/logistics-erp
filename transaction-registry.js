"use strict";

async function registerTransaction(pool, config) {

    const code = String(
        config.transactionCode || ""
    ).trim().toUpperCase();

    if (!/^[A-Z][A-Z0-9_]{1,29}$/.test(code)) {

        throw new Error(
            "INVALID TRANSACTION CODE"
        );
    }

    if (
        !config.transactionName ||
        !config.resourceCode ||
        !config.actionCode ||
        !config.targetView
    ) {

        throw new Error(
            "INCOMPLETE TRANSACTION CONFIGURATION"
        );
    }

    const mode = String(
        config.executionMode || "DISPLAY"
    ).toUpperCase();

    const result = await pool.query(`

        INSERT INTO public.erp_transaction_codes

        (
            transaction_code,
            transaction_name,
            resource_code,
            action_code,
            target_view,
            execution_mode,
            description,
            display_order
        )

        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)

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

            updated_at = NOW()

        RETURNING transaction_id,
                  transaction_code

    `, [

        code,

        config.transactionName,

        config.resourceCode,

        config.actionCode,

        config.targetView,

        mode,

        config.description || null,

        config.displayOrder || 0

    ]);

    return result.rows[0];
}

module.exports = {
    registerTransaction
};
