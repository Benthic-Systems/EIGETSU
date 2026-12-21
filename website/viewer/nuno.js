// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for the G1M NUNO (ONUN) cloth chunk.
//
// Verified container (Fate/Samurai Remnant extraction, 222 distinct payloads;
// see verification/nuno-chunk-survey-2026-12-20.md):
//
//   char[4] "ONUN", char[4] version ("3300" | "4300" | "5300"), u32 chunkSize,
//   u32 sectionCount,
//   per section: u32 sectionType (0x00030003 | 0x00030004 | 0x00030005),
//     u32 sectionSize (from this word to the section end), u32 subCount,
//     sub-sections ...
//
// What each section decodes to:
//   0x00030003 - header, an opaque parameter block, control points, influence
//     records, then the tail arrays. The tail is decoded only when the documented
//     array sizes consume it exactly; the 12-byte entries are
//     {u32 indexA, u32 indexB, f32 distance}: point-pair distance limits, where
//     indexA/indexB are control-point indices of this sub-section and distance is
//     the geodesic path length between them over the driver-mesh edges
//     (Verified: 7,745 of 7,747 corpus entries equal the path length within 1e-6
//     and all 7,747 index pairs are in range; see
//     verification/cloth-collision-semantics-2026-12-21.md). They are not
//     spheres or colliders - the earlier "radius" reading is Disproven - and the
//     engine's use of the list stays Unknown.
//   0x00030004 - header, solver parameter block, 3x3 frame, control points
//     {pos[3], w, f4, fraction, length} (fraction and length are Verified), then
//     typed blocks {u16 3, u16 declaredSize, u32 4, u32 count, count x (u32, f32)}
//     whose declared size is 4 larger than the stored bytes (writer quirk).
//   0x00030005 - the shared prefix plus cloth solver grid objects. For version
//     5300 the entries start 4 bytes after the shared prefix (one extra header
//     word), and each entry carries its own parent-bone pair, an entry id, a
//     subset flag and a LOD count. The LOD0 control-point records double as the
//     cloth control points the NUN mesh submeshes index. A grid is a
//     w x r rectangle of 44-byte node records
//     {f32 pos[3], f32 normal[3], i32 left, right, down, up, i32 flag}
//     (link arithmetic Verified over 1,268 corpus grids). Each node block is
//     followed by V 32-byte per-node records: four f32 blend weights
//     (Strongly supported), a u32 count-like field (Hypothesis: it is the
//     number of nonzero weights - it equals that count in 88% of 45,478
//     records), four u8 index values (index space Unknown; see
//     research/cloth-anchoring-2026-12-21.md) and eight zero bytes
//     (Verified).
//
//     After those records come mixed index lists, the 12-byte distance
//     records and a trailer. Only the parts that validate against the grid
//     arithmetic are decoded (see decodeGridArrays below): the structural
//     edge run, the quad-diagonal entries, bend entries, and the distance
//     list {u32 node, u32 anchor, f32 d} whose field structure is Verified and
//     whose d is the rest geodesic (Strongly supported, cloth-c0). The rest of
//     the object arrays stay explicit Unknown spans, and the per-run
//     multiplicative factor carried by some stored d values is Unknown and is
//     never applied.
//
// Every byte of the chunk is either decoded or covered by an Unknown span.
// Spans carry chunk-relative offsets. Sub-section boundaries are not stored:
// for 0x00030004 the next sub-section is located by its self-consistent header
// (paramBlockSize 156 in the corpus) and the gap is flagged Unknown.

