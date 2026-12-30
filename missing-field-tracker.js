/* Global Missing-Field Highlight & Tab-to-Tab Missing Toggle (Manual + Excel Upload)
 * Works across ALL 16 Master Groups, Standard Masters, Core Masters, Fleet, Finance/GST/Tax, CRM & Mode 1 OPS forms.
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

  const SKIP_INPUT_TYPES = new Set(["hidden", "button", "submit", "reset", "image", "file"]);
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
    "#companyModuleContainer form",
    "#companyModuleContainer .ef-window"
  ];
  const PREVIEW_TABLE_SELECTORS = [
    ".smx-err-table",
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

  const formCursor = new WeakMap();
  const xlCursor = new WeakMap();
  const xlFilterMode = new WeakMap(); // "all" | "valid" | "error"
  let activeScanRaf = 0;
  let internalMutation = false;

  function isIgnoredMutationTarget(node) {
    if (!node) return true;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || !el.closest) return false;
    return Boolean(
      el.closest(".erp-field-missing-msg, .erp-tab-miss-badge, .erp-miss-pill, .erp-xl-miss-bar")
    );
  }

  function findLabelTextFor(field) {
    const id = field.id;
    if (id) {
      const lbl = document.querySelector(`label[for="${CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"')}"]`);
      if (lbl && lbl.textContent) return lbl.textContent.trim();
    }
    const wrapLbl = field.closest("label");
    if (wrapLbl && wrapLbl.textContent) return wrapLbl.textContent.trim();

    // Table-cell Excel Sheet layout (e.g., VHC-MOD)
    const td = field.closest("td");
    if (td && td.previousElementSibling && /label|th/i.test(td.previousElementSibling.tagName + " " + (td.previousElementSibling.className || ""))) {
      return td.previousElementSibling.textContent.trim();
    }

    // Sibling label inside field group
    const grp = field.closest(".smx-field, .vm2-field, .dm-field, .em-field, .gst-field, .tax-field, .otc-field, .enq-field, .ef-field, .form-group, .field-row, div");
    if (grp) {
      const firstLbl = grp.querySelector(":scope > label, :scope > .label, :scope > span");
      if (firstLbl && !firstLbl.contains(field) && firstLbl.textContent) {
        return firstLbl.textContent.trim();
      }
    }
    return field.getAttribute("aria-label") || field.getAttribute("placeholder") || field.name || "";
  }

  function isFieldRequired(field, labelText) {
    if (field.disabled || field.readOnly) return false;
    if (field.hasAttribute("required")) return true;
    if (field.getAttribute("aria-required") === "true") return true;
    if (field.dataset?.required === "true" || field.dataset?.req === "1") return true;
    if (field.closest("[data-required='true'], .is-required, .req")) return true;
    if (/\*\s*:?\s*$/.test(String(labelText || "").trim())) return true;
    return false;
  }

  function validateField(field) {
    if (!field || SKIP_INPUT_TYPES.has(String(field.type || "").toLowerCase())) return null;
    if (field.disabled || field.readOnly) return null;
    // Skip search/filter inputs and modal checklist controls
    const nm = `${field.name || ""} ${field.id || ""} ${field.placeholder || ""}`.toLowerCase();
    if (/search|filter|quick.?jump|t.?code|master_folder_search|efgxm|conflictmode|impstatus/.test(nm)) return null;
    if (field.closest(".mst2-topbar, .mst2-footer, .ef-gxm-modal, .erp-xl-miss-bar, thead")) return null;
    if (field.type === "checkbox" || field.type === "radio") return null;

    const labelText = findLabelTextFor(field);
    const val = String(field.value ?? "").trim();
    const required = isFieldRequired(field, labelText);

    if (field.dataset?.lookupInvalid === "true" || field.dataset?.inactiveRef === "true" || field.getAttribute("aria-invalid") === "true") {
      return { field, reason: "Select active parent", labelText };
    }

    if (required && !val) {
      return { field, reason: "Required", labelText };
    }
    if (!val) return null;

    const type = String(field.type || "").toLowerCase();
    const keyHint = `${field.name || ""} ${field.id || ""} ${labelText}`.toLowerCase();

    if (type === "email" || /\bemail\b/.test(keyHint)) {
      if (!RE_EMAIL.test(val)) return { field, reason: "Invalid format", labelText };
    } else if (type === "date" || (/\bdate\b/.test(keyHint) && /\d{2,4}[-/]\d{2}[-/]\d{2,4}/.test(val))) {
      if (!RE_DATE.test(val)) return { field, reason: "Invalid format", labelText };
    } else if (type === "number") {
      const n = Number(val);
      if (Number.isNaN(n)) return { field, reason: "Invalid format", labelText };
      if (field.min !== "" && field.min !== undefined && n < Number(field.min)) return { field, reason: "Invalid format", labelText };
      if (field.max !== "" && field.max !== undefined && n > Number(field.max)) return { field, reason: "Invalid format", labelText };
    } else if (/gstin/.test(keyHint) && !RE_GSTIN.test(val)) {
      return { field, reason: "Invalid format", labelText };
    } else if (/\bpan\b/.test(keyHint) && !/company|panel|span|expand/.test(keyHint) && !RE_PAN.test(val)) {
      return { field, reason: "Invalid format", labelText };
    } else if (/\bifsc\b/.test(keyHint) && !RE_IFSC.test(val)) {
      return { field, reason: "Invalid format", labelText };
    }

    return null;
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

  function clearFieldDecoration(field) {
    field.classList.remove("erp-field-missing");
    const comboWrap = field.closest(".app-select-wrap, .smx-combo, .smx-lookup, .vm2-combo, .mqc-wrap");
    if (comboWrap) comboWrap.classList.remove("erp-field-missing-wrap");
    const host = comboWrap || field;
    const next = host.nextElementSibling;
    if (next && next.classList.contains("erp-field-missing-msg")) next.remove();
  }

  function applyFieldDecoration(field, reason) {
    field.classList.add("erp-field-missing");
    const comboWrap = field.closest(".app-select-wrap, .smx-combo, .smx-lookup, .vm2-combo, .mqc-wrap");
    if (comboWrap) comboWrap.classList.add("erp-field-missing-wrap");
    const anchor = comboWrap || field;
    const existing = anchor.nextElementSibling;
    if (existing && existing.classList.contains("erp-field-missing-msg")) {
      if (existing.textContent !== reason) existing.textContent = reason;
      return;
    }
    const chip = document.createElement("span");
    chip.className = "erp-field-missing-msg";
    chip.textContent = reason;
    chip.setAttribute("role", "note");
    anchor.insertAdjacentElement("afterend", chip);
  }

  function findFormBar(host) {
    return host.querySelector(".smx-topbar, .smx-subbar, .vm2-tabs, .vm2-toolbar, .dm-tabs, .em-tabs, .gst-tabs, .tax-tabs, .otc-head, .enq-head, .ef-head, [role='tablist'], .ef-toolbar");
  }

  function ensureMissingPill(host, count, issues) {
    let pill = host.querySelector(':scope .erp-miss-pill[data-erp-miss-pill="1"]');
    const bar = findFormBar(host);
    if (!bar) return;
    if (!pill) {
      pill = document.createElement("button");
      pill.type = "button";
      pill.className = "erp-miss-pill";
      pill.dataset.erpMissPill = "1";
      pill.title = "Cycle to the next missing or invalid field across all tabs (Alt+M)";
      pill.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        jumpNextMissing(host);
      });
      bar.appendChild(pill);
    }
    if (count > 0) {
      pill.classList.remove("is-ok");
      pill.innerHTML = `<span class="erp-miss-dot" aria-hidden="true"></span><span>Missing: ${count} &middot; Next Missing</span>`;
      pill.hidden = false;
    } else {
      pill.classList.add("is-ok");
      pill.innerHTML = `<span class="erp-miss-dot" aria-hidden="true"></span><span>All Required Ready</span>`;
      pill.hidden = !issues;
    }
  }

  function scanFormHost(host) {
    if (!host || !host.isConnected) return;
    // Skip Master Directory hub itself (not an entry form)
    if (host.id === "efMstHub" || host.dataset?.formCode === "MST-HUB") return;
    const fields = host.querySelectorAll("input, select, textarea");
    if (!fields.length) return;

    const issues = [];
    const tabCounts = new Map();
    const allTabs = host.querySelectorAll('[role="tab"], .vm2-tab, .smx-tab, .dm-tab, .em-tab, .gst-tab, .tax-tab, [data-tab]');
    let hasReqFields = false;

    for (const f of fields) {
      const lbl = findLabelTextFor(f);
      if (isFieldRequired(f, lbl)) hasReqFields = true;
      const issue = validateField(f);
      if (issue) {
        issues.push(issue);
        applyFieldDecoration(f, issue.reason);
        const ctx = findTabContext(host, f);
        if (ctx?.tabBtn) {
          tabCounts.set(ctx.tabBtn, (tabCounts.get(ctx.tabBtn) || 0) + 1);
        }
      } else {
        clearFieldDecoration(f);
      }
    }

    if (!hasReqFields && issues.length === 0) return;

    // Update tab badges
    for (const btn of allTabs) {
      const cnt = tabCounts.get(btn) || 0;
      let badge = btn.querySelector(":scope > .erp-tab-miss-badge");
      if (cnt > 0) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "erp-tab-miss-badge";
          badge.setAttribute("aria-label", `${cnt} missing field${cnt === 1 ? "" : "s"}`);
          btn.appendChild(badge);
        }
        badge.textContent = String(cnt);
        badge.title = `${cnt} missing or invalid field${cnt === 1 ? "" : "s"} in this tab`;
      } else if (badge) {
        badge.remove();
      }
    }

    ensureMissingPill(host, issues.length, hasReqFields);
  }

  function jumpNextMissing(host) {
    const targetHost = host || document.querySelector("#companyModuleContainer .smx-shell, #companyModuleContainer .vm2-shell, #companyModuleContainer .dm-shell, #companyModuleContainer .em-shell, #companyModuleContainer .gst-shell, #companyModuleContainer .otc-shell, #companyModuleContainer form");
    if (!targetHost) return false;
    const missing = [...targetHost.querySelectorAll(".erp-field-missing")];
    if (!missing.length) return false;
    let idx = formCursor.get(targetHost) ?? -1;
    idx = (idx + 1) % missing.length;
    formCursor.set(targetHost, idx);
    const field = missing[idx];
    const ctx = findTabContext(targetHost, field);
    if (ctx?.tabBtn) {
      const isHidden = field.offsetParent === null || ctx.pane.hidden || getComputedStyle(ctx.pane).display === "none";
      if (isHidden) {
        ctx.tabBtn.click();
      }
    }
    requestAnimationFrame(() => {
      setTimeout(() => {
        try { field.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {}
        try { field.focus({ preventScroll: true }); } catch {}
        field.classList.remove("erp-miss-pulse");
        void field.offsetWidth;
        field.classList.add("erp-miss-pulse");
      }, 40);
    });
    return true;
  }

  // === PART B: EXCEL UPLOAD PREVIEW MODALS ===
  function enhanceExcelPreviewTable(table) {
    if (!table || !table.isConnected || table.closest(".ef-gxm-modal")) return;
    const tbody = table.querySelector("tbody");
    if (!tbody) return;
    const rows = [...tbody.querySelectorAll("tr")];
    if (!rows.length) return;

    const headers = [...table.querySelectorAll("thead th")].map((th) => th.textContent.trim().toLowerCase());
    const isErrReportTable = table.classList.contains("smx-err-table") || (headers.includes("error description") && headers.some((h) => h.includes("field")));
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
        // Highlight empty required columns or explicitly marked error cells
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

    // Create/refresh compact filter toggle bar directly above the table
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

  function scheduleScan() {
    if (activeScanRaf) return;
    activeScanRaf = requestAnimationFrame(() => {
      activeScanRaf = 0;
      runScan();
    });
  }

  // Live updates on user typing/selecting
  document.addEventListener("input", (e) => {
    const host = e.target?.closest?.(FORM_HOST_SELECTORS.join(","));
    if (host) scheduleScan();
  }, true);

  document.addEventListener("change", (e) => {
    const host = e.target?.closest?.(FORM_HOST_SELECTORS.join(","));
    if (host) scheduleScan();
  }, true);

  // Alt+M shortcut to jump to next missing field in the active form
  document.addEventListener("keydown", (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "m") {
      if (jumpNextMissing()) e.preventDefault();
    }
  });

  // Throttled MutationObserver (ignores our own badge/chip/bar mutations)
  const observer = new MutationObserver((mutations) => {
    if (internalMutation) return;
    for (const m of mutations) {
      if (!isIgnoredMutationTarget(m.target)) {
        scheduleScan();
        return;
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
    jumpNextMissing,
    enhanceExcelPreviewTable
  };
})();
