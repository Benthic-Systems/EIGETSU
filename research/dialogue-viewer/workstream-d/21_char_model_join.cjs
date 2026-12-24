// 21_char_model_join.cjs - do CharacterModelNameHash values equal G1M fileIds in the catalog?
const fs = require("fs");
const cat = fs.readFileSync("<TEMP_WORKSPACE>/fsr-catalog-unique.jsonl", "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
const fileIds = new Set(); const byExt = new Map();
for (const e of cat) { for (const id of e.fileIds || []) fileIds.add(parseInt(id, 16) >>> 0); const k = e.ext; byExt.set(k, (byExt.get(k) || 0) + 1); }
// values from the earlier watch dump
const watch = JSON.parse(fs.readFileSync("<RESEARCH_ROOT>/workstream-d/kidsobjdb-watch.json", "utf8"));
const vals = [...new Set(watch["0x68a6f779"].map(x => x.value))];
const hits = vals.filter(v => fileIds.has(v >>> 0));
// full 602 list needs a targeted walk; the watch stored only 40. Report the sample.
console.log(JSON.stringify({ catalogFileIds: fileIds.size, sampleCharacterModelHashes: vals.length, hits, extCounts: [...byExt.entries()].sort((a,b)=>b[1]-a[1]).slice(0,10) }));
