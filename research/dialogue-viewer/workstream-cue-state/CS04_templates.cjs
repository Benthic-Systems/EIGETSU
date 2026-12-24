// CS04_templates.cjs - majority word template per cue size class, and diffs between classes.
// Usage: node CS04_templates.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const CUE = 0xBD888C36;
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const bySize = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === CUE) {
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      if (!bySize.has(size)) bySize.set(size, []);
      bySize.get(size).push(words);
    }
    at += size;
  }
}
const out = {};
const sizes = [...bySize.keys()].sort((a, b) => a - b);
for (const s of [224, 240, 288, 432]) {
  const recs = bySize.get(s); if (!recs) continue;
  const n = recs[0].length;
  const tmpl = [];
  for (let i = 0; i < n; i++) {
    const m = new Map(); for (const r of recs) m.set(r[i], (m.get(r[i]) || 0) + 1);
    const [v, c] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    tmpl.push({ i, hex: "0x" + (i * 4).toString(16).padStart(3, "0"), value: v, hits: c, of: recs.length });
  }
  out[s] = tmpl;
}
fs.writeFileSync(path.join(outDir, "cs04-templates.json"), JSON.stringify(out, null, 1));
// print templates as rows of 4 words
for (const s of [224, 240, 288, 432]) {
  const t = out[s]; if (!t) continue;
  console.log("\n== size " + s + " (" + t[0].of + " records, " + t.length + " words) majority template ==");
  for (let i = 0; i < t.length; i += 4) {
    console.log("  +0x" + (i * 4).toString(16).padStart(3, "0") + " " + t.slice(i, i + 4).map(x => x.value.toString(16).padStart(8, "0") + (x.hits < x.of ? "*" : " ")).join(" "));
  }
}
