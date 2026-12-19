// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ModelViewport} from "../src/renderer.js";

test("wireframe uploads all triangle edges and retains their draw count",()=>{
  const viewport=Object.create(ModelViewport.prototype);
  viewport.gl={ELEMENT_ARRAY_BUFFER:7};
  let uploads=0;
  viewport.buffer=(target,lines)=>{
    assert.equal(target,7);uploads++;
    assert.deepEqual([...lines],[0,1,1,2,2,0,2,1,1,3,3,2]);
    return "buffer";
  };
  const mesh={indices:Uint32Array.of(0,1,2,2,1,3),lb:null};
  viewport.wireBuffer(mesh);viewport.wireBuffer(mesh);
  assert.equal(mesh.lb,"buffer");
  assert.equal(mesh.lineCount,12);
  assert.equal(uploads,1);
});

test("selecting a submesh frames its own bounds and restores the full model",()=>{
  const viewport=Object.create(ModelViewport.prototype);
  let requests=0;
  viewport.upload=m=>({index:m.index});
  viewport.clearMeshes=()=>{viewport.meshes=[];};
  viewport.request=()=>{requests++;};
  const meshes=[
    {index:2,positions:Float32Array.of(-10,0,0,0,2,0)},
    {index:7,positions:Float32Array.of(8,4,2,10,6,4)}
  ];
  viewport.setModel(meshes);
  const full=viewport.box;
  assert.deepEqual(full.center,[0,3,2]);
  assert.equal(full.scale,.1);
  viewport.yaw=1;viewport.pitch=.5;viewport.pan=[1,2,3];viewport.distance=9;
  assert.equal(viewport.selectSubmesh(7),true);
  assert.deepEqual(viewport.box.center,[9,5,3]);
  assert.equal(viewport.box.scale,1);
  assert.deepEqual(viewport.pan,[0,0,0]);
  assert.equal(viewport.distance,4.25);
  assert.equal(viewport.yaw,1);assert.equal(viewport.pitch,.5);
  const cached=viewport.box;
  assert.equal(viewport.selectSubmesh(2),true);
  assert.equal(viewport.selectSubmesh(7),true);
  assert.equal(viewport.box,cached);
  const before=requests;
  assert.equal(viewport.selectSubmesh(99),false);
  assert.equal(viewport.selectSubmesh(NaN),false);
  assert.equal(requests,before);
  assert.equal(viewport.selected,7);
  assert.equal(viewport.selectSubmesh(-1),true);
  assert.equal(viewport.box,full);
  assert.equal(viewport.selected,-1);
});

test("demo framing resets independently of local models",()=>{
  const view=Object.create(ModelViewport.prototype);
  view.clearMeshes=()=>{view.meshes=[];};view.upload=()=>({});view.request=()=>{};
  const meshes=[{index:0,positions:Float32Array.of(-1,0,0,1,1,0)}];
  view.setModel(meshes,{demo:true});
  assert.equal(view.distance,4.25/1.2);
  view.selectSubmesh(0);assert.equal(view.distance,4.25);
  view.selectSubmesh(-1);assert.equal(view.distance,4.25/1.2);
  view.distance=10;view.reset();assert.equal(view.distance,4.25/1.2);
  view.setModel(meshes);assert.equal(view.distance,4.25);assert.equal(view.demoFrame,false);
  view.selectSubmesh(-1);assert.equal(view.distance,4.25);
});

test("portrait demo framing and lighting do not alter imported model rendering",()=>{
  const view=Object.create(ModelViewport.prototype),matrices=[],demoUniforms=[];
  const noop=()=>{};
  view.gl={COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:(_,__,m)=>matrices.push([...m]),uniform1i:(loc,v)=>{if(loc==="uDemo")demoUniforms.push(v);},uniform3fv:noop,
    uniform1f:noop,bindVertexArray:noop};
  view.canvas={clientWidth:100,clientHeight:200,width:100,height:200};
  Object.assign(view,{grid:false,wire:false,selected:-1,meshes:[],loc:{uDemo:"uDemo"},box:{center:[0,0,0],scale:1},
    pan:[0,0,0],yaw:.65,pitch:.32,distance:4.25});
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;
    view.demoFrame=false;view.draw();view.draw();
    view.demoFrame=true;view.draw();
    view.demoFrame=false;view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(matrices[0],matrices[1]);
  assert.notDeepEqual(matrices[0],matrices[2]);
  assert.deepEqual(matrices[0],matrices[3]);
  assert.deepEqual(demoUniforms,[0,0,1,0]);
});

