"use strict";
const ExcelJS = require("exceljs");
const relEngine = require("./master-relationship-engine");
const deps = require("./std-masters-deps");
const { BY_SLUG } = require("./std-masters-schema");
let vehicleV2Schema = null;
try { vehicleV2Schema = require("./vehicle-master-v2-schema"); } catch {}

function clean(v, max = 200) {
  return String(v ?? "").trim().slice(0, max);
}

function safeExcelCell(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "boolean") return v;
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function deriveExcelDataSheet(code) {
  const c = String(code || "MASTER").replace(/[^A-Z0-9]/gi, "_").toUpperCase();
  return `${c}_DATA`.slice(0, 31);
}

function deriveFieldRules(f) {
  const rules = [];
  if (f.req || f.required) rules.push("Mandatory");
  const t = String(f.type || "text").toLowerCase();
  if (t === "number") {
    if (f.min !== undefined) rules.push(`min: ${f.min}`);
    if (f.max !== undefined) rules.push(`max: ${f.max}`);
    if (f.step !== undefined) rules.push(`step: ${f.step}`);
    if (!rules.some((r) => r.startsWith("min:"))) rules.push("Numeric value");
  } else if (t === "date") {
    rules.push("Date format: YYYY-MM-DD");
  } else if (t === "time") {
    rules.push("Time format: HH:MM (24h)");
  } else if (t === "email" || /email/i.test(f.key || "")) {
    rules.push("Valid email format");
  } else if (/phone|mobile|contact_number/i.test(f.key || "")) {
    rules.push("10-digit mobile / phone format");
  } else if (/gstin/i.test(f.key || "")) {
    rules.push("15-char GSTIN pattern");
  } else if (/\bpan\b|_pan/i.test(f.key || "")) {
    rules.push("10-char PAN (AAAAA9999A)");
  } else if (/ifsc/i.test(f.key || "")) {
    rules.push("11-char IFSC code");
  } else if (/pin_?code/i.test(f.key || "")) {
    rules.push("6-digit PIN code");
  } else if (/_code$/i.test(f.key || "")) {
    rules.push("Unique uppercase code (no duplicates)");
  }
  if (f.lookup) rules.push(f.multi ? "Valid active master lookup(s)" : "Valid active master lookup");
  if (Array.isArray(f.options) && f.options.length && !f.lookup) {
    rules.push(t === "select" ? "Must match fixed dropdown option" : "Pick option or enter custom value");
  }
  return rules.length ? rules.join(" · ") : "Free text";
}

