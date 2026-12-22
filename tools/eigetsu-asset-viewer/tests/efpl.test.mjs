// SPDX-License-Identifier: GPL-3.0-only
// Synthetic EFPL fixtures only; no game data is embedded. The shape rules and
// real-corpus checks come from verification/efpl-grammar-2026-12-22.md. Real
// extraction files are opened in place and those tests skip when absent.
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {join} from "node:path";
import {runInNewContext} from "node:vm";
import {parseEFPL, classifyEFPL, efplRows, dvsRecord, estimateEFPLBytes, EFPL_LIMITS,
  EFPL_UNKNOWN_NOTE, EFPL_DVS_NOTE, EVIDENCE} from "../src/efpl.js";

const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const f32 = n => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b; };
const inf = () => u32(0x7f800000);
const cat = (...parts) => Buffer.concat(parts.flat(Infinity));
const ascii = text => Buffer.from(text, "ascii");
const tail = (fill = 0) => Buffer.alloc(4156, fill);

// A well-formed 0x20-led payload: 32,32, count, header float, stream, tail.
function led20(words, headerFloat = 1e-5) {
  return cat(u32(32), u32(32), u32(words.length), f32(headerFloat), words, tail());
}

const rec2000 = (x, y, z, distance, packed) =>
  cat(f32(x), f32(y), f32(z), f32(distance), u32(packed));
const rec1000 = (packed, x, y, z, distance) =>
  cat(u32(packed), f32(x), f32(y), f32(z), f32(distance));
const dvs = (version, records) =>
  cat(ascii("_DVS"), ascii(version), u32(records.length), records);

test("the shape classifier covers the five surveyed shapes plus empty", () => {
  const cases = [
    [Buffer.alloc(16384, 0xff), "filler", EVIDENCE.VERIFIED],
    [cat(ascii("_DVS"), ascii("2000"), u32(0)), "dvs", EVIDENCE.VERIFIED],
    [cat(u32(32), u32(32)), "20-led", EVIDENCE.VERIFIED],
    [Buffer.alloc(16), "zero-led", EVIDENCE.VERIFIED],
    [Buffer.from("mixed payload"), "other", EVIDENCE.UNKNOWN],
    [Buffer.alloc(0), "empty", EVIDENCE.UNKNOWN]
  ];
  for (const [payload, key, evidence] of cases) {
    const family = classifyEFPL(payload);
    assert.equal(family.key, key);
    assert.equal(family.evidence, evidence, key);
    assert.equal(parseEFPL(payload).family.key, key, "parse agrees for " + key);
  }
  assert.equal(classifyEFPL(Buffer.alloc(8, 0xff)).key, "filler", "filler needs no header");
  assert.equal(classifyEFPL(Buffer.alloc(8)).key, "other", "zero-led needs 16 bytes");
  assert.equal(classifyEFPL(cat(u32(32), u32(33))).key, "other", "32,33 is not 0x20-led");
});

test("the 0x20-led size law holds for a well-formed payload", () => {
  const words = [f32(1.5), f32(-2), inf(), u32(0x80001234), u32(0x42)];
  const data = parseEFPL(led20(words));
  assert.equal(data.family.key, "20-led");
  const h = data.header20;
  assert.equal(h.count, 5);
  assert.equal(h.expectedSize, 16 + 4 * 5 + 4156);
  assert.equal(data.size, h.expectedSize);
  assert.equal(h.sizeLawHolds, true);
  assert.equal(h.difference, 0);
  assert.equal(h.headerFloat, Math.fround(1e-5));
  assert.equal(h.streamWords, 5);
  assert.equal(h.readableWords, 5);
  assert.equal(h.truncatedStream, false);
  assert.equal(h.tailOffset, 36);
  assert.equal(h.tailWords, 1039);
  assert.equal(h.tailComplete, true);
});

