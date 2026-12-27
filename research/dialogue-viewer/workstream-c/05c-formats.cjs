// 05c: inspect non-ARCH resource formats.
"use strict";
const fs = require("fs");
const ROOT = "<GAME_INSTALL>";
function hex(file, n) {
  const fd = fs.openSync(file, "r"); const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, 0); fs.closeSync(fd);
  return b.toString("hex").replace(/(.{32})/g, "$1\n");
}
function asciiRuns(buf, min) {
  const s = buf.toString("latin1"); const m = s.match(new RegExp("[\x20-\x7e]{" + min + ",}", "g")) || []; return m;
}
const fdata = fs.readdirSync(ROOT + "/b6e28c40").filter(f => f.endsWith(".fdata"))[0];
console.log("== .fdata", fdata);
console.log(hex(ROOT + "/b6e28c40/" + fdata, 128));
const fd0 = fs.readFileSync(ROOT + "/b6e28c40/" + fdata);
console.log("ascii runs (min 6):", JSON.stringify(asciiRuns(fd0.subarray(0, 65536), 6).slice(0, 20)));
console.log("size:", fd0.length);
const file = fs.readdirSync(ROOT + "/b6e28c40/data").filter(f => f.endsWith(".file"))[0];
console.log("== .file", file);
console.log(hex(ROOT + "/b6e28c40/data/" + file, 128));
const fb = fs.readFileSync(ROOT + "/b6e28c40/data/" + file);
console.log("ascii runs:", JSON.stringify(asciiRuns(fb.subarray(0, 65536), 6).slice(0, 20)), "size:", fb.length);
const bin = fs.readdirSync(ROOT + "/ebc8c781").filter(f => f.endsWith(".bin") && f !== "170b1e1e.bin")[0];
console.log("== .bin", bin);
console.log(hex(ROOT + "/ebc8c781/" + bin, 128));
const bb = fs.readFileSync(ROOT + "/ebc8c781/" + bin);
console.log("ascii runs:", JSON.stringify(asciiRuns(bb.subarray(0, 65536), 6).slice(0, 20)), "size:", bb.length);
