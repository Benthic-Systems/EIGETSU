// 07a: small metadata files in the install.
"use strict";
const fs = require("fs");
const ROOT = "<GAME_INSTALL>";
for (const f of ["/.fatesraa-install.json", "/b6e28c40/root.rdb", "/b6e28c40/root.rdx", "/b6e28c40/system.rdx", "/FateSRAA.ini", "/steam_appid.txt"]) {
  const p = ROOT + f;
  if (!fs.existsSync(p)) { console.log(f, "missing"); continue; }
  const b = fs.readFileSync(p);
  console.log("==", f, b.length);
  if (f.endsWith(".json") || f.endsWith(".ini") || f.endsWith(".txt")) console.log(b.toString("utf8").slice(0, 1200));
  else {
    console.log(b.subarray(0, 64).toString("hex"));
    const runs = (b.toString("latin1").match(/[\x20-\x7e]{5,}/g) || []);
    console.log("ascii runs:", JSON.stringify(runs.slice(0, 25)));
  }
}
