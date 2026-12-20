// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseG1S, estimateG1SBytes} from "../src/g1s.js";

test("G1S session estimate counts the source once and includes decoded objects", () => {
  const minimal = {view: new DataView(new ArrayBuffer(1024)), name: "", blobs: [], metadataStrings: []};
  const base = estimateG1SBytes(minimal);
  assert.equal(estimateG1SBytes({...minimal, fileSize: 1024}), base);
  const withBlob = {...minimal, blobs: [{chunks: []}]};
  const withChunk = {...minimal, blobs: [{chunks: [{type: "SHEX"}]}]};
  assert.ok(estimateG1SBytes(withBlob) > base);
  assert.ok(estimateG1SBytes(withChunk) > estimateG1SBytes(withBlob));
  assert.ok(estimateG1SBytes({...minimal, metadataStrings: ["example"]}) > base);
  const manyChunks = Array.from({length: 64}, () => ({type: "SHEX"}));
  assert.ok(estimateG1SBytes({...minimal, blobs: [{chunks: manyChunks}]}) >= base + 64 * 256);
});

test("G1S listing pages through every shader blob", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const start = app.indexOf("const G1S_BLOB_PAGE=");
  const end = app.indexOf("function show(){", start);
  assert.ok(start >= 0 && end > start);
  class Element {
    constructor(tag, text) { this.tag = tag; this.text = text; this.children = []; this.handlers = {}; }
    append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); }
    addEventListener(type, fn) { this.handlers[type] = fn; }
  }
  const elements = new Map();
  const $ = id => { if (!elements.has(id)) elements.set(id, new Element(id)); return elements.get(id); };
  const node = (tag, text) => new Element(tag, text);
  const show = runInNewContext(app.slice(start, end) + "\nshowG1S", {
    $, node, document: {createTextNode: text => node("#text", text)},
    fmt: String, size: String, details() {}, metrics() {}
  });
  const blobs = Array.from({length: 250}, (_, index) => ({index, offset: index, size: 32, chunks: []}));
  show({size: 1, data: {blobs, version: "3000", name: "test", metadataSize: 0, metadataStrings: []}});
  const rows = $("g1s-rows");
  const more = () => rows.children.at(-1).children[0].children[0];
  assert.equal(rows.children.length, 101);
  more().handlers.click();
  assert.equal(rows.children.length, 201);
  more().handlers.click();
  assert.equal(rows.children.length, 250);
  assert.equal(rows.children.at(-1).children[0].text, "249");
});

// Entirely synthetic G1S/DXBC bytes. No game data is embedded.
const CHUNKS = [["RDEF", 16], ["ISGN", 8], ["OSGN", 4], ["SHEX", 12], ["STAT", 4]];

// A minimal but structurally valid DXBC blob.
function dxbc({stage = 1, chunks = CHUNKS, chunkCount, offsetOverride, sizeOverride,
  magic = "DXBC", declaredSize} = {}) {
  const headerSize = 32 + 4 * chunks.length;
  let at = headerSize;
  const entries = chunks.map(([type, size]) => { const e = {type, at, size}; at += 8 + size; return e; });
  const b = Buffer.alloc(at);
  b.write(magic, 0, "latin1");
  b.writeUInt32LE(1, 20);
  b.writeUInt32LE(declaredSize ?? at, 24);
  b.writeUInt32LE(chunkCount ?? chunks.length, 28);
  entries.forEach((e, i) => b.writeUInt32LE(offsetOverride?.index === i ? offsetOverride.value : e.at, 32 + 4 * i));
  for (const e of entries) {
    b.write(e.type, e.at, "latin1");
    b.writeUInt32LE(sizeOverride?.type === e.type ? sizeOverride.value : e.size, e.at + 4);
    if (e.type === "SHEX" && e.size >= 4) b.writeUInt32LE(((stage & 0xffff) << 16) | 0x50, e.at + 8);
  }
  return b;
}

