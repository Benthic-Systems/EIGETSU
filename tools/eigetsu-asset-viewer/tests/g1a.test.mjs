// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {basename, join} from "node:path";
import {parseG1A, normalizeQuaternion} from "../src/g1a.js";
import {sampleTrack, samplePose, estimateMotionBytes, ROTATION, POSITION, SCALE,
  CAMERA, cameraUp, sampleCameraTrack} from "../src/motion.js";

// Entirely synthetic G1A bytes. No game data is embedded.
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const f32 = n => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b; };
const cat = (...parts) => Buffer.concat(parts.flat(Infinity));
const align16 = n => (n + 15) & ~15;

// A curve is {times: seconds, keys: [[c3, c2, c1, c0], ...]} in stored order.
const curve = (times, keys) => ({times, keys});
const constant = (value, times = [0, 1]) => curve(times, times.map(() => [0, 0, 0, value]));

// bones: [{boneId, opcode, channels: [[curve per component], ...]}]
function buildG1A({duration = 1, bones = [], magic = "_A1G", version = "2400", dataType = 0, count = bones.length, directoryOffset} = {}) {
  const headerBytes = 0x34 + 8 * count;
  let at = align16(Math.max(0x40, headerBytes));
  const directory = [], blocks = [];
  for (const bone of bones) {
    const descs = bone.channels.flat();
    let cursor = align16(4 + 8 * descs.length);
    const table = [u32(bone.opcode)];
    const data = [];
    for (const c of descs) {
      table.push(u32(c.times.length), u32(cursor / 16));
      const bytes = cat(c.times.map((_, k) => c.keys[k].map(f32)), c.times.map(f32));
      data.push({at: cursor, bytes});
      cursor = align16(cursor + bytes.length);
    }
    const block = Buffer.alloc(cursor);
    cat(table).copy(block, 0);
    for (const item of data) item.bytes.copy(block, item.at);
    directory.push(cat(u32(bone.boneId), u32(directoryOffset ?? (at - 0x30) / 16)));
    blocks.push({at, bytes: block});
    at = align16(at + block.length);
  }
  const file = Buffer.alloc(at);
  file.write(magic, 0);
  file.write(version, 4);
  file.writeUInt8(dataType, 0x0C);
  file.writeFloatLE(duration, 0x10);
  file.writeUInt16LE(count, 0x30);
  file.writeUInt16LE(Math.max(0, ...bones.map(b => b.boneId)), 0x32);
  directory.forEach((entry, i) => entry.copy(file, 0x34 + 8 * i));
  for (const block of blocks) block.bytes.copy(file, block.at);
  return file;
}

test("G1A parses the header, directory and op-6 channel layout", () => {
  const zero = constant(0), one = constant(1), two = constant(2);
  const m = parseG1A(buildG1A({
    duration: 1,
    bones: [{boneId: 7, opcode: 6, channels: [
      [one, one, one],           // scale
      [zero, zero, zero, one],   // rotation x, y, z, w
      [two, two, two]           // translation
    ]}]
  }));
  assert.equal(m.kind, "motion"); assert.equal(m.format, "G1A");
  assert.equal(m.version, "2400"); assert.equal(m.fps, 60);
  assert.equal(m.length, 60); assert.equal(m.duration, 1);
  assert.equal(m.skippedBlocks, 0); assert.equal(m.rotationMode, "quaternion");
  assert.equal(m.bones.length, 1); assert.equal(m.bones[0].boneId, 7);
  assert.deepEqual(m.bones[0].tracks.map(t => t.channel), [SCALE, ROTATION, POSITION]);
  const rotation = m.bones[0].tracks[1];
  assert.deepEqual([...rotation.frames], [0, 60]);
  assert.deepEqual(rotation.coefs[0][0], [0, 0, 0, 1]);
  assert.deepEqual(sampleTrack(rotation, m.length, 30), [0, 0, 0, 1]);
  assert.deepEqual(sampleTrack(m.bones[0].tracks[0], m.length, 30), [1, 1, 1]);
  assert.deepEqual(sampleTrack(m.bones[0].tracks[2], m.length, 30), [2, 2, 2]);
});

test("G1A rejects bad magic and versions", () => {
  const valid = buildG1A({bones: [{boneId: 0, opcode: 2, channels: [[constant(0), constant(0), constant(0), constant(1)]]}]});
  assert.throws(() => parseG1A(Buffer.alloc(0)), /G1A binary range/);
  assert.throws(() => parseG1A(buildG1A({magic: "_A2G"})), /G1A motion file/);
  assert.throws(() => parseG1A(buildG1A({version: "0400"})), /Unsupported G1A version/);
  assert.throws(() => parseG1A(valid.subarray(0, 0x20)), /G1A binary range/);
});

