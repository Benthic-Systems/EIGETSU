// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {
  TRIANGLES, TRIANGLE_STRIP, TRIANGLE_FAN,
  glslUsesFlat, varyingsUseFlat, expandTriangles, rotateLeading, provokingTriangles
} from "../src/provoking.js";

// The oriented edge set of a triangle is unchanged by a cyclic rotation, so
// this is exactly "same triangle and winding, different starting vertex".
const edges = triangle => [0, 1, 2].map(i => triangle[i] + ">" + triangle[(i + 1) % 3]);
const assertSameWinding = (before, after) => {
  for (let i = 0; i < before.length; i += 3) {
    assert.deepEqual(edges(after.slice(i, i + 3)).sort(), edges(before.slice(i, i + 3)).sort(),
      "triangle at " + i + " must keep its winding");
  }
};

test("glslUsesFlat detects flat in/out declarations only", () => {
  assert.equal(glslUsesFlat("flat out vec4 vColor;"), true);
  assert.equal(glslUsesFlat("#version 300 es", "flat in uvec4 vId;"), true);
  assert.equal(glslUsesFlat("flat highp out vec4 v;"), true);
  assert.equal(glslUsesFlat("in vec3 vNormal; out vec2 vUV;"), false);
  assert.equal(glslUsesFlat("// flat out vec4 commented;"), false);
  assert.equal(glslUsesFlat("uniform bool uFlat; in vec3 vNormal;"), false);
  assert.equal(glslUsesFlat("smooth in vec4 v;"), false);
  assert.equal(glslUsesFlat("flat\nin vec4 v;"), true, "a qualifier on its own line still counts");
  assert.equal(glslUsesFlat("flat\nhighp out vec4 v;"), true);
  assert.equal(glslUsesFlat("/* flat out vec4 c; */ in vec3 v;"), false, "block comments are stripped");
  assert.equal(glslUsesFlat("/* https://example.com */ flat out vec4 vFlat;"), true, "a URL inside a block comment does not truncate it");
  assert.equal(glslUsesFlat("flat/**/out vec4 v;"), true, "an inline comment separates tokens instead of merging them");
  assert.equal(glslUsesFlat("#define FLAT flat\nFLAT out vec4 v;"), true, "a simple object-like macro is expanded");
  assert.equal(glslUsesFlat("#define A1 A2\n#define A2 A3\n#define A3 A4\n#define A4 A5\n#define A5 flat\nA1 out vec4 v;"),
    true, "long alias chains expand fully");
  assert.equal(glslUsesFlat("#define QUAL flat\nQUAL out vec4 a;\n#undef QUAL\n#define QUAL smooth\nQUAL out vec4 b;"),
    true, "a use sees the defines in effect at that point, not later redefinitions");
  assert.equal(glslUsesFlat("#define QUAL smooth\nQUAL out vec4 a;\n#undef QUAL\n#define QUAL flat\nQUAL out vec4 b;"),
    true, "the later flat definition applies to its own use");
  assert.equal(glslUsesFlat("#define A B\n#define B A\nA out vec4 v;"), false, "cyclic aliases terminate");
  assert.equal(glslUsesFlat("uniform bool flat; in vec4 v;"), false, "uniform declarations never count");
  assert.equal(glslUsesFlat("flatFoo in vec4 v;"), false);
  assert.equal(glslUsesFlat(null, undefined, 3), false);
});

test("varyingsUseFlat reads dxbc-glsl linkage entries", () => {
  assert.equal(varyingsUseFlat([{interpolation: "smooth"}, {interpolation: "flat"}]), true);
  assert.equal(varyingsUseFlat([{interpolation: "smooth"}]), false);
  assert.equal(varyingsUseFlat([]), false);
  assert.equal(varyingsUseFlat(null), false);
});

test("triangle lists rotate left so the D3D leading vertex is last", () => {
  const input = Uint32Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8);
  const output = provokingTriangles(input, TRIANGLES);
  assert.deepEqual([...output], [1, 2, 0, 4, 5, 3, 7, 8, 6]);
  assertSameWinding([...input], [...output]);
  assert.ok(output instanceof Uint32Array, "the index type is preserved");
  // The measured pv_list_rot case: [1,2,0] must end on the D3D leading 1.
  assert.deepEqual([...provokingTriangles([1, 2, 0], TRIANGLES)], [2, 0, 1]);
});

test("triangle strips expand in winding order and rotate per triangle", () => {
  assert.deepEqual([...expandTriangles([0, 1, 2, 3], TRIANGLE_STRIP)], [0, 1, 2, 2, 1, 3]);
  const output = provokingTriangles([0, 1, 2, 3], TRIANGLE_STRIP);
  // D3D leading vertices are 0 and 1 (the oldest vertex of each triangle).
  assert.deepEqual([...output], [1, 2, 0, 3, 2, 1]);
  assertSameWinding([0, 1, 2, 2, 1, 3], [...output]);
  assert.deepEqual([output[2], output[5]], [0, 1], "each triangle ends on the D3D leading vertex");
});

test("strip restart splits segments and restarts the parity", () => {
  const indices = [0, 1, 2, 0xffff, 3, 4, 5];
  assert.deepEqual([...expandTriangles(indices, TRIANGLE_STRIP, {restart: 0xffff})], [0, 1, 2, 3, 4, 5]);
  const output = provokingTriangles(indices, TRIANGLE_STRIP, {restart: 0xffff});
  // The measured pv_restart_fix values: D3D leading 0 then 3.
  assert.deepEqual([...output], [1, 2, 0, 4, 5, 3]);
  assert.deepEqual([output[2], output[5]], [0, 3]);
  // A segment shorter than a triangle contributes nothing.
  assert.deepEqual([...provokingTriangles([0, 1, 0xffff, 2, 3, 4], TRIANGLE_STRIP, {restart: 0xffff})], [3, 4, 2]);
});

test("triangle fans expand from the hub and rotate so the hub is last", () => {
  assert.deepEqual([...expandTriangles([0, 1, 2, 3, 4], TRIANGLE_FAN)], [0, 1, 2, 0, 2, 3, 0, 3, 4]);
  const output = provokingTriangles([0, 1, 2, 3, 4], TRIANGLE_FAN);
  assert.deepEqual([...output], [1, 2, 0, 2, 3, 0, 3, 4, 0]);
  assertSameWinding([0, 1, 2, 0, 2, 3, 0, 3, 4], [...output]);
});

test("rotateLeading uses the per-triangle leading position from formats.js", () => {
  // [0,1,2] with leading 0 -> [1,2,0]; [2,1,3] with leading 1 -> [3,2,1].
  assert.deepEqual([...rotateLeading(Uint32Array.of(0, 1, 2, 2, 1, 3), Uint8Array.of(0, 1))], [1, 2, 0, 3, 2, 1]);
  // A missing leading array means every triangle is a plain list triangle.
  assert.deepEqual([...rotateLeading([0, 1, 2])], [1, 2, 0]);
  assert.throws(() => rotateLeading([0, 1, 2], Uint8Array.of(3)), /Leading vertex position/);
});

test("invalid topology and list restart are rejected", () => {
  assert.throws(() => provokingTriangles([0, 1, 2], "triangle-fan-strip"), /Unsupported triangle topology/);
  assert.throws(() => provokingTriangles([0, 1, 0xffff], TRIANGLES, {restart: 0xffff}), /not defined for triangle lists/);
});
