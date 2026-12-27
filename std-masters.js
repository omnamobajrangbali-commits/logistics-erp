"use strict";
(() => {
  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function activeCid() {
    return document.documentElement.dataset.activeCompanyId || "";
  }

  async function apiFetch(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const cid = activeCid();
    if (cid) headers["x-company-id"] = cid;
    if (opts.body && typeof opts.body === "string") headers["Content-Type"] = "application/json";
    const res = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status})`);
    return data;
  }

  async function downloadFile(url, fallbackName, postBody = null) {
    const cid = activeCid();
    const headers = {};
    if (cid) headers["x-company-id"] = cid;
    const opts = { credentials: "same-origin", cache: "no-store", headers };
    if (postBody) {
      opts.method = "POST";
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(postBody);
    }
    const res = await fetch(url, opts);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || "Excel download failed");
    }
    const blob = await res.blob();
    const a = document.createElement("a");
    const u = URL.createObjectURL(blob);
    a.href = u;
    a.download = fallbackName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1500);
  }

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function open(slug, opts = {}) {
    const schemas = window.erpStdMasterSchemas;
    const schema = schemas?.BY_SLUG?.[slug];
    if (!schema) {
      console.error("[STD-MST] Unknown master slug:", slug);
      return false;
    }
    if (!activeCid()) {
      console.error("[STD-MST] Active company ID missing");
      return false;
    }
    const wm = window.erpWindowManager;
    if (!wm) return false;
    const winCode = schema.code;
    if (wm.shouldAutoNewTab?.(winCode, opts)) {
      window.erpLaunchInNewTab?.(winCode);
      return true;
    }
    const existing = wm.getBody(winCode);
    if (existing?.querySelector(`[data-std-slug="${slug}"]`) && !opts.forceReload) {
      wm.focus(winCode);
      return true;
    }
    const host = wm.mount(winCode, {
      title: `MASTER · ${schema.title.toUpperCase()}`,
      tcode: winCode,
      module: "MST",
      fresh: true
    });
    if (!host) return false;

    const uid = `smx_${slug}_${Math.random().toString(36).slice(2, 7)}`;
    let rows = [];
    let selected = null;
    let optionsMap = {};
    const fieldValues = {};

    const fieldHtml = (f) => {
      const fid = `${uid}_${f.key}`;
      const lbl = `<label for="${fid}">${esc(f.label)}${f.req ? '<span class="smx-req">*</span>' : ""}</label>`;
      const wideCls = f.wide || f.type === "textarea" ? " is-wide" : "";
      if (f.type === "textarea") {
        return `<div class="smx-field${wideCls}">${lbl}<textarea id="${fid}" name="${esc(f.key)}" class="smx-textarea" rows="2" placeholder="${esc(f.placeholder || "")}"></textarea></div>`;
      }
      if (f.type === "select") {
        const optsHtml = [`<option value="">-- Select --</option>`]
          .concat((f.options || []).map((o) => `<option value="${esc(o)}">${esc(o)}</option>`))
          .join("");
        return `<div class="smx-field${wideCls}">${lbl}<select id="${fid}" name="${esc(f.key)}" class="smx-select">${optsHtml}</select></div>`;
      }
      if (f.type === "combo" || f.type === "multicombo") {
        return `
          <div class="smx-field${wideCls}">
            ${lbl}
            <div class="smx-combo" data-combo-key="${esc(f.key)}" data-combo-multi="${f.type === "multicombo" ? "1" : "0"}">
              <div class="smx-chips" id="${fid}_chips"></div>
              <div class="smx-combo-row">
                <input type="text" id="${fid}" name="${esc(f.key)}" class="smx-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="${esc(f.placeholder || (f.type === "multicombo" ? "Search or + Create multiple..." : "Search or + Create..."))}">
                <button type="button" class="smx-combo-btn" id="${fid}_btn" tabindex="-1" aria-label="Show ${esc(f.label)} options">▾</button>
              </div>
              <div class="smx-dd" id="${fid}_dd" role="listbox" hidden></div>
            </div>
          </div>`;
      }
      const typeAttr = f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "time" ? "time" : "text";
      const minAttr = f.min !== undefined ? ` min="${esc(f.min)}"` : "";
      const maxAttr = f.max !== undefined ? ` max="${esc(f.max)}"` : "";
      const stepAttr = f.step !== undefined ? ` step="${esc(f.step)}"` : "";
      return `<div class="smx-field${wideCls}">${lbl}<input type="${typeAttr}" id="${fid}" name="${esc(f.key)}" class="smx-input"${minAttr}${maxAttr}${stepAttr} placeholder="${esc(f.placeholder || "")}"></div>`;
    };

    host.innerHTML = `
      <section class="ef-window smx-shell" data-std-slug="${esc(slug)}" id="${uid}_shell">
        <header class="smx-topbar">
          <div class="smx-title-group">
            <span class="smx-code">${esc(schema.code)}</span>
            <h2>${esc(schema.title)}</h2>
            <span class="smx-count" id="${uid}_topCount">0 RECORDS</span>
          </div>
          <div class="smx-top-actions">
            <button type="button" class="smx-btn-top" id="${uid}_tplBtn">↓ Template (.xlsx)</button>
            <button type="button" class="smx-btn-top is-xls" id="${uid}_expBtn">↓ Export Data (.xlsx)</button>
            <button type="button" class="smx-btn-top" id="${uid}_impBtn">↑ Upload Excel</button>
            <button type="button" class="smx-btn-top is-close" id="${uid}_closeBtn">Close ×</button>
          </div>
        </header>

        <div class="smx-body">
          <aside class="smx-list-pane" aria-label="${esc(schema.title)} register">
            <div class="smx-list-filter">
              <input type="search" id="${uid}_search" name="std_search_${esc(slug)}" aria-label="Search ${esc(schema.title)}" placeholder="Search code or name...">
              <select id="${uid}_statusFilter" name="std_status_${esc(slug)}" aria-label="Filter by status">
                <option value="">All Status</option>
                <option value="ACTIVE">Active</option>
                <option value="DRAFT">Draft</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </div>
            <div class="smx-list-rows" id="${uid}_rows"></div>
            <div class="smx-list-foot" id="${uid}_foot">0 record(s)</div>
          </aside>

          <main class="smx-edit-pane">
            <div class="smx-edit-head">
              <div>
                <span class="smx-mode" id="${uid}_mode">NEW RECORD</span>
                <h3 id="${uid}_heading">New ${esc(schema.title.replace(/ Master$/i, ""))}</h3>
              </div>
              <span class="smx-id-box" id="${uid}_idBox">${esc(schema.idLabel.toUpperCase())}: AUTO</span>
            </div>

            <div class="smx-notice" id="${uid}_notice" hidden role="status" aria-live="polite"></div>

            <form id="${uid}_form" novalidate>
              <div class="smx-form-grid">
                ${schema.fields.map(fieldHtml).join("")}
                <div class="smx-audit-row">
                  <div class="smx-field">
                    <label for="${uid}_status">Status<span class="smx-req">*</span></label>
                    <select id="${uid}_status" name="status" class="smx-select">
                      <option value="ACTIVE">Active</option>
                      <option value="DRAFT">Draft</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </div>
                  <div class="smx-field">
                    <label for="${uid}_effective_date">Effective Date</label>
                    <input type="date" id="${uid}_effective_date" name="effective_date" class="smx-input">
                  </div>
                  <div class="smx-field">
                    <label for="${uid}_evidence_ref">Evidence Ref</label>
                    <input type="text" id="${uid}_evidence_ref" name="evidence_ref" class="smx-input" placeholder="Approval / Doc Ref (Optional)">
                  </div>
                  <div class="smx-field is-wide">
                    <label for="${uid}_remarks">Remarks (Optional)</label>
                    <textarea id="${uid}_remarks" name="remarks" class="smx-textarea" rows="2" placeholder="Optional remarks"></textarea>
                  </div>
                </div>
              </div>

              <div class="smx-form-actions">
                <div class="smx-act-left">
                  <button type="button" class="smx-btn" id="${uid}_newBtn">+ New Record</button>
                  <button type="button" class="smx-btn is-danger" id="${uid}_delBtn" disabled>Mark Inactive</button>
                </div>
                <div class="smx-act-right">
                  <button type="button" class="smx-btn is-draft" id="${uid}_draftBtn">Save as Draft</button>
                  <button type="submit" class="smx-btn is-save" id="${uid}_saveBtn">Save Record</button>
                </div>
              </div>
            </form>
          </main>
        </div>

        <footer class="smx-footer">
          <span>${esc(schema.code)} · GROUP ${esc(schema.group)}</span>
          <span>|</span>
          <span>Creatable Combo: type new value &rarr; + Create</span>
          <span>|</span>
          <span>Excel Import validates &amp; saves as DRAFT</span>
        </footer>

        <div class="smx-modal-bg" id="${uid}_modal" hidden>
          <div class="smx-modal" role="dialog" aria-modal="true" aria-label="Upload Excel to ${esc(schema.title)}">
            <div class="smx-modal-head">
              <span>Upload Excel &middot; ${esc(schema.title)} (${esc(schema.code)})</span>
              <button type="button" class="smx-modal-x" id="${uid}_modalX" aria-label="Close modal">&times;</button>
            </div>
            <div class="smx-modal-body">
              <div class="smx-dropzone" id="${uid}_drop" tabindex="0">
                <strong>Drag &amp; Drop .xlsx file here, or click to choose</strong>
                <span>Use Download Template for exact columns, mandatory markers &amp; dropdown validations.</span>
                <input type="file" id="${uid}_fileInput" name="excel_upload_${esc(slug)}" aria-label="Choose Excel file" accept=".xlsx" hidden>
              </div>
              <div class="smx-modal-opts">
                <label for="${uid}_impStatus">
                  Import valid rows as:
                  <select id="${uid}_impStatus" name="import_status_${esc(slug)}" class="smx-select" style="width:auto;display:inline-block;margin-left:6px;padding:3px 6px;border:1px solid #94a3b8;">
                    <option value="DRAFT" selected>DRAFT (Recommended)</option>
                    <option value="ACTIVE">ACTIVE</option>
                  </select>
                </label>
                <button type="button" class="smx-btn" id="${uid}_errDlBtn" hidden>↓ Download Error Report (.xlsx)</button>
              </div>
              <div id="${uid}_previewBox" hidden></div>
            </div>
            <div class="smx-modal-foot">
              <button type="button" class="smx-btn" id="${uid}_modalCancel">Cancel</button>
              <button type="button" class="smx-btn is-save" id="${uid}_confirmImpBtn" disabled>Import Valid Rows</button>
            </div>
          </div>
        </div>
      </section>`;

    const $el = (id) => document.getElementById(`${uid}_${id}`);
    const notice = (msg, kind = "info") => {
      // The window may be closed/replaced while an async request is still pending.
      // Ignore late UI updates when its notice node is no longer in the document.
      const n = $el("notice");
      if (!n || !n.isConnected) return;
      if (!msg) { n.hidden = true; return; }
      n.textContent = msg;
      n.className = `smx-notice${kind === "ok" ? " is-ok" : kind === "err" ? " is-err" : ""}`;
      n.hidden = false;
    };

    // Combobox chips rendering & creatable draft save
    function renderChips(field) {
      const box = $el(`${field.key}_chips`);
      if (!box) return;
      box.replaceChildren();
      const val = fieldValues[field.key];
      const arr = field.type === "multicombo" ? (Array.isArray(val) ? val : []) : (val ? [val] : []);
      arr.forEach((v) => {
        const chip = document.createElement("span");
        chip.className = "smx-chip";
        chip.textContent = v;
        const rm = document.createElement("button");
        rm.type = "button";
        rm.textContent = "×";
        rm.setAttribute("aria-label", `Remove ${v}`);
        rm.onclick = () => {
          if (field.type === "multicombo") {
            fieldValues[field.key] = (fieldValues[field.key] || []).filter((x) => x !== v);
          } else {
            fieldValues[field.key] = "";
            $el(field.key).value = "";
          }
          renderChips(field);
        };
        chip.append(rm);
        box.append(chip);
      });
    }

    function openComboDropdown(field) {
      const input = $el(field.key);
      const dd = $el(`${field.key}_dd`);
      if (!input || !dd) return;
      const qRaw = input.value.trim();
      const q = qRaw.toLowerCase();
      const source = optionsMap[field.key] || field.options || [];
      const currentSelected = field.type === "multicombo"
        ? new Set((fieldValues[field.key] || []).map((x) => x.toLowerCase()))
        : new Set();
      const matches = source
        .filter((o) => !currentSelected.has(String(o).toLowerCase()) && (!q || String(o).toLowerCase().includes(q)))
        .slice(0, 12);

      dd.replaceChildren();
      matches.forEach((val) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "smx-dd-opt";
        b.textContent = val;
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = () => {
          if (field.type === "multicombo") {
            if (!Array.isArray(fieldValues[field.key])) fieldValues[field.key] = [];
            if (!fieldValues[field.key].includes(val)) fieldValues[field.key].push(val);
            input.value = "";
          } else {
            fieldValues[field.key] = val;
            input.value = val;
          }
          renderChips(field);
          dd.hidden = true;
        };
        dd.append(b);
      });

      const exactExists = source.some((o) => String(o).toLowerCase() === q);
      if (qRaw && !exactExists) {
        const cb = document.createElement("button");
        cb.type = "button";
        cb.className = "smx-dd-opt is-create";
        cb.textContent = `+ Create "${qRaw}" (save as draft option)`;
        cb.onmousedown = (e) => e.preventDefault();
        cb.onclick = async () => {
          try {
            await apiFetch(`/api/std-masters/${slug}/draft-value`, {
              method: "POST",
              body: JSON.stringify({ field_key: field.key, field_value: qRaw })
            });
            if (!optionsMap[field.key]) optionsMap[field.key] = [];
            if (!optionsMap[field.key].includes(qRaw)) optionsMap[field.key].push(qRaw);
            if (field.type === "multicombo") {
              if (!Array.isArray(fieldValues[field.key])) fieldValues[field.key] = [];
              if (!fieldValues[field.key].includes(qRaw)) fieldValues[field.key].push(qRaw);
              input.value = "";
            } else {
              fieldValues[field.key] = qRaw;
              input.value = qRaw;
            }
            renderChips(field);
            dd.hidden = true;
            notice(`Added draft option "${qRaw}" to ${field.label}. Form preserved.`, "ok");
          } catch (err) {
            notice(err.message, "err");
          }
        };
        dd.append(cb);
      }

      const hasItems = dd.children.length > 0;
      dd.hidden = !hasItems;
      input.setAttribute("aria-expanded", hasItems ? "true" : "false");
      if (hasItems) {
        dd.querySelector(".smx-dd-opt")?.classList.add("is-hi");
      }
    }

    schema.fields.forEach((f) => {
      if (f.type === "combo" || f.type === "multicombo") {
        const inp = $el(f.key);
        const btn = $el(`${f.key}_btn`);
        const dd = $el(`${f.key}_dd`);
        if (btn) {
          btn.onmousedown = (e) => e.preventDefault();
          btn.onclick = () => {
            if (!dd.hidden) { dd.hidden = true; inp.setAttribute("aria-expanded", "false"); return; }
            inp.focus();
            openComboDropdown(f);
          };
        }
        inp.addEventListener("focus", () => openComboDropdown(f));
        inp.addEventListener("input", () => {
          if (f.type === "combo") fieldValues[f.key] = inp.value.trim();
          openComboDropdown(f);
        });
        inp.addEventListener("blur", () => setTimeout(() => {
          if (dd) dd.hidden = true;
          inp.setAttribute("aria-expanded", "false");
        }, 160));
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && dd) { dd.hidden = true; inp.setAttribute("aria-expanded", "false"); return; }
          if (dd && !dd.hidden) {
            const items = [...dd.querySelectorAll(".smx-dd-opt")];
            if (!items.length) return;
            const curIdx = items.findIndex((el) => el.classList.contains("is-hi"));
            if (e.key === "ArrowDown") {
              e.preventDefault();
              items.forEach((el) => el.classList.remove("is-hi"));
              const next = items[(curIdx + 1) % items.length];
              next.classList.add("is-hi");
              next.scrollIntoView({ block: "nearest" });
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              items.forEach((el) => el.classList.remove("is-hi"));
              const prev = items[(curIdx - 1 + items.length) % items.length];
              prev.classList.add("is-hi");
              prev.scrollIntoView({ block: "nearest" });
              return;
            }
            if (e.key === "Enter" && curIdx >= 0) {
              e.preventDefault();
              items[curIdx].click();
            }
          }
        });
      }
    });

    function fillForm(row) {
      selected = row || null;
      schema.fields.forEach((f) => {
        const el = $el(f.key);
        const val = row ? row.data?.[f.key] : (f.def ?? "");
        if (f.type === "multicombo") {
          fieldValues[f.key] = Array.isArray(val) ? [...val] : (val ? String(val).split(",").map((x) => x.trim()).filter(Boolean) : []);
          if (el) el.value = "";
          renderChips(f);
        } else if (f.type === "combo") {
          fieldValues[f.key] = val || "";
          if (el) el.value = val || "";
          renderChips(f);
        } else if (el) {
          el.value = val ?? "";
        }
      });
      $el("status").value = row?.status || "ACTIVE";
      $el("effective_date").value = row?.effective_date || "";
      $el("evidence_ref").value = row?.evidence_ref || "";
      $el("remarks").value = row?.remarks || "";
      $el("mode").textContent = row ? "EDIT RECORD" : "NEW RECORD";
      $el("heading").textContent = row ? `Edit: ${row.record_name}` : `New ${schema.title.replace(/ Master$/i, "")}`;
      $el("idBox").textContent = row ? `${schema.idLabel.toUpperCase()}: #${row.record_id}` : `${schema.idLabel.toUpperCase()}: AUTO`;
      $el("delBtn").disabled = !row || row.status === "INACTIVE";
      $el("rows").querySelectorAll(".smx-row").forEach((b) => {
        b.classList.toggle("is-active", Number(b.dataset.id) === Number(row?.record_id));
      });
    }

    function collectPayload(overrideStatus) {
      const data = {};
      for (const f of schema.fields) {
        if (f.type === "multicombo") {
          data[f.key] = Array.isArray(fieldValues[f.key]) ? [...fieldValues[f.key]] : [];
        } else if (f.type === "combo") {
          const inp = $el(f.key);
          data[f.key] = (inp?.value ?? fieldValues[f.key] ?? "").trim();
        } else {
          data[f.key] = ($el(f.key)?.value ?? "").trim();
        }
      }
      return {
        record_id: selected?.record_id || null,
        data,
        status: overrideStatus || $el("status").value || "ACTIVE",
        effective_date: $el("effective_date").value || "",
        evidence_ref: $el("evidence_ref").value.trim(),
        remarks: $el("remarks").value.trim()
      };
    }

    function renderList() {
      const box = $el("rows");
      box.replaceChildren();
      $el("topCount").textContent = `${rows.length} RECORD${rows.length === 1 ? "" : "S"}`;
      $el("foot").textContent = `${rows.length} record(s) in register`;
      if (!rows.length) {
        const empty = document.createElement("div");
        empty.className = "smx-list-empty";
        empty.textContent = "No records found. Add one using the form or upload an Excel file.";
        box.append(empty);
        return;
      }
      rows.forEach((r) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `smx-row${selected && selected.record_id === r.record_id ? " is-active" : ""}`;
        btn.dataset.id = r.record_id;
        btn.innerHTML = `
          <span class="smx-row-top">
            <span class="smx-row-code">${esc(r.record_code)}</span>
            <span class="smx-status is-${esc(r.status)}">${esc(r.status)}</span>
          </span>
          <span class="smx-row-name">${esc(r.record_name)}</span>`;
        btn.onclick = () => { notice(""); fillForm(r); };
        box.append(btn);
      });
    }

    async function loadOptions() {
      try {
        const d = await apiFetch(`/api/std-masters/${slug}/options`);
        optionsMap = d.options || {};
      } catch {
        optionsMap = {};
      }
    }

    async function loadList() {
      try {
        const q = encodeURIComponent($el("search").value.trim());
        const st = encodeURIComponent($el("statusFilter").value);
        const d = await apiFetch(`/api/std-masters/${slug}?q=${q}&status=${st}`);
        rows = d.rows || [];
        renderList();
      } catch (err) {
        notice(err.message, "err");
      }
    }

    async function saveRecord(overrideStatus) {
      try {
        const payload = collectPayload(overrideStatus);
        const res = await apiFetch(`/api/std-masters/${slug}`, {
          method: "POST",
          body: JSON.stringify(payload)
        });
        await loadOptions();
        await loadList();
        const saved = rows.find((x) => x.record_id === res.row.record_id) || res.row;
        fillForm(saved);
        notice(`${overrideStatus === "DRAFT" ? "Draft saved" : "Record saved"}: ${saved.record_code} — ${saved.record_name}`, "ok");
      } catch (err) {
        notice(err.message, "err");
      }
    }

    $el("form").onsubmit = (e) => { e.preventDefault(); saveRecord(null); };
    $el("draftBtn").onclick = () => saveRecord("DRAFT");
    $el("newBtn").onclick = () => { notice(""); fillForm(null); };
    $el("delBtn").onclick = async () => {
      if (!selected) return;
      try {
        await apiFetch(`/api/std-masters/${slug}?id=${selected.record_id}`, { method: "DELETE" });
        await loadList();
        fillForm(null);
        notice("Record marked INACTIVE.", "ok");
      } catch (err) {
        notice(err.message, "err");
      }
    };
    $el("search").oninput = () => loadList();
    $el("statusFilter").onchange = () => loadList();
    $el("closeBtn").onclick = () => wm.close(winCode);

    // Excel Template & Export
    $el("tplBtn").onclick = () =>
      downloadFile(`/api/std-masters/${slug}/excel/template`, `${schema.code}_${slug}_Template.xlsx`).catch((e) => notice(e.message, "err"));
    $el("expBtn").onclick = () => {
      const q = encodeURIComponent($el("search").value.trim());
      const st = encodeURIComponent($el("statusFilter").value);
      downloadFile(`/api/std-masters/${slug}/excel/export?q=${q}&status=${st}`, `${schema.code}_${slug}_Export.xlsx`).catch((e) => notice(e.message, "err"));
    };

    // Drag-and-Drop Upload Modal
    let lastParsed = null;
    const modal = $el("modal");
    const drop = $el("drop");
    const fileInput = $el("fileInput");
    const previewBox = $el("previewBox");
    const errDlBtn = $el("errDlBtn");
    const confirmImpBtn = $el("confirmImpBtn");

    function closeModal() {
      modal.hidden = true;
      lastParsed = null;
      previewBox.hidden = true;
      previewBox.replaceChildren();
      errDlBtn.hidden = true;
      confirmImpBtn.disabled = true;
      fileInput.value = "";
    }

    async function handleFile(file) {
      if (!file) return;
      if (!file.name.toLowerCase().endsWith(".xlsx")) {
        notice("Please select a valid .xlsx Excel file.", "err");
        return;
      }
      try {
        const b64 = arrayBufferToBase64(await file.arrayBuffer());
        const impStatus = $el("impStatus").value;
        const parsed = await apiFetch(`/api/std-masters/${slug}/excel/parse`, {
          method: "POST",
          body: JSON.stringify({ workbookBase64: b64, importStatus: impStatus })
        });
        lastParsed = { ...parsed, importStatus: impStatus };
        previewBox.hidden = false;
        let html = `<div class="smx-preview-summary">
          <span>File: ${esc(file.name)} (${parsed.totalRows} rows)</span>
          <span class="ok">Valid: ${parsed.validCount}</span>
          <span class="err">Errors: ${parsed.errorCount}</span>
        </div>`;
        if (parsed.errors?.length) {
          html += `<table class="smx-err-table"><thead><tr><th>Row #</th><th>Code</th><th>Error Message</th></tr></thead><tbody>` +
            parsed.errors.slice(0, 50).map((e) => `<tr><td>${esc(e.row)}</td><td>${esc(e.code || "—")}</td><td>${esc(e.message)}</td></tr>`).join("") +
            `</tbody></table>`;
          errDlBtn.hidden = false;
        } else {
          errDlBtn.hidden = true;
        }
        previewBox.innerHTML = html;
        confirmImpBtn.disabled = !(parsed.validCount > 0);
      } catch (err) {
        previewBox.hidden = false;
        previewBox.innerHTML = `<div class="smx-notice is-err">${esc(err.message)}</div>`;
        confirmImpBtn.disabled = true;
      }
    }

    $el("impBtn").onclick = () => { modal.hidden = false; };
    $el("modalX").onclick = closeModal;
    $el("modalCancel").onclick = closeModal;
    drop.onclick = () => fileInput.click();
    drop.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } };
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("is-over"); };
    drop.ondragleave = () => drop.classList.remove("is-over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("is-over"); handleFile(e.dataTransfer?.files?.[0]); };
    fileInput.onchange = () => handleFile(fileInput.files?.[0]);
    errDlBtn.onclick = () => {
      if (!lastParsed?.errors?.length) return;
      downloadFile(`/api/std-masters/${slug}/excel/error-report`, `${schema.code}_Import_Errors.xlsx`, { errors: lastParsed.errors })
        .catch((e) => notice(e.message, "err"));
    };
    confirmImpBtn.onclick = async () => {
      if (!lastParsed?.validRows?.length) return;
      confirmImpBtn.disabled = true;
      try {
        const res = await apiFetch(`/api/std-masters/${slug}/excel/import`, {
          method: "POST",
          body: JSON.stringify({ rows: lastParsed.validRows, importStatus: $el("impStatus").value })
        });
        await loadOptions();
        await loadList();
        const impMsg = `Excel import done: ${res.inserted} added, ${res.updated} updated (${$el("impStatus").value}).`;
        closeModal();
        notice(impMsg, "ok");
      } catch (err) {
        notice(err.message, "err");
        confirmImpBtn.disabled = false;
      }
    };

    fillForm(null);
    loadOptions();
    loadList();
    return true;
  }

  function openByCode(code, opts = {}) {
    const schema = window.erpStdMasterSchemas?.BY_CODE?.[code];
    if (!schema) return false;
    return open(schema.slug, opts);
  }

  window.erpStdMasters = { open, openByCode };
})();