const MAGIC = "ONUN";
const VERSIONS = new Set(["3300", "4300", "5300"]);
const SECTION_TYPES = new Map([
  [0x00030003, "NUNO3"],
  [0x00030004, "NUNO4"],
  [0x00030005, "NUNO5"]
]);
const MAX_SECTIONS = 64;
const MAX_SUBS = 4096;
const MAX_POINTS = 65536;
const MAX_PARAM_BLOCK = 65536;
const MAX_BLOCK_ENTRIES = 65536;
const MAX_TOTAL_POINTS = 65536;
const MAX_TOTAL_SUBS = 4096;
const MAX_TOTAL_BLOCKS = 16384;
const MAX_TOTAL_BLOCK_ENTRIES = 65536;
const MAX_TOTAL_PARAMS = 262144;
const TYPED_BLOCK_TYPE = 3;
const TYPED_BLOCK_SUBTYPE = 4;
// NUNO5 cloth grid objects: 44-byte nodes over a w x r rectangle. Widths 2-31
// and rows 3-57 are the surveyed maximum: an uncapped read-only scan of 219
// distinct ONUN payloads found 1,268 grids (1,139 at w <= 8, r <= 18 plus 129
// wider ones), and every one passed the rectangle arithmetic, reciprocity,
// finite/bounded positions, unit-ish normals and 0/1 flag checks - including
// 31x15 and 5x57 grids. The wider grids sit in the same NUNO5 sub-sections as
// narrow ones (never in separate objects), so the old 8/18 bound was a survey
// limit, not a format limit. These caps remain as DoS bounds only; the work is
// bounded by MAX_TOTAL_GRIDS and MAX_TOTAL_GRID_NODES.
// Rows range from 2 to 57 in the corpus; the decoder conservatively requires at
// least 3 rows because 2-row grids were not part of the validated survey set.
// They pass the same structural checks, so they stay Unknown rather than being
// misparsed.
const GRID_NODE_BYTES = 44;
const GRID_MIN_WIDTH = 2;
const GRID_MAX_WIDTH = 31;
const GRID_MIN_ROWS = 3;
const GRID_MAX_ROWS = 57;
const MAX_GRID_COORDINATE = 1e9;
const MAX_TOTAL_GRIDS = 1024;
const MAX_TOTAL_GRID_NODES = 65536;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid NUNO binary range.");
  }
}
function tag(v, at, end) {
  span(v, at, 4, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function i32(v, at, end) { span(v, at, 4, end); return v.getInt32(at, true); }
function f32(v, at, end) { span(v, at, 4, end); return v.getFloat32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex = n => "0x" + n.toString(16).padStart(8, "0");
function warn(warnings, message) {
  if (warnings.length < 16) warnings.push(message);
  else if (warnings.length === 16) warnings.push("Additional NUNO warnings omitted.");
}

function resolveBone(id, mapping) {
  if (id === 0xffff) return {local: null, state: "absent"};
  if (id < 0 || !mapping || id >= mapping.length) return {local: null, state: "outOfRange"};
  const local = mapping[id];
  return local === 0xffff ? {local: null, state: "absent"} : {local, state: "resolved"};
}

// Read a sub-section header shared by 0x00030003/4/5.
function subHeader(v, q, end) {
  span(v, q, 12, end);
  return {parentA: u16(v, q, end), parentB: u16(v, q + 2, end),
    controlPointCount: limited(u32(v, q + 4, end), MAX_POINTS, "NUNO control point count"),
    unknownSectionCount: limited(u32(v, q + 8, end), MAX_POINTS, "NUNO unknown section count")};
}

function parseNuno3(v, q, end, base, mapping, warnings) {
  const header = subHeader(v, q, end);
  span(v, q, 44, end);
  const words = Array.from({length: 5}, (_, i) => i32(v, q + 12 + i * 4, end));
  // The survey's seek word and one Unknown word sit between the five counts and
  // the parameter block size. No non-zero seek region was observed.
  const seekSize = u32(v, q + 32, end);
  const unknownWord = u32(v, q + 36, end);
  const blockSize = u32(v, q + 40, end);
  span(v, q + 40, blockSize, end);
  const blockSpan = {offset: q + 40 - base, length: blockSize, reason: "NUNO3 parameter block; meaning Unknown"};
  const pointsAt = q + 40 + blockSize;
  const count = header.controlPointCount;
  span(v, pointsAt, count * 16, end);
  const points = [];
  let badWeight = 0;
  for (let i = 0; i < count; i++) {
    const at = pointsAt + i * 16;
    const position = [f32(v, at, end), f32(v, at + 4, end), f32(v, at + 8, end)];
    if (!position.every(Number.isFinite)) throw new Error("NUNO3 control point " + i + " has a non-finite position.");
    const weight = f32(v, at + 12, end);
    if (weight !== 1) badWeight++;
    points.push({position, weight});
  }
  if (badWeight) warn(warnings,badWeight + " NUNO3 control point weight" + (badWeight === 1 ? " is" : "s are") + " not 1; the point offset may be Wrong.");
  const influencesAt = pointsAt + count * 16;
  span(v, influencesAt, count * 24, end);
  const influences = [];
  let outOfRange = 0;
  for (let i = 0; i < count; i++) {
    const at = influencesAt + i * 24;
    const record = {p1: i32(v, at, end), p2: i32(v, at + 4, end), p3: i32(v, at + 8, end), p4: i32(v, at + 12, end),
      p5: f32(v, at + 16, end), p6: f32(v, at + 20, end)};
    for (const x of [record.p1, record.p2, record.p3, record.p4]) if (x !== -1 && (x < 0 || x >= count)) outOfRange++;
    influences.push(record);
  }
  if (outOfRange) warn(warnings,outOfRange + " NUNO3 influence index" + (outOfRange === 1 ? " is" : "es are") + " outside the control point list.");
  const tail = influencesAt + count * 24;
  const sub = {index: 0, section: "NUNO3", offset: q - base, ...header, words, seekSize, unknownWord, blockSize, blockSpan,
    points, influences, distanceLimits: [], unknownSpans: [blockSpan], warnings: []};
  const bone = resolveBone(header.parentA, mapping);
  sub.parentLocal = bone.local; sub.parentState = bone.state;
  // The tail arrays: the documented reading that lands exactly on the section
  // end is unknownSectionCount * 48, words[2] * 8 and words[3] * 12 with the
  // 12-byte point-pair distance limits last.
  const expected = header.unknownSectionCount * 48 + Math.max(0, words[2]) * 8 + Math.max(0, words[3]) * 12;
  const nonNegative = words.every(x => x >= 0);
  if (tail + expected === end && nonNegative) {
    let p = tail;
    if (header.unknownSectionCount) sub.unknownSpans.push({offset: p - base, length: header.unknownSectionCount * 48, reason: "NUNO3 opaque 48-byte sections"});
    p += header.unknownSectionCount * 48;
    if (words[2]) sub.unknownSpans.push({offset: p - base, length: words[2] * 8, reason: "NUNO3 tail array; meaning Unknown"});
    p += words[2] * 8;
    for (let i = 0; i < words[3]; i++) {
      // {indexA, indexB, distance}: the two are control-point indices and the
      // float is the geodesic path length between them (Verified meaning; the
      // engine's use of the pair list is Unknown).
      sub.distanceLimits.push({indexA: u32(v, p, end), indexB: u32(v, p + 4, end), distance: f32(v, p + 8, end)});
      p += 12;
    }
    sub.tailDecoded = true;
  } else {
    sub.unknownSpans.push({offset: tail - base, length: end - tail, reason: "NUNO3 tail does not match the verified array sizes"});
    sub.tailDecoded = false;
  }
  return sub;
}

function typedBlockAt(v, p, end, budget) {
  if (p + 12 > end) return null;
  const type = u16(v, p, end), declared = u16(v, p + 2, end);
  const subtype = u32(v, p + 4, end), count = u32(v, p + 8, end);
  if (type !== TYPED_BLOCK_TYPE || subtype !== TYPED_BLOCK_SUBTYPE ||
      count > MAX_BLOCK_ENTRIES || declared !== 16 + 8 * count || p + 12 + 8 * count > end) return null;
  limited(++budget.blocks, MAX_TOTAL_BLOCKS, "NUNO total typed block count");
  budget.entries = limited(budget.entries + count, MAX_TOTAL_BLOCK_ENTRIES, "NUNO total typed entry count");
  const entries = [];
  for (let i = 0; i < count; i++) {
    const at = p + 12 + i * 8;
    entries.push({index: u32(v, at, end), value: f32(v, at + 4, end)});
  }
  return {type, declaredSize: declared, subtype, count, entries, offset: p, length: 12 + 8 * count};
}

function parseNuno4(v, q, end, base, mapping, warnings, budget) {
  const header = subHeader(v, q, end);
  span(v, q, 44, end);
  const headerWords = Array.from({length: 7}, (_, i) => u32(v, q + 12 + i * 4, end));
  const paramBlockSize = limited(u32(v, q + 40, end), MAX_PARAM_BLOCK, "NUNO4 parameter block size");
  span(v, q + 44, paramBlockSize, end);
  budget.params = limited(budget.params + Math.floor(paramBlockSize / 4), MAX_TOTAL_PARAMS, "NUNO total parameter count");
  const params = [];
  for (let i = 0; i + 4 <= paramBlockSize; i += 4) params.push(f32(v, q + 44 + i, end));
  const frameAt = q + 44 + paramBlockSize;
  span(v, frameAt, 36, end);
  const frame = Array.from({length: 9}, (_, i) => f32(v, frameAt + i * 4, end));
  // The survey read the frame as an orthonormal basis (Strongly supported);
  // a deviating matrix is kept and warned about instead of rejected.
  const rows = [0, 1, 2].map(r => frame.slice(r * 3, r * 3 + 3));
  const frameLength = rows.map(row => Math.hypot(...row));
  const frameDot = Math.abs(rows[0][0] * rows[1][0] + rows[0][1] * rows[1][1] + rows[0][2] * rows[1][2])
    + Math.abs(rows[0][0] * rows[2][0] + rows[0][1] * rows[2][1] + rows[0][2] * rows[2][2])
    + Math.abs(rows[1][0] * rows[2][0] + rows[1][1] * rows[2][1] + rows[1][2] * rows[2][2]);
  if (frameLength.some(x => Math.abs(x - 1) > 1e-2) || frameDot > 1e-2) {
    warn(warnings,"NUNO4 frame is not an orthonormal basis; it is listed as stored.");
  }
  if (paramBlockSize % 4) warn(warnings,"NUNO4 parameter block has " + (paramBlockSize % 4) + " trailing byte(s) not read as floats.");
  const pointsAt = frameAt + 36, count = header.controlPointCount;
  span(v, pointsAt, count * 28, end);
  const points = [];
  let badWeight = 0, badFraction = 0, badLength = 0;
  for (let i = 0; i < count; i++) {
    const at = pointsAt + i * 28;
    const position = [f32(v, at, end), f32(v, at + 4, end), f32(v, at + 8, end)];
    if (!position.every(Number.isFinite)) throw new Error("NUNO4 control point " + i + " has a non-finite position.");
    const weight = f32(v, at + 12, end);
    const f4 = f32(v, at + 16, end);
    const fraction = f32(v, at + 20, end);
    const length = f32(v, at + 24, end);
    if (weight !== 1) badWeight++;
    if (!(fraction >= 0 && fraction <= 1)) badFraction++;
    if (!(length >= 0)) badLength++;
    points.push({position, weight, f4, fraction, length});
  }
  const sub = {index: 0, section: "NUNO4", offset: q - base, ...header, headerWords, paramBlockSize, params, frame,
    points, typedBlocks: [], unknownSpans: [], warnings: []};
  const bone = resolveBone(header.parentA, mapping);
  sub.parentLocal = bone.local; sub.parentState = bone.state;
  if (badWeight) warn(warnings,badWeight + " NUNO4 control point weight" + (badWeight === 1 ? " is" : "s are") + " not 1.");
  if (badFraction) warn(warnings,badFraction + " NUNO4 chain fraction" + (badFraction === 1 ? " is" : "s are") + " outside [0, 1].");
  if (badLength) warn(warnings,badLength + " NUNO4 segment length" + (badLength === 1 ? " is" : "s are") + " negative.");
  // The trailing region: typed blocks are decoded, everything between them is
  // kept as an Unknown span so every byte is accounted for.
  let p = pointsAt + count * 28, spanStart = p;
  while (p + 12 <= end) {
    const block = typedBlockAt(v, p, end, budget);
    if (block) {
      if (p > spanStart) sub.unknownSpans.push({offset: spanStart - base, length: p - spanStart, reason: "NUNO4 trailing region; layout Unknown"});
      sub.typedBlocks.push({...block, offset: block.offset - base});
      p += block.length;
      spanStart = p;
    } else p += 4;
  }
  if (spanStart < end) sub.unknownSpans.push({offset: spanStart - base, length: end - spanStart, reason: "NUNO4 trailing region; layout Unknown"});
  return sub;
}

// One 44-byte NUNO5 grid node. The four links are row-major indices into the
// same grid; flag is 0 or 1 (a prefix of 1s marks pinned rows - Hypothesis).
function readGridNode(v, at, end) {
  return {
    position: [f32(v, at, end), f32(v, at + 4, end), f32(v, at + 8, end)],
    normal: [f32(v, at + 12, end), f32(v, at + 16, end), f32(v, at + 20, end)],
    left: i32(v, at + 24, end), right: i32(v, at + 28, end),
    down: i32(v, at + 32, end), up: i32(v, at + 36, end),
    flag: i32(v, at + 40, end)
  };
}

// Detect one complete grid at byte offset g, or return null. A candidate must
// have node 0 as the top-left corner, an up-chain fixing the row count, and
// every node matching the rectangle link arithmetic exactly:
//   left  = i-1 (col > 0)      else -1
//   right = i+1 (col < w-1)    else -1
//   down  = i-w (row > 0)      else -1
//   up    = i+w (row < r-1)    else -1
// That arithmetic makes every link reciprocal by construction (a link to a
// neighbour is the neighbour's opposite link), which is what the corpus
// verified: 100% reciprocity over 18,944 directed w = 2 links. Positions must
// be finite, bounded and non-degenerate, normals near unit length and flags 0/1.
function gridAt(v, g, end) {
  if (g + GRID_NODE_BYTES > end) return null;
  const first = readGridNode(v, g, end);
  if (first.left !== -1 || first.right !== 1 || first.down !== -1) return null;
  const width = first.up;
  if (width < GRID_MIN_WIDTH || width > GRID_MAX_WIDTH) return null;
  // Walk the up links of column 0: each must be exactly i + w until the last
  // row's -1, which fixes the row count.
  let rows = 1, at = 0;
  while (g + (at + 1) * GRID_NODE_BYTES <= end) {
    const up = i32(v, g + at * GRID_NODE_BYTES + 36, end);
    if (up === -1) break;
    if (up !== at + width || rows === GRID_MAX_ROWS) return null;
    at = up;
    rows++;
  }
  const count = width * rows;
  if (rows < GRID_MIN_ROWS || g + count * GRID_NODE_BYTES > end) return null;
  const nodes = [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let pinned = 0, prefix = true, seenUnpinned = false, edges = 0;
  for (let i = 0; i < count; i++) {
    const node = readGridNode(v, g + i * GRID_NODE_BYTES, end);
    const row = Math.floor(i / width), col = i % width;
    if (node.left !== (col ? i - 1 : -1) || node.right !== (col < width - 1 ? i + 1 : -1) ||
        node.down !== (row ? i - width : -1) || node.up !== (row < rows - 1 ? i + width : -1)) return null;
    if (!node.position.every(Number.isFinite)) return null;
    if (!node.position.every(x => Math.abs(x) <= MAX_GRID_COORDINATE)) return null;
    const normalLength = Math.hypot(...node.normal);
    if (!(normalLength > 0.9 && normalLength < 1.1)) return null;
    if (node.flag !== 0 && node.flag !== 1) return null;
    if (node.flag) { pinned++; if (seenUnpinned) prefix = false; } else seenUnpinned = true;
    // Count each undirected edge once from its lower endpoint.
    if (node.right >= 0) edges++;
    if (node.up >= 0) edges++;
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], node.position[k]);
      max[k] = Math.max(max[k], node.position[k]);
    }
    nodes.push(node);
  }
  // E = 2V - w - r for a w x r rectangle; the link count must agree.
  if (edges !== 2 * count - width - rows) return null;
  if (!(Math.hypot(...max.map((x, k) => x - min[k])) > 0)) return null;
  return {offset: g, width, rows, nodeCount: count, edgeCount: edges,
    pinnedNodes: pinned, pinnedRows: prefix && pinned % width === 0 ? pinned / width : null,
    nodes};
}

// Scan a NUNO5 body for grid node blocks, left to right. Records are word
// aligned in the corpus, so the scan steps by 4 between candidates.
function scanGrids(v, from, end, base, budget, warnings) {
  const grids = [];
  let p = from;
  while (p + GRID_NODE_BYTES <= end) {
    const grid = gridAt(v, p, end);
    if (!grid) { p += 4; continue; }
    budget.grids = limited(budget.grids + 1, MAX_TOTAL_GRIDS, "NUNO total cloth grid count");
    budget.gridNodes = limited(budget.gridNodes + grid.nodeCount, MAX_TOTAL_GRID_NODES, "NUNO total cloth grid node count");
    grid.offset = p - base;
    grids.push(grid);
    if (grid.pinnedRows === null) {
      warn(warnings, "NUNO5 grid " + grids.length + " flags are not a whole-row prefix; pinned rows Unknown.");
    }
    p += grid.nodeCount * GRID_NODE_BYTES;
  }
  return grids;
}

// One 32-byte per-node record after a grid: {f32 w[4], u32 field, u8 index[4],
// 8 zero bytes}. The weights are Strongly supported as blend weights; the u32
// field is a count-like value (Hypothesis: the number of nonzero weights; it
// equals that count in 88% of the 45,478 measured records and is never above
// 4) and the four index bytes' index space is Unknown. Returns null - and the
// caller keeps the whole block as an Unknown span - when any record breaks the
// measured structure.
const GRID_SKIN_RECORD_BYTES = 32;
function readGridSkinRecords(v, at, count, end) {
  if (count <= 0 || at + count * GRID_SKIN_RECORD_BYTES > end) return null;
  const weights = new Float32Array(count * 4);
  const counts = new Uint32Array(count);
  const indices = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const r = at + i * GRID_SKIN_RECORD_BYTES;
    for (let k = 0; k < 4; k++) {
      const w = v.getFloat32(r + k * 4, true);
      if (!Number.isFinite(w) || w < 0 || w > 1 + 1e-4) return null;
      weights[i * 4 + k] = w;
    }
    counts[i] = v.getUint32(r + 16, true);
    if (counts[i] > 4) return null;
    for (let k = 0; k < 4; k++) indices[i * 4 + k] = v.getUint8(r + 20 + k);
    if (v.getUint32(r + 24, true) !== 0 || v.getUint32(r + 28, true) !== 0) return null;
  }
  return {weights, counts, indices};
}

