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
      if (event.key !== "Escape" || !open) return;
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
})();
