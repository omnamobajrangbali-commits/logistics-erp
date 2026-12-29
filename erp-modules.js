/* RAJA ERP — Unified Functional Modules Engine (CRM, OPS, FIN, TAX, RPT, HRA, BUD)
 * Powers all 146 exhaustive forms & live reports defined in erp-modules-schema.js.
 */
(function () {
  "use strict";

  const esc = (v) => String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const getCid = () => document.documentElement.dataset.activeCompanyId || "";
  const getBid = () => window.erpBranch?.activeId?.() || document.documentElement.dataset.activeBranchId || "";
  const getFy = () => document.documentElement.dataset.financialYear || "";
  const getFetch = () => window.erpPreviewDemo?.fetch || window.fetch;

  async function apiReq(url, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    const cid = getCid();
    if (/^\d+$/.test(cid) && Number(cid) > 0) headers["x-company-id"] = cid;
    if (opts.body !== undefined && typeof opts.body !== "string") {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(opts.body);
    }
    const res = await getFetch()(url, {
      method: opts.method || "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers,
      body: opts.body
    });
    if (opts.blob) {
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      return await res.blob();
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      throw new Error(json.error || json.message || `Request failed (${res.status})`);
    }
    return json;
  }

  function statusTone(st) {
    const s = String(st || "").toUpperCase();
    if (["APPROVED", "COMPLETED", "PAID", "FILED", "WON", "DELIVERED", "POSTED", "LOCKED", "RECONCILED"].includes(s)) return "st-good";
    if (["CANCELLED", "LOST", "REJECTED", "CLOSED"].includes(s)) return "st-bad";
    if (["IN TRANSIT", "IN PROGRESS", "SUBMITTED", "PLANNED", "OPEN", "PRESENTED"].includes(s)) return "st-info";
    return "st-warn";
  }

  function fmtInr(n) {
    const num = Number(n || 0);
    if (!Number.isFinite(num)) return "0.00";
    return num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  const lookupCache = new Map();
  async function loadLookup(type) {
    const key = `${getCid()}:${type}`;
    if (lookupCache.has(key)) return lookupCache.get(key);
    try {
      const json = await apiReq(`/api/erp-modules/lookups?type=${encodeURIComponent(type)}`);
      const list = Array.isArray(json.records) ? json.records : [];
      lookupCache.set(key, list);
      return list;
    } catch {
      return [];
    }
  }

  function invokeLegacyAction(actionName, fallbackCode) {
    if (actionName && typeof window.erpForms?.[actionName] === "function") {
      window.erpForms[actionName]({ forceSameTab: true, forceReload: true });
      return;
    }
    if (fallbackCode) window.erpTcodeRouter?.open?.(fallbackCode, { forceSameTab: true });
  }

  /* =========================================================================
     1. MODULE HUB DIRECTORY (CRM, OPS, FIN, TAX, RPT, HRA, BUD)
     ========================================================================= */
  function renderHub(host, moduleCode) {
    const schemas = window.erpModuleSchemas;
    if (!host || !schemas) {
      if (host) host.textContent = "Module schemas unavailable. Please reload the page.";
      return;
    }
    const mod = schemas.MODULES_BY_CODE[moduleCode];
    const forms = schemas.BY_MODULE[moduleCode] || [];
    if (!mod) {
      host.textContent = `Unknown module: ${moduleCode}`;
      return;
    }

    const groups = [...new Set(forms.map((f) => f.group))];
    let activeGroup = "ALL";
    let query = "";
    let counts = {};

    host.innerHTML = `
      <section class="emx-shell" data-emx-hub="${esc(moduleCode)}" style="--emx-tone:${esc(mod.tone)}">
        <header class="emx-head">
          <div class="emx-head-left">
            <span class="emx-mod-badge">${esc(mod.num)} · ${esc(mod.code)}</span>
            <div class="emx-head-titles">
              <h2>${esc(mod.title)}</h2>
              <p>${esc(mod.subtitle)}</p>
            </div>
          </div>
          <div class="emx-head-actions">
            <button type="button" class="emx-btn emx-btn-dark" data-act="refresh" title="Refresh record counts (F5)">Refresh</button>
            <button type="button" class="emx-btn emx-btn-dark" data-act="tcode" title="Jump via T-Code (Ctrl+K)">T-Code</button>
          </div>
        </header>

        ${Array.isArray(mod.legacyLinks) && mod.legacyLinks.length ? `
          <div class="emx-section-label">
            <span>Specialized Live Workspaces</span>
            <span>Preserved Modules</span>
          </div>
          <div class="emx-legacy-grid">
            ${mod.legacyLinks.map((lk, idx) => `
              <article class="emx-legacy-card">
                <span class="emx-lc-code">${esc(lk.code)}</span>
                <h4>${esc(lk.title)}</h4>
                <p>${esc(lk.desc)}</p>
                <button type="button" class="emx-btn emx-btn-primary" data-legacy-idx="${idx}">Open ${esc(lk.code)} &rarr;</button>
              </article>
            `).join("")}
          </div>
        ` : ""}

        <div class="emx-hub-bar">
          <input type="search" class="emx-search" data-el="search" placeholder="Search ${forms.length} ${esc(mod.shortTitle)} ${moduleCode === "RPT" ? "reports" : "forms"} by code, name or group..." aria-label="Search forms">
          <div class="emx-chips" data-el="chips">
            <button type="button" class="emx-chip is-active" data-group="ALL">All (${forms.length})</button>
            ${groups.map((g) => `<button type="button" class="emx-chip" data-group="${esc(g)}">${esc(g)}</button>`).join("")}
          </div>
        </div>

        <div class="emx-section-label">
          <span data-el="countLabel">${forms.length} ${moduleCode === "RPT" ? "Live Reports" : "Functional Forms"}</span>
          <span data-el="totalLabel"></span>
        </div>

        <div class="emx-grid" data-el="grid"></div>
      </section>
    `;

    const shell = host.querySelector(`[data-emx-hub="${moduleCode}"]`);
    const grid = shell.querySelector('[data-el="grid"]');
    const searchEl = shell.querySelector('[data-el="search"]');
    const countLabel = shell.querySelector('[data-el="countLabel"]');
    const totalLabel = shell.querySelector('[data-el="totalLabel"]');

    function drawCards() {
      const q = query.trim().toLowerCase();
      const filtered = forms.filter((fm) => {
        if (activeGroup !== "ALL" && fm.group !== activeGroup) return false;
        if (!q) return true;
        return `${fm.code} ${fm.aliasTcode || ""} ${fm.title} ${fm.group} ${fm.subtitle || ""}`.toLowerCase().includes(q);
      });
      countLabel.textContent = `${filtered.length} of ${forms.length} ${moduleCode === "RPT" ? "Live Reports" : "Functional Forms"}`;
      if (!filtered.length) {
        grid.innerHTML = `<div class="emx-panel emx-empty" style="grid-column:1/-1;">No matching forms found. Try clearing your search or group filter.</div>`;
        return;
      }
      grid.innerHTML = filtered.map((fm) => {
        const cnt = Number(counts[fm.code] || 0);
        const badgeCode = fm.aliasTcode ? `${fm.code} · ${fm.aliasTcode}` : fm.code;
        return `
          <button type="button" class="emx-card" data-open-form="${esc(fm.code)}" style="--emx-tone:${esc(mod.tone)}">
            <div class="emx-card-top">
              <span class="emx-code">${esc(badgeCode)}</span>
              ${fm.kind === "report"
                ? `<span class="emx-count has-data">LIVE</span>`
                : `<span class="emx-count ${cnt > 0 ? "has-data" : ""}">${cnt} rec</span>`}
            </div>
            <h4>${esc(fm.title)}</h4>
            <small>${esc(fm.group)}${fm.legacyTcode ? ` · Linked ${esc(fm.legacyTcode)}` : ""}</small>
          </button>
        `;
      }).join("");
    }

    async function refreshSummary() {
      if (moduleCode === "RPT") {
        totalLabel.textContent = "Live SQL aggregation";
        drawCards();
        return;
      }
      try {
        const json = await apiReq(`/api/erp-modules/summary?module=${encodeURIComponent(moduleCode)}`);
        counts = json.counts || {};
        totalLabel.textContent = `${Number(json.total || 0)} total saved records`;
      } catch {
        totalLabel.textContent = "";
      }
      drawCards();
    }

    shell.addEventListener("click", (ev) => {
      const legacyBtn = ev.target.closest("[data-legacy-idx]");
      if (legacyBtn) {
        const lk = mod.legacyLinks[Number(legacyBtn.dataset.legacyIdx)];
        if (lk) invokeLegacyAction(lk.action, lk.code);
        return;
      }
      const chip = ev.target.closest("[data-group]");
      if (chip) {
        activeGroup = chip.dataset.group;
        shell.querySelectorAll(".emx-chip").forEach((b) => b.classList.toggle("is-active", b === chip));
        drawCards();
        return;
      }
      const card = ev.target.closest("[data-open-form]");
      if (card) {
        open(card.dataset.openForm, { forceSameTab: true });
        return;
      }
      const act = ev.target.closest("[data-act]")?.dataset?.act;
      if (act === "refresh") refreshSummary();
      else if (act === "tcode") window.erpTcodeRouter?.openPalette?.();
    });

    searchEl.addEventListener("input", () => {
      query = searchEl.value;
      drawCards();
    });

    if (window.erpShortcuts?.register) {
      window.erpShortcuts.register(`EMX-HUB-${moduleCode}`, shell, {
        showStrip: true,
        items: [
          { combo: "/", label: "Search", run: () => searchEl.focus() },
          { combo: "F5", label: "Refresh", run: () => refreshSummary() },
          { combo: "Escape", label: "Clear", run: () => { if (searchEl.value) { searchEl.value = ""; query = ""; drawCards(); return true; } return false; } }
        ]
      });
    }

    drawCards();
    refreshSummary();
  }

  /* =========================================================================
     2. FUNCTIONAL FORM & REGISTER WORKSPACE (124 Forms)
     ========================================================================= */
  function open(rawCode, opts = {}) {
    const schemas = window.erpModuleSchemas;
    if (!schemas) return false;
    const schema = schemas.getByCode(rawCode);
    if (!schema) return false;
    if (schema.kind === "report") return openReport(schema.code, opts);
    if (!getCid()) return false;

    const wm = window.erpWindowManager;
    if (!wm?.mount) return false;
    const mod = schemas.MODULES_BY_CODE[schema.module];
    const tcode = schema.aliasTcode || schema.code;
    const host = wm.mount(schema.code, {
      title: `${schema.module} · ${schema.code} ${schema.title.toUpperCase()}`,
      tcode,
      module: schema.module,
      fresh: true,
      inSplit: Boolean(opts.inSplit)
    });
    if (!host) return false;

    renderFormWorkspace(host, schema, mod);
    return true;
  }

  function renderFormWorkspace(host, schema, mod) {
    let activeView = "register";
    let rows = [];
    let selectedIds = new Set();
    let editingId = null;
    const allowedStatuses = Array.isArray(schema.statuses) && schema.statuses.length
      ? schema.statuses
      : ["DRAFT", "OPEN", "APPROVED", "COMPLETED", "CANCELLED"];
    const summaryFields = (schema.fields || []).filter((f) => f.summary).slice(0, 5);
    const today = new Date().toISOString().slice(0, 10);

    host.innerHTML = `
      <section class="emx-shell" data-emx-form="${esc(schema.code)}" style="--emx-tone:${esc(mod?.tone || "#1d4ed8")}">
        <header class="emx-head">
          <div class="emx-head-left">
            <span class="emx-mod-badge">${esc(schema.code)}${schema.aliasTcode ? ` / ${esc(schema.aliasTcode)}` : ""}</span>
            <div class="emx-head-titles">
              <h2>${esc(schema.title)}</h2>
              <p>${esc(schema.subtitle || `${mod?.shortTitle || schema.module} · ${schema.group}`)}</p>
            </div>
          </div>
          <div class="emx-head-actions">
            ${schema.legacyTcode ? `<button type="button" class="emx-btn emx-btn-dark" data-act="legacy">Open ${esc(schema.legacyTcode)} &rarr;</button>` : ""}
            <button type="button" class="emx-btn emx-btn-dark" data-act="export" title="Export Excel (Alt+E)">Export Excel</button>
            <button type="button" class="emx-btn emx-btn-dark" data-act="print" title="Print Register">Print</button>
            <button type="button" class="emx-btn emx-btn-dark" data-act="backHub" title="Back to ${esc(schema.module)} Hub">${esc(schema.module)} Hub</button>
          </div>
        </header>

        <nav class="emx-tabs" role="tablist">
          <button type="button" class="emx-tab is-active" data-tab="register" title="Register View (F5)">Register</button>
          <button type="button" class="emx-tab" data-tab="entry" title="Entry Form (F4)">Entry Form</button>
          <button type="button" class="emx-btn emx-btn-primary" data-act="new" title="New Record (F2)" style="margin-left:6px;height:29px;">+ New Record</button>
          <span class="emx-status-line" data-el="status" aria-live="polite"></span>
        </nav>

        <!-- REGISTER VIEW -->
        <div class="emx-panel" data-panel="register">
          <div class="emx-filters">
            <input type="search" data-f="q" placeholder="Search doc no, party, title or data..." style="flex:1 1 200px;">
            <select data-f="status" aria-label="Filter by Status">
              <option value="">All Statuses</option>
              ${allowedStatuses.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
            </select>
            <input type="date" data-f="from" title="From Date" aria-label="From Date">
            <input type="date" data-f="to" title="To Date" aria-label="To Date">
            <button type="button" class="emx-btn" data-act="reload">Refresh</button>
          </div>

          <div class="emx-bulk" data-el="bulkBar" hidden>
            <span data-el="bulkCount">0 selected</span>
            <select data-el="bulkStatus" style="height:27px;border-radius:5px;border:1px solid #93c5fd;padding:0 6px;">
              ${allowedStatuses.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
            </select>
            <button type="button" class="emx-btn emx-btn-success" data-act="bulkApply">Apply Status</button>
            <button type="button" class="emx-btn emx-btn-danger" data-act="bulkDelete">Delete Selected</button>
            <button type="button" class="emx-btn" data-act="bulkClear" style="margin-left:auto;">Clear</button>
          </div>

          <div class="emx-table-wrap">
            <table class="emx-table">
              <thead>
                <tr>
                  <th style="width:32px;"><input type="checkbox" data-el="chkAll" aria-label="Select all"></th>
                  <th>Doc No</th>
                  <th>Date</th>
                  ${summaryFields.map((f) => `<th class="${f.type === "number" ? "num" : ""}">${esc(f.label)}</th>`).join("")}
                  <th>Status</th>
                  <th style="width:110px;">Actions</th>
                </tr>
              </thead>
              <tbody data-el="tbody">
                <tr><td colspan="${summaryFields.length + 5}" class="emx-empty">Loading records...</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- ENTRY FORM VIEW -->
        <form class="emx-panel" data-panel="entry" hidden autocomplete="off">
          <div class="emx-section-label">
            <span data-el="formHeading">New ${esc(schema.title)}</span>
            <span data-el="docBadge" class="emx-code">AUTO-NUMBER</span>
          </div>

          <div class="emx-form-grid">
            <div class="emx-field">
              <label>Document No (Auto if blank)</label>
              <input type="text" name="_doc_no" placeholder="e.g. ${esc(schema.prefix || schema.code)}/26-27/0001">
            </div>
            <div class="emx-field">
              <label>Document Date <span class="req">*</span></label>
              <input type="date" name="_doc_date" value="${esc(today)}" required>
            </div>
            <div class="emx-field">
              <label>Workflow Status</label>
              <select name="_status">
                ${allowedStatuses.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")}
              </select>
            </div>

            ${(schema.fields || []).map((f) => renderFieldHtml(f, schema.code)).join("")}

            <div class="emx-field span-3">
              <label>Remarks / Notes</label>
              <textarea name="_remarks" placeholder="Optional remarks, reference or instructions..."></textarea>
            </div>
          </div>

          <div class="emx-form-actions">
            <button type="button" class="emx-btn" data-act="clearForm">Clear</button>
            <button type="button" class="emx-btn" data-act="cancelForm">Cancel</button>
            <button type="submit" class="emx-btn emx-btn-primary" data-el="saveBtn" title="Save Record (Ctrl+S)">Save Record</button>
          </div>
        </form>
      </section>
    `;

    const shell = host.querySelector(`[data-emx-form="${schema.code}"]`);
    const tbody = shell.querySelector('[data-el="tbody"]');
    const bulkBar = shell.querySelector('[data-el="bulkBar"]');
    const bulkCount = shell.querySelector('[data-el="bulkCount"]');
    const chkAll = shell.querySelector('[data-el="chkAll"]');
    const statusEl = shell.querySelector('[data-el="status"]');
    const formEl = shell.querySelector('[data-panel="entry"]');
    const regEl = shell.querySelector('[data-panel="register"]');
    const formHeading = shell.querySelector('[data-el="formHeading"]');
    const docBadge = shell.querySelector('[data-el="docBadge"]');
    const saveBtn = shell.querySelector('[data-el="saveBtn"]');

    function setMsg(msg, isErr = false) {
      statusEl.textContent = msg || "";
      statusEl.classList.toggle("is-error", Boolean(isErr));
    }

    function switchTab(tab) {
      activeView = tab;
      shell.querySelectorAll(".emx-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tab));
      regEl.hidden = tab !== "register";
      formEl.hidden = tab !== "entry";
      if (tab === "entry") {
        const first = formEl.querySelector("input:not([type=hidden]):not([readonly]), select, textarea");
        if (first) setTimeout(() => first.focus(), 20);
      }
    }

    function syncBulkBar() {
      const n = selectedIds.size;
      bulkBar.hidden = n === 0;
      bulkCount.textContent = `${n} selected`;
      chkAll.checked = rows.length > 0 && rows.every((r) => selectedIds.has(r.record_id));
    }

    function renderTable() {
      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="${summaryFields.length + 5}" class="emx-empty">No records yet. Click <strong>+ New Record</strong> (F2) to create the first entry.</td></tr>`;
        syncBulkBar();
        return;
      }
      tbody.innerHTML = rows.map((r) => `
        <tr>
          <td><input type="checkbox" data-row-chk="${r.record_id}" ${selectedIds.has(r.record_id) ? "checked" : ""} aria-label="Select ${esc(r.doc_no)}"></td>
          <td class="mono"><strong>${esc(r.doc_no)}</strong></td>
          <td class="mono">${esc(r.doc_date)}</td>
          ${summaryFields.map((f) => {
            const val = r.data ? r.data[f.key] : "";
            return f.type === "number"
              ? `<td class="num">${val !== "" && val !== undefined ? esc(fmtInr(val)) : "—"}</td>`
              : `<td>${esc(val || "—")}</td>`;
          }).join("")}
          <td><span class="emx-pill ${statusTone(r.status)}">${esc(r.status)}</span></td>
          <td style="white-space:nowrap;">
            <button type="button" class="emx-btn" data-edit="${r.record_id}" style="height:25px;padding:0 8px;font-size:11px;">Edit</button>
            <button type="button" class="emx-btn emx-btn-danger" data-del="${r.record_id}" style="height:25px;padding:0 7px;font-size:11px;">Del</button>
          </td>
        </tr>
      `).join("");
      syncBulkBar();
    }

    async function loadList() {
      const q = shell.querySelector('[data-f="q"]').value.trim();
      const st = shell.querySelector('[data-f="status"]').value;
      const from = shell.querySelector('[data-f="from"]').value;
      const to = shell.querySelector('[data-f="to"]').value;
      const qs = new URLSearchParams();
      if (q) qs.set("q", q);
      if (st) qs.set("status", st);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      try {
        const json = await apiReq(`/api/erp-modules/records/${encodeURIComponent(schema.code)}?${qs.toString()}`);
        rows = Array.isArray(json.rows) ? json.rows : [];
        selectedIds = new Set([...selectedIds].filter((id) => rows.some((r) => r.record_id === id)));
        renderTable();
        setMsg(`${rows.length} record(s)`);
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="${summaryFields.length + 5}" class="emx-empty">${esc(err.message)}</td></tr>`;
        setMsg(err.message, true);
      }
    }

    function clearForm() {
      editingId = null;
      formEl.reset();
      const dateInput = formEl.querySelector('[name="_doc_date"]');
      if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);
      const docNoInput = formEl.querySelector('[name="_doc_no"]');
      if (docNoInput) docNoInput.readOnly = false;
      formHeading.textContent = `New ${schema.title}`;
      docBadge.textContent = "AUTO-NUMBER";
      saveBtn.textContent = "Save Record";
      setMsg("");
    }

    function loadIntoForm(rec) {
      editingId = rec.record_id;
      formEl.querySelector('[name="_doc_no"]').value = rec.doc_no || "";
      formEl.querySelector('[name="_doc_no"]').readOnly = true;
      formEl.querySelector('[name="_doc_date"]').value = rec.doc_date || today;
      formEl.querySelector('[name="_status"]').value = rec.status || allowedStatuses[0];
      formEl.querySelector('[name="_remarks"]').value = rec.remarks || "";
      for (const f of schema.fields || []) {
        const el = formEl.querySelector(`[name="${f.key}"]`);
        if (el) el.value = rec.data && rec.data[f.key] !== undefined ? String(rec.data[f.key]) : "";
      }
      formHeading.textContent = `Edit ${schema.title}`;
      docBadge.textContent = rec.doc_no || `#${rec.record_id}`;
      saveBtn.textContent = "Update Record";
      switchTab("entry");
    }

    async function saveForm() {
      const data = {};
      for (const f of schema.fields || []) {
        const el = formEl.querySelector(`[name="${f.key}"]`);
        data[f.key] = el ? el.value : "";
      }
      const payload = {
        doc_no: formEl.querySelector('[name="_doc_no"]').value.trim(),
        doc_date: formEl.querySelector('[name="_doc_date"]').value,
        status: formEl.querySelector('[name="_status"]').value,
        remarks: formEl.querySelector('[name="_remarks"]').value.trim(),
        branch_id: getBid() || null,
        financial_year: getFy() || "",
        data
      };
      saveBtn.disabled = true;
      try {
        if (editingId) {
          await apiReq(`/api/erp-modules/records/${encodeURIComponent(schema.code)}/${editingId}`, {
            method: "PUT",
            body: payload
          });
          setMsg("Record updated");
        } else {
          const json = await apiReq(`/api/erp-modules/records/${encodeURIComponent(schema.code)}`, {
            method: "POST",
            body: payload
          });
          setMsg(`Saved ${json.record?.doc_no || ""}`);
        }
        clearForm();
        switchTab("register");
        await loadList();
      } catch (err) {
        setMsg(err.message, true);
      } finally {
        saveBtn.disabled = false;
      }
    }

    async function exportExcel() {
      try {
        setMsg("Preparing Excel...");
        const q = shell.querySelector('[data-f="q"]').value.trim();
        const st = shell.querySelector('[data-f="status"]').value;
        const qs = new URLSearchParams();
        if (q) qs.set("q", q);
        if (st) qs.set("status", st);
        const blob = await apiReq(`/api/erp-modules/records/${encodeURIComponent(schema.code)}/export.xlsx?${qs.toString()}`, { blob: true });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${schema.code}_register.xlsx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setMsg("Excel exported");
      } catch (err) {
        setMsg(err.message, true);
      }
    }

    async function populateLookups() {
      const types = [...new Set((schema.fields || []).filter((f) => f.type === "lookup" && f.lookup).map((f) => f.lookup))];
      for (const t of types) {
        const list = await loadLookup(t);
        const dl = shell.querySelector(`datalist[data-lkp-type="${t}"]`);
        if (dl && list.length) {
          dl.innerHTML = list.map((item) => `<option value="${esc(item.label)}"></option>`).join("");
        }
      }
    }

    // Event bindings
    shell.addEventListener("click", async (ev) => {
      const tab = ev.target.closest("[data-tab]");
      if (tab) { switchTab(tab.dataset.tab); return; }

      const editBtn = ev.target.closest("[data-edit]");
      if (editBtn) {
        const id = Number(editBtn.dataset.edit);
        const rec = rows.find((r) => r.record_id === id);
        if (rec) loadIntoForm(rec);
        return;
      }

      const delBtn = ev.target.closest("[data-del]");
      if (delBtn) {
        const id = Number(delBtn.dataset.del);
        try {
          await apiReq(`/api/erp-modules/records/${encodeURIComponent(schema.code)}/${id}`, { method: "DELETE" });
          selectedIds.delete(id);
          setMsg("Record deleted");
          await loadList();
        } catch (err) { setMsg(err.message, true); }
        return;
      }

      const act = ev.target.closest("[data-act]")?.dataset?.act;
      if (!act) return;
      if (act === "new") { clearForm(); switchTab("entry"); }
      else if (act === "clearForm") clearForm();
      else if (act === "cancelForm") { clearForm(); switchTab("register"); }
      else if (act === "reload") loadList();
      else if (act === "export") exportExcel();
      else if (act === "print") window.print();
      else if (act === "backHub") window.erpForms?.openModuleHome?.(schema.module, { forceSameTab: true });
      else if (act === "legacy") window.erpTcodeRouter?.open?.(schema.legacyTcode, { forceSameTab: true });
      else if (act === "bulkClear") { selectedIds.clear(); renderTable(); }
      else if (act === "bulkDelete") {
        if (!selectedIds.size) return;
        try {
          const json = await apiReq(`/api/erp-modules/records/${encodeURIComponent(schema.code)}/bulk-delete`, {
            method: "POST",
            body: { ids: [...selectedIds] }
          });
          selectedIds.clear();
          setMsg(`Deleted ${json.deleted || 0} record(s)`);
          await loadList();
        } catch (err) { setMsg(err.message, true); }
      } else if (act === "bulkApply") {
        if (!selectedIds.size) return;
        const st = shell.querySelector('[data-el="bulkStatus"]').value;
        try {
          const json = await apiReq(`/api/erp-modules/records/${encodeURIComponent(schema.code)}/bulk-status`, {
            method: "POST",
            body: { ids: [...selectedIds], status: st }
          });
          setMsg(`Updated ${json.updated || 0} record(s) to ${st}`);
          await loadList();
        } catch (err) { setMsg(err.message, true); }
      }
    });

    shell.addEventListener("change", (ev) => {
      if (ev.target === chkAll) {
        if (chkAll.checked) rows.forEach((r) => selectedIds.add(r.record_id));
        else selectedIds.clear();
        renderTable();
        return;
      }
      if (ev.target.dataset?.rowChk) {
        const id = Number(ev.target.dataset.rowChk);
        if (ev.target.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        syncBulkBar();
        return;
      }
      if (ev.target.closest("[data-f]")) loadList();
    });

    let qTimer;
    shell.querySelector('[data-f="q"]').addEventListener("input", () => {
      clearTimeout(qTimer);
      qTimer = setTimeout(loadList, 250);
    });

    formEl.addEventListener("submit", (ev) => {
      ev.preventDefault();
      saveForm();
    });

    if (window.erpShortcuts?.register) {
      window.erpShortcuts.register(`EMX-${schema.code}`, shell, {
        showStrip: true,
        items: [
          { combo: "F4", label: "Entry", run: () => switchTab("entry") },
          { combo: "F5", label: "Register", run: () => { switchTab("register"); loadList(); } },
          { combo: "F2", label: "New", run: () => { clearForm(); switchTab("entry"); } },
          { combo: "Ctrl+S", label: "Save", when: () => activeView === "entry", run: () => saveForm() },
          { combo: "Alt+E", label: "Export", run: () => exportExcel() },
          { combo: "Escape", label: "Back", run: () => { if (activeView === "entry") { switchTab("register"); return true; } return false; } }
        ]
      });
    }

    loadList();
    populateLookups();
  }

  function renderFieldHtml(f, formCode) {
    const spanCls = f.span === 3 ? "span-3" : (f.span === 2 || f.type === "textarea" ? "span-2" : "");
    const reqMark = f.required ? `<span class="req">*</span>` : "";
    const reqAttr = f.required ? "required" : "";
    if (f.type === "textarea") {
      return `
        <div class="emx-field ${spanCls}">
          <label>${esc(f.label)}${reqMark}</label>
          <textarea name="${esc(f.key)}" ${reqAttr} placeholder="Enter ${esc(f.label)}"></textarea>
        </div>`;
    }
    if (f.type === "select") {
      const opts = Array.isArray(f.options) ? f.options : [];
      return `
        <div class="emx-field ${spanCls}">
          <label>${esc(f.label)}${reqMark}</label>
          <select name="${esc(f.key)}" ${reqAttr}>
            <option value="">Select ${esc(f.label)}</option>
            ${opts.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join("")}
          </select>
        </div>`;
    }
    if (f.type === "lookup") {
      const dlId = `emx-dl-${formCode}-${f.key}`;
      return `
        <div class="emx-field ${spanCls}">
          <label>${esc(f.label)}${reqMark}</label>
          <input type="text" name="${esc(f.key)}" list="${esc(dlId)}" ${reqAttr} placeholder="Search ${esc(f.label)}...">
          <datalist id="${esc(dlId)}" data-lkp-type="${esc(f.lookup || "std_generic")}"></datalist>
          <span class="emx-lkp-hint">Linked master: ${esc(f.lookup || "master")}</span>
        </div>`;
    }
    const inputType = f.type === "number" ? "number" : (f.type === "date" ? "date" : "text");
    const step = f.type === "number" ? 'step="any"' : "";
    return `
      <div class="emx-field ${spanCls}">
        <label>${esc(f.label)}${reqMark}</label>
        <input type="${inputType}" ${step} name="${esc(f.key)}" ${reqAttr} placeholder="Enter ${esc(f.label)}">
      </div>`;
  }

  /* =========================================================================
     3. LIVE REPORTS WORKSPACE (RPT-01 .. RPT-22)
     ========================================================================= */
  function openReport(rawCode, opts = {}) {
    const schemas = window.erpModuleSchemas;
    if (!schemas || !getCid()) return false;
    const schema = schemas.getByCode(rawCode);
    if (!schema || schema.kind !== "report") return false;
    const wm = window.erpWindowManager;
    if (!wm?.mount) return false;
    const tcode = schema.aliasTcode || schema.code;
    const host = wm.mount(schema.code, {
      title: `REPORT · ${schema.code} ${schema.title.toUpperCase()}`,
      tcode,
      module: "RPT",
      fresh: true,
      inSplit: Boolean(opts.inSplit)
    });
    if (!host) return false;
    renderReportView(host, schema);
    return true;
  }

  function renderReportView(host, schema) {
    let lastRows = [];
    host.innerHTML = `
      <section class="emx-shell" data-emx-rpt="${esc(schema.code)}" style="--emx-tone:#0369a1">
        <header class="emx-head">
          <div class="emx-head-left">
            <span class="emx-mod-badge">${esc(schema.code)}${schema.aliasTcode ? ` / ${esc(schema.aliasTcode)}` : ""}</span>
            <div class="emx-head-titles">
              <h2>${esc(schema.title)}</h2>
              <p>Live report · ${esc(schema.group)} · Source: ${esc((schema.sourceForms || []).join(", ") || "Live")}</p>
            </div>
          </div>
          <div class="emx-head-actions">
            <button type="button" class="emx-btn emx-btn-dark" data-act="csv" title="Export CSV (Alt+E)">Export CSV</button>
            <button type="button" class="emx-btn emx-btn-dark" data-act="print">Print</button>
            <button type="button" class="emx-btn emx-btn-dark" data-act="backHub">RPT Hub</button>
          </div>
        </header>

        <div class="emx-kpi-grid">
          <div class="emx-kpi is-navy"><small>Total Records</small><strong data-k="total">0</strong></div>
          <div class="emx-kpi"><small>Total Value (₹)</small><strong data-k="value">0.00</strong></div>
          <div class="emx-kpi is-amber"><small>Open / Active</small><strong data-k="open">0</strong></div>
          <div class="emx-kpi is-green"><small>Completed / Closed</small><strong data-k="closed">0</strong></div>
        </div>

        <div class="emx-panel">
          <div class="emx-filters">
            <input type="search" data-f="q" placeholder="Search doc no, party, title..." style="flex:1 1 200px;">
            <input type="text" data-f="status" placeholder="Status filter" style="width:130px;">
            <input type="date" data-f="from" title="From Date">
            <input type="date" data-f="to" title="To Date">
            <button type="button" class="emx-btn emx-btn-primary" data-act="refresh">Refresh</button>
            <span class="emx-status-line" data-el="status"></span>
          </div>

          <div class="emx-table-wrap">
            <table class="emx-table">
              <thead>
                <tr>
                  <th>Source Form</th>
                  <th>Doc No</th>
                  <th>Date</th>
                  <th>Party / Name</th>
                  <th>Title</th>
                  <th class="num">Amount (₹)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody data-el="tbody">
                <tr><td colspan="7" class="emx-empty">Loading live report...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    const shell = host.querySelector(`[data-emx-rpt="${schema.code}"]`);
    const tbody = shell.querySelector('[data-el="tbody"]');
    const statusEl = shell.querySelector('[data-el="status"]');

    async function load() {
      const qs = new URLSearchParams();
      ["q", "status", "from", "to"].forEach((k) => {
        const v = shell.querySelector(`[data-f="${k}"]`).value.trim();
        if (v) qs.set(k, v);
      });
      try {
        const json = await apiReq(`/api/erp-modules/reports/${encodeURIComponent(schema.code)}?${qs.toString()}`);
        const kpis = json.kpis || {};
        shell.querySelector('[data-k="total"]').textContent = String(kpis.total_records || 0);
        shell.querySelector('[data-k="value"]').textContent = fmtInr(kpis.total_value || 0);
        shell.querySelector('[data-k="open"]').textContent = String(kpis.open_count || 0);
        shell.querySelector('[data-k="closed"]').textContent = String(kpis.closed_count || 0);

        lastRows = Array.isArray(json.rows) ? json.rows : [];
        if (!lastRows.length) {
          tbody.innerHTML = `<tr><td colspan="7" class="emx-empty">No transactions found in linked source forms (${esc((schema.sourceForms || []).join(", "))}).</td></tr>`;
          statusEl.textContent = "0 rows";
          return;
        }
        tbody.innerHTML = lastRows.map((r) => `
          <tr>
            <td class="mono">${esc(r.form_code)}</td>
            <td class="mono"><strong>${esc(r.doc_no)}</strong></td>
            <td class="mono">${esc(r.doc_date)}</td>
            <td>${esc(r.party_name || "—")}</td>
            <td>${esc(r.title || "—")}</td>
            <td class="num">${fmtInr(r.amount)}</td>
            <td><span class="emx-pill ${statusTone(r.status)}">${esc(r.status)}</span></td>
          </tr>
        `).join("");
        statusEl.textContent = `${lastRows.length} rows`;
        statusEl.classList.remove("is-error");
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="7" class="emx-empty">${esc(err.message)}</td></tr>`;
        statusEl.textContent = err.message;
        statusEl.classList.add("is-error");
      }
    }

    function exportCsv() {
      const headers = ["Form Code", "Doc No", "Date", "Party", "Title", "Amount", "Status", "Remarks"];
      const csvCell = (v) => {
        let s = String(v ?? "");
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return `"${s.replace(/"/g, '""')}"`;
      };
      const lines = [headers.map(csvCell).join(",")];
      for (const r of lastRows) {
        lines.push([r.form_code, r.doc_no, r.doc_date, r.party_name, r.title, r.amount, r.status, r.remarks].map(csvCell).join(","));
      }
      const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${schema.code}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    shell.addEventListener("click", (ev) => {
      const act = ev.target.closest("[data-act]")?.dataset?.act;
      if (act === "refresh") load();
      else if (act === "csv") exportCsv();
      else if (act === "print") window.print();
      else if (act === "backHub") window.erpForms?.openModuleHome?.("RPT", { forceSameTab: true });
    });

    let timer;
    shell.querySelector('[data-f="q"]').addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(load, 250); });
    shell.querySelectorAll('[data-f="status"], [data-f="from"], [data-f="to"]').forEach((el) => el.addEventListener("change", load));

    if (window.erpShortcuts?.register) {
      window.erpShortcuts.register(`EMX-${schema.code}`, shell, {
        showStrip: true,
        items: [
          { combo: "F5", label: "Refresh", run: () => load() },
          { combo: "/", label: "Search", run: () => shell.querySelector('[data-f="q"]').focus() },
          { combo: "Alt+E", label: "Export CSV", run: () => exportCsv() }
        ]
      });
    }

    load();
  }

  window.erpFunctionalModules = { renderHub, open, openReport };
})();
