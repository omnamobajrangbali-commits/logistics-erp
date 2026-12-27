"use strict";
const ExcelJS = require("exceljs");
const relEngine = require("./master-relationship-engine");
const deps = require("./std-masters-deps");
const { BY_SLUG } = require("./std-masters-schema");

function clean(v, max = 200) {
  return String(v ?? "").trim().slice(0, max);
}

/**
 * Fetches active/total/draft/inactive record counts per master in bulk (non-blocking if any table is absent).
 */
async function fetchAllMasterCounts(pool, cid) {
  const counts = {};
  const setCount = (slug, total, active, draft, inactive) => {
    counts[slug] = {
      total: Number(total) || 0,
      active: Number(active) || 0,
      draft: Number(draft) || 0,
      inactive: Number(inactive) || 0
    };
  };

  async function safeAgg(slug, sql, params = [cid]) {
    try {
      const r = await pool.query(sql, params);
      const row = r.rows?.[0] || {};
      setCount(slug, row.total, row.active, row.draft, row.inactive);
    } catch {
      counts[slug] = { total: 0, active: 0, draft: 0, inactive: 0, unavailable: true };
    }
  }

  // 1. Bulk aggregate ALL 194 Standard Masters in ONE fast query
  try {
    const r = await pool.query(
      `SELECT master_slug,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status='ACTIVE')::int AS active,
              COUNT(*) FILTER (WHERE status='DRAFT')::int AS draft,
              COUNT(*) FILTER (WHERE status='INACTIVE')::int AS inactive
       FROM public.erp_std_master_records
       WHERE company_id=$1
       GROUP BY master_slug`,
      [cid]
    );
    for (const row of r.rows || []) {
      setCount(row.master_slug, row.total, row.active, row.draft, row.inactive);
    }
  } catch (err) {
    console.warn("MASTER REL COUNTS [std]:", err?.message || err);
  }

  // 2. Core dedicated tables in parallel
  await Promise.all([
    safeAgg(
      "company",
      `SELECT COUNT(*)::int AS total, COUNT(*)::int AS active, 0::int AS draft, 0::int AS inactive FROM public.company_master`,
      []
    ),
    safeAgg(
      "branch",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE is_active=TRUE)::int AS active,
              0::int AS draft,
              COUNT(*) FILTER (WHERE COALESCE(is_active,FALSE)=FALSE)::int AS inactive
       FROM public.branch_master WHERE company_id=$1`
    ),
    safeAgg(
      "department",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status='ACTIVE')::int AS active,
              COUNT(*) FILTER (WHERE status='DRAFT')::int AS draft,
              COUNT(*) FILTER (WHERE status='INACTIVE')::int AS inactive
       FROM public.erp_department_master WHERE company_id=$1`
    ),
    safeAgg(
      "employee",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(status,'ACTIVE'))='ACTIVE')::int AS active,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(status,''))='DRAFT')::int AS draft,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(status,''))='INACTIVE')::int AS inactive
       FROM public.employees WHERE company_id=$1`
    ),
    safeAgg(
      "gl_account",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(status,'ACTIVE'))='ACTIVE')::int AS active,
              0::int AS draft,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(status,''))='INACTIVE')::int AS inactive
       FROM public.gl_accounts WHERE company_id=$1`
    ),
    safeAgg(
      "gst_rate",
      `SELECT COUNT(*)::int AS total, COUNT(*)::int AS active, 0::int AS draft, 0::int AS inactive
       FROM public.tcm_gst_service_item WHERE company_id=$1`
    ),
    safeAgg(
      "tax_tds_tcs",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE COALESCE(is_active,TRUE)=TRUE)::int AS active,
              0::int AS draft,
              COUNT(*) FILTER (WHERE COALESCE(is_active,TRUE)=FALSE)::int AS inactive
       FROM public.tax_section_master`,
      []
    ),
    safeAgg(
      "tax_classification",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE COALESCE(is_active,TRUE)=TRUE)::int AS active,
              0::int AS draft,
              COUNT(*) FILTER (WHERE COALESCE(is_active,TRUE)=FALSE)::int AS inactive
       FROM public.tcm_gst_service_item WHERE company_id=$1`
    ),
    safeAgg(
      "admin_rbac",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE COALESCE(is_active,TRUE)=TRUE)::int AS active,
              0::int AS draft,
              COUNT(*) FILTER (WHERE COALESCE(is_active,TRUE)=FALSE)::int AS inactive
       FROM public.erp_roles WHERE company_id=$1`
    ),
    safeAgg(
      "party_master",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(party_status,'ACTIVE'))='ACTIVE')::int AS active,
              0::int AS draft,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(party_status,''))='INACTIVE')::int AS inactive
       FROM public.party_master WHERE company_id=$1`
    ),
    safeAgg(
      "lead_source",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(status,'ACTIVE'))='ACTIVE')::int AS active,
              0::int AS draft,
              COUNT(*) FILTER (WHERE UPPER(COALESCE(status,''))='INACTIVE')::int AS inactive
       FROM public.lead_sources WHERE company_id=$1`
    ),
    safeAgg(
      "vehicle",
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE COALESCE(is_active,TRUE)=TRUE)::int AS active,
              0::int AS draft,
              COUNT(*) FILTER (WHERE COALESCE(is_active,TRUE)=FALSE)::int AS inactive
       FROM public.erp_vehicles WHERE company_id=$1`
    )
  ]);

  if (counts.vehicle) counts.vehicle_register = { ...counts.vehicle };
  return counts;
}

