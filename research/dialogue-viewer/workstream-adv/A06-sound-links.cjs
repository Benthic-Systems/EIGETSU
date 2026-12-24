// A06: inspect Workstream D sound link outputs for ADV rows (read-only reuse).
"use strict";
const fs = require("fs");
const j = JSON.parse(fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-links.json", "utf8"));
console.log("type:", Array.isArray(j) ? "array " + j.length : "object keys " + JSON.stringify(Object.keys(j).slice(0, 12)));
const first = Array.isArray(j) ? j[0] : j[Object.keys(j)[0]];
console.log("sample:", JSON.stringify(first).slice(0, 500));
