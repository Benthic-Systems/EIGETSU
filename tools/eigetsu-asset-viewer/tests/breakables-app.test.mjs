// SPDX-License-Identifier: GPL-3.0-only
// Runs the breakable preview functions from app.js in a minimal DOM so the
// wiring (element ids, listing rows and collision handoff) is checked without
// a browser. Synthetic data only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseG1M,estimateG1MPreviewBytes} from "../src/formats.js";
import {entryCollisionShapes} from "../src/g1cox.js";
import {g1m} from "./fixtures.mjs";

const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
const start=app.indexOf("const LIST_PAGE=100;"),end=app.indexOf("const KTSR_LIST_LIMIT=100;");
assert.ok(start>=0&&end>start,"the breakable preview block is present in app.js");

function element(){
  return {hidden:false,checked:true,value:"",children:[],textContent:"",colSpan:0,
    classList:{remove(){},toggle(){}},
    replaceChildren(...x){this.children=x;},append(...x){this.children.push(...x);},
    addEventListener(){},setAttribute(){},remove(){}};
}
function harness(){
  const elements=new Map(),collision=[],models=[];
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const node=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text===undefined?"":String(text);n.className=cls;return n;};
  const viewport={grid:true,setCollisionShapes(s){collision.push(s);},setCollisionVisible(){},
    frameCollision(){},setModel(m){models.push(m);}};
  const context={$,node,document:{createTextNode:t=>({text:String(t)}),createElement:tag=>node(tag)},
    details(){},metrics(){},fmt:String,fmtVector:v=>v.join(","),floatText:String,notice(){},
    viewError(e){throw Error(e);},ensureViewport:()=>viewport,viewport,library:[],updateResearchFieldCounts(){},
    size:n=>String(n)+" B",option:(value,label)=>{const o=element();o.value=String(value);o.textContent=label;return o;},
    parseG1M,estimateG1MPreviewBytes,entryCollisionShapes,sessionUsage:()=>0,MAX_SESSION:1000000,collisionShapes:null,collisionItemId:null,collisionModelId:null,
    showModel(item){models.push(item);}};
  const ui=runInNewContext(app.slice(start,end)+";({showG1MX,showG1P,showG1COX,g1mxView})",context);
  return {ui,$,collision,models};
}

test("breakable previews only use element ids that exist in index.html",()=>{
  const ids=new Set([...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]));
  const used=[...app.slice(start,end).matchAll(/\$\("([^"]+)"\)/g)].map(m=>m[1]);
  assert.ok(used.length>0);
  for(const id of used)assert.ok(ids.has(id),"missing element #"+id);
});

test("showG1MX previews an embedded model and keeps the entry selector",()=>{
  const {ui,$,models}=harness();
  const bytes=g1m();
  const item={id:"pack-1",name:"pack.g1mx",size:bytes.length,
    data:{models:[{index:0,version:"9300",size:bytes.length,view:new DataView(new Uint8Array(bytes).buffer)}]}};
  ui.showG1MX(item);
  assert.equal($("g1mx-entry-label").hidden,false);
  assert.equal($("g1mx-entry").value,"0");
  assert.equal($("g1mx-entry").children.length,1);
  assert.equal(models.length,1);
  assert.equal(models[0].kind,"model");
  assert.equal(models[0].data.submeshes.length,1);
  assert.equal(models[0].name,"pack.g1mx · model 0");
});

test("showG1P lists every word and paged record table",()=>{
  const {ui,$}=harness();
  const words=Array.from({length:12},(_,i)=>({index:i,hex:"0x00000000",f32:i===1?-980:0,u32:i===6?10:0}));
  const item={id:"p-1",name:"a.g1p",size:100,data:{
    sp:{words},
    ep:{count:2,records:[{position:[1,2,3],kind:1,noModel:0,secondIndex:0},{position:[4,5,6],kind:0,noModel:1,secondIndex:1}]},
    jp:{count:1,records:[{a:1,b:2,vector:[0.5,0,0]}]},
    gp:{count:2,records:[{value:0},{value:1}]},warnings:[]}};
  ui.showG1P(item);
  assert.equal($("g1p-wrap").hidden,false);
  assert.equal($("g1p-sp-rows").children.length,12);
  assert.equal($("g1p-ep-rows").children.length,2);
  assert.equal($("g1p-jp-rows").children.length,1);
  assert.equal($("g1p-gp-rows").children.length,2);
  assert.match($("g1p-summary").textContent,/2 part records/);
  assert.match($("g1p-note").textContent,/-980/);
  assert.match($("g1p-note").textContent,/gravity-like/);
});

test("showG1COX hands transformed shapes to the collision overlay",()=>{
  const {ui,$,collision}=harness();
  const blob={shapes:[{type:"box",center:[0,0,0],rotation:[[1,0,0],[0,1,0],[0,0,1]],extents:[1,1,1]}]};
  const entries=[0,1].map(index=>({index,offset:0,flags:0,span:100,position:[index,2,3],
    quaternion:[0,0,0,1],identity:true,blob,error:"",variant:"Primitive",subtype:0,shapeCount:1}));
  const item={id:"c-1",name:"a.g1cox",size:200,data:{entries,entryCount:2,flags:0,
    counts:{hulls:0,primitives:2,failed:0},warnings:[]}};
  ui.showG1COX(item);
  assert.equal($("g1cox-wrap").hidden,false);
  assert.equal($("g1cox-rows").children.length,2);
  assert.equal($("model-canvas").hidden,false);
  const shapes=collision.at(-1);
  assert.equal(shapes.length,2);
  assert.deepEqual(shapes[0].center,[0,2,3]);
  assert.deepEqual(shapes[1].center,[1,2,3]);
  assert.equal($("collision-controls").hidden,false);
});

test("model pack caches decoded geometry within the session budget",()=>{
  const {ui}=harness(),bytes=g1m();
  const item={name:"pack.g1mx",cost:bytes.length};
  const entry={size:bytes.length,view:new DataView(new Uint8Array(bytes).buffer)};
  const view=ui.g1mxView(item,0,entry);
  assert.equal(ui.g1mxView(item,0,entry),view);
  assert.ok(item.cost>bytes.length);
});

test("new preview formats are hashed for catalog matching",()=>{
  const hashLine=app.match(/const sha256=.*?await hashAssetBytes\(ext,bytes\);/)?.[0];
  assert.ok(hashLine);
  for(const ext of ["g1mx","g1p","g1cox"])assert.ok(hashLine.includes('"'+ext+'"'));
});

test("G1MX pack selection keeps the embedded model exports disabled",()=>{
  const start=app.indexOf("function syncModelExports("),end=app.indexOf("function showModel(",start);
  assert.ok(start>=0&&end>start,"model export availability controller is present");
  let selected={kind:"model-pack"};
  const elements=new Map();
  const $=id=>{if(!elements.has(id))elements.set(id,{disabled:false,textContent:""});return elements.get(id);};
  const sync=runInNewContext(app.slice(start,end)+";syncModelExports",{selected:()=>selected,$});
  const embedded={kind:"model",data:{submeshes:[{}]}};
  sync(embedded);
  for(const id of ["obj-export","gltf-export","dae-export","fbx-export"])assert.equal($(id).disabled,true);
  assert.match($("model-export-availability").textContent,/G1MX packs are unsupported/);
  selected=embedded;
  sync(embedded);
  for(const id of ["obj-export","gltf-export","dae-export","fbx-export"])assert.equal($(id).disabled,false);
});