// ---- the object arrays after the per-node records ---------------------------
// Everything here is read-only and validated against the grid arithmetic; no
// array is exposed as an editable control and no meaning is assigned beyond
// what was measured.
//
// Distance records (field structure Verified, values Strongly supported):
//   m = V - pinnedRows*w records {u32 node, u32 anchor, f32 d}, in node order
//   from the first node below the pinned rows, each anchor in the last pinned
//   row and (measured) the same column. d is the rest geodesic length
//   (verification/cloth-c0-rest-validation-2026-12-21.md). Some stored d carry
//   a per-run multiplicative factor s ~ 1 whose origin is Unknown; it is not
//   corrected or reused here.
// Mixed index lists (decoded only where exact):
//   a contiguous run of {u32 a, u32 b, u32 type} triples covering the grid's
//   structural edge set (type 0 = row edge, 1 = column edge - Verified shape
//   in the earlier survey), then quad-diagonal entries {a, b, 2} (Strongly
//   supported), then bend entries {a, a+w, a+2w, 1} (Strongly supported).
// Any byte not covered by these stays an explicit Unknown span.
const DISTANCE_RECORD_BYTES = 12;

function structuralEdgeMap(grid) {
  const map = new Map(), w = grid.width, V = grid.nodeCount;
  for (let i = 0; i < V; i++) {
    const row = Math.floor(i / w), col = i % w;
    if (col < w - 1) map.set(i + "," + (i + 1), 0);
    if (row < grid.rows - 1) map.set(i + "," + (i + w), 1);
  }
  return map;
}
function quadDiagonalSet(grid) {
  const set = new Set(), w = grid.width;
  for (let row = 0; row < grid.rows - 1; row++) for (let col = 0; col < w - 1; col++) {
    const i = row * w + col;
    set.add(i + "," + (i + w + 1));
    set.add((i + 1) + "," + (i + w));
  }
  return set;
}
const pairKey = (a, b) => a < b ? a + "," + b : b + "," + a;

