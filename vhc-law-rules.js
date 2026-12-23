"use strict";

// Indian statutory law-based guidance for Goods Carrying Classification
// Drives dynamic Body requirements (VHC-01) and Compliance Master items (VHC-02).

const GOODS_CLASSES = [
  { key: "GENERAL", label: "General Cargo / Normal Goods", desc: "Cement, steel, construction & trading cargo — standard body & compliance." },
  { key: "SPECIAL", label: "Special Handling Goods", desc: "Food, dairy, pharma, cold-chain, fragile — law-guided modified/insulated body & extra compliance." },
  { key: "HAZARDOUS", label: "Hazardous / Dangerous Goods (Sensitive)", desc: "Flammable, toxic, corrosive, explosive — CMVR Rule 129–137 / PESO safety body & strict licenses." }
];

const SPECIAL_HANDLING_RULES = [
  {
    key: "Food Grade / FSSAI",
    lawRef: "FSSAI Schedule 4 / Food Safety & Standards Rules",
    bodyImpact: "Non-toxic, food-grade SS-304/316 or approved GRP smooth washable lining; pest-proof tight door gaskets; zero odor/chemical contamination.",
    suggestedBodyType: "Closed Body / Food Grade Container",
    suggestedMaterial: "SS 304 (Food Grade)",
    complianceKeys: ["fssai_hygiene", "pest_control_protocol", "special_carrier_clearance"]
  },
  {
    key: "Cold Chain / Refrigerated",
    lawRef: "FSSAI Cold Chain Norms & AIS-093 / ISO 1496-2",
    bodyImpact: "PUF insulated sandwich panels (≥ 60–100 mm), active reefer/evaporator cooling unit, thermal strip curtains, calibrated digital temperature sensor.",
    suggestedBodyType: "Refrigerated / Reefer Container",
    suggestedMaterial: "PUF Insulated GRP / Aluminium",
    complianceKeys: ["cold_chain_calibration", "reefer_unit_safety", "fssai_hygiene"]
  },
  {
    key: "Pharma / Temperature Controlled",
    lawRef: "CDSCO / WHO-GDP Good Distribution Practices",
    bodyImpact: "Thermal-mapped validated chamber (2–8°C / 15–25°C), continuous GPS + temperature logger with excursion alarm, standby power/compressor, tamper-evident locks.",
    suggestedBodyType: "Validated Pharma Reefer Van",
    suggestedMaterial: "PUF Insulated SS / Aluminium",
    complianceKeys: ["gdp_pharma_mapping", "cold_chain_calibration", "reefer_unit_safety", "special_carrier_clearance"]
  },
  {
    key: "Fragile / Shock-Sensitive",
    lawRef: "IS Good Freight Handling / CMVR Body Stability",
    bodyImpact: "Air-suspension or shock-damped floor, internal E-track/lashing rails, padded side liners, anti-sway rigid enclosed walls & load-locking bars.",
    suggestedBodyType: "Closed Rigid Container (Air Suspension)",
    suggestedMaterial: "MS Steel / Plywood Padded Liner",
    complianceKeys: ["special_carrier_clearance", "modification_approval"]
  },
  {
    key: "Moisture Sensitive",
    lawRef: "Weatherproof Cargo Protection / CMVR Closed Body",
    bodyImpact: "Hermetically sealed double-gasket rear doors, waterproof welded roof seams, raised slatted pallet floor, desiccant/ventilation slots.",
    suggestedBodyType: "Weatherproof Closed Container",
    suggestedMaterial: "Galvanized Steel / Aluminium",
    complianceKeys: ["special_carrier_clearance"]
  },
  {
    key: "Other Special Handling",
    lawRef: "CMVR Form 22A / AIS-052/093 Body Builder Code",
    bodyImpact: "Custom-engineered load fixtures, certified structural modification drawing, anti-tip/restraint provisions as per cargo specification.",
    suggestedBodyType: "Special Purpose Body",
    suggestedMaterial: "MS Steel / Custom Alloy",
    complianceKeys: ["modification_approval", "alteration_approval", "special_carrier_clearance"]
  }
];

