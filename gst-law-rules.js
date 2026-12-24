"use strict";

// Single source of truth for GST-001 legal classifications, Schedule I/II/III,
// Valuation Rules, PoS Rules, e-Invoice/e-Way Bill rules, and strict server/client validation.

const OUTWARD_NATURES = [
  {
    code: "OUT_31A_TAXABLE",
    label: "(a) Outward Taxable supplies (other than zero rated, nil rated and exempted)",
    shortLabel: "3.1(a) Normal Taxable",
    allowZeroRated: false,
    allowTaxRate: true,
    isNonGst: false,
    defaultEinvoiceType: "B2B"
  },
  {
    code: "OUT_31B_ZERO_RATED",
    label: "(b) Outward Taxable supplies (zero rated)",
    shortLabel: "3.1(b) Zero Rated",
    allowZeroRated: true,
    allowTaxRate: true,
    isNonGst: false,
    defaultEinvoiceType: "EXPWOP"
  },
  {
    code: "OUT_31C_NIL_EXEMPT",
    label: "(c) Other Outward Taxable supplies (Nil rated, exempted)",
    shortLabel: "3.1(c) Nil / Exempted",
    allowZeroRated: false,
    allowTaxRate: false,
    isNonGst: false,
    defaultEinvoiceType: "EXEMPT"
  },
  {
    code: "OUT_31E_NON_GST",
    label: "(e) Non-GST Outward supplies",
    shortLabel: "3.1(e) Non-GST",
    allowZeroRated: false,
    allowTaxRate: false,
    isNonGst: true,
    defaultEinvoiceType: "NA"
  }
];

const ZERO_RATED_TYPES = [
  { code: "NOT_APPLICABLE", label: "Not Applicable" },
  { code: "WITH_PAYMENT", label: "With Payment of Tax (IGST)" },
  { code: "WITHOUT_PAYMENT_LUT", label: "Without Payment of Tax (Bond / LUT)" }
];

const EXPORT_SEZ_TYPES = [
  { code: "NOT_APPLICABLE", label: "Not Applicable" },
  { code: "EXPORT_GOODS", label: "Export of Goods" },
  { code: "EXPORT_SERVICES", label: "Export of Services" },
  { code: "SEZ_DEVELOPER", label: "Supply to SEZ Developer" },
  { code: "SEZ_UNIT", label: "Supply to SEZ Unit" },
  { code: "DEEMED_EXPORT", label: "Deemed Export (Sec 147)" }
];

// Exact wording from user's GSTR-3B Table 4(A) specification
const ITC_AVAILABLE_OPTIONS = [
  { code: "4A1_IMPORT_GOODS", label: "(1) Import of goods", impliesRcm: true },
  { code: "4A2_IMPORT_SERVICES", label: "(2) Import of services", impliesRcm: true },
  { code: "4A3_RCM", label: "(3) Inward supplies liable to reverse charge (other than 1 & 2 above)", impliesRcm: true },
  { code: "4A4_ISD", label: "(4) Inward supplies from ISD", impliesRcm: false },
  { code: "4A5_ALL_OTHER", label: "(5) All other ITC", impliesRcm: false }
];

// Exact wording from user's GSTR-3B Table 4(B) specification
// Note: (6) Non GST supply is lifted to Question #1 at the top of the Inward form.
const ITC_REVERSED_OPTIONS = [
  { code: "NONE", label: "None (No Reversal)" },
  { code: "4B1_RULE_38", label: "(1) As per rules 38 of CGST Rules" },
  { code: "4B1_RULE_42", label: "(3) As per rules 42 of CGST Rules" },
  { code: "4B1_RULE_43", label: "(4) As per rules 43 of CGST Rules" },
  { code: "4B1_SEC_17_5", label: "(5) As per rules 17(5) of CGST Rules" },
  { code: "4B2_OTHERS", label: "(2) Others" }
];

