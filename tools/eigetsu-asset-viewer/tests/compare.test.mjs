// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {ComparisonController,cameraState,applyCameraState,compareIdentity,compareGeometryBytes,COMPARE_GEOMETRY_BUDGET,COMPARE_SLOTS,meshSpaceBounds,unionBounds,sharedScaleFrame,SHARED_GROUND_Y,SHARED_FOV,COMPARE_CAMERA_LIMITS} from "../src/compare.js";
import {ModelViewport} from "../src/renderer.js";

function fakeViewport(fit=2,label="vp"){
  return {
    label,disposed:false,wire:false,yaw:0,pitch:0,distance:fit,pan:[0,0,0],hidden:[],
    fit,fitDenominator:fit,preserveFitOnResize:true,sharedFrame:null,
    fullBox:{center:[0,0,0],scale:2/fit,radius:fit/2},box:null,
    fitDistance(){return this.fit;},
    // Simulate a real ResizeObserver callback using the explicit denominator,
    // never a read of fitDistance() as a mutation side effect.
    rescaleForResize(){
      const next=this.fitDistance(),previous=this.fitDenominator;
      if(Number.isFinite(next)&&next>0){
        if(Number.isFinite(previous)&&previous>0&&Math.abs(next-previous)>1e-9
          &&Number.isFinite(this.distance)&&this.distance>0)
          this.distance=Math.max(.35,Math.min(35,next*(this.distance/previous)));
        this.fitDenominator=next;
      }
    },
    resize(nextFit){this.fit=nextFit;this.rescaleForResize();this.request();},
    request(){this.requests=(this.requests??0)+1;},
    reset(){this.yaw=.65;this.pitch=.32;this.fitDenominator=this.fitDistance();this.distance=this.fitDenominator;this.pan=[0,0,0];this.request();},
    setModel(meshes){
      this.meshes=meshes;
      const b=meshSpaceBounds(meshes);
      this.fullBox=b?{center:b.min.map((v,i)=>(v+b.max[i])/2),scale:2/Math.max(...b.max.map((v,i)=>v-b.min[i])||1),
        radius:Math.hypot(...b.max.map((v,i)=>v-b.min[i]))/2}:{center:[0,0,0],scale:1,radius:1};
      this.box=this.sharedFrame?{center:[...this.sharedFrame.center],scale:this.sharedFrame.scale,radius:this.sharedFrame.radius}:this.fullBox;
      if(this.sharedFrame)this.fit=this.box.radius*this.box.scale;
      this.reset();
    },
    setSharedFrame(frame){
      this.sharedFrame=frame;
      const denom=this.fitDenominator>0?this.fitDenominator:this.fitDistance();
      const zoom=this.distance>0&&denom>0?this.distance/denom:1;
      this.box=frame?{center:[...frame.center],scale:frame.scale,radius:frame.radius}:this.fullBox;
      this.fit=this.box.radius*this.box.scale;
      this.fitDenominator=this.fit;
      this.distance=Math.max(.35,Math.min(35,this.fit*zoom));
      this.request();
      return {fit:this.fit,zoom:this.distance/this.fit};
    },
    setHidden(indices){this.hidden=[...indices];this.request();},
    setCameraChangeListener(fn){this.listener=fn;},
    notifyCameraChange(){this.rescaleForResize();this.listener?.();},
    dispose(){this.disposed=true;}
  };
}
function harness({models=[],fits={A:2,B:20},manual=false,geometryBudget=COMPARE_GEOMETRY_BUDGET,applyAppearance=null}={}){
  const created=[],disposed=[],turns=[],rejections=[],changes=[];
  const yieldTurn=manual?()=>new Promise(resolve=>{turns.push(resolve);}):()=>Promise.resolve();
  const flush=()=>{while(turns.length)turns.shift()();};
  const controller=new ComparisonController({
    createViewport(slot){const vp=fakeViewport(fits[slot]??2,slot);created.push(vp);return vp;},
    disposeViewport(slot,vp){vp.dispose();disposed.push([slot,vp]);},
    getModel:id=>models.find(m=>String(m.id)===String(id))??null,
    listModels:()=>models,
    geometryBudget,
    applyAppearance:applyAppearance??(()=>{}),
    onAdmissionRejected:entry=>rejections.push(entry),
    onChange:state=>changes.push(state),
    yieldTurn,
    describeIdentity:item=>compareIdentity(item)
  });
  return {controller,created,disposed,flush,rejections,changes,models};
}
const model=(id,name,size)=>({id,name,data:{submeshes:[
  {index:0,label:"Body",positions:new Float32Array(size*3),indices:new Uint32Array(6)},
  {index:1,label:"Trim",positions:new Float32Array(size*3),indices:new Uint32Array(6)}
]}});

test("normalized camera preserves orientation and zoom ratio across different model bounds",()=>{
  const small=fakeViewport(2,"small"),large=fakeViewport(20,"large");
  small.yaw=1.1;small.pitch=-.4;small.distance=2*1.5;small.pan=[.2,-.1,.05];
  const state=cameraState(small);
  assert.equal(state.zoom,1.5);
  assert.deepEqual(state.pan,[.2,-.1,.05]);
  assert.equal(applyCameraState(large,state),true);
  assert.equal(large.yaw,1.1);
  assert.equal(large.pitch,-.4);
  assert.equal(large.distance,30,"distance scales with the target viewport's fit distance");
  assert.deepEqual(large.pan,[.2,-.1,.05]);
  assert.equal(cameraState(large).zoom,1.5);
  large.pitch=9;
  applyCameraState(large,{pitch:9,zoom:0});
  assert.equal(large.pitch,1.5,"pitch is clamped");
  assert.equal(large.distance,30,"non-positive zoom is ignored");
});

test("identity never promotes a file-ID hint or unknown file to verified",()=>{
  assert.equal(compareIdentity({}).status,"unknown");
  assert.match(compareIdentity({}).text,/Unknown identity/);
  const hint=compareIdentity({},{matches:[],reference:{name:"Saber"}});
  assert.equal(hint.status,"hint");
  assert.match(hint.text,/File ID hint \(unverified\)/);
  const personal=compareIdentity({},{matches:[{name:"My label",status:"personal"},{name:"Saber",status:"reference"}]});
  assert.equal(personal.status,"personal");
  assert.match(personal.text,/Personal label/);
});

