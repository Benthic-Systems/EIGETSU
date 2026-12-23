// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseG1E, estimateG1EBytes} from "../src/g1e.js";

// Run the real showG1E against a minimal DOM stub and collect its notices.
function g1eShow(){
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("function floatText("),end=app.indexOf("function show(){",start);
  assert.ok(start>=0&&end>start);
  class Element{
    constructor(tag,text){this.tag=tag;this.textContent=text;this.children=[];this.dataset={};this.handlers={};}
    get childNodes(){return this.children;}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    addEventListener(type,fn){this.handlers[type]=fn;}
  }
  const elements=new Map(),notices=[];
  const node=(tag,text)=>new Element(tag,text);
  const $=id=>{if(!elements.has(id))elements.set(id,node(id));return elements.get(id);};
  const show=runInNewContext(app.slice(start,end)+"\nshowG1E",{
    $,node,fmt:String,size:String,details(){},metrics(){},updateResearchFieldCounts(){},notice:m=>notices.push(m),
    document:{createTextNode:t=>node("#text",t)}
  });
  return {show,$,notices};
}
test("G1E listing defers type tables and reports partial and capped results",()=>{
  const {show,$,notices}=g1eShow();
  show({data:{version:"5200",size:100,count:2,groups:1,dirSize:16,matrixIdentity:true,
    complete:false,trailingBytes:32,truncated:true,recordCount:1,
    blocks:[{offset:32,size:64,word1:0,group:1,recordCount:1,truncated:true,
      types:[{typeId:13,count:1,previews:[{count:1,id:2,components:3,floats:[1]}]}]}]}});
  assert.match(notices[0],/only 1 group could be listed.*32 bytes/);
  assert.match(notices[0],/viewer limit/);
  const details=$("g1e-types").children[0].children[0];
  assert.equal(details.children.length,1,"only the summary is initially rendered");
  details.open=true;details.handlers.toggle();
  assert.equal(details.children.length,2,"type table is built on expansion");
  details.handlers.toggle();
  assert.equal(details.children.length,2,"repeated toggles do not duplicate the table");
});
test("G1E tail notice distinguishes the prologue-pointed tail from unclaimed bytes",()=>{
  const {show,notices}=g1eShow();
  const base={version:"5200",size:100,count:1,groups:1,dirSize:16,matrixIdentity:true,
    truncated:false,recordCount:1,blocks:[]};
  show({data:{...base,complete:true,trailingBytes:32,tail:true}});
  assert.match(notices[0],/All 1 groups are listed; the remaining 32 bytes are a header-variant tail/);
  notices.length=0;
  show({data:{...base,complete:true,trailingBytes:32,tail:false}});
  assert.match(notices[0],/All 1 groups are listed; the remaining 32 bytes have an undecoded layout/);
  assert.doesNotMatch(notices[0],/header-variant/);
});

test("G1E is incomplete when the walk ends at EOF with fewer groups than declared",()=>{
  // One group of blocks but two declared groups: the continuation walk stops
  // at EOF, which must not read as complete.
  const parsed=parseG1E(buildG1E({count:2,blocks:[block(0,[record(13,[1,2,1])])]}));
  assert.equal(parsed.groups,1);
  assert.equal(parsed.complete,false,"fewer groups than declared is incomplete even without trailing bytes");
  assert.equal(parsed.trailingBytes,0);
});

// Entirely synthetic G1E bytes. No game data is embedded.
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const f32 = n => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b; };
const align16 = n => (n + 15) & ~15;
const IDENTITY = Array.from({length: 16}, (_, i) => i % 5 === 0 ? 1 : 0);

// A canonical record: {size, 0, 1, typeId, ...payload words}, padded to 16.
function record(typeId, payload = []) {
  const size = 16 + payload.length * 4;
  const bytes = Buffer.alloc(align16(size));
  Buffer.concat([u32(size), u32(0), u32(1), u32(typeId), ...payload.map(u32)]).copy(bytes);
  return bytes;
}

// A block: {size, word1, 0, 0} then records. size is patched afterwards.
function block(word1, records = []) {
  const bytes = Buffer.concat([u32(0), u32(word1), u32(0), u32(0), ...records]);
  bytes.writeUInt32LE(bytes.length, 0);
  return bytes;
}

