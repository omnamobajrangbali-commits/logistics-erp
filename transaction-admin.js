"use strict";

(() => {

    const $ = id => document.getElementById(id);

    let resources = [];

    let transactions = [];

    let busy = false;

    async function api(url, body) {

        const options = {
            cache: "no-store",
            credentials: "same-origin"
        };

        if (body !== undefined) {

            options.method = "POST";

            options.headers = {
                "Content-Type": "application/json"
            };

            options.body = JSON.stringify(body);
        }

        const response = await (window.erpPreviewDemo?.fetch || window.fetch)(
            url,
            options
        );

        const data = await response.json();

        if (!response.ok || !data.success) {

            throw new Error(
                data.message || "REQUEST FAILED"
            );
        }

        return data;
    }

    function option(value, text) {

        const op = document.createElement(
            "option"
        );

        op.value = value;
        op.textContent = text;

        return op;
    }

    function message(text, type = "") {

        $("tcaMessage").textContent = text;

        $("tcaMessage").className =
            type ? "tc-" + type : "";
    }

    function setBusy(value) {

        busy = value;

        $("tcaSave").disabled = value;

        $("tcaLoad").disabled = value;
    }

    function loadResourceOptions() {

        $("tcaResource").replaceChildren(

            option("", "SELECT FORM")

        );

        const unique = new Map();

        for (const r of resources) {

            unique.set(
                r.resource_code,
                r
            );
        }

        for (const r of unique.values()) {

            $("tcaResource").append(

                option(

                    r.resource_code,

                    r.module_name +
                    " / " +
                    r.resource_name

                )

            );
        }
    }

    function loadActionOptions() {

        const resource =
            $("tcaResource").value;

        $("tcaAction").replaceChildren(

            option("", "SELECT ACTION")

        );

        for (const r of resources) {

            if (
                r.resource_code !== resource
            ) continue;

            $("tcaAction").append(

                option(

                    r.action_code,

                    r.action_name

                )

            );
        }
    }

    function reset() {

        $("tcaForm").reset();

        $("tcaCode").readOnly = false;

        $("tcaMode").value = "DISPLAY";

        $("tcaActive").checked = false;

        $("tcaOrder").value = "0";

        loadActionOptions();

        message("NEW TRANSACTION");
    }

    function edit(row) {

        reset();

        $("tcaCode").value =
            row.transaction_code;

        $("tcaCode").readOnly = true;

        $("tcaName").value =
            row.transaction_name;

        $("tcaResource").value =
            row.resource_code;

        loadActionOptions();

        $("tcaAction").value =
            row.action_code;

        $("tcaTarget").value =
            row.target_view;

        $("tcaMode").value =
            row.execution_mode;

        $("tcaDescription").value =
            row.description || "";

        $("tcaOrder").value =
            row.display_order || 0;

        $("tcaActive").checked =
            row.is_active === true;

        message(
            "EDITING " +
            row.transaction_code
        );
    }

    function render() {

        const body = $("tcaRows");

        body.replaceChildren();

        const search = $("tcaSearch")
            .value.trim().toUpperCase();

        const filtered = transactions.filter(

            t => [

                t.transaction_code,

                t.transaction_name,

                t.resource_code,

                t.target_view

            ].join(" ")
                .toUpperCase()
                .includes(search)

        );

        for (const row of filtered) {

            const tr = document.createElement(
                "tr"
            );

            const values = [

                row.transaction_id,

                row.transaction_code,

                row.transaction_name,

                row.resource_code,

                row.action_code,

                row.execution_mode,

                row.target_view,

                row.is_active
                    ? "ACTIVE"
                    : "INACTIVE"

            ];

            for (const value of values) {

                const td =
                    document.createElement("td");

                td.textContent = value ?? "";

                tr.append(td);
            }

            const td =
                document.createElement("td");

            const btn =
                document.createElement("button");

            btn.type = "button";

            btn.textContent = "EDIT";

            btn.onclick = () => edit(row);

            td.append(btn);

            tr.append(td);

            body.append(tr);
        }
    }

    async function load() {

        if (busy) return;

        setBusy(true);

        message("LOADING TRANSACTIONS...");

        try {

            const data = await api(
                "/api/admin/transactions"
            );

            resources =
                data.resources || [];

            transactions =
                data.transactions || [];

            loadResourceOptions();

            reset();

            render();

            message(

                transactions.length +
                " TRANSACTIONS FOUND",

                "success"

            );

        } catch (error) {

            message(
                error.message,
                "error"
            );

        } finally {

            setBusy(false);
        }
    }

    async function save(event) {

        event.preventDefault();

        if (busy) return;

        const data = {

            transaction_code:
                $("tcaCode").value,

            transaction_name:
                $("tcaName").value,

            resource_code:
                $("tcaResource").value,

            action_code:
                $("tcaAction").value,

            target_view:
                $("tcaTarget").value,

            execution_mode:
                $("tcaMode").value,

            description:
                $("tcaDescription").value,

            display_order:
                Number($("tcaOrder").value || 0),

            is_active:
                $("tcaActive").checked

        };

        setBusy(true);

        let success = false;

        try {

            await api(
                "/api/admin/transactions/save",
                data
            );

            success = true;

        } catch (error) {

            message(
                error.message,
                "error"
            );

        } finally {

            setBusy(false);
        }

        if (success) {

            await load();

            message(
                "TRANSACTION SAVED",
                "success"
            );
        }
    }

    function init() {

        const adminPanel = $("adminPanel");

        if (!adminPanel) return;

        if ($("transactionAdmin")) return;

        const section =
            document.createElement("section");

        section.id = "transactionAdmin";

        section.className = "tc-admin";

        section.innerHTML = `

            <h3>TRANSACTION CODE MASTER</h3>

            <form id="tcaForm">

                <div class="tc-admin-grid">

                    <div>
                        <label for="tcaCode">TRANSACTION CODE</label>
                        <input id="tcaCode"
                               maxlength="30"
                               required>
                    </div>

                    <div>
                        <label for="tcaName">TRANSACTION NAME</label>
                        <input id="tcaName"
                               maxlength="200"
                               required>
                    </div>

                    <div>
                        <label for="tcaResource">MODULE / FORM</label>
                        <select id="tcaResource"
                                required></select>
                    </div>

                    <div>
                        <label for="tcaAction">REQUIRED ACTION</label>
                        <select id="tcaAction"
                                required></select>
                    </div>

                    <div>
                        <label for="tcaTarget">TARGET VIEW CODE</label>
                        <input id="tcaTarget"
                               maxlength="80"
                               required>
                    </div>

                    <div>
                        <label for="tcaMode">EXECUTION MODE</label>
                        <input id="tcaMode"
                               value="DISPLAY"
                               maxlength="30"
                               required>
                    </div>

                    <div>
                        <label for="tcaOrder">DISPLAY ORDER</label>
                        <input id="tcaOrder"
                               type="number"
                               min="0"
                               value="0">
                    </div>

                    <div>
                        <label for="tcaDescription">DESCRIPTION</label>
                        <input id="tcaDescription">
                    </div>

                </div>

                <p>
                    <label>
                        <input id="tcaActive"
                               type="checkbox">
                        ACTIVE TRANSACTION
                    </label>
                </p>

                <div class="tc-admin-toolbar">

                    <button
                        type="submit"
                        id="tcaSave"
                        class="green"
                    >
                        SAVE TRANSACTION
                    </button>

                    <button
                        type="button"
                        id="tcaNew"
                    >
                        NEW / RESET
                    </button>

                    <button
                        type="button"
                        id="tcaLoad"
                     class="erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>

                </div>

            </form>

            <p id="tcaMessage"
               role="status"></p>

            <input
                id="tcaSearch"
                aria-label="Search transaction code or name"
                placeholder="Search transaction code or name"
            >

            <div class="tc-table-wrap">

                <table class="tc-table">

                    <thead>
                        <tr>
                            <th>ID</th>
                            <th>T-CODE</th>
                            <th>TRANSACTION NAME</th>
                            <th>RESOURCE CODE</th>
                            <th>ACTION</th>
                            <th>MODE</th>
                            <th>TARGET VIEW</th>
                            <th>STATUS</th>
                            <th>EDIT</th>
                        </tr>
                    </thead>

                    <tbody id="tcaRows"></tbody>

                </table>

            </div>

        `;

        const footer =
            adminPanel.querySelector("footer");

        if (footer) {

            footer.before(section);

        } else {

            adminPanel.append(section);
        }

        $("tcaResource").onchange =
            loadActionOptions;

        $("tcaCode").oninput = event => {

            event.target.value =
                event.target.value.toUpperCase();
        };

        $("tcaTarget").oninput = event => {

            event.target.value =
                event.target.value.toUpperCase();
        };

        $("tcaForm").onsubmit = save;

        $("tcaNew").onclick = reset;

        $("tcaLoad").onclick = () => window.runWithButtonRefresh($("tcaLoad"), load);

        $("tcaSearch").oninput = render;

        new MutationObserver(() => {

            if (adminPanel.hidden) {

                resources = [];

                transactions = [];

                reset();

                render();

            } else {

                load();
            }

        }).observe(adminPanel, {

            attributes: true,

            attributeFilter: ["hidden"]

        });

        if (window.erpShortcuts) {
            window.erpShortcuts.register("ADM-01-TCA", adminPanel, {
                showStrip: true,
                meta: "ADM-01",
                items: [
                    { combo: "Ctrl+S", label: "Save", when: () => !busy, run: () => $("tcaForm")?.requestSubmit() },
                    { combo: "F2", label: "New / Reset", run: () => reset() }
                ]
            });
        }

        if (!adminPanel.hidden) {

            load();
        }
    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            init
        );

    } else {

        init();
    }

})();
