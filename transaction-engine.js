"use strict";

(() => {

    const $ = id => document.getElementById(id);

    const handlers = new Map();

    const state = {
        companyId: null,
        transactions: [],
        recent: [],
        busy: false,
        generation: 0,
        activeTransaction: null
    };

    async function api(url, body) {

        const options = {
            credentials: "same-origin",
            cache: "no-store"
        };

        if (body !== undefined) {
            options.method = "POST";
            options.headers = {
                "Content-Type": "application/json"
            };
            options.body = JSON.stringify(body);
        }

        const response = await (window.erpPreviewDemo?.fetch || window.fetch)(url, options);
        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || "REQUEST FAILED"
            );
        }

        return result;
    }

    function el(tag, className, text) {

        const node = document.createElement(tag);

        if (className) node.className = className;

        if (text !== undefined) {
            node.textContent = text;
        }

        return node;
    }

    function status(text, type = "") {

        $("tcStatus").textContent = text;

        $("tcStatus").className =
            type ? "tc-" + type : "";
    }

    function closeMenu() {
        $("tcMenu").hidden = true;
    }

    // =========================================
    // REGISTER FORM OPENING HANDLERS
    // =========================================

    function registerView(viewCode, handler) {

        if (
            typeof viewCode !== "string" ||
            typeof handler !== "function"
        ) {
            throw new Error("INVALID VIEW HANDLER");
        }

        handlers.set(viewCode, handler);
    }

    // =========================================
    // LOAD AUTHORIZED TRANSACTION CODES
    // =========================================

    async function refresh() {

        const companyId =
            document.documentElement.dataset
                .activeCompanyId || null;

        const generation = ++state.generation;

        state.companyId = companyId;
        state.transactions = [];
        state.recent = [];
        state.activeTransaction = null;
        state.busy = false;

        closeMenu();

        $("erpTransactionBar").hidden = !companyId;
        $("tcInput").disabled = !companyId;
        $("tcGo").disabled = !companyId;

        if (!companyId) return;

        status("LOADING TRANSACTIONS...");

        try {

            const result = await api(
                "/api/transactions"
            );

            if (
                generation !== state.generation
            ) return;

            state.transactions =
                result.transactions || [];

            status(
                state.transactions.length +
                " AUTHORIZED TRANSACTIONS"
            );

        } catch (error) {

            if (
                generation !== state.generation
            ) return;

            status(error.message, "error");
        }
    }

    // =========================================
    // OPEN TRANSACTION
    // =========================================

    async function execute(code) {

        code = String(code || "")
            .trim()
            .toUpperCase();

        if (!code || state.busy) return;

        const generation = state.generation;

        state.busy = true;

        $("tcGo").disabled = true;

        closeMenu();

        status("CHECKING AUTHORIZATION...");

        try {

            const result = await api(
                "/api/transactions/execute",
                {
                    transactionCode: code
                }
            );

            if (
                generation !== state.generation
            ) return;

            const transaction = result.transaction;

            const handler = handlers.get(
                transaction.targetView
            );

            if (!handler) {

                throw new Error(

                    "TRANSACTION REGISTERED, " +
                    "FORM NOT CONNECTED: " +
                    transaction.targetView

                );
            }

            await handler({

                ...transaction,

                companyId: state.companyId

            });

            if (
                generation !== state.generation
            ) return;

            state.activeTransaction = transaction;

            $("tcInput").value =
                transaction.transactionCode;

            status(

                transaction.transactionCode +
                " — " +
                transaction.transactionName,

                "success"

            );

        } catch (error) {

            if (
                generation !== state.generation
            ) return;

            status(error.message, "error");

        } finally {

            if (generation === state.generation) {

                state.busy = false;
                $("tcGo").disabled = false;

            }
        }
    }

    // =========================================
    // FAVORITE MANAGEMENT
    // =========================================

    async function toggleFavorite(transaction) {

        const generation = state.generation;

        try {

            await api(
                "/api/transactions/favorite",
                {
                    transactionCode:
                        transaction.transaction_code,

                    isFavorite:
                        !transaction.is_favorite
                }
            );

            if (
                generation !== state.generation
            ) return;

            transaction.is_favorite =
                !transaction.is_favorite;

            showResults(
                state.transactions.filter(
                    t => t.is_favorite
                )
            );

        } catch (error) {

            status(error.message, "error");
        }
    }

    // =========================================
    // SEARCH RESULT DISPLAY
    // =========================================

    function showResults(transactions) {

        const menu = $("tcMenu");

        menu.replaceChildren();

        if (!transactions.length) {

            menu.append(
                el(
                    "div",
                    "tc-item",
                    "NO MATCHING TRANSACTIONS"
                )
            );
        }

        for (const transaction of
            transactions.slice(0, 40)) {

            const item = el(
                "div",
                "tc-item"
            );

            const code = el(
                "span",
                "tc-code",
                transaction.transaction_code
            );

            const name = el(
                "button",
                "tc-name",
                transaction.transaction_name
            );

            name.type = "button";

            name.onclick = () =>
    window.erpTransactions.execute(
        transaction.transaction_code
    );

            const star = el(

                "button",

                "tc-star",

                transaction.is_favorite
                    ? "★"
                    : "☆"

            );

            star.type = "button";
            star.title = "Toggle favorite";

            star.onclick = event => {

                event.stopPropagation();

                toggleFavorite(transaction);
            };

            item.append(code, name, star);

            menu.append(item);
        }

        menu.hidden = false;
    }

    function search() {

        const value = $("tcInput")
            .value.trim().toUpperCase();

        const result =
            state.transactions.filter(t =>

                [

                    t.transaction_code,
                    t.transaction_name,
                    t.module_name,
                    t.description

                ].join(" ")
                    .toUpperCase()
                    .includes(value)

            );

        showResults(result);
    }

    // =========================================
    // RECENT TRANSACTIONS
    // =========================================

    async function showRecent() {

        const generation = state.generation;

        try {

            const result = await api(
                "/api/transactions/recent"
            );

            if (
                generation !== state.generation
            ) return;

            const recent =
                result.transactions || [];

            showResults(

                recent.map(t =>

                    state.transactions.find(x =>

                        x.transaction_code ===
                        t.transaction_code

                    ) || t

                )

            );

        } catch (error) {

            status(error.message, "error");
        }
    }

    // =========================================
    // READ ONLY REGISTER VIEW
    // =========================================

    function renderRegister(title, rows) {

        const root = $("tcView");

        root.replaceChildren();

        const heading = el("h3", "", title);

        root.append(heading);

        if (!rows.length) {

            root.append(
                el("p", "", "NO RECORDS FOUND")
            );

            return;
        }

        const columns = [

            ...new Set(
                rows.flatMap(
                    row => Object.keys(row)
                )
            )

        ];

        const wrap = el(
            "div",
            "tc-table-wrap"
        );

        const table = el(
            "table",
            "tc-table"
        );

        const thead = el("thead");
        const header = el("tr");

        for (const column of columns) {

            header.append(

                el(
                    "th",
                    "",
                    column.replaceAll("_", " ")
                        .toUpperCase()
                )

            );
        }

        thead.append(header);
        table.append(thead);

        const body = el("tbody");

        for (const row of rows) {

            const tr = el("tr");

            for (const column of columns) {

                const value = row[column];

                tr.append(

                    el(
                        "td",
                        "",
                        value == null
                            ? ""
                            : typeof value === "object"
                                ? JSON.stringify(value)
                                : String(value)
                    )

                );
            }

            body.append(tr);
        }

        table.append(body);
        wrap.append(table);
        root.append(wrap);
    }

    // =========================================
    // CONNECT EXISTING REGISTER APIS
    // =========================================

    registerView(
        "ENQUIRY_REGISTER",
        async context => {

            const data = await api(

                "/api/enquiries/" +
                encodeURIComponent(
                    context.companyId
                )

            );

            if (
                context.companyId !==
                state.companyId
            ) return;

            renderRegister(

                "ENQUIRY REGISTER",

                data.enquiries || []

            );
        }
    );

    registerView(
        "CUSTOMER_REGISTER",
        async context => {

            const data = await api(

                "/api/customers/" +
                encodeURIComponent(
                    context.companyId
                )

            );

            if (
                context.companyId !==
                state.companyId
            ) return;

            renderRegister(

                "CUSTOMER REGISTER",

                data.customers || []

            );
        }
    );

    // =========================================
    // INITIALIZE GLOBAL COMMAND BAR
    // =========================================

    function init() {

        const navigation = document.getElementById("erpModuleExplorer") || document.querySelector(".erp-main-navigation");

        const host = $("erpTcodeHost");

        if (!navigation || !host) return;

        if ($("erpTransactionBar")) return;

        const bar = el("div");

        bar.id = "erpTransactionBar";
        bar.className = "erp-tcode-headerbar";
        bar.hidden = false;

        bar.innerHTML = `

            <span class="tc-label">
                T-CODE
            </span>

            <div class="tc-search">

                <input
                    id="tcInput"
                    type="text"
                    autocomplete="off"
                    placeholder="Enter code or search form"
                    maxlength="100"
                >

                <div
                    id="tcMenu"
                    class="tc-menu"
                    hidden
                ></div>

            </div>

            <button
                type="button"
                id="tcGo"
                class="tc-btn"
            >GO</button>

            <button
                type="button"
                id="tcFavorites"
                class="tc-btn"
            >★ FAVORITES</button>

            <button
                type="button"
                id="tcRecent"
                class="tc-btn"
            >RECENT</button>

            <button type="button" id="tcClear" class="tc-btn tc-btn-quiet">CLEAR</button>
            <button type="button" id="tcHelp" class="tc-btn tc-btn-quiet">HELP</button>
            <button
                type="button"
                id="tcRefresh"
                class="tc-btn erp-refresh-circle-btn"
            ><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
            <div id="tcHelpPanel" class="tc-help-panel" hidden>
                <strong>QUICK COMMAND GUIDE</strong>
                <span>Type a T-CODE or transaction name, choose an authorized result, then press GO.</span>
                <span>Use ★ Favorites for saved shortcuts and Recent for recently opened transactions.</span>
                <span>Press Enter to execute and Esc to close suggestions.</span>
            </div>

            <span
                id="tcStatus"
                role="status"
            ></span>

        `;

        host.append(bar);

        const root = el("section", "tc-admin");

        root.id = "tcView";
        root.innerHTML = '<div class="tc-view-toolbar"><span class="tc-view-kicker">RAJA ERP / TRANSACTION WORKSPACE</span><button type="button" id="tcViewBack" class="tc-view-back">← BACK</button></div>';
        root.hidden = true;

        const workspace =
            $("erpModuleWorkspace");

        const returnButton = $("erpReturnToWorkspace");
        let previousScreen = "module-home";
        const goBack = () => {
            root.hidden = true;
            root.replaceChildren();
            if (returnButton) returnButton.hidden = true;
            const period = $("financialPeriodScreen");
            if (previousScreen === "financial-period" && period) {
                period.hidden = false;
                if (workspace) workspace.hidden = true;
            } else {
                if (workspace) workspace.hidden = false;
                if (period) period.hidden = true;
            }
            state.activeTransaction = null;
            document.documentElement.dataset.erpCurrentScreen = previousScreen;
        };
        if (returnButton) returnButton.onclick = goBack;

        const screenHost =
            $("erpScreenHost");

        if (screenHost) {
            screenHost.append(root);
        } else if (workspace) {
            workspace.after(root);
        } else {
            navigation.after(root);
        }

        const originalExecute = execute;

        $("tcGo").onclick = async () => {
            previousScreen = $("financialPeriodScreen") && !$("financialPeriodScreen").hidden ? "financial-period" : "module-home";
            await originalExecute(
                $("tcInput").value
            );

            if (state.activeTransaction) {
                root.hidden = false;
                if (workspace) workspace.hidden = true;
                const periodScreen = $("financialPeriodScreen");
                if (periodScreen) periodScreen.hidden = true;
                if (returnButton) returnButton.hidden = false;
                document.documentElement.dataset.erpCurrentScreen = "transaction";
            }
        };

        $("tcInput").oninput = search;

        $("tcInput").onfocus = search;

        $("tcInput").onkeydown = event => {

            if (event.key === "Enter") {

                event.preventDefault();

                $("tcGo").click();
            }

            if (event.key === "Escape") {

                closeMenu();
            }
        };

        $("tcClear").onclick = () => {
            $("tcInput").value = "";
            closeMenu();
            $("tcHelpPanel").hidden = true;
            status(state.transactions.length + " AUTHORIZED TRANSACTIONS");
            $("tcInput").focus();
        };
        $("tcHelp").onclick = () => {
            $("tcHelpPanel").hidden = !$("tcHelpPanel").hidden;
            closeMenu();
        };
        $("tcViewBack").onclick = goBack;
        $("tcFavorites").onclick = () =>

            showResults(

                state.transactions.filter(
                    t => t.is_favorite
                )

            );

        $("tcRecent").onclick = showRecent;

        $("tcRefresh").onclick = refresh;

        document.addEventListener(
            "click",
            event => {

                if (!bar.contains(event.target)) {
                    closeMenu();
                }

                if (
                    event.target.closest(
                        ".erp-nav-tab"
                    )
                ) {

                    root.hidden = true;
                    root.replaceChildren();

                    if (workspace) workspace.hidden = false;

                    state.activeTransaction = null;
                }
            }
        );

        new MutationObserver(() => {

            root.hidden = true;
            root.replaceChildren();
            if (workspace) workspace.hidden = false;
            const period = $("financialPeriodScreen");
            if (period) period.hidden = true;
            refresh();

        }).observe(

            document.documentElement,

            {
                attributes: true,

                attributeFilter: [
                    "data-active-company-id"
                ]
            }

        );

        refresh();
    }

    // PUBLIC FORM REGISTRATION INTERFACE

    window.erpTransactions = {

        registerView,

        execute: async code => {

            await execute(code);

            if (state.activeTransaction) {

                $("tcView").hidden = false;
                $("erpModuleWorkspace").hidden = true;
                const periodScreen = $("financialPeriodScreen");
                if (periodScreen) periodScreen.hidden = true;
                const returnButton = $("erpReturnToWorkspace");
                if (returnButton) returnButton.hidden = false;
            }
        },

        refresh,

        getActive: () =>
            state.activeTransaction

    };

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            init
        );

    } else {

        init();
    }

})();
