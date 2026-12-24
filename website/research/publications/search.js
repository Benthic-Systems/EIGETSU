/* EIGETSU research client-side search (progressive enhancement).
   Reads the public-only search-index.json; no backend or external service.
   Query string state is ephemeral and non-canonical. */
(function () {
  "use strict";

  var PAGE_SIZE = 5;
  var form = document.getElementById("eigetsu-search-form");
  if (!form) return;

  var input = document.getElementById("eigetsu-search-query");
  var category = document.getElementById("eigetsu-filter-category");
  var evidence = document.getElementById("eigetsu-filter-evidence");
  var status = document.getElementById("eigetsu-filter-status");
  var list = document.getElementById("eigetsu-result-list");
  var count = document.getElementById("eigetsu-result-count");
  var pagination = document.getElementById("eigetsu-pagination");
  var noscript = document.getElementById("eigetsu-noscript-results");
  var entries = [];
  var page = 0;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function tokens(query) {
    return query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  }

  function haystack(entry) {
    return [
      entry.title, entry.abstract,
      (entry.keywords || []).join(" "),
      (entry.tags || []).join(" "),
      (entry.headings || []).join(" "),
      (entry.authors || []).join(" "),
      entry.category
    ].join(" ").toLowerCase();
  }

  function rank(entry, terms) {
    var title = entry.title.toLowerCase();
    var keywords = ((entry.keywords || []).concat(entry.tags || [])).join(" ").toLowerCase();
    var abstract = entry.abstract.toLowerCase();
    var headings = (entry.headings || []).join(" ").toLowerCase();
    var rest = haystack(entry);
    var score = 0;
    for (var i = 0; i < terms.length; i++) {
      var term = terms[i];
      if (!rest.includes(term)) return 0;
      if (title.includes(term)) score += 100;
      if (keywords.includes(term)) score += 40;
      if (abstract.includes(term)) score += 20;
      if (headings.includes(term)) score += 10;
    }
    return score;
  }

  function badge(label, className, value) {
    return '<span class="eigetsu-badge ' + className + '" data-' + className.split("--")[1] + '="' +
      escapeHtml(value) + '">' + escapeHtml(label) + "</span>";
  }

  function renderItem(entry) {
    var statusLabel = entry.status === "superseded" ? "Status: Superseded" : "Status: Published";
    var evidenceLabels = {
      verified: "Verified", "strongly-supported": "Strongly supported",
      hypothesis: "Hypothesis", unknown: "Unknown"
    };
    return '<li class="eigetsu-result-item">' +
      '<div class="eigetsu-badges">' +
      badge(statusLabel, "eigetsu-badge--status", entry.status) +
      badge("Evidence: " + (evidenceLabels[entry.evidence] || entry.evidence), "eigetsu-badge--evidence", entry.evidence) +
      "</div>" +
      '<h2><a href="' + escapeHtml(entry.url) + '">' + escapeHtml(entry.title) + "</a></h2>" +
      '<p class="eigetsu-result-meta">' + escapeHtml(entry.id) + " · " + escapeHtml(entry.published) + "</p>" +
      "<p>" + escapeHtml(entry.abstract) + "</p>" +
      "</li>";
  }

  function matching() {
    var terms = tokens(input.value);
    var matched = [];
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (category.value && entry.category !== category.value) continue;
      if (evidence.value && entry.evidence !== evidence.value) continue;
      if (status.value && entry.status !== status.value) continue;
      var score = terms.length ? rank(entry, terms) : 1;
      if (score > 0) matched.push({ entry: entry, score: score });
    }
    if (terms.length) {
      matched.sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return b.entry.published.localeCompare(a.entry.published) || a.entry.id.localeCompare(b.entry.id);
      });
    } else {
      matched.sort(function (a, b) {
        return b.entry.published.localeCompare(a.entry.published) || a.entry.id.localeCompare(b.entry.id);
      });
    }
    return matched.map(function (item) { return item.entry; });
  }

  function updateUrl() {
    try {
      var url = new URL(window.location.href);
      var params = new URLSearchParams();
      if (input.value.trim()) params.set("q", input.value.trim());
      if (category.value) params.set("category", category.value);
      if (evidence.value) params.set("evidence", evidence.value);
      if (status.value) params.set("status", status.value);
      if (page > 0) params.set("page", String(page + 1));
      url.search = params.toString() ? "?" + params.toString() : "";
      window.history.replaceState(null, "", url.pathname + url.search);
    } catch (error) { /* URL state is optional. */ }
  }

  function render() {
    var results = matching();
    var pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
    if (page >= pages) page = pages - 1;
    var start = page * PAGE_SIZE;
    var visible = results.slice(start, start + PAGE_SIZE);
    list.innerHTML = visible.map(renderItem).join("");
    count.textContent = results.length + (results.length === 1 ? " publication" : " publications") +
      (results.length ? " · page " + (page + 1) + " of " + pages : "");
    pagination.innerHTML =
      '<button type="button" data-page="prev"' + (page === 0 ? " disabled" : "") + '>Previous</button>' +
      '<button type="button" data-page="next"' + (page >= pages - 1 ? " disabled" : "") + '>Next</button>';
    updateUrl();
  }

  form.addEventListener("submit", function (event) { event.preventDefault(); page = 0; render(); });
  input.addEventListener("input", function () { page = 0; render(); });
  [category, evidence, status].forEach(function (select) {
    select.addEventListener("change", function () { page = 0; render(); });
  });
  pagination.addEventListener("click", function (event) {
    var button = event.target.closest("button[data-page]");
    if (!button || button.disabled) return;
    page += button.getAttribute("data-page") === "next" ? 1 : -1;
    render();
    count.focus();
  });

  var params = new URLSearchParams(window.location.search);
  input.value = params.get("q") || "";
  category.value = params.get("category") || "";
  evidence.value = params.get("evidence") || "";
  status.value = params.get("status") || "";
  page = Math.max(0, (parseInt(params.get("page"), 10) || 1) - 1);

  fetch("../search-index.json")
    .then(function (response) { if (!response.ok) throw new Error("index unavailable"); return response.json(); })
    .then(function (data) {
      entries = Array.isArray(data) ? data : [];
      if (noscript) noscript.hidden = true;
      render();
    })
    .catch(function () {
      count.textContent = "Search index unavailable; the static list below remains available.";
    });
})();
