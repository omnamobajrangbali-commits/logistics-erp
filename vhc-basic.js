"use strict";
(() => {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const VEHICLE_CLASS_DEFAULTS = [
    "LMV – Light Motor Vehicle",
    "MGV – Medium Goods Vehicle",
    "HGV – Heavy Goods Vehicle",
    "LGV – Light Goods Vehicle"
  ];
  const GOODS_CLASS_DEFAULTS = [
    "General Purpose",
    "Special Handling",
    "Special Purpose / Dedicated"
  ];
  const HAZMAT_DEFAULTS = [
    "Flammable Liquids",
    "Flammable Gases",
    "Toxic Substances",
    "Corrosive Substances",
    "Oxidising Substances",
    "Explosives",
    "Other Dangerous Goods"
  ];
  const COMPLIANCE_DEFAULTS = [
    { key: "insurance", label: "Insurance", hasType: true },
    { key: "fitness_certificate", label: "Fitness Certificate (FC)" },
    { key: "puc", label: "Pollution Under Control (PUC)" },
    { key: "goods_carriage_permit", label: "Goods Carriage Permit" },
    { key: "national_permit", label: "National Permit" },
    { key: "national_permit_auth", label: "National Permit Authorisation" },
    { key: "road_tax", label: "Road Tax" },
    { key: "state_border_tax", label: "State Tax / Border Tax (where applicable)" },
    { key: "hazardous_goods_permit", label: "Hazardous Goods Permit / Approval (where applicable)" },
    { key: "modification_approval", label: "Vehicle Modification Approval (where applicable)" },
    { key: "alteration_approval", label: "Vehicle Alteration Approval" },
    { key: "speed_governor", label: "Speed Governor / Speed Limiting Device Compliance" },
    { key: "vltd", label: "Vehicle Location Tracking Device (VLTD) Compliance" },
    { key: "emergency_button", label: "Emergency Button Compliance" },
    { key: "hsrp", label: "HSRP Compliance" }
  ];

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  function fmtDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
    const [y, m, d] = iso.split("-");
    const mi = Number(m) - 1;
    return mi >= 0 && mi <= 11 ? `${d}/${MONTHS[mi]}/${y}` : iso;
  }

  function uidGen(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 7);
  }

  function bindBanner(uid) {
    const b = document.getElementById(`${uid}_banner`);
    const t = document.getElementById(`${uid}_bannerText`);
    const x = document.getElementById(`${uid}_bannerX`);
    if (x) x.onclick = () => { b.hidden = true; };
    return {
      show(msg, kind = "info") {
        b.className = `vx-banner is-${kind}`;
        t.textContent = msg;
        b.hidden = false;
      },
      clear() { b.hidden = true; }
    };
  }

  function makeComboController({ root, api, getOptions, setOptions, banner, getParentFor }) {
    function closeAll() {
      root.querySelectorAll(".vx-combo-menu").forEach(m => { m.hidden = true; });
    }
    function render(input, menu, type) {
      const q = input.value.trim();
      const ql = q.toLowerCase();
      const allOpts = getOptions()[type] || [];
      let values = allOpts.map(o => o.option_value);
      if (type === "MODEL" && getParentFor) {
        const p = (getParentFor("MODEL") || "").trim().toLowerCase();
        if (p) {
          const matched = allOpts.filter(o => !o.parent_value || o.parent_value.toLowerCase() === p).map(o => o.option_value);
          const others = allOpts.filter(o => o.parent_value && o.parent_value.toLowerCase() !== p).map(o => o.option_value);
          values = [...matched, ...others];
        }
      }
      const filtered = ql ? values.filter(v => v.toLowerCase().includes(ql)) : values;
      const exists = ql && values.some(v => v.toLowerCase() === ql);

      let html = filtered.slice(0, 60)
        .map(v => `<button type="button" class="vx-combo-opt" data-pick="${esc(v)}"><span>${esc(v)}</span></button>`)
        .join("");
      if (q && !exists) {
        html += `<button type="button" class="vx-combo-opt is-add" data-add="${esc(q)}"><span>+ Add "${esc(q)}"</span><small>Save</small></button>`;
      }
      if (!html) html = `<div style="padding:6px 9px;font-size:11px;color:#64748b;">Type a value to add</div>`;
      menu.innerHTML = html;
      menu.hidden = false;

      menu.querySelectorAll("[data-pick]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          input.value = btn.dataset.pick;
          menu.hidden = true;
        });
      });
      menu.querySelectorAll("[data-add]").forEach(btn => {
        btn.addEventListener("mousedown", async e => {
          e.preventDefault();
          const newVal = btn.dataset.add;
          input.value = newVal;
          menu.hidden = true;
          try {
            const parent_value = getParentFor ? (getParentFor(type) || null) : null;
            const res = await api("/api/vhc-basic/options", {
              option_type: type,
              option_value: newVal,
              parent_value
            }, "POST");
            if (res?.options) setOptions(res.options);
            banner.show(`Added "${newVal}" to dropdown.`, "success");
          } catch (err) {
            banner.show(err?.message || "Could not save option.", "error");
          }
        });
      });
    }

    root.querySelectorAll(".vx-combo[data-combo-type]").forEach(wrap => {
      const type = wrap.dataset.comboType;
      const input = wrap.querySelector("input");
      const menu = wrap.querySelector(".vx-combo-menu");
      if (!input || !menu) return;
      input.addEventListener("focus", () => { closeAll(); render(input, menu, type); });
      input.addEventListener("input", () => render(input, menu, type));
      input.addEventListener("blur", () => { setTimeout(() => { menu.hidden = true; }, 130); });
    });
  }

  function renderVehicleSummary(v) {
    if (!v) return "";
    return `
      <div class="vx-summary-strip">
        <span>ID: <b>${esc(v.vehicle_code)}</b></span>
        <span>Own: <b>${v.is_owned ? "YES" : "NO"}</b></span>
        <span>Engine: <b>${esc(v.engine_no)}</b></span>
        <span>Chassis: <b>${esc(v.chassis_no)}</b></span>
        <span>Make/Model: <b>${esc([v.manufacturer, v.variant_model].filter(Boolean).join(" ") || "—")}</b></span>
        <span>Class: <b>${esc(v.vehicle_class || "—")}</b></span>
        <span>Fuel: <b>${esc(v.fuel_type || "—")}</b></span>
        ${v.reg_no ? `<span>Reg No: <b>${esc(v.reg_no)}</b></span>` : ""}
      </div>
    `;
  }

  function bindVehiclePicker({ uid, getVehicles, onSelect, placeholder }) {
    const input = document.getElementById(`${uid}_pickInput`);
    const menu = document.getElementById(`${uid}_pickMenu`);
    const summary = document.getElementById(`${uid}_pickSummary`);
    if (placeholder && input) input.placeholder = placeholder;

    function showMatches() {
      const ql = input.value.trim().toLowerCase();
      const list = getVehicles().filter(v => {
        if (!ql) return true;
        return [
          v.vehicle_code, v.engine_no, v.chassis_no, v.manufacturer,
          v.variant_model, v.vehicle_class, v.fuel_type, v.emission_norm,
          v.manufacturing_year, v.po_no, v.agreement_no, v.reg_no
        ].some(x => String(x || "").toLowerCase().includes(ql));
      });
      if (!list.length) {
        menu.innerHTML = `<div style="padding:8px 10px;font-size:11.5px;color:#64748b;">No matching vehicle found. Create it in Vehicle Physical Form (VHC-01) first.</div>`;
      } else {
        menu.innerHTML = list.slice(0, 40).map(v => `
          <button type="button" class="vx-picker-item" data-vpick="${v.vehicle_id}">
            <span><strong class="vx-mono">${esc(v.vehicle_code)}</strong> · ${esc(v.engine_no)} / ${esc(v.chassis_no)}</span>
            <small>${esc([v.manufacturer, v.variant_model, v.manufacturing_year].filter(Boolean).join(" "))}</small>
          </button>
        `).join("");
      }
      menu.hidden = false;
      menu.querySelectorAll("[data-vpick]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          const vid = Number(btn.dataset.vpick);
          const v = getVehicles().find(x => Number(x.vehicle_id) === vid);
          if (v) {
            input.value = `${v.vehicle_code} — ${v.engine_no} (${v.manufacturer || ""})`;
            summary.innerHTML = renderVehicleSummary(v);
            menu.hidden = true;
            onSelect(v);
          }
        });
      });
    }

    input.addEventListener("focus", showMatches);
    input.addEventListener("input", showMatches);
    input.addEventListener("blur", () => { setTimeout(() => { menu.hidden = true; }, 140); });

    return {
      setSelected(v) {
        if (!v) {
          input.value = "";
          summary.innerHTML = "";
          return;
        }
        input.value = `${v.vehicle_code} — ${v.engine_no}${v.manufacturer ? " (" + v.manufacturer + ")" : ""}`;
        summary.innerHTML = renderVehicleSummary(v);
      }
    };
  }

  function makeToggle(groupEl, initialVal, onChange) {
    let val = initialVal;
    function sync() {
      groupEl.querySelectorAll(".vx-yn-btn").forEach(b => {
        b.classList.toggle("is-on", b.dataset.val === val);
      });
    }
    groupEl.querySelectorAll(".vx-yn-btn").forEach(b => {
      b.addEventListener("click", () => {
        val = b.dataset.val;
        sync();
        if (onChange) onChange(val);
      });
    });
    sync();
    return {
      get: () => val,
      set: v => { val = v; sync(); if (onChange) onChange(val); }
    };
  }

  // =========================================================================
  // FORM 01 — VHC-01: VEHICLE PHYSICAL FORM (Tab 1: Basic | Tab 2: Body)
  // =========================================================================
  window.erpVehiclePhysicalForm = function erpVehiclePhysicalForm(opts = {}) {
    const { host, api, onClose } = opts;
    if (!host || !api) return;
    const uid = uidGen("vp");
    const state = {
      mode: "form", // "form" | "register"
      tab: "basic", // "basic" | "body"
      isOwned: true,
      gpsInstalled: "NO",
      editingId: null,
      editingCode: null,
      bodyVehicle: null,
      vehicles: [],
      options: {},
      goodsClasses: GOODS_CLASS_DEFAULTS,
      hazmatTypes: HAZMAT_DEFAULTS,
      pendingDelete: null
    };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_shell">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code">VHC-01</span>
            <h2>Vehicle Physical Form</h2>
            <span class="vx-id-chip" id="${uid}_idBadge">ID: AUTO</span>
          </div>
          <div class="vx-actions">
            <button type="button" class="vx-btn is-active" data-vp-mode="form">Sheet Form</button>
            <button type="button" class="vx-btn" data-vp-mode="register">Register (<span id="${uid}_cnt">0</span>)</button>
            <button type="button" class="vx-btn is-primary" id="${uid}_newBtn">+ New</button>
            ${onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden><span id="${uid}_bannerText"></span><button type="button" class="vx-banner-x" id="${uid}_bannerX">&times;</button></div>

        <div id="${uid}_formView">
          <div class="vx-sheet-tabs">
            <button type="button" class="vx-sheet-tab is-active" data-vp-tab="basic">01 · BASIC DETAILS</button>
            <button type="button" class="vx-sheet-tab" data-vp-tab="body">02 · BODY DETAILS</button>
          </div>

          <!-- TAB 1: BASIC DETAILS (EXCEL GRID) -->
          <div id="${uid}_tab_basic">
            <form id="${uid}_basicForm" novalidate autocomplete="off">
              <div class="vx-sheet-wrap">
                <table class="vx-excel-table">
                  <thead>
                    <tr>
                      <th style="width:42px;text-align:center;">#</th>
                      <th>Field</th>
                      <th>Value</th>
                      <th style="width:42px;text-align:center;">#</th>
                      <th>Field</th>
                      <th>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr class="vx-sec-row is-green">
                      <td colspan="6">01 · Vehicle Ownership &amp; Auto ID</td>
                    </tr>
                    <tr>
                      <td class="vx-sn">ID</td>
                      <td class="vx-lbl">Vehicle ID &lt;AUTO&gt;</td>
                      <td><input class="vx-cell-input" id="${uid}_vcode" name="vehicle_code" autocomplete="off" readonly value="AUTO GENERATED ON SAVE"></td>
                      <td class="vx-sn">Q1</td>
                      <td class="vx-lbl">Kya yeh vehicle humara hai?<span class="vx-req">*</span></td>
                      <td>
                        <div class="vx-yn" id="${uid}_ownToggle">
                          <button type="button" class="vx-yn-btn is-yes is-on" data-val="YES">YES (Own)</button>
                          <button type="button" class="vx-yn-btn is-no" data-val="NO">NO (Hired / Attached)</button>
                        </div>
                      </td>
                    </tr>

                    <tr class="vx-sec-row">
                      <td colspan="6">02 · Basic Technical Details</td>
                    </tr>
                    <tr>
                      <td class="vx-sn">01</td>
                      <td class="vx-lbl">Engine No.<span class="vx-req">*</span></td>
                      <td><input class="vx-cell-input vx-upper" type="text" id="${uid}_engine_no" name="engine_no" autocomplete="off" maxlength="100" placeholder="Enter engine no."></td>
                      <td class="vx-sn">02</td>
                      <td class="vx-lbl">Chassis No.<span class="vx-req">*</span></td>
                      <td><input class="vx-cell-input vx-upper" type="text" id="${uid}_chassis_no" name="chassis_no" autocomplete="off" maxlength="100" placeholder="Enter chassis no."></td>
                    </tr>
                    <tr>
                      <td class="vx-sn">03</td>
                      <td class="vx-lbl">Manufacturing Year</td>
                      <td><input class="vx-cell-input vx-mono" type="number" id="${uid}_mfg_year" name="manufacturing_year" autocomplete="off" min="1950" max="2035" placeholder="YYYY"></td>
                      <td class="vx-sn">04</td>
                      <td class="vx-lbl">Manufacturing Company</td>
                      <td>
                        <div class="vx-combo" data-combo-type="MANUFACTURER">
                          <input class="vx-cell-input" type="text" id="${uid}_manufacturer" name="manufacturer" autocomplete="off" maxlength="120" placeholder="Select or type to add">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td class="vx-sn">05</td>
                      <td class="vx-lbl">Variant / Model</td>
                      <td>
                        <div class="vx-combo" data-combo-type="MODEL">
                          <input class="vx-cell-input" type="text" id="${uid}_variant_model" name="variant_model" autocomplete="off" maxlength="120" placeholder="Select or type to add">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                      <td class="vx-sn">06</td>
                      <td class="vx-lbl">Axle</td>
                      <td><input class="vx-cell-input vx-mono" type="number" id="${uid}_axles" name="axles" autocomplete="off" min="1" max="20" placeholder="Number"></td>
                    </tr>
                    <tr>
                      <td class="vx-sn">07</td>
                      <td class="vx-lbl">No. of Wheels</td>
                      <td><input class="vx-cell-input vx-mono" type="number" id="${uid}_num_wheels" name="num_wheels" autocomplete="off" min="2" max="60" placeholder="Number"></td>
                      <td class="vx-sn">08</td>
                      <td class="vx-lbl">No. of Tyres</td>
                      <td><input class="vx-cell-input vx-mono" type="number" id="${uid}_num_tyres" name="num_tyres" autocomplete="off" min="2" max="80" placeholder="Number"></td>
                    </tr>
                    <tr>
                      <td class="vx-sn">09</td>
                      <td class="vx-lbl">Vehicle Class / Category</td>
                      <td><select class="vx-cell-select" id="${uid}_vehicle_class" name="vehicle_class" autocomplete="off"></select></td>
                      <td class="vx-sn">10</td>
                      <td class="vx-lbl">Fuel Type</td>
                      <td>
                        <div class="vx-combo" data-combo-type="FUEL_TYPE">
                          <input class="vx-cell-input" type="text" id="${uid}_fuel_type" name="fuel_type" autocomplete="off" maxlength="80" placeholder="Diesel / CNG / EV...">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td class="vx-sn">11</td>
                      <td class="vx-lbl">Emission Norm</td>
                      <td>
                        <div class="vx-combo" data-combo-type="EMISSION_NORM">
                          <input class="vx-cell-input" type="text" id="${uid}_emission_norm" name="emission_norm" autocomplete="off" maxlength="80" placeholder="BS III / BS IV / BS VI">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                      <td class="vx-sn">12</td>
                      <td class="vx-lbl">GPS</td>
                      <td>
                        <div class="vx-yn" id="${uid}_gpsToggle">
                          <button type="button" class="vx-yn-btn is-yes" data-val="YES">YES</button>
                          <button type="button" class="vx-yn-btn is-no is-on" data-val="NO">NO</button>
                        </div>
                      </td>
                    </tr>

                    <!-- IF YES: PO DETAILS -->
                    <tr class="vx-sec-row" id="${uid}_yesHead">
                      <td colspan="6">03 · Purchase Order Details (IF YES — Own Vehicle)</td>
                    </tr>
                    <tr id="${uid}_yesRow">
                      <td class="vx-sn">13</td>
                      <td class="vx-lbl">Purchase Order No.</td>
                      <td>
                        <input class="vx-cell-input" type="text" id="${uid}_po_no" name="po_no" autocomplete="off" maxlength="100" placeholder="Optional — future PO dropdown">
                        <span class="vx-subnote">Baad mein Purchase Order dropdown se link hoga.</span>
                      </td>
                      <td class="vx-sn">14</td>
                      <td class="vx-lbl">Purchase Order Date</td>
                      <td>
                        <input class="vx-cell-input" type="date" id="${uid}_po_date" name="po_date" autocomplete="off">
                        <span class="vx-date-hint" id="${uid}_po_date_h"></span>
                      </td>
                    </tr>

                    <!-- IF NO: AGREEMENT DETAILS -->
                    <tr class="vx-sec-row is-amber" id="${uid}_noHead" hidden>
                      <td colspan="6">03 · Agreement Details (IF NO — Hired / Attached Vehicle)</td>
                    </tr>
                    <tr id="${uid}_noRow1" hidden>
                      <td class="vx-sn">13</td>
                      <td class="vx-lbl">Agreement Type</td>
                      <td>
                        <div class="vx-combo" data-combo-type="AGREEMENT_TYPE">
                          <input class="vx-cell-input" type="text" id="${uid}_agreement_type" name="agreement_type" autocomplete="off" maxlength="120" placeholder="Select or type to add">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                      <td class="vx-sn">14</td>
                      <td class="vx-lbl">Agreement No.</td>
                      <td><input class="vx-cell-input" type="text" id="${uid}_agreement_no" name="agreement_no" autocomplete="off" maxlength="100" placeholder="Agreement no."></td>
                    </tr>
                    <tr id="${uid}_noRow2" hidden>
                      <td class="vx-sn">15</td>
                      <td class="vx-lbl">Agreement Date</td>
                      <td>
                        <input class="vx-cell-input" type="date" id="${uid}_agreement_date" name="agreement_date" autocomplete="off">
                        <span class="vx-date-hint" id="${uid}_agreement_date_h"></span>
                      </td>
                      <td colspan="3" style="background:#f8fafc;"></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="vx-foot">
                <small>Naya dropdown value type karke <strong>+ Add</strong> karein — database mein save ho jayega. Save ke baad Auto Vehicle ID generate hoga.</small>
                <div class="vx-actions">
                  <button type="button" class="vx-btn" id="${uid}_resetBasicBtn">Clear</button>
                  <button type="submit" class="vx-btn is-primary" id="${uid}_saveBasicBtn">Save Vehicle Basic</button>
                </div>
              </div>
            </form>
          </div>

          <!-- TAB 2: BODY DETAILS (EXCEL GRID) -->
          <div id="${uid}_tab_body" hidden style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">
            <div class="vx-picker">
              <div class="vx-picker-row">
                <label for="${uid}_pickInput">Search Vehicle &lt;ID&gt;</label>
                <div class="vx-picker-search-wrap">
                  <input class="vx-picker-input" type="text" id="${uid}_pickInput" name="body_vehicle_search" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No, Make, Model, Year...">
                  <div class="vx-picker-menu" id="${uid}_pickMenu" hidden></div>
                </div>
              </div>
              <div id="${uid}_pickSummary"></div>
            </div>

            <form id="${uid}_bodyForm" novalidate autocomplete="off">
              <div class="vx-sheet-wrap">
                <table class="vx-excel-table">
                  <thead>
                    <tr>
                      <th style="width:42px;text-align:center;">No.</th>
                      <th>Body Details Field</th>
                      <th>Value</th>
                      <th style="width:42px;text-align:center;">No.</th>
                      <th>Body Details Field</th>
                      <th>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr class="vx-sec-row is-green">
                      <td colspan="6">Body Specifications (Linked to Vehicle ID)</td>
                    </tr>
                    <tr>
                      <td class="vx-sn">01</td>
                      <td class="vx-lbl">Body Type</td>
                      <td>
                        <div class="vx-combo" data-combo-type="BODY_TYPE">
                          <input class="vx-cell-input" type="text" id="${uid}_body_type" name="body_type" autocomplete="off" maxlength="120" placeholder="Select or type to add">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                      <td class="vx-sn">02</td>
                      <td class="vx-lbl">Body Builder / Fabricator</td>
                      <td>
                        <div class="vx-combo" data-combo-type="BODY_BUILDER">
                          <input class="vx-cell-input" type="text" id="${uid}_body_builder" name="body_builder" autocomplete="off" maxlength="160" placeholder="Select or type to add">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td class="vx-sn">03</td>
                      <td class="vx-lbl">Body Identification No.</td>
                      <td><input class="vx-cell-input vx-upper" type="text" id="${uid}_body_ident_no" name="body_ident_no" autocomplete="off" maxlength="120" placeholder="Text"></td>
                      <td class="vx-sn">04</td>
                      <td class="vx-lbl">Body Manufacturing Year</td>
                      <td><input class="vx-cell-input vx-mono" type="number" id="${uid}_body_mfg_year" name="body_mfg_year" autocomplete="off" min="1950" max="2035" placeholder="YYYY"></td>
                    </tr>
                    <tr>
                      <td class="vx-sn">05</td>
                      <td class="vx-lbl">Body Material</td>
                      <td>
                        <div class="vx-combo" data-combo-type="BODY_MATERIAL">
                          <input class="vx-cell-input" type="text" id="${uid}_body_material" name="body_material" autocomplete="off" maxlength="120" placeholder="Select or type to add">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                      <td class="vx-sn">06</td>
                      <td class="vx-lbl">Body Length</td>
                      <td><input class="vx-cell-input vx-mono" type="number" step="0.001" id="${uid}_body_length" name="body_length" autocomplete="off" placeholder="Number"></td>
                    </tr>
                    <tr>
                      <td class="vx-sn">07</td>
                      <td class="vx-lbl">Body Width</td>
                      <td><input class="vx-cell-input vx-mono" type="number" step="0.001" id="${uid}_body_width" name="body_width" autocomplete="off" placeholder="Number"></td>
                      <td class="vx-sn">08</td>
                      <td class="vx-lbl">Body Height</td>
                      <td><input class="vx-cell-input vx-mono" type="number" step="0.001" id="${uid}_body_height" name="body_height" autocomplete="off" placeholder="Number"></td>
                    </tr>
                    <tr>
                      <td class="vx-sn">09</td>
                      <td class="vx-lbl">Body Capacity</td>
                      <td><input class="vx-cell-input vx-mono" type="number" step="0.001" id="${uid}_body_capacity" name="body_capacity" autocomplete="off" placeholder="Number"></td>
                      <td class="vx-sn">10</td>
                      <td class="vx-lbl">Capacity Unit</td>
                      <td>
                        <div class="vx-combo" data-combo-type="CAPACITY_UNIT">
                          <input class="vx-cell-input" type="text" id="${uid}_capacity_unit" name="capacity_unit" autocomplete="off" maxlength="40" placeholder="CFT / CBM / KL">
                          <div class="vx-combo-menu" hidden></div>
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td class="vx-sn">11</td>
                      <td class="vx-lbl">Goods Carrying Classification</td>
                      <td colspan="4"><select class="vx-cell-select" id="${uid}_goods_class" name="goods_classification" autocomplete="off"></select></td>
                    </tr>
                    <tr>
                      <td class="vx-sn">12</td>
                      <td class="vx-lbl">Dangerous / Special Goods</td>
                      <td colspan="4"><div class="vx-checks" id="${uid}_hazmatBox"></div></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="vx-foot">
                <small>Pehle upar se Vehicle ID select karein (Engine / Chassis / Make / Model se search karein).</small>
                <div class="vx-actions">
                  <button type="button" class="vx-btn" id="${uid}_resetBodyBtn">Clear</button>
                  <button type="submit" class="vx-btn is-primary" id="${uid}_saveBodyBtn">Save Body Details</button>
                </div>
              </div>
            </form>
          </div>
        </div>

        <!-- REGISTER VIEW -->
        <div id="${uid}_regView" hidden>
          <div class="vx-reg-bar">
            <strong style="font-size:12px;">Saved Vehicles (Click Edit or Body to continue)</strong>
            <div class="vx-actions">
              <input class="vx-picker-input" style="width:250px;border-color:#94a3b8;" type="search" id="${uid}_search" name="vehicle_reg_search" autocomplete="off" placeholder="Search ID, Engine, Chassis, Make...">
              <button type="button" class="vx-btn" id="${uid}_refreshBtn">Refresh</button>
            </div>
          </div>
          <div class="vx-sheet-wrap" style="border-top:0;">
            <table class="vx-excel-table">
              <thead>
                <tr>
                  <th>Vehicle ID</th>
                  <th>Own?</th>
                  <th>Engine No.</th>
                  <th>Chassis No.</th>
                  <th>Year</th>
                  <th>Make / Model</th>
                  <th>Class / Fuel / Norm</th>
                  <th>Body</th>
                  <th>Reg No.</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody id="${uid}_tbody"><tr><td colspan="10" class="vx-empty">Loading...</td></tr></tbody>
            </table>
          </div>
        </div>

        <div class="vx-modal-bg" id="${uid}_delModal" hidden>
          <div class="vx-modal" role="dialog" aria-modal="true">
            <h4>Delete Vehicle?</h4>
            <p id="${uid}_delMsg"></p>
            <div class="vx-modal-btns">
              <button type="button" class="vx-btn" id="${uid}_delCancel">Cancel</button>
              <button type="button" class="vx-btn is-danger-solid" id="${uid}_delConfirm">Delete</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const el = id => document.getElementById(`${uid}_${id}`);
    const banner = bindBanner(uid);
    const ownToggle = makeToggle(el("ownToggle"), "YES", v => {
      state.isOwned = v === "YES";
      el("yesHead").hidden = !state.isOwned;
      el("yesRow").hidden = !state.isOwned;
      el("noHead").hidden = state.isOwned;
      el("noRow1").hidden = state.isOwned;
      el("noRow2").hidden = state.isOwned;
    });
    const gpsToggle = makeToggle(el("gpsToggle"), "NO", v => { state.gpsInstalled = v; });

    function populateStaticSelects(clsVal = "", goodsVal = "") {
      const classes = (state.options.VEHICLE_CLASS || []).map(o => o.option_value);
      const clsList = classes.length ? classes : VEHICLE_CLASS_DEFAULTS;
      el("vehicle_class").innerHTML = `<option value="">-- Select --</option>` +
        (clsVal && !clsList.includes(clsVal) ? [clsVal, ...clsList] : clsList)
          .map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
      el("vehicle_class").value = clsVal || "";

      el("goods_class").innerHTML = `<option value="">-- Select --</option>` +
        state.goodsClasses.map((g, i) => `<option value="${esc(g)}">${i + 1}. ${esc(g)}</option>`).join("");
      el("goods_class").value = goodsVal || "";
    }

    function renderHazmatChecks(selected = []) {
      const set = new Set(Array.isArray(selected) ? selected : []);
      el("hazmatBox").innerHTML = state.hazmatTypes.map((h, i) => `
        <label class="vx-check-lbl">
          <input type="checkbox" id="${uid}_hz_${i}" name="hazmat_type_${i}" autocomplete="off" value="${esc(h)}" ${set.has(h) ? "checked" : ""}>
          <span>${esc(h)}</span>
        </label>
      `).join("");
    }

    function getCheckedHazmat() {
      return Array.from(el("hazmatBox").querySelectorAll("input:checked")).map(i => i.value);
    }

    function clearBasicForm(keepBanner = false) {
      state.editingId = null;
      state.editingCode = null;
      el("basicForm").reset();
      el("vcode").value = "AUTO GENERATED ON SAVE";
      el("idBadge").textContent = "ID: AUTO";
      el("saveBasicBtn").textContent = "Save Vehicle Basic";
      el("po_date_h").textContent = "";
      el("agreement_date_h").textContent = "";
      ownToggle.set("YES");
      gpsToggle.set("NO");
      populateStaticSelects("", el("goods_class").value);
      el("basicForm").querySelectorAll(".vx-cell-err").forEach(n => n.classList.remove("vx-cell-err"));
      if (!keepBanner) banner.clear();
    }

    function clearBodyForm() {
      el("bodyForm").reset();
      el("goods_class").value = "";
      renderHazmatChecks([]);
    }

    const bodyPicker = bindVehiclePicker({
      uid,
      getVehicles: () => state.vehicles,
      onSelect: async v => {
        state.bodyVehicle = v;
        el("idBadge").textContent = `ID: ${v.vehicle_code}`;
        clearBodyForm();
        try {
          const r = await api(`/api/vhc-basic/body/${v.vehicle_id}`);
          const b = r?.body;
          if (b) {
            el("body_type").value = b.body_type || "";
            el("body_builder").value = b.body_builder || "";
            el("body_ident_no").value = b.body_ident_no || "";
            el("body_mfg_year").value = b.body_mfg_year ?? "";
            el("body_material").value = b.body_material || "";
            el("body_length").value = b.body_length ?? "";
            el("body_width").value = b.body_width ?? "";
            el("body_height").value = b.body_height ?? "";
            el("body_capacity").value = b.body_capacity ?? "";
            el("capacity_unit").value = b.capacity_unit || "";
            el("goods_class").value = b.goods_classification || "";
            renderHazmatChecks(b.hazmat_types || []);
          }
        } catch (err) {
          banner.show(err?.message || "Could not load body details.", "error");
        }
      }
    });

    function switchMode(mode) {
      state.mode = mode;
      host.querySelectorAll("[data-vp-mode]").forEach(b => b.classList.toggle("is-active", b.dataset.vpMode === mode));
      el("formView").hidden = mode !== "form";
      el("regView").hidden = mode !== "register";
      if (mode === "register") renderRegister();
    }

    function switchTab(tab) {
      state.tab = tab;
      host.querySelectorAll("[data-vp-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.vpTab === tab));
      el("tab_basic").hidden = tab !== "basic";
      el("tab_body").hidden = tab !== "body";
    }

    function fillBasicForEdit(v) {
      state.editingId = v.vehicle_id;
      state.editingCode = v.vehicle_code;
      el("vcode").value = v.vehicle_code;
      el("idBadge").textContent = `ID: ${v.vehicle_code}`;
      el("saveBasicBtn").textContent = "Update Vehicle Basic";
      ownToggle.set(v.is_owned ? "YES" : "NO");
      gpsToggle.set(v.gps_installed ? "YES" : "NO");
      el("engine_no").value = v.engine_no || "";
      el("chassis_no").value = v.chassis_no || "";
      el("mfg_year").value = v.manufacturing_year ?? "";
      el("manufacturer").value = v.manufacturer || "";
      el("variant_model").value = v.variant_model || "";
      el("axles").value = v.axles ?? "";
      el("num_wheels").value = v.num_wheels ?? "";
      el("num_tyres").value = v.num_tyres ?? "";
      populateStaticSelects(v.vehicle_class || "", el("goods_class").value);
      el("fuel_type").value = v.fuel_type || "";
      el("emission_norm").value = v.emission_norm || "";
      el("po_no").value = v.po_no || "";
      el("po_date").value = v.po_date || "";
      el("po_date_h").textContent = fmtDate(v.po_date || "");
      el("agreement_type").value = v.agreement_type || "";
      el("agreement_no").value = v.agreement_no || "";
      el("agreement_date").value = v.agreement_date || "";
      el("agreement_date_h").textContent = fmtDate(v.agreement_date || "");
      switchMode("form");
      switchTab("basic");
    }

    function renderRegister() {
      el("cnt").textContent = String(state.vehicles.length);
      const ql = el("search").value.trim().toLowerCase();
      const rows = state.vehicles.filter(v => {
        if (!ql) return true;
        return [v.vehicle_code, v.engine_no, v.chassis_no, v.manufacturer, v.variant_model, v.reg_no]
          .some(x => String(x || "").toLowerCase().includes(ql));
      });
      const tbody = el("tbody");
      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="10" class="vx-empty">No vehicles found.</td></tr>`;
        return;
      }
      tbody.innerHTML = rows.map(v => `
        <tr>
          <td class="vx-pad vx-mono">${esc(v.vehicle_code)}</td>
          <td class="vx-pad"><span class="vx-badge ${v.is_owned ? "is-yes" : "is-no"}">${v.is_owned ? "YES" : "NO"}</span></td>
          <td class="vx-pad vx-mono">${esc(v.engine_no)}</td>
          <td class="vx-pad vx-mono">${esc(v.chassis_no)}</td>
          <td class="vx-pad vx-mono">${esc(v.manufacturing_year || "—")}</td>
          <td class="vx-pad">${esc([v.manufacturer, v.variant_model].filter(Boolean).join(" / ") || "—")}</td>
          <td class="vx-pad">${esc([v.vehicle_class, v.fuel_type, v.emission_norm].filter(Boolean).join(" · ") || "—")}</td>
          <td class="vx-pad">${esc(v.body_type || "—")}</td>
          <td class="vx-pad vx-mono">${esc(v.reg_no || "—")}</td>
          <td class="vx-pad" style="white-space:nowrap;">
            <button type="button" class="vx-btn is-sm" data-edit="${v.vehicle_id}">Basic</button>
            <button type="button" class="vx-btn is-sm" data-body="${v.vehicle_id}">Body</button>
            <button type="button" class="vx-btn is-sm is-danger" data-del="${v.vehicle_id}">Del</button>
          </td>
        </tr>
      `).join("");

      tbody.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => {
        const v = state.vehicles.find(x => Number(x.vehicle_id) === Number(b.dataset.edit));
        if (v) fillBasicForEdit(v);
      });
      tbody.querySelectorAll("[data-body]").forEach(b => b.onclick = () => {
        const v = state.vehicles.find(x => Number(x.vehicle_id) === Number(b.dataset.body));
        if (!v) return;
        switchMode("form");
        switchTab("body");
        bodyPicker.setSelected(v);
        el("pickInput").dispatchEvent(new Event("focus"));
        el("pickMenu").hidden = true;
        // trigger load
        state.bodyVehicle = v;
        el("idBadge").textContent = `ID: ${v.vehicle_code}`;
        api(`/api/vhc-basic/body/${v.vehicle_id}`).then(r => {
          clearBodyForm();
          const bd = r?.body;
          if (!bd) return;
          el("body_type").value = bd.body_type || "";
          el("body_builder").value = bd.body_builder || "";
          el("body_ident_no").value = bd.body_ident_no || "";
          el("body_mfg_year").value = bd.body_mfg_year ?? "";
          el("body_material").value = bd.body_material || "";
          el("body_length").value = bd.body_length ?? "";
          el("body_width").value = bd.body_width ?? "";
          el("body_height").value = bd.body_height ?? "";
          el("body_capacity").value = bd.body_capacity ?? "";
          el("capacity_unit").value = bd.capacity_unit || "";
          el("goods_class").value = bd.goods_classification || "";
          renderHazmatChecks(bd.hazmat_types || []);
        }).catch(() => {});
      });
      tbody.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
        const v = state.vehicles.find(x => Number(x.vehicle_id) === Number(b.dataset.del));
        if (!v) return;
        state.pendingDelete = v;
        el("delMsg").textContent = `Delete ${v.vehicle_code} (${v.engine_no})?`;
        el("delModal").hidden = false;
      });
    }

    async function loadInit() {
      try {
        const r = await api("/api/vhc-basic/init");
        state.vehicles = Array.isArray(r?.vehicles) ? r.vehicles : [];
        if (r?.options) state.options = r.options;
        if (r?.meta?.goodsClasses) state.goodsClasses = r.meta.goodsClasses;
        if (r?.meta?.hazmatTypes) state.hazmatTypes = r.meta.hazmatTypes;
        populateStaticSelects(el("vehicle_class").value, el("goods_class").value);
        renderHazmatChecks(getCheckedHazmat());
      } catch (err) {
        banner.show(err?.message || "Failed to load vehicles.", "error");
      } finally {
        renderRegister();
      }
    }

    makeComboController({
      root: el("shell"), api,
      getOptions: () => state.options,
      setOptions: o => { state.options = o; },
      banner,
      getParentFor: t => (t === "MODEL" ? el("manufacturer").value.trim() : null)
    });

    el("basicForm").addEventListener("submit", async e => {
      e.preventDefault();
      el("basicForm").querySelectorAll(".vx-cell-err").forEach(n => n.classList.remove("vx-cell-err"));
      const engine_no = el("engine_no").value.trim().toUpperCase();
      const chassis_no = el("chassis_no").value.trim().toUpperCase();
      if (!engine_no) { el("engine_no").classList.add("vx-cell-err"); banner.show("Engine No. is required.", "error"); return; }
      if (!chassis_no) { el("chassis_no").classList.add("vx-cell-err"); banner.show("Chassis No. is required.", "error"); return; }

      const payload = {
        is_owned: state.isOwned,
        engine_no, chassis_no,
        manufacturing_year: el("mfg_year").value.trim() || null,
        manufacturer: el("manufacturer").value.trim() || null,
        variant_model: el("variant_model").value.trim() || null,
        axles: el("axles").value.trim() || null,
        num_wheels: el("num_wheels").value.trim() || null,
        num_tyres: el("num_tyres").value.trim() || null,
        vehicle_class: el("vehicle_class").value.trim() || null,
        fuel_type: el("fuel_type").value.trim() || null,
        emission_norm: el("emission_norm").value.trim() || null,
        gps_installed: state.gpsInstalled === "YES",
        po_no: state.isOwned ? (el("po_no").value.trim() || null) : null,
        po_date: state.isOwned ? (el("po_date").value || null) : null,
        agreement_type: !state.isOwned ? (el("agreement_type").value.trim() || null) : null,
        agreement_no: !state.isOwned ? (el("agreement_no").value.trim() || null) : null,
        agreement_date: !state.isOwned ? (el("agreement_date").value || null) : null
      };
      const btn = el("saveBasicBtn");
      btn.disabled = true;
      try {
        const isEdit = Boolean(state.editingId);
        const res = await api(isEdit ? `/api/vhc-basic/vehicles/${state.editingId}` : "/api/vhc-basic/vehicles", payload, isEdit ? "PUT" : "POST");
        if (res?.options) state.options = res.options;
        if (res?.vehicle) {
          if (isEdit) {
            const idx = state.vehicles.findIndex(x => Number(x.vehicle_id) === Number(res.vehicle.vehicle_id));
            if (idx >= 0) state.vehicles[idx] = { ...state.vehicles[idx], ...res.vehicle };
          } else {
            state.vehicles.unshift(res.vehicle);
          }
          state.bodyVehicle = res.vehicle;
          bodyPicker.setSelected(res.vehicle);
        }
        el("cnt").textContent = String(state.vehicles.length);
        clearBasicForm(true);
        banner.show(`${res?.message || "Saved."} Ab Tab 02 (Body Details) bhi bhar sakte hain.`, "success");
      } catch (err) {
        banner.show(err?.message || "Could not save vehicle.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    el("bodyForm").addEventListener("submit", async e => {
      e.preventDefault();
      if (!state.bodyVehicle) {
        banner.show("Pehle upar Search Vehicle <ID> se vehicle select karein.", "error");
        el("pickInput").focus();
        return;
      }
      const btn = el("saveBodyBtn");
      btn.disabled = true;
      try {
        const payload = {
          body_type: el("body_type").value.trim() || null,
          body_builder: el("body_builder").value.trim() || null,
          body_ident_no: el("body_ident_no").value.trim() || null,
          body_mfg_year: el("body_mfg_year").value.trim() || null,
          body_material: el("body_material").value.trim() || null,
          body_length: el("body_length").value.trim() || null,
          body_width: el("body_width").value.trim() || null,
          body_height: el("body_height").value.trim() || null,
          body_capacity: el("body_capacity").value.trim() || null,
          capacity_unit: el("capacity_unit").value.trim() || null,
          goods_classification: el("goods_class").value.trim() || null,
          hazmat_types: getCheckedHazmat()
        };
        const res = await api(`/api/vhc-basic/body/${state.bodyVehicle.vehicle_id}`, payload, "PUT");
        if (res?.options) state.options = res.options;
        const idx = state.vehicles.findIndex(x => Number(x.vehicle_id) === Number(state.bodyVehicle.vehicle_id));
        if (idx >= 0) state.vehicles[idx].body_type = payload.body_type;
        banner.show(res?.message || "Body details saved.", "success");
      } catch (err) {
        banner.show(err?.message || "Could not save body details.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    if (onClose && el("closeBtn")) el("closeBtn").onclick = onClose;
    el("newBtn").onclick = () => { clearBasicForm(); switchMode("form"); switchTab("basic"); el("engine_no").focus(); };
    el("resetBasicBtn").onclick = () => clearBasicForm();
    el("resetBodyBtn").onclick = () => clearBodyForm();
    el("refreshBtn").onclick = loadInit;
    el("search").addEventListener("input", renderRegister);
    el("po_date").addEventListener("change", e => { el("po_date_h").textContent = fmtDate(e.target.value); });
    el("agreement_date").addEventListener("change", e => { el("agreement_date_h").textContent = fmtDate(e.target.value); });
    host.querySelectorAll("[data-vp-mode]").forEach(b => b.onclick = () => switchMode(b.dataset.vpMode));
    host.querySelectorAll("[data-vp-tab]").forEach(b => b.onclick = () => switchTab(b.dataset.vpTab));

    el("delCancel").onclick = () => { state.pendingDelete = null; el("delModal").hidden = true; };
    el("delConfirm").onclick = async () => {
      const target = state.pendingDelete;
      if (!target) return;
      try {
        const res = await api(`/api/vhc-basic/vehicles/${target.vehicle_id}`, {}, "DELETE");
        state.vehicles = state.vehicles.filter(x => Number(x.vehicle_id) !== Number(target.vehicle_id));
        if (Number(state.editingId) === Number(target.vehicle_id)) clearBasicForm(true);
        el("delModal").hidden = true;
        state.pendingDelete = null;
        renderRegister();
        banner.show(res?.message || "Deleted.", "success");
      } catch (err) {
        el("delModal").hidden = true;
        banner.show(err?.message || "Delete failed.", "error");
      }
    };

    populateStaticSelects("", "");
    renderHazmatChecks([]);
    loadInit();
  };

  // =========================================================================
  // FORM 02 — VHC-02: VEHICLE COMPLIANCE FORM (Excel Matrix)
  // =========================================================================
  window.erpVehicleComplianceForm = function erpVehicleComplianceForm(opts = {}) {
    const { host, api, onClose } = opts;
    if (!host || !api) return;
    const uid = uidGen("vc");
    const state = {
      vehicles: [],
      options: {},
      selected: null,
      itemsDef: COMPLIANCE_DEFAULTS,
      isReg: "NO",
      hasHyp: "NO",
      hasIns: "NO",
      rowStatus: {}
    };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_shell">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code is-blue">VHC-02</span>
            <h2>Vehicle Compliance Form</h2>
            <span class="vx-id-chip" id="${uid}_idBadge">Select Vehicle</span>
          </div>
          <div class="vx-actions">
            <button type="button" class="vx-btn is-active" data-vc-mode="form">Compliance Sheet</button>
            <button type="button" class="vx-btn" data-vc-mode="register">Register</button>
            ${onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden><span id="${uid}_bannerText"></span><button type="button" class="vx-banner-x" id="${uid}_bannerX">&times;</button></div>

        <div id="${uid}_formView" style="display:flex;flex-direction:column;gap:8px;">
          <div class="vx-picker">
            <div class="vx-picker-row">
              <label for="${uid}_pickInput">Search Vehicle &lt;ID&gt;</label>
              <div class="vx-picker-search-wrap">
                <input class="vx-picker-input" type="text" id="${uid}_pickInput" name="comp_vehicle_search" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No, Make, Model...">
                <div class="vx-picker-menu" id="${uid}_pickMenu" hidden></div>
              </div>
            </div>
            <div id="${uid}_pickSummary"></div>
          </div>

          <form id="${uid}_form" novalidate autocomplete="off">
            <div class="vx-sheet-wrap">
              <table class="vx-excel-table">
                <thead>
                  <tr>
                    <th style="width:42px;text-align:center;">#</th>
                    <th>Compliance / Registration Field</th>
                    <th>YES / NO / Details</th>
                    <th>Ref / Policy / Cert No.</th>
                    <th style="width:145px;">From Date</th>
                    <th style="width:145px;">Valid Upto</th>
                    <th>Type / Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="vx-sec-row">
                    <td colspan="7">01 · Registration &amp; Hypothecation</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">Q1</td>
                    <td class="vx-lbl">Kya gadi ka registration hua?</td>
                    <td colspan="5">
                      <div class="vx-yn" id="${uid}_regToggle">
                        <button type="button" class="vx-yn-btn is-yes" data-val="YES">YES</button>
                        <button type="button" class="vx-yn-btn is-no is-on" data-val="NO">NO</button>
                      </div>
                    </td>
                  </tr>
                  <tr data-reg-row hidden>
                    <td class="vx-sn">01</td>
                    <td class="vx-lbl">Vehicle Reg No.</td>
                    <td colspan="2"><input class="vx-cell-input vx-upper" type="text" id="${uid}_reg_no" name="reg_no" autocomplete="off" maxlength="60" placeholder="MH12AB1234"></td>
                    <td class="vx-lbl">02 · Date</td>
                    <td colspan="2"><input class="vx-cell-input" type="date" id="${uid}_reg_date" name="reg_date" autocomplete="off"></td>
                  </tr>
                  <tr data-reg-row hidden>
                    <td class="vx-sn">03</td>
                    <td class="vx-lbl">Owner Name</td>
                    <td colspan="2"><input class="vx-cell-input" type="text" id="${uid}_owner_name" name="owner_name" autocomplete="off" maxlength="160" placeholder="Registered owner"></td>
                    <td class="vx-lbl">04 · RTO</td>
                    <td colspan="2"><input class="vx-cell-input" type="text" id="${uid}_rto" name="rto_authority" autocomplete="off" maxlength="160" placeholder="Registering Authority (RTO)"></td>
                  </tr>
                  <tr data-reg-row hidden>
                    <td class="vx-sn">05</td>
                    <td class="vx-lbl">Hypothecation</td>
                    <td colspan="5">
                      <div class="vx-yn" id="${uid}_hypToggle">
                        <button type="button" class="vx-yn-btn is-yes" data-val="YES">YES</button>
                        <button type="button" class="vx-yn-btn is-no is-on" data-val="NO">NO</button>
                      </div>
                    </td>
                  </tr>

                  <tr class="vx-sec-row is-green">
                    <td colspan="7">02 · Statutory Compliance Checklist (Linked to Vehicle ID)</td>
                  </tr>
                </tbody>
                <tbody id="${uid}_itemsBody"></tbody>
              </table>
            </div>
            <div class="vx-foot">
              <small>Insurance mein <strong>3rd Party / Comprehensive</strong> dropdown se select ya naya add kar sakte hain.</small>
              <div class="vx-actions">
                <button type="submit" class="vx-btn is-primary" id="${uid}_saveBtn">Save Compliance</button>
              </div>
            </div>
          </form>
        </div>

        <div id="${uid}_regView" hidden>
          <div class="vx-reg-bar">
            <strong style="font-size:12px;">Saved Compliance Records</strong>
            <button type="button" class="vx-btn" id="${uid}_regRefresh">Refresh</button>
          </div>
          <div class="vx-sheet-wrap" style="border-top:0;">
            <table class="vx-excel-table">
              <thead>
                <tr><th>Vehicle ID</th><th>Reg?</th><th>Reg No.</th><th>Owner</th><th>RTO</th><th>Hyp.</th><th>Insurance</th><th>Action</th></tr>
              </thead>
              <tbody id="${uid}_regBody"><tr><td colspan="8" class="vx-empty">Loading...</td></tr></tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const el = id => document.getElementById(`${uid}_${id}`);
    const banner = bindBanner(uid);

    const regToggle = makeToggle(el("regToggle"), "NO", v => {
      state.isReg = v;
      host.querySelectorAll("[data-reg-row]").forEach(r => { r.hidden = v !== "YES"; });
    });
    const hypToggle = makeToggle(el("hypToggle"), "NO", v => { state.hasHyp = v; });

    function renderComplianceRows() {
      el("itemsBody").innerHTML = state.itemsDef.map((def, idx) => {
        const sn = String(idx + 6).padStart(2, "0");
        const typeCell = def.hasType
          ? `<div class="vx-combo" data-combo-type="INSURANCE_TYPE">
               <input class="vx-cell-input" type="text" id="${uid}_it_type_${def.key}" name="comp_type_${def.key}" autocomplete="off" placeholder="3rd Party / Comprehensive">
               <div class="vx-combo-menu" hidden></div>
             </div>`
          : `<input class="vx-cell-input" type="text" id="${uid}_it_rem_${def.key}" name="comp_rem_${def.key}" autocomplete="off" maxlength="250" placeholder="Remarks">`;
        return `
          <tr>
            <td class="vx-sn">${sn}</td>
            <td class="vx-lbl">${esc(def.label)}</td>
            <td>
              <select class="vx-cell-select" id="${uid}_it_st_${def.key}" name="comp_st_${def.key}" autocomplete="off">
                <option value="">--</option>
                <option value="YES">YES</option>
                <option value="NO">NO</option>
                <option value="NA">N/A</option>
              </select>
            </td>
            <td><input class="vx-cell-input" type="text" id="${uid}_it_no_${def.key}" name="comp_no_${def.key}" autocomplete="off" maxlength="100" placeholder="No."></td>
            <td><input class="vx-cell-input" type="date" id="${uid}_it_from_${def.key}" name="comp_from_${def.key}" autocomplete="off"></td>
            <td><input class="vx-cell-input" type="date" id="${uid}_it_upto_${def.key}" name="comp_upto_${def.key}" autocomplete="off"></td>
            <td>${typeCell}</td>
          </tr>
        `;
      }).join("");

      makeComboController({
        root: el("itemsBody"), api,
        getOptions: () => state.options,
        setOptions: o => { state.options = o; },
        banner
      });
    }

    function fillComplianceData(c) {
      regToggle.set(c?.is_registered ? "YES" : "NO");
      hypToggle.set(c?.has_hypothecation ? "YES" : "NO");
      el("reg_no").value = c?.reg_no || "";
      el("reg_date").value = c?.reg_date || "";
      el("owner_name").value = c?.owner_name || "";
      el("rto").value = c?.rto_authority || "";
      const items = c?.items || {};
      for (const def of state.itemsDef) {
        const row = items[def.key] || {};
        el(`it_st_${def.key}`).value = row.status || (def.key === "insurance" && c?.has_insurance === true ? "YES" : def.key === "insurance" && c?.has_insurance === false ? "NO" : "");
        el(`it_no_${def.key}`).value = row.ref_no || "";
        el(`it_from_${def.key}`).value = row.from_date || "";
        el(`it_upto_${def.key}`).value = row.valid_upto || "";
        if (def.hasType) el(`it_type_${def.key}`).value = row.option_type || c?.insurance_type || "";
        else el(`it_rem_${def.key}`).value = row.remarks || "";
      }
    }

    const picker = bindVehiclePicker({
      uid,
      getVehicles: () => state.vehicles,
      onSelect: async v => {
        state.selected = v;
        el("idBadge").textContent = `ID: ${v.vehicle_code}`;
        try {
          const r = await api(`/api/vhc-basic/compliance/${v.vehicle_id}`);
          fillComplianceData(r?.compliance || null);
        } catch (err) {
          banner.show(err?.message || "Failed to load compliance.", "error");
        }
      }
    });

    async function loadRegister() {
      try {
        const r = await api("/api/vhc-basic/compliance-register");
        const rows = r?.records || [];
        el("regBody").innerHTML = rows.length ? rows.map(x => `
          <tr>
            <td class="vx-pad vx-mono">${esc(x.vehicle_code)}</td>
            <td class="vx-pad"><span class="vx-badge ${x.is_registered ? "is-yes" : "is-no"}">${x.is_registered ? "YES" : "NO"}</span></td>
            <td class="vx-pad vx-mono">${esc(x.reg_no || "—")}</td>
            <td class="vx-pad">${esc(x.owner_name || "—")}</td>
            <td class="vx-pad">${esc(x.rto_authority || "—")}</td>
            <td class="vx-pad">${x.has_hypothecation ? "YES" : "NO"}</td>
            <td class="vx-pad">${x.has_insurance ? esc(x.insurance_type || "YES") : "NO"}</td>
            <td class="vx-pad"><button type="button" class="vx-btn is-sm" data-open-vc="${x.vehicle_id}">Open</button></td>
          </tr>
        `).join("") : `<tr><td colspan="8" class="vx-empty">No compliance records saved yet.</td></tr>`;

        el("regBody").querySelectorAll("[data-open-vc]").forEach(btn => btn.onclick = async () => {
          const v = state.vehicles.find(x => Number(x.vehicle_id) === Number(btn.dataset.openVc));
          if (!v) return;
          switchMode("form");
          picker.setSelected(v);
          state.selected = v;
          el("idBadge").textContent = `ID: ${v.vehicle_code}`;
          const rr = await api(`/api/vhc-basic/compliance/${v.vehicle_id}`);
          fillComplianceData(rr?.compliance || null);
        });
      } catch (err) {
        banner.show(err?.message || "Failed to load compliance register.", "error");
      }
    }

    function switchMode(mode) {
      host.querySelectorAll("[data-vc-mode]").forEach(b => b.classList.toggle("is-active", b.dataset.vcMode === mode));
      el("formView").hidden = mode !== "form";
      el("regView").hidden = mode !== "register";
      if (mode === "register") loadRegister();
    }

    el("form").addEventListener("submit", async e => {
      e.preventDefault();
      if (!state.selected) {
        banner.show("Pehle Search Vehicle <ID> se vehicle select karein.", "error");
        el("pickInput").focus();
        return;
      }
      const items = {};
      for (const def of state.itemsDef) {
        items[def.key] = {
          status: el(`it_st_${def.key}`).value,
          ref_no: el(`it_no_${def.key}`).value.trim(),
          from_date: el(`it_from_${def.key}`).value || "",
          valid_upto: el(`it_upto_${def.key}`).value || "",
          option_type: def.hasType ? el(`it_type_${def.key}`).value.trim() : "",
          remarks: !def.hasType ? el(`it_rem_${def.key}`).value.trim() : ""
        };
      }
      const insRow = items.insurance || {};
      const btn = el("saveBtn");
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/compliance/${state.selected.vehicle_id}`, {
          is_registered: state.isReg === "YES",
          reg_no: el("reg_no").value.trim().toUpperCase(),
          reg_date: el("reg_date").value || null,
          owner_name: el("owner_name").value.trim(),
          rto_authority: el("rto").value.trim(),
          has_hypothecation: state.hasHyp === "YES",
          has_insurance: insRow.status === "YES" ? true : insRow.status === "NO" ? false : null,
          insurance_type: insRow.option_type || null,
          items
        }, "PUT");
        if (res?.options) state.options = res.options;
        banner.show(res?.message || "Compliance saved.", "success");
      } catch (err) {
        banner.show(err?.message || "Could not save compliance.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    if (onClose && el("closeBtn")) el("closeBtn").onclick = onClose;
    el("regRefresh").onclick = loadRegister;
    host.querySelectorAll("[data-vc-mode]").forEach(b => b.onclick = () => switchMode(b.dataset.vcMode));

    renderComplianceRows();
    api("/api/vhc-basic/init").then(r => {
      state.vehicles = r?.vehicles || [];
      if (r?.options) state.options = r.options;
      if (r?.meta?.complianceItems) {
        state.itemsDef = r.meta.complianceItems;
        renderComplianceRows();
      }
    }).catch(err => banner.show(err?.message || "Failed to load vehicles.", "error"));
  };

  // =========================================================================
  // FORM 03 & 04 — MAINTENANCE (VHC-03) & ACCOUNTING (VHC-04) EXCEL SHELLS
  // =========================================================================
  function createLinkedNoteForm({ code, badgeCls, title, kind, placeholder }, opts = {}) {
    const { host, api, onClose } = opts;
    if (!host || !api) return;
    const uid = uidGen(kind.slice(0, 2));
    const state = { vehicles: [], selected: null };

    host.innerHTML = `
      <div class="vx-shell">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code ${badgeCls}">${code}</span>
            <h2>${esc(title)}</h2>
            <span class="vx-id-chip" id="${uid}_idBadge">Select Vehicle</span>
          </div>
          <div class="vx-actions">
            ${onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>
        <div class="vx-banner" id="${uid}_banner" hidden><span id="${uid}_bannerText"></span><button type="button" class="vx-banner-x" id="${uid}_bannerX">&times;</button></div>

        <div class="vx-picker">
          <div class="vx-picker-row">
            <label for="${uid}_pickInput">Search Vehicle &lt;ID&gt;</label>
            <div class="vx-picker-search-wrap">
              <input class="vx-picker-input" type="text" id="${uid}_pickInput" name="${kind}_vehicle_search" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No, Make, Model...">
              <div class="vx-picker-menu" id="${uid}_pickMenu" hidden></div>
            </div>
          </div>
          <div id="${uid}_pickSummary"></div>
        </div>

        <form id="${uid}_form" novalidate autocomplete="off">
          <div class="vx-sheet-wrap">
            <table class="vx-excel-table">
              <thead>
                <tr><th style="width:42px;text-align:center;">#</th><th style="width:220px;">Field</th><th>Value</th></tr>
              </thead>
              <tbody>
                <tr class="vx-sec-row is-slate"><td colspan="3">${esc(title)} — Ready for Detailed Fields</td></tr>
                <tr>
                  <td class="vx-sn">01</td>
                  <td class="vx-lbl">Linked Vehicle ID</td>
                  <td><input class="vx-cell-input" id="${uid}_vid" name="${kind}_vid" autocomplete="off" readonly value="Select a vehicle above"></td>
                </tr>
                <tr>
                  <td class="vx-sn">02</td>
                  <td class="vx-lbl">Notes / Remarks</td>
                  <td><textarea class="vx-cell-textarea" id="${uid}_notes" name="${kind}_notes" autocomplete="off" placeholder="${esc(placeholder)}"></textarea></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="vx-foot">
            <small>Detailed ${esc(title)} fields jab final honge tab yahan Excel grid mein add ho jayenge.</small>
            <div class="vx-actions">
              <button type="submit" class="vx-btn is-primary" id="${uid}_saveBtn">Save Note</button>
            </div>
          </div>
        </form>
      </div>
    `;

    const el = id => document.getElementById(`${uid}_${id}`);
    const banner = bindBanner(uid);
    if (onClose && el("closeBtn")) el("closeBtn").onclick = onClose;

    bindVehiclePicker({
      uid,
      getVehicles: () => state.vehicles,
      onSelect: async v => {
        state.selected = v;
        el("idBadge").textContent = `ID: ${v.vehicle_code}`;
        el("vid").value = `${v.vehicle_code} (${v.engine_no})`;
        try {
          const r = await api(`/api/vhc-basic/${kind}/${v.vehicle_id}`);
          el("notes").value = r?.record?.notes || "";
        } catch (err) {
          banner.show(err?.message || "Could not load record.", "error");
        }
      }
    });

    el("form").addEventListener("submit", async e => {
      e.preventDefault();
      if (!state.selected) {
        banner.show("Pehle Search Vehicle <ID> se vehicle select karein.", "error");
        el("pickInput").focus();
        return;
      }
      el("saveBtn").disabled = true;
      try {
        const res = await api(`/api/vhc-basic/${kind}/${state.selected.vehicle_id}`, { notes: el("notes").value.trim() }, "PUT");
        banner.show(res?.message || "Saved.", "success");
      } catch (err) {
        banner.show(err?.message || "Could not save.", "error");
      } finally {
        el("saveBtn").disabled = false;
      }
    });

    api("/api/vhc-basic/init").then(r => {
      state.vehicles = r?.vehicles || [];
    }).catch(err => banner.show(err?.message || "Failed to load vehicles.", "error"));
  }

  window.erpVehicleMaintenanceForm = opts => createLinkedNoteForm({
    code: "VHC-03",
    badgeCls: "is-amber",
    title: "Vehicle Maintenance Form",
    kind: "maintenance",
    placeholder: "Temporary maintenance notes / reminders for this vehicle..."
  }, opts);

  window.erpVehicleAccountingForm = opts => createLinkedNoteForm({
    code: "VHC-04",
    badgeCls: "is-purple",
    title: "Vehicle Accounting Form",
    kind: "accounting",
    placeholder: "Temporary accounting / asset notes for this vehicle..."
  }, opts);

  // Backwards-compatible alias
  window.erpVehicleBasicMaster = window.erpVehiclePhysicalForm;
})();