// Separate reference for Transaction-Level / Reconciliation items (NOT master-mapped)
const TRANSACTION_LEVEL_ITC_NOTES = [
  {
    code: "4D1_RECLAIMED",
    table: "GSTR-3B Table 4(D)(1)",
    title: "(1) ITC reclaimed which was reversed under Table 4(B)(2) in earlier tax period",
    stage: "TRANSACTION / RECONCILIATION LEVEL",
    handling: "Handled in the GST Checking / GSTR-3B & IMS Reconciliation screen based on earlier period reversal register — NOT mapped statically in master."
  },
  {
    code: "4D2_INELIGIBLE_16_4_POS",
    table: "GSTR-3B Table 4(D)(2)",
    title: "(2) Ineligible ITC under section 16(4) & ITC restricted due to PoS rules",
    stage: "TRANSACTION / RECONCILIATION LEVEL",
    handling: "Auto-flagged dynamically when invoice date crosses Sec 16(4) time limit or when supplier state ≠ PoS ≠ company state — NOT mapped statically in master."
  }
];

const SCHEDULE_REFS = [
  {
    code: "NORMAL_SEC_7",
    label: "Normal Supply (Sec 7(1) CGST Act)",
    appliesTo: "BOTH",
    scope: "Standard supply for consideration in the course or furtherance of business.",
    subItems: []
  },
  {
    code: "SCHEDULE_I",
    label: "Schedule I — Supply without Consideration",
    appliesTo: "BOTH",
    scope: "Treated as supply even when made without consideration (Sec 7(1)(c)).",
    subItems: [
      "I(1) Permanent transfer/disposal of business assets where ITC was availed",
      "I(2) Supply between related persons or distinct persons (branch/stock transfer)",
      "I(3) Supply of goods between Principal and Agent",
      "I(4) Import of services from related person / establishment outside India"
    ]
  },
  {
    code: "SCHEDULE_II",
    label: "Schedule II — Classification as Goods or Services",
    appliesTo: "SERVICES",
    scope: "Deems specified activities to be supply of GOODS or supply of SERVICES (Sec 7(1A)).",
    subItems: [
      "II(1)(a) Transfer of title in goods → Supply of GOODS",
      "II(1)(b) Transfer of right in goods without title → Supply of SERVICES",
      "II(2)(a) Lease, tenancy, easement, licence to occupy land → Supply of SERVICES",
      "II(2)(b) Lease or letting out of building (incl. warehouse/godown) → Supply of SERVICES",
      "II(3) Treatment or process applied to another person's goods (job work) → Supply of SERVICES",
      "II(4)(a) Goods transferred permanently from business → Supply of GOODS",
      "II(5)(a) Renting of immovable property → Supply of SERVICES",
      "II(5)(b) Construction of complex/building/civil structure → Supply of SERVICES",
      "II(5)(e) Agreeing to tolerate an act / refrain (demurrage, detention, penalty) → Supply of SERVICES",
      "II(5)(f) Transfer of right to use any goods → Supply of SERVICES",
      "II(6)(a) Works contract (Sec 2(119)) → Composite Supply of SERVICES",
      "II(6)(b) Restaurant / catering / food & drink → Composite Supply of SERVICES"
    ]
  },
  {
    code: "SCHEDULE_III",
    label: "Schedule III — Neither Goods nor Services (Out of Scope)",
    appliesTo: "BOTH",
    scope: "Activities neither treated as supply of goods nor services (non-taxable, outside GST).",
    subItems: [
      "III(1) Services by an employee to the employer",
      "III(2) Services by any court or Tribunal",
      "III(3) Functions performed by MPs, MLAs, Panchayats & constitutional posts",
      "III(4) Funeral, burial, crematorium or mortuary services",
      "III(5) Sale of land & completed building",
      "III(6) Actionable claims (other than specified actionable claims)",
      "III(7) Merchanting trade (supply from non-taxable to non-taxable territory)",
      "III(8) High-sea sales / warehoused goods before clearance for home consumption"
    ]
  }
];

