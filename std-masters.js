"use strict";
(() => {
  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function toIsoDateInput(val) {
    if (val === null || val === undefined || val === "") return "";
    if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
    const date = val instanceof Date ? val : new Date(String(val).trim());
    if (Number.isNaN(date.getTime())) return "";
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function activeCid() {
    return document.documentElement.dataset.activeCompanyId || "";
  }

  const MAX_EXCEL_UPLOAD_BYTES = 5 * 1024 * 1024;
  const TRANSIENT_STATUSES = new Set([502, 503, 504]);
  const inflightGets = new Map();

  async function apiFetchUnshared(url, opts = {}) {
    const method = String(opts.method || "GET").toUpperCase();
    const isGet = method === "GET";
    const isPreview = !isGet && /\/(preview|parse)/i.test(String(url));
    const isCommit = !isGet && !isPreview && /\/(import|commit)/i.test(String(url));
    const maxAttempts = isGet ? 2 : 1;
    const timeoutMs = isGet ? 60000 : (isCommit ? 120000 : (isPreview ? 45000 : 30000));

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const headers = { ...(opts.headers || {}) };
      const cid = activeCid();
      if (cid) headers["x-company-id"] = cid;
      if (opts.body && typeof opts.body === "string") headers["Content-Type"] = "application/json";

      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      let res;
      try {
        res = await fetch(url, {
          credentials: "same-origin",
          cache: "no-store",
          ...opts,
          method,
          headers,
          signal: opts.signal || ctrl?.signal
        });
      } catch (netErr) {
        if (timer) clearTimeout(timer);
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        if (netErr?.name === "AbortError") {
          throw new Error(
            isCommit
              ? "Upload is still processing on the server. Wait 15 seconds and click Refresh on the Register before retrying to avoid duplicates."
              : `Request timed out after ${Math.round(timeoutMs / 1000)}s. Please retry in a few seconds.`
          );
        }
        throw new Error("Network error or server restarting. Please retry in a few seconds.");
      } finally {
        if (timer) clearTimeout(timer);
      }

      const contentType = String(res.headers.get("content-type") || "").toLowerCase();
      const isJson = contentType.includes("application/json");
      const data = isJson ? await res.json().catch(() => null) : null;

      if (!res.ok || data?.success === false) {
        if (attempt < maxAttempts && TRANSIENT_STATUSES.has(res.status)) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        if (!isJson && TRANSIENT_STATUSES.has(res.status)) {
          throw new Error(`Server restarting or timed out (HTTP ${res.status}). Please retry in a few seconds.`);
        }
        const rawMsg = data?.error || data?.message || "";
        const msg = rawMsg
          ? (String(rawMsg).includes(`HTTP ${res.status}`) ? rawMsg : `[HTTP ${res.status}] ${rawMsg}`)
          : (
              TRANSIENT_STATUSES.has(res.status)
                ? `Server restarting or timed out (HTTP ${res.status}). Please retry in a few seconds.`
                : `Request failed (HTTP ${res.status})`
            );
        throw new Error(msg);
      }
      return data || {};
    }
  }

  async function apiFetch(url, opts = {}) {
    const method = String(opts.method || "GET").toUpperCase();
    if (method !== "GET" || opts.signal) return apiFetchUnshared(url, opts);
    const key = `${activeCid()}|${url}`;
    const existing = inflightGets.get(key);
    if (existing) return existing;
    const request = apiFetchUnshared(url, opts);
    inflightGets.set(key, request);
    try { return await request; }
    finally { if (inflightGets.get(key) === request) inflightGets.delete(key); }
  }

  function invalidateMasterGetCache(slug) {
    const cid = activeCid();
    const needle = `|/api/std-masters/${slug}`;
    for (const k of inflightGets.keys()) {
      if (k.startsWith(`${cid}${needle}`) || k.includes(needle)) inflightGets.delete(k);
    }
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
    const ct = String(res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok || (/\.xlsx$/i.test(fallbackName || "") && (ct.includes("application/json") || ct.includes("text/html")))) {
      const err = ct.includes("application/json") ? await res.json().catch(() => ({})) : {};
      throw new Error(err.message || err.error || `Excel download failed (HTTP ${res.status})`);
    }
    const blob = await res.blob();
    if (!blob || !blob.size) throw new Error("Downloaded Excel file is empty. Please retry.");
    const a = document.createElement("a");
    const u = URL.createObjectURL(blob);
    a.href = u;
    a.download = fallbackName;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 10000);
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

  function pickRegisterColumns(schema) {
    const skip = new Set([schema.codeField, schema.nameField]);
    const candidates = (schema.fields || []).filter((f) => !skip.has(f.key));
    const preferred = candidates.filter((f) => f.type !== "textarea");
    const rest = candidates.filter((f) => f.type === "textarea");
    return [...preferred, ...rest].slice(0, 6);
  }

  function formatCellValue(val) {
    if (Array.isArray(val)) return val.length ? val.join(", ") : "—";
    if (val === null || val === undefined || String(val).trim() === "") return "—";
    return String(val);
  }

  function open(slug, opts = {}) {
    const schemas = window.erpStdMasterSchemas;
    const schema = schemas?.BY_SLUG?.[slug];
    if (!schema) {
      const msg = `Unknown standard master slug: ${slug}`;
      console.error("[STD-MST]", msg);
      window.erpMasterQuickCreate?.showGlobalError?.(msg);
      return false;
    }
    if (!activeCid()) {
      const msg = `Select an active company before opening ${schema.title} (${schema.code}).`;
      console.error("[STD-MST]", msg);
      window.erpMasterQuickCreate?.showGlobalError?.(msg);
      return false;
    }
    const wm = window.erpWindowManager;
    if (!wm) {
      const msg = `ERP window manager is unavailable. Cannot open ${schema.title} (${schema.code}).`;
      console.error("[STD-MST]", msg);
      window.erpMasterQuickCreate?.showGlobalError?.(msg);
      return false;
    }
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
      title: schema.title,
      tcode: winCode,
      module: "MST",
      fresh: true
    });
    if (!host) return false;
    try {
      const prev = JSON.parse(sessionStorage.getItem("raja_erp_last_master") || "null");
      sessionStorage.setItem("raja_erp_last_master", JSON.stringify({
        code: schema.code,
        slug: schema.slug,
        group: prev && prev.code === schema.code ? prev.group : String(schema.group || ""),
        title: schema.title,
        closedAt: null
      }));
    } catch {}

    const uid = `smx_${slug}_${Math.random().toString(36).slice(2, 7)}`;
    const regCols = pickRegisterColumns(schema);
    const shortName = schema.title.replace(/ Master$/i, "");
    const totalColCount = 4 + regCols.length + 5; // # + chk + code + name + data + status + eff + ev + rem + action

    let rows = [];
    let currentPage = 1;
    let pageSize = 50;
    let totalCount = 0;
    let totalPages = 1;
    let searchTimer = null;
    let listLoadSeq = 0;
    let selected = null;
    let selectedIds = new Set();
    let lastCheckedIdx = -1;
    let optionsMap = {};
    let dependencies = [];
    let childDependents = [];
    let depsExpanded = true;
    let childrenExpanded = false;
    let activeView = "register";
    const fieldValues = {};

    const fieldHtml = (f) => {
      const fid = `${uid}_${f.key}`;
      const fkHint = f.lookup ? `<span class="smx-fk-hint" id="${fid}_fkHint" hidden></span>` : "";
      const lbl = `<label for="${fid}">${esc(f.label)}${f.req ? '<span class="smx-req">*</span>' : ""}${fkHint}</label>`;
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
        const isMulti = f.type === "multicombo";
        const fkToolsHtml = f.lookup
          ? `<span class="erp-uni-fk-tools">
              <button type="button" class="erp-uni-fk-btn" data-fk-search="${esc(f.key)}" tabindex="-1" title="Search ${esc(f.label)}" aria-label="Search ${esc(f.label)}">⌕</button>
              <button type="button" class="erp-uni-fk-btn is-add" data-fk-create="${esc(f.key)}" tabindex="-1" title="+ Create New ${esc(f.label)}" aria-label="Create new ${esc(f.label)}">+</button>
            </span>`
          : "";
        return `
          <div class="smx-field${wideCls}">
            ${lbl}
            <div class="smx-combo" data-combo-key="${esc(f.key)}" data-combo-multi="${isMulti ? "1" : "0"}">
              ${isMulti ? `<div class="smx-chips" id="${fid}_chips"></div>` : ""}
              <div class="smx-combo-row${f.lookup ? " has-uni-fk-tools" : ""}">
                <input type="text" id="${fid}" name="${esc(f.key)}" class="smx-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="${esc(f.placeholder || (isMulti ? "Search ID, Code or Name..." : (f.lookup ? "Search ID, Code or Name..." : "Search or select...")))}">
                ${fkToolsHtml}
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

    const dataThHtml = regCols
      .map((f) => `<th class="${f.type === "number" ? "is-num" : ""}">${esc(f.label)}</th>`)
      .join("");

    const DRV_SECTIONS = [
      { key: "drv_identity", label: "Basic Identity", keys: ["driver_code", "driver_name", "father_name", "dob", "aadhaar_no", "driver_category"] },
      { key: "drv_contact", label: "Contact & Address", keys: ["mobile_number", "alt_mobile", "address"] },
      { key: "drv_licence", label: "Licence & Compliance", keys: ["licence_number", "licence_class", "licence_type", "licence_valid_to"] },
      { key: "drv_employment", label: "Employment & Pay", keys: ["employment_type", "joining_date", "salary_type", "driver_status"] },
      { key: "drv_emergency", label: "Emergency Contact", keys: ["emergency_contact_name", "emergency_contact_no"] }
    ];
    const fcnApi = window.erpFormCompletionNav;
    const secGroups = slug === "driver"
      ? (() => {
          const byKey = new Map((schema.fields || []).map((f) => [f.key, f]));
          const used = new Set();
          const out = DRV_SECTIONS.map((sec) => {
            const fields = sec.keys.map((k) => byKey.get(k)).filter(Boolean);
            fields.forEach((f) => used.add(f.key));
            return { key: sec.key, label: sec.label, fields };
          }).filter((g) => g.fields.length);
          const extra = (schema.fields || []).filter((f) => !used.has(f.key));
          if (extra.length) out.push({ key: "drv_other", label: "Additional Details", fields: extra });
          out.push({
            key: "status",
            label: "Status & Control",
            isControl: true,
            fields: [
              { key: "status", label: "Status", req: true },
              { key: "effective_date", label: "Effective Date", req: false },
              { key: "evidence_ref", label: "Evidence Ref", req: false },
              { key: "remarks", label: "Remarks", req: false }
            ]
          });
          return out.map((g, idx) => ({ ...g, num: String(idx + 1).padStart(2, "0") }));
        })()
      : fcnApi?.groupStdMasterFields
      ? fcnApi.groupStdMasterFields(schema)
      : (() => {
          const cKey = schema.codeField || schema.codeKey || "";
          const nKey = schema.nameField || schema.nameKey || "";
          const core = schema.fields.filter((f) => !f.lookup && (f.key === cKey || f.key === nKey || f.req));
          const linked = schema.fields.filter((f) => f.lookup);
          const details = schema.fields.filter((f) => !f.lookup && !(f.key === cKey || f.key === nKey || f.req));
          const out = [];
          if (core.length) out.push({ key: "core", label: "Core Identity & Mandatory Info", fields: core });
          if (linked.length) out.push({ key: "linked", label: "Linked Master Dependencies", fields: linked });
          if (details.length) out.push({ key: "details", label: "Additional Details", fields: details });
          out.push({
            key: "status",
            label: "Status & Control",
            isControl: true,
            fields: [
              { key: "status", label: "Status", req: true },
              { key: "effective_date", label: "Effective Date", req: false },
              { key: "evidence_ref", label: "Evidence Ref", req: false },
              { key: "remarks", label: "Remarks", req: false }
            ]
          });
          return out.map((g, idx) => ({ ...g, num: String(idx + 1).padStart(2, "0") }));
        })();

    const controlFieldsHtml = `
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
      </div>`;

    const totalFieldCount = (schema.fields || []).length + 4;
    const useSectionDividers = totalFieldCount > 12;
    const groupBreadcrumbLabel = fcnApi?.groupDisplayName
      ? fcnApi.groupDisplayName(schema.group)
      : `Group ${schema.group}`;

    const sectionsHtml = secGroups
      .map((g) => {
        const secId = `${uid}_sec_${g.key}`;
        const bodyHtml = g.isControl ? controlFieldsHtml : g.fields.map(fieldHtml).join("");
        const divHtml = useSectionDividers
          ? `<div class="erp-uni-sec-div" data-fcn-sec-head="${secId}">${esc(g.num)}. ${esc(String(g.label || "").toUpperCase())}</div>`
          : "";
        return `
          <section class="fcn-sec-card" id="${secId}" data-fcn-sec="${esc(g.key)}">
            ${divHtml}
            <div class="fcn-sec-body">
              <div class="smx-form-grid smx-sec-grid">${bodyHtml}</div>
            </div>
          </section>`;
      })
      .join("");

    host.innerHTML = `
      <section class="smx-shell" data-std-slug="${esc(slug)}" id="${uid}_shell" aria-label="${esc(schema.title)}">
        <header class="smx-topbar erp-uni-topbar">
          <div class="erp-uni-top-left">
            <span class="erp-uni-brand">RAJA ERP</span>
            <span class="erp-uni-top-code">${esc(schema.code)}</span>
            <span class="erp-uni-top-title" title="${esc(schema.title)}">${esc(schema.title)}</span>
            <span class="erp-uni-top-count" id="${uid}_topCount">0 Records</span>
          </div>
          <form class="erp-uni-tcode-form" id="${uid}_tcodeForm" autocomplete="off" role="search" aria-label="Jump to T-Code or Master">
            <input type="text" class="erp-uni-tcode-inp" placeholder="/n T-Code or Master..." aria-label="T-Code jump" autocomplete="off">
            <span class="erp-uni-tcode-kbd" aria-hidden="true">Ctrl+K</span>
            <div class="erp-uni-tcode-dd" role="listbox" hidden></div>
          </form>
          <div class="erp-uni-top-right smx-top-actions">
            <div class="smx-view-tabs" role="tablist" aria-label="${esc(schema.title)} views">
              <button type="button" class="smx-vtab" id="${uid}_tabForm" role="tab" aria-selected="false" title="Entry Form (F4)">Entry Form</button>
              <button type="button" class="smx-vtab is-active" id="${uid}_tabReg" role="tab" aria-selected="true" title="Register (F5)">Register</button>
            </div>
            <button type="button" class="smx-btn-top" id="${uid}_guideBtn" title="Open Form Guide &amp; Connection Analyzer (DOC-01)">? Guide</button>
            <button type="button" class="smx-btn-top is-close" id="${uid}_closeBtn">Close</button>
          </div>
        </header>

        <div class="smx-notice" id="${uid}_notice" hidden role="status" aria-live="polite"></div>
        ${(() => {
          const c = String(schema.code || "").toUpperCase();
          const META_HINTS = {
            "CAD-01": { bg: "#ecfdf5", bd: "#a7f3d0", fg: "#065f46", text: "Customer addresses are now managed inside the unified Party Profile (PRT-01). Legacy records remain safe here.", btn: "Open Party Profile (PRT-01)", act: "party:CUSTOMER" },
            "CCN-01": { bg: "#ecfdf5", bd: "#a7f3d0", fg: "#065f46", text: "Customer contacts are now managed inside the unified Party Profile (PRT-01). Legacy records remain safe here.", btn: "Open Party Profile (PRT-01)", act: "party:CUSTOMER" },
            "VAD-01": { bg: "#ecfdf5", bd: "#a7f3d0", fg: "#065f46", text: "Vendor addresses are now managed inside the unified Party Profile (PRT-01). Legacy records remain safe here.", btn: "Open Party Profile (PRT-01)", act: "party:SUPPLIER" },
            "VCN-01": { bg: "#ecfdf5", bd: "#a7f3d0", fg: "#065f46", text: "Vendor contacts are now managed inside the unified Party Profile (PRT-01). Legacy records remain safe here.", btn: "Open Party Profile (PRT-01)", act: "party:SUPPLIER" },
            "DRV-01": { bg: "#eff6ff", bd: "#bfdbfe", fg: "#1e40af", text: "Driver documents (DL, Aadhaar, Medical) are kept strictly under DDT-01 Driver Document Types — separate from Vehicle Compliance (Group 06).", btn: "Open Driver Doc Types (DDT-01)", act: "std:driver_doc_type" },
            "DDT-01": { bg: "#f5f3ff", bd: "#ddd6fe", fg: "#5b21b6", text: "DDT-01 is strictly for Driver Document Types only. Central ERP document types live in DCT-01, and Vehicle Compliance docs stay in Group 06.", btn: "Open Central Docs (DCT-01)", act: "std:document_type" },
            "DCT-01": { bg: "#f5f3ff", bd: "#ddd6fe", fg: "#5b21b6", text: "DCT-01 is the central Document Type catalog. Driver document types remain strictly in DDT-01, and Vehicle Compliance stays in Group 06.", btn: "Open Driver Doc Types (DDT-01)", act: "std:driver_doc_type" },
            "VPT-01": { bg: "#fffbeb", bd: "#fde68a", fg: "#92400e", text: "Tip: Shared Payment Terms Master (PTR-01) supports standard credit terms across both Customers and Vendors.", btn: "Open PTR-01", act: "std:payment_terms" },
            "CCR-01": { bg: "#fffbeb", bd: "#fde68a", fg: "#92400e", text: "Tip: Shared Payment Terms Master (PTR-01) supports standard credit terms across both Customers and Vendors.", btn: "Open PTR-01", act: "std:payment_terms" },
            "FPM-01": { bg: "#fffbeb", bd: "#fde68a", fg: "#92400e", text: "Tip: Payment Mode Master (PMD-01) is the canonical shared list of Cash/UPI/NEFT/Card payment modes.", btn: "Open PMD-01", act: "std:payment_mode" },
            "GDN-01": { bg: "#fffbeb", bd: "#fde68a", fg: "#92400e", text: "Tip: Godowns can be managed as a Warehouse type inside shared WHS-01.", btn: "Open WHS-01", act: "std:warehouse" },
            "VHC-MOD": { bg: "#ecfdf5", bd: "#a7f3d0", fg: "#065f46", text: "Vehicle Model includes integrated Variants & Technical Specifications — manage them directly here without separate Group 05 clutter.", btns: [
              { label: "Variants Tab (VHC-VAR)", act: "std:vehicle_variant" },
              { label: "Tech Specs: Engine (VHC-ENG)", act: "std:engine_type" },
              { label: "Tech Specs: Transmission (VHC-TRN)", act: "std:transmission_type" }
            ]},
            "VHC-VAR": { bg: "#ecfdf5", bd: "#a7f3d0", fg: "#065f46", text: "Relocated into Vehicle Model → Variants tab (data & dependencies preserved).", btn: "Back to Vehicle Model (VHC-MOD)", act: "std:vehicle_model" },
            "VHC-ENG": { bg: "#ecfdf5", bd: "#a7f3d0", fg: "#065f46", text: "Relocated into Vehicle Model → Technical Specifications (data & dependencies preserved).", btn: "Back to Vehicle Model (VHC-MOD)", act: "std:vehicle_model" },
            "VHC-TRN": { bg: "#ecfdf5", bd: "#a7f3d0", fg: "#065f46", text: "Relocated into Vehicle Model → Technical Specifications (data & dependencies preserved).", btn: "Back to Vehicle Model (VHC-MOD)", act: "std:vehicle_model" },
            "VHC-TYR": { bg: "#fffbeb", bd: "#fde68a", fg: "#92400e", text: "Relocated to Group 11 · Shared Tyre Catalogue. Tyre Size Master (TYS-01) holds canonical dimensions & ratings.", btn: "Open TYS-01", act: "std:tyre_size" },
            "VHC-BAT": { bg: "#fffbeb", bd: "#fde68a", fg: "#92400e", text: "Relocated to Group 12 · Inventory & Model Compatibility (existing records preserved).", btn: "Open Item Master (ITM-01)", act: "std:item_master" },
            "VHC-USG": { bg: "#f1f5f9", bd: "#cbd5e1", fg: "#334155", text: "Controlled lookup relocated under Advanced Configuration (Organization & Administration).", btn: "Open Vehicle Master (VHC-01)", act: "tcode:VHC-01" },
            "BCP-01": { bg: "#fffbeb", bd: "#fde68a", fg: "#92400e", text: "Tip: Check Post Master (CKP-01) tracks general & border checkpoints together.", btn: "Open CKP-01", act: "std:check_post" }
          };
          const h = META_HINTS[c];
          if (!h) return "";
          const buttonsHtml = Array.isArray(h.btns)
            ? h.btns.map((b) => `<button type="button" data-smx-jump="${esc(b.act)}" style="border:1px solid ${h.fg};background:#fff;color:${h.fg};border-radius:4px;padding:3px 10px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">${esc(b.label)} →</button>`).join("")
            : `<button type="button" data-smx-jump="${esc(h.act)}" style="border:1px solid ${h.fg};background:#fff;color:${h.fg};border-radius:4px;padding:3px 10px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">${esc(h.btn)} →</button>`;
          return `<div class="smx-ctx-bar" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:6px 12px 0;padding:6px 12px;border:1px solid ${h.bd};background:${h.bg};color:${h.fg};border-radius:4px;font-size:12px;"><span>${esc(h.text)}</span><span style="display:inline-flex;gap:6px;flex-wrap:wrap;">${buttonsHtml}</span></div>`;
        })()}

        <!-- VIEW 1: [F5] FULL-WIDTH TABULAR REGISTER -->
        <div class="smx-view" id="${uid}_regView" role="tabpanel" aria-labelledby="${uid}_tabReg">
          <div class="smx-reg-toolbar">
            <div class="smx-reg-filters">
              <input type="search" id="${uid}_search" name="std_search_${esc(slug)}" class="smx-search-input" aria-label="Search ${esc(schema.title)}" placeholder="Search code or name...">
              <select id="${uid}_statusFilter" name="std_status_${esc(slug)}" class="smx-filter-select" aria-label="Filter by status">
                <option value="">All Status</option>
                <option value="ACTIVE">Active</option>
                <option value="DRAFT">Draft</option>
                <option value="INACTIVE">Inactive</option>
              </select>
              <button type="button" class="smx-btn erp-refresh-circle-btn" id="${uid}_refreshBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
              <span class="erp-bulk-status-wrap">
                <select id="${uid}_bulkStatusSel" name="bulk_status_${esc(slug)}" class="erp-bulk-status-sel" aria-label="Choose status to apply">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
                <button type="button" class="smx-btn" id="${uid}_bulkStatusBtn">Set Status (All)</button>
              </span>
              <button type="button" class="smx-btn is-danger" id="${uid}_bulkDeactBtn" disabled>Mark Inactive (0)</button>
              <button type="button" class="smx-btn is-del-solid" id="${uid}_bulkDelBtn" disabled>Delete Selected (0)</button>
            </div>
            <div class="smx-reg-actions">
              <button type="button" class="smx-btn" id="${uid}_tplBlankBtn">↓ Blank Template</button>
              <button type="button" class="smx-btn" id="${uid}_tplBtn">↓ Sample Template</button>
              <div class="smx-exp-wrap">
                <button type="button" class="smx-btn is-excel" id="${uid}_expBtn">↓ Export Excel ▾</button>
                <div class="smx-exp-menu" id="${uid}_expMenu" hidden>
                  <button type="button" data-exp-scope="all">Export All Records</button>
                  <button type="button" data-exp-scope="active">Export Active Records</button>
                  <button type="button" data-exp-scope="inactive">Export Inactive Records</button>
                  <button type="button" data-exp-scope="filtered">Export Filtered Records</button>
                </div>
              </div>
              <button type="button" class="smx-btn" id="${uid}_impBtn">↑ Upload Excel</button>
              <button type="button" class="smx-btn" id="${uid}_histBtn">Import History</button>
              <button type="button" class="smx-btn is-save" id="${uid}_addFromRegBtn" title="New Record (F4)">+ New Record</button>
            </div>
          </div>

          <div class="smx-bulk-bar" id="${uid}_bulkBar" hidden>
            <div class="smx-bulk-left">
              <span class="smx-bulk-count" id="${uid}_bulkCount">0</span>
              <span id="${uid}_bulkLabel">record(s) selected</span>
            </div>
            <div class="smx-bulk-actions">
              <span class="erp-bulk-status-wrap">
                <select id="${uid}_bulkBarStatusSel" name="bulk_bar_status_${esc(slug)}" class="erp-bulk-status-sel" aria-label="Change status for selected records">
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
                <button type="button" class="smx-btn is-save smx-btn-sm" id="${uid}_bulkBarStatusBtn">Apply Status</button>
              </span>
              <button type="button" class="smx-btn smx-btn-sm" id="${uid}_bulkClearBtn">Clear Selection</button>
              <button type="button" class="smx-btn is-danger smx-btn-sm" id="${uid}_bulkBarDeactBtn">Mark Inactive</button>
              <button type="button" class="smx-btn is-del-solid smx-btn-sm" id="${uid}_bulkBarDelBtn">Delete Selected</button>
            </div>
          </div>

          <div class="smx-table-wrap">
            <table class="smx-table" aria-label="${esc(schema.title)} Register">
              <thead>
                <tr>
                  <th class="col-num">#</th>
                  <th class="col-chk">
                    <input type="checkbox" id="${uid}_checkAll" name="std_check_all_${esc(slug)}" aria-label="Select all records">
                  </th>
                  <th class="col-code">Code</th>
                  <th class="col-name">Name</th>
                  ${dataThHtml}
                  <th class="col-status">Status</th>
                  <th>Effective Date</th>
                  <th>Evidence Ref</th>
                  <th>Remarks</th>
                  <th class="col-actions">Action</th>
                </tr>
              </thead>
              <tbody id="${uid}_tbody"></tbody>
            </table>
          </div>

          <div class="smx-reg-foot">
            <span id="${uid}_foot">0 record(s) in register</span>
            <div class="smx-pager" id="${uid}_pager" aria-label="Register pagination">
              <label class="smx-pager-size" for="${uid}_pageSize">Rows:
                <select id="${uid}_pageSize" name="page_size_${esc(slug)}" class="smx-pager-sel" aria-label="Rows per page">
                  <option value="25">25</option>
                  <option value="50" selected>50</option>
                  <option value="100">100</option>
                </select>
              </label>
              <button type="button" class="smx-btn smx-btn-sm" id="${uid}_prevPageBtn" disabled>« Prev</button>
              <span class="smx-pager-info" id="${uid}_pageInfo">Page 1 of 1</span>
              <button type="button" class="smx-btn smx-btn-sm" id="${uid}_nextPageBtn" disabled>Next »</button>
            </div>
            <span class="smx-foot-hint">Click any row or Edit to open in Entry Form [F4]</span>
          </div>
        </div>

        <!-- VIEW 2: [F4] UNIFIED FULL-SCREEN ENTRY FORM -->
        <div class="smx-view smx-form-shell" id="${uid}_formView" role="tabpanel" aria-labelledby="${uid}_tabForm" hidden>
          <div id="${uid}_fcnSummary" hidden></div>
          <div class="erp-uni-subheader">
            <div class="erp-uni-sub-left">
              <span class="erp-uni-breadcrumb">
                <span class="erp-uni-bc-grp">${esc(groupBreadcrumbLabel)}</span>
                <span class="erp-uni-bc-sep">/</span>
                <span>${esc(schema.code)} ${esc(schema.title)}</span>
              </span>
              <span class="erp-uni-status-pill is-active" id="${uid}_uniStatusPill">New Record | ${esc(schema.idLabel)}: Auto | ACTIVE</span>
            </div>
            <div class="erp-uni-sub-right">
              <button type="button" class="erp-uni-sub-btn" id="${uid}_subTplBtn">Excel Template</button>
              <button type="button" class="erp-uni-sub-btn" id="${uid}_subImpBtn">Import</button>
              <button type="button" class="erp-uni-sub-btn is-back" id="${uid}_backToRegBtn" title="Back to Register (F5)">Back to Register</button>
            </div>
          </div>

          <div class="fcn-layout smx-form-layout">
            <div class="fcn-main-scroll smx-edit-pane" id="${uid}_formScroll">
              <div class="smx-edit-wrap">
                <div class="smx-edit-head" hidden>
                  <span class="smx-mode" id="${uid}_mode">New Record</span>
                  <h3 id="${uid}_heading">New ${esc(shortName)}</h3>
                  <span class="smx-id-box" id="${uid}_idBox">${esc(schema.idLabel)}: Auto</span>
                </div>

                <div class="smx-deps-panel erp-uni-parent-strip" id="${uid}_depsPanel" hidden></div>

                <form id="${uid}_form" class="erp-uni-matrix" novalidate>
                  ${sectionsHtml}

                  <div class="smx-form-actions" hidden>
                    <button type="button" class="smx-btn" id="${uid}_newBtn">+ New Record</button>
                    <button type="button" class="smx-btn is-draft" id="${uid}_draftBtn">Save as Draft</button>
                    <button type="submit" class="smx-btn is-save" id="${uid}_saveBtn" title="Save Record (Ctrl+S)">Save Record</button>
                  </div>
                </form>
              </div>
            </div>
            <aside class="fcn-nav-panel" id="${uid}_fcnNav" hidden></aside>
          </div>
        </div>

        <footer class="smx-footer erp-uni-shortcut-bar">
          <div class="erp-uni-sc-group">
            <button type="button" class="erp-uni-sc-btn is-primary" id="${uid}_scSaveBtn">[Ctrl+S] Save</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="${uid}_scDraftBtn">[Alt+D] Save Draft</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="${uid}_scNewBtn">[Alt+N] New</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="${uid}_scPrintBtn">[Alt+P] Print / Xerox</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="${uid}_scClearBtn">[Esc] Clear</button>
            <span class="erp-uni-sc-sep" aria-hidden="true">|</span>
            <button type="button" class="erp-uni-sc-btn" id="${uid}_scRegBtn">[F5] Register</button>
          </div>
          <div class="erp-uni-sc-group">
            <button type="button" class="erp-uni-sc-btn is-danger" id="${uid}_delBtn" disabled>Mark Inactive</button>
            <button type="button" class="erp-uni-sc-btn is-danger" id="${uid}_delOneBtn" disabled>Delete</button>
          </div>
        </footer>

        <div class="smx-modal-bg" id="${uid}_modal" hidden>
          <div class="smx-modal" role="dialog" aria-modal="true" aria-label="Upload Excel to ${esc(schema.title)}">
            <div class="smx-modal-head">
              <span>Upload Excel · ${esc(schema.title)} (${esc(schema.code)})</span>
              <button type="button" class="smx-modal-x" id="${uid}_modalX" aria-label="Close modal">×</button>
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
                  <select id="${uid}_impStatus" name="import_status_${esc(slug)}" class="smx-imp-status-sel">
                    <option value="DRAFT" selected>DRAFT (Recommended)</option>
                    <option value="ACTIVE">ACTIVE</option>
                  </select>
                </label>
                <label for="${uid}_conflictMode">
                  Duplicate Codes:
                  <select id="${uid}_conflictMode" name="conflict_mode_${esc(slug)}" class="smx-imp-status-sel">
                    <option value="skip" selected>Skip Existing (Safe)</option>
                    <option value="update">Update Existing</option>
                  </select>
                </label>
                <button type="button" class="smx-btn" id="${uid}_errDlBtn" hidden>↓ Download Error Report (.xlsx)</button>
              </div>
              <div id="${uid}_previewBox" hidden></div>
            </div>
            <div class="smx-modal-foot">
              <button type="button" class="smx-btn" id="${uid}_modalCancel">Cancel</button>
              <button type="button" class="smx-btn is-warn" id="${uid}_retryChunksBtn" hidden>Retry Failed Chunks</button>
              <button type="button" class="smx-btn is-save" id="${uid}_confirmImpBtn" disabled>Import Valid Rows</button>
            </div>
          </div>
        </div>

        <div class="smx-modal-bg" id="${uid}_histModal" hidden>
          <div class="smx-modal smx-modal-wide" role="dialog" aria-modal="true" aria-label="Import History for ${esc(schema.title)}">
            <div class="smx-modal-head">
              <span>Import History Register · ${esc(schema.title)} (${esc(schema.code)})</span>
              <button type="button" class="smx-modal-x" id="${uid}_histX" aria-label="Close modal">×</button>
            </div>
            <div class="smx-modal-body" id="${uid}_histBody">Loading...</div>
            <div class="smx-modal-foot">
              <button type="button" class="smx-btn" id="${uid}_histClose">Close</button>
            </div>
          </div>
        </div>
      </section>`;

    const $el = (id) => document.getElementById(`${uid}_${id}`);

    const fcnSections = secGroups.map((g) => ({
      id: `${uid}_sec_${g.key}`,
      num: g.num,
      label: g.label,
      fields: g.fields.map((f) => {
        const cfg = {
          key: f.key,
          label: f.label || f.key,
          required: Boolean(f.req),
          selector: `#${uid}_${f.key}`
        };
        if (f.type === "multicombo") {
          cfg.isFilled = () => Array.isArray(fieldValues[f.key]) && fieldValues[f.key].length > 0;
        }
        return cfg;
      })
    }));

    const completionNav = fcnApi?.create
      ? fcnApi.create({
          formTitle: schema.title,
          formEl: $el("form"),
          scrollContainer: $el("formScroll"),
          summaryMount: $el("fcnSummary"),
          navMount: $el("fcnNav"),
          sections: fcnSections
        })
      : null;

    const notice = (msg, kind = "info") => {
      const n = $el("notice");
      if (!n) return;
      if (!msg) {
        n.hidden = true;
        n.textContent = "";
        return;
      }
      n.textContent = msg;
      n.className = `smx-notice${kind === "ok" ? " is-ok" : kind === "err" ? " is-err" : ""}`;
      n.hidden = false;
    };

    const switchView = (view, focusFirst = false) => {
      activeView = view === "form" ? "form" : "register";
      const isForm = activeView === "form";
      $el("formView").hidden = !isForm;
      $el("regView").hidden = isForm;
      $el("tabForm").classList.toggle("is-active", isForm);
      $el("tabForm").setAttribute("aria-selected", isForm ? "true" : "false");
      $el("tabReg").classList.toggle("is-active", !isForm);
      $el("tabReg").setAttribute("aria-selected", !isForm ? "true" : "false");
      if (isForm) {
        completionNav?.refresh();
        if (focusFirst) {
          const firstKey = schema.fields[0]?.key;
          if (firstKey) setTimeout(() => $el(firstKey)?.focus(), 20);
        }
      }
    };

    const updateBulkBtn = () => {
      const count = selectedIds.size;
      const deactBtn = $el("bulkDeactBtn");
      const delBtn = $el("bulkDelBtn");
      const bar = $el("bulkBar");
      const statusBtn = $el("bulkStatusBtn");
      if (statusBtn) {
        statusBtn.textContent = count > 0 ? `Set Status (${count})` : `Set Status (All ${rows.length})`;
        statusBtn.disabled = count === 0 && rows.length === 0;
      }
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
        $el("bulkCount").textContent = String(count);
        $el("bulkLabel").textContent = `record${count === 1 ? "" : "s"} selected`;
      }
      const allChk = $el("checkAll");
      if (allChk) {
        allChk.checked = rows.length > 0 && rows.every((r) => selectedIds.has(Number(r.record_id)));
        allChk.indeterminate = count > 0 && count < rows.length;
        allChk.disabled = rows.length === 0;
      }
      $el("tbody")?.querySelectorAll("tr[data-id]").forEach((tr) => {
        const on = selectedIds.has(Number(tr.dataset.id));
        tr.classList.toggle("is-checked", on);
        const c = tr.querySelector(".smx-row-chk");
        if (c) c.checked = on;
      });
    };

    // Chips are rendered STRICTLY for multicombo fields — never duplicate under single-value inputs!
    function renderChips(field) {
      if (field.type !== "multicombo") return;
      const box = $el(`${field.key}_chips`);
      if (!box) return;
      box.replaceChildren();
      const arr = Array.isArray(fieldValues[field.key]) ? fieldValues[field.key] : [];
      arr.forEach((v) => {
        const chip = document.createElement("span");
        chip.className = "smx-chip";
        chip.textContent = v;
        const rm = document.createElement("button");
        rm.type = "button";
        rm.textContent = "×";
        rm.setAttribute("aria-label", `Remove ${v}`);
        rm.onclick = () => {
          fieldValues[field.key] = (fieldValues[field.key] || []).filter((x) => x !== v);
          renderChips(field);
          completionNav?.refresh();
        };
        chip.append(rm);
        box.append(chip);
      });
    }

    function updateFkHint(field) {
      if (!field.lookup) return;
      const hint = $el(`${field.key}_fkHint`);
      if (!hint) return;
      const fkId = fieldValues[`${field.key}_id`];
      const fkCode = fieldValues[`${field.key}_code`];
      if (fkId || fkCode) {
        hint.textContent = `[${[fkId ? `ID #${fkId}` : "", fkCode ? `Code: ${fkCode}` : ""].filter(Boolean).join(" · ")}]`;
        hint.hidden = false;
      } else {
        hint.textContent = "";
        hint.hidden = true;
      }
    }

    function openSupportingMaster(depOrKey) {
      const target =
        typeof depOrKey === "string"
          ? depOrKey
          : depOrKey?.masterCode || depOrKey?.masterSlug || depOrKey?.target || "";
      if (!target) {
        const msg = "Cannot open supporting master: missing target code.";
        console.error("[STD-MST]", msg, depOrKey);
        notice(msg, "err");
        return false;
      }
      if (typeof window.openSupportingMasterTarget === "function") {
        return window.openSupportingMasterTarget(target, {
          forceSameTab: true,
          onError: (msg) => notice(msg, "err")
        });
      }
      const msg = `Global opener is unavailable. Cannot open "${target}".`;
      console.error("[STD-MST]", msg);
      notice(msg, "err");
      return false;
    }

    function setFormGeoField(key, val) {
      if (!val) return false;
      const targetField = schema.fields.find((sf) => sf.key === key);
      if (!targetField) return false;
      const el = $el(key);
      const str = String(val).trim();
      if (!str) return false;
      let changed = false;
      if (targetField.type === "combo") {
        if (fieldValues[key] !== str) {
          fieldValues[key] = str;
          changed = true;
        }
        if (el && el.value !== str) {
          el.value = str;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          changed = true;
        }
      } else if (el && targetField.type !== "multicombo") {
        if (el.value !== str) {
          el.value = str;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          changed = true;
        }
      }
      return changed;
    }

    function applyPinGeoMetadata(meta) {
      if (!meta || typeof meta !== "object") return;
      const area = meta.area_name || meta.area || "";
      const district = meta.district_name || meta.district || "";
      const city = meta.city_name || meta.city || district || "";
      const state = meta.state_name || meta.state || "";
      const stateCode = meta.state_code || "";
      const gstStateCode = meta.gst_state_code || "";
      const country = meta.country_name || meta.country || "India";
      const countryIso = meta.country_iso || "";
      const currency = meta.currency_code || meta.currency || "";

      setFormGeoField("area_name", area);
      setFormGeoField("district_name", district);
      setFormGeoField("district", district);
      setFormGeoField("city_name", city);
      setFormGeoField("city", city);
      setFormGeoField("state_name", state);
      setFormGeoField("state", state);
      setFormGeoField("state_code", stateCode);
      setFormGeoField("gst_state_code", gstStateCode);
      setFormGeoField("country_name", country);
      setFormGeoField("country", country);
      setFormGeoField("country_of_origin", country);
      setFormGeoField("country_origin", country);
      setFormGeoField("country_iso", countryIso);
      setFormGeoField("currency_code", currency);
      setFormGeoField("currency", currency);

      const formRoot = $el("form") || host;
      try { window.erpMissingTracker?.rescan?.(formRoot); } catch {}
      completionNav?.refresh();
    }

    async function applyPinSelection(field, rec) {
      const pinCode = String(rec?.code || rec?.meta?.pin_code || rec?.name || "").trim();
      const input = $el(field.key);
      fieldValues[field.key] = pinCode;
      fieldValues[`${field.key}_id`] = rec?.id ? String(rec.id) : "";
      fieldValues[`${field.key}_code`] = pinCode;
      if (input) {
        input.value = pinCode;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }
      updateFkHint(field);
      if (rec?.meta && typeof rec.meta === "object" && (rec.meta.district_name || rec.meta.city_name || rec.meta.state_name)) {
        applyPinGeoMetadata(rec.meta);
        return;
      }
      if (/^\d{6}$/.test(pinCode)) {
        try {
          const g = await apiFetch(`/api/geo/pincode/${encodeURIComponent(pinCode)}?dbOnly=1`);
          if (g && g.success !== false) {
            applyPinGeoMetadata(g);
            return;
          }
        } catch (err) {
          notice(err?.message || `Add PIN ${pinCode} in PIN-01 first`, "err");
        }
      }
      const formRoot = $el("form") || host;
      try { window.erpMissingTracker?.rescan?.(formRoot); } catch {}
      completionNav?.refresh();
    }

    function applySelectedLookup(field, rec) {
      if (!field || !rec) return;
      const input = $el(field.key);
      if (field.type === "multicombo") {
        const storedVal = field.lookup === "pin_code" ? (rec.code || rec.name) : rec.name;
        if (!Array.isArray(fieldValues[field.key])) fieldValues[field.key] = [];
        if (!fieldValues[field.key].includes(storedVal)) fieldValues[field.key].push(storedVal);
        if (input) input.value = "";
        renderChips(field);
      } else if (field.lookup === "pin_code") {
        applyPinSelection(field, rec);
        return;
      } else {
        fieldValues[field.key] = rec.name;
        fieldValues[`${field.key}_id`] = String(rec.id);
        fieldValues[`${field.key}_code`] = rec.code || "";
        if (input) input.value = rec.name;
        updateFkHint(field);
      }
      completionNav?.refresh();
    }

    async function launchQuickCreateForField(field, initialName = "", depHint = null) {
      const target = field?.lookup || depHint?.target || depHint?.masterSlug || depHint?.masterCode;
      if (!target) {
        const msg = "Cannot open Quick-Create: missing target master.";
        console.error("[STD-MST]", msg);
        notice(msg, "err");
        return null;
      }
      const cap = window.erpMasterRelEngine?.getCreateCapability?.(target);
      if (typeof window.openQuickCreateMaster !== "function") {
        const msg = `Quick-Create handler is unavailable for "${target}".`;
        console.error("[STD-MST]", msg);
        notice(msg, "err");
        return null;
      }
      const created = await window.openQuickCreateMaster(target, {
        initialName,
        parentContext: `${schema.title} → ${field?.label || depHint?.fieldLabel || cap?.title || target}`,
        onError: (msg) => notice(msg, "err")
      });
      if (created?.id) {
        if (field) {
          applySelectedLookup(field, created);
        }
        await loadOptions();
        notice(`Created & linked ${cap?.title || target}: ${created.display || created.name}`, "ok");
      }
      return created;
    }

    function renderDependenciesPanel() {
      const panel = $el("depsPanel");
      if (!panel) return;
      if (fcnApi?.renderParentStrip) {
        fcnApi.renderParentStrip(panel, dependencies, {
          parentTitle: schema.title,
          onOpenParent: (k) => openSupportingMaster(k),
          onCreateParent: (target, fKey, fLbl) => {
            const field = schema.fields.find((f) => f.key === fKey) || null;
            launchQuickCreateForField(field, "", {
              target,
              masterCode: target,
              fieldKey: fKey,
              fieldLabel: fLbl
            });
          }
        });
        return;
      }
      if (!dependencies.length) {
        panel.hidden = true;
        panel.replaceChildren();
        return;
      }
      panel.hidden = false;
    }

    const lookupTimers = new Map();

    async function openComboDropdown(field) {
      const input = $el(field.key);
      const dd = $el(`${field.key}_dd`);
      if (!input || !dd) return;
      const qRaw = input.value.trim();
      const q = qRaw.toLowerCase();

      // Dynamic server-side ID / Code / Name lookup for supporting master fields
      if (field.lookup) {
        try {
          const lkpLimit = field.lookup === "pin_code" ? "&limit=30" : "";
          const res = await apiFetch(`/api/std-masters/lookup/${encodeURIComponent(field.lookup)}?q=${encodeURIComponent(qRaw)}&includeInactive=1${lkpLimit}`);
          const recs = Array.isArray(res.records) ? res.records : [];
          if (dd.closest(".smx-shell") && document.activeElement !== input && dd.hidden) return;
          const currentSelected =
            field.type === "multicombo"
              ? new Set((fieldValues[field.key] || []).map((x) => String(x).toLowerCase()))
              : new Set();

          dd.replaceChildren();
          recs
            .filter((r) => {
              const cmpVal = field.lookup === "pin_code" ? (r.code || r.name) : r.name;
              return !currentSelected.has(String(cmpVal).toLowerCase());
            })
            .slice(0, 20)
            .forEach((r) => {
              const isInact = r.status === "INACTIVE";
              const b = document.createElement("button");
              b.type = "button";
              b.className = `smx-dd-opt is-rich${isInact ? " is-disabled" : ""}`;
              const pinSub = field.lookup === "pin_code" && r.meta
                ? [r.meta.district_name || r.meta.city_name, r.meta.state_code || r.meta.state_name].filter(Boolean).join(", ")
                : "";
              const labelTxt = pinSub ? `${r.name} (${pinSub})` : r.name;
              b.innerHTML = `<span class="smx-dd-main"><span class="smx-dd-code">${esc(r.code || "#" + r.id)}</span>| ${esc(labelTxt)}</span><span class="smx-dd-meta">#${esc(r.id)}${isInact ? " · INACTIVE" : ""}</span>`;
              b.onmousedown = (e) => e.preventDefault();
              b.onclick = () => {
                if (isInact) {
                  notice(`"${r.display}" is INACTIVE. Please select an Active record or activate it first.`, "err");
                  return;
                }
                applySelectedLookup(field, r);
                dd.hidden = true;
                input.setAttribute("aria-expanded", "false");
              };
              dd.append(b);
            });

          if (!recs.length) {
            const empty = document.createElement("div");
            empty.className = "smx-dd-opt is-disabled";
            empty.textContent = qRaw
              ? `No matching records for "${qRaw}" (searched ID, Code & Name)`
              : "No records in supporting master yet.";
            dd.append(empty);
          }

          // Always offer "+ Create New <Parent Master>" when relationship permits
          const cap = window.erpMasterRelEngine?.getCreateCapability?.(field.lookup);
          if (cap?.allowed) {
            const cb = document.createElement("button");
            cb.type = "button";
            cb.className = "smx-dd-opt is-create";
            cb.textContent = `+ Create New ${cap.title}${qRaw ? ` ("${qRaw}")` : ""}`;
            cb.onmousedown = (e) => e.preventDefault();
            cb.onclick = () => {
              dd.hidden = true;
              input.setAttribute("aria-expanded", "false");
              launchQuickCreateForField(field, qRaw, null);
            };
            dd.append(cb);
          }

          const hasItems = dd.children.length > 0;
          dd.hidden = !hasItems;
          input.setAttribute("aria-expanded", hasItems ? "true" : "false");
          if (hasItems) dd.querySelector(".smx-dd-opt:not(.is-disabled)")?.classList.add("is-hi");
          return;
        } catch (err) {
          dd.replaceChildren();
          const errDiv = document.createElement("div");
          errDiv.className = "smx-dd-opt is-disabled";
          errDiv.textContent = `Lookup error: ${err?.message || "Unable to load supporting master records"}`;
          dd.append(errDiv);
          const cap = window.erpMasterRelEngine?.getCreateCapability?.(field.lookup);
          if (cap?.allowed) {
            const cb = document.createElement("button");
            cb.type = "button";
            cb.className = "smx-dd-opt is-create";
            cb.textContent = `+ Create New ${cap.title}${qRaw ? ` ("${qRaw}")` : ""}`;
            cb.onmousedown = (e) => e.preventDefault();
            cb.onclick = () => {
              dd.hidden = true;
              input.setAttribute("aria-expanded", "false");
              launchQuickCreateForField(field, qRaw, null);
            };
            dd.append(cb);
          }
          dd.hidden = false;
          input.setAttribute("aria-expanded", "true");
          return;
        }
      }

      const source = optionsMap[field.key] || field.options || [];
      const currentSelected =
        field.type === "multicombo"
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
            renderChips(field);
          } else {
            fieldValues[field.key] = val;
            input.value = val;
          }
          dd.hidden = true;
          input.setAttribute("aria-expanded", "false");
          completionNav?.refresh();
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
              renderChips(field);
            } else {
              fieldValues[field.key] = qRaw;
              input.value = qRaw;
            }
            dd.hidden = true;
            input.setAttribute("aria-expanded", "false");
            completionNav?.refresh();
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
      if (hasItems) dd.querySelector(".smx-dd-opt")?.classList.add("is-hi");
    }

    schema.fields.forEach((f) => {
      if (f.type === "combo" || f.type === "multicombo") {
        const inp = $el(f.key);
        const btn = $el(`${f.key}_btn`);
        const dd = $el(`${f.key}_dd`);
        if (btn) {
          btn.onmousedown = (e) => e.preventDefault();
          btn.onclick = () => {
            if (!dd.hidden) {
              dd.hidden = true;
              inp.setAttribute("aria-expanded", "false");
              return;
            }
            inp.focus();
            openComboDropdown(f);
          };
        }
        if (f.lookup) {
          const comboRow = inp.closest(".smx-combo-row");
          const sBtn = comboRow?.querySelector(`[data-fk-search="${f.key}"]`);
          const cBtn = comboRow?.querySelector(`[data-fk-create="${f.key}"]`);
          if (sBtn) {
            sBtn.onmousedown = (e) => e.preventDefault();
            sBtn.onclick = (e) => {
              e.preventDefault();
              e.stopPropagation();
              inp.focus();
              openComboDropdown(f);
            };
          }
          if (cBtn) {
            cBtn.onmousedown = (e) => e.preventDefault();
            cBtn.onclick = (e) => {
              e.preventDefault();
              e.stopPropagation();
              launchQuickCreateForField(f, "", null);
            };
          }
        }
        inp.addEventListener("focus", () => openComboDropdown(f));
        inp.addEventListener("input", () => {
          if (f.type === "combo") {
            fieldValues[f.key] = inp.value.trim();
            if (f.lookup) {
              fieldValues[`${f.key}_id`] = "";
              fieldValues[`${f.key}_code`] = "";
              updateFkHint(f);
            }
          }
          clearTimeout(lookupTimers.get(f.key));
          lookupTimers.set(f.key, setTimeout(() => openComboDropdown(f), f.lookup ? 160 : 0));
        });
        inp.addEventListener("blur", () =>
          setTimeout(() => {
            if (dd) dd.hidden = true;
            inp.setAttribute("aria-expanded", "false");
          }, 160)
        );
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && dd) {
            dd.hidden = true;
            inp.setAttribute("aria-expanded", "false");
            return;
          }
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
        const val = row ? row.data?.[f.key] : f.def ?? "";
        if (f.type === "multicombo") {
          fieldValues[f.key] = Array.isArray(val)
            ? [...val]
            : val
              ? String(val)
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean)
              : [];
          if (el) el.value = "";
          renderChips(f);
        } else if (f.type === "combo") {
          const savedCode = row ? (row.data?.[`${f.key}_code`] || "") : "";
          const displayVal = f.lookup === "pin_code"
            ? (/^\d{6}$/.test(String(val || "").trim()) ? String(val).trim() : (savedCode || val || ""))
            : (val || "");
          fieldValues[f.key] = displayVal;
          fieldValues[`${f.key}_id`] = row ? (row.data?.[`${f.key}_id`] || "") : "";
          fieldValues[`${f.key}_code`] = savedCode || (f.lookup === "pin_code" && /^\d{6}$/.test(String(displayVal)) ? String(displayVal) : "");
          if (el) el.value = displayVal;
          updateFkHint(f);
        } else if (el) {
          el.value = f.type === "date" ? toIsoDateInput(val) : (val ?? "");
        }
      });
      $el("status").value = row?.status || "ACTIVE";
      $el("effective_date").value = toIsoDateInput(row?.effective_date);
      $el("evidence_ref").value = row?.evidence_ref || "";
      $el("remarks").value = row?.remarks || "";
      const modeTxt = row ? "Edit Record" : "New Record";
      const idTxt = row ? `${schema.idLabel}: #${row.record_id}` : `${schema.idLabel}: Auto`;
      const stTxt = row?.status || "ACTIVE";
      if ($el("mode")) $el("mode").textContent = modeTxt;
      if ($el("heading")) $el("heading").textContent = row ? `Edit: ${row.record_name}` : `New ${shortName}`;
      if ($el("idBox")) $el("idBox").textContent = idTxt;
      fcnApi?.applyStatusPill?.($el("uniStatusPill"), { mode: modeTxt, idText: idTxt, status: stTxt });
      $el("delBtn").disabled = !row || row.status === "INACTIVE";
      $el("delOneBtn").disabled = !row;
      $el("tbody")?.querySelectorAll("tr[data-id]").forEach((tr) => {
        tr.classList.toggle("is-active", Number(tr.dataset.id) === Number(row?.record_id));
      });
      completionNav?.reset({ revealMissing: false });
    }

    function collectPayload(overrideStatus) {
      const data = {};
      for (const f of schema.fields) {
        if (f.type === "multicombo") {
          data[f.key] = Array.isArray(fieldValues[f.key]) ? [...fieldValues[f.key]] : [];
        } else if (f.type === "combo") {
          const inp = $el(f.key);
          data[f.key] = (inp?.value ?? fieldValues[f.key] ?? "").trim();
          if (f.lookup) {
            if (fieldValues[`${f.key}_id`]) data[`${f.key}_id`] = fieldValues[`${f.key}_id`];
            if (fieldValues[`${f.key}_code`]) data[`${f.key}_code`] = fieldValues[`${f.key}_code`];
          }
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

    function renderTable() {
      const tbody = $el("tbody");
      if (!tbody) return;
      tbody.replaceChildren();
      const activeCount = rows.filter((r) => r.status === "ACTIVE").length;
      const draftCount = rows.filter((r) => r.status === "DRAFT").length;
      const displayTotal = Math.max(totalCount, rows.length);
      const startNum = rows.length ? ((currentPage - 1) * pageSize) + 1 : 0;
      const endNum = rows.length ? startNum + rows.length - 1 : 0;
      $el("topCount").textContent = `${displayTotal.toLocaleString("en-IN")} Record${displayTotal === 1 ? "" : "s"}`;
      $el("foot").textContent = displayTotal > rows.length
        ? `Showing ${startNum.toLocaleString("en-IN")}–${endNum.toLocaleString("en-IN")} of ${displayTotal.toLocaleString("en-IN")} record(s) · ${activeCount} active on page${draftCount ? ` · ${draftCount} draft` : ""}`
        : `${displayTotal.toLocaleString("en-IN")} record(s) · ${activeCount} active${draftCount ? ` · ${draftCount} draft` : ""}`;
      if ($el("pageInfo")) $el("pageInfo").textContent = `Page ${currentPage} of ${totalPages}`;
      if ($el("prevPageBtn")) $el("prevPageBtn").disabled = currentPage <= 1;
      if ($el("nextPageBtn")) $el("nextPageBtn").disabled = currentPage >= totalPages;

      if (!rows.length) {
        const tr = document.createElement("tr");
        tr.className = "smx-empty-row";
        tr.innerHTML = `<td colspan="${totalColCount}"><p>No records found. Add a record using the Entry Form or upload an Excel file.</p><button type="button" class="smx-btn is-save" id="${uid}_emptyAddBtn">+ Add First Record</button></td>`;
        tbody.append(tr);
        $el("emptyAddBtn")?.addEventListener("click", () => {
          notice("");
          fillForm(null);
          switchView("form", true);
        });
        updateBulkBtn();
        return;
      }

      const rowOffset = (currentPage - 1) * pageSize;
      rows.forEach((r, idx) => {
        const idNum = Number(r.record_id);
        const tr = document.createElement("tr");
        tr.dataset.id = String(idNum);
        tr.tabIndex = 0;
        if (window.erpMissingTracker?.computeRecordCompleteness) {
          const comp = window.erpMissingTracker.computeRecordCompleteness(schema.fields, r, ["status", "effective_date", "evidence_ref", "remarks"]);
          tr.dataset.erpFilled = String(comp.filled);
          tr.dataset.erpTotal = String(comp.total);
          tr.dataset.erpReqMissing = String(comp.reqMissing);
        }
        if (selected && Number(selected.record_id) === idNum) tr.classList.add("is-active");
        const dataCells = regCols
          .map((f) => {
            const raw = f.type === "date" ? (toIsoDateInput(r.data?.[f.key]) || "—") : formatCellValue(r.data?.[f.key]);
            return `<td class="${f.type === "number" ? "is-num" : ""}" title="${esc(raw)}">${esc(raw)}</td>`;
          })
          .join("");
        const statusVal = r.status || "ACTIVE";
        const stCls = statusVal === "ACTIVE" ? "is-active" : (statusVal === "DRAFT" ? "is-draft" : "is-inactive");
        tr.innerHTML = `
          <td class="col-num">${rowOffset + idx + 1}</td>
          <td class="col-chk"><input type="checkbox" id="select_smx_${esc(slug)}_${idNum}" name="select_smx_${esc(slug)}_${idNum}" class="smx-row-chk" aria-label="Select record ${esc(r.record_code)}" ${selectedIds.has(idNum) ? "checked" : ""}></td>
          <td class="col-code" title="${esc(r.record_code)}">${esc(r.record_code)}</td>
          <td class="col-name" title="${esc(r.record_name)}">${esc(r.record_name)}</td>
          ${dataCells}
          <td class="col-status">
            <select class="erp-row-status-sel ${stCls}" data-row-status="${idNum}" aria-label="Status for ${esc(r.record_code)}">
              <option value="ACTIVE"${statusVal === "ACTIVE" ? " selected" : ""}>ACTIVE</option>
              <option value="DRAFT"${statusVal === "DRAFT" ? " selected" : ""}>DRAFT</option>
              <option value="INACTIVE"${statusVal === "INACTIVE" ? " selected" : ""}>INACTIVE</option>
            </select>
          </td>
          <td>${esc(toIsoDateInput(r.effective_date) || "—")}</td>
          <td title="${esc(r.evidence_ref || "")}">${esc(r.evidence_ref || "—")}</td>
          <td title="${esc(r.remarks || "")}">${esc(r.remarks || "—")}</td>
          <td class="col-actions"><button type="button" class="smx-btn smx-btn-sm" data-edit="${idNum}" aria-label="Edit ${esc(r.record_name)}">Edit</button></td>
        `;
        const rowStatusSel = tr.querySelector(`[data-row-status="${idNum}"]`);
        if (rowStatusSel) {
          rowStatusSel.addEventListener("click", (e) => e.stopPropagation());
          rowStatusSel.addEventListener("change", async (e) => {
            e.stopPropagation();
            const nextStatus = String(rowStatusSel.value || "ACTIVE").toUpperCase();
            rowStatusSel.disabled = true;
            try {
              const res = await apiFetch(`/api/std-masters/${slug}/bulk-status`, {
                method: "POST",
                body: JSON.stringify({ ids: [idNum], status: nextStatus })
              });
              notice(res.message || `${r.record_code} changed to ${nextStatus}.`, "ok");
              await loadList();
            } catch (err) {
              rowStatusSel.value = statusVal;
              notice(err?.message || "Failed to update status", "err");
            } finally {
              rowStatusSel.disabled = false;
            }
          });
        }
        const chkCell = tr.querySelector(".col-chk");
        const chk = tr.querySelector(".smx-row-chk");
        chkCell.addEventListener("click", (e) => e.stopPropagation());
        chk.addEventListener("click", (e) => {
          e.stopPropagation();
          const checked = chk.checked;
          if (e.shiftKey && lastCheckedIdx >= 0 && lastCheckedIdx !== idx) {
            const [from, to] = lastCheckedIdx < idx ? [lastCheckedIdx, idx] : [idx, lastCheckedIdx];
            for (let i = from; i <= to; i++) {
              const rid = Number(rows[i].record_id);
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
          fillForm(r);
          switchView("form", true);
        });
        tr.addEventListener("click", (e) => {
          if (e.target.closest(".col-chk, .col-status, input.smx-row-chk, select.erp-row-status-sel")) return;
          notice("");
          fillForm(r);
          switchView("form", true);
        });
        tr.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            notice("");
            fillForm(r);
            switchView("form", true);
          }
        });
        tbody.append(tr);
      });
      updateBulkBtn();
    }

    async function loadOptions() {
      try {
        const optRes = await apiFetch(`/api/std-masters/${slug}/options`);
        optionsMap = optRes.options || {};
        dependencies = Array.isArray(optRes.dependencies) ? optRes.dependencies : [];
        childDependents = [];
        renderDependenciesPanel();
      } catch {
        optionsMap = {};
        dependencies = [];
        childDependents = [];
        renderDependenciesPanel();
      }
    }

    async function loadList() {
      const seq = ++listLoadSeq;
      try {
        const q = encodeURIComponent($el("search").value.trim());
        const st = encodeURIComponent($el("statusFilter").value);
        const d = await apiFetch(`/api/std-masters/${slug}?q=${q}&status=${st}&page=${currentPage}&limit=${pageSize}`);
        if (seq !== listLoadSeq) return false;
        rows = Array.isArray(d.rows) ? d.rows : [];
        totalCount = Number.isFinite(Number(d.totalCount)) ? Number(d.totalCount) : rows.length;
        currentPage = Number.isFinite(Number(d.page)) && Number(d.page) >= 1 ? Number(d.page) : currentPage;
        pageSize = Number.isFinite(Number(d.limit)) && Number(d.limit) >= 1 ? Number(d.limit) : pageSize;
        totalPages = Number.isFinite(Number(d.totalPages)) && Number(d.totalPages) >= 1 ? Number(d.totalPages) : Math.max(1, Math.ceil(totalCount / pageSize));
        const valid = new Set(rows.map((r) => Number(r.record_id)));
        selectedIds = new Set([...selectedIds].filter((id) => valid.has(id)));
        renderTable();
        return true;
      } catch (err) {
        if (seq !== listLoadSeq) return false;
        notice(err.message, "err");
        return false;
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
        const saved = rows.find((x) => Number(x.record_id) === Number(res.row.record_id)) || res.row;
        fillForm(saved);
        try {
          window.dispatchEvent(new CustomEvent("erp:master-updated", { detail: { target: slug, record: saved } }));
        } catch {}
        notice(
          `${overrideStatus === "DRAFT" ? "Draft saved" : "Record saved"}: ${saved.record_code} — ${saved.record_name}`,
          "ok"
        );
      } catch (err) {
        if (overrideStatus !== "DRAFT") completionNav?.revealMissing();
        notice(err.message, "err");
      }
    }

    // View switches & toolbar actions
    $el("tabForm").onclick = () => switchView("form", true);
    $el("tabReg").onclick = () => switchView("register");
    $el("backToRegBtn").onclick = () => switchView("register");
    $el("addFromRegBtn").onclick = () => {
      notice("");
      fillForm(null);
      switchView("form", true);
    };
    $el("refreshBtn").onclick = async () => {
      const btn = $el("refreshBtn");
      try {
        notice("");
        await window.runWithButtonRefresh(btn, () => loadList());
      } catch (err) {
        notice(err?.message || "Refresh failed. Please retry.", "err");
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.dataset.busy = "";
          btn.removeAttribute("aria-busy");
          btn.classList.remove("is-refreshing", "is-refresh-burst");
          btn.querySelector(".erp-refresh-icon")?.classList.remove("is-spinning", "spin");
        }
      }
    };
    const bulkDeactivate = async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      try {
        let done = 0;
        for (const id of ids) {
          await apiFetch(`/api/std-masters/${slug}?id=${id}`, { method: "DELETE" });
          done++;
        }
        selectedIds.clear();
        await loadList();
        notice(`${done} record(s) marked INACTIVE.`, "ok");
      } catch (err) {
        notice(err.message, "err");
      }
    };

    const bulkHardDelete = async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      const ok = window.erpBulkSelect?.confirmDelete
        ? await window.erpBulkSelect.confirmDelete({
            title: `Delete Selected ${schema.title} Records`,
            count: ids.length,
            unit: "record",
            note: "This permanently deletes the selected record(s) from the register.",
            confirmLabel: "Delete Permanently"
          })
        : true;
      if (!ok) return;
      try {
        const res = await apiFetch(`/api/std-masters/${slug}/bulk-delete`, {
          method: "POST",
          body: JSON.stringify({ ids })
        });
        const skippedList = Array.isArray(res?.skipped) ? res.skipped : [];
        const skippedSet = new Set(skippedList.map((x) => Number(x?.id)));
        ids.forEach((id) => {
          if (!skippedSet.has(Number(id))) selectedIds.delete(Number(id));
        });
        if (selected && ids.includes(Number(selected.record_id)) && !skippedSet.has(Number(selected.record_id))) fillForm(null);
        await loadList();
        const delCnt = Number(res?.deletedCount || 0);
        const reason = skippedList[0]?.reason ? ` (${skippedList[0].reason})` : "";
        notice((res.message || `Deleted ${delCnt} record(s).`) + (skippedList.length ? reason : ""), delCnt > 0 && !skippedList.length ? "ok" : "err");
      } catch (err) {
        notice(err.message, "err");
      }
    };

    $el("checkAll").onchange = (e) => {
      if (e.target.checked) rows.forEach((r) => selectedIds.add(Number(r.record_id)));
      else selectedIds.clear();
      lastCheckedIdx = -1;
      updateBulkBtn();
    };
    $el("bulkClearBtn").onclick = () => {
      selectedIds.clear();
      lastCheckedIdx = -1;
      updateBulkBtn();
    };
    const bulkChangeStatus = async (nextStatus, applyAllWhenEmpty = false) => {
      const status = String(nextStatus || "").toUpperCase();
      if (!["ACTIVE", "DRAFT", "INACTIVE"].includes(status)) return;
      const targetIds = selectedIds.size
        ? [...selectedIds]
        : (applyAllWhenEmpty ? rows.map((r) => Number(r.record_id)).filter((n) => n > 0) : []);
      if (!targetIds.length) return;
      const scopeDesc = selectedIds.size
        ? `${targetIds.length} selected record(s)`
        : `ALL ${targetIds.length} visible record(s)`;
      const ok = (!selectedIds.size && applyAllWhenEmpty && window.erpBulkSelect?.confirmAction)
        ? await window.erpBulkSelect.confirmAction({
            title: `Change Status to ${status}`,
            message: `No checkboxes are ticked. Change status of ${scopeDesc} in ${schema.title} to ${status}?`,
            confirmLabel: `Set All to ${status}`
          })
        : true;
      if (!ok) return;
      const toolbarBtn = $el("bulkStatusBtn");
      const barBtn = $el("bulkBarStatusBtn");
      const toolbarSel = $el("bulkStatusSel");
      const barSel = $el("bulkBarStatusSel");
      const prevToolbarText = toolbarBtn ? toolbarBtn.textContent : "";
      const prevBarText = barBtn ? barBtn.textContent : "";
      if (toolbarBtn) { toolbarBtn.disabled = true; toolbarBtn.textContent = "Updating..."; }
      if (barBtn) { barBtn.disabled = true; barBtn.textContent = "Updating..."; }
      if (toolbarSel) toolbarSel.disabled = true;
      if (barSel) barSel.disabled = true;
      try {
        const res = await apiFetch(`/api/std-masters/${slug}/bulk-status`, {
          method: "POST",
          body: JSON.stringify({ ids: targetIds, status })
        });
        selectedIds.clear();
        await loadList();
        notice(res.message || `Updated ${res.updatedCount ?? targetIds.length} record(s) to ${status}.`, "ok");
      } catch (err) {
        notice(err?.message || `Failed to change status to ${status}`, "err");
      } finally {
        if (toolbarBtn) { toolbarBtn.textContent = prevToolbarText; toolbarBtn.disabled = false; }
        if (barBtn) { barBtn.textContent = prevBarText; barBtn.disabled = false; }
        if (toolbarSel) toolbarSel.disabled = false;
        if (barSel) barSel.disabled = false;
        updateBulkBtn();
      }
    };

    $el("bulkStatusBtn").onclick = () => bulkChangeStatus($el("bulkStatusSel")?.value, true);
    $el("bulkBarStatusBtn").onclick = () => bulkChangeStatus($el("bulkBarStatusSel")?.value, false);
    $el("bulkDeactBtn").onclick = bulkDeactivate;
    $el("bulkBarDeactBtn").onclick = bulkDeactivate;
    $el("bulkDelBtn").onclick = bulkHardDelete;
    $el("bulkBarDelBtn").onclick = bulkHardDelete;

    $el("form").onsubmit = (e) => {
      e.preventDefault();
      saveRecord(null);
    };
    $el("status").onchange = () => {
      const modeTxt = selected ? "Edit Record" : "New Record";
      const idTxt = selected ? `${schema.idLabel}: #${selected.record_id}` : `${schema.idLabel}: Auto`;
      fcnApi?.applyStatusPill?.($el("uniStatusPill"), { mode: modeTxt, idText: idTxt, status: $el("status").value || "ACTIVE" });
    };
    const clearFormAndFocus = () => {
      notice("");
      fillForm(null);
      const firstKey = schema.fields[0]?.key;
      if (firstKey) $el(firstKey)?.focus();
    };
    $el("draftBtn").onclick = () => saveRecord("DRAFT");
    $el("newBtn").onclick = clearFormAndFocus;
    $el("scSaveBtn").onclick = () => {
      if (activeView !== "form") switchView("form", true);
      saveRecord(null);
    };
    $el("scDraftBtn").onclick = () => {
      if (activeView !== "form") switchView("form", true);
      saveRecord("DRAFT");
    };
    $el("scNewBtn").onclick = () => {
      switchView("form", true);
      clearFormAndFocus();
    };
    $el("scPrintBtn").onclick = () => {
      if (activeView !== "form") switchView("form", true);
      fcnApi?.printMasterSheet?.();
    };
    $el("scClearBtn").onclick = () => {
      if (activeView === "form") clearFormAndFocus();
    };
    $el("scRegBtn").onclick = () => switchView("register");
    $el("subTplBtn").onclick = () => $el("tplBtn")?.click();
    $el("subImpBtn").onclick = () => $el("impBtn")?.click();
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
    $el("delOneBtn").onclick = async () => {
      if (!selected) return;
      const ok = window.erpBulkSelect?.confirmDelete
        ? await window.erpBulkSelect.confirmDelete({
            title: `Delete ${shortName}`,
            count: 1,
            unit: "record",
            note: `Permanently delete "${selected.record_code} — ${selected.record_name}"?`,
            confirmLabel: "Delete Permanently"
          })
        : true;
      if (!ok) return;
      try {
        await apiFetch(`/api/std-masters/${slug}?id=${selected.record_id}&hard=1`, { method: "DELETE" });
        selectedIds.delete(Number(selected.record_id));
        await loadList();
        fillForm(null);
        switchView("register");
        notice("Record deleted permanently.", "ok");
      } catch (err) {
        notice(err.message, "err");
      }
    };
    $el("search").oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        currentPage = 1;
        loadList();
      }, 200);
    };
    $el("statusFilter").onchange = () => {
      currentPage = 1;
      loadList();
    };
    if ($el("pageSize")) {
      $el("pageSize").onchange = () => {
        const nextSize = Number($el("pageSize").value) || 50;
        pageSize = Math.min(Math.max(nextSize, 1), 100);
        currentPage = 1;
        loadList();
      };
    }
    if ($el("prevPageBtn")) {
      $el("prevPageBtn").onclick = () => {
        if (currentPage <= 1) return;
        currentPage--;
        loadList();
      };
    }
    if ($el("nextPageBtn")) {
      $el("nextPageBtn").onclick = () => {
        if (currentPage >= totalPages) return;
        currentPage++;
        loadList();
      };
    }
    const cleanupTcodeJump = fcnApi?.mountUnifiedTcodeJump?.($el("tcodeForm"), $el("shell")) || null;
    $el("guideBtn")?.addEventListener("click", () => {
      window.erpMasterGuide?.open?.(schema.code);
    });
    $el("closeBtn").onclick = () => {
      try {
        const prev = JSON.parse(sessionStorage.getItem("raja_erp_last_master") || "null");
        sessionStorage.setItem("raja_erp_last_master", JSON.stringify({
          code: schema.code,
          slug: schema.slug,
          group: (prev && prev.code === schema.code && prev.group) ? prev.group : String(schema.group || ""),
          title: schema.title,
          closedAt: Date.now()
        }));
      } catch {}
      cleanupTcodeJump?.();
      completionNav?.destroy();
      wm.close(winCode);
    };

    // Excel Template (Blank & Sample), 4-Mode Export & Import History
    $el("tplBlankBtn").onclick = () =>
      downloadFile(`/api/std-masters/${slug}/excel/template?mode=blank`, `${schema.code}_${slug}_Blank_Template.xlsx`).catch((e) =>
        notice(e.message, "err")
      );
    $el("tplBtn").onclick = () =>
      downloadFile(`/api/std-masters/${slug}/excel/template?mode=sample`, `${schema.code}_${slug}_Sample_Template.xlsx`).catch((e) =>
        notice(e.message, "err")
      );

    const expMenu = $el("expMenu");
    $el("expBtn").onclick = (e) => {
      e.stopPropagation();
      expMenu.hidden = !expMenu.hidden;
    };
    expMenu.querySelectorAll("button[data-exp-scope]").forEach((btn) => {
      btn.onclick = () => {
        expMenu.hidden = true;
        const scope = btn.dataset.expScope;
        const q = encodeURIComponent($el("search").value.trim());
        const st = encodeURIComponent($el("statusFilter").value);
        const lbl = scope.charAt(0).toUpperCase() + scope.slice(1);
        downloadFile(
          `/api/std-masters/${slug}/excel/export?scope=${scope}&q=${q}&status=${st}`,
          `${schema.code}_${slug}_${lbl}_Export.xlsx`
        ).catch((err) => notice(err.message, "err"));
      };
    });
    const onDocClick = (e) => {
      const shell = $el("shell");
      if (!shell || !shell.isConnected) {
        document.removeEventListener("click", onDocClick);
        return;
      }
      if (!e.target.closest?.(".smx-exp-wrap")) expMenu.hidden = true;
    };
    document.addEventListener("click", onDocClick);

    const histModal = $el("histModal");
    const openHistory = async () => {
      histModal.hidden = false;
      $el("histBody").innerHTML = "Loading import history...";
      try {
        const res = await apiFetch(`/api/std-masters/${slug}/import-history`);
        const hRows = res.rows || [];
        if (!hRows.length) {
          $el("histBody").innerHTML = `<div style="padding:20px;text-align:center;color:#64748b;">No Excel imports recorded for ${esc(schema.title)} yet.</div>`;
          return;
        }
        $el("histBody").innerHTML = `
          <table class="smx-hist-table">
            <thead><tr>
              <th>Date</th><th>File</th><th>Mode</th><th>Status</th><th>Total</th><th>Parsed</th><th>Added</th><th>Updated</th><th>Skipped</th><th>Failed</th><th>Chunks</th><th>By</th><th>Errors</th>
            </tr></thead>
            <tbody>
              ${hRows
                .map(
                  (h) => {
                    const tot = Number(h.total_rows ?? 0);
                    const par = Number(h.parsed_rows ?? tot);
                    const ins = Number(h.inserted_rows ?? h.inserted_count ?? 0);
                    const upd = Number(h.updated_rows ?? h.updated_count ?? 0);
                    const skp = Number(h.skipped_rows ?? h.skipped_count ?? 0);
                    const fld = Number(h.failed_rows ?? h.error_count ?? 0);
                    const cc = Number(h.chunk_count ?? 1);
                    const dc = Number(h.completed_chunks ?? cc);
                    const fc = Number(h.failed_chunks ?? 0);
                    const stCls = h.batch_status === "COMPLETED" ? "color:#15803d;" : (h.batch_status === "PARTIAL" ? "color:#b45309;" : (h.batch_status === "FAILED" ? "color:#b91c1c;" : "color:#0369a1;"));
                    return `<tr>
                      <td style="white-space:nowrap;font-family:'Roboto Mono',monospace;font-size:11px;">${esc(new Date(h.created_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" }))}</td>
                      <td><strong>${esc(h.file_name)}</strong></td>
                      <td>${esc(h.import_mode)}</td>
                      <td style="${stCls}font-weight:700;">${esc(h.batch_status)}</td>
                      <td>${tot}</td>
                      <td>${par}</td>
                      <td style="color:#15803d;font-weight:700;">${ins}</td>
                      <td style="color:#0369a1;font-weight:700;">${upd}</td>
                      <td>${skp}</td>
                      <td style="color:${fld ? "#b91c1c" : "#64748b"};font-weight:700;">${fld}</td>
                      <td style="font-family:'Roboto Mono',monospace;font-size:11px;">${dc}/${cc}${fc ? ` (${fc} err)` : ""}</td>
                      <td>${esc(h.imported_by || "—")}</td>
                      <td>${fld > 0 ? `<button type="button" class="smx-btn smx-btn-sm" data-hist-err="${esc(h.batch_id)}" data-hist-file="${esc(h.file_name)}">↓ .xlsx</button>` : "—"}</td>
                    </tr>`;
                  }
                )
                .join("")}
            </tbody>
          </table>`;
        $el("histBody").querySelectorAll("button[data-hist-err]").forEach((btn) => {
          btn.onclick = () => {
            const bid = btn.dataset.histErr;
            downloadFile(
              `/api/std-masters/${slug}/import-history/${bid}/error-report`,
              `${schema.code}_Batch_${bid}_Errors.xlsx`
            ).catch((e) => notice(e.message, "err"));
          };
        });
      } catch (err) {
        $el("histBody").innerHTML = `<div class="smx-notice is-err">${esc(err.message)}</div>`;
      }
    };
    $el("histBtn").onclick = openHistory;
    $el("histX").onclick = () => { histModal.hidden = true; };
    $el("histClose").onclick = () => { histModal.hidden = true; };

    // Drag-and-Drop Chunked Upload Modal
    const IMPORT_CHUNK_SIZE = 25;
    let lastParsed = null;
    let lastErrorRows = [];
    let chunkState = null;
    const modal = $el("modal");
    const drop = $el("drop");
    const fileInput = $el("fileInput");
    const previewBox = $el("previewBox");
    const errDlBtn = $el("errDlBtn");
    const confirmImpBtn = $el("confirmImpBtn");
    const retryChunksBtn = $el("retryChunksBtn");

    function renderErrorsTableHtml(errs) {
      if (!Array.isArray(errs) || !errs.length) return "";
      const shown = errs.slice(0, 100);
      const more = errs.length > shown.length ? `<div class="smx-notice" style="margin-top:6px;">Showing first ${shown.length} of ${errs.length} error row(s). Click <strong>Download Error Report (.xlsx)</strong> for the complete list.</div>` : "";
      return `<table class="smx-err-table"><thead><tr><th>Row #</th><th>Category</th><th>Field</th><th>Entered Value</th><th>Error Description</th><th>Suggested Correction</th></tr></thead><tbody>` +
        shown.map((e) =>
          `<tr><td>${esc(e.row)}</td><td>${esc(e.category || "Validation")}</td><td>${esc(e.field || "—")}</td><td>${esc(e.enteredValue || e.code || "—")}</td><td>${esc(e.description || e.message)}</td><td>${esc(e.suggestion || "—")}</td></tr>`
        ).join("") + `</tbody></table>` + more;
    }

    function renderChunkProgress() {
      if (!chunkState) return;
      const done = chunkState.chunks.filter((c) => c.status === "ok" || c.status === "partial").length;
      const failed = chunkState.chunks.filter((c) => c.status === "failed").length;
      const total = chunkState.chunks.length;
      const pct = total ? Math.round(((done + failed) / total) * 100) : 100;
      const agg = chunkState.agg;
      const chipRows = chunkState.chunks.map((c) =>
        `<div class="smx-chunk-item is-${esc(c.status)}">
          <span>Chunk ${c.index + 1}/${total} (${c.rows.length} rows)</span>
          <strong>${c.status === "pending" ? "Queued" : (c.status === "running" ? "Uploading..." : (c.status === "failed" ? `FAILED: ${esc(c.error || "Retry needed")}` : `${c.inserted} added, ${c.updated} upd, ${c.skipped} skip, ${c.failed} err`))}</strong>
        </div>`
      ).join("");
      previewBox.hidden = false;
      previewBox.innerHTML = `
        <div class="smx-preview-summary">
          <span>File: ${esc(chunkState.fileName)} · Total: ${agg.totalRows} · Parsed: ${agg.parsedRows}</span>
          <span class="ok">Added: ${agg.inserted}</span>
          <span style="color:#0369a1;">Updated: ${agg.updated}</span>
          <span>Skipped: ${agg.skipped}</span>
          <span class="err">Failed: ${agg.errors.length}</span>
        </div>
        <div class="smx-prog-track"><div class="smx-prog-bar ${failed ? "has-err" : ""}" style="width:${pct}%;"></div></div>
        <div class="smx-chunk-list">${chipRows}</div>
        ${renderErrorsTableHtml(agg.errors)}
      `;
      lastErrorRows = agg.errors;
      errDlBtn.hidden = !(agg.errors.length > 0);
    }

    function closeModal() {
      modal.hidden = true;
      lastParsed = null;
      lastErrorRows = [];
      chunkState = null;
      previewBox.hidden = true;
      previewBox.replaceChildren();
      errDlBtn.hidden = true;
      if (retryChunksBtn) retryChunksBtn.hidden = true;
      confirmImpBtn.disabled = true;
      fileInput.value = "";
    }

    let uploadBusy = false;
    async function handleFile(file) {
      if (!file || uploadBusy) return;
      if (!file.name.toLowerCase().endsWith(".xlsx")) {
        notice("Please select a valid .xlsx Excel file.", "err");
        fileInput.value = "";
        return;
      }
      if (file.size > MAX_EXCEL_UPLOAD_BYTES) {
        const msg = "Excel file exceeds 5 MB limit. Please split it into smaller files and retry.";
        previewBox.hidden = false;
        previewBox.innerHTML = `<div class="smx-notice is-err">${esc(msg)}</div>`;
        notice(msg, "err");
        fileInput.value = "";
        confirmImpBtn.disabled = true;
        return;
      }
      const impBtn = $el("impBtn");
      uploadBusy = true;
      chunkState = null;
      if (retryChunksBtn) retryChunksBtn.hidden = true;
      drop.classList.add("is-loading");
      drop.setAttribute("aria-busy", "true");
      fileInput.disabled = true;
      confirmImpBtn.disabled = true;
      if (impBtn) {
        impBtn.disabled = true;
        impBtn.classList.add("is-refreshing");
      }
      previewBox.hidden = false;
      previewBox.innerHTML = `<div class="smx-notice">Reading and validating ${esc(file.name)}…</div>`;
      try {
        const b64 = arrayBufferToBase64(await file.arrayBuffer());
        const impStatus = $el("impStatus").value;
        const parsed = await apiFetch(`/api/std-masters/${slug}/excel/parse`, {
          method: "POST",
          body: JSON.stringify({ workbookBase64: b64, importStatus: impStatus })
        });
        lastParsed = { ...parsed, importStatus: impStatus, fileName: file.name };
        lastErrorRows = Array.isArray(parsed.errors) ? [...parsed.errors] : [];
        previewBox.hidden = false;
        const hdrInfo = parsed.headerRow > 1 ? ` · Headers: Row ${parsed.headerRow}` : "";
        let html = `<div class="smx-preview-summary">
          <span>File: ${esc(file.name)} · Sheet: ${esc(parsed.sheetName || "DATA")}${hdrInfo} · ${parsed.totalRows} rows</span>
          <span class="ok">New: ${parsed.newCount ?? parsed.validCount}</span>
          <span style="color:#0369a1;">Existing: ${parsed.existingCount ?? 0}</span>
          ${parsed.inFileDuplicateCount ? `<span style="color:#b45309;">In-file Dups: ${parsed.inFileDuplicateCount}</span>` : ""}
          <span class="err">Errors: ${parsed.errorCount}</span>
        </div>`;
        html += renderErrorsTableHtml(lastErrorRows);
        errDlBtn.hidden = !(lastErrorRows.length > 0);
        previewBox.innerHTML = html;
        confirmImpBtn.disabled = !(parsed.validCount > 0);
      } catch (err) {
        lastParsed = null;
        lastErrorRows = [];
        errDlBtn.hidden = true;
        previewBox.hidden = false;
        previewBox.innerHTML = `<div class="smx-notice is-err">${esc(err.message)}</div>`;
        confirmImpBtn.disabled = true;
      } finally {
        uploadBusy = false;
        fileInput.value = "";
        fileInput.disabled = false;
        drop.classList.remove("is-loading", "is-over");
        drop.removeAttribute("aria-busy");
        if (impBtn) {
          impBtn.disabled = false;
          impBtn.classList.remove("is-refreshing");
        }
      }
    }

    async function executeChunks(onlyFailed = false) {
      if (!chunkState) return;
      const targets = chunkState.chunks.filter((c) => onlyFailed ? c.status === "failed" : c.status === "pending");
      if (!targets.length) return;
      confirmImpBtn.disabled = true;
      if (retryChunksBtn) retryChunksBtn.hidden = true;
      confirmImpBtn.textContent = "Importing Chunks...";

      for (const ch of targets) {
        ch.status = "running";
        ch.error = "";
        renderChunkProgress();
        let succeeded = false;
        let lastErr = null;
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            const res = await apiFetch(`/api/std-masters/${slug}/excel/import-chunk`, {
              method: "POST",
              body: JSON.stringify({
                batchId: chunkState.batchId,
                chunkIndex: ch.index,
                rows: ch.rows,
                importStatus: chunkState.importStatus,
                conflictMode: chunkState.conflictMode,
                fileName: chunkState.fileName
              })
            });
            ch.inserted = Number(res.inserted || 0);
            ch.updated = Number(res.updated || 0);
            ch.skipped = Number(res.skipped || 0);
            ch.failed = Number(res.failed ?? res.errorCount ?? 0);
            ch.errors = Array.isArray(res.errors) ? res.errors : [];
            ch.status = ch.failed > 0 ? "partial" : "ok";
            chunkState.agg.inserted += ch.inserted;
            chunkState.agg.updated += ch.updated;
            chunkState.agg.skipped += ch.skipped;
            if (ch.errors.length) chunkState.agg.errors.push(...ch.errors);
            succeeded = true;
            break;
          } catch (err) {
            lastErr = err;
            if (attempt < 2 && /HTTP (502|503|504)|Network error|timed out/i.test(String(err?.message || ""))) {
              await new Promise((r) => setTimeout(r, 900));
              continue;
            }
          }
        }
        if (!succeeded) {
          ch.status = "failed";
          ch.error = lastErr?.message || "Chunk upload failed";
          chunkState.agg.errors.push({
            row: ch.rows.map((x) => x.row).filter(Boolean).join(", "),
            category: "Chunk Error",
            field: `Chunk ${ch.index + 1}`,
            enteredValue: `${ch.rows.length} row(s)`,
            description: ch.error,
            suggestion: "Click Retry Failed Chunks to re-upload this batch."
          });
        }
        renderChunkProgress();
      }

      const completedChunks = chunkState.chunks.filter((c) => c.status === "ok" || c.status === "partial").length;
      const failedChunks = chunkState.chunks.filter((c) => c.status === "failed").length;
      const finalRes = await apiFetch(`/api/std-masters/${slug}/excel/import-finish`, {
        method: "POST",
        body: JSON.stringify({
          batchId: chunkState.batchId,
          totalRows: chunkState.agg.totalRows,
          parsedRows: chunkState.agg.parsedRows,
          inserted: chunkState.agg.inserted,
          updated: chunkState.agg.updated,
          skipped: chunkState.agg.skipped,
          failed: chunkState.agg.errors.length,
          chunkCount: chunkState.chunks.length,
          completedChunks,
          failedChunks,
          errors: chunkState.agg.errors
        })
      });

      // Clear caches, notify dependent masters, and ensure imported rows are visible regardless of stale filter
      invalidateMasterGetCache(slug);
      const statusSel = $el("statusFilter");
      const searchEl = $el("search");
      let filterNote = "";
      if (finalRes.inserted > 0 || finalRes.updated > 0) {
        if (statusSel && statusSel.value && statusSel.value !== chunkState.importStatus) {
          filterNote = ` (Status filter reset from ${statusSel.value} to All so imported ${chunkState.importStatus} rows are visible.)`;
          statusSel.value = "";
        }
        if (searchEl && searchEl.value.trim()) {
          searchEl.value = "";
          filterNote += " (Search filter cleared.)";
        }
        currentPage = 1;
      }
      await loadOptions();
      await loadList();
      try {
        window.dispatchEvent(new CustomEvent("erp:master-updated", { detail: { target: slug, source: "excel-import", batchId: finalRes.batchId } }));
      } catch {}

      const impMsg = `Import ${finalRes.batchStatus}: ${finalRes.inserted_rows} added, ${finalRes.updated_rows} updated, ${finalRes.skipped_rows} skipped, ${finalRes.failed_rows} failed (Total: ${finalRes.total_rows}).${filterNote}`;
      confirmImpBtn.textContent = "Import Valid Rows";
      if (failedChunks > 0) {
        if (retryChunksBtn) retryChunksBtn.hidden = false;
        notice(impMsg, "err");
      } else if (finalRes.failed_rows > 0) {
        // Keep modal OPEN so user can inspect exact row errors and download the error report!
        notice(impMsg, "err");
      } else {
        closeModal();
        notice(impMsg, "ok");
      }
    }

    $el("impBtn").onclick = () => {
      modal.hidden = false;
    };
    $el("modalX").onclick = closeModal;
    $el("modalCancel").onclick = closeModal;
    drop.onclick = () => fileInput.click();
    drop.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fileInput.click();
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
      handleFile(e.dataTransfer?.files?.[0]);
    };
    fileInput.onchange = () => handleFile(fileInput.files?.[0]);
    errDlBtn.onclick = () => {
      const errsToDownload = lastErrorRows.length ? lastErrorRows : (lastParsed?.errors || []);
      if (!errsToDownload.length) return;
      downloadFile(`/api/std-masters/${slug}/excel/error-report`, `${schema.code}_Import_Errors.xlsx`, {
        errors: errsToDownload
      }).catch((e) => notice(e.message, "err"));
    };
    if (retryChunksBtn) {
      retryChunksBtn.onclick = () => {
        if (!chunkState) return;
        chunkState.agg.errors = chunkState.agg.errors.filter((e) => e.category !== "Chunk Error");
        executeChunks(true).catch((err) => notice(err?.message || "Chunk retry failed.", "err"));
      };
    }
    confirmImpBtn.onclick = async () => {
      if (!lastParsed?.validRows?.length) return;
      const prevLabel = confirmImpBtn.textContent;
      confirmImpBtn.disabled = true;
      confirmImpBtn.textContent = "Starting Batch...";
      try {
        const conflictMode = $el("conflictMode").value;
        const impStatus = $el("impStatus").value;
        const allRows = lastParsed.validRows;
        const chunks = [];
        for (let i = 0; i < allRows.length; i += IMPORT_CHUNK_SIZE) {
          chunks.push({
            index: chunks.length,
            rows: allRows.slice(i, i + IMPORT_CHUNK_SIZE),
            status: "pending",
            inserted: 0,
            updated: 0,
            skipped: 0,
            failed: 0,
            errors: [],
            error: ""
          });
        }
        const initialErrors = Array.isArray(lastParsed.errors) ? [...lastParsed.errors] : [];
        const startRes = await apiFetch(`/api/std-masters/${slug}/excel/import-start`, {
          method: "POST",
          body: JSON.stringify({
            fileName: lastParsed.fileName || "upload.xlsx",
            importStatus: impStatus,
            conflictMode,
            totalRows: lastParsed.totalRows || allRows.length,
            parsedRows: lastParsed.parsedRows || lastParsed.totalRows || allRows.length,
            chunkCount: chunks.length,
            initialErrors
          })
        });
        chunkState = {
          batchId: startRes.batchId,
          fileName: lastParsed.fileName || "upload.xlsx",
          importStatus: impStatus,
          conflictMode,
          chunks,
          agg: {
            totalRows: lastParsed.totalRows || allRows.length,
            parsedRows: lastParsed.parsedRows || lastParsed.totalRows || allRows.length,
            inserted: 0,
            updated: 0,
            skipped: 0,
            errors: initialErrors
          }
        };
        await executeChunks(false);
      } catch (err) {
        confirmImpBtn.textContent = prevLabel;
        confirmImpBtn.disabled = !(lastParsed?.validRows?.length > 0);
        notice(err?.message || "Excel import failed. Please retry.", "err");
      }
    };

    // Unified keyboard shortcuts via window.erpShortcuts (syncs with .smx-footer)
    if (window.erpShortcuts) {
      const shell = $el("shell");
      if (shell) {
        window.erpShortcuts.register(`SMX-${slug}-${uid}`, shell, {
          showStrip: false,
          closeDropdown: () => {
            const openDd = shell.querySelector(".smx-dd:not([hidden])");
            if (!openDd) return false;
            openDd.hidden = true;
            return true;
          },
          closeModal: () => {
            if (!modal.hidden) { closeModal(); return true; }
            if (!histModal.hidden) { histModal.hidden = true; return true; }
            return false;
          },
          onEscape: () => {
            if (activeView === "form") { clearFormAndFocus(); return true; }
            return false;
          },
          items: [
            { combo: "F4", run: () => switchView("form", true) },
            { combo: "F5", run: () => switchView("register") },
            { combo: "F2", run: () => { switchView("form", true); clearFormAndFocus(); } },
            { combo: "Alt+N", run: () => { switchView("form", true); clearFormAndFocus(); } },
            { combo: "Ctrl+S", when: () => activeView === "form", run: () => saveRecord(null) },
            { combo: "Alt+D", run: () => { if (activeView !== "form") switchView("form", true); saveRecord("DRAFT"); } },
            { combo: "Alt+P", run: () => { if (activeView !== "form") switchView("form", true); fcnApi?.printMasterSheet?.(); } },
            { combo: "Alt+E", run: () => $el("expBtn")?.click() },
            { combo: "Alt+I", run: () => $el("impBtn")?.click() }
          ]
        });
      }
    }

    const onMasterUpdated = (ev) => {
      const shell = $el("shell");
      if (!shell || !shell.isConnected) {
        window.removeEventListener("erp:master-updated", onMasterUpdated);
        return;
      }
      const updatedTarget = ev?.detail?.target;
      if (!updatedTarget || updatedTarget === slug) return;
      const updCanon = window.erpMasterRelEngine?.resolveCanonicalTarget?.(updatedTarget)?.canonicalSlug || updatedTarget;
      const isRelated = dependencies.some((d) => {
        const depCanon = window.erpMasterRelEngine?.resolveCanonicalTarget?.(d.target)?.canonicalSlug || d.target;
        return d.target === updatedTarget || d.masterSlug === updatedTarget || depCanon === updCanon || d.masterSlug === updCanon;
      });
      if (isRelated) loadOptions();
    };
    window.addEventListener("erp:master-updated", onMasterUpdated);

    host.querySelectorAll("[data-smx-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = String(btn.dataset.smxJump || "");
        if (act.startsWith("party:")) {
          const role = act.slice(6).trim();
          if (typeof window.erpForms?.openPartyMaster === "function") {
            window.erpForms.openPartyMaster({ forceSameTab: true, initialRole: role });
          } else if (typeof window.erpTcodeRouter?.open === "function") {
            window.erpTcodeRouter.open("PRT-01");
          }
        } else if (act.startsWith("std:")) {
          const targetSlug = act.slice(4).trim();
          if (targetSlug) open(targetSlug, { forceSameTab: true });
        } else if (act.startsWith("tcode:")) {
          const codeTarget = act.slice(6).trim();
          if (codeTarget && typeof window.erpTcodeRouter?.open === "function") {
            window.erpTcodeRouter.open(codeTarget);
          } else if (codeTarget === "VHC-01" && typeof window.erpVehicleMasterV2?.open === "function") {
            window.erpVehicleMasterV2.open({ forceReload: true });
          }
        }
      });
    });

    fillForm(null);
    loadOptions();
    loadList();
    switchView("register");
    return true;
  }

  function openByCode(code, opts = {}) {
    const schemas = window.erpStdMasterSchemas;
    if (!schemas || !code) return false;
    const raw = String(code).trim();
    const upper = raw.toUpperCase();
    const compact = upper.replace(/[^A-Z0-9]/g, "");
    const retiredMap = schemas.RETIRED_GEO_CODES || { "CTR-01": "PIN-01", "STE-01": "PIN-01", "DST-02": "PIN-01", "CTY-02": "PIN-01" };
    if (retiredMap[upper] || retiredMap[raw.toLowerCase()] || ["CTR01", "STE01", "DST02", "CTY02"].includes(compact)) {
      const notice = schemas.RETIRED_GEO_NOTICE || "Country, State, District, City & Currency are now auto-fetched from PIN-01 (PIN Code Master).";
      window.erpPinAutofill?.showRetiredNotice?.(notice);
      return openByCode("PIN-01", { ...opts, retiredNotice: notice });
    }
    let schema = schemas.BY_CODE?.[upper] || schemas.BY_SLUG?.[raw.toLowerCase()] || null;
    if (!schema && compact && Array.isArray(schemas.SCHEMAS)) {
      schema = schemas.SCHEMAS.find((s) => String(s.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "") === compact) || null;
    }
    if (!schema) {
      const canon = window.erpMasterRelEngine?.resolveCanonicalTarget?.(raw)?.canonicalSlug;
      if (canon) schema = schemas.BY_SLUG?.[canon] || null;
    }
    if (!schema) {
      console.error("[STD-MST] Unknown master code:", code);
      window.erpMasterQuickCreate?.showGlobalError?.(`Unknown standard master code: ${code}`);
      return false;
    }
    return open(schema.slug, opts);
  }

  window.erpMasterLookup = {
    search: (target, q = "", includeInactive = false) =>
      apiFetch(`/api/std-masters/lookup/${encodeURIComponent(target)}?q=${encodeURIComponent(q)}&includeInactive=${includeInactive ? "1" : "0"}`),
    downloadDependencyMap: () =>
      downloadFile(`/api/std-masters/dependency-map/export`, `RAJA_ERP_Master_Dependency_Map.xlsx`),
    getDependencyMap: () => apiFetch(`/api/std-masters/dependency-map`)
  };

  window.erpStdMasters = { open, openByCode };
})();
