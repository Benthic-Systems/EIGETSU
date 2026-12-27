// P1-04: locate the Ogg page start (+0x40) and verify the XOR de-obfuscation by Ogg CRC32.
// The first attempt assumed Ogg at +0x28; that failed (documented negative). The page really starts
// at KOVS+0x20 = stream+0x40 and the key (i & 0xff) is relative to the page start.
"use strict";
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "P1-04-crc.json");
const FILE = "<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file";
const buf = fs.readFileSync(FILE);
const u32 = new Uint32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
    t[i] = r >>> 0;
  }
  return t;
})();
function oggCrc(b, from, to) {
  let crc = 0;
  for (let i = from; i < to; i++) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ b[i]) & 0xff]) >>> 0;
  return crc;
}
const streams = [];
let pos = 136;
while (pos < buf.length - 31 && u32[pos / 4] === 0x15f4d409) {
  streams.push({ off: pos, size: u32[pos / 4 + 1], block: u32[pos / 4 + 9] });
  pos += u32[pos / 4 + 1];
}
let oggS = 0, crcOk = 0;
for (const s of streams) {
  const page = Buffer.from(buf.subarray(s.off + 0x40, s.off + 0x40 + s.block));
  for (let i = 0; i < Math.min(0x100, page.length); i++) page[i] ^= i & 0xff;
  if (page.toString("latin1", 0, 4) === "OggS") oggS++;
  const segs = page[26];
  let body = 0; for (let i = 0; i < segs; i++) body += page[27 + i];
  const pageLen = 27 + segs + body;
  const stored = page.readUInt32LE(22);
  page.writeUInt32LE(0, 22);
  if (oggCrc(page, 0, pageLen) === stored) crcOk++;
}
const out = { streams: streams.length, oggSAfterXor: oggS, firstPageCrcOk: crcOk };
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