// Locate the distance list: m records in node order, anchored in the last
// pinned row. Returns the byte offset or -1 when there is no unique match.
function findDistanceList(v, from, to, grid) {
  const w = grid.width, V = grid.nodeCount, pr = grid.pinnedRows;
  if (pr === null || pr < 1) return -1;
  const m = V - pr * w;
  if (m <= 0) return -1;
  const candidates = [];
  let work = 0;
  for (let p = from; p + m * DISTANCE_RECORD_BYTES <= to; p += 4) {
    if (v.getUint32(p, true) !== pr * w) continue;
    let ok = true, sameColumn = 0;
    for (let k = 0; k < m; k++) {
      if (++work > 4000000) return -1;
      const at = p + k * DISTANCE_RECORD_BYTES;
      const nodeIndex = v.getUint32(at, true), anchor = v.getUint32(at + 4, true), d = v.getFloat32(at + 8, true);
      if (nodeIndex !== pr * w + k || anchor < (pr - 1) * w || anchor >= pr * w ||
          !(d > 0) || !Number.isFinite(d)) { ok = false; break; }
      if (anchor % w === nodeIndex % w) sameColumn++;
    }
    if (ok) candidates.push({p, sameColumn});
  }
  if (candidates.length === 1) return candidates[0].p;
  const exact = candidates.filter(candidate => candidate.sameColumn === m);
  return candidates.length > 1 && exact.length === 1 ? exact[0].p : -1;
}

