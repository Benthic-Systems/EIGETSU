// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseMNS, parseG1N, parseSE1G, parseSclShape, parsePairWords, estimateOneoffBytes} from "../src/oneoffs.js";
import {folderAssetKind} from "../src/library-query.js";
import {folderSnapshot, readFolderSnapshot} from "../src/folder-store.js";

// Synthetic one-off family fixtures. No game data is embedded.
const EXTS = ["2a7f3f74", "g1n", "1a6300fd", "sclshape", "6dbd6ea6"];

function mns({magic = "MNS\u0080", headerWord = 1, declared = null, reserved = 0,
  chunkTag = "data", chunkSize = null, payload = Buffer.alloc(0)} = {}) {
  const bytes = Buffer.alloc(32 + payload.length);
  Buffer.from(magic, "latin1").copy(bytes, 0);
  bytes.writeUInt32LE(headerWord, 4);
  bytes.writeUInt32LE(declared ?? bytes.length - 16, 8);
  bytes.writeUInt32LE(reserved, 12);
  Buffer.from(chunkTag, "latin1").copy(bytes, 16);
  bytes.writeUInt32LE(chunkSize ?? payload.length, 20);
  payload.copy(bytes, 32);
  return bytes;
}

function g1n({declared = null, words = [100, 10, null, 1, 1, 100], ramp = true, payload = Buffer.alloc(160)} = {}) {
  const bytes = Buffer.alloc(0x64 + payload.length);
  bytes.write("_N1G0000", 0, "ascii");
  bytes.writeUInt32LE(declared ?? bytes.length, 8);
  const values = [...words];
  if (values[2] === null) values[2] = bytes.length - 128;
  values.forEach((value, i) => bytes.writeUInt32LE(value, 12 + i * 4));
  for (let i = 0; i < 16; i++) {
    const at = 0x24 + i * 4;
    bytes[at] = bytes[at + 1] = bytes[at + 2] = 0xff;
    bytes[at + 3] = ramp ? i * 0x11 : 0;
  }
  payload.copy(bytes, 0x64);
  return bytes;
}

function se1g({magic = "SE1G", version = "0000", count = null, words = [1, 0x00020001],
  payload = Buffer.from([0, 0, 7, 8])} = {}) {
  const bytes = Buffer.alloc(12 + words.length * 4 + payload.length);
  bytes.write(magic + version, 0, "ascii");
  bytes.writeUInt32LE(count ?? words.length, 8);
  words.forEach((word, i) => bytes.writeUInt32LE(word >>> 0, 12 + i * 4));
  payload.copy(bytes, 12 + words.length * 4);
  return bytes;
}

function sclshape({header = [4, 6], body = Buffer.alloc(64)} = {}) {
  const bytes = Buffer.alloc(8 + body.length);
  bytes.writeUInt32LE(header[0], 0);
  bytes.writeUInt32LE(header[1], 4);
  body.copy(bytes, 8);
  return bytes;
}

function pairs(values) {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach(([low, high], i) => bytes.writeUInt32LE((((high << 16) | low) >>> 0), i * 4));
  return bytes;
}

test("large one-off payloads report bounded prefix statistics", () => {
  const payload = Buffer.alloc(1024 * 1024 + 8);
  const mnsData = parseMNS(mns({payload}));
  assert.match(mnsData.fields.find(f => f.label === "Payload").value, /words scanned/);
  assert.match(mnsData.fields.find(f => f.label === "Payload zero bytes").value, /scanned prefix/);
  const shape = parseSclShape(sclshape({body: payload}));
  assert.match(shape.summary, /scanned prefix/);
  assert.match(shape.warnings.join(" "), /Statistics cover only/);
  const pair = parsePairWords(Buffer.alloc(1024 * 1024 + 4));
  assert.match(pair.warnings.join(" "), /Pattern check covers only/);
  const font = parseG1N(g1n({payload}));
  assert.match(font.fields.find(f => f.label === "Zero bytes").value, /scanned prefix/);
});

// ---- MNS (.2a7f3f74) -------------------------------------------------------

