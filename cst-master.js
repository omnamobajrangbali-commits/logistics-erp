"use strict";
(() => {
    const KYC_DEFS = [
        { key: "pan", label: "PAN", placeholder: "ABCDE1234F" },
        { key: "gstin", label: "GSTIN", placeholder: "19AAHCR1234F1Z5" },
        { key: "tan", label: "TAN", placeholder: "CALR12345A" },
        { key: "cin_llpin", label: "CIN / LLPIN", placeholder: "U63090WB2018PTC225410" },
        { key: "address_proof", label: "Address Proof", placeholder: "Document reference / number" },
        { key: "udyam", label: "Udyam Registration", placeholder: "UDYAM-XX-00-0000000" }
    ];

    const TABS = [
        { id: "tab1", badge: "01", title: "Basic Identity", subtitle: "Legal profile, classification & business sector" },
        { id: "tab2", badge: "02", title: "Contact Details", subtitle: "Primary contact person, phone & email channels" },
        { id: "tab3", badge: "03", title: "Address & Locations", subtitle: "Registered/billing address & plant locations" },
        { id: "tab4", badge: "04", title: "Statutory KYC & Bank Details", subtitle: "Available customer documents and bank information" },
        { id: "tab5", badge: "05", title: "Credit & Financial Terms", subtitle: "Payment terms, credit limit, TDS & credit agreement" },
        { id: "tab6", badge: "06", title: "Entry Audit Details", subtitle: "Customer record creation and modification history" }
    ];

    const INDUSTRIES = [
        "Steel & Metals", "Chemicals & Petrochemicals", "FMCG & Retail", "Automotive & Auto Parts",
        "Pharmaceuticals & Healthcare", "Engineering & Machinery", "Cement & Construction",
        "Textiles & Apparel", "Agriculture & Food Processing", "Electronics & Appliances", "E-Commerce & 3PL", "Other"
    ];

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function fmtDateTime(val) {
        if (!val) return "AUTO ON SAVE";
        const dt = new Date(val);
        if (Number.isNaN(dt.getTime())) return String(val);
        return dt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    }

    function fmtINR(val) {
        const n = Number(val) || 0;
        return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function formatAddressObj(c) {
        if (!c) return "Registered Office Address Not Available";
        return [
            c.registered_address_line1,
            c.registered_address_line2,
            c.registered_city,
            c.registered_state,
            c.registered_pin ? "PIN - " + c.registered_pin : "",
            c.registered_country
        ].filter(Boolean).join(", ");
    }

    function readAttachmentFile(file) {
        return new Promise((resolve, reject) => {
            if (!file) return resolve(null);
            const allowed = ["application/pdf", "image/jpeg", "image/jpg", "image/png", "image/webp"];
            if (!allowed.includes(String(file.type || "").toLowerCase())) {
                return reject(new Error("Only PDF, JPG, PNG or WEBP files allowed."));
            }
            if (file.size > 500 * 1024) {
                return reject(new Error("File too large. Maximum 500 KB allowed per attachment."));
            }
            const reader = new FileReader();
            reader.onload = () => resolve({ name: file.name, size: file.size, type: file.type, dataUrl: String(reader.result || "") });
            reader.onerror = () => reject(new Error("Unable to read selected file."));
            reader.readAsDataURL(file);
        });
    }

    function defaultKycState() {
        const obj = {};
        KYC_DEFS.forEach(d => {
            obj[d.key] = { applicable: d.key === "pan", docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", verifiedBy: "" };
        });
        return obj;
    }

    function defaultBankState() {
        return {
            applicable: false,
            bankName: "",
            accountNumber: "",
            accountType: "Current",
            ifscCode: "",
            rtgsNeftCode: "",
            cancelledCheque: null,
            verificationStatus: "Pending",
            riskRemark: "Clear",
            verifiedBy: ""
        };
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

    function emptyLockMeta() {
        return {
            tab1: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab2: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab3: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab4: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab5: { verified: false, verifiedBy: "", verifiedAt: "" },
            tab6: { verified: false, verifiedBy: "", verifiedAt: "" }
        };
    }

    function loadCstLockMeta(companyId, customerId) {
        const base = emptyLockMeta();
        if (!companyId || !customerId) return base;
        try {
            const raw = localStorage.getItem(`raja_cst_tab_locks_${companyId}_${customerId}`);
            if (raw) {
                const parsed = JSON.parse(raw);
                TABS.forEach(t => {
                    if (parsed[t.id]) base[t.id] = { ...base[t.id], ...parsed[t.id] };
                });
            }
        } catch {}
        return base;
    }

    function saveCstLockMeta(companyId, customerId, meta) {
        if (!companyId || !customerId) return;
        try {
            localStorage.setItem(`raja_cst_tab_locks_${companyId}_${customerId}`, JSON.stringify(meta));
        } catch {}
    }

    window.erpCustomerModule = async function openCustomerMaster({ api, cid, home, status, onClose }) {
        const host = window.erpWinMount
            ? window.erpWinMount("CST-01", { title: "CUSTOMER MASTER", tcode: "CST-01", module: "MST", fresh: true, onClose })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        const ic = k => window.erpIcons?.[k] || "";
        let moduleMarkup = "";
        try {
            const templateResponse = await fetch("/cst-master.html", { cache: "no-store" });
            if (!templateResponse.ok) throw new Error("CUSTOMER MASTER HTML TEMPLATE COULD NOT BE LOADED");
            moduleMarkup = await templateResponse.text();
        } catch (err) {
            host.innerHTML = `<div class="erp-empty-state"><strong>CUSTOMER MASTER LOAD FAILED</strong><p>${String(err.message || err)}</p></div>`;
            return;
        }
        host.innerHTML = moduleMarkup.replace(/\{\{ICON_([A-Z0-9_]+)\}\}/g, (_, key) => ic(key.toLowerCase()));
        <section class="ef-window ef-saas-module" id="efCustomerMaster" data-resource-code="MST_CUSTOMER" data-form-code="CST-01" data-screen-code="CST-01">
            <header class="ef-title">
                <span>CUSTOMER MASTER</span>
                <span class="erp-form-id-badge">FORM ID: CST-01</span>
                <span class="ef-branch-stamp" id="cstBranchStamp">ACTIVE BRANCH</span>
                <div class="ef-header-actions">
                    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="cstTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
                    <button type="button" id="cstCloseModule" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Back to Master" data-tip="Back to Master module">${ic("back")}</button>
                </div>
            </header>

            <div class="ef-company-context" id="cstCompanyContext">
                <div>
                    <span>SELECTED COMPANY</span>
                    <strong id="cstCompanyName"></strong>
                    <small id="cstCompanyCode"></small>
                </div>
                <div class="erp-act-dock">
                    <button type="button" id="cstRegisterTabBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Customer Register" data-tip="View Customer Register directory">${ic("list")}</button>
                    <button type="button" id="cstVerificationTabBtn" class="erp-btn erp-btn-secondary">VERIFICATION DESK</button>
                    <button type="button" id="cstNewTopBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="MST_CUSTOMER" data-security-action="CREATE" data-tip="Start a new Customer Master registration">${ic("plus")}<span>NEW</span></button>
                </div>
            </div>

            <!-- VIEW 1: FULL-SCREEN CUSTOMER REGISTER -->
            <div id="cstRegisterView" class="ef-saas-register-view">
                <div class="ef-toolbar ef-saas-toolbar">
                    <div class="ef-search-row">
                        <input id="cstSearchInput" type="search" placeholder="Search ID, Name, Branch, Contact or City...">
                        <select id="cstStatusFilter" aria-label="Filter by status">
                            <option value="">All Statuses</option>
                            <option value="Pending Verification">Pending Verification</option>
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                            <option value="Blocked">Blocked</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions erp-act-dock">
                        <button type="button" id="cstRefreshBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Refresh Customer Register" data-tip="Reload Customer Register">${ic("refresh")}</button>
                        <button type="button" id="cstCreateBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="MST_CUSTOMER" data-security-action="CREATE" data-tip="Register a new Customer across 6 KYC &amp; Credit tabs">${ic("plus")}<span>NEW CUSTOMER</span></button>
                    </div>
                </div>
                <nav class="cst-directory-tabs" aria-label="Customer workflow stages">
                    <button type="button" class="active" data-cst-stage="pending">PENDING VERIFICATION <span id="cstStagePendingCount">0</span></button>
                    <button type="button" data-cst-stage="documents">DOC REQUESTED / ON HOLD <span id="cstStageDocumentsCount">0</span></button>
                    <button type="button" data-cst-stage="rejected">REJECTED <span id="cstStageRejectedCount">0</span></button>
                    <button type="button" data-cst-stage="active">VERIFIED &amp; ACTIVE <span id="cstStageActiveCount">0</span></button>
                </nav>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>CUSTOMER REGISTER</h3>
                            <p>Single-row master directory across all 6 KYC, location, credit & approval tabs</p>
                        </div>
                        <span class="ef-section-pill" id="cstTotalCountPill">0 Customers</span>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
    <tr>
        <th>CUSTOMER ID</th>
        <th>CUSTOMER NAME</th>
        <th>BRANCH</th>
        <th>TYPE</th>
        <th>CONTACT PERSON</th>
        <th>MOBILE</th>
        <th>CITY / STATE</th>
        <th>CREDIT TERMS</th>
        <th>STATUS</th>
        <th>ACTIONS</th>
    </tr>
</thead>                            <tbody id="cstRegisterRows"></tbody>
                        </table>
                    </div>
                </div>
                <div data-status class="ef-status"></div>
            </div>

            <!-- VIEW 2: INDEPENDENT CUSTOMER VERIFICATION DESK -->
            <div id="cstVerificationView" class="ef-saas-register-view cst-verification-desk" hidden>
                <div class="ef-toolbar ef-saas-toolbar cst-verify-toolbar">
                    <div>
                        <h3>CUSTOMER VERIFICATION DESK</h3>
                        <p>Review submitted customer details, compare document evidence, and record the final decision.</p>
                    </div>
                    <button type="button" id="cstVerifyBackBtn" class="erp-btn erp-btn-secondary">← CUSTOMER REGISTER</button>
                </div>

                <section class="cst-verify-context ef-register-card">
                    <label class="ef-field"><span>SELECT CUSTOMER</span><select id="cstVerifyCustomerSelect"></select></label>
                    <div class="cst-verify-customer-heading">
                        <strong id="cstVerifyCustomerTitle">Select a customer</strong>
                        <span id="cstVerifyCustomerCode" class="ef-hint"></span>
                        <span id="cstVerifyCustomerStatus" class="cst-verify-status-chip">PENDING VERIFICATION</span>
                    </div>
                    <div class="cst-verify-progress">
                        <div class="company-progress-header">
                            <strong>VERIFICATION PROGRESS</strong>
                            <span id="cstVerifyProgressText">0 / 0 Approved · 0% · 0 Remaining</span>
                        </div>
                        <div class="company-progress-track"><span id="cstVerifyProgressFill"></span></div>
                    </div>
                </section>

                <div id="cstVerifyCreatorNotice" class="cst-verify-creator-notice" hidden></div>

                <div class="cst-verify-workspace">
                    <section class="ef-register-card cst-verify-submission">
                        <div class="ef-register-card-head"><div><h3>SUBMITTED CUSTOMER PROFILE</h3><p>Compare the entered information with the supporting evidence.</p></div></div>
                        <div id="cstVerifyCustomerDetails" class="cst-verify-details"></div>
                        <div class="ef-register-card-head cst-verify-subhead"><div><h3>DOCUMENTS & BANK EVIDENCE</h3><p>Open the uploaded original before approving the related check.</p></div></div>
                        <div id="cstVerifyDocuments" class="cst-verify-documents"></div>
                    </section>

                    <section class="ef-register-card cst-verify-checklist-panel">
                        <div class="ef-register-card-head"><div><h3>VERIFICATION CHECKLIST</h3><p>Choose Approve or Reject for each required item. Changes save automatically.</p></div></div>
                        <div class="cst-verify-table-wrap">
                            <table class="cst-verify-table">
                                <thead><tr><th>DOCUMENT-BACKED FIELD</th><th>EXACT ENTERED VALUE</th><th>SUPPORTING DOCUMENT</th><th>RESULT</th><th>VERIFIER REMARK</th><th>ACTION</th></tr></thead>
                                <tbody id="cstVerifyChecks"></tbody>
                            </table>
                        </div>
                    </section>
                </div>

                <section class="ef-register-card cst-verify-requests">
                    <div class="ef-register-card-head"><div><h3>ADDITIONAL DOCUMENT REQUEST</h3><p>Request only documents justified by this customer's business or risk profile. A request places approval on hold until resolved.</p></div></div>
                    <div class="cst-verify-request-form">
                        <label class="ef-field"><span>DOCUMENT CATEGORY</span><input id="cstReqCategory" placeholder="e.g. Business Risk"></label>
                        <label class="ef-field"><span>DOCUMENT NAME</span><input id="cstReqName" placeholder="e.g. Transport Agreement"></label>
                        <label class="ef-field"><span>REQUIREMENT</span><select id="cstReqMandatory"><option value="true">Mandatory</option><option value="false">Optional</option></select></label>
                        <label class="ef-field"><span>REASON FOR REQUEST</span><input id="cstReqReason" placeholder="Why is this document required?"></label>
                        <button type="button" id="cstAddDocumentRequestBtn" class="erp-btn erp-btn-primary">ADD DOCUMENT REQUEST</button>
                    </div>
                    <div id="cstDocumentRequests" class="cst-verify-request-list"></div>
                </section>

                <section class="ef-register-card cst-verify-final">
                    <div class="ef-register-card-head"><div><h3>FINAL VERIFICATION DECISION</h3><p>Approve is enabled only when every required check is approved and no document request is outstanding. Hold or Reject requires a reason.</p></div></div>
                    <div class="cst-verify-final-form">
                        <label class="ef-field"><span>DECISION</span><select id="cstFinalDecision"><option value="">Select decision</option><option value="Approved">Approve Customer</option><option value="Hold">Hold</option><option value="Rejected">Reject Customer</option></select></label>
                        <label class="ef-field"><span>DECISION REASON / AUDIT NOTE</span><textarea id="cstFinalDecisionReason" rows="2" placeholder="Required for Hold or Reject"></textarea></label>
                        <label class="ef-field cst-override-only"><span>MANAGEMENT OVERRIDE REMARK</span><textarea id="cstOverrideRemark" rows="2" placeholder="Why is management overriding missing / mismatched evidence?"></textarea></label>
                        <label class="ef-field cst-override-only"><span>APPROVAL DECLARATION / MANAGEMENT SIGN-OFF</span><input id="cstOverrideAttachment" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp"><small id="cstOverrideAttachmentMeta">Mandatory for Management Override</small></label>
                        <button type="button" id="cstSaveFinalDecisionBtn" class="erp-btn erp-btn-primary">SUBMIT FINAL DECISION</button>
                    </div>
                    <div id="cstVerificationAudit" class="cst-verify-audit"></div>
                </section>
                <div data-status class="ef-status"></div>
            </div>

            <!-- VIEW 3: ISOLATED 6-TAB CUSTOMER FORM -->
            <div id="cstFormView" class="ef-saas-form-view" hidden>
                <div class="ef-branch-form-toolbar">
                    <div>
                        <span>CUSTOMER MASTER <b class="erp-form-id-badge erp-form-id-badge-light">FORM ID: CST-01</b></span>
                        <strong id="cstFormModeTitle">CREATE CUSTOMER</strong>
                        <small class="ef-code">CUSTOMER ID: <b id="cstCustomerCodeBadge">AUTO ON SAVE</b></small>
                    </div>
                    <div class="ef-form-toolbar-actions erp-act-dock">
                        <div data-status class="ef-status ef-toolbar-status"></div>
                        <button type="button" id="cstTopAgreementBtn" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Credit Agreement" data-tip="Generate printable A4 Legal Credit Facility Agreement">${ic("doc")}</button>
                        <button type="button" id="cstCancelBtn" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Cancel &amp; Back" data-tip="Discard edits &amp; return to Customer Register">${ic("cancel")}</button>
                        <button type="button" id="cstResetBtn" class="erp-btn erp-btn-ghost erp-icon-btn is-warn" aria-label="Reset Form" data-tip="Restore saved customer data or clear form">${ic("reset")}</button>
                        <button type="submit" form="cstForm" id="cstSaveBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="MST_CUSTOMER" data-security-action="CREATE" data-tip="Save all 6 customer tabs to database">${ic("save")}<span>SAVE</span></button>
                    </div>
                </div>

                <form id="cstForm" novalidate>
                    <!-- OVERALL PROGRESS HEADER CARD -->
                    <section class="company-form-progress ef-saas-progress" id="cstFormProgress">
                        <div class="company-progress-header">
                            <div class="company-progress-title-group">
                                <span class="company-progress-eyebrow">CUSTOMER ONBOARDING (CST-01)</span>
                                <strong class="company-progress-title">CUSTOMER DATA COMPLETION</strong>
                            </div>
                            <div class="company-progress-meter-group">
                                <div class="company-progress-meta">
                                    <span class="company-progress-counts" id="cstOverallCounts">0 / 0 Filled</span>
                                    <span class="company-progress-percent" id="cstOverallPercent">0%</span>
                                </div>
                                <div class="company-progress-track" id="cstProgressTrack" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                                    <span id="cstOverallFill"></span>
                                </div>
                            </div>
                        </div>
                    </section>

                    <!-- 6 TABS BAR -->
                    <nav class="ef-tabs ef-branch-section-tabs ef-cst-tabs" id="cstTabBar" role="tablist"></nav>

                    <!-- TAB PAGES CONTAINER -->
                    <div id="cstPagesHost"></div>
                </form>
            </div>
        </section>`;

        const root = document.getElementById("efCustomerMaster");
        const companyCtx = document.getElementById("cstCompanyContext");
        const regView = document.getElementById("cstRegisterView");
        const formView = document.getElementById("cstFormView");
        const verificationView = document.getElementById("cstVerificationView");
        const tabBar = document.getElementById("cstTabBar");
        const pagesHost = document.getElementById("cstPagesHost");

        let customersList = [];
        let activeDirectoryStage = "pending";
        let companyContext = null;
        let activeTab = "tab1";
        let formMode = "new";
        let editingCustomerId = null;
        let editingSnapshot = null;
        let kycState = defaultKycState();
        let bankState = defaultBankState();
        let otherDocuments = [];
        let documentTypeOptions = [];
        let branchAddresses = [];
        let branchesCatalog = [];
        let tabVerifications = { tab1: false, tab2: false, tab3: false, tab4: false, tab5: false, tab6: false };
        let tabLockMeta = emptyLockMeta();

        async function loadBranchesCatalog(includeBranchId = 0) {
            try {
                const res = await api(`/api/crm/assignment-branches?includeId=${Number(includeBranchId) || 0}`);
                branchesCatalog = res.branches || [];
            } catch {
                branchesCatalog = [];
            }
            const sel = document.getElementById("cst_branch_id");
            if (!sel) return;
            sel.replaceChildren();
            if (!branchesCatalog.length) {
                const activeId = window.erpBranch?.activeId?.();
                const activeName = window.erpBranch?.activeName?.() || "Head Office";
                if (activeId) {
                    sel.append(new Option(`${activeName} (Active Branch)`, String(activeId)));
                } else {
                    sel.append(new Option("Head Office (Auto Default)", ""));
                }
                return;
            }
            branchesCatalog.forEach(b => {
                const label = b.display_label || `${b.branch_code || b.branch_id} | ${b.branch_name}${b.is_default ? " (Head Office)" : ""}`;
                sel.append(new Option(label, String(b.branch_id)));
            });
        }

        const isTabLocked = id => false; // Data-entry tabs are never verifier locks.

        const showBranch = () => {
            const stamp = document.getElementById("cstBranchStamp");
            if (stamp) stamp.textContent = "ACTIVE BRANCH: " + (window.erpBranch?.activeName() || "NOT SELECTED") + " · " + (document.documentElement.dataset.activeBranchCode || "");
        };
        showBranch();
        document.addEventListener("erp:branchchange", showBranch);

        document.getElementById("cstCompanyName").textContent = document.documentElement.dataset.activeCompanyName || "SELECTED COMPANY";
        document.getElementById("cstCompanyCode").textContent = "COMPANY CODE: RJ-CMP-" + String(cid()).padStart(4, "0");
        document.getElementById("cstTcodeJump").onclick = () => window.erpTcodeRouter?.openPalette();
        document.getElementById("cstCloseModule").onclick = () => {
            if (window.erpWindowManager) {
                window.erpWindowManager.close("CST-01");
            } else {
                host.classList.remove("ef-fullscreen-host");
                document.body.classList.remove("erp-fullscreen-lock");
                home("MST");
            }
        };

        // Build 6 Tab Buttons + 6 Section Cards with in-card Tab Verified Lock & Previous/Next Tab Row
        TABS.forEach((t, idx) => {
            const tabBtn = el("button", idx === 0 ? "active" : "");
            tabBtn.type = "button";
            tabBtn.dataset.cstTab = t.id;
            tabBtn.setAttribute("role", "tab");
            tabBtn.setAttribute("aria-selected", idx === 0 ? "true" : "false");
            const spanLbl = el("span", "", `${t.badge} · ${t.title.toUpperCase()}`);
            const tick = el("span", "ef-tab-verified-dot", "🔒");
            tick.hidden = true;
            tick.dataset.tabVerifiedDot = t.id;
            tabBtn.append(spanLbl, tick);
            tabBtn.onclick = () => switchTab(t.id);
            tabBar.appendChild(tabBtn);

            const sec = el("section", "ef-page ef-section-card");
            sec.dataset.cstPage = t.id;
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
                        <span class="ef-section-pill" data-cst-section-count="${t.id}">0 / 0 Filled</span>
                        ${idx < 5 ? '<label class="cst-maker-confirm"><input type="checkbox" data-maker-confirm="'+t.id+'"><span>MAKER SELF-CHECK · I CONFIRM THIS TAB</span></label>' : ''}
                    </div>
                </div>
                <div class="ef-section-card-body" id="cstBody_${t.id}"></div>
                <div class="ef-tab-card-footer">
                    <div class="ef-tab-card-nav">
                        <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-cst-prev="${t.id}" ${idx === 0 ? "hidden" : ""}>← PREV</button>
                        <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-cst-next="${t.id}" ${idx === TABS.length - 1 ? "hidden" : ""}>NEXT →</button>
                    </div>
                </div>
            `;
            pagesHost.appendChild(sec);
            const makerConfirm = sec.querySelector("[data-maker-confirm]");
            if (makerConfirm) {
                makerConfirm.checked = Boolean(tabVerifications[t.id]);
                makerConfirm.addEventListener("change", () => { tabVerifications[t.id] = makerConfirm.checked; refreshProgress(); });
            }
            sec.querySelector(`[data-cst-prev="${t.id}"]`)?.addEventListener("click", () => {
                if (idx > 0) switchTab(TABS[idx - 1].id);
            });
            sec.querySelector(`[data-cst-next="${t.id}"]`)?.addEventListener("click", () => {
                if (idx < TABS.length - 1) switchTab(TABS[idx + 1].id);
            });
        });

        // TAB 1: BASIC IDENTITY
        document.getElementById("cstBody_tab1").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>CUSTOMER ID (AUTO)</span><input id="cst_customer_code" readonly placeholder="Auto-generated (STD: CST-2026-0001)"></label>
                <label class="ef-field"><span>CUSTOMER NAME *</span><input id="cst_customer_name" required maxlength="250" placeholder="Registered legal customer name"></label>
                <label class="ef-field"><span>BRANCH / OFFICE LOCATION *</span><select id="cst_branch_id"></select></label>
                <label class="ef-field"><span>CUSTOMER TYPE</span>
                    <select id="cst_customer_type">
                        <option value="">Select Type</option>
                        <option>Shipper</option><option>Consignee</option><option>Broker</option><option>Freight Forwarder</option><option>Corporate</option>
                    </select>
                </label>
                <label class="ef-field"><span>LEGAL ENTITY TYPE</span>
                    <select id="cst_legal_entity_type">
                        <option value="">Select Legal Entity</option>
                        <option>Proprietorship</option><option>Partnership</option><option>LLP</option><option>Pvt Ltd</option><option>Public Ltd</option>
                    </select>
                </label>
                <label class="ef-field"><span>TRADE NAME</span><input id="cst_trade_name" maxlength="250" placeholder="Commercial / brand name"></label>
                <div class="ef-field ef-customer">
                    <span>GROUP / PARENT COMPANY</span>
                    <input id="cst_group_parent_company" autocomplete="off" maxlength="250" placeholder="Search or enter parent group">
                    <div id="cstGroupSuggest" class="ef-suggest" hidden></div>
                </div>
                <label class="ef-field"><span>CUSTOMER STATUS · CONTROLLED BY VERIFICATION</span>
                    <input id="cst_customer_status" type="text" value="Pending Verification" readonly>
                </label>
                <label class="ef-field"><span>CUSTOMER SINCE</span><input id="cst_customer_since" type="date"></label>
                <label class="ef-field"><span>INDUSTRY / BUSINESS SECTOR</span>
                    <select id="cst_industry_sector">
                        <option value="">Select Sector</option>
                        ${INDUSTRIES.map(ind => `<option>${ind}</option>`).join("")}
                    </select>
                </label>
                <label class="ef-field"><span>WEBSITE (URL)</span><input id="cst_website" type="url" maxlength="250" placeholder="https://example.com"></label>
                <label class="ef-field"><span>CUSTOMER CATEGORY</span>
                    <select id="cst_customer_category">
                        <option value="">Select Category</option>
                        <option value="A">Category A (Key Account)</option>
                        <option value="B">Category B (Standard)</option>
                        <option value="C">Category C (Occasional)</option>
                    </select>
                </label>
                <label class="ef-field"><span>CUSTOMER SOURCE</span>
                    <select id="cst_customer_source">
                        <option value="">Select Source</option>
                        <option>Direct Corporate Tie-up</option><option>Sales Team</option><option>Reference</option>
                        <option>Website</option><option>Tender</option><option>Broker Network</option><option>Other</option>
                    </select>
                </label>
            </div>
        `;

        // TAB 2: CONTACT DETAILS
        document.getElementById("cstBody_tab2").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>PRIMARY CONTACT PERSON *</span><input id="cst_primary_contact_person" required maxlength="160" placeholder="Full name"></label>
                <label class="ef-field"><span>DESIGNATION</span><input id="cst_designation" maxlength="120" placeholder="e.g. Logistics Manager"></label>
                <label class="ef-field"><span>MOBILE NUMBER *</span><input id="cst_mobile_number" type="tel" required maxlength="20" placeholder="+91 98XXXXXXXX"></label>
                <label class="ef-field"><span>ALTERNATE MOBILE</span><input id="cst_alternate_mobile" type="tel" maxlength="20" placeholder="Alternate contact"></label>
                <label class="ef-field"><span>EMAIL ADDRESS *</span><input id="cst_email_address" type="email" required maxlength="180" placeholder="contact@company.com"></label>
                <label class="ef-field"><span>ALTERNATE EMAIL</span><input id="cst_alternate_email" type="email" maxlength="180" placeholder="accounts@company.com"></label>
                <label class="ef-field"><span>LANDLINE</span><input id="cst_landline" type="tel" maxlength="30" placeholder="033-XXXXXXXX"></label>
                <label class="ef-field"><span>WHATSAPP NUMBER</span><input id="cst_whatsapp_number" type="tel" maxlength="20" placeholder="WhatsApp updates number"></label>
            </div>
        `;

        // TAB 3: ADDRESS & LOCATIONS
        document.getElementById("cstBody_tab3").innerHTML = `
            <div class="ef-grid ef-grid-4">
                <label class="ef-field"><span>PIN CODE (6 DIGITS)</span>
                    <input id="cst_pin_code" maxlength="6" placeholder="e.g. 700001">
                    <small id="cstPinStatus" class="ef-pin-hint"></small>
                </label>
                <label class="ef-field"><span>STATE</span><input id="cst_state" maxlength="100" placeholder="Auto-fetched or manual"></label>
                <label class="ef-field"><span>DISTRICT</span><input id="cst_district" maxlength="100" placeholder="District"></label>
                <label class="ef-field"><span>CITY</span><input id="cst_city" maxlength="100" placeholder="City"></label>
                <label class="ef-field"><span>COUNTRY</span><input id="cst_country" value="India" maxlength="80"></label>
                <label class="ef-field ef-full"><span>REGISTERED ADDRESS</span><textarea id="cst_registered_address" rows="2" maxlength="600" placeholder="Full registered office address"></textarea></label>
                <div class="ef-field ef-full">
                    <label class="ef-checkbox-card">
                        <span><input type="checkbox" id="cst_same_as_registered"> BILLING ADDRESS SAME AS REGISTERED ADDRESS</span>
                    </label>
                </div>
                <label class="ef-field ef-full"><span>BILLING ADDRESS</span><textarea id="cst_billing_address" rows="2" maxlength="600" placeholder="Billing / invoicing address"></textarea></label>
            </div>
            <div class="ef-repeater-header">
                <div>
                    <h4>MULTIPLE BRANCH / PLANT ADDRESSES</h4>
                    <p>Add additional dispatch plants, warehouses, or regional billing offices</p>
                </div>
                <button type="button" id="cstAddBranchAddrBtn" class="erp-btn erp-btn-secondary">+ Add Branch Address</button>
            </div>
            <div id="cstBranchAddrList" class="ef-repeater-list"></div>
        `;

        // TAB 4: STATUTORY KYC, BANK & COMPLIANCE
        const bodyTab4 = document.getElementById("cstBody_tab4");
        bodyTab4.innerHTML = `
            <p class="ef-hint">Select <strong>YES / NO</strong> for each statutory document. Selecting <strong>NO</strong> freezes its inputs; selecting <strong>YES</strong> unlocks document number, attachment upload, verification status, risk remark, and verifier ID.</p>
            <div id="cstKycRows"></div>
            <div class="ef-bank-card" id="cstBankCard"></div>
            <div id="cstOtherDocuments"></div>
        `;

        // TAB 5: CREDIT & FINANCIAL TERMS
        document.getElementById("cstBody_tab5").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>PAYMENT TERMS</span>
                    <select id="cst_payment_terms">
                        <option value="Advance">Advance</option>
                        <option value="Against Delivery">Against Delivery</option>
                        <option value="Credit" selected>Credit</option>
                    </select>
                </label>
                <label class="ef-field"><span>CREDIT DAYS</span><input id="cst_credit_days" type="number" min="0" step="1" value="30" placeholder="e.g. 30"></label>
                <label class="ef-field"><span>CREDIT LIMIT</span><input id="cst_credit_limit" type="number" min="0" step="0.01" value="0" placeholder="Approved limit"></label>
                <label class="ef-field"><span>DEFAULT CURRENCY</span>
                    <select id="cst_default_currency">
                        <option value="INR">INR (₹)</option>
                        <option value="USD">USD ($)</option>
                    </select>
                </label>
                <label class="ef-field"><span>TDS APPLICABLE</span>
                    <select id="cst_tds_applicable">
                        <option value="false">No</option>
                        <option value="true">Yes</option>
                    </select>
                </label>
                <label class="ef-field"><span>TDS SECTION</span>
                    <select id="cst_tds_section" disabled>
                        <option value="">Select Section</option>
                        <option value="194C">194C (Contractors)</option>
                        <option value="194J">194J (Professional)</option>
                        <option value="194Q">194Q (Purchase of Goods)</option>
                    </select>
                </label>
                <label class="ef-field"><span>GST TREATMENT</span>
                    <select id="cst_gst_treatment">
                        <option value="Registered">Registered</option>
                        <option value="Unregistered">Unregistered</option>
                        <option value="SEZ">SEZ</option>
                        <option value="Composition">Composition</option>
                    </select>
                </label>
                <label class="ef-field"><span>DEFAULT BILLING CYCLE</span>
                    <select id="cst_default_billing_cycle">
                        <option value="Per Trip">Per Trip</option>
                        <option value="Weekly">Weekly</option>
                        <option value="Fortnightly">Fortnightly</option>
                        <option value="Monthly" selected>Monthly</option>
                    </select>
                </label>
                <label class="ef-field"><span>TURNOVER OF LAST 2 YEARS (INR)</span><input id="cst_turnover_last_2_years" type="number" min="0" step="0.01" placeholder="e.g. 50000000"></label>
                <label class="ef-field"><span>PROJECTED MONTHLY BUSINESS (INR)</span><input id="cst_projected_monthly_business" type="number" min="0" step="0.01" placeholder="e.g. 1000000"></label>
            </div>
            <div class="ef-agreement-callout">
                <div>
                    <strong>CUSTOMER CREDIT FACILITY &amp; PAYMENT UNDERTAKING AGREEMENT</strong>
                    <p>Auto-generate a ready-to-print A4 legal undertaking pulling First Party company details, Second Party customer KYC/GSTIN, approved credit days, and credit limit across all 10 clauses.</p>
                </div>
                <button type="button" id="cstTab5AgreementBtn" class="erp-btn erp-btn-primary">GENERATE CREDIT AGREEMENT</button>
            </div>
        `;

        // TAB 6: ENTRY AUDIT DETAILS
        document.getElementById("cstBody_tab6").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>CREATED BY (AUTO)</span><input id="cst_created_by" readonly placeholder="Auto on save"></label>
                <label class="ef-field"><span>CREATED DATE (AUTO)</span><input id="cst_created_at" readonly placeholder="Auto on save"></label>
                <label class="ef-field"><span>MODIFIED BY (AUTO)</span><input id="cst_modified_by" readonly placeholder="Auto on save"></label>
                <label class="ef-field"><span>MODIFIED DATE (AUTO)</span><input id="cst_modified_at" readonly placeholder="Auto on save"></label>
            </div>
        `;

        async function loadDocumentTypes() {
            try { const data=await api("/api/cst/document-types"); documentTypeOptions=data.types||[]; }
            catch { documentTypeOptions=[{type_code:"OTHER",type_name:"Other"}]; }
            renderOtherDocuments();
        }

        function renderOtherDocuments() {
            const host=document.getElementById("cstOtherDocuments");
            if(!host)return;
            host.replaceChildren();
            const frozen=formMode==="view"||isTabLocked("tab4");
            const head=el("div","cst-other-doc-head");
            head.append(el("h4","","SECTION C · OTHER DOCUMENTS (DYNAMIC LIST)"));
            const add=el("button","erp-btn erp-btn-secondary","+ ADD DOCUMENT");add.type="button";add.disabled=frozen;
            add.onclick=()=>{otherDocuments.push({documentKey:"OTHER_DOCUMENT_"+(otherDocuments.length+1),name:"",documentType:"OTHER",documentNumber:"",attachment:null});renderOtherDocuments();};
            head.append(add);host.append(head);
            if(!otherDocuments.length){host.append(el("p","ef-hint","No additional documents added."));return;}
            const table=el("table","cst-compliance-matrix cst-other-doc-table");
            const thead=el("thead");thead.innerHTML="<tr><th>NAME OF DOCUMENT</th><th>DOCUMENT TYPE</th><th>DOCUMENT NUMBER</th><th>FILE ATTACHMENT</th><th>ACTION</th></tr>";
            const tbody=el("tbody");
            otherDocuments.forEach((doc,index)=>{
                const row=el("tr");
                const nameCell=el("td");const name=el("input");name.value=doc.name||"";name.placeholder="Custom document name";name.disabled=frozen;name.oninput=()=>{doc.name=name.value;};nameCell.append(name);
                const typeCell=el("td");const type=el("select");
                (documentTypeOptions.length?documentTypeOptions:[{type_code:"OTHER",type_name:"Other"}]).forEach(opt=>type.append(new Option(opt.type_name,opt.type_code)));
                type.value=doc.documentType||"OTHER";type.disabled=frozen;type.onchange=()=>{doc.documentType=type.value;};typeCell.append(type);
                const numberCell=el("td");const number=el("input");number.value=doc.documentNumber||"";number.placeholder="Document number";number.disabled=frozen;number.oninput=()=>{doc.documentNumber=number.value.toUpperCase();};numberCell.append(number);
                const fileCell=el("td");const file=el("input");file.type="file";file.accept=".pdf,.jpg,.jpeg,.png,.webp";file.disabled=frozen;file.onchange=async()=>{const selected=file.files?.[0];if(!selected)return;try{doc.attachment=await readAttachmentFile(selected);renderOtherDocuments();}catch(err){file.value="";status(root,err.message,"error");}};fileCell.append(file,el("small","ef-file-meta",doc.attachment?.name||"No file attached"));
                if(doc.attachment?.fileUrl){const link=el("a","cst-verify-doc-link","PREVIEW");link.href=doc.attachment.fileUrl;link.target="_blank";link.rel="noopener noreferrer";fileCell.append(link);}
                const actionCell=el("td");const remove=el("button","erp-btn erp-btn-ghost ef-btn-sm","REMOVE");remove.type="button";remove.disabled=frozen;remove.onclick=()=>{otherDocuments.splice(index,1);renderOtherDocuments();};actionCell.append(remove);
                row.append(nameCell,typeCell,numberCell,fileCell,actionCell);tbody.append(row);
            });
            table.append(thead,tbody);host.append(table);
        }

        // Build Tab 4 KYC Rows & Bank Card
        function renderKycAndBank() {
            const kycBox = document.getElementById("cstKycRows");
            kycBox.replaceChildren();
            const tab4Frozen = formMode === "view" || isTabLocked("tab4");
            const sectionA = el("section","cst-compliance-section");
            sectionA.append(el("h4","","SECTION A · STANDARD STATUTORY DOCUMENTS"));
            const table = el("table","cst-compliance-matrix");
            const thead = el("thead");
            thead.innerHTML = "<tr><th>DOCUMENT NAME</th><th>APPLICABLE</th><th>DOCUMENT NUMBER</th><th>FILE ATTACHMENT (PDF / JPG)</th><th>STATUS</th></tr>";
            const tbody = el("tbody");
            KYC_DEFS.forEach(def => {
                const state = kycState[def.key] || (kycState[def.key] = { applicable:false,docNumber:"",attachment:null,verificationStatus:"Pending",riskRemark:"Clear",verifiedBy:"" });
                const row = el("tr",state.applicable?"":"is-frozen");
                const nameCell = el("td"); nameCell.append(el("strong","",def.label+(def.key==="pan"?" *":"")));
                const applicableCell = el("td");
                const yesNo = el("select","cst-doc-applicable");
                yesNo.innerHTML = "<option value=\"true\">YES</option><option value=\"false\">NO</option>";
                yesNo.value = state.applicable ? "true" : "false";
                yesNo.disabled = tab4Frozen || def.key==="pan";
                yesNo.onchange = () => { state.applicable = yesNo.value==="true"; if(!state.applicable){state.docNumber="";state.attachment=null;state.verificationStatus="Pending";} renderKycAndBank();refreshProgress(); };
                applicableCell.append(yesNo);
                const numberCell = el("td");
                const numberInput = el("input","cst-doc-number");numberInput.value=state.docNumber||"";numberInput.placeholder=def.placeholder;numberInput.disabled=tab4Frozen||!state.applicable;numberInput.required=state.applicable;
                numberInput.oninput=()=>{state.docNumber=numberInput.value.toUpperCase();refreshProgress();};numberCell.append(numberInput);
                const fileCell = el("td");
                const fileInput = el("input","cst-doc-file");fileInput.type="file";fileInput.accept=".pdf,.jpg,.jpeg,.png,.webp";fileInput.disabled=tab4Frozen||!state.applicable;fileInput.required=state.applicable;
                const fileMeta = el("small","ef-file-meta",state.attachment?.name||"No file attached");
                fileInput.onchange=async()=>{const file=fileInput.files?.[0];if(!file)return;try{state.attachment=await readAttachmentFile(file);renderKycAndBank();refreshProgress();status(root,"ATTACHED "+file.name+" · "+def.label,"success");}catch(err){fileInput.value="";status(root,err.message,"error");}};
                fileCell.append(fileInput,fileMeta);
                if(state.attachment?.fileUrl){const preview=el("a","cst-verify-doc-link","PREVIEW SAVED FILE");preview.href=state.attachment.fileUrl;preview.target="_blank";preview.rel="noopener noreferrer";fileCell.append(preview);}
                const statusCell=el("td");const ready=state.applicable&&Boolean(String(state.docNumber||"").trim())&&Boolean(state.attachment?.name);
                statusCell.append(el("span","cst-doc-status "+(ready?"is-ready":state.applicable?"is-required":"is-na"),!state.applicable?"NOT APPLICABLE":ready?"READY TO SUBMIT":"REQUIRED"));
                row.append(nameCell,applicableCell,numberCell,fileCell,statusCell);tbody.append(row);
            });
            table.append(thead,tbody);sectionA.append(table);kycBox.append(sectionA);
            const sectionC = document.getElementById("cstOtherDocuments");
            if(sectionC) renderOtherDocuments();

            // Bank Details Card
            const bankCard = document.getElementById("cstBankCard");
            bankCard.replaceChildren();
            bankCard.className = "ef-bank-card" + (bankState.applicable ? "" : " is-frozen");
            const bDisabled = tab4Frozen || !bankState.applicable;

            const bHead = el("div", "ef-kyc-row-head");
            bHead.append(el("strong", "", "BANK DETAILS & CANCELLED CHEQUE COMPLIANCE"));
            const bYn = el("select", "ef-kyc-yn");
            bYn.innerHTML = `<option value="false">NO</option><option value="true">YES</option>`;
            bYn.value = bankState.applicable ? "true" : "false";
            bYn.disabled = tab4Frozen;
            bYn.onchange = () => {
                bankState.applicable = bYn.value === "true";
                if (!bankState.applicable) bankState = defaultBankState();
                renderKycAndBank();
                refreshProgress();
            };
            bHead.append(bYn);

            const bGrid = el("div", "ef-grid ef-grid-3");
            const addBankField = (label, key, placeholder, type = "text") => {
                const wrap = el("label", "ef-field");
                wrap.append(el("span", "", label));
                if (type === "accountType") {
                    const sel = el("select");
                    sel.innerHTML = `<option>Current</option><option>Savings</option><option>OD / CC</option>`;
                    sel.value = bankState[key] || "Current";
                    sel.disabled = bDisabled;
                    sel.onchange = () => { bankState[key] = sel.value; };
                    wrap.append(sel);
                } else if (type === "verificationStatus") {
                    const sel = el("select");
                    sel.innerHTML = `<option>Pending</option><option>Verified</option><option>Rejected</option>`;
                    sel.value = bankState[key] || "Pending";
                    sel.disabled = bDisabled;
                    sel.onchange = () => { bankState[key] = sel.value; };
                    wrap.append(sel);
                } else if (type === "riskRemark") {
                    const sel = el("select");
                    sel.innerHTML = `<option>Clear</option><option>Minor Issue</option><option>High Risk</option>`;
                    sel.value = bankState[key] || "Clear";
                    sel.disabled = bDisabled;
                    sel.onchange = () => { bankState[key] = sel.value; };
                    wrap.append(sel);
                } else {
                    const inp = el("input");
                    inp.value = bankState[key] || "";
                    inp.placeholder = placeholder || "";
                    inp.disabled = bDisabled;
                    inp.oninput = () => { bankState[key] = inp.value; refreshProgress(); };
                    wrap.append(inp);
                }
                bGrid.append(wrap);
            };
            addBankField("BANK NAME", "bankName", "e.g. HDFC Bank Ltd");
            addBankField("ACCOUNT NUMBER", "accountNumber", "Account Number");
            addBankField("ACCOUNT TYPE", "accountType", "", "accountType");
            addBankField("IFSC CODE", "ifscCode", "e.g. HDFC0000014");
            addBankField("RTGS / NEFT CODE", "rtgsNeftCode", "IFSC / RTGS routing code");


            const chqWrap = el("div", "ef-field");
            chqWrap.append(el("span", "", "CANCELLED CHEQUE ATTACHMENT"));
            const chqInp = el("input");
            chqInp.type = "file";
            chqInp.accept = ".pdf,.jpg,.jpeg,.png,.webp";
            chqInp.disabled = bDisabled;
            const chqMeta = el("small", "ef-file-meta", bankState.cancelledCheque?.name ? `${bankState.cancelledCheque.name} (${Math.max(1, Math.round((bankState.cancelledCheque.size || 0) / 1024))} KB)` : "No cheque attached");
            chqInp.onchange = async () => {
                const f = chqInp.files?.[0];
                if (!f) return;
                try {
                    bankState.cancelledCheque = await readAttachmentFile(f);
                    renderKycAndBank();
                    status(root, `Attached ${f.name} as cancelled cheque`, "success");
                } catch (err) {
                    chqInp.value = "";
                    status(root, err.message, "error");
                }
            };
            chqWrap.append(chqInp, chqMeta);
            bGrid.append(chqWrap);
            bankCard.append(bHead, bGrid);
        }

        // Repeatable Branch / Plant Addresses
        function renderBranchAddresses() {
            const list = document.getElementById("cstBranchAddrList");
            list.replaceChildren();
            const tab3Frozen = formMode === "view" || isTabLocked("tab3");
            if (!branchAddresses.length) {
                list.append(el("p", "ef-hint", "No additional branch or plant locations added yet."));
                return;
            }
            branchAddresses.forEach((addr, idx) => {
                const card = el("div", "ef-repeater-card");
                const head = el("div", "ef-repeater-card-head");
                head.append(el("strong", "", `Branch / Plant Location #${idx + 1}`));
                if (!tab3Frozen) {
                    const rm = el("button", "erp-btn erp-btn-ghost ef-btn-sm", "Remove");
                    rm.type = "button";
                    rm.dataset.tip = "Remove this branch or plant address card";
                    rm.onclick = () => { branchAddresses.splice(idx, 1); renderBranchAddresses(); refreshProgress(); };
                    head.append(rm);
                }
                const grid = el("div", "ef-grid ef-grid-4");
                const inputsMap = {};
                let pinHintEl = null;
                let pinSeq = 0;

                const triggerPinFetch = async (pinRaw) => {
                    const pin = String(pinRaw || "").replace(/\D/g, "").slice(0, 6);
                    addr.pinCode = pin;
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
                            if (res.district) addr.district = res.district;
                            if (res.city) addr.city = res.city;
                            if (res.state) addr.state = res.state;
                            if (res.country) addr.country = res.country;
                            if (inputsMap.district) inputsMap.district.value = addr.district || "";
                            if (inputsMap.city) inputsMap.city.value = addr.city || "";
                            if (inputsMap.state) inputsMap.state.value = addr.state || "";
                            if (inputsMap.country) inputsMap.country.value = addr.country || "India";
                            if (pinHintEl) pinHintEl.textContent = res.city ? `Found: ${res.city}, ${res.state}` : `State: ${res.state}`;
                            refreshProgress();
                        } else if (pinHintEl) {
                            pinHintEl.textContent = "PIN not found — enter manually";
                        }
                    } catch {
                        if (seq === pinSeq && pinHintEl) pinHintEl.textContent = "Lookup failed — enter manually";
                    }
                };

                const addF = (label, key, placeholder, full = false) => {
                    const w = el("label", "ef-field" + (full ? " ef-full" : ""));
                    w.append(el("span", "", label));
                    const inp = el("input");
                    inp.value = addr[key] || "";
                    inp.placeholder = placeholder || "";
                    inp.disabled = tab3Frozen;
                    inputsMap[key] = inp;
                    inp.oninput = () => {
                        addr[key] = inp.value;
                        if (key === "pinCode") {
                            const digits = inp.value.replace(/\D/g, "").slice(0, 6);
                            inp.value = digits;
                            addr.pinCode = digits;
                            if (digits.length === 6) triggerPinFetch(digits);
                            else if (pinHintEl) pinHintEl.textContent = "";
                        }
                    };
                    if (key === "pinCode") {
                        inp.maxLength = 6;
                        pinHintEl = el("small", "ef-pin-hint");
                        w.append(inp, pinHintEl);
                    } else {
                        w.append(inp);
                    }
                    grid.append(w);
                };
                addF("LOCATION / PLANT NAME", "locationName", "e.g. Durgapur Plant");
                addF("PIN CODE (6 DIGITS)", "pinCode", "6-digit PIN");
                addF("CITY", "city", "City");
                addF("DISTRICT", "district", "District");
                addF("STATE", "state", "State");
                addF("COUNTRY", "country", "India");
                addF("FULL ADDRESS", "address", "Plot / Street / Industrial Area", true);
                card.append(head, grid);
                list.append(card);
            });
        }

        document.getElementById("cstAddBranchAddrBtn").onclick = () => {
            if (formMode === "view" || isTabLocked("tab3")) return;
            branchAddresses.push({ locationName: "", pinCode: "", address: "", city: "", district: "", state: "", country: "India" });
            renderBranchAddresses();
        };

        // Group / Parent Company searchable dropdown
        const groupInput = document.getElementById("cst_group_parent_company");
        const groupBox = document.getElementById("cstGroupSuggest");
        groupInput.addEventListener("input", () => {
            const q = groupInput.value.trim().toLowerCase();
            if (!q) { groupBox.hidden = true; return; }
            const poolNames = [...new Set([
                ...customersList.map(c => c.group_parent_company).filter(Boolean),
                ...customersList.map(c => c.customer_name).filter(Boolean)
            ])].filter(name => name.toLowerCase().includes(q)).slice(0, 8);
            groupBox.replaceChildren();
            poolNames.forEach(name => {
                const b = el("button", "ef-suggestion", name);
                b.type = "button";
                b.onclick = () => { groupInput.value = name; groupBox.hidden = true; };
                groupBox.append(b);
            });
            groupBox.hidden = !poolNames.length;
        });
        document.addEventListener("click", e => {
            if (!e.target.closest?.("#cst_group_parent_company, #cstGroupSuggest")) groupBox.hidden = true;
        });

        // Same as Registered Address sync
        const sameAddrCb = document.getElementById("cst_same_as_registered");
        const regAddrEl = document.getElementById("cst_registered_address");
        const billAddrEl = document.getElementById("cst_billing_address");
        function syncBillingAddr() {
            if (sameAddrCb.checked) {
                billAddrEl.value = regAddrEl.value;
                billAddrEl.readOnly = true;
            } else {
                billAddrEl.readOnly = false;
            }
        }
        sameAddrCb.addEventListener("change", () => { syncBillingAddr(); refreshProgress(); });
        regAddrEl.addEventListener("input", () => { if (sameAddrCb.checked) billAddrEl.value = regAddrEl.value; });

        // TDS Applicable toggle
        const tdsAppEl = document.getElementById("cst_tds_applicable");
        const tdsSecEl = document.getElementById("cst_tds_section");
        function syncTds() {
            const yes = tdsAppEl.value === "true";
            tdsSecEl.dataset.ruleDisabled = yes ? "" : "1";
            tdsSecEl.disabled = formMode === "view" || isTabLocked("tab5") || !yes;
            if (!yes) tdsSecEl.value = "";
        }
        tdsAppEl.addEventListener("change", () => { syncTds(); refreshProgress(); });

        // PIN Auto-Fetch for Main Customer Address
        const pinEl = document.getElementById("cst_pin_code");
        const pinHint = document.getElementById("cstPinStatus");
        let mainPinSeq = 0;
        pinEl.addEventListener("input", async () => {
            const pin = pinEl.value.replace(/\D/g, "").slice(0, 6);
            pinEl.value = pin;
            mainPinSeq++;
            const seq = mainPinSeq;
            if (pin.length !== 6) { pinHint.textContent = ""; return; }
            pinHint.textContent = "Checking PIN Code...";
            try {
                const res = window.erpLookupPincode ? await window.erpLookupPincode(pin) : { ok: false };
                if (seq !== mainPinSeq) return;
                if (res.ok) {
                    if (res.district) document.getElementById("cst_district").value = res.district;
                    if (res.city) document.getElementById("cst_city").value = res.city;
                    if (res.state) document.getElementById("cst_state").value = res.state;
                    if (res.country) document.getElementById("cst_country").value = res.country;
                    pinHint.textContent = res.city
                        ? `Found: ${res.city}, ${res.state}`
                        : `State detected: ${res.state} (Enter City)`;
                    refreshProgress();
                } else {
                    pinHint.textContent = "PIN not found — enter manually";
                }
            } catch {
                if (seq === mainPinSeq) pinHint.textContent = "Lookup failed — enter manually";
            }
        });

        function applyTabLock(tabId) {
            const page = root.querySelector(`[data-cst-page="${tabId}"]`);
            if (!page) return;
            const locked = isTabLocked(tabId);
            const ro = formMode === "view";
            const meta = tabLockMeta[tabId] || { verified: locked, verifiedBy: "", verifiedAt: "" };
            const body = document.getElementById("cstBody_" + tabId);
            if (body) {
                body.querySelectorAll("input, select, textarea, button").forEach(ctrl => {
                    if (ctrl.id === "cstTab5AgreementBtn") {
                        ctrl.disabled = false;
                        return;
                    }
                    ctrl.disabled = ro || locked;
                });
            }
            page.classList.toggle("is-tab-locked", locked);
            const makerConfirm = page.querySelector("[data-maker-confirm]");
            if (makerConfirm) { makerConfirm.checked = Boolean(tabVerifications[tabId]); makerConfirm.disabled = ro; }
            const cb = document.getElementById("cstVerify_" + tabId);
            if (cb) {
                cb.checked = locked;
                cb.disabled = ro || locked;
            }
            const badge = document.getElementById("cstLockBadge_" + tabId);
            if (badge) {
                badge.hidden = !locked;
                if (locked) {
                    const who = meta.verifiedBy || getUserStamp().label;
                    const when = fmtShortStamp(meta.verifiedAt);
                    badge.textContent = `🔒 LOCKED · Verified by ${who}${when ? " · " + when : ""}`;
                } else {
                    badge.textContent = "";
                }
            }
            const unlockBtn = document.getElementById("cstUnlock_" + tabId);
            if (unlockBtn) unlockBtn.hidden = ro || !locked;
            if (tabId === "tab3") {
                const addBtn = document.getElementById("cstAddBranchAddrBtn");
                if (addBtn) addBtn.hidden = ro || locked;
                syncBillingAddr();
                renderBranchAddresses();
            } else if (tabId === "tab4") {
                renderKycAndBank();
            } else if (tabId === "tab5") {
                syncTds();
            }
        }

        function switchTab(id) {
            activeTab = id;
            root.querySelectorAll("[data-cst-page]").forEach(p => { p.hidden = p.dataset.cstPage !== id; });
            root.querySelectorAll("[data-cst-tab]").forEach(b => {
                const isActive = b.dataset.cstTab === id;
                b.classList.toggle("active", isActive);
                b.setAttribute("aria-selected", isActive ? "true" : "false");
            });
            host.scrollTo?.(0, 0);
        }

        function refreshProgress() {
            let totalAll = 0, filledAll = 0;
            TABS.forEach(t => {
                const body = document.getElementById("cstBody_" + t.id);
                const fields = Array.from(body.querySelectorAll("input, select, textarea"))
                    .filter(f => !f.dataset.ruleDisabled && !f.readOnly && f.type !== "file" && f.type !== "button" && f.type !== "checkbox");
                if (t.id === "tab4") {
                    const applicableDocs = KYC_DEFS.filter(d => kycState[d.key]?.applicable);
                    const total4 = applicableDocs.length * 2 + (bankState.applicable ? 6 : 0) + otherDocuments.length * 3;
                    const filled4 = applicableDocs.reduce((n,d)=>n+Number(Boolean(String(kycState[d.key]?.docNumber||"").trim()))+Number(Boolean(kycState[d.key]?.attachment?.name)),0)
                        + (bankState.applicable ? [bankState.bankName,bankState.accountNumber,bankState.ifscCode,bankState.cancelledCheque?.name].filter(v=>String(v||"").trim()!=="").length : 0)
                        + otherDocuments.reduce((n,d)=>n+Number(Boolean(d.name))+Number(Boolean(d.documentNumber))+Number(Boolean(d.attachment?.name)),0);
                    totalAll += Math.max(1, total4);
                    filledAll += total4 ? filled4 : 0;
                    const pill = root.querySelector(`[data-cst-section-count="${t.id}"]`);
                    if (pill) {
                        pill.textContent = total4 ? `${filled4} / ${total4} Filled` : "Configure YES/NO";
                        pill.classList.toggle("is-complete", total4 > 0 && filled4 === total4);
                    }
                } else {
                    const filled = fields.filter(f => String(f.value || "").trim() !== "").length;
                    totalAll += fields.length;
                    filledAll += filled;
                    const pill = root.querySelector(`[data-cst-section-count="${t.id}"]`);
                    if (pill) {
                        pill.textContent = `${filled} / ${fields.length} Filled`;
                        pill.classList.toggle("is-complete", fields.length > 0 && filled === fields.length);
                    }
                }
                const dot = root.querySelector(`[data-tab-verified-dot="${t.id}"]`);
                if (dot) dot.hidden = !tabVerifications[t.id];
            });
            const pct = totalAll ? Math.round((filledAll / totalAll) * 100) : 0;
            document.getElementById("cstOverallFill").style.width = pct + "%";
            document.getElementById("cstOverallPercent").textContent = pct + "%";
            document.getElementById("cstOverallCounts").textContent = `${filledAll} / ${totalAll} Fields Filled`;
            document.getElementById("cstProgressTrack").setAttribute("aria-valuenow", String(pct));
            document.getElementById("cstFormProgress").classList.toggle("is-complete", totalAll > 0 && filledAll === totalAll);
        }

        document.getElementById("cstForm").addEventListener("input", refreshProgress);
        document.getElementById("cstForm").addEventListener("change", refreshProgress);

        function showRegisterView() {
            regView.hidden = false;
            formView.hidden = true;
            if (verificationView) verificationView.hidden = true;
            if (companyCtx) companyCtx.hidden = false;
            editingCustomerId = null;
            editingSnapshot = null;
        }

        function setFormMode(mode) {
            formMode = mode;
            const ro = mode === "view";
            if (verificationView) verificationView.hidden = true;
            document.getElementById("cstFormModeTitle").textContent = mode === "new" ? "CREATE CUSTOMER" : mode === "edit" ? "EDIT CUSTOMER" : "VIEW CUSTOMER";
            document.getElementById("cstSaveBtn").hidden = ro;
            window.erpSetBtn?.(document.getElementById("cstSaveBtn"), "save", mode === "new" ? "SAVE" : "UPDATE", mode === "new" ? "Save new Customer" : "Save Customer changes");
            document.getElementById("cstResetBtn").hidden = ro;
            window.erpSetBtn?.(document.getElementById("cstCancelBtn"), ro ? "back" : "cancel", "", ro ? "Back to Customer Register" : "Cancel & return to Customer Register");
            TABS.forEach(t => applyTabLock(t.id));
        }

        function applyCustomerData(c) {
            const setVal = (id, v) => { const n = document.getElementById(id); if (n) n.value = v ?? ""; };
            setVal("cst_customer_code", c.customer_code || "");
            document.getElementById("cstCustomerCodeBadge").textContent = c.customer_code || "AUTO ON SAVE";
            setVal("cst_customer_name", c.customer_name || "");
            const activeBrId = window.erpBranch?.activeId?.() ? String(window.erpBranch.activeId()) : "";
            const defaultBr = branchesCatalog.find(b => b.is_default) || branchesCatalog[0];
            const wantedBrId = c.branch_id ? String(c.branch_id) : (activeBrId || (defaultBr ? String(defaultBr.branch_id) : ""));
            const brSel = document.getElementById("cst_branch_id");
            if (brSel && wantedBrId && Array.from(brSel.options).some(o => o.value === wantedBrId)) {
                brSel.value = wantedBrId;
            } else if (brSel && brSel.options.length) {
                brSel.selectedIndex = 0;
            }
            setVal("cst_customer_type", c.customer_type || "");
            setVal("cst_legal_entity_type", c.legal_entity_type || "");
            setVal("cst_trade_name", c.trade_name || "");
            setVal("cst_group_parent_company", c.group_parent_company || "");
            setVal("cst_customer_status", c.customer_status || "Pending Verification");
            setVal("cst_customer_since", c.customer_since ? String(c.customer_since).slice(0, 10) : "");
            setVal("cst_industry_sector", c.industry_sector || "");
            setVal("cst_website", c.website || "");
            setVal("cst_customer_category", c.customer_category || "");
            setVal("cst_customer_source", c.customer_source || "");
            setVal("cst_primary_contact_person", c.primary_contact_person || "");
            setVal("cst_designation", c.designation || "");
            setVal("cst_mobile_number", c.mobile_number || "");
            setVal("cst_alternate_mobile", c.alternate_mobile || "");
            setVal("cst_email_address", c.email_address || "");
            setVal("cst_alternate_email", c.alternate_email || "");
            setVal("cst_landline", c.landline || "");
            setVal("cst_whatsapp_number", c.whatsapp_number || "");
            setVal("cst_pin_code", c.pin_code || "");
            setVal("cst_state", c.state || "");
            setVal("cst_district", c.district || "");
            setVal("cst_city", c.city || "");
            setVal("cst_country", c.country || "India");
            setVal("cst_registered_address", c.registered_address || "");
            sameAddrCb.checked = Boolean(c.same_as_registered);
            setVal("cst_billing_address", c.billing_address || "");
            branchAddresses = Array.isArray(c.branch_addresses) ? JSON.parse(JSON.stringify(c.branch_addresses)) : [];

            kycState = defaultKycState();
            if (c.kyc_documents && typeof c.kyc_documents === "object") {
                KYC_DEFS.forEach(def => {
                    if (c.kyc_documents[def.key]) kycState[def.key] = { ...kycState[def.key], ...c.kyc_documents[def.key] };
                });
            }
            otherDocuments = Array.isArray(c.kyc_documents?.otherDocuments) ? JSON.parse(JSON.stringify(c.kyc_documents.otherDocuments)) : [];
            bankState = c.bank_details && typeof c.bank_details === "object" ? { ...defaultBankState(), ...c.bank_details } : defaultBankState();

            setVal("cst_payment_terms", c.payment_terms || "Credit");
            setVal("cst_credit_days", c.credit_days ?? 30);
            setVal("cst_credit_limit", c.credit_limit ?? 0);
            setVal("cst_default_currency", c.default_currency || "INR");
            setVal("cst_tds_applicable", c.tds_applicable ? "true" : "false");
            setVal("cst_tds_section", c.tds_section || "");
            setVal("cst_gst_treatment", c.gst_treatment || "Registered");
            setVal("cst_default_billing_cycle", c.default_billing_cycle || "Monthly");
            setVal("cst_turnover_last_2_years", c.turnover_last_2_years ?? "");
            setVal("cst_projected_monthly_business", c.projected_monthly_business ?? "");

            setVal("cst_created_by", c.created_by || "AUTO ON SAVE");
            setVal("cst_created_at", fmtDateTime(c.created_at));
            setVal("cst_modified_by", c.modified_by || "AUTO ON SAVE");
            setVal("cst_modified_at", fmtDateTime(c.modified_at));
            setVal("cst_overall_verification_status", c.overall_verification_status || "Pending");
            setVal("cst_verified_by", c.verified_by || "");
            setVal("cst_verification_date", c.verification_date ? fmtDateTime(c.verification_date) : "AUTO ON VERIFICATION");

            const savedMakerStatus = c.tab_verification_status && typeof c.tab_verification_status === "object" ? c.tab_verification_status : {};
            tabVerifications = { tab1: Boolean(savedMakerStatus.tab1?.confirmed ?? c.tab_verifications?.tab1), tab2: Boolean(savedMakerStatus.tab2?.confirmed ?? c.tab_verifications?.tab2), tab3: Boolean(savedMakerStatus.tab3?.confirmed ?? c.tab_verifications?.tab3), tab4: Boolean(savedMakerStatus.tab4?.confirmed ?? c.tab_verifications?.tab4), tab5: Boolean(savedMakerStatus.tab5?.confirmed ?? c.tab_verifications?.tab5), tab6: false };
            tabLockMeta = loadCstLockMeta(cid(), c.customer_id);
            TABS.forEach(t => {
                if (tabVerifications[t.id] && !tabLockMeta[t.id]?.verified) {
                    tabLockMeta[t.id] = { verified: true, verifiedBy: c.verified_by || c.modified_by || getUserStamp().label, verifiedAt: c.verification_date || c.modified_at || "" };
                }
            });
            pinHint.textContent = "";
            TABS.forEach(t => applyTabLock(t.id));
            refreshProgress();
        }

        function collectPayload() {
            const g = id => (document.getElementById(id)?.value || "").trim();
            return {
                customer_id: editingCustomerId || undefined,
                branch_id: g("cst_branch_id") ? Number(g("cst_branch_id")) : null,
                customer_name: g("cst_customer_name"),
                customer_type: g("cst_customer_type"),
                legal_entity_type: g("cst_legal_entity_type"),
                trade_name: g("cst_trade_name"),
                group_parent_company: g("cst_group_parent_company"),
                customer_status: g("cst_customer_status") || "Active",
                customer_since: g("cst_customer_since") || null,
                industry_sector: g("cst_industry_sector"),
                website: g("cst_website"),
                customer_category: g("cst_customer_category"),
                customer_source: g("cst_customer_source"),
                primary_contact_person: g("cst_primary_contact_person"),
                designation: g("cst_designation"),
                mobile_number: g("cst_mobile_number"),
                alternate_mobile: g("cst_alternate_mobile"),
                email_address: g("cst_email_address"),
                alternate_email: g("cst_alternate_email"),
                landline: g("cst_landline"),
                whatsapp_number: g("cst_whatsapp_number"),
                pin_code: g("cst_pin_code"),
                registered_address: g("cst_registered_address"),
                same_as_registered: sameAddrCb.checked,
                billing_address: sameAddrCb.checked ? g("cst_registered_address") : g("cst_billing_address"),
                state: g("cst_state"),
                district: g("cst_district"),
                city: g("cst_city"),
                country: g("cst_country") || "India",
                branch_addresses: branchAddresses,
                kyc_documents: { ...kycState, otherDocuments },
                bank_details: bankState,
                payment_terms: g("cst_payment_terms") || "Credit",
                credit_days: Number(g("cst_credit_days") || 0),
                credit_limit: Number(g("cst_credit_limit") || 0),
                default_currency: g("cst_default_currency") || "INR",
                tds_applicable: g("cst_tds_applicable") === "true",
                tds_section: g("cst_tds_section"),
                gst_treatment: g("cst_gst_treatment") || "Registered",
                default_billing_cycle: g("cst_default_billing_cycle") || "Monthly",
                turnover_last_2_years: g("cst_turnover_last_2_years") === "" ? null : Number(g("cst_turnover_last_2_years")),
                projected_monthly_business: g("cst_projected_monthly_business") === "" ? null : Number(g("cst_projected_monthly_business")),
                tab_verifications: tabVerifications,
                tab_verification_status: Object.fromEntries(["tab1","tab2","tab3","tab4","tab5"].map(key => [key,{confirmed:Boolean(tabVerifications[key])}])),
                other_documents: otherDocuments,
                overall_verification_status: g("cst_overall_verification_status") || "Pending",
                verified_by: g("cst_verified_by")
            };
        }

        async function openNewCustomer() {
            regView.hidden = true;
            formView.hidden = false;
            if (companyCtx) companyCtx.hidden = true;
            editingCustomerId = null;
            editingSnapshot = null;
            await loadBranchesCatalog(0);
            applyCustomerData({ customer_status: "Pending Verification", country: "India", payment_terms: "Credit", credit_days: 30, credit_limit: 0, default_currency: "INR", gst_treatment: "Registered", default_billing_cycle: "Monthly", overall_verification_status: "Pending" });
            setFormMode("new");
            switchTab("tab1");
            status(root, "NEW CUSTOMER REGISTRATION (CST-01)");
        }

        async function openCustomer(id, mode = "edit") {
            try {
                const res = await api("/api/cst/customers/" + id);
                companyContext = res.companyContext || companyContext;
                editingCustomerId = res.customer.customer_id;
                editingSnapshot = JSON.parse(JSON.stringify(res.customer));
                regView.hidden = true;
                formView.hidden = false;
                if (companyCtx) companyCtx.hidden = true;
                await loadBranchesCatalog(res.customer.branch_id || 0);
                applyCustomerData(res.customer);
                setFormMode(mode);
                switchTab("tab1");
                status(root, `${res.customer.customer_code} LOADED`, "success");
            } catch (err) {
                status(root, err.message, "error");
            }
        }

        // ==========================================
        // AUTO-GENERATED LEGAL CREDIT AGREEMENT (A4)
        // ==========================================
        function openCreditAgreementModal(customerData) {
            const existing = document.getElementById("cstAgreementDialog");
            if (existing) existing.remove();

            const c = customerData || collectPayload();
            const firstPartyName = companyContext?.company_legal_name || document.documentElement.dataset.activeCompanyName || "RAJA LOGISTICS PRIVATE LIMITED";
            const firstPartyAddr = formatAddressObj(companyContext);
            const firstPartyGst = companyContext?.gstin || "UNREGISTERED / NOT PROVIDED";

            const secondPartyName = c.customer_name || "CUSTOMER LEGAL NAME";
            const secondPartyAddr = [c.registered_address, c.city, c.district, c.state, c.pin_code ? "PIN - " + c.pin_code : "", c.country].filter(Boolean).join(", ") || "Customer Registered Address Not Provided";
            const secondPartyGst = (c.kyc_documents?.gstin?.applicable && c.kyc_documents.gstin.docNumber) ? c.kyc_documents.gstin.docNumber : (c.gstin_number || "NOT PROVIDED");
            const creditDays = Math.max(0, Number(c.credit_days ?? 30));
            const creditLimit = fmtINR(c.credit_limit ?? 0);
            const currency = c.default_currency || "INR";
            const defaultJurisdiction = companyContext?.registered_city || c.city || "Kolkata";
            const todayStr = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });

            const dialog = el("dialog", "cst-agreement-dialog");
            dialog.id = "cstAgreementDialog";
            dialog.innerHTML = `
                <div class="cst-agr-controls no-print">
                    <div class="cst-agr-controls-left">
                        <strong>A4 LEGAL AGREEMENT PREVIEW</strong>
                        <label>Overdue Interest (% p.a.) <input id="agrInterestInput" type="number" min="0" max="60" step="0.5" value="18"></label>
                        <label>Jurisdiction City <input id="agrJurisdictionInput" type="text" maxlength="80" value=""></label>
                    </div>
                    <div class="cst-agr-controls-right erp-act-dock">
                        <button type="button" id="agrPrintBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-tip="Print or save A4 Credit Agreement as PDF">${ic("print")}<span>PRINT / PDF</span></button>
                        <button type="button" id="agrCloseBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Close Agreement" data-tip="Close agreement preview">${ic("cancel")}</button>
                    </div>
                </div>
                <div class="cst-a4-sheet" id="cstA4Sheet">
                    <div class="cst-a4-header">
                        <div class="cst-a4-kicker">LEGAL UNDERTAKING &amp; CREDIT FACILITY DEED</div>
                        <h1>CUSTOMER CREDIT FACILITY &amp; PAYMENT UNDERTAKING AGREEMENT</h1>
                        <p id="agrEffectiveLine"></p>
                    </div>
                    <div class="cst-a4-parties">
                        <div class="cst-party-box">
                            <span>FIRST PARTY (SERVICE PROVIDER)</span>
                            <strong id="agrFirstName"></strong>
                            <p id="agrFirstAddr"></p>
                            <small id="agrFirstGst"></small>
                        </div>
                        <div class="cst-party-box">
                            <span>SECOND PARTY (CUSTOMER / BORROWER)</span>
                            <strong id="agrSecondName"></strong>
                            <p id="agrSecondAddr"></p>
                            <small id="agrSecondGst"></small>
                        </div>
                    </div>
                    <div class="cst-a4-summary-strip" id="agrSummaryStrip"></div>
                    <ol class="cst-a4-clauses" id="agrClausesList"></ol>
                    <div class="cst-a4-signatures">
                        <div class="cst-sign-block">
                            <strong>FOR FIRST PARTY</strong>
                            <span id="agrSignFirstName"></span>
                            <div class="cst-sign-line">Authorised Signatory &amp; Seal</div>
                        </div>
                        <div class="cst-sign-block">
                            <strong>FOR SECOND PARTY</strong>
                            <span id="agrSignSecondName"></span>
                            <div class="cst-sign-line">Authorised Signatory &amp; Company Stamp</div>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(dialog);

            document.getElementById("agrJurisdictionInput").value = defaultJurisdiction;
            document.getElementById("agrEffectiveLine").textContent = `Executed on ${todayStr} · Reference Customer Code: ${c.customer_code || "PENDING"}`;
            document.getElementById("agrFirstName").textContent = firstPartyName;
            document.getElementById("agrFirstAddr").textContent = firstPartyAddr;
            document.getElementById("agrFirstGst").textContent = `GSTIN: ${firstPartyGst}`;
            document.getElementById("agrSecondName").textContent = secondPartyName;
            document.getElementById("agrSecondAddr").textContent = secondPartyAddr;
            document.getElementById("agrSecondGst").textContent = `GSTIN: ${secondPartyGst}`;
            document.getElementById("agrSignFirstName").textContent = firstPartyName;
            document.getElementById("agrSignSecondName").textContent = secondPartyName;

            function renderClauses() {
                const interest = document.getElementById("agrInterestInput").value || "18";
                const jurisdiction = document.getElementById("agrJurisdictionInput").value.trim() || defaultJurisdiction;

                const summary = document.getElementById("agrSummaryStrip");
                summary.replaceChildren();
                [
                    ["PAYMENT TERMS", c.payment_terms || "Credit"],
                    ["APPROVED CREDIT DAYS", `${creditDays} Days`],
                    ["SANCTIONED CREDIT LIMIT", `${currency === "USD" ? "$" : "Rs."} ${creditLimit}/-`],
                    ["OVERDUE INTEREST", `${interest}% p.a.`],
                    ["JURISDICTION", jurisdiction]
                ].forEach(([lbl, val]) => {
                    const box = el("div");
                    box.append(el("span", "", lbl), el("strong", "", val));
                    summary.append(box);
                });

                const clauses = [
                    ["1. Grant of Credit Facility:", `The First Party (${firstPartyName}) agrees to extend logistics and freight credit facilities to the Second Party (${secondPartyName}) up to a maximum sanctioned Credit Limit of ${currency === "USD" ? "$" : "Rs."} ${creditLimit}/- with an approved credit period of ${creditDays} calendar days from the date of invoice or Proof of Delivery (POD) submission, whichever is agreed per consignment.`],
                    ["2. Unconditional Payment Undertaking:", `The Second Party unconditionally undertakes to settle every freight, detention, loading/unloading, and ancillary charge invoice in full within ${creditDays} days without set-off, deduction, or unilateral adjustment, except statutory TDS deductions duly supported by Form 16A.`],
                    ["3. Credit Limit Ceiling & Auto-Hold:", `If outstanding receivables (including unbilled dispatches) exceed ${currency === "USD" ? "$" : "Rs."} ${creditLimit}/- or any invoice remains unpaid beyond ${creditDays} days, the First Party reserves the absolute right to suspend further vehicle placements and withhold delivery/POD documents until overdue dues are cleared.`],
                    ["4. Overdue Interest & Late Payment Compensation:", `Any invoice remaining unpaid after the due date of ${creditDays} days shall automatically attract simple/compounded interest at the rate of ${interest}% per annum from the due date until actual realization in the First Party's bank account.`],
                    ["5. Invoice Verification & Dispute Window:", `The Second Party shall notify any billing discrepancy in writing within 7 (seven) days of receipt of the digital or physical invoice. Absent written objection within 7 days, the invoice shall be deemed conclusively accepted, undisputed, and payable in full.`],
                    ["6. Statutory Compliance & GST / TDS:", `Both parties confirm validity of their respective GSTINs (${firstPartyGst} and ${secondPartyGst}). Any Input Tax Credit (ITC) loss or statutory penalty arising from incorrect GST particulars or delayed TDS remittance by the Second Party shall be indemnified on demand.`],
                    ["7. Digital Records & Electronic Evidence (IT Act, 2000 & BSA, 2023):", `Both parties expressly agree that digital freight invoices, e-PODs, tracking logs, emails, WhatsApp confirmations, and ERP ledger statements maintained by the First Party constitute valid electronic records under Sections 4, 5 & 10A of the Information Technology Act, 2000, and are fully admissible as primary electronic evidence under Sections 61 to 63 of the Bharatiya Sakshya Adhiniyam, 2023 (BSA, 2023).`],
                    ["8. Indemnity & Liability:", `The Second Party shall indemnify the First Party against any seizure, detention, tax penalty, or third-party claim arising from misdeclaration of cargo weight, hazardous nature, prohibited goods, or invalid E-Way Bill documentation supplied by the Second Party.`],
                    ["9. Termination & Acceleration of Dues:", `Either party may terminate this credit arrangement with 15 days written notice; however, upon default, insolvency, or cheque dishonour, all outstanding amounts shall become immediately due and payable notwithstanding the unexpired credit period.`],
                    ["10. Governing Law & Exclusive Jurisdiction:", `This Undertaking shall be governed by the laws of India. All disputes, recovery suits, or proceedings under Section 138 of the Negotiable Instruments Act, 1881 or commercial courts arising hereunder shall be subject to the exclusive jurisdiction of the competent courts at ${jurisdiction}, India.`]
                ];

                const list = document.getElementById("agrClausesList");
                list.replaceChildren();
                clauses.forEach(([head, body]) => {
                    const li = el("li");
                    const b = el("strong", "", head + " ");
                    const span = el("span", "", body);
                    li.append(b, span);
                    list.append(li);
                });
            }

            renderClauses();
            document.getElementById("agrInterestInput").addEventListener("input", renderClauses);
            document.getElementById("agrJurisdictionInput").addEventListener("input", renderClauses);
            document.getElementById("agrPrintBtn").onclick = () => {
                document.body.classList.add("cst-printing-agreement");
                window.print();
                setTimeout(() => document.body.classList.remove("cst-printing-agreement"), 500);
            };
            document.getElementById("agrCloseBtn").onclick = () => {
                if (typeof dialog.close === "function") dialog.close();
                dialog.remove();
            };
            if (typeof dialog.showModal === "function") dialog.showModal();
            else dialog.setAttribute("open", "");
        }

        document.getElementById("cstTopAgreementBtn").onclick = () => openCreditAgreementModal(collectPayload());
        document.getElementById("cstTab5AgreementBtn").onclick = () => openCreditAgreementModal(collectPayload());

        // Independent Verification Desk (server-backed)
        let activeVerificationCustomerId = null;
        let activeVerificationData = null;

        async function loadVerificationDesk(customerId) {
            activeVerificationCustomerId = Number(customerId);
            if (!activeVerificationCustomerId) return;
            const data = await api(`/api/cst/customers/${activeVerificationCustomerId}/verification`);
            activeVerificationData = data;
            renderVerificationDesk(data);
        }

        function renderVerificationDesk(data) {
            const c = data.customer || {};
            const checks = data.checks || [];
            const requests = data.documentRequests || [];
            document.getElementById("cstVerifyCustomerTitle").textContent = c.customer_name || "Customer";
            document.getElementById("cstVerifyCustomerCode").textContent = c.customer_code || "";
            document.getElementById("cstVerifyCustomerStatus").textContent = String(c.overall_verification_status || "Pending").replace(/_/g," ").toUpperCase();

            const documentCheckKeys=new Set(["TAB1_BASIC_IDENTITY","TAB2_CONTACT_DETAILS","TAB3_ADDRESS_LOCATIONS","TAB4_STATUTORY_KYC_BANK","TAB5_CREDIT_TERMS","CUSTOMER_NAME","REGISTERED_ADDRESS","PAN_DOCUMENT","GSTIN_DOCUMENT","TAN_DOCUMENT","CIN_LLPIN_DOCUMENT","ADDRESS_PROOF_DOCUMENT","UDYAM_DOCUMENT","BANK_CANCELLED_CHEQUE"]);
            const required = checks.filter(x => x.required && (documentCheckKeys.has(String(x.check_key||"").toUpperCase()) || (String(x.check_key||"").startsWith("CUSTOM_REQUEST_") || String(x.check_key||"").startsWith("OTHER_DOCUMENT_"))));
            const approved = required.filter(x => x.check_status === "Verified").length;
            const percent = required.length ? Math.round(approved * 100 / required.length) : 0;
            const remaining = required.length - approved;
            document.getElementById("cstVerifyProgressText").textContent = `${approved} / ${required.length} Approved · ${percent}% · ${remaining} Remaining`;
            document.getElementById("cstVerifyProgressFill").style.width = percent + "%";

            const actor = getUserStamp();
            const creator = String(c.created_by || "").trim().toLowerCase();
            const actorNames = [actor.username, actor.fullName, actor.label].filter(Boolean).map(x => String(x).trim().toLowerCase());
            const isCreator = !data.is_super_admin && Boolean(creator && actorNames.includes(creator));
            const creatorNotice = document.getElementById("cstVerifyCreatorNotice");
            creatorNotice.hidden = !isCreator;
            creatorNotice.textContent = isCreator ? "ACCESS RESTRICTED: You created this customer entry. A different authorized verifier must complete the checks and final decision." : "";

            const detailsHost = document.getElementById("cstVerifyCustomerDetails");
            detailsHost.replaceChildren();
            const makerStatus=c.tab_verification_status&&typeof c.tab_verification_status==="object"?c.tab_verification_status:{};
            const makerConfirmed=tab=>Boolean(makerStatus[tab]?.confirmed??c.tab_verifications?.[tab]);
            const kyc=c.kyc_documents&&typeof c.kyc_documents==="object"?c.kyc_documents:{};
            const bank=c.bank_details&&typeof c.bank_details==="object"?c.bank_details:{};
            const detailGroups = [
                ["tab1","01 · BASIC IDENTITY",[
                    ["Legal name",c.customer_name],["Trade name",c.trade_name],["Customer type",c.customer_type],["Legal entity",c.legal_entity_type],
                    ["Parent company",c.group_parent_company],["Industry",c.industry_sector],["Website",c.website],["Customer category",c.customer_category],["Customer source",c.customer_source],["Branch",c.branch_name||c.branch_id]
                ]],
                ["tab2","02 · CONTACT DETAILS",[
                    ["Contact person",c.primary_contact_person],["Designation",c.designation],["Mobile",c.mobile_number],["Alternate mobile",c.alternate_mobile],
                    ["Email",c.email_address],["Alternate email",c.alternate_email],["Landline",c.landline],["WhatsApp",c.whatsapp_number]
                ]],
                ["tab3","03 · ADDRESS & LOCATIONS",[
                    ["Registered address",c.registered_address],["City",c.city],["District",c.district],["State",c.state],["PIN code",c.pin_code],
                    ["Country",c.country],["Billing address",c.billing_address]
                ]],
                ["tab4","04 · STATUTORY KYC & BANK DETAILS",[
                    ["PAN",kyc.pan?.docNumber],["GSTIN",kyc.gstin?.docNumber],["TAN",kyc.tan?.docNumber],["CIN / LLPIN",kyc.cin_llpin?.docNumber],
                    ["Address Proof",kyc.address_proof?.docNumber],["Udyam",kyc.udyam?.docNumber],["Bank name",bank.bankName],
                    ["Account number",bank.accountNumber],["Account type",bank.accountType],["IFSC",bank.ifscCode],["RTGS / NEFT",bank.rtgsNeftCode]
                ]],
                ["tab5","05 · CREDIT & FINANCIAL TERMS",[
                    ["Payment terms",c.payment_terms],["Credit days",c.credit_days],["Credit limit",c.credit_limit],["Currency",c.default_currency],
                    ["TDS applicable",c.tds_applicable?"Yes":"No"],["TDS section",c.tds_section],["GST treatment",c.gst_treatment],
                    ["Billing cycle",c.default_billing_cycle],["Last 2-year turnover",c.turnover_last_2_years],["Projected monthly business",c.projected_monthly_business]
                ]]
            ];
            detailGroups.forEach(([tab,heading,items]) => {
                if(!makerConfirmed(tab)) return;
                const group=el("section","cst-verify-detail-group");
                group.append(el("h4","",heading+" · MAKER CONFIRMED"));
                const grid=el("div","cst-verify-detail-grid");
                items.forEach(([label,value])=>{
                    const cell=el("div","cst-verify-detail");
                    cell.append(el("span","",label),el("strong","",value===null||value===undefined||value===""?"—":String(value)));
                    grid.append(cell);
                });
                group.append(grid);detailsHost.append(group);
            });
            if (Array.isArray(c.branch_addresses) && c.branch_addresses.length) {
                const extra=el("div","cst-verify-extra-addresses");
                extra.append(el("strong","","Additional branch / plant addresses"));
                c.branch_addresses.forEach((a,i)=>extra.append(el("p","",[`#${i+1}`,a.address,a.city,a.state,a.pinCode||a.pin_code].filter(Boolean).join(" · "))));
                detailsHost.append(extra);
            }

            const docsHost=document.getElementById("cstVerifyDocuments");
            docsHost.replaceChildren();
            const docLabels={pan:"PAN",gstin:"GSTIN",tan:"TAN",cin_llpin:"CIN / LLPIN",address_proof:"Registered Address Proof",udyam:"Udyam Registration"};
            function appendAttachment(parent,attachment,label) {
                if(!attachment){parent.append(el("span","cst-verify-doc-missing","No file attached"));return;}
                const fileName=attachment.name||label+" attachment";
                const fileUrl=attachment.fileUrl||attachment.dataUrl||"";
                if(fileUrl && String(attachment.type||"").startsWith("image/")){
                    const img=document.createElement("img");img.className="cst-verify-doc-thumb";img.src=fileUrl;img.alt=label+" preview";parent.append(img);
                }
                if(fileUrl){
                    const link=el("a","cst-verify-doc-link","PREVIEW · "+fileName);
                    link.href=fileUrl;link.target="_blank";link.rel="noopener noreferrer";parent.append(link);
                    if(attachment.fileUrl){const download=el("a","cst-verify-doc-link","DOWNLOAD");download.href=fileUrl+"?download=1";download.setAttribute("download",fileName);parent.append(download);}
                } else parent.append(el("span","cst-verify-doc-missing",fileName+" · file URL unavailable"));
            }
            Object.entries(docLabels).forEach(([key,label])=>{
                const item=kyc[key];
                if(!item || (!item.applicable && !item.docNumber && !item.attachment)) return;
                const card=el("article","cst-verify-doc-item");
                const info=el("div","cst-verify-doc-info");
                info.append(el("strong","",label),el("span","",item.docNumber||"Number not provided"));
                card.append(info);
                appendAttachment(card,item.attachment,label);
                docsHost.append(card);
            });
            if(bank.applicable || bank.bankName || bank.cancelledCheque){
                const card=el("article","cst-verify-doc-item cst-verify-bank-item");
                const info=el("div","cst-verify-doc-info");
                info.append(el("strong","","BANK / CANCELLED CHEQUE"));
                [["Bank",bank.bankName],["Account",bank.accountNumber],["Type",bank.accountType],["IFSC",bank.ifscCode],["RTGS / NEFT",bank.rtgsNeftCode]].forEach(([k,v])=>{if(v)info.append(el("span","",k+": "+v));});
                card.append(info);appendAttachment(card,bank.cancelledCheque,"Cancelled cheque");docsHost.append(card);
            }
            const latestDecision=(data.decisions||[])[0];
            if(latestDecision?.override_attachment?.fileUrl||latestDecision?.override_attachment?.dataUrl){
                const card=el("article","cst-verify-doc-item");
                card.append(el("strong","","MANAGEMENT APPROVAL DECLARATION"));
                appendAttachment(card,latestDecision.override_attachment,"Management sign-off");
                if(latestDecision.override_remark)card.append(el("p","",latestDecision.override_remark));
                docsHost.append(card);
            }
            if(!docsHost.children.length) docsHost.append(el("p","cst-verify-doc-missing","No KYC or bank attachments have been submitted."));

            const checksHost=document.getElementById("cstVerifyChecks");
            checksHost.replaceChildren();
            const addressValue=[c.registered_address,c.city,c.district,c.state,c.pin_code,c.country].filter(Boolean).join(", ");
            const entered={
                TAB1_BASIC_IDENTITY:JSON.stringify({customer_name:c.customer_name,trade_name:c.trade_name,customer_type:c.customer_type,legal_entity_type:c.legal_entity_type,industry_sector:c.industry_sector}),
                TAB2_CONTACT_DETAILS:JSON.stringify({primary_contact_person:c.primary_contact_person,mobile_number:c.mobile_number,email_address:c.email_address,designation:c.designation}),
                TAB3_ADDRESS_LOCATIONS:addressValue,
                TAB4_STATUTORY_KYC_BANK:JSON.stringify({kyc_documents:kyc,bank_details:bank}),
                TAB5_CREDIT_TERMS:JSON.stringify({payment_terms:c.payment_terms,credit_days:c.credit_days,credit_limit:c.credit_limit,default_currency:c.default_currency}),
                CUSTOMER_NAME:c.customer_name||"",
                REGISTERED_ADDRESS:addressValue,
                PAN_DOCUMENT:kyc.pan?.docNumber||c.pan_number||"",
                GSTIN_DOCUMENT:kyc.gstin?.docNumber||c.gstin_number||"",
                TAN_DOCUMENT:kyc.tan?.docNumber||c.tan_number||"",
                CIN_LLPIN_DOCUMENT:kyc.cin_llpin?.docNumber||c.cin_llpin_number||"",
                ADDRESS_PROOF_DOCUMENT:kyc.address_proof?.docNumber||"",
                UDYAM_DOCUMENT:kyc.udyam?.docNumber||c.udyam_number||"",
                BANK_CANCELLED_CHEQUE:[bank.bankName,bank.accountNumber,bank.ifscCode].filter(Boolean).join(" · ")
            };
            const attachments={
                CUSTOMER_NAME:[kyc.cin_llpin?.attachment,kyc.gstin?.attachment,kyc.pan?.attachment].find(x=>x?.fileUrl||x?.dataUrl)||null,
                REGISTERED_ADDRESS:kyc.address_proof?.attachment,
                PAN_DOCUMENT:kyc.pan?.attachment,
                GSTIN_DOCUMENT:kyc.gstin?.attachment,
                TAN_DOCUMENT:kyc.tan?.attachment,
                CIN_LLPIN_DOCUMENT:kyc.cin_llpin?.attachment,
                ADDRESS_PROOF_DOCUMENT:kyc.address_proof?.attachment,
                UDYAM_DOCUMENT:kyc.udyam?.attachment,
                BANK_CANCELLED_CHEQUE:bank.cancelledCheque
            };
            (kyc.otherDocuments||[]).forEach((doc,index)=>{entered["OTHER_DOCUMENT_"+(index+1)]=doc.documentNumber||doc.name;attachments["OTHER_DOCUMENT_"+(index+1)]=doc.attachment;});
            const visibleChecks=checks.filter(x=>((documentCheckKeys.has(String(x.check_key||"").toUpperCase()) && x.required) || String(x.check_key||"").startsWith("CUSTOM_REQUEST_")));
            visibleChecks.forEach(check=>{
                const row=document.createElement("tr");
                const itemCell=document.createElement("td");
                itemCell.append(el("strong","cst-verify-check-label",check.check_label));
                const valueCell=document.createElement("td");
                const requestMatch=String(check.check_key||"").match(/^CUSTOM_REQUEST_(\d+)$/);
                const requestRecord=requestMatch?requests.find(x=>Number(x.request_id)===Number(requestMatch[1])):null;
                valueCell.append(el("strong","cst-verify-entered-value",entered[check.check_key]||(requestRecord?.document_name||"Not provided")));
                const docCell=document.createElement("td");
                const attachment=attachments[check.check_key]||requestRecord?.attachment;
                if(attachment?.fileUrl||attachment?.dataUrl){
                    const fileUrl=attachment.fileUrl||attachment.dataUrl;
                    const link=el("a","cst-verify-doc-link","PREVIEW DOC");link.title=attachment.name||"Open supporting document";
                    link.href=fileUrl;link.target="_blank";link.rel="noopener noreferrer";docCell.append(link);
                    if(attachment.fileUrl){const dl=el("a","cst-verify-doc-link","DOWNLOAD");dl.href=fileUrl+"?download=1";dl.setAttribute("download",attachment.name||"customer-document");docCell.append(dl);}
                    if(String(attachment.type||"").startsWith("image/")){
                        const preview=document.createElement("img");preview.className="cst-verify-doc-thumb";preview.src=fileUrl;preview.alt=check.check_label+" preview";docCell.append(preview);
                    }
                } else if(check.check_key.startsWith("CUSTOM_REQUEST_")){
                    const requestId=Number(check.check_key.replace("CUSTOM_REQUEST_",""));
                    const req=requests.find(x=>Number(x.request_id)===requestId);
                    if(req?.attachment?.fileUrl||req?.attachment?.dataUrl){
                        const link=el("a","cst-verify-doc-link","VIEW DOC");link.title=req.attachment.name||"Open requested document";
                        link.href=req.attachment.dataUrl;link.target="_blank";link.rel="noopener noreferrer";docCell.append(link);
                    } else docCell.append(el("span","cst-verify-doc-missing","DOCUMENT NOT UPLOADED"));
                } else {
                    docCell.append(el("span","cst-verify-doc-missing",["CUSTOMER_NAME","REGISTERED_ADDRESS"].includes(check.check_key)?"Compare against official registration evidence":"DOCUMENT NOT UPLOADED"));
                }
                const resultCell=document.createElement("td");
                resultCell.append(el("span","cst-verify-check-status status-"+String(check.check_status||"Not Checked").toLowerCase().replace(/[^a-z]+/g,"-"),check.check_status||"Not Checked"));
                const remarkCell=document.createElement("td");
                const remarkInput=document.createElement("input");remarkInput.className="cst-verify-row-input";remarkInput.value=check.verifier_remark||"";remarkInput.placeholder="Required for mismatch";
                remarkCell.append(remarkInput);
                const actionCell=document.createElement("td");actionCell.className="cst-verify-actions";
                const matchBtn=el("button","erp-btn erp-btn-primary","MATCH");matchBtn.type="button";
                const mismatchBtn=el("button","erp-btn erp-btn-secondary","MISMATCH");mismatchBtn.type="button";
                matchBtn.disabled=isCreator||check.check_status==="Verified";
                mismatchBtn.disabled=isCreator||check.check_status==="Rejected";
                const persist=async(nextStatus)=>{
                    const remark=remarkInput.value.trim();
                    if(nextStatus==="Rejected"&&!remark){remarkInput.focus();status(verificationView,"MISMATCH REMARK IS REQUIRED FOR "+check.check_label,"error");return;}
                    matchBtn.disabled=true;mismatchBtn.disabled=true;
                    try{
                        await api("/api/cst/customers/verification/check",{
                            customer_id:activeVerificationCustomerId,check_key:check.check_key,check_label:check.check_label,
                            check_status:nextStatus,evidence_summary:entered[check.check_key]||requestRecord?.document_name||"",verifier_remark:remark
                        });
                        await loadVerificationDesk(activeVerificationCustomerId);
                        await loadCustomers(true);
                        status(verificationView,check.check_label+" · "+(nextStatus==="Verified"?"MATCHED":"MISMATCH RECORDED"),"success");
                    }catch(err){status(verificationView,err.message,"error");matchBtn.disabled=false;mismatchBtn.disabled=false;}
                };
                matchBtn.onclick=()=>persist("Verified");
                mismatchBtn.onclick=()=>persist("Rejected");
                actionCell.append(matchBtn,mismatchBtn);
                row.append(itemCell,valueCell,docCell,resultCell,remarkCell,actionCell);
                checksHost.append(row);
            });
            if(!visibleChecks.length){
                const row=document.createElement("tr");const cell=el("td","","No applicable document-backed checks are configured.");cell.colSpan=6;row.append(cell);checksHost.append(row);
            }

            const requestsHost=document.getElementById("cstDocumentRequests");
            requestsHost.replaceChildren();
            requests.forEach(req=>{
                const card=el("article","cst-verify-request-item");
                const copy=el("div","", "");
                copy.append(el("strong","",req.document_category+" · "+req.document_name+(req.is_mandatory?" · MANDATORY":" · OPTIONAL")),el("p","", "Reason: "+req.request_reason),el("span","cst-verify-request-status",req.request_status));
                card.append(copy);
                if(req.attachment?.fileUrl||req.attachment?.dataUrl){
                    const link=el("a","cst-verify-doc-link","VIEW UPLOADED DOCUMENT · "+(req.attachment.name||"File"));
                    link.href=req.attachment.fileUrl||req.attachment.dataUrl;link.target="_blank";link.rel="noopener noreferrer";card.append(link);
                } else if(["Requested","Not Provided"].includes(req.request_status)){
                    const upload=document.createElement("input");upload.type="file";upload.accept=".pdf,.jpg,.jpeg,.png,.webp";upload.className="cst-request-upload";
                    const uploadBtn=el("button","erp-btn erp-btn-secondary","UPLOAD REQUESTED DOCUMENT");uploadBtn.type="button";
                    uploadBtn.onclick=async()=>{
                        const file=upload.files?.[0];
                        if(!file){status(verificationView,"SELECT THE REQUESTED DOCUMENT FIRST","error");return;}
                        uploadBtn.disabled=true;
                        try{
                            const attachment=await readAttachmentFile(file);
                            await api("/api/cst/customers/verification/document-request/update",{customer_id:activeVerificationCustomerId,request_id:req.request_id,request_status:"Received",response_note:"Customer document uploaded for verification.",attachment});
                            await loadVerificationDesk(activeVerificationCustomerId);
                            status(verificationView,"REQUESTED DOCUMENT UPLOADED · VERIFY IT IN THE CHECKLIST","success");
                        }catch(err){status(verificationView,err.message,"error");uploadBtn.disabled=false;}
                    };
                    const uploadControls=el("div","cst-verify-request-controls");uploadControls.append(upload,uploadBtn);card.append(uploadControls);
                }
                requestsHost.append(card);
            });

            const openRequests=requests.some(x=>x.is_mandatory&&["Requested","Not Provided"].includes(x.request_status));
            const canApprove=required.length>0&&required.every(x=>x.check_status==="Verified")&&!openRequests;
            const decision=document.getElementById("cstFinalDecision");
            const previous=decision.value;
            decision.replaceChildren(new Option("Select decision",""));
            if(canApprove)decision.append(new Option("Approve Customer","Approved"));
            decision.append(new Option("Approve with Exception / Management Override","Approved with Exception"),new Option("Hold","Hold"),new Option("Reject Customer","Rejected"));
            decision.value=[...decision.options].some(x=>x.value===previous)?previous:"";
            decision.disabled=isCreator;
            document.getElementById("cstFinalDecisionReason").disabled=isCreator;
            document.getElementById("cstOverrideRemark").disabled=isCreator;
            document.getElementById("cstOverrideAttachment").disabled=isCreator;
            document.querySelectorAll(".cst-override-only").forEach(x=>x.hidden=decision.value!=="Approved with Exception");
            document.getElementById("cstSaveFinalDecisionBtn").disabled=isCreator;
            document.getElementById("cstSaveFinalDecisionBtn").textContent=canApprove?"SUBMIT FINAL DECISION":"SUBMIT FINAL / EXCEPTION DECISION";

            const auditHost=document.getElementById("cstVerificationAudit");
            auditHost.replaceChildren();
            (data.audit||[]).forEach(item=>{
                auditHost.append(el("div","cst-verify-audit-line",`${item.created_at?new Date(item.created_at).toLocaleString("en-IN"):""} · ${item.actor_name||"User"} · ${item.event_type}`));
            });
        }

        async function showVerificationView(customerId) {
            regView.hidden=true; formView.hidden=true; verificationView.hidden=false;
            if(companyCtx) companyCtx.hidden=false;
            const select=document.getElementById("cstVerifyCustomerSelect");
            select.replaceChildren();
            customersList.forEach(c=>select.append(new Option(`${c.customer_code} · ${c.customer_name}`,String(c.customer_id))));
            const chosen=Number(customerId)||Number(customersList[0]?.customer_id)||0;
            if(!chosen){status(verificationView,"NO CUSTOMER RECORDS AVAILABLE","error");return;}
            select.value=String(chosen);
            try{await loadVerificationDesk(chosen);}catch(err){status(verificationView,err.message,"error");}
        }

        document.getElementById("cstVerifyCustomerSelect").addEventListener("change",ev=>{
            loadVerificationDesk(ev.target.value).catch(err=>status(verificationView,err.message,"error"));
        });
        document.getElementById("cstFinalDecision").addEventListener("change",()=>{
            const show=document.getElementById("cstFinalDecision").value==="Approved with Exception";
            document.querySelectorAll(".cst-override-only").forEach(x=>x.hidden=!show);
        });
        document.getElementById("cstVerifyBackBtn").onclick=showRegisterView;
        document.getElementById("cstAddDocumentRequestBtn").onclick=async()=>{
            const btn=document.getElementById("cstAddDocumentRequestBtn");
            const category=document.getElementById("cstReqCategory").value.trim();
            const name=document.getElementById("cstReqName").value.trim();
            const reason=document.getElementById("cstReqReason").value.trim();
            const isMandatory=document.getElementById("cstReqMandatory").value==="true";
            if(!activeVerificationCustomerId){status(verificationView,"SELECT A CUSTOMER FIRST","error");return;}
            if(!category||!name||!reason){status(verificationView,"CATEGORY, DOCUMENT NAME AND REASON ARE REQUIRED","error");return;}
            btn.disabled=true;
            try{
                await api("/api/cst/customers/verification/document-request",{customer_id:activeVerificationCustomerId,document_category:category,document_name:name,request_reason:reason,is_mandatory:isMandatory});
                document.getElementById("cstReqCategory").value="";
                document.getElementById("cstReqName").value="";
                document.getElementById("cstReqReason").value="";
                document.getElementById("cstReqMandatory").value="true";
                await loadCustomers(true);
                await loadVerificationDesk(activeVerificationCustomerId);
                status(verificationView,"DOCUMENT REQUEST ADDED · CUSTOMER VERIFICATION STATUS UPDATED TO PENDING DOCUMENTS","success");
            }catch(err){status(verificationView,err.message,"error");}
            finally{btn.disabled=false;}
        };
        document.getElementById("cstSaveFinalDecisionBtn").onclick=async()=>{
            const btn=document.getElementById("cstSaveFinalDecisionBtn");
            const decision=document.getElementById("cstFinalDecision").value;
            const reason=document.getElementById("cstFinalDecisionReason").value.trim();
            const overrideRemark=document.getElementById("cstOverrideRemark").value.trim();
            const overrideFile=document.getElementById("cstOverrideAttachment").files?.[0];
            if(!decision){status(verificationView,"SELECT A FINAL DECISION","error");return;}
            if(["Hold","Rejected"].includes(decision)&&!reason){status(verificationView,"DECISION REASON IS REQUIRED FOR HOLD OR REJECT","error");document.getElementById("cstFinalDecisionReason").focus();return;}
            let overrideAttachment=null;
            if(decision==="Approved with Exception"){
                if(!overrideRemark||!overrideFile){status(verificationView,"MANAGEMENT OVERRIDE REQUIRES BOTH A SIGN-OFF FILE AND OVERRIDE REMARK","error");return;}
                try{overrideAttachment=await readAttachmentFile(overrideFile);}catch(err){status(verificationView,err.message,"error");return;}
            }
            if(decision==="Approved"){
                const required=(activeVerificationData?.checks||[]).filter(x=>x.required);
                const pendingRequests=(activeVerificationData?.documentRequests||[]).some(x=>x.is_mandatory&&["Requested","Not Provided"].includes(x.request_status));
                if(!required.length||required.some(x=>x.check_status!=="Verified")||pendingRequests){status(verificationView,"APPROVAL BLOCKED · APPROVE ALL REQUIRED CHECKS AND RESOLVE DOCUMENT REQUESTS FIRST","error");return;}
            }
            btn.disabled=true;
            try{
                await api("/api/cst/customers/verification/decision",{
                    customer_id:activeVerificationCustomerId,
                    decision_status:decision,
                    decision_reason:reason || (decision==="Approved"?"All mandatory documents verified.":overrideRemark),
                    override_remark:overrideRemark,
                    override_attachment:overrideAttachment
                });
                await loadCustomers(true);
                await loadVerificationDesk(activeVerificationCustomerId);
                status(verificationView,"FINAL DECISION SAVED · CUSTOMER MASTER STATUS UPDATED","success");
            }catch(err){status(verificationView,err.message,"error");}
            finally{btn.disabled=false;}
        };

        // Render Register Table
        function customerStage(c) {
            const v=String(c.overall_verification_status||"Pending").toLowerCase();
            const status=String(c.customer_status||"").toLowerCase();
            if (v==="rejected" || status==="blocked") return "rejected";
            if (v==="pending documents" || v==="hold" || v==="on hold") return "documents";
            if (status==="active" && (v==="approved" || v==="approved with exception" || v==="verified")) return "active";
            return "pending";
        }

       
