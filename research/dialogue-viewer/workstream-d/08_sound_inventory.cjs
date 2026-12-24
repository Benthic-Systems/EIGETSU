// 08_sound_inventory.cjs - read-only inventory of KTSR sound banks in the install.
// Metadata only: stream counts, page counts, channels, sample rate, granule durations.
// Usage: node 08_sound_inventory.cjs <install-root> <outdir>
const fs = require("fs");
const path = require("path");

function walk(dir, ext, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (e.name.toLowerCase().endsWith(ext)) out.push(p);
  }
}

function parseIdrkRecords(buf) {
  const recs = [];
  let off = 0;
  while (off + 48 <= buf.length) {
    if (buf.readUInt32LE(off) !== 0x4b524449 || buf.readUInt32LE(off + 4) !== 0x30303030) break;
    const span = Number(buf.readBigUInt64LE(off + 8));
    const packed = Number(buf.readBigUInt64LE(off + 16));
    const raw = Number(buf.readBigUInt64LE(off + 24));
    const kind = buf.readUInt32LE(off + 32), id = buf.readUInt32LE(off + 36);
    const type = buf.readUInt32LE(off + 40), flags = buf.readUInt32LE(off + 44);
    if (span < 48 || packed > span - 48) break;
    recs.push({ offset: off, span, packed, raw, kind, id, type, flags, payload: off + span - packed });
    const next = Math.ceil((off + span) / 16) * 16;
    if (next <= off) break;
    off = next;
  }
  return recs;
}

const KTSR_HEADER = 0x40;
function ktsrAt(buf, base) {
  if (buf.toString("latin1", base, base + 4) !== "KTSR") return null;
  const size = buf.readUInt32LE(base + 0x18);
  return { base, size, end: base + size };
}

function walkChunks(buf, k) {
  const chunks = [];
  let at = k.base + KTSR_HEADER;
  while (at + 8 <= k.end) {
    const type = buf.readUInt32BE(at);
    const size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > k.end) break;
    chunks.push({ type, offset: at, size });
    at += size;
  }
  return chunks;
}

// Ogg page/packet reader over one stream block (de-obfuscated in a copy of the first 0x100 bytes).
function readOggStream(buf, start, length) {
  const bytes = Buffer.from(buf.subarray(start, start + Math.min(length, buf.length - start)));
  for (let i = 0; i < Math.min(0x100, bytes.length); i++) bytes[i] ^= i & 0xff;
  let p = 0, pages = 0, packets = 0, badSeq = 0, eos = false, bos = false;
  let lastGranule = null, serial = null, firstSeq = null, prevSeq = null;
  const headers = [];
  let packet = [], packetBytes = 0, packetStart = true;
  while (p + 27 <= bytes.length && bytes.toString("latin1", p, p + 4) === "OggS") {
    const headerType = bytes[p + 5];
    let granule = 0n;
    for (let i = 7; i >= 0; i--) granule = (granule << 8n) | BigInt(bytes[p + 6 + i]);
    const ser = bytes.readUInt32LE(p + 14), seq = bytes.readUInt32LE(p + 18);
    const segments = bytes[p + 26];
    if (p + 27 + segments > bytes.length) break;
    let body = 0;
    for (let i = 0; i < segments; i++) body += bytes[p + 27 + i];
    if (p + 27 + segments + body > bytes.length) break;
    if (pages === 0) { bos = (headerType & 2) !== 0; serial = ser; firstSeq = seq; }
    else if (seq !== ((prevSeq + 1) >>> 0)) badSeq++;
    prevSeq = seq;
    if (headerType & 4) eos = true;
    if (granule !== 0xffffffffffffffffn) lastGranule = Number(granule);
    pages++;
    let at = p + 27 + segments;
    for (let i = 0; i < segments; i++) {
      const lace = bytes[p + 27 + i];
      if (packetStart) { packet = []; packetBytes = 0; packetStart = false; }
      if (headers.length < 3) { packet.push(bytes.subarray(at, at + lace)); packetBytes += lace; }
      at += lace;
      if (lace < 255) {
        packets++;
        if (headers.length < 3 && packetBytes <= 4096) headers.push(Buffer.concat(packet));
        packetStart = true;
      }
    }
    p += 27 + segments + body;
  }
  return { pages, packets, badSeq, eos, bos, lastGranule, serial, firstSeq, headers, parsedBytes: p };
}

function identifyVorbis(h) {
  if (!h || h.length < 30) return null;
  if (h[0] !== 1 || h.toString("latin1", 1, 7) !== "vorbis") return null;
  return { channels: h[11], sampleRate: h.readUInt32LE(12), blocksize: h[28] };
}

const [, , root, outDir] = process.argv;
const fileBanks = [];
walk(path.join(root, "b6e28c40", "data"), ".file", fileBanks);
fileBanks.sort();

