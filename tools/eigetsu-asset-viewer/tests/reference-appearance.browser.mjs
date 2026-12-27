// SPDX-License-Identifier: GPL-3.0-only
// Browser regression: the separate "Reference appearance (Inferred)" state
// resolves Folder PartsSets and exact GRP part blocks (list 1 + list 2), never
// auto-applies on model open, leaves Default/All/Coherent/Reset unchanged, and
// switches to Custom on a manual edit. Synthetic folder fixture only; no game
// payloads are embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm, writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {g1m} from "./fixtures.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";

const primitive={primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6};
const G1M_ID=0xB5ED3FEA, GRP_ID=0xBCDCD168, DB_ID=0xB290631C;
const MODEL=0xE5E7DCAC, FOLDER=0x12539743, S0=0x95D294EE, S4=0x2AD84FF2, S8=0xBFDE0AF6, S9=0xA51F79B7;
const PART_BODY=0x3057221F, PART_MASK_A=0xB6CB4E25, PART_MASK_B=0xE93E8605;
const PART_SHORT_BRAID=0xE80CEEE6, PART_LONG_BRAID=0x87603344, PART_SLEEVES=0x47AB9E97;
const PART_BLADE=0xBE31EEC2, PART_HILT=0x6B899DC5, PART_FEET=0xF7CF53B8, PART_UNCOVERED=0xC326D0FB;

// Minimal kidsobjdb with IDOK records carrying u32 properties.
function objdb(...records){
  const head=Buffer.alloc(28);head.write("_DOK0000",0,"ascii");head.writeUInt32LE(28,8);
  head.writeUInt32LE(10,12);head.writeUInt32LE(records.length,16);
  const body=Buffer.concat(records),out=Buffer.concat([head,body]);
  out.writeUInt32LE(out.length,24);return out;
}
function idok(object,typeInfo,props){
  const values=Buffer.concat(props.map(([,list])=>Buffer.from(list.flatMap(v=>{
    const b=Buffer.alloc(4);b.writeUInt32LE(v>>>0);return [...b];
  }))));
  const size=24+props.length*12+values.length;
  const rec=Buffer.alloc(size+((4-size%4)%4));
  rec.write("IDOK0100",0,"ascii");rec.writeUInt32LE(size,8);
  rec.writeUInt32LE(object>>>0,12);rec.writeUInt32LE(typeInfo>>>0,16);
  rec.writeUInt32LE(props.length,20);
  props.forEach(([name,list],i)=>{
    const at=24+i*12;rec.writeUInt32LE(5,at);rec.writeUInt32LE(list.length,at+4);rec.writeUInt32LE(name>>>0,at+8);
  });
  values.copy(rec,24+props.length*12);return rec;
}
function grpTable(records){
  const out=Buffer.alloc(records.length*32);
  records.forEach(({hash,m,n,q},i)=>{
    const at=i*32;out.writeUInt32LE(hash>>>0,at);out.writeUInt32LE(n,at+8);
    out.writeUInt32LE(q,at+12);out.writeUInt32LE(m,at+20);out.writeUInt32LE(q,at+24);
  });
  return out;
}
// 16 submeshes partitioned into 13 list-1 groups and 3 list-2 groups in 10 GRP
// part blocks. Mirrors Saber's verified structure at small scale:
// body [0,1,2]+eye layer [3], maskA [4]+hair shell [5], maskB [6]+cloth [7],
// short braid [8], long braid [9], sleeve/lining [10], blade [11], hilt [12],
// feet [13], uncovered hand/collar [14,15].
const L1=[[0],[1],[2],[4],[6],[8],[9],[10],[11],[12],[13],[14],[15]];
const L2=[[3],[5],[7]];
const RECORDS=[
  {hash:PART_BODY,m:3,n:3,q:1},{hash:PART_MASK_A,m:1,n:1,q:1},{hash:PART_MASK_B,m:1,n:1,q:1},
  {hash:PART_SHORT_BRAID,m:1,n:1,q:0},{hash:PART_LONG_BRAID,m:1,n:1,q:0},
  {hash:PART_SLEEVES,m:1,n:1,q:0},{hash:PART_BLADE,m:1,n:1,q:0},{hash:PART_HILT,m:1,n:1,q:0},
  {hash:PART_FEET,m:1,n:1,q:0},{hash:PART_UNCOVERED,m:2,n:2,q:0}
];
const main=[PART_BODY,PART_LONG_BRAID,PART_SLEEVES,PART_HILT,PART_FEET];
const database=objdb(
  idok(MODEL,0xD40B3C8F,[[0x8AB68B3F,[G1M_ID]],[0x00BAE1C9,[FOLDER]],[0x3BBFD9A5,[GRP_ID]],[0x78C06C23,[0]]]),
  idok(FOLDER,0x63026395,[[0xE21FF09F,[S0,S4,S8,S9]]]),
  idok(S0,0xA880E514,[[0x59207B00,main]]),
  idok(S4,0xA880E514,[[0x59207B00,main]]),
  idok(S8,0xA880E514,[[0x59207B00,[0x11223344]]]),
  idok(S9,0xA880E514,[[0x59207B00,[PART_BODY,PART_SHORT_BRAID,PART_SLEEVES,PART_BLADE,PART_HILT,PART_FEET]]])
);

