// SPDX-License-Identifier: GPL-3.0-only
// Synthetic EFPL fixtures only; no game data is embedded. The family rules come
// from verification/unviewed-families-survey-2026-12-21.md.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseEFPL, efplRows, estimateEFPLBytes, EFPL_LIMITS, EFPL_UNKNOWN_NOTE, EVIDENCE} from "../src/efpl.js";

const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const f32 = n => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b; };
const nan = () => { const b = Buffer.alloc(4); b.writeUInt32LE(0x7fc00000); return b; };
const inf = () => { const b = Buffer.alloc(4); b.writeUInt32LE(0x7f800000); return b; };
const cat = (...parts) => Buffer.concat(parts.flat(Infinity));
const ascii = text => Buffer.from(text, "ascii");

// A 0x20-led fixture: the two verified 32,32 words, id-shaped words and a
// float-dominated body.
function floatTable(words = 64) {
  const body = [];
  for (let i = 0; i < words; i++) body.push(f32(i % 5 === 4 ? -1.5 : i * 0.25));
  return cat(u32(32), u32(32), u32(0x11111111), u32(0x22222222), body);
}

test("pure 0xFF filler is classified as the verified filler family", () => {
  const data = parseEFPL(Buffer.alloc(16384, 0xff));
  assert.equal(data.kind, "efpl");
  assert.equal(data.size, 16384);
  assert.equal(data.family.key, "filler");
  assert.equal(data.family.evidence, EVIDENCE.VERIFIED);
  assert.equal(data.filler.allFF, true);
  assert.equal(data.filler.wholeFile, true);
  assert.equal(data.filler.scannedBytes, 16384);
  assert.equal(data.header.leadingWordHex, "0xffffffff");
});

test("0x20-led float tables carry the verified header and a float fraction", () => {
  const data = parseEFPL(floatTable());
  assert.equal(data.family.key, "20-led");
  assert.equal(data.family.evidence, EVIDENCE.VERIFIED);
  assert.equal(data.header.leadingWord, 32);
  assert.equal(data.header.words[1].value, 32);
  assert.equal(data.floats.evidence, EVIDENCE.VERIFIED);
  assert.equal(data.floats.words, (data.size - 16) / 4);
  assert.equal(data.floats.fraction, 1, "every body word is a finite float below 1e6");
  assert.deepEqual(data.ids.map(id => id.offset), [8, 12]);
  assert.equal(data.ids[1].hex, "0x22222222");
  assert.match(data.family.note, /Strongly supported/);
});

test("float fraction counts only finite floats with |value| < 1e6", () => {
  const data = parseEFPL(cat(Buffer.alloc(16), f32(1), f32(2), nan(), inf(), f32(2e6), f32(-0.5)));
  assert.equal(data.floats.words, 6);
  assert.equal(data.floats.floatWords, 3, "1, 2 and -0.5 count; NaN, inf and 2e6 do not");
  assert.equal(data.floats.fraction, 0.5);
});

test("the float metric and the hex preview are capped", () => {
  const payload = cat(Buffer.alloc(16), Buffer.alloc(EFPL_LIMITS.floatPrefixBytes + 400, 0x11), Buffer.alloc(64));
  const data = parseEFPL(payload);
  assert.equal(data.floats.prefixBytes, EFPL_LIMITS.floatPrefixBytes);
  assert.equal(data.floats.words, EFPL_LIMITS.floatPrefixBytes / 4);
  assert.equal(data.preview.length, EFPL_LIMITS.previewBytes);
  assert.equal(data.preview.hex.split(" ").length, EFPL_LIMITS.previewBytes);
  assert.equal(data.preview.truncated, true);
  const small = parseEFPL(Buffer.from([1, 2, 3]));
  assert.equal(small.preview.length, 3);
  assert.equal(small.preview.hex, "01 02 03");
  assert.equal(small.preview.truncated, false);
});

test("filler detection stops at the scan cap and does not claim the family", () => {
  const mixed = parseEFPL(Buffer.from([0xff, 0x00, 0xff]));
  assert.equal(mixed.filler.scannedBytes, 2, "report the actual number of inspected bytes");
  assert.equal(mixed.filler.allFF, false);
  const over = parseEFPL(Buffer.alloc(EFPL_LIMITS.fillerScanLimit + 4, 0xff));
  assert.equal(over.filler.allFF, true);
  assert.equal(over.filler.wholeFile, false);
  assert.equal(over.filler.evidence, EVIDENCE.UNKNOWN);
  assert.equal(over.family.key, "other");
  assert.match(over.family.note, /exceeds the filler scan cap/);
  const at = parseEFPL(Buffer.alloc(EFPL_LIMITS.fillerScanLimit, 0xff));
  assert.equal(at.filler.wholeFile, true);
  assert.equal(at.family.key, "filler");
});

