// SPDX-License-Identifier: GPL-3.0-only
// Bounded transaction coordinator for synthetic Iori scene resource groups.
// A renderer adapter may implement the host methods in a later integration.

export const IORI_SCENE_BUDGET = 16 * 1024 * 1024;
const POSES = new Set(["pose-neutral", "pose-np"]);
const LIMITS = Object.freeze({parts:5, bytes:IORI_SCENE_BUDGET});
const BOX_POSITIONS = [-.5,-.5,-.5,.5,-.5,-.5,.5,.5,-.5,-.5,.5,-.5,-.5,-.5,.5,.5,-.5,.5,.5,.5,.5,-.5,.5,.5];
const BOX_NORMALS = [0,0,-1,0,0,-1,0,0,-1,0,0,-1,0,0,1,0,0,1,0,0,1,0,0,1];
const BOX_UVS = [0,0,1,0,1,1,0,1,0,0,1,0,1,1,0,1];
const BOX_INDICES = [0,1,2,0,2,3,4,6,5,4,7,6,0,4,5,0,5,1,1,5,6,1,6,2,2,6,7,2,7,3,3,7,4,3,4,0];
const finite = n => typeof n === "number" && Number.isFinite(n);
const same = (view, expected) => view.length===expected.length && view.every((value,index)=>value===expected[index]);

function meshBytes(mesh, strictBox = true) {
  const {positions,normals,uvs,indices} = mesh ?? {};
  if (!(positions instanceof Float32Array) || !(normals instanceof Float32Array) ||
      !(uvs instanceof Float32Array) || !(indices instanceof Uint16Array || indices instanceof Uint32Array) ||
      positions.length < 9 || positions.length % 3 || normals.length !== positions.length ||
      uvs.length !== positions.length / 3 * 2 || indices.length < 3 || indices.length % 3 ||
      !positions.every(finite) || !normals.every(finite) || !uvs.every(finite) ||
      indices.some(i => i >= positions.length / 3) || (strictBox && (!same(positions,BOX_POSITIONS) ||
      !same(normals,BOX_NORMALS) || !same(uvs,BOX_UVS) || !same(indices,BOX_INDICES)))) return null;
  return positions.byteLength + normals.byteLength + uvs.byteLength + indices.byteLength;
}

export function validateIoriScene(scene, {maxBytes = LIMITS.bytes} = {}) {
  const synthetic=scene?.kind==="synthetic-iori-scene/1", approved=scene?.kind==="approved-iori-scene/1";
  const partCount=synthetic?5:approved?6:0;
  if ((!synthetic&&!approved) || !POSES.has(scene.poseId) || scene.mode!=="model" ||
      !Array.isArray(scene.parts) || scene.parts.length!==partCount ||
      !Number.isSafeInteger(maxBytes) || maxBytes<0 || maxBytes>IORI_SCENE_BUDGET) {
    return {ok:false,reason:"Unsupported scene shape, pose, mode or resource limit."};
  }
  const ids=new Set();let bytes=0;
  for(const part of scene.parts){
    const allowed=synthetic?["body","abstract-prop"]:["approved-body","approved-prop","unassigned-prop"];
    if(!part||typeof part.id!=="string"||!part.id||ids.has(part.id)||!allowed.includes(part.kind)||
       !Array.isArray(part.position)||part.position.length!==3||!part.position.every(finite)||
       !Array.isArray(part.scale)||part.scale.length!==3||!part.scale.every(n=>finite(n)&&n>0))
      return {ok:false,reason:"Scene parts need unique identities and finite transform metadata."};
    const size=meshBytes(part.geometry,synthetic);
    if(size===null)return {ok:false,reason:"Scene mesh geometry is malformed."};
    ids.add(part.id);bytes+=size;
    if(!Number.isSafeInteger(bytes)||bytes>maxBytes)return {ok:false,reason:"Studio scene exceeds its geometry budget."};
  }
  if(synthetic&&(scene.parts.filter(p=>p.kind==="body").length!==1||scene.parts.filter(p=>p.kind==="abstract-prop").length!==4))
    return {ok:false,reason:"A synthetic scene needs one abstract body and four prop boxes."};
  if(approved&&(scene.parts.filter(p=>p.kind==="approved-body").length!==1||scene.parts.filter(p=>p.kind==="approved-prop").length!==4||scene.parts.filter(p=>p.kind==="unassigned-prop").length!==1))
    return {ok:false,reason:"An approved scene needs one body, four named props and one unassigned prop group."};
  return {ok:true,bytes,partIds:[...ids]};
}
function boxGeometry() {
  const positions = new Float32Array(BOX_POSITIONS),normals = new Float32Array(BOX_NORMALS);
  const uvs = new Float32Array(BOX_UVS),indices = new Uint16Array(BOX_INDICES);
  return {positions,normals,uvs,indices};
}

