// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, writeFile, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {assembleInventoryCatalog} from "../src/catalog-inventory.js";
import {buildCatalog} from "../tools/build-catalog.mjs";
import {parseCatalog} from "../src/catalog.js";

const entry = bytes => ({file_id:"12345678", type_id:"12345678", sha256:"a".repeat(64), bytes, offset:0, source:"a.fdata", output:"a.g1m"});
const archive = {source:"a.fdata", bytes:100, sha256:"b".repeat(64)};
const lines = (...values) => values.map(v=>JSON.stringify(v)).join("\n")+"\n";

test("both import paths reject unsafe aggregate byte totals", async () => {
  const entriesText = lines(entry(Number.MAX_SAFE_INTEGER), entry(1));
  assert.throws(()=>assembleInventoryCatalog({entriesText}), /safe integer limit/);
  const dir = await mkdtemp(path.join(tmpdir(), "eigetsu-limits-"));
  try {
    const entriesPath=path.join(dir,"entries"), archivesPath=path.join(dir,"archives"), outPath=path.join(dir,"out");
    await writeFile(entriesPath, entriesText);
    await writeFile(archivesPath, lines(archive));
    await assert.rejects(buildCatalog({entriesPath,archivesPath,outPath}), /safe integer limit/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test("offline conversion accepts UTF-8 BOMs just like browser imports", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "eigetsu-bom-"));
  try {
    const entriesPath=path.join(dir,"entries"), archivesPath=path.join(dir,"archives"), outPath=path.join(dir,"out");
    const entriesText="\uFEFF"+lines(entry(12)), archivesText="\uFEFF"+lines(archive);
    await writeFile(entriesPath, entriesText);
    await writeFile(archivesPath, archivesText);
    await buildCatalog({entriesPath,archivesPath,outPath});
    assert.deepEqual(parseCatalog(await readFile(outPath,"utf8")).entries, assembleInventoryCatalog({entriesText,archivesText}).entries);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
