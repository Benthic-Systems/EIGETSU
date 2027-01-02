// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1T,decodeTexture,parseG1M,parseG1MParams,parseKTID,parseKidsobjdb,parseOID,computeNormals,estimateG1MPreviewBytes} from "../src/formats.js";
import {demoModel,demoTexture} from "../src/demo.js";
import {MODEL_STATE_CHAIN} from "../src/model-state.js";
import {g1t,g1m,g1tCollection} from "./fixtures.mjs";

test("G1T rejects unknown texture systems even with whole-slice payloads",()=>{
  for(let system=4;system<=15;system++) {
    const parsed=parseG1T(g1t({system,format:1,blocks:Buffer.alloc(128)}));
    assert.equal(parsed.textures[0].supported,false,`system ${system}`);
    assert.throws(()=>decodeTexture(parsed),/system/i);
  }
});

test("BC1 decodes RGB565 endpoints and transparent mode",()=>{
  const p=parseG1T(g1t());const d=decodeTexture(p);
  assert.equal(d.width,4);assert.deepEqual([...d.rgba.slice(0,4)],[255,0,0,255]);
  const transparent=g1t({blocks:Buffer.from([0,0,255,255,255,255,255,255])});
  assert.deepEqual([...decodeTexture(parseG1T(transparent)).rgba.slice(0,4)],[0,0,0,0]);
});
test("BC3 alpha and color blocks",()=>{
  const blocks=Buffer.from([64,0,0,0,0,0,0,0,0x00,0xf8,0xe0,0x07,0,0,0,0]);
  assert.deepEqual([...decodeTexture(parseG1T(g1t({format:0x5b,blocks}))).rgba.slice(0,4)],[255,0,0,64]);
});
test("BC4 and BC5 channels",()=>{
  const b=Buffer.from([120,0,0,0,0,0,0,0,200,0,0,0,0,0,0,0]);
  assert.deepEqual([...decodeTexture(parseG1T(g1t({format:0x5c,blocks:b}))).rgba.slice(0,4)],[120,120,120,255]);
  assert.deepEqual([...decodeTexture(parseG1T(g1t({format:0x5d,blocks:b}))).rgba.slice(0,4)],[120,200,0,255]);
});
test("BGRA and RGBA channels",()=>{
  const b=Buffer.alloc(64);b.set([10,20,30,40]);
  assert.deepEqual([...decodeTexture(parseG1T(g1t({format:1,blocks:b}))).rgba.slice(0,4)],[30,20,10,40]);
  assert.deepEqual([...decodeTexture(parseG1T(g1t({format:0,blocks:b}))).rgba.slice(0,4)],[10,20,30,40]);
});
test("G1T skips extra header and exposes unsupported entries",()=>{
  assert.equal(decodeTexture(parseG1T(g1t({extra:12}))).rgba[0],255);
  const p=parseG1T(g1t({system:1,blocks:Buffer.alloc(10)}));assert.equal(p.textures[0].supported,false);
  assert.throws(()=>decodeTexture(p),/whole slices/);
  assert.equal(parseG1T(g1t({format:0xff})).textures[0].supported,false);
});
test("BC7 returns compressed blocks for optional GPU decode",()=>{
  const p=parseG1T(g1t({format:0x5f,blocks:Buffer.alloc(16)}));
  assert.equal(decodeTexture(p).compressed.length,16);
});
// One synthetic 16-byte block per BC6H mode, with the mode prefix forced on
// deterministic pseudo-random bytes. Expected preview bytes come from the
// bcdec v0.985 C reference decoder (unsigned variant) and the same [0,1]
// clamp the viewer applies; no game data is involved.
const bc6hModeBlocks = [
  ["mode 1", "a04ea1feadac2ce2b5d3bd56cb31943b",
   "ff07ffffff07ffffff07ffffff07ffffff08ffffff08ffffff08ffffff08ffffff08ffffff08ffffff08ffffff08ffffff08ffffff08ffffff08ffffff08ffff"],
  ["mode 2", "6109b0f66b432a6588b831f6a8a865c0",
   "ffffffffffffffffffff58fffcff05ff6bff00fffffffffffcff05ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"],
  ["mode 3", "82d049a4e4dde06728772e3893dec612",
   "ff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ffff0004ff"],
  ["mode 4", "66a53d3906db37719514be1c8cc90a1a",
   "00ff22ff00ff22ff00ff22ff00ff23ff00ff20ff00ff22ff00ff22ff00ff22ff00ff1fff00ff1fff00ff1fff00ff22ff00ff20ff00ff1fff00ff1fff00ff20ff"],
  ["mode 5", "ead17e584e1673a7e3e0b33d1392b308",
   "08ff29ff07ff2cff08ff2eff08ff2dff08ff2eff07ff2fff07ff2dff08ff30ff08ff2fff08ff2bff07ff2fff08ff2fff08ff2eff08ff2fff08ff2bff08ff29ff"],
  ["mode 6", "0e23f836ffb0a2ac1c8481741deaf531",
   "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"],
  ["mode 7", "b2623fe394ce63ba03801e3075ca0611",
   "00ff48ff00ff62ff009d58ff009d58ff00ff48ff00ff55ff00ff36ff00bd3aff00ff55ff00ff62ff00ff48ff00ff48ff00ff6fff00ff55ff00ff3dff00ff6fff"],
  ["mode 8", "d66e9a155962dd60b8bea643940c05dd",
   "c400ffffdc00ffffff00ffffac01ffff7900ffffff00ffffdc00ffffdc00ffff7900ffff7800ffffff00ffffdc00ffff7700ffff7900ffff7f02ffffff00ffff"],
  ["mode 9", "3a5626548602d6a9373233c0727b6baf",
   "ff0500ffff0301ffff0500ffff0500ffff0b00ffff0300ffff0201ffff0201ffff0602ffff0101ffff0201ffff0201ffff0b00ffff0b00ffff0301ffff0201ff"],
  ["mode 10", "be91de78e80e6077bd025fdb3825edf8",
   "07ffffff2303ffff1600ffff010002ff2303ffff02ffffff4c00ffff4400ffff2303ffff1032ffff1032ffff000000ff4c00ffff02ffffff4c00ffffa400ffff"],
  ["mode 11", "a36c955ff123aa3b68790d898c39f3b8",
   "ffff00ffffff00ff3fff00ffffff00ff012700ffffff00ff3fff00ffafff00ff034800ffafff00ff3fff00ffffff00ffffff00ff000a00ffafff00ff078200ff"],
  ["mode 12", "47332bf38ebcdaadfc47cf8385cc62df",
   "ffff2effffff10ffffff29ffffff39ffffff10ffffff17ffffff3effffff24ffffff34ffffff24ffffff17ffffff17ffffff47ffffff2effffff10ffffff15ff"],
  ["mode 13", "0bcd554be9fc600f9d700cc3ef06766f",
   "ffff04ffffff05ffffff04ffffff04ffffff05ffffff04ffffff04ffffff05ffffff05ffffff05ffffff04ffffff04ffffff04ffffff04ffffff05ffffff04ff"],
  ["mode 14", "6f760c743b2ed3ea22cc96e6a6a270ab",
   "01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff01ffffff"],
];
test("BC6H decodes every mode",()=>{
  for (const [name, block, expected] of bc6hModeBlocks) {
    const d=decodeTexture(parseG1T(g1t({format:0x5e,blocks:Buffer.from(block,"hex")})));
    assert.equal(d.format,"BC6H");
    assert.equal(Buffer.from(d.rgba).toString("hex"),expected,name);
  }
});
// Packs BC6H fields LSB-first, the bit order of a block.
function bc6hBlock(write) {
  const bytes=Buffer.alloc(16);let pos=0;
  const w=(value,bits)=>{for(let i=0;i<bits;i++,pos++)bytes[pos>>3]|=((value>>i)&1)<<(pos&7);};
  write(w);assert.equal(pos,128);return bytes;
}
test("BC6H interpolates a known mode-11 block",()=>{
  // Mode 11 (prefix 00011) stores both endpoints explicitly: rw=462 -> 128,
  // gw=0 -> 0 and bw=900 -> 255 after the preview clamp, with every index
  // zero. The expected values are the spec's unquantize/interpolate/finish
  // arithmetic (block c3390008070000000000000000000000), cross-checked
  // against the bcdec C reference.
  const block=bc6hBlock(w=>{
    w(0b00011,5);
    w(462,10);w(0,10);w(900,10);w(0,10);w(0,10);w(0,10);
    w(0,3); // the fix-up texel stores one index bit less
    for(let i=1;i<16;i++)w(0,4);
  });
  const d=decodeTexture(parseG1T(g1t({format:0x5e,blocks:block})));
  for(let i=0;i<16;i++)assert.deepEqual([...d.rgba.slice(i*4,i*4+4)],[128,0,255,255]);
});
test("BC6H reserved modes decode as black",()=>{
  const d=decodeTexture(parseG1T(g1t({format:0x5e,blocks:Buffer.alloc(16,0xff)})));
  for(let i=0;i<16;i++)assert.deepEqual([...d.rgba.slice(i*4,i*4+4)],[0,0,0,255]);
});
test("G1T rejects truncated BC6H data",()=>{
  const t=parseG1T(g1t({format:0x5e,blocks:Buffer.alloc(15)})).textures[0];
  assert.equal(t.supported,false);
  assert.match(t.reason,/truncated/);
});

test("BC6H reserved prefixes produce opaque black regardless of payload",()=>{
  for(const prefix of [0x13,0x17,0x1b,0x1f]) {
    const block=Buffer.alloc(16,0xa5);block[0]=(block[0]&0xe0)|prefix;
    const rgba=decodeTexture(parseG1T(g1t({format:0x5e,blocks:block}))).rgba;
    for(let i=0;i<rgba.length;i+=4)assert.deepEqual([...rgba.slice(i,i+4)],[0,0,0,255]);
  }
});

