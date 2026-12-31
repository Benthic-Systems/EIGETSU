// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {meshSpaceBounds,sharedScaleFrame,SHARED_GROUND_Y} from "../src/compare.js";
import {ModelViewport,computeWorlds,alphaClass,collisionOverlayGeometry} from "../src/renderer.js";
import {ROLES} from "../src/sampler-policy.js";
import {cameraState,applyCameraState} from "../src/compare.js";

test("collision geometry rejects coordinates overflowing GPU floats",()=>{
  assert.throws(()=>collisionOverlayGeometry([{type:"capsule",position:[3e38,0,0],
    axis:[1,0,0],scalars:[3e38,1]}]),/GPU coordinate range/);
});
import {parseG1M} from "../src/formats.js";
import {g1m} from "./fixtures.mjs";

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

test("collision overlays build hull edges, oriented box edges and capsule axes",()=>{
  const hull={type:"hull",positions:Float32Array.of(0,0,0,1,0,0,0,1,0),indices:Uint32Array.of(0,1,2)};
  const box={type:"box",center:[1,2,3],rotation:[[1,0,0],[0,1,0],[0,0,1]],extents:[1,2,3]};
  const capsule={type:"capsule",position:[0,0,0],axis:[0,1,0],scalars:[4,2]};
  const geometry=collisionOverlayGeometry([hull,box,capsule]);
  // Hull: 3 unique triangle edges. Box: 12 edges. Capsule: one axis line.
  assert.equal(geometry.indices.length,6+24+2);
  assert.equal(geometry.positions.length,(6+24+2)*3);
  assert.deepEqual([...geometry.positions.slice(0,6)],[0,0,0,1,0,0]);
  const boxAt=6*3;
  assert.deepEqual([...geometry.positions.slice(boxAt,boxAt+3)],[0,0,0]);
  const capsuleAt=(6+24)*3;
  assert.deepEqual([...geometry.positions.slice(capsuleAt,capsuleAt+3)],[0,-4,0]);
  assert.deepEqual([...geometry.positions.slice(capsuleAt+3,capsuleAt+6)],[0,4,0]);
  assert.equal(collisionOverlayGeometry(null).indices.length,0);
  assert.equal(collisionOverlayGeometry([]).positions.length,0);
  const skewed=collisionOverlayGeometry([{type:"capsule",position:[1,0,0],axis:[0,3,0],scalars:[2,6]}]);
  assert.deepEqual([...skewed.positions],[1,-6,0,1,6,0],"a skewed axis is normalized and the larger scalar is the half-length");
});

test("standalone collision framing fits the overlay geometry",()=>{
  const view=Object.create(ModelViewport.prototype);
  let requests=0;view.request=()=>{requests++;};
  view.box={center:[9,9,9],scale:9};view.yaw=1;view.pitch=1;view.distance=9;view.pan=[9,9,9];
  assert.equal(view.frameCollision(),false);
  view.collision={bounds:{min:[-1,-2,-3],max:[1,2,3]}};
  assert.equal(view.frameCollision(),true);
  assert.deepEqual(view.box,{center:[0,0,0],scale:1/3,radius:Math.hypot(2,4,6)/2});
  assert.equal(view.distance,4.25);assert.deepEqual(view.pan,[0,0,0]);
  assert.equal(view.yaw,.65);assert.equal(view.pitch,.32);
  assert.equal(requests,1);
});

test("collision overlays upload separately from model meshes",()=>{
  const view=Object.create(ModelViewport.prototype);
  const noop=()=>{},buffers=[],deleted=[];
  view.gl={ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,FLOAT:3,createVertexArray:()=>({}),bindVertexArray:noop,
    enableVertexAttribArray:noop,vertexAttribPointer:noop,bindBuffer:noop,
    deleteVertexArray:x=>deleted.push(x),deleteBuffer:x=>deleted.push(x)};
  view.attrs=[0,1,2];view.request=noop;view.meshes=[];
  view.buffer=(target,data)=>{buffers.push({target,data});return {target};};
  view.setCollisionShapes([{type:"capsule",position:[0,0,0],axis:[0,1,0],scalars:[4,2]}]);
  assert.equal(buffers.length,2);
  assert.equal(view.collision.count,2);
  assert.equal(view.meshes.length,0,"the overlay is never a model mesh");
  view.setCollisionVisible(false);
  assert.equal(view.collisionVisible,false);
  view.clearCollisionShapes();
  assert.equal(view.collision,null);
  assert.equal(deleted.length,3);
});

test("stage instance overlay keeps its own buffer, toggle and framing",()=>{
  const view=Object.create(ModelViewport.prototype);
  const noop=()=>{},deleted=[];
  view.gl={ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,FLOAT:3,createVertexArray:()=>({}),
    bindVertexArray:noop,enableVertexAttribArray:noop,vertexAttribPointer:noop,bindBuffer:noop,
    deleteVertexArray:x=>deleted.push(x),deleteBuffer:x=>deleted.push(x)};
  view.attrs=[0,1,2];view.request=noop;
  view.buffer=(target,data)=>({target});
  view.setStageInstanceOverlay([{type:"box",center:[10,0,0],extents:[1,1,1],
    rotation:[[1,0,0],[0,1,0],[0,0,1]]}]);
  assert.equal(view.stageInstance.count,24);
  assert.deepEqual(view.stageInstance.bounds,{min:[9,-1,-1],max:[11,1,1]});
  view.setStageInstanceVisible(false);
  assert.equal(view.stageInstanceVisible,false);
  assert.equal(view.frameLineOverlay("stageInstance"),true);
  assert.equal(view.frameLineOverlay("missing"),false);
  view.clearStageInstanceOverlay();
  assert.equal(view.stageInstance,null);
  assert.equal(deleted.length,3);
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
  // Phase 3 auto-fit: the camera now frames the submesh's bounding sphere with
  // an 8% margin instead of the old fixed distance 4.25 (intentional change).
  assert.equal(viewport.distance,viewport.fitDistance());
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
  // Phase 3 auto-fit: distances follow fitDistance() (bounding sphere plus an
  // 8% margin, demo framing 1.2x closer) instead of the fixed 4.25 values this
  // test pinned before. Reset view uses the same rule.
  assert.equal(view.distance,view.fitDistance()/1.2);
  view.selectSubmesh(0);assert.equal(view.distance,view.fitDistance());
  view.selectSubmesh(-1);assert.equal(view.distance,view.fitDistance()/1.2);
  view.distance=10;view.reset();assert.equal(view.distance,view.fitDistance()/1.2);
  view.setModel(meshes);assert.equal(view.distance,view.fitDistance());assert.equal(view.demoFrame,false);
  view.selectSubmesh(-1);assert.equal(view.distance,view.fitDistance());
});

// Shared WebGL2 stub for constructor-level resize tests.
function mockResizeCanvas() {
  const noop=()=>{},gl={
    VERTEX_SHADER:1,FRAGMENT_SHADER:2,COMPILE_STATUS:3,LINK_STATUS:4,ACTIVE_ATTRIBUTES:5,
    ARRAY_BUFFER:6,FLOAT:7,LINES:8,NO_ERROR:0,STATIC_DRAW:9,
    createShader:()=>({}),shaderSource:noop,compileShader:noop,getShaderParameter:()=>true,
    getShaderInfoLog:()=>"",deleteShader:noop,createProgram:()=>({}),attachShader:noop,
    linkProgram:noop,getProgramParameter:(_,key)=>key===4?true:0,getProgramInfoLog:()=>"",
    useProgram:noop,getUniformLocation:()=>({}),getAttribLocation:()=>0,deleteProgram:noop,
    createBuffer:()=>({}),bindBuffer:noop,bufferData:noop,createVertexArray:()=>({}),
    bindVertexArray:noop,enableVertexAttribArray:noop,vertexAttribPointer:noop,getError:()=>0,
    deleteBuffer:noop,deleteVertexArray:noop,deleteTexture:noop,deleteSampler:noop
  };
  const handlers={};
  const canvas={clientWidth:400,clientHeight:300,width:400,height:300,getContext:()=>gl,addEventListener:(name,fn)=>{handlers[name]=fn;},setPointerCapture:noop};
  let resizeCallback=null,requests=0;
  const originalObserver=globalThis.ResizeObserver,originalRaf=globalThis.requestAnimationFrame;
  globalThis.ResizeObserver=class{constructor(fn){resizeCallback=fn;}observe(){}disconnect(){this.disconnected=true;}};
  globalThis.requestAnimationFrame=()=>0;
  return {
    canvas,gl,handlers,
    get callback(){return resizeCallback;},
    get requests(){return requests;},
    bumpRequests(){requests++;},
    restore(){
      if(originalObserver===undefined)delete globalThis.ResizeObserver;
      else globalThis.ResizeObserver=originalObserver;
      if(originalRaf===undefined)delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame=originalRaf;
    }
  };
}