// Each pose receives distinct prop identities. These detached unit boxes and
// their schematic placements are invented UI fixtures, not attachment data.
export function createSyntheticIoriScene(poseId = "pose-neutral") {
  if (!POSES.has(poseId)) throw new TypeError("Unknown synthetic Iori pose identity.");
  const prefix = poseId === "pose-neutral" ? "neutral" : "np";
  const bodyY = poseId === "pose-neutral" ? 0 : .08;
  const layout = [[-.72,.12,0],[.72,.12,0],[-.45,-.48,.2],[.45,-.48,-.2]];
  return {
    kind:"synthetic-iori-scene/1",poseId,mode:"model",
    evidence:"Invented, detached unit-box scene fixture. No Iori or game geometry, pose reconstruction or attachment semantics are represented.",
    parts:[
      {id:`scene-${prefix}-body`,kind:"body",position:[0,bodyY,0],scale:[.48,.88,.28],geometry:boxGeometry()},
      ...layout.map((position,index)=>({id:`scene-${prefix}-prop-${String.fromCharCode(97+index)}`,
        kind:"abstract-prop",position,scale:[.12,.5,.12],geometry:boxGeometry()}))
    ]
  };
}

const fail = reason => ({ok:false,reason});

/**
 * Host contract:
 *   stage(scene, token) -> opaque complete resource handle (never visible)
 *   present(handle, visiblePartIds) -> atomically present that group
 *   dismiss(handle) -> make it invisible without destroying it
 *   setPartVisible(handle, id, visible) -> independent part visibility
 *   dispose(handle) -> release only that group's resources, idempotently
 *
 * No method here owns a canvas, WebGL context, preview model or Compare state.
 */
