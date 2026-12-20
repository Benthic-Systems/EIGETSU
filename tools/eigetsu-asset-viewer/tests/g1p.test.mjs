// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1P,estimateG1PBytes} from "../src/g1p.js";

// Entirely synthetic G1P bytes built from the surveyed layout. No game data.
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
const align16=n=>(n+15)&~15;
const bits=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b.readUInt32LE(0);};
const PATH="Plugins\\FieldEditor4\\LAND\\s999-cmn-gim\\MHE_TMD4\\set\\obj.g1p";

function outer(pathText=PATH,{magic="P1GK",version=0x03030303,headerSize=16,textLength=null}={}){
  const text=Buffer.from(pathText,"ascii");
  return cat(Buffer.from(magic),u32(version),u32(headerSize),u32(textLength??text.length),text);
}
const section=(tag8,body)=>cat(Buffer.from(tag8),u32(12+body.length),body);
function epRecord({position=[1,2,3],kind=1,noModel=0,sourceIndex=0,secondIndex=0,stride=200}={}){
  const b=Buffer.alloc(200);
  b.writeUInt32LE(stride,4);b.writeUInt32LE(sourceIndex,0x30);
  position.forEach((x,k)=>b.writeFloatLE(x,0x40+k*4));
  b.writeFloatLE(kind,0xac);b.writeUInt32LE(noModel,0xbc);b.writeUInt32LE(secondIndex,0xc0);
  return b;
}
function jpRecord({a=1,b=2,vector=[0.5,0.25,0],stride=40}={}){
  const r=Buffer.alloc(40);r.writeUInt32LE(stride,4);r.writeUInt32LE(a,8);r.writeUInt32LE(b,12);
  vector.forEach((x,k)=>r.writeFloatLE(x,24+k*4));r.writeFloatLE(1,36);return r;
}
function gpRecord(i,{zero=0,stride=16,value=i}={}){
  const r=Buffer.alloc(16);r.writeUInt32LE(zero,0);r.writeUInt32LE(stride,4);r.writeUInt32LE(value,8);return r;
}
function g1p({pathText=PATH,outer:outerOptions={},sp=Array.from({length:12},()=>0),ep=[],jp=[],gp=null,
  blockSize=null,dataStart=0x20,containerVersion="0000",trailing=Buffer.alloc(0)}={}){
  const head=outer(pathText,outerOptions),pad=align16(head.length)-head.length;
  const indexes=gp??ep.map((_,i)=>gpRecord(i));
  const spBody=cat(...sp.map(u32));
  const epBody=cat(u32(ep.length),...ep);
  const jpBody=cat(u32(jp.length),...jp);
  const gpBody=cat(u32(indexes.length),...indexes);
  const sections=cat(section("SP1G2000",spBody),section("EP1G2000",epBody),
    section("JP1G2000",jpBody),section("GP1G0000",gpBody));
  // The container header is 0x20 bytes: tag, block size, data start and 16
  // reserved zero bytes before the first section.
  const container=cat(Buffer.from("_P1G"+containerVersion),u32(blockSize??(32+sections.length+trailing.length)),
    u32(dataStart),Buffer.alloc(16),sections,trailing);
  return {bytes:cat(head,Buffer.alloc(pad),container),dataOffset:head.length+pad};
}

test("G1P lists the global words and all three record tables",()=>{
  const sp=[0,bits(-980),bits(100),bits(1/60),bits(0.8),bits(0.005),10,1,1,1,bits(4),bits(0.00119209)];
  const parsed=parseG1P(g1p({sp,ep:[epRecord({position:[10,20,30],kind:1,noModel:0,sourceIndex:0,secondIndex:5}),
    epRecord({position:[-1,-2,-3],kind:0,noModel:1,sourceIndex:1,secondIndex:6})],
    jp:[jpRecord({a:7,b:9,vector:[0.5,0.25,0]})],gp:[gpRecord(0),gpRecord(1)]}).bytes);
  assert.equal(parsed.kind,"physics");
  assert.equal(parsed.format,"G1P");
  assert.equal(parsed.path,PATH);
  assert.equal(parsed.counts.ep,2);
  assert.equal(parsed.counts.jp,1);
  assert.equal(parsed.counts.gp,2);
  assert.equal(parsed.sp.words.length,12);
  assert.equal(parsed.sp.words[1].f32,-980);
  assert.equal(parsed.sp.words[1].u32,bits(-980));
  assert.equal(parsed.sp.words[1].hex,"0x"+bits(-980).toString(16).padStart(8,"0"));
  assert.equal(parsed.sp.words[6].u32,10);
  assert.deepEqual(parsed.ep.records[0].position,[10,20,30]);
  assert.equal(parsed.ep.records[0].kind,1);
  assert.equal(parsed.ep.records[0].sourceIndex,0);
  assert.equal(parsed.ep.records[1].noModel,1);
  assert.equal(parsed.ep.records[1].secondIndex,6);
  assert.deepEqual(parsed.jp.records[0].vector,[0.5,0.25,0]);
  assert.equal(parsed.jp.records[0].a,7);
  assert.equal(parsed.jp.records[0].b,9);
  assert.deepEqual(parsed.gp.records.map(r=>r.value),[0,1]);
  assert.deepEqual(parsed.warnings,[]);
});

