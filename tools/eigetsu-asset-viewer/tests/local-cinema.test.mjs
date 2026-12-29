// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createLocalCinema} from "../src/local-cinema.js";
import {captionAt, createWishCaptionController, resolveWishCaptions} from "../src/wish-captions.js";
import {manifest} from "../src/wish-caption-manifest.js";
import {localCinematicLabel} from "../src/catalog.js";

function fixture() {
  const listeners = new Map(), elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      hidden: true, value: "", paused: true, currentTime: 0, duration: 20,
      classList: {toggle() {}}, setAttribute() {},
      addEventListener(name, fn) { listeners.set(id + ":" + name, fn); },
      pause() { this.paused = true; },
      play() { this.paused = false; return Promise.resolve(); },
      replaceChildren() {}
    });
    return elements.get(id);
  }
  const root = {querySelector: s => element(s.slice(1)), querySelectorAll: () => [], classList: {toggle() {}}};
  const stored = new Map();
  const storage = {getItem: k => stored.get(k), setItem: (k,v) => stored.set(k,v)};
  const player = createLocalCinema(root, storage);
  return {player, element, fire: (id, event, value) => listeners.get(id + ":" + event)({target:{value}}), stored};
}
test("local cinematic mode, seek, volume and close", () => {
  const {player,element,fire,stored} = fixture();
  player.open({});
  assert.equal(element("local-cinema-dock").hidden, false);
  fire("local-cinema-mode","change","classic");
  assert.equal(element("movie-video").controls, true);
  assert.equal(element("local-cinema-dock").hidden, true);
  fire("local-cinema-mode","change","unified");
  fire("local-cinema-seek","input","8");
  assert.equal(element("movie-video").currentTime, 8);
  fire("local-cinema-volume","input","30");
  assert.equal(element("movie-video").volume, 0.3);
  assert.equal(JSON.parse(stored.get("eigetsu.local-cinema.v1")).volume, 0.3);
  player.close();
  assert.equal(element("local-cinema-options").hidden, true);
  assert.equal(element("movie-video").paused, true);
});
test("catalog label carries the user-audited ID and hash without timing", () => {
  const label = localCinematicLabel;
  assert.ok(label);
  assert.equal(label.sha256, "72c87e7f10fc8742f1aa630ffb26b5dfc883005cf6c508df6cf66591c7fade28");
  assert.equal(label.fileId, "da4428a1");
});
test("all local player elements are present in the viewer", async () => {
  const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../src/local-cinema.js", import.meta.url), "utf8");
  for (const [,id] of js.matchAll(/q\("([^"]+)"\)/g)) assert.ok(html.includes('id="' + id + '"'), id);
});


test("timed captions clear in gaps and at exact cue boundaries", () => {
  const cues=[{start:2,end:4,text:"synthetic one"},{start:5,end:7,text:"synthetic two"}];
  assert.equal(captionAt(cues,1),null);
  assert.equal(captionAt(cues,2).text,"synthetic one");
  assert.equal(captionAt(cues,4),null);
  assert.equal(captionAt(cues,5).text,"synthetic two");
  assert.equal(captionAt(cues,7),null);
});

test("caption controller tracks user seek, toggle, cancel, and stale async loads", async () => {
  const listeners=new Map(), video={currentTime:0,addEventListener(name,fn){listeners.set(name,fn);}};
  const output={textContent:""}, status={textContent:""};
  let settleFirst;
  const resolve=(movie)=>movie===1?new Promise(resolve=>{settleFirst=resolve;}):Promise.resolve({status:"observed",cues:[{start:4,end:6,text:"synthetic current"}],uncertaintySeconds:.06});
  const controller=createWishCaptionController({video,output,status,resolve});
  const stale=controller.load(1,{});
  const current=await controller.load(2,{});
  assert.equal(current.status,"observed");
  video.currentTime=3;listeners.get("seeking")();assert.equal(output.textContent,"");
  video.currentTime=5;listeners.get("timeupdate")();assert.equal(output.textContent,"synthetic current");
  controller.setEnabled(false);assert.equal(output.textContent,"");
  controller.setEnabled(true);assert.equal(output.textContent,"synthetic current");
  settleFirst({status:"observed",cues:[{start:0,end:10,text:"stale synthetic"}],uncertaintySeconds:.06});
  assert.equal((await stale).status,"stale");assert.equal(output.textContent,"synthetic current");
  controller.cancel();assert.equal(output.textContent,"");
});

test("timed caption resolver gates both exact hashes and resolves only synthetic cue text", async () => {
  const entries=[];entries[manifest.captionGroup]={language:"ja"};entries[manifest.captionGroup+1]={language:"en"};
  const parser={
    openSource:file=>file,
    async openArchive(){return {entries,async readEntry(entry){return entry.language;}};},
    parseResource:language=>({count:600,strings:Array(600).fill("Synthetic caption fixture")})
  };
  const movie={hash:manifest.movieSha256}, archive={hash:manifest.archiveSha256}, wrong={hash:"0".repeat(64)};
  const hashFile=async file=>file.hash;
  assert.equal((await resolveWishCaptions(wrong,archive,parser,hashFile)).status,"movie-mismatch");
  assert.equal((await resolveWishCaptions(movie,wrong,parser,hashFile)).status,"archive-mismatch");
  const result=await resolveWishCaptions(movie,archive,parser,hashFile);
  assert.equal(result.status,"observed");assert.equal(result.cues.length,8);
  assert.ok(result.cues.every(cue=>cue.text==="Synthetic caption fixture"));
});

test("caption integration has no embedded dialogue and is packaged as browser source", async () => {
  const html=await readFile(new URL("../src/index.html",import.meta.url),"utf8");
  const source=await readFile(new URL("../src/wish-captions.js",import.meta.url),"utf8");
  const registry=await readFile(new URL("../tools/modules.mjs",import.meta.url),"utf8");
  assert.match(html,/local-cinema-caption-file/);
  assert.match(html,/English timed captions/);
  assert.doesNotMatch(source,/cue\.text|captions\s*:\s*\[/u);
  assert.match(await readFile(new URL("../src/wish-caption-worker.js",import.meta.url),"utf8"), /importScripts\(['"]\.\/dialogue-arch-core\.js['"]\)/);
  for(const file of ["dialogue-arch-core.js","wish-captions.js","wish-caption-manifest.js","wish-caption-worker.js"]) assert.ok(registry.includes(file), file);
});


await import("../src/dialogue-arch-core.js");
const DialogueArch = globalThis.DialogueArch;

function makeTextTable(strings, {recordSize=4,field8=0,field12=0}={}) {
  const count = strings.length;
  const encoder = new TextEncoder();
  const encoded = strings.map(str => encoder.encode(str));
  const stringBytes = encoded.reduce((n,b)=>n+b.length+1,0);
  const tableBytes = count * recordSize;
  const total = 16 + tableBytes + stringBytes;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, count, true);
  view.setUint32(4, stringBytes, true);
  view.setUint32(8, field8, true);
  view.setUint32(12, field12, true);
  let strAt = 16 + tableBytes;
  for (let i=0;i<count;i++) {
    const recAt = 16 + i*recordSize;
    const ptr = strAt - recAt;
    view.setUint32(recAt, ptr >>> 0, true);
    out.set(encoded[i], strAt);
    out[strAt + encoded[i].length] = 0;
    strAt += encoded[i].length + 1;
  }
  if (strAt !== total) throw new Error("size mismatch");
  return out;
}

function makeArch(entries) {
  const maxIndex = entries.reduce((m,e)=>Math.max(m,e.index), -1);
  const count = maxIndex + 1;
  const headerSize = 0x20;
  const indexOffset = headerSize + entries.reduce((n,e)=>n+e.bytes.length,0);
  const total = indexOffset + count * 32;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out.set([0x41,0x52,0x43,0x48], 0);
  view.setUint32(4, 1, true);
  view.setUint32(0x14, count, true);
  view.setUint32(0x18, indexOffset, true);
  let payloadAt = headerSize;
  const placed = new Map();
  for (const e of entries) {
    out.set(e.bytes, payloadAt);
    placed.set(e.index, {offset: payloadAt, size: e.bytes.length});
    payloadAt += e.bytes.length;
  }
  for (let i=0;i<count;i++) {
    const at = indexOffset + i*32;
    const info = placed.get(i) || {offset: headerSize, size: 0};
    view.setUint32(at, i >>> 0, true);
    view.setUint32(at+4, 0, true);
    view.setUint32(at+8, 0, true);
    view.setUint32(at+12, 0, true);
    view.setUint32(at+16, info.size >>> 0, true);
    view.setUint32(at+20, 0, true);
    view.setUint32(at+24, info.offset >>> 0, true);
    view.setUint32(at+28, 0, true);
  }
  return out;
}

function makeSyntheticCaptionArchive() {
  const jaStrings = Array.from({length: 600}, (_,i) => "JA_" + i);
  const enStrings = Array.from({length: 600}, (_,i) => "EN_" + i);
  for (const cue of manifest.cues) {
    jaStrings[cue.row] = "SYNTH_JA_" + cue.id;
    enStrings[cue.row] = "Synthetic caption " + cue.id;
  }
  const ja = makeTextTable(jaStrings);
  const en = makeTextTable(enStrings);
  const arch = makeArch([
    {index: manifest.captionGroup, bytes: ja},
    {index: manifest.captionGroup + 1, bytes: en},
  ]);
  return {arch, jaStrings, enStrings};
}

test("synthetic ARCH parser end-to-end resolves observed captions for exact hashes", async () => {
  const {arch} = makeSyntheticCaptionArchive();
  const movie = new Blob(["synthetic-movie"]);
  const archive = new Blob([arch]);
  const hashes = new Map([[movie, manifest.movieSha256], [archive, manifest.archiveSha256]]);
  const result = await resolveWishCaptions(movie, archive, DialogueArch, async file => hashes.get(file) || "0".repeat(64));
  assert.equal(result.status, "observed");
  assert.equal(result.cues.length, 8);
  assert.equal(result.uncertaintySeconds, manifest.uncertaintySeconds);
  assert.deepEqual(result.cues.map(c => ({id:c.id, row:c.row, start:c.start, end:c.end, text:c.text})), manifest.cues.map(c => ({
    id:c.id,row:c.row,start:c.start,end:c.end,text:"Synthetic caption " + c.id
  })));
  assert.ok(result.cues.every(c => c.text.startsWith("Synthetic caption ")));
  assert.equal(result.cues[0].start, manifest.cues[0].start);
  assert.equal(result.cues.at(-1).end, manifest.cues.at(-1).end);
});

test("synthetic ARCH parser rejects hash mismatch and unreadable/missing caption records", async () => {
  const {arch, enStrings} = makeSyntheticCaptionArchive();
  const movie = new Blob(["synthetic-movie"]);
  const archive = new Blob([arch]);
  const okHashes = async file => file === movie ? manifest.movieSha256 : manifest.archiveSha256;
  assert.equal((await resolveWishCaptions(new Blob(["other"]), archive, DialogueArch, async () => "bad")).status, "movie-mismatch");
  assert.equal((await resolveWishCaptions(movie, new Blob(["other"]), DialogueArch, async (f) => f===movie?manifest.movieSha256:"bad")).status, "archive-mismatch");

  const missing = [...enStrings];
  missing[manifest.cues[0].row] = "";
  const badArch = makeArch([
    {index: manifest.captionGroup, bytes: makeTextTable(Array.from({length:600},(_,i)=>"J"+i))},
    {index: manifest.captionGroup + 1, bytes: makeTextTable(missing)},
  ]);
  assert.equal((await resolveWishCaptions(movie, new Blob([badArch]), DialogueArch, okHashes)).status, "caption-missing");

  const mismatchArch = makeArch([
    {index: manifest.captionGroup, bytes: makeTextTable(Array.from({length:600},(_,i)=>"J"+i))},
    {index: manifest.captionGroup + 1, bytes: makeTextTable(Array.from({length:599},(_,i)=>"E"+i))},
  ]);
  assert.equal((await resolveWishCaptions(movie, new Blob([mismatchArch]), DialogueArch, okHashes)).status, "caption-unreadable");

  assert.equal((await resolveWishCaptions(movie, new Blob([new Uint8Array([1,2,3])]), DialogueArch, okHashes)).status, "caption-unreadable");
});

test("caption controller cancels stale async loads and does not overwrite prompt", async () => {
  const listeners=new Map(), video={currentTime:0,addEventListener(name,fn){listeners.set(name,fn);}};
  const output={textContent:"", hidden:true}, status={textContent:""};
  let resolveFirst, resolveSecond;
  const first = new Promise(r=>{resolveFirst=r;});
  const second = new Promise(r=>{resolveSecond=r;});
  let calls = 0;
  const resolve = () => (++calls === 1 ? first : second);
  const controller=createWishCaptionController({video,output,status,resolve});

  const p1 = controller.load({name:"m"}, {name:"a"});
  assert.equal(status.textContent, "Checking local file identity.");
  const p2 = controller.load({name:"m2"}, {name:"a2"});
  assert.equal(status.textContent, "Checking local file identity.");
  resolveSecond({status:"observed",cues:[{start:1,end:2,text:"current"}],uncertaintySeconds:.06});
  const r2 = await p2;
  assert.equal(r2.status, "observed");
  assert.equal(status.textContent, "English timed captions ready (observed runtime; ±0.06 s).");
  video.currentTime = 1.5; listeners.get("timeupdate")(); assert.equal(output.textContent, "current");
  resolveFirst({status:"observed",cues:[{start:1,end:2,text:"STALE"}],uncertaintySeconds:.06});
  const r1 = await p1;
  assert.equal(r1.status, "stale");
  assert.equal(output.textContent, "current");
  assert.equal(status.textContent, "English timed captions ready (observed runtime; ±0.06 s).");

  controller.cancel("Choose a local dialogue archive for English timed captions.");
  assert.equal(status.textContent, "Choose a local dialogue archive for English timed captions.");
  assert.equal(output.textContent, "");
  assert.equal(output.hidden, true);
});
