"use strict";
/**
 * CENTRALIZED MASTER RELATIONSHIP ENGINE
 * Single source of truth for ALL Master-to-Master relationships across the 16 Master Groups.
 * Works identically in Node.js (backend APIs, audit exports, validation) and browser (dropdowns,
 * Supporting Master Dependencies panels, Quick-Create Parent modal, and Master Relationship Map).
 *
 * ZERO fabricated relationships: every edge is derived strictly from:
 *   1. Actual `f.lookup` field definitions in std-masters-schema.js (194 Standard Masters)
 *   2. Actual implemented foreign-key / lookup schemas in the dedicated core ERP modules
 *      (CMP-01, BRN-01, DEP-01, EMP-01, GL-01, TAX-01, GST-001, TCM-01, PRT-01, CST-01,
 *       LSM-01, VHC-01..04, VHC-REG, ADM-01)
 */
(function (root, factory) {
  let stdSchema = null;
  if (typeof module === "object" && module.exports) {
    try { stdSchema = require("./std-masters-schema"); } catch { stdSchema = null; }
  }
  const api = factory(() => stdSchema || (typeof window !== "undefined" ? window.erpStdMasterSchemas : null));
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof window !== "undefined") {
    window.erpMasterRelEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (getStdSchema) {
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

  // Dedicated & shared core ERP Masters (real PostgreSQL tables & actual implemented links only).
  // `sharedGroups` records where a single physical Master appears in multiple Master Directory groups.
  const CORE_MASTERS = [
    {
      slug: "company",
      code: "CMP-01",
      title: "Company Master",
      group: "01",
      fkTable: "public.company_master(company_id)",
      storageType: "dedicated",
      createMode: "window",
      links: [
        { fieldKey: "pin_code", fieldLabel: "PIN Code (Auto-Geo)", target: "pin_code", req: false, cardinality: "N:1" }
      ]
    },
    {
      slug: "branch",
      code: "BRN-01",
      title: "Branch Master",
      group: "01",
      fkTable: "public.branch_master(branch_id)",
      storageType: "dedicated",
      createMode: "window",
      links: [
        { fieldKey: "company_id", fieldLabel: "Company", target: "company", req: true, cardinality: "N:1" }
      ]
    },
    {
      slug: "department",
      code: "DEP-01",
      title: "Department Master",
      group: "01",
      fkTable: "public.erp_department_master(department_id)",
      storageType: "dedicated",
      createMode: "modal",
      links: [
        // Optional link to Employee Head — MUST NEVER block creating a Department!
        { fieldKey: "department_head_name", fieldLabel: "Department Head", target: "employee", req: false, cardinality: "N:1", optionalCycleSafe: true }
      ]
    },
    {
      slug: "employee",
      code: "EMP-01",
      title: "Employee Master",
      group: "01",
      fkTable: "public.employees(employee_id)",
      storageType: "dedicated",
      createMode: "modal",
      links: [
        { fieldKey: "department", fieldLabel: "Department", target: "department", req: true, cardinality: "N:1" },
        { fieldKey: "designation", fieldLabel: "Designation", target: "designation", req: true, cardinality: "N:1" },
        { fieldKey: "business_unit", fieldLabel: "Business Unit", target: "business_unit", req: false, cardinality: "N:1" },
        { fieldKey: "division", fieldLabel: "Division", target: "division", req: false, cardinality: "N:1" },
        { fieldKey: "assigned_branch_id", fieldLabel: "Branch", target: "branch", req: false, cardinality: "N:1" },
        { fieldKey: "location_name", fieldLabel: "Location", target: "location", req: false, cardinality: "N:1" },
        { fieldKey: "shift_name", fieldLabel: "Shift", target: "shift", req: false, cardinality: "N:1" },
        { fieldKey: "holiday_calendar", fieldLabel: "Holiday Calendar", target: "holiday_calendar", req: false, cardinality: "N:1" },
        { fieldKey: "reporting_manager_id", fieldLabel: "Reporting Manager", target: "employee", req: false, cardinality: "N:1", selfRef: true, optionalCycleSafe: true },
        { fieldKey: "pin_code", fieldLabel: "PIN Code (Auto-Geo)", target: "pin_code", req: false, cardinality: "N:1" },
        { fieldKey: "bank_name", fieldLabel: "Bank Name", target: "bank_master", req: false, cardinality: "N:1" },
        { fieldKey: "payment_mode", fieldLabel: "Payment Mode", target: "payment_mode", req: false, cardinality: "N:1" },
        { fieldKey: "document_type", fieldLabel: "Document Type (Attachments)", target: "document_type", req: false, cardinality: "M:N" },
        { fieldKey: "attachment_type", fieldLabel: "Attachment Type", target: "attachment_type", req: false, cardinality: "M:N" }
      ]
    },
    {
      slug: "admin_rbac",
      code: "ADM-01",
      title: "User / Role / Permission Master",
      group: "01",
      fkTable: "public.erp_users / erp_roles",
      storageType: "shared",
      sharedGroups: ["01"],
      directorySlots: ["User Master", "Role Master", "Permission Master"],
      createMode: "window",
      links: [
        { fieldKey: "company_id", fieldLabel: "Company", target: "company", req: false, cardinality: "M:N" },
        { fieldKey: "branch_id", fieldLabel: "Branch", target: "branch", req: false, cardinality: "M:N" }
      ]
    },
    {
      slug: "gl_account",
      code: "GL-01",
      title: "Chart of Accounts (GL) Master",
      group: "02",
      fkTable: "public.gl_accounts(id)",
      storageType: "dedicated",
      createMode: "window",
      links: [
        { fieldKey: "company_id", fieldLabel: "Company", target: "company", req: true, cardinality: "N:1" },
        { fieldKey: "parent_gl_id", fieldLabel: "Parent Account Group", target: "gl_account", req: false, cardinality: "N:1", selfRef: true, optionalCycleSafe: true },
        { fieldKey: "account_group", fieldLabel: "Account Group", target: "account_group", req: false, cardinality: "N:1" }
      ]
    },
    {
      slug: "tax_classification",
      code: "TCM-01",
      title: "Tax Classification Hub",
      group: "02",
      fkTable: "public.tcm_gst_service_item(id)",
      storageType: "dedicated",
      createMode: "window",
      links: [
        { fieldKey: "company_id", fieldLabel: "Company", target: "company", req: true, cardinality: "N:1" }
      ]
    },
    {
      slug: "gst_rate",
      code: "GST-001",
      title: "GST Rate & HSN/SAC Master",
      group: "02",
      fkTable: "public.tcm_gst_service_item(id)",
      storageType: "shared",
      directorySlots: ["GST Rate Master", "HSN / SAC Master"],
      createMode: "window",
      links: [
        { fieldKey: "company_id", fieldLabel: "Company", target: "company", req: true, cardinality: "N:1" }
      ]
    },
    {
      slug: "tax_tds_tcs",
      code: "TAX-01",
      title: "Income Tax (TDS / TCS) Master",
      group: "02",
      fkTable: "public.tax_section_master(id)",
      storageType: "shared",
      directorySlots: ["TDS Section Master", "TCS Master"],
      createMode: "window",
      links: [
        { fieldKey: "company_id", fieldLabel: "Company", target: "company", req: true, cardinality: "N:1" }
      ]
    },
    {
      slug: "party_master",
      code: "PRT-01",
      title: "Party Master (Unified Partner)",
      group: "03",
      sharedGroups: ["03", "04"],
      fkTable: "public.party_master(party_id)",
      storageType: "shared",
      directorySlots: ["Customer Master", "Consignor Master", "Consignee Master", "Vendor Master", "Transport Contractor Master"],
      createMode: "window",
      links: [
        { fieldKey: "company_id", fieldLabel: "Company", target: "company", req: true, cardinality: "N:1" }
      ]
    },
    {
      slug: "lead_source",
      code: "LSM-01",
      title: "Lead Source Master",
      group: "03",
      fkTable: "public.lead_sources(source_id)",
      storageType: "dedicated",
      createMode: "window",
      links: []
    },
    {
      slug: "vehicle",
      code: "VHC-01",
      title: "Vehicle Master (Basic & Body)",
      group: "05",
      fkTable: "public.erp_vehicles(vehicle_id)",
      storageType: "dedicated",
      createMode: "window",
      links: [
        { fieldKey: "company_id", fieldLabel: "Company", target: "company", req: true, cardinality: "N:1" },
        { fieldKey: "vehicle_category", fieldLabel: "Vehicle Category", target: "vehicle_category", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_type", fieldLabel: "Vehicle Type", target: "vehicle_type", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_make", fieldLabel: "Vehicle Make", target: "vehicle_make", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_model", fieldLabel: "Vehicle Model", target: "vehicle_model", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_variant", fieldLabel: "Vehicle Variant", target: "vehicle_variant", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_body_type", fieldLabel: "Vehicle Body Type", target: "vehicle_body_type", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_goods_type", fieldLabel: "Vehicle Goods Type", target: "vehicle_goods_type", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_usage_type", fieldLabel: "Vehicle Usage Type", target: "vehicle_usage_type", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_status", fieldLabel: "Vehicle Status", target: "vehicle_status", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_ownership_type", fieldLabel: "Vehicle Ownership Type", target: "vehicle_ownership_type", req: false, cardinality: "N:1" },
        { fieldKey: "vehicle_attachment_type", fieldLabel: "Vehicle Attachment Type", target: "vehicle_attachment_type", req: false, cardinality: "N:1" },
        { fieldKey: "reg_pin_code", fieldLabel: "PIN Code (Auto-Geo)", target: "pin_code", req: false, cardinality: "N:1" },
        { fieldKey: "engine_type", fieldLabel: "Engine Type", target: "engine_type", req: false, cardinality: "N:1" },
        { fieldKey: "fuel_type", fieldLabel: "Fuel Type", target: "fuel_type", req: false, cardinality: "N:1" },
        { fieldKey: "transmission_type", fieldLabel: "Transmission Type", target: "transmission_type", req: false, cardinality: "N:1" },
        { fieldKey: "axle_configuration", fieldLabel: "Axle Configuration", target: "axle_configuration", req: false, cardinality: "N:1" },
        { fieldKey: "battery_spec", fieldLabel: "Battery Specification", target: "battery_specification", req: false, cardinality: "N:1" },
        { fieldKey: "tyre_spec", fieldLabel: "Tyre Specification", target: "tyre_specification", req: false, cardinality: "N:1" },
        { fieldKey: "owner_id_ref", fieldLabel: "Owner ID Reference", target: "party_master", req: false, cardinality: "N:1" },
        { fieldKey: "fleet_owner_ref", fieldLabel: "Fleet Owner Reference", target: "party_transporter", req: false, cardinality: "N:1" },
        { fieldKey: "vendor_ref", fieldLabel: "Vendor Reference", target: "party_vendor", req: false, cardinality: "N:1" },
        { fieldKey: "insurance_company", fieldLabel: "Insurance Company", target: "insurance_provider", req: false, cardinality: "N:1" },
        { fieldKey: "insurance_type", fieldLabel: "Insurance Type", target: "insurance_type", req: false, cardinality: "N:1" },
        { fieldKey: "fastag_bank", fieldLabel: "FASTag Bank", target: "fastag_bank", req: false, cardinality: "N:1" },
        { fieldKey: "current_branch", fieldLabel: "Current Branch", target: "branch", req: false, cardinality: "N:1" },
        { fieldKey: "current_location", fieldLabel: "Current Location", target: "location", req: false, cardinality: "N:1" },
        { fieldKey: "assigned_driver", fieldLabel: "Assigned Driver", target: "driver", req: false, cardinality: "N:1" },
        { fieldKey: "assigned_bu", fieldLabel: "Assigned Business Unit", target: "business_unit", req: false, cardinality: "N:1" },
        { fieldKey: "assigned_dept", fieldLabel: "Assigned Department", target: "department", req: false, cardinality: "N:1" },
        { fieldKey: "loan_provider", fieldLabel: "Loan / Finance Provider", target: "bank_master", req: false, cardinality: "N:1" }
      ]
    },
  ];

  // Role-specific lookup aliases pointing to unified Party Master (PRT-01) and Driver/Employee (EMP-01)
  const TARGET_ALIASES = {
    party_customer: { canonicalSlug: "party_master", code: "PRT-01", title: "Customer (Party) Master", roleCode: "CUSTOMER", fkTable: "public.party_master(party_id)" },
    party_vendor: { canonicalSlug: "party_master", code: "PRT-01", title: "Vendor / Supplier (Party) Master", roleCode: "SUPPLIER", fkTable: "public.party_master(party_id)" },
    party_consignor: { canonicalSlug: "party_master", code: "PRT-01", title: "Consignor (Party) Master", roleCode: "CONSIGNOR", fkTable: "public.party_master(party_id)" },
    party_consignee: { canonicalSlug: "party_master", code: "PRT-01", title: "Consignee (Party) Master", roleCode: "CONSIGNEE", fkTable: "public.party_master(party_id)" },
    party_transporter: { canonicalSlug: "party_master", code: "PRT-01", title: "Transporter (Party) Master", roleCode: "TRANSPORTER", fkTable: "public.party_master(party_id)" },
    driver: { canonicalSlug: "employee", code: "EMP-01", title: "Driver / Employee Master", fkTable: "public.employees(employee_id)" }
  };

  // Standard Masters shared across two groups in the Master Directory / relationship graph (without duplication)
  const STD_SHARED_GROUPS = {
    insurance_provider: ["04", "06"],
    fuel_type: ["05", "09"],
    warehouse: ["12", "14"],
    location: ["08", "14"]
  };
  // Exact extra cross-group directory slots rendered in erp-forms.js standardMasterGroups (total = 217)
  const STD_DIR_EXTRA_SLOTS = {
    insurance_provider: 1,
    fuel_type: 1,
    warehouse: 1
  };

  // Friendly/shorthand keys mapping to canonical slugs or TARGET_ALIASES
  const FRIENDLY_ALIASES = {
    pincode: "pin_code",
    pin: "pin_code",
    bank: "bank_master",
    holiday: "holiday_calendar",
    dept: "department",
    desig: "designation",
    bu: "business_unit",
    div: "division",
    loc: "location",
    emp: "employee",
    doc_type: "document_type",
    attach_type: "attachment_type",
    pay_mode: "payment_mode",
    customer: "party_customer",
    vendor: "party_vendor",
    supplier: "party_vendor",
    consignor: "party_consignor",
    consignee: "party_consignee",
    transporter: "party_transporter",
    party: "party_master",
    branch_master: "branch",
    company_master: "company",
    gl: "gl_account",
    tds: "tax_tds_tcs",
    tcs: "tax_tds_tcs",
    gst: "gst_rate",
    hsn: "gst_rate",
    sac: "gst_rate",
    lead_source_master: "lead_source",
    vehicle_master: "vehicle",
    rbac: "admin_rbac",
    user_master: "admin_rbac",
    role_master: "admin_rbac",
    permission_master: "admin_rbac"
  };

  function compactCode(val) {
    return String(val || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function resolveCanonicalTarget(target) {
    if (!target) return null;
    const raw = String(target).trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    const upper = raw.toUpperCase();
    const compact = compactCode(raw);

    // 1. Direct TARGET_ALIASES match (exact or lowercase)
    const directAlias = TARGET_ALIASES[raw] || TARGET_ALIASES[lower];
    if (directAlias) {
      return {
        rawTarget: raw,
        canonicalSlug: directAlias.canonicalSlug,
        aliasTitle: directAlias.title,
        roleCode: directAlias.roleCode || null
      };
    }

    // 2. Friendly/shorthand alias match (e.g. pincode, bank, holiday, customer)
    const friendlyKey = FRIENDLY_ALIASES[lower];
    if (friendlyKey) {
      const aliasMeta = TARGET_ALIASES[friendlyKey];
      if (aliasMeta) {
        return {
          rawTarget: raw,
          canonicalSlug: aliasMeta.canonicalSlug,
          aliasTitle: aliasMeta.title,
          roleCode: aliasMeta.roleCode || null
        };
      }
      return { rawTarget: raw, canonicalSlug: friendlyKey, aliasTitle: null, roleCode: null };
    }

    // 3. Match Standard Masters by slug, dashed code, or compact code
    const std = getStdSchema?.();
    if (std) {
      if (std.BY_SLUG?.[raw]) {
        return { rawTarget: raw, canonicalSlug: raw, aliasTitle: null, roleCode: null };
      }
      if (std.BY_SLUG?.[lower]) {
        return { rawTarget: raw, canonicalSlug: lower, aliasTitle: null, roleCode: null };
      }
      if (std.BY_CODE?.[upper]) {
        const sc = std.BY_CODE[upper];
        return { rawTarget: raw, canonicalSlug: sc.slug, aliasTitle: null, roleCode: null };
      }
      if (compact && Array.isArray(std.SCHEMAS)) {
        const hit = std.SCHEMAS.find((s) => compactCode(s.code) === compact);
        if (hit) {
          return { rawTarget: raw, canonicalSlug: hit.slug, aliasTitle: null, roleCode: null };
        }
      }
    }

    // 4. Match Core Masters by slug, dashed code, or compact code
    const coreHit = CORE_MASTERS.find(
      (m) => m.slug === lower || m.code.toUpperCase() === upper || (compact && compactCode(m.code) === compact)
    );
    if (coreHit) {
      return { rawTarget: raw, canonicalSlug: coreHit.slug, aliasTitle: null, roleCode: null };
    }

    // 5. Default fallback (preserves original slug for backend/edge inspection)
    return { rawTarget: raw, canonicalSlug: lower, aliasTitle: null, roleCode: null };
  }

  function getCreateCapability(target) {
    const res = resolveCanonicalTarget(target);
    if (!res) return { allowed: false, mode: "none", target, reason: "Unknown target" };
    const canon = res.canonicalSlug;
    const std = getStdSchema?.();
    if (std?.BY_SLUG?.[canon]) {
      const sc = std.BY_SLUG[canon];
      return {
        allowed: true,
        mode: "modal",
        target,
        canonicalSlug: canon,
        code: sc.code,
        title: sc.title,
        slug: sc.slug,
        endpoint: `/api/std-masters/${sc.slug}`
      };
    }
    const core = CORE_MASTERS.find((m) => m.slug === canon);
    if (core) {
      return {
        allowed: true,
        mode: core.createMode === "modal" ? "modal" : "window",
        target,
        canonicalSlug: canon,
        code: core.code,
        title: res.aliasTitle || core.title,
        slug: core.slug,
        roleCode: res.roleCode || null,
        endpoint:
          canon === "department" ? "/api/department-master"
            : canon === "employee" ? "/api/emp-master"
              : null
      };
    }
    return { allowed: false, mode: "none", target, reason: "Target not registered" };
  }

  /**
   * Builds the complete Master Relationship Graph dynamically from real schemas.
   */
  function buildGraph() {
    const std = getStdSchema?.();
    const schemas = Array.isArray(std?.SCHEMAS) ? std.SCHEMAS : [];

    const masters = [];
    const bySlug = new Map();
    const byCode = new Map();

    // 1. Register Core Dedicated / Shared Masters
    for (const cm of CORE_MASTERS) {
      const node = {
        slug: cm.slug,
        code: cm.code,
        title: cm.title,
        group: cm.group,
        groupName: GROUP_NAMES[cm.group] || `Group ${cm.group}`,
        sharedGroups: Array.isArray(cm.sharedGroups) && cm.sharedGroups.length ? [...new Set(cm.sharedGroups)] : [cm.group],
        directorySlots: cm.directorySlots || [cm.title],
        storageType: cm.storageType,
        isExternal: true,
        fkTable: cm.fkTable,
        createMode: cm.createMode,
        fieldCount: cm.links.length,
        parents: [],
        children: [],
        isShared: false,
        role: "independent"
      };
      masters.push(node);
      bySlug.set(node.slug, node);
      byCode.set(node.code, node);
    }

    // 2. Register all 194 Standard Masters dynamically from std-masters-schema.js
    for (const sc of schemas) {
      const sg = STD_SHARED_GROUPS[sc.slug] || [sc.group];
      const node = {
        slug: sc.slug,
        code: sc.code,
        title: sc.title,
        group: sc.group,
        groupName: GROUP_NAMES[sc.group] || `Group ${sc.group}`,
        sharedGroups: sg,
        directorySlots: [sc.title],
        storageType: sg.length > 1 ? "shared" : "std",
        isExternal: false,
        fkTable: `public.erp_std_master_records(${sc.slug})`,
        createMode: "modal",
        fieldCount: (sc.fields || []).length,
        parents: [],
        children: [],
        isShared: sg.length > 1,
        role: "independent"
      };
      masters.push(node);
      bySlug.set(node.slug, node);
      byCode.set(node.code, node);
    }

    // 3. Build ALL real directed edges: Child (source) -> Parent (target)
    const edges = [];
    let edgeSeq = 1;

    const addEdge = (sourceNode, link) => {
      const resolved = resolveCanonicalTarget(link.target);
      if (!resolved) return;
      const targetNode = bySlug.get(resolved.canonicalSlug);
      if (!targetNode) return;

      const cap = getCreateCapability(link.target);
      const isPinTarget = targetNode.slug === "pin_code";
      const edge = {
        id: `E-${String(edgeSeq++).padStart(4, "0")}`,
        sourceSlug: sourceNode.slug,
        sourceCode: sourceNode.code,
        sourceTitle: sourceNode.title,
        sourceGroup: sourceNode.group,
        targetRaw: link.target,
        targetSlug: targetNode.slug,
        targetCode: targetNode.code,
        targetTitle: resolved.aliasTitle || targetNode.title,
        targetGroup: targetNode.group,
        fieldKey: link.fieldKey,
        fieldLabel: link.fieldLabel,
        required: Boolean(link.req),
        cardinality: link.cardinality || "N:1",
        selfRef: Boolean(link.selfRef || sourceNode.slug === targetNode.slug),
        optionalCycleSafe: Boolean(link.optionalCycleSafe),
        crossGroup: sourceNode.group !== targetNode.group,
        fkTable: targetNode.fkTable,
        roleCode: resolved.roleCode || null,
        canCreateParent: Boolean(cap.allowed),
        createMode: cap.mode,
        ...(isPinTarget
          ? {
              relationNote:
                "DB-only link to PIN-01 (Tier 1 Root). Zero external API calls from child form or Excel upload — City, District, State, GST State Code, Country & Currency auto-fill from PostgreSQL PIN-01."
            }
          : {})
      };
      edges.push(edge);
      sourceNode.parents.push(edge);
      if (!edge.selfRef) {
        targetNode.children.push(edge);
      } else {
        targetNode.children.push({ ...edge, isSelfChild: true });
      }
    };

    // Add core master edges
    for (const cm of CORE_MASTERS) {
      const src = bySlug.get(cm.slug);
      for (const link of cm.links || []) addEdge(src, link);
    }

    // Add all Standard Master edges derived straight from f.lookup
    for (const sc of schemas) {
      const src = bySlug.get(sc.slug);
      for (const f of sc.fields || []) {
        if (!f.lookup) continue;
        addEdge(src, {
          fieldKey: f.key,
          fieldLabel: f.label || f.key,
          target: f.lookup,
          req: Boolean(f.req),
          cardinality: f.type === "multicombo" ? "M:N" : "N:1",
          selfRef: f.lookup === sc.slug
        });
      }
    }

    // 3b. Automatically detect ALL self-loops & 2-node cycles and mark optional edges cycle-safe
    const pairKeySet = new Set(edges.map((e) => `${e.sourceSlug}->${e.targetSlug}`));
    for (const e of edges) {
      if (e.selfRef && !e.required) {
        e.optionalCycleSafe = true;
      } else if (!e.selfRef && pairKeySet.has(`${e.targetSlug}->${e.sourceSlug}`) && !e.required) {
        e.optionalCycleSafe = true;
      }
    }

    // 4. Compute role & shared flags automatically from actual graph topology
    for (const node of masters) {
      const nonSelfChildren = node.children.filter((e) => !e.selfRef);
      const nonSelfParents = node.parents.filter((e) => !e.selfRef);
      if (nonSelfParents.length > 0 && nonSelfChildren.length > 0) node.role = "bridge";
      else if (nonSelfChildren.length > 0) node.role = "parent";
      else if (nonSelfParents.length > 0) node.role = "child";
      else node.role = "independent";

      const referencingMasters = new Set(nonSelfChildren.map((e) => e.sourceSlug));
      node.dependentMasterCount = referencingMasters.size;
      node.parentMasterCount = new Set(nonSelfParents.map((e) => e.targetSlug)).size;
      node.isShared = node.sharedGroups.length > 1 || referencingMasters.size >= 2 || node.directorySlots.length > 1;
    }

    const groups = Object.entries(GROUP_NAMES).map(([num, name]) => {
      const members = masters.filter((m) => m.group === num || m.sharedGroups.includes(num));
      return { num, name, count: members.length, primaryCount: masters.filter((m) => m.group === num).length };
    });

    const summary = {
      totalGroups: Object.keys(GROUP_NAMES).length,
      totalUniqueMasters: masters.length,
      totalDirectoryEntries: masters.reduce((acc, m) => acc + Math.max(1, m.directorySlots.length) + (STD_DIR_EXTRA_SLOTS[m.slug] || 0), 0),
      prescribedTarget: 225,
      actualStdMasters: schemas.length,
      actualCoreMasters: CORE_MASTERS.length,
      totalRelationships: edges.length,
      mandatoryRelationships: edges.filter((e) => e.required).length,
      optionalRelationships: edges.filter((e) => !e.required).length,
      crossGroupRelationships: edges.filter((e) => e.crossGroup).length,
      sharedMasters: masters.filter((m) => m.isShared).length,
      rootParents: masters.filter((m) => m.role === "parent").length,
      bridgeMasters: masters.filter((m) => m.role === "bridge").length,
      leafChildren: masters.filter((m) => m.role === "child").length,
      independentMasters: masters.filter((m) => m.role === "independent").length
    };

    const byTarget = {};
    for (const [alias, meta] of Object.entries(TARGET_ALIASES)) {
      byTarget[alias] = bySlug.get(meta.canonicalSlug) || null;
    }
    for (const m of masters) {
      byTarget[m.slug] = m;
    }

    return { summary, groups, masters, edges, bySlug, byCode, byTarget };
  }

  function getMasterProfile(codeOrSlug) {
    const g = buildGraph();
    const key = String(codeOrSlug || "").trim();
    const resolved = resolveCanonicalTarget(key);
    const canon = resolved?.canonicalSlug || key;
    const node =
      g.bySlug.get(canon) ||
      g.bySlug.get(key) ||
      g.byCode.get(key.toUpperCase()) ||
      g.byTarget[key] ||
      g.byTarget[canon] ||
      null;
    if (!node) return null;
    return {
      master: node,
      parents: node.parents,
      children: node.children
    };
  }

  function serializeGraph(graph) {
    const g = graph || buildGraph();
    return {
      summary: g.summary,
      groups: g.groups,
      masters: g.masters.map((m) => ({
        slug: m.slug,
        code: m.code,
        title: m.title,
        group: m.group,
        groupName: m.groupName,
        sharedGroups: m.sharedGroups,
        directorySlots: m.directorySlots,
        storageType: m.storageType,
        isExternal: m.isExternal,
        fkTable: m.fkTable,
        createMode: m.createMode,
        fieldCount: m.fieldCount,
        isShared: m.isShared,
        role: m.role,
        dependentMasterCount: m.dependentMasterCount,
        parentMasterCount: m.parentMasterCount,
        counts: m.counts || null
      })),
      edges: g.edges
    };
  }

  /**
   * Computes crisp top-to-bottom Organogram tiers (Tier 1 Root Parents -> Tier 2 Middle -> Tier 3 Downstream)
   * for a single Master Group using only intra-group edges and ignoring optional cycle-safe back-edges.
   */
  function computeGroupHierarchy(graph, groupCode) {
    const g = graph || buildGraph();
    const members = g.masters.filter((m) => m.group === groupCode || (Array.isArray(m.sharedGroups) && m.sharedGroups.includes(groupCode)));
    const memberSet = new Set(members.map((m) => m.slug));
    const intraEdges = g.edges.filter(
      (e) => memberSet.has(e.sourceSlug) && memberSet.has(e.targetSlug) && !e.selfRef
    );
    // Use non-cycle-safe edges first for clean top-down parent -> child layering
    const dagEdges = intraEdges.filter((e) => !e.optionalCycleSafe);
    const parentMap = new Map(); // childSlug -> Set(parentSlug)
    const childMap = new Map();  // parentSlug -> Set(childSlug)
    members.forEach((m) => {
      parentMap.set(m.slug, new Set());
      childMap.set(m.slug, new Set());
    });
    dagEdges.forEach((e) => {
      parentMap.get(e.sourceSlug).add(e.targetSlug);
      childMap.get(e.targetSlug).add(e.sourceSlug);
    });

    // Kahn-style longest-path depth (capped safely against any remaining cycle)
    const depth = new Map();
    members.forEach((m) => depth.set(m.slug, 0));
    for (let pass = 0; pass < members.length; pass++) {
      let changed = false;
      for (const e of dagEdges) {
        const nextD = Math.min(4, (depth.get(e.targetSlug) || 0) + 1);
        if (nextD > (depth.get(e.sourceSlug) || 0)) {
          depth.set(e.sourceSlug, nextD);
          changed = true;
        }
      }
      if (!changed) break;
    }

    // Group into clean visual tiers (0..maxTier)
    let maxTier = 0;
    depth.forEach((d) => { if (d > maxTier) maxTier = d; });
    const tiers = [];
    for (let t = 0; t <= maxTier; t++) {
      const items = members
        .filter((m) => (depth.get(m.slug) || 0) === t)
        .sort((a, b) => (childMap.get(b.slug).size - childMap.get(a.slug).size) || a.code.localeCompare(b.code));
      if (items.length) tiers.push(items);
    }

    return { groupCode, members, intraEdges, dagEdges, tiers, depth };
  }

  /**
   * Builds plain-language, beginner-friendly Guide & Relationship copy for any ERP master.
   * Works identically in Node.js and browser.
   */
  function buildPlainLanguageGuide(codeOrSlug, graph) {
    const g = graph || buildGraph();
    const profile = getMasterProfile(codeOrSlug);
    if (!profile || !profile.master) return null;
    const m = profile.master;
    const nonSelfParents = (profile.parents || []).filter((e) => !e.selfRef);
    const nonSelfChildren = (profile.children || []).filter((e) => !e.selfRef);
    const std = getStdSchema?.();
    const sc = std?.BY_SLUG?.[m.slug] || null;
    const mandatoryLabels = (sc?.fields || []).filter((f) => f.req).map((f) => f.label || f.key);
    const isPinRoot = m.slug === "pin_code";

    const parentNames = nonSelfParents.map((p) => `${p.targetCode} (${p.targetTitle})`);
    const childNames = nonSelfChildren.map((c) => `${c.sourceCode} (${c.sourceTitle})`);

    const purpose = isPinRoot
      ? "This is the single master list of Indian PIN codes, post offices, cities, districts, and states used across the whole ERP. Every other form reads location details straight from here so nobody types city or state names differently."
      : `This screen keeps the master list of ${m.title.replace(/ Master$/i, "").toLowerCase()} records used across ${m.groupName}. Save a record once here so dropdowns on connected forms stay accurate and consistent.`;

    const steps = [];
    if (nonSelfParents.length) {
      steps.push(`Step 1 — Check parent list(s) first: Make sure you already have active records in ${parentNames.slice(0, 4).join(", ")}${parentNames.length > 4 ? ` and ${parentNames.length - 4} more` : ""}.`);
    } else {
      steps.push(`Step 1 — Start directly: This list does not depend on any earlier master, so click New / Add Record right away.`);
    }
    steps.push(
      `Step 2 — Fill the required (*) fields: ${mandatoryLabels.length ? `Enter ${mandatoryLabels.slice(0, 6).join(", ")}${mandatoryLabels.length > 6 ? ", etc." : ""}.` : "Fill the code, name, and keep Status set to ACTIVE."}${isPinRoot ? " You can use the online PIN fetch inside PIN-01 or the Admin Bulk Seeder." : ""}`
    );
    steps.push(`Step 3 — Save (or Bulk Upload): Click Save to store the record immediately. For many rows, download the Excel Template, fill rows starting at Row 2, and upload it back.`);

    const afterSave = nonSelfChildren.length
      ? `Right after saving an ACTIVE record here, it becomes selectable inside: ${childNames.slice(0, 6).join(", ")}${childNames.length > 6 ? ` (+${childNames.length - 6} more screens)` : ""}.`
      : `Right after saving, this record is stored in your company register and ready for operational entries and reports.`;

    return {
      code: m.code,
      title: m.title,
      purpose,
      steps,
      afterSave,
      comesFrom: nonSelfParents.slice(0, 8).map((p) => ({
        code: p.targetCode,
        slug: p.targetSlug,
        title: p.targetTitle,
        fieldLabel: p.fieldLabel,
        required: Boolean(p.required)
      })),
      feedsInto: nonSelfChildren.slice(0, 8).map((c) => ({
        code: c.sourceCode,
        slug: c.sourceSlug,
        title: c.sourceTitle,
        fieldLabel: c.fieldLabel
      })),
      flowText: `${parentNames.length ? parentNames.slice(0, 3).join(", ") : "Direct Entry (No parent needed)"} → ${m.code} (${m.title}) → ${childNames.length ? childNames.slice(0, 3).join(", ") : "Reports & Transactions"}`
    };
  }

  return {
    GROUP_NAMES,
    CORE_MASTERS,
    TARGET_ALIASES,
    resolveCanonicalTarget,
    getCreateCapability,
    buildGraph,
    serializeGraph,
    getMasterProfile,
    computeGroupHierarchy,
    buildPlainLanguageGuide
  };
});