// Decode the object arrays of one grid in [from, to). Returns the Unknown
// spans it leaves behind (chunk-relative); decoded fields are stored on the
// grid as grid.distance and grid.indexLists.
function decodeGridArrays(v, from, to, grid, base) {
  const spans = [];
  const unknown = (start, length, reason) => {
    if (length > 0) spans.push({offset: start - base, length, reason});
  };
  const w = grid.width, V = grid.nodeCount, pr = grid.pinnedRows;
  const m = pr === null ? 0 : V - pr * w;
  const distanceAt = findDistanceList(v, from, to, grid);
  const limit = distanceAt >= 0 ? distanceAt : to;

  // Structural edge run, anchored on the last edge in (b, a) order.
  const edges = structuralEdgeMap(grid);
  let best = null, tie = false, exhausted = false, work = 0;
  for (let p = from; p + 12 <= limit; p += 4) {
    if (v.getUint32(p, true) !== V - 2 || v.getUint32(p + 4, true) !== V - 1 || v.getUint32(p + 8, true) !== 0) continue;
    const seen = new Set([V - 2 + "," + (V - 1)]);
    let start = p, stop = p + 12;
    while (start - 12 >= from) {
      if (++work > 4000000) { exhausted = true; break; }
      const a = v.getUint32(start - 12, true), b = v.getUint32(start - 8, true), t = v.getUint32(start - 4, true);
      const key = pairKey(a, b);
      if (a === b || edges.get(key) !== t || seen.has(key)) break;
      seen.add(key); start -= 12;
    }
    if (exhausted) break;
    while (stop + 12 <= limit) {
      if (++work > 4000000) { exhausted = true; break; }
      const a = v.getUint32(stop, true), b = v.getUint32(stop + 4, true), t = v.getUint32(stop + 8, true);
      const key = pairKey(a, b);
      if (a === b || edges.get(key) !== t || seen.has(key)) break;
      seen.add(key); stop += 12;
    }
    if (exhausted) break;
    if (!best || seen.size > best.count) { best = {start, stop, count: seen.size}; tie = false; }
    else if (seen.size === best.count && start !== best.start) tie = true;
  }
  if (exhausted) { best = null; tie = false; }
  // A partial run is never reported as the edge list: like the per-node
  // records, the decode is all-or-nothing for the validated array.
  let edgeStart = -1, edgeEnd = -1, edgeCount = 0;
  if (best && !tie && best.count === edges.size) { edgeStart = best.start; edgeEnd = best.stop; edgeCount = best.count; }

  // Quad diagonals, then bends, immediately after the edge run.
  let diagonalEnd = edgeEnd, diagonalCount = 0;
  if (edgeStart >= 0) {
    const diagonals = quadDiagonalSet(grid), seen = new Set();
    while (diagonalEnd + 12 <= limit) {
      const a = v.getUint32(diagonalEnd, true), b = v.getUint32(diagonalEnd + 4, true), t = v.getUint32(diagonalEnd + 8, true);
      const key = pairKey(a, b);
      if (t !== 2 || !diagonals.has(key) || seen.has(key)) break;
      seen.add(key); diagonalCount++; diagonalEnd += 12;
    }
  }
  let bendEnd = edgeStart >= 0 ? diagonalEnd : limit, bendCount = 0;
  while (bendEnd + 16 <= limit) {
    const a = v.getUint32(bendEnd, true), b = v.getUint32(bendEnd + 4, true), c = v.getUint32(bendEnd + 8, true), t = v.getUint32(bendEnd + 12, true);
    if (t !== 1 || b !== a + w || c !== a + 2 * w || c >= V) break;
    bendCount++; bendEnd += 16;
  }

  if (edgeStart >= 0) {
    unknown(from, edgeStart - from, "NUNO5 object array prefix; layout Unknown");
    unknown(bendEnd, limit - bendEnd, "NUNO5 object arrays after the decoded lists; layout Unknown");
  } else {
    unknown(from, limit - from, "NUNO5 object arrays after the per-node records (index/distance arrays); layout Unknown");
  }
  if (distanceAt >= 0) {
    const nodeIndex = new Uint32Array(m), anchor = new Uint32Array(m), d = new Float32Array(m);
    for (let k = 0; k < m; k++) {
      const at = distanceAt + k * DISTANCE_RECORD_BYTES;
      nodeIndex[k] = v.getUint32(at, true); anchor[k] = v.getUint32(at + 4, true); d[k] = v.getFloat32(at + 8, true);
    }
    grid.distance = {offset: distanceAt - base, count: m, node: nodeIndex, anchor, d};
    unknown(distanceAt + m * DISTANCE_RECORD_BYTES, to - (distanceAt + m * DISTANCE_RECORD_BYTES), "NUNO5 object trailer; layout Unknown");
  } else {
    unknown(limit, to - limit, "NUNO5 object arrays (distance list not located); layout Unknown");
  }
  if (edgeStart >= 0) {
    grid.indexLists = {edgeOffset: edgeStart - base, edgeCount, edgeExpected: edges.size,
      diagonalOffset: diagonalEnd - diagonalCount * 12 - base, diagonalCount,
      bendOffset: bendEnd - bendCount * 16 - base, bendCount};
  }
  return spans;
}

// 0x00030005 entries start 4 bytes after the shared sub-header for version
// 5300: the section header of that version carries one extra word after the
// sub-section count. Re-derived from the FSR corpus: with this shift the
// entry/LOD walk consumes every NUNO5 section in the extraction exactly
// (121 distinct section contents; 126 counting G1M copies). The extra word's
// meaning is Unknown and is kept as an Unknown span.
function nuno5EntryShift(version) {
  return version.charCodeAt(0) >= 0x35 ? 4 : 0;
}

// Walk the NUNO5 entry list: per entry a header (parent bone pair, an entry id,
// a subset flag and the LOD count), then per LOD a block
//   {cpc, flags, skip1..skip9, useSkip10, [skip10 size, count], cpOffset}
// followed by cpc 44-byte control-point records and the flag-gated arrays.
// Only the LOD0 control-point positions are kept (the index layers of the
// cloth submeshes stay inside LOD0 in the corpus). The walk is accepted only
// when it consumes the section exactly; otherwise it reports nothing and the
// section remains covered by Unknown spans.
function walkNuno5Entries(v, at, end, base, budget, warnings, mapping) {
  const entries = [];
  let p = at, total = 0;
  try {
    while (p + 0x24 <= end) {
      if (entries.length >= MAX_TOTAL_SUBS) throw new Error("entry count exceeds the viewer limit");
      const parentA = u16(v, p, end), parentB = u16(v, p + 2, end);
      const entryID = u16(v, p + 20, end), subsetFlag = u16(v, p + 22, end);
      const lodCount = u32(v, p + 8, end);
      if (lodCount < 1 || lodCount > 64) throw new Error("implausible LOD count " + lodCount);
      let q = p + 0x24;
      const lods = [];
      for (let l = 0; l < lodCount; l++) {
        span(v, q, 0x30, end);
        const controlPointCount = u32(v, q, end), flags = u32(v, q + 4, end);
        const skip = Array.from({length: 9}, (_, i) => u32(v, q + 8 + i * 4, end));
        const useSkip10 = u32(v, q + 44, end);
        let h = q + 0x30, skip10Size = 0, skip10Count = 0;
        if (useSkip10) {
          span(v, h, 8, end);
          skip10Size = u32(v, h, end); skip10Count = u32(v, h + 4, end); h += 8;
        }
        const cpOffset = u32(v, h, end);
        h += cpOffset;
        span(v, h, controlPointCount * GRID_NODE_BYTES, end);
        const cpStart = h;
        h += controlPointCount * GRID_NODE_BYTES;
        if (flags & 1) h += 0x20 * controlPointCount;
        if (flags & 2) h += 0x18 * controlPointCount;
        h += skip[0] * 4 + skip[1] * 12 + skip[2] * 16 + skip[3] * 12 + skip[4] * 8 +
          skip[5] * 0x30 + skip[6] * 0x48 + skip[7] * 0x20;
        if (flags & 4) h += 4 * controlPointCount;
        for (let u = 0; u < skip[8]; u++) {
          span(v, h, 4, end);
          const tempCount = u32(v, h, end);
          h += tempCount * 4 + 0x10;
        }
        h += skip10Count * skip10Size;
        if (h > end) throw new Error("LOD block overruns the section");
        lods.push({index: l, controlPointCount, flags, cpStart: cpStart - base, lodStart: q - base, lodEnd: h - base});
        q = h;
      }
      const first = lods[0];
      total = limited(total + first.controlPointCount, MAX_TOTAL_GRID_NODES, "NUNO total entry control point count");
      const bone = resolveBone(parentA, mapping);
      const controlPoints = [];
      for (let i = 0; i < first.controlPointCount; i++) {
        const cpAt = base + first.cpStart + i * GRID_NODE_BYTES;
        controlPoints.push([f32(v, cpAt, end), f32(v, cpAt + 4, end), f32(v, cpAt + 8, end)]);
      }
      entries.push({index: entries.length, offset: p - base, end: q - base, parentA, parentB,
        parentLocal: bone.local, parentState: bone.state, entryID, subsetFlag, lodCount, lods, controlPoints});
      p = q;
    }
  } catch (error) {
    warn(warnings, "NUNO5 entry list not decoded: " + error.message + ".");
    return null;
  }
  if (p !== end) {
    warn(warnings, "NUNO5 entry list leaves " + (end - p) + " byte(s); entries are not exposed.");
    return null;
  }
  return entries;
}

