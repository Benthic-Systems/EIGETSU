/* EIGETSU shared shell menu.
   A disclosure, not a modal: the navigation is hidden below 720px only after
   this script marks the header ready, so the links stay usable without JS. */
(function () {
  "use strict";

  var MOBILE = "(max-width: 720px)";

  function init(header) {
    var toggle = header.querySelector("[data-eigetsu-menu-toggle]");
    var nav = header.querySelector("#eigetsu-primary-nav");
    var workspaceTools = header.querySelector("#viewer-tools");
    if (!toggle || !nav) return;
    var themeSlot = toggle.parentNode ? header.querySelector(".eigetsu-theme-slot") : null;

    var open = false;
    var CLOSE_DELAY = 160;
    var dropdowns = Array.prototype.map.call(
      header.querySelectorAll ? header.querySelectorAll("[data-eigetsu-nav-trigger]") : [],
      function (button) {
        return { button: button, panel: document.getElementById(button.getAttribute("aria-controls")), open: false, closeTimer: null };
      }
    ).filter(function (item) { return item.panel; });
    function cancelClose(item) {
      if (item.closeTimer !== null) {
        clearTimeout(item.closeTimer);
        item.closeTimer = null;
      }
    }
    function availableBelow(element, reserve) {
      return Math.max(44, Math.floor(window.innerHeight - element.getBoundingClientRect().top - reserve - 8));
    }
    function fitDropdown(item) {
      if (!item.panel.style || !item.panel.getBoundingClientRect) return;
      if (!item.open || window.matchMedia(MOBILE).matches || !Number.isFinite(window.innerHeight)) {
        item.panel.style.removeProperty("--eigetsu-nav-list-max-height");
        return;
      }
      var list = item.panel.querySelector(".eigetsu-nav-links");
      if (!list) return;
      var style = window.getComputedStyle(item.panel);
      var reserve = (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0);
      item.panel.style.setProperty("--eigetsu-nav-list-max-height", availableBelow(list, reserve) + "px");
    }
    function fitMobileNav() {
      if (!nav.style || !nav.getBoundingClientRect) return;
      if (open && window.matchMedia(MOBILE).matches && Number.isFinite(window.innerHeight)) {
        nav.style.setProperty("--eigetsu-mobile-nav-max-height", availableBelow(nav, 0) + "px");
      } else {
        nav.style.removeProperty("--eigetsu-mobile-nav-max-height");
      }
    }
    function fitOpenMenus() {
      dropdowns.forEach(function (item) { if (item.open) fitDropdown(item); });
      fitMobileNav();
    }
    function setDropdown(item, next) {
      cancelClose(item);
      item.open = next;
      item.button.setAttribute("aria-expanded", String(next));
      item.button.parentNode.setAttribute("data-open", String(next));
      fitDropdown(item);
      fitMobileNav();
    }
    function closeDropdowns(except) {
      dropdowns.forEach(function (item) { if (item !== except) setDropdown(item, false); });
    }
    // A brief pointer excursion outside the group does not immediately dismiss
    // an open dropdown; re-entry cancels the pending close.
    function scheduleClose(item) {
      cancelClose(item);
      item.closeTimer = setTimeout(function () {
        item.closeTimer = null;
        if (item.open && !item.button.parentNode.contains(document.activeElement)) setDropdown(item, false);
      }, CLOSE_DELAY);
    }
    dropdowns.forEach(function (item) {
      setDropdown(item, false);
      item.button.addEventListener("click", function () {
        var next = !item.open;
        if (workspaceTools) workspaceTools.open = false;
        closeDropdowns(item);
        setDropdown(item, next);
      });
      item.button.addEventListener("focus", function () { closeDropdowns(item); });
      var group = item.button.parentNode;
      group.addEventListener("pointerenter", function (event) {
        cancelClose(item);
        if (event.pointerType !== "touch" && !window.matchMedia(MOBILE).matches) {
          if (workspaceTools) workspaceTools.open = false;
          closeDropdowns(item);
          setDropdown(item, true);
        }
      });
      group.addEventListener("pointerleave", function (event) {
        if (event.pointerType === "touch") return;
        if (group.contains(document.activeElement)) { cancelClose(item); return; }
        if (item.open) scheduleClose(item);
      });
    });
    function setOpen(next) {
      open = next;
      toggle.setAttribute("aria-expanded", String(open));
      nav.setAttribute("data-open", String(open));
      if (!open) closeDropdowns();
      fitMobileNav();
    }

    // Keyboard order follows what is on screen: theme before the menu button
    // on narrow screens, theme after the navigation on wide ones.
    function placeThemeSlot(mobile) {
      if (!themeSlot || themeSlot.parentNode !== toggle.parentNode || nav.parentNode !== toggle.parentNode) return;
      if (mobile ? themeSlot.nextElementSibling === toggle : nav.nextElementSibling === themeSlot) return;
      var focused = themeSlot.contains(document.activeElement) ? document.activeElement : null;
      toggle.parentNode.insertBefore(themeSlot, mobile ? toggle : nav.nextSibling);
      if (focused) focused.focus();
    }
    // The compact and full theme controls swap at the breakpoint.
    function focusThemeControl() {
      var target = Array.prototype.find.call(themeSlot.querySelectorAll(
        '[data-eigetsu-theme-toggle], [data-eigetsu-theme-value][aria-pressed="true"], [data-eigetsu-theme-select]'
      ), function (control) { return control.getClientRects().length > 0; });
      if (target) target.focus();
    }

    header.setAttribute("data-menu", "ready");
    setOpen(false);

    if (workspaceTools) workspaceTools.addEventListener("toggle", function () {
      if (workspaceTools.open) {
        setOpen(false);
        closeDropdowns();
      }
    });

    toggle.addEventListener("click", function () {
      if (header.querySelectorAll) {
        header.querySelectorAll(".eigetsu-mobile-theme__options:not([hidden])").forEach(function (options) {
          options.hidden = true;
          var themeToggle = options.parentNode.querySelector("[data-eigetsu-theme-toggle]");
          if (themeToggle) themeToggle.setAttribute("aria-expanded", "false");
        });
      }
      setOpen(!open);
    });

    function closeOnEscape(event) {
      if (event.key !== "Escape" ||
          (event.target && event.target.closest && event.target.closest("dialog")) ||
          document.querySelector("#diagnostics-popover:not([hidden])")) return;
      if (workspaceTools && workspaceTools.open) {
        event.preventDefault();
        event.stopImmediatePropagation();
        workspaceTools.open = false;
        workspaceTools.querySelector("summary").focus();
        return;
      }
      var activeDropdown = dropdowns.find(function (item) { return item.open; });
      if (activeDropdown) {
        var focusWasInside = activeDropdown.button.parentNode.contains(document.activeElement);
        setDropdown(activeDropdown, false);
        if (focusWasInside) activeDropdown.button.focus();
      } else if (open) {
        setOpen(false);
        toggle.focus();
      }
    }
    // A hovered dropdown can be open while focus is outside the header.
    // Use the same disclosure state for Escape as for pointer and click actions.
    document.addEventListener("keydown", closeOnEscape);

    var media = window.matchMedia(MOBILE);
    var wasMobile = media.matches;
    var lastMenuFocus = null;
    // CSS can hide the focused element before the media change event fires.
    // Remember it until the transition so focus can move to a visible control.
    document.addEventListener("focusin", function (event) {
      if (workspaceTools && workspaceTools.open && !workspaceTools.contains(event.target)) workspaceTools.open = false;
      if (event.target === document.body && media.matches !== wasMobile) return;
      lastMenuFocus = event.target === toggle || nav.contains(event.target) ||
        (themeSlot && themeSlot.contains(event.target)) ? event.target : null;
    });
    document.addEventListener("focusout", function (event) {
      if (!event.relatedTarget && media.matches === wasMobile) lastMenuFocus = null;
    });
    function sync() {
      var focused = document.activeElement;
      if (focused === document.body) focused = lastMenuFocus;
      var themeHadFocus = !!(themeSlot && focused && themeSlot.contains(focused));
      placeThemeSlot(media.matches);
      if (media.matches) {
        setOpen(false);
        if (focused && nav.contains(focused)) toggle.focus();
      } else {
        // The mobile toggle is hidden on desktop. If the current page is
        // inside a collapsed dropdown, focus its visible trigger instead.
        setOpen(false);
        if (focused === toggle) {
          var current = nav.querySelector('[aria-current="page"]');
          var currentGroup = current && dropdowns.find(function (item) { return item.panel.contains(current); });
          var destination = currentGroup ? currentGroup.button :
            current || (dropdowns.length ? dropdowns[0].button : nav.querySelector("a"));
          if (destination) destination.focus();
        }
      }
      if (themeHadFocus) focusThemeControl();
      wasMobile = media.matches;
    }
    placeThemeSlot(media.matches);
    if (media.addEventListener) media.addEventListener("change", sync);
    else if (media.addListener) media.addListener(sync);
    if (window.addEventListener) {
      window.addEventListener("resize", fitOpenMenus);
      window.addEventListener("scroll", fitOpenMenus, { passive: true });
    }

    header.addEventListener("focusout", function (event) {
      if (open && event.relatedTarget && !header.contains(event.relatedTarget)) setOpen(false);
      if (event.relatedTarget && !header.contains(event.relatedTarget)) closeDropdowns();
    });
    header.addEventListener("focusin", function (event) {
      var insideOpenGroup = dropdowns.some(function (item) {
        return item.open && item.button.parentNode.contains(event.target);
      });
      if (!insideOpenGroup) closeDropdowns();
    });

    document.addEventListener("click", function (event) {
      if (open && !header.contains(event.target)) setOpen(false);
      if (workspaceTools && !workspaceTools.contains(event.target)) workspaceTools.open = false;
      if (!header.contains(event.target)) {
        closeDropdowns();
        if (workspaceTools) workspaceTools.open = false;
      }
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
    // Atlas release notes may describe late-story research. Wait for its
    // deferred presentation module before deciding whether to mount them.
    if (document.querySelector(".atlas-page")) {
      if (document.readyState !== "complete") {
        window.addEventListener("load", initWhatsNew, { once: true });
        return;
      }
      if (document.documentElement.classList.contains("atlas-spoiler-safe")) return;
    }
    var releases = window.EIGETSU_RELEASES;
    var current = Array.isArray(releases) && releases[0];
    var build = window.EIGETSU_RELEASE_BUILD;
    var builtCandidate = !!(releases && releases.candidate && build && build.releaseId === releases.candidate.id && /^[a-f0-9]{40}$/.test(build.commit || "") && /^[0-9]+$/.test(build.runId || "") && Number.isFinite(Date.parse(build.builtAt)));
    if (builtCandidate) current = Object.assign({}, releases.candidate, { builtAt: build.builtAt, buildCommit: build.commit });
    var trigger = document.querySelector("[data-eigetsu-whats-new]");
    var header = trigger && trigger.closest(".eigetsu-site-header");
    if (!header || !current || typeof current.id !== "string" ||
        !Array.isArray(current.categories) || typeof HTMLDialogElement === "undefined" ||
        !HTMLDialogElement.prototype.showModal) return;

    var key = "eigetsu-website-release";
    var dialog = document.createElement("dialog");
    dialog.className = "eigetsu-release-dialog";
    dialog.setAttribute("aria-labelledby", "eigetsu-release-title");
    var heading = document.createElement("h2");
    heading.id = "eigetsu-release-title";
    heading.textContent = "What's New";
    var close = document.createElement("button");
    close.type = "button";
    close.className = "eigetsu-release-close";
    close.textContent = "Close";
    var top = document.createElement("div");
    top.className = "eigetsu-release-heading";
    top.append(heading, close);

    function appendRelease(parent, release, kind, buildInfo) {
      var section = document.createElement(kind === "confirmed" ? "section" : "article");
      section.className = kind === "confirmed" ? "eigetsu-release-current" :
        kind === "candidate" ? "eigetsu-release-candidate" : "eigetsu-release-history-item";
      var label = document.createElement("p");
      label.className = "eigetsu-release-label";
      label.textContent = release.title + " · " + release.id;
      section.appendChild(label);
      if (kind === "candidate") {
        var candidateStatus = document.createElement("p");
        candidateStatus.className = "eigetsu-release-status";
        candidateStatus.textContent = "Candidate · publication not confirmed";
        section.appendChild(candidateStatus);
      }
      var builtAt = buildInfo && buildInfo.builtAt;
      if (release.deployedAt || builtAt) {
        var currentTime = release.deployedAt || builtAt;
        var deployed = new Date(currentTime);
        if (!Number.isNaN(deployed.getTime())) {
          var timing = document.createElement("p");
          timing.className = "eigetsu-release-timing";
          var absolute = document.createElement("time");
          absolute.className = "eigetsu-release-time";
          absolute.dateTime = currentTime;
          absolute.textContent = (release.deployedAt ? "Published " : "Built ") + new Intl.DateTimeFormat(undefined, {
            year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short"
          }).format(deployed);
          var relative = document.createElement("span");
          relative.className = "eigetsu-release-relative";
          relative.setAttribute("aria-live", "off");
          function updateRelative() {
            var minutes = Math.max(0, Math.floor((Date.now() - deployed.getTime()) / 60000));
            var amount, unit;
            if (minutes < 60) { amount = minutes; unit = "minute"; }
            else if (minutes < 1440) { amount = Math.floor(minutes / 60); unit = "hour"; }
            else { amount = Math.floor(minutes / 1440); unit = "day"; }
            relative.textContent = (release.deployedAt ? "Published " : "Built ") + amount + " " + unit + (amount === 1 ? "" : "s") + " ago";
          }
          updateRelative();
          var separator = document.createElement("span");
          separator.className = "eigetsu-release-separator";
          separator.setAttribute("aria-hidden", "true");
          separator.textContent = "·";
          timing.append(absolute, separator, relative);
          section.appendChild(timing);
          section.updateRelative = updateRelative;
        }
      }
      if (Array.isArray(release.highlights) && release.highlights.length) {
        var highlights = document.createElement("ul");
        highlights.className = "eigetsu-release-highlights";
        release.highlights.forEach(function (highlight) {
          var item = document.createElement("li");
          item.textContent = highlight;
          highlights.appendChild(item);
        });
        section.appendChild(highlights);
      }
      var notes = document.createElement("details");
      notes.className = "eigetsu-release-notes";
      var notesSummary = document.createElement("summary");
      notesSummary.textContent = "Read full " + (kind === "candidate" ? "candidate" : "published") + " notes";
      notes.appendChild(notesSummary);
      (release.categories || []).forEach(function (category) {
        var group = document.createElement("section");
        group.className = "eigetsu-release-category";
        var categoryHeading = document.createElement("h3");
        categoryHeading.textContent = category.name;
        var list = document.createElement("ul");
        (category.notes || []).forEach(function (note) {
          var item = document.createElement("li");
          if (typeof note === "string") item.textContent = note;
          else if (note && typeof note.title === "string" && typeof note.text === "string") {
            var lead = document.createElement("strong");
            lead.className = "eigetsu-release-note-title";
            lead.textContent = note.title + ". ";
            item.append(lead, document.createTextNode(note.text));
          }
          list.appendChild(item);
        });
        group.append(categoryHeading, list);
        notes.appendChild(group);
      });
      section.appendChild(notes);
      parent.appendChild(section);
      return section;
    }

    dialog.appendChild(top);
    var releaseIndex = document.createElement("nav");
    releaseIndex.className = "eigetsu-release-index";
    releaseIndex.setAttribute("aria-label", "Jump to release");
    dialog.appendChild(releaseIndex);
    function measureReleaseHeading() {
      var padding = parseFloat(window.getComputedStyle(dialog).paddingTop) || 0;
      var space = Math.ceil(top.getBoundingClientRect().height + padding + 8);
      dialog.style.setProperty("--eigetsu-release-heading-space", space + "px");
      return dialog.getBoundingClientRect().top + dialog.clientTop + space;
    }
    function addReleaseJump(text, section, openHistory) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.addEventListener("click", function () {
        if (openHistory) section.open = true;
        var target = section.querySelector(openHistory ? "summary" : ".eigetsu-release-label") || section;
        if (!openHistory) target.tabIndex = -1;
        target.focus({preventScroll:true});
        // Scroll within this modal, not its ancestors. The sticky heading
        // must never cover the just-focused release label or history summary.
        var visibleTop = measureReleaseHeading();
        dialog.scrollTop += target.getBoundingClientRect().top - visibleTop;
      });
      releaseIndex.appendChild(button);
    }
    var candidateSection = null;
    if (releases.candidate && Array.isArray(releases.candidate.categories)) {
      candidateSection = appendRelease(dialog, releases.candidate, "candidate", builtCandidate ? build : null);
    }
    var currentSection = appendRelease(dialog, releases[0], "confirmed");
    if (candidateSection) addReleaseJump("Candidate", candidateSection, false);
    addReleaseJump("Published", currentSection, false);
    if (releases.length > 1) {
      var history = document.createElement("details");
      history.className = "eigetsu-release-history";
      history.id = "eigetsu-release-history";
      var summary = document.createElement("summary");
      summary.textContent = "Earlier releases (" + (releases.length - 1) + ")";
      history.appendChild(summary);
      releases.slice(1).forEach(function (release) { appendRelease(history, release, "history"); });
      dialog.appendChild(history);
      addReleaseJump("Earlier releases", history, true);
    }
    // Keep the dialog inside the header so a mobile menu stays open for focus return.
    header.appendChild(dialog);
    var generation = 0;
    var invocation = null;
    var automaticAllowed = true;
    var loaded = false;
    var scheduled = null;
    var relativeTimer = null;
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
      measureReleaseHeading();
      dialog.scrollTop = 0;
      close.focus();
      var activeSection = builtCandidate ? candidateSection : currentSection;
      if (activeSection && activeSection.updateRelative) {
        activeSection.updateRelative();
        relativeTimer = setInterval(activeSection.updateRelative, 60000);
      }
    }
    function restoreFocus(owner) {
      if (!owner || invocation !== owner || owner.generation !== generation || dialog.open) return;
      invocation = null;
      var focused = document.activeElement;
      var target = owner.returnFocus;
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
      if (relativeTimer !== null) clearInterval(relativeTimer);
      relativeTimer = null;
      restoreFocus(owner);
    }
    close.addEventListener("click", closeDialog);
    dialog.addEventListener("cancel", function (event) {
      event.preventDefault();
      closeDialog();
    });
    dialog.addEventListener("close", function () {
      if (!dialog.open) {
        if (relativeTimer !== null) clearInterval(relativeTimer);
        relativeTimer = null;
        restoreFocus(invocation);
      }
    });
    trigger.addEventListener("click", function () {
      automaticAllowed = false;
      if (scheduled !== null) clearTimeout(scheduled);
      scheduled = null;
      remember();
      openDialog(trigger);
    });
    trigger.hidden = false;
    window.addEventListener("resize", function () { if (dialog.open) measureReleaseHeading(); });

    function checkRelease() {
      scheduled = null;
      if (!automaticAllowed || !loaded) return;
      if (document.querySelector("dialog[open]")) return;
      try {
        var previous = localStorage.getItem(key);
        if (previous === current.id) { automaticAllowed = false; return; }
        var knownVisitor = previous !== null ||
          /^(light|dark|system)$/.test(localStorage.getItem("eigetsu-theme") || "");
        automaticAllowed = false;
        if (remember() && knownVisitor) openDialog();
      } catch (error) { automaticAllowed = false; }
    }
    function scheduleCheck() {
      if (loaded && automaticAllowed && scheduled === null) scheduled = setTimeout(checkRelease, 0);
    }
    document.addEventListener("close", scheduleCheck, true);
    function onLoad() { loaded = true; scheduleCheck(); }
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad, { once: true });
  }
})();
