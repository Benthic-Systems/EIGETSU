// 07b: names in root.rdb.
"use strict";
const fs = require("fs");
const b = fs.readFileSync("<GAME_INSTALL>/b6e28c40/root.rdb");
const s = b.toString("latin1");
const runs = s.match(/[\x20-\x7e]{3,}/g) || [];
console.log("runs:", runs.length);
const hist = new Map();
for (const r of runs) hist.set(r, (hist.get(r) || 0) + 1);
const sorted = [...hist.entries()].sort((a,b)=>b[1]-a[1]);
console.log("top runs:", JSON.stringify(sorted.slice(0, 30)));
const interesting = sorted.filter(([r]) => /event|talk|text|script|movie|movie|bgm|voice|se_|sound|chapter|story|adv|drama|ui|message|font|scene/i.test(r));
console.log("interesting:", JSON.stringify(interesting.slice(0, 80)));
// find long path-like strings
const paths = runs.filter(r => r.includes("/") && r.length > 4);
console.log("path-like runs:", paths.length, JSON.stringify(paths.slice(0, 60)));