test("classification boundaries: empty, short, zero-led and other", () => {
  const empty = parseEFPL(Buffer.alloc(0));
  assert.equal(empty.family.key, "empty");
  assert.equal(empty.family.evidence, EVIDENCE.UNKNOWN);
  assert.equal(empty.header.leadingWord, null);
  assert.equal(empty.floats.fraction, null);
  assert.equal(empty.preview.hex, "");
  assert.equal(empty.size, 0);

  assert.equal(parseEFPL(Buffer.alloc(1, 0xff)).family.key, "filler", "one 0xFF byte is pure filler");
  assert.equal(parseEFPL(Buffer.alloc(1, 0x00)).family.key, "other");
  assert.equal(parseEFPL(Buffer.alloc(1, 0x00)).filler.evidence, EVIDENCE.VERIFIED,
    "a non-0xFF byte verifies that the file is not filler");
  assert.equal(parseEFPL(Buffer.alloc(16, 0x00)).family.key, "zero-led");
  assert.equal(parseEFPL(cat(Buffer.alloc(15, 0x00), Buffer.from([1]))).family.key, "other",
    "15 zero bytes are not the 16-byte zero-led header");
  const short20 = parseEFPL(cat(u32(32), u32(32)));
  assert.equal(short20.family.key, "20-led");
  assert.equal(short20.ids, null, "id words need 16 bytes");
  assert.match(short20.family.note, /header alone does not establish/);
  assert.match(parseEFPL(cat(u32(32), u32(32), u32(0), u32(0), nan())).family.note,
    /header alone does not establish/);
  assert.equal(parseEFPL(cat(u32(32), u32(33))).family.key, "other");
  assert.equal(parseEFPL(cat(u32(32), u32(32), Buffer.from([1]))).header.words.length, 2,
    "partial trailing words are not read");
});

test("_DVS files report the version and the size rule with their evidence", () => {
  const exact = parseEFPL(cat(ascii("_DVS"), ascii("1000"), u32(2), Buffer.alloc(40)));
  assert.equal(exact.family.key, "dvs");
  assert.equal(exact.dvs.version, "1000");
  assert.equal(exact.dvs.supported, true);
  assert.equal(exact.dvs.versionEvidence, EVIDENCE.VERIFIED);
  assert.equal(exact.dvs.declaredSize, 52);
  assert.equal(exact.dvs.sizeMatches, true);
  assert.equal(exact.dvs.recordShapeEvidence, EVIDENCE.STRONG);

  const trailing = parseEFPL(cat(ascii("_DVS"), ascii("2000"), u32(1), Buffer.alloc(25)));
  assert.equal(trailing.dvs.sizeMatches, false);
  assert.equal(trailing.dvs.difference, 5);
  assert.equal(trailing.dvs.recordShapeEvidence, EVIDENCE.UNKNOWN);

  const truncated = parseEFPL(cat(ascii("_DVS"), ascii("2000"), u32(1), Buffer.alloc(5)));
  assert.equal(truncated.dvs.difference, -15);

  const unsupported = parseEFPL(cat(ascii("_DVS"), ascii("3000")));
  assert.equal(unsupported.family.key, "dvs");
  assert.equal(unsupported.dvs.supported, false);
  assert.equal(unsupported.dvs.versionEvidence, EVIDENCE.UNKNOWN);
  assert.equal(unsupported.dvs.count, null, "a version-only file has no count word");

  const tagOnly = parseEFPL(ascii("_DVS"));
  assert.equal(tagOnly.family.key, "dvs");
  assert.equal(tagOnly.dvs.version, "");
});

test("mixed and truncated payloads never read out of bounds", () => {
  for (let length = 0; length <= 24; length++) {
    const bytes = Buffer.alloc(length);
    for (let i = 0; i < length; i++) bytes[i] = (i * 37 + 11) & 0xff;
    const data = parseEFPL(bytes);
    assert.equal(data.size, length);
    assert.ok([EVIDENCE.VERIFIED, EVIDENCE.UNKNOWN].includes(data.family.evidence));
    assert.ok(data.preview.length <= EFPL_LIMITS.previewBytes);
  }
  assert.throws(() => parseEFPL("not bytes"), /binary buffer/);
});

