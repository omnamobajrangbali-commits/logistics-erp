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
        if (s === "verified" || s === "active") return "is-active";
        if (s === "duplicate hold") return "is-pending";
        if (s === "duplicate rejected" || s === "merged" || s === "inactive") return "is-blocked";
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

    window.erpLeadModule = function openLeadModule({ api, cid, status, onClose }) {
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

            <div class="ef-company-context ldm-context-bar">
                <div class="ldm-company-meta">
                    <span>SELECTED COMPANY</span>
                    <strong id="ldmCompanyName"></strong>
                    <small id="ldmCompanyCode"></small>
                </div>
                <div class="cst-mode-switch" role="tablist" aria-label="Lead Management Views">
                    <button type="button" class="cst-mode-btn active" data-ldm-view="register">LEAD REGISTER</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="entry">MANUAL ENTRY</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="sources">LEAD SOURCES</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="import">EXCEL IMPORT</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="duplicates">DUPLICATE REVIEW <span class="cst-count-badge" id="ldmDupBadge">0</span></button>
                </div>
                <div class="ldm-top-cta-wrap">
                    <button type="button" id="ldmNewTopBtn" class="ldm-new-lead-btn">+ NEW LEAD</button>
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
                        <select id="ldmPriorityFilter" aria-label="Filter by priority">
                            <option value="">All Priorities</option>
                            <option value="__UNASSIGNED__">Unassigned</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions erp-act-dock">
                        <button type="button" id="ldmRefreshBtn" class="ldm-btn-secondary">Refresh</button>
                        <button type="button" id="ldmGoSourcesBtn" class="ldm-btn-secondary">Manage Sources</button>
                        <button type="button" id="ldmGoImportBtn" class="ldm-btn-secondary">Excel Import</button>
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
                        <table class="ef-table ef-saas-table ldm-register-table">
                            <thead>
                                <tr>
                                    <th>Lead ID</th>
                                    <th>Lead Source</th>
                                    <th>Company Name</th>
                                    <th>Contact Person</th>
                                    <th>Contact Number</th>
                                    <th>Address</th>
                                    <th>Status</th>
                                    <th>Priority</th>
                                    <th>Latest Follow-up</th>
                                    <th>Actions</th>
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
                        <button type="button" id="ldmEntryBackBtn" class="ldm-btn-toolbar-back">Back to Register</button>
                        <button type="button" id="ldmEntryResetBtn" class="ldm-btn-toolbar-clear">Clear Form</button>
                        <button type="submit" form="ldmEntryForm" id="ldmEntrySaveBtn" class="ldm-btn-toolbar-save">Save Lead</button>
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
                            <div class="ef-field">
                                <div class="ldm-field-label-row">
                                    <span>2. LEAD SOURCE</span>
                                    <button type="button" id="ldmQuickAddSourceBtn" class="ldm-link-btn">+ New Source</button>
                                </div>
                                <select id="ldm_source_id" aria-label="Lead Source">
                                    <option value="">Select Lead Source</option>
                                </select>
                                <small id="ldmSourceHint" class="ldm-field-hint"></small>
                            </div>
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
                                <p>Raw information supplied with the lead. Preserved separately — never affects priority or decisions until independently verified through follow-up.</p>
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

            <!-- VIEW 3: LEAD SOURCE MASTER -->
            <div id="ldmSourcesView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3 id="ldmSourceFormTitle">CREATE LEAD SOURCE</h3>
                            <p>Define reusable lead sources dynamically. Only Active sources appear in the Lead Master dropdown.</p>
                        </div>
                        <span class="ef-section-pill" id="ldmSourceCodeBadge">SOURCE ID: AUTO</span>
                    </div>
                    <form id="ldmSourceForm" class="ldm-source-form" novalidate>
                        <div class="ldm-grid-3">
                            <label class="ef-field">
                                <span>SOURCE ID (AUTO)</span>
                                <input id="ldm_src_code" type="text" readonly value="AUTO ON SAVE">
                            </label>
                            <label class="ef-field">
                                <span>SOURCE NAME *</span>
                                <input id="ldm_src_name" type="text" maxlength="120" placeholder="Enter source name">
                            </label>
                            <label class="ef-field">
                                <span>SOURCE STATUS</span>
                                <select id="ldm_src_status">
                                    <option value="Active">Active</option>
                                    <option value="Inactive">Inactive</option>
                                </select>
                            </label>
                            <label class="ef-field ldm-span-full">
                                <span>SOURCE DESCRIPTION</span>
                                <textarea id="ldm_src_description" rows="2" maxlength="1000" placeholder="Optional description of how leads arrive from this source"></textarea>
                            </label>
                        </div>
                        <div class="ldm-inline-actions ldm-source-actions">
                            <button type="submit" id="ldmSaveSourceBtn" class="ldm-btn-primary">Save Source</button>
                            <button type="button" id="ldmResetSourceBtn" class="ldm-btn-secondary">Cancel / Clear</button>
                        </div>
                    </form>
                </div>

                <div class="ef-toolbar ef-saas-toolbar">
                    <div class="ef-search-row">
                        <input id="ldmSourceSearchInput" type="search" placeholder="Search Source ID, Source Name or Description...">
                        <select id="ldmSourceStatusFilter" aria-label="Filter sources by status">
                            <option value="">All Statuses</option>
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions">
                        <button type="button" id="ldmSourceRefreshBtn" class="ldm-btn-secondary">Refresh</button>
                    </div>
                </div>

                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>LEAD SOURCE REGISTER</h3>
                            <p>Audit-tracked master of all lead sources for this company.</p>
                        </div>
                        <span class="ef-section-pill" id="ldmSourceTotalPill">0 Sources</span>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table ldm-source-table">
                            <thead>
                                <tr>
                                    <th>Source ID</th>
                                    <th>Source Name</th>
                                    <th>Source Description</th>
                                    <th>Status</th>
                                    <th>Leads</th>
                                    <th>Created By / Date</th>
                                    <th>Modified By / Date</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody id="ldmSourceRows"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- VIEW 4: EXCEL TEMPLATE & BULK UPLOAD -->
            <div id="ldmImportView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>STEP 1 · DOWNLOAD STANDARD EXCEL TEMPLATE</h3>
                            <p>Always paste external lead lists into our fixed 6-column format so the ERP database structure stays safe.</p>
                        </div>
                        <div class="ldm-inline-actions">
                            <button type="button" id="ldmDownloadXlsBtn" class="ldm-btn-primary">Download Excel (.xls)</button>
                            <button type="button" id="ldmDownloadCsvBtn" class="ldm-btn-secondary">Download CSV (.csv)</button>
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
                            <p>Supports .csv, .tsv, .txt, and our .xls template. Matching active Source Names link automatically to Lead Source Master. Suspected duplicates go to Duplicate Review.</p>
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
                                <button type="button" id="ldmParsePasteBtn" class="ldm-btn-secondary">Preview Pasted Rows</button>
                                <button type="button" id="ldmClearImportBtn" class="ldm-btn-ghost">Clear</button>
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
                        <button type="button" id="ldmCommitImportBtn" class="ldm-btn-primary">Save All Valid &amp; Hold Duplicates</button>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>Row</th>
                                    <th>Check Result</th>
                                    <th>Lead Source</th>
                                    <th>Company Name</th>
                                    <th>Contact Person</th>
                                    <th>Contact Number</th>
                                    <th>Address</th>
                                    <th>Details / Warning</th>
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
                                    <th>Batch ID</th>
                                    <th>File / Method</th>
                                    <th>Total Rows</th>
                                    <th>Saved</th>
                                    <th>Duplicate Hold</th>
                                    <th>Skipped Empty</th>
                                    <th>Uploaded By</th>
                                    <th>Date &amp; Time</th>
                                </tr>
                            </thead>
                            <tbody id="ldmBatchRows"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- VIEW 5: DUPLICATE REVIEW TAB -->
            <div id="ldmDuplicatesView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>DUPLICATE REVIEW &amp; VERIFICATION QUEUE</h3>
                            <p>Suspected matches (phone or company name word) are never auto-deleted. Confirm whether each lead is genuinely separate, should be merged, or is a duplicate.</p>
                        </div>
                        <button type="button" id="ldmDupRefreshBtn" class="ldm-btn-secondary">Refresh</button>
                    </div>
                    <div id="ldmDupList" class="ldm-dup-list"></div>
                </div>
            </div>

            <!-- QUICK CREATE LEAD SOURCE DIALOG (FROM MANUAL ENTRY) -->
            <dialog id="ldmQuickSourceDialog" class="ldm-dialog ldm-dialog-sm">
                <div class="cst-doc-preview-head">
                    <div>
                        <strong>CREATE NEW LEAD SOURCE</strong>
                        <small>Adds a new Active source to Lead Source Master and selects it automatically.</small>
                    </div>
                    <button type="button" id="ldmQuickSrcCloseBtn" class="ldm-btn-dialog-close" aria-label="Close">Close</button>
                </div>
                <form id="ldmQuickSourceForm" class="ldm-dialog-body" novalidate>
                    <label class="ef-field">
                        <span>SOURCE NAME *</span>
                        <input id="ldm_qsrc_name" type="text" maxlength="120" placeholder="Enter new source name">
                    </label>
                    <label class="ef-field">
                        <span>SOURCE DESCRIPTION</span>
                        <textarea id="ldm_qsrc_desc" rows="2" maxlength="1000" placeholder="Optional description"></textarea>
                    </label>
                    <div class="ldm-dialog-actions">
                        <button type="button" id="ldmQuickSrcCancelBtn" class="ldm-btn-secondary">Cancel</button>
                        <button type="submit" class="ldm-btn-primary">Create &amp; Select Source</button>
                    </div>
                </form>
            </dialog>

            <!-- DELETE LEAD CONFIRMATION DIALOG -->
            <dialog id="ldmDeleteDialog" class="ldm-dialog ldm-dialog-sm">
                <div class="cst-doc-preview-head ldm-dialog-head-danger">
                    <div>
                        <strong>CONFIRM LEAD DELETION</strong>
                        <small>This will permanently delete the lead and its follow-up / duplicate review records.</small>
                    </div>
                    <button type="button" id="ldmDelCloseBtn" class="ldm-btn-dialog-close" aria-label="Close">Close</button>
                </div>
                <div class="ldm-dialog-body">
                    <div class="ldm-del-summary" id="ldmDelSummary"></div>
                    <div class="ldm-dialog-actions">
                        <button type="button" id="ldmDelCancelBtn" class="ldm-btn-secondary">Cancel</button>
                        <button type="button" id="ldmDelConfirmBtn" class="ldm-btn-danger">Delete Lead</button>
                    </div>
                </div>
            </dialog>

            <!-- FOLLOW-UP & VERIFICATION MODAL -->
            <dialog id="ldmFollowupDialog" class="ldm-dialog">
                <div class="cst-doc-preview-head">
                    <div>
                        <strong id="ldmFuTitle">LEAD FOLLOW-UP &amp; VERIFICATION</strong>
                        <small id="ldmFuSubtitle">Record actual contact outcome and observations</small>
                    </div>
                    <button type="button" id="ldmFuCloseBtn" class="ldm-btn-dialog-close" aria-label="Close Follow-up">Close</button>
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
                                <span>LEAD PRIORITY</span>
                                <select id="ldm_fu_priority">
                                    <option value="">Unassigned (pending classification)</option>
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
                            <button type="submit" class="ldm-btn-primary">Record Follow-up</button>
                        </div>
                    </form>

                    <div class="ldm-fu-history">
                        <h4>FOLLOW-UP HISTORY (IMMUTABLE LOG)</h4>
                        <div class="ef-table-wrap">
                            <table class="ef-table ef-saas-table">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Outcome</th>
                                        <th>Remarks</th>
                                        <th>Priority</th>
                                        <th>Recorded By</th>
                                        <th>Timestamp</th>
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
            sources: document.getElementById("ldmSourcesView"),
            import: document.getElementById("ldmImportView"),
            duplicates: document.getElementById("ldmDuplicatesView")
        };

        let meta = { sources: [], outcomes: [], priorities: [], templateHeaders: EXPECTED_HEADERS };
        let leadsCache = [];
        let sourcesCache = [];
        let editingLeadId = null;
        let editingLeadInactiveSource = null;
        let editingSourceId = null;
        let pendingDeleteLead = null;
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
            if (name === "entry") loadMeta();
            if (name === "sources") loadSources();
            if (name === "import") loadBatches();
            if (name === "duplicates") loadDuplicates();
        };

        const populateSourceDropdown = (selectedSourceId) => {
            const sel = document.getElementById("ldm_source_id");
            const hint = document.getElementById("ldmSourceHint");
            if (!sel) return;
            const prev = selectedSourceId !== undefined ? String(selectedSourceId || "") : sel.value;
            const activeSources = Array.isArray(meta.sources) ? meta.sources : [];
            sel.replaceChildren();
            sel.append(new Option(activeSources.length ? "Select Lead Source" : "No active sources — click + New Source", ""));
            activeSources.forEach(s => {
                sel.append(new Option(`${s.source_name} (${s.source_code})`, String(s.source_id)));
            });
            // If editing an existing lead whose previously linked source was later deactivated, preserve it visibly
            if (editingLeadInactiveSource && !activeSources.some(s => String(s.source_id) === String(editingLeadInactiveSource.source_id))) {
                sel.append(new Option(`${editingLeadInactiveSource.source_name} (${editingLeadInactiveSource.source_code} · Inactive)`, String(editingLeadInactiveSource.source_id)));
            }
            sel.value = prev;
            if (hint) {
                hint.textContent = activeSources.length
                    ? `${activeSources.length} active source${activeSources.length === 1 ? "" : "s"} loaded from Lead Source Master.`
                    : "Create your first lead source using \"+ New Source\" or the LEAD SOURCES tab.";
            }
        };

        const populateMetaControls = (selectedSourceId) => {
            populateSourceDropdown(selectedSourceId);

            const hasFinalizedPriorities = Array.isArray(meta.priorities) && meta.priorities.length > 0;
            const priFilter = document.getElementById("ldmPriorityFilter");
            if (priFilter) {
                priFilter.replaceChildren();
                priFilter.append(new Option("All Priorities", ""));
                priFilter.append(new Option("Unassigned", "__UNASSIGNED__"));
                if (hasFinalizedPriorities) {
                    meta.priorities.forEach(p => {
                        priFilter.append(new Option(p.priority_label, p.priority_code));
                    });
                }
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
                fuPri.append(new Option("Unassigned (pending classification)", ""));
                if (hasFinalizedPriorities) {
                    meta.priorities.forEach(p => {
                        fuPri.append(new Option(p.priority_label, p.priority_code));
                    });
                }
                fuPri.disabled = !hasFinalizedPriorities;
            }
        };

        const clearEntryForm = () => {
            editingLeadId = null;
            editingLeadInactiveSource = null;
            document.getElementById("ldmEntryTitle").textContent = "ADD NEW LEAD";
            document.getElementById("ldmEntryCode").textContent = "AUTO ON SAVE";
            document.getElementById("ldm_lead_code").value = "AUTO ON SAVE";
            document.getElementById("ldm_company_name").value = "";
            document.getElementById("ldm_contact_person_name").value = "";
            document.getElementById("ldm_contact_number").value = "";
            document.getElementById("ldm_address").value = "";
            document.getElementById("ldm_additional_info").value = "";
            populateSourceDropdown("");
        };

        const openEditLead = async (lead) => {
            editingLeadId = lead.lead_id;
            editingLeadInactiveSource = (lead.source_id && lead.source_status === "Inactive")
                ? { source_id: lead.source_id, source_code: lead.source_code || "", source_name: lead.source_name || lead.lead_source || "" }
                : null;
            document.getElementById("ldmEntryTitle").textContent = "EDIT LEAD";
            document.getElementById("ldmEntryCode").textContent = lead.lead_code || "";
            document.getElementById("ldm_lead_code").value = lead.lead_code || "";
            document.getElementById("ldm_company_name").value = lead.company_name || "";
            document.getElementById("ldm_contact_person_name").value = lead.contact_person_name || "";
            document.getElementById("ldm_contact_number").value = lead.contact_number || "";
            document.getElementById("ldm_address").value = lead.address || "";
            document.getElementById("ldm_additional_info").value = lead.additional_info || "";
            switchView("entry");
            await loadMeta(lead.source_id || "");
        };

        const clearSourceForm = () => {
            editingSourceId = null;
            document.getElementById("ldmSourceFormTitle").textContent = "CREATE LEAD SOURCE";
            document.getElementById("ldmSourceCodeBadge").textContent = "SOURCE ID: AUTO";
            document.getElementById("ldm_src_code").value = "AUTO ON SAVE";
            document.getElementById("ldm_src_name").value = "";
            document.getElementById("ldm_src_description").value = "";
            document.getElementById("ldm_src_status").value = "Active";
            document.getElementById("ldmSaveSourceBtn").textContent = "Save Source";
        };

        const openEditSource = (src) => {
            editingSourceId = src.source_id;
            document.getElementById("ldmSourceFormTitle").textContent = "EDIT LEAD SOURCE";
            document.getElementById("ldmSourceCodeBadge").textContent = `SOURCE ID: ${src.source_code}`;
            document.getElementById("ldm_src_code").value = src.source_code || "";
            document.getElementById("ldm_src_name").value = src.source_name || "";
            document.getElementById("ldm_src_description").value = src.source_description || "";
            document.getElementById("ldm_src_status").value = src.status === "Inactive" ? "Inactive" : "Active";
            document.getElementById("ldmSaveSourceBtn").textContent = "Update Source";
            document.getElementById("ldm_src_name").focus();
        };

        const loadMeta = async (selectedSourceId) => {
            try {
                const res = await api("/api/leads/meta");
                if (res?.success) {
                    meta = res;
                    populateMetaControls(selectedSourceId);
                }
            } catch (err) {
                setMsg(err.message || "Unable to load lead metadata.", "error");
            }
        };

        const loadSources = async () => {
            const q = document.getElementById("ldmSourceSearchInput")?.value?.trim() || "";
            const st = document.getElementById("ldmSourceStatusFilter")?.value || "";
            const params = new URLSearchParams();
            if (q) params.set("q", q);
            if (st) params.set("status", st);
            try {
                const res = await api(`/api/lead-sources${params.toString() ? "?" + params.toString() : ""}`);
                if (!res?.success) return;
                sourcesCache = res.sources || [];
                document.getElementById("ldmSourceTotalPill").textContent = `${sourcesCache.length} Source${sourcesCache.length === 1 ? "" : "s"}`;
                const tbody = document.getElementById("ldmSourceRows");
                tbody.replaceChildren();
                if (!sourcesCache.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No lead sources found. Create a Lead Source above.");
                    td.colSpan = 8;
                    tr.append(td);
                    tbody.append(tr);
                    return;
                }
                for (const s of sourcesCache) {
                    const tr = document.createElement("tr");
                    tr.append(el("td", "ldm-mono", s.source_code));
                    tr.append(el("td", "ldm-strong", s.source_name));
                    tr.append(el("td", "ldm-addr-cell", s.source_description || "—"));
                    const stTd = document.createElement("td");
                    stTd.append(el("span", `ef-status-badge ${statusClass(s.status)}`, s.status));
                    tr.append(stTd);
                    tr.append(el("td", "ldm-mono", String(s.lead_count ?? 0)));
                    tr.append(el("td", "ldm-audit-cell", `${s.created_by || "—"}\n${fmtDateTime(s.created_at)}`));
                    tr.append(el("td", "ldm-audit-cell", `${s.modified_by || "—"}\n${fmtDateTime(s.modified_at)}`));
                    const actTd = document.createElement("td", "ldm-act-cell");
                    const edBtn = el("button", "ldm-act-btn is-edit", "Edit");
                    edBtn.type = "button";
                    edBtn.onclick = () => openEditSource(s);
                    const nextStatus = s.status === "Active" ? "Inactive" : "Active";
                    const tgBtn = el("button", `ldm-act-btn ${s.status === "Active" ? "is-deactivate" : "is-activate"}`, s.status === "Active" ? "Deactivate" : "Activate");
                    tgBtn.type = "button";
                    tgBtn.onclick = async () => {
                        try {
                            const out = await api(`/api/lead-sources/${s.source_id}/status`, { status: nextStatus });
                            if (out?.success) {
                                setMsg(`Source ${s.source_code} (${s.source_name}) marked ${nextStatus}.`, "info");
                                await loadSources();
                                await loadMeta();
                            }
                        } catch (err) {
                            setMsg(err.message || "Unable to update source status.", "error");
                        }
                    };
                    actTd.append(edBtn, tgBtn);
                    tr.append(actTd);
                    tbody.append(tr);
                }
            } catch (err) {
                setMsg(err.message || "Failed to load Lead Source Master.", "error");
            }
        };

        const openDeleteLeadDialog = (lead) => {
            pendingDeleteLead = lead;
            const sum = document.getElementById("ldmDelSummary");
            sum.replaceChildren(
                el("div", "", `Lead ID: ${lead.lead_code || "—"}`),
                el("div", "", `Company Name: ${lead.company_name || "—"}`),
                el("div", "", `Contact Person: ${lead.contact_person_name || "—"}`),
                el("div", "", `Lead Source: ${lead.source_name || lead.lead_source || "—"}`)
            );
            const dlg = document.getElementById("ldmDeleteDialog");
            if (dlg && typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
        };

        const priorityDisplay = (code) => {
            if (!code) return "Unassigned";
            const match = (meta.priorities || []).find(p => p.priority_code === code);
            return match ? match.priority_label : "Unassigned";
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
                    const td = el("td", "ldm-empty-cell", "No leads found. Click + NEW LEAD or use Excel Import to add leads.");
                    td.colSpan = 10;
                    tr.append(td);
                    tbody.append(tr);
                    return;
                }
                for (const l of leadsCache) {
                    const tr = document.createElement("tr");
                    tr.append(el("td", "ldm-mono", l.lead_code));
                    tr.append(el("td", "", l.source_name || l.lead_source_display || l.lead_source || "—"));
                    tr.append(el("td", "ldm-strong", l.company_name || "—"));
                    tr.append(el("td", "", l.contact_person_name || "—"));
                    tr.append(el("td", "ldm-mono", l.contact_number || "—"));
                    tr.append(el("td", "ldm-addr-cell", l.address || "—"));
                    const stTd = document.createElement("td");
                    stTd.append(el("span", `ef-status-badge ${statusClass(l.verification_status)}`, l.verification_status || "Unverified"));
                    tr.append(stTd);
                    tr.append(el("td", "ldm-muted-cell", priorityDisplay(l.priority_code)));
                    const fuTd = document.createElement("td", "ldm-fu-cell");
                    fuTd.textContent = l.latest_outcome ? `${l.latest_outcome}${l.followup_count ? ` (${l.followup_count})` : ""}` : "No follow-up yet";
                    tr.append(fuTd);
                    const actTd = document.createElement("td", "ldm-act-cell");
                    const fuBtn = el("button", "ldm-act-btn is-followup", "Follow-up");
                    fuBtn.type = "button";
                    fuBtn.onclick = () => openFollowupModal(l.lead_id);
                    const edBtn = el("button", "ldm-act-btn is-edit", "Edit");
                    edBtn.type = "button";
                    edBtn.onclick = () => openEditLead(l);
                    const delBtn = el("button", "ldm-act-btn is-delete", "Delete");
                    delBtn.type = "button";
                    delBtn.onclick = () => openDeleteLeadDialog(l);
                    actTd.append(fuBtn, edBtn, delBtn);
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
                document.getElementById("ldmFuSubtitle").textContent = `Status: ${l.verification_status} · Source: ${l.source_name || l.lead_source || "—"}`;
                const sum = document.getElementById("ldmFuLeadSummary");
                sum.replaceChildren(
                    el("div", "", `Company: ${l.company_name || "—"}`),
                    el("div", "", `Contact: ${l.contact_person_name || "—"}`),
                    el("div", "", `Phone: ${l.contact_number || "—"}`),
                    el("div", "", `Address: ${l.address || "—"}`),
                    el("div", "", `Priority: ${priorityDisplay(l.priority_code)}`)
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
                        tr.append(el("td", "ldm-muted-cell", priorityDisplay(f.assigned_priority)));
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
                const res = await (window.erpPreviewDemo?.fetch || window.fetch)(`/api/leads/template.${ext}`, { credentials: "same-origin" });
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
                        const bUnique = el("button", "ldm-btn-primary", "Approve as Unique");
                        bUnique.type = "button";
                        bUnique.onclick = () => resolve("approve_unique");
                        const bMerge = el("button", "ldm-btn-secondary", "Merge into Existing");
                        bMerge.type = "button";
                        bMerge.onclick = () => resolve("merge");
                        const bRej = el("button", "ldm-btn-danger-outline", "Reject Duplicate");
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
        document.getElementById("ldmNewTopBtn").onclick = () => {
            clearEntryForm();
            switchView("entry");
        };
        document.getElementById("ldmEntryBackBtn").onclick = () => switchView("register");
        document.getElementById("ldmEntryResetBtn").onclick = clearEntryForm;
        document.getElementById("ldmRefreshBtn").onclick = loadLeads;
        document.getElementById("ldmGoSourcesBtn").onclick = () => switchView("sources");
        document.getElementById("ldmGoImportBtn").onclick = () => switchView("import");
        document.getElementById("ldmSourceRefreshBtn").onclick = loadSources;
        document.getElementById("ldmResetSourceBtn").onclick = clearSourceForm;
        document.getElementById("ldmDupRefreshBtn").onclick = loadDuplicates;
        document.getElementById("ldmDownloadXlsBtn").onclick = () => downloadTemplate("xls");
        document.getElementById("ldmDownloadCsvBtn").onclick = () => downloadTemplate("csv");
        document.getElementById("ldmFuCloseBtn").onclick = () => document.getElementById("ldmFollowupDialog")?.close();

        // Quick Add Source modal
        const qSrcDlg = document.getElementById("ldmQuickSourceDialog");
        document.getElementById("ldmQuickAddSourceBtn").onclick = () => {
            document.getElementById("ldm_qsrc_name").value = "";
            document.getElementById("ldm_qsrc_desc").value = "";
            if (qSrcDlg && typeof qSrcDlg.showModal === "function" && !qSrcDlg.open) qSrcDlg.showModal();
            document.getElementById("ldm_qsrc_name").focus();
        };
        document.getElementById("ldmQuickSrcCloseBtn").onclick = () => qSrcDlg?.close();
        document.getElementById("ldmQuickSrcCancelBtn").onclick = () => qSrcDlg?.close();
        document.getElementById("ldmQuickSourceForm").addEventListener("submit", async (e) => {
            e.preventDefault();
            const source_name = document.getElementById("ldm_qsrc_name").value.trim();
            const source_description = document.getElementById("ldm_qsrc_desc").value.trim();
            if (!source_name) {
                setMsg("Enter a Source Name before saving.", "error");
                return;
            }
            try {
                const res = await api("/api/lead-sources/save", { source_name, source_description, status: "Active" });
                if (!res?.success) return;
                qSrcDlg?.close();
                await loadMeta(res.source.source_id);
                setMsg(`Created Lead Source ${res.source.source_code} (${res.source.source_name}) and selected it.`, "info");
            } catch (err) {
                setMsg(err.message || "Unable to create lead source.", "error");
            }
        });

        // Delete Lead confirmation modal
        const delDlg = document.getElementById("ldmDeleteDialog");
        document.getElementById("ldmDelCloseBtn").onclick = () => { pendingDeleteLead = null; delDlg?.close(); };
        document.getElementById("ldmDelCancelBtn").onclick = () => { pendingDeleteLead = null; delDlg?.close(); };
        document.getElementById("ldmDelConfirmBtn").onclick = async () => {
            if (!pendingDeleteLead) return;
            const target = pendingDeleteLead;
            try {
                const res = await api(`/api/leads/${target.lead_id}`, undefined, "DELETE");
                if (!res?.success) return;
                pendingDeleteLead = null;
                delDlg?.close();
                setMsg(`Deleted Lead ${target.lead_code}.`, "info");
                loadLeads();
            } catch (err) {
                setMsg(err.message || "Unable to delete lead.", "error");
            }
        };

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

        let srcSearchTimer = null;
        document.getElementById("ldmSourceSearchInput").addEventListener("input", () => {
            clearTimeout(srcSearchTimer);
            srcSearchTimer = setTimeout(loadSources, 220);
        });
        document.getElementById("ldmSourceStatusFilter").addEventListener("change", loadSources);

        // Save Lead Source Master form
        document.getElementById("ldmSourceForm").addEventListener("submit", async (e) => {
            e.preventDefault();
            const payload = {
                source_id: editingSourceId || undefined,
                source_name: document.getElementById("ldm_src_name").value.trim(),
                source_description: document.getElementById("ldm_src_description").value.trim(),
                status: document.getElementById("ldm_src_status").value
            };
            if (!payload.source_name) {
                setMsg("Source Name is required.", "error");
                return;
            }
            try {
                const res = await api("/api/lead-sources/save", payload);
                if (!res?.success) return;
                const actionLabel = editingSourceId ? "Updated" : "Created";
                clearSourceForm();
                setMsg(`${actionLabel} Lead Source ${res.source.source_code} (${res.source.source_name}).`, "info");
                await loadSources();
                await loadMeta();
            } catch (err) {
                setMsg(err.message || "Unable to save lead source.", "error");
            }
        });

        // Save Lead Master form
        document.getElementById("ldmEntryForm").addEventListener("submit", async (e) => {
            e.preventDefault();
            const sourceVal = document.getElementById("ldm_source_id").value;
            const payload = {
                lead_id: editingLeadId || undefined,
                source_id: sourceVal ? Number(sourceVal) : null,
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