async function buildEnrichedGraph(pool, cid) {
  const g = relEngine.buildGraph();
  const counts = pool ? await fetchAllMasterCounts(pool, cid) : {};
  for (const m of g.masters) {
    m.counts = counts[m.slug] || { total: 0, active: 0, draft: 0, inactive: 0 };
  }
  return relEngine.serializeGraph(g);
}

/**
 * Returns unified Parent dependencies + Child dependents for any Master (by code or slug),
 * powered strictly by master-relationship-engine.js + live PostgreSQL record counts.
 */
async function getMasterDependenciesUnified(pool, cid, key) {
  const profile = relEngine.getMasterProfile(key);
  if (!profile) return null;

  const uniqueRawTargets = [...new Set(profile.parents.map((e) => e.targetRaw))];
  const lookupCache = new Map();
  await Promise.all(
    uniqueRawTargets.map(async (t) => {
      if (pool) {
        const res = await deps.fetchLookupResult(pool, cid, t, { activeOnly: false, limit: 1000 });
        lookupCache.set(t, res);
      } else {
        lookupCache.set(t, { records: [], error: null });
      }
    })
  );

  const parents = profile.parents.map((edge) => {
    const entry = lookupCache.get(edge.targetRaw) || { records: [], error: null };
    const recs = entry.records || [];
    const totalCount = recs.length;
    const activeCount = recs.filter((r) => r.status === "ACTIVE").length;
    const draftCount = recs.filter((r) => r.status === "DRAFT").length;
    const inactiveCount = recs.filter((r) => r.status === "INACTIVE").length;
    const usableCount = activeCount + draftCount;
    let status = "CONNECTED";
    let warning = "";
    if (entry.error) {
      status = "LOOKUP_ERROR";
      warning = `Unable to read ${edge.targetTitle}: ${entry.error.message}`;
    } else if (totalCount === 0) {
      status = "EMPTY";
      warning = edge.optionalCycleSafe
        ? `No ${edge.targetTitle} records yet (optional — does not block saving).`
        : `No ${edge.targetTitle} records yet. Create one directly from this form.`;
    } else if (usableCount === 0) {
      status = "INACTIVE_ONLY";
      warning = `All records in ${edge.targetTitle} are Inactive. Activate or create a new record.`;
    }

    return {
      edgeId: edge.id,
      direction: "PARENT",
      fieldKey: edge.fieldKey,
      fieldLabel: edge.fieldLabel,
      multi: edge.cardinality === "M:N",
      cardinality: edge.cardinality,
      required: edge.required,
      selfRef: edge.selfRef,
      optionalCycleSafe: edge.optionalCycleSafe,
      target: edge.targetRaw,
      masterSlug: edge.targetSlug,
      masterCode: edge.targetCode,
      masterTitle: edge.targetTitle,
      masterGroup: edge.targetGroup,
      fkTable: edge.fkTable,
      roleCode: edge.roleCode || null,
      canCreateParent: edge.canCreateParent,
      createMode: edge.createMode,
      totalCount,
      activeCount,
      draftCount,
      inactiveCount,
      status,
      warning,
      lookupError: entry.error ? entry.error.message : null
    };
  });

  const children = profile.children.map((edge) => ({
    edgeId: edge.id,
    direction: "CHILD",
    fieldKey: edge.fieldKey,
    fieldLabel: edge.fieldLabel,
    cardinality: edge.cardinality,
    required: edge.required,
    selfRef: edge.selfRef,
    masterSlug: edge.sourceSlug,
    masterCode: edge.sourceCode,
    masterTitle: edge.sourceTitle,
    masterGroup: edge.sourceGroup,
    fkTable: edge.fkTable
  }));

  return {
    master: {
      slug: profile.master.slug,
      code: profile.master.code,
      title: profile.master.title,
      group: profile.master.group,
      groupName: profile.master.groupName,
      role: profile.master.role,
      isShared: profile.master.isShared,
      sharedGroups: profile.master.sharedGroups,
      fkTable: profile.master.fkTable
    },
    parents,
    children
  };
}

