// SPDX-License-Identifier: GPL-3.0-only
// Runs the kidsobjdb inspector from app.js in a minimal DOM. Synthetic
// payloads only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {
  parseKidsobjdb, readKidsobjdbRecord, buildNameTable, resolveParentChain, referenceHops, readG1SSetName,
  compactRecord, compactCount, findCompactRecord, byteArrayText, KIDSOBJDB_PROPERTY_NAMES,
  MAX_KIDSOBJDB_COMPACT_RECORDS
} from "../src/kidsobjdb.js";
import {parseKTID} from "../src/formats.js";
import {parseSID} from "../src/sid.js";
import * as stageTree from "../src/stage-tree.js";
import {
  STAGE_PLACEMENT_PROPERTIES, collectDatabasePlacement, mergePlacementScans, findParentInstances,
  findObjectBounds, buildStagePlacement, stagePlacementSummary, stagePlacementEvidenceText, modelGeometryBounds
} from "../src/stage-placement.js";
import {ExploreCamera, boxesFromShapes, boundsFromPositions, applyStageCameraControls} from "../src/explore-camera.js";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
// The sandbox binds exactly the names app.js imports from stage-tree.js, so a
// helper the stage detail path uses but app.js forgets to import is a
// ReferenceError here instead of a shim that hides it.
const stageTreeImport = /import \{([^}]+)\} from "\.\/stage-tree\.js";/.exec(app);
assert.ok(stageTreeImport, "app.js imports stage-tree.js");
const stageTreeBindings = Object.fromEntries(stageTreeImport[1].split(",").map(name => name.trim()).filter(Boolean)
  .map(name => {
    assert.ok(name in stageTree, "app.js imports " + name + " from stage-tree.js but the module does not export it");
    return [name, stageTree[name]];
  }));
const start = app.indexOf("const OBJDB_PAGE_LIMIT=100;");
const end = app.indexOf("const OID_LIST_LIMIT=2000;");
assert.ok(start >= 0 && end > start, "the kidsobjdb inspector block is present in app.js");

// Synthetic database: one IDOK with two typed properties and one RDOK.
function valueBytes(descriptors) {
  const sizes = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 8: 4, 10: 16, 12: 8, 13: 12};
  const parts = [];
  for (const descriptor of descriptors) {
    for (const value of descriptor.values ?? []) {
      const b = Buffer.alloc(sizes[descriptor.type]);
      if (descriptor.type === 8) b.writeFloatLE(value);
      else if (sizes[descriptor.type] === 4) b.writeUInt32LE(value >>> 0);
      else if (sizes[descriptor.type] === 2) b.writeUInt16LE(value);
      else b.writeUInt8(value);
      parts.push(b);
    }
  }
  return Buffer.concat(parts);
}
function record(kind, {object, typeInfo = 0, parentFile = 0, parentObject = 0, descriptors = []}) {
  const head = kind === "IDOK" ? 24 : 28, values = valueBytes(descriptors);
  const size = head + descriptors.length * 12 + values.length;
  const bytes = Buffer.alloc(size);
  bytes.write(kind, 0, "ascii"); bytes.write("0000", 4, "ascii"); bytes.writeUInt32LE(size, 8);
  bytes.writeUInt32LE(object, 12);
  if (kind === "IDOK") bytes.writeUInt32LE(typeInfo, 16);
  else { bytes.writeUInt32LE(parentFile, 16); bytes.writeUInt32LE(parentObject, 20); }
  bytes.writeUInt32LE(descriptors.length, head - 4);
  descriptors.forEach((descriptor, i) => {
    const at = head + i * 12;
    bytes.writeUInt32LE(descriptor.type, at);
    bytes.writeUInt32LE(descriptor.values?.length ?? 0, at + 4);
    bytes.writeUInt32LE(descriptor.name, at + 8);
  });
  values.copy(bytes, head + descriptors.length * 12);
  return bytes;
}
function database(records) {
  const body = Buffer.concat(records.flatMap(r => [r, Buffer.alloc((4 - r.length % 4) % 4)]));
  const header = Buffer.alloc(28);
  header.write("_DOK0000", 0, "ascii");
  header.writeUInt32LE(28, 8); header.writeUInt32LE(10, 12);
  header.writeUInt32LE(records.length, 16); header.writeUInt32LE(0x00191e74, 20);
  header.writeUInt32LE(28 + body.length, 24);
  return Buffer.concat([header, body]);
}

