// SPDX-License-Identifier: GPL-3.0-only
// Entirely synthetic EBML/ASF bytes. No game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {parseWebmHeader,classifyMovieHeader,isAsfHeader,isArchHeader,MOVIE_LIMITS} from "../src/movie.js";

// --- synthetic EBML writer -------------------------------------------------
const id = hex => Buffer.from(hex,"hex");
function vint(value){
  let length=1;
  while(value>=2**(7*length)-1)length++;
  const bytes=Buffer.alloc(length);
  let v=value;
  for(let i=length-1;i>=0;i--){bytes[i]=v&0xff;v=Math.floor(v/256);}
  bytes[0]|=0x80>>(length-1);
  return bytes;
}
const element=(idHex,payload)=>Buffer.concat([id(idHex),vint(payload.length),payload]);
function uint(value,length=0){
  const bytes=[];
  do{bytes.unshift(value&0xff);value=Math.floor(value/256);}while(value>0);
  const out=Buffer.alloc(Math.max(length,bytes.length));
  for(let i=0;i<bytes.length;i++)out[out.length-1-i]=bytes[bytes.length-1-i];
  return out;
}
const f64=n=>{const b=Buffer.alloc(8);b.writeDoubleBE(n);return b;};
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatBE(n);return b;};
const text=s=>Buffer.from(s+"\0","latin1");

function ebmlHeader({docType="webm",docTypeVersion=4}={}){
  return element("1a45dfa3",Buffer.concat([
    element("4282",text(docType)),
    element("4287",uint(docTypeVersion,1))
  ]));
}
function webmFixture({docType="webm",timecodeScale=1000000,duration=12345,width=1920,height=1080,
  codec="V_VP9",audio=false,voids=0}={}){
  const infoPayload=[];
  if(timecodeScale!==null)infoPayload.push(element("2ad7b1",uint(timecodeScale,4)));
  if(duration!==null)infoPayload.push(element("4489",f64(duration)));
  const info=element("1549a966",Buffer.concat(infoPayload));
  const video=element("e0",Buffer.concat([element("b0",uint(width)),element("ba",uint(height))]));
  const tracks=[element("ae",Buffer.concat([element("83",uint(1,1)),element("86",text(codec)),video]))];
  if(audio)tracks.push(element("ae",Buffer.concat([element("83",uint(2,1)),element("86",text("A_VORBIS")),element("e1",Buffer.alloc(0))])));
  const extra=Array.from({length:voids},()=>element("ec",Buffer.alloc(0)));
  const segment=element("18538067",Buffer.concat([...extra,info,element("1654ae6b",Buffer.concat(tracks)),
    element("1f43b675",Buffer.alloc(24,0xaa))]));
  return Buffer.concat([ebmlHeader({docType}),segment]);
}
const close=(actual,expected,epsilon=1e-6)=>{
  assert.ok(Math.abs(actual-expected)<=epsilon,actual+" != "+expected);
};

test("parses WebM DocType, timing, codec and video size",()=>{
  const header=parseWebmHeader(webmFixture());
  assert.equal(header.docType,"webm");
  assert.equal(header.docTypeVersion,4);
  assert.equal(header.timecodeScale,1000000);
  close(header.durationSeconds,12.345);
  assert.equal(header.codecId,"V_VP9");
  assert.equal(header.width,1920);
  assert.equal(header.height,1080);
  assert.equal(header.trackCount,1);
  assert.equal(header.videoTrackCount,1);
  assert.equal(header.audioTrackCount,0);
  assert.deepEqual(header.unknown,[]);
  assert.equal(header.stoppedAtCluster,true);
  assert.deepEqual(header.warnings,[]);
});

test("an audio track is counted and the video codec still wins",()=>{
  const header=parseWebmHeader(webmFixture({audio:true}));
  assert.equal(header.trackCount,2);
  assert.equal(header.audioTrackCount,1);
  assert.equal(header.codecId,"V_VP9");
});

test("Duration is scaled by TimecodeScale",()=>{
  close(parseWebmHeader(webmFixture({timecodeScale:10000000,duration:100})).durationSeconds,1);
  close(parseWebmHeader(webmFixture({timecodeScale:1000000,duration:243910})).durationSeconds,243.91);
});

