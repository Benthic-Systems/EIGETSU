// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1MX,estimateG1MXBytes} from "../src/g1mx.js";
import {parseG1M} from "../src/formats.js";
import {g1m} from "./fixtures.mjs";

// Entirely synthetic G1MX bytes built from the surveyed layout. No game data.
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
const align16=n=>(n+15)&~15;
const PATH="Plugins\\FieldEditor4\\LAND\\s999-cmn-gim\\MHE_TMD4\\set\\obj-cmn.g1mx";

function outer(pathText=PATH,{magic="M1GK",version=0x03030303,headerSize=16,textLength=null}={}){
  const text=Buffer.from(pathText,"ascii");
  return cat(Buffer.from(magic),u32(version),u32(headerSize),u32(textLength??text.length),text);
}
// Build a pack from complete G1M model byte strings. Every structural field can
// be overridden so one invariant can be broken per test.
function g1mx(models,{pathText=PATH,vertexBytes=0,unknown10=0,reserved14=0,outer:outerOptions={},
  blockSize=null,fxmgSize=0x18,fxmgVersion="1000",mxmgVersion="0000",mxmgSize=null,
  offsets=null,count=null,trailing=Buffer.alloc(0)}={}){
  const head=outer(pathText,outerOptions), pad=align16(head.length)-head.length;
  const dataOffset=head.length+pad;
  const n=count??models.length, tableEnd=16+4*n;
  const real=[];let at=tableEnd;
  for(const model of models){real.push(at);at+=model.length;}
  const table=offsets??real;
  const mxmgBody=cat(Buffer.from("MXMG"+mxmgVersion),u32(mxmgSize??at),u32(n),...table.slice(0,n).map(u32),...models);
  const fxm=cat(Buffer.from("FXMG"+fxmgVersion),u32(fxmgSize),u32(vertexBytes),u32(unknown10),u32(reserved14));
  const xm=cat(Buffer.from("XM1G2000"),u32(blockSize??(16+fxm.length+mxmgBody.length)),u32(0x10),fxm,mxmgBody,trailing);
  const file=cat(head,Buffer.alloc(pad),xm);
  return {bytes:file,dataOffset,mxmgOffset:dataOffset+16+fxm.length,offsets:table};
}

test("G1MX lists embedded G1M models that the G1M parser accepts",()=>{
  const first=g1m(),second=g1m({start:1,indices:[0,1,2]});
  const pack=g1mx([first,second]);
  const parsed=parseG1MX(pack.bytes);
  assert.equal(parsed.kind,"model-pack");
  assert.equal(parsed.format,"G1MX");
  assert.equal(parsed.version,0x03030303);
  assert.equal(parsed.headerSize,16);
  assert.equal(parsed.path,PATH);
  assert.equal(parsed.pathTerminated,false);
  assert.equal(parsed.modelCount,2);
  assert.deepEqual(parsed.models.map(m=>m.size),[first.length,second.length]);
  assert.deepEqual(parsed.models.map(m=>m.version),["9300","9300"]);
  assert.equal(parsed.models[0].offset,pack.dataOffset+16+24+16+2*4);
  const model=parseG1M(parsed.models[0].view);
  assert.equal(model.kind,"model");
  assert.equal(model.submeshes.length,1);
  const model2=parseG1M(parsed.models[1].view);
  assert.equal(model2.submeshes[0].positions.length,12);
});

test("G1MX exposes the FXMG header words without naming the Unknown one",()=>{
  const parsed=parseG1MX(g1mx([g1m()],{vertexBytes:1234,unknown10:99,reserved14:0}).bytes);
  assert.equal(parsed.fxmg.vertexBytes,1234);
  assert.equal(parsed.fxmg.unknown10,99);
  assert.equal(parsed.fxmg.reserved14,0);
  assert.deepEqual(parsed.warnings,[]);
  const warned=parseG1MX(g1mx([g1m()],{reserved14:7}).bytes);
  assert.match(warned.warnings.join(" "),/0x14 is 7/);
});

test("G1MX accepts a NUL-terminated path and a 16-aligned path without a NUL",()=>{
  const terminated="Plugins\\FieldEditor4\\x.g1mx";
  const a=parseG1MX(g1mx([g1m()],{pathText:terminated}).bytes);
  assert.equal(a.path,terminated);
  assert.equal(a.pathTerminated,true);
  const exact="x".repeat(16);
  const b=g1mx([g1m()],{pathText:exact});
  const parsed=parseG1MX(b.bytes);
  assert.equal(parsed.path,exact);
  assert.equal(parsed.pathTerminated,false);
});

