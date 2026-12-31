// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {jointRows, jointMatcher, JOINT_DEPTH_LIMIT, JOINT_ROW_LIMIT} from "../src/joints.js";

const joint = (parent, translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1]) =>
  ({parent, translation, rotation, scale, w: 0});
const skeleton = (parents, mapping = parents.map((_, index) => index)) => ({
  joints: parents.map(parent => joint(parent)),
  mapping: Uint16Array.from(mapping)
});

test("a chain is listed parent-first with depths and normalized parents", () => {
  const {rows, truncated, total} = jointRows(skeleton([-1, 0, 1, 2]));
  assert.equal(total, 4);
  assert.equal(truncated, false);
  assert.deepEqual(rows.map(row => row.index), [0, 1, 2, 3]);
  assert.deepEqual(rows.map(row => row.depth), [0, 1, 2, 3]);
  assert.deepEqual(rows.map(row => row.parent), [null, 0, 1, 2]);
  assert.deepEqual(rows.map(row => row.globalId), [0, 1, 2, 3]);
});

test("two roots keep each subtree together in parent-first order", () => {
  const {rows} = jointRows(skeleton([-1, -1, 0, 1]));
  assert.deepEqual(rows.map(row => row.index), [0, 2, 1, 3]);
  assert.deepEqual(rows.map(row => row.depth), [0, 1, 0, 1]);
});

test("a parent cycle is finite and starts at its lowest index", () => {
  const cycle = jointRows(skeleton([1, 0]));
  assert.equal(cycle.total, 2);
  assert.deepEqual(cycle.rows.map(row => row.index), [0, 1]);
  assert.deepEqual(cycle.rows.map(row => row.depth), [0, 1]);
  // A tail hanging off the cycle is still reached exactly once.
  const tail = jointRows(skeleton([1, 0, 1]));
  assert.deepEqual(tail.rows.map(row => row.index), [0, 1, 2]);
  assert.deepEqual(tail.rows.map(row => row.depth), [0, 1, 2]);
});

test("out-of-range and self parents become roots", () => {
  const {rows} = jointRows(skeleton([99, -7, 2]));
  assert.deepEqual(rows.map(row => row.parent), [null, null, null]);
  assert.deepEqual(rows.map(row => row.depth), [0, 0, 0]);
  assert.doesNotThrow(() => jointRows({joints: [null, {parent: 0}]}));
});

test("an empty or missing skeleton yields no rows", () => {
  for (const value of [null, undefined, {}, {joints: []}]) {
    assert.deepEqual(jointRows(value), {rows: [], truncated: false, total: 0});
  }
});

test("the mapping is reversed and holes stay unmapped", () => {
  const {rows} = jointRows(skeleton([-1, 0, 1], [0, 0xffff, 2, 1]));
  // global 0 -> local 0, global 3 -> local 1, global 2 -> local 2; 0xFFFF is a hole.
  assert.deepEqual(rows.map(row => row.globalId), [0, 3, 2]);
  const short = jointRows(skeleton([-1, 0], [0]));
  assert.deepEqual(short.rows.map(row => row.globalId), [0, null]);
  const outOfRange = jointRows(skeleton([-1], [7]));
  assert.deepEqual(outOfRange.rows.map(row => row.globalId), [null]);
  const duplicate = jointRows(skeleton([-1, 0], [1, 1]));
  assert.deepEqual(duplicate.rows.map(row => row.globalId), [null, 0]);
});

test("depth is capped without dropping rows", () => {
  const parents = [-1, ...Array.from({length: 9}, (_, index) => index)];
  const {rows, truncated} = jointRows(skeleton(parents), {depthLimit: 3});
  assert.equal(rows.length, 10);
  assert.equal(truncated, false);
  assert.deepEqual(rows.map(row => row.depth), [0, 1, 2, 3, 3, 3, 3, 3, 3, 3]);
  assert.ok(JOINT_DEPTH_LIMIT >= 3);
});

test("rows are capped with a truncation flag", () => {
  const parents = [-1, 0, 1, 2, 3];
  const capped = jointRows(skeleton(parents), {limit: 3});
  assert.equal(capped.rows.length, 3);
  assert.equal(capped.truncated, true);
  assert.equal(capped.total, 5);
  assert.equal(jointRows(skeleton(parents)).truncated, false);
  assert.ok(JOINT_ROW_LIMIT >= 4096);
});

test("rows carry the bind translation, rotation and scale", () => {
  const data = {joints: [{parent: -1, translation: [1, 2, 3], rotation: [0, 0, .5, 1], scale: [2, 2, 2], w: 1}],
    mapping: new Uint16Array([0])};
  const [row] = jointRows(data).rows;
  assert.deepEqual(row.translation, [1, 2, 3]);
  assert.deepEqual(row.rotation, [0, 0, .5, 1]);
  assert.deepEqual(row.scale, [2, 2, 2]);
});
test("the lookup matches decoded IDs exactly and never matches text", () => {
  // Mapping reversed: local 0 -> G5, local 1 -> unmapped, local 2 -> G0, local 3 -> G1.
  const {rows} = jointRows(skeleton([-1, 0, 0, 2], [2, 3, 0xffff, 0xffff, 0xffff, 0]));
  const found = query => rows.filter(jointMatcher(query)).map(row => row.index);
  assert.deepEqual(found("1"), [1, 3], "a bare number is a local or a global ID");
  assert.deepEqual(found("#1"), [1]);
  assert.deepEqual(found(" g1 "), [3]);
  assert.deepEqual(found("parent 0"), [1, 2]);
  assert.deepEqual(found("Parent #2"), [3]);
  assert.deepEqual(found("root"), [0]);
  assert.deepEqual(found("unmapped"), [1]);
  assert.deepEqual(found("40"), []);
  for (const empty of ["", "   ", null, undefined]) assert.equal(jointMatcher(empty), null);
  for (const other of ["hand", "1.5", "-1", "g", "parent", "1 2"]) assert.equal(jointMatcher(other), undefined);
});
