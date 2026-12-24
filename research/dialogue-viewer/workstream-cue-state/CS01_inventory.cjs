// CS01_inventory.cjs - inventory the cue (BD888C36), state (A9D23BF1) and sfx-variation
// (836FBECA) chunks across all 221 .srsa node banks. Read-only.
// Usage: node CS01_inventory.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");

function walk(dir, ext, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (e.name.toLowerCase().endsWith(ext)) out.push(p);
  }
}

const CUE = 0xBD888C36, STATE = 0xA9D23BF1, SFXV = 0x836FBECA, SOUND = 0xC5CCCB70;

const [, , payloads, outDir] = process.argv;
const srsa = [];
walk(path.join(payloads, "b6e28c40"), ".srsa", srsa);
srsa.sort();

const banks = [];
const cueSizes = new Map();
const stateSizes = new Map();
const sfxvSizes = new Map();
let cueCount = 0, stateCount = 0, sfxvCount = 0;
const cueIds = new Set(), cueIdsAll = [];

for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  const bank = { file: path.basename(f), size: buf.length, cue: 0, state: 0, sfxv: 0, sound: 0 };
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) { bank.badChunkAt = at; break; }
    if (type === CUE) {
      cueCount++; bank.cue++;
      const id = buf.readUInt32LE(at + 8);
      cueIds.add(id); cueIdsAll.push(id);
      cueSizes.set(size, (cueSizes.get(size) || 0) + 1);
    } else if (type === STATE) {
      stateCount++; bank.state++;
      stateSizes.set(size, (stateSizes.get(size) || 0) + 1);
    } else if (type === SFXV) {
      sfxvCount++; bank.sfxv++;
      sfxvSizes.set(size, (sfxvSizes.get(size) || 0) + 1);
    } else if (type === SOUND) bank.sound++;
    at += size;
  }
  bank.trailing = end - at;
  banks.push(bank);
}

const hist = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([size, n]) => ({ size, n }));
const dupCue = cueIdsAll.length - cueIds.size;
const out = {
  banks: banks.length,
  cueChunks: cueCount, distinctCueIds: cueIds.size, cueIdDuplicates: dupCue,
  stateChunks: stateCount, sfxvChunks: sfxvCount,
  cueSizeHistogram: hist(cueSizes),
  stateSizeHistogram: hist(stateSizes),
  sfxvSizeHistogram: hist(sfxvSizes),
  perBank: banks,
};
fs.writeFileSync(path.join(outDir, "cs01-inventory.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ banks: banks.length, cueChunks: cueCount, distinctCueIds: cueIds.size, cueIdDuplicates: dupCue, stateChunks: stateCount, sfxvChunks: sfxvCount }));
console.log("cue size histogram (top 20):", JSON.stringify(hist(cueSizes).slice(0, 20)));
console.log("state size histogram:", JSON.stringify(hist(stateSizes)));
console.log("sfxv size histogram (top 10):", JSON.stringify(hist(sfxvSizes).slice(0, 10)));