// header: magic, version, size, constants, optional tail-offset table,
// matrix at 0x18+extra, sentinels, count.
// The directory holds dirSize and self-relative pointers to block ends.
function buildG1E({matrix = IDENTITY, count = 1, dirSize = 16, blocks = [], dirWords = {},
  trailer = null, version = "5200", magic = "XF1G", extra = 0, tailOffsets = []} = {}) {
  const header = Buffer.alloc(0x110 + extra);
  header.write(magic, 0);
  header.write(version, 4);
  header.writeUInt32LE(9, 0x0C);
  header.writeUInt32LE(1 + extra / 4, 0x10);
  header.writeUInt32LE(0x18 + extra, 0x14);
  tailOffsets.forEach((value, i) => header.writeUInt32LE(value, 0x18 + i * 4));
  matrix.forEach((value, i) => header.writeFloatLE(value, 0x18 + extra + i * 4));
  header.writeFloatLE(-1, 0x60 + extra);
  header.writeUInt32LE(1, 0x64 + extra);
  header.writeUInt32LE(count, 0x68 + extra);
  const directory = Buffer.alloc(dirSize);
  directory.writeUInt32LE(dirSize, 0);
  const start = 0x110 + extra + dirSize;
  let end = start;
  blocks.forEach((bytes, i) => {
    end += bytes.length;
    const at = 0x114 + extra + i * 4;
    // Entry i points to the start of block i+1; the last block has no entry.
    if (i + 1 < blocks.length && at + 4 <= 0x110 + extra + dirSize) directory.writeUInt32LE(end - at, at - 0x110 - extra);
  });
  for (const [index, value] of Object.entries(dirWords)) directory.writeUInt32LE(value, Number(index) * 4 + 4);
  const file = Buffer.concat([header, directory, ...blocks, ...(trailer ? [trailer] : [])]);
  file.writeUInt32LE(file.length, 0x08);
  return file;
}

// A continuation group: 0x54-byte header {1, identity matrix, 0, 0, -1, 1}
// followed by one block.
function group(records = []) {
  const inner = block(0, records);
  const header = Buffer.alloc(0x54);
  header.writeUInt32LE(1, 0);
  IDENTITY.forEach((value, i) => header.writeFloatLE(value, 4 + i * 4));
  header.writeUInt32LE(0, 0x44);
  header.writeUInt32LE(0, 0x48);
  header.writeFloatLE(-1, 0x4C);
  header.writeUInt32LE(1, 0x50);
  return Buffer.concat([header, inner]);
}

test("G1E parses the header, block chain and canonical records", () => {
  const a = block(496);
  const b = block(0, [
    record(0, [f32(1).readUInt32LE(0)]),
    record(2, [f32(4).readUInt32LE(0), f32(2).readUInt32LE(0)]),
    record(13, [1, 16, 2, f32(4.5).readUInt32LE(0), f32(0.5).readUInt32LE(0)]),
    record(32, [140, 52, 136, 0])
  ]);
  const c = block(2, [record(0, [f32(0.1).readUInt32LE(0)]), record(13, [1, 24, 0])]);
  const file = buildG1E({count: 1, blocks: [a, b, c]});
  const e = parseG1E(file);
  assert.equal(e.kind, "effect"); assert.equal(e.format, "G1E");
  assert.equal(e.version, "5200"); assert.equal(e.size, file.length);
  assert.equal(e.count, 1); assert.equal(e.dirSize, 16);
  assert.equal(e.matrixIdentity, true); assert.equal(e.complete, true);
  assert.equal(e.trailingBytes, 0); assert.equal(e.truncated, false);
  assert.deepEqual(e.blocks.map(x => [x.offset, x.size, x.word1]),
    [[0x120, a.length, 496], [0x120 + a.length, b.length, 0], [0x120 + a.length + b.length, c.length, 2]]);
  assert.deepEqual(e.blocks.map(x => x.recordCount), [0, 4, 2]);
  assert.equal(e.recordCount, 6);
  const types = Object.fromEntries(e.blocks[1].types.map(t => [t.typeId, t.count]));
  assert.deepEqual(types, {0: 1, 2: 1, 13: 1, 32: 1});
  const t13 = e.blocks[1].types.find(t => t.typeId === 13).previews[0];
  assert.equal(t13.count, 1); assert.equal(t13.id, 16); assert.equal(t13.components, 2);
  assert.deepEqual(t13.floats, [4.5, 0.5]);
  assert.deepEqual(e.blocks[1].types.find(t => t.typeId === 2).previews[0].floats, [4, 2]);
  const empty13 = e.blocks[2].types.find(t => t.typeId === 13).previews[0];
  assert.equal(empty13.id, 24); assert.equal(empty13.components, 0);
  assert.deepEqual(empty13.floats, []);
});