test("G1MX validates the outer GK1 header",()=>{
  assert.throws(()=>parseG1MX(Buffer.alloc(0)),/G1MX binary range/);
  assert.throws(()=>parseG1MX(g1mx([g1m()],{outer:{magic:"M1GP"}}).bytes),/Expected a G1MX model pack/);
  assert.throws(()=>parseG1MX(g1mx([g1m()],{outer:{version:0x03030304}}).bytes),/Unsupported G1MX version/);
  assert.throws(()=>parseG1MX(g1mx([g1m()],{outer:{headerSize:20}}).bytes),/header size 20/);
  assert.throws(()=>parseG1MX(g1mx([g1m()],{outer:{textLength:100000}}).bytes),/G1MX binary range/);
  const invalid=Buffer.from(g1mx([g1m()]).bytes);invalid[16]=0x01;
  assert.throws(()=>parseG1MX(invalid),/Invalid G1MX editor path/);
});

test("G1MX validates the XM1G and FXMG sections",()=>{
  const base=g1mx([g1m()]);
  const file=Buffer.from(base.bytes);
  const xm=base.dataOffset;
  file.write("XN1G",xm,4);
  assert.throws(()=>parseG1MX(file),/XM1G model container/);
  const version=Buffer.from(base.bytes);version.write("2001",xm+4,4);
  assert.throws(()=>parseG1MX(version),/Unsupported XM1G version/);
  assert.throws(()=>parseG1MX(g1mx([g1m()],{blockSize:1}).bytes),/block size/);
  const fx=Buffer.from(base.bytes);fx.write("FXMH",xm+16,4);
  assert.throws(()=>parseG1MX(fx),/FXMG section/);
  const fxv=Buffer.from(base.bytes);fxv.write("1001",xm+20,4);
  assert.throws(()=>parseG1MX(fxv),/Unsupported FXMG version/);
  assert.throws(()=>parseG1MX(g1mx([g1m()],{fxmgSize:0x1c}).bytes),/FXMG header size/);
});

test("G1MX validates the MXMG offset table and model extents",()=>{
  const model=g1m(), span=model.length;
  assert.throws(()=>parseG1MX(g1mx([model],{offsets:[16+4+8]}).bytes),/first model offset/);
  assert.throws(()=>parseG1MX(g1mx([model,model],{offsets:[24,20]}).bytes),/not ascending/);
  assert.throws(()=>parseG1MX(g1mx([model,model],{offsets:[24,0x10000]}).bytes),/outside the MXMG section/);
  assert.throws(()=>parseG1MX(g1mx([model],{mxmgSize:8}).bytes),/MXMG size/);
  const bad=Buffer.from(model);bad.write("X1MG",0);
  assert.throws(()=>parseG1MX(g1mx([bad]).bytes),/does not start with a G1M container/);
  const truncated=Buffer.from(model.subarray(0,span-4));truncated.writeUInt32LE(span+4,8);
  // The offset span still covers the full model length, so the declared end
  // word no longer matches the extent derived from the offset table.
  assert.throws(()=>parseG1MX(g1mx([truncated]).bytes),/declares .* bytes but its offset span/);
});

test("G1MX rejects an empty or oversized model count",()=>{
  const model=g1m();
  assert.throws(()=>parseG1MX(g1mx([],{count:0}).bytes),/contains no models/);
  const pack=g1mx([model]);
  const file=Buffer.from(pack.bytes);
  file.writeUInt32LE(5000,pack.mxmgOffset+12);
  assert.throws(()=>parseG1MX(file),/exceeds the viewer limit/);
});

test("G1MX estimate counts the shared source buffer once",()=>{
  const parsed=parseG1MX(g1mx([g1m(),g1m()]).bytes);
  const estimate=estimateG1MXBytes(parsed);
  assert.ok(estimate>=parsed.view.byteLength);
  assert.ok(estimate<parsed.view.byteLength*2);
});

test("G1MX header ending at the path is a documented error, not a RangeError", () => {
  const bytes = new Uint8Array(20);
  const view = new DataView(bytes.buffer);
  "M1GK".split("").forEach((c, i) => bytes[i] = c.charCodeAt(0));
  view.setUint32(4, 0x03030303, true);
  view.setUint32(8, 16, true);
  view.setUint32(12, 4, true);
  for (let i = 0; i < 4; i++) bytes[16 + i] = 0x61 + i; // path text, no NUL, no padding room
  assert.throws(() => parseG1MX(bytes), error => error instanceof Error && !(error instanceof RangeError) && /leaves no container data/.test(error.message));
});
