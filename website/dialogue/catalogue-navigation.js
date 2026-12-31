/* Optional navigation adapter for an evidence-graded shared catalogue.
   It renders only supplied labels and observed runs, says where the record has
   gaps, and makes a control only of an entry the caller has an action for. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueCatalogueNavigation = api;
})(globalThis, function () {
  "use strict";
  const verified = value => value && value.grade === "verified";
  const text = (doc, tag, cls, value) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = String(value);
    return node;
  };
  function render(container, catalogue, options) {
    if (!container || !catalogue || catalogue.schemaVersion !== 1 || !Array.isArray(catalogue.entries)) return false;
    const opts = options || {}, doc = container.ownerDocument, byId = new Map(catalogue.entries.map(entry => [entry.id, entry]));
    const raw = opts.view === "research" && opts.raw === true;
    const nativeOrder = opts.view === "research" && opts.nativeOrder === true;
    const actionFor = typeof opts.actionFor === "function" ? opts.actionFor : () => null;
    const sections = [];
    if (raw) {
      const assigned = new Set();
      const groups = [];
      for (const run of catalogue.runs || []) {
        if (!run || !Array.isArray(run.entryIds) || run.entryIds.length < 2 || run.entryIds.some(id => !byId.has(id))) continue;
        groups.push({ label: "Observed run " + run.observedGroup, ids: run.entryIds.slice(), evidence: run.evidence });
        for (const id of run.entryIds) assigned.add(id);
      }
      const unassigned = catalogue.entries.filter(entry => !assigned.has(entry.id));
      if (unassigned.length) groups.push({ label: "Unordered native rows", ids: unassigned.map(entry => entry.id), evidence: { locators: ["Native rows shown in supplied order; no cross-table chronology inferred."] } });
      sections.push({ label: "Catalogue evidence by observed run", evidence: "Each run keeps its supplied order. No order is inferred between runs.", groups });
    } else if (nativeOrder) {
      const kinds = ["dialogue-title-key", "movie-title-key"];
      const labels = { "dialogue-title-key": "Dialogue title keys", "movie-title-key": "Movie title keys" };
      const groups = [];
      for (const kind of kinds) {
        const ordered = catalogue.entries.filter(entry => entry.kind === kind && Number.isInteger(entry.nativeRow))
          .slice().sort((a, b) => a.nativeRow - b.nativeRow || a.id.localeCompare(b.id));
        if (ordered.length) groups.push({ label: labels[kind] + " · provisional native row order", ids: ordered.map(entry => entry.id),
          evidence: { grade: "strongly-supported", locators: ["Sorted within one native table only; no cross-type chronology inferred."] } });
      }
      const unresolved = catalogue.entries.filter(entry => !Number.isInteger(entry.nativeRow));
      if (unresolved.length) groups.push({ label: "Unmatched or non-unique native rows", ids: unresolved.map(entry => entry.id),
        evidence: { grade: "unknown", locators: ["No unique native row order is established for these entries."] } });
      sections.push({ label: "Provisional native row order by type", evidence: "Within-type table order is provisional and does not join dialogue and movie rows.", groups });
    } else {
      const chapters = new Map(), looseRuns = [], assigned = new Set();
      for (const run of catalogue.runs || []) {
        if (!run || !verified(run.evidence) || !Array.isArray(run.entryIds) || run.entryIds.length < 2 || run.entryIds.some(id => !byId.has(id))) continue;
        const group = { label: run.label || run.observedGroup, ids: run.entryIds.slice(), evidence: run.evidence, sourceGroup: run.sourceGroup };
        if (run.chapterLabel && verified(run.chapterEvidence)) {
          if (!chapters.has(run.chapterLabel)) chapters.set(run.chapterLabel, []);
          chapters.get(run.chapterLabel).push(group);
        } else looseRuns.push(group);
        for (const id of run.entryIds) assigned.add(id);
      }
      for (const [label, groups] of chapters) sections.push({ label, evidence: "Menu heading seen for these observed runs only", groups });
      if (looseRuns.length) sections.push({ label: "Observed runs · menu heading unknown", evidence: "Each run was seen in the menu; runs are not connected.", groups: looseRuns });
      const unresolved = catalogue.entries.filter(entry => !assigned.has(entry.id));
      if (unresolved.length) sections.push({ label: "Unordered or unresolved entries", evidence: "Entries remain reachable without an inferred scene order.", groups: [
        { label: "Unassigned entries", ids: unresolved.map(entry => entry.id) }
      ] });
    }
    container.replaceChildren();
    container.setAttribute("role", "navigation");
    container.setAttribute("aria-label", "Observed menu runs");
    const actions = new Map(catalogue.entries.map(entry => [entry.id, actionFor(entry)]));
    const actionable = [...actions.values()].filter(Boolean).length;
    container.append(text(doc, "p", "field-note catalogue-tree-note", "Partial record of the in-game menu, not a story order: " +
      catalogue.entries.length + " entries seen in " + (catalogue.runs || []).length + " separate runs. " +
      (actionable ? actionable + (actionable === 1 ? " entry has" : " entries have") + " verified lines and can be opened; the rest are listed for reference."
        : opts.view === "research" ? "No entry matches a line of the open source." : "No entry has verified lines.")));
    let previousGroup = null;
    // Menu groups with no observation at all are named rather than skipped.
    const gapBefore = group => {
      const from = previousGroup, to = group.sourceGroup;
      if (Number.isInteger(to)) previousGroup = to;
      if (!Number.isInteger(from) || !Number.isInteger(to)) return "";
      if (to - from > 1) return "Gap · no observation for menu " + (to - from === 2 ? "group " + (from + 1) : "groups " + (from + 1) + "–" + (to - 1));
      return "Gap · what lies between these runs was not observed";
    };
    const list = text(doc, "ul", "catalogue-tree-list", "");
    for (const section of sections) {
      const chapterItem = text(doc, "li", "catalogue-tree-item", "");
      const chapter = text(doc, "details", "catalogue-tree-chapter", "");
      chapter.open = true;
      const chapterGap = gapBefore(section.groups[0]);
      if (chapterGap) list.append(text(doc, "li", "catalogue-tree-gap", chapterGap));
      const summary = text(doc, "summary", "catalogue-tree-label", section.label);
      summary.title = section.evidence;
      chapter.append(summary);
      const groups = text(doc, "ul", "catalogue-tree-scenes", "");
      for (const group of section.groups) {
        if (group !== section.groups[0]) {
          const gap = gapBefore(group);
          if (gap) groups.append(text(doc, "li", "catalogue-tree-gap", gap));
        }
        const sceneItem = text(doc, "li", "catalogue-tree-item", "");
        const scene = text(doc, "details", "catalogue-tree-scene", "");
        // Runs with something to open start open; Research shows everything.
        scene.open = opts.view === "research" || group.ids.some(id => actions.get(id));
        const sceneLabel = text(doc, "summary", "catalogue-tree-label", group.label + " · " + group.ids.length + " entries");
        sceneLabel.title = group.evidence && group.evidence.locators ? group.evidence.locators.join(" · ") : section.evidence;
        scene.append(sceneLabel);
        const entries = text(doc, "ul", "catalogue-tree-entries", "");
        for (const id of group.ids) {
          const entry = byId.get(id); if (!entry) continue;
          const entryItem = text(doc, "li", "catalogue-tree-item", "");
          const display = entry.label || entry.title || id;
          const researchDetails = opts.view === "research"
            ? id + " · menu position " + (entry.evidence && entry.evidence.grade || "unknown") + " · native key " + entry.nativeKey +
              " · native rows with this key: " + entry.nativeMatches +
              (entry.scriptJoin && entry.scriptJoin.grade === "verified"
                ? " · paired script file " + entry.scriptJoin.scriptOrdinal + " (" + entry.scriptJoin.scriptHash + ") present and well formed; which lines belong to the title is not established"
                : "")
            : "";
          const action = actions.get(id);
          const node = text(doc, action ? "button" : "div", "catalogue-tree-entry" + (action ? "" : " is-reference"), "");
          node.dataset.entryId = id;
          node.append(text(doc, "span", "catalogue-tree-name", display));
          if (action) {
            node.type = "button";
            node.setAttribute("aria-current", opts.activeId === id ? "true" : "false");
            node.append(text(doc, "span", "catalogue-tree-action", action.label));
          }
          if (researchDetails) node.append(text(doc, "span", "catalogue-tree-meta", researchDetails));
          node.title = [action && action.hint, id, "menu position " + (entry.evidence && entry.evidence.grade || "unknown"),
            entry.nativeIdentity && entry.nativeIdentity.table,
            entry.nativeIdentity && ("archive ordinal " + entry.nativeIdentity.archiveOrdinal),
            Number.isInteger(entry.nativeRow) && ("native row " + entry.nativeRow),
            entry.scriptJoin && entry.scriptJoin.grade === "verified" &&
              ("paired script file " + entry.scriptJoin.scriptOrdinal + " · structure checked only"),
            ...(entry.evidence && entry.evidence.locators || [])].filter(Boolean).join(" · ");
          if (action) node.addEventListener("click", () => { if (typeof opts.onSelect === "function") opts.onSelect(id, entry, action); });
          entryItem.append(node); entries.append(entryItem);
        }
        scene.append(entries); sceneItem.append(scene); groups.append(sceneItem);
      }
      chapter.append(groups); chapterItem.append(chapter); list.append(chapterItem);
    }
    container.append(list);
    return true;
  }
  return { render };
});