function buildFieldsGuide(master, profile, graph) {
  const stdSchema = BY_SLUG[master.slug] || null;
  const usedSheets = new Set();
  const makeLookupMeta = (lookupTarget) => {
    if (!lookupTarget) return null;
    const desc = deps.describeLookupTarget(lookupTarget);
    const resolved = relEngine.resolveCanonicalTarget(lookupTarget);
    const tgtMaster = resolved?.canonicalSlug ? graph.bySlug.get(resolved.canonicalSlug) : null;
    return {
      target: lookupTarget,
      code: tgtMaster?.code || desc.code || "",
      title: tgtMaster?.title || desc.title || lookupTarget,
      slug: tgtMaster?.slug || resolved?.canonicalSlug || lookupTarget,
      fkTable: tgtMaster?.fkTable || desc.fkTable || "",
      excelLookupSheet: deps.safeSheetName(desc.sheetName || `${desc.code || lookupTarget}_LOOKUP`, usedSheets)
    };
  };

  if (stdSchema && Array.isArray(stdSchema.fields)) {
    return stdSchema.fields.map((f, idx) => ({
      order: idx + 1,
      key: f.key,
      label: f.label,
      type: f.type || "text",
      required: Boolean(f.req),
      multi: Boolean(f.multi),
      rules: deriveFieldRules(f),
      defaultVal: f.def !== undefined ? String(f.def) : "",
      sampleVal: f.sample !== undefined ? String(f.sample) : "",
      placeholder: f.placeholder || "",
      options: Array.isArray(f.options) ? f.options : [],
      lookup: f.lookup || null,
      lookupMeta: f.lookup ? makeLookupMeta(f.lookup) : null
    }));
  }

  if (master.slug === "vehicle" && vehicleV2Schema && Array.isArray(vehicleV2Schema.FIELDS)) {
    return vehicleV2Schema.FIELDS.map((f, idx) => ({
      order: idx + 1,
      key: f.key,
      label: f.label,
      type: f.type || "text",
      required: Boolean(f.required || f.req),
      multi: Boolean(f.multi),
      rules: deriveFieldRules(f),
      defaultVal: f.defaultValue !== undefined ? String(f.defaultValue) : "",
      sampleVal: f.sample !== undefined ? String(f.sample) : "",
      placeholder: f.placeholder || "",
      options: Array.isArray(f.options) ? f.options : [],
      lookup: f.lookup || null,
      lookupMeta: f.lookup ? makeLookupMeta(f.lookup) : null
    }));
  }

  // Fallback for other dedicated core masters: derive dynamically from relationship engine edges
  const out = [
    {
      order: 1,
      key: `${master.slug}_code`,
      label: `${master.title.replace(/ Master$/i, "")} Code`,
      type: "text",
      required: true,
      multi: false,
      rules: "Mandatory · Unique master code",
      defaultVal: "",
      sampleVal: `${master.code}-001`,
      placeholder: `e.g. ${master.code}-001`,
      options: [],
      lookup: null,
      lookupMeta: null
    },
    {
      order: 2,
      key: `${master.slug}_name`,
      label: `${master.title.replace(/ Master$/i, "")} Name`,
      type: "text",
      required: true,
      multi: false,
      rules: "Mandatory · Display name",
      defaultVal: "",
      sampleVal: `Sample ${master.title.replace(/ Master$/i, "")}`,
      placeholder: `Enter ${master.title.replace(/ Master$/i, "")} name`,
      options: [],
      lookup: null,
      lookupMeta: null
    }
  ];
  (profile.parents || []).forEach((edge, i) => {
    out.push({
      order: out.length + 1,
      key: edge.fieldKey || `ref_${i + 1}`,
      label: edge.fieldLabel || edge.targetTitle,
      type: edge.cardinality === "M:N" ? "multicombo" : "combo",
      required: Boolean(edge.required),
      multi: edge.cardinality === "M:N",
      rules: deriveFieldRules({ req: edge.required, lookup: edge.targetRaw, multi: edge.cardinality === "M:N" }),
      defaultVal: "",
      sampleVal: "",
      placeholder: `Link to ${edge.targetTitle}`,
      options: [],
      lookup: edge.targetRaw,
      lookupMeta: makeLookupMeta(edge.targetRaw)
    });
  });
  return out;
}

function computeRecommendedFillOrder(graph, targetSlug) {
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];
  const visit = (slug) => {
    if (visited.has(slug) || visiting.has(slug)) return;
    visiting.add(slug);
    const m = graph.bySlug.get(slug);
    if (m) {
      for (const e of (m.parents || [])) {
        if (e.selfRef || e.optionalCycleSafe) continue;
        if (e.targetSlug && e.targetSlug !== slug) visit(e.targetSlug);
      }
    }
    visiting.delete(slug);
    visited.add(slug);
    if (slug !== targetSlug && m) {
      ordered.push({ step: ordered.length + 1, code: m.code, slug: m.slug, title: m.title, group: m.group });
    }
  };
  visit(targetSlug);
  return ordered;
}

async function fetchRelationLinkCounts(pool, cid, masterSlug, masterCode) {
  const incoming = {};
  const outgoing = {};
  if (!pool) return { incoming, outgoing };
  try {
    const r = await pool.query(
      `SELECT source_slug, field_key, COUNT(*)::int AS cnt
       FROM public.erp_master_relations
       WHERE company_id=$1 AND (target_master=$2 OR LOWER(target_master)=LOWER($3))
       GROUP BY source_slug, field_key`,
      [cid, masterSlug, masterCode || masterSlug]
    );
    for (const row of r.rows || []) {
      const k = `${row.source_slug}::${row.field_key}`;
      incoming[k] = (incoming[k] || 0) + Number(row.cnt || 0);
      incoming[row.source_slug] = (incoming[row.source_slug] || 0) + Number(row.cnt || 0);
    }
  } catch {}
  try {
    const r = await pool.query(
      `SELECT field_key, target_master, COUNT(*)::int AS cnt
       FROM public.erp_master_relations
       WHERE company_id=$1 AND source_slug=$2
       GROUP BY field_key, target_master`,
      [cid, masterSlug]
    );
    for (const row of r.rows || []) {
      outgoing[row.field_key] = (outgoing[row.field_key] || 0) + Number(row.cnt || 0);
    }
  } catch {}
  return { incoming, outgoing };
}

