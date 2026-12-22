// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .kscl (LCSK) UI node trees.
//
// Verified structure (319 files; see verification/kscl-structure-2026-12-21.md):
// - 0x50-byte header: "LCSK", ASCII version "0600" or "1600", u32 file size,
//   u32 record count, ... u32 @0x14 whose low u16 is the node count.
// - Records from 0x50, chained by their leading size word:
//   {u32 size, u32 a, u32 b, u16 type, u16 count, u32 headerSize=0x1c,
//   u32 c, u32 z} followed by section A (a bytes) and section B (b bytes);
//   size == 0x1c + a + b. The last record of every file declares 4 bytes
//   past EOF (a writer quirk, kept as a field, not an error).
//   The decode report's table lists the +12/+14 pair as count/type; the
//   corpus census {type 0: 319, type 1: 899, type 2: 638, type 8: 319} and
//   the name-table count equality only hold with type at +12 and count at +14,
//   so that is the order used here.
// - The one type-8 record is the node table. Section A is a preorder list of
//   node entries: a 22-word core plus appended components (word [13] low u16).
//   Each non-final entry ends with the self-index word (k, k); the final entry
//   has no following entry and consumes the rest of section A. Section B
//   starts with the name table {u32 count, u32 blockSize, u32 0,
//   u32 offsets[count-1], {u32 len, bytes} x count, u32 5, u32 terminator}.
//
// Only fields with local evidence are named. Word [10] is a u16 (width,
// height) pair, words [1]/[2] are pixel offsets from the parent anchor (y-up),
// [6]/[7] a sin/cos rotation and [8]/[9] scale factors (Strongly supported);
// word [11] high u16 is the explicit parent index (Verified) and its low u16 a
// 3x3 anchor grid enum, [12] high u16 is the child count and [13] low u16 the
// component count (Verified). The exact anchor application and transform
// composition are Hypothesis and live in kscl-layout.js, not here.

const MAGIC = "LCSK";
const HEADER = 0x50;
const RECORD_HEADER = 0x1c;
const CORE_WORDS = 22;
const MAX_RECORDS = 65536;
const VERSIONS = new Set(["0600", "1600"]);

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid KSCL binary range.");
  }
}
function tag(v, at, length, end) {
  span(v, at, length, end);
  let text = "";
  for (let i = 0; i < length; i++) text += String.fromCharCode(v.getUint8(at + i));
  return text;
}
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
// Interpret one stored u32 word as a little-endian f32.
const FLOAT_WORD = new DataView(new ArrayBuffer(4));
function f32(word) { FLOAT_WORD.setUint32(0, word, true); return FLOAT_WORD.getFloat32(0, true); }

// Walk the record chain. Every record carries its section sizes, and the last
// record may declare 4 bytes past EOF (the verified writer quirk).
function readRecords(v, expectedCount) {
  const records = [];
  let at = HEADER, overshoot = 0;
  while (at < v.byteLength) {
    span(v, at, RECORD_HEADER);
    const size = u32(v, at), a = u32(v, at + 4), b = u32(v, at + 8);
    const type = u16(v, at + 12), count = u16(v, at + 14);
    const headerSize = u32(v, at + 16), c = u32(v, at + 20), z = u32(v, at + 24);
    if (headerSize !== RECORD_HEADER) throw new Error("Unsupported KSCL record header size " + headerSize + ".");
    if (size !== RECORD_HEADER + a + b) {
      throw new Error("KSCL record at 0x" + at.toString(16) + " size " + size + " does not match 0x1c + " + a + " + " + b + ".");
    }
    let end = at + size;
    if (end > v.byteLength) {
      if (end !== v.byteLength + 4) throw new Error("KSCL record at 0x" + at.toString(16) + " runs past the end of the file.");
      overshoot = end - v.byteLength;
      end = v.byteLength;
    }
    records.push({index: records.length, offset: at, size, a, b, type, count, headerSize, c, z});
    if (records.length > expectedCount) break;
    at = end;
  }
  if (records.length !== expectedCount) {
    throw new Error("KSCL header declares " + expectedCount + " records but " + records.length + " were walked.");
  }
  return {records, overshoot};
}

