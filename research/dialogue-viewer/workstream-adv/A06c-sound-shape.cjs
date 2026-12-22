"use strict";
const fs = require("fs");
const j = JSON.parse(fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-links.json", "utf8"));
for (const g of j.groups) {
  const keys = Object.keys(g);
  console.log(JSON.stringify(Object.fromEntries(keys.map(k => [k, typeof g[k] === "object" ? (Array.isArray(g[k]) ? "array[" + g[k].length + "]" : "object") : g[k]]))));
}
