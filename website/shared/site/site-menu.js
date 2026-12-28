/* EIGETSU shared shell menu.
   A disclosure, not a modal: the navigation is hidden below 720px only after
   this script marks the header ready, so the links stay usable without JS. */
(function () {
  "use strict";

  var MOBILE = "(max-width: 720px)";

  function init(header) {
    var toggle = header.querySelector("[data-eigetsu-menu-toggle]");
    var nav = header.querySelector("#eigetsu-primary-nav");
    if (!toggle || !nav) return;

    var open = false;
    function setOpen(next) {
      open = next;
      toggle.setAttribute("aria-expanded", String(open));
      nav.setAttribute("data-open", String(open));
    }

    header.setAttribute("data-menu", "ready");
    setOpen(false);

    toggle.addEventListener("click", function () {
      setOpen(!open);
    });

    function closeOnEscape(event) {
      if (event.key !== "Escape" || !open ||
          (event.target && event.target.closest && event.target.closest("dialog"))) return;
      setOpen(false);
      toggle.focus();
    }
    // While open, Escape closes from anywhere in the header (nav link or theme slot).
    header.addEventListener("keydown", closeOnEscape);

    var media = window.matchMedia(MOBILE);
    var wasMobile = media.matches;
    var lastMenuFocus = null;
    // CSS can hide the focused element before the media change event fires.
    // Remember it until the transition so focus can move to a visible control.
    document.addEventListener("focusin", function (event) {
      if (event.target === document.body && media.matches !== wasMobile) return;
      lastMenuFocus = event.target === toggle || nav.contains(event.target) ? event.target : null;
    });
    document.addEventListener("focusout", function (event) {
      if (!event.relatedTarget && media.matches === wasMobile) lastMenuFocus = null;
    });
    function sync() {
      var focused = document.activeElement;
      if (focused === document.body) focused = lastMenuFocus;
      if (media.matches) {
        setOpen(false);
        if (focused && nav.contains(focused)) toggle.focus();
      } else {
        // The toggle is hidden on desktop. Keep focus in the visible navigation.
        if (focused === toggle) {
          var current = nav.querySelector('[aria-current="page"]') || nav.querySelector("a");
          if (current) current.focus();
        }
        setOpen(false);
      }
      wasMobile = media.matches;
    }
    if (media.addEventListener) media.addEventListener("change", sync);
    else if (media.addListener) media.addListener(sync);

    header.addEventListener("focusout", function (event) {
      if (open && event.relatedTarget && !header.contains(event.relatedTarget)) setOpen(false);
    });

    document.addEventListener("click", function (event) {
      if (open && !header.contains(event.target)) setOpen(false);
    });
  }

  Array.prototype.forEach.call(
    document.querySelectorAll(".eigetsu-site-header"),
    init
  );

  // Load the same release data on every page, including the standalone viewer.
  var script = document.currentScript;
  if (!script || !script.src) return;
  var data = document.createElement("script");
  data.src = new URL("release-notes.js", script.src).href;
  data.onload = initWhatsNew;
  document.head.appendChild(data);

  function initWhatsNew() {
    var releases = window.EIGETSU_RELEASES;
    var current = Array.isArray(releases) && releases[0];
    var trigger = document.querySelector("[data-eigetsu-whats-new]");
    var header = trigger && trigger.closest(".eigetsu-site-header");
    if (!header || !current || typeof current.id !== "string" ||
        !Array.isArray(current.notes) || typeof HTMLDialogElement === "undefined" ||
        !HTMLDialogElement.prototype.showModal) return;

    var key = "eigetsu-website-release";
    var dialog = document.createElement("dialog");
    dialog.className = "eigetsu-release-dialog";
    dialog.setAttribute("aria-labelledby", "eigetsu-release-title");
    var heading = document.createElement("h2");
    heading.id = "eigetsu-release-title";
    heading.textContent = "What’s New";
    var close = document.createElement("button");
    close.type = "button";
    close.className = "eigetsu-release-close";
    close.textContent = "Close";
    var label = document.createElement("p");
    label.className = "eigetsu-release-label";
    label.textContent = current.title + " · " + current.id;
    var list = document.createElement("ul");
    current.notes.forEach(function (note) {
      var item = document.createElement("li");
      item.textContent = note;
      list.appendChild(item);
    });
    var top = document.createElement("div");
    top.className = "eigetsu-release-heading";
    top.append(heading, close);
    dialog.append(top, label, list);
    if (releases.length > 1) {
      var history = document.createElement("details");
      var summary = document.createElement("summary");
      summary.textContent = "Earlier releases";
      history.appendChild(summary);
      releases.slice(1).forEach(function (release) {
        var title = document.createElement("h3");
        title.textContent = release.title + " · " + release.id;
        var notes = document.createElement("ul");
        (release.notes || []).forEach(function (note) {
          var item = document.createElement("li");
          item.textContent = note;
          notes.appendChild(item);
        });
        history.append(title, notes);
      });
      dialog.appendChild(history);
    }
    // Keep the dialog inside the header so a mobile menu stays open for focus return.
    header.appendChild(dialog);
    var generation = 0;
    var invocation = null;
    var automaticAllowed = true;
    var loaded = false;
    var scheduled = null;
    function remember() {
      try {
        localStorage.setItem(key, current.id);
        return localStorage.getItem(key) === current.id;
      } catch (error) { return false; }
    }
    function openDialog(triggerTarget) {
      if (dialog.open) return;
      invocation = { generation: ++generation, returnFocus: triggerTarget || document.activeElement,
        previousFocus: document.activeElement };
      dialog.showModal();
      close.focus();
    }
    function restoreFocus(owner) {
      if (!owner || invocation !== owner || owner.generation !== generation || dialog.open) return;
      invocation = null;
      var focused = document.activeElement;
      var target = owner.returnFocus;
      // A different dialog or an intentional focus move owns focus now.
      if (document.querySelector("dialog[open]") ||
          (focused && focused !== document.body && !dialog.contains(focused) &&
            focused !== target && focused !== owner.previousFocus)) return;
      if (target && target !== document.body && target.isConnected && target.getClientRects().length) {
        target.focus({ preventScroll: true });
      } else {
        var main = document.querySelector("main");
        if (main) {
          if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
          main.focus({ preventScroll: true });
        }
      }
    }
    function closeDialog() {
      var owner = invocation;
      dialog.close();
      // Native close events are queued. Finish this invocation before a reopen.
      restoreFocus(owner);
    }
    close.addEventListener("click", closeDialog);
    dialog.addEventListener("cancel", function (event) {
      event.preventDefault();
      closeDialog();
    });
    dialog.addEventListener("close", function () {
      // Also support callers that close the native dialog directly. A queued
      // event from an earlier opening must leave an open invocation alone.
      if (!dialog.open) restoreFocus(invocation);
    });
    trigger.addEventListener("click", function () {
      automaticAllowed = false;
      if (scheduled !== null) clearTimeout(scheduled);
      scheduled = null;
      remember();
      openDialog(trigger);
    });
    trigger.hidden = false;

    function checkRelease() {
      scheduled = null;
      if (!automaticAllowed || !loaded) return;
      // Wait for all native dialogs, including the viewer's Help, to close.
      if (document.querySelector("dialog[open]")) return;
      // A saved site theme also identifies visitors who used the site before
      // release notices existed. Unknown visitors establish a silent baseline.
      try {
        var previous = localStorage.getItem(key);
        if (previous === current.id) { automaticAllowed = false; return; }
        var knownVisitor = previous !== null ||
          /^(light|dark|system)$/.test(localStorage.getItem("eigetsu-theme") || "");
        // Record before opening to prevent prompts on refresh or another page.
        automaticAllowed = false;
        if (remember() && knownVisitor) openDialog();
      } catch (error) { automaticAllowed = false; /* Keep manual access only. */ }
    }
    function scheduleCheck() {
      if (loaded && automaticAllowed && scheduled === null) scheduled = setTimeout(checkRelease, 0);
    }
    // close does not bubble. Recheck after the closing dialog has restored focus.
    document.addEventListener("close", scheduleCheck, true);
    function onLoad() { loaded = true; scheduleCheck(); }
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad, { once: true });
  }
})();