function element() {
  return {hidden: false, checked: true, value: "", children: [], textContent: "", colSpan: 0,
    dataset: {}, tabIndex: -1,
    classList: {remove() {}, toggle() {}},
    replaceChildren(...items) { this.children = items; },
    append(...items) { this.children.push(...items); },
    addEventListener(type, handler) { (this.handlers ??= {})[type] = handler; },
    setAttribute(name, value) { (this.attributes ??= {})[name] = value; },
    remove() {}};
}
function harness(options = {}) {
  const elements = new Map(), calls = {details: [], metrics: [], notices: []}, viewports = [];
  const $ = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const node = (tag, text, cls) => {
    const n = element(); n.tag = tag; n.textContent = text === undefined ? "" : String(text);
    if (cls) n.className = cls;
    return n;
  };
  const pagedList = (host, total, colspan, label, append, empty) => {
    host.replaceChildren();
    if (!total) {
      const row = node("tr"), cell = node("td", empty, "bind-more");
      cell.colSpan = colspan; row.append(cell); host.append(row); return;
    }
    for (let i = 0; i < total; i++) append(i);
  };
  const folder = options.folder ?? {connected: false, databases: [], entries: [], name: ""};
  class FakeViewport {
    constructor(canvas) { this.canvas = canvas; this.calls = []; viewports.push(this); }
    setStageInstanceOverlay(shapes) { this.calls.push(["overlay", shapes]); }
    setStageInstanceOverlayColor(color) { this.calls.push(["overlayColor", color]); }
    setStageInstanceVisible(visible) { this.calls.push(["visible", visible]); }
    frameLineOverlay(key) { this.calls.push(["frame", key]); return true; }
  }
  const context = {
    $, node, folder, folderGeneration: 0, fmt: String, size: n => String(n) + " B",
    floatText: n => String(Math.round(n * 1e6) / 1e6),
    details(rows) { calls.details.push(rows); },
    metrics(rows) { calls.metrics.push(rows); },
    updateResearchFieldCounts() {},
    notice(message) { calls.notices.push(message); },
    document: {createTextNode: t => ({text: String(t)}), createElement: tag => node(tag)},
    pagedList,
    readKidsobjdbRecord, buildNameTable, resolveParentChain, referenceHops, readG1SSetName,
    compactRecord, compactCount, findCompactRecord, byteArrayText,
    KIDSOBJDB_PROPERTY_NAMES, MAX_KIDSOBJDB_COMPACT_RECORDS,
    ...stageTreeBindings,
    parseKidsobjdb: (bytes, options) => parseKidsobjdb(bytes, options),
    parseKTID, parseSID, hexId: n => n.toString(16).padStart(8, "0"),
    readFolderEntryBytes: options.readFolderEntryBytes ?? (async () => { throw new Error("no folder in this test"); }),
    folderAssetMap: () => new Map(),
    autoLinkToken: 0,
    AUTOLINK_LIMITS: {maxDatabaseFiles: 16, maxDatabaseBytes: 1024 * 1024, maxRecords: 100000},
    parseG1M: () => ({submeshes: []}),
    ModelViewport: FakeViewport,
    STAGE_PLACEMENT_PROPERTIES, collectDatabasePlacement, mergePlacementScans, findParentInstances,
    findObjectBounds, buildStagePlacement, stagePlacementSummary, stagePlacementEvidenceText, modelGeometryBounds,
    ExploreCamera, boxesFromShapes, boundsFromPositions, applyStageCameraControls
  };
  const ui = runInNewContext(app.slice(start, end) + ";({showKidsobjdb, objdbSelect, objdbSelectStage, objdbStageDetail})", context);
  return {ui, $, calls, viewports, folder};
}
const syntheticItem = () => {
  const bytes = database([
    record("IDOK", {object: 0x42, typeInfo: 0x3059B9C3, descriptors: [
      {type: 5, name: 0xAD260326, values: [0x42]},
      {type: 8, name: 0x9A6003BE, values: [1]}
    ]}),
    record("RDOK", {object: 0x43, parentFile: 0x12dc4a1d, parentObject: 0x42, descriptors: [
      {type: 4, name: 0x193025DF, values: [0x2000]}
    ]})
  ]);
  return {id: "f-1", name: "000000000010_12dc4a1d.kidsobjdb", fileId: "12dc4a1d",
    size: bytes.length, demo: false, folderKey: null,
    data: parseKidsobjdb(bytes, {compact: true})};
};