test("independent pane selection, linked normalized camera and independent sync toggle",async()=>{
  const models=[model("a","Small model",1),model("b","Large model",10)];
  const {controller,created,disposed}=await harness({models,fits:{A:2,B:20}});
  assert.equal(await controller.open(),true);
  assert.equal(controller.active,true);
  assert.equal(created.length,2);
  assert.equal(controller.state().slots.A.modelId,"a");
  assert.equal(controller.state().slots.B.modelId,"b");
  assert.equal(controller.state().slots.A.name,"Small model");
  assert.equal(controller.state().slots.B.name,"Large model");
  assert.deepEqual(controller.state().slots.A.meshes.map(m=>m.label),["Body","Trim"]);
  assert.equal(controller.state().slots.A.status,"ready");
  assert.equal(controller.state().slots.B.status,"ready");
  const [A,B]=created;
  assert.equal(A.meshes.length,2);
  assert.equal(B.meshes.length,2);

  // Orbit and zoom in A: with sync on, B matches yaw/pitch/zoom despite its
  // ten-times larger bounds.
  A.yaw=1.2;A.pitch=.25;A.distance=A.fitDistance()*1.4;A.pan=[.3,0,0];
  A.listener();
  assert.equal(B.yaw,1.2);
  assert.equal(B.pitch,.25);
  assert.equal(B.distance,B.fitDistance()*1.4);
  assert.deepEqual(B.pan,[.3,0,0]);

  controller.setSync(false);
  assert.equal(controller.sync,false);
  A.yaw=-.7;A.distance=A.fitDistance()*.8;A.listener();
  assert.equal(B.yaw,1.2);
  assert.equal(B.distance,B.fitDistance()*1.4);

  // Reset with sync disabled frames each model independently; no shared state
  // is copied from A onto B.
  B.yaw=-1;
  controller.reset();
  assert.equal(A.yaw,.65);
  assert.equal(B.yaw,.65);
  assert.equal(A.distance,A.fitDistance());
  assert.equal(B.distance,B.fitDistance());
  A.yaw=2;A.listener();
  assert.equal(B.yaw,.65,"sync off keeps B independent after reset");

  controller.setSync(true);
  assert.equal(B.yaw,2,"re-enabling sync aligns B with A's current camera");
  assert.equal(B.distance,B.fitDistance()*A.distance/A.fitDistance());

  // Mesh visibility is per pane.
  assert.equal(controller.setMeshVisibility("A","1"),true);
  assert.deepEqual(A.hidden,[0]);
  assert.deepEqual(B.hidden,[]);
  assert.equal(controller.setMeshVisibility("A","unknown"),false);

  // Selecting a different local model in B keeps A's model and camera.
  models.push(model("c","Third model",5));
  assert.equal(await controller.select("B","c"),true);
  assert.equal(controller.state().slots.A.modelId,"a");
  assert.equal(controller.state().slots.B.modelId,"c");
  assert.equal(controller.state().slots.B.name,"Third model");
  assert.equal(B.yaw,2);

  assert.equal(controller.close(),true);
  assert.equal(controller.active,false);
  assert.equal(disposed.length,2);
  assert.ok(disposed.every(([,vp])=>vp.disposed));
  assert.equal(controller.close(),false,"close is idempotent");
});

test("stale async selection, removed models and viewport errors never leak resources",async()=>{
  const models=[model("a","A",1),model("b","B",2)];
  const {controller,created,disposed,flush}=await harness({models,manual:true});
  const opening=controller.open();
  flush();
  await opening;
  assert.equal(created.length,2);
  const A=created[0];
  const first=controller.select("A","a");
  flush();
  await first;
  assert.equal(A.meshes.length,2);

  // A selection superseded before its yield completes is dropped.
  const stale=controller.select("A","b");
  const latest=controller.select("A","a");
  flush();
  await Promise.all([stale,latest]);
  assert.equal(controller.state().slots.A.modelId,"a");

  models.splice(0,1);
  assert.equal(controller.refreshModels(),true);
  assert.equal(controller.state().slots.A.status,"missing");
  assert.deepEqual(A.hidden,[]);
  assert.equal(A.meshes.length,0,"the stale viewport's geometry is cleared");
  assert.equal(controller.close(),true);
  assert.equal(disposed.length,2);
});

test("geometry estimate matches uploaded typed arrays including fallback UVs, skin and wire",()=>{
  const mesh={positions:new Float32Array(12),normals:new Float32Array(12),
    uvs:new Float32Array(8),indices:new Uint16Array(6),
    skin:{joints:new Uint8Array(16),weights:new Float32Array(16)}};
  assert.equal(compareGeometryBytes([mesh]),48+48+32+12+16+64);
  assert.equal(compareGeometryBytes([mesh],{wire:true}),48+48+32+12+16+64+6*8);
  const fallback={positions:new Float32Array(12),indices:new Uint16Array(6)};
  assert.equal(compareGeometryBytes([fallback]),48+32+12);
  // The fallback UV byte count is computed arithmetically, so plain typed-array
  // descriptors need no temporary Float32Array allocation in the estimator.
  assert.equal(compareGeometryBytes([{positions:{length:12,byteLength:48},indices:{length:6,byteLength:12}}]),48+32+12);
  assert.equal(compareGeometryBytes([]),0);
});

test("comparison geometry admission caps both panes, rejects before allocation and allows retry",async()=>{
  const small=model("a","Small",4),second=model("b","Second",4),big=model("c","Big",12);
  // Each model() has two submeshes of 4 vertices: 48 positions + 32 fallback
  // UVs + 24 indices = 104 bytes per submesh, 208 bytes per model.
  assert.equal(compareGeometryBytes(small.data.submeshes),208);
  assert.equal(compareGeometryBytes(big.data.submeshes),528);

  // At cap: both panes fit exactly (208 + 208 = 416).
  const atCap=harness({models:[small,second,big],geometryBudget:416});
  await atCap.controller.open();
  assert.equal(atCap.controller.state().slots.A.status,"ready");
  assert.equal(atCap.controller.state().slots.B.status,"ready");
  assert.equal(atCap.controller.debugCameraStates().A.geometryBytes,208);
  assert.equal(atCap.controller.debugCameraStates().B.geometryBytes,208);
  assert.equal(atCap.rejections.length,0);

  // One byte under the combined cap: A loads, B is refused before allocation.
  const over=harness({models:[small,second,big],geometryBudget:415});
  await over.controller.open();
  assert.equal(over.controller.state().slots.A.status,"ready");
  assert.equal(over.controller.state().slots.B.status,"missing");
  assert.equal(over.controller.state().slots.B.modelId,"");
  assert.equal(over.controller.debugCameraStates().A.geometryBytes,208);
  assert.equal(over.controller.debugCameraStates().B.geometryBytes,0);
  assert.equal(over.created[1].meshes?.length ?? 0,0,"no geometry uploaded to rejected pane");
  assert.equal(over.rejections.length,1);
  assert.equal(over.rejections[0].slot,"B");
  assert.match(over.rejections[0].reason,/comparison allocation budget/i);

  // Replacing a ready pane with an over-cap model preserves its safe state.
  assert.equal(await over.controller.select("A","c"),false);
  assert.equal(over.controller.state().slots.A.modelId,"a");
  assert.equal(over.controller.state().slots.A.status,"ready");
  assert.deepEqual(over.created[0].meshes,small.data.submeshes);
  assert.equal(over.controller.debugCameraStates().A.geometryBytes,208);
  assert.equal(over.rejections.length,2);
  assert.match(over.rejections[1].reason,/existing comparison view was kept/i);

  // A stale over-cap selection cannot clobber a concurrent valid selection.
  const race=harness({models:[small,big],geometryBudget:300});
  await race.controller.open({A:"",B:"",auto:false});
  await Promise.all([race.controller.select("A","c"),race.controller.select("A","a")]);
  assert.equal(race.controller.state().slots.A.modelId,"a");
  assert.equal(race.controller.state().slots.A.status,"ready");
  assert.equal(race.rejections.length,1);

  // Closing releases state; retry after raising the budget allocates cleanly.
  assert.equal(over.controller.close(),true);
  assert.equal(over.disposed.length,2);
  assert.equal(over.controller.debugCameraStates().A,null);
  assert.equal(over.controller.debugCameraStates().B,null);
  over.controller.geometryBudget=416;
  assert.equal(await over.controller.open(),true);
  assert.equal(over.controller.state().slots.A.status,"ready");
  assert.equal(over.controller.state().slots.B.status,"ready");
  assert.equal(over.controller.debugCameraStates().A.geometryBytes,208);
  assert.equal(over.controller.debugCameraStates().B.geometryBytes,208);

  // Removing a displayed model releases its accounted geometry bytes and GPU meshes.
  const activeA=over.created[2],kept=over.controller.state().slots.A.modelId;
  assert.equal(activeA.meshes.length,2);
  over.models.splice(over.models.findIndex(m=>m.id===kept),1);
  assert.equal(over.controller.refreshModels(),true);
  assert.equal(over.controller.state().slots.A.status,"missing");
  assert.equal(over.controller.debugCameraStates().A.geometryBytes,0);
  assert.equal(activeA.meshes.length,0);
  assert.equal(over.controller.close(),true);
  assert.ok(over.disposed.every(([,vp])=>vp.disposed));
});