function buildG1S({version = "5000", name = "PB2-TEST", blobs = [dxbc()], extra = Buffer.alloc(0),
  magic = "_S2G", declaredSize, firstOffset, totalSize, flags = 0x00100001} = {}) {
  const first = firstOffset ?? 0xb8 + extra.length;
  const total = totalSize ?? blobs.reduce((n, b) => n + b.length, 0);
  const file = Buffer.alloc(Math.max(first + total, 0xb8 + extra.length));
  file.write(magic, 0, "latin1");
  file.write(version, 4, "latin1");
  file.writeUInt32LE(declaredSize ?? file.length, 8);
  file.writeUInt32LE(flags, 0x0c);
  file.write(name, 0x10, "latin1");
  extra.copy(file, 0xb8);
  file.writeUInt32LE(first, 0xb0);
  file.writeUInt32LE(total, 0xb4);
  let at = first;
  for (const b of blobs) { b.copy(file, at); at += b.length; }
  return file;
}

test("G1S parses the verified header", () => {
  const bytes = buildG1S({version: "5000", name: "PB2-B0Iptr", extra: Buffer.from("sNMap\0")});
  const g = parseG1S(bytes);
  assert.equal(g.kind, "shader-set");
  assert.equal(g.version, "5000");
  assert.equal(g.name, "PB2-B0Iptr");
  assert.equal(g.fileSize, bytes.length);
  assert.equal(g.flags, 0x00100001);
  assert.equal(g.metadataOffset, 0x30);
  assert.equal(g.metadataSize, 0xb8 + 6 - 0x30);
  assert.equal(g.dxbcOffset, 0xb8 + 6);
  assert.equal(g.dxbcSize, dxbc().length);
  assert.equal(g.blobs.length, 1);
  assert.deepEqual(g.metadataStrings, ["sNMap"]);
  assert.equal(g.metadataStringsTruncated, false);
});

test("G1S accepts the three surveyed container versions", () => {
  for (const version of ["3000", "4000", "5000"]) assert.equal(parseG1S(buildG1S({version})).version, version);
});

test("G1S lists multiple DXBC blobs with their chunk tables", () => {
  const first = dxbc({stage: 1}), second = dxbc({stage: 0, chunks: [["RDEF", 8], ["SHEX", 12]]});
  const g = parseG1S(buildG1S({blobs: [first, second]}));
  assert.equal(g.blobs.length, 2);
  assert.equal(g.blobs[0].offset, g.dxbcOffset);
  assert.equal(g.blobs[1].offset, g.dxbcOffset + first.length);
  assert.equal(g.blobs[0].size, first.length);
  assert.equal(g.blobs[1].size, second.length);
  assert.deepEqual(g.blobs[0].chunks.map(c => c.type), ["RDEF", "ISGN", "OSGN", "SHEX", "STAT"]);
  assert.deepEqual(g.blobs[0].chunks[0], {type: "RDEF", offset: 52, size: 16});
  assert.deepEqual(g.blobs[1].chunks.map(c => [c.type, c.size]), [["RDEF", 8], ["SHEX", 12]]);
});

test("G1S detects the shader stage from the SHEX token", () => {
  const vs = parseG1S(buildG1S({blobs: [dxbc({stage: 1})]})).blobs[0];
  assert.equal(vs.stage, "vs");
  assert.equal(vs.shaderModel, "5.0");
  assert.equal(vs.stageLabel, "vs_5_0");
  assert.equal(vs.shexToken, 0x00010050);
  const ps = parseG1S(buildG1S({blobs: [dxbc({stage: 0})]})).blobs[0];
  assert.equal(ps.stage, "ps");
  assert.equal(ps.stageLabel, "ps_5_0");
  assert.equal(ps.shexToken, 0x00000050);
  const gs = parseG1S(buildG1S({blobs: [dxbc({stage: 2})]})).blobs[0];
  assert.equal(gs.stage, "gs");
  const noShex = parseG1S(buildG1S({blobs: [dxbc({chunks: [["RDEF", 8]]})]})).blobs[0];
  assert.equal(noShex.stage, null);
  assert.equal(noShex.stageLabel, null);
});

