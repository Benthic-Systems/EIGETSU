// SPDX-License-Identifier: GPL-3.0-only
// In-memory DOM and recording GL. No browser, installed game or GPU.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {g1m,g1t} from "./fixtures.mjs";
import {parseG1M} from "../src/formats.js";
import {CHAIN,createObjectIndex,AUTOLINK_LIMITS} from "../src/autolink.js";
import {APPROVED_SOURCE_PROFILES} from "../src/iori-approved-import.js";
import {meshFingerprint} from "../src/iori-appearance.js";
import {completeScan,createStudioLinks} from "../src/iori-appearance-ui.js";
import {sameArchiveFingerprints,sameDatabaseOrder,sameLooseDatabases} from "../src/folder-store.js";
import {ModelViewport} from "../src/renderer.js";

const app = readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const html = readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
const hash = b => createHash("sha256").update(b).digest("hex");
const noop = () => {};
function dom() {
  const ownerDocument = {createElement(tag) {
    return {tag,ownerDocument,children:[],events:{},value:"",
      append(...items){this.children.push(...items);},
      replaceChildren(){this.children=[];},
      setAttribute(k,v){this[k]=v;},
      addEventListener(k,v){this.events[k]=v;},
      click(){assert.ok(!this.disabled && !this.hidden,tag);return this.events.click();}
    };
  }};
  const elements = new Map();
  return id => {
    assert.ok(html.includes('id="'+id+'"'),id);
    if (!elements.has(id)) elements.set(id,ownerDocument.createElement(id));
    return elements.get(id);
  };
}
function viewport() {
  const view=Object.create(ModelViewport.prototype);
  const draws=[], owned=new Set(), freed=[], uploads=[];
  const make=()=>{const resource={};owned.add(resource);return resource;};
  const free=item=>{if(item){assert.ok(owned.delete(item),"foreign or duplicate release");freed.push(item);}};
  let textured, current, error=0;
  const gl={
    NO_ERROR:0,TRIANGLES:4,LINES:1,MAX_TEXTURE_SIZE:9,ARRAY_BUFFER:11,ELEMENT_ARRAY_BUFFER:12,
    createVertexArray:make,createBuffer:make,createTexture:make,
    deleteVertexArray:free,deleteBuffer:free,deleteTexture:free,
    getParameter:k=>k===9?4096:null,getError:()=>{const e=error;error=0;return e;},isContextLost:()=>false,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform3fv:noop,uniform1f:noop,uniform4fv:noop,bindVertexArray:noop,
    bindBuffer:noop,pixelStorei:noop,texParameteri:noop,activeTexture:noop,
    texImage2D(){if(gl.fail)error=1;},bindTexture:(_,t)=>{current=t;},
    vertexAttribPointer:noop,enableVertexAttribArray:noop,bufferData:(_,bytes)=>uploads.push(bytes),
    uniform1i:(loc,v)=>{if(loc==="tex")textured=v;},
    drawElements:(mode,count,_,offset)=>draws.push({mode,count,offset,texture:textured?current:null})
  };
  Object.assign(view,{gl,attrs:[0,1,2],request:noop,canvas:{clientWidth:90,clientHeight:100},
    loc:{uTextured:"tex"},wire:false,grid:false,pan:[0,0,0],pitch:0,yaw:0,distance:4,
    texture:{preview:true},materialTextures:new Map([[0,{material:true}]]),meshes:[{normal:true}]});
  function draw(){
    const old=globalThis.devicePixelRatio;
    try { globalThis.devicePixelRatio=1;draws.length=0;view.draw();return draws.slice(); }
    finally { if(old===undefined)delete globalThis.devicePixelRatio;else globalThis.devicePixelRatio=old; }
  }
  return {view,draw,owned,freed,uploads,setError:e=>{error=e;}};
}
function pose(poseId) {
  const parts=["body","prop-a","prop-b","prop-c","prop-d","prop-unassigned"].map((id,i)=>{
    const n=i?1:2,positions=Float32Array.from({length:12*n},(_,j)=>j*j%13+i+(poseId==="pose-np"?2:0));
    const indices=Uint32Array.from([0,1,2,0,2,3,4,5,6,4,6,7].slice(0,6*n));
    return {id,label:id,kind:i===0?"approved-body":i===5?"unassigned-prop":"approved-prop",
      position:[i,2,3],scale:[1,1,1],geometry:{positions,indices,normals:new Float32Array(12*n),uvs:new Float32Array(8*n)},
      meshRanges:Array.from({length:n},(_,k)=>({firstIndex:6*k,indices:6,firstVertex:4*k,vertices:4}))};
  });
  return {kind:"approved-iori-scene/1",mode:"model",poseId,parts};
}
async function harness(){
  const $=dom(), gpu=viewport(), {view}=gpu;
  const raw=[g1m({textureStages:1}),Buffer.from([0,0,0,0,6,0,0,0]),g1t()];
  const entries=raw.map((b,i)=>({ext:["g1m","ktid","g1t"][i],fileId:i+1,file:{size:b.length}}));
  const folder={connected:true,complete:true,finished:true,indexing:false,entries:[entries[0],entries[2]],databases:[entries[1]]};
  const record=(object,type,props)=>[object,[{object,type,props:new Map(props)}]];
  const objects={skipped:0,truncated:false,objectsByHash:new Map([
    record(4,CHAIN.typeModel,[[CHAIN.modelData,[1]],[CHAIN.texturesState,[5]]]),
    record(5,CHAIN.typeTextures,[[CHAIN.bindTable,[2]]]),
    record(6,CHAIN.typeTextureStatic,[[CHAIN.texContext,[3]]])
  ])};
  const ctx={folder,objects,indexComplete:true,autoLinkEnabled:true,modelGeneration:0,folderGeneration:1};
  const reads=[], host={index:noop};
  const ui=createStudioLinks({$,context:()=>ctx,ensureIndex:signal=>{reads.push("index");return host.index(signal);},
    readEntry:async entry=>{assert.ok(entries.includes(entry));reads.push(entry.fileId);return raw[entry.fileId-1];},
    stage:(...args)=>view.stageStudioAppearance(...args),refresh:noop});
  const scenes=[pose("pose-neutral"),pose("pose-np")];
  async function show(i){
    const old=ctx.group;
    ctx.group=view.stageStudioScene(scenes[i]);
    view.presentStudioScene(ctx.group,new Set(ctx.group.partMeshes.keys()));
    if(old)view.disposeStudioScene(old);
    ctx.modelGeneration++;
    await ui.attach(scenes[i],"v2",ctx.group);
  }
  const {version,meshes,transforms}=APPROVED_SOURCE_PROFILES[1];
  const pin=i=>({fileId:i+1,sha256:hash(raw[i])});
  async function link(i=0,change=noop){
    const {poseId,parts}=scenes[i],body=parts[0],mesh=parseG1M(raw[0]).submeshes[0];
    const posedHash=await meshFingerprint({positions:body.geometry.positions.slice(12),indices:body.geometry.indices.slice(0,6)});
    const choice={model:1,submesh:0,sourceIndex:0,sourceHash:await meshFingerprint(mesh),
      sourceByVertex:[0,1,2,3],material:0,uvSet:0,type:1,stage:0,texture:3,entry:0,slice:0};
    const range={...body.meshRanges[1],part:"body",mesh:1,posedHash,choices:[choice]};
    const map={schema:"iori-appearance/1",version,meshes,transforms,poseId,models:[{...pin(0),table:pin(1),textures:[pin(2)]}],ranges:[range]};
    change(range);
    const bytes=Buffer.from(JSON.stringify(map));
    $("studio-map").files=[{size:bytes.length,arrayBuffer:async()=>bytes}];
    $("studio-pin").value=hash(bytes);
    return $("studio-link").click();
  }
  await show(0);
  return {...gpu,$,show,link,ui,host,ctx,scenes,reads};
}
test("local review through UI and real renderer draw loop binds only one verified range",async()=>{
  const f=await harness(), {view,draw,reads,ctx,$,scenes,owned}=f;
  const before=structuredClone(scenes), preview=view.meshes, box=ctx.group.box, count=owned.size;
  await f.link();
  assert.deepEqual(reads,["index",1,2,3]);
  assert.equal(owned.size,count+3);
  assert.equal(box,ctx.group.box);
  assert.deepEqual(scenes,before);
  assert.equal(view.meshes,preview);
  assert.match($("studio-link-status").textContent,/1 of 1/);
  const calls=draw();
  assert.equal(calls.length,7);
  assert.deepEqual(calls[0],{mode:4,count:6,offset:0,texture:null});
  assert.equal(calls[1].offset,24);
  assert.ok(owned.has(calls[1].texture));
  assert.equal(calls.filter(c=>c.texture).length,1);
  assert.equal(calls.at(-1).texture,null);
  assert.deepEqual([...f.uploads.at(-1)],[...Array(8).fill(0),0,0,1,0,1,1,0,1]);
  view.setStudioScenePartVisible(ctx.group,"body",false);
  assert.equal(draw().length,5);
  view.setStudioScenePartVisible(ctx.group,"body",true);
  view.wire=true;
  assert.deepEqual(draw()[1],{mode:1,count:12,offset:48,texture:null});
  view.wire=false;
  $("studio-unlink").click();
  assert.equal(draw()[0].count,12);
  assert.equal(draw().some(c=>!!c.texture),false);
  view.disposeStudioScene(ctx.group);
  assert.equal(owned.size,0);
});