// Parse a .kscl payload into a node-tree listing. Every offset and span is
// checked against the file; fields the decode did not identify stay raw.
export function parseKSCL(input) {
  const v = viewOf(input);
  span(v, 0, HEADER);
  if (tag(v, 0, 4) !== MAGIC) throw new Error("Expected a KSCL (LCSK) node-tree file.");
  const version = tag(v, 4, 4);
  if (!VERSIONS.has(version)) throw new Error('Unsupported KSCL version "' + version + '".');
  const declaredSize = u32(v, 8);
  if (declaredSize !== v.byteLength) {
    throw new Error("KSCL header size " + declaredSize + " does not match the file length " + v.byteLength + ".");
  }
  const recordCount = u32(v, 0x0c);
  if (recordCount > MAX_RECORDS) throw new Error("KSCL record count exceeds the viewer limit.");
  const nodeCount = u32(v, 0x14) & 0xffff;
  const headerWords = Array.from({length: HEADER / 4}, (_, i) => u32(v, i * 4));
  const warnings = [];
  const {records, overshoot} = readRecords(v, recordCount);
  const typeCensus = {};
  for (const record of records) typeCensus[record.type] = (typeCensus[record.type] ?? 0) + 1;

  const nodeRecords = records.filter(record => record.type === 8);
  if (nodeRecords.length !== 1) {
    throw new Error("Expected exactly one KSCL node-table record (type 8), found " + nodeRecords.length + ".");
  }
  const nodeRecord = nodeRecords[0];
  if (nodeRecord.count !== nodeCount) {
    throw new Error("KSCL node count " + nodeCount + " at header @0x14 does not match the node-table record count " + nodeRecord.count + ".");
  }
  const sectionA = nodeRecord.offset + RECORD_HEADER;
  const sectionB = sectionA + nodeRecord.a;
  if (sectionB > v.byteLength) throw new Error("KSCL node-table record has no name section.");
  if (nodeRecord.a % 4) throw new Error("KSCL node-table section A is not word-aligned.");
  let sectionBSize = nodeRecord.b;
  if (sectionB + sectionBSize > v.byteLength) {
    // Same 4-byte writer quirk if the node table happens to be the last record.
    if (sectionB + sectionBSize !== v.byteLength + 4) throw new Error("KSCL node-table section B runs past the end of the file.");
    sectionBSize = v.byteLength - sectionB;
    warnings.push("The node-table record declares 4 bytes past the end of the file (last-record writer quirk).");
  }

  // Node entries: 22-word core, then appended components. A non-final entry
  // ends at its self-index word followed by the next entry's leading 1.
  const words = nodeRecord.a / 4;
  const nodes = [];
  let at = 0, leftover = 0;
  while (nodes.length < nodeRecord.count && at < words) {
    const ordinal = nodes.length + 1;
    const expected = ((ordinal << 16) | ordinal) >>> 0;
    const remaining = words - at;
    let end = -1, selfIndex = false;
    if (ordinal < nodeRecord.count) {
      for (let i = at + CORE_WORDS - 1; i < words; i++) {
        if (u32(v, sectionA + i * 4) === expected &&
            (i + 1 === words || u32(v, sectionA + (i + 1) * 4) === 1)) { end = i + 1; selfIndex = true; break; }
      }
      if (end < 0) {
        warnings.push("Node entry " + ordinal + " of " + nodeRecord.count + " has no self-index; the node table is truncated.");
        end = words;
      }
    } else {
      // No following entry delimits the final one: it consumes the rest of A.
      end = words;
      selfIndex = u32(v, sectionA + (words - 1) * 4) === expected;
    }
    const available = Math.min(CORE_WORDS, end - at);
    const core = new Uint32Array(CORE_WORDS);
    for (let i = 0; i < available; i++) core[i] = u32(v, sectionA + (at + i) * 4);
    const word = i => i < available ? core[i] : 0;
    const truncated = available < CORE_WORDS;
    if (!truncated && core[0] !== 1) warnings.push("Node entry " + ordinal + " does not start with 1.");
    if (truncated) warnings.push("Node entry " + ordinal + " is truncated (" + available + " of " + CORE_WORDS + " core words).");
    const parentIndex = available > 11 ? word(11) >>> 16 : 0xffff;
    nodes.push({index: nodes.length, ordinal, wordOffset: at, wordCount: end - at,
      name: null, depth: 0, childCount: word(12) >>> 16, componentCount: word(13) & 0xffff,
      parent: parentIndex === 0xffff ? null : parentIndex,
      size: available > 10 ? [word(10) & 0xffff, word(10) >>> 16] : null,
      offset: available > 2 ? [f32(word(1)), f32(word(2))] : null,
      rotation: available > 7 ? {sin: f32(word(6)), cos: f32(word(7))} : null,
      scale: available > 9 ? [f32(word(8)), f32(word(9))] : null,
      anchorCode: available > 11 ? word(11) & 0xffff : null,
      core, selfIndex, truncated});
    at = end;
  }
  if (nodes.length < nodeRecord.count) {
    warnings.push("The node table declares " + nodeRecord.count + " entries but only " + nodes.length + " could be read.");
  } else if (at < words) {
    leftover = words - at;
    warnings.push("The node table has " + leftover + " trailing words after the last entry.");
  }

  // Name table: count, blockSize, 0, offsets[count-1], names, terminator.
  if (sectionBSize < 16) throw new Error("KSCL name section is too small.");
  const nameCount = u32(v, sectionB, sectionB + sectionBSize);
  if (nameCount !== nodeRecord.count) {
    throw new Error("KSCL name-table count " + nameCount + " does not match the node-table record count " + nodeRecord.count + ".");
  }
  if (u32(v, sectionB + 8, sectionB + sectionBSize) !== 0) throw new Error("KSCL name-table reserved word is not zero.");
  const blockSize = u32(v, sectionB + 4, sectionB + sectionBSize);
  const offsets = [];
  let q = sectionB + 12;
  for (let i = 0; i < nameCount - 1; i++) offsets.push(u32(v, q + i * 4, sectionB + sectionBSize));
  const offsetCount = Math.max(0, nameCount - 1);
  q += offsetCount * 4;
  const names = [];
  let cumulative = 0, printable = true;
  for (let i = 0; i < nameCount; i++) {
    const length = u32(v, q, sectionB + sectionBSize);
    if (q + 4 + length > sectionB + sectionBSize) throw new Error("KSCL name " + i + " runs past the name section.");
    if (i > 0 && offsets[i - 1] !== cumulative) throw new Error("KSCL name offset " + (i + 1) + " does not match the cumulative name length.");
    let name = "";
    for (let k = 0; k < length; k++) {
      const code = v.getUint8(q + 4 + k);
      if (code < 0x20 || code > 0x7e) printable = false;
      name += String.fromCharCode(code);
    }
    names.push(name);
    cumulative += 4 + length;
    q += 4 + length;
  }
  if (q + 8 > sectionB + sectionBSize) throw new Error("KSCL name section ends before its terminator.");
  const terminator = [u32(v, q, sectionB + sectionBSize), u32(v, q + 4, sectionB + sectionBSize)];
  const formula = 8 + 4 * offsetCount + cumulative + 8;
  if (blockSize !== formula) {
    throw new Error("KSCL name block size " + blockSize + " does not match the decoded formula " + formula + ".");
  }
  // blockSize counts the two leading words, the offsets, the names and the
  // 8-byte terminator, but not the reserved u32 at +8 (Verified formula).
  if (blockSize + 4 > sectionBSize) throw new Error("KSCL name block is larger than its section.");
  if (!printable) warnings.push("Some KSCL node names contain non-printable bytes.");
  if (terminator[0] !== 5) warnings.push("KSCL name-table terminator starts with " + terminator[0] + ", not the observed 5.");
  const trailingBytes = sectionBSize - blockSize - 4;
  for (const node of nodes) node.name = names[node.index] ?? null;

  // Preorder tree: the child count of entry k says how many following entries
  // are its children. A valid tree consumes every entry and has one root.
  const children = nodes.map(() => []);
  const roots = [];
  const stack = [];
  let childSum = 0, maxDepth = 0;
  for (const node of nodes) {
    while (stack.length && stack[stack.length - 1].remaining === 0) stack.pop();
    if (stack.length) {
      const parent = stack[stack.length - 1];
      children[parent.index].push(node.index);
      node.depth = parent.node.depth + 1;
      parent.remaining--;
    } else {
      roots.push(node.index);
      node.depth = 0;
    }
    maxDepth = Math.max(maxDepth, node.depth);
    childSum += node.childCount;
    stack.push({index: node.index, node, remaining: node.childCount});
  }
  const expectedSum = Math.max(0, nodes.length - 1);
  if (childSum !== expectedSum) {
    warnings.push("Node child counts sum to " + childSum + ", expected " + expectedSum + " for " + nodes.length +
      " nodes; the preorder tree is inconsistent (likely a truncated tail).");
  }
  if (roots.length > 1) warnings.push("The node table has " + roots.length + " roots, not one.");
  for (const node of nodes) node.children = children[node.index];

  return {kind: "kscl", format: "KSCL", version,
    header: {words: headerWords, size: declaredSize, recordCount, nodeCount},
    records, lastRecordOvershoot: overshoot, typeCensus,
    nodeTable: {recordIndex: nodeRecord.index, count: nodeRecord.count,
      sectionABytes: nodeRecord.a, sectionBBytes: sectionBSize,
      names, nameBlockSize: blockSize, nameOffsets: offsets, nameTerminator: terminator,
      trailingBytes, nodeWords: words, leftoverWords: leftover},
    nodes, roots,
    counts: {records: records.length, nodes: nodes.length, declaredNodes: nodeRecord.count, maxDepth},
    warnings, view: v};
}

// The source buffer is retained by view; each node keeps its 22-word core.
export function estimateKSCLBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 512 +
    (data.records?.length ?? 0) * 160 +
    // Account for node objects, typed-array cores, child arrays, the decoded
    // offset/rotation/scale/anchor fields and references.
    (data.nodes?.length ?? 0) * (CORE_WORDS * 4 + 760) +
    (data.nodeTable?.names ?? []).reduce((total, name) => total + 64 + name.length * 2, 0) +
    (data.nodeTable?.nameOffsets?.length ?? 0) * 8;
}