test("G1A rejects a truncated directory", () => {
  const file = buildG1A({count: 3, bones: [
    {boneId: 0, opcode: 2, channels: [[constant(0), constant(0), constant(0), constant(1)]]}
  ]});
  assert.throws(() => parseG1A(file.subarray(0, 0x38)), /G1A binary range/);
});

test("G1A rejects block offsets outside the payload", () => {
  const file = buildG1A({directoryOffset: 0xFFFF, bones: [
    {boneId: 0, opcode: 2, channels: [[constant(0), constant(0), constant(0), constant(1)]]}
  ]});
  assert.throws(() => parseG1A(file), /G1A binary range/);
});

test("G1A rejects key counts above the viewer cap", () => {
  const file = buildG1A({bones: [
    {boneId: 0, opcode: 2, channels: [[constant(0), constant(0), constant(0), constant(1)]]}
  ]});
  file.writeUInt32LE(4097, 0x44); // first descriptor: keyCount
  assert.throws(() => parseG1A(file), /key limit/);
});

test("G1A infers op-4 channels and preserves unknown opcodes as opaque blocks", () => {
  const zero = constant(0), one = constant(1), big = constant(50);
  const file = buildG1A({bones: [
    {boneId: 0, opcode: 4, channels: [[zero, zero, zero, one], [big, big, big]]},
    {boneId: 1, opcode: 102, channels: []}
  ]});
  const m = parseG1A(file);
  assert.equal(m.skippedBlocks, 1);
  assert.equal(m.bones.length, 1);
  assert.deepEqual(m.bones[0].tracks.map(t => t.channel), [ROTATION, POSITION]);
  assert.deepEqual(sampleTrack(m.bones[0].tracks[1], m.length, 0), [50, 50, 50]);
  // The unknown block is kept for inspection, but with no descriptors there is
  // no established layout, so only the raw offset and extent are recorded.
  assert.equal(m.unknownBlocks.length, 1);
  const record = m.unknownBlocks[0];
  assert.equal(record.boneId, 1); assert.equal(record.opcode, 102);
  assert.equal(record.offset, file.length - 16);
  assert.equal(record.byteLength, 16);
  assert.equal(record.descriptorCount, null);
  assert.equal(record.components, null);
});

test("G1A records unknown-opcode descriptors and raw keys without mapping channels", () => {
  const c = constant(5, [0, 1]);
  const file = buildG1A({bones: [
    {boneId: 3, opcode: 102, channels: Array.from({length: 9}, () => [c])}
  ]});
  const m = parseG1A(file);
  assert.equal(m.skippedBlocks, 1);
  assert.equal(m.bones.length, 0);
  assert.equal(m.unknownBlocks.length, 1);
  const record = m.unknownBlocks[0];
  assert.equal(record.boneId, 3); assert.equal(record.opcode, 102);
  assert.equal(record.offset, align16(0x34 + 8));
  assert.equal(record.byteLength, file.length - record.offset);
  // The descriptor table is self-consistent: 9 entries end at 76 bytes, which
  // rounds to the first data offset of 80 (5 * 16).
  assert.equal(record.descriptorCount, 9);
  assert.equal(record.components.length, 9);
  for (const component of record.components) {
    assert.equal(component.keyCount, 2);
    assert.deepEqual(component.times, [0, 1]);
    assert.deepEqual(component.keys, [[0, 0, 0, 5], [0, 0, 0, 5]]);
  }
  // No opaque component is ever exposed as a skeletal channel.
  assert.ok(record.components.every(component => !("channel" in component)));
});

test("G1A never applies unknown-opcode blocks while known tracks still play", () => {
  const zero = constant(0), one = constant(1), two = constant(2);
  const m = parseG1A(buildG1A({duration: 1, bones: [
    {boneId: 0, opcode: 6, channels: [
      [one, one, one], [zero, zero, zero, one], [two, two, two]
    ]},
    {boneId: 1, opcode: 102, channels: Array.from({length: 9}, () => [constant(9, [0, 1])])}
  ]}));
  assert.equal(m.bones.length, 1);
  assert.equal(m.unknownBlocks.length, 1);
  const skeleton = {joints: [{}, {}], mapping: Uint16Array.of(0, 1)};
  for (const frame of [0, 30, 59]) {
    const pose = samplePose(m, skeleton, frame);
    // Bone 0's known channels are posed; the unknown bone 1 contributes nothing.
    assert.deepEqual([...pose.get(0).translation], [2, 2, 2]);
    assert.deepEqual([...pose.get(0).scale], [1, 1, 1]);
    assert.equal(pose.has(1), false);
  }
});

