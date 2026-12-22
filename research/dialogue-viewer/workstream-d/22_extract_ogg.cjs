// 22_extract_ogg.cjs - reconstruct one Ogg stream (in memory) and print base64.
// Usage: node 22_extract_ogg.cjs <file-bank> <stream-index>
const fs = require("fs");
const [,, bankPath, indexArg] = process.argv;
const want = parseInt(indexArg, 10);
const buf = fs.readFileSync(bankPath);
if (buf.toString("latin1", 0, 4) !== "IDRK") throw new Error("not an IDRK container");
// single-record .file: payload starts at span - packed (56 for these banks)
const span = Number(buf.readBigUInt64LE(8)), packed = Number(buf.readBigUInt64LE(16));
const payload = span - packed;
if (buf.toString("latin1", payload, payload + 4) !== "TSRS") throw new Error("no TSRS");
const base = payload + 16;
const end = base + buf.readUInt32LE(base + 0x18);
let at = base + 0x60, index = 0;
while (at + 32 <= end) {
  let kovs = -1;
  for (let i = at; i + 32 <= Math.min(end, at + 256); i++) if (buf.toString("latin1", i, i + 4) === "KOVS") { kovs = i; break; }
  if (kovs < 0) break;
  const blockSize = buf.readUInt32LE(kovs + 4);
  if (blockSize < 27 || kovs + 32 + blockSize > end) break;
  if (index === want) {
    const bytes = Buffer.from(buf.subarray(kovs + 32, kovs + 32 + blockSize));
    for (let i = 0; i < Math.min(0x100, bytes.length); i++) bytes[i] ^= i & 0xff;
    process.stderr.write("stream " + want + " blockSize " + blockSize + "\n");
    process.stdout.write(bytes.toString("base64"));
    process.exit(0);
  }
  index++;
  at = kovs + 32 + blockSize;
}
throw new Error("stream index not found");
