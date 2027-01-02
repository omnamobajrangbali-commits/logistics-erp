"use strict";

/**
 * Global Live PIN-Code Auto-Fill Binder (PIN-01 Single Geography Root)
 *
 * - Attaches once via delegated input/change listeners across ALL ERP forms:
 *   PIN-01, LOC-01, PLS-01, VHC-MAK, PRT-01, CST-01, CAD-01, VAD-01,
 *   BRN-01, CMP-01, EMP-01, DRV-01, VHC-01, ENQ-01, QTN-01, IND-01,
 *   LR-01, TRP-01, and GST Place of Supply fields.
 * - Debounces 250 ms after a valid 6-digit Indian PIN is entered/selected.
 * - Calls server-side GET /api/geo/pincode/:pin (never calls external APIs from browser).
 * - Populates Area/Locality (with selectable options when multiple post offices share a PIN),
 *   City/Block, District, State/UT, State Code, GST State Code, Country, Country ISO, Currency.
 * - Calls window.erpMissingTracker?.rescan?.() right after auto-fill so completion tags stay accurate.
 */
(() => {
  if (window.erpPinAutofill) return;

  const PIN_EXACT_RE = /^\d{6}$/;
  const DEBOUNCE_MS = 250;
  const CLIENT_CACHE = new Map();
  const TIMERS = new WeakMap();
  const ACTIVE_ABORTS = new WeakMap();
  let isApplying = false;

  const FIELD_MATCHERS = {
    pin: /(^|_|-)(pin_?code|postal_?code|pincode|reg_pin|billing_pin|shipping_pin|pickup_pin|delivery_pin|origin_pin|dest_pin|pin)(_|$|-)/i,
    area: /(^|_|-)(area_name|locality|area|post_office|sub_locality)(_|$|-)/i,
    city: /(^|_|-)(city_name|city|town|block|registeredcity|billing_city|shipping_city|origin_city|dest_city)(_|$|-)/i,
    district: /(^|_|-)(district_name|district|billing_district|shipping_district|registereddistrict)(_|$|-)/i,
    state: /(^|_|-)(state_name|state|reg_state|registeredstate|billing_state|shipping_state|place_of_supply|gst_state|applicable_state|pos_state)(_|$|-)/i,
    stateCode: /(^|_|-)(state_code|state_abbr)(_|$|-)/i,
    gstStateCode: /(^|_|-)(gst_state_code|state_gst_code|pos_code)(_|$|-)/i,
    country: /(^|_|-)(country_name|country|country_of_origin|country_origin|registeredcountry|billing_country|shipping_country)(_|$|-)/i,
    countryIso: /(^|_|-)(country_iso|country_code)(_|$|-)/i,
    currency: /(^|_|-)(currency_code|currency)(_|$|-)/i
  };

  function getFieldToken(el) {
    if (!el || el.nodeType !== 1) return "";
    const parts = [
      el.getAttribute("data-field-key"),
      el.getAttribute("data-key"),
      el.getAttribute("data-field"),
      el.name,
      el.id
    ].filter(Boolean);
    return parts.join(" ");
  }

  function isPinInput(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag !== "INPUT" && tag !== "SELECT") return false;
    if (el.type === "hidden" || el.type === "checkbox" || el.type === "radio" || el.type === "password") return false;
    if (el.disabled || el.readOnly) return false;
    const token = getFieldToken(el);
    if (!token) return false;
    // Never treat unrelated words like "spinner", "mapping", "shipping", "opinion" as PIN inputs
    if (/opinion|spinner|mapping|pin_?id|pin_?type|pin_?status/i.test(token)) return false;
    return FIELD_MATCHERS.pin.test(token);
  }

  function findScopeContainer(pinEl) {
    return (
      pinEl.closest(
        "form, .sm-form, .sm-editor, .dm-form, .em-form, .vm2-section, .vm2-form, .ef-form-card, .ef-editor, .otc-form, .enq-form, .erp-modal, .mqc-body, .party-form, .cst-form, .branch-form, .company-form, [data-form-scope], section"
      ) || document.body
    );
  }

  function getHintEl(pinEl) {
    let hint = pinEl.parentElement?.querySelector?.(".pin-autofill-hint");
    if (!hint && pinEl.parentElement) {
      hint = document.createElement("div");
      hint.className = "pin-autofill-hint";
      hint.setAttribute("aria-live", "polite");
      hint.style.cssText =
        "font-size:11px;line-height:1.35;margin-top:3px;font-weight:600;color:#0f766e;display:none;";
      pinEl.parentElement.appendChild(hint);
    }
    return hint;
  }

  function setHint(pinEl, text, tone = "ok") {
    const hint = getHintEl(pinEl);
    if (!hint) return;
    if (!text) {
      hint.style.display = "none";
      hint.textContent = "";
      return;
    }
    hint.textContent = text;
    hint.style.color =
      tone === "err" ? "#b91c1c" : tone === "loading" ? "#0369a1" : "#0f766e";
    hint.style.display = "block";
  }

  function emitEvents(el) {
    try {
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (_) {
      /* ignore */
    }
  }

  function setSelectValueSmart(sel, candidates) {
    if (!sel || sel.tagName !== "SELECT") return false;
    const normList = (candidates || [])
      .map((v) => String(v || "").trim().toLowerCase())
      .filter(Boolean);
    if (!normList.length) return false;
    const opts = Array.from(sel.options || []);
    // Exact match on value or text
    for (const c of normList) {
      const hit = opts.find(
        (o) => o.value.trim().toLowerCase() === c || o.textContent.trim().toLowerCase() === c
      );
      if (hit) {
        if (sel.value !== hit.value) {
          sel.value = hit.value;
          emitEvents(sel);
        }
        return true;
      }
    }
    // Partial match (e.g. "19 - West Bengal" or "West Bengal (19)")
    for (const c of normList) {
      if (c.length < 2) continue;
      const hit = opts.find((o) => {
        const txt = o.textContent.trim().toLowerCase();
        const val = o.value.trim().toLowerCase();
        return txt.includes(c) || val.includes(c);
      });
      if (hit) {
        if (sel.value !== hit.value) {
          sel.value = hit.value;
          emitEvents(sel);
        }
        return true;
      }
    }
    return false;
  }

  function populateAreaOptions(el, areas, preferredArea) {
    if (!el || !Array.isArray(areas) || !areas.length) return;
    if (el.tagName === "SELECT") {
      const existing = new Set(Array.from(el.options).map((o) => o.value.trim().toLowerCase()));
      for (const a of areas) {
        if (!existing.has(String(a).trim().toLowerCase())) {
          const opt = document.createElement("option");
          opt.value = a;
          opt.textContent = a;
          el.appendChild(opt);
        }
      }
      if (preferredArea) setSelectValueSmart(el, [preferredArea]);
      return;
    }
    if (el.tagName === "INPUT") {
      let listId = el.getAttribute("list");
      if (!listId) {
        listId = `pinAreas_${Math.random().toString(36).slice(2, 9)}`;
        el.setAttribute("list", listId);
      }
      let dl = document.getElementById(listId);
      if (!dl) {
        dl = document.createElement("datalist");
        dl.id = listId;
        el.parentElement?.appendChild(dl);
      }
      dl.innerHTML = "";
      for (const a of areas) {
        const opt = document.createElement("option");
        opt.value = a;
        dl.appendChild(opt);
      }
      if (preferredArea && el.value !== preferredArea) {
        el.value = preferredArea;
        emitEvents(el);
      }
    }
  }

  function setInputValue(el, value, candidates) {
    if (!el || value === undefined || value === null || value === "") return false;
    if (el.disabled || el.readOnly) return false;
    const str = String(value).trim();
    if (!str) return false;
    if (el.tagName === "SELECT") {
      return setSelectValueSmart(el, candidates && candidates.length ? candidates : [str]);
    }
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      if (el.value !== str) {
        el.value = str;
        emitEvents(el);
        return true;
      }
    }
    return false;
  }

  function applyToContainer(container, data, opts = {}) {
    if (!container || !data) return 0;
    const fields = Array.from(
      container.querySelectorAll("input, select, textarea")
    );
    let filled = 0;
    const prevApplying = isApplying;
    isApplying = true;
    try {
      for (const el of fields) {
        if (el === opts.pinEl) continue;
        if (el.type === "hidden" || el.type === "checkbox" || el.type === "radio") continue;
        const tok = getFieldToken(el);
        if (!tok) continue;
        // Skip PIN inputs inside the same scope
        if (FIELD_MATCHERS.pin.test(tok) && !/area|city|state|district|country/i.test(tok)) continue;

        if (FIELD_MATCHERS.area.test(tok)) {
          if (Array.isArray(data.areas) && data.areas.length > 0) {
            populateAreaOptions(el, data.areas, data.area_name);
            filled++;
          } else if (setInputValue(el, data.area_name)) {
            filled++;
          }
        } else if (FIELD_MATCHERS.gstStateCode.test(tok)) {
          if (setInputValue(el, data.gst_state_code)) filled++;
        } else if (FIELD_MATCHERS.stateCode.test(tok)) {
          if (setInputValue(el, data.state_code)) filled++;
        } else if (FIELD_MATCHERS.countryIso.test(tok)) {
          // Guard against accidentally filling master code fields on non-country forms
          if (/country_iso|iso/i.test(tok) && setInputValue(el, data.country_iso)) filled++;
        } else if (FIELD_MATCHERS.district.test(tok)) {
          if (setInputValue(el, data.district_name)) filled++;
        } else if (FIELD_MATCHERS.city.test(tok)) {
          if (setInputValue(el, data.city_name)) filled++;
        } else if (FIELD_MATCHERS.state.test(tok)) {
          const stateCandidates = [
            data.state_name,
            data.gst_state_code && data.state_name ? `${data.gst_state_code} - ${data.state_name}` : "",
            data.gst_state_code && data.state_name ? `${data.gst_state_code}-${data.state_name}` : "",
            data.state_code,
            data.gst_state_code
          ].filter(Boolean);
          if (setInputValue(el, data.state_name, stateCandidates)) filled++;
        } else if (FIELD_MATCHERS.country.test(tok)) {
          const ctryCandidates = [data.country_name, data.country_iso].filter(Boolean);
          if (setInputValue(el, data.country_name, ctryCandidates)) filled++;
        } else if (FIELD_MATCHERS.currency.test(tok)) {
          const curCandidates = [data.currency_code, data.currency_name].filter(Boolean);
          if (setInputValue(el, data.currency_code, curCandidates)) filled++;
        }
      }
    } finally {
      isApplying = prevApplying;
    }

    // Re-scan global missing-field / completion tracker immediately so stale BLANK pills clear
    try {
      if (typeof window.erpMissingTracker?.rescan === "function") {
        window.erpMissingTracker.rescan(container);
      }
    } catch (_) {
      /* ignore */
    }
    return filled;
  }

  function isPin01Element(el) {
    if (!el || typeof el.closest !== "function") return false;
    return Boolean(
      el.closest('[data-std-slug="pin_code"]') ||
      el.closest('[data-master-slug="pin_code"]') ||
      el.closest('[data-mqc-target="pin_code"]') ||
      el.closest('[data-form-code="PIN-01"]')
    );
  }

  async function lookup(rawPin, opts = {}) {
    const pin = String(rawPin || "").trim();
    if (!PIN_EXACT_RE.test(pin)) {
      throw new Error("Enter a valid 6-digit PIN code.");
    }
    const allowOnline = Boolean(opts.allowOnline || opts.scope === "pin_code");
    const refresh = allowOnline && Boolean(opts.refresh);
    const cid = document.documentElement?.dataset?.activeCompanyId || "";
    const cacheKey = `${cid || "demo"}|${allowOnline ? "online" : "db"}|${pin}`;
    if (!refresh && CLIENT_CACHE.has(cacheKey)) {
      return CLIENT_CACHE.get(cacheKey);
    }
    const params = new URLSearchParams();
    if (allowOnline) {
      params.set("scope", "pin_code");
      if (refresh) params.set("refresh", "1");
    } else {
      params.set("dbOnly", "1");
    }
    const qs = `?${params.toString()}`;
    const headers = cid ? { "x-company-id": cid } : {};
    const resp = await fetch(`/api/geo/pincode/${encodeURIComponent(pin)}${qs}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers,
      signal: opts.signal
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || json.success === false) {
      throw new Error(json.message || json.error || (!allowOnline ? `Add PIN ${pin} in PIN-01 first` : `PIN lookup failed (${resp.status})`));
    }
    CLIENT_CACHE.set(cacheKey, json);
    return json;
  }

  function extractSixDigitPin(val) {
    const s = String(val || "").trim();
    if (PIN_EXACT_RE.test(s)) return s;
    // Handle combo labels like "734001 | Siliguri"
    const m = s.match(/^(\d{6})(?:\s*[\|\-:,]|$)/);
    return m ? m[1] : "";
  }

  function scheduleLookup(pinEl) {
    if (isApplying) return;
    const prevTimer = TIMERS.get(pinEl);
    if (prevTimer) clearTimeout(prevTimer);

    const pin = extractSixDigitPin(pinEl.value);
    if (!pin) {
      setHint(pinEl, "");
      return;
    }

    const allowOnline = isPin01Element(pinEl);
    const timer = setTimeout(async () => {
      const prevAc = ACTIVE_ABORTS.get(pinEl);
      if (prevAc) {
        try { prevAc.abort(); } catch (_) {}
      }
      const ac = typeof AbortController === "function" ? new AbortController() : null;
      if (ac) ACTIVE_ABORTS.set(pinEl, ac);

      setHint(pinEl, allowOnline ? `Fetching online details for PIN ${pin}...` : `Looking up PIN ${pin} in PIN-01...`, "loading");
      try {
        const data = await lookup(pin, { signal: ac?.signal, allowOnline });
        if (!pinEl.isConnected || extractSixDigitPin(pinEl.value) !== pin) return;
        const container = findScopeContainer(pinEl);
        applyToContainer(container, data, { pinEl });
        const summary = [
          data.city_name,
          data.district_name && data.district_name !== data.city_name ? data.district_name : "",
          data.state_code ? `${data.state_code}${data.gst_state_code ? ` (${data.gst_state_code})` : ""}` : data.state_name,
          data.currency_code || "INR"
        ].filter(Boolean).join(", ");
        const srcTag = data.source ? ` [${data.source}]` : "";
        const multiNote = Array.isArray(data.areas) && data.areas.length > 1 ? ` · ${data.areas.length} areas` : "";
        setHint(pinEl, `✓ ${summary}${multiNote}${srcTag}`, "ok");
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (!pinEl.isConnected) return;
        setHint(pinEl, err?.message || (!allowOnline ? `Add PIN ${pin} in PIN-01 first` : `PIN ${pin} not found`), "err");
      }
    }, DEBOUNCE_MS);
    TIMERS.set(pinEl, timer);
  }

  function showRetiredNotice(msg) {
    const text = String(
      msg ||
        "Country, State, District, City & Currency are now auto-fetched from PIN-01 (PIN Code Master)."
    );
    let toast = document.getElementById("erpRetiredGeoNotice");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "erpRetiredGeoNotice";
      toast.setAttribute("role", "status");
      toast.style.cssText =
        "position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:99999;background:#0f2232;color:#e0f2fe;border:1px solid #38bdf8;border-radius:6px;padding:10px 16px;font-size:13px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,.28);max-width:92vw;text-align:center;";
      document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.style.display = "block";
    clearTimeout(toast._hideTimer);
    toast._hideTimer = setTimeout(() => {
      toast.style.display = "none";
    }, 5200);
  }

  document.addEventListener("input", (ev) => {
    const target = ev.target;
    if (isPinInput(target)) scheduleLookup(target);
  });

  document.addEventListener("change", (ev) => {
    const target = ev.target;
    if (isPinInput(target)) scheduleLookup(target);
  });

  window.erpPinAutofill = {
    lookup,
    applyToContainer,
    showRetiredNotice,
    clearCache: () => CLIENT_CACHE.clear()
  };
})();
