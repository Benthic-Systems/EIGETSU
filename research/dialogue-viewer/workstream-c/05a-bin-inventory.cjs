// 05a: inventory of ARCH containers in the install (read-only).
"use strict";
const fs = require("fs");
const path = require("path");
const arch = require("<DIALOGUE_VIEWER>/arch-core.js");
const ROOT = "<GAME_INSTALL>";
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
}
const files = []; walk(ROOT, files);
const bins = files.filter(f => f.toLowerCase().endsWith(".bin"));
const out = [];
for (const f of bins) {
  const size = fs.statSync(f).size;
  let info = { file: path.relative(ROOT, f), size, arch: false };
  try {
    const fd = fs.openSync(f, "r");
    const head = Buffer.alloc(32);
    fs.readSync(fd, head, 0, 32, 0);
    if (head.toString("latin1", 0, 4) === "ARCH") {
      info.arch = true;
      info.entries = head.readUInt32LE(0x14);
      info.indexOffset = head.readUInt32LE(0x18);
      info.headerOk = info.indexOffset + info.entries * 32 === size;
    }
    fs.closeSync(fd);
  } catch (e) { info.error = String(e.message || e); }
  out.push(info);
}
const parsable = out.filter(o => o.arch);
console.log(".bin files:", out.length, "ARCH magic:", parsable.length, "index-consistent:", parsable.filter(o => o.headerOk).length);
console.log("total .bin bytes:", out.reduce((s,o)=>s+o.size,0));
for (const o of parsable.slice(0, 60)) console.log(" ", o.file, o.size, "entries", o.entries, o.headerOk ? "ok" : "BAD");
fs.writeFileSync("05a-bin-inventory.json", JSON.stringify(out, null, 1));
console.log("wrote 05a-bin-inventory.json");