test("MNS parses the verified header and data chunk", () => {
  const data = parseMNS(mns({payload: Buffer.from([2, 0, 8, 0, 0, 0, 0x9a, 0])}));
  assert.equal(data.kind, "oneoff");
  assert.equal(data.format, "MNS");
  const value = label => data.fields.find(f => f.label === label).value;
  assert.equal(value("Header word @0x04"), "1");
  assert.match(value("Header size @0x08"), /\(file size - 16\)$/);
  assert.equal(value("Chunk tag @0x10"), '"data"');
  assert.equal(value("Chunk size @0x14"), "8 (payload length)");
  assert.match(value("Payload"), /4 u16 words · 4 distinct values · 1 zero words/);
  assert.match(value("Payload zero bytes"), /5 of 8 \(62\.50%\)/);
  assert.deepEqual(data.table.rows[1], ["0x0010", '"data"', "8", "0x0020-0x0027"]);
  assert.ok(data.unknown.includes("Payload u16 stream structure"));
  assert.deepEqual(data.warnings, []);
});

test("MNS rejects bad magic, truncation, a missing data chunk and oversized fields", () => {
  assert.throws(() => parseMNS(Buffer.alloc(0)), /binary range/);
  assert.throws(() => parseMNS(Buffer.alloc(31)), /binary range/);
  assert.throws(() => parseMNS(mns({magic: "MNS\u0081"})), /MNS container/);
  assert.throws(() => parseMNS(mns({chunkTag: "meta"})), /"data" chunk/);
  assert.throws(() => parseMNS(mns({declared: 4096})), /header size exceeds/);
  assert.throws(() => parseMNS(mns({chunkSize: 4096})), /chunk size exceeds/);
  assert.throws(() => parseMNS("not bytes"), /binary buffer/);
});

test("MNS warns when a declared size is smaller than the remaining bytes", () => {
  const data = parseMNS(mns({declared: 0, chunkSize: 0, payload: Buffer.alloc(4)}));
  assert.equal(data.warnings.length, 2);
  assert.match(data.warnings[0], /does not equal the remaining/);
  assert.match(data.warnings[1], /does not equal the remaining/);
});

// ---- G1N (.g1n) -----------------------------------------------------------

test("G1N parses the header words, alpha ramp and zero fraction", () => {
  const data = parseG1N(g1n({payload: Buffer.alloc(160, 1)}));
  assert.equal(data.format, "G1N");
  const value = label => data.fields.find(f => f.label === label).value;
  assert.equal(value("Magic @0x00"), '_N1G + version "0000"');
  assert.match(value("Declared size @0x08"), /file size/);
  assert.equal(value("Word @0x000c"), "100");
  assert.equal(value("Word @0x0010"), "10");
  assert.match(value("Word @0x0014"), /file size - 128/);
  assert.equal(data.table.rows.length, 16);
  assert.deepEqual(data.table.rows[1], ["1", "ff ff ff 11", "17"]);
  assert.deepEqual(data.table.rows[15], ["15", "ff ff ff ff", "255"]);
  const zeros = data.fields.find(f => f.label === "Zero bytes").value;
  assert.match(zeros, /\(\d+\.\d+%\)/);
  assert.ok(data.unknown.includes("Payload content"));
});

test("G1N rejects bad magic and truncation and warns on size or ramp mismatches", () => {
  assert.throws(() => parseG1N(Buffer.alloc(0x63)), /binary range/);
  const bad = g1n();
  bad.write("_N1H", 0, "ascii");
  assert.throws(() => parseG1N(bad), /G1N font container/);
  assert.match(parseG1N(g1n({declared: 1})).warnings.join(" "), /does not equal the file size/);
  assert.match(parseG1N(g1n({ramp: false})).warnings.join(" "), /not the observed/);
});

// ---- SE1G (.1a6300fd) ------------------------------------------------------

test("SE1G parses the entry table and payload extent", () => {
  const data = parseSE1G(se1g());
  assert.equal(data.format, "SE1G");
  const value = label => data.fields.find(f => f.label === label).value;
  assert.equal(value("Entry count @0x08"), "2");
  assert.equal(value("Entry table"), "0x000C-0x0014 (2 x 4 bytes)");
  assert.equal(value("Payload"), "0x0014-EOF (4 bytes)");
  assert.match(data.fields.find(f => f.label === "Header family").evidence, /Hypothesis/);
  assert.deepEqual(data.table.rows[1], ["1", "0x00020001", "1", "2"]);
  assert.match(value("Payload zero bytes"), /2 of 4/);
});

