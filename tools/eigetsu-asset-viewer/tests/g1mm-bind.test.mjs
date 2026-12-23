// SPDX-License-Identifier: GPL-3.0-only
// G1MM (MM1G) inverse-bind matrices: the palette entry's first u32 indexes the
// stored matrices, ordinary meshes use them, cloth-solver meshes keep the
// derived inverse bind, and the stored matrices agree with inverse(world bind)
// under the stored (raw) quaternion convention.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseG1M } from "../src/formats.js";
import { computeWorlds, multiply, inverseBindFor, IDENTITY } from "../src/skeleton.js";
import { ModelViewport } from "../src/renderer.js";
import { g1m } from "./fixtures.mjs";

const CORPUS = process.env.EIGETSU_G1MM_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";

test("G1M reads the G1MM inverse-bind chunk", () => {
  const matrix = [2, 0.5, 0.5, 0, 0.5, 2, 0.5, 0, 0.5, 0.5, 2, 0, 1, 2, 3, 1];
  const parsed = parseG1M(g1m({ g1mm: [matrix] }));
  assert.equal(parsed.inverseBinds.version, "0200");
  assert.equal(parsed.inverseBinds.count, 1);
  assert.deepEqual([...parsed.inverseBinds.matrices[0]], matrix.map(Math.fround));
});

test("inverse bind selection: ordinary meshes use G1MM, cloth keeps the derived bind", () => {
  const derived = [Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)];
  const stored = [Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1)];
  const entry = { mappingId: 0, joint: 0 };
  assert.equal(inverseBindFor(entry, 0, derived, stored), stored[0]);
  assert.equal(inverseBindFor(entry, 1, derived, stored), derived[0], "cloth palettes keep the derived bind");
  assert.equal(inverseBindFor({ mappingId: 9, joint: 0 }, 0, derived, stored), derived[0], "missing stored matrix falls back");
  assert.equal(inverseBindFor({ mappingId: 0, joint: 9 }, 1, derived, stored), null);
});

test("renderer uses stored inverse binds for ordinary meshes and the derived bind for cloth", () => {
  const view = Object.create(ModelViewport.prototype);
  view.request = () => {};
  const joints = [{ scale: [1, 1, 1], parent: -1, rotation: [0, 0, 0, 1], translation: [0, 0, 0], w: 0 }];
  const stored = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1);
  view.setSkeleton({ joints, mapping: Uint16Array.of(0) }, [[{ mappingId: 0, joint: 0 }]], [stored]);
  assert.equal(view.skinMatrixFor({ paletteIndex: 0, meshType: 0 })[12], 5);
  assert.equal(view.skinMatrixFor({ paletteIndex: 0, meshType: 1 })[12], 0, "cloth is not poisoned by the ordinary cache entry");
  view.setSkeleton({ joints, mapping: Uint16Array.of(0) }, [[{ mappingId: 0, joint: 0 }]]);
  assert.equal(view.skinMatrixFor({ paletteIndex: 0, meshType: 0 })[12], 0, "a model without G1MM keeps the derived bind");
});

// The assignment's regression: inverse(computeWorlds(joint)) equals
// G1MM[mappingId] within 1e-4 for every F006 palette entry (146/146).
// NOTE: on origin/main before this PR the same comparison already passes when
// G1MM is read directly from the chunk (the raw quaternion convention landed in
// b56c29a); it fails only because main does not expose inverseBinds.
test("G1MM equals inverse(world bind) for F006's 146 palette entries",
  { skip: !existsSync(path.join(CORPUS, "b6e28c40\\0xaf7c2e8a\\00000006a720_8fa9f676.g1m")) ? "extraction not present" : false,
    timeout: 600000 }, () => {
  const model = parseG1M(readFileSync(path.join(CORPUS, "b6e28c40\\0xaf7c2e8a\\00000006a720_8fa9f676.g1m")));
  const worlds = computeWorlds(model.skeleton.joints);
  let entries = 0, matched = 0;
  for (const palette of model.palettes) for (const entry of palette) {
    const stored = model.inverseBinds.matrices[entry.mappingId];
    assert.ok(stored, "palette entry indexes a stored matrix");
    entries++;
    const product = multiply(worlds[entry.joint], stored);
    const error = Math.max(...product.map((value, k) => Math.abs(value - IDENTITY[k])));
    if (error < 1e-4) matched++;
  }
  assert.equal(entries, 146);
  assert.equal(matched, 146);
});
