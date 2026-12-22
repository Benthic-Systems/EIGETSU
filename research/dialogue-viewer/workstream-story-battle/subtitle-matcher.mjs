// subtitle-matcher.mjs - match observed gameplay subtitles to extracted TEV/BT records.
// Read-only. Reference corpus: the dialogue container via workstream E's loader.
// Usage:
//   node subtitle-matcher.mjs --selftest [n]
//   node subtitle-matcher.mjs --observations <observations.jsonl> --out <matches.jsonl>
// An observation record: { "t": 12.3, "text": "...", "speaker": "...", "scene": "...", "phase": "..." }
// A match record preserves all observation fields and adds candidates with evidence classes.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { load, arch } = require(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'workstream-e', 'lib.cjs'));

const LANGUAGES = ['ja', 'en', 'ko', 'zh-Hans', 'zh-Hant'];
const CONTAINER = '170b1e1e.bin';

function normalize(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')          // control tags such as <wait>
    .replace(/\^[0-9]+/g, ' ')         // inline control codes such as ^50
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, ' ')
    .trim();
}
function stripPunctuation(text) {
  return normalize(text).replace(/[\p{P}\p{S}]/gu, '').replace(/\s+/g, '');
}

function buildReference() {
  const d = load();
  const hashId = new Map();
  for (const [h, ev] of d.events) hashId.set(h, ev.id);
  const records = [];
  for (const group of d.groups) {
    if (group.length !== 5 || arch.isIdList(group[0])) continue;
    for (let i = 0; i < group[0].count; i++) {
      let eventId = null;
      for (const table of group) {
        for (let w = 0; w < table.records[i].length; w++) {
          if (table.pointerWords.includes(w)) continue;
          const hit = hashId.get(table.records[i][w]);
          if (hit) { eventId = hit; break; }
        }
        if (eventId) break;
      }
      const texts = {};
      group.forEach((table, l) => texts[LANGUAGES[l]] = table.strings[i] || '');
      records.push({ lineId: 'fatesr/' + CONTAINER + '/' + group[0].entry.index + '/' + String(i).padStart(4, '0'), eventId, group: group[0].entry.index, line: i, texts });
    }
  }
  const exact = new Map(), normalized = new Map(), stripped = new Map();
  const push = (map, key, rec) => { if (!key) return; const list = map.get(key) || []; list.push(rec); map.set(key, list); };
  for (const rec of records) for (const lang of LANGUAGES) {
    const text = rec.texts[lang];
    if (!text || !text.trim()) continue;
    push(exact, text, { rec, lang });
    push(normalized, normalize(text), { rec, lang });
    push(stripped, stripPunctuation(text), { rec, lang });
  }
  return { records, exact, normalized, stripped };
}

function match(reference, query) {
  const raw = query;
  const norm = normalize(query);
  const strip = stripPunctuation(query);
  const found = [];
  const add = (list, kind) => { for (const { rec, lang } of list) found.push({ lineId: rec.lineId, eventId: rec.eventId, group: rec.group, line: rec.line, language: lang, match: kind }); };
  add(reference.exact.get(raw) || [], 'exact');
  if (!found.length) add(reference.normalized.get(norm) || [], 'normalized');
  if (!found.length && strip) {
    add(reference.stripped.get(strip) || [], 'normalized-no-punctuation');
    if (!found.length) {
      // Fuzzy: best overlap over a bounded candidate set sharing the first token.
      const tokens = norm.split(' ').filter(Boolean);
      const first = tokens[0] || '';
      if (first.length >= 2) {
        let best = 0; const bestHits = [];
        for (const [key, list] of reference.normalized) {
          if (!key.includes(first)) continue;
          const a = strip, b = stripPunctuation(key);
          if (!a || !b) continue;
          let common = 0; const shorter = a.length < b.length ? a : b;
          for (let i = 0; i <= shorter.length - 4; i++) { if ((a.length < b.length ? b : a).includes(shorter.slice(i, i + 4))) common++; }
          const ratio = common / Math.max(1, shorter.length - 3);
          if (ratio > best) { best = ratio; bestHits.length = 0; bestHits.push(...list); }
          else if (ratio === best && ratio > 0) bestHits.push(...list);
        }
        if (best >= 0.8) for (const { rec, lang } of bestHits) found.push({ lineId: rec.lineId, eventId: rec.eventId, group: rec.group, line: rec.line, language: lang, match: 'fuzzy', ratio: +best.toFixed(2) });
      }
    }
  }
  const unique = [...new Map(found.map(f => [f.lineId, f])).values()];
  const confidence = !unique.length ? 'no-match' : unique.length === 1 ? (unique[0].match === 'exact' ? 'exact' : 'normalized') : 'ambiguous';
  return { candidates: unique.slice(0, 12), confidence, candidateCount: unique.length };
}

const args = process.argv.slice(2);
const reference = buildReference();
if (args.includes('--selftest')) {
  const n = Number(args[args.indexOf('--selftest') + 1] || 200);
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const results = { exact: 0, normalized: 0, ambiguous: 0, noMatch: 0, wrong: 0, skipped: 0 };
  const samples = [];
  for (let k = 0; k < n; k++) {
    const rec = reference.records[Math.floor(rnd() * reference.records.length)];
    const lang = rnd() < 0.7 ? 'en' : 'ja';
    const text = rec.texts[lang];
    if (!text || text.trim().length < 8) { results.skipped++; continue; }
    // Query variants: exact, punctuation-stripped, tag-mangled.
    const variant = k % 3 === 0 ? text : k % 3 === 1 ? text.replace(/[[game text]!?.,]/g, '') : text + ' <wait>';
    const m = match(reference, variant);
    const hit = m.candidates.some(c => c.lineId === rec.lineId);
    if (!hit) results.noMatch++;
    else if (m.confidence === 'ambiguous') results.ambiguous++;
    else if (m.candidates[0].lineId === rec.lineId) results[m.candidates[0].match === 'exact' ? 'exact' : 'normalized']++;
    else results.wrong++;
    if (samples.length < 4) samples.push({ query: variant.slice(0, 40), best: m.candidates[0] ? { id: m.candidates[0].lineId, event: m.candidates[0].eventId, kind: m.candidates[0].match } : null, expected: rec.lineId, confidence: m.confidence });
  }
  // BT neighbourhood: nearest TEV line before each BT row.
  const bt = reference.records.filter(r => r.eventId && r.eventId.startsWith('BT'));
  const majors = {};
  for (const b of bt) {
    let nearest = null;
    for (let i = b.line + 1; i >= 0; i--) {} // rows are per group; use group order instead
    nearest = null;
  }
  console.log(JSON.stringify({ selftest: results, samples, corpusLines: reference.records.length, btLines: bt.length }, null, 1));
  process.exit(0);
}
if (args.includes('--observations')) {
  const input = args[args.indexOf('--observations') + 1];
  const out = args[args.indexOf('--out') + 1] || input.replace(/\.jsonl$/, '') + '-matches.jsonl';
  const stream = fs.createWriteStream(out);
  for (const line of fs.readFileSync(input, 'utf8').trim().split('\n')) {
    const obs = JSON.parse(line);
    const m = match(reference, obs.text);
    stream.write(JSON.stringify({ ...obs, match: m }) + '\n');
  }
  stream.end();
  console.log('wrote ' + out);
}