test("G1P validates the outer GK1 header",()=>{
  assert.throws(()=>parseG1P(Buffer.alloc(0)),/G1P binary range/);
  assert.throws(()=>parseG1P(g1p({outer:{magic:"P1GX"}}).bytes),/Expected a G1P physics parameter file/);
  assert.throws(()=>parseG1P(g1p({outer:{version:0x03030304}}).bytes),/Unsupported G1P version/);
  assert.throws(()=>parseG1P(g1p({outer:{headerSize:20}}).bytes),/header size 20/);
  assert.throws(()=>parseG1P(g1p({outer:{textLength:100000}}).bytes),/G1P binary range/);
  const invalid=Buffer.from(g1p().bytes);invalid[16]=0x01;
  assert.throws(()=>parseG1P(invalid),/Invalid G1P editor path/);
});

test("G1P validates the _P1G container",()=>{
  const base=g1p();
  const file=Buffer.from(base.bytes),at=base.dataOffset;
  file.write("_P1H",at,4);
  assert.throws(()=>parseG1P(file),/_P1G physics container/);
  assert.throws(()=>parseG1P(g1p({containerVersion:"0001"}).bytes),/Unsupported _P1G version/);
  assert.throws(()=>parseG1P(g1p({blockSize:1}).bytes),/block size/);
  assert.throws(()=>parseG1P(g1p({dataStart:0x24}).bytes),/data start/);
});

test("G1P requires the four sections in order and chained to EOF",()=>{
  const base=g1p({ep:[epRecord()],gp:[gpRecord(0)]}),at=base.dataOffset+32;
  const file=Buffer.from(base.bytes);file.write("XP1G",at,4);
  assert.throws(()=>parseG1P(file),/Expected SP1G2000 section/);
  const second=Buffer.from(base.bytes);second.write("XP1G",at+60,4);
  assert.throws(()=>parseG1P(second),/Expected EP1G2000 section/);
  assert.throws(()=>parseG1P(g1p({trailing:Buffer.alloc(4)}).bytes),/trailing bytes/);
});

test("G1P bounds-checks every section size against its record count",()=>{
  assert.throws(()=>parseG1P(g1p({sp:Array.from({length:11},()=>0)}).bytes),/SP1G section is 44 bytes/);
  const ep=g1p({ep:[epRecord()],gp:[gpRecord(0)]}),epFile=Buffer.from(ep.bytes);
  epFile.writeUInt32LE(220,ep.dataOffset+32+60+8);
  assert.throws(()=>parseG1P(epFile),/EP1G size/);
  const jp=g1p({jp:[jpRecord()]}),jpFile=Buffer.from(jp.bytes);
  jpFile.writeUInt32LE(60,jp.dataOffset+32+60+16+8);
  assert.throws(()=>parseG1P(jpFile),/JP1G size/);
  const gp=g1p({ep:[epRecord()],gp:[gpRecord(0)]}),gpFile=Buffer.from(gp.bytes);
  gpFile.writeUInt32LE(28,gp.dataOffset+32+60+16+200+16+8);
  assert.throws(()=>parseG1P(gpFile),/GP1G size/);
});

test("G1P limits record counts",()=>{
  const base=g1p(),file=Buffer.from(base.bytes);
  file.writeUInt32LE(70000,base.dataOffset+32+60+12);
  assert.throws(()=>parseG1P(file),/exceeds the viewer limit/);
});

test("G1P warns about cross-links and record shapes without rejecting a file",()=>{
  const mismatch=parseG1P(g1p({ep:[epRecord(),epRecord()],gp:[gpRecord(0)]}).bytes);
  assert.match(mismatch.warnings.join(" "),/EP1G count 2 does not equal GP1G count 1/);
  const bad=parseG1P(g1p({ep:[epRecord({stride:204})],gp:[gpRecord(0)],jp:[jpRecord({stride:44})]}).bytes);
  assert.match(bad.warnings.join(" "),/EP1G records/);
  assert.match(bad.warnings.join(" "),/JP1G records/);
  const badGp=parseG1P(g1p({ep:[epRecord()],gp:[gpRecord(0,{zero:1,value:9})]}).bytes);
  assert.match(badGp.warnings.join(" "),/GP1G records/);
});

test("G1P path termination follows the alignment padding",()=>{
  const terminated=parseG1P(g1p({pathText:"Plugins\\FieldEditor4\\x.g1p"}).bytes);
  assert.equal(terminated.pathTerminated,true);
  const exact=parseG1P(g1p({pathText:"x".repeat(16)}).bytes);
  assert.equal(exact.path,("x".repeat(16)));
  assert.equal(exact.pathTerminated,false);
});

test("G1P estimate grows with the record tables",() => {
  const small=parseG1P(g1p().bytes),large=parseG1P(g1p({ep:[epRecord()],jp:[jpRecord()],gp:[gpRecord(0)]}).bytes);
  assert.ok(estimateG1PBytes(small)>0);
  assert.ok(estimateG1PBytes(large)>estimateG1PBytes(small));
});

test("G1P header ending at the path is a documented error, not a RangeError", () => {
  const bytes = new Uint8Array(20);
  const view = new DataView(bytes.buffer);
  "P1GK".split("").forEach((c, i) => bytes[i] = c.charCodeAt(0));
  view.setUint32(4, 0x03030303, true);
  view.setUint32(8, 16, true);
  view.setUint32(12, 4, true);
  for (let i = 0; i < 4; i++) bytes[16 + i] = 0x61 + i; // path text, no NUL, no padding room
  assert.throws(() => parseG1P(bytes), error => error instanceof Error && !(error instanceof RangeError) && /leaves no container data/.test(error.message));
});
