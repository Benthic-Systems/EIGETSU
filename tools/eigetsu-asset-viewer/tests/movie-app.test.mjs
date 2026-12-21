// SPDX-License-Identifier: GPL-3.0-only
// Runs the movie preview block from app.js in a minimal DOM so the wiring
// (element ids, metadata rows, blob URL lifetime) is checked without a browser.
// Synthetic movie descriptors only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
const start=app.indexOf("// Movie preview:"),end=app.indexOf("function show(){");
assert.ok(start>=0&&end>start,"the movie preview block is present in app.js");

function element(){
  return {hidden:false,src:"",textContent:"",dataset:{},children:[],loads:0,
    replaceChildren(...x){this.children=x;},append(...x){this.children.push(...x);},
    addEventListener(){},setAttribute(){},removeAttribute(name){if(name==="src")this.src="";},
    load(){this.loads++;}};
}
function harness(){
  const elements=new Map(),calls=[],listeners=new Map(),detailsRows=[],metricsRows=[];
  let created=0;
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const node=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text===undefined?"":String(text);n.className=cls;return n;};
  const URL={createObjectURL(blob){calls.push(["create",blob]);return "blob:movie-"+(++created);},
    revokeObjectURL(url){calls.push(["revoke",url]);}};
  const window={addEventListener(type,fn){listeners.set(type,fn);}};
  const context={$,node,document:{createElement:tag=>node(tag),createTextNode:t=>({text:String(t)})},
    details(rows){detailsRows.push(...rows);},metrics(rows){metricsRows.push(...rows);},
    fmt:String,size:n=>String(n)+" B",URL,window};
  const ui=runInNewContext(app.slice(start,end)+";({showMovie,releaseMovieUrl,movieSummary,movieDurationLabel,movieKindLabel})",context);
  return {ui,$,calls,listeners,detailsRows,metricsRows};
}
const webm={container:"webm",playable:true,docType:"webm",durationSeconds:12.345,width:1920,height:1080,
  codecId:"V_VP9",trackCount:1,videoTrackCount:1,audioTrackCount:0,unknown:[],warnings:[]};
const asf={container:"asf",playable:false,docType:null,durationSeconds:null,width:null,height:null,
  codecId:null,trackCount:null,videoTrackCount:null,audioTrackCount:null,unknown:["Duration"],warnings:[]};

test("movie preview only uses element ids that exist in index.html",()=>{
  const ids=new Set([...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]));
  const used=[...app.slice(start,end).matchAll(/\$\("([^"]+)"\)/g)].map(m=>m[1]);
  assert.ok(used.length>0);
  for(const id of used)assert.ok(ids.has(id),"missing element #"+id);
});

test("selecting a WebM movie feeds the video element and metadata rows",()=>{
  const {ui,$,detailsRows,metricsRows}=harness();
  const file={name:"4bce0ba6.bin"};
  ui.showMovie({id:"m1",name:"4bce0ba6.bin",size:362000000,file,data:webm});
  assert.equal($("movie-wrap").hidden,false);
  assert.equal($("movie-video").hidden,false);
  assert.equal($("movie-video").src,"blob:movie-1");
  assert.ok($("movie-video").loads>=1);
  assert.equal($("movie-note").textContent,"video only - the game's audio is not in these files");
  assert.equal($("movie-note").dataset.state,"info");
  assert.match($("movie-summary").textContent,/WebM movie · 1920×1080 · 12\.3 s/);
  // Rows are built inside the VM realm, so compare their values, not array identity.
  const row=(rows,label)=>Array.from(rows.find(([name])=>name===label)??[]);
  assert.deepEqual(row(detailsRows,"Resolution"),["Resolution","1920×1080"]);
  assert.deepEqual(row(detailsRows,"Duration"),["Duration","12.3 s"]);
  assert.deepEqual(row(detailsRows,"Audio tracks"),["Audio tracks","0"]);
  assert.deepEqual(row(metricsRows,"Resolution"),["Resolution","1920×1080"]);
});

test("changing the selection revokes the previous blob URL",()=>{
  const {ui,$,calls}=harness();
  ui.showMovie({id:"m1",name:"a.bin",size:10,file:{name:"a.bin"},data:webm});
  ui.showMovie({id:"m2",name:"b.bin",size:10,file:{name:"b.bin"},data:{...webm,width:480,height:270}});
  assert.equal($("movie-video").src,"blob:movie-2");
  const revokes=calls.filter(([kind])=>kind==="revoke").map(([,url])=>url);
  assert.deepEqual(revokes,["blob:movie-1"]);
});

test("ASF/WMV is listed but never handed to the video element",()=>{
  const {ui,$,calls}=harness();
  ui.showMovie({id:"a1",name:"41def5c7.bin",size:56181942,file:{name:"41def5c7.bin"},data:asf});
  assert.equal(calls.filter(([kind])=>kind==="create").length,0);
  assert.equal($("movie-video").hidden,true);
  assert.match($("movie-note").textContent,/not playable in the browser/);
  assert.equal($("movie-note").dataset.state,"warning");
  assert.match($("movie-summary").textContent,/ASF\/WMV movie · resolution Unknown · duration Unknown · not playable/);
});

test("pagehide releases the current movie URL",()=>{
  const {ui,$,calls,listeners}=harness();
  ui.showMovie({id:"m1",name:"a.bin",size:10,file:{name:"a.bin"},data:webm});
  assert.equal(typeof listeners.get("pagehide"),"function");
  listeners.get("pagehide")();
  assert.deepEqual(calls.at(-1),["revoke","blob:movie-1"]);
  assert.equal($("movie-video").src,"");
});

test("a movie from a saved index without its file asks for a reconnect",()=>{
  const {ui,$}=harness();
  ui.showMovie({id:"m1",name:"a.bin",size:10,data:webm});
  assert.equal($("movie-video").hidden,true);
  assert.match($("movie-note").textContent,/Reconnect the game folder/);
});

test("duration labels are bounded and honest",()=>{
  const {ui}=harness();
  assert.equal(ui.movieDurationLabel(5.4054),"5.4 s");
  assert.equal(ui.movieDurationLabel(243.9103),"4 m 03.9 s");
  assert.equal(ui.movieDurationLabel(null),"duration Unknown");
  assert.equal(ui.movieDurationLabel(Number.NaN),"duration Unknown");
});