// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseTexinfo, estimateTexinfoBytes, MAX_TEXINFO_RECORDS} from "../src/texinfo.js";

// Entirely synthetic TEXINFO bytes. No game data is embedded.
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const f32 = n => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b; };
const cat = (...parts) => Buffer.concat(parts.flat(Infinity));
const nameField = (text, length = 64) => {
  const b = Buffer.alloc(length);
  b.write(text, 0, "latin1");
  return b;
};
// Stored UV order: (u0,v0), (u1,v0), (u0,v1), (u1,v1).
const record = ({name = "tex", index = 0, corners = [0, 0, 1, 0, 0, 1, 1, 1], flag = 1} = {}) =>
  cat(nameField(name), u32(index), corners.map(f32), u32(flag));
const texinfoFile = records => cat(u32(records.length), records);

test("TEXINFO parses one record and derives the UV rect from corner order", () => {
  const file = texinfoFile([record({
    name: "stl_tutorial_196_01", index: 19,
    corners: [0.125, 0.25, 0.5, 0.25, 0.125, 0.75, 0.5, 0.75], flag: 1
  })]);
  const parsed = parseTexinfo(file);
  assert.equal(parsed.kind, "texinfo");
  assert.equal(parsed.declared, 1);
  assert.equal(parsed.count, 1);
  assert.equal(parsed.truncated, false);
  assert.equal(parsed.records.length, 1);
  const [r] = parsed.records;
  assert.equal(r.name, "stl_tutorial_196_01");
  assert.equal(r.nameTerminated, true);
  assert.equal(r.index, 19);
  assert.equal(r.flag, 1);
  // u1 comes from corner 1's u and v1 from corner 3's v, not v0.
  assert.deepEqual(r.uv, {u0: 0.125, v0: 0.25, u1: 0.5, v1: 0.75});
});

test("TEXINFO parses a header-only table", () => {
  const parsed = parseTexinfo(u32(0));
  assert.equal(parsed.declared, 0);
  assert.equal(parsed.count, 0);
  assert.equal(parsed.records.length, 0);
  assert.equal(parsed.truncated, false);
});

test("TEXINFO parses many records and keeps names, indices, rects and flags", () => {
  const records = [];
  for (let i = 0; i < 300; i++) {
    records.push(record({
      name: "sprite_" + String(i).padStart(3, "0"), index: i,
      corners: [i / 300, 0.5, (i + 1) / 300, 0.5, i / 300, 1, (i + 1) / 300, 1],
      flag: i % 7 === 0 ? 0 : 1
    }));
  }
  const parsed = parseTexinfo(texinfoFile(records));
  assert.equal(parsed.declared, 300);
  assert.equal(parsed.count, 300);
  assert.equal(parsed.records.length, 300);
  for (const i of [0, 1, 150, 299]) {
    const r = parsed.records[i];
    assert.equal(r.name, "sprite_" + String(i).padStart(3, "0"));
    assert.equal(r.index, i);
    assert.equal(r.flag, i % 7 === 0 ? 0 : 1);
    assert.ok(Math.abs(r.uv.u0 - i / 300) < 1e-6);
    assert.ok(Math.abs(r.uv.u1 - (i + 1) / 300) < 1e-6);
    assert.equal(r.uv.v0, 0.5);
    assert.equal(r.uv.v1, 1);
  }
});

test("TEXINFO escapes non-ASCII name bytes and accepts a full 64-byte name", () => {
  const raw = Buffer.alloc(64, 0x41);
  raw[1] = 0xff; raw[2] = 0x01; raw[3] = 0x7f; raw[4] = 0x20;
  const file = texinfoFile([cat(raw, u32(0), Array.from({length: 8}, () => f32(0)), u32(0))]);
  const [escaped] = parseTexinfo(file).records;
  assert.equal(escaped.name, "A\\xff\\x01\\x7f " + "A".repeat(59));
  assert.equal(escaped.nameTerminated, false);
  // Bytes after a NUL terminator are padding and never reach the name.
  const padded = texinfoFile([record({name: "ok"})]);
  padded[4 + 4] = 0x3c; padded[4 + 5] = 0x3e; // "<>" after "ok\0"
  assert.equal(parseTexinfo(padded).records[0].name, "ok");
});