test("fitDistance is pure and non-Compare viewport resize stays request-only",()=>{
  const env=mockResizeCanvas();
  try {
    const view=new ModelViewport(env.canvas);
    view.request=()=>{env.bumpRequests();};
    const wideFit=view.fitDistance();
    assert.equal(view.distance,wideFit,"single-view opens at its original fit");
    const before=view.fitDenominator;
    assert.equal(before,0,"non-Compare viewports do not track a normalized denominator");
    env.canvas.clientWidth=200;env.canvas.clientHeight=600;
    const portraitFit=view.fitDistance();
    assert.ok(portraitFit>wideFit);
    assert.equal(view.fitDistance(),portraitFit);
    assert.equal(view.fitDenominator,before,"pure reads never write the denominator");
    assert.equal(view.lastFitDistance,undefined,"no legacy mutable fit cache");
    env.callback();
    assert.equal(env.requests,1,"resize only requests a redraw");
    assert.equal(view.distance,wideFit,"single-view distance is unchanged by aspect resize");
    assert.equal(view.fitDenominator,before);
    view.dispose();
    assert.equal(view.resizeObserver,null);
  } finally {env.restore();}
});

test("opt-in Compare resize preserves full fit and manual zoom despite pure queries and input races",()=>{
  const env=mockResizeCanvas();
  try {
    const view=new ModelViewport(env.canvas,null,{preserveFitOnResize:true});
    view.request=()=>{env.bumpRequests();};
    const wideFit=view.fitDistance();
    assert.equal(view.distance,wideFit,"orbit opens at full fit");
    assert.equal(view.fitDenominator,wideFit,"reset records the explicit denominator");
    view.yaw=.65;view.pitch=.32;view.pan=[.2,0,0];

    // Layout changes before the observer fires. Read-only camera normalization
    // queries (cameraState / debugCameraStates / applyCameraState's fit read)
    // must not erase the denominator that the observer needs.
    env.canvas.clientWidth=200;env.canvas.clientHeight=600;
    const portraitFit=view.fitDistance();
    assert.equal(cameraState(view).zoom,1,"query preserves logical zoom without mutating state");
    assert.equal(Number(view.fitDistance()),portraitFit);
    assert.equal(view.fitDenominator,wideFit,"denominator survives pure queries");
    env.callback();
    assert.ok(portraitFit>wideFit,"portrait canvas needs a larger fit distance");
    assert.equal(view.distance,portraitFit,"full fit survives aspect resize");
    assert.equal(view.fitDenominator,portraitFit);
    assert.equal(view.yaw,.65);assert.equal(view.pitch,.32);assert.deepEqual(view.pan,[.2,0,0]);

    view.distance=portraitFit*1.4;
    env.canvas.clientWidth=600;env.canvas.clientHeight=200;
    const landscapeFit=view.fitDistance();
    assert.ok(Math.abs(cameraState(view).zoom-1.4)<1e-9);
    env.callback();
    assert.ok(Math.abs(view.distance/view.fitDistance()-1.4)<1e-9,"manual zoom ratio survives resize");
    assert.equal(view.fitDenominator,landscapeFit);

    // Applying a shared snapshot records the denominator it used, so a
    // pending observer cannot double-rescale against the old denominator.
    assert.equal(applyCameraState(view,{yaw:.9,pitch:.2,zoom:.75,pan:[0,0,0]}),true);
    assert.equal(view.fitDenominator,landscapeFit);
    assert.ok(Math.abs(cameraState(view).zoom-.75)<1e-9);
    env.callback();
    assert.ok(Math.abs(cameraState(view).zoom-.75)<1e-9,"observer does not double-rescale after snapshot");

    // Input arriving between a layout change and the observer also updates the
    // denominator once, avoiding a second rescale when sync is off.
    env.canvas.clientWidth=200;env.canvas.clientHeight=600;
    const tallFit=view.fitDistance();
    view.notifyCameraChange();
    assert.equal(view.fitDenominator,tallFit);
    assert.ok(Math.abs(cameraState(view).zoom-.75)<1e-9,"input settles the pending refit before sync");
    env.callback();
    assert.ok(Math.abs(cameraState(view).zoom-.75)<1e-9,"manual zoom ratio survives sync-off input race");

    // Zero-sized layout is ignored without erasing the denominator.
    view.distance=tallFit*.6;
    env.canvas.clientWidth=0;env.canvas.clientHeight=0;
    env.callback();
    assert.equal(view.fitDenominator,tallFit);
    assert.ok(Math.abs(view.distance-tallFit*.6)<1e-9);
    env.canvas.clientWidth=400;env.canvas.clientHeight=300;
    env.callback();
    const wideAgainFit=view.fitDistance();
    assert.ok(Math.abs(view.distance/wideAgainFit-.6)<1e-9,"zero-size layout does not defeat refit");

    view.setCameraOverride({eye:[0,0,5],at:[0,0,0],fov:Math.PI/4});
    const saved=view.distance,savedOrbit=view.cameraSaved.distance;
    env.canvas.clientWidth=200;env.canvas.clientHeight=600;
    env.callback();
    assert.equal(view.distance,saved,"authored cameras do not rescale orbit distance");
    assert.ok(view.cameraSaved.distance>savedOrbit,"saved orbit denominator stays consistent");
    view.dispose();
    assert.equal(view.resizeObserver,null);
  } finally {env.restore();}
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

test("bind pose skin matrices are identity and posed joints rotate around their pivot",()=>{
  const view=Object.create(ModelViewport.prototype);
  view.request=()=>{};
  const joints=[
    {scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0],w:0},
    {scale:[1,1,1],parent:0,rotation:[0,0,0,1],translation:[1,0,0],w:0},
  ];
  view.setSkeleton({joints,mapping:Uint16Array.of(0,1)},[[{joint:0},{joint:1}]]);
  const bind=view.skinMatrixFor({paletteIndex:0});
  for(let m=0;m<2;m++)for(let k=0;k<16;k++)assert.ok(Math.abs(bind[m*16+k]-(k%5?0:1))<1e-6,"bind matrix is identity");
  const half=Math.SQRT1_2;
  view.poseJoint(1,[0,0,half,half]);
  const posed=view.skinMatrixFor({paletteIndex:0}), m1=posed.subarray(16,32);
  const x=m1[0]*2+m1[12], y=m1[1]*2+m1[13];
  assert.ok(Math.abs(x-1)<1e-6 && Math.abs(y-1)<1e-6,"(2,0,0) rotates to (1,1,0)");
  const px=m1[0]+m1[12], py=m1[1]+m1[13];
  assert.ok(Math.abs(px-1)<1e-6 && Math.abs(py)<1e-6,"pivot stays fixed");
});
test("inverse bind matrices invert rotated bind poses",()=>{
  const half=Math.SQRT1_2;
  const joints=[{scale:[1,1,1],parent:-1,rotation:[0,0,half,half],translation:[0,0,0],w:0}];
  const view=Object.create(ModelViewport.prototype);view.request=()=>{};
  view.setSkeleton({joints,mapping:Uint16Array.of(0)},[[{joint:0}]]);
  const m=view.skinMatrixFor({paletteIndex:0});
  for(let k=0;k<16;k++)assert.ok(Math.abs(m[k]-(k%5?0:1))<1e-5,"rotated bind pose must yield identity skin");
});
test("G1MS bind rotations are the local TRS rotation and pose overrides use the same orientation",()=>{
  const half=Math.SQRT1_2,joints=[
    {scale:[1,1,1],parent:-1,rotation:[0,0,half,half],translation:[0,0,0]},
    {scale:[1,1,1],parent:0,rotation:[0,0,0,1],translation:[1,0,0]}
  ];
  const bind=computeWorlds(joints);
  assert.ok(Math.abs(bind[1][12])<1e-6 && Math.abs(bind[1][13]-1)<1e-6);
  const pose=new Map([[0,{rotation:[0,0,half,half]}],[1,{translation:[2,0,0],scale:[2,1,1]}]]);
  const posed=computeWorlds(joints,pose);
  assert.ok(Math.abs(posed[1][12])<1e-6 && Math.abs(posed[1][13]-2)<1e-6);
  assert.ok(Math.abs(posed[1][1]-2)<1e-6);
});
test("setPose applies a sampled pose and restores the bind pose",()=>{
  const view=Object.create(ModelViewport.prototype);view.request=()=>{};
  const joints=[
    {scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0],w:0},
    {scale:[1,1,1],parent:0,rotation:[0,0,0,1],translation:[1,0,0],w:0},
  ];
  view.setSkeleton({joints,mapping:Uint16Array.of(0,1)},[[{joint:0},{joint:1}]]);
  const half=Math.SQRT1_2;
  view.setPose(new Map([[1,{rotation:[0,0,half,half]}]]));
  const posed=view.skinMatrixFor({paletteIndex:0}).subarray(16,32);
  assert.ok(Math.abs(posed[1]-1)<1e-6,"90 degree Z rotation applied");
  view.setPose(new Map());
  const bind=view.skinMatrixFor({paletteIndex:0});
  for(let k=0;k<16;k++)assert.ok(Math.abs(bind[16+k]-(k%5?0:1))<1e-6,"bind pose restored");
});
test("setPose rejects non-finite world matrices without changing the current pose",()=>{
  const view=Object.create(ModelViewport.prototype);view.request=()=>{};
  const joint={scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0]};
  view.setSkeleton({joints:[joint]},[[{joint:0}]]);
  const previous=view.pose,worlds=view.skinWorlds;
  assert.throws(()=>view.setPose(new Map([[0,{translation:[Infinity,0,0]}]])),/non-finite/);
  assert.equal(view.pose,previous);assert.equal(view.skinWorlds,worlds);
});
test("joint traversal is parent-first and survives parent cycles",()=>{
  const joints=[
    {scale:[1,1,1],parent:1,rotation:[0,0,0,1],translation:[0,0,0],w:0},
    {scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[2,0,0],w:0},
  ];
  const worlds=computeWorlds(joints);
  assert.equal(worlds[1][12],2);assert.equal(worlds[0][12],2);
  const cyclic=[{...joints[0],parent:1},{...joints[1],parent:0}];
  assert.equal(computeWorlds(cyclic).length,2);
});

