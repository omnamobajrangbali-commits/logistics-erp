"use strict";
/**
 * Centralized ERP Master Options Registry & Icon Set
 * Single source of truth for dropdown datasets across LDM-01, OBP-01,
 * and future modules (Fleet, Customer Master, Procurement, Finance).
 */
(() => {
  const ICONS = {
    truck: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>',
    rail: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="16" rx="2"/><path d="M4 11h16"/><path d="M12 3v8"/><path d="m8 19-2 3"/><path d="m18 22-2-3"/><circle cx="8" cy="15" r="1"/><circle cx="16" cy="15" r="1"/></svg>',
    air: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.2-1.1.7l-1.2 2.4c-.1.4 0 .9.4 1.1L9 13l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 2.6 6.1c.2.4.7.5 1.1.4l2.4-1.2c.5-.2.8-.6.7-1.1Z"/></svg>',
    layers: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
    building: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/></svg>',
    route: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>',
    wallet: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>',
    target: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>',
    file: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
    snowflake: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/><path d="m20 16-4-4 4-4M4 8l4 4-4 4M16 4l-4 4-4-4M8 20l4-4 4 4"/></svg>',
    alert: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    pin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
    factory: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/></svg>',
    help: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
  };

  const withIcon = (list, iconMap = {}) => list.map(label => ({
    value: label,
    label,
    icon: iconMap[label] || ""
  }));

  window.ERP_ICONS = ICONS;

  window.ERP_MASTER_OPTIONS = {
    industry: withIcon([
      "Manufacturing", "Construction & Infrastructure", "FMCG", "Food & Beverages",
      "Agriculture & Agro Products", "Pharmaceuticals & Healthcare", "Chemicals & Petrochemicals",
      "Iron & Steel", "Cement", "Mining & Minerals", "Automobile & Auto Components",
      "Electronics & Electricals", "Textiles & Garments", "Paper & Packaging",
      "Plastic & Rubber", "Oil & Gas", "Furniture & Wood Products",
      "Hardware & Building Materials", "Retail & Wholesale Trading", "E-commerce",
      "Logistics & Transportation", "Other", "Not Yet Confirmed"
    ], {
      "Manufacturing": "factory",
      "Chemicals & Petrochemicals": "alert",
      "Logistics & Transportation": "truck",
      "Oil & Gas": "alert",
      "Not Yet Confirmed": "help"
    }),
    natureOfBusiness: [
      "Manufacturer", "Wholesaler", "Distributor", "Retailer", "Trader", "Supplier",
      "Importer", "Exporter", "Importer & Exporter", "Dealer", "Stockist", "Contractor",
      "Processor / Processing Unit", "Assembler", "E-commerce Seller",
      "Logistics Service Provider", "Service Provider", "Other", "Not Yet Confirmed"
    ],
    mainProducts: [
      "Cement", "Steel & Iron Products", "Sand & Aggregates", "Bricks & Blocks",
      "Construction Materials", "Food Grains", "Rice & Pulses", "Fruits & Vegetables",
      "FMCG Products", "Pharmaceuticals", "Chemicals", "Fertilizers", "Coal",
      "Minerals & Ores", "Petroleum Products", "Machinery & Equipment",
      "Automobile Parts", "Electrical Goods", "Electronics", "Textiles & Garments",
      "Paper & Packaging Materials", "Plastic Products", "Rubber Products",
      "Furniture", "Consumer Goods", "Other", "Not Yet Confirmed"
    ],
    natureOfGoods: withIcon([
      "General Cargo", "Bulk Cargo", "Loose Materials", "Bagged Goods",
      "Boxed / Carton Goods", "Palletized Goods", "Fragile Goods", "Perishable Goods",
      "Temperature-Controlled Goods", "Hazardous Goods", "Liquid Cargo", "Solid Cargo",
      "Heavy / Over-Dimensional Cargo", "High-Value Goods", "Agricultural Produce",
      "Industrial Raw Materials", "Semi-Finished Goods", "Finished Goods",
      "Other", "Not Yet Confirmed"
    ], {
      "Temperature-Controlled Goods": "snowflake",
      "Perishable Goods": "snowflake",
      "Hazardous Goods": "alert",
      "Fragile Goods": "alert",
      "Not Yet Confirmed": "help"
    }),
    operatingLocations: [
      "Local City", "Within District", "Within State", "Multiple States",
      "Eastern India", "Northern India", "Southern India", "Western India",
      "North-Eastern India", "Across India", "International",
      "Other", "Not Yet Confirmed"
    ],
    modeOfTransport: [
      { value: "Road", label: "Road", meta: "FTL / PTL / Highway fleet", icon: "truck" },
      { value: "Rail", label: "Rail", meta: "Rake / Container rail freight", icon: "rail" },
      { value: "Air", label: "Air", meta: "Express / Air cargo", icon: "air" },
      { value: "Road + Rail (Multimodal)", label: "Road + Rail (Multimodal)", meta: "Combined intermodal movement", icon: "layers" },
      { value: "Not Yet Confirmed", label: "Not Yet Confirmed", icon: "help" }
    ],
    movement: [
      "Inbound", "Outbound", "Both Inbound & Outbound", "Internal Transfer", "Not Yet Confirmed"
    ],
    frequency: [
      "Daily", "Multiple Times a Week", "Weekly", "Fortnightly (15 Days)",
      "Monthly", "Seasonal", "Occasional / As & When Required",
      "One-Time Requirement", "Not Yet Confirmed"
    ],
    quantity: ["MT", "CFT", "KG", "CBM", "Other", "Not Yet Confirmed"],
    vehicle: [
      "Mini Truck", "Pickup (Tata Ace / Chhota Hathi)", "3-Wheeler Cargo", "407 / LCV",
      "709 / Intermediate Commercial Vehicle", "909 / 1109", "14-Wheeler Truck",
      "16-Wheeler Truck", "18-Wheeler Truck", "22-Wheeler Truck", "Trailer",
      "Container Truck", "32 FT SXL", "32 FT MXL", "Open Body Truck",
      "Closed Body Truck", "Half Body Truck", "Full Body Truck", "Flatbed Truck",
      "Tanker", "Tipper / Dumper", "Other", "Not Yet Confirmed"
    ],
    body: [
      "Open Body", "Closed Body", "Container Body", "High Side Body", "Half Body",
      "Full Body", "Flatbed", "Platform Body", "Trailer", "Semi-Trailer",
      "Tipper / Dumper Body", "Tanker Body", "Refrigerated Body (Reefer)",
      "Insulated Body", "LCV Delivery Van", "Special Purpose Body",
      "Other", "Not Yet Confirmed"
    ],
    load: ["Full Truck Load (FTL)", "Part Truck Load (PTL)", "Both (FTL + PTL)", "Not Yet Confirmed"],
    coverage: ["Single City", "Multiple Cities", "State", "Multiple States", "Region", "All India", "International", "Not Yet Confirmed"],
    preferredLanes: [
      "Siliguri ↔ Kolkata", "Siliguri ↔ Guwahati", "Siliguri ↔ Gangtok",
      "Siliguri ↔ Patna / Purnia", "Kolkata ↔ Delhi NCR", "Kolkata ↔ Mumbai",
      "Kolkata ↔ Chennai", "Kolkata ↔ Bengaluru", "Dankuni ↔ North Bengal",
      "Haldia ↔ Bihar / Jharkhand", "Guwahati ↔ North-East Hubs",
      "Pan India Express", "Other"
    ],
    rate: ["Trip-wise", "Per KM", "Per MT", "Monthly Contract", "Other", "Not Yet Confirmed"],
    payment: [
      "Advance Payment", "Payment on Delivery (POD)", "Immediate Payment",
      "7 Days Credit", "15 Days Credit", "30 Days Credit", "45 Days Credit",
      "60 Days Credit", "Weekly Settlement", "Fortnightly Settlement",
      "Monthly Settlement", "Custom Terms", "Not Yet Confirmed"
    ],
    billing: [
      "Per Trip / Per Consignment", "Daily", "Weekly", "Fortnightly (Every 15 Days)",
      "Monthly", "Milestone-Based", "Custom Frequency", "Not Yet Confirmed"
    ],
    arrangement: [
      "Own Fleet", "Dedicated Transporter", "Multiple Transporters",
      "Transport Broker / Agent", "Open Market Booking", "Mixed Arrangement",
      "Customer Pickup", "Supplier / Buyer Arranged Transport",
      "No Current Arrangement", "Not Yet Confirmed"
    ],
    assessment: [
      "High Business Potential", "Medium Business Potential", "Low Business Potential",
      "Not Suitable for Our Services", "Further Evaluation Required", "Unable to Assess"
    ],
    problems: [
      "Vehicle Not Available",
      "Vehicle Shortage During Peak Season",
      "Last-Minute Vehicle Cancellation",
      "Required Vehicle Type Not Available",
      "High Transportation Cost",
      "Frequent Freight Rate Fluctuation",
      "Delayed Delivery",
      "Irregular Delivery Schedule",
      "Transit Delay",
      "Poor Transporter Coordination",
      "Delayed Response from Transporter",
      "Lack of Vehicle Tracking",
      "Goods Damage During Transit",
      "Goods Shortage / Loss",
      "Loading / Unloading Issues",
      "Driver Availability Issues",
      "Delayed POD Submission",
      "Missing Transport Documents",
      "Billing / Freight Disputes",
      "GST / E-Way Bill Coordination Issues",
      "Unfavourable Credit / Payment Terms",
      "No Major Problem",
      "Other"
    ],
    yesNo: ["Yes", "No", "Not Yet Confirmed"],
    biddingMode: ["Online Only", "Offline Only", "Both (Online & Offline)"],
    dangerousGoodsClasses: withIcon([
      "Class 1 · Explosives",
      "Class 2 · Gases (Compressed / Flammable / LPG)",
      "Class 3 · Flammable Liquids (Fuel / Solvents / Paints)",
      "Class 4 · Flammable Solids",
      "Class 5 · Oxidizing Substances / Peroxides",
      "Class 6 · Toxic / Poisonous / Infectious",
      "Class 7 · Radioactive Material",
      "Class 8 · Corrosive Substances (Acids / Alkalis)",
      "Class 9 · Misc / Lithium Batteries / Dry Ice",
      "Industrial Chemicals & Solvents",
      "Petroleum & Oil Products",
      "Bio-Medical / Hazardous Waste",
      "Other"
    ], {
      "Class 1 · Explosives": "alert",
      "Class 2 · Gases (Compressed / Flammable / LPG)": "alert",
      "Class 3 · Flammable Liquids (Fuel / Solvents / Paints)": "alert",
      "Class 6 · Toxic / Poisonous / Infectious": "alert",
      "Class 7 · Radioactive Material": "alert",
      "Class 8 · Corrosive Substances (Acids / Alkalis)": "alert",
      "Bio-Medical / Hazardous Waste": "alert"
    }),
    fallbackLocations: [
      "Siliguri, Darjeeling, West Bengal", "Kolkata, Kolkata, West Bengal",
      "Asansol, Paschim Bardhaman, West Bengal", "Durgapur, Paschim Bardhaman, West Bengal",
      "Jalpaiguri, Jalpaiguri, West Bengal", "Cooch Behar, Cooch Behar, West Bengal",
      "Alipurduar, Alipurduar, West Bengal", "Malda, Malda, West Bengal",
      "Haldia, Purba Medinipur, West Bengal", "Dankuni, Hooghly, West Bengal",
      "Guwahati, Kamrup Metropolitan, Assam", "Gangtok, Gangtok, Sikkim",
      "Patna, Patna, Bihar", "Purnia, Purnia, Bihar",
      "Ranchi, Ranchi, Jharkhand", "Jamshedpur, East Singhbhum, Jharkhand",
      "Bhubaneswar, Khordha, Odisha", "Delhi, New Delhi, Delhi",
      "Mumbai, Mumbai Suburban, Maharashtra", "Pune, Pune, Maharashtra",
      "Ahmedabad, Ahmedabad, Gujarat", "Surat, Surat, Gujarat",
      "Bengaluru, Bengaluru Urban, Karnataka", "Chennai, Chennai, Tamil Nadu",
      "Hyderabad, Hyderabad, Telangana", "Jaipur, Jaipur, Rajasthan",
      "Lucknow, Lucknow, Uttar Pradesh", "Kanpur, Kanpur Nagar, Uttar Pradesh",
      "Indore, Indore, Madhya Pradesh", "Nagpur, Nagpur, Maharashtra"
    ],
    designations: [
      "Owner", "Proprietor", "Managing Director", "Director", "Partner",
      "CEO / Founder", "Vice President", "General Manager",
      "Operations Manager", "Logistics Manager", "Supply Chain Manager",
      "Dispatch Manager", "Transport Manager", "Fleet Manager",
      "Purchase Manager", "Procurement Head", "Plant Head",
      "Warehouse Manager", "Branch Manager", "Accounts Manager",
      "Finance Manager", "Sales Manager", "Business Development Manager",
      "Commercial Manager", "Logistics Executive", "Dispatch Executive",
      "Admin Executive", "Coordinator", "Supervisor", "Executive",
      "Authorized Representative", "Other"
    ],
    legacyMap: {
      "Other (Specify)": "Other",
      "Pharmaceuticals": "Pharmaceuticals & Healthcare",
      "Processing Unit": "Processor / Processing Unit",
      "Both": "Both Inbound & Outbound",
      "Market-Based Booking": "Open Market Booking",
      "Transport Broker": "Transport Broker / Agent",
      "Truck Not Available": "Vehicle Not Available",
      "Preferred Vehicle Not Available": "Required Vehicle Type Not Available",
      "Late Delivery": "Delayed Delivery",
      "Delayed Response": "Delayed Response from Transporter",
      "Lack of Tracking Information": "Lack of Vehicle Tracking",
      "Goods Damage": "Goods Damage During Transit",
      "Goods Shortage": "Goods Shortage / Loss",
      "Improper Loading / Unloading": "Loading / Unloading Issues",
      "Delayed POD": "Delayed POD Submission",
      "Delayed POD (Proof of Delivery)": "Delayed POD Submission",
      "Invoice / Billing Disputes": "Billing / Freight Disputes",
      "Unfavourable Credit Terms": "Unfavourable Credit / Payment Terms",
      "Fortnightly": "Fortnightly (15 Days)",
      "Fortnightly (Every 15 Days)": "Fortnightly (15 Days)"
    },
    setIndustryList(names) {
      this.industry = (names || []).map(name => ({
        value: name,
        label: name,
        icon: ""
      }));
    }
  };

  window.loadIndustryFromSupabase = async function (url, key) {
    try {
      const res = await fetch(`${url}/rest/v1/industry_master?select=name&is_active=eq.true&order=name.asc`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` }
      });
      if (!res.ok) return;
      const rows = await res.json();
      if (!Array.isArray(rows)) return;
      window.ERP_MASTER_OPTIONS.setIndustryList(rows.map(r => r.name));
    } catch (e) {}
  };
})();
(function () {
  if (typeof window.addIndustryToSupabase === "function") return;

  window.addIndustryToSupabase = async function (rawName) {
    const name = String(rawName || "").trim();
    if (!name) return { ok: false, name: "" };

    const cfg = window.ERP_SUPABASE_CONFIG || {};
    const list =
      window.ERP_MASTER_OPTIONS && Array.isArray(window.ERP_MASTER_OPTIONS.industry)
        ? window.ERP_MASTER_OPTIONS.industry.slice()
        : [];

    if (!list.some((x) => x.toLowerCase() === name.toLowerCase())) {
      list.push(name);
      list.sort((a, b) => a.localeCompare(b));
      window.ERP_MASTER_OPTIONS?.setIndustryList?.(list);
    }

    if (cfg.apiEndpoint) {
      try {
        const res = await fetch(cfg.apiEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, is_active: true })
        });
        if (res.ok) return { ok: true, name };
      } catch (_) {}
    }

    if (cfg.url && cfg.anonKey) {
      try {
        const res = await fetch(`${cfg.url}/rest/v1/industry_master`, {
          method: "POST",
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${cfg.anonKey}`,
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates,return=representation"
          },
          body: JSON.stringify([{ name, is_active: true }])
        });
        if (res.ok) return { ok: true, name };
      } catch (_) {}
    }

    return { ok: true, name };
  };
})();
