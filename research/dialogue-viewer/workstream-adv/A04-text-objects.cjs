// A04: can the object DB text objects join to ADV identifiers?
"use strict";
const fs = require("fs");
const path = "<RESEARCH_ROOT>/workstream-d/text-objects.json";
const j = JSON.parse(fs.readFileSync(path, "utf8"));
console.log("type:", Array.isArray(j) ? "array" : typeof j, "keys:", Array.isArray(j) ? j.length : Object.keys(j));
const sample = Array.isArray(j) ? j[0] : (j.objects ? j.objects[0] : j[Object.keys(j)[0]]);
console.log("sample entry:", JSON.stringify(sample).slice(0, 600));