test("BC6H rejects every short block length and clips partial edge blocks",()=>{
  for(let n=0;n<16;n++) {
    const p=parseG1T(g1t({format:0x5e,blocks:Buffer.alloc(n)}));
    assert.equal(p.textures[0].supported,false,`length ${n}`);
    assert.throws(()=>decodeTexture(p),/truncated/);
  }
  const block=Buffer.from("c3390008070000000000000000000000","hex");
  const d=decodeTexture(parseG1T(g1t({format:0x5e,widthExp:0,heightExp:1,blocks:block})));
  assert.equal(d.rgba.length,8);
  assert.deepEqual([...d.rgba],[128,0,255,255,128,0,255,255]);
});
test("G1T sums BC6H mip chains and slices",()=>{
  // 4x4 + 2x2 + 1x1 levels are one block each: 48 bytes per slice.
  const p=parseG1T(g1t({format:0x5e,system:2,mips:3,blocks:Buffer.alloc(2*48)}));
  assert.equal(p.textures[0].formatName,"BC6H");
  assert.equal(p.textures[0].slices,2);
  assert.equal(decodeTexture(p).slices,2);
  const known=Buffer.from("c3390008070000000000000000000000","hex");
  const r=parseG1T(g1t({format:0x5e,system:2,mips:3,blocks:Buffer.concat([known,Buffer.alloc(2*48-16)])}));
  assert.equal(r.textures[0].slices,2);
  assert.deepEqual([...decodeTexture(r).rgba.slice(0,4)],[128,0,255,255]);
  const q=parseG1T(g1t({format:0x5e,system:2,mips:3,blocks:Buffer.alloc(48+8)}));
  assert.equal(q.textures[0].supported,false);
  assert.match(q.textures[0].reason,/whole slices/);
  const cube=parseG1T(g1t({format:0x5e,system:1,blocks:Buffer.alloc(6*16)}));
  assert.equal(cube.textures[0].slices,6);
  assert.equal(decodeTexture(cube).slices,6);
});
test("G1T decodes non-planar slices for supported formats",()=>{
  // Two 4x4 BGRA8 slices: slice 0 is decoded by default, the count is kept.
  const b=Buffer.alloc(2*64);
  b.set([10,20,30,40]); b.set([50,60,70,80],64);
  const p=parseG1T(g1t({format:1,system:2,blocks:b}));
  assert.equal(p.textures[0].slices,2);
  const d=decodeTexture(p);
  assert.equal(d.slices,2);assert.deepEqual([...d.rgba.slice(0,4)],[30,20,10,40]);
  // BC1: three slices of one block; the first block is red.
  const c=Buffer.alloc(3*8);c.set([0x00,0xf8,0xe0,0x07]);
  c.set([0x1f,0x00],8);
  const q=parseG1T(g1t({format:0x59,system:3,blocks:c}));
  assert.equal(q.textures[0].slices,3);
  assert.deepEqual([...decodeTexture(q).rgba.slice(0,4)],[255,0,0,255]);
});
test("G1T decodes non-planar BC3, BC4 and BC5 slices",()=>{
  const bc3=Buffer.alloc(2*16);bc3.set([64,0,0,0,0,0,0,0,0x00,0xf8,0xe0,0x07]);
  assert.deepEqual([...decodeTexture(parseG1T(g1t({format:0x5b,system:2,blocks:bc3}))).rgba.slice(0,4)],[255,0,0,64]);
  const bc4=Buffer.alloc(2*8);bc4.set([120]);
  assert.deepEqual([...decodeTexture(parseG1T(g1t({format:0x5c,system:2,blocks:bc4}))).rgba.slice(0,4)],[120,120,120,255]);
  const bc5=Buffer.alloc(2*16);bc5.set([120]);bc5.set([200],8);
  assert.deepEqual([...decodeTexture(parseG1T(g1t({format:0x5d,system:2,blocks:bc5}))).rgba.slice(0,4)],[120,200,0,255]);
});
test("G1T treats cube faces as slices",()=>{
  const p=parseG1T(g1t({format:0x08,system:1,blocks:Buffer.alloc(6*16)}));
  assert.equal(p.textures[0].slices,6);
  assert.equal(decodeTexture(p).slices,6);
});
test("G1T decodes the selected face/slice",()=>{
  // Two 4x4 BGRA8 layers with one mip each.
  const b=Buffer.alloc(2*64);
  b.set([10,20,30,40]); b.set([50,60,70,80],64);
  const p=parseG1T(g1t({format:1,system:2,blocks:b}));
  const t=p.textures[0];
  assert.equal(t.slices,2);
  assert.equal(t.sliceBytes,64);
  assert.equal(t.dataEnd-t.data,t.slices*t.sliceBytes);
  assert.deepEqual([...decodeTexture(p,0,0).rgba.slice(0,4)],[30,20,10,40]);
  assert.deepEqual([...decodeTexture(p,0,1).rgba.slice(0,4)],[70,60,50,80]);
  assert.equal(decodeTexture(p,0,1).slice,1);
  // Six cube faces with mip chains stored mip-major.
  const known=Buffer.from("c3390008070000000000000000000000","hex");
  const faces=Buffer.alloc(6*48);
  known.copy(faces,4*16);
  const cube=parseG1T(g1t({format:0x5e,system:1,mips:3,blocks:faces}));
  assert.equal(cube.textures[0].slices,6);
  assert.deepEqual([...decodeTexture(cube,0,3).rgba.slice(0,4)],[0,0,0,255]);
  assert.deepEqual([...decodeTexture(cube,0,4).rgba.slice(0,4)],[128,0,255,255]);
  // BC7 blocks are returned for the selected slice only.
  const bc7=Buffer.alloc(2*16);bc7[16]=0xab;
  const d=decodeTexture(parseG1T(g1t({format:0x5f,system:3,blocks:bc7})),0,1);
  assert.equal(d.compressed.length,16);assert.equal(d.compressed[0],0xab);
});
test("G1T rejects out-of-range and invalid face/slice indices",()=>{
  const p=parseG1T(g1t({format:1,system:2,blocks:Buffer.alloc(2*64)}));
  assert.throws(()=>decodeTexture(p,0,2),/out of range/);
  assert.throws(()=>decodeTexture(p,0,99),/out of range/);
  for(const slice of [-1,1.5,NaN,"1",null])assert.throws(()=>decodeTexture(p,0,slice),/non-negative integer/);
  // A single-face texture only has slice 0.
  assert.throws(()=>decodeTexture(parseG1T(g1t()),0,1),/out of range/);
  // Whole-slice validation failures never reach a decode: the documented
  // reason is reported instead of a crash.
  const short=parseG1T(g1t({format:1,system:2,blocks:Buffer.alloc(8)}));
  assert.equal(short.textures[0].slices,0);
  assert.match(short.textures[0].reason,/truncated/i);
  assert.throws(()=>decodeTexture(short),/truncated/i);
});
test("G1T derives whole non-planar slices across mip chains",()=>{
  // 4x4 + 2x2 + 1x1 BGRA8 levels are 64 + 16 + 4 bytes per slice.
  const p=parseG1T(g1t({format:1,system:2,mips:3,blocks:Buffer.alloc(2*84)}));
  assert.equal(p.textures[0].slices,2);
  const q=parseG1T(g1t({format:1,system:2,mips:3,blocks:Buffer.alloc(84+8)}));
  assert.equal(q.textures[0].supported,false);
  assert.match(q.textures[0].reason,/whole slices/);
});
test("G1T exposes non-planar BC7 blocks for optional GPU decode",()=>{
  const p=parseG1T(g1t({format:0x5f,system:3,blocks:Buffer.alloc(2*16)}));
  assert.equal(p.textures[0].slices,2);
  const d=decodeTexture(p);
  assert.equal(d.slices,2);assert.equal(d.compressed.length,16);
});
test("G1T decodes 0x03 as layered RGBA16F",()=>{
  const b=Buffer.alloc(2*4*4*8);
  // First texel: (0.5, 0.25, 1, 1), second: (2, -1, 0, 0), both clamp on decode.
  for(const [at,values] of [[0,[0x3800,0x3400,0x3c00,0x3c00]],[8,[0x4000,0xbc00,0,0]],[16*8,[0x3c00,0,0,0]]])
    values.forEach((x,k)=>b.writeUInt16LE(x,at+k*2));
  const p=parseG1T(g1t({format:3,system:2,extra:12,blocks:b}));
  assert.equal(p.textures[0].formatName,"RGBA16F");
  assert.equal(p.textures[0].slices,2);
  const d=decodeTexture(p);
  assert.deepEqual([...d.rgba.slice(0,8)],[128,64,255,255,255,0,0,0]);
  assert.equal(d.rgba.length,64);
  const q=parseG1T(g1t({format:3,system:2,extra:12,blocks:Buffer.alloc(4*4*8+8)}));
  assert.equal(q.textures[0].supported,false);
  assert.match(q.textures[0].reason,/whole slices/);
});
test("G1T decodes 0x02 as R32F with clamping",()=>{
  const b=Buffer.alloc(16*4);
  [0,0.5,1,1.5,-1,NaN].forEach((x,i)=>b.writeFloatLE(x,i*4));
  const d=decodeTexture(parseG1T(g1t({format:2,blocks:b})));
  assert.equal(d.format,"R32F");
  assert.deepEqual([...d.rgba.slice(0,20)],[0,0,0,255,128,128,128,255,255,255,255,255,255,255,255,255,0,0,0,255]);
  assert.deepEqual([...d.rgba.slice(20,24)],[0,0,0,255]);
});
test("G1T decodes 0x04 as RGBA32F with per-lane clamping",()=>{
  const b=Buffer.alloc(16*16);
  [[0.5,0.25,1,1],[2,-1,0,0.5]].forEach((lanes,i)=>lanes.forEach((x,k)=>b.writeFloatLE(x,i*16+k*4)));
  const d=decodeTexture(parseG1T(g1t({format:4,blocks:b})));
  assert.equal(d.format,"RGBA32F");
  assert.deepEqual([...d.rgba.slice(0,8)],[128,64,255,255,255,0,0,128]);
});
test("G1T decodes 0x73 as two 8-bit channels",()=>{
  const b=Buffer.alloc(16*2);b.set([10,20,30,40],0);b.set([0,255],4);
  const d=decodeTexture(parseG1T(g1t({format:0x73,blocks:b})));
  assert.equal(d.format,"RG8");
  assert.deepEqual([...d.rgba.slice(0,8)],[10,20,0,255,30,40,0,255]);
  assert.deepEqual([...d.rgba.slice(8,12)],[0,255,0,255]);
});
test("G1T sums mip chains for 0x02, 0x04 and 0x73 slices and rejects truncated data",()=>{
  // 4x4 + 2x2 per slice: R32F 64+16, RGBA32F 256+64, RG8 32+8 bytes.
  for(const [format,sliceBytes] of [[2,80],[4,320],[0x73,40]]) {
    const p=parseG1T(g1t({format,system:2,mips:2,blocks:Buffer.alloc(2*sliceBytes)}));
    assert.equal(p.textures[0].slices,2);
    assert.equal(decodeTexture(p).slices,2);
    const q=parseG1T(g1t({format,system:2,mips:2,blocks:Buffer.alloc(sliceBytes+8)}));
    assert.equal(q.textures[0].supported,false);
    assert.match(q.textures[0].reason,/whole slices/);
  }
  for(const [format,texelBytes] of [[2,4],[4,16],[0x73,2]]) {
    const t=parseG1T(g1t({format,blocks:Buffer.alloc(16*texelBytes-1)})).textures[0];
    assert.equal(t.supported,false);
    assert.match(t.reason,/truncated/);
  }
});
test("G1T rejects bad bounds, dimensions and offsets",()=>{
  for(const b of [Buffer.alloc(0),Buffer.from("bad")])assert.throws(()=>parseG1T(b));
  const a=g1t();a.writeUInt32LE(0xffffffff,32);assert.throws(()=>parseG1T(a));
  const b=g1t();b.writeUInt32LE(b.length+1,8);assert.throws(()=>parseG1T(b));
  assert.throws(()=>parseG1T(g1t({widthExp:15,heightExp:15})));
  assert.equal(parseG1T(g1t({blocks:Buffer.alloc(2)})).textures[0].supported,false);
});
test("G1M reads positions, normals, UVs and triangle indices",()=>{
  const m=parseG1M(g1m());assert.equal(m.submeshes.length,1);
  const s=m.submeshes[0];assert.equal(s.positions.length,12);assert.equal(s.hasUV,true);
  assert.deepEqual([...s.indices],[0,1,2,0,2,3]);
  assert.deepEqual([...s.positions.slice(3,6)],[1,0,0]);assert.equal(s.normals[2],1);
  assert.deepEqual([...s.uvs.slice(4,6)],[1,1]);
});
test("G1M exposes the tangent frame and second UV when the layout carries them",()=>{
  const s=parseG1M(g1m({tangentOffset:32,uv1Offset:48})).submeshes[0];
  assert.equal(s.hasTangent,true);assert.equal(s.hasUV1,true);
  assert.deepEqual([...s.tangents.slice(0,4)],[1,0,0,1]);
  assert.deepEqual([...s.tangents.slice(12,16)],[0,-1,0,-1]);
  assert.deepEqual([...s.uvs1.slice(0,2)],[0.25,0.75]);
  assert.deepEqual([...s.uvs.slice(0,2)],[0,0],"UV layer 0 is unchanged");
  // Absent streams stay null and are flagged false.
  const plain=parseG1M(g1m()).submeshes[0];
  assert.equal(plain.hasTangent,false);assert.equal(plain.hasUV1,false);
  assert.equal(plain.tangents,null);assert.equal(plain.uvs1,null);
});
test("G1M preview estimate charges the retained tangent frame and second UV",()=>{
  const plain=parseG1M(g1m()), streams=parseG1M(g1m({tangentOffset:32,uv1Offset:48}));
  const vc=plain.submeshes[0].positions.length/3;
  // Before: positions 3f + normals 3f + UV 2f per vertex, plus 6 u32 indices.
  assert.equal(estimateG1MPreviewBytes(plain),vc*(3+3+2)*4+6*4);
  // After: the tangent frame (4f) and second UV (2f) are retained arrays too.
  assert.equal(estimateG1MPreviewBytes(streams),vc*(3+3+2+4+2)*4+6*4);
  assert.equal(estimateG1MPreviewBytes(streams)-estimateG1MPreviewBytes(plain),vc*(4+2)*4);
});
test("G1M handles absolute and relative vertex indexing",()=>{
  const a=parseG1M(g1m({start:4,indices:[4,5,6,4,6,7]}));
  const b=parseG1M(g1m({start:4,indices:[0,1,2,0,2,3]}));
  assert.deepEqual([...a.submeshes[0].indices],[...b.submeshes[0].indices]);
});
test("G1M converts triangle strips",()=>{
  const m=parseG1M(g1m({primitive:4,indices:[0,1,2,3]}));
  assert.deepEqual([...m.submeshes[0].indices],[0,1,2,2,1,3]);
});
test("G1M splits strips at D3D cut markers and resets the winding parity",()=>{
  // 0xFFFF is the 16-bit strip-cut marker, not a vertex: [0,1,2, cut, 1,2,3]
  // is two strips. Without the cut the second triangle would be odd (swap).
  const cut=parseG1M(g1m({primitive:4,indices:[0,1,2,0xFFFF,1,2,3]})).submeshes[0];
  assert.deepEqual([...cut.indices],[0,1,2,1,2,3]);
  assert.deepEqual([...cut.leading],[0,0],"the first triangle after a cut is even again");
  // A strip ending in a cut (or only cuts) keeps whatever real triangles it had.
  const trailing=parseG1M(g1m({primitive:4,indices:[0,1,2,3,0xFFFF]})).submeshes[0];
  assert.deepEqual([...trailing.indices],[0,1,2,2,1,3]);
  // The cut marker no longer poisons the vertex-range check: without the fix
  // max would be 0xFFFF and the submesh would be dropped as out of range.
  assert.equal(cut.indices.length,6);
  // 32-bit strips cut at 0xFFFFFFFF as well.
  const wide=parseG1M(g1m({primitive:4,indexBits:32,indices:[0,1,2,0xFFFFFFFF,1,2,3]})).submeshes[0];
  assert.deepEqual([...wide.indices],[0,1,2,1,2,3]);
  // 8-bit buffers have no D3D cut convention, so 255 stays a vertex: it
  // poisons the range check and the only submesh is dropped, which parseG1M
  // reports as having no geometry. Were 255 treated as a cut, [0,1,2,3]
  // would expand to two triangles and the parse would succeed.
  assert.throws(()=>parseG1M(g1m({primitive:4,indexBits:8,indices:[0,1,2,3,255]})),/No supported static geometry/);
});
test("G1M keeps the D3D leading-vertex position for strips",()=>{
  // The oldest vertex leads each strip triangle: position 0 on even ones and
  // position 1 on odd ones (the GL winding order swaps the first two).
  const strip=parseG1M(g1m({primitive:4,indices:[0,1,2,3]})).submeshes[0];
  assert.deepEqual([...strip.leading],[0,1]);
  const list=parseG1M(g1m({indices:[0,1,2]})).submeshes[0];
  assert.equal(list.leading,null,"lists need no per-triangle leading record");
});