test("draw submits the full wireframe edge count and switches back to triangles",()=>{
  const viewport=Object.create(ModelViewport.prototype),draws=[];
  const noop=()=>{};
  viewport.gl={
    ELEMENT_ARRAY_BUFFER:1,LINES:2,TRIANGLES:3,UNSIGNED_INT:4,
    COLOR_BUFFER_BIT:8,DEPTH_BUFFER_BIT:16,DEPTH_TEST:32,CULL_FACE:64,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform1i:noop,uniform3fv:noop,uniform1f:noop,uniform4fv:noop,
    bindVertexArray:noop,bindBuffer:noop,
    drawElements:(mode,count)=>draws.push({mode,count})
  };
  viewport.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  viewport.grid=false;viewport.wire=true;viewport.selected=-1;
  viewport.box={center:[0,0,0],scale:1};viewport.pan=[0,0,0];
  viewport.yaw=0;viewport.pitch=0;viewport.distance=4;viewport.loc={};
  viewport.buffer=()=>({});
  viewport.meshes=[{index:0,indices:Uint32Array.of(0,1,2,2,1,3),count:6,ib:{},vao:{},color:[1,1,1,1]}];
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;
    viewport.draw();viewport.wire=false;viewport.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(draws,[{mode:2,count:12},{mode:3,count:6}]);
});

// Pointer events exercise the same gesture path used by the canvas.
test("touch orbit, pinch zoom, two-finger pan and cancellation",()=>{
  const handlers=new Map(),captured=[];
  const view=Object.create(ModelViewport.prototype);
  view.canvas={addEventListener:(name,fn)=>handlers.set(name,fn),setPointerCapture:id=>captured.push(id)};
  Object.assign(view,{yaw:0,pitch:0,distance:4,pan:[0,0,0],request:()=>{}});
  view.bind();
  const touch=(event,id,x,y)=>handlers.get(event)({pointerType:"touch",pointerId:id,clientX:x,clientY:y,button:0});
  touch("pointerdown",1,0,0);
  touch("pointermove",1,10,10);
  assert.equal(view.yaw,-.09);assert.equal(view.pitch,.09);
  touch("pointerdown",2,110,10);
  touch("pointermove",2,160,10);
  assert.ok(Math.abs(view.distance-4*100/150)<1e-9);
  assert.ok(view.pan.some(n=>n!==0),"Moving the midpoint pans the view");
  const yaw=view.yaw;
  touch("pointercancel",2,160,10);
  touch("pointermove",1,20,10);
  assert.ok(Math.abs(view.yaw-(yaw-.09))<1e-9);
  touch("pointerup",1,20,10);
  const stopped=view.yaw;
  touch("pointermove",1,40,10);
  assert.equal(view.yaw,stopped);
  assert.deepEqual(captured,[1,2]);
});

test("mouse pan and wheel zoom remain bounded",()=>{
  const handlers=new Map(),view=Object.create(ModelViewport.prototype);
  view.canvas={addEventListener:(name,fn)=>handlers.set(name,fn),setPointerCapture:()=>{}};
  Object.assign(view,{yaw:0,pitch:0,distance:4,pan:[0,0,0],request:()=>{}});
  view.bind();
  handlers.get("pointerdown")({pointerId:1,pointerType:"mouse",clientX:0,clientY:0,button:2});
  handlers.get("pointermove")({pointerId:1,clientX:10,clientY:5});
  assert.deepEqual(view.pan,[-.06,.03,0]);
  handlers.get("lostpointercapture")({pointerId:1});
  handlers.get("wheel")({deltaY:-100000,preventDefault:()=>{}});
  assert.equal(view.distance,.35);
  handlers.get("wheel")({deltaY:100000,preventDefault:()=>{}});
  assert.equal(view.distance,35);
});

test("canvas keyboard controls leave Tab available for navigation",()=>{
  const handlers=new Map(),view=Object.create(ModelViewport.prototype);
  view.canvas={addEventListener:(name,fn)=>handlers.set(name,fn)};
  Object.assign(view,{yaw:0,pitch:0,distance:4,pan:[0,0,0],request:()=>{}});
  view.bind();
  const key=key=>{let prevented=false;handlers.get("keydown")({key,preventDefault:()=>{prevented=true;}});return prevented;};
  assert.equal(key("Tab"),false);
  assert.equal(key("ArrowRight"),true);assert.equal(view.yaw,.1);
  assert.equal(key("ArrowUp"),true);assert.equal(view.pitch,.1);
  assert.equal(key("+"),true);assert.equal(view.distance,3.6);
  assert.equal(key("-"),true);assert.ok(view.distance>3.6);
  view.reset=()=>{view.yaw=0;};
  assert.equal(key("F"),true);assert.equal(view.yaw,0);
});

test("model canvas focus stays inside the clipped preview",async()=>{
  const css=await readFile(new URL("../src/style.css",import.meta.url),"utf8");
  const rule=css.match(/#model-canvas:focus-visible\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule,"Canvas has a dedicated visible focus rule");
  assert.match(rule,/outline:3px solid var\(--focus\)/);
  assert.match(rule,/outline-offset:-5px/);
  assert.match(css,/@media\(forced-colors:active\)\s*\{\s*#model-canvas:focus-visible\s*\{outline-color:Highlight\}/);
});