async function buildMasterGuideData(pool, cid, targetKey) {
  const graph = relEngine.buildGraph();
  const profile = relEngine.getMasterProfile(targetKey);
  if (!profile) return null;

  const master = profile.master;
  const stdSchema = BY_SLUG[master.slug] || null;
  const [counts, linkCounts] = await Promise.all([
    pool ? fetchAllMasterCounts(pool, cid) : Promise.resolve({}),
    fetchRelationLinkCounts(pool, cid, master.slug, master.code)
  ]);

  const selfCnt = counts[master.slug] || { total: 0, active: 0, draft: 0, inactive: 0 };
  const excelDataSheet = deriveExcelDataSheet(master.code);
  const fields = buildFieldsGuide(master, profile, graph);
  const usedSheets = new Set();

  const upstreamParents = (profile.parents || []).map((edge) => {
    const pc = counts[edge.targetSlug] || { total: 0, active: 0, draft: 0, inactive: 0 };
    const usable = pc.active + pc.draft;
    let status = "READY";
    let warning = "";
    if (pc.total === 0) {
      status = "EMPTY";
      warning = edge.optionalCycleSafe
        ? `No ${edge.targetTitle} records yet (optional — won't block saving).`
        : `No ${edge.targetTitle} records found. Fill this parent before creating records here.`;
    } else if (usable === 0) {
      status = "INACTIVE_ONLY";
      warning = `All records in ${edge.targetTitle} are Inactive. Activate or add one.`;
    }
    const desc = deps.describeLookupTarget(edge.targetRaw);
    return {
      edgeId: edge.id,
      fieldKey: edge.fieldKey,
      fieldLabel: edge.fieldLabel,
      code: edge.targetCode,
      slug: edge.targetSlug,
      targetRaw: edge.targetRaw,
      title: edge.targetTitle,
      group: edge.targetGroup,
      groupName: deps.GROUP_NAMES[edge.targetGroup] || `Group ${edge.targetGroup}`,
      required: Boolean(edge.required),
      cardinality: edge.cardinality,
      selfRef: Boolean(edge.selfRef),
      optionalCycleSafe: Boolean(edge.optionalCycleSafe),
      crossGroup: Boolean(edge.crossGroup),
      fkTable: edge.fkTable,
      canCreateParent: Boolean(edge.canCreateParent),
      createMode: edge.createMode,
      excelLookupSheet: deps.safeSheetName(desc.sheetName || `${edge.targetCode}_LOOKUP`, usedSheets),
      counts: pc,
      linkedRowsCount: linkCounts.outgoing[edge.fieldKey] || 0,
      status,
      warning
    };
  });

  const downstreamChildren = (profile.children || []).map((edge) => {
    const cc = counts[edge.sourceSlug] || { total: 0, active: 0, draft: 0, inactive: 0 };
    const linked = linkCounts.incoming[`${edge.sourceSlug}::${edge.fieldKey}`] || linkCounts.incoming[edge.sourceSlug] || 0;
    return {
      edgeId: edge.id,
      fieldKey: edge.fieldKey,
      fieldLabel: edge.fieldLabel,
      code: edge.sourceCode,
      slug: edge.sourceSlug,
      title: edge.sourceTitle,
      group: edge.sourceGroup,
      groupName: deps.GROUP_NAMES[edge.sourceGroup] || `Group ${edge.sourceGroup}`,
      required: Boolean(edge.required),
      cardinality: edge.cardinality,
      selfRef: Boolean(edge.selfRef),
      crossGroup: Boolean(edge.crossGroup),
      fkTable: edge.fkTable,
      counts: cc,
      linkedRowsCount: linked
    };
  });

  const recommendedOrder = computeRecommendedFillOrder(graph, master.slug);
  const mandatoryFields = fields.filter((f) => f.required);
  const lookupFields = fields.filter((f) => f.lookupMeta);
  const missingParents = upstreamParents.filter((p) => p.status !== "READY" && !p.selfRef && !p.optionalCycleSafe);

  const fillChecklist = [
    {
      step: 1,
      title: "Fill Parent Masters First",
      detail: upstreamParents.length
        ? (missingParents.length
            ? `Pending parent(s): ${missingParents.map((p) => `${p.code} ${p.title}`).join(", ")}. Create active records there before saving.`
            : `All ${upstreamParents.length} parent master(s) already have active/usable records (${upstreamParents.map((p) => p.code).join(", ")}).`)
        : "Independent root master — no prerequisite parent masters needed. You can start directly!"
    },
    {
      step: 2,
      title: "Enter Mandatory (*) Fields",
      detail: mandatoryFields.length
        ? `Required fields (${mandatoryFields.length}): ${mandatoryFields.map((f) => f.label).join(", ")}.`
        : "Complete code, name, and active status fields."
    },
    {
      step: 3,
      title: "Excel Bulk Upload Mapping",
      detail: stdSchema
        ? `Download Template → fill rows starting at Row 2 of sheet "${excelDataSheet}".${lookupFields.length ? ` Use attached dropdown lookup sheets: ${[...new Set(lookupFields.map((f) => f.lookupMeta.excelLookupSheet))].join(", ")}.` : ""}`
        : `Dedicated core form — use the form's own Excel template/export inside ${master.code}.`
    },
    {
      step: 4,
      title: "Use in Downstream Modules",
      detail: downstreamChildren.length
        ? `Active records here automatically appear in dropdowns of: ${downstreamChildren.slice(0, 8).map((c) => `${c.code} ${c.title}`).join(", ")}${downstreamChildren.length > 8 ? ` +${downstreamChildren.length - 8} more` : ""}.`
        : "Currently a leaf/reference master — ready for operational transactions and reporting."
    }
  ];

  const commonErrors = [
    {
      title: "ID-Code Mismatch / Not Found",
      cause: "Excel upload contains a parent name or code that does not exist in the lookup sheet.",
      fix: "Copy exact Code/Name from the attached *_LOOKUP sheet in the downloaded template."
    },
    {
      title: "Inactive Master Reference",
      cause: "Selected parent master record has status INACTIVE.",
      fix: "Pick an ACTIVE parent record, or reactivate it in the parent master first."
    },
    {
      title: "Duplicate Record Code",
      cause: `${stdSchema?.codeField || "Code"} already exists for this company or repeats inside the same Excel file.`,
      fix: "Use a unique code or choose 'Update Existing' during Excel import."
    },
    {
      title: "Missing Mandatory / Format Error",
      cause: "Required (*) field left blank, wrong date format (not YYYY-MM-DD), or invalid number/GSTIN/PAN/email.",
      fix: "Check Tab 01 (Field Criteria) for exact rules and sample values."
    }
  ];

  return {
    identity: {
      code: master.code,
      slug: master.slug,
      title: master.title,
      groupNumber: master.group,
      groupName: master.groupName,
      idLabel: stdSchema?.idLabel || `${master.title.replace(/ Master$/i, "")} ID`,
      codeField: stdSchema?.codeField || `${master.slug}_code`,
      nameField: stdSchema?.nameField || `${master.slug}_name`,
      dbTable: master.fkTable,
      storageType: master.storageType,
      role: master.role,
      isShared: Boolean(master.isShared),
      sharedGroups: master.sharedGroups || [master.group],
      excelDataSheet,
      currentRecordCount: selfCnt.total,
      activeCount: selfCnt.active,
      draftCount: selfCnt.draft,
      inactiveCount: selfCnt.inactive
    },
    fields,
    upstreamParents,
    downstreamChildren,
    recommendedOrder,
    fillChecklist,
    commonErrors
  };
}

