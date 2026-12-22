// CS11_idspace_tests.cjs - test every 4-byte word of cue (BD888C36) and state (A9D23BF1)
// records against known id spaces, with chance baselines. Read-only.
// Usage: node CS11_idspace_tests.cjs <payloads-root> <research-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHashBuffer(bytes) { let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const ktHash = (text) => ktHashBuffer(Buffer.from(text, "utf8"));
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36, STATE = 0xA9D23BF1, SFXV = 0x836FBECA;
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const [, , payloads, research, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();

// ---------- collect chunks ----------
const sounds = [], configs = [], states = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, bank = path.basename(f);
  const audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === SOUND) {
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x18);
      let name = "";
      if (nameOff && nameOff < size) { const raw = buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)); name = ((flags & 8) ? deobfuscate(raw, audioId) : raw).toString("utf8").split("\0")[0]; }
      sounds.push({ bank, id: buf.readUInt32LE(at + 8), name });
    } else if (type === CFG) {
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x28);
      let name = "", nameAt = -1;
      if (nameOff && nameOff < size) { const raw = buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)); const dec = (flags & 0x200) ? deobfuscate(raw, audioId) : raw; name = dec.toString("utf8").split("\0")[0]; nameAt = nameOff; }
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      configs.push({ bank, at, size, id: buf.readUInt32LE(at + 8), name, nameAt, words });
    } else if (type === STATE) {
      const names = [];
      for (let o = 8; o < size; o++) {
        const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1");
        if (s.length >= 3 && /^[\x20-\x7e]+$/.test(s)) names.push({ at: o, text: s });
      }
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      states.push({ bank, at, size, names: names.slice(0, 200), words });
    }
    at += size;
  }
}

// ---------- id spaces ----------
const spaces = {};
const add = (label, set) => { spaces[label] = { set, size: set.size }; };
add("soundIds", new Set(sounds.map(s => s.id)));
{
  const csv = fs.readFileSync(path.join(research, "workstream-f", "stream-ids.csv"), "utf8").split(/\r?\n/).slice(1).filter(Boolean);
  const set = new Set(); const byFam = new Map();
  for (const line of csv) { const cols = line.split(","); const id = parseInt(cols[3], 16); set.add(id); byFam.set(cols[4], (byFam.get(cols[4]) || 0) + 1); }
  add("streamEventIds", set);
}
add("bgmHashes", new Set(Array.from({ length: 96 }, (_, i) => ktHash("bgm" + String(i + 1).padStart(3, "0")))));
{
  const mt = JSON.parse(fs.readFileSync(path.join(research, "workstream-f", "movie-table.json"), "utf8"));
  add("movieIds", new Set(mt.records.map(r => parseInt(r.id, 16))));
}
add("cueIds", new Set(configs.map(c => c.id)));
{
  const names = new Set();
  for (const s of sounds) if (s.name) names.add(s.name);
  for (const c of configs) if (c.name) names.add(c.name);
  add("nameHashes", new Set([...names].map(ktHash)));
}
{
  const p2 = JSON.parse(fs.readFileSync(path.join(research, "workstream-p2-speaker", "P02-texinfo-db-join.json"), "utf8"));
  const set = new Set();
  for (const v of Object.values(p2.dbArrays)) if (Array.isArray(v)) for (const x of v) set.add(x >>> 0);
  add("charDbHashes", set);
  const nt = p2.nameTable21247.names; const nset = new Set();
  for (const s of Object.values(nt)) { nset.add(ktHash(s)); nset.add(ktHashBuffer(Buffer.from(s, "utf16le"))); }
  add("charNameTable21247", nset);
}
{
  const sg = fs.readFileSync(path.join(research, "workstream-f", "sgcbin-dump.txt"), "utf8");
  const busNames = [...sg.matchAll(/name="([^"]+)"/g)].map(m => m[1]).filter(n => /^[A-Za-z_]/.test(n));
  add("mixerBusNames", new Set(busNames.map(ktHash)));
}

// ---------- scan words ----------
function scan(label, records, nameExcluder) {
  const hits = [];
  const distinct = new Set();
  let totalWords = 0;
  for (const r of records) {
    const excl = nameExcluder ? nameExcluder(r) : [];
    for (let i = 0; i < r.words.length; i++) {
      const byteOff = i * 4;
      if (excl.some(([s, e]) => byteOff >= s && byteOff < e)) continue;
      const w = r.words[i]; distinct.add(w); totalWords++;
      for (const [sname, sp] of Object.entries(spaces)) {
        if (sp.set.has(w)) hits.push({ space: sname, value: w, record: r.name || r.bank, bank: r.bank, wordIndex: i, byteOff });
      }
    }
  }
  const perSpace = {};
  for (const [sname, sp] of Object.entries(spaces)) {
    const hs = hits.filter(h => h.space === sname);
    perSpace[sname] = {
      occurrences: hs.length,
      distinctValues: new Set(hs.map(h => h.value)).size,
      expectedDistinctByChance: +(distinct.size * sp.size / 4294967296).toFixed(3),
      examples: hs.slice(0, 25),
    };
  }
  return { label, records: records.length, totalWords, distinctWords: distinct.size, perSpace };
}
const cueScan = scan("config(cue)", configs, c => c.nameAt >= 0 ? [[c.nameAt, c.nameAt + Buffer.byteLength(c.name) + 1]] : []);
const stateScan = scan("state", states, r => r.names.map(n => [n.at, n.at + n.text.length + 1]));
const out = { spaceSizes: Object.fromEntries(Object.entries(spaces).map(([k, v]) => [k, v.size])), cueScan, stateScan };
fs.writeFileSync(path.join(outDir, "cs11-idspace-tests.json"), JSON.stringify(out, null, 1));
for (const sc of [cueScan, stateScan]) {
  console.log("\n== " + sc.label + ": records " + sc.records + ", words " + sc.totalWords + ", distinct " + sc.distinctWords + " ==");
  for (const [k, v] of Object.entries(sc.perSpace)) console.log("  " + k + ": occ=" + v.occurrences + " distinct=" + v.distinctValues + " expected=" + v.expectedDistinctByChance);
}