test("failed upload rolls back owned allocations, rejects wrong mesh boundary and preserves first view",async()=>{
  const f=await harness();
  await f.link();
  const old=f.draw()[1].texture, count=f.owned.size;
  f.view.gl.fail=true;
  await f.link();
  assert.equal(f.owned.size,count);
  assert.equal(f.draw()[1].texture,old);
  assert.match(f.$("studio-link-status").textContent,/Previous appearance retained/);
  f.reads.length=0;
  await f.link(0,r=>r.mesh=0);
  assert.deepEqual(f.reads,[]);
  assert.equal(f.draw()[1].texture,old);
  assert.match(f.$("studio-link-status").textContent,/import-range/);
});

test("pose-local controls restore only their own reviewed selections, unlink clears both",async()=>{
  const f=await harness(), {$}=f;
  await f.link();
  const group=$("studio-bindings").children[0];
  assert.match(group.children.at(-1).textContent,/unverified/);
  group.children[1].children[0].checked=false;
  await $("studio-apply").click();
  assert.equal(f.draw().length,6);
  assert.equal(f.draw()[0].count,6);
  await f.show(1);
  assert.equal(f.draw()[0].count,12);
  await f.link(0);
  assert.match($("studio-link-status").textContent,/profile-or-pose/);
  await f.link(1);
  assert.ok(f.draw()[1].texture);
  await f.show(0);
  assert.equal(f.draw()[0].count,6);
  assert.equal(f.draw().some(c=>!!c.texture),false);
  $("studio-unlink").click();
  await f.show(1);
  assert.equal(f.draw()[0].count,12);
});

