"use strict";
/**
 * EXTERNAL MASTER RELATIONSHIP MAP SCREEN (MRM-01)
 * Top-to-Bottom Organogram / Hierarchy Tree powered live by
 * GET /api/master-relationships/graph + window.erpMasterRelEngine.
 *
 * Views:
 *   1. Group Organogram (DEFAULT) — Shows ONE Master Group at a time (starting with 01)
 *      in crisp full-size readable vertical tiers with orthogonal SVG connectors.
 *   2. Master Focus (Ego) Organogram — Triggered on clicking ANY box:
 *      PARENTS (Required/Optional) -> [SELECTED MASTER] -> CHILDREN (Used By),
 *      with exact connecting field names printed directly on each card.
 *   3. All 16 Groups (Optional Secondary Tab) — Readable 16-card summary matrix.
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
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opts, headers });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.success === false) {
      throw new Error(d.message || d.error || "Request failed");
    }
    return d;
  }

  async function downloadExcel() {
    const cid = document.documentElement.dataset.activeCompanyId || "";
    const headers = cid ? { "x-company-id": cid } : {};
    const r = await fetch("/api/master-relationships/export", { credentials: "same-origin", headers });
    if (!r.ok) throw new Error("Excel export failed");
    const blob = await r.blob();
    const a = document.createElement("a");
    const u = URL.createObjectURL(blob);
    a.href = u;
    a.download = "RAJA_ERP_Master_Relationship_Audit.xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 2000);
  }

  function openMasterForm(m) {
    const target = m?.code || m?.slug || "";
    if (!target) {
      window.erpMasterQuickCreate?.showGlobalError?.("Cannot open master: missing code or slug.");
      return false;
    }
    if (typeof window.openSupportingMasterTarget === "function") {
      return window.openSupportingMasterTarget(target, { forceSameTab: true });
    }
    window.erpMasterQuickCreate?.showGlobalError?.(`Global opener is unavailable for "${target}".`);
    return false;
  }

  const TIER_LABELS = [
    { title: "Tier 1 · Root Parents", sub: "Create first — referenced by downstream Masters" },
    { title: "Tier 2 · Structural / Mid Masters", sub: "Link to Tier 1 Parents and feed Tier 3" },
    { title: "Tier 3 · Operational / Downstream Masters", sub: "Depend on Tier 1 & Tier 2 Masters" },
    { title: "Tier 4 · Specialized Leaf Masters", sub: "Deepest dependent level in this group" },
    { title: "Tier 5 · Extended Dependents", sub: "Additional downstream dependencies" }
  ];

  function open(opts = {}) {
    const cid = document.documentElement.dataset.activeCompanyId;
    if (!cid || !window.erpWindowManager?.mount) return false;

    const host = window.erpWindowManager.mount("MRM-01", {
      title: "MASTER RELATIONSHIP MAP (MRM-01)",
      tcode: "MRM-01",
      module: "MST",
      fresh: true
    });
    if (!host) return false;

    const uid = `mrm_${Math.random().toString(36).slice(2, 7)}`;
    const $el = (id) => document.getElementById(`${uid}_${id}`);

    host.innerHTML = `
      <section class="mrm-shell" id="${uid}_shell" data-form-code="MRM-01" aria-label="Master Relationship Organogram">
        <header class="mrm-topbar">
          <div class="mrm-brand">
            <span class="mrm-brand-code">MRM-01</span>
            <span class="mrm-brand-title">MASTER RELATIONSHIP ORGANOGRAM</span>
            <span class="mrm-brand-sub">Top-to-Bottom Hierarchy Tree · Same live engine as all 16 Master Groups</span>
          </div>
          <div class="mrm-top-actions">
            <button type="button" class="mrm-tbtn erp-refresh-circle-btn" id="${uid}_refreshBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
            <button type="button" class="mrm-tbtn is-accent" id="${uid}_exportBtn">↓ Export Audit Excel</button>
          </div>
        </header>

        <div class="mrm-kpi-strip" id="${uid}_kpis">
          <div class="mrm-kpi"><span class="mrm-kpi-val">—</span><span class="mrm-kpi-lbl">Master Groups</span></div>
          <div class="mrm-kpi"><span class="mrm-kpi-val">—</span><span class="mrm-kpi-lbl">Unique Masters</span></div>
          <div class="mrm-kpi"><span class="mrm-kpi-val">—</span><span class="mrm-kpi-lbl">Directory / 225</span></div>
          <div class="mrm-kpi"><span class="mrm-kpi-val">—</span><span class="mrm-kpi-lbl">Relationships</span></div>
          <div class="mrm-kpi"><span class="mrm-kpi-val is-mand">—</span><span class="mrm-kpi-lbl">Mandatory Links</span></div>
          <div class="mrm-kpi"><span class="mrm-kpi-val is-opt">—</span><span class="mrm-kpi-lbl">Optional Links</span></div>
          <div class="mrm-kpi"><span class="mrm-kpi-val is-shared">—</span><span class="mrm-kpi-lbl">Shared Masters</span></div>
          <div class="mrm-kpi"><span class="mrm-kpi-val">—</span><span class="mrm-kpi-lbl">Independent</span></div>
        </div>

        <div class="mrm-toolbar">
          <div class="mrm-seg" role="tablist" aria-label="Organogram View Mode">
            <button type="button" class="mrm-seg-btn is-active" data-mrm-mode="group">Group Organogram</button>
            <button type="button" class="mrm-seg-btn" data-mrm-mode="all">Show All 16 Groups</button>
          </div>
          <select id="${uid}_groupSelect" class="mrm-select" aria-label="Select Master Group"></select>
          <button type="button" class="mrm-back-btn" id="${uid}_backToGroupBtn" hidden>← Back to Group Organogram</button>
          <div class="mrm-search-wrap">
            <input type="search" id="${uid}_search" class="mrm-search" autocomplete="off" placeholder="Jump to any Master (code, name, field)..." aria-label="Jump to any Master">
            <div class="mrm-search-dd" id="${uid}_searchDd" hidden></div>
          </div>
          <select id="${uid}_linkFilter" class="mrm-select" style="min-width:140px;max-width:160px;" aria-label="Filter connector lines">
            <option value="">All Connectors</option>
            <option value="mandatory">Mandatory Only</option>
            <option value="optional">Optional Only</option>
          </select>
        </div>

        <div class="mrm-body">
          <div class="mrm-canvas-scroll" id="${uid}_canvas"></div>

          <aside class="mrm-inspector" id="${uid}_inspector">
            <div class="mrm-insp-head">
              <div class="mrm-insp-kicker" id="${uid}_inspKicker">INSPECTOR</div>
              <h3 class="mrm-insp-title" id="${uid}_inspTitle">Select a Master Box</h3>
              <div class="mrm-insp-badges" id="${uid}_inspBadges"></div>
            </div>
            <div class="mrm-insp-body" id="${uid}_inspBody">
              <div class="mrm-insp-empty">
                Click any Master box in the Organogram to open its <strong>3-row Ego Hierarchy</strong>: Parents above, Selected Master in center, and Children below — with exact connecting field names, <strong>+ Create Parent</strong>, and <strong>Open Form</strong>.
              </div>
            </div>
            <div class="mrm-insp-foot" id="${uid}_inspFoot" hidden>
              <button type="button" class="mrm-open-btn" id="${uid}_inspOpenBtn">Open Master Form →</button>
            </div>
          </aside>
        </div>

        <footer class="mrm-legend">
          <div class="mrm-legend-items">
            <span class="mrm-leg-item"><span class="mrm-leg-line"></span> Mandatory (Parent → Child)</span>
            <span class="mrm-leg-item"><span class="mrm-leg-line is-opt"></span> Optional / Cycle-Safe (Parent → Child)</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#15803d;"></span> Tier 1 Root Parent</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#d97706;"></span> Tier 2 Mid Master</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#0284c7;"></span> Tier 3+ Downstream</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#6d28d9;"></span> Shared</span>
          </div>
          <span id="${uid}_statusNote">Loading live Organogram…</span>
        </footer>
      </section>
    `;

    let graph = null;
    let groupNamesMap = {};
    let mastersBySlug = new Map();
    let mastersByCode = new Map();
    let viewMode = "group"; // "group" | "focus" | "all"
    let activeGroup = opts.focusGroup || "01";
    let focusedSlug = "";
    let hoveredSlug = "";
    let linkFilter = "";

    function computeHierarchy(groupCode) {
      if (window.erpMasterRelEngine?.computeGroupHierarchy) {
        return window.erpMasterRelEngine.computeGroupHierarchy(graph, groupCode);
      }
      // Fallback only if engine not yet loaded
      const members = graph.masters.filter((m) => m.group === groupCode || (m.sharedGroups || []).includes(groupCode));
      return { groupCode, members, intraEdges: [], dagEdges: [], tiers: [members] };
    }

    function drawOrthogonalConnectors(stageEl, svgEl, edgesToDraw, highlightSlug = "") {
      if (!stageEl || !svgEl) return;
      const stageRect = stageEl.getBoundingClientRect();
      const w = Math.max(stageEl.scrollWidth, Math.ceil(stageRect.width));
      const h = Math.max(stageEl.scrollHeight, Math.ceil(stageRect.height));
      svgEl.setAttribute("width", String(w));
      svgEl.setAttribute("height", String(h));

      const cardMap = new Map();
      stageEl.querySelectorAll("[data-node-id]").forEach((el) => {
        cardMap.set(el.dataset.nodeId, el);
      });

      const paths = [];
      edgesToDraw.forEach((e, idx) => {
        if (linkFilter === "mandatory" && !e.required) return;
        if (linkFilter === "optional" && e.required) return;
        const fromEl = cardMap.get(e.fromId);
        const toEl = cardMap.get(e.toId);
        if (!fromEl || !toEl) return;

        const r1 = fromEl.getBoundingClientRect();
        const r2 = toEl.getBoundingClientRect();
        const x1 = r1.left - stageRect.left + r1.width / 2;
        const y1 = r1.bottom - stageRect.top;
        const x2 = r2.left - stageRect.left + r2.width / 2;
        const y2 = r2.top - stageRect.top;

        // Slight horizontal lane offset so parallel orthogonal trunks stay cleanly separated
        const laneOffset = ((idx % 5) - 2) * 4;
        const d =
          y2 > y1 + 8
            ? `M ${x1} ${y1} V ${Math.round(y1 + (y2 - y1) / 2 + laneOffset)} H ${x2} V ${y2 - 2}`
            : `M ${x1} ${r1.top - stageRect.top} V ${Math.round(Math.min(r1.top, r2.top) - stageRect.top - 16 - (idx % 4) * 5)} H ${x2} V ${r2.top - stageRect.top}`;

        let cls = `mrm-ortho-edge ${e.required ? "is-mand" : "is-opt"}`;
        if (highlightSlug) {
          const hit = e.sourceSlug === highlightSlug || e.targetSlug === highlightSlug;
          cls += hit ? " is-hi" : " is-dim";
        }
        const marker = e.required ? `url(#${uid}_arrMand)` : `url(#${uid}_arrOpt)`;
        paths.push(`<path class="${cls}" d="${d}" marker-end="${marker}"></path>`);
      });

      svgEl.innerHTML = `
        <defs>
          <marker id="${uid}_arrMand" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#b91c1c"></path>
          </marker>
          <marker id="${uid}_arrOpt" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#0369a1"></path>
          </marker>
        </defs>
        ${paths.join("")}
      `;
    }

    function syncToolbarUi() {
      host.querySelectorAll("[data-mrm-mode]").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.mrmMode === (viewMode === "all" ? "all" : "group"));
      });
      const gSel = $el("groupSelect");
      if (gSel) gSel.value = activeGroup;
      const backBtn = $el("backToGroupBtn");
      if (backBtn) backBtn.hidden = viewMode !== "focus";
    }

    function renderGroupOrganogram() {
      const canvas = $el("canvas");
      const hier = computeHierarchy(activeGroup);
      const gTitle = groupNamesMap[activeGroup] || `Group ${activeGroup}`;
      const mandCnt = hier.intraEdges.filter((e) => e.required).length;
      const optCnt = hier.intraEdges.length - mandCnt;

      const tiersHtml = hier.tiers
        .map((list, tIdx) => {
          const meta = TIER_LABELS[tIdx] || TIER_LABELS[TIER_LABELS.length - 1];
          const cardsHtml = list
            .map((m) => {
              const active = m.counts?.active ?? 0;
              const total = m.counts?.total ?? 0;
              const inGroupFields = hier.intraEdges
                .filter((e) => e.sourceSlug === m.slug)
                .map((e) => e.fieldKey);
              const fieldLine = inGroupFields.length
                ? `<div class="mrm-card-field">Links: <strong>${esc(inGroupFields.slice(0, 3).join(", "))}</strong>${inGroupFields.length > 3 ? ` +${inGroupFields.length - 3}` : ""}</div>`
                : `<div class="mrm-card-field" style="color:#64748b;">Root / Independent in Group ${esc(activeGroup)}</div>`;
              return `
                <button type="button" class="mrm-card tier-${tIdx}" data-node-id="${esc(m.slug)}" data-slug="${esc(m.slug)}" title="Click to open 3-row Ego Organogram for ${esc(m.title)}">
                  <div class="mrm-card-top">
                    <span class="mrm-card-code">${esc(m.code)}</span>
                    ${m.isShared ? `<span class="mrm-card-badge">SHARED</span>` : ""}
                  </div>
                  <div class="mrm-card-title">${esc(m.title)}</div>
                  ${fieldLine}
                  <div class="mrm-card-foot">
                    <span>P:${m.parentMasterCount || 0} · C:${m.dependentMasterCount || 0}</span>
                    <span>${active}/${total} rec</span>
                  </div>
                </button>`;
            })
            .join("");

          return `
            <div class="mrm-tier-band tier-${tIdx}">
              <div class="mrm-tier-head">
                <span>${esc(meta.title)} (${list.length})</span>
                <span class="mrm-tier-sub">${esc(meta.sub)}</span>
              </div>
              <div class="mrm-tier-cards">${cardsHtml}</div>
            </div>`;
        })
        .join("");

      canvas.innerHTML = `
        <div class="mrm-org-banner">
          <div>
            <h2>${esc(activeGroup)} · ${esc(gTitle)} (${hier.members.length} Masters)</h2>
            <p>${hier.intraEdges.length} intra-group hierarchy links (${mandCnt} mandatory · ${optCnt} optional). Click any Master box to open its 3-row Parents → Master → Children Organogram.</p>
          </div>
          <div style="font-family:'Roboto Mono',monospace;font-size:11px;color:#334155;">
            ${hier.tiers.length} Tier${hier.tiers.length === 1 ? "" : "s"} · Full-Size View
          </div>
        </div>
        <div class="mrm-tree-stage" id="${uid}_stage">
          <svg class="mrm-tree-svg" id="${uid}_svg"></svg>
          <div class="mrm-tiers-col">${tiersHtml || `<div class="mrm-empty-tier">No masters found in this group.</div>`}</div>
        </div>
      `;

      const stage = $el("stage");
      const svg = $el("svg");
      const connectorEdges = hier.intraEdges.map((e) => ({
        ...e,
        fromId: e.targetSlug, // Parent (top)
        toId: e.sourceSlug    // Child (bottom)
      }));

      const paintLines = (hiSlug = "") => {
        drawOrthogonalConnectors(stage, svg, connectorEdges, hiSlug);
        stage.querySelectorAll(".mrm-card").forEach((c) => {
          const sl = c.dataset.slug;
          if (!hiSlug) {
            c.classList.remove("is-dim", "is-connected");
            return;
          }
          const isConn =
            sl === hiSlug ||
            connectorEdges.some((e) => (e.sourceSlug === hiSlug && e.targetSlug === sl) || (e.targetSlug === hiSlug && e.sourceSlug === sl));
          c.classList.toggle("is-connected", isConn && sl !== hiSlug);
          c.classList.toggle("is-dim", !isConn);
        });
      };

      canvas.querySelectorAll(".mrm-card[data-slug]").forEach((card) => {
        const sl = card.dataset.slug;
        card.addEventListener("mouseenter", () => {
          hoveredSlug = sl;
          paintLines(sl);
        });
        card.addEventListener("mouseleave", () => {
          hoveredSlug = "";
          paintLines("");
        });
        card.addEventListener("click", () => {
          openFocusOrganogram(sl);
        });
      });

      requestAnimationFrame(() => paintLines(hoveredSlug));
      $el("statusNote").textContent = `Group ${activeGroup} Organogram · ${hier.members.length} Masters across ${hier.tiers.length} readable vertical tiers`;
    }

    function renderFocusOrganogram() {
      const m = mastersBySlug.get(focusedSlug);
      if (!m) {
        viewMode = "group";
        renderActiveView();
        return;
      }
      const canvas = $el("canvas");
      const parents = graph.edges.filter((e) => e.sourceSlug === m.slug);
      const children = graph.edges.filter((e) => e.targetSlug === m.slug && !e.selfRef);
      const selfLoops = graph.edges.filter((e) => e.sourceSlug === m.slug && e.selfRef);

      const parentCardsHtml = parents.length
        ? parents
            .map((e, i) => {
              const pNode = mastersBySlug.get(e.targetSlug);
              const nodeId = `P_${i}_${e.targetSlug}`;
              const canCreate = Boolean(e.canCreateParent && e.createMode === "modal");
              return `
                <div class="mrm-card ${e.required ? "is-mand-card" : "is-opt-card"}" data-node-id="${esc(nodeId)}" data-jump-slug="${esc(e.targetSlug)}" role="button" tabindex="0">
                  <div class="mrm-card-top">
                    <span class="mrm-card-code">${esc(e.targetCode)}</span>
                    <span class="mrm-card-badge ${e.required ? "is-mand" : "is-opt"}">${e.required ? "REQUIRED" : "OPTIONAL"}</span>
                  </div>
                  <div class="mrm-card-title">${esc(e.targetTitle)}</div>
                  <div class="mrm-card-field">Field: <strong>${esc(e.fieldKey)}</strong></div>
                  <div class="mrm-card-foot">
                    <span>Grp ${esc(e.targetGroup)} · ${esc(e.cardinality || "N:1")}</span>
                    <span>${pNode?.counts?.active ?? 0}/${pNode?.counts?.total ?? 0}</span>
                  </div>
                  ${canCreate ? `<div class="mrm-card-actions"><button type="button" class="mrm-mini-btn is-create" data-card-create="${esc(e.targetRaw)}" data-card-ctx="${esc(`${m.title} → ${e.fieldLabel}`)}">+ Create New</button></div>` : ""}
                </div>`;
            })
            .join("")
        : `<div class="mrm-empty-tier">No Parent dependencies — this is a Root / Independent Master.</div>`;

      const childCardsHtml = children.length
        ? children
            .map((e, i) => {
              const cNode = mastersBySlug.get(e.sourceSlug);
              const nodeId = `C_${i}_${e.sourceSlug}`;
              return `
                <div class="mrm-card ${e.required ? "is-mand-card" : "is-opt-card"}" data-node-id="${esc(nodeId)}" data-jump-slug="${esc(e.sourceSlug)}" role="button" tabindex="0">
                  <div class="mrm-card-top">
                    <span class="mrm-card-code">${esc(e.sourceCode)}</span>
                    <span class="mrm-card-badge ${e.required ? "is-mand" : "is-opt"}">${e.required ? "REQUIRED" : "OPTIONAL"}</span>
                  </div>
                  <div class="mrm-card-title">${esc(e.sourceTitle)}</div>
                  <div class="mrm-card-field">Field: <strong>${esc(e.fieldKey)}</strong></div>
                  <div class="mrm-card-foot">
                    <span>Grp ${esc(e.sourceGroup)} · ${esc(e.cardinality || "N:1")}</span>
                    <span>${cNode?.counts?.active ?? 0}/${cNode?.counts?.total ?? 0}</span>
                  </div>
                </div>`;
            })
            .join("")
        : `<div class="mrm-empty-tier">No Child Masters currently reference ${esc(m.title)}.</div>`;

      const selfNote = selfLoops.length
        ? `<div class="mrm-card-field" style="text-align:center;">Self-Link: <strong>${esc(selfLoops.map((x) => x.fieldKey).join(", "))}</strong> (Optional · Cycle-Safe)</div>`
        : "";

      canvas.innerHTML = `
        <div class="mrm-org-banner">
          <div>
            <h2>Ego Organogram · ${esc(m.code)} ${esc(m.title)}</h2>
            <p>Group ${esc(m.group)} · ${esc(m.groupName || "")} — Showing ${parents.length} Parent${parents.length === 1 ? "" : "s"} above and ${children.length} Child Dependent${children.length === 1 ? "" : "s"} below.</p>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="mrm-mini-btn" id="${uid}_egoGroupBtn">View Group ${esc(m.group)} Tree</button>
            <button type="button" class="mrm-mini-btn is-create" id="${uid}_egoOpenFormBtn">Open Master Form →</button>
          </div>
        </div>
        <div class="mrm-tree-stage" id="${uid}_stage">
          <svg class="mrm-tree-svg" id="${uid}_svg"></svg>
          <div class="mrm-tiers-col">
            <div class="mrm-tier-band tier-0">
              <div class="mrm-tier-head">
                <span>▲ Parents · Required / Optional (${parents.length})</span>
                <span class="mrm-tier-sub">Must exist or be created before linking</span>
              </div>
              <div class="mrm-tier-cards">${parentCardsHtml}</div>
            </div>

            <div class="mrm-tier-band is-center-band">
              <div class="mrm-tier-head" style="color:#193247;">
                <span>● Selected Master</span>
                <span class="mrm-tier-sub">${esc(m.fkTable || m.slug)}</span>
              </div>
              <div class="mrm-tier-cards">
                <div class="mrm-card is-focal" data-node-id="CENTER_${esc(m.slug)}">
                  <div class="mrm-card-top">
                    <span class="mrm-card-code">${esc(m.code)}</span>
                    ${m.isShared ? `<span class="mrm-card-badge">SHARED</span>` : `<span class="mrm-card-badge is-opt">${esc((m.role || "").toUpperCase())}</span>`}
                  </div>
                  <div class="mrm-card-title" style="font-size:15px;">${esc(m.title)}</div>
                  ${selfNote}
                  <div class="mrm-card-foot">
                    <span>Parents: ${parents.length} · Children: ${children.length}</span>
                    <span>${m.counts?.active ?? 0}/${m.counts?.total ?? 0} rec</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="mrm-tier-band tier-2">
              <div class="mrm-tier-head">
                <span>▼ Children · Used By (${children.length})</span>
                <span class="mrm-tier-sub">Masters that reference ${esc(m.code)}</span>
              </div>
              <div class="mrm-tier-cards">${childCardsHtml}</div>
            </div>
          </div>
        </div>
      `;

      const centerId = `CENTER_${m.slug}`;
      const egoEdges = [
        ...parents.map((e, i) => ({ ...e, fromId: `P_${i}_${e.targetSlug}`, toId: centerId })),
        ...children.map((e, i) => ({ ...e, fromId: centerId, toId: `C_${i}_${e.sourceSlug}` }))
      ];

      requestAnimationFrame(() => drawOrthogonalConnectors($el("stage"), $el("svg"), egoEdges, ""));

      $el("egoGroupBtn")?.addEventListener("click", () => {
        activeGroup = m.group;
        viewMode = "group";
        renderActiveView();
      });
      $el("egoOpenFormBtn")?.addEventListener("click", () => openMasterForm(m));

      canvas.querySelectorAll("[data-jump-slug]").forEach((card) => {
        card.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-card-create]")) return;
          openFocusOrganogram(card.dataset.jumpSlug);
        });
      });
      canvas.querySelectorAll("[data-card-create]").forEach((btn) => {
        btn.addEventListener("click", async (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (typeof window.openQuickCreateMaster !== "function") {
            console.error("[MRM-01] Global Quick-Create handler unavailable.");
            return;
          }
          const created = await window.openQuickCreateMaster(btn.dataset.cardCreate, {
            parentContext: btn.dataset.cardCtx || m.title
          });
          if (created?.id) loadGraph(false);
        });
      });
      $el("statusNote").textContent = `Ego Organogram · ${m.code} (${parents.length} Parents → Center → ${children.length} Children)`;
    }

    function renderAllGroupsTab() {
      const canvas = $el("canvas");
      const groupKeys = Object.keys(groupNamesMap).sort();
      const cardsHtml = groupKeys
        .map((gCode) => {
          const hier = computeHierarchy(gCode);
          const gName = groupNamesMap[gCode] || `Group ${gCode}`;
          const crossCnt = graph.edges.filter((e) => {
            const sM = mastersBySlug.get(e.sourceSlug);
            const tM = mastersBySlug.get(e.targetSlug);
            return e.crossGroup && (sM?.group === gCode || tM?.group === gCode);
          }).length;
          const roots = (hier.tiers[0] || []).slice(0, 4).map((m) => m.title.replace(/ Master$/i, ""));
          return `
            <div class="mrm-gcard">
              <div class="mrm-gcard-head">
                <div>
                  <span class="mrm-gcard-num">GROUP ${esc(gCode)}</span>
                  <h3 class="mrm-gcard-title">${esc(gName)}</h3>
                </div>
              </div>
              <div class="mrm-gcard-stats">
                <div><strong>${hier.members.length}</strong>Masters</div>
                <div><strong>${hier.intraEdges.length}</strong>Intra Links</div>
                <div><strong>${crossCnt}</strong>Cross-Grp</div>
              </div>
              <div class="mrm-gcard-roots">
                <strong>Tier 1 Roots:</strong> ${esc(roots.join(", "))}${(hier.tiers[0] || []).length > 4 ? "…" : ""}
              </div>
              <button type="button" class="mrm-gcard-btn" data-open-group="${esc(gCode)}">Open Group ${esc(gCode)} Organogram →</button>
            </div>`;
        })
        .join("");

      canvas.innerHTML = `
        <div class="mrm-org-banner">
          <div>
            <h2>All 16 Master Groups Overview (${graph.summary?.totalUniqueMasters ?? 207} Unique Masters · ${graph.summary?.totalRelationships ?? 273} Relationships)</h2>
            <p>Select any Master Group below to view its clean full-size Top-to-Bottom Organogram Hierarchy Tree.</p>
          </div>
        </div>
        <div class="mrm-groups-grid">${cardsHtml}</div>
      `;

      canvas.querySelectorAll("[data-open-group]").forEach((btn) => {
        btn.onclick = () => {
          activeGroup = btn.dataset.openGroup;
          viewMode = "group";
          renderActiveView();
        };
      });
      $el("statusNote").textContent = `Showing all 16 Master Groups (${graph.summary?.totalUniqueMasters ?? 207} unique Masters)`;
    }

    function renderInspector() {
      const m = focusedSlug ? mastersBySlug.get(focusedSlug) : null;
      const kicker = $el("inspKicker");
      const title = $el("inspTitle");
      const badges = $el("inspBadges");
      const body = $el("inspBody");
      const foot = $el("inspFoot");
      if (!m) {
        kicker.textContent = `GROUP ${activeGroup}`;
        title.textContent = groupNamesMap[activeGroup] || "Select a Master Box";
        badges.innerHTML = "";
        body.innerHTML = `<div class="mrm-insp-empty">Click any Master box in the Organogram to open its <strong>3-row Ego Hierarchy</strong>: Parents above, Selected Master in center, and Children below — with exact connecting field names, <strong>+ Create Parent</strong>, and <strong>Open Form</strong>.</div>`;
        foot.hidden = true;
        return;
      }

      const parents = graph.edges.filter((e) => e.sourceSlug === m.slug);
      const children = graph.edges.filter((e) => e.targetSlug === m.slug);
      kicker.textContent = `${m.code} · GROUP ${m.group}`;
      title.textContent = m.title;
      badges.innerHTML = `
        <span class="mrm-badge is-${esc(m.role)}">${esc((m.role || "independent").toUpperCase())}</span>
        ${m.isShared ? `<span class="mrm-badge is-shared">SHARED: ${esc((m.sharedGroups || []).join(", "))}</span>` : ""}
        <span class="mrm-badge">${m.counts?.active ?? 0} Active / ${m.counts?.total ?? 0} Total</span>
      `;

      const parentItems = parents.length
        ? parents
            .map((e) => {
              const pNode = mastersBySlug.get(e.targetSlug);
              const canCreate = Boolean(e.canCreateParent && e.createMode === "modal");
              return `
                <div class="mrm-rel-item ${e.required ? "is-mand" : ""}">
                  <div class="mrm-rel-item-head">
                    <strong>${esc(e.targetTitle)}</strong>
                    <span>${e.required ? "Mandatory" : "Optional"}</span>
                  </div>
                  <div class="mrm-rel-item-meta">${esc(e.targetCode)} · Field: ${esc(e.fieldKey)} · ${esc(e.cardinality || "N:1")}</div>
                  ${e.relationNote ? `<div class="mrm-rel-item-meta" style="color:#0369a1;margin-top:3px;">${esc(e.relationNote)}</div>` : ""}
                  <div class="mrm-rel-item-actions">
                    <button type="button" class="mrm-mini-btn" data-jump-slug="${esc(e.targetSlug)}">Focus Tree</button>
                    ${canCreate ? `<button type="button" class="mrm-mini-btn is-create" data-create-parent="${esc(e.targetRaw)}" data-create-ctx="${esc(`${m.title} → ${e.fieldLabel}`)}">+ Create Parent</button>` : ""}
                    ${pNode ? `<button type="button" class="mrm-mini-btn" data-open-slug="${esc(pNode.slug)}">Open →</button>` : ""}
                  </div>
                </div>`;
            })
            .join("")
        : (m.slug === "pin_code"
            ? `<div style="font-size:11.5px;color:#0f766e;font-weight:600;">Tier 1 · Root — Sole master allowed to fetch/sync online postal data (India Post / GeoNames → PostgreSQL). All child forms &amp; Excel uploads read strictly from DB.</div>`
            : `<div style="font-size:11.5px;color:#64748b;">No Parent dependencies (Root / Independent).</div>`);

      const childItems = children.length
        ? children
            .map((e) => {
              const cNode = mastersBySlug.get(e.sourceSlug);
              return `
                <div class="mrm-rel-item ${e.required ? "is-mand" : ""}">
                  <div class="mrm-rel-item-head">
                    <strong>${esc(e.sourceTitle)}</strong>
                    <span>${e.required ? "Mandatory" : "Optional"}</span>
                  </div>
                  <div class="mrm-rel-item-meta">${esc(e.sourceCode)} · Field: ${esc(e.fieldKey)} · ${esc(e.cardinality || "N:1")}</div>
                  <div class="mrm-rel-item-actions">
                    <button type="button" class="mrm-mini-btn" data-jump-slug="${esc(e.sourceSlug)}">Focus Tree</button>
                    ${cNode ? `<button type="button" class="mrm-mini-btn" data-open-slug="${esc(cNode.slug)}">Open →</button>` : ""}
                  </div>
                </div>`;
            })
            .join("")
        : `<div style="font-size:11.5px;color:#64748b;">No Child Masters reference this Master yet.</div>`;

      body.innerHTML = `
        <div class="mrm-insp-meta">
          <div><span>Group</span><strong>${esc(m.group)} · ${esc(m.groupName || "")}</strong></div>
          <div><span>DB Key</span><code>${esc(m.fkTable || m.slug)}</code></div>
          <div><span>Counts</span><code>${m.counts?.active ?? 0} act · ${m.counts?.draft ?? 0} drf · ${m.counts?.inactive ?? 0} ina</code></div>
        </div>
        <div class="mrm-insp-sec-title"><span>Parent Dependencies</span><span>${parents.length}</span></div>
        ${parentItems}
        <div class="mrm-insp-sec-title"><span>Child Dependents (Used By)</span><span>${children.length}</span></div>
        ${childItems}
      `;

      body.querySelectorAll("[data-jump-slug]").forEach((btn) => {
        btn.onclick = () => openFocusOrganogram(btn.dataset.jumpSlug);
      });
      body.querySelectorAll("[data-open-slug]").forEach((btn) => {
        btn.onclick = () => openMasterForm(mastersBySlug.get(btn.dataset.openSlug));
      });
      body.querySelectorAll("[data-create-parent]").forEach((btn) => {
        btn.onclick = async (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (typeof window.openQuickCreateMaster !== "function") {
            console.error("[MRM-01] Global Quick-Create handler unavailable.");
            return;
          }
          const created = await window.openQuickCreateMaster(btn.dataset.createParent, {
            parentContext: btn.dataset.createCtx || m.title
          });
          if (created?.id) loadGraph(false);
        };
      });

      foot.hidden = false;
      $el("inspOpenBtn").onclick = () => openMasterForm(m);
    }

    function openFocusOrganogram(slug) {
      const m = mastersBySlug.get(slug);
      if (!m) return;
      focusedSlug = m.slug;
      activeGroup = m.group;
      viewMode = "focus";
      renderActiveView();
      $el("canvas").scrollTo({ top: 0, behavior: "auto" });
    }

    function renderActiveView() {
      if (!graph) return;
      syncToolbarUi();
      if (viewMode === "focus") renderFocusOrganogram();
      else if (viewMode === "all") renderAllGroupsTab();
      else renderGroupOrganogram();
      renderInspector();
    }

    function renderKpis() {
      const s = graph?.summary || {};
      const dirTotal = s.totalDirectoryEntries ?? 217;
      const target = s.prescribedTarget ?? 225;
      const pending = Math.max(0, target - dirTotal);
      const kpis = [
        { val: s.totalGroups ?? 16, lbl: "Master Groups", cls: "" },
        { val: s.totalUniqueMasters ?? 207, lbl: "Unique Masters", cls: "" },
        { val: `${dirTotal}/${target}`, lbl: pending ? `Directory (${pending} Gap)` : "Directory Slots", cls: "" },
        { val: s.totalRelationships ?? 273, lbl: "Relationships", cls: "" },
        { val: s.mandatoryRelationships ?? 0, lbl: "Mandatory Links", cls: "is-mand" },
        { val: s.optionalRelationships ?? 0, lbl: "Optional Links", cls: "is-opt" },
        { val: s.sharedMasters ?? 0, lbl: "Shared Masters", cls: "is-shared" },
        { val: s.independentMasters ?? 0, lbl: "Independent", cls: "" }
      ];
      $el("kpis").innerHTML = kpis
        .map((k) => `<div class="mrm-kpi"><span class="mrm-kpi-val ${k.cls}">${esc(k.val)}</span><span class="mrm-kpi-lbl">${esc(k.lbl)}</span></div>`)
        .join("");
    }

    async function loadGraph(initial = false) {
      $el("statusNote").textContent = "Loading live Organogram…";
      try {
        const res = await apiFetch("/api/master-relationships/graph");
        graph = res;
        groupNamesMap = {};
        if (Array.isArray(graph.groups)) {
          graph.groups.forEach((g) => {
            const k = g.num || g.group || g.code || g.id;
            if (k) groupNamesMap[k] = g.name || g.title || `Group ${k}`;
          });
        } else if (graph.groupNames && typeof graph.groupNames === "object") {
          groupNamesMap = { ...graph.groupNames };
        }
        mastersBySlug = new Map(graph.masters.map((m) => [m.slug, m]));
        mastersByCode = new Map(graph.masters.map((m) => [m.code, m]));

        const gSel = $el("groupSelect");
        if (gSel && gSel.options.length === 0) {
          Object.entries(groupNamesMap)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .forEach(([code, name]) => {
              const opt = document.createElement("option");
              opt.value = code;
              opt.textContent = `${code} · ${name}`;
              gSel.appendChild(opt);
            });
        }

        renderKpis();
        if (initial && opts.focusCode && mastersByCode.has(opts.focusCode)) {
          const target = mastersByCode.get(opts.focusCode);
          activeGroup = target.group;
          focusedSlug = target.slug;
          viewMode = "focus";
        }
        renderActiveView();
      } catch (err) {
        $el("statusNote").textContent = `Error: ${err.message}`;
      }
    }

    // Search spotlight dropdown (jump straight to any Master's Ego Organogram)
    const searchInp = $el("search");
    const searchDd = $el("searchDd");
    const renderSearchMatches = () => {
      if (!graph) return;
      const q = searchInp.value.trim().toLowerCase();
      if (!q) {
        searchDd.hidden = true;
        searchDd.replaceChildren();
        return;
      }
      const hits = graph.masters
        .filter((m) => {
          const hay = `${m.code} ${m.title} ${m.group} ${m.groupName || ""} ${m.slug}`.toLowerCase();
          if (hay.includes(q)) return true;
          return graph.edges.some(
            (e) =>
              (e.sourceSlug === m.slug || e.targetSlug === m.slug) &&
              `${e.fieldKey} ${e.fieldLabel}`.toLowerCase().includes(q)
          );
        })
        .slice(0, 14);
      searchDd.replaceChildren();
      if (!hits.length) {
        const empty = document.createElement("div");
        empty.className = "mrm-search-opt";
        empty.textContent = `No masters match "${searchInp.value.trim()}"`;
        searchDd.append(empty);
      } else {
        hits.forEach((m) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "mrm-search-opt";
          btn.innerHTML = `<span><code>${esc(m.code)}</code> ${esc(m.title)}</span><small>Grp ${esc(m.group)}</small>`;
          btn.onmousedown = (e) => e.preventDefault();
          btn.onclick = () => {
            searchDd.hidden = true;
            searchInp.value = "";
            openFocusOrganogram(m.slug);
          };
          searchDd.append(btn);
        });
      }
      searchDd.hidden = false;
    };
    searchInp.addEventListener("input", renderSearchMatches);
    searchInp.addEventListener("focus", renderSearchMatches);
    searchInp.addEventListener("blur", () => setTimeout(() => { searchDd.hidden = true; }, 160));

    // Toolbar controls
    host.querySelectorAll("[data-mrm-mode]").forEach((btn) => {
      btn.onclick = () => {
        viewMode = btn.dataset.mrmMode === "all" ? "all" : "group";
        focusedSlug = "";
        renderActiveView();
      };
    });
    $el("groupSelect").addEventListener("change", (e) => {
      activeGroup = e.target.value;
      focusedSlug = "";
      viewMode = "group";
      renderActiveView();
    });
    $el("backToGroupBtn").onclick = () => {
      focusedSlug = "";
      viewMode = "group";
      renderActiveView();
    };
    $el("linkFilter").addEventListener("change", (e) => {
      linkFilter = e.target.value;
      renderActiveView();
    });
    $el("refreshBtn").onclick = () => window.runWithButtonRefresh($el("refreshBtn"), () => loadGraph(false));
    $el("exportBtn").onclick = () => downloadExcel().catch((e) => { $el("statusNote").textContent = e.message; });

    // Re-draw orthogonal SVG lines on window resize
    const onResize = () => {
      const shell = $el("shell");
      if (!shell || !shell.isConnected) {
        window.removeEventListener("resize", onResize);
        return;
      }
      if (viewMode === "group") renderGroupOrganogram();
      else if (viewMode === "focus") renderFocusOrganogram();
    };
    window.addEventListener("resize", onResize);

    const onUpdated = () => {
      const shell = $el("shell");
      if (!shell || !shell.isConnected) {
        window.removeEventListener("erp:master-updated", onUpdated);
        window.removeEventListener("resize", onResize);
        return;
      }
      loadGraph(false);
    };
    window.addEventListener("erp:master-updated", onUpdated);

    loadGraph(true);
    return true;
  }

  window.erpMasterRelMap = { open };
})();
