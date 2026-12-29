"use strict";
(() => {
    const EXPECTED_HEADERS = [
        "Lead ID (Auto)",
        "Lead Source",
        "Company Name",
        "Contact Person Name",
        "Contact Person Contact Number",
        "Address"
    ];

    const VAGUE_ROUTE_RE = /^(all\s*india|pan\s*india|everywhere|anywhere)$/i;

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined && text !== null) node.textContent = String(text);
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
        if (s === "duplicate rejected" || s === "merged" || s === "inactive" || s === "archived") return "is-blocked";
        return "is-open";
    }

    function normHdr(h) {
        return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    async function withButtonLock(btn, busyText, fn) {
        if (!btn) return fn();
        if (btn.dataset.busy === "1") return;
        const origText = btn.textContent;
        const origDisabled = btn.disabled;
        btn.dataset.busy = "1";
        btn.disabled = true;
        btn.classList.add("is-busy");
        if (busyText) btn.textContent = busyText;
        try {
            return await fn();
        } finally {
            btn.dataset.busy = "";
            btn.disabled = origDisabled;
            btn.classList.remove("is-busy");
            if (busyText) btn.textContent = origText;
        }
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
        const hasHeaderMatch = normGot.length >= 6 && normExp.every((h, i) => normGot[i] === h);
        const rowsSource = hasHeaderMatch ? rawRows : (allowHeaderlessPaste ? [headers, ...rawRows] : null);
        if (!rowsSource) {
            throw new Error("Template headers do not match. Use the six columns in the downloaded template; Lead ID is generated by the ERP.");
        }
        return rowsSource
            .filter(r => Array.isArray(r) && r.some(v => String(v || "").trim() !== ""))
            .map(r => {
                const offset = r.length >= 6 ? 1 : 0;
                return {
                    lead_source: String(r[offset] || "").trim(),
                    company_name: String(r[offset + 1] || "").trim(),
                    contact_person_name: String(r[offset + 2] || "").trim(),
                    contact_number: String(r[offset + 3] || "").trim(),
                    address: String(r[offset + 4] || "").trim(),
                    additional_info: ""
                };
            });
    }

    /* =========================================================================
       CENTRALIZED LEAD SOURCE MASTER (MASTER -> LSM-01)
       Single source of truth for all Lead Sources across the ERP.
       ========================================================================= */
    window.erpLeadSourceMaster = function openLeadSourceMaster({ api, cid, status, onClose }) {
        const host = window.erpWinMount
            ? window.erpWinMount("LSM-01", { title: "LEAD SOURCE MASTER", tcode: "LSM-01", module: "MST", fresh: true, onClose })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        const ic = k => window.erpIcons?.[k] || "";
        host.innerHTML = `
        <section class="ef-window ef-saas-module lsm-window" id="efLeadSourceMaster" data-resource-code="MST_LEAD_SOURCE" data-form-code="LSM-01" data-screen-code="LSM-01">
            <header class="ef-title">
                <span>MASTER · LEAD SOURCE MASTER (LSM-01)</span>
                <span class="erp-form-id-badge">MODULE: MASTER</span>
                <div class="ef-header-actions">
                    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="lsmTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
                    <button type="button" id="lsmCloseBtn" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Close Lead Source Master" data-tip="Close Lead Source Master">${ic("back")}</button>
                </div>
            </header>

            <div class="ef-company-context ldm-context-bar">
                <div class="ldm-company-meta">
                    <span>CENTRALIZED MASTER DATA</span>
                    <strong id="lsmCompanyName"></strong>
                    <small>Used dynamically by CRM → Lead Management. Only Active sources appear for new leads.</small>
                </div>
                <div class="ldm-top-cta-wrap">
                    <button type="button" id="lsmNewFocusBtn" class="ldm-new-lead-btn">+ NEW SOURCE</button>
                </div>
            </div>

            <div id="lsmStatusBanner" class="ldm-status-wrap" aria-live="polite"></div>

            <div class="ef-saas-register-view">
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3 id="lsmFormTitle">CREATE LEAD SOURCE</h3>
                            <p>Define reusable sources dynamically. No ad cost, ROI, or expense fields are included.</p>
                        </div>
                        <span class="ef-section-pill" id="lsmCodeBadge">SOURCE ID: AUTO</span>
                    </div>
                    <div id="lsmFcnSummary"></div>
                    <div class="fcn-layout">
                        <div class="fcn-main-scroll" id="lsmFormScroll" style="padding:14px 16px;">
                            <form id="lsmForm" class="ldm-source-form" novalidate>
                                <section class="fcn-sec-card" id="lsmSec1">
                                    <button type="button" class="fcn-sec-head" data-fcn-toggle aria-expanded="true">
                                        <span class="fcn-sec-head-left">
                                            <i class="fcn-dot is-not_started" data-fcn-sec-dot="lsmSec1" aria-hidden="true"></i>
                                            <span class="fcn-sec-num">01</span>
                                            <span class="fcn-sec-title">Source Identity</span>
                                        </span>
                                        <span class="fcn-sec-head-right">
                                            <span class="fcn-sec-pct" data-fcn-sec-pct="lsmSec1">0%</span>
                                            <span class="fcn-sec-chev" aria-hidden="true">▾</span>
                                        </span>
                                    </button>
                                    <div class="fcn-sec-body">
                                        <div class="ldm-grid-3">
                                            <label class="ef-field" data-field-wrap>
                                                <span>1. SOURCE ID (AUTO)</span>
                                                <input id="lsm_src_code" type="text" readonly data-auto-generated value="AUTO ON SAVE">
                                            </label>
                                            <label class="ef-field" data-field-wrap>
                                                <span>2. SOURCE NAME *</span>
                                                <input id="lsm_src_name" type="text" maxlength="120" placeholder="Enter source name">
                                            </label>
                                            <label class="ef-field" data-field-wrap>
                                                <span>4. SOURCE STATUS *</span>
                                                <select id="lsm_src_status">
                                                    <option value="Active">Active</option>
                                                    <option value="Inactive">Inactive</option>
                                                </select>
                                            </label>
                                        </div>
                                    </div>
                                </section>
                                <section class="fcn-sec-card" id="lsmSec2">
                                    <button type="button" class="fcn-sec-head" data-fcn-toggle aria-expanded="true">
                                        <span class="fcn-sec-head-left">
                                            <i class="fcn-dot is-not_started" data-fcn-sec-dot="lsmSec2" aria-hidden="true"></i>
                                            <span class="fcn-sec-num">02</span>
                                            <span class="fcn-sec-title">Description</span>
                                        </span>
                                        <span class="fcn-sec-head-right">
                                            <span class="fcn-sec-pct" data-fcn-sec-pct="lsmSec2">Optional</span>
                                            <span class="fcn-sec-chev" aria-hidden="true">▾</span>
                                        </span>
                                    </button>
                                    <div class="fcn-sec-body">
                                        <div class="ldm-grid-3">
                                            <label class="ef-field ldm-span-full" data-field-wrap>
                                                <span>3. SOURCE DESCRIPTION</span>
                                                <textarea id="lsm_src_description" rows="2" maxlength="1000" placeholder="Optional description of how leads arrive from this source"></textarea>
                                            </label>
                                        </div>
                                    </div>
                                </section>
                                <div class="ldm-inline-actions ldm-source-actions">
                                    <button type="submit" id="lsmSaveBtn" class="ldm-btn-primary">Save Source</button>
                                    <button type="button" id="lsmResetBtn" class="ldm-btn-secondary">Cancel / Clear</button>
                                </div>
                            </form>
                        </div>
                        <aside class="fcn-nav-panel" id="lsmFcnNav"></aside>
                    </div>
                </div>

                <div class="ef-toolbar ef-saas-toolbar">
                    <div class="ef-search-row">
                        <input id="lsmSearchInput" type="search" placeholder="Search Source ID, Source Name or Description...">
                        <select id="lsmStatusFilter" aria-label="Filter sources by status">
                            <option value="">All Statuses</option>
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions">
                        <button type="button" id="lsmRefreshBtn" class="ldm-btn-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                    </div>
                </div>

                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>LEAD SOURCE REGISTER</h3>
                            <p>Audit-tracked centralized master (Created/Modified Date &amp; By automatically recorded).</p>
                        </div>
                        <span class="ef-section-pill" id="lsmTotalPill">0 Sources</span>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table ldm-source-table">
                            <thead>
                                <tr>
                                    <th>Source ID</th>
                                    <th>Source Name</th>
                                    <th>Source Description</th>
                                    <th>Status</th>
                                    <th>Linked Leads</th>
                                    <th>Created Date / By</th>
                                    <th>Modified Date / By</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody id="lsmRows"></tbody>
                        </table>
                    </div>
                </div>
            </div>
        </section>`;

        let editingSourceId = null;
        let sourcesCache = [];

        const setMsg = (msg, type = "info") => {
            const box = document.getElementById("lsmStatusBanner");
            if (!box) return;
            box.replaceChildren();
            if (!msg) return;
            const b = el("div", `cst-alert-banner ${type === "error" ? "" : (type === "warn" ? "is-request" : "is-override")}`, msg);
            box.append(b);
            if (typeof status === "function") status(msg, type === "error");
        };

        const cn = document.getElementById("lsmCompanyName");
        if (cn) cn.textContent = document.documentElement.dataset.activeCompanyName || "SELECTED COMPANY";

        const lsmCompletionNav = window.erpFormCompletionNav?.create
            ? window.erpFormCompletionNav.create({
                formTitle: "Lead Source Master",
                formEl: document.getElementById("lsmForm"),
                scrollContainer: document.getElementById("lsmFormScroll"),
                summaryMount: document.getElementById("lsmFcnSummary"),
                navMount: document.getElementById("lsmFcnNav"),
                sections: [
                    {
                        id: "lsmSec1",
                        num: "01",
                        label: "Source Identity",
                        fields: [
                            { key: "lsm_src_code", label: "Source ID (Auto)", exclude: true },
                            { key: "lsm_src_name", label: "Source Name", required: true, selector: "#lsm_src_name" },
                            { key: "lsm_src_status", label: "Source Status", required: true, selector: "#lsm_src_status" }
                        ]
                    },
                    {
                        id: "lsmSec2",
                        num: "02",
                        label: "Description",
                        fields: [
                            { key: "lsm_src_description", label: "Source Description", required: false, selector: "#lsm_src_description" }
                        ]
                    }
                ]
            })
            : null;

        const clearForm = () => {
            editingSourceId = null;
            document.getElementById("lsmFormTitle").textContent = "CREATE LEAD SOURCE";
            document.getElementById("lsmCodeBadge").textContent = "SOURCE ID: AUTO";
            document.getElementById("lsm_src_code").value = "AUTO ON SAVE";
            document.getElementById("lsm_src_name").value = "";
            document.getElementById("lsm_src_description").value = "";
            document.getElementById("lsm_src_status").value = "Active";
            document.getElementById("lsmSaveBtn").textContent = "Save Source";
            lsmCompletionNav?.reset({ revealMissing: false });
        };

        const openEdit = (s) => {
            editingSourceId = s.source_id;
            document.getElementById("lsmFormTitle").textContent = "EDIT LEAD SOURCE";
            document.getElementById("lsmCodeBadge").textContent = `SOURCE ID: ${s.source_code}`;
            document.getElementById("lsm_src_code").value = s.source_code || "";
            document.getElementById("lsm_src_name").value = s.source_name || "";
            document.getElementById("lsm_src_description").value = s.source_description || "";
            document.getElementById("lsm_src_status").value = s.status === "Inactive" ? "Inactive" : "Active";
            document.getElementById("lsmSaveBtn").textContent = "Update Source";
            lsmCompletionNav?.reset({ revealMissing: false });
            document.getElementById("lsm_src_name").focus();
        };

        const loadSources = async () => {
            const q = document.getElementById("lsmSearchInput")?.value?.trim() || "";
            const st = document.getElementById("lsmStatusFilter")?.value || "";
            const params = new URLSearchParams();
            if (q) params.set("q", q);
            if (st) params.set("status", st);
            try {
                const res = await api(`/api/lead-sources${params.toString() ? "?" + params.toString() : ""}`);
                if (!res?.success) return;
                sourcesCache = res.sources || [];
                document.getElementById("lsmTotalPill").textContent = `${sourcesCache.length} Source${sourcesCache.length === 1 ? "" : "s"}`;
                const tbody = document.getElementById("lsmRows");
                tbody.replaceChildren();
                if (!sourcesCache.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No lead sources found. Create your first Lead Source above.");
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
                    tr.append(el("td", "ldm-audit-cell", `${fmtDateTime(s.created_at)}\n${s.created_by || "—"}`));
                    tr.append(el("td", "ldm-audit-cell", `${fmtDateTime(s.modified_at)}\n${s.modified_by || "—"}`));
                    const actTd = document.createElement("td", "ldm-act-cell");
                    const edBtn = el("button", "ldm-act-btn is-edit", "Edit");
                    edBtn.type = "button";
                    edBtn.onclick = () => openEdit(s);
                    const nextStatus = s.status === "Active" ? "Inactive" : "Active";
                    const tgBtn = el("button", `ldm-act-btn ${s.status === "Active" ? "is-deactivate" : "is-activate"}`, s.status === "Active" ? "Deactivate" : "Activate");
                    tgBtn.type = "button";
                    tgBtn.onclick = () => withButtonLock(tgBtn, "Updating...", async () => {
                        try {
                            const out = await api(`/api/lead-sources/${s.source_id}/status`, { status: nextStatus });
                            if (out?.success) {
                                setMsg(`Source ${s.source_code} (${s.source_name}) marked ${nextStatus}.`, "info");
                                await loadSources();
                            }
                        } catch (err) {
                            setMsg(err.message || "Unable to update source status.", "error");
                        }
                    });
                    actTd.append(edBtn, tgBtn);
                    tr.append(actTd);
                    tbody.append(tr);
                }
            } catch (err) {
                setMsg(err.message || "Failed to load Lead Source Master.", "error");
            }
        };

        document.getElementById("lsmTcodeJump").onclick = () => window.erpTcodeRouter?.openPalette();
        document.getElementById("lsmCloseBtn").onclick = () => {
            if (typeof onClose === "function") onClose();
            else window.erpWindowManager?.close("LSM-01");
        };
        document.getElementById("lsmNewFocusBtn").onclick = () => {
            clearForm();
            document.getElementById("lsm_src_name").focus();
        };
        document.getElementById("lsmResetBtn").onclick = clearForm;
        document.getElementById("lsmRefreshBtn").onclick = () => withButtonLock(document.getElementById("lsmRefreshBtn"), "Loading...", loadSources);

        let srcTimer = null;
        document.getElementById("lsmSearchInput").addEventListener("input", () => {
            clearTimeout(srcTimer);
            srcTimer = setTimeout(loadSources, 220);
        });
        document.getElementById("lsmStatusFilter").addEventListener("change", loadSources);

        document.getElementById("lsmForm").addEventListener("submit", (e) => {
            e.preventDefault();
            const btn = document.getElementById("lsmSaveBtn");
            withButtonLock(btn, "Saving...", async () => {
                const payload = {
                    source_id: editingSourceId || undefined,
                    source_name: document.getElementById("lsm_src_name").value.trim(),
                    source_description: document.getElementById("lsm_src_description").value.trim(),
                    status: document.getElementById("lsm_src_status").value
                };
                if (!payload.source_name) {
                    setMsg("Source Name is required.", "error");
                    document.getElementById("lsm_src_name").focus();
                    return;
                }
                try {
                    const res = await api("/api/lead-sources/save", payload);
                    if (!res?.success) return;
                    const verb = editingSourceId ? "Updated" : "Created";
                    clearForm();
                    setMsg(`${verb} Lead Source ${res.source.source_code} (${res.source.source_name}).`, "info");
                    await loadSources();
                } catch (err) {
                    setMsg(err.message || "Unable to save lead source.", "error");
                }
            });
        });

        loadSources();
    };

    /* =========================================================================
       CRM -> LEAD MANAGEMENT (LDM-01)
       Strict 6-field Lead Master + Audited Corrections + Separate Field Visits
       + Dedicated Lead Follow-up + Row-Level Excel / CSV Import Validation
       + Consistent 5-action Lead Register
       ========================================================================= */
    window.erpLeadModule = function openLeadModule({ api, cid, status, onClose, initialView, onConvertToEnquiry }) {
        const host = window.erpWinMount
            ? window.erpWinMount("LDM-01", { title: "CRM · LEAD MANAGEMENT", tcode: "LDM-01", module: "CRM", fresh: true, onClose })
            : document.getElementById("companyModuleContainer");
        if (!host || !cid()) return;

        const ic = k => window.erpIcons?.[k] || "";
        host.innerHTML = `
        <section class="ef-window ef-saas-module" id="efLeadMaster" data-resource-code="LDM_LEAD" data-form-code="LDM-01" data-screen-code="LDM-01">
            <header class="ef-title">
                <span>CRM · LEAD MANAGEMENT (LDM-01)</span>
                <span class="ef-branch-stamp" id="ldmBranchStamp">ACTIVE BRANCH</span>
                <div class="ef-header-actions">
                    <button type="button" class="ef-tcode-jump-btn erp-icon-btn is-dark" id="ldmTcodeJump" aria-label="T-Code Quick Jump" data-tip="Quick jump via T-Code (Ctrl+K)">${ic("tcode")}</button>
                    <button type="button" id="ldmCloseModule" class="ef-back-to-fy erp-icon-btn is-dark" aria-label="Close Lead Management" data-tip="Back to CRM / Module Explorer">${ic("back")}</button>
                </div>
            </header>

            <div class="ef-company-context ldm-context-bar">
                <div class="ldm-company-meta">
                    <span>CRM &gt; LEAD MANAGEMENT</span>
                    <strong id="ldmCompanyName"></strong>
                    <small id="ldmCompanyCode"></small>
                </div>
                <div class="cst-mode-switch ldm-tabs-wrap" role="tablist" aria-label="Lead Management Views">
                    <button type="button" class="cst-mode-btn active" data-ldm-view="register">LEAD REGISTER</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="entry">LEAD ENTRY</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="followups">LEAD FOLLOW-UP</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="visits">FIELD VISIT</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="import">EXCEL IMPORT</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="status">STATUS &amp; CONVERSION</button>
                    <button type="button" class="cst-mode-btn" data-ldm-view="duplicates">DUPLICATES <span class="cst-count-badge" id="ldmDupBadge">0</span></button>
                </div>
                <div class="ldm-top-cta-wrap">
                    <button type="button" id="ldmOpenMasterSourcesBtn" class="ldm-btn-secondary" title="Open centralized MASTER → Lead Source Master">Source Master</button>
                    <button type="button" id="ldmNewTopBtn" class="ldm-new-lead-btn">+ NEW LEAD</button>
                </div>
            </div>

            <div id="ldmStatusBanner" class="ldm-status-wrap" aria-live="polite"></div>

            <!-- VIEW 1: LEAD REGISTER -->
            <div id="ldmRegisterView" class="ef-saas-register-view">
                <div class="ldm-kpi-strip ldm-kpi-6">
                    <div class="ldm-kpi"><span>ACTIVE LEADS</span><strong id="ldmKpiTotal">0</strong></div>
                    <div class="ldm-kpi is-open"><span>UNVERIFIED</span><strong id="ldmKpiUnverified">0</strong></div>
                    <div class="ldm-kpi is-ok"><span>VERIFIED</span><strong id="ldmKpiVerified">0</strong></div>
                    <div class="ldm-kpi is-warn"><span>DUPLICATE HOLD</span><strong id="ldmKpiDupHold">0</strong></div>
                    <div class="ldm-kpi is-muted"><span>MERGED / REJECTED</span><strong id="ldmKpiClosedDup">0</strong></div>
                    <div class="ldm-kpi is-muted"><span>ARCHIVED</span><strong id="ldmKpiArchived">0</strong></div>
                </div>
                <div class="ef-toolbar ef-saas-toolbar">
                    <div class="ef-search-row">
                        <input id="ldmSearchInput" type="search" placeholder="Search Lead ID, Source, Company, Contact Person, Number, Address...">
                        <select id="ldmStatusFilter" aria-label="Filter by verification status">
                            <option value="">Active Leads (All)</option>
                            <option value="Unverified">Unverified</option>
                            <option value="Verified">Verified (Followed up)</option>
                            <option value="Duplicate Hold">Duplicate Hold</option>
                            <option value="Merged">Merged</option>
                            <option value="Duplicate Rejected">Duplicate Rejected</option>
                            <option value="Archived">Archived</option>
                        </select>
                        <select id="ldmPriorityFilter" aria-label="Filter by priority">
                            <option value="">All Priorities</option>
                            <option value="__UNASSIGNED__">Unassigned</option>
                        </select>
                    </div>
                    <div class="ef-toolbar-actions erp-act-dock">
                        <button type="button" id="ldmRefreshBtn" class="ldm-btn-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                        <button type="button" id="ldmGoImportBtn" class="ldm-btn-secondary">Excel / CSV Import</button>
                    </div>
                </div>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>LEAD REGISTER</h3>
                            <p>Every row provides 5 consistent actions: View, Edit, Follow-up, Field Visit, and Delete (leads with linked history are safely archived).</p>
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

            <!-- VIEW 2: LEAD ENTRY (STRICTLY 6 LEAD MASTER FIELDS) -->
            <div id="ldmEntryView" class="ef-saas-form-view" hidden>
                <div class="ef-branch-form-toolbar">
                    <div>
                        <span>LEAD MASTER · 6 FIELDS</span>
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
                                <h3>LEAD MASTER DETAILS (6 STANDARD FIELDS)</h3>
                                <p>Sources are fetched live from MASTER → Lead Source Master (LSM-01). Changes to saved leads are permanently logged in Audit History.</p>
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
                                <select id="ldm_source_id" class="ldm-source-select" aria-label="Lead Source" data-search-placeholder="Search Lead Source...">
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
                    <input id="ldm_additional_info" type="hidden" value="">
</form>
            </div>

            <!-- VIEW 3: LEAD FOLLOW-UP (STRICTLY LINKED TO LEAD ID) -->
            <div id="ldmFollowupsView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>LOG LEAD FOLLOW-UP (LINKED TO LEAD ID)</h3>
                            <p>Separate from Enquiry Follow-up and Customer Follow-up. Every entry is appended immutably.</p>
                        </div>
                    </div>
                    <form id="ldmTabFuForm" class="ldm-source-form" novalidate>
                        <div class="ldm-grid-3">
                            <label class="ef-field">
                                <span>SELECT LEAD *</span>
                                <select id="ldm_tab_fu_lead">
                                    <option value="">Select Lead from Register</option>
                                </select>
                            </label>
                            <label class="ef-field">
                                <span>FOLLOW-UP DATE</span>
                                <input id="ldm_tab_fu_date" type="date">
                            </label>
                            <label class="ef-field">
                                <span>NEXT FOLLOW-UP DATE</span>
                                <input id="ldm_tab_fu_next_date" type="date">
                            </label>
                            <label class="ef-field">
                                <span>OUTCOME (ACTUAL OBSERVATION)</span>
                                <select id="ldm_tab_fu_outcome">
                                    <option value="">Select outcome (optional)</option>
                                </select>
                            </label>
                            <label class="ef-field">
                                <span>PRIORITY</span>
                                <select id="ldm_tab_fu_priority">
                                    <option value="">Unassigned</option>
                                </select>
                            </label>
                            <label class="ef-field ldm-span-full">
                                <span>REMARKS / ACTUAL OBSERVATIONS</span>
                                <textarea id="ldm_tab_fu_remarks" rows="2" maxlength="4000" placeholder="Record what actually happened during the call or discussion..."></textarea>
                            </label>
                        </div>
                        <div class="ldm-inline-actions ldm-source-actions">
                            <button type="submit" id="ldmTabFuSaveBtn" class="ldm-btn-primary">Save Lead Follow-up</button>
                            <button type="button" id="ldmTabFuRefreshBtn" class="ldm-btn-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                        </div>
                    </form>
                </div>

                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>LEAD FOLLOW-UP REGISTER</h3>
                            <p>Complete history of follow-ups recorded against Lead Master records.</p>
                        </div>
                        <span class="ef-section-pill" id="ldmFuRegPill">0 Entries</span>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>Lead ID</th>
                                    <th>Company / Contact</th>
                                    <th>Date</th>
                                    <th>Outcome</th>
                                    <th>Remarks</th>
                                    <th>Next Follow-up</th>
                                    <th>Recorded By</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody id="ldmFuRegRows"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- VIEW 4: FIELD VISIT / INFORMATION COLLECTION -->
            <div id="ldmVisitsView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>STEP 1 · SEARCH &amp; FETCH LEAD</h3>
                            <p>Search by Lead ID, Company Name, Contact Person, Contact Number, or Address to fetch the original Lead Master record.</p>
                        </div>
                    </div>
                    <div class="ldm-visit-search-bar">
                        <input id="ldmVisitSearchInput" type="search" placeholder="Search Lead ID, Company Name, Contact Person, Contact Number or Address...">
                        <button type="button" id="ldmVisitSearchBtn" class="ldm-btn-primary">Search Lead</button>
                        <button type="button" id="ldmVisitClearSelBtn" class="ldm-btn-secondary" hidden>Change Lead</button>
                    </div>
                    <div id="ldmVisitSearchResults" class="ldm-search-results"></div>
                </div>

                <div id="ldmVisitWorkspace" hidden>
                    <!-- Selected Lead Master & Audited Correction -->
                    <div class="ef-register-card ldm-section-card">
                        <div class="ef-register-card-head">
                            <div>
                                <h3 id="ldmVisLeadHeading">SELECTED LEAD</h3>
                                <p>Original Lead Master details. Any correction made here is permanently recorded in Lead Audit History (never overwritten silently).</p>
                            </div>
                            <button type="button" id="ldmVisToggleEditBtn" class="ldm-btn-secondary">Correct Lead Details</button>
                        </div>
                        <div id="ldmVisLeadSummary" class="ldm-fu-summary"></div>

                        <form id="ldmVisCorrectionForm" class="ldm-correction-form" hidden novalidate>
                            <h4>AUDITED LEAD MASTER CORRECTION</h4>
                            <div class="ldm-grid-3">
                                <label class="ef-field"><span>COMPANY NAME</span><input id="ldm_vc_company" type="text" maxlength="240"></label>
                                <label class="ef-field"><span>CONTACT PERSON</span><input id="ldm_vc_contact" type="text" maxlength="180"></label>
                                <label class="ef-field"><span>CONTACT NUMBER</span><input id="ldm_vc_phone" type="tel" maxlength="60"></label>
                                <label class="ef-field ldm-span-full"><span>ADDRESS</span><textarea id="ldm_vc_address" rows="2" maxlength="2000"></textarea></label>
                            </div>
                            <div class="ldm-inline-actions">
                                <button type="submit" id="ldmVisCorrSaveBtn" class="ldm-btn-primary">Save Audited Correction</button>
                                <button type="button" id="ldmVisCorrCancelBtn" class="ldm-btn-secondary">Cancel</button>
                            </div>
                        </form>
                    </div>

                    <!-- Record New Field Visit (1-to-Many) -->
                    <div class="ef-register-card ldm-section-card">
                        <div class="ef-register-card-head">
                            <div>
                                <h3>STEP 2 · RECORD NEW FIELD VISIT</h3>
                                <p>Every visit creates a separate Visit ID (VIS-YYYY-0001). Never overwrites previous visits and never auto-creates Enquiry/Quotation/Order.</p>
                            </div>
                            <span class="ef-section-pill">ALL DISCOVERY FIELDS OPTIONAL</span>
                        </div>
                        <form id="ldmVisitForm" novalidate>
                            <div class="ldm-grid-3">
                                <label class="ef-field"><span>VISIT DATE</span><input id="ldm_v_date" type="date"></label>
                                <label class="ef-field"><span>VISITED BY (EXECUTIVE)</span><input id="ldm_v_by" type="text" maxlength="120" placeholder="Optional — defaults to logged-in user"></label>
                                <label class="ef-field"><span>INFORMATION RELIABILITY</span>
                                    <select id="ldm_v_reliability">
                                        <option value="">Not Marked</option>
                                        <option value="Confirmed">Confirmed</option>
                                        <option value="Approximate">Approximate</option>
                                        <option value="Unconfirmed">Unconfirmed</option>
                                    </select>
                                </label>
                                <label class="ef-field"><span>PERSON MET</span><input id="ldm_v_person" type="text" maxlength="180" placeholder="Optional"></label>
                                <label class="ef-field"><span>DESIGNATION</span><input id="ldm_v_desig" type="text" maxlength="120" placeholder="Optional"></label>
                                <label class="ef-field"><span>NATURE OF BUSINESS</span><input id="ldm_v_nature" type="text" maxlength="200" placeholder="Manufacturer, Trader, etc."></label>
                                <label class="ef-field"><span>INDUSTRY / SECTOR</span><input id="ldm_v_sector" type="text" maxlength="180" placeholder="Optional"></label>
                                <label class="ef-field ldm-span-2"><span>MAIN PRODUCTS / GOODS HANDLED</span><input id="ldm_v_products" type="text" maxlength="1000" placeholder="Optional"></label>
                                <label class="ef-field ldm-span-full"><span>TRANSPORT REQUIREMENT (IF DISCOVERED)</span><textarea id="ldm_v_req" rows="2" maxlength="1500" placeholder="Optional — leave blank if unknown"></textarea></label>
                                <label class="ef-field"><span>EXISTING TRANSPORT ARRANGEMENT</span><textarea id="ldm_v_existing" rows="2" maxlength="1000" placeholder="Optional"></textarea></label>
                                <label class="ef-field"><span>CURRENT TRANSPORT PROBLEMS</span><textarea id="ldm_v_problems" rows="2" maxlength="1500" placeholder="Optional"></textarea></label>
                                <label class="ef-field"><span>BUSINESS EXPECTATION</span><textarea id="ldm_v_expect" rows="2" maxlength="1500" placeholder="Optional"></textarea></label>
                                <label class="ef-field ldm-span-full"><span>DISCUSSION DETAILS</span><textarea id="ldm_v_discussion" rows="2" maxlength="4000" placeholder="What was actually discussed during this visit?"></textarea></label>
                                <label class="ef-field ldm-span-full"><span>REMARKS</span><textarea id="ldm_v_remarks" rows="2" maxlength="2000" placeholder="Additional factual notes (never guess missing details)"></textarea></label>
                            </div>

                            <div class="ldm-routes-box">
                                <div class="ldm-routes-head">
                                    <div>
                                        <strong>GOODS MOVEMENT ROUTES (OPTIONAL · MULTIPLE SEPARATE ROWS)</strong>
                                        <small>Avoid vague entries like "All India" — enter specific Pickup and Delivery locations, or leave blank if unknown.</small>
                                    </div>
                                    <button type="button" id="ldmAddRouteBtn" class="ldm-btn-secondary">+ Add Route</button>
                                </div>
                                <div class="ef-table-wrap">
                                    <table class="ef-table ef-saas-table ldm-routes-table">
                                        <thead>
                                            <tr>
                                                <th>Pickup Location</th>
                                                <th>Delivery Location</th>
                                                <th>Frequency</th>
                                                <th>Approx Load</th>
                                                <th>Vehicle Requirement</th>
                                                <th>Reliability</th>
                                                <th></th>
                                            </tr>
                                        </thead>
                                        <tbody id="ldmRouteRows"></tbody>
                                    </table>
                                </div>
                            </div>

                            <div class="ldm-inline-actions ldm-source-actions">
                                <button type="submit" id="ldmVisitSaveBtn" class="ldm-btn-primary">Save Field Visit</button>
                                <button type="button" id="ldmVisitResetBtn" class="ldm-btn-secondary">Clear Visit Form</button>
                            </div>
                        </form>
                    </div>

                    <!-- Previous Visits for Selected Lead -->
                    <div class="ef-register-card ldm-section-card">
                        <div class="ef-register-card-head">
                            <div>
                                <h3>PREVIOUS FIELD VISITS FOR THIS LEAD</h3>
                                <p>Every historical visit is preserved separately — nothing is overwritten.</p>
                            </div>
                            <span class="ef-section-pill" id="ldmVisCountPill">0 Visits</span>
                        </div>
                        <div id="ldmVisHistoryList" class="ldm-dup-list"></div>
                    </div>

                    <!-- Immutable Lead Audit Log -->
                    <div class="ef-register-card ldm-section-card">
                        <div class="ef-register-card-head">
                            <div>
                                <h3>LEAD MASTER AUDIT HISTORY</h3>
                                <p>Immutable log showing Previous Value, Updated Value, Source, Modified By, and Date/Time.</p>
                            </div>
                            <span class="ef-section-pill" id="ldmAuditCountPill">0 Changes</span>
                        </div>
                        <div class="ef-table-wrap">
                            <table class="ef-table ef-saas-table">
                                <thead>
                                    <tr>
                                        <th>Field</th>
                                        <th>Previous Value</th>
                                        <th>Updated Value</th>
                                        <th>Source</th>
                                        <th>Modified By</th>
                                        <th>Date / Time</th>
                                    </tr>
                                </thead>
                                <tbody id="ldmAuditRows"></tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <!-- Cross-lead Recent Field Visits Register -->
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>ALL RECORDED FIELD VISITS (REGISTER)</h3>
                            <p>Latest field visits across all leads for this company.</p>
                        </div>
                        <button type="button" id="ldmAllVisitsRefreshBtn" class="ldm-btn-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>Visit ID</th>
                                    <th>Lead ID</th>
                                    <th>Company</th>
                                    <th>Visit Date</th>
                                    <th>Person Met</th>
                                    <th>Routes</th>
                                    <th>Reliability</th>
                                    <th>Visited By</th>
                                </tr>
                            </thead>
                            <tbody id="ldmAllVisitsRows"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- VIEW 5: EXCEL TEMPLATE & BULK UPLOAD -->
            <div id="ldmImportView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>STEP 1 · DOWNLOAD STANDARD EXCEL TEMPLATE</h3>
                            <p>Paste external lead lists into our fixed 6-column format. Invalid rows are clearly flagged and never silently ignored.</p>
                        </div>
                        <div class="ldm-inline-actions">
                            <button type="button" id="ldmDownloadXlsBtn" class="ldm-btn-primary">Download Excel (.xls)</button>
                            <button type="button" id="ldmDownloadCsvBtn" class="ldm-btn-secondary">Download CSV (.csv)</button>
                        </div>
                    </div>
                    <div class="ldm-hdr-preview">
                        <span>Fixed Columns:</span>
                        <code>Lead ID (Auto)</code>
                        <code>Lead Source</code>
                        <code>Company Name</code>
                        <code>Contact Person Name</code>
                        <code>Contact Person Contact Number</code>
                        <code>Address</code>
                    </div>
                </div>

                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>STEP 2 · UPLOAD TEMPLATE FILE OR PASTE DIRECTLY FROM EXCEL</h3>
                            <p>Supports .csv, .tsv, .txt, and our .xls template. Row-level validation highlights errors before saving.</p>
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
                                <button type="button" id="ldmParsePasteBtn" class="ldm-btn-secondary">Preview &amp; Validate Rows</button>
                                <button type="button" id="ldmClearImportBtn" class="ldm-btn-ghost">Clear</button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="ef-register-card ldm-section-card" id="ldmPreviewCard" hidden>
                    <div class="ef-register-card-head">
                        <div>
                            <h3>STEP 3 · PRE-IMPORT ROW-LEVEL VALIDATION &amp; DUPLICATE CHECK</h3>
                            <p id="ldmPreviewSummary">0 rows parsed</p>
                        </div>
                        <button type="button" id="ldmCommitImportBtn" class="ldm-btn-primary">Save Valid &amp; Hold Duplicates</button>
                    </div>
                    <div class="ef-table-wrap">
                        <table class="ef-table ef-saas-table">
                            <thead>
                                <tr>
                                    <th>Row</th>
                                    <th>Validation Status</th>
                                    <th>Lead Source</th>
                                    <th>Company Name</th>
                                    <th>Contact Person</th>
                                    <th>Contact Number</th>
                                    <th>Address</th>
                                    <th>Errors / Warnings</th>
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
                            <p>Audit trail of every bulk Excel upload into the Lead Database.</p>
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
                                    <th>Invalid / Skipped</th>
                                    <th>Uploaded By</th>
                                    <th>Date &amp; Time</th>
                                </tr>
                            </thead>
                            <tbody id="ldmBatchRows"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- VIEW 6: LEAD STATUS & CONVERSION TRACKING -->
            <div id="ldmStatusView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card ldm-section-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>LEAD STATUS &amp; CONVERSION TRACKING</h3>
                            <p>Read-only snapshot from live Lead Register records. No automatic conversion rules are invented — leads are never auto-converted to Enquiries, Quotations, or Orders.</p>
                        </div>
                        <button type="button" id="ldmStatusRefreshBtn" class="ldm-btn-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                    </div>
                    <div id="ldmStatusGrid" class="ldm-status-cards"></div>
                </div>
            </div>

            <!-- VIEW 7: DUPLICATE REVIEW QUEUE -->
            <div id="ldmDuplicatesView" class="ef-saas-register-view" hidden>
                <div class="ef-register-card">
                    <div class="ef-register-card-head">
                        <div>
                            <h3>DUPLICATE REVIEW &amp; VERIFICATION QUEUE</h3>
                            <p>Suspected matches (phone or company name word) are never auto-deleted. Confirm whether each lead is genuinely separate, should be merged, or is a duplicate.</p>
                        </div>
                        <button type="button" id="ldmDupRefreshBtn" class="ldm-btn-secondary erp-refresh-circle-btn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
                    </div>
                    <div id="ldmDupList" class="ldm-dup-list"></div>
                </div>
            </div>

            <!-- QUICK CREATE LEAD SOURCE DIALOG -->
            <dialog id="ldmQuickSourceDialog" class="ldm-dialog ldm-dialog-sm">
                <div class="cst-doc-preview-head">
                    <div>
                        <strong>CREATE NEW LEAD SOURCE</strong>
                        <small>Adds a new Active source to MASTER → Lead Source Master and selects it.</small>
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
                        <button type="submit" id="ldmQuickSrcSubmitBtn" class="ldm-btn-primary">Create &amp; Select Source</button>
                    </div>
                </form>
            </dialog>

            <!-- VIEW LEAD DETAILS DIALOG (READ-ONLY + AUDIT + FOLLOW-UPS + VISITS) -->
            <dialog id="ldmViewDialog" class="ldm-dialog">
                <div class="cst-doc-preview-head">
                    <div>
                        <strong id="ldmViewTitle">LEAD DETAILS</strong>
                        <small id="ldmViewSubtitle"></small>
                    </div>
                    <button type="button" id="ldmViewCloseBtn" class="ldm-btn-dialog-close" aria-label="Close">Close</button>
                </div>
                <div class="ldm-dialog-body">
                    <div class="ldm-fu-summary" id="ldmViewSummary"></div>
                    <div class="ldm-unverified-note" id="ldmViewAdditional" hidden></div>

                    <div class="ldm-fu-history">
                        <h4>FIELD VISITS (SEPARATE RECORDS)</h4>
                        <div id="ldmViewVisits"></div>
                    </div>

                    <div class="ldm-fu-history">
                        <h4>FOLLOW-UP HISTORY</h4>
                        <div class="ef-table-wrap">
                            <table class="ef-table ef-saas-table">
                                <thead><tr><th>Date</th><th>Outcome</th><th>Remarks</th><th>Next Date</th><th>Recorded By</th></tr></thead>
                                <tbody id="ldmViewFuRows"></tbody>
                            </table>
                        </div>
                    </div>

                    <div class="ldm-fu-history">
                        <h4>AUDIT HISTORY (FIELD CHANGES)</h4>
                        <div class="ef-table-wrap">
                            <table class="ef-table ef-saas-table">
                                <thead><tr><th>Field</th><th>Previous</th><th>Updated</th><th>Source</th><th>By / Date</th></tr></thead>
                                <tbody id="ldmViewAuditRows"></tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </dialog>

            <!-- DELETE / SAFE ARCHIVE LEAD CONFIRMATION DIALOG -->
            <dialog id="ldmDeleteDialog" class="ldm-dialog ldm-dialog-sm">
                <div class="cst-doc-preview-head ldm-dialog-head-danger">
                    <div>
                        <strong>DELETE OR ARCHIVE LEAD</strong>
                        <small>Leads with linked follow-ups, visits, reviews, or audit history are safely archived instead of destroyed.</small>
                    </div>
                    <button type="button" id="ldmDelCloseBtn" class="ldm-btn-dialog-close" aria-label="Close">Close</button>
                </div>
                <div class="ldm-dialog-body">
                    <div class="ldm-del-summary" id="ldmDelSummary"></div>
                    <div class="ldm-dialog-actions">
                        <button type="button" id="ldmDelCancelBtn" class="ldm-btn-secondary">Cancel</button>
                        <button type="button" id="ldmDelConfirmBtn" class="ldm-btn-danger">Confirm Delete / Archive</button>
                    </div>
                </div>
            </dialog>

            <!-- FOLLOW-UP MODAL (FROM REGISTER ACTION) -->
            <dialog id="ldmFollowupDialog" class="ldm-dialog">
                <div class="cst-doc-preview-head">
                    <div>
                        <strong id="ldmFuTitle">LEAD FOLLOW-UP</strong>
                        <small id="ldmFuSubtitle">Record actual contact outcome and observations</small>
                    </div>
                    <button type="button" id="ldmFuCloseBtn" class="ldm-btn-dialog-close" aria-label="Close Follow-up">Close</button>
                </div>
                <div class="ldm-dialog-body">
                    <div class="ldm-fu-summary" id="ldmFuLeadSummary"></div>
                    <div class="ldm-inline-actions ldm-source-actions">
                        <button type="button" id="ldmFuConvertBtn" class="ldm-btn-primary">Convert to Enquiry</button>
                    </div>
                    <div class="ldm-unverified-note" id="ldmFuAdditionalBox" hidden></div>

                    <form id="ldmFuForm" class="ldm-fu-form" novalidate>
                        <div class="ldm-grid-3">
                            <label class="ef-field">
                                <span>FOLLOW-UP DATE</span>
                                <input id="ldm_fu_date" type="date">
                            </label>
                            <label class="ef-field">
                                <span>NEXT FOLLOW-UP DATE</span>
                                <input id="ldm_fu_next_date" type="date">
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
                            <label class="ef-field ldm-span-2">
                                <span>REMARKS / ACTUAL OBSERVATIONS</span>
                                <textarea id="ldm_fu_remarks" rows="2" maxlength="4000" placeholder="Record what actually happened during the call/visit. Do not assume unverified info."></textarea>
                            </label>
                        </div>
                        <div class="ldm-fu-actions">
                            <label class="ldm-check-inline">
                                <input type="checkbox" id="ldm_fu_verify_info">
                                <span>Mark submitted Additional Information as independently verified</span>
                            </label>
                            <button type="submit" id="ldmFuSubmitBtn" class="ldm-btn-primary">Record Follow-up</button>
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
                                        <th>Next Date</th>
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
            followups: document.getElementById("ldmFollowupsView"),
            visits: document.getElementById("ldmVisitsView"),
            import: document.getElementById("ldmImportView"),
            status: document.getElementById("ldmStatusView"),
            duplicates: document.getElementById("ldmDuplicatesView")
        };

        let meta = { sources: [], outcomes: [], priorities: [], templateHeaders: EXPECTED_HEADERS };
        let leadsCache = [];
        let editingLeadId = null;
        let editingLeadInactiveSource = null;
        let pendingDeleteLead = null;
        let activeFuLeadId = null;
        let selectedVisitLead = null;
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

        const priorityDisplay = (code) => {
            if (!code) return "Unassigned";
            const match = (meta.priorities || []).find(p => p.priority_code === code);
            return match ? match.priority_label : "Unassigned";
        };

        const switchView = (name) => {
            const target = views[name] ? name : "register";
            Object.entries(views).forEach(([k, v]) => { if (v) v.hidden = k !== target; });
            root.querySelectorAll("[data-ldm-view]").forEach(btn => {
                btn.classList.toggle("active", btn.dataset.ldmView === target);
            });
            setMsg("");
            if (target === "register") loadLeads();
            if (target === "entry") loadMeta();
            if (target === "followups") { loadMeta(); loadFollowupsTab(); }
            if (target === "visits") loadAllVisits();
            if (target === "import") loadBatches();
            if (target === "status") loadStatusSummary();
            if (target === "duplicates") loadDuplicates();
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
            if (editingLeadInactiveSource && !activeSources.some(s => String(s.source_id) === String(editingLeadInactiveSource.source_id))) {
                sel.append(new Option(`${editingLeadInactiveSource.source_name} (${editingLeadInactiveSource.source_code} · Inactive)`, String(editingLeadInactiveSource.source_id)));
            }
            sel.value = prev;
            if (hint) {
                hint.textContent = activeSources.length
                    ? `${activeSources.length} active source${activeSources.length === 1 ? "" : "s"} loaded from MASTER → Lead Source Master.`
                    : "Create your first lead source using \"+ New Source\" or \"Source Master\" (MASTER → LSM-01).";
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
                    meta.priorities.forEach(p => priFilter.append(new Option(p.priority_label, p.priority_code)));
                }
            }

            ["ldm_fu_outcome", "ldm_tab_fu_outcome"].forEach(id => {
                const node = document.getElementById(id);
                if (!node) return;
                node.replaceChildren();
                node.append(new Option("Select outcome (optional)", ""));
                (meta.outcomes || []).forEach(o => node.append(new Option(o, o)));
            });

            ["ldm_fu_priority", "ldm_tab_fu_priority"].forEach(id => {
                const node = document.getElementById(id);
                if (!node) return;
                node.replaceChildren();
                node.append(new Option("Unassigned (pending classification)", ""));
                if (hasFinalizedPriorities) {
                    meta.priorities.forEach(p => node.append(new Option(p.priority_label, p.priority_code)));
                }
                node.disabled = !hasFinalizedPriorities;
            });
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
            document.getElementById("ldmEntryTitle").textContent = "EDIT LEAD (AUDITED)";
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

        const openViewLeadDialog = async (leadId) => {
            try {
                const res = await api(`/api/leads/${leadId}`);
                if (!res?.success) return;
                const l = res.lead;
                document.getElementById("ldmViewTitle").textContent = `${l.lead_code} · ${l.company_name || l.contact_person_name || "LEAD"}`;
                document.getElementById("ldmViewSubtitle").textContent = `Status: ${l.is_archived ? "Archived" : l.verification_status} · Source: ${l.source_name || l.lead_source || "—"}`;
                const sum = document.getElementById("ldmViewSummary");
                sum.replaceChildren(
                    el("div", "", `Lead ID: ${l.lead_code || "—"}`),
                    el("div", "", `Lead Source: ${l.source_name || l.lead_source || "—"}`),
                    el("div", "", `Company: ${l.company_name || "—"}`),
                    el("div", "", `Contact Person: ${l.contact_person_name || "—"}`),
                    el("div", "", `Contact Number: ${l.contact_number || "—"}`),
                    el("div", "", `Address: ${l.address || "—"}`),
                    el("div", "", `Priority: ${priorityDisplay(l.priority_code)}`)
                );
                const addBox = document.getElementById("ldmViewAdditional");
                if (l.additional_info) {
                    addBox.hidden = false;
                    addBox.replaceChildren(
                        el("strong", "", l.additional_info_verified ? "ADDITIONAL INFO (VERIFIED)" : "ADDITIONAL INFO (UNVERIFIED)"),
                        el("p", "", l.additional_info)
                    );
                } else {
                    addBox.hidden = true;
                }

                // Field Visits
                const visBox = document.getElementById("ldmViewVisits");
                visBox.replaceChildren();
                const visits = res.visits || [];
                if (!visits.length) {
                    visBox.append(el("div", "ldm-empty-cell", "No field visits recorded yet."));
                } else {
                    visits.forEach(v => visBox.append(renderVisitCard(v)));
                }

                // Follow-ups
                const fuBody = document.getElementById("ldmViewFuRows");
                fuBody.replaceChildren();
                const fus = res.followups || [];
                if (!fus.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No follow-ups recorded yet.");
                    td.colSpan = 5; tr.append(td); fuBody.append(tr);
                } else {
                    fus.forEach(f => {
                        const tr = document.createElement("tr");
                        tr.append(
                            el("td", "ldm-mono", f.followup_date || "—"),
                            el("td", "", f.outcome || "—"),
                            el("td", "", f.remarks || "—"),
                            el("td", "ldm-mono", f.next_followup_date || "—"),
                            el("td", "", f.recorded_by || "—")
                        );
                        fuBody.append(tr);
                    });
                }

                // Audit Log
                const aBody = document.getElementById("ldmViewAuditRows");
                aBody.replaceChildren();
                const logs = res.auditLog || [];
                if (!logs.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No field edits recorded.");
                    td.colSpan = 5; tr.append(td); aBody.append(tr);
                } else {
                    logs.forEach(a => {
                        const tr = document.createElement("tr");
                        tr.append(
                            el("td", "ldm-strong", a.field_name || "—"),
                            el("td", "", a.previous_value || "—"),
                            el("td", "", a.updated_value || "—"),
                            el("td", "", a.change_source || "—"),
                            el("td", "ldm-audit-cell", `${a.modified_by || "—"}\n${fmtDateTime(a.modified_at)}`)
                        );
                        aBody.append(tr);
                    });
                }

                const dlg = document.getElementById("ldmViewDialog");
                if (dlg && typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
            } catch (err) {
                setMsg(err.message || "Unable to load lead details.", "error");
            }
        };

        const openDeleteLeadDialog = (lead) => {
            pendingDeleteLead = lead;
            const sum = document.getElementById("ldmDelSummary");
            const hasHistory = (Number(lead.followup_count) || 0) > 0 || (Number(lead.visit_count) || 0) > 0;
            sum.replaceChildren(
                el("div", "", `Lead ID: ${lead.lead_code || "—"}`),
                el("div", "", `Company Name: ${lead.company_name || "—"}`),
                el("div", "", `Contact Person: ${lead.contact_person_name || "—"}`),
                el("div", "", `Lead Source: ${lead.source_name || lead.lead_source || "—"}`),
                el("div", "ldm-del-note", hasHistory
                    ? "Note: This lead has linked follow-up/visit history, so it will be SAFELY ARCHIVED (not destroyed)."
                    : "Note: If no linked history exists, this lead will be deleted; otherwise it will be safely archived.")
            );
            const dlg = document.getElementById("ldmDeleteDialog");
            if (dlg && typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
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
                document.getElementById("ldmKpiArchived").textContent = String(s.archived_count ?? 0);
                document.getElementById("ldmDupBadge").textContent = String(s.duplicate_hold_count ?? 0);
                document.getElementById("ldmTotalPill").textContent = `${leadsCache.length} Lead${leadsCache.length === 1 ? "" : "s"}`;

                const tbody = document.getElementById("ldmRegisterRows");
                tbody.replaceChildren();
                if (!leadsCache.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No leads found. Click + NEW LEAD or use Excel / CSV Import to add leads.");
                    td.colSpan = 10;
                    tr.append(td);
                    tbody.append(tr);
                    return;
                }
                for (const l of leadsCache) {
                    const tr = document.createElement("tr");
                    if (l.is_archived) tr.classList.add("ldm-row-archived");
                    tr.append(el("td", "ldm-mono", l.lead_code));
                    tr.append(el("td", "", l.source_name || l.lead_source_display || l.lead_source || "—"));
                    tr.append(el("td", "ldm-strong", l.company_name || "—"));
                    tr.append(el("td", "", l.contact_person_name || "—"));
                    tr.append(el("td", "ldm-mono", l.contact_number || "—"));
                    tr.append(el("td", "ldm-addr-cell", l.address || "—"));
                    const stText = l.is_archived ? "Archived" : (l.verification_status || "Unverified");
                    const stTd = document.createElement("td");
                    stTd.append(el("span", `ef-status-badge ${statusClass(stText)}`, stText));
                    tr.append(stTd);
                    tr.append(el("td", "ldm-muted-cell", priorityDisplay(l.priority_code)));
                    const fuTd = document.createElement("td", "ldm-fu-cell");
                    const fuParts = [];
                    if (l.latest_outcome) fuParts.push(`${l.latest_outcome}${l.followup_count ? ` (${l.followup_count})` : ""}`);
                    if (Number(l.visit_count) > 0) fuParts.push(`${l.visit_count} visit${Number(l.visit_count) === 1 ? "" : "s"}`);
                    fuTd.textContent = fuParts.length ? fuParts.join(" · ") : "No follow-up yet";
                    tr.append(fuTd);

                    // Compact icon actions with native hover tooltips; kept in one non-wrapping row.
                    const actTd = document.createElement("td");
                    actTd.className = "ldm-act-cell ldm-act-6";
                    const makeIconAction = (iconKey, title, cls, handler, disabled = false) => {
                        const button = el("button", `ldm-act-btn ldm-icon-action ${cls}`);
                        button.type = "button";
                        button.title = title;
                        button.setAttribute("aria-label", title);
                        button.innerHTML = ic(iconKey);
                        button.disabled = disabled;
                        button.onclick = handler;
                        return button;
                    };
                    const viewBtn = makeIconAction("eye", "View Lead", "is-view", () => openViewLeadDialog(l.lead_id));
                    const edBtn = makeIconAction("edit", "Edit Lead", "is-edit", () => openEditLead(l));
                    const fuBtn = makeIconAction("phone", "Log Follow-up", "is-followup", () => openFollowupModal(l.lead_id));
                    const visBtn = makeIconAction("mapPin", "Record Field Visit", "is-visit", async () => {
                        switchView("visits");
                        await selectLeadForVisit(l.lead_id);
                    });
                    const delBtn = makeIconAction("trash", l.is_archived ? "Archived Lead" : "Delete / Archive Lead", "is-delete", () => openDeleteLeadDialog(l), Boolean(l.is_archived));
                    const convertBtn = makeIconAction("doc", "Convert to Enquiry", "is-convert", () => {
                        if (typeof onConvertToEnquiry === "function") onConvertToEnquiry(l);
                    }, Boolean(l.is_archived) || ["Merged", "Duplicate Hold", "Duplicate Rejected"].includes(l.verification_status));
                    actTd.append(viewBtn, edBtn, fuBtn, visBtn, convertBtn, delBtn);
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
                document.getElementById("ldm_fu_next_date").value = "";
                document.getElementById("ldm_fu_outcome").value = "";
                document.getElementById("ldm_fu_remarks").value = "";
                document.getElementById("ldm_fu_priority").value = l.priority_code || "";
                document.getElementById("ldm_fu_verify_info").checked = Boolean(l.additional_info_verified);

                const convertBtn = document.getElementById("ldmFuConvertBtn");
                if (convertBtn) {
                    convertBtn.disabled = Boolean(l.is_archived) || ["Merged", "Duplicate Hold", "Duplicate Rejected"].includes(l.verification_status);
                    convertBtn.onclick = () => {
                        if (!convertBtn.disabled && typeof onConvertToEnquiry === "function") onConvertToEnquiry(l);
                    };
                }

                const histBody = document.getElementById("ldmFuHistoryRows");
                histBody.replaceChildren();
                const list = res.followups || [];
                if (!list.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No follow-up recorded yet.");
                    td.colSpan = 7;
                    tr.append(td);
                    histBody.append(tr);
                } else {
                    for (const f of list) {
                        const tr = document.createElement("tr");
                        tr.append(
                            el("td", "ldm-mono", f.followup_date || "—"),
                            el("td", "", f.outcome || "—"),
                            el("td", "", f.remarks || "—"),
                            el("td", "ldm-mono", f.next_followup_date || "—"),
                            el("td", "ldm-muted-cell", priorityDisplay(f.assigned_priority)),
                            el("td", "", f.recorded_by || "—"),
                            el("td", "ldm-mono", fmtDateTime(f.created_at))
                        );
                        histBody.append(tr);
                    }
                }
                const dlg = document.getElementById("ldmFollowupDialog");
                if (dlg && typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
            } catch (err) {
                setMsg(err.message || "Unable to open lead follow-up.", "error");
            }
        };

        // VIEW 3: DEDICATED LEAD FOLLOW-UP TAB
        const loadFollowupsTab = async () => {
            document.getElementById("ldm_tab_fu_date").value = new Date().toISOString().slice(0, 10);
            try {
                const [lRes, fRes] = await Promise.all([api("/api/leads"), api("/api/leads/followups")]);
                const sel = document.getElementById("ldm_tab_fu_lead");
                if (sel && lRes?.success) {
                    const prev = sel.value;
                    sel.replaceChildren(new Option("Select Lead from Register", ""));
                    (lRes.leads || []).forEach(l => {
                        sel.append(new Option(`${l.lead_code} · ${l.company_name || l.contact_person_name || "Lead"}`, String(l.lead_id)));
                    });
                    sel.value = prev;
                }
                const list = fRes?.followups || [];
                document.getElementById("ldmFuRegPill").textContent = `${list.length} Entr${list.length === 1 ? "y" : "ies"}`;
                const tbody = document.getElementById("ldmFuRegRows");
                tbody.replaceChildren();
                if (!list.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No lead follow-ups recorded yet.");
                    td.colSpan = 8; tr.append(td); tbody.append(tr); return;
                }
                list.forEach(f => {
                    const tr = document.createElement("tr");
                    const convertTd = el("td", "ldm-act-cell");
                    const convertBtn = el("button", "ldm-act-btn is-view", "Convert to Enquiry");
                    convertBtn.type = "button";
                    convertBtn.title = "Convert this Lead to an Enquiry";
                    convertBtn.onclick = async () => {
                        try {
                            const leadRes = await api(`/api/leads/${f.lead_id}`);
                            if (leadRes?.success && typeof onConvertToEnquiry === "function") onConvertToEnquiry(leadRes.lead);
                        } catch (err) {
                            setMsg(err.message || "Unable to open this Lead for Enquiry conversion.", "error");
                        }
                    };
                    convertTd.append(convertBtn);
                    tr.append(
                        el("td", "ldm-mono", f.lead_code || `#${f.lead_id}`),
                        el("td", "ldm-strong", f.company_name || f.contact_person_name || "—"),
                        el("td", "ldm-mono", f.followup_date || "—"),
                        el("td", "", f.outcome || "—"),
                        el("td", "", f.remarks || "—"),
                        el("td", "ldm-mono", f.next_followup_date || "—"),
                        el("td", "ldm-audit-cell", `${f.recorded_by || "—"}\n${fmtDateTime(f.created_at)}`),
                        convertTd
                    );
                    tbody.append(tr);
                });
            } catch (err) {
                setMsg(err.message || "Failed to load Lead Follow-up register.", "error");
            }
        };

        // VIEW 4: FIELD VISIT & AUDITED CORRECTION HELPERS
        function renderVisitCard(v) {
            const card = el("div", "ldm-visit-card");
            const head = el("div", "ldm-dup-head");
            head.append(
                el("strong", "", `${v.visit_code} · ${v.visit_date || "—"}`),
                el("span", "ef-status-badge is-open", v.info_reliability || "Not Marked")
            );
            const metaLine = el("div", "ldm-visit-meta",
                `Visited By: ${v.visited_by || "—"} · Person Met: ${v.person_met || "—"}${v.designation ? " (" + v.designation + ")" : ""} · Recorded: ${fmtDateTime(v.created_at)}`
            );
            const kv = el("div", "ldm-visit-kv");
            const pairs = [
                ["Nature of Business", v.nature_of_business],
                ["Industry / Sector", v.industry_sector],
                ["Main Products", v.main_products],
                ["Transport Requirement", v.transport_requirement],
                ["Existing Arrangement", v.existing_transport_arrangement],
                ["Current Problems", v.current_transport_problems],
                ["Business Expectation", v.business_expectation],
                ["Discussion Details", v.discussion_details],
                ["Remarks", v.remarks]
            ].filter(([, val]) => String(val || "").trim() !== "");
            pairs.forEach(([lbl, val]) => {
                const box = el("div", "ldm-visit-kv-item");
                box.append(el("span", "", lbl), el("strong", "", val));
                kv.append(box);
            });
            card.append(head, metaLine);
            if (pairs.length) card.append(kv);

            const routes = Array.isArray(v.routes) ? v.routes : [];
            if (routes.length) {
                const wrap = el("div", "ef-table-wrap");
                const tbl = el("table", "ef-table ef-saas-table");
                const thead = document.createElement("thead");
                const hr = document.createElement("tr");
                ["Pickup", "Delivery", "Frequency", "Approx Load", "Vehicle", "Reliability"].forEach(h => hr.append(el("th", "", h)));
                thead.append(hr);
                const tbody = document.createElement("tbody");
                routes.forEach(rt => {
                    const tr = document.createElement("tr");
                    tr.append(
                        el("td", "", rt.pickup_location || "—"),
                        el("td", "", rt.delivery_location || "—"),
                        el("td", "", rt.frequency || "—"),
                        el("td", "", rt.approx_load || "—"),
                        el("td", "", rt.vehicle_requirement || "—"),
                        el("td", "", rt.reliability || "—")
                    );
                    tbody.append(tr);
                });
                tbl.append(thead, tbody);
                wrap.append(tbl);
                card.append(wrap);
            }
            return card;
        }

        function addRouteRow(data = {}) {
            const tbody = document.getElementById("ldmRouteRows");
            if (!tbody) return;
            const tr = document.createElement("tr");
            const rtKey = tbody.children.length + "_" + Date.now().toString(36);
            const makeInp = (cls, ph, val) => {
                const td = document.createElement("td");
                const inp = document.createElement("input");
                inp.type = "text";
                const cKey = String(cls || "field").replace(/[^a-zA-Z0-9_-]/g, "_");
                inp.id = `ldmRt_${cKey}_${rtKey}`;
                inp.name = `ldm_rt_${cKey}_${rtKey}`;
                inp.autocomplete = "off";
                inp.className = cls;
                inp.placeholder = ph;
                inp.value = val || "";
                td.append(inp);
                return td;
            };
            const relTd = document.createElement("td");
            const relSel = document.createElement("select");
            relSel.id = `ldmRtRel_${rtKey}`;
            relSel.name = `ldm_rt_rel_${rtKey}`;
            relSel.autocomplete = "off";
            relSel.className = "ldm-rt-rel";
            relSel.append(
                new Option("—", ""),
                new Option("Confirmed", "Confirmed"),
                new Option("Approximate", "Approximate"),
                new Option("Unconfirmed", "Unconfirmed")
            );
            relSel.value = data.reliability || "";
            relTd.append(relSel);

            const rmTd = document.createElement("td");
            const rmBtn = el("button", "ldm-act-btn is-delete", "Remove");
            rmBtn.type = "button";
            rmBtn.onclick = () => tr.remove();
            rmTd.append(rmBtn);

            tr.append(
                makeInp("ldm-rt-pickup", "e.g. Pune", data.pickup_location),
                makeInp("ldm-rt-delivery", "e.g. Ahmedabad", data.delivery_location),
                makeInp("ldm-rt-freq", "e.g. Weekly", data.frequency),
                makeInp("ldm-rt-load", "e.g. 15 MT", data.approx_load),
                makeInp("ldm-rt-veh", "e.g. 20ft Container", data.vehicle_requirement),
                relTd,
                rmTd
            );
            tbody.append(tr);
        }

        function clearVisitForm() {
            document.getElementById("ldm_v_date").value = new Date().toISOString().slice(0, 10);
            ["ldm_v_by", "ldm_v_person", "ldm_v_desig", "ldm_v_nature", "ldm_v_sector", "ldm_v_products", "ldm_v_req", "ldm_v_existing", "ldm_v_problems", "ldm_v_expect", "ldm_v_discussion", "ldm_v_remarks"].forEach(id => {
                const n = document.getElementById(id);
                if (n) n.value = "";
            });
            document.getElementById("ldm_v_reliability").value = "";
            const rBody = document.getElementById("ldmRouteRows");
            if (rBody) rBody.replaceChildren();
            addRouteRow();
        }

        const selectLeadForVisit = async (leadId) => {
            try {
                const res = await api(`/api/leads/${leadId}`);
                if (!res?.success) return;
                const l = res.lead;
                selectedVisitLead = l;
                document.getElementById("ldmVisitSearchResults").replaceChildren();
                document.getElementById("ldmVisitClearSelBtn").hidden = false;
                document.getElementById("ldmVisitWorkspace").hidden = false;
                document.getElementById("ldmVisLeadHeading").textContent = `${l.lead_code} · ${l.company_name || l.contact_person_name || "LEAD"}`;
                const sum = document.getElementById("ldmVisLeadSummary");
                sum.replaceChildren(
                    el("div", "", `Lead ID: ${l.lead_code || "—"}`),
                    el("div", "", `Lead Source: ${l.source_name || l.lead_source || "—"}`),
                    el("div", "", `Company: ${l.company_name || "—"}`),
                    el("div", "", `Contact Person: ${l.contact_person_name || "—"}`),
                    el("div", "", `Contact Number: ${l.contact_number || "—"}`),
                    el("div", "", `Address: ${l.address || "—"}`)
                );
                document.getElementById("ldm_vc_company").value = l.company_name || "";
                document.getElementById("ldm_vc_contact").value = l.contact_person_name || "";
                document.getElementById("ldm_vc_phone").value = l.contact_number || "";
                document.getElementById("ldm_vc_address").value = l.address || "";
                document.getElementById("ldmVisCorrectionForm").hidden = true;

                // Previous Visits
                const visits = res.visits || [];
                document.getElementById("ldmVisCountPill").textContent = `${visits.length} Visit${visits.length === 1 ? "" : "s"}`;
                const vList = document.getElementById("ldmVisHistoryList");
                vList.replaceChildren();
                if (!visits.length) vList.append(el("div", "ldm-empty-cell", "No field visits recorded yet for this lead."));
                else visits.forEach(v => vList.append(renderVisitCard(v)));

                // Audit Log
                const logs = res.auditLog || [];
                document.getElementById("ldmAuditCountPill").textContent = `${logs.length} Change${logs.length === 1 ? "" : "s"}`;
                const aBody = document.getElementById("ldmAuditRows");
                aBody.replaceChildren();
                if (!logs.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No audited corrections recorded for this lead yet.");
                    td.colSpan = 6; tr.append(td); aBody.append(tr);
                } else {
                    logs.forEach(a => {
                        const tr = document.createElement("tr");
                        tr.append(
                            el("td", "ldm-strong", a.field_name || "—"),
                            el("td", "", a.previous_value || "—"),
                            el("td", "", a.updated_value || "—"),
                            el("td", "", a.change_source || "—"),
                            el("td", "", a.modified_by || "—"),
                            el("td", "ldm-mono", fmtDateTime(a.modified_at))
                        );
                        aBody.append(tr);
                    });
                }

                clearVisitForm();
            } catch (err) {
                setMsg(err.message || "Unable to fetch lead details.", "error");
            }
        };

        const runVisitSearch = async () => {
            const q = document.getElementById("ldmVisitSearchInput")?.value?.trim() || "";
            const box = document.getElementById("ldmVisitSearchResults");
            box.replaceChildren();
            try {
                const res = await api(`/api/leads/search${q ? "?q=" + encodeURIComponent(q) : ""}`);
                const matches = res?.leads || [];
                if (!matches.length) {
                    box.append(el("div", "ldm-empty-cell", "No matching leads found."));
                    return;
                }
                matches.slice(0, 10).forEach(l => {
                    const row = el("button", "ldm-search-hit");
                    row.type = "button";
                    row.append(
                        el("strong", "", `${l.lead_code} · ${l.company_name || "(No Company Name)"}`),
                        el("small", "", `${l.contact_person_name || "—"} · ${l.contact_number || "—"} · ${l.address || "—"}`)
                    );
                    row.onclick = () => selectLeadForVisit(l.lead_id);
                    box.append(row);
                });
            } catch (err) {
                setMsg(err.message || "Lead search failed.", "error");
            }
        };

        const loadAllVisits = async () => {
            try {
                const res = await api("/api/leads/field-visits");
                const list = res?.visits || [];
                const tbody = document.getElementById("ldmAllVisitsRows");
                tbody.replaceChildren();
                if (!list.length) {
                    const tr = document.createElement("tr");
                    const td = el("td", "ldm-empty-cell", "No field visits recorded yet.");
                    td.colSpan = 8; tr.append(td); tbody.append(tr); return;
                }
                list.forEach(v => {
                    const tr = document.createElement("tr");
                    tr.append(
                        el("td", "ldm-mono", v.visit_code || "—"),
                        el("td", "ldm-mono", v.lead_code || "—"),
                        el("td", "ldm-strong", v.company_name || "—"),
                        el("td", "ldm-mono", v.visit_date || "—"),
                        el("td", "", v.person_met || "—"),
                        el("td", "ldm-mono", String(v.route_count ?? (v.routes?.length || 0))),
                        el("td", "", v.info_reliability || "—"),
                        el("td", "", v.visited_by || "—")
                    );
                    tbody.append(tr);
                });
            } catch (err) {
                setMsg(err.message || "Failed to load field visits.", "error");
            }
        };

        const loadStatusSummary = async () => {
            try {
                const res = await api("/api/leads");
                const s = res?.summary || {};
                const grid = document.getElementById("ldmStatusGrid");
                grid.replaceChildren();
                const cards = [
                    ["Unverified Leads", s.unverified_count ?? 0, "is-open", "Initial captured leads awaiting follow-up verification."],
                    ["Verified Leads", s.verified_count ?? 0, "is-ok", "Leads verified through actual follow-up observations."],
                    ["Duplicate Hold", s.duplicate_hold_count ?? 0, "is-warn", "Held in Duplicate Review queue (never auto-deleted)."],
                    ["Merged / Rejected", s.closed_duplicate_count ?? 0, "is-muted", "Resolved duplicates kept for audit trail."],
                    ["Archived Leads", s.archived_count ?? 0, "is-muted", "Leads with history safely archived instead of deleted."]
                ];
                cards.forEach(([title, count, cls, desc]) => {
                    const c = el("div", `ldm-kpi ${cls} ldm-status-card`);
                    c.append(el("span", "", title), el("strong", "", String(count)), el("small", "", desc));
                    grid.append(c);
                });
            } catch (err) {
                setMsg(err.message || "Unable to load status summary.", "error");
            }
        };

        const downloadTemplate = async (ext) => {
            try {
                const res = await (window.erpPreviewDemo?.fetch || window.fetch)(`/api/leads/template.${ext}`, {
                    credentials: "same-origin",
                    cache: "no-store"
                });
                if (!res.ok) {
                    let errMsg = "Template download failed.";
                    try {
                        const errData = await res.json();
                        if (errData && errData.message) errMsg = errData.message;
                    } catch {}
                    throw new Error(errMsg);
                }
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
                parsedImportRows = prev.filter(p => p.status !== "empty" && p.status !== "invalid");
                importSourceMeta = sourceMeta;

                const readyCount = prev.filter(p => p.status === "ready").length;
                const dupCount = prev.filter(p => p.status === "duplicate_hold").length;
                const invalidCount = prev.filter(p => p.status === "invalid").length;
                const emptyCount = prev.filter(p => p.status === "empty").length;
                document.getElementById("ldmPreviewSummary").textContent =
                    `Total: ${prev.length} · Ready (Unique): ${readyCount} · Duplicate Hold: ${dupCount} · Invalid (Errors): ${invalidCount} · Empty: ${emptyCount}`;

                const commitBtn = document.getElementById("ldmCommitImportBtn");
                if (commitBtn) commitBtn.disabled = parsedImportRows.length === 0;

                const tbody = document.getElementById("ldmPreviewRows");
                tbody.replaceChildren();
                for (const p of prev) {
                    const tr = document.createElement("tr");
                    if (p.status === "invalid") tr.classList.add("ldm-row-invalid");
                    tr.append(el("td", "ldm-mono", String(p.rowNo)));
                    const badgeTd = document.createElement("td");
                    let label = "READY", cls = "is-active";
                    if (p.status === "duplicate_hold") { label = "DUPLICATE HOLD"; cls = "is-pending"; }
                    else if (p.status === "invalid") { label = "INVALID"; cls = "is-blocked"; }
                    else if (p.status === "empty") { label = "EMPTY"; cls = "is-inactive"; }
                    badgeTd.append(el("span", `ef-status-badge ${cls}`, label));
                    tr.append(badgeTd);
                    tr.append(el("td", "", p.lead_source || "—"));
                    tr.append(el("td", "ldm-strong", p.company_name || "—"));
                    tr.append(el("td", "", p.contact_person_name || "—"));
                    tr.append(el("td", "ldm-mono", p.contact_number || "—"));
                    tr.append(el("td", "ldm-addr-cell", p.address || "—"));
                    const msgs = [];
                    if (Array.isArray(p.errors) && p.errors.length) msgs.push("ERROR: " + p.errors.join("; "));
                    if (Array.isArray(p.warnings) && p.warnings.length) msgs.push("WARN: " + p.warnings.join("; "));
                    if (p.duplicateReason) msgs.push(p.duplicateReason);
                    if (!msgs.length && p.reason) msgs.push(p.reason);
                    tr.append(el("td", p.status === "invalid" ? "ldm-err-text" : "", msgs.join(" | ") || "—"));
                    tbody.append(tr);
                }
                document.getElementById("ldmPreviewCard").hidden = false;
                if (invalidCount > 0) {
                    setMsg(`${invalidCount} row(s) have validation errors and will NOT be imported until corrected.`, "warn");
                }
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
                    td.colSpan = 8; tr.append(td); tbody.append(tr); return;
                }
                for (const b of list) {
                    const tr = document.createElement("tr");
                    tr.append(
                        el("td", "ldm-mono", `#${b.batch_id}`),
                        el("td", "", `${b.file_name || "Upload"} (${b.entry_method === "excel_paste" ? "Paste" : "File"})`),
                        el("td", "ldm-mono", String(b.total_rows ?? 0)),
                        el("td", "ldm-mono", String(b.inserted_count ?? 0)),
                        el("td", "ldm-mono", String(b.duplicate_hold_count ?? 0)),
                        el("td", "ldm-mono", String(b.error_count ?? 0)),
                        el("td", "", b.uploaded_by || "—"),
                        el("td", "ldm-mono", fmtDateTime(b.uploaded_at))
                    );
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
                        remInp.id = "ldmDupRem_" + String(r.review_id);
                        remInp.name = "ldm_dup_remark_" + String(r.review_id);
                        remInp.autocomplete = "off";
                        remInp.placeholder = "Checker remark (required for Approve Unique / Reject Duplicate)";
                        const resolve = (btn, action) => withButtonLock(btn, "Saving...", async () => {
                            try {
                                const out = await api(`/api/leads/duplicates/${r.review_id}/resolve`, { action, remark: remInp.value.trim() });
                                if (out?.success) {
                                    setMsg(`Review #${r.review_id} resolved as ${out.review.review_status}.`, "info");
                                    loadDuplicates();
                                }
                            } catch (err) {
                                setMsg(err.message || "Unable to resolve duplicate review.", "error");
                            }
                        });
                        const bUnique = el("button", "ldm-btn-primary", "Approve as Unique");
                        bUnique.type = "button";
                        bUnique.onclick = () => resolve(bUnique, "approve_unique");
                        const bMerge = el("button", "ldm-btn-secondary", "Merge into Existing");
                        bMerge.type = "button";
                        bMerge.onclick = () => resolve(bMerge, "merge");
                        const bRej = el("button", "ldm-btn-danger-outline", "Reject Duplicate");
                        bRej.type = "button";
                        bRej.onclick = () => resolve(bRej, "reject_duplicate");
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

        // Wire Buttons & Listeners
        document.getElementById("ldmTcodeJump").onclick = () => window.erpTcodeRouter?.openPalette();
        document.getElementById("ldmCloseModule").onclick = () => {
            if (typeof onClose === "function") onClose();
            else window.erpWindowManager?.close("LDM-01");
        };
        document.getElementById("ldmOpenMasterSourcesBtn").onclick = () => {
            if (window.erpForms?.openLeadSourceMaster) window.erpForms.openLeadSourceMaster();
            else if (window.erpLeadSourceMaster) window.erpLeadSourceMaster({ api, cid, status });
        };
        document.getElementById("ldmNewTopBtn").onclick = () => { clearEntryForm(); switchView("entry"); };
        document.getElementById("ldmEntryBackBtn").onclick = () => switchView("register");
        document.getElementById("ldmEntryResetBtn").onclick = clearEntryForm;
        document.getElementById("ldmRefreshBtn").onclick = () => withButtonLock(document.getElementById("ldmRefreshBtn"), "Loading...", loadLeads);
        document.getElementById("ldmGoImportBtn").onclick = () => switchView("import");
        document.getElementById("ldmDupRefreshBtn").onclick = () => withButtonLock(document.getElementById("ldmDupRefreshBtn"), "Loading...", loadDuplicates);
        document.getElementById("ldmStatusRefreshBtn").onclick = () => withButtonLock(document.getElementById("ldmStatusRefreshBtn"), "Loading...", loadStatusSummary);
        document.getElementById("ldmTabFuRefreshBtn").onclick = () => withButtonLock(document.getElementById("ldmTabFuRefreshBtn"), "Loading...", loadFollowupsTab);
        document.getElementById("ldmAllVisitsRefreshBtn").onclick = () => withButtonLock(document.getElementById("ldmAllVisitsRefreshBtn"), "Loading...", loadAllVisits);
        document.getElementById("ldmDownloadXlsBtn").onclick = () => downloadTemplate("xls");
        document.getElementById("ldmDownloadCsvBtn").onclick = () => downloadTemplate("csv");
        document.getElementById("ldmFuCloseBtn").onclick = () => document.getElementById("ldmFollowupDialog")?.close();
        document.getElementById("ldmViewCloseBtn").onclick = () => document.getElementById("ldmViewDialog")?.close();

        // Field Visit controls
        document.getElementById("ldmVisitSearchBtn").onclick = () => withButtonLock(document.getElementById("ldmVisitSearchBtn"), "Searching...", runVisitSearch);
        document.getElementById("ldmVisitSearchInput").addEventListener("keydown", e => {
            if (e.key === "Enter") { e.preventDefault(); runVisitSearch(); }
        });
        document.getElementById("ldmVisitClearSelBtn").onclick = () => {
            selectedVisitLead = null;
            document.getElementById("ldmVisitWorkspace").hidden = true;
            document.getElementById("ldmVisitClearSelBtn").hidden = true;
            document.getElementById("ldmVisitSearchInput").focus();
        };
        document.getElementById("ldmVisToggleEditBtn").onclick = () => {
            const f = document.getElementById("ldmVisCorrectionForm");
            f.hidden = !f.hidden;
        };
        document.getElementById("ldmVisCorrCancelBtn").onclick = () => {
            document.getElementById("ldmVisCorrectionForm").hidden = true;
        };
        document.getElementById("ldmAddRouteBtn").onclick = () => addRouteRow();
        document.getElementById("ldmVisitResetBtn").onclick = clearVisitForm;

        document.getElementById("ldmVisCorrectionForm").addEventListener("submit", (e) => {
            e.preventDefault();
            if (!selectedVisitLead) return;
            const btn = document.getElementById("ldmVisCorrSaveBtn");
            withButtonLock(btn, "Saving...", async () => {
                try {
                    const res = await api("/api/leads/save", {
                        lead_id: selectedVisitLead.lead_id,
                        source_id: selectedVisitLead.source_id || null,
                        company_name: document.getElementById("ldm_vc_company").value.trim(),
                        contact_person_name: document.getElementById("ldm_vc_contact").value.trim(),
                        contact_number: document.getElementById("ldm_vc_phone").value.trim(),
                        address: document.getElementById("ldm_vc_address").value.trim(),
                        additional_info: selectedVisitLead.additional_info || "",
                        change_source: "Field Visit Correction"
                    });
                    if (!res?.success) return;
                    setMsg(`Lead ${res.lead.lead_code} updated with audit history recorded.`, "info");
                    await selectLeadForVisit(selectedVisitLead.lead_id);
                } catch (err) {
                    setMsg(err.message || "Unable to save audited correction.", "error");
                }
            });
        });

        document.getElementById("ldmVisitForm").addEventListener("submit", (e) => {
            e.preventDefault();
            if (!selectedVisitLead) return;
            const btn = document.getElementById("ldmVisitSaveBtn");
            const routes = Array.from(document.querySelectorAll("#ldmRouteRows tr")).map(tr => ({
                pickup_location: tr.querySelector(".ldm-rt-pickup")?.value.trim() || "",
                delivery_location: tr.querySelector(".ldm-rt-delivery")?.value.trim() || "",
                frequency: tr.querySelector(".ldm-rt-freq")?.value.trim() || "",
                approx_load: tr.querySelector(".ldm-rt-load")?.value.trim() || "",
                vehicle_requirement: tr.querySelector(".ldm-rt-veh")?.value.trim() || "",
                reliability: tr.querySelector(".ldm-rt-rel")?.value || ""
            })).filter(r => r.pickup_location || r.delivery_location || r.frequency || r.approx_load || r.vehicle_requirement);

            const hasVague = routes.some(r => VAGUE_ROUTE_RE.test(r.pickup_location) || VAGUE_ROUTE_RE.test(r.delivery_location));
            if (hasVague) {
                setMsg("Avoid vague 'All India' routes — enter specific Pickup and Delivery locations (or leave blank if unknown).", "error");
                return;
            }

            withButtonLock(btn, "Saving...", async () => {
                try {
                    const res = await api(`/api/leads/${selectedVisitLead.lead_id}/field-visits`, {
                        visit_date: document.getElementById("ldm_v_date").value,
                        visited_by: document.getElementById("ldm_v_by").value.trim(),
                        info_reliability: document.getElementById("ldm_v_reliability").value,
                        person_met: document.getElementById("ldm_v_person").value.trim(),
                        designation: document.getElementById("ldm_v_desig").value.trim(),
                        nature_of_business: document.getElementById("ldm_v_nature").value.trim(),
                        industry_sector: document.getElementById("ldm_v_sector").value.trim(),
                        main_products: document.getElementById("ldm_v_products").value.trim(),
                        transport_requirement: document.getElementById("ldm_v_req").value.trim(),
                        existing_transport_arrangement: document.getElementById("ldm_v_existing").value.trim(),
                        current_transport_problems: document.getElementById("ldm_v_problems").value.trim(),
                        business_expectation: document.getElementById("ldm_v_expect").value.trim(),
                        discussion_details: document.getElementById("ldm_v_discussion").value.trim(),
                        remarks: document.getElementById("ldm_v_remarks").value.trim(),
                        routes
                    });
                    if (!res?.success) return;
                    setMsg(`Field Visit ${res.visit.visit_code} saved separately for ${selectedVisitLead.lead_code}.`, "info");
                    await selectLeadForVisit(selectedVisitLead.lead_id);
                    await loadAllVisits();
                } catch (err) {
                    setMsg(err.message || "Unable to save field visit.", "error");
                }
            });
        });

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
        document.getElementById("ldmQuickSourceForm").addEventListener("submit", (e) => {
            e.preventDefault();
            const btn = document.getElementById("ldmQuickSrcSubmitBtn");
            withButtonLock(btn, "Saving...", async () => {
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
        });

        // Delete / Safe Archive Lead confirmation modal
        const delDlg = document.getElementById("ldmDeleteDialog");
        document.getElementById("ldmDelCloseBtn").onclick = () => { pendingDeleteLead = null; delDlg?.close(); };
        document.getElementById("ldmDelCancelBtn").onclick = () => { pendingDeleteLead = null; delDlg?.close(); };
        document.getElementById("ldmDelConfirmBtn").onclick = () => {
            if (!pendingDeleteLead) return;
            const target = pendingDeleteLead;
            const btn = document.getElementById("ldmDelConfirmBtn");
            withButtonLock(btn, "Processing...", async () => {
                try {
                    const res = await api(`/api/leads/${target.lead_id}`, undefined, "DELETE");
                    if (!res?.success) return;
                    pendingDeleteLead = null;
                    delDlg?.close();
                    setMsg(res.message || (res.archived ? `Lead ${target.lead_code} safely archived (history preserved).` : `Deleted Lead ${target.lead_code}.`), "info");
                    loadLeads();
                } catch (err) {
                    setMsg(err.message || "Unable to delete or archive lead.", "error");
                }
            });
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

        // Save Lead Master form
        document.getElementById("ldmEntryForm").addEventListener("submit", (e) => {
            e.preventDefault();
            const btn = document.getElementById("ldmEntrySaveBtn");
            withButtonLock(btn, "Saving...", async () => {
                const sourceVal = document.getElementById("ldm_source_id").value;
                const payload = {
                    lead_id: editingLeadId || undefined,
                    source_id: sourceVal ? Number(sourceVal) : null,
                    company_name: document.getElementById("ldm_company_name").value.trim(),
                    contact_person_name: document.getElementById("ldm_contact_person_name").value.trim(),
                    contact_number: document.getElementById("ldm_contact_number").value.trim(),
                    address: document.getElementById("ldm_address").value.trim(),
                    additional_info: document.getElementById("ldm_additional_info").value.trim(),
                    change_source: "Manual Edit"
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
        });

        // Dedicated Lead Follow-up Tab Save
        document.getElementById("ldmTabFuForm").addEventListener("submit", (e) => {
            e.preventDefault();
            const leadId = document.getElementById("ldm_tab_fu_lead").value;
            if (!leadId) {
                setMsg("Select a Lead before saving a follow-up.", "error");
                return;
            }
            const btn = document.getElementById("ldmTabFuSaveBtn");
            withButtonLock(btn, "Saving...", async () => {
                try {
                    const res = await api(`/api/leads/${leadId}/followups`, {
                        followup_date: document.getElementById("ldm_tab_fu_date").value,
                        next_followup_date: document.getElementById("ldm_tab_fu_next_date").value || null,
                        outcome: document.getElementById("ldm_tab_fu_outcome").value,
                        remarks: document.getElementById("ldm_tab_fu_remarks").value.trim(),
                        priority_code: document.getElementById("ldm_tab_fu_priority").value || null
                    });
                    if (!res?.success) return;
                    document.getElementById("ldm_tab_fu_remarks").value = "";
                    document.getElementById("ldm_tab_fu_outcome").value = "";
                    document.getElementById("ldm_tab_fu_next_date").value = "";
                    setMsg(`Follow-up recorded for ${res.lead.lead_code}.`, "info");
                    await loadFollowupsTab();
                } catch (err) {
                    setMsg(err.message || "Unable to save lead follow-up.", "error");
                }
            });
        });

        // Excel / CSV Import Controls
        document.getElementById("ldmImportFile").addEventListener("change", async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            document.getElementById("ldmImportFileMeta").textContent = `${file.name} (${Math.ceil(file.size / 1024)} KB)`;
            try {
                const text = await file.text();
                const ext = file.name.toLowerCase();
                const parsed = (ext.endsWith(".xls") || ext.endsWith(".xml") || text.trim().startsWith("<?xml"))
                    ? parseSpreadsheetXml(text)
                    : parseDelimitedTable(text, ext.endsWith(".tsv") ? "\t" : undefined);
                const mapped = mapRowsFromMatrix(parsed.headers, parsed.rows, false);
                await previewRowsForImport(mapped, { file_name: file.name, entry_method: "excel_upload" });
            } catch (err) {
                setMsg(err.message || "Could not read uploaded template file.", "error");
            }
        });

        document.getElementById("ldmParsePasteBtn").onclick = () => {
            const raw = document.getElementById("ldmPasteBox").value || "";
            if (!raw.trim()) {
                setMsg("Paste rows copied from Excel before previewing.", "error");
                return;
            }
            const btn = document.getElementById("ldmParsePasteBtn");
            withButtonLock(btn, "Checking...", async () => {
                try {
                    const parsed = parseDelimitedTable(raw);
                    const mapped = mapRowsFromMatrix(parsed.headers, parsed.rows, true);
                    await previewRowsForImport(mapped, { file_name: "Direct Excel Paste", entry_method: "excel_paste" });
                } catch (err) {
                    setMsg(err.message || "Could not parse pasted rows.", "error");
                }
            });
        };

        document.getElementById("ldmClearImportBtn").onclick = () => {
            document.getElementById("ldmPasteBox").value = "";
            document.getElementById("ldmImportFile").value = "";
            document.getElementById("ldmImportFileMeta").textContent = "No file selected yet.";
            document.getElementById("ldmPreviewCard").hidden = true;
            parsedImportRows = [];
        };

        document.getElementById("ldmCommitImportBtn").onclick = () => {
            if (!parsedImportRows.length) {
                setMsg("No valid rows available to save.", "error");
                return;
            }
            const btn = document.getElementById("ldmCommitImportBtn");
            withButtonLock(btn, "Importing...", async () => {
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
                    const errCount = Array.isArray(res.rowErrors) ? res.rowErrors.length : 0;
                    const summary = `Batch #${b.batch_id} saved: ${b.inserted_count} leads added (${b.duplicate_hold_count} Duplicate Hold${errCount ? `, ${errCount} rejected with errors` : ""}).`;
                    setMsg(summary, errCount ? "warn" : "info");
                    loadBatches();
                    loadLeads();
                } catch (err) {
                    setMsg(err.message || "Bulk import failed.", "error");
                }
            });
        };

        // Follow-up Modal Save
        document.getElementById("ldmFuForm").addEventListener("submit", (e) => {
            e.preventDefault();
            if (!activeFuLeadId) return;
            const btn = document.getElementById("ldmFuSubmitBtn");
            withButtonLock(btn, "Saving...", async () => {
                try {
                    const res = await api(`/api/leads/${activeFuLeadId}/followups`, {
                        followup_date: document.getElementById("ldm_fu_date").value,
                        next_followup_date: document.getElementById("ldm_fu_next_date").value || null,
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
        });

        syncContext();
        loadMeta().then(() => {
            if (initialView && views[initialView]) switchView(initialView);
            else loadLeads();
        });
    };
})();
