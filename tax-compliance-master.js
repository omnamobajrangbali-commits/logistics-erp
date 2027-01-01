"use strict";
(() => {
  const API = "/api/tax-compliance";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";
  const todayIso = () => new Date().toISOString().slice(0, 10);

  // Strict ISO YYYY-MM-DD helper for storage/API/comparison
  const toIso = d => {
    const s = String(d ?? "").trim();
    if (!s) return "";
    const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mIso) {
      const y = Number(mIso[1]), m = Number(mIso[2]), day = Number(mIso[3]);
      const dt = new Date(Date.UTC(y, m - 1, day));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === day) {
        return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
      }
      return "";
    }
    const mDmy = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (mDmy) {
      const y = Number(mDmy[3]), m = Number(mDmy[2]), day = Number(mDmy[1]);
      const dt = new Date(Date.UTC(y, m - 1, day));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === day) {
        return `${mDmy[3]}-${mDmy[2]}-${mDmy[1]}`;
      }
    }
    return "";
  };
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

  // Fixed statutory enums (searchable-only — NOT addable)
  const SUPPLY_OPTIONS = [
    { value: "SERVICES", label: "SERVICES", sub: "SAC" },
    { value: "GOODS", label: "GOODS", sub: "HSN" }
  ];
  const TAXABILITY_OPTIONS = [
    { value: "TAXABLE", label: "TAXABLE", sub: "Standard GST" },
    { value: "EXEMPT", label: "EXEMPT", sub: "Sec 11 / Notif." },
    { value: "NIL_RATED", label: "NIL_RATED", sub: "0% Tariff" },
    { value: "NON_GST", label: "NON_GST", sub: "Sec 9(1)/9(2)" },
    { value: "NEITHER_SUPPLY", label: "NEITHER_SUPPLY", sub: "Schedule III" }
  ];
  const CHARGE_OPTIONS = [
    { value: "FCM", label: "FCM - Forward Charge (Supplier Pays)", sub: "FCM" },
    { value: "RCM", label: "RCM - Reverse Charge (Recipient Pays)", sub: "RCM" }
  ];
  const SCHEDULE_III_PARAS = [
    { value: "PARA_1", label: "Para 1 — Services by employee to employer in course of employment", sub: "Sch III" },
    { value: "PARA_2", label: "Para 2 — Services by any court or Tribunal", sub: "Sch III" },
    { value: "PARA_3", label: "Para 3 — Functions by MPs, MLAs, Panchayats & Constitutional posts", sub: "Sch III" },
    { value: "PARA_4", label: "Para 4 — Funeral, burial, crematorium or mortuary services", sub: "Sch III" },
    { value: "PARA_5", label: "Para 5 — Sale of land & completed building (subject to Sch II)", sub: "Sch III" },
    { value: "PARA_6", label: "Para 6 — Actionable claims (other than specified actionable claims)", sub: "Sch III" },
    { value: "PARA_7", label: "Para 7 — Non-taxable territory to non-taxable territory", sub: "Sch III" },
    { value: "PARA_8", label: "Para 8 — Warehoused goods before home consumption / high sea sales", sub: "Sch III" },
    { value: "PARA_9", label: "Para 9 — Co-insurance premium apportionment (by lead insurer)", sub: "Sch III" },
    { value: "PARA_10", label: "Para 10 — Insurer to reinsurer (ceding commission)", sub: "Sch III" }
  ];
  const NON_GST_REASONS = [
    { value: "SEC_9_1_ALCOHOLIC_LIQUOR", label: "Sec 9(1) Alcoholic Liquor for Human Consumption / ENA", sub: "Non-GST" },
    { value: "SEC_9_2_PETROLEUM_FIVE", label: "Sec 9(2) 5 Petroleum Products (Crude, Petrol, HSD, ATF, Natural Gas)", sub: "Non-GST" }
  ];

  const FOLDERS = [
    { key: "gst", title: "GST Classification", sub: "GST Rate Classification (F4 Entry / F5 Register)", ready: true, tone: "#0f766e", badge: "ACTIVE" },
    { key: "income_tax", title: "Income Tax Classification", sub: "TDS & TCS Master (TAX-01)", ready: true, tone: "#1d4ed8", badge: "ACTIVE" },
    { key: "com_act", title: "Com Act Classification", sub: "Companies Act — Form Pending", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "ptax", title: "PTAX Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "epfo", title: "EPFO Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" },
    { key: "esic", title: "ESIC Compliance Classification", sub: "Form not decided yet", ready: false, tone: "#64748b", badge: "PENDING" }
  ];

  // Persistent custom dropdown values per company so added items stay forever
  const customStoreKey = () => `raja_gst_custom_opts_${cid() || "default"}`;
  function loadCustomOpts() {
    try {
      const parsed = JSON.parse(localStorage.getItem(customStoreKey()) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch { return {}; }
  }
  function saveCustomOpt(fieldKey, val) {
    const clean = String(val || "").trim();
    if (!clean) return;
    const store = loadCustomOpts();
    const list = Array.isArray(store[fieldKey]) ? store[fieldKey] : [];
    if (!list.some(x => x.toLowerCase() === clean.toLowerCase())) {
      list.push(clean);
      list.sort((a, b) => a.localeCompare(b));
      store[fieldKey] = list.slice(0, 500);
      try { localStorage.setItem(customStoreKey(), JSON.stringify(store)); } catch { /* ignore quota */ }
    }
  }
  function mergeUniqueStrings(...arrays) {
    const seen = new Set();
    const out = [];
    for (const arr of arrays) {
      for (const item of (arr || [])) {
        const s = String(item || "").trim();
        if (!s) continue;
        const low = s.toLowerCase();
        if (seen.has(low)) continue;
        seen.add(low);
        out.push(s);
      }
    }
    return out.sort((a, b) => a.localeCompare(b));
  }

  async function apiJson(path, body, method) {
    const m = String(method || (body === undefined ? "GET" : "POST")).toUpperCase();
    const isGet = m === "GET" || m === "HEAD";
    const isPreview = !isGet && (String(body?.mode || "").toLowerCase() === "preview" || /preview|parse/i.test(String(path)));
    const isCommit = !isGet && !isPreview && (String(body?.mode || "").toLowerCase() === "commit" || /import|commit/i.test(String(path)));
    const timeoutMs = isCommit ? 120000 : (isPreview ? 45000 : 30000);
    const maxAttempts = isGet ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const h = { "x-company-id": cid(), "x-financial-year": fy() };
      const o = { method: m, credentials: "same-origin", cache: "no-store", headers: h };
      if (body !== undefined) { h["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      if (ctrl) o.signal = ctrl.signal;
      let r;
      try {
        r = await httpFetch(path, o);
      } catch (netErr) {
        if (timer) clearTimeout(timer);
        if (netErr?.name === "AbortError") {
          throw new Error(isCommit
            ? "Upload is still processing on the server. Wait 15 seconds and click Refresh on the Register before retrying to avoid duplicates."
            : `Request timed out after ${Math.round(timeoutMs / 1000)}s. Please retry.`);
        }
        throw new Error(netErr?.message || "Network error. Please retry.");
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (isGet && attempt < maxAttempts && (r.status === 502 || r.status === 503 || r.status === 504)) {
        await new Promise((res) => setTimeout(res, 800));
        continue;
      }
      const ct = String(r.headers.get("content-type") || "").toLowerCase();
      const isJson = ct.includes("application/json");
      const d = isJson ? await r.json().catch(() => ({})) : null;
      if (!isJson && (r.status === 502 || r.status === 503 || r.status === 504)) {
        throw new Error(`Server busy or restarting (HTTP ${r.status}). Please retry in a few seconds.`);
      }
      if (!r.ok || !d?.success) throw new Error(d?.message || d?.error || `HTTP ${r.status}`);
      return d;
    }
  }

  async function downloadXlsx(path, body, name) {
    const h = { "x-company-id": cid(), "x-financial-year": fy() };
    const o = { method: body !== undefined ? "POST" : "GET", credentials: "same-origin", cache: "no-store", headers: h };
    if (body !== undefined) { h["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
    const r = await httpFetch(path, o);
    const ct = String(r.headers.get("content-type") || "").toLowerCase();
    if (!r.ok || (/\.xlsx$/i.test(name || "") && (ct.includes("application/json") || ct.includes("text/html")))) {
      const e = ct.includes("application/json") ? await r.json().catch(() => ({})) : {};
      throw new Error(e.message || `Download failed (${r.status})`);
    }
    const blob = await r.blob();
    if (!blob || !blob.size) throw new Error("Downloaded Excel file is empty. Please retry.");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.rel = "noopener"; document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 10000);
  }

  function fileToBase64(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || ""));
      fr.onerror = () => rej(new Error("Could not read file."));
      fr.readAsDataURL(file);
    });
  }

  function optsHtml(list, cur) {
    return list.map(x => {
      const val = typeof x === "object" ? x.value : x;
      const lbl = typeof x === "object" ? x.label : x;
      return `<option value="${esc(val)}"${String(cur ?? "") === String(val) ? " selected" : ""}>${esc(lbl)}</option>`;
    }).join("");
  }

  function makeIdFn(fallbackPrefix) {
    const cache = {};
    return key => {
      if (cache[key]) return cache[key];
      cache[key] = document.getElementById(key) ? `${fallbackPrefix}_${key}` : key;
      return cache[key];
    };
  }

  // Recompute ACTIVE / UPCOMING / HISTORY strictly by ISO YYYY-MM-DD per (hsn_sac, mapping_code, charge_mechanism)
  function recomputeActiveStatuses(rows, asOfIso) {
    const cutoff = toIso(asOfIso) || todayIso();
    const groups = new Map();
    const copy = rows.map(r => {
      const effIso = toIso(r.effective_from);
      const statusRaw = String(r.taxability_status || "").trim().toUpperCase();
      const chargeRaw = String(r.charge_mechanism || "").trim().toUpperCase();
      const charge = chargeRaw || (statusRaw === "TAXABLE" ? "FCM" : "NA");
      const key = `${String(r.hsn_sac_code || "").trim().toUpperCase()}::${String(r.internal_code || r.classification_name || "").trim().toUpperCase()}::${charge}`;
      const item = { ...r, effective_from: effIso, evidence_date: toIso(r.evidence_date), rate_status: "HISTORY" };
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
      return item;
    });
    for (const list of groups.values()) {
      list.sort((a, b) => {
        if (b.effective_from !== a.effective_from) return b.effective_from.localeCompare(a.effective_from);
        return Number(b.id || 0) - Number(a.id || 0);
      });
      let activeSet = false;
      for (const item of list) {
        if (item.effective_from && item.effective_from > cutoff) {
          item.rate_status = "UPCOMING";
        } else if (!activeSet) {
          item.rate_status = "ACTIVE";
          activeSet = true;
        } else {
          item.rate_status = "HISTORY";
        }
      }
    }
    copy.sort((a, b) => {
      const ord = { ACTIVE: 0, UPCOMING: 1, HISTORY: 2 };
      const oa = ord[a.rate_status] ?? 9;
      const ob = ord[b.rate_status] ?? 9;
      if (oa !== ob) return oa - ob;
      if (b.effective_from !== a.effective_from) return b.effective_from.localeCompare(a.effective_from);
      return Number(b.id || 0) - Number(a.id || 0);
    });
    return copy;
  }

  const parseTagList = v => {
    const arr = Array.isArray(v) ? v : String(v ?? "").split(",");
    const seen = new Set();
    const out = [];
    for (const raw of arr) {
      const s = String(raw || "").trim();
      if (!s) continue;
      const k = s.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(s);
    }
    return out;
  };
  const HSN_RE = /^\d{2}(\d{2}(\d{2}(\d{2})?)?)?$/;

  function emptyDraft() {
    return {
      supply_type: "SERVICES",
      internal_code: "",
      applicable_tags: [],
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
      evidence_date: "",
      verification_status: "APPROVED"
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

  function validateStep(step, d) {
    if (step === 1) {
      if (!["SERVICES", "GOODS"].includes(d.supply_type)) return "Type of Supply must be SERVICES or GOODS.";
      if (!d.classification_name.trim()) return "Classification Name is required.";
      if (!d.tax_type.trim()) return "Tax Type is required.";
      const hsn = String(d.hsn_sac_code || "").trim();
      if (d.taxability_status !== "NEITHER_SUPPLY" && !hsn) return "HSN / SAC Code is required.";
      if (hsn && !HSN_RE.test(hsn)) return "HSN / SAC Code must be 2, 4, 6, or 8 digits.";
      return "";
    }
    if (step === 2) {
      if (!toIso(d.effective_from)) return "Applicable From date is required (ISO YYYY-MM-DD).";
      if (d.taxability_status === "TAXABLE" && !["FCM", "RCM"].includes(d.charge_mechanism)) {
        return "Charge Mechanism (FCM or RCM) is required for TAXABLE supplies.";
      }
      if (d.taxability_status === "NEITHER_SUPPLY" && !d.schedule_iii_para) {
        return "Schedule III Para (Para 1–10) is required for NEITHER_SUPPLY.";
      }
      if (d.taxability_status === "NON_GST" && !d.non_gst_reason) {
        return "Non-GST Reason is required for NON_GST.";
      }
      if (d.taxability_status === "TAXABLE") {
        const ig = Number(d.igst_rate);
        if (!Number.isFinite(ig) || ig < 0 || ig > 100) return "IGST % must be between 0 and 100.";
      }
      return "";
    }
    if (step === 3) {
      if (d.evidence_date && !toIso(d.evidence_date)) return "Source / Notif. Date must be valid (ISO YYYY-MM-DD).";
      if (["TAXABLE", "EXEMPT", "NIL_RATED"].includes(d.taxability_status)) {
        if (!d.notification_no.trim()) return `Notification No. is required for ${d.taxability_status}.`;
        if (!d.schedule_sl_no.trim()) return `Schedule & Sl. No. is required for ${d.taxability_status}.`;
      }
      return "";
    }
    return "";
  }

  function validateDraft(d, isDraftSave = false) {
    const s1 = validateStep(1, d);
    if (s1) return { step: 1, message: s1 };
    const s2 = validateStep(2, d);
    if (s2) return { step: 2, message: s2 };
    if (!isDraftSave) {
      const s3 = validateStep(3, d);
      if (s3) return { step: 3, message: s3 };
    } else if (d.evidence_date && !toIso(d.evidence_date)) {
      return { step: 3, message: "Source / Notif. Date must be valid (ISO YYYY-MM-DD)." };
    }
    return null;
  }

  function labelForOption(list, value) {
    const m = list.find(x => x.value === value);
    return m ? m.label : String(value || "");
  }

  // =========================================================================
  // GST RATE CLASSIFICATION — TALLY / ACCOUNTING ERP DUAL-VIEW WORKSPACE
  // View 1: [F4] Entry Form    View 2: [F5] Rate Register
  // =========================================================================
  function renderGstRateSheet(host, opts = {}) {
    if (!cid()) {
      host.innerHTML = '<section class="gtr-shell"><div class="gtr-status error">Select an active company first.</div></section>';
      return;
    }

    const uid = "gtr_" + Math.random().toString(36).slice(2, 8);
    host.innerHTML = "";
    const idOf = makeIdFn(uid);

    const state = {
      activeView: opts.view === "register" ? "register" : "entry",
      wizardStep: 1,
      rawRows: [],
      rows: [],
      activeCount: 0,
      suggestions: {
        mappingCodes: [], applicableTags: [], classificationNames: [], taxTypes: [], hsnCodes: [],
        descriptions: [], acts: [], sections: [], notifications: [], scheduleSlNos: [], circulars: []
      },
      customOpts: loadCustomOpts(),
      selected: new Set(),
      cursorId: null,
      editingId: null,
      editingCode: "",
      editingIsPreset: false,
      draft: emptyDraft(),
      tagSearch: "",
      search: "",
      supplyFilter: "",
      asOfDate: todayIso(),
      hsnResults: [],
      importModalOpen: false,
      importStatus: "DRAFT",
      importFileName: "",
      importBusy: false,
      pendingImport: null,
      confirmDelete: false,
      openCombo: null // { field, hi, opts }
    };

    const comboFieldHtml = ({ id, name, dataF, label, placeholder, reqClass = "", mono = false, wide = false }) => `
      <div class="gtr-field" data-wrap="${esc(dataF)}">
        <label for="${esc(idOf(id))}"${reqClass ? ` class="${reqClass}"` : ""}>${label}</label>
        <div class="gtr-combo-wrap" data-combo="${esc(dataF)}">
          <input type="text" id="${esc(idOf(id))}" name="${esc(name)}" data-combo-input="${esc(dataF)}" class="gtr-input${mono ? " gtr-input-mono" : ""}" placeholder="${esc(placeholder)}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false">
          <button type="button" class="gtr-combo-toggle" data-combo-toggle="${esc(dataF)}" tabindex="-1" aria-label="Show ${esc(label.replace(/\*/g, "").trim())} options">▾</button>
          <div class="gtr-combo-menu${wide ? " is-wide" : ""}" data-combo-menu="${esc(dataF)}" role="listbox" hidden></div>
        </div>
      </div>`;

    host.innerHTML = `
      <section class="gtr-shell" data-gtr-root tabindex="-1">
        <!-- SHARED DEEP NAVY TOP BAR -->
        <header class="gtr-topbar">
          <div class="gtr-topbar-left">
            <span class="gtr-brand">GST RATE CLASSIFICATION <span class="gtr-brand-sep">|</span> FY ${esc(fy())}</span>
            <span class="gtr-active-counter" data-gtr-active-counter>0 ACTIVE RECORDS</span>
          </div>
          <nav class="gtr-topbar-tabs" aria-label="GST Rate Classification views">
            ${opts.onBack ? `<button type="button" class="gtr-vtab" data-gtr-back>← Folders</button>` : ""}
            <button type="button" class="gtr-vtab is-active" data-gtr-tab="entry"><kbd>[F4]</kbd>Entry Form</button>
            <button type="button" class="gtr-vtab" data-gtr-tab="register"><kbd>[F5]</kbd>Rate Register</button>
          </nav>
        </header>

        <div class="gtr-status" data-gtr-status role="status" aria-live="polite"></div>

        <!-- VIEW 1: [F4] ENTRY FORM -->
        <div class="gtr-view" data-gtr-view="entry">
          <div class="gtr-form-sheet">
            <div class="gtr-form-meta">
              <div class="gtr-form-mode" data-gtr-form-mode>NEW RECORD</div>
              <div class="gtr-form-meta-actions">
                <button type="button" class="gtr-btn" data-gtr-clear title="Clear Form (Esc)">Clear Form</button>
                <button type="button" class="gtr-btn" data-gtr-clone-current hidden>Clone to Editable Copy</button>
                <button type="button" class="gtr-btn gtr-btn-primary" data-gtr-save title="Save Record (Ctrl+S)">Save Record</button>
              </div>
            </div>

            <div class="gtr-preset-note" data-gtr-preset-note hidden>
              <span><strong data-gtr-preset-code></strong> is a locked system preset (read-only). Click <b>Clone to Editable Copy</b> to create a custom copy you can edit or delete.</span>
              <button type="button" class="gtr-btn gtr-btn-primary" data-gtr-clone-current>Clone to Editable Copy</button>
            </div>

            <!-- STEPPER WIZARD BAR (Step 1 → 2 → 3) -->
            <div class="gtr-stepper" role="tablist" aria-label="GST Entry Wizard Steps">
              <button type="button" role="tab" class="gtr-step is-active" data-gtr-step-tab="1" aria-selected="true">
                <span class="gtr-step-num">1</span>
                <span class="gtr-step-txt"><strong>Item, Tags &amp; HSN</strong><small>Supply, mapping, tags &amp; HSN/SAC</small></span>
              </button>
              <button type="button" role="tab" class="gtr-step" data-gtr-step-tab="2" aria-selected="false">
                <span class="gtr-step-num">2</span>
                <span class="gtr-step-txt"><strong>Taxability, Charge &amp; Rates</strong><small>Taxability, FCM/RCM, dates &amp; %</small></span>
              </button>
              <button type="button" role="tab" class="gtr-step" data-gtr-step-tab="3" aria-selected="false">
                <span class="gtr-step-num">3</span>
                <span class="gtr-step-txt"><strong>Legal Source &amp; Save</strong><small>Act, notification &amp; schedule ref</small></span>
              </button>
            </div>

            <!-- STEP 1: ITEM, TAGS & HSN -->
            <div class="gtr-block" data-gtr-step-pane="1">
              <h3 class="gtr-block-title">Step 1 · Item, Tags &amp; HSN</h3>
              <div class="gtr-row gtr-row-2">
                ${comboFieldHtml({ id: "supply_type", name: "supply_type", dataF: "supply_type", label: "Type of Supply *", placeholder: "Select SERVICES or GOODS", reqClass: "is-req-emph" })}
                ${comboFieldHtml({ id: "mapping_code", name: "mapping_code", dataF: "internal_code", label: "Mapping Code", placeholder: "Search or create code (e.g. SRV-GTA-12)", mono: true })}
              </div>
              <div class="gtr-row gtr-row-2">
                ${comboFieldHtml({ id: "classification_name", name: "classification_name", dataF: "classification_name", label: "Classification Name *", placeholder: "Search or create classification name", reqClass: "is-req-emph" })}
                ${comboFieldHtml({ id: "tax_type", name: "tax_type", dataF: "tax_type", label: "Tax Type *", placeholder: "Search or create tax type", reqClass: "is-req-emph" })}
              </div>
              <div class="gtr-row gtr-row-2">
                ${comboFieldHtml({ id: "hsn_sac_code", name: "hsn_sac_code", dataF: "hsn_sac_code", label: "HSN / SAC Code *", placeholder: "Search CBIC catalog or create 2–8 digit code", reqClass: "is-req-emph", mono: true, wide: true })}
                ${comboFieldHtml({ id: "goods_description", name: "goods_description", dataF: "description", label: "Description", placeholder: "Auto-filled from HSN/SAC or add custom" })}
              </div>
              <div class="gtr-row gtr-row-1">
                <div class="gtr-field" data-wrap="applicable_tags">
                  <label for="${esc(idOf("applicable_tags"))}">Applicable Ledgers / Tags (Multi-Select &amp; Creatable)</label>
                  <div class="gtr-multi-wrap" data-gtr-multi-wrap>
                    <div class="gtr-chips" data-gtr-tag-chips></div>
                    <div class="gtr-combo-wrap" data-combo="applicable_tags">
                      <input type="text" id="${esc(idOf("applicable_tags"))}" name="applicable_tags" data-combo-input="applicable_tags" class="gtr-input" placeholder="Search ledger/tag or type to + Create new tag (saved as draft)..." autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false">
                      <button type="button" class="gtr-combo-toggle" data-combo-toggle="applicable_tags" tabindex="-1" aria-label="Show Applicable Ledgers or Tags options">▾</button>
                      <div class="gtr-combo-menu is-wide" data-combo-menu="applicable_tags" role="listbox" hidden></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- STEP 2: TAXABILITY, CHARGE & RATES -->
            <div class="gtr-block" data-gtr-step-pane="2" hidden>
              <h3 class="gtr-block-title">Step 2 · Taxability, Charge &amp; Rates</h3>
              <div class="gtr-row gtr-row-2">
                ${comboFieldHtml({ id: "taxability_status", name: "taxability_status", dataF: "taxability_status", label: "Taxability Status *", placeholder: "Select taxability status", reqClass: "is-req-emph" })}
                <div class="gtr-field">
                  <label for="${idOf("applicable_from")}" class="is-req-emph">Applicable From *</label>
                  <input type="date" id="${idOf("applicable_from")}" name="applicable_from" data-f="effective_from" class="gtr-input gtr-input-plain gtr-input-mono">
                  <span class="gtr-date-hint" data-hint-eff></span>
                </div>
              </div>
              <div class="gtr-row gtr-row-1" data-wrap-charge>
                ${comboFieldHtml({ id: "charge_mechanism", name: "charge_mechanism", dataF: "charge_mechanism", label: "Charge (FCM / RCM) *", placeholder: "Select Forward Charge (FCM) or Reverse Charge (RCM)", reqClass: "is-req-emph" })}
              </div>
              <div class="gtr-row gtr-row-1" data-wrap-sch3 hidden>
                ${comboFieldHtml({ id: "schedule_iii_para", name: "schedule_iii_para", dataF: "schedule_iii_para", label: "Schedule III Para *", placeholder: "Select Schedule III Para (Para 1 to Para 10)", reqClass: "is-req-emph" })}
              </div>
              <div class="gtr-row gtr-row-1" data-wrap-nongst hidden>
                ${comboFieldHtml({ id: "non_gst_reason", name: "non_gst_reason", dataF: "non_gst_reason", label: "Non-GST Reason *", placeholder: "Select Sec 9(1) Liquor/ENA or Sec 9(2) Petroleum", reqClass: "is-req-emph" })}
              </div>
              <div class="gtr-row gtr-row-4">
                <div class="gtr-field">
                  <label for="${idOf("igst_percent")}">IGST %</label>
                  <input type="number" step="0.01" min="0" max="100" id="${idOf("igst_percent")}" name="igst_percent" data-f="igst_rate" class="gtr-input gtr-input-plain gtr-input-num">
                </div>
                <div class="gtr-field">
                  <label for="${idOf("cgst_percent")}">CGST % (Auto)</label>
                  <input type="text" id="${idOf("cgst_percent")}" name="cgst_percent" data-f="cgst_rate" readonly class="gtr-input gtr-input-plain gtr-input-num">
                </div>
                <div class="gtr-field">
                  <label for="${idOf("sgst_percent")}">SGST % (Auto)</label>
                  <input type="text" id="${idOf("sgst_percent")}" name="sgst_percent" data-f="sgst_rate" readonly class="gtr-input gtr-input-plain gtr-input-num">
                </div>
                <div class="gtr-field">
                  <label for="${idOf("cess_percent")}">CESS %</label>
                  <input type="number" step="0.01" min="0" max="400" id="${idOf("cess_percent")}" name="cess_percent" data-f="cess_rate" class="gtr-input gtr-input-plain gtr-input-num">
                </div>
              </div>
            </div>

            <!-- STEP 3: LEGAL SOURCE & AUDIT -->
            <div class="gtr-block" data-gtr-step-pane="3" hidden>
              <h3 class="gtr-block-title">Step 3 · Legal Source &amp; Audit</h3>
              <div class="gtr-row gtr-row-2">
                ${comboFieldHtml({ id: "act_name", name: "act_name", dataF: "act_name", label: "Act", placeholder: "CGST Act, 2017" })}
                ${comboFieldHtml({ id: "section_no", name: "section_no", dataF: "section_no", label: "Section", placeholder: "e.g. Sec 9(1) or Sec 7(2)" })}
              </div>
              <div class="gtr-row gtr-row-2">
                ${comboFieldHtml({ id: "notification_no", name: "notification_no", dataF: "notification_no", label: "Notification No. *", placeholder: "e.g. 11/2017-CT(R)", reqClass: "is-req-emph" })}
                ${comboFieldHtml({ id: "schedule_sl_no", name: "schedule_sl_no", dataF: "schedule_sl_no", label: "Schedule &amp; Sl. No. *", placeholder: "e.g. Heading 9965 Sl. 9(iii)", reqClass: "is-req-emph" })}
              </div>
              <div class="gtr-row gtr-row-2">
                <div class="gtr-field">
                  <label for="${idOf("source_date")}">Source / Notif. Date</label>
                  <input type="date" id="${idOf("source_date")}" name="source_date" data-f="evidence_date" class="gtr-input gtr-input-plain gtr-input-mono">
                  <span class="gtr-date-hint" data-hint-src></span>
                </div>
                ${comboFieldHtml({ id: "circular_no", name: "circular_no", dataF: "circular_no", label: "Circular No. (Opt.)", placeholder: "e.g. 177/09/2022-TRU" })}
              </div>
            </div>

            <!-- WIZARD BACK / NEXT / SAVE BAR -->
            <div class="gtr-step-nav">
              <span class="gtr-step-hint" data-gtr-step-hint>Step 1 of 3</span>
              <div class="gtr-step-nav-right">
                <button type="button" class="gtr-btn" data-gtr-step-prev hidden>← Back</button>
                <button type="button" class="gtr-btn gtr-btn-primary" data-gtr-step-next>Next Step →</button>
                <button type="button" class="gtr-btn gtr-btn-draft" data-gtr-save-draft hidden>Save as Draft</button>
                <button type="button" class="gtr-btn gtr-btn-primary" data-gtr-save-final hidden title="Save Record (Ctrl+S)">Save Record</button>
              </div>
            </div>
          </div>
        </div>

        <!-- VIEW 2: [F5] RATE REGISTER -->
        <div class="gtr-view" data-gtr-view="register" hidden>
          <div class="gtr-reg-filters">
            <div class="gtr-reg-filter-left">
              <div class="gtr-reg-inline-field">
                <label for="${idOf("filter_search")}">Search</label>
                <input type="search" id="${idOf("filter_search")}" name="filter_search" aria-label="Search HSN, code, or keyword" data-gtr-search class="gtr-input gtr-input-plain" style="width:240px;font-size:12.5px;" placeholder="Search HSN, code, keyword...">
              </div>
              <div class="gtr-reg-inline-field">
                <label for="${idOf("filter_supply")}">Supply</label>
                <select id="${idOf("filter_supply")}" name="filter_supply" aria-label="Filter by supply type" data-gtr-supply-flt class="gtr-input gtr-input-plain" style="width:130px;font-size:12.5px;">
                  <option value="">All Supply</option>
                  <option value="SERVICES">SERVICES</option>
                  <option value="GOODS">GOODS</option>
                </select>
              </div>
              <div class="gtr-reg-inline-field">
                <label for="${idOf("filter_effective_date")}">Effective As Of</label>
                <div class="gtr-reg-date-wrap">
                  <input type="date" id="${idOf("filter_effective_date")}" name="filter_effective_date" aria-label="Effective date to evaluate active GST rates" data-gtr-asof value="${esc(state.asOfDate)}" class="gtr-input gtr-input-plain gtr-input-mono" style="width:140px;font-size:12px;">
                  <span class="gtr-date-hint" data-gtr-asof-disp>${esc(fmtDisplayDate(state.asOfDate))}</span>
                </div>
              </div>
            </div>

            <div class="gtr-reg-filter-right">
              <button type="button" class="gtr-btn erp-refresh-circle-btn" data-gtr-refresh><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
              <button type="button" class="gtr-btn" data-gtr-tpl>↓ Download Template</button>
              <button type="button" class="gtr-btn gtr-btn-primary" data-gtr-imp-open>↑ Upload Excel</button>
              <button type="button" class="gtr-btn" data-gtr-exp>↓ Export Data</button>
              <button type="button" class="gtr-btn gtr-btn-danger" data-gtr-del>Delete (<span data-gtr-sel-count>0</span>)</button>
            </div>
          </div>

          <div class="gtr-reg-strip is-del" data-gtr-del-box hidden></div>

          <div class="gtr-table-wrap">
            <table class="gtr-table">
              <thead>
                <tr>
                  <th class="is-chk"><input type="checkbox" id="${idOf("select_all_rows")}" name="select_all_rows" data-gtr-all aria-label="Select all visible rows"></th>
                  <th>ID</th>
                  <th>Supply</th>
                  <th>HSN/SAC</th>
                  <th>Classification</th>
                  <th>Taxability</th>
                  <th>Charge</th>
                  <th class="is-num">IGST %</th>
                  <th class="is-num">CGST %</th>
                  <th class="is-num">SGST %</th>
                  <th>From</th>
                  <th>Notification</th>
                  <th>Workflow</th>
                  <th>Rate State</th>
                </tr>
              </thead>
              <tbody data-gtr-tbody></tbody>
            </table>
          </div>
        </div>

        <!-- DRAG-AND-DROP EXCEL UPLOAD MODAL -->
        <div class="gtr-modal-bg" data-gtr-imp-modal hidden role="dialog" aria-modal="true" aria-labelledby="${idOf("imp_modal_title")}">
          <div class="gtr-modal">
            <header class="gtr-modal-head">
              <h4 id="${idOf("imp_modal_title")}">Upload Excel · GST Rate Classification</h4>
              <button type="button" class="gtr-modal-close" data-gtr-imp-close aria-label="Close Upload Excel modal">×</button>
            </header>
            <div class="gtr-modal-body" data-gtr-imp-body></div>
            <footer class="gtr-modal-foot" data-gtr-imp-foot></footer>
          </div>
        </div>

        <!-- SHARED FIXED BOTTOM SHORTCUT STRIP -->
        <footer class="gtr-footer">
          <div class="gtr-shortcuts" data-gtr-shortcuts></div>
          <span class="gtr-footer-right" data-gtr-footer-meta>FY ${esc(fy())}</span>
        </footer>
      </section>
    `;

    const root = host.querySelector("[data-gtr-root]");
    const stEl = root.querySelector("[data-gtr-status]");
    const setSt = (m, k = "") => { stEl.textContent = m; stEl.className = "gtr-status" + (k ? ` ${k}` : ""); };
    const impModal = root.querySelector("[data-gtr-imp-modal]");
    const delBox = root.querySelector("[data-gtr-del-box]");

    // Field configuration: fixed (searchable only) vs addable (searchable + persistent custom add)
    const FIELD_CONFIG = {
      supply_type: { fixed: true, options: () => SUPPLY_OPTIONS },
      taxability_status: { fixed: true, options: () => TAXABILITY_OPTIONS },
      charge_mechanism: { fixed: true, options: () => CHARGE_OPTIONS },
      schedule_iii_para: { fixed: true, options: () => SCHEDULE_III_PARAS },
      non_gst_reason: { fixed: true, options: () => NON_GST_REASONS },
      internal_code: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.mappingCodes, state.customOpts.internal_code).map(v => ({ value: v, label: v }))
      },
      applicable_tags: {
        fixed: false,
        isMulti: true,
        options: () => mergeUniqueStrings(state.suggestions.applicableTags, state.customOpts.applicable_tags).map(v => ({ value: v, label: v }))
      },
      classification_name: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.classificationNames, state.customOpts.classification_name).map(v => ({ value: v, label: v }))
      },
      tax_type: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.taxTypes, state.customOpts.tax_type).map(v => ({ value: v, label: v }))
      },
      description: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.descriptions, state.customOpts.description).map(v => ({ value: v, label: v }))
      },
      act_name: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.acts, state.customOpts.act_name).map(v => ({ value: v, label: v }))
      },
      section_no: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.sections, state.customOpts.section_no).map(v => ({ value: v, label: v }))
      },
      notification_no: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.notifications, state.customOpts.notification_no).map(v => ({ value: v, label: v }))
      },
      schedule_sl_no: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.scheduleSlNos, state.customOpts.schedule_sl_no).map(v => ({ value: v, label: v }))
      },
      circular_no: {
        fixed: false,
        options: () => mergeUniqueStrings(state.suggestions.circulars, state.customOpts.circular_no).map(v => ({ value: v, label: v }))
      },
      hsn_sac_code: {
        fixed: false,
        isHsn: true,
        options: () => {
          const fromResults = (state.hsnResults || []).map(it => ({
            value: it.code,
            label: `${it.code} — ${it.description}`,
            sub: `${it.type} · ${fmtRate(it.defaultRate)}%`,
            raw: it
          }));
          const fromCustom = mergeUniqueStrings(state.suggestions.hsnCodes, state.customOpts.hsn_sac_code).map(v => ({ value: v, label: v, sub: "SAVED" }));
          const seen = new Set();
          return [...fromResults, ...fromCustom].filter(o => {
            const k = o.value.toLowerCase();
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        }
      }
    };

    const SUGGESTION_KEY_MAP = {
      internal_code: "mappingCodes",
      applicable_tags: "applicableTags",
      classification_name: "classificationNames",
      tax_type: "taxTypes",
      hsn_sac_code: "hsnCodes",
      description: "descriptions",
      act_name: "acts",
      section_no: "sections",
      notification_no: "notifications",
      schedule_sl_no: "scheduleSlNos",
      circular_no: "circulars"
    };

    async function saveDraftOption(fieldKey, rawVal) {
      const clean = String(rawVal || "").trim();
      if (!clean) return;
      saveCustomOpt(fieldKey, clean);
      state.customOpts = loadCustomOpts();
      const sKey = SUGGESTION_KEY_MAP[fieldKey];
      if (sKey) {
        state.suggestions[sKey] = mergeUniqueStrings(state.suggestions[sKey], [clean]);
      }
      try {
        await apiJson(`${API}/draft-value`, { field_key: fieldKey, field_value: clean }, "POST");
      } catch (e) {
        setSt(`Saved "${clean}" locally (server sync warning: ${e.message}).`, "warn");
      }
    }

    function displayValueForCombo(field) {
      const cfg = FIELD_CONFIG[field];
      if (cfg?.isMulti) return state.tagSearch;
      const val = state.draft[field] ?? "";
      if (cfg?.fixed) return labelForOption(cfg.options(), val);
      return String(val);
    }

    function paintShortcuts() {
      const sc = root.querySelector("[data-gtr-shortcuts]");
      if (state.activeView === "entry") {
        sc.innerHTML = `
          <button type="button" class="gtr-sc-btn" data-sc="save" title="Save Record (Ctrl+S)"><kbd>Ctrl+S</kbd>Save</button>
          <span class="gtr-sc-sep">|</span>
          <button type="button" class="gtr-sc-btn" data-sc="clear" title="Clear Form (Esc)"><kbd>Esc</kbd>Clear</button>
          <span class="gtr-sc-sep">|</span>
          <button type="button" class="gtr-sc-btn" data-sc="register" title="Open Rate Register (F5)"><kbd>F5</kbd>Register</button>
          <span class="gtr-sc-sep">|</span>
          <button type="button" class="gtr-sc-btn" data-sc="step1" title="Wizard Step 1 (Alt+1)"><kbd>Alt+1</kbd>Step 1</button>
          <button type="button" class="gtr-sc-btn" data-sc="step2" title="Wizard Step 2 (Alt+2)"><kbd>Alt+2</kbd>Step 2</button>
          <button type="button" class="gtr-sc-btn" data-sc="step3" title="Wizard Step 3 (Alt+3)"><kbd>Alt+3</kbd>Step 3</button>
        `;
      } else {
        sc.innerHTML = `
          <button type="button" class="gtr-sc-btn" data-sc="edit" title="Edit Selection (Enter)"><kbd>Enter</kbd>Edit</button>
          <span class="gtr-sc-sep">|</span>
          <button type="button" class="gtr-sc-btn" data-sc="new" title="Entry Form (F4)"><kbd>F4</kbd>Entry</button>
          <span class="gtr-sc-sep">|</span>
          <button type="button" class="gtr-sc-btn" data-sc="export" title="Export Excel (Alt+E)"><kbd>Alt+E</kbd>Export</button>
          <span class="gtr-sc-sep">|</span>
          <button type="button" class="gtr-sc-btn" data-sc="import" title="Upload Excel (Alt+I)"><kbd>Alt+I</kbd>Import</button>
        `;
      }
      root.querySelector("[data-gtr-footer-meta]").textContent = `${state.rows.length} TOTAL · ${state.activeCount} ACTIVE AS OF ${fmtDisplayDate(state.asOfDate)}`;
    }

    function switchView(next) {
      state.activeView = next === "register" ? "register" : "entry";
      closeAllCombos();
      root.querySelectorAll("[data-gtr-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.gtrTab === state.activeView));
      root.querySelector('[data-gtr-view="entry"]').hidden = state.activeView !== "entry";
      root.querySelector('[data-gtr-view="register"]').hidden = state.activeView !== "register";
      paintShortcuts();
      if (state.activeView === "entry") {
        const first = root.querySelector('[data-combo-input="supply_type"]');
        if (first) setTimeout(() => first.focus(), 0);
      } else {
        paintRegister();
        const searchEl = root.querySelector("[data-gtr-search]");
        if (searchEl) setTimeout(() => searchEl.focus(), 0);
      }
    }

    function closeAllCombos() {
      state.openCombo = null;
      root.querySelectorAll("[data-combo-menu]").forEach(m => { m.hidden = true; });
      root.querySelectorAll("[data-combo-input]").forEach(i => i.setAttribute("aria-expanded", "false"));
    }

    function openCombo(field, queryText = null) {
      const cfg = FIELD_CONFIG[field];
      if (!cfg) return;
      const input = root.querySelector(`[data-combo-input="${field}"]`);
      const menu = root.querySelector(`[data-combo-menu="${field}"]`);
      if (!input || !menu || input.disabled) return;

      closeAllCombos();
      const rawList = cfg.options();
      const q = (queryText === null ? "" : String(queryText)).trim();
      const qLow = q.toLowerCase();

      const filtered = qLow
        ? rawList.filter(o => o.value.toLowerCase().includes(qLow) || o.label.toLowerCase().includes(qLow))
        : rawList;

      const selectedTagSet = cfg.isMulti
        ? new Set((state.draft.applicable_tags || []).map(t => t.toLowerCase()))
        : null;
      const visibleList = selectedTagSet
        ? filtered.filter(o => !selectedTagSet.has(o.value.toLowerCase()))
        : filtered;

      const exactMatch = q && (
        rawList.some(o => o.value.toLowerCase() === qLow || o.label.toLowerCase() === qLow) ||
        (selectedTagSet && selectedTagSet.has(qLow))
      );
      const opts = visibleList.slice(0, 60).map(o => ({ kind: "pick", ...o }));
      if (!cfg.fixed && q && !exactMatch) {
        opts.push({ kind: "add", value: q, label: `+ Create "${q}"`, sub: "DRAFT DB" });
      }

      state.openCombo = { field, hi: opts.length ? 0 : -1, opts };
      input.setAttribute("aria-expanded", "true");
      menu.hidden = false;
      paintOpenComboMenu();
    }

    function paintOpenComboMenu() {
      if (!state.openCombo) return;
      const { field, hi, opts } = state.openCombo;
      const menu = root.querySelector(`[data-combo-menu="${field}"]`);
      if (!menu) return;
      if (!opts.length) {
        menu.innerHTML = `<div class="gtr-combo-empty">No matching options.</div>`;
        return;
      }
      menu.innerHTML = opts.map((o, idx) => `
        <button type="button" role="option" aria-selected="${idx === hi}" class="gtr-combo-opt${o.kind === "add" ? " gtr-combo-add" : ""}${idx === hi ? " is-hi" : ""}" data-combo-opt="${idx}">
          <span>${esc(o.label)}</span>
          ${o.sub ? `<span class="gtr-combo-sub">${esc(o.sub)}</span>` : ""}
        </button>
      `).join("");
      const activeEl = menu.querySelector(".is-hi");
      if (activeEl) activeEl.scrollIntoView({ block: "nearest" });
    }

    function paintTagChips() {
      const box = root.querySelector("[data-gtr-tag-chips]");
      const wrap = root.querySelector("[data-gtr-multi-wrap]");
      if (wrap) wrap.classList.toggle("is-disabled", Boolean(state.editingIsPreset));
      if (!box) return;
      const tags = Array.isArray(state.draft.applicable_tags) ? state.draft.applicable_tags : [];
      box.innerHTML = tags.map((t, idx) => `
        <span class="gtr-chip">${esc(t)}${state.editingIsPreset ? "" : `<button type="button" class="gtr-chip-x" data-gtr-tag-rm="${idx}" aria-label="Remove tag ${esc(t)}">×</button>`}</span>
      `).join("");
    }

    function commitComboSelection(field, opt) {
      const cfg = FIELD_CONFIG[field];
      if (!cfg || !opt) return;
      if (cfg.isMulti) {
        const val = String(opt.value || "").trim();
        if (!val) return;
        if (!Array.isArray(state.draft.applicable_tags)) state.draft.applicable_tags = [];
        if (!state.draft.applicable_tags.some(t => t.toLowerCase() === val.toLowerCase())) {
          state.draft.applicable_tags.push(val);
        }
        state.tagSearch = "";
        if (opt.kind === "add") {
          saveDraftOption("applicable_tags", val);
          setSt(`Created draft option "${val}" in database and added to tags.`, "success");
        }
        closeAllCombos();
        paintForm();
        const inp = root.querySelector('[data-combo-input="applicable_tags"]');
        if (inp) inp.focus();
        return;
      }
      if (opt.kind === "add" && !cfg.fixed) {
        saveDraftOption(field, opt.value);
        setSt(`Created draft option "${opt.value}" in database for ${field.replace(/_/g, " ")}.`, "success");
      }
      state.draft[field] = opt.value;
      if (cfg.isHsn && opt.raw) {
        if (opt.raw.type) state.draft.supply_type = opt.raw.type;
        if (opt.raw.description) state.draft.description = opt.raw.description;
        if (!state.draft.classification_name && opt.raw.description) {
          state.draft.classification_name = opt.raw.description.slice(0, 60);
        }
        if (state.draft.taxability_status === "TAXABLE" && Number.isFinite(opt.raw.defaultRate) && opt.raw.defaultRate > 0) {
          state.draft.igst_rate = String(opt.raw.defaultRate);
        }
      }
      closeAllCombos();
      paintForm();
    }

    let hsnTimer = null;
    function queryHsn(q) {
      clearTimeout(hsnTimer);
      hsnTimer = setTimeout(async () => {
        try {
          const d = await apiJson(`${API}/hsn-lookup?q=${encodeURIComponent(q)}&supply_type=${encodeURIComponent(state.draft.supply_type)}`);
          state.hsnResults = d.items || [];
          if (state.openCombo?.field === "hsn_sac_code") openCombo("hsn_sac_code", q);
        } catch {
          state.hsnResults = [];
        }
      }, 140);
    }

    function paintForm() {
      const d = state.draft;
      syncRateMath(d);

      const isTaxable = d.taxability_status === "TAXABLE";
      const isSch3 = d.taxability_status === "NEITHER_SUPPLY";
      const isNonGst = d.taxability_status === "NON_GST";
      const needsNotif = ["TAXABLE", "EXEMPT", "NIL_RATED"].includes(d.taxability_status);
      const locked = state.editingIsPreset;

      root.querySelector("[data-wrap-charge]").hidden = !isTaxable;
      root.querySelector('[data-wrap-sch3]').hidden = !isSch3;
      root.querySelector('[data-wrap-nongst]').hidden = !isNonGst;

      const notifLbl = root.querySelector(`label[for="${idOf("notification_no")}"]`);
      const schedLbl = root.querySelector(`label[for="${idOf("schedule_sl_no")}"]`);
      if (notifLbl) notifLbl.textContent = needsNotif ? "NOTIFICATION NO. *" : "NOTIFICATION NO. (OPT.)";
      if (schedLbl) schedLbl.textContent = needsNotif ? "SCHEDULE & SL. NO. *" : "SCHEDULE & SL. NO. (OPT.)";

      Object.keys(FIELD_CONFIG).forEach(f => {
        const inp = root.querySelector(`[data-combo-input="${f}"]`);
        const tgl = root.querySelector(`[data-combo-toggle="${f}"]`);
        if (inp) {
          inp.value = displayValueForCombo(f);
          inp.disabled = locked;
        }
        if (tgl) tgl.disabled = locked;
      });

      ["effective_from", "igst_rate", "cgst_rate", "sgst_rate", "cess_rate", "evidence_date"].forEach(k => {
        const el = root.querySelector(`[data-f="${k}"]`);
        if (!el) return;
        const nextVal = String(d[k] ?? "");
        if (el.value !== nextVal) el.value = nextVal;
        if (k === "igst_rate" || k === "cess_rate") el.disabled = locked || !isTaxable;
        else if (k === "cgst_rate" || k === "sgst_rate") el.disabled = locked;
        else el.disabled = locked;
      });

      root.querySelector("[data-hint-eff]").textContent = d.effective_from ? `Display: ${fmtDisplayDate(d.effective_from)} (stored ISO: ${toIso(d.effective_from)})` : "";
      root.querySelector("[data-hint-src]").textContent = d.evidence_date ? `Display: ${fmtDisplayDate(d.evidence_date)}` : "Optional ISO date";

      paintTagChips();
      paintWizard();

      const modeEl = root.querySelector("[data-gtr-form-mode]");
      const presetNote = root.querySelector("[data-gtr-preset-note]");
      const saveBtn = root.querySelector("[data-gtr-save]");
      const cloneBtns = root.querySelectorAll("[data-gtr-clone-current]");

      if (state.editingId && locked) {
        modeEl.textContent = `VIEWING PRESET · ${state.editingCode} (READ-ONLY)`;
        presetNote.hidden = false;
        root.querySelector("[data-gtr-preset-code]").textContent = state.editingCode;
        saveBtn.hidden = true;
        cloneBtns.forEach(b => { b.hidden = false; });
      } else if (state.editingId) {
        const wf = String(state.draft.verification_status || "APPROVED").toUpperCase();
        modeEl.textContent = `EDITING · ${state.editingCode} (${wf})`;
        presetNote.hidden = true;
        saveBtn.hidden = false;
        saveBtn.textContent = "Update Record";
        saveBtn.title = "Update Record (Ctrl+S)";
        cloneBtns.forEach(b => { b.hidden = true; });
      } else {
        modeEl.textContent = "NEW RECORD";
        presetNote.hidden = true;
        saveBtn.hidden = false;
        saveBtn.textContent = "Save Record";
        saveBtn.title = "Save Record (Ctrl+S)";
        cloneBtns.forEach(b => { b.hidden = true; });
      }
    }

    function paintWizard() {
      const s = state.wizardStep;
      const locked = state.editingIsPreset;
      root.querySelectorAll("[data-gtr-step-pane]").forEach(p => {
        p.hidden = Number(p.dataset.gtrStepPane) !== s;
      });
      root.querySelectorAll("[data-gtr-step-tab]").forEach(b => {
        const n = Number(b.dataset.gtrStepTab);
        const active = n === s;
        const done = n < s;
        b.classList.toggle("is-active", active);
        b.classList.toggle("is-done", done);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
      root.querySelector("[data-gtr-step-hint]").textContent = `Step ${s} of 3`;
      root.querySelector("[data-gtr-step-prev]").hidden = s <= 1;
      root.querySelector("[data-gtr-step-next]").hidden = s >= 3;
      root.querySelector("[data-gtr-save-draft]").hidden = locked || s < 3;
      root.querySelector("[data-gtr-save-final]").hidden = locked || s < 3;
      const finalBtn = root.querySelector("[data-gtr-save-final]");
      if (finalBtn) {
        finalBtn.textContent = state.editingId ? "Update Record" : "Save Record";
        finalBtn.title = state.editingId ? "Update Record (Ctrl+S)" : "Save Record (Ctrl+S)";
      }
    }

    function goToStep(nextStep, validateCurrent = false) {
      const target = Math.max(1, Math.min(3, Number(nextStep) || 1));
      if (validateCurrent && target > state.wizardStep && !state.editingIsPreset) {
        syncInputsToDraft();
        const err = validateStep(state.wizardStep, state.draft);
        if (err) { setSt(err, "error"); return; }
      }
      closeAllCombos();
      state.wizardStep = target;
      paintWizard();
    }

    function filteredRows() {
      const q = state.search.trim().toLowerCase();
      return state.rows.filter(r => {
        if (state.supplyFilter && r.supply_type !== state.supplyFilter) return false;
        if (!q) return true;
        return [
          r.record_code, r.supply_type, r.internal_code, r.classification_name,
          r.tax_type, r.hsn_sac_code, r.description, r.taxability_status,
          r.charge_mechanism, r.notification_no, r.section_no, r.schedule_sl_no
        ].some(v => String(v || "").toLowerCase().includes(q));
      });
    }

    function paintRegister() {
      const rows = filteredRows();
      root.querySelector("[data-gtr-active-counter]").textContent = `${state.activeCount} ACTIVE RECORDS`;
      root.querySelector("[data-gtr-sel-count]").textContent = state.selected.size;
      root.querySelector("[data-gtr-asof-disp]").textContent = fmtDisplayDate(state.asOfDate) || "";

      const allBox = root.querySelector("[data-gtr-all]");
      allBox.checked = rows.length > 0 && rows.every(r => state.selected.has(Number(r.id)));

      if (rows.length && !rows.some(r => Number(r.id) === state.cursorId)) {
        state.cursorId = Number(rows[0].id);
      }

      root.querySelector("[data-gtr-tbody]").innerHTML = rows.map(r => {
        const rid = Number(r.id);
        const chkId = idOf(`select_row_${rid}`);
        const isChecked = state.selected.has(rid);
        const isCursor = rid === state.cursorId;
        const chargeTxt = r.taxability_status === "TAXABLE" ? (r.charge_mechanism || "FCM") : "—";
        const statusTxt = String(r.taxability_status || "—").toUpperCase();
        const notifTxt = r.notification_no || (r.schedule_iii_para ? `Sch III ${r.schedule_iii_para.replace("PARA_", "Para ")}` : (r.non_gst_reason === "SEC_9_2_PETROLEUM_FIVE" ? "Sec 9(2)" : (r.non_gst_reason === "SEC_9_1_ALCOHOLIC_LIQUOR" ? "Sec 9(1)" : "—")));
        const wfRaw = String(r.verification_status || "APPROVED").toUpperCase();
        const wfCls = wfRaw === "DRAFT" ? "gtr-wf-draft" : (wfRaw === "PENDING_REVIEW" ? "gtr-wf-pending" : (wfRaw === "REJECTED" ? "gtr-wf-rejected" : "gtr-wf-approved"));
        return `
          <tr data-gtr-row="${rid}" class="${r.rate_status === "HISTORY" ? "is-history " : ""}${isChecked ? "is-checked " : ""}${isCursor ? "is-cursor" : ""}">
            <td class="is-chk">
              <input type="checkbox" id="${esc(chkId)}" name="select_row_${rid}" aria-label="Select row ${esc(r.record_code)}" data-gtr-chk="${rid}"${isChecked ? " checked" : ""}>
            </td>
            <td class="gtr-mono"><strong>${esc(r.record_code)}</strong>${r.is_system_preset ? `<span class="gtr-lock-mark" title="Locked system preset">LOCK</span>` : ""}</td>
            <td>${esc(r.supply_type || "—")}</td>
            <td class="gtr-mono">${esc(r.hsn_sac_code || "—")}</td>
            <td class="gtr-cell-name" title="${esc(r.classification_name)}">${esc(r.classification_name || "—")}</td>
            <td class="gtr-mono">${esc(statusTxt)}</td>
            <td class="gtr-mono">${esc(chargeTxt)}</td>
            <td class="is-num">${fmtRate(r.igst_rate)}</td>
            <td class="is-num">${fmtRate(r.cgst_rate)}</td>
            <td class="is-num">${fmtRate(r.sgst_rate)}</td>
            <td class="gtr-mono">${esc(toIso(r.effective_from) || "—")}</td>
            <td title="${esc(notifTxt)}">${esc(notifTxt)}</td>
            <td class="gtr-mono ${wfCls}">${esc(wfRaw)}</td>
            <td class="gtr-mono">${esc(r.rate_status || "—")}</td>
          </tr>
        `;
      }).join("") || `<tr><td colspan="14" class="gtr-empty">No matching GST rate records. Press F4 to add a new record or click Upload Excel.</td></tr>`;

      paintShortcuts();
      paintDeleteStrip();
    }

    function paintDeleteStrip() {
      if (!state.confirmDelete || !state.selected.size) {
        delBox.hidden = true;
        return;
      }
      const chosen = state.rows.filter(r => state.selected.has(Number(r.id)));
      const custom = chosen.filter(r => !r.is_system_preset);
      const presets = chosen.filter(r => r.is_system_preset);
      delBox.hidden = false;
      if (!custom.length) {
        delBox.innerHTML = `
          <span><strong>${presets.length}</strong> selected row(s) are locked system presets (${esc(presets.map(p => p.record_code).slice(0, 4).join(", "))}${presets.length > 4 ? "…" : ""}) and cannot be deleted. Select a row and press <b>Enter</b> → <b>Clone to Editable Copy</b> to customize.</span>
          <div style="display:flex;gap:6px;">
            <button type="button" class="gtr-btn" data-gtr-del-no>Close</button>
          </div>`;
        return;
      }
      delBox.innerHTML = `
        <span>Delete <strong>${custom.length}</strong> custom record(s)?${presets.length ? ` (${presets.length} locked preset(s) will be skipped.)` : ""}</span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="gtr-btn" data-gtr-del-no>Cancel</button>
          <button type="button" class="gtr-btn gtr-btn-danger" data-gtr-del-yes>Confirm Delete (${custom.length})</button>
        </div>`;
    }

    function paintImportModal() {
      impModal.hidden = !state.importModalOpen;
      if (!state.importModalOpen) return;
      const body = impModal.querySelector("[data-gtr-imp-body]");
      const foot = impModal.querySelector("[data-gtr-imp-foot]");
      const p = state.pendingImport?.preview || null;
      const invalidRows = p?.invalidRows || [];
      const validCount = p?.summary?.valid || 0;
      const invalidCount = p?.summary?.invalid || 0;
      const totalCount = p?.summary?.total ?? (validCount + invalidCount);
      const stId = idOf("upload_import_status");
      const fileId = idOf("upload_excel_file");

      body.innerHTML = `
        <div class="gtr-modal-row">
          <div>
            <label for="${esc(stId)}">Import Rows As</label>
            <select id="${esc(stId)}" name="upload_import_status" data-gtr-imp-status class="gtr-input gtr-input-plain" style="width:200px;font-size:12.5px;">
              <option value="DRAFT"${state.importStatus === "DRAFT" ? " selected" : ""}>DRAFT (Recommended)</option>
              <option value="APPROVED"${state.importStatus === "APPROVED" ? " selected" : ""}>APPROVED</option>
            </select>
          </div>
          <button type="button" class="gtr-btn" data-gtr-tpl>↓ Download Template (.xlsx)</button>
        </div>

        <label for="${esc(fileId)}" class="gtr-dropzone" data-gtr-dropzone>
          <strong>${state.importBusy ? "Validating Excel file…" : (state.importFileName ? esc(state.importFileName) : "Drag & Drop .xlsx File Here (or Click to Browse)")}</strong>
          <span>Use the 2-sheet Template (Instructions + GST_Master_Upload). Validates mandatory fields, HSN/SAC format, dates &amp; IGST = CGST + SGST.</span>
          <input type="file" id="${esc(fileId)}" name="upload_excel_file" data-gtr-file accept=".xlsx" hidden>
        </label>

        ${p ? `
          <div class="gtr-imp-summary">
            <div class="gtr-imp-card"><b>${totalCount}</b><span>Total Rows</span></div>
            <div class="gtr-imp-card is-valid"><b>${validCount}</b><span>Valid (Ready)</span></div>
            <div class="gtr-imp-card is-err"><b>${invalidCount}</b><span>Errors Found</span></div>
          </div>
          ${invalidRows.length ? `
            <div class="gtr-err-wrap">
              <table class="gtr-err-table">
                <thead>
                  <tr><th>Row #</th><th>HSN / SAC</th><th>Classification</th><th>Validation Error</th></tr>
                </thead>
                <tbody>
                  ${invalidRows.map(er => `
                    <tr>
                      <td class="gtr-mono">${esc(er.rowNum)}</td>
                      <td class="gtr-mono">${esc(er.hsn || "—")}</td>
                      <td>${esc(er.name || "—")}</td>
                      <td class="is-err-msg">${esc(er.reason)}</td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          ` : `<div style="font-size:12.5px;color:#164e2e;font-weight:600;">All ${validCount} row(s) passed validation and are ready to import as ${esc(state.importStatus)}.</div>`}
        ` : ""}
      `;

      foot.innerHTML = `
        <div>
          ${invalidRows.length ? `<button type="button" class="gtr-btn" data-gtr-imp-err-dl>↓ Download Error Report (.xlsx)</button>` : ""}
        </div>
        <div class="gtr-modal-foot-right">
          <button type="button" class="gtr-btn" data-gtr-imp-close>Cancel</button>
          ${validCount > 0 ? `<button type="button" class="gtr-btn gtr-btn-primary" data-gtr-imp-commit>Import Valid Rows (${validCount}) as ${esc(state.importStatus)}</button>` : ""}
        </div>
      `;
    }

    async function handleExcelFile(f) {
      if (!f) return;
      state.importFileName = f.name;
      state.importBusy = true;
      paintImportModal();
      try {
        const base64 = await fileToBase64(f);
        const preview = await apiJson(`${API}/gst_service_item/import.xlsx`, {
          mode: "preview",
          base64,
          importStatus: state.importStatus
        }, "POST");
        state.pendingImport = { base64, preview };
        setSt(`Excel preview ready: ${preview.summary.valid} valid, ${preview.summary.invalid} error(s).`, preview.summary.invalid ? "warn" : "success");
      } catch (e) {
        state.pendingImport = null;
        setSt(e.message, "error");
      } finally {
        state.importBusy = false;
        paintImportModal();
      }
    }

    function applyAsOf() {
      state.rows = recomputeActiveStatuses(state.rawRows, state.asOfDate);
      state.activeCount = state.rows.filter(r => r.rate_status === "ACTIVE").length;
      root.querySelector("[data-gtr-active-counter]").textContent = `${state.activeCount} ACTIVE RECORDS`;
      if (state.activeView === "register") paintRegister();
      else paintShortcuts();
    }

    async function load() {
      try {
        setSt("Loading GST Rate Classification…");
        const d = await apiJson(`${API}/gst_service_item?as_of=${encodeURIComponent(state.asOfDate)}`);
        state.rawRows = (d.rows || []).map(r => ({
          ...r,
          id: Number(r.id),
          effective_from: toIso(r.effective_from),
          evidence_date: toIso(r.evidence_date)
        }));
        if (d.suggestions) state.suggestions = d.suggestions;
        state.selected.clear();
        state.confirmDelete = false;
        applyAsOf();
        paintForm();
        setSt(`${state.rawRows.length} record(s) loaded (${state.activeCount} active as of ${fmtDisplayDate(state.asOfDate)}).`, "success");
      } catch (e) { setSt(e.message, "error"); }
    }

    function clearForm() {
      state.editingId = null;
      state.editingCode = "";
      state.editingIsPreset = false;
      state.wizardStep = 1;
      state.tagSearch = "";
      state.draft = emptyDraft();
      closeAllCombos();
      paintForm();
      setSt("Form cleared — ready for new GST rate entry.");
    }

    function loadRowIntoEntry(rec) {
      if (!rec) return;
      state.editingId = Number(rec.id);
      state.editingCode = rec.record_code;
      state.editingIsPreset = Boolean(rec.is_system_preset);
      state.wizardStep = 1;
      state.tagSearch = "";
      state.draft = {
        supply_type: rec.supply_type || "SERVICES",
        internal_code: rec.internal_code || "",
        applicable_tags: parseTagList(rec.applicable_tags),
        classification_name: rec.classification_name || "",
        tax_type: rec.tax_type || "",
        hsn_sac_code: rec.hsn_sac_code || "",
        description: rec.description || "",
        taxability_status: rec.taxability_status || "TAXABLE",
        charge_mechanism: rec.charge_mechanism || (rec.taxability_status === "TAXABLE" ? "FCM" : "NA"),
        schedule_iii_para: rec.schedule_iii_para || "",
        non_gst_reason: rec.non_gst_reason || "",
        effective_from: toIso(rec.effective_from) || todayIso(),
        igst_rate: String(rec.igst_rate ?? 0),
        cgst_rate: String(rec.cgst_rate ?? 0),
        sgst_rate: String(rec.sgst_rate ?? 0),
        cess_rate: String(rec.cess_rate ?? 0),
        act_name: rec.act_name || "CGST Act, 2017",
        section_no: rec.section_no || "",
        notification_no: rec.notification_no || "",
        schedule_sl_no: rec.schedule_sl_no || "",
        circular_no: rec.circular_no || "",
        evidence_date: toIso(rec.evidence_date) || "",
        verification_status: String(rec.verification_status || "APPROVED").toUpperCase()
      };
      paintForm();
      switchView("entry");
      setSt(rec.is_system_preset
        ? `Viewing locked preset ${rec.record_code}. Click "Clone to Editable Copy" to edit or delete.`
        : `Editing ${rec.record_code}. Press Ctrl+S to save changes.`);
    }

    async function cloneCurrentPreset() {
      if (!state.editingId) return;
      try {
        const res = await apiJson(`${API}/gst_service_item/${state.editingId}/clone`, {}, "POST");
        await load();
        const cloned = state.rows.find(x => Number(x.id) === Number(res.record?.id));
        if (cloned) loadRowIntoEntry(cloned);
        setSt(res.message || "Cloned to editable copy.", "success");
      } catch (e) { setSt(e.message, "error"); }
    }

    function syncInputsToDraft() {
      ["effective_from", "igst_rate", "cess_rate", "evidence_date"].forEach(k => {
        const el = root.querySelector(`[data-f="${k}"]`);
        if (el) state.draft[k] = el.value;
      });
      Object.keys(FIELD_CONFIG).forEach(f => {
        const cfg = FIELD_CONFIG[f];
        if (cfg.fixed || cfg.isMulti) return;
        const inp = root.querySelector(`[data-combo-input="${f}"]`);
        if (inp) {
          const val = inp.value.trim();
          state.draft[f] = val;
        }
      });
      syncRateMath(state.draft);
    }

    async function saveForm(targetStatus = "APPROVED") {
      if (state.editingIsPreset) {
        setSt("Locked system presets cannot be modified. Click Clone to Editable Copy first.", "warn");
        return;
      }
      syncInputsToDraft();
      const isDraftSave = targetStatus === "DRAFT";
      const errObj = validateDraft(state.draft, isDraftSave);
      if (errObj) {
        if (state.wizardStep !== errObj.step) {
          state.wizardStep = errObj.step;
          paintWizard();
        }
        setSt(errObj.message, "error");
        return;
      }
      // Persist any newly typed creatable options into DB as draft values
      const persistJobs = [];
      Object.keys(FIELD_CONFIG).forEach(f => {
        const cfg = FIELD_CONFIG[f];
        if (cfg.fixed || cfg.isMulti) return;
        const val = String(state.draft[f] || "").trim();
        if (val) persistJobs.push(saveDraftOption(f, val));
      });
      if (persistJobs.length) await Promise.allSettled(persistJobs);

      try {
        const payload = {
          ...state.draft,
          applicable_tags: Array.isArray(state.draft.applicable_tags) ? state.draft.applicable_tags.join(", ") : "",
          verification_status: isDraftSave ? "DRAFT" : "APPROVED",
          effective_from: toIso(state.draft.effective_from),
          evidence_date: state.draft.evidence_date ? toIso(state.draft.evidence_date) : ""
        };
        if (state.editingId) {
          const res = await apiJson(`${API}/gst_service_item/${state.editingId}`, payload, "PATCH");
          clearForm();
          await load();
          setSt(res.message || `Record updated (${payload.verification_status}).`, "success");
        } else {
          const res = await apiJson(`${API}/gst_service_item`, payload, "POST");
          clearForm();
          await load();
          setSt(res.message || `Record saved as ${payload.verification_status}.`, "success");
        }
      } catch (e) { setSt(e.message, "error"); }
    }

    async function exportExcel() {
      try {
        await downloadXlsx(`${API}/gst_service_item/export.xlsx`, { ids: Array.from(state.selected) }, "GST-Rate-Classification-Export.xlsx");
        setSt("Excel export downloaded.", "success");
      } catch (e) { setSt(e.message, "error"); }
    }

    // Combobox interactions
    root.addEventListener("focusin", ev => {
      const inp = ev.target.closest("[data-combo-input]");
      if (inp && !inp.disabled) {
        const f = inp.dataset.comboInput;
        if (f === "hsn_sac_code") queryHsn(inp.value || "");
        openCombo(f, "");
      }
    });

    root.addEventListener("focusout", ev => {
      const inp = ev.target.closest("[data-combo-input]");
      if (!inp) return;
      const f = inp.dataset.comboInput;
      setTimeout(() => {
        if (!root.isConnected) return;
        const active = document.activeElement;
        if (active && active.closest(`[data-combo="${f}"]`)) return;
        if (state.openCombo?.field === f) closeAllCombos();
        if (FIELD_CONFIG[f]?.fixed) {
          inp.value = displayValueForCombo(f);
        }
      }, 150);
    });

    root.addEventListener("input", ev => {
      const inp = ev.target.closest("[data-combo-input]");
      if (inp) {
        const f = inp.dataset.comboInput;
        const cfg = FIELD_CONFIG[f];
        if (cfg.isMulti) state.tagSearch = inp.value;
        else if (!cfg.fixed) state.draft[f] = inp.value;
        if (f === "hsn_sac_code") queryHsn(inp.value);
        openCombo(f, inp.value);
        return;
      }
      if (ev.target.matches("[data-gtr-search]")) { state.search = ev.target.value; paintRegister(); return; }
      if (ev.target.matches('[data-f="igst_rate"]')) {
        state.draft.igst_rate = ev.target.value;
        syncRateMath(state.draft);
        root.querySelector('[data-f="cgst_rate"]').value = state.draft.cgst_rate;
        root.querySelector('[data-f="sgst_rate"]').value = state.draft.sgst_rate;
        return;
      }
      if (ev.target.matches("[data-f]")) {
        state.draft[ev.target.dataset.f] = ev.target.value;
        if (ev.target.dataset.f === "effective_from") {
          root.querySelector("[data-hint-eff]").textContent = ev.target.value ? `Display: ${fmtDisplayDate(ev.target.value)} (stored ISO: ${toIso(ev.target.value)})` : "";
        }
        if (ev.target.dataset.f === "evidence_date") {
          root.querySelector("[data-hint-src]").textContent = ev.target.value ? `Display: ${fmtDisplayDate(ev.target.value)}` : "Optional ISO date";
        }
      }
    });

    root.addEventListener("keydown", ev => {
      const inp = ev.target.closest("[data-combo-input]");
      if (inp && state.openCombo && state.openCombo.field === inp.dataset.comboInput) {
        const { opts } = state.openCombo;
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          if (opts.length) { state.openCombo.hi = (state.openCombo.hi + 1) % opts.length; paintOpenComboMenu(); }
          return;
        }
        if (ev.key === "ArrowUp") {
          ev.preventDefault();
          if (opts.length) { state.openCombo.hi = (state.openCombo.hi - 1 + opts.length) % opts.length; paintOpenComboMenu(); }
          return;
        }
        if (ev.key === "Enter" && opts.length && state.openCombo.hi >= 0) {
          ev.preventDefault();
          commitComboSelection(inp.dataset.comboInput, opts[state.openCombo.hi]);
          return;
        }
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          closeAllCombos();
          inp.value = displayValueForCombo(inp.dataset.comboInput);
        }
      }
    });

    root.addEventListener("change", ev => {
      if (ev.target.matches("[data-gtr-supply-flt]")) { state.supplyFilter = ev.target.value; paintRegister(); return; }
      if (ev.target.matches("[data-gtr-asof]")) {
        state.asOfDate = toIso(ev.target.value) || todayIso();
        applyAsOf();
        return;
      }
      if (ev.target.matches("[data-gtr-all]")) {
        const vis = filteredRows();
        if (ev.target.checked) vis.forEach(r => state.selected.add(Number(r.id)));
        else vis.forEach(r => state.selected.delete(Number(r.id)));
        paintRegister();
        return;
      }
      if (ev.target.matches("[data-gtr-chk]")) {
        const rid = Number(ev.target.dataset.gtrChk);
        if (ev.target.checked) state.selected.add(rid);
        else state.selected.delete(rid);
        state.cursorId = rid;
        paintRegister();
        return;
      }
      if (ev.target.matches("[data-gtr-imp-status]")) {
        state.importStatus = ev.target.value === "APPROVED" ? "APPROVED" : "DRAFT";
        paintImportModal();
        return;
      }
      if (ev.target.matches("[data-gtr-file]")) {
        const f = ev.target.files?.[0];
        ev.target.value = "";
        handleExcelFile(f);
      }
    });

    // Drag-and-drop listeners for the Excel Upload Modal
    root.addEventListener("dragover", ev => {
      const dz = ev.target.closest("[data-gtr-dropzone]");
      if (!dz) return;
      ev.preventDefault();
      dz.classList.add("is-drag");
    });
    root.addEventListener("dragleave", ev => {
      const dz = ev.target.closest("[data-gtr-dropzone]");
      if (dz && !dz.contains(ev.relatedTarget)) dz.classList.remove("is-drag");
    });
    root.addEventListener("drop", ev => {
      const dz = ev.target.closest("[data-gtr-dropzone]");
      if (!dz) return;
      ev.preventDefault();
      dz.classList.remove("is-drag");
      const f = ev.dataTransfer?.files?.[0];
      if (f) handleExcelFile(f);
    });

    root.addEventListener("click", async ev => {
      // Remove multi-select tag chip
      const rmTag = ev.target.closest("[data-gtr-tag-rm]");
      if (rmTag && !state.editingIsPreset) {
        const idx = Number(rmTag.dataset.gtrTagRm);
        if (Array.isArray(state.draft.applicable_tags) && idx >= 0) {
          state.draft.applicable_tags.splice(idx, 1);
          paintTagChips();
        }
        return;
      }
      // Stepper wizard tabs / buttons
      const stepTab = ev.target.closest("[data-gtr-step-tab]");
      if (stepTab) { goToStep(Number(stepTab.dataset.gtrStepTab), false); return; }
      if (ev.target.closest("[data-gtr-step-prev]")) { goToStep(state.wizardStep - 1, false); return; }
      if (ev.target.closest("[data-gtr-step-next]")) { goToStep(state.wizardStep + 1, true); return; }

      // Combo toggle button
      const tgl = ev.target.closest("[data-combo-toggle]");
      if (tgl) {
        const f = tgl.dataset.comboToggle;
        if (state.openCombo?.field === f) closeAllCombos();
        else {
          if (f === "hsn_sac_code") queryHsn(state.draft.hsn_sac_code || "");
          openCombo(f, "");
          root.querySelector(`[data-combo-input="${f}"]`)?.focus();
        }
        return;
      }
      // Combo option pick
      const optBtn = ev.target.closest("[data-combo-opt]");
      if (optBtn && state.openCombo) {
        const picked = state.openCombo.opts[Number(optBtn.dataset.comboOpt)];
        commitComboSelection(state.openCombo.field, picked);
        return;
      }
      if (!ev.target.closest("[data-combo]")) closeAllCombos();

      const tabBtn = ev.target.closest("[data-gtr-tab]");
      if (tabBtn) { switchView(tabBtn.dataset.gtrTab); return; }
      if (ev.target.closest("[data-gtr-back]")) { opts.onBack?.(); return; }
      if (ev.target.closest("[data-gtr-clear]")) { clearForm(); return; }
      if (ev.target.closest("[data-gtr-save]") || ev.target.closest("[data-gtr-save-final]")) { await saveForm("APPROVED"); return; }
      if (ev.target.closest("[data-gtr-save-draft]")) { await saveForm("DRAFT"); return; }
      if (ev.target.closest("[data-gtr-clone-current]")) { await cloneCurrentPreset(); return; }
      if (ev.target.closest("[data-gtr-refresh]")) { const btn = ev.target.closest("[data-gtr-refresh]"); await window.runWithButtonRefresh(btn, load); return; }
      if (ev.target.closest("[data-gtr-tpl]")) {
        try { await downloadXlsx(`${API}/gst_service_item/template.xlsx`, undefined, "GST-Rate-Classification-Template.xlsx"); setSt("Template downloaded.", "success"); }
        catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-gtr-exp]")) { await exportExcel(); return; }
      if (ev.target.closest("[data-gtr-imp-open]")) {
        state.importModalOpen = true;
        state.importStatus = "DRAFT";
        state.importFileName = "";
        state.pendingImport = null;
        paintImportModal();
        return;
      }
      if (ev.target.closest("[data-gtr-imp-close]") || ev.target === impModal) {
        state.importModalOpen = false;
        state.pendingImport = null;
        paintImportModal();
        return;
      }
      if (ev.target.closest("[data-gtr-imp-err-dl]")) {
        const errs = state.pendingImport?.preview?.invalidRows || [];
        if (!errs.length) return;
        try {
          await downloadXlsx(`${API}/gst_service_item/error-report.xlsx`, { errors: errs }, "GST-Rate-Import-Error-Report.xlsx");
          setSt("Error report downloaded.", "success");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-gtr-imp-commit]")) {
        if (!state.pendingImport) return;
        try {
          const { base64 } = state.pendingImport;
          const res = await apiJson(`${API}/gst_service_item/import.xlsx`, {
            mode: "commit",
            base64,
            importStatus: state.importStatus
          }, "POST");
          state.importModalOpen = false;
          state.pendingImport = null;
          state.importFileName = "";
          paintImportModal();
          await load();
          setSt(res.message, "success");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      if (ev.target.closest("[data-gtr-del]")) {
        if (!state.selected.size) { setSt("Select one or more rows first using the checkboxes.", "warn"); return; }
        state.confirmDelete = true;
        paintDeleteStrip();
        return;
      }
      if (ev.target.closest("[data-gtr-del-no]")) { state.confirmDelete = false; paintDeleteStrip(); return; }
      if (ev.target.closest("[data-gtr-del-yes]")) {
        try {
          const ids = Array.from(state.selected).map(Number).filter(n => Number.isFinite(n) && n > 0);
          const res = await apiJson(`${API}/gst_service_item/bulk-delete`, { ids }, "POST");
          state.confirmDelete = false;
          await load();
          setSt(res.message, res.deletedCount > 0 ? "success" : "warn");
        } catch (e) { setSt(e.message, "error"); }
        return;
      }
      const scBtn = ev.target.closest("[data-sc]");
      if (scBtn) {
        const k = scBtn.dataset.sc;
        if (k === "save") await saveForm("APPROVED");
        else if (k === "clear") clearForm();
        else if (k === "register") switchView("register");
        else if (k === "new") { clearForm(); switchView("entry"); }
        else if (k === "export") await exportExcel();
        else if (k === "import") {
          state.importModalOpen = true;
          state.importStatus = "DRAFT";
          state.importFileName = "";
          state.pendingImport = null;
          paintImportModal();
        }
        else if (k === "step1") goToStep(1, false);
        else if (k === "step2") goToStep(2, false);
        else if (k === "step3") goToStep(3, false);
        else if (k === "edit") {
          const rec = state.rows.find(r => Number(r.id) === state.cursorId);
          if (rec) loadRowIntoEntry(rec);
        }
        return;
      }
      // Register row click sets cursor (ignore checkbox click which is handled by change)
      const tr = ev.target.closest("[data-gtr-row]");
      if (tr && !ev.target.matches("[data-gtr-chk]")) {
        state.cursorId = Number(tr.dataset.gtrRow);
        paintRegister();
      }
    });

    root.addEventListener("dblclick", ev => {
      const tr = ev.target.closest("[data-gtr-row]");
      if (!tr || ev.target.matches("[data-gtr-chk]")) return;
      const rec = state.rows.find(r => Number(r.id) === Number(tr.dataset.gtrRow));
      if (rec) loadRowIntoEntry(rec);
    });

    // Unified keyboard shortcuts via window.erpShortcuts (replaces standalone window listener)
    const openImportModal = () => {
      state.importModalOpen = true;
      state.importStatus = "DRAFT";
      state.importFileName = "";
      state.pendingImport = null;
      paintImportModal();
    };
    const closeImportModal = () => {
      if (!state.importModalOpen) return false;
      state.importModalOpen = false;
      state.pendingImport = null;
      paintImportModal();
      return true;
    };
    if (window.erpShortcuts) {
      window.erpShortcuts.register("GST-001", root, {
        showStrip: false, // Syncs with existing .gtr-footer
        closeDropdown: () => {
          if (!state.openCombo) return false;
          closeAllCombos();
          return true;
        },
        closeModal: () => closeImportModal(),
        onEscape: () => {
          if (state.activeView === "entry") { clearForm(); return true; }
          return false;
        },
        items: [
          { combo: "F4", run: () => switchView("entry") },
          { combo: "F5", run: () => switchView("register") },
          { combo: "Ctrl+S", when: () => state.activeView === "entry" && !state.editingIsPreset && !state.importModalOpen, run: () => saveForm("APPROVED") },
          { combo: "Alt+1", when: () => state.activeView === "entry", run: () => goToStep(1, false) },
          { combo: "Alt+2", when: () => state.activeView === "entry", run: () => goToStep(2, false) },
          { combo: "Alt+3", when: () => state.activeView === "entry", run: () => goToStep(3, false) },
          { combo: "Alt+E", run: () => exportExcel() },
          { combo: "Alt+I", run: () => openImportModal() },
          {
            combo: "ArrowDown",
            allowInInput: false,
            when: () => state.activeView === "register" && filteredRows().length > 0,
            run: () => {
              const rows = filteredRows();
              const idx = rows.findIndex(r => Number(r.id) === state.cursorId);
              state.cursorId = Number(rows[(idx + 1) % rows.length].id);
              paintRegister();
              root.querySelector(`[data-gtr-row="${state.cursorId}"]`)?.scrollIntoView({ block: "nearest" });
            }
          },
          {
            combo: "ArrowUp",
            allowInInput: false,
            when: () => state.activeView === "register" && filteredRows().length > 0,
            run: () => {
              const rows = filteredRows();
              const idx = rows.findIndex(r => Number(r.id) === state.cursorId);
              state.cursorId = Number(rows[(idx - 1 + rows.length) % rows.length].id);
              paintRegister();
              root.querySelector(`[data-gtr-row="${state.cursorId}"]`)?.scrollIntoView({ block: "nearest" });
            }
          },
          {
            combo: "Enter",
            allowInInput: false,
            when: () => state.activeView === "register",
            run: () => {
              const rows = filteredRows();
              const rec = rows.find(r => Number(r.id) === state.cursorId);
              if (rec) loadRowIntoEntry(rec);
            }
          }
        ]
      });
    }

    paintForm();
    paintShortcuts();
    switchView(state.activeView);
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
            <button type="button" class="gst-btn erp-refresh-circle-btn" data-reg-refresh><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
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

    root.addEventListener("click", ev => { const btn = ev.target.closest("[data-reg-refresh]"); if (btn) window.runWithButtonRefresh(btn, load).catch(e => setSt(e.message, "error")); });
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

  window.erpTaxClassification = { render: renderTaxClassification, renderGstRateSheet };
  window.erpTaxComplianceMaster = { render: renderTaxClassification };
  window.erpGstDisplayRegister = { render: renderGstDisplayRegister };
  window.erpGstMaster = { render: (host) => renderGstRateSheet(host, {}) };
})();
