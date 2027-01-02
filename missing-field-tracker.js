/* Global All-Field Completion, Highlight & Register Audit (Manual + Register + Excel Upload)
 * Tracks EVERY editable input, select, lookup combobox & textarea across ALL tabs & sections of ALL ERP forms.
 */
(function () {
  "use strict";
  if (window.__erpMissingTrackerInstalled) return;
  window.__erpMissingTrackerInstalled = true;

  const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const RE_GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i;
  const RE_PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/i;
  const RE_IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/i;
  const RE_DATE = /^(\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})$/;

  const SKIP_INPUT_TYPES = new Set(["hidden", "button", "submit", "reset", "image", "file", "checkbox", "radio"]);
  const FORM_HOST_SELECTORS = [
    ".smx-shell",
    ".vm2-shell",
    ".dm-shell",
    ".em-shell",
    ".gst-shell",
    ".tax-shell",
    ".otc-shell",
    ".enq-shell",
    ".ldm-shell",
    ".glm-shell",
    "#companyModuleContainer form",
    "#companyModuleContainer .ef-window"
  ];
  const REGISTER_TABLE_SELECTORS = [
    "table.smx-table",
    "table.vm2-table",
    "table.dep-table",
    "table.emp-table",
    "table.glm-table",
    "table.gst-table",
    "table.txm-table",
    "table.otc-table"
  ];
  const PREVIEW_TABLE_SELECTORS = [
    ".smx-err-table",
    ".dep-err-table",
    ".gst-imp-table",
    ".vm2-imp-table",
    "[data-excel-preview] table",
    ".smx-modal table",
    ".vm2-modal table",
    ".gst-modal table",
    ".dm-modal table",
    ".em-modal table",
    ".tax-modal table"
  ];
  const SECTION_SELECTORS = [
    "details",
    ".vm2-sec",
    ".vm2-section",
    ".smx-sec",
    ".smx-section",
    ".emp-section",
    ".dep-section",
    ".gst-section",
    ".tax-section",
    ".otc-section",
    ".ef-section",
    "fieldset"
  ];

  const formCursor = new WeakMap();
  const xlCursor = new WeakMap();
  const xlFilterMode = new WeakMap();
  let activeScanRaf = 0;
  let internalMutation = false;

  function isIgnoredMutationTarget(node) {
    if (!node) return true;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || !el.closest) return false;
    return Boolean(
      el.closest(".erp-field-state-tag, .erp-tab-miss-badge, .erp-miss-pill, .erp-sec-fill-pill, .erp-xl-miss-bar, .erp-reg-comp-th, .erp-reg-comp-td")
    );
  }

  function findLabelTextFor(field) {
    const id = field.id;
    if (id) {
      const escId = window.CSS && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"');
      const labelScope = field.closest?.(FORM_HOST_SELECTORS.join(",")) || field.form || field.parentElement || document;
      const lbl = labelScope.querySelector(`label[for="${escId}"]`);
      if (lbl && lbl.textContent) return lbl.textContent.trim();
    }
    const wrapLbl = field.closest("label");
    if (wrapLbl && wrapLbl.textContent) return wrapLbl.textContent.trim();

    const td = field.closest("td");
    if (td && td.previousElementSibling && /label|th/i.test(td.previousElementSibling.tagName + " " + (td.previousElementSibling.className || ""))) {
      return td.previousElementSibling.textContent.trim();
    }

    const grp = field.closest(".smx-field, .vm2-field, .dm-field, .em-field, .emp-field, .dep-field, .gst-field, .tax-field, .otc-field, .enq-field, .ef-field, .form-group, .field-row, div");
    if (grp) {
      const firstLbl = grp.querySelector(":scope > label, :scope > .label, :scope > span");
      if (firstLbl && !firstLbl.contains(field) && !firstLbl.classList.contains("erp-field-state-tag") && firstLbl.textContent) {
        return firstLbl.textContent.trim();
      }
    }
    return field.getAttribute("aria-label") || field.getAttribute("placeholder") || field.name || "";
  }

  function isFieldRequired(field, labelText) {
    if (field.hasAttribute("required")) return true;
    if (field.getAttribute("aria-required") === "true") return true;
    if (field.dataset?.required === "true" || field.dataset?.req === "1") return true;
    if (field.closest("[data-required='true'], .is-required, .req")) return true;
    if (/\*\s*:?\s*$/.test(String(labelText || "").trim())) return true;
    return false;
  }

  function isExcludedControl(field) {
    if (!field || SKIP_INPUT_TYPES.has(String(field.type || "").toLowerCase())) return true;
    if (field.disabled || field.readOnly) return true;
    // Skip auto-generated ID fields displaying AUTO or marked readonly/auto
    const valUpper = String(field.value ?? "").trim().toUpperCase();
    const nm = `${field.name || ""} ${field.id || ""} ${field.placeholder || ""} ${field.className || ""}`.toLowerCase();
    if (/^auto(\s+generated)?$/.test(valUpper) && /id|code|pk|auto/.test(nm)) return true;
    if (/search|filter|quick.?jump|t.?code|master_folder_search|efgxm|conflictmode|impstatus|smx-q|vm2_q|dep.*search|emp.*search|reg.*filter|^lr(search|source|enq|emp|date|followup|sort|pagesize)\b|ldm4layoutsel|globalerplayoutsel/.test(nm)) return true;
    if (field.closest('[data-missing-skip="1"], .ldm4-filter-bar, .ldm4-filter-group, .ldm4-pager, .ldm4-sidebar, .ldm4-screen-bar, .ldm4-shell:not([data-ldm-tab="entry"]), .vm2-reg-filters, .glm-toolbar, .gst-toolbar, .otc-toolbar, .txm-toolbar, .emp-toolbar, .dep-toolbar, #enqRegFilterForm, .filter-bar, [data-filter-bar], [data-toolbar]')) return true;
    if (field.closest(".mst2-topbar, .mst2-footer, .ef-gxm-modal, .erp-xl-miss-bar, thead, .smx-toolbar, .vm2-toolbar-reg, .smx-reg-head, .vm2-reg-head, .emp-reg-bar, .dep-reg-bar, .smx-view-reg, .vm2-view-reg, .erp-win-bar")) return true;
    if (field.closest('[role="tabpanel"][data-reg="1"]')) return true;
    // Exclude hidden Register view inside Standard Masters / VHC-01 / DEP / EMP shells
    const regView = field.closest('[id$="_regView"], [id$="_registerView"], .smx-reg-shell, .vm2-reg-shell, .emp-reg-shell, .dep-reg-shell');
    if (regView) return true;
    // Exclude hidden Excel/modal overlays when scanning the main entry form
    if (field.closest(".smx-modal, .vm2-modal, .vm2-modal-bg, .gst-modal, .dm-modal, .em-modal, .tax-modal, .mg-shell, .ldm4-modal-bg")) return true;
    // Exclude hidden native input backing an app-select/searchable combo if sibling combo is tracked
    if (field.classList.contains("app-select-native")) return true;
    return false;
  }

  /**
   * Evaluates every editable field and returns:
   *  - { state: "req" | "invalid" | "blank" | "valid", reason, tag, field, labelText }
   */
  function evaluateField(field) {
    if (isExcludedControl(field)) return null;
    const labelText = findLabelTextFor(field);
    const val = String(field.value ?? "").trim();
    const required = isFieldRequired(field, labelText);

    if (field.dataset?.lookupInvalid === "true" || field.dataset?.inactiveRef === "true" || field.getAttribute("aria-invalid") === "true") {
      return { field, state: "invalid", reason: "Select active parent", tag: "INVALID", labelText, required };
    }

    if (!val) {
      if (required) return { field, state: "req", reason: "Required", tag: "REQUIRED", labelText, required: true };
      return { field, state: "blank", reason: "Blank (optional)", tag: "BLANK", labelText, required: false };
    }

    const type = String(field.type || "").toLowerCase();
    const keyHint = `${field.name || ""} ${field.id || ""} ${labelText}`.toLowerCase();

    if (type === "email" || /\bemail\b/.test(keyHint)) {
      if (!RE_EMAIL.test(val)) return { field, state: "invalid", reason: "Invalid email", tag: "INVALID EMAIL", labelText, required };
    } else if (type === "date" || (/\bdate\b/.test(keyHint) && /\d{2,4}[-/]\d{2}[-/]\d{2,4}/.test(val))) {
      const dateIsValid = type === "date" ? /^\d{4}-\d{2}-\d{2}$/.test(val) : RE_DATE.test(val);
      if (!dateIsValid) return { field, state: "invalid", reason: "Invalid date", tag: "INVALID DATE", labelText, required };
    } else if (type === "number") {
      const n = Number(val);
      if (Number.isNaN(n)) return { field, state: "invalid", reason: "Invalid number", tag: "INVALID", labelText, required };
      if (field.min !== "" && field.min !== undefined && n < Number(field.min)) return { field, state: "invalid", reason: `Min ${field.min}`, tag: `MIN ${field.min}`, labelText, required };
      if (field.max !== "" && field.max !== undefined && n > Number(field.max)) return { field, state: "invalid", reason: `Max ${field.max}`, tag: `MAX ${field.max}`, labelText, required };
    } else if (/gstin/.test(keyHint) && !RE_GSTIN.test(val)) {
      return { field, state: "invalid", reason: "Invalid GSTIN", tag: "INVALID GSTIN", labelText, required };
    } else if (/\bpan\b/.test(keyHint) && !/company|panel|span|expand/.test(keyHint) && !RE_PAN.test(val)) {
      return { field, state: "invalid", reason: "Invalid PAN", tag: "INVALID PAN", labelText, required };
    } else if (/\bifsc\b/.test(keyHint) && !RE_IFSC.test(val)) {
      return { field, state: "invalid", reason: "Invalid IFSC", tag: "INVALID IFSC", labelText, required };
    }

    return { field, state: "valid", reason: "", tag: "", labelText, required };
  }

  function findComboWrap(field) {
    return field.closest(".app-select-wrap, .smx-combo, .smx-lookup, .vm2-combo, .mqc-wrap");
  }

  function applyFieldVisual(ev) {
    const { field, state, tag, reason } = ev;
    const comboWrap = findComboWrap(field);
    const anchor = comboWrap || field;

    field.classList.remove("erp-field-missing", "erp-field-blank", "erp-field-valid");
    if (comboWrap) comboWrap.classList.remove("erp-field-missing-wrap", "erp-field-blank-wrap");
    field.dataset.erpFieldState = state;

    const existing = anchor.nextElementSibling;
    const hasTag = existing && existing.classList.contains("erp-field-state-tag");

    if (state === "req" || state === "invalid") {
      field.classList.add("erp-field-missing");
      if (comboWrap) comboWrap.classList.add("erp-field-missing-wrap");
      const chip = hasTag ? existing : document.createElement("span");
      chip.className = "erp-field-state-tag is-req";
      chip.textContent = tag || "REQUIRED";
      chip.title = reason || tag;
      if (!hasTag) {
        chip.setAttribute("role", "note");
        anchor.insertAdjacentElement("afterend", chip);
      }
    } else if (state === "blank") {
      field.classList.add("erp-field-blank");
      if (comboWrap) comboWrap.classList.add("erp-field-blank-wrap");
      const chip = hasTag ? existing : document.createElement("span");
      chip.className = "erp-field-state-tag is-blank";
      chip.textContent = "BLANK";
      chip.title = "Optional editable field is blank";
      if (!hasTag) {
        chip.setAttribute("role", "note");
        anchor.insertAdjacentElement("afterend", chip);
      }
    } else {
      field.classList.add("erp-field-valid");
      if (hasTag) existing.remove();
    }
  }

  function findTabContext(host, field) {
    const pane = field.closest('[role="tabpanel"], .vm2-pane, .smx-pane, .dm-pane, .em-pane, .gst-pane, .tax-pane, [data-tab-pane], [data-pane]');
    if (!pane || !host.contains(pane)) return null;
    const paneId = pane.id || pane.dataset?.tabPane || pane.dataset?.pane || pane.dataset?.tab;
    let tabBtn = null;
    if (paneId) {
      tabBtn = host.querySelector(`[aria-controls="${paneId}"], [data-tab="${paneId}"], [data-pane="${paneId}"], [data-target="#${paneId}"]`);
    }
    if (!tabBtn && pane.getAttribute("aria-labelledby")) {
      tabBtn = host.querySelector(`#${pane.getAttribute("aria-labelledby")}`);
    }
    return { pane, tabBtn };
  }

  function updateSectionCompletionPills(host, evaluations) {
    const sections = host.querySelectorAll(SECTION_SELECTORS.join(","));
    for (const sec of sections) {
      if (sec.closest(".smx-modal, .vm2-modal, .vm2-modal-bg, .ef-gxm-modal")) continue;
      const head = sec.querySelector(":scope > summary, :scope > .vm2-sec-head, :scope > .smx-sec-head, :scope > .emp-section-head, :scope > .dep-section-head, :scope > .gst-sec-head, :scope > legend, :scope > h3, :scope > h4");
      if (!head) continue;
      const secEvals = evaluations.filter((ev) => sec.contains(ev.field));
      if (!secEvals.length) continue;
      const filled = secEvals.filter((ev) => ev.state === "valid").length;
      const total = secEvals.length;
      const hasReq = secEvals.some((ev) => ev.state === "req" || ev.state === "invalid");

      // Replace static "15 FIELDS" badge if present
      head.querySelectorAll("span, small, .vm2-badge, .smx-badge").forEach((el) => {
        if (el.classList.contains("erp-sec-fill-pill")) return;
        if (/^\d+\s+FIELDS?$/i.test(el.textContent.trim())) {
          el.style.display = "none";
        }
      });

      let pill = head.querySelector(":scope > .erp-sec-fill-pill");
      if (!pill) {
        pill = document.createElement("span");
        pill.className = "erp-sec-fill-pill";
        head.appendChild(pill);
      }
      pill.textContent = `${filled} / ${total} FILLED`;
      pill.classList.toggle("is-done", filled === total);
      pill.classList.toggle("is-has-req", filled < total && hasReq);
    }
  }

  function findFormBar(host) {
    return host.querySelector(".erp-uni-sub-right, .smx-topbar, .smx-subbar, .vm2-tabs, .vm2-toolbar, .dm-tabs, .em-tabs, .gst-tabs, .tax-tabs, .otc-head, .enq-head, .ef-head, [role='tablist'], .ef-toolbar");
  }

  function ensureJumpPill(host, filled, total, blankCount, reqCount) {
    let pill = host.querySelector(':scope .erp-miss-pill[data-erp-miss-pill="1"]');
    const bar = findFormBar(host);
    if (!bar) return;
    if (!pill) {
      pill = document.createElement("button");
      pill.type = "button";
      pill.className = "erp-miss-pill";
      pill.dataset.erpMissPill = "1";
      pill.title = "Jump to next blank or required field across all tabs & sections (Alt+M)";
      pill.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        jumpNextMissing(host);
      });
      bar.appendChild(pill);
    }
    pill.hidden = total === 0;
    if (blankCount > 0) {
      pill.classList.remove("is-ok");
      pill.classList.toggle("is-req", reqCount > 0);
      pill.innerHTML = `<span class="erp-miss-dot" aria-hidden="true"></span><span>Filled: ${filled} / ${total} &middot; Blank: ${blankCount} &middot; Next</span>`;
    } else {
      pill.classList.remove("is-req");
      pill.classList.add("is-ok");
      pill.innerHTML = `<span class="erp-miss-dot" aria-hidden="true"></span><span>Filled: ${filled} / ${total} &middot; Complete</span>`;
    }
  }

  function scanFormHost(host) {
    if (!host || !host.isConnected) return;
    if (host.id === "efMstHub" || host.dataset?.formCode === "MST-HUB" || host.classList.contains("mg-shell")) return;
    if (host.classList.contains("ldm4-shell") && host.dataset?.ldmTab && host.dataset.ldmTab !== "entry") {
      // Remove any stale missing-field tags/pills on non-entry LDM-01 tabs (Register / Screening / Summary / Upload)
      host.querySelectorAll(".erp-field-state-tag, .erp-miss-pill").forEach((n) => n.remove());
      return;
    }

    const fields = host.querySelectorAll("input, select, textarea, [data-tgl]");
    if (!fields.length) return;

    const vehicleSchema = window.erpVehicleMasterV2Schema;
    const isVehicleForm = Boolean(vehicleSchema?.FIELDS?.length && host.querySelector(".vm2-shell, [data-inp='reg_no']"));
    if (isVehicleForm) {
      const record = {};
      const controlsByKey = new Map();
      for (const control of fields) {
        const key = control.dataset?.inp || control.dataset?.lkpInp || control.name || control.dataset?.tgl;
        if (!key) continue;
        controlsByKey.set(key, control);
        record[key] = control.type === "file"
          ? (control.files?.length ? control.files[0].name : (control.dataset?.existingFile || control.dataset?.storedValue || ""))
          : (control.matches?.("[data-tgl]") ? control.getAttribute("aria-checked") === "true" : (control.type === "checkbox" ? control.checked : control.value));
      }
      const all = computeRecordCompleteness(vehicleSchema.FIELDS, record);
      const vehicleEvals = [];
      for (const schemaField of vehicleSchema.FIELDS) {
        const control = controlsByKey.get(schemaField.key);
        if (!control || schemaField.type === "file" || schemaField.type === "auto") continue;
        const one = computeRecordCompleteness([schemaField], record);
        if (!one.total) continue;
        const ev = evaluateField(control);
        if (ev) vehicleEvals.push(ev);
      }
      const tabStats = new Map();
      for (const ev of vehicleEvals) {
        applyFieldVisual(ev);
        if (ev.state !== "valid") {
          const ctx = findTabContext(host, ev.field);
          if (ctx?.tabBtn) {
            const current = tabStats.get(ctx.tabBtn) || { count: 0, hasReq: false };
            current.count += 1;
            if (ev.state === "req" || ev.state === "invalid") current.hasReq = true;
            tabStats.set(ctx.tabBtn, current);
          }
        }
      }
      const tabs = host.querySelectorAll('[role="tab"], .vm2-tab, [data-tab]');
      for (const btn of tabs) {
        const st = tabStats.get(btn);
        let badge = btn.querySelector(":scope > .erp-tab-miss-badge");
        if (st?.count) {
          if (!badge) { badge = document.createElement("span"); badge.className = "erp-tab-miss-badge"; btn.appendChild(badge); }
          badge.textContent = String(st.count);
          badge.classList.toggle("is-req", st.hasReq);
        } else if (badge) badge.remove();
      }
      for (const section of vehicleSchema.SECTIONS) {
        const container = host.querySelector(`[data-sec="${section.key}"]`);
        const head = container?.querySelector(":scope > .vm2-sec-head, :scope > summary, :scope > h3, :scope > h4");
        if (!container || !head) continue;
        const sectionFields = vehicleSchema.BY_SECTION?.[section.key] || vehicleSchema.FIELDS.filter(f => f.section === section.key);
        const stats = computeRecordCompleteness(sectionFields, record);
        head.querySelectorAll(".vm2-sec-badge").forEach((badge) => { badge.hidden = true; badge.style.display = "none"; });
        let pill = head.querySelector(":scope > .erp-sec-fill-pill");
        if (!pill) { pill = document.createElement("span"); pill.className = "erp-sec-fill-pill"; head.appendChild(pill); }
        pill.textContent = stats.docsTotal
          ? `${stats.filled} / ${stats.total} FILLED · Docs: ${stats.docsFilled} / ${stats.docsTotal}`
          : `${stats.filled} / ${stats.total} FILLED`;
        pill.classList.toggle("is-done", stats.blank === 0 && stats.docsFilled === stats.docsTotal);
        pill.classList.toggle("is-has-req", stats.reqMissing > 0);
      }
      const docsText = all.docsTotal ? ` · Docs: ${all.docsFilled} / ${all.docsTotal}` : "";
      const blankCount = all.blank;
      ensureJumpPill(host, all.filled, all.total, blankCount, all.reqMissing);
      const summary = host.querySelector('.erp-miss-pill[data-erp-miss-pill="1"]');
      if (summary && all.docsTotal) {
        const span = summary.querySelector("span:last-child");
        if (span) span.textContent = `Filled: ${all.filled} / ${all.total}${docsText} · ${blankCount ? `Blank: ${blankCount} · Next` : (all.docsFilled === all.docsTotal ? "Complete" : "Docs pending")}`;
      }
      return;
    }

    const evaluations = [];
    const tabStats = new Map();
    const allTabs = host.querySelectorAll('[role="tab"], .vm2-tab, .smx-tab, .dm-tab, .em-tab, .gst-tab, .tax-tab, [data-tab]');

    for (const f of fields) {
      const ev = evaluateField(f);
      if (!ev) continue;
      evaluations.push(ev);
      applyFieldVisual(ev);
      if (ev.state !== "valid") {
        const ctx = findTabContext(host, f);
        if (ctx?.tabBtn) {
          const cur = tabStats.get(ctx.tabBtn) || { count: 0, hasReq: false };
          cur.count += 1;
          if (ev.state === "req" || ev.state === "invalid") cur.hasReq = true;
          tabStats.set(ctx.tabBtn, cur);
        }
      }
    }

    if (!evaluations.length) return;

    const total = evaluations.length;
    const filled = evaluations.filter((e) => e.state === "valid").length;
    const blankCount = total - filled;
    const reqCount = evaluations.filter((e) => e.state === "req" || e.state === "invalid").length;

    // Update tab badges
    for (const btn of allTabs) {
      const st = tabStats.get(btn);
      let badge = btn.querySelector(":scope > .erp-tab-miss-badge");
      if (st && st.count > 0) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "erp-tab-miss-badge";
          btn.appendChild(badge);
        }
        badge.textContent = String(st.count);
        badge.classList.toggle("is-req", st.hasReq);
        badge.title = `${st.count} blank/missing field${st.count === 1 ? "" : "s"} in this tab`;
      } else if (badge) {
        badge.remove();
      }
    }

    updateSectionCompletionPills(host, evaluations);
    ensureJumpPill(host, filled, total, blankCount, reqCount);
  }

  function jumpNextMissing(host) {
    const targetHost = host || document.querySelector("#companyModuleContainer .smx-shell, #companyModuleContainer .vm2-shell, #companyModuleContainer .dm-shell, #companyModuleContainer .em-shell, #companyModuleContainer .gst-shell, #companyModuleContainer .otc-shell, #companyModuleContainer form");
    if (!targetHost) return false;
    const candidates = [...targetHost.querySelectorAll(".erp-field-missing, .erp-field-blank")];
    if (!candidates.length) return false;
    let idx = formCursor.get(targetHost) ?? -1;
    idx = (idx + 1) % candidates.length;
    formCursor.set(targetHost, idx);
    const field = candidates[idx];

    // 1. Switch hidden tab if needed
    const ctx = findTabContext(targetHost, field);
    if (ctx?.tabBtn) {
      const paneHidden = field.offsetParent === null || ctx.pane.hidden || getComputedStyle(ctx.pane).display === "none";
      if (paneHidden) ctx.tabBtn.click();
    }

    // 2. Auto-expand any collapsed <details> or accordion wrapping this field
    let node = field.parentElement;
    while (node && targetHost.contains(node)) {
      if (node.tagName === "DETAILS" && !node.open) {
        node.open = true;
      }
      if (node.classList?.contains("is-collapsed") || node.classList?.contains("collapsed")) {
        const toggler = node.querySelector(":scope > .vm2-sec-head, :scope > .smx-sec-head, :scope > button, :scope > .accordion-header");
        if (toggler) toggler.click();
        else node.classList.remove("is-collapsed", "collapsed");
      }
      node = node.parentElement;
    }

    requestAnimationFrame(() => {
      setTimeout(() => {
        try { field.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {}
        try { field.focus({ preventScroll: true }); } catch {}
        field.classList.remove("erp-miss-pulse");
        void field.offsetWidth;
        field.classList.add("erp-miss-pulse");
      }, 45);
    });
    return true;
  }

  // === SCHEMA-EXACT RECORD COMPLETENESS HELPER (Register <-> Entry Form Parity) ===
  function computeRecordCompleteness(schemaFields, record, extraMetaKeys) {
    const fields = Array.isArray(schemaFields) ? schemaFields : [];
    const dataObj = record?.data && typeof record.data === "object"
      ? record.data
      : (record?.payload && typeof record.payload === "object" ? record.payload : (record || {}));
    const hasValue = (value) => {
      if (Array.isArray(value)) return value.length > 0;
      return String(value ?? "").trim() !== "";
    };
    const truthyFlag = (value) => ["1", "true", "yes", "y", "on"].includes(String(value ?? "").trim().toLowerCase());
    const applicable = (field) => {
      if (field.showWhen) return truthyFlag(dataObj[field.showWhen]);
      if (["monthly_emi", "loan_provider", "loan_account_ref", "loan_start_date", "loan_end_date"].includes(field.key)) return truthyFlag(dataObj.is_financed);
      if (["lease_rental", "lease_agreement_ref", "hire_agreement_ref"].includes(field.key)) return truthyFlag(dataObj.is_leased_or_hired);
      if (/^national_permit_/.test(field.key) && hasValue(dataObj.state_permit_no)) return false;
      if (/^state_permit_/.test(field.key) && hasValue(dataObj.national_permit_no)) return false;
      return true;
    };
    let total = 0, filled = 0, reqMissing = 0, docsTotal = 0, docsFilled = 0;
    for (const field of fields) {
      if (!field || !field.key || field.readonly || field.auto || field.type === "auto" || field.type === "hidden" || field.type === "checkbox" || field.type === "radio") continue;
      if (!applicable(field)) continue;
      const value = dataObj[field.key] ?? record?.[field.key];
      if (field.type === "file" && field.section === "documents") {
        docsTotal += 1;
        if (hasValue(value)) docsFilled += 1;
        continue;
      }
      total += 1;
      if (hasValue(value)) filled += 1;
      else if (field.req || field.required || field.required === true) reqMissing += 1;
    }
    if (Array.isArray(extraMetaKeys)) {
      for (const key of extraMetaKeys) {
        total += 1;
        if (hasValue(record?.[key] ?? dataObj[key])) filled += 1;
      }
    }
    return { filled, total, blank: Math.max(0, total - filled), reqMissing, docsFilled, docsTotal };
  }

  // === REGISTER TABLE COMPLETENESS AUDIT COLUMN ===
  function enhanceRegisterTable(table) {
    if (!table || !table.isConnected) return;
    if (table.closest(".ef-gxm-modal, .mg-shell, .erp-bp-overlay")) return;
    const theadRow = table.querySelector("thead tr");
    const tbody = table.querySelector("tbody");
    if (!theadRow || !tbody) return;
    const ths = [...theadRow.querySelectorAll("th")];
    if (ths.length < 3) return;

    // Insert Completeness header right before Action(s) column (or append at end)
    let compIdx = ths.findIndex((th) => th.classList.contains("erp-reg-comp-th"));
    if (compIdx === -1) {
      const actionIdx = ths.findIndex((th) => /action/i.test(th.textContent.trim()));
      const newTh = document.createElement("th");
      newTh.className = "erp-reg-comp-th";
      newTh.textContent = "Completeness";
      if (actionIdx >= 0) {
        theadRow.insertBefore(newTh, ths[actionIdx]);
        compIdx = actionIdx;
      } else {
        theadRow.appendChild(newTh);
        compIdx = ths.length;
      }
    }

    const rows = [...tbody.querySelectorAll("tr")];
    const headerCount = theadRow.querySelectorAll("th").length;
    for (const tr of rows) {
      const tds = [...tr.querySelectorAll("td")];
      if (!tds.length) continue;
      // Handle empty-state colspan rows cleanly
      if (tds.length === 1 && tds[0].hasAttribute("colspan")) {
        tds[0].setAttribute("colspan", String(headerCount));
        continue;
      }

      let filled = Number(tr.dataset.erpFilled);
      let total = Number(tr.dataset.erpTotal);
      let reqMissing = Number(tr.dataset.erpReqMissing || 0);
      const docsFilled = Number(tr.dataset.erpDocsFilled || 0);
      const docsTotal = Number(tr.dataset.erpDocsTotal || 0);

      if (Number.isNaN(total) || total <= 0) {
        // Fallback generic calculation from visible data cells
        const dataCells = tds.filter((td) => {
          if (td.classList.contains("erp-reg-comp-td")) return false;
          if (td.classList.contains("col-num") || td.classList.contains("col-chk") || td.classList.contains("col-actions")) return false;
          if (td.querySelector("input[type='checkbox'], button[data-edit], button[data-edit-btn], button[data-del]")) return false;
          return true;
        });
        total = dataCells.length;
        filled = dataCells.filter((td) => {
          const t = td.textContent.trim();
          return Boolean(t && t !== "—" && t !== "-" && t.toUpperCase() !== "N/A");
        }).length;
        reqMissing = 0;
      }

      const blank = Math.max(0, total - filled);
      const badgeCls = blank === 0 ? "is-complete" : (reqMissing > 0 ? "is-req" : "is-blank");
      const baseLabel = blank === 0 ? (docsTotal > 0 && docsFilled < docsTotal ? `Fields Complete (${filled}/${total})` : `Complete (${filled}/${total})`) : `${filled}/${total} · ${blank} Blank`;
      const label = docsTotal > 0 ? `${baseLabel} · Docs: ${docsFilled}/${docsTotal}` : baseLabel;

      let compTd = tr.querySelector(":scope > td.erp-reg-comp-td");
      if (!compTd) {
        compTd = document.createElement("td");
        compTd.className = "erp-reg-comp-td";
        const refTd = tr.children[compIdx] || null;
        tr.insertBefore(compTd, refTd);
      }
      const curBadge = compTd.querySelector(".erp-reg-comp-badge");
      if (!curBadge || curBadge.textContent !== label) {
        compTd.innerHTML = `<span class="erp-reg-comp-badge ${badgeCls}" title="${blank === 0 ? "All editable fields complete" : `${blank} blank/missing editable field(s) — click Edit to complete`}">${label}</span>`;
      }
    }
  }

  // === PART B: EXCEL UPLOAD PREVIEW MODALS ===
  function enhanceExcelPreviewTable(table) {
    if (!table || !table.isConnected || table.closest(".ef-gxm-modal")) return;
    const tbody = table.querySelector("tbody");
    if (!tbody) return;
    const rows = [...tbody.querySelectorAll("tr")];
    if (!rows.length) return;

    const headers = [...table.querySelectorAll("thead th")].map((th) => th.textContent.trim().toLowerCase());
    const isErrReportTable = table.classList.contains("smx-err-table") || table.classList.contains("dep-err-table") || (headers.includes("error description") && headers.some((h) => h.includes("field")));
    const statusIdx = headers.findIndex((h) => h.includes("status") || h.includes("error") || h.includes("valid"));

    let errorRowCount = 0;
    let validRowCount = 0;

    for (const tr of rows) {
      const tds = [...tr.querySelectorAll("td")];
      if (!tds.length) continue;
      const rowText = tr.textContent.toLowerCase();
      let rowHasError = isErrReportTable || tr.classList.contains("is-err") || tr.classList.contains("has-error") || /\berror\b|\binvalid\b|\bmissing\b|\bnot found\b|\bnot exist\b/.test(rowText);

      if (isErrReportTable) {
        const enteredIdx = headers.findIndex((h) => h.includes("entered") || h.includes("value"));
        const descIdx = headers.findIndex((h) => h.includes("description") || h.includes("error"));
        const descText = descIdx >= 0 && tds[descIdx] ? tds[descIdx].textContent.trim() : "Invalid or missing value";
        const targetCell = (enteredIdx >= 0 && tds[enteredIdx]) ? tds[enteredIdx] : tds[0];
        if (targetCell) {
          targetCell.classList.add("erp-xl-cell-missing");
          targetCell.title = descText;
        }
      } else {
        tds.forEach((td, cIdx) => {
          const hText = headers[cIdx] || "";
          const val = td.textContent.trim();
          const isReqCol = /\*/.test(hText);
          if (td.dataset?.error || (isReqCol && (!val || val === "—" || val === "-"))) {
            rowHasError = true;
            td.classList.add("erp-xl-cell-missing");
            td.title = td.dataset?.error || "Required value missing";
          } else if (cIdx === statusIdx && /err|invalid|fail|miss/i.test(val)) {
            rowHasError = true;
            td.classList.add("erp-xl-cell-missing");
            td.title = val;
          }
        });
      }

      tr.dataset.erpXlRowState = rowHasError ? "error" : "valid";
      if (rowHasError) errorRowCount++;
      else validRowCount++;
    }

    let bar = table.previousElementSibling;
    if (!bar || !bar.classList.contains("erp-xl-miss-bar")) {
      bar = document.createElement("div");
      bar.className = "erp-xl-miss-bar";
      bar.dataset.erpXlBar = "1";
      bar.innerHTML = `
        <button type="button" class="erp-xl-filter-btn is-active" data-xl-filter="all">All Rows (${rows.length})</button>
        <button type="button" class="erp-xl-filter-btn" data-xl-filter="valid">Valid Rows (${validRowCount})</button>
        <button type="button" class="erp-xl-filter-btn is-err-toggle" data-xl-filter="error">Missing / Error Rows Only (${errorRowCount})</button>
        <button type="button" class="erp-xl-jump-btn" data-xl-jump="1">Next Missing Cell</button>
      `;
      table.parentNode.insertBefore(bar, table);

      bar.querySelectorAll("[data-xl-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const mode = btn.dataset.xlFilter;
          xlFilterMode.set(table, mode);
          bar.querySelectorAll("[data-xl-filter]").forEach((b) => b.classList.toggle("is-active", b === btn));
          applyXlFilter(table, mode);
        });
      });

      bar.querySelector("[data-xl-jump]").addEventListener("click", () => {
        const cells = [...table.querySelectorAll("td.erp-xl-cell-missing")];
        if (!cells.length) return;
        let idx = xlCursor.get(table) ?? -1;
        idx = (idx + 1) % cells.length;
        xlCursor.set(table, idx);
        const cell = cells[idx];
        const parentRow = cell.closest("tr");
        if (parentRow && parentRow.classList.contains("erp-xl-row-hidden")) {
          xlFilterMode.set(table, "error");
          applyXlFilter(table, "error");
          bar.querySelectorAll("[data-xl-filter]").forEach((b) => b.classList.toggle("is-active", b.dataset.xlFilter === "error"));
        }
        try { cell.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }); } catch {}
        cell.classList.remove("erp-miss-pulse");
        void cell.offsetWidth;
        cell.classList.add("erp-miss-pulse");
      });
    } else {
      const bAll = bar.querySelector('[data-xl-filter="all"]');
      const bVal = bar.querySelector('[data-xl-filter="valid"]');
      const bErr = bar.querySelector('[data-xl-filter="error"]');
      if (bAll) bAll.textContent = `All Rows (${rows.length})`;
      if (bVal) bVal.textContent = `Valid Rows (${validRowCount})`;
      if (bErr) bErr.textContent = `Missing / Error Rows Only (${errorRowCount})`;
    }

    const jumpBtn = bar.querySelector("[data-xl-jump]");
    if (jumpBtn) jumpBtn.disabled = table.querySelectorAll("td.erp-xl-cell-missing").length === 0;
    const mode = xlFilterMode.get(table) || "all";
    applyXlFilter(table, mode);
  }

  function applyXlFilter(table, mode) {
    table.querySelectorAll("tbody tr").forEach((tr) => {
      const st = tr.dataset.erpXlRowState || "valid";
      const hide = (mode === "valid" && st === "error") || (mode === "error" && st !== "error");
      tr.classList.toggle("erp-xl-row-hidden", hide);
    });
  }

  function runScan() {
    if (internalMutation) return;
    internalMutation = true;
    try {
      const seenHosts = new Set();
      for (const sel of FORM_HOST_SELECTORS) {
        document.querySelectorAll(sel).forEach((el) => {
          if (seenHosts.has(el)) return;
          seenHosts.add(el);
          scanFormHost(el);
        });
      }
      const seenRegTables = new Set();
      for (const sel of REGISTER_TABLE_SELECTORS) {
        document.querySelectorAll(sel).forEach((tbl) => {
          if (seenRegTables.has(tbl)) return;
          if (tbl.closest(".smx-modal, .vm2-modal, .gst-modal, .ef-gxm-modal")) return;
          seenRegTables.add(tbl);
          enhanceRegisterTable(tbl);
        });
      }
      const seenTables = new Set();
      for (const sel of PREVIEW_TABLE_SELECTORS) {
        document.querySelectorAll(sel).forEach((tbl) => {
          if (seenTables.has(tbl)) return;
          seenTables.add(tbl);
          enhanceExcelPreviewTable(tbl);
        });
      }
    } catch {}
    finally {
      internalMutation = false;
    }
  }

  const pendingScanRoots = new Set();
  let fullScanRequested = false;

  function scanScoped(root) {
    if (!root || root.nodeType !== 1 || internalMutation) return;
    internalMutation = true;
    try {
      const hosts = new Set();
      const hostSelector = FORM_HOST_SELECTORS.join(",");
      const closestHost = root.closest?.(hostSelector);
      if (closestHost) hosts.add(closestHost);
      if (root.matches?.(hostSelector)) hosts.add(root);
      root.querySelectorAll?.(hostSelector).forEach((host) => hosts.add(host));
      hosts.forEach(scanFormHost);
      const scanTables = (selectors, handler, skipModal) => {
        const selector = selectors.join(",");
        const tables = new Set();
        if (root.matches?.(selector)) tables.add(root);
        root.querySelectorAll?.(selector).forEach((table) => tables.add(table));
        tables.forEach((table) => {
          if (!skipModal || !table.closest(".smx-modal, .vm2-modal, .gst-modal, .ef-gxm-modal")) handler(table);
        });
      };
      scanTables(REGISTER_TABLE_SELECTORS, enhanceRegisterTable, true);
      scanTables(PREVIEW_TABLE_SELECTORS, enhanceExcelPreviewTable, false);
    } finally { internalMutation = false; }
  }

  function scheduleScan(root) {
    if (root && root.nodeType === 1) pendingScanRoots.add(root);
    else fullScanRequested = true;
    if (activeScanRaf) return;
    activeScanRaf = requestAnimationFrame(() => {
      activeScanRaf = 0;
      if (fullScanRequested) {
        fullScanRequested = false;
        pendingScanRoots.clear();
        runScan();
        return;
      }
      const roots = [...pendingScanRoots];
      pendingScanRoots.clear();
      roots.forEach((node) => { if (node.isConnected) scanScoped(node); });
    });
  }

  function rescan(root) { scheduleScan(root && root.nodeType === 1 ? root : null); }

  document.addEventListener("input", (e) => {
    const host = e.target?.closest?.(FORM_HOST_SELECTORS.join(","));
    if (host) scheduleScan(host);
  }, true);

  document.addEventListener("change", (e) => {
    const host = e.target?.closest?.(FORM_HOST_SELECTORS.join(","));
    if (host) scheduleScan(host);
  }, true);

  document.addEventListener("click", (e) => {
    if (e.target?.closest?.('[data-missing-skip="1"], .ldm4-sidebar, .ldm4-filter-bar, .ldm4-shell:not([data-ldm-tab="entry"])')) return;
    const target = e.target?.closest?.('[role="tab"], [data-tab], [data-edit], [data-edit-btn], .vm2-tab, .smx-tab, .emp-tab, .dep-tab, summary');
    if (target) {
      const host = target.closest?.(FORM_HOST_SELECTORS.join(","));
      setTimeout(() => scheduleScan(host || target), 60);
    }
  }, true);

  document.addEventListener("keydown", (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "m") {
      if (jumpNextMissing()) e.preventDefault();
    }
  });

  const observer = new MutationObserver((mutations) => {
    if (internalMutation) return;
    const hostSelector = FORM_HOST_SELECTORS.join(",");
    const tableSelector = REGISTER_TABLE_SELECTORS.concat(PREVIEW_TABLE_SELECTORS).join(",");
    for (const mutation of mutations) {
      const added = [...(mutation.addedNodes || [])];
      if (added.length && added.every((node) => {
        const el = node.nodeType === 1 ? node : node.parentElement;
        return !el || el.matches?.(".erp-field-state-tag, .erp-tab-miss-badge, .erp-miss-pill, .erp-sec-fill-pill, .erp-xl-miss-bar, .erp-reg-comp-th, .erp-reg-comp-td");
      })) continue;
      if (isIgnoredMutationTarget(mutation.target)) continue;
      const target = mutation.target?.nodeType === 1 ? mutation.target : mutation.target?.parentElement;
      if (target?.closest?.('[data-missing-skip="1"], .ldm4-shell:not([data-ldm-tab="entry"])')) continue;
      const host = target?.closest?.(hostSelector);
      if (host) scheduleScan(host);
      for (const node of added) {
        if (node.nodeType !== 1) continue;
        if (node.closest?.('[data-missing-skip="1"], .ldm4-shell:not([data-ldm-tab="entry"])')) continue;
        const nodeHost = node.matches?.(hostSelector) ? node : node.closest?.(hostSelector);
        if (nodeHost) scheduleScan(nodeHost);
        else if (node.matches?.(tableSelector) || node.querySelector?.(hostSelector) || node.querySelector?.(tableSelector)) scheduleScan(node);
      }
    }
  });

  function start() {
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
      scheduleScan();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.erpMissingTracker = {
    scanNow: runScan,
    rescan,
    jumpNextMissing,
    enhanceRegisterTable,
    enhanceExcelPreviewTable,
    computeRecordCompleteness
  };
})();