test("a violated size law is a warning, not a reject", () => {
  const short = parseEFPL(cat(u32(32), u32(32), u32(5), f32(0), Buffer.alloc(12), tail()));
  assert.equal(short.family.key, "20-led");
  assert.equal(short.header20.count, 5);
  assert.equal(short.header20.sizeLawHolds, false);
  assert.equal(short.header20.difference, -8);
  assert.equal(short.header20.truncatedStream, false, "three of five stream words are present");

  const long = parseEFPL(cat(led20([]), Buffer.alloc(8, 0xaa)));
  assert.equal(long.header20.sizeLawHolds, false);
  assert.equal(long.header20.difference, 8);
  assert.equal(long.header20.tailComplete, true, "the tail is located by the declared count");

  const truncated = parseEFPL(cat(u32(32), u32(32), u32(10), f32(0)));
  assert.equal(truncated.header20.readableWords, 0);
  assert.equal(truncated.header20.truncatedStream, true);
  assert.equal(truncated.header20.tailWords, 0);
  assert.equal(truncated.header20.tailComplete, false);
  assert.equal(truncated.stream.words, 0);
  assert.equal(truncated.stream.floatShare, null);

  const huge = parseEFPL(cat(u32(32), u32(32), u32(0xffffffff), f32(0), Buffer.alloc(8)));
  assert.equal(huge.header20.count, 0xffffffff);
  assert.equal(huge.header20.readableWords, 2);
  assert.equal(huge.header20.sizeLawHolds, false);
});

test("the stream profile counts floats, index words, +inf and flag bits", () => {
  const words = [f32(1.5), f32(-2.5), inf(), u32(0x80001234), u32(0x42),
    u32(0x5000), u32(0x40000000), u32(0x7fc00000), u32(0)];
  const data = parseEFPL(led20(words));
  const s = data.stream;
  assert.equal(s.words, 9);
  assert.equal(s.floatWords, 7, "1.5, -2.5, the two small ints, 0x80001234, 0x40000000 and 0");
  assert.equal(s.floatShare, 7 / 9);
  assert.equal(s.infCount, 1);
  assert.equal(s.bit30Words, 4, "-2.5, +inf, 0x40000000 and the NaN all set bit 30");
  assert.equal(s.bit31Words, 2, "-2.5 and 0x80001234 set bit 31");
  assert.equal(s.indexWords, 3);
  assert.equal(s.indexShare, 3 / 9);
  assert.deepEqual({tagged: s.index.tagged, plain: s.index.plain, distinct: s.index.distinct,
    min: s.index.min, max: s.index.max, width: s.index.width,
    within14Bit: s.index.within14Bit, straddles14Bit: s.index.straddles14Bit},
  {tagged: 1, plain: 2, distinct: 3, min: 66, max: 20480, width: 20414,
    within14Bit: 2, straddles14Bit: true});

  const narrow = parseEFPL(led20([u32(0x80000005), u32(0x42)])).stream.index;
  assert.equal(narrow.min, 5);
  assert.equal(narrow.max, 66);
  assert.equal(narrow.straddles14Bit, false);
  assert.equal(parseEFPL(led20([f32(1), f32(2)])).stream.index, null,
    "no index-shaped words means no window");
});

test("_DVS v2000 records expose a unit direction, distance and an Unknown packed word", () => {
  const data = parseEFPL(dvs("2000", [rec2000(1, 0, 0, 5, 0xdeadb397),
    rec2000(0, 1, 0, 4, 0xbeefc5b3), rec2000(0.6, 0.8, 0, 3, 0x1234a9ff)]));
  const d = data.dvs;
  assert.equal(d.version, "2000");
  assert.equal(d.supported, true);
  assert.equal(d.count, 3);
  assert.equal(d.sizeMatches, true);
  assert.equal(d.layout, "x, y, z, distance, packed");
  assert.equal(d.directionWord, 0);
  assert.equal(d.distanceWord, 3);
  assert.equal(d.packedWord, 4);
  assert.equal(d.readableRecords, 3);
  assert.equal(d.unitRows, 3);
  assert.equal(d.unitShare, 1);
  assert.equal(d.distanceNonIncreasing, true);
  assert.equal(d.distanceViolations, 0);
  assert.equal(d.packedExample, 0xdeadb397);
  assert.equal(d.packedLow16Distinct, 3);
  assert.equal(d.note, EFPL_DVS_NOTE);

  const first = dvsRecord(data, 0);
  assert.deepEqual(first.direction, [1, 0, 0]);
  assert.equal(first.length, 1);
  assert.equal(first.distance, 5);
  assert.equal(first.packed, 0xdeadb397);
  assert.equal(first.high16, 0xdead);
  assert.equal(first.low16, 0xb397);
  assert.equal(dvsRecord(data, 3), null);
  assert.equal(dvsRecord(data, -1), null);
  assert.equal(dvsRecord(data, 0.5), null);
});