test("ambiguous alternatives wait for an explicit reviewed selection",async()=>{
  const f=await harness();
  await f.link(0,r=>r.choices.push({...r.choices[0],submesh:8}));
  assert.deepEqual(f.reads,["index"]);
  assert.equal(f.draw()[0].count,12);
  f.$("studio-bindings").children[0].children[2].value="0";
  await f.$("studio-apply").click();
  assert.ok(f.draw()[1].texture);
});

test("cancellation, incomplete index and disconnection never publish a late link",async()=>{
  const f=await harness();
  const entered=Promise.withResolvers(), pending=Promise.withResolvers();
  f.host.index=signal=>{entered.resolve(signal);return pending.promise;};
  const job=f.link();
  const signal=await entered.promise;
  f.$("studio-cancel").click();
  assert.ok(signal.aborted);
  pending.resolve();await job;
  f.ctx.indexComplete=false;
  await f.link();
  assert.deepEqual(f.reads,["index","index"]);
  f.ctx.indexComplete=true;
  await f.link();
  assert.ok(f.draw()[1].texture);
  f.ctx.folder.connected=false;
  f.ui.availability();
  assert.ok(f.$("studio-link").disabled);
  assert.equal(f.draw()[0].count,12);
  f.ui.detach();
  assert.ok(f.$("studio-links").hidden);
});

