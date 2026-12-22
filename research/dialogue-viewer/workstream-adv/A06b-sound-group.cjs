// A06b: ADV group sound links from Workstream D data.
"use strict";
const fs = require("fs");
const j = JSON.parse(fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-links.json", "utf8"));
console.log("groups type:", Array.isArray(j.groups) ? "array " + j.groups.length : typeof j.groups);
const g = Array.isArray(j.groups) ? j.groups.find(x => x.group === 19436 || x.entry === 19436 || JSON.stringify(x).includes("19436")) : j.groups["19436"];
console.log("ADV group entry:", JSON.stringify(g).slice(0, 1200));
if (Array.isArray(j.groups)) console.log("first group entry:", JSON.stringify(j.groups[0]).slice(0, 500));