const streams = [];
const soundIds = new Map(); // id -> {count, chunks}
const chunkTypes = new Map();
let banks = 0, ktsrBytes = 0;
for (const file of fileBanks) {
  const buf = fs.readFileSync(file);
  for (const rec of parseIdrkRecords(buf)) {
    if (buf.toString("latin1", rec.payload, rec.payload + 4) !== "TSRS") continue;
    const k = ktsrAt(buf, rec.payload + 16);
    if (!k) continue;
    banks++; ktsrBytes += k.size;
    const chunks = walkChunks(buf, k);
    for (const c of chunks) {
      const key = "0x" + c.type.toString(16).padStart(8, "0");
      chunkTypes.set(key, (chunkTypes.get(key) || 0) + 1);
      if (c.type === 0xC5CCCB70) {
        const id = buf.readUInt32LE(c.offset + 8);
        const s = soundIds.get(id) || { count: 0 };
        s.count++; soundIds.set(id, s);
      }
    }
    // KOVS stream walk (same discipline as the verified viewer parser).
    let at = k.base + 0x60;
    let index = 0;
    while (at + 32 <= k.end) {
      let kovs = -1;
      for (let i = at; i + 32 <= Math.min(k.end, at + 256); i++) if (buf.toString("latin1", i, i + 4) === "KOVS") { kovs = i; break; }
      if (kovs < 0) break;
      const blockSize = buf.readUInt32LE(kovs + 4);
      if (blockSize < 27 || kovs + 32 + blockSize > k.end) break;
      const ogg = readOggStream(buf, kovs + 32, blockSize);
      const id = identifyVorbis(ogg.headers[0]);
      const sec = id && ogg.lastGranule ? ogg.lastGranule / id.sampleRate : null;
      streams.push({
        bank: path.basename(file), bankId: rec.id.toString(16).padStart(8, "0"), index: index++,
        blockSize, pages: ogg.pages, packets: ogg.packets, bos: ogg.bos, eos: ogg.eos,
        badSeq: ogg.badSeq, channels: id ? id.channels : null, sampleRate: id ? id.sampleRate : null,
        granule: ogg.lastGranule, seconds: sec,
        hasComment: !!(ogg.headers[1] && ogg.headers[1][0] === 3 && ogg.headers[1].toString("latin1", 1, 7) === "vorbis"),
        hasSetup: !!(ogg.headers[2] && ogg.headers[2][0] === 5 && ogg.headers[2].toString("latin1", 1, 7) === "vorbis")
      });
      at = kovs + 32 + blockSize;
    }
  }
}

function tally(values) { const m = new Map(); for (const v of values) m.set(v, (m.get(v) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); }
const withHeaders = streams.filter(s => s.bos && s.hasComment && s.hasSetup && s.channels && s.sampleRate);
const buckets = [[0, 1], [1, 5], [5, 15], [15, 60], [60, 300], [300, 1e9]];
const durationBuckets = {};
for (const [a, b] of buckets) {
  const sel = streams.filter(s => s.seconds !== null && s.seconds >= a && s.seconds < b);
  durationBuckets[a + "-" + (b === 1e9 ? "inf" : b) + "s"] = { streams: sel.length, bytes: sel.reduce((n, s) => n + s.blockSize, 0) };
}
const summary = {
  fileBanks: fileBanks.length, ktsrInstances: banks, ktsrBytes,
  streams: streams.length, streamsWithFullCaptureHeaders: withHeaders.length,
  streamsBos: streams.filter(s => s.bos).length, streamsEos: streams.filter(s => s.eos).length,
  streamsSeqOk: streams.filter(s => s.badSeq === 0).length,
  channels: tally(streams.map(s => s.channels)), sampleRates: tally(streams.map(s => s.sampleRate)),
  durationBuckets,
  totalSecondsWithHeaders: withHeaders.reduce((n, s) => n + (s.seconds || 0), 0),
  soundChunkIds: soundIds.size, soundChunks: [...soundIds.values()].reduce((n, v) => n + v.count, 0),
  chunkTypes: [...chunkTypes.entries()].sort((a, b) => b[1] - a[1])
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "sound-inventory.json"), JSON.stringify(summary, null, 1));
fs.writeFileSync(path.join(outDir, "sound-streams.csv"),
  ["bank,bankId,index,blockSize,pages,packets,bos,eos,badSeq,channels,sampleRate,granule,seconds,hasComment,hasSetup"].join(",") + "\n" +
  streams.map(s => [s.bank, s.bankId, s.index, s.blockSize, s.pages, s.packets, s.bos, s.eos, s.badSeq, s.channels, s.sampleRate, s.granule, s.seconds === null ? "" : s.seconds.toFixed(3), s.hasComment, s.hasSetup].join(",")).join("\n"));
if (soundIds.size) fs.writeFileSync(path.join(outDir, "sound-ids.txt"), [...soundIds.keys()].map(x => x.toString(16).padStart(8, "0")).join("\n"));
console.log(JSON.stringify(summary));
