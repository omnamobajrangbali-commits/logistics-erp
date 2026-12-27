"use strict";
/**
 * EXTERNAL MASTER RELATIONSHIP MAP SCREEN (MRM-01)
 * 100% live interactive diagram powered directly by GET /api/master-relationships/graph
 * (same single-source-of-truth engine as every form's Supporting Master Dependencies panel).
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
    if (!m) return;
    if (m.slug && window.erpStdMasterSchemas?.BY_SLUG?.[m.slug] && window.erpStdMasters?.open) {
      window.erpStdMasters.open(m.slug, { forceSameTab: true });
    } else if (m.code === "DEP-01" && window.erpDepartmentMaster?.open) {
      window.erpDepartmentMaster.open({ forceSameTab: true });
    } else if (m.code === "EMP-01" && window.erpEmployeeMaster?.open) {
      window.erpEmployeeMaster.open({ forceSameTab: true });
    } else if (m.code && window.erpTcodeRouter?.open) {
      window.erpTcodeRouter.open(m.code, { forceSameTab: true });
    }
  }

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
      <section class="mrm-shell" id="${uid}_shell" data-form-code="MRM-01" aria-label="Master Relationship Map">
        <header class="mrm-topbar">
          <div class="mrm-brand">
            <span class="mrm-brand-code">MRM-01</span>
            <span class="mrm-brand-title">MASTER RELATIONSHIP MAP</span>
            <span class="mrm-brand-sub">Live Interconnected Ecosystem across all 16 Master Groups</span>
          </div>
          <div class="mrm-top-actions">
            <button type="button" class="mrm-tbtn" id="${uid}_refreshBtn">↻ Refresh</button>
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
          <div class="mrm-seg" role="tablist" aria-label="Diagram View Mode">
            <button type="button" class="mrm-seg-btn is-active" data-mrm-view="group">Group View</button>
            <button type="button" class="mrm-seg-btn" data-mrm-view="hierarchy">Relationship View</button>
          </div>
          <input type="search" id="${uid}_search" class="mrm-search" placeholder="Search code, master name, or field..." aria-label="Search masters">
          <select id="${uid}_groupFilter" class="mrm-select" aria-label="Filter by group">
            <option value="">All 16 Groups</option>
          </select>
          <select id="${uid}_roleFilter" class="mrm-select" aria-label="Filter by role">
            <option value="">All Roles</option>
            <option value="parent">Root Parents</option>
            <option value="bridge">Bridge Masters</option>
            <option value="child">Leaf Children</option>
            <option value="shared">Shared Masters</option>
            <option value="independent">Independent</option>
          </select>
          <select id="${uid}_linkFilter" class="mrm-select" aria-label="Filter by link type">
            <option value="">All Links</option>
            <option value="mandatory">Mandatory Only</option>
            <option value="optional">Optional Only</option>
          </select>
          <div class="mrm-zoom">
            <button type="button" class="mrm-zbtn" id="${uid}_zoomOut" title="Zoom out">−</button>
            <span class="mrm-zpct" id="${uid}_zoomPct">85%</span>
            <button type="button" class="mrm-zbtn" id="${uid}_zoomIn" title="Zoom in">+</button>
            <button type="button" class="mrm-zbtn" id="${uid}_zoomFit" title="Fit diagram">Fit</button>
            <button type="button" class="mrm-zbtn" id="${uid}_zoomReset" title="Clear selection & reset">Reset</button>
          </div>
        </div>

        <div class="mrm-body">
          <div class="mrm-viewport" id="${uid}_viewport">
            <div class="mrm-stage" id="${uid}_stage">
              <svg class="mrm-edges-svg" id="${uid}_svg"></svg>
              <div id="${uid}_groupsLayer"></div>
              <div id="${uid}_nodesLayer"></div>
            </div>
          </div>

          <aside class="mrm-inspector" id="${uid}_inspector">
            <div class="mrm-insp-head">
              <div class="mrm-insp-kicker" id="${uid}_inspKicker">INSPECTOR</div>
              <h3 class="mrm-insp-title" id="${uid}_inspTitle">Select a Master Node</h3>
              <div class="mrm-insp-badges" id="${uid}_inspBadges"></div>
            </div>
            <div class="mrm-insp-body" id="${uid}_inspBody">
              <div class="mrm-insp-empty">
                Click any Master box in the diagram to highlight its connected Parent and Child Masters, inspect connected fields and cardinality, create missing Parent records, or open the Master Form directly.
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
            <span class="mrm-leg-item"><span class="mrm-leg-line is-opt"></span> Optional (Parent → Child)</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#15803d;"></span> Parent</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#d97706;"></span> Bridge</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#0284c7;"></span> Child</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#7c3aed;"></span> Shared</span>
            <span class="mrm-leg-item"><span class="mrm-leg-dot" style="background:#94a3b8;"></span> Independent</span>
          </div>
          <span id="${uid}_statusNote">Loading live graph from Centralized Relationship Engine…</span>
        </footer>
      </section>
    `;

    let graph = null;
    let groupNamesMap = {};
    let mastersBySlug = new Map();
    let mastersByCode = new Map();
    let viewMode = "group";
    let selectedSlug = "";
    let searchQ = "";
    let groupFilter = "";
    let roleFilter = "";
    let linkFilter = "";
    let stageW = 1800;
    let stageH = 1200;
    let panX = 20;
    let panY = 20;
    let zoom = 0.72;
    let posMap = new Map();

    const applyTransform = () => {
      const stage = $el("stage");
      if (stage) stage.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
      const pct = $el("zoomPct");
      if (pct) pct.textContent = `${Math.round(zoom * 100)}%`;
    };

    const fitDiagram = () => {
      const vp = $el("viewport");
      if (!vp || !stageW || !stageH) return;
      const z = Math.min((vp.clientWidth - 28) / stageW, (vp.clientHeight - 28) / stageH, 1.0);
      zoom = Math.max(0.28, Number(z.toFixed(2)));
      panX = Math.max(12, Math.round((vp.clientWidth - stageW * zoom) / 2));
      panY = 14;
      applyTransform();
    };

    const centerOnNode = (slug) => {
      const pos = posMap.get(slug);
      const vp = $el("viewport");
      if (!pos || !vp) return;
      zoom = Math.max(zoom, 0.85);
      panX = Math.round(vp.clientWidth / 2 - (pos.x + pos.w / 2) * zoom);
      panY = Math.round(vp.clientHeight / 2 - (pos.y + pos.h / 2) * zoom);
      applyTransform();
    };

    function getVisibleMasters() {
      if (!graph) return [];
      const q = searchQ.trim().toLowerCase();
      return graph.masters.filter((m) => {
        if (groupFilter) {
          const inGroup = m.group === groupFilter || (Array.isArray(m.sharedGroups) && m.sharedGroups.includes(groupFilter));
          if (!inGroup) return false;
        }
        if (roleFilter === "shared" && !m.isShared) return false;
        if (roleFilter && roleFilter !== "shared" && m.role !== roleFilter) return false;
        if (!q) return true;
        const hay = `${m.code} ${m.title} ${m.group} ${m.groupName || ""} ${m.slug}`.toLowerCase();
        if (hay.includes(q)) return true;
        // Also match if any connected edge field matches query
        return graph.edges.some(
          (e) =>
            (e.sourceSlug === m.slug || e.targetSlug === m.slug) &&
            `${e.fieldKey} ${e.fieldLabel}`.toLowerCase().includes(q)
        );
      });
    }

    function computeLayout(visMasters) {
      posMap = new Map();
      const groupsLayer = $el("groupsLayer");
      groupsLayer.replaceChildren();
      const NODE_W = 162;
      const NODE_H = 48;
      const GAP_X = 10;
      const GAP_Y = 8;

      if (viewMode === "group") {
        const byGroup = new Map();
        visMasters.forEach((m) => {
          const g = m.group || "01";
          if (!byGroup.has(g)) byGroup.set(g, []);
          byGroup.get(g).push(m);
        });
        const gKeys = [...byGroup.keys()].sort();
        const colsPerRow = gKeys.length <= 2 ? gKeys.length : 4;
        const innerCols = 3;
        const BOX_W = innerCols * NODE_W + (innerCols - 1) * GAP_X + 20;
        const COL_GAP = 34;
        const ROW_GAP = 32;
        const rowHeights = [];
        const rowCount = Math.ceil(gKeys.length / colsPerRow);

        for (let r = 0; r < rowCount; r++) {
          let maxH = 120;
          for (let c = 0; c < colsPerRow; c++) {
            const idx = r * colsPerRow + c;
            if (idx >= gKeys.length) break;
            const list = byGroup.get(gKeys[idx]);
            const rowsInBox = Math.ceil(list.length / innerCols);
            const h = 38 + rowsInBox * (NODE_H + GAP_Y) + 12;
            if (h > maxH) maxH = h;
          }
          rowHeights.push(maxH);
        }

        let curY = 20;
        let maxW = 0;
        for (let r = 0; r < rowCount; r++) {
          let curX = 20;
          for (let c = 0; c < colsPerRow; c++) {
            const idx = r * colsPerRow + c;
            if (idx >= gKeys.length) break;
            const gCode = gKeys[idx];
            const list = byGroup.get(gCode).sort((a, b) => a.code.localeCompare(b.code));
            const boxH = rowHeights[r];

            const gDiv = document.createElement("div");
            gDiv.className = "mrm-group-box";
            gDiv.style.left = `${curX}px`;
            gDiv.style.top = `${curY}px`;
            gDiv.style.width = `${BOX_W}px`;
            gDiv.style.height = `${boxH}px`;
            const gName = groupNamesMap[gCode] || `Group ${gCode}`;
            gDiv.innerHTML = `<div class="mrm-group-box-head"><span>${esc(gCode)} · ${esc(gName)}</span><small>${list.length}</small></div>`;
            groupsLayer.appendChild(gDiv);

            list.forEach((m, i) => {
              const ic = i % innerCols;
              const ir = Math.floor(i / innerCols);
              posMap.set(m.slug, {
                x: curX + 10 + ic * (NODE_W + GAP_X),
                y: curY + 38 + ir * (NODE_H + GAP_Y),
                w: NODE_W,
                h: NODE_H
              });
            });

            curX += BOX_W + COL_GAP;
            if (curX > maxW) maxW = curX;
          }
          curY += rowHeights[r] + ROW_GAP;
        }
        stageW = Math.max(800, maxW);
        stageH = Math.max(500, curY);
      } else {
        // Hierarchy View: 4 directional columns (Root Parents -> Bridge Masters -> Leaf Children -> Independent)
        const lanes = [
          { key: "parent", title: "ROOT PARENTS (Referenced By Others)", color: "#15803d", items: [] },
          { key: "bridge", title: "BRIDGE MASTERS (Have Parents & Children)", color: "#d97706", items: [] },
          { key: "child", title: "LEAF CHILDREN (Depend on Parents)", color: "#0284c7", items: [] },
          { key: "independent", title: "INDEPENDENT MASTERS", color: "#64748b", items: [] }
        ];
        const laneMap = Object.fromEntries(lanes.map((l) => [l.key, l]));
        visMasters.forEach((m) => {
          (laneMap[m.role] || laneMap.independent).items.push(m);
        });
        const laneCols = 2;
        const laneW = laneCols * NODE_W + (laneCols - 1) * GAP_X + 24;
        let curX = 24;
        let maxH = 520;
        lanes.forEach((lane) => {
          lane.items.sort((a, b) => (b.dependentMasterCount || 0) - (a.dependentMasterCount || 0) || a.code.localeCompare(b.code));
          const rowsInLane = Math.max(1, Math.ceil(lane.items.length / laneCols));
          const laneH = 42 + rowsInLane * (NODE_H + GAP_Y) + 16;
          if (laneH + 40 > maxH) maxH = laneH + 40;

          const box = document.createElement("div");
          box.className = "mrm-group-box";
          box.style.left = `${curX}px`;
          box.style.top = "20px";
          box.style.width = `${laneW}px`;
          box.style.height = `${laneH}px`;
          box.style.borderTopColor = lane.color;
          box.innerHTML = `<div class="mrm-group-box-head"><span>${esc(lane.title)}</span><small>${lane.items.length}</small></div>`;
          groupsLayer.appendChild(box);

          lane.items.forEach((m, i) => {
            const ic = i % laneCols;
            const ir = Math.floor(i / laneCols);
            posMap.set(m.slug, {
              x: curX + 12 + ic * (NODE_W + GAP_X),
              y: 62 + ir * (NODE_H + GAP_Y),
              w: NODE_W,
              h: NODE_H
            });
          });
          curX += laneW + 90;
        });
        stageW = curX;
        stageH = maxH;
      }

      const stage = $el("stage");
      stage.style.width = `${stageW}px`;
      stage.style.height = `${stageH}px`;
    }

    function renderEdges() {
      const svg = $el("svg");
      svg.setAttribute("width", String(stageW));
      svg.setAttribute("height", String(stageH));

      const filteredEdges = (graph?.edges || []).filter((e) => {
        if (linkFilter === "mandatory" && !e.required) return false;
        if (linkFilter === "optional" && e.required) return false;
        return posMap.has(e.sourceSlug) && posMap.has(e.targetSlug);
      });

      const paths = filteredEdges.map((e) => {
        const pFrom = posMap.get(e.targetSlug); // Arrow direction: Parent -> Child
        const pTo = posMap.get(e.sourceSlug);
        const x1 = pFrom.x + pFrom.w;
        const y1 = pFrom.y + pFrom.h / 2;
        const x2 = pTo.x;
        const y2 = pTo.y + pTo.h / 2;
        const dx = Math.max(36, Math.abs(x2 - x1) * 0.45);
        const d =
          e.sourceSlug === e.targetSlug
            ? `M ${pTo.x + pTo.w - 14} ${pTo.y} C ${pTo.x + pTo.w + 20} ${pTo.y - 34}, ${pTo.x + pTo.w + 34} ${pTo.y + 18}, ${pTo.x + pTo.w} ${pTo.y + 14}`
            : `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

        let cls = `mrm-edge ${e.required ? "is-mand" : "is-opt"}`;
        let marker = e.required ? `url(#${uid}_arrMand)` : `url(#${uid}_arrOpt)`;
        if (selectedSlug) {
          const isConn = e.sourceSlug === selectedSlug || e.targetSlug === selectedSlug;
          cls += isConn ? " is-hi" : " is-dim";
        } else {
          cls += " is-idle";
        }
        return `<path class="${cls}" d="${d}" marker-end="${marker}"></path>`;
      });

      svg.innerHTML = `
        <defs>
          <marker id="${uid}_arrMand" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0,0 L7,3.5 L0,7 z" fill="#b91c1c"></path>
          </marker>
          <marker id="${uid}_arrOpt" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0,0 L7,3.5 L0,7 z" fill="#0369a1"></path>
          </marker>
        </defs>
        ${paths.join("")}
      `;
    }

    function renderNodes(visMasters) {
      const layer = $el("nodesLayer");
      layer.replaceChildren();
      const connectedSet = new Set();
      if (selectedSlug && graph) {
        connectedSet.add(selectedSlug);
        graph.edges.forEach((e) => {
          if (e.sourceSlug === selectedSlug) connectedSet.add(e.targetSlug);
          if (e.targetSlug === selectedSlug) connectedSet.add(e.sourceSlug);
        });
      }
      const hasSearch = searchQ.trim().length > 0;

      visMasters.forEach((m) => {
        const pos = posMap.get(m.slug);
        if (!pos) return;
        const div = document.createElement("div");
        const roleCls = `role-${m.role || "independent"}`;
        const classes = ["mrm-node", roleCls];
        if (selectedSlug) {
          if (m.slug === selectedSlug) classes.push("is-selected");
          else if (connectedSet.has(m.slug)) classes.push("is-connected");
          else classes.push("is-dim");
        } else if (hasSearch) {
          classes.push("is-match");
        }
        div.className = classes.join(" ");
        div.style.left = `${pos.x}px`;
        div.style.top = `${pos.y}px`;
        div.style.width = `${pos.w}px`;
        div.style.height = `${pos.h}px`;
        div.dataset.slug = m.slug;
        div.title = `${m.code} · ${m.title}\nParents: ${m.parentMasterCount || 0} | Children: ${m.dependentMasterCount || 0}`;
        const active = m.counts?.active ?? 0;
        const total = m.counts?.total ?? 0;
        div.innerHTML = `
          <div class="mrm-node-top">
            <span class="mrm-node-code">${esc(m.code)}</span>
            ${m.isShared ? `<span class="mrm-node-tag">SHARED</span>` : ""}
          </div>
          <div class="mrm-node-title">${esc(m.title)}</div>
          <div class="mrm-node-meta">
            <span>P:${m.parentMasterCount || 0} C:${m.dependentMasterCount || 0}</span>
            <span>${active}/${total}</span>
          </div>
        `;
        div.onclick = (e) => {
          e.stopPropagation();
          selectNode(m.slug, false);
        };
        layer.appendChild(div);
      });
    }

    function renderInspector() {
      const m = selectedSlug ? mastersBySlug.get(selectedSlug) : null;
      const kicker = $el("inspKicker");
      const title = $el("inspTitle");
      const badges = $el("inspBadges");
      const body = $el("inspBody");
      const foot = $el("inspFoot");
      if (!m) {
        kicker.textContent = "INSPECTOR";
        title.textContent = "Select a Master Node";
        badges.innerHTML = "";
        body.innerHTML = `<div class="mrm-insp-empty">Click any Master box in the diagram to highlight its connected Parent and Child Masters, inspect connected fields and cardinality, create missing Parent records, or open the Master Form directly.</div>`;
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
        ? parents.map((e, i) => {
            const pNode = mastersBySlug.get(e.targetSlug);
            const canCreate = Boolean(e.canCreateParent && e.createMode === "modal");
            return `
              <div class="mrm-rel-item ${e.required ? "is-mand" : ""}">
                <div class="mrm-rel-item-head">
                  <strong>${esc(e.targetTitle)}</strong>
                  <span>${e.required ? "Mandatory" : "Optional"}</span>
                </div>
                <div class="mrm-rel-item-meta">${esc(e.targetCode)} · Field: ${esc(e.fieldLabel)} · ${esc(e.cardinality || "N:1")}</div>
                <div class="mrm-rel-item-actions">
                  <button type="button" class="mrm-mini-btn" data-jump-slug="${esc(e.targetSlug)}">Focus Node</button>
                  ${canCreate ? `<button type="button" class="mrm-mini-btn is-create" data-create-parent="${esc(e.targetRaw)}" data-create-ctx="${esc(`${m.title} → ${e.fieldLabel}`)}">+ Create Parent</button>` : ""}
                  ${pNode ? `<button type="button" class="mrm-mini-btn" data-open-slug="${esc(pNode.slug)}">Open →</button>` : ""}
                </div>
              </div>`;
          }).join("")
        : `<div style="font-size:11.5px;color:#64748b;">No Parent dependencies (root / independent).</div>`;

      const childItems = children.length
        ? children.map((e) => {
            const cNode = mastersBySlug.get(e.sourceSlug);
            return `
              <div class="mrm-rel-item ${e.required ? "is-mand" : ""}">
                <div class="mrm-rel-item-head">
                  <strong>${esc(e.sourceTitle)}</strong>
                  <span>${e.required ? "Mandatory" : "Optional"}</span>
                </div>
                <div class="mrm-rel-item-meta">${esc(e.sourceCode)} · Field: ${esc(e.fieldLabel)} · ${esc(e.cardinality || "N:1")}</div>
                <div class="mrm-rel-item-actions">
                  <button type="button" class="mrm-mini-btn" data-jump-slug="${esc(e.sourceSlug)}">Focus Node</button>
                  ${cNode ? `<button type="button" class="mrm-mini-btn" data-open-slug="${esc(cNode.slug)}">Open →</button>` : ""}
                </div>
              </div>`;
          }).join("")
        : `<div style="font-size:11.5px;color:#64748b;">No Child Masters reference this Master yet.</div>`;

      body.innerHTML = `
        <div class="mrm-insp-meta">
          <div><span>Group</span><strong>${esc(m.group)} · ${esc(m.groupName || "")}</strong></div>
          <div><span>DB Key</span><code>${esc(m.fkTable || m.slug)}</code></div>
          <div><span>Storage</span><code>${esc(m.storageType || "std_jsonb")}</code></div>
          <div><span>Counts</span><code>${m.counts?.active ?? 0} act · ${m.counts?.draft ?? 0} drf · ${m.counts?.inactive ?? 0} ina</code></div>
        </div>
        <div class="mrm-insp-sec-title"><span>Parent Dependencies</span><span>${parents.length}</span></div>
        ${parentItems}
        <div class="mrm-insp-sec-title"><span>Child Dependents (Used By)</span><span>${children.length}</span></div>
        ${childItems}
      `;

      body.querySelectorAll("[data-jump-slug]").forEach((btn) => {
        btn.onclick = () => selectNode(btn.dataset.jumpSlug, true);
      });
      body.querySelectorAll("[data-open-slug]").forEach((btn) => {
        btn.onclick = () => openMasterForm(mastersBySlug.get(btn.dataset.openSlug));
      });
      body.querySelectorAll("[data-create-parent]").forEach((btn) => {
        btn.onclick = async () => {
          if (!window.erpMasterQuickCreate?.open) return;
          const created = await window.erpMasterQuickCreate.open(btn.dataset.createParent, {
            parentContext: btn.dataset.createCtx || m.title
          });
          if (created?.id) loadGraph();
        };
      });

      foot.hidden = false;
      $el("inspOpenBtn").onclick = () => openMasterForm(m);
    }

    function selectNode(slug, center) {
      selectedSlug = slug || "";
      const vis = getVisibleMasters();
      renderEdges();
      renderNodes(vis);
      renderInspector();
      if (center && selectedSlug) centerOnNode(selectedSlug);
    }

    function renderAll(doFit = false) {
      if (!graph) return;
      const vis = getVisibleMasters();
      computeLayout(vis);
      renderEdges();
      renderNodes(vis);
      renderInspector();
      $el("statusNote").textContent = `Showing ${vis.length} of ${graph.masters.length} Masters · ${graph.edges.length} live relationships (single source of truth)`;
      if (doFit) fitDiagram();
    }

    function renderKpis() {
      const s = graph?.summary || {};
      const dirTotal = s.totalDirectoryEntries ?? s.directorySlots ?? 218;
      const target = s.prescribedTarget ?? 225;
      const pending = Math.max(0, target - dirTotal);
      const kpis = [
        { val: s.totalGroups ?? 16, lbl: "Master Groups", cls: "" },
        { val: s.totalUniqueMasters ?? s.totalMasters ?? 0, lbl: "Unique Masters", cls: "" },
        { val: `${dirTotal}/${target}`, lbl: pending ? `Directory (${pending} Gap)` : "Directory Slots", cls: "" },
        { val: s.totalRelationships ?? 0, lbl: "Relationships", cls: "" },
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
      $el("statusNote").textContent = "Loading live graph from Centralized Relationship Engine…";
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

        // Populate group filter once
        const gSel = $el("groupFilter");
        if (gSel && gSel.options.length <= 1) {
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
          selectedSlug = mastersByCode.get(opts.focusCode).slug;
          renderAll(false);
          setTimeout(() => centerOnNode(selectedSlug), 30);
        } else {
          renderAll(initial);
        }
      } catch (err) {
        $el("statusNote").textContent = `Error: ${err.message}`;
      }
    }

    // Pan & Zoom interactions
    const vp = $el("viewport");
    let panning = false;
    let startX = 0;
    let startY = 0;
    let origPanX = 0;
    let origPanY = 0;

    vp.addEventListener("mousedown", (e) => {
      if (e.target.closest(".mrm-node")) return;
      panning = true;
      startX = e.clientX;
      startY = e.clientY;
      origPanX = panX;
      origPanY = panY;
      vp.classList.add("is-panning");
    });
    vp.addEventListener("click", (e) => {
      if (!e.target.closest(".mrm-node") && selectedSlug && Math.abs(e.clientX - startX) < 4 && Math.abs(e.clientY - startY) < 4) {
        selectNode("", false);
      }
    });
    const onMouseMove = (e) => {
      if (!panning) return;
      panX = origPanX + (e.clientX - startX);
      panY = origPanY + (e.clientY - startY);
      applyTransform();
    };
    const onMouseUp = () => {
      if (!panning) return;
      panning = false;
      vp.classList.remove("is-panning");
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);

    vp.addEventListener("wheel", (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      zoom = Math.min(2.0, Math.max(0.25, Number((zoom + delta).toFixed(2))));
      applyTransform();
    }, { passive: false });

    // Toolbar controls
    host.querySelectorAll("[data-mrm-view]").forEach((btn) => {
      btn.onclick = () => {
        viewMode = btn.dataset.mrmView;
        host.querySelectorAll("[data-mrm-view]").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderAll(true);
      };
    });
    $el("search").addEventListener("input", (e) => {
      searchQ = e.target.value;
      renderAll(false);
    });
    $el("groupFilter").addEventListener("change", (e) => {
      groupFilter = e.target.value;
      renderAll(true);
    });
    $el("roleFilter").addEventListener("change", (e) => {
      roleFilter = e.target.value;
      renderAll(true);
    });
    $el("linkFilter").addEventListener("change", (e) => {
      linkFilter = e.target.value;
      renderEdges();
    });
    $el("zoomIn").onclick = () => { zoom = Math.min(2.0, Number((zoom + 0.15).toFixed(2))); applyTransform(); };
    $el("zoomOut").onclick = () => { zoom = Math.max(0.25, Number((zoom - 0.15).toFixed(2))); applyTransform(); };
    $el("zoomFit").onclick = fitDiagram;
    $el("zoomReset").onclick = () => {
      selectedSlug = "";
      searchQ = "";
      groupFilter = "";
      roleFilter = "";
      linkFilter = "";
      $el("search").value = "";
      $el("groupFilter").value = "";
      $el("roleFilter").value = "";
      $el("linkFilter").value = "";
      renderAll(true);
    };
    $el("refreshBtn").onclick = () => loadGraph(false);
    $el("exportBtn").onclick = () => downloadExcel().catch((e) => { $el("statusNote").textContent = e.message; });

    const onUpdated = () => {
      const shell = $el("shell");
      if (!shell || !shell.isConnected) {
        window.removeEventListener("erp:master-updated", onUpdated);
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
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