test("kidsobjdb inspector only uses element ids that exist in index.html", () => {
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]));
  const block = app.slice(start, end);
  const used = [...block.matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
  assert.ok(used.length > 0);
  for (const id of used) assert.ok(ids.has(id), "missing element #" + id);
});

test("showKidsobjdb renders the header, the record list and Unknown fields", () => {
  const {ui, $, calls} = harness();
  const item = syntheticItem();
  ui.showKidsobjdb(item);
  assert.equal($("objdb-wrap").hidden, false);
  assert.equal($("model-canvas").hidden, true);
  assert.match($("view-badge").children.at(-1).text, /OBJECT INSPECTOR/);
  const rows = calls.details.at(-1);
  assert.deepEqual([...rows.find(row => row[0] === "Database name id")], ["Database name id", "0x00191e74 · Unknown"]);
  assert.deepEqual([...rows.find(row => row[0] === "Platform")], ["Platform", "10 · WinMac"]);
  assert.match($("objdb-summary").textContent, /header name id Unknown · OID object hash space Unknown/);
  assert.match($("objdb-evidence").textContent, /NameKTID and OID object hashes remain Unknown/);
  assert.equal($("objdb-rows").children.length, 2);
  const first = $("objdb-rows").children[0];
  assert.deepEqual(first.children.map(cell => cell.textContent).slice(0, 6),
    ["0", "IDOK", "0x00000042", "Type 0x3059b9c3", "2", "56"]);
  assert.equal(first.dataset.index, "0");
  assert.equal(typeof first.handlers.click, "function");
  assert.equal(typeof first.handlers.focus, "function");
});

test("selecting a record builds the typed property table", async () => {
  const {ui, $} = harness();
  const item = syntheticItem();
  ui.showKidsobjdb(item);
  ui.objdbSelect(item, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.match($("objdb-detail-summary").textContent, /IDOK record #0 · object 0x00000042 · type 0x3059b9c3/);
  assert.match($("objdb-detail-summary").textContent, /value size equation Verified/);
  const rows = $("objdb-detail-rows").children;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].children.map(cell => cell.textContent).slice(0, 4),
    ["0xad260326 · KTGLShaderBindTableResourceHash", "UInt32 · id 5", "1", "66"]);
  assert.deepEqual(rows[1].children.map(cell => cell.textContent).slice(0, 4),
    ["0x9a6003be · Quaternion", "Float32 · id 8", "1", "1"]);
  // The selected IDOK object resolves through the in-file object space.
  const reference = rows[0].children[4];
  const lines = reference.children.map(line => line.textContent).join(" ");
  assert.match(lines, /IDOK object \[Verified · kidsobjdb record id\]/);
});

