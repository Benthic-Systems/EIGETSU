// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseKTS, estimateKTSBytes, categoryLabel, layoutSignature, CATEGORY_LABELS} from "../src/kts.js";

// Entirely synthetic KTS bytes. No game data is embedded.
const PROLOGUE = [{a: 1, b: 1}, {a: 2, b: 59}, {a: 3, b: 8}, {a: 5, b: 0}];
const C = 0x00040004;

function buildKTS({records = PROLOGUE, magic = "GSTK", reserved0 = 0, countHigh = 1,
  trailer = 1, countOverride = null, c = C} = {}) {
  const file = Buffer.alloc(16 + records.length * 12);
  file.write(magic, 0, "latin1");
  file.writeUInt32LE(reserved0, 4);
  file.writeUInt16LE(countOverride ?? records.length, 8);
  file.writeUInt16LE(countHigh, 10);
  file.writeUInt32LE(trailer, 12);
  records.forEach((record, i) => {
    const at = 16 + i * 12;
    file.writeUInt32LE(record.index ?? i, at);
    file.writeUInt16LE(record.a, at + 4);
    file.writeUInt16LE(record.b, at + 6);
    file.writeUInt32LE(record.c ?? c, at + 8);
  });
  return file;
}
const slots = n => Array.from({length: n}, (_, i) => ({a: i % 2 ? 66 : 1, b: 0}));

test("KTS parses the verified header and prologue", () => {
  const k = parseKTS(buildKTS());
  assert.equal(k.kind, "texture-slots");
  assert.equal(k.magic, "GSTK");
  assert.equal(k.reserved0, 0);
  assert.equal(k.count, 4);
  assert.equal(k.countHigh, 1);
  assert.equal(k.trailer, 1);
  assert.equal(k.flaggedCount, 0);
  assert.deepEqual(k.records, [
    {index: 0, a: 1, b: 1, c: C, flagged: false},
    {index: 1, a: 2, b: 59, c: C, flagged: false},
    {index: 2, a: 3, b: 8, c: C, flagged: false},
    {index: 3, a: 5, b: 0, c: C, flagged: false}
  ]);
});

test("KTS exposes the constant header words instead of enforcing them", () => {
  const k = parseKTS(buildKTS({reserved0: 7, countHigh: 2, trailer: 9}));
  assert.equal(k.reserved0, 7);
  assert.equal(k.countHigh, 2);
  assert.equal(k.trailer, 9);
  assert.equal(k.records.length, 4);
});

test("KTS flags the 0x10000 index bit without interpreting it", () => {
  const records = [...PROLOGUE, {index: 0x10006, a: 19, b: 0}, {index: 0x10000, a: 30, b: 30}, {index: 0xffff, a: 73, b: 0}];
  const k = parseKTS(buildKTS({records}));
  assert.equal(k.records[4].index, 0x10006);
  assert.equal(k.records[4].flagged, true);
  assert.equal(k.records[5].flagged, true);
  assert.equal(k.records[6].flagged, false, "low bits alone are not the flag");
  assert.equal(k.records[0].flagged, false);
  assert.equal(k.flaggedCount, 2);
});

test("KTS rejects a size that does not match the slot count", () => {
  const file = buildKTS();
  assert.throws(() => parseKTS(file.subarray(0, file.length - 4)), /size does not match the slot count/);
  assert.throws(() => parseKTS(Buffer.concat([file, Buffer.alloc(12)])), /size does not match the slot count/);
  assert.throws(() => parseKTS(buildKTS({countOverride: 5})), /size does not match the slot count/);
  assert.throws(() => parseKTS(buildKTS({countOverride: 3})), /size does not match the slot count/);
});

test("KTS caps the slot count", () => {
  assert.equal(parseKTS(buildKTS({records: slots(4096)})).count, 4096);
  assert.throws(() => parseKTS(buildKTS({records: slots(4097)})), /slot count exceeds the viewer limit/);
});

test("KTS bounds-checks the header and accepts offset views", () => {
  assert.throws(() => parseKTS(Buffer.alloc(0)), /KTS binary range/);
  assert.throws(() => parseKTS(Buffer.alloc(15)), /KTS binary range/);
  assert.throws(() => parseKTS("not bytes"), /binary buffer/);
  assert.throws(() => parseKTS(buildKTS({magic: "XTKS"})), /GSTK/);
  const padded = Buffer.concat([Buffer.alloc(8), buildKTS()]);
  const view = new DataView(padded.buffer, padded.byteOffset + 8, padded.length - 8);
  assert.equal(parseKTS(view).count, 4);
  assert.equal(parseKTS(new Uint8Array(buildKTS())).records.length, 4);
});

test("KTS labels only the strongly supported categories", () => {
  assert.deepEqual(categoryLabel(1), {label: "albedo", confidence: "strongly supported"});
  assert.deepEqual(categoryLabel(3), {label: "normal/height", confidence: "strongly supported"});
  assert.deepEqual(categoryLabel(5), {label: "BC4-like", confidence: "strongly supported"});
  for (const a of [0, 2, 19, 24, 29, 30, 37, 39, 41, 49, 55, 66, 70, 71, 72, 73, 0xffff]) {
    const reading = categoryLabel(a);
    assert.equal(reading.confidence, "unknown", String(a));
    assert.equal(reading.label, "category " + a);
  }
  assert.deepEqual([...CATEGORY_LABELS.keys()], [1, 3, 5]);
});

