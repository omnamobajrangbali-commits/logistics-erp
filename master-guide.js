"use strict";
(() => {
  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const GROUP_NAMES = {
    "01": "Organization & Administration",
    "02": "Accounting & Finance",
    "03": "Customer & Business Partner",
    "04": "Vendor & Supplier",
    "05": "Vehicle & Fleet",
    "06": "Vehicle Compliance",
    "07": "Driver & Manpower",
    "08": "Transport & Trip",
    "09": "Fuel Management",
    "10": "Maintenance & Repair",
    "11": "Tyre Management",
    "12": "Inventory & Stores",
    "13": "Toll & Expense",
    "14": "Location & Infrastructure",
    "15": "Accident, Claims & Risk",
    "16": "Document & Notification"
  };

  const mountedByHost = new WeakMap();
  const activeInstances = new Set();

  function isAbortError(err) {
    return Boolean(err && (err.name === "AbortError" || err.code === 20 || /aborted/i.test(String(err.message || ""))));
  }

  function sweepDisconnectedInstances() {
    for (const inst of [...activeInstances]) {
      if (!inst.rootEl || !inst.rootEl.isConnected) {
        inst.destroy();
      }
    }
  }

  function activeCid() {
    return document.documentElement?.dataset?.activeCompanyId || "";
  }

  async function apiGet(url, signal) {
    const headers = {};
    const cid = activeCid();
    if (cid) headers["x-company-id"] = cid;
    const fetchOpts = { credentials: "same-origin", cache: "no-store", headers };
    if (signal) fetchOpts.signal = signal;
    const res = await fetch(url, fetchOpts);
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.message || data?.error || `Request failed (${res.status})`);
    }
    return data || {};
  }

  async function downloadExcel(url, filename) {
    const headers = {};
    const cid = activeCid();
    if (cid) headers["x-company-id"] = cid;
    const res = await fetch(url, { credentials: "same-origin", cache: "no-store", headers });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || err.error || `Export failed (${res.status})`);
    }
    const blob = await res.blob();
    const a = document.createElement("a");
    const u = URL.createObjectURL(blob);
    a.href = u;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1500);
  }

  function deriveLocalRules(f) {
    const rules = [];
    if (f.req || f.required) rules.push("Mandatory");
    const t = String(f.type || "text").toLowerCase();
    if (t === "number") {
      if (f.min !== undefined) rules.push(`min: ${f.min}`);
      if (f.max !== undefined) rules.push(`max: ${f.max}`);
      if (f.step !== undefined) rules.push(`step: ${f.step}`);
      if (!rules.some((r) => r.startsWith("min:"))) rules.push("Numeric");
    } else if (t === "date") rules.push("YYYY-MM-DD");
    else if (t === "time") rules.push("HH:MM");
    else if (/email/i.test(f.key || "")) rules.push("Email format");
    else if (/phone|mobile|contact_number/i.test(f.key || "")) rules.push("10-digit phone");
    else if (/gstin/i.test(f.key || "")) rules.push("15-char GSTIN");
    else if (/\bpan\b|_pan/i.test(f.key || "")) rules.push("10-char PAN");
    else if (/_code$/i.test(f.key || "")) rules.push("Unique uppercase code");
    if (f.lookup) rules.push(f.multi ? "Active master lookup(s)" : "Active master lookup");
    return rules.length ? rules.join(" · ") : "Free text";
  }

  function buildLocalGuide(graph, codeOrSlug) {
    const eng = window.erpMasterRelEngine;
    const schemas = window.erpStdMasterSchemas;
    const profile = eng?.getMasterProfile?.(codeOrSlug);
    const std = schemas?.BY_SLUG?.[codeOrSlug] || schemas?.BY_CODE?.[String(codeOrSlug || "").toUpperCase()];
    const m = profile?.master || (std ? {
      slug: std.slug,
      code: std.code,
      title: std.title,
      group: std.group,
      groupName: GROUP_NAMES[std.group] || `Group ${std.group}`,
      storageType: "std",
      role: "root",
      fkTable: `public.erp_std_master_records(${std.slug})`,
      counts: { total: 0, active: 0, draft: 0, inactive: 0 }
    } : null);
    if (!m) return null;

    const schemaObj = schemas?.BY_SLUG?.[m.slug] || std || null;
    const fields = schemaObj?.fields
      ? schemaObj.fields.map((f, i) => ({
          order: i + 1,
          key: f.key,
          label: f.label,
          type: f.type || "text",
          required: Boolean(f.req),
          rules: deriveLocalRules(f),
          defaultVal: f.def !== undefined ? String(f.def) : "",
          sampleVal: f.sample !== undefined ? String(f.sample) : "",
          options: Array.isArray(f.options) ? f.options : [],
          lookup: f.lookup || null,
          lookupMeta: f.lookup ? { code: String(f.lookup).toUpperCase(), title: f.lookup, slug: f.lookup, excelLookupSheet: `${String(f.lookup).toUpperCase().slice(0, 20)}_LOOKUP` } : null
        }))
      : (profile?.parents || []).map((e, i) => ({
          order: i + 1,
          key: e.fieldKey || `ref_${i + 1}`,
          label: e.fieldLabel || e.targetTitle,
          type: e.cardinality === "M:N" ? "multicombo" : "combo",
          required: Boolean(e.required),
          rules: deriveLocalRules({ req: e.required, lookup: e.targetRaw }),
          defaultVal: "",
          sampleVal: "",
          options: [],
          lookup: e.targetRaw,
          lookupMeta: { code: e.targetCode, title: e.targetTitle, slug: e.targetSlug, excelLookupSheet: `${e.targetCode}_LOOKUP` }
        }));

    const excelDataSheet = `${String(m.code || "MASTER").replace(/[^A-Z0-9]/gi, "_").toUpperCase()}_DATA`.slice(0, 31);
    const upstreamParents = (profile?.parents || []).map((e) => ({
      code: e.targetCode,
      slug: e.targetSlug,
      targetRaw: e.targetRaw,
      title: e.targetTitle,
      group: e.targetGroup,
      fieldKey: e.fieldKey,
      fieldLabel: e.fieldLabel,
      required: Boolean(e.required),
      cardinality: e.cardinality,
      selfRef: Boolean(e.selfRef),
      optionalCycleSafe: Boolean(e.optionalCycleSafe),
      canCreateParent: Boolean(e.canCreateParent),
      excelLookupSheet: `${e.targetCode}_LOOKUP`,
      counts: graph?.bySlug?.get?.(e.targetSlug)?.counts || { total: 0, active: 0, draft: 0, inactive: 0 },
      status: "READY",
      warning: ""
    }));
    const downstreamChildren = (profile?.children || []).map((e) => ({
      code: e.sourceCode,
      slug: e.sourceSlug,
      title: e.sourceTitle,
      group: e.sourceGroup,
      fieldKey: e.fieldKey,
      fieldLabel: e.fieldLabel,
      required: Boolean(e.required),
      cardinality: e.cardinality,
      counts: graph?.bySlug?.get?.(e.sourceSlug)?.counts || { total: 0, active: 0, draft: 0, inactive: 0 },
      linkedRowsCount: 0
    }));

    const plainLanguage = eng?.buildPlainLanguageGuide
      ? eng.buildPlainLanguageGuide(m.code, graph)
      : null;

    return {
      identity: {
        code: m.code,
        slug: m.slug,
        title: m.title,
        groupNumber: m.group,
        groupName: m.groupName || GROUP_NAMES[m.group] || `Group ${m.group}`,
        idLabel: schemaObj?.idLabel || `${m.title.replace(/ Master$/i, "")} ID`,
        codeField: schemaObj?.codeField || `${m.slug}_code`,
        nameField: schemaObj?.nameField || `${m.slug}_name`,
        dbTable: m.fkTable || "",
        storageType: m.storageType || "std",
        role: m.role || "root",
        excelDataSheet,
        currentRecordCount: m.counts?.total || 0,
        activeCount: m.counts?.active || 0,
        draftCount: m.counts?.draft || 0,
        inactiveCount: m.counts?.inactive || 0
      },
      plainLanguage,
      fields,
      upstreamParents,
      downstreamChildren,
      recommendedOrder: [],
      fillChecklist: plainLanguage?.steps?.length
        ? plainLanguage.steps.map((txt, idx) => ({ step: idx + 1, title: `Step ${idx + 1}`, detail: txt.replace(/^Step\s+\d+\s*[—-]\s*/i, "") }))
        : [
            { step: 1, title: "Fill Parent Masters First", detail: upstreamParents.length ? `Complete: ${upstreamParents.map((p) => `${p.code} ${p.title}`).join(", ")}.` : "Independent root master — ready to fill directly." },
            { step: 2, title: "Enter Mandatory (*) Fields", detail: fields.filter((f) => f.required).map((f) => f.label).join(", ") || "Complete core required fields." },
            { step: 3, title: "Excel Upload Mapping", detail: `Fill sheet "${excelDataSheet}" starting at Row 2.` },
            { step: 4, title: "Downstream Usage", detail: downstreamChildren.length ? `Feeds: ${downstreamChildren.map((c) => c.code).join(", ")}.` : "Reference/leaf master." }
          ],
      commonErrors: [
        { title: "ID-Code Mismatch", cause: "Parent name/code not found in lookup sheet.", fix: "Pick exact Code/Name from *_LOOKUP sheet." },
        { title: "Inactive Reference", cause: "Referenced parent record is INACTIVE.", fix: "Use an ACTIVE parent record." },
        { title: "Duplicate Code", cause: "Code already exists in company or file.", fix: "Use unique code or Update mode." }
      ]
    };
  }

  function openMasterTarget(code, slug, title) {
    if (window.openSupportingMasterTarget) {
      const ok = window.openSupportingMasterTarget(slug || code, { inSplit: false });
      if (ok !== false) return;
    }
    if (window.erpStdMasters?.openByCode && window.erpStdMasterSchemas?.BY_CODE?.[code]) {
      window.erpStdMasters.openByCode(code, { forceSameTab: true });
      return;
    }
    if (window.erpTcodeRouter?.open) {
      window.erpTcodeRouter.open(code);
      return;
    }
    console.warn("[DOC-01] Could not open target:", code, slug, title);
  }

  function quickCreateTarget(target, title) {
    if (window.openQuickCreateMaster) {
      window.openQuickCreateMaster(target, { title: title || target });
    } else {
      openMasterTarget(target, target, title);
    }
  }

  function renderHub(host, opts = {}) {
    if (!host) return false;

    // Cleanly tear down any previous instance mounted on this host or already detached from DOM
    const prev = mountedByHost.get(host);
    if (prev) prev.destroy();
    sweepDisconnectedInstances();

    const uid = `mg_${Math.random().toString(36).slice(2, 7)}`;
    const eng = window.erpMasterRelEngine;
    const schemas = window.erpStdMasterSchemas;

    const state = {
      rootEl: null,
      hostEl: host,
      uid,
      selectSeq: 0,
      graphSeq: 0,
      guideAbort: null,
      graphAbort: null,
      destroyed: false,
      destroy() {
        if (state.destroyed) return;
        state.destroyed = true;
        state.selectSeq++;
        state.graphSeq++;
        if (state.guideAbort) {
          try { state.guideAbort.abort(); } catch (_) {}
          state.guideAbort = null;
        }
        if (state.graphAbort) {
          try { state.graphAbort.abort(); } catch (_) {}
          state.graphAbort = null;
        }
        if (mountedByHost.get(host) === state) mountedByHost.delete(host);
        activeInstances.delete(state);
        state.rootEl = null;
      }
    };

    const isAlive = () =>
      !state.destroyed &&
      Boolean(state.rootEl) &&
      Boolean(state.rootEl.isConnected) &&
      Boolean(state.hostEl) &&
      Boolean(state.hostEl.isConnected);

    const resolveEl = (id) => {
      if (!isAlive()) return null;
      const el = state.rootEl.querySelector(`#${uid}_${id}`);
      return el && el.isConnected ? el : null;
    };

    const baseGraph = eng?.buildGraph ? eng.buildGraph() : { masters: [], edges: [], bySlug: new Map() };
    let liveCounts = {};
    let selectedKey = opts.focusCode || opts.focusSlug || "";
    let activeTab = opts.tab || "fields"; // "fields" | "connections" | "howto" | "matrix"
    let searchQuery = "";
    let openGroups = new Set();
    let matrixGroup = "ALL";
    let matrixFilter = "all"; // "all" | "independent" | "missing"
    const selectedCodes = new Set();
    let activeGuide = null;
    let isLoadingGuide = false;

    const getMasters = () => {
      if (baseGraph.masters && baseGraph.masters.length) return baseGraph.masters;
      return (schemas?.SCHEMAS || []).map((s) => ({
        slug: s.slug,
        code: s.code,
        title: s.title,
        group: s.group,
        groupName: GROUP_NAMES[s.group] || `Group ${s.group}`,
        storageType: "std",
        fkTable: `public.erp_std_master_records(${s.slug})`,
        parents: [],
        children: []
      }));
    };

    const allMasters = getMasters();
    if (!selectedKey && allMasters.length) {
      selectedKey = allMasters.some((m) => m.code === "VHC-MOD") ? "VHC-MOD" : allMasters[0].code;
    }
    const findMaster = (key) => {
      const k = String(key || "").trim();
      const ku = k.toUpperCase();
      return allMasters.find((m) => m.code === ku || m.slug === k.toLowerCase() || m.slug === k) || allMasters[0] || null;
    };

    const initialMaster = findMaster(selectedKey);
    if (initialMaster) openGroups.add(initialMaster.group);

    if (!host.isConnected) return false;
    host.innerHTML = `
      <section class="mg-shell" id="${uid}_shell" aria-label="Master Form Guide and Connection Analyzer">
        <header class="mg-topbar">
          <div class="mg-top-left">
            <button type="button" class="mg-top-btn is-rail-toggle" id="${uid}_railBtn">☰ Forms</button>
            <span class="mg-brand">RAJA ERP</span>
            <span class="mg-code-badge">DOC-01</span>
            <span class="mg-top-title">Master Form Guide &amp; Connection Analyzer (${allMasters.length} Forms)</span>
          </div>
          <div class="mg-top-actions">
            <button type="button" class="mg-top-btn" id="${uid}_bulkOpenBtn" title="Select forms across 1 or all 16 groups and export merged .xlsx / .docx / PDF">Bulk Guides</button>
            <button type="button" class="mg-top-btn is-primary" id="${uid}_exportBtn">↓ Data Dictionary (.xlsx)</button>
            <button type="button" class="mg-top-btn" id="${uid}_printBtn">Print Sheet</button>
            ${opts.hideClose ? "" : `<button type="button" class="mg-top-btn is-close" id="${uid}_closeBtn">Close</button>`}
          </div>
        </header>

        <aside class="mg-rail" id="${uid}_rail" aria-label="Master groups and forms">
          <div class="mg-rail-head">
            <input type="search" id="${uid}_search" class="mg-search" placeholder="Search code, name, field, DB table..." autocomplete="off">
            <div class="mg-rail-legend">
              <span><i class="mg-dot is-ready"></i> Ready</span>
              <span><i class="mg-dot is-warn"></i> Missing Parent</span>
              <span><i class="mg-dot is-indep"></i> Independent</span>
            </div>
          </div>
          <div class="mg-rail-list" id="${uid}_railList"></div>
        </aside>

        <main class="mg-main">
          <div class="mg-hero" id="${uid}_hero"></div>
          <div class="mg-tabs" role="tablist" aria-label="Guide sections">
            <button type="button" class="mg-tab is-active" data-mg-tab="fields" role="tab">01 · Field Criteria <span class="mg-tab-kbd">Alt+1</span></button>
            <button type="button" class="mg-tab" data-mg-tab="connections" role="tab">02 · Connections <span class="mg-tab-kbd">Alt+2</span></button>
            <button type="button" class="mg-tab" data-mg-tab="howto" role="tab">03 · How to Fill <span class="mg-tab-kbd">Alt+3</span></button>
            <button type="button" class="mg-tab" data-mg-tab="matrix" role="tab">04 · Full Matrix Export <span class="mg-tab-kbd">Alt+4</span></button>
          </div>
          <div class="mg-panel" id="${uid}_panel"></div>
        </main>
      </section>
    `;

    const shell = host.querySelector(`#${uid}_shell`);
    if (!shell || !shell.isConnected) return false;
    state.rootEl = shell;
    mountedByHost.set(host, state);
    activeInstances.add(state);

    const hasMissingParent = (m) =>
      (m.parents || []).some((e) => !e.selfRef && !e.optionalCycleSafe && ((liveCounts[e.targetSlug]?.active || 0) + (liveCounts[e.targetSlug]?.draft || 0)) === 0);

    const statusDotClass = (m) => {
      const nonSelfParents = (m.parents || []).filter((e) => !e.selfRef);
      if (!nonSelfParents.length) return "is-indep";
      return hasMissingParent(m) ? "is-warn" : "is-ready";
    };

    const matchesSearch = (m, q) => {
      if (!q) return true;
      const ql = q.toLowerCase();
      if (`${m.code} ${m.title} ${m.slug} ${m.fkTable || ""} ${m.group} ${m.groupName || ""}`.toLowerCase().includes(ql)) return true;
      const sc = schemas?.BY_SLUG?.[m.slug];
      if (sc?.fields?.some((f) => `${f.key} ${f.label} ${f.lookup || ""}`.toLowerCase().includes(ql))) return true;
      return false;
    };

    function renderRail() {
      const list = resolveEl("railList");
      if (!list) return;
      const q = searchQuery.trim();
      const groupNums = Object.keys(GROUP_NAMES).sort();
      list.innerHTML = groupNums.map((num) => {
        const items = allMasters.filter((m) => m.group === num && matchesSearch(m, q));
        if (q && !items.length) return "";
        const isOpen = Boolean(q) || openGroups.has(num);
        return `
          <div class="mg-grp ${isOpen ? "is-open" : ""}">
            <button type="button" class="mg-grp-btn" data-mg-grp="${num}">
              <span class="mg-row-lead">
                <span class="mg-grp-num">${num}</span>
                <span class="mg-grp-name">${esc(GROUP_NAMES[num])}</span>
              </span>
              <span class="mg-grp-cnt">${items.length}</span>
            </button>
            <div class="mg-grp-items">
              ${items.map((m) => {
                const isAct = activeGuide?.identity?.code === m.code || selectedKey === m.code;
                const dot = statusDotClass(m);
                const c = liveCounts[m.slug]?.active;
                return `
                  <button type="button" class="mg-item-btn ${isAct ? "is-active" : ""}" data-mg-code="${esc(m.code)}" title="${esc(m.title)}">
                    <span class="mg-row-lead">
                      <i class="mg-dot ${dot}"></i>
                      <span class="mg-item-code">${esc(m.code)}</span>
                      <span class="mg-item-title">${esc(m.title)}</span>
                    </span>
                    <span class="mg-grp-cnt">${typeof c === "number" ? c : ""}</span>
                  </button>`;
              }).join("")}
            </div>
          </div>`;
      }).join("") || `<div class="mg-empty">No master forms match "${esc(q)}".</div>`;

      list.querySelectorAll("[data-mg-grp]").forEach((b) => {
        b.onclick = () => {
          if (!isAlive()) return;
          const g = b.dataset.mgGrp;
          if (openGroups.has(g)) openGroups.delete(g);
          else openGroups.add(g);
          renderRail();
        };
      });
      list.querySelectorAll("[data-mg-code]").forEach((b) => {
        b.onclick = () => {
          if (!isAlive()) return;
          state.rootEl.classList.remove("is-rail-open");
          selectMaster(b.dataset.mgCode);
        };
      });
    }

    function renderHero() {
      const hero = resolveEl("hero");
      if (!hero) return;
      const id = activeGuide?.identity;
      if (!id) {
        hero.innerHTML = `<div class="mg-hero-info"><h2>Select a Master Form</h2></div>`;
        return;
      }
      hero.innerHTML = `
        <div class="mg-hero-info">
          <div class="mg-hero-title">
            <span class="mg-code-badge">${esc(id.code)}</span>
            <h2>${esc(id.title)}</h2>
            <span class="mg-badge is-info">Group ${esc(id.groupNumber)} · ${esc(id.groupName)}</span>
            <button type="button" class="mg-link-btn" data-mg-open="${esc(id.code)}" data-mg-slug="${esc(id.slug)}">Open Form →</button>
          </div>
          <div class="mg-hero-meta">
            <span>Table: <code>${esc(id.dbTable || "—")}</code></span>
            <span>Excel Sheet: <code>${esc(id.excelDataSheet || "—")}</code></span>
            <span>Role: <code>${esc(id.role || "—")}</code></span>
            ${isLoadingGuide ? `<span style="color:#0369a1;font-weight:700;">Refreshing live counts…</span>` : ""}
          </div>
        </div>
        <div class="mg-hero-kpis">
          <div class="mg-kpi"><strong>${id.currentRecordCount ?? 0}</strong><span>Total</span></div>
          <div class="mg-kpi is-green"><strong>${id.activeCount ?? 0}</strong><span>Active</span></div>
          <div class="mg-kpi is-amber"><strong>${id.draftCount ?? 0}</strong><span>Draft</span></div>
          <div class="mg-kpi is-red"><strong>${id.inactiveCount ?? 0}</strong><span>Inactive</span></div>
        </div>
      `;
      hero.querySelector("[data-mg-open]")?.addEventListener("click", (e) => {
        if (!isAlive()) return;
        openMasterTarget(e.currentTarget.dataset.mgOpen, e.currentTarget.dataset.mgSlug, id.title);
      });
    }

    function renderDetail() {
      renderHero();
      renderPanel();
    }

    function renderTabButtons() {
      if (!isAlive()) return;
      const isMatrix = activeTab === "matrix";
      state.rootEl.classList.toggle("is-matrix-tab", isMatrix);
      const heroEl = resolveEl("hero");
      if (heroEl) heroEl.hidden = isMatrix;
      state.rootEl.querySelectorAll("[data-mg-tab]").forEach((b) => {
        const on = b.dataset.mgTab === activeTab;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
    }

    function renderPinRuleBanner(g) {
      const r = g?.pinArchitectureRule;
      if (!r) return "";
      const isRoot = g?.identity?.slug === "pin_code";
      return `
        <div class="mg-card" style="border-left:4px solid ${isRoot ? "#0f766e" : "#0369a1"};background:${isRoot ? "#f0fdfa" : "#f0f9ff"};">
          <div class="mg-card-head" style="color:${isRoot ? "#115e59" : "#0c4a6e"};">
            <span>PIN-01 Two-Layer Architecture · ${esc(r.layer)}</span>
          </div>
          <div style="padding:10px 14px;font-size:12.5px;line-height:1.5;color:#0f172a;">
            <div><strong>Rule:</strong> ${esc(r.summary)}</div>
            <div style="margin-top:4px;"><strong>Excel Import Rule:</strong> ${esc(r.excelRule)}</div>
          </div>
        </div>
      `;
    }

    function renderPlainLanguageCard(g, mode) {
      const pl = g?.plainLanguage || window.erpMasterRelEngine?.buildPlainLanguageGuide?.(g?.identity?.code || g?.identity?.slug);
      if (!pl) return "";
      const jumpBtn = (item, cls = "") =>
        `<button type="button" class="mg-link-btn ${cls}" data-mg-open="${esc(item.code)}" data-mg-slug="${esc(item.slug || item.code)}" title="Open ${esc(item.title)}">${esc(item.code)} · ${esc(item.title)} ↗</button>`;
      if (mode === "connections") {
        return `
          <div class="mg-card" style="border-left:4px solid #2563eb;background:#f8fafc;">
            <div class="mg-card-head" style="color:#1e3a8a;"><span>Plain-Word Connection Flow</span><span class="mg-mono" style="font-size:11px;">Comes from → This screen → Feeds into</span></div>
            <div style="padding:10px 14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;font-size:12.5px;line-height:1.45;">
              <div>
                <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:#475569;margin-bottom:4px;">Comes From (Fill First)</div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;">
                  ${pl.comesFrom?.length ? pl.comesFrom.map((p) => jumpBtn(p)).join("") : `<span style="color:#475569;">No earlier screen needed — enter directly here.</span>`}
                </div>
              </div>
              <div>
                <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:#1e3a8a;margin-bottom:4px;">This Screen</div>
                <div><strong>${esc(pl.code)} · ${esc(pl.title)}</strong></div>
                <div style="color:#475569;font-size:12px;margin-top:2px;">${esc(pl.purpose)}</div>
              </div>
              <div>
                <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:#15803d;margin-bottom:4px;">Feeds Into (After Saving)</div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;">
                  ${pl.feedsInto?.length ? pl.feedsInto.map((c) => jumpBtn(c)).join("") : `<span style="color:#475569;">Used directly in reports and transactions.</span>`}
                </div>
              </div>
            </div>
          </div>`;
      }
      return `
        <div class="mg-card" style="border-left:4px solid #0f2b4c;background:#f8fafc;">
          <div class="mg-card-head" style="color:#0f2b4c;"><span>Beginner Quick Guide · ${esc(pl.code)} ${esc(pl.title)}</span></div>
          <div style="padding:10px 14px;font-size:12.5px;line-height:1.5;color:#0f172a;display:grid;gap:8px;">
            <div><strong>What this screen is for:</strong> ${esc(pl.purpose)}</div>
            <div>
              <strong>How to do it (Step by Step):</strong>
              <ol style="margin:4px 0 0;padding-left:20px;">
                ${(pl.steps || []).map((s) => `<li style="margin-bottom:2px;">${esc(s)}</li>`).join("")}
              </ol>
            </div>
            <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:4px;padding:6px 10px;">
              <strong style="color:#166534;">What happens after saving:</strong> ${esc(pl.afterSave)}
            </div>
          </div>
        </div>`;
    }

    function renderFieldsTab(g) {
      const fields = g.fields || [];
      return `
        ${renderPlainLanguageCard(g, "guide")}
        ${renderPinRuleBanner(g)}
        <div class="mg-card">
          <div class="mg-card-head">
            <span>Field Criteria &amp; Validation Rules (${fields.length} Fields)</span>
            <span class="mg-mono">ID: ${esc(g.identity.idLabel)} · Code: ${esc(g.identity.codeField)}</span>
          </div>
          <div class="mg-table-wrap">
            <table class="mg-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Field Key</th>
                  <th>Label</th>
                  <th>Type</th>
                  <th>Mandatory</th>
                  <th>Validation Rules</th>
                  <th>Options / Lookup Ref</th>
                  <th>Sample</th>
                </tr>
              </thead>
              <tbody>
                ${fields.map((f) => `
                  <tr>
                    <td class="mg-mono">${f.order}</td>
                    <td class="mg-mono">${esc(f.key)}</td>
                    <td><strong>${esc(f.label)}</strong></td>
                    <td class="mg-mono">${esc(f.type)}</td>
                    <td>${f.required ? `<span class="mg-badge is-req">Yes *</span>` : `<span class="mg-badge is-opt">Optional</span>`}</td>
                    <td>${esc(f.rules)}</td>
                    <td>${f.lookupMeta
                      ? `<button type="button" class="mg-link-btn" data-mg-jump="${esc(f.lookupMeta.code || f.lookupMeta.slug)}">FK → ${esc(f.lookupMeta.code)} ${esc(f.lookupMeta.title)}</button><div class="mg-mono" style="margin-top:3px;color:#64748b;">Sheet: ${esc(f.lookupMeta.excelLookupSheet)}</div>`
                      : (f.options?.length ? esc(f.options.join(", ")) : "—")}</td>
                    <td class="mg-mono">${esc(f.sampleVal || f.defaultVal || "—")}</td>
                  </tr>
                `).join("") || `<tr><td colspan="8" class="mg-empty">No field metadata found.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderConnectionsTab(g) {
      const up = g.upstreamParents || [];
      const down = g.downstreamChildren || [];
      const order = g.recommendedOrder || [];
      return `
        ${renderPlainLanguageCard(g, "connections")}
        ${renderPinRuleBanner(g)}
        ${order.length ? `
          <div class="mg-card">
            <div class="mg-card-head"><span>Recommended Parent-First Fill Order</span></div>
            <div class="mg-order-strip">
              ${order.map((o) => `<button type="button" class="mg-order-step" data-mg-jump="${esc(o.code)}">${o.step}. ${esc(o.code)} ${esc(o.title)}</button>`).join(" → ")}
              <span class="mg-badge is-info">Then: ${esc(g.identity.code)}</span>
            </div>
          </div>` : ""}

        <div class="mg-flow-grid">
          <section class="mg-band is-up">
            <div class="mg-band-head">Upstream Parents — Fill First (${up.length})</div>
            <div class="mg-band-body">
              ${up.length ? up.map((p) => `
                <div class="mg-node ${p.status === "READY" ? "is-ready" : "is-warn"}">
                  <div class="mg-node-top">
                    <span class="mg-node-title">${esc(p.code)} · ${esc(p.title)}</span>
                    <span class="mg-badge ${p.status === "READY" ? "is-ready" : "is-warn"}">${p.counts?.active ?? 0} Act</span>
                  </div>
                  <div class="mg-node-sub">Via: <strong>${esc(p.fieldLabel)}</strong> (${p.required ? "Mandatory" : "Optional"}) · Sheet: <span class="mg-mono">${esc(p.excelLookupSheet)}</span></div>
                  ${p.warning ? `<div class="mg-node-sub" style="color:#b45309;font-weight:600;">⚠ ${esc(p.warning)}</div>` : ""}
                  <div class="mg-node-actions">
                    <button type="button" class="mg-link-btn" data-mg-open="${esc(p.code)}" data-mg-slug="${esc(p.slug)}">Open Form</button>
                    ${p.canCreateParent ? `<button type="button" class="mg-link-btn is-create" data-mg-qc="${esc(p.targetRaw || p.slug)}" data-mg-title="${esc(p.title)}">+ Quick Create</button>` : ""}
                    <button type="button" class="mg-link-btn" data-mg-jump="${esc(p.code)}">Guide</button>
                  </div>
                </div>`).join("") : `<div class="mg-empty">Independent root master — no upstream parent forms required.</div>`}
            </div>
          </section>

          <div class="mg-flow-arrow" aria-hidden="true">→</div>

          <section class="mg-band is-cur">
            <div class="mg-band-head">Selected Form (Live Count)</div>
            <div class="mg-band-body">
              <div class="mg-center-box">
                <span class="mg-code-badge">${esc(g.identity.code)}</span>
                <h3>${esc(g.identity.title)}</h3>
                <div class="mg-mono mg-center-db">${esc(g.identity.dbTable)}</div>
                <div class="mg-center-pills">
                  <span class="mg-badge is-ready">${g.identity.activeCount ?? 0} Active</span>
                  <span class="mg-badge is-warn">${g.identity.draftCount ?? 0} Draft</span>
                  <span class="mg-badge is-opt">${g.identity.currentRecordCount ?? 0} Total</span>
                </div>
                <div class="mg-center-actions">
                  <button type="button" class="mg-link-btn" data-mg-open="${esc(g.identity.code)}" data-mg-slug="${esc(g.identity.slug)}">Open ${esc(g.identity.code)}</button>
                </div>
              </div>
            </div>
          </section>

          <div class="mg-flow-arrow" aria-hidden="true">→</div>

          <section class="mg-band is-down">
            <div class="mg-band-head">Downstream Children — Where Used (${down.length})</div>
            <div class="mg-band-body">
              ${down.length ? down.map((c) => `
                <div class="mg-node">
                  <div class="mg-node-top">
                    <span class="mg-node-title">${esc(c.code)} · ${esc(c.title)}</span>
                    <span class="mg-badge is-info">${c.linkedRowsCount || 0} Links</span>
                  </div>
                  <div class="mg-node-sub">Uses via: <strong>${esc(c.fieldLabel)}</strong> · Group ${esc(c.group)} · ${c.counts?.total ?? 0} records</div>
                  <div class="mg-node-actions">
                    <button type="button" class="mg-link-btn" data-mg-open="${esc(c.code)}" data-mg-slug="${esc(c.slug)}">Open Form</button>
                    <button type="button" class="mg-link-btn" data-mg-jump="${esc(c.code)}">Guide</button>
                  </div>
                </div>`).join("") : `<div class="mg-empty">No downstream master forms reference this master yet.</div>`}
            </div>
          </section>
        </div>
      `;
    }

    function renderHowToTab(g) {
      const steps = g.fillChecklist || [];
      const errs = g.commonErrors || [];
      const lookupSheets = [...new Set((g.fields || []).filter((f) => f.lookupMeta).map((f) => f.lookupMeta.excelLookupSheet))];
      return `
        <div class="mg-card">
          <div class="mg-card-head"><span>Step-by-Step Prerequisite Checklist</span></div>
          <div class="mg-checklist">
            ${steps.map((s) => `
              <div class="mg-step-row">
                <div class="mg-step-num">${s.step}</div>
                <div class="mg-step-body"><strong>${esc(s.title)}</strong><p>${esc(s.detail)}</p></div>
              </div>`).join("")}
          </div>
        </div>

        <div class="mg-card">
          <div class="mg-card-head"><span>Excel Bulk Upload Sheet Mapping</span></div>
          <div class="mg-checklist">
            <div class="mg-step-row">
              <div class="mg-step-num">XL</div>
              <div class="mg-step-body">
                <strong>Data Sheet: <code>${esc(g.identity.excelDataSheet)}</code></strong>
                <p>Enter records starting at <strong>Row 2</strong> (never rename Row 1 headers). ${lookupSheets.length ? `Attached Lookup Sheets: ${lookupSheets.map((s) => `<code>${esc(s)}</code>`).join(", ")}.` : "No external lookup sheets required."}${g.pinArchitectureRule ? ` <strong>${esc(g.pinArchitectureRule.excelRule)}</strong>` : ""}</p>
              </div>
            </div>
          </div>
        </div>

        <div class="mg-card">
          <div class="mg-card-head"><span>Common Validation Errors &amp; Quick Fix</span></div>
          <div class="mg-table-wrap">
            <table class="mg-table">
              <thead><tr><th>Error Type</th><th>Cause</th><th>How to Fix</th></tr></thead>
              <tbody>
                ${errs.map((er) => `<tr><td><strong>${esc(er.title)}</strong></td><td>${esc(er.cause)}</td><td>${esc(er.fix)}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderMatrixTab() {
      const filtered = allMasters.filter((m) => {
        if (matrixGroup !== "ALL" && m.group !== matrixGroup) return false;
        const nonSelf = (m.parents || []).filter((e) => !e.selfRef);
        if (matrixFilter === "independent") return nonSelf.length === 0;
        if (matrixFilter === "missing") return hasMissingParent(m);
        return true;
      });
      return `
        <div class="mg-card">
          <div class="mg-matrix-bar" style="flex-wrap:wrap;gap:6px;">
            <select id="${uid}_mGrp" aria-label="Filter by group">
              <option value="ALL">All 16 Groups (${allMasters.length})</option>
              ${Object.keys(GROUP_NAMES).sort().map((num) => `<option value="${num}" ${matrixGroup === num ? "selected" : ""}>${num} · ${esc(GROUP_NAMES[num])}</option>`).join("")}
            </select>
            <select id="${uid}_mFlt" aria-label="Filter by dependency state">
              <option value="all" ${matrixFilter === "all" ? "selected" : ""}>All Forms</option>
              <option value="independent" ${matrixFilter === "independent" ? "selected" : ""}>Independent Only (No Parents)</option>
              <option value="missing" ${matrixFilter === "missing" ? "selected" : ""}>Has Missing Parent Warning</option>
            </select>
            <button type="button" class="mg-top-btn" id="${uid}_mSelGrp">Select All Shown (${filtered.length})</button>
            <button type="button" class="mg-top-btn" id="${uid}_mSelData">Select Only With Data</button>
            <button type="button" class="mg-top-btn" id="${uid}_mSelAll16">Select All 16 Groups (${allMasters.length})</button>
            <button type="button" class="mg-top-btn" id="${uid}_mClrSel">Clear Selection (${selectedCodes.size})</button>
            <button type="button" class="mg-top-btn is-primary" id="${uid}_mBulkXlsx">↓ Guide .xlsx</button>
            <button type="button" class="mg-top-btn is-primary" id="${uid}_mBulkDocx" style="background:#0f766e;border-color:#14b8a6;">↓ Guide .docx</button>
            <button type="button" class="mg-top-btn" id="${uid}_mBulkPrint">Print / PDF</button>
            <button type="button" class="mg-top-btn" id="${uid}_mExpBtn">↓ Dictionary .xlsx</button>
            <span class="mg-mono" style="margin-left:auto;color:#475569;">${selectedCodes.size} selected / ${filtered.length} shown</span>
          </div>
          <div class="mg-table-wrap">
            <table class="mg-table mg-matrix-table">
              <colgroup>
                <col style="width:36px">
                <col style="width:52px">
                <col style="width:90px">
                <col>
                <col style="width:84px">
                <col style="width:74px">
                <col style="width:78px">
                <col style="width:68px">
                <col style="width:128px">
                <col style="width:104px">
              </colgroup>
              <thead>
                <tr>
                  <th class="is-center"><input type="checkbox" id="${uid}_mChkAll" aria-label="Toggle all visible forms" ${filtered.length && filtered.every((m) => selectedCodes.has(m.code)) ? "checked" : ""}></th>
                  <th class="is-center">Grp</th>
                  <th>Code</th>
                  <th>Master Name</th>
                  <th>Role</th>
                  <th class="is-num">Parents</th>
                  <th class="is-num">Children</th>
                  <th class="is-num">Active</th>
                  <th class="is-center">Status</th>
                  <th class="is-center">Action</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((m) => {
                  const dot = statusDotClass(m);
                  const badgeCls = dot === "is-warn" ? "is-warn" : (dot === "is-ready" ? "is-ready" : "is-info");
                  const label = dot === "is-warn" ? "Missing Parent" : (dot === "is-ready" ? "Ready" : "Independent");
                  const chk = selectedCodes.has(m.code) ? "checked" : "";
                  return `<tr>
                    <td class="is-center"><input type="checkbox" data-mg-sel="${esc(m.code)}" aria-label="Select ${esc(m.code)}" ${chk}></td>
                    <td class="mg-mono is-center">${esc(m.group)}</td>
                    <td class="mg-mono is-nowrap">${esc(m.code)}</td>
                    <td class="mg-cell-title" title="${esc(m.title)}"><strong>${esc(m.title)}</strong></td>
                    <td class="mg-mono is-nowrap">${esc(m.role || "—")}</td>
                    <td class="mg-mono is-num">${(m.parents || []).length}</td>
                    <td class="mg-mono is-num">${(m.children || []).length}</td>
                    <td class="mg-mono is-num">${liveCounts[m.slug]?.active ?? 0}</td>
                    <td class="is-center is-nowrap"><span class="mg-badge ${badgeCls}">${label}</span></td>
                    <td class="is-center is-nowrap"><button type="button" class="mg-link-btn" data-mg-jump="${esc(m.code)}">View Guide</button></td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderPanel() {
      const panel = resolveEl("panel");
      if (!panel) return;
      if (!activeGuide && activeTab !== "matrix") {
        panel.innerHTML = `<div class="mg-empty">Loading form guide…</div>`;
        return;
      }
      if (activeTab === "fields") panel.innerHTML = renderFieldsTab(activeGuide);
      else if (activeTab === "connections") panel.innerHTML = renderConnectionsTab(activeGuide);
      else if (activeTab === "howto") panel.innerHTML = renderHowToTab(activeGuide);
      else panel.innerHTML = renderMatrixTab();

      panel.querySelectorAll("[data-mg-jump]").forEach((b) => {
        b.onclick = () => {
          if (!isAlive()) return;
          activeTab = "fields";
          renderTabButtons();
          selectMaster(b.dataset.mgJump);
        };
      });
      panel.querySelectorAll("[data-mg-open]").forEach((b) => {
        b.onclick = () => {
          if (!isAlive()) return;
          openMasterTarget(b.dataset.mgOpen, b.dataset.mgSlug, b.dataset.mgOpen);
        };
      });
      panel.querySelectorAll("[data-mg-qc]").forEach((b) => {
        b.onclick = () => {
          if (!isAlive()) return;
          quickCreateTarget(b.dataset.mgQc, b.dataset.mgTitle);
        };
      });
      resolveEl("mGrp")?.addEventListener("change", (e) => {
        if (!isAlive()) return;
        matrixGroup = e.target.value;
        renderPanel();
      });
      resolveEl("mFlt")?.addEventListener("change", (e) => {
        if (!isAlive()) return;
        matrixFilter = e.target.value;
        renderPanel();
      });
      resolveEl("mExpBtn")?.addEventListener("click", () => {
        if (!isAlive()) return;
        exportDictionary();
      });
      resolveEl("mSelGrp")?.addEventListener("click", () => {
        if (!isAlive()) return;
        allMasters.filter((m) => {
          if (matrixGroup !== "ALL" && m.group !== matrixGroup) return false;
          const nonSelf = (m.parents || []).filter((e) => !e.selfRef);
          if (matrixFilter === "independent") return nonSelf.length === 0;
          if (matrixFilter === "missing") return hasMissingParent(m);
          return true;
        }).forEach((m) => selectedCodes.add(m.code));
        renderPanel();
      });
      resolveEl("mSelData")?.addEventListener("click", () => {
        if (!isAlive()) return;
        selectedCodes.clear();
        allMasters.filter((m) => {
          if (matrixGroup !== "ALL" && m.group !== matrixGroup) return false;
          const nonSelf = (m.parents || []).filter((e) => !e.selfRef);
          if (matrixFilter === "independent" && nonSelf.length !== 0) return false;
          if (matrixFilter === "missing" && !hasMissingParent(m)) return false;
          return Number(liveCounts[m.slug]?.total ?? liveCounts[m.slug]?.active ?? 0) > 0;
        }).forEach((m) => selectedCodes.add(m.code));
        renderPanel();
      });
      resolveEl("mSelAll16")?.addEventListener("click", () => {
        if (!isAlive()) return;
        allMasters.forEach((m) => selectedCodes.add(m.code));
        renderPanel();
      });
      resolveEl("mClrSel")?.addEventListener("click", () => {
        if (!isAlive()) return;
        selectedCodes.clear();
        renderPanel();
      });
      resolveEl("mChkAll")?.addEventListener("change", (e) => {
        if (!isAlive()) return;
        const on = e.target.checked;
        allMasters.filter((m) => matrixGroup === "ALL" || m.group === matrixGroup).forEach((m) => {
          if (on) selectedCodes.add(m.code);
          else selectedCodes.delete(m.code);
        });
        renderPanel();
      });
      panel.querySelectorAll("[data-mg-sel]").forEach((chk) => {
        chk.addEventListener("change", () => {
          if (chk.checked) selectedCodes.add(chk.dataset.mgSel);
          else selectedCodes.delete(chk.dataset.mgSel);
          const clr = resolveEl("mClrSel");
          if (clr) clr.textContent = `Clear Selection (${selectedCodes.size})`;
        });
      });
      resolveEl("mBulkXlsx")?.addEventListener("click", () => runBulkGuideExport("xlsx", resolveEl("mBulkXlsx")));
      resolveEl("mBulkDocx")?.addEventListener("click", () => runBulkGuideExport("docx", resolveEl("mBulkDocx")));
      resolveEl("mBulkPrint")?.addEventListener("click", () => runBulkGuideExport("print", resolveEl("mBulkPrint")));
    }

    async function runBulkGuideExport(fmt, triggerBtn) {
      if (!isAlive()) return;
      const formCodes = selectedCodes.size ? [...selectedCodes] : (matrixGroup === "ALL" ? ["ALL"] : allMasters.filter((m) => m.group === matrixGroup).map((m) => m.code));
      const orig = triggerBtn ? triggerBtn.textContent : "";
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = "Generating…";
      }
      const ac = new AbortController();
      const tid = setTimeout(() => ac.abort(), 60000);
      try {
        const headers = { "Content-Type": "application/json" };
        const cid = activeCid();
        if (cid) headers["x-company-id"] = cid;
        const apiFmt = fmt === "print" ? "json" : fmt;
        const resp = await fetch("/api/master-relationships/bulk-guide-export", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers,
          signal: ac.signal,
          body: JSON.stringify({
            groupNumber: selectedCodes.size ? "ALL" : matrixGroup,
            formCodes,
            format: apiFmt
          })
        });
        if (!resp.ok) {
          const err = await resp.json().catch(() => ({}));
          throw new Error(err.message || err.error || `Export failed (${resp.status})`);
        }
        if (fmt === "print") {
          const payload = await resp.json();
          window.erpPrintBulkGuides?.(payload);
          return;
        }
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `RAJA_ERP_Form_Guides_${selectedCodes.size ? "Selected" : (matrixGroup === "ALL" ? "AllGroups" : `Group_${matrixGroup}`)}.${apiFmt}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      } catch (err) {
        if (!isAbortError(err)) {
          window.erpMasterQuickCreate?.showGlobalError?.(err.message);
        }
      } finally {
        clearTimeout(tid);
        if (triggerBtn && triggerBtn.isConnected) {
          triggerBtn.disabled = false;
          if (orig) triggerBtn.textContent = orig;
        }
      }
    }

    async function exportDictionary() {
      if (!isAlive()) return;
      const btn = resolveEl("exportBtn");
      const orig = btn ? btn.textContent : "";
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Generating .xlsx…";
      }
      const mountedRoot = state.rootEl;
      try {
        const qs = new URLSearchParams({ group: matrixGroup, filter: matrixFilter }).toString();
        await downloadExcel(`/api/master-relationships/guide-export?${qs}`, `RAJA_ERP_Master_Data_Dictionary.xlsx`);
      } catch (err) {
        if (!isAbortError(err)) {
          window.erpMasterQuickCreate?.showGlobalError?.(err.message);
        }
      } finally {
        if (mountedRoot && mountedRoot.isConnected && state.rootEl === mountedRoot && isAlive()) {
          const curBtn = resolveEl("exportBtn");
          if (curBtn) {
            curBtn.disabled = false;
            if (orig) curBtn.textContent = orig;
          }
        }
      }
    }

    async function selectMaster(key) {
      if (!isAlive()) return;
      const m = findMaster(key);
      if (!m) return;

      if (state.guideAbort) {
        try { state.guideAbort.abort(); } catch (_) {}
      }
      const ac = typeof AbortController === "function" ? new AbortController() : null;
      state.guideAbort = ac;
      const seq = ++state.selectSeq;
      const mountedRoot = state.rootEl;

      selectedKey = m.code;
      openGroups.add(m.group);
      activeGuide = buildLocalGuide(baseGraph, m.code);
      isLoadingGuide = true;
      renderRail();
      renderDetail();

      try {
        const data = await apiGet(`/api/master-relationships/guide/${encodeURIComponent(m.code)}`, ac?.signal);
        if (seq !== state.selectSeq || !mountedRoot || !mountedRoot.isConnected || state.rootEl !== mountedRoot || !isAlive()) {
          return;
        }
        activeGuide = data;
        liveCounts[m.slug] = {
          total: data.identity.currentRecordCount || 0,
          active: data.identity.activeCount || 0,
          draft: data.identity.draftCount || 0,
          inactive: data.identity.inactiveCount || 0
        };
      } catch (err) {
        if (isAbortError(err)) return;
        // Keep metadata-driven local guide active if server/DB is temporarily busy
      } finally {
        if (state.guideAbort === ac) state.guideAbort = null;
        if (seq !== state.selectSeq || !mountedRoot || !mountedRoot.isConnected || state.rootEl !== mountedRoot || !isAlive()) {
          return;
        }
        isLoadingGuide = false;
        renderRail();
        renderDetail();
      }
    }

    async function loadGraphCounts() {
      if (!isAlive()) return;
      if (state.graphAbort) {
        try { state.graphAbort.abort(); } catch (_) {}
      }
      const ac = typeof AbortController === "function" ? new AbortController() : null;
      state.graphAbort = ac;
      const seq = ++state.graphSeq;
      const mountedRoot = state.rootEl;

      try {
        const data = await apiGet(`/api/master-relationships/graph`, ac?.signal);
        if (seq !== state.graphSeq || !mountedRoot || !mountedRoot.isConnected || state.rootEl !== mountedRoot || !isAlive()) {
          return;
        }
        (data.masters || []).forEach((m) => {
          liveCounts[m.slug] = m.counts || { total: 0, active: 0, draft: 0, inactive: 0 };
        });
        renderRail();
        if (activeTab === "matrix") renderPanel();
      } catch (err) {
        if (isAbortError(err)) return;
      } finally {
        if (state.graphAbort === ac) state.graphAbort = null;
      }
    }

    // Bind controls (all strictly scoped & null-guarded)
    const railBtn = resolveEl("railBtn");
    if (railBtn) railBtn.onclick = () => { if (isAlive()) state.rootEl.classList.toggle("is-rail-open"); };
    const searchEl = resolveEl("search");
    if (searchEl) searchEl.oninput = (e) => { if (!isAlive()) return; searchQuery = e.target.value; renderRail(); };
    const exportBtn = resolveEl("exportBtn");
    if (exportBtn) exportBtn.onclick = () => exportDictionary();
    const bulkOpenBtn = resolveEl("bulkOpenBtn");
    if (bulkOpenBtn) bulkOpenBtn.onclick = () => {
      if (!isAlive()) return;
      activeTab = "matrix";
      renderTabButtons();
      renderPanel();
    };
    const printBtn = resolveEl("printBtn");
    if (printBtn) printBtn.onclick = () => { if (isAlive()) window.print(); };
    resolveEl("closeBtn")?.addEventListener("click", () => {
      state.destroy();
      if (typeof opts.onClose === "function") opts.onClose();
      else window.erpWindowManager?.close?.("DOC-01");
    });
    state.rootEl.querySelectorAll("[data-mg-tab]").forEach((b) => {
      b.onclick = () => {
        if (!isAlive()) return;
        activeTab = b.dataset.mgTab;
        renderTabButtons();
        renderPanel();
      };
    });

    if (window.erpShortcuts) {
      window.erpShortcuts.register(`DOC-01-${uid}`, state.rootEl, {
        showStrip: true,
        onEscape: () => {
          if (!isAlive()) return false;
          if (searchQuery) {
            searchQuery = "";
            const s = resolveEl("search");
            if (s) s.value = "";
            renderRail();
            return true;
          }
          if (state.rootEl.classList.contains("is-rail-open")) {
            state.rootEl.classList.remove("is-rail-open");
            return true;
          }
          return false;
        },
        items: [
          { combo: "Alt+1", label: "Fields", run: () => { if (!isAlive()) return; activeTab = "fields"; renderTabButtons(); renderPanel(); } },
          { combo: "Alt+2", label: "Connections", run: () => { if (!isAlive()) return; activeTab = "connections"; renderTabButtons(); renderPanel(); } },
          { combo: "Alt+3", label: "How to Fill", run: () => { if (!isAlive()) return; activeTab = "howto"; renderTabButtons(); renderPanel(); } },
          { combo: "Alt+4", label: "Matrix", run: () => { if (!isAlive()) return; activeTab = "matrix"; renderTabButtons(); renderPanel(); } },
          { combo: "Alt+P", label: "Print", run: () => { if (isAlive()) window.print(); } }
        ]
      });
    }

    renderTabButtons();
    selectMaster(selectedKey);
    loadGraphCounts();
    return {
      ok: true,
      selectMaster,
      loadGraphCounts,
      destroy: state.destroy
    };
  }

  function open(codeOrSlug, opts = {}) {
    const wm = window.erpWindowManager;
    if (!wm) {
      console.error("[DOC-01] Window manager unavailable.");
      return false;
    }
    const host = wm.mount("DOC-01", {
      title: "Master Form Guide (DOC-01)",
      tcode: "DOC-01",
      module: "MST",
      fresh: true
    });
    if (!host) return false;
    return renderHub(host, {
      ...opts,
      focusCode: codeOrSlug || opts.focusCode || ""
    });
  }

  function openPlainModal(codeOrSlug, opts = {}) {
    const mode = opts.mode === "relationship" ? "relationship" : "guide";
    const pl = window.erpMasterRelEngine?.buildPlainLanguageGuide?.(codeOrSlug);
    if (!pl) {
      return open(codeOrSlug, { tab: mode === "relationship" ? "connections" : "howto" });
    }
    document.getElementById("mgPlainModal")?.remove();
    const bg = document.createElement("div");
    bg.id = "mgPlainModal";
    bg.className = "ldm4-modal-bg";
    bg.style.zIndex = "320000";
    const jumpHtml = (items, emptyText) =>
      items?.length
        ? items.map((it) => `<button type="button" class="ldm4-doc-jump-btn" data-mg-pjump="${esc(it.code)}" data-mg-pslug="${esc(it.slug || it.code)}">${esc(it.code)} · ${esc(it.title)} ↗</button>`).join("")
        : `<span style="color:#64748b;font-size:12px;">${esc(emptyText)}</span>`;
    bg.innerHTML = `
      <div class="ldm4-modal is-wide" role="dialog" aria-modal="true" style="z-index:320001;">
        <div class="ldm4-modal-head">
          <h4>${mode === "relationship" ? "Relationship" : "Guide"} · ${esc(pl.code)} ${esc(pl.title)}</h4>
          <button type="button" class="ldm4-btn is-xs" data-x="1">×</button>
        </div>
        <div class="ldm4-modal-body">
          <div class="ldm4-doc-list">
            <div class="ldm4-doc-block"><h5>What this screen is for</h5><p>${esc(pl.purpose)}</p></div>
            ${mode === "guide" ? `
              <div class="ldm4-doc-block"><h5>How to do it (Step by Step)</h5><ol class="ldm4-doc-steps">${(pl.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol></div>
              <div class="ldm4-doc-block" style="border-left-color:#16a34a;background:#f0fdf4;"><h5>What happens after saving</h5><p>${esc(pl.afterSave)}</p></div>
            ` : `
              <div class="ldm4-doc-flow">
                <div class="ldm4-doc-flow-box"><h6>Comes from</h6><div class="ldm4-doc-jump-row">${jumpHtml(pl.comesFrom, "No earlier screen needed")}</div></div>
                <div class="ldm4-doc-flow-arrow">→</div>
                <div class="ldm4-doc-flow-box is-cur"><h6>This screen</h6><strong>${esc(pl.code)} · ${esc(pl.title)}</strong></div>
                <div class="ldm4-doc-flow-arrow">→</div>
                <div class="ldm4-doc-flow-box"><h6>Feeds into</h6><div class="ldm4-doc-jump-row">${jumpHtml(pl.feedsInto, "Transactions & Reports")}</div></div>
              </div>
              <div class="ldm4-doc-block" style="border-left-color:#16a34a;background:#f0fdf4;"><h5>What happens after saving</h5><p>${esc(pl.afterSave)}</p></div>
            `}
          </div>
        </div>
        <div class="ldm4-modal-foot" style="justify-content:space-between;">
          <button type="button" class="ldm4-btn" id="mgPlainFullDoc">Open Full Guide (DOC-01) ↗</button>
          <button type="button" class="ldm4-btn is-primary" data-x="1">Got It</button>
        </div>
      </div>
    `;
    bg.addEventListener("click", (e) => {
      if (e.target === bg || e.target.closest("[data-x]")) { bg.remove(); return; }
      const jb = e.target.closest("[data-mg-pjump]");
      if (jb) {
        bg.remove();
        openMasterTarget(jb.dataset.mgPjump, jb.dataset.mgPslug, jb.dataset.mgPjump);
      }
    });
    bg.querySelector("#mgPlainFullDoc")?.addEventListener("click", () => {
      bg.remove();
      open(pl.code, { tab: mode === "relationship" ? "connections" : "howto" });
    });
    document.body.appendChild(bg);
    return true;
  }

  function detectActiveModuleCode() {
    const activeTab = document.querySelector("#erpWinTabs .erp-win-tab.is-active");
    const tabCode = activeTab?.dataset?.tcode || activeTab?.dataset?.winKey || activeTab?.dataset?.code || "";
    const screenEl = document.getElementById("erpActiveScreenCode");
    const screenCode = screenEl?.textContent?.trim() || "";
    const raw = (tabCode || screenCode || "").trim().toUpperCase();
    if (/LDM|LEAD/i.test(raw)) return "LDM-01";
    const m = raw.match(/\b([A-Z]{2,5}-\d{2,3})\b/);
    if (m) return m[1];
    const modHost = document.getElementById("companyModuleContainer");
    if (modHost?.querySelector(".ldm4-shell")) return "LDM-01";
    if (modHost?.querySelector(".vm2-shell")) return "VHC-02";
    if (modHost?.querySelector(".emp-window")) return "EMP-01";
    if (modHost?.querySelector(".dep-window")) return "DEP-01";
    if (modHost?.querySelector(".glm-shell")) return "GL-01";
    if (modHost?.querySelector(".gst-shell")) return "GST-01";
    if (modHost?.querySelector(".txm-shell")) return "TAX-01";
    if (modHost?.querySelector(".otc-shell")) return "QTN-01";
    if (modHost?.querySelector(".enq-shell")) return "ENQ-01";
    return raw || "DOC-01";
  }

  if (typeof document !== "undefined" && !window.__erpWinGuideBound) {
    window.__erpWinGuideBound = true;
    document.addEventListener("click", (ev) => {
      const gBtn = ev.target?.closest?.("#erpWinGuideBtn");
      const rBtn = ev.target?.closest?.("#erpWinRelBtn");
      if (!gBtn && !rBtn) return;
      ev.preventDefault();
      const mode = rBtn ? "relationship" : "guide";
      const code = detectActiveModuleCode();
      const ldmBtn = document.querySelector(`.ldm4-shell ${mode === "relationship" ? "[data-rel]" : "[data-guide]"}`);
      if (code === "LDM-01" && ldmBtn) {
        ldmBtn.click();
        return;
      }
      if (code === "DOC-01" || !code) {
        open("", { tab: mode === "relationship" ? "connections" : "howto" });
        return;
      }
      openPlainModal(code, { mode });
    });
  }

  window.erpMasterGuide = { open, renderHub, openPlainModal, detectActiveModuleCode };
})();
