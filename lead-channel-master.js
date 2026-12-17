"use strict";
(() => {
    const LCH_TABS = [
        { id: "tab1", badge: "01", title: "Basic & Provider Details", subtitle: "Channel identity, source type, provider/vendor & contact metadata" },
        { id: "tab2", badge: "02", title: "Target, Budget & Planning", subtitle: "Audience, budget/payment terms & expected enquiry/conversation plan" },
        { id: "tab3", badge: "03", title: "Ownership, Docs & Audit", subtitle: "Employee Master & Branch ownership, contract/invoice docs & audit trail" },
        { id: "tab4", badge: "04", title: "Monthly Planning History", subtitle: "Multi-month non-overwriting budget & expected lead history records" }
    ];

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    function fmtDateTime(val) {
        if (!val) return "—";
        const dt = new Date(val);
        if (Number.isNaN(dt.getTime())) return String(val);
        return dt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    }

    function currentYearMonth() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    }

    window.erpLeadChannelModule = function openLeadChannelModule({ api, cid, home, status, onClose, returnLabel, initialMode }) {
        const host = window.erpWinMount
            ? window.erpWinMount("LCH-01", { title: "LEAD CHANNEL MASTER", tcode: "LCH-01", module: "CRM", fresh: true })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        const ic = k => window.erpIcons?.[k] || "";
        host.innerHTML = `
        <section class="ef-window ef-saas-module" id="efLeadChannelMaster" data-resource-code="CRM_LEAD_CHANNEL" data-form-code="LCH-01" data-screen-code="LCH-01">
            <div class="ef-header ef-saas-header">
                <div class="ef-header-left">
                    <span class="ef-form-id-badge">FORM ID: LCH-01</span>
                    <div>
                        <h3>CRM · LEAD CHANNEL MASTER</h3>
                        <p>Manage enquiry sources, providers, monthly budgets, lead targets &amp; planning history</p>
                    </div>
                </div>
                <div class="ef-header-actions">
                    <button type="button" class="erp-btn erp-btn-primary" id="lchAddBtn" data-security-resource="CRM_LEAD_CHANNEL" data-security-action="ENTRY">+ ADD LEAD CHANNEL</button>
                    <button type="button" class="erp-btn ef-icon-btn ef-icon-btn--nav" id="lchBackBtn" data-tip="${returnLabel || "Back to CRM"}" title="${returnLabel || "Back to CRM"}"><span class="ef-btn-ic">${ic("back")}</span><span class="ef-btn-lbl">${returnLabel ? "RETURN" : "BACK"}</span></button>
                </div>
            </div>

            <div data-status class="ef-status ef-module-status-bar"></div>
            <div class="ef-register-view" id="lchRegisterView">
                <div class="ef-filter-bar">
                    <input type="search" id="lchSearchInput" placeholder="Search Channel Code (STD: LCH-2026-0001), Name, Type, Provider, Campaign, Branch, Employee...">
                    <select id="lchStatusFilter" aria-label="Channel status filter">
                        <option value="all">All Statuses</option>
                        <option value="Active">Active Only</option>
                        <option value="Inactive">Inactive Only</option>
                    </select>
                    <button type="button" class="erp-btn erp-btn-secondary" id="lchRefreshBtn">REFRESH</button>
                </div>
                <div id="lchSummaryBar" class="ef-summary-strip"></div>
                <div class="ef-table-wrap">
                    <table class="ef-saas-table">
                        <thead>
                            <tr>
                                <th>CHANNEL CODE</th>
                                <th>CHANNEL NAME</th>
                                <th>SOURCE TYPE</th>
                                <th>PROVIDER / CAMPAIGN</th>
                                <th>BUDGET &amp; PAYMENT</th>
                                <th>EXPECTED PLAN</th>
                                <th>RESPONSIBLE OWNER</th>
                                <th>BRANCH</th>
                                <th>STATUS</th>
                                <th>ACTIONS</th>
                            </tr>
                        </thead>
                        <tbody id="lchRegisterBody"></tbody>
                    </table>
                </div>
            </div>

            <div class="ef-form-view" id="lchFormView" hidden>
                <div class="ef-form-subbar">
                    <div>
                        <span class="ef-form-id-badge">FORM ID: LCH-01</span>
                        <strong id="lchFormModeTitle">NEW LEAD CHANNEL</strong>
                        <span class="ef-code-chip" id="lchCodeBadge">AUTO ON SAVE</span>
                    </div>
                    <div class="ef-form-subbar-actions">
                        <button type="button" class="erp-btn erp-btn-secondary" id="lchBackToRegBtn">BACK TO REGISTER</button>
                        <button type="button" class="erp-btn erp-btn-secondary" id="lchSwitchToEditBtn" hidden>EDIT CHANNEL</button>
                        <button type="button" class="erp-btn erp-btn-warning" id="lchResetBtn">RESET</button>
                        <button type="button" class="erp-btn erp-btn-success" id="lchSaveBtn">SAVE CHANNEL</button>
                    </div>
                </div>

                <div class="ef-tabs" id="lchTabBar" role="tablist"></div>
                <div id="lchTabPanels"></div>
            </div>
        </section>`;

        const state = {
            channels: [],
            employees: [],
            branches: [],
            currentId: null,
            currentChannel: null,
            lastSavedChannelId: null,
            planningHistory: [],
            readOnly: false,
            activeTab: "tab1",
            docs: {
                agreement_doc: null,
                invoice_doc: null
            }
        };

        const $ = id => document.getElementById(id);
        const regView = $("lchRegisterView");
        const formView = $("lchFormView");

        function showMode(mode) {
            const isForm = mode === "form";
            regView.hidden = isForm;
            formView.hidden = !isForm;
            $("lchAddBtn").hidden = isForm;
        }

        function switchTab(tabId) {
            state.activeTab = tabId;
            document.querySelectorAll("#lchTabBar [data-lch-tab]").forEach(btn => {
                const active = btn.dataset.lchTab === tabId;
                btn.classList.toggle("active", active);
                btn.setAttribute("aria-selected", String(active));
            });
            document.querySelectorAll("#lchTabPanels section[data-lch-page]").forEach(sec => {
                const active = sec.dataset.lchPage === tabId;
                sec.hidden = !active;
                sec.style.display = active ? "block" : "none";
            });
        }

        function setFormReadOnly(ro) {
            state.readOnly = Boolean(ro);
            formView.querySelectorAll("#lchTabPanels section[data-lch-page='tab1'] input, #lchTabPanels section[data-lch-page='tab1'] select, #lchTabPanels section[data-lch-page='tab1'] textarea, #lchTabPanels section[data-lch-page='tab2'] input, #lchTabPanels section[data-lch-page='tab2'] select, #lchTabPanels section[data-lch-page='tab2'] textarea, #lchTabPanels section[data-lch-page='tab3'] input, #lchTabPanels section[data-lch-page='tab3'] select, #lchTabPanels section[data-lch-page='tab3'] textarea").forEach(ctrl => {
                if (ctrl.id === "lch_channel_code" || ctrl.id === "lch_responsible_department" || ctrl.dataset.alwaysReadonly === "1") return;
                ctrl.disabled = state.readOnly;
            });
            $("lchSaveBtn").hidden = state.readOnly;
            $("lchResetBtn").hidden = state.readOnly;
            $("lchSwitchToEditBtn").hidden = !state.readOnly;
            renderDocWidgets();
        }

        function buildTabsAndPanels() {
            const bar = $("lchTabBar");
            const panels = $("lchTabPanels");
            bar.replaceChildren();
            panels.replaceChildren();

            LCH_TABS.forEach((tab, idx) => {
                const btn = el("button", `ef-tab ef-tab--${tab.id}`);
                btn.type = "button";
                btn.dataset.lchTab = tab.id;
                btn.append(el("span", "ef-tab-num", tab.badge), el("span", "ef-tab-label", tab.title));
                btn.addEventListener("click", () => switchTab(tab.id));
                bar.append(btn);

                const sec = el("section", "ef-saas-section ef-tab-panel");
                sec.dataset.lchPage = tab.id;
                sec.hidden = idx !== 0;
                sec.style.display = idx === 0 ? "block" : "none";

                const head = el("div", "ef-saas-section-head");
                const left = el("div", "ef-saas-section-head-left");
                left.append(el("span", "ef-sec-num", tab.badge));
                const titles = el("div");
                titles.append(el("h4", "", tab.title), el("p", "", tab.subtitle));
                left.append(titles);
                head.append(left);
                sec.append(head);

                const body = el("div", "ef-saas-section-body");
                body.id = `lchBody_${tab.id}`;
                sec.append(body);

                const nav = el("div", "ef-tab-nav-row");
                if (idx > 0) {
                    const prev = el("button", "erp-btn erp-btn-secondary", `← ${LCH_TABS[idx - 1].title.toUpperCase()}`);
                    prev.type = "button";
                    prev.addEventListener("click", () => switchTab(LCH_TABS[idx - 1].id));
                    nav.append(prev);
                } else {
                    nav.append(el("span", ""));
                }
                if (idx < LCH_TABS.length - 1) {
                    const next = el("button", "erp-btn erp-btn-primary", `NEXT: ${LCH_TABS[idx + 1].title.toUpperCase()} →`);
                    next.type = "button";
                    next.addEventListener("click", () => switchTab(LCH_TABS[idx + 1].id));
                    nav.append(next);
                }
                sec.append(nav);
                panels.append(sec);
            });

            // Tab 1: Sections 3.1 + 3.2
            $("lchBody_tab1").innerHTML = `
                <div class="ef-subsection-title">3.1 BASIC INFORMATION</div>
                <div class="ef-grid ef-grid-3">
                    <div class="ef-field"><label for="lch_channel_code">CHANNEL ID / CODE (AUTO)</label><input id="lch_channel_code" type="text" readonly value="AUTO ON SAVE" placeholder="STD: LCH-2026-0001"></div>
                    <div class="ef-field"><label for="lch_channel_name">CHANNEL NAME *</label><input id="lch_channel_name" type="text" maxlength="180" placeholder="e.g. Google Search FTL Campaign"></div>
                    <div class="ef-field"><label for="lch_lead_source_type">LEAD SOURCE TYPE *</label>
                        <select id="lch_lead_source_type">
                            <option value="Paid">Paid</option>
                            <option value="Organic">Organic</option>
                            <option value="Referral">Referral</option>
                            <option value="Direct">Direct</option>
                        </select>
                    </div>
                    <div class="ef-field"><label for="lch_channel_category">CHANNEL CATEGORY</label><input id="lch_channel_category" type="text" maxlength="120" placeholder="Search Ads / B2B Directory / Trade Fair / Social"></div>
                    <div class="ef-field"><label for="lch_status">STATUS *</label>
                        <select id="lch_status">
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                        </select>
                    </div>
                    <div class="ef-field ef-span-3"><label for="lch_description">DESCRIPTION</label><textarea id="lch_description" rows="2" maxlength="1000" placeholder="Channel purpose and acquisition scope"></textarea></div>
                </div>
                <div class="ef-subsection-title">3.2 CHANNEL / PROVIDER DETAILS</div>
                <div class="ef-grid ef-grid-3">
                    <div class="ef-field"><label for="lch_platform_provider">PLATFORM / PROVIDER</label><input id="lch_platform_provider" type="text" maxlength="140" placeholder="e.g. Google Ads / IndiaMART / Meta"></div>
                    <div class="ef-field"><label for="lch_agency_vendor_name">AGENCY / VENDOR NAME</label><input id="lch_agency_vendor_name" type="text" maxlength="160" placeholder="Agency or direct vendor name"></div>
                    <div class="ef-field"><label for="lch_campaign_name">CAMPAIGN NAME</label><input id="lch_campaign_name" type="text" maxlength="180" placeholder="Active campaign identifier"></div>
                    <div class="ef-field"><label for="lch_platform_account_ref">PLATFORM ACCOUNT / PAGE REFERENCE</label><input id="lch_platform_account_ref" type="text" maxlength="160" placeholder="Account ID / Handle / URL"></div>
                    <div class="ef-field"><label for="lch_contact_person">CONTACT PERSON</label><input id="lch_contact_person" type="text" maxlength="160" placeholder="Account manager / vendor SPOC"></div>
                    <div class="ef-field"><label for="lch_contact_number">CONTACT NUMBER</label><input id="lch_contact_number" type="tel" maxlength="40" placeholder="Phone / WhatsApp"></div>
                    <div class="ef-field"><label for="lch_email">EMAIL</label><input id="lch_email" type="email" maxlength="180" placeholder="provider@agency.com"></div>
                </div>`;

            // Tab 2: Sections 3.3 + 3.4 + 3.5
            $("lchBody_tab2").innerHTML = `
                <div class="ef-subsection-title">3.3 TARGET AUDIENCE &amp; SERVICE</div>
                <div class="ef-grid ef-grid-3">
                    <div class="ef-field"><label for="lch_target_location">TARGET LOCATION</label><input id="lch_target_location" type="text" maxlength="220" placeholder="Cities / States / Industrial belts"></div>
                    <div class="ef-field"><label for="lch_target_customer_type">TARGET CUSTOMER TYPE</label><input id="lch_target_customer_type" type="text" maxlength="140" placeholder="Shipper / Manufacturer / Corporate"></div>
                    <div class="ef-field"><label for="lch_promoted_service">PROMOTED SERVICE</label><input id="lch_promoted_service" type="text" maxlength="180" placeholder="FTL / ODC / Tanker / Container"></div>
                    <div class="ef-field ef-span-3"><label for="lch_target_market_description">TARGET MARKET / AUDIENCE DESCRIPTION</label><textarea id="lch_target_market_description" rows="2" maxlength="1000" placeholder="Target buyer profile and freight corridor focus"></textarea></div>
                </div>
                <div class="ef-subsection-title">3.4 BUDGET &amp; PAYMENT DETAILS</div>
                <div class="ef-grid ef-grid-3">
                    <div class="ef-field"><label for="lch_amount_to_be_paid">AMOUNT TO BE PAID (₹)</label><input id="lch_amount_to_be_paid" type="number" min="0" step="0.01" placeholder="0.00"></div>
                    <div class="ef-field"><label for="lch_payment_frequency">PAYMENT FREQUENCY</label>
                        <select id="lch_payment_frequency">
                            <option value="Monthly">Monthly</option>
                            <option value="Weekly">Weekly</option>
                            <option value="Quarterly">Quarterly</option>
                            <option value="Yearly">Yearly</option>
                            <option value="One-time">One-time</option>
                        </select>
                    </div>
                    <div class="ef-field"><label for="lch_payment_terms">PAYMENT TERMS</label><input id="lch_payment_terms" type="text" maxlength="200" placeholder="e.g. Advance / Net 15 Days"></div>
                    <div class="ef-field"><label for="lch_effective_from">EFFECTIVE FROM</label><input id="lch_effective_from" type="date"></div>
                    <div class="ef-field"><label for="lch_effective_to">EFFECTIVE TO</label><input id="lch_effective_to" type="date"></div>
                    <div class="ef-field"><label for="lch_payment_status">PAYMENT STATUS</label>
                        <select id="lch_payment_status">
                            <option value="Pending">Pending</option>
                            <option value="Paid">Paid</option>
                            <option value="Partially Paid">Partially Paid</option>
                        </select>
                    </div>
                    <div class="ef-field ef-span-3"><label for="lch_payment_remarks">PAYMENT REMARKS</label><input id="lch_payment_remarks" type="text" maxlength="600" placeholder="PO / Retainer / Billing notes"></div>
                </div>
                <div class="ef-subsection-title">3.5 EXPECTED LEAD PLANNING</div>
                <div class="ef-grid ef-grid-3">
                    <div class="ef-field"><label for="lch_expected_enquiries">EXPECTED ENQUIRIES</label><input id="lch_expected_enquiries" type="number" min="0" step="1" placeholder="e.g. 40"></div>
                    <div class="ef-field"><label for="lch_expected_final_conversations">EXPECTED FINAL CONVERSATIONS</label><input id="lch_expected_final_conversations" type="number" min="0" step="1" placeholder="e.g. 12"></div>
                    <div class="ef-field"><label for="lch_planning_period">PLANNING PERIOD</label>
                        <select id="lch_planning_period">
                            <option value="Monthly">Monthly</option>
                            <option value="Weekly">Weekly</option>
                            <option value="Quarterly">Quarterly</option>
                        </select>
                    </div>
                    <div class="ef-field"><label for="lch_target_start_date">TARGET START DATE</label><input id="lch_target_start_date" type="date"></div>
                    <div class="ef-field"><label for="lch_target_end_date">TARGET END DATE</label><input id="lch_target_end_date" type="date"></div>
                </div>`;

            // Tab 3: Sections 3.7 + 3.8
            $("lchBody_tab3").innerHTML = `
                <div class="ef-subsection-title">3.7 RESPONSIBILITY &amp; ASSIGNMENT</div>
                <div class="ef-grid ef-grid-3">
                    <div class="ef-field">
                        <label for="lch_responsible_employee_id">RESPONSIBLE EMPLOYEE (EMP-01)</label>
                        <select id="lch_responsible_employee_id"></select>
                    </div>
                    <div class="ef-field">
                        <label for="lch_responsible_department">RESPONSIBLE DEPARTMENT (AUTO FROM EMPLOYEE)</label>
                        <input id="lch_responsible_department" type="text" readonly placeholder="Auto-fetched on Employee selection">
                    </div>
                    <div class="ef-field">
                        <label for="lch_assigned_branch_id">ASSIGNED BRANCH (FROM BRANCH MASTER)</label>
                        <select id="lch_assigned_branch_id"></select>
                    </div>
                    <div class="ef-field"><label for="lch_approved_by">APPROVED BY</label><input id="lch_approved_by" type="text" maxlength="160" placeholder="Approving authority name"></div>
                    <div class="ef-field ef-span-2"><label for="lch_internal_remarks">INTERNAL REMARKS</label><input id="lch_internal_remarks" type="text" maxlength="1000" placeholder="Internal governance notes"></div>
                </div>
                <div class="ef-subsection-title">3.8 DOCUMENTS &amp; AUDIT TRAIL</div>
                <div class="ef-grid ef-grid-2">
                    <div class="ef-doc-card" id="lchAgreementCard"></div>
                    <div class="ef-doc-card" id="lchInvoiceCard"></div>
                </div>
                <div class="ef-grid ef-grid-4 ef-audit-grid">
                    <div class="ef-field"><label>CREATED BY</label><input id="lch_created_by" type="text" data-always-readonly="1" readonly value="—"></div>
                    <div class="ef-field"><label>CREATED AT</label><input id="lch_created_at" type="text" data-always-readonly="1" readonly value="—"></div>
                    <div class="ef-field"><label>UPDATED BY</label><input id="lch_updated_by" type="text" data-always-readonly="1" readonly value="—"></div>
                    <div class="ef-field"><label>UPDATED AT</label><input id="lch_updated_at" type="text" data-always-readonly="1" readonly value="—"></div>
                </div>`;

            // Tab 4: Section 3.6 Monthly Planning History
            $("lchBody_tab4").innerHTML = `
                <div class="ef-subsection-title">3.6 MONTHLY PLANNING HISTORY (HISTORICAL RECORDS PRESERVED)</div>
                <p class="ef-helper-note" id="lchPlanSaveHint">Adding a new month creates a new separate historical record (STD: PLN-2026-0001) and never overwrites previous months.</p>
                <div class="ef-plan-add-card" id="lchPlanAddBox">
                    <div class="ef-grid ef-grid-3">
                        <div class="ef-field"><label for="lch_plan_month">PLANNING MONTH *</label><input id="lch_plan_month" type="month" value="${currentYearMonth()}"></div>
                        <div class="ef-field"><label for="lch_plan_amount">PLANNED AMOUNT (₹)</label><input id="lch_plan_amount" type="number" min="0" step="0.01" placeholder="e.g. 45000"></div>
                        <div class="ef-field"><label for="lch_plan_enq">EXPECTED ENQUIRIES</label><input id="lch_plan_enq" type="number" min="0" step="1" placeholder="e.g. 45"></div>
                        <div class="ef-field"><label for="lch_plan_conv">EXPECTED FINAL CONVERSATIONS</label><input id="lch_plan_conv" type="number" min="0" step="1" placeholder="e.g. 14"></div>
                        <div class="ef-field"><label for="lch_plan_status">PLANNING STATUS</label>
                            <select id="lch_plan_status">
                                <option value="Draft">Draft</option>
                                <option value="Approved">Approved</option>
                                <option value="Active">Active</option>
                                <option value="Closed">Closed</option>
                            </select>
                        </div>
                        <div class="ef-field"><label for="lch_plan_remarks">REMARKS</label><input id="lch_plan_remarks" type="text" maxlength="400" placeholder="Monthly plan notes"></div>
                    </div>
                    <div class="ef-plan-add-actions">
                        <button type="button" class="erp-btn erp-btn-primary" id="lchAddPlanBtn">+ ADD PLANNING RECORD</button>
                    </div>
                </div>
                <div class="ef-table-wrap">
                    <table class="ef-saas-table">
                        <thead>
                            <tr>
                                <th>PLANNING ID</th>
                                <th>PLANNING MONTH</th>
                                <th>PLANNED AMOUNT</th>
                                <th>EXPECTED ENQUIRIES</th>
                                <th>EXPECTED CONVERSATIONS</th>
                                <th>STATUS</th>
                                <th>REMARKS</th>
                                <th>CREATED BY / AT</th>
                            </tr>
                        </thead>
                        <tbody id="lchPlanningBody"></tbody>
                    </table>
                </div>`;

            $("lch_responsible_employee_id").addEventListener("change", syncResponsibleDepartment);
            $("lchAddPlanBtn").addEventListener("click", addPlanningRecord);
            renderDocWidgets();
        }

        function renderDocWidgets() {
            [
                { key: "agreement_doc", cardId: "lchAgreementCard", title: "AGREEMENT / CONTRACT UPLOAD", hint: "PDF, JPG, PNG or WEBP (Max 500 KB)" },
                { key: "invoice_doc", cardId: "lchInvoiceCard", title: "INVOICE / PAYMENT PROOF UPLOAD", hint: "PDF, JPG, PNG or WEBP (Max 500 KB)" }
            ].forEach(cfg => {
                const card = $(cfg.cardId);
                if (!card) return;
                card.replaceChildren();
                const head = el("div", "ef-doc-head");
                head.append(el("strong", "", cfg.title), el("small", "ef-muted", cfg.hint));
                card.append(head);

                const doc = state.docs[cfg.key];
                const info = el("div", "ef-doc-info");
                info.textContent = doc?.name ? `${doc.name} (${Math.round((doc.size || 0) / 1024)} KB)` : "No file uploaded";
                card.append(info);

                const btns = el("div", "ef-doc-actions");
                if (!state.readOnly) {
                    const fileInp = document.createElement("input");
                    fileInp.type = "file";
                    fileInp.accept = ".pdf,image/jpeg,image/png,image/webp";
                    fileInp.hidden = true;
                    fileInp.addEventListener("change", () => {
                        const f = fileInp.files?.[0];
                        if (!f) return;
                        if (f.size > 512000) return status("DOCUMENT FILE TOO LARGE (MAX 500 KB).", true);
                        const reader = new FileReader();
                        reader.onload = () => {
                            state.docs[cfg.key] = { name: f.name, type: f.type, size: f.size, dataUrl: reader.result };
                            renderDocWidgets();
                        };
                        reader.readAsDataURL(f);
                    });
                    const upBtn = el("button", "erp-btn erp-btn-secondary ef-btn-xs", doc ? "REPLACE FILE" : "UPLOAD FILE");
                    upBtn.type = "button";
                    upBtn.addEventListener("click", () => fileInp.click());
                    btns.append(fileInp, upBtn);

                    if (doc) {
                        const rmBtn = el("button", "erp-btn erp-btn-danger ef-btn-xs", "REMOVE");
                        rmBtn.type = "button";
                        rmBtn.addEventListener("click", () => {
                            state.docs[cfg.key] = null;
                            renderDocWidgets();
                        });
                        btns.append(rmBtn);
                    }
                }
                if (doc?.dataUrl) {
                    const dl = el("a", "erp-btn erp-btn-primary ef-btn-xs", "DOWNLOAD");
                    dl.href = doc.dataUrl;
                    dl.download = doc.name || `${cfg.key}.pdf`;
                    btns.append(dl);
                }
                card.append(btns);
            });
        }

        function syncResponsibleDepartment() {
            const empId = Number($("lch_responsible_employee_id").value);
            if (!empId) {
                $("lch_responsible_department").value = "";
                return;
            }
            const emp = state.employees.find(e => Number(e.employee_id) === empId);
            $("lch_responsible_department").value = emp?.department || state.currentChannel?.responsible_department || "";
        }

        async function loadOwnershipOptions(includeEmpId = 0, includeBranchId = 0) {
            const [empRes, brRes] = await Promise.all([
                api(`/api/employees?status=Active&includeId=${Number(includeEmpId) || 0}`).catch(() => ({ employees: [] })),
                api(`/api/crm/assignment-branches?includeId=${Number(includeBranchId) || 0}`).catch(() => ({ branches: [] }))
            ]);
            state.employees = empRes.employees || [];
            state.branches = brRes.branches || [];

            const empSel = $("lch_responsible_employee_id");
            empSel.replaceChildren();
            const eBlank = document.createElement("option");
            eBlank.value = "";
            eBlank.textContent = "Select Responsible Employee";
            empSel.append(eBlank);
            state.employees.forEach(emp => {
                const opt = document.createElement("option");
                opt.value = String(emp.employee_id);
                const inactiveTag = String(emp.status).toLowerCase() !== "active" ? " (INACTIVE — HISTORICAL)" : "";
                opt.textContent = `${emp.employee_code} | ${emp.employee_name} | ${emp.department}${inactiveTag}`;
                empSel.append(opt);
            });

            const brSel = $("lch_assigned_branch_id");
            brSel.replaceChildren();
            const bBlank = document.createElement("option");
            bBlank.value = "";
            bBlank.textContent = "Select Assigned Branch";
            brSel.append(bBlank);
            state.branches.forEach(br => {
                const opt = document.createElement("option");
                opt.value = String(br.branch_id);
                opt.textContent = br.display_label || `${br.branch_code || br.branch_id} | ${br.branch_name}`;
                brSel.append(opt);
            });
        }

        function renderPlanningTable() {
            const tbody = $("lchPlanningBody");
            if (!tbody) return;
            tbody.replaceChildren();
            $("lchPlanAddBox").hidden = !state.currentId || state.readOnly;
            $("lchPlanSaveHint").textContent = state.currentId
                ? "Adding a new month creates a separate historical record (PLN-XXXX) and never overwrites previous months."
                : "Save this Lead Channel first to start appending Monthly Planning History records.";

            if (!state.planningHistory.length) {
                const tr = el("tr");
                const td = el("td", "ef-empty-cell", state.currentId ? "No planning history records yet. Add your first month above." : "Save channel to enable monthly planning history.");
                td.colSpan = 8;
                tr.append(td);
                tbody.append(tr);
                return;
            }

            state.planningHistory.forEach(rec => {
                const tr = el("tr");
                tr.append(el("td", "ef-mono-strong", rec.planning_code || "—"));
                tr.append(el("td", "ef-name-strong", rec.planning_month || "—"));
                tr.append(el("td", "", rec.planned_amount != null ? `₹ ${Number(rec.planned_amount).toLocaleString("en-IN")}` : "—"));
                tr.append(el("td", "", rec.expected_enquiries != null ? String(rec.expected_enquiries) : "—"));
                tr.append(el("td", "", rec.expected_final_conversations != null ? String(rec.expected_final_conversations) : "—"));

                const stTd = el("td");
                if (state.readOnly) {
                    stTd.append(el("span", "ef-status-pill ef-status-pill--active", rec.planning_status || "Draft"));
                } else {
                    const sel = document.createElement("select");
                    sel.className = "ef-inline-select";
                    ["Draft", "Approved", "Active", "Closed"].forEach(st => {
                        const o = document.createElement("option");
                        o.value = st;
                        o.textContent = st;
                        if (st === rec.planning_status) o.selected = true;
                        sel.append(o);
                    });
                    sel.addEventListener("change", () => updatePlanningStatus(rec.planning_id, sel.value));
                    stTd.append(sel);
                }
                tr.append(stTd);

                tr.append(el("td", "", rec.remarks || "—"));
                tr.append(el("td", "", `${rec.created_by || "—"} · ${fmtDateTime(rec.created_at)}`));
                tbody.append(tr);
            });
        }

        async function updatePlanningStatus(planningId, nextStatus) {
            if (!state.currentId) return;
            try {
                await api(`/api/lead-channels/${state.currentId}/planning`, {
                    planning_id: planningId,
                    status_only: true,
                    planning_status: nextStatus
                });
                status(`PLANNING STATUS UPDATED TO ${nextStatus.toUpperCase()}.`);
            } catch (err) {
                status(err.message, true);
            }
        }

        async function addPlanningRecord() {
            if (!state.currentId) return status("SAVE THE LEAD CHANNEL FIRST BEFORE ADDING PLANNING HISTORY.", true);
            const payload = {
                planning_month: $("lch_plan_month").value.trim(),
                planned_amount: $("lch_plan_amount").value,
                expected_enquiries: $("lch_plan_enq").value,
                expected_final_conversations: $("lch_plan_conv").value,
                planning_status: $("lch_plan_status").value,
                remarks: $("lch_plan_remarks").value.trim()
            };
            if (!payload.planning_month) return status("PLANNING MONTH IS REQUIRED.", true);

            const btn = $("lchAddPlanBtn");
            btn.disabled = true;
            try {
                const res = await api(`/api/lead-channels/${state.currentId}/planning`, payload);
                state.planningHistory.unshift(res.planningRecord);
                renderPlanningTable();
                $("lch_plan_remarks").value = "";
                status(`ADDED PLANNING RECORD ${res.planningRecord.planning_code} FOR ${res.planningRecord.planning_month}.`);
            } catch (err) {
                status(err.message, true);
            } finally {
                btn.disabled = false;
            }
        }

        function renderSummary() {
            const bar = $("lchSummaryBar");
            bar.replaceChildren();
            const total = state.channels.length;
            const active = state.channels.filter(c => String(c.status).toLowerCase() === "active").length;
            const paid = state.channels.filter(c => c.lead_source_type === "Paid").length;
            const organicOrDirect = total - paid;
            [
                ["TOTAL CHANNELS", String(total)],
                ["ACTIVE", String(active)],
                ["PAID CHANNELS", String(paid)],
                ["ORGANIC / REFERRAL / DIRECT", String(organicOrDirect)]
            ].forEach(([k, v]) => {
                const chip = el("div", "ef-summary-chip");
                chip.append(el("span", "", k), el("strong", "", v));
                bar.append(chip);
            });
        }

        function renderTable() {
            const tbody = $("lchRegisterBody");
            tbody.replaceChildren();
            if (!state.channels.length) {
                const tr = el("tr");
                const td = el("td", "ef-empty-cell", "No lead channels found matching current filter.");
                td.colSpan = 10;
                tr.append(td);
                tbody.append(tr);
                return;
            }
            state.channels.forEach(ch => {
                const tr = el("tr");
                tr.append(el("td", "ef-mono-strong", ch.channel_code || "—"));

                const nameTd = el("td");
                nameTd.append(el("div", "ef-name-strong", ch.channel_name || "—"));
                if (ch.channel_category) nameTd.append(el("small", "ef-muted", ch.channel_category));
                tr.append(nameTd);

                tr.append(el("td", "", ch.lead_source_type || "—"));

                const provTd = el("td");
                provTd.append(el("div", "", ch.platform_provider || "—"));
                if (ch.campaign_name) provTd.append(el("small", "ef-muted", ch.campaign_name));
                tr.append(provTd);

                const budTd = el("td");
                budTd.append(el("div", "", ch.amount_to_be_paid != null ? `₹ ${Number(ch.amount_to_be_paid).toLocaleString("en-IN")} (${ch.payment_frequency || "Monthly"})` : "—"));
                budTd.append(el("small", "ef-muted", ch.payment_status || "Pending"));
                tr.append(budTd);

                const planTd = el("td");
                planTd.append(el("div", "", `${ch.expected_enquiries ?? "—"} Enq / ${ch.expected_final_conversations ?? "—"} Conv`));
                planTd.append(el("small", "ef-muted", `${ch.planning_count || 0} History Row(s)`));
                tr.append(planTd);

                const ownTd = el("td");
                ownTd.append(el("div", "", ch.responsible_employee_name ? `${ch.responsible_employee_code || ""} ${ch.responsible_employee_name}` : "—"));
                if (ch.responsible_department) ownTd.append(el("small", "ef-muted", ch.responsible_department));
                tr.append(ownTd);

                const brTd = el("td");
                const brText = ch.branch_name ? (ch.branch_code ? `${ch.branch_code} · ${ch.branch_name}` : ch.branch_name) : (ch.assigned_branch_label || "Head Office");
                const brPill = el("span", "ef-branch-pill", brText);
                if (ch.assigned_branch_label) brPill.title = ch.assigned_branch_label;
                brTd.append(brPill);
                tr.append(brTd);

                const stTd = el("td");
                const isActive = String(ch.status || "Active").toLowerCase() === "active";
                stTd.append(el("span", `ef-status-pill ef-status-pill--${isActive ? "active" : "inactive"}`, ch.status || "Active"));
                tr.append(stTd);

                const actTd = el("td", "ef-table-actions");
                const viewBtn = el("button", "erp-btn erp-btn-secondary ef-btn-xs", "VIEW");
                viewBtn.type = "button";
                viewBtn.addEventListener("click", () => openChannel(ch.channel_id, true));

                const editBtn = el("button", "erp-btn erp-btn-primary ef-btn-xs", "EDIT");
                editBtn.type = "button";
                editBtn.addEventListener("click", () => openChannel(ch.channel_id, false));

                actTd.append(viewBtn, editBtn);
                tr.append(actTd);
                tbody.append(tr);
            });
        }

        async function loadRegister() {
            const q = encodeURIComponent($("lchSearchInput").value.trim());
            const st = encodeURIComponent($("lchStatusFilter").value);
            try {
                const res = await api(`/api/lead-channels?q=${q}&status=${st}`);
                state.channels = res.channels || [];
                renderSummary();
                renderTable();
            } catch (err) {
                status(err.message, true);
            }
        }

        function fillForm(ch) {
            const c = ch || {};
            $("lch_channel_code").value = c.channel_code || "AUTO ON SAVE";
            $("lch_channel_name").value = c.channel_name || "";
            $("lch_lead_source_type").value = c.lead_source_type || "Paid";
            $("lch_channel_category").value = c.channel_category || "";
            $("lch_status").value = c.status || "Active";
            $("lch_description").value = c.description || "";
            $("lch_platform_provider").value = c.platform_provider || "";
            $("lch_agency_vendor_name").value = c.agency_vendor_name || "";
            $("lch_campaign_name").value = c.campaign_name || "";
            $("lch_platform_account_ref").value = c.platform_account_ref || "";
            $("lch_contact_person").value = c.contact_person || "";
            $("lch_contact_number").value = c.contact_number || "";
            $("lch_email").value = c.email || "";

            $("lch_target_location").value = c.target_location || "";
            $("lch_target_customer_type").value = c.target_customer_type || "";
            $("lch_promoted_service").value = c.promoted_service || "";
            $("lch_target_market_description").value = c.target_market_description || "";
            $("lch_amount_to_be_paid").value = c.amount_to_be_paid ?? "";
            $("lch_payment_frequency").value = c.payment_frequency || "Monthly";
            $("lch_payment_terms").value = c.payment_terms || "";
            $("lch_effective_from").value = c.effective_from ? String(c.effective_from).slice(0, 10) : "";
            $("lch_effective_to").value = c.effective_to ? String(c.effective_to).slice(0, 10) : "";
            $("lch_payment_status").value = c.payment_status || "Pending";
            $("lch_payment_remarks").value = c.payment_remarks || "";
            $("lch_expected_enquiries").value = c.expected_enquiries ?? "";
            $("lch_expected_final_conversations").value = c.expected_final_conversations ?? "";
            $("lch_planning_period").value = c.planning_period || "Monthly";
            $("lch_target_start_date").value = c.target_start_date ? String(c.target_start_date).slice(0, 10) : "";
            $("lch_target_end_date").value = c.target_end_date ? String(c.target_end_date).slice(0, 10) : "";

            $("lch_responsible_employee_id").value = c.responsible_employee_id ? String(c.responsible_employee_id) : "";
            $("lch_responsible_department").value = c.responsible_department || c.responsible_employee_department || "";
            $("lch_assigned_branch_id").value = c.assigned_branch_id ? String(c.assigned_branch_id) : "";
            $("lch_approved_by").value = c.approved_by || "";
            $("lch_internal_remarks").value = c.internal_remarks || "";

            state.docs.agreement_doc = c.agreement_doc || null;
            state.docs.invoice_doc = c.invoice_doc || null;
            $("lch_created_by").value = c.created_by || "—";
            $("lch_created_at").value = fmtDateTime(c.created_at);
            $("lch_updated_by").value = c.updated_by || "—";
            $("lch_updated_at").value = fmtDateTime(c.updated_at);

            renderDocWidgets();
            renderPlanningTable();
        }

        async function openNewChannel() {
            state.currentId = null;
            state.currentChannel = null;
            state.planningHistory = [];
            buildTabsAndPanels();
            await loadOwnershipOptions(0, 0);
            $("lchFormModeTitle").textContent = "NEW LEAD CHANNEL";
            $("lchCodeBadge").textContent = "AUTO ON SAVE";
            fillForm(null);
            const currentWorkingId = window.erpBranch?.activeId?.();
            const defaultBr = (currentWorkingId && state.branches.find(b => String(b.branch_id) === String(currentWorkingId)))
                || state.branches.find(b => b.is_default)
                || state.branches[0];
            if (defaultBr) $("lch_assigned_branch_id").value = String(defaultBr.branch_id);
            setFormReadOnly(false);
            switchTab("tab1");
            showMode("form");
            $("lch_channel_name").focus();
        }

        async function openChannel(channelId, readOnly = false) {
            try {
                const res = await api(`/api/lead-channels/${channelId}`);
                const ch = res.channel;
                state.currentId = ch.channel_id;
                state.currentChannel = ch;
                state.planningHistory = res.planningHistory || [];
                buildTabsAndPanels();
                await loadOwnershipOptions(ch.responsible_employee_id || 0, ch.assigned_branch_id || 0);
                $("lchFormModeTitle").textContent = readOnly ? "VIEW LEAD CHANNEL" : "EDIT LEAD CHANNEL";
                $("lchCodeBadge").textContent = ch.channel_code || "";
                fillForm(ch);
                setFormReadOnly(readOnly);
                switchTab("tab1");
                showMode("form");
            } catch (err) {
                status(err.message, true);
            }
        }

        async function saveChannel() {
            const payload = {
                channel_id: state.currentId,
                channel_name: $("lch_channel_name").value.trim(),
                lead_source_type: $("lch_lead_source_type").value,
                channel_category: $("lch_channel_category").value.trim(),
                status: $("lch_status").value,
                description: $("lch_description").value.trim(),
                platform_provider: $("lch_platform_provider").value.trim(),
                agency_vendor_name: $("lch_agency_vendor_name").value.trim(),
                campaign_name: $("lch_campaign_name").value.trim(),
                platform_account_ref: $("lch_platform_account_ref").value.trim(),
                contact_person: $("lch_contact_person").value.trim(),
                contact_number: $("lch_contact_number").value.trim(),
                email: $("lch_email").value.trim(),

                target_location: $("lch_target_location").value.trim(),
                target_customer_type: $("lch_target_customer_type").value.trim(),
                promoted_service: $("lch_promoted_service").value.trim(),
                target_market_description: $("lch_target_market_description").value.trim(),
                amount_to_be_paid: $("lch_amount_to_be_paid").value,
                payment_frequency: $("lch_payment_frequency").value,
                payment_terms: $("lch_payment_terms").value.trim(),
                effective_from: $("lch_effective_from").value,
                effective_to: $("lch_effective_to").value,
                payment_status: $("lch_payment_status").value,
                payment_remarks: $("lch_payment_remarks").value.trim(),
                expected_enquiries: $("lch_expected_enquiries").value,
                expected_final_conversations: $("lch_expected_final_conversations").value,
                planning_period: $("lch_planning_period").value,
                target_start_date: $("lch_target_start_date").value,
                target_end_date: $("lch_target_end_date").value,

                responsible_employee_id: $("lch_responsible_employee_id").value ? Number($("lch_responsible_employee_id").value) : null,
                responsible_department: $("lch_responsible_department").value.trim(),
                assigned_branch_id: $("lch_assigned_branch_id").value ? Number($("lch_assigned_branch_id").value) : null,
                approved_by: $("lch_approved_by").value.trim(),
                internal_remarks: $("lch_internal_remarks").value.trim(),
                agreement_doc: state.docs.agreement_doc,
                invoice_doc: state.docs.invoice_doc
            };
            if (!payload.channel_name) {
                switchTab("tab1");
                $("lch_channel_name").focus();
                return status("CHANNEL NAME IS REQUIRED.", true);
            }

            const btn = $("lchSaveBtn");
            btn.disabled = true;
            try {
                const res = await api("/api/lead-channels/save", payload);
                state.lastSavedChannelId = res.channel.channel_id;
                status(`LEAD CHANNEL SAVED: ${res.channel.channel_code} — ${res.channel.channel_name}`);
                document.dispatchEvent(new CustomEvent("erp:leadchannelschange", { detail: { channelId: res.channel.channel_id } }));
                await loadRegister();
                await openChannel(res.channel.channel_id, false);
            } catch (err) {
                status(err.message, true);
            } finally {
                btn.disabled = false;
            }
        }

        $("lchAddBtn").addEventListener("click", openNewChannel);
        $("lchRefreshBtn").addEventListener("click", loadRegister);
        $("lchSearchInput").addEventListener("input", loadRegister);
        $("lchStatusFilter").addEventListener("change", loadRegister);
        $("lchBackToRegBtn").addEventListener("click", () => {
            showMode("register");
            loadRegister();
        });
        $("lchSwitchToEditBtn").addEventListener("click", () => {
            $("lchFormModeTitle").textContent = "EDIT LEAD CHANNEL";
            setFormReadOnly(false);
            renderPlanningTable();
        });
        $("lchResetBtn").addEventListener("click", () => {
            if (state.currentId) openChannel(state.currentId, false);
            else openNewChannel();
        });
        $("lchSaveBtn").addEventListener("click", saveChannel);
        $("lchBackBtn").addEventListener("click", () => {
            const savedId = state.lastSavedChannelId || state.currentId || null;
            if (window.erpWindowManager) {
                window.erpWindowManager.close("LCH-01");
                if (typeof onClose === "function") onClose(savedId);
            } else {
                host.classList.remove("ef-fullscreen-host");
                document.body.classList.remove("erp-fullscreen-lock");
                if (typeof onClose === "function") onClose(savedId);
                else home("CRM");
            }
        });

        loadRegister().then(() => {
            if (initialMode === "new") openNewChannel();
        });
    };
})();