function parseNuno5(v, q, end, base, mapping, warnings, budget, version) {
  const at = q + nuno5EntryShift(version);
  const header = subHeader(v, at, end);
  span(v, at, 32, end);
  const words = Array.from({length: 5}, (_, i) => i32(v, at + 12 + i * 4, end));
  const bone = resolveBone(header.parentA, mapping);
  const bodyAt = at + 32;
  const grids = scanGrids(v, bodyAt, end, base, budget, warnings);
  const entries = walkNuno5Entries(v, at, end, base, budget, warnings, mapping);
  const sub = {index: 0, section: "NUNO5", offset: q - base, ...header, words, parentLocal: bone.local, parentState: bone.state,
    points: [], grids, entries, unknownSpans: []};
  if (entries) {
    // Both walks are in file order. Match whole grids within a single LOD's
    // control-point block, including multiple grids in the same block.
    sub.controlPointCount = entries.reduce((sum, entry) => sum + entry.controlPoints.length, 0);
    let index = 0;
    for (const entry of entries) for (const lod of entry.lods) {
      const endOffset = lod.cpStart + lod.controlPointCount * GRID_NODE_BYTES;
      while (index < grids.length && grids[index].offset < endOffset) {
        const grid = grids[index++];
        if (grid.offset >= lod.cpStart && grid.offset + grid.nodeCount * GRID_NODE_BYTES <= endOffset)
          grid.parentLocal = entry.parentLocal;
      }
    }
  } else {
    // Preserve the shared-header fallback only for undecoded sections.
    for (const grid of grids) grid.parentLocal = sub.parentLocal;
  }
  // The version-5300 extra header word sits before the entry list: account
  // for it so every byte stays decoded or covered by an Unknown span.
  if (at > q) sub.unknownSpans.push({offset: q - base, length: at - q, reason: "NUNO5 extra header word; meaning Unknown"});
  // Every byte is either decoded or covered by an explicit Unknown span. The
  // object arrays after the per-node records are decoded where they validate
  // against the grid arithmetic (decodeGridArrays); the rest stays Unknown.
  const reason = "NUNO5 object arrays after the per-node records (index/distance arrays); layout Unknown";
  let p = bodyAt;
  for (let index = 0; index < grids.length; index++) {
    const grid = grids[index], at = base + grid.offset;
    if (at > p) sub.unknownSpans.push({offset: p - base, length: at - p, reason});
    p = at + grid.nodeCount * GRID_NODE_BYTES;
    const nextGrid = index + 1 < grids.length ? base + grids[index + 1].offset : end;
    const records = readGridSkinRecords(v, p, grid.nodeCount, nextGrid);
    if (records) {
      grid.skin = records;
      grid.skinOffset = p - base;
      p += grid.nodeCount * GRID_SKIN_RECORD_BYTES;
    }
    sub.unknownSpans.push(...decodeGridArrays(v, p, nextGrid, grid, base));
    p = nextGrid;
  }
  if (p < end) sub.unknownSpans.push({offset: p - base, length: end - p, reason});
  return sub;
}

// Find the next 0x00030004 sub-section by its self-consistent header. The
// corpus stores a 156-byte parameter block in every NUNO4 sub-section, and the
// header has no length field, so this is the only boundary signal. Bytes
// between the previous sub-section and the match stay Unknown.
function findNextNuno4(v, from, end) {
  for (let p = from; p + 44 <= end; p += 4) {
    if (u32(v, p + 40, end) !== 156) continue;
    const count = u32(v, p + 4, end);
    if (count < 1 || count > MAX_POINTS) continue;
    if (p + 44 + 156 + 36 + count * 28 > end) continue;
    return p;
  }
  return -1;
}