test("_DVS v1000 reads the packed word first and reports a distance-order violation", () => {
  const data = parseEFPL(dvs("1000", [rec1000(0x11, 1, 0, 0, 1), rec1000(0x22, 0, 1, 0, 2)]));
  const d = data.dvs;
  assert.equal(d.layout, "packed, x, y, z, distance");
  assert.equal(d.directionWord, 1);
  assert.equal(d.distanceWord, 4);
  assert.equal(d.packedWord, 0);
  assert.deepEqual(dvsRecord(data, 1).direction, [0, 1, 0]);
  assert.equal(dvsRecord(data, 0).packed, 0x11);
  assert.equal(d.distanceNonIncreasing, false);
  assert.equal(d.distanceViolations, 1);
  assert.equal(d.firstDistanceViolation, 1);
  assert.match(d.note, /not part of the verified v2000 nesting/);
});

test("_DVS size rule, truncation and unsupported versions stay bounded", () => {
  const trailing = parseEFPL(cat(dvs("2000", [rec2000(1, 0, 0, 1, 0)]), Buffer.alloc(4)));
  assert.equal(trailing.dvs.difference, 4);
  assert.equal(trailing.dvs.sizeMatches, false);
  assert.equal(trailing.dvs.recordShapeEvidence, EVIDENCE.UNKNOWN);
  assert.equal(trailing.dvs.readableRecords, 1);

  const truncated = parseEFPL(cat(ascii("_DVS"), ascii("2000"), u32(5), rec2000(1, 0, 0, 1, 0), rec2000(1, 0, 0, 0.5, 0)));
  assert.equal(truncated.dvs.readableRecords, 2, "records are limited by the bytes that exist");
  assert.equal(truncated.dvs.distanceNonIncreasing, true);

  const unsupported = parseEFPL(cat(ascii("_DVS"), ascii("3000"), u32(2), Buffer.alloc(40)));
  assert.equal(unsupported.dvs.supported, false);
  assert.equal(unsupported.dvs.layout, null);
  assert.equal(dvsRecord(unsupported, 0), null);

  const tagOnly = parseEFPL(ascii("_DVS"));
  assert.equal(tagOnly.dvs.version, "");
  assert.equal(tagOnly.dvs.count, null);
});

test("mixed and truncated payloads never read out of bounds", () => {
  for (let length = 0; length <= 24; length++) {
    const bytes = Buffer.alloc(length);
    for (let i = 0; i < length; i++) bytes[i] = (i * 37 + 11) & 0xff;
    const data = parseEFPL(bytes);
    assert.equal(data.size, length);
    assert.ok([EVIDENCE.VERIFIED, EVIDENCE.UNKNOWN].includes(data.family.evidence));
    assert.ok(data.preview.length <= EFPL_LIMITS.previewBytes);
    if (data.header20) assert.ok(data.header20.readableWords >= 0);
    if (data.dvs) for (let i = 0; i < 4; i++) assert.equal(dvsRecord(data, i) === null || typeof dvsRecord(data, i) === "object", true);
  }
  assert.throws(() => parseEFPL("not bytes"), /binary buffer/);
});

test("the hex preview and filler scan keep their caps", () => {
  const data = parseEFPL(Buffer.alloc(EFPL_LIMITS.previewBytes + 64, 0x11));
  assert.equal(data.preview.length, EFPL_LIMITS.previewBytes);
  assert.equal(data.preview.hex.split(" ").length, EFPL_LIMITS.previewBytes);
  assert.equal(data.preview.truncated, true);
  const small = parseEFPL(Buffer.from([1, 2, 3]));
  assert.equal(small.preview.hex, "01 02 03");
  const over = parseEFPL(Buffer.alloc(EFPL_LIMITS.fillerScanLimit + 4, 0xff));
  assert.equal(over.filler.allFF, true);
  assert.equal(over.filler.wholeFile, false);
  assert.equal(over.family.key, "other", "filler is not claimed past the scan cap");
});

test("a view with a non-zero byte offset classifies the same payload", () => {
  const payload = dvs("2000", [rec2000(1, 0, 0, 2, 0x01020304)]);
  const outer = Buffer.alloc(payload.length + 9, 0xaa);
  payload.copy(outer, 5);
  const slice = new Uint8Array(outer.buffer, outer.byteOffset + 5, payload.length);
  const data = parseEFPL(slice);
  assert.equal(data.family.key, "dvs");
  assert.equal(data.dvs.sizeMatches, true);
  assert.deepEqual(dvsRecord(data, 0).direction, [1, 0, 0]);
  assert.equal(data.preview.hex, payload.toString("hex").match(/../g).join(" "));
});

