/* Shared delegated tactile feedback for dynamically rendered ERP Refresh buttons. */
(function () {
  "use strict";
  if (window.__erpRefreshBurstDelegationInstalled) return;
  window.__erpRefreshBurstDelegationInstalled = true;

  const pendingCleanup = new WeakMap();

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