test("G1M supports half4 positions and rejects cross-stride attributes",()=>{
  const half=parseG1M(g1m({positionType:11,stride:8,normalOffset:8,uvOffset:8})).submeshes[0];
  assert.deepEqual([...half.positions.slice(3,6)],[1,0,0]);assert.equal(half.hasUV,false);
  assert.deepEqual([...half.normals.slice(0,3)],[0,0,1]);
  const crossed=parseG1M(g1m({normalOffset:28,uvOffset:28})).submeshes[0];
  assert.equal(crossed.hasUV,false);assert.deepEqual([...crossed.normals.slice(0,3)],[0,0,1]);
  assert.throws(()=>parseG1M(g1m({positionType:1})),/No supported/);
});

test("G1M uses local indices when both index ranges overlap",()=>{
  const m=parseG1M(g1m({start:1,indices:[1,2,3]})).submeshes[0];
  assert.deepEqual([...m.indices],[1,2,3]);
});

test("G1T accepts the alternate PC platform marker",()=>{
  assert.equal(parseG1T(g1t({platform:16})).textures[0].supported,true);
});
test("G1T accepts the 0500 and 4600 container versions",()=>{
  for(const version of ["0500","4600"]) {
    const file=g1t({version});
    const parsed=parseG1T(file);
    assert.equal(parsed.version,version);
    assert.deepEqual([...decodeTexture(parsed).rgba.slice(0,4)],[255,0,0,255]);
    // 4600 entries use the same optional extra header as 0600 files.
    if(version==="4600") assert.equal(parseG1T(g1t({version,extra:12})).textures[0].supported,true);
    // A truncated payload is reported per texture and a truncated container throws.
    const short=parseG1T(g1t({version,blocks:Buffer.alloc(2)}));
    assert.equal(short.textures[0].supported,false);
    assert.match(short.textures[0].reason,/truncated/);
    const cut=Buffer.from(file.subarray(0,40));cut.writeUInt32LE(40,8);
    assert.throws(()=>parseG1T(cut),/Truncated or invalid .*binary range/);
  }
  assert.throws(()=>parseG1T(g1t({version:"0700"})),/Unsupported G1T version 0700/);
});
test("G1M rejects corrupt containers and out-of-range indices",()=>{
  const a=g1m();a.writeUInt32LE(a.length+1,8);assert.throws(()=>parseG1M(a));
  const b=g1m();b.writeUInt32LE(0xffffffff,24+48+4);assert.throws(()=>parseG1M(b));
  assert.throws(()=>parseG1M(g1m({indices:[0,1,99]})),/No supported/);
  assert.throws(()=>parseG1M(g1m({positionType:0xff})),/No supported/);
  assert.throws(()=>parseG1M(g1m().subarray(0,100)));
});
test("normal generation and original synthetic examples",()=>{
  const n=computeNormals(Float32Array.from([0,0,0,1,0,0,0,1,0]),Uint32Array.from([0,1,2]));
  assert.deepEqual([...n],[0,0,1,0,0,1,0,0,1]);
  assert.ok(demoModel().submeshes.length>1);assert.equal(demoTexture().image.rgba.length,256*256*4);
});


test("multi-entry G1T preserves indices and decodes each supported entry",()=>{
  const red=Buffer.from(Array(16).fill([255,0,0,255]).flat());
  const blue=Buffer.from(Array(16).fill([0,0,255,255]).flat());
  const parsed=parseG1T(g1tCollection(g1t({format:0,blocks:red}),g1t({format:254}),g1t({format:0,blocks:blue})));
  assert.deepEqual(parsed.textures.map(t=>t.supported),[true,false,true]);
  assert.deepEqual([...decodeTexture(parsed,0).rgba.slice(0,4)],[255,0,0,255]);
  assert.throws(()=>decodeTexture(parsed,1),/Unsupported format/);
  assert.deepEqual([...decodeTexture(parsed,2).rgba.slice(0,4)],[0,0,255,255]);
});

test("G1M parses nested palettes and material texture stages",()=>{
  const m=parseG1M(g1m({skeleton:3,mapping:[2,0,1],palettes:[[0],[2,1]],paletteIndex:1,materialIndex:5,
    blend:true,jointValue:3,sockets:1,materials:[[4,7],[],[9]]}));
  assert.equal(m.skeleton.joints.length,3);
  assert.deepEqual([...m.skeleton.mapping],[2,0,1]);
  assert.deepEqual(m.palettes.map(p=>p.map(e=>e.joint)),[[0],[2,1]]);
  assert.equal(m.submeshes[0].paletteIndex,1);
  assert.equal(m.submeshes[0].material,5);
  assert.deepEqual([...m.submeshes[0].skin.joints.slice(0,4)],[3,3,3,3]);
  assert.equal(m.materialCount,3);
  assert.deepEqual(m.materials.map(x=>x.textures.length),[2,0,1]);
  assert.deepEqual(m.textureStages.map(x=>[x.material,x.index]),[[0,4],[0,7],[2,9]]);
  assert.deepEqual(m.warnings,[]);
});
test("G1M reads blend weights and verified blend indices",()=>{
  const m=parseG1M(g1m({blend:true,skeleton:2,palettes:[[0,1]]}));
  const skin=m.submeshes[0].skin;
  assert.deepEqual([...skin.weights.slice(0,4)],[1,0,0,0]);
  assert.deepEqual([...skin.joints.slice(0,4)],[0,0,0,0]);
});
test("G1M pairs only the first blend layer and disables unsupported additional layers",()=>{
  const first=parseG1M(g1m({blend:true,skeleton:2,palettes:[[0,1]],jointValue:3}));
  assert.deepEqual([...first.submeshes[0].skin.joints.slice(0,4)],[3,3,3,3]);
  assert.deepEqual(first.warnings,[]);
  for(const options of [{jointLayer:1}]) {
    const m=parseG1M(g1m({blend:true,skeleton:2,palettes:[[0,1]],...options}));
    assert.equal(m.submeshes[0].skin,null);
    assert.ok(m.warnings.some(w=>/additional blend layers/.test(w)));
  }
});
test("G1M merges two blend layers into the four strongest normalized influences",()=>{
  const m=parseG1M(g1m({blend:true,skeleton:2,palettes:[[0,1]],jointValue:3,extraBlend:true}));
  const skin=m.submeshes[0].skin;
  assert.ok(skin,"two blend layers keep skinning enabled");
  assert.deepEqual([...skin.weights.slice(0,4)],[0.5,0.5,0,0]);
  assert.deepEqual([...skin.joints.slice(0,4)],[3,3,3,3]);
  assert.ok(!m.warnings.some(w=>/additional blend layers/.test(w)));
});
test("G1M rejects non-contiguous blend layers instead of pairing them",()=>{
  for(const options of [{extraBlend:true,extraWeightLayer:2},{extraBlend:true,extraJointLayer:2}]) {
    const m=parseG1M(g1m({blend:true,skeleton:2,palettes:[[0,1]],...options}));
    assert.equal(m.submeshes[0].skin,null);
    assert.ok(m.warnings.some(w=>/additional blend layers/.test(w)));
  }
});
test("G1M accepts float3 blend weights and rejects half-float weights",()=>{
  const three=parseG1M(g1m({blend:true,skeleton:2,palettes:[[0,1]],weightType:2}));
  assert.ok(three.submeshes[0].skin);
  assert.deepEqual([...three.submeshes[0].skin.weights.slice(0,4)],[1,0,0,0]);
  const half=parseG1M(g1m({blend:true,skeleton:2,palettes:[[0,1]],weightType:11}));
  assert.equal(half.submeshes[0].skin,null);
  assert.ok(half.warnings.some(w=>/incomplete or unsupported blend layout/.test(w)));
});
test("G1M rejects invalid composed skeleton bind transforms without losing geometry",()=>{
  for(const jointOverrides of [
    {0:{scale:[0,1,1]}},
    {0:{translation:[NaN,0,0]}},
    {0:{rotation:[0,0,0,0]}},
    {0:{rotation:[0.5,0.5,0,0]}},
    {0:{scale:[1e30,1,1]},1:{scale:[1e30,1,1]}},
    {0:{parent:1},1:{parent:0}},
    {0:{parent:9}}
  ]) {
    const m=parseG1M(g1m({blend:true,skeleton:2,palettes:[[0,1]],jointOverrides}));
    assert.equal(m.submeshes.length,1);
    assert.equal(m.skeleton,null);
    assert.equal(m.submeshes[0].skin,null);
    assert.ok(m.warnings.some(w=>/G1MS:.*skinning is disabled/.test(w)));
  }
});
test("G1M checks invalid layouts before allocating skin buffers",()=>{
  const file=g1m({blend:true});
  const geometry=file.indexOf("GM1G"),section=geometry+48;
  let sub=section;
  while(file.readUInt32LE(sub)!==0x10008)sub+=file.readUInt32LE(sub+4);
  file.writeUInt32LE(1_500_000,sub+12+11*4);
  const originalFloat=globalThis.Float32Array,originalByte=globalThis.Uint8Array;
  let large=0;
  const guarded=type=>new Proxy(type,{construct(target,args) {
    if(typeof args[0]==="number" && args[0]>1_000) {large++;throw new Error("Premature allocation");}
    return Reflect.construct(target,args);
  }});
  try {
    globalThis.Float32Array=guarded(originalFloat);globalThis.Uint8Array=guarded(originalByte);
    assert.throws(()=>parseG1M(file),/No supported static geometry/);
    assert.equal(large,0);
  } finally {globalThis.Float32Array=originalFloat;globalThis.Uint8Array=originalByte;}
});
test("G1M checks the cumulative preview budget before allocating the next skin",()=>{
  const file=g1m({blend:true}),geometry=file.indexOf("GM1G"),count=1_000_001;
  const sections=[];let at=geometry+48;
  while(at<file.length) {
    const id=file.readUInt32LE(at),size=file.readUInt32LE(at+4);
    let part=Buffer.from(file.subarray(at,at+size));
    if(id===0x10004) {
      part=Buffer.alloc(28+count*16);
      part.writeUInt32LE(id,0);part.writeUInt32LE(part.length,4);
      part.writeUInt32LE(1,8);part.writeUInt32LE(16,16);part.writeUInt32LE(count,20);
      part.writeFloatLE(NaN,28);
    } else if(id===0x10005) {
      // Share the compact buffer between both references and place weights at offset zero.
      part.writeUInt32LE(0,20);part.writeUInt16LE(0,54);
    } else if(id===0x10008) {
      const record=part.subarray(12,68);
      part=Buffer.concat([part.subarray(0,12),record,record]);
      part.writeUInt32LE(part.length,4);part.writeUInt32LE(2,8);
      for(const p of [12,68]) {part.writeUInt32LE(0,p+10*4);part.writeUInt32LE(count,p+11*4);}
    }
    sections.push(part);at+=size;
  }
  const input=Buffer.concat([file.subarray(0,geometry+48),...sections]);
  input.writeUInt32LE(input.length,8);input.writeUInt32LE(input.length-geometry,geometry+8);
  const originalFloat=globalThis.Float32Array;let allocations=0;
  try {
    globalThis.Float32Array=new Proxy(originalFloat,{construct(target,args) {
      if(args[0]===count*4 && ++allocations>1)throw new Error("Skin allocation exceeded budget");
      return Reflect.construct(target,args);
    }});
    assert.throws(()=>parseG1M(input),/Preview vertex count/);
    assert.equal(allocations,1);
  } finally {globalThis.Float32Array=originalFloat;}
});
test("G1M rejects unverified blend indices and uses the selected palette",()=>{
  for(const options of [
    {jointValue:1,palettes:[[0,1]]},
    {jointValue:3,palettes:[[0],[0,1]],paletteIndex:0},
    {jointValue:0,palettes:[[0x80000001]]},
    {jointValue:0,palettes:[[7]]},
    {jointValue:0,palettes:[[0]],paletteIndex:8}
  ]) {
    const m=parseG1M(g1m({blend:true,skeleton:2,...options}));
    assert.equal(m.submeshes[0].skin,null);
    assert.ok(m.warnings.some(w=>/blend indices/.test(w)));
  }
});
test("G1M without skinning data exposes no skeleton",()=>{
  const m=parseG1M(g1m());
  assert.equal(m.skeleton,null);assert.equal(m.palettes,null);assert.equal(m.submeshes[0].skin,null);
});