test("renderer dispose releases textures, samplers and GL objects once",()=>{
  const created={program:0,vao:0,buffer:0,texture:0,sampler:0};
  const deleted={program:0,vao:0,buffer:0,texture:0,sampler:0};
  const noop=()=>{};
  const gl={
    ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,FLOAT:3,TEXTURE_2D:4,TEXTURE0:5,
    createProgram:()=>({kind:"program",n:++created.program}),deleteProgram:()=>deleted.program++,
    createVertexArray:()=>({kind:"vao",n:++created.vao}),deleteVertexArray:()=>deleted.vao++,
    createBuffer:()=>({kind:"buffer",n:++created.buffer}),deleteBuffer:()=>deleted.buffer++,
    createTexture:()=>({kind:"texture",n:++created.texture}),deleteTexture:()=>deleted.texture++,
    createSampler:()=>({kind:"sampler",n:++created.sampler}),deleteSampler:()=>deleted.sampler++,
    bindVertexArray:noop,bindBuffer:noop,enableVertexAttribArray:noop,vertexAttribPointer:noop,
    activeTexture:noop,bindTexture:noop,pixelStorei:noop,texImage2D:noop,texParameteri:noop,
    samplerParameteri:noop,bindSampler:noop,getParameter:()=>16384,getError:()=>0,
    getExtension:()=>({loseContext:noop})
  };
  const vp=Object.create(ModelViewport.prototype);
  vp.gl=gl;vp.disposed=false;vp.frame=0;vp.requests=0;
  vp.request=()=>{if(!vp.disposed)vp.requests++;};
  vp.meshes=[{vao:{},bufs:[{},{}],ib:{},lb:{}}];
  vp.gridMesh={vao:{},bufs:[{}]};
  vp.collision={vao:{},position:{},index:{}};
  vp.dynamics={vao:{},position:{},index:{}};
  vp.texture={};vp.rampTexture={};vp.boneTexture={};vp.prog={};
  vp.materialTextures=new Map([[0,{}],[1,{}]]);
  vp.samplerCache=new Map([["a",{}],["b",{}]]);
  vp.samplerOverrides=new Map([[0,"nearest"]]);
  vp.materialAlpha=new Map();vp.materialRoles=new Map();
  vp.skinMatrixCache=new Map([[0,new Float32Array(16)]]);
  vp.meshBounds=new Map([[0,{}]]);
  vp.dispose();
  assert.equal(vp.disposed,true);
  assert.equal(deleted.program,1);
  assert.equal(deleted.vao,4,"mesh, grid, collision and dynamics VAOs");
  assert.equal(deleted.buffer,9,"mesh data, index, line and grid buffers");
  assert.equal(deleted.texture,5,"single, two material, ramp and bone textures");
  assert.equal(deleted.sampler,2,"cached WebGL samplers are released");
  assert.equal(vp.meshes.length,0);
  assert.equal(vp.modelMeshes,null);
  assert.equal(vp.samplerCache.size,0);
  assert.equal(vp.skinMatrixCache.size,0);
  vp.request();
  assert.equal(vp.requests,0,"a disposed viewport queues no frames");
  vp.dispose();
  assert.equal(deleted.texture,5,"dispose is idempotent");
});

test("over-budget selection emits state rollback with visible honest rejection",async()=>{
  const small=model("a","Small",4),second=model("b","Second",4),big=model("c","Big",12);
  const h=await harness({models:[small,second,big],geometryBudget:416});
  await h.controller.open();
  const baseline=JSON.stringify(h.controller.state().slots.A);
  h.changes.length=0;h.rejections.length=0;

  assert.equal(await h.controller.select("A","c"),false);
  assert.ok(h.changes.length>0,"rejection emits state so the DOM selector rolls back");
  const rejected=h.changes.at(-1).slots.A;
  assert.equal(rejected.modelId,"a");
  assert.equal(rejected.status,"ready");
  assert.equal(rejected.name,"Small");
  assert.match(rejected.message,/comparison allocation budget/i);
  assert.match(rejected.message,/estimate, not actual VRAM/i);
  assert.match(rejected.message,/existing comparison view was kept/i);
  assert.deepEqual(h.created[0].meshes,small.data.submeshes,"no GPU allocation for the rejected model");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,208);
  assert.equal(h.rejections.length,1);
  assert.equal(h.rejections[0].stale,false);

  // Selecting the same retained model or a valid one clears the rejection text.
  assert.equal(await h.controller.select("A","a"),true);
  assert.equal(h.controller.state().slots.A.message,"");
  assert.equal(JSON.stringify(h.controller.state().slots.A),baseline);
  assert.equal(await h.controller.select("A","b"),true);
  assert.equal(h.controller.state().slots.A.modelId,"b");
  assert.equal(h.controller.state().slots.A.message,"");
  assert.equal(await h.controller.select("A","c"),false);
  assert.equal(h.controller.state().slots.A.modelId,"b");
  assert.match(h.controller.state().slots.A.message,/comparison allocation budget/i);

  // Close and reopen drop the rejection notice; a fresh over-budget attempt
  // reports it honestly again without leaking the prior pane's identity.
  assert.equal(h.controller.close(),true);
  assert.equal(await h.controller.open(),true);
  assert.equal(h.controller.state().slots.A.modelId,"a");
  assert.equal(h.controller.state().slots.A.message,"");
  assert.equal(h.controller.state().slots.B.message,"");
  assert.equal(await h.controller.select("B","c"),false);
  assert.equal(h.controller.state().slots.B.modelId,"b");
  assert.match(h.controller.state().slots.B.message,/comparison allocation budget/i);
  assert.equal(h.controller.close(),true);
});

test("stale over-budget rejection never clobbers an in-flight valid selection",async()=>{
  const small=model("a","Small",4),second=model("b","Second",4),big=model("c","Big",12);
  const h=await harness({models:[small,second,big],geometryBudget:416,manual:true});
  const opening=h.controller.open();h.flush();await opening;
  const inflight=h.controller.select("A","b");
  assert.equal(h.controller.state().slots.A.status,"loading");
  const stale=await h.controller.select("A","c");
  assert.equal(stale,false);
  assert.equal(h.controller.state().slots.A.modelId,"b","in-flight identity is retained");
  assert.equal(h.controller.state().slots.A.status,"loading");
  assert.equal(h.controller.state().slots.A.message,"Loading Second…");
  assert.deepEqual(h.rejections.at(-1),{
    slot:"A",modelId:"c",stale:true,
    ok:false,bytes:528,otherBytes:208,budget:416,
    reason:h.rejections.at(-1).reason
  });
  h.flush();
  assert.equal(await inflight,true);
  assert.equal(h.controller.state().slots.A.status,"ready");
  assert.equal(h.controller.state().slots.A.modelId,"b");
  assert.equal(h.controller.state().slots.A.message,"");
  assert.equal(h.controller.close(),true);
});