test("skinning selects the submesh palette and uses local joint indices",()=>{
  const view=Object.create(ModelViewport.prototype);view.request=()=>{};
  const joints=Array.from({length:3},()=>({scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0]}));
  view.setSkeleton({joints,mapping:Uint16Array.of(0xffff,2,0,0xffff,1)},[[{joint:0}],[{joint:2},{joint:1}]]);
  view.poseJoint(2,[0,0,Math.SQRT1_2,Math.SQRT1_2]);
  const other=view.skinMatrixFor({paletteIndex:0});
  assert.ok(Math.abs(other[0]-1)<1e-6 && Math.abs(other[1])<1e-6);
  const selected=view.skinMatrixFor({paletteIndex:1});
  assert.equal(selected.length,32);
  assert.ok(Math.abs(selected[0])<1e-6 && Math.abs(selected[1]-1)<1e-6);
  assert.ok(Math.abs(selected[16]-1)<1e-6 && Math.abs(selected[17])<1e-6);
  assert.equal(view.skinMatrixFor({paletteIndex:9}).length,0);
});
test("skin matrices are capped to byte-addressable slots and cached until the pose or skeleton changes",()=>{
  const view=Object.create(ModelViewport.prototype);view.request=()=>{};
  const joints=[{scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0]}];
  const oversized=Array(65_536).fill({joint:0});
  Object.defineProperty(oversized,86,{get(){throw Error("Unaddressable palette slot accessed");}});
  const skeleton={joints},palettes=[oversized,[{joint:0}]],mesh={paletteIndex:0};
  view.setSkeleton(skeleton,palettes);
  const bind=view.skinMatrixFor(mesh);
  assert.equal(bind.length,86*16);
  assert.equal(view.skinMatrixFor(mesh),bind);
  assert.notEqual(view.skinMatrixFor({paletteIndex:1}),bind);
  view.poseJoint(0,[0,0,Math.SQRT1_2,Math.SQRT1_2]);
  const posed=view.skinMatrixFor(mesh);
  assert.notEqual(posed,bind);
  assert.ok(Math.abs(posed[1]-1)<1e-6);
  assert.equal(view.skinMatrixFor(mesh),posed);
  view.setSkeleton(skeleton,palettes);
  assert.notEqual(view.skinMatrixFor(mesh),posed);
  assert.ok(Math.abs(view.skinMatrixFor(mesh)[0]-1)<1e-6);
});
test("posed wireframes use skinning and check GPU capacity before calculating or uploading matrices",()=>{
  const view=Object.create(ModelViewport.prototype),noop=()=>{},states=[],uploads=[];
  const joints=[{scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0]}];
  view.request=noop;view.setSkeleton({joints},[[{joint:0},{joint:0}]]);
  view.poseJoint(0,[0,0,Math.SQRT1_2,Math.SQRT1_2]);
  let capacity=1,calculations=0;
  const calculate=view.skinMatrixFor.bind(view);
  view.skinMatrixFor=mesh=>{calculations++;return calculate(mesh);};
  view.gl={
    COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,LINES:5,UNSIGNED_INT:7,
    ELEMENT_ARRAY_BUFFER:8,TEXTURE1:9,TEXTURE0:10,TEXTURE_2D:11,RGBA32F:12,RGBA:13,FLOAT:14,
    TEXTURE_MIN_FILTER:15,TEXTURE_MAG_FILTER:16,NEAREST:17,MAX_TEXTURE_SIZE:18,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform3fv:noop,uniform1f:noop,uniform4fv:noop,bindVertexArray:noop,bindBuffer:noop,
    uniform1i:(loc,value)=>{if(loc==="skin")states.push(value);},drawElements:mode=>assert.equal(mode,5),
    getParameter:()=>capacity,createTexture:()=>({}),activeTexture:noop,bindTexture:noop,texParameteri:noop,
    texImage2D:(...args)=>uploads.push(args.at(-1))
  };
  Object.assign(view,{canvas:{clientWidth:100,clientHeight:100,width:100,height:100},loc:{uSkinned:"skin"},
    grid:false,wire:true,selected:-1,box:{center:[0,0,0],scale:1},pan:[0,0,0],yaw:0,pitch:0,distance:4,
    meshes:[0,1].map(index=>({index,paletteIndex:0,skinned:true,vao:{},lb:{},lineCount:6})),
    wireBuffer:noop});
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;
    view.draw();
    assert.deepEqual(states,[0,0]);assert.equal(calculations,0);assert.equal(uploads.length,0);
    states.length=0;capacity=2;view.draw();
    assert.deepEqual(states,[1,1]);assert.equal(calculations,1);assert.equal(uploads.length,1);
    assert.ok(Math.abs(uploads[0][1]-1)<1e-6,"wireframe uses the posed transform");
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
});
test("bone texture sampler uses high precision",async()=>{
  const source=await readFile(new URL("../src/renderer.js",import.meta.url),"utf8");
  assert.match(source,/uniform highp sampler2D uBones/);
});
test("specular and rim lighting use the current camera in the same space as the vertices",async()=>{
  const source=await readFile(new URL("../src/renderer.js",import.meta.url),"utf8");
  assert.match(source,/vPosition=\(position\.xyz-uCenter\)\*uScale/);
  assert.match(source,/viewDir=normalize\(uEye-vPosition\)/);
  assert.match(source,/dot\(n,viewDir\)/);
  assert.match(source,/keyDir\+viewDir/);
  const view=Object.create(ModelViewport.prototype),eyes=[],noop=()=>{};
  view.gl={viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,bindVertexArray:noop,
    uniformMatrix4fv:noop,uniform1i:noop,uniform1f:noop,uniform3fv:(loc,value)=>{if(loc==="eye")eyes.push([...value]);},
    COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2};
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  Object.assign(view,{loc:{uEye:"eye"},grid:false,meshes:[],box:{center:[0,0,0],scale:1},pan:[1,2,3],yaw:0,pitch:0,distance:4});
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;view.draw();view.yaw=Math.PI/2;view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(eyes[0],[1,2,7]);
  assert.ok(eyes[1].every((x,i)=>Math.abs(x-[5,2,3][i])<1e-6));
});
test("the viewport clears a previously valid skeleton when a bind pose is invalid",()=>{
  const view=Object.create(ModelViewport.prototype);view.request=()=>{};
  const joint={scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0]};
  assert.equal(view.setSkeleton({joints:[joint]},[[{joint:0}]]),true);
  assert.equal(view.setSkeleton({joints:[{...joint,scale:[1,0,1]}]},[[{joint:0}]]),false);
  assert.equal(view.skeleton,null);assert.equal(view.invBind,null);assert.equal(view.skinWorlds,null);
});
test("joint traversal handles the maximum supported skeleton depth",()=>{
  const joints=Array.from({length:4096},(_,i)=>({
    scale:[1,1,1],parent:i?i-1:-1,rotation:[0,0,0,1],translation:[1,0,0]
  })).reverse();
  // Reverse the storage order while keeping parent indices consistent.
  joints.forEach((j,i)=>{j.parent=i===4095?-1:i+1;});
  assert.equal(computeWorlds(joints)[0][12],4096);
});

test("parsed submesh palette survives GPU upload",()=>{
  const model=parseG1M(g1m({skeleton:3,mapping:[2,0,1],palettes:[[0],[2,1]],
    paletteIndex:1,materialIndex:7,blend:true,jointValue:3}));
  const view=Object.create(ModelViewport.prototype);
  const noop=()=>{};
  view.gl={ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,FLOAT:3,UNSIGNED_BYTE:4,
    createVertexArray:()=>({}),bindVertexArray:noop,bindBuffer:noop,
    enableVertexAttribArray:noop,vertexAttribPointer:noop};
  view.attrs=[0,1,2];view.skinAttrs=[3,4];view.buffer=()=>({});view.request=noop;
  view.setSkeleton(model.skeleton,model.palettes);
  const mesh=view.upload(model.submeshes[0]);
  assert.equal(mesh.skinned,true);
  assert.equal(mesh.paletteIndex,1);
  assert.equal(view.skinMatrixFor(mesh).length,32);
});

