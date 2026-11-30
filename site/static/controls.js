/* Shared behavior for site/ui tabs() and colorSwatches(). Vanilla JS, no
   build step — loaded from layout(). Delegated on the document so
   htmx-swapped markup works without re-binding. */
(function () {
  "use strict";

  function tabsOf(list) {
    return Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
  }

  function showPanels(list) {
    tabsOf(list).forEach(function (t) {
      var panel = document.getElementById(t.getAttribute("aria-controls"));
      if (panel) panel.hidden = t.getAttribute("aria-selected") !== "true";
    });
  }

  function selectTab(tab, focus) {
    var list = tab.closest("[data-tabs]");
    if (!list) return;
    tabsOf(list).forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
    });
    showPanels(list);
    if (focus) tab.focus();
  }
  window.tkSelectTab = selectTab;

  document.addEventListener("click", function (e) {
    var tab = e.target.closest && e.target.closest('[data-tabs] [role="tab"]');
    if (tab) { selectTab(tab, false); return; }
    var custom = e.target.closest && e.target.closest(".ui-swatch-custom");
    if (custom && e.target.matches && !e.target.matches("[data-swatch-picker]")) {
      var picker = custom.querySelector("[data-swatch-picker]");
      if (picker) {
        if (typeof picker.showPicker === "function") { try { picker.showPicker(); return; } catch (_) { /* fall through */ } }
        picker.click();
      }
    }
  });

  document.addEventListener("keydown", function (e) {
    var tab = e.target.closest && e.target.closest('[data-tabs] [role="tab"]');
    if (!tab) return;
    var all = tabsOf(tab.closest("[data-tabs]"));
    var i = all.indexOf(tab), next = null;
    if (e.key === "ArrowRight") next = all[(i + 1) % all.length];
    else if (e.key === "ArrowLeft") next = all[(i - 1 + all.length) % all.length];
    else if (e.key === "Home") next = all[0];
    else if (e.key === "End") next = all[all.length - 1];
    if (next) { e.preventDefault(); selectTab(next, true); }
  });

  /* A field the browser flags as invalid inside a hidden panel can't be
     focused, so submit would fail silently: reveal its tab first. */
  document.addEventListener("invalid", function (e) {
    var panel = e.target.closest && e.target.closest('[role="tabpanel"][hidden]');
    if (!panel) return;
    var tab = document.getElementById(panel.getAttribute("aria-labelledby"));
    if (tab) selectTab(tab, false);
  }, true);

  /* htmx can re-render panels (a form's error swap) while the tablist stays:
     the tablist's selection is the source of truth. */
  document.addEventListener("htmx:afterSettle", function () {
    var lists = document.querySelectorAll("[data-tabs]");
    for (var i = 0; i < lists.length; i++) showPanels(lists[i]);
  });

  document.addEventListener("input", function (e) {
    var picker = e.target;
    if (!picker.matches || !picker.matches("[data-swatch-picker]")) return;
    var swatch = picker.closest(".ui-swatch-custom");
    var radio = swatch && swatch.querySelector("[data-swatch-custom]");
    if (!radio) return;
    radio.value = picker.value;
    radio.checked = true;
    swatch.style.setProperty("--dot", picker.value);
  });
})();