test("late wireframe toggle enforces cap, rolls back and keeps exact accounting",async()=>{
  const small=model("a","Small",4),second=model("b","Second",4);
  let wantWire=false;
  const h=await harness({models:[small,second],geometryBudget:416,
    applyAppearance:vp=>{vp.wire=wantWire;}});
  await h.controller.open();
  assert.equal(compareGeometryBytes(small.data.submeshes),208);
  assert.equal(compareGeometryBytes(small.data.submeshes,{wire:true}),304);
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,208);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,208);
  assert.equal(h.created[0].wire,false);

  // Turning wire on later would add 96 bytes per pane (608 > 416): reject and
  // keep both viewports and their accounted bytes unchanged.
  wantWire=true;
  h.changes.length=0;h.rejections.length=0;
  h.controller.refreshAppearance();
  assert.equal(h.created[0].wire,false,"A wire rolled back before any draw");
  assert.equal(h.created[1].wire,false,"B wire rolled back before any draw");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,208);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,208);
  assert.deepEqual(h.created[0].meshes,small.data.submeshes,"no new wire buffers");
  assert.equal(h.rejections.length,1);
  assert.equal(h.rejections[0].rejectedWire,true);
  assert.equal(h.rejections[0].bytes,608);
  assert.match(h.rejections[0].reason,/wireframe/i);
  assert.match(h.rejections[0].reason,/estimate, not actual VRAM/i);
  assert.ok(h.changes.length>0,"wire rejection emits state");
  assert.match(h.controller.state().slots.A.message,/wireframe/i);
  assert.match(h.controller.state().slots.B.message,/wireframe/i);
  assert.equal(h.controller.state().slots.A.status,"ready","retained model is still ready");
  assert.equal(h.controller.state().slots.A.modelId,"a");

  // Raising the budget lets the same transition succeed and updates accounting.
  h.controller.geometryBudget=608;
  h.controller.refreshAppearance();
  assert.equal(h.created[0].wire,true);
  assert.equal(h.created[1].wire,true);
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,304);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,304);
  assert.equal(h.controller.state().slots.A.message,"");
  assert.equal(h.controller.state().slots.B.message,"");

  // A subsequent admission still includes wireframe on both panes.
  const big=model("c","Big",12);
  h.models.push(big);
  assert.equal(await h.controller.select("A","c"),false);
  assert.equal(h.controller.state().slots.A.modelId,"a");
  assert.match(h.controller.state().slots.A.message,/comparison allocation budget/i);

  // Turning wire off does not free cached m.lb line buffers, so the
  // wire-inclusive reservation stays accounted until replacement/clear/dispose.
  wantWire=false;
  h.controller.refreshAppearance();
  assert.equal(h.created[0].wire,false);
  assert.equal(h.created[1].wire,false);
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,304);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,304);
  assert.equal(h.controller.state().slots.A.message,"");
  // A 328-byte replacement fits the naive 208-byte other-pane estimate
  // (328+208=536 <= 608) but not the retained 304-byte reservation
  // (328+304=632 > 608); refusal prevents actual 632 bytes of GL buffers.
  const medium=model("d","Medium",7);
  assert.equal(compareGeometryBytes(medium.data.submeshes),328);
  h.models.push(medium);
  assert.equal(await h.controller.select("A","d"),false);
  assert.equal(h.controller.state().slots.A.modelId,"a");
  assert.match(h.controller.state().slots.A.message,/comparison allocation budget/i);
  assert.equal(h.controller.close(),true);
});

test("wireframe enabled at admission counts toward exact cap and over-cap rejection",async()=>{
  const small=model("a","Small",4),second=model("b","Second",4);
  const h=await harness({models:[small,second],geometryBudget:608,
    applyAppearance:vp=>{vp.wire=true;}});
  await h.controller.open();
  assert.equal(h.controller.state().slots.A.status,"ready");
  assert.equal(h.controller.state().slots.B.status,"ready");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,304);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,304);
  assert.equal(h.rejections.length,0);

  const tight=await harness({models:[small,second],geometryBudget:607,
    applyAppearance:vp=>{vp.wire=true;}});
  await tight.controller.open();
  assert.equal(tight.controller.state().slots.A.status,"ready");
  assert.equal(tight.controller.state().slots.A.message,"");
  assert.equal(tight.controller.state().slots.B.status,"missing");
  assert.equal(tight.controller.state().slots.B.modelId,"");
  assert.match(tight.controller.state().slots.B.message,/comparison allocation budget/i);
  assert.equal(tight.created[1].meshes?.length??0,0,"no geometry allocated above cap");
  assert.equal(tight.rejections.length,1);
  assert.equal(tight.controller.close(),true);
  assert.equal(h.controller.close(),true);
});


