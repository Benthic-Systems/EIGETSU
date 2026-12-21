// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {clothControlPointEntries,clothIndexLayers,reconstructClothMesh,CLOTH_RECONSTRUCTION_EVIDENCE}
  from "../src/cloth-reconstruct.js";

// Entirely synthetic streams: no game data. One vertex is four weight sets over
// four index layers; the expected positions are computed by hand in each test.
function clothStreams({vertices}) {
  const count = vertices.length;
  const controlWeights = new Float32Array(count * 4);
  const centerWeights = new Float32Array(count * 4);
  const controlWeights2 = new Float32Array(count * 4);
  const centerWeights2 = new Float32Array(count * 4);
  const depth = new Float32Array(count);
  const indexLayers = [new Uint8Array(count * 4), new Uint8Array(count * 4), new Uint8Array(count * 4), new Uint8Array(count * 4)];
  vertices.forEach((vertex, v) => {
    for (const [field, values] of [["controlWeights", vertex.w1], ["centerWeights", vertex.com1],
      ["controlWeights2", vertex.w2], ["centerWeights2", vertex.com2]]) {
      if (!values) continue;
      const target = {controlWeights, centerWeights, controlWeights2, centerWeights2}[field];
      values.forEach((x, k) => { target[v * 4 + k] = x; });
    }
    depth[v] = vertex.depth ?? 0;
    vertex.layers?.forEach((layer, l) => layer.forEach((x, k) => { indexLayers[l][v * 4 + k] = x; }));
  });
  return {controlWeights, centerWeights, controlWeights2, centerWeights2, depth, indexLayers};
}

const CUBE = [[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]];

test("cloth control point entries prefer NUNO5 entries", () => {
  const nuno = {sections: [{type: 0x00030005, subs: [{entries: [
    {entryID: 4, parentLocal: 2, controlPoints: [[0,0,0],[1,0,0]]},
    {entryID: 9, parentLocal: 7, controlPoints: [[0,1,0]]}
  ]}]}]};
  const {entries, complete} = clothControlPointEntries(nuno);
  assert.equal(complete, true);
  assert.deepEqual(entries.map(entry => entry.entryID), [4, 9]);
  assert.deepEqual(entries.map(entry => entry.parentLocal), [2, 7]);
  assert.deepEqual(entries[1].controlPoints, [[0,1,0]]);
});

test("cloth control point entries report an incomplete NUNO5 walk", () => {
  const nuno = {sections: [{type: 0x00030005, subs: [{entries: null}]}]};
  const {entries, complete} = clothControlPointEntries(nuno);
  assert.equal(complete, false);
  assert.equal(entries.length, 0);
});

test("a failed NUNO5 walk preserves only the unambiguous prefix", () => {
  const section = entries => ({type: 0x00030005, subs: [{entries}]});
  const first = {entryID: 0, controlPoints: CUBE};
  const last = {entryID: 2, controlPoints: CUBE};
  const result = clothControlPointEntries({sections: [section([first]), section(null), section([last])]});
  assert.deepEqual(result, {entries: [first], complete: false});
});

test("missing or failed NUNO5 walks never bind NUNO3 or NUNO4 points", () => {
  const sections = [0x00030003, 0x00030004].map(type => ({
    type, subCount: 1, subs: [{points: [{position: [0,0,0]}]}]
  }));
  assert.deepEqual(clothControlPointEntries({sections}).entries, []);
  sections.push({type: 0x00030005, subs: [{entries: null}]});
  assert.deepEqual(clothControlPointEntries({sections}), {entries: [], complete: false});
});

test("preview memory includes each retained entry, LOD and control point", async () => {
  const {estimateG1MPreviewBytes} = await import("../src/formats.js");
  const entries = [];
  const model = {nuno: {sections: [{subs: [{entries}]}]}};
  const cost = () => estimateG1MPreviewBytes(model);
  const empty = cost();
  const entry = {lods: [{}], controlPoints: []};
  entries.push(entry);
  const single = cost();
  assert.ok(single > empty);
  entry.lods.push({});
  const multiple = cost();
  assert.ok(multiple > single);
  entry.controlPoints.push(...CUBE);
  assert.ok(cost() >= multiple + CUBE.length * 3 * 8);
});

test("disabled preview checks bindings without computing the pose or surface", async () => {
  const {readFileSync} = await import("node:fs");
  const {runInNewContext} = await import("node:vm");
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const start = app.indexOf("function clothReconstruction(");
  const end = app.indexOf("function reconstructedClothMeshes(", start);
  const reconstruct = runInNewContext(app.slice(start, end) + "\nclothReconstruction", {
    clothControlPointEntries,
    computeWorlds: () => assert.fail("computed a disabled pose"),
    reconstructClothMesh: () => assert.fail("reconstructed a disabled surface")
  });
  const entries = [{parentLocal: 0, controlPoints: CUBE}];
  const model = {
    skeleton: {joints: []},
    nuno: {sections: [{type: 0x00030005, subs: [{entries}]}]},
    clothSubmeshes: [{externalID: 0, cloth: {}}, {externalID: 0, cloth: null}]
  };
  const {results} = reconstruct(model, false);
  assert.equal(results[0].available, true);
  assert.equal(results[0].positions, undefined);
  assert.equal(results[1].ok, false);
});

test("cloth index layers are returned in the measured stored order", () => {
  const cloth = {indexLayers: [
    Uint8Array.of(1,2,3,4), Uint8Array.of(5,6,7,8), Uint8Array.of(9,10,11,12), Uint8Array.of(13,14,15,16)
  ]};
  assert.deepEqual(clothIndexLayers(cloth, 0), [[1,2,3,4],[5,6,7,8],[9,10,11,12],[13,14,15,16]]);
});

