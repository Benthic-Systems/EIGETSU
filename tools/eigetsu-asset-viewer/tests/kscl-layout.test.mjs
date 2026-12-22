// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {anchorGrid,layoutKSCL,nodeLayoutFields,KSCL_ANCHOR_DEFAULT,KSCL_FALLBACK_VIEWPORT,KSCL_MODES} from "../src/kscl-layout.js";

// Synthetic node trees shaped like the parsed KSCL nodes. No game data.
function makeNode(index, fields = {}) {
  return {
    index,
    name: fields.name ?? "N" + index,
    depth: fields.depth ?? 0,
    childCount: fields.childCount ?? 0,
    parent: fields.parent ?? null,
    size: fields.size ?? null,
    offset: fields.offset ?? [0, 0],
    rotation: fields.rotation ?? {sin: 0, cos: 1},
    scale: fields.scale ?? [1, 1],
    anchorCode: fields.anchorCode ?? KSCL_ANCHOR_DEFAULT
  };
}
const near = (value, expected, epsilon = 1e-9) =>
  assert.ok(Math.abs(value - expected) <= epsilon, value + " != " + expected);

test("anchorGrid decodes the whole 3x3 grid with 0x1111 as center", () => {
  const codes = [0x1100, 0x1101, 0x1102, 0x1110, 0x1111, 0x1112, 0x1120, 0x1121, 0x1122];
  const xs = [0, 0, 0, 0.5, 0.5, 0.5, 1, 1, 1];
  const ys = [0, 0.5, 1, 0, 0.5, 1, 0, 0.5, 1];
  codes.forEach((code, i) => assert.deepEqual(anchorGrid(code), {code, x: xs[i], y: ys[i]}));
  assert.deepEqual(anchorGrid(undefined), {code: 0x1111, x: 0.5, y: 0.5});
  assert.deepEqual(anchorGrid(0x1133), {code: 0x1133, x: 0.5, y: 0.5});
  assert.deepEqual(anchorGrid(-1), {code: 0x1111, x: 0.5, y: 0.5});
});

test("nodeLayoutFields sanitizes floats without inventing values", () => {
  const fields = nodeLayoutFields(makeNode(0, {
    size: [-4, 12], offset: [NaN, Infinity], rotation: {sin: 0, cos: 0}, scale: [NaN, 0], anchorCode: 0x1121
  }));
  assert.equal(fields.width, 0);
  assert.equal(fields.height, 12);
  assert.equal(fields.offsetX, 0);
  assert.equal(fields.offsetY, 0);
  assert.deepEqual([fields.sin, fields.cos], [0, 1]);
  assert.deepEqual([fields.scaleX, fields.scaleY], [1, 0]);
  assert.deepEqual([fields.anchor.x, fields.anchor.y], [1, 0.5]);
  // Non-unit sin/cos pairs are normalized for display.
  const normalized = nodeLayoutFields(makeNode(0, {rotation: {sin: 3, cos: 4}}));
  near(normalized.sin, 0.6);
  near(normalized.cos, 0.8);
});

test("raw layout sums the stored offsets and keeps the stored sizes", () => {
  const nodes = [
    makeNode(0, {size: [1920, 1080], childCount: 1}),
    makeNode(1, {depth: 1, size: [200, 100], offset: [100, -50], childCount: 1, scale: [2, 2]}),
    makeNode(2, {depth: 2, size: [10, 10], offset: [10, 20]})
  ];
  const {mode, viewport, entries} = layoutKSCL(nodes);
  assert.equal(mode, "raw");
  assert.deepEqual(viewport, {width: 1920, height: 1080});
  assert.deepEqual(entries[0].anchor, {x: 0, y: 0});
  assert.deepEqual(entries[0].box, {x: -960, y: -540, width: 1920, height: 1080});
  assert.deepEqual(entries[1].anchor, {x: 100, y: -50});
  assert.deepEqual(entries[1].box, {x: 0, y: -100, width: 200, height: 100});
  assert.deepEqual(entries[2].anchor, {x: 110, y: -30});
  // Raw mode never applies rotation or scale, but still reports them.
  assert.deepEqual(entries[1].scale, {x: 1, y: 1});
  assert.equal(entries[1].rotation.angle, 0);
});

test("raw layout is y-up: a positive stored y moves the anchor up", () => {
  const nodes = [makeNode(0, {size: [100, 100], childCount: 2}),
    makeNode(1, {depth: 1, offset: [0, 40]}), makeNode(2, {depth: 1, offset: [0, -40]})];
  const {entries} = layoutKSCL(nodes);
  assert.equal(entries[1].anchor.y, 40);
  assert.equal(entries[2].anchor.y, -40);
  assert.ok(entries[1].anchor.y > entries[2].anchor.y);
});