test("G1S extracts bounded, deduplicated metadata strings", () => {
  const extra = Buffer.from("sNMap\0sNMap\0Billboard\0ab\0cde\0Physical\0");
  const g = parseG1S(buildG1S({extra}));
  assert.deepEqual(g.metadataStrings, ["sNMap", "Billboard", "Physical"]);
  const many = Buffer.from(Array.from({length: 300}, (_, i) => "STR" + String(i).padStart(4, "0") + "\0").join(""));
  const capped = parseG1S(buildG1S({extra: many}));
  assert.equal(capped.metadataStrings.length, 256);
  assert.equal(capped.metadataStringsTruncated, true);
  assert.equal(new Set(capped.metadataStrings).size, 256);
});

test("G1S caps a long printable metadata run at 128 characters", () => {
  const g = parseG1S(buildG1S({extra: Buffer.alloc(1024 * 1024, 0x41)}));
  assert.equal(g.metadataStrings.length, 1);
  assert.equal(g.metadataStrings[0].length, 128);
  assert.equal(g.metadataStrings[0], "A".repeat(128));
  assert.equal(g.metadataStringsTruncated, true);
});

test("G1S marks truncated metadata runs even below the string count cap", () => {
  const exact = parseG1S(buildG1S({extra: Buffer.from("A".repeat(128) + String.fromCharCode(0))}));
  assert.equal(exact.metadataStringsTruncated, false);
  const long = parseG1S(buildG1S({extra: Buffer.from("A".repeat(129) + String.fromCharCode(0))}));
  assert.equal(long.metadataStringsTruncated, true);
});

test("G1S scans a 64 MiB printable run in bounded heap", () => {
  // The run must be scanned without being accumulated; a tiny old-space cap
  // fails the child if the parser builds the whole run as a string.
  const parser = new URL("../src/g1s.js", import.meta.url).href;
  const script = `
const {parseG1S} = await import(${JSON.stringify(parser)});
const meta = Buffer.alloc(64 * 1024 * 1024, 0x41);
const blob = Buffer.alloc(32);
blob.write("DXBC", 0, "latin1");
blob.writeUInt32LE(32, 24);
const first = 0xb8 + meta.length;
const file = Buffer.alloc(first + blob.length);
file.write("_S2G", 0, "latin1");
file.write("5000", 4, "latin1");
file.writeUInt32LE(file.length, 8);
file.writeUInt32LE(0x00100001, 0x0c);
file.write("HEAVY", 0x10, "latin1");
meta.copy(file, 0xb8);
file.writeUInt32LE(first, 0xb0);
file.writeUInt32LE(blob.length, 0xb4);
blob.copy(file, first);
const g = parseG1S(file);
if (g.metadataStrings.length !== 1 || g.metadataStrings[0].length !== 128) process.exit(3);
`;
  const result = spawnSync(process.execPath, ["--max-old-space-size=48", "--input-type=module", "-e", script], {encoding: "utf8"});
  assert.equal(result.status, 0, String(result.stderr));
});

test("G1S accepts exactly the blob, chunk and string caps", () => {
  const blobs = Array.from({length: 4096}, () => dxbc({chunks: []}));
  assert.equal(parseG1S(buildG1S({blobs})).blobs.length, 4096);
  const chunks = Array.from({length: 64}, () => ["RDEF", 0]);
  assert.equal(parseG1S(buildG1S({blobs: [dxbc({chunks})]})).blobs[0].chunks.length, 64);
  const extra = Buffer.from(Array.from({length: 256}, (_, i) => "S" + String(i).padStart(3, "0") + "\0").join(""));
  const g = parseG1S(buildG1S({extra}));
  assert.equal(g.metadataStrings.length, 256);
  assert.equal(g.metadataStringsTruncated, false);
});

test("G1S rejects bad magic, version and name bytes", () => {
  assert.throws(() => parseG1S(Buffer.alloc(0)), /G1S binary range/);
  assert.throws(() => parseG1S("not bytes"), /binary buffer/);
  assert.throws(() => parseG1S(buildG1S({magic: "_S3G"})), /PC G1S file/);
  assert.throws(() => parseG1S(buildG1S({version: "50a0"})), /G1S version/);
  const badName = buildG1S(); badName[0x10] = 0x01;
  assert.throws(() => parseG1S(badName), /permutation name/);
});