test("an RDOK record resolves its parent chain through the filename hash part", async () => {
  const {ui, $} = harness();
  const item = syntheticItem();
  ui.showKidsobjdb(item);
  ui.objdbSelect(item, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.match($("objdb-detail-summary").textContent, /RDOK record #1 · object 0x00000043 · parent file 0x12dc4a1d \/ object 0x00000042/);
  assert.match($("objdb-parent").textContent,
    /Parent chain: file 0x12dc4a1d -> object 0x00000042 = IDOK type 0x3059b9c3 \[Verified\]/);
});

test("kidsobjdb is opened in compact mode and streams in autolink", () => {
  assert.match(app, /ext==="kidsobjdb"\?parseKidsobjdb\(bytes,\{compact:true,maxRecords:MAX_KIDSOBJDB_COMPACT_RECORDS\}\)/);
  assert.match(app, /parseKidsobjdb\(data,\{maxRecords:cap\.maxRecords,valuesHex:false,decodeValues:false,onRecord:/);
  assert.match(app, /else if\(item\.kind==="kidsobjdb"\)showKidsobjdb\(item\);/);
});
test("the stage scene tree groups named objects and resolves their references", () => {
  const name = Buffer.from("obj-s000-castle", "ascii");
  const bytes = database([
    record("IDOK", {object: 0x50, typeInfo: 0xC4B9B28D, descriptors: [
      {type: 1, name: 0xC69EB271, values: [...name]},
      {type: 5, name: 0x0B6E1578, values: [0x60]}]}),
    record("IDOK", {object: 0x51, typeInfo: 0xC4B9B28D, descriptors: [
      {type: 1, name: 0xC69EB271, values: [...Buffer.from("obj-twn-shop", "ascii")]},
      {type: 5, name: 0x0B6E1578, values: [0x60]}]}),
    record("IDOK", {object: 0x60, typeInfo: 0xD40B3C8F, descriptors: [
      {type: 5, name: 0x8AB68B3F, values: [0x700]},
      {type: 5, name: 0x1E9DEBBD, values: [0x701]},
      {type: 5, name: 0xF92C5190, values: [0x61]}]}),
    record("IDOK", {object: 0x61, typeInfo: 0x3059B9C3, descriptors: [
      {type: 5, name: 0x7A1E1EF8, values: [0x800]}]})
  ]);
  const item = {id: "f-stage", name: "stage.kidsobjdb", fileId: "12dc4a1d", size: bytes.length, demo: false,
    folderKey: null, data: parseKidsobjdb(bytes, {compact: true})};
  const {ui, $} = harness();
  ui.showKidsobjdb(item);
  assert.match($("stage-summary").textContent, /1 stage from obj-\* names/);
  assert.match($("stage-summary").textContent, /1 named object with a stage token · 1 without/);
  assert.match($("stage-evidence").textContent, /Stage grouping: Strongly supported/);
  assert.match($("stage-evidence").textContent, /Transforms: Hypothesis/);
  assert.match($("stage-evidence").textContent, /parent-relative vs absolute Unknown/);
  const stageRows = $("stage-rows").children;
  assert.equal(stageRows.length, 2);
  assert.deepEqual(stageRows[0].children.map(cell => cell.textContent), ["s000", "1", "obj-s000-castle"]);
  assert.deepEqual(stageRows[1].children.map(cell => cell.textContent).slice(0, 2), ["(no stage token)", "1"]);
  stageRows[0].handlers.click();
  const objectRows = $("stage-object-rows").children;
  assert.equal(objectRows.length, 1);
  assert.equal(objectRows[0].children[1].textContent, "obj-s000-castle");
  objectRows[0].handlers.click();
  const detail = $("stage-detail-rows").children;
  const text = detail.map(row => row.children.map(cell => cell.textContent).join(" | ")).join("\n");
  assert.match(text, /obj-\* name \| · \| obj-s000-castle \|  \| Strongly supported/);
  assert.match(text, /Model object \| · \| 0x00000060 \|  \| Strongly supported/);
  assert.match(text, /G1M model file \| 0x8ab68b3f · KTGLModelDataResourceHash \| 0x00000700 \| game folder not connected \| Verified/);
  assert.match(text, /G1CO collision \| 0x1e9debbd · G1COCollisionResourceNameHash/);
  assert.match(text, /G1T texture \| · \| · \| Open the game folder to resolve the KTID texture chain\. \| Unknown/);
  assert.match(text, /G1E effect \| 0x96d20025 · KTGLEffectDataResourceHash \| · \| No established link from stage objects to Effect records/);
  assert.match(text, /G1EM effect mesh \| 0x8d69c872 · KTGLEffectMeshDataResourceHash \| · \| No established link/);
  assert.match($("stage-detail-summary").textContent, /instance placement inferred below/);
});

test("the stage detail path resolves its stage-tree helpers from the app import", async () => {
  const item = syntheticItem();
  const {ui, $} = harness();
  ui.showKidsobjdb(item);
  await assert.doesNotReject(() => ui.objdbStageDetail(item, {name: "record 0", object: 0x42}));
  assert.match($("stage-detail-summary").textContent, /record 0/);
  assert.match($("stage-detail-summary").textContent, /object 0x00000042/);
  assert.match($("stage-detail-summary").textContent, /reference row/);
});

test("selecting a stage object draws its RDOK instances as inferred boxes", async () => {
  const P = STAGE_PLACEMENT_PROPERTIES, name = Buffer.from("obj-s000-castle", "ascii");
  const bytes = database([
    record("IDOK", {object: 0x50, typeInfo: 0xC4B9B28D, descriptors: [
      {type: 1, name: 0xC69EB271, values: [...name]},
      {type: 8, name: P.localMinMax, values: [-1, -2, -3, 1, 2, 3]}]}),
    record("RDOK", {object: 0x70, parentFile: 0x12dc4a1d, parentObject: 0x50, descriptors: [
      {type: 8, name: P.position, values: [10, 0, 0]},
      {type: 8, name: P.quaternion, values: [0, 0, 0, 1]},
      {type: 8, name: P.scale, values: [1, 1, 1]}]})
  ]);
  const item = {id: "f-stage", name: "stage.kidsobjdb", fileId: "12dc4a1d", size: bytes.length, demo: false,
    folderKey: null, data: parseKidsobjdb(bytes, {compact: true})};
  const {ui, $, calls, viewports} = harness({
    folder: {connected: true, name: "test", entries: [],
      databases: [{ext: "kidsobjdb", fileId: "12dc4a1d", path: "stage.kidsobjdb", descriptor: {raw: bytes.length}}]},
    readFolderEntryBytes: async () => bytes
  });
  ui.showKidsobjdb(item);
  $("stage-rows").children[0].handlers.click();
  $("stage-object-rows").children[0].handlers.click();
  for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal($("stage-placement").hidden, false);
  const summary = $("stage-placement-summary").textContent;
  assert.match(summary, /INFERRED spatial reconstruction/);
  assert.match(summary, /1 box from 1 RDOK instance/);
  assert.match(summary, /TRS fields Verified, composition T\*R\*S Hypothesis/);
  assert.match(summary, /parent-relative vs absolute Unknown \(drawn as absolute\)/);
  assert.match($("stage-placement-evidence").textContent, /Parent-relative vs absolute: Unknown/);
  assert.equal(viewports.length, 1);
  const viewCalls = viewports[0].calls;
  const overlay = viewCalls.find(call => call[0] === "overlay");
  assert.equal(overlay[1].length, 1);
  assert.deepEqual(overlay[1][0].center, [10, 0, 0]);
  assert.ok(viewCalls.some(call => call[0] === "frame" && call[1] === "stageInstance"));
  assert.ok(viewCalls.some(call => call[0] === "visible" && call[1] === true));
  $("stage-placement-toggle").checked = false;
  $("stage-placement-toggle").handlers.change();
  assert.deepEqual(viewCalls.at(-1), ["visible", false]);
});
