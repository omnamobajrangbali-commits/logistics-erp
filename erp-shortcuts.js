/* RAJA ERP — Unified Keyboard Shortcut Dispatcher (window.erpShortcuts) */
(function () {
  "use strict";

  if (window.erpShortcuts && window.erpShortcuts.__unified) return;

  const EXISTING_FOOTER_SEL = ".erp-uni-shortcut-bar, .smx-footer, .dep-footer, .emp-statusbar, .gtr-footer";
  const OPEN_DROPDOWN_SEL = [
    ".ef-searchable-options:not([hidden])",
    ".smx-dd:not([hidden])",
    ".gtr-combo-menu:not([hidden])",
    "[data-combo-menu]:not([hidden])",
    ".app-select-dropdown:not([hidden])",
    ".app-select-menu:not([hidden])",
    ".mqc-dd:not([hidden])",
    ".glm-dd:not([hidden])",
    ".vhc-dd:not([hidden])",
    ".dropdown-menu.show",
    "[role='listbox']:not([hidden])"
  ].join(",");

  const MAX_STRIP_ITEMS = 6;
  const scopes = new Map(); // scopeId -> entry
  let seq = 0;

  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      const t = String(el.type || "text").toLowerCase();
      return !["button", "submit", "reset", "checkbox", "radio", "file", "range", "color", "image"].includes(t);
    }
    return false;
  }

  function isTextSelectableInput(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA") return true;
    if (tag === "INPUT") {
      const t = String(el.type || "text").toLowerCase();
      return !["button", "submit", "reset", "checkbox", "radio", "file", "range", "color", "image"].includes(t);
    }
    return false;
  }

  function isVisibleElement(el) {
    if (!el || !el.isConnected) return false;
    if (el.hidden) return false;
    if (el.closest("[hidden]")) return false;
    if (el.offsetParent === null) {
      const cs = window.getComputedStyle(el);
      if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden") return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function pruneDisconnected() {
    for (const [id, entry] of scopes.entries()) {
      if (!entry.rootEl || !entry.rootEl.isConnected) {
        removeStrip(entry);
        scopes.delete(id);
      }
    }
  }

  function normalizeCombo(combo) {
    const raw = String(combo || "").trim();
    if (!raw) return "";
    const parts = raw.split("+").map(p => p.trim()).filter(Boolean);
    const mods = { ctrl: false, alt: false, shift: false };
    let key = "";
    for (const p of parts) {
      const lp = p.toLowerCase();
      if (lp === "ctrl" || lp === "control" || lp === "cmd" || lp === "meta" || lp === "mod") mods.ctrl = true;
      else if (lp === "alt" || lp === "option") mods.alt = true;
      else if (lp === "shift") mods.shift = true;
      else key = lp === "esc" ? "escape" : lp;
    }
    const out = [];
    if (mods.ctrl) out.push("ctrl");
    if (mods.alt) out.push("alt");
    if (mods.shift) out.push("shift");
    if (key) out.push(key);
    return out.join("+");
  }

  function eventMatchesCombo(ev, combo) {
    const norm = normalizeCombo(combo);
    if (!norm) return false;
    const parts = norm.split("+");
    const key = parts[parts.length - 1];
    const wantCtrl = parts.includes("ctrl");
    const wantAlt = parts.includes("alt");
    const wantShift = parts.includes("shift");

    const hasCtrl = Boolean(ev.ctrlKey || ev.metaKey);
    const hasAlt = Boolean(ev.altKey);
    const hasShift = Boolean(ev.shiftKey);

    if (wantCtrl !== hasCtrl || wantAlt !== hasAlt) return false;
    // Allow Shift implicitly only for shifted punctuation like '?' if ever registered
    if (wantShift !== hasShift && !(key === "/" && !wantShift && !hasShift)) return false;

    const ek = String(ev.key || "").toLowerCase();
    const ec = String(ev.code || "").toLowerCase();
    if (ek === key) return true;
    if (key === "escape" && ek === "esc") return true;
    if (/^[0-9]$/.test(key) && ec === "digit" + key) return true;
    if (/^[a-z]$/.test(key) && ec === "key" + key) return true;
    return false;
  }

  function formatKeyLabel(combo) {
    return String(combo || "")
      .replace(/Escape/i, "Esc")
      .replace(/Control/i, "Ctrl")
      .replace(/ArrowUp/i, "↑")
      .replace(/ArrowDown/i, "↓")
      .trim();
  }

  function hasExistingFooter(rootEl) {
    if (!rootEl || !rootEl.querySelector) return false;
    if (rootEl.matches && rootEl.matches(EXISTING_FOOTER_SEL)) return true;
    return Boolean(rootEl.querySelector(EXISTING_FOOTER_SEL));
  }

  function getActiveScope(evTarget) {
    pruneDisconnected();
    const candidates = [];
    for (const entry of scopes.values()) {
      if (isVisibleElement(entry.rootEl)) candidates.push(entry);
    }
    if (!candidates.length) return null;
    if (candidates.length === 1) return candidates[0];

    const targetEl = evTarget && evTarget.nodeType === 1 ? evTarget : document.activeElement;
    const activePane = targetEl && targetEl.closest ? targetEl.closest(".erp-win-pane") : null;
    const focusedPane = document.querySelector(".erp-win-pane.is-focused");

    // 1. Prefer scope containing event target / activeElement
    if (targetEl) {
      const containing = candidates.filter(e => e.rootEl.contains(targetEl));
      if (containing.length) {
        containing.sort((a, b) => {
          const depth = el => { let d = 0, p = el; while (p) { d++; p = p.parentElement; } return d; };
          const dd = depth(b.rootEl) - depth(a.rootEl);
          return dd !== 0 ? dd : b.seq - a.seq;
        });
        return containing[0];
      }
    }

    // 2. Inside multi-tab / split-screen, never fire on background pane
    const paneToPrefer = activePane && isVisibleElement(activePane) ? activePane : (focusedPane && isVisibleElement(focusedPane) ? focusedPane : null);
    if (paneToPrefer) {
      const inPane = candidates.filter(e => paneToPrefer.contains(e.rootEl));
      if (inPane.length) {
        inPane.sort((a, b) => b.seq - a.seq);
        return inPane[0];
      }
    }

    // 3. Fallback: most recently registered visible scope
    candidates.sort((a, b) => b.seq - a.seq);
    return candidates[0];
  }

  function hasOpenDropdown(rootEl) {
    const scope = rootEl || document;
    const nodes = scope.querySelectorAll(OPEN_DROPDOWN_SEL);
    for (const n of nodes) {
      if (isVisibleElement(n)) return n;
    }
    return null;
  }

  function closeAnyGenericDropdown(rootEl) {
    let closed = false;
    const scopesToCheck = rootEl ? [rootEl, document] : [document];
    for (const sc of scopesToCheck) {
      const nodes = sc.querySelectorAll(OPEN_DROPDOWN_SEL);
      for (const n of nodes) {
        if (!isVisibleElement(n)) continue;
        // Skip ARIA listboxes that are permanent select/grid widgets
        if (n.matches(".erp-win-tabs, [data-no-esc-hide]")) continue;
        if (n.matches("ul, div") && (n.matches(".ef-searchable-options, .smx-dd, .gtr-combo-menu, [data-combo-menu], .app-select-dropdown, .app-select-menu, .mqc-dd, .glm-dd, .vhc-dd"))) {
          n.hidden = true;
          n.classList.remove("is-open", "open", "show");
          closed = true;
        }
      }
      if (closed) break;
    }
    return closed;
  }

  function removeStrip(entry) {
    if (entry && entry.stripEl && entry.stripEl.parentNode) {
      const wasFixed = entry.stripEl.classList.contains("is-fixed");
      entry.stripEl.parentNode.removeChild(entry.stripEl);
      if (wasFixed && !document.querySelector(".erp-sc-strip.is-fixed")) {
        document.body.classList.remove("erp-has-sc-strip");
      }
    }
    if (entry) entry.stripEl = null;
  }

  function renderStrip(entry) {
    if (!entry || !entry.config || !entry.config.showStrip) {
      removeStrip(entry);
      return;
    }
    const host = entry.config.stripHost || entry.rootEl;
    if (!host || !host.isConnected) {
      removeStrip(entry);
      return;
    }
    // Enforce no double footer bar rule
    if (!entry.config.stripHost && hasExistingFooter(entry.rootEl)) {
      removeStrip(entry);
      return;
    }

    const items = (Array.isArray(entry.config.items) ? entry.config.items : [])
      .filter(it => it && it.label && it.inStrip !== false)
      .filter(it => {
        if (typeof it.when === "function") {
          try { return Boolean(it.when()); } catch (_) { return false; }
        }
        return true;
      })
      .slice(0, MAX_STRIP_ITEMS);

    if (!items.length) {
      removeStrip(entry);
      return;
    }

    // Reuse or remove any old strip belonging to same host/scope
    let strip = entry.stripEl;
    if (!strip || !strip.isConnected) {
      const existing = host.querySelector ? host.querySelector(`:scope > .erp-sc-strip[data-sc-scope="${CSS.escape(entry.scopeId)}"]`) : null;
      if (existing) strip = existing;
      else {
        // Remove stale strip from another scope directly mounted on the same host
        const other = host.querySelector ? host.querySelector(":scope > .erp-sc-strip") : null;
        if (other && other.parentNode) other.parentNode.removeChild(other);
        strip = document.createElement("div");
        strip.className = "erp-sc-strip";
        strip.setAttribute("role", "toolbar");
        strip.setAttribute("aria-label", "Keyboard shortcuts");
        if (entry.config.fixed) {
          strip.classList.add("is-fixed");
          document.body.classList.add("erp-has-sc-strip");
          document.body.appendChild(strip);
        } else {
          host.appendChild(strip);
        }
      }
      entry.stripEl = strip;
    }
    strip.dataset.scScope = entry.scopeId;

    const wrap = document.createElement("div");
    wrap.className = "erp-sc-strip-items";

    for (const it of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "erp-sc-item";
      const keyLabel = formatKeyLabel(it.combo);
      btn.title = `${it.label} (${keyLabel})`;
      btn.setAttribute("aria-label", `${it.label} (${keyLabel})`);

      const k = document.createElement("span");
      k.className = "erp-sc-key";
      k.textContent = keyLabel;

      const l = document.createElement("span");
      l.className = "erp-sc-lbl";
      l.textContent = it.label;

      btn.appendChild(k);
      btn.appendChild(l);
      btn.addEventListener("click", ev => {
        ev.preventDefault();
        if (typeof it.run === "function") it.run(ev);
        refresh(entry.scopeId);
      });
      wrap.appendChild(btn);
    }

    strip.innerHTML = "";
    strip.appendChild(wrap);

    let metaText = "";
    if (typeof entry.config.meta === "function") {
      try { metaText = String(entry.config.meta() || ""); } catch (_) { metaText = ""; }
    } else if (entry.config.meta) {
      metaText = String(entry.config.meta);
    }
    if (metaText) {
      const meta = document.createElement("span");
      meta.className = "erp-sc-meta";
      meta.textContent = metaText;
      strip.appendChild(meta);
    }
  }

  function onGlobalKeyDown(ev) {
    // 0. Always let Ctrl+K / Meta+K pass through to global T-Code palette in script.js
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key || "").toLowerCase() === "k") {
      return;
    }

    const activeEl = ev.target || document.activeElement;

    // 1. Never intercept Ctrl+A / Meta+A inside editable fields (preserve Select All)
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key || "").toLowerCase() === "a" && isTextSelectableInput(activeEl)) {
      return;
    }

    const entry = getActiveScope(activeEl);
    if (!entry) return;

    const cfg = entry.config || {};
    const keyLow = String(ev.key || "").toLowerCase();
    const editing = isEditable(activeEl);

    // 2. Strict Escape priority: (1) dropdown/combobox -> (2) modal/drawer -> (3) clear/back form
    if (keyLow === "escape" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      if (typeof cfg.closeDropdown === "function") {
        try {
          if (cfg.closeDropdown(ev) === true) {
            ev.preventDefault();
            ev.stopPropagation();
            return;
          }
        } catch (_) {}
      }
      if (closeAnyGenericDropdown(entry.rootEl)) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      if (typeof cfg.closeModal === "function") {
        try {
          if (cfg.closeModal(ev) === true) {
            ev.preventDefault();
            ev.stopPropagation();
            refresh(entry.scopeId);
            return;
          }
        } catch (_) {}
      }
      if (typeof cfg.onEscape === "function") {
        try {
          if (cfg.onEscape(ev) !== false) {
            ev.preventDefault();
            refresh(entry.scopeId);
            return;
          }
        } catch (_) {}
      }
      // Fall through to any explicit Escape item if present
    }

    // 3. Never intercept ArrowUp, ArrowDown, Enter inside inputs/selects/open comboboxes
    if ((keyLow === "arrowup" || keyLow === "arrowdown" || keyLow === "enter") && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      if (editing || hasOpenDropdown(entry.rootEl)) {
        return;
      }
    }

    const items = Array.isArray(cfg.items) ? cfg.items : [];
    for (const it of items) {
      if (!it || typeof it.run !== "function") continue;
      if (!eventMatchesCombo(ev, it.combo)) continue;

      const norm = normalizeCombo(it.combo);
      // Skip items explicitly not allowed while typing
      const defaultAllowInInput = norm.includes("ctrl+") || norm.includes("alt+") || /^f\d+$/.test(norm) || norm === "escape";
      const allowInInput = typeof it.allowInInput === "boolean" ? it.allowInInput : defaultAllowInInput;
      if (editing && !allowInInput) return;

      if (typeof it.when === "function") {
        let ok = false;
        try { ok = Boolean(it.when(ev)); } catch (_) { ok = false; }
        if (!ok) continue;
      }

      // F5 preventDefault ONLY when active form has an F5 handler (which we just matched)
      ev.preventDefault();
      if (it.stopPropagation) ev.stopPropagation();
      try { it.run(ev); } catch (err) { console.error("[erpShortcuts]", entry.scopeId, it.combo, err); }
      refresh(entry.scopeId);
      return;
    }
  }

  function register(scopeId, rootEl, config) {
    if (!scopeId || !rootEl) return null;
    pruneDisconnected();
    const prev = scopes.get(scopeId);
    if (prev && prev.rootEl !== rootEl) removeStrip(prev);

    const entry = {
      scopeId: String(scopeId),
      rootEl,
      config: config || {},
      seq: ++seq,
      stripEl: prev && prev.rootEl === rootEl ? prev.stripEl : null
    };
    scopes.set(entry.scopeId, entry);
    renderStrip(entry);
    return {
      refresh: () => refresh(entry.scopeId),
      unregister: () => unregister(entry.scopeId)
    };
  }

  function unregister(scopeId) {
    const id = String(scopeId || "");
    const entry = scopes.get(id);
    if (!entry) return;
    removeStrip(entry);
    scopes.delete(id);
  }

  function refresh(scopeId) {
    pruneDisconnected();
    if (scopeId) {
      const entry = scopes.get(String(scopeId));
      if (entry) renderStrip(entry);
      return;
    }
    for (const entry of scopes.values()) renderStrip(entry);
  }

  function setTitleHint(el, label, combo) {
    if (!el || !combo) return;
    const keyLabel = formatKeyLabel(combo);
    const clean = String(label || el.textContent || "").replace(/\s*\[[^\]]+\]\s*/g, " ").trim();
    el.title = clean ? `${clean} (${keyLabel})` : keyLabel;
  }

  function cleanButtonLabel(el) {
    if (!el) return;
    const raw = String(el.textContent || "");
    const match = raw.match(/\[([^\]]+)\]/);
    if (!match) return;
    const combo = match[1].trim();
    const clean = raw.replace(/\s*\[[^\]]+\]\s*/g, " ").replace(/\s{2,}/g, " ").trim();
    if (clean) {
      el.textContent = clean;
      if (!el.title || !el.title.includes(combo)) {
        el.title = `${clean} (${formatKeyLabel(combo)})`;
      }
    }
  }

  document.addEventListener("keydown", onGlobalKeyDown, true);

  window.erpShortcuts = {
    __unified: true,
    register,
    unregister,
    refresh,
    setTitleHint,
    cleanButtonLabel,
    isEditable,
    hasOpenDropdown: rootEl => Boolean(hasOpenDropdown(rootEl))
  };
})();
