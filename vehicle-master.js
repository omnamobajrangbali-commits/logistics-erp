"use strict";
(() => {
  const REF_DEFS = {
    manufacturer: { label: "Manufacturer", req: true, type: "MANUFACTURER", nameKey: "manufacturer_name", idKey: "manufacturer_id", placeholder: "Search or type manufacturer..." },
    category: { label: "Vehicle Category", req: false, type: "VEHICLE_CATEGORY", nameKey: "category_name", idKey: "original_vehicle_category_id", placeholder: "Search or type category..." },
    model: { label: "Model", req: true, type: "VEHICLE_MODEL", nameKey: "model_name", idKey: null, placeholder: "Search or type model..." },
    variant: { label: "Variant", req: false, type: "VEHICLE_VARIANT", nameKey: "variant", idKey: null, placeholder: "Search or type variant..." },
    plant: { label: "Manufacturing Plant", req: false, type: "MANUFACTURING_PLANT", nameKey: "manufacturing_plant", idKey: null, placeholder: "Search or type plant..." },
    vclass: { label: "Vehicle Class", req: false, type: "VEHICLE_CLASS", nameKey: "vehicle_class_name", idKey: "original_vehicle_class_id", placeholder: "Search or type class..." },
    fuel: { label: "Fuel Type", req: false, type: "FUEL_TYPE", nameKey: "fuel_type_name", idKey: "original_fuel_type_id", placeholder: "Search or type fuel type..." },
    engine: { label: "Engine Type", req: false, type: "ENGINE_TYPE", nameKey: "engine_type_name", idKey: "original_engine_type_id", placeholder: "Search or type engine type..." },
    axle: { label: "Axle Configuration", req: false, type: "AXLE_CONFIGURATION", nameKey: "axle_configuration_name", idKey: "original_axle_configuration_id", placeholder: "Search or type axle config..." },
    transmission: { label: "Transmission Type", req: false, type: "TRANSMISSION_TYPE", nameKey: "transmission_type_name", idKey: "original_transmission_type_id", placeholder: "Search or type transmission..." }
  };

  window.erpVehicleMaster = function ({ host, api, home, ...opts } = {}) {
    if (!host || typeof api !== "function") return;

    const $ = id => host.querySelector("#" + id);
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    const state = {
      activeTab: "entry",
      rows: [],
      selectedIds: new Set(),
      editingVehicleId: null,
      editingRecord: null,
      selects: {},
      refState: {}, // key -> { id, label }
      preview: null, // { file_name, file_base64, analysis }
      previewSelectedRows: new Set(),
      perms: {
        resource: "MST_VEHICLE",
        enforced: false,
        actions: {
          VIEW: true, ENTRY: true, CREATE: true, EDIT: true, DELETE: true,
          TEMPLATE_DOWNLOAD: true, IMPORT_EXCEL: true, EXPORT_EXCEL: true, MANAGE_MASTERS: true
        }
      },
      pendingDeleteIds: []
    };

    const can = action => {
      const a = action === "CREATE" ? "ENTRY" : action;
      return state.perms?.actions?.[a] !== false;
    };

    const val = id => ($(id)?.value ?? "").trim();
    const put = (id, v) => { const el = $(id); if (el) el.value = v ?? ""; };

    if (!window.erpToast) {
      window.erpToast = function (text, kind = "info", titleOverride = "") {
        if (!text) return;
        let stack = document.getElementById("erpToastStack");
        if (!stack) {
          stack = document.createElement("div");
          stack.id = "erpToastStack";
          stack.className = "erp-toast-stack";
          stack.setAttribute("aria-live", "polite");
          document.body.appendChild(stack);
        }
        const norm = String(kind || "").toLowerCase();
        const cls = norm.includes("err") ? "is-error"
          : norm.includes("suc") ? "is-success"
          : norm.includes("warn") ? "is-warning" : "is-info";
        const icon = cls === "is-success" ? "✓" : cls === "is-error" ? "✕" : cls === "is-warning" ? "!" : "i";
        const title = titleOverride || (
          cls === "is-success" ? "Saved Successfully"
          : cls === "is-error" ? "Action Required"
          : cls === "is-warning" ? "Please Check" : "Notice"
        );
        const card = document.createElement("div");
        card.className = "erp-toast " + cls;
        card.setAttribute("role", cls === "is-error" ? "alert" : "status");
        const icEl = document.createElement("span"); icEl.className = "erp-toast-icon"; icEl.textContent = icon;
        const mid = document.createElement("div");
        const tEl = document.createElement("div"); tEl.className = "erp-toast-title"; tEl.textContent = title;
        const bEl = document.createElement("div"); bEl.className = "erp-toast-body"; bEl.textContent = text;
        mid.append(tEl, bEl);
        const xBtn = document.createElement("button"); xBtn.type = "button"; xBtn.className = "erp-toast-close"; xBtn.setAttribute("aria-label", "Dismiss notification"); xBtn.textContent = "×";
        xBtn.addEventListener("click", () => card.remove());
        card.append(icEl, mid, xBtn);
        stack.appendChild(card);
        const ttl = cls === "is-error" ? 9000 : cls === "is-warning" ? 7000 : 5000;
        setTimeout(() => { card.remove(); }, ttl);
      };
    }

    let msgClearTimer = null;
    const msg = (text, kind = "", opts = {}) => {
      clearTimeout(msgClearTimer);
      const el = $("vfStatus");
      if (el) {
        el.textContent = text || "";
        el.className = "gen001-status" + (kind ? " is-" + kind : "");
      }
      const chip = $("vfFooterChip");
      if (chip) {
        if (!text) {
          chip.hidden = true;
          chip.textContent = "";
        } else {
          chip.hidden = false;
          chip.className = "gen001-footer-chip" + (kind ? " is-" + kind : "");
          chip.textContent = text.length > 68 ? text.slice(0, 66) + "…" : text;
        }
      }
      if (text && !opts.silentToast && (kind === "success" || kind === "error" || kind === "warn")) {
        window.erpToast(text, kind, opts.title || "");
      }
      if (text && kind === "success") {
        msgClearTimer = setTimeout(() => {
          if (el && el.textContent === text) el.textContent = "";
          if (chip && chip.classList.contains("is-success")) { chip.hidden = true; chip.textContent = ""; }
        }, 6500);
      }
    };

    function clearVfFieldErrors() {
      host.querySelectorAll(".vf-field.is-invalid").forEach(f => f.classList.remove("is-invalid"));
      host.querySelectorAll(".vf-field-err").forEach(el => el.remove());
    }

    function setVfFieldError(targetEl, errorText) {
      const field = targetEl?.closest?.(".vf-field") || targetEl;
      if (!field) return;
      field.classList.add("is-invalid");
      let err = field.querySelector(".vf-field-err");
      if (!err) {
        err = document.createElement("small");
        err.className = "vf-field-err";
        field.appendChild(err);
      }
      err.textContent = errorText;
    }

    const downloadBase64Xlsx = (base64, filename) => {
      const raw = atob(base64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };

    const refSlot = (key, extraClass = "") => {
      const def = REF_DEFS[key];
      return `
        <div class="vf-field ${extraClass}">
          <span class="vf-label" id="vfSel-${key}-lbl">${esc(def.label)}${def.req ? ' <span class="vf-req">*</span>' : ""}</span>
          <div id="vfSelMount-${key}" data-ref-mount="${key}"></div>
        </div>`;
    };

    const inputField = (label, id, name, opts = {}) => {
      const type = opts.type || "text";
      const req = opts.required ? ' <span class="vf-req">*</span>' : "";
      const cls = opts.mono ? ' class="vf-mono-input"' : "";
      const ro = opts.readonly ? " readonly" : "";
      const ph = opts.placeholder ? ` placeholder="${esc(opts.placeholder)}"` : "";
      const attrs = opts.attrs ? " " + opts.attrs : "";
      const span = opts.spanClass ? " " + opts.spanClass : "";
      return `
        <div class="vf-field${span}">
          <label class="vf-label" for="${id}">${esc(label)}${req}</label>
          <input id="${id}" name="${name}" type="${type}" autocomplete="off"${cls}${ro}${ph}${attrs}>
        </div>`;
    };

    host.innerHTML = `
      <section class="ef-window gen001-window" data-form-code="GEN-001" data-resource-code="MST_VEHICLE">
        <header class="gen001-top">
          <div>
            <span class="gen001-eyebrow-top">MASTER · CENTRALIZED MASTER DATA</span>
            <h1>Vehicle Core Identity Register</h1>
            <p>Permanent factory identity &amp; technical DNA linked across future ERP modules.</p>
          </div>
          <div class="gen001-top-actions">
            <span class="gen001-code-badge">GEN-001</span>
            <span class="gen001-rbac-chip" id="vfRbacChip" title="Security / Access Control resource key">RBAC Ready · MST_VEHICLE</span>
            <button type="button" class="gen001-ghost-btn" data-a="refresh">↻ Refresh</button>
            <button type="button" class="gen001-ghost-btn" data-a="close">Close</button>
          </div>
        </header>

        <nav class="gen001-main-tabs-bar" aria-label="Vehicle Master Views">
          <div class="gen001-main-tabs" role="tablist">
            <button type="button" class="gen001-main-tab is-active" role="tab" aria-selected="true" data-tab="entry" id="vfTabEntry">
              01 · Vehicle Entry Form
            </button>
            <button type="button" class="gen001-main-tab" role="tab" aria-selected="false" data-tab="register" id="vfTabRegister">
              02 · Vehicle Register <span class="gen001-tab-badge" id="vfTabCount">0</span>
            </button>
          </div>
          <div class="gen001-quick-stats">
            <span class="gen001-stat-pill">Total <b id="vfStatTotal">0</b></span>
            <span class="gen001-stat-pill is-ok">Active <b id="vfStatActive">0</b></span>
            <span class="gen001-stat-pill">Inactive <b id="vfStatInactive">0</b></span>
          </div>
        </nav>

        <div class="gen001-status" id="vfStatus" role="status" aria-live="polite"></div>

        <!-- TAB 01: ENTRY FORM -->
        <section id="vfEntryView" class="gen001-entry-view">
          <div class="gen001-entry-head">
            <div>
              <h2 id="vfEntryTitle">New Vehicle Entry</h2>
              <p>Type to search existing master suggestions — or add a brand-new value directly and it will auto-save for future entries.</p>
            </div>
            <div class="gen001-entry-head-right">
              <span class="gen001-core-chip" id="vfCoreChip">CORE ID AUTO-GENERATES ON SAVE</span>
              <button type="button" class="g-btn g-btn-secondary" data-a="new-clear">Clear / New</button>
              <button type="button" class="g-btn g-btn-dark" data-tab="register">Open Register →</button>
            </div>
          </div>

          <form id="vfEntryForm" autocomplete="off" novalidate>
            <!-- Section 1 -->
            <div class="gen001-card">
              <div class="gen001-card-head">
                <h3><span class="gen001-step-dot">01</span> Core Vehicle Identity</h3>
                <span>Factory make, model &amp; classification</span>
              </div>
              <div class="gen001-grid">
                ${inputField("System Vehicle Core ID", "vfCode", "vehicle_code", { readonly: true, placeholder: "Auto-generated (e.g. VHC0001)" })}
                ${refSlot("manufacturer")}
                ${refSlot("model")}
                ${refSlot("variant")}
                ${refSlot("category")}
                ${refSlot("vclass")}
                ${inputField("Manufacturing Year", "vfYear", "manufacturing_year", { type: "number", required: true, placeholder: "YYYY", attrs: 'min="1900" max="2100" step="1"' })}
                ${refSlot("plant")}
                ${inputField("Manufacturing Country", "vfCountry", "original_manufacturing_country", { placeholder: "e.g. India" })}
                ${inputField("Vehicle Colour", "vfColour", "vehicle_colour", { placeholder: "e.g. White, Blue" })}
              </div>
            </div>

            <!-- Section 2 -->
            <div class="gen001-card">
              <div class="gen001-card-head">
                <h3><span class="gen001-step-dot">02</span> Unique Identification &amp; Status</h3>
                <span>Chassis / VIN and Engine number must be unique per company</span>
              </div>
              <div class="gen001-grid">
                ${inputField("Chassis Number / VIN", "vfChassis", "chassis_no", { required: true, mono: true, placeholder: "Enter full Chassis / VIN", attrs: 'maxlength="80"' })}
                ${inputField("Engine Number", "vfEngineNo", "engine_no", { required: true, mono: true, placeholder: "Enter original Engine number", attrs: 'maxlength="80"' })}
                <div class="vf-field">
                  <label class="vf-label" for="vfStatusSelect">Record Status</label>
                  <select id="vfStatusSelect" name="status" autocomplete="off">
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>
            </div>

            <!-- Section 3 -->
            <div class="gen001-card">
              <div class="gen001-card-head">
                <h3><span class="gen001-step-dot">03</span> Engine, Axles &amp; Capacity</h3>
                <span>Original factory technical specifications</span>
              </div>
              <div class="gen001-grid">
                ${refSlot("fuel")}
                ${refSlot("engine")}
                ${inputField("Engine Capacity (CC)", "vfCC", "engine_capacity_cc", { type: "number", placeholder: "e.g. 5600", attrs: 'min="0" step="1"' })}
                <div class="vf-field">
                  <label class="vf-label" for="vfPower">Engine Power</label>
                  <div class="vf-inline-pair">
                    <input id="vfPower" name="engine_power_value" type="number" autocomplete="off" min="0" step="0.01" placeholder="Value">
                    <select id="vfPowerUnit" name="engine_power_unit" autocomplete="off" aria-label="Power Unit">
                      <option value="">Unit</option>
                      <option value="HP">HP</option>
                      <option value="kW">kW</option>
                      <option value="PS">PS</option>
                    </select>
                  </div>
                </div>
                ${refSlot("axle")}
                ${inputField("Axle Count", "vfAxleCount", "original_axle_count", { type: "number", placeholder: "e.g. 2, 3, 4", attrs: 'min="1" max="20" step="1"' })}
                ${inputField("Wheel Count", "vfWheelCount", "original_wheel_count", { type: "number", placeholder: "e.g. 6, 10, 12", attrs: 'min="2" max="40" step="1"' })}
                ${refSlot("transmission")}
                ${inputField("GVW (kg)", "vfGVW", "original_gvw_kg", { type: "number", placeholder: "Gross Vehicle Weight", attrs: 'min="0" step="0.01"' })}
                ${inputField("Payload Capacity (kg)", "vfPayload", "original_payload_kg", { type: "number", placeholder: "Rated Payload", attrs: 'min="0" step="0.01"' })}
              </div>
            </div>

            <!-- Edit Change Reason Card (visible only when editing existing record) -->
            <div class="gen001-card gen001-reason-card" id="vfReasonCard" hidden>
              <div class="gen001-card-head">
                <h3>Audit · Change Reason</h3>
                <span>Required when modifying an existing vehicle's identity or technical specs</span>
              </div>
              <div class="vf-field">
                <label class="vf-label" for="vfChangeReason">Reason for Change</label>
                <textarea id="vfChangeReason" name="change_reason" autocomplete="off" placeholder="e.g. Corrected chassis typo from factory invoice / updated payload rating"></textarea>
              </div>
            </div>

            <div class="gen001-save-bar">
              <span class="gen001-save-state" id="vfSaveState">New vehicle · Not yet saved</span>
              <div class="gen001-save-actions">
                <span class="gen001-footer-chip" id="vfFooterChip" hidden></span>
                <button type="button" class="g-btn g-btn-secondary" data-a="new-clear">Reset Form</button>
                <button type="button" class="g-btn g-btn-dark" data-tab="register">View Register →</button>
                <button type="submit" class="g-btn g-btn-primary" id="vfSaveBtn" data-action="ENTRY">Save Vehicle</button>
              </div>
            </div>
          </form>
        </section>

        <!-- TAB 02: REGISTER -->
        <section id="vfRegisterView" class="gen001-register-view" hidden>
          <div class="gen001-reg-top">
            <div>
              <h2>Vehicle Core Identity Register</h2>
              <p>Search, select, view, edit, delete, import via preview, or export to Excel.</p>
            </div>
            <div class="gen001-reg-actions">
              <button type="button" class="g-btn g-btn-secondary" data-a="template" data-action="TEMPLATE_DOWNLOAD" id="vfBtnTemplate">↓ Excel Template</button>
              <label class="gen001-upload-label" id="vfUploadLabel" data-action="IMPORT_EXCEL" for="vfExcelFile">
                ↑ Upload Excel
                <input id="vfExcelFile" name="vf_excel_file" type="file" accept=".xlsx" hidden>
              </label>
              <button type="button" class="g-btn g-btn-secondary" data-a="export" data-action="EXPORT_EXCEL" id="vfBtnExport">↓ Export Excel</button>
              <button type="button" class="g-btn g-btn-primary" data-a="new-vehicle" data-action="ENTRY" id="vfBtnNew">＋ New Vehicle</button>
            </div>
          </div>

          <!-- Two-Step Excel Upload Preview Staging Panel -->
          <div id="vfPreviewCard" class="gen001-preview-card" hidden>
            <div class="gen001-preview-head">
              <div>
                <h3 id="vfPreviewTitle">Excel Import Preview</h3>
                <p id="vfPreviewSub">Review validated rows below. Nothing has been saved to the database yet.</p>
              </div>
              <button type="button" class="g-btn g-btn-secondary g-btn-sm" data-a="cancel-preview">✕ Cancel Upload</button>
            </div>
            <div id="vfPreviewKpis" class="gen001-preview-kpis"></div>
            <div id="vfPreviewAlerts"></div>
            <div class="gen001-preview-scroll">
              <table>
                <thead>
                  <tr>
                    <th style="width:40px"><input type="checkbox" class="gen001-cb" id="vfPreviewCheckAll" name="vf_preview_check_all" aria-label="Select all valid preview rows"></th>
                    <th>Row</th>
                    <th>Status</th>
                    <th>Manufacturer / Model</th>
                    <th>Chassis / Engine</th>
                    <th>Year · Fuel</th>
                    <th>Notes / New Masters</th>
                  </tr>
                </thead>
                <tbody id="vfPreviewBody"></tbody>
              </table>
            </div>
            <div class="gen001-preview-footer">
              <span id="vfPreviewSelSummary">0 valid rows selected for import</span>
              <div class="gen001-save-actions">
                <button type="button" class="g-btn g-btn-secondary" data-a="cancel-preview">Cancel / Discard</button>
                <button type="button" class="g-btn g-btn-primary" id="vfBtnCommitImport" data-a="commit-import" data-action="IMPORT_EXCEL">Import Selected Rows</button>
              </div>
            </div>
          </div>

          <div class="gen001-toolbar">
            <input id="vfSearch" name="vf_search" type="search" autocomplete="off" placeholder="Search Core ID, Manufacturer, Model, Chassis, Engine, Fuel...">
            <select id="vfFilter" name="vf_filter" autocomplete="off" aria-label="Filter by status">
              <option value="">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
            <span class="gen001-count-label" id="vfRegCount">0 vehicles</span>
          </div>

          <div class="gen001-bulk-bar" id="vfBulkBar" hidden>
            <span id="vfBulkText">0 vehicles selected</span>
            <div class="gen001-bulk-actions">
              <button type="button" class="g-btn g-btn-secondary g-btn-sm" data-a="export-selected" data-action="EXPORT_EXCEL">↓ Export Selected</button>
              <button type="button" class="g-btn g-btn-danger g-btn-sm" data-a="delete-selected" data-action="DELETE">Delete Selected</button>
              <button type="button" class="g-btn g-btn-secondary g-btn-sm" data-a="clear-selection">Clear Selection</button>
            </div>
          </div>

          <div class="gen001-tablebox">
            <table>
              <thead>
                <tr>
                  <th style="width:40px"><input type="checkbox" class="gen001-cb" id="vfCheckAll" name="vf_check_all" aria-label="Select all visible vehicles"></th>
                  <th>Core ID</th>
                  <th>Manufacturer / Model</th>
                  <th>Chassis / Engine</th>
                  <th>Fuel / Axle</th>
                  <th>Year</th>
                  <th>GVW (kg)</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody id="vfRows">
                <tr><td colspan="9" class="gen001-empty">Loading vehicle register…</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- View Modal -->
        <div id="vfViewModal" class="gen001-modal-backdrop" hidden>
          <div class="gen001-modal" role="dialog" aria-modal="true" aria-labelledby="vfViewTitle">
            <div class="gen001-modal-head">
              <div>
                <h3 id="vfViewTitle">Vehicle Details</h3>
                <p id="vfViewSub">GEN-001 · Read-Only Identity View</p>
              </div>
              <button type="button" class="gen001-ghost-btn" data-a="close-view">✕</button>
            </div>
            <div class="gen001-modal-body" id="vfViewBody"></div>
            <div class="gen001-modal-foot">
              <button type="button" class="g-btn g-btn-secondary" data-a="close-view">Close</button>
              <button type="button" class="g-btn g-btn-primary" id="vfViewEditBtn" data-a="edit-from-view" data-action="EDIT">Edit Vehicle</button>
            </div>
          </div>
        </div>

        <!-- Delete Confirmation Modal -->
        <div id="vfDeleteModal" class="gen001-modal-backdrop" hidden>
          <div class="gen001-modal is-sm" role="dialog" aria-modal="true" aria-labelledby="vfDelTitle">
            <div class="gen001-modal-head is-danger">
              <div>
                <h3 id="vfDelTitle">Confirm Delete</h3>
                <p>Safety check runs automatically before removal</p>
              </div>
              <button type="button" class="gen001-ghost-btn" data-a="close-delete">✕</button>
            </div>
            <div class="gen001-modal-body">
              <p id="vfDelMsg" style="margin:0;font-size:13.5px;color:#1e293b;line-height:1.55;"></p>
              <p style="margin:10px 0 0;font-size:12px;color:#64748b;">Vehicles linked to registrations, documents, acquisitions or ownership history are automatically protected and cannot be deleted.</p>
            </div>
            <div class="gen001-modal-foot">
              <button type="button" class="g-btn g-btn-secondary" data-a="close-delete">Cancel</button>
              <button type="button" class="g-btn g-btn-danger" id="vfConfirmDelBtn" data-a="confirm-delete">Delete Permanently</button>
            </div>
          </div>
        </div>
      </section>`;

    // =================================================================
    // SEARCHABLE + AUTO-CREATE DROPDOWNS (AppSelect)
    // =================================================================
    async function fetchRefOptions(key, q = "") {
      const def = REF_DEFS[key];
      if (!def) return [];
      try {
        if (key === "manufacturer") {
          const r = await api("/api/vehicle-manufacturers?q=" + encodeURIComponent(q));
          return (r.manufacturers || []).map(x => ({
            value: x.manufacturer_id,
            label: x.manufacturer_name,
            meta: x.manufacturer_code || ""
          }));
        }
        const r = await api("/api/vehicle-reference-options?type=" + encodeURIComponent(def.type) + "&q=" + encodeURIComponent(q));
        return (r.options || []).map(x => ({
          value: x.option_id || x.option_name,
          label: x.option_name,
          meta: x.from_history ? "Previous entry" : (x.option_code || "")
        }));
      } catch (_) {
        return [];
      }
    }

    async function createRefOption(key, rawQuery) {
      const def = REF_DEFS[key];
      const name = String(rawQuery || "").trim();
      if (!name) return { ok: false };
      try {
        if (key === "manufacturer") {
          const r = await api("/api/vehicle-manufacturers", { manufacturer_name: name });
          const m = r.manufacturer;
          state.refState[key] = { id: m.manufacturer_id, label: m.manufacturer_name };
          msg(`Saved "${m.manufacturer_name}" to Manufacturer Master.`, "success");
          return { ok: true, value: m.manufacturer_id, label: m.manufacturer_name };
        }
        const r = await api("/api/vehicle-reference-options", { option_type: def.type, option_name: name });
        const o = r.option;
        const valOut = def.idKey ? o.option_id : o.option_name;
        state.refState[key] = { id: o.option_id, label: o.option_name };
        msg(`Saved "${o.option_name}" to ${def.label} suggestions.`, "success");
        return { ok: true, value: valOut, label: o.option_name };
      } catch (e) {
        msg(e.message || `Could not save "${name}"`, "error");
        return { ok: false };
      }
    }

    function setSelectValue(key, id, label) {
      const sel = state.selects[key];
      const def = REF_DEFS[key];
      const cleanLabel = String(label || "").trim();
      const cleanId = id ? String(id) : "";
      if (!cleanLabel && !cleanId) {
        state.refState[key] = { id: null, label: "" };
        if (sel) sel.setValue("");
        return;
      }
      const valueKey = def.idKey ? (cleanId || cleanLabel) : cleanLabel;
      state.refState[key] = { id: cleanId || null, label: cleanLabel || cleanId };
      if (sel) {
        sel.setOptions([{ value: valueKey, label: cleanLabel || cleanId }]);
        sel.setValue(valueKey);
      }
    }

    function initAppSelects() {
      if (!window.AppSelect?.create) {
        msg("Dropdown component failed to load. Please refresh the page.", "error");
        return;
      }
      Object.keys(REF_DEFS).forEach(key => {
        const def = REF_DEFS[key];
        const mount = $("vfSelMount-" + key);
        if (!mount) return;
        state.refState[key] = { id: null, label: "" };
        const sel = window.AppSelect.create({
          id: "vfSel-" + key,
          name: "vf_" + key,
          labelId: "vfSel-" + key + "-lbl",
          mode: "single",
          searchable: true,
          clearable: true,
          allowCreate: can("MANAGE_MASTERS"),
          placeholder: def.placeholder,
          searchPlaceholder: `Type to search or add ${def.label.toLowerCase()}...`,
          emptyText: `No saved ${def.label.toLowerCase()} yet — type a new name to add it`,
          onSearch: q => fetchRefOptions(key, q),
          onCreate: q => createRefOption(key, q),
          onChange: nextVal => {
            const fld = mount.closest(".vf-field");
            if (fld?.classList.contains("is-invalid") && nextVal) {
              fld.classList.remove("is-invalid");
              fld.querySelector(".vf-field-err")?.remove();
            }
            if (!nextVal) {
              state.refState[key] = { id: null, label: "" };
              return;
            }
            const txt = sel.el.querySelector(".app-select-single-label .as-text")?.textContent?.trim() || nextVal;
            const looksUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(nextVal));
            state.refState[key] = {
              id: def.idKey && looksUuid ? String(nextVal) : null,
              label: txt
            };
          }
        });
        state.selects[key] = sel;
        mount.replaceChildren(sel.el);
      });
    }

    // =================================================================
    // RBAC-READY PERMISSIONS
    // =================================================================
    async function loadPermissions() {
      try {
        const r = await api("/api/vehicle-foundation/permissions");
        if (r && r.actions) state.perms = r;
      } catch (_) {}
      const chip = $("vfRbacChip");
      if (chip) {
        chip.textContent = state.perms.enforced
          ? "RBAC Active · MST_VEHICLE"
          : "RBAC Ready · MST_VEHICLE";
      }
      applyPermissionsToUI();
    }

    function applyPermissionsToUI() {
      const saveBtn = $("vfSaveBtn");
      if (saveBtn) {
        const allow = state.editingVehicleId ? can("EDIT") : can("ENTRY");
        saveBtn.disabled = !allow;
        saveBtn.dataset.action = state.editingVehicleId ? "EDIT" : "ENTRY";
      }
      if ($("vfBtnNew")) $("vfBtnNew").hidden = !can("ENTRY");
      if ($("vfBtnTemplate")) $("vfBtnTemplate").hidden = !can("TEMPLATE_DOWNLOAD");
      if ($("vfBtnExport")) $("vfBtnExport").hidden = !can("EXPORT_EXCEL");
      if ($("vfUploadLabel")) $("vfUploadLabel").classList.toggle("is-disabled", !can("IMPORT_EXCEL"));
      if ($("vfViewEditBtn")) $("vfViewEditBtn").hidden = !can("EDIT");
    }

    // =================================================================
    // TABS & REGISTER
    // =================================================================
    function switchTab(tab) {
      state.activeTab = tab === "register" ? "register" : "entry";
      $("vfEntryView").hidden = state.activeTab !== "entry";
      $("vfRegisterView").hidden = state.activeTab !== "register";
      $("vfTabEntry").classList.toggle("is-active", state.activeTab === "entry");
      $("vfTabEntry").setAttribute("aria-selected", String(state.activeTab === "entry"));
      $("vfTabRegister").classList.toggle("is-active", state.activeTab === "register");
      $("vfTabRegister").setAttribute("aria-selected", String(state.activeTab === "register"));
      if (state.activeTab === "register") renderRegister();
    }

    function updateStats() {
      const total = state.rows.length;
      const active = state.rows.filter(v => v.status === "Active").length;
      const inactive = total - active;
      $("vfTabCount").textContent = String(total);
      $("vfStatTotal").textContent = String(total);
      $("vfStatActive").textContent = String(active);
      $("vfStatInactive").textContent = String(inactive);
    }

    async function loadRegister() {
      try {
        const r = await api("/api/vehicles");
        state.rows = r.vehicles || [];
        // Prune stale selections
        const validIds = new Set(state.rows.map(x => x.vehicle_id));
        state.selectedIds = new Set([...state.selectedIds].filter(id => validIds.has(id)));
        updateStats();
        renderRegister();
      } catch (e) {
        msg(e.message || "Could not load vehicle register.", "error");
      }
    }

    function filteredRows() {
      const q = val("vfSearch").toLowerCase();
      const s = val("vfFilter");
      return state.rows.filter(v => {
        if (s && v.status !== s) return false;
        if (!q) return true;
        return [
          v.vehicle_code, v.manufacturer_name, v.model_name, v.variant,
          v.chassis_no, v.engine_no, v.original_fuel_type_name, v.manufacturing_year
        ].some(x => String(x || "").toLowerCase().includes(q));
      });
    }

    function updateBulkBar(visibleRows) {
      const count = state.selectedIds.size;
      const bar = $("vfBulkBar");
      bar.hidden = count === 0;
      $("vfBulkText").textContent = `${count} vehicle${count === 1 ? "" : "s"} selected`;
      const allChk = $("vfCheckAll");
      if (allChk) {
        const visSelected = visibleRows.filter(v => state.selectedIds.has(v.vehicle_id)).length;
        allChk.checked = visibleRows.length > 0 && visSelected === visibleRows.length;
        allChk.indeterminate = visSelected > 0 && visSelected < visibleRows.length;
      }
    }

    function renderRegister() {
      const rows = filteredRows();
      $("vfRegCount").textContent = `${rows.length} vehicle${rows.length === 1 ? "" : "s"}`;
      updateBulkBar(rows);
      const tbody = $("vfRows");
      tbody.replaceChildren();

      if (!rows.length) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 9;
        td.className = "gen001-empty";
        td.textContent = state.rows.length
          ? "No vehicles match your search/filter."
          : "No vehicles added yet. Switch to Entry Form or upload an Excel sheet to begin.";
        tr.append(td);
        tbody.append(tr);
        return;
      }

      const canEdit = can("EDIT");
      const canDel = can("DELETE");

      rows.forEach((v, idx) => {
        const isSel = state.selectedIds.has(v.vehicle_id);
        const tr = document.createElement("tr");
        if (isSel) tr.className = "is-selected";

        const tdChk = document.createElement("td");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "gen001-cb";
        cb.id = "vfRowChk-" + idx;
        cb.name = "vf_row_select";
        cb.setAttribute("aria-label", `Select ${v.vehicle_code}`);
        cb.checked = isSel;
        cb.addEventListener("change", () => {
          if (cb.checked) state.selectedIds.add(v.vehicle_id);
          else state.selectedIds.delete(v.vehicle_id);
          tr.classList.toggle("is-selected", cb.checked);
          updateBulkBar(rows);
        });
        tdChk.append(cb);
        tr.append(tdChk);

        const tdCode = document.createElement("td");
        tdCode.className = "gen001-core-id";
        tdCode.textContent = v.vehicle_code || "—";
        tr.append(tdCode);

        const tdModel = document.createElement("td");
        const mStrong = document.createElement("strong");
        mStrong.textContent = `${v.manufacturer_name || "—"} ${v.model_name || ""}`.trim();
        tdModel.append(mStrong);
        if (v.original_factory_variant || v.variant || v.original_vehicle_category_name) {
          const sub = document.createElement("span");
          sub.className = "gen001-cell-sub";
          sub.textContent = [v.original_factory_variant || v.variant, v.original_vehicle_category_name].filter(Boolean).join(" · ");
          tdModel.append(sub);
        }
        tr.append(tdModel);

        const tdIds = document.createElement("td");
        const chSpan = document.createElement("span");
        chSpan.className = "gen001-mono";
        chSpan.textContent = v.chassis_no || "—";
        const enSub = document.createElement("span");
        enSub.className = "gen001-cell-sub gen001-mono";
        enSub.textContent = v.engine_no || "—";
        tdIds.append(chSpan, enSub);
        tr.append(tdIds);

        const tdTech = document.createElement("td");
        tdTech.textContent = [v.original_fuel_type_name, v.original_axle_configuration_name].filter(Boolean).join(" / ") || "—";
        tr.append(tdTech);

        const tdYear = document.createElement("td");
        tdYear.textContent = v.manufacturing_year || "—";
        tr.append(tdYear);

        const tdGvw = document.createElement("td");
        tdGvw.textContent = v.original_gvw_kg != null ? Number(v.original_gvw_kg).toLocaleString("en-IN") : "—";
        tr.append(tdGvw);

        const tdStatus = document.createElement("td");
        const pill = document.createElement("span");
        pill.className = "gen001-pill " + (v.status === "Active" ? "active" : "inactive");
        pill.textContent = v.status || "Active";
        tdStatus.append(pill);
        tr.append(tdStatus);

        const tdAct = document.createElement("td");
        const actWrap = document.createElement("div");
        actWrap.className = "gen001-row-actions";

        const btnView = document.createElement("button");
        btnView.type = "button";
        btnView.className = "g-btn g-btn-secondary g-btn-sm";
        btnView.textContent = "View";
        btnView.addEventListener("click", () => openViewModal(v.vehicle_id));
        actWrap.append(btnView);

        if (canEdit) {
          const btnEdit = document.createElement("button");
          btnEdit.type = "button";
          btnEdit.className = "g-btn g-btn-dark g-btn-sm";
          btnEdit.textContent = "Edit";
          btnEdit.addEventListener("click", () => loadVehicleIntoForm(v.vehicle_id));
          actWrap.append(btnEdit);
        }

        if (canDel) {
          const btnDel = document.createElement("button");
          btnDel.type = "button";
          btnDel.className = "g-btn g-btn-danger-soft g-btn-sm";
          btnDel.textContent = "Delete";
          btnDel.addEventListener("click", () => openDeleteModal([v.vehicle_id], `Delete vehicle ${v.vehicle_code} (${v.chassis_no})?`));
          actWrap.append(btnDel);
        }

        tdAct.append(actWrap);
        tr.append(tdAct);
        tbody.append(tr);
      });
    }

    // =================================================================
    // ENTRY FORM: CLEAR / LOAD / SAVE
    // =================================================================
    function clearForm() {
      state.editingVehicleId = null;
      state.editingRecord = null;
      clearVfFieldErrors();
      ["vfCode", "vfYear", "vfCountry", "vfColour", "vfChassis", "vfEngineNo", "vfCC", "vfPower", "vfAxleCount", "vfWheelCount", "vfGVW", "vfPayload", "vfChangeReason"].forEach(id => put(id, ""));
      put("vfPowerUnit", "");
      put("vfStatusSelect", "Active");
      Object.keys(REF_DEFS).forEach(k => setSelectValue(k, null, ""));
      $("vfEntryTitle").textContent = "New Vehicle Entry";
      $("vfCoreChip").textContent = "CORE ID AUTO-GENERATES ON SAVE";
      $("vfSaveState").textContent = "New vehicle · Not yet saved";
      $("vfSaveBtn").textContent = "Save Vehicle";
      $("vfReasonCard").hidden = true;
      applyPermissionsToUI();
    }

    function fillFormFromRecord(r) {
      const v = r.vehicle || {};
      state.editingVehicleId = v.vehicle_id;
      state.editingRecord = r;
      $("vfEntryTitle").textContent = `Edit Vehicle · ${v.vehicle_code}`;
      $("vfCoreChip").textContent = v.vehicle_code || "SAVED";
      put("vfCode", v.vehicle_code || "");
      put("vfYear", v.manufacturing_year ?? "");
      put("vfCountry", v.original_manufacturing_country || "");
      put("vfColour", v.vehicle_colour || "");
      put("vfChassis", v.chassis_no || "");
      put("vfEngineNo", v.engine_no || "");
      put("vfStatusSelect", v.status || "Active");
      put("vfCC", v.engine_capacity_cc ?? "");
      put("vfPower", v.engine_power_value ?? "");
      put("vfPowerUnit", v.engine_power_unit || "");
      put("vfAxleCount", v.original_axle_count ?? "");
      put("vfWheelCount", v.original_wheel_count ?? "");
      put("vfGVW", v.original_gvw_kg ?? "");
      put("vfPayload", v.original_payload_kg ?? "");
      put("vfChangeReason", "");

      setSelectValue("manufacturer", v.manufacturer_id, v.manufacturer_name);
      setSelectValue("category", v.original_vehicle_category_id, v.original_vehicle_category_name);
      setSelectValue("model", null, v.model_name);
      setSelectValue("variant", null, v.original_factory_variant || v.variant);
      setSelectValue("plant", null, v.manufacturing_plant);
      setSelectValue("vclass", v.original_vehicle_class_id, v.original_factory_class || v.original_vehicle_class_name);
      setSelectValue("fuel", v.original_fuel_type_id, v.original_fuel_type_name);
      setSelectValue("engine", v.original_engine_type_id, v.original_engine_type_name);
      setSelectValue("axle", v.original_axle_configuration_id, v.original_axle_configuration_name);
      setSelectValue("transmission", v.original_transmission_type_id, v.original_transmission_type_name);

      $("vfSaveState").textContent = `Editing ${v.vehicle_code} · Loaded from database`;
      $("vfSaveBtn").textContent = "Update Vehicle";
      $("vfReasonCard").hidden = false;
      applyPermissionsToUI();
    }

    async function loadVehicleIntoForm(id) {
      try {
        msg("Loading vehicle record…");
        const r = await api("/api/vehicle-foundation/" + id);
        fillFormFromRecord(r);
        switchTab("entry");
        msg(`Loaded ${r.vehicle.vehicle_code} for editing.`, "");
        host.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) {
        msg(e.message || "Could not load vehicle record.", "error");
      }
    }

    function buildPayload() {
      const rs = state.refState;
      return {
        manufacturer_id: rs.manufacturer?.id || null,
        manufacturer_name: rs.manufacturer?.label || "",
        original_vehicle_category_id: rs.category?.id || null,
        category_name: rs.category?.label || "",
        model_name: rs.model?.label || "",
        variant: rs.variant?.label || "",
        original_factory_variant: rs.variant?.label || "",
        manufacturing_plant: rs.plant?.label || "",
        original_manufacturing_country: val("vfCountry"),
        vehicle_colour: val("vfColour"),
        original_vehicle_class_id: rs.vclass?.id || null,
        vehicle_class_name: rs.vclass?.label || "",
        original_factory_class: rs.vclass?.label || "",
        original_fuel_type_id: rs.fuel?.id || null,
        fuel_type_name: rs.fuel?.label || "",
        original_engine_type_id: rs.engine?.id || null,
        engine_type_name: rs.engine?.label || "",
        original_axle_configuration_id: rs.axle?.id || null,
        axle_configuration_name: rs.axle?.label || "",
        original_transmission_type_id: rs.transmission?.id || null,
        transmission_type_name: rs.transmission?.label || "",
        manufacturing_year: val("vfYear"),
        chassis_no: val("vfChassis").toUpperCase(),
        engine_no: val("vfEngineNo").toUpperCase(),
        engine_capacity_cc: val("vfCC"),
        engine_power_value: val("vfPower"),
        engine_power_unit: val("vfPowerUnit"),
        original_axle_count: val("vfAxleCount"),
        original_wheel_count: val("vfWheelCount"),
        original_gvw_kg: val("vfGVW"),
        original_payload_kg: val("vfPayload"),
        status: val("vfStatusSelect") || "Active",
        change_reason: val("vfChangeReason")
      };
    }

    async function saveVehicle(e) {
      if (e) e.preventDefault();
      clearVfFieldErrors();
      const d = buildPayload();
      const missing = [];
      let firstInvalid = null;
      const mark = (label, el, errTxt) => {
        missing.push(label);
        setVfFieldError(el, errTxt);
        firstInvalid = firstInvalid || el;
      };

      if (!d.manufacturer_id && !d.manufacturer_name) {
        mark("Manufacturer", $("vfSelMount-manufacturer"), "Mandatory: Select or type a Manufacturer.");
      }
      if (!d.model_name) {
        mark("Model", $("vfSelMount-model"), "Mandatory: Select or type a Model.");
      }
      const maxYear = new Date().getFullYear() + 1;
      const yrNum = Number(d.manufacturing_year);
      if (!d.manufacturing_year) {
        mark("Manufacturing Year", $("vfYear"), "Mandatory: Enter 4-digit manufacturing year.");
      } else if (!Number.isInteger(yrNum) || yrNum < 1900 || yrNum > maxYear) {
        mark("Valid Manufacturing Year", $("vfYear"), `Enter a valid year between 1900 and ${maxYear}.`);
      }
      if (!d.chassis_no) {
        mark("Chassis Number / VIN", $("vfChassis"), "Mandatory: Enter unique Chassis / VIN.");
      }
      if (!d.engine_no) {
        mark("Engine Number", $("vfEngineNo"), "Mandatory: Enter unique original Engine Number.");
      }

      if (missing.length) {
        switchTab("entry");
        if (firstInvalid) {
          try {
            firstInvalid.scrollIntoView({ behavior: "smooth", block: "center" });
            const focusable = firstInvalid.matches?.("input,select,textarea") ? firstInvalid : firstInvalid.querySelector?.("input,select,textarea,[tabindex]");
            focusable?.focus?.();
          } catch {}
        }
        return msg("Mandatory field(s) missing: " + missing.join(", ") + ". Please fill them before saving.", "error", { title: "Mandatory Fields Missing" });
      }

      const btn = $("vfSaveBtn");
      btn.disabled = true;
      const origTxt = btn.textContent;
      btn.textContent = "Saving…";
      try {
        const isEdit = Boolean(state.editingVehicleId);
        const r = isEdit
          ? await api("/api/vehicle-foundation/" + state.editingVehicleId, d, "PUT")
          : await api("/api/vehicle-foundation", d, "POST");
        const vid = isEdit ? state.editingVehicleId : r.vehicle.vehicle_id;
        const fresh = await api("/api/vehicle-foundation/" + vid);
        fillFormFromRecord(fresh);
        $("vfSaveState").textContent = `Saved to database · ${new Date().toLocaleTimeString("en-IN")}`;
        const autoCreated = Array.isArray(r.created_masters) && r.created_masters.length
          ? ` Auto-added to master suggestions: ${r.created_masters.join(", ")}.`
          : "";
        msg(`${fresh.vehicle.vehicle_code} ${isEdit ? "updated" : "created"} successfully.${autoCreated}`, "success", {
          title: isEdit ? "Vehicle Updated" : "Vehicle Saved Successfully"
        });
        await loadRegister();
      } catch (err) {
        const errMsg = err.message || "Vehicle could not be saved.";
        if (/change reason/i.test(errMsg)) {
          $("vfReasonCard").hidden = false;
          setVfFieldError($("vfChangeReason"), errMsg);
          try { $("vfChangeReason").scrollIntoView({ behavior: "smooth", block: "center" }); $("vfChangeReason").focus(); } catch {}
        }
        msg(errMsg, "error", { title: "Could Not Save Vehicle" });
      } finally {
        btn.textContent = origTxt;
        btn.disabled = false;
        applyPermissionsToUI();
      }
    }

    // =================================================================
    // VIEW & DELETE MODALS
    // =================================================================
    async function openViewModal(id) {
      try {
        const r = await api("/api/vehicle-foundation/" + id);
        const v = r.vehicle || {};
        $("vfViewTitle").textContent = `${v.vehicle_code || "Vehicle"} — ${v.manufacturer_name || ""} ${v.model_name || ""}`.trim();
        $("vfViewSub").textContent = `Chassis: ${v.chassis_no || "—"} · Status: ${v.status || "Active"}`;
        $("vfViewEditBtn").dataset.vid = v.vehicle_id;

        const pairs = [
          ["Core ID", v.vehicle_code],
          ["Manufacturer", v.manufacturer_name],
          ["Category", v.original_vehicle_category_name],
          ["Model", v.model_name],
          ["Variant", v.original_factory_variant || v.variant],
          ["Vehicle Class", v.original_factory_class || v.original_vehicle_class_name],
          ["Mfg. Year", v.manufacturing_year],
          ["Mfg. Plant", v.manufacturing_plant],
          ["Country", v.original_manufacturing_country],
          ["Colour", v.vehicle_colour],
          ["Chassis / VIN", v.chassis_no],
          ["Engine No.", v.engine_no],
          ["Fuel Type", v.original_fuel_type_name],
          ["Engine Type", v.original_engine_type_name],
          ["Engine CC", v.engine_capacity_cc != null ? `${v.engine_capacity_cc} cc` : ""],
          ["Engine Power", v.engine_power_value != null ? `${v.engine_power_value} ${v.engine_power_unit || ""}`.trim() : ""],
          ["Axle Config", v.original_axle_configuration_name],
          ["Axles / Wheels", (v.original_axle_count || v.original_wheel_count) ? `${v.original_axle_count || "—"} / ${v.original_wheel_count || "—"}` : ""],
          ["Transmission", v.original_transmission_type_name],
          ["GVW (kg)", v.original_gvw_kg != null ? Number(v.original_gvw_kg).toLocaleString("en-IN") : ""],
          ["Payload (kg)", v.original_payload_kg != null ? Number(v.original_payload_kg).toLocaleString("en-IN") : ""]
        ];

        const gridHtml = `<div class="gen001-detail-grid">${pairs.map(([k, valText]) =>
          `<div class="gen001-detail-item"><span>${esc(k)}</span><b>${esc(valText || "—")}</b></div>`
        ).join("")}</div>`;

        const auditRows = r.audit || [];
        const auditHtml = auditRows.length
          ? `<div class="gen001-audit-list"><div class="gen001-audit-head">Change History (${auditRows.length})</div>${auditRows.slice(0, 12).map(a =>
              `<div class="gen001-audit-row"><b>${esc(a.field_name)}</b>: ${esc(a.old_value || "(blank)")} → <b>${esc(a.new_value || "(blank)")}</b><br><small style="color:#64748b">${esc(a.change_reason || "")} · ${esc(a.changed_by_name || "User")} · ${esc(new Date(a.changed_at).toLocaleString("en-IN"))}</small></div>`
            ).join("")}</div>`
          : "";

        $("vfViewBody").innerHTML = gridHtml + auditHtml;
        $("vfViewModal").hidden = false;
      } catch (e) {
        msg(e.message || "Could not open vehicle details.", "error");
      }
    }

    function openDeleteModal(ids, messageText) {
      state.pendingDeleteIds = [...ids];
      $("vfDelMsg").textContent = messageText;
      $("vfDeleteModal").hidden = false;
    }

    async function confirmDelete() {
      const ids = state.pendingDeleteIds;
      if (!ids.length) return;
      const btn = $("vfConfirmDelBtn");
      btn.disabled = true;
      try {
        if (ids.length === 1) {
          const r = await api("/api/vehicle-foundation/" + ids[0], undefined, "DELETE");
          msg(r.message || "Vehicle deleted.", "success");
          state.selectedIds.delete(ids[0]);
          if (state.editingVehicleId === ids[0]) clearForm();
        } else {
          const r = await api("/api/vehicle-foundation/bulk-delete", { vehicle_ids: ids }, "POST");
          const blockedMsg = (r.blocked || []).map(b => b.message).join(" | ");
          msg(`Deleted ${r.deleted_count} vehicle(s).` + (blockedMsg ? ` Protected: ${blockedMsg}` : ""), r.blocked?.length ? "warn" : "success");
          state.selectedIds.clear();
        }
        $("vfDeleteModal").hidden = true;
        state.pendingDeleteIds = [];
        await loadRegister();
      } catch (e) {
        $("vfDeleteModal").hidden = true;
        msg(e.message || "Could not delete vehicle.", "error");
      } finally {
        btn.disabled = false;
      }
    }

    // =================================================================
    // EXCEL: TEMPLATE / TWO-STEP PREVIEW & IMPORT / EXPORT
    // =================================================================
    async function downloadTemplate() {
      try {
        msg("Generating protected Excel template…");
        const r = await api("/api/vehicle-foundation/excel-template");
        downloadBase64Xlsx(r.file_base64, r.file_name || "RAJA_ERP_Vehicle_Core_Identity_Template.xlsx");
        msg("Excel template downloaded with protected header row and dropdown suggestions.", "success");
      } catch (e) {
        msg(e.message || "Template download failed.", "error");
      }
    }

    async function exportExcel(onlySelected = false) {
      try {
        const ids = onlySelected ? [...state.selectedIds] : [];
        if (onlySelected && !ids.length) return msg("Select at least one vehicle to export.", "warn");
        msg("Preparing Excel export…");
        const r = await api("/api/vehicle-foundation/excel-export", {
          vehicle_ids: ids,
          q: onlySelected ? "" : val("vfSearch"),
          status: onlySelected ? "" : val("vfFilter")
        }, "POST");
        downloadBase64Xlsx(r.file_base64, r.file_name || "RAJA_ERP_Vehicles.xlsx");
        msg(`Exported ${r.count} vehicle(s) to Excel.`, "success");
      } catch (e) {
        msg(e.message || "Excel export failed.", "error");
      }
    }

    function clearPreview() {
      state.preview = null;
      state.previewSelectedRows.clear();
      $("vfPreviewCard").hidden = true;
      $("vfPreviewBody").replaceChildren();
      $("vfExcelFile").value = "";
    }

    function updatePreviewSelectionUI() {
      const n = state.previewSelectedRows.size;
      const missingReq = state.preview?.analysis?.missing_required_headers?.length > 0;
      $("vfPreviewSelSummary").textContent = `${n} valid row${n === 1 ? "" : "s"} selected to import`;
      const btn = $("vfBtnCommitImport");
      btn.disabled = missingReq || n === 0;
      btn.textContent = n > 0 ? `Import ${n} Vehicle${n === 1 ? "" : "s"} into Database` : "Import Selected Rows";
      const readyRows = (state.preview?.analysis?.rows || []).filter(r => r.status === "READY");
      const allChk = $("vfPreviewCheckAll");
      if (allChk) {
        allChk.checked = readyRows.length > 0 && readyRows.every(r => state.previewSelectedRows.has(r.row));
        allChk.disabled = readyRows.length === 0;
      }
    }

    function renderPreview() {
      const p = state.preview;
      if (!p) return;
      const a = p.analysis;
      $("vfPreviewCard").hidden = false;
      $("vfPreviewTitle").textContent = `Excel Preview · ${p.file_name}`;
      $("vfPreviewSub").textContent = `Sheet: "${a.sheet_name}" · No data has been inserted yet. Click "Import" below when ready.`;

      $("vfPreviewKpis").innerHTML = `
        <span class="gen001-kpi">Total Rows: <b>${a.total_rows}</b></span>
        <span class="gen001-kpi is-ready">Ready: <b>${a.valid_count}</b></span>
        <span class="gen001-kpi is-dup">Duplicates: <b>${a.duplicate_count}</b></span>
        <span class="gen001-kpi is-err">Errors: <b>${a.error_count}</b></span>`;

      let alerts = "";
      if (a.missing_required_headers?.length) {
        alerts += `<div class="gen001-preview-alert is-err">Missing required column heading(s): <b>${esc(a.missing_required_headers.join(", "))}</b>. Please download and use the latest protected template.</div>`;
      }
      if (a.unknown_headers?.length) {
        alerts += `<div class="gen001-preview-alert is-warn">Extra / unrecognized column(s) will be safely ignored: <b>${esc(a.unknown_headers.join(", "))}</b></div>`;
      }
      if (a.new_masters?.length) {
        const chips = a.new_masters.slice(0, 40).map(m => `<span class="gen001-new-chip">${esc(m.label)}: ${esc(m.value)}</span>`).join("");
        const more = a.new_masters.length > 40 ? `<span class="gen001-new-chip">+${a.new_masters.length - 40} more</span>` : "";
        alerts += `<div class="gen001-preview-alert is-info">New master values detected — these will automatically be saved for future dropdown suggestions:<div class="gen001-chip-list">${chips}${more}</div></div>`;
      }
      $("vfPreviewAlerts").innerHTML = alerts;

      const tbody = $("vfPreviewBody");
      tbody.replaceChildren();
      if (!a.rows?.length) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 7;
        td.className = "gen001-empty";
        td.textContent = "No data rows found in this worksheet.";
        tr.append(td);
        tbody.append(tr);
      } else {
        a.rows.forEach((r, idx) => {
          const tr = document.createElement("tr");
          const isReady = r.status === "READY";
          const tdChk = document.createElement("td");
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.className = "gen001-cb";
          cb.id = "vfPrevChk-" + idx;
          cb.name = "vf_prev_row";
          cb.setAttribute("aria-label", `Select Excel row ${r.row}`);
          cb.disabled = !isReady;
          cb.checked = isReady && state.previewSelectedRows.has(r.row);
          cb.addEventListener("change", () => {
            if (cb.checked) state.previewSelectedRows.add(r.row);
            else state.previewSelectedRows.delete(r.row);
            updatePreviewSelectionUI();
          });
          tdChk.append(cb);
          tr.append(tdChk);

          const tdRow = document.createElement("td");
          tdRow.textContent = String(r.row);
          tr.append(tdRow);

          const tdSt = document.createElement("td");
          const pill = document.createElement("span");
          pill.className = "gen001-pill " + r.status.toLowerCase();
          pill.textContent = r.status;
          tdSt.append(pill);
          tr.append(tdSt);

          const tdM = document.createElement("td");
          tdM.innerHTML = `<strong>${esc(r.data.manufacturer || "—")} ${esc(r.data.model || "")}</strong>` + (r.data.variant ? `<span class="gen001-cell-sub">${esc(r.data.variant)}</span>` : "");
          tr.append(tdM);

          const tdC = document.createElement("td");
          tdC.innerHTML = `<span class="gen001-mono">${esc(r.data.chassis || "—")}</span><span class="gen001-cell-sub gen001-mono">${esc(r.data.engineNo || "—")}</span>`;
          tr.append(tdC);

          const tdY = document.createElement("td");
          tdY.textContent = [r.data.year, r.data.fuel].filter(Boolean).join(" · ") || "—";
          tr.append(tdY);

          const tdNote = document.createElement("td");
          if (r.messages?.length) {
            tdNote.style.color = r.status === "DUPLICATE" ? "#92400e" : "#991b1b";
            tdNote.style.fontWeight = "600";
            tdNote.textContent = r.messages.join("; ");
          } else if (r.new_masters?.length) {
            tdNote.style.color = "#0f766e";
            tdNote.textContent = "Will add: " + r.new_masters.join(", ");
          } else {
            tdNote.style.color = "#15803d";
            tdNote.textContent = "Ready to import";
          }
          tr.append(tdNote);

          tbody.append(tr);
        });
      }

      updatePreviewSelectionUI();
    }

    async function handleExcelPicked(file) {
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) {
        $("vfExcelFile").value = "";
        return msg("Please upload an .xlsx file of 8 MB or smaller.", "error");
      }
      try {
        msg("Reading & validating Excel file (preview only — nothing saved yet)…");
        const base64 = await new Promise((resolve, reject) => {
          const rd = new FileReader();
          rd.onload = () => resolve(String(rd.result).split(",")[1]);
          rd.onerror = reject;
          rd.readAsDataURL(file);
        });
        const analysis = await api("/api/vehicle-foundation/excel-preview", {
          file_name: file.name,
          file_base64: base64
        }, "POST");

        state.preview = { file_name: file.name, file_base64: base64, analysis };
        state.previewSelectedRows = new Set(
          (analysis.rows || []).filter(r => r.status === "READY").map(r => r.row)
        );
        renderPreview();
        msg(`Preview ready: ${analysis.valid_count} valid, ${analysis.duplicate_count} duplicate, ${analysis.error_count} error row(s). Review and click Import to save.`, analysis.valid_count ? "success" : "warn");
      } catch (e) {
        clearPreview();
        msg(e.message || "Could not preview Excel file.", "error");
      }
    }

    async function commitExcelImport() {
      const p = state.preview;
      if (!p) return;
      const selected = [...state.previewSelectedRows];
      if (!selected.length) return msg("Select at least one valid row to import.", "warn");
      const btn = $("vfBtnCommitImport");
      btn.disabled = true;
      btn.textContent = "Importing…";
      try {
        const r = await api("/api/vehicle-foundation/excel-import", {
          file_name: p.file_name,
          file_base64: p.file_base64,
          selected_rows: selected
        }, "POST");
        const newMasterTxt = r.created_masters?.length
          ? ` Auto-saved ${r.created_masters.length} new master value(s) for future dropdown suggestions.`
          : "";
        clearPreview();
        await loadRegister();
        msg(`Imported ${r.imported} vehicle(s) successfully.` + (r.skipped ? ` Skipped ${r.skipped}.` : "") + newMasterTxt, r.skipped ? "warn" : "success");
      } catch (e) {
        msg(e.message || "Excel import failed.", "error");
        updatePreviewSelectionUI();
      }
    }

    // =================================================================
    // EVENTS
    // =================================================================
    $("vfEntryForm").addEventListener("submit", saveVehicle);
    $("vfEntryForm").addEventListener("input", e => {
      const f = e.target?.closest?.(".vf-field");
      if (f?.classList.contains("is-invalid")) {
        f.classList.remove("is-invalid");
        f.querySelector(".vf-field-err")?.remove();
      }
    });
    $("vfSearch").addEventListener("input", renderRegister);
    $("vfFilter").addEventListener("change", renderRegister);
    $("vfExcelFile").addEventListener("change", e => handleExcelPicked(e.target.files[0]));

    $("vfCheckAll").addEventListener("change", e => {
      const rows = filteredRows();
      if (e.target.checked) rows.forEach(v => state.selectedIds.add(v.vehicle_id));
      else rows.forEach(v => state.selectedIds.delete(v.vehicle_id));
      renderRegister();
    });

    $("vfPreviewCheckAll").addEventListener("change", e => {
      const ready = (state.preview?.analysis?.rows || []).filter(r => r.status === "READY");
      if (e.target.checked) ready.forEach(r => state.previewSelectedRows.add(r.row));
      else state.previewSelectedRows.clear();
      renderPreview();
    });

    host.addEventListener("click", async e => {
      const tabBtn = e.target.closest("[data-tab]");
      if (tabBtn) {
        switchTab(tabBtn.dataset.tab);
        return;
      }
      const act = e.target.closest("[data-a]");
      if (!act) return;
      switch (act.dataset.a) {
        case "refresh":
          await loadRegister();
          msg("Vehicle register refreshed.", "success");
          break;
        case "close":
          if (opts.onClose) opts.onClose();
          else home?.("MST");
          break;
        case "new-clear":
          clearForm();
          msg("Entry form cleared for a new vehicle.", "");
          break;
        case "new-vehicle":
          clearForm();
          switchTab("entry");
          break;
        case "template":
          await downloadTemplate();
          break;
        case "export":
          await exportExcel(false);
          break;
        case "export-selected":
          await exportExcel(true);
          break;
        case "delete-selected":
          if (state.selectedIds.size) {
            openDeleteModal([...state.selectedIds], `Delete ${state.selectedIds.size} selected vehicle(s)?`);
          }
          break;
        case "clear-selection":
          state.selectedIds.clear();
          renderRegister();
          break;
        case "cancel-preview":
          clearPreview();
          msg("Excel upload cancelled. No data was imported.", "");
          break;
        case "commit-import":
          await commitExcelImport();
          break;
        case "close-view":
          $("vfViewModal").hidden = true;
          break;
        case "edit-from-view": {
          const vid = act.dataset.vid;
          $("vfViewModal").hidden = true;
          if (vid) await loadVehicleIntoForm(vid);
          break;
        }
        case "close-delete":
          $("vfDeleteModal").hidden = true;
          state.pendingDeleteIds = [];
          break;
        case "confirm-delete":
          await confirmDelete();
          break;
      }
    });

    // Close modals on backdrop click
    ["vfViewModal", "vfDeleteModal"].forEach(mid => {
      $(mid).addEventListener("mousedown", e => {
        if (e.target.id === mid) $(mid).hidden = true;
      });
    });

    // Boot
    (async () => {
      await loadPermissions();
      initAppSelects();
      clearForm();
      await loadRegister();
    })();
  };
})();