test("G1S rejects truncation", () => {
  const bytes = buildG1S();
  assert.throws(() => parseG1S(bytes.subarray(0, 0x40)), /G1S binary range/);
  assert.throws(() => parseG1S(bytes.subarray(0, bytes.length - 4)), /file size field/);
  const shortBlob = dxbc({declaredSize: dxbc().length + 64});
  assert.throws(() => parseG1S(buildG1S({blobs: [shortBlob], totalSize: shortBlob.length})), /binary range/);
});

test("G1S rejects inconsistent DXBC region offsets", () => {
  const bytes = buildG1S();
  assert.throws(() => parseG1S(buildG1S({declaredSize: bytes.length + 4})), /file size field/);
  // A payload region that ends inside the first blob is caught by bounds checks.
  assert.throws(() => parseG1S(buildG1S({totalSize: 4})), /G1S binary range/);
  const shifted = buildG1S(); shifted.writeUInt32LE(shifted.readUInt32LE(0xb0) + 4, 0xb0);
  assert.throws(() => parseG1S(shifted), /Inconsistent G1S DXBC region/);
  assert.throws(() => parseG1S(buildG1S({blobs: [], totalSize: 0, firstOffset: 0x30})), /Inconsistent G1S DXBC region/);
  // A total that overshoots the declared file size is inconsistent.
  const overshoot = buildG1S(); overshoot.writeUInt32LE(overshoot.readUInt32LE(0xb4) + 4, 0xb4);
  assert.throws(() => parseG1S(overshoot), /Inconsistent G1S DXBC region/);
});

test("G1S rejects malformed DXBC blobs", () => {
  assert.throws(() => parseG1S(buildG1S({blobs: [dxbc({chunks: [["SHEX", 4], ["SHEX", 4]]})]})), /Duplicate DXBC SHEX/);
  assert.throws(() => parseG1S(buildG1S({blobs: [Buffer.concat([Buffer.from("NOPE"), Buffer.alloc(60)])]})), /DXBC shader blob/);
  assert.throws(() => parseG1S(buildG1S({blobs: [dxbc({declaredSize: 4})]})), /DXBC shader size/);
  assert.throws(() => parseG1S(buildG1S({blobs: [dxbc({offsetOverride: {index: 0, value: 4}})]})), /chunk offset/);
  assert.throws(() => parseG1S(buildG1S({blobs: [dxbc({offsetOverride: {index: 1, value: 52}})]})), /Overlapping DXBC chunks/);
  assert.throws(() => parseG1S(buildG1S({blobs: [dxbc({sizeOverride: {type: "SHEX", value: 9999}})]})), /binary range/);
  const many = Array.from({length: 65}, () => ["RDEF", 0]);
  assert.throws(() => parseG1S(buildG1S({blobs: [dxbc({chunks: many})]})), /chunk count exceeds/);
  const blobs = Array.from({length: 4097}, () => dxbc({chunks: []}));
  assert.throws(() => parseG1S(buildG1S({blobs})), /blob count exceeds/);
});

test("G1S bounds-checks every field against the file", () => {
  // A chunk that starts inside the blob but whose data runs past its end.
  const bytes = buildG1S();
  const g1 = parseG1S(bytes);
  assert.equal(g1.blobs[0].chunks.at(-1).type, "STAT");
  const chunkOffset = g1.dxbcOffset + 32 + 4 * 5;
  const ragged = Buffer.from(bytes);
  ragged.writeUInt32LE(bytes.length, chunkOffset + 4); // RDEF size now overflows the blob
  assert.throws(() => parseG1S(ragged), /binary range/);
  // Chunk table larger than the blob itself.
  const tableHeavy = dxbc({chunks: [["RDEF", 0]], chunkCount: 8});
  assert.throws(() => parseG1S(buildG1S({blobs: [tableHeavy]})), /binary range/);
});
