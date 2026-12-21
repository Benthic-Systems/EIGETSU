// SPDX-License-Identifier: GPL-3.0-only
// Runs the unviewed-family inspector functions from app.js in a minimal DOM so
// the wiring (element ids, listing rows, evidence labels) is checked without a
// browser. Synthetic data only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseRigbin} from "../src/rigbin.js";
import {parseKidsdb} from "../src/kidsdb.js";
import {parseKTF2} from "../src/ktf2.js";

const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
const start=app.indexOf("const LIST_PAGE=100;"),end=app.indexOf("const MOVIE_AUDIO_NOTE=");
assert.ok(start>=0&&end>start,"the listing block is present in app.js");
const block=app.slice(start,end);
const inspectorStart=block.indexOf("function showRigbin(");
const inspectorEnd=block.indexOf("// Movie preview");
assert.ok(inspectorStart>=0&&inspectorEnd>inspectorStart,"the unviewed inspectors are present in the listing block");

function element(){
  return {hidden:false,checked:true,value:"",children:[],textContent:"",colSpan:0,
    classList:{remove(){},toggle(){}},
    replaceChildren(...x){this.children=x;},append(...x){this.children.push(...x);},
    addEventListener(){},setAttribute(){},remove(){}};
}
function harness(){
  const elements=new Map(),detailRows=[];
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const node=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text===undefined?"":String(text);n.className=cls;return n;};
  const context={$,node,document:{createTextNode:t=>({text:String(t)}),createElement:tag=>node(tag)},
    details(rows){detailRows.push(...rows);},metrics(){},fmt:String,floatText:String,
    notice(){},size:n=>String(n)+" B"};
  const ui=runInNewContext(block+";({showRigbin,showKidsdb,showKtf2})",context);
  return {ui,$,detailRows};
}

test("unviewed inspectors only use element ids that exist in index.html",()=>{
  const ids=new Set([...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]));
  const used=[...block.slice(inspectorStart,inspectorEnd).matchAll(/\$\("([^"]+)"\)/g)].map(m=>m[1]);
  assert.ok(used.length>0);
  for(const id of used)assert.ok(ids.has(id),"missing element #"+id);
});

test("showRigbin lists float4 records and labels the evidence",()=>{
  const {ui,$,detailRows}=harness();
  const header=Buffer.alloc(32);
  header.write("BGIR",0,"ascii");header.writeUInt32LE(2,4);header.writeUInt32LE(32,8);header.writeUInt32LE(7,12);
  [0.5,0.25,0.125,1].forEach((value,i)=>header.writeFloatLE(value,16+i*4));
  const item={id:"r-1",name:"a.rigbin",size:32,data:parseRigbin(header)};
  ui.showRigbin(item);
  assert.equal($("rigbin-wrap").hidden,false);
  assert.equal($("rigbin-rows").children.length,1);
  assert.equal($("rigbin-rows").children[0].children[0].textContent,"0");
  assert.match($("rigbin-summary").textContent,/1 record/);
  assert.match($("rigbin-summary").textContent,/Strongly supported/);
  assert.ok(detailRows.some(([label,value])=>label==="Semantics"&&value.startsWith("Hypothesis")));
});

test("showKidsdb lists INGK records with offsets and object ids",()=>{
  const {ui,$,detailRows}=harness();
  const bytes=Buffer.alloc(32+16+16);
  bytes.write("_RGK0000",0,"ascii");
  bytes.writeUInt32LE(32,8);bytes.writeUInt32LE(10,12);bytes.writeUInt32LE(2,16);
  bytes.writeUInt32LE(1,20);bytes.writeUInt32LE(0,24);bytes.writeUInt32LE(bytes.length,28);
  for(let i=0;i<2;i++){
    const at=32+i*16;
    bytes.write("INGK0000",at,"ascii");bytes.writeUInt32LE(16,at+8);bytes.writeUInt32LE(0x102e0433+i,at+12);
  }
  const item={id:"k-1",name:"a.kidsrender",size:bytes.length,data:parseKidsdb(bytes)};
  ui.showKidsdb(item);
  assert.equal($("kidsdb-wrap").hidden,false);
  assert.equal($("kidsdb-rows").children.length,2);
  assert.equal($("kidsdb-rows").children[1].children[1].textContent,"0x30");
  assert.equal($("kidsdb-rows").children[1].children[3].textContent,"0x102e0434");
  assert.match($("kidsdb-summary").textContent,/2 INGK records/);
  assert.ok(detailRows.some(([label,value])=>label==="Payload grammar"&&value.startsWith("Hypothesis")));
});

test("showKtf2 summarises the 2FTK header and _MHK0100 block",()=>{
  const {ui,$,detailRows}=harness();
  const block=Buffer.alloc(24+8);
  block.write("_MHK0100",0,"ascii");block.writeUInt32LE(10,8);block.writeUInt32LE(block.length,12);
  block.writeUInt16LE(16,16);block.writeUInt16LE(16,18);block.writeFloatLE(500,20);
  block.writeUInt32LE(2,24);
  const bytes=Buffer.alloc(32+block.length);
  bytes.write("2FTK0000",0,"ascii");bytes.writeUInt32LE(10,8);bytes.writeUInt32LE(bytes.length,12);
  bytes.writeUInt32LE(32,28);block.copy(bytes,32);
  const item={id:"t-1",name:"a.5b2970fc",size:bytes.length,data:parseKTF2(bytes)};
  ui.showKtf2(item);
  assert.equal($("ktf2-wrap").hidden,false);
  assert.equal($("ktf2-rows").children.length,14);
  assert.match($("ktf2-summary").textContent,/Strongly supported/);
  assert.ok(detailRows.some(([label,value])=>label==="Block meaning"&&value==="Unknown"));
});