test("cached renderer wire buffers stay reserved after wire-off until model replacement", async ()=>{
  // Recorded GL buffer adapter exercising the actual ModelViewport.prototype
  // wireBuffer / buffer / clearMeshes methods without a WebGL context.
  const bytesOf=new Map(),created=[],deleted=[];
  let nextId=1,bound=null,liveBytes=0;
  const gl={
    ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,NO_ERROR:0,
    createBuffer(){const b={id:nextId++};created.push(b);return b;},
    bindBuffer(target,b){bound=b;},
    bufferData(target,data){const size=data.byteLength;bytesOf.set(bound,size);liveBytes+=size;},
    deleteBuffer(b){if(!b||!bytesOf.has(b))return;liveBytes-=bytesOf.get(b);bytesOf.delete(b);deleted.push(b);},
    deleteVertexArray(){},getError(){return 0;}
  };
  const rendererViewport=label=>{
    const vp=Object.create(ModelViewport.prototype);
    Object.assign(vp,{
      label,gl,disposed:false,wire:false,meshes:[],
      fitDistance:()=>2,yaw:0,pitch:0,distance:2,pan:[0,0,0],hidden:[],
      request(){if(this.wire)for(const m of this.meshes)ModelViewport.prototype.wireBuffer.call(this,m);},
      reset(){this.yaw=.65;this.pitch=.32;this.distance=this.fitDistance();this.pan=[0,0,0];},
      setCameraChangeListener(fn){this.listener=fn;},
      setHidden(indices){this.hidden=[...indices];},
      setModel(meshes){
        ModelViewport.prototype.clearMeshes.call(this);
        this.meshes=meshes.map((m,index)=>{
          const bufs=[
            this.buffer(gl.ARRAY_BUFFER,m.positions),
            this.buffer(gl.ARRAY_BUFFER,m.normals),
            this.buffer(gl.ARRAY_BUFFER,m.uvs??new Float32Array(m.positions.length/3*2))
          ];
          const ib=this.buffer(gl.ELEMENT_ARRAY_BUFFER,m.indices);
          return {index:m.index??index,positions:m.positions,indices:m.indices,vao:{},bufs,ib,lb:null};
        });
        this.request();
      },
      dispose(){ModelViewport.prototype.clearMeshes.call(this);this.disposed=true;}
    });
    return vp;
  };
  // One 3-vertex triangle: 36 positions + 36 normals + 24 UVs + 12 indices
  // = 108 base bytes; wireBuffer uploads 3*8 = 24 line-index bytes.
  const tri=(x,y)=>({
    positions:new Float32Array([0,0,0,x,0,0,0,y,0]),
    normals:new Float32Array(9).fill(1),
    uvs:new Float32Array([0,0,1,0,0,1]),
    indices:new Uint32Array([0,1,2])
  });
  const one=(name,x=1,y=1)=>({id:name,name,data:{submeshes:[tri(x,y)]}});
  const two={id:"two",name:"Two triangles",data:{submeshes:[tri(1,1),tri(2,2)]}};
  assert.equal(compareGeometryBytes(one("base").data.submeshes),108);
  assert.equal(compareGeometryBytes(two.data.submeshes),216);

  const models=[one("a"),one("b",2,40),two],createdVps=[],rejections=[];
  let wantWire=false;
  const controller=new ComparisonController({
    createViewport(slot){const vp=rendererViewport(slot);createdVps.push(vp);return vp;},
    disposeViewport(slot,vp){vp.dispose();},
    getModel:id=>models.find(m=>m.id===id)??null,
    listModels:()=>models,
    geometryBudget:324,
    applyAppearance:vp=>{vp.wire=wantWire;},
    onAdmissionRejected:entry=>rejections.push(entry),
    yieldTurn:()=>Promise.resolve()
  });

  await controller.open();
  const [A,B]=createdVps;
  assert.equal(controller.debugCameraStates().A.geometryBytes,108);
  assert.equal(controller.debugCameraStates().B.geometryBytes,108);
  assert.equal(liveBytes,216);
  assert.equal(A.meshes[0].lb,null);

  // Late wire-on goes through the actual renderer wireBuffer allocation.
  wantWire=true;
  controller.refreshAppearance();
  assert.ok(A.meshes[0].lb&&B.meshes[0].lb,"wireBuffer allocated cached line buffers");
  assert.equal(bytesOf.get(A.meshes[0].lb),24);
  assert.equal(bytesOf.get(B.meshes[0].lb),24);
  assert.equal(liveBytes,264,"live GL bytes match wire-inclusive estimate 132 + 132");
  assert.equal(controller.debugCameraStates().A.geometryBytes,132);
  assert.equal(controller.debugCameraStates().B.geometryBytes,132);

  // Wire-off does not call clearMeshes: cached m.lb line buffers stay live.
  wantWire=false;
  controller.refreshAppearance();
  assert.equal(A.wire,false);
  assert.equal(B.wire,false);
  assert.ok(A.meshes[0].lb&&B.meshes[0].lb,"cached line buffers outlive wire-off");
  assert.equal(liveBytes,264);
  assert.equal(controller.debugCameraStates().A.geometryBytes,132,"reservation retained honestly");
  assert.equal(controller.debugCameraStates().B.geometryBytes,132);

  // The 216-byte replacement fits the naive 216-byte other-pane estimate
  // (216+108=324) but not the retained 132-byte reservation (348 > 324).
  assert.equal(await controller.select("A","two"),false);
  assert.equal(controller.state().slots.A.modelId,"a");
  assert.equal(liveBytes,264,"rejected selection allocated nothing");
  assert.equal(rejections.length,1);

  // Model replacement calls setModel -> clearMeshes, releasing A's cached lb.
  assert.equal(await controller.select("A","b"),true);
  assert.equal(A.meshes[0].lb,null,"replacement mesh has no cached wire buffer");
  assert.ok(B.meshes[0].lb,"B's cached wire buffer is still resident");
  assert.equal(controller.debugCameraStates().A.geometryBytes,108);
  assert.equal(controller.debugCameraStates().B.geometryBytes,132);
  assert.equal(liveBytes,240,"live GL bytes never exceed the 324-byte cap");

  assert.equal(controller.close(),true);
  assert.equal(liveBytes,0,"disposal releases all buffers including cached line buffers");
});

// Independent conservative-accounting probes: recording GL adapter exercising
// the real ModelViewport.buffer / wireBuffer / clearMeshes methods, plus a
// microtask "queued old draw" that allocates m.lb on currently uploaded meshes.
function recordingViewportHarness({geometryBudget=324}={}){
  const bytesOf=new Map(),created=[],deleted=[];
  let nextId=1,bound=null,liveBytes=0;
  const gl={
    ARRAY_BUFFER:1,ELEMENT_ARRAY_BUFFER:2,NO_ERROR:0,
    createBuffer(){const b={id:nextId++};created.push(b);return b;},
    bindBuffer(target,b){bound=b;},
    bufferData(target,data){const size=data.byteLength;bytesOf.set(bound,size);liveBytes+=size;},
    deleteBuffer(b){if(!b||!bytesOf.has(b))return;liveBytes-=bytesOf.get(b);bytesOf.delete(b);deleted.push(b);},
    deleteVertexArray(){},getError(){return 0;}
  };
  const turns=[],rejections=[],viewports=[];
  const yieldTurn=()=>new Promise(resolve=>{turns.push(resolve);});
  const flushTurns=()=>{while(turns.length)turns.shift()();};
  const flushDraws=async()=>{await Promise.resolve();await Promise.resolve();};
  const createViewport=slot=>{
    const vp=Object.create(ModelViewport.prototype);
    Object.assign(vp,{
      slot,gl,disposed:false,wire:false,meshes:[],queued:false,
      fitDistance:()=>2,yaw:0,pitch:0,distance:2,pan:[0,0,0],hidden:[],
      // A queued draw runs after the synchronous appearance transition and
      // allocates cached m.lb line buffers on whatever meshes are uploaded.
      request(){
        if(this.disposed||this.queued)return;
        this.queued=true;
        queueMicrotask(()=>{
          this.queued=false;
          if(this.disposed||!this.wire)return;
          for(const m of this.meshes)ModelViewport.prototype.wireBuffer.call(this,m);
        });
      },
      reset(){this.yaw=.65;this.pitch=.32;this.distance=this.fitDistance();this.pan=[0,0,0];},
      setCameraChangeListener(fn){this.listener=fn;},
      setHidden(indices){this.hidden=[...indices];},
      setModel(meshes){
        ModelViewport.prototype.clearMeshes.call(this);
        this.meshes=meshes.map((m,index)=>{
          const bufs=[
            this.buffer(gl.ARRAY_BUFFER,m.positions),
            this.buffer(gl.ARRAY_BUFFER,m.normals),
            this.buffer(gl.ARRAY_BUFFER,m.uvs??new Float32Array(m.positions.length/3*2))
          ];
          const ib=this.buffer(gl.ELEMENT_ARRAY_BUFFER,m.indices);
          return {index:m.index??index,positions:m.positions,indices:m.indices,vao:{},bufs,ib,lb:null};
        });
        this.request();
      },
      dispose(){ModelViewport.prototype.clearMeshes.call(this);this.disposed=true;}
    });
    viewports.push(vp);
    return vp;
  };
  // One 3-vertex triangle: 108 base bytes, 24 wire bytes via wireBuffer.
  const tri=(x,y)=>({
    positions:new Float32Array([0,0,0,x,0,0,0,y,0]),
    normals:new Float32Array(9).fill(1),
    uvs:new Float32Array([0,0,1,0,0,1]),
    indices:new Uint32Array([0,1,2])
  });
  const one=(id,x=1,y=1)=>({id,name:id,data:{submeshes:[tri(x,y)]}});
  const two=(id)=>({id,name:id,data:{submeshes:[tri(1,1),tri(2,2)]}});
  let wantWire=false;
  const models=[two("oldA"),one("smallA"),one("b",2,40)];
  const controller=new ComparisonController({
    createViewport,
    disposeViewport(slot,vp){vp.dispose();},
    getModel:id=>models.find(m=>m.id===id)??null,
    listModels:()=>models,
    geometryBudget,
    applyAppearance:vp=>{vp.wire=wantWire;},
    onAdmissionRejected:entry=>{
      rejections.push(entry);
      // Mirror app.js: a rejected wire toggle rolls the UI appearance back.
      if(entry.rejectedWire)wantWire=false;
    },
    yieldTurn,
    describeIdentity:item=>compareIdentity(item)
  });
  return {controller,models,viewports,rejections,turns,flushTurns,flushDraws,
    gl,liveBytes:()=>liveBytes,setWire:value=>{wantWire=!!value;},
    wireCount:()=>viewports.reduce((n,vp)=>n+vp.meshes.filter(m=>m.lb).length,0)};
}

