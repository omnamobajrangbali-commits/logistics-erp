/* Shared delegated tactile feedback for dynamically rendered ERP Refresh buttons. */
(function () {
  "use strict";
  if (window.__erpRefreshBurstDelegationInstalled) return;
  window.__erpRefreshBurstDelegationInstalled = true;

  const pendingCleanup = new WeakMap();

  // Shared refresh runner: one consistent icon-only circular control across ERP modules.
  const refreshSvg = '<svg class="erp-refresh-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M20 7v5h-5M4 17v-5h5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  if (!document.getElementById("erp-refresh-runner-styles")) {
    const style = document.createElement("style");
    style.id = "erp-refresh-runner-styles";
    style.textContent = '@keyframes erpSpin{to{transform:rotate(360deg)}}.erp-refresh-icon{display:block;width:14px;height:14px;flex:0 0 14px;vertical-align:middle}.is-refreshing .erp-refresh-icon{animation:erpSpin .8s linear infinite}.erp-refresh-icon-btn,button[data-erp-refresh="icon"]{box-sizing:border-box;width:34px;height:34px;min-width:34px;max-width:34px;min-height:34px;max-height:34px;padding:0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex:0 0 34px;overflow:hidden;white-space:nowrap;line-height:1;position:static}.erp-refresh-icon-btn>.erp-refresh-icon,button[data-erp-refresh="icon"]>.erp-refresh-icon{margin:0}.erp-refresh-text-btn{box-sizing:border-box;width:auto;min-width:0;height:34px;min-height:34px;padding:0 14px;border-radius:6px;gap:8px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;overflow:visible}.erp-refresh-text-btn .erp-refresh-running{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}';
    (document.head || document.documentElement).appendChild(style);
  }
  window.runWithButtonRefresh = async function (btn, asyncFn) {
    if (!btn || typeof asyncFn !== "function" || btn.disabled) return;
    const original = btn.innerHTML;
    const originalDisabled = btn.disabled;
    const originalBusy = btn.getAttribute("aria-busy");
    const originalLabel = btn.getAttribute("aria-label");
    const visibleLabel = String(btn.textContent || "").trim();
    const accessibleLabel = String(btn.getAttribute("aria-label") || "").trim();
    const isIconButton = btn.getAttribute("data-erp-refresh") === "icon"
      || btn.classList.contains("erp-refresh-icon-btn")
      || /^(refresh|reload|sync)$/i.test(visibleLabel)
      || /^(refresh|reload|sync)$/i.test(accessibleLabel);
    const isTextButton = !isIconButton;
    if (isIconButton) {
      btn.dataset.erpRefresh = "icon";
      btn.classList.add("erp-refresh-icon-btn");
    } else {
      btn.classList.remove("erp-refresh-icon-btn");
      btn.classList.add("erp-refresh-text-btn");
    }
    if (isIconButton && !btn.getAttribute("title")) btn.setAttribute("title", "Refresh");
    btn.setAttribute("aria-label", "Refreshing...");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.classList.add("is-refreshing");
    btn.innerHTML = isTextButton
      ? '<span class="erp-refresh-running">' + refreshSvg + '<span>Refreshing...</span></span>'
      : refreshSvg;
    try {
      const result = await asyncFn();
      if (result && typeof result.ok === "boolean" && !result.ok) {
        const error = new Error("Refresh failed (" + result.status + ")");
        error.status = result.status;
        throw error;
      }
      const refreshScope = btn.closest(".smx-shell, .vm2-shell, .dm-shell, .em-shell, .gst-shell, .tax-shell, .otc-shell, .enq-shell, .ldm-shell, .glm-shell, .ef-window, #companyModuleContainer") || btn.parentElement || document;
      refreshScope.querySelectorAll('[data-refresh-error], .erp-fetch-error').forEach(function (el) {
        if (el && el.isConnected) { el.textContent = ""; el.hidden = true; }
      });
      return result;
    } catch (error) {
      if (error && error.name === "AbortError") return;
      throw error;
    } finally {
      btn.classList.remove("is-refreshing");
      btn.disabled = originalDisabled;
      if (originalBusy === null) btn.removeAttribute("aria-busy");
      else btn.setAttribute("aria-busy", originalBusy);
      if (originalLabel === null) {
        if (isIconButton) btn.setAttribute("aria-label", "Refresh");
        else btn.removeAttribute("aria-label");
      } else btn.setAttribute("aria-label", originalLabel);
      if (btn.isConnected) btn.innerHTML = original;
    }
  };
  
  // Normalize refresh/reload/sync controls as soon as they render, including
  // buttons injected later by dynamically mounted ERP modules.
  function decorateRefreshButtons(root) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    const buttons = [];
    if (root.matches?.("button")) buttons.push(root);
    root.querySelectorAll("button").forEach((button) => buttons.push(button));
    buttons.forEach(function (button) {
      if (button.classList.contains("is-refreshing")) return;
      const visibleLabel = String(button.textContent || "").trim();
      const accessibleLabel = String(button.getAttribute("aria-label") || "").trim();
      const explicitlyIconOnly = button.getAttribute("data-erp-refresh") === "icon" || button.classList.contains("erp-refresh-icon-btn");
      const exactRefreshLabel = /^(refresh|reload|sync)$/i.test(visibleLabel) || /^(refresh|reload|sync)$/i.test(accessibleLabel);
      if (!explicitlyIconOnly && !exactRefreshLabel) { button.classList.remove("erp-refresh-icon-btn"); return; }
      button.dataset.erpRefresh = "icon";
      button.classList.add("erp-refresh-icon-btn");
      button.classList.remove("erp-refresh-text-btn");
      button.setAttribute("title", "Refresh");
      button.setAttribute("aria-label", "Refresh");
      if (!button.querySelector(".erp-refresh-icon") || button.children.length !== 1) button.innerHTML = refreshSvg;
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { decorateRefreshButtons(document); }, { once: true });
  } else {
    decorateRefreshButtons(document);
  }
  // Company register refresh reuses the existing saved-companies loader.
  document.addEventListener("click", function (event) {
    const refreshButton = event.target && typeof event.target.closest === "function"
      ? event.target.closest("#refreshCompanyRegisterBtn")
      : null;
    if (!refreshButton || refreshButton.disabled) return;
    const viewButton = document.getElementById("viewCompaniesBtn");
    if (viewButton && !viewButton.disabled) viewButton.click();
  }, false);

  if (typeof MutationObserver !== "undefined" && document.documentElement) {
    const pendingRefreshRoots = new Set();
    let refreshDecorateRaf = 0;
    const refreshObserver = new MutationObserver(function (records) {
      records.forEach(function (record) {
        record.addedNodes.forEach(function (node) {
          if (node.nodeType === 1 && (node.matches?.("button") || node.querySelector?.("button"))) pendingRefreshRoots.add(node);
        });
      });
      if (refreshDecorateRaf) return;
      refreshDecorateRaf = requestAnimationFrame(function () {
        refreshDecorateRaf = 0;
        const roots = [...pendingRefreshRoots];
        pendingRefreshRoots.clear();
        roots.forEach(decorateRefreshButtons);
      });
    });
    refreshObserver.observe(document.documentElement, { childList: true, subtree: true });
  }



  document.addEventListener("click", function (event) {
    const target = event.target;
    const button = target && typeof target.closest === "function"
      ? target.closest(".erp-refresh-icon-btn")
      : null;

    if (!button || button.disabled || button.getAttribute("aria-disabled") === "true") return;

    const previousCleanup = pendingCleanup.get(button);
    if (previousCleanup) previousCleanup();

    let timerId = 0;
    const onAnimationEnd = function (animationEvent) {
      if (animationEvent.target !== button || animationEvent.animationName !== "erpRefreshBurstPulse") return;
      cleanup();
    };
    const cleanup = function () {
      window.clearTimeout(timerId);
      button.removeEventListener("animationend", onAnimationEnd);
      button.classList.remove("is-refresh-burst");
      if (pendingCleanup.get(button) === cleanup) pendingCleanup.delete(button);
    };

    button.classList.remove("is-refresh-burst");
    button.addEventListener("animationend", onAnimationEnd);
    pendingCleanup.set(button, cleanup);
    window.requestAnimationFrame(function () {
      if (button.isConnected && pendingCleanup.get(button) === cleanup) button.classList.add("is-refresh-burst");
    });
    timerId = window.setTimeout(cleanup, 650);
  }, false);
})();