test("KTID parses 8-byte bind records",()=>{
  const bytes=Buffer.alloc(16);
  bytes.writeUInt32LE(0,0);bytes.writeUInt32LE(0xdeadbeef,4);
  bytes.writeUInt32LE(3,8);bytes.writeUInt32LE(0x12345678,12);
  const k=parseKTID(bytes);
  assert.equal(k.kind,"ktid");
  assert.deepEqual(k.records,[{slot:0,object:0xdeadbeef},{slot:3,object:0x12345678}]);
  assert.equal(k.view.byteLength,16);
});
test("KTID rejects a size that is not a multiple of 8",()=>{
  assert.throws(()=>parseKTID(Buffer.alloc(12)),/multiple of 8/);
  assert.throws(()=>parseKTID(Buffer.alloc(1)),/multiple of 8/);
});
test("KTID caps the record count",()=>{
  assert.equal(parseKTID(Buffer.alloc(65536*8)).records.length,65536);
  assert.throws(()=>parseKTID(Buffer.alloc(65537*8)),/limit/);
});
test("KTID accepts an empty bind table",()=>{
  const k=parseKTID(Buffer.alloc(0));
  assert.equal(k.kind,"ktid");
  assert.deepEqual(k.records,[]);
});

// kidsobjdb records: tag, 4-byte version, u32 record size, per-kind fields,
// u32 property count, 12-byte descriptors and opaque values. Records are
// padded to a 4-byte boundary but the declared size excludes the padding.
function kidsobjdbRecord(kind,{version="0100",object=0x11111111,typeInfo=0x22222222,parent=0x33333333,props=[],values=Buffer.alloc(0)}={}){
  const head=kind==="IDOK"?24:28,size=head+props.length*12+values.length;
  const record=Buffer.alloc(size);
  record.write(kind,0,"ascii");record.write(version,4,"ascii");record.writeUInt32LE(size,8);
  record.writeUInt32LE(object,12);record.writeUInt32LE(typeInfo,16);
  let at=20;
  if(kind==="RDOK"){record.writeUInt32LE(parent,20);at=24;}
  record.writeUInt32LE(props.length,at);at+=4;
  for(const p of props){record.writeUInt32LE(p.type,at);record.writeUInt32LE(p.count,at+4);record.writeUInt32LE(p.name,at+8);at+=12;}
  values.copy(record,at);
  return record;
}
function kidsobjdb(...records){
  return Buffer.concat(records.flatMap(r=>[r,Buffer.alloc((4-r.length%4)%4)]));
}
test("kidsobjdb parses an IDOK and RDOK sequence",()=>{
  const floats=Buffer.alloc(8);floats.writeFloatLE(1.5,0);floats.writeFloatLE(2.5,4);
  const word=Buffer.alloc(4);word.writeUInt32LE(0xDEADBEEF);
  const bytes=kidsobjdb(
    kidsobjdbRecord("IDOK",{props:[{type:5,count:1,name:0xaaaa},{type:8,count:2,name:0xbbbb}],
      values:Buffer.concat([word,floats])}),
    kidsobjdbRecord("RDOK",{object:0x44444444,parent:0x11111111,props:[{type:4,count:3,name:0xcccc}],values:Buffer.alloc(12)})
  );
  const db=parseKidsobjdb(bytes);
  assert.equal(db.kind,"kidsobjdb");assert.equal(db.records.length,2);
  const [idok,rdok]=db.records;
  assert.equal(idok.kind,"IDOK");assert.equal(idok.version,"0100");
  assert.equal(idok.object,0x11111111);assert.equal(idok.typeInfo,0x22222222);assert.equal(idok.parent,null);
  assert.deepEqual(idok.properties.map(p=>[p.type,p.count,p.name,p.kind]),[[5,1,0xaaaa,"UInt32"],[8,2,0xbbbb,"Float32"]]);
  assert.deepEqual(idok.properties[0].decoded,[0xDEADBEEF]);
  assert.deepEqual(idok.properties[1].decoded,[1.5,2.5]);
  assert.equal(idok.values.length,12);assert.equal(idok.values.layout,"TYPED");
  assert.equal(idok.values.hex,"ef be ad de 00 00 c0 3f 00 00 20 40");assert.equal(idok.values.truncated,false);
  assert.equal(rdok.kind,"RDOK");assert.equal(rdok.object,0x44444444);assert.equal(rdok.parent,0x11111111);
  assert.equal(rdok.parentFile,0x22222222);assert.equal(rdok.typeInfo,null);
  assert.equal(rdok.values.length,12);
});
test("kidsobjdb rejects unknown record tags",()=>{
  assert.throws(()=>parseKidsobjdb(Buffer.from("XXXX0000")),/Unknown kidsobjdb record tag/);
});
test("kidsobjdb rejects truncated records",()=>{
  const full=kidsobjdbRecord("IDOK",{props:[{type:5,count:1,name:1}],values:Buffer.alloc(4)});
  assert.throws(()=>parseKidsobjdb(full.subarray(0,full.length-4)),/Truncated or invalid .*binary range/);
  assert.throws(()=>parseKidsobjdb(full.subarray(0,10)),/Truncated or invalid .*binary range/);
});
test("kidsobjdb rejects a record size beyond the payload",()=>{
  const record=kidsobjdbRecord("IDOK");
  record.writeUInt32LE(record.length+8,8);
  assert.throws(()=>parseKidsobjdb(record),/Truncated or invalid .*binary range/);
  const short=kidsobjdbRecord("IDOK");short.writeUInt32LE(20,8);
  assert.throws(()=>parseKidsobjdb(short),/Invalid kidsobjdb record size/);
});
test("kidsobjdb caps the record count",()=>{
  const record=kidsobjdbRecord("IDOK");
  assert.equal(parseKidsobjdb(Buffer.concat(Array(4096).fill(record))).records.length,4096);
  assert.throws(()=>parseKidsobjdb(Buffer.concat(Array(4097).fill(record))),/limit/);
});
test("kidsobjdb caps the property count",()=>{
  const record=Buffer.alloc(24);
  record.write("IDOK",0,"ascii");record.writeUInt32LE(24,8);record.writeUInt32LE(4097,20);
  assert.throws(()=>parseKidsobjdb(record),/limit/);
});
test("kidsobjdb bounds the value hex prefix",()=>{
  const values=parseKidsobjdb(kidsobjdbRecord("IDOK",{props:[{type:1,count:80,name:1}],values:Buffer.alloc(80,0xab)})).records[0].values;
  assert.equal(values.length,80);assert.equal(values.truncated,true);
  assert.equal(values.hex.split(" ").length,64);
});
test("kidsobjdb accepts an empty file",()=>{
  const db=parseKidsobjdb(Buffer.alloc(0));
  assert.equal(db.kind,"kidsobjdb");
  assert.deepEqual(db.records,[]);
});

// oid object tables: 16-byte header {u32 max index, u32 0, u32 0x0696ca22,
// u32 0} followed by 12-byte {u32 index, u32 object hash, u32 0} entries.
function oid(entries=[],{maxIndex}={}){
  const bytes=Buffer.alloc(16+entries.length*12);
  bytes.writeUInt32LE(maxIndex ?? (entries.length?Math.max(...entries.map(e=>e.index)):0),0);
  bytes.writeUInt32LE(0x0696CA22,8);
  entries.forEach((e,i)=>{bytes.writeUInt32LE(e.index,16+i*12);bytes.writeUInt32LE(e.object,20+i*12);});
  return bytes;
}
test("OID parses 12-byte object entries",()=>{
  const o=parseOID(oid([{index:3,object:0xdeadbeef},{index:7,object:0x12345678}]));
  assert.equal(o.kind,"oid");
  assert.equal(o.maxIndex,7);assert.equal(o.actualMaxIndex,7);
  assert.equal(o.schema,0x0696CA22);
  assert.deepEqual(o.entries,[{index:3,object:0xdeadbeef},{index:7,object:0x12345678}]);
  assert.deepEqual(o.warnings,[]);
  assert.equal(o.view.byteLength,40);
});
test("OID rejects payloads shorter than the header",()=>{
  assert.throws(()=>parseOID(Buffer.alloc(0)),/16-byte header/);
  assert.throws(()=>parseOID(Buffer.alloc(15)),/16-byte header/);
});
test("OID rejects a misaligned entry section",()=>{
  assert.doesNotThrow(()=>parseOID(Buffer.alloc(16)));
  assert.throws(()=>parseOID(Buffer.alloc(20)),/multiple of 12/);
  assert.throws(()=>parseOID(Buffer.alloc(22)),/multiple of 12/);
});
test("OID caps the entry count",()=>{
  assert.equal(parseOID(Buffer.alloc(16+65536*12)).entries.length,65536);
  assert.throws(()=>parseOID(Buffer.alloc(16+65537*12)),/limit/);
});
test("OID warns when the declared max index does not match",()=>{
  const o=parseOID(oid([{index:1,object:1},{index:9,object:2}],{maxIndex:5}));
  assert.equal(o.maxIndex,5);assert.equal(o.actualMaxIndex,9);
  assert.equal(o.entries.length,2);
  assert.equal(o.warnings.length,1);
  assert.match(o.warnings[0],/does not match the largest entry index 9/);
});
test("OID accepts an empty entry list",()=>{
  const o=parseOID(oid([]));
  assert.equal(o.kind,"oid");
  assert.deepEqual(o.entries,[]);
  assert.equal(o.maxIndex,0);assert.equal(o.actualMaxIndex,null);
  assert.deepEqual(o.warnings,[]);
});