test("a view with a non-zero byte offset classifies the same payload", () => {
  const payload = cat(ascii("_DVS"), ascii("2000"), u32(1), Buffer.alloc(20));
  const outer = Buffer.alloc(payload.length + 9, 0xaa);
  payload.copy(outer, 5);
  const slice = new Uint8Array(outer.buffer, outer.byteOffset + 5, payload.length);
  const data = parseEFPL(slice);
  assert.equal(data.family.key, "dvs");
  assert.equal(data.dvs.sizeMatches, true);
  assert.equal(data.preview.hex, payload.toString("hex").match(/../g).join(" "));
});

test("every panel row carries an evidence label from the four-label set", () => {
  const labels = new Set(Object.values(EVIDENCE));
  const fixtures = [Buffer.alloc(16384, 0xff), floatTable(), cat(ascii("_DVS"), ascii("1000"), u32(1), Buffer.alloc(20)),
    Buffer.alloc(16), Buffer.alloc(0), Buffer.from("mixed payload")];
  for (const fixture of fixtures) {
    const rows = efplRows(parseEFPL(fixture));
    assert.ok(rows.length >= 5);
    for (const row of rows) {
      assert.ok(row.label && typeof row.value === "string", row.label);
      assert.ok(labels.has(row.evidence), row.label + " has evidence " + row.evidence);
    }
    assert.ok(rows.some(row => row.label === "Family"));
    assert.ok(rows.some(row => row.label === "Size"));
    assert.ok(rows.some(row => row.label === "Float fraction"));
  }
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
// Panel wiring: run the showEFPL block from app.js in a minimal DOM.
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
const start = app.indexOf("// EFPL is a heterogeneous");
const end = app.indexOf("function showG1EM(item){");
assert.ok(start >= 0 && end > start, "the EFPL listing block is present in app.js");

function element() {
  return {hidden: false, title: "", textContent: "", className: "", tag: "", children: [],
    replaceChildren(...items) { this.children = items; },
    append(...items) { this.children.push(...items); },
    setAttribute() {}};
}
function harness() {
  const elements = new Map(), detailsRows = [], metricsRows = [];
  const $ = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const node = (tag, text, cls) => { const n = element(); n.tag = tag; n.textContent = text === undefined ? "" : String(text); n.className = cls; return n; };
  const context = {$, node, document: {createTextNode: text => ({text: String(text)})},
    details: rows => detailsRows.push(...rows), metrics: rows => metricsRows.push(...rows),
    fmt: String, size: n => String(n) + " B", efplRows, EFPL_UNKNOWN_NOTE};
  const ui = runInNewContext(app.slice(start, end) + ";({showEFPL})", context);
  return {ui, $, detailsRows, metricsRows};
}

test("the EFPL panel shows the family, size, float metric, hex preview and the Unknown note", () => {
  const {ui, $, detailsRows, metricsRows} = harness();
  const data = parseEFPL(floatTable(32));
  ui.showEFPL({id: "e1", name: "synthetic.efpl", size: data.size, data});
  assert.equal($("efpl-wrap").hidden, false);
  assert.equal($("kind-label").textContent, "EFPL payload");
  assert.match($("efpl-summary").textContent, /0x20-led/);
  assert.match($("efpl-summary").textContent, /float fraction 100/);
  assert.equal($("efpl-note").textContent, EFPL_UNKNOWN_NOTE);
  assert.match($("efpl-note").textContent, /Structure Unknown - listing only/);
  assert.equal($("efpl-hex").textContent, data.preview.hex);
  const row = (rows, label) => Array.from(rows.find(([name]) => name === label) ?? []);
  assert.deepEqual(row(detailsRows, "Format"), ["Format", "EFPL parameter/payload"]);
  assert.deepEqual(row(metricsRows, "Family"), ["Family", "0x20-led"]);
  assert.ok(metricsRows.some(([label, value]) => label === "Float fraction" && /%$/.test(value)));
  const table = $("efpl-rows").children;
  assert.equal(table.length, efplRows(data).length);
  for (const tr of table) {
    assert.equal(tr.children.length, 4, "field, value, evidence, note");
    assert.ok(Object.values(EVIDENCE).includes(tr.children[2].textContent));
  }
});

test("the EFPL panel only uses element ids that exist in index.html", () => {
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]));
  const used = [...app.slice(start, end).matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
  assert.ok(used.length > 0);
  for (const id of used) assert.ok(ids.has(id), "missing element #" + id);
});