test("pending smaller replacement never authorizes wire on still-displayed larger geometry", async ()=>{
  // old A216 + B108 = 324 exact cap; pending replacement A108 is smaller.
  const h=recordingViewportHarness({geometryBudget:324});
  const opening=h.controller.open({A:"oldA",B:"b"});
  h.flushTurns();await opening;await h.flushDraws();
  const [A,B]=h.viewports;
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,216);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,108);
  assert.equal(h.liveBytes(),324);

  // Start replacing A with the 108-byte model: old A216 stays displayed/uploaded.
  const pending=h.controller.select("A","smallA");
  assert.equal(h.controller.state().slots.A.status,"loading");
  assert.equal(A.meshes.length,2,"old A is still uploaded while loading");
  assert.equal(h.liveBytes(),324);

  // Wire-on sees pending A132 + B132 = 264 under the old naive estimate, but
  // the queued draw on old A216 would allocate 48 wire bytes plus B's 24,
  // producing 396 > 324. It must be rejected before the queued draw runs.
  h.setWire(true);
  h.controller.refreshAppearance();
  assert.equal(A.wire,false,"old A wire rolled back before queued draw");
  assert.equal(B.wire,false,"B wire rolled back before queued draw");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,216);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,108);
  assert.match(h.controller.state().slots.A.message,/wireframe/i);
  assert.equal(h.rejections.length,1);
  assert.equal(h.rejections[0].rejectedWire,true);
  assert.equal(h.rejections[0].bytes,396,"conservative estimate includes old A wire and pending A wire");
  await h.flushDraws();
  assert.equal(h.liveBytes(),324,"queued old draw allocated no wire buffers");
  assert.equal(A.meshes.every(m=>m.lb===null),true);
  assert.equal(B.meshes.every(m=>m.lb===null),true);

  // Admitting the replacement itself is safe: setModel clears old A216 before
  // uploading A108, so the live total drops to 216.
  h.flushTurns();
  assert.equal(await pending,true);
  await h.flushDraws();
  assert.equal(A.meshes.length,1);
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,108);
  assert.equal(h.liveBytes(),216);
  assert.equal(h.controller.state().slots.A.message,"");

  // Another pane's retained geometry is reserved while it loads a smaller
  // pending candidate: A108 -> A216 must be refused while B216 is still live.
  const bReplace=h.controller.select("B","oldA");
  h.flushTurns();
  assert.equal(await bReplace,true);
  await h.flushDraws();
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,216);
  const bPending=h.controller.select("B","b");
  assert.equal(h.controller.state().slots.B.status,"loading");
  assert.equal(B.meshes.length,2,"old B216 stays uploaded while loading");
  assert.equal(await h.controller.select("A","oldA"),false,"A216 + retained B216 exceeds cap");
  assert.equal(h.controller.state().slots.A.modelId,"smallA");
  assert.equal(h.controller.state().slots.A.status,"ready");
  assert.equal(h.liveBytes(),324,"rejected replacement allocated nothing");
  h.flushTurns();
  assert.equal(await bPending,true);
  await h.flushDraws();
  assert.equal(h.liveBytes(),216);

  // At 396, wire-on while both panes are present is exact; old queued draws
  // allocate 72 wire bytes without exceeding the cap.
  h.controller.geometryBudget=396;
  h.setWire(true);
  h.controller.refreshAppearance();
  assert.equal(A.wire,true);
  assert.equal(B.wire,true);
  await h.flushDraws();
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,132);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,132);
  assert.equal(h.liveBytes(),264,"base 216 plus exact 48 wire bytes");
  assert.equal(h.wireCount(),2);

  // Wire-off keeps cached m.lb on both panes; replacing A leaves B's cached
  // wire reservation intact until B itself is replaced or disposed.
  h.setWire(false);
  h.controller.refreshAppearance();
  await h.flushDraws();
  assert.equal(A.meshes[0].lb!==null,true,"A cached wire buffer is live");
  assert.equal(B.meshes[0].lb!==null,true,"B cached wire buffer is live");
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,132);
  const aReplace=h.controller.select("A","oldA");
  h.flushTurns();
  assert.equal(await aReplace,true,"A216 + B132 = 348 <= 396");
  await h.flushDraws();
  assert.equal(A.meshes[0].lb,null,"setModel released A's cached wire buffer");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,216);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,132);
  assert.equal(h.liveBytes(),348,"A216 + B108 + B's cached 24 wire bytes");

  assert.equal(h.controller.close(),true);
  await h.flushDraws();
  assert.equal(h.liveBytes(),0,"disposal releases all GL buffers");
  assert.equal(h.wireCount(),0);
});

test("queued old draw, stale tokens, load failure and disposal stay inside the cap", async ()=>{
  const h=recordingViewportHarness({geometryBudget:324});
  const opening=h.controller.open({A:"smallA",B:"b"});
  h.flushTurns();await opening;await h.flushDraws();
  const [A,B]=h.viewports;
  assert.equal(h.liveBytes(),216);

  // A superseded in-flight replacement is dropped without allocating geometry.
  const stale=h.controller.select("A","oldA");
  const latest=h.controller.select("A","b");
  assert.equal(h.controller.state().slots.A.status,"loading");
  h.flushTurns();
  assert.equal(await stale,false);
  assert.equal(await latest,true);
  await h.flushDraws();
  assert.equal(h.controller.state().slots.A.modelId,"b");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,108);
  assert.equal(h.liveBytes(),216);

  // Wire-on with both panes ready at the exact 264-byte cap accepts and a
  // queued draw allocates only 48 wire bytes on currently uploaded meshes.
  h.controller.geometryBudget=264;
  h.setWire(true);
  h.controller.refreshAppearance();
  await h.flushDraws();
  assert.equal(h.liveBytes(),264);
  assert.equal(h.controller.debugCameraStates().A.wireBuffers,1);
  assert.equal(h.controller.debugCameraStates().B.wireBuffers,1);

  // A load failure on replacement clears that pane and releases its buffers,
  // including the cached line buffer, while B remains within the cap.
  h.controller.geometryBudget=396;
  const beforeFail=h.liveBytes();
  let failNext=true;
  const original=A.buffer;
  A.buffer=function(...args){if(failNext){failNext=false;throw new Error("GPU allocation failed");}return original.apply(this,args);};
  const failing=h.controller.select("A","oldA");
  h.flushTurns();
  assert.equal(await failing,false);
  assert.equal(h.controller.state().slots.A.status,"error");
  assert.match(h.controller.state().slots.A.message,/GPU allocation failed/);
  await h.flushDraws();
  assert.equal(h.liveBytes(),beforeFail-108-24,"A's base and cached wire buffers released");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,0);
  assert.equal(h.controller.debugCameraStates().B.geometryBytes,132);
  assert.equal(h.liveBytes(),132);
  A.buffer=original;

  assert.equal(h.controller.close(),true);
  await h.flushDraws();
  assert.equal(h.liveBytes(),0,"disposal releases B's geometry and cached wire buffer");
  assert.equal(h.wireCount(),0);
});