const VALUATION_RULES = [
  {
    code: "SEC_15_1_TRANSACTION_VALUE",
    label: "Sec 15(1) — Transaction Value (Default)",
    tier: "DEFAULT",
    scope: "Price actually paid or payable where supplier & recipient are unrelated and price is sole consideration.",
    implLevel: "DIRECT (Auto Applied)"
  },
  {
    code: "RULE_27_NON_MONETARY",
    label: "Rule 27 — Consideration Not Wholly in Money",
    tier: "SPECIAL",
    scope: "Open Market Value → Like kind & quality → Rule 30 (110% Cost) / Rule 31.",
    implLevel: "TRANSACTION SPECIAL TAB"
  },
  {
    code: "RULE_28_RELATED_DISTINCT",
    label: "Rule 28 — Related / Distinct Persons (Stock Transfer)",
    tier: "SPECIAL",
    scope: "Open Market Value; if recipient eligible for full ITC, declared invoice value deemed OMV.",
    implLevel: "TRANSACTION SPECIAL TAB"
  },
  {
    code: "RULE_29_AGENT",
    label: "Rule 29 — Supply through Principal / Agent",
    tier: "SPECIAL",
    scope: "OMV or 90% of price charged by recipient to unrelated customer.",
    implLevel: "TRANSACTION SPECIAL TAB"
  },
  {
    code: "RULE_30_COST_METHOD",
    label: "Rule 30 — Cost-Based Valuation (110%)",
    tier: "SPECIAL",
    scope: "110% of cost of production, manufacture, or provision of such services.",
    implLevel: "TRANSACTION SPECIAL TAB"
  },
  {
    code: "RULE_31_RESIDUAL",
    label: "Rule 31 — Residual Method (Best Judgement)",
    tier: "SPECIAL",
    scope: "Reasonable means consistent with Sec 15 principles when Rules 27–30 cannot determine value.",
    implLevel: "TRANSACTION SPECIAL TAB"
  },
  {
    code: "RULE_32_SPECIAL_SUPPLIES",
    label: "Rule 32 — Special Supplies (FX, Air Travel, Second-hand)",
    tier: "SPECIAL",
    scope: "Prescribed margin/percentage valuation for forex, air tickets, life insurance, buying/selling second-hand goods.",
    implLevel: "TRANSACTION SPECIAL TAB"
  },
  {
    code: "RULE_33_PURE_AGENT",
    label: "Rule 33 — Pure Agent Reimbursement Exclusion",
    tier: "SPECIAL",
    scope: "Excludes third-party statutory charges/expenses reimbursed at actuals as Pure Agent (e.g. customs, port, toll).",
    implLevel: "TRANSACTION SPECIAL TAB"
  },
  {
    code: "RULE_34_FX_RATE",
    label: "Rule 34 — Rate of Exchange for Foreign Currency",
    tier: "SPECIAL",
    scope: "CBIC notified rate (goods) / GAAP rate (services) as on date of time of supply.",
    implLevel: "TRANSACTION SPECIAL TAB"
  },
  {
    code: "RULE_35_INCLUSIVE_TAX",
    label: "Rule 35 — Tax-Inclusive Price Back-Calculation",
    tier: "SPECIAL",
    scope: "GST = (Value inclusive of tax × Tax Rate %) ÷ (100 + Tax Rate %).",
    implLevel: "DIRECT (Auto Toggle)"
  }
];