test("a 32-bit Duration float is accepted",()=>{
  const info=element("1549a966",element("4489",f32(500)));
  const segment=element("18538067",info);
  const header=parseWebmHeader(Buffer.concat([ebmlHeader(),segment]));
  close(header.durationSeconds,0.5,1e-3);
});

test("missing metadata is reported as Unknown, not guessed",()=>{
  const header=parseWebmHeader(webmFixture({duration:null,timecodeScale:null}));
  assert.equal(header.durationSeconds,null);
  assert.ok(header.unknown.includes("Duration"));
  assert.ok(header.unknown.includes("TimecodeScale"));
  // With a Duration but no TimecodeScale the EBML default (1 ms) is used and said so.
  const defaulted=parseWebmHeader(webmFixture({timecodeScale:null,duration:2500}));
  close(defaulted.durationSeconds,2.5);
  assert.match(defaulted.warnings.join(" "),/TimecodeScale is missing/);
});

test("a non-webm DocType parses but does not classify as a movie",()=>{
  const bytes=webmFixture({docType:"matroska"});
  assert.equal(parseWebmHeader(bytes).docType,"matroska");
  assert.equal(classifyMovieHeader(bytes),null);
});

test("truncated input is rejected",()=>{
  const bytes=webmFixture(),header=ebmlHeader();
  assert.throws(()=>parseWebmHeader(bytes.subarray(0,header.length+6)),/Truncated|header window/);
  assert.throws(()=>parseWebmHeader(Buffer.alloc(2)),/Truncated/);
});

test("malformed EBML is rejected",()=>{
  assert.throws(()=>parseWebmHeader(Buffer.from("not an ebml document")),/EBML/);
  assert.throws(()=>parseWebmHeader(Buffer.concat([id("1a45dfa3"),Buffer.from([0x00,0x00])])),/Invalid EBML/);
  assert.throws(()=>parseWebmHeader(Buffer.concat([id("1a45dfa3"),vint(1000),id("4282")])),/Truncated/);
});

test("element, depth, string and header-window caps are enforced",()=>{
  assert.throws(()=>parseWebmHeader(webmFixture({voids:20}),{maxElements:10}),/viewer limit/);
  assert.throws(()=>parseWebmHeader(webmFixture(),{maxDepth:2}),/viewer limit/);
  assert.throws(()=>parseWebmHeader(webmFixture({docType:"x".repeat(100)}),{maxStringLength:64}),/viewer limit/);
  const exact=ebmlHeader().length;
  const capped=parseWebmHeader(webmFixture(),{maxHeaderBytes:exact});
  assert.equal(capped.docType,"webm");
  assert.equal(capped.durationSeconds,null);
  assert.equal(capped.width,null);
  assert.ok(capped.unknown.includes("Duration"));
  assert.equal(MOVIE_LIMITS.maxHeaderBytes,64*1024);
});

test("ASF and ARCH headers are detected separately from EBML",()=>{
  const asf=Buffer.concat([Buffer.from([0x30,0x26,0xb2,0x75,0x8e,0x66,0xcf,0x11,
    0xa6,0xd9,0x00,0xaa,0x00,0x62,0xce,0x6c]),Buffer.alloc(64)]);
  const arch=Buffer.concat([Buffer.from("ARCH","latin1"),Buffer.alloc(60)]);
  assert.equal(isAsfHeader(asf),true);
  assert.equal(isAsfHeader(arch),false);
  assert.equal(isArchHeader(arch),true);
  assert.equal(isArchHeader(asf),false);
  const movie=classifyMovieHeader(asf);
  assert.equal(movie.container,"asf");
  assert.equal(movie.playable,false);
  assert.ok(movie.unknown.includes("Duration"));
  assert.equal(classifyMovieHeader(arch),null);
  assert.equal(classifyMovieHeader(Buffer.alloc(64,0x7f)),null);
});

test("classification indexes WebM and keeps unreadable EBML explicit",()=>{
  const movie=classifyMovieHeader(webmFixture());
  assert.equal(movie.container,"webm");
  assert.equal(movie.playable,true);
  assert.equal(movie.width,1920);
  assert.equal(movie.durationSeconds.toFixed(3),"12.345");
  const broken=classifyMovieHeader(Buffer.concat([id("1a45dfa3"),vint(1000),id("4282")]));
  assert.equal(broken.container,"ebml");
  assert.equal(broken.playable,false);
  assert.match(broken.error,/Truncated/);
});