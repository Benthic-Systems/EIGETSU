// Audit: reconcile the viewer's "Untranslated" stat with the research masks.
// Read-only; reuses workstream E's loader (same container, same grouping).
"use strict";
const { load, arch } = require("../workstream-e/lib.cjs");
const d = load();

const isPlaceholder = text => { const t = (text || "").trim(); return t.length === 0 || /^\d+$/.test(t); };
const report = { fiveMemberGroups: 0, idListGroups: 0, singletonGroups: [], lines: 0 };
let viewerRule = 0, eRule = 0, oldRule = 0, bareJa = 0, enBare = 0, enEmptyNoJa = 0, allEmpty = 0, viewerByGroup = [];
for (const g of d.groups) {
  if (g.length !== 5) {
    const t = g[0];
    const first = t.strings.find(s => s && s.trim()) || "";
    report.singletonGroups.push({ entry: t.entry.index, count: t.count, records: t.records ? t.records.length : null, firstText: first.slice(0, 30), nonEmpty: t.strings.filter(s => s && s.trim()).length });
    continue;
  }
  report.fiveMemberGroups++;
  if (arch.isIdList(g[0])) { report.idListGroups++; continue; }
  let groupViewer = 0;
  for (let i = 0; i < g[0].count; i++) {
    report.lines++;
    const ja = g[0].strings[i], en = g[1].strings[i];
    const jaReal = !isPlaceholder(ja), enPlace = isPlaceholder(en);
    if (jaReal && enPlace) { viewerRule++; groupViewer++; }
    if ((ja || "").trim() !== "" && (en || "").trim() === "") eRule++;
    if ((ja || "").trim() && !(en || "").trim()) oldRule++;
    if (/^\d+$/.test((ja || "").trim()) && enPlace) bareJa++;
    if (jaReal && /^\d+$/.test((en || "").trim())) enBare++;
    if (!(ja || "").trim() && !(en || "").trim()) {
      allEmpty++;
      if (g.slice(2).some(t => (t.strings[i] || "").trim())) enEmptyNoJa++;
    }
  }
  if (groupViewer) viewerByGroup.push({ group: g[0].entry.index, viewerUntranslated: groupViewer, lines: g[0].count });
}
report.viewerCountUntranslated = viewerRule;
report.eRuleJaWithoutEn = eRule;
report.oldViewerRule_721808c = oldRule;
report.jaBareNumber_enPlaceholder = bareJa;
report.jaReal_enBareNumber = enBare;
report.enEmptyNoJa_butOtherLanguage = enEmptyNoJa;
report.allEmptyRows = allEmpty;
report.viewerByGroup = viewerByGroup.sort((a, b) => b.viewerUntranslated - a.viewerUntranslated).slice(0, 10);
require("fs").writeFileSync(require("path").join(__dirname, "audit.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ...report, singletonGroups: report.singletonGroups.length, viewerByGroup: report.viewerByGroup.slice(0, 5) }, null, 2));
