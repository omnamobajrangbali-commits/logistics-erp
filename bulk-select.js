"use strict";
(() => {
  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function confirmDelete({ title = "Confirm Delete", count = 0, unit = "record", note = "", message = "", confirmLabel = "Delete Selected" } = {}) {
    return new Promise(resolve => {
      const wrap = document.createElement("div");
      wrap.className = "bs-modal";
      const bodyHtml = message
        ? `${esc(message)}${note ? `<div class="bs-modal-note">${esc(note)}</div>` : ""}`
        : `Are you sure you want to delete <strong>${count}</strong> selected ${esc(unit)}${count === 1 ? "" : "s"}?${note ? `<div class="bs-modal-note">${esc(note)}</div>` : ""}`;
      wrap.innerHTML = `
        <div class="bs-modal-card" role="dialog" aria-modal="true" aria-labelledby="bsModalTitle">
          <h3 class="bs-modal-title" id="bsModalTitle">${esc(title)}</h3>
          <div class="bs-modal-body">${bodyHtml}</div>
          <div class="bs-modal-actions">
            <button type="button" class="bs-btn" data-bs-act="cancel">Cancel</button>
            <button type="button" class="bs-btn bs-btn-danger" data-bs-act="confirm">${esc(confirmLabel)}</button>
          </div>
        </div>`;
      const done = val => {
        document.removeEventListener("keydown", onKey);
        wrap.remove();
        resolve(val);
      };
      const onKey = ev => {
        if (ev.key === "Escape") done(false);
      };
      wrap.addEventListener("click", ev => {
        const act = ev.target.closest("[data-bs-act]")?.dataset.bsAct;
        if (act === "confirm") done(true);
        else if (act === "cancel" || ev.target === wrap) done(false);
      });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(wrap);
      wrap.querySelector('[data-bs-act="cancel"]')?.focus();
    });
  }

  function confirmAction({ title = "Confirm Action", message = "", note = "", confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false } = {}) {
    return new Promise(resolve => {
      const wrap = document.createElement("div");
      wrap.className = "bs-modal";
      wrap.innerHTML = `
        <div class="bs-modal-card" role="dialog" aria-modal="true" aria-labelledby="bsModalTitle">
          <h3 class="bs-modal-title${danger ? "" : " is-info"}" id="bsModalTitle">${esc(title)}</h3>
          <div class="bs-modal-body">
            <div style="white-space:pre-line">${esc(message)}</div>
            ${note ? `<div class="bs-modal-note">${esc(note)}</div>` : ""}
          </div>
          <div class="bs-modal-actions">
            <button type="button" class="bs-btn" data-bs-act="cancel">${esc(cancelLabel)}</button>
            <button type="button" class="bs-btn ${danger ? "bs-btn-danger" : "bs-btn-primary"}" data-bs-act="confirm">${esc(confirmLabel)}</button>
          </div>
        </div>`;
      const done = val => {
        document.removeEventListener("keydown", onKey);
        wrap.remove();
        resolve(val);
      };
      const onKey = ev => {
        if (ev.key === "Escape") done(false);
      };
      wrap.addEventListener("click", ev => {
        const act = ev.target.closest("[data-bs-act]")?.dataset.bsAct;
        if (act === "confirm") done(true);
        else if (act === "cancel" || ev.target === wrap) done(false);
      });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(wrap);
      wrap.querySelector('[data-bs-act="cancel"]')?.focus();
    });
  }

  function promptText({ title = "Confirmation Required", message = "", placeholder = "", confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, inputType = "text" } = {}) {
    return new Promise(resolve => {
      const wrap = document.createElement("div");
      wrap.className = "bs-modal";
      wrap.innerHTML = `
        <div class="bs-modal-card" role="dialog" aria-modal="true" aria-labelledby="bsModalTitle">
          <h3 class="bs-modal-title${danger ? "" : " is-info"}" id="bsModalTitle">${esc(title)}</h3>
          <div class="bs-modal-body">
            <div style="white-space:pre-line;margin-bottom:10px">${esc(message)}</div>
            <input type="${inputType === "password" ? "password" : "text"}" class="bs-modal-input" autocomplete="off" placeholder="${esc(placeholder)}" />
          </div>
          <div class="bs-modal-actions">
            <button type="button" class="bs-btn" data-bs-act="cancel">${esc(cancelLabel)}</button>
            <button type="button" class="bs-btn ${danger ? "bs-btn-danger" : "bs-btn-primary"}" data-bs-act="confirm">${esc(confirmLabel)}</button>
          </div>
        </div>`;
      const inp = wrap.querySelector(".bs-modal-input");
      const done = val => {
        document.removeEventListener("keydown", onKey);
        wrap.remove();
        resolve(val);
      };
      const onKey = ev => {
        if (ev.key === "Escape") done(null);
        else if (ev.key === "Enter" && document.activeElement === inp) {
          ev.preventDefault();
          done(inp.value);
        }
      };
      wrap.addEventListener("click", ev => {
        const act = ev.target.closest("[data-bs-act]")?.dataset.bsAct;
        if (act === "confirm") done(inp.value);
        else if (act === "cancel" || ev.target === wrap) done(null);
      });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(wrap);
      inp?.focus();
    });
  }

  /**
   * Reusable multi-select controller for any register table.
   * Usage:
   *   const sel = window.erpBulkSelect.create({ unit: "section", note: "...", onDelete: async (ids) => ... });
   *   sel.mountBar(beforeNode); // inserts bar right before table wrapper
   *   sel.syncTable(tableEl, rows); // injects checkboxes & keeps selection in sync
   */
  function create({
    unit = "record",
    title = "Confirm Bulk Delete",
    note = "Records linked to active transactions or child entries will be safely skipped.",
    confirmLabel = "Delete Selected",
    hint = "",
    onDelete
  } = {}) {
    const selected = new Set();
    let bar = null;
    let currentIds = [];
    let currentTable = null;
    let busy = false;
    let statusMsg = "";
    let statusKind = "";

    function updateBar() {
      if (!bar) return;
      const count = selected.size;
      bar.hidden = count === 0 && !statusMsg;
      const pill = bar.querySelector("[data-bs-count]");
      const label = bar.querySelector("[data-bs-label]");
      const delBtn = bar.querySelector("[data-bs-delete]");
      const clrBtn = bar.querySelector("[data-bs-clear]");
      const msgEl = bar.querySelector("[data-bs-msg]");
      if (pill) pill.textContent = String(count);
      if (label) label.textContent = `${unit}${count === 1 ? "" : "s"} selected`;
      if (delBtn) {
        delBtn.disabled = busy || count === 0;
        delBtn.textContent = busy ? "Deleting..." : confirmLabel;
      }
      if (clrBtn) clrBtn.disabled = busy || count === 0;
      if (msgEl) {
        const text = statusMsg || hint || "";
        msgEl.textContent = text;
        msgEl.hidden = !text;
        msgEl.className = `bs-bar-msg${statusKind ? ` is-${statusKind}` : ""}`;
      }
    }

    function updateCheckboxes() {
      if (!currentTable) return;
      const allBox = currentTable.querySelector("thead input.bs-check-all");
      const boxes = [...currentTable.querySelectorAll("tbody input.bs-check-row")];
      let checked = 0;
      for (const b of boxes) {
        const id = b.dataset.bsId;
        const on = selected.has(id);
        b.checked = on;
        if (on) checked++;
        b.closest("tr")?.classList.toggle("bs-selected", on);
      }
      if (allBox) {
        allBox.checked = boxes.length > 0 && checked === boxes.length;
        allBox.indeterminate = checked > 0 && checked < boxes.length;
        allBox.disabled = boxes.length === 0;
      }
    }

    function ensureBar(anchorEl) {
      if (bar && bar.isConnected) return bar;
      bar = document.createElement("div");
      bar.className = "bs-bar";
      bar.hidden = true;
      bar.innerHTML = `
        <div class="bs-bar-left">
          <span class="bs-count-pill" data-bs-count>0</span>
          <span data-bs-label>${esc(unit)}s selected</span>
          <span class="bs-bar-msg" data-bs-msg hidden></span>
        </div>
        <div class="bs-bar-actions">
          <button type="button" class="bs-btn" data-bs-clear>Clear</button>
          <button type="button" class="bs-btn bs-btn-danger" data-bs-delete>${esc(confirmLabel)}</button>
        </div>`;
      bar.addEventListener("click", async ev => {
        if (ev.target.closest("[data-bs-clear]")) {
          selected.clear();
          statusMsg = "";
          statusKind = "";
          updateBar();
          updateCheckboxes();
          return;
        }
        if (ev.target.closest("[data-bs-delete]")) {
          if (busy || !selected.size || typeof onDelete !== "function") return;
          const ids = [...selected];
          const ok = await confirmDelete({ title, count: ids.length, unit, note, confirmLabel });
          if (!ok) return;
          busy = true;
          statusMsg = `Deleting ${ids.length} ${unit}${ids.length === 1 ? "" : "s"}...`;
          statusKind = "info";
          updateBar();
          try {
            const result = await onDelete(ids);
            if (result === false) {
              statusMsg = "Delete failed. Selection kept — check the error message above and retry.";
              statusKind = "error";
            } else {
              selected.clear();
              statusMsg = "";
              statusKind = "";
            }
          } catch (err) {
            statusMsg = err?.message || "Delete failed. Please try again.";
            statusKind = "error";
          } finally {
            busy = false;
            updateBar();
            updateCheckboxes();
          }
        }
      });
      if (anchorEl && anchorEl.parentNode) {
        anchorEl.parentNode.insertBefore(bar, anchorEl);
      }
      return bar;
    }

    function bindTable(tableEl, { anchorEl, validIds, onToggle } = {}) {
      currentTable = tableEl;
      if (anchorEl) ensureBar(anchorEl);
      if (Array.isArray(validIds)) {
        const allow = new Set(validIds.map(String));
        for (const id of [...selected]) {
          if (!allow.has(id)) selected.delete(id);
        }
        currentIds = validIds.map(String);
      }
      if (tableEl && !tableEl.__bsBound) {
        tableEl.__bsBound = true;
        tableEl.addEventListener("change", ev => {
          const target = ev.target;
          if (!target.matches("input.bs-check")) return;
          if (target.classList.contains("bs-check-all")) {
            const boxes = [...tableEl.querySelectorAll("tbody input.bs-check-row")];
            if (target.checked) boxes.forEach(b => selected.add(b.dataset.bsId));
            else boxes.forEach(b => selected.delete(b.dataset.bsId));
          } else if (target.classList.contains("bs-check-row")) {
            const id = target.dataset.bsId;
            if (id) {
              if (target.checked) selected.add(id);
              else selected.delete(id);
            }
          }
          updateBar();
          updateCheckboxes();
          if (typeof onToggle === "function") onToggle([...selected]);
        });
      }
      updateBar();
      updateCheckboxes();
    }

    function clear() {
      selected.clear();
      updateBar();
      updateCheckboxes();
    }

    function getIds() { return [...selected]; }

    function headerCell(label = "Select all rows") {
      return `<th class="bs-check-col"><input type="checkbox" class="bs-check bs-check-all" aria-label="${esc(label)}"></th>`;
    }

    function rowCell(id, label = "Select row") {
      const s = String(id ?? "");
      const checked = selected.has(s) ? " checked" : "";
      return `<td class="bs-check-col"><input type="checkbox" class="bs-check bs-check-row" data-bs-id="${esc(s)}" aria-label="${esc(label)}"${checked}></td>`;
    }

    return {
      ensureBar,
      bindTable,
      clear,
      getIds,
      headerCell,
      rowCell,
      getCurrentIds: () => [...currentIds]
    };
  }

  window.erpBulkSelect = { create, confirmDelete, confirmAction, promptText };
})();
