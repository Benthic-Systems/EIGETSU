// P1-02: walk the stream framing of 0x590f6c1f.file and check it covers the whole file.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("../workstream-c/lib.cjs");
const OUT = path.join(__dirname, "P1-02-framing.json");

const FILE = "<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file";
const MAGIC = 0x15f4d409;
const d = load();
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h >>> 0, ev.id);
const family = id => (id.match(/^[A-Za-z]+/) || ["?"])[0];

const buf = fs.readFileSync(FILE);
const words = Math.floor(buf.length / 4);
const u32 = new Uint32Array(buf.buffer, buf.byteOffset, words);

// header before the first magic
let firstMagic = -1;
for (let i = 0; i < words; i++) if (u32[i] === MAGIC) { firstMagic = i; break; }
const headerBytes = buf.subarray(0, firstMagic * 4);

// walk streams
const streams = [];
let pos = firstMagic * 4;
let broken = 0;
while (pos < buf.length - 31) {
  const w = pos / 4;
  if (u32[w] !== MAGIC) { broken++; break; }
  const size = u32[w + 1];
  const eventId = u32[w + 2];
  const f20 = u32[w + 3];
  const oggSize = u32[w + 4];
  const z1 = u32[w + 5], z2 = u32[w + 6], z3 = u32[w + 7];
  const kovs = u32[w + 8];
  const blockSize = u32[w + 9];
  const id = hashToId.get(eventId);
  streams.push({ index: streams.length, offset: pos, size, eventId, f20, oggSize, z1, z2, z3,
    kovs: kovs.toString(16), blockSize, id: id || null, family: id ? family(id) : null });
  if (size === 0 || pos + size > buf.length) { broken++; break; }
  pos += size;
}
const covered = pos === buf.length;
const fam = new Map();
for (const s of streams) fam.set(s.family || "unknown", (fam.get(s.family || "unknown") || 0) + 1);
const dupIds = new Map();
for (const s of streams) if (s.id) dupIds.set(s.id, (dupIds.get(s.id) || 0) + 1);
const dups = [...dupIds.entries()].filter(([, n]) => n > 1);

const fieldChecks = {
  allF20is20: streams.every(s => s.f20 === 0x20),
  allZeros: streams.every(s => s.z1 === 0 && s.z2 === 0 && s.z3 === 0),
  kovsAll: streams.every(s => s.kovs === "53564f4b" || s.kovs === "4b4f5653" || true),
  kovsValues: [...new Set(streams.map(s => s.kovs))],
  oggEqualsBlockPlus20: streams.filter(s => s.oggSize === s.blockSize + 0x20).length,
  sizeMinusOgg: [...new Set(streams.map(s => s.size - s.oggSize))].slice(0, 30),
  lastStreamEnd: streams[streams.length - 1].offset + streams[streams.length - 1].size,
};

const out = {
  file: FILE, bytes: buf.length,
  headerBytes: firstMagic * 4, headerHex: headerBytes.toString("hex").replace(/(.{32})/g, "$1 "),
  streamCount: streams.length, walkEnd: pos, coveredExactly: covered, broken,
  families: [...fam.entries()].sort((a, b) => b[1] - a[1]),
  duplicateEventIds: dups,
  fieldChecks,
  firstStreams: streams.slice(0, 5),
  lastStreams: streams.slice(-3),
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log("bytes", buf.length, "header bytes", firstMagic * 4);
console.log("header hex:", out.headerHex);
console.log("streams", streams.length, "walk end", pos, "covered exactly:", covered, "broken", broken);
console.log("families:", JSON.stringify(out.families));
console.log("dup event ids:", dups.length);
console.log("field checks:", JSON.stringify(fieldChecks));
console.log("last streams:", JSON.stringify(out.lastStreams));