test("every panel row carries an evidence label and no invented field names", () => {
  const labels = new Set(Object.values(EVIDENCE));
  const fixtures = [
    Buffer.alloc(16384, 0xff),
    led20([f32(1), u32(0x80001234), inf()]),
    cat(u32(32), u32(32), u32(9), f32(0), Buffer.alloc(4)),
    dvs("2000", [rec2000(1, 0, 0, 2, 0x01020304)]),
    dvs("1000", [rec1000(1, 1, 0, 0, 2)]),
    Buffer.alloc(16), Buffer.alloc(0), Buffer.from("mixed payload")
  ];
  for (const fixture of fixtures) {
    const rows = efplRows(parseEFPL(fixture));
    assert.ok(rows.length >= 4);
    for (const row of rows) {
      assert.ok(row.label && typeof row.value === "string", row.label);
      assert.ok(labels.has(row.evidence), row.label + " has evidence " + row.evidence);
      assert.ok(!/^(Parameter|Pass|Type tag|Resource link)/.test(row.label),
        "no invented row: " + row.label);
    }
    assert.ok(rows.some(row => row.label === "Family"));
    assert.ok(rows.some(row => row.label === "Size"));
  }
  const lead = efplRows(parseEFPL(led20([f32(1)])));
  for (const label of ["Count @8", "Size law", "Header float @12", "Float share",
    "Index-word share", "+inf sentinels", "Fixed tail"]) assert.ok(lead.some(row => row.label === label), label);
  assert.equal(lead.find(row => row.label === "Header float @12").evidence, EVIDENCE.UNKNOWN);
  assert.equal(lead.find(row => row.label === "Fixed tail").evidence, EVIDENCE.UNKNOWN);
  const dvsRows = efplRows(parseEFPL(dvs("2000", [rec2000(1, 0, 0, 2, 0x01020304)])));
  for (const label of ["Record layout", "Unit vectors", "Distance order", "Packed word"])
    assert.ok(dvsRows.some(row => row.label === label), label);
  assert.equal(dvsRows.find(row => row.label === "Packed word").evidence, EVIDENCE.UNKNOWN);
  assert.match(EFPL_UNKNOWN_NOTE, /^What is not decoded:/);
  assert.match(EFPL_UNKNOWN_NOTE, /parameter names, pass lists, type tags or resource links/);
});

test("the session estimate counts the backing allocation and grows with it", () => {
  const small = parseEFPL(new Uint8Array(new ArrayBuffer(64)));
  const large = parseEFPL(new Uint8Array(new ArrayBuffer(4096)));
  assert.ok(estimateEFPLBytes(small) >= small.view.byteLength);
  assert.ok(estimateEFPLBytes(large) > estimateEFPLBytes(small));
  const backing = new ArrayBuffer(8192);
  const slice = new Uint8Array(backing, 128, 32);
  slice.set(Buffer.alloc(32, 0xff));
  assert.ok(estimateEFPLBytes(parseEFPL(slice)) >= backing.byteLength);
});

// ---------------------------------------------------------------------------
// Real extraction files, opened in place. Set EIGETSU_EFPL_CORPUS to another
// payload root if the extraction moves; each test skips when its file is absent.
const CORPUS = process.env.EIGETSU_EFPL_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
const corpusFile = (...parts) => join(CORPUS, ...parts);
const REAL = {
  big20: corpusFile("b6e28c40", "0x8baaa1ce", "000018bd4800_8611deba.efpl"),
  small20: corpusFile("b6e28c40", "0x8baaa1ce", "00001e1e9600_96ef1abe.efpl"),
  dvs2000: corpusFile("b6e28c40", "0x38f972af", "0000981e7860_403a0f7a.efpl"),
  dvs1000: corpusFile("b6e28c40", "0x38f972af", "000097e90a10_1470997c.efpl"),
  zero: corpusFile("b6e28c40", "0x38f972af", "00009a633c50_53f058a5.efpl"),
  other: corpusFile("b6e28c40", "0x38f972af", "00009a63ff10_8e68cc09.efpl"),
  filler: corpusFile("b6e28c40", "0x8baaa1ce", "000000085be0_a1c5ce0d.efpl")
};
const openReal = (t, path) => {
  if (!existsSync(path)) { t.skip("extraction not mounted: " + path); return null; }
  return parseEFPL(readFileSync(path));
};