async function sendAuditWorkbook(res, graphData) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";

  const sumWs = wb.addWorksheet("Summary");
  sumWs.columns = [
    { header: "Metric", key: "k", width: 38 },
    { header: "Value", key: "v", width: 22 }
  ];
  sumWs.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sumWs.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  const s = graphData.summary;
  [
    ["Total Master Groups", s.totalGroups],
    ["Unique Implemented Masters", s.totalUniqueMasters],
    ["Standard Master Forms (std-masters-schema.js)", s.actualStdMasters],
    ["Core Dedicated / Shared Masters", s.actualCoreMasters],
    ["Prescribed Target Directory Size", s.prescribedTarget],
    ["Total Master-to-Master Relationships", s.totalRelationships],
    ["Mandatory Relationships", s.mandatoryRelationships],
    ["Optional Relationships", s.optionalRelationships],
    ["Cross-Group Relationships", s.crossGroupRelationships],
    ["Shared Masters (Multi-Dependent / Multi-Group)", s.sharedMasters],
    ["Root Parent Masters", s.rootParents],
    ["Bridge Masters (Parent & Child)", s.bridgeMasters],
    ["Leaf Child Masters", s.leafChildren],
    ["Independent Masters", s.independentMasters]
  ].forEach(([k, v]) => sumWs.addRow({ k, v }));

  const mWs = wb.addWorksheet("All_Masters");
  mWs.columns = [
    { header: "Group #", key: "group", width: 9 },
    { header: "Group Name", key: "groupName", width: 28 },
    { header: "Code", key: "code", width: 13 },
    { header: "Master Name", key: "title", width: 34 },
    { header: "Slug", key: "slug", width: 26 },
    { header: "Storage", key: "storageType", width: 12 },
    { header: "Role", key: "role", width: 13 },
    { header: "Shared?", key: "isShared", width: 10 },
    { header: "Parents", key: "parentMasterCount", width: 10 },
    { header: "Children", key: "dependentMasterCount", width: 10 },
    { header: "Active Recs", key: "active", width: 12 },
    { header: "Total Recs", key: "total", width: 12 },
    { header: "DB Table / FK Target", key: "fkTable", width: 42 }
  ];
  mWs.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  mWs.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  mWs.views = [{ state: "frozen", ySplit: 1 }];
  mWs.autoFilter = { from: "A1", to: "M1" };
  graphData.masters.forEach((m) => {
    mWs.addRow({
      ...m,
      isShared: m.isShared ? "Yes" : "No",
      active: m.counts?.active ?? 0,
      total: m.counts?.total ?? 0
    });
  });

  const eWs = wb.addWorksheet("Relationships");
  eWs.columns = [
    { header: "Edge ID", key: "id", width: 10 },
    { header: "Child Code", key: "sourceCode", width: 13 },
    { header: "Child Master", key: "sourceTitle", width: 32 },
    { header: "Child Group", key: "sourceGroup", width: 11 },
    { header: "Connected Field", key: "fieldLabel", width: 26 },
    { header: "Parent Code", key: "targetCode", width: 13 },
    { header: "Parent Master", key: "targetTitle", width: 32 },
    { header: "Parent Group", key: "targetGroup", width: 11 },
    { header: "Requirement", key: "reqLabel", width: 13 },
    { header: "Cardinality", key: "cardinality", width: 12 },
    { header: "Cross-Group?", key: "cross", width: 13 },
    { header: "Quick-Create?", key: "qc", width: 14 },
    { header: "Target DB FK", key: "fkTable", width: 42 }
  ];
  eWs.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  eWs.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
  eWs.views = [{ state: "frozen", ySplit: 1 }];
  eWs.autoFilter = { from: "A1", to: "M1" };
  graphData.edges.forEach((e) => {
    eWs.addRow({
      ...e,
      reqLabel: e.required ? "Mandatory" : "Optional",
      cross: e.crossGroup ? "Yes" : "No",
      qc: e.canCreateParent ? `Yes (${e.createMode})` : "No"
    });
  });

  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="RAJA_ERP_Master_Relationship_Map.xlsx"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
  const sub = urlPath.replace(/^\/api\/master-relationships\/?/, "").replace(/\/+$/, "");

  const cid = await resolveAuthorizedCompanyId(req, user, session);
  if (!cid) return deny(res, 400, "ACTIVE COMPANY REQUIRED");

  try {
    if (req.method === "GET" && (sub === "graph" || sub === "")) {
      const graph = await buildEnrichedGraph(pool, cid);
      return sendJson(res, 200, { success: true, ...graph });
    }

    if (req.method === "GET" && sub === "dependencies") {
      const sp = new URL(req.url, "http://localhost").searchParams;
      const key = clean(sp.get("slug") || sp.get("code") || sp.get("target"), 80);
      if (!key) return deny(res, 400, "MASTER CODE OR SLUG REQUIRED");
      const data = await getMasterDependenciesUnified(pool, cid, key);
      if (!data) return deny(res, 404, `MASTER "${key}" NOT FOUND IN RELATIONSHIP ENGINE`);
      return sendJson(res, 200, { success: true, ...data });
    }

    if (req.method === "GET" && sub.startsWith("lookup/")) {
      const target = clean(decodeURIComponent(sub.slice("lookup/".length)), 80);
      const sp = new URL(req.url, "http://localhost").searchParams;
      const q = clean(sp.get("q"), 120);
      const activeOnly = sp.get("includeInactive") !== "1";
      const result = await deps.fetchLookupResult(pool, cid, target, { q, activeOnly, limit: 250 });
      const createCapability = relEngine.getCreateCapability(target);
      return sendJson(res, 200, {
        success: !result.error,
        target,
        records: result.records || [],
        error: result.error ? result.error.message : null,
        createCapability
      });
    }

    if (req.method === "GET" && sub.startsWith("schema/")) {
      const rawTarget = clean(decodeURIComponent(sub.slice("schema/".length)), 80);
      const resolved = relEngine.resolveCanonicalTarget(rawTarget);
      const canon = resolved?.canonicalSlug || rawTarget;
      const stdSchema = BY_SLUG[canon] || null;
      const createCapability = relEngine.getCreateCapability(rawTarget);
      return sendJson(res, 200, {
        success: true,
        target: rawTarget,
        canonicalSlug: canon,
        schema: stdSchema,
        createCapability
      });
    }

    if (req.method === "GET" && sub === "export") {
      const graph = await buildEnrichedGraph(pool, cid);
      return await sendAuditWorkbook(res, graph);
    }

    return deny(res, 404, "MASTER RELATIONSHIP ENDPOINT NOT FOUND");
  } catch (err) {
    console.error("MASTER RELATIONSHIP API ERROR:", err);
    return deny(res, 500, "MASTER RELATIONSHIP REQUEST FAILED");
  }
}

module.exports = { handle, buildEnrichedGraph, getMasterDependenciesUnified, fetchAllMasterCounts };
