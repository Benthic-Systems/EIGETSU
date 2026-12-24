// 09_ogg_comments.cjs - tally Vorbis comment metadata of the .file KTSR streams.
// Metadata only (vendor string and comment keys/values counts, short samples).
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p);
  }
}
function parseIdrkRecords(buf) {
  const recs = []; let off = 0;
  while (off + 48 <= buf.length) {
    if (buf.readUInt32LE(off) !== 0x4b524449 || buf.readUInt32LE(off + 4) !== 0x30303030) break;
    const span = Number(buf.readBigUInt64LE(off + 8)), packed = Number(buf.readBigUInt64LE(off + 16));
    if (span < 48 || packed > span - 48) break;
    recs.push({ id: buf.readUInt32LE(off + 36), payload: off + span - packed });
    const next = Math.ceil((off + span) / 16) * 16; if (next <= off) break; off = next;
  }
  return recs;
}
// Returns first three packet buffers of an Ogg stream (first 0x100 bytes de-obfuscated).
function oggHeaders(buf, start, length) {
  const bytes = Buffer.from(buf.subarray(start, start + length));
  for (let i = 0; i < Math.min(0x100, bytes.length); i++) bytes[i] ^= i & 0xff;
  let p = 0; const headers = []; let packets = 0;
  let packet = [], packetBytes = 0, packetStart = true;
  while (p + 27 <= bytes.length && bytes.toString("latin1", p, p + 4) === "OggS") {
    const segments = bytes[p + 26];
    if (p + 27 + segments > bytes.length) break;
    let body = 0; for (let i = 0; i < segments; i++) body += bytes[p + 27 + i];
    if (p + 27 + segments + body > bytes.length) break;
    let at = p + 27 + segments;
    for (let i = 0; i < segments; i++) {
      const lace = bytes[p + 27 + i];
      if (packetStart) { packet = []; packetBytes = 0; packetStart = false; }
      if (headers.length < 3) { packet.push(bytes.subarray(at, at + lace)); packetBytes += lace; }
      at += lace;
      if (lace < 255) {
        packets++;
        if (headers.length < 3 && packetBytes <= 65536) headers.push(Buffer.concat(packet));
        packetStart = true;
      }
    }
    p += 27 + segments + body;
  }
  return headers;
}
function parseComments(h) {
  if (!h || h[0] !== 3 || h.toString("latin1", 1, 7) !== "vorbis") return null;
  let at = 7;
  const vendorLen = h.readUInt32LE(at); at += 4;
  const vendor = h.toString("utf8", at, at + vendorLen); at += vendorLen;
  const count = h.readUInt32LE(at); at += 4;
  const comments = [];
  for (let i = 0; i < count && at + 4 <= h.length; i++) {
    const n = h.readUInt32LE(at); at += 4;
    if (at + n > h.length) break;
    comments.push(h.toString("utf8", at, at + n)); at += n;
  }
  return { vendor, comments };
}
const root = process.argv[2];
const files = []; walk(path.join(root, "b6e28c40", "data"), ".file", files); files.sort();
const vendors = new Map(), keys = new Map(), values = new Map();
let streams = 0, withComments = 0, parseFail = 0;
for (const file of files) {
  const buf = fs.readFileSync(file);
  for (const rec of parseIdrkRecords(buf)) {
    if (buf.toString("latin1", rec.payload, rec.payload + 4) !== "TSRS") continue;
    const base = rec.payload + 16;
    const end = base + buf.readUInt32LE(base + 0x18);
    let at = base + 0x60;
    while (at + 32 <= end) {
      let kovs = -1;
      for (let i = at; i + 32 <= Math.min(end, at + 256); i++) if (buf.toString("latin1", i, i + 4) === "KOVS") { kovs = i; break; }
      if (kovs < 0) break;
      const blockSize = buf.readUInt32LE(kovs + 4);
      if (blockSize < 27 || kovs + 32 + blockSize > end) break;
      streams++;
      const headers = oggHeaders(buf, kovs + 32, blockSize);
      const c = parseComments(headers[1]);
      if (c) {
        withComments++;
        vendors.set(c.vendor, (vendors.get(c.vendor) || 0) + 1);
        for (const item of c.comments) {
          const eq = item.indexOf("=");
          const k = eq >= 0 ? item.slice(0, eq) : item;
          keys.set(k, (keys.get(k) || 0) + 1);
          if (eq >= 0) { const v = item.slice(eq + 1); if (values.size < 5000 && !values.has(v)) values.set(v, 1); else if (values.has(v)) values.set(v, values.get(v) + 1); }
        }
      } else parseFail++;
      at = kovs + 32 + blockSize;
    }
  }
}
const top = m => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
const out = { streams, withComments, parseFail, vendors: top(vendors), commentKeys: top(keys), distinctCommentValues: values.size, sampleValues: [...values.keys()].slice(0, 40) };
fs.writeFileSync(path.join("<RESEARCH_ROOT>/workstream-d", "ogg-comments.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
