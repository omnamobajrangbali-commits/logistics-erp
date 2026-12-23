"use strict";
(() => {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const GOODS_CLASSES_FALLBACK = [
    { key: "GENERAL", label: "General Cargo / Normal Goods", desc: "Cement, steel, construction & normal trading cargo — standard body & compliance." },
    { key: "SPECIAL", label: "Special Handling Goods", desc: "Food, dairy, pharma, cold-chain, fragile goods — modified/insulated body & extra compliance." },
    { key: "HAZARDOUS", label: "Hazardous / Dangerous Goods (Sensitive)", desc: "Flammable, toxic, corrosive, explosive goods — specialized safety body & strict statutory approvals." }
  ];

  const SPECIAL_HANDLING_FALLBACK = [
    "Food Grade / FSSAI",
    "Cold Chain / Refrigerated",
    "Pharma / Temperature Controlled",
    "Fragile / Shock-Sensitive",
    "Moisture Sensitive",
    "Other Special Handling"
  ];

  const HAZMAT_FALLBACK = [
    "Flammable Liquids",
    "Flammable Gases",
    "Toxic Substances",
    "Corrosive Substances",
    "Oxidising Substances",
    "Explosives",
    "Other Dangerous Goods"
  ];

  const COMPLIANCE_FALLBACK = [
    { key: "insurance", label: "Insurance", tier: "GENERAL", hasType: true },
    { key: "fitness_certificate", label: "Fitness Certificate (FC)", tier: "GENERAL" },
    { key: "puc", label: "Pollution Under Control (PUC)", tier: "GENERAL" },
    { key: "goods_carriage_permit", label: "Goods Carriage Permit", tier: "GENERAL" },
    { key: "national_permit", label: "National Permit (Inter-State)", tier: "GENERAL" },
    { key: "national_permit_auth", label: "National Permit Authorisation", tier: "GENERAL" },
    { key: "road_tax", label: "Road Tax", tier: "GENERAL" },
    { key: "state_border_tax", label: "State Tax / Border Tax (where applicable)", tier: "GENERAL" },
    { key: "modification_approval", label: "Vehicle Modification Approval (where applicable)", tier: "GENERAL" },
    { key: "alteration_approval", label: "Vehicle Alteration Approval", tier: "GENERAL" },
    { key: "speed_governor", label: "Speed Governor / SLD Compliance", tier: "GENERAL" },
    { key: "vltd", label: "Vehicle Location Tracking Device (VLTD)", tier: "GENERAL" },
    { key: "emergency_button", label: "Emergency Button Compliance", tier: "GENERAL" },
    { key: "hsrp", label: "HSRP Compliance", tier: "GENERAL" },
    { key: "fssai_hygiene", label: "FSSAI / Food Grade Hygiene Approval", tier: "SPECIAL" },
    { key: "cold_chain_calibration", label: "Temperature / Cold-Chain Calibration Approval", tier: "SPECIAL" },
    { key: "special_carrier_clearance", label: "Special Carrier / Hygiene Clearance", tier: "SPECIAL" },
    { key: "hazardous_goods_permit", label: "Hazardous Goods Permit / Approval", tier: "HAZARDOUS" },
    { key: "peso_license", label: "PESO / Explosive Safety License", tier: "HAZARDOUS" },
    { key: "driver_hazmat_endorsement", label: "Driver Hazardous Goods Endorsement Requirement", tier: "HAZARDOUS" },
    { key: "trem_card_kit", label: "TREM Card / Emergency Safety Kit Requirement", tier: "HAZARDOUS" },
    { key: "hazmat_body_safety", label: "Hazmat Body Safety Inspection Approval", tier: "HAZARDOUS" }
  ];

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  function fmtDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return "";
    const [y, m, d] = String(iso).split("-");
    const mi = Number(m) - 1;
    return mi >= 0 && mi <= 11 ? `${d}/${MONTHS[mi]}/${y}` : iso;
  }

  function fmtMoney(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "—";
    return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function uidGen(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 8);
  }

  function normalizeTier(raw) {
    const s = String(raw || "").trim().toUpperCase();
    if (s === "HAZARDOUS" || s.includes("HAZARD") || s.includes("DANGEROUS") || s.includes("DEDICATED")) return "HAZARDOUS";
    if (s === "SPECIAL" || s.includes("SPECIAL HANDLING")) return "SPECIAL";
    return "GENERAL";
  }

  function tierLabel(raw) {
    const t = normalizeTier(raw);
    if (t === "HAZARDOUS") return "Hazardous / Dangerous";
    if (t === "SPECIAL") return "Special Handling";
    return "General Cargo";
  }

  function tierBadgeHtml(raw) {
    const t = normalizeTier(raw);
    const cls = t === "HAZARDOUS" ? "is-hazardous" : t === "SPECIAL" ? "is-special" : "is-general";
    return `<span class="vx-tier-badge ${cls}">${esc(tierLabel(t))}</span>`;
  }

  function computeCompaniesActRate(method, cost, residual, usefulLife) {
    const c = Number(cost);
    const r = Number(residual ?? 0);
    const n = Number(usefulLife);
    if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(n) || n <= 0) return null;
    const safeR = Math.max(0, Math.min(r, c));
    if (String(method || "SLM").toUpperCase() === "WDV") {
      if (safeR <= 0) return Number((100 / n).toFixed(2));
      const rate = (1 - Math.pow(safeR / c, 1 / n)) * 100;
      return Number(Math.max(0, Math.min(100, rate)).toFixed(2));
    }
    const slmRate = (((c - safeR) / c) / n) * 100;
    return Number(Math.max(0, Math.min(100, slmRate)).toFixed(2));
  }

  function buildDepSchedule(method, cost, residual, usefulLife, ratePct) {
    const c = Number(cost);
    const n = Math.ceil(Number(usefulLife));
    const rate = Number(ratePct);
    if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(n) || n < 1 || !Number.isFinite(rate) || rate <= 0) return [];
    const safeR = Math.max(0, Math.min(Number(residual ?? 0), c));
    const rows = [];
    let wdv = c;
    const maxYears = Math.min(n, 20);
    const isWdv = String(method || "SLM").toUpperCase() === "WDV";
    for (let yr = 1; yr <= maxYears; yr++) {
      if (wdv <= safeR) break;
      const opening = wdv;
      let dep = isWdv ? (opening * rate) / 100 : (c * rate) / 100;
      if (opening - dep < safeR || yr === n) dep = Math.max(0, opening - safeR);
      const closing = Math.max(safeR, opening - dep);
      rows.push({ year: yr, opening, annual: dep, monthly: dep / 12, closing });
      wdv = closing;
    }
    return rows;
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

  function createConfirmModal(root, uid) {
    const bg = document.createElement("div");
    bg.className = "vx-modal-bg";
    bg.hidden = true;
    bg.innerHTML = `
      <div class="vx-modal" role="dialog" aria-modal="true" aria-labelledby="${uid}_modalTitle">
        <h4 id="${uid}_modalTitle">Confirm Action</h4>
        <p id="${uid}_modalMsg"></p>
        <div class="vx-modal-btns">
          <button type="button" class="vx-btn" id="${uid}_modalCancel">Cancel</button>
          <button type="button" class="vx-btn is-danger-solid" id="${uid}_modalOk">Delete</button>
        </div>
      </div>`;
    root.appendChild(bg);
    const titleEl = bg.querySelector(`#${uid}_modalTitle`);
    const msgEl = bg.querySelector(`#${uid}_modalMsg`);
    const okBtn = bg.querySelector(`#${uid}_modalOk`);
    const cancelBtn = bg.querySelector(`#${uid}_modalCancel`);
    let resolver = null;
    const close = val => {
      bg.hidden = true;
      if (resolver) { const fn = resolver; resolver = null; fn(val); }
    };
    cancelBtn.onclick = () => close(false);
    okBtn.onclick = () => close(true);
    bg.addEventListener("click", e => { if (e.target === bg) close(false); });
    return (title, msg, okLabel = "Delete") => {
      titleEl.textContent = title;
      msgEl.textContent = msg;
      okBtn.textContent = okLabel;
      bg.hidden = false;
      return new Promise(res => { resolver = res; });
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
          input.dispatchEvent(new Event("change", { bubbles: true }));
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
            banner.show(`Added "${newVal}" to ${type.replace(/_/g, " ")} list.`, "success");
          } catch (err) {
            banner.show(err.message || "Could not add dropdown option.", "error");
          }
        });
      });
    }

    function bindInput(input) {
      const type = input.dataset.comboType;
      const menu = input.parentElement.querySelector(".vx-combo-menu");
      if (!type || !menu || input.dataset.comboBound) return;
      input.dataset.comboBound = "1";
      input.addEventListener("focus", () => { closeAll(); render(input, menu, type); });
      input.addEventListener("input", () => render(input, menu, type));
      input.addEventListener("blur", () => { setTimeout(() => { menu.hidden = true; }, 160); });
    }

    return {
      bindAll() { root.querySelectorAll("input[data-combo-type]").forEach(bindInput); },
      closeAll
    };
  }

  function makeVehiclePicker({ uid, getVehicles, onSelect, summaryEl }) {
    const input = document.getElementById(`${uid}_vsearch`);
    const menu = document.getElementById(`${uid}_vmenu`);
    if (!input || !menu) return { setSelected() {} };

    function renderMenu(q) {
      const ql = String(q || "").trim().toLowerCase();
      const all = getVehicles() || [];
      const matches = ql
        ? all.filter(v => [
            v.vehicle_code, v.engine_no, v.chassis_no, v.manufacturer, v.variant_model,
            v.reg_no, v.vehicle_class, v.fuel_type, v.emission_norm, v.manufacturing_year, v.goods_tier
          ].some(val => String(val || "").toLowerCase().includes(ql)))
        : all;
      if (!matches.length) {
        menu.innerHTML = `<div style="padding:8px 10px;font-size:11.5px;color:#64748b;">No matching vehicles found.</div>`;
      } else {
        menu.innerHTML = matches.slice(0, 60).map(v => `
          <button type="button" class="vx-picker-item" data-vid="${esc(v.vehicle_id)}">
            <span><b>${esc(v.vehicle_code)}</b> · ${esc(v.manufacturer || "")} ${esc(v.variant_model || "")} ${v.reg_no ? "· " + esc(v.reg_no) : ""}</span>
            <span style="display:inline-flex;align-items:center;gap:6px;">${tierBadgeHtml(v.goods_tier)} <span class="vx-mono" style="font-size:10px;color:#475569;">${esc(v.engine_no)}</span></span>
          </button>`).join("");
      }
      menu.hidden = false;
      menu.querySelectorAll("[data-vid]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          const v = all.find(x => String(x.vehicle_id) === String(btn.dataset.vid));
          if (v) {
            menu.hidden = true;
            setSelected(v);
            onSelect(v);
          }
        });
      });
    }

    function setSelected(v, tierOverride) {
      if (!v) {
        input.value = "";
        if (summaryEl) summaryEl.hidden = true;
        return;
      }
      input.value = `${v.vehicle_code} — ${v.manufacturer || ""} ${v.variant_model || ""} (${v.engine_no})`;
      if (summaryEl) {
        const tier = tierOverride || v.goods_tier || "GENERAL";
        summaryEl.hidden = false;
        summaryEl.innerHTML = `
          <span>ID: <b>${esc(v.vehicle_code)}</b></span>
          <span>Own: <b>${v.is_owned ? "YES" : "NO"}</b></span>
          <span>Engine: <b>${esc(v.engine_no)}</b></span>
          <span>Chassis: <b>${esc(v.chassis_no)}</b></span>
          ${v.manufacturer ? `<span>Make: <b>${esc(v.manufacturer)}</b></span>` : ""}
          ${v.variant_model ? `<span>Model: <b>${esc(v.variant_model)}</b></span>` : ""}
          ${v.reg_no ? `<span>Reg No: <b>${esc(v.reg_no)}</b></span>` : ""}
          <span>Goods Tier: ${tierBadgeHtml(tier)}</span>`;
      }
    }

    input.addEventListener("focus", () => renderMenu(input.value.includes("—") ? "" : input.value));
    input.addEventListener("input", () => renderMenu(input.value));
    input.addEventListener("blur", () => { setTimeout(() => { menu.hidden = true; }, 160); });
    return { setSelected };
  }

  function comboCell(id, name, type, value, placeholder = "Select or type to add") {
    return `
      <div class="vx-combo">
        <input type="text" id="${esc(id)}" name="${esc(name)}" class="vx-cell-input"
               data-combo-type="${esc(type)}" autocomplete="off"
               value="${esc(value || "")}" placeholder="${esc(placeholder)}">
        <div class="vx-combo-menu" hidden></div>
      </div>`;
  }

  function ynCell(idPrefix, currentVal, onChangeAttr, showNa = false) {
    const isYes = currentVal === true || currentVal === "YES";
    const isNo = currentVal === false || currentVal === "NO";
    return `
      <div class="vx-yn" role="group" id="${esc(idPrefix)}_grp">
        <button type="button" class="vx-yn-btn is-yes ${isYes ? "is-on" : ""}" ${onChangeAttr}="YES">YES</button>
        <button type="button" class="vx-yn-btn is-no ${isNo ? "is-on" : ""}" ${onChangeAttr}="NO">NO</button>
        ${showNa ? `<button type="button" class="vx-yn-btn is-na ${(!isYes && !isNo) ? "is-on" : ""}" ${onChangeAttr}="">—</button>` : ""}
      </div>`;
  }

  /* =========================================================
     VHC-01 · VEHICLE PHYSICAL FORM (2 Tabs + Register)
     Tab 1: BASIC DETAILS (NO Purchase Order fields!)
     Tab 2: BODY DETAILS (Goods Tier at VERY TOP!)
     ========================================================= */
  window.erpVehiclePhysicalForm = function erpVehiclePhysicalForm(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    if (!host || !api) return;

    const uid = uidGen("vhc01");
    let state = {
      tab: "basic",
      vehicles: [],
      options: {},
      meta: {
        goodsClasses: GOODS_CLASSES_FALLBACK,
        specialHandlingTypes: SPECIAL_HANDLING_FALLBACK,
        hazmatTypes: HAZMAT_FALLBACK
      },
      editingId: null,
      editingCode: "",
      isOwned: true,
      gpsInstalled: null,
      bodyVehicleId: null,
      bodyGoodsTier: "GENERAL",
      bodySpecialTypes: [],
      bodyHazmatTypes: []
    };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code">VHC-01</span>
            <h2>Vehicle Physical Form</h2>
            <span class="vx-id-chip" id="${uid}_idChip">AUTO</span>
          </div>
          <div class="vx-actions">
            <button type="button" class="vx-btn" id="${uid}_newBtn">+ New Vehicle</button>
            <button type="button" class="vx-btn" id="${uid}_refreshBtn">Refresh</button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden>
          <span id="${uid}_bannerText"></span>
          <button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button>
        </div>

        <div class="vx-sheet-tabs" role="tablist">
          <button type="button" class="vx-sheet-tab is-active" data-tab="basic">01 · BASIC DETAILS</button>
          <button type="button" class="vx-sheet-tab" data-tab="body">02 · BODY DETAILS</button>
          <button type="button" class="vx-sheet-tab" data-tab="register">REGISTER (<span id="${uid}_regCount">0</span>)</button>
        </div>

        <!-- TAB 1: BASIC DETAILS -->
        <div id="${uid}_paneBasic">
          <form id="${uid}_basicForm" autocomplete="off" novalidate>
            <div class="vx-sheet-wrap">
              <table class="vx-excel-table">
                <thead>
                  <tr>
                    <th style="width:42px;text-align:center;">#</th>
                    <th style="width:270px;">Field</th>
                    <th>Entry</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="vx-sec-row is-green"><td colspan="3">01 · VEHICLE IDENTITY &amp; OWNERSHIP</td></tr>
                  <tr>
                    <td class="vx-sn">ID</td>
                    <td class="vx-lbl">Vehicle ID (Auto)</td>
                    <td><input type="text" id="${uid}_vehicleCode" name="vehicle_code" class="vx-cell-input" readonly value="AUTO" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">Q</td>
                    <td class="vx-lbl">Kya yeh vehicle humara hai? <span class="vx-req">*</span></td>
                    <td>${ynCell(`${uid}_own`, true, "data-own")}</td>
                  </tr>

                  <tr class="vx-sec-row"><td colspan="3">02 · TECHNICAL &amp; CHASSIS DETAILS</td></tr>
                  <tr>
                    <td class="vx-sn">01</td>
                    <td class="vx-lbl">Engine Number <span class="vx-req">*</span></td>
                    <td><input type="text" id="${uid}_engineNo" name="engine_no" class="vx-cell-input vx-upper" placeholder="Enter engine number" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">02</td>
                    <td class="vx-lbl">Chassis Number <span class="vx-req">*</span></td>
                    <td><input type="text" id="${uid}_chassisNo" name="chassis_no" class="vx-cell-input vx-upper" placeholder="Enter chassis number" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">03</td>
                    <td class="vx-lbl">Manufacturing Year (YYYY)</td>
                    <td><input type="number" id="${uid}_mfgYear" name="manufacturing_year" class="vx-cell-input vx-mono" min="1950" max="2035" placeholder="e.g. 2025" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">04</td>
                    <td class="vx-lbl">Manufacturing Company</td>
                    <td>${comboCell(`${uid}_manufacturer`, "manufacturer", "MANUFACTURER", "", "Select or type to add (e.g. Tata, Ashok Leyland)")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">05</td>
                    <td class="vx-lbl">Variant / Model</td>
                    <td>${comboCell(`${uid}_model`, "variant_model", "MODEL", "", "Select or type to add (e.g. Prima 5530.S)")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">06</td>
                    <td class="vx-lbl">Axle</td>
                    <td><input type="number" id="${uid}_axles" name="axles" class="vx-cell-input vx-mono" min="1" max="20" placeholder="e.g. 3" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">07</td>
                    <td class="vx-lbl">No. of Wheels</td>
                    <td><input type="number" id="${uid}_wheels" name="num_wheels" class="vx-cell-input vx-mono" min="2" max="60" placeholder="e.g. 12" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">08</td>
                    <td class="vx-lbl">No. of Tyres</td>
                    <td><input type="number" id="${uid}_tyres" name="num_tyres" class="vx-cell-input vx-mono" min="2" max="80" placeholder="e.g. 12" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">09</td>
                    <td class="vx-lbl">Vehicle Class / Category</td>
                    <td>${comboCell(`${uid}_vclass`, "vehicle_class", "VEHICLE_CLASS", "", "LMV / MGV / HGV / LGV")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">10</td>
                    <td class="vx-lbl">Fuel Type</td>
                    <td>${comboCell(`${uid}_fuel`, "fuel_type", "FUEL_TYPE", "", "Diesel / Petrol / CNG / LNG / Electric")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">11</td>
                    <td class="vx-lbl">Emission Norm</td>
                    <td>${comboCell(`${uid}_emission`, "emission_norm", "EMISSION_NORM", "", "BS III / BS IV / BS VI")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">12</td>
                    <td class="vx-lbl">GPS Installed?</td>
                    <td>${ynCell(`${uid}_gps`, null, "data-gps", true)}</td>
                  </tr>
                </tbody>

                <tbody id="${uid}_ownNoteBody">
                  <tr>
                    <td colspan="3" class="vx-info-strip">
                      Note: Purchase Quotation, Invoice, Dealer/Supplier, Loan/Hypothecation &amp; Depreciation details are maintained separately in <strong>VHC-04 · Vehicle Accounting Form</strong>.
                    </td>
                  </tr>
                </tbody>

                <tbody id="${uid}_agrBody" hidden>
                  <tr class="vx-sec-row is-amber"><td colspan="3">03 · ATTACHED / HIRED AGREEMENT DETAILS (FOR NON-OWNED VEHICLE)</td></tr>
                  <tr>
                    <td class="vx-sn">13</td>
                    <td class="vx-lbl">Agreement Type</td>
                    <td>${comboCell(`${uid}_agrType`, "agreement_type", "AGREEMENT_TYPE", "", "Vehicle Attachment / Fleet Hire / Trip-Based")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">14</td>
                    <td class="vx-lbl">Agreement No.</td>
                    <td><input type="text" id="${uid}_agrNo" name="agreement_no" class="vx-cell-input vx-mono" placeholder="Enter agreement number" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">15</td>
                    <td class="vx-lbl">Agreement Date</td>
                    <td>
                      <input type="date" id="${uid}_agrDate" name="agreement_date" class="vx-cell-input" autocomplete="off">
                      <span class="vx-date-hint" id="${uid}_agrDateHint"></span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="vx-foot">
              <small>After saving Basic Details, switch to <strong>02 · BODY DETAILS</strong> to set Goods Carrying Classification &amp; Body specs.</small>
              <div class="vx-actions">
                <button type="button" class="vx-btn" id="${uid}_basicResetBtn">Clear</button>
                <button type="submit" class="vx-btn is-primary" id="${uid}_basicSaveBtn">Save Basic Details</button>
              </div>
            </div>
          </form>
        </div>

        <!-- TAB 2: BODY DETAILS -->
        <div id="${uid}_paneBody" hidden>
          <div class="vx-picker">
            <div class="vx-picker-row">
              <label for="${uid}_vsearch">Select Vehicle</label>
              <div class="vx-picker-search-wrap">
                <input type="text" id="${uid}_vsearch" name="body_vehicle_search" class="vx-picker-input" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No, Reg No or Make...">
                <div class="vx-picker-menu" id="${uid}_vmenu" hidden></div>
              </div>
            </div>
            <div class="vx-summary-strip" id="${uid}_vsummary" hidden></div>
          </div>

          <form id="${uid}_bodyForm" autocomplete="off" novalidate style="margin-top:8px;">
            <div class="vx-sheet-wrap">
              <table class="vx-excel-table">
                <thead>
                  <tr>
                    <th style="width:42px;text-align:center;">#</th>
                    <th style="width:270px;">Body Field</th>
                    <th>Entry</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="vx-sec-row is-green"><td colspan="3">01 · GOODS CARRYING CLASSIFICATION (DRIVES BODY &amp; COMPLIANCE RULES)</td></tr>
                  <tr>
                    <td class="vx-sn">01</td>
                    <td class="vx-lbl">Goods Classification <span class="vx-req">*</span></td>
                    <td>
                      <div class="vx-tier-grid" id="${uid}_tierGrid"></div>
                    </td>
                  </tr>
                </tbody>

                <!-- DYNAMIC: SPECIAL HANDLING -->
                <tbody id="${uid}_specialBody" hidden>
                  <tr class="vx-sec-row is-amber"><td colspan="3">SPECIAL HANDLING GOODS — EXTRA BODY MODIFICATION &amp; HYGIENE DETAILS</td></tr>
                  <tr class="vx-row-special">
                    <td class="vx-sn">S1</td>
                    <td class="vx-lbl">Special Handling Sub-Type</td>
                    <td><div class="vx-checks" id="${uid}_specialChecks"></div></td>
                  </tr>
                  <tr class="vx-row-special">
                    <td class="vx-sn">S2</td>
                    <td class="vx-lbl">Special Body Construction / Modification Notes</td>
                    <td><textarea id="${uid}_specialNotes" name="special_body_notes" class="vx-cell-textarea" autocomplete="off" placeholder="e.g. Stainless steel food-grade inner lining, PUF insulation, chiller unit..."></textarea></td>
                  </tr>
                </tbody>

                <!-- DYNAMIC: HAZARDOUS / DANGEROUS GOODS -->
                <tbody id="${uid}_hazmatBody" hidden>
                  <tr class="vx-sec-row is-red"><td colspan="3">HAZARDOUS / DANGEROUS GOODS — SENSITIVE SAFETY BODY DETAILS</td></tr>
                  <tr class="vx-row-hazmat">
                    <td class="vx-sn">H1</td>
                    <td class="vx-lbl">Dangerous Goods Classes</td>
                    <td><div class="vx-checks" id="${uid}_hazmatChecks"></div></td>
                  </tr>
                  <tr class="vx-row-hazmat">
                    <td class="vx-sn">H2</td>
                    <td class="vx-lbl">Hazard / UN Class Reference</td>
                    <td><input type="text" id="${uid}_hazardUnRef" name="hazard_un_ref" class="vx-cell-input vx-mono" autocomplete="off" placeholder="e.g. UN 1203 / Class 3 Flammable Liquid"></td>
                  </tr>
                  <tr class="vx-row-hazmat">
                    <td class="vx-sn">H3</td>
                    <td class="vx-lbl">Special Safety Body Features</td>
                    <td><textarea id="${uid}_safetyFeatures" name="safety_body_features" class="vx-cell-textarea" autocomplete="off" placeholder="e.g. Spark arrestor, earthing reel, emergency shut-off valve, Hazchem placard plates..."></textarea></td>
                  </tr>
                </tbody>

                <tbody>
                  <tr class="vx-sec-row"><td colspan="3">02 · PHYSICAL BODY SPECIFICATIONS</td></tr>
                  <tr>
                    <td class="vx-sn">02</td>
                    <td class="vx-lbl">Body Type</td>
                    <td>${comboCell(`${uid}_bodyType`, "body_type", "BODY_TYPE", "", "Select or type to add (e.g. Open, Closed, Container, Tanker)")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">03</td>
                    <td class="vx-lbl">Body Builder / Fabricator</td>
                    <td>${comboCell(`${uid}_bodyBuilder`, "body_builder", "BODY_BUILDER", "", "Select or type to add fabricator name")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">04</td>
                    <td class="vx-lbl">Body Identification No.</td>
                    <td><input type="text" id="${uid}_bodyIdent" name="body_ident_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Body serial / certificate ID"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">05</td>
                    <td class="vx-lbl">Body Manufacturing Year</td>
                    <td><input type="number" id="${uid}_bodyYear" name="body_mfg_year" class="vx-cell-input vx-mono" min="1950" max="2035" autocomplete="off" placeholder="e.g. 2025"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">06</td>
                    <td class="vx-lbl">Body Material</td>
                    <td>${comboCell(`${uid}_bodyMaterial`, "body_material", "BODY_MATERIAL", "", "Select or type to add (e.g. MS Steel, SS 304, Aluminium)")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">07</td>
                    <td class="vx-lbl">Body Length</td>
                    <td><input type="number" id="${uid}_bodyLen" name="body_length" class="vx-cell-input vx-mono" step="0.001" min="0" autocomplete="off" placeholder="0.00"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">08</td>
                    <td class="vx-lbl">Body Width</td>
                    <td><input type="number" id="${uid}_bodyWid" name="body_width" class="vx-cell-input vx-mono" step="0.001" min="0" autocomplete="off" placeholder="0.00"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">09</td>
                    <td class="vx-lbl">Body Height</td>
                    <td><input type="number" id="${uid}_bodyHei" name="body_height" class="vx-cell-input vx-mono" step="0.001" min="0" autocomplete="off" placeholder="0.00"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">10</td>
                    <td class="vx-lbl">Body Capacity</td>
                    <td><input type="number" id="${uid}_bodyCap" name="body_capacity" class="vx-cell-input vx-mono" step="0.001" min="0" autocomplete="off" placeholder="0.00"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">11</td>
                    <td class="vx-lbl">Capacity Unit</td>
                    <td>${comboCell(`${uid}_capUnit`, "capacity_unit", "CAPACITY_UNIT", "", "CFT / CBM / KL / MT")}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="vx-foot">
              <small>Goods Classification selected here automatically unlocks matching extra compliance rows in <strong>VHC-02</strong>.</small>
              <div class="vx-actions">
                <button type="submit" class="vx-btn is-primary" id="${uid}_bodySaveBtn">Save Body Details</button>
              </div>
            </div>
          </form>
        </div>

        <!-- TAB 3: REGISTER -->
        <div id="${uid}_paneRegister" hidden>
          <div class="vx-reg-bar">
            <input type="text" id="${uid}_regSearch" name="vehicle_register_search" class="vx-picker-input" style="max-width:360px;" autocomplete="off" placeholder="Filter register by ID, Engine, Chassis, Make, Reg No...">
            <small id="${uid}_regInfo" style="color:#475569;font-weight:600;"></small>
          </div>
          <div class="vx-sheet-wrap">
            <table class="vx-excel-table">
              <thead>
                <tr>
                  <th>Vehicle ID</th>
                  <th>Own?</th>
                  <th>Engine No</th>
                  <th>Chassis No</th>
                  <th>Year</th>
                  <th>Make / Model</th>
                  <th>Goods Tier</th>
                  <th>Body Type</th>
                  <th>Reg No</th>
                  <th style="width:165px;">Actions</th>
                </tr>
              </thead>
              <tbody id="${uid}_regBody"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const root = document.getElementById(`${uid}_root`);
    const banner = bindBanner(uid);
    const confirmModal = createConfirmModal(root, uid);
    const combo = makeComboController({
      root, api,
      getOptions: () => state.options,
      setOptions: o => { state.options = o; },
      banner,
      getParentFor: type => type === "MODEL" ? document.getElementById(`${uid}_manufacturer`).value : null
    });

    if (opts.onClose) {
      document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();
    }

    function switchTab(tab) {
      state.tab = tab;
      root.querySelectorAll(".vx-sheet-tab").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
      document.getElementById(`${uid}_paneBasic`).hidden = tab !== "basic";
      document.getElementById(`${uid}_paneBody`).hidden = tab !== "body";
      document.getElementById(`${uid}_paneRegister`).hidden = tab !== "register";
      if (tab === "register") renderRegister();
    }
    root.querySelectorAll(".vx-sheet-tab").forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });

    function updateOwnUI() {
      const grp = document.getElementById(`${uid}_own_grp`);
      grp.querySelectorAll("[data-own]").forEach(btn => {
        btn.classList.toggle("is-on", (btn.dataset.own === "YES") === state.isOwned);
      });
      document.getElementById(`${uid}_ownNoteBody`).hidden = !state.isOwned;
      document.getElementById(`${uid}_agrBody`).hidden = state.isOwned;
    }

    function updateGpsUI() {
      const grp = document.getElementById(`${uid}_gps_grp`);
      grp.querySelectorAll("[data-gps]").forEach(btn => {
        const val = btn.dataset.gps === "YES" ? true : btn.dataset.gps === "NO" ? false : null;
        btn.classList.toggle("is-on", val === state.gpsInstalled);
      });
    }

    root.querySelectorAll("[data-own]").forEach(btn => {
      btn.onclick = () => { state.isOwned = btn.dataset.own === "YES"; updateOwnUI(); };
    });
    root.querySelectorAll("[data-gps]").forEach(btn => {
      btn.onclick = () => {
        state.gpsInstalled = btn.dataset.gps === "YES" ? true : btn.dataset.gps === "NO" ? false : null;
        updateGpsUI();
      };
    });

    const agrDateEl = document.getElementById(`${uid}_agrDate`);
    agrDateEl.addEventListener("change", () => {
      document.getElementById(`${uid}_agrDateHint`).textContent = fmtDate(agrDateEl.value);
    });

    function renderTierGrid() {
      const classes = state.meta.goodsClasses || GOODS_CLASSES_FALLBACK;
      const grid = document.getElementById(`${uid}_tierGrid`);
      grid.innerHTML = classes.map(g => {
        const cls = g.key === "HAZARDOUS" ? "is-hazardous" : g.key === "SPECIAL" ? "is-special" : "is-general";
        const on = state.bodyGoodsTier === g.key;
        return `
          <button type="button" class="vx-tier-opt ${cls} ${on ? "is-on" : ""}" data-tier="${esc(g.key)}">
            <strong>${esc(g.label)}</strong>
            <span>${esc(g.desc || "")}</span>
          </button>`;
      }).join("");
      grid.querySelectorAll("[data-tier]").forEach(btn => {
        btn.onclick = () => {
          state.bodyGoodsTier = btn.dataset.tier;
          renderTierGrid();
          updateTierSections();
        };
      });
    }

    function renderCheckboxes() {
      const sWrap = document.getElementById(`${uid}_specialChecks`);
      const sList = state.meta.specialHandlingTypes || SPECIAL_HANDLING_FALLBACK;
      sWrap.innerHTML = sList.map((lbl, idx) => `
        <label class="vx-check-lbl">
          <input type="checkbox" id="${uid}_sp_${idx}" name="special_handling_${idx}" value="${esc(lbl)}" autocomplete="off" ${state.bodySpecialTypes.includes(lbl) ? "checked" : ""}>
          <span>${esc(lbl)}</span>
        </label>`).join("");
      sWrap.querySelectorAll("input[type='checkbox']").forEach(cb => {
        cb.onchange = () => {
          state.bodySpecialTypes = Array.from(sWrap.querySelectorAll("input:checked")).map(x => x.value);
        };
      });

      const hWrap = document.getElementById(`${uid}_hazmatChecks`);
      const hList = state.meta.hazmatTypes || HAZMAT_FALLBACK;
      hWrap.innerHTML = hList.map((lbl, idx) => `
        <label class="vx-check-lbl">
          <input type="checkbox" id="${uid}_hz_${idx}" name="hazmat_type_${idx}" value="${esc(lbl)}" autocomplete="off" ${state.bodyHazmatTypes.includes(lbl) ? "checked" : ""}>
          <span>${esc(lbl)}</span>
        </label>`).join("");
      hWrap.querySelectorAll("input[type='checkbox']").forEach(cb => {
        cb.onchange = () => {
          state.bodyHazmatTypes = Array.from(hWrap.querySelectorAll("input:checked")).map(x => x.value);
        };
      });
    }

    function updateTierSections() {
      document.getElementById(`${uid}_specialBody`).hidden = state.bodyGoodsTier !== "SPECIAL";
      document.getElementById(`${uid}_hazmatBody`).hidden = state.bodyGoodsTier !== "HAZARDOUS";
    }

    function resetBasicForm() {
      state.editingId = null;
      state.editingCode = "";
      state.isOwned = true;
      state.gpsInstalled = null;
      document.getElementById(`${uid}_basicForm`).reset();
      document.getElementById(`${uid}_vehicleCode`).value = "AUTO";
      document.getElementById(`${uid}_idChip`).textContent = "AUTO";
      document.getElementById(`${uid}_agrDateHint`).textContent = "";
      document.getElementById(`${uid}_basicSaveBtn`).textContent = "Save Basic Details";
      root.querySelectorAll(".vx-cell-err").forEach(el => el.classList.remove("vx-cell-err"));
      updateOwnUI();
      updateGpsUI();
    }

    function fillBasicForm(v) {
      state.editingId = v.vehicle_id;
      state.editingCode = v.vehicle_code;
      state.isOwned = Boolean(v.is_owned);
      state.gpsInstalled = (v.gps_installed === true || v.gps_installed === false) ? v.gps_installed : null;
      document.getElementById(`${uid}_vehicleCode`).value = v.vehicle_code;
      document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
      document.getElementById(`${uid}_engineNo`).value = v.engine_no || "";
      document.getElementById(`${uid}_chassisNo`).value = v.chassis_no || "";
      document.getElementById(`${uid}_mfgYear`).value = v.manufacturing_year ?? "";
      document.getElementById(`${uid}_manufacturer`).value = v.manufacturer || "";
      document.getElementById(`${uid}_model`).value = v.variant_model || "";
      document.getElementById(`${uid}_axles`).value = v.axles ?? "";
      document.getElementById(`${uid}_wheels`).value = v.num_wheels ?? "";
      document.getElementById(`${uid}_tyres`).value = v.num_tyres ?? "";
      document.getElementById(`${uid}_vclass`).value = v.vehicle_class || "";
      document.getElementById(`${uid}_fuel`).value = v.fuel_type || "";
      document.getElementById(`${uid}_emission`).value = v.emission_norm || "";
      document.getElementById(`${uid}_agrType`).value = v.agreement_type || "";
      document.getElementById(`${uid}_agrNo`).value = v.agreement_no || "";
      document.getElementById(`${uid}_agrDate`).value = v.agreement_date || "";
      document.getElementById(`${uid}_agrDateHint`).textContent = fmtDate(v.agreement_date);
      document.getElementById(`${uid}_basicSaveBtn`).textContent = `Update ${v.vehicle_code}`;
      root.querySelectorAll(".vx-cell-err").forEach(el => el.classList.remove("vx-cell-err"));
      updateOwnUI();
      updateGpsUI();
    }

    const picker = makeVehiclePicker({
      uid,
      getVehicles: () => state.vehicles,
      summaryEl: document.getElementById(`${uid}_vsummary`),
      onSelect: v => loadBodyFor(v)
    });

    async function loadBodyFor(v) {
      state.bodyVehicleId = v.vehicle_id;
      picker.setSelected(v, v.goods_tier);
      try {
        const res = await api(`/api/vhc-basic/body/${v.vehicle_id}`);
        const b = res?.body || {};
        state.bodyGoodsTier = normalizeTier(b.goods_classification);
        state.bodySpecialTypes = Array.isArray(b.special_handling_types) ? [...b.special_handling_types] : [];
        state.bodyHazmatTypes = Array.isArray(b.hazmat_types) ? [...b.hazmat_types] : [];
        document.getElementById(`${uid}_specialNotes`).value = b.special_body_notes || "";
        document.getElementById(`${uid}_hazardUnRef`).value = b.hazard_un_ref || "";
        document.getElementById(`${uid}_safetyFeatures`).value = b.safety_body_features || "";
        document.getElementById(`${uid}_bodyType`).value = b.body_type || "";
        document.getElementById(`${uid}_bodyBuilder`).value = b.body_builder || "";
        document.getElementById(`${uid}_bodyIdent`).value = b.body_ident_no || "";
        document.getElementById(`${uid}_bodyYear`).value = b.body_mfg_year ?? "";
        document.getElementById(`${uid}_bodyMaterial`).value = b.body_material || "";
        document.getElementById(`${uid}_bodyLen`).value = b.body_length ?? "";
        document.getElementById(`${uid}_bodyWid`).value = b.body_width ?? "";
        document.getElementById(`${uid}_bodyHei`).value = b.body_height ?? "";
        document.getElementById(`${uid}_bodyCap`).value = b.body_capacity ?? "";
        document.getElementById(`${uid}_capUnit`).value = b.capacity_unit || "";
        renderTierGrid();
        renderCheckboxes();
        updateTierSections();
        picker.setSelected(v, state.bodyGoodsTier);
      } catch (err) {
        banner.show(err.message || "Could not load body details.", "error");
      }
    }

    function renderRegister() {
      const q = document.getElementById(`${uid}_regSearch`).value.trim().toLowerCase();
      const filtered = q
        ? state.vehicles.filter(v => [
            v.vehicle_code, v.engine_no, v.chassis_no, v.manufacturer, v.variant_model, v.body_type, v.reg_no, v.goods_tier
          ].some(x => String(x || "").toLowerCase().includes(q)))
        : state.vehicles;
      document.getElementById(`${uid}_regCount`).textContent = String(state.vehicles.length);
      document.getElementById(`${uid}_regInfo`).textContent = `${filtered.length} of ${state.vehicles.length} vehicle(s)`;
      const tb = document.getElementById(`${uid}_regBody`);
      if (!filtered.length) {
        tb.innerHTML = `<tr><td colspan="10" class="vx-empty">No vehicles saved yet.</td></tr>`;
        return;
      }
      tb.innerHTML = filtered.map(v => `
        <tr>
          <td class="vx-pad vx-mono">${esc(v.vehicle_code)}</td>
          <td class="vx-pad"><span class="vx-badge ${v.is_owned ? "is-yes" : "is-no"}">${v.is_owned ? "YES" : "NO"}</span></td>
          <td class="vx-pad vx-mono">${esc(v.engine_no)}</td>
          <td class="vx-pad vx-mono">${esc(v.chassis_no)}</td>
          <td class="vx-pad vx-mono">${esc(v.manufacturing_year ?? "—")}</td>
          <td class="vx-pad">${esc([v.manufacturer, v.variant_model].filter(Boolean).join(" ") || "—")}</td>
          <td class="vx-pad">${tierBadgeHtml(v.goods_tier)}</td>
          <td class="vx-pad">${esc(v.body_type || "—")}</td>
          <td class="vx-pad vx-mono">${esc(v.reg_no || "—")}</td>
          <td class="vx-pad">
            <button type="button" class="vx-btn is-sm" data-edit="${esc(v.vehicle_id)}">Edit</button>
            <button type="button" class="vx-btn is-sm" data-body="${esc(v.vehicle_id)}">Body</button>
            <button type="button" class="vx-btn is-sm is-danger" data-del="${esc(v.vehicle_id)}">Del</button>
          </td>
        </tr>`).join("");

      tb.querySelectorAll("[data-edit]").forEach(b => {
        b.onclick = () => {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(b.dataset.edit));
          if (v) { fillBasicForm(v); switchTab("basic"); }
        };
      });
      tb.querySelectorAll("[data-body]").forEach(b => {
        b.onclick = () => {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(b.dataset.body));
          if (v) { switchTab("body"); loadBodyFor(v); }
        };
      });
      tb.querySelectorAll("[data-del]").forEach(b => {
        b.onclick = async () => {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(b.dataset.del));
          if (!v) return;
          const ok = await confirmModal("Delete Vehicle", `Soft-delete vehicle ${v.vehicle_code} (${v.engine_no})?`, "Delete");
          if (!ok) return;
          try {
            const res = await api(`/api/vhc-basic/vehicles/${v.vehicle_id}`, undefined, "DELETE");
            banner.show(res?.message || "Vehicle deleted.", "success");
            if (state.editingId === v.vehicle_id) resetBasicForm();
            await refresh();
          } catch (err) {
            banner.show(err.message || "Delete failed.", "error");
          }
        };
      });
    }

    document.getElementById(`${uid}_regSearch`).addEventListener("input", renderRegister);
    document.getElementById(`${uid}_newBtn`).onclick = () => { resetBasicForm(); switchTab("basic"); };
    document.getElementById(`${uid}_basicResetBtn`).onclick = () => { resetBasicForm(); banner.clear(); };
    document.getElementById(`${uid}_refreshBtn`).onclick = () => refresh();

    document.getElementById(`${uid}_basicForm`).addEventListener("submit", async e => {
      e.preventDefault();
      banner.clear();
      const engEl = document.getElementById(`${uid}_engineNo`);
      const chsEl = document.getElementById(`${uid}_chassisNo`);
      engEl.classList.remove("vx-cell-err");
      chsEl.classList.remove("vx-cell-err");

      const engine_no = engEl.value.trim().toUpperCase();
      const chassis_no = chsEl.value.trim().toUpperCase();
      if (!engine_no) { engEl.classList.add("vx-cell-err"); engEl.focus(); return banner.show("Engine Number is required.", "error"); }
      if (!chassis_no) { chsEl.classList.add("vx-cell-err"); chsEl.focus(); return banner.show("Chassis Number is required.", "error"); }

      const payload = {
        is_owned: state.isOwned,
        engine_no,
        chassis_no,
        manufacturing_year: document.getElementById(`${uid}_mfgYear`).value || null,
        manufacturer: document.getElementById(`${uid}_manufacturer`).value || null,
        variant_model: document.getElementById(`${uid}_model`).value || null,
        axles: document.getElementById(`${uid}_axles`).value || null,
        num_wheels: document.getElementById(`${uid}_wheels`).value || null,
        num_tyres: document.getElementById(`${uid}_tyres`).value || null,
        vehicle_class: document.getElementById(`${uid}_vclass`).value || null,
        fuel_type: document.getElementById(`${uid}_fuel`).value || null,
        emission_norm: document.getElementById(`${uid}_emission`).value || null,
        gps_installed: state.gpsInstalled,
        agreement_type: !state.isOwned ? (document.getElementById(`${uid}_agrType`).value || null) : null,
        agreement_no: !state.isOwned ? (document.getElementById(`${uid}_agrNo`).value || null) : null,
        agreement_date: !state.isOwned ? (document.getElementById(`${uid}_agrDate`).value || null) : null
      };

      const btn = document.getElementById(`${uid}_basicSaveBtn`);
      btn.disabled = true;
      try {
        const res = state.editingId
          ? await api(`/api/vhc-basic/vehicles/${state.editingId}`, payload, "PUT")
          : await api("/api/vhc-basic/vehicles", payload, "POST");
        if (res?.options) state.options = res.options;
        banner.show(res?.message || "Vehicle saved.", "success");
        await refresh();
        if (res?.vehicle) {
          fillBasicForm(res.vehicle);
          state.bodyVehicleId = res.vehicle.vehicle_id;
          picker.setSelected(res.vehicle, res.vehicle.goods_tier || "GENERAL");
        }
      } catch (err) {
        banner.show(err.message || "Could not save vehicle.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById(`${uid}_bodyForm`).addEventListener("submit", async e => {
      e.preventDefault();
      banner.clear();
      if (!state.bodyVehicleId) {
        return banner.show("Please search and select a Vehicle first.", "error");
      }
      const payload = {
        goods_classification: state.bodyGoodsTier,
        special_handling_types: state.bodyGoodsTier === "SPECIAL" ? state.bodySpecialTypes : [],
        special_body_notes: state.bodyGoodsTier === "SPECIAL" ? (document.getElementById(`${uid}_specialNotes`).value || null) : null,
        hazmat_types: state.bodyGoodsTier === "HAZARDOUS" ? state.bodyHazmatTypes : [],
        hazard_un_ref: state.bodyGoodsTier === "HAZARDOUS" ? (document.getElementById(`${uid}_hazardUnRef`).value || null) : null,
        safety_body_features: state.bodyGoodsTier === "HAZARDOUS" ? (document.getElementById(`${uid}_safetyFeatures`).value || null) : null,
        body_type: document.getElementById(`${uid}_bodyType`).value || null,
        body_builder: document.getElementById(`${uid}_bodyBuilder`).value || null,
        body_ident_no: document.getElementById(`${uid}_bodyIdent`).value || null,
        body_mfg_year: document.getElementById(`${uid}_bodyYear`).value || null,
        body_material: document.getElementById(`${uid}_bodyMaterial`).value || null,
        body_length: document.getElementById(`${uid}_bodyLen`).value || null,
        body_width: document.getElementById(`${uid}_bodyWid`).value || null,
        body_height: document.getElementById(`${uid}_bodyHei`).value || null,
        body_capacity: document.getElementById(`${uid}_bodyCap`).value || null,
        capacity_unit: document.getElementById(`${uid}_capUnit`).value || null
      };
      const btn = document.getElementById(`${uid}_bodySaveBtn`);
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/body/${state.bodyVehicleId}`, payload, "PUT");
        if (res?.options) state.options = res.options;
        banner.show(res?.message || "Body details saved.", "success");
        await refresh();
        const v = state.vehicles.find(x => String(x.vehicle_id) === String(state.bodyVehicleId));
        if (v) picker.setSelected(v, state.bodyGoodsTier);
      } catch (err) {
        banner.show(err.message || "Could not save body details.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    async function refresh() {
      try {
        const res = await api("/api/vhc-basic/init");
        state.vehicles = res?.vehicles || [];
        state.options = res?.options || {};
        if (res?.meta) state.meta = res.meta;
        document.getElementById(`${uid}_regCount`).textContent = String(state.vehicles.length);
        renderTierGrid();
        renderCheckboxes();
        updateTierSections();
        combo.bindAll();
        if (state.tab === "register") renderRegister();
      } catch (err) {
        banner.show(err.message || "Could not load Vehicle Master.", "error");
      }
    }

    updateOwnUI();
    updateGpsUI();
    renderTierGrid();
    renderCheckboxes();
    updateTierSections();
    combo.bindAll();
    refresh();
  };

  /* =========================================================
     VHC-02 · VEHICLE COMPLIANCE MASTER (PURE MASTER ONLY!)
     NO renewal dates, policy numbers, or remarks!
     Auto-fetches Goods Tier from VHC-01 to reveal extra rows.
     ========================================================= */
  window.erpVehicleComplianceForm = function erpVehicleComplianceForm(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    if (!host || !api) return;

    const uid = uidGen("vhc02");
    let state = {
      tab: "form",
      vehicles: [],
      records: [],
      options: {},
      complianceItems: COMPLIANCE_FALLBACK,
      selectedVehicle: null,
      goodsTier: "GENERAL",
      isRegistered: null,
      hasHypothecation: null,
      items: {}
    };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code is-blue">VHC-02</span>
            <h2>Vehicle Compliance Master</h2>
            <span class="vx-id-chip" id="${uid}_idChip">SELECT VEHICLE</span>
            <span id="${uid}_tierBadge"></span>
          </div>
          <div class="vx-actions">
            <button type="button" class="vx-btn" id="${uid}_refreshBtn">Refresh</button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden>
          <span id="${uid}_bannerText"></span>
          <button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button>
        </div>

        <div class="vx-sheet-tabs" role="tablist">
          <button type="button" class="vx-sheet-tab is-active" data-tab="form">01 · COMPLIANCE MASTER</button>
          <button type="button" class="vx-sheet-tab" data-tab="register">REGISTER (<span id="${uid}_regCount">0</span>)</button>
        </div>

        <div id="${uid}_paneForm">
          <div class="vx-picker">
            <div class="vx-picker-row">
              <label for="${uid}_vsearch">Select Vehicle</label>
              <div class="vx-picker-search-wrap">
                <input type="text" id="${uid}_vsearch" name="comp_vehicle_search" class="vx-picker-input" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No or Reg No...">
                <div class="vx-picker-menu" id="${uid}_vmenu" hidden></div>
              </div>
            </div>
            <div class="vx-summary-strip" id="${uid}_vsummary" hidden></div>
          </div>

          <form id="${uid}_compForm" autocomplete="off" novalidate style="margin-top:8px;">
            <div class="vx-sheet-wrap">
              <table class="vx-excel-table">
                <thead>
                  <tr>
                    <th style="width:42px;text-align:center;">#</th>
                    <th style="width:280px;">Registration Field</th>
                    <th>Entry</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="vx-sec-row"><td colspan="3">01 · ONE-TIME VEHICLE REGISTRATION MASTER</td></tr>
                  <tr>
                    <td class="vx-sn">Q1</td>
                    <td class="vx-lbl">Kya gadi ka Registration hua hai?</td>
                    <td>${ynCell(`${uid}_reg`, null, "data-reg", true)}</td>
                  </tr>
                </tbody>
                <tbody id="${uid}_regDetailsBody" hidden>
                  <tr>
                    <td class="vx-sn">01</td>
                    <td class="vx-lbl">Vehicle Registration No.</td>
                    <td><input type="text" id="${uid}_regNo" name="reg_no" class="vx-cell-input vx-upper" autocomplete="off" placeholder="e.g. MH12AB1234"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">02</td>
                    <td class="vx-lbl">Original Registration Date</td>
                    <td>
                      <input type="date" id="${uid}_regDate" name="reg_date" class="vx-cell-input" autocomplete="off">
                      <span class="vx-date-hint" id="${uid}_regDateHint"></span>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">03</td>
                    <td class="vx-lbl">Registered Owner Name</td>
                    <td><input type="text" id="${uid}_ownerName" name="owner_name" class="vx-cell-input" autocomplete="off" placeholder="As printed on RC"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">04</td>
                    <td class="vx-lbl">Registering Authority (RTO)</td>
                    <td><input type="text" id="${uid}_rto" name="rto_authority" class="vx-cell-input" autocomplete="off" placeholder="e.g. RTO Pune"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">05</td>
                    <td class="vx-lbl">Hypothecation? (Syncs to VHC-04)</td>
                    <td>${ynCell(`${uid}_hyp`, null, "data-hyp", true)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="vx-sheet-wrap" style="margin-top:8px;">
              <table class="vx-excel-table">
                <thead>
                  <tr>
                    <th style="width:42px;text-align:center;">#</th>
                    <th style="width:36%;">Compliance Document / Requirement</th>
                    <th style="width:170px;">Applicable? (YES / NO)</th>
                    <th>Master Category / Type / Basis</th>
                  </tr>
                </thead>
                <tbody id="${uid}_checkBody"></tbody>
              </table>
              <div class="vx-info-strip" id="${uid}_tierHint">
                Master setup only — policy numbers, certificate numbers, validity &amp; renewal dates are entered later in Compliance Entry / Transaction forms.
              </div>
            </div>

            <div class="vx-foot">
              <small>Extra rows for <strong>Special Handling</strong> &amp; <strong>Hazardous / Dangerous Goods</strong> auto-appear from <strong>VHC-01 Body Details</strong>.</small>
              <div class="vx-actions">
                <button type="submit" class="vx-btn is-primary" id="${uid}_saveBtn">Save Compliance Master</button>
              </div>
            </div>
          </form>
        </div>

        <div id="${uid}_paneRegister" hidden>
          <div class="vx-sheet-wrap">
            <table class="vx-excel-table">
              <thead>
                <tr>
                  <th>Vehicle ID</th>
                  <th>Goods Tier</th>
                  <th>Reg?</th>
                  <th>Reg No</th>
                  <th>Owner</th>
                  <th>RTO</th>
                  <th>Hyp.</th>
                  <th>Insurance</th>
                  <th style="width:80px;">Open</th>
                </tr>
              </thead>
              <tbody id="${uid}_regBody"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const root = document.getElementById(`${uid}_root`);
    const banner = bindBanner(uid);
    const combo = makeComboController({
      root, api,
      getOptions: () => state.options,
      setOptions: o => { state.options = o; },
      banner
    });

    if (opts.onClose) {
      document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();
    }

    function switchTab(tab) {
      state.tab = tab;
      root.querySelectorAll(".vx-sheet-tab").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
      document.getElementById(`${uid}_paneForm`).hidden = tab !== "form";
      document.getElementById(`${uid}_paneRegister`).hidden = tab !== "register";
      if (tab === "register") renderRegister();
    }
    root.querySelectorAll(".vx-sheet-tab").forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });

    function updateRegUI() {
      document.getElementById(`${uid}_reg_grp`).querySelectorAll("[data-reg]").forEach(btn => {
        const val = btn.dataset.reg === "YES" ? true : btn.dataset.reg === "NO" ? false : null;
        btn.classList.toggle("is-on", val === state.isRegistered);
      });
      document.getElementById(`${uid}_regDetailsBody`).hidden = state.isRegistered !== true;
      document.getElementById(`${uid}_hyp_grp`).querySelectorAll("[data-hyp]").forEach(btn => {
        const val = btn.dataset.hyp === "YES" ? true : btn.dataset.hyp === "NO" ? false : null;
        btn.classList.toggle("is-on", val === state.hasHypothecation);
      });
    }

    root.querySelectorAll("[data-reg]").forEach(btn => {
      btn.onclick = () => {
        state.isRegistered = btn.dataset.reg === "YES" ? true : btn.dataset.reg === "NO" ? false : null;
        updateRegUI();
      };
    });
    root.querySelectorAll("[data-hyp]").forEach(btn => {
      btn.onclick = () => {
        state.hasHypothecation = btn.dataset.hyp === "YES" ? true : btn.dataset.hyp === "NO" ? false : null;
        updateRegUI();
      };
    });

    const regDateEl = document.getElementById(`${uid}_regDate`);
    regDateEl.addEventListener("change", () => {
      document.getElementById(`${uid}_regDateHint`).textContent = fmtDate(regDateEl.value);
    });

    function getVisibleItems() {
      const t = normalizeTier(state.goodsTier);
      return state.complianceItems.filter(it => {
        if (it.tier === "GENERAL") return true;
        if (it.tier === "SPECIAL" && t === "SPECIAL") return true;
        if (it.tier === "HAZARDOUS" && t === "HAZARDOUS") return true;
        return false;
      });
    }

    function renderChecklist() {
      const tier = normalizeTier(state.goodsTier);
      document.getElementById(`${uid}_tierBadge`).innerHTML = state.selectedVehicle ? tierBadgeHtml(tier) : "";
      const visible = getVisibleItems();
      const general = visible.filter(x => x.tier === "GENERAL");
      const extra = visible.filter(x => x.tier !== "GENERAL");

      const buildRow = (it, sn, extraCls = "") => {
        const cur = state.items[it.key] || {};
        const ap = cur.applicable || "";
        return `
          <tr class="${extraCls}">
            <td class="vx-sn">${esc(sn)}</td>
            <td class="vx-lbl" style="white-space:normal;">${esc(it.label)}</td>
            <td>
              <div class="vx-yn" role="group">
                <button type="button" class="vx-yn-btn is-yes ${ap === "YES" ? "is-on" : ""}" data-ap-key="${esc(it.key)}" data-ap-val="YES">YES</button>
                <button type="button" class="vx-yn-btn is-no ${ap === "NO" ? "is-on" : ""}" data-ap-key="${esc(it.key)}" data-ap-val="NO">NO</button>
                <button type="button" class="vx-yn-btn is-na ${ap === "" ? "is-on" : ""}" data-ap-key="${esc(it.key)}" data-ap-val="">—</button>
              </div>
            </td>
            <td>
              ${it.hasType
                ? comboCell(`${uid}_it_type_${it.key}`, `comp_type_${it.key}`, "INSURANCE_TYPE", cur.option_type || "", "3rd Party / Comprehensive")
                : `<input type="text" id="${uid}_it_basis_${it.key}" name="comp_basis_${it.key}" class="vx-cell-input" autocomplete="off" data-basis-key="${esc(it.key)}" value="${esc(cur.basis || "")}" placeholder="e.g. Annual / State-wise / Mandatory">`
              }
            </td>
          </tr>`;
      };

      let html = `<tr class="vx-sec-row is-green"><td colspan="4">02 · STANDARD STATUTORY COMPLIANCE MASTER (${general.length} ITEMS)</td></tr>`;
      html += general.map((it, i) => buildRow(it, String(i + 1).padStart(2, "0"))).join("");

      if (extra.length) {
        const isHaz = tier === "HAZARDOUS";
        html += `<tr class="vx-sec-row ${isHaz ? "is-red" : "is-amber"}"><td colspan="4">03 · EXTRA ${isHaz ? "HAZARDOUS / DANGEROUS GOODS" : "SPECIAL HANDLING GOODS"} COMPLIANCE (${extra.length} ITEMS AUTO-ADDED)</td></tr>`;
        html += extra.map((it, i) => buildRow(it, (isHaz ? "H" : "S") + (i + 1), isHaz ? "vx-row-hazmat" : "vx-row-special")).join("");
      }

      const tb = document.getElementById(`${uid}_checkBody`);
      tb.innerHTML = html;

      tb.querySelectorAll("[data-ap-key]").forEach(btn => {
        btn.onclick = () => {
          const k = btn.dataset.apKey;
          state.items[k] = { ...(state.items[k] || {}), applicable: btn.dataset.apVal };
          renderChecklist();
        };
      });
      tb.querySelectorAll("[data-basis-key]").forEach(inp => {
        inp.addEventListener("input", () => {
          const k = inp.dataset.basisKey;
          state.items[k] = { ...(state.items[k] || {}), basis: inp.value };
        });
      });

      const hint = document.getElementById(`${uid}_tierHint`);
      if (tier === "HAZARDOUS") {
        hint.className = "vx-info-strip is-danger";
        hint.textContent = "Hazardous / Dangerous Goods detected from VHC-01 Body Details — 5 extra safety/PESO/TREM Card compliance rows unlocked.";
      } else if (tier === "SPECIAL") {
        hint.className = "vx-info-strip is-warn";
        hint.textContent = "Special Handling Goods detected from VHC-01 Body Details — 3 extra hygiene/FSSAI/cold-chain compliance rows unlocked.";
      } else {
        hint.className = "vx-info-strip";
        hint.textContent = "Master setup only — policy numbers, certificate numbers, validity & renewal dates are entered later in Compliance Entry / Transaction forms.";
      }

      combo.bindAll();
    }

    const picker = makeVehiclePicker({
      uid,
      getVehicles: () => state.vehicles,
      summaryEl: document.getElementById(`${uid}_vsummary`),
      onSelect: v => loadFor(v)
    });

    async function loadFor(v) {
      state.selectedVehicle = v;
      document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
      try {
        const res = await api(`/api/vhc-basic/compliance/${v.vehicle_id}`);
        const c = res?.compliance || {};
        state.goodsTier = normalizeTier(res?.goods_tier || v.goods_tier || "GENERAL");
        state.isRegistered = (c.is_registered === true || c.is_registered === false) ? c.is_registered : null;
        state.hasHypothecation = (c.has_hypothecation === true || c.has_hypothecation === false) ? c.has_hypothecation : null;
        document.getElementById(`${uid}_regNo`).value = c.reg_no || "";
        document.getElementById(`${uid}_regDate`).value = c.reg_date || "";
        document.getElementById(`${uid}_regDateHint`).textContent = fmtDate(c.reg_date);
        document.getElementById(`${uid}_ownerName`).value = c.owner_name || "";
        document.getElementById(`${uid}_rto`).value = c.rto_authority || "";
        state.items = (c.items && typeof c.items === "object") ? JSON.parse(JSON.stringify(c.items)) : {};
        if (c.insurance_type && state.items.insurance) {
          state.items.insurance.option_type = state.items.insurance.option_type || c.insurance_type;
        }
        picker.setSelected(v, state.goodsTier);
        updateRegUI();
        renderChecklist();
      } catch (err) {
        banner.show(err.message || "Could not load compliance master.", "error");
      }
    }

    function renderRegister() {
      const tb = document.getElementById(`${uid}_regBody`);
      document.getElementById(`${uid}_regCount`).textContent = String(state.records.length);
      if (!state.records.length) {
        tb.innerHTML = `<tr><td colspan="9" class="vx-empty">No compliance masters saved yet.</td></tr>`;
        return;
      }
      tb.innerHTML = state.records.map(r => `
        <tr>
          <td class="vx-pad vx-mono">${esc(r.vehicle_code)}</td>
          <td class="vx-pad">${tierBadgeHtml(r.goods_tier)}</td>
          <td class="vx-pad">${r.is_registered === true ? `<span class="vx-badge is-yes">YES</span>` : r.is_registered === false ? `<span class="vx-badge is-no">NO</span>` : "—"}</td>
          <td class="vx-pad vx-mono">${esc(r.reg_no || "—")}</td>
          <td class="vx-pad">${esc(r.owner_name || "—")}</td>
          <td class="vx-pad">${esc(r.rto_authority || "—")}</td>
          <td class="vx-pad">${r.has_hypothecation === true ? "YES" : r.has_hypothecation === false ? "NO" : "—"}</td>
          <td class="vx-pad">${r.has_insurance === true ? esc(r.insurance_type || "YES") : r.has_insurance === false ? "NO" : "—"}</td>
          <td class="vx-pad"><button type="button" class="vx-btn is-sm" data-open="${esc(r.vehicle_id)}">Open</button></td>
        </tr>`).join("");
      tb.querySelectorAll("[data-open]").forEach(btn => {
        btn.onclick = () => {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(btn.dataset.open));
          if (v) { switchTab("form"); loadFor(v); }
        };
      });
    }

    document.getElementById(`${uid}_compForm`).addEventListener("submit", async e => {
      e.preventDefault();
      banner.clear();
      if (!state.selectedVehicle) return banner.show("Please search and select a Vehicle first.", "error");

      const insTypeEl = document.getElementById(`${uid}_it_type_insurance`);
      const insTypeVal = insTypeEl ? insTypeEl.value.trim() : "";
      if (state.items.insurance) state.items.insurance.option_type = insTypeVal;

      const payload = {
        is_registered: state.isRegistered,
        reg_no: state.isRegistered ? (document.getElementById(`${uid}_regNo`).value.trim().toUpperCase() || null) : null,
        reg_date: state.isRegistered ? (document.getElementById(`${uid}_regDate`).value || null) : null,
        owner_name: state.isRegistered ? (document.getElementById(`${uid}_ownerName`).value.trim() || null) : null,
        rto_authority: state.isRegistered ? (document.getElementById(`${uid}_rto`).value.trim() || null) : null,
        has_hypothecation: state.isRegistered ? state.hasHypothecation : null,
        insurance_type: insTypeVal || null,
        items: state.items
      };
      const btn = document.getElementById(`${uid}_saveBtn`);
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/compliance/${state.selectedVehicle.vehicle_id}`, payload, "PUT");
        if (res?.options) state.options = res.options;
        banner.show(res?.message || "Compliance master saved.", "success");
        await refresh();
      } catch (err) {
        banner.show(err.message || "Could not save compliance master.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById(`${uid}_refreshBtn`).onclick = () => refresh();

    async function refresh() {
      try {
        const [initRes, regRes] = await Promise.all([
          api("/api/vhc-basic/init"),
          api("/api/vhc-basic/compliance-register")
        ]);
        state.vehicles = initRes?.vehicles || [];
        state.options = initRes?.options || {};
        if (Array.isArray(initRes?.meta?.complianceItems)) state.complianceItems = initRes.meta.complianceItems;
        state.records = regRes?.records || [];
        document.getElementById(`${uid}_regCount`).textContent = String(state.records.length);
        if (state.tab === "register") renderRegister();
        renderChecklist();
      } catch (err) {
        banner.show(err.message || "Could not load Compliance Master.", "error");
      }
    }

    updateRegUI();
    renderChecklist();
    refresh();
  };

  /* =========================================================
     VHC-03 · VEHICLE MAINTENANCE FORM (Starter Linked Sheet)
     ========================================================= */
  window.erpVehicleMaintenanceForm = function erpVehicleMaintenanceForm(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    if (!host || !api) return;

    const uid = uidGen("vhc03");
    let vehicles = [];
    let selectedVehicle = null;

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code is-amber">VHC-03</span>
            <h2>Vehicle Maintenance Form</h2>
            <span class="vx-id-chip" id="${uid}_idChip">SELECT VEHICLE</span>
            <span id="${uid}_tierBadge"></span>
          </div>
          <div class="vx-actions">
            <button type="button" class="vx-btn" id="${uid}_refreshBtn">Refresh</button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>
        <div class="vx-banner" id="${uid}_banner" hidden>
          <span id="${uid}_bannerText"></span>
          <button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button>
        </div>
        <div class="vx-picker">
          <div class="vx-picker-row">
            <label for="${uid}_vsearch">Select Vehicle</label>
            <div class="vx-picker-search-wrap">
              <input type="text" id="${uid}_vsearch" name="mnt_vehicle_search" class="vx-picker-input" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No or Reg No...">
              <div class="vx-picker-menu" id="${uid}_vmenu" hidden></div>
            </div>
          </div>
          <div class="vx-summary-strip" id="${uid}_vsummary" hidden></div>
        </div>
        <form id="${uid}_form" autocomplete="off" novalidate>
          <div class="vx-sheet-wrap">
            <table class="vx-excel-table">
              <thead><tr><th style="width:42px;text-align:center;">#</th><th style="width:260px;">Field</th><th>Entry</th></tr></thead>
              <tbody>
                <tr class="vx-sec-row is-amber"><td colspan="3">VEHICLE MAINTENANCE LINKED SHEET (DETAILED SCHEDULE FIELDS TO BE ADDED)</td></tr>
                <tr>
                  <td class="vx-sn">01</td>
                  <td class="vx-lbl">Vehicle ID (Linked)</td>
                  <td><input type="text" id="${uid}_vcode" name="mnt_vehicle_code" class="vx-cell-input" readonly value="—" autocomplete="off"></td>
                </tr>
                <tr>
                  <td class="vx-sn">02</td>
                  <td class="vx-lbl">Goods Classification</td>
                  <td class="vx-pad" id="${uid}_tierCell">—</td>
                </tr>
                <tr>
                  <td class="vx-sn">03</td>
                  <td class="vx-lbl">Maintenance Notes</td>
                  <td><textarea id="${uid}_notes" name="mnt_notes" class="vx-cell-textarea" autocomplete="off" placeholder="Enter maintenance notes for this vehicle..."></textarea></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="vx-foot">
            <small>Goods Tier is auto-fetched from <strong>VHC-01 Body Details</strong> so maintenance teams know Normal / Special / Hazardous safety requirements.</small>
            <button type="submit" class="vx-btn is-primary" id="${uid}_saveBtn">Save Maintenance Note</button>
          </div>
        </form>
      </div>`;

    const banner = bindBanner(uid);
    if (opts.onClose) document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();

    const picker = makeVehiclePicker({
      uid,
      getVehicles: () => vehicles,
      summaryEl: document.getElementById(`${uid}_vsummary`),
      onSelect: async v => {
        selectedVehicle = v;
        document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
        document.getElementById(`${uid}_vcode`).value = v.vehicle_code;
        document.getElementById(`${uid}_tierBadge`).innerHTML = tierBadgeHtml(v.goods_tier);
        document.getElementById(`${uid}_tierCell`).innerHTML = tierBadgeHtml(v.goods_tier);
        try {
          const res = await api(`/api/vhc-basic/maintenance/${v.vehicle_id}`);
          document.getElementById(`${uid}_notes`).value = res?.record?.notes || "";
        } catch (err) {
          banner.show(err.message || "Could not load maintenance note.", "error");
        }
      }
    });

    document.getElementById(`${uid}_form`).addEventListener("submit", async e => {
      e.preventDefault();
      if (!selectedVehicle) return banner.show("Please search and select a Vehicle first.", "error");
      const btn = document.getElementById(`${uid}_saveBtn`);
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/maintenance/${selectedVehicle.vehicle_id}`, {
          notes: document.getElementById(`${uid}_notes`).value || null
        }, "PUT");
        banner.show(res?.message || "Maintenance note saved.", "success");
      } catch (err) {
        banner.show(err.message || "Could not save maintenance note.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    async function loadList() {
      try {
        const res = await api("/api/vhc-basic/init");
        vehicles = res?.vehicles || [];
      } catch (err) {
        banner.show(err.message || "Could not load vehicles.", "error");
      }
    }
    document.getElementById(`${uid}_refreshBtn`).onclick = loadList;
    loadList();
  };

  /* =========================================================
     VHC-04 · VEHICLE ACCOUNTING MASTER
     Acquisition, Party Master Supplier Link, Asset Class,
     Hypothecation/Loan (synced from VHC-02), & Live Depreciation
     (Companies Act 2013 Schedule II + Income Tax Act)
     ========================================================= */
  window.erpVehicleAccountingForm = function erpVehicleAccountingForm(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    if (!host || !api) return;

    const uid = uidGen("vhc04");
    let state = {
      tab: "form",
      vehicles: [],
      options: {},
      suppliers: [],
      records: [],
      selectedVehicle: null,
      dealerPartyId: null,
      dealerPartyCode: "",
      hasHypothecation: null,
      hypSyncedFromComp: false,
      salvageManual: false,
      rateManual: false
    };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code is-purple">VHC-04</span>
            <h2>Vehicle Accounting Form</h2>
            <span class="vx-id-chip" id="${uid}_idChip">SELECT VEHICLE</span>
            <span id="${uid}_tierBadge"></span>
          </div>
          <div class="vx-actions">
            <button type="button" class="vx-btn" id="${uid}_refreshBtn">Refresh</button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden>
          <span id="${uid}_bannerText"></span>
          <button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button>
        </div>

        <div class="vx-sheet-tabs" role="tablist">
          <button type="button" class="vx-sheet-tab is-active" data-tab="form">01 · ACCOUNTING MASTER</button>
          <button type="button" class="vx-sheet-tab" data-tab="register">REGISTER (<span id="${uid}_regCount">0</span>)</button>
        </div>

        <div id="${uid}_paneForm">
          <div class="vx-picker">
            <div class="vx-picker-row">
              <label for="${uid}_vsearch">Select Vehicle</label>
              <div class="vx-picker-search-wrap">
                <input type="text" id="${uid}_vsearch" name="acct_vehicle_search" class="vx-picker-input" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No or Reg No...">
                <div class="vx-picker-menu" id="${uid}_vmenu" hidden></div>
              </div>
            </div>
            <div class="vx-summary-strip" id="${uid}_vsummary" hidden></div>
          </div>

          <form id="${uid}_acctForm" autocomplete="off" novalidate style="margin-top:8px;">
            <div class="vx-sheet-wrap">
              <table class="vx-excel-table">
                <thead>
                  <tr>
                    <th style="width:42px;text-align:center;">#</th>
                    <th style="width:270px;">Accounting Field</th>
                    <th>Entry</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="vx-sec-row is-purple"><td colspan="3">01 · ACQUISITION &amp; SUPPLIER / DEALER LINK</td></tr>
                  <tr>
                    <td class="vx-sn">01</td>
                    <td class="vx-lbl">Quotation Number</td>
                    <td><input type="text" id="${uid}_quotNo" name="quotation_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Enter quotation reference"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">02</td>
                    <td class="vx-lbl">Quotation Date</td>
                    <td>
                      <input type="date" id="${uid}_quotDate" name="quotation_date" class="vx-cell-input" autocomplete="off">
                      <span class="vx-date-hint" id="${uid}_quotDateHint"></span>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">03</td>
                    <td class="vx-lbl">Purchase Invoice Number</td>
                    <td><input type="text" id="${uid}_invNo" name="invoice_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Enter tax invoice number"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">04</td>
                    <td class="vx-lbl">Purchase Invoice Date</td>
                    <td>
                      <input type="date" id="${uid}_invDate" name="invoice_date" class="vx-cell-input" autocomplete="off">
                      <span class="vx-date-hint" id="${uid}_invDateHint"></span>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">05</td>
                    <td class="vx-lbl">Dealer / Supplier ID (Party Master)</td>
                    <td>
                      <div class="vx-combo">
                        <input type="text" id="${uid}_dealerSearch" name="dealer_supplier_search" class="vx-cell-input" autocomplete="off" placeholder="Search Supplier / Party Master by Code or Name...">
                        <div class="vx-combo-menu" id="${uid}_dealerMenu" hidden></div>
                      </div>
                      <span class="vx-subnote" id="${uid}_dealerMeta"></span>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">06</td>
                    <td class="vx-lbl">Dealer / Supplier Name</td>
                    <td><input type="text" id="${uid}_dealerName" name="dealer_name" class="vx-cell-input" autocomplete="off" placeholder="Auto-filled from Party Master or enter manually"></td>
                  </tr>

                  <tr class="vx-sec-row"><td colspan="3">02 · ASSET CLASSIFICATION &amp; VALUE</td></tr>
                  <tr>
                    <td class="vx-sn">07</td>
                    <td class="vx-lbl">Asset Classification (Accounting)</td>
                    <td>${comboCell(`${uid}_acctClass`, "acct_classification", "ACCT_CLASSIFICATION", "", "Select or type to add")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">08</td>
                    <td class="vx-lbl">Asset Classification (Income Tax Act)</td>
                    <td>${comboCell(`${uid}_itClass`, "it_classification", "IT_CLASSIFICATION", "", "Select or type to add")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">09</td>
                    <td class="vx-lbl">Asset Nature</td>
                    <td>${comboCell(`${uid}_assetNature`, "asset_nature", "ASSET_NATURE", "", "Owned / Leased / Attached")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">10</td>
                    <td class="vx-lbl">Put-to-Use / Capitalisation Date</td>
                    <td>
                      <input type="date" id="${uid}_ptuDate" name="put_to_use_date" class="vx-cell-input" autocomplete="off">
                      <span class="vx-date-hint" id="${uid}_ptuDateHint"></span>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">11</td>
                    <td class="vx-lbl">Asset Cost / Capitalised Value (₹)</td>
                    <td><input type="number" id="${uid}_cost" name="asset_cost" class="vx-cell-input vx-mono" step="0.01" min="0" autocomplete="off" placeholder="0.00"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">12</td>
                    <td class="vx-lbl">Salvage / Residual Value (₹)</td>
                    <td>
                      <div class="vx-inline-flex" style="padding:0;">
                        <input type="number" id="${uid}_salvage" name="salvage_value" class="vx-cell-input vx-mono" style="flex:1;" step="0.01" min="0" autocomplete="off" placeholder="Auto 5% of cost">
                        <button type="button" class="vx-chip-btn" id="${uid}_salvage5Btn" style="margin-right:6px;">Auto 5%</button>
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">13</td>
                    <td class="vx-lbl">Asset GL / Ledger Code</td>
                    <td><input type="text" id="${uid}_glCode" name="asset_gl_code" class="vx-cell-input vx-mono" autocomplete="off" placeholder="e.g. FA-VEH-1001"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">14</td>
                    <td class="vx-lbl">Cost Center / Department</td>
                    <td><input type="text" id="${uid}_costCenter" name="cost_center" class="vx-cell-input" autocomplete="off" placeholder="e.g. Fleet Operations — West"></td>
                  </tr>

                  <tr class="vx-sec-row is-amber"><td colspan="3">03 · HYPOTHECATION &amp; LOAN MASTER</td></tr>
                  <tr>
                    <td class="vx-sn">15</td>
                    <td class="vx-lbl">Hypothecation / On Loan? <span class="vx-sync-tag" id="${uid}_hypSyncTag" hidden>Synced from VHC-02</span></td>
                    <td>${ynCell(`${uid}_hyp`, null, "data-hyp", true)}</td>
                  </tr>
                </tbody>

                <tbody id="${uid}_loanBody" hidden>
                  <tr>
                    <td class="vx-sn">16</td>
                    <td class="vx-lbl">Loan Giver / Financier Name</td>
                    <td><input type="text" id="${uid}_lender" name="lender_name" class="vx-cell-input" autocomplete="off" placeholder="Bank / NBFC name"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">17</td>
                    <td class="vx-lbl">Loan Agreement Number</td>
                    <td><input type="text" id="${uid}_loanAgrNo" name="loan_agreement_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Enter loan agreement number"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">18</td>
                    <td class="vx-lbl">Loan Agreement Date</td>
                    <td>
                      <input type="date" id="${uid}_loanAgrDate" name="loan_agreement_date" class="vx-cell-input" autocomplete="off">
                      <span class="vx-date-hint" id="${uid}_loanAgrDateHint"></span>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">19</td>
                    <td class="vx-lbl">Loan Account Link / Ref</td>
                    <td><input type="text" id="${uid}_loanRef" name="loan_account_ref" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Future Loan Account dropdown reference"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">20</td>
                    <td class="vx-lbl">Sanctioned / Principal Loan Amount (₹)</td>
                    <td><input type="number" id="${uid}_loanAmt" name="loan_amount" class="vx-cell-input vx-mono" step="0.01" min="0" autocomplete="off" placeholder="0.00"></td>
                  </tr>
                </tbody>

                <tbody>
                  <tr class="vx-sec-row is-green"><td colspan="3">04 · DEPRECIATION SETUP (COMPANIES ACT 2013 SCH. II &amp; INCOME TAX ACT)</td></tr>
                  <tr>
                    <td class="vx-sn">21</td>
                    <td class="vx-lbl">Depreciation Method</td>
                    <td>
                      <div class="vx-inline-flex">
                        <button type="button" class="vx-chip-btn is-on" data-method="SLM">SLM (Straight Line)</button>
                        <button type="button" class="vx-chip-btn" data-method="WDV">WDV (Written Down Value)</button>
                      </div>
                      <input type="hidden" id="${uid}_depMethod" name="dep_method" value="SLM" autocomplete="off">
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">22</td>
                    <td class="vx-lbl">Useful Life (Years)</td>
                    <td><input type="number" id="${uid}_life" name="useful_life_years" class="vx-cell-input vx-mono" step="0.5" min="0.5" max="100" value="8" autocomplete="off" placeholder="8 (Commercial Goods Vehicle)"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">23</td>
                    <td class="vx-lbl">Companies Act Dep. Rate (% p.a.)</td>
                    <td>
                      <div class="vx-inline-flex" style="padding:0;">
                        <input type="number" id="${uid}_caRate" name="companies_act_dep_rate" class="vx-cell-input vx-mono" style="flex:1;" step="0.01" min="0" max="100" autocomplete="off" placeholder="Auto-calculated">
                        <button type="button" class="vx-chip-btn" id="${uid}_caAutoBtn" style="margin-right:6px;">Auto Calc</button>
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">24</td>
                    <td class="vx-lbl">Income Tax Dep. Rate (% p.a.)</td>
                    <td>
                      <div class="vx-inline-flex" style="padding:0;">
                        <input type="number" id="${uid}_itRate" name="it_dep_rate" class="vx-cell-input vx-mono" style="width:120px;" step="0.01" min="0" max="100" value="30" autocomplete="off">
                        <button type="button" class="vx-chip-btn" data-it-rate="30">30% Hiring</button>
                        <button type="button" class="vx-chip-btn" data-it-rate="15">15% General</button>
                        <button type="button" class="vx-chip-btn" data-it-rate="40">40% EV</button>
                      </div>
                      <span class="vx-subnote">Note: Under Income Tax Act, if Put-to-Use &lt; 180 days in FY, only 50% of rate applies in Year 1.</span>
                    </td>
                  </tr>
                </tbody>
              </table>

              <div class="vx-kpi-strip" id="${uid}_kpiStrip">
                <div class="vx-kpi-box"><small>Depreciable Base</small><strong id="${uid}_kpiBase">—</strong><span>Cost − Salvage</span></div>
                <div class="vx-kpi-box"><small>Year 1 Dep. (Co. Act)</small><strong id="${uid}_kpiYr1">—</strong><span id="${uid}_kpiMethodLbl">SLM · 8 yrs</span></div>
                <div class="vx-kpi-box"><small>Monthly Dep. (Co. Act)</small><strong id="${uid}_kpiMon">—</strong><span>Year 1 ÷ 12</span></div>
                <div class="vx-kpi-box"><small>Year 1 IT Dep.</small><strong id="${uid}_kpiIt">—</strong><span id="${uid}_kpiItLbl">Half-Yr: —</span></div>
              </div>

              <div class="vx-dep-wrap">
                <table class="vx-dep-table">
                  <thead>
                    <tr>
                      <th>Year</th>
                      <th>Opening WDV (₹)</th>
                      <th>Annual Dep. (₹)</th>
                      <th>Monthly Dep. (₹)</th>
                      <th>Closing WDV (₹)</th>
                    </tr>
                  </thead>
                  <tbody id="${uid}_depBody">
                    <tr class="vx-dep-empty"><td colspan="5">Enter Asset Cost &amp; Useful Life to preview live year-by-year depreciation schedule.</td></tr>
                  </tbody>
                </table>
              </div>

              <table class="vx-excel-table" style="border-top:0;">
                <tbody>
                  <tr>
                    <td class="vx-sn">25</td>
                    <td class="vx-lbl">Accounting Notes</td>
                    <td><textarea id="${uid}_notes" name="accounting_notes" class="vx-cell-textarea" autocomplete="off" placeholder="Additional accounting / audit remarks..."></textarea></td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="vx-foot">
              <small>Dealer dropdown reads active records from <strong>Party Master (PRT-01)</strong>. Hypothecation auto-syncs from <strong>VHC-02</strong>.</small>
              <div class="vx-actions">
                <button type="submit" class="vx-btn is-primary" id="${uid}_saveBtn">Save Accounting Master</button>
              </div>
            </div>
          </form>
        </div>

        <div id="${uid}_paneRegister" hidden>
          <div class="vx-sheet-wrap">
            <table class="vx-excel-table">
              <thead>
                <tr>
                  <th>Vehicle ID</th>
                  <th>Invoice No / Date</th>
                  <th>Dealer / Supplier</th>
                  <th>Cost (₹)</th>
                  <th>Method / Life</th>
                  <th>Co. Act %</th>
                  <th>IT %</th>
                  <th>Loan</th>
                  <th style="width:80px;">Open</th>
                </tr>
              </thead>
              <tbody id="${uid}_regBody"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const root = document.getElementById(`${uid}_root`);
    const banner = bindBanner(uid);
    const combo = makeComboController({
      root, api,
      getOptions: () => state.options,
      setOptions: o => { state.options = o; },
      banner
    });

    if (opts.onClose) document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();

    function switchTab(tab) {
      state.tab = tab;
      root.querySelectorAll(".vx-sheet-tab").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
      document.getElementById(`${uid}_paneForm`).hidden = tab !== "form";
      document.getElementById(`${uid}_paneRegister`).hidden = tab !== "register";
      if (tab === "register") renderRegister();
    }
    root.querySelectorAll(".vx-sheet-tab").forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });

    // Date hints
    [
      ["quotDate", "quotDateHint"],
      ["invDate", "invDateHint"],
      ["ptuDate", "ptuDateHint"],
      ["loanAgrDate", "loanAgrDateHint"]
    ].forEach(([inpId, hintId]) => {
      const el = document.getElementById(`${uid}_${inpId}`);
      el.addEventListener("change", () => {
        document.getElementById(`${uid}_${hintId}`).textContent = fmtDate(el.value);
      });
    });

    function updateHypUI() {
      document.getElementById(`${uid}_hyp_grp`).querySelectorAll("[data-hyp]").forEach(btn => {
        const val = btn.dataset.hyp === "YES" ? true : btn.dataset.hyp === "NO" ? false : null;
        btn.classList.toggle("is-on", val === state.hasHypothecation);
      });
      document.getElementById(`${uid}_loanBody`).hidden = state.hasHypothecation !== true;
      document.getElementById(`${uid}_hypSyncTag`).hidden = !state.hypSyncedFromComp;
    }
    root.querySelectorAll("[data-hyp]").forEach(btn => {
      btn.onclick = () => {
        state.hasHypothecation = btn.dataset.hyp === "YES" ? true : btn.dataset.hyp === "NO" ? false : null;
        state.hypSyncedFromComp = false;
        updateHypUI();
      };
    });

    // Dealer / Supplier Party Master picker
    const dealerInput = document.getElementById(`${uid}_dealerSearch`);
    const dealerMenu = document.getElementById(`${uid}_dealerMenu`);
    const dealerMeta = document.getElementById(`${uid}_dealerMeta`);
    const dealerNameEl = document.getElementById(`${uid}_dealerName`);

    function renderDealerMenu(q) {
      const ql = String(q || "").trim().toLowerCase();
      const list = ql
        ? state.suppliers.filter(s => [s.party_code, s.legal_name, s.trade_name].some(x => String(x || "").toLowerCase().includes(ql)))
        : state.suppliers;
      if (!list.length) {
        dealerMenu.innerHTML = `<div style="padding:7px 9px;font-size:11px;color:#64748b;">No matching parties in Party Master. You can type Dealer Name manually below.</div>`;
      } else {
        dealerMenu.innerHTML = list.slice(0, 60).map(s => {
          const isSup = Array.isArray(s.roles) && s.roles.includes("SUPPLIER");
          return `
            <button type="button" class="vx-combo-opt" data-pid="${esc(s.party_id)}">
              <span><b>${esc(s.party_code)}</b> · ${esc(s.legal_name)}${s.trade_name ? ` (${esc(s.trade_name)})` : ""}</span>
              ${isSup ? `<span class="vx-combo-meta">SUPPLIER</span>` : ""}
            </button>`;
        }).join("");
      }
      dealerMenu.hidden = false;
      dealerMenu.querySelectorAll("[data-pid]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          const s = state.suppliers.find(x => String(x.party_id) === String(btn.dataset.pid));
          if (s) {
            state.dealerPartyId = s.party_id;
            state.dealerPartyCode = s.party_code;
            dealerInput.value = `${s.party_code} — ${s.legal_name}`;
            dealerNameEl.value = s.legal_name;
            dealerMeta.textContent = `Linked Party ID #${s.party_id} (${s.party_code})`;
            dealerMenu.hidden = true;
          }
        });
      });
    }
    dealerInput.addEventListener("focus", () => { combo.closeAll(); renderDealerMenu(dealerInput.value.includes("—") ? "" : dealerInput.value); });
    dealerInput.addEventListener("input", () => {
      if (!dealerInput.value.trim()) {
        state.dealerPartyId = null;
        state.dealerPartyCode = "";
        dealerMeta.textContent = "";
      }
      renderDealerMenu(dealerInput.value);
    });
    dealerInput.addEventListener("blur", () => { setTimeout(() => { dealerMenu.hidden = true; }, 160); });

    // Live Depreciation Calculator
    const costEl = document.getElementById(`${uid}_cost`);
    const salvageEl = document.getElementById(`${uid}_salvage`);
    const lifeEl = document.getElementById(`${uid}_life`);
    const caRateEl = document.getElementById(`${uid}_caRate`);
    const itRateEl = document.getElementById(`${uid}_itRate`);
    const methodEl = document.getElementById(`${uid}_depMethod`);

    function recalcDepreciation(forceAutoSalvage = false, forceAutoRate = false) {
      const cost = Number(costEl.value);
      const hasCost = Number.isFinite(cost) && cost > 0;
      if (hasCost && (forceAutoSalvage || (!state.salvageManual && salvageEl.value === ""))) {
        salvageEl.value = (cost * 0.05).toFixed(2);
      }
      const salvage = Number(salvageEl.value || 0);
      const life = Number(lifeEl.value || 0);
      const method = methodEl.value || "SLM";
      const autoRate = computeCompaniesActRate(method, cost, salvage, life);
      if ((forceAutoRate || !state.rateManual) && autoRate !== null) {
        caRateEl.value = autoRate.toFixed(2);
      }
      const caRate = Number(caRateEl.value || 0);
      const itRate = Number(itRateEl.value || 0);

      const base = hasCost ? Math.max(0, cost - salvage) : 0;
      document.getElementById(`${uid}_kpiBase`).textContent = hasCost ? fmtMoney(base) : "—";
      document.getElementById(`${uid}_kpiMethodLbl`).textContent = `${method} · ${life || 0} yrs @ ${caRate || 0}%`;

      const sched = buildDepSchedule(method, cost, salvage, life, caRate);
      if (sched.length) {
        document.getElementById(`${uid}_kpiYr1`).textContent = fmtMoney(sched[0].annual);
        document.getElementById(`${uid}_kpiMon`).textContent = fmtMoney(sched[0].monthly);
        document.getElementById(`${uid}_depBody`).innerHTML = sched.map(row => `
          <tr>
            <td>Yr ${row.year}</td>
            <td>${fmtMoney(row.opening)}</td>
            <td>${fmtMoney(row.annual)}</td>
            <td>${fmtMoney(row.monthly)}</td>
            <td>${fmtMoney(row.closing)}</td>
          </tr>`).join("");
      } else {
        document.getElementById(`${uid}_kpiYr1`).textContent = "—";
        document.getElementById(`${uid}_kpiMon`).textContent = "—";
        document.getElementById(`${uid}_depBody`).innerHTML = `<tr class="vx-dep-empty"><td colspan="5">Enter Asset Cost &amp; Useful Life to preview live year-by-year depreciation schedule.</td></tr>`;
      }

      if (hasCost && itRate > 0) {
        const itFull = (cost * itRate) / 100;
        document.getElementById(`${uid}_kpiIt`).textContent = fmtMoney(itFull);
        document.getElementById(`${uid}_kpiItLbl`).textContent = `Half-Yr (<180d): ${fmtMoney(itFull / 2)}`;
      } else {
        document.getElementById(`${uid}_kpiIt`).textContent = "—";
        document.getElementById(`${uid}_kpiItLbl`).textContent = "Half-Yr: —";
      }
    }

    function setMethodUI(m) {
      methodEl.value = m;
      root.querySelectorAll("[data-method]").forEach(b => b.classList.toggle("is-on", b.dataset.method === m));
    }
    root.querySelectorAll("[data-method]").forEach(b => {
      b.onclick = () => {
        setMethodUI(b.dataset.method);
        state.rateManual = false;
        recalcDepreciation(false, true);
      };
    });
    root.querySelectorAll("[data-it-rate]").forEach(b => {
      b.onclick = () => {
        itRateEl.value = b.dataset.itRate;
        recalcDepreciation(false, false);
      };
    });

    costEl.addEventListener("input", () => recalcDepreciation(false, false));
    salvageEl.addEventListener("input", () => { state.salvageManual = true; recalcDepreciation(false, false); });
    lifeEl.addEventListener("input", () => { state.rateManual = false; recalcDepreciation(false, true); });
    caRateEl.addEventListener("input", () => { state.rateManual = true; recalcDepreciation(false, false); });
    itRateEl.addEventListener("input", () => recalcDepreciation(false, false));
    document.getElementById(`${uid}_salvage5Btn`).onclick = () => { state.salvageManual = false; recalcDepreciation(true, false); };
    document.getElementById(`${uid}_caAutoBtn`).onclick = () => { state.rateManual = false; recalcDepreciation(false, true); };

    const picker = makeVehiclePicker({
      uid,
      getVehicles: () => state.vehicles,
      summaryEl: document.getElementById(`${uid}_vsummary`),
      onSelect: v => loadFor(v)
    });

    async function loadFor(v) {
      state.selectedVehicle = v;
      document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
      document.getElementById(`${uid}_tierBadge`).innerHTML = tierBadgeHtml(v.goods_tier);
      picker.setSelected(v, v.goods_tier);
      try {
        const res = await api(`/api/vhc-basic/accounting/${v.vehicle_id}`);
        const a = res?.record || null;
        const compHyp = res?.compliance_hypothecation;
        document.getElementById(`${uid}_quotNo`).value = a?.quotation_no || "";
        document.getElementById(`${uid}_quotDate`).value = a?.quotation_date || "";
        document.getElementById(`${uid}_quotDateHint`).textContent = fmtDate(a?.quotation_date);
        document.getElementById(`${uid}_invNo`).value = a?.invoice_no || "";
        document.getElementById(`${uid}_invDate`).value = a?.invoice_date || "";
        document.getElementById(`${uid}_invDateHint`).textContent = fmtDate(a?.invoice_date);
        state.dealerPartyId = a?.dealer_party_id || null;
        state.dealerPartyCode = a?.dealer_party_code || "";
        dealerInput.value = a?.dealer_party_code ? `${a.dealer_party_code} — ${a.dealer_name || ""}` : "";
        dealerMeta.textContent = a?.dealer_party_id ? `Linked Party ID #${a.dealer_party_id} (${a.dealer_party_code || ""})` : "";
        dealerNameEl.value = a?.dealer_name || "";
        document.getElementById(`${uid}_acctClass`).value = a?.acct_classification || "";
        document.getElementById(`${uid}_itClass`).value = a?.it_classification || "";
        document.getElementById(`${uid}_assetNature`).value = a?.asset_nature || "";
        document.getElementById(`${uid}_ptuDate`).value = a?.put_to_use_date || "";
        document.getElementById(`${uid}_ptuDateHint`).textContent = fmtDate(a?.put_to_use_date);
        costEl.value = a?.asset_cost ?? "";
        salvageEl.value = a?.salvage_value ?? "";
        state.salvageManual = Boolean(a && a.salvage_value !== null && a.salvage_value !== undefined);
        document.getElementById(`${uid}_glCode`).value = a?.asset_gl_code || "";
        document.getElementById(`${uid}_costCenter`).value = a?.cost_center || "";

        if (a && (a.has_hypothecation === true || a.has_hypothecation === false)) {
          state.hasHypothecation = a.has_hypothecation;
          state.hypSyncedFromComp = false;
        } else if (compHyp === true || compHyp === false) {
          state.hasHypothecation = compHyp;
          state.hypSyncedFromComp = true;
        } else {
          state.hasHypothecation = null;
          state.hypSyncedFromComp = false;
        }
        document.getElementById(`${uid}_lender`).value = a?.lender_name || "";
        document.getElementById(`${uid}_loanAgrNo`).value = a?.loan_agreement_no || "";
        document.getElementById(`${uid}_loanAgrDate`).value = a?.loan_agreement_date || "";
        document.getElementById(`${uid}_loanAgrDateHint`).textContent = fmtDate(a?.loan_agreement_date);
        document.getElementById(`${uid}_loanRef`).value = a?.loan_account_ref || "";
        document.getElementById(`${uid}_loanAmt`).value = a?.loan_amount ?? "";

        setMethodUI(a?.dep_method === "WDV" ? "WDV" : "SLM");
        lifeEl.value = a?.useful_life_years ?? "8";
        caRateEl.value = a?.companies_act_dep_rate ?? "";
        state.rateManual = Boolean(a && a.companies_act_dep_rate !== null && a.companies_act_dep_rate !== undefined);
        itRateEl.value = a?.it_dep_rate ?? "30";
        document.getElementById(`${uid}_notes`).value = a?.notes || "";

        updateHypUI();
        recalcDepreciation(false, false);
      } catch (err) {
        banner.show(err.message || "Could not load accounting master.", "error");
      }
    }

    function renderRegister() {
      const tb = document.getElementById(`${uid}_regBody`);
      document.getElementById(`${uid}_regCount`).textContent = String(state.records.length);
      if (!state.records.length) {
        tb.innerHTML = `<tr><td colspan="9" class="vx-empty">No accounting masters saved yet.</td></tr>`;
        return;
      }
      tb.innerHTML = state.records.map(r => `
        <tr>
          <td class="vx-pad vx-mono">${esc(r.vehicle_code)}</td>
          <td class="vx-pad vx-mono">${esc(r.invoice_no || "—")}${r.invoice_date ? `<br><small style="color:#64748b;">${esc(fmtDate(r.invoice_date))}</small>` : ""}</td>
          <td class="vx-pad">${r.dealer_party_code ? `<b class="vx-mono">${esc(r.dealer_party_code)}</b> · ` : ""}${esc(r.dealer_name || "—")}</td>
          <td class="vx-pad vx-mono">${r.asset_cost !== null && r.asset_cost !== undefined ? esc(fmtMoney(r.asset_cost)) : "—"}</td>
          <td class="vx-pad vx-mono">${esc(r.dep_method || "SLM")} / ${esc(r.useful_life_years ?? "—")}y</td>
          <td class="vx-pad vx-mono">${r.companies_act_dep_rate !== null && r.companies_act_dep_rate !== undefined ? esc(r.companies_act_dep_rate) + "%" : "—"}</td>
          <td class="vx-pad vx-mono">${r.it_dep_rate !== null && r.it_dep_rate !== undefined ? esc(r.it_dep_rate) + "%" : "—"}</td>
          <td class="vx-pad">${r.has_hypothecation === true ? `<span class="vx-badge is-no">YES</span>` : r.has_hypothecation === false ? `<span class="vx-badge is-yes">NO</span>` : "—"}</td>
          <td class="vx-pad"><button type="button" class="vx-btn is-sm" data-open="${esc(r.vehicle_id)}">Open</button></td>
        </tr>`).join("");
      tb.querySelectorAll("[data-open]").forEach(btn => {
        btn.onclick = () => {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(btn.dataset.open));
          if (v) { switchTab("form"); loadFor(v); }
        };
      });
    }

    document.getElementById(`${uid}_acctForm`).addEventListener("submit", async e => {
      e.preventDefault();
      banner.clear();
      if (!state.selectedVehicle) return banner.show("Please search and select a Vehicle first.", "error");

      const payload = {
        quotation_no: document.getElementById(`${uid}_quotNo`).value || null,
        quotation_date: document.getElementById(`${uid}_quotDate`).value || null,
        invoice_no: document.getElementById(`${uid}_invNo`).value || null,
        invoice_date: document.getElementById(`${uid}_invDate`).value || null,
        dealer_party_id: state.dealerPartyId || null,
        dealer_party_code: state.dealerPartyCode || null,
        dealer_name: dealerNameEl.value || null,
        acct_classification: document.getElementById(`${uid}_acctClass`).value || null,
        it_classification: document.getElementById(`${uid}_itClass`).value || null,
        asset_nature: document.getElementById(`${uid}_assetNature`).value || null,
        put_to_use_date: document.getElementById(`${uid}_ptuDate`).value || null,
        asset_cost: costEl.value || null,
        salvage_value: salvageEl.value || null,
        asset_gl_code: document.getElementById(`${uid}_glCode`).value || null,
        cost_center: document.getElementById(`${uid}_costCenter`).value || null,
        has_hypothecation: state.hasHypothecation,
        lender_name: state.hasHypothecation ? (document.getElementById(`${uid}_lender`).value || null) : null,
        loan_agreement_no: state.hasHypothecation ? (document.getElementById(`${uid}_loanAgrNo`).value || null) : null,
        loan_agreement_date: state.hasHypothecation ? (document.getElementById(`${uid}_loanAgrDate`).value || null) : null,
        loan_account_ref: state.hasHypothecation ? (document.getElementById(`${uid}_loanRef`).value || null) : null,
        loan_amount: state.hasHypothecation ? (document.getElementById(`${uid}_loanAmt`).value || null) : null,
        dep_method: methodEl.value || "SLM",
        useful_life_years: lifeEl.value || null,
        companies_act_dep_rate: caRateEl.value || null,
        it_dep_rate: itRateEl.value || null,
        notes: document.getElementById(`${uid}_notes`).value || null
      };

      const btn = document.getElementById(`${uid}_saveBtn`);
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/accounting/${state.selectedVehicle.vehicle_id}`, payload, "PUT");
        if (res?.options) state.options = res.options;
        banner.show(res?.message || "Accounting master saved.", "success");
        await refresh();
      } catch (err) {
        banner.show(err.message || "Could not save accounting master.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById(`${uid}_refreshBtn`).onclick = () => refresh();

    async function refresh() {
      try {
        const [initRes, supRes, regRes] = await Promise.all([
          api("/api/vhc-basic/init"),
          api("/api/vhc-basic/suppliers"),
          api("/api/vhc-basic/accounting-register")
        ]);
        state.vehicles = initRes?.vehicles || [];
        state.options = initRes?.options || {};
        state.suppliers = supRes?.suppliers || [];
        state.records = regRes?.records || [];
        document.getElementById(`${uid}_regCount`).textContent = String(state.records.length);
        combo.bindAll();
        if (state.tab === "register") renderRegister();
      } catch (err) {
        banner.show(err.message || "Could not load Accounting Master.", "error");
      }
    }

    updateHypUI();
    combo.bindAll();
    recalcDepreciation(false, false);
    refresh();
  };

  window.erpVehicleBasicMaster = window.erpVehiclePhysicalForm;
})();
