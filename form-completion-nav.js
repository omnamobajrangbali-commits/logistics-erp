"use strict";
/**
 * Reusable Form Completion & Section Navigation Component
 * Works with any multi-section ERP Master Form (Employee Master and all 225 Master Forms).
 * Exports pure computeCompletion() for Node unit tests and browser window.erpFormCompletionNav.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof window !== "undefined") {
    window.erpFormCompletionNav = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const STATUS_META = {
    complete: { code: "complete", label: "Complete" },
    partial: { code: "partial", label: "Partially Complete" },
    incomplete: { code: "incomplete", label: "Incomplete" },
    not_started: { code: "not_started", label: "Not Started" }
  };

  function escHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[c]));
  }

  function isNonEmpty(val) {
    if (val === null || val === undefined) return false;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === "boolean") return val;
    if (typeof val === "number") return Number.isFinite(val);
    return String(val).trim().length > 0;
  }

  /**
   * Pure completion calculation engine (safe to run in Node or browser).
   *
   * @param {Object} config
   * @param {Array}  config.sections - [{ id, num, label, fields: [{ key, label, required, exclude, selector, isFilled }] }]
   * @param {Object} state
   * @param {Function} getValue - (field, section) => value
   * @param {Object} [opts]
   * @param {Set<string>} [opts.touchedSections]
   * @param {Set<string>} [opts.touchedFields]
   * @param {boolean} [opts.revealMissing]
   */
  function computeCompletion(config, getValue, opts = {}) {
    const touchedSections = opts.touchedSections instanceof Set ? opts.touchedSections : new Set();
    const touchedFields = opts.touchedFields instanceof Set ? opts.touchedFields : new Set();
    const revealMissing = Boolean(opts.revealMissing);
    const sectionsCfg = Array.isArray(config?.sections) ? config.sections : [];

    let totalMandatory = 0;
    let completedMandatory = 0;
    const missingMandatory = [];

    const sectionResults = sectionsCfg.map((sec) => {
      const fields = Array.isArray(sec.fields) ? sec.fields : [];
      const activeFields = fields.filter((f) => f && !f.exclude);
      const mandatoryFields = activeFields.filter((f) => Boolean(f.required));
      const optionalFields = activeFields.filter((f) => !f.required);

      const evaluateFilled = (f) => {
        if (typeof f.isFilled === "function") return Boolean(f.isFilled());
        const v = typeof getValue === "function" ? getValue(f, sec) : "";
        return isNonEmpty(v);
      };

      const filledMandatory = [];
      const secMissing = [];
      mandatoryFields.forEach((f) => {
        if (evaluateFilled(f)) {
          filledMandatory.push(f);
        } else {
          secMissing.push({
            key: f.key,
            label: f.label || f.key,
            selector: f.selector || `[name="${f.key}"]`,
            sectionId: sec.id,
            sectionLabel: sec.label,
            sectionNum: sec.num || "",
            flagged: revealMissing || touchedFields.has(f.key)
          });
        }
      });

      let filledOptionalCount = 0;
      optionalFields.forEach((f) => {
        if (evaluateFilled(f)) filledOptionalCount++;
      });

      totalMandatory += mandatoryFields.length;
      completedMandatory += filledMandatory.length;
      secMissing.forEach((m) => missingMandatory.push(m));

      const hasMandatory = mandatoryFields.length > 0;
      const isTouched = touchedSections.has(sec.id) || secMissing.some((m) => touchedFields.has(m.key));
      let status = "not_started";

      if (hasMandatory) {
        if (filledMandatory.length === mandatoryFields.length) {
          status = "complete";
        } else if (revealMissing) {
          status = "incomplete";
        } else if (filledMandatory.length > 0) {
          status = "partial";
        } else if (isTouched) {
          status = "incomplete";
        } else {
          status = "not_started";
        }
      } else {
        // Optional-only section: never lowers overall mandatory percentage.
        if (filledOptionalCount === 0) {
          status = "not_started";
        } else if (optionalFields.length > 0 && filledOptionalCount >= optionalFields.length) {
          status = "complete";
        } else {
          status = "partial";
        }
      }

      const sectionPct = hasMandatory
        ? Math.round((filledMandatory.length / mandatoryFields.length) * 100)
        : (optionalFields.length > 0 ? Math.round((filledOptionalCount / optionalFields.length) * 100) : 0);

      return {
        id: sec.id,
        num: sec.num || "",
        label: sec.label || sec.id,
        hasMandatory,
        mandatoryTotal: mandatoryFields.length,
        mandatoryFilled: filledMandatory.length,
        optionalTotal: optionalFields.length,
        optionalFilled: filledOptionalCount,
        missing: secMissing,
        percentage: sectionPct,
        status,
        statusLabel: STATUS_META[status].label
      };
    });

    const percentage = totalMandatory > 0
      ? Math.round((completedMandatory / totalMandatory) * 100)
      : 100;

    let overallStatus = "empty";
    let overallLabel = "Not Started";
    if (totalMandatory === 0 || completedMandatory === totalMandatory) {
      overallStatus = "complete";
      overallLabel = "Complete";
    } else if (revealMissing) {
      overallStatus = "incomplete";
      overallLabel = "Incomplete";
    } else if (completedMandatory > 0) {
      overallStatus = "partial";
      overallLabel = "Partially Complete";
    } else {
      overallStatus = "empty";
      overallLabel = "Not Started";
    }

    const remainingMandatory = Math.max(0, totalMandatory - completedMandatory);

    return {
      totalMandatory,
      completedMandatory,
      remainingMandatory,
      missingMandatory,
      percentage,
      overallStatus,
      overallLabel,
      sections: sectionResults
    };
  }

  /**
   * Mounts the reusable completion bar & right-side section navigation panel.
   */
  function create(config) {
    const formEl = config.formEl;
    const scrollContainer = config.scrollContainer || formEl;
    const navMount = config.navMount;
    const summaryMount = config.summaryMount;
    const excludeSelectors = Array.isArray(config.excludeSelectors)
      ? config.excludeSelectors
      : ["[readonly]", "[data-audit]", "[data-auto-generated]"];

    const touchedSections = new Set();
    const touchedFields = new Set();
    let revealMissing = false;
    let activeSectionId = config.sections?.[0]?.id || "";
    let mobileCollapsed = false;
    let rafTimer = null;
    let lastSnapshot = null;

    function findFieldEl(field, sectionEl) {
      const sel = field.selector || `[name="${field.key}"]`;
      return (sectionEl && sectionEl.querySelector(sel)) || (formEl && formEl.querySelector(sel)) || null;
    }

    function isExcludedEl(inp) {
      if (!inp) return false;
      return excludeSelectors.some((sel) => {
        try { return inp.matches(sel); } catch { return false; }
      });
    }

    function getFieldValue(field, sec) {
      if (!formEl) return "";
      const secEl = formEl.querySelector(`#${sec.id}`);
      const inp = findFieldEl(field, secEl);
      if (!inp) return "";
      if (isExcludedEl(inp)) return "";
      if (inp.type === "checkbox") return inp.checked;
      if (inp.type === "file") return inp.files?.length || 0;
      return inp.value;
    }

    function buildSectionMap() {
      const map = new Map();
      (config.sections || []).forEach((s) => map.set(s.id, s));
      return map;
    }
    const sectionMap = buildSectionMap();

    function findSectionIdForNode(node) {
      if (!node || !formEl) return "";
      for (const sec of (config.sections || [])) {
        const secEl = formEl.querySelector(`#${sec.id}`);
        if (secEl && secEl.contains(node)) return sec.id;
      }
      return "";
    }

    function findFieldConfigForNode(node) {
      if (!node) return null;
      for (const sec of (config.sections || [])) {
        const secEl = formEl?.querySelector(`#${sec.id}`);
        for (const f of (sec.fields || [])) {
          if (f.exclude) continue;
          const inp = findFieldEl(f, secEl);
          if (inp && (inp === node || inp.contains(node))) return { field: f, section: sec };
        }
      }
      return null;
    }

    function focusField(missingItem) {
      if (!missingItem || !formEl) return;
      goToSection(missingItem.sectionId, { flash: true });
      const secEl = formEl.querySelector(`#${missingItem.sectionId}`);
      const inp = findFieldEl(missingItem, secEl);
      if (inp && typeof inp.focus === "function") {
        setTimeout(() => {
          try { inp.focus({ preventScroll: true }); } catch { inp.focus(); }
        }, 120);
      }
    }

    function goToSection(sectionId, opts = {}) {
      if (!sectionId || !formEl) return;
      const target = formEl.querySelector(`#${sectionId}`);
      if (!target) return;
      if (target.classList?.contains("is-collapsed")) {
        target.classList.remove("is-collapsed");
        const toggleBtn = target.querySelector("[data-fcn-toggle]");
        if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "true");
        const chev = target.querySelector(".fcn-sec-chev");
        if (chev) chev.textContent = "▾";
      }
      activeSectionId = sectionId;
      if (scrollContainer && scrollContainer.contains(target)) {
        const top = target.offsetTop - 8;
        try {
          scrollContainer.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        } catch {
          scrollContainer.scrollTop = Math.max(0, top);
        }
      } else {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      if (opts.flash) {
        target.classList.remove("fcn-section-flash");
        void target.offsetWidth;
        target.classList.add("fcn-section-flash");
        setTimeout(() => target.classList.remove("fcn-section-flash"), 900);
      }
      if (typeof config.onNavigate === "function") {
        config.onNavigate(sectionId);
      }
      updateActiveNavClasses();
    }

    function updateActiveNavClasses() {
      if (!navMount) return;
      navMount.querySelectorAll(".fcn-nav-item").forEach((btn) => {
        const isAct = btn.dataset.sectionId === activeSectionId;
        btn.classList.toggle("is-active", isAct);
        btn.setAttribute("aria-current", isAct ? "true" : "false");
      });
    }

    function applyFieldHighlights(snap) {
      if (!formEl) return;
      // Clear previous highlights
      formEl.querySelectorAll(".fcn-field-missing").forEach((wrap) => {
        wrap.classList.remove("fcn-field-missing");
      });
      formEl.querySelectorAll(".fcn-field-msg").forEach((msg) => msg.remove());
      formEl.querySelectorAll(".fcn-section-missing").forEach((secEl) => {
        secEl.classList.remove("fcn-section-missing");
      });

      snap.sections.forEach((secRes) => {
        const secEl = formEl.querySelector(`#${secRes.id}`);
        if (!secEl) return;
        const pctEl = secEl.querySelector(`[data-fcn-sec-pct="${secRes.id}"]`);
        if (pctEl) {
          pctEl.textContent = secRes.hasMandatory
            ? `${secRes.percentage}% (${secRes.mandatoryFilled}/${secRes.mandatoryTotal})`
            : (secRes.optionalFilled > 0 ? `Optional · ${secRes.percentage}%` : "Optional");
        }
        const dotEl = secEl.querySelector(`[data-fcn-sec-dot="${secRes.id}"]`);
        if (dotEl) {
          dotEl.className = `fcn-dot is-${secRes.status}`;
        }
        const flaggedMissing = secRes.missing.filter((m) => m.flagged);
        if (flaggedMissing.length > 0 && secRes.status === "incomplete") {
          secEl.classList.add("fcn-section-missing");
        }
        flaggedMissing.forEach((m) => {
          const inp = findFieldEl(m, secEl);
          const wrap = inp?.closest(".emp-field, .smx-field, .std-field, .dep-field, .form-group, [data-field-wrap]");
          if (!wrap) return;
          wrap.classList.add("fcn-field-missing");
          const msg = document.createElement("div");
          msg.className = "fcn-field-msg";
          msg.textContent = `${m.label} is required`;
          wrap.appendChild(msg);
        });
      });
    }

    function renderSummary(snap) {
      if (!summaryMount) return;
      const formTitle = config.formTitle ? `${escHtml(config.formTitle)} · ` : "";
      const rem = snap.remainingMandatory ?? Math.max(0, snap.totalMandatory - snap.completedMandatory);
      const missingHtml = snap.missingMandatory.length > 0
        ? `
          <div class="fcn-missing-strip">
            <span class="fcn-missing-label">Remaining mandatory (${snap.missingMandatory.length}):</span>
            ${snap.missingMandatory.map((m, idx) =>
              `<button type="button" class="fcn-missing-link" data-fcn-jump="${idx}" title="Go to ${escHtml(m.sectionLabel)}">${escHtml(m.label)}</button>`
            ).join("")}
          </div>`
        : `<div class="fcn-missing-strip"><span class="fcn-all-done">All mandatory fields are complete.</span></div>`;

      summaryMount.innerHTML = `
        <div class="fcn-summary-bar" role="region" aria-label="Form Completion Progress">
          <div class="fcn-summary-top">
            <div class="fcn-summary-left">
              <span class="fcn-summary-title">${formTitle}${snap.percentage}% Completed</span>
              <span class="fcn-summary-meta">${snap.completedMandatory} of ${snap.totalMandatory} Mandatory Fields Completed</span>
              <span class="fcn-summary-rem${rem === 0 ? " is-zero" : ""}">${rem} Remaining</span>
            </div>
            <div class="fcn-summary-right">
              <span class="fcn-state-tag is-${snap.overallStatus}">${escHtml(snap.overallLabel)}</span>
              <span class="fcn-pct-badge is-${snap.overallStatus}">${snap.percentage}%</span>
            </div>
          </div>
          <div class="fcn-bar-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${snap.percentage}" aria-label="Mandatory field completion percentage">
            <div class="fcn-bar-fill is-${snap.overallStatus}" style="width:${snap.percentage}%;"></div>
          </div>
          ${missingHtml}
        </div>`;

      summaryMount.querySelectorAll("[data-fcn-jump]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = snap.missingMandatory[Number(btn.dataset.fcnJump)];
          focusField(item);
        });
      });
    }

    function renderNav(snap) {
      if (!navMount) return;
      const completeSecCount = snap.sections.filter((s) => s.hasMandatory && s.status === "complete").length;
      const mandatorySecCount = snap.sections.filter((s) => s.hasMandatory).length;
      navMount.className = `fcn-nav-panel ${mobileCollapsed ? "is-mobile-collapsed" : ""}`;
      navMount.setAttribute("aria-label", "Form Section Navigation");

      navMount.innerHTML = `
        <button type="button" class="fcn-mobile-toggle" id="fcnMobileToggle" aria-expanded="${mobileCollapsed ? "false" : "true"}">
          <span>Sections (${snap.sections.length}) · ${snap.percentage}% Completed</span>
          <span>${mobileCollapsed ? "Show ▾" : "Hide ▴"}</span>
        </button>
        <div class="fcn-nav-head">
          <span class="fcn-nav-title">Sections (1–${snap.sections.length})</span>
          <span class="fcn-nav-count">${completeSecCount}/${mandatorySecCount} req done</span>
        </div>
        <div class="fcn-nav-legend" aria-hidden="true">
          <span class="fcn-leg-item"><i class="fcn-dot is-complete"></i>Complete</span>
          <span class="fcn-leg-item"><i class="fcn-dot is-partial"></i>Partial</span>
          <span class="fcn-leg-item"><i class="fcn-dot is-incomplete"></i>Missing</span>
          <span class="fcn-leg-item"><i class="fcn-dot is-not_started"></i>Untouched</span>
        </div>
        <div class="fcn-nav-list" role="navigation" aria-label="Jump to form section">
          ${snap.sections.map((s) => {
            const isAct = s.id === activeSectionId;
            const countText = s.hasMandatory
              ? `${s.mandatoryFilled}/${s.mandatoryTotal} req`
              : (s.optionalFilled > 0 ? `Optional · ${s.optionalFilled}/${s.optionalTotal}` : "Optional");
            const pctBadgeText = s.hasMandatory
              ? `${s.percentage}%`
              : (s.optionalFilled > 0 ? `${s.percentage}%` : "Opt");
            const missingText = s.hasMandatory && s.missing.length > 0 && (s.status === "incomplete" || s.status === "partial")
              ? `Missing: ${s.missing.map((m) => m.label).join(", ")}`
              : "";
            return `
              <button type="button" class="fcn-nav-item ${isAct ? "is-active" : ""}" data-section-id="${escHtml(s.id)}" aria-current="${isAct ? "true" : "false"}">
                <div class="fcn-nav-row">
                  <span class="fcn-nav-left">
                    <i class="fcn-dot is-${s.status}" aria-hidden="true"></i>
                    <span class="fcn-nav-num">${escHtml(s.num)}</span>
                    <span class="fcn-nav-label">${escHtml(s.label)}</span>
                  </span>
                  <span class="fcn-nav-pct is-${s.status}">${escHtml(pctBadgeText)}</span>
                </div>
                <div class="fcn-nav-sub">
                  <span class="fcn-nav-status is-${s.status}">${escHtml(s.statusLabel)}</span>
                  <span class="fcn-nav-count">${escHtml(countText)}</span>
                </div>
                ${missingText ? `<div class="fcn-nav-missing">${escHtml(missingText)}</div>` : ""}
              </button>`;
          }).join("")}
        </div>`;

      const toggleBtn = navMount.querySelector("#fcnMobileToggle");
      if (toggleBtn) {
        toggleBtn.addEventListener("click", () => {
          mobileCollapsed = !mobileCollapsed;
          renderNav(lastSnapshot || evaluate());
        });
      }
      navMount.querySelectorAll(".fcn-nav-item").forEach((btn) => {
        btn.addEventListener("click", () => {
          goToSection(btn.dataset.sectionId, { flash: true });
        });
      });
    }

    function evaluate() {
      return computeCompletion(config, getFieldValue, {
        touchedSections,
        touchedFields,
        revealMissing
      });
    }

    function refresh() {
      const snap = evaluate();
      lastSnapshot = snap;
      renderSummary(snap);
      renderNav(snap);
      applyFieldHighlights(snap);
      return snap;
    }

    function scheduleRefresh() {
      if (rafTimer) cancelAnimationFrame(rafTimer);
      rafTimer = requestAnimationFrame(() => {
        rafTimer = null;
        refresh();
      });
    }

    const onFormInteract = (e) => {
      const secId = findSectionIdForNode(e.target);
      if (secId) touchedSections.add(secId);
      const hit = findFieldConfigForNode(e.target);
      if (hit && hit.field.required) touchedFields.add(hit.field.key);
      scheduleRefresh();
    };

    const onScroll = () => {
      if (!scrollContainer || !formEl) return;
      const viewTop = scrollContainer.scrollTop + 48;
      let current = config.sections?.[0]?.id || "";
      for (const sec of (config.sections || [])) {
        const secEl = formEl.querySelector(`#${sec.id}`);
        if (secEl && secEl.offsetTop <= viewTop) current = sec.id;
      }
      if (current && current !== activeSectionId) {
        activeSectionId = current;
        updateActiveNavClasses();
      }
    };

    const onSectionToggle = (e) => {
      const btn = e.target?.closest?.("[data-fcn-toggle]");
      if (!btn || !formEl || !formEl.contains(btn)) return;
      const card = btn.closest(".fcn-sec-card");
      if (!card) return;
      const collapsed = card.classList.toggle("is-collapsed");
      btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      const chev = btn.querySelector(".fcn-sec-chev");
      if (chev) chev.textContent = collapsed ? "▸" : "▾";
    };

    if (formEl) {
      formEl.addEventListener("input", onFormInteract);
      formEl.addEventListener("change", onFormInteract);
      formEl.addEventListener("click", onSectionToggle);
    }
    if (scrollContainer && scrollContainer !== formEl) {
      scrollContainer.addEventListener("scroll", onScroll, { passive: true });
    } else if (formEl) {
      formEl.addEventListener("scroll", onScroll, { passive: true });
    }

    // Responsive initial collapse on narrow screens
    if (typeof window !== "undefined" && window.innerWidth <= 820) {
      mobileCollapsed = true;
    }

    const controller = {
      evaluate,
      refresh,
      goToSection,
      focusField,
      markSectionTouched(sectionId) {
        if (sectionId && sectionMap.has(sectionId)) touchedSections.add(sectionId);
        refresh();
      },
      revealMissing() {
        revealMissing = true;
        const snap = refresh();
        if (snap.missingMandatory.length > 0) {
          focusField(snap.missingMandatory[0]);
        }
        return snap;
      },
      reset(opts = {}) {
        touchedSections.clear();
        touchedFields.clear();
        revealMissing = Boolean(opts.revealMissing);
        activeSectionId = config.sections?.[0]?.id || "";
        return refresh();
      },
      destroy() {
        if (rafTimer) cancelAnimationFrame(rafTimer);
        if (formEl) {
          formEl.removeEventListener("input", onFormInteract);
          formEl.removeEventListener("change", onFormInteract);
          formEl.removeEventListener("click", onSectionToggle);
        }
        if (scrollContainer && scrollContainer !== formEl) {
          scrollContainer.removeEventListener("scroll", onScroll);
        } else if (formEl) {
          formEl.removeEventListener("scroll", onScroll);
        }
      }
    };

    refresh();
    return controller;
  }

  /**
   * Dynamically partitions any Standard Master schema's real fields into clean sections.
   * Only emits sections that actually contain fields so every Master shows its real structure.
   */
  function groupStdMasterFields(schema) {
    const fields = Array.isArray(schema?.fields) ? schema.fields : [];
    const codeKey = schema?.codeField || schema?.codeKey || "";
    const nameKey = schema?.nameField || schema?.nameKey || "";

    const core = [];
    const linked = [];
    const details = [];

    fields.forEach((f) => {
      if (!f || !f.key) return;
      if (f.lookup) {
        linked.push(f);
      } else if (f.key === codeKey || f.key === nameKey || f.req) {
        core.push(f);
      } else {
        details.push(f);
      }
    });

    const groups = [];
    if (core.length) groups.push({ key: "core", label: "Core Identity & Mandatory Info", fields: core });
    if (linked.length) groups.push({ key: "linked", label: "Linked Master Dependencies", fields: linked });
    if (details.length) groups.push({ key: "details", label: "Additional Details", fields: details });
    groups.push({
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

    return groups.map((g, idx) => ({
      ...g,
      num: String(idx + 1).padStart(2, "0")
    }));
  }

  return { create, computeCompletion, groupStdMasterFields, STATUS_META };
});
