// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1A, normalizeQuaternion} from "../src/g1a.js";
import {sampleTrack, samplePose, ROTATION, POSITION, SCALE} from "../src/motion.js";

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
function buildG1A({duration = 1, bones = [], magic = "_A1G", version = "2400", count = bones.length, directoryOffset} = {}) {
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

test("G1A infers op-4 channels and skips unknown opcodes", () => {
  const zero = constant(0), one = constant(1), big = constant(50);
  const m = parseG1A(buildG1A({bones: [
    {boneId: 0, opcode: 4, channels: [[zero, zero, zero, one], [big, big, big]]},
    {boneId: 1, opcode: 102, channels: []}
  ]}));
  assert.equal(m.skippedBlocks, 1);
  assert.equal(m.bones.length, 1);
  assert.deepEqual(m.bones[0].tracks.map(t => t.channel), [ROTATION, POSITION]);
  assert.deepEqual(sampleTrack(m.bones[0].tracks[1], m.length, 0), [50, 50, 50]);
});

test("G1A normalizes raw quaternions when sampling", () => {
  const m = parseG1A(buildG1A({bones: [
    {boneId: 0, opcode: 2, channels: [[constant(1), constant(1), constant(0), constant(0)]]}
  ]}));
  const skeleton = {joints: [{}], mapping: Uint16Array.of(0)};
  const pose = samplePose(m, skeleton, 0);
  assert.deepEqual(pose.get(0).rotation.map(x => Math.round(x * 1e6) / 1e6), [-0.707107, -0.707107, 0, 0]);
  assert.deepEqual(normalizeQuaternion([0, 0, 0, 2]), [0, 0, 0, 1]);
  assert.deepEqual(normalizeQuaternion([0, 0, 0, 0]), [0, 0, 0, 1]);
  assert.throws(() => normalizeQuaternion([NaN, 0, 0, 1]), /finite/);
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

test("G1A bounds total decoded keys when directory entries alias", () => {
  const times = Array.from({length: 4096}, (_, i) => i / 4095);
  const c = constant(0, times);
  const original = buildG1A({bones: [{boneId: 0, opcode: 2, channels: [[c, c, c, c]]}]});
  const count = 17, blockStart = align16(0x34 + count * 8);
  const header = Buffer.alloc(blockStart);
  original.copy(header, 0, 0, 0x34);
  header.writeUInt16LE(count, 0x30);
  for (let i = 0; i < count; i++) {
    header.writeUInt32LE(i, 0x34 + 8 * i);
    header.writeUInt32LE((blockStart - 0x30) / 16, 0x38 + 8 * i);
  }
  assert.throws(() => parseG1A(cat(header, original.subarray(0x40))), /total key limit/);
});
