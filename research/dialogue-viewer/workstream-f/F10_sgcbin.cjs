// F10_sgcbin.cjs - decode the one .sgcbin mixer config (read-only, extraction copy).
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const files = []; walk("<EXTRACTION_ROOT>", ".sgcbin", files);
let out = "files: " + JSON.stringify(files) + "\n";
for (const f of files) {
  const buf = fs.readFileSync(f);
  out += "size " + buf.length + "\n";
  // printable ASCII strings
  const strings = [];
  let run = "";
  for (let i = 0; i < buf.length; i++) { const c = buf[i]; if (c >= 32 && c < 127) run += String.fromCharCode(c); else { if (run.length >= 3) strings.push([i - run.length, run]); run = ""; } }
  if (run.length >= 3) strings.push([buf.length - run.length, run]);
  out += "strings: " + JSON.stringify(strings) + "\n";
  // u32 words around each string (id before name)
  for (const [off, s] of strings) {
    if (off < 4) continue;
    out += "  at " + off + " name=" + JSON.stringify(s) + " prev u32=0x" + buf.readUInt32LE(off - 4).toString(16) + "\n";
  }
  // hex dump of first 0x120 bytes
  for (let o = 0; o < Math.min(buf.length, 0x160); o += 16) out += o.toString(16).padStart(4, "0") + " " + buf.subarray(o, o + 16).toString("hex") + "\n";
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/sgcbin-dump.txt", out, "utf8");
console.log(out.split("\n").slice(0, 60).join("\n"));