test("G1A rejects malformed unknown-opcode layouts without out-of-bounds reads", () => {
  const c = constant(1, [0, 1]);
  const file = buildG1A({bones: [
    {boneId: 0, opcode: 102, channels: Array.from({length: 9}, () => [c])}
  ]});
  const blockStart = align16(0x34 + 8);
  // A data offset beyond the payload breaks the table inference.
  const badOffset = Buffer.from(file);
  badOffset.writeUInt32LE(0xFFFFFF, blockStart + 8);
  const a = parseG1A(badOffset);
  assert.equal(a.unknownBlocks.length, 1);
  assert.equal(a.unknownBlocks[0].offset, blockStart);
  assert.equal(a.unknownBlocks[0].byteLength, badOffset.length - blockStart);
  assert.equal(a.unknownBlocks[0].descriptorCount, null);
  assert.equal(a.unknownBlocks[0].components, null);
  // A payload truncated inside the descriptor table stays raw-only.
  const b = parseG1A(file.subarray(0, blockStart + 8));
  assert.equal(b.unknownBlocks.length, 1);
  assert.equal(b.unknownBlocks[0].descriptorCount, null);
  assert.equal(b.unknownBlocks[0].components, null);
  // A key count above the viewer cap keeps the table but rejects the curves.
  const huge = Buffer.from(file);
  huge.writeUInt32LE(4097, blockStart + 4);
  const d = parseG1A(huge);
  assert.equal(d.unknownBlocks[0].descriptorCount, 9);
  assert.equal(d.unknownBlocks[0].components, null);
});

test("G1A opaque keys are included in the motion memory estimate", () => {
  const c = constant(5, [0, 1]);
  const m = parseG1A(buildG1A({bones: [
    {boneId: 0, opcode: 102, channels: Array.from({length: 9}, () => [c])}
  ]}));
  const raw = estimateMotionBytes({...m, unknownBlocks: m.unknownBlocks.map(block => ({...block, components: null}))}, 100);
  const size = estimateMotionBytes(m, 100);
  assert.ok(size > raw, "opaque keys are counted against the session budget");
  assert.equal(estimateMotionBytes(m, 200) - size, 100, "source bytes still count once");
  const key = m.unknownBlocks[0].components[0].keys.pop();
  assert.ok(estimateMotionBytes(m, 100) < size, "removing an opaque key reduces the estimate");
  m.unknownBlocks[0].components[0].keys.push(key);
});

test("G1A bounds an unknown block's extent by the next block start", () => {
  const c = constant(5, [0, 1]);
  const file = buildG1A({bones: [
    {boneId: 1, opcode: 102, channels: Array.from({length: 9}, () => [c])},
    {boneId: 0, opcode: 2, channels: [[constant(0), constant(0), constant(0), constant(1)]]}
  ]});
  const m = parseG1A(file);
  assert.equal(m.bones.length, 1);
  const record = m.unknownBlocks[0];
  assert.equal(record.offset, align16(0x34 + 2 * 8));
  const blockBytes = align16(4 + 9 * 8) + 9 * align16(2 * 20);
  assert.equal(record.byteLength, blockBytes);
  assert.ok(record.offset + record.byteLength < file.length, "extent stops at the next block");
});

test("G1A rejects inconsistent opaque curves while keeping the block", () => {
  const cases = [
    curve([0, 1], [[0, 0, 0, NaN], [0, 0, 0, 1]]), // non-finite coefficient
    curve([0, 3], [[0, 0, 0, 1], [0, 0, 0, 1]]),   // time beyond the duration
    curve([1, 0], [[0, 0, 0, 1], [0, 0, 0, 1]])    // unordered times
  ];
  for (const bad of cases) {
    const m = parseG1A(buildG1A({duration: 1, bones: [{boneId: 0, opcode: 102, channels: [[bad]]}]}));
    assert.equal(m.unknownBlocks.length, 1);
    assert.equal(m.unknownBlocks[0].descriptorCount, 1);
    assert.equal(m.unknownBlocks[0].components, null);
  }
});

