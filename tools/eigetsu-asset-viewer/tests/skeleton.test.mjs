// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {computeWorlds, bindPoseMap, bindTransforms, localRotation, multiply} from "../src/skeleton.js";

const half = Math.SQRT1_2;
// A three-level chain with 90-degree rotations about three different axes and
// non-zero translations, so parent order and the rotation convention both show.
const chain = [
  {parent: -1, translation: [1, 0, 0], rotation: [0, 0, half, half], scale: [1, 1, 1]},
  {parent: 0, translation: [0, 2, 0], rotation: [half, 0, 0, half], scale: [1, 1, 1]},
  {parent: 1, translation: [0, 0, 3], rotation: [0, half, 0, half], scale: [1, 1, 1]}
];
function close(actual, expected, tolerance = 1e-6) {
  assert.equal(actual.length, expected.length);
  for (let k = 0; k < expected.length; k++) {
    assert.ok(Math.abs(actual[k] - expected[k]) < tolerance, "element " + k + ": " + actual[k] + " vs " + expected[k]);
  }
}

test("bind worlds compose the stored joint rotations directly", () => {
  // Analytic column-major worlds, derived by hand as parent world x local TRS:
  // joint 0: Rz(90) at (1,0,0);
  // joint 1: Rx(90) at (0,2,0), so its origin is (1,0,0) + Rz(90)(0,2,0) = (-1,0,0);
  // joint 2: Ry(90) at (0,0,3), so its origin is (-1,0,0) + Rz(90)Rx(90)(0,0,3) = (2,0,0).
  const expected = [
    [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1],
    [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, -1, 0, 0, 1],
    [-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 2, 0, 0, 1]
  ];
  const worlds = computeWorlds(chain);
  worlds.forEach((world, at) => close(world, expected[at]));
});

test("inverse bind matrices invert the non-trivial bind worlds", () => {
  const {worlds, inverses} = bindTransforms(chain);
  assert.equal(worlds.length, 3);
  assert.equal(inverses.length, 3);
  for (let at = 0; at < chain.length; at++) {
    const product = multiply(worlds[at], inverses[at]);
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(product[k] - (k % 5 ? 0 : 1)) < 1e-6, "joint " + at + " element " + k);
  }
});

test("localRotation normalizes the stored quaternion without conjugating it", () => {
  close(localRotation([0, 0, half, half]), [0, 0, half, half]);
  close(localRotation([0, 0, -half, half]), [0, 0, -half, half]);
  close(localRotation([0, 0, 2, 0]), [0, 0, 1, 0]);
  close(localRotation([0, 0, 0, 1]), [0, 0, 0, 1]);
  // bindPoseMap is the neutral pose for blending, so it must carry the stored
  // rotation too - not its conjugate.
  const map = bindPoseMap({joints: chain});
  chain.forEach((joint, at) => close(map.get(at).rotation, localRotation(joint.rotation)));
  assert.deepEqual(map.get(0).translation, [1, 0, 0]);
  assert.deepEqual(map.get(2).scale, [1, 1, 1]);
});

test("pose overrides compose on top of the stored bind rotations", () => {
  // Joint 1 is overridden with Ry(90) at (4,0,0): its origin becomes
  // (1,0,0) + Rz(90)(4,0,0) = (1,4,0); joint 2 stays at its bind offset, now
  // measured from the posed parent: (1,4,0) + Rz(90)Ry(90)(0,0,3) = (1,7,0).
  const pose = new Map([[1, {rotation: [0, half, 0, half], translation: [4, 0, 0]}]]);
  const expected = [
    [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1],
    [0, 0, -1, 0, -1, 0, 0, 0, 0, 1, 0, 0, 1, 4, 0, 1],
    [0, -1, 0, 0, -1, 0, 0, 0, 0, 0, -1, 0, 1, 7, 0, 1]
  ];
  const worlds = computeWorlds(chain, pose);
  worlds.forEach((world, at) => close(world, expected[at]));
});

test("localRotation rejects invalid quaternions",()=>{
  assert.throws(()=>localRotation([0,0,0,0]),/Invalid local rotation/);
  assert.throws(()=>localRotation([NaN,0,0,1]),/Invalid local rotation/);
});