async function sendGuideDictionaryWorkbook(res, pool, cid, sp) {
  const filterGroup = clean(sp?.get("group"), 8);
  const filterMode = clean(sp?.get("filter"), 24).toLowerCase() || "all";

  const graph = relEngine.buildGraph();
  const counts = pool ? await fetchAllMasterCounts(pool, cid) : {};
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";

  const styleHeader = (ws, colCount) => {
    const row = ws.getRow(1);
    row.font = { bold: true, color: { argb: "FFFFFFFF" } };
    row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
    row.alignment = { vertical: "middle", horizontal: "left" };
    row.height = 22;
    ws.views = [{ state: "frozen", ySplit: 1 }];
    if (colCount > 0) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: colCount } };
  };

  const filteredMasters = graph.masters.filter((m) => {
    if (filterGroup && filterGroup !== "ALL" && m.group !== filterGroup.padStart(2, "0")) return false;
    const missingParents = (m.parents || []).some((e) => !e.selfRef && !e.optionalCycleSafe && ((counts[e.targetSlug]?.active || 0) + (counts[e.targetSlug]?.draft || 0)) === 0);
    if (filterMode === "independent") return (m.parents || []).filter((e) => !e.selfRef).length === 0;
    if (filterMode === "missing") return missingParents;
    return true;
  });
  const allowedSlugs = new Set(filteredMasters.map((m) => m.slug));

  // Sheet 1: Summary_16_Groups
  const gWs = wb.addWorksheet("Summary_16_Groups");
  gWs.columns = [
    { header: "Group #", key: "num", width: 10 },
    { header: "Group Name", key: "name", width: 32 },
    { header: "Total Forms", key: "total", width: 13 },
    { header: "Standard Forms", key: "std", width: 15 },
    { header: "Core Forms", key: "core", width: 12 },
    { header: "Independent Forms", key: "indep", width: 18 },
    { header: "Missing Parent Warnings", key: "missing", width: 22 },
    { header: "Live Active Records", key: "activeRecs", width: 19 },
    { header: "Total Records", key: "totalRecs", width: 14 }
  ];
  styleHeader(gWs, 9);
  for (const num of Object.keys(deps.GROUP_NAMES).sort()) {
    const members = graph.masters.filter((m) => m.group === num);
    const missingCnt = members.filter((m) => (m.parents || []).some((e) => !e.selfRef && !e.optionalCycleSafe && ((counts[e.targetSlug]?.active || 0) + (counts[e.targetSlug]?.draft || 0)) === 0)).length;
    gWs.addRow({
      num: safeExcelCell(num),
      name: safeExcelCell(deps.GROUP_NAMES[num]),
      total: members.length,
      std: members.filter((m) => m.storageType === "std").length,
      core: members.filter((m) => m.storageType !== "std").length,
      indep: members.filter((m) => (m.parents || []).filter((e) => !e.selfRef).length === 0).length,
      missing: missingCnt,
      activeRecs: members.reduce((s, m) => s + (counts[m.slug]?.active || 0), 0),
      totalRecs: members.reduce((s, m) => s + (counts[m.slug]?.total || 0), 0)
    });
  }

  // Sheet 2: All_218_Forms
  const fWs = wb.addWorksheet("All_218_Forms");
  fWs.columns = [
    { header: "Group #", key: "group", width: 9 },
    { header: "Group Name", key: "groupName", width: 28 },
    { header: "Code", key: "code", width: 13 },
    { header: "Slug", key: "slug", width: 26 },
    { header: "Master Title", key: "title", width: 34 },
    { header: "Storage", key: "storageType", width: 11 },
    { header: "Role", key: "role", width: 13 },
    { header: "Excel Data Sheet", key: "sheet", width: 20 },
    { header: "Field Count", key: "fieldCount", width: 12 },
    { header: "Parents", key: "parentCount", width: 10 },
    { header: "Children", key: "childCount", width: 10 },
    { header: "Missing Parents", key: "missingParents", width: 15 },
    { header: "Active Recs", key: "active", width: 12 },
    { header: "Draft Recs", key: "draft", width: 11 },
    { header: "Inactive Recs", key: "inactive", width: 13 },
    { header: "DB Table / FK", key: "dbTable", width: 42 }
  ];
  styleHeader(fWs, 16);

  // Sheet 3: All_Fields_Criteria
  const fldWs = wb.addWorksheet("All_Fields_Criteria");
  fldWs.columns = [
    { header: "Master Code", key: "code", width: 13 },
    { header: "Master Title", key: "title", width: 30 },
    { header: "Group #", key: "group", width: 9 },
    { header: "#", key: "order", width: 6 },
    { header: "Field Key", key: "key", width: 24 },
    { header: "Label", key: "label", width: 28 },
    { header: "Type", key: "type", width: 13 },
    { header: "Mandatory", key: "req", width: 11 },
    { header: "Validation Rules", key: "rules", width: 38 },
    { header: "Options / Lookup Ref", key: "opts", width: 36 },
    { header: "Default", key: "def", width: 14 },
    { header: "Sample", key: "sample", width: 20 },
    { header: "Excel Lookup Sheet", key: "lkpSheet", width: 24 }
  ];
  styleHeader(fldWs, 13);

  for (const m of filteredMasters) {
    const profile = relEngine.getMasterProfile(m.slug) || { parents: m.parents || [], children: m.children || [] };
    const fields = buildFieldsGuide(m, profile, graph);
    const c = counts[m.slug] || { total: 0, active: 0, draft: 0, inactive: 0 };
    const missingCnt = (m.parents || []).filter((e) => !e.selfRef && !e.optionalCycleSafe && ((counts[e.targetSlug]?.active || 0) + (counts[e.targetSlug]?.draft || 0)) === 0).length;

    fWs.addRow({
      group: safeExcelCell(m.group),
      groupName: safeExcelCell(m.groupName),
      code: safeExcelCell(m.code),
      slug: safeExcelCell(m.slug),
      title: safeExcelCell(m.title),
      storageType: safeExcelCell(m.storageType),
      role: safeExcelCell(m.role),
      sheet: safeExcelCell(deriveExcelDataSheet(m.code)),
      fieldCount: fields.length,
      parentCount: (m.parents || []).length,
      childCount: (m.children || []).length,
      missingParents: missingCnt,
      active: c.active,
      draft: c.draft,
      inactive: c.inactive,
      dbTable: safeExcelCell(m.fkTable)
    });

    for (const fl of fields) {
      fldWs.addRow({
        code: safeExcelCell(m.code),
        title: safeExcelCell(m.title),
        group: safeExcelCell(m.group),
        order: fl.order,
        key: safeExcelCell(fl.key),
        label: safeExcelCell(fl.label),
        type: safeExcelCell(fl.type),
        req: fl.required ? "YES" : "NO",
        rules: safeExcelCell(fl.rules),
        opts: safeExcelCell(fl.lookupMeta ? `FK → ${fl.lookupMeta.code} (${fl.lookupMeta.title})` : (fl.options || []).join(", ")),
        def: safeExcelCell(fl.defaultVal),
        sample: safeExcelCell(fl.sampleVal),
        lkpSheet: safeExcelCell(fl.lookupMeta ? fl.lookupMeta.excelLookupSheet : "")
      });
    }
  }

  // Sheet 4: All_Connections
  const cWs = wb.addWorksheet("All_Connections");
  cWs.columns = [
    { header: "Edge ID", key: "id", width: 10 },
    { header: "Child Code", key: "sourceCode", width: 13 },
    { header: "Child Master", key: "sourceTitle", width: 32 },
    { header: "Child Group", key: "sourceGroup", width: 11 },
    { header: "Field Key", key: "fieldKey", width: 24 },
    { header: "Field Label", key: "fieldLabel", width: 26 },
    { header: "Parent Code", key: "targetCode", width: 13 },
    { header: "Parent Master", key: "targetTitle", width: 32 },
    { header: "Parent Group", key: "targetGroup", width: 11 },
    { header: "Requirement", key: "req", width: 12 },
    { header: "Cardinality", key: "card", width: 12 },
    { header: "Parent Active Recs", key: "pAct", width: 17 },
    { header: "Cross-Group", key: "cross", width: 12 },
    { header: "Target DB FK", key: "fk", width: 42 }
  ];
  styleHeader(cWs, 14);
  for (const e of graph.edges) {
    if (!allowedSlugs.has(e.sourceSlug) && !allowedSlugs.has(e.targetSlug)) continue;
    cWs.addRow({
      id: safeExcelCell(e.id),
      sourceCode: safeExcelCell(e.sourceCode),
      sourceTitle: safeExcelCell(e.sourceTitle),
      sourceGroup: safeExcelCell(e.sourceGroup),
      fieldKey: safeExcelCell(e.fieldKey),
      fieldLabel: safeExcelCell(e.fieldLabel),
      targetCode: safeExcelCell(e.targetCode),
      targetTitle: safeExcelCell(e.targetTitle),
      targetGroup: safeExcelCell(e.targetGroup),
      req: e.required ? "Mandatory" : "Optional",
      card: safeExcelCell(e.cardinality),
      pAct: counts[e.targetSlug]?.active || 0,
      cross: e.crossGroup ? "Yes" : "No",
      fk: safeExcelCell(e.fkTable)
    });
  }

  const buf = await wb.xlsx.writeBuffer();
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="RAJA_ERP_Master_Data_Dictionary.xlsx"`,
    "Content-Length": buf.length,
    "Cache-Control": "no-store"
  });
  res.end(Buffer.from(buf));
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

    if (req.method === "GET" && sub.startsWith("guide/")) {
      const target = clean(decodeURIComponent(sub.slice("guide/".length)), 80);
      if (!target) return deny(res, 400, "MASTER CODE OR SLUG REQUIRED");
      const guide = await buildMasterGuideData(pool, cid, target);
      if (!guide) return deny(res, 404, `MASTER "${target}" NOT FOUND`);
      return sendJson(res, 200, { success: true, ...guide });
    }

    if (req.method === "GET" && sub === "guide-export") {
      const sp = new URL(req.url, "http://localhost").searchParams;
      return await sendGuideDictionaryWorkbook(res, pool, cid, sp);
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

module.exports = { handle, buildEnrichedGraph, getMasterDependenciesUnified, fetchAllMasterCounts, buildMasterGuideData, sendGuideDictionaryWorkbook };