test("G1A keeps zero-key unknown descriptors opaque", () => {
  const m = parseG1A(buildG1A({bones: [
    {boneId: 0, opcode: 102, channels: [[constant(0, [])]]}
  ]}));
  assert.equal(m.unknownBlocks.length, 1);
  assert.equal(m.unknownBlocks[0].descriptorCount, null);
  assert.equal(m.unknownBlocks[0].components, null);
  assert.ok(m.unknownBlocks[0].byteLength >= 16);
});

test("G1A bounds opaque work with the shared decoded-byte budget", () => {
  // Rejected curves still consume the opaque work budget.
  const times = [0, ...Array(4095).fill(3)];
  const huge = buildG1A({duration: 1, bones: [
    {boneId: 0, opcode: 102, channels: [[constant(1, times)]]}
  ]});
  const unknownBlock = huge.subarray(0x40);
  const known = buildG1A({duration: 1, bones: [
    {boneId: 0, opcode: 2, channels: [[constant(0), constant(0), constant(0), constant(1)]]}
  ]});
  const knownBlock = known.subarray(0x40);
  const crafted = aliases => {
    const count = aliases + 1, blockStart = align16(0x34 + count * 8);
    const knownStart = blockStart + unknownBlock.length;
    const file = Buffer.alloc(knownStart + knownBlock.length);
    huge.copy(file, 0, 0, 0x34);
    file.writeUInt16LE(count, 0x30);
    file.writeUInt16LE(aliases, 0x32);
    for (let i = 0; i < aliases; i++) {
      file.writeUInt32LE(i, 0x34 + i * 8);
      file.writeUInt32LE((blockStart - 0x30) / 16, 0x38 + i * 8);
    }
    file.writeUInt32LE(aliases, 0x34 + aliases * 8);
    file.writeUInt32LE((knownStart - 0x30) / 16, 0x38 + aliases * 8);
    unknownBlock.copy(file, blockStart);
    knownBlock.copy(file, knownStart);
    return file;
  };
  const m = parseG1A(crafted(80));
  assert.equal(m.unknownBlocks.length, 80);
  assert.equal(m.bones.length, 1);
  assert.equal(m.bones[0].tracks.length, 1);
  assert.ok(m.unknownBlocks.every(block => block.components === null));
  // Make the same aliased curve valid. Opaque decoding stops once the shared
  // budget is spent while the mapped block, decoded first, remains available.
  const dataOffset = huge.readUInt32LE(0x40 + 8) * 16;
  for (let i = 0; i < 4096; i++) huge.writeFloatLE(0, 0x40 + dataOffset + 4096 * 16 + i * 4);
  const valid = parseG1A(crafted(80));
  assert.equal(valid.bones[0].tracks.length, 1);
  assert.ok(valid.unknownBlocks[0].components);
  assert.equal(valid.unknownBlocks[79].components, null);
});

test("G1A normalizes raw quaternions when sampling", () => {
  const m = parseG1A(buildG1A({bones: [
    {boneId: 0, opcode: 2, channels: [[constant(1), constant(1), constant(0), constant(0)]]}
  ]}));
  const skeleton = {joints: [{}], mapping: Uint16Array.of(0)};
  const pose = samplePose(m, skeleton, 0);
  assert.deepEqual(pose.get(0).rotation.map(x => Math.round(x * 1e6) / 1e6), [0.707107, 0.707107, 0, 0]);
  assert.deepEqual(normalizeQuaternion([0, 0, 0, 2]), [0, 0, 0, 1]);
  assert.deepEqual(normalizeQuaternion([0, 0, 0, 0]), [0, 0, 0, 1]);
  assert.throws(() => normalizeQuaternion([NaN, 0, 0, 1]), /finite/);
});

test("G1A quaternions keep the stored orientation", () => {
  // Stored 120-degree rotation about (1,1,1)/sqrt(3); its conjugate would be
  // the opposite rotation. G1A uses the same direct convention as G2A.
  const m = parseG1A(buildG1A({bones: [
    {boneId: 0, opcode: 2, channels: [[constant(0.5), constant(0.5), constant(0.5), constant(0.5)]]}
  ]}));
  const pose = samplePose(m, {joints: [{}], mapping: Uint16Array.of(0)}, 0);
  assert.deepEqual([...pose.get(0).rotation], [0.5, 0.5, 0.5, 0.5]);
});

