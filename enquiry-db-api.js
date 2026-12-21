"use strict";

const fs = require("fs");
const path = require("path");
const { checkPermission } = require("./security-engine");

// Strict static whitelist of dedicated Enquiry Master tables.
// Never interpolate request strings directly into SQL identifiers.
const MASTER_REGISTRY = Object.freeze({
    nature_of_goods: {
        table: "public.mst_nature_of_goods",
        pk: "nature_of_goods_id",
        label: "Nature of Goods Master",
        extraCols: []
    },
    goods_categories: {
        table: "public.mst_goods_categories",
        pk: "goods_category_id",
        label: "Goods Category Master",
        extraCols: []
    },
    physical_forms: {
        table: "public.mst_physical_forms",
        pk: "physical_form_id",
        label: "Physical Form Master",
        extraCols: []
    },
    packaging_types: {
        table: "public.mst_packaging_types",
        pk: "packaging_type_id",
        label: "Packaging Type Master",
        extraCols: ["applicable_form_code"]
    },
    quantity_units: {
        table: "public.mst_quantity_units",
        pk: "quantity_unit_id",
        label: "Quantity Unit Master",
        extraCols: ["unit_symbol", "unit_dimension"]
    },
    vehicle_types: {
        table: "public.mst_vehicle_types",
        pk: "vehicle_type_id",
        label: "Vehicle Type Master",
        extraCols: ["capacity_tons", "length_ft"]
    },
    vehicle_body_types: {
        table: "public.mst_vehicle_body_types",
        pk: "vehicle_body_type_id",
        label: "Vehicle Body Type Master",
        extraCols: []
    },
    equipment_types: {
        table: "public.mst_equipment_types",
        pk: "equipment_type_id",
        label: "Equipment Type Master",
        extraCols: []
    },
    document_types: {
        table: "public.mst_document_types",
        pk: "document_type_id",
        label: "Document Type Master",
        extraCols: ["doc_category"]
    },
    payment_terms: {
        table: "public.mst_payment_terms",
        pk: "payment_term_id",
        label: "Payment Terms Master",
        extraCols: ["credit_days_default"]
    },
    rate_basis: {
        table: "public.mst_rate_basis",
        pk: "rate_basis_id",
        label: "Rate Basis Master",
        extraCols: []
    },
    hazard_classifications: {
        table: "public.mst_hazard_classifications",
        pk: "hazard_class_id",
        label: "Cargo Hazard Classification Master",
        extraCols: ["un_class_code", "placard_label", "risk_level"]
    },
    enquiry_types: {
        table: "public.mst_enquiry_types",
        pk: "enquiry_type_id",
        label: "Enquiry Type Master",
        extraCols: []
    }
});

const LOAD_TYPE_CODES = new Set(["FTL", "PTL", "BOTH", "ODC", "CONTAINER", "TANKER"]);
const BIDDING_MODES = new Set(["ONLINE", "OFFLINE", "BOTH"]);
const GAS_STORAGE_FORMS = new Set(["COMPRESSED", "LIQUEFIED", "CRYOGENIC", "DISSOLVED"]);
const PACKING_GROUPS = new Set(["I", "II", "III", "NA"]);
const EQUIPMENT_STAGES = new Set(["LOADING", "UNLOADING", "BOTH"]);
const PROVIDED_BY_VALUES = new Set(["CUSTOMER", "TRANSPORTER", "THIRD_PARTY"]);
const DOC_VERIFICATION_STATUSES = new Set(["Pending", "Verified", "Rejected", "Expired"]);

let schemaReady = false;
let schemaPromise = null;
let lastSchemaFailAt = 0;

function cleanStr(val, maxLen = 250) {
    if (val === undefined || val === null) return "";
    return String(val).trim().slice(0, maxLen);
}
function nullableStr(val, maxLen = 250) {
    const s = cleanStr(val, maxLen);
    return s === "" ? null : s;
}
function cleanNum(val, fallback = null) {
    if (val === undefined || val === null || val === "") return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
}
function cleanInt(val, fallback = null) {
    const n = cleanNum(val, null);
    if (n === null) return fallback;
    return Math.trunc(n);
}
function cleanId(val) {
    if (val === undefined || val === null || val === "") return null;
    const n = Number(val);
    if (!Number.isSafeInteger(n) || n < 1) {
        throw Object.assign(new Error("INVALID MASTER ID"), { statusCode: 400 });
    }
    return n;
}
function cleanBool(val, fallback = false) {
    if (val === undefined || val === null || val === "") return fallback;
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
        const s = val.trim().toLowerCase();
        if (s === "true" || s === "yes" || s === "1") return true;
        if (s === "false" || s === "no" || s === "0") return false;
    }
    return Boolean(val);
}
function nullableDate(val) {
    const s = cleanStr(val, 20);
    if (!s) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        throw Object.assign(new Error("INVALID DATE FORMAT (USE YYYY-MM-DD)"), { statusCode: 400 });
    }
    return s;
}
function nullableTimestamp(val) {
    const s = cleanStr(val, 40);
    if (!s) return null;
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) {
        throw Object.assign(new Error("INVALID TIMESTAMP FORMAT"), { statusCode: 400 });
    }
    return d.toISOString();
}
function safeHttpUrlOrNull(val) {
    const s = cleanStr(val, 500);
    if (!s) return null;
    if (!/^https?:\/\/\S+$/i.test(s)) {
        throw Object.assign(new Error("PORTAL URL MUST START WITH http:// OR https://"), { statusCode: 400 });
    }
    return s;
}

async function ensureSchema(pool) {
    if (!pool || typeof pool.query !== "function") return;
    if (schemaReady) return;
    if (Date.now() - lastSchemaFailAt < 30000) return;
    if (schemaPromise) return schemaPromise;

    schemaPromise = (async () => {
        try {
            // Fast-path check: skip full migration if core normalized tables already exist
            const check = await pool.query(`
                SELECT
                    to_regclass('public.mst_nature_of_goods') AS m1,
                    to_regclass('public.mst_hazard_classifications') AS m2,
                    to_regclass('public.mst_enquiry_types') AS m3,
                    to_regclass('public.enquiry_cargo_items') AS c1,
                    to_regclass('public.enquiry_hazardous_assessments') AS c2,
                    to_regclass('public.enquiry_audit_log') AS c3,
                    EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema='public' AND table_name='enquiries' AND column_name='enquiry_version'
                    ) AS has_al
            `);
            const row = check.rows[0] || {};
            if (row.m1 && row.m2 && row.m3 && row.c1 && row.c2 && row.c3 && row.has_al) {
                schemaReady = true;
                return;
            }
            const sqlPath = path.join(__dirname, "enquiry-db-architecture.sql");
            const sql = fs.readFileSync(sqlPath, "utf8");
            await pool.query(sql);
            schemaReady = true;
            console.log("[ENQUIRY DB ARCHITECTURE] Schema initialized & defaults seeded.");
        } catch (err) {
            lastSchemaFailAt = Date.now();
            schemaPromise = null;
            console.warn("[ENQUIRY DB ARCHITECTURE WARN]", err?.code || "", err?.message || err);
        }
    })();
    return schemaPromise;
}