test("G1E exposes a non-identity transform as a flag", () => {
  const matrix = [...IDENTITY];
  matrix[12] = 58.653; matrix[13] = 225.887; matrix[14] = -105.275;
  const file = buildG1E({matrix, blocks: [block(1)]});
  const e = parseG1E(file);
  assert.equal(e.matrixIdentity, false);
  assert.equal(e.matrix[12], Math.fround(58.653));
  assert.equal(e.matrix[3], 0);
  assert.equal(parseG1E(buildG1E({blocks: [block(1)]})).matrixIdentity, true);
});

test("G1E identity detection checks every matrix element", () => {
  for (let i = 0; i < 16; i++) {
    const matrix = [...IDENTITY];
    matrix[i] += 0.5;
    assert.equal(parseG1E(buildG1E({matrix, blocks: [block(0)]})).matrixIdentity, false);
  }
});

test("G1E memory estimate includes decoded previews", () => {
  const empty = parseG1E(buildG1E({blocks: [block(0)]}));
  const filled = parseG1E(buildG1E({blocks: [block(0, [record(0, [1, 2, 3])])]}));
  assert.ok(estimateG1EBytes(filled) - filled.size > estimateG1EBytes(empty) - empty.size);
});

test("G1E parses the 108-byte empty-effect template", () => {
  const file = Buffer.alloc(0x6C);
  file.write("XF1G", 0); file.write("5200", 4); file.writeUInt32LE(0x6C, 0x08);
  file.writeUInt32LE(9, 0x0C); file.writeUInt32LE(1, 0x10); file.writeUInt32LE(24, 0x14);
  IDENTITY.forEach((value, i) => file.writeFloatLE(value, 0x18 + i * 4));
  file.writeFloatLE(-1, 0x60); file.writeUInt32LE(1, 0x64);
  const e = parseG1E(file);
  assert.equal(e.blocks.length, 0); assert.equal(e.recordCount, 0);
  assert.equal(e.complete, true); assert.equal(e.matrixIdentity, true);
  file.writeUInt32LE(1, 0x68);
  assert.throws(() => parseG1E(file), /no pointer directory/);
});

test("G1E accepts directory sizes 32, 48 and 64 and checks every entry", () => {
  const blocks = Array.from({length: 5}, (_, i) => block(i));
  for (const dirSize of [32, 48, 64]) {
    const e = parseG1E(buildG1E({dirSize, blocks}));
    assert.equal(e.dirSize, dirSize);
    assert.equal(e.blocks.length, 5);
  }
  // Entry 3 is beyond the directory's first entries but must still match.
  const file = buildG1E({dirSize: 32, blocks});
  file.writeUInt32LE(0x9999, 0x114 + 4 * 3);
  assert.throws(() => parseG1E(file), /directory pointer 3/);
});

test("G1E rejects a directory pointer that does not match the chain", () => {
  const file = buildG1E({blocks: [block(1), block(2), block(3)]});
  file.writeUInt32LE(file.readUInt32LE(0x114) + 16, 0x114);
  assert.throws(() => parseG1E(file), /directory pointer 0/);
});

test("G1E rejects truncation and a size field that does not match", () => {
  const file = buildG1E({blocks: [block(1), block(2)]});
  assert.throws(() => parseG1E(file.subarray(0, file.length - 8)), /size field does not match/);
  const patched = Buffer.from(file.subarray(0, file.length - 8));
  patched.writeUInt32LE(patched.length, 0x08);
  assert.throws(() => parseG1E(patched), /does not reach the end/);
  assert.throws(() => parseG1E(Buffer.alloc(0)), /G1E binary range/);
  assert.throws(() => parseG1E(file.subarray(0, 0x40)), /G1E binary range/);
});

