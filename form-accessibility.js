"use strict";
(() => {
  if (window.__erpFormAccessibilityInstalled) return;
  window.__erpFormAccessibilityInstalled = true;

  let nextId = 1;
  const controls = "input, select, textarea";

  function uniqueId() {
    let id;
    do { id = "erp-field-auto-" + nextId++; }
    while (document.getElementById(id));
    return id;
  }

  function autocompleteFor(el) {
    const key = [
      el.getAttribute("name"), el.id, el.getAttribute("placeholder"),
      el.getAttribute("aria-label"), el.type
    ].filter(Boolean).join(" ").toLowerCase();

    if (/\b(email|e-mail)\b/.test(key) || el.type === "email") return "email";
    if (/\b(phone|mobile|telephone|whatsapp|contact_number)\b/.test(key) || el.type === "tel") return "tel";
    if (/\b(postal|pin.?code|zip.?code)\b/.test(key)) return "postal-code";
    if (/\b(company|organisation|organization|business.?name)\b/.test(key)) return "organization";
    if (/\b(street|address)\b/.test(key) || el.tagName === "TEXTAREA") return "street-address";
    if (/\b(first.?name|given.?name)\b/.test(key)) return "given-name";
    if (/\b(last.?name|family.?name|surname)\b/.test(key)) return "family-name";
    if (/\b(full.?name|customer.?name|contact.?person|employee.?name)\b/.test(key)) return "name";
    return "off";
  }

  function labelText(label) {
    return String(label?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120);
  }

  function normalise(root) {
    if (!root || !root.querySelectorAll) return;
    const fields = [];
    if (root.matches?.(controls)) fields.push(root);
    fields.push(...root.querySelectorAll(controls));

    for (const field of fields) {
      if (!field.id || document.querySelectorAll("#" + CSS.escape(field.id)).length > 1) {
        field.id = uniqueId();
      }
      if (!field.hasAttribute("name") || !field.getAttribute("name").trim()) {
        field.setAttribute("name", field.id);
      }
      if (!field.hasAttribute("autocomplete") || !field.getAttribute("autocomplete").trim()) {
        field.setAttribute("autocomplete", autocompleteFor(field));
      }

      const hasLabel = field.labels && field.labels.length > 0;
      if (!hasLabel && !field.hasAttribute("aria-label")) {
        const placeholder = field.getAttribute("placeholder");
        const title = field.getAttribute("title");
        const name = field.getAttribute("name");
        const inferred = placeholder || title || String(name || "").replace(/[_-]+/g, " ");
        if (inferred) field.setAttribute("aria-label", inferred);
      }
    }

    const labels = [];
    if (root.matches?.("label[for]")) labels.push(root);
    labels.push(...root.querySelectorAll("label[for]"));
    for (const label of labels) {
      const targetId = label.getAttribute("for");
      if (targetId && document.getElementById(targetId)) continue;

      let target = label.querySelector(controls);
      if (!target) {
        const parent = label.parentElement;
        if (parent) {
          const nearby = parent.querySelectorAll(controls);
          if (nearby.length === 1) target = nearby[0];
        }
      }
      if (target) {
        if (!target.id) target.id = uniqueId();
        label.setAttribute("for", target.id);
      } else {
        label.removeAttribute("for");
      }
    }
  }

  function start() {
    normalise(document);
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1) normalise(node);
        }
        if (record.type === "attributes" && record.target.nodeType === 1) {
          normalise(record.target.parentElement || record.target);
        }
      }
    });
    observer.observe(document.body || document.documentElement, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["id", "name", "for", "placeholder", "type"]
    });
    window.__erpFormAccessibilityObserver = observer;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();