const HAZMAT_RULES = [
  {
    key: "Flammable Liquids",
    unClass: "Class 3",
    lawRef: "CMVR Rule 129–137 & Petroleum Rules (PESO)",
    bodyImpact: "Spark arrestor on exhaust, static earthing reel & bonding cable, rollover dome protection, emergency shut-off valve, 2× DCP fire extinguishers, Hazchem/UN placard plates.",
    suggestedBodyType: "Petroleum / Chemical Tanker",
    suggestedMaterial: "MS Steel / SS 316L (Baffled Tank)",
    complianceKeys: ["hazardous_goods_permit", "peso_license", "driver_hazmat_endorsement", "trem_card_kit", "hazmat_body_safety", "fire_spill_safety_kit"]
  },
  {
    key: "Flammable Gases",
    unClass: "Class 2.1",
    lawRef: "SMPV(U) Rules 2016 (PESO) & CMVR Rule 131",
    bodyImpact: "PESO-approved pressure vessel / cylinder cage, excess-flow & pressure relief valves, burst disc, flameproof electricals, gas leak sensor & earthing reel.",
    suggestedBodyType: "LPG / CNG Pressure Bullet Tanker",
    suggestedMaterial: "High-Tensile Pressure Vessel Steel",
    complianceKeys: ["hazardous_goods_permit", "peso_license", "driver_hazmat_endorsement", "trem_card_kit", "hazmat_body_safety", "fire_spill_safety_kit"]
  },
  {
    key: "Toxic Substances",
    unClass: "Class 6.1",
    lawRef: "CMVR Rule 129–137 & MSIHC Rules",
    bodyImpact: "Hermetic leak-proof containment shell, spill bund/drain trap, sealed driver cabin boundary, SCBA/respirator PPE kit, decontamination wash & Hazchem placards.",
    suggestedBodyType: "Sealed Hazmat Container / Tanker",
    suggestedMaterial: "SS 316 / Coated Steel",
    complianceKeys: ["hazardous_goods_permit", "driver_hazmat_endorsement", "trem_card_kit", "hazmat_body_safety", "fire_spill_safety_kit"]
  },
  {
    key: "Corrosive Substances",
    unClass: "Class 8",
    lawRef: "CMVR Rule 131 & Chemical Transport Standards",
    bodyImpact: "Acid/alkali-resistant FRP, rubber-lined MS or SS-316L tank, secondary containment drip tray, chemical splash eye-wash & neutralizer spill kit.",
    suggestedBodyType: "FRP / Rubber-Lined Chemical Tanker",
    suggestedMaterial: "FRP / Rubber-Lined MS / SS 316L",
    complianceKeys: ["hazardous_goods_permit", "driver_hazmat_endorsement", "trem_card_kit", "hazmat_body_safety", "fire_spill_safety_kit"]
  },
  {
    key: "Oxidising Substances",
    unClass: "Class 5.1",
    lawRef: "CMVR Rule 129–137 & IS 1260 Hazmat Marking",
    bodyImpact: "Non-combustible segregated cargo bay (strictly oil/grease-free), thermal insulation barrier, dry-chemical fire suppression & Class 5.1 yellow diamond placards.",
    suggestedBodyType: "Fire-Retardant Closed Hazmat Van",
    suggestedMaterial: "Non-Combustible Steel / SS",
    complianceKeys: ["hazardous_goods_permit", "driver_hazmat_endorsement", "trem_card_kit", "hazmat_body_safety", "fire_spill_safety_kit"]
  },
  {
    key: "Explosives",
    unClass: "Class 1",
    lawRef: "Explosives Rules 2008 (PESO) & CMVR Rule 131",
    bodyImpact: "Spark-free brass/timber-lined magazine body, PESO type-approved lockable double door, zero internal exposed wiring, twin battery master cutoff, flameproof lamps.",
    suggestedBodyType: "PESO Explosives Magazine Van",
    suggestedMaterial: "Fireproof Steel w/ Timber/Brass Lining",
    complianceKeys: ["hazardous_goods_permit", "peso_license", "driver_hazmat_endorsement", "trem_card_kit", "hazmat_body_safety", "fire_spill_safety_kit"]
  },
  {
    key: "Other Dangerous Goods",
    unClass: "Class 9",
    lawRef: "CMVR Rule 129–137 & UN Recommendations",
    bodyImpact: "UN-marked secure containment, rear & side Hazchem/UN placard brackets, TREM card holder mounted in cabin, spill containment & PPE kit.",
    suggestedBodyType: "Hazmat Approved Closed / Tanker Body",
    suggestedMaterial: "MS Steel / SS 304",
    complianceKeys: ["hazardous_goods_permit", "driver_hazmat_endorsement", "trem_card_kit", "hazmat_body_safety", "fire_spill_safety_kit"]
  }
];

