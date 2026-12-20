// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readdir} from "node:fs/promises";
import {modules, excluded, viewerFiles, viewerTests, previewTypes, browserAssets} from "../tools/modules.mjs";

const source = new URL("../src/", import.meta.url);
const tests = new URL("./", import.meta.url);

test("every viewer source file is registered or explicitly excluded", async () => {
  const entries = (await readdir(source)).sort();
  const registered = new Map(modules.map(module => [module.file, module]));
  const excludedFiles = new Map(excluded.map(entry => [entry.file, entry.reason]));
  for (const name of entries) {
    const reason = excludedFiles.get(name);
    assert.ok(registered.has(name) || reason,
      "Register src/" + name + " in tools/modules.mjs or exclude it with a reason");
    assert.ok(!(registered.has(name) && reason), "src/" + name + " is both registered and excluded");
  }
  for (const name of registered.keys()) assert.ok(entries.includes(name), "Registered src/" + name + " does not exist");
  for (const name of excludedFiles.keys()) {
    assert.ok(entries.includes(name), "Excluded src/" + name + " does not exist");
    assert.ok(excludedFiles.get(name), "Exclusion src/" + name + " needs a reason");
  }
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
