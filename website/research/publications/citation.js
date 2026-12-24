/* Progressive enhancement: copy the suggested citation to the clipboard. */
(function () {
  "use strict";
  var button = document.querySelector("[data-copy-citation]");
  var text = document.getElementById("eigetsu-citation-text");
  var status = document.getElementById("eigetsu-copy-status");
  if (!button || !text || !status || !navigator.clipboard) return;
  button.addEventListener("click", function () {
    navigator.clipboard.writeText(text.textContent).then(function () {
      status.textContent = "Citation copied to clipboard.";
    }, function () {
      status.textContent = "Copy failed; select the citation text above to copy it manually.";
    });
  });
})();