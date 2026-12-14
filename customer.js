"use strict";

// ============================================
// CUSTOMER MASTER FRONTEND
// ============================================

(() => {

    const API = "/api/customer-master";

    let activeRoot = null;
    let selectedId = null;
    let generation = 0;
    let searchGeneration = 0;
    let busy = false;

    const fields = [

        ["customer_name", "CUSTOMER NAME *"],
        ["trade_name", "TRADE NAME"],
        ["customer_group", "CUSTOMER GROUP"],
        ["business_constitution", "CONSTITUTION OF BUSINESS"],
        ["nature_of_business", "NATURE OF BUSINESS"],
        ["pan", "PAN NUMBER"],
        ["cin_llpin", "CIN / LLPIN"],
        ["udyam_number", "UDYAM NUMBER"]

    ];

    const $ = id => activeRoot?.querySelector("#" + id);

    const companyId = () =>
        document.documentElement.dataset.activeCompanyId;

    const valid = (stamp, cid) =>
        stamp === generation &&
        cid === companyId() &&
        activeRoot?.isConnected;


// ============================================
// API CONNECTION
// ============================================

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

        const response = await (window.erpPreviewDemo?.fetch || window.fetch)(url, options);

        let data;

        try {

            data = await response.json();

        } catch {

            throw new Error(

                "SERVER ERROR: HTTP " +
                response.status

            );

        }

        if (!response.ok || !data.success) {

            throw new Error(

                data.message ||
                "REQUEST FAILED"

            );

        }

        return data;

    }


// ============================================
// STATUS MESSAGE
// ============================================

    function message(text, type = "") {

        const el = $("cmMessage");

        if (!el) return;

        el.textContent = text;

        el.className =

            "cm-message " +

            (type ? "cm-" + type : "");

    }


    function setBusy(state) {

        busy = state;

        if (!activeRoot) return;

        activeRoot.querySelectorAll(

            "button, input, select"

        ).forEach(el => {

            el.disabled = state;

        });

    }


// ============================================
// CUSTOMER MASTER INTERFACE
// ============================================

    function mount() {

        unmount();

        const container = document.getElementById(

            "companyModuleContainer"

        );

        if (!container || !companyId()) return;

        const root = document.createElement("div");

        root.id = "cmRoot";

        activeRoot = root;

        container.append(root);

        root.innerHTML = `

        <section class="cm-window">

            <header class="cm-titlebar">
                CUSTOMER MASTER MANAGEMENT
            </header>

            <div class="cm-toolbar">

                <button type="button"
                    id="cmNew"
                    class="cm-blue">
                    + CREATE CUSTOMER
                </button>

                <button type="button"
                    id="cmSave"
                    class="cm-green">
                    SAVE CUSTOMER
                </button>

                <button type="button"
                    id="cmRefresh">
                    REFRESH
                </button>

                <button type="button"
                    id="cmReset"
                    class="cm-red">
                    RESET
                </button>

            </div>

            <div class="cm-layout">

                <aside class="cm-sidebar">

                    <div class="cm-section-title">
                        CUSTOMER REGISTER
                    </div>

                    <div class="cm-search-area">

                        <input
                            id="cmSearch"
                            placeholder="Search name, code, PAN, GSTIN"
                            autocomplete="off"
                            maxlength="150"
                        >

                        <p id="cmCount"
                            class="cm-code">
                        </p>

                    </div>

                    <div id="cmList"
                        class="cm-list">
                    </div>

                </aside>

                <section class="cm-editor">

                    <div class="cm-profile-header">

                        <div id="cmCode"
                            class="cm-code">
                            NEW CUSTOMER
                        </div>

                        <h2 id="cmName">
                            CUSTOMER PROFILE
                        </h2>

                        <div id="cmStatus"
                            class="cm-code">
                            PROVISIONAL
                        </div>

                        <div class="cm-completeness">

                            <div class="cm-progress-label">

                                <span>
                                    BASIC PROFILE COMPLETENESS
                                </span>

                                <span id="cmPercent">
                                    —
                                </span>

                            </div>

                            <div class="cm-progress-track">

                                <div id="cmProgress"
                                    class="cm-progress-fill">
                                </div>

                            </div>

                            <div id="cmPending"
                                class="cm-pending">
                            </div>

                        </div>

                    </div>

                    <nav class="cm-tabs">

                        <button type="button"
                            class="cm-tab cm-active"
                            data-cm-page="profile">
                            CUSTOMER PROFILE
                        </button>

                        <button type="button"
                            class="cm-tab"
                            data-cm-page="accounts">
                            ACCOUNTS &amp; RISK
                        </button>

                        <button type="button"
                            class="cm-tab"
                            data-cm-page="documents">
                            DOCUMENTS
                        </button>

                        <button type="button"
                            class="cm-tab"
                            data-cm-page="business">
                            BUSINESS HISTORY
                        </button>

                        <button type="button"
                            class="cm-tab"
                            data-cm-page="audit">
                            AUDIT HISTORY
                        </button>

                    </nav>

                    <div class="cm-page"
                        data-cm-section="profile">

                        <div class="cm-form-grid"
                            id="cmFields">
                        </div>

                        <h3 class="cm-subheading">
                            GST REGISTRATIONS
                        </h3>

                        <div id="cmGST"></div>

                        <h3 class="cm-subheading">
                            CUSTOMER ADDRESSES
                        </h3>

                        <div id="cmAddresses"></div>

                        <h3 class="cm-subheading">
                            CONTACT INFORMATION
                        </h3>

                        <div id="cmContacts"></div>

                    </div>

                    <div class="cm-page"
                        data-cm-section="accounts"
                        hidden>

                        <div class="cm-empty">

                            Accounts and credit integration
                            is not yet connected.

                        </div>

                    </div>

                    <div class="cm-page"
                        data-cm-section="documents"
                        hidden>

                        <div class="cm-empty">

                            Document upload and verification
                            are not yet connected.

                        </div>

                    </div>

                    <div class="cm-page"
                        data-cm-section="business"
                        hidden>

                        <div class="cm-empty">

                            CRM, Operations, Billing and MIS
                            integration is pending.

                        </div>

                    </div>

                    <div class="cm-page"
                        data-cm-section="audit"
                        hidden>

                        <div id="cmAudit"
                            class="cm-empty">
                        </div>

                    </div>

                    <div id="cmMessage"
                        class="cm-message"
                        role="status"
                        aria-live="polite">
                    </div>

                </section>

            </div>

        </section>

        `;

        buildFields();

        bindEvents();

        resetEditor();

        loadCustomers();

    }


// ============================================
// GENERATE CUSTOMER FORM
// ============================================

    function buildFields() {

        const container = $("cmFields");

        for (const [key, label] of fields) {

            const group = document.createElement("div");

            group.className = "cm-field";

            if (key === "customer_name") {

                group.classList.add("cm-full");

            }

            const title = document.createElement("label");

            title.textContent = label;

            title.htmlFor = "cm_" + key;

            const input = document.createElement("input");

            input.id = "cm_" + key;

            input.autocomplete = "off";

            input.maxLength = 250;

            if (key === "pan") {

                input.maxLength = 10;

                input.addEventListener("input", () => {

                    input.value =

                        input.value.toUpperCase();

                });

            }

            if (key === "customer_name") {

                input.required = true;

            }

            group.append(title, input);

            container.append(group);

        }

    }


// ============================================
// TAB NAVIGATION
// ============================================

    function showPage(page) {

        activeRoot.querySelectorAll(

            "[data-cm-section]"

        ).forEach(el => {

            el.hidden =

                el.dataset.cmSection !== page;

        });

        activeRoot.querySelectorAll(

            "[data-cm-page]"

        ).forEach(el => {

            el.classList.toggle(

                "cm-active",

                el.dataset.cmPage === page

            );

        });

    }


// ============================================
// DISPLAY LINKED RECORDS
// ============================================

    function displayRecords(id, rows, formatter) {

        const container = $(id);

        container.replaceChildren();

        if (!rows.length) {

            const empty = document.createElement("div");

            empty.className = "cm-empty";

            empty.textContent = "NO RECORDS AVAILABLE";

            container.append(empty);

            return;

        }

        for (const row of rows) {

            const el = document.createElement("div");

            el.className = "cm-record";

            el.textContent = formatter(row);

            container.append(el);

        }

    }


// ============================================
// RESET FOR NEW CUSTOMER
// ============================================

    function resetEditor() {

        selectedId = null;

        for (const [key] of fields) {

            const input = $("cm_" + key);

            input.value = "";

            input.parentElement.classList.remove(

                "cm-required"

            );

        }

        $("cmCode").textContent = "NEW CUSTOMER";

        $("cmName").textContent = "CUSTOMER PROFILE";

        $("cmStatus").textContent = "PROVISIONAL";

        $("cmPercent").textContent = "—";

        $("cmProgress").style.width = "0%";

        $("cmPending").textContent =

            "Save customer to calculate completeness.";

        $("cmAudit").textContent =

            "No saved customer selected.";

        displayRecords("cmGST", [], () => "");

        displayRecords("cmAddresses", [], () => "");

        displayRecords("cmContacts", [], () => "");

        activeRoot.querySelectorAll(

            ".cm-customer-row"

        ).forEach(el => {

            el.classList.remove("cm-selected");

        });

        showPage("profile");

        message("");

    }


// ============================================
// FETCH CUSTOMER REGISTER
// ============================================

    async function loadCustomers() {

        const stamp = generation;

        const cid = companyId();

        const searchStamp = ++searchGeneration;

        const query = $("cmSearch").value.trim();

        $("cmCount").textContent = "LOADING...";

        try {

            const data = await api(

                API + "?q=" +

                encodeURIComponent(query)

            );

            if (

                !valid(stamp, cid) ||

                searchStamp !== searchGeneration

            ) return;

            const list = $("cmList");

            list.replaceChildren();

            $("cmCount").textContent =

                data.customers.length +

                " RESULTS" +

                (data.customers.length === data.limit

                    ? " — REFINE SEARCH"

                    : "");

            for (const customer of data.customers) {

                const button = document.createElement(

                    "button"

                );

                button.type = "button";

                button.className = "cm-customer-row";

                button.dataset.customerId =

                    customer.customer_id;

                button.textContent =

                    customer.customer_name;

                const small = document.createElement(

                    "small"

                );

                small.textContent = [

                    customer.customer_code || "NO CODE",

                    customer.customer_status || "PROVISIONAL"

                ].join(" | ");

                button.append(small);

                button.classList.toggle(

                    "cm-selected",

                    selectedId === customer.customer_id

                );

                button.disabled = busy;

                button.addEventListener("click", () => {

                    openCustomer(customer.customer_id);

                });

                list.append(button);

            }

            if (!data.customers.length) {

                const empty = document.createElement(

                    "div"

                );

                empty.className = "cm-empty";

                empty.textContent =

                    "NO MATCHING CUSTOMER FOUND";

                list.append(empty);

            }

        } catch (error) {

            if (

                valid(stamp, cid) &&

                searchStamp === searchGeneration

            ) {

                $("cmList").replaceChildren();

                $("cmCount").textContent = "LOAD FAILED";

                message(error.message, "error");

            }

        }

    }


// ============================================
// OPEN EXISTING CUSTOMER
// ============================================

    async function openCustomer(id) {

        if (busy) return;

        const stamp = generation;

        const cid = companyId();

        setBusy(true);

        message("FETCHING CUSTOMER PROFILE...");

        try {

            const data = await api(API + "/" + id);

            if (!valid(stamp, cid)) return;

            renderProfile(data);

            showPage("profile");

            message("CUSTOMER LOADED", "success");

        } catch (error) {

            if (valid(stamp, cid)) {

                message(error.message, "error");

            }

        } finally {

            if (valid(stamp, cid)) {

                setBusy(false);

            }

        }

    }


// ============================================
// RENDER CUSTOMER INFORMATION
// ============================================

    function renderProfile(data) {

        const c = data.customer;

        selectedId = c.customer_id;

        $("cmCode").textContent =

            c.customer_code || "CUSTOMER";

        $("cmName").textContent = c.customer_name;

        $("cmStatus").textContent =

            c.customer_status || "PROVISIONAL";

        for (const [key] of fields) {

            const input = $("cm_" + key);

            input.value = c[key] ?? "";

            input.parentElement.classList.remove(

                "cm-required"

            );

        }

        const complete = data.completeness;

        $("cmPercent").textContent =

            complete.percentage === null

                ? "NOT CONFIGURED"

                : complete.percentage + "%";

        $("cmProgress").style.width =

            (complete.percentage || 0) + "%";

        $("cmPending").textContent =

            complete.completed +

            " / " +

            complete.total +

            " basic fields complete.";

        if (complete.pending.length) {

            $("cmPending").textContent +=

                " PENDING: " +

                complete.pending.map(

                    f => f.label

                ).join(", ");

        }

        for (const field of complete.pending) {

            const input = $("cm_" + field.key);

            input?.parentElement.classList.add(

                "cm-required"

            );

        }

        displayRecords(

            "cmGST",

            data.gstRegistrations || [],

            r => [

                r.gstin,

                r.state_name,

                r.verification_status

            ].filter(Boolean).join(" | ")

        );

        displayRecords(

            "cmAddresses",

            data.addresses || [],

            r => [

                r.address_type,

                r.location_name,

                r.address_line1,

                r.address_line2,

                r.city,

                r.state,

                r.pincode

            ].filter(Boolean).join(", ")

        );

        const contacts = data.contacts || [];

        if (

            !contacts.length &&

            (c.contact_person || c.mobile || c.email)

        ) {

            displayRecords(

                "cmContacts",

                [c],

                r => [

                    "LEGACY CONTACT",

                    r.contact_person,

                    r.mobile,

                    r.email

                ].filter(Boolean).join(" | ")

            );

        } else {

            displayRecords(

                "cmContacts",

                contacts,

                r => [

                    r.contact_person,

                    r.designation,

                    r.mobile,

                    r.email

                ].filter(Boolean).join(" | ")

            );

        }

        $("cmAudit").textContent = [

            "CREATED: " +

                (c.created_at || "NOT AVAILABLE"),

            "SOURCE: " +

                (c.creation_source || "NOT RECORDED"),

            "LAST UPDATED: " +

                (c.updated_at || "NOT AVAILABLE"),

            "APPROVAL: " +

                (c.approval_status || "PENDING")

        ].join(" | ");

        activeRoot.querySelectorAll(

            ".cm-customer-row"

        ).forEach(el => {

            el.classList.toggle(

                "cm-selected",

                el.dataset.customerId ===

                    String(selectedId)

            );

        });

    }


// ============================================
// SAVE CUSTOMER
// ============================================

    async function saveCustomer() {

        if (busy) return;

        const payload = {

            customer_id: selectedId

        };

        for (const [key] of fields) {

            payload[key] =

                $("cm_" + key).value.trim() || null;

        }

        if (!payload.customer_name) {

            message(

                "CUSTOMER NAME IS REQUIRED",

                "error"

            );

            $("cm_customer_name").focus();

            return;

        }

        if (

            payload.pan &&

            !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(

                payload.pan

            )

        ) {

            message("INVALID PAN FORMAT", "error");

            return;

        }

        const stamp = generation;

        const cid = companyId();

        setBusy(true);

        message("SAVING CUSTOMER...");

        try {

            const data = await api(

                API + "/save",

                payload

            );

            if (!valid(stamp, cid)) return;

            renderProfile(data);

            message(

                "CUSTOMER SAVED SUCCESSFULLY",

                "success"

            );

            await loadCustomers();

        } catch (error) {

            if (valid(stamp, cid)) {

                message(error.message, "error");

            }

        } finally {

            if (valid(stamp, cid)) {

                setBusy(false);

            }

        }

    }


// ============================================
// BUTTON AND SEARCH EVENTS
// ============================================

    let searchTimer;

    function bindEvents() {

        $("cmNew").onclick = resetEditor;

        $("cmReset").onclick = resetEditor;

        $("cmSave").onclick = saveCustomer;

        $("cmRefresh").onclick = loadCustomers;

        $("cmSearch").addEventListener(

            "input",

            () => {

                clearTimeout(searchTimer);

                searchGeneration++;

                searchTimer = setTimeout(

                    loadCustomers,

                    300

                );

            }

        );

        activeRoot.querySelectorAll(

            "[data-cm-page]"

        ).forEach(button => {

            button.onclick = () => {

                showPage(button.dataset.cmPage);

            };

        });

    }


// ============================================
// COMPANY AND MODULE ISOLATION
// ============================================

    function unmount() {

        generation++;

        searchGeneration++;

        clearTimeout(searchTimer);

        if (activeRoot) {

            activeRoot.remove();

        }

        activeRoot = null;

        selectedId = null;

        busy = false;

    }


// ============================================
// CONNECT TO EXISTING ERP NAVIGATION
// ============================================

    function initialize() {

        document.querySelectorAll(

            ".erp-nav-tab"

        ).forEach(tab => {

            tab.addEventListener("click", () => {

                if (tab.dataset.moduleCode !== "MST") {

                    unmount();

                    return;

                }

                unmount();

                const container = document.getElementById(

                    "companyModuleContainer"

                );

                if (!container || !companyId()) return;

                const root = document.createElement(

                    "div"

                );

                root.id = "cmRoot";

                root.innerHTML = `

                    <div class="cm-window">

                        <div class="cm-titlebar">
                            MASTER DATA MANAGEMENT
                        </div>

                        <div class="cm-page">

                            <button type="button"
                                id="openCustomerMaster"
                                class="cm-blue">

                                CUSTOMER MASTER

                            </button>

                        </div>

                    </div>

                `;

                container.append(root);

                activeRoot = root;

                root.querySelector(

                    "#openCustomerMaster"

                ).onclick = mount;

            });

        });

        const observer = new MutationObserver(() => {

            if (

                activeRoot &&

                !companyId()

            ) {

                unmount();

            }

        });

        observer.observe(

            document.documentElement,

            {

                attributes: true,

                attributeFilter: ["data-active-company-id"]

            }

        );

    }


    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            initialize

        );

    } else {

        initialize();

    }

})();