export class IoriSceneGroupLifecycle {
  constructor({stage,present,dismiss,dispose,setPartVisible=()=>{},budget=IORI_SCENE_BUDGET} = {}) {
    if ([stage,present,dismiss,dispose].some(fn => typeof fn !== "function")) throw new TypeError("All scene group host methods are required.");
    if (!Number.isSafeInteger(budget) || budget < 0 || budget > IORI_SCENE_BUDGET) throw new TypeError("Invalid scene group budget.");
    this.host={stage,present,dismiss,dispose,setPartVisible};
    this.budget=budget;this.revision=0;this.active=null;this.visible=false;
    this.visiblePartIds=new Set();this.reservations=new Map();this.disposed=false;this.commitTail=Promise.resolve();
  }
  getState() {
    return {revision:this.revision,poseId:this.active?.poseId??null,visible:this.visible,
      partIds:this.active?.partIds.slice()??[],visiblePartIds:[...this.visiblePartIds],bytes:this.active?.bytes??0,
      stagingBytes:[...this.reservations.values()].reduce((sum,n)=>sum+n,0),disposed:this.disposed};
  }
  async safelyDispose(handle) { try { await this.host.dispose(handle); } catch {} }
  serializeCommit(operation) {
    const pending=this.commitTail.then(operation,operation);
    this.commitTail=pending.catch(()=>{});
    return pending;
  }
  async replace(scene) {
    if (this.disposed) return fail("Scene group lifecycle is closed.");
    const checked=validateIoriScene(scene,{maxBytes:this.budget});
    if (!checked.ok) return fail(checked.reason);
    const held=(this.active?.bytes??0)+[...this.reservations.values()].reduce((sum,n)=>sum+n,0);
    if (held+checked.bytes>this.budget) return fail("Active and staged scene groups exceed the bounded peak resource budget.");
    const token=++this.revision,old=this.active,oldVisible=this.visible,oldPartIds=new Set(this.visiblePartIds);
    this.reservations.set(token,checked.bytes);
    let candidate;
    try { candidate=await this.host.stage(scene,token); }
    catch (error) { this.reservations.delete(token);return fail(error?.message||"Scene staging failed."); }
    if (!candidate) { this.reservations.delete(token);return fail("Scene staging returned no resource group."); }
    return this.serializeCommit(async()=>{
      if (this.disposed || token!==this.revision) {
        this.reservations.delete(token);await this.safelyDispose(candidate);
        return fail("Scene staging became stale before presentation.");
      }
      try { await this.host.present(candidate,new Set(checked.partIds)); }
      catch (error) {
        try { await this.host.dismiss(candidate); } catch {}
        await this.safelyDispose(candidate);
        this.reservations.delete(token);
        if (old && oldVisible && !this.disposed) { try { await this.host.present(old.handle,oldPartIds); } catch {} }
        return fail(error?.message||"Scene presentation failed; the previous group was retained.");
      }
      if (this.disposed || token!==this.revision) {
        try { await this.host.dismiss(candidate); } catch {}
        await this.safelyDispose(candidate);
        this.reservations.delete(token);
        if (old && oldVisible && !this.disposed) { try { await this.host.present(old.handle,oldPartIds); } catch {} }
        return fail("Scene presentation became stale and was rolled back.");
      }
      this.active={handle:candidate,poseId:scene.poseId,partIds:checked.partIds,bytes:checked.bytes};
      this.visible=true;this.visiblePartIds=new Set(checked.partIds);this.reservations.delete(token);
      if (old) { try { await this.host.dismiss(old.handle); } catch {} await this.safelyDispose(old.handle); }
      return {ok:true,state:this.getState()};
    });
  }
  async setVisible(visible) {
    if (this.disposed || !this.active || typeof visible!=="boolean") return fail("No active scene group or invalid visibility value.");
    const token=++this.revision,active=this.active;
    return this.serializeCommit(async()=>{
      if (token!==this.revision || this.disposed || active!==this.active) return fail("Visibility update became stale.");
      try {
        if (visible) await this.host.present(active.handle,new Set(this.visiblePartIds));
        else await this.host.dismiss(active.handle);
      } catch (error) { return fail(error?.message||"Scene visibility update failed."); }
      if (token!==this.revision || this.disposed || active!==this.active) return fail("Visibility update became stale.");
      this.visible=visible;return {ok:true,state:this.getState()};
    });
  }
  async setPartVisible(id, visible) {
    if (this.disposed || !this.active || !this.active.partIds.includes(id) || typeof visible!=="boolean") return fail("Unknown scene part or invalid visibility value.");
    const token=++this.revision,active=this.active;
    const next=new Set(this.visiblePartIds);
    if (visible) next.add(id); else next.delete(id);
    return this.serializeCommit(async()=>{
      if (this.disposed || token!==this.revision || this.active!==active) return fail("Part visibility update became stale.");
      try { await this.host.setPartVisible(active.handle,id,visible); }
      catch (error) { return fail(error?.message||"Scene part visibility update failed."); }
      if (this.disposed || token!==this.revision || this.active!==active) return fail("Part visibility update became stale.");
      this.visiblePartIds=next;return {ok:true,state:this.getState()};
    });
  }
  async close() {
    if (this.disposed) return;
    this.disposed=true;++this.revision;
    return this.serializeCommit(async()=>{
      const active=this.active;this.active=null;this.visible=false;this.visiblePartIds.clear();
      if (active) { try { await this.host.dismiss(active.handle); } catch {} await this.safelyDispose(active.handle); }
    });
  }
}
