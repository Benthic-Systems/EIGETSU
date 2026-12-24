// 23_decode_multi.cjs - reconstruct several Ogg streams to base64 NDJSON (temp, deleted after).
const fs = require("fs");
const [,, outPath, ...pairs] = process.argv;
const byBank = new Map();
for (const pair of pairs) { const [bank, idx] = pair.split("#"); if (!byBank.has(bank)) byBank.set(bank, []); byBank.get(bank).push(+idx); }
const lines = [];
for (const [bankName, indices] of byBank) {
  const bankPath = "<GAME_INSTALL>/b6e28c40/data/" + bankName;
  const buf = fs.readFileSync(bankPath);
  const span = Number(buf.readBigUInt64LE(8)), packed = Number(buf.readBigUInt64LE(16));
  const payload = span - packed;
  const base = payload + 16;
  const end = base + buf.readUInt32LE(base + 0x18);
  let at = base + 0x60, index = 0;
  const want = new Set(indices);
  while (at + 32 <= end && want.size) {
    let kovs = -1;
    for (let i = at; i + 32 <= Math.min(end, at + 256); i++) if (buf.toString("latin1", i, i + 4) === "KOVS") { kovs = i; break; }
    if (kovs < 0) break;
    const blockSize = buf.readUInt32LE(kovs + 4);
    if (blockSize < 27 || kovs + 32 + blockSize > end) break;
    if (want.has(index)) {
      const bytes = Buffer.from(buf.subarray(kovs + 32, kovs + 32 + blockSize));
      for (let i = 0; i < Math.min(0x100, bytes.length); i++) bytes[i] ^= i & 0xff;
      lines.push(JSON.stringify({ bank: bankName, index, base64: bytes.toString("base64") }));
      want.delete(index);
    }
    index++;
    at = kovs + 32 + blockSize;
  }
}
fs.writeFileSync(outPath, lines.join("\n"), "utf8");
console.log("wrote " + lines.length + " streams");
