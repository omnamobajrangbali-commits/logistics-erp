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

    function renderSummary() {
      if (!summaryMount) return;
      summaryMount.replaceChildren?.();
      summaryMount.hidden = true;
    }

    function renderNav() {
      if (!navMount) return;
      navMount.replaceChildren?.();
      navMount.hidden = true;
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

  /**
   * Returns canonical group label like "01 Organization & Administration".
   */
  function groupDisplayName(groupCode) {
    const code = String(groupCode || "").padStart(2, "0");
    const map = (typeof window !== "undefined" && window.erpMasterRelEngine?.GROUP_NAMES) || {};
    const name = map[code];
    return name ? `${code} ${name}` : `Group ${code}`;
  }

  /**
   * Wires the unified top navy bar compact T-Code jump input (Ctrl+K)
   * directly to the existing 221-entry window.erpTcodeRouter.
   */
  function mountUnifiedTcodeJump(formEl, shellEl) {
    if (!formEl || typeof document === "undefined") return () => {};
    const inp = formEl.querySelector(".erp-uni-tcode-inp");
    const dd = formEl.querySelector(".erp-uni-tcode-dd");
    if (!inp || !dd) return () => {};

    let hiIdx = -1;
    let currentHits = [];

    const getEntries = () => {
      const router = typeof window !== "undefined" ? window.erpTcodeRouter : null;
      if (typeof router?.getAllEntries === "function") return router.getAllEntries() || [];
      return [];
    };

    const closeDd = () => {
      dd.hidden = true;
      dd.replaceChildren();
      hiIdx = -1;
    };

    const jumpTo = (code) => {
      const clean = String(code || "").trim().replace(/^\/n\s*/i, "");
      if (!clean) return;
      closeDd();
      inp.value = "";
      inp.blur();
      if (typeof window !== "undefined" && typeof window.erpTcodeRouter?.open === "function") {
        const res = window.erpTcodeRouter.open(clean, { forceSameTab: true });
        if (res === false && typeof window.openSupportingMasterTarget === "function") {
          window.openSupportingMasterTarget(clean, { forceSameTab: true });
        }
      } else if (typeof window !== "undefined" && typeof window.openSupportingMasterTarget === "function") {
        window.openSupportingMasterTarget(clean, { forceSameTab: true });
      }
    };

    const renderMatches = () => {
      const q = inp.value.trim().toLowerCase().replace(/^\/n\s*/i, "");
      const entries = getEntries();
      currentHits = q
        ? entries.filter((e) => `${e.code || e.tcode || ""} ${e.title || e.label || ""} ${e.group || ""}`.toLowerCase().includes(q)).slice(0, 14)
        : entries.slice(0, 14);
      dd.replaceChildren();
      if (!currentHits.length) {
        const empty = document.createElement("div");
        empty.className = "erp-uni-tcode-opt";
        empty.style.color = "#64748b";
        empty.textContent = q ? `No match for "${q}"` : "Type a T-Code or Master name...";
        dd.appendChild(empty);
      } else {
        currentHits.forEach((item, idx) => {
          const code = item.code || item.tcode || "";
          const title = item.title || item.label || code;
          const b = document.createElement("button");
          b.type = "button";
          b.className = "erp-uni-tcode-opt";
          b.innerHTML = `<span><code>${escHtml(code)}</code> ${escHtml(title)}</span>`;
          b.onmousedown = (ev) => ev.preventDefault();
          b.onclick = () => jumpTo(code);
          dd.appendChild(b);
          if (idx === 0) hiIdx = -1;
        });
      }
      dd.hidden = false;
    };

    const onFocus = () => renderMatches();
    const onInput = () => renderMatches();
    const onBlur = () => setTimeout(closeDd, 160);
    const onKeyInput = (e) => {
      const opts = [...dd.querySelectorAll("button.erp-uni-tcode-opt")];
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (dd.hidden) { renderMatches(); return; }
        hiIdx = Math.min(opts.length - 1, hiIdx + 1);
        opts.forEach((o, i) => o.classList.toggle("is-hi", i === hiIdx));
        opts[hiIdx]?.scrollIntoView?.({ block: "nearest" });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        hiIdx = Math.max(0, hiIdx - 1);
        opts.forEach((o, i) => o.classList.toggle("is-hi", i === hiIdx));
        opts[hiIdx]?.scrollIntoView?.({ block: "nearest" });
      } else if (e.key === "Escape") {
        closeDd();
        inp.blur();
      }
    };
    const onSubmit = (e) => {
      e.preventDefault();
      if (hiIdx >= 0 && currentHits[hiIdx]) {
        jumpTo(currentHits[hiIdx].code || currentHits[hiIdx].tcode);
      } else if (inp.value.trim()) {
        jumpTo(inp.value.trim());
      } else if (currentHits[0]) {
        jumpTo(currentHits[0].code || currentHits[0].tcode);
      }
    };
    const onCtrlK = (e) => {
      if (shellEl && (!shellEl.isConnected)) {
        document.removeEventListener("keydown", onCtrlK);
        return;
      }
      if (shellEl && shellEl.offsetParent === null) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        e.stopPropagation();
        inp.focus();
        inp.select?.();
      }
    };

    inp.addEventListener("focus", onFocus);
    inp.addEventListener("input", onInput);
    inp.addEventListener("blur", onBlur);
    inp.addEventListener("keydown", onKeyInput);
    formEl.addEventListener("submit", onSubmit);
    document.addEventListener("keydown", onCtrlK);

    return () => {
      inp.removeEventListener("focus", onFocus);
      inp.removeEventListener("input", onInput);
      inp.removeEventListener("blur", onBlur);
      inp.removeEventListener("keydown", onKeyInput);
      formEl.removeEventListener("submit", onSubmit);
      document.removeEventListener("keydown", onCtrlK);
    };
  }

  /**
   * Renders the single compact Parent-Only Strip directly above the 2-column matrix.
   * Completely omits itself when parents list is empty (e.g. PMD-01, CTR-01, BNK-01).
   * Never renders Child Dependent (Used By) boxes.
   */
  function renderParentStrip(panel, parentsList, opts = {}) {
    if (!panel) return;
    const list = Array.isArray(parentsList) ? parentsList : [];
    // Deduplicate by targetSlug/targetCode/target so repeated FK edges stay compact
    const seen = new Set();
    const uniqueParents = list.filter((d) => {
      if (!d) return false;
      const key = String(d.masterCode || d.masterSlug || d.target || d.fieldKey || "").toUpperCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!uniqueParents.length) {
      panel.hidden = true;
      panel.replaceChildren?.();
      return;
    }

    const parentCtxPrefix = opts.parentTitle || "Master";
    const itemsHtml = uniqueParents
      .map((d, idx) => {
        const targetKey = d.target || d.masterSlug || d.masterCode || "";
        const openKey = d.masterCode || d.masterSlug || d.target || "";
        const shortTitle = String(d.masterTitle || d.fieldLabel || targetKey).replace(/\s+Master$/i, "");
        const cap = typeof window !== "undefined" ? window.erpMasterRelEngine?.getCreateCapability?.(targetKey) : null;
        const canCreate =
          d.canCreateParent !== undefined
            ? Boolean(d.canCreateParent && d.createMode === "modal")
            : Boolean(cap?.allowed && cap?.mode === "modal");
        return `
          <span class="erp-uni-parent-item" data-dep-code="${escHtml(d.masterCode || "")}" data-dep-target="${escHtml(targetKey)}">
            <button type="button" class="erp-uni-parent-link" data-uni-open-parent="${escHtml(openKey)}" title="Open ${escHtml(d.masterTitle || shortTitle)} (${escHtml(d.masterCode || "")}) · ${d.activeCount ?? 0} active / ${d.totalCount ?? 0} total">${escHtml(shortTitle)}</button>
            ${canCreate ? `<button type="button" class="erp-uni-parent-create" data-uni-create-parent="${escHtml(targetKey)}" data-uni-code="${escHtml(d.masterCode || "")}" data-uni-field-key="${escHtml(d.fieldKey || "")}" data-uni-field-label="${escHtml(d.fieldLabel || shortTitle)}" title="Quick-Create ${escHtml(d.masterTitle || shortTitle)}">(+ Create)</button>` : ""}
          </span>${idx < uniqueParents.length - 1 ? `<span class="erp-uni-parent-sep" aria-hidden="true">·</span>` : ""}`;
      })
      .join("");

    panel.classList.add("erp-uni-parent-strip");
    panel.hidden = false;
    panel.innerHTML = `<span class="erp-uni-parent-lbl">Parents:</span>${itemsHtml}`;

    panel.querySelectorAll("[data-uni-open-parent]").forEach((btn) => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const key = btn.dataset.uniOpenParent || "";
        if (typeof opts.onOpenParent === "function") {
          opts.onOpenParent(key);
        } else if (typeof window !== "undefined" && typeof window.openSupportingMasterTarget === "function") {
          window.openSupportingMasterTarget(key, { forceSameTab: true });
        }
      };
    });

    panel.querySelectorAll("[data-uni-create-parent]").forEach((btn) => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const target = btn.dataset.uniCreateParent || btn.dataset.uniCode || "";
        const fieldKey = btn.dataset.uniFieldKey || "";
        const fieldLabel = btn.dataset.uniFieldLabel || target;
        if (typeof opts.onCreateParent === "function") {
          opts.onCreateParent(target, fieldKey, fieldLabel);
        } else if (typeof window !== "undefined" && typeof window.openQuickCreateMaster === "function") {
          window.openQuickCreateMaster(target, {
            parentContext: `${parentCtxPrefix} → ${fieldLabel}`
          });
        }
      };
    });
  }

  /**
   * Triggers clean @media print / Xerox master sheet layout.
   */
  function printMasterSheet() {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
  }

  /**
   * Builds unified status pill text & class: "New Record | ID: Auto | DRAFT"
   */
  function applyStatusPill(pillEl, { mode, idText, status }) {
    if (!pillEl) return;
    const st = String(status || "DRAFT").trim().toUpperCase();
    pillEl.textContent = `${mode || "New Record"} | ${idText || "ID: Auto"} | ${st}`;
    pillEl.classList.remove("is-active", "is-draft", "is-inactive");
    if (st === "ACTIVE" || st === "APPROVED") pillEl.classList.add("is-active");
    else if (st === "INACTIVE") pillEl.classList.add("is-inactive");
    else pillEl.classList.add("is-draft");
  }

  const LAYOUT_STORAGE_KEY = "raja_erp_form_layout";
  const LAYOUT_OPTIONS = [
    { key: "excel", label: "Excel Sheet" },
    { key: "sap", label: "SAP Fiori Horizon" },
    { key: "simple", label: "Simple Clean" },
    { key: "tally", label: "Tally Classic" },
    { key: "zoho", label: "Zoho Compact (1-Col)" },
    { key: "dense", label: "Ultra-Dense (3-Col)" }
  ];
  const VALID_LAYOUT_KEYS = new Set(LAYOUT_OPTIONS.map((o) => o.key));

  function getSavedLayout() {
    try {
      const saved = typeof localStorage !== "undefined" ? localStorage.getItem(LAYOUT_STORAGE_KEY) : "";
      return VALID_LAYOUT_KEYS.has(saved) ? saved : "excel";
    } catch {
      return "excel";
    }
  }

  function syncLayoutSelectors(layoutKey) {
    if (typeof document === "undefined") return;
    document.querySelectorAll(".erp-uni-layout-sel").forEach((sel) => {
      if (sel.value !== layoutKey) sel.value = layoutKey;
    });
  }

  function applyFormLayout(layoutKey) {
    const key = VALID_LAYOUT_KEYS.has(layoutKey) ? layoutKey : "excel";
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.setAttribute("data-erp-layout", key);
    }
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(LAYOUT_STORAGE_KEY, key);
    } catch {
      // ignore storage quota/privacy mode errors
    }
    syncLayoutSelectors(key);
    return key;
  }

  function buildLayoutSwitcherEl(activeKey, isDark) {
    const wrap = document.createElement("label");
    wrap.className = `erp-uni-layout-wrap${isDark ? " is-dark" : ""}`;
    wrap.setAttribute("data-missing-skip", "1");
    wrap.title = "Switch Form Layout (Excel, SAP Fiori, Simple Clean, Tally Classic, Zoho Compact, Ultra-Dense)";
    const lbl = document.createElement("span");
    lbl.className = "erp-uni-layout-lbl";
    lbl.textContent = "Layout:";
    const sel = document.createElement("select");
    sel.className = "erp-uni-layout-sel";
    sel.setAttribute("data-missing-skip", "1");
    sel.setAttribute("aria-label", "Entry Form Layout");
    LAYOUT_OPTIONS.forEach((opt) => {
      const o = document.createElement("option");
      o.value = opt.key;
      o.textContent = opt.label;
      if (opt.key === activeKey) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener("change", (e) => {
      applyFormLayout(e.target.value);
    });
    wrap.appendChild(lbl);
    wrap.appendChild(sel);
    return wrap;
  }

  function injectLayoutSwitchers(root = null) {
    if (typeof document === "undefined") return;
    const scope = root && root.querySelectorAll ? root : document;
    const activeKey = getSavedLayout();
    const targets = [
      // Global ERP workspace header (always visible across CRM, Master, Fleet, Finance & Transactions)
      { sel: "#erpWinBar .erp-win-bar-actions", dark: true, prepend: true },
      // Entry Form headers
      { sel: ".erp-uni-sub-right", dark: false, prepend: true },
      { sel: ".vm2-layout-slot", dark: false, prepend: true },
      { sel: ".gst-header-actions", dark: false, prepend: true },
      { sel: ".txm-header-actions", dark: false, prepend: true },
      { sel: ".glm-header-actions", dark: false, prepend: true },
      { sel: ".otc-actions", dark: true, prepend: true },
      { sel: ".enq-main-tabs", dark: false, prepend: false },
      // Register toolbars (all 194+ Standard Masters incl. CSH-01, VHC-REG, EMP-01, DEP-01, GL-01, GST, ENQ, OTC)
      { sel: ".smx-reg-actions", dark: false, prepend: true },
      { sel: ".vm2-reg-filters", dark: false, prepend: false },
      { sel: ".dep-reg-actions", dark: false, prepend: true },
      { sel: "#empViewRegister .emp-toolbar > .emp-toolbar-group:last-child", dark: false, prepend: true },
      { sel: '.glm-toolbar[data-toolbar="ledgers"]', dark: false, prepend: false },
      { sel: '.glm-toolbar[data-toolbar="structure"]', dark: false, prepend: false },
      { sel: '.gst-toolbar[data-toolbar="list"]', dark: false, prepend: false },
      { sel: "#enqRegFilterForm", dark: false, prepend: false },
      { sel: ".otc-toolbar", dark: false, prepend: false }
    ];
    targets.forEach(({ sel, dark, prepend }) => {
      scope.querySelectorAll(sel).forEach((bar) => {
        if (bar.querySelector(".erp-uni-layout-sel")) return;
        const el = buildLayoutSwitcherEl(activeKey, dark);
        el.dataset.erpLayoutRole = "switcher";
        if (prepend) bar.insertBefore(el, bar.firstChild || null);
        else bar.appendChild(el);
      });
    });
  }

  // Apply persisted layout immediately & mount switcher whenever any master form opens
  if (typeof document !== "undefined") {
    applyFormLayout(getSavedLayout());
    const initSwitchers = () => {
      injectLayoutSwitchers(document);
      syncLayoutSelectors(getSavedLayout());
      if (!window.__erpLayoutChangeBound) {
        window.__erpLayoutChangeBound = true;
        document.addEventListener("change", (ev) => {
          const t = ev.target;
          if (t && t.matches && t.matches(".erp-uni-layout-sel")) {
            applyFormLayout(t.value);
          }
        });
      }
      if (typeof MutationObserver === "function" && document.body && !window.__erpLayoutObserver) {
        let queued = false;
        const obs = new MutationObserver(() => {
          if (queued) return;
          queued = true;
          setTimeout(() => {
            queued = false;
            injectLayoutSwitchers(document);
          }, 0);
        });
        obs.observe(document.body, { childList: true, subtree: true });
        window.__erpLayoutObserver = obs;
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initSwitchers, { once: true });
    } else {
      initSwitchers();
    }
  }

  return {
    create,
    computeCompletion,
    groupStdMasterFields,
    groupDisplayName,
    mountUnifiedTcodeJump,
    renderParentStrip,
    printMasterSheet,
    applyStatusPill,
    LAYOUT_OPTIONS,
    getSavedLayout,
    applyFormLayout,
    injectLayoutSwitchers,
    STATUS_META
  };
});
