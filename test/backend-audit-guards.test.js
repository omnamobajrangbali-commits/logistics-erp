"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { getReadiness, legacyRuleReviewError } = require("../backend-audit-guards");

test("mock pool never reports ready, even if SELECT 1 succeeds", async () => {
  let calls = 0;
  const mockPool = { query: async () => { calls++; return { rows: [] }; } };
  const check = await getReadiness({ pool: mockPool, mockPool, hasDatabaseConfig: true, schemaState: "ready" });
  assert.equal(check.status, 503);
  assert.equal(check.body.ready, false);
  assert.equal(calls, 0);
});

test("missing configuration never reports ready", async () => {
  const check = await getReadiness({ hasDatabaseConfig: false, schemaState: "pending" });
  assert.equal(check.status, 503);
  assert.equal(check.body.schemaReady, false);
});

test("real database health also reports startup schema state", async () => {
  const pool = { query: async sql => assert.equal(sql, "SELECT 1") };
  const ready = await getReadiness({ pool, mockPool: {}, hasDatabaseConfig: true, schemaState: "ready" });
  assert.deepEqual(ready, { status: 200, body: { ready: true, schemaReady: true, schemaState: "ready" } });
  const degraded = await getReadiness({ pool, mockPool: {}, hasDatabaseConfig: true, schemaState: "degraded" });
  assert.equal(degraded.body.ready, true);
  assert.equal(degraded.body.schemaReady, false);
});

test("database failure returns sanitized 503", async () => {
  const pool = { query: async () => { throw new Error("internal connection details"); } };
  const result = await getReadiness({ pool, mockPool: {}, hasDatabaseConfig: true, schemaState: "ready" });
  assert.equal(result.status, 503);
  assert.equal(result.body.ready, false);
  assert.equal(result.body.schemaReady, false);
  assert.equal(JSON.stringify(result).includes("internal connection"), false);
});

test("partial legacy GST edit cannot invent a statutory date or applicability", () => {
  const error = legacyRuleReviewError({ effective_from: null, rule_category: "EINVOICE" }, { rule_name: "Updated" });
  assert.match(error, /effective from/);
  assert.match(error, /e-invoice applicability/);
  assert.match(legacyRuleReviewError({ effective_from: null, rule_category: "EINVOICE" }, { effective_from: "2026-02-30", einvoice_applicable: "NO" }), /effective from/);
});

test("complete reviewed legacy GST values and a zero threshold are accepted", () => {
  const existing = { effective_from: null, rule_category: "EWAY_BILL" };
  const patch = { effective_from: "2026-12-01", eway_applicable: "YES", eway_threshold_amount: 0, eway_supply_type: "OUTWARD", eway_sub_supply_type: "SUPPLY", eway_doc_type: "TAX_INVOICE" };
  assert.equal(legacyRuleReviewError(existing, patch), null);
  assert.match(legacyRuleReviewError(existing, { ...patch, eway_threshold_amount: "" }), /threshold/);
});

test("a reviewed existing rule retains normal partial PATCH behavior", () => {
  assert.equal(legacyRuleReviewError({ effective_from: "2026-12-01" }, { rule_name: "Edited" }), null);
});
