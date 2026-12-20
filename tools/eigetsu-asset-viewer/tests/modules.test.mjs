// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readdir} from "node:fs/promises";
import {modules, excluded, viewerFiles, viewerTests, previewTypes, browserAssets} from "../tools/modules.mjs";

const source = new URL("../src/", import.meta.url);
const tests = new URL("./", import.meta.url);

function assertSourceCoverage(entries, registrations, exclusions) {
  const registered = new Map(registrations.map(module => [module.file, module]));
  const excludedFiles = new Map(exclusions.map(entry => [entry.file, entry.reason]));
  assert.equal(registered.size, registrations.length, "Duplicate registered file");
  assert.equal(excludedFiles.size, exclusions.length, "Duplicate excluded file");
  for (const name of entries) {
    const reason = excludedFiles.get(name);
    assert.ok(registered.has(name) || reason,
      "Register src/" + name + " in tools/modules.mjs or exclude it with a reason");
    assert.ok(!(registered.has(name) && reason), "src/" + name + " is both registered and excluded");
  }
  for (const name of registered.keys()) assert.ok(entries.includes(name), "Registered src/" + name + " does not exist");
  for (const name of excludedFiles.keys()) {
    assert.ok(entries.includes(name), "Excluded src/" + name + " does not exist");
    const reason=excludedFiles.get(name);
    assert.ok(typeof reason==="string" && reason.trim(), "Exclusion src/" + name + " needs a reason");
    assert.ok(!registered.has(name), "src/" + name + " is both registered and excluded");
  }
}

test("every viewer source file is registered or explicitly excluded", async () => {
  assertSourceCoverage(await readdir(source), modules, excluded);
});

test("exclusions require reasons and cannot overlap registrations", () => {
  const entries=["a.js","b.js"], registered=[{file:"a.js"}];
  assert.doesNotThrow(()=>assertSourceCoverage(entries,registered,[{file:"b.js",reason:"Build-only"}]));
  for(const reason of [undefined,"","   "])
    assert.throws(()=>assertSourceCoverage(entries,registered,[{file:"b.js",reason}]));
  assert.throws(()=>assertSourceCoverage(entries,registered,[{file:"a.js",reason:"Overlap"},{file:"b.js",reason:"Build-only"}]));
  assert.throws(()=>assertSourceCoverage(entries,registered,[{file:"b.js",reason:"One"},{file:"b.js",reason:"Two"}]));
});

test("every test file is shipped by the source archive", async () => {
  const entries = (await readdir(tests)).filter(name => name.endsWith(".mjs")).sort();
  assert.deepEqual([...viewerTests].sort(), entries);
  for (const name of viewerTests) assert.ok(entries.includes(name), "Registry test " + name + " does not exist");
});

test("derived lists agree with the registry", () => {
  assert.deepEqual(viewerFiles, modules.map(module => module.file));
  assert.equal(new Set(viewerFiles).size, viewerFiles.length, "Duplicate viewer module");
  for (const {file, mime, browser} of modules) {
    assert.equal(previewTypes.get(file), mime, "Preview MIME for " + file);
    assert.equal(browserAssets.has(file), browser === true, "Browser harness asset for " + file);
  }
});