// 0x10003 material parameter records: [u32 totalBytes][u32 nameFieldBytes]
// [u32 zero][u32 typeTag][padded NUL-terminated name][raw value bytes].
const le32=n=>{const x=Buffer.alloc(4);x.writeUInt32LE(n);return x;};
function paramRecord(name,typeTag,values){
  const nameBytes=Buffer.from(name,"ascii"),nameField=(nameBytes.length+1+3)&~3;
  const total=16+nameField+values.length,out=Buffer.alloc(total);
  out.writeUInt32LE(total,0);out.writeUInt32LE(nameField,4);out.writeUInt32LE(0,8);out.writeUInt32LE(typeTag,12);
  nameBytes.copy(out,16);values.copy(out,16+nameField);
  return out;
}
function paramPayload(groups){
  return Buffer.concat([le32(groups.length),...groups.flatMap(g=>[le32(g.length),...g])]);
}
function parseParams(bytes){
  return parseG1MParams(new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),{start:0,end:bytes.length});
}
test("G1M material parameters parse groups with int and f32 values",()=>{
  const intValue=Buffer.from([3,0,0,0]),floatValue=Buffer.alloc(4);floatValue.writeFloatLE(0.5);
  const groups=parseParams(paramPayload([
    [paramRecord("nMtrID",0x00010001,intValue),paramRecord("vDithAlp",0x00010004,floatValue)]
  ]));
  assert.equal(groups.length,1);
  assert.deepEqual(groups[0].params.map(p=>p.name),["nMtrID","vDithAlp"]);
  assert.equal(groups[0].params[0].typeTag,0x00010001);
  assert.deepEqual([...groups[0].params[0].values],[3,0,0,0]);
  assert.deepEqual([...groups[0].params[1].values],[...floatValue]);
});
test("G1M material parameters allow empty groups",()=>{
  const groups=parseParams(paramPayload([[], [paramRecord("rmSharp",0x00020003,le32(2))], []]));
  assert.equal(groups.length,3);
  assert.deepEqual(groups.map(g=>g.params.length),[0,1,0]);
  assert.equal(groups[1].params[0].name,"rmSharp");
});
test("G1M material parameters reject a truncated name or value",()=>{
  const record=paramRecord("coeffs",0x00010002,Buffer.alloc(8));
  const payload=paramPayload([[record]]);
  assert.throws(()=>parseParams(payload.subarray(0,payload.length-4)),/Truncated or invalid .*binary range/);
  const shortRecord=Buffer.from(record);shortRecord.writeUInt32LE(18,0);
  assert.throws(()=>parseParams(paramPayload([[shortRecord]])),/Invalid material parameter record size/);
  const unterminated=paramRecord("abcd",1,Buffer.alloc(4));unterminated.fill(0x41,16,16+((4+1+3)&~3));
  assert.throws(()=>parseParams(paramPayload([[unterminated]])),/Unterminated material parameter name/);
});
test("G1M material parameters reject a totalBytes mismatch",()=>{
  const record=paramRecord("nMtrID",1,le32(0));
  record.writeUInt32LE(12,0);
  assert.throws(()=>parseParams(paramPayload([[record]])),/Invalid material parameter record size/);
  const unknown08=paramRecord("nMtrID",1,le32(0));unknown08.writeUInt32LE(0xdeadbeef,8);
  assert.equal(parseParams(paramPayload([[unknown08]]))[0].params[0].unknown08,0xdeadbeef);
});
test("G1M material parameters keep unknown08 and raw bytes for unknown type kinds",()=>{
  const raw=Buffer.from([1,2,3,4,5]);
  const unknown=paramRecord("mystery",0x00010007,raw);unknown.writeUInt32LE(0xdeadbeef,8);
  const params=parseParams(paramPayload([[unknown,paramRecord("nMtrID",0x00010001,le32(0)),paramRecord("nInt",0x00010005,le32(1))]])).flatMap(g=>g.params);
  assert.equal(params[0].unknown08,0xdeadbeef);
  assert.equal(params[0].kind,7);
  assert.equal(params[0].known,false);
  assert.equal(params[0].values.length,raw.length);
  assert.deepEqual([...params[0].values],[...raw]);
  assert.equal(params[1].unknown08,0);
  assert.equal(params[1].kind,1);
  assert.equal(params[1].known,true);
  assert.equal(params[2].kind,5);
  assert.equal(params[2].known,true);
});
test("G1M material parameters reject nonzero name padding",()=>{
  assert.equal(parseParams(paramPayload([[paramRecord("abcd",1,le32(0))]])).length,1);
  const record=paramRecord("abcd",1,le32(0));
  record[16+5]=0x41;
  assert.throws(()=>parseParams(paramPayload([[record]])),/Invalid material parameter name padding/);
});
test("G1M material parameters cap groups and records",()=>{
  assert.equal(parseParams(paramPayload(Array.from({length:4096},()=>[]))).length,4096);
  assert.throws(()=>parseParams(paramPayload(Array.from({length:4097},()=>[]))),/limit/);
  assert.equal(parseParams(paramPayload([Array.from({length:4096},()=>paramRecord("x",1,le32(0)))])).length,1);
  assert.throws(()=>parseParams(paramPayload([Array.from({length:4097},()=>paramRecord("x",1,le32(0)))])),/limit/);
});
test("G1M material parameters require the payload to end exactly",()=>{
  const record=paramRecord("nMtrID",1,le32(0));
  assert.throws(()=>parseParams(Buffer.concat([paramPayload([[record]]),le32(0)])),/trailing/);
  assert.throws(()=>parseParams(Buffer.concat([le32(0),le32(0)])),/trailing/);
  assert.deepEqual(parseParams(le32(0)),[]);
});
test("G1M exposes material parameters and keeps geometry when they are malformed",()=>{
  const valid=parseG1M(g1m({materials:2,params:paramPayload([[paramRecord("nMtrID",1,le32(4))],[]])}));
  assert.equal(valid.materialParams.length,2);
  assert.equal(valid.materialParams[0].params[0].name,"nMtrID");
  assert.equal(parseG1M(g1m()).materialParams,null);
  const bad=paramPayload([[paramRecord("nMtrID",1,le32(4))]]);
  bad.writeUInt32LE(0xffff,8);
  const m=parseG1M(g1m({params:bad}));
  assert.equal(m.materialParams,null);
  assert.equal(m.submeshes.length,1);
  assert.ok(m.warnings.some(w=>/0x10003/.test(w)));
});
test("G1M reads material parameter-group bindings from submesh records",()=>{
  assert.deepEqual(parseG1M(g1m()).materialBindings,[{material:0,group:0}]);
  const params=paramPayload([[paramRecord("rampIndex",5,le32(1))],[],[]]);
  const m=parseG1M(g1m({materials:3,params,submeshes:[
    {materialIndex:1,groupIndex:2,primitives:[{indexCount:3}]},
    {materialIndex:1,groupIndex:0,primitives:[{indexCount:3}]},
    {materialIndex:2,groupIndex:2,primitives:[{indexCount:3}]}
  ]}));
  // A material bound to several groups keeps every group as its own entry.
  assert.deepEqual(m.materialBindings,[{material:1,group:2},{material:1,group:0},{material:2,group:2}]);
  assert.deepEqual(Object.keys(m.materialBindings[0]).sort(),["group","material"]);
});
test("G1M ignores out-of-range material bindings when both tables exist",()=>{
  const params=paramPayload([[]]);
  const m=parseG1M(g1m({materials:1,params,submeshes:[
    {materialIndex:0,groupIndex:0,primitives:[{indexCount:3}]},
    {materialIndex:0,groupIndex:3,primitives:[{indexCount:3}]}
  ]}));
  assert.deepEqual(m.materialBindings,[{material:0,group:0}]);
  assert.ok(m.warnings.some(w=>/material binding/.test(w)));
  // Without both tables the raw pair is kept and left to the consumer to check.
  const raw=parseG1M(g1m({groupIndex:3}));
  assert.deepEqual(raw.materialBindings,[{material:0,group:3}]);
  assert.deepEqual(raw.warnings,[]);
});


test("G1M uses local palette indices with sparse global mappings and legacy skeletons",()=>{
  for(const options of [
    {mapping:[0xffff,2,0,0xffff,1]},
    {skeletonVersion:31}
  ]) {
    const m=parseG1M(g1m({blend:true,skeleton:3,palettes:[[2,1]],jointValue:3,...options}));
    assert.deepEqual([...m.submeshes[0].skin.joints.slice(0,4)],[3,3,3,3]);
    assert.deepEqual(m.warnings,[]);
    if(options.skeletonVersion===31)assert.deepEqual([...m.skeleton.mapping],[0,1,2]);
  }
});
test("multiple G1MS chunks leave geometry available with a warning",()=>{
  const file=g1m({blend:true,skeleton:2,palettes:[[0,1]]});
  const skeleton=file.subarray(24,24+file.readUInt32LE(32));
  const doubled=Buffer.concat([file.subarray(0,24),skeleton,file.subarray(24)]);
  doubled.writeUInt32LE(doubled.length,8);doubled.writeUInt32LE(3,20);
  const m=parseG1M(doubled);
  assert.equal(m.submeshes.length,1);
  assert.equal(m.skeleton,null);
  assert.equal(m.submeshes[0].skin,null);
  assert.ok(m.warnings.some(w=>/Multiple G1MS/.test(w)));
});
test("G1M rejects invalid weights and normalizes positive weights",()=>{
  for(const weightValues of [[0,0,0,0],[NaN,0,0,0],[Infinity,0,0,0],[-1,2,0,0]]) {
    const m=parseG1M(g1m({blend:true,skeleton:1,palettes:[[0]],weightValues}));
    assert.equal(m.submeshes.length,1);
    assert.equal(m.submeshes[0].skin,null);
    assert.ok(m.warnings.some(w=>/invalid blend weights/.test(w)));
  }
  const m=parseG1M(g1m({blend:true,skeleton:1,palettes:[[0]],weightValues:[2,2,0,0]}));
  assert.deepEqual([...m.submeshes[0].skin.weights.slice(0,4)],[.5,.5,0,0]);
  assert.deepEqual(m.warnings,[]);
});

test("G1M reads every primitive and preserves subsequent submesh boundaries",()=>{
  const file=g1m({submeshes:[
    {materialIndex:4,primitives:[{indexStart:0,indexCount:3},{indexStart:3,indexCount:3}]},
    {materialIndex:6,primitives:[{indexCount:6}]}
  ]});
  const m=parseG1M(file);
  assert.deepEqual(m.submeshes.map(s=>[s.index,s.material,[...s.indices]]),[
    [0,4,[0,1,2]],[2,4,[0,2,3]],[1,6,[0,1,2,0,2,3]]
  ]);
  assert.deepEqual(m.warnings,[]);
});
test("G1M skips empty primitive lists without desynchronizing later submeshes",()=>{
  const m=parseG1M(g1m({submeshes:[
    {primitives:[]},{primitives:[{indexCount:3}]}
  ]}));
  assert.equal(m.submeshes.length,1);assert.equal(m.submeshes[0].index,1);
  assert.ok(m.warnings.some(w=>/no primitives/.test(w)));
});
test("G1M bounds the total primitive count before reading records",()=>{
  const file=g1m({submeshes:[{primitives:[{indexCount:3}]},{primitives:[{indexCount:3}]}]});
  let section=file.indexOf("GM1G")+48;
  while(file.readUInt32LE(section)!==0x10008)section+=file.readUInt32LE(section+4);
  const second=section+8+4+(9+5)*4;
  file.writeUInt32LE(65536,second+8*4);
  assert.throws(()=>parseG1M(file),/Total primitive count exceeds/);
  file.writeUInt32LE(65537,second+8*4);
  assert.throws(()=>parseG1M(file),/Submesh primitive count exceeds/);
});
test("G1M rigid submeshes use the first slot of their selected palette",()=>{
  for(const blend of [false,true]) {
    const m=parseG1M(g1m({submeshFlags:2,skeleton:2,palettes:[[0],[1]],paletteIndex:1,
      blend,jointValue:1,weightValues:[NaN,0,0,0]}));
    const skin=m.submeshes[0].skin;
    assert.equal(m.submeshes[0].paletteIndex,1);
    assert.deepEqual([...skin.joints],Array(16).fill(0));
    assert.deepEqual([...skin.weights],[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0]);
    assert.deepEqual(m.warnings,[]);
  }
});
test("G1M rigid submeshes fall back to static geometry for unavailable palettes",()=>{
  for(const options of [{skeleton:0,palettes:[[0]]},{skeleton:1,palettes:[]},
    {skeleton:1,palettes:[[]]},{skeleton:1,palettes:[[1]]},{skeleton:1,palettes:[[0]],paletteIndex:3}]) {
    const m=parseG1M(g1m({submeshFlags:2,...options}));
    assert.equal(m.submeshes.length,1);assert.equal(m.submeshes[0].skin,null);
    assert.ok(m.warnings.some(w=>/rigid palette/.test(w)));
  }
});