function renderRegister() {
    const q = document.getElementById("cstSearchInput").value.trim().toLowerCase();
    const st = document.getElementById("cstStatusFilter").value.trim().toLowerCase();

    const counts = {
        pending: 0,
        documents: 0,
        rejected: 0,
        active: 0
    };

    customersList.forEach(c => counts[customerStage(c)]++);

    document.getElementById("cstStagePendingCount").textContent = counts.pending;
    document.getElementById("cstStageDocumentsCount").textContent = counts.documents;
    document.getElementById("cstStageRejectedCount").textContent = counts.rejected;
    document.getElementById("cstStageActiveCount").textContent = counts.active;

    root.querySelectorAll("[data-cst-stage]").forEach(b => {
        b.classList.toggle("active", b.dataset.cstStage === activeDirectoryStage);
    });

    const filtered = customersList.filter(c => {
        if (customerStage(c) !== activeDirectoryStage) return false;

        if (st && String(c.customer_status || "").toLowerCase() !== st) {
            return false;
        }

        if (!q) return true;

        return [
            c.customer_code,
            c.customer_name,
            c.trade_name,
            c.branch_name,
            c.branch_code,
            c.branch_label,
            c.customer_type,
            c.primary_contact_person,
            c.mobile_number,
            c.city,
            c.state
        ].some(v => String(v || "").toLowerCase().includes(q));
    });

    document.getElementById("cstTotalCountPill").textContent =
        `${filtered.length} Customers`;

    const tbody = document.getElementById("cstRegisterRows");
    tbody.replaceChildren();

    if (!filtered.length) {
        const tr = el("tr");
        const td = el(
            "td",
            "",
            "NO CUSTOMERS FOUND. CLICK '+ NEW CUSTOMER' TO REGISTER."
        );

        td.colSpan = 10;
        tr.append(td);
        tbody.append(tr);
        return;
    }

    // Compact inline SVG icons
    const icons = {
        verify: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3 19 6v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3Z"/>
                <path d="m8.5 12 2.3 2.3 4.7-5"/>
            </svg>`,

        view: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z"/>
                <circle cx="12" cy="12" r="3"/>
            </svg>`,

        edit: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m14 5 5 5"/>
                <path d="M4 20l4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Z"/>
            </svg>`,

        delete: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 7h16"/>
                <path d="M10 11v6M14 11v6"/>
                <path d="m5 7 1 14h12l1-14"/>
                <path d="M9 7V4h6v3"/>
            </svg>`
    };

    function makeActionButton(iconName, tooltip, action, onClick) {
        const btn = el("button", "cst-row-action cst-icon-action");
        btn.type = "button";
        btn.innerHTML = icons[iconName];
        btn.title = tooltip;
        btn.dataset.tip = tooltip;
        btn.setAttribute("aria-label", tooltip);
        btn.dataset.cstAction = action;
        btn.onclick = onClick;
        return btn;
    }

    filtered.forEach(c => {
        const tr = el("tr", "ef-branch-row");

        // One combined status: verification takes priority,
        // with customer status used for the final account state.
        const verification = String(
            c.overall_verification_status || "Pending"
        ).trim();

        const verificationLower = verification.toLowerCase();
        const customerStatus = String(
            c.customer_status || "Pending Verification"
        ).trim();

        let statusLabel = customerStatus;

        if (
            verificationLower === "rejected" ||
            customerStatus.toLowerCase() === "blocked"
        ) {
            statusLabel = customerStatus.toLowerCase() === "blocked"
                ? "Blocked"
                : "Rejected";
        } else if (
            ["pending documents", "hold", "on hold"].includes(verificationLower)
        ) {
            statusLabel = "On Hold";
        } else if (
            ["approved", "approved with exception", "verified"].includes(verificationLower)
        ) {
            statusLabel = customerStatus || "Verified";
        } else {
            statusLabel = "Pending Verification";
        }

        const statusClass = statusLabel
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "");

        const statusBadge = el(
            "span",
            `cst-register-status-pill is-${statusClass}`,
            statusLabel
        );

        const statusTd = el("td", "cst-status-cell");
        statusTd.append(statusBadge);

        if (
            verificationLower === "rejected" &&
            c.rejection_reason
        ) {
            const reason = el(
                "small",
                "cst-rejection-reason",
                "Reason: " + c.rejection_reason
            );
            reason.title = c.rejection_reason;
            statusTd.append(reason);
        }

        const brTd = el("td");
        const brLabel = c.branch_name
            ? (c.branch_code
                ? `${c.branch_code} · ${c.branch_name}`
                : c.branch_name)
            : (c.branch_label || "Head Office");

        const brPill = el("span", "ef-branch-pill", brLabel);
        if (c.branch_label) brPill.title = c.branch_label;
        brTd.append(brPill);

        const creditSummary =
            `${c.payment_terms || "Credit"} · ${c.credit_days ?? 0}d · ₹${Number(c.credit_limit || 0).toLocaleString("en-IN")}`;

        const mobileTd = el(
            "td",
            "cst-mobile-cell",
            c.mobile_number || "—"
        );

        tr.append(
            el("td", "ef-mono", c.customer_code || ""),
            el("td", "ef-strong-cell", c.customer_name || ""),
            brTd,
            el("td", "", c.customer_type || "—"),
            el("td", "", c.primary_contact_person || "—"),
            mobileTd,
            el("td", "", [c.city, c.state].filter(Boolean).join(", ") || "—"),
            el("td", "", creditSummary),
            statusTd
        );

        // Four compact horizontal action icons
        const actTd = el("td", "cst-register-actions");
        const actionGroup = el("div", "cst-register-action-group");

        const verifyBtn = makeActionButton(
            "verify",
            "Verify Customer",
            "verify",
            () => showVerificationView(c.customer_id)
        );

        const viewBtn = makeActionButton(
            "view",
            "View Customer",
            "view",
            () => openCustomer(c.customer_id, "view")
        );

        const editBtn = makeActionButton(
            "edit",
            "Edit Customer",
            "edit",
            () => openCustomer(c.customer_id, "edit")
        );

        const deleteBtn = makeActionButton(
            "delete",
            "Delete Customer",
            "delete",
            async () => {
                const label =
                    String(c.customer_code || "") +
                    " · " +
                    String(c.customer_name || "");

                if (!window.confirm(
                    "Delete this customer permanently?\n\n" +
                    label +
                    "\n\nThis cannot be undone."
                )) return;

                deleteBtn.disabled = true;

                try {
                    await api("/api/cst/customers/delete", {
                        customer_id: c.customer_id
                    });

                    customersList = customersList.filter(
                        item => Number(item.customer_id) !== Number(c.customer_id)
                    );

                    renderRegister();
                    status(root, "CUSTOMER DELETED: " + label, "success");

                } catch (err) {
                    status(root, err.message, "error");
                    deleteBtn.disabled = false;
                }
            }
        );

        actionGroup.append(
            verifyBtn,
            viewBtn,
            editBtn,
            deleteBtn
        );

        actTd.append(actionGroup);
        tr.append(actTd);

        tr.addEventListener("click", ev => {
            if (ev.target.closest("button")) return;
            openCustomer(c.customer_id, "edit");
        });

        tbody.append(tr);
    });
}



        async function loadCustomers(preserveMsg = false) {
            try {
                const data = await api("/api/cst/customers");
                customersList = data.customers || [];
                companyContext = data.companyContext || companyContext;
                renderRegister();
                if (!preserveMsg) status(root, `LOADED ${customersList.length} CUSTOMER RECORDS`, "success");
            } catch (err) {
                status(root, err.message, "error");
            }
        }

        // Save Customer
        document.getElementById("cstForm").onsubmit = async ev => {
            ev.preventDefault();
            if (formMode === "view") return;
            const payload = collectPayload();
            const unconfirmedTab = ["tab1","tab2","tab3","tab4","tab5"].find(key => !payload.tab_verification_status[key]?.confirmed);
            if (unconfirmedTab) { switchTab(unconfirmedTab); status(root, "MAKER SELF-CHECK REQUIRED · CONFIRM TAB " + unconfirmedTab.replace("tab","0"), "error"); return; }
            if (!payload.customer_name) { switchTab("tab1"); document.getElementById("cst_customer_name").focus(); status(root, "CUSTOMER NAME IS REQUIRED", "error"); return; }
            if (!payload.primary_contact_person) { switchTab("tab2"); document.getElementById("cst_primary_contact_person").focus(); status(root, "PRIMARY CONTACT PERSON IS REQUIRED", "error"); return; }
            if (!payload.mobile_number) { switchTab("tab2"); document.getElementById("cst_mobile_number").focus(); status(root, "MOBILE NUMBER IS REQUIRED", "error"); return; }
            if (!payload.email_address || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email_address)) { switchTab("tab2"); document.getElementById("cst_email_address").focus(); status(root, "VALID EMAIL ADDRESS IS REQUIRED", "error"); return; }
            if (payload.pin_code && !/^\d{6}$/.test(payload.pin_code)) { switchTab("tab3"); document.getElementById("cst_pin_code").focus(); status(root, "PIN CODE MUST BE 6 DIGITS", "error"); return; }
            if (!kycState.pan?.applicable || !String(kycState.pan.docNumber||"").trim() || !kycState.pan.attachment?.name) { switchTab("tab4"); status(root,"PAN NUMBER AND PAN FILE ARE MANDATORY","error"); return; }
            for (const def of KYC_DEFS) {
                const doc=kycState[def.key];
                if(doc?.applicable && (!String(doc.docNumber||"").trim() || !doc.attachment?.name)) { switchTab("tab4"); status(root,def.label+" · DOCUMENT NUMBER AND FILE ARE REQUIRED WHEN APPLICABLE","error"); return; }
            }
            if (kycState.pan?.applicable && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(kycState.pan.docNumber)) { switchTab("tab4"); status(root, "INVALID PAN FORMAT (E.G. ABCDE1234F)", "error"); return; }
            if (kycState.gstin?.applicable && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(kycState.gstin.docNumber)) { switchTab("tab4"); status(root, "INVALID GSTIN FORMAT", "error"); return; }
            const incompleteOther=otherDocuments.find(d=>!String(d.name||"").trim()||!String(d.documentNumber||"").trim()||!d.attachment?.name);
            if(incompleteOther){switchTab("tab4");status(root,"COMPLETE NAME, TYPE, DOCUMENT NUMBER AND FILE FOR EVERY OTHER DOCUMENT ROW","error");return;}
            if(bankState.applicable && (!bankState.bankName||!bankState.accountNumber||!bankState.ifscCode||!bankState.cancelledCheque?.name)){switchTab("tab4");status(root,"BANK NAME, ACCOUNT NUMBER, IFSC AND CANCELLED CHEQUE FILE ARE REQUIRED WHEN BANK DETAILS ARE APPLICABLE","error");return;}

            const saveBtn = document.getElementById("cstSaveBtn");
            saveBtn.disabled = true;
            try {
                const res = await api("/api/cst/customers/save", payload);
                companyContext = res.companyContext || companyContext;
                editingCustomerId = res.customer.customer_id;
                saveCstLockMeta(cid(), editingCustomerId, tabLockMeta);
                editingSnapshot = JSON.parse(JSON.stringify(res.customer));
                applyCustomerData(res.customer);
                setFormMode("edit");
                const savedIndex = customersList.findIndex(item => Number(item.customer_id) === Number(res.customer.customer_id));
                if (savedIndex >= 0) customersList[savedIndex] = res.customer;
                else customersList.unshift(res.customer);
                renderRegister();
                status(root, "CUSTOMER SAVED: " + res.customer.customer_code + " · " + res.customer.customer_name, "success");
            } catch (err) {
                status(root, err.message, "error");
            } finally {
                saveBtn.disabled = false;
            }
        };

        document.getElementById("cstCreateBtn").onclick = openNewCustomer;
        document.getElementById("cstNewTopBtn").onclick = openNewCustomer;
        document.getElementById("cstRegisterTabBtn").onclick = showRegisterView;
        document.getElementById("cstVerificationTabBtn").onclick = () => showVerificationView(activeVerificationCustomerId);
        document.getElementById("cstCancelBtn").onclick = showRegisterView;
        document.getElementById("cstResetBtn").onclick = () => {
            if (editingSnapshot) applyCustomerData(editingSnapshot);
            else openNewCustomer();
            status(root, editingSnapshot ? "RESTORED SAVED CUSTOMER DATA" : "FORM RESET");
        };
        document.getElementById("cstRefreshBtn").onclick = () => loadCustomers();
        root.querySelectorAll("[data-cst-stage]").forEach(btn=>btn.addEventListener("click",()=>{
            activeDirectoryStage=btn.dataset.cstStage||"pending";
            renderRegister();
        }));
        document.getElementById("cstSearchInput").addEventListener("input", renderRegister);
        document.getElementById("cstStatusFilter").addEventListener("change", renderRegister);

        showRegisterView();
        loadDocumentTypes();
        loadCustomers();
    };
})();