test("TEXINFO rejects a size that does not match the record count", () => {
  const two = texinfoFile([record({name: "a"}), record({name: "b"})]);
  assert.throws(() => parseTexinfo(two.subarray(0, 4 + 104)), /size does not match/);
  assert.throws(() => parseTexinfo(cat(two, Buffer.alloc(104))), /size does not match/);
  assert.throws(() => parseTexinfo(cat(two, Buffer.from([0]))), /size does not match/);
  assert.throws(() => parseTexinfo(Buffer.alloc(0)), /shorter than its 4-byte header/);
  assert.throws(() => parseTexinfo(Buffer.from([1, 0, 0])), /shorter than its 4-byte header/);
  // A count of 0xFFFFFFFF cannot overflow the size comparison.
  assert.throws(() => parseTexinfo(cat(u32(0xffffffff), Buffer.alloc(104))), /size does not match/);
});

test("TEXINFO caps the record count and reports truncation", () => {
  const total = MAX_TEXINFO_RECORDS + 3;
  const file = Buffer.alloc(4 + total * 104);
  file.writeUInt32LE(total, 0);
  const parsed = parseTexinfo(file);
  assert.equal(parsed.declared, total);
  assert.equal(parsed.count, MAX_TEXINFO_RECORDS);
  assert.equal(parsed.records.length, MAX_TEXINFO_RECORDS);
  assert.equal(parsed.truncated, true);
  // Exactly the cap is not truncation.
  const exact = Buffer.alloc(4 + MAX_TEXINFO_RECORDS * 104);
  exact.writeUInt32LE(MAX_TEXINFO_RECORDS, 0);
  assert.equal(parseTexinfo(exact).truncated, false);
});

test("TEXINFO respects the view bounds and rejects non-binary input", () => {
  const file = texinfoFile([record({name: "window"})]);
  const padded = cat(Buffer.from([9, 9]), file, Buffer.from([7]));
  const slice = padded.subarray(2, 2 + file.length);
  assert.equal(parseTexinfo(slice).records[0].name, "window");
  assert.equal(parseTexinfo(new DataView(slice.buffer, slice.byteOffset, slice.length)).records[0].name, "window");
  assert.equal(parseTexinfo(new Uint8Array(slice)).records[0].name, "window");
  assert.throws(() => parseTexinfo("not bytes"), /Expected a binary buffer/);
  assert.throws(() => parseTexinfo(null), /Expected a binary buffer/);
});

test("TEXINFO escapes literal backslashes distinctly from non-ASCII bytes", () => {
  const raw = Buffer.alloc(64);
  raw.set([0x5c, 0x78, 0x66, 0x66, 0xff]);
  const file = texinfoFile([cat(raw, u32(0), Array.from({length: 8}, () => f32(0)), u32(0))]);
  assert.equal(parseTexinfo(file).records[0].name, "\\\\xff\\xff");
});

test("TEXINFO session estimate includes backing buffer and decoded records", () => {
  const file = texinfoFile([record({name: "sprite"})]);
  const backing = new Uint8Array(4096);
  backing.set(file, 16);
  const parsed = parseTexinfo(backing.subarray(16, 16 + file.length));
  assert.ok(estimateTexinfoBytes(parsed) >= backing.buffer.byteLength + 384);
  assert.ok(estimateTexinfoBytes(parsed) > estimateTexinfoBytes({...parsed, records: []}));
});

import {readFileSync as readUiSource} from "node:fs";
import {runInNewContext} from "node:vm";
test("TEXINFO listing pages through all records and handles an empty table",()=>{
  const app=readUiSource(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("const TEXINFO_PAGE_SIZE="),end=app.indexOf("function show(){",start);
  assert.ok(start>=0&&end>start);
  class Element{
    constructor(tag,text){this.tag=tag;this.text=text;this.children=[];this.handlers={};}
    append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
    replaceChildren(...nodes){this.children=[];this.append(...nodes);}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
    addEventListener(type,fn){this.handlers[type]=fn;}
  }
  const elements=new Map(),node=(tag,text)=>new Element(tag,text);
  const $=id=>{if(!elements.has(id))elements.set(id,node(id));return elements.get(id);};
  const show=runInNewContext(app.slice(start,end)+"\nshowTexinfo",{ $,node,fmt:String,size:String,details(){},metrics(){},document:{createTextNode:t=>node("#text",t)} });
  const records=Array.from({length:250},(_,index)=>({name:"atlas"+index,index,uv:{u0:0,v0:0,u1:1,v1:1},flag:1}));
  show({data:{records}});
  const rows=$("texinfo-rows"),more=()=>rows.children.at(-1).children[0].children[0];
  assert.equal(rows.children.length,101);more().handlers.click();
  assert.equal(rows.children.length,201);more().handlers.click();
  assert.equal(rows.children.length,250);assert.equal(rows.children.at(-1).children[0].text,"atlas249");
  show({data:{records:[]}});assert.equal(rows.children.length,1);
  assert.match(rows.children[0].children[0].text,/no records/);
});