test("refreshModels publishes additions and Undo/restores without disturbing panes or tokens", async ()=>{
  const first=model("a","First",4),second=model("b","Second",4);
  const h=await harness({models:[first,second],geometryBudget:416});
  await h.controller.open();
  // Establish a visible rejection notice that must survive library updates.
  const big=model("c","Big",12);
  h.models.push(big);
  assert.equal(h.controller.refreshModels(),true,"options refresh for the over-budget candidate");
  assert.equal(await h.controller.select("A","c"),false);
  assert.match(h.controller.state().slots.A.message,/comparison allocation budget/i);
  const baseline=h.controller.state().slots, baselineCameras=h.controller.debugCameraStates();
  const tokenA=h.controller.slots.A.token, tokenB=h.controller.slots.B.token;
  h.changes.length=0;h.rejections.length=0;

  // No-op refresh (failed import / unchanged library) emits nothing.
  assert.equal(h.controller.refreshModels(),false);
  assert.equal(h.changes.length,0);

  // Adding a model refreshes the offered list, preserving every pane field.
  const third=model("d","Third",4);
  h.models.push(third);
  assert.equal(h.controller.refreshModels(),true);
  assert.equal(h.changes.length,1);
  assert.deepEqual(h.changes[0].models.map(m=>m.id),["a","b","c","d"]);
  assert.deepEqual(h.changes[0].slots,baseline,"selection, status, accounting and notice unchanged");
  assert.deepEqual(h.controller.debugCameraStates(),baselineCameras,"cameras and reserved bytes unchanged");
  assert.equal(h.controller.slots.A.token,tokenA);
  assert.equal(h.controller.slots.B.token,tokenB);
  assert.equal(h.created.length,2,"no renderer recreated");
  assert.equal(h.disposed.length,0,"no renderer disposed");

  // An in-flight selection keeps its token across an addition and still lands.
  const inflight=h.controller.select("B","d");
  assert.equal(h.controller.state().slots.B.status,"loading");
  h.models.push(model("e","Fourth",4));
  assert.equal(h.controller.refreshModels(),true);
  assert.equal(h.controller.slots.B.token,tokenB+1);
  assert.equal(await inflight,true);
  assert.equal(h.controller.state().slots.B.modelId,"d");
  assert.equal(h.controller.state().slots.A.modelId,"a");
  assert.match(h.controller.state().slots.A.message,/comparison allocation budget/i);

  // Removal clears only the affected pane and invalidates only its token.
  const removedAt=h.models.findIndex(m=>m.id==="a");
  const [removed]=h.models.splice(removedAt,1);
  const readyB=h.controller.state().slots.B, camB=h.controller.debugCameraStates().B;
  assert.equal(h.controller.refreshModels(),true);
  assert.equal(h.controller.state().slots.A.status,"missing");
  assert.equal(h.controller.state().slots.A.modelId,"");
  assert.equal(h.controller.slots.A.token,tokenA+1,"removed pane's pending work invalidated");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,0);
  assert.deepEqual(h.controller.state().slots.B,readyB);
  assert.deepEqual(h.controller.debugCameraStates().B,camB);
  assert.equal(h.controller.slots.B.token,tokenB+1);

  // Undo restores the option without auto-selecting or touching the other pane.
  h.models.splice(removedAt,0,removed);
  assert.equal(h.controller.refreshModels(),true);
  assert.ok(h.controller.state().models.some(m=>m.id==="a"));
  assert.equal(h.controller.state().slots.A.status,"missing");
  assert.equal(h.controller.state().slots.A.modelId,"");
  assert.deepEqual(h.controller.debugCameraStates().B,camB);
  assert.equal(await h.controller.select("A","a"),true);
  assert.equal(h.controller.state().slots.A.status,"ready");
  assert.equal(h.controller.debugCameraStates().A.geometryBytes,208);
  assert.equal(h.created.length,2,"still the original two viewports");
  assert.equal(h.controller.close(),true);
  assert.equal(h.disposed.length,2);
});

test("explicit fit denominator survives pure queries and preserves manual zoom across aspect changes with sync on and off",async()=>{
  const models=[model("a","Small",1),model("b","Large",10),model("c","Third",2)];
  const h=await harness({models,fits:{A:2,B:10}}),c=h.controller;
  await c.open();
  const [A,B]=h.created;
  assert.equal(A.fitDenominator,2);
  assert.equal(B.fitDenominator,10);
  assert.equal(cameraState(A).zoom,1);
  assert.equal(cameraState(B).zoom,1);

  // Pure diagnostics between a layout change and the real resize observer
  // must not erase the denominator needed for refitting.
  A.fit=4;B.fit=20;
  c.debugCameraStates();
  assert.equal(A.fitDenominator,2);
  assert.equal(B.fitDenominator,10);
  A.resize(4);B.resize(20);
  assert.equal(A.distance,4);assert.equal(B.distance,20);
  assert.equal(cameraState(A).zoom,1);
  assert.equal(cameraState(B).zoom,1);

  // Manual zoom with sync on survives both layout directions.
  A.distance=A.fit*1.35;A.notifyCameraChange();
  assert.equal(B.distance,B.fit*1.35);
  A.fit=2;B.fit=10;
  c.debugCameraStates();
  A.resize(2);B.resize(10);
  assert.ok(Math.abs(cameraState(A).zoom-1.35)<1e-9);
  assert.ok(Math.abs(cameraState(B).zoom-1.35)<1e-9);
  A.fit=6;B.fit=25;
  A.resize(6);B.resize(25);
  assert.ok(Math.abs(cameraState(A).zoom-1.35)<1e-9);
  assert.ok(Math.abs(cameraState(B).zoom-1.35)<1e-9);

  // Sync off: each pane keeps its own manual zoom across aspect changes,
  // including when input arrives before a pending observer callback.
  c.setSync(false);
  A.distance=A.fit*.8;A.notifyCameraChange();
  B.distance=B.fit*1.2;B.notifyCameraChange();
  A.fit=3;B.fit=15;
  B.notifyCameraChange();
  c.debugCameraStates();
  A.resize(3);B.resize(15);
  assert.ok(Math.abs(cameraState(A).zoom-.8)<1e-9);
  assert.ok(Math.abs(cameraState(B).zoom-1.2)<1e-9,"no double rescale after input race");

  // Shared snapshots, model swap and reset record the current denominator.
  c.setSync(true);
  assert.ok(Math.abs(cameraState(A).zoom-cameraState(B).zoom)<1e-9);
  assert.equal(await c.select("A","c"),true);
  assert.equal(A.fitDenominator,A.fitDistance());
  c.reset();
  assert.equal(A.fitDenominator,A.fitDistance());
  assert.equal(B.fitDenominator,B.fitDistance());
  assert.equal(cameraState(A).zoom,1);
  assert.equal(cameraState(B).zoom,1);
  assert.equal(c.close(),true);
});

test("enabling sync before ResizeObserver preserves source logical zoom",async()=>{
  const h=await harness({models:[model("a","Small",1),model("b","Large",10)],fits:{A:2,B:10}});
  const c=h.controller;await c.open();
  const [A,B]=h.created;
  c.setSync(false);
  A.distance=A.fit*.8;A.notifyCameraChange();
  A.fit=4;B.fit=20;
  c.debugCameraStates();
  assert.equal(cameraState(A).zoom,.8);
  c.setSync(true);
  A.rescaleForResize();B.rescaleForResize();
  assert.equal(cameraState(A).zoom,.8);
  assert.equal(cameraState(B).zoom,.8);
  c.close();
});