const DEFAULT_POS_RULES = [
  {
    rule_code: "POS-G-10A",
    section_ref: "IGST Sec 10(1)(a)",
    supply_type: "GOODS",
    scenario_name: "Supply involving movement of goods (Domestic)",
    pos_determined_by: "Location where movement of goods terminates for delivery",
    auto_treatment: "IF Branch State = Delivery State → CGST+SGST, ELSE IGST",
    ledger_trigger: "Customer / Consignee Shipping State vs Company Branch State"
  },
  {
    rule_code: "POS-G-10B",
    section_ref: "IGST Sec 10(1)(b)",
    supply_type: "GOODS",
    scenario_name: "Bill-to Ship-to supply of goods",
    pos_determined_by: "Principal place of business of the third person (Bill-to party)",
    auto_treatment: "IF Branch State = Bill-to Party State → CGST+SGST, ELSE IGST",
    ledger_trigger: "Customer Billing GSTIN State vs Company Branch State"
  },
  {
    rule_code: "POS-G-10C",
    section_ref: "IGST Sec 10(1)(c)",
    supply_type: "GOODS",
    scenario_name: "No movement of goods (Ex-works / Counter)",
    pos_determined_by: "Location of goods at the time of delivery to recipient",
    auto_treatment: "IF Branch State = Pickup Location State → CGST+SGST, ELSE IGST",
    ledger_trigger: "Warehouse / Dispatch Branch State"
  },
  {
    rule_code: "POS-G-11",
    section_ref: "IGST Sec 11",
    supply_type: "GOODS",
    scenario_name: "Import / Export of Goods",
    pos_determined_by: "Import: Location of importer · Export: Location outside India",
    auto_treatment: "ALWAYS IGST / Zero-Rated (LUT or With Payment)",
    ledger_trigger: "Party Country ≠ India (Customer / Supplier Ledger)"
  },
  {
    rule_code: "POS-S-12-2",
    section_ref: "IGST Sec 12(2)",
    supply_type: "SERVICES",
    scenario_name: "General Services (B2B / B2C Default)",
    pos_determined_by: "Registered: Location of recipient · Unregistered: Address on record / Supplier location",
    auto_treatment: "IF Branch State = Recipient State → CGST+SGST, ELSE IGST",
    ledger_trigger: "Customer / Supplier GSTIN State Code (First 2 Digits)"
  },
  {
    rule_code: "POS-S-12-3",
    section_ref: "IGST Sec 12(3)",
    supply_type: "SERVICES",
    scenario_name: "Immovable Property / Warehouse / Godown Services",
    pos_determined_by: "Location of the immovable property / warehouse",
    auto_treatment: "IF Branch State = Property State → CGST+SGST, ELSE IGST",
    ledger_trigger: "Warehouse / Site State vs Company Branch State"
  },
  {
    rule_code: "POS-S-12-8",
    section_ref: "IGST Sec 12(8)",
    supply_type: "SERVICES",
    scenario_name: "Transportation of Goods (GTA / Logistics Freight)",
    pos_determined_by: "Registered: Location of recipient · Unregistered: Where goods are handed over",
    auto_treatment: "IF Branch State = Recipient (or Handover) State → CGST+SGST, ELSE IGST",
    ledger_trigger: "B2B: Billing Party State · B2C: Consignor Loading State"
  },
  {
    rule_code: "POS-S-13",
    section_ref: "IGST Sec 13",
    supply_type: "SERVICES",
    scenario_name: "Cross-Border Services (Import / Export of Services)",
    pos_determined_by: "Location of recipient (subject to Sec 13(3)-(13) exceptions)",
    auto_treatment: "Import: IGST (RCM 4(A)(2)) · Export: Zero-Rated (LUT / With Payment)",
    ledger_trigger: "Party Country ≠ India (Customer / Supplier Ledger)"
  }
];

