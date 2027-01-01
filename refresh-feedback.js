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
    style.textContent = '@keyframes erpSpin{to{transform:rotate(360deg)}}.erp-refresh-icon{display:block;width:14px;height:14px;flex:0 0 14px;vertical-align:middle}.is-refreshing .erp-refresh-icon{animation:erpSpin .8s linear infinite}.erp-refresh-circle-btn{width:34px;height:34px;min-width:34px;padding:0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;overflow:hidden;white-space:nowrap;line-height:1}.erp-refresh-circle-btn>.erp-refresh-icon{margin:0}.erp-refresh-text-btn{width:auto;padding:0 12px;gap:6px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center}.erp-refresh-text-btn .erp-refresh-running{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}';
    (document.head || document.documentElement).appendChild(style);
  }
  window.runWithButtonRefresh = async function (btn, asyncFn) {
    if (!btn || typeof asyncFn !== "function" || btn.disabled) return;
    const original = btn.innerHTML;
    const originalDisabled = btn.disabled;
    const originalBusy = btn.getAttribute("aria-busy");
    const originalLabel = btn.getAttribute("aria-label");
    const isTextButton = btn.classList.contains("erp-refresh-text-btn");
    btn.classList.add(isTextButton ? "erp-refresh-text-btn" : "erp-refresh-circle-btn");
    if (!btn.getAttribute("title")) btn.setAttribute("title", "Refresh");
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
      document.querySelectorAll('[data-refresh-error], .erp-fetch-error').forEach(function (el) {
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
      if (originalLabel === null) btn.setAttribute("aria-label", "Refresh");
      else btn.setAttribute("aria-label", originalLabel);
      if (btn.isConnected) btn.innerHTML = original;
    }
  };
  
  // Normalize refresh/reload/sync controls as soon as they render, including
  // buttons injected later by dynamically mounted ERP modules.
  function decorateRefreshButtons(root) {
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll("button").forEach(function (button) {
      if (button.classList.contains("erp-refresh-text-btn") || button.classList.contains("is-refreshing")) return;
      const descriptor = [
        button.textContent,
        button.getAttribute("title"),
        button.getAttribute("aria-label"),
        button.id,
        button.getAttribute("data-action"),
        button.getAttribute("data-act"),
        button.getAttribute("data-refresh")
      ].filter(Boolean).join(" ");
      if (!/\\b(refresh|reload|sync)\\b/i.test(descriptor)) return;
      button.classList.add("erp-refresh-circle-btn");
      button.setAttribute("title", "Refresh");
      button.setAttribute("aria-label", "Refresh");
      if (!button.querySelector(".erp-refresh-icon") || button.children.length !== 1) {
        button.innerHTML = refreshSvg;
      }
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { decorateRefreshButtons(document); }, { once: true });
  } else {
    decorateRefreshButtons(document);
  }
  if (typeof MutationObserver !== "undefined" && document.documentElement) {
    const refreshObserver = new MutationObserver(function (records) {
      records.forEach(function (record) {
        record.addedNodes.forEach(function (node) {
          if (node.nodeType === 1) {
            if (node.matches && node.matches("button")) decorateRefreshButtons(node.parentNode || document);
            else decorateRefreshButtons(node);
          }
        });
      });
    });
    refreshObserver.observe(document.documentElement, { childList: true, subtree: true });
  }



  document.addEventListener("click", function (event) {
    const target = event.target;
    const button = target && typeof target.closest === "function"
      ? target.closest(".erp-refresh-circle-btn")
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
    void button.offsetWidth;
    button.classList.add("is-refresh-burst");
    button.addEventListener("animationend", onAnimationEnd);
    pendingCleanup.set(button, cleanup);
    timerId = window.setTimeout(cleanup, 650);
  }, false);
})();
