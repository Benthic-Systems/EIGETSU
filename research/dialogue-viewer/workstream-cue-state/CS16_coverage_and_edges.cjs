// CS16_coverage_and_edges.cjs - config <-> sound fan-out, family coverage, state ids vs name
// hashes, mixer stored bus ids vs cue/state words, cross-id occurrence audit.
// Usage: node CS16_coverage_and_edges.cjs <payloads-root> <research-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36, STATE = 0xA9D23BF1;
const [, , payloads, research, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const soundsByBank = new Map(), cfgByBank = new Map(), stateRecs = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, bank = path.basename(f), audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  soundsByBank.set(bank, []); cfgByBank.set(bank, []);
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === SOUND) {
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x18), id = buf.readUInt32LE(at + 8);
      let name = "";
      if (nameOff && nameOff < size) name = ((flags & 8) ? deobfuscate(buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)), audioId) : buf.subarray(at + nameOff)).toString("utf8").split("\0")[0];
      soundsByBank.get(bank).push({ id, name });
    } else if (type === CFG) {
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x28), id = buf.readUInt32LE(at + 8);
      let name = "";
      if (nameOff && nameOff < size) name = ((flags & 0x200) ? deobfuscate(buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)), audioId) : buf.subarray(at + nameOff)).toString("utf8").split("\0")[0];
      cfgByBank.get(bank).push({ id, name, at, size });
    } else if (type === STATE) {
      const names = [];
      for (let o = 8; o < size; o++) {
        const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1");
        if (s.length >= 3 && /^[\x20-\x7e]+$/.test(s)) names.push({ at: o, text: s });
      }
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      stateRecs.push({ bank, at, size, names, words });
    }
    at += size;
  }
}
// 1) config -> sound fan-out (same bank, name equality or prefix)
const fanout = new Map();
let exact = 0, prefixOnly = 0, none = 0;
for (const [bank, cfgs] of cfgByBank) {
  const snds = soundsByBank.get(bank) || [];
  for (const c of cfgs) {
    if (!c.name) { none++; continue; }
    const m = snds.filter(s => s.name === c.name || (s.name && s.name.startsWith(c.name)));
    fanout.set(m.length, (fanout.get(m.length) || 0) + 1);
    if (m.some(s => s.name === c.name)) exact++; else if (m.length) prefixOnly++; else none++;
  }
}
// 2) family coverage: stream families vs config families vs sound families
const streamFam = new Map();
const csv = fs.readFileSync(path.join(research, "workstream-f", "stream-ids.csv"), "utf8").split(/\r?\n/).slice(1).filter(Boolean);
for (const line of csv) { const c = line.split(","); streamFam.set(c[4], (streamFam.get(c[4]) || 0) + 1); }
const famOf = (n) => { const m = /^([A-Za-z]+)/.exec(n || ""); return m ? m[1] : "(none)"; };
const cfgFam = new Map(), sndFam = new Map();
for (const [, cfgs] of cfgByBank) for (const c of cfgs) cfgFam.set(famOf(c.name), (cfgFam.get(famOf(c.name)) || 0) + 1);
for (const [, snds] of soundsByBank) for (const s of snds) sndFam.set(famOf(s.name), (sndFam.get(famOf(s.name)) || 0) + 1);
// 3) state ids vs hashes of state entry names, and vs config ids
const stateIdTests = [];
for (const st of stateRecs) {
  const id = st.words[2], id2 = st.words[4]; // +0x08, +0x10
  const nameHashes = st.names.map(n => ({ name: n.text, hash: ktHash(n.text) }));
  stateIdTests.push({ bank: st.bank, size: st.size, id: "0x" + id.toString(16), id2: "0x" + id2.toString(16),
    idEqualsNameHash: nameHashes.filter(n => n.hash === id).map(n => n.name),
    id2EqualsNameHash: nameHashes.filter(n => n.hash === id2).map(n => n.name),
    firstNames: st.names.slice(0, 4).map(n => n.text) });
}
// 4) mixer stored ids: parse sgcbin strings and preceding u32
const sgPath = path.join(payloads, "b6e28c40", "0x8baaa1ce", "00003b2cf2b0_68f10cd6.sgcbin");
let busIds = new Set();
if (fs.existsSync(sgPath)) {
  const sg = fs.readFileSync(sgPath);
  let re = /[\x20-\x7e]{4,}/g, m;
  while ((m = re.exec(sg.toString("latin1")))) {
    const name = m[0];
    if (/^[A-Za-z][A-Za-z0-9_]+$/.test(name) && /Bus|Comp|Trigger|Preset|Master|Equalizer/.test(name)) {
      const prev = sg.readUInt32LE(m.index - 4);
      busIds.add(prev);
      busIds.add(ktHash(name));
    }
  }
}
const hitBus = [];
for (const st of stateRecs) for (const w of st.words) if (busIds.has(w)) hitBus.push({ kind: "state", bank: st.bank, value: "0x" + w.toString(16) });
for (const [, cfgs] of cfgByBank) for (const c of cfgs) { /* configs words not stored here; skip */ }
const out = {
  fanoutHistogram: [...fanout.entries()].sort((a, b) => a[0] - b[0]),
  exact, prefixOnly, none,
  streamFamilies: [...streamFam.entries()].sort((a, b) => b[1] - a[1]),
  configFamilies: [...cfgFam.entries()].sort((a, b) => b[1] - a[1]),
  soundFamilies: [...sndFam.entries()].sort((a, b) => b[1] - a[1]),
  stateIdTests, busIdCount: busIds.size, stateWordsHittingBusIds: hitBus.length, hitBus,
};
fs.writeFileSync(path.join(outDir, "cs16-coverage-edges.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ fanoutHistogram: out.fanoutHistogram, exact, prefixOnly, none, busIdCount: busIds.size, stateWordsHittingBusIds: hitBus.length }));
console.log("config families:", JSON.stringify(out.configFamilies.slice(0, 32)));
console.log("state id tests:", JSON.stringify(stateIdTests.slice(0, 8)));
