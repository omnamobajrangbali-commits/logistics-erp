"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const api = async (url, opts = {}) => {
    const cid = document.documentElement.dataset.activeCompanyId || "";
    const headers = { ...(opts.headers || {}) };
    if (cid) headers["x-company-id"] = cid;
    if (opts.body && typeof opts.body === "string") headers["Content-Type"] = "application/json";
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opts, headers });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) throw Error(d.message || "Request failed");
    return d;
  };

  const comboFields = ["department_code", "department_name", "description", "department_head_name"];

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function open(opts = {}) {
    if (!document.documentElement.dataset.activeCompanyId) {
      console.error("[DEP-01] Active company ID is missing.");
      return false;
    }
    const wm = window.erpWindowManager;
    if (!wm) {
      console.error("[DEP-01] Window manager is unavailable.");
      return false;
    }
    if (wm.shouldAutoNewTab("DEP-01", opts)) {
      window.erpLaunchInNewTab?.("DEP-01");
      return true;
    }
    const existing = wm.getBody("DEP-01");
    if (existing?.querySelector("#depMaster") && !opts.forceReload) {
      wm.focus("DEP-01");
      return true;
    }
    const host = wm.mount("DEP-01", {
      title: "MASTER · DEPARTMENT MASTER",
      tcode: "DEP-01",
      module: "MST",
      fresh: true
    });
    if (!host) {
      console.error("[DEP-01] Could not mount Department Master window.");
      return false;
    }

    host.innerHTML = `
      <section class="dep-window" id="depMaster" aria-label="Department Master">
        <header class="dep-topbar">
          <div class="dep-title-group">
            <span class="dep-code-tag">DEP-01</span>
            <h2>Department Master</h2>
            <span class="dep-top-sep" aria-hidden="true">|</span>
            <span class="dep-top-count" id="depTopCount">0 Records</span>
          </div>
          <div class="dep-top-actions">
            <div class="dep-view-tabs" role="tablist" aria-label="Department Master views">
              <button type="button" class="dep-vtab" id="depTabForm" role="tab" aria-selected="false">[F4] Entry Form</button>
              <button type="button" class="dep-vtab is-active" id="depTabReg" role="tab" aria-selected="true">[F5] Register</button>
            </div>
            <button type="button" id="depClose" class="dep-close-btn">Close ×</button>
          </div>
        </header>

        <div id="depNotice" class="dep-notice" role="status" aria-live="polite" hidden></div>

        <!-- VIEW 1: [F5] FULL-WIDTH TABULAR REGISTER -->
        <div class="dep-view" id="depRegView" role="tabpanel" aria-labelledby="depTabReg">
          <div class="dep-reg-toolbar">
            <div class="dep-reg-filters">
              <input id="depSearch" name="dep_search" class="dep-search-input" type="search" aria-label="Search departments by code, name, or head" placeholder="Search code, department name, head…">
              <select id="depFilter" name="dep_status_filter" class="dep-filter-select" aria-label="Filter departments by status">
                <option value="">All Status</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
              <button type="button" id="depRefresh" class="dep-btn">Refresh</button>
              <button type="button" id="depBulkDeact" class="dep-btn dep-btn-danger" disabled>Mark Inactive (0)</button>
              <button type="button" id="depBulkDel" class="dep-btn dep-btn-del-solid" disabled>Delete Selected (0)</button>
            </div>
            <div class="dep-reg-actions">
              <button type="button" id="depTemplate" class="dep-btn">↓ Template (.xlsx)</button>
              <button type="button" id="depExport" class="dep-btn dep-btn-excel">↓ Export Excel</button>
              <button type="button" id="depOpenUpload" class="dep-btn">↑ Upload Excel</button>
              <button type="button" id="depAddFromReg" class="dep-btn dep-btn-primary">+ New Department [F4]</button>
            </div>
          </div>

          <div id="depBulkBar" class="dep-bulk-bar" hidden>
            <div class="dep-bulk-left">
              <span id="depBulkCount" class="dep-bulk-count">0</span>
              <span id="depBulkLabel">department(s) selected</span>
            </div>
            <div class="dep-bulk-actions">
              <button type="button" id="depBulkClear" class="dep-btn dep-btn-sm">Clear Selection</button>
              <button type="button" id="depBulkBarDeact" class="dep-btn dep-btn-danger dep-btn-sm">Mark Inactive</button>
              <button type="button" id="depBulkBarDel" class="dep-btn dep-btn-del-solid dep-btn-sm">Delete Selected</button>
            </div>
          </div>

          <div class="dep-table-wrap">
            <table class="dep-table" aria-label="Department Register">
              <thead>
                <tr>
                  <th class="col-num">#</th>
                  <th class="col-chk">
                    <input type="checkbox" id="depCheckAll" name="dep_check_all" aria-label="Select all departments">
                  </th>
                  <th class="col-code">Code</th>
                  <th class="col-name">Department Name</th>
                  <th class="col-head">Department Head</th>
                  <th class="col-desc">Description</th>
                  <th class="col-status">Status</th>
                  <th class="col-remarks">Remarks</th>
                  <th class="col-actions">Action</th>
                </tr>
              </thead>
              <tbody id="depTableBody"></tbody>
            </table>
          </div>

          <div class="dep-reg-foot">
            <span id="depCount">0 department(s)</span>
            <span>Click any row or Edit to open in Entry Form [F4]</span>
          </div>
        </div>

        <!-- VIEW 2: [F4] FLAT TALLY ENTRY FORM -->
        <div class="dep-view dep-form-view" id="depFormView" role="tabpanel" aria-labelledby="depTabForm" hidden>
          <div class="dep-form-wrap">
            <div class="dep-form-head">
              <div>
                <span class="dep-form-kicker" id="depMode">New Record</span>
                <h3 id="depHeading">Add Department</h3>
              </div>
              <div class="dep-form-head-right">
                <span class="dep-id-meta" id="depId">ID: Auto on save</span>
                <button type="button" class="dep-btn" id="depBackToReg">← Back to Register [F5]</button>
              </div>
            </div>

            <form id="depForm" novalidate>
              <div class="dep-sheet">
                <div class="dep-grid">
                  <div class="dep-field">
                    <label for="department_code">Department Code<span class="dep-req">*</span></label>
                    <div class="dep-combo">
                      <input type="text" id="department_code" name="department_code" class="dep-input" maxlength="40" required autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="e.g. ACC, FIN, HR, FLEET">
                      <button type="button" class="dep-combo-btn" data-toggle="department_code" tabindex="-1" aria-label="Show department code options">▾</button>
                      <div class="dep-suggest" data-for="department_code" role="listbox" hidden></div>
                    </div>
                  </div>

                  <div class="dep-field">
                    <label for="department_name">Department Name<span class="dep-req">*</span></label>
                    <div class="dep-combo">
                      <input type="text" id="department_name" name="department_name" class="dep-input" maxlength="160" required autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="e.g. Accounts, Fleet &amp; Vehicle Mgmt">
                      <button type="button" class="dep-combo-btn" data-toggle="department_name" tabindex="-1" aria-label="Show department name options">▾</button>
                      <div class="dep-suggest" data-for="department_name" role="listbox" hidden></div>
                    </div>
                  </div>

                  <div class="dep-field is-wide">
                    <label for="description">Description</label>
                    <div class="dep-combo">
                      <input type="text" id="description" name="description" class="dep-input" maxlength="1000" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Short description of department responsibilities">
                      <button type="button" class="dep-combo-btn" data-toggle="description" tabindex="-1" aria-label="Show description suggestions">▾</button>
                      <div class="dep-suggest" data-for="description" role="listbox" hidden></div>
                    </div>
                  </div>

                  <div class="dep-field">
                    <label for="department_head_name">Department Head (Optional)</label>
                    <div class="dep-combo">
                      <input type="text" id="department_head_name" name="department_head_name" class="dep-input" maxlength="180" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Search employee or + Create new">
                      <button type="button" class="dep-combo-btn" data-toggle="department_head_name" tabindex="-1" aria-label="Show department head options">▾</button>
                      <div class="dep-suggest" data-for="department_head_name" role="listbox" hidden></div>
                    </div>
                  </div>

                  <div class="dep-field">
                    <label for="dep_status">Status<span class="dep-req">*</span></label>
                    <select id="dep_status" name="status" class="dep-select">
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </div>

                  <div class="dep-field is-wide">
                    <label for="dep_remarks">Remarks (Optional)</label>
                    <textarea id="dep_remarks" name="remarks" class="dep-textarea" rows="3" maxlength="1000" placeholder="Optional remarks or linked module notes"></textarea>
                  </div>
                </div>
              </div>

              <div class="dep-form-actions">
                <div class="dep-act-left">
                  <button type="button" id="depNew" class="dep-btn">+ New Department</button>
                  <button type="button" id="depDeactivate" class="dep-btn dep-btn-danger" disabled>Mark Inactive</button>
                  <button type="button" id="depDeleteOne" class="dep-btn dep-btn-del-solid" disabled>Delete</button>
                </div>
                <div class="dep-act-right">
                  <button type="submit" id="depSaveBtn" class="dep-btn dep-btn-primary">Save Department [Ctrl+S]</button>
                </div>
              </div>
            </form>
          </div>
        </div>

        <footer class="dep-footer">
          <span>DEP-01 · Organization &amp; Administration</span>
          <span aria-hidden="true">|</span>
          <span>F4 Entry Form</span>
          <span aria-hidden="true">|</span>
          <span>F5 Register</span>
          <span aria-hidden="true">|</span>
          <span>Ctrl+S Save</span>
          <span aria-hidden="true">|</span>
          <span>Esc Close Menu</span>
        </footer>

        <!-- Excel Upload Modal -->
        <div class="dep-modal-bg" id="depModal" hidden>
          <div class="dep-modal" role="dialog" aria-modal="true" aria-label="Upload Excel to Department Master">
            <div class="dep-modal-head">
              <span>Upload Excel · Department Master (DEP-01)</span>
              <button type="button" class="dep-modal-x" id="depModalX" aria-label="Close upload modal">×</button>
            </div>
            <div class="dep-modal-body">
              <div class="dep-dropzone" id="depDrop" tabindex="0">
                <strong>Drag &amp; drop .xlsx, .xls, or .csv file here, or click to choose</strong>
                <span>Columns: department_code, department_name, description, department_head_name, status, remarks</span>
                <input type="file" id="depUpload" name="dep_excel_upload" aria-label="Choose Department Excel or CSV file" accept=".xlsx,.xls,.csv" hidden>
              </div>
              <div id="depImpResult" class="dep-imp-result" hidden></div>
            </div>
            <div class="dep-modal-foot">
              <button type="button" class="dep-btn" id="depModalClose">Close</button>
            </div>
          </div>
        </div>
      </section>
    `;

    let rows = [];
    let selected = null;
    let selectedIds = new Set();
    let lastCheckedIdx = -1;
    let employees = [];
    let pendingValues = [];
    let activeView = "register";

    const notice = (msg, bad = false) => {
      const n = $("depNotice");
      if (!n) return;
      if (!msg) {
        n.hidden = true;
        n.textContent = "";
        return;
      }
      n.textContent = msg;
      n.className = `dep-notice ${bad ? "is-error" : "is-ok"}`;
      n.hidden = false;
    };

    const switchView = (view, focusInput = false) => {
      activeView = view === "form" ? "form" : "register";
      const isForm = activeView === "form";
      $("depFormView").hidden = !isForm;
      $("depRegView").hidden = isForm;
      $("depTabForm").classList.toggle("is-active", isForm);
      $("depTabForm").setAttribute("aria-selected", isForm ? "true" : "false");
      $("depTabReg").classList.toggle("is-active", !isForm);
      $("depTabReg").setAttribute("aria-selected", !isForm ? "true" : "false");
      if (isForm && focusInput) {
        setTimeout(() => $("department_code")?.focus(), 20);
      }
    };

    const updateBulkBtn = () => {
      const count = selectedIds.size;
      const deactBtn = $("depBulkDeact");
      const delBtn = $("depBulkDel");
      const bar = $("depBulkBar");
      if (deactBtn) {
        deactBtn.textContent = `Mark Inactive (${count})`;
        deactBtn.disabled = count === 0;
      }
      if (delBtn) {
        delBtn.textContent = `Delete Selected (${count})`;
        delBtn.disabled = count === 0;
      }
      if (bar) {
        bar.hidden = count === 0;
        $("depBulkCount").textContent = String(count);
        $("depBulkLabel").textContent = `department${count === 1 ? "" : "s"} selected`;
      }
      const allChk = $("depCheckAll");
      if (allChk) {
        allChk.checked = rows.length > 0 && rows.every((r) => selectedIds.has(Number(r.department_id)));
        allChk.indeterminate = count > 0 && count < rows.length;
        allChk.disabled = rows.length === 0;
      }
      $("depTableBody")?.querySelectorAll("tr[data-id]").forEach((tr) => {
        const on = selectedIds.has(Number(tr.dataset.id));
        tr.classList.toggle("is-checked", on);
        const c = tr.querySelector(".dep-row-chk");
        if (c) c.checked = on;
      });
    };

    const fill = (row) => {
      selected = row || null;
      comboFields.forEach((k) => {
        const inp = $(k);
        if (inp) inp.value = row?.[k] || "";
      });
      $("dep_remarks").value = row?.remarks || "";
      $("dep_status").value = row?.status || "ACTIVE";
      $("depId").textContent = row ? `ID: #${row.department_id}` : "ID: Auto on save";
      $("depMode").textContent = row ? "Edit Record" : "New Record";
      $("depHeading").textContent = row ? `Edit: ${row.department_name}` : "Add Department";
      $("depDeactivate").disabled = !row || row.status === "INACTIVE";
      $("depDeleteOne").disabled = !row;
      $("depTableBody")?.querySelectorAll("tr[data-id]").forEach((tr) => {
        tr.classList.toggle("is-selected", Number(tr.dataset.id) === Number(row?.department_id));
      });
    };

    const renderTable = () => {
      const tbody = $("depTableBody");
      if (!tbody) return;
      tbody.replaceChildren();
      const totalLabel = `${rows.length} Record${rows.length === 1 ? "" : "s"}`;
      $("depTopCount").textContent = totalLabel;
      const activeCount = rows.filter((r) => r.status === "ACTIVE").length;
      $("depCount").textContent = `${rows.length} department(s) · ${activeCount} active`;

      if (!rows.length) {
        const tr = document.createElement("tr");
        tr.className = "dep-empty-row";
        tr.innerHTML = `<td colspan="9"><p>No departments match the current filter.</p><button type="button" class="dep-btn dep-btn-primary" id="depEmptyAdd">+ Add First Department</button></td>`;
        tbody.append(tr);
        $("depEmptyAdd")?.addEventListener("click", () => {
          notice("");
          fill(null);
          switchView("form", true);
        });
        updateBulkBtn();
        return;
      }

      rows.forEach((row, idx) => {
        const idNum = Number(row.department_id);
        const tr = document.createElement("tr");
        tr.dataset.id = String(idNum);
        tr.tabIndex = 0;
        if (selected && Number(selected.department_id) === idNum) tr.classList.add("is-selected");
        const stCls = row.status === "ACTIVE" ? "dep-st-active" : "dep-st-inactive";
        tr.innerHTML = `
          <td class="col-num">${idx + 1}</td>
          <td class="col-chk"><input type="checkbox" id="select_dep_${idNum}" name="select_dep_${idNum}" class="dep-row-chk" aria-label="Select department ${esc(row.department_code)}" ${selectedIds.has(idNum) ? "checked" : ""}></td>
          <td class="col-code">${esc(row.department_code)}</td>
          <td class="col-name">${esc(row.department_name)}</td>
          <td class="col-head">${esc(row.department_head_name || "—")}</td>
          <td class="col-desc">${esc(row.description || "—")}</td>
          <td class="col-status ${stCls}">${esc(row.status)}</td>
          <td class="col-remarks">${esc(row.remarks || "—")}</td>
          <td class="col-actions"><button type="button" class="dep-btn dep-btn-sm" data-edit="${idNum}" aria-label="Edit ${esc(row.department_name)}">Edit</button></td>
        `;
        const chkCell = tr.querySelector(".col-chk");
        const chk = tr.querySelector(".dep-row-chk");
        chkCell.addEventListener("click", (e) => e.stopPropagation());
        chk.addEventListener("click", (e) => {
          e.stopPropagation();
          const checked = chk.checked;
          if (e.shiftKey && lastCheckedIdx >= 0 && lastCheckedIdx !== idx) {
            const [from, to] = lastCheckedIdx < idx ? [lastCheckedIdx, idx] : [idx, lastCheckedIdx];
            for (let i = from; i <= to; i++) {
              const rid = Number(rows[i].department_id);
              if (checked) selectedIds.add(rid);
              else selectedIds.delete(rid);
            }
          } else {
            if (checked) selectedIds.add(idNum);
            else selectedIds.delete(idNum);
          }
          lastCheckedIdx = idx;
          updateBulkBtn();
        });
        tr.querySelector(`[data-edit="${idNum}"]`).addEventListener("click", (e) => {
          e.stopPropagation();
          notice("");
          fill(row);
          switchView("form", true);
        });
        tr.addEventListener("click", (e) => {
          if (e.target.closest(".col-chk, input.dep-row-chk")) return;
          notice("");
          fill(row);
          switchView("form", true);
        });
        tr.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            notice("");
            fill(row);
            switchView("form", true);
          }
        });
        tbody.append(tr);
      });
      updateBulkBtn();
    };

    const load = async () => {
      try {
        const d = await api(
          `/api/department-master?q=${encodeURIComponent($("depSearch").value.trim())}&status=${encodeURIComponent($("depFilter").value)}`
        );
        rows = d.rows || [];
        // prune deleted/filtered selection
        const valid = new Set(rows.map((r) => Number(r.department_id)));
        selectedIds = new Set([...selectedIds].filter((id) => valid.has(id)));
        renderTable();
      } catch (e) {
        notice(e.message, true);
      }
    };

    const hideAllSuggests = () => {
      $("depMaster")?.querySelectorAll(".dep-suggest").forEach((box) => {
        box.hidden = true;
      });
      comboFields.forEach((k) => {
        $(k)?.setAttribute("aria-expanded", "false");
      });
    };

    const showSuggestions = (input) => {
      const key = input.id;
      const box = $("depMaster").querySelector(`[data-for="${key}"]`);
      if (!box) return;
      const qRaw = input.value.trim();
      const q = qRaw.toLowerCase();
      const source =
        key === "department_head_name"
          ? employees.map((x) => x.employee_name)
          : rows.map((r) => r[key]);
      source.push(...pendingValues.filter((x) => x.field_key === key).map((x) => x.field_value));
      const vals = [...new Set(source.filter(Boolean))]
        .filter((v) => !q || String(v).toLowerCase().includes(q))
        .slice(0, 10);

      box.replaceChildren();
      vals.forEach((v) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = v;
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = () => {
          input.value = v;
          box.hidden = true;
          input.setAttribute("aria-expanded", "false");
        };
        box.append(b);
      });

      if (qRaw && !vals.some((v) => String(v).toLowerCase() === q)) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "dep-create";
        b.textContent = `+ Create "${qRaw}" (save option)`;
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = async () => {
          try {
            await api("/api/department-master/pending-values", {
              method: "POST",
              body: JSON.stringify({ field_key: key, field_value: qRaw })
            });
            pendingValues.push({ field_key: key, field_value: qRaw });
            input.value = qRaw;
            box.hidden = true;
            input.setAttribute("aria-expanded", "false");
            notice(`Saved option "${qRaw}". Complete and save the department when ready.`);
          } catch (err) {
            notice(err.message, true);
          }
        };
        box.append(b);
      }

      const hasItems = box.children.length > 0;
      box.hidden = !hasItems;
      input.setAttribute("aria-expanded", hasItems ? "true" : "false");
      if (hasItems) box.querySelector("button")?.classList.add("is-hi");
    };

    comboFields.forEach((k) => {
      const input = $(k);
      const box = $("depMaster").querySelector(`[data-for="${k}"]`);
      const toggle = $("depMaster").querySelector(`[data-toggle="${k}"]`);
      if (!input || !box) return;
      input.addEventListener("input", () => showSuggestions(input));
      input.addEventListener("focus", () => showSuggestions(input));
      input.addEventListener("blur", () => {
        setTimeout(() => {
          box.hidden = true;
          input.setAttribute("aria-expanded", "false");
        }, 160);
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          box.hidden = true;
          input.setAttribute("aria-expanded", "false");
          return;
        }
        if (!box.hidden) {
          const items = [...box.querySelectorAll("button")];
          if (!items.length) return;
          const idx = items.findIndex((el) => el.classList.contains("is-hi"));
          if (e.key === "ArrowDown") {
            e.preventDefault();
            items.forEach((el) => el.classList.remove("is-hi"));
            const next = items[(idx + 1) % items.length];
            next.classList.add("is-hi");
            next.scrollIntoView({ block: "nearest" });
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            items.forEach((el) => el.classList.remove("is-hi"));
            const prev = items[(idx - 1 + items.length) % items.length];
            prev.classList.add("is-hi");
            prev.scrollIntoView({ block: "nearest" });
          } else if (e.key === "Enter" && idx >= 0) {
            e.preventDefault();
            items[idx].click();
          }
        }
      });
      if (toggle) {
        toggle.onmousedown = (e) => e.preventDefault();
        toggle.onclick = () => {
          if (!box.hidden) {
            box.hidden = true;
            input.setAttribute("aria-expanded", "false");
            return;
          }
          hideAllSuggests();
          input.focus();
          showSuggestions(input);
        };
      }
    });

    const saveDepartment = async () => {
      const body = {};
      comboFields.forEach((k) => {
        body[k] = $(k).value.trim();
      });
      body.department_id = selected?.department_id || null;
      const emp = employees.find(
        (x) => String(x.employee_name || "").toLowerCase() === body.department_head_name.toLowerCase()
      );
      body.department_head_employee_id =
        emp?.employee_id ||
        (selected && selected.department_head_name === body.department_head_name
          ? selected.department_head_employee_id
          : null);
      body.status = $("dep_status").value;
      body.remarks = $("dep_remarks").value.trim();

      try {
        const d = await api("/api/department-master", { method: "POST", body: JSON.stringify(body) });
        await load();
        const saved = rows.find((r) => Number(r.department_id) === Number(d.row.department_id)) || d.row;
        fill(saved);
        notice(`Department saved: ${saved.department_code} — ${saved.department_name}`);
      } catch (err) {
        notice(err.message, true);
      }
    };

    // Event bindings
    $("depTabForm").onclick = () => switchView("form", true);
    $("depTabReg").onclick = () => switchView("register");
    $("depBackToReg").onclick = () => switchView("register");
    $("depAddFromReg").onclick = () => {
      notice("");
      fill(null);
      switchView("form", true);
    };
    $("depSearch").oninput = () => load();
    $("depFilter").onchange = () => load();
    $("depRefresh").onclick = () => {
      notice("");
      load();
    };
    const bulkDeactivate = async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      try {
        let done = 0;
        for (const id of ids) {
          await api(`/api/department-master?id=${id}`, { method: "DELETE" });
          done++;
        }
        selectedIds.clear();
        await load();
        notice(`${done} department(s) marked inactive.`);
      } catch (err) {
        notice(err.message, true);
      }
    };

    const bulkHardDelete = async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      const ok = window.erpBulkSelect?.confirmDelete
        ? await window.erpBulkSelect.confirmDelete({
            title: "Delete Selected Departments",
            count: ids.length,
            unit: "department",
            note: "This permanently removes the selected department(s) from the register.",
            confirmLabel: "Delete Permanently"
          })
        : true;
      if (!ok) return;
      try {
        const res = await api("/api/department-master/bulk-delete", {
          method: "POST",
          body: JSON.stringify({ ids })
        });
        selectedIds.clear();
        if (selected && ids.includes(Number(selected.department_id))) fill(null);
        await load();
        notice(res.message || `Deleted ${res.deletedCount || 0} department(s).`);
      } catch (err) {
        notice(err.message, true);
      }
    };

    $("depCheckAll").onchange = (e) => {
      if (e.target.checked) rows.forEach((r) => selectedIds.add(Number(r.department_id)));
      else selectedIds.clear();
      lastCheckedIdx = -1;
      updateBulkBtn();
    };
    $("depBulkClear").onclick = () => {
      selectedIds.clear();
      lastCheckedIdx = -1;
      updateBulkBtn();
    };
    $("depBulkDeact").onclick = bulkDeactivate;
    $("depBulkBarDeact").onclick = bulkDeactivate;
    $("depBulkDel").onclick = bulkHardDelete;
    $("depBulkBarDel").onclick = bulkHardDelete;

    $("depNew").onclick = () => {
      $("depForm").reset();
      fill(null);
      notice("");
      $("department_code").focus();
    };
    $("depClose").onclick = () => wm.close("DEP-01");
    $("depForm").onsubmit = (e) => {
      e.preventDefault();
      saveDepartment();
    };
    $("depDeactivate").onclick = async () => {
      if (!selected) return;
      try {
        await api(`/api/department-master?id=${selected.department_id}`, { method: "DELETE" });
        await load();
        fill(null);
        notice("Department marked inactive.");
      } catch (e) {
        notice(e.message, true);
      }
    };
    $("depDeleteOne").onclick = async () => {
      if (!selected) return;
      const ok = window.erpBulkSelect?.confirmDelete
        ? await window.erpBulkSelect.confirmDelete({
            title: "Delete Department",
            count: 1,
            unit: "department",
            note: `Permanently delete "${selected.department_code} — ${selected.department_name}"?`,
            confirmLabel: "Delete Permanently"
          })
        : true;
      if (!ok) return;
      try {
        await api(`/api/department-master?id=${selected.department_id}&hard=1`, { method: "DELETE" });
        selectedIds.delete(Number(selected.department_id));
        await load();
        fill(null);
        switchView("register");
        notice("Department deleted permanently.");
      } catch (e) {
        notice(e.message, true);
      }
    };

    // Downloads & Excel Upload Modal
    const downloadBlob = async (url, fallback) => {
      const cid = document.documentElement.dataset.activeCompanyId || "";
      const headers = cid ? { "x-company-id": cid } : {};
      const r = await fetch(url, { credentials: "same-origin", cache: "no-store", headers });
      if (!r.ok) throw Error("Excel download failed");
      const blob = await r.blob();
      const a = document.createElement("a");
      const u = URL.createObjectURL(blob);
      a.href = u;
      a.download = fallback;
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1500);
    };
    $("depTemplate").onclick = () =>
      downloadBlob("/api/department-master?format=template", "Department_Master_Template.xlsx").catch((e) =>
        notice(e.message, true)
      );
    $("depExport").onclick = () =>
      downloadBlob("/api/department-master?format=xlsx", "Department_Register.xlsx").catch((e) =>
        notice(e.message, true)
      );

    const modal = $("depModal");
    const drop = $("depDrop");
    const uploadInput = $("depUpload");
    const impResult = $("depImpResult");
    const closeModal = () => {
      modal.hidden = true;
      uploadInput.value = "";
    };
    const processUploadFile = async (file) => {
      if (!file) return;
      impResult.hidden = false;
      impResult.textContent = `Uploading ${file.name}…`;
      try {
        let result;
        if (file.name.toLowerCase().endsWith(".csv")) {
          const txt = await file.text();
          const lines = txt
            .split(/\r?\n/)
            .filter(Boolean)
            .map(
              (line) =>
                line.match(/(".*?"|[^,]+)(?=,|$)/g)?.map((v) => v.replace(/^"|"$/g, "").replace(/""/g, '"')) || []
            );
          const hs = (lines.shift() || []).map((x) => x.trim().toLowerCase());
          const data = lines.map((line) => Object.fromEntries(hs.map((h, i) => [h, line[i] || ""])));
          result = await api("/api/department-master/import", {
            method: "POST",
            body: JSON.stringify({ rows: data })
          });
        } else {
          const b64 = arrayBufferToBase64(await file.arrayBuffer());
          result = await api("/api/department-master/import", {
            method: "POST",
            body: JSON.stringify({ workbookBase64: b64 })
          });
        }
        await load();
        let html = `<strong>Import complete:</strong> ${esc(result.inserted)} added, ${esc(result.updated)} updated, ${esc(result.errors.length)} row error(s).`;
        if (result.errors.length) {
          html +=
            `<table class="dep-err-table"><thead><tr><th>Row #</th><th>Message</th></tr></thead><tbody>` +
            result.errors
              .slice(0, 40)
              .map((er) => `<tr><td>${esc(er.row)}</td><td>${esc(er.message)}</td></tr>`)
              .join("") +
            `</tbody></table>`;
        }
        impResult.innerHTML = html;
        notice(
          `Import done: ${result.inserted} added, ${result.updated} updated, ${result.errors.length} error(s).`,
          result.errors.length > 0 && result.inserted === 0 && result.updated === 0
        );
      } catch (err) {
        impResult.textContent = err.message;
        notice(err.message, true);
      } finally {
        uploadInput.value = "";
      }
    };

    $("depOpenUpload").onclick = () => {
      impResult.hidden = true;
      impResult.replaceChildren();
      modal.hidden = false;
    };
    $("depModalX").onclick = closeModal;
    $("depModalClose").onclick = closeModal;
    drop.onclick = () => uploadInput.click();
    drop.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        uploadInput.click();
      }
    };
    drop.ondragover = (e) => {
      e.preventDefault();
      drop.classList.add("is-over");
    };
    drop.ondragleave = () => drop.classList.remove("is-over");
    drop.ondrop = (e) => {
      e.preventDefault();
      drop.classList.remove("is-over");
      processUploadFile(e.dataTransfer?.files?.[0]);
    };
    uploadInput.onchange = () => processUploadFile(uploadInput.files?.[0]);

    // Scoped keyboard shortcuts (F4 Entry Form, F5 Register, Ctrl+S Save)
    const onKeyDown = (e) => {
      const root = $("depMaster");
      if (!root || !root.isConnected) {
        document.removeEventListener("keydown", onKeyDown);
        return;
      }
      if (root.offsetParent === null) return;
      if (e.key === "F4") {
        e.preventDefault();
        switchView("form", true);
      } else if (e.key === "F5") {
        e.preventDefault();
        switchView("register");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && activeView === "form") {
        e.preventDefault();
        saveDepartment();
      } else if (e.key === "Escape" && !modal.hidden) {
        e.preventDefault();
        closeModal();
      }
    };
    document.addEventListener("keydown", onKeyDown);

    api("/api/employees")
      .then((ed) => {
        employees = ed.employees || [];
      })
      .catch(() => {});
    api("/api/department-master/pending-values")
      .then((d) => {
        pendingValues = d.rows || [];
      })
      .catch(() => {});

    fill(null);
    load();
    switchView("register");
    return true;
  }

  window.erpDepartmentMaster = { open };
})();