test("KTS layout signature names the fixed prologue and the extra slots", () => {
  assert.equal(layoutSignature([]), "unrecognized prologue (0 slots)");
  assert.equal(layoutSignature(PROLOGUE), "base 4");
  assert.equal(layoutSignature([...PROLOGUE, {a: 66}]), "base 4 + 66");
  assert.equal(layoutSignature([...PROLOGUE, {a: 19}, {a: 73}, {a: 66}, {a: 30}, {a: 30}]),
    "base 4 + 19 + 73 + 66 + 30 + 30");
});

test("KTS layout signatures reject mismatched prologues and bound long labels", () => {
  assert.equal(layoutSignature(PROLOGUE.slice(0, 3)), "unrecognized prologue (3 slots)");
  assert.equal(layoutSignature([{a: 1, b: 2}, ...PROLOGUE.slice(1)]),
    "unrecognized prologue (4 slots)");
  const signature = layoutSignature([...PROLOGUE, ...slots(4092)]);
  assert.match(signature, /… \(4068 more\)$/);
  assert.ok(signature.length < 200);
});

test("KTS memory estimate counts the source once and grows with records", () => {
  const small = parseKTS(buildKTS());
  const large = parseKTS(buildKTS({records: slots(8)}));
  assert.equal(estimateKTSBytes(small), small.view.byteLength + 256 + 4 * 96);
  assert.ok(estimateKTSBytes(large) > estimateKTSBytes(small));
  const backing = Buffer.alloc(10000);
  buildKTS().copy(backing, 100);
  const sliced = parseKTS(backing.subarray(100, 164));
  assert.equal(estimateKTSBytes(sliced), backing.buffer.byteLength + 256 + 4 * 96);
});

test("KTS listing renders labels and a count-matched KTID join", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const start = app.indexOf("// KTS is a read-only slot listing"), end = app.indexOf("function show(){", start);
  assert.ok(start >= 0 && end > start);
  class Element {
    constructor(tag, text) { this.tag = tag; this.textContent = text; this.children = []; this.hidden = false; this.handlers = {}; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    addEventListener(type, fn) { this.handlers[type] = fn; }
  }
  const elements = new Map();
  const node = (tag, text) => new Element(tag, text);
  const $ = id => { if (!elements.has(id)) elements.set(id, node(id)); return elements.get(id); };
  const records = [
    {index: 0, a: 1, b: 1, c: C, flagged: false},
    {index: 1, a: 66, b: 66, c: C, flagged: false},
    {index: 2, a: 3, b: 8, c: C, flagged: false},
    {index: 0x10002, a: 5, b: 0, c: C, flagged: true}
  ];
  const library = [
    {id: "k1", name: "a.kts", data: {records, flaggedCount: 1, reserved0: 0, countHigh: 1, trailer: 1}},
    {id: "t1", name: "a.ktid", kind: "ktid",
      data: {records: [0x11111111, 0x22222222, 0x33333333, 0x44444444].map((object, slot) => ({slot, object}))}}
  ];
  const show = runInNewContext(app.slice(start, end) + "\nshowKTS", {
    $, node, fmt: String, size: String, details() {}, metrics() {}, library, updateResearchFieldCounts() {},
    hash8: n => "0x" + n.toString(16).padStart(8, "0"),
    categoryLabel: a => a === 1 ? {label: "albedo", confidence: "strongly supported"}
      : a === 3 ? {label: "normal/height", confidence: "strongly supported"}
      : a === 5 ? {label: "BC4-like", confidence: "strongly supported"}
      : {label: "category " + a, confidence: "unknown"},
    layoutSignature: () => "base 4",
    document: {createTextNode: text => node("#text", text)}
  });
  show(library[0]);
  assert.match($("kts-summary").textContent, /GSTK .* 4 slots .* layout base 4/);
  const rows = $("kts-rows").children;
  assert.equal(rows.length, 4);
  assert.match(rows[0].children[5].textContent, /albedo · strongly supported/);
  assert.match(rows[1].children[5].textContent, /category 66 · unknown/);
  assert.match(rows[3].children[1].textContent, /0x10000 flag - unknown/);
  assert.match($("kts-join").textContent, /count-matched join with a.ktid/);
  assert.match($("kts-join").textContent, /not a verified mapping/);
  assert.equal(rows[2].children[6].textContent, "0x33333333");
  // Two matching KTID tables make the positional join ambiguous.
  library.push({id: "t2", name: "b.ktid", kind: "ktid",
    data: {records: [1, 2, 3, 4].map((object, slot) => ({slot, object}))}});
  show(library[0]);
  assert.match($("kts-join").textContent, /unresolved: 2 open KTID tables have 4 entries/);
  assert.equal($("kts-rows").children[2].children[6].textContent, "·");
});
