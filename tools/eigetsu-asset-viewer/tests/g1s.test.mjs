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
    fmt: String, size: String, details() {}, metrics() {}, updateResearchFieldCounts() {},
    wasmHost: {available: false, reason: "WASM shader translation is unavailable.", generation: 0,
      cancel() { return ++this.generation; }, service() { return null; }}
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
  // The DXBC walk lives in dxbc.js, so its range error says DXBC.
  assert.throws(() => parseG1S(buildG1S({totalSize: 4})), /binary range/);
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


// Synthetic metadata-graph G1S: one VS and one PS DXBC program plus the
// index, shader and sampler tables the graph decoder reads.
function buildGraphG1S({version = "5000", indexEntries = 2, gridCount = indexEntries,
  samplerTable = null, vsTableOffset = null} = {}) {
  const vs = dxbc({stage: 1}), ps = dxbc({stage: 0});
  const region = Buffer.concat([vs, ps]);
  const entrySize = version === "5000" ? 20 : 16;
  const indexOffset = 0xb8;
  const vsTable = indexOffset + indexEntries * entrySize;
  const psTable = vsTable + 8;
  const samplerTableAt = psTable + 8;
  const nameOffset = samplerTableAt + 4 + 2 * 12;
  const names = Buffer.from("sDiffuse\0__smpsDiffuse\0");
  const dxbcOffset = nameOffset + names.length;
  const file = Buffer.alloc(dxbcOffset + region.length);
  file.write("_S2G", 0, "latin1");
  file.write(version, 4, "latin1");
  file.writeUInt32LE(file.length, 8);
  file.writeUInt32LE(0x00100001, 0x0c);
  file.write("PB2-GRAPH", 0x10, "latin1");
  file.write("0000", 0x30, "latin1");
  const field = (index, value) => file.writeUInt32LE(value, 0x34 + index * 4);
  field(2, 1);            // nPassNum
  field(5, gridCount);    // nSceneSettingNum
  field(13, 1);           // nVertexShaderNum
  field(14, 1);           // nPixelShaderNum
  field(24, indexOffset); // nIndexTableOffset
  field(25, vsTableOffset ?? vsTable);
  field(26, psTable);
  field(31, dxbcOffset);
  field(32, region.length);
  for (let i = 0; i < indexEntries; i++) {
    const at = indexOffset + i * entrySize;
    file.writeInt16LE(0, at);
    file.writeInt16LE(0, at + 2);
    file.writeUInt32LE(samplerTable ?? samplerTableAt, at + 4);
    for (let offset = 8; offset < entrySize; offset += 2) file.writeInt16LE(-1, at + offset);
  }
  file.writeUInt32LE(0, vsTable);
  file.writeUInt32LE(vs.length, vsTable + 4);
  file.writeUInt32LE(vs.length, psTable);
  file.writeUInt32LE(ps.length, psTable + 4);
  file.writeUInt16LE(2, samplerTableAt);
  file.writeUInt16LE(0, samplerTableAt + 2);
  const sampler = (i, usage, register, name) => {
    const at = samplerTableAt + 4 + i * 12;
    file.writeInt16LE(usage, at);
    file.writeInt16LE(0, at + 2);
    file.writeInt16LE(register, at + 4);
    file.writeInt16LE(i, at + 6);
    file.writeUInt32LE(nameOffset + name, at + 8);
  };
  sampler(0, 3, 0, 0);
  sampler(1, 27, 1, 9);
  names.copy(file, nameOffset);
  region.copy(file, dxbcOffset);
  return file;
}

test("G1S decodes the metadata graph index and sampler tables", () => {
  const g = parseG1S(buildGraphG1S());
  assert.equal(g.graph.entrySize, 20);
  assert.equal(g.graph.gridSize, 2);
  assert.equal(g.graph.indexEntries.length, 2);
  assert.equal(g.graph.indexTruncated, false);
  const entry = g.graph.indexEntries[0];
  assert.equal(entry.vs, 0);
  assert.equal(entry.ps, 0);
  assert.equal(entry.hs, -1);
  assert.equal(entry.ds, -1);
  assert.equal(entry.unknown0, -1);
  assert.equal(entry.samplerTableOffset, g.graph.samplerTables[0].offset);
  // Both entries share one sampler table, parsed once.
  assert.equal(g.graph.samplerTables.length, 1);
  assert.deepEqual(entry.samplers.map(s => [s.name, s.usage, s.usageName, s.samplerRegister, s.texCoordSet]), [
    ["sDiffuse", 3, "NORMALMAP", 0, 0],
    ["__smpsDiffuse", 27, "AMBIENT_SPECULARMAP", 1, 1]
  ]);
  assert.deepEqual(g.graph.settings.map(s => s.count), [2, 0, 0, 0, 0, 0, 0, 1]);
  assert.equal(g.graph.shaderTables.vs.count, 1);
  assert.equal(g.graph.shaderTables.vs.consistent, true);
  assert.equal(g.graph.shaderTables.ps.consistent, true);
  assert.deepEqual(g.graph.issues, []);
  assert.equal(g.blobs[0].stage, "vs");
  assert.equal(g.blobs[0].stageIndex, 0);
  assert.equal(g.blobs[1].stage, "ps");
  assert.equal(g.blobs[1].stageIndex, 0);
});