export function parseG1MNuno(input, {start = 0, end, mapping = null, worlds = null} = {}) {
  const v = viewOf(input);
  if (end === undefined) end = v.byteLength;
  span(v, start, 16, end);
  if (tag(v, start, end) !== MAGIC) throw new Error("Expected a little-endian G1M NUNO chunk.");
  const version = tag(v, start + 4, end);
  if (!VERSIONS.has(version)) throw new Error("Unsupported NUNO version " + JSON.stringify(version) + ".");
  const chunkSize = u32(v, start + 8, end);
  if (chunkSize !== end - start) {
    throw new Error("NUNO chunk size " + chunkSize + " does not match its directory entry " + (end - start) + ".");
  }
  const sectionCount = limited(u32(v, start + 12, end), MAX_SECTIONS, "NUNO section count");
  let p = start + 16, controlPointCount = 0, distanceLimitCount = 0;
  let gridCount = 0, gridNodeCount = 0, gridEdgeCount = 0;
  const sections = [], warnings = [], budget = {subs: 0, points: 0, blocks: 0, entries: 0, params: 0, grids: 0, gridNodes: 0};
  for (let s = 0; s < sectionCount; s++) {
    span(v, p, 12, end);
    const type = u32(v, p, end), size = u32(v, p + 4, end);
    const subCount = limited(u32(v, p + 8, end), MAX_SUBS, "NUNO sub-section count");
    if (size < 12) throw new Error("Invalid NUNO section size " + size + ".");
    span(v, p, size, end);
    const secEnd = p + size, typeName = SECTION_TYPES.get(type) ?? null;
    const section = {index: s, type, typeName, size, subCount, subs: [], unknownSpans: []};
    if (!typeName) {
      section.unknownSpans.push({offset: p + 12 - start, length: secEnd - (p + 12), reason: "Unknown NUNO section type " + hex(type)});
      warn(warnings,"Unknown NUNO section type " + hex(type) + " is kept as an Unknown span.");
      sections.push(section);
      p = secEnd;
      continue;
    }
    let q = p + 12;
    for (let k = 0; k < subCount; k++) {
      if (q >= secEnd) throw new Error("NUNO sub-section " + k + " of section " + s + " overruns its section.");
      let subEnd = secEnd;
      if (type === 0x00030004 && k + 1 < subCount) {
        // The next header cannot start before this sub-section's core ends;
        // scanning past it avoids matching a word inside the core.
        const coreEnd = q + 44 + u32(v, q + 40, secEnd) + 36 + u32(v, q + 4, secEnd) * 28;
        subEnd = findNextNuno4(v, coreEnd, secEnd);
        if (subEnd < 0) {
          section.unknownSpans.push({offset: q - start, length: secEnd - q, reason: "NUNO4 sub-section boundary not found"});
          warn(warnings,"NUNO4 sub-section boundaries are not stored and the next header was not found; the remainder is Unknown.");
          q = secEnd;
          break;
        }
      }
      budget.subs = limited(budget.subs + 1, MAX_TOTAL_SUBS, "NUNO total sub-section count");
      if (type === 0x00030003 || type === 0x00030004) {
        budget.points = limited(budget.points + u32(v, q + 4, subEnd), MAX_TOTAL_POINTS, "NUNO total control point count");
      }
      let sub;
      if (type === 0x00030003) sub = parseNuno3(v, q, subEnd, start, mapping, warnings);
      else if (type === 0x00030004) sub = parseNuno4(v, q, subEnd, start, mapping, warnings, budget);
      else sub = parseNuno5(v, q, subEnd, start, mapping, warnings, budget, version);
      sub.index = k;
      section.subs.push(sub);
      controlPointCount += sub.entries ? sub.controlPointCount : sub.points.length;
      distanceLimitCount += sub.distanceLimits?.length ?? 0;
      for (const grid of sub.grids ?? []) { gridCount++; gridNodeCount += grid.nodeCount; gridEdgeCount += grid.edgeCount; }
      q = subEnd;
      // A successful NUNO5 walk already decoded the entire section.
      if (sub.entries) break;
      // Otherwise NUNO3/NUNO5 cover the undecoded remainder as Unknown.
      if (type !== 0x00030004 && subCount > 1) {
        warn(warnings,"NUNO sub-section boundaries are not stored for " + typeName + "; the first sub-section is decoded and the rest is Unknown.");
        break;
      }
    }
    if (q < secEnd && type !== 0x00030004) {
      section.unknownSpans.push({offset: q - start, length: secEnd - q, reason: "NUNO section remainder"});
    }
    for (const sub of section.subs) for (const spanEntry of sub.unknownSpans ?? []) section.unknownSpans.push(spanEntry);
    sections.push(section);
    p = secEnd;
  }
  if (p !== end) throw new Error("NUNO sections do not tile the chunk (" + (end - p) + " trailing bytes).");
  return {
    kind: "nuno", version, sectionCount, sections, controlPointCount, distanceLimitCount,
    gridCount, gridNodeCount, gridEdgeCount, warnings,
    unknown: [
      "The internal version tags 3300/4300/5300 are not mapped to the public NUNO3/NUNO4/NUNO5 names with certainty.",
      "Solver parameter meanings and the 7 NUNO4 header words are Unknown; in the NUNO5 object arrays the per-run scale factor of the stored distances and the undecoded index/trailer arrays are Unknown.",
      "NUNO5 grid flags mark a prefix of rows; pinned rows are a Hypothesis, not a verified meaning.",
      "NUNO3 control-point positions can lie far outside the mesh bounds; some chains are stored in a frame that is not model space (measured for NUNO3 by independent verification).",
      "NUNO3 point-pair records are distance limits between control points (Verified); whether the engine uses them as constraints at all is Unknown."
    ]
  };
}

// Display-only line shapes for the cloth control points: each sub-section's
// points as a polyline plus a small cross marker per point. Positions are
// drawn as stored; some NUNO3 chains are in a frame that is not any bone's
// world space (NUNO4 points were inside the mesh bounds in verification).
export function nunoOverlayShapes(nuno) {
  const chains = [];
  for (const section of nuno?.sections ?? []) {
    for (const sub of section.subs ?? []) {
      const points = (sub.points ?? []).map(point => point.position).filter(position => position.every(Number.isFinite));
      if (points.length >= 2) chains.push(points);
      else if (points.length === 1) chains.push([points[0], points[0]]);
    }
  }
  const all = chains.flat();
  if (!all.length) return [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const point of all) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], point[k]);
    max[k] = Math.max(max[k], point[k]);
  }
  const size = Math.max(Math.hypot(...max.map((x, i) => x - min[i])) * 0.004, 1e-4);
  const shapes = chains.map(points => ({type: "polyline", points}));
  const markers = [];
  for (const point of all) {
    for (let k = 0; k < 3; k++) {
      const a = [...point], b = [...point];
      a[k] -= size; b[k] += size;
      markers.push(a, b);
    }
  }
  if (markers.length) shapes.push({type: "segments", points: markers});
  return shapes;
}

// Display-only line shapes for the NUNO5 cloth grid topology: one segment per
// undirected grid edge (each edge once, from the right/up links) plus a small
// three-axis cross per node. This is a rest-state topology preview of the
// solver's grid, not a simulation: nothing moves and no solver state is read.
export function clothTopologyShapes(nuno) {
  const grids = [];
  for (const section of nuno?.sections ?? []) {
    for (const sub of section.subs ?? []) for (const grid of sub.grids ?? []) grids.push(grid);
  }
  if (!grids.length) return [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const grid of grids) for (const node of grid.nodes) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], node.position[k]);
    max[k] = Math.max(max[k], node.position[k]);
  }
  const size = Math.max(Math.hypot(...max.map((x, i) => x - min[i])) * 0.002, 1e-4);
  const edges = [], markers = [];
  for (const grid of grids) {
    for (const node of grid.nodes) {
      if (node.right >= 0) edges.push(node.position, grid.nodes[node.right].position);
      if (node.up >= 0) edges.push(node.position, grid.nodes[node.up].position);
      for (let k = 0; k < 3; k++) {
        const a = [...node.position], b = [...node.position];
        a[k] -= size; b[k] += size;
        markers.push(a, b);
      }
    }
  }
  const shapes = [];
  if (edges.length) shapes.push({type: "segments", points: edges});
  if (markers.length) shapes.push({type: "segments", points: markers});
  return shapes;
}

