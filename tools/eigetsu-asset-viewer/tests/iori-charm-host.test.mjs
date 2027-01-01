// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createIoriCharmHost} from "../src/iori-charm-host.js";
import {createSyntheticIoriScene,IoriSceneGroupLifecycle} from "../src/iori-scene-groups.js";
import {ModelViewport} from "../src/renderer.js";

// Synthetic demonstration only. Position two invented boxes as a support and
// a hanging weight. The approved-shaped case exercises the six-part contract
// with the same generated boxes and contains no source data.
function fixture(pose="pose-neutral", approvedShape=false) {
  const scene = createSyntheticIoriScene(pose);
  if (approvedShape) {
    scene.kind = "approved-iori-scene/1";
    scene.attachmentSource = {swordParentBone:"Synthetic rig socket",swordObjectId:"Synthetic Sword Object"};
    scene.parts.push(structuredClone(scene.parts[4]));
    scene.parts.forEach((p,i) => {
      p.id = ["body","prop-a","prop-b","prop-c","prop-d","prop-unassigned"][i];
      p.kind = i===0 ? "approved-body" : i===5 ? "unassigned-prop" : "approved-prop";
    });
  }
  const sword = scene.parts[3], charm = scene.parts.at(-1);
  sword.position = [.75,.75,.5];
  sword.scale = [.5,.5,.5];
  charm.position = [.75,.25,.5];
  charm.scale = [.125,.5,.125];
  const spec = {scene,poseId:pose,swordId:sword.id,charmId:charm.id,
    evidence:approvedShape ? "verified-local" : "synthetic-demo",
    pivot:[.75,.5,.5],length:.25,gravity:9.81};
  if (approvedShape) Object.assign(spec,{parentKind:"object",parentId:scene.attachmentSource.swordObjectId,parentConfirmed:true});
  return {scene,spec};
}

// Run ModelViewport's real upload, staging, visibility and disposal with a
// memory-backed WebGL buffer subset. No DOM, native browser or canvas needed.
function setup(resolve) {
  const writes = [], buffers = new Set(), bound = new Map();
  let reads = 0;
  const gl = {
    ARRAY_BUFFER:1, ELEMENT_ARRAY_BUFFER:2, ARRAY_BUFFER_BINDING:3, BUFFER_SIZE:4, NO_ERROR:0,
    isContextLost:() => false, getError:() => 0,
    createVertexArray:() => ({}), bindVertexArray(){}, deleteVertexArray(){},
    enableVertexAttribArray(){}, vertexAttribPointer(){},
    createBuffer() { const buffer = {}; buffers.add(buffer); return buffer; },
    deleteBuffer(buffer) { if (buffer) assert.ok(buffers.delete(buffer)); },
    bindBuffer(target,buffer) { bound.set(target,buffer); },
    bufferData(target,data) { bound.get(target).data = data.slice(); },
    getParameter(key) { assert.equal(key,gl.ARRAY_BUFFER_BINDING); return bound.get(gl.ARRAY_BUFFER); },
    getBufferParameter(target,key) {
      assert.equal(key,gl.BUFFER_SIZE);
      return bound.get(target).data.byteLength;
    },
    getBufferSubData(target,offset,dst) {
      assert.equal(offset,0);
      reads++;
      dst.set(bound.get(target).data);
    },
    bufferSubData(target,offset,src) {
      const buffer = bound.get(target);
      assert.ok(buffers.has(buffer));
      assert.equal(offset,0);
      writes.push(buffer);
      buffer.data.set(src);
    }
  };
  const view = Object.assign(Object.create(ModelViewport.prototype),{
    gl,attrs:[0,1,2],meshes:[{preview:true}],selected:3,hidden:new Set([1]),
    yaw:0,pitch:.5,pan:[1,2,3],distance:2,studioSceneVisible:false,
    studioVisiblePartIds:new Set(),requests:0,request(){ this.requests++; }
  });
  const host = createIoriCharmHost(view,resolve);
  return {view,host,life:new IoriSceneGroupLifecycle(host),writes,buffers,reads:() => reads};
}

