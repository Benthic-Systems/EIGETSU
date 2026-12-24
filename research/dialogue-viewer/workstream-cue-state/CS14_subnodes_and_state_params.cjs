// CS14_subnodes_and_state_params.cjs
// (a) follow config sub-node table (+0x20 count, +0x24 table offset): census of child node types.
// (b) test state-container float/u32 fields against BGM stream durations and sound descriptor fields.
// Usage: node CS14_subnodes_and_state_params.cjs <payloads-root> <research-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36, STATE = 0xA9D23BF1;
const [, , payloads, research, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const cfgInfo = [];
const states = [];
const soundById = new Map(); // id -> {bank, name, rate, samples, loopStart, channels}
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, bank = path.basename(f), audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === SOUND) {
      const id = buf.readUInt32LE(at + 8), flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x18);
      let name = "";
      if (nameOff && nameOff < size) name = ((flags & 8) ? deobfuscate(buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)), audioId) : buf.subarray(at + nameOff)).toString("utf8").split("\0")[0];
      const table = buf.readUInt32LE(at + 0x14);
      let rate = null, samples = null, loopStart = null, channels = null;
      if (table && table + 4 <= size) {
        const sub = at + buf.readUInt32LE(at + table);
        if (sub + 0x40 <= at + size) {
          channels = buf.readUInt32LE(sub + 0x0c); rate = buf.readUInt32LE(sub + 0x18); samples = buf.readUInt32LE(sub + 0x1c);
          loopStart = buf.readInt32LE(sub + 0x24);
        }
      }
      soundById.set(id, { bank, name, rate, samples, loopStart, channels });
    } else if (type === CFG) {
      const id = buf.readUInt32LE(at + 8), flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x28);
      let name = "";
      if (nameOff && nameOff < size) name = ((flags & 0x200) ? deobfuscate(buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)), audioId) : buf.subarray(at + nameOff)).toString("utf8").split("\0")[0];
      const count = buf.readUInt32LE(at + 0x20), table = buf.readUInt32LE(at + 0x24);
      const childTypes = [];
      if (count > 0 && count < 64 && table + 4 * count <= size) {
        for (let i = 0; i < count; i++) { const off = buf.readUInt32LE(at + table + 4 * i); if (off + 4 <= size) childTypes.push(buf.readUInt32LE(at + off)); else childTypes.push("OOB"); }
      }
      cfgInfo.push({ bank, at, size, id, name, count, table, childTypes, f10: buf.readUInt32LE(at + 0x10), f14: buf.readUInt32LE(at + 0x14), f18: buf.readUInt32LE(at + 0x18), f1c: buf.readUInt32LE(at + 0x1c) });
    } else if (type === STATE) {
      const names = [];
      for (let o = 8; o < size; o++) {
        const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1");
        if (s.length >= 3 && /^[\x20-\x7e]+$/.test(s)) names.push({ at: o, text: s });
      }
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      const floats = [];
      for (let o = 0; o + 4 <= size; o += 4) { const v = buf.readFloatLE(at + o); if (Number.isFinite(v) && Math.abs(v) > 1e-6 && Math.abs(v) < 1e9) floats.push({ at: o, v }); }
      states.push({ bank, at, size, names, words, floats, bufHex: size > 4096 ? null : buf.subarray(at, at + size).toString("hex") });
    }
    at += size;
  }
}
// (a) census
const childTypeCounts = new Map();
let recordsWithChildren = 0, recordsCount0 = 0, badCount = 0;
for (const c of cfgInfo) {
  if (c.count === 0) { recordsCount0++; continue; }
  if (c.count > 0 && c.count < 64 && c.table + 4 * c.count <= c.size) recordsWithChildren++; else badCount++;
  for (const t of c.childTypes) childTypeCounts.set(t, (childTypeCounts.get(t) || 0) + 1);
}
const f10 = new Map(), f14 = new Map(), f18 = new Map(), f1c = new Map();
for (const c of cfgInfo) { f10.set(c.f10, (f10.get(c.f10) || 0) + 1); f14.set(c.f14, (f14.get(c.f14) || 0) + 1); f18.set(c.f18, (f18.get(c.f18) || 0) + 1); f1c.set(c.f1c, (f1c.get(c.f1c) || 0) + 1); }
const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
// (b) state params vs stream durations
const csv = fs.readFileSync(path.join(research, "workstream-f", "stream-ids.csv"), "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const bgmSeconds = new Map();
for (const line of csv) { const c = line.split(","); if (c[4] === "bgm") bgmSeconds.set(c[5], { seconds: parseFloat(c[9]), granule: +c[8], eventId: parseInt(c[3], 16) }); }
const stateParamTests = [];
for (const st of states) {
  if (st.size > 4096) continue;
  for (const n of st.names) {
    const sec = bgmSeconds.get(n.text);
    if (sec) stateParamTests.push({ state: path.basename(st.bank) + "@0x" + st.at.toString(16), name: n.text, streamSeconds: sec.seconds, streamGranule: sec.granule, around: st.words.slice(Math.max(0, n.at / 4 - 4), n.at / 4 + 8).map(w => "0x" + w.toString(16)), aroundFloats: st.floats.filter(fl => fl.at >= n.at - 0x20 && fl.at <= n.at + 0x40).map(fl => [fl.at, +fl.v.toFixed(3)]) });
  }
}
const soundRateSamples = new Map();
for (const [id, s] of soundById) if (s.rate) soundRateSamples.set(s.rate, (soundRateSamples.get(s.rate) || 0) + 1);
const out = {
  configs: cfgInfo.length, recordsWithChildren, recordsCount0, badCount,
  childTypeCounts: top(childTypeCounts, 40),
  distinctChildTypes: childTypeCounts.size,
  f10: top(f10, 12), f14: top(f14, 12), f18: top(f18, 12), f1c: top(f1c, 12),
  soundRates: top(soundRateSamples, 8),
  stateParamTests,
};
fs.writeFileSync(path.join(outDir, "cs14-subnodes-state-params.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ configs: out.configs, recordsWithChildren, recordsCount0, badCount, distinctChildTypes: out.distinctChildTypes }));
console.log("child types:", JSON.stringify(out.childTypeCounts.slice(0, 20)));
console.log("f10:", JSON.stringify(out.f10), "\nf14:", JSON.stringify(out.f14), "\nf18:", JSON.stringify(out.f18), "\nf1c:", JSON.stringify(out.f1c));
console.log("sound rates:", JSON.stringify(out.soundRates));
console.log("state param tests:", JSON.stringify(stateParamTests.slice(0, 10), null, 1));