const DEFAULT_EE_RULES = [
  {
    category: "EINVOICE",
    rule_code: "EINV-B2B",
    rule_name: "B2B Taxable Invoice (IRN + QR Required)",
    applies_when: "Registered recipient (GSTIN present) & Tax Invoice / Debit / Credit Note",
    portal_code: "B2B",
    threshold_rule: "AATO ≥ ₹5 Cr (aggregate PAN turnover)",
    exemption_note: "GTA (Goods Transport Agency) exempt under Notification 13/2020-CT."
  },
  {
    category: "EINVOICE",
    rule_code: "EINV-SEZWP",
    rule_name: "SEZ Supply with Payment of IGST",
    applies_when: "Outward 3.1(b) Zero-Rated → SEZ Unit/Developer + With Payment",
    portal_code: "SEZWP",
    threshold_rule: "AATO ≥ ₹5 Cr",
    exemption_note: "Mandatory IRN for SEZ zero-rated tax invoices."
  },
  {
    category: "EINVOICE",
    rule_code: "EINV-SEZWOP",
    rule_name: "SEZ Supply without Payment (LUT)",
    applies_when: "Outward 3.1(b) Zero-Rated → SEZ Unit/Developer + Bond/LUT",
    portal_code: "SEZWOP",
    threshold_rule: "AATO ≥ ₹5 Cr",
    exemption_note: "Quote active LUT ARN on invoice payload."
  },
  {
    category: "EINVOICE",
    rule_code: "EINV-EXPWP",
    rule_name: "Export with Payment of IGST",
    applies_when: "Outward 3.1(b) Zero-Rated → Export of Goods/Services + With Payment",
    portal_code: "EXPWP",
    threshold_rule: "AATO ≥ ₹5 Cr",
    exemption_note: "Shipping bill & port code required for goods refund."
  },
  {
    category: "EINVOICE",
    rule_code: "EINV-EXPWOP",
    rule_name: "Export without Payment (LUT / Bond)",
    applies_when: "Outward 3.1(b) Zero-Rated → Export + LUT / Bond",
    portal_code: "EXPWOP",
    threshold_rule: "AATO ≥ ₹5 Cr",
    exemption_note: "Valid LUT number required."
  },
  {
    category: "EINVOICE",
    rule_code: "EINV-DEXP",
    rule_name: "Deemed Export",
    applies_when: "Outward 3.1(b) → Deemed Export u/s 147",
    portal_code: "DEXP",
    threshold_rule: "AATO ≥ ₹5 Cr",
    exemption_note: "Applicable to notified deemed exports."
  },
  {
    category: "EINVOICE",
    rule_code: "EINV-EXEMPT",
    rule_name: "Bill of Supply / Nil / Exempt / Non-GST",
    applies_when: "Outward 3.1(c) Nil/Exempted or 3.1(e) Non-GST",
    portal_code: "NA",
    threshold_rule: "Not Applicable",
    exemption_note: "e-Invoice NOT required for wholly exempted / Non-GST supplies."
  },
  {
    category: "EWAY_BILL",
    rule_code: "EWB-STD-50K",
    rule_name: "Standard Goods Movement (> ₹50,000)",
    applies_when: "Taxable GOODS movement (Inter-state / Intra-state per State limit)",
    portal_code: "OUT-SUPPLY / IN-SUPPLY",
    threshold_rule: "Consignment Value > ₹50,000 (incl. GST)",
    exemption_note: "Part-A (invoice/HSN) + Part-B (vehicle no.) required before dispatch (except ≤ 50 km intra-state handover to transporter)."
  },
  {
    category: "EWAY_BILL",
    rule_code: "EWB-BTS",
    rule_name: "Bill-To Ship-To Movement",
    applies_when: "Consignee delivery state/location differs from Billing Party",
    portal_code: "SUB-TYPE: SUPPLY (BTS)",
    threshold_rule: "Consignment Value > ₹50,000",
    exemption_note: "Capture Dispatch From + Ship To addresses & PIN codes accurately."
  },
  {
    category: "EWAY_BILL",
    rule_code: "EWB-JOBWORK",
    rule_name: "Job Work / Stock Transfer Movement",
    applies_when: "Inter-state movement of goods without sale / Schedule I distinct persons",
    portal_code: "JOB-WORK / SKD-CKD",
    threshold_rule: "Inter-state: Any value for Job Work/Handicraft",
    exemption_note: "Delivery challan mandatory."
  },
  {
    category: "EWAY_BILL",
    rule_code: "EWB-SERVICE-NA",
    rule_name: "Pure Services — e-Way Bill Not Applicable",
    applies_when: "GOODS / SERVICES = SERVICES (no goods consignment)",
    portal_code: "NA",
    threshold_rule: "Not Applicable",
    exemption_note: "Note: For GTA transport of GOODS, transporter ensures Part-B update on consignor's e-Way Bill."
  },
  {
    category: "EWAY_BILL",
    rule_code: "EWB-EXEMPT",
    rule_name: "Rule 138(14) Exempt Goods / Non-GST",
    applies_when: "Exempt/Nil goods, Petroleum/Diesel (Non-GST), or non-motorized transport",
    portal_code: "EXEMPT",
    threshold_rule: "Exempt",
    exemption_note: "Diesel / Petrol / ATF (Non-GST) exempt from e-Way Bill."
  }
];

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function parseRate(v, fallback = 0) {
  if (v === undefined || v === null || String(v).trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function normalizeClassificationPayload(raw = {}, existing = null) {
  const dir = String(raw.supply_direction || existing?.supply_direction || "OUTWARD").trim().toUpperCase();
  if (dir !== "OUTWARD" && dir !== "INWARD") {
    return { ok: false, message: "SUPPLY DIRECTION MUST BE OUTWARD OR INWARD." };
  }

  const name = String(raw.classification_name ?? existing?.classification_name ?? "").trim();
  if (!name) return { ok: false, message: "GST DESCRIPTION / NAME IS REQUIRED." };
  if (name.length > 200) return { ok: false, message: "GST DESCRIPTION MUST BE 200 CHARACTERS OR LESS." };

  const status = String(raw.status ?? existing?.status ?? "ACTIVE").trim().toUpperCase() === "INACTIVE" ? "INACTIVE" : "ACTIVE";
  const description = String(raw.description ?? existing?.description ?? "").trim().slice(0, 1000);
  const linkedMappedId = String(raw.linked_mapped_id ?? existing?.linked_mapped_id ?? "").trim().toUpperCase().slice(0, 32);
  const effFrom = String(raw.effective_from ?? existing?.effective_from ?? new Date().toISOString().slice(0, 10)).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effFrom)) {
    return { ok: false, message: "EFFECTIVE FROM DATE (YYYY-MM-DD) IS REQUIRED." };
  }

  const scheduleRef = SCHEDULE_REFS.some(s => s.code === raw.schedule_ref)
    ? raw.schedule_ref
    : (existing?.schedule_ref && SCHEDULE_REFS.some(s => s.code === existing.schedule_ref) ? existing.schedule_ref : "NORMAL_SEC_7");
  const scheduleSubItem = scheduleRef === "NORMAL_SEC_7"
    ? ""
    : String(raw.schedule_sub_item ?? existing?.schedule_sub_item ?? "").trim().slice(0, 180);

  const valuationRule = VALUATION_RULES.some(v => v.code === raw.valuation_rule)
    ? raw.valuation_rule
    : (existing?.valuation_rule && VALUATION_RULES.some(v => v.code === existing.valuation_rule) ? existing.valuation_rule : "SEC_15_1_TRANSACTION_VALUE");

  const lawNote = String(raw.law_note ?? existing?.law_note ?? "").trim().slice(0, 500);
  const einvoiceSupplyType = String(raw.einvoice_supply_type ?? existing?.einvoice_supply_type ?? "").trim().toUpperCase().slice(0, 32);
  const ewayRuleCode = String(raw.eway_rule_code ?? existing?.eway_rule_code ?? "").trim().toUpperCase().slice(0, 32);

  // INWARD SUPPLY
  if (dir === "INWARD") {
    const isNonGst = raw.is_non_gst === true || raw.is_non_gst === "true" || raw.is_non_gst === "YES";
    if (isNonGst) {
      // Rule: When (6) Non GST Supply = YES, freeze the entire inward GST/HSN/SAC/ITC payload.
      return {
        ok: true,
        data: {
          supply_direction: "INWARD",
          classification_name: name,
          description,
          status,
          linked_mapped_id: linkedMappedId,
          is_non_gst: true,
          nature_of_supply: "IN_NON_GST",
          goods_or_services: String(raw.goods_or_services || existing?.goods_or_services || "GOODS").toUpperCase() === "SERVICES" ? "SERVICES" : "GOODS",
          hsn_code: "",
          sac_code: "",
          zero_rated_type: "NOT_APPLICABLE",
          export_sez_type: "NOT_APPLICABLE",
          schedule_ref: "NORMAL_SEC_7",
          schedule_sub_item: "",
          valuation_rule: "SEC_15_1_TRANSACTION_VALUE",
          is_rcm: false,
          eligible_itc: false,
          itc_available_type: "",
          itc_reversed_type: "NONE",
          law_note: lawNote || "Non-GST supply — GST tax, HSN/SAC & ITC fields frozen.",
          einvoice_supply_type: "NA",
          eway_rule_code: "EWB-EXEMPT",
          igst_rate: 0,
          cgst_rate: 0,
          sgst_rate: 0,
          cess_rate: 0,
          effective_from: effFrom
        }
      };
    }

    const gOrS = String(raw.goods_or_services ?? existing?.goods_or_services ?? "GOODS").trim().toUpperCase();
    if (gOrS !== "GOODS" && gOrS !== "SERVICES") {
      return { ok: false, message: "SELECT GOODS OR SERVICES." };
    }
    const hsnCode = gOrS === "GOODS" ? String(raw.hsn_code ?? existing?.hsn_code ?? "").replace(/[^0-9A-Za-z]/g, "").slice(0, 16) : "";
    const sacCode = gOrS === "SERVICES" ? String(raw.sac_code ?? existing?.sac_code ?? "").replace(/[^0-9A-Za-z]/g, "").slice(0, 16) : "";

    const igst = parseRate(raw.igst_rate ?? existing?.igst_rate, 0);
    const cess = parseRate(raw.cess_rate ?? existing?.cess_rate, 0);
    if (!Number.isFinite(igst) || igst < 0 || igst > 100) {
      return { ok: false, message: "IGST RATE MUST BE BETWEEN 0% AND 100%." };
    }
    if (!Number.isFinite(cess) || cess < 0 || cess > 200) {
      return { ok: false, message: "CESS RATE MUST BE BETWEEN 0% AND 200%." };
    }
    const cgst = round4(igst / 2);
    const sgst = round4(igst / 2);

    // Eligible ITC defaults to YES; NO is permitted only as non-claim override (reconciliation stays separate).
    const eligibleItc = raw.eligible_itc === undefined
      ? (existing ? existing.eligible_itc !== false : true)
      : !(raw.eligible_itc === false || raw.eligible_itc === "false" || raw.eligible_itc === "NO");

    let itcAvail = "";
    if (eligibleItc) {
      const candidate = String(raw.itc_available_type ?? existing?.itc_available_type ?? "4A5_ALL_OTHER").trim();
      itcAvail = ITC_AVAILABLE_OPTIONS.some(o => o.code === candidate) ? candidate : "4A5_ALL_OTHER";
    }

    const revCandidate = String(raw.itc_reversed_type ?? existing?.itc_reversed_type ?? "NONE").trim();
    const itcReversed = ITC_REVERSED_OPTIONS.some(o => o.code === revCandidate) ? revCandidate : "NONE";

    const availMeta = ITC_AVAILABLE_OPTIONS.find(o => o.code === itcAvail);
    const isRcm = raw.is_rcm === true || raw.is_rcm === "true" || raw.is_rcm === "YES"
      || (itcAvail === "4A3_RCM" || itcAvail === "4A2_IMPORT_SERVICES" || (raw.is_rcm === undefined && Boolean(availMeta?.impliesRcm)));

    const natureOfSupply = isRcm ? "IN_31D_RCM" : "IN_TAXABLE";

    return {
      ok: true,
      data: {
        supply_direction: "INWARD",
        classification_name: name,
        description,
        status,
        linked_mapped_id: linkedMappedId,
        is_non_gst: false,
        nature_of_supply: natureOfSupply,
        goods_or_services: gOrS,
        hsn_code: hsnCode,
        sac_code: sacCode,
        zero_rated_type: "NOT_APPLICABLE",
        export_sez_type: "NOT_APPLICABLE",
        schedule_ref: scheduleRef,
        schedule_sub_item: scheduleSubItem,
        valuation_rule: valuationRule,
        is_rcm: Boolean(isRcm),
        eligible_itc: eligibleItc,
        itc_available_type: itcAvail,
        itc_reversed_type: itcReversed,
        law_note: lawNote,
        einvoice_supply_type: einvoiceSupplyType || "NA",
        eway_rule_code: ewayRuleCode || (gOrS === "SERVICES" ? "EWB-SERVICE-NA" : "EWB-STD-50K"),
        igst_rate: round4(igst),
        cgst_rate: cgst,
        sgst_rate: sgst,
        cess_rate: round4(cess),
        effective_from: effFrom
      }
    };
  }

  // OUTWARD SUPPLY
  const natureCode = String(raw.nature_of_supply ?? existing?.nature_of_supply ?? "OUT_31A_TAXABLE").trim();
  const natureMeta = OUTWARD_NATURES.find(n => n.code === natureCode);
  if (!natureMeta) {
    return { ok: false, message: "SELECT A VALID OUTWARD NATURE OF SUPPLIES." };
  }

  const gOrS = String(raw.goods_or_services ?? existing?.goods_or_services ?? "GOODS").trim().toUpperCase();
  if (gOrS !== "GOODS" && gOrS !== "SERVICES") {
    return { ok: false, message: "SELECT GOODS OR SERVICES." };
  }
  const hsnCode = gOrS === "GOODS" ? String(raw.hsn_code ?? existing?.hsn_code ?? "").replace(/[^0-9A-Za-z]/g, "").slice(0, 16) : "";
  const sacCode = gOrS === "SERVICES" ? String(raw.sac_code ?? existing?.sac_code ?? "").replace(/[^0-9A-Za-z]/g, "").slice(0, 16) : "";

  // Enforce strict Zero-Rated & Export/SEZ freeze unless (b) Zero Rated
  let zeroRatedType = "NOT_APPLICABLE";
  let exportSezType = "NOT_APPLICABLE";
  if (natureMeta.allowZeroRated) {
    const zCand = String(raw.zero_rated_type ?? existing?.zero_rated_type ?? "WITHOUT_PAYMENT_LUT").trim();
    zeroRatedType = ZERO_RATED_TYPES.some(z => z.code === zCand && z.code !== "NOT_APPLICABLE")
      ? zCand
      : "WITHOUT_PAYMENT_LUT";
    const eCand = String(raw.export_sez_type ?? existing?.export_sez_type ?? (gOrS === "SERVICES" ? "EXPORT_SERVICES" : "EXPORT_GOODS")).trim();
    exportSezType = EXPORT_SEZ_TYPES.some(e => e.code === eCand && e.code !== "NOT_APPLICABLE")
      ? eCand
      : (gOrS === "SERVICES" ? "EXPORT_SERVICES" : "EXPORT_GOODS");
  }

  let igst = 0;
  let cess = 0;
  if (natureMeta.allowTaxRate) {
    igst = parseRate(raw.igst_rate ?? existing?.igst_rate, 0);
    cess = parseRate(raw.cess_rate ?? existing?.cess_rate, 0);
    if (!Number.isFinite(igst) || igst < 0 || igst > 100) {
      return { ok: false, message: "IGST RATE MUST BE BETWEEN 0% AND 100%." };
    }
    if (!Number.isFinite(cess) || cess < 0 || cess > 200) {
      return { ok: false, message: "CESS RATE MUST BE BETWEEN 0% AND 200%." };
    }
  }
  const cgst = round4(igst / 2);
  const sgst = round4(igst / 2);

  let autoEinv = einvoiceSupplyType;
  if (!autoEinv) {
    if (natureMeta.code === "OUT_31B_ZERO_RATED") {
      const isSez = exportSezType === "SEZ_DEVELOPER" || exportSezType === "SEZ_UNIT";
      const isDeemed = exportSezType === "DEEMED_EXPORT";
      if (isDeemed) autoEinv = "DEXP";
      else if (isSez) autoEinv = zeroRatedType === "WITH_PAYMENT" ? "SEZWP" : "SEZWOP";
      else autoEinv = zeroRatedType === "WITH_PAYMENT" ? "EXPWP" : "EXPWOP";
    } else {
      autoEinv = natureMeta.defaultEinvoiceType;
    }
  }

  const autoEway = ewayRuleCode || (natureMeta.isNonGst || !natureMeta.allowTaxRate
    ? "EWB-EXEMPT"
    : (gOrS === "SERVICES" ? "EWB-SERVICE-NA" : "EWB-STD-50K"));

  return {
    ok: true,
    data: {
      supply_direction: "OUTWARD",
      classification_name: name,
      description,
      status,
      linked_mapped_id: "",
      is_non_gst: Boolean(natureMeta.isNonGst),
      nature_of_supply: natureMeta.code,
      goods_or_services: gOrS,
      hsn_code: hsnCode,
      sac_code: sacCode,
      zero_rated_type: zeroRatedType,
      export_sez_type: exportSezType,
      schedule_ref: scheduleRef,
      schedule_sub_item: scheduleSubItem,
      valuation_rule: valuationRule,
      is_rcm: false,
      eligible_itc: true,
      itc_available_type: "",
      itc_reversed_type: "NONE",
      law_note: lawNote,
      einvoice_supply_type: autoEinv,
      eway_rule_code: autoEway,
      igst_rate: round4(igst),
      cgst_rate: cgst,
      sgst_rate: sgst,
      cess_rate: round4(cess),
      effective_from: effFrom
    }
  };
}

function getMetadataBundle() {
  return {
    outwardNatures: OUTWARD_NATURES,
    zeroRatedTypes: ZERO_RATED_TYPES,
    exportSezTypes: EXPORT_SEZ_TYPES,
    itcAvailableOptions: ITC_AVAILABLE_OPTIONS,
    itcReversedOptions: ITC_REVERSED_OPTIONS,
    transactionLevelItcNotes: TRANSACTION_LEVEL_ITC_NOTES,
    scheduleRefs: SCHEDULE_REFS,
    valuationRules: VALUATION_RULES
  };
}

module.exports = {
  OUTWARD_NATURES,
  ZERO_RATED_TYPES,
  EXPORT_SEZ_TYPES,
  ITC_AVAILABLE_OPTIONS,
  ITC_REVERSED_OPTIONS,
  TRANSACTION_LEVEL_ITC_NOTES,
  SCHEDULE_REFS,
  VALUATION_RULES,
  DEFAULT_POS_RULES,
  DEFAULT_EE_RULES,
  round4,
  normalizeClassificationPayload,
  getMetadataBundle
};
