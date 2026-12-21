// SPDX-License-Identifier: GPL-3.0-only
// Runs the T2a cloth dynamics UI block from app.js in a minimal DOM so the
// toggle, badge, panel, evidence and raw-word wiring is checked without a
// browser. Synthetic ONUN data only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseG1MNuno} from "../src/nuno.js";
import {ClothSim,clothGridEntries,restOverlaySegments,rawSolverRows,CLOTH_EVIDENCE,CLOTH_LABEL_LINES} from "../src/cloth-sim.js";
import {nunoFixture} from "./fixtures.mjs";

const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const start=app.indexOf("// ---- T2a cloth dynamics approximation");
const end=app.indexOf("function showModel(item){");
const listenersStart=app.indexOf("// ---- T2a cloth dynamics controls ----");
const listenersEnd=app.indexOf("// ---- end T2a cloth dynamics controls ----");
assert.ok(start>=0&&end>start,"the T2a cloth dynamics block is present in app.js");
assert.ok(listenersStart>=0&&listenersEnd>listenersStart,"the T2a cloth controls are wired in app.js");

function element(){
  const listeners=new Map();
  return {hidden:false,checked:false,disabled:false,value:"",textContent:"",children:[],
    classList:{remove(){},toggle(){}},
    addEventListener(type,fn){listeners.set(type,fn);},
    dispatch(type){listeners.get(type)?.({type});},
    replaceChildren(...items){this.children=items;},
    append(...items){this.children.push(...items);},
    setAttribute(){},remove(){}};
}

const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b;};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const i32=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b;};
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
function nunoWithGrid({w=2,r=4}={}){
  const records=[];
  for(let i=0;i<w*r;i++){
    const row=Math.floor(i/w),col=i%w;
    records.push(cat(...[col,-row,0].map(f32),...[0,1,0].map(f32),
      i32(col?i-1:-1),i32(col<w-1?i+1:-1),i32(row?i-w:-1),i32(row<r-1?i+w:-1),i32(row<1?1:0)));
  }
  const sub=cat(u16(0),u16(0),u32(0),u32(0),i32(2),i32(0),i32(0),i32(0),i32(0),...records);
  return parseG1MNuno(nunoFixture({sections:[{type:0x00030005,subs:[sub]}]}));
}

function harness(){
  const elements=new Map();
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  for(const [id,value] of [["dynamics-gravity","1"],["dynamics-compliance","40"],["dynamics-damping","0.5"],
    ["dynamics-substeps","4"],["dynamics-iterations","8"]])$(id).value=value;
  const calls=[];
  const viewport={calls,
    setDynamicLineOverlay(key,capacity){calls.push(["allocate",key,capacity]);},
    updateDynamicLineOverlay(key,positions){calls.push(["update",key,positions.length]);},
    setClothDynamicsVisible(visible){calls.push(["visible",visible]);},
    clearClothDynamics(){calls.push(["clear"]);},
    request(){}};
  const node=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text===undefined?"":String(text);n.className=cls;return n;};
  const context={$,node,option:(value,label)=>{const o=element();o.value=String(value);o.textContent=label;return o;},
    fmt:String,viewport,ClothSim,clothGridEntries,restOverlaySegments,rawSolverRows,CLOTH_EVIDENCE,CLOTH_LABEL_LINES,
    shortNumber:String,emptyRow:(columns,text)=>{const row=element();row.text=text;return row;},notice(){},
    cancelAnimationFrame(){},requestAnimationFrame(){return 1;},performance:{now:()=>0}};
  const ui=runInNewContext(app.slice(start,end)+app.slice(listenersStart,listenersEnd)+
    ";({setupClothDynamics,syncClothControls,clearClothDynamics,setAllClothGrids,toggleClothPlay,resetClothDynamics})",context);
  return {ui,$,calls,viewport};
}

test("the dynamics section appears only for a NUNO chunk with grids",()=>{
  const {ui,$}=harness();
  ui.setupClothDynamics(nunoWithGrid());
  assert.equal($("dynamics-section").hidden,false);
  assert.equal($("dynamics-grid").children.length,1);
  assert.equal($("dynamics-labels").children.length,CLOTH_LABEL_LINES.length);
  assert.equal($("dynamics-evidence").children.length,CLOTH_EVIDENCE.length);
  assert.equal($("dynamics-raw-rows").children.length,5,"five header words are listed raw");
  ui.setupClothDynamics(parseG1MNuno(nunoFixture({sections:[]})));
  assert.equal($("dynamics-section").hidden,true);
});

test("the toggle shows the Approx. badge and the panel, and Play starts a preview",()=>{
  const {ui,$,calls}=harness();
  ui.setupClothDynamics(nunoWithGrid());
  assert.equal($("approx-badge").hidden,true,"hidden before the toggle");
  $("dynamics-overlay").checked=true;
  $("dynamics-overlay").dispatch("change");
  assert.equal($("approx-badge").hidden,false,"the badge persists while the toggle is on");
  assert.equal($("dynamics-panel").hidden,false);
  assert.deepEqual(calls.filter(call=>call[0]==="visible"),[["visible",true]]);
  assert.equal($("dynamics-play").disabled,false);
  ui.toggleClothPlay();
  assert.equal($("dynamics-play").textContent,"Pause");
  $("dynamics-overlay").checked=false;
  $("dynamics-overlay").dispatch("change");
  assert.equal($("approx-badge").hidden,true);
  assert.equal($("dynamics-panel").hidden,true);
  assert.equal($("dynamics-play").textContent,"Play");
});

test("all grids at rest disables the simulation and draws every grid",()=>{
  const {ui,$,calls}=harness();
  ui.setupClothDynamics(nunoWithGrid());
  $("dynamics-overlay").checked=true;
  $("dynamics-overlay").dispatch("change");
  ui.setAllClothGrids(true);
  assert.equal($("dynamics-all-grids").checked,true);
  assert.equal($("dynamics-play").disabled,true);
  assert.equal($("dynamics-grid").disabled,true);
  assert.match($("dynamics-status").textContent,/All grids at rest/);
  assert.ok(calls.some(call=>call[0]==="allocate"&&call[1]==="dynamics"));
  ui.setAllClothGrids(false);
  assert.equal($("dynamics-play").disabled,false);
});

test("raw solver words are read-only and never labelled with a physical name",()=>{
  const {ui,$}=harness();
  ui.setupClothDynamics(nunoWithGrid());
  const rows=$("dynamics-raw-rows").children;
  assert.equal(rows.length,5);
  for(const row of rows){
    assert.equal(row.children.length,5,"offset, raw, f32, u32, meaning");
    assert.equal(row.children[4].textContent,"Unknown");
  }
});

test("a paused preview uploads its rest geometry before playback",()=>{
  const {ui,calls}=harness();
  ui.setupClothDynamics(nunoWithGrid());
  const upload=calls.find(call=>call[0]==="update"&&call[1]==="dynamics");
  assert.ok(upload&&upload[2]>0,"rest edges are uploaded during setup");
});
