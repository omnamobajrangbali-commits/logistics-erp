"use strict";

// A mock database can successfully answer SELECT 1; never advertise it as live.
async function getReadiness({ pool, mockPool, hasDatabaseConfig, schemaState }) {
  const state = schemaState === "ready" ? "ready" : schemaState === "degraded" ? "degraded" : "pending";
  const result = { ready: false, schemaReady: state === "ready", schemaState: state };
  if (!hasDatabaseConfig || !pool || pool === mockPool) return { status: 503, body: { ...result, schemaReady: false } };
  try {
    await pool.query("SELECT 1");
    return { status: 200, body: { ...result, ready: true } };
  } catch {
    return { status: 503, body: { ...result, schemaReady: false } };
  }
}

function isIsoDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

// Legacy rows contain descriptions, not verified structured statutory values.
// Do not let a partial edit silently replace missing values with current defaults.
function legacyRuleReviewError(existing, patch) {
  if (existing.effective_from != null) return null;
  const category = String(patch.rule_category ?? existing.rule_category ?? "").toUpperCase();
  const missing = [];
  if (!["EINVOICE", "EWAY_BILL", "BOTH"].includes(category)) missing.push("rule category");
  if (!isIsoDate(patch.effective_from)) missing.push("effective from");
  const required = (key, label) => {
    if (typeof patch[key] !== "string" || !patch[key].trim()) missing.push(label);
  };
  if (category === "EINVOICE" || category === "BOTH") {
    const status = String(patch.einvoice_applicable ?? "").toUpperCase();
    if (!["YES", "NO", "EXEMPT"].includes(status)) missing.push("e-invoice applicability");
    if (status === "YES") {
      required("einvoice_supply_type", "e-invoice supply type");
      required("einvoice_doc_type", "e-invoice document type");
    }
  }
  if (category === "EWAY_BILL" || category === "BOTH") {
    const status = String(patch.eway_applicable ?? "").toUpperCase();
    if (!["YES", "NO", "EXEMPT"].includes(status)) missing.push("e-way bill applicability");
    if (status === "YES") {
      const threshold = patch.eway_threshold_amount;
      if (threshold == null || String(threshold).trim() === "" || !Number.isFinite(Number(threshold)) || Number(threshold) < 0) missing.push("e-way bill threshold");
      required("eway_supply_type", "e-way bill supply type");
      required("eway_sub_supply_type", "e-way bill sub-supply type");
      required("eway_doc_type", "e-way bill document type");
    }
  }
  return missing.length ? "LEGACY GST RULE REQUIRES REVIEW: " + missing.join(", ") : null;
}

module.exports = { getReadiness, legacyRuleReviewError };
