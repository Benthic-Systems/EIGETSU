// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1M} from "../src/formats.js";
import {exportGLTF} from "../src/export-gltf.js";
import {exportDAE} from "../src/export-dae.js";
import {g1m} from "./fixtures.mjs";

for (const [label, options] of [
  ["missing skeleton", {skeleton: 0, palettes: 1}],
  ["missing palette", {skeleton: 1, palettes: 0}],
  ["invalid blend index", {skeleton: 1, palettes: 1, jointValue: 1}]
]) {
  test(`unverified skin with ${label} exports as static geometry`, () => {
    const parsed = parseG1M(g1m({...options, blend: true}));
    assert.equal(parsed.submeshes.length, 1);
    assert.equal(parsed.submeshes[0].skin, null);
    assert.ok(parsed.warnings.some(w => w.includes("unverified blend indices or an unavailable palette")));
    const gltf = exportGLTF(parsed);
    const primitive = gltf.meshes[0].primitives[0];
    assert.equal(primitive.attributes.JOINTS_0, undefined);
    assert.equal(primitive.attributes.WEIGHTS_0, undefined);
    assert.ok(gltf.nodes.every(node => node.skin === undefined));
    const dae = exportDAE(parsed);
    assert.match(dae, /<instance_geometry /);
    assert.doesNotMatch(dae, /<instance_controller /);
  });
}

test("verified skin remains skinned in both exports", () => {
  const parsed = parseG1M(g1m({skeleton: 1, palettes: 1, blend: true}));
  assert.ok(parsed.submeshes[0].skin?.joints);
  assert.ok(exportGLTF(parsed).meshes[0].primitives[0].attributes.JOINTS_0 !== undefined);
  assert.match(exportDAE(parsed), /<instance_controller /);
});

// Set the packed joint bytes in the fixture's second vertex buffer.
function setBlendBytes(bytes, values) {
  const geometry = bytes.indexOf("GM1G"), count = bytes.readUInt32LE(geometry + 44);
  let section = geometry + 48;
  for (let i = 0; i < count; i++) {
    const type = bytes.readUInt32LE(section), size = bytes.readUInt32LE(section + 4);
    if (type === 0x10004) {
      const first = section + 12, stride = bytes.readUInt32LE(first + 4);
      const vertices = bytes.readUInt32LE(first + 8);
      const joints = first + 16 + stride * vertices + 16;
      for (let vertex = 0; vertex < vertices; vertex++)
        for (let slot = 0; slot < 4; slot++) bytes[joints + vertex * 4 + slot] = values[slot];
      return;
    }
    section += size;
  }
  assert.fail("Missing fixture vertex buffers");
}

test("unused invalid blend indices do not disable skinning or reach the GPU", () => {
  const bytes = g1m({skeleton: 2, palettes: [[0, 1]], blend: true, weightValues: [0, 1, 0, 0]});
  setBlendBytes(bytes, [255, 3, 255, 255]);
  const parsed = parseG1M(bytes), skin = parsed.submeshes[0].skin;
  assert.ok(skin);
  assert.ok([...skin.joints].every(index => index === 3), "Unused slots refer to a verified palette entry");
  assert.equal(parsed.warnings.length, 0);
  const gltf = exportGLTF(parsed);
  assert.notEqual(gltf.meshes[0].primitives[0].attributes.JOINTS_0, undefined);
  assert.match(exportDAE(parsed), /<v>1 0 /);
});

test("a nonzero influence with an invalid blend index still disables skinning", () => {
  const bytes = g1m({skeleton: 1, palettes: 1, blend: true});
  setBlendBytes(bytes, [255, 0, 0, 0]);
  const parsed = parseG1M(bytes);
  assert.equal(parsed.submeshes[0].skin, null);
  assert.ok(parsed.warnings.some(w => w.includes("unverified blend indices")));
  assert.doesNotThrow(() => exportGLTF(parsed));
  assert.doesNotThrow(() => exportDAE(parsed));
});
