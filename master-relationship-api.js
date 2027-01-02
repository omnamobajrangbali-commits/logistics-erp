"use strict";
const ExcelJS = require("exceljs");
const docx = require("docx");
const relEngine = require("./master-relationship-engine");
const deps = require("./std-masters-deps");
const { BY_SLUG } = require("./std-masters-schema");
const excelCache = require("./excel-response-cache");
let vehicleV2Schema = null;
try { vehicleV2Schema = require("./vehicle-master-v2-schema"); } catch {}

async function runInBatches(items, batchSize, worker) {
  const list = Array.isArray(items) ? items : [];
  const size = Math.max(1, Number(batchSize) || 3);
  for (let i = 0; i < list.length; i += size) {
    const slice = list.slice(i, i + size);
    await Promise.all(slice.map((item, idx) => worker(item, i + idx)));
  }
}

function buildExportCacheKey(prefix, cid, groupKey, formCodes, modeOrFormat, dataScope, includeEmpty) {
  const sortedCodes = Array.isArray(formCodes) && formCodes.length
    ? [...new Set(formCodes.map((x) => clean(x, 80).toUpperCase()).filter(Boolean))].sort().join(",")
    : "ALL";
  return [
    prefix,
    String(cid || 0),
    String(groupKey || "ALL").toUpperCase(),
    sortedCodes,
    String(modeOrFormat || "").toLowerCase(),
    String(dataScope || "").toLowerCase(),
    includeEmpty === undefined ? "1" : (includeEmpty ? "1" : "0")
  ].join("|");
}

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

  const isPinRoot = master.slug === "pin_code";
  const usesPinLookup = lookupFields.some((f) => f.lookup === "pin_code" || f.lookupMeta?.slug === "pin_code") ||
    upstreamParents.some((p) => p.slug === "pin_code");

  const pinArchitectureRule = isPinRoot
    ? {
        layer: "Layer 1 · Root (Online Fetch Allowed)",
        code: "PIN-01",
        summary:
          "PIN-01 (Tier 1 · Root) is the SOLE master permitted to fetch/sync online postal data (India Post / GeoNames -> PostgreSQL). All downstream masters read strictly from PostgreSQL PIN-01.",
        excelRule:
          "Create/sync missing 6-digit PIN codes inside PIN-01 or Admin Bulk Seeder. Child Excel templates cap PIN_01_LOOKUP at 25 sample rows — never dump 19,250 rows into child workbooks."
      }
    : usesPinLookup
      ? {
          layer: "Layer 2 · Downstream (PostgreSQL DB-Only)",
          code: master.code,
          summary:
            `${master.code} consumes PIN-01 strictly from PostgreSQL (zero external postal API calls). Select/enter a 6-digit PIN Code to auto-fill City, District, State, GST State Code, Country & Currency.`,
          excelRule:
            "Enter any 6-digit PIN Code in the Excel data sheet (PIN_01_LOOKUP shows 25 sample rows only). On upload, the server batch-links directly against PostgreSQL PIN-01 and auto-fills blank/stale geo fields; missing PINs report \"Add PIN <pin> in PIN-01 first\"."
        }
      : null;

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
    ...(pinArchitectureRule
      ? [
          {
            step: 2,
            title: isPinRoot ? "Two-Layer PIN-01 Rule (Online Sync Root)" : "Two-Layer PIN-01 Rule (DB-Only Child Consumer)",
            detail: pinArchitectureRule.summary
          }
        ]
      : []),
    {
      step: pinArchitectureRule ? 3 : 2,
      title: "Enter Mandatory (*) Fields",
      detail: mandatoryFields.length
        ? `Required fields (${mandatoryFields.length}): ${mandatoryFields.map((f) => f.label).join(", ")}.`
        : "Complete code, name, and active status fields."
    },
    {
      step: pinArchitectureRule ? 4 : 3,
      title: "Excel Bulk Upload Mapping",
      detail: stdSchema
        ? `Download Template → fill rows starting at Row 2 of sheet "${excelDataSheet}".${lookupFields.length ? ` Use attached dropdown lookup sheets: ${[...new Set(lookupFields.map((f) => f.lookupMeta.excelLookupSheet))].join(", ")}.` : ""}${pinArchitectureRule ? ` ${pinArchitectureRule.excelRule}` : ""}`
        : `Dedicated core form — use the form's own Excel template/export inside ${master.code}.`
    },
    {
      step: pinArchitectureRule ? 5 : 4,
      title: "Use in Downstream Modules",
      detail: downstreamChildren.length
        ? `Active records here automatically appear in dropdowns of: ${downstreamChildren.slice(0, 8).map((c) => `${c.code} ${c.title}`).join(", ")}${downstreamChildren.length > 8 ? ` +${downstreamChildren.length - 8} more` : ""}.`
        : "Currently a leaf/reference master — ready for operational transactions and reporting."
    }
  ];

  const commonErrors = [
    ...(pinArchitectureRule
      ? [
          {
            title: "PIN Not Found in PIN-01",
            cause: "Entered 6-digit PIN Code does not yet exist in PostgreSQL PIN-01 (child forms never call external postal APIs).",
            fix: "Add PIN <pin> in PIN-01 first (online fetch/sync runs strictly inside PIN-01 or Admin Bulk Seeder), then retry."
          }
        ]
      : []),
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
      fix: isPinRoot ? "Use the 1-click \"Use Existing PIN\" option in Quick-Create, or update the existing record." : "Use a unique code or choose 'Update Existing' during Excel import."
    },
    {
      title: "Missing Mandatory / Format Error",
      cause: "Required (*) field left blank, wrong date format (not YYYY-MM-DD), or invalid number/GSTIN/PAN/email.",
      fix: "Check Tab 01 (Field Criteria) for exact rules and sample values."
    }
  ];

  const plainLanguage = relEngine.buildPlainLanguageGuide
    ? relEngine.buildPlainLanguageGuide(master.code, graph)
    : null;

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
    plainLanguage,
    pinArchitectureRule,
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

  // Sheet 2: All_Active_Forms
  const fWs = wb.addWorksheet("All_Active_Forms");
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

  // 1. Bulk aggregate ALL Standard Masters in ONE index-friendly GROUP BY query
  try {
    const r = await pool.query(
      `SELECT master_slug, status, COUNT(*)::int AS cnt
       FROM public.erp_std_master_records
       WHERE company_id = $1
       GROUP BY master_slug, status`,
      [cid]
    );
    const bySlug = new Map();
    for (const row of r.rows || []) {
      const slug = row.master_slug;
      const st = String(row.status || "").toUpperCase();
      const cnt = Number(row.cnt) || 0;
      const acc = bySlug.get(slug) || { total: 0, active: 0, draft: 0, inactive: 0 };
      acc.total += cnt;
      if (st === "ACTIVE") acc.active += cnt;
      else if (st === "DRAFT") acc.draft += cnt;
      else if (st === "INACTIVE") acc.inactive += cnt;
      bySlug.set(slug, acc);
    }
    for (const [slug, acc] of bySlug) {
      setCount(slug, acc.total, acc.active, acc.draft, acc.inactive);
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
const dependencyCountCache = new Map();
async function getMasterDependenciesUnified(pool, cid, key) {
  const profile = relEngine.getMasterProfile(key);
  if (!profile) return null;

  const uniqueRawTargets = [...new Set(profile.parents.map((e) => e.targetRaw))];
  const lookupCache = new Map();
  const now = Date.now();
  await Promise.all(uniqueRawTargets.map(async (t) => {
    const cacheKey = `${cid}|${t}`;
    const cached = dependencyCountCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      lookupCache.set(t, cached.value);
      return;
    }
    if (pool) {
      const counts = await deps.fetchLookupStatusCounts(pool, cid, t);
      dependencyCountCache.set(cacheKey, { value: counts, expiresAt: now + 5000 });
      lookupCache.set(t, counts);
    } else {
      lookupCache.set(t, { totalCount: 0, activeCount: 0, draftCount: 0, inactiveCount: 0, error: null });
    }
  }));

  const parents = profile.parents.map((edge) => {
    const entry = lookupCache.get(edge.targetRaw) || { totalCount: 0, activeCount: 0, draftCount: 0, inactiveCount: 0, error: null };
    const totalCount = entry.totalCount || 0;
    const activeCount = entry.activeCount || 0;
    const draftCount = entry.draftCount || 0;
    const inactiveCount = entry.inactiveCount || 0;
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

function colLetter(n) {
  let s = "";
  let num = n;
  while (num > 0) {
    const r = (num - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    num = Math.floor((num - 1) / 26);
  }
  return s || "A";
}

function uniqueSheetName(raw, usedSheets) {
  const base = String(raw || "SHEET")
    .replace(/[\\/*?:\[\]']/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 31) || "SHEET";
  if (!usedSheets.has(base.toLowerCase())) {
    usedSheets.add(base.toLowerCase());
    return base;
  }
  for (let i = 2; i < 999; i++) {
    const suf = `_${i}`;
    const candidate = `${base.slice(0, 31 - suf.length)}${suf}`;
    if (!usedSheets.has(candidate.toLowerCase())) {
      usedSheets.add(candidate.toLowerCase());
      return candidate;
    }
  }
  return `${base.slice(0, 26)}_${Date.now().toString(36).slice(-4)}`;
}

function topologicalSortGroupMasters(members) {
  const bySlug = new Map(members.map((m) => [m.slug, m]));
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];
  const sortedSeed = [...members].sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const visit = (m) => {
    if (!m || visited.has(m.slug) || visiting.has(m.slug)) return;
    visiting.add(m.slug);
    for (const edge of (m.parents || [])) {
      if (edge.selfRef || edge.optionalCycleSafe) continue;
      const parent = bySlug.get(edge.targetSlug);
      if (parent && parent.slug !== m.slug) visit(parent);
    }
    visiting.delete(m.slug);
    visited.add(m.slug);
    ordered.push(m);
  };
  for (const m of sortedSeed) visit(m);
  return ordered;
}

const SENSITIVE_EXPORT_KEY_RE = /password|passwd|secret|token|hash|salt|totp|two_factor|private_key|api_key/i;

function isSafeExportKey(k) {
  return typeof k === "string" && k.length > 0 && !SENSITIVE_EXPORT_KEY_RE.test(k);
}

function formatExportDate(val) {
  if (!val) return "";
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? "" : val.toISOString().slice(0, 19).replace("T", " ");
  const s = String(val);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 19).replace("T", " ");
  return s;
}

async function fetchGroupExistingRecords(pool, cid, selectedMasters) {
  const bySlug = new Map();
  if (!pool) return bySlug;

  const stdSlugs = selectedMasters.filter((m) => m.storageType === "std" && BY_SLUG[m.slug]).map((m) => m.slug);
  if (stdSlugs.length) {
    const nonPinSlugs = stdSlugs.filter((s) => s !== "pin_code");
    const wantsPin = stdSlugs.includes("pin_code");
    try {
      if (nonPinSlugs.length) {
        const r = await pool.query(
          `SELECT master_slug, record_id, record_code, record_name, data AS payload, status, effective_date, evidence_ref, remarks, updated_at
           FROM public.erp_std_master_records
           WHERE company_id = $1 AND master_slug = ANY($2::text[])
           ORDER BY master_slug ASC, record_id ASC
           LIMIT 5000`,
          [cid, nonPinSlugs]
        );
        for (const row of r.rows || []) {
          if (!bySlug.has(row.master_slug)) bySlug.set(row.master_slug, []);
          bySlug.get(row.master_slug).push(row);
        }
      }
      if (wantsPin) {
        const pr = await pool.query(
          `SELECT master_slug, record_id, record_code, record_name, data AS payload, status, effective_date, evidence_ref, remarks, updated_at
           FROM public.erp_std_master_records
           WHERE company_id = $1 AND master_slug = 'pin_code'
           ORDER BY record_code ASC
           LIMIT 50`,
          [cid]
        );
        if (pr.rows?.length) bySlug.set("pin_code", pr.rows);
      }
    } catch (err) {
      console.warn("GROUP EXPORT [std rows]:", err?.message || err);
    }
  }

  const wantsVehicle = selectedMasters.some((m) => m.slug === "vehicle" || m.slug === "vehicle_register");
  if (wantsVehicle) {
    let loaded = false;
    try {
      const r = await pool.query(
        `SELECT * FROM public.erp_vehicle_master_v2 WHERE company_id = $1 ORDER BY vehicle_pk ASC LIMIT 2000`,
        [cid]
      );
      if (r.rows?.length) {
        if (selectedMasters.some((m) => m.slug === "vehicle")) bySlug.set("vehicle", r.rows);
        if (selectedMasters.some((m) => m.slug === "vehicle_register")) bySlug.set("vehicle_register", r.rows);
        loaded = true;
      }
    } catch (err) {
      console.warn("GROUP EXPORT [vehicle_v2 rows]:", err?.message || err);
    }
    if (!loaded) {
      try {
        const r = await pool.query(
          `SELECT * FROM public.erp_vehicles WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`,
          [cid]
        );
        if (r.rows?.length) {
          if (selectedMasters.some((m) => m.slug === "vehicle")) bySlug.set("vehicle", r.rows);
          if (selectedMasters.some((m) => m.slug === "vehicle_register")) bySlug.set("vehicle_register", r.rows);
        }
      } catch (err) {
        console.warn("GROUP EXPORT [erp_vehicles rows]:", err?.message || err);
      }
    }
  }

  // Core dedicated tables (company-scoped parameterized queries)
  const dedicatedQueries = [
    { slug: "company", sql: `SELECT * FROM public.company_master WHERE company_id = $1 ORDER BY 1 ASC LIMIT 500`, scoped: true },
    { slug: "branch", sql: `SELECT * FROM public.branch_master WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true },
    { slug: "department", sql: `SELECT * FROM public.erp_department_master WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true },
    { slug: "employee", sql: `SELECT * FROM public.employees WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true },
    { slug: "gl_account", sql: `SELECT * FROM public.gl_accounts WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true },
    { slug: "gst_rate", sql: `SELECT * FROM public.tcm_gst_service_item WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true },
    { slug: "tax_classification", sql: `SELECT * FROM public.tcm_gst_service_item WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true },
    { slug: "tax_tds_tcs", sql: `SELECT * FROM public.tax_section_master ORDER BY 1 ASC LIMIT 2000`, scoped: false },
    { slug: "admin_rbac", sql: `SELECT * FROM public.erp_roles WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true },
    { slug: "party_master", sql: `SELECT * FROM public.party_master WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true },
    { slug: "lead_source", sql: `SELECT * FROM public.lead_sources WHERE company_id = $1 ORDER BY 1 ASC LIMIT 2000`, scoped: true }
  ];

  const neededDedicated = dedicatedQueries.filter((dq) => !bySlug.has(dq.slug) && selectedMasters.some((m) => m.slug === dq.slug));
  await runInBatches(neededDedicated, 3, async (dq) => {
    try {
      const r = await pool.query(dq.sql, dq.scoped ? [cid] : []);
      if (r.rows?.length) bySlug.set(dq.slug, r.rows);
    } catch (err) {
      console.warn(`GROUP EXPORT [${dq.slug} rows]:`, err?.message || err);
    }
  });

  return bySlug;
}

async function buildGroupExportWorkbook(pool, cid, opts = {}) {
  const rawGroup = String(opts.groupNumber ?? opts.group ?? "").trim();
  const groupNumber = /^\d{1,2}$/.test(rawGroup) ? rawGroup.padStart(2, "0") : "";
  if (!groupNumber || !deps.GROUP_NAMES[groupNumber]) {
    const e = new Error("Invalid groupNumber. Expected 01 through 16.");
    e.statusCode = 400;
    throw e;
  }

  let mode = clean(opts.mode, 24).toLowerCase() || "combined";
  if (mode === "all") mode = "combined";
  if (!["data", "guide", "combined"].includes(mode)) {
    const e = new Error("Invalid mode. Expected data, guide, or combined.");
    e.statusCode = 400;
    throw e;
  }

  const dataScope = clean(opts.dataScope, 24).toLowerCase() || "existing";
  if (!["existing", "blank", "sample"].includes(dataScope)) {
    const e = new Error("Invalid dataScope. Expected existing, blank, or sample.");
    e.statusCode = 400;
    throw e;
  }

  const graph = relEngine.buildGraph();
  const groupMembers = graph.masters.filter((m) => m.group === groupNumber);
  if (!groupMembers.length) {
    const e = new Error(`No masters registered for Group ${groupNumber}.`);
    e.statusCode = 404;
    throw e;
  }

  const requestedList = Array.isArray(opts.formCodes)
    ? opts.formCodes.map((x) => clean(x, 80)).filter(Boolean)
    : [];
  const wantsAll = !requestedList.length || requestedList.some((x) => x.toUpperCase() === "ALL");
  let selectedMembers;
  if (wantsAll) {
    selectedMembers = groupMembers;
  } else {
    const reqSet = new Set(requestedList.map((x) => x.toUpperCase()));
    selectedMembers = groupMembers.filter((m) => reqSet.has(String(m.code || "").toUpperCase()) || reqSet.has(String(m.slug || "").toUpperCase()));
    if (!selectedMembers.length) {
      const e = new Error(`None of the selected formCodes belong to Group ${groupNumber}.`);
      e.statusCode = 400;
      throw e;
    }
  }

  const orderedMasters = topologicalSortGroupMasters(selectedMembers);
  const includeGuide = mode === "guide" || mode === "combined";
  const includeData = mode === "data" || mode === "combined";
  const includeEmpty = opts.includeEmpty === undefined ? true : Boolean(opts.includeEmpty);
  const fileName = `Group_${groupNumber}_${mode}.xlsx`;
  const cacheKey = buildExportCacheKey(
    "grp-xlsx",
    cid,
    groupNumber,
    wantsAll ? ["ALL"] : orderedMasters.map((m) => m.code || m.slug),
    mode,
    dataScope,
    includeEmpty
  );
  const cachedBuf = excelCache.get(cacheKey);
  if (cachedBuf) {
    return {
      buffer: cachedBuf,
      fileName,
      groupNumber,
      mode,
      dataScope,
      sheetNames: [],
      formCount: orderedMasters.length,
      cacheHit: true
    };
  }

  const counts = pool ? await fetchAllMasterCounts(pool, cid) : {};
  const existingBySlug = (includeData && dataScope === "existing")
    ? await fetchGroupExistingRecords(pool, cid, orderedMasters)
    : new Map();

  const wb = new ExcelJS.Workbook();
  wb.creator = "RAJA Logistics ERP";
  wb.created = new Date();
  const usedSheets = new Set();

  const styleHeaderRow = (ws, colCount, argb = "FF193247", height = 24) => {
    const hdr = ws.getRow(1);
    hdr.height = height;
    hdr.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    hdr.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
    hdr.alignment = { vertical: "middle", horizontal: "left" };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    if (colCount > 0) ws.autoFilter = { from: "A1", to: `${colLetter(colCount)}1` };
  };

  // Pre-collect unique lookup targets for data sheets
  const lookupDataMap = new Map();
  const lookupSheetMap = new Map();
  if (includeData) {
    const lookupTargets = new Set();
    for (const m of orderedMasters) {
      const stdSchema = BY_SLUG[m.slug];
      if (stdSchema && Array.isArray(stdSchema.fields)) {
        for (const f of stdSchema.fields) {
          if (f.lookup) lookupTargets.add(f.lookup);
        }
      } else if (m.slug === "vehicle" && vehicleV2Schema && Array.isArray(vehicleV2Schema.FIELDS)) {
        for (const f of vehicleV2Schema.FIELDS) {
          if (f.lookup) lookupTargets.add(f.lookup);
        }
      } else {
        for (const edge of (m.parents || [])) {
          if (edge.targetRaw) lookupTargets.add(edge.targetRaw);
        }
      }
    }
    const targetArr = [...lookupTargets];
    await runInBatches(targetArr, 3, async (target) => {
      try {
        if (!pool) {
          lookupDataMap.set(target, []);
          return;
        }
        const resLkp = await deps.fetchLookupResult(pool, cid, target, {
          activeOnly: false,
          limit: target === "pin_code" ? 50 : 500,
          allowTemplateCap: target === "pin_code"
        });
        const lkpRecs = Array.isArray(resLkp?.records) ? resLkp.records : [];
        lookupDataMap.set(target, target === "pin_code" ? lkpRecs.slice(0, 50) : lkpRecs);
      } catch {
        lookupDataMap.set(target, []);
      }
    });
    // Reserve lookup sheet names after reserving data/guide sheets later? Better reserve consistently:
    // We reserve GROUP_GUIDE first, then GUIDE_*, then *_DATA, then *_LOOKUP so names never collide.
  }

  const makeShortName = (title) => String(title || "")
    .replace(/\bmaster\b/gi, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  const makeMappedSheetName = (prefix, code, title, used) => {
    const cleanCode = String(code || "FORM").replace(/[^A-Za-z0-9-]/g, "_").replace(/_+/g, "_").toUpperCase();
    const shortTitle = makeShortName(title);
    const pfx = prefix ? `${prefix}_` : "";
    const raw = shortTitle ? `${pfx}${cleanCode}_${shortTitle}` : `${pfx}${cleanCode}`;
    return uniqueSheetName(raw, used);
  };

  // Reserve sheet names in logical order: INDEX first, then GUIDE_INDEX/G_*, then mapped data sheets, then *_LOOKUP
  const dataIndexName = includeData ? uniqueSheetName("INDEX", usedSheets) : null;
  const groupGuideName = includeGuide ? uniqueSheetName("GUIDE_INDEX", usedSheets) : null;
  const guideSheetNames = new Map();
  const dataSheetNames = new Map();
  if (includeGuide) {
    for (const m of orderedMasters) {
      guideSheetNames.set(m.slug, makeMappedSheetName("G", m.code, m.title, usedSheets));
    }
  }
  if (includeData) {
    for (const m of orderedMasters) {
      const dbRows = existingBySlug.get(m.slug) || [];
      const shouldCreateSheet = dataScope !== "existing" || includeEmpty || dbRows.length > 0;
      if (shouldCreateSheet) {
        dataSheetNames.set(m.slug, makeMappedSheetName("", m.code, m.title, usedSheets));
      }
    }
    for (const target of lookupDataMap.keys()) {
      const desc = deps.describeLookupTarget(target);
      const rawName = desc.sheetName || `${desc.code || target}_LOOKUP`;
      const sheetName = uniqueSheetName(rawName, usedSheets);
      const isPin = target === "pin_code";
      const recs = isPin ? (lookupDataMap.get(target) || []).slice(0, 25) : (lookupDataMap.get(target) || []);
      lookupSheetMap.set(target, { target, isPin, dataStartRow: isPin ? 3 : 2, sheetName, desc, recs });
    }
  }

  // 0. Clickable INDEX sheet FIRST whenever Data is exported
  if (includeData && dataIndexName) {
    const idxWs = wb.addWorksheet(dataIndexName);
    idxWs.columns = [
      { header: "Sr", key: "sr", width: 7 },
      { header: "Form Code", key: "code", width: 14 },
      { header: "Full Form Name", key: "title", width: 38 },
      { header: "Mapped Sheet Tab", key: "sheet", width: 32 },
      { header: "Record Count", key: "count", width: 15 },
      { header: "Status", key: "status", width: 18 }
    ];
    idxWs.mergeCells("A1:F1");
    const banner = idxWs.getCell("A1");
    banner.value = safeExcelCell(`RAJA LOGISTICS ERP — GROUP ${groupNumber}: ${deps.GROUP_NAMES[groupNumber]} — DATA EXPORT INDEX (${orderedMasters.length} Form${orderedMasters.length === 1 ? "" : "s"})`);
    banner.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    banner.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
    banner.alignment = { vertical: "middle", horizontal: "left" };
    idxWs.getRow(1).height = 28;

    const hRow = idxWs.getRow(2);
    hRow.values = ["Sr", "Form Code", "Full Form Name", "Mapped Sheet Tab", "Record Count", "Status"];
    hRow.height = 24;
    hRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
      cell.alignment = { vertical: "middle", horizontal: "left" };
    });
    idxWs.views = [{ state: "frozen", ySplit: 2 }];
    idxWs.autoFilter = { from: "A2", to: "F2" };

    orderedMasters.forEach((m, idx) => {
      const sheetName = dataSheetNames.get(m.slug) || "";
      const dbRows = existingBySlug.get(m.slug) || [];
      const recCnt = dataScope === "existing" ? dbRows.length : (dataScope === "sample" ? 1 : 0);
      const statusTxt = recCnt > 0 ? "HAS DATA" : "EMPTY";
      const safeTarget = String(sheetName || "").replace(/'/g, "''");
      const r = idxWs.addRow({
        sr: idx + 1,
        code: safeExcelCell(m.code),
        title: safeExcelCell(m.title),
        sheet: sheetName ? { text: sheetName, hyperlink: `#'${safeTarget}'!A1` } : safeExcelCell("Skipped (Empty)"),
        count: recCnt,
        status: safeExcelCell(statusTxt)
      });
      const linkCell = r.getCell("sheet");
      if (sheetName) {
        linkCell.font = { color: { argb: "FF0369A1" }, underline: true, bold: true };
      } else {
        linkCell.font = { color: { argb: "FF64748B" }, italic: true };
      }
      const stCell = r.getCell("status");
      if (recCnt > 0) {
        stCell.font = { bold: true, color: { argb: "FF166534" } };
        stCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCFCE7" } };
      } else if (sheetName) {
        stCell.font = { bold: true, color: { argb: "FF92400E" } };
        stCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
      } else {
        stCell.font = { bold: true, color: { argb: "FF64748B" } };
        stCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      }
    });
  }

  // 1. GUIDE_INDEX summary sheet (with mapped upstream/downstream codes + clickable tabs)
  if (includeGuide && groupGuideName) {
    const gWs = wb.addWorksheet(groupGuideName);
    gWs.columns = [
      { header: "Fill Order", key: "order", width: 11 },
      { header: "Group #", key: "group", width: 9 },
      { header: "Form Code", key: "code", width: 13 },
      { header: "Full Form Name", key: "title", width: 34 },
      { header: "Mapped Guide Tab", key: "guideSheet", width: 28 },
      { header: "Field Count", key: "fieldCount", width: 12 },
      { header: "Upstream Parents", key: "parents", width: 34 },
      { header: "Downstream Children", key: "children", width: 34 },
      { header: "Live Total", key: "total", width: 11 },
      { header: "Active", key: "active", width: 10 },
      { header: "Status", key: "status", width: 18 },
      { header: "Missing Parent(s)", key: "missing", width: 30 },
      { header: "Data Sheet", key: "dataSheet", width: 24 }
    ];
    styleHeaderRow(gWs, 13, "FF0F172A", 25);

    orderedMasters.forEach((m, idx) => {
      const profile = relEngine.getMasterProfile(m.slug) || { parents: m.parents || [], children: m.children || [] };
      const fields = buildFieldsGuide(m, profile, graph);
      const c = counts[m.slug] || { total: 0, active: 0, draft: 0, inactive: 0 };
      const missingParents = (profile.parents || []).filter((e) => {
        if (e.selfRef || e.optionalCycleSafe) return false;
        const pc = counts[e.targetSlug] || { active: 0, draft: 0 };
        return (pc.active + pc.draft) === 0;
      });
      const parentsTxt = (profile.parents || []).map((p) => `${p.targetCode} ${p.targetTitle}`).join(" · ") || "None (Root)";
      const childrenTxt = (profile.children || []).slice(0, 10).map((ch) => `${ch.sourceCode} ${ch.sourceTitle}`).join(" · ") || "None";
      const statusTxt = missingParents.length ? "Missing Parent" : "Ready";
      const gTab = guideSheetNames.get(m.slug);
      const row = gWs.addRow({
        order: idx + 1,
        group: safeExcelCell(groupNumber),
        code: safeExcelCell(m.code),
        title: safeExcelCell(m.title),
        guideSheet: gTab ? { text: gTab, hyperlink: `#'${String(gTab).replace(/'/g, "''")}'!A1` } : "",
        fieldCount: fields.length,
        parents: safeExcelCell(parentsTxt),
        children: safeExcelCell(childrenTxt),
        total: c.total,
        active: c.active,
        status: safeExcelCell(statusTxt),
        missing: safeExcelCell(missingParents.map((p) => `${p.targetCode} ${p.targetTitle}`).join(", ") || "—"),
        dataSheet: dataSheetNames.get(m.slug)
          ? { text: dataSheetNames.get(m.slug), hyperlink: `#'${String(dataSheetNames.get(m.slug)).replace(/'/g, "''")}'!A1` }
          : safeExcelCell(deriveExcelDataSheet(m.code))
      });
      if (gTab) {
        row.getCell("guideSheet").font = { color: { argb: "FF0369A1" }, underline: true, bold: true };
      }
      if (dataSheetNames.get(m.slug)) {
        row.getCell("dataSheet").font = { color: { argb: "FF047857" }, underline: true, bold: true };
      }
      const stCell = row.getCell("status");
      stCell.font = { bold: true, color: { argb: missingParents.length ? "FF991B1B" : "FF166534" } };
      stCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: missingParents.length ? "FFFEE2E2" : "FFDCFCE7" } };
    });

    // Per-form G_<CODE>_<ShortName> sheets with Back to GUIDE_INDEX link
    for (let i = 0; i < orderedMasters.length; i++) {
      const m = orderedMasters[i];
      const profile = relEngine.getMasterProfile(m.slug) || { parents: m.parents || [], children: m.children || [] };
      const fields = buildFieldsGuide(m, profile, graph);
      const fillOrder = computeRecommendedFillOrder(graph, m.slug);
      const ws = wb.addWorksheet(guideSheetNames.get(m.slug));
      ws.columns = [
        { header: "Order", key: "order", width: 8 },
        { header: "Field Key", key: "key", width: 24 },
        { header: "Field Label", key: "label", width: 28 },
        { header: "Mandatory", key: "mandatory", width: 12 },
        { header: "Input Type", key: "type", width: 14 },
        { header: "Validation Rules", key: "rules", width: 38 },
        { header: "Lookup Sheet / Options", key: "lookup", width: 34 },
        { header: "Default", key: "defaultVal", width: 14 },
        { header: "Sample Value", key: "sampleVal", width: 24 }
      ];
      ws.mergeCells("A1:H1");
      const titleCell = ws.getCell("A1");
      titleCell.value = safeExcelCell(`${m.code} — ${m.title} | Group ${groupNumber}: ${deps.GROUP_NAMES[groupNumber]} (Fill Step #${i + 1})`);
      titleCell.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
      titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
      titleCell.alignment = { vertical: "middle", horizontal: "left" };
      const backG = ws.getCell("I1");
      backG.value = { text: "← Back to GUIDE_INDEX", hyperlink: `#'${String(groupGuideName).replace(/'/g, "''")}'!A1` };
      backG.font = { bold: true, size: 10, color: { argb: "FF7DD3FC" }, underline: true };
      backG.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
      backG.alignment = { vertical: "middle", horizontal: "right" };
      ws.getRow(1).height = 26;

      const parentsText = (profile.parents || []).map((p) => `${p.targetCode} ${p.targetTitle}${p.required ? " (*)" : ""}`).join(" · ") || "None (Independent root master)";
      const childrenText = (profile.children || []).map((ch) => `${ch.sourceCode} ${ch.sourceTitle}`).slice(0, 12).join(" · ") || "None (Leaf / transaction reference)";
      const fillText = fillOrder.length ? fillOrder.map((s) => `${s.step}. ${s.code} ${s.title}`).join(" → ") + ` → ${m.code}` : `1. ${m.code} (Start here)`;

      const metaRows = [
        ["DB Table / Scope", m.fkTable || "Standard", "Excel Data Sheet", dataSheetNames.get(m.slug) || deriveExcelDataSheet(m.code)],
        ["Upstream Parents", parentsText, "Downstream Children", childrenText],
        ["Recommended Fill Order", fillText, "Common Error Fixes", "Copy exact Code/Name from *_LOOKUP sheet · Use ACTIVE parents · Date YYYY-MM-DD · Unique Code"]
      ];
      metaRows.forEach((mr) => {
        const r = ws.addRow([mr[0], safeExcelCell(mr[1]), mr[2], safeExcelCell(mr[3])]);
        r.getCell(1).font = { bold: true, color: { argb: "FF193247" } };
        r.getCell(3).font = { bold: true, color: { argb: "FF193247" } };
        r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      });
      ws.addRow([]);

      const headerRow = ws.addRow(["#", "Field Key", "Field Label", "Mandatory (*)", "Input Type", "Validation Rules", "Lookup Sheet / Options", "Default", "Sample Value"]);
      headerRow.height = 23;
      headerRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0369A1" } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      });
      ws.views = [{ state: "frozen", ySplit: 6 }];

      for (const fl of fields) {
        const lkpInfo = fl.lookup ? lookupSheetMap.get(fl.lookup) : null;
        const lkpDesc = lkpInfo
          ? `Sheet: ${lkpInfo.sheetName} (${lkpInfo.recs.length} recs)`
          : fl.lookupMeta
            ? `FK → ${fl.lookupMeta.code} (${fl.lookupMeta.excelLookupSheet})`
            : (fl.options || []).join(", ");
        const fr = ws.addRow([
          fl.order,
          safeExcelCell(fl.key),
          safeExcelCell(fl.label),
          fl.required ? "YES *" : "Optional",
          safeExcelCell(fl.type),
          safeExcelCell(fl.rules),
          safeExcelCell(lkpDesc),
          safeExcelCell(fl.defaultVal),
          safeExcelCell(fl.sampleVal)
        ]);
        if (fl.required) {
          fr.getCell(4).font = { bold: true, color: { argb: "FFB91C1C" } };
        }
      }
    }
  }

  // 2. Per-form <CODE>_<ShortFormName> data sheets (Register parity)
  if (includeData) {
    const STATUS_OPTS = ["DRAFT", "ACTIVE", "INACTIVE"];
    for (const m of orderedMasters) {
      const sheetName = dataSheetNames.get(m.slug);
      if (!sheetName) continue; // Skipped empty form when includeEmpty === false
      const ws = wb.addWorksheet(sheetName);
      const stdSchema = BY_SLUG[m.slug] || null;
      const isVehV2 = (m.slug === "vehicle" || m.slug === "vehicle_register") && vehicleV2Schema && Array.isArray(vehicleV2Schema.FIELDS);
      const dbRows = existingBySlug.get(m.slug) || [];
      const hasRawDedicatedRows = !stdSchema && !isVehV2 && dataScope === "existing" && dbRows.length > 0 && !dbRows[0].payload;

      let cols = [];
      if (stdSchema && Array.isArray(stdSchema.fields)) {
        // Exact std-masters-api.js Register Export parity
        cols.push({ key: "record_id", header: stdSchema.idLabel || "Record ID", width: 14, role: "record_id" });
        for (const f of stdSchema.fields) {
          if (f.lookup && f.type === "combo" && !f.multi) {
            cols.push({ key: `${f.key}_id`, header: `${f.label} ID`, width: 14, role: "fk_id", field: f });
            cols.push({ key: `${f.key}_code`, header: `${f.label} Code`, width: 16, role: "fk_code", field: f });
            cols.push({ key: f.key, header: `${f.label}${dataScope !== "existing" && (f.req || f.required) ? " *" : ""}`, width: Math.max(18, String(f.label || "").length + 6), role: "fk_name", field: f });
          } else {
            cols.push({
              key: f.key,
              header: `${f.label}${dataScope !== "existing" && (f.req || f.required) ? " *" : ""}`,
              width: Math.max(16, String(f.label || "").length + 6),
              role: "data",
              field: f
            });
          }
        }
        cols.push(
          { key: "status", header: dataScope === "existing" ? "Status" : "Status *", width: 13, role: "status" },
          { key: "effective_date", header: "Effective Date", width: 15, role: "meta" },
          { key: "evidence_ref", header: "Evidence Ref", width: 20, role: "meta" },
          { key: "remarks", header: "Remarks", width: 26, role: "meta" },
          { key: "updated_at", header: "Updated At", width: 20, role: "meta" }
        );
      } else if (isVehV2 && (!dbRows.length || dbRows[0].data)) {
        // Exact vehicle-master-v2-api.js Register Export parity
        cols.push(
          { key: "vehicle_code", header: "Vehicle ID", width: 14, role: "record_id" },
          { key: "status", header: dataScope === "existing" ? "Status" : "Status *", width: 12, role: "status" }
        );
        for (const f of vehicleV2Schema.FIELDS) {
          if (f.lookup && (f.type === "combo" || f.type === "lookup") && !f.multi) {
            cols.push({ key: `${f.key}_id`, header: `${f.label} ID`, width: 14, role: "fk_id", field: f });
            cols.push({ key: `${f.key}_code`, header: `${f.label} Code`, width: 16, role: "fk_code", field: f });
            cols.push({ key: f.key, header: `${f.label}${dataScope !== "existing" && (f.req || f.required) ? " *" : ""}`, width: Math.max(18, String(f.label || "").length + 6), role: "fk_name", field: f });
          } else {
            cols.push({
              key: f.key,
              header: `${f.label}${dataScope !== "existing" && (f.req || f.required) ? " *" : ""}`,
              width: Math.max(16, String(f.label || "").length + 6),
              role: "data",
              field: f
            });
          }
        }
      } else if (hasRawDedicatedRows) {
        const keySet = [];
        for (const row of dbRows.slice(0, 25)) {
          for (const k of Object.keys(row || {})) {
            if (isSafeExportKey(k) && !keySet.includes(k)) keySet.push(k);
          }
        }
        cols = keySet.map((k) => ({
          key: k,
          header: k.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()),
          width: Math.min(34, Math.max(14, k.length + 5)),
          role: k.toLowerCase() === "status" ? "status" : "data"
        }));
      } else {
        const schemaFields = buildFieldsGuide(m, relEngine.getMasterProfile(m.slug) || { parents: m.parents || [] }, graph).map((f) => ({
          key: f.key,
          label: f.label,
          type: f.type,
          req: f.required,
          multi: f.multi,
          lookup: f.lookup,
          options: f.options,
          def: f.defaultVal,
          sample: f.sampleVal
        }));
        for (const f of schemaFields) {
          if (f.lookup && (f.type === "combo" || f.type === "lookup") && !f.multi) {
            cols.push({ key: `${f.key}_id`, header: `${f.label} ID`, width: 14, role: "fk_id", field: f });
            cols.push({ key: `${f.key}_code`, header: `${f.label} Code`, width: 16, role: "fk_code", field: f });
            cols.push({ key: f.key, header: `${f.label}${dataScope !== "existing" && (f.req || f.required) ? " *" : ""}`, width: Math.max(18, String(f.label || "").length + 6), role: "fk_name", field: f });
          } else {
            cols.push({
              key: f.key,
              header: `${f.label}${dataScope !== "existing" && (f.req || f.required) ? " *" : ""}`,
              width: Math.max(16, String(f.label || "").length + 6),
              role: "data",
              field: f
            });
          }
        }
        cols.push(
          { key: "status", header: dataScope === "existing" ? "Status" : "Status *", width: 13, role: "status" },
          { key: "effective_date", header: "Effective Date", width: 15, role: "meta" },
          { key: "evidence_ref", header: "Evidence Ref", width: 20, role: "meta" },
          { key: "remarks", header: "Remarks", width: 26, role: "meta" }
        );
      }

      const effRecCount = dataScope === "existing" ? dbRows.length : (dataScope === "sample" ? 1 : 0);

      ws.columns = cols.map((c) => ({ key: c.key, width: c.width }));
      // Row 1: Clear form identity banner + clickable Back to INDEX link
      const totalCols = Math.max(1, cols.length);
      const bannerColor = effRecCount > 0 ? "FF0F172A" : "FF92400E";
      if (totalCols >= 2) {
        ws.mergeCells(1, 1, 1, totalCols - 1);
      }
      const formBanner = ws.getCell(1, 1);
      formBanner.value = safeExcelCell(
        effRecCount > 0
          ? `${m.code} — ${m.title} | Records: ${effRecCount}`
          : `${m.code} — ${m.title} | Records: 0 | EMPTY`
      );
      formBanner.font = { bold: true, size: 11.5, color: { argb: "FFFFFFFF" } };
      formBanner.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bannerColor } };
      formBanner.alignment = { vertical: "middle", horizontal: "left" };
      const backColIdx = totalCols >= 2 ? totalCols : 2;
      const backIdxCell = ws.getCell(1, backColIdx);
      backIdxCell.value = { text: "← Back to INDEX", hyperlink: `#'${String(dataIndexName || "INDEX").replace(/'/g, "''")}'!A1` };
      backIdxCell.font = { bold: true, size: 10, color: { argb: "FF7DD3FC" }, underline: true };
      backIdxCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bannerColor } };
      backIdxCell.alignment = { vertical: "middle", horizontal: "right" };
      if (totalCols === 1) ws.getColumn(2).width = 18;
      ws.getRow(1).height = 26;

      // Row 2: Exact Register / Template column headers
      const hdr = ws.getRow(2);
      hdr.values = cols.map((c) => safeExcelCell(c.header));
      hdr.height = 24;
      hdr.eachCell((cell, idx) => {
        const col = cols[idx - 1];
        cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        const color = col?.role === "fk_id" || col?.role === "fk_code"
          ? "FF0369A1"
          : (col?.role === "record_id" || col?.field?.req || col?.field?.required || col?.role === "status" ? "FF193247" : "FF334155");
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
      });
      ws.views = [{ state: "frozen", ySplit: 2 }];
      ws.autoFilter = { from: "A2", to: `${colLetter(cols.length)}2` };

      // Row 3+: Records (or sample row if requested)
      if (dataScope === "existing" && dbRows.length) {
        for (const r of dbRows) {
          const payload = (r.payload && typeof r.payload === "object")
            ? r.payload
            : ((r.data && typeof r.data === "object") ? r.data : r);
          const rowVals = cols.map((c) => {
            if (c.key === "record_id") return safeExcelCell(r.record_id ?? r.record_code ?? "");
            if (c.key === "vehicle_code") return safeExcelCell(r.vehicle_code ?? r.reg_no ?? "");
            if (c.role === "status") {
              return safeExcelCell(r.status || (r.is_active === false ? "INACTIVE" : "ACTIVE"));
            }
            if (c.key === "effective_date") return safeExcelCell(formatExportDate(r.effective_date || payload.effective_date || ""));
            if (c.key === "evidence_ref") return safeExcelCell(r.evidence_ref || payload.evidence_ref || "");
            if (c.key === "remarks") return safeExcelCell(r.remarks || payload.remarks || "");
            if (c.key === "updated_at") return safeExcelCell(formatExportDate(r.updated_at || ""));
            const rawVal = payload[c.key] !== undefined ? payload[c.key] : (r[c.key] ?? "");
            if (c.field?.type === "toggle") return rawVal ? "YES" : "NO";
            if (rawVal instanceof Date) return safeExcelCell(formatExportDate(rawVal));
            if (Array.isArray(rawVal)) return safeExcelCell(rawVal.join(", "));
            if (rawVal && typeof rawVal === "object") return safeExcelCell(JSON.stringify(rawVal));
            return safeExcelCell(rawVal);
          });
          ws.addRow(rowVals);
        }
      } else if (dataScope === "sample") {
        const rowVals = cols.map((c) => {
          if (c.key === "record_id") return "AUTO";
          if (c.key === "vehicle_code") return "VHC-SAMPLE-01";
          if (c.role === "status") return "DRAFT";
          if (c.key === "effective_date") return "2026-04-01";
          if (c.key === "evidence_ref") return "";
          if (c.key === "remarks") return "Sample row (replace before importing)";
          if (c.key === "updated_at") return "";
          const f = c.field;
          if (f && f.lookup && (f.type === "combo" || f.type === "lookup") && !f.multi) {
            const recs = (lookupDataMap.get(f.lookup) || []).filter((r) => String(r.status || "ACTIVE").toUpperCase() === "ACTIVE");
            if (recs.length) {
              if (c.role === "fk_id") return safeExcelCell(recs[0].id);
              if (c.role === "fk_code") return safeExcelCell(recs[0].code);
              return safeExcelCell(recs[0].name);
            }
          }
          return safeExcelCell(f?.sample ?? f?.def ?? f?.defaultValue ?? "");
        });
        ws.addRow(rowVals);
      }

      // Attach Excel Data Validation dropdown lists (rows 3..302)
      cols.forEach((c, idx) => {
        const letter = colLetter(idx + 1);
        let formula = null;
        let stopOnInvalid = true;
        if (c.role === "fk_id" && lookupSheetMap.has(c.field.lookup)) {
          const info = lookupSheetMap.get(c.field.lookup);
          const start = info.dataStartRow || 2;
          const last = Math.max(start, info.recs.length + start - 1);
          formula = `'${info.sheetName}'!$A$${start}:$A$${last}`;
          if (info.isPin) stopOnInvalid = false;
        } else if (c.role === "fk_code" && lookupSheetMap.has(c.field.lookup)) {
          const info = lookupSheetMap.get(c.field.lookup);
          const start = info.dataStartRow || 2;
          const last = Math.max(start, info.recs.length + start - 1);
          formula = `'${info.sheetName}'!$B$${start}:$B$${last}`;
          if (info.isPin) stopOnInvalid = false;
        } else if (c.role === "fk_name" && lookupSheetMap.has(c.field.lookup)) {
          const info = lookupSheetMap.get(c.field.lookup);
          if (info.recs.length) {
            const start = info.dataStartRow || 2;
            const last = Math.max(start, info.recs.length + start - 1);
            formula = `'${info.sheetName}'!$C$${start}:$C$${last}`;
            stopOnInvalid = false;
          }
        } else if (c.role === "status") {
          formula = `"${STATUS_OPTS.join(",")}"`;
        } else if (c.field?.type === "select" && Array.isArray(c.field.options) && c.field.options.length) {
          formula = `"${c.field.options.join(",").slice(0, 240)}"`;
        } else if (c.field?.type === "combo" && !c.field.lookup && Array.isArray(c.field.options) && c.field.options.length) {
          formula = `"${c.field.options.join(",").slice(0, 240)}"`;
          stopOnInvalid = false;
        }
        if (formula) {
          ws.dataValidations.add(`${letter}3:${letter}302`, {
            type: "list",
            allowBlank: !(c.field?.req || c.field?.required || c.role === "status"),
            showErrorMessage: stopOnInvalid,
            errorStyle: stopOnInvalid ? "stop" : "information",
            formulae: [formula]
          });
        }
      });
    }

    // 3. Supporting <PARENT>_LOOKUP sheets (PIN_01_LOOKUP capped to 25 sample rows + Row 1 note)
    for (const [, info] of lookupSheetMap) {
      const ls = wb.addWorksheet(info.sheetName);
      ls.columns = [
        { header: "ID", key: "id", width: 12 },
        { header: "Code", key: "code", width: 20 },
        { header: "Name", key: "name", width: 32 },
        { header: "Status", key: "status", width: 13 }
      ];
      if (info.isPin) {
        ls.spliceRows(1, 0, [safeExcelCell(deps.PIN_LOOKUP_NOTE)]);
        ls.mergeCells("A1:D1");
        const noteCell = ls.getCell("A1");
        noteCell.font = { bold: true, color: { argb: "FF0F172A" }, size: 10 };
        noteCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
        noteCell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
        ls.getRow(1).height = 24;
        ls.getRow(2).values = ["ID", "Code", "Name", "Status"];
        ls.getRow(2).font = { bold: true, color: { argb: "FFFFFFFF" } };
        ls.getRow(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
        ls.views = [{ state: "frozen", ySplit: 2 }];
        ls.autoFilter = { from: "A2", to: "D2" };
      } else {
        ls.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        ls.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
        ls.views = [{ state: "frozen", ySplit: 1 }];
        ls.autoFilter = { from: "A1", to: "D1" };
      }
      const cappedRecs = info.isPin ? info.recs.slice(0, 25) : info.recs;
      if (cappedRecs.length) {
        cappedRecs.forEach((r) => ls.addRow({
          id: safeExcelCell(r.id),
          code: safeExcelCell(r.code),
          name: safeExcelCell(r.name),
          status: safeExcelCell(r.status)
        }));
      } else {
        ls.addRow({
          id: "",
          code: "",
          name: safeExcelCell(`No records in ${info.desc.title || "parent master"} yet`),
          status: "EMPTY"
        });
      }
    }
  }

  const buffer = excelCache.set(cacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
  return {
    buffer,
    fileName,
    groupNumber,
    mode,
    dataScope,
    sheetNames: wb.worksheets.map((s) => s.name),
    formCount: orderedMasters.length
  };
}

async function buildBulkGuideExport(pool, cid, opts = {}) {
  const rawGroup = String(opts.groupNumber ?? opts.group ?? "ALL").trim();
  const groupFilter = rawGroup.toUpperCase() === "ALL" || !rawGroup
    ? "ALL"
    : (/^\d{1,2}$/.test(rawGroup) ? rawGroup.padStart(2, "0") : "");
  if (groupFilter !== "ALL" && !deps.GROUP_NAMES[groupFilter]) {
    const e = new Error("Invalid groupNumber. Expected 01-16 or ALL.");
    e.statusCode = 400;
    throw e;
  }

  const format = clean(opts.format, 16).toLowerCase() || "xlsx";
  if (!["xlsx", "docx", "json"].includes(format)) {
    const e = new Error("Invalid format. Expected xlsx, docx, or json.");
    e.statusCode = 400;
    throw e;
  }

  const graph = relEngine.buildGraph();
  const basePool = groupFilter === "ALL"
    ? graph.masters
    : graph.masters.filter((m) => m.group === groupFilter);

  const reqCodes = Array.isArray(opts.formCodes)
    ? opts.formCodes.map((x) => clean(x, 80)).filter(Boolean)
    : [];
  const wantsAll = !reqCodes.length || reqCodes.some((x) => x.toUpperCase() === "ALL");
  let selected;
  if (wantsAll) {
    selected = basePool;
  } else {
    const set = new Set(reqCodes.map((x) => x.toUpperCase()));
    // Search full graph when custom subset spans multiple groups
    const searchPool = groupFilter === "ALL" ? graph.masters : basePool;
    selected = searchPool.filter((m) => set.has(String(m.code || "").toUpperCase()) || set.has(String(m.slug || "").toUpperCase()));
    if (!selected.length) {
      selected = graph.masters.filter((m) => set.has(String(m.code || "").toUpperCase()) || set.has(String(m.slug || "").toUpperCase()));
    }
  }
  if (!selected.length) {
    const e = new Error("No matching forms found for guide export.");
    e.statusCode = 400;
    throw e;
  }

  const ordered = topologicalSortGroupMasters(selected);
  const scopeLabel = groupFilter === "ALL" ? "AllGroups" : `Group_${groupFilter}`;
  const guideCacheKey = format !== "json"
    ? buildExportCacheKey(
        "bulk-guide",
        cid,
        groupFilter,
        wantsAll ? ["ALL"] : ordered.map((m) => m.code || m.slug),
        format,
        "guide",
        true
      )
    : "";
  if (guideCacheKey) {
    const cachedGuide = excelCache.get(guideCacheKey);
    if (cachedGuide) {
      return {
        format,
        buffer: cachedGuide,
        fileName: `RAJA_ERP_Form_Guides_${scopeLabel}.${format}`,
        contentType: format === "docx"
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        sheetNames: [],
        formCount: ordered.length,
        cacheHit: true
      };
    }
  }

  const counts = pool ? await fetchAllMasterCounts(pool, cid) : {};

  const guideItems = ordered.map((m, idx) => {
    const profile = relEngine.getMasterProfile(m.slug) || { parents: m.parents || [], children: m.children || [] };
    const fields = buildFieldsGuide(m, profile, graph);
    const fillOrder = computeRecommendedFillOrder(graph, m.slug);
    const c = counts[m.slug] || { total: 0, active: 0, draft: 0, inactive: 0 };
    const missingParents = (profile.parents || []).filter((e) => {
      if (e.selfRef || e.optionalCycleSafe) return false;
      const pc = counts[e.targetSlug] || { active: 0, draft: 0 };
      return (pc.active + pc.draft) === 0;
    });
    const checklist = [
      { step: 1, title: "Fill Parent Masters First", detail: (profile.parents || []).length ? (missingParents.length ? `Pending parent(s): ${missingParents.map((p) => `${p.targetCode} ${p.targetTitle}`).join(", ")}.` : `All parent master(s) ready: ${profile.parents.map((p) => p.targetCode).join(", ")}.`) : "Independent root master — no prerequisite parent needed." },
      { step: 2, title: "Complete All Fields", detail: `Mandatory (*): ${fields.filter((f) => f.required).map((f) => f.label).join(", ") || "Code, Name, Status"}. Complete optional fields too for 100% audit readiness.` },
      { step: 3, title: "Excel Bulk Upload Mapping", detail: `Download template, keep Row 1/Row 2 headers intact, fill sheet "${deriveExcelDataSheet(m.code)}", and copy exact parent codes from *_LOOKUP sheets.` },
      { step: 4, title: "Verify Downstream Links", detail: (profile.children || []).length ? `Used by: ${profile.children.slice(0, 10).map((ch) => `${ch.sourceCode} ${ch.sourceTitle}`).join(", ")}.` : "Reference/leaf master ready for operations & reports." }
    ];
    const commonErrors = [
      { title: "ID-Code Mismatch", cause: "Parent name or code does not exist in *_LOOKUP sheet.", fix: "Copy exact Code/Name from the attached lookup sheet." },
      { title: "Inactive Reference", cause: "Selected parent record is INACTIVE.", fix: "Use an ACTIVE parent record or reactivate it first." },
      { title: "Duplicate Code", cause: "Code already exists for this company or repeats in file.", fix: "Use a unique code or select Update Existing." },
      { title: "Missing / Format Error", cause: "Required (*) field blank, invalid date (YYYY-MM-DD), GSTIN, PAN, email, or number.", fix: "Follow Field Criteria rules strictly." }
    ];
    return {
      sectionNumber: idx + 1,
      code: m.code,
      slug: m.slug,
      title: m.title,
      group: m.group,
      groupName: deps.GROUP_NAMES[m.group] || m.groupName || `Group ${m.group}`,
      storageType: m.storageType,
      role: m.role || "master",
      dbTable: m.fkTable || "",
      excelDataSheet: deriveExcelDataSheet(m.code),
      counts: c,
      status: missingParents.length ? "Missing Parent" : "Ready",
      fields,
      upstreamParents: (profile.parents || []).map((p) => ({
        code: p.targetCode,
        title: p.targetTitle,
        group: p.targetGroup,
        fieldLabel: p.fieldLabel || p.fieldKey,
        required: Boolean(p.required),
        status: ((counts[p.targetSlug]?.active || 0) + (counts[p.targetSlug]?.draft || 0)) > 0 ? "READY" : "MISSING"
      })),
      downstreamChildren: (profile.children || []).map((ch) => ({
        code: ch.sourceCode,
        title: ch.sourceTitle,
        group: ch.sourceGroup,
        fieldLabel: ch.fieldLabel || ch.fieldKey,
        required: Boolean(ch.required)
      })),
      recommendedOrder: fillOrder,
      checklist,
      commonErrors
    };
  });

  if (format === "json") {
    return {
      format: "json",
      scopeLabel,
      generatedAt: new Date().toISOString(),
      formCount: guideItems.length,
      guides: guideItems
    };
  }

  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    wb.creator = "RAJA Logistics ERP";
    const usedSheets = new Set();
    const indexName = uniqueSheetName("GUIDE_INDEX", usedSheets);
    const shortClean = (t) => String(t || "").replace(/\bmaster\b/gi, "").replace(/\([^)]*\)/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "");
    const sheetNameBySlug = new Map();
    guideItems.forEach((g) => {
      const cleanCode = String(g.code || g.slug).replace(/[^A-Za-z0-9-]/g, "_").toUpperCase();
      const sName = uniqueSheetName(`G_${cleanCode}_${shortClean(g.title)}`, usedSheets);
      sheetNameBySlug.set(g.slug, sName);
    });

    const idxWs = wb.addWorksheet(indexName);
    idxWs.columns = [
      { header: "Sr", key: "sr", width: 7 },
      { header: "Group #", key: "grp", width: 9 },
      { header: "Form Code", key: "code", width: 14 },
      { header: "Full Form Name", key: "title", width: 36 },
      { header: "Mapped Guide Tab", key: "tab", width: 30 },
      { header: "Field Count", key: "flds", width: 12 },
      { header: "Upstream Parents", key: "parents", width: 36 },
      { header: "Downstream Children", key: "children", width: 36 },
      { header: "Live Records", key: "recs", width: 13 },
      { header: "Status", key: "status", width: 16 }
    ];
    idxWs.mergeCells("A1:J1");
    const bCell = idxWs.getCell("A1");
    bCell.value = safeExcelCell(`RAJA LOGISTICS ERP — BULK FORM GUIDE INDEX (${scopeLabel} · ${guideItems.length} Forms)`);
    bCell.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    bCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
    bCell.alignment = { vertical: "middle", horizontal: "left" };
    idxWs.getRow(1).height = 28;
    const hRow = idxWs.getRow(2);
    hRow.values = ["Sr", "Group #", "Form Code", "Full Form Name", "Mapped Guide Tab", "Field Count", "Upstream Parents", "Downstream Children", "Live Records", "Status"];
    hRow.height = 24;
    hRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
      cell.alignment = { vertical: "middle", horizontal: "left" };
    });
    idxWs.views = [{ state: "frozen", ySplit: 2 }];
    idxWs.autoFilter = { from: "A2", to: "J2" };

    guideItems.forEach((g) => {
      const tab = sheetNameBySlug.get(g.slug);
      const r = idxWs.addRow({
        sr: g.sectionNumber,
        grp: safeExcelCell(g.group),
        code: safeExcelCell(g.code),
        title: safeExcelCell(g.title),
        tab: { text: tab, hyperlink: `#'${String(tab).replace(/'/g, "''")}'!A1` },
        flds: g.fields.length,
        parents: safeExcelCell(g.upstreamParents.map((p) => `${p.code} ${p.title}`).join(" · ") || "None (Root)"),
        children: safeExcelCell(g.downstreamChildren.slice(0, 12).map((c) => `${c.code} ${c.title}`).join(" · ") || "None"),
        recs: g.counts.total,
        status: safeExcelCell(g.status)
      });
      r.getCell("tab").font = { color: { argb: "FF0369A1" }, underline: true, bold: true };
      const st = r.getCell("status");
      st.font = { bold: true, color: { argb: g.status === "Ready" ? "FF166534" : "FF991B1B" } };
      st.fill = { type: "pattern", pattern: "solid", fgColor: { argb: g.status === "Ready" ? "FFDCFCE7" : "FFFEE2E2" } };
    });

    for (const g of guideItems) {
      const ws = wb.addWorksheet(sheetNameBySlug.get(g.slug));
      ws.columns = [
        { width: 8 }, { width: 22 }, { width: 26 }, { width: 13 }, { width: 13 },
        { width: 34 }, { width: 30 }, { width: 14 }, { width: 24 }
      ];
      ws.mergeCells("A1:H1");
      const tCell = ws.getCell("A1");
      tCell.value = safeExcelCell(`#${g.sectionNumber} · ${g.code} — ${g.title} (Group ${g.group}: ${g.groupName})`);
      tCell.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
      tCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
      tCell.alignment = { vertical: "middle", horizontal: "left" };
      const backG = ws.getCell("I1");
      backG.value = { text: "← Back to GUIDE_INDEX", hyperlink: `#'${String(indexName).replace(/'/g, "''")}'!A1` };
      backG.font = { bold: true, size: 10, color: { argb: "FF7DD3FC" }, underline: true };
      backG.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF193247" } };
      backG.alignment = { vertical: "middle", horizontal: "right" };
      ws.getRow(1).height = 26;

      // Identity
      ws.addRow(["Code", safeExcelCell(g.code), "DB Table", safeExcelCell(g.dbTable), "Role", safeExcelCell(g.role), "Data Sheet", safeExcelCell(g.excelDataSheet), `Records: ${g.counts.total}`]).font = { size: 10 };
      ws.addRow(["Status", safeExcelCell(g.status), "Upstream Parents", safeExcelCell(g.upstreamParents.map((p) => `${p.code} ${p.title}`).join(", ") || "None"), "", "Downstream Children", safeExcelCell(g.downstreamChildren.slice(0, 10).map((c) => `${c.code} ${c.title}`).join(", ") || "None"), "", ""]);
      ws.addRow([]);

      // Field Criteria
      const fh = ws.addRow(["#", "Field Key", "Label", "Type", "Mandatory", "Rules", "Lookup Ref / Options", "Default", "Sample"]);
      fh.eachCell((c) => {
        c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0369A1" } };
      });
      g.fields.forEach((fl) => {
        const lkp = fl.lookupMeta ? `FK → ${fl.lookupMeta.code} (${fl.lookupMeta.excelLookupSheet})` : (fl.options || []).join(", ");
        const fr = ws.addRow([fl.order, safeExcelCell(fl.key), safeExcelCell(fl.label), safeExcelCell(fl.type), fl.required ? "YES *" : "Optional", safeExcelCell(fl.rules), safeExcelCell(lkp), safeExcelCell(fl.defaultVal), safeExcelCell(fl.sampleVal)]);
        if (fl.required) fr.getCell(5).font = { bold: true, color: { argb: "FFB91C1C" } };
      });

      ws.addRow([]);
      const chHdr = ws.addRow(["Step", "How to Fill", "Details"]);
      chHdr.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } }; });
      g.checklist.forEach((st) => ws.addRow([st.step, safeExcelCell(st.title), safeExcelCell(st.detail)]));

      ws.addRow([]);
      const erHdr = ws.addRow(["#", "Common Upload Error", "Cause", "How to Fix"]);
      erHdr.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF991B1B" } }; });
      g.commonErrors.forEach((er, i) => ws.addRow([i + 1, safeExcelCell(er.title), safeExcelCell(er.cause), safeExcelCell(er.fix)]));
    }

    const buffer = excelCache.set(guideCacheKey, Buffer.from(await wb.xlsx.writeBuffer()));
    return {
      format: "xlsx",
      buffer,
      fileName: `RAJA_ERP_Form_Guides_${scopeLabel}.xlsx`,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sheetNames: wb.worksheets.map((s) => s.name),
      formCount: guideItems.length
    };
  }

  // format === "docx"
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, HeadingLevel, PageBreak, AlignmentType, ShadingType, Bookmark, InternalHyperlink } = docx;
  const makeCell = (text, optsCell = {}) => new TableCell({
    width: optsCell.width ? { size: optsCell.width, type: WidthType.PERCENTAGE } : undefined,
    shading: optsCell.fill ? { type: ShadingType.CLEAR, color: "auto", fill: optsCell.fill } : undefined,
    children: [new Paragraph({
      children: [new TextRun({ text: String(text ?? ""), bold: Boolean(optsCell.bold), size: optsCell.size || 16, color: optsCell.color || "0F172A" })]
    })]
  });
  const makeLinkCell = (text, anchorId, optsCell = {}) => new TableCell({
    width: optsCell.width ? { size: optsCell.width, type: WidthType.PERCENTAGE } : undefined,
    children: [new Paragraph({
      children: [new InternalHyperlink({
        anchor: anchorId,
        children: [new TextRun({ text: String(text ?? ""), bold: Boolean(optsCell.bold), size: optsCell.size || 16, color: "0369A1", underline: {} })]
      })]
    })]
  });

  const children = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 400, after: 120 },
      children: [new Bookmark({ id: "toc_top", children: [new TextRun({ text: "RAJA LOGISTICS ERP", bold: true, size: 42, color: "193247" })] })]
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 280 },
      children: [new TextRun({ text: `Master Form Guide & Connection Specification (${scopeLabel} · ${guideItems.length} Form${guideItems.length === 1 ? "" : "s"})`, size: 22, color: "475569" })]
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 200, after: 100 },
      children: [new TextRun({ text: "Table of Contents (click any form to jump)", bold: true, color: "193247" })]
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          tableHeader: true,
          children: [
            makeCell("Section #", { bold: true, fill: "193247", color: "FFFFFF", width: 10 }),
            makeCell("Form Code", { bold: true, fill: "193247", color: "FFFFFF", width: 15 }),
            makeCell("Full Form Name", { bold: true, fill: "193247", color: "FFFFFF", width: 40 }),
            makeCell("Group", { bold: true, fill: "193247", color: "FFFFFF", width: 25 }),
            makeCell("Fields", { bold: true, fill: "193247", color: "FFFFFF", width: 10 })
          ]
        }),
        ...guideItems.map((g) => new TableRow({
          children: [
            makeLinkCell(`Sec ${g.sectionNumber}`, `sec_${g.sectionNumber}`, { bold: true }),
            makeLinkCell(g.code, `sec_${g.sectionNumber}`, { bold: true }),
            makeLinkCell(g.title, `sec_${g.sectionNumber}`),
            makeCell(`${g.group} · ${g.groupName}`),
            makeCell(g.fields.length)
          ]
        }))
      ]
    })
  ];

  for (const g of guideItems) {
    children.push(
      new Paragraph({ children: [new PageBreak()] }),
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { after: 100 },
        children: [
          new Bookmark({
            id: `sec_${g.sectionNumber}`,
            children: [new TextRun({ text: `Section ${g.sectionNumber}: ${g.code} — ${g.title}`, bold: true, size: 28, color: "193247" })]
          }),
          new TextRun({ text: "   " }),
          new InternalHyperlink({
            anchor: "toc_top",
            children: [new TextRun({ text: "↑ Back to TOC", size: 16, color: "0369A1", underline: {} })]
          })
        ]
      }),
      new Paragraph({
        spacing: { after: 140 },
        children: [new TextRun({ text: `Group ${g.group} · ${g.groupName}  |  DB Table: ${g.dbTable || "Standard"}  |  Excel Sheet: ${g.excelDataSheet}  |  Records: ${g.counts.total}  |  Status: ${g.status}`, size: 17, color: "475569" })]
      }),
      new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 120, after: 60 }, children: [new TextRun({ text: "1. Field Criteria", bold: true, size: 20, color: "0369A1" })] }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeCell("#", { bold: true, fill: "0369A1", color: "FFFFFF", width: 6 }),
              makeCell("Field Label", { bold: true, fill: "0369A1", color: "FFFFFF", width: 24 }),
              makeCell("Type", { bold: true, fill: "0369A1", color: "FFFFFF", width: 12 }),
              makeCell("Req", { bold: true, fill: "0369A1", color: "FFFFFF", width: 10 }),
              makeCell("Rules", { bold: true, fill: "0369A1", color: "FFFFFF", width: 28 }),
              makeCell("Sample / Lookup", { bold: true, fill: "0369A1", color: "FFFFFF", width: 20 })
            ]
          }),
          ...g.fields.map((fl) => new TableRow({
            children: [
              makeCell(fl.order),
              makeCell(`${fl.label}\n(${fl.key})`, { bold: Boolean(fl.required) }),
              makeCell(fl.type),
              makeCell(fl.required ? "YES *" : "Opt", { bold: Boolean(fl.required), color: fl.required ? "B91C1C" : "334155" }),
              makeCell(fl.rules),
              makeCell(fl.lookupMeta ? `FK → ${fl.lookupMeta.code}` : (fl.sampleVal || (fl.options || []).join(", ")))
            ]
          }))
        ]
      }),
      new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 160, after: 60 }, children: [new TextRun({ text: "2. Connections (Upstream Parents & Downstream Children)", bold: true, size: 20, color: "0369A1" })] }),
      new Paragraph({
        spacing: { after: 60 },
        children: [
          new TextRun({ text: "Upstream Parents: ", bold: true, size: 17 }),
          new TextRun({ text: g.upstreamParents.map((p) => `${p.code} ${p.title} (${p.status})`).join("  ·  ") || "None (Independent root master)", size: 17 })
        ]
      }),
      new Paragraph({
        spacing: { after: 100 },
        children: [
          new TextRun({ text: "Downstream Children: ", bold: true, size: 17 }),
          new TextRun({ text: g.downstreamChildren.slice(0, 15).map((c) => `${c.code} ${c.title}`).join("  ·  ") || "None (Leaf / transaction reference)", size: 17 })
        ]
      }),
      new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 120, after: 60 }, children: [new TextRun({ text: "3. Step-by-Step How to Fill & Error Fixes", bold: true, size: 20, color: "0F766E" })] }),
      ...g.checklist.map((st) => new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({ text: `Step ${st.step} — ${st.title}: `, bold: true, size: 17 }),
          new TextRun({ text: st.detail, size: 17 })
        ]
      })),
      new Paragraph({ spacing: { before: 80, after: 40 }, children: [new TextRun({ text: "Common Upload Errors:", bold: true, size: 17, color: "991B1B" })] }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              makeCell("Error", { bold: true, fill: "991B1B", color: "FFFFFF", width: 25 }),
              makeCell("Cause", { bold: true, fill: "991B1B", color: "FFFFFF", width: 35 }),
              makeCell("How to Fix", { bold: true, fill: "991B1B", color: "FFFFFF", width: 40 })
            ]
          }),
          ...g.commonErrors.map((er) => new TableRow({
            children: [makeCell(er.title, { bold: true }), makeCell(er.cause), makeCell(er.fix)]
          }))
        ]
      })
    );
  }

  const doc = new Document({
    creator: "RAJA Logistics ERP",
    title: `RAJA ERP Form Guides (${scopeLabel})`,
    sections: [{ properties: {}, children }]
  });
  const buffer = excelCache.set(guideCacheKey, Buffer.from(await Packer.toBuffer(doc)));
  return {
    format: "docx",
    buffer,
    fileName: `RAJA_ERP_Form_Guides_${scopeLabel}.docx`,
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    formCount: guideItems.length
  };
}

async function handle(ctx) {
  const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, resolveAuthorizedCompanyId } = ctx;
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
      const normTarget = target.toUpperCase() === "PIN-01" ? "pin_code" : target;
      const sp = new URL(req.url, "http://localhost").searchParams;
      const q = clean(sp.get("q"), 120);
      const activeOnly = sp.get("includeInactive") !== "1";
      const lkpCap = normTarget === "pin_code" ? 30 : 250;
      const result = await deps.fetchLookupResult(pool, cid, normTarget, { q, activeOnly, limit: lkpCap });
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

    if (req.method === "POST" && sub === "group-export") {
      const body = typeof readBody === "function" ? await readBody(req, 512 * 1024) : {};
      const out = await buildGroupExportWorkbook(pool, cid, body || {});
      const safeFile = String(out.fileName || "group_export.xlsx").replace(/[^A-Za-z0-9._-]/g, "_");
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safeFile}"`,
        "Content-Length": out.buffer.length,
        "Cache-Control": "no-store"
      });
      res.end(out.buffer);
      return;
    }

    if (req.method === "POST" && sub === "bulk-guide-export") {
      const body = typeof readBody === "function" ? await readBody(req, 512 * 1024) : {};
      const out = await buildBulkGuideExport(pool, cid, body || {});
      if (out.format === "json") {
        return sendJson(res, 200, { success: true, ...out });
      }
      const safeFile = String(out.fileName || `form_guides.${out.format}`).replace(/[^A-Za-z0-9._-]/g, "_");
      res.writeHead(200, {
        "Content-Type": out.contentType,
        "Content-Disposition": `attachment; filename="${safeFile}"`,
        "Content-Length": out.buffer.length,
        "Cache-Control": "no-store"
      });
      res.end(out.buffer);
      return;
    }

    if (req.method === "GET" && sub === "export") {
      const graph = await buildEnrichedGraph(pool, cid);
      return await sendAuditWorkbook(res, graph);
    }

    return deny(res, 404, "MASTER RELATIONSHIP ENDPOINT NOT FOUND");
  } catch (err) {
    if (err && err.statusCode >= 400 && err.statusCode < 500) {
      return deny(res, err.statusCode, err.message || "INVALID GROUP EXPORT REQUEST");
    }
    console.error("MASTER RELATIONSHIP API ERROR:", err);
    return deny(res, 500, "MASTER RELATIONSHIP REQUEST FAILED");
  }
}

module.exports = {
  handle,
  buildEnrichedGraph,
  getMasterDependenciesUnified,
  fetchAllMasterCounts,
  buildMasterGuideData,
  sendGuideDictionaryWorkbook,
  buildGroupExportWorkbook,
  buildBulkGuideExport
};