test("reconstruction blends control points and extrudes along the normal", () => {
  // u0 = (0,0,0), u1 = (0,0,1), u2 = u0, u3 = u1; a = u0 = (0,0,0);
  // b = u0 - u1 = (0,0,-1); v0 = (1,0,0); c = v0; b x c = (0,-1,0);
  // depth 2 -> (0,-2,0); parent translation (10,0,0) -> (10,-2,0).
  const streams = clothStreams({vertices: [
    {w1: [1,0,0,0], w2: [0,1,0,0], com1: [1,0,0,0], com2: [1,-1,0,0], depth: 2,
      layers: [[0,1,2,3], [4,5,6,7], [0,1,2,3], [4,5,6,7]]}
  ]});
  const submesh = {cloth: streams, indices: Uint32Array.of(0, 0, 0)};
  const parent = Float32Array.of(1,0,0,0, 0,1,0,0, 0,0,1,0, 10,0,0,1);
  const result = reconstructClothMesh(submesh, {controlPoints: CUBE}, {parentMatrix: parent});
  assert.deepEqual(Array.from(result.positions).map(x => +x.toFixed(6)), [10, -2, 0]);
  assert.equal(result.anchors, 0);
  assert.equal(result.vertices, 1);
});

test("reconstruction uses the stored position for anchor vertices", () => {
  // Second control weights all zero: the position stream is the position.
  const streams = clothStreams({vertices: [{w1: [3,4,5,1], w2: [0,0,0,0], com1: [1,0,0,0], com2: [0,0,0,0], depth: 9}]});
  const result = reconstructClothMesh({cloth: streams, indices: Uint32Array.of(0,0,0)}, {controlPoints: CUBE});
  assert.deepEqual(Array.from(result.positions), [3, 4, 5]);
  assert.equal(result.anchors, 1);
});

test("anchor vertices ignore their index layers, even out of range", () => {
  // The corpus has anchor vertices whose index bytes exceed the entry's
  // control-point count; they are unused because anchors keep the stored
  // position, so the reconstruction must still succeed.
  const streams = clothStreams({vertices: [{w1: [1,2,3,1], w2: [0,0,0,0], com1: [1,0,0,0], com2: [0,0,0,0], depth: 0,
    layers: [[0,1,2,99], [0,0,0,0], [0,0,0,0], [0,0,0,0]]}]});
  const result = reconstructClothMesh({cloth: streams, indices: Uint32Array.of(0,0,0)}, {controlPoints: CUBE});
  assert.deepEqual(Array.from(result.positions), [1, 2, 3]);
  assert.equal(result.anchors, 1);
});

test("reconstruction falls back to the base point when the normal is degenerate", () => {
  const streams = clothStreams({vertices: [{w1: [0.5,0.5,0,0], w2: [0,1,-1,0], com1: [1,0,0,0], com2: [0,0,0,0], depth: 7,
    layers: [[0,1,2,3], [0,1,2,3], [0,1,2,3], [0,1,2,3]]}]});
  const result = reconstructClothMesh({cloth: streams, indices: Uint32Array.of(0,0,0)}, {controlPoints: CUBE});
  assert.deepEqual(Array.from(result.positions), [0.5, 0, 0]);
});

test("non-finite weights in any consumed stream reject the whole surface", () => {
  for (const field of ["controlWeights", "controlWeights2", "centerWeights", "centerWeights2"]) {
    for (const value of [NaN, Infinity, -Infinity]) {
      const cloth = clothStreams({vertices: [
        {w1: [1,2,3,1]},
        {w1: [1,0,0,0], w2: [-1,1,0,0], com1: [1,0,0,0], com2: [1,-1,0,0], depth: 2}
      ]});
      cloth[field][4] = value;
      const result = reconstructClothMesh({cloth}, {controlPoints: CUBE});
      assert.equal(result.positions, undefined);
      assert.match(result.reason, /non-finite cloth weight \(vertex 1\)/);
    }
  }
});

test("anchors ignore unused weights and depth", () => {
  const cloth = clothStreams({vertices: [
    {w1: [1,2,3,NaN], w2: [0,0,0,0], com1: [NaN], com2: [Infinity], depth: NaN}
  ]});
  const result = reconstructClothMesh({cloth}, {controlPoints: CUBE});
  assert.deepEqual(Array.from(result.positions), [1,2,3]);
});

test("reconstruction refuses an out-of-range control point index", () => {
  const streams = clothStreams({vertices: [{w1: [1,0,0,0], w2: [0,0,1,0], com1: [1,0,0,0], com2: [1,0,0,0],
    layers: [[0,1,2,9], [0,0,0,0], [0,0,0,0], [0,0,0,0]]}]});
  const result = reconstructClothMesh({cloth: streams, indices: Uint32Array.of(0,0,0)}, {controlPoints: CUBE});
  assert.equal(result.positions, undefined);
  assert.match(result.reason, /out of range/);
});

test("reconstruction refuses a submesh without streams or control points", () => {
  assert.match(reconstructClothMesh({indices: Uint32Array.of(0,0,0)}, {controlPoints: CUBE}).reason, /streams/);
  const streams = clothStreams({vertices: [{w1: [1,0,0,0], w2: [0,0,0,0]}]});
  assert.match(reconstructClothMesh({cloth: streams}, {controlPoints: []}).reason, /control points/);
});

test("reconstruction evidence labels every claim", () => {
  assert.ok(CLOTH_RECONSTRUCTION_EVIDENCE.length >= 5);
  for (const row of CLOTH_RECONSTRUCTION_EVIDENCE) {
    assert.ok(row.label && row.value);
    assert.match(row.value, /Verified|Strongly supported|Hypothesis|Unknown/);
  }
});