test("real 0x20-led file: size law holds and the stream profile is populated", t => {
  const data = openReal(t, REAL.big20);
  if (!data) return;
  assert.equal(data.family.key, "20-led");
  assert.equal(data.header20.sizeLawHolds, true);
  assert.ok(data.header20.count > 1_000_000);
  assert.equal(data.header20.tailWords, 1039);
  assert.equal(data.header20.tailComplete, true);
  assert.ok(data.stream.floatShare > 0.5 && data.stream.floatShare < 0.9);
  assert.ok(data.stream.infCount > 0);
  assert.ok(data.stream.indexWords > data.stream.words / 10);
  assert.ok(data.stream.index.min >= 1 && data.stream.index.max <= 0xffff);
  assert.equal(data.stream.index.straddles14Bit, data.stream.index.max > 0x3fff);
  assert.ok(data.stream.index.within14Bit < data.stream.index.words,
    "the stream union is wider than the 14-bit tail reading");
});

test("real 0x20-led single-word file: the law still holds and there is no index window", t => {
  const data = openReal(t, REAL.small20);
  if (!data) return;
  assert.equal(data.header20.count, 1);
  assert.equal(data.header20.sizeLawHolds, true);
  assert.equal(data.header20.tailWords, 1039);
  assert.equal(data.stream.words, 1);
  assert.equal(data.stream.index, null);
});

test("real _DVS v2000 file: 20-byte records with unit directions and descending distance", t => {
  const data = openReal(t, REAL.dvs2000);
  if (!data) return;
  const d = data.dvs;
  assert.equal(d.version, "2000");
  assert.equal(d.sizeMatches, true);
  assert.equal(d.count, 2424654);
  assert.equal(d.layout, "x, y, z, distance, packed");
  assert.equal(d.unitShare, 1);
  assert.equal(d.distanceNonIncreasing, true);
  assert.ok(d.readableRecords > 2_000_000);
  const first = dvsRecord(data, 0);
  assert.equal(first.low16, 0xb397, "row 0 low16 is shared by all six v2000 files");
  assert.ok(Math.abs(first.length - 1) < 1e-3);
  assert.ok(first.distance > 0 && first.distance < 1000);
});

test("real _DVS v1000 file: four trailing bytes and a measured order reset", t => {
  const data = openReal(t, REAL.dvs1000);
  if (!data) return;
  const d = data.dvs;
  assert.equal(d.version, "1000");
  assert.equal(d.count, 9081);
  assert.equal(d.difference, 4);
  assert.equal(d.sizeMatches, false);
  assert.equal(d.layout, "packed, x, y, z, distance");
  assert.equal(d.unitShare, 1);
  assert.equal(d.distanceNonIncreasing, false,
    "the v1000 order is not strictly descending (measured, unlike the earlier survey claim)");
  assert.ok(d.distanceViolations > 0);
});

test("real zero-led, other and filler files classify as surveyed", t => {
  const zero = openReal(t, REAL.zero);
  if (zero) assert.equal(zero.family.key, "zero-led");
  const other = openReal(t, REAL.other);
  if (other) assert.equal(other.family.key, "other");
  const filler = openReal(t, REAL.filler);
  if (filler) {
    assert.equal(filler.family.key, "filler");
    assert.equal(filler.filler.wholeFile, true);
  }
});

// ---------------------------------------------------------------------------
// Panel wiring: run the real helper slices from app.js in a minimal DOM.
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
const slice = (from, to) => {
  const start = app.indexOf(from);
  const end = app.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start, "missing app.js slice: " + from);
  return app.slice(start, end);
};
const panelSource = [
  "const LIST_PAGE=100;",
  slice("function pagedList(", "// GRP is a bare record array"),
  slice("function floatText(", "function recordPreview"),
  slice("// EFPL is a heterogeneous", "function showG1EM(")
].join("\n");

