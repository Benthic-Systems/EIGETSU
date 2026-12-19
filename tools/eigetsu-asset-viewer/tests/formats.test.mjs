// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1T,decodeTexture,parseG1M,parseKTID,computeNormals} from "../src/formats.js";
import {demoModel,demoTexture} from "../src/demo.js";
import {g1t,g1m,g1tCollection} from "./fixtures.mjs";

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
  const p=parseG1T(g1t({system:1}));assert.equal(p.textures[0].supported,false);
  assert.throws(()=>decodeTexture(p),/planar/);
  assert.equal(parseG1T(g1t({format:0xff})).textures[0].supported,false);
});
test("BC7 returns compressed blocks for optional GPU decode",()=>{
  const p=parseG1T(g1t({format:0x5f,blocks:Buffer.alloc(16)}));
  assert.equal(decodeTexture(p).compressed.length,16);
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
test("G1M handles absolute and relative vertex indexing",()=>{
  const a=parseG1M(g1m({start:4,indices:[4,5,6,4,6,7]}));
  const b=parseG1M(g1m({start:4,indices:[0,1,2,0,2,3]}));
  assert.deepEqual([...a.submeshes[0].indices],[...b.submeshes[0].indices]);
});
test("G1M converts triangle strips",()=>{
  const m=parseG1M(g1m({primitive:4,indices:[0,1,2,3]}));
  assert.deepEqual([...m.submeshes[0].indices],[0,1,2,2,1,3]);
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

test("G1M parses skeleton, palettes, texture stages and material count",()=>{
  const m=parseG1M(g1m({skeleton:2,palettes:2,textureStages:2,materials:1}));
  assert.equal(m.skeleton.joints.length,2);
  assert.equal(m.skeleton.joints[0].parent,-1);
  assert.equal(m.skeleton.joints[1].parent,0);
  assert.deepEqual([...m.skeleton.mapping],[0,1]);
  assert.equal(m.palettes.length,2);assert.equal(m.palettes[1].joint,1);
  assert.equal(m.textureStages.length,2);assert.equal(m.textureStages[1].index,1);
  assert.equal(m.materialCount,1);
});
test("G1M reads blend weights and verified blend indices",()=>{
  const m=parseG1M(g1m({blend:true,skeleton:2,palettes:2}));
  const skin=m.submeshes[0].skin;
  assert.deepEqual([...skin.weights.slice(0,4)],[1,0,0,0]);
  assert.deepEqual([...skin.joints.slice(0,4)],[0,0,0,0]);
});
test("G1M rejects unverified blend indices",()=>{
  const m=parseG1M(g1m({blend:true,jointValue:1,skeleton:2,palettes:2}));
  assert.equal(m.submeshes[0].skin.joints,null);
  assert.ok(m.warnings.some(w=>/blend indices/.test(w)));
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