test("grid drawing clears skinning state left by a previous frame",()=>{
  const view=Object.create(ModelViewport.prototype);
  const noop=()=>{},gridStates=[];
  let skinned=0;
  view.gl={
    COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,LINES:5,
    TRIANGLES:6,UNSIGNED_INT:7,ELEMENT_ARRAY_BUFFER:8,TEXTURE1:9,TEXTURE0:10,
    TEXTURE_2D:11,RGBA32F:12,RGBA:13,FLOAT:14,TEXTURE_MIN_FILTER:15,
    TEXTURE_MAG_FILTER:16,NEAREST:17,MAX_TEXTURE_SIZE:18,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform3fv:noop,uniform3f:noop,uniform1f:noop,
    uniform4f:noop,uniform4fv:noop,bindVertexArray:noop,bindBuffer:noop,
    uniform1i:(loc,value)=>{if(loc==="uSkinned")skinned=value;},
    drawArrays:()=>gridStates.push(skinned),drawElements:noop,
    getParameter:()=>4096,createTexture:()=>({}),activeTexture:noop,bindTexture:noop,
    texImage2D:noop,texParameteri:noop
  };
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  view.loc={uSkinned:"uSkinned"};view.grid=true;view.gridMesh={vao:{},count:4};
  view.wire=false;view.selected=-1;view.skeleton={};view.palettes=[[{joint:0}]];view.skinMatrixFor=()=>new Float32Array(16);
  view.box={center:[0,0,0],scale:1};view.pan=[0,0,0];
  view.yaw=0;view.pitch=0;view.distance=4;
  view.meshes=[{index:0,paletteIndex:0,skinned:true,vao:{},ib:{},color:[1,1,1,1]}];
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;
    view.draw();assert.equal(skinned,1);
    view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(gridStates,[0,0]);
});

