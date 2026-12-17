"use strict";
(() => {
    const TABS = [
        { id: "tab1", badge: "01", title: "Header & Basic Control", subtitle: "Auto-generated enquiry reference number, timestamp & lifecycle status" },
        { id: "tab2", badge: "02", title: "Customer Details (CST-01)", subtitle: "Strict registered customer picker — auto-fetches profile, contact & live credit status" },
        { id: "tab3", badge: "03", title: "Source & Assignment", subtitle: "Lead channel, referral tracking & internal employee/department ownership" },
        { id: "tab4", badge: "04", title: "Cargo & Risk Liability", subtitle: "Load specs, Liquid vs Non-Liquid dimensions, insurance, toll & liability clauses" },
        { id: "tab5", badge: "05", title: "Fleet, Dispatch & Billing", subtitle: "Fleet sizing, dispatch pattern, return load turnaround & POD billing milestone" },
        { id: "tab6", badge: "06", title: "Loading & Unloading Points", subtitle: "Multi-point pickup & delivery cards with PIN auto-fetch & E-Way Bill terms" }
    ];

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function fmtDateTime(val) {
        if (!val) return "";
        const dt = new Date(val);
        if (Number.isNaN(dt.getTime())) return String(val);
        return dt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    }

    function defaultLoadingPoint() {
        return {
            pinCode: "",
            city: "",
            state: "",
            addressLandmark: "",
            loadingResponsibility: "Customer",
            accessibility: "",
            approxHours: "",
            placementDateTime: ""
        };
    }

    function defaultUnloadingPoint() {
        return {
            pinCode: "",
            city: "",
            state: "",
            addressLandmark: "",
            unloadingResponsibility: "Customer",
            accessibility: "",
            approxHours: "",
            deliveryDeadline: "",
            ewayBillResponsibility: "Customer"
        };
    }

    function normalizeLoadType(v) {
        const s = String(v || "").trim();
        if (s === "Full Truck Load (FTL)" || s === "FTL") return "Full";
        if (s === "Part Load (PTL)" || s === "PTL") return "Part";
        return ["Full", "Part", "Semi", "ODC"].includes(s) ? s : "Full";
    }

    function normalizeDispatchPattern(v) {
        const s = String(v || "").trim();
        if (s === "Regular Daily-Weekly Schedule") return "Regular Periodic Schedule";
        return ["Single Bulk Dispatch", "Regular Periodic Schedule", "Staggered with Gap"].includes(s) ? s : "Single Bulk Dispatch";
    }

    function normalizePodReq(v) {
        const s = String(v || "").trim();
        if (s === "Digital / Online POD") return "Online / Digital POD";
        if (s === "Physical Hard-Copy POD") return "Offline Physical POD";
        return ["Online / Digital POD", "Offline Physical POD"].includes(s) ? s : "Online / Digital POD";
    }

    function normalizeResponsibility(v) {
        const s = String(v || "").trim();
        if (s === "Labor Extra") return "Extra Labor";
        return ["Customer", "Company", "Extra Labor"].includes(s) ? s : "Customer";
    }

    function getUserStamp() {
        return window.erpGetCurrentUser
            ? window.erpGetCurrentUser()
            : { userId: "1", username: "user", fullName: "ERP USER", label: "ERP-USER" };
    }

    function fmtShortStamp(iso) {
        if (!iso) return "";
        try {
            return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
        } catch {
            return "";
        }
    }

    function emptyTabLockMap() {
        return {
            tab1: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab2: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab3: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab4: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab5: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab6: { verified: false, verifiedBy: "", verifiedAt: "" }
        };
    }

    function loadSavedTabVerify(companyId, enqId) {
        const base = emptyTabLockMap();
        if (!companyId || !enqId) return base;
        try {
            const raw = localStorage.getItem(`raja_enq_tab_verify_${companyId}_${enqId}`);
            if (raw) {
                const parsed = JSON.parse(raw);
                TABS.forEach(t => {
                    const v = parsed[t.id];
                    if (typeof v === "boolean") {
                        base[t.id] = { verified: v, verifiedBy: v ? getUserStamp().label : "", verifiedAt: "" };
                    } else if (v && typeof v === "object") {
                        base[t.id] = { ...base[t.id], ...v };
                    }
                });
            }
        } catch {}
        return base;
    }

    function saveTabVerify(companyId, enqId, map) {
        if (!companyId || !enqId) return;
        try {
            localStorage.setItem(`raja_enq_tab_verify_${companyId}_${enqId}`, JSON.stringify(map));
        } catch {}
    }

    window.erpEnquiryModule = function openEnquiryModule({ api, cid, home, status, restoreState, onClose }) {
        const host = window.erpWinMount
            ? window.erpWinMount("ENQ-01", { title: "CRM LOGISTICS ENQUIRY", tcode: "ENQ-01", module: "CRM", fresh: true, onClose })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        const ic = k => window.erpIcons?.[k] || "";
        host.innerHTML = `
        <section class="ef-window ef-saas-module" id="efEnquiryMaster" data-resource-code="OPS_ENQUIRY" data-form-code="ENQ-01" data-screen-code="ENQ-01">
            <header class="ef-title">
                <span>CRM LOGISTICS ENQUIRY</span>
                <span class="erp-form-id-badge">FORM ID: ENQ-01</span>
                <span class="ef-branch-stamp" id="enqBranchStamp">ACTIVE BRANCH</span>
                <div class="ef-header-actions">
                    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="enqTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
                    <button type="button" id="enqCloseModule" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Back to CRM" data-tip="Back to CRM Pipeline workspace">${ic("back")}</button>
                </div>
            </header>

            <div class="ef-company-context" id="enqCompanyContext">
                <div>
                    <span>SELECTED COMPANY</span>
                    <strong id="enqCompanyName"></strong>
                    <small id="enqCompanyCode"></small>
                </div>
                <div class="erp-act-dock">
                    <button type="button" id="enqRegisterTabBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Enquiry Register" data-tip="View CRM Enquiry Register directory">${ic("list")}</button>
                    <button type="button" id="enqNewTopBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="OPS_ENQUIRY" data-security-action="CREATE" data-tip="Start a new Logistics Enquiry entry">${ic("plus")}<span>NEW</span></button>
                </div>
            </div>

            <!-- VIEW 1: FULL-SCREEN ENQUIRY REGISTER -->
            <div id="enqRegisterView" class="ef-saas-register-view">
                <div class="ef-toolbar ef-saas-toolbar">
                    <div class="ef-search-row">
                        <input id="enqSearchInput" type="search" placeholder="Search Enquiry No. (ENQ-2026-0001), Customer, Branch, Commodity or Source...">
                        <select id="enqStatusFilter" aria-label="Filter by enquiry status">
                            <option value="">All Statuses</option>
                            <option value="Draft">Draft</option>
                            <option value="Open">Open</option>
                            <option value="Quoted">Quoted</option>
                            <option value="Won">Won</option>
                            <option value="Lost">Lost</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions erp-act-dock">
                        <button type="button" id="enqRefreshBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Refresh Enquiry Register" data-tip="Reload Enquiry Register">${ic("refresh")}</button>
                        <button type="button" id="enqCreateBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="OPS_ENQUIRY" data-security-action="CREATE" data-tip="Log a new CRM Logistics Enquiry (ENQ-01)">${ic("plus")}<span>NEW ENQUIRY</span></button>
                    </div>
                </div>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>ENQUIRY REGISTER</h3>
                            <p>Track all freight &amp; logistics enquiries linked with registered Customer Master accounts</p>
                        </div>
                        <span class="ef-section-pill" id="enqTotalCountPill">0 Enquiries</span>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>ENQUIRY NO.</th>
                                    <th>DATE &amp; TIME</th>
                                    <th>CUSTOMER (CST-01)</th>
                                    <th>BRANCH</th>
                                    <th>ORIGIN → DESTINATION</th>
                                    <th>COMMODITY &amp; QTY</th>
                                    <th>LOAD / VEHICLE</th>
                                    <th>STATUS</th>
                                    <th>ACTIONS</th>
                                </tr>
                            </thead>
                            <tbody id="enqRegisterRows"></tbody>
                        </table>
                    </div>
                </div>
                <div data-status class="ef-status"></div>
            </div>

            <!-- VIEW 2: ISOLATED FULL-SCREEN 6-TAB ENQUIRY FORM -->
            <div id="enqFormView" class="ef-saas-form-view" hidden>
                <div class="ef-branch-form-toolbar">
                    <div>
                        <span>LOGISTICS ENQUIRY <b class="erp-form-id-badge erp-form-id-badge-light">FORM ID: ENQ-01</b></span>
                        <strong id="enqFormModeTitle">NEW ENQUIRY</strong>
                        <small class="ef-code">ENQUIRY NO.: <b id="enqNumberBadge">AUTO ON SAVE</b></small>
                    </div>
                    <div class="ef-form-toolbar-actions erp-act-dock">
                        <div data-status class="ef-status ef-toolbar-status"></div>
                        <button type="button" id="enqCancelBtn" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Cancel &amp; Back" data-tip="Discard edits &amp; return to Enquiry Register">${ic("cancel")}</button>
                        <button type="button" id="enqResetBtn" class="erp-btn erp-btn-ghost erp-icon-btn is-warn" aria-label="Reset Form" data-tip="Restore saved enquiry data or clear form">${ic("reset")}</button>
                        <button type="submit" form="enqForm" id="enqSaveBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="OPS_ENQUIRY" data-security-action="CREATE" data-tip="Save enquiry details &amp; linked customer snapshot">${ic("save")}<span>SAVE</span></button>
                    </div>
                </div>

                <form id="enqForm" novalidate>
                    <section class="company-form-progress ef-saas-progress" id="enqFormProgress">
                        <div class="company-progress-header">
                            <div class="company-progress-title-group">
                                <span class="company-progress-eyebrow">LOGISTICS ENQUIRY ENTRY (ENQ-01)</span>
                                <strong class="company-progress-title">OVERALL FORM &amp; TAB VERIFICATION</strong>
                            </div>
                            <div class="company-progress-meter-group">
                                <div class="company-progress-meta">
                                    <span class="company-progress-counts" id="enqOverallCounts">0 / 0 Filled</span>
                                    <span class="company-progress-percent" id="enqOverallPercent">0%</span>
                                </div>
                                <div class="company-progress-track" id="enqProgressTrack" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                                    <span id="enqOverallFill"></span>
                                </div>
                            </div>
                        </div>
                    </section>

                    <!-- 6 TRUE SWITCHABLE TABS -->
                    <nav class="ef-tabs ef-branch-section-tabs ef-enq-tabs" id="enqTabBar" role="tablist"></nav>

                    <!-- ACTIVE TAB CARD HOST (1 TAB VISIBLE AT A TIME) -->
                    <div id="enqPagesHost"></div>
                </form>
            </div>
        </section>`;

        const root = document.getElementById("efEnquiryMaster");
        const companyCtx = document.getElementById("enqCompanyContext");
        const regView = document.getElementById("enqRegisterView");
        const formView = document.getElementById("enqFormView");
        const tabBar = document.getElementById("enqTabBar");
        const pagesHost = document.getElementById("enqPagesHost");

        let enquiriesList = [];
        let customersCatalog = [];
        let channelsCatalog = [];
        let employeesCatalog = [];
        let branchesCatalog = [];
        let activeTab = "tab1";
        let editingEnquiryId = null;
        let editingSnapshot = null;
        let formMode = "new";
        let loadingPoints = [defaultLoadingPoint()];
        let unloadingPoints = [defaultUnloadingPoint()];
        let tabVerifications = emptyTabLockMap();

        const isTabLocked = id => Boolean(tabVerifications[id]?.verified);

        const showBranch = () => {
            if (!root.isConnected) return;
            const stamp = document.getElementById("enqBranchStamp");
            if (stamp) stamp.textContent = "ACTIVE BRANCH: " + (window.erpBranch?.activeName() || "NOT SELECTED") + " · " + (document.documentElement.dataset.activeBranchCode || "");
        };
        showBranch();
        document.addEventListener("erp:branchchange", showBranch);

        document.getElementById("enqCompanyName").textContent = document.documentElement.dataset.activeCompanyName || "SELECTED COMPANY";
        document.getElementById("enqCompanyCode").textContent = "COMPANY CODE: RJ-CMP-" + String(cid()).padStart(4, "0");
        document.getElementById("enqTcodeJump").onclick = () => window.erpTcodeRouter?.openPalette();
        document.getElementById("enqCloseModule").onclick = () => {
            if (window.erpWindowManager) {
                window.erpWindowManager.close("ENQ-01");
            } else {
                host.classList.remove("ef-fullscreen-host");
                document.body.classList.remove("erp-fullscreen-lock");
                home("CRM");
            }
        };

        // Build 6 Real Switchable Tab Buttons + 6 Tab Cards with bottom Tab Verified Lock + Previous/Next Tab Row
        TABS.forEach((t, idx) => {
            const tabBtn = el("button", idx === 0 ? "active" : "");
            tabBtn.type = "button";
            tabBtn.dataset.enqTab = t.id;
            tabBtn.setAttribute("role", "tab");
            tabBtn.setAttribute("aria-selected", idx === 0 ? "true" : "false");
            const spanLbl = el("span", "", `${t.badge} · ${t.title.toUpperCase()}`);
            const tick = el("span", "ef-tab-verified-dot", "🔒");
            tick.hidden = true;
            tick.dataset.enqVerifiedDot = t.id;
            tabBtn.append(spanLbl, tick);
            tabBtn.onclick = () => switchTab(t.id);
            tabBar.appendChild(tabBtn);

            const sec = el("section", "ef-page ef-section-card");
            sec.dataset.enqPage = t.id;
            sec.setAttribute("role", "tabpanel");
            if (idx !== 0) sec.hidden = true;
            sec.innerHTML = `
                <div class="ef-section-card-head">
                    <div class="ef-section-head-left">
                        <span class="ef-section-badge">${t.badge}</span>
                        <div class="ef-section-head-copy">
                            <h3>${t.title.toUpperCase()}</h3>
                            <p>${t.subtitle}</p>
                        </div>
                    </div>
                    <div class="ef-section-head-right">
                        <span class="ef-section-pill" data-enq-pill="${t.id}">0 / 0 Filled</span>
                    </div>
                </div>
                <div class="ef-section-card-body" id="enqBody_${t.id}"></div>
                <div class="ef-tab-card-footer">
                    <div class="ef-tab-verify-group">
                        <label class="ef-tab-verify-toggle">
                            <input type="checkbox" id="enqVerify_${t.id}">
                            <span>Tab Verified</span>
                        </label>
                        <span class="ef-tab-lock-badge" id="enqLockBadge_${t.id}" hidden></span>
                        <button type="button" class="ef-unlock-tab-btn" id="enqUnlock_${t.id}" hidden aria-label="Unlock verified tab" data-tip="Unlock verified tab to edit fields">${ic("unlock")}</button>
                    </div>
                    <div class="ef-tab-card-nav">
                        <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-enq-prev="${t.id}" ${idx === 0 ? "hidden" : ""}>← PREV</button>
                        <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-enq-next="${t.id}" ${idx === TABS.length - 1 ? "hidden" : ""}>NEXT →</button>
                    </div>
                </div>
            `;
            pagesHost.appendChild(sec);

            sec.querySelector(`#enqVerify_${t.id}`).addEventListener("change", ev => {
                if (ev.target.checked) {
                    const user = getUserStamp();
                    tabVerifications[t.id] = { verified: true, verifiedBy: user.label, verifiedAt: new Date().toISOString() };
                    if (editingEnquiryId) saveTabVerify(cid(), editingEnquiryId, tabVerifications);
                    applyTabLock(t.id);
                    refreshProgress();
                    status(root, `TAB ${t.badge} VERIFIED & LOCKED BY ${user.label}`, "success");
                }
            });
            sec.querySelector(`#enqUnlock_${t.id}`)?.addEventListener("click", () => {
                if (formMode === "view") return;
                tabVerifications[t.id] = { verified: false, verifiedBy: "", verifiedAt: "" };
                if (editingEnquiryId) saveTabVerify(cid(), editingEnquiryId, tabVerifications);
                applyTabLock(t.id);
                refreshProgress();
                status(root, `TAB ${t.badge} UNLOCKED FOR EDITING`);
            });
            sec.querySelector(`[data-enq-prev="${t.id}"]`)?.addEventListener("click", () => {
                if (idx > 0) switchTab(TABS[idx - 1].id);
            });
            sec.querySelector(`[data-enq-next="${t.id}"]`)?.addEventListener("click", () => {
                if (idx < TABS.length - 1) switchTab(TABS[idx + 1].id);
            });
        });

        // TAB 1: HEADER & BASIC CONTROL
        document.getElementById("enqBody_tab1").innerHTML = `
            <div class="ef-grid ef-grid-4">
                <label class="ef-field"><span>ENQUIRY NUMBER (AUTO)</span><input id="enq_enquiry_number" readonly placeholder="Auto on Save (STD: ENQ-2026-0001)"></label>
                <label class="ef-field"><span>ENQUIRY DATE (AUTO)</span><input id="enq_enquiry_date" readonly></label>
                <label class="ef-field"><span>ENQUIRY TIME (AUTO)</span><input id="enq_enquiry_time" readonly></label>
                <label class="ef-field"><span>ENQUIRY STATUS</span>
                    <select id="enq_enquiry_status">
                        <option value="Draft">Draft</option>
                        <option value="Open" selected>Open</option>
                        <option value="Quoted">Quoted</option>
                        <option value="Won">Won</option>
                        <option value="Lost">Lost</option>
                    </select>
                </label>
            </div>
        `;

        // TAB 2: CUSTOMER DETAILS (STRICT FETCH FROM CST-01)
        document.getElementById("enqBody_tab2").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <div class="ef-field ef-customer ef-full">
                    <span>CUSTOMER NUMBER / SEARCH REGISTERED CUSTOMER (CST-01) *</span>
                    <div class="ef-picker-row">
                        <input id="enq_customer_picker" autocomplete="off" placeholder="Search registered customer by ID (CST-2026-0001), Name, City or GSTIN...">
                        <button type="button" id="enqOpenCstBtn" class="erp-btn erp-btn-secondary">+ Register New in CST-01</button>
                    </div>
                    <div id="enqCustomerSuggest" class="ef-suggest" hidden></div>
                    <input id="enq_customer_id" type="hidden">
                </div>
                <label class="ef-field"><span>CUSTOMER NUMBER (AUTO)</span><input id="enq_customer_code" readonly placeholder="Select from CST-01"></label>
                <label class="ef-field"><span>CUSTOMER NAME (AUTO)</span><input id="enq_customer_name" readonly placeholder="Auto-fetched from CST-01"></label>
                <label class="ef-field"><span>CUSTOMER TYPE (AUTO)</span><input id="enq_customer_type" readonly placeholder="Auto-fetched"></label>
                <label class="ef-field"><span>PRIMARY CONTACT PERSON</span><input id="enq_contact_person" maxlength="160" placeholder="Auto-fetched (editable if needed)"></label>
                <label class="ef-field"><span>CONTACT MOBILE NUMBER</span><input id="enq_mobile" type="tel" maxlength="30" placeholder="Auto-fetched"></label>
                <label class="ef-field"><span>CONTACT EMAIL</span><input id="enq_email" type="email" maxlength="180" placeholder="Auto-fetched"></label>
            </div>
            <div id="enqCreditBanner" class="ef-credit-banner is-unselected">
                Select a registered customer from Customer Master (CST-01) to view live Credit Status &amp; Approval Indicator. Free-text customer entry is disabled.
            </div>
        `;

        // TAB 3: ENQUIRY SOURCE & INTERNAL ASSIGNMENT (Connected to LCH-01, EMP-01 & Branch Master)
        document.getElementById("enqBody_tab3").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <div class="ef-field">
                    <label for="enq_lead_channel_id">ENQUIRY SOURCE * (LEAD CHANNEL)</label>
                    <div class="ef-source-select-row">
                        <select id="enq_lead_channel_id">
                            <option value="">Select Lead Channel Source</option>
                        </select>
                        <button type="button" id="enqOpenLchShortcutBtn" class="erp-btn erp-btn-secondary ef-inline-shortcut-btn" aria-label="Open Lead Channel Master (LCH-01)" data-tip="Open CRM Lead Channel Master (LCH-01) — manage source &amp; return with draft intact">${ic("plus")}<span>LCH-01</span></button>
                    </div>
                </div>
                <label class="ef-field"><span>REFERENCE PERSON (IF APPLICABLE)</span><input id="enq_reference_person" maxlength="160" placeholder="Optional referrer name"></label>
                <label class="ef-field"><span>ENQUIRY RECEIVED BY (EMPLOYEE ID)</span>
                    <div class="ef-employee-picker" id="enqReceivedEmployeePicker">
                        <input type="search" id="enq_received_by_employee_search" autocomplete="off" placeholder="Search Employee ID / Code / Name..." aria-label="Search Received By Employee">
                        <div class="ef-employee-suggestions" id="enqReceivedEmployeeSuggestions" hidden></div>
                        <select id="enq_received_by_employee_id" class="ef-employee-native-select" aria-label="Received By Employee ID"><option value="">Select Employee</option></select>
                    </div>
                </label>
                <label class="ef-field"><span>ENQUIRY HANDLED BY (EMPLOYEE ID)</span>
                    <div class="ef-employee-picker" id="enqHandledEmployeePicker">
                        <input type="search" id="enq_handled_by_employee_search" autocomplete="off" placeholder="Search Employee ID / Code / Name..." aria-label="Search Handled By Employee">
                        <div class="ef-employee-suggestions" id="enqHandledEmployeeSuggestions" hidden></div>
                        <select id="enq_handled_by_employee_id" class="ef-employee-native-select" aria-label="Handled By Employee ID"><option value="">Select Employee</option></select>
                    </div>
                </label>
                <label class="ef-field"><span>DEPARTMENT (AUTO FROM EMPLOYEE)</span><input id="enq_assigned_department" maxlength="120" readonly placeholder="Auto-fetched from Employee Master"></label>
                <label class="ef-field"><span>ASSIGNED BRANCH (BRANCH MASTER)</span>
                    <select id="enq_assigned_branch_id">
                        <option value="">Select Branch</option>
                    </select>
                </label>
                <label class="ef-field ef-full"><span>SOURCE REMARKS</span><input id="enq_source_remarks" maxlength="500" placeholder="Additional source notes or tender reference"></label>
            </div>
        `;

        // TAB 4: CARGO / MATERIAL & RISK LIABILITY
        document.getElementById("enqBody_tab4").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>TYPE OF LOAD</span>
                    <select id="enq_load_type">
                        <option value="Full">Full</option>
                        <option value="Part">Part</option>
                        <option value="Semi">Semi</option>
                        <option value="ODC">ODC</option>
                    </select>
                </label>
                <label class="ef-field"><span>COMMODITY / MAAL NAME *</span><input id="enq_commodity_name" required maxlength="200" placeholder="e.g. HR Steel Coils / Industrial Resin"></label>
                <label class="ef-field"><span>QUANTITY (IN TONS)</span><input id="enq_total_quantity_tons" type="number" min="0" step="0.001" placeholder="e.g. 28"></label>
                <label class="ef-field"><span>MATERIAL NATURE</span>
                    <select id="enq_material_nature">
                        <option value="General">General</option>
                        <option value="Fragile">Fragile</option>
                        <option value="Hazardous">Hazardous</option>
                        <option value="Perishable">Perishable</option>
                        <option value="Bulk">Bulk</option>
                        <option value="Liquid">Liquid</option>
                        <option value="Other">Other</option>
                    </select>
                </label>
                <label class="ef-field"><span>MATERIAL PROPERTIES / PACKAGING</span>
                    <select id="enq_packaging_type">
                        <option value="Loose">Loose</option>
                        <option value="Bags">Bags</option>
                        <option value="Drums">Drums</option>
                        <option value="Pallets">Pallets</option>
                        <option value="Tanker">Tanker</option>
                        <option value="Boxes / Cartons">Boxes / Cartons</option>
                        <option value="Custom">Custom / Bundled</option>
                    </select>
                </label>
                <label class="ef-field"><span>LIQUID CARGO? (YES / NO)</span>
                    <select id="enq_is_liquid">
                        <option value="false">NO — Non-Liquid Cargo</option>
                        <option value="true">YES — Liquid Cargo</option>
                    </select>
                </label>
            </div>

            <!-- LIQUID CONDITIONAL PANEL -->
            <div id="enqLiquidBox" class="ef-conditional-box" hidden>
                <h4>LIQUID CARGO SPECIFICATIONS (TANKER / KL CAPACITY)</h4>
                <div class="ef-grid">
                    <label class="ef-field"><span>TANKER / DRUM SPECIFICATIONS</span><input id="enq_tanker_spec" maxlength="160" placeholder="e.g. SS 316 Insulated Tanker / 200L HDPE Drums"></label>
                    <label class="ef-field"><span>KL CAPACITY (KILOLITRES)</span><input id="enq_kl_capacity" type="number" min="0" step="0.01" placeholder="e.g. 24"></label>
                </div>
            </div>

            <!-- NON-LIQUID CONDITIONAL PANEL -->
            <div id="enqNonLiquidBox" class="ef-conditional-box">
                <h4>NON-LIQUID CARGO DIMENSIONS (HEIGHT × WIDTH × LENGTH) &amp; UNIT WEIGHT</h4>
                <div class="ef-grid ef-grid-5">
                    <label class="ef-field"><span>HEIGHT</span><input id="enq_cargo_height" type="number" min="0" step="0.01" placeholder="H"></label>
                    <label class="ef-field"><span>WIDTH</span><input id="enq_cargo_width" type="number" min="0" step="0.01" placeholder="W"></label>
                    <label class="ef-field"><span>LENGTH</span><input id="enq_cargo_length" type="number" min="0" step="0.01" placeholder="L"></label>
                    <label class="ef-field"><span>UNIT</span>
                        <select id="enq_dimension_unit"><option value="ft">ft</option><option value="m">m</option><option value="cm">cm</option></select>
                    </label>
                    <label class="ef-field"><span>WEIGHT PER UNIT (TON/KG)</span><input id="enq_weight_per_unit" type="number" min="0" step="0.001" placeholder="Weight/unit"></label>
                </div>
            </div>

            <h4 class="ef-sub-heading">INSURANCE, TOLL, PERMITS &amp; VEHICLE REQUIREMENTS</h4>
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>INSURANCE RESPONSIBILITY</span>
                    <select id="enq_transit_insurance_by">
                        <option value="Customer">Customer</option>
                        <option value="Our Company">Company</option>
                        <option value="Shared">Shared</option>
                    </select>
                </label>
                <label class="ef-field"><span>ROUTE TOLL &amp; TAXES</span>
                    <select id="enq_toll_border_tax_terms">
                        <option value="Included in Freight">Included</option>
                        <option value="Extra at Actuals">Extra at Actuals</option>
                        <option value="Customer">Customer</option>
                    </select>
                </label>
                <label class="ef-field"><span>SPECIAL VEHICLE DEMAND</span>
                    <select id="enq_special_vehicle_demand">
                        <option value="">Standard Open Truck</option>
                        <option>32ft MXL</option><option>32ft SXL</option><option>Container</option>
                        <option>Flatbed</option><option>Hydraulic</option><option>40ft High Bed Trailer</option><option>Tanker</option>
                    </select>
                </label>
                <label class="ef-field"><span>SPECIAL DOCUMENT / LICENSE FOR VEHICLE?</span>
                    <select id="enq_special_vehicle_permit_required">
                        <option value="false">No</option>
                        <option value="true">Yes</option>
                    </select>
                </label>
                <label class="ef-field" id="enqPermitDetailsWrap" hidden><span>VEHICLE PERMIT / LICENSE DETAILS</span><input id="enq_special_vehicle_permit_details" maxlength="200" placeholder="Specify state/ODC/hazardous permit"></label>
                <label class="ef-field"><span>SPECIAL DRIVER TRAINING / LICENSE REQUIRED?</span>
                    <select id="enq_special_driver_training_required">
                        <option value="false">No</option>
                        <option value="true">Yes (e.g. Hazmat)</option>
                    </select>
                </label>
                <label class="ef-field" id="enqDriverDetailsWrap" hidden><span>DRIVER TRAINING / LICENSE DETAILS</span><input id="enq_special_driver_training_details" maxlength="200" placeholder="e.g. Hazardous Goods Endorsement"></label>
            </div>

            <h4 class="ef-sub-heading">RISK &amp; DAMAGE TOLERANCE CLAUSE</h4>
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>FREE DAMAGE / SHORTAGE TOLERANCE LIMIT</span><input id="enq_damage_tolerance_limit" maxlength="120" placeholder="e.g. 0.5% Shortage / Moisture"></label>
                <label class="ef-field"><span>DAMAGE / PENALTY RATE BEYOND TOLERANCE</span><input id="enq_damage_penalty_rate" maxlength="120" placeholder="Rate beyond tolerance"></label>
                <label class="ef-field"><span>MAX LIABILITY CAP / REJECTION THRESHOLD</span><input id="enq_max_liability_cap" maxlength="120" placeholder="e.g. Invoice Value / ₹5,00,000"></label>
            </div>
        `;

        // TAB 5: FLEET, DISPATCH SCHEDULE & BILLING TERMS
        document.getElementById("enqBody_tab5").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>TOTAL EXPECTED GOODS VOLUME</span><input id="enq_total_expected_volume" maxlength="120" placeholder="e.g. 150 MT / Month"></label>
                <label class="ef-field"><span>EXPECTED NUMBER OF VEHICLES</span><input id="enq_expected_vehicle_count" type="number" min="1" step="1" placeholder="e.g. 2"></label>
                <label class="ef-field"><span>DISPATCH PATTERN</span>
                    <select id="enq_dispatch_pattern">
                        <option value="Single Bulk Dispatch">Single Bulk Dispatch</option>
                        <option value="Regular Periodic Schedule">Regular Periodic Schedule</option>
                        <option value="Staggered with Gap">Staggered with Gap</option>
                    </select>
                </label>
                <label class="ef-field"><span>GAP / FREQUENCY INPUT</span><input id="enq_dispatch_frequency_notes" maxlength="250" placeholder="e.g. 2 trucks every Monday &amp; Thursday"></label>
                <label class="ef-field"><span>RETURN LOAD ACCEPTED? (YES / NO)</span>
                    <select id="enq_return_load_allowed">
                        <option value="false">NO</option>
                        <option value="true">YES</option>
                    </select>
                </label>
                <label class="ef-field" id="enqReturnTatWrap" hidden><span>APPROX RETURN TURNAROUND TIME</span><input id="enq_return_turnaround_time" maxlength="120" placeholder="e.g. 7 Days Round Trip"></label>
                <label class="ef-field"><span>BILLING MILESTONE</span>
                    <select id="enq_billing_milestone">
                        <option value="On Loading">On Loading</option>
                        <option value="On POD Submission" selected>On POD</option>
                        <option value="Monthly Cycle">Monthly</option>
                    </select>
                </label>
                <label class="ef-field"><span>POD REQUIREMENT</span>
                    <select id="enq_pod_requirement">
                        <option value="Online / Digital POD">Online / Digital POD</option>
                        <option value="Offline Physical POD">Offline Physical POD</option>
                    </select>
                </label>
            </div>
        `;

        // TAB 6: MULTI-POINT LOADING & UNLOADING LOCATIONS
        document.getElementById("enqBody_tab6").innerHTML = `
            <div class="ef-repeater-header" style="margin-top:0;padding-top:0;border-top:0;">
                <div>
                    <h4>LOADING LOCATIONS (ORIGIN)</h4>
                    <p>Add one or more loading points with PIN auto-fetch, accessibility &amp; vehicle placement schedule</p>
                </div>
                <button type="button" id="enqAddLoadingBtn" class="erp-btn erp-btn-secondary">+ Add Loading Location</button>
            </div>
            <div id="enqLoadingList" class="ef-repeater-list"></div>

            <div class="ef-repeater-header">
                <div>
                    <h4>UNLOADING LOCATIONS (DESTINATION)</h4>
                    <p>Add one or more unloading points with PIN auto-fetch, E-Way Bill responsibility &amp; delivery deadline</p>
                </div>
                <button type="button" id="enqAddUnloadingBtn" class="erp-btn erp-btn-secondary">+ Add Unloading Location</button>
            </div>
            <div id="enqUnloadingList" class="ef-repeater-list"></div>
        `;

        // True JS Tab Switcher (strictly 1 active tab visible at a time; no scrolling anchor jumps)
        function switchTab(id) {
            activeTab = id;
            root.querySelectorAll("[data-enq-page]").forEach(p => {
                p.hidden = p.dataset.enqPage !== id;
            });
            root.querySelectorAll("[data-enq-tab]").forEach(b => {
                const isActive = b.dataset.enqTab === id;
                b.classList.toggle("active", isActive);
                b.setAttribute("aria-selected", isActive ? "true" : "false");
            });
            host.scrollTo?.(0, 0);
        }

        // Strict Customer Master (CST-01) Searchable Picker
        const pickerInput = document.getElementById("enq_customer_picker");
        const suggestBox = document.getElementById("enqCustomerSuggest");
        const custIdHidden = document.getElementById("enq_customer_id");
        const creditBanner = document.getElementById("enqCreditBanner");

        function updateCreditBanner(cust) {
            if (!cust) {
                creditBanner.className = "ef-credit-banner is-unselected";
                creditBanner.textContent = "Select a registered customer from Customer Master (CST-01) to view live Credit Status & Approval Indicator. Free-text customer entry is disabled.";
                return;
            }
            const cStatus = cust.customer_status || "Active";
            const blocked = String(cStatus).toLowerCase() === "blocked";
            creditBanner.className = "ef-credit-banner " + (blocked ? "is-blocked" : "is-approved");
            creditBanner.replaceChildren();
            const badge = el("strong", "", `CREDIT STATUS: ${cStatus.toUpperCase()} · ${cust.payment_terms || "Credit"} (${cust.credit_days ?? 0} Days)`);
            const details = el("span", "", `Sanctioned Limit: ${cust.default_currency === "USD" ? "$" : "₹"}${Number(cust.credit_limit || 0).toLocaleString("en-IN")} · KYC Verification: ${cust.overall_verification_status || "Pending"}`);
            creditBanner.append(badge, details);
        }

        function selectCustomer(c) {
            custIdHidden.value = String(c.customer_id);
            pickerInput.value = `${c.customer_code} · ${c.customer_name}`;
            document.getElementById("enq_customer_code").value = c.customer_code || "";
            document.getElementById("enq_customer_name").value = c.customer_name || "";
            document.getElementById("enq_customer_type").value = c.customer_type || "";
            document.getElementById("enq_contact_person").value = c.primary_contact_person || "";
            document.getElementById("enq_mobile").value = c.mobile_number || "";
            document.getElementById("enq_email").value = c.email_address || "";
            suggestBox.hidden = true;
            updateCreditBanner(c);
            refreshProgress();
        }

        function renderCustomerSuggestions(query) {
            const q = String(query || "").trim().toLowerCase();
            const matches = customersCatalog.filter(c =>
                !q || [c.customer_code, c.customer_name, c.trade_name, c.city, c.gstin_number].some(v => String(v || "").toLowerCase().includes(q))
            ).slice(0, 12);
            suggestBox.replaceChildren();
            if (!matches.length) {
                const empty = el("div", "ef-suggestion");
                empty.append(el("b", "", "No matching customer in CST-01"), el("small", "", "Use '+ Register New in CST-01' to onboard customer first."));
                suggestBox.append(empty);
            } else {
                matches.forEach(c => {
                    const btn = el("button", "ef-suggestion");
                    btn.type = "button";
                    btn.append(
                        el("b", "", `${c.customer_code} — ${c.customer_name}`),
                        el("small", "", `${c.customer_type || "Customer"} · ${c.city || ""} · ${c.payment_terms || "Credit"} (${c.credit_days ?? 0}d) · ${c.customer_status || "Active"}`)
                    );
                    btn.onclick = () => selectCustomer(c);
                    suggestBox.append(btn);
                });
            }
            suggestBox.hidden = false;
        }

        pickerInput.addEventListener("focus", () => {
            if (formMode !== "view") renderCustomerSuggestions(pickerInput.value);
        });
        pickerInput.addEventListener("input", () => {
            custIdHidden.value = "";
            document.getElementById("enq_customer_code").value = "";
            document.getElementById("enq_customer_name").value = "";
            document.getElementById("enq_customer_type").value = "";
            updateCreditBanner(null);
            renderCustomerSuggestions(pickerInput.value);
            refreshProgress();
        });
        document.addEventListener("click", e => {
            if (!e.target.closest?.("#enq_customer_picker, #enqCustomerSuggest")) suggestBox.hidden = true;
        });

        document.getElementById("enqOpenCstBtn").onclick = () => window.erpTcodeRouter?.open("CST-01");

        function syncAssignedDepartment(fallbackDept = "") {
            const deptInput = document.getElementById("enq_assigned_department");
            if (!deptInput) return;
            const handledId = Number(document.getElementById("enq_handled_by_employee_id")?.value || 0);
            const receivedId = Number(document.getElementById("enq_received_by_employee_id")?.value || 0);
            const primaryEmp = employeesCatalog.find(emp => Number(emp.employee_id) === handledId)
                || employeesCatalog.find(emp => Number(emp.employee_id) === receivedId);
            if (primaryEmp) {
                deptInput.value = primaryEmp.department || "";
            } else if (!handledId && !receivedId) {
                deptInput.value = fallbackDept || "";
            }
        }

        function populateAssignmentDropdowns(opts = {}) {
            const chSel = document.getElementById("enq_lead_channel_id");
            const recSel = document.getElementById("enq_received_by_employee_id");
            const hanSel = document.getElementById("enq_handled_by_employee_id");
            const brSel = document.getElementById("enq_assigned_branch_id");
            if (!chSel || !recSel || !hanSel || !brSel) return;

            const wantedChannelId = opts.selectedChannelId !== undefined ? String(opts.selectedChannelId || "") : chSel.value;
            const wantedRecId = opts.selectedReceivedById !== undefined ? String(opts.selectedReceivedById || "") : recSel.value;
            const wantedHanId = opts.selectedHandledById !== undefined ? String(opts.selectedHandledById || "") : hanSel.value;
            const activeBrId = window.erpBranch?.activeId?.() ? String(window.erpBranch.activeId()) : "";
            const defaultCatalogBrId = branchesCatalog.find(b => b.is_default)?.branch_id || branchesCatalog[0]?.branch_id || "";
            const fallbackBrId = editingEnquiryId ? "" : (activeBrId || (defaultCatalogBrId ? String(defaultCatalogBrId) : ""));
            const wantedBranchId = opts.selectedBranchId !== undefined
                ? String(opts.selectedBranchId || fallbackBrId)
                : (brSel.value || fallbackBrId);

            chSel.replaceChildren();
            chSel.append(new Option("Select Lead Channel Source", ""));
            channelsCatalog.forEach(ch => {
                const inactiveTag = String(ch.status || "Active").toLowerCase() !== "active" ? " [INACTIVE — HISTORICAL]" : "";
                const label = `${ch.channel_name} (${ch.lead_source_type || "Channel"} · ${ch.channel_code})${inactiveTag}`;
                chSel.append(new Option(label, String(ch.channel_id)));
            });
            if (wantedChannelId && Array.from(chSel.options).some(o => o.value === wantedChannelId)) {
                chSel.value = wantedChannelId;
            } else if (!wantedChannelId && opts.legacySourceLabel) {
                const matchedByName = channelsCatalog.find(c => String(c.channel_name || "").toLowerCase() === String(opts.legacySourceLabel).toLowerCase());
                if (matchedByName) chSel.value = String(matchedByName.channel_id);
            }

            [recSel, hanSel].forEach((sel, idx) => {
                const wantedId = idx === 0 ? wantedRecId : wantedHanId;
                sel.replaceChildren();
                sel.append(new Option(
                    employeesCatalog.length
                        ? (idx === 0 ? "Select Received By Employee" : "Select Handled By Employee")
                        : "No employees found — add employees in EMP-01",
                    ""
                ));
                employeesCatalog.forEach(emp => {
                    const isActive = String(emp.status || "Active").toLowerCase() === "active";
                    const isSavedSelection = String(emp.employee_id) === wantedId;
                    const inactiveTag = isActive ? "" : " [INACTIVE — HISTORICAL]";
                    const label = `${emp.employee_code} | ${emp.employee_name} | ${emp.department}${inactiveTag}`;
                    const option = new Option(label, String(emp.employee_id));
                    // Inactive employees remain visible for old enquiries, but cannot be newly assigned.
                    option.disabled = !isActive && !isSavedSelection;
                    sel.append(option);
                });
            });
            if (wantedRecId && Array.from(recSel.options).some(o => o.value === wantedRecId)) recSel.value = wantedRecId;
            if (wantedHanId && Array.from(hanSel.options).some(o => o.value === wantedHanId)) hanSel.value = wantedHanId;

            const bindEmployeePicker = (select, inputId, boxId, placeholder) => {
                const input = document.getElementById(inputId), box = document.getElementById(boxId);
                if (!input || !box) return;
                const syncLabel = () => {
                    const selected = select.selectedOptions?.[0];
                    input.value = select.value && selected ? selected.textContent.replace(/\s+\[INACTIVE — HISTORICAL\]$/, "") : "";
                };
                const renderMatches = () => {
                    const term = input.value.trim().toLowerCase();
                    box.replaceChildren();
                    if (!term) { box.hidden = true; return; }
                    const matches = employeesCatalog.filter(emp =>
                        [emp.employee_id, emp.employee_code, emp.employee_name, emp.department]
                            .some(value => String(value || "").toLowerCase().includes(term))
                    ).slice(0, 30);
                    matches.forEach(emp => {
                        const option = Array.from(select.options).find(o => o.value === String(emp.employee_id));
                        if (!option) return;
                        const button = document.createElement("button");
                        button.type = "button"; button.className = "ef-employee-suggestion";
                        button.textContent = option.textContent; button.disabled = option.disabled;
                        button.addEventListener("click", () => {
                            select.value = option.value;
                            input.value = option.textContent.replace(/\s+\[INACTIVE — HISTORICAL\]$/, "");
                            box.hidden = true;
                            select.dispatchEvent(new Event("change", { bubbles: true }));
                        });
                        box.append(button);
                    });
                    if (!matches.length) {
                        const empty = document.createElement("div");
                        empty.className = "ef-employee-no-match";
                        empty.textContent = "No matching employee in Employee Master";
                        box.append(empty);
                    }
                    box.hidden = false;
                };
                if (!input.dataset.employeeSearchBound) {
                    input.dataset.employeeSearchBound = "1";
                    input.addEventListener("input", renderMatches);
                    input.addEventListener("focus", renderMatches);
                    input.addEventListener("keydown", event => { if (event.key === "Escape") box.hidden = true; });
                    document.addEventListener("click", event => { if (!event.target.closest?.("#" + box.parentElement.id)) box.hidden = true; });
                    select.addEventListener("change", syncLabel);
                }
                input.placeholder = placeholder; syncLabel();
            };
            bindEmployeePicker(recSel, "enq_received_by_employee_search", "enqReceivedEmployeeSuggestions", "Search Employee ID / Code / Name...");
            bindEmployeePicker(hanSel, "enq_handled_by_employee_search", "enqHandledEmployeeSuggestions", "Search Employee ID / Code / Name...");

            brSel.replaceChildren();
            brSel.append(new Option("Select Assigned Branch", ""));
            branchesCatalog.forEach(br => {
                const label = br.display_label || `${br.branch_code || br.branch_id} | ${br.branch_name}`;
                brSel.append(new Option(label, String(br.branch_id)));
            });
            if (wantedBranchId && Array.from(brSel.options).some(o => o.value === wantedBranchId)) {
                brSel.value = wantedBranchId;
            } else if (!editingEnquiryId && branchesCatalog.length) {
                const headBr = branchesCatalog.find(b => b.is_default) || branchesCatalog[0];
                if (headBr) brSel.value = String(headBr.branch_id);
            }

            syncAssignedDepartment(opts.fallbackDept || "");
        }

        async function loadAssignmentLookups({ includeChannelId = 0, includeEmpIds = [], includeBranchId = 0, preserveSelection = true, overrides = null } = {}) {
            // EMP-01 is the single source of truth. Load the full company directory so
            // saved historical enquiries can still display inactive employees.
            const [chRes, empRes, brRes] = await Promise.all([
                api(`/api/lead-channels?status=Active&includeId=${Number(includeChannelId) || 0}`).catch(err => ({ channels: [], _error: err })),
                api("/api/employees?status=all").catch(err => ({ employees: [], _error: err })),
                api(`/api/crm/assignment-branches?includeId=${Number(includeBranchId) || 0}`).catch(err => ({ branches: [], _error: err }))
            ]);
            channelsCatalog = chRes.channels || [];
            employeesCatalog = Array.isArray(empRes.employees) ? empRes.employees : [];
            branchesCatalog = brRes.branches || [];

            if (empRes._error) {
                status(root, `EMPLOYEE MASTER LINK FAILED: ${empRes._error.message || "Unable to load employee directory"}`, "error");
            } else if (!employeesCatalog.length) {
                status(root, "NO EMPLOYEES FOUND IN EMPLOYEE MASTER (EMP-01). ADD EMPLOYEES THERE FIRST.", "error");
            }

            if (overrides) {
                populateAssignmentDropdowns(overrides);
            } else if (preserveSelection) {
                populateAssignmentDropdowns();
            } else {
                populateAssignmentDropdowns({});
            }
            refreshProgress();
        }

        document.getElementById("enq_handled_by_employee_id").addEventListener("change", () => {
            syncAssignedDepartment();
            refreshProgress();
        });
        document.getElementById("enq_received_by_employee_id").addEventListener("change", () => {
            syncAssignedDepartment();
            refreshProgress();
        });

        document.getElementById("enqOpenLchShortcutBtn").addEventListener("click", () => {
            if (formMode === "view" || isTabLocked("tab3")) return;
            const openLch = window.erpForms?.openLeadChannelMaster || ((opts) => window.erpLeadChannelModule?.({ api, cid, home, status: (m, isErr) => status(root, m, isErr ? "error" : "success"), ...opts }));
            openLch({
                returnLabel: "RETURN TO ENQUIRY",
                forceReload: true,
                onClose: async (savedChannelId) => {
                    window.erpWindowManager?.focus("ENQ-01");
                    await loadAssignmentLookups({
                        includeChannelId: savedChannelId || 0,
                        preserveSelection: true
                    });
                    if (savedChannelId) {
                        const chSel = document.getElementById("enq_lead_channel_id");
                        if (chSel) chSel.value = String(savedChannelId);
                        refreshProgress();
                        status(root, "LEAD CHANNEL LINKED — ENQUIRY DRAFT PRESERVED", "success");
                    }
                }
            });
        });

        const refreshTab3Catalogs = () => {
            if (!root.isConnected) return;
            loadAssignmentLookups({ preserveSelection: true });
        };
        document.addEventListener("erp:leadchannelschange", refreshTab3Catalogs);
        document.addEventListener("erp:employeeschange", refreshTab3Catalogs);
        document.addEventListener("erp:branchchange", refreshTab3Catalogs);

        // Conditional toggles: Liquid vs Non-Liquid, Permit, Driver Training, Return Load
        const liquidSel = document.getElementById("enq_is_liquid");
        const liquidBox = document.getElementById("enqLiquidBox");
        const nonLiquidBox = document.getElementById("enqNonLiquidBox");
        function syncCargoState() {
            const isLiq = liquidSel.value === "true";
            liquidBox.hidden = !isLiq;
            nonLiquidBox.hidden = isLiq;
        }
        liquidSel.addEventListener("change", () => { syncCargoState(); refreshProgress(); });

        const permitSel = document.getElementById("enq_special_vehicle_permit_required");
        const permitWrap = document.getElementById("enqPermitDetailsWrap");
        const driverSel = document.getElementById("enq_special_driver_training_required");
        const driverWrap = document.getElementById("enqDriverDetailsWrap");
        const returnSel = document.getElementById("enq_return_load_allowed");
        const returnWrap = document.getElementById("enqReturnTatWrap");

        function syncConditionals() {
            permitWrap.hidden = permitSel.value !== "true";
            driverWrap.hidden = driverSel.value !== "true";
            returnWrap.hidden = returnSel.value !== "true";
        }
        [permitSel, driverSel, returnSel].forEach(s => s.addEventListener("change", () => { syncConditionals(); refreshProgress(); }));

        // Repeatable Loading & Unloading Points with Live In-Place PIN Auto-Fetch
        function renderPoints(listData, containerId, kind) {
            const box = document.getElementById(containerId);
            box.replaceChildren();
            const tab6Frozen = formMode === "view" || isTabLocked("tab6");
            listData.forEach((pt, idx) => {
                const card = el("div", "ef-repeater-card");
                const head = el("div", "ef-repeater-card-head");
                head.append(el("strong", "", `${kind === "loading" ? "Loading" : "Unloading"} Location #${idx + 1}`));
                if (!tab6Frozen && listData.length > 1) {
                    const rm = el("button", "erp-btn erp-btn-ghost ef-btn-sm", "Remove");
                    rm.type = "button";
                    rm.dataset.tip = `Remove this ${kind} point`;
                    rm.onclick = () => {
                        listData.splice(idx, 1);
                        renderPoints(listData, containerId, kind);
                        refreshProgress();
                    };
                    head.append(rm);
                }

                const grid = el("div", "ef-grid ef-grid-4");
                const inputsMap = {};
                let pinHintEl = null;
                let pinSeq = 0;

                const triggerPinFetch = async (pinRaw) => {
                    const pin = String(pinRaw || "").replace(/\D/g, "").slice(0, 6);
                    pt.pinCode = pin;
                    if (inputsMap.pinCode) inputsMap.pinCode.value = pin;
                    pinSeq++;
                    const seq = pinSeq;
                    if (pin.length !== 6) {
                        if (pinHintEl) pinHintEl.textContent = "";
                        return;
                    }
                    if (pinHintEl) pinHintEl.textContent = "Checking PIN...";
                    try {
                        const res = window.erpLookupPincode ? await window.erpLookupPincode(pin) : { ok: false };
                        if (seq !== pinSeq) return;
                        if (res.ok) {
                            if (res.city) pt.city = res.city;
                            if (res.state) pt.state = res.state;
                            if (inputsMap.city) inputsMap.city.value = pt.city || "";
                            if (inputsMap.state) inputsMap.state.value = pt.state || "";
                            if (pinHintEl) pinHintEl.textContent = res.city ? `Found: ${res.city}, ${res.state}` : `State: ${res.state}`;
                            refreshProgress();
                        } else if (pinHintEl) {
                            pinHintEl.textContent = "PIN not found — enter manually";
                        }
                    } catch {
                        if (seq === pinSeq && pinHintEl) pinHintEl.textContent = "Lookup failed — enter manually";
                    }
                };

                const makeInp = (label, key, placeholder, type = "text", full = false) => {
                    const w = el("label", "ef-field" + (full ? " ef-full" : ""));
                    w.append(el("span", "", label));
                    const inp = el("input");
                    inp.type = type;
                    inp.value = pt[key] || "";
                    inp.placeholder = placeholder || "";
                    inp.disabled = tab6Frozen;
                    inputsMap[key] = inp;
                    inp.oninput = () => { pt[key] = inp.value; refreshProgress(); };
                    if (key === "pinCode") {
                        inp.maxLength = 6;
                        inp.oninput = () => {
                            pt.pinCode = inp.value.replace(/\D/g, "").slice(0, 6);
                            inp.value = pt.pinCode;
                            if (pt.pinCode.length === 6) triggerPinFetch(pt.pinCode);
                            else if (pinHintEl) pinHintEl.textContent = "";
                            refreshProgress();
                        };
                        pinHintEl = el("small", "ef-pin-hint");
                        w.append(inp, pinHintEl);
                    } else {
                        w.append(inp);
                    }
                    grid.append(w);
                };

                const makeSel = (label, key, options) => {
                    const w = el("label", "ef-field");
                    w.append(el("span", "", label));
                    const sel = el("select");
                    options.forEach(o => { const opt = document.createElement("option"); opt.value = o; opt.textContent = o; sel.append(opt); });
                    const normalized = normalizeResponsibility(pt[key]);
                    pt[key] = options.includes(normalized) ? normalized : options[0];
                    sel.value = pt[key];
                    sel.disabled = tab6Frozen;
                    sel.onchange = () => { pt[key] = sel.value; };
                    w.append(sel);
                    grid.append(w);
                };

                makeInp("PIN CODE *", "pinCode", "6-digit PIN");
                makeInp("CITY", "city", "City (auto-fetched)");
                makeInp("STATE", "state", "State (auto-fetched)");
                if (kind === "loading") {
                    makeSel("LOADING RESPONSIBILITY", "loadingResponsibility", ["Customer", "Company", "Extra Labor"]);
                    makeInp("LOADING ACCESSIBILITY", "accessibility", "e.g. 24x7 Crane / 10-Whl Entry");
                    makeInp("APPROX LOADING TIME (HRS)", "approxHours", "e.g. 3", "number");
                    makeInp("REQUIRED VEHICLE PLACEMENT DATE & TIME", "placementDateTime", "", "datetime-local");
                } else {
                    makeSel("UNLOADING RESPONSIBILITY", "unloadingResponsibility", ["Customer", "Company", "Extra Labor"]);
                    makeInp("UNLOADING ACCESSIBILITY", "accessibility", "e.g. Night Entry / Forklift");
                    makeInp("APPROX UNLOADING TIME (HRS)", "approxHours", "e.g. 4", "number");
                    makeInp("EXPECTED UNLOADING / DELIVERY DEADLINE", "deliveryDeadline", "", "datetime-local");
                    makeSel("E-WAY BILL RESPONSIBILITY", "ewayBillResponsibility", ["Customer", "Company", "Both"]);
                }
                makeInp("LANDMARK / ADDRESS NAME", "addressLandmark", "Factory gate, industrial estate & landmark", "text", true);

                card.append(head, grid);
                box.append(card);
            });
        }

        document.getElementById("enqAddLoadingBtn").onclick = () => {
            if (formMode === "view" || isTabLocked("tab6")) return;
            loadingPoints.push(defaultLoadingPoint());
            renderPoints(loadingPoints, "enqLoadingList", "loading");
            refreshProgress();
        };
        document.getElementById("enqAddUnloadingBtn").onclick = () => {
            if (formMode === "view" || isTabLocked("tab6")) return;
            unloadingPoints.push(defaultUnloadingPoint());
            renderPoints(unloadingPoints, "enqUnloadingList", "unloading");
            refreshProgress();
        };

        function applyTabLock(tabId) {
            const page = root.querySelector(`[data-enq-page="${tabId}"]`);
            if (!page) return;
            const locked = isTabLocked(tabId);
            const ro = formMode === "view";
            const info = tabVerifications[tabId] || { verified: false, verifiedBy: "", verifiedAt: "" };
            const body = document.getElementById("enqBody_" + tabId);
            if (body) {
                body.querySelectorAll("input, select, textarea, button").forEach(ctrl => {
                    ctrl.disabled = ro || locked;
                });
            }
            page.classList.toggle("is-tab-locked", locked);
            const cb = document.getElementById("enqVerify_" + tabId);
            if (cb) {
                cb.checked = locked;
                cb.disabled = ro || locked;
            }
            const badge = document.getElementById("enqLockBadge_" + tabId);
            if (badge) {
                badge.hidden = !locked;
                if (locked) {
                    const who = info.verifiedBy || getUserStamp().label;
                    const when = fmtShortStamp(info.verifiedAt);
                    badge.textContent = `🔒 LOCKED · Verified by ${who}${when ? " · " + when : ""}`;
                } else {
                    badge.textContent = "";
                }
            }
            const unlockBtn = document.getElementById("enqUnlock_" + tabId);
            if (unlockBtn) unlockBtn.hidden = ro || !locked;
            if (tabId === "tab6") {
                const addL = document.getElementById("enqAddLoadingBtn");
                const addU = document.getElementById("enqAddUnloadingBtn");
                if (addL) addL.hidden = ro || locked;
                if (addU) addU.hidden = ro || locked;
                renderPoints(loadingPoints, "enqLoadingList", "loading");
                renderPoints(unloadingPoints, "enqUnloadingList", "unloading");
            }
        }

        function refreshProgress() {
            let totalAll = 0, filledAll = 0;
            TABS.forEach(t => {
                const body = document.getElementById("enqBody_" + t.id);
                const pill = root.querySelector(`[data-enq-pill="${t.id}"]`);
                if (t.id === "tab6") {
                    if (pill) {
                        pill.textContent = `${loadingPoints.length} Load · ${unloadingPoints.length} Unload`;
                        const ok = loadingPoints.every(p => /^\d{6}$/.test(p.pinCode)) && unloadingPoints.every(p => /^\d{6}$/.test(p.pinCode));
                        pill.classList.toggle("is-complete", ok);
                    }
                    totalAll += loadingPoints.length + unloadingPoints.length;
                    filledAll += loadingPoints.filter(p => /^\d{6}$/.test(p.pinCode)).length + unloadingPoints.filter(p => /^\d{6}$/.test(p.pinCode)).length;
                } else {
                    const fields = Array.from(body.querySelectorAll("input, select, textarea"))
                        .filter(f => !f.closest("[hidden]:not([data-enq-page])") && f.type !== "hidden" && f.type !== "button" && f.type !== "checkbox");
                    const filled = fields.filter(f => String(f.value || "").trim() !== "").length;
                    totalAll += fields.length;
                    filledAll += filled;
                    if (pill) {
                        if (t.id === "tab2") {
                            pill.textContent = custIdHidden.value ? "Customer Linked ✓" : "Select Customer";
                            pill.classList.toggle("is-complete", Boolean(custIdHidden.value));
                        } else {
                            pill.textContent = `${filled} / ${fields.length} Filled`;
                            pill.classList.toggle("is-complete", fields.length > 0 && filled === fields.length);
                        }
                    }
                }
                const dot = root.querySelector(`[data-enq-verified-dot="${t.id}"]`);
                if (dot) dot.hidden = !isTabLocked(t.id);
            });
            const pct = totalAll ? Math.round((filledAll / totalAll) * 100) : 0;
            const verifiedCount = TABS.filter(t => isTabLocked(t.id)).length;
            document.getElementById("enqOverallFill").style.width = pct + "%";
            document.getElementById("enqOverallPercent").textContent = pct + "%";
            document.getElementById("enqOverallCounts").textContent = `${filledAll} / ${totalAll} Filled · ${verifiedCount}/6 Tabs Verified & Locked`;
            document.getElementById("enqProgressTrack").setAttribute("aria-valuenow", String(pct));
            document.getElementById("enqFormProgress").classList.toggle("is-complete", totalAll > 0 && filledAll === totalAll);
        }

        document.getElementById("enqForm").addEventListener("input", refreshProgress);
        document.getElementById("enqForm").addEventListener("change", refreshProgress);

        function showRegisterView() {
            regView.hidden = false;
            formView.hidden = true;
            if (companyCtx) companyCtx.hidden = false;
            editingEnquiryId = null;
            editingSnapshot = null;
        }

        function setFormMode(mode) {
            formMode = mode;
            const ro = mode === "view";
            document.getElementById("enqFormModeTitle").textContent = mode === "new" ? "NEW ENQUIRY" : mode === "edit" ? "EDIT ENQUIRY" : "VIEW ENQUIRY";
            document.getElementById("enqSaveBtn").hidden = ro;
            window.erpSetBtn?.(document.getElementById("enqSaveBtn"), "save", mode === "new" ? "SAVE" : "UPDATE", mode === "new" ? "Save new Enquiry" : "Save Enquiry changes");
            document.getElementById("enqResetBtn").hidden = ro;
            window.erpSetBtn?.(document.getElementById("enqCancelBtn"), ro ? "back" : "cancel", "", ro ? "Back to Enquiry Register" : "Cancel & return to Enquiry Register");
            TABS.forEach(t => applyTabLock(t.id));
        }

        function applyEnquiryData(e) {
            const setVal = (id, v) => { const n = document.getElementById(id); if (n) n.value = v ?? ""; };
            const now = new Date();
            setVal("enq_enquiry_number", e.enquiry_number || "");
            document.getElementById("enqNumberBadge").textContent = e.enquiry_number || "AUTO ON SAVE";
            setVal("enq_enquiry_date", e.enquiry_date ? String(e.enquiry_date).slice(0, 10) : now.toISOString().slice(0, 10));
            setVal("enq_enquiry_time", e.enquiry_time || now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }));
            setVal("enq_enquiry_status", e.enquiry_status || "Open");

            if (e.customer_id) {
                custIdHidden.value = String(e.customer_id);
                pickerInput.value = `${e.customer_code || ("CUST-" + e.customer_id)} · ${e.customer_name || ""}`;
                setVal("enq_customer_code", e.customer_code || "");
                setVal("enq_customer_name", e.customer_name || "");
                setVal("enq_customer_type", e.customer_type || "");
                setVal("enq_contact_person", e.contact_person || "");
                setVal("enq_mobile", e.mobile || "");
                setVal("enq_email", e.email || "");
                const matched = customersCatalog.find(c => c.customer_id === Number(e.customer_id));
                updateCreditBanner(matched || e.credit_status_snapshot || null);
            } else {
                custIdHidden.value = "";
                pickerInput.value = "";
                setVal("enq_customer_code", "");
                setVal("enq_customer_name", "");
                setVal("enq_customer_type", "");
                setVal("enq_contact_person", "");
                setVal("enq_mobile", "");
                setVal("enq_email", "");
                updateCreditBanner(null);
            }

            const tab3Selection = {
                selectedChannelId: e.lead_channel_id ? String(e.lead_channel_id) : "",
                selectedReceivedById: e.received_by_employee_id ? String(e.received_by_employee_id) : "",
                selectedHandledById: e.handled_by_employee_id ? String(e.handled_by_employee_id) : "",
                selectedBranchId: e.assigned_branch_id ? String(e.assigned_branch_id) : "",
                legacySourceLabel: e.enquiry_source || e.lead_channel_name || "",
                fallbackDept: e.assigned_department || ""
            };
            populateAssignmentDropdowns(tab3Selection);
            setVal("enq_reference_person", e.reference_person || "");
            setVal("enq_source_remarks", e.source_remarks || "");

            setVal("enq_load_type", normalizeLoadType(e.load_type));
            setVal("enq_commodity_name", e.commodity_name || "");
            setVal("enq_total_quantity_tons", e.total_quantity_tons ?? "");
            setVal("enq_material_nature", e.material_nature || "General");
            setVal("enq_packaging_type", e.packaging_type || "Loose");
            setVal("enq_is_liquid", e.is_liquid ? "true" : "false");
            setVal("enq_tanker_spec", e.tanker_spec || "");
            setVal("enq_kl_capacity", e.kl_capacity ?? "");
            setVal("enq_cargo_length", e.cargo_length ?? "");
            setVal("enq_cargo_width", e.cargo_width ?? "");
            setVal("enq_cargo_height", e.cargo_height ?? "");
            setVal("enq_dimension_unit", e.dimension_unit || "ft");
            setVal("enq_weight_per_unit", e.weight_per_unit ?? "");

            setVal("enq_transit_insurance_by", e.transit_insurance_by || "Customer");
            setVal("enq_toll_border_tax_terms", e.toll_border_tax_terms || "Included in Freight");
            setVal("enq_special_vehicle_demand", e.special_vehicle_demand || "");
            setVal("enq_special_vehicle_permit_required", e.special_vehicle_permit_required ? "true" : "false");
            setVal("enq_special_vehicle_permit_details", e.special_vehicle_permit_details || "");
            setVal("enq_special_driver_training_required", e.special_driver_training_required ? "true" : "false");
            setVal("enq_special_driver_training_details", e.special_driver_training_details || "");
            setVal("enq_damage_tolerance_limit", e.damage_tolerance_limit || "");
            setVal("enq_damage_penalty_rate", e.damage_penalty_rate || "");
            setVal("enq_max_liability_cap", e.max_liability_cap || "");

            setVal("enq_total_expected_volume", e.total_expected_volume || "");
            setVal("enq_expected_vehicle_count", e.expected_vehicle_count ?? "");
            setVal("enq_dispatch_pattern", normalizeDispatchPattern(e.dispatch_pattern));
            setVal("enq_dispatch_frequency_notes", e.dispatch_frequency_notes || "");
            setVal("enq_return_load_allowed", e.return_load_allowed ? "true" : "false");
            setVal("enq_return_turnaround_time", e.return_turnaround_time || "");
            setVal("enq_billing_milestone", e.billing_milestone || "On POD Submission");
            setVal("enq_pod_requirement", normalizePodReq(e.pod_requirement));

            loadingPoints = Array.isArray(e.loading_points) && e.loading_points.length ? JSON.parse(JSON.stringify(e.loading_points)) : [defaultLoadingPoint()];
            unloadingPoints = Array.isArray(e.unloading_points) && e.unloading_points.length ? JSON.parse(JSON.stringify(e.unloading_points)) : [defaultUnloadingPoint()];

            tabVerifications = e.enquiry_id
                ? loadSavedTabVerify(cid(), e.enquiry_id)
                : emptyTabLockMap();

            syncCargoState();
            syncConditionals();
            TABS.forEach(t => applyTabLock(t.id));
            refreshProgress();
        }

        function collectPayload() {
            const g = id => (document.getElementById(id)?.value || "").trim();
            return {
                enquiry_id: editingEnquiryId || undefined,
                enquiry_time: g("enq_enquiry_time"),
                enquiry_status: g("enq_enquiry_status") || "Open",
                customer_id: custIdHidden.value ? Number(custIdHidden.value) : null,
                contact_person: g("enq_contact_person"),
                mobile: g("enq_mobile"),
                email: g("enq_email"),
                lead_channel_id: g("enq_lead_channel_id") ? Number(g("enq_lead_channel_id")) : null,
                enquiry_source: (() => {
                    const sel = document.getElementById("enq_lead_channel_id");
                    const opt = sel?.selectedOptions?.[0];
                    const ch = channelsCatalog.find(c => String(c.channel_id) === String(sel?.value || ""));
                    return ch?.channel_name || (sel?.value ? opt?.textContent || "" : "");
                })(),
                reference_person: g("enq_reference_person"),
                source_remarks: g("enq_source_remarks"),
                received_by_employee_id: g("enq_received_by_employee_id") ? Number(g("enq_received_by_employee_id")) : null,
                handled_by_employee_id: g("enq_handled_by_employee_id") ? Number(g("enq_handled_by_employee_id")) : null,
                assigned_branch_id: g("enq_assigned_branch_id") ? Number(g("enq_assigned_branch_id")) : null,
                assigned_department: g("enq_assigned_department"),
                load_type: g("enq_load_type"),
                commodity_name: g("enq_commodity_name"),
                total_quantity_tons: g("enq_total_quantity_tons") === "" ? null : Number(g("enq_total_quantity_tons")),
                material_nature: g("enq_material_nature"),
                packaging_type: g("enq_packaging_type"),
                is_liquid: g("enq_is_liquid") === "true",
                tanker_spec: g("enq_tanker_spec"),
                kl_capacity: g("enq_kl_capacity") === "" ? null : Number(g("enq_kl_capacity")),
                cargo_length: g("enq_cargo_length") === "" ? null : Number(g("enq_cargo_length")),
                cargo_width: g("enq_cargo_width") === "" ? null : Number(g("enq_cargo_width")),
                cargo_height: g("enq_cargo_height") === "" ? null : Number(g("enq_cargo_height")),
                dimension_unit: g("enq_dimension_unit") || "ft",
                weight_per_unit: g("enq_weight_per_unit") === "" ? null : Number(g("enq_weight_per_unit")),
                transit_insurance_by: g("enq_transit_insurance_by"),
                toll_border_tax_terms: g("enq_toll_border_tax_terms"),
                special_vehicle_demand: g("enq_special_vehicle_demand"),
                special_vehicle_permit_required: g("enq_special_vehicle_permit_required") === "true",
                special_vehicle_permit_details: g("enq_special_vehicle_permit_details"),
                special_driver_training_required: g("enq_special_driver_training_required") === "true",
                special_driver_training_details: g("enq_special_driver_training_details"),
                damage_tolerance_limit: g("enq_damage_tolerance_limit"),
                damage_penalty_rate: g("enq_damage_penalty_rate"),
                max_liability_cap: g("enq_max_liability_cap"),
                total_expected_volume: g("enq_total_expected_volume"),
                expected_vehicle_count: g("enq_expected_vehicle_count") === "" ? null : Number(g("enq_expected_vehicle_count")),
                dispatch_pattern: g("enq_dispatch_pattern"),
                dispatch_frequency_notes: g("enq_dispatch_frequency_notes"),
                return_load_allowed: g("enq_return_load_allowed") === "true",
                return_turnaround_time: g("enq_return_turnaround_time"),
                billing_milestone: g("enq_billing_milestone"),
                pod_requirement: g("enq_pod_requirement"),
                loading_points: loadingPoints,
                unloading_points: unloadingPoints
            };
        }

        async function openNewEnquiry() {
            regView.hidden = true;
            formView.hidden = false;
            if (companyCtx) companyCtx.hidden = true;
            editingEnquiryId = null;
            editingSnapshot = null;
            await loadAssignmentLookups({ preserveSelection: false });
            applyEnquiryData({});
            setFormMode("new");
            switchTab("tab1");
            status(root, "NEW ENQUIRY ENTRY (ENQ-01)");
        }

        async function openEnquiry(id, mode = "edit") {
            try {
                const res = await api("/api/enq/enquiries/" + id);
                const e = res.enquiry;
                editingEnquiryId = e.enquiry_id;
                editingSnapshot = JSON.parse(JSON.stringify(e));
                await loadAssignmentLookups({
                    includeChannelId: e.lead_channel_id || 0,
                    includeEmpIds: [e.received_by_employee_id, e.handled_by_employee_id],
                    includeBranchId: e.assigned_branch_id || 0,
                    preserveSelection: false
                });
                regView.hidden = true;
                formView.hidden = false;
                if (companyCtx) companyCtx.hidden = true;
                applyEnquiryData(e);
                setFormMode(mode);
                switchTab("tab1");
                status(root, `${e.enquiry_number} LOADED`, "success");
            } catch (err) {
                status(root, err.message, "error");
            }
        }

        function renderRegister() {
            const q = document.getElementById("enqSearchInput").value.trim().toLowerCase();
            const st = document.getElementById("enqStatusFilter").value.trim().toLowerCase();
            const filtered = enquiriesList.filter(e => {
                if (st && String(e.enquiry_status || "").toLowerCase() !== st) return false;
                if (!q) return true;
                return [
                    e.enquiry_number,
                    e.customer_name,
                    e.customer_code,
                    e.commodity_name,
                    e.load_type,
                    e.lead_channel_name,
                    e.enquiry_source,
                    e.handled_by_employee_name,
                    e.assigned_branch_name,
                    e.assigned_branch_code,
                    e.assigned_branch
                ].some(v => String(v || "").toLowerCase().includes(q));
            });

            document.getElementById("enqTotalCountPill").textContent = `${filtered.length} Enquiries`;
            const tbody = document.getElementById("enqRegisterRows");
            tbody.replaceChildren();
            if (!filtered.length) {
                const tr = el("tr");
                const td = el("td", "", "NO ENQUIRIES FOUND. CLICK '+ NEW ENQUIRY' TO CREATE ONE.");
                td.colSpan = 9;
                tr.append(td);
                tbody.append(tr);
                return;
            }

            filtered.forEach(e => {
                const tr = el("tr", "ef-branch-row");
                const firstLoad = Array.isArray(e.loading_points) && e.loading_points[0] ? e.loading_points[0] : {};
                const firstUnload = Array.isArray(e.unloading_points) && e.unloading_points[0] ? e.unloading_points[0] : {};
                const origin = [firstLoad.city || e.from_city, firstLoad.pinCode || e.from_pincode].filter(Boolean).join(" ") || "—";
                const dest = [firstUnload.city || e.to_city, firstUnload.pinCode || e.to_pincode].filter(Boolean).join(" ") || "—";
                const routeText = `${origin} → ${dest}` + ((e.loading_points?.length > 1 || e.unloading_points?.length > 1) ? ` (+${Math.max(0, (e.loading_points?.length || 1) - 1)}/${Math.max(0, (e.unloading_points?.length || 1) - 1)})` : "");

                const brTd = el("td");
                const brText = e.assigned_branch_name ? (e.assigned_branch_code ? `${e.assigned_branch_code} · ${e.assigned_branch_name}` : e.assigned_branch_name) : (e.assigned_branch || "Head Office");
                const brPill = el("span", "ef-branch-pill", brText);
                if (e.assigned_branch_name && e.assigned_branch_code) brPill.title = `${e.assigned_branch_code} · ${e.assigned_branch_name}`;
                brTd.append(brPill);

                const stTd = el("td");
                stTd.append(el("span", "ef-status-badge is-" + String(e.enquiry_status || "Open").toLowerCase(), e.enquiry_status || "Open"));

                tr.append(
                    el("td", "ef-mono", e.enquiry_number || ("ENQ-" + e.enquiry_id)),
                    el("td", "", fmtDateTime(e.enquiry_datetime) || `${e.enquiry_date || ""} ${e.enquiry_time || ""}`),
                    el("td", "ef-strong-cell", `${e.customer_code ? e.customer_code + " · " : ""}${e.customer_name || ""}`),
                    brTd,
                    el("td", "", routeText),
                    el("td", "", `${e.commodity_name || "—"}${e.total_quantity_tons ? " (" + e.total_quantity_tons + " T)" : ""}`),
                    el("td", "", `${normalizeLoadType(e.load_type)}${e.special_vehicle_demand ? " · " + e.special_vehicle_demand : ""}`),
                    stTd
                );

                const actTd = el("td", "ef-branch-actions");
                const viewBtn = el("button", "erp-mini-icon-btn");
                viewBtn.type = "button";
                viewBtn.dataset.enqAction = "view";
                window.erpSetBtn?.(viewBtn, "eye", "", "View enquiry summary (Read-Only)");
                viewBtn.onclick = () => openEnquiry(e.enquiry_id, "view");
                const editBtn = el("button", "erp-mini-icon-btn");
                editBtn.type = "button";
                editBtn.dataset.enqAction = "edit";
                window.erpSetBtn?.(editBtn, "edit", "", "Edit enquiry cargo, fleet & route details");
                editBtn.onclick = () => openEnquiry(e.enquiry_id, "edit");
                actTd.append(viewBtn, editBtn);
                tr.append(actTd);

                tr.addEventListener("click", ev => {
                    if (ev.target.closest("button")) return;
                    openEnquiry(e.enquiry_id, "edit");
                });
                tbody.append(tr);
            });
        }

        async function loadAll(preserveMsg = false) {
            try {
                const [enqData, cstData] = await Promise.all([
                    api("/api/enq/enquiries"),
                    api("/api/cst/customers")
                ]);
                enquiriesList = enqData.enquiries || [];
                customersCatalog = cstData.customers || [];
                renderRegister();
                if (!preserveMsg) status(root, `LOADED ${enquiriesList.length} ENQUIRY RECORDS`, "success");
            } catch (err) {
                status(root, err.message, "error");
            }
        }

        document.getElementById("enqForm").onsubmit = async ev => {
            ev.preventDefault();
            if (formMode === "view") return;
            const payload = collectPayload();
            if (!payload.customer_id) {
                switchTab("tab2");
                pickerInput.focus();
                status(root, "SELECT A REGISTERED CUSTOMER FROM CUSTOMER MASTER (CST-01)", "error");
                return;
            }
            if (!payload.lead_channel_id && !payload.enquiry_source) {
                switchTab("tab3");
                document.getElementById("enq_lead_channel_id")?.focus();
                status(root, "SELECT AN ENQUIRY SOURCE FROM CRM LEAD CHANNEL MASTER (LCH-01)", "error");
                return;
            }
            if (!payload.commodity_name) {
                switchTab("tab4");
                document.getElementById("enq_commodity_name").focus();
                status(root, "COMMODITY / MAAL NAME IS REQUIRED", "error");
                return;
            }
            for (let i = 0; i < loadingPoints.length; i++) {
                if (!/^\d{6}$/.test(loadingPoints[i].pinCode)) {
                    switchTab("tab6");
                    status(root, `VALID 6-DIGIT PIN CODE REQUIRED FOR LOADING LOCATION #${i + 1}`, "error");
                    return;
                }
            }
            for (let i = 0; i < unloadingPoints.length; i++) {
                if (!/^\d{6}$/.test(unloadingPoints[i].pinCode)) {
                    switchTab("tab6");
                    status(root, `VALID 6-DIGIT PIN CODE REQUIRED FOR UNLOADING LOCATION #${i + 1}`, "error");
                    return;
                }
            }

            const saveBtn = document.getElementById("enqSaveBtn");
            saveBtn.disabled = true;
            try {
                const res = await api("/api/enq/enquiries/save", payload);
                editingEnquiryId = res.enquiry.enquiry_id;
                saveTabVerify(cid(), editingEnquiryId, tabVerifications);
                editingSnapshot = JSON.parse(JSON.stringify(res.enquiry));
                await loadAssignmentLookups({
                    includeChannelId: res.enquiry.lead_channel_id || 0,
                    includeEmpIds: [res.enquiry.received_by_employee_id, res.enquiry.handled_by_employee_id],
                    includeBranchId: res.enquiry.assigned_branch_id || 0,
                    preserveSelection: false
                });
                applyEnquiryData(res.enquiry);
                setFormMode("edit");
                status(root, `ENQUIRY SAVED: ${res.enquiry.enquiry_number}`, "success");
                await loadAll(true);
            } catch (err) {
                status(root, err.message, "error");
            } finally {
                saveBtn.disabled = false;
            }
        };

        document.getElementById("enqCreateBtn").onclick = openNewEnquiry;
        document.getElementById("enqNewTopBtn").onclick = openNewEnquiry;
        document.getElementById("enqRegisterTabBtn").onclick = showRegisterView;
        document.getElementById("enqCancelBtn").onclick = showRegisterView;
        document.getElementById("enqResetBtn").onclick = () => {
            if (editingSnapshot) applyEnquiryData(editingSnapshot);
            else openNewEnquiry();
            status(root, editingSnapshot ? "RESTORED SAVED ENQUIRY" : "FORM RESET");
        };
        document.getElementById("enqRefreshBtn").onclick = () => loadAll();
        document.getElementById("enqSearchInput").addEventListener("input", renderRegister);
        document.getElementById("enqStatusFilter").addEventListener("change", renderRegister);

        if (restoreState && restoreState.draft) {
            (async () => {
                await loadAll(true);
                const draft = { ...restoreState.draft };
                if (restoreState.savedChannelId) draft.lead_channel_id = restoreState.savedChannelId;
                const matchedCust = customersCatalog.find(c => Number(c.customer_id) === Number(draft.customer_id));
                if (matchedCust) {
                    draft.customer_code = matchedCust.customer_code;
                    draft.customer_name = matchedCust.customer_name;
                    draft.customer_type = matchedCust.customer_type;
                }
                editingEnquiryId = restoreState.editingEnquiryId || null;
                editingSnapshot = restoreState.editingSnapshot || null;
                await loadAssignmentLookups({
                    includeChannelId: draft.lead_channel_id || 0,
                    includeEmpIds: [draft.received_by_employee_id, draft.handled_by_employee_id],
                    includeBranchId: draft.assigned_branch_id || 0,
                    preserveSelection: false
                });
                regView.hidden = true;
                formView.hidden = false;
                if (companyCtx) companyCtx.hidden = true;
                applyEnquiryData(draft);
                if (restoreState.tabVerifications) {
                    tabVerifications = restoreState.tabVerifications;
                    TABS.forEach(t => applyTabLock(t.id));
                }
                setFormMode(restoreState.formMode || (editingEnquiryId ? "edit" : "new"));
                switchTab(restoreState.activeTab || "tab3");
                refreshProgress();
                status(root, restoreState.savedChannelId ? "RETURNED FROM LEAD CHANNEL MASTER — SOURCE SELECTED" : "RETURNED TO ENQUIRY DRAFT", "success");
            })();
        } else {
            showRegisterView();
            loadAll();
        }
    };
})();
