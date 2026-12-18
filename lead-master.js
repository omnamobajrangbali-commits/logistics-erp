"use strict";
(() => {
    const EXPECTED_HEADERS = [
        "Lead Source",
        "Company Name",
        "Contact Person Name",
        "Contact Person Contact Number",
        "Address",
        "Additional Information (Unverified)"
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

    function statusClass(st) {
        const s = String(st || "Unverified").toLowerCase();
        if (s === "verified") return "is-active";
        if (s === "duplicate hold") return "is-pending";
        if (s === "duplicate rejected" || s === "merged") return "is-blocked";
        return "is-open";
    }

    function normHdr(h) {
        return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    function parseDelimitedLine(line, sep) {
        const out = [];
        let cur = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQuotes) {
                if (ch === '"' && line[i + 1] === '"') {
                    cur += '"';
                    i++;
                } else if (ch === '"') {
                    inQuotes = false;
                } else {
                    cur += ch;
                }
            } else {
                if (ch === '"') inQuotes = true;
                else if (ch === sep) { out.push(cur); cur = ""; }
                else cur += ch;
            }
        }
        out.push(cur);
        return out;
    }

    function parseDelimitedTable(text, forcedSep) {
        const clean = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        const lines = clean.split("\n").filter(l => l.trim().length > 0);
        if (!lines.length) return { headers: [], rows: [] };
        const sep = forcedSep || (lines[0].includes("\t") ? "\t" : ",");
        const matrix = lines.map(l => parseDelimitedLine(l, sep));
        return { headers: matrix[0].map(c => c.trim()), rows: matrix.slice(1) };
    }

    function parseSpreadsheetXml(text) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(text, "application/xml");
        if (doc.querySelector("parsererror")) {
            throw new Error("Invalid XML spreadsheet file. Please use the downloaded template (.xls or .csv).");
        }
        const sheets = Array.from(doc.getElementsByTagName("Worksheet"));
        const targetSheet = sheets.find(s => (s.getAttribute("ss:Name") || s.getAttribute("Name") || "").toLowerCase().includes("lead")) || sheets[0];
        if (!targetSheet) throw new Error("No worksheet found inside uploaded Excel XML file.");
        const rowNodes = Array.from(targetSheet.getElementsByTagName("Row"));
        const matrix = rowNodes.map(rn => {
            const cells = Array.from(rn.getElementsByTagName("Cell"));
            const row = [];
            let colIdx = 0;
            for (const c of cells) {
                const explicit = c.getAttribute("ss:Index") || c.getAttribute("Index");
                if (explicit) colIdx = Math.max(0, Number(explicit) - 1);
                const dataNode = c.getElementsByTagName("Data")[0];
                row[colIdx] = dataNode ? String(dataNode.textContent || "").trim() : "";
                colIdx++;
            }
            return row;
        }).filter(r => r.some(v => String(v || "").trim() !== ""));
        if (!matrix.length) return { headers: [], rows: [] };
        return { headers: matrix[0].map(c => String(c || "").trim()), rows: matrix.slice(1) };
    }

    function mapRowsFromMatrix(headers, rawRows, allowHeaderlessPaste) {
        const normExp = EXPECTED_HEADERS.map(normHdr);
        const normGot = headers.map(normHdr);
        const hasHeaderMatch = normGot.length >= 5 && normExp.slice(0, 5).every((h, i) => normGot[i] === h);
        const rowsSource = hasHeaderMatch ? rawRows : (allowHeaderlessPaste ? [headers, ...rawRows] : null);
        if (!rowsSource) {
            throw new Error("Template headers do not match. Please paste data into the exact downloaded template without renaming or reordering the 6 columns.");
        }
        return rowsSource
            .filter(r => Array.isArray(r) && r.some(v => String(v || "").trim() !== ""))
            .map(r => ({
                lead_source: String(r[0] || "").trim(),
                company_name: String(r[1] || "").trim(),
                contact_person_name: String(r[2] || "").trim(),
                contact_number: String(r[3] || "").trim(),
                address: String(r[4] || "").trim(),
                additional_info: String(r[5] || "").trim()
            }));
    }

    window.erpLeadModule = function openLeadModule({ api, cid, home, status, onClose }) {
        const host = window.erpWinMount
            ? window.erpWinMount("LDM-01", { title: "LEAD MANAGEMENT", tcode: "LDM-01", module: "LDM", fresh: true, onClose })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        const ic = k => window.erpIcons?.[k] || "";
        host.innerHTML = `
        <section class="ef-window ef-saas-module" id="efLeadMaster" data-resource-code="LDM_LEAD" data-form-code="LDM-01" data-screen-code="LDM-01">
            <header class="ef-title">
                <span>LEAD MANAGEMENT</span>
                <span class="ef-branch-stamp" id="ldmBranchStamp">ACTIVE BRANCH</span>
                <div class="ef-header-actions">
                    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="ldmTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
                    <button type="button" id="ldmCloseModule" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Close Lead Management" data-tip="Back to Module Explorer">${ic("back")}</button>
                </div>
            </header>

            <div class="ef-company-context">
                <div>
                    <span>SELECTED COMPANY</span>
                    <strong id="ldmCompanyName"></strong>
                    <small id="ldmCompanyCode"></small>
                </div>
                <div class="cst-mode-switch" role="tablist" aria-label="Lead Management Views">
                    <button type="button" class="cst-mode-btn active" data-ldm-view="register">LEAD REGISTER</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="entry">MANUAL ENTRY</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="import">EXCEL IMPORT</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="duplicates">DUPLICATE REVIEW <span class="cst-count-badge" id="ldmDupBadge">0</span></button>
                </div>
                <div class="erp-act-dock">
                    <button type="button" id="ldmNewTopBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-tip="Add a new Lead manually">${ic("plus")}<span>NEW LEAD</span></button>
                </div>
            </div>

            <div id="ldmStatusBanner" class="ldm-status-wrap" aria-live="polite"></div>

            <!-- VIEW 1: LEAD REGISTER -->
            <div id="ldmRegisterView" class="ef-saas-register-view">
                <div class="ldm-kpi-strip">
                    <div class="ldm-kpi"><span>TOTAL LEADS</span><strong id="ldmKpiTotal">0</strong></div>
                    <div class="ldm-kpi is-open"><span>UNVERIFIED</span><strong id="ldmKpiUnverified">0</strong></div>
                    <div class="ldm-kpi is-ok"><span>VERIFIED BY FOLLOW-UP</span><strong id="ldmKpiVerified">0</strong></div>
                    <div class="ldm-kpi is-warn"><span>DUPLICATE HOLD</span><strong id="ldmKpiDupHold">0</strong></div>
                    <div class="ldm-kpi is-muted"><span>MERGED / REJECTED</span><strong id="ldmKpiClosedDup">0</strong></div>
                </div>
                <div class="ef-toolbar ef-saas-toolbar">
                    <div class="ef-search-row">
                        <input id="ldmSearchInput" type="search" placeholder="Search Lead ID, Source, Company, Contact Person, Number, Address or Remarks...">
                        <select id="ldmStatusFilter" aria-label="Filter by verification status">
                            <option value="">All Statuses</option>
                            <option value="Unverified">Unverified</option>
                            <option value="Verified">Verified (Followed up)</option>
                            <option value="Duplicate Hold">Duplicate Hold</option>
                            <option value="Merged">Merged</option>
                            <option value="Duplicate Rejected">Duplicate Rejected</option>
                        </select>
                        <select id="ldmPriorityFilter" aria-label="Filter by team-assigned priority">
                            <option value="">All Priorities</option>
                            <option value="__UNASSIGNED__">Not Assigned</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions erp-act-dock">
                        <button type="button" id="ldmRefreshBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Refresh Leads" data-tip="Reload Lead Register">${ic("refresh")}</button>
                        <button type="button" id="ldmGoImportBtn" class="erp-btn erp-btn-secondary">EXCEL IMPORT</button>
                    </div>
                </div>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>LEAD REGISTER</h3>
                            <p>Standalone Lead database. Submitted additional info is kept unverified until confirmed through follow-up.</p>
                        </div>
                        <span class="ef-section-pill" id="ldmTotalPill">0 Leads</span>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>LEAD ID</th>
                                    <th>LEAD SOURCE</th>
                                    <th>COMPANY NAME</th>
                                    <th>CONTACT PERSON</th>
                                    <th>CONTACT NUMBER</th>
                                    <th>ADDRESS</th>
                                    <th>STATUS</th>
                                    <th>PRIORITY</th>
                                    <th>LATEST FOLLOW-UP</th>
                                    <th>ACTIONS</th>
                                </tr>
                            </thead>
                            <tbody id="ldmRegisterRows"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- VIEW 2: DIRECT MANUAL ENTRY (STRICTLY 6 LEAD MASTER FIELDS) -->
            <div id="ldmEntryView" class="ef-saas-form-view" hidden>
                <div class="ef-branch-form-toolbar">
                    <div>
                        <span>LEAD MASTER</span>
                        <strong id="ldmEntryTitle">ADD NEW LEAD</strong>
                        <small class="ef-code">LEAD ID: <b id="ldmEntryCode">AUTO ON SAVE</b></small>
                    </div>
                    <div class="ef-form-toolbar-actions erp-act-dock">
                        <button type="button" id="ldmEntryBackBtn" class="erp-btn erp-btn-secondary erp-icon-btn is-dark" aria-label="Back to Register" data-tip="Return to Lead Register">${ic("cancel")}</button>
                        <button type="button" id="ldmEntryResetBtn" class="erp-btn erp-btn-ghost erp-icon-btn is-warn" aria-label="Clear Entry" data-tip="Clear all fields">${ic("reset")}</button>
                        <button type="submit" form="ldmEntryForm" id="ldmEntrySaveBtn" class="erp-btn erp-btn-primary erp-icon-btn is-pill is-save" data-tip="Save Lead to Lead Database">${ic("save")}<span>SAVE LEAD</span></button>
                    </div>
                </div>

                <form id="ldmEntryForm" class="ldm-card-body" novalidate>
                    <section class="ef-register-card ldm-section-card">
                        <div class="ef-register-card-head">
                            <div>
                                <h3>LEAD DETAILS (6 STANDARD FIELDS)</h3>
                                <p>No extra mandatory fields. Leave any unavailable information blank — never guess or enter dummy data.</p>
                            </div>
                        </div>
                        <div class="ldm-grid-3">
                            <label class="ef-field">
                                <span>1. LEAD ID (AUTO)</span>
                                <input id="ldm_lead_code" type="text" readonly value="AUTO ON SAVE">
                            </label>
                            <label class="ef-field">
                                <span>2. LEAD SOURCE</span>
                                <input id="ldm_lead_source" type="text" list="ldmSourceList" maxlength="120" placeholder="Facebook, Website, WhatsApp, Referral...">
                                <datalist id="ldmSourceList"></datalist>
                            </label>
                            <label class="ef-field">
                                <span>3. COMPANY NAME</span>
                                <input id="ldm_company_name" type="text" maxlength="240" placeholder="Enter company name">
                            </label>
                            <label class="ef-field">
                                <span>4. CONTACT PERSON NAME</span>
                                <input id="ldm_contact_person_name" type="text" maxlength="180" placeholder="Enter contact person name">
                            </label>
                            <label class="ef-field">
                                <span>5. CONTACT PERSON CONTACT NUMBER</span>
                                <input id="ldm_contact_number" type="tel" maxlength="60" placeholder="Enter contact number">
                            </label>
                            <label class="ef-field ldm-span-full">
                                <span>6. ADDRESS</span>
                                <textarea id="ldm_address" rows="2" maxlength="2000" placeholder="City, industrial area, or full address (optional)"></textarea>
                            </label>
                        </div>
                    </section>

                    <section class="ef-register-card ldm-section-card ldm-unverified-box">
                        <div class="ef-register-card-head">
                            <div>
                                <h3>ADDITIONAL INFORMATION (OPTIONAL · UNVERIFIED)</h3>
                                <p>Raw information received from Facebook, website, WhatsApp, Excel, etc. Preserved only — never affects priority or decisions until independently verified through follow-up.</p>
                            </div>
                            <span class="ef-section-pill ldm-pill-warn">UNVERIFIED</span>
                        </div>
                        <label class="ef-field">
                            <span>RAW SUBMITTED INFORMATION</span>
                            <textarea id="ldm_additional_info" rows="3" maxlength="4000" placeholder="Optional — paste any extra text supplied by the lead"></textarea>
                        </label>
                    </section>
                </form>
            </div>

            <!-- VIEW 3: EXCEL TEMPLATE & BULK UPLOAD -->
            <div id="ldmImportView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>STEP 1 · DOWNLOAD STANDARD EXCEL TEMPLATE</h3>
                            <p>Always paste external lead lists into our fixed 6-column format so the ERP database structure stays safe.</p>
                        </div>
                        <div class="erp-act-dock">
                            <button type="button" id="ldmDownloadXlsBtn" class="erp-btn erp-btn-primary">DOWNLOAD EXCEL (.XLS)</button>
                            <button type="button" id="ldmDownloadCsvBtn" class="erp-btn erp-btn-secondary">DOWNLOAD CSV (.CSV)</button>
                        </div>
                    </div>
                    <div class="ldm-hdr-preview">
                        <span>Fixed Columns:</span>
                        <code>Lead Source</code>
                        <code>Company Name</code>
                        <code>Contact Person Name</code>
                        <code>Contact Person Contact Number</code>
                        <code>Address</code>
                        <code>Additional Information (Unverified)</code>
                    </div>
                </div>

                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>STEP 2 · UPLOAD TEMPLATE FILE OR PASTE DIRECTLY FROM EXCEL</h3>
                            <p>Supports .csv, .tsv, .txt, and our .xls template. Suspected duplicates are never deleted — they go to Duplicate Review.</p>
                        </div>
                    </div>
                    <div class="ldm-import-grid">
                        <div class="ldm-upload-pane">
                            <label class="ef-field">
                                <span>OPTION A · UPLOAD FILLED TEMPLATE (.XLS / .CSV / .TSV)</span>
                                <input id="ldmImportFile" type="file" accept=".csv,.tsv,.txt,.xls,.xml">
                            </label>
                            <small id="ldmImportFileMeta" class="ef-hint">No file selected yet.</small>
                        </div>
                        <div class="ldm-paste-pane">
                            <label class="ef-field">
                                <span>OPTION B · COPY-PASTE ROWS DIRECTLY FROM EXCEL</span>
                                <textarea id="ldmPasteBox" rows="4" placeholder="Copy cells directly from Excel (with or without headers) and press Ctrl+V here..."></textarea>
                            </label>
                            <div class="ldm-inline-actions">
                                <button type="button" id="ldmParsePasteBtn" class="erp-btn erp-btn-secondary">PREVIEW PASTED ROWS</button>
                                <button type="button" id="ldmClearImportBtn" class="erp-btn erp-btn-ghost">CLEAR</button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="ef-register-card ldm-section-card" id="ldmPreviewCard" hidden>
                    <div class="ef-register-card-head">
                        <div>
                            <h3>STEP 3 · PRE-IMPORT VALIDATION &amp; DUPLICATE CHECK</h3>
                            <p id="ldmPreviewSummary">0 rows parsed</p>
                        </div>
                        <button type="button" id="ldmCommitImportBtn" class="erp-btn erp-btn-primary">SAVE ALL VALID &amp; HOLD DUPLICATES</button>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>ROW</th>
                                    <th>CHECK RESULT</th>
                                    <th>LEAD SOURCE</th>
                                    <th>COMPANY NAME</th>
                                    <th>CONTACT PERSON</th>
                                    <th>CONTACT NUMBER</th>
                                    <th>ADDRESS</th>
                                    <th>DETAILS / WARNING</th>
                                </tr>
                            </thead>
                            <tbody id="ldmPreviewRows"></tbody>
                        </table>
                    </div>
                </div>

                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>RECENT IMPORT BATCH HISTORY</h3>
                            <p>Audit trail of every bulk Excel upload into the Lead Database</p>
                        </div>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>BATCH ID</th>
                                    <th>FILE / METHOD</th>
                                    <th>TOTAL ROWS</th>
                                    <th>SAVED</th>
                                    <th>DUPLICATE HOLD</th>
                                    <th>SKIPPED EMPTY</th>
                                    <th>UPLOADED BY</th>
                                    <th>DATE &amp; TIME</th>
                                </tr>
                            </thead>
                            <tbody id="ldmBatchRows"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- VIEW 4: DUPLICATE REVIEW TAB -->
            <div id="ldmDuplicatesView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>DUPLICATE REVIEW &amp; VERIFICATION QUEUE</h3>
                            <p>Suspected matches (phone or company name word) are never auto-deleted. Confirm with the team whether each lead is genuinely separate, should be merged, or is a duplicate.</p>
                        </div>
                        <button type="button" id="ldmDupRefreshBtn" class="erp-btn erp-btn-secondary erp-icon-btn" aria-label="Refresh Duplicate Review" data-tip="Reload Duplicate Review queue">${ic("refresh")}</button>
                    </div>
                    <div id="ldmDupList" class="ldm-dup-list"></div>
                </div>
            </div>

            <!-- FOLLOW-UP & PRIORITY VERIFICATION MODAL -->
            <dialog id="ldmFollowupDialog" class="ldm-dialog">
                <div class="cst-doc-preview-head">
                    <div>
                        <strong id="ldmFuTitle">LEAD FOLLOW-UP &amp; VERIFICATION</strong>
                        <small id="ldmFuSubtitle">Record actual contact outcome, observations &amp; team-assigned priority</small>
                    </div>
                    <button type="button" id="ldmFuCloseBtn" class="erp-icon-btn is-dark" aria-label="Close Follow-up">✕</button>
                </div>
                <div class="ldm-dialog-body">
                    <div class="ldm-fu-summary" id="ldmFuLeadSummary"></div>
                    <div class="ldm-unverified-note" id="ldmFuAdditionalBox" hidden></div>

                    <form id="ldmFuForm" class="ldm-fu-form" novalidate>
                        <div class="ldm-grid-3">
                            <label class="ef-field">
                                <span>FOLLOW-UP DATE</span>
                                <input id="ldm_fu_date" type="date">
                            </label>
                            <label class="ef-field">
                                <span>OUTCOME (ACTUAL OBSERVATION)</span>
                                <select id="ldm_fu_outcome">
                                    <option value="">Select outcome (optional)</option>
                                </select>
                            </label>
                            <label class="ef-field">
                                <span>LEAD PRIORITY (TEAM-ASSIGNED)</span>
                                <select id="ldm_fu_priority">
                                    <option value="">Not Assigned</option>
                                </select>
                            </label>
                            <label class="ef-field ldm-span-full">
                                <span>REMARKS / ACTUAL OBSERVATIONS</span>
                                <textarea id="ldm_fu_remarks" rows="2" maxlength="4000" placeholder="Record what actually happened during the call/visit. Do not assume unverified info."></textarea>
                            </label>
                        </div>
                        <div class="ldm-fu-actions">
                            <label class="ldm-check-inline">
                                <input type="checkbox" id="ldm_fu_verify_info">
                                <span>Mark submitted Additional Information as independently verified</span>
                            </label>
                            <button type="submit" class="erp-btn erp-btn-primary">RECORD FOLLOW-UP</button>
                        </div>
                    </form>

                    <div class="ldm-fu-history">
                        <h4>FOLLOW-UP HISTORY (IMMUTABLE LOG)</h4>
                        <div class="ef-table-wrap">
                            <table class="ef-table ef-saas-table">
                                <thead>
                                    <tr>
                                        <th>DATE</th>
                                        <th>OUTCOME</th>
                                        <th>REMARKS</th>
                                        <th>PRIORITY ASSIGNED</th>
                                        <th>RECORDED BY</th>
                                        <th>TIMESTAMP</th>
                                    </tr>
                                </thead>
                                <tbody id="ldmFuHistoryRows"></tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </dialog>
        </section>`;

        const root = document.getElementById("efLeadMaster");
        const views = {
            register: document.getElementById("ldmRegisterView"),
            entry: document.getElementById("ldmEntryView"),
            import: document.getElementById("ldmImportView"),
            duplicates: document.getElementById("ldmDuplicatesView")
        };

        let meta = { sources: [], outcomes: [], priorities: [], templateHeaders: EXPECTED_HEADERS };
        let leadsCache = [];
        let editingLeadId = null;
        let activeFuLeadId = null;
        let parsedImportRows = [];
        let importSourceMeta = { file_name: "Excel Paste", entry_method: "excel_paste" };

        const setMsg = (msg, type = "info") => {
            const box = document.getElementById("ldmStatusBanner");
            if (!box) return;
            box.replaceChildren();
            if (!msg) return;
            const b = el("div", `cst-alert-banner ${type === "error" ? "" : (type === "warn" ? "is-request" : "is-override")}`, msg);
            box.append(b);
            if (typeof status === "function") status(msg, type === "error");
        };

        const syncContext = () => {
            if (!root?.isConnected) return;
            const cn = document.getElementById("ldmCompanyName");
            const cc = document.getElementById("ldmCompanyCode");
            const bs = document.getElementById("ldmBranchStamp");
            if (cn) cn.textContent = document.documentElement.dataset.activeCompanyName || "SELECTED COMPANY";
            if (cc) cc.textContent = document.documentElement.dataset.activeCompanyCode || "";
            const brName = window.erpBranch?.activeName?.() || "HEAD OFFICE";
            const brCode = document.documentElement.dataset.activeBranchCode || "";
            if (bs) bs.textContent = `ACTIVE BRANCH: ${brName}${brCode ? " - " + brCode : ""}`;
        };

        const switchView = (name) => {
            Object.entries(views).forEach(([k, v]) => { if (v) v.hidden = k !== name; });
            root.querySelectorAll("[data-ldm-view]").forEach(btn => {
                btn.classList.toggle("active", btn.dataset.ldmView === name);
            });
            setMsg("");
            if (name === "register") loadLeads();
            if (name === "import") loadBatches();
            if (name === "duplicates") loadDuplicates();
        };

        const populateMetaControls = () => {
            const srcList = document.getElementById("ldmSourceList");
            if (srcList) {
                srcList.replaceChildren();
                (meta.sources || []).forEach(s => {
                    const o = document.createElement("option");
                    o.value = s;
                    srcList.append(o);
                });
            }
            const priFilter = document.getElementById("ldmPriorityFilter");
            if (priFilter) {
                priFilter.replaceChildren();
                priFilter.append(new Option("All Priorities", ""));
                priFilter.append(new Option("Not Assigned", "__UNASSIGNED__"));
                (meta.priorities || []).forEach(p => {
                    priFilter.append(new Option(`${p.priority_code} · ${p.priority_label}`, p.priority_code));
                });
            }
            const fuOut = document.getElementById("ldm_fu_outcome");
            if (fuOut) {
                fuOut.replaceChildren();
                fuOut.append(new Option("Select outcome (optional)", ""));
                (meta.outcomes || []).forEach(o => fuOut.append(new Option(o, o)));
            }
            const fuPri = document.getElementById("ldm_fu_priority");
            if (fuPri) {
                fuPri.replaceChildren();
                fuPri.append(new Option("Not Assigned", ""));
                (meta.priorities || []).forEach(p => {
                    fuPri.append(new Option(`${p.priority_code} · ${p.priority_label}`, p.priority_code));
                });
            }
        };

        const clearEntryForm = () => {
            editingLeadId = null;
            document.getElementById("ldmEntryTitle").textContent = "ADD NEW LEAD";
            document.getElementById("ldmEntryCode").textContent = "AUTO ON SAVE";
            document.getElementById("ldm_lead_code").value = "AUTO ON SAVE";
            document.getElementById("ldm_lead_source").value = "";
            document.getElementById("ldm_company_name").value = "";
            document.getElementById("ldm_contact_person_name").value = "";
            document.getElementById("ldm_contact_number").value = "";
            document.getElementById("ldm_address").value = "";
            document.getElementById("ldm_additional_info").value = "";
        };

        const openEditLead = (lead) => {
            editingLeadId = lead.lead_id;
            document.getElementById("ldmEntryTitle").textContent = `EDIT LEAD`;
            document.getElementById("ldmEntryCode").textContent = lead.lead_code || "";
            document.getElementById("ldm_lead_code").value = lead.lead_code || "";
            document.getElementById("ldm_lead_source").value = lead.lead_source || "";
            document.getElementById("ldm_company_name").value = lead.company_name || "";
            document.getElementById("ldm_contact_person_name").value = lead.contact_person_name || "";
            document.getElementById("ldm_contact_number").value = lead.contact_number || "";
            document.getElementById("ldm_address").value = lead.address || "";
            document.getElementById("ldm_additional_info").value = lead.additional_info || "";
            switchView("entry");
        };

        const loadMeta = async () => {
            try {
                const res = await api("/api/leads/meta");
                if (res?.success) {
                    meta = res;
                    populateMetaControls();
                }
            } catch (err) {
                setMsg(err.message || "Unable to load lead metadata.", "error");
            }
        };

        const loadLeads = async () => {
            const q = document.getElementById("ldmSearchInput")?.value?.trim() || "";
            const st = document.getElementById("ldmStatusFilter")?.value || "";
            const pf = document.getElementById("ldmPriorityFilter")?.value || "";
            const params = new URLSearchParams();
            if (q) params.set("q", q);
            if (st) params.set("status", st);
            if (pf) params.set("priority", pf);
            try {
                const res = await api(`/api/leads${params.toString() ? "?" + params.toString() : ""}`);
                if (!res?.success) return;
                leadsCache = res.leads || [];
                const s = res.summary || {};
                document.getElementById("ldmKpiTotal").textContent = String(s.total_count ?? leadsCache.length);
                document.getElementById("ldmKpiUnverified").textContent = String(s.unverified_count ?? 0);
                document.getElementById("ldmKpiVerified").textContent = String(s.verified_count ?? 0);
                document.getElementById("ldmKpiDupHold").textContent = String(s.duplicate_hold_count ?? 0);
                document.getElementById("ldmKpiClosedDup").textContent = String(s.closed_duplicate_count ?? 0);
                document.getElementById("ldmDupBadge").textContent = String(s.duplicate_hold_count ?? 0);
                document.getElementById("ldmTotalPill").textContent = `${leadsCache.length} Lead${leadsCache.length === 1 ? "" : "s"}`;

                const tbody = document.getElementById("ldmRegisterRows");
                tbody.replaceChildren();
                if (!leadsCache.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No leads found. Use Manual Entry or Excel Import to add leads.");
                    td.colSpan = 10;
                    tr.append(td);
                    tbody.append(tr);
                    return;
                }
                for (const l of leadsCache) {
                    const tr = document.createElement("tr");
                    tr.append(el("td", "ldm-mono", l.lead_code));
                    tr.append(el("td", "", l.lead_source || "—"));
                    tr.append(el("td", "ldm-strong", l.company_name || "—"));
                    tr.append(el("td", "", l.contact_person_name || "—"));
                    tr.append(el("td", "ldm-mono", l.contact_number || "—"));
                    tr.append(el("td", "ldm-addr-cell", l.address || "—"));
                    const stTd = document.createElement("td");
                    stTd.append(el("span", `ef-status-badge ${statusClass(l.verification_status)}`, l.verification_status || "Unverified"));
                    tr.append(stTd);
                    tr.append(el("td", "ldm-mono", l.priority_code || "Not Assigned"));
                    const fuTd = document.createElement("td", "ldm-fu-cell");
                    fuTd.textContent = l.latest_outcome ? `${l.latest_outcome}${l.followup_count ? ` (${l.followup_count})` : ""}` : "No follow-up yet";
                    tr.append(fuTd);
                    const actTd = document.createElement("td", "ldm-act-cell");
                    const fuBtn = el("button", "cst-mini-btn", "Follow-up");
                    fuBtn.type = "button";
                    fuBtn.onclick = () => openFollowupModal(l.lead_id);
                    const edBtn = el("button", "cst-mini-btn", "Edit");
                    edBtn.type = "button";
                    edBtn.onclick = () => openEditLead(l);
                    actTd.append(fuBtn, edBtn);
                    tr.append(actTd);
                    tbody.append(tr);
                }
            } catch (err) {
                setMsg(err.message || "Failed to load leads.", "error");
            }
        };

        const openFollowupModal = async (leadId) => {
            try {
                const res = await api(`/api/leads/${leadId}`);
                if (!res?.success) return;
                const l = res.lead;
                activeFuLeadId = l.lead_id;
                document.getElementById("ldmFuTitle").textContent = `${l.lead_code} · ${l.company_name || l.contact_person_name || "LEAD"}`;
                document.getElementById("ldmFuSubtitle").textContent = `Status: ${l.verification_status} · Source: ${l.lead_source || "—"}`;
                const sum = document.getElementById("ldmFuLeadSummary");
                sum.replaceChildren(
                    el("div", "", `Company: ${l.company_name || "—"}`),
                    el("div", "", `Contact: ${l.contact_person_name || "—"}`),
                    el("div", "", `Phone: ${l.contact_number || "—"}`),
                    el("div", "", `Address: ${l.address || "—"}`),
                    el("div", "", `Assigned Priority: ${l.priority_code || "Not Assigned"}`)
                );
                const addBox = document.getElementById("ldmFuAdditionalBox");
                if (l.additional_info) {
                    addBox.hidden = false;
                    addBox.replaceChildren(
                        el("strong", "", l.additional_info_verified ? "ADDITIONAL INFO (VERIFIED DURING FOLLOW-UP)" : "ADDITIONAL INFO (UNVERIFIED — DO NOT ASSUME TRUE)"),
                        el("p", "", l.additional_info)
                    );
                } else {
                    addBox.hidden = true;
                }
                document.getElementById("ldm_fu_date").value = new Date().toISOString().slice(0, 10);
                document.getElementById("ldm_fu_outcome").value = "";
                document.getElementById("ldm_fu_remarks").value = "";
                document.getElementById("ldm_fu_priority").value = l.priority_code || "";
                document.getElementById("ldm_fu_verify_info").checked = Boolean(l.additional_info_verified);

                const histBody = document.getElementById("ldmFuHistoryRows");
                histBody.replaceChildren();
                const list = res.followups || [];
                if (!list.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No follow-up recorded yet.");
                    td.colSpan = 6;
                    tr.append(td);
                    histBody.append(tr);
                } else {
                    for (const f of list) {
                        const tr = document.createElement("tr");
                        tr.append(el("td", "ldm-mono", f.followup_date || "—"));
                        tr.append(el("td", "", f.outcome || "—"));
                        tr.append(el("td", "", f.remarks || "—"));
                        tr.append(el("td", "ldm-mono", f.assigned_priority || "—"));
                        tr.append(el("td", "", f.recorded_by || "—"));
                        tr.append(el("td", "ldm-mono", fmtDateTime(f.created_at)));
                        histBody.append(tr);
                    }
                }
                const dlg = document.getElementById("ldmFollowupDialog");
                if (dlg && typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
            } catch (err) {
                setMsg(err.message || "Unable to open lead follow-up.", "error");
            }
        };

        const downloadTemplate = async (ext) => {
            try {
                const res = await window.fetch(`/api/leads/template.${ext}`, { credentials: "same-origin" });
                if (!res.ok) throw new Error("Template download failed.");
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `RAJA_ERP_Lead_Import_Template.${ext}`;
                document.body.append(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1500);
                setMsg(`Downloaded standard template (.${ext}). Fill or paste your leads without renaming headers.`, "info");
            } catch (err) {
                setMsg(err.message || "Template download failed.", "error");
            }
        };

        const previewRowsForImport = async (rows, sourceMeta) => {
            if (!rows.length) {
                setMsg("No data rows found to preview.", "error");
                return;
            }
            try {
                const res = await api("/api/leads/import/check", { rows });
                if (!res?.success) return;
                const prev = res.preview || [];
                parsedImportRows = prev.filter(p => p.status !== "empty");
                importSourceMeta = sourceMeta;

                const readyCount = prev.filter(p => p.status === "ready").length;
                const dupCount = prev.filter(p => p.status === "duplicate_hold").length;
                const emptyCount = prev.filter(p => p.status === "empty").length;
                document.getElementById("ldmPreviewSummary").textContent =
                    `Total: ${prev.length} · Ready (Unique): ${readyCount} · Duplicate Hold (Sent to Review): ${dupCount} · Empty/Skipped: ${emptyCount}`;
                const tbody = document.getElementById("ldmPreviewRows");
                tbody.replaceChildren();
                for (const p of prev) {
                    const tr = document.createElement("tr");
                    tr.append(el("td", "ldm-mono", String(p.rowNo)));
                    const badgeTd = document.createElement("td");
                    const label = p.status === "ready" ? "READY" : (p.status === "duplicate_hold" ? "DUPLICATE HOLD" : "EMPTY");
                    const cls = p.status === "ready" ? "is-active" : (p.status === "duplicate_hold" ? "is-pending" : "is-blocked");
                    badgeTd.append(el("span", `ef-status-badge ${cls}`, label));
                    tr.append(badgeTd);
                    tr.append(el("td", "", p.lead_source || "—"));
                    tr.append(el("td", "ldm-strong", p.company_name || "—"));
                    tr.append(el("td", "", p.contact_person_name || "—"));
                    tr.append(el("td", "ldm-mono", p.contact_number || "—"));
                    tr.append(el("td", "ldm-addr-cell", p.address || "—"));
                    tr.append(el("td", "", p.duplicateReason || p.reason || "—"));
                    tbody.append(tr);
                }
                document.getElementById("ldmPreviewCard").hidden = false;
            } catch (err) {
                setMsg(err.message || "Preview validation failed.", "error");
            }
        };

        const loadBatches = async () => {
            try {
                const res = await api("/api/leads/import-batches");
                const tbody = document.getElementById("ldmBatchRows");
                tbody.replaceChildren();
                const list = res?.batches || [];
                if (!list.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No Excel imports recorded yet.");
                    td.colSpan = 8;
                    tr.append(td);
                    tbody.append(tr);
                    return;
                }
                for (const b of list) {
                    const tr = document.createElement("tr");
                    tr.append(el("td", "ldm-mono", `#${b.batch_id}`));
                    tr.append(el("td", "", `${b.file_name || "Upload"} (${b.entry_method === "excel_paste" ? "Paste" : "File"})`));
                    tr.append(el("td", "ldm-mono", String(b.total_rows ?? 0)));
                    tr.append(el("td", "ldm-mono", String(b.inserted_count ?? 0)));
                    tr.append(el("td", "ldm-mono", String(b.duplicate_hold_count ?? 0)));
                    tr.append(el("td", "ldm-mono", String(b.error_count ?? 0)));
                    tr.append(el("td", "", b.uploaded_by || "—"));
                    tr.append(el("td", "ldm-mono", fmtDateTime(b.uploaded_at)));
                    tbody.append(tr);
                }
            } catch (err) {
                setMsg(err.message || "Failed to load import history.", "error");
            }
        };

        const loadDuplicates = async () => {
            try {
                const res = await api("/api/leads/duplicates");
                const hostList = document.getElementById("ldmDupList");
                hostList.replaceChildren();
                const list = res?.reviews || [];
                const pendingCount = list.filter(x => x.review_status === "Pending").length;
                document.getElementById("ldmDupBadge").textContent = String(pendingCount);
                if (!list.length) {
                    hostList.append(el("div", "ldm-empty-cell", "No suspected duplicates in queue."));
                    return;
                }
                for (const r of list) {
                    const card = el("div", `ldm-dup-card ${r.review_status === "Pending" ? "is-pending" : "is-done"}`);
                    const head = el("div", "ldm-dup-head");
                    head.append(
                        el("strong", "", `${r.lead_code} · ${r.company_name || r.contact_person_name || "Incoming Lead"}`),
                        el("span", `ef-status-badge ${r.review_status === "Pending" ? "is-pending" : "is-active"}`, r.review_status)
                    );
                    const reason = el("div", "ldm-dup-reason", `Match Flag (${r.match_type}): ${r.match_reason}`);
                    const compare = el("div", "ldm-dup-compare");
                    const left = el("div", "ldm-dup-side");
                    left.append(
                        el("span", "ldm-side-lbl", "INCOMING LEAD"),
                        el("div", "", `Company: ${r.company_name || "—"}`),
                        el("div", "", `Contact: ${r.contact_person_name || "—"} · ${r.contact_number || "—"}`),
                        el("div", "", `Source: ${r.lead_source || "—"}`),
                        el("div", "", `Address: ${r.address || "—"}`)
                    );
                    const right = el("div", "ldm-dup-side");
                    right.append(
                        el("span", "ldm-side-lbl", `MATCHED EXISTING (${r.matched_lead_code || "—"})`),
                        el("div", "", `Company: ${r.matched_company_name || "—"}`),
                        el("div", "", `Contact: ${r.matched_contact_person_name || "—"} · ${r.matched_contact_number || "—"}`),
                        el("div", "", `Address: ${r.matched_address || "—"}`)
                    );
                    compare.append(left, right);
                    card.append(head, reason, compare);

                    if (r.review_status === "Pending") {
                        const actions = el("div", "ldm-dup-actions");
                        const remInp = document.createElement("input");
                        remInp.type = "text";
                        remInp.placeholder = "Checker remark (required for Approve Unique / Reject Duplicate)";
                        const resolve = async (action) => {
                            try {
                                const out = await api(`/api/leads/duplicates/${r.review_id}/resolve`, { action, remark: remInp.value.trim() });
                                if (out?.success) {
                                    setMsg(`Review #${r.review_id} resolved as ${out.review.review_status}.`, "info");
                                    loadDuplicates();
                                }
                            } catch (err) {
                                setMsg(err.message || "Unable to resolve duplicate review.", "error");
                            }
                        };
                        const bUnique = el("button", "erp-btn erp-btn-primary", "Approve as Unique");
                        bUnique.type = "button";
                        bUnique.onclick = () => resolve("approve_unique");
                        const bMerge = el("button", "erp-btn erp-btn-secondary", "Merge into Existing");
                        bMerge.type = "button";
                        bMerge.onclick = () => resolve("merge");
                        const bRej = el("button", "erp-btn erp-btn-ghost", "Reject Duplicate");
                        bRej.type = "button";
                        bRej.onclick = () => resolve("reject_duplicate");
                        actions.append(remInp, bUnique, bMerge, bRej);
                        card.append(actions);
                    } else if (r.checker_remark || r.reviewed_by) {
                        card.append(el("div", "ldm-dup-audit", `Resolved by ${r.reviewed_by || "—"} on ${fmtDateTime(r.reviewed_at)} · Remark: ${r.checker_remark || "—"}`));
                    }
                    hostList.append(card);
                }
            } catch (err) {
                setMsg(err.message || "Failed to load duplicate review queue.", "error");
            }
        };

        // Bindings
        document.getElementById("ldmTcodeJump").onclick = () => window.erpTcodeRouter?.openPalette();
        document.getElementById("ldmCloseModule").onclick = () => {
            if (typeof onClose === "function") onClose();
            else window.erpWinClose?.("LDM-01");
        };
        document.getElementById("ldmNewTopBtn").onclick = () => { clearEntryForm(); switchView("entry"); };
        document.getElementById("ldmEntryBackBtn").onclick = () => switchView("register");
        document.getElementById("ldmEntryResetBtn").onclick = clearEntryForm;
        document.getElementById("ldmRefreshBtn").onclick = loadLeads;
        document.getElementById("ldmDupRefreshBtn").onclick = loadDuplicates;
        document.getElementById("ldmGoImportBtn").onclick = () => switchView("import");
        document.getElementById("ldmDownloadXlsBtn").onclick = () => downloadTemplate("xls");
        document.getElementById("ldmDownloadCsvBtn").onclick = () => downloadTemplate("csv");
        document.getElementById("ldmFuCloseBtn").onclick = () => document.getElementById("ldmFollowupDialog")?.close();

        root.querySelectorAll("[data-ldm-view]").forEach(btn => {
            btn.onclick = () => switchView(btn.dataset.ldmView);
        });

        let searchTimer = null;
        document.getElementById("ldmSearchInput").addEventListener("input", () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(loadLeads, 220);
        });
        document.getElementById("ldmStatusFilter").addEventListener("change", loadLeads);
        document.getElementById("ldmPriorityFilter").addEventListener("change", loadLeads);

        document.getElementById("ldmEntryForm").addEventListener("submit", async (e) => {
            e.preventDefault();
            const payload = {
                lead_id: editingLeadId || undefined,
                lead_source: document.getElementById("ldm_lead_source").value.trim(),
                company_name: document.getElementById("ldm_company_name").value.trim(),
                contact_person_name: document.getElementById("ldm_contact_person_name").value.trim(),
                contact_number: document.getElementById("ldm_contact_number").value.trim(),
                address: document.getElementById("ldm_address").value.trim(),
                additional_info: document.getElementById("ldm_additional_info").value.trim()
            };
            try {
                const res = await api("/api/leads/save", payload);
                if (!res?.success) return;
                clearEntryForm();
                switchView("register");
                if (res.duplicateMatch) {
                    setMsg(`Saved as ${res.lead.lead_code} and placed in Duplicate Review (${res.duplicateMatch.match_reason}).`, "warn");
                } else {
                    setMsg(`Saved Lead ${res.lead.lead_code} (${res.lead.verification_status}).`, "info");
                }
            } catch (err) {
                setMsg(err.message || "Unable to save lead.", "error");
            }
        });

        document.getElementById("ldmImportFile").addEventListener("change", async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            document.getElementById("ldmImportFileMeta").textContent = `${file.name} (${Math.ceil(file.size / 1024)} KB)`;
            try {
                const text = await file.text();
                const ext = file.name.toLowerCase();
                let parsed;
                if (ext.endsWith(".xls") || ext.endsWith(".xml") || text.trim().startsWith("<?xml")) {
                    parsed = parseSpreadsheetXml(text);
                } else {
                    parsed = parseDelimitedTable(text, ext.endsWith(".tsv") ? "\t" : undefined);
                }
                const mapped = mapRowsFromMatrix(parsed.headers, parsed.rows, false);
                await previewRowsForImport(mapped, { file_name: file.name, entry_method: "excel_upload" });
            } catch (err) {
                setMsg(err.message || "Could not read uploaded template file.", "error");
            }
        });

        document.getElementById("ldmParsePasteBtn").onclick = async () => {
            const raw = document.getElementById("ldmPasteBox").value || "";
            if (!raw.trim()) {
                setMsg("Paste rows copied from Excel before previewing.", "error");
                return;
            }
            try {
                const parsed = parseDelimitedTable(raw);
                const mapped = mapRowsFromMatrix(parsed.headers, parsed.rows, true);
                await previewRowsForImport(mapped, { file_name: "Direct Excel Paste", entry_method: "excel_paste" });
            } catch (err) {
                setMsg(err.message || "Could not parse pasted rows.", "error");
            }
        };

        document.getElementById("ldmClearImportBtn").onclick = () => {
            document.getElementById("ldmPasteBox").value = "";
            document.getElementById("ldmImportFile").value = "";
            document.getElementById("ldmImportFileMeta").textContent = "No file selected yet.";
            document.getElementById("ldmPreviewCard").hidden = true;
            parsedImportRows = [];
        };

        document.getElementById("ldmCommitImportBtn").onclick = async () => {
            if (!parsedImportRows.length) {
                setMsg("Preview valid rows before saving.", "error");
                return;
            }
            try {
                const res = await api("/api/leads/import", {
                    rows: parsedImportRows,
                    file_name: importSourceMeta.file_name,
                    entry_method: importSourceMeta.entry_method
                });
                if (!res?.success) return;
                const b = res.batch;
                document.getElementById("ldmPreviewCard").hidden = true;
                document.getElementById("ldmPasteBox").value = "";
                document.getElementById("ldmImportFile").value = "";
                document.getElementById("ldmImportFileMeta").textContent = "No file selected yet.";
                parsedImportRows = [];
                setMsg(`Import Batch #${b.batch_id} saved: ${b.inserted_count} leads added (${b.duplicate_hold_count} flagged to Duplicate Review).`, "info");
                loadBatches();
                loadLeads();
            } catch (err) {
                setMsg(err.message || "Bulk import failed.", "error");
            }
        };

        document.getElementById("ldmFuForm").addEventListener("submit", async (e) => {
            e.preventDefault();
            if (!activeFuLeadId) return;
            try {
                const res = await api(`/api/leads/${activeFuLeadId}/followups`, {
                    followup_date: document.getElementById("ldm_fu_date").value,
                    outcome: document.getElementById("ldm_fu_outcome").value,
                    remarks: document.getElementById("ldm_fu_remarks").value.trim(),
                    priority_code: document.getElementById("ldm_fu_priority").value || null,
                    mark_additional_verified: document.getElementById("ldm_fu_verify_info").checked
                });
                if (!res?.success) return;
                setMsg(`Follow-up recorded for ${res.lead.lead_code}.`, "info");
                await openFollowupModal(activeFuLeadId);
                loadLeads();
            } catch (err) {
                setMsg(err.message || "Unable to save follow-up.", "error");
            }
        });

        syncContext();
        loadMeta().then(loadLeads);
    };
})();