test("Preview keeps partial caching on incomplete folders while Studio certifies only completed idle scans",async()=>{
  const code=app.slice(app.indexOf("async function buildObjectIndex("),app.indexOf("// Read, inflate and parse one G1T."));
  const db=(i)=>({ext:"kidsobjdb",path:"db"+i,name:"db"+i,file:{size:4}});
  const folder={connected:true,complete:true,finished:true,indexing:false,archiveFingerprints:[],databases:[db(1)]};
  const completeObjectIndexes=new Set(),persisted=[];
  let identityCalls=0;
  const order=()=>{identityCalls++;return folder.databases.map(d=>[d.path,d.name,d.file.size].join("|"));};
  const ctx={completeObjectIndexes,folder,createObjectIndex,completeScan,AUTOLINK_LIMITS,autoLinkEnabled:true,
    SPECULATION_BYTES:1024,autoLinkToken:1,folderGeneration:7,studioMode:true,autoLinkIndex:null,autoLinkGeneration:null,
    databaseOrderIdentity:order,objectIndexArchiveFingerprints:()=>[],looseDatabaseIdentity:()=>[],
    sameDatabaseOrder,sameArchiveFingerprints,sameLooseDatabases,autolinkStatus:noop,fmt:String,
    $:()=>null,restorePersistedObjectIndex:async()=>null,
    persistObjectIndex:async index=>{persisted.push({index,completeScan:completeObjectIndexes.has(index)});},
    speculationContexts:{capture:noop},speculationScheduler:{schedule:fn=>fn(()=>true)},
    readFolderEntryBytes:async()=>new Uint8Array(4),parseKidsobjdb:noop,AUTOLINK_STOP:Symbol()};
  const scan=runInNewContext(code+"\n;buildObjectIndex",ctx);
  const signal=new AbortController().signal;
  // Incomplete folder: ordinary Preview still gets a usable in-memory index,
  // never certified and never persisted; Studio strictly returns null.
  ctx.folder.complete=false;ctx.folder.databases=[db(1),db(2)];
  const partial=await scan(1);
  assert.ok(partial&&partial.truncated===false,"Preview uses a partial incomplete-folder index");
  assert.equal(ctx.autoLinkIndex,partial);
  assert.equal(completeObjectIndexes.has(partial),false,"partial index is not certified");
  assert.deepEqual(persisted,[]);
  assert.equal(await scan(1,signal),null,"strict Studio rejects an incomplete folder");
  // Complete folder with skipped records: base caching is kept but flagged
  // noncertified so Studio rejects it.
  ctx.folder.complete=true;ctx.folder.databases=[db(1)];
  ctx.parseKidsobjdb=(data,opts)=>opts.onRecord({});
  const skipped=await scan(1);
  assert.equal(skipped.skipped,1);
  assert.equal(completeObjectIndexes.has(skipped),false);
  assert.equal(persisted.length,1);
  assert.equal(persisted[0].index,skipped);
  assert.equal(persisted[0].completeScan,false,"complete folder with skipped records is cached as noncertified");
  assert.equal(await scan(1,signal),null,"Studio rejects skipped records");
  ctx.parseKidsobjdb=noop;
  // Clean complete idle folder: Studio certifies without touching Preview cache.
  ctx.autoLinkIndex={preview:true};ctx.autoLinkGeneration=7;
  assert.ok(completeObjectIndexes.has(await scan(1,signal)));
  assert.equal(ctx.autoLinkIndex.preview,true);
  ctx.readFolderEntryBytes=async()=>{throw Error();};
  assert.equal(await scan(1,signal),null);
  const controller=new AbortController();
  let count=0;
  ctx.readFolderEntryBytes=async()=>{count++;};
  ctx.speculationScheduler.schedule=fn=>{controller.abort();return fn(()=>true);};
  assert.equal(await scan(1,controller.signal),null);
  assert.equal(count,0);
  // A database added mid-build must never be certified, and a Preview build
  // must preserve a previously valid Studio-certified cache.
  const valid={valid:true},before=completeObjectIndexes.size;
  completeObjectIndexes.add(valid);ctx.autoLinkIndex=valid;ctx.autoLinkGeneration=7;
  persisted.length=0;
  ctx.speculationScheduler.schedule=fn=>fn(()=>true);
  ctx.folder.databases=[db(1)];
  ctx.readFolderEntryBytes=async()=>{ctx.folder.databases.push(db(2));return new Uint8Array(4);};
  assert.equal(await scan(1,signal),null,"mid-build database addition rejects Studio certification");
  assert.equal(completeObjectIndexes.size,before+1,"only the prior valid cache is certified");
  assert.equal(await scan(1),null,"mid-build database addition aborts the scan");
  assert.equal(ctx.autoLinkIndex,valid,"previous valid cache is preserved");
  assert.deepEqual(persisted,[],"no incomplete index is persisted");
  ctx.folder.databases=[db(1)];
  ctx.readFolderEntryBytes=async()=>new Uint8Array(4);
  ctx.parseKidsobjdb=(data,opts)=>opts.onRecord({});
  assert.equal(await scan(1),valid,"noncertified Preview build does not replace a valid certified cache");
  assert.deepEqual(persisted,[]);
  ctx.parseKidsobjdb=noop;
  ctx.folder.indexing=true;
  assert.equal(await scan(1,signal),null,"an indexing folder cannot start a certification");
  assert.equal(ctx.autoLinkIndex,valid,"an indexing folder never replaces a valid cache");
  ctx.folder.indexing=false;
  // Ordered database identity is compared once at start and once at end, not
  // per database read (no quadratic full-list scans).
  ctx.folder.databases=Array.from({length:20},(_,i)=>db(i));
  identityCalls=0;
  assert.ok(await scan(1));
  assert.ok(identityCalls<=6,"start/end identity comparison only, got "+identityCalls);
  const start={folder,generation:7,token:1,folderGeneration:7,connected:true,complete:true,finished:true,
    indexing:false,databaseOrder:order(),archives:[],loose:[]};
  const match={files:1,expected:1,start,end:{...start}};
  assert.equal(completeScan({truncated:false,skipped:0},folder,match),true);
  assert.equal(completeScan({truncated:false,skipped:0},folder,
    {...match,end:{...start,databaseOrder:[...order(),"extra"]}}),false);
  assert.equal(completeScan({truncated:false,skipped:0},folder,{...match,end:{...start,generation:8}}),false);
  assert.equal(completeScan({truncated:false,skipped:0},folder,{...match,start:{...start,indexing:true}}),false);
  assert.equal(completeScan({truncated:false,skipped:1},folder,match),false);
  assert.equal(completeScan({truncated:true,skipped:0},folder,match),false);
});