test("G1M reads 0x10009 mesh groups",()=>{
  const m=parseG1M(g1m({meshGroups:[{name:"@ABCDEF12",indices:[0,1]},{name:"DM",indices:[2]}]}));
  assert.deepEqual(m.meshGroups.map(g=>[g.name,g.indices]),[["@ABCDEF12",[0]],["DM",[]]]);
  assert.equal(parseG1M(g1m()).meshGroups,null);
});
test("G1M mesh groups keep their list number and ordinal",()=>{
  const m=parseG1M(g1m({meshGroups:[{name:"A",indices:[0]},{name:"B",indices:[0]},{name:"C",indices:[0,1]}],meshGroupList1:1}));
  assert.deepEqual(m.meshGroups.map(g=>[g.name,g.list,g.ordinal]),[["A",1,0],["B",2,0],["C",2,1]]);
  assert.deepEqual(parseG1M(g1m({meshGroups:[{name:"A",indices:[0]}]})).meshGroups.map(g=>[g.list,g.ordinal]),[[1,0]]);
});
test("NUN mesh-group submeshes are listed apart from drawable geometry",()=>{
  const primitive={primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6};
  const m=parseG1M(g1m({submeshes:[{paletteIndex:0,primitives:[primitive]},{paletteIndex:0,primitives:[primitive]}],
    meshGroups:[{name:"solver",kind:1,indices:[0]},{name:"body",kind:0,indices:[1]}]}));
  assert.deepEqual(m.submeshes.map(s=>s.sourceIndex),[1]);
  assert.deepEqual(m.clothSubmeshes.map(s=>s.sourceIndex),[0]);
  assert.equal(m.submeshes[0].meshType,0);
  assert.equal(m.clothSubmeshes[0].meshType,1);
  assert.equal(m.clothSubmeshes[0].skin,null);
});
test("physics mesh kind 2 stays drawable and ungrouped submeshes are kind 0",()=>{
  const m=parseG1M(g1m({meshGroups:[{name:"dangly",kind:2,indices:[0]}]}));
  assert.equal(m.submeshes.length,1);
  assert.equal(m.submeshes[0].meshType,2);
  assert.equal(m.clothSubmeshes.length,0);
  assert.equal(parseG1M(g1m()).submeshes[0].meshType,0);
});
test("a model with only NUN cloth submeshes still parses",()=>{
  const m=parseG1M(g1m({meshGroups:[{name:"solver",kind:1,indices:[0]}]}));
  assert.equal(m.submeshes.length,0);
  assert.equal(m.clothSubmeshes.length,1);
});

test("conflicting mesh group kinds preserve drawable geometry in either order",()=>{
  for(const kinds of [[0,1],[1,0]]) {
    const m=parseG1M(g1m({meshGroups:kinds.map(kind=>({name:"group",kind,indices:[0]}))}));
    assert.equal(m.submeshes.length,1);
    assert.equal(m.submeshes[0].meshType,0);
    assert.equal(m.clothSubmeshes.length,0);
    assert.ok(m.warnings.some(w=>/conflicting mesh group kinds/.test(w)));
  }
});

test("mesh groups retain source indices across multiple primitives and ignore invalid references",()=>{
  const m=parseG1M(g1m({submeshes:[{primitives:[{},{}]},{primitives:[{}]}],
    meshGroups:[{name:"A",indices:[0,99]},{name:"B",indices:[1]}]}));
  assert.deepEqual(m.submeshes.map(x=>[x.index,x.sourceIndex]),[[0,0],[2,0],[1,1]]);
  assert.deepEqual(m.meshGroups.map(g=>g.indices),[[0],[1]]);
  assert.ok(m.warnings.some(w=>/out-of-range mesh group/.test(w)));
});
test("oversized mesh group sections fall back to geometry",()=>{
  const m=parseG1M(g1m({meshGroups:Array.from({length:4097},()=>({name:"A",indices:[]}))}));
  assert.equal(m.meshGroups,null);assert.equal(m.submeshes.length,1);
  assert.ok(m.warnings.some(w=>/Mesh group count/.test(w)));
});
// The mesh group block of app.js is UI code, so it runs in a minimal DOM.
// Pure visibility logic lives in mesh-groups.js and is injected into the
// sandbox; IndexedDB is stubbed because Node has no browser database.
async function meshGroupHarness(item,{sets=[],lastSelection=null,remember=false,extra={}}={}) {
  const {readFile}=await import("node:fs/promises");const {runInNewContext}=await import("node:vm");
  const app=await readFile(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("let meshGroupState=[];"),end=app.indexOf('$("wire").addEventListener',start);
  assert.ok(start>=0&&end>start,"the mesh group block is present in app.js");
  const elements=new Map();
  const make=()=>{
    const element={children:[],attrs:{},handlers:{},classList:{toggle(){},add(){}},isConnected:true,
      append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},
      addEventListener(name,fn){this.handlers[name]=fn;},setAttribute(k,v){this.attrs[k]=String(v);}};
    // The real DOM resolves ids; the fake one registers assigned ids so tests
    // can look elements up the same way the app does.
    Object.defineProperty(element,"id",{get(){return element._id??"";},set(value){element._id=value;elements.set(value,element);}});
    return element;
  };
  const $=id=>{if(!elements.has(id))elements.set(id,make());return elements.get(id);};
  const hidden=[],selections=[],calls=[];$("submesh").value="-1";
  const viewport={setHidden(x){calls.push("setHidden");hidden.push(Array.from(x));},
    selectSubmesh(x){calls.push("selectSubmesh");selections.push(x);}};
  const node=(tag,text,cls)=>{const n=make();n.tag=tag;n.text=text;n.className=cls;return n;};
  const meshGroups=await import("../src/mesh-groups.js");
  const modelState=await import("../src/model-state.js");
  const coherent=await import("../src/coherent-preset.js");
  const storeModule=await import("../src/mesh-group-store.js");
  const written=[];
  const store={...storeModule,
    meshGroupStorageAvailable:()=>true,
    listMeshGroupSets:async()=>sets,
    saveMeshGroupSet:async record=>{
      sets=[...sets.filter(set=>set.name!==record.name),{...record,id:record.modelKey+"\u0000"+record.name}];return record;
    },
    deleteMeshGroupSet:async id=>{sets=sets.filter(set=>set.id!==id);},
    readMeshGroupPref:async key=>key==="rememberLast"?remember:
      key===storeModule.lastSelectionKey(meshGroups.meshModelKey(item))?lastSelection:undefined,
    writeMeshGroupPref:async(key,value)=>{written.push([key,value]);}
  };
  const ctx={$,viewport,selected:()=>item,node,fmt:String,
    document:{createElement:tag=>{const n=make();n.tag=tag;return n;}},meshGroupStore:store,...meshGroups,...modelState,...coherent,
    modelStateResolutions:new Map(),folderGeneration:1,autoLinkToken:0,autoLinkEnabled:false,autoLinkRun:null,autoLinkIndex:null,folder:{connected:false},...extra};
  const ui=runInNewContext(app.slice(start,end)+";({buildMeshGroups,hiddenSubmeshIndices})",ctx);
  const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
  return {ui,$,hidden,selections,calls,written,sets:()=>sets,last:()=>hidden.at(-1),flush};
}

test("mesh visibility composes group, submesh and isolate state",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0},{index:2,sourceIndex:0},{index:1,sourceIndex:1},{index:3,sourceIndex:3}],meshGroups:[]}};
  const {ui}=await meshGroupHarness(item);
  const meshes=item.data.submeshes,groups=checked=>({name:"A",indices:new Set([0,1]),checked});
  assert.deepEqual(ui.hiddenSubmeshIndices(meshes,[],new Set()),[],"nothing is hidden by default");
  assert.deepEqual(ui.hiddenSubmeshIndices(meshes,[groups(false)],new Set()),[0,2,1],
    "a hidden group hides every rendered primitive of its submeshes");
  assert.deepEqual(ui.hiddenSubmeshIndices(meshes,[groups(false)],new Set([1])),[0,2,1],
    "a submesh checked on its own stays hidden while its group is hidden");
  assert.deepEqual(ui.hiddenSubmeshIndices(meshes,[groups(true)],new Set([1])),[1],
    "an individually hidden submesh hides while its group is shown");
  assert.deepEqual(ui.hiddenSubmeshIndices(meshes,[groups(false)],new Set([0]),0),[1,3],
    "isolate shows only its submesh and overrides hidden group and submesh state");
  assert.deepEqual(ui.hiddenSubmeshIndices(meshes,[{name:"A",indices:new Set([0,1]),checked:false},
    {name:"B",indices:new Set([1]),checked:true}],new Set()),[0,2],
    "a submesh stays visible while any group listing it is checked");
  assert.deepEqual(ui.hiddenSubmeshIndices(meshes,[groups(false)],new Set([1]),null),[0,2,1],
    "clearing isolate restores the composed state");
  assert.deepEqual(ui.hiddenSubmeshIndices(meshes,[groups(true)],new Set(),null),[],
    "show all leaves nothing hidden");
});

function openMeshTree(group){
  const tree=group.children[1];
  tree.open=true;tree.handlers.toggle();
  return tree.children[1];
}
test("group controls synchronize shared sources and restore state after rebuild",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0,material:4},
    {index:2,sourceIndex:0,material:4},{index:1,sourceIndex:1,material:5}],
    meshGroups:[{name:"A",indices:[0,1]},{name:"A",indices:[1]},{name:"B",indices:[1]}]}};
  const {ui,$,last}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  let content=$("mesh-group-content");
  const groupBox=g=>g.children[0].children[0];
  const a=content.children[0],b=content.children[1],aRows=openMeshTree(a),bRows=openMeshTree(b);
  groupBox(a).checked=false;groupBox(a).handlers.change();
  assert.deepEqual(last(),[0,2],"shared source remains visible through B");
  const subBox=aRows.children[1].children[0].children[0];subBox.checked=false;subBox.handlers.change();
  assert.equal(bRows.children[0].children[0].children[0].checked,false);
  assert.deepEqual(last(),[0,2,1]);
  bRows.children[0].children[1].handlers.click();
  assert.deepEqual(last(),[0,2],"isolation overrides hidden state");
  ui.buildMeshGroups(item);
  content=$("mesh-group-content");
  assert.equal(groupBox(content.children[0]).checked,false);
  const rows=openMeshTree(content.children[1]);
  assert.equal(rows.children[0].children[1].attrs["aria-pressed"],"true");
  $("mesh-group-actions").children[0].handlers.click();
  assert.deepEqual(last(),[]);
});

test("models without tags expose individual visibility controls",async()=>{
  const item={kind:"model",data:{submeshes:[{index:4,sourceIndex:9}],meshGroups:null}};
  const {ui,$,last}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  assert.equal($("mesh-groups").hidden,false);
  const rows=openMeshTree($("mesh-group-content").children[0]);
  const box=rows.children[0].children[0].children[0];box.checked=false;box.handlers.change();
  assert.deepEqual(last(),[4]);
});

