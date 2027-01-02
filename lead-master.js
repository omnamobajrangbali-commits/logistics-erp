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
                                window.dispatchEvent(new CustomEvent("erp:master-updated", { detail: { target: "lead_source", record: out.source || s } }));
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
                    window.dispatchEvent(new CustomEvent("erp:master-updated", { detail: { target: "lead_source", record: res.source } }));
                    await loadSources();
                } catch (err) {
                    setMsg(err.message || "Unable to save lead source.", "error");
                }
            });
        });

        loadSources();
    };

    /* LDM-01 Lead Management removed by user request; LSM-01 Lead Source Master remains above. */
})();
