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
//     array sizes consume it exactly; the 12-byte collision entries are
//     {f32 radius, u32 boneIndex, u32 sub} (Strongly supported).
//   0x00030004 - header, solver parameter block, 3x3 frame, control points
//     {pos[3], w, f4, fraction, length} (fraction and length are Verified), then
//     typed blocks {u16 3, u16 declaredSize, u32 4, u32 count, count x (u32, f32)}
//     whose declared size is 4 larger than the stored bytes (writer quirk).
//   0x00030005 - the shared prefix only; the body is Unknown.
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
  const sub = {index: 0, section: "NUNO3", ...header, words, seekSize, unknownWord, blockSize, blockSpan,
    points, influences, collisionEntries: [], unknownSpans: [blockSpan], warnings: []};
  const bone = resolveBone(header.parentA, mapping);
  sub.parentLocal = bone.local; sub.parentState = bone.state;
  // The tail arrays: the documented reading that lands exactly on the section
  // end is unknownSectionCount * 48, words[2] * 8 and words[3] * 12 with the
  // 12-byte collision entries last.
  const expected = header.unknownSectionCount * 48 + Math.max(0, words[2]) * 8 + Math.max(0, words[3]) * 12;
  const nonNegative = words.every(x => x >= 0);
  if (tail + expected === end && nonNegative) {
    let p = tail;
    if (header.unknownSectionCount) sub.unknownSpans.push({offset: p - base, length: header.unknownSectionCount * 48, reason: "NUNO3 opaque 48-byte sections"});
    p += header.unknownSectionCount * 48;
    if (words[2]) sub.unknownSpans.push({offset: p - base, length: words[2] * 8, reason: "NUNO3 tail array; meaning Unknown"});
    p += words[2] * 8;
    for (let i = 0; i < words[3]; i++) {
      sub.collisionEntries.push({radius: f32(v, p, end), boneIndex: u32(v, p + 4, end), sub: u32(v, p + 8, end)});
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
  const sub = {index: 0, section: "NUNO4", ...header, headerWords, paramBlockSize, params, frame,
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

function parseNuno5(v, q, end, base, mapping, warnings) {
  const header = subHeader(v, q, end);
  span(v, q, 32, end);
  const words = Array.from({length: 5}, (_, i) => i32(v, q + 12 + i * 4, end));
  const bone = resolveBone(header.parentA, mapping);
  return {index: 0, section: "NUNO5", ...header, words, parentLocal: bone.local, parentState: bone.state,
    points: [], unknownSpans: [{offset: q + 32 - base, length: end - (q + 32), reason: "NUNO5 body; layout Unknown"}]};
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
  let p = start + 16, controlPointCount = 0, collisionCount = 0;
  const sections = [], warnings = [], budget = {subs: 0, points: 0, blocks: 0, entries: 0, params: 0};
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
      else sub = parseNuno5(v, q, subEnd, start, mapping, warnings);
      sub.index = k;
      section.subs.push(sub);
      controlPointCount += sub.points.length;
      collisionCount += sub.collisionEntries?.length ?? 0;
      q = subEnd;
      // NUNO3/NUNO5 sub-sections have no stored boundary; the first parse
      // covers the remainder as Unknown spans, so stop after it.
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
    kind: "nuno", version, sectionCount, sections, controlPointCount, collisionCount, warnings,
    unknown: [
      "The internal version tags 3300/4300/5300 are not mapped to the public NUNO3/NUNO4/NUNO5 names with certainty.",
      "Solver parameter meanings, the 7 NUNO4 header words and the NUNO5 body are Unknown.",
      "NUNO3 control-point positions can lie far outside the mesh bounds; some chains are stored in a frame that is not model space (measured for NUNO3 by independent verification)."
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

// Rows for the NUNO listing panel. Unknown-meaning fields are labelled so the
// panel never presents a guess as verified.
export function nunoRows(nuno) {
  const rows = [];
  for (const section of nuno?.sections ?? []) {
    const head = "Section " + section.index + " · " + (section.typeName ?? hex(section.type)) + " · " + section.subCount + " sub-section" + (section.subCount === 1 ? "" : "s");
    rows.push({scope: head, field: "Size", value: section.size + " bytes"});
    for (const spanEntry of section.unknownSpans ?? []) {
      rows.push({scope: head, field: "Unknown span", value: "0x" + spanEntry.offset.toString(16) + " + " + spanEntry.length + " bytes · " + spanEntry.reason});
    }
    for (const sub of section.subs ?? []) {
      const label = head + " · sub " + sub.index;
      rows.push({scope: label, field: "Parent bone", value: sub.parentA + (sub.parentLocal !== null ? " (joint " + sub.parentLocal + ")" : " (" + sub.parentState + ")")});
      rows.push({scope: label, field: "Control points", value: String(sub.controlPointCount)});
      if (sub.section === "NUNO3") {
        rows.push({scope: label, field: "Header words", value: sub.words.map(String).join(", ") + " · seek " + sub.seekSize + " · unknown word " + sub.unknownWord + " · meaning Unknown"});
        rows.push({scope: label, field: "Parameter block", value: sub.blockSize + " bytes · meaning Unknown"});
        rows.push({scope: label, field: "Influences", value: sub.influences.length + " records · semantics Strongly supported"});
        rows.push({scope: label, field: "Collision entries", value: sub.collisionEntries.length
          ? sub.collisionEntries.length + " · radius/bone/sub Strongly supported"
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
        rows.push({scope: label, field: "Body", value: "Unknown"});
      }
    }
  }
  return rows;
}
