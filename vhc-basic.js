"use strict";
(() => {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const GOODS_CLASSES_FALLBACK = [
    { key: "GENERAL", label: "General Cargo / Normal Goods", desc: "Cement, steel, construction & trading cargo — standard body & compliance." },
    { key: "SPECIAL", label: "Special Handling Goods", desc: "Food, dairy, pharma, cold-chain, fragile — law-guided modified/insulated body & extra compliance." },
    { key: "HAZARDOUS", label: "Hazardous / Dangerous Goods (Sensitive)", desc: "Flammable, toxic, corrosive, explosive — CMVR Rule 129–137 / PESO safety body & strict licenses." }
  ];

  const SPECIAL_RULES_FALLBACK = [];
  const HAZMAT_RULES_FALLBACK = [];

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  function fmtDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return "";
    const [y, m, d] = String(iso).split("-");
    const mi = Number(m) - 1;
    return mi >= 0 && mi <= 11 ? `${d}/${MONTHS[mi]}/${y}` : iso;
  }

  function fmtMoney(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "—";
    return "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function uidGen(prefix) {
    return prefix + "_" + Math.random().toString(36).slice(2, 8);
  }

  function normalizeTier(raw) {
    const s = String(raw || "").trim().toUpperCase();
    if (s === "HAZARDOUS" || s.includes("HAZARD") || s.includes("DANGEROUS") || s.includes("DEDICATED")) return "HAZARDOUS";
    if (s === "SPECIAL" || s.includes("SPECIAL HANDLING")) return "SPECIAL";
    return "GENERAL";
  }

  function tierLabel(raw) {
    const t = normalizeTier(raw);
    if (t === "HAZARDOUS") return "Hazardous / Dangerous";
    if (t === "SPECIAL") return "Special Handling";
    return "General Cargo";
  }

  function tierBadgeHtml(raw) {
    const t = normalizeTier(raw);
    const cls = t === "HAZARDOUS" ? "is-hazardous" : t === "SPECIAL" ? "is-special" : "is-general";
    return `<span class="vx-tier-badge ${cls}">${esc(tierLabel(t))}</span>`;
  }

  function computeCompaniesActRate(method, cost, residual, usefulLife) {
    const c = Number(cost);
    const r = Number(residual ?? 0);
    const n = Number(usefulLife);
    if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(n) || n <= 0) return null;
    const safeR = Math.max(0, Math.min(r, c));
    if (String(method || "SLM").toUpperCase() === "WDV") {
      if (safeR <= 0) return Number((100 / n).toFixed(2));
      const rate = (1 - Math.pow(safeR / c, 1 / n)) * 100;
      return Number(Math.max(0, Math.min(100, rate)).toFixed(2));
    }
    const slmRate = (((c - safeR) / c) / n) * 100;
    return Number(Math.max(0, Math.min(100, slmRate)).toFixed(2));
  }

  function isLeapYear(y) {
    return (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
  }

  function getFyInfo(putToUseIso) {
    if (!putToUseIso || !/^\d{4}-\d{2}-\d{2}$/.test(String(putToUseIso))) return null;
    const [yStr, mStr, dStr] = String(putToUseIso).split("-");
    const y = Number(yStr), m = Number(mStr), d = Number(dStr);
    const startUtc = Date.UTC(y, m - 1, d);
    const fyStartYr = m >= 4 ? y : y - 1;
    const fyEndYr = fyStartYr + 1;
    const fyEndUtc = Date.UTC(fyEndYr, 2, 31); // 31-Mar inclusive
    const daysInFy = isLeapYear(fyEndYr) ? 366 : 365;
    const daysRemaining = Math.max(1, Math.min(daysInFy, Math.floor((fyEndUtc - startUtc) / 86400000) + 1));
    const fyLabel = `FY ${String(fyStartYr).slice(-2)}-${String(fyEndYr).slice(-2)}`;
    return {
      fyStartYr, fyEndYr, fyLabel,
      daysRemaining, daysInFy,
      isHalfYearIT: daysRemaining < 180
    };
  }

  function buildDepSchedule(method, cost, residual, usefulLife, ratePct, putToUseIso = "") {
    const c = Number(cost);
    const n = Math.ceil(Number(usefulLife));
    const rate = Number(ratePct);
    if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(n) || n < 1 || !Number.isFinite(rate) || rate <= 0) return [];
    const safeR = Math.max(0, Math.min(Number(residual ?? 0), c));
    const fyInfo = getFyInfo(putToUseIso);
    const rows = [];
    let wdv = c;
    const maxYears = Math.min(n + (fyInfo && fyInfo.daysRemaining < fyInfo.daysInFy ? 1 : 0), 22);
    const isWdv = String(method || "SLM").toUpperCase() === "WDV";
    for (let yr = 1; yr <= maxYears; yr++) {
      if (wdv <= safeR + 0.005) break;
      const opening = wdv;
      let days = 365;
      let fyLabel = `Yr ${yr}`;
      let factor = 1;
      if (fyInfo) {
        const sYr = fyInfo.fyStartYr + (yr - 1);
        const eYr = sYr + 1;
        fyLabel = `FY ${String(sYr).slice(-2)}-${String(eYr).slice(-2)}`;
        const fullDays = isLeapYear(eYr) ? 366 : 365;
        if (yr === 1) {
          days = fyInfo.daysRemaining;
          factor = days / fyInfo.daysInFy;
        } else {
          days = fullDays;
          factor = 1;
        }
      }
      let dep = (isWdv ? (opening * rate) / 100 : (c * rate) / 100) * factor;
      if (opening - dep < safeR || yr === maxYears) dep = Math.max(0, opening - safeR);
      const closing = Math.max(safeR, opening - dep);
      const months = yr === 1 && fyInfo ? Math.max(1, (days / (fyInfo.daysInFy / 12))) : 12;
      rows.push({ year: yr, fyLabel, days, opening, annual: dep, monthly: dep / months, closing });
      wdv = closing;
    }
    return rows;
  }

  function mergeDepSchedules(schedList) {
    const valid = schedList.filter(s => Array.isArray(s) && s.length > 0);
    if (!valid.length) return [];
    const maxLen = Math.max(...valid.map(s => s.length));
    const merged = [];
    for (let i = 0; i < maxLen; i++) {
      let opening = 0, annual = 0, monthly = 0, closing = 0, days = 0;
      let fyLabel = `Yr ${i + 1}`;
      for (const s of valid) {
        const r = s[i];
        if (r) {
          opening += r.opening;
          annual += r.annual;
          monthly += r.monthly;
          closing += r.closing;
          if (r.days > days) days = r.days;
          if (r.fyLabel && fyLabel.startsWith("Yr ")) fyLabel = r.fyLabel;
        } else if (s.length) {
          const last = s[s.length - 1];
          opening += last.closing;
          closing += last.closing;
        }
      }
      merged.push({ year: i + 1, fyLabel, days: days || 365, opening, annual, monthly, closing });
    }
    return merged;
  }

  function computeLoanEmi(principal, annualRatePct, tenureMonths) {
    const P = Number(principal);
    const n = Math.floor(Number(tenureMonths));
    const annual = Number(annualRatePct || 0);
    if (!Number.isFinite(P) || P <= 0 || !Number.isFinite(n) || n <= 0) return null;
    const r = annual / 12 / 100;
    const emi = r > 0 ? (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : P / n;
    const totalPayable = emi * n;
    const totalInterest = Math.max(0, totalPayable - P);
    return { emi, totalInterest, totalPayable };
  }

  function getExpiryBadgeHtml(validUptoIso) {
    if (!validUptoIso || !/^\d{4}-\d{2}-\d{2}$/.test(String(validUptoIso))) return "";
    const [y, m, d] = String(validUptoIso).split("-").map(Number);
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const targetUtc = Date.UTC(y, m - 1, d);
    const diffDays = Math.round((targetUtc - todayUtc) / 86400000);
    if (diffDays < 0) return `<span class="vx-exp-badge is-bad">EXPIRED (${Math.abs(diffDays)}d)</span>`;
    if (diffDays <= 30) return `<span class="vx-exp-badge is-soon">EXPIRING (${diffDays}d)</span>`;
    return `<span class="vx-exp-badge is-ok">ACTIVE (${diffDays}d)</span>`;
  }

  function debounce(fn, ms = 120) {
    let t = null;
    return function debounced(...args) {
      if (t) clearTimeout(t);
      t = setTimeout(() => { t = null; fn.apply(this, args); }, ms);
    };
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read selected file."));
      reader.readAsDataURL(file);
    });
  }

  async function downloadAuthedFile(url, fallbackName, cidFn) {
    const fetchFn = window.erpPreviewDemo?.fetch || window.fetch;
    const headers = {};
    const cidVal = typeof cidFn === "function" ? String(cidFn() || "") : "";
    if (/^\d+$/.test(cidVal) && Number(cidVal) > 0) headers["x-company-id"] = cidVal;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 40000) : null;
    let resp;
    try {
      resp = await fetchFn(url, {
        credentials: "same-origin",
        headers,
        cache: "no-store",
        ...(controller ? { signal: controller.signal } : {})
      });
    } catch (err) {
      if (err?.name === "AbortError") {
        throw new Error("Download timed out after 40s. Server may be busy — please try again.");
      }
      throw new Error(err?.message || "Network error during download.");
    } finally {
      if (timer) clearTimeout(timer);
    }
    const ct = (resp.headers.get("content-type") || "").toLowerCase();
    if (!resp.ok) {
      let msg = `Download failed (HTTP ${resp.status}).`;
      if (ct.includes("application/json")) {
        try { const j = await resp.json(); msg = j?.error || j?.message || msg; } catch {}
      } else {
        try {
          const txt = await resp.text();
          if (txt && !/^\s*<!doctype|^\s*<html/i.test(txt)) msg = `${txt.slice(0, 180)} (HTTP ${resp.status})`;
        } catch {}
      }
      throw new Error(msg);
    }
    if (/\.xlsx$/i.test(fallbackName || "") && (ct.includes("application/json") || ct.includes("text/html"))) {
      let msg = `Server returned ${ct.includes("application/json") ? "JSON" : "HTML"} instead of an Excel file.`;
      if (ct.includes("application/json")) {
        try { const j = await resp.json(); msg = j?.error || j?.message || msg; } catch {}
      }
      throw new Error(msg);
    }
    const blob = await resp.blob();
    if (!blob || blob.size === 0) {
      throw new Error("Downloaded file is empty. Please try again.");
    }
    const disp = resp.headers.get("Content-Disposition") || "";
    const match = disp.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : (fallbackName || "download");
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(objUrl); }, 1500);
  }

  function bindBanner(uid) {
    const b = document.getElementById(`${uid}_banner`);
    const t = document.getElementById(`${uid}_bannerText`);
    const x = document.getElementById(`${uid}_bannerX`);
    if (x) x.onclick = () => { b.hidden = true; };
    return {
      show(msg, kind = "info") {
        b.className = `vx-banner is-${kind}`;
        t.textContent = msg;
        b.hidden = false;
        if (kind === "error" || kind === "success") {
          try { b.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch {}
        }
      },
      clear() { b.hidden = true; }
    };
  }

  function createConfirmModal(root, uid) {
    const bg = document.createElement("div");
    bg.className = "vx-modal-bg";
    bg.hidden = true;
    bg.innerHTML = `
      <div class="vx-modal" role="dialog" aria-modal="true" aria-labelledby="${uid}_modalTitle">
        <h4 id="${uid}_modalTitle">Confirm Action</h4>
        <p id="${uid}_modalMsg"></p>
        <div class="vx-modal-btns">
          <button type="button" class="vx-btn" id="${uid}_modalCancel">Cancel</button>
          <button type="button" class="vx-btn is-danger-solid" id="${uid}_modalOk">Delete</button>
        </div>
      </div>`;
    root.appendChild(bg);
    const titleEl = bg.querySelector(`#${uid}_modalTitle`);
    const msgEl = bg.querySelector(`#${uid}_modalMsg`);
    const okBtn = bg.querySelector(`#${uid}_modalOk`);
    const cancelBtn = bg.querySelector(`#${uid}_modalCancel`);
    let resolver = null;
    const close = val => {
      bg.hidden = true;
      if (resolver) { const fn = resolver; resolver = null; fn(val); }
    };
    cancelBtn.onclick = () => close(false);
    okBtn.onclick = () => close(true);
    bg.addEventListener("click", e => { if (e.target === bg) close(false); });
    return (title, msg, okLabel = "Delete") => {
      titleEl.textContent = title;
      msgEl.textContent = msg;
      okBtn.textContent = okLabel;
      bg.hidden = false;
      return new Promise(res => { resolver = res; });
    };
  }

  function createReportModal(root, uid) {
    const bg = document.createElement("div");
    bg.className = "vx-modal-bg";
    bg.hidden = true;
    bg.innerHTML = `
      <div class="vx-modal" style="max-width:580px;" role="dialog" aria-modal="true" aria-labelledby="${uid}_repTitle">
        <h4 id="${uid}_repTitle">Excel Import Summary</h4>
        <div id="${uid}_repMeta" style="font-size:11.5px;color:#334155;margin:6px 0 8px;line-height:1.45;" hidden></div>
        <div class="vx-report-stats" id="${uid}_repStats"></div>
        <div id="${uid}_repMismatches" class="vx-report-errs" style="background:#fff7ed;border-color:#fdba74;color:#9a3412;" hidden></div>
        <div id="${uid}_repCodes" class="vx-report-errs" style="background:#eff6ff;border-color:#93c5fd;color:#1e40af;" hidden></div>
        <div id="${uid}_repRestore" class="vx-report-errs" style="background:#fefce8;border-color:#fde047;color:#854d0e;" hidden></div>
        <div class="vx-report-errs" id="${uid}_repErrs" hidden></div>
        <div class="vx-modal-btns">
          <button type="button" class="vx-btn is-primary" id="${uid}_repClose">Done</button>
        </div>
      </div>`;
    root.appendChild(bg);
    bg.querySelector(`#${uid}_repClose`).onclick = () => { bg.hidden = true; };
    bg.addEventListener("click", e => { if (e.target === bg) bg.hidden = true; });
    return (res, opts = {}) => {
      const r = res || {};
      const status = Number(r.httpStatus || r.status || 0);
      const isFailure = r.success === false || (status >= 400);
      const titleEl = bg.querySelector(`#${uid}_repTitle`);
      if (isFailure) {
        titleEl.textContent = r.errorCode === "TEMPLATE_MODULE_MISMATCH"
          ? "Wrong Excel Template Uploaded"
          : (r.errorCode === "HEADER_MISMATCH"
            ? "Excel Header Mismatch"
            : (status === 422 ? "Excel Import Failed (All Rows Rejected)" : "Excel Import Error"));
      } else if (r.partial || Number(r.skipped || 0) > 0) {
        titleEl.textContent = "Excel Import Summary (With Warnings)";
      } else {
        titleEl.textContent = "Excel Import Summary";
      }

      const metaBox = bg.querySelector(`#${uid}_repMeta`);
      const metaParts = [];
      if (status >= 400) metaParts.push(`<b>HTTP ${esc(status)}</b>`);
      if (r.expectedModule) metaParts.push(`Expected: <b>${esc(String(r.expectedModule).toUpperCase())}</b>`);
      if (r.detectedModule) metaParts.push(`Detected: <b>${esc(String(r.detectedModule).toUpperCase())}</b>`);
      if (r.metaModule && r.metaModule !== r.detectedModule) metaParts.push(`Meta Tag: <b>${esc(String(r.metaModule).toUpperCase())}</b>`);
      if (Number.isFinite(Number(r.durationMs))) {
        const sub = [];
        if (Number.isFinite(Number(r.parseMs))) sub.push(`parse ${Math.round(Number(r.parseMs))}ms`);
        if (Number.isFinite(Number(r.dbMs))) sub.push(`db ${Math.round(Number(r.dbMs))}ms`);
        metaParts.push(`Time: <b>${Math.round(Number(r.durationMs))}ms</b>${sub.length ? ` (${sub.join(", ")})` : ""}`);
      }
      if (isFailure && r.message) {
        metaBox.hidden = false;
        metaBox.innerHTML = `<div style="color:#b91c1c;font-weight:700;margin-bottom:4px;">${esc(r.message)}</div>${metaParts.length ? `<div>${metaParts.join(" · ")}</div>` : ""}`;
      } else if (metaParts.length) {
        metaBox.hidden = false;
        metaBox.innerHTML = metaParts.join(" · ");
      } else {
        metaBox.hidden = true;
        metaBox.innerHTML = "";
      }

      const statsBox = bg.querySelector(`#${uid}_repStats`);
      const hasCounts = r.imported != null || r.updated != null || r.skipped != null;
      if (hasCounts) {
        statsBox.hidden = false;
        const restoredHtml = Number(r.restored || 0) > 0
          ? `<div class="vx-report-stat"><strong style="color:#0f766e;">${Number(r.restored || 0)}</strong><small>Restored</small></div>`
          : "";
        statsBox.innerHTML = `
          <div class="vx-report-stat"><strong style="color:#15803d;">${Number(r.imported || 0)}</strong><small>Created</small></div>
          <div class="vx-report-stat"><strong style="color:#1d4ed8;">${Number(r.updated || 0)}</strong><small>Updated</small></div>
          ${restoredHtml}
          <div class="vx-report-stat"><strong style="color:${(r.skipped || 0) > 0 ? "#dc2626" : "#475569"};">${Number(r.skipped || 0)}</strong><small>Skipped</small></div>`;
      } else {
        statsBox.hidden = true;
        statsBox.innerHTML = "";
      }

      const mmBox = bg.querySelector(`#${uid}_repMismatches`);
      const mismatches = Array.isArray(r.mismatches) ? r.mismatches : [];
      if (mismatches.length) {
        mmBox.hidden = false;
        mmBox.innerHTML = `<b>Header Mismatches (${mismatches.length}):</b>` + mismatches.slice(0, 40).map(m => {
          if (typeof m === "string") return `<div>${esc(m)}</div>`;
          return `<div><b>Col ${esc(m.column ?? m.col ?? "?")}:</b> expected "${esc(m.expected ?? "")}", found "${esc(m.found ?? m.actual ?? "")}"</div>`;
        }).join("");
      } else {
        mmBox.hidden = true;
        mmBox.innerHTML = "";
      }

      const codeBox = bg.querySelector(`#${uid}_repCodes`);
      const codeAssignments = Array.isArray(r.codeAssignments) ? r.codeAssignments : [];
      if (codeAssignments.length) {
        codeBox.hidden = false;
        codeBox.innerHTML = `<b>Vehicle IDs Re-Assigned (${codeAssignments.length}):</b><div style="font-size:10.5px;margin-bottom:3px;">Requested codes did not match an active record (e.g. previously soft-deleted), so new active IDs were assigned:</div>` +
          codeAssignments.slice(0, 30).map(c => `<div><b>Row ${esc(c.row ?? "?")}:</b> ${esc(c.requestedCode ?? c.requested ?? "")} &rarr; <b>${esc(c.assignedCode ?? c.assigned ?? "")}</b>${c.reason ? ` (${esc(c.reason)})` : ""}</div>`).join("");
      } else {
        codeBox.hidden = true;
        codeBox.innerHTML = "";
      }

      const restoreBox = bg.querySelector(`#${uid}_repRestore`);
      const inactiveCodes = Array.isArray(r.inactiveMatchCodes) ? r.inactiveMatchCodes : [];
      if (inactiveCodes.length && typeof opts.onRestoreDeleted === "function") {
        restoreBox.hidden = false;
        const sampleTxt = inactiveCodes.length <= 5
          ? inactiveCodes.join(", ")
          : `${inactiveCodes[0]} … ${inactiveCodes[inactiveCodes.length - 1]}`;
        restoreBox.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span><b>${inactiveCodes.length} deleted vehicle(s) found</b> (${esc(sampleTxt)}). Restore them to link this Excel sheet cleanly.</span>
          <button type="button" class="vx-btn is-sm is-primary" id="${uid}_repRestoreBtn">Restore Deleted (${inactiveCodes.length})</button>
        </div>`;
        const rBtn = restoreBox.querySelector(`#${uid}_repRestoreBtn`);
        rBtn.onclick = async () => {
          rBtn.disabled = true;
          rBtn.textContent = "Restoring...";
          try {
            const resp = await opts.onRestoreDeleted(inactiveCodes);
            restoreBox.innerHTML = `<b style="color:#15803d;">${esc(resp?.message || `Restored ${inactiveCodes.length} vehicle(s). Click Upload Excel again.`)}</b>`;
          } catch (rErr) {
            rBtn.disabled = false;
            rBtn.textContent = `Restore Deleted (${inactiveCodes.length})`;
            const errNote = document.createElement("div");
            errNote.style.cssText = "color:#b91c1c;font-weight:700;margin-top:4px;";
            errNote.textContent = rErr?.message || "Restore failed.";
            restoreBox.appendChild(errNote);
          }
        };
      } else {
        restoreBox.hidden = true;
        restoreBox.innerHTML = "";
      }

      const errBox = bg.querySelector(`#${uid}_repErrs`);
      const errs = Array.isArray(r.errors) ? r.errors : [];
      if (errs.length) {
        errBox.hidden = false;
        errBox.innerHTML = `<b>Row Errors (${errs.length}):</b>` + errs.slice(0, 60).map(e => {
          const ref = e.vehicleRef || e.vehicle_code || e.ref;
          return `<div><b>Row ${esc(e.row ?? "?")}${ref ? ` (${esc(ref)})` : ""}:</b> ${esc(e.message || e.error || String(e))}</div>`;
        }).join("");
      } else {
        errBox.hidden = true;
        errBox.innerHTML = "";
      }
      bg.hidden = false;
    };
  }

  function tcodeSwitcherHtml(activeCode) {
    const items = [
      { code: "VHC-01", lbl: "01", title: "VHC-01 Vehicle Master (Master)" },
      { code: "VHC-02", lbl: "02", title: "VHC-02 Vehicle Compliance (Operation)" },
      { code: "VHC-03", lbl: "03", title: "VHC-03 Vehicle Maintenance (Operation)" },
      { code: "VHC-04", lbl: "04", title: "VHC-04 Vehicle Accounting (Finance)" },
      { code: "VHC-REG", lbl: "REG", title: "VHC-REG Vehicle Register (Master)" }
    ];
    return `
      <div class="vx-tcode-nav" role="navigation" aria-label="Vehicle T-Codes">
        ${items.map(it => `<button type="button" class="vx-tcode-btn ${it.code === activeCode ? "is-active" : ""}" data-nav-tcode="${it.code}" title="${it.title}">${it.lbl}</button>`).join("")}
        <button type="button" class="vx-tcode-btn" data-nav-tcode="GL-01" title="Open Finance → Chart of Accounts (GL-01)" style="background:#eef2ff;color:#3730a3;border-color:#c7d2fe;font-weight:800;">COA</button>
      </div>`;
  }

  function bindTcodeSwitcher(root) {
    root.querySelectorAll("[data-nav-tcode]").forEach(btn => {
      btn.onclick = () => {
        const code = btn.dataset.navTcode;
        const fns = window.erpForms || {};
        if (code === "VHC-01" && fns.openVehicleMaster) fns.openVehicleMaster();
        else if (code === "VHC-02" && fns.openVehicleCompliance) fns.openVehicleCompliance();
        else if (code === "VHC-03" && fns.openVehicleMaintenance) fns.openVehicleMaintenance();
        else if (code === "VHC-04" && fns.openVehicleAccounting) fns.openVehicleAccounting();
        else if (code === "VHC-REG" && fns.openVehicleRegister) fns.openVehicleRegister();
        else if (code === "GL-01" && fns.openGlMaster) fns.openGlMaster();
      };
    });
  }

  function excelBarHtml(uid, moduleKey, label) {
    return `
      <div class="vx-xls-bar" id="${uid}_xlsBar_${moduleKey}">
        <div class="vx-xls-left">
          <span class="vx-xls-lock" title="Row 3 column headers are worksheet-protected & SHA-256 verified on upload">LOCKED HEADERS</span>
          <span style="font-size:11px;font-weight:700;color:#334155;">${esc(label)}</span>
        </div>
        <div class="vx-actions">
          <button type="button" class="vx-btn is-sm is-xls" data-xls-tpl="${moduleKey}">↓ Download Template (.xlsx)</button>
          <button type="button" class="vx-btn is-sm is-xls-up" data-xls-up="${moduleKey}">↑ Upload Excel (.xlsx)</button>
          <button type="button" class="vx-btn is-sm" data-xls-exp="${moduleKey}">↓ Export Data (.xlsx)</button>
          <input type="file" id="${uid}_xlsFile_${moduleKey}" name="excel_upload_${moduleKey}" autocomplete="off" accept=".xlsx" hidden>
        </div>
      </div>`;
  }

  function bindExcelBar({ root, uid, api, cidFn, banner, showReport, onImported }) {
    root.querySelectorAll("[data-xls-tpl]").forEach(btn => {
      btn.onclick = async () => {
        const mod = btn.dataset.xlsTpl;
        const origLabel = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Downloading...";
        banner.show(`Generating ${mod.toUpperCase()} Excel template...`, "info");
        try {
          await downloadAuthedFile(`/api/vhc-basic/excel/template/${mod}`, `${mod}_template.xlsx`, cidFn);
          banner.show(`Downloaded secured ${mod.toUpperCase()} Excel template. Do not edit Row 3 headers.`, "success");
        } catch (err) {
          banner.show(err.message || "Template download failed.", "error");
        } finally {
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      };
    });
    root.querySelectorAll("[data-xls-exp]").forEach(btn => {
      btn.onclick = async () => {
        const mod = btn.dataset.xlsExp;
        const origLabel = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Exporting...";
        banner.show(`Preparing ${mod.toUpperCase()} Excel export...`, "info");
        try {
          await downloadAuthedFile(`/api/vhc-basic/excel/export/${mod}`, `${mod}_export.xlsx`, cidFn);
          banner.show(`Exported ${mod.toUpperCase()} Excel workbook.`, "success");
        } catch (err) {
          banner.show(err.message || "Excel export failed.", "error");
        } finally {
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      };
    });
    root.querySelectorAll("[data-xls-up]").forEach(btn => {
      btn.onclick = () => {
        const mod = btn.dataset.xlsUp;
        const inp = document.getElementById(`${uid}_xlsFile_${mod}`);
        if (inp) { inp.value = ""; inp.click(); }
      };
    });
    root.querySelectorAll("input[id^='" + uid + "_xlsFile_']").forEach(inp => {
      inp.addEventListener("change", async () => {
        const file = inp.files?.[0];
        if (!file) return;
        const mod = inp.id.replace(`${uid}_xlsFile_`, "");
        if (!/\.xlsx$/i.test(file.name)) {
          inp.value = "";
          return banner.show("Please upload a valid .xlsx Excel workbook downloaded from the template button.", "error");
        }
        const upBtns = Array.from(root.querySelectorAll("[data-xls-up]"));
        const origLabels = upBtns.map(b => b.textContent);
        upBtns.forEach(b => { b.disabled = true; b.textContent = "Uploading..."; });
        try {
          banner.show(`Reading ${file.name}...`, "info");
          const data_base64 = await fileToBase64(file);
          banner.show(`Uploading & validating ${file.name} (${mod.toUpperCase()})...`, "info");
          const res = await api(`/api/vhc-basic/excel/import/${mod}`, {
            file_name: file.name,
            data_base64
          }, "POST");
          const tMsg = Number.isFinite(Number(res?.durationMs)) ? ` (${Math.round(Number(res.durationMs))}ms)` : "";
          const onRestoreDeleted = async codes => {
            const resp = await api("/api/vhc-basic/restore-codes", { codes }, "POST");
            if (onImported) { try { await onImported(resp); } catch {} }
            banner.show(resp?.message || `Restored ${resp?.restoredCount || codes.length} vehicle(s).`, "success");
            return resp;
          };
          showReport({ ...(res || {}), httpStatus: 200 }, { onRestoreDeleted });
          if (onImported) {
            banner.show(`Syncing register & active form...`, "info");
            try { await onImported(res); } catch {}
          }
          banner.show((res?.message || "Excel import completed.") + tMsg, (res?.skipped || 0) > 0 ? "info" : "success");
        } catch (err) {
          const payload = (err && err.payload && typeof err.payload === "object") ? err.payload : {};
          const httpStatus = Number(err?.status || payload.httpStatus || 0);
          const msg = payload.message || err?.message || "Excel import failed.";
          const modHint = (payload.expectedModule || payload.detectedModule)
            ? ` [Expected: ${String(payload.expectedModule || mod).toUpperCase()}, Detected: ${String(payload.detectedModule || "unknown").toUpperCase()}]`
            : "";
          banner.show(`${httpStatus ? `HTTP ${httpStatus}: ` : ""}${msg}${modHint}`, "error");
          const onRestoreDeleted = async codes => {
            const resp = await api("/api/vhc-basic/restore-codes", { codes }, "POST");
            if (onImported) { try { await onImported(resp); } catch {} }
            banner.show(resp?.message || `Restored ${resp?.restoredCount || codes.length} vehicle(s).`, "success");
            return resp;
          };
          showReport({
            ...payload,
            success: false,
            httpStatus: httpStatus || undefined,
            message: msg,
            expectedModule: payload.expectedModule || mod
          }, { onRestoreDeleted });
        } finally {
          inp.value = "";
          upBtns.forEach((b, i) => { b.disabled = false; b.textContent = origLabels[i] || "↑ Upload Excel (.xlsx)"; });
        }
      });
    });
  }

  /* =========================================================
     Reusable Inline Attachment Manager
     ========================================================= */
  function attachSlotHtml(uid, sectionKey, label = "+ Attach") {
    return `
      <div class="vx-att-wrap" data-att-slot="${esc(sectionKey)}">
        <button type="button" class="vx-att-btn" data-att-pick="${esc(sectionKey)}">${esc(label)}</button>
        <input type="file" id="${uid}_attf_${esc(sectionKey)}" name="att_${esc(sectionKey)}" autocomplete="off" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.txt" hidden>
        <div class="vx-att-list" data-att-list="${esc(sectionKey)}" style="display:inline-flex;gap:4px;flex-wrap:wrap;"></div>
      </div>`;
  }

  function makeAttachmentController({ root, uid, formCode, api, cidFn, banner, confirmModal, getVehicleId }) {
    let items = [];
    let pendingQueue = [];

    function renderAll() {
      root.querySelectorAll("[data-att-list]").forEach(el => {
        const key = el.dataset.attList;
        const savedList = items.filter(a => a.section_key === key);
        const queuedList = pendingQueue.filter(q => q.section_key === key);
        const savedHtml = savedList.map(a => `
          <span class="vx-att-chip" title="${esc(a.file_name)} (${fmtBytes(a.file_size)})">
            <button type="button" class="vx-att-open" data-att-dl="${esc(a.attachment_id)}" data-att-name="${esc(a.file_name)}">${esc(a.file_name)}</button>
            <small>${fmtBytes(a.file_size)}</small>
            <button type="button" class="vx-att-del" data-att-del="${esc(a.attachment_id)}" data-att-name="${esc(a.file_name)}" aria-label="Remove attachment">&times;</button>
          </span>`).join("");
        const queuedHtml = queuedList.map(q => `
          <span class="vx-att-chip is-pending" title="Queued — will auto-upload on Save (${fmtBytes(q.file_size)})">
            <span class="vx-att-pending-tag">PENDING</span>
            <span class="vx-att-pending-name">${esc(q.file_name)}</span>
            <small>${fmtBytes(q.file_size)}</small>
            <button type="button" class="vx-att-del" data-att-qdel="${esc(q.localId)}" aria-label="Remove queued file">&times;</button>
          </span>`).join("");
        el.innerHTML = savedHtml + queuedHtml;
      });
      bindChipEvents();
    }

    function bindChipEvents() {
      root.querySelectorAll("[data-att-dl]").forEach(btn => {
        btn.onclick = async () => {
          try {
            await downloadAuthedFile(`/api/vhc-basic/attachments/file/${btn.dataset.attDl}`, btn.dataset.attName, cidFn);
          } catch (err) {
            banner.show(err.message || "Could not open attachment.", "error");
          }
        };
      });
      root.querySelectorAll("[data-att-del]").forEach(btn => {
        btn.onclick = async () => {
          const ok = await confirmModal("Delete Attachment", `Delete file "${btn.dataset.attName}"?`, "Delete");
          if (!ok) return;
          try {
            await api(`/api/vhc-basic/attachments/file/${btn.dataset.attDel}`, undefined, "DELETE");
            items = items.filter(x => String(x.attachment_id) !== String(btn.dataset.attDel));
            renderAll();
            banner.show(`Deleted ${btn.dataset.attName}.`, "success");
          } catch (err) {
            banner.show(err.message || "Could not delete attachment.", "error");
          }
        };
      });
      root.querySelectorAll("[data-att-qdel]").forEach(btn => {
        btn.onclick = () => {
          pendingQueue = pendingQueue.filter(q => q.localId !== btn.dataset.attQdel);
          renderAll();
        };
      });
    }

    function bindPickers() {
      root.querySelectorAll("[data-att-pick]").forEach(btn => {
        if (btn.dataset.attBound) return;
        btn.dataset.attBound = "1";
        btn.onclick = () => {
          const key = btn.dataset.attPick;
          const inp = document.getElementById(`${uid}_attf_${key}`);
          if (inp) { inp.value = ""; inp.click(); }
        };
      });
      root.querySelectorAll("input[id^='" + uid + "_attf_']").forEach(inp => {
        if (inp.dataset.attBound) return;
        inp.dataset.attBound = "1";
        inp.addEventListener("change", async () => {
          const file = inp.files?.[0];
          if (!file) return;
          if (file.size > 5 * 1024 * 1024) {
            return banner.show("File too large. Maximum size is 5 MB.", "error");
          }
          const section_key = inp.id.replace(`${uid}_attf_`, "");
          const vid = getVehicleId();
          try {
            const data_base64 = await fileToBase64(file);
            if (!vid) {
              pendingQueue.push({
                localId: uidGen("qatt"),
                section_key,
                file_name: file.name,
                mime_type: file.type || "",
                file_size: file.size,
                data_base64
              });
              renderAll();
              banner.show(`Queued "${file.name}" (PENDING) — it will auto-upload as soon as you save/select the vehicle.`, "info");
              return;
            }
            const res = await api(`/api/vhc-basic/attachments/${vid}`, {
              form_code: formCode,
              section_key,
              file_name: file.name,
              mime_type: file.type || "",
              data_base64
            }, "POST");
            if (res?.attachment) {
              items.unshift(res.attachment);
              renderAll();
              banner.show(res.message || `Attached ${file.name}.`, "success");
            }
          } catch (err) {
            banner.show(err.message || "Upload failed.", "error");
          }
        });
      });
    }

    async function flushPending(vehicleId) {
      if (!vehicleId || !pendingQueue.length) return { uploaded: 0, failed: 0 };
      const toUpload = [...pendingQueue];
      pendingQueue = [];
      let uploaded = 0;
      let failed = 0;
      const keep = [];
      for (const q of toUpload) {
        try {
          const res = await api(`/api/vhc-basic/attachments/${vehicleId}`, {
            form_code: formCode,
            section_key: q.section_key,
            file_name: q.file_name,
            mime_type: q.mime_type,
            data_base64: q.data_base64
          }, "POST");
          if (res?.attachment) {
            items.unshift(res.attachment);
            uploaded++;
          } else {
            keep.push(q);
            failed++;
          }
        } catch {
          keep.push(q);
          failed++;
        }
      }
      if (keep.length) pendingQueue = [...keep, ...pendingQueue];
      renderAll();
      return { uploaded, failed };
    }

    async function loadForVehicle(vehicleId) {
      if (!vehicleId) { items = []; renderAll(); return; }
      try {
        const res = await api(`/api/vhc-basic/attachments/${vehicleId}?form_code=${encodeURIComponent(formCode)}`);
        items = res?.attachments || [];
        renderAll();
      } catch {
        items = [];
        renderAll();
      }
    }

    return {
      bindPickers,
      renderAll,
      loadForVehicle,
      flushPending,
      getPendingCount: () => pendingQueue.length,
      clear() { items = []; pendingQueue = []; renderAll(); }
    };
  }

  /* =========================================================
     Upgraded Searchable + Addable Combo Box (Zero <select>!)
     Keyboard nav: ArrowUp / ArrowDown / Enter / Escape + Clear
     ========================================================= */
  const COA_COMBO_TYPES = new Set(["ASSET_GL", "EXPENSE_GL", "LIABILITY_GL", "INCOME_GL"]);

  function findCoaOptionByCode(options, type, codePrefix) {
    if (!options || !type || !codePrefix) return "";
    const list = options[type] || [];
    const hit = list.find(o => {
      const val = String(o?.option_value || "");
      return val === codePrefix || val.startsWith(`${codePrefix} ·`) || val.startsWith(`${codePrefix} `);
    });
    return hit ? hit.option_value : "";
  }

  function openCoaWindow() {
    if (window.erpForms?.openGlMaster) window.erpForms.openGlMaster();
  }

  function makeComboController({ root, api, getOptions, setOptions, banner, getParentFor }) {
    function closeAll() {
      root.querySelectorAll(".vx-combo-menu").forEach(m => { m.hidden = true; });
    }
    function render(input, menu, type) {
      const q = input.value.trim();
      const ql = q.toLowerCase();
      const isCoaType = COA_COMBO_TYPES.has(type);
      const allOpts = getOptions()[type] || [];
      let entries = allOpts.map(o => ({ value: o.option_value, fromCoa: Boolean(o.from_coa) }));
      if (type === "MODEL" && getParentFor) {
        const p = (getParentFor("MODEL") || "").trim().toLowerCase();
        if (p) {
          const matched = allOpts.filter(o => !o.parent_value || o.parent_value.toLowerCase() === p).map(o => ({ value: o.option_value, fromCoa: false }));
          const others = allOpts.filter(o => o.parent_value && o.parent_value.toLowerCase() !== p).map(o => ({ value: o.option_value, fromCoa: false }));
          entries = [...matched, ...others];
        }
      }
      const filtered = ql ? entries.filter(e => e.value.toLowerCase().includes(ql)) : entries;
      const exists = ql && entries.some(e => e.value.toLowerCase() === ql);
      let html = filtered.slice(0, 80)
        .map(e => `<button type="button" class="vx-combo-opt" data-pick="${esc(e.value)}"><span>${esc(e.value)}</span>${e.fromCoa ? `<small style="background:#dcfce7;color:#166534;padding:1px 5px;border-radius:3px;font-weight:700;font-size:9px;">COA</small>` : ""}</button>`)
        .join("");
      if (isCoaType) {
        html += `<button type="button" class="vx-combo-opt is-add" data-open-coa="1"><span>&#65291; Create / Manage in Chart of Accounts (GL-01)</span><small>Finance</small></button>`;
      } else if (q && !exists) {
        html += `<button type="button" class="vx-combo-opt is-add" data-add="${esc(q)}"><span>+ Add "${esc(q)}"</span><small>Save</small></button>`;
      }
      if (!html) html = `<div style="padding:6px 9px;font-size:11px;color:#64748b;">Type a value to search or add new</div>`;
      menu.innerHTML = html;
      menu.hidden = false;
      menu.dataset.kbIdx = "-1";

      menu.querySelectorAll("[data-pick]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          input.value = btn.dataset.pick;
          input.dispatchEvent(new Event("change", { bubbles: true }));
          menu.hidden = true;
        });
      });
      menu.querySelectorAll("[data-open-coa]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          menu.hidden = true;
          openCoaWindow();
        });
      });
      menu.querySelectorAll("[data-add]").forEach(btn => {
        btn.addEventListener("mousedown", async e => {
          e.preventDefault();
          const newVal = btn.dataset.add;
          input.value = newVal;
          input.dispatchEvent(new Event("change", { bubbles: true }));
          menu.hidden = true;
          try {
            const parent_value = getParentFor ? (getParentFor(type) || null) : null;
            const res = await api("/api/vhc-basic/options", {
              option_type: type,
              option_value: newVal,
              parent_value
            }, "POST");
            if (res?.options) setOptions(res.options);
            banner.show(`Added "${newVal}" to ${type.replace(/_/g, " ")} list.`, "success");
          } catch (err) {
            banner.show(err.message || "Could not add dropdown option.", "error");
          }
        });
      });
    }

    function bindInput(input) {
      const type = input.dataset.comboType;
      const menu = input.parentElement.querySelector(".vx-combo-menu");
      const clr = input.parentElement.querySelector(".vx-combo-clr");
      if (!type || !menu || input.dataset.comboBound) return;
      input.dataset.comboBound = "1";
      input.addEventListener("focus", () => { closeAll(); render(input, menu, type); });
      input.addEventListener("input", () => render(input, menu, type));
      input.addEventListener("blur", () => { setTimeout(() => { menu.hidden = true; }, 170); });
      input.addEventListener("keydown", e => {
        if (menu.hidden && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          render(input, menu, type);
          return;
        }
        const opts = Array.from(menu.querySelectorAll("button.vx-combo-opt"));
        if (!opts.length) return;
        let idx = Number(menu.dataset.kbIdx || -1);
        if (e.key === "ArrowDown") {
          e.preventDefault();
          idx = (idx + 1) % opts.length;
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          idx = idx <= 0 ? opts.length - 1 : idx - 1;
        } else if (e.key === "Enter" && idx >= 0 && !menu.hidden) {
          e.preventDefault();
          opts[idx].dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
          return;
        } else if (e.key === "Escape") {
          menu.hidden = true;
          return;
        } else {
          return;
        }
        menu.dataset.kbIdx = String(idx);
        opts.forEach((o, i) => o.classList.toggle("is-kb", i === idx));
        opts[idx].scrollIntoView({ block: "nearest" });
      });
      if (clr) {
        clr.addEventListener("mousedown", e => {
          e.preventDefault();
          input.value = "";
          input.dispatchEvent(new Event("change", { bubbles: true }));
          input.focus();
        });
      }
    }

    return {
      bindAll() { root.querySelectorAll("input[data-combo-type]").forEach(bindInput); },
      closeAll
    };
  }

  function comboCell(id, name, type, value, placeholder = "Search or type to add...") {
    return `
      <div class="vx-combo">
        <input type="text" id="${esc(id)}" name="${esc(name)}" class="vx-cell-input"
               data-combo-type="${esc(type)}" autocomplete="off"
               value="${esc(value || "")}" placeholder="${esc(placeholder)}">
        <button type="button" class="vx-combo-clr" tabindex="-1" aria-label="Clear">&times;</button>
        <span class="vx-combo-caret" aria-hidden="true">&#9662;</span>
        <div class="vx-combo-menu" hidden></div>
      </div>`;
  }

  function ynCell(idPrefix, currentVal, onChangeAttr, showNa = false) {
    const isYes = currentVal === true || currentVal === "YES";
    const isNo = currentVal === false || currentVal === "NO";
    return `
      <div class="vx-yn" role="group" id="${esc(idPrefix)}_grp">
        <button type="button" class="vx-yn-btn is-yes ${isYes ? "is-on" : ""}" ${onChangeAttr}="YES">YES</button>
        <button type="button" class="vx-yn-btn is-no ${isNo ? "is-on" : ""}" ${onChangeAttr}="NO">NO</button>
        ${showNa ? `<button type="button" class="vx-yn-btn is-na ${(!isYes && !isNo) ? "is-on" : ""}" ${onChangeAttr}="">—</button>` : ""}
      </div>`;
  }

  function makeVehiclePicker({ uid, getVehicles, onSelect, summaryEl }) {
    const input = document.getElementById(`${uid}_vsearch`);
    const menu = document.getElementById(`${uid}_vmenu`);
    if (!input || !menu) return { setSelected() {} };

    function renderMenu(q) {
      const ql = String(q || "").trim().toLowerCase();
      const all = getVehicles() || [];
      const matches = ql
        ? all.filter(v => [
            v.vehicle_code, v.engine_no, v.chassis_no, v.manufacturer, v.variant_model,
            v.reg_no, v.vehicle_class, v.fuel_type, v.emission_norm, v.manufacturing_year, v.goods_tier
          ].some(val => String(val || "").toLowerCase().includes(ql)))
        : all;
      if (!matches.length) {
        menu.innerHTML = `<div style="padding:8px 10px;font-size:11.5px;color:#64748b;">No matching vehicles found.</div>`;
      } else {
        menu.innerHTML = matches.slice(0, 60).map(v => `
          <button type="button" class="vx-picker-item" data-vid="${esc(v.vehicle_id)}">
            <span><b>${esc(v.vehicle_code)}</b> · ${esc(v.manufacturer || "")} ${esc(v.variant_model || "")} ${v.reg_no ? "· " + esc(v.reg_no) : ""}</span>
            <span style="display:inline-flex;align-items:center;gap:6px;">${tierBadgeHtml(v.goods_tier)} <span class="vx-mono" style="font-size:10px;color:#475569;">${esc(v.engine_no)}</span></span>
          </button>`).join("");
      }
      menu.hidden = false;
      menu.querySelectorAll("[data-vid]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          const v = all.find(x => String(x.vehicle_id) === String(btn.dataset.vid));
          if (v) {
            menu.hidden = true;
            setSelected(v);
            onSelect(v);
          }
        });
      });
    }

    function setSelected(v, tierOverride) {
      if (!v) {
        input.value = "";
        if (summaryEl) summaryEl.hidden = true;
        return;
      }
      input.value = `${v.vehicle_code} — ${v.manufacturer || ""} ${v.variant_model || ""} (${v.engine_no})`;
      if (summaryEl) {
        const tier = tierOverride || v.goods_tier || "GENERAL";
        summaryEl.hidden = false;
        summaryEl.innerHTML = `
          <span>ID: <b>${esc(v.vehicle_code)}</b></span>
          <span>Own: <b>${v.is_owned ? "YES" : "NO"}</b></span>
          <span>Engine: <b>${esc(v.engine_no)}</b></span>
          <span>Chassis: <b>${esc(v.chassis_no)}</b></span>
          ${v.manufacturer ? `<span>Make: <b>${esc(v.manufacturer)}</b></span>` : ""}
          ${v.variant_model ? `<span>Model: <b>${esc(v.variant_model)}</b></span>` : ""}
          ${v.reg_no ? `<span>Reg No: <b>${esc(v.reg_no)}</b></span>` : ""}
          <span>Goods Tier: ${tierBadgeHtml(tier)}</span>`;
      }
    }

    input.addEventListener("focus", () => renderMenu(input.value.includes("—") ? "" : input.value));
    input.addEventListener("input", () => renderMenu(input.value));
    input.addEventListener("blur", () => { setTimeout(() => { menu.hidden = true; }, 170); });
    return { setSelected };
  }

  /* =========================================================
     VHC-01 · VEHICLE PHYSICAL FORM (Basic + Body + Law Matrix + Attachments + Excel)
     ========================================================= */
  window.erpVehiclePhysicalForm = function erpVehiclePhysicalForm(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    const cidFn = opts.cid;
    if (!host || !api) return;

    const uid = uidGen("vhc01");
    let state = {
      tab: "basic",
      vehicles: [],
      options: {},
      meta: {
        goodsClasses: GOODS_CLASSES_FALLBACK,
        specialHandlingTypes: [],
        specialHandlingRules: SPECIAL_RULES_FALLBACK,
        hazmatTypes: [],
        hazmatRules: HAZMAT_RULES_FALLBACK
      },
      editingId: null,
      editingCode: "",
      isOwned: true,
      gpsInstalled: null,
      bodyVehicleId: null,
      bodyGoodsTier: "GENERAL",
      bodySpecialTypes: [],
      bodyHazmatTypes: []
    };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code">VHC-01</span>
            <h2>Vehicle Master</h2>
            <span class="vx-id-chip" id="${uid}_idChip">AUTO</span>
          </div>
          <div class="vx-actions">
            ${tcodeSwitcherHtml("VHC-01")}
            <button type="button" class="vx-btn" id="${uid}_newBtn">+ New</button>
            <button type="button" class="vx-btn erp-refresh-circle-btn" id="${uid}_refreshBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden>
          <span id="${uid}_bannerText"></span>
          <button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button>
        </div>

        <div class="vx-sheet-tabs" role="tablist">
          <button type="button" class="vx-sheet-tab is-active" data-tab="basic">01 · BASIC DETAILS</button>
          <button type="button" class="vx-sheet-tab" data-tab="body">02 · BODY DETAILS</button>
          <button type="button" class="vx-sheet-tab" data-tab="register">REGISTER (<span id="${uid}_regCount">0</span>)</button>
        </div>

        <!-- TAB 1: BASIC DETAILS -->
        <div id="${uid}_paneBasic">
          ${excelBarHtml(uid, "basic", "VHC-01 Basic Details Bulk Excel")}
          <form id="${uid}_basicForm" autocomplete="off" novalidate style="margin-top:8px;">
            <div class="vx-sheet-wrap">
              <table class="vx-excel-table">
                <thead><tr><th style="width:42px;text-align:center;">#</th><th style="width:270px;">Field</th><th>Entry</th></tr></thead>
                <tbody>
                  <tr class="vx-sec-row is-green"><td colspan="3">01 · VEHICLE IDENTITY &amp; OWNERSHIP</td></tr>
                  <tr>
                    <td class="vx-sn">ID</td>
                    <td class="vx-lbl">Vehicle ID (Auto)</td>
                    <td><input type="text" id="${uid}_vehicleCode" name="vehicle_code" class="vx-cell-input" readonly value="AUTO" autocomplete="off"></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">Q</td>
                    <td class="vx-lbl">Kya yeh vehicle humara hai? <span class="vx-req">*</span></td>
                    <td>${ynCell(`${uid}_own`, true, "data-own")}</td>
                  </tr>

                  <tr class="vx-sec-row"><td colspan="3">02 · TECHNICAL &amp; CHASSIS DETAILS (ALL DROPDOWNS SEARCHABLE &amp; ADDABLE)</td></tr>
                  <tr><td class="vx-sn">01</td><td class="vx-lbl">Engine Number <span class="vx-req">*</span></td><td><input type="text" id="${uid}_engineNo" name="engine_no" class="vx-cell-input vx-upper" placeholder="Enter engine number" autocomplete="off"></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">02</td><td class="vx-lbl">Chassis Number <span class="vx-req">*</span></td><td><input type="text" id="${uid}_chassisNo" name="chassis_no" class="vx-cell-input vx-upper" placeholder="Enter chassis number" autocomplete="off"></td></tr>
                  <tr><td class="vx-sn">03</td><td class="vx-lbl">Manufacturing Year (YYYY)</td><td><input type="number" id="${uid}_mfgYear" name="manufacturing_year" class="vx-cell-input vx-mono" min="1950" max="2035" placeholder="e.g. 2025" autocomplete="off"></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">04</td><td class="vx-lbl">Manufacturing Company</td><td>${comboCell(`${uid}_manufacturer`, "manufacturer", "MANUFACTURER", "", "Search or add manufacturer...")}</td></tr>
                  <tr><td class="vx-sn">05</td><td class="vx-lbl">Variant / Model</td><td>${comboCell(`${uid}_model`, "variant_model", "MODEL", "", "Search or add model...")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">06</td><td class="vx-lbl">Axle</td><td><input type="number" id="${uid}_axles" name="axles" class="vx-cell-input vx-mono" min="1" max="20" placeholder="e.g. 3" autocomplete="off"></td></tr>
                  <tr><td class="vx-sn">07</td><td class="vx-lbl">No. of Wheels</td><td><input type="number" id="${uid}_wheels" name="num_wheels" class="vx-cell-input vx-mono" min="2" max="60" placeholder="e.g. 12" autocomplete="off"></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">08</td><td class="vx-lbl">No. of Tyres</td><td><input type="number" id="${uid}_tyres" name="num_tyres" class="vx-cell-input vx-mono" min="2" max="80" placeholder="e.g. 12" autocomplete="off"></td></tr>
                  <tr><td class="vx-sn">09</td><td class="vx-lbl">Vehicle Class / Category</td><td>${comboCell(`${uid}_vclass`, "vehicle_class", "VEHICLE_CLASS", "", "LMV / MGV / HGV / LGV")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">10</td><td class="vx-lbl">Fuel Type</td><td>${comboCell(`${uid}_fuel`, "fuel_type", "FUEL_TYPE", "", "Diesel / CNG / Electric...")}</td></tr>
                  <tr><td class="vx-sn">11</td><td class="vx-lbl">Emission Norm</td><td>${comboCell(`${uid}_emission`, "emission_norm", "EMISSION_NORM", "", "BS III / BS IV / BS VI")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">12</td><td class="vx-lbl">GPS Installed?</td><td>${ynCell(`${uid}_gps`, null, "data-gps", true)}</td></tr>
                </tbody>

                <tbody id="${uid}_ownNoteBody">
                  <tr>
                    <td colspan="3" class="vx-info-strip">
                      Note: Purchase Quotation, Invoice, Dealer/Supplier, Loan &amp; Depreciation details live in <strong>VHC-04 · Vehicle Accounting Form</strong>.
                    </td>
                  </tr>
                </tbody>

                <tbody id="${uid}_agrBody" hidden>
                  <tr class="vx-sec-row is-amber"><td colspan="3">03 · ATTACHED / HIRED AGREEMENT DETAILS &amp; FINANCE COA LINKS (FOR NON-OWNED VEHICLE)</td></tr>
                  <tr><td class="vx-sn">13</td><td class="vx-lbl">Agreement Type</td><td>${comboCell(`${uid}_agrType`, "agreement_type", "AGREEMENT_TYPE", "", "Attachment / Fleet Hire / Trip-Based")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">14</td><td class="vx-lbl">Agreement No.</td><td><input type="text" id="${uid}_agrNo" name="agreement_no" class="vx-cell-input vx-mono" placeholder="Enter agreement number" autocomplete="off"></td></tr>
                  <tr>
                    <td class="vx-sn">15</td><td class="vx-lbl">Agreement Date</td>
                    <td><input type="date" id="${uid}_agrDate" name="agreement_date" class="vx-cell-input" autocomplete="off"><span class="vx-date-hint" id="${uid}_agrDateHint"></span></td>
                  </tr>
                  <tr class="vx-row-zebra">
                    <td class="vx-sn">16</td><td class="vx-lbl">Hire Expense GL (COA)</td>
                    <td>${comboCell(`${uid}_hireGl`, "hire_expense_gl_code", "EXPENSE_GL", "", "e.g. 5100-001 · Lorry Hire / Attached Vehicle Expense")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">17</td><td class="vx-lbl">Vendor Payable GL (COA)</td>
                    <td>${comboCell(`${uid}_vendorGl`, "vendor_payable_gl_code", "LIABILITY_GL", "", "e.g. 2100-001 · Vendor / Truck Owner Payable")}</td>
                  </tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">A1</td><td class="vx-lbl">Agreement Copy Attachment</td><td>${attachSlotHtml(uid, "basic_agreement", "+ Upload Agreement")}</td></tr>
                </tbody>

                <tbody>
                  <tr class="vx-sec-row is-slate"><td colspan="3">04 · BASIC ATTACHMENTS (PDF / IMAGE · MAX 5 MB)</td></tr>
                  <tr><td class="vx-sn">A2</td><td class="vx-lbl">Chassis / Engine Plate Photo</td><td>${attachSlotHtml(uid, "basic_plate", "+ Upload Plate Photo")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">A3</td><td class="vx-lbl">GPS Install Certificate</td><td>${attachSlotHtml(uid, "basic_gps", "+ Upload GPS Cert")}</td></tr>
                </tbody>
              </table>
            </div>
            <div class="vx-foot">
              <small>After saving Basic Details, switch to <strong>02 · BODY DETAILS</strong> to set Goods Tier &amp; law-guided specs.</small>
              <div class="vx-actions">
                <button type="button" class="vx-btn" id="${uid}_basicResetBtn">Clear</button>
                <button type="submit" class="vx-btn is-primary" id="${uid}_basicSaveBtn">Save Basic Details</button>
              </div>
            </div>
          </form>
        </div>

        <!-- TAB 2: BODY DETAILS -->
        <div id="${uid}_paneBody" hidden>
          ${excelBarHtml(uid, "body", "VHC-01 Body Details & Goods Tier Excel")}
          <div class="vx-picker" style="margin-top:8px;">
            <div class="vx-picker-row">
              <label for="${uid}_vsearch">Select Vehicle</label>
              <div class="vx-picker-search-wrap">
                <input type="text" id="${uid}_vsearch" name="body_vehicle_search" class="vx-picker-input" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No, Reg No or Make...">
                <div class="vx-picker-menu" id="${uid}_vmenu" hidden></div>
              </div>
            </div>
            <div class="vx-summary-strip" id="${uid}_vsummary" hidden></div>
          </div>

          <form id="${uid}_bodyForm" autocomplete="off" novalidate style="margin-top:8px;">
            <div class="vx-sheet-wrap">
              <table class="vx-excel-table">
                <thead><tr><th style="width:42px;text-align:center;">#</th><th style="width:270px;">Body Field</th><th>Entry</th></tr></thead>
                <tbody>
                  <tr class="vx-sec-row is-green"><td colspan="3">01 · GOODS CARRYING CLASSIFICATION (DRIVES LAW-BASED BODY &amp; VHC-02 COMPLIANCE)</td></tr>
                  <tr>
                    <td class="vx-sn">01</td>
                    <td class="vx-lbl">Goods Classification <span class="vx-req">*</span></td>
                    <td><div class="vx-tier-grid" id="${uid}_tierGrid"></div></td>
                  </tr>
                </tbody>

                <!-- DYNAMIC: SPECIAL HANDLING -->
                <tbody id="${uid}_specialBody" hidden>
                  <tr class="vx-sec-row is-amber"><td colspan="3">SPECIAL HANDLING GOODS — LAW-GUIDED BODY MODIFICATION &amp; HYGIENE</td></tr>
                  <tr class="vx-row-special">
                    <td class="vx-sn">S1</td>
                    <td class="vx-lbl">Special Handling Sub-Type</td>
                    <td><div class="vx-checks" id="${uid}_specialChecks"></div></td>
                  </tr>
                  <tr class="vx-row-special">
                    <td colspan="3" id="${uid}_specialLawCell"></td>
                  </tr>
                  <tr class="vx-row-special">
                    <td class="vx-sn">S2</td>
                    <td class="vx-lbl">Special Body Construction / Modification Notes</td>
                    <td><textarea id="${uid}_specialNotes" name="special_body_notes" class="vx-cell-textarea" autocomplete="off" placeholder="Click 'Apply Law Body Defaults' above or enter custom insulation / lining specs..."></textarea></td>
                  </tr>
                </tbody>

                <!-- DYNAMIC: HAZARDOUS / DANGEROUS GOODS -->
                <tbody id="${uid}_hazmatBody" hidden>
                  <tr class="vx-sec-row is-red"><td colspan="3">HAZARDOUS / DANGEROUS GOODS — CMVR RULE 129–137 / PESO SAFETY BODY</td></tr>
                  <tr class="vx-row-hazmat">
                    <td class="vx-sn">H1</td>
                    <td class="vx-lbl">Dangerous Goods Classes</td>
                    <td><div class="vx-checks" id="${uid}_hazmatChecks"></div></td>
                  </tr>
                  <tr class="vx-row-hazmat">
                    <td colspan="3" id="${uid}_hazmatLawCell"></td>
                  </tr>
                  <tr class="vx-row-hazmat">
                    <td class="vx-sn">H2</td>
                    <td class="vx-lbl">Hazard / UN Class Reference</td>
                    <td><input type="text" id="${uid}_hazardUnRef" name="hazard_un_ref" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Auto-filled from selected class(es) or enter UN No."></td>
                  </tr>
                  <tr class="vx-row-hazmat">
                    <td class="vx-sn">H3</td>
                    <td class="vx-lbl">Special Safety Body Features</td>
                    <td><textarea id="${uid}_safetyFeatures" name="safety_body_features" class="vx-cell-textarea" autocomplete="off" placeholder="Spark arrestor, earthing reel, emergency shut-off valve, Hazchem placard..."></textarea></td>
                  </tr>
                </tbody>

                <tbody>
                  <tr class="vx-sec-row"><td colspan="3">02 · PHYSICAL BODY SPECIFICATIONS (ALL DROPDOWNS SEARCHABLE &amp; ADDABLE)</td></tr>
                  <tr><td class="vx-sn">02</td><td class="vx-lbl">Body Type</td><td>${comboCell(`${uid}_bodyType`, "body_type", "BODY_TYPE", "", "Open, Closed, Reefer, Tanker...")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">03</td><td class="vx-lbl">Body Builder / Fabricator</td><td>${comboCell(`${uid}_bodyBuilder`, "body_builder", "BODY_BUILDER", "", "Search or add fabricator...")}</td></tr>
                  <tr><td class="vx-sn">04</td><td class="vx-lbl">Body Identification No.</td><td><input type="text" id="${uid}_bodyIdent" name="body_ident_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Body serial / certificate ID"></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">05</td><td class="vx-lbl">Body Manufacturing Year</td><td><input type="number" id="${uid}_bodyYear" name="body_mfg_year" class="vx-cell-input vx-mono" min="1950" max="2035" autocomplete="off" placeholder="e.g. 2025"></td></tr>
                  <tr><td class="vx-sn">06</td><td class="vx-lbl">Body Material</td><td>${comboCell(`${uid}_bodyMaterial`, "body_material", "BODY_MATERIAL", "", "MS Steel / SS 304 / PUF Insulated...")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">07</td><td class="vx-lbl">Body Length</td><td><input type="number" id="${uid}_bodyLen" name="body_length" class="vx-cell-input vx-mono" step="0.001" min="0" autocomplete="off" placeholder="0.00"></td></tr>
                  <tr><td class="vx-sn">08</td><td class="vx-lbl">Body Width</td><td><input type="number" id="${uid}_bodyWid" name="body_width" class="vx-cell-input vx-mono" step="0.001" min="0" autocomplete="off" placeholder="0.00"></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">09</td><td class="vx-lbl">Body Height</td><td><input type="number" id="${uid}_bodyHei" name="body_height" class="vx-cell-input vx-mono" step="0.001" min="0" autocomplete="off" placeholder="0.00"></td></tr>
                  <tr><td class="vx-sn">10</td><td class="vx-lbl">Body Capacity</td><td><input type="number" id="${uid}_bodyCap" name="body_capacity" class="vx-cell-input vx-mono" step="0.001" min="0" autocomplete="off" placeholder="0.00"></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">11</td><td class="vx-lbl">Capacity Unit</td><td>${comboCell(`${uid}_capUnit`, "capacity_unit", "CAPACITY_UNIT", "", "CFT / CBM / KL / MT")}</td></tr>
                  <tr>
                    <td class="vx-sn">12</td><td class="vx-lbl">Body Asset GL (COA)</td>
                    <td>${comboCell(`${uid}_bodyAssetGl`, "body_asset_gl_code", "ASSET_GL", "", "e.g. 1510-001 · Commercial Vehicles - Heavy")}</td>
                  </tr>

                  <tr class="vx-sec-row is-slate"><td colspan="3">03 · BODY ATTACHMENTS (PDF / IMAGE · MAX 5 MB)</td></tr>
                  <tr><td class="vx-sn">B1</td><td class="vx-lbl">Body Certificate / Form 22A</td><td>${attachSlotHtml(uid, "body_form22a", "+ Upload Form 22A")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">B2</td><td class="vx-lbl">Body Photo / Drawing</td><td>${attachSlotHtml(uid, "body_photo", "+ Upload Body Photo")}</td></tr>
                  <tr><td class="vx-sn">B3</td><td class="vx-lbl">Safety / Hazchem / Hygiene Photo</td><td>${attachSlotHtml(uid, "body_safety", "+ Upload Safety Photo")}</td></tr>
                </tbody>
              </table>
            </div>
            <div class="vx-foot">
              <small>Selected law sub-types automatically trigger mandatory rows &amp; <strong>LAW REQUIRED</strong> tags inside <strong>VHC-02</strong>.</small>
              <div class="vx-actions">
                <button type="submit" class="vx-btn is-primary" id="${uid}_bodySaveBtn">Save Body Details</button>
              </div>
            </div>
          </form>
        </div>

        <!-- TAB 3: REGISTER -->
        <div id="${uid}_paneRegister" hidden>
          <div class="vx-reg-bar">
            <input type="text" id="${uid}_regSearch" name="vehicle_register_search" class="vx-picker-input" style="max-width:360px;" autocomplete="off" placeholder="Filter register by ID, Engine, Chassis, Make, Reg No...">
            <small id="${uid}_regInfo" style="color:#475569;font-weight:600;"></small>
          </div>
          <div class="vx-sheet-wrap vx-reg-scroll">
            <table class="vx-excel-table" id="${uid}_regTable">
              <thead>
                <tr>
                  <th class="bs-check-col"><input type="checkbox" class="bs-check bs-check-all" aria-label="Select all vehicles"></th>
                  <th>Vehicle ID</th><th>Own?</th><th>Engine No</th><th>Chassis No</th>
                  <th>Year</th><th>Make / Model</th><th>Goods Tier</th><th>Body Type</th>
                  <th>Reg No</th><th style="width:165px;">Actions</th>
                </tr>
              </thead>
              <tbody id="${uid}_regBody"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const root = document.getElementById(`${uid}_root`);
    let maintenancePlan = [];
    let maintenanceHistory = [];
    const escText = v => String(v == null ? "" : v).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
    function renderMaintenancePlan() {
      const body=document.getElementById(uid+"_planRows"); if(!body)return;
      body.innerHTML=maintenancePlan.map((r,i)=>"<tr>"+
        "<td><input class='vx-cell-input' data-p='group_code' data-i='"+i+"' value='"+escText(r.group_code||"A · Basic Preventive")+"'></td>"+
        "<td><input class='vx-cell-input' data-p='item_name' data-i='"+i+"' value='"+escText(r.item_name||"")+"'></td>"+
        "<td><select class='vx-cell-input' data-p='applicability' data-i='"+i+"'><option>YES</option><option>NO</option><option>NA</option></select></td>"+
        "<td><select class='vx-cell-input' data-p='frequency_type' data-i='"+i+"'><option value='KM'>KM</option><option value='DAYS'>Days</option><option value='MONTHS'>Months</option></select></td>"+
        "<td><input class='vx-cell-input' type='number' min='0' data-p='interval_value' data-i='"+i+"' value='"+escText(r.interval_value??"")+"'></td>"+
        "<td><input class='vx-cell-input' type='date' data-p='last_service_date' data-i='"+i+"' value='"+escText((r.last_service_date||"").slice(0,10))+"'></td>"+
        "<td><input class='vx-cell-input' type='number' min='0' data-p='last_service_km' data-i='"+i+"' value='"+escText(r.last_service_km??"")+"'></td>"+
        "<td><input class='vx-cell-input' type='date' data-p='next_due_date' data-i='"+i+"' value='"+escText((r.next_due_date||"").slice(0,10))+"'></td>"+
        "<td><input class='vx-cell-input' type='number' min='0' data-p='next_due_km' data-i='"+i+"' value='"+escText(r.next_due_km??"")+"'></td>"+
        "<td><input class='vx-cell-input' list='"+uid+"_glList' data-p='expense_gl_code' data-i='"+i+"' value='"+escText(r.expense_gl_code||"")+"'></td>"+
        "<td><input class='vx-cell-input' list='"+uid+"_ccList' data-p='cost_center' data-i='"+i+"' value='"+escText(r.cost_center||"")+"'></td>"+
        "<td><input class='vx-cell-input' data-p='remarks' data-i='"+i+"' value='"+escText(r.remarks||"")+"'></td>"+
        "<td><button type='button' class='vx-btn' data-del-plan='"+i+"'>×</button></td></tr>").join("");
      body.querySelectorAll("[data-p]").forEach(el=>{const r=maintenancePlan[Number(el.dataset.i)],k=el.dataset.p;if(el.tagName==="SELECT")el.value=r[k]||(k==="applicability"?"YES":"KM");el.addEventListener("input",()=>r[k]=el.value);el.addEventListener("change",()=>r[k]=el.value);});
      body.querySelectorAll("[data-del-plan]").forEach(b=>b.addEventListener("click",()=>{maintenancePlan.splice(Number(b.dataset.delPlan),1);renderMaintenancePlan();}));
    }
    function renderMaintenanceHistory() {
      const body=document.getElementById(uid+"_historyRows"); if(!body)return;
      body.innerHTML=maintenanceHistory.map(r=>"<tr><td>"+escText((r.service_date||"").slice(0,10))+"</td><td>"+escText((r.group_code||"")+" / "+(r.item_name||""))+"</td><td>"+escText(r.odometer_km??"")+"</td><td>"+escText(r.workshop_name||"")+"</td><td>"+escText(r.parts_cost??"")+"</td><td>"+escText(r.labour_cost??"")+"</td><td>"+escText(r.total_cost??"")+"</td><td>"+escText(r.expense_gl_code||"")+"</td><td>"+escText(r.next_due_date||r.next_due_km||"")+"</td></tr>").join("");
    }
    function fillMaintenanceLists() {
      const gl=document.getElementById(uid+"_glList"),cc=document.getElementById(uid+"_ccList");
      if(gl)gl.innerHTML=(options.EXPENSE_GL||[]).map(x=>"<option value='"+escText(x.option_value)+"'>").join("");
      if(cc)cc.innerHTML=(options.COST_CENTER||[]).map(x=>"<option value='"+escText(x.option_value)+"'>").join("");
    }

    const banner = bindBanner(uid);
    const confirmModal = createConfirmModal(root, uid);
    const showReport = createReportModal(root, uid);
    const combo = makeComboController({
      root, api,
      getOptions: () => state.options,
      setOptions: o => { state.options = o; },
      banner,
      getParentFor: type => type === "MODEL" ? document.getElementById(`${uid}_manufacturer`).value : null
    });
    const att = makeAttachmentController({
      root, uid, formCode: "VHC-01", api, cidFn, banner, confirmModal,
      getVehicleId: () => state.tab === "body" ? state.bodyVehicleId : state.editingId
    });
    const regBulk = window.erpBulkSelect?.create({
      unit: "vehicle",
      title: "Delete Selected Vehicles",
      hint: "For bulk delete only (Excel upload uses the Upload Excel button).",
      note: "Selected vehicles will be soft-deleted (deactivated) from the active register.",
      onDelete: async ids => {
        const idSet = new Set(ids.map(String));
        banner.show(`Deleting ${ids.length} vehicle(s)...`, "info");
        try {
          const res = await api("/api/vhc-basic/bulk-delete", { ids }, "POST");
          const msg = res?.message || `Deleted ${res?.deletedCount ?? res?.deleted_count ?? ids.length} vehicle(s).`;
          if (state.editingId && idSet.has(String(state.editingId))) resetBasicForm();
          if (state.bodyVehicleId && idSet.has(String(state.bodyVehicleId))) {
            state.bodyVehicleId = null;
            picker.setSelected(null);
            if (state.tab === "body") att.clear();
          }
          banner.show(msg, "success");
          try { await refresh(); } catch {}
          banner.show(msg, "success");
        } catch (err) {
          banner.show(err.message || "Bulk delete failed.", "error");
          return false;
        }
      }
    });

    bindTcodeSwitcher(root);
    bindExcelBar({ root, uid, api, cidFn, banner, showReport, onImported: () => refresh() });
    if (opts.onClose) document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();

    function switchTab(tab) {
      state.tab = tab;
      root.querySelectorAll(".vx-sheet-tab").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
      document.getElementById(`${uid}_paneBasic`).hidden = tab !== "basic";
      document.getElementById(`${uid}_paneBody`).hidden = tab !== "body";
      document.getElementById(`${uid}_paneRegister`).hidden = tab !== "register";
      if (tab === "register") renderRegister();
      else {
        const vid = tab === "body" ? state.bodyVehicleId : state.editingId;
        att.loadForVehicle(vid);
      }
    }
    root.querySelectorAll(".vx-sheet-tab").forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });

    function updateOwnUI() {
      document.getElementById(`${uid}_own_grp`).querySelectorAll("[data-own]").forEach(btn => {
        btn.classList.toggle("is-on", (btn.dataset.own === "YES") === state.isOwned);
      });
      document.getElementById(`${uid}_ownNoteBody`).hidden = !state.isOwned;
      document.getElementById(`${uid}_agrBody`).hidden = state.isOwned;
      if (!state.isOwned) {
        const hireEl = document.getElementById(`${uid}_hireGl`);
        const vendEl = document.getElementById(`${uid}_vendorGl`);
        if (hireEl && !hireEl.value) hireEl.value = findCoaOptionByCode(state.options, "EXPENSE_GL", "5100-001");
        if (vendEl && !vendEl.value) vendEl.value = findCoaOptionByCode(state.options, "LIABILITY_GL", "2100-001");
      }
    }
    function updateGpsUI() {
      document.getElementById(`${uid}_gps_grp`).querySelectorAll("[data-gps]").forEach(btn => {
        const val = btn.dataset.gps === "YES" ? true : btn.dataset.gps === "NO" ? false : null;
        btn.classList.toggle("is-on", val === state.gpsInstalled);
      });
    }
    root.querySelectorAll("[data-own]").forEach(btn => { btn.onclick = () => { state.isOwned = btn.dataset.own === "YES"; updateOwnUI(); }; });
    root.querySelectorAll("[data-gps]").forEach(btn => {
      btn.onclick = () => { state.gpsInstalled = btn.dataset.gps === "YES" ? true : btn.dataset.gps === "NO" ? false : null; updateGpsUI(); };
    });

    const agrDateEl = document.getElementById(`${uid}_agrDate`);
    agrDateEl.addEventListener("change", () => { document.getElementById(`${uid}_agrDateHint`).textContent = fmtDate(agrDateEl.value); });

    function renderLawPanel(kind) {
      const isHaz = kind === "HAZARDOUS";
      const cell = document.getElementById(isHaz ? `${uid}_hazmatLawCell` : `${uid}_specialLawCell`);
      const rules = isHaz ? (state.meta.hazmatRules || []) : (state.meta.specialHandlingRules || []);
      const selected = isHaz ? state.bodyHazmatTypes : state.bodySpecialTypes;
      const active = rules.filter(r => selected.includes(r.key));
      if (!active.length) {
        cell.innerHTML = `<div class="vx-info-strip ${isHaz ? "is-danger" : "is-warn"}">Select one or more ${isHaz ? "Dangerous Goods classes" : "Special Handling sub-types"} above to automatically view Indian statutory law body requirements &amp; linked VHC-02 compliance items.</div>`;
        return;
      }
      cell.innerHTML = `
        <div class="vx-law-panel ${isHaz ? "is-hazardous" : "is-special"}">
          <div class="vx-law-head">
            <strong>Statutory Law Impact (${active.length} Selected)</strong>
            <button type="button" class="vx-btn is-sm is-primary" id="${uid}_applyLaw_${kind}">Apply Recommended Body Defaults</button>
          </div>
          <div class="vx-law-grid">
            ${active.map(r => `
              <div class="vx-law-card">
                <strong>${esc(r.key)}${r.unClass ? ` (${esc(r.unClass)})` : ""}</strong>
                <span class="vx-law-ref">${esc(r.lawRef)}</span>
                <p><b>Body:</b> ${esc(r.bodyImpact)}</p>
                <p><b>Suggested:</b> ${esc(r.suggestedBodyType)} · ${esc(r.suggestedMaterial)}</p>
              </div>`).join("")}
          </div>
        </div>`;
      const applyBtn = document.getElementById(`${uid}_applyLaw_${kind}`);
      if (applyBtn) {
        applyBtn.onclick = () => {
          const first = active[0];
          const btEl = document.getElementById(`${uid}_bodyType`);
          const bmEl = document.getElementById(`${uid}_bodyMaterial`);
          if (!btEl.value && first.suggestedBodyType) btEl.value = first.suggestedBodyType;
          if (!bmEl.value && first.suggestedMaterial) bmEl.value = first.suggestedMaterial;
          if (isHaz) {
            const unEl = document.getElementById(`${uid}_hazardUnRef`);
            const sfEl = document.getElementById(`${uid}_safetyFeatures`);
            unEl.value = active.map(r => `${r.unClass} (${r.key})`).join("; ").slice(0, 120);
            sfEl.value = active.map(r => `• ${r.key}: ${r.bodyImpact}`).join("\n");
          } else {
            const snEl = document.getElementById(`${uid}_specialNotes`);
            snEl.value = active.map(r => `• ${r.key}: ${r.bodyImpact}`).join("\n");
          }
          banner.show("Applied statutory body defaults based on selected law rules.", "success");
        };
      }
    }

    function renderTierGrid() {
      const classes = state.meta.goodsClasses || GOODS_CLASSES_FALLBACK;
      const grid = document.getElementById(`${uid}_tierGrid`);
      grid.innerHTML = classes.map(g => {
        const cls = g.key === "HAZARDOUS" ? "is-hazardous" : g.key === "SPECIAL" ? "is-special" : "is-general";
        return `
          <button type="button" class="vx-tier-opt ${cls} ${state.bodyGoodsTier === g.key ? "is-on" : ""}" data-tier="${esc(g.key)}">
            <strong>${esc(g.label)}</strong>
            <span>${esc(g.desc || "")}</span>
          </button>`;
      }).join("");
      grid.querySelectorAll("[data-tier]").forEach(btn => {
        btn.onclick = () => { state.bodyGoodsTier = btn.dataset.tier; renderTierGrid(); updateTierSections(); };
      });
    }

    function renderCheckboxes() {
      const sWrap = document.getElementById(`${uid}_specialChecks`);
      const sList = (state.meta.specialHandlingRules || []).map(r => r.key);
      const sFinal = sList.length ? sList : (state.meta.specialHandlingTypes || []);
      sWrap.innerHTML = sFinal.map((lbl, idx) => `
        <label class="vx-check-lbl">
          <input type="checkbox" id="${uid}_sp_${idx}" name="special_handling_${idx}" value="${esc(lbl)}" autocomplete="off" ${state.bodySpecialTypes.includes(lbl) ? "checked" : ""}>
          <span>${esc(lbl)}</span>
        </label>`).join("");
      sWrap.querySelectorAll("input[type='checkbox']").forEach(cb => {
        cb.onchange = () => {
          state.bodySpecialTypes = Array.from(sWrap.querySelectorAll("input:checked")).map(x => x.value);
          renderLawPanel("SPECIAL");
        };
      });

      const hWrap = document.getElementById(`${uid}_hazmatChecks`);
      const hList = (state.meta.hazmatRules || []).map(r => r.key);
      const hFinal = hList.length ? hList : (state.meta.hazmatTypes || []);
      hWrap.innerHTML = hFinal.map((lbl, idx) => `
        <label class="vx-check-lbl">
          <input type="checkbox" id="${uid}_hz_${idx}" name="hazmat_type_${idx}" value="${esc(lbl)}" autocomplete="off" ${state.bodyHazmatTypes.includes(lbl) ? "checked" : ""}>
          <span>${esc(lbl)}</span>
        </label>`).join("");
      hWrap.querySelectorAll("input[type='checkbox']").forEach(cb => {
        cb.onchange = () => {
          state.bodyHazmatTypes = Array.from(hWrap.querySelectorAll("input:checked")).map(x => x.value);
          renderLawPanel("HAZARDOUS");
        };
      });
      renderLawPanel("SPECIAL");
      renderLawPanel("HAZARDOUS");
    }

    function updateTierSections() {
      document.getElementById(`${uid}_specialBody`).hidden = state.bodyGoodsTier !== "SPECIAL";
      document.getElementById(`${uid}_hazmatBody`).hidden = state.bodyGoodsTier !== "HAZARDOUS";
    }

    function resetBasicForm() {
      state.editingId = null;
      state.editingCode = "";
      state.isOwned = true;
      state.gpsInstalled = null;
      document.getElementById(`${uid}_basicForm`).reset();
      document.getElementById(`${uid}_vehicleCode`).value = "AUTO";
      document.getElementById(`${uid}_idChip`).textContent = "AUTO";
      document.getElementById(`${uid}_agrDateHint`).textContent = "";
      document.getElementById(`${uid}_basicSaveBtn`).textContent = "Save Basic Details";
      root.querySelectorAll(".vx-cell-err").forEach(el => el.classList.remove("vx-cell-err"));
      updateOwnUI();
      updateGpsUI();
      att.clear();
    }

    function fillBasicForm(v) {
      state.editingId = v.vehicle_id;
      state.editingCode = v.vehicle_code;
      state.isOwned = Boolean(v.is_owned);
      state.gpsInstalled = (v.gps_installed === true || v.gps_installed === false) ? v.gps_installed : null;
      document.getElementById(`${uid}_vehicleCode`).value = v.vehicle_code;
      document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
      document.getElementById(`${uid}_engineNo`).value = v.engine_no || "";
      document.getElementById(`${uid}_chassisNo`).value = v.chassis_no || "";
      document.getElementById(`${uid}_mfgYear`).value = v.manufacturing_year ?? "";
      document.getElementById(`${uid}_manufacturer`).value = v.manufacturer || "";
      document.getElementById(`${uid}_model`).value = v.variant_model || "";
      document.getElementById(`${uid}_axles`).value = v.axles ?? "";
      document.getElementById(`${uid}_wheels`).value = v.num_wheels ?? "";
      document.getElementById(`${uid}_tyres`).value = v.num_tyres ?? "";
      document.getElementById(`${uid}_vclass`).value = v.vehicle_class || "";
      document.getElementById(`${uid}_fuel`).value = v.fuel_type || "";
      document.getElementById(`${uid}_emission`).value = v.emission_norm || "";
      document.getElementById(`${uid}_agrType`).value = v.agreement_type || "";
      document.getElementById(`${uid}_agrNo`).value = v.agreement_no || "";
      document.getElementById(`${uid}_agrDate`).value = v.agreement_date || "";
      document.getElementById(`${uid}_agrDateHint`).textContent = fmtDate(v.agreement_date);
      document.getElementById(`${uid}_hireGl`).value = v.hire_expense_gl_code || "";
      document.getElementById(`${uid}_vendorGl`).value = v.vendor_payable_gl_code || "";
      document.getElementById(`${uid}_basicSaveBtn`).textContent = `Update ${v.vehicle_code}`;
      root.querySelectorAll(".vx-cell-err").forEach(el => el.classList.remove("vx-cell-err"));
      updateOwnUI();
      updateGpsUI();
      att.loadForVehicle(v.vehicle_id);
    }

    const picker = makeVehiclePicker({
      uid, getVehicles: () => state.vehicles,
      summaryEl: document.getElementById(`${uid}_vsummary`),
      onSelect: v => loadBodyFor(v)
    });

    async function loadBodyFor(v) {
      state.bodyVehicleId = v.vehicle_id;
      document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
      picker.setSelected(v, v.goods_tier);
      try {
        const res = await api(`/api/vhc-basic/body/${v.vehicle_id}`);
        const b = res?.body || {};
        state.bodyGoodsTier = normalizeTier(b.goods_classification);
        state.bodySpecialTypes = Array.isArray(b.special_handling_types) ? [...b.special_handling_types] : [];
        state.bodyHazmatTypes = Array.isArray(b.hazmat_types) ? [...b.hazmat_types] : [];
        document.getElementById(`${uid}_specialNotes`).value = b.special_body_notes || "";
        document.getElementById(`${uid}_hazardUnRef`).value = b.hazard_un_ref || "";
        document.getElementById(`${uid}_safetyFeatures`).value = b.safety_body_features || "";
        document.getElementById(`${uid}_bodyType`).value = b.body_type || "";
        document.getElementById(`${uid}_bodyBuilder`).value = b.body_builder || "";
        document.getElementById(`${uid}_bodyIdent`).value = b.body_ident_no || "";
        document.getElementById(`${uid}_bodyYear`).value = b.body_mfg_year ?? "";
        document.getElementById(`${uid}_bodyMaterial`).value = b.body_material || "";
        document.getElementById(`${uid}_bodyLen`).value = b.body_length ?? "";
        document.getElementById(`${uid}_bodyWid`).value = b.body_width ?? "";
        document.getElementById(`${uid}_bodyHei`).value = b.body_height ?? "";
        document.getElementById(`${uid}_bodyCap`).value = b.body_capacity ?? "";
        document.getElementById(`${uid}_capUnit`).value = b.capacity_unit || "";
        document.getElementById(`${uid}_bodyAssetGl`).value = b.body_asset_gl_code || (v.is_owned ? findCoaOptionByCode(state.options, "ASSET_GL", "1510-001") : "");
        renderTierGrid();
        renderCheckboxes();
        updateTierSections();
        picker.setSelected(v, state.bodyGoodsTier);
        await att.loadForVehicle(v.vehicle_id);

        const [planRes, histRes] = await Promise.all([
          api("/api/vhc-basic/maintenance/"+v.vehicle_id+"/plan"),
          api("/api/vhc-basic/maintenance/"+v.vehicle_id+"/history")
        ]);
        maintenancePlan = planRes?.records || [];
        maintenanceHistory = histRes?.records || [];
        fillMaintenanceLists();
        renderMaintenancePlan();
        renderMaintenanceHistory();
        document.getElementById(uid+"_hGl").value = maintenancePlan.find(x=>x.expense_gl_code)?.expense_gl_code || "";
        document.getElementById(uid+"_hCC").value = document.getElementById(uid+"_costCenter").value || "";

      } catch (err) {
        banner.show(err.message || "Could not load body details.", "error");
      }
    }

    function renderRegister() {
      const q = document.getElementById(`${uid}_regSearch`).value.trim().toLowerCase();
      const filtered = q
        ? state.vehicles.filter(v => [
            v.vehicle_code, v.engine_no, v.chassis_no, v.manufacturer, v.variant_model, v.body_type, v.reg_no, v.goods_tier
          ].some(x => String(x || "").toLowerCase().includes(q)))
        : state.vehicles;
      document.getElementById(`${uid}_regCount`).textContent = String(state.vehicles.length);
      document.getElementById(`${uid}_regInfo`).textContent = `${filtered.length} of ${state.vehicles.length} vehicle(s)`;
      const tb = document.getElementById(`${uid}_regBody`);
      const tbl = document.getElementById(`${uid}_regTable`);
      const sheetWrap = tbl?.closest(".vx-sheet-wrap");
      if (!filtered.length) {
        tb.innerHTML = `<tr><td colspan="11" class="vx-empty">No vehicles saved yet.</td></tr>`;
        regBulk?.bindTable(tbl, { anchorEl: sheetWrap, validIds: [] });
        return;
      }
      tb.innerHTML = filtered.map((v, idx) => `
        <tr class="${idx % 2 === 1 ? "vx-row-zebra" : ""}">
          ${regBulk ? regBulk.rowCell(v.vehicle_id, `Select vehicle ${v.vehicle_code || v.vehicle_id}`) : `<td class="bs-check-col"></td>`}
          <td class="vx-pad vx-mono">${esc(v.vehicle_code)}</td>
          <td class="vx-pad"><span class="vx-badge ${v.is_owned ? "is-yes" : "is-no"}">${v.is_owned ? "YES" : "NO"}</span></td>
          <td class="vx-pad vx-mono">${esc(v.engine_no)}</td>
          <td class="vx-pad vx-mono">${esc(v.chassis_no)}</td>
          <td class="vx-pad vx-mono">${esc(v.manufacturing_year ?? "—")}</td>
          <td class="vx-pad">${esc([v.manufacturer, v.variant_model].filter(Boolean).join(" ") || "—")}</td>
          <td class="vx-pad">${tierBadgeHtml(v.goods_tier)}</td>
          <td class="vx-pad">${esc(v.body_type || "—")}</td>
          <td class="vx-pad vx-mono">${esc(v.reg_no || "—")}</td>
          <td class="vx-pad">
            <button type="button" class="vx-btn is-sm" data-edit="${esc(v.vehicle_id)}">Edit</button>
            <button type="button" class="vx-btn is-sm" data-body="${esc(v.vehicle_id)}">Body</button>
            <button type="button" class="vx-btn is-sm is-danger" data-del="${esc(v.vehicle_id)}">Del</button>
          </td>
        </tr>`).join("");
      regBulk?.bindTable(tbl, { anchorEl: sheetWrap, validIds: filtered.map(v => v.vehicle_id) });
      tb.querySelectorAll("[data-edit]").forEach(b => {
        b.onclick = () => { const v = state.vehicles.find(x => String(x.vehicle_id) === String(b.dataset.edit)); if (v) { fillBasicForm(v); switchTab("basic"); } };
      });
      tb.querySelectorAll("[data-body]").forEach(b => {
        b.onclick = () => { const v = state.vehicles.find(x => String(x.vehicle_id) === String(b.dataset.body)); if (v) { switchTab("body"); loadBodyFor(v); } };
      });
      tb.querySelectorAll("[data-del]").forEach(b => {
        b.onclick = async () => {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(b.dataset.del));
          if (!v) return;
          const ok = await confirmModal("Delete Vehicle", `Soft-delete vehicle ${v.vehicle_code} (${v.engine_no})?`, "Delete");
          if (!ok) return;
          try {
            const res = await api(`/api/vhc-basic/vehicles/${v.vehicle_id}`, undefined, "DELETE");
            banner.show(res?.message || "Vehicle deleted.", "success");
            if (state.editingId === v.vehicle_id) resetBasicForm();
            await refresh();
          } catch (err) {
            banner.show(err.message || "Delete failed.", "error");
          }
        };
      });
    }

    document.getElementById(`${uid}_regSearch`).addEventListener("input", debounce(renderRegister, 120));
    document.getElementById(`${uid}_newBtn`).onclick = () => { resetBasicForm(); switchTab("basic"); };
    document.getElementById(`${uid}_basicResetBtn`).onclick = () => { resetBasicForm(); banner.clear(); };
    document.getElementById(`${uid}_refreshBtn`).onclick = () => refresh();

    document.getElementById(`${uid}_basicForm`).addEventListener("submit", async e => {
      e.preventDefault();
      banner.clear();
      const engEl = document.getElementById(`${uid}_engineNo`);
      const chsEl = document.getElementById(`${uid}_chassisNo`);
      engEl.classList.remove("vx-cell-err");
      chsEl.classList.remove("vx-cell-err");
      const engine_no = engEl.value.trim().toUpperCase();
      const chassis_no = chsEl.value.trim().toUpperCase();
      if (!engine_no) { engEl.classList.add("vx-cell-err"); engEl.focus(); return banner.show("Engine Number is required.", "error"); }
      if (!chassis_no) { chsEl.classList.add("vx-cell-err"); chsEl.focus(); return banner.show("Chassis Number is required.", "error"); }
      const payload = {
        is_owned: state.isOwned, engine_no, chassis_no,
        manufacturing_year: document.getElementById(`${uid}_mfgYear`).value || null,
        manufacturer: document.getElementById(`${uid}_manufacturer`).value || null,
        variant_model: document.getElementById(`${uid}_model`).value || null,
        axles: document.getElementById(`${uid}_axles`).value || null,
        num_wheels: document.getElementById(`${uid}_wheels`).value || null,
        num_tyres: document.getElementById(`${uid}_tyres`).value || null,
        vehicle_class: document.getElementById(`${uid}_vclass`).value || null,
        fuel_type: document.getElementById(`${uid}_fuel`).value || null,
        emission_norm: document.getElementById(`${uid}_emission`).value || null,
        gps_installed: state.gpsInstalled,
        agreement_type: !state.isOwned ? (document.getElementById(`${uid}_agrType`).value || null) : null,
        agreement_no: !state.isOwned ? (document.getElementById(`${uid}_agrNo`).value || null) : null,
        agreement_date: !state.isOwned ? (document.getElementById(`${uid}_agrDate`).value || null) : null,
        hire_expense_gl_code: !state.isOwned ? (document.getElementById(`${uid}_hireGl`).value || null) : null,
        vendor_payable_gl_code: !state.isOwned ? (document.getElementById(`${uid}_vendorGl`).value || null) : null
      };
      const btn = document.getElementById(`${uid}_basicSaveBtn`);
      btn.disabled = true;
      try {
        const res = state.editingId
          ? await api(`/api/vhc-basic/vehicles/${state.editingId}`, payload, "PUT")
          : await api("/api/vhc-basic/vehicles", payload, "POST");
        if (res?.options) state.options = res.options;
        let msg = res?.message || "Vehicle saved.";
        if (res?.vehicle?.vehicle_id && att.getPendingCount() > 0) {
          const fl = await att.flushPending(res.vehicle.vehicle_id);
          if (fl.uploaded) msg += ` Uploaded ${fl.uploaded} queued attachment(s).`;
          if (fl.failed) msg += ` (${fl.failed} file(s) stayed pending — retry.)`;
        }
        banner.show(msg, "success");
        await refresh({ skipActiveSync: true });
        if (res?.vehicle) {
          fillBasicForm(res.vehicle);
          state.bodyVehicleId = res.vehicle.vehicle_id;
          picker.setSelected(res.vehicle, res.vehicle.goods_tier || "GENERAL");
        }
      } catch (err) {
        banner.show(err.message || "Could not save vehicle.", "error");
      } finally { btn.disabled = false; }
    });

    document.getElementById(`${uid}_bodyForm`).addEventListener("submit", async e => {
      e.preventDefault();
      banner.clear();
      if (!state.bodyVehicleId) return banner.show("Please search and select a Vehicle first.", "error");
      const payload = {
        goods_classification: state.bodyGoodsTier,
        special_handling_types: state.bodyGoodsTier === "SPECIAL" ? state.bodySpecialTypes : [],
        special_body_notes: state.bodyGoodsTier === "SPECIAL" ? (document.getElementById(`${uid}_specialNotes`).value || null) : null,
        hazmat_types: state.bodyGoodsTier === "HAZARDOUS" ? state.bodyHazmatTypes : [],
        hazard_un_ref: state.bodyGoodsTier === "HAZARDOUS" ? (document.getElementById(`${uid}_hazardUnRef`).value || null) : null,
        safety_body_features: state.bodyGoodsTier === "HAZARDOUS" ? (document.getElementById(`${uid}_safetyFeatures`).value || null) : null,
        body_type: document.getElementById(`${uid}_bodyType`).value || null,
        body_builder: document.getElementById(`${uid}_bodyBuilder`).value || null,
        body_ident_no: document.getElementById(`${uid}_bodyIdent`).value || null,
        body_mfg_year: document.getElementById(`${uid}_bodyYear`).value || null,
        body_material: document.getElementById(`${uid}_bodyMaterial`).value || null,
        body_length: document.getElementById(`${uid}_bodyLen`).value || null,
        body_width: document.getElementById(`${uid}_bodyWid`).value || null,
        body_height: document.getElementById(`${uid}_bodyHei`).value || null,
        body_capacity: document.getElementById(`${uid}_bodyCap`).value || null,
        capacity_unit: document.getElementById(`${uid}_capUnit`).value || null,
        body_asset_gl_code: document.getElementById(`${uid}_bodyAssetGl`).value || null
      };
      const btn = document.getElementById(`${uid}_bodySaveBtn`);
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/body/${state.bodyVehicleId}`, payload, "PUT");
        if (res?.options) state.options = res.options;
        let msg = res?.message || "Body details saved.";
        if (att.getPendingCount() > 0) {
          const fl = await att.flushPending(state.bodyVehicleId);
          if (fl.uploaded) msg += ` Uploaded ${fl.uploaded} queued attachment(s).`;
        }
        banner.show(msg, "success");
        await refresh({ skipActiveSync: true });
        const v = state.vehicles.find(x => String(x.vehicle_id) === String(state.bodyVehicleId));
        if (v) picker.setSelected(v, state.bodyGoodsTier);
      } catch (err) {
        banner.show(err.message || "Could not save body details.", "error");
      } finally { btn.disabled = false; }
    });

    async function refresh(refreshOpts = {}) {
      try {
        const res = await api("/api/vhc-basic/init");
        state.vehicles = res?.vehicles || [];
        state.options = res?.options || {};
        if (res?.meta) state.meta = res.meta;
        document.getElementById(`${uid}_regCount`).textContent = String(state.vehicles.length);
        renderTierGrid();
        renderCheckboxes();
        updateTierSections();
        combo.bindAll();
        att.bindPickers();
        fillMaintenanceLists();
        if (state.tab === "register") renderRegister();
        if (opts.preselectVehicleId) {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(opts.preselectVehicleId));
          if (v) {
            const targetTab = opts.preselectTab || "basic";
            if (targetTab === "body") { switchTab("body"); await loadBodyFor(v); }
            else { fillBasicForm(v); switchTab("basic"); }
            opts.preselectVehicleId = null;
          }
        } else if (!refreshOpts.skipActiveSync) {
          if (state.editingId || state.editingCode) {
            const matchBasic = state.vehicles.find(x =>
              (state.editingId && String(x.vehicle_id) === String(state.editingId)) ||
              (state.editingCode && String(x.vehicle_code) === String(state.editingCode))
            );
            if (matchBasic) fillBasicForm(matchBasic);
            else if (state.editingId) resetBasicForm();
          }
          if (state.bodyVehicleId) {
            const matchBody = state.vehicles.find(x => String(x.vehicle_id) === String(state.bodyVehicleId));
            if (matchBody) await loadBodyFor(matchBody);
            else {
              state.bodyVehicleId = null;
              picker.setSelected(null);
            }
          }
        }
      } catch (err) {
        banner.show(err.message || "Could not load Vehicle Master.", "error");
      }
    }

    updateOwnUI();
    updateGpsUI();
    combo.bindAll();
    att.bindPickers();
    if (window.erpShortcuts) {
      window.erpShortcuts.register("VHC-01", root, {
        showStrip: true,
        meta: "VHC-01",
        items: [
          { combo: "Alt+1", label: "Basic", run: () => switchTab("basic") },
          { combo: "Alt+2", label: "Body", run: () => switchTab("body") },
          { combo: "Alt+3", label: "Register", run: () => switchTab("register") },
          { combo: "F5", inStrip: false, run: () => switchTab("register") },
          { combo: "F4", inStrip: false, run: () => switchTab("basic") },
          { combo: "F2", label: "New", run: () => { resetBasicForm(); switchTab("basic"); } },
          {
            combo: "Ctrl+S",
            label: "Save",
            run: () => {
              const form = state.tab === "body"
                ? document.getElementById(`${uid}_bodyForm`)
                : document.getElementById(`${uid}_basicForm`);
              if (form) form.requestSubmit();
            }
          },
          { combo: "Alt+E", label: "Export", run: () => root.querySelector(`[data-xls-exp]`)?.click() },
          { combo: "Alt+I", inStrip: false, run: () => root.querySelector(`[data-xls-up]`)?.click() }
        ]
      });
    }
    refresh();
  };

  /* =========================================================
     VHC-02 · VEHICLE COMPLIANCE MASTER (Dynamic Catalog + GL/Costing + From/To Dates + Owner/RTO Combos)
     ========================================================= */
  window.erpVehicleComplianceForm = function erpVehicleComplianceForm(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    const cidFn = opts.cid;
    if (!host || !api) return;

    const uid = uidGen("vhc02");
    let state = {
      tab: "form",
      vehicles: [],
      records: [],
      options: {},
      complianceItems: [],
      selectedVehicle: null,
      goodsTier: "GENERAL",
      lawKeys: [],
      isRegistered: null,
      hasHypothecation: null,
      newItemTier: "GENERAL",
      items: {}
    };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code is-blue">VHC-02</span>
            <h2>Vehicle Compliance Master</h2>
            <span class="vx-id-chip" id="${uid}_idChip">SELECT VEHICLE</span>
            <span id="${uid}_tierBadge"></span>
          </div>
          <div class="vx-actions">
            ${tcodeSwitcherHtml("VHC-02")}
            <button type="button" class="vx-btn erp-refresh-circle-btn" id="${uid}_refreshBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden>
          <span id="${uid}_bannerText"></span>
          <button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button>
        </div>

        <div class="vx-sheet-tabs" role="tablist">
          <button type="button" class="vx-sheet-tab is-active" data-tab="form">01 · COMPLIANCE MASTER</button>
          <button type="button" class="vx-sheet-tab" data-tab="register">REGISTER (<span id="${uid}_regCount">0</span>)</button>
        </div>

        <div id="${uid}_paneForm">
          ${excelBarHtml(uid, "compliance", "VHC-02 Dynamic Compliance Excel (Owner/RTO + From/To Dates + GL/Costing)")}
          <div class="vx-picker" style="margin-top:8px;">
            <div class="vx-picker-row">
              <label for="${uid}_vsearch">Select Vehicle</label>
              <div class="vx-picker-search-wrap">
                <input type="text" id="${uid}_vsearch" name="comp_vehicle_search" class="vx-picker-input" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No or Reg No...">
                <div class="vx-picker-menu" id="${uid}_vmenu" hidden></div>
              </div>
            </div>
            <div class="vx-summary-strip" id="${uid}_vsummary" hidden></div>
          </div>

          <form id="${uid}_compForm" autocomplete="off" novalidate style="margin-top:8px;">
            <div class="vx-sheet-wrap">
              <table class="vx-excel-table">
                <thead><tr><th style="width:42px;text-align:center;">#</th><th style="width:270px;">Registration Field</th><th>Entry</th></tr></thead>
                <tbody>
                  <tr class="vx-sec-row"><td colspan="3">01 · ONE-TIME VEHICLE REGISTRATION MASTER (OWNER &amp; RTO SEARCHABLE / ADDABLE)</td></tr>
                  <tr><td class="vx-sn">Q1</td><td class="vx-lbl">Kya gadi ka Registration hua hai?</td><td>${ynCell(`${uid}_reg`, null, "data-reg", true)}</td></tr>
                </tbody>
                <tbody id="${uid}_regDetailsBody" hidden>
                  <tr><td class="vx-sn">01</td><td class="vx-lbl">Vehicle Registration No.</td><td><input type="text" id="${uid}_regNo" name="reg_no" class="vx-cell-input vx-upper" autocomplete="off" placeholder="e.g. MH12AB1234"></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">02</td><td class="vx-lbl">Original Registration Date</td><td><input type="date" id="${uid}_regDate" name="reg_date" class="vx-cell-input" autocomplete="off"><span class="vx-date-hint" id="${uid}_regDateHint"></span></td></tr>
                  <tr><td class="vx-sn">03</td><td class="vx-lbl">Registered Owner Name</td><td>${comboCell(`${uid}_ownerName`, "owner_name", "OWNER_NAME", "", "Search or add owner name...")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">04</td><td class="vx-lbl">Registering Authority (RTO)</td><td>${comboCell(`${uid}_rto`, "rto_authority", "RTO_AUTHORITY", "", "Search or add RTO office...")}</td></tr>
                  <tr><td class="vx-sn">05</td><td class="vx-lbl">Hypothecation? (Syncs to VHC-04)</td><td>${ynCell(`${uid}_hyp`, null, "data-hyp", true)}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">A1</td><td class="vx-lbl">RC Copy Attachment</td><td>${attachSlotHtml(uid, "comp_rc", "+ Upload RC Copy")}</td></tr>
                  <tr><td class="vx-sn">A2</td><td class="vx-lbl">Hypothecation / Form 34 Copy</td><td>${attachSlotHtml(uid, "comp_hyp", "+ Upload Hyp. Doc")}</td></tr>
                </tbody>
              </table>
            </div>

            <div class="vx-sheet-wrap" style="margin-top:8px;">
              <div class="vx-reg-bar" style="border:0;border-bottom:1px solid #cbd5e1;">
                <span style="font-size:11.5px;font-weight:800;color:#0f172a;">STATUTORY &amp; CUSTOM COMPLIANCE CHECKLIST (ID · TIER · DATES · GL &amp; COSTING LINKS)</span>
                <div class="vx-actions">
                  <button type="button" class="vx-btn is-sm is-xls" id="${uid}_toggleAddCompBtn">+ Add Compliance Item</button>
                  <button type="button" class="vx-btn is-sm is-primary" id="${uid}_autoLawBtn" hidden>Auto-Mark Law Required = YES</button>
                </div>
              </div>

              <!-- INLINE DYNAMIC ADD COMPLIANCE ITEM BAR -->
              <div class="vx-add-comp-bar" id="${uid}_addCompBar" hidden>
                <div style="font-size:10.5px;font-weight:800;color:#1e3a8a;margin-bottom:6px;">ADD CUSTOM COMPLIANCE ITEM (AUTO-GENERATES CMP-xxxx ID &amp; LINKS TO EXPENSE GL / COST CENTER)</div>
                <div class="vx-add-comp-grid">
                  <div class="vx-mini-field">
                    <label for="${uid}_ncLabel">Compliance Item Name <span class="vx-req">*</span></label>
                    <input type="text" id="${uid}_ncLabel" name="new_comp_label" class="vx-cell-input" autocomplete="off" placeholder="e.g. Weighbridge Calibration">
                  </div>
                  <div class="vx-mini-field">
                    <span class="vx-mini-lbl">Tier</span>
                    <div class="vx-inline-flex" style="padding:2px 0;">
                      <button type="button" class="vx-chip-btn is-on" data-nc-tier="GENERAL">GENERAL</button>
                      <button type="button" class="vx-chip-btn" data-nc-tier="SPECIAL">SPECIAL</button>
                      <button type="button" class="vx-chip-btn" data-nc-tier="HAZARDOUS">HAZARDOUS</button>
                    </div>
                  </div>
                  <div class="vx-mini-field">
                    <label for="${uid}_ncGl">Default Expense GL (COA)</label>
                    ${comboCell(`${uid}_ncGl`, "new_comp_gl", "EXPENSE_GL", "", "Search COA Expense GL (e.g. 5200-003)")}
                  </div>
                  <div class="vx-mini-field">
                    <label for="${uid}_ncCc">Default Costing / Cost Center</label>
                    ${comboCell(`${uid}_ncCc`, "new_comp_cc", "COST_CENTER", "", "e.g. Fleet Ops — West")}
                  </div>
                  <div class="vx-mini-field">
                    <label for="${uid}_ncLaw">Law / Section Ref</label>
                    <input type="text" id="${uid}_ncLaw" name="new_comp_law" class="vx-cell-input" autocomplete="off" placeholder="Optional reference">
                  </div>
                  <div class="vx-actions" style="padding-bottom:1px;">
                    <button type="button" class="vx-btn is-sm is-primary" id="${uid}_ncSaveBtn">Add Item</button>
                    <button type="button" class="vx-btn is-sm" id="${uid}_ncCancelBtn">Cancel</button>
                  </div>
                </div>
              </div>

              <table class="vx-excel-table" style="min-width:1180px;">
                <thead>
                  <tr>
                    <th style="width:94px;text-align:center;">ID (CMP)</th>
                    <th style="width:98px;">Tier</th>
                    <th style="min-width:210px;">Compliance Requirement &amp; Law Ref</th>
                    <th style="width:132px;">Applicable?</th>
                    <th style="width:138px;">From Date</th>
                    <th style="width:152px;">Valid Upto (To Date)</th>
                    <th style="min-width:162px;">Expense GL ID</th>
                    <th style="min-width:156px;">Costing Ledger ID</th>
                    <th style="width:135px;">Category / Basis</th>
                    <th style="min-width:120px;">Doc</th>
                  </tr>
                </thead>
                <tbody id="${uid}_checkBody"></tbody>
              </table>
              <div class="vx-info-strip" id="${uid}_tierHint">
                Every item carries a stable CMP-xxxx ID, Tier badge, From/To dates with expiry alerts, Expense GL &amp; Cost Center link for future ledger integration.
              </div>
            </div>

            <div class="vx-foot">
              <small>Extra rows &amp; <strong>LAW REQUIRED</strong> tags auto-sync from <strong>VHC-01 Body Details</strong>. Custom items sync to Excel templates.</small>
              <button type="submit" class="vx-btn is-primary" id="${uid}_saveBtn">Save Compliance Master</button>
            </div>
          </form>
        </div>

        <div id="${uid}_paneRegister" hidden>
          <div class="vx-sheet-wrap vx-reg-scroll">
            <table class="vx-excel-table" id="${uid}_regTable">
              <thead>
                <tr><th class="bs-check-col"><input type="checkbox" class="bs-check bs-check-all" aria-label="Select all compliance records"></th><th>Vehicle ID</th><th>Goods Tier</th><th>Reg?</th><th>Reg No</th><th>Owner</th><th>RTO</th><th>Hyp.</th><th>Insurance</th><th style="width:80px;">Open</th></tr>
              </thead>
              <tbody id="${uid}_regBody"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const root = document.getElementById(`${uid}_root`);
    const banner = bindBanner(uid);
    const confirmModal = createConfirmModal(root, uid);
    const showReport = createReportModal(root, uid);
    const combo = makeComboController({
      root, api,
      getOptions: () => state.options,
      setOptions: o => { state.options = o; },
      banner
    });
    const att = makeAttachmentController({
      root, uid, formCode: "VHC-02", api, cidFn, banner, confirmModal,
      getVehicleId: () => state.selectedVehicle?.vehicle_id || null
    });
    const regBulk = window.erpBulkSelect?.create({
      unit: "vehicle",
      title: "Delete Selected Vehicles",
      hint: "For bulk delete only (Excel upload uses the Upload Excel button).",
      note: "Selected vehicles will be soft-deleted (deactivated) along with their compliance register visibility.",
      onDelete: async ids => {
        const idSet = new Set(ids.map(String));
        banner.show(`Deleting ${ids.length} vehicle(s)...`, "info");
        try {
          const res = await api("/api/vhc-basic/bulk-delete", { ids }, "POST");
          const msg = res?.message || `Deleted ${res?.deletedCount ?? res?.deleted_count ?? ids.length} vehicle(s).`;
          if (state.selectedVehicle && idSet.has(String(state.selectedVehicle.vehicle_id))) {
            state.selectedVehicle = null;
            picker.setSelected(null);
            document.getElementById(`${uid}_idChip`).textContent = "SELECT ID";
          }
          banner.show(msg, "success");
          try { await refresh(); } catch {}
          banner.show(msg, "success");
        } catch (err) {
          banner.show(err.message || "Bulk delete failed.", "error");
          return false;
        }
      }
    });

    bindTcodeSwitcher(root);
    bindExcelBar({ root, uid, api, cidFn, banner, showReport, onImported: () => refresh() });
    if (opts.onClose) document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();

    function switchTab(tab) {
      state.tab = tab;
      root.querySelectorAll(".vx-sheet-tab").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
      document.getElementById(`${uid}_paneForm`).hidden = tab !== "form";
      document.getElementById(`${uid}_paneRegister`).hidden = tab !== "register";
      if (tab === "register") renderRegister();
    }
    root.querySelectorAll(".vx-sheet-tab").forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });

    // Inline Add Custom Compliance Item handlers
    const addCompBar = document.getElementById(`${uid}_addCompBar`);
    document.getElementById(`${uid}_toggleAddCompBtn`).onclick = () => {
      addCompBar.hidden = !addCompBar.hidden;
      if (!addCompBar.hidden) {
        combo.bindAll();
        document.getElementById(`${uid}_ncLabel`).focus();
      }
    };
    document.getElementById(`${uid}_ncCancelBtn`).onclick = () => { addCompBar.hidden = true; };
    root.querySelectorAll("[data-nc-tier]").forEach(btn => {
      btn.onclick = () => {
        state.newItemTier = btn.dataset.ncTier;
        root.querySelectorAll("[data-nc-tier]").forEach(b => b.classList.toggle("is-on", b === btn));
      };
    });
    document.getElementById(`${uid}_ncSaveBtn`).onclick = async () => {
      const labelEl = document.getElementById(`${uid}_ncLabel`);
      const label = labelEl.value.trim();
      if (!label) { labelEl.focus(); return banner.show("Enter a Compliance Item Name.", "error"); }
      const saveBtn = document.getElementById(`${uid}_ncSaveBtn`);
      saveBtn.disabled = true;
      try {
        const res = await api("/api/vhc-basic/compliance-catalog", {
          item_label: label,
          tier: state.newItemTier,
          expense_gl_code: document.getElementById(`${uid}_ncGl`).value.trim() || null,
          cost_center: document.getElementById(`${uid}_ncCc`).value.trim() || null,
          law_ref: document.getElementById(`${uid}_ncLaw`).value.trim() || null
        }, "POST");
        if (Array.isArray(res?.items)) state.complianceItems = res.items;
        if (res?.options) state.options = res.options;
        labelEl.value = "";
        document.getElementById(`${uid}_ncGl`).value = "";
        document.getElementById(`${uid}_ncCc`).value = "";
        document.getElementById(`${uid}_ncLaw`).value = "";
        addCompBar.hidden = true;
        banner.show(res?.message || "Added custom compliance item.", "success");
        renderChecklist();
      } catch (err) {
        banner.show(err.message || "Could not add compliance item.", "error");
      } finally { saveBtn.disabled = false; }
    };

    function updateRegUI() {
      document.getElementById(`${uid}_reg_grp`).querySelectorAll("[data-reg]").forEach(btn => {
        const val = btn.dataset.reg === "YES" ? true : btn.dataset.reg === "NO" ? false : null;
        btn.classList.toggle("is-on", val === state.isRegistered);
      });
      document.getElementById(`${uid}_regDetailsBody`).hidden = state.isRegistered !== true;
      document.getElementById(`${uid}_hyp_grp`).querySelectorAll("[data-hyp]").forEach(btn => {
        const val = btn.dataset.hyp === "YES" ? true : btn.dataset.hyp === "NO" ? false : null;
        btn.classList.toggle("is-on", val === state.hasHypothecation);
      });
    }
    root.querySelectorAll("[data-reg]").forEach(btn => {
      btn.onclick = () => { state.isRegistered = btn.dataset.reg === "YES" ? true : btn.dataset.reg === "NO" ? false : null; updateRegUI(); };
    });
    root.querySelectorAll("[data-hyp]").forEach(btn => {
      btn.onclick = () => { state.hasHypothecation = btn.dataset.hyp === "YES" ? true : btn.dataset.hyp === "NO" ? false : null; updateRegUI(); };
    });
    const regDateEl = document.getElementById(`${uid}_regDate`);
    regDateEl.addEventListener("change", () => { document.getElementById(`${uid}_regDateHint`).textContent = fmtDate(regDateEl.value); });

    function getVisibleItems() {
      const t = normalizeTier(state.goodsTier);
      return state.complianceItems.filter(it => {
        const tier = normalizeTier(it.tier);
        if (tier === "GENERAL") return true;
        if (tier === "SPECIAL" && t === "SPECIAL") return true;
        if (tier === "HAZARDOUS" && t === "HAZARDOUS") return true;
        return false;
      });
    }

    function renderChecklist() {
      const tier = normalizeTier(state.goodsTier);
      document.getElementById(`${uid}_tierBadge`).innerHTML = state.selectedVehicle ? tierBadgeHtml(tier) : "";
      const autoBtn = document.getElementById(`${uid}_autoLawBtn`);
      autoBtn.hidden = !(state.selectedVehicle && state.lawKeys.length);

      const visible = getVisibleItems();
      const general = visible.filter(x => normalizeTier(x.tier) === "GENERAL");
      const extra = visible.filter(x => normalizeTier(x.tier) !== "GENERAL");
      const lawSet = new Set(state.lawKeys);

      const tierChipHtml = tVal => {
        const nt = normalizeTier(tVal);
        if (nt === "HAZARDOUS") return `<span class="vx-tier-badge is-hazardous">HAZARDOUS</span>`;
        if (nt === "SPECIAL") return `<span class="vx-tier-badge is-special">SPECIAL</span>`;
        return `<span class="vx-tier-badge is-general">REGULAR</span>`;
      };

      const buildRow = (it, idx, extraCls = "") => {
        const key = it.key || it.item_key;
        const label = it.label || it.item_label;
        const code = it.comp_code || ("CMP-" + String(idx + 1).padStart(4, "0"));
        const isSys = it.is_system !== false;
        const cur = state.items[key] || {};
        const ap = cur.applicable || "";
        const isLawReq = lawSet.has(key);
        const glVal = cur.expense_gl_code !== undefined && cur.expense_gl_code !== "" ? cur.expense_gl_code : (it.expense_gl_code || "");
        const ccVal = cur.cost_center !== undefined && cur.cost_center !== "" ? cur.cost_center : (it.cost_center || "");
        const hasType = Boolean(it.hasType || it.has_type || key === "insurance");
        return `
          <tr class="${extraCls}">
            <td class="vx-sn" style="white-space:nowrap;">
              <span class="vx-comp-code ${isSys ? "" : "is-custom"}">${esc(code)}</span>
              ${!isSys && it.catalog_id ? `<button type="button" class="vx-comp-del-btn" data-cat-del="${esc(it.catalog_id)}" data-cat-name="${esc(code + ' ' + label)}" title="Remove custom item">&times;</button>` : ""}
            </td>
            <td class="vx-pad">${tierChipHtml(it.tier)}</td>
            <td class="vx-lbl" style="white-space:normal;">
              ${esc(label)}
              ${isLawReq ? `<span class="vx-law-req-badge ${normalizeTier(it.tier) === "SPECIAL" ? "is-special" : ""}">LAW REQUIRED</span>` : ""}
              ${(it.lawRef || it.law_ref) ? `<span class="vx-law-note">${esc(it.lawRef || it.law_ref)}${(it.lawNote || it.law_note) ? " — " + esc(it.lawNote || it.law_note) : ""}</span>` : ""}
            </td>
            <td>
              <div class="vx-yn" role="group">
                <button type="button" class="vx-yn-btn is-yes ${ap === "YES" ? "is-on" : ""}" data-ap-key="${esc(key)}" data-ap-val="YES">YES</button>
                <button type="button" class="vx-yn-btn is-no ${ap === "NO" ? "is-on" : ""}" data-ap-key="${esc(key)}" data-ap-val="NO">NO</button>
                <button type="button" class="vx-yn-btn is-na ${ap === "" ? "is-on" : ""}" data-ap-key="${esc(key)}" data-ap-val="">—</button>
              </div>
            </td>
            <td class="vx-comp-dates-cell">
              <input type="date" id="${uid}_it_from_${esc(key)}" name="comp_from_${esc(key)}" class="vx-cell-input" style="font-size:11px;min-height:28px;" autocomplete="off" data-from-key="${esc(key)}" value="${esc(cur.from_date || "")}">
              <span class="vx-date-hint" id="${uid}_it_fromH_${esc(key)}">${esc(fmtDate(cur.from_date))}</span>
            </td>
            <td class="vx-comp-dates-cell">
              <input type="date" id="${uid}_it_to_${esc(key)}" name="comp_to_${esc(key)}" class="vx-cell-input" style="font-size:11px;min-height:28px;" autocomplete="off" data-to-key="${esc(key)}" value="${esc(cur.valid_upto || "")}">
              <span class="vx-date-hint" id="${uid}_it_toH_${esc(key)}">${esc(fmtDate(cur.valid_upto))}</span>
              <span id="${uid}_it_exp_${esc(key)}">${getExpiryBadgeHtml(cur.valid_upto)}</span>
            </td>
            <td class="vx-comp-gl-cell">${comboCell(`${uid}_it_gl_${key}`, `comp_gl_${key}`, "EXPENSE_GL", glVal, "Search COA Expense GL...")}</td>
            <td class="vx-comp-gl-cell">${comboCell(`${uid}_it_cc_${key}`, `comp_cc_${key}`, "COST_CENTER", ccVal, "Cost Center...")}</td>
            <td>
              ${hasType
                ? comboCell(`${uid}_it_type_${key}`, `comp_type_${key}`, "INSURANCE_TYPE", cur.option_type || "", "3rd Party / Comp.")
                : `<input type="text" id="${uid}_it_basis_${esc(key)}" name="comp_basis_${esc(key)}" class="vx-cell-input" autocomplete="off" data-basis-key="${esc(key)}" value="${esc(cur.basis || "")}" placeholder="Annual / State...">`}
            </td>
            <td>${attachSlotHtml(uid, `comp_doc_${key}`, "+ Doc")}</td>
          </tr>`;
      };

      let html = `<tr class="vx-sec-row is-green"><td colspan="10">02 · REGULAR / GENERAL STATUTORY COMPLIANCE (${general.length} ITEMS)</td></tr>`;
      html += general.map((it, i) => buildRow(it, i, i % 2 === 1 ? "vx-row-zebra" : "")).join("");
      if (extra.length) {
        const isHaz = tier === "HAZARDOUS";
        html += `<tr class="vx-sec-row ${isHaz ? "is-red" : "is-amber"}"><td colspan="10">03 · SPECIAL / ${isHaz ? "HAZARDOUS / DANGEROUS GOODS" : "SPECIAL HANDLING GOODS"} COMPLIANCE (${extra.length} EXTRA ITEMS)</td></tr>`;
        html += extra.map((it, i) => buildRow(it, i, isHaz ? "vx-row-hazmat" : "vx-row-special")).join("");
      }

      const tb = document.getElementById(`${uid}_checkBody`);
      tb.innerHTML = html;

      tb.querySelectorAll("[data-ap-key]").forEach(btn => {
        btn.onclick = () => {
          const k = btn.dataset.apKey;
          state.items[k] = { ...(state.items[k] || {}), applicable: btn.dataset.apVal };
          renderChecklist();
        };
      });
      tb.querySelectorAll("[data-basis-key]").forEach(inp => {
        inp.addEventListener("input", () => {
          const k = inp.dataset.basisKey;
          state.items[k] = { ...(state.items[k] || {}), basis: inp.value };
        });
      });
      tb.querySelectorAll("[data-from-key]").forEach(inp => {
        inp.addEventListener("change", () => {
          const k = inp.dataset.fromKey;
          state.items[k] = { ...(state.items[k] || {}), from_date: inp.value };
          const h = document.getElementById(`${uid}_it_fromH_${k}`);
          if (h) h.textContent = fmtDate(inp.value);
        });
      });
      tb.querySelectorAll("[data-to-key]").forEach(inp => {
        inp.addEventListener("change", () => {
          const k = inp.dataset.toKey;
          state.items[k] = { ...(state.items[k] || {}), valid_upto: inp.value };
          const h = document.getElementById(`${uid}_it_toH_${k}`);
          if (h) h.textContent = fmtDate(inp.value);
          const exp = document.getElementById(`${uid}_it_exp_${k}`);
          if (exp) exp.innerHTML = getExpiryBadgeHtml(inp.value);
        });
      });
      tb.querySelectorAll("input[id^='" + uid + "_it_gl_']").forEach(inp => {
        inp.addEventListener("change", () => {
          const k = inp.id.replace(`${uid}_it_gl_`, "");
          state.items[k] = { ...(state.items[k] || {}), expense_gl_code: inp.value };
        });
        inp.addEventListener("input", () => {
          const k = inp.id.replace(`${uid}_it_gl_`, "");
          state.items[k] = { ...(state.items[k] || {}), expense_gl_code: inp.value };
        });
      });
      tb.querySelectorAll("input[id^='" + uid + "_it_cc_']").forEach(inp => {
        inp.addEventListener("change", () => {
          const k = inp.id.replace(`${uid}_it_cc_`, "");
          state.items[k] = { ...(state.items[k] || {}), cost_center: inp.value };
        });
        inp.addEventListener("input", () => {
          const k = inp.id.replace(`${uid}_it_cc_`, "");
          state.items[k] = { ...(state.items[k] || {}), cost_center: inp.value };
        });
      });
      tb.querySelectorAll("[data-cat-del]").forEach(btn => {
        btn.onclick = async () => {
          const ok = await confirmModal("Remove Custom Item", `Remove ${btn.dataset.catName} from the compliance checklist?`, "Remove");
          if (!ok) return;
          try {
            const res = await api(`/api/vhc-basic/compliance-catalog/${btn.dataset.catDel}`, undefined, "DELETE");
            if (Array.isArray(res?.items)) state.complianceItems = res.items;
            banner.show(res?.message || "Removed custom compliance item.", "success");
            renderChecklist();
          } catch (err) {
            banner.show(err.message || "Could not remove item.", "error");
          }
        };
      });

      const hint = document.getElementById(`${uid}_tierHint`);
      if (tier === "HAZARDOUS") {
        hint.className = "vx-info-strip is-danger";
        hint.textContent = `Hazardous / Dangerous Goods from VHC-01 — ${extra.length} extra CMVR/PESO safety rows active (${state.lawKeys.length} LAW REQUIRED). All rows track From/To Dates, Expense GL & Cost Center.`;
      } else if (tier === "SPECIAL") {
        hint.className = "vx-info-strip is-warn";
        hint.textContent = `Special Handling Goods from VHC-01 — ${extra.length} extra FSSAI/GDP/Cold-Chain rows active (${state.lawKeys.length} LAW REQUIRED). All rows track From/To Dates, Expense GL & Cost Center.`;
      } else {
        hint.className = "vx-info-strip";
        hint.textContent = "Showing REGULAR / GENERAL compliance items. Use '+ Add Compliance Item' above anytime to add new items with auto CMP-xxxx ID & GL/Costing link.";
      }

      combo.bindAll();
      att.bindPickers();
      att.renderAll();
    }

    document.getElementById(`${uid}_autoLawBtn`).onclick = () => {
      for (const k of state.lawKeys) {
        state.items[k] = { ...(state.items[k] || {}), applicable: "YES" };
      }
      renderChecklist();
      banner.show(`Auto-marked ${state.lawKeys.length} law-required compliance item(s) as YES.`, "success");
    };

    const picker = makeVehiclePicker({
      uid, getVehicles: () => state.vehicles,
      summaryEl: document.getElementById(`${uid}_vsummary`),
      onSelect: v => loadFor(v)
    });

    async function loadFor(v) {
      state.selectedVehicle = v;
      document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
      try {
        const res = await api(`/api/vhc-basic/compliance/${v.vehicle_id}`);
        const c = res?.compliance || {};
        if (Array.isArray(res?.catalog) && res.catalog.length) state.complianceItems = res.catalog;
        state.goodsTier = normalizeTier(res?.goods_tier || v.goods_tier || "GENERAL");
        state.lawKeys = Array.isArray(res?.law_compliance_keys) ? res.law_compliance_keys : [];
        state.isRegistered = (c.is_registered === true || c.is_registered === false) ? c.is_registered : null;
        state.hasHypothecation = (c.has_hypothecation === true || c.has_hypothecation === false) ? c.has_hypothecation : null;
        document.getElementById(`${uid}_regNo`).value = c.reg_no || "";
        document.getElementById(`${uid}_regDate`).value = c.reg_date || "";
        document.getElementById(`${uid}_regDateHint`).textContent = fmtDate(c.reg_date);
        document.getElementById(`${uid}_ownerName`).value = c.owner_name || "";
        document.getElementById(`${uid}_rto`).value = c.rto_authority || "";
        state.items = (c.items && typeof c.items === "object") ? JSON.parse(JSON.stringify(c.items)) : {};
        if (c.insurance_type && state.items.insurance) {
          state.items.insurance.option_type = state.items.insurance.option_type || c.insurance_type;
        }
        picker.setSelected(v, state.goodsTier);
        updateRegUI();
        renderChecklist();
        if (att.getPendingCount() > 0) {
          const fl = await att.flushPending(v.vehicle_id);
          if (fl.uploaded) banner.show(`Auto-uploaded ${fl.uploaded} queued attachment(s) to ${v.vehicle_code}.`, "success");
        }
        await att.loadForVehicle(v.vehicle_id);
      } catch (err) {
        banner.show(err.message || "Could not load compliance master.", "error");
      }
    }

    function renderRegister() {
      const tb = document.getElementById(`${uid}_regBody`);
      const tbl = document.getElementById(`${uid}_regTable`);
      const sheetWrap = tbl?.closest(".vx-sheet-wrap");
      document.getElementById(`${uid}_regCount`).textContent = String(state.records.length);
      if (!state.records.length) {
        tb.innerHTML = `<tr><td colspan="10" class="vx-empty">No compliance masters saved yet.</td></tr>`;
        regBulk?.bindTable(tbl, { anchorEl: sheetWrap, validIds: [] });
        return;
      }
      tb.innerHTML = state.records.map((r, i) => `
        <tr class="${i % 2 === 1 ? "vx-row-zebra" : ""}">
          ${regBulk ? regBulk.rowCell(r.vehicle_id, `Select vehicle ${r.vehicle_code || r.vehicle_id}`) : `<td class="bs-check-col"></td>`}
          <td class="vx-pad vx-mono">${esc(r.vehicle_code)}</td>
          <td class="vx-pad">${tierBadgeHtml(r.goods_tier)}</td>
          <td class="vx-pad">${r.is_registered === true ? `<span class="vx-badge is-yes">YES</span>` : r.is_registered === false ? `<span class="vx-badge is-no">NO</span>` : "—"}</td>
          <td class="vx-pad vx-mono">${esc(r.reg_no || "—")}</td>
          <td class="vx-pad">${esc(r.owner_name || "—")}</td>
          <td class="vx-pad">${esc(r.rto_authority || "—")}</td>
          <td class="vx-pad">${r.has_hypothecation === true ? "YES" : r.has_hypothecation === false ? "NO" : "—"}</td>
          <td class="vx-pad">${r.has_insurance === true ? esc(r.insurance_type || "YES") : r.has_insurance === false ? "NO" : "—"}</td>
          <td class="vx-pad"><button type="button" class="vx-btn is-sm" data-open="${esc(r.vehicle_id)}">Open</button></td>
        </tr>`).join("");
      regBulk?.bindTable(tbl, { anchorEl: sheetWrap, validIds: state.records.map(r => r.vehicle_id) });
      tb.querySelectorAll("[data-open]").forEach(btn => {
        btn.onclick = () => { const v = state.vehicles.find(x => String(x.vehicle_id) === String(btn.dataset.open)); if (v) { switchTab("form"); loadFor(v); } };
      });
    }

    document.getElementById(`${uid}_compForm`).addEventListener("submit", async e => {
      e.preventDefault();
      banner.clear();
      if (!state.selectedVehicle) return banner.show("Please search and select a Vehicle first.", "error");
      // Pull latest combo/date values directly from DOM before saving
      for (const it of getVisibleItems()) {
        const k = it.key || it.item_key;
        const glEl = document.getElementById(`${uid}_it_gl_${k}`);
        const ccEl = document.getElementById(`${uid}_it_cc_${k}`);
        const frEl = document.getElementById(`${uid}_it_from_${k}`);
        const toEl = document.getElementById(`${uid}_it_to_${k}`);
        state.items[k] = {
          ...(state.items[k] || {}),
          expense_gl_code: glEl ? glEl.value.trim() : (state.items[k]?.expense_gl_code || ""),
          cost_center: ccEl ? ccEl.value.trim() : (state.items[k]?.cost_center || ""),
          from_date: frEl ? frEl.value : (state.items[k]?.from_date || ""),
          valid_upto: toEl ? toEl.value : (state.items[k]?.valid_upto || "")
        };
      }
      const insTypeEl = document.getElementById(`${uid}_it_type_insurance`);
      const insTypeVal = insTypeEl ? insTypeEl.value.trim() : "";
      if (state.items.insurance) state.items.insurance.option_type = insTypeVal;
      const payload = {
        is_registered: state.isRegistered,
        reg_no: state.isRegistered ? (document.getElementById(`${uid}_regNo`).value.trim().toUpperCase() || null) : null,
        reg_date: state.isRegistered ? (document.getElementById(`${uid}_regDate`).value || null) : null,
        owner_name: state.isRegistered ? (document.getElementById(`${uid}_ownerName`).value.trim() || null) : null,
        rto_authority: state.isRegistered ? (document.getElementById(`${uid}_rto`).value.trim() || null) : null,
        has_hypothecation: state.isRegistered ? state.hasHypothecation : null,
        insurance_type: insTypeVal || null,
        items: state.items
      };
      const btn = document.getElementById(`${uid}_saveBtn`);
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/compliance/${state.selectedVehicle.vehicle_id}`, payload, "PUT");
        if (res?.options) state.options = res.options;
        let msg = res?.message || "Compliance master saved.";
        if (att.getPendingCount() > 0) {
          const fl = await att.flushPending(state.selectedVehicle.vehicle_id);
          if (fl.uploaded) msg += ` Uploaded ${fl.uploaded} queued attachment(s).`;
        }
        banner.show(msg, "success");
        await refresh();
      } catch (err) {
        banner.show(err.message || "Could not save compliance master.", "error");
      } finally { btn.disabled = false; }
    });

    document.getElementById(`${uid}_refreshBtn`).onclick = () => refresh();

    async function refresh() {
      try {
        const [initRes, regRes] = await Promise.all([
          api("/api/vhc-basic/init"),
          api("/api/vhc-basic/compliance-register")
        ]);
        state.vehicles = initRes?.vehicles || [];
        state.options = initRes?.options || {};
        if (Array.isArray(initRes?.meta?.complianceItems)) state.complianceItems = initRes.meta.complianceItems;
        state.records = regRes?.records || [];
        document.getElementById(`${uid}_regCount`).textContent = String(state.records.length);
        if (state.tab === "register") renderRegister();
        renderChecklist();
        if (opts.preselectVehicleId) {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(opts.preselectVehicleId));
          if (v) { switchTab("form"); await loadFor(v); opts.preselectVehicleId = null; }
        } else if (state.selectedVehicle) {
          const v = state.vehicles.find(x =>
            String(x.vehicle_id) === String(state.selectedVehicle.vehicle_id) ||
            (state.selectedVehicle.vehicle_code && String(x.vehicle_code) === String(state.selectedVehicle.vehicle_code))
          );
          if (v) await loadFor(v);
          else {
            state.selectedVehicle = null;
            picker.setSelected(null);
            document.getElementById(`${uid}_idChip`).textContent = "SELECT ID";
          }
        }
      } catch (err) {
        banner.show(err.message || "Could not load Compliance Master.", "error");
      }
    }

    updateRegUI();
    combo.bindAll();
    if (window.erpShortcuts) {
      window.erpShortcuts.register("VHC-02", root, {
        showStrip: true,
        meta: "VHC-02",
        onEscape: () => {
          if (addCompBar && !addCompBar.hidden) { addCompBar.hidden = true; return true; }
          return false;
        },
        items: [
          { combo: "F4", label: "Form", run: () => switchTab("form") },
          { combo: "F5", label: "Register", run: () => switchTab("register") },
          { combo: "Alt+N", label: "Add Item", run: () => { switchTab("form"); document.getElementById(`${uid}_toggleAddCompBtn`)?.click(); } },
          { combo: "Ctrl+S", label: "Save", run: () => document.getElementById(`${uid}_compForm`)?.requestSubmit() },
          { combo: "Alt+E", label: "Export", run: () => root.querySelector(`[data-xls-exp]`)?.click() },
          { combo: "Alt+I", label: "Import", run: () => root.querySelector(`[data-xls-up]`)?.click() }
        ]
      });
    }
    refresh();
  };

  /* =========================================================
     VHC-03 · VEHICLE MAINTENANCE FORM (+ Attachments + Excel)
     ========================================================= */
  window.erpVehicleMaintenanceForm = function erpVehicleMaintenanceForm(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    const cidFn = opts.cid;
    if (!host || !api) return;

    const uid = uidGen("vhc03");
    let vehicles = [];
    let options = {};
    let selectedVehicle = null;

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code is-amber">VHC-03</span>
            <h2>Vehicle Maintenance Form</h2>
            <span class="vx-id-chip" id="${uid}_idChip">SELECT VEHICLE</span>
            <span id="${uid}_tierBadge"></span>
          </div>
          <div class="vx-actions">
            ${tcodeSwitcherHtml("VHC-03")}
            <button type="button" class="vx-btn erp-refresh-circle-btn" id="${uid}_refreshBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>
        <div class="vx-banner" id="${uid}_banner" hidden><span id="${uid}_bannerText"></span><button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button></div>
        ${excelBarHtml(uid, "maintenance", "VHC-03 Maintenance Notes Excel")}
        <div class="vx-picker">
          <div class="vx-picker-row">
            <label for="${uid}_vsearch">Select Vehicle</label>
            <div class="vx-picker-search-wrap">
              <input type="text" id="${uid}_vsearch" name="mnt_vehicle_search" class="vx-picker-input" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No or Reg No...">
              <div class="vx-picker-menu" id="${uid}_vmenu" hidden></div>
            </div>
          </div>
          <div class="vx-summary-strip" id="${uid}_vsummary" hidden></div>
        </div>
        <form id="${uid}_form" autocomplete="off" novalidate>
          <div class="vx-sheet-wrap">
            <table class="vx-excel-table">
              <thead><tr><th style="width:42px;text-align:center;">#</th><th style="width:260px;">Field</th><th>Entry</th></tr></thead>
              <tbody>
                <tr class="vx-sec-row is-amber"><td colspan="3">01 · VEHICLE MAINTENANCE &amp; FINANCE COA EXPENSE LINKS</td></tr>
                <tr><td class="vx-sn">01</td><td class="vx-lbl">Vehicle ID (Linked)</td><td><input type="text" id="${uid}_vcode" name="mnt_vehicle_code" class="vx-cell-input" readonly value="—" autocomplete="off"></td></tr>
                <tr class="vx-row-zebra"><td class="vx-sn">02</td><td class="vx-lbl">Goods Classification</td><td class="vx-pad" id="${uid}_tierCell">—</td></tr>
                <tr><td class="vx-sn">03</td><td class="vx-lbl">Maintenance Notes</td><td><textarea id="${uid}_notes" name="mnt_notes" class="vx-cell-textarea" autocomplete="off" placeholder="Enter maintenance notes / AMC details..."></textarea></td></tr>
                <tr class="vx-row-zebra">
                  <td class="vx-sn">04</td><td class="vx-lbl">Maintenance Expense GL (COA)</td>
                  <td>${comboCell(`${uid}_maintGl`, "maint_expense_gl_code", "EXPENSE_GL", "", "e.g. 5200-001 · Vehicle Repairs & Maintenance")}</td>
                </tr>
                <tr>
                  <td class="vx-sn">05</td><td class="vx-lbl">Tyre &amp; Spares Expense GL (COA)</td>
                  <td>${comboCell(`${uid}_tyreGl`, "tyre_expense_gl_code", "EXPENSE_GL", "", "e.g. 5200-002 · Tyres, Tubes & Batteries")}</td>
                </tr>
                <tr class="vx-row-zebra">
                  <td class="vx-sn">06</td><td class="vx-lbl">Diesel / Fuel Expense GL (COA)</td>
                  <td>${comboCell(`${uid}_fuelGl`, "fuel_expense_gl_code", "EXPENSE_GL", "", "e.g. 5100-003 · Diesel / Fuel Expense")}</td>
                </tr>
                <tr>
                  <td class="vx-sn">07</td><td class="vx-lbl">Cost Center / Department</td>
                  <td>${comboCell(`${uid}_costCenter`, "cost_center", "COST_CENTER", "", "e.g. Fleet Ops — West")}</td>
                </tr>
                <tr class="vx-row-zebra"><td class="vx-sn">A1</td><td class="vx-lbl">Service Manual / AMC / SOP Doc</td><td>${attachSlotHtml(uid, "mnt_sop", "+ Upload Doc")}</td></tr>
              </tbody>
            </table>
          </div>
          <section class="vx-sheet-wrap" style="margin-top:16px;padding:14px;">
            <h3>02 · Preventive Maintenance Plan</h3>
            <p style="font-size:12px;color:#64748b;">Vehicle-wise schedule. Expense Ledger is selected from GL-01 options.</p>
            <button type="button" class="vx-btn" id="${uid}_addPlan">+ Add Item</button>
            <button type="button" class="vx-btn is-primary" id="${uid}_savePlan">Save Maintenance Plan</button>
            <div style="overflow:auto;margin-top:10px;"><table class="vx-excel-table"><thead><tr><th>Group</th><th>Item</th><th>Applicable</th><th>Frequency</th><th>Interval</th><th>Last Date</th><th>Last KM</th><th>Next Date</th><th>Next KM</th><th>Expense Ledger</th><th>Cost Center</th><th>Remarks</th><th></th></tr></thead><tbody id="${uid}_planRows"></tbody></table></div>
          </section>
          <section class="vx-sheet-wrap" style="margin-top:16px;padding:14px;">
            <h3>03 · Service Entry / Maintenance History</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:8px;">
              <label>Group<input class="vx-cell-input" id="${uid}_hGroup" placeholder="A · Basic Preventive"></label>
              <label>Maintenance Item<input class="vx-cell-input" id="${uid}_hItem"></label>
              <label>Service Date<input class="vx-cell-input" type="date" id="${uid}_hDate"></label>
              <label>Odometer KM<input class="vx-cell-input" type="number" min="0" id="${uid}_hKm"></label>
              <label>Workshop / Vendor<input class="vx-cell-input" id="${uid}_hWorkshop"></label>
              <label>Invoice No.<input class="vx-cell-input" id="${uid}_hInvoice"></label>
              <label>Parts Cost<input class="vx-cell-input" type="number" min="0" step="0.01" id="${uid}_hParts"></label>
              <label>Labour Cost<input class="vx-cell-input" type="number" min="0" step="0.01" id="${uid}_hLabour"></label>
              <label>Total Cost<input class="vx-cell-input" id="${uid}_hTotal" readonly></label>
              <label>Expense Ledger (GL-01)<input class="vx-cell-input" id="${uid}_hGl" list="${uid}_glList"></label>
              <label>Cost Center<input class="vx-cell-input" id="${uid}_hCC" list="${uid}_ccList"></label>
              <label>Next Due Date<input class="vx-cell-input" type="date" id="${uid}_hNextDate"></label>
              <label>Next Due KM<input class="vx-cell-input" type="number" min="0" id="${uid}_hNextKm"></label>
            </div>
            <datalist id="${uid}_glList"></datalist><datalist id="${uid}_ccList"></datalist>
            <label style="display:block;margin-top:8px;">Remarks<textarea class="vx-cell-textarea" id="${uid}_hRemarks"></textarea></label>
            <button type="button" class="vx-btn is-primary" style="margin-top:8px;" id="${uid}_saveHistory">Save Service Entry</button>
            <div style="overflow:auto;margin-top:12px;"><table class="vx-excel-table"><thead><tr><th>Date</th><th>Group / Item</th><th>KM</th><th>Workshop</th><th>Parts</th><th>Labour</th><th>Total</th><th>Expense Ledger</th><th>Next Due</th></tr></thead><tbody id="${uid}_historyRows"></tbody></table></div>
          </section>
          <div class="vx-foot">
            <small>Goods Tier auto-fetches from <strong>VHC-01</strong>. Expense GL dropdowns sync live from <strong>Finance → Chart of Accounts (GL-01)</strong>.</small>
            <button type="submit" class="vx-btn is-primary" id="${uid}_saveBtn">Save Maintenance Note</button>
          </div>
        </form>
      </div>`;

    const root = document.getElementById(`${uid}_root`);
    let maintenancePlan = [];
    let maintenanceHistory = [];
    const escText = v => String(v == null ? "" : v).replace(/[&<>"]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));
    function renderMaintenancePlan() {
      const body = document.getElementById(uid + "_planRows"); if (!body) return;
      body.innerHTML = maintenancePlan.map((r,i) => "<tr><td><input class=\"vx-cell-input\" data-p=\"group_code\" data-i=\""+i+"\" value=\""+escText(r.group_code||"")+"\" /></td><td><input class=\"vx-cell-input\" data-p=\"item_name\" data-i=\""+i+"\" value=\""+escText(r.item_name||"")+"\" /></td><td><select class=\"vx-cell-input\" data-p=\"applicability\" data-i=\""+i+"\"><option>YES</option><option>NO</option><option>NA</option></select></td><td><select class=\"vx-cell-input\" data-p=\"frequency_type\" data-i=\""+i+"\"><option>KM</option><option>DAYS</option><option>MONTHS</option></select></td>"+["interval_value","last_service_date","last_service_km","next_due_date","next_due_km","expense_gl_code","cost_center","remarks"].map(k=>"<td><input class=\"vx-cell-input\" data-p=\""+k+"\" data-i=\""+i+"\" value=\""+escText(r[k]??"")+"\" /></td>").join("")+"<td><button type=\"button\" data-del-plan=\""+i+"\">Remove</button></td></tr>").join("");
      body.querySelectorAll("[data-p]").forEach(el => { const row=maintenancePlan[Number(el.dataset.i)], key=el.dataset.p; if(el.tagName==="SELECT") el.value=row[key]||(key==="applicability"?"YES":"KM"); el.addEventListener("input",()=>row[key]=el.value); el.addEventListener("change",()=>row[key]=el.value); });
      body.querySelectorAll("[data-del-plan]").forEach(b=>b.onclick=()=>{maintenancePlan.splice(Number(b.dataset.delPlan),1);renderMaintenancePlan();});
    }
    function renderMaintenanceHistory() {
      const body=document.getElementById(uid+"_historyRows"); if(!body)return;
      body.innerHTML=maintenanceHistory.map(r=>"<tr>"+[r.service_date,r.group_code+" / "+r.item_name,r.odometer_km,r.workshop_name,r.parts_cost,r.labour_cost,r.total_cost,r.expense_gl_code,r.next_due_date||r.next_due_km].map(v=>"<td>"+escText(v??"")+"</td>").join("")+"</tr>").join("");
    }
    function fillMaintenanceLists() {
      const gl=document.getElementById(uid+"_glList"), cc=document.getElementById(uid+"_ccList");
      if(gl)gl.innerHTML=(options.EXPENSE_GL||[]).map(x=>"<option value=\""+escText(x.option_value)+"\">").join("");
      if(cc)cc.innerHTML=(options.COST_CENTER||[]).map(x=>"<option value=\""+escText(x.option_value)+"\">").join("");
    }
    async function loadMaintenanceData(vehicleId) {
      const results=await Promise.all([api("/api/vhc-basic/maintenance/"+vehicleId+"/plan"),api("/api/vhc-basic/maintenance/"+vehicleId+"/history")]);
      maintenancePlan=results[0]?.records||[]; maintenanceHistory=results[1]?.records||[]; renderMaintenancePlan(); renderMaintenanceHistory(); fillMaintenanceLists();
    }
    const banner = bindBanner(uid);
    const confirmModal = createConfirmModal(root, uid);
    const showReport = createReportModal(root, uid);
    const combo = makeComboController({
      root, api,
      getOptions: () => options,
      setOptions: o => { options = o; },
      banner
    });
    const att = makeAttachmentController({
      root, uid, formCode: "VHC-03", api, cidFn, banner, confirmModal,
      getVehicleId: () => selectedVehicle?.vehicle_id || null
    });

    bindTcodeSwitcher(root);
    bindExcelBar({ root, uid, api, cidFn, banner, showReport, onImported: () => loadList() });
    if (opts.onClose) document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();

    async function selectVeh(v) {
      selectedVehicle = v;
      document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
      document.getElementById(`${uid}_vcode`).value = v.vehicle_code;
      document.getElementById(`${uid}_tierBadge`).innerHTML = tierBadgeHtml(v.goods_tier);
      document.getElementById(`${uid}_tierCell`).innerHTML = tierBadgeHtml(v.goods_tier);
      picker.setSelected(v, v.goods_tier);
      try {
        const res = await api(`/api/vhc-basic/maintenance/${v.vehicle_id}`);
        const rec = res?.record || {};
        document.getElementById(`${uid}_notes`).value = rec.notes || "";
        document.getElementById(`${uid}_maintGl`).value = rec.maint_expense_gl_code || findCoaOptionByCode(options, "EXPENSE_GL", "5200-001");
        document.getElementById(`${uid}_tyreGl`).value = rec.tyre_expense_gl_code || findCoaOptionByCode(options, "EXPENSE_GL", "5200-002");
        document.getElementById(`${uid}_fuelGl`).value = rec.fuel_expense_gl_code || findCoaOptionByCode(options, "EXPENSE_GL", "5100-003");
        document.getElementById(`${uid}_costCenter`).value = rec.cost_center || "";
        await att.loadForVehicle(v.vehicle_id);
        await loadMaintenanceData(v.vehicle_id);
      } catch (err) {
        banner.show(err.message || "Could not load maintenance note.", "error");
      }
    }

    const picker = makeVehiclePicker({
      uid, getVehicles: () => vehicles,
      summaryEl: document.getElementById(`${uid}_vsummary`),
      onSelect: v => selectVeh(v)
    });

    document.getElementById(`${uid}_form`).addEventListener("submit", async e => {
      e.preventDefault();
      if (!selectedVehicle) return banner.show("Please search and select a Vehicle first.", "error");
      const btn = document.getElementById(`${uid}_saveBtn`);
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/maintenance/${selectedVehicle.vehicle_id}`, {
          notes: document.getElementById(`${uid}_notes`).value || null,
          maint_expense_gl_code: document.getElementById(`${uid}_maintGl`).value || null,
          tyre_expense_gl_code: document.getElementById(`${uid}_tyreGl`).value || null,
          fuel_expense_gl_code: document.getElementById(`${uid}_fuelGl`).value || null,
          cost_center: document.getElementById(`${uid}_costCenter`).value || null
        }, "PUT");
        banner.show(res?.message || "Maintenance note saved.", "success");
      } catch (err) {
        banner.show(err.message || "Could not save maintenance note.", "error");
      } finally { btn.disabled = false; }
    });

    async function loadList() {
      try {
        const res = await api("/api/vhc-basic/init");
        vehicles = res?.vehicles || [];
        options = res?.options || {};
        combo.bindAll();
        fillMaintenanceLists();
        att.bindPickers();
        if (opts.preselectVehicleId) {
          const v = vehicles.find(x => String(x.vehicle_id) === String(opts.preselectVehicleId));
          if (v) { await selectVeh(v); opts.preselectVehicleId = null; }
        } else if (selectedVehicle) {
          const v = vehicles.find(x =>
            String(x.vehicle_id) === String(selectedVehicle.vehicle_id) ||
            (selectedVehicle.vehicle_code && String(x.vehicle_code) === String(selectedVehicle.vehicle_code))
          );
          if (v) await selectVeh(v);
          else {
            selectedVehicle = null;
            picker.setSelected(null);
            document.getElementById(`${uid}_idChip`).textContent = "SELECT ID";
          }
        }
      } catch (err) { banner.show(err.message || "Could not load vehicles.", "error"); }
    }

    document.getElementById(uid+"_addPlan").onclick = () => {
      maintenancePlan.push({group_code:"A · Basic Preventive",item_name:"",applicability:"YES",frequency_type:"KM"});
      renderMaintenancePlan();
    };
    document.getElementById(uid+"_savePlan").onclick = async () => {
      if(!selectedVehicle) return banner.show("Select a vehicle first.","error");
      try {
        const res=await api("/api/vhc-basic/maintenance/"+selectedVehicle.vehicle_id+"/plan",{records:maintenancePlan},"PUT");
        maintenancePlan=res?.records||maintenancePlan; renderMaintenancePlan();
        banner.show(res?.message||"Maintenance plan saved.","success");
      } catch(err){banner.show(err.message||"Could not save maintenance plan.","error");}
    };
    const hParts=document.getElementById(uid+"_hParts"), hLabour=document.getElementById(uid+"_hLabour");
    const updateTotal=()=>{document.getElementById(uid+"_hTotal").value=(Number(hParts.value||0)+Number(hLabour.value||0)).toFixed(2);};
    hParts.addEventListener("input",updateTotal); hLabour.addEventListener("input",updateTotal);
    document.getElementById(uid+"_saveHistory").onclick=async()=>{
      if(!selectedVehicle) return banner.show("Select a vehicle first.","error");
      const payload={
        group_code:document.getElementById(uid+"_hGroup").value.trim(),
        item_name:document.getElementById(uid+"_hItem").value.trim(),
        service_date:document.getElementById(uid+"_hDate").value,
        odometer_km:document.getElementById(uid+"_hKm").value||null,
        workshop_name:document.getElementById(uid+"_hWorkshop").value||null,
        invoice_no:document.getElementById(uid+"_hInvoice").value||null,
        parts_cost:hParts.value||0, labour_cost:hLabour.value||0,
        expense_gl_code:document.getElementById(uid+"_hGl").value||null,
        cost_center:document.getElementById(uid+"_hCC").value||null,
        next_due_date:document.getElementById(uid+"_hNextDate").value||null,
        next_due_km:document.getElementById(uid+"_hNextKm").value||null,
        remarks:document.getElementById(uid+"_hRemarks").value||null
      };
      if(!payload.group_code||!payload.item_name||!payload.service_date) return banner.show("Group, item and service date are required.","error");
      try {
        const res=await api("/api/vhc-basic/maintenance/"+selectedVehicle.vehicle_id+"/history",payload,"POST");
        maintenanceHistory.unshift(res?.record||res?.history||payload);
        renderMaintenanceHistory();
        banner.show(res?.message||"Service entry saved.","success");
        ["_hItem","_hDate","_hKm","_hWorkshop","_hInvoice","_hParts","_hLabour","_hTotal","_hNextDate","_hNextKm","_hRemarks"].forEach(k=>{document.getElementById(uid+k).value="";});
        await loadMaintenanceData(selectedVehicle.vehicle_id);
      } catch(err){banner.show(err.message||"Could not save service entry.","error");}
    };

    document.getElementById(`${uid}_refreshBtn`).onclick = loadList;
    combo.bindAll();
    att.bindPickers();
    if (window.erpShortcuts) {
      window.erpShortcuts.register("VHC-03", root, {
        showStrip: true,
        meta: "VHC-03",
        items: [
          { combo: "Alt+N", label: "Add Plan Row", run: () => document.getElementById(`${uid}_addPlan`)?.click() },
          {
            combo: "Ctrl+S",
            label: "Save",
            run: () => {
              const ae = document.activeElement;
              const planSec = document.getElementById(`${uid}_planRows`)?.closest("section");
              const histSec = document.getElementById(`${uid}_historyRows`)?.closest("section");
              if (ae && histSec?.contains(ae)) document.getElementById(`${uid}_saveHistory`)?.click();
              else if (ae && planSec?.contains(ae)) document.getElementById(`${uid}_savePlan`)?.click();
              else document.getElementById(`${uid}_form`)?.requestSubmit();
            }
          },
          { combo: "Alt+E", label: "Export", run: () => root.querySelector(`[data-xls-exp]`)?.click() },
          { combo: "Alt+I", label: "Import", run: () => root.querySelector(`[data-xls-up]`)?.click() }
        ]
      });
    }
    loadList();
  };

  /* =========================================================
     VHC-04 · VEHICLE ACCOUNTING MASTER
     (Horizontal Chassis + Swappable Body Assets + GL/Costing + EMI + Live Co. Act Sch. II FY Pro-Rata)
     ========================================================= */
  window.erpVehicleAccountingForm = function erpVehicleAccountingForm(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    const cidFn = opts.cid;
    if (!host || !api) return;

    const uid = uidGen("vhc04");
    let state = {
      tab: "form",
      depTab: "COMBINED",
      vehicles: [],
      options: {},
      suppliers: [],
      records: [],
      selectedVehicle: null,
      dealerPartyId: null,
      dealerPartyCode: "",
      hasHypothecation: null,
      hypSyncedFromComp: false,
      salvageManual: false,
      rateManual: false,
      bodyAssets: []
    };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code is-purple">VHC-04</span>
            <h2>Vehicle Accounting Master</h2>
            <span class="vx-id-chip" id="${uid}_idChip">SELECT VEHICLE</span>
            <span id="${uid}_tierBadge"></span>
          </div>
          <div class="vx-actions">
            ${tcodeSwitcherHtml("VHC-04")}
            <button type="button" class="vx-btn erp-refresh-circle-btn" id="${uid}_refreshBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden><span id="${uid}_bannerText"></span><button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button></div>

        <div class="vx-sheet-tabs" role="tablist">
          <button type="button" class="vx-sheet-tab is-active" data-tab="form">01 · ACCOUNTING MASTER</button>
          <button type="button" class="vx-sheet-tab" data-tab="register">REGISTER (<span id="${uid}_regCount">0</span>)</button>
        </div>

        <div id="${uid}_paneForm">
          ${excelBarHtml(uid, "accounting", "VHC-04 Chassis + Body Accounting & Depreciation Excel")}
          <div class="vx-picker" style="margin-top:8px;">
            <div class="vx-picker-row">
              <label for="${uid}_vsearch">Select Vehicle</label>
              <div class="vx-picker-search-wrap">
                <input type="text" id="${uid}_vsearch" name="acct_vehicle_search" class="vx-picker-input" autocomplete="off" placeholder="Search by Vehicle ID, Engine No, Chassis No or Reg No...">
                <div class="vx-picker-menu" id="${uid}_vmenu" hidden></div>
              </div>
            </div>
            <div class="vx-summary-strip" id="${uid}_vsummary" hidden></div>
          </div>

          <form id="${uid}_acctForm" autocomplete="off" novalidate style="margin-top:8px;">
            <div class="vx-sheet-wrap">
              <!-- SECTION 01: HORIZONTAL SINGLE-LINE CHASSIS ACQUISITION -->
              <div class="vx-reg-bar" style="border:0;border-bottom:1px solid #cbd5e1;background:#ede9fe;">
                <span style="font-size:11px;font-weight:800;color:#4c1d95;text-transform:uppercase;letter-spacing:0.04em;">01 · CHASSIS / VEHICLE ACQUISITION (SINGLE-LINE EXCEL ROW)</span>
                <small style="color:#5b21b6;font-weight:700;">Total Chassis Cap.: <b id="${uid}_chassisTotalLbl" class="vx-mono">₹0.00</b></small>
              </div>
              <div class="vx-h-scroll">
                <table class="vx-h-table">
                  <thead>
                    <tr>
                      <th style="width:92px;">PO No.</th>
                      <th style="width:118px;">PO Date</th>
                      <th style="width:92px;">Quot. No.</th>
                      <th style="width:118px;">Quot. Date</th>
                      <th style="width:98px;">Invoice No.</th>
                      <th style="width:118px;">Invoice Date</th>
                      <th style="min-width:170px;">Dealer / Supplier (Party Master)</th>
                      <th class="is-num" style="width:105px;">Basic Cost (₹)</th>
                      <th class="is-num" style="width:100px;">GST/Tax (₹)</th>
                      <th class="is-num" style="width:100px;">Other Cap. (₹)</th>
                      <th class="is-num" style="width:115px;">Total Cap. (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><input type="text" id="${uid}_poNo" name="po_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="PO-001"></td>
                      <td><input type="date" id="${uid}_poDate" name="po_date" class="vx-cell-input" autocomplete="off"></td>
                      <td><input type="text" id="${uid}_quotNo" name="quotation_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="QT-001"></td>
                      <td><input type="date" id="${uid}_quotDate" name="quotation_date" class="vx-cell-input" autocomplete="off"></td>
                      <td><input type="text" id="${uid}_invNo" name="invoice_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="INV-001"></td>
                      <td><input type="date" id="${uid}_invDate" name="invoice_date" class="vx-cell-input" autocomplete="off"></td>
                      <td>
                        <div class="vx-combo">
                          <input type="text" id="${uid}_dealerSearch" name="dealer_supplier_search" class="vx-cell-input" autocomplete="off" placeholder="Search supplier...">
                          <span class="vx-combo-caret" aria-hidden="true">&#9662;</span>
                          <div class="vx-combo-menu" id="${uid}_dealerMenu" hidden></div>
                        </div>
                        <input type="hidden" id="${uid}_dealerName" name="dealer_name" autocomplete="off">
                      </td>
                      <td><input type="number" id="${uid}_cost" name="asset_cost" class="vx-cell-input" step="0.01" min="0" autocomplete="off" placeholder="0.00"></td>
                      <td><input type="number" id="${uid}_chassisGst" name="chassis_gst_cap" class="vx-cell-input" step="0.01" min="0" autocomplete="off" placeholder="0.00"></td>
                      <td><input type="number" id="${uid}_otherCap" name="other_cap_cost" class="vx-cell-input" step="0.01" min="0" autocomplete="off" placeholder="0.00"></td>
                      <td class="vx-h-total" id="${uid}_chassisTotalCell">₹0.00</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="vx-h-substrip">
                <span class="vx-subnote" id="${uid}_dealerMeta" style="padding:0;"></span>
                ${attachSlotHtml(uid, "acct_po", "+ PO Copy")}
                ${attachSlotHtml(uid, "acct_quotation", "+ Quotation")}
                ${attachSlotHtml(uid, "acct_invoice", "+ Tax Invoice")}
              </div>

              <!-- SECTION 02: SWAPPABLE BODY ASSETS (MULTI-ROW HORIZONTAL EXCEL TABLE) -->
              <div class="vx-reg-bar" style="border:0;border-bottom:1px solid #cbd5e1;background:#fef3c7;">
                <span style="font-size:11px;font-weight:800;color:#78350f;text-transform:uppercase;letter-spacing:0.04em;">02 · SWAPPABLE BODY ASSETS (BODY CAN BE REPLACED INDEPENDENTLY OF CHASSIS)</span>
                <div class="vx-actions">
                  <small style="color:#78350f;font-weight:700;">Active Body Total: <b id="${uid}_bodyTotalLbl" class="vx-mono">₹0.00</b></small>
                  <button type="button" class="vx-btn is-sm is-primary" id="${uid}_addBodyBtn">+ Add / Replace Body</button>
                </div>
              </div>
              <div class="vx-h-scroll">
                <table class="vx-h-table is-body">
                  <thead>
                    <tr>
                      <th style="width:66px;text-align:center;">Active?</th>
                      <th style="min-width:125px;">Body Tag / Desc</th>
                      <th style="width:82px;">PO No.</th>
                      <th style="width:112px;">PO Date</th>
                      <th style="width:86px;">Inv No.</th>
                      <th style="width:112px;">Inv Date</th>
                      <th style="min-width:130px;">Fabricator / Supplier</th>
                      <th class="is-num" style="width:92px;">Base (₹)</th>
                      <th class="is-num" style="width:82px;">GST/Tax (₹)</th>
                      <th class="is-num" style="width:82px;">Other (₹)</th>
                      <th class="is-num" style="width:100px;">Total (₹)</th>
                      <th style="width:112px;">Put-to-Use</th>
                      <th class="is-num" style="width:62px;">Life(Y)</th>
                      <th style="width:74px;">Method</th>
                      <th class="is-num" style="width:68px;">Rate %</th>
                      <th style="min-width:170px;">Body Asset GL (COA)</th>
                      <th style="width:46px;text-align:center;">Del</th>
                    </tr>
                  </thead>
                  <tbody id="${uid}_bodyAssetsTbody"></tbody>
                </table>
              </div>
              <div class="vx-h-substrip">
                <small style="color:#64748b;">Tip: Toggle old bodies to <b>NO</b> to archive them without deleting history. Only <b>YES</b> (active) bodies count in Combined Asset Cost &amp; Depreciation.</small>
                ${attachSlotHtml(uid, "acct_body", "+ Body Invoice / PO Copy")}
              </div>

              <!-- SECTION 03: ASSET CLASSIFICATION & GL / COST CENTER LINKS -->
              <table class="vx-excel-table" style="border-top:0;">
                <tbody>
                  <tr class="vx-sec-row"><td colspan="3">03 · ASSET CLASSIFICATION, BALANCE SHEET GL &amp; COST CENTER LINKS (ALL SEARCHABLE &amp; ADDABLE)</td></tr>
                  <tr><td class="vx-sn">01</td><td class="vx-lbl">Asset Classification (Accounting)</td><td>${comboCell(`${uid}_acctClass`, "acct_classification", "ACCT_CLASSIFICATION", "", "Search or add class...")}</td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">02</td><td class="vx-lbl">Asset Classification (Income Tax Act)</td><td>${comboCell(`${uid}_itClass`, "it_classification", "IT_CLASSIFICATION", "", "Search or add IT block...")}</td></tr>
                  <tr><td class="vx-sn">03</td><td class="vx-lbl">Asset Nature</td><td>${comboCell(`${uid}_assetNature`, "asset_nature", "ASSET_NATURE", "", "Owned / Leased / Attached")}</td></tr>
                  <tr class="vx-row-zebra">
                    <td class="vx-sn">04</td><td class="vx-lbl">Asset GL / Ledger Code (COA)</td>
                    <td>
                      <div id="${uid}_glComboHost"></div>
                      <input type="hidden" id="${uid}_glAccountId" name="asset_gl_account_id" value="">
                      <div id="${uid}_glComboFallback">${comboCell(`${uid}_glCode`, "asset_gl_code", "ASSET_GL", "", "e.g. 1510-001 · Commercial Vehicles - Heavy")}</div>
                      <span class="vx-field-hint">Balance Sheet Fixed Asset Ledger — synced live from Finance Chart of Accounts (GL-01).</span>
                    </td>
                  </tr>
                  <tr>
                    <td class="vx-sn">05</td><td class="vx-lbl">Accumulated Dep. GL (COA)</td>
                    <td>${comboCell(`${uid}_accumDepGl`, "accum_dep_gl_code", "ASSET_GL", "", "e.g. 1519-001 · Accumulated Depreciation - Vehicles")}</td>
                  </tr>
                  <tr class="vx-row-zebra">
                    <td class="vx-sn">06</td><td class="vx-lbl">Depreciation Expense GL (COA)</td>
                    <td>${comboCell(`${uid}_depExpGl`, "dep_expense_gl_code", "EXPENSE_GL", "", "e.g. 5300-003 · Depreciation - Commercial Vehicles")}</td>
                  </tr>
                  <tr>
                    <td class="vx-sn">07</td><td class="vx-lbl">Cost Center / Department</td>
                    <td>${comboCell(`${uid}_costCenter`, "cost_center", "COST_CENTER", "", "e.g. Fleet Ops — West")}<span class="vx-field-hint">Tracks vehicle profitability, depreciation expense &amp; department-wise costing.</span></td>
                  </tr>
                  <tr class="vx-row-zebra">
                    <td class="vx-sn">06</td><td class="vx-lbl">Put-to-Use / Capitalisation Date</td>
                    <td><input type="date" id="${uid}_ptuDate" name="put_to_use_date" class="vx-cell-input" autocomplete="off"><span class="vx-date-hint" id="${uid}_ptuDateHint"></span></td>
                  </tr>
                  <tr>
                    <td class="vx-sn">07</td><td class="vx-lbl">Salvage / Residual Value (₹ &amp; %)</td>
                    <td>
                      <div class="vx-inline-flex" style="padding:0;gap:6px;">
                        <input type="number" id="${uid}_salvagePct" name="salvage_pct" class="vx-cell-input vx-mono" style="width:82px;text-align:right;border-right:1px solid #cbd5e1;" step="0.1" min="0" max="100" value="5" autocomplete="off" title="Salvage %">
                        <span style="font-size:11px;font-weight:700;color:#475569;">%</span>
                        <input type="number" id="${uid}_salvage" name="salvage_value" class="vx-cell-input vx-mono" style="flex:1;min-width:130px;" step="0.01" min="0" autocomplete="off" placeholder="Auto 5% of total chassis cost">
                        <button type="button" class="vx-chip-btn" id="${uid}_salvage5Btn" style="margin-right:6px;">Reset 5%</button>
                      </div>
                      <span class="vx-warn-inline" id="${uid}_salvageWarn" hidden>Companies Act Sch. II: Salvage normally capped at 5% — disclose reason in notes if higher.</span>
                    </td>
                  </tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">A3</td><td class="vx-lbl">Capitalisation / Asset Schedule Doc</td><td>${attachSlotHtml(uid, "acct_asset", "+ Upload Asset Doc")}</td></tr>

                  <!-- SECTION 04: HYPOTHECATION, LOAN & EMI ESTIMATOR -->
                  <tr class="vx-sec-row is-amber"><td colspan="3">04 · HYPOTHECATION, LOAN &amp; LIVE EMI ESTIMATOR</td></tr>
                  <tr><td class="vx-sn">08</td><td class="vx-lbl">Hypothecation / On Loan? <span class="vx-sync-tag" id="${uid}_hypSyncTag" hidden>Synced from VHC-02</span></td><td>${ynCell(`${uid}_hyp`, null, "data-hyp", true)}</td></tr>
                </tbody>
                <tbody id="${uid}_loanBody" hidden>
                  <tr><td class="vx-sn">09</td><td class="vx-lbl">Loan Giver / Financier Name</td><td><input type="text" id="${uid}_lender" name="lender_name" class="vx-cell-input" autocomplete="off" placeholder="Bank / NBFC name"></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">10</td><td class="vx-lbl">Loan Agreement Number</td><td><input type="text" id="${uid}_loanAgrNo" name="loan_agreement_no" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Enter loan agreement number"></td></tr>
                  <tr><td class="vx-sn">11</td><td class="vx-lbl">Loan Agreement Date</td><td><input type="date" id="${uid}_loanAgrDate" name="loan_agreement_date" class="vx-cell-input" autocomplete="off"><span class="vx-date-hint" id="${uid}_loanAgrDateHint"></span></td></tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">12</td><td class="vx-lbl">Loan Liability GL (COA)</td><td>${comboCell(`${uid}_loanGl`, "loan_liability_gl_code", "LIABILITY_GL", "", "e.g. 2200-001 · Vehicle Term Loan / Hypothecation")}</td></tr>
                  <tr><td class="vx-sn">13</td><td class="vx-lbl">Loan Account Link / Ref</td><td><input type="text" id="${uid}_loanRef" name="loan_account_ref" class="vx-cell-input vx-mono" autocomplete="off" placeholder="Bank Loan A/C reference"></td></tr>
                  <tr class="vx-row-zebra">
                    <td class="vx-sn">14</td><td class="vx-lbl">Loan Amount / Rate % / Tenure (M)</td>
                    <td>
                      <div class="vx-inline-flex" style="padding:2px 6px;">
                        <input type="number" id="${uid}_loanAmt" name="loan_amount" class="vx-cell-input vx-mono" style="width:155px;border:1px solid #cbd5e1;border-radius:3px;" step="0.01" min="0" autocomplete="off" placeholder="Principal ₹">
                        <input type="number" id="${uid}_loanRate" name="loan_interest_rate" class="vx-cell-input vx-mono" style="width:105px;border:1px solid #cbd5e1;border-radius:3px;" step="0.05" min="0" max="60" autocomplete="off" placeholder="Int % p.a.">
                        <input type="number" id="${uid}_loanTenure" name="loan_tenure_months" class="vx-cell-input vx-mono" style="width:105px;border:1px solid #cbd5e1;border-radius:3px;" step="1" min="1" max="360" autocomplete="off" placeholder="Months">
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td colspan="3" style="padding:0;">
                      <div class="vx-emi-strip">
                        <div class="vx-emi-box"><small>Estimated Monthly EMI</small><strong id="${uid}_emiMonthly">—</strong></div>
                        <div class="vx-emi-box"><small>Total Interest Payable</small><strong id="${uid}_emiInterest">—</strong></div>
                        <div class="vx-emi-box"><small>Total Loan Payable</small><strong id="${uid}_emiTotal">—</strong></div>
                      </div>
                    </td>
                  </tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">A4</td><td class="vx-lbl">Loan Agreement Attachment</td><td>${attachSlotHtml(uid, "acct_loan", "+ Upload Loan Doc")}</td></tr>
                </tbody>

                <!-- SECTION 05: DEPRECIATION SETUP -->
                <tbody>
                  <tr class="vx-sec-row is-green"><td colspan="3">05 · COMPANIES ACT 2013 SCHEDULE II &amp; INCOME TAX ACT DEPRECIATION ENGINE</td></tr>
                  <tr>
                    <td class="vx-sn">14</td><td class="vx-lbl">Chassis Depreciation Method</td>
                    <td><div class="vx-inline-flex"><button type="button" class="vx-chip-btn is-on" data-method="SLM">SLM (Straight Line)</button><button type="button" class="vx-chip-btn" data-method="WDV">WDV (Written Down Value)</button></div><input type="hidden" id="${uid}_depMethod" name="dep_method" value="SLM" autocomplete="off"></td>
                  </tr>
                  <tr class="vx-row-zebra"><td class="vx-sn">15</td><td class="vx-lbl">Chassis Useful Life (Years)</td><td><input type="number" id="${uid}_life" name="useful_life_years" class="vx-cell-input vx-mono" step="0.5" min="0.5" max="100" value="8" autocomplete="off"></td></tr>
                  <tr>
                    <td class="vx-sn">16</td><td class="vx-lbl">Companies Act Dep. Rate (% p.a.)</td>
                    <td><div class="vx-inline-flex" style="padding:0;"><input type="number" id="${uid}_caRate" name="companies_act_dep_rate" class="vx-cell-input vx-mono" style="flex:1;" step="0.01" min="0" max="100" autocomplete="off" placeholder="Auto-calculated"><button type="button" class="vx-chip-btn" id="${uid}_caAutoBtn" style="margin-right:6px;">Auto Calc</button></div></td>
                  </tr>
                  <tr class="vx-row-zebra">
                    <td class="vx-sn">17</td><td class="vx-lbl">Income Tax Dep. Rate (% p.a.)</td>
                    <td><div class="vx-inline-flex" style="padding:0;"><input type="number" id="${uid}_itRate" name="it_dep_rate" class="vx-cell-input vx-mono" style="width:120px;" step="0.01" min="0" max="100" value="30" autocomplete="off"><button type="button" class="vx-chip-btn" data-it-rate="30">30% Hiring</button><button type="button" class="vx-chip-btn" data-it-rate="15">15% General</button><button type="button" class="vx-chip-btn" data-it-rate="40">40% EV</button></div><span class="vx-subnote" id="${uid}_itRuleNote">Put-to-Use &lt; 180 days in FY → 50% rate in Year 1 (auto-detected from Put-to-Use Date).</span></td>
                  </tr>
                </tbody>
              </table>

              <div class="vx-kpi-strip is-5" id="${uid}_kpiStrip">
                <div class="vx-kpi-box"><small>Total Combined Cap.</small><strong id="${uid}_kpiCombined">—</strong><span id="${uid}_kpiSplitLbl">Chassis + Body</span></div>
                <div class="vx-kpi-box"><small>FY Yr-1 Pro-Rata Days</small><strong id="${uid}_kpiDays">—</strong><span id="${uid}_kpiFyLbl">Full 365d</span></div>
                <div class="vx-kpi-box"><small>FY Yr-1 Co. Act Dep.</small><strong id="${uid}_kpiYr1">—</strong><span id="${uid}_kpiMethodLbl">SLM · 8 yrs</span></div>
                <div class="vx-kpi-box"><small>Monthly Dep. (Yr-1)</small><strong id="${uid}_kpiMon">—</strong><span>Pro-rata monthly</span></div>
                <div class="vx-kpi-box"><small>FY Yr-1 IT Act Dep.</small><strong id="${uid}_kpiIt">—</strong><span id="${uid}_kpiItLbl">100% / 50% rule</span></div>
              </div>

              <div class="vx-dep-tabs" role="tablist">
                <button type="button" class="vx-dep-tab" data-dep-tab="CHASSIS">CHASSIS</button>
                <button type="button" class="vx-dep-tab" data-dep-tab="BODY">ACTIVE BODY</button>
                <button type="button" class="vx-dep-tab is-active" data-dep-tab="COMBINED">COMBINED TOTAL</button>
              </div>
              <div class="vx-dep-wrap">
                <table class="vx-dep-table">
                  <thead><tr><th style="width:92px;">FY / Year</th><th style="width:66px;">Days</th><th>Opening WDV (₹)</th><th>Annual Dep. (₹)</th><th>Monthly Dep. (₹)</th><th>Closing WDV (₹)</th></tr></thead>
                  <tbody id="${uid}_depBody"><tr class="vx-dep-empty"><td colspan="6">Enter Chassis Cost (and optional Body Assets) to preview live Companies Act Sch. II pro-rata depreciation schedule.</td></tr></tbody>
                </table>
              </div>

              <table class="vx-excel-table" style="border-top:0;">
                <tbody><tr><td class="vx-sn">18</td><td class="vx-lbl">Accounting Notes</td><td><textarea id="${uid}_notes" name="accounting_notes" class="vx-cell-textarea" autocomplete="off" placeholder="Additional accounting / audit / salvage remarks..."></textarea></td></tr></tbody>
              </table>
            </div>

            <div class="vx-foot">
              <small>Dealer dropdown reads active <strong>Party Master (PRT-01)</strong>. Hypothecation syncs from <strong>VHC-02</strong>. Swappable body history preserved.</small>
              <button type="submit" class="vx-btn is-primary" id="${uid}_saveBtn">Save Accounting Master</button>
            </div>
          </form>
        </div>

        <div id="${uid}_paneRegister" hidden>
          <div class="vx-sheet-wrap vx-reg-scroll">
            <table class="vx-excel-table" id="${uid}_regTable">
              <thead><tr><th class="bs-check-col"><input type="checkbox" class="bs-check bs-check-all" aria-label="Select all accounting records"></th><th>Vehicle ID</th><th>PO / Invoice</th><th>Dealer / Supplier</th><th>Asset GL (COA)</th><th>Chassis + Body (₹)</th><th>Method / Life</th><th>Co. Act %</th><th>IT %</th><th>Loan</th><th style="width:80px;">Open</th></tr></thead>
              <tbody id="${uid}_regBody"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    const root = document.getElementById(`${uid}_root`);
    const banner = bindBanner(uid);
    const confirmModal = createConfirmModal(root, uid);
    const showReport = createReportModal(root, uid);
    const combo = makeComboController({
      root, api,
      getOptions: () => state.options,
      setOptions: o => { state.options = o; },
      banner
    });
    const att = makeAttachmentController({
      root, uid, formCode: "VHC-04", api, cidFn, banner, confirmModal,
      getVehicleId: () => state.selectedVehicle?.vehicle_id || null
    });
    const regBulk = window.erpBulkSelect?.create({
      unit: "vehicle",
      title: "Delete Selected Vehicles",
      hint: "For bulk delete only (Excel upload uses the Upload Excel button).",
      note: "Selected vehicles will be soft-deleted (deactivated) along with their accounting register visibility.",
      onDelete: async ids => {
        const idSet = new Set(ids.map(String));
        banner.show(`Deleting ${ids.length} vehicle(s)...`, "info");
        try {
          const res = await api("/api/vhc-basic/bulk-delete", { ids }, "POST");
          const msg = res?.message || `Deleted ${res?.deletedCount ?? res?.deleted_count ?? ids.length} vehicle(s).`;
          if (state.selectedVehicle && idSet.has(String(state.selectedVehicle.vehicle_id))) {
            state.selectedVehicle = null;
            picker.setSelected(null);
            document.getElementById(`${uid}_idChip`).textContent = "SELECT ID";
          }
          banner.show(msg, "success");
          try { await refresh(); } catch {}
          banner.show(msg, "success");
        } catch (err) {
          banner.show(err.message || "Bulk delete failed.", "error");
          return false;
        }
      }
    });

    bindTcodeSwitcher(root);
    bindExcelBar({ root, uid, api, cidFn, banner, showReport, onImported: () => refresh() });
    if (opts.onClose) document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();

    function switchTab(tab) {
      state.tab = tab;
      root.querySelectorAll(".vx-sheet-tab").forEach(b => b.classList.toggle("is-active", b.dataset.tab === tab));
      document.getElementById(`${uid}_paneForm`).hidden = tab !== "form";
      document.getElementById(`${uid}_paneRegister`).hidden = tab !== "register";
      if (tab === "register") renderRegister();
    }
    root.querySelectorAll(".vx-sheet-tab").forEach(b => { b.onclick = () => switchTab(b.dataset.tab); });

    root.querySelectorAll("[data-dep-tab]").forEach(btn => {
      btn.onclick = () => {
        state.depTab = btn.dataset.depTab;
        root.querySelectorAll("[data-dep-tab]").forEach(b => b.classList.toggle("is-active", b === btn));
        recalcDepreciation(false, false);
      };
    });

    const ptuDateEl = document.getElementById(`${uid}_ptuDate`);
    const loanAgrDateEl = document.getElementById(`${uid}_loanAgrDate`);
    ptuDateEl.addEventListener("change", () => {
      const info = getFyInfo(ptuDateEl.value);
      document.getElementById(`${uid}_ptuDateHint`).textContent = ptuDateEl.value
        ? `${fmtDate(ptuDateEl.value)}${info ? ` · ${info.fyLabel} (${info.daysRemaining}/${info.daysInFy} days remaining${info.isHalfYearIT ? " · IT <180d Half-Yr Rule" : ""})` : ""}`
        : "";
      recalcDepreciation(false, false);
    });
    loanAgrDateEl.addEventListener("change", () => {
      document.getElementById(`${uid}_loanAgrDateHint`).textContent = fmtDate(loanAgrDateEl.value);
    });

    function updateHypUI() {
      document.getElementById(`${uid}_hyp_grp`).querySelectorAll("[data-hyp]").forEach(btn => {
        const val = btn.dataset.hyp === "YES" ? true : btn.dataset.hyp === "NO" ? false : null;
        btn.classList.toggle("is-on", val === state.hasHypothecation);
      });
      document.getElementById(`${uid}_loanBody`).hidden = state.hasHypothecation !== true;
      document.getElementById(`${uid}_hypSyncTag`).hidden = !state.hypSyncedFromComp;
    }
    root.querySelectorAll("[data-hyp]").forEach(btn => {
      btn.onclick = () => { state.hasHypothecation = btn.dataset.hyp === "YES" ? true : btn.dataset.hyp === "NO" ? false : null; state.hypSyncedFromComp = false; updateHypUI(); };
    });

    function updateEmi() {
      const res = computeLoanEmi(
        document.getElementById(`${uid}_loanAmt`).value,
        document.getElementById(`${uid}_loanRate`).value,
        document.getElementById(`${uid}_loanTenure`).value
      );
      document.getElementById(`${uid}_emiMonthly`).textContent = res ? fmtMoney(res.emi) : "—";
      document.getElementById(`${uid}_emiInterest`).textContent = res ? fmtMoney(res.totalInterest) : "—";
      document.getElementById(`${uid}_emiTotal`).textContent = res ? fmtMoney(res.totalPayable) : "—";
    }
    ["loanAmt", "loanRate", "loanTenure"].forEach(id => {
      document.getElementById(`${uid}_${id}`).addEventListener("input", updateEmi);
    });

    const dealerInput = document.getElementById(`${uid}_dealerSearch`);
    const dealerMenu = document.getElementById(`${uid}_dealerMenu`);
    const dealerMeta = document.getElementById(`${uid}_dealerMeta`);
    const dealerNameEl = document.getElementById(`${uid}_dealerName`);

    function renderDealerMenu(q) {
      const ql = String(q || "").trim().toLowerCase();
      const list = ql ? state.suppliers.filter(s => [s.party_code, s.legal_name, s.trade_name].some(x => String(x || "").toLowerCase().includes(ql))) : state.suppliers;
      dealerMenu.innerHTML = list.length
        ? list.slice(0, 60).map(s => `<button type="button" class="vx-combo-opt" data-pid="${esc(s.party_id)}"><span><b>${esc(s.party_code)}</b> · ${esc(s.legal_name)}</span>${Array.isArray(s.roles) && s.roles.includes("SUPPLIER") ? `<span class="vx-combo-meta">SUPPLIER</span>` : ""}</button>`).join("")
        : `<div style="padding:7px 9px;font-size:11px;color:#64748b;">No matching parties — type dealer name manually.</div>`;
      dealerMenu.hidden = false;
      dealerMenu.querySelectorAll("[data-pid]").forEach(btn => {
        btn.addEventListener("mousedown", e => {
          e.preventDefault();
          const s = state.suppliers.find(x => String(x.party_id) === String(btn.dataset.pid));
          if (s) {
            state.dealerPartyId = s.party_id; state.dealerPartyCode = s.party_code;
            dealerInput.value = `${s.party_code} — ${s.legal_name}`;
            dealerNameEl.value = s.legal_name;
            dealerMeta.textContent = `Linked Party ID #${s.party_id} (${s.party_code})`;
            dealerMenu.hidden = true;
          }
        });
      });
    }
    dealerInput.addEventListener("focus", () => { combo.closeAll(); renderDealerMenu(dealerInput.value.includes("—") ? "" : dealerInput.value); });
    dealerInput.addEventListener("input", () => {
      dealerNameEl.value = dealerInput.value.includes("—") ? dealerInput.value.split("—").slice(1).join("—").trim() : dealerInput.value;
      if (!dealerInput.value.trim()) { state.dealerPartyId = null; state.dealerPartyCode = ""; dealerMeta.textContent = ""; }
      renderDealerMenu(dealerInput.value);
    });
    dealerInput.addEventListener("blur", () => { setTimeout(() => { dealerMenu.hidden = true; }, 170); });

    // Swappable Body Assets Table Renderer
    function calcBodyTotal(b) {
      return Number(((Number(b.base_cost) || 0) + (Number(b.gst_cap) || 0) + (Number(b.other_cost) || 0)).toFixed(2));
    }

    function renderBodyAssets() {
      const tb = document.getElementById(`${uid}_bodyAssetsTbody`);
      if (!state.bodyAssets.length) {
        tb.innerHTML = `<tr><td colspan="17" class="vx-empty" style="padding:12px !important;">No body asset added yet. Click <strong>+ Add / Replace Body</strong> to record a separate body purchase &amp; useful life.</td></tr>`;
        document.getElementById(`${uid}_bodyTotalLbl`).textContent = "₹0.00";
        return;
      }
      tb.innerHTML = state.bodyAssets.map((b, i) => {
        const tot = calcBodyTotal(b);
        const autoRate = tot > 0 ? computeCompaniesActRate(b.dep_method || "SLM", tot, tot * 0.05, b.useful_life_years || 8) : null;
        const rateDisp = (b.dep_rate !== null && b.dep_rate !== undefined && b.dep_rate !== "") ? b.dep_rate : (autoRate ?? "");
        const active = b.is_active !== false;
        return `
          <tr class="${active ? "" : "vx-body-archived"}" data-bidx="${i}">
            <td class="vx-h-act">
              <button type="button" class="vx-yn-btn ${active ? "is-yes is-on" : "is-no is-on"}" data-btoggle="${i}" style="padding:2px 7px;font-size:9.5px;">${active ? "YES" : "OLD"}</button>
            </td>
            <td><input type="text" id="${uid}_ba_lbl_${i}" name="ba_label_${i}" class="vx-cell-input" autocomplete="off" data-bf="${i}:body_label" value="${esc(b.body_label || "")}" placeholder="Body #${i + 1}"></td>
            <td><input type="text" id="${uid}_ba_po_${i}" name="ba_po_no_${i}" class="vx-cell-input vx-mono" autocomplete="off" data-bf="${i}:po_no" value="${esc(b.po_no || "")}" placeholder="PO"></td>
            <td><input type="date" id="${uid}_ba_pod_${i}" name="ba_po_date_${i}" class="vx-cell-input" autocomplete="off" data-bf="${i}:po_date" value="${esc(b.po_date || "")}"></td>
            <td><input type="text" id="${uid}_ba_inv_${i}" name="ba_inv_no_${i}" class="vx-cell-input vx-mono" autocomplete="off" data-bf="${i}:invoice_no" value="${esc(b.invoice_no || "")}" placeholder="INV"></td>
            <td><input type="date" id="${uid}_ba_invd_${i}" name="ba_inv_date_${i}" class="vx-cell-input" autocomplete="off" data-bf="${i}:invoice_date" value="${esc(b.invoice_date || "")}"></td>
            <td><input type="text" id="${uid}_ba_sup_${i}" name="ba_dealer_${i}" class="vx-cell-input" autocomplete="off" data-bf="${i}:dealer_name" value="${esc(b.dealer_name || "")}" placeholder="Fabricator name"></td>
            <td><input type="number" id="${uid}_ba_base_${i}" name="ba_base_${i}" class="vx-cell-input" step="0.01" min="0" autocomplete="off" data-bf="${i}:base_cost" value="${esc(b.base_cost ?? "")}" placeholder="0"></td>
            <td><input type="number" id="${uid}_ba_gst_${i}" name="ba_gst_${i}" class="vx-cell-input" step="0.01" min="0" autocomplete="off" data-bf="${i}:gst_cap" value="${esc(b.gst_cap ?? "")}" placeholder="0"></td>
            <td><input type="number" id="${uid}_ba_oth_${i}" name="ba_oth_${i}" class="vx-cell-input" step="0.01" min="0" autocomplete="off" data-bf="${i}:other_cost" value="${esc(b.other_cost ?? "")}" placeholder="0"></td>
            <td class="vx-h-total" id="${uid}_ba_tot_${i}">${fmtMoney(tot)}</td>
            <td><input type="date" id="${uid}_ba_ptu_${i}" name="ba_ptu_${i}" class="vx-cell-input" autocomplete="off" data-bf="${i}:put_to_use_date" value="${esc(b.put_to_use_date || "")}"></td>
            <td><input type="number" id="${uid}_ba_life_${i}" name="ba_life_${i}" class="vx-cell-input" step="0.5" min="0.5" max="100" autocomplete="off" data-bf="${i}:useful_life_years" value="${esc(b.useful_life_years ?? 8)}"></td>
            <td class="vx-h-act">
              <button type="button" class="vx-chip-btn" data-bmeth="${i}" style="font-size:9.5px;">${b.dep_method === "WDV" ? "WDV" : "SLM"}</button>
            </td>
            <td><input type="number" id="${uid}_ba_rate_${i}" name="ba_rate_${i}" class="vx-cell-input" step="0.01" min="0" max="100" autocomplete="off" data-bf="${i}:dep_rate" value="${esc(rateDisp)}" placeholder="Auto"></td>
            <td class="vx-comp-gl-cell">${comboCell(`${uid}_ba_gl_${i}`, `ba_gl_${i}`, "ASSET_GL", b.asset_gl_code || "", "Body Asset GL...")}</td>
            <td class="vx-h-act"><button type="button" class="vx-comp-del-btn" data-bdel="${i}" title="Delete row">&times;</button></td>
          </tr>`;
      }).join("");

      tb.querySelectorAll("[data-btoggle]").forEach(btn => {
        btn.onclick = () => {
          const i = Number(btn.dataset.btoggle);
          state.bodyAssets[i].is_active = state.bodyAssets[i].is_active === false;
          renderBodyAssets();
          recalcDepreciation(false, false);
        };
      });
      tb.querySelectorAll("[data-bmeth]").forEach(btn => {
        btn.onclick = () => {
          const i = Number(btn.dataset.bmeth);
          const b = state.bodyAssets[i];
          b.dep_method = b.dep_method === "WDV" ? "SLM" : "WDV";
          const tot = calcBodyTotal(b);
          b.dep_rate = tot > 0 ? computeCompaniesActRate(b.dep_method, tot, tot * 0.05, b.useful_life_years || 8) : null;
          renderBodyAssets();
          recalcDepreciation(false, false);
        };
      });
      tb.querySelectorAll("[data-bdel]").forEach(btn => {
        btn.onclick = () => {
          const i = Number(btn.dataset.bdel);
          state.bodyAssets.splice(i, 1);
          renderBodyAssets();
          recalcDepreciation(false, false);
        };
      });
      tb.querySelectorAll("[data-bf]").forEach(inp => {
        const [iStr, field] = inp.dataset.bf.split(":");
        const i = Number(iStr);
        const ev = inp.type === "date" ? "change" : "input";
        inp.addEventListener(ev, () => {
          state.bodyAssets[i][field] = inp.value;
          if (["base_cost", "gst_cap", "other_cost", "useful_life_years"].includes(field)) {
            const tot = calcBodyTotal(state.bodyAssets[i]);
            const cell = document.getElementById(`${uid}_ba_tot_${i}`);
            if (cell) cell.textContent = fmtMoney(tot);
            if (tot > 0 && (field === "useful_life_years" || state.bodyAssets[i].dep_rate === null || state.bodyAssets[i].dep_rate === "")) {
              const r = computeCompaniesActRate(state.bodyAssets[i].dep_method || "SLM", tot, tot * 0.05, state.bodyAssets[i].useful_life_years || 8);
              state.bodyAssets[i].dep_rate = r;
              const rEl = document.getElementById(`${uid}_ba_rate_${i}`);
              if (rEl && field === "useful_life_years") rEl.value = r ?? "";
            }
          }
          recalcDepreciation(false, false);
        });
      });

      tb.querySelectorAll("input[id^='" + uid + "_ba_gl_']").forEach(inp => {
        const i = Number(inp.id.replace(`${uid}_ba_gl_`, ""));
        const sync = () => { if (state.bodyAssets[i]) state.bodyAssets[i].asset_gl_code = inp.value; };
        inp.addEventListener("change", sync);
        inp.addEventListener("input", sync);
      });
      combo.bindAll();

      const activeTotal = state.bodyAssets.filter(b => b.is_active !== false).reduce((s, b) => s + calcBodyTotal(b), 0);
      document.getElementById(`${uid}_bodyTotalLbl`).textContent = fmtMoney(activeTotal);
    }

    document.getElementById(`${uid}_addBodyBtn`).onclick = () => {
      state.bodyAssets.push({
        id: `BODY-${state.bodyAssets.length + 1}`,
        is_active: true,
        body_label: state.bodyAssets.length === 0 ? "Original Body" : `Replacement Body #${state.bodyAssets.length + 1}`,
        po_no: "", po_date: "", invoice_no: "", invoice_date: "", dealer_name: "",
        base_cost: "", gst_cap: "", other_cost: "",
        put_to_use_date: ptuDateEl.value || "",
        useful_life_years: 8, dep_method: "SLM", dep_rate: "",
        asset_gl_code: findCoaOptionByCode(state.options, "ASSET_GL", "1510-001")
      });
      renderBodyAssets();
      recalcDepreciation(false, false);
    };

    const costEl = document.getElementById(`${uid}_cost`);
    const gstEl = document.getElementById(`${uid}_chassisGst`);
    const othEl = document.getElementById(`${uid}_otherCap`);
    const salvageEl = document.getElementById(`${uid}_salvage`);
    const salvagePctEl = document.getElementById(`${uid}_salvagePct`);
    const lifeEl = document.getElementById(`${uid}_life`);
    const caRateEl = document.getElementById(`${uid}_caRate`);
    const itRateEl = document.getElementById(`${uid}_itRate`);
    const methodEl = document.getElementById(`${uid}_depMethod`);

    function recalcDepreciation(forceAutoSalvage = false, forceAutoRate = false) {
      const chassisTotal = Number(((Number(costEl.value) || 0) + (Number(gstEl.value) || 0) + (Number(othEl.value) || 0)).toFixed(2));
      const hasChassis = chassisTotal > 0;
      document.getElementById(`${uid}_chassisTotalCell`).textContent = fmtMoney(chassisTotal);
      document.getElementById(`${uid}_chassisTotalLbl`).textContent = fmtMoney(chassisTotal);

      if (hasChassis && (forceAutoSalvage || (!state.salvageManual && salvageEl.value === ""))) {
        const pct = Number(salvagePctEl.value || 5);
        salvageEl.value = ((chassisTotal * pct) / 100).toFixed(2);
      }
      const salvage = Number(salvageEl.value || 0);
      const effSalvPct = hasChassis ? (salvage / chassisTotal) * 100 : Number(salvagePctEl.value || 5);
      document.getElementById(`${uid}_salvageWarn`).hidden = !(hasChassis && effSalvPct > 5.05);

      const life = Number(lifeEl.value || 0);
      const method = methodEl.value || "SLM";
      const autoRate = computeCompaniesActRate(method, chassisTotal, salvage, life);
      if ((forceAutoRate || !state.rateManual) && autoRate !== null) caRateEl.value = autoRate.toFixed(2);
      const caRate = Number(caRateEl.value || 0);
      const itRate = Number(itRateEl.value || 0);

      const chassisSched = buildDepSchedule(method, chassisTotal, salvage, life, caRate, ptuDateEl.value);
      const activeBodies = state.bodyAssets.filter(b => b.is_active !== false);
      const activeBodyTotal = activeBodies.reduce((s, b) => s + calcBodyTotal(b), 0);
      document.getElementById(`${uid}_bodyTotalLbl`).textContent = fmtMoney(activeBodyTotal);

      const bodyScheds = activeBodies.map(b => {
        const tot = calcBodyTotal(b);
        if (tot <= 0) return [];
        const bSalv = tot * 0.05;
        const bLife = Number(b.useful_life_years || 8);
        const bMeth = b.dep_method === "WDV" ? "WDV" : "SLM";
        const bRate = (b.dep_rate !== "" && b.dep_rate !== null && b.dep_rate !== undefined)
          ? Number(b.dep_rate)
          : (computeCompaniesActRate(bMeth, tot, bSalv, bLife) || 0);
        return buildDepSchedule(bMeth, tot, bSalv, bLife, bRate, b.put_to_use_date || ptuDateEl.value);
      });

      const bodyMerged = mergeDepSchedules(bodyScheds);
      const combinedSched = mergeDepSchedules([chassisSched, ...bodyScheds]);
      const combinedTotal = chassisTotal + activeBodyTotal;

      document.getElementById(`${uid}_kpiCombined`).textContent = combinedTotal > 0 ? fmtMoney(combinedTotal) : "—";
      document.getElementById(`${uid}_kpiSplitLbl`).textContent = `C: ₹${Math.round(chassisTotal).toLocaleString("en-IN")} + B: ₹${Math.round(activeBodyTotal).toLocaleString("en-IN")}`;

      const fyInfo = getFyInfo(ptuDateEl.value);
      document.getElementById(`${uid}_kpiDays`).textContent = fyInfo ? `${fyInfo.daysRemaining}d` : "365d";
      document.getElementById(`${uid}_kpiFyLbl`).textContent = fyInfo ? `${fyInfo.fyLabel} (of ${fyInfo.daysInFy}d)` : "Enter Put-to-Use Date";

      const displaySched = state.depTab === "CHASSIS" ? chassisSched : state.depTab === "BODY" ? bodyMerged : combinedSched;
      document.getElementById(`${uid}_kpiMethodLbl`).textContent = `${state.depTab} · ${method} ${caRate || 0}%`;

      if (displaySched.length) {
        document.getElementById(`${uid}_kpiYr1`).textContent = fmtMoney(displaySched[0].annual);
        document.getElementById(`${uid}_kpiMon`).textContent = fmtMoney(displaySched[0].monthly);
        document.getElementById(`${uid}_depBody`).innerHTML = displaySched.map(r => `
          <tr>
            <td>${esc(r.fyLabel)}</td>
            <td>${esc(r.days)}</td>
            <td>${fmtMoney(r.opening)}</td>
            <td>${fmtMoney(r.annual)}</td>
            <td>${fmtMoney(r.monthly)}</td>
            <td>${fmtMoney(r.closing)}</td>
          </tr>`).join("");
      } else {
        document.getElementById(`${uid}_kpiYr1`).textContent = "—";
        document.getElementById(`${uid}_kpiMon`).textContent = "—";
        document.getElementById(`${uid}_depBody`).innerHTML = `<tr class="vx-dep-empty"><td colspan="6">Enter ${state.depTab === "BODY" ? "Active Body Cost" : "Chassis Cost"} &amp; Useful Life to preview live schedule.</td></tr>`;
      }

      if (combinedTotal > 0 && itRate > 0) {
        const isHalf = Boolean(fyInfo && fyInfo.isHalfYearIT);
        const itFull = (combinedTotal * itRate) / 100;
        const itYr1 = isHalf ? itFull / 2 : itFull;
        document.getElementById(`${uid}_kpiIt`).textContent = fmtMoney(itYr1);
        document.getElementById(`${uid}_kpiItLbl`).textContent = isHalf ? `50% Half-Yr (<180d)` : `100% Full Yr (≥180d)`;
        document.getElementById(`${uid}_itRuleNote`).textContent = isHalf
          ? `Detected ${fyInfo.daysRemaining} days in ${fyInfo.fyLabel} (< 180 days) → 50% Income Tax depreciation applied automatically.`
          : `Income Tax Act: Put-to-Use < 180 days in FY → 50% rate in Year 1; ≥ 180 days → 100% rate.`;
      } else {
        document.getElementById(`${uid}_kpiIt`).textContent = "—";
        document.getElementById(`${uid}_kpiItLbl`).textContent = "100% / 50% rule";
      }
    }

    function setMethodUI(m) {
      methodEl.value = m;
      root.querySelectorAll("[data-method]").forEach(b => b.classList.toggle("is-on", b.dataset.method === m));
    }
    root.querySelectorAll("[data-method]").forEach(b => { b.onclick = () => { setMethodUI(b.dataset.method); state.rateManual = false; recalcDepreciation(false, true); }; });
    root.querySelectorAll("[data-it-rate]").forEach(b => { b.onclick = () => { itRateEl.value = b.dataset.itRate; recalcDepreciation(false, false); }; });
    [costEl, gstEl, othEl].forEach(el => el.addEventListener("input", () => recalcDepreciation(false, false)));
    salvagePctEl.addEventListener("input", () => { state.salvageManual = false; recalcDepreciation(true, false); });
    salvageEl.addEventListener("input", () => {
      state.salvageManual = true;
      const tot = (Number(costEl.value) || 0) + (Number(gstEl.value) || 0) + (Number(othEl.value) || 0);
      if (tot > 0 && salvageEl.value !== "") salvagePctEl.value = ((Number(salvageEl.value) / tot) * 100).toFixed(2);
      recalcDepreciation(false, false);
    });
    lifeEl.addEventListener("input", () => { state.rateManual = false; recalcDepreciation(false, true); });
    caRateEl.addEventListener("input", () => { state.rateManual = true; recalcDepreciation(false, false); });
    itRateEl.addEventListener("input", () => recalcDepreciation(false, false));
    document.getElementById(`${uid}_salvage5Btn`).onclick = () => { salvagePctEl.value = "5"; state.salvageManual = false; recalcDepreciation(true, false); };
    document.getElementById(`${uid}_caAutoBtn`).onclick = () => { state.rateManual = false; recalcDepreciation(false, true); };

    const picker = makeVehiclePicker({
      uid, getVehicles: () => state.vehicles,
      summaryEl: document.getElementById(`${uid}_vsummary`),
      onSelect: v => loadFor(v)
    });

    async function loadFor(v) {
      state.selectedVehicle = v;
      document.getElementById(`${uid}_idChip`).textContent = v.vehicle_code;
      document.getElementById(`${uid}_tierBadge`).innerHTML = tierBadgeHtml(v.goods_tier);
      picker.setSelected(v, v.goods_tier);
      try {
        const res = await api(`/api/vhc-basic/accounting/${v.vehicle_id}`);
        const a = res?.record || null;
        const compHyp = res?.compliance_hypothecation;
        document.getElementById(`${uid}_poNo`).value = a?.po_no || "";
        document.getElementById(`${uid}_poDate`).value = a?.po_date || "";
        document.getElementById(`${uid}_quotNo`).value = a?.quotation_no || "";
        document.getElementById(`${uid}_quotDate`).value = a?.quotation_date || "";
        document.getElementById(`${uid}_invNo`).value = a?.invoice_no || "";
        document.getElementById(`${uid}_invDate`).value = a?.invoice_date || "";
        state.dealerPartyId = a?.dealer_party_id || null;
        state.dealerPartyCode = a?.dealer_party_code || "";
        dealerInput.value = a?.dealer_party_code ? `${a.dealer_party_code} — ${a.dealer_name || ""}` : (a?.dealer_name || "");
        dealerMeta.textContent = a?.dealer_party_id ? `Linked Party ID #${a.dealer_party_id} (${a.dealer_party_code || ""})` : "";
        dealerNameEl.value = a?.dealer_name || "";
        document.getElementById(`${uid}_acctClass`).value = a?.acct_classification || "";
        document.getElementById(`${uid}_itClass`).value = a?.it_classification || "";
        document.getElementById(`${uid}_assetNature`).value = a?.asset_nature || "";
        ptuDateEl.value = a?.put_to_use_date || "";
        const fyInfo = getFyInfo(ptuDateEl.value);
        document.getElementById(`${uid}_ptuDateHint`).textContent = ptuDateEl.value
          ? `${fmtDate(ptuDateEl.value)}${fyInfo ? ` · ${fyInfo.fyLabel} (${fyInfo.daysRemaining}/${fyInfo.daysInFy} days)` : ""}`
          : "";
        costEl.value = a?.asset_cost ?? "";
        gstEl.value = a?.chassis_gst_cap ?? "";
        othEl.value = a?.other_cap_cost ?? "";
        salvagePctEl.value = a?.salvage_pct ?? "5";
        salvageEl.value = a?.salvage_value ?? "";
        state.salvageManual = Boolean(a && a.salvage_value !== null && a.salvage_value !== undefined);
        const assetGlFallback = a?.asset_gl_code || (v.is_owned ? findCoaOptionByCode(state.options, "ASSET_GL", "1510-001") : "");
        const glIdEl = document.getElementById(`${uid}_glAccountId`);
        if (glIdEl) glIdEl.value = a?.asset_gl_account_id || "";
        document.getElementById(`${uid}_glCode`).value = assetGlFallback;
        if (state.assetGlCombo) {
          state.assetGlCombo.setValue(a?.asset_gl_account_id || assetGlFallback || "");
        }
        document.getElementById(`${uid}_accumDepGl`).value = a?.accum_dep_gl_code || (v.is_owned ? findCoaOptionByCode(state.options, "ASSET_GL", "1519-001") : "");
        document.getElementById(`${uid}_depExpGl`).value = a?.dep_expense_gl_code || (v.is_owned ? findCoaOptionByCode(state.options, "EXPENSE_GL", "5300-003") : "");
        document.getElementById(`${uid}_costCenter`).value = a?.cost_center || "";
        if (a && (a.has_hypothecation === true || a.has_hypothecation === false)) {
          state.hasHypothecation = a.has_hypothecation; state.hypSyncedFromComp = false;
        } else if (compHyp === true || compHyp === false) {
          state.hasHypothecation = compHyp; state.hypSyncedFromComp = true;
        } else {
          state.hasHypothecation = null; state.hypSyncedFromComp = false;
        }
        document.getElementById(`${uid}_lender`).value = a?.lender_name || "";
        document.getElementById(`${uid}_loanAgrNo`).value = a?.loan_agreement_no || "";
        loanAgrDateEl.value = a?.loan_agreement_date || "";
        document.getElementById(`${uid}_loanAgrDateHint`).textContent = fmtDate(a?.loan_agreement_date);
        document.getElementById(`${uid}_loanGl`).value = a?.loan_liability_gl_code || findCoaOptionByCode(state.options, "LIABILITY_GL", "2200-001");
        document.getElementById(`${uid}_loanRef`).value = a?.loan_account_ref || "";
        document.getElementById(`${uid}_loanAmt`).value = a?.loan_amount ?? "";
        document.getElementById(`${uid}_loanRate`).value = a?.loan_interest_rate ?? "";
        document.getElementById(`${uid}_loanTenure`).value = a?.loan_tenure_months ?? "";
        setMethodUI(a?.dep_method === "WDV" ? "WDV" : "SLM");
        lifeEl.value = a?.useful_life_years ?? "8";
        caRateEl.value = a?.companies_act_dep_rate ?? "";
        state.rateManual = Boolean(a && a.companies_act_dep_rate !== null && a.companies_act_dep_rate !== undefined);
        itRateEl.value = a?.it_dep_rate ?? "30";
        state.bodyAssets = Array.isArray(a?.body_assets) ? JSON.parse(JSON.stringify(a.body_assets)) : [];
        document.getElementById(`${uid}_notes`).value = a?.notes || "";
        updateHypUI();
        updateEmi();
        renderBodyAssets();
        recalcDepreciation(false, false);
        if (att.getPendingCount() > 0) {
          const fl = await att.flushPending(v.vehicle_id);
          if (fl.uploaded) banner.show(`Auto-uploaded ${fl.uploaded} queued attachment(s) to ${v.vehicle_code}.`, "success");
        }
        await att.loadForVehicle(v.vehicle_id);
      } catch (err) {
        banner.show(err.message || "Could not load accounting master.", "error");
      }
    }

    function renderRegister() {
      const tb = document.getElementById(`${uid}_regBody`);
      const tbl = document.getElementById(`${uid}_regTable`);
      const sheetWrap = tbl?.closest(".vx-sheet-wrap");
      document.getElementById(`${uid}_regCount`).textContent = String(state.records.length);
      if (!state.records.length) {
        tb.innerHTML = `<tr><td colspan="11" class="vx-empty">No accounting masters saved yet.</td></tr>`;
        regBulk?.bindTable(tbl, { anchorEl: sheetWrap, validIds: [] });
        return;
      }
      tb.innerHTML = state.records.map((r, i) => {
        const tot = (Number(r.asset_cost || 0) + Number(r.chassis_gst_cap || 0) + Number(r.other_cap_cost || 0) + Number(r.body_cost || 0));
        return `
          <tr class="${i % 2 === 1 ? "vx-row-zebra" : ""}">
            ${regBulk ? regBulk.rowCell(r.vehicle_id, `Select vehicle ${r.vehicle_code || r.vehicle_id}`) : `<td class="bs-check-col"></td>`}
            <td class="vx-pad vx-mono">${esc(r.vehicle_code)}</td>
            <td class="vx-pad vx-mono" style="font-size:10.5px;">${r.po_no ? `PO: ${esc(r.po_no)}<br>` : ""}${esc(r.invoice_no || "—")}${r.invoice_date ? `<br><small style="color:#64748b;">${esc(fmtDate(r.invoice_date))}</small>` : ""}</td>
            <td class="vx-pad">${r.dealer_party_code ? `<b class="vx-mono">${esc(r.dealer_party_code)}</b> · ` : ""}${esc(r.dealer_name || "—")}</td>
            <td class="vx-pad vx-mono" style="font-size:10.5px;">${r.asset_gl_code ? `<span class="vx-badge is-yes" style="font-size:9.5px;">${esc(String(r.asset_gl_code).split(" · ")[0])}</span>` : "—"}</td>
            <td class="vx-pad vx-mono">${tot > 0 ? esc(fmtMoney(tot)) : "—"}${Number(r.body_cost) > 0 ? `<br><small style="color:#64748b;">incl. Body ${esc(fmtMoney(r.body_cost))}</small>` : ""}</td>
            <td class="vx-pad vx-mono">${esc(r.dep_method || "SLM")} / ${esc(r.useful_life_years ?? "—")}y</td>
            <td class="vx-pad vx-mono">${r.companies_act_dep_rate !== null && r.companies_act_dep_rate !== undefined ? esc(r.companies_act_dep_rate) + "%" : "—"}</td>
            <td class="vx-pad vx-mono">${r.it_dep_rate !== null && r.it_dep_rate !== undefined ? esc(r.it_dep_rate) + "%" : "—"}</td>
            <td class="vx-pad">${r.has_hypothecation === true ? `<span class="vx-badge is-no">YES</span>` : r.has_hypothecation === false ? `<span class="vx-badge is-yes">NO</span>` : "—"}</td>
            <td class="vx-pad"><button type="button" class="vx-btn is-sm" data-open="${esc(r.vehicle_id)}">Open</button></td>
          </tr>`;
      }).join("");
      regBulk?.bindTable(tbl, { anchorEl: sheetWrap, validIds: state.records.map(r => r.vehicle_id) });
      tb.querySelectorAll("[data-open]").forEach(btn => {
        btn.onclick = () => { const v = state.vehicles.find(x => String(x.vehicle_id) === String(btn.dataset.open)); if (v) { switchTab("form"); loadFor(v); } };
      });
    }

    document.getElementById(`${uid}_acctForm`).addEventListener("submit", async e => {
      e.preventDefault();
      banner.clear();
      if (!state.selectedVehicle) return banner.show("Please search and select a Vehicle first.", "error");
      const payload = {
        po_no: document.getElementById(`${uid}_poNo`).value || null,
        po_date: document.getElementById(`${uid}_poDate`).value || null,
        quotation_no: document.getElementById(`${uid}_quotNo`).value || null,
        quotation_date: document.getElementById(`${uid}_quotDate`).value || null,
        invoice_no: document.getElementById(`${uid}_invNo`).value || null,
        invoice_date: document.getElementById(`${uid}_invDate`).value || null,
        dealer_party_id: state.dealerPartyId || null,
        dealer_party_code: state.dealerPartyCode || null,
        dealer_name: dealerNameEl.value || null,
        acct_classification: document.getElementById(`${uid}_acctClass`).value || null,
        it_classification: document.getElementById(`${uid}_itClass`).value || null,
        asset_nature: document.getElementById(`${uid}_assetNature`).value || null,
        put_to_use_date: ptuDateEl.value || null,
        asset_cost: costEl.value || null,
        chassis_gst_cap: gstEl.value || null,
        other_cap_cost: othEl.value || null,
        salvage_value: salvageEl.value || null,
        salvage_pct: salvagePctEl.value || 5,
        asset_gl_code: (state.assetGlCombo ? state.assetGlCombo.label : document.getElementById(`${uid}_glCode`).value) || null,
        asset_gl_account_id: (state.assetGlCombo ? state.assetGlCombo.value : document.getElementById(`${uid}_glAccountId`)?.value) || null,
        accum_dep_gl_code: document.getElementById(`${uid}_accumDepGl`).value || null,
        dep_expense_gl_code: document.getElementById(`${uid}_depExpGl`).value || null,
        cost_center: document.getElementById(`${uid}_costCenter`).value || null,
        has_hypothecation: state.hasHypothecation,
        lender_name: state.hasHypothecation ? (document.getElementById(`${uid}_lender`).value || null) : null,
        loan_agreement_no: state.hasHypothecation ? (document.getElementById(`${uid}_loanAgrNo`).value || null) : null,
        loan_agreement_date: state.hasHypothecation ? (loanAgrDateEl.value || null) : null,
        loan_liability_gl_code: state.hasHypothecation ? (document.getElementById(`${uid}_loanGl`).value || null) : null,
        loan_account_ref: state.hasHypothecation ? (document.getElementById(`${uid}_loanRef`).value || null) : null,
        loan_amount: state.hasHypothecation ? (document.getElementById(`${uid}_loanAmt`).value || null) : null,
        loan_interest_rate: state.hasHypothecation ? (document.getElementById(`${uid}_loanRate`).value || null) : null,
        loan_tenure_months: state.hasHypothecation ? (document.getElementById(`${uid}_loanTenure`).value || null) : null,
        dep_method: methodEl.value || "SLM",
        useful_life_years: lifeEl.value || null,
        companies_act_dep_rate: caRateEl.value || null,
        it_dep_rate: itRateEl.value || null,
        body_assets: state.bodyAssets,
        notes: document.getElementById(`${uid}_notes`).value || null
      };
      const btn = document.getElementById(`${uid}_saveBtn`);
      btn.disabled = true;
      try {
        const res = await api(`/api/vhc-basic/accounting/${state.selectedVehicle.vehicle_id}`, payload, "PUT");
        if (res?.options) state.options = res.options;
        let msg = res?.message || "Accounting master saved.";
        if (att.getPendingCount() > 0) {
          const fl = await att.flushPending(state.selectedVehicle.vehicle_id);
          if (fl.uploaded) msg += ` Uploaded ${fl.uploaded} queued attachment(s).`;
        }
        banner.show(msg, "success");
        await refresh();
      } catch (err) {
        banner.show(err.message || "Could not save accounting master.", "error");
      } finally { btn.disabled = false; }
    });

    document.getElementById(`${uid}_refreshBtn`).onclick = () => refresh();

    async function refresh() {
      try {
        const [initRes, supRes, regRes] = await Promise.all([
          api("/api/vhc-basic/init"),
          api("/api/vhc-basic/suppliers"),
          api("/api/vhc-basic/accounting-register")
        ]);
        state.vehicles = initRes?.vehicles || [];
        state.options = initRes?.options || {};
        state.suppliers = supRes?.suppliers || [];
        state.records = regRes?.records || [];
        document.getElementById(`${uid}_regCount`).textContent = String(state.records.length);
        if (!state.assetGlCombo && window.erpGlCombobox?.mount) {
          const comboHost = document.getElementById(`${uid}_glComboHost`);
          const fallbackWrap = document.getElementById(`${uid}_glComboFallback`);
          if (comboHost) {
            try {
              state.assetGlCombo = await window.erpGlCombobox.mount(comboHost, {
                name: "asset_gl_account_id",
                inputId: `${uid}_glComboInput`,
                type: "ASSET",
                is_group: false,
                placeholder: "Search COA Asset GL (e.g. 1510-001)...",
                onChange(picked) {
                  document.getElementById(`${uid}_glCode`).value = picked?.label || "";
                  const idEl = document.getElementById(`${uid}_glAccountId`);
                  if (idEl) idEl.value = picked?.value || "";
                }
              });
              if (fallbackWrap) fallbackWrap.hidden = true;
            } catch {
              if (fallbackWrap) fallbackWrap.hidden = false;
            }
          }
        } else if (state.assetGlCombo?.refresh) {
          await state.assetGlCombo.refresh().catch(() => {});
        }
        combo.bindAll();
        att.bindPickers();
        if (state.tab === "register") renderRegister();
        if (opts.preselectVehicleId) {
          const v = state.vehicles.find(x => String(x.vehicle_id) === String(opts.preselectVehicleId));
          if (v) { switchTab("form"); await loadFor(v); opts.preselectVehicleId = null; }
        } else if (state.selectedVehicle) {
          const v = state.vehicles.find(x =>
            String(x.vehicle_id) === String(state.selectedVehicle.vehicle_id) ||
            (state.selectedVehicle.vehicle_code && String(x.vehicle_code) === String(state.selectedVehicle.vehicle_code))
          );
          if (v) await loadFor(v);
          else {
            state.selectedVehicle = null;
            picker.setSelected(null);
            document.getElementById(`${uid}_idChip`).textContent = "SELECT ID";
          }
        }
      } catch (err) {
        banner.show(err.message || "Could not load Accounting Master.", "error");
      }
    }

    updateHypUI();
    updateEmi();
    renderBodyAssets();
    combo.bindAll();
    att.bindPickers();
    recalcDepreciation(false, false);
    if (window.erpShortcuts) {
      window.erpShortcuts.register("VHC-04", root, {
        showStrip: true,
        meta: "VHC-04",
        items: [
          { combo: "F4", label: "Form", run: () => switchTab("form") },
          { combo: "F5", label: "Register", run: () => switchTab("register") },
          { combo: "Alt+N", label: "Add Body", run: () => { switchTab("form"); document.getElementById(`${uid}_addBodyBtn`)?.click(); } },
          { combo: "Ctrl+S", label: "Save", run: () => document.getElementById(`${uid}_acctForm`)?.requestSubmit() },
          { combo: "Alt+E", label: "Export", run: () => root.querySelector(`[data-xls-exp]`)?.click() },
          { combo: "Alt+I", label: "Import", run: () => root.querySelector(`[data-xls-up]`)?.click() }
        ]
      });
    }
    refresh();
  };

  /* =========================================================
     VHC-REG · VEHICLE REGISTER (Master: Basic + Body)
     ========================================================= */
  window.erpVehicleMasterRegister = function erpVehicleMasterRegister(opts = {}) {
    const host = opts.host;
    const api = opts.api;
    const cidFn = opts.cid;
    if (!host || !api) return;

    const uid = uidGen("vhcreg");
    let state = { records: [], tierFilter: "ALL", ownFilter: "ALL" };

    host.innerHTML = `
      <div class="vx-shell" id="${uid}_root">
        <div class="vx-topbar">
          <div class="vx-title">
            <span class="vx-code" style="background:#0f766e;">VHC-REG</span>
            <h2>Vehicle Register</h2>
            <span class="vx-id-chip" id="${uid}_totalChip">0 VEHICLES</span>
          </div>
          <div class="vx-actions">
            ${tcodeSwitcherHtml("VHC-REG")}
            <button type="button" class="vx-btn is-xls" id="${uid}_exportAllBtn">↓ Export Vehicle Register (.xlsx)</button>
            <button type="button" class="vx-btn erp-refresh-circle-btn" id="${uid}_refreshBtn"><svg class="erp-refresh-icon" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 0 0-14.9-4L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.9 4L21 15"/><path d="M21 20v-5h-5"/></svg><span class="erp-refresh-label">REFRESH</span></button>
            ${opts.onClose ? `<button type="button" class="vx-btn" id="${uid}_closeBtn">Close</button>` : ""}
          </div>
        </div>

        <div class="vx-banner" id="${uid}_banner" hidden><span id="${uid}_bannerText"></span><button type="button" class="vx-banner-x" id="${uid}_bannerX" aria-label="Dismiss">&times;</button></div>

        <div class="vx-reg-kpis" id="${uid}_kpis">
          <div class="vx-kpi-box"><small>Total Vehicles</small><strong id="${uid}_kTotal">0</strong><span>Vehicle Master</span></div>
          <div class="vx-kpi-box"><small>Owned / Attached</small><strong id="${uid}_kOwn">0 / 0</strong><span>Basic Details</span></div>
          <div class="vx-kpi-box"><small>Special / Hazardous</small><strong id="${uid}_kTier">0 / 0</strong><span>Goods Tier</span></div>
          <div class="vx-kpi-box"><small>With Body Details</small><strong id="${uid}_kBody">0</strong><span>Body Mapped</span></div>
          <div class="vx-kpi-box"><small>Total Attachments</small><strong id="${uid}_kAtt">0</strong><span>Master Files</span></div>
        </div>

        <div class="vx-reg-bar">
          <input type="text" id="${uid}_search" name="master_reg_search" aria-label="Search vehicles" class="vx-picker-input" style="max-width:310px;" autocomplete="off" placeholder="Search ID, Engine, Chassis, Reg No, Make, Body Type...">
          <div class="vx-inline-flex" style="padding:0;">
            <button type="button" class="vx-chip-btn is-on" data-ftier="ALL">All Tiers</button>
            <button type="button" class="vx-chip-btn" data-ftier="GENERAL">General</button>
            <button type="button" class="vx-chip-btn" data-ftier="SPECIAL">Special</button>
            <button type="button" class="vx-chip-btn" data-ftier="HAZARDOUS">Hazardous</button>
            <button type="button" class="vx-chip-btn is-on" data-fown="ALL">Own: All</button>
            <button type="button" class="vx-chip-btn" data-fown="YES">Owned</button>
            <button type="button" class="vx-chip-btn" data-fown="NO">Attached</button>
          </div>
        </div>

        <div class="vx-sheet-wrap vx-reg-scroll">
          <table class="vx-excel-table" id="${uid}_table">
            <thead>
              <tr>
                <th class="bs-check-col"><input type="checkbox" id="${uid}_checkAll" name="master_reg_check_all" class="bs-check bs-check-all" aria-label="Select all vehicles"></th>
                <th>Vehicle ID</th>
                <th>Own?</th>
                <th>Engine / Chassis</th>
                <th>Make / Model</th>
                <th>Goods Tier</th>
                <th>Body Type</th>
                <th>Reg No / RTO</th>
                <th>Body?</th>
                <th>Files</th>
                <th>Open</th>
              </tr>
            </thead>
            <tbody id="${uid}_body"></tbody>
          </table>
        </div>
      </div>`;

    const root = document.getElementById(`${uid}_root`);
    const banner = bindBanner(uid);
    const regBulk = window.erpBulkSelect?.create({
      unit: "vehicle",
      title: "Delete Selected Vehicles",
      hint: "For bulk delete only (Excel upload uses the Upload Excel button).",
      note: "Selected vehicles will be soft-deleted (deactivated) from the Vehicle Register.",
      onDelete: async ids => {
        banner.show(`Deleting ${ids.length} vehicle(s)...`, "info");
        try {
          const res = await api("/api/vhc-basic/bulk-delete", { ids }, "POST");
          const msg = res?.message || `Deleted ${res?.deletedCount ?? res?.deleted_count ?? ids.length} vehicle(s).`;
          banner.show(msg, "success");
          try { await refresh(); } catch {}
          banner.show(msg, "success");
        } catch (err) {
          banner.show(err.message || "Bulk delete failed.", "error");
          return false;
        }
      }
    });
    bindTcodeSwitcher(root);
    if (opts.onClose) document.getElementById(`${uid}_closeBtn`).onclick = () => opts.onClose();

    function getFiltered() {
      const q = document.getElementById(`${uid}_search`).value.trim().toLowerCase();
      return state.records.filter(r => {
        if (state.tierFilter !== "ALL" && r.goods_tier !== state.tierFilter) return false;
        if (state.ownFilter === "YES" && !r.is_owned) return false;
        if (state.ownFilter === "NO" && r.is_owned) return false;
        if (q) {
          const hay = [r.vehicle_code, r.engine_no, r.chassis_no, r.manufacturer, r.variant_model, r.reg_no, r.owner_name, r.rto_authority, r.body_type].join(" ").toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function renderKpis(all) {
      const own = all.filter(x => x.is_owned).length;
      const att = all.length - own;
      const sp = all.filter(x => x.goods_tier === "SPECIAL").length;
      const hz = all.filter(x => x.goods_tier === "HAZARDOUS").length;
      const withBody = all.filter(x => Boolean(x.has_body)).length;
      const files = all.reduce((s, x) => s + (Number(x.attachment_count) || 0), 0);
      document.getElementById(`${uid}_totalChip`).textContent = `${all.length} VEHICLE${all.length === 1 ? "" : "S"}`;
      document.getElementById(`${uid}_kTotal`).textContent = String(all.length);
      document.getElementById(`${uid}_kOwn`).textContent = `${own} / ${att}`;
      document.getElementById(`${uid}_kTier`).textContent = `${sp} / ${hz}`;
      document.getElementById(`${uid}_kBody`).textContent = `${withBody} / ${all.length}`;
      document.getElementById(`${uid}_kAtt`).textContent = String(files);
    }

    function renderTable() {
      const rows = getFiltered();
      const tb = document.getElementById(`${uid}_body`);
      const tbl = document.getElementById(`${uid}_table`);
      const sheetWrap = tbl?.closest(".vx-sheet-wrap");
      if (!rows.length) {
        tb.innerHTML = `<tr><td colspan="11" class="vx-empty">No vehicles match current filter.</td></tr>`;
        regBulk?.bindTable(tbl, { anchorEl: sheetWrap, validIds: [] });
        return;
      }
      tb.innerHTML = rows.map((r, i) => `
        <tr class="${i % 2 === 1 ? "vx-row-zebra" : ""}">
          ${regBulk ? regBulk.rowCell(r.vehicle_id, `Select vehicle ${r.vehicle_code || r.vehicle_id}`) : `<td class="bs-check-col"></td>`}
          <td class="vx-pad vx-mono"><b>${esc(r.vehicle_code)}</b></td>
          <td class="vx-pad"><span class="vx-badge ${r.is_owned ? "is-yes" : "is-no"}">${r.is_owned ? "OWN" : "ATT"}</span></td>
          <td class="vx-pad vx-mono" style="font-size:10.5px;">${esc(r.engine_no)}<br><span style="color:#64748b;">${esc(r.chassis_no)}</span></td>
          <td class="vx-pad">${esc([r.manufacturer, r.variant_model].filter(Boolean).join(" ") || "—")}</td>
          <td class="vx-pad">${tierBadgeHtml(r.goods_tier)}</td>
          <td class="vx-pad">${esc(r.body_type || "—")}</td>
          <td class="vx-pad vx-mono" style="font-size:10.5px;">${esc(r.reg_no || "—")}${r.rto_authority ? `<br><span style="color:#64748b;font-family:inherit;">${esc(r.rto_authority)}</span>` : ""}</td>
          <td class="vx-pad" style="text-align:center;"><span class="vx-badge ${r.has_body ? "is-yes" : "is-no"}">${r.has_body ? "YES" : "NO"}</span></td>
          <td class="vx-pad vx-mono" style="text-align:center;">${Number(r.attachment_count || 0)}</td>
          <td class="vx-pad" style="white-space:nowrap;">
            <button type="button" class="vx-btn is-sm" data-j="01" data-vid="${esc(r.vehicle_id)}">01 Master</button>
          </td>
        </tr>`).join("");
      regBulk?.bindTable(tbl, { anchorEl: sheetWrap, validIds: rows.map(r => r.vehicle_id) });
      tb.querySelectorAll("[data-j]").forEach(btn => {
        btn.onclick = () => {
          const vid = btn.dataset.vid;
          const fns = window.erpForms || {};
          if (fns.openVehicleMaster) fns.openVehicleMaster({ forceReload: true, preselectVehicleId: vid, preselectTab: "basic" });
        };
      });
    }

    root.querySelectorAll("[data-ftier]").forEach(btn => {
      btn.onclick = () => {
        state.tierFilter = btn.dataset.ftier;
        root.querySelectorAll("[data-ftier]").forEach(b => b.classList.toggle("is-on", b === btn));
        renderTable();
      };
    });
    root.querySelectorAll("[data-fown]").forEach(btn => {
      btn.onclick = () => {
        state.ownFilter = btn.dataset.fown;
        root.querySelectorAll("[data-fown]").forEach(b => b.classList.toggle("is-on", b === btn));
        renderTable();
      };
    });
    document.getElementById(`${uid}_search`).addEventListener("input", debounce(renderTable, 120));

    document.getElementById(`${uid}_exportAllBtn`).onclick = async () => {
      const btn = document.getElementById(`${uid}_exportAllBtn`);
      btn.disabled = true;
      try {
        await downloadAuthedFile("/api/vhc-basic/excel/export/master", "RAJA_ERP_VHC-REG_Vehicle_Register.xlsx", cidFn);
        banner.show("Exported Vehicle Register Excel workbook.", "success");
      } catch (err) {
        banner.show(err.message || "Export failed.", "error");
      } finally { btn.disabled = false; }
    };

    async function refresh() {
      try {
        const res = await api("/api/vhc-basic/master-register");
        state.records = res?.records || [];
        renderKpis(state.records);
        renderTable();
      } catch (err) {
        banner.show(err.message || "Could not load Vehicle Register.", "error");
      }
    }
    document.getElementById(`${uid}_refreshBtn`).onclick = refresh;
    if (window.erpShortcuts) {
      window.erpShortcuts.register("VHC-REG", root, {
        showStrip: true,
        meta: "VHC-REG",
        items: [
          { combo: "F5", label: "Refresh", run: () => refresh() },
          { combo: "Alt+E", label: "Export Excel", run: () => document.getElementById(`${uid}_exportAllBtn`)?.click() },
          { combo: "/", label: "Search", allowInInput: false, run: () => { const s = document.getElementById(`${uid}_search`); if (s) { s.focus(); s.select(); } } }
        ]
      });
    }
    refresh();
  };

  window.erpVehicleBasicMaster = window.erpVehiclePhysicalForm;
})();