test("G1S parses 16-byte index entries in v3000 and v4000", () => {
  for (const version of ["3000", "4000"]) {
    const g = parseG1S(buildGraphG1S({version}));
    assert.equal(g.graph.entrySize, 16);
    assert.equal(g.graph.indexEntries.length, 2);
    assert.equal(g.graph.indexEntries[0].unknown0, null);
    assert.equal(g.graph.indexEntries[0].samplers.length, 2);
  }
});

test("G1S reports graph problems instead of reading past the metadata region", () => {
  const truncated = parseG1S(buildGraphG1S({indexEntries: 1, gridCount: 10000}));
  assert.equal(truncated.graph.indexTruncated, true);
  assert.ok(truncated.graph.issues.some(text => text.includes("settings grid implies")));
  const badSampler = parseG1S(buildGraphG1S({samplerTable: 0xfffffff0}));
  assert.ok(badSampler.graph.issues.some(text => text.includes("Sampler table offset")));
  assert.equal(badSampler.graph.indexEntries[0].samplers.length, 0);
  const badVs = parseG1S(buildGraphG1S({vsTableOffset: 4}));
  assert.ok(badVs.graph.issues.some(text => text.includes("VS shader table")));
  assert.equal(badVs.graph.shaderTables.vs.consistent, false);
});

test("G1S inspector lists index entries and shows the selected entry's programs", () => {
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
    setAttribute(name, value) { this[name] = value; }
  }
  const elements = new Map();
  const $ = id => { if (!elements.has(id)) elements.set(id, new Element(id)); return elements.get(id); };
  const node = (tag, text) => new Element(tag, text);
  const showG1S = runInNewContext(app.slice(start, end) + "\nshowG1S", {
    $, node, document: {createTextNode: text => node("#text", text)},
    fmt: String, size: String, details() {}, metrics() {}, updateResearchFieldCounts() {},
    wasmHost: {available: false, reason: "WASM shader translation is unavailable.", generation: 0,
      cancel() { return ++this.generation; }, service() { return null; }}
  });
  const textOf = element => (element.text ?? "") + element.children.map(textOf).join(" ");
  const blob = (index, stage, stageIndex) => ({
    index, offset: 0x1000 + index, size: 100, stage, stageIndex, stageLabel: stage + "_5_0",
    chunks: [{type: "RDEF", offset: 52, size: 16}], instructionCount: 12 + index,
    cbuffers: [{name: "$Globals", size: 64, variableCount: 2}],
    resources: stage === "vs" ? [{name: "sDiffuse", type: 2, bindPoint: 0}] : [{name: "__smpsDiffuse", type: 3, bindPoint: 0}],
    inputs: {headerWord: 8, elements: [{name: "TEXCOORD", index: 0, register: 0, mask: "xy", usedMask: "xy"}]},
    outputs: {headerWord: 8, elements: [{name: "SV_Target", index: 0, register: 0, mask: "xyzw", usedMask: "xyzw"}]},
    programErrors: []
  });
  showG1S({size: 1, data: {
    version: "5000", shaderVersion: "0000", name: "PB2-GRAPH", metadataSize: 0x100,
    metadataStrings: [], metadataStringsTruncated: false,
    blobs: [blob(0, "vs", 10), blob(1, "ps", 10)],
    graph: {
      indexTableOffset: 0xb8, indexEntryCount: 2, gridSize: 2, entrySize: 20, indexTruncated: false,
      settings: [{label: "Scene", count: 1}, {label: "Pass", count: 1}],
      samplerTables: [{}],
      shaderTables: {vs: {count: 1, consistent: true, programIndices: [0]}, ps: {count: 1, consistent: true, programIndices: [1]}},
      indexEntries: [
        {ordinal: 0, vs: 0, ps: 0, hs: -1, ds: -1, gs: -1, cs: -1, samplerTableOffset: 0xf0,
          samplers: [{usage: 3, usageName: "NORMALMAP", samplerRegister: 0, texCoordSet: 0, name: "sDiffuse"}]},
        {ordinal: 1, vs: 5, ps: 0, hs: -1, ds: -1, gs: -1, cs: -1, samplerTableOffset: 0xf0, samplers: []}
      ],
      issues: []
    }
  }});
  const indexRows = $("g1s-index-rows");
  assert.equal(indexRows.children.length, 2);
  assert.match(textOf(indexRows.children[0]), /Inspect/);
  assert.match(textOf(indexRows.children[0]), /0xf0/);
  // Entry 0 is selected on open: its sampler and both programs are decoded.
  let detail = textOf($("g1s-detail"));
  assert.match(detail, /Entry 0/);
  assert.match(detail, /WASM shader translation is unavailable/, "the unavailable state is stated, not a broken control");
  assert.match(detail, /NORMALMAP \(3\)/);
  assert.match(detail, /sDiffuse/);
  assert.match(detail, /Instructions 12/);
  assert.match(detail, /\$Globals \(64 B, 2 vars\)/);
  assert.match(detail, /sDiffuse \(t0\)/);
  assert.match(detail, /TEXCOORD0 r0\.xy/);
  // Selecting entry 1 re-renders the detail with its unresolved VS reference.
  indexRows.children[1].children[7].children[0].handlers.click();
  detail = textOf($("g1s-detail"));
  assert.match(detail, /Entry 1/);
  assert.match(detail, /outside the stage table/);
  assert.match(detail, /Instructions 13/);
});