test("G1A converts seconds to frames and re-parameterizes merged components", () => {
  // Component 0 has one segment over [0, 2] s with p(u) = 1 + u; component 1
  // adds a key at 1 s, so the merged grid is [0, 60, 120] frames.
  const m = parseG1A(buildG1A({duration: 2, bones: [
    {boneId: 0, opcode: 4, channels: [
      [curve([0, 2], [[0, 0, 0, 1], [0, 0, 1, 1]]),
       curve([0, 1, 2], [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]),
       constant(0, [0, 2]),
       constant(1, [0, 2])],
      [constant(0, [0, 2]), constant(0, [0, 2]), constant(0, [0, 2])]
    ]}
  ]}));
  assert.equal(m.length, 120);
  const rotation = m.bones[0].tracks[0];
  assert.deepEqual([...rotation.frames], [0, 60, 120]);
  assert.deepEqual([rotation.coefs[0][0][0], rotation.coefs[0][1][0]], [1, 0.5]);
  assert.deepEqual([rotation.coefs[1][0][0], rotation.coefs[1][1][0]], [1.5, 0.5]);
  assert.equal(sampleTrack(rotation, m.length, 30)[0], 1.25);
  assert.equal(sampleTrack(rotation, m.length, 90)[0], 1.75);
});

test("G1A rejects non-finite coefficients and out-of-duration times", () => {
  const bad = buildG1A({bones: [
    {boneId: 0, opcode: 2, channels: [[curve([0, 1], [[0, 0, 0, NaN], [0, 0, 0, 1]]), constant(0), constant(0), constant(1)]]}
  ]});
  assert.throws(() => parseG1A(bad), /non-finite/);
  const late = buildG1A({duration: 1, bones: [
    {boneId: 0, opcode: 2, channels: [[constant(0, [0, 3]), constant(0), constant(0), constant(1)]]}
  ]});
  assert.throws(() => parseG1A(late), /outside the motion duration/);
});

test("G1A uses end-key cubics, handles a zero first time, and holds the endpoint", () => {
  const moving = curve([0, 0.5], [[0, 0, 0, 99], [0, 0, 4, 2]]);
  const zero = constant(0, [0, 1]), one = constant(1, [0, 1]);
  const m = parseG1A(buildG1A({duration: 1, bones: [
    {boneId: 0, opcode: 4, channels: [[zero, zero, zero, one], [moving, zero, zero]]}
  ]}));
  const position = m.bones[0].tracks.find(t => t.channel === POSITION);
  assert.equal(sampleTrack(position, m.length, 0)[0], 2);
  assert.equal(sampleTrack(position, m.length, 15)[0], 4);
  assert.equal(sampleTrack(position, m.length, 30)[0], 6);
  assert.equal(sampleTrack(position, m.length, 45)[0], 6);
  assert.equal(sampleTrack(position, m.length, 60)[0], 6);
});

test("G1A evaluates a first positive-time key over the interval from zero", () => {
  const moving = curve([0.5], [[0, 0, 4, 2]]);
  const zero = constant(0, [0, 1]), one = constant(1, [0, 1]);
  const m = parseG1A(buildG1A({duration: 1, bones: [
    {boneId: 0, opcode: 4, channels: [[zero, zero, zero, one], [moving, zero, zero]]}
  ]}));
  const position = m.bones[0].tracks.find(t => t.channel === POSITION);
  assert.equal(sampleTrack(position, m.length, 15)[0], 4);
  assert.equal(sampleTrack(position, m.length, 45)[0], 6);
});

test("G1A preserves fractional frame boundaries and samples short intervals", () => {
  const moving = curve([0, 0.02, 1], [[0, 0, 0, 0], [0, 0, 6, 0], [0, 0, 0, 6]]);
  const zero = constant(0, [0, 1]), one = constant(1, [0, 1]);
  const m = parseG1A(buildG1A({duration: 1, bones: [
    {boneId: 0, opcode: 4, channels: [[zero, zero, zero, one], [moving, zero, zero]]}
  ]}));
  const position = m.bones[0].tracks.find(t => t.channel === POSITION);
  assert.ok(Math.abs(position.frames[1] - 1.2) < 1e-6);
  assert.ok(Math.abs(sampleTrack(position, m.length, 0.6)[0] - 3) < 1e-6);
  assert.ok(Math.abs(sampleTrack(position, m.length, 1)[0] - 5) < 1e-6);
});

