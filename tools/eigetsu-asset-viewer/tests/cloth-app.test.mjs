// SPDX-License-Identifier: GPL-3.0-only
// Runs the T2a cloth dynamics UI block from app.js in a minimal DOM so the
// toggle, badge, panel, evidence and raw-word wiring is checked without a
// browser. Synthetic ONUN data only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseG1MNuno} from "../src/nuno.js";
import {ClothSim,clothGridEntries,restOverlaySegments,rawSolverRows,CLOTH_EVIDENCE,CLOTH_LABEL_LINES,DERIVED_CONSTRAINTS,COLLISION_EVIDENCE,gridMedianRestLength} from "../src/cloth-sim.js";
import {ANCHOR_MODES,anchorMode,parentAnchorMatrix,perNodeRecordRows,perNodeRecordSummary,PER_NODE_EVIDENCE} from "../src/cloth-anchor.js";
import {collColliderShapes} from "../src/coll.js";
import {nunoFixture} from "./fixtures.mjs";

const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const start=app.indexOf("// ---- T2a cloth dynamics approximation");
const end=app.indexOf("function showModel(item");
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
function nunoWithGrid({w=2,r=4,mapping=null,distance=false}={}){
  const records=[];
  for(let i=0;i<w*r;i++){
    const row=Math.floor(i/w),col=i%w;
    records.push(cat(...[col,-row,0].map(f32),...[0,1,0].map(f32),
      i32(col?i-1:-1),i32(col<w-1?i+1:-1),i32(row?i-w:-1),i32(row<r-1?i+w:-1),i32(row<1?1:0)));
  }
  // V 32-byte per-node records: weights, count field, four index bytes, zeros.
  const skin=[];
  for(let i=0;i<w*r;i++) skin.push(cat(f32(1),f32(0),f32(0),f32(0),u32(1),Buffer.from([0,0,0,0]),Buffer.alloc(8)));
  // Optional stored distance records {node, anchor, d} for every free node.
  const tail=[];
  if(distance) for(let k=0;k<w*r-w;k++){
    const n=w+k;
    tail.push(u32(n),u32(n%w),f32(1+Math.floor(n/w)-1));
  }
  const sub=cat(u16(0),u16(0),u32(0),u32(0),i32(2),i32(0),i32(0),i32(0),i32(0),...records,...skin,...tail);
  return parseG1MNuno(nunoFixture({sections:[{type:0x00030005,subs:[sub]}]}),mapping?{mapping}:{});
}

function harness(){
  const elements=new Map();
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  for(const [id,value] of [["dynamics-gravity","1"],["dynamics-compliance","40"],["dynamics-damping","0.5"],
    ["dynamics-substeps","4"],["dynamics-iterations","8"],["dynamics-anchoring","static"]])$(id).value=value;
  const calls=[],notices=[];
  const identity=new Float64Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  const viewport={calls,bindWorlds:[identity],skinWorlds:[identity],
    setDynamicLineOverlay(key,capacity){calls.push(["allocate",key,capacity]);},
    updateDynamicLineOverlay(key,positions){calls.push(["update",key,positions.length]);},
    setClothDynamicsVisible(visible){calls.push(["visible",visible]);},
    clearClothDynamics(){calls.push(["clear"]);},
    request(){}};
  const node=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text===undefined?"":String(text);n.className=cls;return n;};
  const context={$,node,option:(value,label)=>{const o=element();o.value=String(value);o.textContent=label;return o;},
    fmt:String,viewport,ClothSim,clothGridEntries,restOverlaySegments,rawSolverRows,CLOTH_EVIDENCE,CLOTH_LABEL_LINES,DERIVED_CONSTRAINTS,COLLISION_EVIDENCE,collColliderShapes,gridMedianRestLength,
    ANCHOR_MODES,anchorMode,parentAnchorMatrix,perNodeRecordRows,perNodeRecordSummary,PER_NODE_EVIDENCE,
    shortNumber:String,emptyRow:(columns,text)=>{const row=element();row.text=text;return row;},notice(message){notices.push(message);},
    cancelAnimationFrame(){},requestAnimationFrame(){return 1;},performance:{now:()=>0}};
  const ui=runInNewContext(app.slice(start,end)+app.slice(listenersStart,listenersEnd)+
    ";({setupClothDynamics,syncClothControls,clearClothDynamics,setAllClothGrids,toggleClothPlay,resetClothDynamics,currentSim:()=>clothDynamics?.sim})",context);
  return {ui,$,calls,viewport,notices};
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

