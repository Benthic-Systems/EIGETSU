// SPDX-License-Identifier: GPL-3.0-only
// Regression tests for records with one weight layer and several joint layers
// (1w+2j). The extra joint streams carry no weights of their own; the parser
// uses weight layer 0 with joint layer 0, renormalized, and ignores joint
// layers 1+. See the comment in formats.js for the corpus evidence.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { parseG1M } from "../src/formats.js";
import { g1m } from "./fixtures.mjs";

const CORPUS = process.env.EIGETSU_SKIN_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
const SABER = "b6e28c40\\0x81cec982\\000000001d30_b5ed3fea.g1m";

// Minimal GM1G walk over a real G1M: reads the weight stream of every record
// with one weight layer and two joint layers, in parser vertex order, and
// counts the non-zero entries of the second joint stream.
function rawJointOnly(buffer, wideRecords = null) {
  const v = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const tag = at => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
  const first = v.getUint32(12, true), count = v.getUint32(20, true);
  let p = first, geometry = null;
  for (let i = 0; i < count; i++) {
    const name = tag(p), size = v.getUint32(p + 8, true);
    if (name === "GM1G") geometry = { start: p, end: p + size };
    p += size;
  }
  const newer = Number(tag(geometry.start + 4).split("").reverse().join("")) > 40;
  const sections = new Map();
  let q = geometry.start + 48;
  for (let i = 0, n = v.getUint32(geometry.start + 44, true); i < n; i++) {
    const type = v.getUint32(q, true), size = v.getUint32(q + 4, true);
    sections.set(type, { start: q + 8, end: q + size });
    q += size;
  }
  const buffers = [];
  let at = sections.get(0x10004).start;
  const bufferCount = v.getUint32(at, true);
  at += 4;
  for (let i = 0; i < bufferCount; i++) {
    at += 4;
    const stride = v.getUint32(at, true), vertices = v.getUint32(at + 4, true);
    at += 8;
    if (newer) at += 4;
    const start = at;
    at += stride * vertices;
    buffers.push({ start, stride, vertices });
  }
  const layouts = [];
  at = sections.get(0x10005).start;
  const layoutCount = v.getUint32(at, true);
  at += 4;
  for (let i = 0; i < layoutCount; i++) {
    const refCount = v.getUint32(at, true);
    at += 4;
    const refs = [];
    for (let j = 0; j < refCount; j++, at += 4) refs.push(v.getUint32(at, true));
    const attributeCount = v.getUint32(at, true);
    at += 4;
    const attributes = [];
    for (let j = 0; j < attributeCount; j++, at += 8) {
      attributes.push({ buffer: refs[v.getUint16(at, true)], offset: v.getUint16(at + 2, true),
        type: v.getUint16(at + 4, true), sem: v.getUint8(at + 6) > 255 ? v.getUint8(at + 6) >> 8 : v.getUint8(at + 6),
        layer: v.getUint8(at + 7) });
    }
    layouts.push(attributes.sort((a, b) => a.layer - b.layer));
  }
  const perRecord = new Map();
  at = sections.get(0x10008).start;
  const submeshCount = v.getUint32(at, true);
  at += 4;
  for (let i = 0; i < submeshCount; i++) {
    const header = Array.from({ length: 9 }, () => { const x = v.getUint32(at, true); at += 4; return x; });
    const primitives = [];
    for (let k = 0; k < header[8]; k++) {
      primitives.push(Array.from({ length: 5 }, () => { const x = v.getUint32(at, true); at += 4; return x; }));
    }
    const attributes = layouts[header[1]] ?? [];
    const weights = attributes.filter(a => a.sem === 1);
    const joints = attributes.filter(a => a.sem === 2);
    if (wideRecords) {
      if (!wideRecords.has(i)) continue;
      assert.ok(weights.length === joints.length || (weights.length === 1 && joints.length === 2));
      assert.ok(weights.some(a => a.type === 0) || joints.some(a => a.type === 7), "newly supported byte layout");
      const rows = [];
      for (const [, vs, vc] of primitives) for (let j = vs; j < vs + vc; j++) {
        const influences = [];
        for (const [layer, w] of weights.entries()) {
          const g = joints[layer], wb = buffers[w.buffer], gb = buffers[g.buffer];
          assert.ok(w.type >= 0 && w.type <= 3 && [5, 7].includes(g.type));
          for (let k = 0; k <= w.type; k++) {
            const weight = v.getFloat32(wb.start + j * wb.stride + w.offset + 4 * k, true);
            assert.ok(Number.isFinite(weight) && weight >= 0);
            const addr = gb.start + j * gb.stride + g.offset;
            const joint = g.type === 7 ? v.getUint16(addr + 2 * k, true) : v.getUint8(addr + k);
            if (weight) influences.push([weight, joint]);
          }
        }
        // The shader can use the four strongest influences, as in the golden synthetic fixture.
        influences.sort(([a], [b]) => b - a);
        const four = influences.slice(0, 4), sum = four.reduce((s, [w]) => s + w, 0);
        assert.ok(sum > 0);
        rows.push(four.map(([w, ji]) => [w / sum, ji]));
      }
      perRecord.set(i, rows); continue;
    }
    if (header[0] & 2 || weights.length !== 1 || joints.length !== 2) continue;
    const components = Math.min(4, (weights[0].type === 2 ? 3 : weights[0].type === 3 ? 4 : 0));
    const weightBuffer = buffers[weights[0].buffer];
    const rows = [], extra = [];
    for (const [, vs, vc] of primitives) {
      for (let j = 0; j < vc; j++) {
        const row = [];
        for (let k = 0; k < components; k++)
          row.push(v.getFloat32(weightBuffer.start + (vs + j) * weightBuffer.stride + weights[0].offset + k * 4, true));
        rows.push(row);
        for (const joint of joints.slice(1)) {
          const jointBuffer = buffers[joint.buffer];
          for (let k = 0; k < 4; k++) {
            const byte = v.getUint8(jointBuffer.start + (vs + j) * jointBuffer.stride + joint.offset + k);
            if (byte) extra.push(byte);
          }
        }
      }
    }
    perRecord.set(i, { rows, extra });
  }
  return perRecord;
}

