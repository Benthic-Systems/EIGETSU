// 10a: try to name the constant hash 0x15f4d409 seen next to ID records in .file resources.
"use strict";
const { arch } = require("./lib.cjs");
const target = 0x15f4d409;
const words = ["data","text","script","event","scene","talk","message","font","ui","sound","voice","movie","bgm","se","adv","strategy","strategyg","scv","siv","tev","bt","ch","sp","nr","mv","file","table","index","key","id","name","list","item","quest","story","main","sub","chapter","stage","level","map","area","title","menu","save","load","game","player","enemy","npc","flag","param","config","setting","system","common","master","localize","local","japanese","english","korean","chinese","zh","ja","en","ko","tw","cn","ps","pc","win","x64","idrk","pdrk","ktsr","tssr","rdb","rdx","fdata","bin","arch","asset","resource","pak","pack","entry","record","row","line","dialog","dialogue"];
const found = [];
for (const w of words) { const h = arch.ktHash(w); if (h === target) found.push(w); }
console.log("exact single-word matches:", JSON.stringify(found));
// also try with common suffixes/prefixes
const exts = ["", "_", "0000", "001", "00", "_00", "data", "/", ".bin", ".file", ".fdata"];
let hits = [];
for (const w of words) for (const e of exts) for (const s of [w + e, e + w]) { if (s && arch.ktHash(s) === target) hits.push(s); }
console.log("with affixes:", JSON.stringify(hits.slice(0, 20)));