test("synthetic demo uses real Studio staging, leaves preview and every non-charm stream intact",async () => {
  const {scene,spec} = fixture(), original = structuredClone(scene);
  const {view,host,life,buffers,writes,reads} = setup(() => spec);
  const preview = view.meshes;
  assert.ok((await life.replace(scene)).ok);
  const group = view.studioSceneGroup, motion = host.current();
  const [p,n] = group.partMeshes.get(spec.charmId).bufs;
  const snapshot = new Map([...buffers].map(b => [b,b.data.slice()]));
  assert.equal(reads(),2);
  assert.equal(motion.evidence,"synthetic-demo");
  assert.equal(motion.state().mode,"off");
  motion.setMode("running");
  // Orbit, zoom and pan must never feed the pendulum.
  view.yaw += 2;
  view.pitch -= .3;
  view.pan = [-1,0,2];
  view.distance = 1;
  for (let i=0;i<60;i++) motion.step(1/60);
  assert.equal(writes.length,0);
  const sentinel = {};
  view.gl.bindBuffer(view.gl.ARRAY_BUFFER,sentinel);
  motion.kick(.7,1);
  const result = motion.step(1/30);
  assert.deepEqual(writes,[p,n]);
  assert.notDeepEqual(p.data,snapshot.get(p));
  assert.notDeepEqual(n.data,snapshot.get(n));
  assert.equal(view.gl.getParameter(view.gl.ARRAY_BUFFER_BINDING),sentinel);
  assert.equal(view.meshes,preview);
  assert.equal(view.selected,3);
  assert.deepEqual(view.hidden,new Set([1]));
  // Top face center of the synthetic charm stays on the hilt.
  for (let j=0;j<3;j++) {
    const center = [2,3,6,7].reduce((sum,i) => sum+p.data[i*3+j]/4,0);
    assert.ok(Math.abs(center-spec.pivot[j])<1e-6);
    assert.ok(Math.abs(n.data[j]+result.matrix[8+j])<1e-6);
  }
  for (const [b,data] of snapshot) if (b!==p && b!==n) assert.deepEqual(b.data,data);
  result.matrix.fill(NaN);
  motion.setMode("paused");
  motion.step(5);
  assert.equal(writes.length,2);
  motion.setMode("off");
  for (const [b,data] of snapshot) assert.deepEqual(b.data,data);
  assert.deepEqual(scene,original);
  assert.equal(reads(),2);
  await life.close();
  assert.equal(buffers.size,0);
});

test("generated six-part contract requires trusted per-import evidence and exact roles",async () => {
  const {scene,spec} = fixture("pose-neutral",true);
  for (const change of [null,{evidence:"synthetic-demo"},{evidence:undefined},{scene:structuredClone(scene)},
    {poseId:"pose-np"},{swordId:"prop-d"},{charmId:"body"},{charmId:"prop-c"},
    {pivot:undefined},{pivot:[0,NaN,1]},{length:0},{gravity:Infinity}]) {
    const {host,life,reads} = setup(change ? () => ({...spec,...change}) : undefined);
    assert.ok((await life.replace(scene)).ok);
    assert.equal(host.current(),null);
    assert.equal(reads(),0);
    await life.close();
  }
  const {host,life,view,writes} = setup(() => spec);
  assert.ok((await life.replace(scene)).ok);
  const motion = host.current();
  assert.equal(motion.state().mode,"off");
  motion.setMode("running");
  const moved = [.76,.5,.51];
  const state = motion.step(1/60,moved);
  assert.deepEqual(state.anchor,moved);
  assert.notEqual(state.direction[0],0);
  assert.deepEqual(writes,view.studioSceneGroup.partMeshes.get("prop-unassigned").bufs.slice(0,2));
  assert.ok((await life.setPartVisible(spec.charmId,false)).ok);
  motion.reset();
  assert.ok(!view.studioVisiblePartIds.has(spec.charmId));
  await life.close();
});