test("G1E rejects bad magic, version and constants", () => {
  const file = buildG1E({blocks: [block(1)]});
  assert.throws(() => parseG1E(buildG1E({magic: "XF2G", blocks: [block(1)]})), /G1E effect file/);
  assert.throws(() => parseG1E(buildG1E({version: "5100", blocks: [block(1)]})), /Unsupported G1E version/);
  const constant = Buffer.from(file); constant.writeUInt32LE(8, 0x0C);
  assert.throws(() => parseG1E(constant), /header constant/);
  // 0x0C high word varies in the corpus (9, 0x20009, 0x30009); the low word is 9.
  const flags = Buffer.from(file); flags.writeUInt32LE(0x30009, 0x0C);
  assert.equal(parseG1E(flags).flags, 0x30009);
});

test("G1E accepts the shifted header variant and records its tail table", () => {
  const file = buildG1E({extra: 4, tailOffsets: [0], blocks: [block(1), block(2)]});
  const e = parseG1E(file);
  assert.equal(e.headerWords, 2);
  assert.equal(e.headerExtra, 4);
  assert.deepEqual(e.tailOffsets, [0]);
  assert.equal(e.dirSize, 16);
  assert.equal(e.blocks.length, 2);
  assert.equal(e.complete, true);
  // The matrix offset must agree with the table length.
  const bad = Buffer.from(file); bad.writeUInt32LE(24, 0x14);
  assert.throws(() => parseG1E(bad), /header variant/);
  // A zero directory size is still rejected, at its shifted position.
  const noDir = Buffer.from(file); noDir.writeUInt32LE(0, 0x114);
  assert.throws(() => parseG1E(noDir), /header variant \(directory size 0\)/);
});

test("G1E accepts a variant tail without decoding it", () => {
  // The prologue table points at the undecoded remainder after the groups.
  const chain = block(1);
  const tail = Buffer.concat([Buffer.alloc(0x54), block(0, [record(0, [7])])]);
  const tailAt = 0x124 + chain.length;
  const file = buildG1E({extra: 4, count: 1, tailOffsets: [tailAt], blocks: [chain], trailer: tail});
  const e = parseG1E(file);
  assert.equal(e.groups, 1);
  assert.equal(e.complete, true);
  assert.equal(e.tail, true);
  assert.equal(e.trailingBytes, tail.length);
});

test("G1E record scanning is bounds-safe and skips non-canonical words", () => {
  const raw = Buffer.alloc(16 * 8);
  u32(0xFFFFFFF0).copy(raw, 16); u32(0).copy(raw, 20); u32(1).copy(raw, 24); u32(0).copy(raw, 28); // size overruns
  u32(12).copy(raw, 32); u32(0).copy(raw, 36); u32(1).copy(raw, 40); u32(0).copy(raw, 44);         // size < 16
  u32(20).copy(raw, 48); u32(0).copy(raw, 52); u32(2).copy(raw, 56); u32(0).copy(raw, 60);         // word2 != 1
  u32(20).copy(raw, 64); u32(0).copy(raw, 68); u32(1).copy(raw, 72); u32(0).copy(raw, 76);         // valid
  f32(3).copy(raw, 80);
  u32(20).copy(raw, 112); u32(0).copy(raw, 116); u32(1).copy(raw, 120); u32(0).copy(raw, 124);    // padded past block end
  raw.writeUInt32LE(raw.length, 0); raw.writeUInt32LE(0, 4);
  const e = parseG1E(buildG1E({blocks: [raw]}));
  assert.equal(e.recordCount, 1);
  assert.equal(e.blocks[0].types.length, 1);
  assert.deepEqual(e.blocks[0].types[0].previews[0].floats, [3]);
});

test("G1E caps the record listing", () => {
  const records = Array.from({length: 4100}, () => record(0, [0]));
  const e = parseG1E(buildG1E({blocks: [block(0, records), block(1)]}));
  assert.equal(e.truncated, true);
  assert.equal(e.recordCount, 4096);
  assert.equal(e.blocks[0].types[0].count, 4096);
  assert.equal(e.blocks[0].truncated, true);
  assert.equal(e.blocks[1].recordCount, null);
  assert.equal(e.blocks[1].truncated, true);
});