test("G1A admits exactly the calibrated decoded-key capacity", () => {
  // 18 aliased 4x4096-key blocks = 294,912 keys, plus a final block of 4,681
  // (1170+1170+1170+1171). 299,593 keys x 896 B = 268,435,328 B is the last
  // total under the 256 MiB budget; one more key is rejected. This pins the
  // charge and the budget together, so a recalibration must update both the
  // documentation and this test. It is far above the old 262,144-key cap.
  const times = Array.from({length: 4096}, (_, i) => i / 4095);
  const c = constant(0, times);
  const original = buildG1A({bones: [{boneId: 0, opcode: 2, channels: [[c, c, c, c]]}]});
  const partial = last => buildG1A({bones: [{boneId: 1, opcode: 2, channels: [
    [constant(0, Array.from({length: 1170}, (_, i) => i / 1170))],
    [constant(0, Array.from({length: 1170}, (_, i) => i / 1170))],
    [constant(0, Array.from({length: 1170}, (_, i) => i / 1170))],
    [constant(0, Array.from({length: last}, (_, i) => i / last))]
  ]}]});
  const combined = last => {
    const count = 19, blockStart = align16(0x34 + count * 8);
    const originalBlock = original.subarray(0x40);
    const partialBlock = partial(last).subarray(0x40);
    const partialStart = blockStart + originalBlock.length;
    const file = Buffer.alloc(partialStart + partialBlock.length);
    original.copy(file, 0, 0, 0x34);
    file.writeUInt16LE(count, 0x30);
    for (let i = 0; i < 18; i++) {
      file.writeUInt32LE(i, 0x34 + 8 * i);
      file.writeUInt32LE((blockStart - 0x30) / 16, 0x38 + 8 * i);
    }
    file.writeUInt32LE(1, 0x34 + 18 * 8);
    file.writeUInt32LE((partialStart - 0x30) / 16, 0x38 + 18 * 8);
    originalBlock.copy(file, blockStart);
    partialBlock.copy(file, partialStart);
    return file;
  };
  const m = parseG1A(combined(1171));
  assert.equal(m.bones.length, 19);
  assert.throws(() => parseG1A(combined(1172)), /decoded-byte budget/);
});

// Camera blocks: opcode 102 in a dataType-1 payload. All fixtures are synthetic.
const cameraValues = [1, 2, 3, 4, 5, 6, 0.25, Math.PI / 3, 1];
const cameraChannels = (values = cameraValues) => values.map(value => [constant(value, [0, 1])]);

test("G1A recognises opcode-102 camera blocks in a dataType-1 payload", () => {
  const m = parseG1A(buildG1A({dataType: 1, duration: 1, bones: [
    {boneId: 0, opcode: 102, channels: cameraChannels()}
  ]}));
  assert.equal(m.bones.length, 0);
  assert.equal(m.skippedBlocks, 0);
  assert.equal(m.unknownBlocks.length, 0);
  assert.equal(m.cameraTracks.length, 1);
  const track = m.cameraTracks[0];
  assert.equal(track.channel, CAMERA);
  assert.equal(track.boneId, 0);
  assert.equal(track.channels, 9);
  assert.equal(track.keyCount, 18);
  assert.deepEqual(track.componentKeyCounts, Array(9).fill(2));
  const state = sampleCameraTrack(track, m.length, 0);
  assert.deepEqual(state.eye, [1, 2, 3]);
  assert.deepEqual(state.at, [4, 5, 6]);
  assert.equal(state.roll, 0.25);
  assert.ok(Math.abs(state.fov - Math.PI / 3) < 1e-6);
  assert.equal(state.aperture, 1);
  assert.deepEqual(state.up, cameraUp(state.eye, state.at, 0.25));
  // The same bytes without the camera dataType stay an opaque block.
  const opaque = parseG1A(buildG1A({duration: 1, bones: [
    {boneId: 0, opcode: 102, channels: cameraChannels()}
  ]}));
  assert.equal(opaque.cameraTracks.length, 0);
  assert.equal(opaque.unknownBlocks.length, 1);
  assert.equal(opaque.skippedBlocks, 1);
});