const SPECIAL_HANDLING_TYPES = SPECIAL_HANDLING_RULES.map(r => r.key);
const HAZMAT_TYPES = HAZMAT_RULES.map(r => r.key);

// Pure MASTER Compliance checklist — NO transaction/renewal dates or policy numbers!
const COMPLIANCE_ITEMS = [
  // Common / General Cargo (14 items — always evaluated)
  { key: "insurance", label: "Insurance", tier: "GENERAL", hasType: true, lawRef: "Motor Vehicles Act Sec. 146" },
  { key: "fitness_certificate", label: "Fitness Certificate (FC)", tier: "GENERAL", lawRef: "MV Act Sec. 56 / CMVR 62" },
  { key: "puc", label: "Pollution Under Control (PUC)", tier: "GENERAL", lawRef: "CMVR Rule 115(7)" },
  { key: "goods_carriage_permit", label: "Goods Carriage Permit", tier: "GENERAL", lawRef: "MV Act Sec. 79" },
  { key: "national_permit", label: "National Permit (Inter-State)", tier: "GENERAL", lawRef: "MV Act Sec. 88(12)" },
  { key: "national_permit_auth", label: "National Permit Authorisation", tier: "GENERAL", lawRef: "CMVR Rule 87" },
  { key: "road_tax", label: "Road Tax", tier: "GENERAL", lawRef: "State MV Taxation Act" },
  { key: "state_border_tax", label: "State Tax / Border Tax (where applicable)", tier: "GENERAL", lawRef: "State Entry / Border Rules" },
  { key: "modification_approval", label: "Vehicle Modification Approval (where applicable)", tier: "GENERAL", lawRef: "MV Act Sec. 52 / Form 22A" },
  { key: "alteration_approval", label: "Vehicle Alteration Approval", tier: "GENERAL", lawRef: "MV Act Sec. 52" },
  { key: "speed_governor", label: "Speed Governor / SLD Compliance", tier: "GENERAL", lawRef: "CMVR Rule 118 / AIS-018" },
  { key: "vltd", label: "Vehicle Location Tracking Device (VLTD)", tier: "GENERAL", lawRef: "CMVR Rule 125H / AIS-140" },
  { key: "emergency_button", label: "Emergency Button Compliance", tier: "GENERAL", lawRef: "CMVR Rule 125H / AIS-140" },
  { key: "hsrp", label: "HSRP Compliance", tier: "GENERAL", lawRef: "CMVR Rule 50" },

  // Extra rows automatically triggered by SPECIAL HANDLING tier / sub-types
  { key: "fssai_hygiene", label: "FSSAI / Food Grade Hygiene Approval", tier: "SPECIAL", subtypes: ["Food Grade / FSSAI", "Cold Chain / Refrigerated"], lawRef: "FSSAI Schedule 4", lawNote: "Required for food & dairy cargo transport vehicles." },
  { key: "pest_control_protocol", label: "Sanitization & Pest-Control Protocol", tier: "SPECIAL", subtypes: ["Food Grade / FSSAI"], lawRef: "FSSAI Hygiene Code", lawNote: "Periodic cleaning & pest-proofing record requirement." },
  { key: "cold_chain_calibration", label: "Temperature / Cold-Chain Calibration Approval", tier: "SPECIAL", subtypes: ["Cold Chain / Refrigerated", "Pharma / Temperature Controlled"], lawRef: "FSSAI / WHO-GDP", lawNote: "Sensor & thermal chamber calibration standard." },
  { key: "reefer_unit_safety", label: "Reefer / Cooling Unit & Standby Power Compliance", tier: "SPECIAL", subtypes: ["Cold Chain / Refrigerated", "Pharma / Temperature Controlled"], lawRef: "AIS-093 / Cold Chain", lawNote: "Active refrigeration & excursion alarm readiness." },
  { key: "gdp_pharma_mapping", label: "Pharma GDP Thermal Mapping & Data Logger Approval", tier: "SPECIAL", subtypes: ["Pharma / Temperature Controlled"], lawRef: "CDSCO / WHO-GDP", lawNote: "Continuous calibrated temp logger & mapping protocol." },
  { key: "special_carrier_clearance", label: "Special Carrier / Hygiene Clearance", tier: "SPECIAL", subtypes: ["Food Grade / FSSAI", "Pharma / Temperature Controlled", "Fragile / Shock-Sensitive", "Moisture Sensitive", "Other Special Handling"], lawRef: "Cargo-Specific Standard", lawNote: "Body suitability clearance for special goods." },

  // Extra rows automatically triggered by HAZARDOUS / DANGEROUS tier / classes
  { key: "hazardous_goods_permit", label: "Hazardous Goods Permit / Approval", tier: "HAZARDOUS", subtypes: HAZMAT_TYPES, lawRef: "CMVR Rule 129–137", lawNote: "Mandatory for dangerous/hazardous goods transport." },
  { key: "peso_license", label: "PESO / Explosive & Pressure Vessel License", tier: "HAZARDOUS", subtypes: ["Flammable Liquids", "Flammable Gases", "Explosives"], lawRef: "PESO / SMPV(U) / Explosives Act", lawNote: "Required for flammable fuels, gases & explosives." },
  { key: "driver_hazmat_endorsement", label: "Driver Hazardous Goods Endorsement Requirement", tier: "HAZARDOUS", subtypes: HAZMAT_TYPES, lawRef: "CMVR Rule 9(3) / 132", lawNote: "3-day certified hazmat training endorsement on DL." },
  { key: "trem_card_kit", label: "TREM Card / Emergency Information Panel Requirement", tier: "HAZARDOUS", subtypes: HAZMAT_TYPES, lawRef: "CMVR Rule 132–134", lawNote: "Cabin TREM card & exterior Hazchem UN placard." },
  { key: "hazmat_body_safety", label: "Hazmat Body Safety & Spark-Arrestor Approval", tier: "HAZARDOUS", subtypes: HAZMAT_TYPES, lawRef: "CMVR Rule 131 / AIS-093", lawNote: "Spark arrestor, earthing reel, shut-off valve check." },
  { key: "fire_spill_safety_kit", label: "Fire Extinguisher, Spill Neutralizer & PPE Safety Kit", tier: "HAZARDOUS", subtypes: HAZMAT_TYPES, lawRef: "CMVR Rule 131 / MSIHC", lawNote: "First-response kit kept onboard the vehicle." }
];

