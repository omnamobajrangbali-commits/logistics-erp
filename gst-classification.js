"use strict";
(() => {
  const API = "/api/finance/gst-classification";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cid = () => document.documentElement.dataset.activeCompanyId || "";
  const fy = () => document.documentElement.dataset.financialYear || document.getElementById("financialYear")?.value || "2026-27";
  const todayStr = () => new Date().toISOString().slice(0, 10);
  const fmtRate = v => {
    const n = Number(v || 0);
    return Number.isInteger(n) ? `${n}%` : `${n.toFixed(2).replace(/0$/, "")}%`;
  };
  const halfRate = v => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.round((n / 2) * 10000) / 10000;
  };

  // Built-in statutory metadata fallback so every dropdown is immediately populated
  // even on initial render or if the API request fails.
  const DEFAULT_META = {
    outwardNatures: [
      { code: "OUT_31A_TAXABLE", label: "(a) Outward Taxable supplies (other than zero rated, nil rated and exempted)", shortLabel: "3.1(a) Normal Taxable", allowZeroRated: false, allowTaxRate: true, isNonGst: false, defaultEinvoiceType: "B2B" },
      { code: "OUT_31B_ZERO_RATED", label: "(b) Outward Taxable supplies (zero rated)", shortLabel: "3.1(b) Zero Rated", allowZeroRated: true, allowTaxRate: true, isNonGst: false, defaultEinvoiceType: "EXPWOP" },
      { code: "OUT_31C_NIL_EXEMPT", label: "(c) Other Outward Taxable supplies (Nil rated, exempted)", shortLabel: "3.1(c) Nil / Exempted", allowZeroRated: false, allowTaxRate: false, isNonGst: false, defaultEinvoiceType: "EXEMPT" },
      { code: "OUT_31E_NON_GST", label: "(e) Non-GST Outward supplies", shortLabel: "3.1(e) Non-GST", allowZeroRated: false, allowTaxRate: false, isNonGst: true, defaultEinvoiceType: "NA" }
    ],
    zeroRatedTypes: [
      { code: "NOT_APPLICABLE", label: "Not Applicable" },
      { code: "WITH_PAYMENT", label: "With Payment of Tax (IGST)" },
      { code: "WITHOUT_PAYMENT_LUT", label: "Without Payment of Tax (Bond / LUT)" }
    ],
    exportSezTypes: [
      { code: "NOT_APPLICABLE", label: "Not Applicable" },
      { code: "EXPORT_GOODS", label: "Export of Goods" },
      { code: "EXPORT_SERVICES", label: "Export of Services" },
      { code: "SEZ_DEVELOPER", label: "Supply to SEZ Developer" },
      { code: "SEZ_UNIT", label: "Supply to SEZ Unit" },
      { code: "DEEMED_EXPORT", label: "Deemed Export (Sec 147)" }
    ],
    itcAvailableOptions: [
      { code: "4A1_IMPORT_GOODS", label: "(1) Import of goods", impliesRcm: true },
      { code: "4A2_IMPORT_SERVICES", label: "(2) Import of services", impliesRcm: true },
      { code: "4A3_RCM", label: "(3) Inward supplies liable to reverse charge (other than 1 & 2 above)", impliesRcm: true },
      { code: "4A4_ISD", label: "(4) Inward supplies from ISD", impliesRcm: false },
      { code: "4A5_ALL_OTHER", label: "(5) All other ITC", impliesRcm: false }
    ],
    itcReversedOptions: [
      { code: "NONE", label: "None (No Reversal)" },
      { code: "4B1_RULE_38", label: "(1) As per rules 38 of CGST Rules" },
      { code: "4B1_RULE_42", label: "(3) As per rules 42 of CGST Rules" },
      { code: "4B1_RULE_43", label: "(4) As per rules 43 of CGST Rules" },
      { code: "4B1_SEC_17_5", label: "(5) As per rules 17(5) of CGST Rules" },
      { code: "4B2_OTHERS", label: "(2) Others" }
    ],
    transactionLevelItcNotes: [
      { code: "4D1_RECLAIMED", table: "GSTR-3B Table 4(D)(1)", title: "(1) ITC reclaimed which was reversed under Table 4(B)(2) in earlier tax period", stage: "TRANSACTION / RECONCILIATION LEVEL", handling: "Handled in the GST Checking / GSTR-3B & IMS Reconciliation screen based on earlier period reversal register — NOT mapped statically in master." },
      { code: "4D2_INELIGIBLE_16_4_POS", table: "GSTR-3B Table 4(D)(2)", title: "(2) Ineligible ITC under section 16(4) & ITC restricted due to PoS rules", stage: "TRANSACTION / RECONCILIATION LEVEL", handling: "Auto-flagged dynamically when invoice date crosses Sec 16(4) time limit or when supplier state ≠ PoS ≠ company state — NOT mapped statically in master." }
    ],
    scheduleRefs: [
      { code: "NORMAL_SEC_7", label: "Normal Supply (Sec 7(1) CGST Act)", appliesTo: "BOTH", scope: "Standard supply for consideration in the course or furtherance of business.", subItems: [] },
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
    ],
    valuationRules: [
      { code: "SEC_15_1_TRANSACTION_VALUE", label: "Sec 15(1) — Transaction Value (Default)", tier: "DEFAULT", scope: "Price actually paid or payable where supplier & recipient are unrelated and price is sole consideration.", implLevel: "DIRECT (Auto Applied)" },
      { code: "RULE_27_NON_MONETARY", label: "Rule 27 — Consideration Not Wholly in Money", tier: "SPECIAL", scope: "Open Market Value → Like kind & quality → Rule 30 (110% Cost) / Rule 31.", implLevel: "TRANSACTION SPECIAL TAB" },
      { code: "RULE_28_RELATED_DISTINCT", label: "Rule 28 — Related / Distinct Persons (Stock Transfer)", tier: "SPECIAL", scope: "Open Market Value; if recipient eligible for full ITC, declared invoice value deemed OMV.", implLevel: "TRANSACTION SPECIAL TAB" },
      { code: "RULE_29_AGENT", label: "Rule 29 — Supply through Principal / Agent", tier: "SPECIAL", scope: "OMV or 90% of price charged by recipient to unrelated customer.", implLevel: "TRANSACTION SPECIAL TAB" },
      { code: "RULE_30_COST_METHOD", label: "Rule 30 — Cost-Based Valuation (110%)", tier: "SPECIAL", scope: "110% of cost of production, manufacture, or provision of such services.", implLevel: "TRANSACTION SPECIAL TAB" },
      { code: "RULE_31_RESIDUAL", label: "Rule 31 — Residual Method (Best Judgement)", tier: "SPECIAL", scope: "Reasonable means consistent with Sec 15 principles when Rules 27–30 cannot determine value.", implLevel: "TRANSACTION SPECIAL TAB" },
      { code: "RULE_32_SPECIAL_SUPPLIES", label: "Rule 32 — Special Supplies (FX, Air Travel, Second-hand)", tier: "SPECIAL", scope: "Prescribed margin/percentage valuation for forex, air tickets, life insurance, buying/selling second-hand goods.", implLevel: "TRANSACTION SPECIAL TAB" },
      { code: "RULE_33_PURE_AGENT", label: "Rule 33 — Pure Agent Reimbursement Exclusion", tier: "SPECIAL", scope: "Excludes third-party statutory charges/expenses reimbursed at actuals as Pure Agent (e.g. customs, port, toll).", implLevel: "TRANSACTION SPECIAL TAB" },
      { code: "RULE_34_FX_RATE", label: "Rule 34 — Rate of Exchange for Foreign Currency", tier: "SPECIAL", scope: "CBIC notified rate (goods) / GAAP rate (services) as on date of time of supply.", implLevel: "TRANSACTION SPECIAL TAB" },
      { code: "RULE_35_INCLUSIVE_TAX", label: "Rule 35 — Tax-Inclusive Price Back-Calculation", tier: "SPECIAL", scope: "GST = (Value inclusive of tax × Tax Rate %) ÷ (100 + Tax Rate %).", implLevel: "DIRECT (Auto Toggle)" }
    ]
  };
  const DEFAULT_EINV_CODES = ["B2B", "SEZWP", "SEZWOP", "EXPWP", "EXPWOP", "DEXP", "EXEMPT", "NA"];
  const DEFAULT_EWB_CODES = ["EWB-STD-50K", "EWB-BTS", "EWB-JOBWORK", "EWB-SERVICE-NA", "EWB-EXEMPT"];

  async function apiReq(path, body, method) {
    const reqMethod = method || (body === undefined ? "GET" : "POST");
    const headers = { "x-company-id": cid(), "x-financial-year": fy() };
    const opts = { method: reqMethod, credentials: "same-origin", cache: "no-store", headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const r = await window.fetch(path, opts);
    const raw = await r.text();
    let d = null;
    try { d = raw ? JSON.parse(raw) : null; } catch { d = null; }
    if (!d || typeof d !== "object") throw new Error(`Unexpected response from GST Classification API (HTTP ${r.status}).`);
    if (!r.ok || !d.success) throw new Error(d.message || `GST REQUEST FAILED (HTTP ${r.status})`);
    return d;
  }

  async function downloadExcel() {
    const r = await window.fetch(`${API}/export.xlsx`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "x-company-id": cid(), "x-financial-year": fy() }
    });
    if (!r.ok) {
      let msg = `Excel export failed (HTTP ${r.status})`;
      try {
        const txt = await r.text();
        if (txt) {
          const j = JSON.parse(txt);
          if (j?.message) msg = `${j.message} (HTTP ${r.status})`;
        }
      } catch {}
      throw new Error(msg);
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `RAJA-ERP-GST-001-Classifications-${fy()}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function render(host) {
    const state = {
      activeTab: "outward",
      loading: false,
      items: [],
      posRules: [],
      eeRules: [],
      rateHistory: [],
      auditTrail: [],
      counts: { total: 0, outward: 0, inward: 0, rcm: 0, nonGst: 0 },
      meta: null,
      statusMsg: "",
      statusTone: "info",
      outSearch: "",
      outNatureFilter: "",
      inSearch: "",
      inFilter: "",
      editingOut: null,
      editingIn: null,
      rateModalItem: null,
      selectedOutIds: new Set(),
      selectedInIds: new Set(),
      outDraft: null,
      inDraft: null
    };

    const blankOut = () => ({
      id: null,
      classification_code: "",
      supply_direction: "OUTWARD",
      classification_name: "",
      description: "",
      status: "ACTIVE",
      nature_of_supply: "OUT_31A_TAXABLE",
      goods_or_services: "GOODS",
      hsn_code: "",
      sac_code: "",
      zero_rated_type: "NOT_APPLICABLE",
      export_sez_type: "NOT_APPLICABLE",
      schedule_ref: "NORMAL_SEC_7",
      schedule_sub_item: "",
      valuation_rule: "SEC_15_1_TRANSACTION_VALUE",
      einvoice_supply_type: "B2B",
      eway_rule_code: "EWB-STD-50K",
      igst_rate: 18,
      cess_rate: 0,
      effective_from: todayStr(),
      law_note: ""
    });

    const blankIn = () => ({
      id: null,
      classification_code: "",
      linked_mapped_id: "",
      supply_direction: "INWARD",
      is_non_gst: false,
      classification_name: "",
      description: "",
      status: "ACTIVE",
      goods_or_services: "GOODS",
      hsn_code: "",
      sac_code: "",
      is_rcm: false,
      eligible_itc: true, // Default YES per GST law requirement
      itc_available_type: "4A5_ALL_OTHER",
      itc_reversed_type: "NONE",
      schedule_ref: "NORMAL_SEC_7",
      schedule_sub_item: "",
      valuation_rule: "SEC_15_1_TRANSACTION_VALUE",
      einvoice_supply_type: "NA",
      eway_rule_code: "EWB-STD-50K",
      igst_rate: 18,
      cess_rate: 0,
      effective_from: todayStr(),
      law_note: ""
    });

    state.outDraft = blankOut();
    state.inDraft = blankIn();

    const setStatus = (msg, tone = "info") => {
      state.statusMsg = msg;
      state.statusTone = tone;
    };

    const meta = () => {
      const s = state.meta || {};
      return {
        outwardNatures: Array.isArray(s.outwardNatures) && s.outwardNatures.length ? s.outwardNatures : DEFAULT_META.outwardNatures,
        zeroRatedTypes: Array.isArray(s.zeroRatedTypes) && s.zeroRatedTypes.length ? s.zeroRatedTypes : DEFAULT_META.zeroRatedTypes,
        exportSezTypes: Array.isArray(s.exportSezTypes) && s.exportSezTypes.length ? s.exportSezTypes : DEFAULT_META.exportSezTypes,
        itcAvailableOptions: Array.isArray(s.itcAvailableOptions) && s.itcAvailableOptions.length ? s.itcAvailableOptions : DEFAULT_META.itcAvailableOptions,
        itcReversedOptions: Array.isArray(s.itcReversedOptions) && s.itcReversedOptions.length ? s.itcReversedOptions : DEFAULT_META.itcReversedOptions,
        transactionLevelItcNotes: Array.isArray(s.transactionLevelItcNotes) && s.transactionLevelItcNotes.length ? s.transactionLevelItcNotes : DEFAULT_META.transactionLevelItcNotes,
        scheduleRefs: Array.isArray(s.scheduleRefs) && s.scheduleRefs.length ? s.scheduleRefs : DEFAULT_META.scheduleRefs,
        valuationRules: Array.isArray(s.valuationRules) && s.valuationRules.length ? s.valuationRules : DEFAULT_META.valuationRules
      };
    };

    const lblOutNature = c => meta().outwardNatures.find(x => x.code === c)?.shortLabel || c;
    const lblZero = c => meta().zeroRatedTypes.find(x => x.code === c)?.label || c;
    const lblExp = c => meta().exportSezTypes.find(x => x.code === c)?.label || c;
    const lblItcA = c => meta().itcAvailableOptions.find(x => x.code === c)?.label || (c || "—");
    const lblItcR = c => meta().itcReversedOptions.find(x => x.code === c)?.label || (c || "None");
    const lblSch = c => meta().scheduleRefs.find(x => x.code === c)?.label || c;
    const lblVal = c => meta().valuationRules.find(x => x.code === c)?.label || c;

    async function load() {
      state.loading = true;
      draw();
      try {
        const d = await apiReq(API);
        state.items = d.items || [];
        const validIds = new Set(state.items.map(x => String(x.id)));
        for (const id of [...state.selectedOutIds]) if (!validIds.has(String(id))) state.selectedOutIds.delete(id);
        for (const id of [...state.selectedInIds]) if (!validIds.has(String(id))) state.selectedInIds.delete(id);
        state.posRules = d.posRules || [];
        state.eeRules = d.eeRules || [];
        state.rateHistory = d.rateHistory || [];
        state.auditTrail = d.auditTrail || [];
        state.counts = d.counts || { total: 0, outward: 0, inward: 0, rcm: 0, nonGst: 0 };
        state.meta = d.meta || null;
        if (!state.statusMsg) setStatus(`Loaded ${state.counts.total} GST classifications (${state.counts.outward} Outward · ${state.counts.inward} Inward).`, "info");
      } catch (e) {
        setStatus(e.message, "err");
      } finally {
        state.loading = false;
        draw();
      }
    }

    function ribbonInfo() {
      switch (state.activeTab) {
        case "inward": return { cls: "tab-inward", title: "GST-001 · INWARD SUPPLY WORKSHEET", sub: "Non-GST Freeze Check → HSN/SAC Auto Switch → RCM → Table 4 Eligible ITC (A) & Reversed (B)" };
        case "rules": return { cls: "tab-rules", title: "GST-001 · GST RULES, SCHEDULES & VALUATION", sub: "Schedule I, II (Goods/Services) & III · Valuation Rules (Sec 15 & Rules 27–35) · Table 4(D) Reference" };
        case "pos": return { cls: "tab-pos", title: "GST-001 · PLACE OF SUPPLY (PoS) RULES", sub: "Separate Master · Auto-resolved via Customer/Supplier Ledger State vs Company Branch State" };
        case "ee": return { cls: "tab-ee", title: "GST-001 · e-INVOICE & e-WAY BILL CLASSIFICATIONS", sub: "Separate Compliance Rules for IRN/QR Supply Codes & e-Way Bill Thresholds/Exemptions" };
        case "audit": return { cls: "tab-audit", title: "GST-001 · EFFECTIVE-DATE RATE HISTORY & AUDIT TRAIL", sub: "Notification-backed Tax Rate Timeline & Complete Change Log" };
        default: return { cls: "tab-outward", title: "GST-001 · OUTWARD SUPPLY WORKSHEET", sub: "Separate Sales Classification · Nature of Supplies 3.1(a)/(b)/(c)/(e) · HSN/SAC Auto Switch · Auto CGST/SGST" };
      }
    }

    function formulaText() {
      if (state.activeTab === "outward") {
        const d = state.outDraft;
        const ig = Number(d.igst_rate || 0);
        return `=SPLIT_TAX(IGST=${ig}%) → CGST=${halfRate(ig)}%, SGST=${halfRate(ig)}% | MODE=${d.goods_or_services} (${d.goods_or_services === "SERVICES" ? "SAC ONLY" : "HSN ONLY"}) | ZERO_RATED=${d.nature_of_supply === "OUT_31B_ZERO_RATED" ? "ENABLED" : "FROZEN"}`;
      }
      if (state.activeTab === "inward") {
        const d = state.inDraft;
        if (d.is_non_gst) return `=IF(NON_GST="YES", FREEZE_ALL_FIELDS("Not Applicable — Outside GST Levy"), ACTIVE)`;
        const ig = Number(d.igst_rate || 0);
        return `=SPLIT_TAX(IGST=${ig}%) → CGST=${halfRate(ig)}%, SGST=${halfRate(ig)}% | 4.ELIGIBLE_ITC=${d.eligible_itc ? "YES (DEFAULT)" : "NO"} | RCM=${d.is_rcm ? "YES" : "NO"}`;
      }
      if (state.activeTab === "pos") return `=AUTO_POS(Party_Ledger_State, Company_Branch_State) → IF(Same_State, "CGST + SGST", "IGST")`;
      if (state.activeTab === "rules") return `=CGST_ACT_SCHEDULES(I, II, III) & VALUATION(Default: Sec 15(1) | Special: Rules 27–35)`;
      if (state.activeTab === "ee") return `=COMPLIANCE_RULES(e-Invoice IRN/QR Supply Codes + e-Way Bill Rule 138 Thresholds)`;
      return `=AUDIT_LOG(Total_Rates=${state.rateHistory.length}, Total_Events=${state.auditTrail.length})`;
    }

    function renderOutwardTab() {
      const d = state.outDraft;
      const m = meta();
      const natureMeta = m.outwardNatures.find(x => x.code === d.nature_of_supply) || m.outwardNatures[0] || { allowZeroRated: false, allowTaxRate: true, isNonGst: false };
      const allowZr = Boolean(natureMeta.allowZeroRated);
      const allowTax = Boolean(natureMeta.allowTaxRate);
      const isServices = d.goods_or_services === "SERVICES";
      const schMeta = m.scheduleRefs.find(s => s.code === d.schedule_ref) || { subItems: [] };
      const einvOpts = state.eeRules.filter(r => r.category === "EINVOICE").map(r => r.portal_code).filter(Boolean);
      const ewbOpts = state.eeRules.filter(r => r.category === "EWAY_BILL").map(r => r.rule_code).filter(Boolean);
      const einvList = einvOpts.length ? [...new Set(einvOpts)] : DEFAULT_EINV_CODES;
      const ewbList = ewbOpts.length ? [...new Set(ewbOpts)] : DEFAULT_EWB_CODES;

      const cgstAuto = allowTax ? halfRate(d.igst_rate) : 0;
      const sgstAuto = allowTax ? halfRate(d.igst_rate) : 0;

      const outRows = state.items
        .filter(x => x.supply_direction === "OUTWARD")
        .filter(x => !state.outNatureFilter || x.nature_of_supply === state.outNatureFilter)
        .filter(x => {
          const q = state.outSearch.trim().toLowerCase();
          if (!q) return true;
          return `${x.classification_code} ${x.classification_name} ${x.hsn_code} ${x.sac_code} ${x.description}`.toLowerCase().includes(q);
        });

      return `
        <div class="gst-sheet">
          <div class="gst-sheet-head">
            <span>SHEET 01 · OUTWARD SUPPLY ENTRY FORM (EXCEL LAYOUT) ${d.id ? `— EDITING ${esc(d.classification_code)}` : "— NEW RECORD"}</span>
            <small>Sales / Outward GSTR-3B Table 3.1</small>
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-form">
              <thead>
                <tr>
                  <th class="xl-col-hdr" style="width:34px">#</th>
                  <th class="xl-col-hdr" style="width:190px">A · FIELD</th>
                  <th class="xl-col-hdr">B · VALUE / INPUT</th>
                  <th class="xl-col-hdr" style="width:190px">C · FIELD</th>
                  <th class="xl-col-hdr">D · VALUE / AUTO FORMULA</th>
                </tr>
              </thead>
              <tbody>
                <tr class="xl-section-bar"><td colspan="5">1 · Outward Identification &amp; Nature of Supplies</td></tr>
                <tr>
                  <td class="xl-rn">01</td>
                  <td class="xl-lbl is-blue">GST Mapped ID <small>Auto-generated key</small></td>
                  <td class="xl-val is-auto">${d.id ? esc(d.classification_code) : "&lt;AUTO: GSTC-XXXX&gt;"}</td>
                  <td class="xl-lbl is-blue">Status</td>
                  <td class="xl-val">
                    <select data-out-f="status">
                      <option value="ACTIVE" ${d.status === "ACTIVE" ? "selected" : ""}>ACTIVE</option>
                      <option value="INACTIVE" ${d.status === "INACTIVE" ? "selected" : ""}>INACTIVE</option>
                    </select>
                  </td>
                </tr>
                <tr>
                  <td class="xl-rn">02</td>
                  <td class="xl-lbl is-blue">GST Description / Name *</td>
                  <td class="xl-val" colspan="3">
                    <input type="text" data-out-f="classification_name" value="${esc(d.classification_name)}" maxlength="200" placeholder="e.g. GTA Freight Transport (FCM 12%) or Export Freight Forwarding">
                  </td>
                </tr>
                <tr>
                  <td class="xl-rn">03</td>
                  <td class="xl-lbl is-blue">Nature of Supplies * <small>GSTR-3B Table 3.1</small></td>
                  <td class="xl-val is-highlight" colspan="3">
                    <select data-out-f="nature_of_supply">
                      ${m.outwardNatures.map(n => `<option value="${esc(n.code)}" ${d.nature_of_supply === n.code ? "selected" : ""}>${esc(n.label)}</option>`).join("")}
                    </select>
                  </td>
                </tr>
                <tr class="xl-section-bar"><td colspan="5">2 · Goods / Services Auto-Switch (HSN ↔ SAC) &amp; Zero-Rated Controls</td></tr>
                <tr>
                  <td class="xl-rn">04</td>
                  <td class="xl-lbl is-blue">GOODS / SERVICES * <small>${isServices ? "Shows SAC only · Schedule II active" : "Shows HSN only"}</small></td>
                  <td class="xl-val is-highlight">
                    <select data-out-f="goods_or_services">
                      <option value="GOODS" ${!isServices ? "selected" : ""}>GOODS</option>
                      <option value="SERVICES" ${isServices ? "selected" : ""}>SERVICES</option>
                    </select>
                  </td>
                  ${isServices ? `
                    <td class="xl-lbl is-green">SAC CODE (Services) <small>HSN auto-hidden</small></td>
                    <td class="xl-val"><input type="text" data-out-f="sac_code" value="${esc(d.sac_code)}" maxlength="16" placeholder="e.g. 996511"></td>
                  ` : `
                    <td class="xl-lbl is-green">HSN CODE (Goods) <small>SAC auto-hidden</small></td>
                    <td class="xl-val"><input type="text" data-out-f="hsn_code" value="${esc(d.hsn_code)}" maxlength="16" placeholder="e.g. 401120"></td>
                  `}
                </tr>
                <tr>
                  <td class="xl-rn">05</td>
                  <td class="xl-lbl ${allowZr ? "is-amber" : ""}">Zero Rated Classification <small>${allowZr ? "Active for (b) Zero Rated" : "Not applicable — Frozen"}</small></td>
                  <td class="xl-val ${allowZr ? "" : "is-frozen"}">
                    <select data-out-f="zero_rated_type" ${allowZr ? "" : "disabled"}>
                      ${allowZr
                        ? m.zeroRatedTypes.filter(z => z.code !== "NOT_APPLICABLE").map(z => `<option value="${esc(z.code)}" ${d.zero_rated_type === z.code ? "selected" : ""}>${esc(z.label)}</option>`).join("")
                        : `<option value="NOT_APPLICABLE" selected>NOT APPLICABLE (Frozen)</option>`}
                    </select>
                  </td>
                  <td class="xl-lbl ${allowZr ? "is-amber" : ""}">Export / SEZ Classification <small>${allowZr ? "Select Export or SEZ" : "Not applicable — Frozen"}</small></td>
                  <td class="xl-val ${allowZr ? "" : "is-frozen"}">
                    <select data-out-f="export_sez_type" ${allowZr ? "" : "disabled"}>
                      ${allowZr
                        ? m.exportSezTypes.filter(e => e.code !== "NOT_APPLICABLE").map(e => `<option value="${esc(e.code)}" ${d.export_sez_type === e.code ? "selected" : ""}>${esc(e.label)}</option>`).join("")
                        : `<option value="NOT_APPLICABLE" selected>NOT APPLICABLE (Frozen)</option>`}
                    </select>
                  </td>
                </tr>
                <tr class="xl-section-bar"><td colspan="5">3 · GST Tax Rate (IGST Input → CGST &amp; SGST Auto-Split)</td></tr>
                <tr>
                  <td class="xl-rn">06</td>
                  <td class="xl-lbl is-green">IGST % * <small>${allowTax ? "Enter total GST rate" : "Frozen at 0% (Nil / Non-GST)"}</small></td>
                  <td class="xl-val ${allowTax ? "is-highlight" : "is-frozen"}">
                    <input type="number" step="0.01" min="0" max="100" data-out-f="igst_rate" value="${allowTax ? esc(d.igst_rate) : 0}" ${allowTax ? "" : "disabled"}>
                  </td>
                  <td class="xl-lbl is-green">CGST % &nbsp;|&nbsp; SGST % <small>Formula: = IGST ÷ 2</small></td>
                  <td class="xl-val is-auto" id="gstOutSplitPreview">&lt;AUTO&gt; CGST: ${fmtRate(cgstAuto)} &nbsp;&nbsp;|&nbsp;&nbsp; SGST: ${fmtRate(sgstAuto)}</td>
                </tr>
                <tr>
                  <td class="xl-rn">07</td>
                  <td class="xl-lbl is-green">Cess %</td>
                  <td class="xl-val ${allowTax ? "" : "is-frozen"}">
                    <input type="number" step="0.01" min="0" max="200" data-out-f="cess_rate" value="${allowTax ? esc(d.cess_rate) : 0}" ${allowTax ? "" : "disabled"}>
                  </td>
                  <td class="xl-lbl is-green">Effective From *</td>
                  <td class="xl-val"><input type="date" data-out-f="effective_from" value="${esc(d.effective_from)}"></td>
                </tr>
                <tr class="xl-section-bar is-violet"><td colspan="5">4 · CGST Schedule (I / II / III), Valuation Rule &amp; Compliance Links</td></tr>
                <tr>
                  <td class="xl-rn">08</td>
                  <td class="xl-lbl is-purple">Schedule (I / II / III) <small>${isServices ? "Schedule II highlighted for Services" : "Select I, II or III if applicable"}</small></td>
                  <td class="xl-val">
                    <select data-out-f="schedule_ref">
                      ${m.scheduleRefs.map(s => `<option value="${esc(s.code)}" ${d.schedule_ref === s.code ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
                    </select>
                  </td>
                  <td class="xl-lbl is-purple">Schedule Sub-Item</td>
                  <td class="xl-val ${schMeta.subItems.length ? "" : "is-frozen"}">
                    <select data-out-f="schedule_sub_item" ${schMeta.subItems.length ? "" : "disabled"}>
                      ${schMeta.subItems.length
                        ? `<option value="">-- Select sub-clause --</option>` + schMeta.subItems.map(si => `<option value="${esc(si)}" ${d.schedule_sub_item === si ? "selected" : ""}>${esc(si)}</option>`).join("")
                        : `<option value="">Not Applicable (Normal Supply)</option>`}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td class="xl-rn">09</td>
                  <td class="xl-lbl is-purple">Valuation Rule <small>Default Sec 15(1) · Special rules in Tab 03</small></td>
                  <td class="xl-val">
                    <select data-out-f="valuation_rule">
                      ${m.valuationRules.map(v => `<option value="${esc(v.code)}" ${d.valuation_rule === v.code ? "selected" : ""}>[${v.tier}] ${esc(v.label)}</option>`).join("")}
                    </select>
                  </td>
                  <td class="xl-lbl is-purple">e-Invoice Code &nbsp;/&nbsp; e-Way Rule</td>
                  <td class="xl-val" style="display:flex;gap:4px;">
                    <select data-out-f="einvoice_supply_type" style="width:50%">
                      <option value="">Auto</option>
                      ${einvList.map(code => `<option value="${esc(code)}" ${d.einvoice_supply_type === code ? "selected" : ""}>eInv: ${esc(code)}</option>`).join("")}
                    </select>
                    <select data-out-f="eway_rule_code" style="width:50%">
                      <option value="">Auto</option>
                      ${ewbList.map(code => `<option value="${esc(code)}" ${d.eway_rule_code === code ? "selected" : ""}>eWay: ${esc(code)}</option>`).join("")}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td class="xl-rn">10</td>
                  <td class="xl-lbl">Scope / Legal Note</td>
                  <td class="xl-val" colspan="3">
                    <input type="text" data-out-f="description" value="${esc(d.description)}" maxlength="500" placeholder="Optional legal notification or scope remark...">
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="gst-pos-link-bar">
            <span><strong>Note:</strong> Place of Supply (PoS) Rule is intentionally NOT in this form — it auto-resolves from Customer/Supplier Ledger State vs Branch State.</span>
            <button type="button" class="gst-link-btn" data-jump-tab="pos">Open Separate PoS Rules Tab →</button>
          </div>
          <div class="gst-entry-footer">
            <span style="font-size:11.5px;color:#475569;">${d.id ? `Editing existing Outward record <strong>${esc(d.classification_code)}</strong>` : "Ready to save new Outward classification."}</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="gst-btn" id="gstOutReset">${d.id ? "Cancel Edit" : "Clear Sheet"}</button>
              <button type="button" class="gst-btn gst-btn-primary" id="gstOutSave">${d.id ? "Update Outward Record" : "Save Outward Classification"}</button>
            </div>
          </div>
        </div>

        <div class="gst-sheet">
          <div class="gst-sheet-head">
            <span>OUTWARD SUPPLY REGISTER</span>
            <small>${outRows.length} Record(s)</small>
          </div>
          <div class="gst-toolbar">
            <input type="search" id="gstOutSearch" value="${esc(state.outSearch)}" placeholder="Search GSTC ID, description, HSN or SAC...">
            <select id="gstOutNatureFilter">
              <option value="">All Outward Natures</option>
              ${m.outwardNatures.map(n => `<option value="${esc(n.code)}" ${state.outNatureFilter === n.code ? "selected" : ""}>${esc(n.shortLabel)}</option>`).join("")}
            </select>
            ${state.selectedOutIds.size ? `<button type="button" class="gst-btn gst-btn-danger gst-btn-sm" id="gstOutBulkDel">Delete Selected (${state.selectedOutIds.size})</button>` : ""}
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead>
                <tr>
                  <th style="width:32px"><input type="checkbox" id="gstOutCheckAll" ${outRows.length && outRows.every(r => state.selectedOutIds.has(String(r.id))) ? "checked" : ""}></th>
                  <th>ID</th>
                  <th>Description</th>
                  <th>Nature (3.1)</th>
                  <th>G / S</th>
                  <th>HSN / SAC</th>
                  <th>Zero-Rated / Exp-SEZ</th>
                  <th>IGST / CGST / SGST</th>
                  <th>Schedule &amp; Valuation</th>
                  <th>e-Inv / e-Way</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${outRows.length ? outRows.map(r => `
                  <tr class="${r.is_non_gst ? "is-non-gst" : ""} ${r.status === "INACTIVE" ? "is-inactive" : ""}">
                    <td><input type="checkbox" data-out-sel="${esc(r.id)}" ${state.selectedOutIds.has(String(r.id)) ? "checked" : ""}></td>
                    <td class="gst-code">${esc(r.classification_code)}</td>
                    <td><strong>${esc(r.classification_name)}</strong>${r.description ? `<div style="font-size:11px;color:#475569">${esc(r.description)}</div>` : ""}</td>
                    <td><span class="gst-tag ${r.nature_of_supply === "OUT_31B_ZERO_RATED" ? "amber" : r.nature_of_supply === "OUT_31E_NON_GST" ? "red" : r.nature_of_supply === "OUT_31C_NIL_EXEMPT" ? "slate" : "blue"}">${esc(lblOutNature(r.nature_of_supply))}</span></td>
                    <td><span class="gst-tag ${r.goods_or_services === "SERVICES" ? "violet" : "cyan"}">${esc(r.goods_or_services)}</span></td>
                    <td class="gst-mono">${r.goods_or_services === "SERVICES" ? `SAC: ${esc(r.sac_code || "—")}` : `HSN: ${esc(r.hsn_code || "—")}`}</td>
                    <td style="font-size:11px">${r.nature_of_supply === "OUT_31B_ZERO_RATED" ? `${esc(lblZero(r.zero_rated_type))}<br><small>${esc(lblExp(r.export_sez_type))}</small>` : `<span style="color:#64748b">N/A (Frozen)</span>`}</td>
                    <td class="gst-mono"><strong>${fmtRate(r.igst_rate)}</strong><br><small style="color:#475569">${fmtRate(r.cgst_rate)} + ${fmtRate(r.sgst_rate)}</small></td>
                    <td style="font-size:11px">${esc(r.schedule_ref.replace(/_/g, " "))}<br><small style="color:#475569">${esc(lblVal(r.valuation_rule).split("—")[0])}</small></td>
                    <td class="gst-mono" style="font-size:10.5px">eInv: ${esc(r.einvoice_supply_type || "—")}<br>eWay: ${esc(r.eway_rule_code || "—")}</td>
                    <td><span class="gst-tag ${r.status === "ACTIVE" ? "green" : "red"}">${esc(r.status)}</span></td>
                    <td style="white-space:nowrap">
                      <button type="button" class="gst-btn gst-btn-sm" data-out-edit="${r.id}">Edit</button>
                      ${!r.is_non_gst ? `<button type="button" class="gst-btn gst-btn-sm" data-open-rate="${r.id}">+Rate</button>` : ""}
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="12" class="gst-empty">No outward GST classifications match your filter.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderInwardTab() {
      const d = state.inDraft;
      const m = meta();
      const nonGst = Boolean(d.is_non_gst);
      const isServices = d.goods_or_services === "SERVICES";
      const eligYes = d.eligible_itc !== false;
      const cgstAuto = nonGst ? 0 : halfRate(d.igst_rate);
      const sgstAuto = nonGst ? 0 : halfRate(d.igst_rate);
      const outwardIds = state.items.filter(x => x.supply_direction === "OUTWARD");
      const schMeta = m.scheduleRefs.find(s => s.code === d.schedule_ref) || { subItems: [] };

      const inRows = state.items
        .filter(x => x.supply_direction === "INWARD")
        .filter(x => {
          if (state.inFilter === "RCM") return x.is_rcm && !x.is_non_gst;
          if (state.inFilter === "NON_GST") return x.is_non_gst;
          if (state.inFilter === "REV") return x.itc_reversed_type && x.itc_reversed_type !== "NONE";
          return true;
        })
        .filter(x => {
          const q = state.inSearch.trim().toLowerCase();
          if (!q) return true;
          return `${x.classification_code} ${x.classification_name} ${x.hsn_code} ${x.sac_code} ${x.description}`.toLowerCase().includes(q);
        });

      return `
        <div class="gst-sheet">
          <div class="gst-sheet-head is-amber">
            <span>SHEET 02 · INWARD SUPPLY ENTRY FORM (PURCHASE / RCM / ITC) ${d.id ? `— EDITING ${esc(d.classification_code)}` : "— NEW RECORD"}</span>
            <small>GSTR-3B Table 4 Eligible ITC (YES Default)</small>
          </div>
          ${nonGst ? `
            <div class="gst-non-gst-banner">
              <span>⚠ (6) NON-GST SUPPLY = YES — ENTIRE FORM FROZEN! GST Tax, HSN/SAC, RCM &amp; ITC Classification are Not Applicable.</span>
              <span class="gst-tag red">FROZEN</span>
            </div>
          ` : ""}
          <div class="gst-grid-wrap">
            <table class="gst-xl-form">
              <thead>
                <tr>
                  <th class="xl-col-hdr" style="width:34px">#</th>
                  <th class="xl-col-hdr" style="width:210px">A · FIELD</th>
                  <th class="xl-col-hdr">B · VALUE / INPUT</th>
                  <th class="xl-col-hdr" style="width:210px">C · FIELD</th>
                  <th class="xl-col-hdr">D · VALUE / AUTO FORMULA</th>
                </tr>
              </thead>
              <tbody>
                <tr class="xl-section-bar is-red"><td colspan="5">1st QUESTION · (6) Non-GST Supply Gate Check (If YES → Freeze Entire Form)</td></tr>
                <tr>
                  <td class="xl-rn">01</td>
                  <td class="xl-lbl is-red">(6) Non GST Supply? * <small>Select FIRST before filling form</small></td>
                  <td class="xl-val is-highlight">
                    <select data-in-f="is_non_gst">
                      <option value="NO" ${!nonGst ? "selected" : ""}>NO — Normal GST / RCM Inward Supply</option>
                      <option value="YES" ${nonGst ? "selected" : ""}>YES — Non-GST Supply (Freeze Entire Form)</option>
                    </select>
                  </td>
                  <td class="xl-lbl is-amber">GST Mapped ID <small>Auto or link SAME as Outward</small></td>
                  <td class="xl-val" style="display:flex;gap:4px;align-items:center;">
                    <span class="gst-mono" style="padding:4px 8px;background:#f0fdf4;color:#166534;font-weight:700;border-radius:3px;">${d.id ? esc(d.classification_code) : "AUTO"}</span>
                    <select data-in-f="linked_mapped_id" ${nonGst ? "disabled" : ""} style="flex:1">
                      <option value="">-- Optional: Link Outward ID (SAME) --</option>
                      ${outwardIds.map(o => `<option value="${esc(o.classification_code)}" ${d.linked_mapped_id === o.classification_code ? "selected" : ""}>${esc(o.classification_code)} · ${esc(o.classification_name)}</option>`).join("")}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td class="xl-rn">02</td>
                  <td class="xl-lbl is-amber">GST Description / Name *</td>
                  <td class="xl-val" colspan="2">
                    <input type="text" data-in-f="classification_name" value="${esc(d.classification_name)}" maxlength="200" placeholder="e.g. Hired Truck GTA Freight (RCM 5%) or High-Speed Diesel">
                  </td>
                  <td class="xl-val">
                    <select data-in-f="status">
                      <option value="ACTIVE" ${d.status === "ACTIVE" ? "selected" : ""}>ACTIVE</option>
                      <option value="INACTIVE" ${d.status === "INACTIVE" ? "selected" : ""}>INACTIVE</option>
                    </select>
                  </td>
                </tr>
                <tr class="xl-section-bar is-amber"><td colspan="5">2 · Goods / Services Auto-Switch (HSN ↔ SAC) &amp; GST Tax Rate</td></tr>
                <tr>
                  <td class="xl-rn">03</td>
                  <td class="xl-lbl ${nonGst ? "" : "is-amber"}">GOODS / SERVICES * <small>${nonGst ? "Frozen" : (isServices ? "Shows SAC only" : "Shows HSN only")}</small></td>
                  <td class="xl-val ${nonGst ? "is-frozen" : "is-highlight"}">
                    <select data-in-f="goods_or_services" ${nonGst ? "disabled" : ""}>
                      <option value="GOODS" ${!isServices ? "selected" : ""}>GOODS</option>
                      <option value="SERVICES" ${isServices ? "selected" : ""}>SERVICES</option>
                    </select>
                  </td>
                  ${isServices ? `
                    <td class="xl-lbl ${nonGst ? "" : "is-green"}">SAC CODE (Services) <small>HSN auto-hidden</small></td>
                    <td class="xl-val ${nonGst ? "is-frozen" : ""}"><input type="text" data-in-f="sac_code" value="${nonGst ? "" : esc(d.sac_code)}" maxlength="16" placeholder="e.g. 996511" ${nonGst ? "disabled" : ""}></td>
                  ` : `
                    <td class="xl-lbl ${nonGst ? "" : "is-green"}">HSN CODE (Goods) <small>SAC auto-hidden</small></td>
                    <td class="xl-val ${nonGst ? "is-frozen" : ""}"><input type="text" data-in-f="hsn_code" value="${nonGst ? "" : esc(d.hsn_code)}" maxlength="16" placeholder="e.g. 401120" ${nonGst ? "disabled" : ""}></td>
                  `}
                </tr>
                <tr>
                  <td class="xl-rn">04</td>
                  <td class="xl-lbl ${nonGst ? "" : "is-green"}">IGST % * <small>${nonGst ? "Frozen at 0%" : "Enter total GST rate"}</small></td>
                  <td class="xl-val ${nonGst ? "is-frozen" : "is-highlight"}">
                    <input type="number" step="0.01" min="0" max="100" data-in-f="igst_rate" value="${nonGst ? 0 : esc(d.igst_rate)}" ${nonGst ? "disabled" : ""}>
                  </td>
                  <td class="xl-lbl ${nonGst ? "" : "is-green"}">CGST % &nbsp;|&nbsp; SGST % <small>Formula: = IGST ÷ 2</small></td>
                  <td class="xl-val is-auto ${nonGst ? "is-frozen" : ""}" id="gstInSplitPreview">${nonGst ? "NOT APPLICABLE (Frozen)" : `&lt;AUTO&gt; CGST: ${fmtRate(cgstAuto)} &nbsp;&nbsp;|&nbsp;&nbsp; SGST: ${fmtRate(sgstAuto)}`}</td>
                </tr>
                <tr>
                  <td class="xl-rn">05</td>
                  <td class="xl-lbl ${nonGst ? "" : "is-amber"}">Reverse Charge (RCM)? <small>GSTR-3B 3.1(d) Inward RCM</small></td>
                  <td class="xl-val ${nonGst ? "is-frozen" : ""}">
                    <select data-in-f="is_rcm" ${nonGst ? "disabled" : ""}>
                      <option value="NO" ${!d.is_rcm ? "selected" : ""}>NO — Forward Charge</option>
                      <option value="YES" ${d.is_rcm ? "selected" : ""}>YES — Liable to Reverse Charge (RCM)</option>
                    </select>
                  </td>
                  <td class="xl-lbl ${nonGst ? "" : "is-green"}">Cess % &nbsp;/&nbsp; Effective From</td>
                  <td class="xl-val ${nonGst ? "is-frozen" : ""}" style="display:flex;gap:4px;">
                    <input type="number" step="0.01" min="0" max="200" data-in-f="cess_rate" value="${nonGst ? 0 : esc(d.cess_rate)}" style="width:40%" ${nonGst ? "disabled" : ""}>
                    <input type="date" data-in-f="effective_from" value="${esc(d.effective_from)}" style="width:60%" ${nonGst ? "disabled" : ""}>
                  </td>
                </tr>
                <tr class="xl-section-bar is-emerald"><td colspan="5">3 · AB FURTHER CLASSIFIED — 4. Eligible ITC (Default YES · No Ineligible Master Mapping)</td></tr>
                <tr>
                  <td class="xl-rn">06</td>
                  <td class="xl-lbl ${nonGst ? "" : "is-green"}">4. Eligible ITC? * <small>Default YES for GST transactions</small></td>
                  <td class="xl-val ${nonGst ? "is-frozen" : "is-highlight"}">
                    <select data-in-f="eligible_itc" ${nonGst ? "disabled" : ""}>
                      <option value="YES" ${eligYes ? "selected" : ""}>YES — Eligible ITC (Default)</option>
                      <option value="NO" ${!eligYes ? "selected" : ""}>NO — Not Claimed Here</option>
                    </select>
                  </td>
                  <td class="xl-lbl ${nonGst || !eligYes ? "" : "is-green"}">(B) ITC Reversed <small>CGST Rules 38/42/43/17(5)/Others</small></td>
                  <td class="xl-val ${nonGst ? "is-frozen" : ""}">
                    <select data-in-f="itc_reversed_type" ${nonGst ? "disabled" : ""}>
                      ${m.itcReversedOptions.map(o => `<option value="${esc(o.code)}" ${d.itc_reversed_type === o.code ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td class="xl-rn">07</td>
                  <td class="xl-lbl ${nonGst || !eligYes ? "" : "is-green"}">(A) ITC Available <small>Whether in full or part</small></td>
                  <td class="xl-val ${nonGst || !eligYes ? "is-frozen" : ""}" colspan="3">
                    <select data-in-f="itc_available_type" ${nonGst || !eligYes ? "disabled" : ""}>
                      ${nonGst || !eligYes
                        ? `<option value="" selected>Not Applicable (${nonGst ? "Non-GST Supply Frozen" : "4. Eligible ITC = NO"})</option>`
                        : m.itcAvailableOptions.map(o => `<option value="${esc(o.code)}" ${d.itc_available_type === o.code ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
                    </select>
                  </td>
                </tr>
                <tr class="xl-section-bar is-violet"><td colspan="5">4 · Valuation, Schedule Reference &amp; Notes</td></tr>
                <tr>
                  <td class="xl-rn">08</td>
                  <td class="xl-lbl ${nonGst ? "" : "is-purple"}">Schedule (I / II / III)</td>
                  <td class="xl-val ${nonGst ? "is-frozen" : ""}">
                    <select data-in-f="schedule_ref" ${nonGst ? "disabled" : ""}>
                      ${m.scheduleRefs.map(s => `<option value="${esc(s.code)}" ${d.schedule_ref === s.code ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
                    </select>
                  </td>
                  <td class="xl-lbl ${nonGst ? "" : "is-purple"}">Valuation Rule</td>
                  <td class="xl-val ${nonGst ? "is-frozen" : ""}">
                    <select data-in-f="valuation_rule" ${nonGst ? "disabled" : ""}>
                      ${m.valuationRules.map(v => `<option value="${esc(v.code)}" ${d.valuation_rule === v.code ? "selected" : ""}>[${v.tier}] ${esc(v.label)}</option>`).join("")}
                    </select>
                  </td>
                </tr>
                <tr>
                  <td class="xl-rn">09</td>
                  <td class="xl-lbl">Law / Remark Note</td>
                  <td class="xl-val" colspan="3">
                    <input type="text" data-in-f="law_note" value="${esc(d.law_note)}" maxlength="500" placeholder="e.g. RCM paid in cash u/s 9(3); claimed in Table 4(A)(3)">
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="gst-callout is-amber">
            <strong>Reconciliation Architecture Note:</strong> Ineligible ITC mapping is intentionally NOT stored here.
            <strong>Table 4(D)(1)</strong> (ITC reclaimed after 4(B)(2)) and <strong>Table 4(D)(2)</strong> (Ineligible u/s 16(4) &amp; restricted due to PoS) are evaluated at the <strong>Transaction / GST Checking (GSTR-1 / 3B / IMS) Reconciliation</strong> stage.
            ${schMeta.subItems.length && !nonGst ? ` · Selected Schedule: <em>${esc(d.schedule_sub_item || schMeta.label)}</em>` : ""}
          </div>
          <div class="gst-entry-footer">
            <span style="font-size:11.5px;color:#475569;">${d.id ? `Editing existing Inward record <strong>${esc(d.classification_code)}</strong>` : "Ready to save new Inward classification."}</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="gst-btn" id="gstInReset">${d.id ? "Cancel Edit" : "Clear Sheet"}</button>
              <button type="button" class="gst-btn gst-btn-amber" id="gstInSave">${d.id ? "Update Inward Record" : "Save Inward Classification"}</button>
            </div>
          </div>
        </div>

        <div class="gst-sheet">
          <div class="gst-sheet-head is-amber">
            <span>INWARD SUPPLY REGISTER</span>
            <small>${inRows.length} Record(s)</small>
          </div>
          <div class="gst-toolbar">
            <input type="search" id="gstInSearch" value="${esc(state.inSearch)}" placeholder="Search GSTC ID, description, HSN or SAC...">
            <select id="gstInFilter">
              <option value="">All Inward Supplies</option>
              <option value="RCM" ${state.inFilter === "RCM" ? "selected" : ""}>RCM Only</option>
              <option value="NON_GST" ${state.inFilter === "NON_GST" ? "selected" : ""}>(6) Non-GST Only</option>
              <option value="REV" ${state.inFilter === "REV" ? "selected" : ""}>Has (B) ITC Reversal</option>
            </select>
            ${state.selectedInIds.size ? `<button type="button" class="gst-btn gst-btn-danger gst-btn-sm" id="gstInBulkDel">Delete Selected (${state.selectedInIds.size})</button>` : ""}
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead>
                <tr>
                  <th style="width:32px"><input type="checkbox" id="gstInCheckAll" ${inRows.length && inRows.every(r => state.selectedInIds.has(String(r.id))) ? "checked" : ""}></th>
                  <th>ID / Link</th>
                  <th>Description</th>
                  <th>Non-GST</th>
                  <th>G / S</th>
                  <th>HSN / SAC</th>
                  <th>RCM</th>
                  <th>IGST / CGST / SGST</th>
                  <th>4. Eligible ITC</th>
                  <th>(A) ITC Available</th>
                  <th>(B) ITC Reversed</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${inRows.length ? inRows.map(r => `
                  <tr class="${r.is_non_gst ? "is-non-gst" : ""} ${r.status === "INACTIVE" ? "is-inactive" : ""}">
                    <td><input type="checkbox" data-in-sel="${esc(r.id)}" ${state.selectedInIds.has(String(r.id)) ? "checked" : ""}></td>
                    <td class="gst-code">${esc(r.classification_code)}${r.linked_mapped_id ? `<div style="font-size:10px;color:#64748b">↳ ${esc(r.linked_mapped_id)}</div>` : ""}</td>
                    <td><strong>${esc(r.classification_name)}</strong>${r.law_note ? `<div style="font-size:11px;color:#475569">${esc(r.law_note)}</div>` : ""}</td>
                    <td>${r.is_non_gst ? `<span class="gst-tag red">YES · FROZEN</span>` : `<span class="gst-tag green">NO</span>`}</td>
                    <td>${r.is_non_gst ? `<span style="color:#64748b">Frozen</span>` : `<span class="gst-tag ${r.goods_or_services === "SERVICES" ? "violet" : "cyan"}">${esc(r.goods_or_services)}</span>`}</td>
                    <td class="gst-mono">${r.is_non_gst ? `<span style="color:#64748b">N/A</span>` : (r.goods_or_services === "SERVICES" ? `SAC: ${esc(r.sac_code || "—")}` : `HSN: ${esc(r.hsn_code || "—")}`)}</td>
                    <td>${r.is_non_gst ? "—" : (r.is_rcm ? `<span class="gst-tag amber">RCM YES</span>` : `<span class="gst-tag slate">NO</span>`)}</td>
                    <td class="gst-mono">${r.is_non_gst ? "0% (N/A)" : `<strong>${fmtRate(r.igst_rate)}</strong><br><small style="color:#475569">${fmtRate(r.cgst_rate)} + ${fmtRate(r.sgst_rate)}</small>`}</td>
                    <td>${r.is_non_gst ? `<span class="gst-tag red">FROZEN</span>` : (r.eligible_itc !== false ? `<span class="gst-tag green">YES</span>` : `<span class="gst-tag slate">NO</span>`)}</td>
                    <td style="font-size:11px;max-width:220px;">${r.is_non_gst || r.eligible_itc === false ? `<span style="color:#64748b">Not Applicable</span>` : esc(lblItcA(r.itc_available_type))}</td>
                    <td style="font-size:11px;">${r.is_non_gst ? "—" : (r.itc_reversed_type && r.itc_reversed_type !== "NONE" ? `<span class="gst-tag amber">${esc(lblItcR(r.itc_reversed_type))}</span>` : `<span style="color:#64748b">None</span>`)}</td>
                    <td><span class="gst-tag ${r.status === "ACTIVE" ? "green" : "red"}">${esc(r.status)}</span></td>
                    <td style="white-space:nowrap">
                      <button type="button" class="gst-btn gst-btn-sm" data-in-edit="${r.id}">Edit</button>
                      ${!r.is_non_gst ? `<button type="button" class="gst-btn gst-btn-sm" data-open-rate="${r.id}">+Rate</button>` : ""}
                    </td>
                  </tr>
                `).join("") : `<tr><td colspan="13" class="gst-empty">No inward GST classifications match your filter.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderRulesTab() {
      const m = meta();
      return `
        <div class="gst-sheet">
          <div class="gst-sheet-head is-teal">
            <span>CGST ACT SCHEDULES — SCHEDULE I, SCHEDULE II (SERVICES) &amp; SCHEDULE III</span>
            <small>Statutory Scope Classification</small>
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead>
                <tr><th>Schedule</th><th>Applies To</th><th>Legal Scope</th><th>Key Clauses</th></tr>
              </thead>
              <tbody>
                ${m.scheduleRefs.filter(s => s.code !== "NORMAL_SEC_7").map(s => `
                  <tr>
                    <td><strong>${esc(s.label)}</strong></td>
                    <td><span class="gst-tag ${s.appliesTo === "SERVICES" ? "violet" : "teal"}">${esc(s.appliesTo)}</span></td>
                    <td>${esc(s.scope)}</td>
                    <td><ul style="margin:0;padding-left:16px;font-size:11.5px;line-height:1.45;">${s.subItems.map(i => `<li>${esc(i)}</li>`).join("")}</ul></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="gst-sheet">
          <div class="gst-sheet-head is-violet">
            <span>VALUATION RULES (CGST SEC 15 &amp; RULES 27–35)</span>
            <small>Default vs Special Transaction-Level Rules</small>
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead>
                <tr><th>Rule</th><th>Tier</th><th>Valuation Formula / Rule</th><th>Implementation Level</th></tr>
              </thead>
              <tbody>
                ${m.valuationRules.map(v => `
                  <tr>
                    <td><strong>${esc(v.label)}</strong></td>
                    <td><span class="gst-tag ${v.tier === "DEFAULT" ? "green" : "amber"}">${esc(v.tier)}</span></td>
                    <td>${esc(v.scope)}</td>
                    <td><span class="gst-tag ${v.implLevel.startsWith("DIRECT") ? "blue" : "violet"}">${esc(v.implLevel)}</span></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="gst-sheet">
          <div class="gst-sheet-head is-slate">
            <span>GSTR-3B TABLE 4(D) — TRANSACTION / RECONCILIATION LEVEL ITC ITEMS</span>
            <small>NOT Mapped Statically in Master</small>
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead><tr><th>Table Ref</th><th>Item Description</th><th>Stage</th><th>System Handling</th></tr></thead>
              <tbody>
                ${m.transactionLevelItcNotes.map(n => `
                  <tr>
                    <td class="gst-code">${esc(n.table)}</td>
                    <td><strong>${esc(n.title)}</strong></td>
                    <td><span class="gst-tag amber">${esc(n.stage)}</span></td>
                    <td>${esc(n.handling)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderPosTab() {
      return `
        <div class="gst-sheet">
          <div class="gst-sheet-head is-violet">
            <span>PLACE OF SUPPLY (PoS) RULES — SEPARATE AUTO-TREATMENT MASTER</span>
            <small>Linked to Customer / Supplier Ledger State vs Company Branch State</small>
          </div>
          <div class="gst-callout is-violet">
            <strong>Why PoS is Separate:</strong> Place of Supply depends on the <strong>Customer / Supplier Ledger GSTIN / State</strong> and <strong>Company Branch State</strong> at transaction time — never hard-coded on HSN/SAC.
            Auto logic: <code>Same State → CGST + SGST</code> &nbsp;|&nbsp; <code>Different State → IGST</code> &nbsp;|&nbsp; <code>Outside India → Import/Export Rule</code>.
          </div>
          <form id="gstPosForm" class="gst-inline-grid">
            <div class="gst-field"><label>Rule Code *</label><input name="rule_code" required placeholder="e.g. POS-S-12-9"></div>
            <div class="gst-field"><label>IGST Section *</label><input name="section_ref" required placeholder="e.g. IGST Sec 12(9)"></div>
            <div class="gst-field"><label>Supply Type</label><select name="supply_type"><option value="GOODS">GOODS</option><option value="SERVICES">SERVICES</option></select></div>
            <div class="gst-field"><label>Scenario Name *</label><input name="scenario_name" required placeholder="e.g. Passenger Transport"></div>
            <div class="gst-field"><label>PoS Determined By *</label><input name="pos_determined_by" required placeholder="e.g. Place of embarkation"></div>
            <div class="gst-field"><label>Auto Tax Treatment *</label><input name="auto_treatment" required placeholder="IF Branch=PoS → CGST+SGST else IGST"></div>
            <div class="gst-field"><label>Ledger Trigger</label><input name="ledger_trigger" placeholder="Customer/Supplier GSTIN State"></div>
            <div class="gst-field" style="display:flex;align-items:flex-end;"><button type="submit" class="gst-btn gst-btn-primary">Save / Update PoS Rule</button></div>
          </form>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead><tr><th>Rule Code</th><th>Section</th><th>Type</th><th>Scenario</th><th>PoS Determined By</th><th>Auto Treatment</th><th>Ledger Trigger</th></tr></thead>
              <tbody>
                ${state.posRules.map(r => `
                  <tr>
                    <td class="gst-code">${esc(r.rule_code)}</td>
                    <td class="gst-mono">${esc(r.section_ref)}</td>
                    <td><span class="gst-tag ${r.supply_type === "SERVICES" ? "violet" : "cyan"}">${esc(r.supply_type)}</span></td>
                    <td><strong>${esc(r.scenario_name)}</strong></td>
                    <td>${esc(r.pos_determined_by)}</td>
                    <td><span class="gst-tag green">${esc(r.auto_treatment)}</span></td>
                    <td style="font-size:11.5px;color:#475569">${esc(r.ledger_trigger || "—")}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderEeTab() {
      const einv = state.eeRules.filter(r => r.category === "EINVOICE");
      const ewb = state.eeRules.filter(r => r.category === "EWAY_BILL");
      return `
        <div class="gst-sheet">
          <div class="gst-sheet-head is-cyan">
            <span>ADD / UPDATE e-INVOICE OR e-WAY BILL RULE</span>
            <small>Separate Statutory Compliance Master</small>
          </div>
          <form id="gstEeForm" class="gst-inline-grid">
            <div class="gst-field"><label>Category</label><select name="category"><option value="EINVOICE">e-Invoice (IRN / QR)</option><option value="EWAY_BILL">e-Way Bill (Rule 138)</option></select></div>
            <div class="gst-field"><label>Rule Code *</label><input name="rule_code" required placeholder="e.g. EWB-CUSTOM"></div>
            <div class="gst-field"><label>Rule Name *</label><input name="rule_name" required placeholder="e.g. Intra-state Special Limit"></div>
            <div class="gst-field"><label>Portal Code</label><input name="portal_code" placeholder="e.g. B2B / SEZWP / EXEMPT"></div>
            <div class="gst-field"><label>Applies When</label><input name="applies_when" placeholder="Condition..."></div>
            <div class="gst-field"><label>Threshold Rule</label><input name="threshold_rule" placeholder="e.g. > ₹50,000"></div>
            <div class="gst-field"><label>Exemption / Note</label><input name="exemption_note" placeholder="Notification or remark"></div>
            <div class="gst-field" style="display:flex;align-items:flex-end;"><button type="submit" class="gst-btn gst-btn-primary">Save Compliance Rule</button></div>
          </form>
        </div>

        <div class="gst-sheet">
          <div class="gst-sheet-head is-cyan">
            <span>e-INVOICE (IRN / QR) CLASSIFICATIONS</span>
            <small>${einv.length} Rules</small>
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead><tr><th>Rule Code</th><th>Rule Name</th><th>Portal Code</th><th>Applies When</th><th>Threshold</th><th>Exemption Note</th></tr></thead>
              <tbody>
                ${einv.map(r => `
                  <tr>
                    <td class="gst-code">${esc(r.rule_code)}</td>
                    <td><strong>${esc(r.rule_name)}</strong></td>
                    <td><span class="gst-tag cyan">${esc(r.portal_code || "—")}</span></td>
                    <td>${esc(r.applies_when)}</td>
                    <td class="gst-mono">${esc(r.threshold_rule)}</td>
                    <td style="font-size:11.5px;color:#475569">${esc(r.exemption_note)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="gst-sheet">
          <div class="gst-sheet-head is-teal">
            <span>e-WAY BILL CLASSIFICATIONS (RULE 138 CGST RULES)</span>
            <small>${ewb.length} Rules</small>
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead><tr><th>Rule Code</th><th>Rule Name</th><th>Portal Code</th><th>Applies When</th><th>Threshold</th><th>Compliance Note</th></tr></thead>
              <tbody>
                ${ewb.map(r => `
                  <tr>
                    <td class="gst-code">${esc(r.rule_code)}</td>
                    <td><strong>${esc(r.rule_name)}</strong></td>
                    <td><span class="gst-tag green">${esc(r.portal_code || "—")}</span></td>
                    <td>${esc(r.applies_when)}</td>
                    <td class="gst-mono">${esc(r.threshold_rule)}</td>
                    <td style="font-size:11.5px;color:#475569">${esc(r.exemption_note)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderAuditTab() {
      return `
        <div class="gst-sheet">
          <div class="gst-sheet-head is-teal">
            <span>EFFECTIVE-DATE GST RATE HISTORY</span>
            <small>${state.rateHistory.length} Rate Entry(s)</small>
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead><tr><th>Code</th><th>Direction</th><th>IGST %</th><th>CGST %</th><th>SGST %</th><th>Cess %</th><th>Effective From</th><th>Effective To</th><th>Notification</th><th>Reason</th></tr></thead>
              <tbody>
                ${state.rateHistory.length ? state.rateHistory.map(r => `
                  <tr>
                    <td class="gst-code">${esc(r.classification_code || "—")}</td>
                    <td><span class="gst-tag ${r.supply_direction === "INWARD" ? "amber" : "blue"}">${esc(r.supply_direction || "—")}</span></td>
                    <td class="gst-mono"><strong>${fmtRate(r.igst_rate)}</strong></td>
                    <td class="gst-mono">${fmtRate(r.cgst_rate)}</td>
                    <td class="gst-mono">${fmtRate(r.sgst_rate)}</td>
                    <td class="gst-mono">${fmtRate(r.cess_rate)}</td>
                    <td class="gst-mono">${esc(String(r.effective_from || "").slice(0, 10))}</td>
                    <td class="gst-mono">${esc(r.effective_to ? String(r.effective_to).slice(0, 10) : "Current")}</td>
                    <td>${esc(r.notification_ref || "—")}</td>
                    <td>${esc(r.reason || "—")}</td>
                  </tr>
                `).join("") : `<tr><td colspan="10" class="gst-empty">No rate history records yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="gst-sheet">
          <div class="gst-sheet-head is-slate">
            <span>AUDIT TRAIL LOG</span>
            <small>${state.auditTrail.length} Event(s)</small>
          </div>
          <div class="gst-grid-wrap">
            <table class="gst-xl-table">
              <thead><tr><th>Timestamp</th><th>Code</th><th>Action</th><th>Summary</th><th>Changed By</th></tr></thead>
              <tbody>
                ${state.auditTrail.length ? state.auditTrail.map(a => `
                  <tr>
                    <td class="gst-mono">${esc(String(a.changed_at || "").slice(0, 19).replace("T", " "))}</td>
                    <td class="gst-code">${esc(a.classification_code || "—")}</td>
                    <td><span class="gst-tag ${a.action === "DELETE" ? "red" : a.action === "RATE_CHANGE" ? "amber" : a.action === "CREATE" ? "green" : "blue"}">${esc(a.action)}</span></td>
                    <td>${esc(a.summary)}</td>
                    <td>${esc(a.changed_by_name || "ADMIN")}</td>
                  </tr>
                `).join("") : `<tr><td colspan="5" class="gst-empty">No audit events recorded yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderRateModal() {
      const item = state.rateModalItem;
      if (!item) return "";
      return `
        <div class="gst-modal" id="gstRateModal">
          <div class="gst-modal-card">
            <div class="gst-modal-head">
              <span>Add Effective-Date Rate — ${esc(item.classification_code)}</span>
              <button type="button" id="gstRateClose" aria-label="Close">&times;</button>
            </div>
            <form id="gstRateForm">
              <div class="gst-modal-body">
                <p style="margin:0 0 10px;font-size:12.5px;color:#334155;"><strong>${esc(item.classification_name)}</strong> (${esc(item.supply_direction)})</p>
                <div class="gst-form-grid">
                  <div class="gst-field"><label>New IGST % *</label><input name="igst_rate" type="number" step="0.01" min="0" max="100" required value="${esc(item.igst_rate)}"></div>
                  <div class="gst-field"><label>Cess %</label><input name="cess_rate" type="number" step="0.01" min="0" max="200" value="${esc(item.cess_rate || 0)}"></div>
                  <div class="gst-field"><label>Effective From *</label><input name="effective_from" type="date" required value="${todayStr()}"></div>
                  <div class="gst-field"><label>Effective To (Optional)</label><input name="effective_to" type="date"></div>
                  <div class="gst-field"><label>Notification Ref</label><input name="notification_ref" placeholder="e.g. Notif 09/2025-CT(R)"></div>
                  <div class="gst-field"><label>Reason / Note</label><input name="reason" placeholder="GST Council rate revision"></div>
                </div>
              </div>
              <div class="gst-modal-foot">
                <button type="button" class="gst-btn" id="gstRateCancel">Cancel</button>
                <button type="submit" class="gst-btn gst-btn-primary">Save Rate Change</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    function draw() {
      const rib = ribbonInfo();
      let bodyHtml = "";
      if (state.activeTab === "outward") bodyHtml = renderOutwardTab();
      else if (state.activeTab === "inward") bodyHtml = renderInwardTab();
      else if (state.activeTab === "rules") bodyHtml = renderRulesTab();
      else if (state.activeTab === "pos") bodyHtml = renderPosTab();
      else if (state.activeTab === "ee") bodyHtml = renderEeTab();
      else bodyHtml = renderAuditTab();

      host.innerHTML = `
        <section class="gst-wb" data-form-code="GST-001">
          <header class="gst-ribbon ${rib.cls}">
            <div class="gst-ribbon-title">
              <small>05 · FINANCE &amp; TAX COMPLIANCE · FY ${esc(fy())}</small>
              <h2>${esc(rib.title)}</h2>
            </div>
            <div class="gst-ribbon-actions">
              <button type="button" class="gst-btn gst-btn-excel" id="gstExportBtn">↓ Export Excel (.xlsx)</button>
              <button type="button" class="gst-btn" id="gstRefreshBtn">↻ Refresh</button>
            </div>
          </header>

          <div class="gst-formula-bar">
            <span class="gst-fx-badge">fx</span>
            <span class="gst-fx-text">${esc(formulaText())}</span>
            ${state.statusMsg ? `<span class="gst-status-msg is-${state.statusTone}">${esc(state.statusMsg)}</span>` : ""}
          </div>

          ${state.statusTone === "err" && state.statusMsg ? `
            <div class="gst-non-gst-banner" role="alert" style="margin:0;">
              <span>⚠ GST-001 API ERROR: ${esc(state.statusMsg)} — Dropdown rules loaded from built-in statutory defaults; click <strong>↻ Refresh</strong> after checking backend.</span>
            </div>
          ` : ""}

          <div class="gst-kpi-strip">
            <div class="gst-kpi"><span>Outward Supplies</span><b>${state.counts.outward}</b></div>
            <div class="gst-kpi is-amber"><span>Inward Supplies</span><b>${state.counts.inward}</b></div>
            <div class="gst-kpi is-emerald"><span>Inward RCM</span><b>${state.counts.rcm}</b></div>
            <div class="gst-kpi is-red"><span>(6) Non-GST Frozen</span><b>${state.counts.nonGst}</b></div>
            <div class="gst-kpi is-violet"><span>PoS / eInv / eWay Rules</span><b>${state.posRules.length + state.eeRules.length}</b></div>
          </div>

          <div class="gst-canvas">${bodyHtml}</div>

          <footer class="gst-btm-bar" role="tablist" aria-label="GST Workbook Sheets">
            <div class="gst-btm-tabs">
              <button type="button" role="tab" class="gst-ws-tab t-outward ${state.activeTab === "outward" ? "is-active" : ""}" data-ws-tab="outward">01 · Outward Supply <span class="gst-ws-count">${state.counts.outward}</span></button>
              <button type="button" role="tab" class="gst-ws-tab t-inward ${state.activeTab === "inward" ? "is-active" : ""}" data-ws-tab="inward">02 · Inward Supply <span class="gst-ws-count">${state.counts.inward}</span></button>
              <button type="button" role="tab" class="gst-ws-tab t-rules ${state.activeTab === "rules" ? "is-active" : ""}" data-ws-tab="rules">03 · Schedules &amp; Valuation</button>
              <button type="button" role="tab" class="gst-ws-tab t-pos ${state.activeTab === "pos" ? "is-active" : ""}" data-ws-tab="pos">04 · Place of Supply (PoS) <span class="gst-ws-count">${state.posRules.length}</span></button>
              <button type="button" role="tab" class="gst-ws-tab t-ee ${state.activeTab === "ee" ? "is-active" : ""}" data-ws-tab="ee">05 · e-Invoice &amp; e-Way <span class="gst-ws-count">${state.eeRules.length}</span></button>
              <button type="button" role="tab" class="gst-ws-tab t-audit ${state.activeTab === "audit" ? "is-active" : ""}" data-ws-tab="audit">06 · Rate History &amp; Audit <span class="gst-ws-count">${state.auditTrail.length}</span></button>
            </div>
            <div class="gst-btm-status">
              <span>${state.loading ? "SYNCING..." : "READY"}</span>
              <span>|</span>
              <span>GST-001 WORKBOOK</span>
            </div>
          </footer>
          ${renderRateModal()}
        </section>
      `;

      bind();
    }

    function bind() {
      // Bottom tabs + jump links
      host.querySelectorAll("[data-ws-tab], [data-jump-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
          state.activeTab = btn.dataset.wsTab || btn.dataset.jumpTab;
          draw();
        });
      });

      host.querySelector("#gstRefreshBtn")?.addEventListener("click", load);
      host.querySelector("#gstExportBtn")?.addEventListener("click", async () => {
        try {
          await downloadExcel();
          setStatus("Downloaded GST-001 multi-sheet Excel workbook (.xlsx).", "ok");
          draw();
        } catch (e) { setStatus(e.message, "err"); draw(); }
      });

      // Outward form bindings
      host.querySelectorAll("[data-out-f]").forEach(el => {
        const key = el.dataset.outF;
        const sync = (redraw) => {
          if (key === "igst_rate" || key === "cess_rate") {
            state.outDraft[key] = el.value === "" ? 0 : Number(el.value);
            if (key === "igst_rate") {
              const sp = host.querySelector("#gstOutSplitPreview");
              if (sp) sp.textContent = `<AUTO> CGST: ${fmtRate(halfRate(state.outDraft.igst_rate))}   |   SGST: ${fmtRate(halfRate(state.outDraft.igst_rate))}`;
            }
          } else {
            state.outDraft[key] = el.value;
          }
          if (key === "nature_of_supply") {
            if (el.value === "OUT_31B_ZERO_RATED") {
              state.outDraft.zero_rated_type = "WITHOUT_PAYMENT_LUT";
              state.outDraft.export_sez_type = state.outDraft.goods_or_services === "SERVICES" ? "EXPORT_SERVICES" : "EXPORT_GOODS";
            } else {
              state.outDraft.zero_rated_type = "NOT_APPLICABLE";
              state.outDraft.export_sez_type = "NOT_APPLICABLE";
              if (el.value === "OUT_31C_NIL_EXEMPT" || el.value === "OUT_31E_NON_GST") {
                state.outDraft.igst_rate = 0;
                state.outDraft.cess_rate = 0;
              }
            }
          }
          if (key === "goods_or_services") {
            if (el.value === "SERVICES") state.outDraft.hsn_code = "";
            else state.outDraft.sac_code = "";
          }
          if (key === "schedule_ref") state.outDraft.schedule_sub_item = "";
          if (redraw) draw();
        };
        el.addEventListener("change", () => sync(["nature_of_supply", "goods_or_services", "schedule_ref"].includes(key)));
        if (el.tagName === "INPUT") el.addEventListener("input", () => sync(false));
      });

      host.querySelector("#gstOutReset")?.addEventListener("click", () => {
        state.outDraft = blankOut();
        setStatus("Outward sheet cleared.", "info");
        draw();
      });

      host.querySelector("#gstOutSave")?.addEventListener("click", async () => {
        try {
          const d = state.outDraft;
          if (!String(d.classification_name || "").trim()) throw new Error("GST Description / Name is required.");
          if (d.id) {
            await apiReq(`${API}/${d.id}`, d, "PUT");
            setStatus(`Updated Outward classification ${d.classification_code}.`, "ok");
          } else {
            const res = await apiReq(API, d, "POST");
            setStatus(`Saved new Outward classification ${res.item.classification_code}.`, "ok");
          }
          state.outDraft = blankOut();
          await load();
        } catch (e) { setStatus(e.message, "err"); draw(); }
      });

      // Outward register search/filter/edit/bulk
      host.querySelector("#gstOutSearch")?.addEventListener("input", e => { state.outSearch = e.target.value; draw(); const inp = host.querySelector("#gstOutSearch"); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } });
      host.querySelector("#gstOutNatureFilter")?.addEventListener("change", e => { state.outNatureFilter = e.target.value; draw(); });
      host.querySelectorAll("[data-out-edit]").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = state.items.find(x => String(x.id) === btn.dataset.outEdit);
          if (item) { state.outDraft = { ...blankOut(), ...item, effective_from: String(item.effective_from || todayStr()).slice(0, 10) }; draw(); host.querySelector(".gst-canvas")?.scrollTo(0, 0); }
        });
      });
      host.querySelector("#gstOutCheckAll")?.addEventListener("change", e => {
        const boxes = [...host.querySelectorAll("[data-out-sel]")];
        if (e.target.checked) boxes.forEach(cb => state.selectedOutIds.add(String(cb.dataset.outSel)));
        else boxes.forEach(cb => state.selectedOutIds.delete(String(cb.dataset.outSel)));
        draw();
      });
      host.querySelectorAll("[data-out-sel]").forEach(cb => {
        cb.addEventListener("change", () => {
          const id = String(cb.dataset.outSel);
          if (cb.checked) state.selectedOutIds.add(id); else state.selectedOutIds.delete(id);
          draw();
        });
      });
      host.querySelector("#gstOutBulkDel")?.addEventListener("click", async () => {
        try {
          const ids = [...state.selectedOutIds].map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
          if (!ids.length) return;
          if (!window.confirm(`Delete ${ids.length} selected outward GST classification(s)?`)) return;
          const res = await apiReq(`${API}/bulk-delete`, { ids }, "POST");
          state.selectedOutIds.clear();
          setStatus(res.message || `Deleted ${res.deletedCount} record(s).`, "ok");
          await load();
        } catch (e) { setStatus(e.message, "err"); draw(); }
      });

      // Inward form bindings
      host.querySelectorAll("[data-in-f]").forEach(el => {
        const key = el.dataset.inF;
        const sync = (redraw) => {
          if (key === "is_non_gst") {
            state.inDraft.is_non_gst = el.value === "YES";
            if (state.inDraft.is_non_gst) {
              state.inDraft.igst_rate = 0; state.inDraft.cess_rate = 0;
              state.inDraft.hsn_code = ""; state.inDraft.sac_code = "";
              state.inDraft.is_rcm = false; state.inDraft.eligible_itc = false;
              state.inDraft.itc_available_type = ""; state.inDraft.itc_reversed_type = "NONE";
            } else {
              state.inDraft.eligible_itc = true;
              state.inDraft.itc_available_type = "4A5_ALL_OTHER";
            }
          } else if (key === "eligible_itc") {
            state.inDraft.eligible_itc = el.value === "YES";
            if (!state.inDraft.eligible_itc) state.inDraft.itc_available_type = "";
            else if (!state.inDraft.itc_available_type) state.inDraft.itc_available_type = "4A5_ALL_OTHER";
          } else if (key === "is_rcm") {
            state.inDraft.is_rcm = el.value === "YES";
            if (state.inDraft.is_rcm && state.inDraft.itc_available_type === "4A5_ALL_OTHER") {
              state.inDraft.itc_available_type = "4A3_RCM";
            }
          } else if (key === "itc_available_type") {
            state.inDraft.itc_available_type = el.value;
            if (el.value === "4A3_RCM" || el.value === "4A2_IMPORT_SERVICES" || el.value === "4A1_IMPORT_GOODS") {
              state.inDraft.is_rcm = true;
            }
          } else if (key === "linked_mapped_id") {
            state.inDraft.linked_mapped_id = el.value;
            const outRef = state.items.find(x => x.classification_code === el.value);
            if (outRef) {
              state.inDraft.classification_name = state.inDraft.classification_name || outRef.classification_name;
              state.inDraft.goods_or_services = outRef.goods_or_services;
              state.inDraft.hsn_code = outRef.hsn_code;
              state.inDraft.sac_code = outRef.sac_code;
              state.inDraft.igst_rate = outRef.igst_rate;
            }
          } else if (key === "goods_or_services") {
            state.inDraft.goods_or_services = el.value;
            if (el.value === "SERVICES") state.inDraft.hsn_code = "";
            else state.inDraft.sac_code = "";
          } else if (key === "igst_rate" || key === "cess_rate") {
            state.inDraft[key] = el.value === "" ? 0 : Number(el.value);
            if (key === "igst_rate") {
              const sp = host.querySelector("#gstInSplitPreview");
              if (sp && !state.inDraft.is_non_gst) {
                sp.textContent = `<AUTO> CGST: ${fmtRate(halfRate(state.inDraft.igst_rate))}   |   SGST: ${fmtRate(halfRate(state.inDraft.igst_rate))}`;
              }
            }
          } else {
            state.inDraft[key] = el.value;
          }
          if (redraw) draw();
        };
        el.addEventListener("change", () => sync(["is_non_gst", "eligible_itc", "goods_or_services", "linked_mapped_id", "is_rcm", "itc_available_type"].includes(key)));
        if (el.tagName === "INPUT") el.addEventListener("input", () => sync(false));
      });

      host.querySelector("#gstInReset")?.addEventListener("click", () => {
        state.inDraft = blankIn();
        setStatus("Inward sheet cleared (4. Eligible ITC defaulted to YES).", "info");
        draw();
      });

      host.querySelector("#gstInSave")?.addEventListener("click", async () => {
        try {
          const d = state.inDraft;
          if (!String(d.classification_name || "").trim()) throw new Error("GST Description / Name is required.");
          if (d.id) {
            await apiReq(`${API}/${d.id}`, d, "PUT");
            setStatus(`Updated Inward classification ${d.classification_code}.`, "ok");
          } else {
            const res = await apiReq(API, d, "POST");
            setStatus(`Saved new Inward classification ${res.item.classification_code}.`, "ok");
          }
          state.inDraft = blankIn();
          await load();
        } catch (e) { setStatus(e.message, "err"); draw(); }
      });

      host.querySelector("#gstInSearch")?.addEventListener("input", e => { state.inSearch = e.target.value; draw(); const inp = host.querySelector("#gstInSearch"); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } });
      host.querySelector("#gstInFilter")?.addEventListener("change", e => { state.inFilter = e.target.value; draw(); });
      host.querySelectorAll("[data-in-edit]").forEach(btn => {
        btn.addEventListener("click", () => {
          const item = state.items.find(x => String(x.id) === btn.dataset.inEdit);
          if (item) { state.inDraft = { ...blankIn(), ...item, effective_from: String(item.effective_from || todayStr()).slice(0, 10) }; draw(); host.querySelector(".gst-canvas")?.scrollTo(0, 0); }
        });
      });
      host.querySelector("#gstInCheckAll")?.addEventListener("change", e => {
        const boxes = [...host.querySelectorAll("[data-in-sel]")];
        if (e.target.checked) boxes.forEach(cb => state.selectedInIds.add(String(cb.dataset.inSel)));
        else boxes.forEach(cb => state.selectedInIds.delete(String(cb.dataset.inSel)));
        draw();
      });
      host.querySelectorAll("[data-in-sel]").forEach(cb => {
        cb.addEventListener("change", () => {
          const id = String(cb.dataset.inSel);
          if (cb.checked) state.selectedInIds.add(id); else state.selectedInIds.delete(id);
          draw();
        });
      });
      host.querySelector("#gstInBulkDel")?.addEventListener("click", async () => {
        try {
          const ids = [...state.selectedInIds].map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
          if (!ids.length) return;
          if (!window.confirm(`Delete ${ids.length} selected inward GST classification(s)?`)) return;
          const res = await apiReq(`${API}/bulk-delete`, { ids }, "POST");
          state.selectedInIds.clear();
          setStatus(res.message || `Deleted ${res.deletedCount} record(s).`, "ok");
          await load();
        } catch (e) { setStatus(e.message, "err"); draw(); }
      });

      // Rate History Modal
      host.querySelectorAll("[data-open-rate]").forEach(btn => {
        btn.addEventListener("click", () => {
          state.rateModalItem = state.items.find(x => String(x.id) === btn.dataset.openRate) || null;
          draw();
        });
      });
      host.querySelector("#gstRateClose")?.addEventListener("click", () => { state.rateModalItem = null; draw(); });
      host.querySelector("#gstRateCancel")?.addEventListener("click", () => { state.rateModalItem = null; draw(); });
      host.querySelector("#gstRateForm")?.addEventListener("submit", async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = Object.fromEntries(fd.entries());
        try {
          await apiReq(`${API}/${state.rateModalItem.id}/rates`, payload, "POST");
          setStatus(`Added effective-date rate for ${state.rateModalItem.classification_code}.`, "ok");
          state.rateModalItem = null;
          await load();
        } catch (err) { setStatus(err.message, "err"); draw(); }
      });

      // PoS Rule Form
      host.querySelector("#gstPosForm")?.addEventListener("submit", async e => {
        e.preventDefault();
        const payload = Object.fromEntries(new FormData(e.target).entries());
        try {
          await apiReq(`${API}/pos-rules`, payload, "POST");
          setStatus(`Saved Place of Supply rule ${payload.rule_code.toUpperCase()}.`, "ok");
          await load();
        } catch (err) { setStatus(err.message, "err"); draw(); }
      });

      // e-Invoice / e-Way Form
      host.querySelector("#gstEeForm")?.addEventListener("submit", async e => {
        e.preventDefault();
        const payload = Object.fromEntries(new FormData(e.target).entries());
        try {
          await apiReq(`${API}/ee-rules`, payload, "POST");
          setStatus(`Saved compliance rule ${payload.rule_code.toUpperCase()}.`, "ok");
          await load();
        } catch (err) { setStatus(err.message, "err"); draw(); }
      });
    }

    draw();
    load();
  }

  window.erpGstClassification = { render };
})();
