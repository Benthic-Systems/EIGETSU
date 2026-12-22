// F11_extract_samples.cjs - write short local Ogg samples for the PoC (workstream-f/assets).
const fs = require("fs");
const path = require("path");
const [,, outDir, ...pairs] = process.argv;
fs.mkdirSync(outDir, { recursive: true });
const byBank = new Map();
for (const pair of pairs) { const [bank, idx] = pair.split("#"); if (!byBank.has(bank)) byBank.set(bank, []); byBank.get(bank).push(+idx); }
const written = [];
for (const [bankName, indices] of byBank) {
  const buf = fs.readFileSync("<GAME_INSTALL>/b6e28c40/data/" + bankName);
  const span = Number(buf.readBigUInt64LE(8)), packed = Number(buf.readBigUInt64LE(16));
  const payload = span - packed;
  if (buf.toString("latin1", payload, payload + 4) !== "TSRS") throw new Error("no TSRS in " + bankName);
  const base = payload + 16;
  const end = base + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40, index = 0;
  const want = new Set(indices);
  while (at + 8 <= end && want.size) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0x09D4F415 && want.has(index)) {
      const oggSize = buf.readUInt32LE(at + 0x10);
      let kovs = -1;
      for (let i = at + 8; i + 4 <= at + size; i++) if (buf.toString("latin1", i, i + 4) === "KOVS") { kovs = i; break; }
      if (kovs < 0) throw new Error("no KOVS in stream chunk " + index);
      const blockSize = buf.readUInt32LE(kovs + 4);
      const bytes = Buffer.from(buf.subarray(kovs + 32, kovs + 32 + blockSize));
      for (let i = 0; i < Math.min(0x100, bytes.length); i++) bytes[i] ^= i & 0xff;
      const file = path.join(outDir, bankName.replace(/\.file$/, "") + "-" + index + ".ogg");
      fs.writeFileSync(file, bytes);
      written.push({ file, bank: bankName, index, bytes: bytes.length });
      want.delete(index);
    }
    index++;
    at += size;
  }
}
console.log(JSON.stringify(written));