test("G1E bounds unsuccessful record probes in large blocks", () => {
  const large = Buffer.alloc(16 * (1048576 + 2));
  large.writeUInt32LE(large.length, 0);
  const result = parseG1E(buildG1E({blocks: [large, block(1)]}));
  assert.equal(result.truncated, true);
  assert.equal(result.blocks[0].truncated, true);
  assert.equal(result.blocks[1].recordCount, null);
});

test("G1E enforces the block, type and group caps", () => {
  const blocks64 = Array.from({length: 64}, () => block(0));
  assert.equal(parseG1E(buildG1E({blocks: blocks64})).blocks.length, 64);
  assert.throws(() => parseG1E(buildG1E({blocks: [...blocks64, block(0)]})), /block chain exceeds/);
  const types32 = Array.from({length: 32}, (_, i) => record(i));
  assert.equal(parseG1E(buildG1E({blocks: [block(0, types32)]})).blocks[0].types.length, 32);
  assert.throws(() => parseG1E(buildG1E({blocks: [block(0, [...types32, record(32)])]})), /type table exceeds/);
  assert.equal(parseG1E(buildG1E({count: 4096, blocks: [block(1)]})).count, 4096);
  assert.throws(() => parseG1E(buildG1E({count: 4097, blocks: [block(1)]})), /group count exceeds/);
});

test("G1E bounds the record previews", () => {
  const same = parseG1E(buildG1E({blocks: [block(0, [
    record(13, [1, 16, 0]), record(13, [1, 17, 0]), record(13, [1, 18, 0])
  ])]}));
  const type13 = same.blocks[0].types[0];
  assert.equal(type13.count, 3);
  assert.equal(type13.previews.length, 2);
  assert.deepEqual(type13.previews.map(p => p.id), [16, 17]);
  const wide = parseG1E(buildG1E({blocks: [block(0, [record(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])])]}));
  assert.deepEqual(wide.blocks[0].types[0].previews[0].words, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(wide.blocks[0].types[0].previews[0].floats.length, 8);
});

test("G1E parses a view with a non-zero byte offset", () => {
  const file = buildG1E({blocks: [block(1), block(0, [
    record(13, [1, 16, 2, f32(4.5).readUInt32LE(0), f32(0.5).readUInt32LE(0)])
  ])]});
  const outer = Buffer.alloc(file.length + 7, 0xAA);
  file.copy(outer, 3);
  const view = new Uint8Array(outer.buffer, outer.byteOffset + 3, file.length);
  const e = parseG1E(view);
  assert.equal(e.size, file.length);
  assert.equal(e.recordCount, 1);
  assert.deepEqual(e.blocks[1].types[0].previews[0].floats, [4.5, 0.5]);
});

test("G1E lists every group of a multi-group container", () => {
  const file = buildG1E({count: 3, blocks: [block(1), block(0, [record(0, [0])])],
    trailer: Buffer.concat([group([record(0, [1])]), group([record(13, [1, 16, 0])])])});
  const e = parseG1E(file);
  assert.equal(e.groups, 3);
  assert.equal(e.complete, true);
  assert.equal(e.trailingBytes, 0);
  assert.equal(e.blocks.length, 4);
  assert.deepEqual(e.blocks.map(b => b.group), [1, 1, 2, 3]);
  assert.equal(e.recordCount, 3);
  // A single-group file may not carry trailing data.
  const single = buildG1E({count: 1, blocks: [block(1), block(2), block(3)], trailer: Buffer.concat([u32(1), Buffer.alloc(32)])});
  assert.throws(() => parseG1E(single), /does not reach the end/);
  // A broken continuation stops the walk; the surfaced error keeps the old
  // strictness for ordinary files.
  const broken = buildG1E({count: 2, blocks: [block(1)], trailer: group([])});
  broken.writeUInt32LE(2, broken.length - 0x54 - 16);
  assert.throws(() => parseG1E(broken), /does not reach the end/);
});