test("visibility actions exit explicit submesh framing before applying visibility",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0},{index:1}],meshGroups:[{name:"A",indices:[0,1]}]}};
  const {ui,$,last,selections}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  const group=$("mesh-group-content").children[0],rows=openMeshTree(group);
  $("submesh").value="1";
  const box=rows.children[0].children[0].children[0];box.checked=false;box.handlers.change();
  assert.equal($("submesh").value,"-1");assert.deepEqual(selections,[-1]);assert.deepEqual(last(),[0]);
  $("submesh").value="0";rows.children[1].children[1].handlers.click();
  assert.equal($("submesh").value,"-1");assert.deepEqual(selections,[-1,-1]);assert.deepEqual(last(),[0]);
  $("submesh").value="1";$("mesh-group-actions").children[0].handlers.click();
  assert.equal($("submesh").value,"-1");assert.deepEqual(selections,[-1,-1,-1]);assert.deepEqual(last(),[]);
});
test("mesh controls include ungrouped drawable sources and exclude skipped geometry",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0,material:4},
    {index:2,sourceIndex:0,material:4},{index:1,sourceIndex:1,material:5},{index:3,sourceIndex:3,material:6}],
    meshGroups:[{name:"A",indices:[0,2]},{name:"B",indices:[2]}]}};
  const {ui,$,last}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  const content=$("mesh-group-content");
  assert.equal(content.children.length,2,"skipped-only group is omitted; ungrouped sources are listed");
  const a=content.children[0],ungrouped=content.children[1];
  assert.equal(a.children[1].children[1].children.length,0,"collapsed trees do not build rows");
  const aRows=openMeshTree(a),otherRows=openMeshTree(ungrouped);
  assert.equal(aRows.children.length,1,"skipped source has no control");
  assert.equal(otherRows.children.length,2);
  const box=otherRows.children[0].children[0].children[0];
  box.checked=false;box.handlers.change();
  assert.deepEqual(last(),[1],"an ungrouped source can be hidden");
  otherRows.children[1].children[1].handlers.click();
  assert.deepEqual(last(),[0,2,1],"an ungrouped source can be isolated");
  assert.equal(otherRows.children[1].children[1].attrs["aria-pressed"],"true");
  $("mesh-group-actions").children[0].handlers.click();
  assert.deepEqual(last(),[],"show all clears ungrouped state and isolation");
});

test("large group and submesh lists are paged and retain state",async()=>{
  const item={kind:"model",data:{submeshes:Array.from({length:120},(_,i)=>({index:i,sourceIndex:i})),
    meshGroups:[{name:"large",indices:Array.from({length:120},(_,i)=>i)},
      ...Array.from({length:65},(_,i)=>({name:"group"+i,indices:[i]}))]}};
  const {ui,$,last}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  const content=$("mesh-group-content");
  assert.ok(content.children.length<=51,"group controls are bounded");
  const first=content.children[0];
  assert.equal(first.children[1].children[1].children.length,0,"collapsed group is lazy");
  const rows=openMeshTree(first);
  assert.ok(rows.children.length<=51,"submesh controls are bounded");
  const nav=rows.children.at(-1);
  nav.children[2].handlers.click();
  assert.equal(rows.children[0].children[0].children[1].text,"Submesh 50");
  const box=rows.children[0].children[0].children[0];box.checked=false;box.handlers.change();
  assert.deepEqual(last(),[50]);
  rows.children.at(-1).children[1].handlers.click();
  assert.equal(rows.children[0].children[0].children[1].text,"Submesh 0");
  rows.children.at(-1).children[2].handlers.click();
  assert.equal(rows.children[0].children[0].children[0].checked,false,"state survives paging");
  content.children.at(-1).children[2].handlers.click();
  assert.ok(content.children.length<20,"remaining groups are accessible");
});

test("main-groups preset selects 0x20000 records and falls back to all groups",async()=>{
  const withMain={kind:"model",data:{submeshes:[{index:0,sourceIndex:0},{index:1,sourceIndex:1}],
    meshGroups:[{name:"main",kind:0x20000,list:1,ordinal:0,indices:[0]},{name:"other",kind:0x10000,list:1,ordinal:1,indices:[1]}]}};
  let harness=await meshGroupHarness(withMain);
  harness.ui.buildMeshGroups(withMain);
  harness.$("mesh-group-actions").children[1].handlers.click();
  assert.deepEqual(harness.last(),[1],"only the non-main group is hidden");
  assert.doesNotMatch(String(harness.$("mesh-group-set-status").textContent??""),/No 0x20000/);
  const withoutMain={kind:"model",data:{submeshes:[{index:0,sourceIndex:0}],
    meshGroups:[{name:"other",kind:0x10000,list:1,ordinal:0,indices:[0]}]}};
  harness=await meshGroupHarness(withoutMain);
  harness.ui.buildMeshGroups(withoutMain);
  harness.$("mesh-group-actions").children[1].handlers.click();
  assert.deepEqual(harness.last(),[],"the fallback shows every group instead of blanking the model");
  assert.match(harness.$("mesh-group-set-status").textContent,/No 0x20000 groups/);
});

test("list filters and tag search only filter; show/hide filtered act on matches",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0},{index:1,sourceIndex:1},{index:2,sourceIndex:2}],
    meshGroups:[{name:"alpha",kind:0,list:1,ordinal:0,indices:[0]},{name:"beta",kind:0,list:1,ordinal:1,indices:[1]},
      {name:"gamma",kind:0,list:2,ordinal:0,indices:[2]}]}};
  const {ui,$,last}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  $("mesh-group-search").value="bet";$("mesh-group-search").handlers.input();
  assert.equal($("mesh-group-content").children.length,1,"search filters rows");
  assert.deepEqual(last(),[],"search alone changes no visibility");
  $("mesh-group-hide-filtered").handlers.click();
  assert.deepEqual(last(),[1],"hide filtered hides matches only");
  $("mesh-group-show-filtered").handlers.click();
  assert.deepEqual(last(),[],"show filtered restores matches");
  $("mesh-group-search").value="";$("mesh-group-search").handlers.input();
  $("mesh-group-list-filter").value="2";$("mesh-group-list-filter").handlers.change();
  assert.equal($("mesh-group-content").children.length,1,"list filter narrows rows");
  $("mesh-group-hide-filtered").handlers.click();
  assert.deepEqual(last(),[2],"list filter scopes the explicit action");
});

test("list parent checkboxes are tri-state and toggle their list",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0},{index:1,sourceIndex:1}],
    meshGroups:[{name:"A",kind:0,list:1,ordinal:0,indices:[0]},{name:"B",kind:0,list:1,ordinal:1,indices:[1]}]}};
  const {ui,$}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  const parent=$("mesh-group-list1");
  assert.equal(parent.checked,true);assert.equal(parent.indeterminate,false);
  const firstBox=$("mesh-group-content").children[0].children[0].children[0];
  firstBox.checked=false;firstBox.handlers.change();
  assert.equal(parent.checked,false);assert.equal(parent.indeterminate,true,"one of two is mixed");
  parent.checked=true;parent.handlers.change();
  assert.equal($("mesh-group-content").children[0].children[0].children[0].checked,true);
  assert.equal(parent.indeterminate,false);
});

test("saved visibility sets save, restore and refuse a fingerprint mismatch",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0},{index:1,sourceIndex:1}],
    meshGroups:[{name:"A",kind:0,list:1,ordinal:0,indices:[0]},{name:"B",kind:0,list:1,ordinal:1,indices:[1]}]}};
  const {ui,$,last,flush,sets}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);await flush();
  const firstBox=$("mesh-group-content").children[0].children[0].children[0];
  firstBox.checked=false;firstBox.handlers.change();
  $("mesh-group-set-name").value="Only B";$("mesh-group-set-save").handlers.click();await flush();
  assert.equal(sets().length,1);assert.equal(sets()[0].name,"Only B");
  assert.deepEqual(sets()[0].visibleGroups,[{list:1,ordinal:1,tag:"B"}]);
  $("mesh-group-actions").children[0].handlers.click();
  assert.deepEqual(last(),[]);
  $("mesh-group-set-rows").children[0].children[2].handlers.click();await flush();
  assert.deepEqual(last(),[0],"the saved mask is restored");
  const foreign={...sets()[0],id:"foreign",name:"Stale",geometryFingerprint:"fnv1a128:stale"};
  const second=await meshGroupHarness(item,{sets:[foreign]});
  second.ui.buildMeshGroups(item);await second.flush();
  assert.match(second.$("mesh-group-set-rows").children[0].children[1].text,/different model version/);
  second.$("mesh-group-set-rows").children[0].children[2].handlers.click();await second.flush();
  assert.deepEqual(second.hidden.at(-1),[],"a mismatched set is not applied");
  assert.match(second.$("mesh-group-set-status").textContent,/geometry fingerprint mismatch/);
});

test("exiting isolate restores the exact preceding mask",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0},{index:1,sourceIndex:1},{index:2,sourceIndex:2}],
    meshGroups:[{name:"A",kind:0,list:1,ordinal:0,indices:[0]},{name:"B",kind:0,list:1,ordinal:1,indices:[1,2]}]}};
  const {ui,$,last}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  const bRows=openMeshTree($("mesh-group-content").children[1]);
  const subBox=bRows.children[0].children[0].children[0];subBox.checked=false;subBox.handlers.change();
  const before=[...last()];
  assert.deepEqual(before,[1]);
  bRows.children[0].children[1].handlers.click();
  assert.deepEqual(last(),[0,2],"isolation shows only the isolated source");
  bRows.children[0].children[1].handlers.click();
  assert.deepEqual(last(),before,"exiting isolate restores the mask exactly");
});

test("visibility changes only update the renderer mask",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0},{index:1,sourceIndex:1}],
    meshGroups:[{name:"A",kind:0x20000,list:1,ordinal:0,indices:[0]},{name:"B",kind:0x10000,list:1,ordinal:1,indices:[1]}]}};
  const before=JSON.stringify(item.data);
  const {ui,$,calls}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  for(const button of $("mesh-group-actions").children.slice(0,3))button.handlers.click();
  $("mesh-group-content").children[0].children[0].children[0].handlers.change();
  assert.deepEqual([...new Set(calls)],["setHidden"],"no decode, relink, shader or upload call runs");
  assert.equal(JSON.stringify(item.data),before,"decoded metadata is never written");
});

// ---- Model-state presets: the app wiring around the pure state machine ----
const PARTS_IDS={G1M:0x11111111,GRP:0x22222222,MODEL:0x33333333,CONTAINER:0x44444444,PARTS:0x55555555,PART_A:0xA1000001,PART_B:0xA1000002};
function modelStateObjects(partHashes=[PARTS_IDS.PART_A]){
  const {G1M,GRP,MODEL,CONTAINER,PARTS}=PARTS_IDS;
  return new Map([
    [MODEL,[{object:MODEL,type:MODEL_STATE_CHAIN.modelType,props:new Map([
      [MODEL_STATE_CHAIN.modelPartsFolder,[0x66666666]],
      [MODEL_STATE_CHAIN.modelG1M,[G1M]],
      [MODEL_STATE_CHAIN.modelPartsContainer,[CONTAINER]],
      [MODEL_STATE_CHAIN.modelGrpTable,[GRP]]])}]],
    [CONTAINER,[{object:CONTAINER,type:MODEL_STATE_CHAIN.containerType,props:new Map([
      [MODEL_STATE_CHAIN.containerHiParts,[PARTS]]])}]],
    [PARTS,[{object:PARTS,type:MODEL_STATE_CHAIN.partsSetType,props:new Map([
      [MODEL_STATE_CHAIN.partsSetArray,partHashes]])}]],
    [0x66666666,[{object:0x66666666,type:MODEL_STATE_CHAIN.folderType,props:new Map([
      [MODEL_STATE_CHAIN.folderPartsSets,[PARTS,0x77777777]]])}]],
    [0x77777777,[{object:0x77777777,type:MODEL_STATE_CHAIN.partsSetType,props:new Map([
      [MODEL_STATE_CHAIN.partsSetArray,[PARTS_IDS.PART_A,PARTS_IDS.PART_B]]])}]]
  ]);
}
function modelStateExtra({objectsByHash=modelStateObjects(),objectIndex}={}){
  const {GRP,PART_A,PART_B}=PARTS_IDS;
  return {
    folder:{connected:true},
    objectIndex:objectIndex??(async()=>({records:3,truncated:false,objectsByHash})),
    folderAssetMap:()=>new Map([[GRP,{ext:"grp"}]]),
    readFolderEntryBytes:async()=>new Uint8Array([0]),
    parseGRP:()=>({records:[{index:0,hash:PART_A,m:1,n:1},{index:1,hash:PART_B,m:1,n:1}]})
  };
}
function presetItem(){
  return {kind:"model",fileId:PARTS_IDS.G1M.toString(16),data:{
    submeshes:[{index:0,sourceIndex:0,material:0},{index:1,sourceIndex:1,material:0}],
    meshGroups:[{name:"A",kind:0,list:1,ordinal:0,indices:[0]},
      {name:"B",kind:0,list:1,ordinal:1,indices:[1]}]}};
}
const groupBox=(content,index)=>content.children[index].children[0].children[0];