test("composed layout rotates and scales a child offset by the parent chain", () => {
  const nodes = [
    makeNode(0, {size: [100, 100], scale: [2, 2], rotation: {sin: 1, cos: 0}, childCount: 1}),
    makeNode(1, {depth: 1, size: [10, 10], offset: [10, 0], scale: [1, 1]})
  ];
  const {entries} = layoutKSCL(nodes, {mode: "composed"});
  // The root box includes its own scale; the child offset is scaled then rotated 90 degrees.
  assert.deepEqual(entries[0].box, {x: -100, y: -100, width: 200, height: 200});
  near(entries[1].anchor.x, 0);
  near(entries[1].anchor.y, 20);
  near(entries[1].box.width, 20);
  near(entries[1].box.height, 20);
  near(entries[1].rotation.angle, Math.PI / 2);
});

test("composed rotation accumulates down the chain", () => {
  const nodes = [
    makeNode(0, {size: [10, 10], rotation: {sin: 1, cos: 0}, childCount: 1}),
    makeNode(1, {depth: 1, size: [10, 10], rotation: {sin: 1, cos: 0}, childCount: 1}),
    makeNode(2, {depth: 2, size: [10, 10], offset: [1, 0]})
  ];
  const {entries} = layoutKSCL(nodes, {mode: "composed"});
  near(entries[1].rotation.angle, Math.PI);
  near(entries[2].rotation.angle, Math.PI);
  // The parent is rotated 180 degrees, so the offset (1, 0) points left.
  near(entries[2].anchor.x, -1);
  near(entries[2].anchor.y, 0);
});

test("the 3x3 anchor grid positions the box around the anchor point", () => {
  const nodes = [
    makeNode(0, {size: [100, 100], childCount: 2}),
    makeNode(1, {depth: 1, size: [20, 10], anchorCode: 0x1100}),
    makeNode(2, {depth: 1, size: [20, 10], anchorCode: 0x1122})
  ];
  const {entries} = layoutKSCL(nodes);
  assert.deepEqual(entries[1].box, {x: 0, y: 0, width: 20, height: 10});
  assert.deepEqual(entries[2].box, {x: -20, y: -10, width: 20, height: 10});
  assert.deepEqual(entries[2].anchorFraction, {x: 1, y: 1});
});

test("the viewport is the root [10] size with a 1920x1080 fallback", () => {
  const sized = layoutKSCL([makeNode(0, {size: [800, 600]})]);
  assert.deepEqual(sized.viewport, {width: 800, height: 600});
  const missing = layoutKSCL([makeNode(0)]);
  assert.deepEqual(missing.viewport, {width: KSCL_FALLBACK_VIEWPORT[0], height: KSCL_FALLBACK_VIEWPORT[1]});
  const truncated = layoutKSCL([]);
  assert.deepEqual(truncated.viewport, {width: 1920, height: 1080});
  assert.deepEqual(truncated.entries, []);
  assert.deepEqual(truncated.bounds, {minX: 0, minY: 0, maxX: 0, maxY: 0});
});

test("layout keeps the preorder depth and child counts", () => {
  const nodes = [
    makeNode(0, {size: [10, 10], childCount: 2}),
    makeNode(1, {depth: 1, offset: [5, 0]}),
    makeNode(2, {depth: 1, childCount: 1}),
    makeNode(3, {depth: 2, offset: [0, 5]})
  ];
  const {entries} = layoutKSCL(nodes);
  assert.deepEqual(entries.map(entry => entry.depth), [0, 1, 1, 2]);
  assert.deepEqual(entries.map(entry => entry.childCount), [2, 0, 1, 0]);
  assert.deepEqual(entries[3].anchor, {x: 0, y: 5});
  assert.deepEqual(entries[2].anchor, {x: 0, y: 0});
});

test("layout bounds cover every box and unknown modes fall back to raw", () => {
  const nodes = [makeNode(0, {size: [100, 100], childCount: 1}),
    makeNode(1, {depth: 1, size: [20, 20], offset: [60, 60], anchorCode: 0x1100})];
  const layout = layoutKSCL(nodes, {mode: "sideways"});
  assert.equal(layout.mode, "raw");
  assert.deepEqual(KSCL_MODES, ["raw", "composed"]);
  assert.deepEqual(layout.bounds, {minX: -50, minY: -50, maxX: 80, maxY: 80});
});

test("layout is read-only over the node objects", () => {
  const nodes = [makeNode(0, {size: [100, 100], childCount: 1}),
    makeNode(1, {depth: 1, size: [20, 10], offset: [3, 4], rotation: {sin: 0.6, cos: 0.8}, scale: [2, 3], anchorCode: 0x1121})];
  const snapshot = JSON.stringify(nodes);
  layoutKSCL(nodes);
  layoutKSCL(nodes, {mode: "composed"});
  assert.equal(JSON.stringify(nodes), snapshot);
});
