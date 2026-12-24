// 11_sound_links.cjs - per-line cross-tab: companion ID -> sound id -> text presence.
const fs = require("fs");
const path = require("path");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function walk(dir, ext, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p);
  }
}
function ktHash(text) {
  const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31;
  for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; }
  return h >>> 0;
}
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const sound = new Map(), cueIds = new Set();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xC5CCCB70) {
      const id = buf.readUInt32LE(at + 8);
      const s = sound.get(id) || { banks: new Set(), sizes: [] };
      s.banks.add(path.basename(f)); s.sizes.push(size); sound.set(id, s);
    }
    if (type === 0xBD888C36) cueIds.add(buf.readUInt32LE(at + 8));
    at += size;
  }
}
const b = fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p = core.parseArch(b);
const groups = [
  { list: "TEV", listAt: 22458, group: 20077 },
  { list: "SCV", listAt: 22472, group: 21470 },
  { list: "STRTG", listAt: 22513, group: 22241 },
  { list: "ADV", listAt: 22424, group: 19436 }
];
const report = [];
for (const g of groups) {
  const ids = core.parseTable(p.bytes, p.entries[g.listAt]).strings;
  const ja = core.parseTable(p.bytes, p.entries[g.group]).strings;
  const en = core.parseTable(p.bytes, p.entries[g.group + 1]).strings;
  const tab = { lines: ids.length, hasText: 0, textAndSound: 0, textNoSound: 0, emptyAndSound: 0, emptyNoSound: 0,
    placeholderAndSound: 0, placeholderNoSound: 0, soundIdsMatched: new Set(), cueLinked: 0, soundSizes: [] };
  const examples = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const T = (ja[i] || "").trim(), E = (en[i] || "").trim();
    const hasText = !!(T || E);
    const h = id && id !== "0" ? ktHash(id) : null;
    const has = h !== null && sound.has(h);
    if (hasText) tab.hasText++;
    if (hasText && has) tab.textAndSound++;
    else if (hasText && !has) tab.textNoSound++;
    else if (!hasText && has) tab.emptyAndSound++;
    else tab.emptyNoSound++;
    const placeholder = !hasText;
    if (placeholder && has) tab.placeholderAndSound++; else if (placeholder) tab.placeholderNoSound++;
    if (has) {
      tab.soundIdsMatched.add(h);
      if (cueIds.has(h)) tab.cueLinked++;
      for (const s of sound.get(h).sizes) tab.soundSizes.push(s);
      if (examples.length < 5 && hasText) examples.push({ line: i, id, ja: T.slice(0, 40), en: E.slice(0, 60), soundBytes: sound.get(h).sizes, banks: [...sound.get(h).banks].slice(0, 2) });
    }
  }
  tab.soundIdsMatched = tab.soundIdsMatched.size;
  tab.soundBytesTotal = tab.soundSizes.reduce((a, c) => a + c, 0);
  tab.soundChunks = tab.soundSizes.length;
  tab.medianSoundBytes = tab.soundSizes.length ? tab.soundSizes.sort((a, b) => a - b)[Math.floor(tab.soundSizes.length / 2)] : null;
  delete tab.soundSizes;
  tab.examples = examples;
  report.push(tab);
}
// how many sound ids in total and how many are reachable from any list
const allIds = new Set();
for (const idx of [22424, 22458, 22472, 22513]) for (const s of core.parseTable(p.bytes, p.entries[idx]).strings) if (s && s !== "0") allIds.add(ktHash(s));
const reachable = [...sound.keys()].filter(id => allIds.has(id)).length;
const out = { soundIds: sound.size, cueIds: cueIds.size, reachableFromLists: reachable, groups: report };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/sound-links.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, (k, v) => v instanceof Set ? v.size : v, 1));