test("per-material textures bind per mesh, fall back to the preview texture and are released when replaced",()=>{
  const view=Object.create(ModelViewport.prototype),noop=()=>{};
  let created=0;const deleted=[],bound=[],texturedStates=[];
  view.gl={
    COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,
    TRIANGLES:6,UNSIGNED_INT:7,ELEMENT_ARRAY_BUFFER:8,TEXTURE0:10,TEXTURE_2D:11,
    RGBA:13,UNSIGNED_BYTE:14,TEXTURE_MIN_FILTER:15,TEXTURE_MAG_FILTER:16,LINEAR:17,
    TEXTURE_WRAP_S:18,TEXTURE_WRAP_T:19,REPEAT:20,MAX_TEXTURE_SIZE:21,NO_ERROR:0,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform3fv:noop,uniform1f:noop,uniform4fv:noop,bindVertexArray:noop,
    bindBuffer:noop,pixelStorei:noop,texParameteri:noop,texImage2D:noop,activeTexture:noop,
    createTexture:()=>({id:++created}),deleteTexture:t=>deleted.push(t),
    bindTexture:(target,texture)=>bound.push(texture),
    getParameter:()=>4096,getError:()=>0,
    uniform1i:(loc,value)=>{if(loc==="uTextured")texturedStates.push(value);},
    drawElements:noop
  };
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  view.loc={uTextured:"uTextured"};view.request=noop;
  view.wire=false;view.selected=-1;view.skeleton=null;view.grid=false;
  view.box={center:[0,0,0],scale:1};view.pan=[0,0,0];view.yaw=0;view.pitch=0;view.distance=4;
  const image={rgba:new Uint8Array(4),width:1,height:1};
  view.setMaterialTextures(new Map([[1,image],[0,null]]));
  const material=view.materialTextures.get(1);
  assert.equal(created,1);assert.equal(material.id,1);assert.equal(view.materialTextures.has(0),false);
  view.texture={id:"preview"};
  view.meshes=[{index:0,material:0,hasUV:true,vao:{},ib:{},count:3},
    {index:1,material:1,hasUV:true,vao:{},ib:{},count:3}];
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;
    bound.length=0;texturedStates.length=0;view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(bound,[{id:"preview"},material]);
  assert.deepEqual(texturedStates,[1,1]);
  view.setMaterialTextures(new Map());
  assert.deepEqual(deleted,[material]);
  assert.equal(view.materialTextures.size,0);
  view.setMaterialTextures(new Map([[1,image]]));
  view.meshes=[{index:1,material:1,hasUV:false,vao:{},ib:{},count:3}];
  texturedStates.length=0;
  try {
    globalThis.devicePixelRatio=1;view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(texturedStates,[0],"a mesh without UVs stays untextured");
});


test("hidden mesh indices are skipped while drawing unless selected",()=>{
  const view=Object.create(ModelViewport.prototype),noop=()=>{};
  let draws=0;
  view.gl={
    COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,
    TRIANGLES:6,UNSIGNED_INT:7,ELEMENT_ARRAY_BUFFER:8,TEXTURE0:10,TEXTURE_2D:11,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform3fv:noop,uniform1f:noop,uniform4fv:noop,bindVertexArray:noop,
    bindBuffer:noop,uniform1i:noop,drawElements:()=>draws++
  };
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  view.loc={};view.request=noop;view.wire=false;view.selected=-1;view.skeleton=null;view.grid=false;
  view.box={center:[0,0,0],scale:1};view.pan=[0,0,0];view.yaw=0;view.pitch=0;view.distance=4;
  view.meshes=[{index:0,vao:{},ib:{},count:3},{index:1,vao:{},ib:{},count:3}];
  view.hidden=new Set([1]);
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;
    view.draw();assert.equal(draws,1);
    view.selected=1;view.draw();assert.equal(draws,2,"selection overrides the hidden group");
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
});


test("alphaClass separates opaque, cutout and blended textures",()=>{
  assert.equal(alphaClass(null),"opaque");
  assert.equal(alphaClass({rgba:Uint8Array.of(1,2,3,255,4,5,6,255)}),"opaque");
  assert.equal(alphaClass({rgba:Uint8Array.of(1,2,3,255,4,5,6,0)}),"cutout");
  assert.equal(alphaClass({rgba:Uint8Array.of(1,2,3,128)}),"blend");
  assert.equal(alphaClass({rgba:Uint8Array.of(0,0,0,0)}),"cutout","fully transparent stays a cutout");
});

test("blended materials draw after opaque meshes, back to front, with depth writes off",()=>{
  const view=Object.create(ModelViewport.prototype),noop=()=>{};
  const order=[],states=[];
  view.gl={
    COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,BLEND:5,
    SRC_ALPHA:6,ONE_MINUS_SRC_ALPHA:7,TRIANGLES:8,UNSIGNED_INT:9,ELEMENT_ARRAY_BUFFER:10,
    TEXTURE0:11,TEXTURE_2D:12,LEQUAL:13,LESS:14,ONE:15,
    depthFunc:value=>states.push("depthFunc"+value),
    viewport:noop,clearColor:noop,clear:noop,uniformMatrix4fv:noop,uniform3fv:noop,
    uniform1f:noop,uniform4fv:noop,uniform1i:noop,bindBuffer:noop,useProgram:noop,
    activeTexture:noop,bindTexture:noop,
    enable:kind=>states.push("enable"+kind),disable:kind=>states.push("disable"+kind),
    blendFuncSeparate:(...factors)=>states.push(factors),depthMask:value=>states.push("depthMask"+value),
    bindVertexArray:vao=>order.push(vao),drawElements:noop
  };
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  view.loc={};view.request=noop;view.wire=false;view.selected=-1;view.skeleton=null;view.grid=false;
  view.box={center:[0,0,0],scale:1};view.pan=[0,0,0];view.yaw=0;view.pitch=0;view.distance=4;
  view.texture="preview";view.textureAlpha="opaque";
  view.materialTextures=new Map([[1,{}],[2,{}]]);
  view.materialAlpha=new Map([[1,"blend"],[2,"blend"]]);
  view.meshes=[
    {index:0,material:0,hasUV:true,vao:"opaque",ib:{},count:3,center:[0,0,10]},
    {index:1,material:1,hasUV:true,vao:"near",ib:{},count:3,center:[0,0,1]},
    {index:2,material:2,hasUV:true,vao:"far",ib:{},count:3,center:[0,0,20]}
  ];
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(order,["opaque","far","near",null],"opaque first, then blended far to near, then unbind");
  assert.ok(states.includes("enable5"),"blend enabled for translucent meshes");
  assert.deepEqual(states.filter(Array.isArray),[[6,7,15,7],[6,7,15,7]],
    "straight RGB uses source alpha; coverage uses ONE so translucent fragments preserve opaque backing");
  assert.ok(states.includes("depthMaskfalse"),"depth writes disabled while blending");
  assert.ok(states.includes("depthFunc13"),"blended meshes use LEQUAL against the opaque depth");
  assert.deepEqual(states.slice(-3),["disable5","depthMasktrue","depthFunc14"],"state restored after the pass");
});


test("blended meshes sort in the normalized space the camera uses",()=>{
  // The raw centroids would sort B before A, but after the model center/scale
  // transform A is nearer to the eye than B.
  const view=Object.create(ModelViewport.prototype),noop=()=>{};
  const order=[];
  view.gl={
    COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,BLEND:5,
    SRC_ALPHA:6,ONE_MINUS_SRC_ALPHA:7,TRIANGLES:8,UNSIGNED_INT:9,ELEMENT_ARRAY_BUFFER:10,
    TEXTURE0:11,TEXTURE_2D:12,LEQUAL:13,LESS:14,ONE:15,
    viewport:noop,clearColor:noop,clear:noop,uniformMatrix4fv:noop,uniform3fv:noop,
    uniform1f:noop,uniform4fv:noop,uniform1i:noop,bindBuffer:noop,useProgram:noop,
    enable:noop,disable:noop,blendFuncSeparate:noop,depthMask:noop,depthFunc:noop,
    activeTexture:noop,bindTexture:noop,
    bindVertexArray:vao=>order.push(vao),drawElements:noop
  };
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  view.loc={};view.request=noop;view.wire=false;view.selected=-1;view.skeleton=null;view.grid=false;
  view.box={center:[0,100,0],scale:0.01};view.pan=[0,0,0];view.yaw=0;view.pitch=0;view.distance=4;
  view.texture="preview";view.textureAlpha="opaque";
  view.materialTextures=new Map([[1,{}],[2,{}]]);
  view.materialAlpha=new Map([[1,"blend"],[2,"blend"]]);
  view.meshes=[
    {index:1,material:1,hasUV:true,vao:"A",ib:{},count:3,center:[0,100,1]},
    {index:2,material:2,hasUV:true,vao:"B",ib:{},count:3,center:[0,90,0]}
  ];
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(order,["B","A",null],"the nearer normalized mesh draws last");
});

test("camera override drives the view matrix and restores the orbit",()=>{
  const view=Object.create(ModelViewport.prototype),matrices=[],eyes=[];
  const noop=()=>{};
  view.gl={COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:(_,__,m)=>matrices.push([...m]),uniform1i:noop,
    uniform3fv:(loc,v)=>{if(loc==="uEye")eyes.push([...v]);},uniform1f:noop,bindVertexArray:noop};
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  Object.assign(view,{grid:false,wire:false,selected:-1,meshes:[],loc:{uEye:"uEye"},
    box:{center:[0,0,0],scale:1},pan:[0,0,0],yaw:.65,pitch:.32,distance:4.25,request:noop,
    cameraOverride:null,cameraSaved:null});
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;
    view.draw();
    view.setCameraOverride({eye:[0,0,5],at:[0,0,0],up:[0,1,0],fov:Math.PI/4});
    view.draw();
    assert.deepEqual([view.yaw,view.pitch,view.distance,view.pan],[.65,.32,4.25,[0,0,0]],
      "an override leaves the orbit state untouched");
    assert.notDeepEqual(matrices[1],matrices[0]);
    assert.deepEqual(eyes[1],[0,0,5]);
    // Orbit input while overridden is discarded when the override clears.
    view.yaw=1.2;view.pan=[9,9,9];
    view.setCameraOverride(null);
    assert.deepEqual([view.yaw,view.pitch,view.distance,view.pan],[.65,.32,4.25,[0,0,0]]);
    view.draw();
    assert.deepEqual(matrices[2],matrices[0]);
    // The fov guard keeps the default 45 degrees outside 0.05-3 rad.
    view.setCameraOverride({eye:[0,0,5],at:[0,0,0],up:[0,1,0],fov:0.01});
    view.draw();
    view.setCameraOverride({eye:[0,0,5],at:[0,0,0],up:[0,1,0],fov:Math.PI/4});
    view.draw();
    assert.deepEqual(matrices[3],matrices[4]);
    view.setCameraOverride({eye:[0,0,5],at:[0,0,0],up:[0,1,0],fov:Math.PI/3});
    view.draw();
    assert.notDeepEqual(matrices[5],matrices[4]);
    assert.throws(()=>view.setCameraOverride({eye:[0,NaN,0],at:[0,0,0],fov:1}),/finite/);
    assert.throws(()=>view.setCameraOverride({eye:[0,0,0],at:[0,0,0],fov:NaN}),/fov/);
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
});



test("sphere, polyline and segment shapes extend the collision overlay geometry",()=>{
  const sphere=collisionOverlayGeometry([{type:"sphere",center:[1,2,3],radius:2}]);
  assert.equal(sphere.indices.length,3*32*2,"three 32-step great circles");
  assert.equal(collisionOverlayGeometry([{type:"sphere",center:[0,0,0],radius:0}]).indices.length,0);
  const polyline=collisionOverlayGeometry([{type:"polyline",points:[[0,0,0],[1,0,0],[1,1,0]]}]);
  assert.equal(polyline.indices.length,4);
  const segments=collisionOverlayGeometry([{type:"segments",points:[[0,0,0],[1,0,0],[2,0,0],[3,0,0]]}]);
  assert.equal(segments.indices.length,4);
});

test("cloth and NUNO overlays keep their own buffers and toggles",()=>{
  const view=Object.create(ModelViewport.prototype);
  const noop=()=>{},buffers=[],deleted=[];
  view.gl={ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,FLOAT:3,createVertexArray:()=>({}),bindVertexArray:noop,
    enableVertexAttribArray:noop,vertexAttribPointer:noop,bindBuffer:noop,
    deleteVertexArray:x=>deleted.push(x),deleteBuffer:x=>deleted.push(x)};
  view.attrs=[0,1,2];view.request=noop;
  view.buffer=(target,data)=>{buffers.push({target,data});return {target};};
  view.setClothOverlay([{type:"sphere",center:[0,0,0],radius:1}]);
  view.setNunoOverlay([{type:"polyline",points:[[0,0,0],[1,0,0]]}]);
  assert.equal(buffers.length,4);
  assert.ok(view.cloth.count>0);
  assert.equal(view.nuno.count,2);
  assert.notEqual(view.cloth.vao,view.nuno.vao);
  view.setClothVisible(false);view.setNunoVisible(false);
  assert.equal(view.clothVisible,false);assert.equal(view.nunoVisible,false);
  view.clearClothOverlay();
  assert.equal(view.cloth,null);
  assert.ok(view.nuno,"clearing one overlay keeps the other");
  view.clearNunoOverlay();
  assert.equal(deleted.length,6);
});

test("cloth topology overlay keeps its own buffer and toggle",()=>{
  const view=Object.create(ModelViewport.prototype);
  const noop=()=>{},buffers=[],deleted=[];
  view.gl={ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,FLOAT:3,createVertexArray:()=>({}),bindVertexArray:noop,
    enableVertexAttribArray:noop,vertexAttribPointer:noop,bindBuffer:noop,
    deleteVertexArray:x=>deleted.push(x),deleteBuffer:x=>deleted.push(x)};
  view.attrs=[0,1,2];view.request=noop;
  view.buffer=(target,data)=>{buffers.push({target,data});return {target};};
  view.setNunoOverlay([{type:"polyline",points:[[0,0,0],[1,0,0]]}]);
  view.setTopologyOverlay([{type:"segments",points:[[0,0,0],[1,0,0],[1,0,0],[2,0,0]]}]);
  assert.equal(buffers.length,4);
  assert.equal(view.topology.count,4);
  assert.notEqual(view.nuno.vao,view.topology.vao);
  view.setTopologyVisible(false);
  assert.equal(view.topologyVisible,false);
  view.clearTopologyOverlay();
  assert.equal(view.topology,null);
  assert.ok(view.nuno,"clearing the topology keeps the NUNO point overlay");
  assert.equal(deleted.length,3);
});

test("overlay line limits stop geometry expansion",()=>{
  const shapes=[{type:"sphere",center:[0,0,0],radius:1}];
  assert.throws(()=>collisionOverlayGeometry(shapes,95),/line limit/);
  assert.equal(collisionOverlayGeometry(shapes,96).indices.length,192);
});
test("dynamic cloth overlays update in place and stay outside the model meshes",()=>{
  const view=Object.create(ModelViewport.prototype);
  const noop=()=>{},deleted=[],uploads=[];
  view.gl={ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,FLOAT:3,createVertexArray:()=>({}),bindVertexArray:noop,
    enableVertexAttribArray:noop,vertexAttribPointer:noop,bindBuffer:noop,
    bufferSubData:(target,offset,data)=>uploads.push({target,offset,data:[...data]}),
    deleteVertexArray:x=>deleted.push(x),deleteBuffer:x=>deleted.push(x)};
  view.attrs=[0,1,2];view.request=noop;view.meshes=[];
  view.buffer=(target,data)=>({target,data});
  view.setDynamicLineOverlay("dynamics",3);
  assert.equal(view.dynamics.capacity,3);
  assert.equal(view.dynamics.count,0);
  view.updateDynamicLineOverlay("dynamics",Float32Array.of(0,0,0,1,0,0,0,1,0));
  assert.equal(view.dynamics.count,3);
  assert.deepEqual(uploads,[{target:1,offset:0,data:[0,0,0,1,0,0,0,1,0]}]);
  assert.throws(()=>view.updateDynamicLineOverlay("dynamics",new Float32Array(12)),/capacity/);
  assert.equal(view.meshes.length,0,"the overlay is never a model mesh");
  view.setClothDynamicsVisible(true);
  assert.equal(view.clothDynamicsVisible,true);
  view.clearClothDynamics();
  assert.equal(view.dynamics,null);
  assert.equal(deleted.length,3,"the vertex array and both buffers are released");
});

test("sampler objects cache one per effective state and bind per unit",()=>{
  const view=Object.create(ModelViewport.prototype);
  const created=[],bound=[],params=[];
  view.request=()=>{};
  view.gl={
    TEXTURE_MIN_FILTER:1,TEXTURE_MAG_FILTER:2,TEXTURE_WRAP_S:3,TEXTURE_WRAP_T:4,
    LINEAR:10,NEAREST:11,LINEAR_MIPMAP_LINEAR:12,REPEAT:20,CLAMP_TO_EDGE:21,MIRRORED_REPEAT:22,
    createSampler:()=>{const sampler={id:created.length+1};created.push(sampler);return sampler;},
    bindSampler:(unit,sampler)=>bound.push([unit,sampler.id]),
    samplerParameteri:(sampler,param,value)=>params.push([sampler.id,param,value])
  };
  const ramp=view.applySampler(2,ROLES.TOON_RAMP);
  assert.equal(ramp.minFilter,"linear");assert.equal(ramp.wrapS,"clamp");
  view.applySampler(2,ROLES.TOON_RAMP);
  assert.equal(created.length,1,"the same state reuses one sampler object");
  assert.deepEqual(bound,[[2,1],[2,1]]);
  const lookup=view.applySampler(1,ROLES.DISCRETE_LOOKUP);
  assert.equal(created.length,2);
  assert.equal(lookup.minFilter,"nearest");
  assert.deepEqual(params.slice(0,4),[[1,1,10],[1,2,10],[1,3,21],[1,4,21]]);
  view.setSamplerOverrides(new Map([[0,{filter:"nearest",address:"mirror"}]]));
  const overridden=view.applySampler(0,ROLES.TOON_RAMP,0);
  assert.equal(overridden.source,"manual-override");
  assert.equal(overridden.address,"mirror");
  assert.equal(created.length,3,"an override resolves to a different sampler state");
});

test("sampler policy still resolves when sampler objects are unavailable",()=>{
  const view=Object.create(ModelViewport.prototype);
  view.gl={};
  const state=view.applySampler(0,ROLES.NORMAL_MAP);
  assert.equal(state.role,"normal-map");
  assert.equal(state.wrapS,"repeat");
  assert.equal(state.evidence,"Approximation - Hypothesis");
});

test("draw binds the material sampler with its classified role",()=>{
  const view=Object.create(ModelViewport.prototype),calls=[],noop=()=>{};
  view.gl={COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform1i:noop,uniform3fv:noop,uniform1f:noop,uniform4fv:noop,
    bindVertexArray:noop,bindBuffer:noop,drawElements:noop,activeTexture:noop,bindTexture:noop};
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  view.grid=false;view.wire=false;view.selected=-1;
  view.box={center:[0,0,0],scale:1};view.pan=[0,0,0];view.yaw=0;view.pitch=0;view.distance=4;view.loc={};
  view.materialTextures=new Map([[2,{id:"map"}]]);
  view.materialRoles=new Map([[2,ROLES.NORMAL_MAP]]);
  view.meshes=[{index:0,material:2,hasUV:true,vao:{},ib:{},count:3}];
  view.applySampler=(unit,role,material)=>{calls.push([unit,role,material]);return null;};
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(calls,[[0,ROLES.NORMAL_MAP,2]]);
});

test("a manual preview texture keeps the mesh material's sampler override",()=>{
  const view=Object.create(ModelViewport.prototype),params=[],noop=()=>{};
  view.gl={COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform1i:noop,uniform3fv:noop,uniform1f:noop,uniform4fv:noop,
    bindVertexArray:noop,bindBuffer:noop,drawElements:noop,activeTexture:noop,bindTexture:noop,
    TEXTURE_MIN_FILTER:1,TEXTURE_MAG_FILTER:2,TEXTURE_WRAP_S:3,TEXTURE_WRAP_T:4,
    LINEAR:10,NEAREST:11,LINEAR_MIPMAP_LINEAR:12,REPEAT:20,CLAMP_TO_EDGE:21,MIRRORED_REPEAT:22,
    createSampler:()=>({}),bindSampler:noop,
    samplerParameteri:(sampler,param,value)=>params.push([param,value])};
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  view.grid=false;view.wire=false;view.selected=-1;
  view.box={center:[0,0,0],scale:1};view.pan=[0,0,0];view.yaw=0;view.pitch=0;view.distance=4;view.loc={};
  view.texture={id:"preview"};view.textureRole="base-colour";
  view.materialTextures=new Map();view.materialRoles=new Map();
  view.samplerOverrides=new Map([[2,{filter:"nearest"}]]);
  view.meshes=[{index:0,material:2,hasUV:true,vao:{},ib:{},count:3}];
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(params.slice(0,4),[[1,11],[2,11],[3,20],[4,20]],
    "the override's nearest filter is applied to the manual preview");
});

test("a failed material upload releases earlier uploads from the same call",()=>{
  const view=Object.create(ModelViewport.prototype);
  const deleted=[];let created=0,uploads=0;
  view.gl={TEXTURE_2D:1,RGBA:2,UNSIGNED_BYTE:3,LINEAR:4,REPEAT:5,UNPACK_ALIGNMENT:6,NO_ERROR:0,
    activeTexture(){},bindTexture(){},pixelStorei(){},texParameteri(){},
    getParameter:()=>4096,getError:()=>0,
    createTexture:()=>({id:++created}),
    deleteTexture:texture=>deleted.push(texture),
    texImage2D:()=>{if(++uploads===2)throw new Error("upload failed");}
  };
  view.request=()=>{};
  const image={rgba:new Uint8Array(4),width:1,height:1};
  assert.throws(()=>view.setMaterialTextures(new Map([[0,image],[1,image]])),/upload failed/);
  assert.equal(view.materialTextures.size,0);
  assert.equal(view.materialAlpha.size,0);
  assert.equal(deleted.length,1,"the first uploaded texture is released");
  assert.equal(deleted[0].id,1);
});

test("staged material resources commit atomically and release the previous owner only after swap",()=>{
  const makeView=()=>{
    const view=Object.create(ModelViewport.prototype),deleted=[];let id=0,uploads=0;
    view.gl={TEXTURE0:1,TEXTURE_2D:2,RGBA:3,UNSIGNED_BYTE:4,LINEAR:5,REPEAT:6,
      UNPACK_ALIGNMENT:7,NO_ERROR:0,MAX_TEXTURE_SIZE:8,activeTexture(){},bindTexture(){},pixelStorei(){},
      texParameteri(){},getParameter:()=>4096,getError:()=>0,createTexture:()=>({id:++id}),
      deleteTexture:t=>deleted.push(t),texImage2D(){uploads++;}};
    view.request=()=>{};view.disposed=false;view.materialGeneration=0;view.materialStages=new Set();
    view.materialTextures=new Map([[9,{id:"old-material"}]]);view.materialAlpha=new Map([[9,"opaque"]]);
    view.materialRoles=new Map([[9,"old-role"]]);view.texture={id:"old-fallback"};view.textureAlpha="opaque";
    return {view,deleted,get uploads(){return uploads;}};
  };
  const image={rgba:new Uint8Array(4),width:1,height:1};
  const a=makeView(),b=makeView();
  const staged=a.view.stageMaterialResources({images:new Map([[1,image]]),roles:new Map([[1,"base-colour"]]),
    fallbackImage:image,fallbackRole:"preview",preflight:plan=>{assert.deepEqual(plan,{textureCount:2,bytes:8,materials:1,fallback:true});return true;}});
  assert.equal(a.deleted.length,0);assert.equal(a.view.materialTextures.get(9).id,"old-material");
  assert.equal(a.uploads,2,"one GPU upload is created for each material and fallback entry");
  assert.equal(a.view.commitMaterialResources(staged,{isCurrent:()=>true}),true);
  assert.deepEqual(a.deleted.map(t=>t.id),["old-material","old-fallback"]);
  assert.equal(a.view.materialTextures.get(1).id,1);assert.equal(a.view.texture.id,2);
  assert.equal(a.view.materialRoles.get(1),"base-colour");
  assert.equal(a.view.commitMaterialResources(staged),false,"a handle cannot commit twice");
  const other=b.view.stageMaterialResources({images:new Map([[1,image]])});
  assert.equal(a.view.rollbackMaterialResources(other),false,"a viewport cannot dispose another viewport's stage");
  assert.equal(b.deleted.length,0);
  assert.equal(b.view.commitMaterialResources(other,null),true,"hostile optional commit arguments cannot strand a valid stage");
});

test("committing a material-only stage releases the previous fallback texture",()=>{
  const view=Object.create(ModelViewport.prototype),deleted=[];let id=0;
  view.gl={TEXTURE0:1,TEXTURE_2D:2,RGBA:3,UNSIGNED_BYTE:4,LINEAR:5,REPEAT:6,
    UNPACK_ALIGNMENT:7,NO_ERROR:0,MAX_TEXTURE_SIZE:8,activeTexture(){},bindTexture(){},pixelStorei(){},
    texParameteri(){},getParameter:()=>4096,getError:()=>0,createTexture:()=>({id:++id}),deleteTexture:t=>deleted.push(t),texImage2D(){}};
  view.request=()=>{};view.disposed=false;view.materialGeneration=0;view.materialStages=new Set();view.materialCleanupQuarantine=new Set();
  view.materialTextures=new Map();view.materialAlpha=new Map();view.materialRoles=new Map();
  view.texture={id:"old-fallback"};view.textureAlpha="opaque";view.textureRole="legacy";
  const image={rgba:new Uint8Array(4),width:1,height:1};
  const stage=view.stageMaterialResources({images:new Map([[0,image],[1,image]])});
  assert.equal(view.commitMaterialResources(stage),true);
  assert.deepEqual(deleted.map(t=>t.id),["old-fallback"],"the unused fallback is released on swap");
  assert.equal(view.texture,null,"a material-only commit does not keep a deleted fallback reference");
});

test("staged upload failures preserve live state and attempt every staged cleanup",()=>{
  const view=Object.create(ModelViewport.prototype),deleted=[],cleanup=[];let created=0,uploads=0;
  view.gl={TEXTURE0:1,TEXTURE_2D:2,RGBA:3,UNSIGNED_BYTE:4,LINEAR:5,REPEAT:6,UNPACK_ALIGNMENT:7,
    NO_ERROR:0,MAX_TEXTURE_SIZE:8,activeTexture(){},bindTexture(){},pixelStorei(){},texParameteri(){},
    getParameter:()=>4096,getError:()=>0,createTexture:()=>({id:++created}),
    deleteTexture(texture){deleted.push(texture);if(texture.id===1)throw new Error("delete failed");},
    texImage2D(){if(++uploads===2)throw new Error("upload failed");}};
  view.request=()=>{};view.disposed=false;view.materialGeneration=0;view.materialStages=new Set();
  const old={id:"old"};view.materialTextures=new Map([[4,old]]);view.materialAlpha=new Map([[4,"opaque"]]);
  view.materialRoles=new Map([[4,"role"]]);view.texture={id:"fallback"};view.textureAlpha="opaque";view.textureRole="legacy";
  const image={rgba:new Uint8Array(4),width:1,height:1};
  assert.throws(()=>view.stageMaterialResources({images:new Map([[0,image],[1,image]]),
    onCleanupFailure:failure=>cleanup.push(failure)}),/upload failed/);
  assert.deepEqual(deleted.map(t=>t.id),[1,2],"cleanup is attempted for the upload that failed and every earlier allocation");
  assert.equal(cleanup.length,1,"the failed disposer is reported for ledger quarantine");
  assert.equal(view.materialTextures.get(4),old);assert.equal(view.texture.id,"fallback");
  assert.equal(view.materialRoles.get(4),"role");
});

test("staging preflight refusal, stale generation, and caller identity guard do not mutate live resources",()=>{
  const view=Object.create(ModelViewport.prototype),deleted=[];let id=0;
  view.gl={TEXTURE0:1,TEXTURE_2D:2,RGBA:3,UNSIGNED_BYTE:4,LINEAR:5,REPEAT:6,UNPACK_ALIGNMENT:7,
    NO_ERROR:0,MAX_TEXTURE_SIZE:8,activeTexture(){},bindTexture(){},pixelStorei(){},texParameteri(){},
    getParameter:()=>4096,getError:()=>0,createTexture:()=>({id:++id}),deleteTexture:t=>deleted.push(t),texImage2D(){}};
  view.request=()=>{};view.disposed=false;view.materialGeneration=0;view.materialStages=new Set();
  const old={id:"old"};view.materialTextures=new Map([[4,old]]);view.materialAlpha=new Map();view.materialRoles=new Map();
  const image={rgba:new Uint8Array(4),width:1,height:1};
  assert.throws(()=>view.stageMaterialResources({images:new Map([[0,image]]),preflight:()=>({ok:false,reason:"cap"})}),/cap/);
  assert.equal(id,0,"refusal happens before any GPU allocation");
  const stale=view.stageMaterialResources({images:new Map([[0,image]])});
  assert.equal(view.commitMaterialResources(stale,{isCurrent:()=>false}),false);
  assert.equal(deleted.length,1);assert.equal(view.materialTextures.get(4),old);
  const modelStage=view.stageMaterialResources({images:new Map([[0,image]])});
  view.invalidateMaterialStages();
  assert.equal(deleted.length,2,"generation invalidation rolls back outstanding allocations immediately");
  assert.equal(view.commitMaterialResources(modelStage),false,"a generation change makes the stage stale");
  assert.equal(deleted.length,2);assert.equal(view.materialTextures.get(4),old);
});

test("material planning rejects canonical ID collisions and malformed keys before allocation",()=>{
  const view=Object.create(ModelViewport.prototype);let created=0;
  view.gl={MAX_TEXTURE_SIZE:8,getParameter:()=>4096,createTexture:()=>{created++;return{};}};
  view.disposed=false;view.materialGeneration=0;view.materialStages=new Set();
  const image={rgba:new Uint8Array(4),width:1,height:1};
  assert.throws(()=>view.stageMaterialResources({images:new Map([[1,image],["1",image]])}),/Duplicate canonical material ID/);
  assert.throws(()=>view.stageMaterialResources({images:new Map([["01",image]])}),/canonical non-negative/);
  assert.throws(()=>view.stageMaterialResources({images:new Map([[0,image]]),roles:new Map([[1,"a"],["1","b"]])}),/Duplicate canonical material role ID/);
  assert.equal(created,0,"all IDs are validated before preflight or allocation");
});

test("only the first stage in a generation can commit, and competing resources roll back once",()=>{
  const view=Object.create(ModelViewport.prototype),deleted=[];let id=0;
  view.gl={TEXTURE0:1,TEXTURE_2D:2,RGBA:3,UNSIGNED_BYTE:4,LINEAR:5,REPEAT:6,UNPACK_ALIGNMENT:7,
    NO_ERROR:0,MAX_TEXTURE_SIZE:8,activeTexture(){},bindTexture(){},pixelStorei(){},texParameteri(){},
    getParameter:()=>4096,getError:()=>0,createTexture:()=>({id:++id}),deleteTexture:t=>deleted.push(t),texImage2D(){}};
  view.request=()=>{};view.disposed=false;view.materialGeneration=0;view.materialStages=new Set();view.materialCleanupQuarantine=new Set();
  view.materialTextures=new Map();view.materialAlpha=new Map();view.materialRoles=new Map();view.texture=null;
  const image={rgba:new Uint8Array(4),width:1,height:1};
  const first=view.stageMaterialResources({images:new Map([[0,image]])});
  const second=view.stageMaterialResources({images:new Map([[1,image]])});
  assert.equal(view.commitMaterialResources(first),true);
  assert.equal(view.commitMaterialResources(second),false);
  assert.equal(second.state,"rolled-back");
  assert.deepEqual(deleted.map(t=>t.id),[2]);
  assert.equal(view.rollbackMaterialResources(second),false);
  assert.deepEqual(deleted.map(t=>t.id),[2],"a terminal stage cannot dispose twice");
});

test("legacy setters and hostile caller guards cannot publish stale staged resources",()=>{
  const view=Object.create(ModelViewport.prototype),deleted=[];let id=0;
  view.gl={TEXTURE0:1,TEXTURE_2D:2,RGBA:3,UNSIGNED_BYTE:4,LINEAR:5,REPEAT:6,UNPACK_ALIGNMENT:7,
    NO_ERROR:0,MAX_TEXTURE_SIZE:8,activeTexture(){},bindTexture(){},pixelStorei(){},texParameteri(){},
    getParameter:()=>4096,getError:()=>0,createTexture:()=>({id:++id}),deleteTexture:t=>deleted.push(t),texImage2D(){}};
  view.request=()=>{};view.disposed=false;view.materialGeneration=0;view.materialStages=new Set();view.materialCleanupQuarantine=new Set();
  view.materialTextures=new Map();view.materialAlpha=new Map();view.materialRoles=new Map();view.texture=null;view.textureRole="unknown";
  const image={rgba:new Uint8Array(4),width:1,height:1};
  const legacyStage=view.stageMaterialResources({images:new Map([[0,image]])});
  view.setMaterialRoles(new Map([[0,"legacy"]]));
  assert.equal(view.commitMaterialResources(legacyStage),false);
  assert.equal(legacyStage.state,"rolled-back");
  const guarded=view.stageMaterialResources({images:new Map([[1,image]])});
  assert.equal(view.commitMaterialResources(guarded,{isCurrent(){view.setTexture(null);return true;}}),false,
    "renderer rechecks generation after a reentrant identity callback");
  assert.equal(guarded.state,"rolled-back");
  assert.equal(deleted.length,2);
});

test("context loss and disposer failures release or quarantine each stage resource",()=>{
  const view=Object.create(ModelViewport.prototype),deleted=[],cleanup=[];let id=0,lost=false;
  view.gl={TEXTURE0:1,TEXTURE_2D:2,RGBA:3,UNSIGNED_BYTE:4,LINEAR:5,REPEAT:6,UNPACK_ALIGNMENT:7,
    NO_ERROR:0,MAX_TEXTURE_SIZE:8,activeTexture(){},bindTexture(){},pixelStorei(){},texParameteri(){},
    isContextLost:()=>lost,getParameter:()=>4096,getError:()=>0,createTexture:()=>({id:++id}),
    deleteTexture:t=>{deleted.push(t);if(t.id===1)throw new Error("lost delete");},texImage2D(){}};
  view.request=()=>{};view.disposed=false;view.materialGeneration=0;view.materialStages=new Set();view.materialCleanupQuarantine=new Set();
  view.materialTextures=new Map();view.materialAlpha=new Map();view.materialRoles=new Map();view.texture=null;
  const image={rgba:new Uint8Array(4),width:1,height:1};
  lost=true;
  assert.throws(()=>view.stageMaterialResources({images:new Map([[0,image]])}),/context is lost/);
  assert.equal(id,0);
  lost=false;
  const stage=view.stageMaterialResources({images:new Map([[0,image],[1,image]]),
    onCleanupFailure:failure=>cleanup.push(failure)});
  lost=true;
  assert.equal(view.commitMaterialResources(stage),false);
  assert.deepEqual(deleted.map(t=>t.id),[1,2]);
  assert.equal(cleanup.length,1);
  assert.equal(view.materialCleanupQuarantine.has(cleanup[0].texture),true);
  assert.equal(view.rollbackMaterialResources(stage),false);
});

test("flat draw programs rotate uploaded indices while ordinary ones are untouched",()=>{
  const noop=()=>{};
  const make=()=>{
    const view=Object.create(ModelViewport.prototype),uploads=[];
    view.gl={ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,FLOAT:3,UNSIGNED_BYTE:4,
      createVertexArray:()=>({}),bindVertexArray:noop,bindBuffer:noop,
      enableVertexAttribArray:noop,vertexAttribPointer:noop};
    view.attrs=[0,1,2];view.skinAttrs=[3,4];view.request=noop;
    view.buffer=(target,data)=>{uploads.push(data);return {target};};
    return {view,uploads};
  };
  // [0,1,2] is a list triangle; [2,1,3] is an odd strip triangle whose D3D
  // leading vertex is the middle one (position 1).
  const mesh={positions:new Float32Array(18),normals:new Float32Array(18),
    indices:Uint32Array.of(0,1,2,2,1,3),leading:Uint8Array.of(0,1)};
  const plain=make();
  plain.view.flatVaryings=false;
  const uploaded=plain.view.upload(mesh);
  assert.equal(uploaded.indices,mesh.indices,"no flat varying: the source array is uploaded unchanged");
  assert.equal(plain.uploads.at(-1),mesh.indices);
  const flat=make();
  flat.view.flatVaryings=true;
  const corrected=flat.view.upload(mesh);
  assert.deepEqual([...corrected.indices],[1,2,0,3,2,1]);
  assert.deepEqual([...flat.uploads.at(-1)],[1,2,0,3,2,1]);
  assert.deepEqual([...mesh.indices],[0,1,2,2,1,3],"the parsed mesh is never mutated");
  assert.equal(corrected.count,6);
});
test("the free camera draws from its own eye and leaves the orbit state alone",()=>{
  const view=Object.create(ModelViewport.prototype),eyes=[],matrices=[],noop=()=>{};
  view.gl={COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:3,CULL_FACE:4,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:(_,__,m)=>matrices.push([...m]),uniform1i:noop,uniform1f:noop,uniform4fv:noop,
    uniform3fv:(loc,v)=>{if(loc==="uEye")eyes.push([...v]);},bindVertexArray:noop};
  view.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  Object.assign(view,{grid:false,wire:false,selected:-1,meshes:[],loc:{uEye:"uEye"},
    box:{center:[0,0,0],scale:1,radius:1},pan:[1,2,3],yaw:.65,pitch:.32,distance:4,
    cameraMode:"fly",fly:{position:[5,6,7],yaw:.1,pitch:-.2,velocity:[0,0,0]}});
  const orbit={yaw:view.yaw,pitch:view.pitch,distance:view.distance,pan:[...view.pan]};
  const original=globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio=1;
    view.draw();
    view.cameraMode="orbit";view.draw();
  } finally {
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
  assert.deepEqual(eyes[0],[5,6,7],"the fly eye is the camera position, not the orbit pivot");
  assert.notDeepEqual(eyes[0],eyes[1]);
  assert.deepEqual({yaw:view.yaw,pitch:view.pitch,distance:view.distance,pan:view.pan},orbit,
    "drawing in free-fly never writes the orbit state");
  assert.deepEqual(view.fly,{position:[5,6,7],yaw:.1,pitch:-.2,velocity:[0,0,0]});
  assert.notDeepEqual(matrices[0],matrices[1]);
});

test("bound Compare wheel, orbit and pan use the pending layout before input",()=>{
  const env=mockResizeCanvas();
  try {
    const view=new ModelViewport(env.canvas,null,{preserveFitOnResize:true});
    // Wheel zoom-in must clamp against the resized distance first.
    view.distance=34;
    env.canvas.clientWidth=200;env.canvas.clientHeight=600;
    const portraitFit=view.fitDistance();
    env.handlers.wheel({preventDefault(){},deltaY:Math.log(.9)/.001});
    assert.ok(Math.abs(view.distance-31.5)<1e-9);
    assert.equal(view.fitDenominator,portraitFit);
    env.callback();assert.ok(Math.abs(view.distance-31.5)<1e-9);
    view.reset();
    env.handlers.wheel({preventDefault(){},deltaY:Math.log(1.2)/.001});
    assert.ok(Math.abs(cameraState(view).zoom-1.2)<1e-9);
    const yaw=view.yaw,pitch=view.pitch;
    env.handlers.pointerdown({pointerId:1,pointerType:"mouse",clientX:0,clientY:0,button:0});
    env.canvas.clientWidth=400;env.canvas.clientHeight=300;
    env.handlers.pointermove({pointerId:1,clientX:20,clientY:10});
    assert.ok(Math.abs(view.yaw-(yaw-.18))<1e-9);
    assert.ok(Math.abs(view.pitch-(pitch+.09))<1e-9);
    assert.ok(Math.abs(cameraState(view).zoom-1.2)<1e-9);
    env.callback();
    env.handlers.pointerup({pointerId:1});
    env.handlers.pointerdown({pointerId:2,pointerType:"mouse",clientX:0,clientY:0,button:2});
    env.canvas.clientWidth=200;env.canvas.clientHeight=600;
    const before=view.pan.slice();
    env.handlers.pointermove({pointerId:2,clientX:10,clientY:0});
    assert.ok(Math.abs(view.pan[0]-(before[0]-Math.cos(view.yaw)*10*portraitFit*1.2*.0015))<1e-9);
    assert.ok(Math.abs(cameraState(view).zoom-1.2)<1e-9);
    env.callback();assert.ok(Math.abs(cameraState(view).zoom-1.2)<1e-9);
    view.dispose();
  } finally {env.restore();}
});

test("compare setSharedFrame applies one common model-space box and restores fit-each",()=>{
  const envA=mockResizeCanvas(),envB=mockResizeCanvas();
  try {
    const A=new ModelViewport(envA.canvas,null,{preserveFitOnResize:true});
    const B=new ModelViewport(envB.canvas,null,{preserveFitOnResize:true});
    const quad=(y0,y1)=>[{positions:Float32Array.from([0,y0,0, 1,y0,0, 1,y1,0, 0,y1,0]),indices:Uint32Array.from([0,1,2,0,2,3])}];
    const small=quad(0,1),tall=quad(0,40);
    A.setModel(small,{demo:false});B.setModel(tall,{demo:false});
    assert.notEqual(A.box.scale,B.box.scale,"fit-each normalizes each model independently");
    const frame=sharedScaleFrame([meshSpaceBounds(small),meshSpaceBounds(tall)],{aspect:envA.canvas.clientWidth/envA.canvas.clientHeight});
    assert.equal(frame.groundY,SHARED_GROUND_Y);
    A.yaw=1;B.yaw=1;A.distance=A.fitDistance()*1.25;B.distance=B.fitDistance()*1.25;
    const a=A.setSharedFrame(frame),b=B.setSharedFrame(frame);
    assert.deepEqual(A.box,B.box,"one common center, scale and radius");
    assert.equal(A.box.center[1],20,"ground reference Y=0 is inside the vertical extent");
    assert.equal(A.box.scale,2/40);
    assert.equal(A.fitDistance(),frame.distance);
    assert.equal(A.distance,B.distance,"equal bounded distance");
    assert.equal(a.fit,b.fit);
    assert.equal(A.fitDenominator,B.fitDenominator);
    A.reset();B.reset();
    assert.equal(A.distance,A.fitDistance());assert.equal(B.distance,B.fitDistance());
    assert.deepEqual(A.box,B.box,"reset keeps the shared box");
    A.setModel(small,{demo:false});
    assert.deepEqual(A.box,B.box,"a shared-frame pane keeps the common box on model replacement");
    const oldFit=B.fitDistance();
    const restore=B.setSharedFrame(null);
    assert.equal(B.sharedFrame,null);
    assert.deepEqual(B.box,B.fullBox,"disabling shared scale restores per-model fit-each");
    assert.equal(restore.fit,oldFit);
    assert.equal(B.distance,oldFit);
    A.dispose();B.dispose();
  } finally {envA.restore();envB.restore();}
});
