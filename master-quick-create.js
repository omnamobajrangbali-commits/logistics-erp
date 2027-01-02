"use strict";
/**
 * REUSABLE QUICK-CREATE PARENT MASTER MODAL / SLIDE-OVER PANEL
 * Single engine handling "+ Create New <Parent>" from ANY Child form across all 16 Master Groups.
 * Supports nested grandparent creation (safe stack depth limit = 4) and broadcasts
 * `erp:master-updated` so every open dependent form refreshes automatically.
 */
(() => {
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[c]));

  async function apiFetch(url, opts = {}) {
    const cid = document.documentElement.dataset.activeCompanyId || "";
    const headers = { ...(opts.headers || {}) };
    if (cid) headers["x-company-id"] = cid;
    if (opts.body && typeof opts.body === "string") headers["Content-Type"] = "application/json";
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opts, headers });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.success === false) {
      const err = new Error(d.message || d.error || "Request failed");
      if (d.code) err.code = d.code;
      if (d.existingRow) err.existingRow = d.existingRow;
      if (Array.isArray(d.fieldErrors)) err.fieldErrors = d.fieldErrors;
      if (Array.isArray(d.errors)) err.errors = d.errors;
      throw err;
    }
    return d;
  }

  const ISO_CURRENCY_MAP = {
    INR: { code: "INR", name: "Indian Rupee", symbol: "₹", decimals: "2" },
    USD: { code: "USD", name: "US Dollar", symbol: "$", decimals: "2" },
    EUR: { code: "EUR", name: "Euro", symbol: "€", decimals: "2" },
    GBP: { code: "GBP", name: "British Pound", symbol: "£", decimals: "2" },
    AED: { code: "AED", name: "UAE Dirham", symbol: "د.إ", decimals: "2" },
    JPY: { code: "JPY", name: "Japanese Yen", symbol: "¥", decimals: "0" },
    AUD: { code: "AUD", name: "Australian Dollar", symbol: "A$", decimals: "2" },
    CAD: { code: "CAD", name: "Canadian Dollar", symbol: "C$", decimals: "2" },
    SGD: { code: "SGD", name: "Singapore Dollar", symbol: "S$", decimals: "2" },
    CHF: { code: "CHF", name: "Swiss Franc", symbol: "CHF", decimals: "2" },
    CNY: { code: "CNY", name: "Chinese Yuan", symbol: "¥", decimals: "2" },
    HKD: { code: "HKD", name: "Hong Kong Dollar", symbol: "HK$", decimals: "2" },
    NZD: { code: "NZD", name: "New Zealand Dollar", symbol: "NZ$", decimals: "2" },
    SAR: { code: "SAR", name: "Saudi Riyal", symbol: "﷼", decimals: "2" },
    QAR: { code: "QAR", name: "Qatari Riyal", symbol: "ر.ق", decimals: "2" },
    OMR: { code: "OMR", name: "Omani Rial", symbol: "ر.ع.", decimals: "3" },
    KWD: { code: "KWD", name: "Kuwaiti Dinar", symbol: "د.ك", decimals: "3" },
    BHD: { code: "BHD", name: "Bahraini Dinar", symbol: ".د.ب", decimals: "3" },
    BDT: { code: "BDT", name: "Bangladeshi Taka", symbol: "৳", decimals: "2" },
    NPR: { code: "NPR", name: "Nepalese Rupee", symbol: "Rs", decimals: "2" },
    LKR: { code: "LKR", name: "Sri Lankan Rupee", symbol: "Rs", decimals: "2" },
    PKR: { code: "PKR", name: "Pakistani Rupee", symbol: "Rs", decimals: "2" },
    MYR: { code: "MYR", name: "Malaysian Ringgit", symbol: "RM", decimals: "2" },
    THB: { code: "THB", name: "Thai Baht", symbol: "฿", decimals: "2" },
    KRW: { code: "KRW", name: "South Korean Won", symbol: "₩", decimals: "0" },
    RUB: { code: "RUB", name: "Russian Ruble", symbol: "₽", decimals: "2" },
    ZAR: { code: "ZAR", name: "South African Rand", symbol: "R", decimals: "2" },
    BRL: { code: "BRL", name: "Brazilian Real", symbol: "R$", decimals: "2" },
    MXN: { code: "MXN", name: "Mexican Peso", symbol: "$", decimals: "2" },
    TRY: { code: "TRY", name: "Turkish Lira", symbol: "₺", decimals: "2" },
    IDR: { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp", decimals: "2" },
    PHP: { code: "PHP", name: "Philippine Peso", symbol: "₱", decimals: "2" },
    VND: { code: "VND", name: "Vietnamese Dong", symbol: "₫", decimals: "0" },
    NGN: { code: "NGN", name: "Nigerian Naira", symbol: "₦", decimals: "2" },
    EGP: { code: "EGP", name: "Egyptian Pound", symbol: "E£", decimals: "2" },
    KES: { code: "KES", name: "Kenyan Shilling", symbol: "KSh", decimals: "2" },
    SEK: { code: "SEK", name: "Swedish Krona", symbol: "kr", decimals: "2" },
    NOK: { code: "NOK", name: "Norwegian Krone", symbol: "kr", decimals: "2" },
    DKK: { code: "DKK", name: "Danish Krone", symbol: "kr", decimals: "2" },
    PLN: { code: "PLN", name: "Polish Zloty", symbol: "zł", decimals: "2" },
    ILS: { code: "ILS", name: "Israeli Shekel", symbol: "₪", decimals: "2" },
    TWD: { code: "TWD", name: "Taiwan Dollar", symbol: "NT$", decimals: "2" },
    CLP: { code: "CLP", name: "Chilean Peso", symbol: "$", decimals: "0" },
    COP: { code: "COP", name: "Colombian Peso", symbol: "$", decimals: "2" },
    ARS: { code: "ARS", name: "Argentine Peso", symbol: "$", decimals: "2" }
  };

  const ISO_CURRENCY_ALIAS = {
    rupee: "INR", rupees: "INR", "indian rupees": "INR", "rs": "INR",
    dollar: "USD", dollars: "USD", "u.s. dollar": "USD", "united states dollar": "USD",
    pound: "GBP", "pound sterling": "GBP", "uk pound": "GBP",
    yen: "JPY", dirham: "AED", "uae dirham": "AED", franc: "CHF", yuan: "CNY", rmb: "CNY",
    riyal: "SAR", taka: "BDT", ringgit: "MYR", baht: "THB", won: "KRW", ruble: "RUB",
    lira: "TRY", rupiah: "IDR", peso: "PHP", dong: "VND", euro: "EUR"
  };

  function lookupIsoCurrency(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    const upper = s.toUpperCase();
    if (ISO_CURRENCY_MAP[upper]) return ISO_CURRENCY_MAP[upper];
    const lower = s.toLowerCase();
    if (ISO_CURRENCY_ALIAS[lower]) return ISO_CURRENCY_MAP[ISO_CURRENCY_ALIAS[lower]];
    for (const meta of Object.values(ISO_CURRENCY_MAP)) {
      if (meta.name.toLowerCase() === lower) return meta;
    }
    return null;
  }

  let activeToastEl = null;
  let activeToastTimer = null;

  function showGlobalBanner(msg, type = "error", durationMs = 9000) {
    const text = String(msg || "Operation failed.").trim();
    if (type === "error") console.error("[ERP QuickCreate/Open]", text);
    try {
      if (activeToastTimer) {
        clearTimeout(activeToastTimer);
        activeToastTimer = null;
      }
      if (activeToastEl) {
        activeToastEl.remove();
        activeToastEl = null;
      }
      const toast = document.createElement("div");
      toast.className = `mqc-global-toast${type === "info" ? " is-info" : ""}`;
      toast.setAttribute("role", "alert");
      toast.style.setProperty("z-index", "1000000", "important");
      const span = document.createElement("span");
      span.textContent = text;
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "mqc-global-toast-close";
      closeBtn.setAttribute("aria-label", "Dismiss message");
      closeBtn.textContent = "×";
      closeBtn.onclick = () => {
        if (activeToastTimer) clearTimeout(activeToastTimer);
        toast.remove();
        if (activeToastEl === toast) activeToastEl = null;
      };
      toast.appendChild(span);
      toast.appendChild(closeBtn);
      document.body.appendChild(toast);
      activeToastEl = toast;
      if (durationMs > 0) {
        activeToastTimer = setTimeout(() => {
          toast.remove();
          if (activeToastEl === toast) activeToastEl = null;
        }, durationMs);
      }
    } catch (domErr) {
      console.error("[ERP QuickCreate/Open] Could not render banner:", domErr);
    }
  }

  function showGlobalError(msg, durationMs = 9000) {
    showGlobalBanner(msg, "error", durationMs);
  }

  function showGlobalInfo(msg, durationMs = 4500) {
    showGlobalBanner(msg, "info", durationMs);
  }

  function broadcastUpdate(target, record) {
    try {
      const canon = window.erpMasterRelEngine?.resolveCanonicalTarget?.(target)?.canonicalSlug || target;
      window.dispatchEvent(new CustomEvent("erp:master-updated", { detail: { target: canon, rawTarget: target, record } }));
    } catch (err) {
      console.error("[ERP QuickCreate] broadcastUpdate failed:", err);
    }
  }

  function buildSpecialSchema(canon) {
    if (canon === "department") {
      return {
        slug: "department",
        code: "DEP-01",
        title: "Department Master",
        endpoint: "/api/department-master",
        codeField: "department_code",
        nameField: "department_name",
        isDepartment: true,
        fields: [
          { key: "department_code", label: "Department Code", type: "text", req: true, placeholder: "e.g. OPS, FIN, HR, FLEET" },
          { key: "department_name", label: "Department Name", type: "text", req: true, placeholder: "e.g. Operations" },
          { key: "description", label: "Description", type: "textarea", wide: true, placeholder: "Short description (optional)" },
          { key: "department_head_name", label: "Department Head (Optional)", type: "combo", lookup: "employee", req: false, placeholder: "Optional — Employee Head" }
        ]
      };
    }
    if (canon === "employee") {
      return {
        slug: "employee",
        code: "EMP-01",
        title: "Employee Master",
        endpoint: "/api/emp-master",
        codeField: "employee_code",
        nameField: "employee_name",
        isEmployee: true,
        fields: [
          { key: "employee_code", label: "Employee Code", type: "text", req: true, placeholder: "e.g. EMP-2026-0001" },
          { key: "employee_name", label: "Employee Name", type: "text", req: true, placeholder: "Full legal name" },
          { key: "department", label: "Department", type: "combo", lookup: "department", req: true, placeholder: "Select or create Department" },
          { key: "designation", label: "Designation", type: "combo", lookup: "designation", req: true, placeholder: "Select or create Designation" },
          { key: "date_of_joining", label: "Date of Joining", type: "date", req: true, def: new Date().toISOString().slice(0, 10) },
          { key: "mobile_number", label: "Mobile Number", type: "text", req: true, placeholder: "10-digit mobile" }
        ]
      };
    }
    return null;
  }

  const stack = [];
  const MAX_DEPTH = 4;

  function resolveLocalStdSchema(targetCodeOrKey) {
    const std = window.erpStdMasterSchemas;
    if (!std || !targetCodeOrKey) return null;
    const raw = String(targetCodeOrKey).trim();
    const lower = raw.toLowerCase();
    const upper = raw.toUpperCase();
    const compact = upper.replace(/[^A-Z0-9]/g, "");
    if (std.BY_SLUG?.[raw]) return std.BY_SLUG[raw];
    if (std.BY_SLUG?.[lower]) return std.BY_SLUG[lower];
    if (std.BY_CODE?.[upper]) return std.BY_CODE[upper];
    if (compact && Array.isArray(std.SCHEMAS)) {
      return std.SCHEMAS.find((s) => String(s.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "") === compact) || null;
    }
    return null;
  }

  function resolveCapabilitySafe(targetCodeOrKey) {
    const engine = window.erpMasterRelEngine;
    if (engine?.getCreateCapability) {
      const cap = engine.getCreateCapability(targetCodeOrKey);
      if (cap?.allowed) return cap;
    }
    const localStd = resolveLocalStdSchema(targetCodeOrKey);
    if (localStd) {
      return {
        allowed: true,
        mode: "modal",
        target: targetCodeOrKey,
        canonicalSlug: localStd.slug,
        code: localStd.code,
        title: localStd.title,
        slug: localStd.slug,
        endpoint: `/api/std-masters/${localStd.slug}`
      };
    }
    return { allowed: false, mode: "none", target: targetCodeOrKey, reason: "Target not registered" };
  }

  async function resolveParentSchema(target) {
    const cap = resolveCapabilitySafe(target);
    const canon = cap.canonicalSlug || target;

    if (cap.mode === "window") {
      return { cap, schema: null };
    }

    const special = buildSpecialSchema(canon);
    if (special) return { cap, schema: special };

    const localStd = resolveLocalStdSchema(canon) || resolveLocalStdSchema(target);
    if (localStd) {
      return { cap, schema: { ...localStd, endpoint: `/api/std-masters/${localStd.slug}` } };
    }

    const res = await apiFetch(`/api/master-relationships/schema/${encodeURIComponent(canon)}`);
    if (res.schema) {
      return { cap: res.createCapability || cap, schema: { ...res.schema, endpoint: `/api/std-masters/${res.schema.slug}` } };
    }
    return { cap, schema: null };
  }

  /**
   * Unbreakable global handler for EVERY "Open →" button across all 16 Master Groups / 218 entries.
   * Resolves dashed codes (LOC-01, CTR-01, BNK-01), compact codes (LOC01), slugs, and friendly keys.
   */
  function openSupportingMasterTarget(targetCodeOrKey, opts = {}) {
    const reportErr = (msg) => {
      showGlobalError(msg);
      if (typeof opts.onError === "function") opts.onError(msg);
    };
    try {
      const raw = String(targetCodeOrKey || "").trim();
      if (!raw) {
        reportErr("Cannot open master: missing target code or key.");
        return false;
      }
      const cid = document.documentElement.dataset.activeCompanyId || "";
      if (!cid) {
        reportErr("Select an active company before opening a supporting master.");
        return false;
      }
      const cap = resolveCapabilitySafe(raw);
      const canon = cap.canonicalSlug || raw.toLowerCase();
      const code = String(cap.code || raw).toUpperCase();
      const openOpts = { ...opts, forceSameTab: true };

      // 1. Standard Masters (all 194 schema-driven masters)
      const localStd = resolveLocalStdSchema(canon) || resolveLocalStdSchema(code) || resolveLocalStdSchema(raw);
      if (localStd) {
        if (!window.erpStdMasters?.open) {
          reportErr(`Standard Masters module is not loaded. Cannot open ${localStd.title} (${localStd.code}).`);
          return false;
        }
        const ok = window.erpStdMasters.open(localStd.slug, openOpts);
        if (ok === false) {
          reportErr(`Could not open ${localStd.title} (${localStd.code}).`);
          return false;
        }
        return true;
      }

      // 2. Dedicated Core Masters
      if (canon === "department" || code === "DEP-01" || code === "DEP01") {
        if (!window.erpDepartmentMaster?.open) {
          reportErr("Department Master module (DEP-01) is not loaded.");
          return false;
        }
        const ok = window.erpDepartmentMaster.open(openOpts);
        if (ok === false) {
          reportErr("Could not open Department Master (DEP-01).");
          return false;
        }
        return true;
      }
      if (canon === "employee" || code === "EMP-01" || code === "EMP01") {
        if (!window.erpEmployeeMaster?.open) {
          reportErr("Employee Master module (EMP-01) is not loaded.");
          return false;
        }
        const ok = window.erpEmployeeMaster.open(openOpts);
        if (ok === false) {
          reportErr("Could not open Employee Master (EMP-01).");
          return false;
        }
        return true;
      }

      const ef = window.erpForms;
      const efMap = {
        branch: ["openBranchMaster", "Branch Master (BRN-01)"],
        party_master: ["openPartyMaster", "Party Master (PRT-01)"],
        gl_account: ["openGlMaster", "Chart of Accounts (GL-01)"],
        gst_rate: ["openGstMaster", "GST Rate & HSN/SAC Master (GST-001)"],
        tax_tds_tcs: ["openTaxMaster", "Income Tax (TDS/TCS) Master (TAX-01)"],
        tax_classification: ["openTaxComplianceMaster", "Tax Classification Hub (TCM-01)"],
        lead_source: ["openLeadSourceMaster", "Lead Source Master (LSM-01)"],
        vehicle: ["openVehicleMaster", "Vehicle Master (VHC-01)"],
        vehicle_register: ["openVehicleRegister", "Vehicle Register (VHC-REG)"]
      };
      if (efMap[canon]) {
        const [methodName, label] = efMap[canon];
        if (typeof ef?.[methodName] === "function") {
          const payloadOpts = cap.roleCode ? { ...openOpts, roleCode: cap.roleCode } : openOpts;
          const ok = ef[methodName](payloadOpts);
          if (ok === false) {
            reportErr(`Could not open ${label}.`);
            return false;
          }
          return true;
        }
      }

      // 3. Router fallback (CMP-01, ADM-01, or any registered T-code)
      if (window.erpTcodeRouter?.open) {
        const targetCode = cap.code || raw.toUpperCase();
        const ok = window.erpTcodeRouter.open(targetCode, openOpts);
        if (ok === false) {
          reportErr(`Could not open master target "${targetCode}".`);
          return false;
        }
        return true;
      }

      reportErr(`No screen handler is registered for "${raw}".`);
      return false;
    } catch (err) {
      reportErr(`Failed to open master "${targetCodeOrKey}": ${err?.message || err}`);
      return false;
    }
  }

  function openExternalWindow(cap) {
    return openSupportingMasterTarget(cap?.slug || cap?.code || cap?.target, { forceSameTab: true });
  }

  /**
   * Unbreakable global handler for EVERY "+ Create" button across all 16 Master Groups / 218 entries.
   * Mounts Quick-Create modal directly on document.body with z-index 999999+ (above all overlays).
   *
   * @param {string} targetCodeOrKey - Dashed code (LOC-01), compact code (LOC01), slug (location), or alias (bank, pincode)
   * @param {Object} [opts]
   * @param {string} [opts.initialName] - Prefill name field from typed dropdown text
   * @param {string} [opts.parentContext] - e.g. "Employee Master → Department"
   * @param {Function} [opts.onCreated] - Callback receiving { id, code, name, status, display, raw }
   * @param {Function} [opts.onError] - Optional caller error callback
   */
  async function openQuickCreateMaster(targetCodeOrKey, opts = {}) {
    const reportErr = (msg) => {
      showGlobalError(msg);
      if (typeof opts.onError === "function") opts.onError(msg);
    };
    const target = String(targetCodeOrKey || "").trim();
    if (!target) {
      reportErr("Cannot open Quick-Create: missing target master code or key.");
      return null;
    }
    if (!document.documentElement.dataset.activeCompanyId) {
      reportErr("Select an active company before creating a master record.");
      return null;
    }
    if (stack.length >= MAX_DEPTH) {
      reportErr(`Quick-Create nesting limit (${MAX_DEPTH}) reached. Save or close the current drawer first.`);
      return null;
    }

    let cap;
    let schema;
    try {
      const resolved = await resolveParentSchema(target);
      cap = resolved.cap;
      schema = resolved.schema;
    } catch (err) {
      reportErr(`Could not load schema for "${target}": ${err?.message || err}`);
      return null;
    }

    if (!cap?.allowed) {
      reportErr(`Quick-Create is unavailable for "${target}"${cap?.reason ? ` (${cap.reason})` : ""}.`);
      return null;
    }
    if (!schema) {
      // Dedicated multi-tab Master (e.g. GL-01, PRT-01, VHC-01, BRN-01, CMP-01)
      const opened = openSupportingMasterTarget(cap.slug || cap.code || target, {
        forceSameTab: true,
        roleCode: cap.roleCode || opts.roleCode,
        onError: opts.onError
      });
      return opened ? { openedWindow: true, code: cap.code, title: cap.title } : null;
    }

    const canonTarget = cap.canonicalSlug || schema.slug || target;

    return new Promise((resolve) => {
      const uid = `mqc_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      const backdrop = document.createElement("div");
      backdrop.className = "mqc-backdrop";
      backdrop.dataset.mqcTarget = canonTarget;
      backdrop.dataset.mqcCode = schema.code || cap.code || "";
      backdrop.style.setProperty("z-index", String(999999 + stack.length * 10), "important");

      const fieldState = {};
      const fields = schema.fields || [];

      const renderField = (f) => {
        const fid = `${uid}_${f.key}`;
        const wideCls = f.wide || f.type === "textarea" ? " is-wide" : "";
        const reqMark = f.req ? `<span class="mqc-req">*</span>` : "";
        const canSubCreate = f.lookup && window.erpMasterRelEngine?.getCreateCapability?.(f.lookup)?.allowed;
        const miniBtn = canSubCreate && stack.length < MAX_DEPTH - 1
          ? `<button type="button" class="mqc-mini-add" data-mqc-add="${esc(f.lookup)}" data-mqc-for="${esc(f.key)}">+ Create New</button>`
          : "";
        const labelHtml = `<label for="${fid}"><span>${esc(f.label)}${reqMark}</span>${miniBtn}</label>`;
        const errHtml = `<span class="mqc-field-err" id="${fid}_err" hidden></span>`;
        const wrapOpen = `<div class="mqc-field${wideCls}" data-mqc-field-key="${esc(f.key)}">`;

        if (f.type === "textarea") {
          return `${wrapOpen}${labelHtml}<textarea id="${fid}" class="mqc-textarea" rows="2" placeholder="${esc(f.placeholder || "")}"></textarea>${errHtml}</div>`;
        }
        if (f.type === "select") {
          const defVal = f.def !== undefined && f.def !== null ? String(f.def) : "";
          const optsHtml = [`<option value="">-- Select --</option>`]
            .concat((f.options || []).map((o) => `<option value="${esc(o)}"${String(o) === defVal ? " selected" : ""}>${esc(o)}</option>`))
            .join("");
          return `${wrapOpen}${labelHtml}<select id="${fid}" class="mqc-select">${optsHtml}</select>${errHtml}</div>`;
        }
        if (f.type === "combo" || f.type === "multicombo") {
          return `
            ${wrapOpen}
              ${labelHtml}
              <div class="mqc-combo-wrap">
                <input type="text" id="${fid}" class="mqc-input" autocomplete="off" placeholder="${esc(f.placeholder || (f.lookup ? `Search ${f.label} by ID, Code or Name...` : `Search ${f.label}...`))}">
                <div class="mqc-dd" id="${fid}_dd" hidden></div>
              </div>
              <div class="mqc-fk-hint" id="${fid}_fk" hidden></div>
              ${errHtml}
            </div>`;
        }
        const typeAttr = f.type === "number" ? "number" : f.type === "date" ? "date" : "text";
        const hasDef = f.def !== undefined && f.def !== null && f.def !== "";
        const valAttr = hasDef ? ` value="${esc(f.def)}"` : "";
        return `${wrapOpen}${labelHtml}<input type="${typeAttr}" id="${fid}" class="mqc-input"${valAttr} placeholder="${esc(f.placeholder || "")}">${errHtml}</div>`;
      };

      const ctxText = opts.parentContext
        ? `Creating Parent record for: ${opts.parentContext}. After saving, you will return automatically and it will be selected.`
        : `Creating a real record in ${schema.title} (${schema.code}).`;

      backdrop.innerHTML = `
        <div class="mqc-panel" role="dialog" aria-modal="true" data-mqc-target="${esc(canonTarget)}" data-std-slug="${esc(schema.slug || canonTarget)}" aria-label="Create New ${esc(schema.title)}">
          <div class="mqc-head">
            <div class="mqc-head-info">
              <span class="mqc-kicker">${esc(schema.code)} · QUICK-CREATE PARENT MASTER</span>
              <h3 class="mqc-title">+ Create New ${esc(schema.title)}</h3>
            </div>
            <button type="button" class="mqc-close" id="${uid}_close" aria-label="Close">×</button>
          </div>
          <div class="mqc-context">${esc(ctxText)}</div>
          <div class="mqc-notice" id="${uid}_notice" hidden role="status"></div>
          <form class="mqc-body" id="${uid}_form" novalidate>
            <div class="mqc-grid">
              ${fields.map(renderField).join("")}
              <div class="mqc-field">
                <label for="${uid}_status"><span>Status<span class="mqc-req">*</span></span></label>
                <select id="${uid}_status" class="mqc-select">
                  <option value="ACTIVE" selected>Active</option>
                  <option value="DRAFT">Draft</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>
              <div class="mqc-field">
                <label for="${uid}_effective_date"><span>Effective Date</span></label>
                <input type="date" id="${uid}_effective_date" class="mqc-input">
              </div>
              <div class="mqc-field is-wide">
                <label for="${uid}_evidence_ref"><span>Evidence Ref</span></label>
                <input type="text" id="${uid}_evidence_ref" class="mqc-input" placeholder="Approval / Doc Ref (Optional)">
              </div>
              <div class="mqc-field is-wide">
                <label for="${uid}_remarks"><span>Remarks (Optional)</span></label>
                <textarea id="${uid}_remarks" class="mqc-textarea" rows="2" placeholder="Optional remarks"></textarea>
              </div>
            </div>
          </form>
          <div class="mqc-foot">
            <button type="button" class="mqc-btn" id="${uid}_openFull">Open Full Form ↗</button>
            <div class="mqc-foot-right">
              <button type="button" class="mqc-btn" id="${uid}_cancel">Cancel</button>
              <button type="submit" form="${uid}_form" class="mqc-btn is-primary" id="${uid}_save">Save &amp; Select</button>
            </div>
          </div>
        </div>`;

      document.body.appendChild(backdrop);
      const $q = (id) => document.getElementById(`${uid}_${id}`);

      const showMsg = (msg, isErr = true, existingPinRow = null) => {
        const box = $q("notice");
        if (!box) return;
        if (!msg) { box.hidden = true; box.replaceChildren(); return; }
        box.className = `mqc-notice ${isErr ? "is-err" : "is-ok"}`;
        box.replaceChildren();
        const span = document.createElement("span");
        span.textContent = msg;
        box.appendChild(span);
        if (existingPinRow && Number(existingPinRow.record_id) > 0) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "mqc-btn is-primary";
          btn.style.marginLeft = "10px";
          btn.style.padding = "4px 10px";
          btn.style.fontSize = "12px";
          btn.textContent = "Use Existing PIN";
          btn.onclick = () => {
            const pCode = existingPinRow.record_code || existingPinRow.data?.pin_code || "";
            const pMeta = existingPinRow.data || {};
            const area = existingPinRow.record_name || pMeta.area_name || pCode;
            const rec = {
              id: Number(existingPinRow.record_id),
              code: pCode,
              name: area,
              status: existingPinRow.status || "ACTIVE",
              meta: pMeta,
              display: pCode && area && pCode !== area ? `${pCode} | ${area}` : pCode,
              raw: existingPinRow
            };
            broadcastUpdate(canonTarget, rec);
            if (typeof opts.onCreated === "function") opts.onCreated(rec);
            close(rec);
          };
          box.appendChild(btn);
        }
        box.hidden = false;
      };

      const close = (result = null) => {
        const idx = stack.indexOf(close);
        if (idx >= 0) stack.splice(idx, 1);
        document.removeEventListener("keydown", onEsc);
        backdrop.remove();
        resolve(result);
      };
      stack.push(close);

      const onEsc = (e) => {
        if (e.key === "Escape" && stack[stack.length - 1] === close) {
          e.preventDefault();
          e.stopPropagation();
          close(null);
        }
      };
      document.addEventListener("keydown", onEsc);

      $q("close").onclick = () => close(null);
      $q("cancel").onclick = () => close(null);
      backdrop.onclick = (e) => {
        if (e.target === backdrop) close(null);
      };
      $q("openFull").onclick = () => {
        close(null);
        openExternalWindow(cap);
      };

      const setFieldError = (key, msg) => {
        const wrap = backdrop.querySelector(`[data-mqc-field-key="${CSS.escape ? CSS.escape(key) : key}"]`);
        const errEl = $q(`${key}_err`);
        if (wrap) wrap.classList.toggle("is-invalid", Boolean(msg));
        if (errEl) {
          errEl.textContent = msg || "";
          errEl.hidden = !msg;
        }
      };

      const clearAllFieldErrors = () => {
        backdrop.querySelectorAll(".mqc-field.is-invalid").forEach((el) => el.classList.remove("is-invalid"));
        backdrop.querySelectorAll(".mqc-field-err").forEach((el) => { el.textContent = ""; el.hidden = true; });
      };

      // Clear inline error as soon as user edits any field
      fields.forEach((f) => {
        const el = $q(f.key);
        if (!el) return;
        const clr = () => setFieldError(f.key, "");
        el.addEventListener("input", clr);
        el.addEventListener("change", clr);
      });

      const isCurrencySchema = canonTarget === "currency" || schema.slug === "currency" || String(schema.code || "").toUpperCase() === "CUR-01";
      const applyCurrencyAutoFill = (rawHint, forceFromInit = false) => {
        if (!isCurrencySchema) return false;
        const meta = lookupIsoCurrency(rawHint);
        if (!meta) return false;
        const codeEl = $q("currency_code");
        const nameEl = $q("currency_name");
        const symEl = $q("currency_symbol");
        const decEl = $q("decimal_places");
        const canFill = (el) => el && (!el.value.trim() || el.dataset.mqcAuto === "1" || forceFromInit);
        if (codeEl && (!codeEl.value.trim() || codeEl.dataset.mqcAuto === "1")) {
          codeEl.value = meta.code;
          codeEl.dataset.mqcAuto = "1";
          setFieldError("currency_code", "");
        }
        if (nameEl && (canFill(nameEl) || nameEl.value.trim().toUpperCase() === meta.code)) {
          nameEl.value = meta.name;
          nameEl.dataset.mqcAuto = "1";
          setFieldError("currency_name", "");
        }
        if (symEl && (!symEl.value.trim() || symEl.dataset.mqcAuto === "1")) {
          symEl.value = meta.symbol;
          symEl.dataset.mqcAuto = "1";
          setFieldError("currency_symbol", "");
        }
        if (decEl && (!decEl.value.trim() || decEl.dataset.mqcAuto === "1")) {
          decEl.value = meta.decimals;
          decEl.dataset.mqcAuto = "1";
          setFieldError("decimal_places", "");
        }
        return true;
      };

      if (isCurrencySchema) {
        ["currency_code", "currency_name", "currency_symbol", "decimal_places"].forEach((k) => {
          const el = $q(k);
          if (!el) return;
          el.addEventListener("input", () => { delete el.dataset.mqcAuto; });
        });
        const codeEl = $q("currency_code");
        const nameEl = $q("currency_name");
        if (codeEl) {
          codeEl.addEventListener("input", () => applyCurrencyAutoFill(codeEl.value, false));
          codeEl.addEventListener("blur", () => applyCurrencyAutoFill(codeEl.value, false));
        }
        if (nameEl) {
          nameEl.addEventListener("input", () => applyCurrencyAutoFill(nameEl.value, false));
          nameEl.addEventListener("blur", () => applyCurrencyAutoFill(nameEl.value, false));
        }
      }

      // Prefill typed name into nameField (and suggest a clean code if codeField is blank)
      if (opts.initialName) {
        const matchedIso = isCurrencySchema ? applyCurrencyAutoFill(opts.initialName, true) : false;
        if (!matchedIso) {
          const nameEl = $q(schema.nameField);
          if (nameEl) nameEl.value = String(opts.initialName).trim();
          const codeEl = $q(schema.codeField);
          if (codeEl && !codeEl.value) {
            const suggested = String(opts.initialName)
              .toUpperCase()
              .replace(/[^A-Z0-9]+/g, "-")
              .replace(/^-|-$/g, "")
              .slice(0, 16);
            if (suggested.length >= 2) codeEl.value = suggested;
          }
        }
      }

      // Wire nested lookup dropdowns inside the Quick-Create panel
      const bindLookupField = (f) => {
        const inp = $q(f.key);
        const dd = $q(`${f.key}_dd`);
        const fk = $q(`${f.key}_fk`);
        if (!inp || !dd) return;

        const setFkHint = () => {
          if (!fk) return;
          const id = fieldState[`${f.key}_id`];
          const code = fieldState[`${f.key}_code`];
          if (id || code) {
            fk.textContent = [id ? `ID: #${id}` : "", code ? `Code: ${code}` : ""].filter(Boolean).join("  ·  ");
            fk.hidden = false;
          } else {
            fk.textContent = "";
            fk.hidden = true;
          }
        };

        const applyRec = (rec) => {
          const storedVal = f.lookup === "pin_code" ? (rec.code || rec.name) : rec.name;
          fieldState[f.key] = storedVal;
          fieldState[`${f.key}_id`] = String(rec.id);
          fieldState[`${f.key}_code`] = rec.code || "";
          inp.value = storedVal;
          setFkHint();
          dd.hidden = true;
        };

        const loadDd = async () => {
          const qRaw = inp.value.trim();
          dd.replaceChildren();
          if (f.lookup) {
            try {
              const res = await apiFetch(`/api/master-relationships/lookup/${encodeURIComponent(f.lookup)}?q=${encodeURIComponent(qRaw)}&includeInactive=1`);
              const recs = res.records || [];
              recs.slice(0, 18).forEach((r) => {
                const isInact = r.status === "INACTIVE";
                const b = document.createElement("button");
                b.type = "button";
                b.className = `mqc-dd-opt${isInact ? " is-disabled" : ""}`;
                b.textContent = `${r.display} [#${r.id}]${isInact ? " · INACTIVE" : ""}`;
                b.onmousedown = (e) => e.preventDefault();
                b.onclick = () => { if (!isInact) applyRec(r); };
                dd.appendChild(b);
              });
              if (!recs.length) {
                const empty = document.createElement("div");
                empty.className = "mqc-dd-opt is-disabled";
                empty.textContent = qRaw ? `No matches for "${qRaw}"` : "No records yet.";
                dd.appendChild(empty);
              }
              if (res.createCapability?.allowed && stack.length < MAX_DEPTH) {
                const cb = document.createElement("button");
                cb.type = "button";
                cb.className = "mqc-dd-opt is-create";
                cb.textContent = `+ Create New ${res.createCapability.title}${qRaw ? ` ("${qRaw}")` : ""}`;
                cb.onmousedown = (e) => e.preventDefault();
                cb.onclick = async () => {
                  dd.hidden = true;
                  const created = await openQuickCreateMaster(f.lookup, {
                    initialName: qRaw,
                    parentContext: `${schema.title} → ${f.label}`
                  });
                  if (created?.id) applyRec(created);
                };
                dd.appendChild(cb);
              }
              dd.hidden = dd.children.length === 0;
            } catch (err) {
              const eDiv = document.createElement("div");
              eDiv.className = "mqc-dd-opt is-disabled";
              eDiv.textContent = err.message;
              dd.appendChild(eDiv);
              dd.hidden = false;
            }
          } else {
            const q = qRaw.toLowerCase();
            (f.options || [])
              .filter((o) => !q || String(o).toLowerCase().includes(q))
              .slice(0, 15)
              .forEach((o) => {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "mqc-dd-opt";
                b.textContent = o;
                b.onmousedown = (e) => e.preventDefault();
                b.onclick = () => {
                  fieldState[f.key] = o;
                  inp.value = o;
                  dd.hidden = true;
                };
                dd.appendChild(b);
              });
            dd.hidden = dd.children.length === 0;
          }
        };

        let timer = null;
        inp.addEventListener("focus", loadDd);
        inp.addEventListener("input", () => {
          fieldState[f.key] = inp.value.trim();
          fieldState[`${f.key}_id`] = "";
          fieldState[`${f.key}_code`] = "";
          setFkHint();
          clearTimeout(timer);
          timer = setTimeout(loadDd, 140);
        });
        inp.addEventListener("blur", () => setTimeout(() => { dd.hidden = true; }, 160));
      };

      fields.forEach((f) => {
        if (f.type === "combo" || f.type === "multicombo") bindLookupField(f);
      });

      backdrop.querySelectorAll("[data-mqc-add]").forEach((btn) => {
        btn.onclick = async () => {
          const subTarget = btn.dataset.mqcAdd;
          const fKey = btn.dataset.mqcFor;
          const inp = $q(fKey);
          const fMeta = fields.find((x) => x.key === fKey);
          const created = await openQuickCreateMaster(subTarget, {
            initialName: inp?.value?.trim() || "",
            parentContext: `${schema.title} → ${fMeta?.label || fKey}`
          });
          if (created?.id && inp) {
            fieldState[fKey] = created.name;
            fieldState[`${fKey}_id`] = String(created.id);
            fieldState[`${fKey}_code`] = created.code || "";
            inp.value = created.name;
            const fk = $q(`${fKey}_fk`);
            if (fk) {
              fk.textContent = `Linked FK: #${created.id}${created.code ? " · " + created.code : ""}`;
              fk.hidden = false;
            }
          }
        };
      });

      $q("form").onsubmit = async (e) => {
        e.preventDefault();
        const saveBtn = $q("save");
        showMsg("");
        clearAllFieldErrors();

        // Final auto-fill check for ISO currencies before validating
        if (isCurrencySchema) {
          applyCurrencyAutoFill($q("currency_code")?.value || $q("currency_name")?.value || "", false);
        }

        // System-wide client-side validation for ALL masters before calling server
        const missingFields = [];
        for (const f of fields) {
          const el = $q(f.key);
          const rawVal = (el?.value ?? "").toString().trim();
          const hasFk = Boolean(f.lookup && (fieldState[`${f.key}_id`] || fieldState[`${f.key}_code`]));
          const isReq = Boolean(f.req || f.key === schema.codeField || f.key === schema.nameField);
          if (isReq && !rawVal && !hasFk) {
            setFieldError(f.key, `${f.label} is required`);
            missingFields.push(f);
            continue;
          }
          if (f.type === "number" && rawVal !== "") {
            const n = Number(rawVal.replace(/,/g, ""));
            if (!Number.isFinite(n)) {
              setFieldError(f.key, `${f.label} must be a valid number`);
              missingFields.push(f);
            }
          }
        }
        if (missingFields.length > 0) {
          const first = missingFields[0];
          const names = missingFields.map((m) => m.label).join(", ");
          showMsg(`Please fill required field${missingFields.length > 1 ? "s" : ""}: ${names}`, true);
          const firstEl = $q(first.key);
          if (firstEl) {
            firstEl.scrollIntoView?.({ block: "center", behavior: "smooth" });
            firstEl.focus?.();
          }
          return;
        }

        saveBtn.disabled = true;
        try {
          let payload;
          const statusVal = $q("status").value || "ACTIVE";
          const effDateVal = ($q("effective_date")?.value || "").trim();
          const evidenceRefVal = ($q("evidence_ref")?.value || "").trim();
          const remarksVal = ($q("remarks")?.value || "").trim();
          if (schema.isDepartment) {
            payload = {
              department_code: ($q("department_code")?.value || "").trim().toUpperCase(),
              department_name: ($q("department_name")?.value || "").trim(),
              description: ($q("description")?.value || "").trim(),
              department_head_name: ($q("department_head_name")?.value || "").trim(),
              department_head_employee_id: fieldState.department_head_name_id ? Number(fieldState.department_head_name_id) : null,
              department_head_employee_code: fieldState.department_head_name_code || "",
              status: statusVal,
              remarks: remarksVal
            };
          } else if (schema.isEmployee) {
            payload = {
              employee_code: ($q("employee_code")?.value || "").trim().toUpperCase(),
              employee_name: ($q("employee_name")?.value || "").trim(),
              department: ($q("department")?.value || "").trim(),
              department_id: fieldState.department_id ? Number(fieldState.department_id) : null,
              department_code: fieldState.department_code || "",
              designation: ($q("designation")?.value || "").trim(),
              designation_std_id: fieldState.designation_id ? Number(fieldState.designation_id) : null,
              designation_code: fieldState.designation_code || "",
              date_of_joining: ($q("date_of_joining")?.value || "").trim(),
              mobile_number: ($q("mobile_number")?.value || "").trim(),
              status: statusVal === "INACTIVE" ? "Inactive" : "Active",
              approval_status: statusVal === "DRAFT" ? "DRAFT" : "APPROVED",
              remarks: remarksVal
            };
          } else {
            const data = {};
            for (const f of fields) {
              const rawVal = ($q(f.key)?.value || "").trim();
              if (f.type === "multicombo") {
                data[f.key] = rawVal ? [rawVal] : [];
              } else {
                data[f.key] = rawVal;
              }
              if (f.lookup) {
                if (fieldState[`${f.key}_id`]) data[`${f.key}_id`] = fieldState[`${f.key}_id`];
                if (fieldState[`${f.key}_code`]) data[`${f.key}_code`] = fieldState[`${f.key}_code`];
              }
            }
            payload = {
              data,
              status: statusVal,
              effective_date: effDateVal,
              evidence_ref: evidenceRefVal,
              remarks: remarksVal
            };
          }

          const res = await apiFetch(schema.endpoint, {
            method: "POST",
            body: JSON.stringify(payload)
          });

          let rec;
          if (schema.isDepartment) {
            const row = res.row || {};
            rec = {
              id: Number(row.department_id),
              code: row.department_code || payload.department_code,
              name: row.department_name || payload.department_name,
              status: row.status || statusVal,
              raw: row
            };
          } else if (schema.isEmployee) {
            const row = res.row || res.employee || {};
            rec = {
              id: Number(row.employee_id),
              code: row.employee_code || payload.employee_code,
              name: row.employee_name || payload.employee_name,
              status: row.status || (statusVal === "INACTIVE" ? "Inactive" : "Active"),
              raw: row
            };
          } else {
            const row = res.row || {};
            rec = {
              id: Number(row.record_id),
              code: row.record_code || "",
              name: row.record_name || "",
              status: row.status || statusVal,
              meta: row.data && typeof row.data === "object" ? row.data : {},
              raw: row
            };
          }
          if (!Number.isSafeInteger(rec.id) || rec.id < 1) {
            throw new Error("Record could not be confirmed by the server.");
          }
          rec.display = rec.code && rec.name && rec.code !== rec.name ? `${rec.code} | ${rec.name}` : (rec.name || rec.code);

          broadcastUpdate(canonTarget, rec);
          if (typeof opts.onCreated === "function") opts.onCreated(rec);
          close(rec);
        } catch (err) {
          console.error(`[ERP QuickCreate] Save failed for ${canonTarget}:`, err);
          const msg = err.message || "Could not create record.";
          let firstBadEl = null;
          // Highlight matching field(s) from structured server fieldErrors or message text
          const serverFieldNames = Array.isArray(err.fieldErrors)
            ? err.fieldErrors.map((fe) => String(fe?.field || "").toLowerCase()).filter(Boolean)
            : [];
          const msgLower = msg.toLowerCase();
          fields.forEach((f) => {
            const lbl = String(f.label || "").toLowerCase();
            const key = String(f.key || "").toLowerCase();
            const hit =
              serverFieldNames.includes(lbl) ||
              serverFieldNames.includes(key) ||
              (lbl && msgLower.includes(lbl));
            if (hit) {
              setFieldError(f.key, msg);
              if (!firstBadEl) firstBadEl = $q(f.key);
            }
          });
          if (canonTarget === "pin_code" && (err.code === "DUPLICATE_PIN" || err.existingRow)) {
            const pRow = err.existingRow || null;
            const pCode = pRow?.record_code || ($q("pin_code")?.value || "").trim();
            showMsg(
              pRow
                ? `PIN ${pCode} already exists in PIN-01 (${pRow.data?.district_name || pRow.data?.city_name || pRow.record_name || ""}).`
                : msg,
              false,
              pRow
            );
          } else {
            showMsg(msg, true);
          }
          if (firstBadEl) {
            firstBadEl.scrollIntoView?.({ block: "center", behavior: "smooth" });
            firstBadEl.focus?.();
          }
          saveBtn.disabled = false;
        }
      };

      setTimeout(() => {
        const first = $q(fields[0]?.key);
        if (first && typeof first.focus === "function") first.focus();
      }, 40);
    });
  }

  window.openQuickCreateMaster = openQuickCreateMaster;
  window.openSupportingMasterTarget = openSupportingMasterTarget;
  window.erpMasterQuickCreate = {
    open: openQuickCreateMaster,
    openTarget: openSupportingMasterTarget,
    resolveParentSchema,
    broadcastUpdate,
    showGlobalError,
    showGlobalInfo
  };
})();