test("1w+2j golden vertex: layer 0 weights are normalized and layer 1 is ignored", () => {
  const parsed = parseG1M(g1m({ blend: true, skeleton: 2, palettes: [[0, 1]], jointValue: 3,
    weightValues: [0.45, 0.28, 0.17, 0.06], extraJointOnly: true, jointOnlyValue: 255 }));
  const submesh = parsed.submeshes[0], skin = submesh.skin;
  assert.ok(skin, "a joint-only extra layer keeps skinning enabled");
  const weights = [...skin.weights.slice(0, 4)];
  assert.deepEqual(weights.map(x => +x.toFixed(5)), [0.46875, 0.29167, 0.17708, 0.0625]);
  assert.ok(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-6);
  // Joint bytes come from layer 0 only (slot 0 is the palette entry, the rest are byte 0).
  assert.deepEqual([...skin.joints.slice(0, 4)], [3, 0, 0, 0]);
  // The invalid byte 255 in layer 1 must not warn or disable the skin...
  assert.deepEqual(parsed.warnings, []);
  // ...but the ignored stream stays observable on the record.
  assert.equal(submesh.ignoredJointLayers, 1);
  assert.equal(submesh.ignoredJointEntries, 4); // one non-zero byte per vertex
});

test("2w+2j merge is unchanged: four strongest influences across both layers", () => {
  const parsed = parseG1M(g1m({ blend: true, skeleton: 2, palettes: [[0, 1]], jointValue: 3,
    extraBlend: true, weightValues: [0.5, 0.3, 0.2, 0], extraWeightValues: [0.25, 0.1, 0, 0], extraWeightOffset: 48 }));
  const skin = parsed.submeshes[0].skin;
  assert.ok(skin);
  // Influences: (0.5,j3) (0.3,j0) (0.2,j0) (0.25,j3) (0.1,j0); top four sum to 1.25.
  assert.deepEqual([...skin.weights.slice(0, 4)].map(x => +x.toFixed(4)), [0.4, 0.24, 0.2, 0.16]);
  assert.deepEqual([...skin.joints.slice(0, 4)], [3, 0, 3, 0]);
  assert.ok(!parsed.warnings.some(w => /blend layers/.test(w)));
  assert.equal(parsed.submeshes[0].ignoredJointLayers, 0);
});