const clothDynamicsOf = ui => ui.currentSim();
test("the anchoring selector is labelled and switches the mode",()=>{
  const {ui,$}=harness();
  ui.setupClothDynamics(nunoWithGrid({mapping:Uint16Array.of(0)}));
  const sim=clothDynamicsOf(ui);
  assert.match($("dynamics-anchoring-note").textContent,/Static pins/);
  assert.match($("dynamics-anchoring-note").textContent,/Viewer-defined/);
  $("dynamics-anchoring").value="parent";
  $("dynamics-anchoring").dispatch("change");
  assert.match($("dynamics-anchoring-note").textContent,/Parent-bone following \(approximation\)/);
  assert.match($("dynamics-anchoring-note").textContent,/Strongly supported/);
  assert.equal(sim.anchorMode,"parent");
  // The per-node option is labelled Unknown and never becomes a solver mode.
  $("dynamics-anchoring").value="per-node";
  $("dynamics-anchoring").dispatch("change");
  assert.match($("dynamics-anchoring-note").textContent,/index space is Unknown/);
  assert.equal(sim.anchorMode,"parent");
});

test("per-node records are listed read-only with evidence labels",()=>{
  const {ui,$}=harness();
  ui.setupClothDynamics(nunoWithGrid({w:2,r:4}));
  assert.equal($("dynamics-record-rows").children.length,8,"one row per node");
  for(const row of $("dynamics-record-rows").children) assert.equal(row.children.length,4);
  assert.equal($("dynamics-records-note").children.length,PER_NODE_EVIDENCE.length);
  const summary=$("dynamics-records-summary").textContent;
  assert.match(summary,/8 records/);
  assert.match(summary,/index space Unknown/);
});

test("parent anchoring reports an unresolved bone and prevents playback",()=>{
  const {ui,$,viewport}=harness();
  viewport.bindWorlds=null;
  ui.setupClothDynamics(nunoWithGrid({mapping:Uint16Array.of(0)}));
  $("dynamics-overlay").checked=true;
  $("dynamics-overlay").dispatch("change");
  $("dynamics-anchoring").value="parent";
  $("dynamics-anchoring").dispatch("change");
  assert.match($("dynamics-anchoring-note").textContent,/Parent bone unavailable/);
  assert.equal($("dynamics-play").disabled,true);
  ui.toggleClothPlay();
  assert.notEqual($("dynamics-play").textContent,"Pause");
});

test("C3 constraint toggles are independent, off by default and labelled Viewer-defined",()=>{
  const {ui,$}=harness();
  ui.setupClothDynamics(nunoWithGrid());
  const sim=clothDynamicsOf(ui);
  for(const id of ["dynamics-shear","dynamics-bend","dynamics-tethers"])
    assert.equal($(id).checked,false,id+" is off by default");
  assert.deepEqual(sim.constraintSummary(),{structural:sim.edgeCount,shear:0,bend:0,tethers:0});
  const note=$("dynamics-derived-note").children.map(row=>row.textContent).join(" ");
  for(const phrase of ["Viewer-defined","Derived diagonal shear","Derived long-range bend","triangle inequality","never a stiffness"])
    assert.ok(note.includes(phrase),"missing note phrase: "+phrase);
  $("dynamics-shear").checked=true;$("dynamics-shear").dispatch("change");
  assert.deepEqual(sim.constraintSummary(),{structural:sim.edgeCount,shear:6,bend:0,tethers:0});
  $("dynamics-bend").checked=true;$("dynamics-bend").dispatch("change");
  assert.deepEqual(sim.constraintSummary(),{structural:sim.edgeCount,shear:6,bend:4,tethers:0});
  $("dynamics-shear").checked=false;$("dynamics-shear").dispatch("change");
  assert.deepEqual(sim.constraintSummary(),{structural:sim.edgeCount,shear:0,bend:4,tethers:0});
});