test("G1A camera tracks merge per-channel key times and sample them exactly", () => {
  // eye x ramps 0 -> 1 over the clip; at x is a three-key constant; the rest
  // are constants. The merged grid must include the 0.5 s middle key.
  const ramp = curve([0, 1], [[0, 0, 1, 0], [0, 0, 1, 0]]);
  const stepped = constant(5, [0, 0.5, 1]);
  const channels = [[ramp], [stepped], ...Array.from({length: 7}, () => [constant(0, [0, 1])])];
  const m = parseG1A(buildG1A({dataType: 1, duration: 1, bones: [{boneId: 0, opcode: 102, channels}]}));
  const track = m.cameraTracks[0];
  assert.deepEqual([...track.frames], [0, 30, 60]);
  assert.deepEqual(track.componentKeyCounts, [2, 3, 2, 2, 2, 2, 2, 2, 2]);
  assert.equal(track.keyCount, 19);
  assert.equal(sampleTrack(track, m.length, 0)[0], 0);
  assert.ok(Math.abs(sampleTrack(track, m.length, 15)[0] - 0.25) < 1e-6);
  assert.ok(Math.abs(sampleTrack(track, m.length, 45)[0] - 0.75) < 1e-6);
  assert.equal(sampleTrack(track, m.length, 45)[1], 5);
  assert.equal(sampleTrack(track, m.length, 60)[0], 1);
});

test("G1A keeps model and camera tracks from one file independent", () => {
  const zero = constant(0), one = constant(1), two = constant(2);
  const m = parseG1A(buildG1A({dataType: 1, duration: 1, bones: [
    {boneId: 0, opcode: 6, channels: [[one, one, one], [zero, zero, zero, one], [two, two, two]]},
    {boneId: 1, opcode: 102, channels: cameraChannels()}
  ]}));
  assert.equal(m.bones.length, 1);
  assert.equal(m.cameraTracks.length, 1);
  assert.equal(m.unknownBlocks.length, 0);
  const skeleton = {joints: [{}], mapping: Uint16Array.of(0)};
  const pose = samplePose(m, skeleton, 0);
  assert.deepEqual([...pose.get(0).translation], [2, 2, 2]);
  assert.deepEqual([...pose.get(0).scale], [1, 1, 1]);
  assert.equal(pose.has(1), false);
  assert.deepEqual(sampleCameraTrack(m.cameraTracks[0], m.length, 0).eye, [1, 2, 3]);
});

test("G1A keeps malformed camera blocks opaque without losing model tracks", () => {
  const file = buildG1A({dataType: 1, duration: 1, bones: [
    {boneId: 0, opcode: 102, channels: cameraChannels()},
    {boneId: 1, opcode: 2, channels: [[constant(0), constant(0), constant(0), constant(1)]]}
  ]});
  const cameraStart = align16(0x34 + 2 * 8);
  // A data offset beyond the block breaks the camera table.
  const badOffset = Buffer.from(file);
  badOffset.writeUInt32LE(0xFFFFFF, cameraStart + 8);
  const a = parseG1A(badOffset);
  assert.equal(a.cameraTracks.length, 0);
  assert.equal(a.unknownBlocks.length, 1);
  assert.equal(a.unknownBlocks[0].offset, cameraStart);
  assert.equal(a.bones.length, 1);
  // A zero-key channel is not a usable camera track.
  const zeroKey = Buffer.from(file);
  zeroKey.writeUInt32LE(0, cameraStart + 4);
  const b = parseG1A(zeroKey);
  assert.equal(b.cameraTracks.length, 0);
  assert.equal(b.unknownBlocks.length, 1);
  assert.equal(b.bones.length, 1);
});

test("G1A camera tracks are included in the motion memory estimate", () => {
  const m = parseG1A(buildG1A({dataType: 1, bones: [
    {boneId: 0, opcode: 102, channels: cameraChannels()}
  ]}));
  const without = estimateMotionBytes({...m, cameraTracks: []}, 100);
  assert.ok(estimateMotionBytes(m, 100) > without);
});

test("cameraUp rotates the reference up about the view axis by roll", () => {
  assert.deepEqual(cameraUp([0, 0, 5], [0, 0, 0], 0), [0, 1, 0]);
  const turned = cameraUp([0, 0, 5], [0, 0, 0], Math.PI / 2);
  assert.ok(turned.every((x, i) => Math.abs(x - [-1, 0, 0][i]) < 1e-9));
  // Degenerate view axis and non-finite roll keep the reference up.
  assert.deepEqual(cameraUp([1, 2, 3], [1, 2, 3], 1), [0, 1, 0]);
  assert.deepEqual(cameraUp([0, 0, 5], [0, 0, 0], NaN), [0, 1, 0]);
});


