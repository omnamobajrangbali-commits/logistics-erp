"use strict";
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fmtDateTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hour12: true
    });
  }

  function fmtTimeShort(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  function fmtCellVal(v) {
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v === "object") {
      try { return JSON.stringify(v); } catch { return String(v); }
    }
    return String(v);
  }

  function badgeClass(val) {
    return "aud-badge is-" + String(val || "").toLowerCase().replace(/[^a-z0-9_]+/g, "_");
  }

  function apiFetch(url) {
    const fn = window.erpPreviewDemo?.fetch || window.fetch;
    return fn(url, { cache: "no-store", credentials: "include" }).then(async (r) => {
      const ct = (r.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("application/json")) throw new Error("API RESPONSE UNAVAILABLE");
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.message || "REQUEST FAILED");
      return d;
    });
  }

  function openDiffDrawer(actionRow) {
    closeDiffDrawer();
    const backdrop = document.createElement("div");
    backdrop.className = "aud-diff-backdrop";
    backdrop.id = "audDiffBackdrop";

    const cf = actionRow.changed_fields && typeof actionRow.changed_fields === "object"
      ? actionRow.changed_fields
      : null;
    const keys = cf ? Object.keys(cf) : [];
    const rowsHtml = keys.length
      ? keys.map((k) => {
          const entry = cf[k];
          const isPair = entry && typeof entry === "object" && !Array.isArray(entry) && ("old" in entry || "new" in entry);
          const oldTxt = isPair ? fmtCellVal(entry.old) : "—";
          const newTxt = isPair ? fmtCellVal(entry.new) : fmtCellVal(entry);
          return `<tr>
            <td class="aud-mono"><strong>${esc(k)}</strong></td>
            <td class="aud-diff-old aud-mono">${esc(oldTxt)}</td>
            <td class="aud-diff-new aud-mono">${esc(newTxt)}</td>
          </tr>`;
        }).join("")
      : `<tr><td colspan="3" class="aud-empty">No field-level change details recorded for this event.</td></tr>`;

    backdrop.innerHTML = `
      <div class="aud-diff-drawer" role="dialog" aria-modal="true" aria-label="Activity Change Details">
        <div class="aud-diff-head">
          <div>
            <h3>${esc(actionRow.form_code || "SYSTEM")} · ${esc(actionRow.event_type || "EVENT")}</h3>
            <p>${esc(actionRow.summary || "Activity detail")}</p>
          </div>
          <button type="button" class="aud-modal-close" id="audDiffCloseBtn">CLOSE</button>
        </div>
        <div class="aud-diff-body">
          <div class="aud-diff-meta">
            <div><span>Date &amp; Time</span><strong>${esc(fmtDateTime(actionRow.event_time))}</strong></div>
            <div><span>User ID / Name</span><strong>${esc(actionRow.full_name || actionRow.username || actionRow.user_id || "—")} (${esc(actionRow.username || actionRow.user_id || "—")})</strong></div>
            <div><span>Session Ref</span><strong class="aud-mono">${esc(actionRow.session_id || "—")}</strong></div>
            <div><span>Category</span><strong>${esc(actionRow.category || "—")}</strong></div>
            <div><span>Company / Branch</span><strong>${esc(actionRow.company_id ? "C:" + actionRow.company_id : "GLOBAL")} / ${esc(actionRow.branch_id ? "B:" + actionRow.branch_id : "—")}</strong></div>
            <div><span>Financial Year</span><strong>${esc(actionRow.financial_year || "—")}</strong></div>
            <div><span>Record Code / ID</span><strong class="aud-mono">${esc(actionRow.record_code || actionRow.record_id || "—")}</strong></div>
            <div><span>IP Address</span><strong class="aud-mono">${esc(actionRow.ip_address || "—")}</strong></div>
          </div>
          <h4 style="margin:0 0 8px;font-size:12px;letter-spacing:.05em;color:#274663;text-transform:uppercase;">Changed Fields (Old Value → New Value)</h4>
          <table class="aud-diff-table">
            <thead><tr><th>Field</th><th>Old Value</th><th>New Value</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          ${actionRow.user_agent ? `<p style="margin-top:14px;font-size:11px;color:#667f96;"><strong>Browser / Device:</strong> ${esc(actionRow.user_agent)}</p>` : ""}
        </div>
      </div>`;

    document.body.appendChild(backdrop);
    backdrop.querySelector("#audDiffCloseBtn")?.addEventListener("click", closeDiffDrawer);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeDiffDrawer(); });
  }

  function closeDiffDrawer() {
    document.getElementById("audDiffBackdrop")?.remove();
  }

  function mount(hostEl, options = {}) {
    if (!hostEl) return null;
    const scope = options.scope === "me" ? "me" : "admin";
    const apiBase = scope === "me" ? "/api/activity/me" : "/api/admin/activity";
    const state = {
      tab: options.initialTab === "actions" ? "actions" : "logins",
      from: "",
      to: "",
      userId: "",
      formCode: "",
      eventType: "",
      sessionId: "",
      q: "",
      page: 1,
      limit: 50,
      lastActions: [],
      formCodes: [],
      loading: false
    };

    const uidPrefix = "aud_" + Math.random().toString(36).slice(2, 8);
    hostEl.innerHTML = `
      <div class="aud-wrap" id="${uidPrefix}_root">
        <div class="aud-kpi-row">
          <div class="aud-kpi is-navy"><small>LOGINS (FILTERED)</small><strong data-kpi="totalLogins">0</strong><em>Session entries found</em></div>
          <div class="aud-kpi is-green"><small>ACTIVE SESSIONS</small><strong data-kpi="activeCount">0</strong><em>Currently signed in</em></div>
          <div class="aud-kpi"><small>FORM ACTIONS</small><strong data-kpi="totalActions">0</strong><em>Saves, deletes &amp; exports</em></div>
          <div class="aud-kpi is-amber"><small>VIEW SCOPE</small><strong style="font-size:14px;padding-top:4px;">${scope === "me" ? "MY ACCOUNT" : "ALL USERS"}</strong><em>${scope === "me" ? "Personal login & action trail" : "System-wide AUD-01 audit"}</em></div>
        </div>

        <form class="aud-toolbar" data-role="filterForm" autocomplete="off">
          <div class="aud-field">
            <label for="${uidPrefix}_from">From Date / Time</label>
            <input id="${uidPrefix}_from" name="from" type="datetime-local">
          </div>
          <div class="aud-field">
            <label for="${uidPrefix}_to">To Date / Time</label>
            <input id="${uidPrefix}_to" name="to" type="datetime-local">
          </div>
          ${scope === "admin" ? `<div class="aud-field">
            <label for="${uidPrefix}_user">User ID / Username</label>
            <input id="${uidPrefix}_user" name="userId" type="text" placeholder="e.g. admin or 1">
          </div>` : ""}
          <div class="aud-field">
            <label for="${uidPrefix}_formCode">Form Code</label>
            <select id="${uidPrefix}_formCode" name="formCode">
              <option value="">All Forms</option>
            </select>
          </div>
          <div class="aud-field">
            <label for="${uidPrefix}_eventType">Action Type</label>
            <select id="${uidPrefix}_eventType" name="eventType">
              <option value="">All Actions</option>
              <option value="LOGIN_SUCCESS">LOGIN_SUCCESS</option>
              <option value="LOGIN_FAILED">LOGIN_FAILED</option>
              <option value="LOGOUT">LOGOUT</option>
              <option value="CREATE">CREATE</option>
              <option value="UPDATE">UPDATE</option>
              <option value="DELETE">DELETE</option>
              <option value="BULK_DELETE">BULK_DELETE</option>
              <option value="STATUS_CHANGE">STATUS_CHANGE</option>
              <option value="EXCEL_IMPORT">EXCEL_IMPORT</option>
              <option value="EXCEL_EXPORT">EXCEL_EXPORT</option>
              <option value="APPROVE">APPROVE</option>
              <option value="REJECT">REJECT</option>
            </select>
          </div>
          <div class="aud-field is-wide">
            <label for="${uidPrefix}_q">Search</label>
            <input id="${uidPrefix}_q" name="q" type="text" placeholder="Record code, summary, user...">
          </div>
          <div class="aud-toolbar-actions">
            <button type="submit" class="aud-btn is-primary">Apply Filter</button>
            <button type="button" class="aud-btn" data-action="reset">Reset</button>
            <button type="button" class="aud-btn is-export" data-action="export">Export Excel (.xlsx)</button>
          </div>
        </form>

        <div class="aud-tabs">
          <div class="aud-tab-group" role="tablist">
            <button type="button" role="tab" class="aud-tab is-active" data-tab="logins">01 · Login Sessions</button>
            <button type="button" role="tab" class="aud-tab" data-tab="actions">02 · Form Activity Trail</button>
          </div>
          <div data-role="sessionChipWrap"></div>
        </div>

        <div class="aud-status" data-role="status" role="status"></div>

        <div data-panel="logins">
          <div class="aud-table-wrap">
            <table class="aud-table">
              <thead>
                <tr>
                  <th>Login Time</th>
                  <th>Logout / Status</th>
                  <th>Duration</th>
                  <th>User ID / Name</th>
                  <th>Company / Branch</th>
                  <th>IP Address</th>
                  <th>Actions in Session</th>
                </tr>
              </thead>
              <tbody data-role="loginsBody"><tr><td colspan="7" class="aud-empty">Loading login sessions…</td></tr></tbody>
            </table>
          </div>
        </div>

        <div data-panel="actions" hidden>
          <div class="aud-table-wrap">
            <table class="aud-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>User ID</th>
                  <th>Session</th>
                  <th>Branch</th>
                  <th>Form Code</th>
                  <th>Action</th>
                  <th>Record Code</th>
                  <th>Summary</th>
                  <th>Diff</th>
                </tr>
              </thead>
              <tbody data-role="actionsBody"><tr><td colspan="9" class="aud-empty">Loading form activity…</td></tr></tbody>
            </table>
          </div>
          <div class="aud-pager">
            <span data-role="pagerInfo">Page 1 of 1</span>
            <div class="aud-pager-btns">
              <button type="button" class="aud-btn" data-action="prevPage">← Prev</button>
              <button type="button" class="aud-btn" data-action="nextPage">Next →</button>
            </div>
          </div>
        </div>
      </div>`;

    const root = hostEl.querySelector(`#${uidPrefix}_root`);
    const form = root.querySelector('[data-role="filterForm"]');
    const statusEl = root.querySelector('[data-role="status"]');
    const loginsBody = root.querySelector('[data-role="loginsBody"]');
    const actionsBody = root.querySelector('[data-role="actionsBody"]');
    const sessionChipWrap = root.querySelector('[data-role="sessionChipWrap"]');
    const pagerInfo = root.querySelector('[data-role="pagerInfo"]');
    const formCodeSel = root.querySelector(`#${uidPrefix}_formCode`);

    function buildParams(extra = {}) {
      const p = new URLSearchParams();
      const merged = {
        from: state.from, to: state.to, userId: state.userId,
        formCode: state.formCode, eventType: state.eventType,
        sessionId: state.sessionId, q: state.q,
        page: state.page, limit: state.limit, ...extra
      };
      for (const [k, v] of Object.entries(merged)) {
        if (v !== "" && v !== null && v !== undefined) p.set(k, String(v));
      }
      return p.toString();
    }

    function setTab(tabName) {
      state.tab = tabName === "actions" ? "actions" : "logins";
      root.querySelectorAll(".aud-tab").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.tab === state.tab);
      });
      root.querySelector('[data-panel="logins"]').hidden = state.tab !== "logins";
      root.querySelector('[data-panel="actions"]').hidden = state.tab !== "actions";
    }

    function renderSessionChip() {
      if (!state.sessionId) {
        sessionChipWrap.replaceChildren();
        return;
      }
      sessionChipWrap.innerHTML = `<span class="aud-filter-chip">Session: <span class="aud-mono">${esc(state.sessionId.slice(0, 12))}…</span> <button type="button" data-action="clearSession" title="Clear session filter">×</button></span>`;
    }

    function updateFormCodeOptions(codes) {
      if (!Array.isArray(codes) || !codes.length) return;
      const current = formCodeSel.value;
      const merged = [...new Set(["AUTH", "AUD-01", "ADM-01", "VHC-01", "GL-01", "GST-001", "TAX-01", "VCH-PUR", "VCH-SAL", "LDM-01", "CST-01", "PRT-01", "DEP-01", "EMP-01", "BUD-01", "DOC-01", "BRN-01", "CMP-01", ...codes])].sort();
      formCodeSel.innerHTML = `<option value="">All Forms</option>` + merged.map((c) => `<option value="${esc(c)}"${c === current ? " selected" : ""}>${esc(c)}</option>`).join("");
    }

    function setStatus(text, isErr = false) {
      statusEl.textContent = text || "";
      statusEl.className = "aud-status" + (isErr ? " is-error" : "");
    }

    async function refresh() {
      state.loading = true;
      setStatus("Loading audit trail…");
      renderSessionChip();
      try {
        const [sessRes, actRes] = await Promise.all([
          apiFetch(`${apiBase}/logins?${buildParams({ limit: 150, sessionId: "" })}`),
          apiFetch(`${apiBase}/actions?${buildParams()}`)
        ]);
        const sessions = sessRes.sessions || [];
        const actions = actRes.actions || [];
        state.lastActions = actions;
        updateFormCodeOptions(actRes.formCodes || []);

        root.querySelector('[data-kpi="totalLogins"]').textContent = String(sessRes.totalLogins ?? sessions.length);
        root.querySelector('[data-kpi="activeCount"]').textContent = String(sessRes.activeCount ?? 0);
        root.querySelector('[data-kpi="totalActions"]').textContent = String(actRes.total ?? actions.length);

        loginsBody.innerHTML = sessions.length
          ? sessions.map((s) => `
            <tr>
              <td>${esc(fmtDateTime(s.loginTime))}</td>
              <td>${s.isActive ? `<span class="aud-badge is-active">ACTIVE</span>` : `${esc(fmtDateTime(s.logoutTime || s.lastEventTime))} <span class="${badgeClass(s.status)}">${esc(s.status)}</span>`}</td>
              <td class="aud-mono">${esc(s.durationLabel || "—")}</td>
              <td><strong>${esc(s.fullName || s.username || s.userId || "—")}</strong><br><small class="aud-mono" style="color:#5c768e;">ID: ${esc(s.userId || "—")} · ${esc(s.username || "—")}</small></td>
              <td>${esc(s.companyId ? "C:" + s.companyId : "GLOBAL")} / ${esc(s.branchId ? "B:" + s.branchId : "—")}</td>
              <td class="aud-mono">${esc(s.ipAddress || "—")}</td>
              <td><button type="button" class="aud-link-btn" data-view-session="${esc(s.sessionId)}">View Actions (${esc(s.actionsCount || 0)})</button></td>
            </tr>`).join("")
          : `<tr><td colspan="7" class="aud-empty">No login sessions match these filters.</td></tr>`;

        actionsBody.innerHTML = actions.length
          ? actions.map((a, idx) => {
              const hasDiff = a.changed_fields && Object.keys(a.changed_fields).length > 0;
              return `<tr class="is-clickable" data-action-idx="${idx}">
                <td style="white-space:nowrap;">${esc(fmtDateTime(a.event_time))}</td>
                <td class="aud-mono">${esc(a.username || a.user_id || "—")}</td>
                <td class="aud-mono">${esc(a.session_id ? a.session_id.slice(0, 8) : "—")}</td>
                <td class="aud-mono">${esc(a.branch_id ? "B:" + a.branch_id : "—")}</td>
                <td class="aud-mono"><strong>${esc(a.form_code || "—")}</strong></td>
                <td><span class="${badgeClass(a.event_type)}">${esc(a.event_type || "—")}</span></td>
                <td class="aud-mono">${esc(a.record_code || a.record_id || "—")}</td>
                <td>${esc(a.summary || "—")}</td>
                <td>${hasDiff ? `<button type="button" class="aud-link-btn" data-diff-idx="${idx}">View Diff</button>` : "—"}</td>
              </tr>`;
            }).join("")
          : `<tr><td colspan="9" class="aud-empty">No activity records match these filters.</td></tr>`;

        const totalPages = Math.max(1, Number(actRes.totalPages || 1));
        pagerInfo.textContent = `Page ${actRes.page || 1} of ${totalPages} (${actRes.total || 0} records)`;
        root.querySelector('[data-action="prevPage"]').disabled = (actRes.page || 1) <= 1;
        root.querySelector('[data-action="nextPage"]').disabled = (actRes.page || 1) >= totalPages;

        setStatus(`Updated ${new Date().toLocaleTimeString("en-IN")}.`);
      } catch (err) {
        setStatus(err.message || "Failed to load audit log.", true);
      } finally {
        state.loading = false;
      }
    }

    function readFilters() {
      const fd = new FormData(form);
      state.from = String(fd.get("from") || "").trim();
      state.to = String(fd.get("to") || "").trim();
      if (scope === "admin") state.userId = String(fd.get("userId") || "").trim();
      state.formCode = String(fd.get("formCode") || "").trim();
      state.eventType = String(fd.get("eventType") || "").trim();
      state.q = String(fd.get("q") || "").trim();
      state.page = 1;
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      readFilters();
      refresh();
    });

    root.addEventListener("click", (e) => {
      const tabBtn = e.target.closest(".aud-tab");
      if (tabBtn) {
        setTab(tabBtn.dataset.tab);
        return;
      }
      const sessBtn = e.target.closest("[data-view-session]");
      if (sessBtn) {
        state.sessionId = sessBtn.dataset.viewSession || "";
        state.page = 1;
        setTab("actions");
        refresh();
        return;
      }
      const actBtn = e.target.closest("[data-action]");
      if (actBtn) {
        const act = actBtn.dataset.action;
        if (act === "reset") {
          form.reset();
          state.from = ""; state.to = ""; state.userId = ""; state.formCode = "";
          state.eventType = ""; state.sessionId = ""; state.q = ""; state.page = 1;
          refresh();
        } else if (act === "clearSession") {
          state.sessionId = "";
          state.page = 1;
          refresh();
        } else if (act === "prevPage") {
          if (state.page > 1) { state.page--; refresh(); }
        } else if (act === "nextPage") {
          state.page++;
          refresh();
        } else if (act === "export") {
          readFilters();
          const url = `${apiBase}/export.xlsx?${buildParams({ limit: 200, page: 1 })}`;
          window.location.assign(url);
        }
        return;
      }
      const diffBtn = e.target.closest("[data-diff-idx]");
      if (diffBtn) {
        const row = state.lastActions[Number(diffBtn.dataset.diffIdx)];
        if (row) openDiffDrawer(row);
        return;
      }
      const rowEl = e.target.closest("tr[data-action-idx]");
      if (rowEl) {
        const row = state.lastActions[Number(rowEl.dataset.actionIdx)];
        if (row) openDiffDrawer(row);
      }
    });

    setTab(state.tab);
    refresh();
    return { refresh, setTab, getState: () => ({ ...state }) };
  }

  function openModal(options = {}) {
    closeModal();
    const scope = options.scope === "admin" && window.erpCurrentUser?.is_super_admin ? "admin" : "me";
    const backdrop = document.createElement("div");
    backdrop.className = "aud-modal-backdrop";
    backdrop.id = "audModalBackdrop";
    backdrop.innerHTML = `
      <div class="aud-modal-shell" role="dialog" aria-modal="true" aria-label="User Login and Activity Audit Trail">
        <div class="aud-modal-head">
          <div>
            <h2>${scope === "me" ? "My Activity &amp; Login Sessions" : "AUD-01 · User Login History &amp; Form Activity Trail"}</h2>
            <small>${scope === "me" ? "Personal login sessions, timestamps, and form actions under your User ID." : "Date-wise and time-wise audit trail across all users, sessions, and ERP forms."}</small>
          </div>
          <div class="aud-modal-head-actions">
            ${window.erpCurrentUser?.is_super_admin ? `<a href="/admin.html?view=audit">Open in Admin Panel →</a>` : ""}
            <button type="button" class="aud-modal-close" id="audModalCloseBtn">CLOSE</button>
          </div>
        </div>
        <div class="aud-modal-body" id="audModalHost"></div>
      </div>`;
    document.body.appendChild(backdrop);
    backdrop.querySelector("#audModalCloseBtn")?.addEventListener("click", closeModal);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeModal(); });
    mount(backdrop.querySelector("#audModalHost"), { scope, initialTab: options.initialTab || "logins" });
  }

  function closeModal() {
    closeDiffDrawer();
    document.getElementById("audModalBackdrop")?.remove();
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (document.getElementById("audDiffBackdrop")) closeDiffDrawer();
      else if (document.getElementById("audModalBackdrop")) closeModal();
    }
  });

  window.ErpActivityAudit = {
    mount,
    openModal,
    closeModal,
    openDiffDrawer,
    closeDiffDrawer,
    fmtDateTime,
    fmtTimeShort
  };
})();