// Rows for the NUNO listing panel. Unknown-meaning fields are labelled so the
// panel never presents a guess as verified.
export function nunoRows(nuno) {
  const parentLabel = item => item.parentA + (item.parentLocal !== null ? " (joint " + item.parentLocal + ")" : " (" + item.parentState + ")");
  const rows = [];
  for (const section of nuno?.sections ?? []) {
    const head = "Section " + section.index + " · " + (section.typeName ?? hex(section.type)) + " · " + section.subCount + " sub-section" + (section.subCount === 1 ? "" : "s");
    rows.push({scope: head, field: "Size", value: section.size + " bytes"});
    for (const spanEntry of section.unknownSpans ?? []) {
      rows.push({scope: head, field: "Unknown span", value: "0x" + spanEntry.offset.toString(16) + " + " + spanEntry.length + " bytes · " + spanEntry.reason});
    }
    for (const sub of section.subs ?? []) {
      const label = sub.entries ? head : head + " · sub " + sub.index;
      if (sub.entries) {
        for (const entry of sub.entries) {
          const scope = head + " · entry " + (entry.index + 1);
          rows.push({scope, field: "Parent bone", value: parentLabel(entry)});
          rows.push({scope, field: "LOD0 control points", value: String(entry.controlPoints.length)});
        }
      } else {
        rows.push({scope: label, field: "Parent bone", value: parentLabel(sub)});
      }
      rows.push({scope: label, field: "Control points", value: String(sub.controlPointCount)});
      if (sub.section === "NUNO3") {
        rows.push({scope: label, field: "Header words", value: sub.words.map(String).join(", ") + " · seek " + sub.seekSize + " · unknown word " + sub.unknownWord + " · meaning Unknown"});
        rows.push({scope: label, field: "Parameter block", value: sub.blockSize + " bytes · meaning Unknown"});
        rows.push({scope: label, field: "Influences", value: sub.influences.length + " records · semantics Strongly supported"});
        rows.push({scope: label, field: "Point-pair distance limits", value: sub.distanceLimits.length
          ? sub.distanceLimits.length + " · {indexA, indexB, d} · d = geodesic between the points (Verified) · not colliders · engine use Unknown"
          : sub.tailDecoded ? "none" : "Unknown (tail not decoded)"});
      } else if (sub.section === "NUNO4") {
        rows.push({scope: label, field: "Header words", value: sub.headerWords.join(", ") + " · meaning Unknown"});
        rows.push({scope: label, field: "Solver parameters", value: sub.paramBlockSize + " bytes · " + sub.params.length + " floats · meanings Unknown"});
        rows.push({scope: label, field: "Frame", value: sub.frame.map(x => x.toFixed(3)).join(" ") + " · basis Strongly supported"});
        const fractions = sub.points.map(point => point.fraction);
        rows.push({scope: label, field: "Chain fractions", value: fractions.length ? fractions[0].toFixed(3) + " … " + fractions[fractions.length - 1].toFixed(3) : "none"});
        rows.push({scope: label, field: "Typed blocks", value: sub.typedBlocks.length ? sub.typedBlocks.map(block => block.count + " entries").join(", ") + " · values Hypothesis" : "none"});
      } else {
        rows.push({scope: label, field: "Header words", value: sub.words.map(String).join(", ") + " · meaning Unknown"});
        const grids = sub.grids ?? [];
        const nodes = grids.reduce((n, grid) => n + grid.nodeCount, 0);
        const edges = grids.reduce((n, grid) => n + grid.edgeCount, 0);
        const sizes = new Map(), pinned = new Map();
        for (const grid of grids) {
          const size = grid.width + "×" + grid.rows;
          sizes.set(size, (sizes.get(size) ?? 0) + 1);
          const key = grid.pinnedRows === null ? "Unknown" : String(grid.pinnedRows);
          pinned.set(key, (pinned.get(key) ?? 0) + 1);
        }
        rows.push({scope: label, field: "Cloth grids", value: grids.length
          ? grids.length + " grid" + (grids.length === 1 ? "" : "s") + " · " + nodes + " nodes · " + edges + " edges"
          : "none"});
        const bySize = (a, b) => {
          const [aw, ar] = a[0].split("×").map(Number), [bw, br] = b[0].split("×").map(Number);
          return aw - bw || ar - br;
        };
        const byRow = (a, b) => a[0] === "Unknown" ? 1 : b[0] === "Unknown" ? -1 : Number(a[0]) - Number(b[0]);
        rows.push({scope: label, field: "Grid sizes (w×r)", value: sizes.size
          ? [...sizes].sort(bySize).map(([size, n]) => size + ": " + n).join(", ") : "none"});
        rows.push({scope: label, field: "Pinned rows", value: (pinned.size
          ? [...pinned].sort(byRow).map(([n, c]) => (n === "Unknown" ? "Unknown" : n + " row" + (n === "1" ? "" : "s")) + ": " + c).join(", ")
          : "none") + " · Hypothesis: attachment rows"});
        rows.push({scope: label, field: "Grid links", value: grids.length ? "rectangle arithmetic, reciprocal · Verified" : "none"});
        rows.push({scope: label, field: "Per-node records", value: grids.some(grid => grid.skin)
          ? grids.reduce((n, grid) => n + (grid.skin ? grid.nodeCount : 0), 0) + " records · 4 blend weights Strongly supported · count field Hypothesis · index space Unknown · 8 zero bytes Verified"
          : "Unknown (record block not decoded)"});
        const distances = grids.filter(grid => grid.distance);
        const distanceCount = distances.reduce((n, grid) => n + grid.distance.count, 0);
        rows.push({scope: label, field: "Distance records", value: distances.length
          ? distanceCount + " records over " + distances.length + " of " + grids.length + " grids · {node, anchor, d} · d = rest geodesic Strongly supported · per-run scale factor Unknown"
          : "Unknown"});
        const indexed = grids.filter(grid => grid.indexLists);
        rows.push({scope: label, field: "Mixed index arrays", value: indexed.length
          ? indexed.reduce((n, grid) => n + grid.indexLists.edgeCount, 0) + " edge entries · " +
            indexed.reduce((n, grid) => n + grid.indexLists.diagonalCount, 0) + " quad diagonals · " +
            indexed.reduce((n, grid) => n + grid.indexLists.bendCount, 0) + " bends · edge type = orientation Verified · diagonals/bends Strongly supported · remainder Unknown"
          : "Unknown"});
      }
    }
  }
  return rows;
}
