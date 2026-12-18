"use strict";
(() => {
    const CORE_KYC_DEFS = [
        { key: "pan", label: "PAN *", requiredDoc: true, placeholder: "ABCDE1234F" },
        { key: "gstin", label: "GSTIN", requiredDoc: false, placeholder: "19AAHCR1234F1Z5" },
        { key: "tan", label: "TAN", requiredDoc: false, placeholder: "CALR12345A" },
        { key: "cin_llpin", label: "CIN / LLPIN", requiredDoc: false, placeholder: "U63090WB2018PTC225410" },
        { key: "address_proof", label: "Address Proof", requiredDoc: false, placeholder: "Electricity Bill / Lease Ref No." },
        { key: "udyam", label: "Udyam Registration", requiredDoc: false, placeholder: "UDYAM-XX-00-0000000" }
    ];

    const EXTRA_KYC_DEFS = [
        { key: "iec", label: "IEC Number", requiredDoc: false, placeholder: "10-digit IEC" },
        { key: "epfo", label: "EPFO", requiredDoc: false, placeholder: "EPFO Establishment Code" },
        { key: "esic", label: "ESIC", requiredDoc: false, placeholder: "ESIC Employer Code" },
        { key: "master_agreement", label: "Master Agreement", requiredDoc: false, placeholder: "Agreement Reference No." }
    ];

    const ALL_KYC_DEFS = [...CORE_KYC_DEFS, ...EXTRA_KYC_DEFS];

    const TABS = [
        { id: "tab1", badge: "01", title: "Basic Identity", subtitle: "Legal profile, branch mapping & business classification" },
        { id: "tab2", badge: "02", title: "Contact Details", subtitle: "Primary contact person, phone & email channels" },
        { id: "tab3", badge: "03", title: "Address & Locations", subtitle: "Registered/billing address & plant locations" },
        { id: "tab4", badge: "04", title: "Statutory KYC & Bank", subtitle: "Statutory matrix, bank cancelled cheque & other compliance documents" },
        { id: "tab5", badge: "05", title: "Credit & Financial Terms", subtitle: "Payment terms, credit limit, TDS & credit agreement" },
        { id: "tab6", badge: "06", title: "Audit & Verification Status", subtitle: "Maker confirmation, Checker decisions & Superadmin override log" }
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
            if (file.size > 2 * 1024 * 1024) {
                return reject(new Error("File too large. Maximum 2 MB allowed per attachment."));
            }
            const reader = new FileReader();
            reader.onload = () => resolve({ name: file.name, size: file.size, type: file.type, dataUrl: String(reader.result || "") });
            reader.onerror = () => reject(new Error("Unable to read selected file."));
            reader.readAsDataURL(file);
        });
    }

    function defaultKycState() {
        const obj = {};
        ALL_KYC_DEFS.forEach(d => {
            obj[d.key] = {
                applicable: false,
                docNumber: "",
                attachment: null,
                verificationStatus: "Pending",
                riskRemark: "Clear",
                checkerRemark: "",
                verifiedBy: ""
            };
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
            checkerRemark: "",
            verifiedBy: ""
        };
    }

    function getUserStamp() {
        return window.erpGetCurrentUser
            ? window.erpGetCurrentUser()
            : { userId: "1", username: "user", fullName: "ERP USER", label: "ERP-USER", isSuperAdmin: true };
    }

    function fmtShortStamp(iso) {
        if (!iso) return "";
        try {
            return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
        } catch {
            return "";
        }
    }

    function emptyTabVerificationStatus() {
        const out = {};
        TABS.forEach(t => {
            out[t.id] = {
                makerChecked: false,
                makerBy: "",
                makerUserId: null,
                makerAt: "",
                checkerStatus: "Pending",
                checkerRemark: "",
                checkerBy: "",
                checkerAt: ""
            };
        });
        return out;
    }

    function statusBadgeClass(st) {
        const s = String(st || "Pending").toLowerCase();
        if (s === "verified" || s === "approved" || s === "active" || s === "overridden") return "is-active";
        if (s === "rejected" || s === "blocked") return "is-blocked";
        if (s === "requested") return "is-open";
        return "is-pending";
    }

    window.erpCustomerModule = function openCustomerMaster({ api, cid, home, status, onClose }) {
        const host = window.erpWinMount
            ? window.erpWinMount("CST-01", { title: "CUSTOMER MASTER & VERIFICATION", tcode: "CST-01", module: "MST", fresh: true, onClose })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        const ic = k => window.erpIcons?.[k] || "";
        host.innerHTML = `
        <section class="ef-window ef-saas-module" id="efCustomerMaster" data-resource-code="MST_CUSTOMER" data-form-code="CST-01" data-screen-code="CST-01">
            <header class="ef-title">
                <span>CUSTOMER MASTER &amp; VERIFICATION DESK</span>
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
                <div class="cst-mode-switch" role="tablist" aria-label="CST-01 Workspace Views">
                    <button type="button" id="cstModeRegisterBtn" class="cst-mode-btn active" data-cst-view="register">CUSTOMER REGISTER</button>
                    <button type="button" id="cstModeEntryBtn" class="cst-mode-btn" data-cst-view="entry">ENTRY FORM (CST-01)</button>
                    <button type="button" id="cstModeVerifyBtn" class="cst-mode-btn" data-cst-view="verify">VERIFICATION DESK <span class="cst-count-badge" id="cstVerifyQueueBadge">0</span></button>
                </div>
                <div class="erp-act-dock">
                    <button type="button" id="cstNewTopBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="MST_CUSTOMER" data-security-action="CREATE" data-tip="Start a new Customer Master registration">${ic("plus")}<span>NEW CUSTOMER</span></button>
                </div>
            </div>

            <!-- VIEW 1: CUSTOMER REGISTER -->
            <div id="cstRegisterView" class="ef-saas-register-view">
                <div class="ef-toolbar ef-saas-toolbar">
                    <div class="ef-search-row">
                        <input id="cstSearchInput" type="search" placeholder="Search ID (CST-2026-0001), Name, Branch, Contact, PAN, GSTIN or City...">
                        <select id="cstStatusFilter" aria-label="Filter by status">
                            <option value="">All Statuses</option>
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                            <option value="Blocked">Blocked</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions erp-act-dock">
                        <button type="button" id="cstRefreshBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Refresh Customer Register" data-tip="Reload Customer Register">${ic("refresh")}</button>
                        <button type="button" id="cstCreateBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="MST_CUSTOMER" data-security-action="CREATE" data-tip="Register a new Customer across KYC &amp; Credit tabs">${ic("plus")}<span>NEW CUSTOMER</span></button>
                    </div>
                </div>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>CUSTOMER REGISTER</h3>
                            <p>Maker-Checker verified customer directory across KYC, locations, bank &amp; credit terms</p>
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
                                    <th>VERIFICATION</th>
                                    <th>ACTIONS</th>
                                </tr>
                            </thead>
                            <tbody id="cstRegisterRows"></tbody>
                        </table>
                    </div>
                </div>
                <div data-status class="ef-status"></div>
            </div>

            <!-- VIEW 2: MAKER ENTRY FORM (CST-01) -->
            <div id="cstFormView" class="ef-saas-form-view" hidden>
                <div class="ef-branch-form-toolbar">
                    <div>
                        <span>CUSTOMER MASTER <b class="erp-form-id-badge erp-form-id-badge-light">FORM ID: CST-01</b></span>
                        <strong id="cstFormModeTitle">CREATE CUSTOMER</strong>
                        <small class="ef-code">CUSTOMER ID: <b id="cstCustomerCodeBadge">AUTO ON SAVE</b></small>
                    </div>
                    <div class="ef-form-toolbar-actions erp-act-dock">
                        <div data-status class="ef-status ef-toolbar-status"></div>
                        <button type="button" id="cstOpenVerifyDeskFromForm" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Open in Verification Desk" data-tip="Review this customer in Checker Verification Desk">${ic("eye")}</button>
                        <button type="button" id="cstTopAgreementBtn" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Credit Agreement" data-tip="Generate printable A4 Legal Credit Facility Agreement">${ic("doc")}</button>
                        <button type="button" id="cstCancelBtn" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Cancel &amp; Back" data-tip="Return to Customer Register">${ic("cancel")}</button>
                        <button type="button" id="cstResetBtn" class="erp-btn erp-btn-ghost erp-icon-btn is-warn" aria-label="Reset Form" data-tip="Restore saved customer data or clear form">${ic("reset")}</button>
                        <button type="submit" form="cstForm" id="cstSaveBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-security-resource="MST_CUSTOMER" data-security-action="CREATE" data-tip="Save customer &amp; forward Maker-confirmed tabs to Verification Desk">${ic("save")}<span>SAVE</span></button>
                    </div>
                </div>

                <div id="cstEntryAlertHost"></div>

                <form id="cstForm" novalidate>
                    <section class="company-form-progress ef-saas-progress" id="cstFormProgress">
                        <div class="company-progress-header">
                            <div class="company-progress-title-group">
                                <span class="company-progress-eyebrow">MAKER ENTRY &amp; SELF-CHECK (CST-01)</span>
                                <strong class="company-progress-title">FORM COMPLETENESS &amp; MAKER CONFIRMATION</strong>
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

                    <nav class="ef-tabs ef-branch-section-tabs ef-cst-tabs" id="cstTabBar" role="tablist"></nav>
                    <div id="cstPagesHost"></div>
                </form>
            </div>

            <!-- VIEW 3: CUSTOMER VERIFICATION DESK (CHECKER QUEUE & MIRRORED REVIEW) -->
            <div id="cstVerificationView" class="cst-verify-desk" hidden>
                <div id="cstVerifyQueuePanel">
                    <div class="ef-toolbar ef-saas-toolbar">
                        <div class="ef-search-row">
                            <input id="cstVerifySearch" type="search" placeholder="Search Verification Queue by Customer ID, Name, PAN, GSTIN, Maker or Branch...">
                            <select id="cstVerifyStatusFilter" aria-label="Filter verification queue">
                                <option value="">All Verification States</option>
                                <option value="Pending">Pending Review</option>
                                <option value="Rejected">Rejected / Returned</option>
                                <option value="Verified">Verified / Approved</option>
                            </select>
                        </div>
                        <div class="ef-toolbar-actions erp-act-dock">
                            <button type="button" id="cstVerifyRefreshBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Refresh Queue" data-tip="Reload Checker Verification Queue">${ic("refresh")}</button>
                        </div>
                    </div>
                    <div class="ef-register-card">
                        <div class="ef-register-card-head">
                            <div>
                                <h3>CUSTOMER VERIFICATION DESK — CHECKER QUEUE</h3>
                                <p>Inspect Maker-confirmed customer fields, preview PDF/JPG KYC documents, approve, reject, request additional docs, or apply Superadmin override</p>
                            </div>
                            <span class="ef-section-pill" id="cstQueueCountPill">0 Records</span>
                        </div>
                        <div class="ef-table-wrap">
                            <table class="ef-table ef-saas-table">
                                <thead>
                                    <tr>
                                        <th>CUSTOMER ID</th>
                                        <th>CUSTOMER NAME</th>
                                        <th>BRANCH</th>
                                        <th>MAKER CONFIRMED BY</th>
                                        <th>CONFIRMED TABS</th>
                                        <th>ATTACHED DOCS</th>
                                        <th>DOC STATUS</th>
                                        <th>OVERALL STATUS</th>
                                        <th>REVIEW ACTION</th>
                                    </tr>
                                </thead>
                                <tbody id="cstVerifyQueueRows"></tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <div id="cstVerifyDetailPanel" hidden></div>
                <div data-status class="ef-status"></div>
            </div>
        </section>`;

        const root = document.getElementById("efCustomerMaster");
        const companyCtx = document.getElementById("cstCompanyContext");
        const regView = document.getElementById("cstRegisterView");
        const formView = document.getElementById("cstFormView");
        const verifyView = document.getElementById("cstVerificationView");
        const tabBar = document.getElementById("cstTabBar");
        const pagesHost = document.getElementById("cstPagesHost");

        let currentView = "register";
        let customersList = [];
        let verificationQueue = [];
        let docTypesCatalog = [];
        let companyContext = null;
        let activeTab = "tab1";
        let formMode = "new";
        let editingCustomerId = null;
        let editingSnapshot = null;
        let kycState = defaultKycState();
        let bankState = defaultBankState();
        let otherDocs = [];
        let additionalRequests = [];
        let branchAddresses = [];
        let branchesCatalog = [];
        let showExtraKyc = false;
        let showAddDocTypeBar = false;
        let tabVerificationStatus = emptyTabVerificationStatus();

        let reviewingCustomer = null;
        let verifyActiveTab = "tab1";
        let verifyDrawer = null; // null | 'reject_customer' | 'request_doc' | 'superadmin_override'

        const isTabLocked = id => Boolean(tabVerificationStatus[id]?.makerChecked);

        function setViewMode(mode) {
            currentView = mode;
            regView.hidden = mode !== "register";
            formView.hidden = mode !== "entry";
            verifyView.hidden = mode !== "verify";
            if (companyCtx) companyCtx.hidden = false;
            root.querySelectorAll("[data-cst-view]").forEach(btn => {
                btn.classList.toggle("active", btn.dataset.cstView === mode);
            });
        }

        async function loadDocTypesCatalog() {
            try {
                const res = await api("/api/cst/doc-types");
                docTypesCatalog = res.docTypes || [];
            } catch {
                docTypesCatalog = [];
            }
        }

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
                sel.append(new Option(activeId ? `${activeName} (Active Branch)` : "Head Office (Auto Default)", activeId ? String(activeId) : ""));
                return;
            }
            branchesCatalog.forEach(b => {
                const label = b.display_label || `${b.branch_code || b.branch_id} | ${b.branch_name}${b.is_default ? " (Head Office)" : ""}`;
                sel.append(new Option(label, String(b.branch_id)));
            });
        }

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
            if (window.erpWindowManager) window.erpWindowManager.close("CST-01");
            else {
                host.classList.remove("ef-fullscreen-host");
                document.body.classList.remove("erp-fullscreen-lock");
                home("MST");
            }
        };

        // Document Preview Modal (<dialog>) & Direct Download Helper
        async function resolveAttachmentSource(att) {
            if (!att) return null;
            if (att.dataUrl) {
                return { src: att.dataUrl, mime: att.type || "application/octet-stream", name: att.name || "document", revoke: null };
            }
            const url = att.file_url || (att.document_id ? `/api/cst/documents/${att.document_id}/download` : "");
            if (!url) return null;
            const res = await fetch(url + (url.includes("?") ? "&" : "?") + "preview=1", { credentials: "same-origin" });
            if (!res.ok) throw new Error("Unable to load attachment from server.");
            const blob = await res.blob();
            const objUrl = URL.createObjectURL(blob);
            return { src: objUrl, mime: blob.type || att.type || "application/octet-stream", name: att.name || "document", revoke: () => URL.revokeObjectURL(objUrl) };
        }

        async function openDocumentPreviewModal(att, title) {
            try {
                const resolved = await resolveAttachmentSource(att);
                if (!resolved) {
                    status(root, "No file payload attached to preview.", "error");
                    return;
                }
                const old = document.getElementById("cstDocPreviewDialog");
                if (old) old.remove();
                const dlg = el("dialog", "cst-doc-preview-dialog");
                dlg.id = "cstDocPreviewDialog";
                const head = el("div", "cst-doc-preview-head");
                const left = el("div");
                left.append(el("strong", "", title || resolved.name), el("small", "", `${resolved.name} · ${resolved.mime}`));
                const right = el("div", "erp-act-dock");
                const dlBtn = el("button", "erp-btn erp-btn-secondary", "DOWNLOAD");
                dlBtn.type = "button";
                dlBtn.onclick = () => triggerDownload(att, resolved);
                const closeBtn = el("button", "erp-btn erp-btn-primary", "CLOSE");
                closeBtn.type = "button";
                closeBtn.onclick = () => {
                    if (resolved.revoke) resolved.revoke();
                    dlg.close?.();
                    dlg.remove();
                };
                right.append(dlBtn, closeBtn);
                head.append(left, right);

                const body = el("div", "cst-doc-preview-body");
                if (resolved.mime.includes("pdf")) {
                    const frame = document.createElement("iframe");
                    frame.src = resolved.src;
                    frame.title = resolved.name;
                    body.append(frame);
                } else if (resolved.mime.startsWith("image/")) {
                    const img = document.createElement("img");
                    img.src = resolved.src;
                    img.alt = resolved.name;
                    body.append(img);
                } else {
                    body.append(el("p", "", "Preview unavailable for this file format. Click DOWNLOAD to save."));
                }
                dlg.append(head, body);
                document.body.append(dlg);
                dlg.addEventListener("close", () => { if (resolved.revoke) resolved.revoke(); dlg.remove(); });
                if (typeof dlg.showModal === "function") dlg.showModal();
                else dlg.setAttribute("open", "");
            } catch (err) {
                status(root, err.message || "Preview failed", "error");
            }
        }

        async function triggerDownload(att, preResolved = null) {
            try {
                const resolved = preResolved || await resolveAttachmentSource(att);
                if (!resolved) { status(root, "No file available to download.", "error"); return; }
                const a = document.createElement("a");
                a.href = resolved.src;
                a.download = resolved.name || "customer-document";
                document.body.appendChild(a);
                a.click();
                a.remove();
                if (!preResolved && resolved.revoke) setTimeout(() => resolved.revoke(), 2000);
            } catch (err) {
                status(root, err.message || "Download failed", "error");
            }
        }

        // Build 6 Tab Buttons & Tab Pages
        TABS.forEach((t, idx) => {
            const tabBtn = el("button", idx === 0 ? "active" : "");
            tabBtn.type = "button";
            tabBtn.dataset.cstTab = t.id;
            tabBtn.setAttribute("role", "tab");
            tabBtn.setAttribute("aria-selected", idx === 0 ? "true" : "false");
            const spanLbl = el("span", "", `${t.badge} · ${t.title.toUpperCase()}`);
            const tick = el("span", "ef-tab-verified-dot", "✔");
            tick.hidden = true;
            tick.dataset.tabVerifiedDot = t.id;
            tabBtn.append(spanLbl, tick);
            tabBtn.onclick = () => switchTab(t.id);
            tabBar.appendChild(tabBtn);

            const sec = el("section", "ef-page ef-section-card");
            sec.dataset.cstPage = t.id;
            sec.setAttribute("role", "tabpanel");
            if (idx !== 0) sec.hidden = true;
            const hasMakerCheck = t.id !== "tab6";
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
                        <span class="ef-section-pill" data-cst-checker-pill="${t.id}" hidden></span>
                        <span class="ef-section-pill" data-cst-section-count="${t.id}">0 / 0 Filled</span>
                    </div>
                </div>
                <div class="ef-section-card-body" id="cstBody_${t.id}"></div>
                <div class="ef-tab-card-footer">
                    <div class="ef-tab-verify-group">
                        ${hasMakerCheck ? `
                        <label class="ef-tab-verify-toggle" data-tip="Confirm filled fields on this tab so they forward to Checker Verification Desk">
                            <input type="checkbox" id="cstVerify_${t.id}">
                            <span>Maker Self-Check Confirmed (Forward to Verification Desk)</span>
                        </label>
                        <span class="ef-tab-lock-badge" id="cstLockBadge_${t.id}" hidden></span>
                        <button type="button" class="ef-unlock-tab-btn" id="cstUnlock_${t.id}" hidden aria-label="Unlock Maker Self-Check" data-tip="Unlock this tab to revise fields">${ic("unlock")}</button>
                        ` : `<span class="ef-hint" style="margin:0;">Verification status &amp; Superadmin Override are controlled from the Customer Verification Desk.</span>`}
                    </div>
                    <div class="ef-tab-card-nav">
                        <button type="button" class="erp-btn erp-btn-secondary ef-tab-prev-btn" data-cst-prev="${t.id}" ${idx === 0 ? "hidden" : ""}>← PREV</button>
                        <button type="button" class="erp-btn erp-btn-primary ef-tab-next-btn" data-cst-next="${t.id}" ${idx === TABS.length - 1 ? "hidden" : ""}>NEXT →</button>
                    </div>
                </div>
            `;
            pagesHost.appendChild(sec);
            sec.querySelector(`#cstVerify_${t.id}`)?.addEventListener("change", ev => {
                if (ev.target.checked) {
                    const user = getUserStamp();
                    tabVerificationStatus[t.id] = {
                        ...(tabVerificationStatus[t.id] || {}),
                        makerChecked: true,
                        makerBy: user.label,
                        makerUserId: Number(user.userId) || null,
                        makerAt: new Date().toISOString()
                    };
                    applyTabLock(t.id);
                    refreshProgress();
                    status(root, `TAB ${t.badge} MAKER SELF-CHECK CONFIRMED BY ${user.label}`, "success");
                }
            });
            sec.querySelector(`#cstUnlock_${t.id}`)?.addEventListener("click", () => {
                if (formMode === "view") return;
                tabVerificationStatus[t.id] = {
                    ...(tabVerificationStatus[t.id] || {}),
                    makerChecked: false,
                    makerBy: "",
                    makerUserId: null,
                    makerAt: ""
                };
                applyTabLock(t.id);
                refreshProgress();
                status(root, `TAB ${t.badge} UNLOCKED FOR REVISION`);
            });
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
                <label class="ef-field"><span>CUSTOMER ID (AUTO)</span><input id="cst_customer_code" readonly placeholder="Auto-generated (CST-2026-0001)"></label>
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
                <label class="ef-field"><span>CUSTOMER STATUS</span>
                    <select id="cst_customer_status">
                        <option value="Active">Active</option><option value="Inactive">Inactive</option><option value="Blocked">Blocked</option>
                    </select>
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

        // TAB 4: STATUTORY KYC & BANK DETAILS (STRUCTURED COMPLIANCE MATRIX)
        document.getElementById("cstBody_tab4").innerHTML = `
            <div id="cstStandardKycSection" class="cst-matrix-section"></div>
            <div id="cstBankSection" class="cst-matrix-section"></div>
            <div id="cstOtherDocsSection" class="cst-matrix-section"></div>
            <div id="cstRequestedDocsSection" class="cst-matrix-section" hidden></div>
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

        // TAB 6: AUDIT & COMPLIANCE STATUS
        document.getElementById("cstBody_tab6").innerHTML = `
            <div class="ef-grid ef-grid-3">
                <label class="ef-field"><span>CREATED BY (AUTO)</span><input id="cst_created_by" readonly placeholder="Auto on save"></label>
                <label class="ef-field"><span>CREATED DATE (AUTO)</span><input id="cst_created_at" readonly placeholder="Auto on save"></label>
                <label class="ef-field"><span>MAKER SELF-CHECKED BY</span><input id="cst_maker_checked_by" readonly placeholder="Stamped when Maker confirms tabs"></label>
                <label class="ef-field"><span>MODIFIED BY (AUTO)</span><input id="cst_modified_by" readonly placeholder="Auto on save"></label>
                <label class="ef-field"><span>MODIFIED DATE (AUTO)</span><input id="cst_modified_at" readonly placeholder="Auto on save"></label>
                <label class="ef-field"><span>OVERALL VERIFICATION STATUS</span>
                    <select id="cst_overall_verification_status">
                        <option value="Pending">Pending</option>
                        <option value="Verified">Verified</option>
                        <option value="Rejected">Rejected</option>
                    </select>
                </label>
                <label class="ef-field"><span>VERIFIED / REVIEWED BY</span><input id="cst_verified_by" readonly placeholder="Checker User ID"></label>
                <label class="ef-field"><span>VERIFICATION DATE</span><input id="cst_verification_date" readonly placeholder="Auto-stamped on verification"></label>
                <label class="ef-field ef-full"><span>CHECKER / OVERRIDE REMARKS</span><input id="cst_verification_remarks" readonly placeholder="Verification Desk comments &amp; audit notes"></label>
            </div>
            <div id="cstTab6OverrideHost"></div>
        `;

        function buildFileCell({ attachment, disabled, onUpload, onRemove, label }) {
            const cell = el("div", "cst-file-cell");
            if (!disabled) {
                const inp = el("input");
                inp.type = "file";
                inp.accept = ".pdf,.jpg,.jpeg,.png,.webp";
                inp.onchange = async () => {
                    const f = inp.files?.[0];
                    if (!f) return;
                    try {
                        const att = await readAttachmentFile(f);
                        onUpload(att);
                    } catch (err) {
                        inp.value = "";
                        status(root, err.message, "error");
                    }
                };
                cell.append(inp);
            }
            if (attachment && (attachment.name || attachment.file_url || attachment.dataUrl)) {
                const row = el("div", "cst-file-row");
                const chip = el("span", "cst-file-chip", attachment.name || "Attached File");
                chip.title = attachment.name || "";
                row.append(chip);
                const prevBtn = el("button", "cst-mini-btn", "Preview");
                prevBtn.type = "button";
                prevBtn.onclick = () => openDocumentPreviewModal(attachment, label);
                const dlBtn = el("button", "cst-mini-btn", "Download");
                dlBtn.type = "button";
                dlBtn.onclick = () => triggerDownload(attachment);
                row.append(prevBtn, dlBtn);
                if (!disabled && onRemove) {
                    const rmBtn = el("button", "cst-mini-btn is-reject", "Remove");
                    rmBtn.type = "button";
                    rmBtn.onclick = onRemove;
                    row.append(rmBtn);
                }
                cell.append(row);
            } else if (disabled) {
                cell.append(el("small", "ef-file-meta", "Not applicable / locked"));
            }
            return cell;
        }

        function renderTab4Matrices() {
            const tab4Frozen = formMode === "view" || isTabLocked("tab4");

            // SECTION A — STANDARD STATUTORY DOCUMENTS TABLE
            const stdHost = document.getElementById("cstStandardKycSection");
            stdHost.replaceChildren();
            const stdHead = el("div", "cst-matrix-head");
            const stdTitle = el("div");
            stdTitle.append(
                el("strong", "", "SECTION A — STANDARD STATUTORY DOCUMENTS"),
                el("small", "", "Set Applicable (YES/NO). Selecting NO freezes Document Number and File Attachment; selecting YES unlocks mandatory compliance inputs.")
            );
            stdHead.append(stdTitle);
            stdHost.append(stdHead);

            const stdTable = el("table", "cst-kyc-matrix-table");
            stdTable.innerHTML = `<thead><tr>
                <th style="width:170px;">DOCUMENT NAME</th>
                <th style="width:100px;">APPLICABLE</th>
                <th style="width:210px;">DOCUMENT NUMBER *</th>
                <th>FILE ATTACHMENT * (PDF / JPG / PNG)</th>
                <th style="width:140px;">STATUS &amp; REMARK</th>
            </tr></thead>`;
            const stdBody = el("tbody");

            const renderStandardRow = (def) => {
                const state = kycState[def.key] || (kycState[def.key] = { applicable: false, docNumber: "", attachment: null, verificationStatus: "Pending", riskRemark: "Clear", checkerRemark: "", verifiedBy: "" });
                const tr = el("tr", state.applicable ? "" : "is-frozen-row");
                const disabled = tab4Frozen || !state.applicable;

                const nameTd = el("td");
                nameTd.append(el("strong", "", def.label));

                const ynTd = el("td");
                const ynSel = el("select", "cst-yn-select");
                ynSel.innerHTML = `<option value="false">NO</option><option value="true">YES</option>`;
                ynSel.value = state.applicable ? "true" : "false";
                ynSel.disabled = tab4Frozen;
                ynSel.onchange = () => {
                    state.applicable = ynSel.value === "true";
                    if (!state.applicable) {
                        state.docNumber = "";
                        state.attachment = null;
                        state.verificationStatus = "Pending";
                        state.checkerRemark = "";
                        state.verifiedBy = "";
                    }
                    renderTab4Matrices();
                    refreshProgress();
                };
                ynTd.append(ynSel);

                const numTd = el("td");
                const numInp = el("input");
                numInp.value = state.docNumber || "";
                numInp.placeholder = state.applicable ? def.placeholder : "Locked (NO)";
                numInp.disabled = disabled;
                numInp.oninput = () => { state.docNumber = numInp.value.toUpperCase(); refreshProgress(); };
                numTd.append(numInp);

                const fileTd = el("td");
                fileTd.append(buildFileCell({
                    attachment: state.attachment,
                    disabled,
                    label: def.label,
                    onUpload: (att) => {
                        state.attachment = att;
                        if (state.verificationStatus === "Rejected") state.verificationStatus = "Pending";
                        renderTab4Matrices();
                        refreshProgress();
                        status(root, `Attached ${att.name} to ${def.label}`, "success");
                    },
                    onRemove: () => {
                        state.attachment = null;
                        renderTab4Matrices();
                        refreshProgress();
                    }
                }));

                const stTd = el("td");
                const stText = state.applicable ? (state.verificationStatus || "Pending") : "Not Applicable";
                stTd.append(el("span", "ef-status-badge " + (state.applicable ? statusBadgeClass(stText) : ""), stText));
                if (state.checkerRemark) {
                    stTd.append(el("small", "ef-crm-sub", state.checkerRemark));
                }

                tr.append(nameTd, ynTd, numTd, fileTd, stTd);
                stdBody.append(tr);
            };

            CORE_KYC_DEFS.forEach(renderStandardRow);
            if (showExtraKyc || EXTRA_KYC_DEFS.some(d => kycState[d.key]?.applicable)) {
                EXTRA_KYC_DEFS.forEach(renderStandardRow);
            }
            stdTable.append(stdBody);
            stdHost.append(stdTable);

            const optBar = el("div", "cst-optional-toggle");
            optBar.append(el("span", "", "Optional Extended Statutory Codes (IEC, EPFO, ESIC, Master Agreement)"));
            const togExtraBtn = el("button", "cst-mini-btn", showExtraKyc ? "Hide Optional Rows" : "+ Show Optional Rows (IEC, EPFO, ESIC, Master Agreement)");
            togExtraBtn.type = "button";
            togExtraBtn.onclick = () => { showExtraKyc = !showExtraKyc; renderTab4Matrices(); };
            optBar.append(togExtraBtn);
            stdHost.append(optBar);

            // SECTION B — BANK DETAILS & CANCELLED CHEQUE COMPLIANCE
            const bankHost = document.getElementById("cstBankSection");
            bankHost.replaceChildren();
            const bHead = el("div", "cst-matrix-head");
            const bLeft = el("div");
            bLeft.append(
                el("strong", "", "SECTION B — BANK DETAILS & CANCELLED CHEQUE COMPLIANCE"),
                el("small", "", "Settlement bank account verification & cancelled cheque attachment (PDF/JPG)")
            );
            const bRight = el("div", "cst-matrix-actions");
            const bBadge = el("span", "ef-status-badge " + statusBadgeClass(bankState.applicable ? bankState.verificationStatus : ""), bankState.applicable ? (bankState.verificationStatus || "Pending") : "Not Applicable");
            const bYn = el("select", "cst-yn-select");
            bYn.innerHTML = `<option value="false">NO</option><option value="true">YES</option>`;
            bYn.value = bankState.applicable ? "true" : "false";
            bYn.disabled = tab4Frozen;
            bYn.onchange = () => {
                bankState.applicable = bYn.value === "true";
                if (!bankState.applicable) bankState = defaultBankState();
                renderTab4Matrices();
                refreshProgress();
            };
            bRight.append(bBadge, bYn);
            bHead.append(bLeft, bRight);
            bankHost.append(bHead);

            const bDisabled = tab4Frozen || !bankState.applicable;
            const bBodyWrap = el("div", "", "");
            bBodyWrap.style.padding = "12px 14px";
            if (!bankState.applicable) bBodyWrap.style.opacity = "0.68";
            const bGrid = el("div", "ef-grid ef-grid-3");

            const addBankField = (label, key, placeholder, isSelect = false) => {
                const wrap = el("label", "ef-field");
                wrap.append(el("span", "", label));
                if (isSelect) {
                    const sel = el("select");
                    sel.innerHTML = `<option>Current</option><option>Savings</option><option>OD / CC</option>`;
                    sel.value = bankState[key] || "Current";
                    sel.disabled = bDisabled;
                    sel.onchange = () => { bankState[key] = sel.value; };
                    wrap.append(sel);
                } else {
                    const inp = el("input");
                    inp.value = bankState[key] || "";
                    inp.placeholder = bankState.applicable ? placeholder : "Locked (NO)";
                    inp.disabled = bDisabled;
                    inp.oninput = () => { bankState[key] = key.includes("Code") ? inp.value.toUpperCase() : inp.value; refreshProgress(); };
                    wrap.append(inp);
                }
                bGrid.append(wrap);
            };
            addBankField("BANK NAME *", "bankName", "e.g. HDFC Bank Ltd");
            addBankField("ACCOUNT NUMBER *", "accountNumber", "Account Number");
            addBankField("ACCOUNT TYPE", "accountType", "", true);
            addBankField("IFSC CODE *", "ifscCode", "e.g. HDFC0000014");
            addBankField("RTGS / NEFT CODE", "rtgsNeftCode", "IFSC / RTGS routing code");

            const chqWrap = el("div", "ef-field");
            chqWrap.append(el("span", "", "CANCELLED CHEQUE ATTACHMENT (PDF / JPG)"));
            chqWrap.append(buildFileCell({
                attachment: bankState.cancelledCheque,
                disabled: bDisabled,
                label: "Bank Cancelled Cheque",
                onUpload: (att) => {
                    bankState.cancelledCheque = att;
                    if (bankState.verificationStatus === "Rejected") bankState.verificationStatus = "Pending";
                    renderTab4Matrices();
                    refreshProgress();
                    status(root, `Attached ${att.name} as Cancelled Cheque`, "success");
                },
                onRemove: () => { bankState.cancelledCheque = null; renderTab4Matrices(); refreshProgress(); }
            }));
            bGrid.append(chqWrap);
            bBodyWrap.append(bGrid);
            if (bankState.checkerRemark) {
                bBodyWrap.append(el("div", "cst-alert-banner", `Checker Remark: ${bankState.checkerRemark}`));
            }
            bankHost.append(bBodyWrap);

            // SECTION C — OTHERS DOCUMENT (DYNAMIC LIST)
            const othHost = document.getElementById("cstOtherDocsSection");
            othHost.replaceChildren();
            const oHead = el("div", "cst-matrix-head");
            const oLeft = el("div");
            oLeft.append(
                el("strong", "", "SECTION C — OTHERS DOCUMENT (DYNAMIC LIST)"),
                el("small", "", "Add custom documents (Board Resolution, ISO, Trade License, FSSAI, NDA, etc.) with database-backed Document Type selector")
            );
            const oRight = el("div", "cst-matrix-actions");
            if (!tab4Frozen) {
                const addTypeBtn = el("button", "erp-btn erp-btn-secondary", "+ Add Type");
                addTypeBtn.type = "button";
                addTypeBtn.onclick = () => { showAddDocTypeBar = !showAddDocTypeBar; renderTab4Matrices(); };
                const addDocBtn = el("button", "erp-btn erp-btn-primary", "+ Add Document");
                addDocBtn.type = "button";
                addDocBtn.onclick = () => {
                    otherDocs.push({
                        docKey: "other_" + Date.now() + "_" + (otherDocs.length + 1),
                        docName: "",
                        docType: docTypesCatalog[0]?.type_name || "Other",
                        docNumber: "",
                        attachment: null,
                        verificationStatus: "Pending",
                        checkerRemark: ""
                    });
                    renderTab4Matrices();
                    refreshProgress();
                };
                oRight.append(addTypeBtn, addDocBtn);
            }
            oHead.append(oLeft, oRight);
            othHost.append(oHead);

            if (showAddDocTypeBar && !tab4Frozen) {
                const bar = el("div", "cst-add-type-bar");
                const typeInp = el("input");
                typeInp.placeholder = "New Document Type Name (e.g. Hazardous Permit)";
                typeInp.maxLength = 100;
                const saveTypeBtn = el("button", "erp-btn erp-btn-primary", "SAVE TYPE");
                saveTypeBtn.type = "button";
                saveTypeBtn.onclick = async () => {
                    const name = typeInp.value.trim();
                    if (!name) return status(root, "Enter a Document Type name", "error");
                    try {
                        await api("/api/cst/doc-types", { type_name: name });
                        await loadDocTypesCatalog();
                        showAddDocTypeBar = false;
                        renderTab4Matrices();
                        status(root, `Document Type '${name}' saved`, "success");
                    } catch (err) {
                        status(root, err.message, "error");
                    }
                };
                bar.append(typeInp, saveTypeBtn);
                othHost.append(bar);
            }

            const oTable = el("table", "cst-kyc-matrix-table");
            oTable.innerHTML = `<thead><tr>
                <th>NAME OF DOCUMENT *</th>
                <th style="width:190px;">DOCUMENT TYPE</th>
                <th style="width:170px;">DOCUMENT NUMBER *</th>
                <th>FILE ATTACHMENT * (PDF / JPG)</th>
                <th style="width:110px;">STATUS</th>
                <th style="width:76px;">ACTION</th>
            </tr></thead>`;
            const oBody = el("tbody");
            if (!otherDocs.length) {
                const tr = el("tr");
                const td = el("td", "ef-empty-cell", "No additional documents added. Click '+ Add Document' to attach custom documents.");
                td.colSpan = 6;
                tr.append(td);
                oBody.append(tr);
            } else {
                otherDocs.forEach((od, idx) => {
                    const tr = el("tr");
                    const nTd = el("td");
                    const nInp = el("input");
                    nInp.value = od.docName || "";
                    nInp.placeholder = "e.g. Plant Fire NOC 2026";
                    nInp.disabled = tab4Frozen;
                    nInp.oninput = () => { od.docName = nInp.value; };
                    nTd.append(nInp);

                    const tTd = el("td");
                    const tSel = el("select");
                    const opts = [...new Set([...docTypesCatalog.map(x => x.type_name), od.docType, "Other"].filter(Boolean))];
                    opts.forEach(opt => tSel.append(new Option(opt, opt)));
                    tSel.value = od.docType || opts[0] || "Other";
                    tSel.disabled = tab4Frozen;
                    tSel.onchange = () => { od.docType = tSel.value; };
                    tTd.append(tSel);

                    const numTd = el("td");
                    const numInp = el("input");
                    numInp.value = od.docNumber || "";
                    numInp.placeholder = "Document Ref No.";
                    numInp.disabled = tab4Frozen;
                    numInp.oninput = () => { od.docNumber = numInp.value.toUpperCase(); };
                    numTd.append(numInp);

                    const fTd = el("td");
                    fTd.append(buildFileCell({
                        attachment: od.attachment,
                        disabled: tab4Frozen,
                        label: od.docName || od.docType || `Other Doc #${idx + 1}`,
                        onUpload: (att) => {
                            od.attachment = att;
                            if (od.verificationStatus === "Rejected") od.verificationStatus = "Pending";
                            renderTab4Matrices();
                            refreshProgress();
                        },
                        onRemove: () => { od.attachment = null; renderTab4Matrices(); refreshProgress(); }
                    }));

                    const sTd = el("td");
                    sTd.append(el("span", "ef-status-badge " + statusBadgeClass(od.verificationStatus), od.verificationStatus || "Pending"));
                    if (od.checkerRemark) sTd.append(el("small", "ef-crm-sub", od.checkerRemark));

                    const aTd = el("td");
                    if (!tab4Frozen) {
                        const rmBtn = el("button", "cst-mini-btn is-reject", "Remove");
                        rmBtn.type = "button";
                        rmBtn.onclick = () => { otherDocs.splice(idx, 1); renderTab4Matrices(); refreshProgress(); };
                        aTd.append(rmBtn);
                    }
                    tr.append(nTd, tTd, numTd, fTd, sTd, aTd);
                    oBody.append(tr);
                });
            }
            oTable.append(oBody);
            othHost.append(oTable);

            // SECTION D — CHECKER REQUESTED ADDITIONAL DOCUMENTS (MAKER FULFILLMENT)
            const reqHost = document.getElementById("cstRequestedDocsSection");
            reqHost.replaceChildren();
            reqHost.hidden = !additionalRequests.length;
            if (additionalRequests.length) {
                const rHead = el("div", "cst-matrix-head");
                const rLeft = el("div");
                rLeft.append(
                    el("strong", "", "SECTION D — CHECKER REQUESTED ADDITIONAL DOCUMENTS"),
                    el("small", "", "Upload documents specifically requested by the Verification Desk Checker")
                );
                rHead.append(rLeft);
                reqHost.append(rHead);

                const rTable = el("table", "cst-kyc-matrix-table");
                rTable.innerHTML = `<thead><tr>
                    <th>REQUESTED DOCUMENT</th>
                    <th style="width:90px;">MANDATORY</th>
                    <th>CHECKER REMARK</th>
                    <th style="width:160px;">DOCUMENT NUMBER</th>
                    <th>UPLOAD FILE (PDF / JPG)</th>
                    <th style="width:110px;">STATUS</th>
                </tr></thead>`;
                const rBody = el("tbody");
                additionalRequests.forEach(rq => {
                    const tr = el("tr");
                    tr.append(
                        el("td", "ef-strong-cell", rq.docName || ""),
                        el("td", "", rq.isMandatory ? "YES *" : "NO"),
                        el("td", "", rq.checkerRemark || "—")
                    );
                    const numTd = el("td");
                    const numInp = el("input");
                    numInp.value = rq.docNumber || "";
                    numInp.placeholder = "Ref / Doc No.";
                    numInp.disabled = formMode === "view";
                    numInp.oninput = () => { rq.docNumber = numInp.value.toUpperCase(); };
                    numTd.append(numInp);

                    const fTd = el("td");
                    fTd.append(buildFileCell({
                        attachment: rq.attachment,
                        disabled: formMode === "view",
                        label: rq.docName,
                        onUpload: async (att) => {
                            rq.attachment = att;
                            rq.verificationStatus = "Pending";
                            if (editingCustomerId) {
                                try {
                                    const res = await api(`/api/cst/customers/${editingCustomerId}/verify`, {
                                        action: "submit_additional_doc",
                                        doc_key: rq.docKey,
                                        doc_name: rq.docName,
                                        doc_number: rq.docNumber || "",
                                        attachment: att
                                    });
                                    applyCustomerData(res.customer);
                                    status(root, `Uploaded requested document: ${rq.docName}`, "success");
                                    return;
                                } catch (err) {
                                    status(root, err.message, "error");
                                }
                            }
                            renderTab4Matrices();
                        },
                        onRemove: () => { rq.attachment = null; renderTab4Matrices(); }
                    }));

                    const stTd = el("td");
                    stTd.append(el("span", "ef-status-badge " + statusBadgeClass(rq.verificationStatus), rq.verificationStatus || "Requested"));
                    tr.append(numTd, fTd, stTd);
                    rBody.append(tr);
                });
                rTable.append(rBody);
                reqHost.append(rTable);
            }
        }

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
                    if (pin.length !== 6) { if (pinHintEl) pinHintEl.textContent = ""; return; }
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
                        } else if (pinHintEl) pinHintEl.textContent = "PIN not found — enter manually";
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
                    } else w.append(inp);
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

        const tdsAppEl = document.getElementById("cst_tds_applicable");
        const tdsSecEl = document.getElementById("cst_tds_section");
        function syncTds() {
            const yes = tdsAppEl.value === "true";
            tdsSecEl.dataset.ruleDisabled = yes ? "" : "1";
            tdsSecEl.disabled = formMode === "view" || isTabLocked("tab5") || !yes;
            if (!yes) tdsSecEl.value = "";
        }
        tdsAppEl.addEventListener("change", () => { syncTds(); refreshProgress(); });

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
                    pinHint.textContent = res.city ? `Found: ${res.city}, ${res.state}` : `State detected: ${res.state}`;
                    refreshProgress();
                } else pinHint.textContent = "PIN not found — enter manually";
            } catch {
                if (seq === mainPinSeq) pinHint.textContent = "Lookup failed — enter manually";
            }
        });

        function applyTabLock(tabId) {
            const page = root.querySelector(`[data-cst-page="${tabId}"]`);
            if (!page) return;
            const locked = isTabLocked(tabId);
            const ro = formMode === "view";
            const meta = tabVerificationStatus[tabId] || {};
            const body = document.getElementById("cstBody_" + tabId);
            if (body) {
                body.querySelectorAll("input, select, textarea, button").forEach(ctrl => {
                    if (ctrl.id === "cstTab5AgreementBtn") { ctrl.disabled = false; return; }
                    if (tabId === "tab4") return; // Tab 4 controls managed inside renderTab4Matrices()
                    ctrl.disabled = ro || locked;
                });
            }
            page.classList.toggle("is-tab-locked", locked);
            const cb = document.getElementById("cstVerify_" + tabId);
            if (cb) {
                cb.checked = locked;
                cb.disabled = ro || locked;
            }
            const badge = document.getElementById("cstLockBadge_" + tabId);
            if (badge) {
                badge.hidden = !locked;
                if (locked) {
                    const who = meta.makerBy || getUserStamp().label;
                    const when = fmtShortStamp(meta.makerAt);
                    badge.textContent = `✔ Maker Confirmed by ${who}${when ? " · " + when : ""}`;
                } else {
                    badge.textContent = "";
                }
            }
            const checkerPill = root.querySelector(`[data-cst-checker-pill="${tabId}"]`);
            if (checkerPill) {
                const cst = meta.checkerStatus || "Pending";
                checkerPill.hidden = !meta.makerChecked && cst === "Pending";
                checkerPill.textContent = cst === "Approved"
                    ? `Checker Approved (${meta.checkerBy || ""})`
                    : cst === "Rejected"
                        ? `Checker Rejected: ${meta.checkerRemark || ""}`
                        : "Queued for Checker";
                checkerPill.classList.toggle("is-complete", cst === "Approved");
            }
            const unlockBtn = document.getElementById("cstUnlock_" + tabId);
            if (unlockBtn) unlockBtn.hidden = ro || !locked;
            if (tabId === "tab3") {
                const addBtn = document.getElementById("cstAddBranchAddrBtn");
                if (addBtn) addBtn.hidden = ro || locked;
                syncBillingAddr();
                renderBranchAddresses();
            } else if (tabId === "tab4") {
                renderTab4Matrices();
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
                if (t.id === "tab4") {
                    const applicableDocs = ALL_KYC_DEFS.filter(d => kycState[d.key]?.applicable);
                    const total4 = applicableDocs.length + (bankState.applicable ? 3 : 0) + otherDocs.length;
                    const filled4 = applicableDocs.filter(d => String(kycState[d.key]?.docNumber || "").trim() !== "").length
                        + (bankState.applicable ? [bankState.bankName, bankState.accountNumber, bankState.ifscCode].filter(v => String(v || "").trim() !== "").length : 0)
                        + otherDocs.filter(o => o.docName && o.docNumber).length;
                    totalAll += Math.max(1, total4);
                    filledAll += total4 ? filled4 : 0;
                    const pill = root.querySelector(`[data-cst-section-count="${t.id}"]`);
                    if (pill) {
                        pill.textContent = total4 ? `${filled4} / ${total4} Filled` : "Configure YES/NO";
                        pill.classList.toggle("is-complete", total4 > 0 && filled4 === total4);
                    }
                } else {
                    const fields = Array.from(body.querySelectorAll("input, select, textarea"))
                        .filter(f => !f.dataset.ruleDisabled && !f.readOnly && f.type !== "file" && f.type !== "button" && f.type !== "checkbox");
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
                if (dot) dot.hidden = !tabVerificationStatus[t.id]?.makerChecked;
            });
            const pct = totalAll ? Math.round((filledAll / totalAll) * 100) : 0;
            const confirmedCnt = ["tab1", "tab2", "tab3", "tab4", "tab5"].filter(k => tabVerificationStatus[k]?.makerChecked).length;
            document.getElementById("cstOverallFill").style.width = pct + "%";
            document.getElementById("cstOverallPercent").textContent = pct + "%";
            document.getElementById("cstOverallCounts").textContent = `${filledAll} / ${totalAll} Filled · ${confirmedCnt}/5 Tabs Maker-Confirmed`;
            document.getElementById("cstProgressTrack").setAttribute("aria-valuenow", String(pct));
            document.getElementById("cstFormProgress").classList.toggle("is-complete", totalAll > 0 && filledAll === totalAll);
        }

        document.getElementById("cstForm").addEventListener("input", refreshProgress);
        document.getElementById("cstForm").addEventListener("change", refreshProgress);

        function showRegisterView() {
            setViewMode("register");
            editingCustomerId = null;
            editingSnapshot = null;
        }

        function setFormMode(mode) {
            formMode = mode;
            const ro = mode === "view";
            document.getElementById("cstFormModeTitle").textContent = mode === "new" ? "CREATE CUSTOMER" : mode === "edit" ? "EDIT CUSTOMER" : "VIEW CUSTOMER";
            document.getElementById("cstSaveBtn").hidden = ro;
            window.erpSetBtn?.(document.getElementById("cstSaveBtn"), "save", mode === "new" ? "SAVE" : "UPDATE", mode === "new" ? "Save new Customer" : "Save Customer changes");
            document.getElementById("cstResetBtn").hidden = ro;
            document.getElementById("cstOpenVerifyDeskFromForm").hidden = !editingCustomerId;
            window.erpSetBtn?.(document.getElementById("cstCancelBtn"), ro ? "back" : "cancel", "", ro ? "Back to Customer Register" : "Return to Customer Register");
            TABS.forEach(t => applyTabLock(t.id));
        }

        function renderEntryAlertBanner(c) {
            const hostEl = document.getElementById("cstEntryAlertHost");
            hostEl.replaceChildren();
            const pendingReqs = (c.additional_doc_requests || []).filter(r => r.verificationStatus === "Requested");
            if (c.overall_verification_status === "Rejected") {
                const ban = el("div", "cst-alert-banner");
                ban.append(el("span", "", `REJECTED BY VERIFICATION DESK: ${c.verification_remarks || "Please review Checker remarks and re-submit."}`));
                const jump = el("button", "cst-mini-btn", "Open Tab 04 Compliance");
                jump.type = "button";
                jump.onclick = () => switchTab("tab4");
                ban.append(jump);
                hostEl.append(ban);
            } else if (pendingReqs.length) {
                const ban = el("div", "cst-alert-banner is-request");
                ban.append(el("span", "", `CHECKER REQUESTED ${pendingReqs.length} ADDITIONAL DOCUMENT(S): ${pendingReqs.map(r => r.docName).join(", ")}`));
                const jump = el("button", "cst-mini-btn", "Upload in Tab 04");
                jump.type = "button";
                jump.onclick = () => switchTab("tab4");
                ban.append(jump);
                hostEl.append(ban);
            } else if (c.superadmin_override?.overridden) {
                const ban = el("div", "cst-alert-banner is-override");
                ban.append(el("span", "", `SUPERADMIN OVERRIDE ACTIVE (${c.superadmin_override.overridden_by}): ${c.superadmin_override.reason || ""}`));
                hostEl.append(ban);
            }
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
            if (brSel && wantedBrId && Array.from(brSel.options).some(o => o.value === wantedBrId)) brSel.value = wantedBrId;
            else if (brSel && brSel.options.length) brSel.selectedIndex = 0;

            setVal("cst_customer_type", c.customer_type || "");
            setVal("cst_legal_entity_type", c.legal_entity_type || "");
            setVal("cst_trade_name", c.trade_name || "");
            setVal("cst_group_parent_company", c.group_parent_company || "");
            setVal("cst_customer_status", c.customer_status || "Active");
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
            const docMap = new Map();
            (c.documents || []).forEach(doc => docMap.set(`${doc.doc_category}:${doc.doc_key}`, doc));
            if (c.kyc_documents && typeof c.kyc_documents === "object") {
                ALL_KYC_DEFS.forEach(def => {
                    if (c.kyc_documents[def.key]) {
                        kycState[def.key] = { ...kycState[def.key], ...c.kyc_documents[def.key] };
                        const docRow = docMap.get(`standard:${def.key}`);
                        if (docRow) {
                            kycState[def.key].verificationStatus = docRow.verification_status || kycState[def.key].verificationStatus;
                            kycState[def.key].checkerRemark = docRow.checker_remark || kycState[def.key].checkerRemark || "";
                            if (docRow.has_file && (!kycState[def.key].attachment || !kycState[def.key].attachment.file_url)) {
                                kycState[def.key].attachment = {
                                    ...(kycState[def.key].attachment || {}),
                                    name: docRow.file_name,
                                    type: docRow.mime_type,
                                    size: docRow.file_size,
                                    document_id: docRow.document_id,
                                    file_url: docRow.file_url
                                };
                            }
                        }
                    }
                });
            }
            bankState = c.bank_details && typeof c.bank_details === "object" ? { ...defaultBankState(), ...c.bank_details } : defaultBankState();
            const chqDoc = docMap.get("bank_cheque:cancelled_cheque");
            if (chqDoc) {
                bankState.verificationStatus = chqDoc.verification_status || bankState.verificationStatus;
                bankState.checkerRemark = chqDoc.checker_remark || bankState.checkerRemark || "";
                if (chqDoc.has_file && (!bankState.cancelledCheque || !bankState.cancelledCheque.file_url)) {
                    bankState.cancelledCheque = {
                        ...(bankState.cancelledCheque || {}),
                        name: chqDoc.file_name,
                        type: chqDoc.mime_type,
                        size: chqDoc.file_size,
                        document_id: chqDoc.document_id,
                        file_url: chqDoc.file_url
                    };
                }
            }
            otherDocs = Array.isArray(c.other_documents) ? JSON.parse(JSON.stringify(c.other_documents)) : [];
            otherDocs.forEach(od => {
                const docRow = docMap.get(`other:${od.docKey}`);
                if (docRow) {
                    od.verificationStatus = docRow.verification_status || od.verificationStatus;
                    od.checkerRemark = docRow.checker_remark || od.checkerRemark || "";
                    if (docRow.has_file && (!od.attachment || !od.attachment.file_url)) {
                        od.attachment = { ...(od.attachment || {}), name: docRow.file_name, type: docRow.mime_type, size: docRow.file_size, document_id: docRow.document_id, file_url: docRow.file_url };
                    }
                }
            });
            additionalRequests = Array.isArray(c.additional_doc_requests) ? JSON.parse(JSON.stringify(c.additional_doc_requests)) : [];
            additionalRequests.forEach(rq => {
                const docRow = docMap.get(`additional_request:${rq.docKey}`);
                if (docRow) {
                    rq.verificationStatus = docRow.verification_status || rq.verificationStatus;
                    rq.checkerRemark = docRow.checker_remark || rq.checkerRemark || "";
                    if (docRow.has_file && (!rq.attachment || !rq.attachment.file_url)) {
                        rq.attachment = { ...(rq.attachment || {}), name: docRow.file_name, type: docRow.mime_type, size: docRow.file_size, document_id: docRow.document_id, file_url: docRow.file_url };
                    }
                }
            });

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
            setVal("cst_maker_checked_by", c.maker_checked_by ? `${c.maker_checked_by} (${fmtShortStamp(c.maker_checked_at)})` : "Pending Maker Self-Check");
            setVal("cst_modified_by", c.modified_by || "AUTO ON SAVE");
            setVal("cst_modified_at", fmtDateTime(c.modified_at));
            setVal("cst_overall_verification_status", c.overall_verification_status || "Pending");
            setVal("cst_verified_by", c.verified_by || "");
            setVal("cst_verification_date", c.verification_date ? fmtDateTime(c.verification_date) : "AUTO ON VERIFICATION");
            setVal("cst_verification_remarks", c.verification_remarks || "");

            const tab6Ov = document.getElementById("cstTab6OverrideHost");
            if (tab6Ov) {
                tab6Ov.replaceChildren();
                if (c.superadmin_override?.overridden) {
                    const box = el("div", "cst-alert-banner is-override");
                    box.style.marginTop = "12px";
                    box.append(el("span", "", `SUPERADMIN OVERRIDE APPROVED by ${c.superadmin_override.overridden_by} · Reason: ${c.superadmin_override.reason}`));
                    if (c.superadmin_override.file_url || c.superadmin_override.document_id) {
                        const prev = el("button", "cst-mini-btn is-override", `Preview Signed Declaration (${c.superadmin_override.file_name || "PDF"})`);
                        prev.type = "button";
                        prev.onclick = () => openDocumentPreviewModal({
                            name: c.superadmin_override.file_name,
                            document_id: c.superadmin_override.document_id,
                            file_url: c.superadmin_override.file_url
                        }, "Superadmin Override Signed Declaration");
                        box.append(prev);
                    }
                    tab6Ov.append(box);
                }
            }

            tabVerificationStatus = emptyTabVerificationStatus();
            const srcStatus = c.tab_verification_status || {};
            const leg = c.tab_verifications || {};
            TABS.forEach(t => {
                const s = srcStatus[t.id] || {};
                const checked = s.makerChecked !== undefined ? Boolean(s.makerChecked) : Boolean(leg[t.id]);
                tabVerificationStatus[t.id] = {
                    ...tabVerificationStatus[t.id],
                    ...s,
                    makerChecked: checked,
                    makerBy: checked ? (s.makerBy || c.maker_checked_by || c.modified_by || getUserStamp().label) : ""
                };
            });

            renderEntryAlertBanner(c);
            pinHint.textContent = "";
            TABS.forEach(t => applyTabLock(t.id));
            refreshProgress();
        }

        function collectPayload() {
            const g = id => (document.getElementById(id)?.value || "").trim();
            const tabLegacy = {};
            TABS.forEach(t => { tabLegacy[t.id] = Boolean(tabVerificationStatus[t.id]?.makerChecked); });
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
                kyc_documents: kycState,
                bank_details: bankState,
                other_documents: otherDocs,
                additional_doc_requests: additionalRequests,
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
                tab_verifications: tabLegacy,
                tab_verification_status: tabVerificationStatus,
                overall_verification_status: g("cst_overall_verification_status") || "Pending",
                verified_by: g("cst_verified_by")
            };
        }

        async function openNewCustomer() {
            setViewMode("entry");
            editingCustomerId = null;
            editingSnapshot = null;
            await Promise.all([loadBranchesCatalog(0), loadDocTypesCatalog()]);
            applyCustomerData({
                customer_status: "Active",
                country: "India",
                payment_terms: "Credit",
                credit_days: 30,
                credit_limit: 0,
                default_currency: "INR",
                gst_treatment: "Registered",
                default_billing_cycle: "Monthly",
                overall_verification_status: "Pending"
            });
            setFormMode("new");
            switchTab("tab1");
            status(root, "NEW CUSTOMER REGISTRATION (CST-01)");
        }

        async function openCustomer(id, mode = "edit") {
            try {
                const [res] = await Promise.all([api("/api/cst/customers/" + id), loadDocTypesCatalog()]);
                companyContext = res.companyContext || companyContext;
                editingCustomerId = res.customer.customer_id;
                editingSnapshot = JSON.parse(JSON.stringify(res.customer));
                setViewMode("entry");
                await loadBranchesCatalog(res.customer.branch_id || 0);
                applyCustomerData(res.customer);
                setFormMode(mode);
                switchTab("tab1");
                status(root, `${res.customer.customer_code} LOADED`, "success");
            } catch (err) {
                status(root, err.message, "error");
            }
        }

        // ============================================================
        // VIEW 3: CUSTOMER VERIFICATION DESK (CHECKER REVIEW & OVERRIDE)
        // ============================================================
        async function loadVerificationQueue(openCustomerId = null) {
            try {
                const data = await api("/api/cst/verification-queue");
                verificationQueue = data.queue || [];
                companyContext = data.companyContext || companyContext;
                const pendingCount = verificationQueue.filter(c => String(c.overall_verification_status || "Pending") !== "Verified").length;
                const badge = document.getElementById("cstVerifyQueueBadge");
                if (badge) badge.textContent = String(pendingCount);
                renderVerificationQueue();
                if (openCustomerId) {
                    const target = verificationQueue.find(c => Number(c.customer_id) === Number(openCustomerId));
                    if (target) openReviewConsole(target);
                }
            } catch (err) {
                status(root, err.message, "error");
            }
        }

        function renderVerificationQueue() {
            const q = (document.getElementById("cstVerifySearch")?.value || "").trim().toLowerCase();
            const vSt = (document.getElementById("cstVerifyStatusFilter")?.value || "").trim().toLowerCase();
            const rows = verificationQueue.filter(c => {
                if (vSt && String(c.overall_verification_status || "Pending").toLowerCase() !== vSt) return false;
                if (!q) return true;
                return [c.customer_code, c.customer_name, c.pan_number, c.gstin_number, c.maker_checked_by, c.branch_name]
                    .some(v => String(v || "").toLowerCase().includes(q));
            });
            document.getElementById("cstQueueCountPill").textContent = `${rows.length} Customers`;
            const tbody = document.getElementById("cstVerifyQueueRows");
            tbody.replaceChildren();
            if (!rows.length) {
                const tr = el("tr");
                const td = el("td", "ef-empty-cell", "No customer entries match the Verification Queue filter.");
                td.colSpan = 9;
                tr.append(td);
                tbody.append(tr);
                return;
            }
            rows.forEach(c => {
                const tr = el("tr", "ef-branch-row");
                const docSummary = `${c.verified_docs_count || 0} Verified · ${c.pending_docs_count || 0} Pending` + (c.rejected_docs_count ? ` · ${c.rejected_docs_count} Rej` : "");
                const vTd = el("td");
                vTd.append(el("span", "ef-status-badge " + statusBadgeClass(c.overall_verification_status), c.overall_verification_status || "Pending"));
                const actTd = el("td");
                const revBtn = el("button", "erp-btn erp-btn-primary ef-btn-xs", "REVIEW & VERIFY");
                revBtn.type = "button";
                revBtn.onclick = () => openReviewConsole(c);
                actTd.append(revBtn);

                tr.append(
                    el("td", "ef-mono", c.customer_code || ""),
                    el("td", "ef-strong-cell", c.customer_name || ""),
                    el("td", "", c.branch_name || "Head Office"),
                    el("td", "", c.maker_checked_by || c.created_by || "—"),
                    el("td", "ef-mono", `${c.confirmed_tabs_count ?? 0} / 5`),
                    el("td", "ef-mono", String(c.attached_docs_count ?? 0)),
                    el("td", "", docSummary),
                    vTd,
                    actTd
                );
                tbody.append(tr);
            });
        }

        function getMirroredTabFields(c, tabId) {
            if (tabId === "tab1") {
                return [
                    ["Customer Code", c.customer_code],
                    ["Legal Name", c.customer_name],
                    ["Branch", c.branch_label || c.branch_name || "Head Office"],
                    ["Customer Type", c.customer_type],
                    ["Legal Entity Type", c.legal_entity_type],
                    ["Trade Name", c.trade_name],
                    ["Parent Group", c.group_parent_company],
                    ["Customer Status", c.customer_status],
                    ["Customer Since", c.customer_since],
                    ["Industry Sector", c.industry_sector],
                    ["Website", c.website],
                    ["Category / Source", [c.customer_category, c.customer_source].filter(Boolean).join(" · ")]
                ];
            }
            if (tabId === "tab2") {
                return [
                    ["Primary Contact", c.primary_contact_person],
                    ["Designation", c.designation],
                    ["Mobile Number", c.mobile_number],
                    ["Alternate Mobile", c.alternate_mobile],
                    ["Email Address", c.email_address],
                    ["Alternate Email", c.alternate_email],
                    ["Landline", c.landline],
                    ["WhatsApp", c.whatsapp_number]
                ];
            }
            if (tabId === "tab3") {
                const plants = Array.isArray(c.branch_addresses) ? c.branch_addresses : [];
                return [
                    ["PIN Code", c.pin_code],
                    ["City / District", [c.city, c.district].filter(Boolean).join(", ")],
                    ["State / Country", [c.state, c.country].filter(Boolean).join(", ")],
                    ["Registered Address", c.registered_address],
                    ["Billing Address", c.same_as_registered ? "Same as Registered" : c.billing_address],
                    ["Additional Plant / Branch Locations", plants.length ? plants.map(p => `${p.locationName || p.city} (${p.pinCode || ""})`).join("; ") : ""]
                ];
            }
            if (tabId === "tab5") {
                return [
                    ["Payment Terms", c.payment_terms],
                    ["Credit Days", `${c.credit_days ?? 0} Days`],
                    ["Credit Limit", `${c.default_currency === "USD" ? "$" : "₹"} ${fmtINR(c.credit_limit || 0)}`],
                    ["GST Treatment", c.gst_treatment],
                    ["Billing Cycle", c.default_billing_cycle],
                    ["TDS Applicable", c.tds_applicable ? `Yes (${c.tds_section || ""})` : "No"],
                    ["Turnover (Last 2 Yrs)", c.turnover_last_2_years ? `₹ ${fmtINR(c.turnover_last_2_years)}` : ""],
                    ["Projected Monthly Business", c.projected_monthly_business ? `₹ ${fmtINR(c.projected_monthly_business)}` : ""]
                ];
            }
            return [];
        }

        function openReviewConsole(customerObj) {
            reviewingCustomer = customerObj;
            verifyDrawer = null;
            document.getElementById("cstVerifyQueuePanel").hidden = true;
            const detail = document.getElementById("cstVerifyDetailPanel");
            detail.hidden = false;
            renderReviewConsole();
        }

        function renderReviewConsole() {
            const c = reviewingCustomer;
            const detail = document.getElementById("cstVerifyDetailPanel");
            if (!c || !detail) return;
            detail.replaceChildren();

            // Header bar with Checker & Superadmin actions
            const hdr = el("div", "cst-verify-header");
            const left = el("div");
            left.append(el("strong", "", `${c.customer_code} — ${c.customer_name}`));
            const meta = el("div", "cst-verify-meta");
            meta.append(
                el("span", "", `Branch: ${c.branch_name || "Head Office"}`),
                el("span", "", `Created By: ${c.created_by || "—"}`),
                el("span", "", `Maker Confirmed By: ${c.maker_checked_by || "Not Confirmed Yet"}`),
                el("span", "ef-status-badge " + statusBadgeClass(c.overall_verification_status), `Status: ${c.overall_verification_status || "Pending"}`)
            );
            left.append(meta);

            const acts = el("div", "cst-verify-actions");
            const backBtn = el("button", "erp-btn erp-btn-secondary", "← QUEUE");
            backBtn.type = "button";
            backBtn.onclick = () => {
                document.getElementById("cstVerifyDetailPanel").hidden = true;
                document.getElementById("cstVerifyQueuePanel").hidden = false;
            };
            const openEntryBtn = el("button", "erp-btn erp-btn-secondary", "EDIT IN CST-01");
            openEntryBtn.type = "button";
            openEntryBtn.onclick = () => openCustomer(c.customer_id, "edit");
            const appCustBtn = el("button", "erp-btn erp-btn-primary", "APPROVE CUSTOMER");
            appCustBtn.type = "button";
            appCustBtn.onclick = () => submitVerifyAction(c.customer_id, { action: "approve_customer" }, "Customer approved & verified");
            const rejCustBtn = el("button", "cst-mini-btn is-reject", "REJECT CUSTOMER");
            rejCustBtn.type = "button";
            rejCustBtn.onclick = () => { verifyDrawer = verifyDrawer === "reject_customer" ? null : "reject_customer"; renderReviewConsole(); };
            const reqDocBtn = el("button", "cst-mini-btn", "+ REQUEST ADDITIONAL DOC");
            reqDocBtn.type = "button";
            reqDocBtn.onclick = () => { verifyDrawer = verifyDrawer === "request_doc" ? null : "request_doc"; renderReviewConsole(); };
            const ovBtn = el("button", "cst-mini-btn is-override", "SUPERADMIN OVERRIDE");
            ovBtn.type = "button";
            ovBtn.onclick = () => { verifyDrawer = verifyDrawer === "superadmin_override" ? null : "superadmin_override"; renderReviewConsole(); };

            acts.append(backBtn, openEntryBtn, appCustBtn, rejCustBtn, reqDocBtn, ovBtn);
            hdr.append(left, acts);
            detail.append(hdr);

            if (c.verification_remarks) {
                detail.append(el("div", "cst-alert-banner " + (c.superadmin_override?.overridden ? "is-override" : (c.overall_verification_status === "Rejected" ? "" : "is-request")), `Audit / Checker Note: ${c.verification_remarks}`));
            }

            // Action Drawers (Reject Customer / Request Additional Doc / Superadmin Override)
            if (verifyDrawer === "reject_customer") {
                const dw = el("div", "cst-action-drawer is-danger");
                dw.append(el("strong", "", "REJECT ENTRY & RETURN TO MAKER"));
                const inp = el("input");
                inp.style.cssText = "width:100%;margin:8px 0;padding:7px 10px;border:1px solid #fca5a5;border-radius:6px;";
                inp.placeholder = "Enter mandatory rejection reason for Maker...";
                const row = el("div", "erp-act-dock");
                const sub = el("button", "erp-btn erp-btn-primary", "CONFIRM REJECTION");
                sub.type = "button";
                sub.onclick = () => submitVerifyAction(c.customer_id, { action: "reject_customer", remark: inp.value.trim() }, "Entry rejected and returned to Maker");
                const can = el("button", "erp-btn erp-btn-secondary", "CANCEL");
                can.type = "button";
                can.onclick = () => { verifyDrawer = null; renderReviewConsole(); };
                row.append(can, sub);
                dw.append(inp, row);
                detail.append(dw);
            } else if (verifyDrawer === "request_doc") {
                const dw = el("div", "cst-action-drawer");
                dw.append(el("strong", "", "REQUEST ADDITIONAL DOCUMENT FROM MAKER"));
                const grid = el("div", "ef-grid ef-grid-3");
                grid.style.margin = "8px 0";
                const nameInp = el("input"); nameInp.placeholder = "Document Name * (e.g. Audited Balance Sheet)";
                const mandSel = el("select"); mandSel.innerHTML = `<option value="true">Mandatory: YES</option><option value="false">Mandatory: NO</option>`;
                const remInp = el("input"); remInp.placeholder = "Checker Remarks / Instructions";
                const f1 = el("label", "ef-field"); f1.append(el("span", "", "DOCUMENT NAME *"), nameInp);
                const f2 = el("label", "ef-field"); f2.append(el("span", "", "MANDATORY"), mandSel);
                const f3 = el("label", "ef-field"); f3.append(el("span", "", "CHECKER REMARK"), remInp);
                grid.append(f1, f2, f3);
                const row = el("div", "erp-act-dock");
                const can = el("button", "erp-btn erp-btn-secondary", "CANCEL");
                can.type = "button";
                can.onclick = () => { verifyDrawer = null; renderReviewConsole(); };
                const sub = el("button", "erp-btn erp-btn-primary", "SEND DOCUMENT REQUEST");
                sub.type = "button";
                sub.onclick = () => submitVerifyAction(c.customer_id, {
                    action: "request_additional_doc",
                    doc_name: nameInp.value.trim(),
                    is_mandatory: mandSel.value === "true",
                    remark: remInp.value.trim()
                }, "Additional document request added");
                row.append(can, sub);
                dw.append(grid, row);
                detail.append(dw);
            } else if (verifyDrawer === "superadmin_override") {
                const dw = el("div", "cst-action-drawer is-override");
                dw.append(el("strong", "", "SUPERADMIN / MANAGEMENT OVERRIDE (SIGNED DECLARATION REQUIRED)"));
                const grid = el("div", "ef-grid ef-grid-2");
                grid.style.margin = "8px 0";
                const reasonInp = el("input"); reasonInp.placeholder = "Override justification reason * (e.g. MD Approved Credit Exception)";
                const refInp = el("input"); refInp.placeholder = "Declaration Reference No. (optional)";
                let declAtt = null;
                const fileInp = el("input"); fileInp.type = "file"; fileInp.accept = ".pdf,.jpg,.jpeg,.png,.webp";
                const fMeta = el("small", "ef-file-meta", "Mandatory: Attach Signed Management Declaration (PDF/JPG)");
                fileInp.onchange = async () => {
                    const f = fileInp.files?.[0];
                    if (!f) return;
                    try {
                        declAtt = await readAttachmentFile(f);
                        fMeta.textContent = `Ready: ${declAtt.name}`;
                    } catch (err) {
                        fileInp.value = "";
                        status(root, err.message, "error");
                    }
                };
                const l1 = el("label", "ef-field"); l1.append(el("span", "", "OVERRIDE JUSTIFICATION REASON *"), reasonInp);
                const l2 = el("label", "ef-field"); l2.append(el("span", "", "DECLARATION REF NO."), refInp);
                const l3 = el("div", "ef-field ef-full"); l3.append(el("span", "", "SIGNED DECLARATION ATTACHMENT * (PDF / JPG / PNG)"), fileInp, fMeta);
                grid.append(l1, l2, l3);
                const row = el("div", "erp-act-dock");
                const can = el("button", "erp-btn erp-btn-secondary", "CANCEL");
                can.type = "button";
                can.onclick = () => { verifyDrawer = null; renderReviewConsole(); };
                const sub = el("button", "erp-btn erp-btn-primary", "AUTHORIZE SUPERADMIN OVERRIDE");
                sub.type = "button";
                sub.onclick = () => {
                    if (!declAtt) return status(root, "Signed Declaration attachment is mandatory for Superadmin Override", "error");
                    submitVerifyAction(c.customer_id, {
                        action: "superadmin_override",
                        override_reason: reasonInp.value.trim(),
                        declaration_ref: refInp.value.trim(),
                        declaration_attachment: declAtt
                    }, "Superadmin Override completed & Customer Verified");
                };
                row.append(can, sub);
                dw.append(grid, row);
                detail.append(dw);
            }

            // Mirrored 5 Review Tabs (01–05)
            const rTabs = el("nav", "ef-tabs ef-branch-section-tabs");
            const reviewTabDefs = TABS.slice(0, 5);
            reviewTabDefs.forEach(t => {
                const ts = c.tab_verification_status?.[t.id] || {};
                const confirmed = Boolean(ts.makerChecked ?? c.tab_verifications?.[t.id]);
                const btn = el("button", verifyActiveTab === t.id ? "active" : "");
                btn.type = "button";
                btn.textContent = `${t.badge} · ${t.title.toUpperCase()} ` + (ts.checkerStatus === "Approved" ? "✓" : ts.checkerStatus === "Rejected" ? "✕" : confirmed ? "●" : "○");
                btn.onclick = () => { verifyActiveTab = t.id; renderReviewConsole(); };
                rTabs.append(btn);
            });
            detail.append(rTabs);

            const curTabDef = reviewTabDefs.find(t => t.id === verifyActiveTab) || reviewTabDefs[0];
            const tabState = c.tab_verification_status?.[curTabDef.id] || {};
            const isMakerConfirmed = Boolean(tabState.makerChecked ?? c.tab_verifications?.[curTabDef.id]);

            const card = el("div", "cst-matrix-section");
            const cHead = el("div", "cst-matrix-head");
            const chL = el("div");
            chL.append(
                el("strong", "", `MIRROR REVIEW — TAB ${curTabDef.badge}: ${curTabDef.title.toUpperCase()}`),
                el("small", "", isMakerConfirmed
                    ? `Maker Confirmed by ${tabState.makerBy || c.maker_checked_by || "Maker"} ${fmtShortStamp(tabState.makerAt)}`
                    : "Maker has NOT confirmed this tab yet — displaying only filled entries")
            );
            const chR = el("div", "cst-matrix-actions");
            chR.append(el("span", "ef-status-badge " + statusBadgeClass(tabState.checkerStatus || "Pending"), `Checker: ${tabState.checkerStatus || "Pending"}`));
            cHead.append(chL, chR);
            card.append(cHead);

            const cBody = el("div", "", "");
            cBody.style.padding = "12px 14px";
            if (!isMakerConfirmed) {
                cBody.append(el("div", "cst-alert-banner is-request", "Tab not yet Maker-Confirmed. Checker should confirm only verified Maker submissions."));
            }

            if (curTabDef.id !== "tab4") {
                const pairs = getMirroredTabFields(c, curTabDef.id).filter(([, v]) => String(v || "").trim() !== "");
                if (!pairs.length) {
                    cBody.append(el("p", "ef-hint", "No filled fields submitted on this tab."));
                } else {
                    const kvGrid = el("div", "cst-mirror-grid");
                    pairs.forEach(([k, v]) => {
                        const kv = el("div", "cst-mirror-kv");
                        kv.append(el("span", "", k), el("strong", "", String(v)));
                        kvGrid.append(kv);
                    });
                    cBody.append(kvGrid);
                }
            } else {
                // TAB 04 CHECKER DOCUMENT MATRIX
                const docs = Array.isArray(c.documents) ? c.documents : [];
                const docTable = el("table", "cst-kyc-matrix-table");
                docTable.innerHTML = `<thead><tr>
                    <th>CATEGORY</th>
                    <th>DOCUMENT NAME / TYPE</th>
                    <th>NUMBER / ACCOUNT</th>
                    <th>FILE</th>
                    <th>STATUS / REMARK</th>
                    <th>CHECKER ACTIONS</th>
                </tr></thead>`;
                const dBody = el("tbody");
                if (!docs.length) {
                    const tr = el("tr");
                    const td = el("td", "ef-empty-cell", "No applicable documents or attachments recorded for this customer.");
                    td.colSpan = 6;
                    tr.append(td);
                    dBody.append(tr);
                } else {
                    docs.forEach(doc => {
                        const tr = el("tr");
                        const catLbl = doc.doc_category === "standard" ? "Standard KYC"
                            : doc.doc_category === "bank_cheque" ? "Bank Cheque"
                                : doc.doc_category === "other" ? "Others Doc"
                                    : doc.doc_category === "override_declaration" ? "Override Decl."
                                        : "Additional Req.";
                        const nameTd = el("td");
                        nameTd.append(el("strong", "", doc.doc_name || doc.doc_key), doc.doc_type ? el("small", "ef-crm-sub", doc.doc_type) : "");

                        const fTd = el("td");
                        if (doc.has_file) {
                            const fRow = el("div", "cst-file-row");
                            const pBtn = el("button", "cst-mini-btn", "Preview");
                            pBtn.type = "button";
                            pBtn.onclick = () => openDocumentPreviewModal({ name: doc.file_name, type: doc.mime_type, document_id: doc.document_id, file_url: doc.file_url }, doc.doc_name);
                            const dlBtn = el("button", "cst-mini-btn", "Download");
                            dlBtn.type = "button";
                            dlBtn.onclick = () => triggerDownload({ name: doc.file_name, type: doc.mime_type, document_id: doc.document_id, file_url: doc.file_url });
                            fRow.append(el("span", "cst-file-chip", doc.file_name || "File"), pBtn, dlBtn);
                            fTd.append(fRow);
                        } else {
                            fTd.append(el("small", "ef-file-meta", "No file attached"));
                        }

                        const sTd = el("td");
                        sTd.append(el("span", "ef-status-badge " + statusBadgeClass(doc.verification_status), doc.verification_status || "Pending"));
                        if (doc.checker_remark) sTd.append(el("small", "ef-crm-sub", doc.checker_remark));

                        const aTd = el("td");
                        const actWrap = el("div", "cst-file-row");
                        if (doc.doc_category !== "override_declaration") {
                            const appBtn = el("button", "cst-mini-btn is-approve", "Approve");
                            appBtn.type = "button";
                            appBtn.onclick = () => submitVerifyAction(c.customer_id, {
                                action: "approve_doc",
                                document_id: doc.document_id,
                                doc_category: doc.doc_category,
                                doc_key: doc.doc_key
                            }, `Approved ${doc.doc_name}`);

                            const rejBtn = el("button", "cst-mini-btn is-reject", "Reject");
                            rejBtn.type = "button";
                            const rejInline = el("div", "cst-file-row");
                            rejInline.hidden = true;
                            rejInline.style.marginTop = "4px";
                            const rInp = el("input");
                            rInp.placeholder = "Rejection remark *";
                            rInp.style.maxWidth = "170px";
                            const rGo = el("button", "cst-mini-btn is-reject", "Send");
                            rGo.type = "button";
                            rGo.onclick = () => submitVerifyAction(c.customer_id, {
                                action: "reject_doc",
                                document_id: doc.document_id,
                                doc_category: doc.doc_category,
                                doc_key: doc.doc_key,
                                remark: rInp.value.trim()
                            }, `Rejected ${doc.doc_name}`);
                            rejInline.append(rInp, rGo);
                            rejBtn.onclick = () => { rejInline.hidden = !rejInline.hidden; if (!rejInline.hidden) rInp.focus(); };
                            actWrap.append(appBtn, rejBtn);
                            aTd.append(actWrap, rejInline);
                        } else {
                            aTd.append(el("small", "ef-file-meta", "Declaration Logged"));
                        }

                        tr.append(
                            el("td", "", catLbl),
                            nameTd,
                            el("td", "ef-mono", doc.doc_number || "—"),
                            fTd,
                            sTd,
                            aTd
                        );
                        dBody.append(tr);
                    });
                }
                docTable.append(dBody);
                cBody.append(docTable);
            }
            card.append(cBody);

            // Tab-level Checker Approval Bar
            const tBar = el("div", "cst-tab-checker-bar");
            const tabRejInp = el("input");
            tabRejInp.placeholder = `Tab ${curTabDef.badge} remark (required only on Reject Tab)...`;
            tabRejInp.style.cssText = "flex:1 1 240px;height:30px;padding:4px 9px;border:1px solid #bfd2e8;border-radius:5px;font-size:11.5px;";
            const tBtns = el("div", "erp-act-dock");
            const appTabBtn = el("button", "cst-mini-btn is-approve", `APPROVE TAB ${curTabDef.badge}`);
            appTabBtn.type = "button";
            appTabBtn.onclick = () => submitVerifyAction(c.customer_id, { action: "approve_tab", tab_id: curTabDef.id, remark: tabRejInp.value.trim() }, `Tab ${curTabDef.badge} Approved`);
            const rejTabBtn = el("button", "cst-mini-btn is-reject", `REJECT TAB ${curTabDef.badge}`);
            rejTabBtn.type = "button";
            rejTabBtn.onclick = () => submitVerifyAction(c.customer_id, { action: "reject_tab", tab_id: curTabDef.id, remark: tabRejInp.value.trim() }, `Tab ${curTabDef.badge} Rejected`);
            tBtns.append(appTabBtn, rejTabBtn);
            tBar.append(tabRejInp, tBtns);
            card.append(tBar);

            detail.append(card);
        }

        async function submitVerifyAction(customerId, payload, okMsg) {
            try {
                const res = await api(`/api/cst/customers/${customerId}/verify`, payload);
                reviewingCustomer = res.customer;
                verifyDrawer = null;
                renderReviewConsole();
                status(root, okMsg, "success");
                await Promise.all([loadCustomers(true), loadVerificationQueue()]);
                if (editingCustomerId && Number(editingCustomerId) === Number(customerId)) {
                    editingSnapshot = JSON.parse(JSON.stringify(res.customer));
                    applyCustomerData(res.customer);
                }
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
                    li.append(el("strong", "", head + " "), el("span", "", body));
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
        document.getElementById("cstOpenVerifyDeskFromForm").onclick = () => {
            if (!editingCustomerId) return;
            setViewMode("verify");
            loadVerificationQueue(editingCustomerId);
        };

        // Render Register Table
        function renderRegister() {
            const q = document.getElementById("cstSearchInput").value.trim().toLowerCase();
            const st = document.getElementById("cstStatusFilter").value.trim().toLowerCase();
            const filtered = customersList.filter(c => {
                if (st && String(c.customer_status || "").toLowerCase() !== st) return false;
                if (!q) return true;
                return [c.customer_code, c.customer_name, c.trade_name, c.branch_name, c.branch_code, c.branch_label, c.customer_type, c.primary_contact_person, c.mobile_number, c.city, c.state, c.pan_number, c.gstin_number]
                    .some(v => String(v || "").toLowerCase().includes(q));
            });

            document.getElementById("cstTotalCountPill").textContent = `${filtered.length} Customers`;
            const tbody = document.getElementById("cstRegisterRows");
            tbody.replaceChildren();
            if (!filtered.length) {
                const tr = el("tr");
                const td = el("td", "ef-empty-cell", "NO CUSTOMERS FOUND. CLICK '+ NEW CUSTOMER' TO REGISTER.");
                td.colSpan = 11;
                tr.append(td);
                tbody.append(tr);
                return;
            }

            filtered.forEach(c => {
                const tr = el("tr", "ef-branch-row");
                const stBadge = el("span", "ef-status-badge is-" + String(c.customer_status || "Active").toLowerCase(), c.customer_status || "Active");
                const vBadge = el("span", "ef-status-badge " + statusBadgeClass(c.overall_verification_status), c.overall_verification_status || "Pending");
                const brTd = el("td");
                const brLabel = c.branch_name ? (c.branch_code ? `${c.branch_code} · ${c.branch_name}` : c.branch_name) : (c.branch_label || "Head Office");
                const brPill = el("span", "ef-branch-pill", brLabel);
                if (c.branch_label) brPill.title = c.branch_label;
                brTd.append(brPill);
                const stTd = el("td"); stTd.append(stBadge);
                const vTd = el("td"); vTd.append(vBadge);

                const creditSummary = `${c.payment_terms || "Credit"} · ${c.credit_days ?? 0}d · ₹${Number(c.credit_limit || 0).toLocaleString("en-IN")}`;
                tr.append(
                    el("td", "ef-mono", c.customer_code || ""),
                    el("td", "ef-strong-cell", c.customer_name || ""),
                    brTd,
                    el("td", "", c.customer_type || "—"),
                    el("td", "", c.primary_contact_person || "—"),
                    el("td", "", c.mobile_number || "—"),
                    el("td", "", [c.city, c.state].filter(Boolean).join(", ") || "—"),
                    el("td", "", creditSummary),
                    stTd,
                    vTd
                );

                const actTd = el("td", "ef-branch-actions");
                const viewBtn = el("button", "erp-mini-icon-btn");
                viewBtn.type = "button";
                window.erpSetBtn?.(viewBtn, "eye", "", "View customer profile (Read-Only)");
                viewBtn.onclick = () => openCustomer(c.customer_id, "view");
                const editBtn = el("button", "erp-mini-icon-btn");
                editBtn.type = "button";
                window.erpSetBtn?.(editBtn, "edit", "", "Edit customer KYC, addresses & credit terms");
                editBtn.onclick = () => openCustomer(c.customer_id, "edit");
                const verBtn = el("button", "cst-mini-btn", "Verify");
                verBtn.type = "button";
                verBtn.dataset.tip = "Open in Verification Desk Checker review";
                verBtn.onclick = () => { setViewMode("verify"); loadVerificationQueue(c.customer_id); };
                const agrBtn = el("button", "erp-mini-icon-btn");
                agrBtn.type = "button";
                window.erpSetBtn?.(agrBtn, "doc", "", "Preview & print A4 Credit Facility Agreement");
                agrBtn.onclick = () => openCreditAgreementModal(c);
                actTd.append(viewBtn, editBtn, verBtn, agrBtn);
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

        // Save Customer (with Tab 04 PAN/GSTIN & YES/NO validation)
        document.getElementById("cstForm").onsubmit = async ev => {
            ev.preventDefault();
            if (formMode === "view") return;
            const payload = collectPayload();
            if (!payload.customer_name) { switchTab("tab1"); document.getElementById("cst_customer_name").focus(); status(root, "CUSTOMER NAME IS REQUIRED", "error"); return; }
            if (!payload.primary_contact_person) { switchTab("tab2"); document.getElementById("cst_primary_contact_person").focus(); status(root, "PRIMARY CONTACT PERSON IS REQUIRED", "error"); return; }
            if (!payload.mobile_number) { switchTab("tab2"); document.getElementById("cst_mobile_number").focus(); status(root, "MOBILE NUMBER IS REQUIRED", "error"); return; }
            if (!payload.email_address || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email_address)) { switchTab("tab2"); document.getElementById("cst_email_address").focus(); status(root, "VALID EMAIL ADDRESS IS REQUIRED", "error"); return; }
            if (payload.pin_code && !/^\d{6}$/.test(payload.pin_code)) { switchTab("tab3"); document.getElementById("cst_pin_code").focus(); status(root, "PIN CODE MUST BE 6 DIGITS", "error"); return; }

            if (kycState.pan?.applicable) {
                if (!kycState.pan.docNumber) { switchTab("tab4"); status(root, "PAN NUMBER IS REQUIRED WHEN PAN IS APPLICABLE", "error"); return; }
                if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(kycState.pan.docNumber)) { switchTab("tab4"); status(root, "INVALID PAN FORMAT (E.G. ABCDE1234F)", "error"); return; }
            }
            if (kycState.gstin?.applicable && kycState.gstin.docNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(kycState.gstin.docNumber)) {
                switchTab("tab4"); status(root, "INVALID GSTIN FORMAT", "error"); return;
            }
            for (let i = 0; i < otherDocs.length; i++) {
                const od = otherDocs[i];
                if (!od.docName || !od.docNumber) {
                    switchTab("tab4");
                    status(root, `OTHERS DOCUMENT ROW #${i + 1}: DOCUMENT NAME AND NUMBER ARE REQUIRED`, "error");
                    return;
                }
            }

            const saveBtn = document.getElementById("cstSaveBtn");
            saveBtn.disabled = true;
            try {
                const res = await api("/api/cst/customers/save", payload);
                companyContext = res.companyContext || companyContext;
                editingCustomerId = res.customer.customer_id;
                editingSnapshot = JSON.parse(JSON.stringify(res.customer));
                applyCustomerData(res.customer);
                setFormMode("edit");
                status(root, `CUSTOMER SAVED: ${res.customer.customer_code} · ${res.customer.customer_name}`, "success");
                await Promise.all([loadCustomers(true), loadVerificationQueue()]);
            } catch (err) {
                status(root, err.message, "error");
            } finally {
                saveBtn.disabled = false;
            }
        };

        document.getElementById("cstModeRegisterBtn").onclick = showRegisterView;
        document.getElementById("cstModeEntryBtn").onclick = () => {
            if (editingCustomerId) setViewMode("entry");
            else openNewCustomer();
        };
        document.getElementById("cstModeVerifyBtn").onclick = () => {
            setViewMode("verify");
            document.getElementById("cstVerifyDetailPanel").hidden = true;
            document.getElementById("cstVerifyQueuePanel").hidden = false;
            loadVerificationQueue();
        };

        document.getElementById("cstCreateBtn").onclick = openNewCustomer;
        document.getElementById("cstNewTopBtn").onclick = openNewCustomer;
        document.getElementById("cstCancelBtn").onclick = showRegisterView;
        document.getElementById("cstResetBtn").onclick = () => {
            if (editingSnapshot) applyCustomerData(editingSnapshot);
            else openNewCustomer();
            status(root, editingSnapshot ? "RESTORED SAVED CUSTOMER DATA" : "FORM RESET");
        };
        document.getElementById("cstRefreshBtn").onclick = () => loadCustomers();
        document.getElementById("cstVerifyRefreshBtn").onclick = () => loadVerificationQueue();
        document.getElementById("cstSearchInput").addEventListener("input", renderRegister);
        document.getElementById("cstStatusFilter").addEventListener("change", renderRegister);
        document.getElementById("cstVerifySearch").addEventListener("input", renderVerificationQueue);
        document.getElementById("cstVerifyStatusFilter").addEventListener("change", renderVerificationQueue);

        showRegisterView();
        Promise.all([loadCustomers(), loadVerificationQueue(), loadDocTypesCatalog()]);
    };
})();
