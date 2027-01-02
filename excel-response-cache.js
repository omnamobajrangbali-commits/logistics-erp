"use strict";

const entries = new Map();
const DEFAULT_TTL_MS = 60 * 1000;
const MAX_ENTRIES = 48;

function get(key) {
  const k = String(key);
  const entry = entries.get(k);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    entries.delete(k);
    return null;
  }
  return entry.buffer;
}

function set(key, buffer, ttlMs = DEFAULT_TTL_MS) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  const k = String(key);
  if (entries.size >= MAX_ENTRIES && !entries.has(k)) {
    const first = entries.keys().next().value;
    if (first !== undefined) entries.delete(first);
  }
  entries.set(k, { buffer, expiresAt: Date.now() + Math.max(1000, Number(ttlMs) || DEFAULT_TTL_MS) });
  return buffer;
}

function send(res, buffer, filename) {
  const safeName = String(filename || "RAJA_ERP_Export.xlsx").replace(/["\r\n]/g, "");
  res.writeHead(200, {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${safeName}"`,
    "Content-Length": buffer.length,
    "Cache-Control": "private, max-age=60"
  });
  return res.end(buffer);
}

function invalidatePrefix(prefix) {
  const p = String(prefix || "");
  if (!p) return 0;
  let removed = 0;
  for (const k of entries.keys()) {
    if (k.startsWith(p)) {
      entries.delete(k);
      removed++;
    }
  }
  return removed;
}

function clear() {
  entries.clear();
}

module.exports = { get, set, send, invalidatePrefix, clear };
