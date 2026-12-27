// 32_build_index.mjs - master research index extracted from the workstream documents themselves.
import fs from 'node:fs';
import path from 'node:path';
const ROOT = process.argv[2];
const FOCUS = {"workstream-adv":"ADV container structure: instruction stream, framing and column layout.","workstream-c":"Dialogue container mapping: conversation records, TEV blocks and ID lists.","workstream-chapter-sprites":"Chapter title sprite extraction, naming and pairing.","workstream-character-consolidation":"Character association consolidation across texinfo name tables.","workstream-contact-sheet-audit":"Contact-sheet attribution audit after the movie overview defect; verified sheets and duplicate groups.","workstream-cue-state":"Cue/state audio configuration layer decode.","workstream-d":"kIDsobjdb text objects, sound streams and TEV link mapping.","workstream-e":"Localisation inventory: languages, duplicates, orphans and catalogue.","workstream-evidence-inventory":"Narrative evidence inventory and the manual observation procedure.","workstream-f":"Movies, BGM and SRSA audio model; movie table values; MV00_03 proof of concept.","workstream-p1-narrative":"P1: narrative positions, STRTG profile and framing fields.","workstream-p2-speaker":"P2: speaker columns and texinfo/DB joins.","workstream-p3-sequencing":"P3: sequencing evidence.","workstream-production-art":"G1T production-art classification, BC7 browser path, browse sheets and the Iori portrait page.","workstream-save-discovery":"Save container discovery (closed: protected container).","workstream-story-battle":"Story Mode battle subtitle matching method and requirement.","workstream-story-ui-catalogue":"Story UI element catalogue (282 chapter artwork records).","workstream-storyboard-hunt":"Opening animatic and animated opening identification, alignment and comparison.","workstream-untranslated-audit":"Untranslated dialogue reconciliation.","workstream-unused-content":"Unused narrative content: singleton groups and duplicates.","workstream-voice-pilot":"Voice-stream ASR pilot.","deliverables":"Reader/Story Mode proposals and the narrative research closure roadmap.","bc7-browser-tool":"Browser tool for BC7 decoding through the Asset Viewer WebGL path.","workstream-repo-consolidation":"Repository consolidation: public research preservation, private archive planning and the contact-sheet index."};
const LABELS = ['Verified', 'Strongly supported', 'Hypothesis', 'Unknown', 'Disproven'];
const dirs = fs.readdirSync(ROOT).filter(d => (d.startsWith('workstream-') || d === 'deliverables') && fs.statSync(path.join(ROOT, d)).isDirectory()).sort();
const out = ['# Master research index', '',
  'One section per workstream, extracted from the committed documents (no paraphrase). Evidence labels are counted as written in the record. Negative findings and superseded conclusions are preserved in each workstream\'s ERRATA.md and in the "closed routes" sections of its findings.',
  '', 'Evidence legend: **Verified** (directly reproduced) · **Strongly supported** (multiple independent observations) · **Hypothesis** (plausible, untested) · **Unknown** (insufficient evidence) · **Disproven** (tested and not supported).', '',
  '| Workstream | Focus |', '|---|---|',
  ...dirs.map(d => '| [' + d + '](' + d + '/) | ' + (FOCUS[d] || '') + ' |'), ''];
for (const dir of dirs) {
  const folder = path.join(ROOT, dir);
  const files = fs.readdirSync(folder);
  const findings = files.find(f => /^findings\.md$/i.test(f));
  const errata = files.find(f => /^errata\.md$/i.test(f));
  out.push('## ' + dir, '', '**Focus:** ' + (FOCUS[dir] || 'See documents.'), '');
  if (findings) {
    const text = fs.readFileSync(path.join(folder, findings), 'utf8');
    const counts = LABELS.map(l => l + ' ×' + ((text.match(new RegExp('\\b' + l.replace(' ', '\\s') + '\\b', 'g')) || []).length)).join(' · ');
    out.push('**Evidence labels in the record:** ' + counts, '');
    const firstH2 = text.search(/^## /m);
    const intro = (firstH2 > 0 ? text.slice(0, firstH2) : text.slice(0, 2500)).trim();
    const cleaned = intro.split(/\r?\n/)
      .filter(l => !/^\**-? ?\**(Author|Date|Task|Assignment|Mode|Status)/i.test(l))
      .join(' ').replace(/\s+/g, ' ').trim().slice(0, 800);
    if (cleaned) out.push('**Summary:** ' + cleaned, '');
  }
  if (errata) {
    const text = fs.readFileSync(path.join(folder, errata), 'utf8');
    const headings = text.split(/\r?\n/).filter(l => /^#{1,3} /.test(l)).map(l => l.replace(/^#+ /, '').trim());
    out.push('**ERRATA (' + headings.length + ' headings - corrections and superseded notes kept deliberately):** ' + headings.slice(0, 8).join('; '), '');
  }
}
fs.writeFileSync(path.join(ROOT, 'INDEX.md'), out.join('\n') + '\n');
console.log('INDEX.md written:', out.length, 'lines');
