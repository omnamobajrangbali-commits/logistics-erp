"use strict";
(() => {
  const API = "/api/tax-compliance";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";
  const todayIso = () => new Date().toISOString().slice(0, 10);

  // Strict ISO YYYY-MM-DD parser for state/inputs/API
  const toIso = d => {
    const s = String(d ?? "").trim();
    if (!s) return "";
    const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
    const mDmy = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (mDmy) return `${mDmy[3]}-${mDmy[2]}-${mDmy[1]}`;
    return "";
  };
  // UI display format: DD-MM-YYYY
  const fmtDisplayDate = d => {
    const iso = toIso(d);
    if (!iso) return "";
    const [y, m, day] = iso.split("-");
    return `${day}-${m}-${y}`;
  };

  const fmtMoney = n => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtRate = n => {
    const x = Number(n || 0);
    return Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100);
  };
  const httpFetch = (p, o) => (window.erpPreviewDemo?.fetch || window.fetch)(p, o);

  const TAXABILITY_OPTIONS = ["TAXABLE", "EXEMPT", "NIL_RATED", "NON_GST", "NEITHER_SUPPLY"];
  const CHARGE_OPTIONS = [
    { value: "FCM", label: "FCM — Forward Charge (Supplier Pays)" },
    { value: "RCM", label: "RCM — Reverse Charge (Recipient Pays)" }
  ];
  const SCHEDULE_III_PARAS = [
    { value: "PARA_1", label: "Para 1 — Services by employee to employer" },
    { value: "PARA_2", label: "Para 2 — Services by any court or Tribunal" },
    { value: "PARA_3", label: "Para 3 — MPs, MLAs, Panchayats & Constitutional posts" },
    { value: "PARA_4", label: "Para 4 — Funeral, burial, crematorium or mortuary" },
    { value: "PARA_5", label: "Para 5 — Sale of land & completed building" },
    { value: "PARA_6", label: "Para 6 — Actionable claims (non-specified)" },
    { value: "PARA_7", label: "Para 7 — Non-taxable territory to non-taxable territory" },
    { value: "PARA_8", label: "Para 8 — Warehoused goods / high sea sales" },
    { value: "PARA_9", label: "Para 9 — Co-insurance premium apportionment" },
    { value: "PARA_10", label: "Para 10 — Insurer to reinsurer (ceding commission)" }
  ];
  const NON_GST_REASONS = [
    { value: "SEC_9_1_ALCOHOLIC_LIQUOR", label: "Sec 9(1) — Alcoholic Liquor / ENA" },
    { value: "SEC_9_2_PETROLEUM_FIVE", label: "Sec 9(2) — 5 Petroleum Products (HSD/Petrol/Crude/ATF/NG)" }
  ];
  const SHORT_SCH_III = v => {
    if (!v) return "";
    return v.replace("PARA_", "Sch III Para ");
  };
  const SHORT_NON_GST = v => {
    if (v === "SEC_9_1_ALCOHOLIC_LIQUOR") return "Sec 9(1) Liquor";
    if (v === "SEC_9_2_PETROLEUM_FIVE") return "Sec 9(2) Petroleum";
    return v || "";
  };

  const FOLDERS = [
    { key: "gst", title: "GST Classification", sub: "GST Rate Classification (Excel Sheet)", ready: true, tone: "#0f766e", badge: "ACTIVE" },
    { key: "income_tax", title: "Income Tax Classification", sub: "TDS & TCS Master (TAX-01)", ready: true, tone: "#1d4ed8", badge: "ACTIVE" },
    { key: "com_act", title: "Com Act Classification", sub: "Companies Act — Form Pending", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "ptax", title: "PTAX Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "epfo", title: "EPFO Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "esic", title: "ESIC Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" }
  ];

  async function apiJson(path, body, method) {
    const m = method || (body === undefined ? "GET" : "POST");
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const o = { method: m, credentials: "same-origin", cache: "no-store", headers: h };
    if (body !== undefined) { h["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
    const r = await httpFetch(path, o);
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) throw new Error(d.message || `HTTP ${r.status}`);
    return d;
  }

  async function downloadXlsx(path, body, name) {
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const o = { method: body !== undefined ? "POST" : "GET", credentials: "same-origin", cache: "no-store", headers: h };
    if (body !== undefined) { h["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
    const r = await httpFetch(path, o);
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.message || `Download failed (${r.status})`); }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function fileToBase64(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || ""));
      fr.onerror = () => rej(new Error("Could not read file."));
      fr.readAsDataURL(file);
    });
  }

  function colLetter(i) {
    let s = "", n = i + 1;
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  function optsHtml(list, cur) {
    return list.map(x => {
      const val = typeof x === "object" ? x.value : x;
      const lbl = typeof x === "object" ? x.label : x;
      return `<option value="${esc(val)}"${String(cur ?? "") === String(val) ? " selected" : ""}>${esc(lbl)}</option>`;
    }).join("");
  }

  function datalistHtml(id, items) {
    return `<datalist id="${esc(id)}">${(items || []).map(x => `<option value="${esc(x)}"></option>`).join("")}</datalist>`;
  }

  function emptyDraft() {
    return {
      supply_type: "SERVICES",
      internal_code: "",
      classification_name: "",
      tax_type: "",
      hsn_sac_code: "",
      description: "",
      taxability_status: "TAXABLE",
      charge_mechanism: "FCM",
      schedule_iii_para: "",
      non_gst_reason: "",
      effective_from: todayIso(),
      igst_rate: "18",
      cgst_rate: "9",
      sgst_rate: "9",
      cess_rate: "0",
      act_name: "CGST Act, 2017",
      section_no: "Sec 9(1)",
      notification_no: "",
      schedule_sl_no: "",
      circular_no: "",
      evidence_date: ""
    };
  }

  function syncRateMath(d) {
    if (d.taxability_status !== "TAXABLE") {
      d.igst_rate = "0"; d.cgst_rate = "0"; d.sgst_rate = "0"; d.cess_rate = "0";
      d.charge_mechanism = "NA";
    } else if (!["FCM", "RCM"].includes(d.charge_mechanism)) {
      d.charge_mechanism = "FCM";
    }
    if (d.taxability_status !== "NEITHER_SUPPLY") d.schedule_iii_para = "";
    if (d.taxability_status !== "NON_GST") d.non_gst_reason = "";
    if (d.taxability_status === "TAXABLE") {
      const ig = Math.max(0, Math.min(100, Number(d.igst_rate) || 0));
      const half = Math.round((ig / 2) * 100) / 100;
      d.cgst_rate = String(half);
      d.sgst_rate = String(half);
    }
  }

  function validateDraft(d) {
    if (!d.classification_name.trim()) return "Classification Name is required.";
    if (!d.tax_type.trim()) return "Tax Type is required.";
    if (!toIso(d.effective_from)) return "Applicable From date is required (YYYY-MM-DD).";
    if (d.evidence_date && !toIso(d.evidence_date)) return "Source / Notification Date must be a valid YYYY-MM-DD date.";
    if (d.taxability_status === "TAXABLE" && !["FCM", "RCM"].includes(d.charge_mechanism)) {
      return "Charge Mechanism (FCM or RCM) is required for TAXABLE supplies.";
    }
    if (d.taxability_status === "NEITHER_SUPPLY" && !d.schedule_iii_para) {
      return "Schedule III Para (Para 1–10) is required when Taxability is NEITHER_SUPPLY.";
    }
    if (d.taxability_status === "NON_GST" && !d.non_gst_reason) {
      return "Non-GST Reason is required when Taxability is NON_GST.";
    }
    if (["TAXABLE", "EXEMPT", "NIL_RATED"].includes(d.taxability_status)) {
      if (!d.notification_no.trim()) return `Notification No. is required for ${d.taxability_status}.`;
      if (!d.schedule_sl_no.trim()) return `Schedule & Sl. No. is required for ${d.taxability_status}.`;
    }
    return "";
  }

  // Generate clean readable IDs (unique across document even if mounted twice)
  function makeIdFn(fallbackPrefix) {
    const cache = {};
    return key => {
      if (cache[key]) return cache[key];
      const preferred = key;
      cache[key] = document.getElementById(preferred) ? `${fallbackPrefix}_${key}` : preferred;
      return cache[key];
    };
  }

  // =========================================================================
  // SIMPLE EXCEL-STYLE GST RATE CLASSIFICATION SHEET
  // =========================================================================
  function renderGstRateSheet(host, opts = {}) {
    if (!cid()) { host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company first.</p></section>'; return; }

    const uid = "gstr_" + Math.random().toString(36).slice(2, 8);
    host.innerHTML = "";
    const idOf = makeIdFn(uid);

    const state = {
      rows: [],
      counts: { total: 0, active: 0, presets: 0, custom: 0 },
      suggestions: {
        mappingCodes: [], classificationNames: [], taxTypes: [], hsnCodes: [],
        descriptions: [], acts: [], sections: [], notifications: [], circulars: []
      },
      selected: new Set(),
      editingId: null,
      editingCode: "",
      draft: emptyDraft(),
      search: "",
      supplyFilter: "",
      statusFilter: "",
      hsnResults: [],
      hsnOpen: false,
      pendingImport: null,
      confirmDelete: false
    };

    const COLS = [
      "ID", "Supply Type", "Mapping Code", "Classification Name", "Tax Type",
      "HSN / SAC", "Description", "Taxability", "Charge", "Sch III / Non-GST",
      "Applicable From", "IGST %", "CGST %", "SGST %", "CESS %",
      "Act", "Section", "Notification No.", "Sch. & Sl. No.", "Circular No.", "Source Date",
      "Status", "Actions"
    ];

    const fLbl = "font-weight:700;color:#334155;font-size:11px;";
    const fWrap = "display:flex;flex-direction:column;gap:2px;";
    const fInp = "width:100%;padding:5px 7px;font-size:12px;";
    const fSel = "width:100%;padding:5px 6px;font-size:12px;";

    host.innerHTML = `
      <section class="gst-shell gst-xl-shell" data-grs-root>
        ${opts.embedded ? "" : `
        <header class="gst-header gst-xl-header">
          <div>
            <div class="gst-kicker">03 MASTER · TAX CLASSIFICATION · GST CLASSIFICATION</div>
            <h2>GST Rate Classification <small>EXCEL SHEET</small></h2>
            <p>FY ${esc(fy())} · Simple Excel layout · FCM/RCM · Conditional Schedule III / Non-GST · Separate legal sources · DD-MM-YYYY display (ISO stored)</p>
          </div>
          <div class="gst-header-actions">
            ${opts.onBack ? `<button type="button" class="gst-btn" data-grs-back>← All Folders</button>` : ""}
            <button type="button" class="gst-btn" data-grs-refresh>↻ Refresh</button>
          </div>
        </header>`}

        <div class="gst-status" data-grs-status role="status" aria-live="polite"></div>

        <div class="gst-xl-body" style="padding:10px 14px;display:flex;flex-direction:column;gap:10px;">
          <!-- COMPACT EXCEL ENTRY BAR -->
          <div style="border:1px solid #cbd5e1;background:#f8fafc;border-radius:4px;padding:10px 12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:12px;color:#0f2942;letter-spacing:0.02em;" data-grs-form-title>
                NEW GST RATE ROW (Supply → Mapping → Classification → Tax Type → HSN/SAC → Taxability &amp; Charge → Legal Source)
              </strong>
              <div style="display:flex;gap:6px;align-items:center;">
                <button type="button" class="gst-btn" data-grs-clear style="padding:4px 10px;font-size:11.5px;">Clear</button>
                <button type="button" class="gst-btn gst-btn-primary" data-grs-save style="padding:4px 14px;font-size:11.5px;">+ Save Row</button>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:7px 8px;font-size:11.5px;">
              <!-- Row 1: Identification -->
              <div style="${fWrap}">
                <label for="${idOf("supply_type")}" style="${fLbl}">1. Type of Supply *</label>
                <select id="${idOf("supply_type")}" name="supply_type" data-f="supply_type" class="gst-xl-filter" style="${fSel}"></select>
              </div>
              <div style="${fWrap}">
                <label for="${idOf("mapping_code")}" style="${fLbl}">2. Mapping Code</label>
                <input type="text" id="${idOf("mapping_code")}" name="mapping_code" data-f="internal_code" list="${uid}_mc" placeholder="Search / Add code" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}grid-column:span 2;">
                <label for="${idOf("classification_name")}" style="${fLbl}">3. Classification Name *</label>
                <input type="text" id="${idOf("classification_name")}" name="classification_name" data-f="classification_name" list="${uid}_cn" placeholder="Search previous or add new…" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}grid-column:span 2;">
                <label for="${idOf("tax_type")}" style="${fLbl}">4. Tax Type *</label>
                <input type="text" id="${idOf("tax_type")}" name="tax_type" data-f="tax_type" list="${uid}_tt" placeholder="e.g. GTA Freight Service / Spare Parts…" class="gst-xl-search" style="${fInp}">
              </div>

              <!-- Row 2: HSN/SAC + Description + Taxability + Conditional Sub-field -->
              <div style="${fWrap}position:relative;">
                <label for="${idOf("hsn_sac_code")}" style="${fLbl}">5. HSN / SAC Code</label>
                <input type="text" id="${idOf("hsn_sac_code")}" name="hsn_sac_code" data-f="hsn_sac_code" placeholder="Search HSN/SAC…" autocomplete="off" class="gst-xl-search" style="${fInp}">
                <div data-grs-hsn-dd hidden style="position:absolute;top:100%;left:0;z-index:50;width:440px;max-height:240px;overflow:auto;background:#fff;border:1px solid #94a3b8;box-shadow:0 8px 24px rgba(15,23,42,.15);border-radius:3px;"></div>
              </div>
              <div style="${fWrap}grid-column:span 3;">
                <label for="${idOf("goods_description")}" style="${fLbl}">6. Description of Goods / Services <small style="font-weight:400;color:#64748b;">(auto from HSN/SAC lookup or add new)</small></label>
                <input type="text" id="${idOf("goods_description")}" name="goods_description" data-f="description" list="${uid}_ds" placeholder="Search or enter description…" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("taxability_status")}" style="font-weight:700;color:#0f2942;font-size:11px;">7. Taxability Status *</label>
                <select id="${idOf("taxability_status")}" name="taxability_status" data-f="taxability_status" class="gst-xl-filter" style="${fSel}"></select>
              </div>
              <div style="${fWrap}">
                <label for="${idOf("applicable_from")}" style="font-weight:700;color:#0f2942;font-size:11px;">Applicable From *</label>
                <input type="date" id="${idOf("applicable_from")}" name="applicable_from" data-f="effective_from" class="gst-xl-search" style="width:100%;padding:4px 6px;font-size:12px;">
              </div>

              <!-- Row 3: Conditional (Charge / Sch III / Non-GST) + Rates (Standalone CESS %) -->
              <div style="${fWrap}" data-wrap-charge>
                <label for="${idOf("charge_mechanism")}" style="font-weight:700;color:#0f2942;font-size:11px;">Charge (FCM / RCM) *</label>
                <select id="${idOf("charge_mechanism")}" name="charge_mechanism" data-f="charge_mechanism" class="gst-xl-filter" style="${fSel}"></select>
              </div>
              <div style="${fWrap}grid-column:span 2;" data-wrap-sch3 hidden>
                <label for="${idOf("schedule_iii_para")}" style="font-weight:700;color:#991b1b;font-size:11px;">Schedule III Para *</label>
                <select id="${idOf("schedule_iii_para")}" name="schedule_iii_para" data-f="schedule_iii_para" class="gst-xl-filter" style="${fSel}"></select>
              </div>
              <div style="${fWrap}grid-column:span 2;" data-wrap-nongst hidden>
                <label for="${idOf("non_gst_reason")}" style="font-weight:700;color:#991b1b;font-size:11px;">Non-GST Reason *</label>
                <select id="${idOf("non_gst_reason")}" name="non_gst_reason" data-f="non_gst_reason" class="gst-xl-filter" style="${fSel}"></select>
              </div>

              <div style="${fWrap}">
                <label for="${idOf("igst_percent")}" style="${fLbl}">IGST %</label>
                <input type="number" step="0.01" min="0" max="100" id="${idOf("igst_percent")}" name="igst_percent" data-f="igst_rate" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("cgst_percent")}" style="font-weight:700;color:#64748b;font-size:11px;">CGST % (Auto)</label>
                <input type="text" id="${idOf("cgst_percent")}" name="cgst_percent" data-f="cgst_rate" readonly class="gst-xl-search" style="${fInp}background:#e2e8f0;color:#334155;">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("sgst_percent")}" style="font-weight:700;color:#64748b;font-size:11px;">SGST % (Auto)</label>
                <input type="text" id="${idOf("sgst_percent")}" name="sgst_percent" data-f="sgst_rate" readonly class="gst-xl-search" style="${fInp}background:#e2e8f0;color:#334155;">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("cess_percent")}" style="${fLbl}">CESS %</label>
                <input type="number" step="0.01" min="0" max="400" id="${idOf("cess_percent")}" name="cess_percent" data-f="cess_rate" class="gst-xl-search" style="${fInp}">
              </div>

              <!-- Row 4: Separate Legal Source Fields (No single source dropdown / No RULE source) -->
              <div style="${fWrap}">
                <label for="${idOf("act_name")}" style="${fLbl}">Act</label>
                <input type="text" id="${idOf("act_name")}" name="act_name" data-f="act_name" list="${uid}_act" placeholder="CGST Act, 2017" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("section_no")}" style="${fLbl}">Section</label>
                <input type="text" id="${idOf("section_no")}" name="section_no" data-f="section_no" list="${uid}_sec" placeholder="e.g. Sec 9(1) / 9(3)" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("notification_no")}" style="${fLbl}" data-lbl-notif>Notification No. *</label>
                <input type="text" id="${idOf("notification_no")}" name="notification_no" data-f="notification_no" list="${uid}_ntf" placeholder="e.g. 11/2017-CT(R)" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("schedule_sl_no")}" style="${fLbl}" data-lbl-sched>Schedule &amp; Sl. No. *</label>
                <input type="text" id="${idOf("schedule_sl_no")}" name="schedule_sl_no" data-f="schedule_sl_no" placeholder="e.g. Heading 9965 Sl. 9(iii)" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("circular_no")}" style="${fLbl}">Circular No. (Opt.)</label>
                <input type="text" id="${idOf("circular_no")}" name="circular_no" data-f="circular_no" list="${uid}_cir" placeholder="e.g. 177/09/2022-TRU" class="gst-xl-search" style="${fInp}">
              </div>
              <div style="${fWrap}">
                <label for="${idOf("source_date")}" style="${fLbl}">Source / Notif. Date</label>
                <input type="date" id="${idOf("source_date")}" name="source_date" data-f="evidence_date" class="gst-xl-search" style="width:100%;padding:4px 6px;font-size:12px;">
              </div>
            </div>
            <div data-grs-datalists></div>
          </div>

          <!-- EXCEL TOOLBAR + RATE LOOKUP STRIP -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 8px;border:1px solid #cbd5e1;background:#fff;border-radius:4px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <input type="search" id="${idOf("filter_search")}" name="filter_search" aria-label="Filter GST rate rows by HSN, tax type, classification, or reference" data-grs-search placeholder="Filter rows, HSN, tax type, ref…" class="gst-xl-search" style="width:210px;padding:4px 8px;font-size:12px;">
              <select id="${idOf("filter_supply")}" name="filter_supply" aria-label="Filter by supply type" data-grs-supply-flt class="gst-xl-filter" style="padding:4px 6px;font-size:11.5px;">
                <option value="">All Supply</option>
                <option value="SERVICES">SERVICES</option>
                <option value="GOODS">GOODS</option>
              </select>
              <select id="${idOf("filter_rate_dates")}" name="filter_rate_dates" aria-label="Filter by rate status" data-grs-status-flt class="gst-xl-filter" style="padding:4px 6px;font-size:11.5px;">
                <option value="">All Rate Dates</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="UPCOMING">UPCOMING</option>
                <option value="HISTORY">HISTORY</option>
              </select>
              <span style="font-size:11px;color:#475569;padding-left:6px;border-left:1px solid #cbd5e1;">
                <b data-grs-count="total">0</b> rows · <b data-grs-count="active" style="color:#146c43;">0</b> active
              </span>
            </div>

            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <input type="text" id="${idOf("check_hsn_input")}" name="check_hsn_input" aria-label="HSN or SAC code to check effective rate" data-grs-lk-hsn placeholder="Check HSN rate…" class="gst-xl-search" style="width:120px;padding:4px 6px;font-size:11.5px;">
              <input type="date" id="${idOf("check_rate_date")}" name="check_rate_date" aria-label="Date to check effective GST rate" data-grs-lk-date value="${esc(todayIso())}" class="gst-xl-search" style="padding:3px 5px;font-size:11px;">
              <button type="button" class="gst-btn" data-grs-lk-btn style="padding:4px 8px;font-size:11px;">Check Rate</button>
              <span style="width:1px;height:18px;background:#cbd5e1;"></span>
              <button type="button" class="gst-btn" data-grs-tpl style="padding:4px 8px;font-size:11px;">↓ Template</button>
              <label for="${idOf("import_excel_file")}" class="gst-btn" style="padding:4px 8px;font-size:11px;cursor:pointer;margin:0;display:inline-flex;align-items:center;">↑ Import Excel</label>
              <input type="file" id="${idOf("import_excel_file")}" name="import_excel_file" data-grs-file accept=".xlsx" hidden>
              <button type="button" class="gst-btn" data-grs-exp style="padding:4px 8px;font-size:11px;">↓ Export</button>
              <button type="button" class="gst-btn" data-grs-del style="padding:4px 8px;font-size:11px;color:#b42318;border-color:#fca5a5;">Delete (<span data-grs-sel-count>0</span>)</button>
            </div>
          </div>

          <div data-grs-lookup-out hidden style="font-size:12px;padding:6px 10px;background:#ecfdf3;border:1px solid #86efac;color:#14532d;border-radius:3px;"></div>

          <!-- IMPORT PREVIEW STRIP -->
          <div data-grs-imp-box hidden style="border:1px solid #1d4ed8;background:#eff6ff;border-radius:4px;padding:10px 12px;font-size:12px;"></div>

          <!-- INLINE BULK DELETE CONFIRM (NO inline display:flex so hidden works properly) -->
          <div data-grs-del-box hidden style="border:1px solid #fca5a5;background:#fef2f2;border-radius:4px;padding:8px 12px;font-size:12px;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"></div>

          <!-- SIMPLE EXCEL GRID -->
          <div class="gst-xl-gridwrap" style="border:1px solid #cbd5e1;border-radius:3px;overflow:auto;max-height:520px;background:#fff;">
            <table class="gst-xl-table" style="width:100%;border-collapse:collapse;font-size:11.5px;">
              <thead>
                <tr style="background:#e2e8f0;color:#475569;font-size:10px;">
                  <th style="width:32px;text-align:center;border:1px solid #cbd5e1;"></th>
                  <th style="width:34px;text-align:center;border:1px solid #cbd5e1;">#</th>
                  ${COLS.map((_, i) => `<th style="text-align:center;border:1px solid #cbd5e1;padding:2px 4px;font-weight:700;">${colLetter(i)}</th>`).join("")}
                </tr>
                <tr style="background:#dcebfa;color:#0f2942;">
                  <th style="border:1px solid #cbd5e1;text-align:center;"><input type="checkbox" id="${idOf("select_all_rows")}" name="select_all_rows" data-grs-all aria-label="Select all visible rows"></th>
                  <th style="border:1px solid #cbd5e1;text-align:center;">Row</th>
                  ${COLS.map(c => `<th style="border:1px solid #cbd5e1;padding:5px 7px;white-space:nowrap;text-align:${c.includes("%") ? "right" : "left"};">${esc(c)}</th>`).join("")}
                </tr>
              </thead>
              <tbody data-grs-tbody></tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    const root = host.querySelector("[data-grs-root]");
    const stEl = root.querySelector("[data-grs-status]");
    const setSt = (m, k = "") => { stEl.textContent = m; stEl.className = "gst-status" + (k ? ` ${k}` : ""); };
    const hsnDd = root.querySelector("[data-grs-hsn-dd]");
    const delBox = root.querySelector("[data-grs-del-box]");
    const impBox = root.querySelector("[data-grs-imp-box]");
    const lkOut = root.querySelector("[data-grs-lookup-out]");

    function paintDatalists() {
      const s = state.suggestions;
      root.querySelector("[data-grs-datalists]").innerHTML =
        datalistHtml(`${uid}_mc`, s.mappingCodes) +
        datalistHtml(`${uid}_cn`, s.classificationNames) +
        datalistHtml(`${uid}_tt`, s.taxTypes) +
        datalistHtml(`${uid}_ds`, s.descriptions) +
        datalistHtml(`${uid}_act`, s.acts) +
        datalistHtml(`${uid}_sec`, s.sections) +
        datalistHtml(`${uid}_ntf`, s.notifications) +
        datalistHtml(`${uid}_cir`, s.circulars);
    }

    function paintForm() {
      const d = state.draft;
      syncRateMath(d);

      root.querySelector('[data-f="supply_type"]').innerHTML = optsHtml(["SERVICES", "GOODS"], d.supply_type);
      root.querySelector('[data-f="taxability_status"]').innerHTML = optsHtml(TAXABILITY_OPTIONS, d.taxability_status);
      root.querySelector('[data-f="charge_mechanism"]').innerHTML = optsHtml(CHARGE_OPTIONS, d.charge_mechanism === "NA" ? "FCM" : d.charge_mechanism);
      root.querySelector('[data-f="schedule_iii_para"]').innerHTML =
        `<option value="">Select Schedule III Para…</option>` + optsHtml(SCHEDULE_III_PARAS, d.schedule_iii_para);
      root.querySelector('[data-f="non_gst_reason"]').innerHTML =
        `<option value="">Select Non-GST Reason…</option>` + optsHtml(NON_GST_REASONS, d.non_gst_reason);

      const isTaxable = d.taxability_status === "TAXABLE";
      const isSch3 = d.taxability_status === "NEITHER_SUPPLY";
      const isNonGst = d.taxability_status === "NON_GST";
      const needsNotif = ["TAXABLE", "EXEMPT", "NIL_RATED"].includes(d.taxability_status);

      root.querySelector("[data-wrap-charge]").hidden = !isTaxable;
      root.querySelector("[data-wrap-sch3]").hidden = !isSch3;
      root.querySelector("[data-wrap-nongst]").hidden = !isNonGst;

      const lblNotif = root.querySelector("[data-lbl-notif]");
      const lblSched = root.querySelector("[data-lbl-sched]");
      lblNotif.textContent = needsNotif ? "Notification No. *" : "Notification No. (Opt.)";
      lblSched.textContent = needsNotif ? "Schedule & Sl. No. *" : "Schedule & Sl. No. (Opt.)";

      ["internal_code", "classification_name", "tax_type", "hsn_sac_code", "description", "effective_from", "igst_rate", "cgst_rate", "sgst_rate", "cess_rate", "act_name", "section_no", "notification_no", "schedule_sl_no", "circular_no", "evidence_date"].forEach(k => {
        const el = root.querySelector(`[data-f="${k}"]`);
        if (el && el.value !== String(d[k] ?? "")) el.value = String(d[k] ?? "");
      });

      const igEl = root.querySelector('[data-f="igst_rate"]');
      const cessEl = root.querySelector('[data-f="cess_rate"]');
      igEl.disabled = !isTaxable;
      cessEl.disabled = !isTaxable;
      igEl.style.background = isTaxable ? "#fff" : "#e2e8f0";
      cessEl.style.background = isTaxable ? "#fff" : "#e2e8f0";

      const titleEl = root.querySelector("[data-grs-form-title]");
      const saveBtn = root.querySelector("[data-grs-save]");
      if (state.editingId) {
        titleEl.textContent = `EDITING ${state.editingCode} — change fields & click Update Row`;
        saveBtn.textContent = "Update Row";
      } else {
        titleEl.textContent = "NEW GST RATE ROW (Supply → Mapping → Classification → Tax Type → HSN/SAC → Taxability & Charge → Legal Source)";
        saveBtn.textContent = "+ Save Row";
      }
    }

    function filteredRows() {
      const q = state.search.trim().toLowerCase();
      return state.rows.filter(r => {
        if (state.supplyFilter && r.supply_type !== state.supplyFilter) return false;
        if (state.statusFilter && r.rate_status !== state.statusFilter) return false;
        if (!q) return true;
        return [
          r.record_code, r.supply_type, r.internal_code, r.classification_name, r.tax_type,
          r.hsn_sac_code, r.description, r.taxability_status, r.charge_mechanism,
          r.schedule_iii_para, r.non_gst_reason, r.act_name, r.section_no,
          r.notification_no, r.schedule_sl_no, r.circular_no
        ].some(v => String(v || "").toLowerCase().includes(q));
      });
    }

    function paintGrid() {
      const rows = filteredRows();
      root.querySelector("[data-grs-count='total']").textContent = state.counts.total;
      root.querySelector("[data-grs-count='active']").textContent = state.counts.active;
      root.querySelector("[data-grs-sel-count]").textContent = state.selected.size;

      const allBox = root.querySelector("[data-grs-all]");
      allBox.checked = rows.length > 0 && rows.every(r => state.selected.has(Number(r.id)));

      const statusBadge = st => {
        if (st === "ACTIVE") return `<span style="background:#dcfce7;color:#14532d;padding:2px 6px;border-radius:3px;font-weight:700;font-size:10px;">ACTIVE</span>`;
        if (st === "UPCOMING") return `<span style="background:#dbeafe;color:#1e3a8a;padding:2px 6px;border-radius:3px;font-weight:700;font-size:10px;">UPCOMING</span>`;
        return `<span style="background:#f1f5f9;color:#475569;padding:2px 6px;border-radius:3px;font-weight:700;font-size:10px;">HISTORY</span>`;
      };

      const taxBadge = t => {
        const bg = t === "TAXABLE" ? "#e0f2fe" : (t === "EXEMPT" || t === "NIL_RATED") ? "#fef9c3" : "#fee2e2";
        const fg = t === "TAXABLE" ? "#075985" : (t === "EXEMPT" || t === "NIL_RATED") ? "#854d0e" : "#991b1b";
        return `<span style="background:${bg};color:${fg};padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">${esc(t)}</span>`;
      };

      const chargeBadge = c => {
        if (c === "RCM") return `<span style="background:#fef3c7;color:#92400e;padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">RCM</span>`;
        if (c === "FCM") return `<span style="background:#dcfce7;color:#14532d;padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">FCM</span>`;
        return `<span style="color:#94a3b8;font-size:10px;">N/A</span>`;
      };

      root.querySelector("[data-grs-tbody]").innerHTML = rows.map((r, i) => {
        const rid = Number(r.id);
        const rowChkId = idOf(`select_row_${rid}`);
        const condDetail = r.taxability_status === "NEITHER_SUPPLY"
          ? SHORT_SCH_III(r.schedule_iii_para)
          : r.taxability_status === "NON_GST"
            ? SHORT_NON_GST(r.non_gst_reason)
            : "—";
        const selected = state.selected.has(rid);
        return `
        <tr style="border-bottom:1px solid #e2e8f0;${r.rate_status === "HISTORY" ? "opacity:.72;background:#f8fafc;" : ""}${selected ? "background:#eff6ff;" : ""}">
          <td style="border:1px solid #e2e8f0;text-align:center;">
            <input type="checkbox" id="${esc(rowChkId)}" name="select_row_${rid}" aria-label="Select row ${esc(r.record_code)}" data-grs-chk="${rid}"${selected ? " checked" : ""}>
          </td>
          <td style="border:1px solid #e2e8f0;text-align:center;color:#64748b;background:#f8fafc;">${i + 1}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;font-weight:700;">${esc(r.record_code)}${r.is_system_preset ? ` <small title="Read-only preset — click Clone to customize" style="color:#64748b;">LOCK</small>` : ""}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${esc(r.supply_type)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;">${esc(r.internal_code || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;font-weight:600;color:#0f172a;min-width:170px;">${esc(r.classification_name)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${esc(r.tax_type)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;font-weight:700;">${esc(r.hsn_sac_code || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(r.description)}">${esc(r.description || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${taxBadge(r.taxability_status)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;text-align:center;">${chargeBadge(r.charge_mechanism)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-size:11px;color:#334155;">${esc(condDetail || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;" title="ISO: ${esc(toIso(r.effective_from))}">${esc(fmtDisplayDate(r.effective_from) || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:right;font-variant-numeric:tabular-nums;font-weight:700;">${fmtRate(r.igst_rate)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:right;font-variant-numeric:tabular-nums;">${fmtRate(r.cgst_rate)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:right;font-variant-numeric:tabular-nums;">${fmtRate(r.sgst_rate)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:right;font-variant-numeric:tabular-nums;">${fmtRate(r.cess_rate)}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${esc(r.act_name || "CGST Act, 2017")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${esc(r.section_no || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;" title="${esc(r.notification_no || r.evidence_ref_no)}">${esc(r.notification_no || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;" title="${esc(r.schedule_sl_no)}">${esc(r.schedule_sl_no || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;">${esc(r.circular_no || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap;font-family:monospace;" title="ISO: ${esc(toIso(r.evidence_date))}">${esc(fmtDisplayDate(r.evidence_date) || "—")}</td>
          <td style="border:1px solid #e2e8f0;padding:4px 6px;text-align:center;">${statusBadge(r.rate_status)}</td>
          <td style="border:1px solid #e2e8f0;padding:3px 6px;white-space:nowrap;">
            ${r.is_system_preset
              ? `<button type="button" class="gst-btn" style="padding:2px 6px;font-size:10.5px;" data-grs-clone="${rid}">Clone</button>`
              : `<button type="button" class="gst-btn" style="padding:2px 6px;font-size:10.5px;" data-grs-edit="${rid}">Edit</button>`}
            <button type="button" class="gst-btn" style="padding:2px 6px;font-size:10.5px;" data-grs-revise="${rid}" title="Add new effective-date rate for this HSN/SAC">+ Date</button>
          </td>
        </tr>`;
      }).join("") || `<tr><td colspan="${COLS.length + 2}" style="padding:24px;text-align:center;color:#64748b;">No rows found. Use the Excel entry bar above or Import Excel.</td></tr>`;
    }

    function paintHsnDropdown() {
      if (!state.hsnOpen || !state.hsnResults.length) { hsnDd.hidden = true; return; }
      hsnDd.hidden = false;
      hsnDd.innerHTML = state.hsnResults.map((it, idx) => `
        <button type="button" data-hsn-pick="${idx}" style="display:block;width:100%;text-align:left;padding:6px 9px;border:none;border-bottom:1px solid #e2e8f0;background:#fff;cursor:pointer;font-size:11.5px;">
          <div style="display:flex;justify-content:space-between;gap:8px;">
            <strong style="font-family:monospace;color:#0f2942;">${esc(it.code)}</strong>
            <span style="font-size:10px;color:#475569;">${esc(it.type)} · ${it.source === "COMPANY_SAVED" ? "SAVED" : "CBIC"} · ${fmtRate(it.defaultRate)}%</span>
          </div>
          <div style="color:#334155;margin-top:2px;">${esc(it.description)}</div>
        </button>
      `).join("");
    }

    function paintImportBox() {
      if (!state.pendingImport) { impBox.hidden = true; return; }
      const { preview } = state.pendingImport;
      impBox.hidden = false;
      impBox.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong>Excel Preview: ${preview.summary.valid} valid row(s), ${preview.summary.invalid} invalid row(s)</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="gst-btn" data-grs-imp-cancel style="padding:3px 10px;font-size:11.5px;">Cancel</button>
            ${preview.summary.valid > 0 ? `<button type="button" class="gst-btn gst-btn-primary" data-grs-imp-commit style="padding:3px 12px;font-size:11.5px;">Upload to System (${preview.summary.valid} rows)</button>` : ""}
          </div>
        </div>
        ${preview.invalidRows.length ? `<div style="margin-top:6px;color:#b42318;">${preview.invalidRows.slice(0, 6).map(x => `Row ${x.rowNum}: ${esc(x.reason)}`).join(" · ")}</div>` : ""}
      `;
    }

    function paintDeleteBox() {
      if (!state.confirmDelete || !state.selected.size) {
        delBox.hidden = true;
        delBox.style.display = "none";
        return;
      }
      const selectedRows = state.rows.filter(r => state.selected.has(Number(r.id)));
      const customRows = selectedRows.filter(r => !r.is_system_preset);
      const presetRows = selectedRows.filter(r => r.is_system_preset);

      delBox.hidden = false;
      delBox.style.display = "flex";
      if (!customRows.length) {
        delBox.innerHTML = `
          <span><strong>${presetRows.length}</strong> selected row(s) are <b>locked system presets</b> (${esc(presetRows.map(x => x.record_code).slice(0, 4).join(", "))}${presetRows.length > 4 ? "…" : ""}) and cannot be deleted. Click <b>Clone</b> to create an editable/deletable copy.</span>
          <div style="display:flex;gap:6px;">
            <button type="button" class="gst-btn" data-grs-del-no style="padding:3px 10px;font-size:11.5px;">Close</button>
          </div>`;
        return;
      }
      delBox.innerHTML = `
        <span>Delete <strong>${customRows.length}</strong> custom row(s)?${presetRows.length ? ` <span style="color:#92400e;">(${presetRows.length} locked system preset(s) will be skipped.)</span>` : ""}</span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="gst-btn" data-grs-del-no style="padding:3px 10px;font-size:11.5px;">Cancel</button>
          <button type="button" class="gst-btn" data-grs-del-yes style="padding:3px 12px;font-size:11.5px;background:#b42318;color:#fff;border-color:#b42318;">Confirm Delete (${customRows.length})</button>
        </div>
      `;
    }

    async function load() {
      try {
        setSt("Loading GST Rate Classification…");
        const d = await apiJson(`${API}/gst_service_item`);
        state.rows = (d.rows || []).map(r => ({
          ...r,
          id: Number(r.id),
          effective_from: toIso(r.effective_from),
          evidence_date: toIso(r.evidence_date)
        }));
        state.counts = d.counts || { total: state.rows.length, active: 0, presets: 0, custom: 0 };
        if (d.suggestions) state.suggestions = d.suggestions;
        state.selected.clear();
        state.confirmDelete = false;
        paintDatalists();
        paintForm();
        paintGrid();
        paintDeleteBox();
        setSt(`${state.counts.total} row(s) loaded (${state.counts.active} active · ${state.counts.custom} custom · ${state.counts.presets} presets).`, "success");
      } catch (e) { setSt(e.message, "error"); }
    }

    let hsnTimer = null;
    function queryHsn(q) {
      clearTimeout(hsnTimer);
      hsnTimer = setTimeout(async () => {
        try {
          const d = await apiJson(`${API}/hsn-lookup?q=${encodeURIComponent(q)}&supply_type=${encodeURIComponent(state.draft.supply_type)}`);
          state.hsnResults = d.items || [];
          state.hsnOpen = state.hsnResults.length > 0;
          paintHsnDropdown();
        } catch { state.hsnOpen = false; paintHsnDropdown(); }
      }, 150);
    }

    function readDraftFromInputs() {
      ["supply_type", "internal_code", "classification_name", "tax_type", "hsn_sac_code", "description", "taxability_status", "charge_mechanism", "schedule_iii_para", "non_gst_reason", "effective_from", "igst_rate", "cess_rate", "act_name", "section_no", "notification_no", "schedule_sl_no", "circular_no", "evidence_date"].forEach(k => {
        const el = root.querySelector(`[data-f="${k}"]`);
        if (el) state.draft[k] = el.value;
      });
      syncRateMath(state.draft);
    }

    root.addEventListener("input", ev => {
      if (ev.target.matches("[data-grs-search]")) { state.search = ev.target.value; paintGrid(); return; }
      if (ev.target.matches('[data-f="hsn_sac_code"]')) {
        state.draft.hsn_sac_code = ev.target.value;
        queryHsn(ev.target.value);
        return;
      }
      if (ev.target.matches('[data-f="igst_rate"]')) {
        state.draft.igst_rate = ev.target.value;
        syncRateMath(state.draft);
        root.querySelector('[data-f="cgst_rate"]').value = state.draft.cgst_rate;
        root.querySelector('[data-f="sgst_rate"]').value = state.draft.sgst_rate;
        return;
      }
      if (ev.target.matches("[data-f]")) {
        state.draft[ev.target.dataset.f] = ev.target.value;
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches("[data-grs-supply-flt]")) { state.supplyFilter = ev.target.value; paintGrid(); return; }
      if (ev.target.matches("[data-grs-status-flt]")) { state.statusFilter = ev.target.value; paintGrid(); return; }
      if (ev.target.matches('[data-f="taxability_status"]') || ev.target.matches('[data-f="supply_type"]')) {
        readDraftFromInputs();
        paintForm();
        if (ev.target.matches('[data-f="supply_type"]') && state.draft.hsn_sac_code) queryHsn(state.draft.hsn_sac_code);
        return;
      }
      if (ev.target.matches("[data-grs-all]")) {
        const vis = filteredRows();
        if (ev.target.checked) vis.forEach(r => state.selected.add(Number(r.id)));
        else vis.forEach(r => state.selected.delete(Number(r.id)));
        paintGrid();
        paintDeleteBox();
        return;
      }
      if (ev.target.matches("[data-grs-chk]")) {
        const idNum = Number(ev.target.dataset.grsChk);
        if (ev.target.checked) state.selected.add(idNum);
        else state.selected.delete(idNum);
        paintGrid();
        paintDeleteBox();
        return;
      }
      if (ev.target.matches("[data-grs-file]")) {
        const f = ev.target.files?.[0];
        ev.target.value = "";
        if (!f) return;
        (async () => {
          try {
            setSt("Validating Excel file…");
            const base64 = await fileToBase64(f);
            const preview = await apiJson(`${API}/gst_service_item/import.xlsx`, { mode: "preview", base64 }, "POST");
            state.pendingImport = { base64, preview };
            paintImportBox();
            setSt(`Preview ready: ${preview.summary.valid} valid, ${preview.summary.invalid} invalid.`, preview.summary.invalid ? "warn" : "success");
          } catch (e) { setSt(e.message, "error"); }
        })();
      }
    });

    root.addEventListener("focusin", ev => {
      if (ev.target.matches('[data-f="hsn_sac_code"]')) queryHsn(ev.target.value || "");
    });

    root.addEventListener("click", async ev => {
      if (!ev.target.closest('[data-f="hsn_sac_code"]') && !ev.target.closest("[data-grs-hsn-dd]")) {
        state.hsnOpen = false; paintHsnDropdown();
      }
      const pick = ev.target.closest("[data-hsn-pick]");
      if (pick) {
        const item = state.hsnResults[Number(pick.dataset.hsnPick)];
        if (item) {
          readDraftFromInputs();
          state.draft.supply_type = item.type || state.draft.supply_type;
          state.draft.hsn_sac_code = item.code;
          state.draft.description = item.description;
          if (!state.draft.classification_name) state.draft.classification_name = item.description.slice(0, 60);
          if (state.draft.taxability_status === "TAXABLE" && Number.isFinite(item.defaultRate) && item.defaultRate > 0) {
            state.draft.igst_rate = String(item.defaultRate);
          }
          state.hsnOpen = false;
          paintHsnDropdown();
          paintForm();
        }
        return;
      }
      if (ev.target.closest("[data-grs-back]")) { opts.onBack?.(); return; }
      if (ev.target.closest("[data-grs-refresh]")) { await load(); return; }
      if (ev.target.closest("[data-grs-clear]")) {
        state.editingId = null; state.editingCode = ""; state.draft = emptyDraft(); paintForm(); setSt("Entry cleared."); return;
      }
      if (ev.target.closest("[data-grs-save]")) {
        try {
          readDraftFromInputs();
          const err = validateDraft(state.draft);
          if (err) throw new Error(err);
          const payload = {
            ...state.draft,
            effective_from: toIso(state.draft.effective_from),
            evidence_date: state.draft.evidence_date ? toIso(state.draft.evidence_date) : ""
          };
          if (state.editingId) {
            const res = await apiJson(`${API}/gst_service_item/${state.editingId}`, payload, "PATCH");
            state.editingId = null; state.editingCode = ""; state.draft = emptyDraft();
            await load();
            setSt(res.message || "Updated.", "success");
          } else {
            const res = await apiJson(`${API}/gst_service_item`, payload, "POST");
            state.draft = emptyDraft();
            await load();
            setSt(res.message || "Saved.", "success");
          }
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      const edBtn = ev.target.closest("[data-grs-edit]");
      if (edBtn) {
        const rec = state.rows.find(x => Number(x.id) === Number(edBtn.dataset.grsEdit));
        if (rec) {
          state.editingId = Number(rec.id); state.editingCode = rec.record_code;
          state.draft = {
            supply_type: rec.supply_type, internal_code: rec.internal_code || "",
            classification_name: rec.classification_name, tax_type: rec.tax_type || "",
            hsn_sac_code: rec.hsn_sac_code || "", description: rec.description || "",
            taxability_status: rec.taxability_status || "TAXABLE",
            charge_mechanism: rec.charge_mechanism || (rec.taxability_status === "TAXABLE" ? "FCM" : "NA"),
            schedule_iii_para: rec.schedule_iii_para || "",
            non_gst_reason: rec.non_gst_reason || "",
            effective_from: toIso(rec.effective_from) || todayIso(),
            igst_rate: String(rec.igst_rate ?? 0), cgst_rate: String(rec.cgst_rate ?? 0),
            sgst_rate: String(rec.sgst_rate ?? 0), cess_rate: String(rec.cess_rate ?? 0),
            act_name: rec.act_name || "CGST Act, 2017",
            section_no: rec.section_no || "",
            notification_no: rec.notification_no || "",
            schedule_sl_no: rec.schedule_sl_no || "",
            circular_no: rec.circular_no || "",
            evidence_date: toIso(rec.evidence_date) || ""
          };
          paintForm();
          setSt(`Editing ${rec.record_code}. Modify values above and click Update Row.`);
        }
        return;
      }
      const revBtn = ev.target.closest("[data-grs-revise]");
      if (revBtn) {
        const rec = state.rows.find(x => Number(x.id) === Number(revBtn.dataset.grsRevise));
        if (rec) {
          state.editingId = null; state.editingCode = "";
          state.draft = {
            supply_type: rec.supply_type, internal_code: rec.internal_code || "",
            classification_name: rec.classification_name, tax_type: rec.tax_type || "",
            hsn_sac_code: rec.hsn_sac_code || "", description: rec.description || "",
            taxability_status: rec.taxability_status || "TAXABLE",
            charge_mechanism: rec.charge_mechanism || (rec.taxability_status === "TAXABLE" ? "FCM" : "NA"),
            schedule_iii_para: rec.schedule_iii_para || "",
            non_gst_reason: rec.non_gst_reason || "",
            effective_from: todayIso(),
            igst_rate: String(rec.igst_rate ?? 0), cgst_rate: String(rec.cgst_rate ?? 0),
            sgst_rate: String(rec.sgst_rate ?? 0), cess_rate: String(rec.cess_rate ?? 0),
            act_name: rec.act_name || "CGST Act, 2017",
            section_no: rec.section_no || "",
            notification_no: "",
            schedule_sl_no: rec.schedule_sl_no || "",
            circular_no: "",
            evidence_date: todayIso()
          };
          paintForm();
          setSt(`New effective-date rate prepared for HSN/SAC ${rec.hsn_sac_code || rec.classification_name}. Set Applicable From, Notification No., and rate, then Save Row.`);
        }
        return;
      }
      const clBtn = ev.target.closest("[data-grs-clone]");
      if (clBtn) {
        try {
          const res = await apiJson(`${API}/gst_service_item/${clBtn.dataset.grsClone}/clone`, {}, "POST");
          await load();
          setSt(res.message || "Cloned.", "success");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-tpl]")) {
        try { await downloadXlsx(`${API}/gst_service_item/template.xlsx`, undefined, "GST-Rate-Classification-Template.xlsx"); setSt("Template downloaded.", "success"); }
        catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-exp]")) {
        try { await downloadXlsx(`${API}/gst_service_item/export.xlsx`, { ids: Array.from(state.selected) }, "GST-Rate-Classification-Export.xlsx"); setSt("Export downloaded.", "success"); }
        catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-del]")) {
        if (!state.selected.size) { setSt("Select one or more rows first.", "warn"); return; }
        state.confirmDelete = true;
        paintDeleteBox();
        return;
      }
      if (ev.target.closest("[data-grs-del-no]")) { state.confirmDelete = false; paintDeleteBox(); return; }
      if (ev.target.closest("[data-grs-del-yes]")) {
        try {
          const ids = Array.from(state.selected).map(Number).filter(n => Number.isFinite(n) && n > 0);
          const res = await apiJson(`${API}/gst_service_item/bulk-delete`, { ids }, "POST");
          state.confirmDelete = false;
          await load();
          setSt(res.message, res.deletedCount > 0 ? "success" : "warn");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-imp-cancel]")) { state.pendingImport = null; paintImportBox(); return; }
      if (ev.target.closest("[data-grs-imp-commit]")) {
        try {
          const { base64 } = state.pendingImport;
          const res = await apiJson(`${API}/gst_service_item/import.xlsx`, { mode: "commit", base64 }, "POST");
          state.pendingImport = null; paintImportBox();
          await load();
          setSt(res.message, "success");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-grs-lk-btn]")) {
        const hsn = root.querySelector("[data-grs-lk-hsn]").value.trim();
        const dt = toIso(root.querySelector("[data-grs-lk-date]").value) || todayIso();
        if (!hsn) { lkOut.hidden = true; return; }
        try {
          const d = await apiJson(`${API}/gst-rate-lookup?hsn=${encodeURIComponent(hsn)}&date=${encodeURIComponent(dt)}`);
          lkOut.hidden = false;
          if (!d.found) {
            lkOut.style.background = "#fef2f2"; lkOut.style.borderColor = "#fca5a5"; lkOut.style.color = "#991b1b";
            lkOut.textContent = `No rate found for HSN/SAC "${hsn}" on or before ${fmtDisplayDate(dt)}.`;
          } else {
            const x = d.rate;
            lkOut.style.background = "#ecfdf3"; lkOut.style.borderColor = "#86efac"; lkOut.style.color = "#14532d";
            lkOut.innerHTML = `<b>Effective Rate on ${esc(fmtDisplayDate(x.as_of_date))}</b> for <b>${esc(x.hsn_sac_code)}</b> (${esc(x.classification_name)}): <b>${esc(x.taxability_status)}</b> [${esc(x.charge_mechanism || "NA")}] · IGST <b>${fmtRate(x.igst_rate)}%</b> (CGST ${fmtRate(x.cgst_rate)}% + SGST ${fmtRate(x.sgst_rate)}%) · Active since <b>${esc(fmtDisplayDate(x.effective_from))}</b> · ${esc(x.act_name)} ${esc(x.section_no)} ${esc(x.notification_no || "")} (${x.history_count} record(s))`;
          }
        } catch (e) { setSt(e.message, "error"); }
      }
    });

    paintDatalists();
    paintForm();
    load();
  }

  // =========================================================================
  // 03 · MASTER -> TAX CLASSIFICATION (6-Folder Hub)
  // =========================================================================
  function renderTaxClassification(host, opts = {}) {
    if (!cid()) { host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company first.</p></section>'; return; }

    let activeFolder = opts.folder || opts.tab || "";

    function renderHub() {
      host.innerHTML = `
        <section class="gst-shell gst-xl-shell" data-tc-hub>
          <header class="gst-header gst-xl-header">
            <div>
              <div class="gst-kicker">03 MASTER · TAX CLASSIFICATION</div>
              <h2>Tax Classification <small>TCM-01</small></h2>
              <p>FY ${esc(fy())} · Organized compliance folders — GST Rate Classification &amp; Income Tax (TDS/TCS) active; other statutory folders reserved.</p>
            </div>
          </header>
          <div style="padding:22px 18px 18px;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:20px 14px;background:#f8fafc;">
            ${FOLDERS.map(f => `
              <button type="button" class="ef-mst-folder-tile ${f.ready ? "is-active" : "is-pending"}" data-tc-open="${f.key}" style="--folder-tone:${f.tone};">
                <span class="ef-mst-folder-ico" aria-hidden="true">
                  <svg viewBox="0 0 24 20" fill="${f.ready ? f.tone : "#94a3b8"}"><path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h6l2 2.5H21.5A1.5 1.5 0 0 1 23 6v11.5a1.5 1.5 0 0 1-1.5 1.5h-19A1.5 1.5 0 0 1 1 17.5z"/></svg>
                </span>
                <span class="ef-mst-folder-meta">
                  <span class="ef-mst-folder-badge ${f.ready ? "is-ready" : "is-muted"}">${f.badge}</span>
                  <strong>${esc(f.title)}</strong>
                  <small>${esc(f.sub)}</small>
                </span>
              </button>
            `).join("")}
          </div>
        </section>
      `;
      host.querySelectorAll("[data-tc-open]").forEach(btn => {
        btn.addEventListener("click", () => {
          activeFolder = btn.dataset.tcOpen;
          renderView();
        });
      });
    }

    function renderView() {
      if (!activeFolder) { renderHub(); return; }
      if (activeFolder === "gst") {
        renderGstRateSheet(host, { onBack: () => { activeFolder = ""; renderHub(); } });
        return;
      }
      if (activeFolder === "income_tax") {
        host.innerHTML = `
          <div style="display:flex;flex-direction:column;height:100%;">
            <div style="padding:8px 14px;background:#f8fafc;border-bottom:1px solid #cbd5e1;display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:12.5px;color:#0f2942;">TAX CLASSIFICATION → INCOME TAX CLASSIFICATION (TAX-01)</strong>
              <button type="button" class="gst-btn" data-tc-back style="padding:4px 10px;font-size:11.5px;">← All Folders</button>
            </div>
            <div data-tc-it-mount></div>
          </div>`;
        host.querySelector("[data-tc-back]").onclick = () => { activeFolder = ""; renderHub(); };
        const mount = host.querySelector("[data-tc-it-mount]");
        if (window.erpTaxMaster?.render) window.erpTaxMaster.render(mount);
        else mount.innerHTML = `<p style="padding:18px;color:#b42318;">TDS &amp; TCS Master (TAX-01) is unavailable.</p>`;
        return;
      }
      const f = FOLDERS.find(x => x.key === activeFolder) || FOLDERS[0];
      host.innerHTML = `
        <section class="gst-shell">
          <header class="gst-header">
            <div>
              <div class="gst-kicker">03 MASTER · TAX CLASSIFICATION</div>
              <h2>${esc(f.title)} <small>FOLDER RESERVED</small></h2>
              <p>${esc(f.sub)}</p>
            </div>
            <div class="gst-header-actions">
              <button type="button" class="gst-btn" data-tc-back>← All Folders</button>
            </div>
          </header>
          <div style="padding:40px 24px;text-align:center;color:#475569;font-size:13px;">
            This folder is created and ready. Form fields are not finalized yet — share the required fields when ready to activate it.
          </div>
        </section>`;
      host.querySelector("[data-tc-back]").onclick = () => { activeFolder = ""; renderHub(); };
    }

    renderView();
  }

  // =========================================================================
  // 06 · TAX & REGULATORY -> GST TRANSACTION DISPLAY REGISTER (GST-REG)
  // =========================================================================
  function renderGstDisplayRegister(host) {
    if (!cid()) { host.innerHTML = '<section class="gst-shell"><p class="gst-status error">Select an active company first.</p></section>'; return; }
    const uid = "greg_" + Math.random().toString(36).slice(2, 8);
    host.innerHTML = "";
    const idOf = makeIdFn(uid);

    let direction = "";
    let search = "";
    let rows = [];
    let counts = { total: 0, outward: 0, inward: 0, pending: 0 };

    host.innerHTML = `
      <section class="gst-shell" data-gstreg-root>
        <header class="gst-header">
          <div>
            <div class="gst-kicker">06 TAX &amp; REGULATORY · GST</div>
            <h2>GST Transaction Display Register <small>GST-REG</small></h2>
            <p>FY ${esc(fy())} · Live unified view of Outward &amp; Inward GST voucher transactions</p>
          </div>
          <div class="gst-header-actions">
            <button type="button" class="gst-btn" data-reg-refresh>↻ Refresh</button>
          </div>
        </header>
        <div class="gst-status" data-reg-status role="status" aria-live="polite"></div>
        <div class="gst-xl-body">
          <div class="gst-metrics gst-xl-metrics">
            <div><b data-rk="total">0</b><span>Total GST Transactions</span></div>
            <div><b data-rk="outward">0</b><span>Outward (Sales)</span></div>
            <div><b data-rk="inward">0</b><span>Inward (Purchase)</span></div>
            <div><b data-rk="pending">0</b><span>Pending Check</span></div>
          </div>
          <div class="gst-xl-toolbar">
            <div class="gst-xl-tl">
              <select id="${idOf("gst_reg_direction")}" name="gst_reg_direction" aria-label="Filter GST transactions by direction" class="gst-xl-filter" data-reg-dir>
                <option value="">All Directions (Outward + Inward)</option>
                <option value="OUTWARD">Outward Only (Sales)</option>
                <option value="INWARD">Inward Only (Purchase)</option>
              </select>
              <input type="search" id="${idOf("gst_reg_search")}" name="gst_reg_search" aria-label="Search GST transactions" class="gst-xl-search" data-reg-q placeholder="Filter voucher, HSN/SAC, GSTIN, ledger…">
            </div>
          </div>
          <div class="gst-xl-gridwrap">
            <table class="gst-xl-table">
              <thead>
                <tr>
                  <th>#</th><th>Date</th><th>Voucher No</th><th>Direction</th><th>Ledger</th><th>GSTIN</th>
                  <th>HSN / SAC</th><th class="gst-num">Taxable (₹)</th>
                  <th class="gst-num">CGST</th><th class="gst-num">SGST</th><th class="gst-num">IGST</th>
                  <th>RCM</th><th>ITC</th><th>Check Status</th>
                </tr>
              </thead>
              <tbody data-reg-body></tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    const root = host.querySelector("[data-gstreg-root]");
    const stEl = root.querySelector("[data-reg-status]");
    const bodyEl = root.querySelector("[data-reg-body]");
    const setSt = (m, k = "") => { stEl.textContent = m; stEl.className = "gst-status" + (k ? ` ${k}` : ""); };

    function paint() {
      root.querySelector("[data-rk='total']").textContent = counts.total;
      root.querySelector("[data-rk='outward']").textContent = counts.outward;
      root.querySelector("[data-rk='inward']").textContent = counts.inward;
      root.querySelector("[data-rk='pending']").textContent = counts.pending;
      const q = search.trim().toLowerCase();
      const flt = rows.filter(r => !q || JSON.stringify(r).toLowerCase().includes(q));
      bodyEl.innerHTML = flt.map((r, i) => `
        <tr>
          <td class="gst-xl-rownum">${i + 1}</td>
          <td>${esc(fmtDisplayDate(r.transaction_date))}</td>
          <td class="gst-code">${esc(r.voucher_no || "—")}</td>
          <td>${r.voucher_type === "SALES" ? "OUTWARD" : "INWARD"}</td>
          <td>${esc(r.ledger_name || r.gl_code || "—")}</td>
          <td class="gst-code">${esc(r.counterparty_gstin || "UNREG")}</td>
          <td class="gst-code">${esc(r.hsn_sac_code || "—")}</td>
          <td class="gst-num">${fmtMoney(r.taxable_value)}</td>
          <td class="gst-num">${fmtMoney(r.cgst_amount)}</td>
          <td class="gst-num">${fmtMoney(r.sgst_amount)}</td>
          <td class="gst-num">${fmtMoney(r.igst_amount)}</td>
          <td>${esc(r.rcm_status || "NO")}</td>
          <td>${esc(r.itc_eligibility || "—")}</td>
          <td>
            <select id="${idOf(`gst_reg_st_${r.id}`)}" name="gst_reg_st_${r.id}" aria-label="Check status for voucher ${esc(r.voucher_no || r.id)}" class="gst-xl-filter" style="padding:3px 6px;font-size:11.5px;" data-reg-st="${r.id}">
              ${optsHtml(["PENDING", "MATCHED", "MISMATCH", "HOLD", "REVERSED"], r.reconciliation_status || "PENDING")}
            </select>
          </td>
        </tr>
      `).join("") || `<tr><td colspan="14" class="gst-xl-empty">No GST transactions posted yet. Post a Purchase or Sales Voucher from Finance to see it here.</td></tr>`;
    }

    async function load() {
      try {
        setSt("Loading GST Display Register…");
        const d = await apiJson(`${API}/gst-register${direction ? `?direction=${direction}` : ""}`);
        rows = d.rows || [];
        counts = d.counts || { total: rows.length, outward: 0, inward: 0, pending: 0 };
        setSt(`${counts.total} GST transaction(s) loaded.`, "success");
        paint();
      } catch (e) { setSt(e.message, "error"); }
    }

    root.addEventListener("click", ev => { if (ev.target.closest("[data-reg-refresh]")) load(); });
    root.addEventListener("change", async ev => {
      if (ev.target.matches("[data-reg-dir]")) { direction = ev.target.value; await load(); }
      if (ev.target.matches("[data-reg-st]")) {
        const idNum = ev.target.dataset.regSt;
        try {
          await apiJson(`${API}/gst-register/${idNum}/status`, { reconciliation_status: ev.target.value }, "POST");
          const row = rows.find(x => String(x.id) === String(idNum));
          if (row) row.reconciliation_status = ev.target.value;
          setSt(`Updated transaction #${idNum} status → ${ev.target.value}.`, "success");
        } catch (e) { setSt(e.message, "error"); }
      }
    });
    root.addEventListener("input", ev => { if (ev.target.matches("[data-reg-q]")) { search = ev.target.value; paint(); } });
    load();
  }

  // Expose unified API & replace legacy GST-001 entry cleanly so no duplicate GST form exists.
  window.erpTaxClassification = { render: renderTaxClassification, renderGstRateSheet };
  window.erpTaxComplianceMaster = { render: renderTaxClassification };
  window.erpGstDisplayRegister = { render: renderGstDisplayRegister };
  window.erpGstMaster = { render: (host) => renderGstRateSheet(host, {}) };
})();
