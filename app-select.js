"use strict";
/**
 * Global Reusable Hybrid Searchable Dropdown Component (<AppSelect />)
 * Vanilla JS equivalent implementing the full ERP AppSelect contract:
 *   mode: "single" | "multi"
 *   options: Array<{ value, label, meta?, icon?, disabled? } | string>
 *   value: string | string[] | null
 *   onChange: (nextValue) => void
 *   placeholder?, searchPlaceholder?, searchable?, clearable?,
 *   showIcons?, maxVisibleTags?, loading?, emptyText?, allowCreate?,
 *   onCreate?(query): Promise<{ ok?, value?, label?, name? } | string | void>,
 *   disabled?, error?, onSearch?(query): Promise<options[]>
 */
(() => {
  const SEARCH_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
  const CHEVRON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
  const CHECK_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const CLEAR_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

  let activeCloser = null;
  let instanceSeq = 0;
  function closeAll() {
    if (typeof activeCloser === "function") {
      const fn = activeCloser;
      activeCloser = null;
      fn();
    }
  }

  document.addEventListener("mousedown", e => {
    if (!e.target.closest?.(".app-select")) closeAll();
  });

  function normalizeOptions(rawOpts) {
    if (!Array.isArray(rawOpts)) return [];
    return rawOpts.map(item => {
      if (item && typeof item === "object") {
        return {
          value: String(item.value ?? item.label ?? ""),
          label: String(item.label ?? item.value ?? ""),
          meta: item.meta ? String(item.meta) : "",
          icon: item.icon || "",
          disabled: Boolean(item.disabled)
        };
      }
      const s = String(item ?? "");
      return { value: s, label: s, meta: "", icon: "", disabled: false };
    }).filter(o => o.value !== "");
  }

  function create(cfg = {}) {
    const mode = cfg.mode === "multi" ? "multi" : "single";
    const searchable = cfg.searchable !== false;
    const clearable = cfg.clearable !== false;
    const showIcons = Boolean(cfg.showIcons);
    const maxVisibleTags = Math.max(1, Number(cfg.maxVisibleTags || 2));
    const allowCreate = Boolean(cfg.allowCreate);
    const onCreate = typeof cfg.onCreate === "function" ? cfg.onCreate : null;
    const emptyText = cfg.emptyText || "No matching options";
    const onSearch = typeof cfg.onSearch === "function" ? cfg.onSearch : null;
    const onChange = typeof cfg.onChange === "function" ? cfg.onChange : () => {};
    const theme = cfg.theme ? String(cfg.theme) : "";
    const showDots = Boolean(cfg.showDots);
    const baseId = cfg.id ? String(cfg.id) : ("app-select-" + (++instanceSeq));
    const baseName = cfg.name ? String(cfg.name) : baseId.replace(/-/g, "_");
    const labelId = cfg.labelId ? String(cfg.labelId) : "";
    const DOT_COLORS = ["#2563eb", "#0891b2", "#059669", "#d97706", "#7c3aed", "#e11d48", "#0d9488", "#4f46e5"];

    let options = normalizeOptions(cfg.options);
    let loading = Boolean(cfg.loading);
    let disabled = Boolean(cfg.disabled);
    let error = cfg.error ? String(cfg.error) : "";
    let isOpen = false;
    let query = "";
    let highlightIdx = -1;
    let searchTimer = null;
    let searchSeq = 0;

    let selectedValues = mode === "multi"
      ? (Array.isArray(cfg.value) ? cfg.value.map(String).filter(Boolean) : [])
      : (cfg.value != null && cfg.value !== "" ? [String(cfg.value)] : []);

    const root = document.createElement("div");
    root.className = "app-select" + (mode === "multi" ? " is-multi" : " is-single");
    if (theme) root.dataset.theme = theme;
    if (disabled) root.classList.add("is-disabled");
    if (error) root.classList.add("has-error");

    const trigger = document.createElement("div");
    trigger.className = "app-select-trigger";
    trigger.setAttribute("role", "combobox");
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    if (labelId) trigger.setAttribute("aria-labelledby", labelId);
    trigger.tabIndex = disabled ? -1 : 0;

    const valueWrap = document.createElement("div");
    valueWrap.className = "app-select-value";

    const iconsWrap = document.createElement("div");
    iconsWrap.className = "app-select-icons";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "app-select-clear";
    clearBtn.setAttribute("aria-label", "Clear selection");
    clearBtn.innerHTML = CLEAR_SVG;
    clearBtn.hidden = true;

    const caretBtn = document.createElement("span");
    caretBtn.className = "app-select-caret";
    caretBtn.setAttribute("aria-hidden", "true");
    caretBtn.innerHTML = CHEVRON_SVG;

    iconsWrap.append(clearBtn, caretBtn);
    trigger.append(valueWrap, iconsWrap);

    const popover = document.createElement("div");
    popover.className = "app-select-popover";
    popover.hidden = true;

    let searchInput = null;
    if (searchable) {
      const searchWrap = document.createElement("div");
      searchWrap.className = "app-select-search-wrap";
      const sIcon = document.createElement("span");
      sIcon.className = "app-select-search-icon";
      sIcon.innerHTML = SEARCH_SVG;
      searchInput = document.createElement("input");
      searchInput.type = "text";
      searchInput.id = baseId + "-search";
      searchInput.name = baseName + "_search";
      searchInput.className = "app-select-search";
      searchInput.placeholder = cfg.searchPlaceholder || "Type to search...";
      searchInput.setAttribute("aria-label", cfg.searchPlaceholder || "Search options");
      searchInput.autocomplete = "off";
      searchWrap.append(sIcon, searchInput);
      popover.appendChild(searchWrap);
    }

    const listEl = document.createElement("div");
    listEl.className = "app-select-list";
    listEl.setAttribute("role", "listbox");
    if (mode === "multi") listEl.setAttribute("aria-multiselectable", "true");
    popover.appendChild(listEl);

    const errEl = document.createElement("div");
    errEl.className = "app-select-error";
    errEl.hidden = !error;
    errEl.textContent = error;

    root.append(trigger, popover, errEl);

    const findOption = val => options.find(o => o.value === val) || { value: val, label: val, icon: "" };

    function renderIconHtml(iconKey) {
      if (!iconKey) return "";
      if (typeof iconKey === "string" && iconKey.trim().startsWith("<svg")) return iconKey;
      const fn = window.ERP_ICONS;
      return typeof fn === "function" ? fn(iconKey) : (fn && fn[iconKey] ? fn[iconKey] : "");
    }

    function emitChange() {
      const out = mode === "multi" ? [...selectedValues] : (selectedValues[0] ?? "");
      onChange(out);
    }

    function renderTrigger() {
      valueWrap.replaceChildren();
      clearBtn.hidden = !clearable || disabled || selectedValues.length === 0;
      if (!selectedValues.length) {
        const ph = document.createElement("span");
        ph.className = "app-select-placeholder";
        ph.textContent = cfg.placeholder || "Select...";
        valueWrap.appendChild(ph);
        return;
      }
      if (mode === "single") {
        const opt = findOption(selectedValues[0]);
        const span = document.createElement("span");
        span.className = "app-select-single-label";
        if (showIcons && opt.icon) {
          const ic = document.createElement("span");
          ic.className = "app-select-opt-icon";
          ic.innerHTML = renderIconHtml(opt.icon);
          if (ic.innerHTML) span.appendChild(ic);
        }
        const txt = document.createElement("span");
        txt.className = "as-text";
        txt.textContent = opt.label;
        span.appendChild(txt);
        valueWrap.appendChild(span);
        return;
      }
      const visible = selectedValues.slice(0, maxVisibleTags);
      visible.forEach(val => {
        const opt = findOption(val);
        const tag = document.createElement("span");
        tag.className = "app-select-tag";
        const t = document.createElement("span");
        t.className = "app-select-tag-text";
        t.textContent = opt.label;
        tag.appendChild(t);
        if (!disabled) {
          const rm = document.createElement("button");
          rm.type = "button";
          rm.className = "app-select-tag-rm";
          rm.setAttribute("aria-label", "Remove " + opt.label);
          rm.textContent = "×";
          rm.addEventListener("mousedown", e => {
            e.preventDefault();
            e.stopPropagation();
          });
          rm.addEventListener("click", e => {
            e.stopPropagation();
            selectedValues = selectedValues.filter(v => v !== val);
            renderTrigger();
            if (isOpen) renderList();
            emitChange();
          });
          tag.appendChild(rm);
        }
        valueWrap.appendChild(tag);
      });
      const overflow = selectedValues.length - visible.length;
      if (overflow > 0) {
        const more = document.createElement("span");
        more.className = "app-select-more-badge";
        more.title = selectedValues.slice(maxVisibleTags).map(v => findOption(v).label).join(", ");
        more.textContent = "+" + overflow + " more";
        valueWrap.appendChild(more);
      }
    }

    function getFilteredOptions() {
      const q = query.trim().toLowerCase();
      if (onSearch || !q) return options;
      return options.filter(o => o.label.toLowerCase().includes(q) || o.meta.toLowerCase().includes(q));
    }

    function selectItem(val, labelIfNew) {
      if (labelIfNew && !options.some(o => o.value === val)) {
        options.push({ value: val, label: labelIfNew, meta: "", icon: "", disabled: false });
      }
      if (mode === "single") {
        selectedValues = [val];
        renderTrigger();
        emitChange();
        close();
        trigger.focus();
      } else {
        if (selectedValues.includes(val)) selectedValues = selectedValues.filter(v => v !== val);
        else selectedValues = [...selectedValues, val];
        renderTrigger();
        renderList();
        emitChange();
      }
    }

    function renderList() {
      listEl.replaceChildren();
      if (loading) {
        const ld = document.createElement("div");
        ld.className = "app-select-loading";
        ld.textContent = "Loading options...";
        listEl.appendChild(ld);
        return;
      }
      const filtered = getFilteredOptions();
      const qTrim = query.trim();
      const canCreate = allowCreate && qTrim && !options.some(o => o.label.toLowerCase() === qTrim.toLowerCase() || o.value.toLowerCase() === qTrim.toLowerCase());
      const renderCount = filtered.length + (canCreate ? 1 : 0);
      if (highlightIdx >= renderCount) highlightIdx = renderCount > 0 ? 0 : -1;

      if (!filtered.length && !canCreate) {
        const emp = document.createElement("div");
        emp.className = "app-select-empty";
        emp.textContent = emptyText;
        listEl.appendChild(emp);
        return;
      }

      filtered.forEach((opt, idx) => {
        const isSel = selectedValues.includes(opt.value);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "app-select-option"
          + (isSel ? " is-selected" : "")
          + (idx === highlightIdx ? " is-highlighted" : "")
          + (opt.disabled ? " is-disabled" : "");
        btn.setAttribute("role", "option");
        btn.setAttribute("aria-selected", String(isSel));
        if (opt.disabled) btn.disabled = true;

        const main = document.createElement("span");
        main.className = "app-select-option-main";

        if (mode === "multi") {
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.id = baseId + "-opt-" + idx;
          cb.name = baseName + "_opt";
          cb.className = "app-select-checkbox";
          cb.setAttribute("aria-label", opt.label);
          cb.checked = isSel;
          cb.tabIndex = -1;
          main.appendChild(cb);
        }

        if (showIcons && opt.icon) {
          const ic = document.createElement("span");
          ic.className = "app-select-opt-icon";
          ic.innerHTML = renderIconHtml(opt.icon);
          if (ic.innerHTML) main.appendChild(ic);
        } else if (showDots && mode === "single") {
          const dot = document.createElement("span");
          dot.className = "app-select-opt-dot";
          dot.style.background = DOT_COLORS[idx % DOT_COLORS.length];
          main.appendChild(dot);
        }

        const txtWrap = document.createElement("span");
        txtWrap.className = "app-select-option-text";
        const lbl = document.createElement("span");
        lbl.className = "app-select-option-label";
        lbl.textContent = opt.label;
        txtWrap.appendChild(lbl);
        if (opt.meta) {
          const m = document.createElement("span");
          m.className = "app-select-option-meta";
          m.textContent = opt.meta;
          txtWrap.appendChild(m);
        }
        main.appendChild(txtWrap);
        btn.appendChild(main);

        if (mode === "single" && isSel) {
          const cm = document.createElement("span");
          cm.className = "app-select-check-mark";
          cm.innerHTML = CHECK_SVG;
          btn.appendChild(cm);
        }

        btn.addEventListener("mouseenter", () => {
          highlightIdx = idx;
          listEl.querySelectorAll(".app-select-option").forEach((n, i) => n.classList.toggle("is-highlighted", i === idx));
        });
        btn.addEventListener("mousedown", e => e.preventDefault());
        btn.addEventListener("click", e => {
          e.stopPropagation();
          if (opt.disabled) return;
          selectItem(opt.value);
        });
        listEl.appendChild(btn);
      });

      if (canCreate) {
        const idx = filtered.length;
        const cBtn = document.createElement("button");
        cBtn.type = "button";
        cBtn.className = "app-select-option app-select-option-create" + (idx === highlightIdx ? " is-highlighted" : "");
        cBtn.textContent = "Add New Option";
        cBtn.title = 'Add "' + qTrim + '" to this field';
        cBtn.addEventListener("mousedown", e => e.preventDefault());
        cBtn.addEventListener("click", async e => {
          e.stopPropagation();
          if (cBtn.disabled) return;
          cBtn.disabled = true;
          cBtn.textContent = "Saving New Option...";

          let finalVal = qTrim;
          let finalLabel = qTrim;

          if (onCreate) {
            try {
              const res = await onCreate(qTrim);
              if (res && typeof res === "object") {
                if (res.ok === false) {
                  cBtn.disabled = false;
                  cBtn.textContent = "Retry Add New Option";
                  return;
                }
                finalVal = String(res.value ?? res.name ?? qTrim);
                finalLabel = String(res.label ?? res.name ?? finalVal);
              } else if (typeof res === "string" && res.trim()) {
                finalVal = res.trim();
                finalLabel = res.trim();
              }
            } catch (_) {
              cBtn.disabled = false;
              cBtn.textContent = `+ Retry "${qTrim}"`;
              return;
            }
          }

          selectItem(finalVal, finalLabel);
        });
        listEl.appendChild(cBtn);
      }

      if (highlightIdx >= 0) {
        const hNode = listEl.querySelectorAll(".app-select-option")[highlightIdx];
        if (hNode) hNode.scrollIntoView({ block: "nearest" });
      }
    }

    function open(initialQuery = "") {
      if (disabled) return;
      const seed = typeof initialQuery === "string" ? initialQuery : "";
      if (isOpen) {
        if (seed && searchInput) {
          searchInput.value = query + seed;
          query = searchInput.value;
          searchInput.focus();
          renderList();
        }
        return;
      }
      closeAll();
      isOpen = true;
      root.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");
      popover.hidden = false;
      query = seed;
      highlightIdx = 0;
      if (searchInput) {
        searchInput.value = seed;
        searchInput.focus();
        try { searchInput.setSelectionRange(seed.length, seed.length); } catch {}
      }
      activeCloser = close;
      if (onSearch) {
        loading = true;
        renderList();
        const mySeq = ++searchSeq;
        Promise.resolve(onSearch(seed.trim())).then(res => {
          if (mySeq !== searchSeq) return;
          options = normalizeOptions(res);
          loading = false;
          renderList();
        }).catch(() => {
          if (mySeq !== searchSeq) return;
          loading = false;
          renderList();
        });
      } else {
        renderList();
      }
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      root.classList.remove("is-open");
      trigger.setAttribute("aria-expanded", "false");
      popover.hidden = true;
      if (activeCloser === close) activeCloser = null;
    }

    function handleKey(e) {
      if (disabled) return;
      const items = listEl.querySelectorAll(".app-select-option");
      if (e.key === "Escape") {
        if (isOpen) { e.preventDefault(); close(); trigger.focus(); }
        return;
      }
      if (e.key === "Tab") {
        if (isOpen) close();
        return;
      }
      if (!isOpen) {
        if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          open("");
          return;
        }
        // Instant type-to-search: start typing right after pressing Tab with zero clicks!
        if (searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          open(e.key);
          return;
        }
        if (searchable && e.key === "Backspace") {
          e.preventDefault();
          open("");
          return;
        }
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (items.length) { highlightIdx = (highlightIdx + 1) % items.length; renderList(); }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (items.length) { highlightIdx = (highlightIdx - 1 + items.length) % items.length; renderList(); }
      } else if (e.key === "Enter") {
        e.preventDefault();
        const target = items[highlightIdx];
        if (target && !target.disabled) target.click();
      }
    }

    trigger.addEventListener("click", e => {
      if (e.target.closest(".app-select-tag-rm") || e.target.closest(".app-select-clear")) return;
      if (isOpen) close(); else open("");
    });
    trigger.addEventListener("keydown", handleKey);

    clearBtn.addEventListener("mousedown", e => { e.preventDefault(); e.stopPropagation(); });
    clearBtn.addEventListener("click", e => {
      e.stopPropagation();
      selectedValues = [];
      renderTrigger();
      if (isOpen) renderList();
      emitChange();
    });

    if (searchInput) {
      searchInput.addEventListener("keydown", handleKey);
      searchInput.addEventListener("input", () => {
        query = searchInput.value;
        highlightIdx = 0;
        if (onSearch) {
          clearTimeout(searchTimer);
          const mySeq = ++searchSeq;
          loading = true;
          renderList();
          searchTimer = setTimeout(() => {
            Promise.resolve(onSearch(query.trim())).then(res => {
              if (mySeq !== searchSeq) return;
              options = normalizeOptions(res);
              loading = false;
              renderList();
            }).catch(() => {
              if (mySeq !== searchSeq) return;
              loading = false;
              renderList();
            });
          }, 200);
        } else {
          renderList();
        }
      });
    }

    renderTrigger();

    return {
      el: root,
      searchInputId: searchInput ? searchInput.id : "",
      getValue: () => mode === "multi" ? [...selectedValues] : (selectedValues[0] ?? ""),
      setValue(next) {
        selectedValues = mode === "multi"
          ? (Array.isArray(next) ? next.map(String).filter(Boolean) : [])
          : (next != null && next !== "" ? [String(next)] : []);
        renderTrigger();
        if (isOpen) renderList();
      },
      setOptions(nextOpts) {
        options = normalizeOptions(nextOpts);
        renderTrigger();
        if (isOpen) renderList();
      },
      setError(msg) {
        error = msg ? String(msg) : "";
        root.classList.toggle("has-error", Boolean(error));
        errEl.hidden = !error;
        errEl.textContent = error;
      },
      setDisabled(flag) {
        disabled = Boolean(flag);
        root.classList.toggle("is-disabled", disabled);
        trigger.tabIndex = disabled ? -1 : 0;
        if (disabled) close();
        renderTrigger();
      },
      focus: () => trigger.focus(),
      close
    };
  }

  window.AppSelect = { create, closeAll };
})();