test("estimated hilt requires confirmed parent, explicit consent and an independent pivot",async () => {
  const {scene,spec} = fixture("pose-np",true);
  const estimate = {...spec,evidence:"estimated-local",parentConfirmed:true,allowEstimatedPivot:true};
  for (const change of [{parentConfirmed:false},{parentConfirmed:1},{allowEstimatedPivot:undefined},
    {allowEstimatedPivot:"true"},{parentId:undefined},{parentId:"Other Object"},
    {parentKind:"unknown"},{swordParentBone:"Synthetic rig socket",swordParentObject:"Synthetic Sword Object"},
    {pivot:undefined,origin:spec.pivot},{poseId:"pose-neutral"}]) {
    const {host,life,reads} = setup(() => ({...estimate,...change}));
    assert.ok((await life.replace(scene)).ok);
    assert.equal(host.current(),null);
    assert.equal(reads(),0);
    await life.close();
  }
  const {host,life,view,writes} = setup(() => estimate);
  assert.ok((await life.replace(scene)).ok);
  const motion = host.current();
  assert.match(motion.label,/Approximate.*estimated hilt pivot/);
  assert.equal(motion.state().mode,"off");
  motion.setMode("running");
  motion.kick(.5,0);
  motion.step(.05);
  assert.deepEqual(writes,view.studioSceneGroup.partMeshes.get("prop-unassigned").bufs.slice(0,2));
  await life.close();
});

test("explicit bone-parent evidence is accepted and must match imported source metadata",async()=>{
  const {scene,spec} = fixture("pose-np",true);
  const boneSpec={...spec,evidence:"estimated-local",parentKind:"bone",
    parentId:scene.attachmentSource.swordParentBone,allowEstimatedPivot:true};
  const {host,life,reads}=setup(()=>boneSpec);
  assert.ok((await life.replace(scene)).ok);assert.ok(host.current());assert.equal(reads(),2);
  await life.close();
  const bad=setup(()=>({...boneSpec,parentId:"Unmatched bone"}));
  assert.ok((await bad.life.replace(scene)).ok);assert.equal(bad.host.current(),null);assert.equal(bad.reads(),0);
  await bad.life.close();
});

test("replacement, failed staging, dismissal and disposal isolate control lifetimes",async () => {
  const a = fixture(), b = fixture("pose-np");
  const {host,life,view,writes,buffers} = setup(scene => scene===a.scene ? a.spec : b.spec);
  assert.equal(host.current(),null);
  await life.replace(a.scene);
  const old = host.current();
  old.setMode("running");
  old.kick(.5,0);
  old.step(.03);
  assert.equal((await life.replace({...b.scene,mode:"unknown"})).ok,false);
  assert.equal(host.current(),old);
  assert.ok((await life.replace(b.scene)).ok);
  const next = host.current(), count = writes.length;
  assert.equal(next.state().mode,"off");
  assert.equal(old.step(.05),null);
  assert.equal(old.reset(),null);
  assert.equal(writes.length,count);
  next.setMode("running");
  next.kick(0,1);
  next.step(.1);
  await life.setVisible(false);
  assert.equal(host.current(),null);
  assert.equal(next.step(.05),null);
  await life.setVisible(true);
  assert.equal(host.current().state().mode,"off");
  view.gl.isContextLost = () => true;
  assert.equal(next.step(.1),null);
  await life.close();
  await life.close();
  assert.equal(next.setMode("running"),null);
  assert.equal(host.current(),null);
  assert.equal(buffers.size,0);
});

test("oversize, bad metadata and unsupported layouts retain the static scene",async () => {
  for (const kind of ["large","metadata","layout","stream"]) {
    const {scene,spec} = fixture("pose-neutral",true);
    if (kind==="large") {
      const g = scene.parts.at(-1).geometry;
      g.positions = new Float32Array(3*16385);
      g.normals = g.positions.slice();
      g.uvs = new Float32Array(2*16385);
    }
    const {host,life,view,buffers,writes} = setup(() => {
      if (kind==="metadata") throw Error("unresolved");
      if (kind==="layout") view.inputAttributes = [];
      return spec;
    });
    if (kind==="stream") view.gl.getBufferParameter = () => 0;
    assert.ok((await life.replace(scene)).ok);
    assert.equal(host.current(),null);
    assert.equal(view.studioSceneGroup.meshes.length,6);
    assert.deepEqual(writes,[]);
    await life.close();
    assert.equal(buffers.size,0);
  }
});