test("a manual edit during a pending Default resolution is not overwritten",async()=>{
  const item=presetItem();
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const {ui,$,last,flush}=await meshGroupHarness(item,{extra:modelStateExtra({objectIndex:async()=>gate})});
  ui.buildMeshGroups(item);
  $("mesh-state-default").handlers.click();
  assert.match($("mesh-state-status").textContent,/Resolving/);
  const aBox=groupBox($("mesh-group-content"),0);
  aBox.checked=false;aBox.handlers.change();
  assert.deepEqual(last(),[0],"the manual edit hides A");
  release({records:3,truncated:false,objectsByHash:modelStateObjects()});
  await flush();
  assert.deepEqual(last(),[0],"the late Default resolution is discarded");
  assert.equal($("mesh-state-custom").attrs["aria-pressed"],"true");
  assert.equal($("mesh-state-default").attrs["aria-pressed"],"false");
  assert.doesNotMatch($("mesh-state-status").textContent,/Resolving/);
});

test("Custom restores the last custom selection after All or Default",async()=>{
  const item=presetItem();
  const {ui,$,last,flush}=await meshGroupHarness(item,{extra:modelStateExtra()});
  ui.buildMeshGroups(item);await flush();
  $("mesh-state-all").handlers.click();
  const aBox=groupBox($("mesh-group-content"),0);
  aBox.checked=false;aBox.handlers.change();
  assert.deepEqual(last(),[0]);
  $("mesh-group-actions").children[0].handlers.click();
  assert.deepEqual(last(),[],"All groups shows everything");
  $("mesh-state-custom").handlers.click();
  assert.deepEqual(last(),[0],"Custom restores the manual mask after All");
  $("mesh-state-default").handlers.click();await flush();
  assert.deepEqual(last(),[1],"Default shows the shared part A");
  $("mesh-state-custom").handlers.click();
  assert.deepEqual(last(),[0],"Custom restores the manual mask after Default");
  assert.equal($("mesh-state-custom").attrs["aria-pressed"],"true");
});

test("Custom keeps the current selection when nothing was edited",async()=>{
  const item=presetItem();
  const {ui,$,last}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  assert.equal($("mesh-state-custom").disabled,true,"Custom is disabled until a manual selection exists");
  $("mesh-state-custom").handlers.click();
  assert.deepEqual(last(),[],"no visibility change without a snapshot");
  assert.equal($("mesh-state-custom").attrs["aria-pressed"],"false");
  assert.equal($("mesh-state-all").attrs["aria-pressed"],"true");
  assert.match($("mesh-state-status").textContent,/No manual selection/);
});

test("Coherent (heuristic) applies a duplicate mask and leaves the other presets intact",async()=>{
  // Three coincident quads sharing one bone: sources 0 and 2 are one row,
  // source 1 another. Source 0 duplicates source 1 and can be hidden while
  // both rows keep a visible submesh.
  const quad=[0,0,0,1,0,0,1,1,0,0,1,0];
  const mesh=source=>({index:source,sourceIndex:source,material:0,paletteIndex:0,
    positions:Float32Array.from(quad),normals:Float32Array.from([0,0,1,0,0,1,0,0,1,0,0,1]),
    indices:new Uint16Array([0,1,2,0,2,3]),skin:null});
  const item={kind:"model",data:{submeshes:[mesh(0),mesh(1),mesh(2)],
    palettes:[[{mappingId:0,physics:0,joint:0}]],
    meshGroups:[{name:"A",kind:0,list:1,ordinal:0,indices:[0,2]},
      {name:"B",kind:0,list:1,ordinal:1,indices:[1]}]}};
  const {ui,$,last,flush,written}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  const rememberedWrites=written.length;
  for(const id of ["mesh-state-default","mesh-state-all","mesh-state-coherent","mesh-state-custom","mesh-state-reset"])
    assert.ok($(id),"the "+id+" control is preserved");
  $("mesh-state-coherent").handlers.click();
  assert.deepEqual(last(),[],"nothing is hidden before the preview is confirmed");
  assert.equal(written.length,rememberedWrites,"opening the preview does not update the remembered selection");
  assert.equal($("coherent-preview").hidden,false,"the preview is shown first");
  $("coherent-preview-cancel").handlers.click();
  assert.equal($("coherent-preview").hidden,true,"cancel closes the preview");
  assert.deepEqual(last(),[],"cancel hides nothing");
  $("mesh-state-coherent").handlers.click();
  $("coherent-preview-apply").handlers.click();
  assert.deepEqual(last(),[2],"one duplicated submesh is hidden after confirmation");
  assert.equal(written.length,rememberedWrites,"applying Coherent does not update the remembered selection");
  assert.equal($("mesh-state-coherent").attrs["aria-pressed"],"true");
  assert.match($("mesh-state-status").textContent,/Heuristic - not a game-defined default/);
  assert.match($("mesh-state-status").textContent,/hid 1 of 3/);
  $("mesh-group-actions").children[0].handlers.click();
  assert.deepEqual(last(),[],"All groups still restores every submesh");
  $("mesh-group-actions").children[1].handlers.click();
  assert.deepEqual(last(),[],"Main groups (heuristic) is unchanged");
  $("mesh-state-default").handlers.click();await flush();
  assert.match($("mesh-state-status").textContent,/Default unavailable/);
  assert.equal($("mesh-state-all").attrs["aria-pressed"],"true","Default still falls back to All");
  $("mesh-state-coherent").handlers.click();
  const box=$("mesh-group-content").children[0].children[0].children[0];
  box.checked=false;box.handlers.change();
  assert.equal($("mesh-state-custom").attrs["aria-pressed"],"true","a manual edit after Coherent is Custom");
  assert.equal($("mesh-state-coherent").attrs["aria-pressed"],"false");
});

test("Default and All do not overwrite the last-selection preference",async()=>{
  const item=presetItem();
  const {ui,$,written,flush}=await meshGroupHarness(item,{remember:true,extra:modelStateExtra()});
  ui.buildMeshGroups(item);await flush();
  $("mesh-group-actions").children[0].handlers.click();
  $("mesh-state-default").handlers.click();await flush();
  assert.deepEqual(written.filter(([key])=>key.startsWith("last:")),[],"presets never write the last selection");
  const aBox=groupBox($("mesh-group-content"),0);
  aBox.checked=false;aBox.handlers.change();
  const writes=written.filter(([key])=>key.startsWith("last:"));
  assert.equal(writes.length,1,"a manual edit updates the last selection");
  assert.equal(writes[0][1].name,"Last selection");
});

test("a loose GRP file resolves the shared model state and Reset",async()=>{
  const {readFile}=await import("node:fs/promises");
  const {runInNewContext}=await import("node:vm");
  const {indexFolderAssets}=await import("../src/autolink.js");
  const app=await readFile(new URL("../src/app.js",import.meta.url),"utf8");
  // Run the app's own loose-file id expression so this test follows app.js
  // instead of keeping a second copy of its extension list.
  const line=/const looseId=.*$/m.exec(app);
  assert.ok(line,"app.js defines looseId");
  const looseId=runInNewContext(line[0]+";looseId",{});
  assert.equal(looseId("0x22222222.grp"),"22222222","a loose GRP file keeps its file id");
  assert.equal(looseId("0x33333333.133d2c3b"),"33333333","a loose SID file keeps its file id");
  const entry={name:"0x22222222.grp",ext:"grp",path:"0x22222222.grp",fileId:looseId("0x22222222.grp")};
  const item=presetItem();
  const {ui,$,last,flush}=await meshGroupHarness(item,{extra:{...modelStateExtra(),
    folderAssetMap:()=>indexFolderAssets([entry])}});
  ui.buildMeshGroups(item);await flush();
  $("mesh-state-default").handlers.click();await flush();
  assert.deepEqual(last(),[1],"Default selects the part shared by both sets");
  assert.match($("mesh-state-status").textContent,/Inferred base.*1 part/);
  $("mesh-state-reset").handlers.click();await flush();
  assert.deepEqual(last(),[1],"Reset re-applies Default");
  assert.match($("mesh-state-status").textContent,/Inferred base.*1 part/);
});

test("Default hides the list-2 submeshes of a merged tag",async()=>{
  const item={kind:"model",fileId:PARTS_IDS.G1M.toString(16),data:{
    submeshes:[{index:0,sourceIndex:0},{index:1,sourceIndex:1},{index:2,sourceIndex:2}],
    meshGroups:[{name:"A",kind:0,list:1,ordinal:0,indices:[0]},
      {name:"A",kind:0,list:2,ordinal:0,indices:[1]},
      {name:"B",kind:0,list:1,ordinal:1,indices:[2]}]}};
  const extra={...modelStateExtra(),parseGRP:()=>({records:[
    {index:0,hash:PARTS_IDS.PART_A,m:1,n:1,q:0},
    {index:1,hash:PARTS_IDS.PART_B,m:1,n:1,q:1}]})};
  const {ui,$,last,flush}=await meshGroupHarness(item,{extra});
  ui.buildMeshGroups(item);await flush();
  $("mesh-state-default").handlers.click();await flush();
  assert.deepEqual(last(),[1,2],"the merged list-2 submesh and the uncovered list-1 group stay hidden");
});

test("a list filter scopes a merged tag's submesh list",async()=>{
  const item={kind:"model",data:{submeshes:[{index:0,sourceIndex:0},{index:1,sourceIndex:1}],
    meshGroups:[{name:"A",kind:0,list:1,ordinal:0,indices:[0]},{name:"A",kind:0,list:2,ordinal:0,indices:[1]}]}};
  const {ui,$}=await meshGroupHarness(item);
  ui.buildMeshGroups(item);
  $("mesh-group-list-filter").value="1";$("mesh-group-list-filter").handlers.change();
  let rows=openMeshTree($("mesh-group-content").children[0]);
  assert.equal(rows.children.length,1);
  assert.match(rows.children[0].children[0].children[1].text,/Submesh 0/);
  $("mesh-group-list-filter").value="2";$("mesh-group-list-filter").handlers.change();
  rows=openMeshTree($("mesh-group-content").children[0]);
  assert.equal(rows.children.length,1);
  assert.match(rows.children[0].children[0].children[1].text,/Submesh 1/);
});


test("G1T locates mip zero across slices with unequal mip sizes",()=>{
  // Three 4x4 BGRA8 slices at mip 0 precede the three 2x2 slices and 1x1 slices.
  const blocks=Buffer.alloc(3*(64+16+4));
  blocks.set([1,2,3,255],0);blocks.set([4,5,6,255],64);blocks.set([7,8,9,255],128);
  blocks.set([99,99,99,255],192);
  const parsed=parseG1T(g1t({format:1,system:2,mips:3,blocks}));
  assert.equal(parsed.textures[0].slices,3);
  assert.deepEqual([...decodeTexture(parsed,0,1).rgba.slice(0,4)],[6,5,4,255]);
  assert.deepEqual([...decodeTexture(parsed,0,2).rgba.slice(0,4)],[9,8,7,255]);
});

test("scalar float weights and 4xu16 palette entries preserve slots above 255",()=>{
  const palettes=[Array.from({length:101},(_,i)=>i)],skeleton=101;
  const m=parseG1M(g1m({blend:true,skeleton,palettes,weightType:0,jointType:7,jointValue:300}));
  assert.ok(m.submeshes[0].skin.joints instanceof Uint16Array);
  assert.deepEqual([...m.submeshes[0].skin.joints.slice(0,4)],[300,300,300,300]);
  assert.deepEqual([...m.submeshes[0].skin.weights.slice(0,4)],[1,0,0,0]);
  for(const jointValue of [301,303,65535]){
    assert.equal(parseG1M(g1m({blend:true,skeleton,palettes,weightType:0,jointType:7,jointValue})).submeshes[0].skin,null);
  }
});
