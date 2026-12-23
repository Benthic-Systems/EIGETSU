/* EIGETSU shared shell menu.
   A disclosure, not a modal: the navigation is hidden below 720px only after
   this script marks the header ready, so the links stay usable without JS. */
(function () {
  "use strict";

  var WIDE = "(min-width: 721px)";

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

    var media = window.matchMedia(WIDE);
    function sync() {
      if (media.matches) setOpen(false);
    }
    if (media.addEventListener) media.addEventListener("change", sync);
    else if (media.addListener) media.addListener(sync);

    document.addEventListener("click", function (event) {
      if (open && !header.contains(event.target)) setOpen(false);
    });
  }

  Array.prototype.forEach.call(
    document.querySelectorAll(".eigetsu-site-header"),
    init
  );
})();