test("shared scale frame pure numeric: raw union bounds, ground reference and determinism",()=>{
  const small={min:[0,0,0],max:[1,1,0]};
  const tall={min:[0,0,0],max:[2,40,2]};
  const frame=sharedScaleFrame([small,tall],{aspect:1.5});
  assert.deepEqual(frame.bounds,{min:[0,0,0],max:[2,40,2]});
  assert.equal(frame.groundY,SHARED_GROUND_Y);
  assert.equal(frame.fov,SHARED_FOV);
  assert.deepEqual(frame.center,[1,20,1]);
  assert.equal(frame.scale,2/40,"one common scale from the union of both models");
  assert.equal(frame.radius,Math.hypot(1,20,1));
  assert.ok(frame.distance>=COMPARE_CAMERA_LIMITS.distanceMin && frame.distance<=COMPARE_CAMERA_LIMITS.distanceMax);
  assert.deepEqual(sharedScaleFrame([tall,small],{aspect:1.5}),frame,"order-independent");
  // Ground reference is part of the vertical reset bound even when all geometry is above Y=0.
  const above=sharedScaleFrame([{min:[0,2,0],max:[1,3,0]}]);
  assert.equal(above.bounds.min[1],2,"raw union is preserved in the frame");
  assert.equal(above.center[1],1.5,"ground reference Y=0 is included in the vertical extent");
  assert.equal(above.center[1],1.5);
  assert.equal(above.scale,2/3);
  assert.equal(SHARED_FOV,Math.PI/4);
  assert.deepEqual(meshSpaceBounds([{positions:Float32Array.from([0,0,0,NaN,500,0,1,2,0])}]),{min:[0,0,0],max:[1,2,0]});
  assert.equal(meshSpaceBounds([]),null);
  assert.equal(sharedScaleFrame([null,{min:[1,2],max:[0,0]}]),null);
});

test("optional shared scale: common projection, bounded synced/independent cameras, resize and fit-each restore",async()=>{
  const quad=(y0,y1,index,label)=>({index,label,
    positions:Float32Array.from([0,y0,0, 1,y0,0, 1,y1,0, 0,y1,0]),
    indices:Uint32Array.from([0,1,2,0,2,3])});
  const models=[
    {id:"small",name:"Small",data:{submeshes:[quad(0,1,0,"Base")]}},
    {id:"tall",name:"Tall",data:{submeshes:[quad(0,1,0,"Base"),quad(20,40,1,"Accessory")]}}
  ];
  const h=await harness({models,fits:{A:2,B:80}});
  const c=h.controller;
  assert.equal(c.sharedScale,false,"fit-each stays default");
  await c.open();
  const [A,B]=h.created;
  const fitEach=c.debugCameraStates();
  assert.notEqual(fitEach.A.box.scale,fitEach.B.box.scale);
  assert.notEqual(fitEach.A.distance,fitEach.B.distance);
  assert.equal(fitEach.A.frame,null);
  assert.equal(c.state().sharedScale,false);

  assert.equal(c.setSharedScale(true),true);
  let cams=c.debugCameraStates();
  assert.deepEqual(cams.A.box,cams.B.box,"identical center, scale and radius in both panes");
  assert.deepEqual(cams.A.frame,cams.B.frame);
  assert.equal(cams.A.distance,cams.B.distance,"identical model-space distance");
  assert.equal(cams.A.fit,cams.B.fit);
  assert.deepEqual(cams.A.pan,cams.B.pan);
  assert.equal(c.state().frame.scale,2/40);
  assert.equal(c.state().frame.groundY,0);

  // Sync on: orbit, zoom and pan travel across the common frame.
  A.yaw=1.1;A.pitch=-.3;A.distance=A.fit*1.4;A.pan=[.2,-.1,.05];A.notifyCameraChange();
  assert.equal(B.yaw,1.1);assert.equal(B.pitch,-.3);
  assert.equal(B.distance,A.distance);assert.deepEqual(B.pan,A.pan);
  c.reset();
  assert.equal(A.yaw,.65);assert.equal(B.yaw,.65);
  assert.equal(A.distance,A.fit);assert.equal(B.distance,B.fit);

  // Camera state is explicitly bounded.
  applyCameraState(A,{pitch:9,zoom:1e6,pan:[50,-50,0]});
  assert.equal(A.pitch,COMPARE_CAMERA_LIMITS.pitchMax);
  assert.equal(A.distance,COMPARE_CAMERA_LIMITS.distanceMax);
  assert.deepEqual(A.pan,[50,-50,0],"preserve existing synchronized pan semantics; no per-pane clipping");
  c.reset();

  // Resize keeps the common zoom ratio and equal distance.
  A.resize(A.fit*1.2);B.resize(B.fit*1.2);
  assert.equal(A.distance,B.distance);
  assert.ok(Math.abs(cameraState(A).zoom-1)<1e-9 && Math.abs(cameraState(B).zoom-1)<1e-9);

  // Sync off: independent angles and zoom, but the same projection.
  c.setSync(false);
  A.yaw=-1;A.distance=A.fit*.8;A.notifyCameraChange();
  assert.equal(B.yaw,.65);assert.equal(B.distance,B.fit);
  assert.deepEqual(c.debugCameraStates().A.box,c.debugCameraStates().B.box);
  c.reset();
  assert.equal(A.distance,A.fit);assert.equal(B.distance,B.fit);
  assert.equal(c.setMeshVisibility("B","0"),true,"mesh visibility still works");
  assert.equal(c.state().frame.scale,2/40,"mesh visibility does not alter the shared bound");

  // Removing one model suspends shared scale and restores safe fit-each.
  models.splice(1,1);
  assert.equal(c.refreshModels(),true);
  assert.equal(c.state().slots.B.status,"missing");
  assert.equal(c.state().frame,null);
  assert.equal(c.state().sharedScale,true);
  assert.equal(c.debugCameraStates().B.frame,null);
  assert.equal(c.debugCameraStates().A.box.scale,2);

  // Disabling shared scale restores fit-each per pane.
  assert.equal(c.setSharedScale(false),false);
  cams=c.debugCameraStates();
  assert.equal(cams.A.frame,null);
  assert.equal(cams.A.box.scale,2);
  assert.equal(c.state().frame,null);
  assert.equal(c.close(),true);
  assert.equal(c.state().sharedScale,false);
});

test("shared scale suspends through deselect, missing, pending and failed model replacement, then restores",async()=>{
  const quad=(id,h)=>({id,name:id,data:{submeshes:[{positions:Float32Array.from([0,0,0,1,h,0,0,h,0]),indices:Uint32Array.from([0,1,2])}]}});
  const models=[quad("small",1),quad("tall",10),{id:"broken",name:"broken",data:{submeshes:[]}}];
  const h=harness({models,manual:true}),c=h.controller;
  const open=c.open(); h.flush(); await open;
  c.setSharedScale(true);
  const shared=()=>{assert.equal(c.state().frame.scale,2/10);assert.ok(c.debugCameraStates().A.frame);};
  const suspended=()=>{assert.equal(c.state().sharedScale,true);assert.equal(c.state().frame,null);assert.equal(c.debugCameraStates().A.frame,null);assert.equal(c.debugCameraStates().B.frame,null);assert.equal(c.debugCameraStates().A.zoom,1);};
  const restore=async()=>{const p=c.select("B","tall"); h.flush(); await p; shared();};
  shared(); c.slots.A.viewport.distance=.35;
  await c.select("B",""); suspended(); await restore();
  await c.select("B","nonexistent"); suspended(); await restore();
  const failed=c.select("B","broken"); suspended(); assert.equal(c.state().slots.B.status,"loading"); h.flush(); await failed;
  assert.equal(c.state().slots.B.status,"error"); suspended(); await restore();
  models.push(quad("pending",4));
  const pending=c.select("B","pending"); suspended();
  models.pop(); h.flush(); await pending; assert.equal(c.state().slots.B.status,"missing"); suspended(); await restore();
  c.close();
});
