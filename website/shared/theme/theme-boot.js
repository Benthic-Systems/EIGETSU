/* EIGETSU theme boot. Load synchronously in <head> BEFORE the first
   stylesheet. This is the only place the stored preference is read before
   paint, so the correct theme is on <html> before anything renders. */
(function () {
  "use strict";
  var KEY = "eigetsu-theme";
  var preference = "system";
  try {
    var stored = window.localStorage.getItem(KEY);
    if (stored === "light" || stored === "dark" || stored === "system") preference = stored;
  } catch (error) { /* Storage unavailable: follow the system for this page. */ }
  var prefersDark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  var dark = preference === "dark" || (preference === "system" && prefersDark);
  var root = document.documentElement;
  root.setAttribute("data-eigetsu-js", "");
  root.setAttribute("data-eigetsu-theme", dark ? "last-light" : "first-light");
  root.setAttribute("data-eigetsu-theme-preference", preference);
  /* Legacy compatibility while applications migrate. */
  root.setAttribute("data-theme", dark ? "dark" : "light");
  root.style.colorScheme = dark ? "dark" : "light";
})();