// Skeletal blocks are decoded before camera and opaque ones, so a malformed
// camera region cannot starve them even though every decoder now shares one
// file-level byte budget.
test("Malformed camera aliases cannot exhaust the skeletal decoding budget", () => {
  const source=buildG1A({dataType:1,bones:[
    {boneId:0,opcode:102,channels:cameraChannels()},
    {boneId:1,opcode:2,channels:[[constant(0),constant(0),constant(0),constant(1)]]}
  ]});
  const original=0x30+source.readUInt32LE(0x38)*16;
  const model=0x30+source.readUInt32LE(0x40)*16;
  const count=3642, start=align16(0x34+count*8);
  const file=Buffer.alloc(start+source.length-original);
  source.copy(file,0,0,0x34);file.writeUInt16LE(count,0x30);
  source.copy(file,start,original);
  for(let i=0;i<count-1;i++){
    file.writeUInt32LE(0,0x34+i*8);
    file.writeUInt32LE((start-0x30)/16,0x38+i*8);
  }
  file.writeUInt32LE(1,0x34+(count-1)*8);
  file.writeUInt32LE((start+model-original-0x30)/16,0x38+(count-1)*8);
  // Corrupt the last channel after eight valid channels have been decoded.
  const lastOffset=file.readUInt32LE(start+8+8*8)*16;
  file.writeFloatLE(NaN,start+lastOffset);
  const motion=parseG1A(file);
  assert.equal(motion.cameraTracks.length,0);
  assert.equal(motion.bones.length,1);
  assert.equal(motion.bones[0].tracks.length,1);
});


test("G1A shares one decoded-byte budget between camera and opaque blocks", () => {
  // Eight camera aliases (8 x 9 x 4096 = 294,912 keys x 896 B) leave less than
  // one 4096-key opaque curve. With per-category budgets the opaque block
  // would have decoded from its own allowance; now it stays raw.
  const times = Array.from({length: 4096}, (_, i) => i / 4095);
  const camera = buildG1A({dataType: 1, bones: [
    {boneId: 0, opcode: 102, channels: Array.from({length: 9}, () => [constant(0, times)])}
  ]});
  const opaque = buildG1A({bones: [
    {boneId: 1, opcode: 8, channels: Array.from({length: 9}, () => [constant(0, times)])}
  ]});
  const count = 9, blockStart = align16(0x34 + count * 8);
  const cameraBlock = camera.subarray(0x40), opaqueBlock = opaque.subarray(0x40);
  const opaqueStart = blockStart + cameraBlock.length;
  const file = Buffer.alloc(opaqueStart + opaqueBlock.length);
  camera.copy(file, 0, 0, 0x34);
  file.writeUInt8(1, 0x0C);
  file.writeUInt16LE(count, 0x30);
  for (let i = 0; i < 8; i++) {
    file.writeUInt32LE(0, 0x34 + 8 * i);
    file.writeUInt32LE((blockStart - 0x30) / 16, 0x38 + 8 * i);
  }
  file.writeUInt32LE(1, 0x34 + 8 * 8);
  file.writeUInt32LE((opaqueStart - 0x30) / 16, 0x38 + 8 * 8);
  cameraBlock.copy(file, blockStart);
  opaqueBlock.copy(file, opaqueStart);
  const m = parseG1A(file);
  assert.equal(m.cameraTracks.length, 8);
  assert.equal(m.unknownBlocks.length, 1);
  assert.equal(m.unknownBlocks[0].descriptorCount, 9);
  assert.equal(m.unknownBlocks[0].components, null);
});

// ---- Real corpus: read the private extraction in place, skip when absent ----
const CORPUS = process.env.EIGETSU_G1A_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
const REAL_MOTIONS = [
  // First file over the old 262,144-key cap (278,619 keys): 1001 bones, all op-6.
  {file: join(CORPUS, "b6e28c40", "0x839e96b5", "0000007f9080_c2b92eaa.g1a"),
   bones: 1001, tracks: 3003, keys: 278619},
  // Second file over the old cap (274,536 keys): 1000 bones, all op-6.
  {file: join(CORPUS, "b6e28c40", "0x839e96b5", "000000c52060_855e67e8.g1a"),
   bones: 1000, tracks: 3000, keys: 274536}
];
for (const real of REAL_MOTIONS) {
  test(`real corpus: ${basename(real.file)} decodes completely under the byte budget`,
    {skip: !existsSync(real.file) ? "extraction not present" : false, timeout: 120000}, () => {
      const m = parseG1A(readFileSync(real.file));
      assert.equal(m.bones.length, real.bones);
      let tracks = 0, keys = 0;
      for (const bone of m.bones) for (const track of bone.tracks) { tracks++; keys += track.keyCount; }
      assert.equal(tracks, real.tracks);
      assert.equal(keys, real.keys);
    });
}