test("G1S resolves shader table order and rejects a wrong-stage program", () => {
  const original = buildGraphG1S();
  const oldDx = original.readUInt32LE(0xb0);
  const vsTable = original.readUInt32LE(0x34 + 25 * 4);
  const psTable = original.readUInt32LE(0x34 + 26 * 4);
  const vsSize = original.readUInt32LE(vsTable + 4);
  const psSize = original.readUInt32LE(psTable + 4);
  // Insert one VS table pair and append a second VS blob.
  const extra = dxbc({stage: 1});
  const file = Buffer.concat([original.subarray(0, psTable), Buffer.alloc(8),
    original.subarray(psTable), extra]);
  file.writeUInt32LE(file.length, 8);
  file.writeUInt32LE(oldDx + 8, 0xb0);
  file.writeUInt32LE(vsSize + psSize + extra.length, 0xb4);
  file.writeUInt32LE(2, 0x34 + 13 * 4);
  file.writeUInt32LE(psTable + 8, 0x34 + 26 * 4);
  for (let i = 0; i < 2; i++) {
    const at = 0xb8 + i * 20 + 4;
    file.writeUInt32LE(file.readUInt32LE(at) + 8, at);
  }
  file.writeUInt32LE(vsSize + psSize, vsTable);
  file.writeUInt32LE(extra.length, vsTable + 4);
  file.writeUInt32LE(0, vsTable + 8);
  file.writeUInt32LE(vsSize, vsTable + 12);
  const parsed = parseG1S(file);
  assert.equal(parsed.graph.shaderTables.vs.consistent, true);
  assert.deepEqual(parsed.graph.shaderTables.vs.programIndices, [2, 0]);
  file.writeUInt32LE(vsSize, vsTable);
  file.writeUInt32LE(psSize, vsTable + 4);
  const wrong = parseG1S(file);
  assert.equal(wrong.graph.shaderTables.vs.consistent, false);
  assert.ok(wrong.graph.issues.some(x => x.includes("VS shader table")));
});

test("G1S limits total decoded sampler records across distinct tables", () => {
  const original = buildGraphG1S({indexEntries: 65});
  const dx = original.readUInt32LE(0xb0), stride = 4 + 1024 * 12;
  const tables = Buffer.alloc(65 * stride);
  const file = Buffer.concat([original.subarray(0, dx), tables, original.subarray(dx)]);
  file.writeUInt32LE(file.length, 8);
  file.writeUInt32LE(dx + tables.length, 0xb0);
  for (let i = 0; i < 65; i++) {
    file.writeUInt32LE(dx + i * stride, 0xb8 + i * 20 + 4);
    file.writeUInt16LE(1024, dx + i * stride);
  }
  const graph = parseG1S(file).graph;
  assert.equal(graph.samplerTables.reduce((n, table) => n + table.records.length, 0), 65536);
  assert.ok(graph.issues.some(x => x.includes("total viewer record limit")));
});