test("SE1G rejects bad magic, truncation and an entry table beyond the file", () => {
  assert.throws(() => parseSE1G(Buffer.alloc(0)), /binary range/);
  assert.throws(() => parseSE1G(Buffer.alloc(11)), /binary range/);
  assert.throws(() => parseSE1G(se1g({magic: "SE1H"})), /SE1G container/);
  assert.throws(() => parseSE1G(se1g({count: 100})), /entry table exceeds/);
});

// ---- SCLSHAPE -------------------------------------------------------------

test("SCLSHAPE lists the header and every non-zero word with its raw reading", () => {
  const body = Buffer.alloc(64);
  body.writeFloatLE(-500, 0);
  body.writeFloatLE(0.5, 4);
  body.writeUInt32LE(0xffffffff, 8);
  const data = parseSclShape(sclshape({body}));
  assert.equal(data.format, "SCLSHAPE");
  const value = label => data.fields.find(f => f.label === label).value;
  assert.equal(value("Header word @0x00"), "4");
  assert.equal(value("Header word @0x04"), "6");
  assert.equal(value("Non-zero words after 0x08"), "3");
  assert.equal(value("0xFFFFFFFF words"), "1");
  assert.equal(value("Float-shaped words"), "2 of 3");
  assert.deepEqual(data.table.rows[0], ["0x0008", "0xc3fa0000", "-500", "float-shaped · meaning Unknown"]);
  assert.deepEqual(data.table.rows[2], ["0x0010", "0xffffffff", "non-finite", "0xFFFFFFFF · meaning Unknown"]);
  assert.ok(data.unknown.some(text => /Record layout/.test(text)));
});

test("SCLSHAPE rejects a short header and warns about a partial trailing word", () => {
  assert.throws(() => parseSclShape(Buffer.alloc(0)), /binary range/);
  assert.throws(() => parseSclShape(Buffer.alloc(7)), /binary range/);
  const data = parseSclShape(Buffer.alloc(9));
  assert.match(data.warnings.join(" "), /1 trailing byte/);
});

// ---- .6dbd6ea6 pair table --------------------------------------------------

test("the pair table exposes words as u16 pairs and keeps the observed shape as data", () => {
  const data = parsePairWords(pairs(Array.from({length: 20}, (_, i) => [1, i + 1])));
  assert.equal(data.format, "U16 PAIRS");
  const value = label => data.fields.find(f => f.label === label).value;
  assert.equal(value("Words"), "20");
  assert.match(value("Observed shape"), /Every word is \(1, k\)/);
  assert.match(value("Text or CSV reading"), /Surveyed sample had no text or delimiter/);
  assert.deepEqual(data.table.rows[19], ["19", "0x00140001", "1", "20"]);
  const other = parsePairWords(pairs([[1, 5], [2, 5]]));
  assert.equal(other.fields.find(f => f.label === "Observed shape").value, "No uniform (1, k) pattern");
});

test("the pair table rejects empty and non-word-aligned files", () => {
  assert.throws(() => parsePairWords(Buffer.alloc(0)), /empty/);
  assert.throws(() => parsePairWords(Buffer.alloc(6)), /multiple of 4/);
});

// ---- shared behavior ------------------------------------------------------

test("the hex preview is bounded at 256 bytes and says how much is left", () => {
  const data = parseMNS(mns({payload: Buffer.alloc(400)}));
  assert.equal(data.hex.truncated, true);
  assert.equal(data.hex.limit, 256);
  assert.match(data.hex.text, /more bytes of 432/);
  assert.equal(data.hex.text.split("\n").length, 17, "16 hex lines and the remainder note");
  const small = parseMNS(mns({payload: Buffer.alloc(8)}));
  assert.equal(small.hex.truncated, false);
  assert.equal(small.hex.text.split("\n").length, 3, "32 bytes span three 16-byte lines");
});

test("the session estimate counts the backing allocation once and grows with rows", () => {
  const one = parsePairWords(pairs([[1, 1]]));
  const many = parsePairWords(pairs(Array.from({length: 8}, (_, i) => [1, i + 1])));
  assert.ok(estimateOneoffBytes(one) >= one.size);
  assert.ok(estimateOneoffBytes(many) > estimateOneoffBytes(one));
  const backing = new ArrayBuffer(8192);
  const slice = new Uint8Array(backing, 128, 8);
  slice.set(pairs([[1, 1], [1, 2]]));
  assert.ok(estimateOneoffBytes(parsePairWords(slice)) >= backing.byteLength);
});