test("the inferred reference appearance resolves exact GRP part membership in the browser",
  {timeout:120000}, async t => {
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-reference-"));
  const model=g1m({start:60,submeshes:Array.from({length:16},(_,i)=>({paletteIndex:0,primitives:[{...primitive,vertexStart:i*4}]})),
    meshGroupList1:L1.length,
    meshGroups:[...L1.map((indices,ordinal)=>({name:"@L1",kind:0x20000,indices})),
      ...L2.map((indices,ordinal)=>({name:"@L2",kind:0x20000,indices}))]});
  // Arrange the original fixture's quads in a grid so visibility changes are visible.
  const vertices=100, stride=32;
  const template=Buffer.from(model.subarray(vertices+60*stride,vertices+64*stride));
  for(let tile=0;tile<16;tile++){
    template.copy(model,vertices+tile*4*stride);
    for(let corner=0;corner<4;corner++){
      const at=vertices+(tile*4+corner)*stride;
      model.writeFloatLE((corner===1||corner===2?0.8:0)+(tile%4),at);
      model.writeFloatLE((corner>=2?0.8:0)+Math.floor(tile/4),at+4);
    }
  }
  const files=[["000000001d30_b5ed3fea.g1m",model],["000000638760_bcdcd168.grp",grpTable(RECORDS)],
    ["000000000010_b290631c.kidsobjdb",database]];
  const server=createServer(async (req,res)=>{
    const pathname=new URL(req.url,"http://127.0.0.1").pathname;
    const name=pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!assets.has(name)){res.writeHead(404).end();return;}
    try{
      const bytes=await readBrowserAsset(name, import.meta.url);
      res.writeHead(200,{"Content-Type":assets.get(name),"Cache-Control":"no-store"}).end(bytes);
    }catch{res.writeHead(500).end();}
  });
  let launched=null,cdp=null;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-reference-"))
      throw new Error("Refusing to remove an unexpected browser profile path.");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  launched=await launchChromium(executable,profile);
  cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params)=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const response=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(response.exceptionDetails)throw new Error(response.exceptionDetails.text);
    return response.result.value;
  };
  await send("Page.enable");await send("Runtime.enable");
  const navigation=await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
  if(navigation.errorText)throw new Error(navigation.errorText);
  await waitFor(async()=>{
    try{return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed")==="true"');}
    catch{return false;}
  },"viewer initialization");
  // Load the synthetic folder first so its object index is live when the model opens.
  await evaluate(`(()=>{
    const transfer=new DataTransfer();
    for(const [name,base64] of ${JSON.stringify(files.map(([name,bytes])=>[name,bytes.toString("base64")]))}){
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));transfer.items.add(new File([bytes],name));
    }
    const input=document.querySelector("#folder-input");input.files=transfer.files;
    input.dispatchEvent(new Event("change"));
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 3 loose")'),"synthetic folder");
  // The file input needs a real file on disk; write the model into the profile.
  await writeFile(path.join(profile,"000000001d30_b5ed3fea.g1m"),model);
  const input=await send("Runtime.evaluate",{expression:'document.querySelector("#file-input")'});
  await send("DOM.setFileInputFiles",{files:[path.join(profile,"000000001d30_b5ed3fea.g1m")],objectId:input.result.objectId});
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="000000001d30_b5ed3fea.g1m"'),"model open");
  await waitFor(()=>evaluate('document.querySelector("#mesh-groups").hidden===false'),"mesh-group panel");

  const ids=await evaluate('["mesh-state-default","mesh-state-all","mesh-state-coherent","mesh-state-reference","mesh-state-custom","mesh-state-reset"].map(id=>!!document.getElementById(id))');
  assert.deepEqual(ids,[true,true,true,true,true,true],"every existing state plus the new one is present");
  assert.equal(await evaluate('document.querySelector("#mesh-state-reference").textContent'),"Reference appearance (Inferred)");
  assert.match(await evaluate('document.querySelector("#mesh-state-reference").title'),/INFERRED/);
  assert.match(await evaluate('document.querySelector("#mesh-state-reference").title'),/Unknown/);

  const openTrees=async()=>{
    await evaluate('[...document.querySelectorAll(".mesh-group-tree")].forEach(tree=>{tree.open=true;})');
    await waitFor(()=>evaluate('document.querySelectorAll(".mesh-submesh-row").length===16'),"submesh rows");
  };
  const submeshChecks=()=>evaluate('[...document.querySelectorAll(".mesh-submesh-row")].map(row=>({label:row.querySelector(".mesh-submesh-toggle span").textContent,checked:row.querySelector("input").checked})).sort((a,b)=>Number(/Submesh (\\d+)/.exec(a.label)[1])-Number(/Submesh (\\d+)/.exec(b.label)[1]))');
  const visibleSubmeshes=async()=>{await openTrees();return (await submeshChecks()).filter(row=>row.checked).map(row=>Number(/Submesh (\d+)/.exec(row.label)[1]));};

  // The folder resolves a conservative shared-parts selection on first open.
  await waitFor(()=>evaluate('document.querySelector("#mesh-state-default").getAttribute("aria-pressed")==="true" && document.querySelector("#mesh-state-status").textContent.includes("Inferred base")'),"inferred default",3000).catch(async error=>{throw new Error(error.message+" "+await evaluate('document.querySelector("#mesh-state-status")?.textContent+" | "+document.querySelector("#mesh-state-default")?.getAttribute("aria-pressed")'));});
  const evidence=process.env.EIGETSU_EVIDENCE_DIR;
  if(evidence){
    await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await evaluate('document.querySelector("#inspector-tab-model").click()');
    await evaluate('document.querySelector("#mesh-state-all").click()');
    await evaluate('document.querySelector("#mesh-group-states").scrollIntoView({block:"center"})');
    const shot=await send("Page.captureScreenshot",{format:"png"});
    await writeFile(path.join(evidence,"01-all-before.png"),Buffer.from(shot.data,"base64"));
    await evaluate('document.querySelector("#mesh-state-default").click()');
    await waitFor(()=>evaluate('document.querySelector("#mesh-state-status").textContent.includes("Inferred base")'),"default restored");
    const after=await send("Page.captureScreenshot",{format:"png"});
    await writeFile(path.join(evidence,"02-inferred-base-after.png"),Buffer.from(after.data,"base64"));
  }
  assert.deepEqual(await visibleSubmeshes(),[0,1,2,3,10,12,13]);
  await evaluate('document.querySelector("#mesh-state-all").click()');
  // All remains available for manual recovery.
  assert.equal(await evaluate('document.querySelector("#mesh-state-all").getAttribute("aria-pressed")'),"true");
  assert.equal(await evaluate('document.querySelector("#mesh-state-reference").getAttribute("aria-pressed")'),"false");
  assert.deepEqual(await visibleSubmeshes(),Array.from({length:16},(_,i)=>i));
  assert.match(await evaluate('document.querySelector("#mesh-state-status").textContent'),/GRP membership is Verified/);

  await evaluate('document.querySelector("#mesh-state-reference").click()');
  await waitFor(()=>evaluate('document.querySelector("#mesh-state-reference").getAttribute("aria-pressed")==="true" && !document.querySelector("#mesh-state-status").textContent.includes("Resolving")'),"reference state applied");
  const status=await evaluate('document.querySelector("#mesh-state-status").textContent');
  assert.match(status,/Reference appearance \(Inferred\)/);
  assert.match(status,/INFERRED/);
  assert.match(status,/Unknown/);
  assert.match(status,/0x95d294ee/);
  assert.match(status,/identical duplicate PartsSet/);
  assert.match(status,/list-2 submesh\(es\) kept visible/);
  assert.deepEqual(await visibleSubmeshes(),[0,1,2,3,5,7,9,10,12,13,14,15],
    "exact GRP membership: masks 4/6, short braid 8 and blade 11 hidden; eye layer 3, hair shell 5, cloth 7, sleeve 10, hilt 12 and uncovered parts kept");
  assert.match(await evaluate('document.querySelector("#mesh-group-visible").textContent'),/2 \/ 2 groups · 24 \/ 32 triangles visible/,
    "tag rows stay on while exact submesh visibility hides only the 4 excluded submeshes");

  // A manual submesh edit switches to Custom and keeps the rest of the mask.
  const row=await send("Runtime.evaluate",{expression:'[...document.querySelectorAll(".mesh-submesh-row")].find(r=>r.querySelector(".mesh-submesh-toggle span").textContent.startsWith("Submesh 10"))'});
  await send("Runtime.callFunctionOn",{objectId:row.result.objectId,functionDeclaration:"function(){this.querySelector(\"input\").click();}"});
  assert.equal(await evaluate('document.querySelector("#mesh-state-custom").getAttribute("aria-pressed")'),"true");
  assert.equal(await evaluate('document.querySelector("#mesh-state-reference").getAttribute("aria-pressed")'),"false");
  assert.equal((await visibleSubmeshes()).includes(10),false,"manual edit hides the chosen submesh");

  const manual=await visibleSubmeshes();
  await evaluate('document.querySelector("#mesh-state-all").click()');
  await evaluate('document.querySelector("#mesh-state-custom").click()');
  assert.deepEqual(await visibleSubmeshes(),manual,"Custom restores the manual selection");
  // All, Coherent, Default and Reset remain available.
  await evaluate('document.querySelector("#mesh-state-all").click()');
  assert.deepEqual(await visibleSubmeshes(),Array.from({length:16},(_,i)=>i),"All restores every submesh");
  await evaluate('document.querySelector("#mesh-state-coherent").click()');
  assert.equal(await evaluate('document.querySelector("#coherent-preview").hidden'),false,"Coherent preview still opens");
  await evaluate('document.querySelector("#coherent-preview-cancel").click()');
  await evaluate('document.querySelector("#mesh-state-default").click()');
  await waitFor(()=>evaluate('document.querySelector("#mesh-state-status").textContent.includes("Inferred base")'),"Default applied");
  assert.equal(await evaluate('document.querySelector("#mesh-state-default").getAttribute("aria-pressed")'),"true");
  await evaluate('document.querySelector("#mesh-state-reference").click()');
  await waitFor(()=>evaluate('document.querySelector("#mesh-state-reference").getAttribute("aria-pressed")==="true"'),"reference re-applied");
  await evaluate('document.querySelector("#mesh-state-reset").click()');
  await waitFor(()=>evaluate('document.querySelector("#mesh-state-status").textContent.includes("Inferred base")'),"Reset applied");
  assert.equal(await evaluate('document.querySelector("#mesh-state-default").getAttribute("aria-pressed")'),"true");
  assert.deepEqual(await visibleSubmeshes(),[0,1,2,3,10,12,13],"Reset restores the inferred base");
});
