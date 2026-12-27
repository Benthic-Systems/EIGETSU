// F15_kovs_offset.cjs - distribution of the KOVS offset inside 09D4F415 stream chunks.
const fs = require("fs");
const files = fs.readdirSync("<GAME_INSTALL>/b6e28c40/data").filter(n => n.endsWith(".file"));
const tally = new Map(); const idTally = new Map();
for (const name of files) {
  const buf = fs.readFileSync("<GAME_INSTALL>/b6e28c40/data/" + name);
  const span = Number(buf.readBigUInt64LE(8)), packed = Number(buf.readBigUInt64LE(16));
  const payload = span - packed;
  if (buf.toString("latin1", payload, payload + 4) !== "TSRS") continue;
  const base = payload + 16, end = base + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0x09D4F415) {
      let k = -1;
      for (let i = at + 8; i + 4 <= at + size; i++) if (buf.toString("latin1", i, i + 4) === "KOVS") { k = i - at; break; }
      tally.set(k, (tally.get(k) || 0) + 1);
      // is event id == first u32 after the 8-byte chunk header in all streams?
      const id = buf.readUInt32LE(at + 8);
      idTally.set(id === 0, (idTally.get(id === 0) || 0) + 1);
    }
    at += size;
  }
}
console.log(JSON.stringify({ kovsOffsets: [...tally.entries()].sort((a, b) => b[1] - a[1]), zeroIds: [...idTally.entries()] }));