// ---- panel rendering ------------------------------------------------------

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
const panelStart = app.indexOf("function showOneoff(");
const panelEnd = app.indexOf("// Movie preview:");
assert.ok(panelStart >= 0 && panelEnd > panelStart, "the one-off panel block is present in app.js");

function element() {
  return {hidden: false, value: "", children: [], textContent: "", colSpan: 0,
    replaceChildren(...items) { this.children = items; },
    append(...items) { this.children.push(...items); },
    addEventListener() {}, setAttribute() {}, remove() {}};
}
function harness() {
  const elements = new Map();
  const $ = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  const node = (tag, text, cls) => {
    const n = element();
    n.tag = tag;
    n.textContent = text === undefined ? "" : String(text);
    n.className = cls;
    return n;
  };
  const context = {
    $, node,
    document: {createTextNode: text => ({text: String(text)}), createElement: tag => node(tag)},
    details() {}, metrics() {}, fmt: String, size: n => String(n) + " B", notice() {},
    pagedList(host, total, colspan, label, append, empty) {
      host.replaceChildren();
      if (!total) { host.append(empty); return; }
      for (let i = 0; i < total; i++) append(i);
    }
  };
  const ui = runInNewContext(app.slice(panelStart, panelEnd) + ";({showOneoff})", context);
  return {ui, $};
}

test("the one-off panel only uses element ids that exist in index.html", () => {
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]));
  const used = [...app.slice(panelStart, panelEnd).matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
  assert.ok(used.length > 0);
  for (const id of used) assert.ok(ids.has(id), "missing element #" + id);
});

test("showOneoff renders fields with their evidence labels, rows, unknowns and hex", () => {
  const families = [
    [parseMNS(mns({payload: Buffer.from([2, 0, 8, 0, 0, 0, 0x9a, 0])})), "MNS container"],
    [parseG1N(g1n()), "G1N font-family container"],
    [parseSE1G(se1g()), "SE1G metadata container"],
    [parseSclShape(sclshape({body: Buffer.from([0, 0, 0xfa, 0xc3])})), "sclshape word table"],
    [parsePairWords(pairs(Array.from({length: 20}, (_, i) => [1, i + 1]))), "u16 pair table"]
  ];
  for (const [data, summary] of families) {
    const {ui, $} = harness();
    ui.showOneoff({name: "sample." + data.format.toLowerCase(), size: data.size, data});
    assert.equal($("oneoff-wrap").hidden, false, data.format);
    assert.match($("oneoff-summary").textContent, new RegExp(summary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), data.format);
    assert.equal($("oneoff-fields").children.length, data.fields.length, data.format);
    for (const row of $("oneoff-fields").children) {
      assert.equal(row.children.length, 3, data.format);
      assert.match(row.children[2].textContent, /^(Verified|Strongly supported|Hypothesis|Unknown)/, data.format);
    }
    assert.equal($("oneoff-caption").textContent, data.table.caption, data.format);
    assert.equal($("oneoff-head").children[0].children.length, data.table.columns.length, data.format);
    assert.equal($("oneoff-rows").children.length, data.table.rows.length, data.format);
    assert.match($("oneoff-unknown").textContent, /^Unknown: /, data.format);
    assert.match($("oneoff-hex").textContent, /^0x0000  /, data.format);
  }
});

test("one-off extensions are wired into folder kinds and saved indexes", () => {
  for (const ext of EXTS) {
    assert.equal(folderAssetKind(ext), "oneoff", ext);
    const entry = {key: ext, name: "a." + ext, ext, path: "Game", fileId: null};
    const snapshot = folderSnapshot("Game", [entry], true);
    assert.deepEqual(readFolderSnapshot(snapshot).entries, [entry], ext);
  }
});

test("one-off extensions are wired into the app open, folder and dispatch lists", () => {
  for (const ext of EXTS) assert.match(app, new RegExp('ext==="' + ext + '"\\?parse'), ext);
  const folderLine = app.split("\n").find(line => line.includes("relevant.push(file)"));
  assert.ok(folderLine);
  for (const ext of EXTS) assert.ok(folderLine.includes(ext), ext);
  assert.match(app, /item\.kind==="oneoff"\)showOneoff\(item\)/);
});