function element() {
  return {hidden: false, title: "", textContent: "", className: "", tag: "", children: [],
    colSpan: 1, type: "", disabled: false, listeners: {},
    replaceChildren(...items) { this.children = items; },
    append(...items) { this.children.push(...items); },
    addEventListener(name, fn) { this.listeners[name] = fn; },
    focus() {},
    setAttribute() {}};
}
function harness() {
  const elements = new Map(), detailsRows = [], metricsRows = [], notices = [];
  const $ = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const node = (tag, text, cls) => { const n = element(); n.tag = tag; n.textContent = text === undefined ? "" : String(text); n.className = cls; return n; };
  const context = {$, node, document: {createTextNode: text => ({text: String(text)})},
    details: rows => detailsRows.push(...rows), metrics: rows => metricsRows.push(...rows),
    notice: message => notices.push(message),
    fmt: String, size: n => String(n) + " B", efplRows, dvsRecord,
    EFPL_UNKNOWN_NOTE, EFPL_DVS_NOTE};
  const ui = runInNewContext(panelSource + ";({showEFPL})", context);
  return {ui, $, detailsRows, metricsRows, notices};
}

test("the EFPL panel shows the size law, evidence rows and the Unknown note", () => {
  const {ui, $, detailsRows, metricsRows} = harness();
  const data = parseEFPL(led20([f32(1), u32(0x80001234), inf()]));
  ui.showEFPL({id: "e1", name: "synthetic.efpl", size: data.size, data});
  assert.equal($("efpl-wrap").hidden, false);
  assert.equal($("kind-label").textContent, "EFPL payload");
  assert.match($("efpl-summary").textContent, /0x20-led/);
  assert.match($("efpl-summary").textContent, /count 3/);
  assert.match($("efpl-summary").textContent, /size law holds/);
  assert.equal($("efpl-note").textContent, EFPL_UNKNOWN_NOTE);
  assert.equal($("efpl-hex").textContent, data.preview.hex);
  assert.equal($("efpl-dvs-section").hidden, true);
  const row = (rows, label) => Array.from(rows.find(([name]) => name === label) ?? []);
  assert.deepEqual(row(detailsRows, "Format"), ["Format", "EFPL parameter/payload"]);
  assert.deepEqual(row(metricsRows, "Family"), ["Family", "0x20-led"]);
  assert.deepEqual(row(metricsRows, "Size law"), ["Size law", "Holds"]);
  const table = $("efpl-rows").children;
  assert.equal(table.length, efplRows(data).length);
  for (const tr of table) {
    assert.equal(tr.children.length, 4, "field, value, evidence, note");
    assert.ok(Object.values(EVIDENCE).includes(tr.children[2].textContent));
  }
});

test("the EFPL panel warns on a violated size law", () => {
  const {ui, notices} = harness();
  const data = parseEFPL(cat(u32(32), u32(32), u32(5), f32(0), Buffer.alloc(4)));
  ui.showEFPL({id: "e2", name: "short.efpl", size: data.size, data});
  assert.equal(notices.length, 1);
  assert.match(notices[0], /size law does not hold/);
});

test("the EFPL panel pages the _DVS record table", () => {
  const {ui, $} = harness();
  const data = parseEFPL(dvs("2000", [rec2000(1, 0, 0, 5, 0xdeadb397),
    rec2000(0, 1, 0, 4, 0xbeefc5b3), rec2000(0.6, 0.8, 0, 3, 0x1234a9ff)]));
  ui.showEFPL({id: "e3", name: "rows.efpl", size: data.size, data});
  assert.equal($("efpl-dvs-section").hidden, false);
  assert.equal($("efpl-dvs-note").textContent, EFPL_DVS_NOTE);
  const rows = $("efpl-dvs-rows").children;
  assert.equal(rows.length, 3);
  for (const tr of rows) assert.equal(tr.children.length, 5, "index, direction, length, distance, packed");
  assert.match(rows[0].children[1].textContent, /^1, 0, 0$/);
  assert.match(rows[0].children[4].textContent, /low16 0xb397 Unknown/);
  assert.match($("efpl-summary").textContent, /_DVS 2000/);
  assert.match($("efpl-summary").textContent, /records 3/);
});

test("the EFPL panel keeps the filler summary and hides the _DVS section", () => {
  const {ui, $} = harness();
  const data = parseEFPL(Buffer.alloc(64, 0xff));
  ui.showEFPL({id: "e4", name: "pad.efpl", size: data.size, data});
  assert.match($("efpl-summary").textContent, /filler/i);
  assert.equal($("efpl-dvs-section").hidden, true);
});

test("the EFPL panel only uses element ids that exist in index.html", () => {
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]));
  const used = [...panelSource.matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
  assert.ok(used.length > 0);
  for (const id of used) assert.ok(ids.has(id), "missing element #" + id);
});