// Validate a Master ID belongs to global defaults or the current company,
// and reject newly linking an Inactive Master (while preserving already-linked historical IDs on edit).
async function assertMasterReference(db, masterKey, id, cid, options = {}) {
    if (id === null || id === undefined) return null;
    const def = MASTER_REGISTRY[masterKey];
    if (!def) throw new Error("UNKNOWN MASTER KEY");
    const safeId = cleanId(id);
    const res = await db.query(
        `SELECT ${def.pk} AS id, master_code, master_name, status
         FROM ${def.table}
         WHERE ${def.pk} = $1 AND (company_id IS NULL OR company_id = $2)`,
        [safeId, cid]
    );
    if (!res.rowCount) {
        throw Object.assign(new Error(`${def.label.toUpperCase()} RECORD NOT FOUND`), { statusCode: 404 });
    }
    const rec = res.rows[0];
    const isPreserved = options.allowInactiveId != null && Number(options.allowInactiveId) === safeId;
    if (rec.status !== "Active" && !isPreserved) {
        throw Object.assign(new Error(`INACTIVE ${def.label.toUpperCase()} CANNOT BE LINKED`), { statusCode: 400 });
    }
    return rec;
}

// Validates and syncs normalized header fields + child tables inside the caller's DB transaction.
async function syncEnquiryRelations(db, { cid, enqId, d, existingEnq, actorName, actorUserId, loadingPoints, unloadingPoints }) {
    const isEdit = Boolean(existingEnq);
    const prev = existingEnq || {};

    const masterChecks = [
        ["primary_nature_of_goods_id", "nature_of_goods"],
        ["primary_goods_category_id", "goods_categories"],
        ["primary_physical_form_id", "physical_forms"],
        ["primary_packaging_type_id", "packaging_types"],
        ["primary_quantity_unit_id", "quantity_units"],
        ["vehicle_type_id", "vehicle_types"],
        ["vehicle_body_type_id", "vehicle_body_types"],
        ["payment_term_id", "payment_terms"],
        ["rate_basis_id", "rate_basis"],
        ["enquiry_type_id", "enquiry_types"],
        ["payload_unit_id", "quantity_units"],
        ["monthly_quantity_unit_id", "quantity_units"]
    ];
    const resolvedHeaderMasters = {};
    for (const [col, key] of masterChecks) {
        if (d[col] === undefined) {
            resolvedHeaderMasters[col] = isEdit ? (prev[col] ?? null) : null;
        } else {
            const nextId = cleanId(d[col]);
            if (nextId !== null) {
                await assertMasterReference(db, key, nextId, cid, { allowInactiveId: prev[col] });
            }
            resolvedHeaderMasters[col] = nextId;
        }
    }

    // Boolean Yes/No flags (native BOOLEAN, no separate Masters)
    const boolFlag = (key, fallback = false) =>
        d[key] !== undefined ? cleanBool(d[key], fallback) : (isEdit ? Boolean(prev[key]) : fallback);

    const multiplePickup = Array.isArray(d.pickup_locations)
        ? d.pickup_locations.length > 1
        : (Array.isArray(loadingPoints) && loadingPoints.length > 1) || boolFlag("multiple_pickup_points");
    const multipleDelivery = Array.isArray(d.delivery_locations)
        ? d.delivery_locations.length > 1
        : (Array.isArray(unloadingPoints) && unloadingPoints.length > 1) || boolFlag("multiple_delivery_points");
    const stackableCargo = boolFlag("stackable_cargo");
    const fragileCargo = boolFlag("fragile_cargo");
    const loadingLabour = boolFlag("loading_labour_required");
    const unloadingLabour = boolFlag("unloading_labour_required");
    const loadingEquip = boolFlag("loading_equipment_required") || (Array.isArray(d.equipment_requirements) && d.equipment_requirements.some(x => ["LOADING", "BOTH"].includes(String(x?.stage || "").toUpperCase())));
    const unloadingEquip = boolFlag("unloading_equipment_required") || (Array.isArray(d.equipment_requirements) && d.equipment_requirements.some(x => ["UNLOADING", "BOTH"].includes(String(x?.stage || "").toUpperCase())));
    const nightAllowed = boolFlag("night_transportation_allowed");
    const trackingReq = boolFlag("vehicle_tracking_required");
    const apptReq = boolFlag("delivery_appointment_required");
    const insuranceReq = boolFlag("goods_transit_insurance_required");
    const hazardousGoods = boolFlag("hazardous_goods") || (Array.isArray(d.hazardous_assessments) && d.hazardous_assessments.length > 0);
    const biddingFlag = boolFlag("customer_bidding_tendering");

    const loadTypeCode = nullableStr(d.load_type_code, 20)?.toUpperCase() || (isEdit ? (prev.load_type_code || null) : null);
    if (loadTypeCode && !LOAD_TYPE_CODES.has(loadTypeCode)) {
        throw Object.assign(new Error("INVALID LOAD TYPE CODE"), { statusCode: 400 });
    }
    let biddingMode = biddingFlag ? (nullableStr(d.bidding_mode, 30)?.toUpperCase() || (isEdit ? prev.bidding_mode : null)) : null;
    if (biddingMode && !BIDDING_MODES.has(biddingMode)) {
        throw Object.assign(new Error("INVALID BIDDING MODE"), { statusCode: 400 });
    }
    const biddingPortalUrl = (biddingFlag && biddingMode && biddingMode !== "OFFLINE")
        ? safeHttpUrlOrNull(d.bidding_portal_url !== undefined ? d.bidding_portal_url : prev.bidding_portal_url)
        : null;

    const rateAmount = cleanNum(d.expected_rate_amount !== undefined ? d.expected_rate_amount : prev.expected_rate_amount, null);
    const grossWtKg = cleanNum(d.total_gross_weight_kg !== undefined ? d.total_gross_weight_kg : prev.total_gross_weight_kg, null);
    const pkgCount = cleanInt(d.total_package_count !== undefined ? d.total_package_count : prev.total_package_count, null);
    const liquidVolKl = cleanNum(d.total_liquid_volume_kl !== undefined ? d.total_liquid_volume_kl : prev.total_liquid_volume_kl, null);
    const loadLabourCnt = loadingLabour ? cleanInt(d.loading_labour_count !== undefined ? d.loading_labour_count : prev.loading_labour_count, null) : null;
    const unloadLabourCnt = unloadingLabour ? cleanInt(d.unloading_labour_count !== undefined ? d.unloading_labour_count : prev.unloading_labour_count, null) : null;
    const insVal = insuranceReq ? cleanNum(d.insurance_declared_value !== undefined ? d.insurance_declared_value : prev.insurance_declared_value, null) : null;
    for (const [val, lbl] of [
        [rateAmount, "EXPECTED RATE"], [grossWtKg, "GROSS WEIGHT"], [pkgCount, "PACKAGE COUNT"],
        [liquidVolKl, "LIQUID VOLUME"], [loadLabourCnt, "LOADING LABOUR COUNT"],
        [unloadLabourCnt, "UNLOADING LABOUR COUNT"], [insVal, "INSURANCE DECLARED VALUE"]
    ]) {
        if (val !== null && val < 0) throw Object.assign(new Error(`${lbl} CANNOT BE NEGATIVE`), { statusCode: 400 });
    }

    const currencyCode = (cleanStr(d.currency_code || prev.currency_code || "INR", 3).toUpperCase() || "INR").slice(0, 3);
    const rateValidityDate = d.rate_validity_date !== undefined ? nullableDate(d.rate_validity_date) : (prev.rate_validity_date || null);
    const expDeliveryDate = d.expected_delivery_date !== undefined ? nullableDate(d.expected_delivery_date) : (prev.expected_delivery_date || null);

    await db.query(
        `UPDATE public.enquiries SET
            primary_nature_of_goods_id = $3,
            primary_goods_category_id = $4,
            primary_physical_form_id = $5,
            primary_packaging_type_id = $6,
            primary_quantity_unit_id = $7,
            vehicle_type_id = $8,
            vehicle_body_type_id = $9,
            payment_term_id = $10,
            rate_basis_id = $11,
            load_type_code = $12,
            expected_rate_amount = $13,
            currency_code = $14,
            rate_validity_date = $15,
            expected_delivery_date = $16,
            total_gross_weight_kg = $17,
            total_package_count = $18,
            total_liquid_volume_kl = $19,
            multiple_pickup_points = $20,
            multiple_delivery_points = $21,
            stackable_cargo = $22,
            fragile_cargo = $23,
            fragile_handling_requirements = $24,
            loading_labour_required = $25,
            loading_labour_count = $26,
            unloading_labour_required = $27,
            unloading_labour_count = $28,
            loading_equipment_required = $29,
            unloading_equipment_required = $30,
            night_transportation_allowed = $31,
            vehicle_tracking_required = $32,
            tracking_mode = $33,
            delivery_appointment_required = $34,
            delivery_appointment_notes = $35,
            goods_transit_insurance_required = $36,
            insurance_declared_value = $37,
            hazardous_goods = $38,
            customer_bidding_tendering = $39,
            bidding_mode = $40,
            bidding_portal_url = $41
         WHERE company_id = $1 AND enquiry_id = $2`,
        [
            cid, enqId,
            resolvedHeaderMasters.primary_nature_of_goods_id,
            resolvedHeaderMasters.primary_goods_category_id,
            resolvedHeaderMasters.primary_physical_form_id,
            resolvedHeaderMasters.primary_packaging_type_id,
            resolvedHeaderMasters.primary_quantity_unit_id,
            resolvedHeaderMasters.vehicle_type_id,
            resolvedHeaderMasters.vehicle_body_type_id,
            resolvedHeaderMasters.payment_term_id,
            resolvedHeaderMasters.rate_basis_id,
            loadTypeCode, rateAmount, currencyCode, rateValidityDate, expDeliveryDate,
            grossWtKg, pkgCount, liquidVolKl,
            multiplePickup, multipleDelivery, stackableCargo, fragileCargo,
            fragileCargo ? nullableStr(d.fragile_handling_requirements !== undefined ? d.fragile_handling_requirements : prev.fragile_handling_requirements, 1000) : null,
            loadingLabour, loadLabourCnt, unloadingLabour, unloadLabourCnt,
            loadingEquip, unloadingEquip, nightAllowed, trackingReq,
            trackingReq ? nullableStr(d.tracking_mode !== undefined ? d.tracking_mode : prev.tracking_mode, 60) : null,
            apptReq,
            apptReq ? nullableStr(d.delivery_appointment_notes !== undefined ? d.delivery_appointment_notes : prev.delivery_appointment_notes, 1000) : null,
            insuranceReq, insVal, hazardousGoods, biddingFlag, biddingMode, biddingPortalUrl
        ]
    );

    // Save extended A–L fields cleanly via static whitelist (parameterized values only)
    const extStrCols = [
        ["customer_reference_no", 100], ["vehicle_category", 80], ["axle_configuration", 60],
        ["special_body_requirement", 1000], ["vehicle_equipment_requirement", 1000], ["vehicle_remarks", 1000],
        ["preferred_route", 1000], ["route_restrictions", 1000],
        ["loading_responsibility", 60], ["unloading_responsibility", 60],
        ["loading_labour_arrangement_by", 60], ["unloading_labour_arrangement_by", 60],
        ["loading_charges_responsibility", 60], ["unloading_charges_responsibility", 60],
        ["loading_time_requirement", 80], ["unloading_time_requirement", 80],
        ["waiting_detention_conditions", 1000], ["loading_unloading_remarks", 1000],
        ["delivery_schedule", 120], ["transportation_frequency", 80],
        ["vehicle_reporting_time", 40], ["transit_time_requirement", 80],
        ["delivery_time_window", 80], ["special_delivery_instructions", 1000],
        ["eway_bill_generated_by", 60], ["other_documents_required", 1000],
        ["document_responsibility", 60], ["documentation_remarks", 1000],
        ["insurance_arranged_by", 60], ["insurance_coverage_requirement", 160],
        ["liability_terms", 1000], ["damage_loss_responsibility", 120], ["insurance_remarks", 1000],
        ["freight_payment_responsibility", 60], ["billing_frequency", 60],
        ["detention_charges_text", 160], ["other_additional_charges", 240],
        ["gst_requirement", 80], ["commercial_remarks", 1000],
        ["contract_duration_unit", 30], ["business_potential", 60],
        ["other_business_opportunities", 1000], ["opportunity_remarks", 1000],
        ["fleet_availability_status", 60], ["vehicle_req_assessment", 60],
        ["route_feasibility", 60], ["cargo_handling_feasibility", 60],
        ["compliance_assessment", 60], ["internal_costing_status", 60],
        ["expected_profitability", 120], ["quotation_prep_status", 60],
        ["lost_reason", 200], ["internal_remarks", 1500]
    ];
    const extNumCols = [
        "body_length_ft", "body_width_ft", "body_height_ft", "required_payload_capacity",
        "loading_charges_amount", "unloading_charges_amount", "expected_monthly_quantity",
        "expected_monthly_value", "expected_annual_value", "expected_cost"
    ];
    const extIntCols = ["credit_period_days", "expected_monthly_trips", "expected_contract_duration"];
    const extDateCols = ["required_pickup_date", "expected_business_start_date", "next_followup_date"];
    const extBoolCols = [
        "tax_invoice_required", "eway_bill_required", "einvoice_available",
        "delivery_challan_required", "lr_gr_required", "weighment_slip_required",
        "permit_required", "insurance_policy_available", "is_draft"
    ];
    const extSet = [
        "enquiry_type_id = $3",
        "payload_unit_id = $4",
        "monthly_quantity_unit_id = $5",
        "business_profile_id = $6",
        "enquiry_version = COALESCE(enquiry_version, 1) + $7"
    ];
    const bpId = d.business_profile_id === undefined
        ? (isEdit ? (prev.business_profile_id ?? null) : null)
        : (d.business_profile_id === "" || d.business_profile_id === null ? null : cleanId(d.business_profile_id));
    const extVals = [
        cid, enqId,
        resolvedHeaderMasters.enquiry_type_id,
        resolvedHeaderMasters.payload_unit_id,
        resolvedHeaderMasters.monthly_quantity_unit_id,
        bpId,
        isEdit ? 1 : 0
    ];
    for (const [col, maxLen] of extStrCols) {
        if (d[col] !== undefined) {
            extVals.push(nullableStr(d[col], maxLen));
            extSet.push(`${col} = $${extVals.length}`);
        }
    }
    for (const col of extNumCols) {
        if (d[col] !== undefined) {
            const n = cleanNum(d[col], null);
            if (n !== null && n < 0) throw Object.assign(new Error(`${col.toUpperCase()} CANNOT BE NEGATIVE`), { statusCode: 400 });
            extVals.push(n);
            extSet.push(`${col} = $${extVals.length}`);
        }
    }
    for (const col of extIntCols) {
        if (d[col] !== undefined) {
            const n = cleanInt(d[col], null);
            if (n !== null && n < 0) throw Object.assign(new Error(`${col.toUpperCase()} CANNOT BE NEGATIVE`), { statusCode: 400 });
            extVals.push(n);
            extSet.push(`${col} = $${extVals.length}`);
        }
    }
    for (const col of extDateCols) {
        if (d[col] !== undefined) {
            extVals.push(nullableDate(d[col]));
            extSet.push(`${col} = $${extVals.length}`);
        }
    }
    for (const col of extBoolCols) {
        if (d[col] !== undefined) {
            extVals.push(cleanBool(d[col], col === "lr_gr_required"));
            extSet.push(`${col} = $${extVals.length}`);
        }
    }
    await db.query(
        `UPDATE public.enquiries SET ${extSet.join(", ")} WHERE company_id = $1 AND enquiry_id = $2`,
        extVals
    );

    // Sync pickup locations (prefer explicit pickup_locations, else mirror loading_points JSONB)
    const pickupInput = Array.isArray(d.pickup_locations)
        ? d.pickup_locations
        : (Array.isArray(loadingPoints) ? loadingPoints.map((lp, idx) => ({
            sequence_no: idx + 1,
            is_primary: idx === 0,
            landmark: lp.addressLandmark || "",
            city: lp.city || "",
            state: lp.state || "",
            pin_code: lp.pinCode || "",
            loading_responsibility: lp.loadingResponsibility || "",
            accessibility_notes: lp.accessibility || "",
            approx_loading_hours: cleanNum(lp.approxHours, null),
            placement_datetime: lp.placementDateTime || null
        })) : null);

    if (pickupInput) {
        await db.query("DELETE FROM public.enquiry_pickup_locations WHERE company_id = $1 AND enquiry_id = $2", [cid, enqId]);
        for (let i = 0; i < pickupInput.length; i++) {
            const p = pickupInput[i] || {};
            const pin = cleanStr(p.pin_code || p.pinCode, 6);
            if (pin && !/^\d{6}$/.test(pin)) {
                throw Object.assign(new Error("INVALID 6-DIGIT PIN CODE IN PICKUP LOCATION"), { statusCode: 400 });
            }
            await db.query(
                `INSERT INTO public.enquiry_pickup_locations (
                    company_id, enquiry_id, sequence_no, is_primary, location_name, address_line, landmark,
                    city, district, state, pin_code, contact_person, contact_phone,
                    loading_responsibility, accessibility_notes, approx_loading_hours, placement_datetime,
                    appointment_required, created_by, modified_by
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19)`,
                [
                    cid, enqId, i + 1, Boolean(p.is_primary ?? (i === 0)),
                    nullableStr(p.location_name, 180), nullableStr(p.address_line, 1000), nullableStr(p.landmark || p.addressLandmark, 220),
                    nullableStr(p.city, 120), nullableStr(p.district, 120), nullableStr(p.state, 120), pin || null,
                    nullableStr(p.contact_person, 160), nullableStr(p.contact_phone, 30),
                    nullableStr(p.loading_responsibility || p.loadingResponsibility, 60),
                    nullableStr(p.accessibility_notes || p.accessibility, 250),
                    cleanNum(p.approx_loading_hours, null),
                    nullableTimestamp(p.placement_datetime),
                    cleanBool(p.appointment_required, false),
                    actorName
                ]
            );
        }
    }

    // Sync delivery locations
    const deliveryInput = Array.isArray(d.delivery_locations)
        ? d.delivery_locations
        : (Array.isArray(unloadingPoints) ? unloadingPoints.map((up, idx) => ({
            sequence_no: idx + 1,
            is_primary: idx === 0,
            landmark: up.addressLandmark || "",
            city: up.city || "",
            state: up.state || "",
            pin_code: up.pinCode || "",
            unloading_responsibility: up.unloadingResponsibility || "",
            accessibility_notes: up.accessibility || "",
            approx_unloading_hours: cleanNum(up.approxHours, null),
            delivery_deadline: up.deliveryDeadline || null,
            eway_bill_responsibility: up.ewayBillResponsibility || ""
        })) : null);

    if (deliveryInput) {
        await db.query("DELETE FROM public.enquiry_delivery_locations WHERE company_id = $1 AND enquiry_id = $2", [cid, enqId]);
        for (let i = 0; i < deliveryInput.length; i++) {
            const p = deliveryInput[i] || {};
            const pin = cleanStr(p.pin_code || p.pinCode, 6);
            if (pin && !/^\d{6}$/.test(pin)) {
                throw Object.assign(new Error("INVALID 6-DIGIT PIN CODE IN DELIVERY LOCATION"), { statusCode: 400 });
            }
            await db.query(
                `INSERT INTO public.enquiry_delivery_locations (
                    company_id, enquiry_id, sequence_no, is_primary, location_name, address_line, landmark,
                    city, district, state, pin_code, contact_person, contact_phone,
                    unloading_responsibility, accessibility_notes, approx_unloading_hours, delivery_deadline,
                    eway_bill_responsibility, appointment_required, created_by, modified_by
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$20)`,
                [
                    cid, enqId, i + 1, Boolean(p.is_primary ?? (i === 0)),
                    nullableStr(p.location_name, 180), nullableStr(p.address_line, 1000), nullableStr(p.landmark || p.addressLandmark, 220),
                    nullableStr(p.city, 120), nullableStr(p.district, 120), nullableStr(p.state, 120), pin || null,
                    nullableStr(p.contact_person, 160), nullableStr(p.contact_phone, 30),
                    nullableStr(p.unloading_responsibility || p.unloadingResponsibility, 60),
                    nullableStr(p.accessibility_notes || p.accessibility, 250),
                    cleanNum(p.approx_unloading_hours, null),
                    nullableTimestamp(p.delivery_deadline),
                    nullableStr(p.eway_bill_responsibility || p.ewayBillResponsibility, 60),
                    cleanBool(p.appointment_required, false),
                    actorName
                ]
            );
        }
    }

    // Sync cargo items (with physical form validation & independent hazardous flag)
    const cargoIdMap = [];
    if (Array.isArray(d.cargo_items)) {
        await db.query("UPDATE public.enquiry_cargo_items SET is_active = FALSE, modified_by = $3 WHERE company_id = $1 AND enquiry_id = $2 AND is_active = TRUE", [cid, enqId, actorName]);
        for (let i = 0; i < d.cargo_items.length; i++) {
            const item = d.cargo_items[i] || {};
            const itemName = cleanStr(item.item_name, 200);
            if (!itemName) throw Object.assign(new Error(`CARGO ITEM #${i + 1}: ITEM NAME REQUIRED`), { statusCode: 400 });

            const nogId = item.nature_of_goods_id ? (await assertMasterReference(db, "nature_of_goods", item.nature_of_goods_id, cid)).id : null;
            const catId = item.goods_category_id ? (await assertMasterReference(db, "goods_categories", item.goods_category_id, cid)).id : null;
            const formRec = item.physical_form_id ? await assertMasterReference(db, "physical_forms", item.physical_form_id, cid) : null;
            const pkgId = item.packaging_type_id ? (await assertMasterReference(db, "packaging_types", item.packaging_type_id, cid)).id : null;
            const unitId = item.quantity_unit_id ? (await assertMasterReference(db, "quantity_units", item.quantity_unit_id, cid)).id : null;
            const contUnitId = item.container_capacity_unit_id ? (await assertMasterReference(db, "quantity_units", item.container_capacity_unit_id, cid)).id : null;

            const formCode = String(formRec?.master_code || "").toUpperCase();
            const isSolid = formCode === "SOLID";
            const isPkgLiq = formCode === "PACKAGED_LIQUID";
            const isBulkLiq = formCode === "BULK_LIQUID";
            const isGas = formCode === "GASEOUS";
            const isSemi = formCode === "SEMI_SOLID";
            const gasForm = isGas ? nullableStr(item.gas_storage_form, 30)?.toUpperCase() : null;
            if (gasForm && !GAS_STORAGE_FORMS.has(gasForm)) {
                throw Object.assign(new Error(`CARGO ITEM #${i + 1}: INVALID GAS STORAGE FORM`), { statusCode: 400 });
            }

            const ins = await db.query(
                `INSERT INTO public.enquiry_cargo_items (
                    company_id, enquiry_id, line_no, item_name, hsn_code,
                    nature_of_goods_id, goods_category_id, physical_form_id, packaging_type_id,
                    quantity, quantity_unit_id, gross_weight_kg, net_weight_kg, is_hazardous,
                    package_count, length_val, width_val, height_val, dimension_unit, weight_per_unit_kg, is_stackable, is_fragile, fragile_handling_notes,
                    container_count, container_capacity, container_capacity_unit_id, total_liquid_quantity,
                    tanker_capacity_kl, tanker_count, compartment_required, compartment_count, loading_facility_type, unloading_facility_type, product_compatibility_notes,
                    gas_storage_form, cylinder_tank_type, cylinder_count, pressure_rating_bar, valve_fitting_spec,
                    storage_temperature_c, viscosity_grade, handling_instructions, remarks, created_by, modified_by
                ) VALUES (
                    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
                    $15,$16,$17,$18,$19,$20,$21,$22,$23,
                    $24,$25,$26,$27,
                    $28,$29,$30,$31,$32,$33,$34,
                    $35,$36,$37,$38,$39,
                    $40,$41,$42,$43,$44,$44
                ) RETURNING cargo_item_id`,
                [
                    cid, enqId, i + 1, itemName, nullableStr(item.hsn_code, 20),
                    nogId, catId, formRec ? formRec.id : null, pkgId,
                    cleanNum(item.quantity, null), unitId, cleanNum(item.gross_weight_kg, null), cleanNum(item.net_weight_kg, null), cleanBool(item.is_hazardous, false),
                    isSolid ? cleanInt(item.package_count, null) : null,
                    isSolid ? cleanNum(item.length_val, null) : null,
                    isSolid ? cleanNum(item.width_val, null) : null,
                    isSolid ? cleanNum(item.height_val, null) : null,
                    isSolid ? (cleanStr(item.dimension_unit, 10) || "ft") : null,
                    isSolid ? cleanNum(item.weight_per_unit_kg, null) : null,
                    isSolid ? cleanBool(item.is_stackable, false) : false,
                    isSolid ? cleanBool(item.is_fragile, false) : false,
                    (isSolid && cleanBool(item.is_fragile, false)) ? nullableStr(item.fragile_handling_notes, 1000) : null,
                    isPkgLiq ? cleanInt(item.container_count, null) : null,
                    isPkgLiq ? cleanNum(item.container_capacity, null) : null,
                    isPkgLiq ? contUnitId : null,
                    isPkgLiq ? cleanNum(item.total_liquid_quantity, null) : null,
                    isBulkLiq ? cleanNum(item.tanker_capacity_kl, null) : null,
                    isBulkLiq ? cleanInt(item.tanker_count, null) : null,
                    isBulkLiq ? cleanBool(item.compartment_required, false) : false,
                    (isBulkLiq && cleanBool(item.compartment_required, false)) ? cleanInt(item.compartment_count, null) : null,
                    isBulkLiq ? nullableStr(item.loading_facility_type, 120) : null,
                    isBulkLiq ? nullableStr(item.unloading_facility_type, 120) : null,
                    isBulkLiq ? nullableStr(item.product_compatibility_notes, 1000) : null,
                    gasForm,
                    isGas ? nullableStr(item.cylinder_tank_type, 120) : null,
                    isGas ? cleanInt(item.cylinder_count, null) : null,
                    isGas ? cleanNum(item.pressure_rating_bar, null) : null,
                    isGas ? nullableStr(item.valve_fitting_spec, 120) : null,
                    (isSemi || isPkgLiq || isBulkLiq) ? cleanNum(item.storage_temperature_c, null) : null,
                    isSemi ? nullableStr(item.viscosity_grade, 80) : null,
                    (isSemi || isGas || isPkgLiq || isBulkLiq || isSolid) ? nullableStr(item.handling_instructions, 1000) : null,
                    nullableStr(item.remarks, 1000),
                    actorName
                ]
            );
            const newCargoId = ins.rows[0].cargo_item_id;
            const cylUnitId = (isGas && item.cylinder_capacity_unit_id) ? (await assertMasterReference(db, "quantity_units", item.cylinder_capacity_unit_id, cid)).id : null;
            await db.query(
                `UPDATE public.enquiry_cargo_items SET
                    cargo_description = $3,
                    cargo_classification = $4,
                    cargo_handling_type = $5,
                    special_handling_required = $6,
                    goods_value = $7,
                    container_material = $8,
                    leakage_sensitive = $9,
                    liquid_category = $10,
                    tanker_material_requirement = $11,
                    loading_facility_available = $12,
                    unloading_facility_available = $13,
                    pumping_requirement = $14,
                    hose_connection_requirement = $15,
                    temperature_control_required = $16,
                    gas_category = $17,
                    cylinder_capacity = $18,
                    cylinder_capacity_unit_id = $19,
                    special_vehicle_requirement = $20,
                    loading_method = $21,
                    unloading_method = $22
                 WHERE company_id = $1 AND cargo_item_id = $2`,
                [
                    cid, newCargoId,
                    nullableStr(item.cargo_description, 1000),
                    ["ORDINARY", "SPECIAL", "HAZARDOUS"].includes(String(item.cargo_classification || "").toUpperCase()) ? String(item.cargo_classification).toUpperCase() : "ORDINARY",
                    ["PACKAGED", "LOOSE", "BULK", "SPECIAL_CONTAINER"].includes(String(item.cargo_handling_type || "").toUpperCase()) ? String(item.cargo_handling_type).toUpperCase() : "PACKAGED",
                    cleanBool(item.special_handling_required, false),
                    cleanNum(item.goods_value, null),
                    isPkgLiq ? nullableStr(item.container_material, 120) : null,
                    isPkgLiq ? cleanBool(item.leakage_sensitive, false) : false,
                    (isPkgLiq || isBulkLiq) ? nullableStr(item.liquid_category, 120) : null,
                    isBulkLiq ? nullableStr(item.tanker_material_requirement, 120) : null,
                    isBulkLiq ? cleanBool(item.loading_facility_available, false) : false,
                    isBulkLiq ? cleanBool(item.unloading_facility_available, false) : false,
                    isBulkLiq ? cleanBool(item.pumping_requirement, false) : false,
                    isBulkLiq ? nullableStr(item.hose_connection_requirement, 160) : null,
                    (isBulkLiq || isSemi) ? cleanBool(item.temperature_control_required, false) : false,
                    isGas ? nullableStr(item.gas_category, 120) : null,
                    isGas ? cleanNum(item.cylinder_capacity, null) : null,
                    cylUnitId,
                    isGas ? nullableStr(item.special_vehicle_requirement, 200) : null,
                    isSemi ? nullableStr(item.loading_method, 120) : null,
                    isSemi ? nullableStr(item.unloading_method, 120) : null
                ]
            );
            cargoIdMap.push(newCargoId);
        }
    }

    // Sync independent Hazardous Goods Assessments (works across ALL physical forms)
    if (Array.isArray(d.hazardous_assessments)) {
        await db.query("UPDATE public.enquiry_hazardous_assessments SET is_active = FALSE, modified_by = $3 WHERE company_id = $1 AND enquiry_id = $2 AND is_active = TRUE", [cid, enqId, actorName]);
        for (let i = 0; i < d.hazardous_assessments.length; i++) {
            const h = d.hazardous_assessments[i] || {};
            if (!h.hazard_class_id) throw Object.assign(new Error(`HAZARDOUS ASSESSMENT #${i + 1}: HAZARD CLASS ID REQUIRED`), { statusCode: 400 });
            const hzRec = await assertMasterReference(db, "hazard_classifications", h.hazard_class_id, cid);
            const pg = nullableStr(h.packing_group, 10)?.toUpperCase() || null;
            if (pg && !PACKING_GROUPS.has(pg)) throw Object.assign(new Error("INVALID PACKING GROUP (I, II, III, NA)"), { statusCode: 400 });
            let cargoRef = null;
            if (Number.isInteger(h.cargo_line_index) && cargoIdMap[h.cargo_line_index]) {
                cargoRef = cargoIdMap[h.cargo_line_index];
            } else if (h.cargo_item_id) {
                const candidateId = cleanId(h.cargo_item_id);
                const ownCheck = await db.query(
                    "SELECT cargo_item_id FROM public.enquiry_cargo_items WHERE cargo_item_id = $1 AND company_id = $2 AND enquiry_id = $3",
                    [candidateId, cid, enqId]
                );
                if (!ownCheck.rowCount) {
                    throw Object.assign(new Error(`HAZARDOUS ASSESSMENT #${i + 1}: LINKED CARGO ITEM NOT FOUND IN THIS ENQUIRY`), { statusCode: 404 });
                }
                cargoRef = candidateId;
            }
            await db.query(
                `INSERT INTO public.enquiry_hazardous_assessments (
                    company_id, enquiry_id, cargo_item_id, hazard_class_id, un_number, proper_shipping_name,
                    packing_group, flash_point_celsius, chemical_state_notes, msds_available, msds_reference_no,
                    peso_permit_required, peso_permit_no, tremcard_required, special_driver_training_required,
                    emergency_contact_name, emergency_contact_phone, ppe_equipment_notes, spill_containment_notes,
                    created_by, modified_by
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$20)`,
                [
                    cid, enqId, cargoRef, hzRec.id, nullableStr(h.un_number, 20), nullableStr(h.proper_shipping_name, 200),
                    pg, cleanNum(h.flash_point_celsius, null), nullableStr(h.chemical_state_notes, 500),
                    cleanBool(h.msds_available, false), nullableStr(h.msds_reference_no, 100),
                    cleanBool(h.peso_permit_required, false), nullableStr(h.peso_permit_no, 100),
                    cleanBool(h.tremcard_required, false), cleanBool(h.special_driver_training_required, false),
                    nullableStr(h.emergency_contact_name, 160), nullableStr(h.emergency_contact_phone, 30),
                    nullableStr(h.ppe_equipment_notes, 500), nullableStr(h.spill_containment_notes, 500),
                    actorName
                ]
            );
            const msdsUrl = h.msds_file_url ? safeHttpUrlOrNull(h.msds_file_url) : null;
            await db.query(
                `UPDATE public.enquiry_hazardous_assessments SET
                    hazardous_product_name = $3,
                    subsidiary_risk = $4,
                    physical_state = $5,
                    msds_file_url = $6,
                    special_transport_requirements = $7,
                    verification_status = $8,
                    verification_remarks = $9
                 WHERE company_id = $1 AND enquiry_id = $2
                   AND hazard_assessment_id = (SELECT MAX(hazard_assessment_id) FROM public.enquiry_hazardous_assessments WHERE company_id = $1 AND enquiry_id = $2)`,
                [
                    cid, enqId,
                    nullableStr(h.hazardous_product_name, 200),
                    nullableStr(h.subsidiary_risk, 120),
                    nullableStr(h.physical_state, 60),
                    msdsUrl,
                    nullableStr(h.special_transport_requirements, 1000),
                    nullableStr(h.verification_status, 40) || "Pending Verification",
                    nullableStr(h.verification_remarks, 1000)
                ]
            );
        }
    }

    // Sync Equipment Requirements
    if (Array.isArray(d.equipment_requirements)) {
        await db.query("UPDATE public.enquiry_equipment_requirements SET is_active = FALSE, modified_by = $3 WHERE company_id = $1 AND enquiry_id = $2 AND is_active = TRUE", [cid, enqId, actorName]);
        for (let i = 0; i < d.equipment_requirements.length; i++) {
            const eq = d.equipment_requirements[i] || {};
            if (!eq.equipment_type_id) throw Object.assign(new Error(`EQUIPMENT #${i + 1}: EQUIPMENT TYPE ID REQUIRED`), { statusCode: 400 });
            const eqRec = await assertMasterReference(db, "equipment_types", eq.equipment_type_id, cid);
            const stage = cleanStr(eq.stage || "LOADING", 20).toUpperCase();
            if (!EQUIPMENT_STAGES.has(stage)) throw Object.assign(new Error("INVALID EQUIPMENT STAGE"), { statusCode: 400 });
            const providedBy = cleanStr(eq.provided_by || "CUSTOMER", 30).toUpperCase();
            if (!PROVIDED_BY_VALUES.has(providedBy)) throw Object.assign(new Error("INVALID EQUIPMENT PROVIDER"), { statusCode: 400 });
            const qty = Math.max(1, cleanInt(eq.quantity_required, 1));
            await db.query(
                `INSERT INTO public.enquiry_equipment_requirements (
                    company_id, enquiry_id, stage, equipment_type_id, quantity_required,
                    capacity_spec, provided_by, remarks, created_by, modified_by
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
                [cid, enqId, stage, eqRec.id, qty, nullableStr(eq.capacity_spec, 120), providedBy, nullableStr(eq.remarks, 500), actorName]
            );
        }
    }

    // Sync Documents
    if (Array.isArray(d.documents)) {
        await db.query("UPDATE public.enquiry_documents SET is_active = FALSE, modified_by = $3 WHERE company_id = $1 AND enquiry_id = $2 AND is_active = TRUE", [cid, enqId, actorName]);
        for (let i = 0; i < d.documents.length; i++) {
            const doc = d.documents[i] || {};
            if (!doc.document_type_id) throw Object.assign(new Error(`DOCUMENT #${i + 1}: DOCUMENT TYPE ID REQUIRED`), { statusCode: 400 });
            const docTypeRec = await assertMasterReference(db, "document_types", doc.document_type_id, cid);
            const vStatus = DOC_VERIFICATION_STATUSES.has(doc.verification_status) ? doc.verification_status : "Pending";
            const fileUrl = doc.file_url ? safeHttpUrlOrNull(doc.file_url) : null;
            await db.query(
                `INSERT INTO public.enquiry_documents (
                    company_id, enquiry_id, document_type_id, document_number, document_name,
                    file_url, storage_path, mime_type, file_size_bytes, is_mandatory,
                    issue_date, expiry_date, verification_status, remarks, uploaded_by, modified_by
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)`,
                [
                    cid, enqId, docTypeRec.id, nullableStr(doc.document_number, 120),
                    cleanStr(doc.document_name, 200) || docTypeRec.master_name,
                    fileUrl, nullableStr(doc.storage_path, 400), nullableStr(doc.mime_type, 120),
                    cleanInt(doc.file_size_bytes, null), cleanBool(doc.is_mandatory, false),
                    nullableDate(doc.issue_date), nullableDate(doc.expiry_date),
                    vStatus, nullableStr(doc.remarks, 500), actorName
                ]
            );
        }
    }

    // Write immutable audit record for normalized update/create
    await db.query(
        `INSERT INTO public.enquiry_audit_log (
            company_id, enquiry_id, action_type, table_name, record_id,
            field_name, old_value, new_value, changed_by, changed_by_user_id
        ) VALUES ($1,$2,$3,'enquiries',$4,'normalized_save',$5::jsonb,$6::jsonb,$7,$8)`,
        [
            cid, enqId, isEdit ? "UPDATE" : "CREATE", String(enqId),
            isEdit ? JSON.stringify({
                vehicle_type_id: prev.vehicle_type_id ?? null,
                primary_physical_form_id: prev.primary_physical_form_id ?? null,
                hazardous_goods: Boolean(prev.hazardous_goods)
            }) : null,
            JSON.stringify({
                vehicle_type_id: resolvedHeaderMasters.vehicle_type_id,
                primary_physical_form_id: resolvedHeaderMasters.primary_physical_form_id,
                hazardous_goods: hazardousGoods,
                multiple_pickup_points: multiplePickup,
                multiple_delivery_points: multipleDelivery
            }),
            actorName, actorUserId || null
        ]
    );
}

// Hydrate normalized child records and resolved Master names (preserving inactive Masters for history).
async function hydrateEnquiryRelations(pool, cid, enqId) {
    try {
        const [pickups, deliveries, cargo, hazards, equipment, docs, audit] = await Promise.all([
            pool.query(`SELECT * FROM public.enquiry_pickup_locations WHERE company_id=$1 AND enquiry_id=$2 AND is_active=TRUE ORDER BY sequence_no ASC`, [cid, enqId]),
            pool.query(`SELECT * FROM public.enquiry_delivery_locations WHERE company_id=$1 AND enquiry_id=$2 AND is_active=TRUE ORDER BY sequence_no ASC`, [cid, enqId]),
            pool.query(
                `SELECT ci.*,
                        nog.master_name AS nature_of_goods_name, nog.status AS nature_of_goods_status,
                        gc.master_name AS goods_category_name, gc.status AS goods_category_status,
                        pf.master_code AS physical_form_code, pf.master_name AS physical_form_name,
                        pkg.master_name AS packaging_type_name,
                        qu.unit_symbol AS quantity_unit_symbol, qu.master_name AS quantity_unit_name
                 FROM public.enquiry_cargo_items ci
                 LEFT JOIN public.mst_nature_of_goods nog ON nog.nature_of_goods_id = ci.nature_of_goods_id
                 LEFT JOIN public.mst_goods_categories gc ON gc.goods_category_id = ci.goods_category_id
                 LEFT JOIN public.mst_physical_forms pf ON pf.physical_form_id = ci.physical_form_id
                 LEFT JOIN public.mst_packaging_types pkg ON pkg.packaging_type_id = ci.packaging_type_id
                 LEFT JOIN public.mst_quantity_units qu ON qu.quantity_unit_id = ci.quantity_unit_id
                 WHERE ci.company_id=$1 AND ci.enquiry_id=$2 AND ci.is_active=TRUE
                 ORDER BY ci.line_no ASC`,
                [cid, enqId]
            ),
            pool.query(
                `SELECT ha.*, hc.master_code AS hazard_class_code, hc.master_name AS hazard_class_name, hc.placard_label, hc.risk_level, hc.status AS hazard_class_status
                 FROM public.enquiry_hazardous_assessments ha
                 LEFT JOIN public.mst_hazard_classifications hc ON hc.hazard_class_id = ha.hazard_class_id
                 WHERE ha.company_id=$1 AND ha.enquiry_id=$2 AND ha.is_active=TRUE
                 ORDER BY ha.hazard_assessment_id ASC`,
                [cid, enqId]
            ),
            pool.query(
                `SELECT eq.*, et.master_code AS equipment_type_code, et.master_name AS equipment_type_name, et.status AS equipment_type_status
                 FROM public.enquiry_equipment_requirements eq
                 LEFT JOIN public.mst_equipment_types et ON et.equipment_type_id = eq.equipment_type_id
                 WHERE eq.company_id=$1 AND eq.enquiry_id=$2 AND eq.is_active=TRUE
                 ORDER BY eq.equipment_req_id ASC`,
                [cid, enqId]
            ),
            pool.query(
                `SELECT ed.*, dt.master_code AS document_type_code, dt.master_name AS document_type_name, dt.doc_category, dt.status AS document_type_status
                 FROM public.enquiry_documents ed
                 LEFT JOIN public.mst_document_types dt ON dt.document_type_id = ed.document_type_id
                 WHERE ed.company_id=$1 AND ed.enquiry_id=$2 AND ed.is_active=TRUE
                 ORDER BY ed.enquiry_document_id ASC`,
                [cid, enqId]
            ),
            pool.query(
                `SELECT audit_id, action_type, table_name, record_id, field_name, old_value, new_value, changed_by, changed_at
                 FROM public.enquiry_audit_log
                 WHERE company_id=$1 AND enquiry_id=$2
                 ORDER BY changed_at DESC LIMIT 100`,
                [cid, enqId]
            )
        ]);
        return {
            pickup_locations: pickups.rows,
            delivery_locations: deliveries.rows,
            cargo_items: cargo.rows,
            hazardous_assessments: hazards.rows,
            equipment_requirements: equipment.rows,
            documents: docs.rows,
            audit_history: audit.rows
        };
    } catch (err) {
        if (err?.code === "42P01") return null; // Graceful fallback if migration not yet applied
        throw err;
    }
}

// Centralized Master Management REST Handler (/api/enq/masters*)
async function handleMasterRequest(ctx) {
    const { req, res, urlPath, user, session, pool, readBody, sendJson, deny, hasCompanyAccess } = ctx;
    if (urlPath !== "/api/enq/masters" && !urlPath.startsWith("/api/enq/masters/")) return false;

    if (!session || session.mode !== "admin" || !user) return deny(res, 401, "SESSION EXPIRED");
    const cid = Number(session.companyId);
    if (!Number.isSafeInteger(cid) || cid < 1) return deny(res, 400, "ACTIVE COMPANY REQUIRED");
    if (!await hasCompanyAccess(user, cid)) return deny(res, 403, "COMPANY ACCESS DENIED");

    await ensureSchema(pool);
    const actorName = cleanStr(user.full_name || user.username || "SYSTEM", 120);
    const canDo = async (resource, action) => user.is_super_admin === true || checkPermission(pool, user.user_id, cid, resource, action);

    // GET /api/enq/masters — list available Master definitions
    if (req.method === "GET" && urlPath === "/api/enq/masters") {
        if (!await canDo("OPS_ENQUIRY", "VIEW")) return deny(res, 403, "ENQUIRY VIEW ACCESS DENIED");
        const masters = Object.entries(MASTER_REGISTRY).map(([key, def]) => ({
            key,
            label: def.label,
            primary_key: def.pk,
            extra_columns: def.extraCols
        }));
        return sendJson(res, 200, { success: true, masters });
    }

    const listMatch = urlPath.match(/^\/api\/enq\/masters\/([a-z_]+)$/);
    const itemMatch = urlPath.match(/^\/api\/enq\/masters\/([a-z_]+)\/(\d+)$/);

    if (listMatch) {
        const key = listMatch[1];
        const def = MASTER_REGISTRY[key];
        if (!def) return deny(res, 404, "UNKNOWN ENQUIRY MASTER");

        // GET /api/enq/masters/:key — active records (or include_inactive=true for Master Management)
        if (req.method === "GET") {
            if (!await canDo("OPS_ENQUIRY", "VIEW")) return deny(res, 403, "ENQUIRY VIEW ACCESS DENIED");
            const qs = new URL(req.url, "http://localhost").searchParams;
            const includeInactive = qs.get("include_inactive") === "true";
            const q = cleanStr(qs.get("q"), 120).toLowerCase();
            const r = await pool.query(
                `SELECT * FROM ${def.table}
                 WHERE (company_id IS NULL OR company_id = $1)
                   AND ($2::boolean OR status = 'Active')
                   AND ($3 = '' OR strpos(lower(master_code || ' ' || master_name || ' ' || COALESCE(description,'')), $3) > 0)
                 ORDER BY status ASC, master_name ASC`,
                [cid, includeInactive, q]
            );
            return sendJson(res, 200, { success: true, master: key, label: def.label, primary_key: def.pk, records: r.rows });
        }

        // POST /api/enq/masters/:key — create Master record (rejects duplicates!)
        if (req.method === "POST") {
            if (!await canDo("OPS_ENQUIRY", "ENTRY") && !user.is_super_admin) {
                return deny(res, 403, "MASTER CREATE ACCESS DENIED");
            }
            const body = await readBody(req);
            const masterCode = cleanStr(body?.master_code, 40).toUpperCase();
            const masterName = cleanStr(body?.master_name, 160).replace(/\s+/g, " ");
            const description = nullableStr(body?.description, 1000);
            if (!masterCode || !masterName) return deny(res, 400, "MASTER CODE AND MASTER NAME ARE REQUIRED");

            const dup = await pool.query(
                `SELECT ${def.pk} AS id FROM ${def.table}
                 WHERE (company_id IS NULL OR company_id = $1)
                   AND (UPPER(master_code) = UPPER($2) OR LOWER(master_name) = LOWER($3)) LIMIT 1`,
                [cid, masterCode, masterName]
            );
            if (dup.rowCount) {
                return deny(res, 409, `DUPLICATE ${def.label.toUpperCase()} RECORD ALREADY EXISTS`);
            }
            const insertCols = ["company_id", "master_code", "master_name", "description", "status", "created_by", "modified_by"];
            const insertVals = [cid, masterCode, masterName, description, "Active", actorName, actorName];
            for (const col of def.extraCols) {
                if (col === "unit_symbol") {
                    const sym = cleanStr(body?.unit_symbol, 20);
                    if (!sym) return deny(res, 400, "UNIT SYMBOL IS REQUIRED FOR QUANTITY UNIT MASTER");
                    insertCols.push(col);
                    insertVals.push(sym);
                } else if (body?.[col] !== undefined && body?.[col] !== "") {
                    insertCols.push(col);
                    insertVals.push(["capacity_tons", "length_ft"].includes(col) ? cleanNum(body[col], null) : (col === "credit_days_default" ? cleanInt(body[col], 0) : nullableStr(body[col], 80)));
                }
            }
            const placeholders = insertVals.map((_, idx) => `$${idx + 1}`).join(",");
            const r = await pool.query(
                `INSERT INTO ${def.table} (${insertCols.join(", ")}) VALUES (${placeholders}) RETURNING *`,
                insertVals
            );
            return sendJson(res, 201, { success: true, record: r.rows[0] });
        }
    }

    if (itemMatch && (req.method === "PATCH" || req.method === "PUT")) {
        const key = itemMatch[1];
        const id = Number(itemMatch[2]);
        const def = MASTER_REGISTRY[key];
        if (!def) return deny(res, 404, "UNKNOWN ENQUIRY MASTER");
        if (!await canDo("OPS_ENQUIRY", "EDIT") && !user.is_super_admin) {
            return deny(res, 403, "MASTER UPDATE ACCESS DENIED");
        }
        const body = await readBody(req);
        const status = body?.status !== undefined ? cleanStr(body.status, 20) : undefined;
        if (status !== undefined && status !== "Active" && status !== "Inactive") {
            return deny(res, 400, "STATUS MUST BE Active OR Inactive");
        }
        const masterName = body?.master_name !== undefined ? cleanStr(body.master_name, 160).replace(/\s+/g, " ") : undefined;
        const description = body?.description !== undefined ? nullableStr(body.description, 1000) : undefined;
        if (masterName) {
            const dup = await pool.query(
                `SELECT ${def.pk} AS id FROM ${def.table}
                 WHERE (company_id IS NULL OR company_id = $1)
                   AND LOWER(master_name) = LOWER($2)
                   AND ${def.pk} <> $3 LIMIT 1`,
                [cid, masterName, id]
            );
            if (dup.rowCount) {
                return deny(res, 409, `DUPLICATE ${def.label.toUpperCase()} NAME ALREADY EXISTS`);
            }
        }

        const setClauses = [
            "master_name = COALESCE($3, master_name)",
            "description = COALESCE($4, description)",
            "status = COALESCE($5, status)",
            "modified_by = $6",
            "modified_at = NOW()"
        ];
        const updateVals = [id, cid, masterName || null, description === undefined ? null : description, status || null, actorName];
        for (const col of def.extraCols) {
            if (body?.[col] !== undefined) {
                const v = ["capacity_tons", "length_ft"].includes(col)
                    ? cleanNum(body[col], null)
                    : (col === "credit_days_default" ? cleanInt(body[col], 0) : nullableStr(body[col], 80));
                if (col === "unit_symbol" && !v) return deny(res, 400, "UNIT SYMBOL CANNOT BE EMPTY");
                updateVals.push(v);
                setClauses.push(`${col} = $${updateVals.length}`);
            }
        }

        const r = await pool.query(
            `UPDATE ${def.table}
             SET ${setClauses.join(",\n                 ")}
             WHERE ${def.pk} = $1 AND company_id = $2
             RETURNING *`,
            updateVals
        );
        if (!r.rowCount) return deny(res, 404, "COMPANY MASTER RECORD NOT FOUND (SYSTEM DEFAULTS ARE READ-ONLY)");
        return sendJson(res, 200, { success: true, record: r.rows[0] });
    }

    return false;
}

module.exports = {
    MASTER_REGISTRY,
    ensureSchema,
    assertMasterReference,
    syncEnquiryRelations,
    hydrateEnquiryRelations,
    handleMasterRequest
};
