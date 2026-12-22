// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {INPUT_STREAM_MAP, planInputLayout} from "../src/input-layout.js";

const attribute = (name, index = 0, {register = 0, mask = "xyzw", usedMask = mask, componentType = 3} = {}) => ({
  name: "a_" + name.toLowerCase() + index, location: register,
  semantic: name.toUpperCase(), index, register, mask, usedMask, componentType
});
const mesh = (overrides = {}) => ({
  positions: new Float32Array(12), normals: new Float32Array(12),
  uvs: new Float32Array(8), hasUV: true, skin: null, ...overrides
});
const skinned = mesh({skin: {weights: new Float32Array(16), joints: new Uint8Array(16)}});

test("the stream table is the verified G1M attribute set", () => {
  assert.deepEqual(Object.keys(INPUT_STREAM_MAP).sort(),
    ["BLENDINDICES0", "BLENDWEIGHT0", "NORMAL0", "POSITION0", "TEXCOORD0"]);
});

test("POSITION0 binds the 3-float position stream and w takes the documented default", () => {
  const plan = planInputLayout([attribute("POSITION", 0, {mask: "xyzw", usedMask: "xw"})], mesh());
  assert.equal(plan.unmapped.length, 0);
  const [binding] = plan.bindings;
  assert.equal(binding.stream, "positions");
  assert.equal(binding.size, 3, "the G1M position is 3 floats");
  assert.equal(binding.glType, "FLOAT");
  assert.equal(binding.integer, false);
  assert.equal(binding.defaults, "w", "the read w component comes from the IA default (1)");
});

test("NORMAL0 and TEXCOORD0 bind the normal and UV streams", () => {
  const plan = planInputLayout([attribute("NORMAL"), attribute("TEXCOORD")], mesh());
  assert.deepEqual(plan.unmapped, []);
  assert.deepEqual(plan.bindings.map(b => [b.stream, b.size]), [["normals", 3], ["uvs", 2]]);
  assert.equal(plan.bindings[1].defaults, "zw", "a 2-component UV leaves z = 0 and w = 1");
});

test("BLENDWEIGHT0/BLENDINDICES0 bind the skin streams", () => {
  const plan = planInputLayout([
    attribute("BLENDWEIGHT", 0, {mask: "xyzw"}),
    attribute("BLENDINDICES", 0, {mask: "xyzw", componentType: 1})
  ], skinned);
  assert.deepEqual(plan.unmapped, []);
  const [weights, joints] = plan.bindings;
  assert.equal(weights.stream, "weights");
  assert.equal(weights.glType, "FLOAT");
  assert.equal(joints.stream, "joints");
  assert.equal(joints.glType, "UNSIGNED_BYTE");
  assert.equal(joints.integer, true, "a uint input needs vertexAttribIPointer");
});

test("a float BLENDINDICES input reads the ubyte joints through the float pointer", () => {
  const plan = planInputLayout([attribute("BLENDINDICES", 0, {componentType: 3})], skinned);
  assert.equal(plan.bindings[0].integer, false);
  assert.equal(plan.bindings[0].glType, "UNSIGNED_BYTE");
});

test("skin inputs over an unskinned mesh are unmapped", () => {
  const plan = planInputLayout([attribute("BLENDWEIGHT"), attribute("BLENDINDICES", 0, {componentType: 1})], mesh());
  assert.equal(plan.bindings.length, 0);
  assert.deepEqual(plan.unmapped.map(u => u.semantic + u.index), ["BLENDWEIGHT0", "BLENDINDICES0"]);
  assert.match(plan.unmapped[0].reason, /no blend streams/);
});

test("COLOR, extra TEXCOORD sets and system values have no G1M stream", () => {
  const plan = planInputLayout([
    attribute("COLOR", 0), attribute("COLOR", 1), attribute("TEXCOORD", 1),
    attribute("SV_VERTEXID", 0, {componentType: 1})
  ], mesh());
  assert.equal(plan.bindings.length, 0);
  assert.deepEqual(plan.unmapped.map(u => u.semantic + u.index),
    ["COLOR0", "COLOR1", "TEXCOORD1", "SV_VERTEXID0"]);
  assert.match(plan.unmapped[3].reason, /system value/);
});

test("an integer input cannot read the float weight stream", () => {
  const plan = planInputLayout([attribute("BLENDWEIGHT", 0, {componentType: 1})], skinned);
  assert.equal(plan.bindings.length, 0);
  assert.match(plan.unmapped[0].reason, /integer shader input over float mesh data/);
});

test("attributes the linked program does not use are skipped, not failures", () => {
  const attributes = [attribute("POSITION"), attribute("COLOR", 0)];
  const plan = planInputLayout(attributes, mesh(), {active: new Set(["a_position0"])});
  assert.deepEqual(plan.skipped.map(s => s.attribute), ["a_color0"]);
  assert.deepEqual(plan.unmapped, []);
  assert.equal(plan.bindings.length, 1);
});

test("duplicate semantics and malformed inputs throw", () => {
  assert.throws(() => planInputLayout([attribute("POSITION"), attribute("POSITION")], mesh()), /duplicate vertex input semantic/);
  assert.throws(() => planInputLayout(null, mesh()), /attribute metadata/);
  assert.throws(() => planInputLayout([attribute("POSITION")], {}), /decoded G1M submesh/);
  assert.throws(() => planInputLayout([{...attribute("POSITION"), location: -1}], mesh()), /no valid attribute location/);
});