test("1w+2j produces exactly the same skin as 1w+1j with the same layer-0 data", () => {
  const options = { blend: true, skeleton: 2, palettes: [[0, 1]], jointValue: 3,
    weightValues: [0.45, 0.28, 0.17, 0.06] };
  const single = parseG1M(g1m(options));
  const extra = parseG1M(g1m({ ...options, extraJointOnly: true, jointOnlyValue: 255 }));
  assert.deepEqual([...extra.submeshes[0].skin.weights], [...single.submeshes[0].skin.weights]);
  assert.deepEqual([...extra.submeshes[0].skin.joints], [...single.submeshes[0].skin.joints]);
  assert.deepEqual(extra.warnings, single.warnings);
});

test("1w+2j per-vertex weight sums pin the distribution, not only the mean", () => {
  // Deliberately unnormalized, all-zero and single-slot vectors.
  // Descending vectors: the parser sorts and compacts influences, so only
  // already-sorted rows keep their slot order.
  for (const weightValues of [[0.45, 0.28, 0.17, 0.06], [0.25, 0.25, 0.25, 0.25], [0.7, 0.2, 0.1, 0], [1, 0, 0, 0]]) {
    const parsed = parseG1M(g1m({ blend: true, skeleton: 2, palettes: [[0, 1]], weightValues, extraJointOnly: true }));
    const skin = parsed.submeshes[0].skin;
    assert.ok(skin);
    const raw = weightValues.reduce((a, b) => a + b, 0);
    for (let vertex = 0; vertex < 4; vertex++) {
      const row = [...skin.weights.slice(vertex * 4, vertex * 4 + 4)];
      assert.ok(row.every(x => Number.isFinite(x) && x >= 0));
      assert.ok(Math.abs(row.reduce((a, b) => a + b, 0) - 1) < 1e-6);
      assert.deepEqual(row.map(x => +x.toFixed(6)), weightValues.map(x => +(x / raw).toFixed(6)));
    }
  }
});

test("malformed 1w+2j weights are rejected instead of hidden by renormalization", () => {
  for (const weightValues of [[-0.1, 0.5, 0.6, 0], [NaN, 1, 0, 0], [Infinity, 0, 0, 0]]) {
    const parsed = parseG1M(g1m({ blend: true, skeleton: 2, palettes: [[0, 1]], weightValues, extraJointOnly: true }));
    assert.equal(parsed.submeshes[0].skin, null);
    assert.ok(parsed.warnings.some(w => /invalid blend weights/.test(w)));
  }
});

function payload(relative) {
  return path.join(CORPUS, relative);
}
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.g1m$/i.test(entry.name)) out.push(full);
  }
  return out;
}

// Per-model counts on the real extraction: Saber's 1w+2j records now carry a
// skin, while other rejection causes are untouched.
test("corpus: 1w+2j records are skinned (Saber 51, F006 19, F088 78 ordinary submeshes)",
  { skip: !existsSync(payload(SABER)) ? "extraction not present" : false, timeout: 600000 }, () => {
  const saber = parseG1M(readFileSync(payload(SABER)));
  assert.equal(saber.submeshes.length, 51);
  assert.equal(saber.clothSubmeshes.length, 13);
  assert.ok(saber.submeshes.every(submesh => submesh.skin), "every ordinary submesh of Saber is skinned after the fix");
  assert.ok(!saber.warnings.some(w => /additional blend layers/.test(w)));
  const f006 = parseG1M(readFileSync(payload("b6e28c40\\0xaf7c2e8a\\00000006a720_8fa9f676.g1m")));
  assert.equal(f006.submeshes.filter(submesh => submesh.skin).length, 19);
  const f088 = parseG1M(readFileSync(payload("b6e28c40\\0xb1f7d825\\0000003d35e0_6f1f12e9.g1m")));
  assert.equal(f088.submeshes.filter(submesh => submesh.skin).length, 78);
  for (const [model, file, indices] of [
    [f006, "b6e28c40/0xaf7c2e8a/00000006a720_8fa9f676.g1m", [0, 3, 18]],
    [f088, "b6e28c40/0xb1f7d825/0000003d35e0_6f1f12e9.g1m", [40, 45]]
  ]) {
    const meshes = indices.map(i => model.submeshes.find(m => m.index === i));
    const raw = rawJointOnly(readFileSync(payload(file)), new Set(meshes.map(m => m.sourceIndex)));
    for (const m of meshes) {
      const rows = raw.get(m.sourceIndex);
      assert.equal(rows.length, m.skin.weights.length / 4);
      for (const [vi, row] of rows.entries()) for (const [slot, [w, joint]] of row.entries()) {
        assert.equal(m.skin.joints[vi * 4 + slot], joint);
        assert.ok(Math.abs(m.skin.weights[vi * 4 + slot] - w) < 1e-6);
      }
    }
  }
});