function getRequiredComplianceKeys(tier, specialTypes = [], hazmatTypes = []) {
  const keys = new Set();
  if (tier === "SPECIAL") {
    const selected = Array.isArray(specialTypes) ? specialTypes : [];
    for (const rule of SPECIAL_HANDLING_RULES) {
      if (selected.includes(rule.key)) {
        for (const k of rule.complianceKeys) keys.add(k);
      }
    }
    if (!selected.length) {
      ["fssai_hygiene", "cold_chain_calibration", "special_carrier_clearance"].forEach(k => keys.add(k));
    }
  } else if (tier === "HAZARDOUS") {
    const selected = Array.isArray(hazmatTypes) ? hazmatTypes : [];
    for (const rule of HAZMAT_RULES) {
      if (selected.includes(rule.key)) {
        for (const k of rule.complianceKeys) keys.add(k);
      }
    }
    if (!selected.length) {
      ["hazardous_goods_permit", "peso_license", "driver_hazmat_endorsement", "trem_card_kit", "hazmat_body_safety", "fire_spill_safety_kit"].forEach(k => keys.add(k));
    }
  }
  return Array.from(keys);
}

module.exports = {
  GOODS_CLASSES,
  SPECIAL_HANDLING_RULES,
  HAZMAT_RULES,
  SPECIAL_HANDLING_TYPES,
  HAZMAT_TYPES,
  COMPLIANCE_ITEMS,
  getRequiredComplianceKeys
};
