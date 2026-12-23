"use strict";
(() => {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const VEHICLE_CLASS_DEFAULTS = [
    "LMV – Light Motor Vehicle",
    "MGV – Medium Goods Vehicle",
    "HGV – Heavy Goods Vehicle",
    "LGV – Light Goods Vehicle"
  ];
  const AGREEMENT_TYPE_DEFAULTS = [
    "Vehicle Attachment Agreement",
    "Fleet Hire Agreement",
    "Trip-Based Hire Agreement"
  ];

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function formatDisplayDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
    const [y, m, d] = iso.split("-");
    const mi = Number(m) - 1;
    if (mi < 0 || mi > 11) return iso;
    return `${d}/${MONTHS[mi]}/${y}`;
  }

  window.erpVehicleBasicMaster = function erpVehicleBasicMaster(opts = {}) {
    const { host, api, onClose } = opts;
    if (!host || !api) return;

    const uid = "vb_" + Math.random().toString(36).slice(2, 7);
    const state = {
      mode: "form", // "form" | "register"
      tab: "basic", // "basic" | "compliance" | "maintenance" | "accounting"
      filter: "all", // "all" | "yes" | "no"
      search: "",
      saving: false,
      loading: true,
      editingId: null,
      editingCode: null,
      isOwned: true,
      vehicles: [],
      options: {
        MANUFACTURER: [],
        MODEL: [],
        AGREEMENT_TYPE: AGREEMENT_TYPE_DEFAULTS.map(v => ({ option_value: v })),
        VEHICLE_CLASS: VEHICLE_CLASS_DEFAULTS.map(v => ({ option_value: v }))
      },
      pendingDelete: null
    };

    host.innerHTML = `
      <div class="vb-shell" id="${uid}_shell">
        <div class="vb-header">
          <div>
            <div class="vb-title-group">
              <span class="vb-code-pill">VHC-01</span>
              <h2>Vehicle Master</h2>
            </div>
            <p class="vb-header-sub">Basic vehicle identity &amp; ownership foundation (Own / Hired)</p>
          </div>
          <div class="vb-header-actions">
            <div class="vb-mode-switch" role="tablist" aria-label="Vehicle Master Views">
              <button type="button" class="vb-mode-btn is-active" data-vb-mode="form">Entry Form</button>
              <button type="button" class="vb-mode-btn" data-vb-mode="register">
                Register <span class="vb-count-chip" id="${uid}_count">0</span>
              </button>
            </div>
            <button type="button" class="vb-btn is-primary" id="${uid}_newBtn">+ New Vehicle</button>
            ${onClose ? `<button type="button" class="vb-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vb-banner" id="${uid}_banner" hidden role="status" aria-live="polite">
          <span id="${uid}_bannerText"></span>
          <button type="button" class="vb-banner-close" id="${uid}_bannerClose" aria-label="Dismiss message">&times;</button>
        </div>

        <!-- ENTRY FORM VIEW -->
        <div id="${uid}_formView">
          <nav class="vb-tabs" role="tablist" aria-label="Vehicle Master Sections">
            <button type="button" class="vb-tab is-active" data-vb-tab="basic">01 · BASIC FIELD</button>
            <button type="button" class="vb-tab" data-vb-tab="compliance">02 · COMPLIANCE FIELD <span class="vb-tab-soon">Next</span></button>
            <button type="button" class="vb-tab" data-vb-tab="maintenance">03 · MAINTENANCE FIELD <span class="vb-tab-soon">Next</span></button>
            <button type="button" class="vb-tab" data-vb-tab="accounting">04 · ACCOUNTING FIELD <span class="vb-tab-soon">Next</span></button>
          </nav>

          <!-- TAB 1: BASIC FIELD -->
          <div id="${uid}_tab_basic" class="vb-card" style="margin-top:12px;">
            <div class="vb-edit-strip" id="${uid}_editStrip" hidden>
              <span>Editing Vehicle: <strong id="${uid}_editCode"></strong></span>
              <button type="button" class="vb-btn is-sm" id="${uid}_cancelEdit">Cancel Edit</button>
            </div>

            <form id="${uid}_form" novalidate autocomplete="off">
              <!-- STEP 1: OWNERSHIP QUESTION -->
              <div class="vb-own-box" id="${uid}_ownBox">
                <div class="vb-own-q">
                  <strong>Kya yeh vehicle humara hai? <span class="vb-req">*</span></strong>
                  <small>YES select karne par Purchase Order fields khulenge · NO select karne par Agreement fields khulenge.</small>
                </div>
                <div class="vb-own-options" role="radiogroup" aria-label="Kya yeh vehicle humara hai">
                  <button type="button" class="vb-own-pill is-yes is-selected" data-vb-owned="yes" aria-pressed="true">
                    <span class="vb-dot"></span> YES — Own Vehicle
                  </button>
                  <button type="button" class="vb-own-pill is-no" data-vb-owned="no" aria-pressed="false">
                    <span class="vb-dot"></span> NO — Hired / Attached
                  </button>
                </div>
              </div>

              <div class="vb-sec-head">
                <h3>Vehicle Basic Details (1 – 9)</h3>
                <span class="vb-sec-tag is-future" id="${uid}_codePreview">Auto ID on Save</span>
              </div>

              <div class="vb-grid">
                <div class="vb-field" data-field="engine_no">
                  <label for="${uid}_engine_no"><span><span class="vb-num">01.</span>Engine No. <span class="vb-req">*</span></span></label>
                  <input class="vb-input" type="text" id="${uid}_engine_no" name="engine_no" autocomplete="off" maxlength="100" placeholder="Enter engine number" style="text-transform:uppercase;">
                  <span class="vb-err-text"></span>
                </div>

                <div class="vb-field" data-field="chassis_no">
                  <label for="${uid}_chassis_no"><span><span class="vb-num">02.</span>Chassis No. <span class="vb-req">*</span></span></label>
                  <input class="vb-input" type="text" id="${uid}_chassis_no" name="chassis_no" autocomplete="off" maxlength="100" placeholder="Enter chassis number" style="text-transform:uppercase;">
                  <span class="vb-err-text"></span>
                </div>

                <div class="vb-field" data-field="manufacturing_year">
                  <label for="${uid}_mfg_year"><span><span class="vb-num">03.</span>Manufacturing Year</span><span class="vb-hint">YYYY</span></label>
                  <input class="vb-input" type="number" id="${uid}_mfg_year" name="manufacturing_year" autocomplete="off" min="1950" max="2035" step="1" placeholder="e.g. 2024">
                  <span class="vb-err-text"></span>
                </div>

                <div class="vb-field" data-field="manufacturer">
                  <label for="${uid}_manufacturer"><span><span class="vb-num">04.</span>Manufacturing Company</span><span class="vb-hint">Search / Add</span></label>
                  <div class="vb-combo" data-combo="MANUFACTURER">
                    <input class="vb-input" type="text" id="${uid}_manufacturer" name="manufacturer" autocomplete="off" maxlength="120" placeholder="Select or type to add">
                    <div class="vb-combo-menu" id="${uid}_menu_MANUFACTURER" hidden></div>
                  </div>
                  <span class="vb-err-text"></span>
                </div>

                <div class="vb-field" data-field="variant_model">
                  <label for="${uid}_variant_model"><span><span class="vb-num">05.</span>Variant / Model</span><span class="vb-hint">Search / Add</span></label>
                  <div class="vb-combo" data-combo="MODEL">
                    <input class="vb-input" type="text" id="${uid}_variant_model" name="variant_model" autocomplete="off" maxlength="120" placeholder="Select or type to add">
                    <div class="vb-combo-menu" id="${uid}_menu_MODEL" hidden></div>
                  </div>
                  <span class="vb-err-text"></span>
                </div>

                <div class="vb-field" data-field="axles">
                  <label for="${uid}_axles"><span><span class="vb-num">06.</span>Axle</span><span class="vb-hint">Number</span></label>
                  <input class="vb-input" type="number" id="${uid}_axles" name="axles" autocomplete="off" min="1" max="20" step="1" placeholder="e.g. 2">
                  <span class="vb-err-text"></span>
                </div>

                <div class="vb-field" data-field="num_wheels">
                  <label for="${uid}_num_wheels"><span><span class="vb-num">07.</span>No. of Wheels</span><span class="vb-hint">Number</span></label>
                  <input class="vb-input" type="number" id="${uid}_num_wheels" name="num_wheels" autocomplete="off" min="2" max="60" step="1" placeholder="e.g. 6">
                  <span class="vb-err-text"></span>
                </div>

                <div class="vb-field" data-field="num_tyres">
                  <label for="${uid}_num_tyres"><span><span class="vb-num">08.</span>No. of Tyres</span><span class="vb-hint">Number</span></label>
                  <input class="vb-input" type="number" id="${uid}_num_tyres" name="num_tyres" autocomplete="off" min="2" max="80" step="1" placeholder="e.g. 6">
                  <span class="vb-err-text"></span>
                </div>

                <div class="vb-field" data-field="vehicle_class">
                  <label for="${uid}_vehicle_class"><span><span class="vb-num">09.</span>Vehicle Class / Category</span></label>
                  <select class="vb-select" id="${uid}_vehicle_class" name="vehicle_class" autocomplete="off"></select>
                  <span class="vb-err-text"></span>
                </div>
              </div>

              <!-- CONDITIONAL: IF YES (OWN VEHICLE) -->
              <div class="vb-cond-block" id="${uid}_yesBlock">
                <div class="vb-sec-head">
                  <h3>Purchase Order Details (Own Vehicle)</h3>
                  <span class="vb-sec-tag is-own">IF YES</span>
                </div>
                <div class="vb-grid">
                  <div class="vb-field" data-field="po_no">
                    <label for="${uid}_po_no"><span><span class="vb-num">10.</span>Purchase Order No.</span><span class="vb-hint">Future PO link</span></label>
                    <input class="vb-input" type="text" id="${uid}_po_no" name="po_no" autocomplete="off" maxlength="100" placeholder="Enter PO No. (optional for now)">
                    <span class="vb-future-note">Baad mein Purchase Order dropdown se link hoga.</span>
                    <span class="vb-err-text"></span>
                  </div>

                  <div class="vb-field" data-field="po_date">
                    <label for="${uid}_po_date">
                      <span><span class="vb-num">11.</span>Purchase Order Date</span>
                      <span class="vb-date-preview" id="${uid}_po_date_lbl"></span>
                    </label>
                    <input class="vb-input" type="date" id="${uid}_po_date" name="po_date" autocomplete="off">
                    <span class="vb-err-text"></span>
                  </div>
                </div>
              </div>

              <!-- CONDITIONAL: IF NO (HIRED / ATTACHED VEHICLE) -->
              <div class="vb-cond-block" id="${uid}_noBlock" hidden>
                <div class="vb-sec-head">
                  <h3>Agreement Details (Hired / Attached Vehicle)</h3>
                  <span class="vb-sec-tag is-hired">IF NO</span>
                </div>
                <div class="vb-grid">
                  <div class="vb-field" data-field="agreement_type">
                    <label for="${uid}_agreement_type"><span><span class="vb-num">10.</span>Agreement Type</span><span class="vb-hint">Search / Add</span></label>
                    <div class="vb-combo" data-combo="AGREEMENT_TYPE">
                      <input class="vb-input" type="text" id="${uid}_agreement_type" name="agreement_type" autocomplete="off" maxlength="120" placeholder="Select or type to add">
                      <div class="vb-combo-menu" id="${uid}_menu_AGREEMENT_TYPE" hidden></div>
                    </div>
                    <span class="vb-err-text"></span>
                  </div>

                  <div class="vb-field" data-field="agreement_no">
                    <label for="${uid}_agreement_no"><span><span class="vb-num">11.</span>Agreement No.</span></label>
                    <input class="vb-input" type="text" id="${uid}_agreement_no" name="agreement_no" autocomplete="off" maxlength="100" placeholder="Enter agreement number">
                    <span class="vb-err-text"></span>
                  </div>

                  <div class="vb-field" data-field="agreement_date">
                    <label for="${uid}_agreement_date">
                      <span><span class="vb-num">12.</span>Agreement Date</span>
                      <span class="vb-date-preview" id="${uid}_agreement_date_lbl"></span>
                    </label>
                    <input class="vb-input" type="date" id="${uid}_agreement_date" name="agreement_date" autocomplete="off">
                    <span class="vb-err-text"></span>
                  </div>
                </div>
              </div>

              <div class="vb-form-footer">
                <span class="vb-footer-note">Naya Manufacturing Company, Variant/Model ya Agreement Type type karke <strong>+ Add</strong> karein — next time dropdown mein milega.</span>
                <div class="vb-footer-btns">
                  <button type="button" class="vb-btn" id="${uid}_resetBtn">Clear</button>
                  <button type="submit" class="vb-btn is-primary" id="${uid}_saveBtn">Save Vehicle</button>
                </div>
              </div>
            </form>
          </div>

          <!-- PLACEHOLDER TABS -->
          <div id="${uid}_tab_compliance" class="vb-placeholder" style="margin-top:12px;" hidden>
            <span class="vb-placeholder-badge">Tab 02 · Next Phase</span>
            <h3>Compliance Field</h3>
            <p>RC, Insurance, Permit, Fitness aur PUC jaise compliance fields jab final honge tab yahan add kiye jayenge.</p>
          </div>
          <div id="${uid}_tab_maintenance" class="vb-placeholder" style="margin-top:12px;" hidden>
            <span class="vb-placeholder-badge">Tab 03 · Next Phase</span>
            <h3>Maintenance Field</h3>
            <p>Service schedule, tyre/battery history aur repair tracking jab final hoga tab yahan add kiya jayega.</p>
          </div>
          <div id="${uid}_tab_accounting" class="vb-placeholder" style="margin-top:12px;" hidden>
            <span class="vb-placeholder-badge">Tab 04 · Next Phase</span>
            <h3>Accounting Field</h3>
            <p>Asset ledger, cost center aur depreciation mapping jab final hoga tab yahan add kiya jayega.</p>
          </div>
        </div>

        <!-- REGISTER VIEW -->
        <div id="${uid}_registerView" class="vb-card" hidden>
          <div class="vb-reg-toolbar">
            <div class="vb-filter-pills">
              <button type="button" class="vb-filter-pill is-active" data-vb-filter="all">All</button>
              <button type="button" class="vb-filter-pill" data-vb-filter="yes">Own (YES)</button>
              <button type="button" class="vb-filter-pill" data-vb-filter="no">Hired / Attached (NO)</button>
            </div>
            <div class="vb-search-wrap">
              <input type="search" class="vb-input" id="${uid}_search" name="vehicle_search" autocomplete="off" placeholder="Search ID, Engine, Chassis, Make, Model, PO/Agr...">
              <button type="button" class="vb-btn" id="${uid}_refreshBtn">Refresh</button>
            </div>
          </div>

          <div class="vb-table-wrap">
            <table class="vb-table">
              <thead>
                <tr>
                  <th>Vehicle ID</th>
                  <th>Own?</th>
                  <th>Engine / Chassis No.</th>
                  <th>Year</th>
                  <th>Make / Model</th>
                  <th>Axle · Wheel · Tyre</th>
                  <th>Class / Category</th>
                  <th>PO / Agreement</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody id="${uid}_tbody">
                <tr><td colspan="9" class="vb-empty">Loading vehicles...</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- DELETE CONFIRM MODAL -->
        <div class="vb-modal-backdrop" id="${uid}_delModal" hidden>
          <div class="vb-modal" role="dialog" aria-modal="true" aria-labelledby="${uid}_delTitle">
            <h4 id="${uid}_delTitle">Delete Vehicle?</h4>
            <p id="${uid}_delMsg"></p>
            <div class="vb-modal-btns">
              <button type="button" class="vb-btn" id="${uid}_delCancel">Cancel</button>
              <button type="button" class="vb-btn is-danger-solid" id="${uid}_delConfirm">Delete</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const el = id => document.getElementById(`${uid}_${id}`);

    function showBanner(msg, kind = "info") {
      const b = el("banner");
      b.className = `vb-banner is-${kind}`;
      el("bannerText").textContent = msg;
      b.hidden = false;
    }

    function clearBanner() {
      el("banner").hidden = true;
    }

    function clearFieldErrors() {
      el("ownBox").classList.remove("has-error");
      host.querySelectorAll(".vb-field").forEach(f => {
        f.classList.remove("has-error");
        const err = f.querySelector(".vb-err-text");
        if (err) err.textContent = "";
      });
    }

    function setFieldError(fieldName, msg) {
      const f = host.querySelector(`.vb-field[data-field="${fieldName}"]`);
      if (!f) return;
      f.classList.add("has-error");
      const err = f.querySelector(".vb-err-text");
      if (err) err.textContent = msg;
    }

    function updateDatePreview(inputId, lblId) {
      const v = el(inputId).value;
      el(lblId).textContent = v ? formatDisplayDate(v) : "";
    }

    function syncOwnershipUI() {
      const yes = state.isOwned === true;
      host.querySelectorAll("[data-vb-owned]").forEach(btn => {
        const active = (btn.dataset.vbOwned === "yes") === yes;
        btn.classList.toggle("is-selected", active);
        btn.setAttribute("aria-pressed", String(active));
      });
      el("yesBlock").hidden = !yes;
      el("noBlock").hidden = yes;
    }

    function populateVehicleClassSelect(selectedValue = "") {
      const sel = el("vehicle_class");
      const list = state.options.VEHICLE_CLASS || [];
      const values = list.length ? list.map(o => o.option_value) : VEHICLE_CLASS_DEFAULTS;
      const allVals = selectedValue && !values.includes(selectedValue) ? [selectedValue, ...values] : values;
      sel.innerHTML = `<option value="">-- Select Class / Category --</option>` +
        allVals.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
      sel.value = selectedValue || "";
    }

    function getComboInput(type) {
      if (type === "MANUFACTURER") return el("manufacturer");
      if (type === "MODEL") return el("variant_model");
      if (type === "AGREEMENT_TYPE") return el("agreement_type");
      return null;
    }

    function closeAllMenus() {
      host.querySelectorAll(".vb-combo-menu").forEach(m => { m.hidden = true; });
    }

    function renderComboMenu(type) {
      const input = getComboInput(type);
      const menu = el(`menu_${type}`);
      if (!input || !menu) return;
      const q = input.value.trim();
      const ql = q.toLowerCase();
      let items = (state.options[type] || []).map(o => o.option_value);
      if (type === "MODEL") {
        const mfg = el("manufacturer").value.trim().toLowerCase();
        if (mfg) {
          const matched = (state.options.MODEL || [])
            .filter(o => !o.parent_value || o.parent_value.toLowerCase() === mfg)
            .map(o => o.option_value);
          const others = (state.options.MODEL || [])
            .filter(o => o.parent_value && o.parent_value.toLowerCase() !== mfg)
            .map(o => o.option_value);
          items = [...matched, ...others];
        }
      }
      const filtered = ql ? items.filter(v => v.toLowerCase().includes(ql)) : items;
      const exactExists = ql && items.some(v => v.toLowerCase() === ql);

      let html = "";
      filtered.slice(0, 60).forEach(val => {
        html += `<button type="button" class="vb-combo-item" data-combo-pick="${esc(val)}"><span>${esc(val)}</span></button>`;
      });
      if (q && !exactExists) {
        html += `<button type="button" class="vb-combo-item is-add" data-combo-add="${esc(q)}"><span>+ Add "${esc(q)}"</span><small>Save to list</small></button>`;
      }
      if (!html) {
        html = `<div class="vb-combo-empty">Type a name to add it to dropdown.</div>`;
      }
      menu.innerHTML = html;
      menu.hidden = false;

      menu.querySelectorAll("[data-combo-pick]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          input.value = btn.dataset.comboPick;
          menu.hidden = true;
        });
      });

      menu.querySelectorAll("[data-combo-add]").forEach(btn => {
        btn.addEventListener("mousedown", async e => {
          e.preventDefault();
          const newVal = btn.dataset.comboAdd;
          input.value = newVal;
          menu.hidden = true;
          try {
            const parent = type === "MODEL" ? el("manufacturer").value.trim() : null;
            const res = await api("/api/vhc-basic/options", {
              option_type: type,
              option_value: newVal,
              parent_value: parent || null
            }, "POST");
            if (res?.options) state.options = res.options;
            showBanner(`Added "${newVal}" to dropdown list.`, "success");
          } catch (err) {
            showBanner(err?.message || "Could not save dropdown option.", "error");
          }
        });
      });
    }

    function bindCombos() {
      ["MANUFACTURER", "MODEL", "AGREEMENT_TYPE"].forEach(type => {
        const input = getComboInput(type);
        if (!input) return;
        input.addEventListener("focus", () => {
          closeAllMenus();
          renderComboMenu(type);
        });
        input.addEventListener("input", () => renderComboMenu(type));
        input.addEventListener("blur", () => {
          setTimeout(() => {
            const m = el(`menu_${type}`);
            if (m) m.hidden = true;
          }, 120);
        });
      });
    }

    function resetForm(keepBanner = false) {
      state.editingId = null;
      state.editingCode = null;
      state.isOwned = true;
      el("form").reset();
      el("editStrip").hidden = true;
      el("codePreview").textContent = "Auto ID on Save";
      el("saveBtn").textContent = "Save Vehicle";
      populateVehicleClassSelect("");
      updateDatePreview("po_date", "po_date_lbl");
      updateDatePreview("agreement_date", "agreement_date_lbl");
      clearFieldErrors();
      syncOwnershipUI();
      if (!keepBanner) clearBanner();
    }

    function fillFormForEdit(v) {
      state.editingId = v.vehicle_id;
      state.editingCode = v.vehicle_code;
      state.isOwned = Boolean(v.is_owned);
      el("editStrip").hidden = false;
      el("editCode").textContent = v.vehicle_code;
      el("codePreview").textContent = v.vehicle_code;
      el("saveBtn").textContent = "Update Vehicle";
      el("engine_no").value = v.engine_no || "";
      el("chassis_no").value = v.chassis_no || "";
      el("mfg_year").value = v.manufacturing_year ?? "";
      el("manufacturer").value = v.manufacturer || "";
      el("variant_model").value = v.variant_model || "";
      el("axles").value = v.axles ?? "";
      el("num_wheels").value = v.num_wheels ?? "";
      el("num_tyres").value = v.num_tyres ?? "";
      populateVehicleClassSelect(v.vehicle_class || "");
      el("po_no").value = v.po_no || "";
      el("po_date").value = v.po_date || "";
      el("agreement_type").value = v.agreement_type || "";
      el("agreement_no").value = v.agreement_no || "";
      el("agreement_date").value = v.agreement_date || "";
      updateDatePreview("po_date", "po_date_lbl");
      updateDatePreview("agreement_date", "agreement_date_lbl");
      clearFieldErrors();
      syncOwnershipUI();
      switchMode("form");
      switchTab("basic");
      el("engine_no").focus();
    }

    function switchMode(mode) {
      state.mode = mode;
      host.querySelectorAll("[data-vb-mode]").forEach(b => {
        b.classList.toggle("is-active", b.dataset.vbMode === mode);
      });
      el("formView").hidden = mode !== "form";
      el("registerView").hidden = mode !== "register";
      if (mode === "register") renderRegister();
    }

    function switchTab(tab) {
      state.tab = tab;
      host.querySelectorAll("[data-vb-tab]").forEach(b => {
        b.classList.toggle("is-active", b.dataset.vbTab === tab);
      });
      ["basic", "compliance", "maintenance", "accounting"].forEach(t => {
        el(`tab_${t}`).hidden = t !== tab;
      });
    }

    function renderRegister() {
      el("count").textContent = String(state.vehicles.length);
      const tbody = el("tbody");
      if (state.loading) {
        tbody.innerHTML = `<tr><td colspan="9" class="vb-empty">Loading vehicles...</td></tr>`;
        return;
      }
      const ql = state.search.trim().toLowerCase();
      const rows = state.vehicles.filter(v => {
        if (state.filter === "yes" && !v.is_owned) return false;
        if (state.filter === "no" && v.is_owned) return false;
        if (!ql) return true;
        return [
          v.vehicle_code, v.engine_no, v.chassis_no, v.manufacturer,
          v.variant_model, v.vehicle_class, v.po_no, v.agreement_type, v.agreement_no
        ].some(x => String(x || "").toLowerCase().includes(ql));
      });

      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="9" class="vb-empty">${state.vehicles.length ? "No vehicles match this search/filter." : "No vehicles saved yet. Click '+ New Vehicle' to add your first vehicle."}</td></tr>`;
        return;
      }

      tbody.innerHTML = rows.map(v => {
        const specs = [
          v.axles ? `${v.axles}A` : "—",
          v.num_wheels ? `${v.num_wheels}W` : "—",
          v.num_tyres ? `${v.num_tyres}T` : "—"
        ].join(" · ");
        const docCell = v.is_owned
          ? `<span>${esc(v.po_no || "—")}</span>${v.po_date ? `<span class="vb-subline">${esc(formatDisplayDate(v.po_date))}</span>` : ""}`
          : `<span>${esc(v.agreement_type || "—")}</span><span class="vb-subline">${esc(v.agreement_no || "")}${v.agreement_date ? (v.agreement_no ? " · " : "") + esc(formatDisplayDate(v.agreement_date)) : ""}</span>`;
        return `
          <tr>
            <td class="vb-mono">${esc(v.vehicle_code)}</td>
            <td><span class="vb-badge ${v.is_owned ? "is-yes" : "is-no"}">${v.is_owned ? "YES · OWN" : "NO · HIRED"}</span></td>
            <td><span class="vb-mono">${esc(v.engine_no)}</span><span class="vb-subline">${esc(v.chassis_no)}</span></td>
            <td class="vb-mono">${esc(v.manufacturing_year || "—")}</td>
            <td><strong>${esc(v.manufacturer || "—")}</strong><span class="vb-subline">${esc(v.variant_model || "")}</span></td>
            <td class="vb-mono">${esc(specs)}</td>
            <td>${esc(v.vehicle_class || "—")}</td>
            <td>${docCell}</td>
            <td>
              <div class="vb-row-actions">
                <button type="button" class="vb-btn is-sm" data-vb-edit="${v.vehicle_id}">Edit</button>
                <button type="button" class="vb-btn is-sm is-danger" data-vb-del="${v.vehicle_id}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      }).join("");

      tbody.querySelectorAll("[data-vb-edit]").forEach(btn => {
        btn.addEventListener("click", () => {
          const id = Number(btn.dataset.vbEdit);
          const v = state.vehicles.find(x => Number(x.vehicle_id) === id);
          if (v) fillFormForEdit(v);
        });
      });

      tbody.querySelectorAll("[data-vb-del]").forEach(btn => {
        btn.addEventListener("click", () => {
          const id = Number(btn.dataset.vbDel);
          const v = state.vehicles.find(x => Number(x.vehicle_id) === id);
          if (!v) return;
          state.pendingDelete = v;
          el("delMsg").textContent = `Are you sure you want to delete ${v.vehicle_code} (Engine: ${v.engine_no})?`;
          el("delModal").hidden = false;
        });
      });
    }

    async function loadInit() {
      state.loading = true;
      renderRegister();
      try {
        const res = await api("/api/vhc-basic/init");
        state.vehicles = Array.isArray(res?.vehicles) ? res.vehicles : [];
        if (res?.options) state.options = res.options;
        populateVehicleClassSelect(el("vehicle_class").value);
      } catch (err) {
        showBanner(err?.message || "Failed to load Vehicle Master.", "error");
      } finally {
        state.loading = false;
        renderRegister();
      }
    }

    async function handleSave(e) {
      e.preventDefault();
      clearFieldErrors();
      clearBanner();

      const engine_no = el("engine_no").value.trim().toUpperCase();
      const chassis_no = el("chassis_no").value.trim().toUpperCase();
      let hasErr = false;
      if (!engine_no) { setFieldError("engine_no", "Engine No. is required."); hasErr = true; }
      if (!chassis_no) { setFieldError("chassis_no", "Chassis No. is required."); hasErr = true; }

      const mfgYearRaw = el("mfg_year").value.trim();
      if (mfgYearRaw) {
        const y = Number(mfgYearRaw);
        if (!Number.isInteger(y) || y < 1950 || y > 2035) {
          setFieldError("manufacturing_year", "Enter a valid 4-digit year (1950–2035).");
          hasErr = true;
        }
      }
      if (hasErr) {
        showBanner("Please fill the highlighted required fields before saving.", "error");
        return;
      }

      const payload = {
        is_owned: state.isOwned,
        engine_no,
        chassis_no,
        manufacturing_year: mfgYearRaw || null,
        manufacturer: el("manufacturer").value.trim() || null,
        variant_model: el("variant_model").value.trim() || null,
        axles: el("axles").value.trim() || null,
        num_wheels: el("num_wheels").value.trim() || null,
        num_tyres: el("num_tyres").value.trim() || null,
        vehicle_class: el("vehicle_class").value.trim() || null,
        po_no: state.isOwned ? (el("po_no").value.trim() || null) : null,
        po_date: state.isOwned ? (el("po_date").value || null) : null,
        agreement_type: !state.isOwned ? (el("agreement_type").value.trim() || null) : null,
        agreement_no: !state.isOwned ? (el("agreement_no").value.trim() || null) : null,
        agreement_date: !state.isOwned ? (el("agreement_date").value || null) : null
      };

      state.saving = true;
      el("saveBtn").disabled = true;
      el("saveBtn").textContent = state.editingId ? "Updating..." : "Saving...";

      try {
        const isEdit = Boolean(state.editingId);
        const url = isEdit ? `/api/vhc-basic/vehicles/${state.editingId}` : "/api/vhc-basic/vehicles";
        const method = isEdit ? "PUT" : "POST";
        const res = await api(url, payload, method);
        if (res?.options) state.options = res.options;
        if (res?.vehicle) {
          if (isEdit) {
            const idx = state.vehicles.findIndex(x => Number(x.vehicle_id) === Number(res.vehicle.vehicle_id));
            if (idx >= 0) state.vehicles[idx] = res.vehicle;
          } else {
            state.vehicles.unshift(res.vehicle);
          }
        }
        resetForm(true);
        renderRegister();
        showBanner(res?.message || "Vehicle saved successfully.", "success");
      } catch (err) {
        showBanner(err?.message || "Could not save vehicle.", "error");
      } finally {
        state.saving = false;
        el("saveBtn").disabled = false;
        el("saveBtn").textContent = state.editingId ? "Update Vehicle" : "Save Vehicle";
      }
    }

    // Bind events
    el("bannerClose").onclick = clearBanner;
    if (onClose && el("closeBtn")) el("closeBtn").onclick = onClose;
    el("newBtn").onclick = () => { resetForm(); switchMode("form"); switchTab("basic"); el("engine_no").focus(); };
    el("resetBtn").onclick = () => resetForm();
    el("cancelEdit").onclick = () => resetForm();
    el("form").addEventListener("submit", handleSave);

    host.querySelectorAll("[data-vb-mode]").forEach(b => {
      b.addEventListener("click", () => switchMode(b.dataset.vbMode));
    });
    host.querySelectorAll("[data-vb-tab]").forEach(b => {
      b.addEventListener("click", () => switchTab(b.dataset.vbTab));
    });
    host.querySelectorAll("[data-vb-owned]").forEach(b => {
      b.addEventListener("click", () => {
        state.isOwned = b.dataset.vbOwned === "yes";
        syncOwnershipUI();
      });
    });

    el("po_date").addEventListener("change", () => updateDatePreview("po_date", "po_date_lbl"));
    el("agreement_date").addEventListener("change", () => updateDatePreview("agreement_date", "agreement_date_lbl"));

    host.querySelectorAll("[data-vb-filter]").forEach(b => {
      b.addEventListener("click", () => {
        state.filter = b.dataset.vbFilter;
        host.querySelectorAll("[data-vb-filter]").forEach(x => x.classList.toggle("is-active", x === b));
        renderRegister();
      });
    });
    el("search").addEventListener("input", e => {
      state.search = e.target.value;
      renderRegister();
    });
    el("refreshBtn").onclick = loadInit;

    el("delCancel").onclick = () => { state.pendingDelete = null; el("delModal").hidden = true; };
    el("delConfirm").onclick = async () => {
      const target = state.pendingDelete;
      if (!target) return;
      el("delConfirm").disabled = true;
      try {
        const res = await api(`/api/vhc-basic/vehicles/${target.vehicle_id}`, {}, "DELETE");
        state.vehicles = state.vehicles.filter(x => Number(x.vehicle_id) !== Number(target.vehicle_id));
        if (Number(state.editingId) === Number(target.vehicle_id)) resetForm(true);
        el("delModal").hidden = true;
        state.pendingDelete = null;
        renderRegister();
        showBanner(res?.message || "Vehicle deleted.", "success");
      } catch (err) {
        el("delModal").hidden = true;
        showBanner(err?.message || "Could not delete vehicle.", "error");
      } finally {
        el("delConfirm").disabled = false;
      }
    };

    populateVehicleClassSelect("");
    syncOwnershipUI();
    bindCombos();
    loadInit();
  };
})();