test("corpus: Saber 1w+2j weight-sum distribution and finite/nonnegative weights",
  { skip: !existsSync(payload(SABER)) ? "extraction not present" : false, timeout: 600000 }, () => {
  const parsed = parseG1M(readFileSync(payload(SABER)));
  const raw = rawJointOnly(readFileSync(payload(SABER)));
  const cloth = new Set(parsed.clothSubmeshes.map(submesh => submesh.sourceIndex));
  const buckets = [0, 0, 0, 0, 0, 0, 0]; // <0.85, <0.9, <0.95, <0.99, <0.999, <=1.001, >1.001
  const sums = [];
  let extraEntries = 0, ignoredEntries = 0;
  for (const [record, { rows, extra }] of raw) {
    if (cloth.has(record)) continue;
    const submeshes = parsed.submeshes.filter(submesh => submesh.sourceIndex === record);
    assert.equal(submeshes.length, 1, "one drawable submesh per 1w+2j record");
    ignoredEntries += submeshes[0].ignoredJointEntries;
    extraEntries += extra.length;
    assert.equal(submeshes[0].ignoredJointLayers, 1);
    for (let vertex = 0; vertex < rows.length; vertex++) {
      const rawRow = rows[vertex];
      const sum = rawRow.reduce((a, b) => a + b, 0);
      sums.push(sum);
      buckets[sum < 0.85 ? 0 : sum < 0.9 ? 1 : sum < 0.95 ? 2 : sum < 0.99 ? 3 : sum < 0.999 ? 4 : sum <= 1.001 ? 5 : 6]++;
      const row = [...submeshes[0].skin.weights.slice(vertex * 4, vertex * 4 + 4)];
      assert.ok(row.every(x => Number.isFinite(x) && x >= 0));
      assert.ok(Math.abs(row.reduce((a, b) => a + b, 0) - 1) < 1e-6);
      // Renormalization must be a pure division: no clamped or invented weight.
      if (sum > 0) row.forEach((x, k) => assert.ok(Math.abs(x - rawRow[k] / sum) < 1e-5, "normalized weight equals raw/sum"));
    }
  }
  assert.equal(sums.length, 34048);
  assert.deepEqual(buckets, [5, 125, 599, 1204, 272, 31843, 0]);
  assert.ok(Math.abs(Math.min(...sums) - 0.84) < 1e-6);
  assert.ok(Math.abs(sums.reduce((a, b) => a + b, 0) / sums.length - 0.997352) < 1e-5);
  assert.ok(Math.max(...sums) <= 1.001);
  assert.equal(extraEntries, 2083);
  assert.equal(ignoredEntries, 2083);
});

// Whole-corpus parse: every unique G1M still parses (the two empty stubs keep
// their known error) and no record is rejected for extra joint-only layers.
test("corpus: all unique G1M parse and no additional-blend-layer warning remains",
  { skip: !existsSync(CORPUS) ? "extraction not present" : false, timeout: 900000 }, () => {
  const seen = new Set(), files = [];
  for (const file of walk(CORPUS)) {
    const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
    if (seen.has(hash)) continue;
    seen.add(hash);
    files.push(file);
  }
  assert.equal(files.length, 4120, "the corpus has 4,120 unique G1M");
  let parsed = 0, stubs = 0, extraLayerWarnings = 0, submeshes = 0;
  for (const file of files) {
    let model;
    try {
      model = parseG1M(readFileSync(file));
    } catch (error) {
      if (/No supported static geometry found/.test(String(error))) { stubs++; continue; }
      throw new Error(file + ": " + error);
    }
    parsed++;
    submeshes += model.submeshes.length;
    extraLayerWarnings += model.warnings.filter(w => /additional blend layers/.test(w)).length;
  }
  assert.equal(parsed, 4118);
  assert.equal(stubs, 2);
  assert.equal(extraLayerWarnings, 0, "joint-only extra layers no longer warn anywhere in the corpus");
  assert.ok(submeshes > 0);
});
