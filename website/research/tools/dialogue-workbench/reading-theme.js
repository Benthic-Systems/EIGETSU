/* Paper reading preference - independent of the site theme.
   Stored separately (eigetsu-dialogue-reading-theme) and scoped to the
   reading canvas only. The site chrome keeps the global First Light /
   Last Light theme. */
(() => {
  "use strict";
  const KEY = "eigetsu-dialogue-reading-theme";
  const select = document.getElementById("reading-theme");
  const target = document.querySelector(".main-content");
  if (!select || !target) return;

  const apply = value => {
    const paper = value === "paper";
    if (paper) target.setAttribute("data-eigetsu-reading-theme", "paper");
    else target.removeAttribute("data-eigetsu-reading-theme");
    select.value = paper ? "paper" : "site";
  };

  let saved = "site";
  try { saved = localStorage.getItem(KEY) === "paper" ? "paper" : "site"; } catch (error) { /* session only */ }
  apply(saved);
  select.addEventListener("change", () => {
    apply(select.value);
    try { localStorage.setItem(KEY, select.value); } catch (error) { /* session only */ }
  });
})();
