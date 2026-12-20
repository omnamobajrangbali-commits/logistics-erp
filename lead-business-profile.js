"use strict";
window.erpLeadBusinessProfile = function ({ host, api, message }) {
  host.innerHTML = `
    <section class="ldm-v2-business-view" id="ldmV2BusinessStandalone">
      <div id="ldmV2Message" class="ldm-v2-message" role="status" aria-live="polite"></div>
      <div id="ldmV2BusinessRegisterView">
      <div class="ldm-bp-hero">
        <div>
          <span class="ldm-v2-step">OBP-01 · OPEN LEAD REGISTER</span>
          <h3>Open Leads</h3>
          <p>Exact sync with <strong>05 · Action Done</strong>. Select rows to delete or click <strong>Open Profile</strong> to record full business requirements.</p>
        </div>
        <div class="ldm-bp-stats" id="ldmBpStats">
          <div class="ldm-bp-stat is-open"><span>OPEN LEADS</span><strong id="ldmBpStatOpen">0</strong></div>
          <div class="ldm-bp-stat is-closed"><span>CLOSED</span><strong id="ldmBpStatClosed">0</strong></div>
          <div class="ldm-bp-stat is-pending"><span>PENDING CALL</span><strong id="ldmBpStatPending">0</strong></div>
        </div>
      </div>
      <div class="ldm-bp-toolbar">
        <div class="ldm-bp-field-wrap is-search">
          <span>Search</span>
          <input type="search" id="ldmV2BusinessSearch" class="ldm-v2-business-search" placeholder="Upload ID, Lead ID, company, contact, phone, address...">
        </div>
        <div class="ldm-bp-field-wrap">
          <span>Upload Batch</span>
          <select id="ldmBpBatchFilter" class="ldm-bp-batch-select"><option value="ALL">All Uploads</option></select>
        </div>
        <div class="ldm-bp-toolbar-actions">
          <button type="button" id="ldmBpExportBtn" class="ldm-v2-secondary">↓ Export .XLSX</button>
          <button type="button" id="ldmBpDeleteSelected" class="ldm-v2-danger" disabled>🗑 Delete Selected</button>
          <button type="button" id="ldmV2RefreshBusiness" class="ldm-v2-secondary">↻ Refresh</button>
        </div>
      </div>
      <div class="ldm-v2-business-list-card ldm-bp-table-card">
        <div class="ldm-bp-table-meta">
          <span id="ldmBpShownCount">0 leads shown</span>
          <span id="ldmBpSelectedCount" hidden>0 selected</span>
        </div>
        <div class="ldm-v2-table-scroll"><table class="ldm-v2-table ldm-bp-table">
          <thead><tr>
            <th class="ldm-bp-col-check"><input type="checkbox" id="ldmBpSelectAll" aria-label="Select all open leads"></th>
            <th>Status</th>
            <th>Upload ID</th>
            <th>Lead ID</th>
            <th>Lead Source</th>
            <th>Company Name</th>
            <th>Contact Person</th>
            <th>Contact Number</th>
            <th>Address</th>
            <th>Call Outcome</th>
            <th class="ldm-bp-col-actions">Actions</th>
          </tr></thead>
          <tbody id="ldmV2BusinessLeadRows"><tr><td colspan="11" class="ldm-v2-empty">Loading Open leads...</td></tr></tbody>
        </table></div>
      </div>
      </div>
      <div id="ldmV2BusinessFormWrap" hidden>
        <div class="ldm-v2-business-profile-toolbar">
          <button type="button" id="ldmV2BackToOpenLeads" class="ldm-v2-secondary">← Back to Open Leads</button>
          <span class="ldm-v2-step">BUSINESS OPPORTUNITY WORKSPACE</span>
        </div>
        <div class="ldm-v2-business-selected"><strong id="ldmV2BusinessSelectedTitle">Lead Business Profile</strong><span id="ldmV2BusinessRecordMeta"></span></div>
        <div class="ldm-v2-lead-correction-card">
          <div class="ldm-v2-lead-correction-head"><strong>Lead Information Verification</strong><span>Correct details received during call / visit. Lead ID and Contact Number remain fixed.</span></div>
          <div class="ldm-v2-lead-correction-grid">
            <label>Lead Source<input id="ldmV2EditLeadSource" class="ldm-v2-header-edit"></label>
            <label>Company Name<input id="ldmV2EditCompanyName" class="ldm-v2-header-edit"></label>
            <label>Contact Person<input id="ldmV2EditContactPerson" class="ldm-v2-header-edit"></label>
            <label>Contact Number<input id="ldmV2EditContactNumber" class="ldm-v2-header-edit" readonly></label>
            <label class="is-address">Address<textarea id="ldmV2EditAddress" class="ldm-v2-header-edit"></textarea></label>
            <div class="ldm-v2-lead-correction-action"><button type="button" id="ldmV2SaveLeadHeaderProfile" class="ldm-v2-secondary">Save Lead Corrections</button></div>
          </div>
        </div>
        <div id="ldmV2BusinessSections" class="ldm-v2-business-sections"></div>
        <div class="ldm-v2-business-footer"><button type="button" id="ldmV2SaveBusinessProfile" class="ldm-v2-primary">Save / Update Business Profile</button></div>
      </div>
    </section>`;

  const $ = id => host.querySelector("#" + id);
  const mk = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  };

  const OTHER_LABEL = "Other (Specify)";
  const options = {
    // Section A — exact required strict lists
    industry: [
      "Manufacturing",
      "Construction & Infrastructure",
      "FMCG",
      "Food & Beverages",
      "Agriculture & Agro Products",
      "Pharmaceuticals",
      "Chemicals & Petrochemicals",
      "Iron & Steel",
      "Cement",
      "Mining & Minerals",
      "Automobile & Auto Components",
      "Electronics & Electricals",
      "Textiles & Garments",
      "Paper & Packaging",
      "Plastic & Rubber",
      "Retail & Wholesale Trading",
      "E-commerce",
      "Logistics & Transportation",
      "Oil & Gas",
      "Furniture & Wood Products",
      "Hardware & Building Materials",
      "Other (Specify)",
      "Not Yet Confirmed"
    ],
    natureOfBusiness: [
      "Manufacturer",
      "Wholesaler",
      "Distributor",
      "Retailer",
      "Importer",
      "Exporter",
      "Importer & Exporter",
      "Trader",
      "Supplier",
      "Contractor",
      "Dealer",
      "Stockist",
      "E-commerce Seller",
      "Logistics Service Provider",
      "Processing Unit",
      "Assembler",
      "Other (Specify)",
      "Not Yet Confirmed"
    ],
    mainProducts: [
      "Cement",
      "Steel & Iron Products",
      "Sand & Aggregates",
      "Bricks & Blocks",
      "Construction Materials",
      "Food Grains",
      "Rice & Pulses",
      "Fruits & Vegetables",
      "FMCG Products",
      "Pharmaceuticals",
      "Chemicals",
      "Fertilizers",
      "Coal",
      "Minerals & Ores",
      "Petroleum Products",
      "Machinery & Equipment",
      "Automobile Parts",
      "Electrical Goods",
      "Electronics",
      "Textiles & Garments",
      "Paper & Packaging Materials",
      "Plastic Products",
      "Rubber Products",
      "Furniture",
      "Consumer Goods",
      "Other (Specify)",
      "Not Yet Confirmed"
    ],
    natureOfGoods: [
      "General Cargo",
      "Bulk Cargo",
      "Loose Materials",
      "Bagged Goods",
      "Boxed / Carton Goods",
      "Palletized Goods",
      "Fragile Goods",
      "Perishable Goods",
      "Temperature-Controlled Goods",
      "Hazardous Goods",
      "Liquid Cargo",
      "Solid Cargo",
      "Heavy / Over-Dimensional Cargo",
      "High-Value Goods",
      "Industrial Raw Materials",
      "Finished Goods",
      "Semi-Finished Goods",
      "Agricultural Produce",
      "Refrigerated Goods",
      "Other (Specify)",
      "Not Yet Confirmed"
    ],
    operatingLocations: [
      "Local City",
      "Within District",
      "Within State",
      "Multiple States",
      "Eastern India",
      "Northern India",
      "Southern India",
      "Western India",
      "North-Eastern India",
      "Across India",
      "International",
      "Other (Specify)",
      "Not Yet Confirmed"
    ],
    // Sections B–E
    movement: ["Inbound", "Outbound", "Both", "Not Yet Confirmed"],
    frequency: ["Regular", "Seasonal", "Occasional", "Not Yet Confirmed"],
    quantity: ["MT", "CFT", "KG", "CBM", "Other (Specify)", "Not Yet Confirmed"],
    vehicle: [
      "Mini Truck",
      "Pickup (Tata Ace / Chhota Hathi)",
      "3-Wheeler Cargo",
      "407 / LCV",
      "709 / Intermediate Commercial Vehicle",
      "909 / 1109",
      "14-Wheeler Truck",
      "16-Wheeler Truck",
      "18-Wheeler Truck",
      "22-Wheeler Truck",
      "Trailer",
      "Container Truck",
      "Open Body Truck",
      "Closed Body Truck",
      "Half Body Truck",
      "Full Body Truck",
      "Flatbed Truck",
      "Tanker",
      "Tipper / Dumper",
      "Other (Specify)",
      "Not Yet Confirmed"
    ],
    body: [
      "Open Body",
      "Closed Body",
      "Container Body",
      "High Side Body",
      "Half Body",
      "Full Body",
      "Flatbed",
      "Platform Body",
      "Trailer",
      "Semi-Trailer",
      "Tipper / Dumper Body",
      "Tanker Body",
      "Refrigerated Body (Reefer)",
      "Insulated Body",
      "LCV Delivery Van",
      "Special Purpose Body",
      "Other (Specify)",
      "Not Yet Confirmed"
    ],
    load: ["Full Truck Load (FTL)", "Part Truck Load (PTL)", "Both (FTL + PTL)", "Not Yet Confirmed"],
    coverage: ["Single City", "Multiple Cities", "State", "Multiple States", "Region", "All India", "International", "Not Yet Confirmed"],
    rate: ["Trip-wise", "Per KM", "Per MT", "Monthly Contract", "Other (Specify)", "Not Yet Confirmed"],
    payment: [
      "Advance Payment",
      "Payment on Delivery (POD)",
      "Immediate Payment",
      "7 Days Credit",
      "15 Days Credit",
      "30 Days Credit",
      "45 Days Credit",
      "60 Days Credit",
      "Weekly Settlement",
      "Fortnightly Settlement",
      "Monthly Settlement",
      "Custom Terms",
      "Not Yet Confirmed"
    ],
    billing: [
      "Per Trip / Per Consignment",
      "Daily",
      "Weekly",
      "Fortnightly (Every 15 Days)",
      "Monthly",
      "Milestone-Based",
      "Custom Frequency",
      "Not Yet Confirmed"
    ],
    arrangement: [
      "Own Fleet",
      "Dedicated Transporter",
      "Multiple Transporters",
      "Market-Based Booking",
      "Transport Broker",
      "Mixed Arrangement",
      "Not Yet Confirmed"
    ],
    assessment: [
      "High Business Potential",
      "Medium Business Potential",
      "Low Business Potential",
      "Not Suitable for Our Services",
      "Further Evaluation Required",
      "Unable to Assess"
    ],
    problems: [
      "Truck Not Available",
      "Vehicle Shortage During Peak Season",
      "Last-Minute Vehicle Cancellation",
      "Preferred Vehicle Not Available",
      "Late Delivery",
      "Irregular Delivery Schedule",
      "Transit Delay",
      "Missed Delivery Commitment",
      "High Transportation Cost",
      "Frequent Rate Fluctuation",
      "Unexpected Additional Charges",
      "No Competitive Rates",
      "Poor Transporter Coordination",
      "Delayed Response",
      "Lack of Tracking Information",
      "Poor Customer Support",
      "Unprofessional Driver Behaviour",
      "Goods Damage",
      "Goods Shortage",
      "Improper Loading / Unloading",
      "Packaging Damage",
      "Theft / Loss Concern",
      "Delayed POD (Proof of Delivery)",
      "Missing Transport Documents",
      "Invoice / Billing Disputes",
      "GST / E-Way Bill Coordination Issues",
      "Unclear Billing",
      "Payment Disputes",
      "Unfavourable Credit Terms",
      "Advance Payment Pressure",
      "No Major Problem",
      "Other (Specify)"
    ]
  };

  const FALLBACK_LOCATIONS = [
    "Siliguri, Darjeeling, West Bengal",
    "Kolkata, Kolkata, West Bengal",
    "Asansol, Paschim Bardhaman, West Bengal",
    "Durgapur, Paschim Bardhaman, West Bengal",
    "Jalpaiguri, Jalpaiguri, West Bengal",
    "Cooch Behar, Cooch Behar, West Bengal",
    "Alipurduar, Alipurduar, West Bengal",
    "Malda, Malda, West Bengal",
    "Haldia, Purba Medinipur, West Bengal",
    "Dankuni, Hooghly, West Bengal",
    "Guwahati, Kamrup Metropolitan, Assam",
    "Gangtok, Gangtok, Sikkim",
    "Patna, Patna, Bihar",
    "Purnia, Purnia, Bihar",
    "Ranchi, Ranchi, Jharkhand",
    "Jamshedpur, East Singhbhum, Jharkhand",
    "Bhubaneswar, Khordha, Odisha",
    "Delhi, New Delhi, Delhi",
    "Mumbai, Mumbai Suburban, Maharashtra",
    "Pune, Pune, Maharashtra",
    "Ahmedabad, Ahmedabad, Gujarat",
    "Surat, Surat, Gujarat",
    "Bengaluru, Bengaluru Urban, Karnataka",
    "Chennai, Chennai, Tamil Nadu",
    "Hyderabad, Hyderabad, Telangana",
    "Jaipur, Jaipur, Rajasthan",
    "Lucknow, Lucknow, Uttar Pradesh",
    "Kanpur, Kanpur Nagar, Uttar Pradesh",
    "Indore, Indore, Madhya Pradesh",
    "Nagpur, Nagpur, Maharashtra"
  ];

  const LEGACY_VALUE_MAP = {
    "Other": OTHER_LABEL,
    "Delayed POD": "Delayed POD (Proof of Delivery)",
    "Fortnightly": "Fortnightly (Every 15 Days)",
    "Transport Broker / Agent": "Transport Broker"
  };

  const sections = [
    {
      key: "A",
      title: "A · Company Business Profile",
      fields: [
        [1, "Industry / Sector", "combo", options.industry],
        [2, "Nature of Business", "combo", options.natureOfBusiness],
        [3, "Main Products / Goods Handled", "combo", options.mainProducts],
        [5, "Nature of Goods", "combo", options.natureOfGoods],
        [6, "Business Operating Locations", "combo", options.operatingLocations]
      ]
    },
    {
      key: "B",
      title: "B · Transportation Requirement",
      fields: [
        [7, "Goods Movement Type", "combo", options.movement],
        [8, "Requirement Frequency", "combo", options.frequency],
        [9, "Expected Monthly Trips", "number"],
        [10, "Expected Monthly Quantity", "number"],
        [11, "Quantity Unit", "combo", options.quantity],
        [12, "Preferred Vehicle Type", "combo", options.vehicle],
        [13, "Preferred Vehicle Capacity", "text"],
        [14, "Preferred Vehicle Body Type", "combo", options.body],
        [15, "Load Type Preference", "combo", options.load]
      ]
    },
    {
      key: "C",
      title: "C · Route & Location Information",
      fields: [
        [16, "Movement Coverage", "combo", options.coverage],
        [17, "Origin Location", "location"],
        [18, "Destination Location", "location"],
        [19, "Major Business Routes", "textarea"],
        [20, "Other Operating Regions", "textarea"],
        [21, "Route Remarks", "textarea"]
      ]
    },
    {
      key: "D",
      title: "D · Commercial Information",
      fields: [
        [22, "Preferred Rate Basis", "combo", options.rate],
        [23, "Existing Transport Rate", "text"],
        [24, "Expected Transport Rate", "text"],
        [25, "Payment Terms", "combo", options.payment],
        [26, "Credit Period", "text"],
        [27, "Billing Frequency", "combo", options.billing],
        [28, "Existing Transporter", "text"],
        [29, "Current Transport Arrangement", "combo", options.arrangement]
      ]
    },
    {
      key: "E",
      title: "E · Business Opportunity",
      fields: [
        [30, "Current Transportation Problems", "multicombo", options.problems],
        [31, "Additional Transport Requirement", "textarea"],
        [32, "Expected Business Start Date", "date"],
        [33, "Estimated Monthly Business Value", "number"],
        [34, "Estimated Annual Business Value", "number"],
        [35, "Business Opportunity Remarks", "textarea"],
        [36, "Salesperson Assessment", "combo", options.assessment],
        [37, "Next Business Discussion Date", "date"]
      ]
    },
    {
      key: "F",
      title: "F · Record Information",
      fields: [
        [38, "Business Profile ID – Auto Generated", "readonly"],
        [39, "Lead ID – Auto Linked", "readonly"],
        [40, "Recorded By", "readonly"],
        [41, "Record Date", "readonly"],
        [42, "Last Modified By", "readonly"],
        [43, "Last Modified Date", "readonly"]
      ]
    }
  ];

  let leads = [], selected = null, profile = null, routes = [], auditHistory = [], leadAuditHistory = [];
  let fieldGetters = new Map();
  let openDropdownCleanup = null;
  let activeSelectSeq = 0;
  const locationCache = new Map();

  const list = $("ldmV2BusinessLeadRows"), wrap = $("ldmV2BusinessFormWrap"), sectionsHost = $("ldmV2BusinessSections");

  function closeAnyDropdown() {
    if (typeof openDropdownCleanup === "function") {
      const fn = openDropdownCleanup;
      openDropdownCleanup = null;
      fn();
    }
  }

  host.addEventListener("click", e => {
    if (!e.target.closest(".ldm-ss")) closeAnyDropdown();
  });

  function normalizeSingleOption(raw, opts) {
    const val = String(raw ?? "").trim();
    if (!val) return { value: "", other: "" };
    if (opts.includes(val)) return { value: val, other: "" };
    const mapped = LEGACY_VALUE_MAP[val];
    if (mapped && opts.includes(mapped)) return { value: mapped, other: "" };
    const ci = opts.find(o => o.toLowerCase() === val.toLowerCase());
    if (ci) return { value: ci, other: "" };
    if (opts.includes(OTHER_LABEL)) return { value: OTHER_LABEL, other: val };
    return { value: "", other: "" };
  }

  function normalizeMultiOptions(raw, opts) {
    const arr = Array.isArray(raw) ? raw : (typeof raw === "string" && raw.trim() ? raw.split(",").map(s => s.trim()) : []);
    const selectedSet = new Set();
    const extras = [];
    for (const item of arr) {
      const val = String(item ?? "").trim();
      if (!val) continue;
      if (opts.includes(val)) { selectedSet.add(val); continue; }
      const mapped = LEGACY_VALUE_MAP[val];
      if (mapped && opts.includes(mapped)) { selectedSet.add(mapped); continue; }
      const ci = opts.find(o => o.toLowerCase() === val.toLowerCase());
      if (ci) { selectedSet.add(ci); continue; }
      if (opts.includes(OTHER_LABEL)) { selectedSet.add(OTHER_LABEL); extras.push(val); }
    }
    return { values: Array.from(selectedSet), extraOther: extras.join("; ") };
  }

  // Strict Single-Select Searchable Combobox (blocks arbitrary free text; reveals Other (Specify) input)
  function createSearchableSelect({ fieldNo, opts, initialValue, initialOther, placeholder = "Search and select option..." }) {
    const container = mk("div", "ldm-ss");
    const norm = normalizeSingleOption(initialValue, opts);
    let currentValue = norm.value;
    let activeIdx = -1;

    const controlRow = mk("div", "ldm-ss-control");
    const input = mk("input", "ldm-v2-business-input ldm-ss-input");
    input.type = "text";
    input.autocomplete = "off";
    input.placeholder = placeholder;
    input.dataset.fieldNo = String(fieldNo);
    input.dataset.strictCombo = "true";
    input.value = currentValue;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");

    const clearBtn = mk("button", "ldm-ss-clear", "×");
    clearBtn.type = "button";
    clearBtn.title = "Clear selection";
    clearBtn.hidden = !currentValue;

    const caretBtn = mk("button", "ldm-ss-caret", "▾");
    caretBtn.type = "button";
    caretBtn.tabIndex = -1;
    caretBtn.setAttribute("aria-label", "Toggle options");

    const menu = mk("div", "ldm-ss-menu");
    menu.setAttribute("role", "listbox");
    menu.hidden = true;

    const otherInput = mk("input", "ldm-v2-business-input ldm-ss-other");
    otherInput.type = "text";
    otherInput.placeholder = "Please specify Other details...";
    otherInput.dataset.otherFor = String(fieldNo);
    otherInput.value = String(initialOther || norm.other || "");
    otherInput.hidden = currentValue !== OTHER_LABEL;

    function syncOtherAndClear() {
      clearBtn.hidden = !currentValue;
      otherInput.hidden = currentValue !== OTHER_LABEL;
      input.dataset.selectedValue = currentValue;
    }

    function selectOption(val) {
      currentValue = opts.includes(val) ? val : "";
      input.value = currentValue;
      syncOtherAndClear();
      closeMenu();
      if (currentValue === OTHER_LABEL) {
        setTimeout(() => otherInput.focus(), 0);
      }
    }

    function renderMenu(filterText) {
      const q = String(filterText || "").trim().toLowerCase();
      const filtered = q ? opts.filter(o => o.toLowerCase().includes(q)) : opts;
      menu.replaceChildren();
      activeIdx = -1;
      if (!filtered.length) {
        menu.appendChild(mk("div", "ldm-ss-empty", "No matching option — select from list only"));
        return;
      }
      filtered.forEach((opt, i) => {
        const item = mk("button", "ldm-ss-option" + (opt === currentValue ? " is-selected" : ""), opt);
        item.type = "button";
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(opt === currentValue));
        item.dataset.idx = String(i);
        item.addEventListener("mousedown", e => {
          e.preventDefault();
          selectOption(opt);
        });
        menu.appendChild(item);
      });
    }

    function openMenu(showAll = false) {
      closeAnyDropdown();
      container.classList.add("is-open");
      menu.hidden = false;
      input.setAttribute("aria-expanded", "true");
      renderMenu(showAll ? "" : input.value);
      openDropdownCleanup = () => closeMenu();
    }

    function closeMenu() {
      container.classList.remove("is-open");
      menu.hidden = true;
      input.setAttribute("aria-expanded", "false");
      // Strictly reject arbitrary free text not in opts
      if (input.value !== currentValue) {
        input.value = currentValue;
      }
      if (openDropdownCleanup) openDropdownCleanup = null;
    }

    function moveActive(dir) {
      const items = Array.from(menu.querySelectorAll(".ldm-ss-option"));
      if (!items.length) return;
      activeIdx = (activeIdx + dir + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle("is-highlighted", i === activeIdx));
      items[activeIdx].scrollIntoView({ block: "nearest" });
    }

    input.addEventListener("focus", () => {
      openMenu(true);
      input.select();
    });
    input.addEventListener("input", () => {
      if (menu.hidden) openMenu(false);
      else renderMenu(input.value);
    });
    input.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (menu.hidden) openMenu(true);
        else moveActive(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!menu.hidden) moveActive(-1);
      } else if (e.key === "Enter") {
        if (!menu.hidden) {
          e.preventDefault();
          const items = Array.from(menu.querySelectorAll(".ldm-ss-option"));
          if (activeIdx >= 0 && items[activeIdx]) {
            selectOption(items[activeIdx].textContent);
          } else if (items.length === 1) {
            selectOption(items[0].textContent);
          }
        }
      } else if (e.key === "Escape") {
        closeMenu();
      }
    });
    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (!container.contains(document.activeElement)) closeMenu();
      }, 120);
    });

    clearBtn.addEventListener("mousedown", e => {
      e.preventDefault();
      e.stopPropagation();
      currentValue = "";
      input.value = "";
      otherInput.value = "";
      syncOtherAndClear();
      openMenu(true);
      input.focus();
    });

    caretBtn.addEventListener("mousedown", e => {
      e.preventDefault();
      e.stopPropagation();
      if (menu.hidden) {
        input.focus();
        openMenu(true);
      } else {
        closeMenu();
      }
    });

    controlRow.appendChild(input);
    controlRow.appendChild(clearBtn);
    controlRow.appendChild(caretBtn);
    container.appendChild(controlRow);
    container.appendChild(menu);
    container.appendChild(otherInput);
    syncOtherAndClear();

    return {
      el: container,
      getValue: () => currentValue,
      getOther: () => currentValue === OTHER_LABEL ? otherInput.value.trim() : ""
    };
  }

  // Strict Multi-Select Searchable Combobox (with chips, checkboxes, Other (Specify) reveal)
  function createSearchableMultiSelect({ fieldNo, opts, initialValues, initialOther, placeholder = "Search and select problems..." }) {
    const container = mk("div", "ldm-ss ldm-ss-multi");
    const norm = normalizeMultiOptions(initialValues, opts);
    let selectedValues = norm.values.slice();

    const chipsWrap = mk("div", "ldm-ss-chips");
    const controlRow = mk("div", "ldm-ss-control");
    const input = mk("input", "ldm-v2-business-input ldm-ss-input");
    input.type = "text";
    input.autocomplete = "off";
    input.placeholder = placeholder;
    input.dataset.strictMulti = String(fieldNo);

    const caretBtn = mk("button", "ldm-ss-caret", "▾");
    caretBtn.type = "button";
    caretBtn.tabIndex = -1;
    caretBtn.setAttribute("aria-label", "Toggle multi-select options");

    const menu = mk("div", "ldm-ss-menu ldm-ss-menu-multi");
    menu.hidden = true;

    const otherInput = mk("input", "ldm-v2-business-input ldm-ss-other ldm-v2-problem-other");
    otherInput.type = "text";
    otherInput.placeholder = "Describe Other transportation problem...";
    otherInput.dataset.otherFor = String(fieldNo);
    otherInput.value = String(initialOther || norm.extraOther || "");
    otherInput.hidden = !selectedValues.includes(OTHER_LABEL);

    function renderChips() {
      chipsWrap.replaceChildren();
      if (!selectedValues.length) {
        chipsWrap.hidden = true;
      } else {
        chipsWrap.hidden = false;
        selectedValues.forEach(val => {
          const chip = mk("span", "ldm-ss-chip");
          chip.appendChild(mk("span", null, val));
          const rm = mk("button", "ldm-ss-chip-rm", "×");
          rm.type = "button";
          rm.setAttribute("aria-label", "Remove " + val);
          rm.addEventListener("click", e => {
            e.preventDefault();
            e.stopPropagation();
            selectedValues = selectedValues.filter(v => v !== val);
            renderChips();
            renderMenu(input.value);
          });
          chip.appendChild(rm);
          chipsWrap.appendChild(chip);
        });
      }
      otherInput.hidden = !selectedValues.includes(OTHER_LABEL);
    }

    function toggleOption(val) {
      if (!opts.includes(val)) return;
      if (selectedValues.includes(val)) {
        selectedValues = selectedValues.filter(v => v !== val);
      } else {
        selectedValues = [...selectedValues, val];
      }
      renderChips();
      renderMenu(input.value);
      if (val === OTHER_LABEL && selectedValues.includes(OTHER_LABEL)) {
        setTimeout(() => otherInput.focus(), 0);
      }
    }

    function renderMenu(filterText) {
      const q = String(filterText || "").trim().toLowerCase();
      const filtered = q ? opts.filter(o => o.toLowerCase().includes(q)) : opts;
      menu.replaceChildren();
      if (!filtered.length) {
        menu.appendChild(mk("div", "ldm-ss-empty", "No matching option — select from list only"));
        return;
      }
      filtered.forEach(opt => {
        const checked = selectedValues.includes(opt);
        const row = mk("label", "ldm-ss-option ldm-ss-check-option" + (checked ? " is-selected" : ""));
        const cb = mk("input");
        cb.type = "checkbox";
        cb.checked = checked;
        cb.addEventListener("change", e => {
          e.stopPropagation();
          toggleOption(opt);
        });
        row.appendChild(cb);
        row.appendChild(mk("span", null, opt));
        row.addEventListener("mousedown", e => {
          if (e.target !== cb) {
            e.preventDefault();
            toggleOption(opt);
          }
        });
        menu.appendChild(row);
      });
    }

    function openMenu() {
      closeAnyDropdown();
      container.classList.add("is-open");
      menu.hidden = false;
      renderMenu(input.value);
      openDropdownCleanup = () => closeMenu();
    }

    function closeMenu() {
      container.classList.remove("is-open");
      menu.hidden = true;
      input.value = "";
      if (openDropdownCleanup) openDropdownCleanup = null;
    }

    input.addEventListener("focus", openMenu);
    input.addEventListener("input", () => {
      if (menu.hidden) openMenu();
      else renderMenu(input.value);
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") closeMenu();
      else if (e.key === "Enter") e.preventDefault();
    });
    caretBtn.addEventListener("mousedown", e => {
      e.preventDefault();
      e.stopPropagation();
      if (menu.hidden) { input.focus(); openMenu(); }
      else closeMenu();
    });

    controlRow.appendChild(input);
    controlRow.appendChild(caretBtn);
    container.appendChild(chipsWrap);
    container.appendChild(controlRow);
    container.appendChild(menu);
    container.appendChild(otherInput);
    renderChips();

    return {
      el: container,
      getValue: () => selectedValues.slice(),
      getOther: () => selectedValues.includes(OTHER_LABEL) ? otherInput.value.trim() : ""
    };
  }

  // Indian Cities Data API Searchable Combobox (strict list selection with offline fallback)
  async function fetchIndianLocations(q) {
    const key = q.toLowerCase();
    if (locationCache.has(key)) return locationCache.get(key);
    try {
      const response = await fetch("https://lgd-json-api.vercel.app/api/search?q=" + encodeURIComponent(q) + "&limit=15", {
        headers: { Accept: "application/json" }
      });
      if (!response.ok) throw new Error("API unavailable");
      const json = await response.json();
      const data = json?.data || json?.results || json;
      const out = [];
      const seen = new Set();
      const part = v => typeof v === "string" ? v : (v && typeof v === "object" ? (v.name || v.label || "") : "");
      const add = x => {
        const value = typeof x === "string"
          ? x.trim()
          : [part(x?.name || x?.label), part(x?.district_name || x?.district), part(x?.state_name || x?.state)].filter(Boolean).join(", ");
        if (value && !seen.has(value)) { seen.add(value); out.push(value); }
      };
      if (Array.isArray(data)) data.forEach(add);
      else if (data && typeof data === "object") Object.values(data).forEach(v => Array.isArray(v) ? v.forEach(add) : add(v));
      if (out.length) {
        locationCache.set(key, out);
        return out;
      }
    } catch {
      // Fallback to curated list below
    }
    return FALLBACK_LOCATIONS.filter(x => x.toLowerCase().includes(key));
  }

  function createLocationCombobox({ fieldNo, initialValue, onChange, placeholder = "Search Indian city, district or state..." }) {
    const container = mk("div", "ldm-ss ldm-ss-location");
    let currentValue = String(initialValue || "").trim();
    let timer = null;
    let reqId = 0;

    const controlRow = mk("div", "ldm-ss-control");
    const input = mk("input", "ldm-v2-business-input ldm-ss-input");
    input.type = "text";
    input.autocomplete = "off";
    input.placeholder = placeholder;
    input.value = currentValue;
    if (fieldNo != null) input.dataset.fieldNo = String(fieldNo);

    const clearBtn = mk("button", "ldm-ss-clear", "×");
    clearBtn.type = "button";
    clearBtn.hidden = !currentValue;

    const caretBtn = mk("button", "ldm-ss-caret", "▾");
    caretBtn.type = "button";
    caretBtn.tabIndex = -1;

    const menu = mk("div", "ldm-ss-menu");
    menu.hidden = true;

    function pick(val) {
      currentValue = val;
      input.value = val;
      clearBtn.hidden = !currentValue;
      closeMenu();
      if (typeof onChange === "function") onChange(currentValue);
    }

    function renderItems(items, emptyMsg = "Type 2+ characters to search Indian Cities...") {
      menu.replaceChildren();
      if (!items.length) {
        menu.appendChild(mk("div", "ldm-ss-empty", emptyMsg));
        return;
      }
      items.forEach(val => {
        const btn = mk("button", "ldm-ss-option" + (val === currentValue ? " is-selected" : ""), val);
        btn.type = "button";
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          pick(val);
        });
        menu.appendChild(btn);
      });
    }

    function openMenu() {
      closeAnyDropdown();
      container.classList.add("is-open");
      menu.hidden = false;
      const q = input.value.trim();
      if (q.length >= 2) doSearch(q);
      else renderItems(FALLBACK_LOCATIONS.slice(0, 15));
      openDropdownCleanup = () => closeMenu();
    }

    function closeMenu() {
      container.classList.remove("is-open");
      menu.hidden = true;
      if (input.value !== currentValue) {
        input.value = currentValue;
      }
      if (openDropdownCleanup) openDropdownCleanup = null;
    }

    function doSearch(q) {
      const myReq = ++reqId;
      clearTimeout(timer);
      if (q.length < 2) {
        renderItems(FALLBACK_LOCATIONS.slice(0, 15));
        return;
      }
      renderItems([], "Searching Indian Cities API...");
      timer = setTimeout(async () => {
        const results = await fetchIndianLocations(q);
        if (myReq !== reqId || menu.hidden) return;
        renderItems(results, "No matching Indian city/state found.");
      }, 220);
    }

    input.addEventListener("focus", () => {
      openMenu();
      input.select();
    });
    input.addEventListener("input", () => {
      if (menu.hidden) openMenu();
      doSearch(input.value.trim());
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") closeMenu();
      else if (e.key === "Enter" && !menu.hidden) {
        e.preventDefault();
        const first = menu.querySelector(".ldm-ss-option");
        if (first) pick(first.textContent);
      }
    });
    input.addEventListener("blur", () => {
      setTimeout(() => {
        if (!container.contains(document.activeElement)) closeMenu();
      }, 120);
    });
    clearBtn.addEventListener("mousedown", e => {
      e.preventDefault();
      e.stopPropagation();
      currentValue = "";
      input.value = "";
      clearBtn.hidden = true;
      if (typeof onChange === "function") onChange("");
      openMenu();
      input.focus();
    });
    caretBtn.addEventListener("mousedown", e => {
      e.preventDefault();
      e.stopPropagation();
      if (menu.hidden) { input.focus(); openMenu(); }
      else closeMenu();
    });

    controlRow.appendChild(input);
    controlRow.appendChild(clearBtn);
    controlRow.appendChild(caretBtn);
    container.appendChild(controlRow);
    container.appendChild(menu);

    return {
      el: container,
      getValue: () => currentValue
    };
  }

  function headerMeta(p) {
    return {
      37: p?.business_profile_id || "",
      38: selected?.lead_code || p?.lead_code || "",
      39: p?.recorded_by || "",
      40: p?.record_date || p?.created_at || "",
      41: p?.last_modified_by || p?.modified_by || "",
      42: p?.last_modified_date || p?.modified_at || ""
    };
  }

  function renderRoutes() {
    const panel = $("ldmV2BusinessRoutes");
    if (!panel) return;
    panel.replaceChildren();
    const title = mk("div", "ldm-v2-route-head");
    title.appendChild(mk("strong", null, "Multiple Business Routes"));
    const add = mk("button", "ldm-v2-secondary", "+ Add Route");
    add.type = "button";
    add.addEventListener("click", () => {
      routes.push({ origin_location: "", destination_location: "", route_remarks: "" });
      renderRoutes();
    });
    title.appendChild(add);
    panel.appendChild(title);
    if (!routes.length) {
      panel.appendChild(mk("p", "ldm-v2-note", "No individual route recorded. Broad coverage such as All India remains a broad statement."));
    }
    routes.forEach((route, index) => {
      const card = mk("div", "ldm-v2-route-row");
      [["Origin Location", "origin_location"], ["Destination Location", "destination_location"], ["Route Remarks", "route_remarks"]].forEach(([label, key]) => {
        const box = mk("label", "ldm-v2-business-field");
        box.appendChild(mk("span", null, label));
        if (key === "route_remarks") {
          const input = mk("textarea");
          input.className = "ldm-v2-business-input";
          input.value = route[key] || "";
          input.addEventListener("change", () => { routes[index][key] = input.value.trim(); });
          input.addEventListener("blur", () => { routes[index][key] = input.value.trim(); });
          box.appendChild(input);
        } else {
          const combo = createLocationCombobox({
            fieldNo: null,
            initialValue: route[key] || "",
            onChange: val => { routes[index][key] = val; }
          });
          box.appendChild(combo.el);
        }
        card.appendChild(box);
      });
      const remove = mk("button", "ldm-v2-danger", "Remove");
      remove.type = "button";
      remove.addEventListener("click", () => { routes.splice(index, 1); renderRoutes(); });
      card.appendChild(remove);
      panel.appendChild(card);
    });
  }

  function activateTab(key) {
    closeAnyDropdown();
    host.querySelectorAll("[data-bp-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.bpTab === key));
    host.querySelectorAll("[data-bp-panel]").forEach(p => { p.hidden = p.dataset.bpPanel !== key; });
  }

  function renderAuditHistory(panel) {
    const awrap = mk("div", "ldm-v2-audit-wrap");
    awrap.appendChild(mk("h4", null, "Business Profile Change History"));
    if (!auditHistory.length) awrap.appendChild(mk("p", "ldm-v2-note", "No Business Profile changes recorded yet."));
    auditHistory.forEach(item => {
      const row = mk("div", "ldm-v2-audit-entry");
      row.appendChild(mk("strong", null, new Date(item.modified_at).toLocaleString("en-IN")));
      row.appendChild(mk("span", null, "Modified by " + (item.modified_by || "Unknown user")));
      const before = item.previous_profile_data || {}, after = item.updated_profile_data || {};
      const changed = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).filter(k => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
      row.appendChild(mk("small", null, changed.length ? "Changed field numbers: " + changed.join(", ") : "Route / record information updated"));
      awrap.appendChild(row);
    });
    awrap.appendChild(mk("h4", null, "Lead Master Correction History"));
    if (!leadAuditHistory.length) awrap.appendChild(mk("p", "ldm-v2-note", "No Lead Master corrections recorded."));
    leadAuditHistory.forEach(item => {
      const row = mk("div", "ldm-v2-audit-entry");
      row.appendChild(mk("strong", null, item.field_name || "Lead field"));
      row.appendChild(mk("span", null, (item.old_value || "—") + "  →  " + (item.new_value || "—")));
      row.appendChild(mk("small", null, (item.modified_by || "Unknown user") + " · " + new Date(item.modified_at).toLocaleString("en-IN")));
      awrap.appendChild(row);
    });
    panel.appendChild(awrap);
  }

  function renderProfile(p) {
    closeAnyDropdown();
    fieldGetters = new Map();
    sectionsHost.replaceChildren();
    const nav = mk("nav", "ldm-v2-business-tabs");
    nav.setAttribute("aria-label", "Business Profile sections");
    const data = p?.profile_data || {}, auto = headerMeta(p);
    sections.forEach((section, index) => {
      const btn = mk("button", index === 0 ? "is-active" : "", section.title);
      btn.type = "button";
      btn.dataset.bpTab = section.key;
      btn.addEventListener("click", () => activateTab(section.key));
      nav.appendChild(btn);

      const panel = mk("section", "ldm-v2-business-tab-panel");
      panel.dataset.bpPanel = section.key;
      panel.hidden = index !== 0;

      const grid = mk("div", "ldm-v2-business-grid");
      section.fields.forEach(field => {
        const [no, label, type, opts] = field;
        const box = mk("div", "ldm-v2-business-field");
        const lbl = mk("span", null, no + ". " + label);
        box.appendChild(lbl);

        const rawVal = no >= 37 ? auto[no] : data[String(no)];
        const rawOther = data[String(no) + "_other"] || "";

        if (type === "combo") {
          const ctrl = createSearchableSelect({
            fieldNo: no,
            opts: opts || [],
            initialValue: rawVal,
            initialOther: rawOther,
            placeholder: "Search & select " + label + "..."
          });
          box.appendChild(ctrl.el);
          fieldGetters.set(String(no), ctrl);
        } else if (type === "multicombo") {
          const ctrl = createSearchableMultiSelect({
            fieldNo: no,
            opts: opts || [],
            initialValues: rawVal,
            initialOther: rawOther,
            placeholder: "Search & select multiple problems..."
          });
          box.appendChild(ctrl.el);
          fieldGetters.set(String(no), ctrl);
        } else if (type === "location") {
          const ctrl = createLocationCombobox({
            fieldNo: no,
            initialValue: rawVal
          });
          box.appendChild(ctrl.el);
          fieldGetters.set(String(no), ctrl);
        } else {
          let el;
          if (type === "textarea") { el = mk("textarea"); el.rows = 2; }
          else { el = mk("input"); el.type = type === "readonly" ? "text" : type; }
          el.className = "ldm-v2-business-input";
          el.dataset.fieldNo = String(no);
          el.value = rawVal == null ? "" : String(rawVal);
          if (type === "readonly") { el.readOnly = true; el.disabled = true; }
          box.appendChild(el);
          if (type !== "readonly") {
            fieldGetters.set(String(no), { getValue: () => el.value.trim(), getOther: () => "" });
          }
        }
        grid.appendChild(box);
      });
      panel.appendChild(grid);
      if (section.key === "F") renderAuditHistory(panel);
      if (section.key === "C") {
        const routesHost = mk("div");
        routesHost.id = "ldmV2BusinessRoutes";
        panel.appendChild(routesHost);
      }
      sectionsHost.appendChild(panel);
    });
    sectionsHost.prepend(nav);
    renderRoutes();
  }

  function makeFixedInput(val) {
    const inp = mk("input", "ldm-v2-header-edit ldm-v2-fixed-input");
    inp.type = "text";
    inp.value = val == null ? "" : String(val);
    inp.readOnly = true;
    inp.disabled = true;
    return inp;
  }

  function updateBpSelectionUI() {
    const checks = Array.from(list.querySelectorAll(".ldm-bp-row-check"));
    const visibleChecks = checks.filter(ch => !ch.closest("tr")?.hidden);
    const checkedCount = checks.filter(ch => ch.checked).length;
    const delBtn = $("ldmBpDeleteSelected");
    if (delBtn) {
      delBtn.disabled = checkedCount === 0;
      delBtn.textContent = checkedCount > 0 ? `🗑 Delete Selected (${checkedCount})` : "🗑 Delete Selected";
    }
    const selBadge = $("ldmBpSelectedCount");
    if (selBadge) {
      selBadge.hidden = checkedCount === 0;
      selBadge.textContent = checkedCount + " selected";
    }
    const allBox = $("ldmBpSelectAll");
    if (allBox) {
      const visChecked = visibleChecks.filter(ch => ch.checked).length;
      allBox.checked = visibleChecks.length > 0 && visChecked === visibleChecks.length;
      allBox.indeterminate = visChecked > 0 && visChecked < visibleChecks.length;
    }
  }

  function populateBpBatchSelect(rows) {
    const sel = $("ldmBpBatchFilter");
    if (!sel) return;
    const prev = sel.value || "ALL";
    const counts = new Map();
    rows.forEach(r => {
      const code = String(r.upload_code || "MANUAL").trim() || "MANUAL";
      counts.set(code, (counts.get(code) || 0) + 1);
    });
    const sorted = Array.from(counts.entries()).sort((a, b) => b[0].localeCompare(a[0]));
    sel.replaceChildren();
    const mkOpt = (label, val) => { const o = document.createElement("option"); o.value = val; o.textContent = label; return o; };
    sel.appendChild(mkOpt(`All Uploads (${rows.length})`, "ALL"));
    sorted.forEach(([code, cnt]) => sel.appendChild(mkOpt(`${code} (${cnt})`, code)));
    sel.value = counts.has(prev) ? prev : "ALL";
  }

  function filterOpenLeads() {
    const q = ($("ldmV2BusinessSearch")?.value || "").trim().toLowerCase();
    const batch = $("ldmBpBatchFilter")?.value || "ALL";
    let shown = 0;
    list.querySelectorAll(".ldm-v2-business-lead-row").forEach(row => {
      const matchQ = !q || row.dataset.search.includes(q);
      const matchB = batch === "ALL" || row.dataset.upload === batch;
      const hide = !(matchQ && matchB);
      row.hidden = hide;
      if (!hide) shown++;
    });
    const cntEl = $("ldmBpShownCount");
    if (cntEl) cntEl.textContent = `${shown} of ${leads.length} open lead(s) shown`;
    updateBpSelectionUI();
  }

  async function downloadOpenLeadsExcel() {
    if (!leads.length) {
      message("Open Leads list khali hai — export karne ke liye koi lead nahi hai.", "is-warning");
      return;
    }
    const btn = $("ldmBpExportBtn");
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Exporting...";
    try {
      const batch = $("ldmBpBatchFilter")?.value || "ALL";
      const url = "/api/leads/call-verification/export.xlsx?scope=open" + (batch !== "ALL" ? ("&batch_id=" + encodeURIComponent(batch)) : "");
      const headers = {};
      const activeCid = String(document.documentElement.dataset.activeCompanyId || "").trim();
      if (/^\d+$/.test(activeCid) && Number(activeCid) > 0) headers["x-company-id"] = activeCid;
      const resp = await (window.erpPreviewDemo?.fetch || window.fetch)(url, {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers
      });
      const ct = (resp.headers.get("content-type") || "").toLowerCase();
      if (!resp.ok || ct.includes("application/json")) {
        const data = ct.includes("application/json") ? await resp.json().catch(() => ({})) : {};
        message(data?.message || "Open Leads export failed.", data?.empty ? "is-warning" : "is-error");
        return;
      }
      const blob = await resp.blob();
      const link = document.createElement("a");
      const objUrl = URL.createObjectURL(blob);
      link.href = objUrl;
      link.download = "RAJA_ERP_Open_Leads.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
      message("Downloaded RAJA_ERP_Open_Leads.xlsx.", "is-success");
    } catch (e) {
      message(e?.message || "Export failed.", "is-error");
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  async function load() {
    list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">Loading Open leads...</td></tr>';
    try {
      const r = await api("/api/leads/business-profiles");
      leads = Array.isArray(r?.leads) ? r.leads : [];
      const sum = r?.summary || {};
      if ($("ldmBpStatOpen")) $("ldmBpStatOpen").textContent = String(sum.open_count ?? leads.length);
      if ($("ldmBpStatClosed")) $("ldmBpStatClosed").textContent = String(sum.closed_count ?? 0);
      if ($("ldmBpStatPending")) $("ldmBpStatPending").textContent = String(sum.pending_call_count ?? 0);
      populateBpBatchSelect(leads);
      list.replaceChildren();
      if (!leads.length) {
        list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">No Open leads found. Approve leads in LDM-01 → 04 · Call Verification first.</td></tr>';
        wrap.hidden = true;
        filterOpenLeads();
        return;
      }
      leads.forEach(lead => {
        const upCode = String(lead.upload_code || "MANUAL").trim() || "MANUAL";
        const tr = mk("tr", "ldm-v2-business-lead-row");
        tr.dataset.id = String(lead.lead_id);
        tr.dataset.upload = upCode;
        tr.dataset.search = [upCode, lead.lead_code, lead.lead_source, lead.company_name, lead.contact_person_name, lead.contact_number, lead.address, lead.business_classification, lead.call_outcome].join(" ").toLowerCase();

        // Checkbox
        const cbTd = mk("td", "ldm-bp-col-check");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "ldm-bp-row-check";
        cb.value = String(lead.lead_id);
        cb.addEventListener("click", e => e.stopPropagation());
        cb.addEventListener("change", updateBpSelectionUI);
        cbTd.appendChild(cb);
        tr.appendChild(cbTd);

        // Status pill
        const stTd = mk("td");
        stTd.appendChild(mk("span", "ldm-v2-open-badge", "OPEN"));
        tr.appendChild(stTd);

        // Upload ID
        tr.appendChild(mk("td", "ldm-bp-upload-cell", upCode));

        // Lead ID
        tr.appendChild(mk("td", "ldm-bp-leadid-cell", lead.lead_code || "—"));

        // Clean readable text cells (no cramped inputs/scrollbars!)
        tr.appendChild(mk("td", "ldm-bp-source-cell", lead.lead_source || "—"));
        tr.appendChild(mk("td", "ldm-bp-company-cell", lead.company_name || "—"));
        tr.appendChild(mk("td", "ldm-bp-person-cell", lead.contact_person_name || "—"));
        tr.appendChild(mk("td", "ldm-bp-phone-cell", lead.contact_number || "—"));
        tr.appendChild(mk("td", "ldm-bp-address-cell", lead.address || "—"));
        const outcomeLabel = lead.business_classification || (lead.call_outcome === "Contact Successful" ? "Received" : lead.call_outcome === "Invalid Number" ? "Invalid" : lead.call_outcome) || "—";
        tr.appendChild(mk("td", "ldm-bp-outcome-cell", outcomeLabel));

        // Actions
        const action = mk("td", "ldm-bp-col-actions");
        const actWrap = mk("div", "ldm-bp-row-actions");
        const button = mk("button", "ldm-v2-primary ldm-bp-open-btn", "Open Profile");
        button.type = "button";
        button.dataset.openProfile = String(lead.lead_id);
        button.addEventListener("click", e => {
          e.preventDefault();
          e.stopPropagation();
          select(lead, tr);
        });
        const delBtn = mk("button", "ldm-bp-del-btn", "🗑");
        delBtn.type = "button";
        delBtn.title = "Delete / Archive " + (lead.lead_code || "lead");
        delBtn.setAttribute("aria-label", "Delete " + (lead.lead_code || "lead"));
        delBtn.addEventListener("click", async e => {
          e.preventDefault();
          e.stopPropagation();
          if (!window.confirm("Remove " + (lead.lead_code || "this lead") + " (" + (lead.company_name || "") + ")? Unreferenced leads will be deleted; leads with linked history will be safely archived.")) return;
          delBtn.disabled = true;
          try {
            const res = await api("/api/leads/" + encodeURIComponent(lead.lead_id) + "/delete", { confirm: true });
            message(res?.message || "Lead removed.", "is-success");
            await load();
          } catch (err) {
            message(err.message || "Unable to remove lead.", "is-error");
            delBtn.disabled = false;
          }
        });
        actWrap.append(button, delBtn);
        action.appendChild(actWrap);
        tr.appendChild(action);

        tr.addEventListener("click", () => select(lead, tr));
        list.appendChild(tr);
      });
      filterOpenLeads();
    } catch (e) {
      list.innerHTML = '<tr><td colspan="11" class="ldm-v2-empty">Could not load Open leads.</td></tr>';
      message(e.message || "Could not load Open leads.", "is-error");
    }
  }

  async function select(lead, tr) {
    if (!lead || !lead.lead_id) return;
    const seq = ++activeSelectSeq;
    selected = lead;
    host.querySelectorAll(".ldm-v2-business-lead-row").forEach(x => x.classList.toggle("is-selected", x === tr));

    // Always open form immediately so button never fails silently
    wrap.hidden = false;
    $("ldmV2BusinessSelectedTitle").textContent = (lead.lead_code || "LEAD") + " · " + (lead.company_name || "");
    $("ldmV2BusinessRecordMeta").textContent = (lead.upload_code ? "Upload " + lead.upload_code + " · " : "") + "Loading Business Profile...";

    const blankProfile = { lead_id: lead.lead_id, lead_code: lead.lead_code, profile_data: {} };
    if (!profile || String(profile.lead_id) !== String(lead.lead_id)) {
      profile = blankProfile;
      routes = [];
      auditHistory = [];
      leadAuditHistory = [];
      renderProfile(profile);
    }

    $("ldmV2BusinessRegisterView").hidden = true;
    wrap.hidden = false;
    $("ldmV2EditLeadSource").value = lead.lead_source || "";
    $("ldmV2EditCompanyName").value = lead.company_name || "";
    $("ldmV2EditContactPerson").value = lead.contact_person_name || "";
    $("ldmV2EditContactNumber").value = lead.contact_number || "";
    $("ldmV2EditAddress").value = lead.address || "";

    try {
      const r = await api("/api/leads/" + encodeURIComponent(lead.lead_id) + "/business-profile");
      if (seq !== activeSelectSeq) return;
      profile = (r && r.lead && typeof r.lead === "object") ? r.lead : blankProfile;
      auditHistory = Array.isArray(r?.auditHistory) ? r.auditHistory : [];
      leadAuditHistory = Array.isArray(r?.leadAuditHistory) ? r.leadAuditHistory : [];
      routes = (Array.isArray(r?.routes) ? r.routes : []).map(x => ({
        origin_location: x.origin_location || "",
        destination_location: x.destination_location || "",
        route_remarks: x.route_remarks || ""
      }));
      wrap.hidden = false;
      $("ldmV2BusinessSelectedTitle").textContent = (lead.lead_code || "") + " · " + (lead.company_name || "");
      $("ldmV2BusinessRecordMeta").textContent = profile.business_profile_id ? "Business Profile ID " + profile.business_profile_id : "New Business Profile";
      renderProfile(profile);
      message("", "");
    } catch (e) {
      if (seq !== activeSelectSeq) return;
      // Still keep blank editable form open for this Lead
      profile = blankProfile;
      auditHistory = [];
      leadAuditHistory = [];
      routes = [];
      wrap.hidden = false;
      $("ldmV2BusinessRecordMeta").textContent = "New Business Profile (could not fetch existing record)";
      renderProfile(profile);
      message((e.message || "Could not fetch existing Business Profile.") + " Blank form opened for this Lead.", "is-warning");
    }
  }

  function headerData() {
    const val = (id, fallback) => {
      const el = $(id);
      return String(el ? el.value : (fallback || "")).trim();
    };
    return {
      lead_source: val("ldmV2EditLeadSource", selected?.lead_source),
      company_name: val("ldmV2EditCompanyName", selected?.company_name),
      contact_person_name: val("ldmV2EditContactPerson", selected?.contact_person_name),
      contact_number: String(selected?.contact_number || $("ldmV2EditContactNumber")?.value || "").trim(),
      address: val("ldmV2EditAddress", selected?.address)
    };
  }

  function profileData() {
    const data = {};
    fieldGetters.forEach((ctrl, fieldNo) => {
      const val = ctrl.getValue();
      data[fieldNo] = val;
      const other = ctrl.getOther ? ctrl.getOther() : "";
      if (other || val === OTHER_LABEL || (Array.isArray(val) && val.includes(OTHER_LABEL))) {
        data[fieldNo + "_other"] = other;
      }
    });
    return data;
  }

  async function save() {
    if (!selected) return;
    const h = headerData();
    if (!h.company_name) {
      throw new Error("Company Name is required.");
    }
    const r = await api("/api/leads/" + encodeURIComponent(selected.lead_id) + "/business-profile", {
      ...h,
      profile_data: profileData(),
      route_records: routes
    });
    selected = { ...selected, ...(r.lead || {}) };
    profile = r.profile || { lead_id: selected.lead_id, lead_code: selected.lead_code, profile_data: profileData() };
    routes = Array.isArray(r.routes) ? r.routes : routes;
    auditHistory = Array.isArray(r.auditHistory) ? r.auditHistory : auditHistory;
    leadAuditHistory = Array.isArray(r.leadAuditHistory) ? r.leadAuditHistory : leadAuditHistory;
    message("Business Profile and Lead Master corrections saved. Previous Lead values are retained in audit history.", "is-success");
    await load();
    const tr = list.querySelector('[data-id="' + selected.lead_id + '"]');
    if (tr) {
      host.querySelectorAll(".ldm-v2-business-lead-row").forEach(x => x.classList.toggle("is-selected", x === tr));
    }
    wrap.hidden = false;
    $("ldmV2BusinessSelectedTitle").textContent = (selected.lead_code || "") + " · " + (selected.company_name || "");
    $("ldmV2BusinessRecordMeta").textContent = profile.business_profile_id ? "Business Profile ID " + profile.business_profile_id : "New Business Profile";
    renderProfile(profile);
  }

  $("ldmV2SaveBusinessProfile").addEventListener("click", async () => {
    const b = $("ldmV2SaveBusinessProfile");
    b.disabled = true;
    try {
      await save();
    } catch (e) {
      message(e.message || "Business Profile was not saved.", "is-error");
    } finally {
      b.disabled = false;
    }
  });

  $("ldmBpSelectAll").addEventListener("change", () => {
    const checked = $("ldmBpSelectAll").checked;
    list.querySelectorAll(".ldm-v2-business-lead-row:not([hidden]) .ldm-bp-row-check").forEach(cb => {
      cb.checked = checked;
    });
    updateBpSelectionUI();
  });

  $("ldmBpDeleteSelected").addEventListener("click", async () => {
    const ids = Array.from(list.querySelectorAll(".ldm-bp-row-check:checked")).map(x => Number(x.value)).filter(n => Number.isSafeInteger(n) && n > 0);
    if (!ids.length) return;
    if (!window.confirm("Remove " + ids.length + " selected Open lead(s)? Unreferenced leads will be deleted; leads with linked history will be safely archived.")) return;
    const btn = $("ldmBpDeleteSelected");
    btn.disabled = true;
    btn.textContent = "Deleting...";
    try {
      const res = await api("/api/leads/bulk-delete", { lead_ids: ids });
      message(res?.message || ((res?.total_processed || ids.length) + " selected lead(s) removed."), "is-success");
      await load();
    } catch (e) {
      message(e.message || "Bulk delete failed.", "is-error");
      await load();
    } finally {
      updateBpSelectionUI();
    }
  });

  $("ldmBpExportBtn").addEventListener("click", downloadOpenLeadsExcel);
  $("ldmBpBatchFilter").addEventListener("change", filterOpenLeads);
  $("ldmV2BusinessSearch").addEventListener("input", filterOpenLeads);
  $("ldmV2BusinessSearch").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    filterOpenLeads();
    const firstMatch = list.querySelector(".ldm-v2-business-lead-row:not([hidden])");
    if (firstMatch) {
      const lead = leads.find(item => String(item.lead_id) === firstMatch.dataset.id);
      if (lead) select(lead, firstMatch);
    }
  });
  $("ldmV2RefreshBusiness").addEventListener("click", load);
  $("ldmV2BackToOpenLeads").addEventListener("click", () => {
    wrap.hidden = true;
    $("ldmV2BusinessRegisterView").hidden = false;
    selected = null;
    profile = null;
  });
  $("ldmV2SaveLeadHeaderProfile").addEventListener("click", async () => {
    if (!selected) return;
    const b = $("ldmV2SaveLeadHeaderProfile");
    b.disabled = true;
    try {
      const r = await api("/api/leads/" + encodeURIComponent(selected.lead_id) + "/business-profile", { ...headerData(), lead_only: true });
      selected = { ...selected, ...(r.lead || {}) };
      message("Lead details corrected and saved. Business Profile remains unchanged.", "is-success");
      $("ldmV2BusinessSelectedTitle").textContent = (selected.lead_code || "") + " · " + (selected.company_name || "");
      await load();
      $("ldmV2BusinessRegisterView").hidden = true;
      wrap.hidden = false;
    } catch (e) {
      message(e.message || "Lead details were not saved.", "is-error");
    } finally {
      b.disabled = false;
    }
  });
  load();
};