test("stale preview GL errors are drained before staging and combined GPU budget keeps the active view",async()=>{
  const f=await harness(), {$}=f;
  f.setError(0x0500);
  await f.link();
  assert.ok(f.draw()[1].texture,"stale preview GL error does not fail a clean stage");
  assert.match($("studio-link-status").textContent,/map ranges \(1 of 54 mesh records/);
  assert.match($("studio-link-status").textContent,/no game fidelity claim/);
  const count=f.owned.size, previous=f.draw()[1].texture, active=f.ctx.group.appearance.active;
  assert.ok(active.gpuBytes>0);
  active.gpuBytes=96*1024*1024;
  await f.link();
  assert.equal(f.draw()[1].texture,previous,"active appearance retained on combined budget rejection");
  assert.equal(f.owned.size,count,"failed stage releases its allocations");
  assert.match($("studio-link-status").textContent,/Previous appearance retained/);
});

test("Studio UI and docs state pin limits, 54-mesh scope, fallback and no fidelity claim",()=>{
  const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
  const readme=readFileSync(new URL("../README.md",import.meta.url),"utf8");
  const appearance=readFileSync(new URL("../IORI-APPEARANCE.md",import.meta.url),"utf8");
  const pkg=readFileSync(new URL("../package.json",import.meta.url),"utf8");
  assert.match(html,/Map SHA-256 pin \(byte identity\)/);
  assert.doesNotMatch(html,/Reviewed SHA-256/);
  assert.match(html,/hash match proves byte identity only, not review provenance/);
  assert.match(html,/subset of the 54 meshes/);
  assert.match(html,/no game fidelity claim/);
  assert.doesNotMatch(app,/textures are not included/);
  assert.match(app,/Object\.defineProperty\(canvas,"hidden",\{configurable:true/);
  assert.match(app,/studioCanvasDesiredHidden=canvas\.hidden;/);
  assert.match(readme,/do not include textures/);
  assert.match(readme,/not a reconstruction of native shaders or game fidelity/);
  assert.match(readme,/\[`IORI-APPEARANCE\.md`\]\(IORI-APPEARANCE\.md\)/);
  assert.doesNotMatch(readme,/\]\(iori-mounting-studio\.md\)/);
  assert.doesNotMatch(appearance,/dormant until a Studio host calls it/);
  assert.match(appearance,/4096 × 4096 pixels/);
  assert.match(appearance,/56 MiB per staged/);
  assert.doesNotMatch(appearance,/A future Studio consumer must support range draws/);
  assert.match(pkg,/tests\/studio-shell\.browser\.mjs/);
});
