// F08_stream_ids.cjs - every .file Ogg stream carries an event-ID hash at stream-chunk +0x08.
const fs = require("fs");
const path = require("path");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function ktHash(text) { const b = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const x of b) { const s = x > 127 ? x - 256 : x; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
// hash -> {family, string} for every ID list string
const familyOf = new Map();
const listAt = { ADV: 22424, TEV: 22458, SP: 22467, SCV: 22472, SIVA: 22477, SIVCN: 22482, SIV: 22487, SIVE: 22492, SIVM: 22497, SIVSM: 22502, SIVVC: 22507, STRTG: 22513 };
for (const [fam, idx] of Object.entries(listAt)) for (const s of core.parseTable(p.bytes, p.entries[idx]).strings) { if (!s || s === "0") continue; const h = ktHash(s); const m = /^([A-Z]+)/.exec(s); const real = fam === "SP" && m ? m[1] : fam; if (!familyOf.has(h)) familyOf.set(h, { family: real, string: s }); }
for (let n = 1; n <= 300; n++) { const s = "bgm" + String(n).padStart(3, "0"); const h = ktHash(s); if (!familyOf.has(h)) familyOf.set(h, { family: "bgm", string: s }); }
// stream table from D
const csv = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-streams.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const streamMeta = new Map(); for (const l of csv) { const f = l.split(","); streamMeta.set(f[0] + "#" + f[2], { granule: f[11] === "" ? null : +f[11], seconds: f[12] === "" ? null : +f[12], channels: +f[9] }); }
const files = []; for (const n of fs.readdirSync("<GAME_INSTALL>/b6e28c40/data")) if (n.endsWith(".file")) files.push(n);
files.sort();
const rows = [];
let total = 0;
for (const name of files) {
  const buf = fs.readFileSync("<GAME_INSTALL>/b6e28c40/data/" + name);
  const span = Number(buf.readBigUInt64LE(8)), packed = Number(buf.readBigUInt64LE(16));
  const payload = span - packed;
  if (buf.toString("latin1", payload, payload + 4) !== "TSRS") continue;
  const base = payload + 16;
  const end = base + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40, index = 0;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0x09D4F415) {
      const id = buf.readUInt32LE(at + 8);
      const oggSize = buf.readUInt32LE(at + 0x10);
      const kovs = buf.toString("latin1", at + 0x20, at + 0x24) === "KOVS";
      const meta = streamMeta.get(name + "#" + index) || {};
      const fam = familyOf.get(id);
      rows.push({ bank: name, index, offset: at, eventId: id.toString(16).padStart(8, "0"), family: fam ? fam.family : "unknown", idString: fam ? fam.string : null, oggSize, kovs, blockSize: buf.readUInt32LE(at + 0x24), granule: meta.granule, seconds: meta.seconds, channels: meta.channels });
      total++; index++;
    }
    at += size;
  }
}
const byFamily = new Map(); for (const r of rows) byFamily.set(r.family, (byFamily.get(r.family) || 0) + 1);
const dupIds = new Map(); for (const r of rows) dupIds.set(r.eventId, (dupIds.get(r.eventId) || 0) + 1);
const dupCount = [...dupIds.values()].filter(n => n > 1).length;
// TEV direct mapping vs D sample-count mapping
const lines = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/links-tev.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const tevIndex = new Map(); core.parseTable(p.bytes, p.entries[22458]).strings.forEach((s, i) => { if (s && s !== "0" && !tevIndex.has(ktHash(s))) tevIndex.set(ktHash(s), i); });
// Exact test: for every line that has BOTH a sample-count link and a direct
// event-ID reference, compare the sample-linked stream's own event id with the
// line's ID word (w2) - no line-index map, so duplicate TEV ids cannot hide.
const streamEventByKey = new Map(rows.map(r => [r.bank + "#" + r.index, parseInt(r.eventId, 16)]));
const eventIds = new Set(rows.map(r => parseInt(r.eventId, 16)));
let both = 0, exactStream = 0, directOnlyNoSample = 0, sampleOnlyNoDirect = 0; const samples = [];
for (const l of lines) {
  const f = l.split(","); const line = +f[0]; const w2 = Number(f[3]) >>> 0; const bank = f[7]; const stream = f[8];
  const hasSample = !!bank;
  const hasDirect = eventIds.has(w2);
  if (hasSample) {
    const streamEvent = streamEventByKey.get(bank + "#" + stream);
    if (streamEvent !== undefined && streamEvent === w2) { both++; exactStream++; }
    else { both++; if (samples.length < 8) samples.push({ line, sampleBank: bank, sampleStream: stream, streamEvent, w2 }); }
  } else if (hasDirect) directOnlyNoSample++;
  else sampleOnlyNoDirect++;
}
const out = { streams: rows.length, byFamily: [...byFamily.entries()].sort((a, b) => b[1] - a[1]), duplicateEventIds: dupCount,
  // both/exactStream: lines with a sample-count link; directOnlyNoSample: lines
  // whose ID has a stream but no sample-count link (not a conflict).
  tevDirectVsSample: { both, exactStream, directOnlyNoSample, sampleOnlyNoDirect, samples },
  kovsAll: rows.every(r => r.kovs) };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/stream-ids.json", JSON.stringify(out, null, 1));
const csvOut = "bank,index,offset,eventId,family,idString,oggSize,blockSize,granule,seconds,channels\n" + rows.map(r => [r.bank, r.index, r.offset, r.eventId, r.family, r.idString ?? "", r.oggSize, r.blockSize, r.granule ?? "", r.seconds ?? "", r.channels ?? ""].join(",")).join("\n");
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/stream-ids.csv", csvOut);
console.log(JSON.stringify(out, null, 1));
