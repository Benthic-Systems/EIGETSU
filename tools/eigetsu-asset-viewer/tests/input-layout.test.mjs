// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {INPUT_STREAM_MAP, planInputLayout, wasmInputAttributes} from "../src/input-layout.js";

const attribute = (name, index = 0, {register = 0, mask = "xyzw", usedMask = mask, componentType = 3} = {}) => ({
  name: "a_" + name.toLowerCase() + index, location: register,
  semantic: name.toUpperCase(), index, register, mask, usedMask, componentType
});
const mesh = (overrides = {}) => ({
  positions: new Float32Array(12), normals: new Float32Array(12),
  uvs: new Float32Array(8), hasUV: true,
  tangents: new Float32Array(16), hasTangent: true,
  uvs1: new Float32Array(8), hasUV1: true, skin: null, ...overrides
});
const skinned = mesh({skin: {weights: new Float32Array(16), joints: new Uint8Array(16)}});

test("the stream table is the verified G1M attribute set", () => {
  assert.deepEqual(Object.keys(INPUT_STREAM_MAP).sort(),
    ["BLENDINDICES0", "BLENDWEIGHT0", "NORMAL0", "POSITION0", "TANGENT0", "TEXCOORD0", "TEXCOORD1"]);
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

test("TANGENT0 binds the 4-component tangent frame and TEXCOORD1 the second UV", () => {
  const plan = planInputLayout([
    attribute("TANGENT"),
    attribute("TEXCOORD", 1)
  ], mesh());
  assert.deepEqual(plan.unmapped, []);
  assert.deepEqual(plan.bindings.map(b => [b.stream, b.size, b.glType]),
    [["tangents", 4, "FLOAT"], ["uvs1", 2, "FLOAT"]]);
  assert.equal(plan.bindings[0].defaults, "", "a vec4 tangent reads all four frame components");
  assert.equal(plan.bindings[1].defaults, "zw", "a 2-component UV leaves z = 0 and w = 1");
});

test("TANGENT0/TEXCOORD1 over a submesh without those streams are unmapped", () => {
  const plan = planInputLayout([attribute("TANGENT"), attribute("TEXCOORD", 1)],
    mesh({hasTangent: false, hasUV1: false}));
  assert.equal(plan.bindings.length, 0);
  assert.deepEqual(plan.unmapped.map(u => u.semantic + u.index), ["TANGENT0", "TEXCOORD1"]);
  assert.match(plan.unmapped[0].reason, /no tangents stream/);
  assert.match(plan.unmapped[1].reason, /no uvs1 stream/);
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

test("COLOR, TEXCOORD2+ and system values have no G1M stream", () => {
  const plan = planInputLayout([
    attribute("COLOR", 0), attribute("COLOR", 1), attribute("COLOR", 2), attribute("COLOR", 3),
    attribute("TEXCOORD", 2), attribute("TEXCOORD", 3),
    attribute("SV_VERTEXID", 0, {componentType: 1})
  ], mesh());
  assert.equal(plan.bindings.length, 0);
  assert.deepEqual(plan.unmapped.map(u => u.semantic + u.index),
    ["COLOR0", "COLOR1", "COLOR2", "COLOR3", "TEXCOORD2", "TEXCOORD3", "SV_VERTEXID0"]);
  assert.match(plan.unmapped[6].reason, /system value/);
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

test("WASM reflection inputs merge with the DXBC signature by location order", () => {
  const inputs = [
    {name: "", glslName: "a_1", type: "vec4", location: 1, builtin: null},
    {name: "", glslName: "a_0", type: "vec4", location: 0, builtin: null}
  ];
  const elements = [
    {name: "POSITION", index: 0, register: 0, mask: "xyzw", usedMask: "xyzw"},
    {name: "TEXCOORD", index: 0, register: 1, mask: "xy", usedMask: "xyw"}
  ];
  const attributes = wasmInputAttributes(inputs, elements);
  assert.deepEqual(attributes.map(a => [a.name, a.location, a.semantic, a.index]),
    [["a_0", 0, "POSITION", 0], ["a_1", 1, "TEXCOORD", 0]]);
  assert.deepEqual(attributes.map(a => a.componentType), [3, 3], "float types stay float");
  assert.equal(attributes[1].mask, "xy");
  assert.equal(attributes[1].usedMask, "xyw");
  const plan = planInputLayout(attributes, mesh());
  assert.deepEqual(plan.unmapped, []);
  assert.deepEqual(plan.bindings.map(b => b.stream), ["positions", "uvs"]);
});

test("WASM reflection base types decide the integer binding, builtins are ignored", () => {
  const inputs = [
    {glslName: "a_0", type: "vec4", location: 0, builtin: null},
    {glslName: "a_1", type: "uvec4", location: 1, builtin: null},
    {glslName: "", type: "vec4", location: null, builtin: 0}
  ];
  const attributes = wasmInputAttributes(inputs, [
    {name: "POSITION", index: 0, register: 0, mask: "xyzw", usedMask: "xyzw"},
    {name: "BLENDINDICES", index: 0, register: 1, mask: "xyzw", usedMask: "xyzw"}
  ]);
  assert.equal(attributes[1].componentType, 1, "uvec4 is an unsigned integer input");
  assert.equal(planInputLayout(attributes, skinned).bindings[1].integer, true);
});

test("WASM reflection pairing refuses a count mismatch instead of guessing", () => {
  const inputs = [{glslName: "a_0", type: "vec4", location: 0, builtin: null}];
  assert.throws(() => wasmInputAttributes(inputs, []), /cannot pair them by location order/);
  assert.throws(() => wasmInputAttributes(inputs, [
    {name: "POSITION"}, {name: "TEXCOORD"}
  ]), /1 active vertex input but the DXBC signature declares 2/);
  assert.throws(() => wasmInputAttributes([{glslName: "a_0", type: "mat4", location: 0, builtin: null}],
    [{name: "POSITION"}]), /unsupported reflected input type/);
  assert.throws(() => wasmInputAttributes(null, []), /reflection inputs/);
});


// ---------------------------------------------------------------------------
// Tangent support (sem 6 -> TANGENT0) regression tests.
// Handedness is carried by the w component of the 4-float tangent frame and
// must survive binding unmodified (no normalization, no default substitution).
// ---------------------------------------------------------------------------

test("TANGENT0 preserves the tangent handedness through the w component", () => {
  const plan = planInputLayout([attribute("TANGENT")], mesh());
  assert.equal(plan.unmapped.length, 0);
  const [binding] = plan.bindings;
  assert.equal(binding.stream, "tangents");
  assert.equal(binding.size, 4, "the full tangent frame (xyz + w handedness) is bound");
  assert.equal(binding.glType, "FLOAT");
  assert.equal(binding.normalized, false, "tangents are not normalized on upload");
  assert.equal(binding.defaults, "", "w handedness comes from the stream, never the IA default (1)");
});

test("TANGENT0 passes all four components through untransformed", () => {
  const plan = planInputLayout([attribute("TANGENT", 0, {mask: "xyzw", usedMask: "xyzw"})], mesh());
  const [binding] = plan.bindings;
  assert.equal(binding.size, 4);
  assert.equal(binding.defaults, "");
});

test("TANGENT0 and NORMAL0 bind together for normal mapping", () => {
  const plan = planInputLayout([attribute("NORMAL"), attribute("TANGENT")], mesh());
  assert.deepEqual(plan.unmapped, []);
  assert.deepEqual(plan.bindings.map(b => [b.stream, b.size]),
    [["normals", 3], ["tangents", 4]]);
});

test("missing tangent data is a contract error (no silent default)", () => {
  const plan = planInputLayout([attribute("TANGENT")], mesh({hasTangent: false, tangents: null}));
  assert.equal(plan.bindings.length, 0);
  assert.equal(plan.unmapped.length, 1);
  assert.equal(plan.unmapped[0].semantic + plan.unmapped[0].index, "TANGENT0");
  assert.match(plan.unmapped[0].reason, /no tangents stream/);
});

test("TANGENT0 on an unskinned mesh with normals present still binds", () => {
  const plan = planInputLayout([attribute("POSITION"), attribute("NORMAL"), attribute("TEXCOORD"), attribute("TANGENT")],
    mesh({skin: null}));
  assert.deepEqual(plan.unmapped, []);
  assert.ok(plan.bindings.some(b => b.stream === "tangents" && b.size === 4));
});