test("COLL collision is an independent experimental toggle, off by default",()=>{
  const {ui,$}=harness();
  const identity=new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  const coll={sets:[{primitives:[{type:6,scale:[2,2,2,0],world:identity,boneId:0,local:0}]}]};
  ui.setupClothDynamics(nunoWithGrid(),coll);
  $("dynamics-overlay").checked=true;$("dynamics-overlay").dispatch("change");
  assert.equal($("dynamics-collision").checked,false,"off by default");
  assert.equal($("dynamics-collision").disabled,false);
  assert.match($("dynamics-collision-summary").textContent,/1 sphere/);
  const sim=ui.currentSim();
  assert.equal(sim.colliderCount,1);
  assert.equal(sim.collisionEnabled,false);
  $("dynamics-collision").checked=true;$("dynamics-collision").dispatch("change");
  assert.equal(sim.collisionEnabled,true);
  // The other optional toggles are unaffected.
  assert.deepEqual([$("dynamics-shear").checked,$("dynamics-bend").checked,$("dynamics-tethers").checked],[false,false,false]);
  $("dynamics-collision").checked=false;$("dynamics-collision").dispatch("change");
  assert.equal(sim.collisionEnabled,false);
  const note=$("dynamics-collision-note").children.map(row=>row.textContent).join(" ");
  assert.match(note,/Viewer-defined/);
  assert.match(note,/No restitution/);
  // Without COLL sphere/capsule primitives the toggle is disabled and says so.
  ui.setupClothDynamics(nunoWithGrid());
  $("dynamics-overlay").checked=true;$("dynamics-overlay").dispatch("change");
  assert.equal($("dynamics-collision").disabled,true);
  assert.match($("dynamics-collision-summary").textContent,/No COLL sphere or capsule/);
});

test("collision guard errors clear the toggle and restore rejected solver settings",()=>{
  const {ui,$,notices}=harness();
  const identity=new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  ui.setupClothDynamics(nunoWithGrid(),{sets:[{primitives:[{type:6,scale:[2,2,2,0],world:identity}]}]});
  $("dynamics-overlay").checked=true;$("dynamics-overlay").dispatch("change");
  const sim=ui.currentSim(),enable=sim.setCollisionEnabled.bind(sim);
  sim.setCollisionEnabled=value=>{if(value)throw new Error("Collision workload exceeds limit.");return enable(value);};
  $("dynamics-collision").checked=true;$("dynamics-collision").dispatch("change");
  assert.equal($("dynamics-collision").checked,false);
  assert.equal(sim.collisionEnabled,false);
  assert.match(notices.at(-1),/Collision workload/);
  const old=sim.params.substeps;
  sim.setParameters=()=>{throw new Error("Collision workload exceeds limit.");};
  $("dynamics-substeps").value="99";$("dynamics-substeps").dispatch("input");
  assert.equal($("dynamics-substeps").value,String(old));
  assert.match(notices.at(-1),/Collision workload/);
});
test("stored distance records are listed read-only and feed only the tether toggle",()=>{
  const {ui,$}=harness();
  ui.setupClothDynamics(nunoWithGrid({w:2,r:4,distance:true}));
  const rows=$("dynamics-distance-rows").children;
  assert.equal(rows.length,6,"one row per free node");
  for(const row of rows) assert.equal(row.children.length,5);
  assert.match($("dynamics-distances-summary").textContent,/records/);
  assert.match($("dynamics-distances-note").children.map(row=>row.textContent).join(" "),/triangle inequality/);
  const sim=clothDynamicsOf(ui);
  assert.equal(sim.constraintSummary().tethers,0,"the tether stays off by default");
  $("dynamics-tethers").checked=true;$("dynamics-tethers").dispatch("change");
  assert.equal(sim.constraintSummary().tethers,6);
  $("dynamics-tethers").checked=false;$("dynamics-tethers").dispatch("change");
  assert.equal(sim.constraintSummary().tethers,0);
});

test("reset uses the latest parent pose for the entire grid",()=>{
  const {ui,$,viewport}=harness();
  ui.setupClothDynamics(nunoWithGrid({mapping:Uint16Array.of(0)}));
  $("dynamics-anchoring").value="parent";
  $("dynamics-anchoring").dispatch("change");
  viewport.skinWorlds=[new Float64Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 2,0,0,1])];
  ui.resetClothDynamics();
  const sim=ui.currentSim(),positions=sim.copyModelPositions(new Float64Array(sim.nodeCount*3));
  for(let i=0;i<positions.length;i++)
    assert.ok(Math.abs(positions[i]-sim.modelRest[i]-(i%3===0?2:0))<1e-9);
});
