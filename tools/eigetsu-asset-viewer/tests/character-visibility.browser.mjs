// SPDX-License-Identifier: GPL-3.0-only
// Synthetic browser regression for effective visibility, persistence and folder changes.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {mkdtemp, realpath, rm, writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {g1m} from "./fixtures.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";

const primitive={primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6};
const G1M_ID=0x11111111, GRP_ID=0x22222222, DB_ID=0x33333333;
const MODEL=0x44444444, FOLDER=0x55555555, S0=0x66666666, S4=0x77777777, S8=0x88888888, S9=0x99999999;
const PART_BODY=0xA0000001, PART_MASK_A=0xA0000002, PART_MASK_B=0xA0000003;
const PART_SHORT_BRAID=0xA0000004, PART_LONG_BRAID=0xA0000005, PART_SLEEVES=0xA0000006;
const PART_BLADE=0xA0000007, PART_HILT=0xA0000008, PART_FEET=0xA0000009, PART_UNCOVERED=0xA000000A;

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
// Sixteen synthetic tiles in twelve list-1 and three list-2 groups.
// The two folder variants share seven tiles and differ in their optional tiles.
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

test("character visibility survives individual edits, reload and folder changes",
  {timeout:120000}, async t => {
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-reference-"));
  const model=g1m({start:60,submeshes:Array.from({length:16},(_,i)=>({paletteIndex:0,primitives:[{...primitive,vertexStart:i*4}]})),
    meshGroupList1:L1.length,
    meshGroups:[...L1.map((indices,ordinal)=>({name:"@part"+ordinal,kind:0x20000,indices})),
      ...L2.map((indices,ordinal)=>({name:"@extra"+ordinal,kind:0x20000,indices}))]});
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
  const files=[["0x11111111.g1m",model],["0x22222222.grp",grpTable(RECORDS)],
    ["0x33333333.kidsobjdb",database]];
  let syntheticProfile=false;
  const server=createServer(async (req,res)=>{
    const pathname=new URL(req.url,"http://127.0.0.1").pathname;
    const name=pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!assets.has(name)){res.writeHead(404).end();return;}
    try{
      let bytes=await readBrowserAsset(name, import.meta.url);
      // Test-only substitution. The shipped profile remains bound to the
      // approved source hash; no game file is needed for this test.
      if(syntheticProfile&&name==="model-state.js"){
        const hidden=syntheticProfile===2?[0,4,999]:[0,4,8];
        const visible=Array.from({length:16},(_,i)=>i).filter(i=>![0,4,8].includes(i));
        const sha256=createHash("sha256").update(model).digest("hex");
        const source=bytes.toString().replace(/export const SABER_NEUTRAL_PROFILE = Object\.freeze\(\{[\s\S]*?\n\}\);/,
          "export const SABER_NEUTRAL_PROFILE = "+JSON.stringify({sha256,visible,hidden})+";");
        bytes=Buffer.from(source);
      }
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
  const folderFiles=(db,geometry=model)=>[["0x11111111.g1m",geometry],["0x22222222.grp",grpTable(RECORDS)],
    ["0x33333333.kidsobjdb",db]];
  const alternate=objdb(
    idok(MODEL,0xD40B3C8F,[[0x8AB68B3F,[G1M_ID]],[0x00BAE1C9,[FOLDER]],[0x3BBFD9A5,[GRP_ID]]]),
    idok(FOLDER,0x63026395,[[0xE21FF09F,[S0,S4]]]),
    idok(S0,0xA880E514,[[0x59207B00,[PART_BODY,PART_MASK_A]]]),
    idok(S4,0xA880E514,[[0x59207B00,[PART_BODY,PART_MASK_B]]])
  );
  const connect=async (db,geometry=model)=>{
    await evaluate(`(()=>{
      const transfer=new DataTransfer();
      for(const [name,base64] of ${JSON.stringify(folderFiles(db,geometry).map(([n,b])=>[n,b.toString("base64")]))}){
        const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));transfer.items.add(new File([bytes],name));
      }
      const input=document.querySelector("#folder-input");input.files=transfer.files;
      input.dispatchEvent(new Event("change"));return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 3 loose")'),"folder ready",4000).catch(async e=>{throw new Error(e.message+" "+await evaluate('document.querySelector("#folder-status").textContent'));});
  };
  const open=async()=>{
    const input=await send("Runtime.evaluate",{expression:'document.querySelector("#file-input")'});
    await send("DOM.setFileInputFiles",{files:[path.join(profile,"0x11111111.g1m")],objectId:input.result.objectId});
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="0x11111111.g1m"'),"model open");
  };
  const count=()=>evaluate('document.querySelector("#mesh-group-visible")?.textContent??""');
  const click=selector=>evaluate("document.querySelector("+JSON.stringify(selector)+").click()");
  const defaultReady=()=>waitFor(()=>evaluate('document.querySelector("#mesh-state-status")?.textContent.includes("Inferred base")'),"default ready");
  const sub=async source=>{
    await evaluate('[...document.querySelectorAll(".mesh-group-tree")].forEach(t=>t.open=true)');
    await waitFor(()=>evaluate('document.querySelectorAll(".mesh-submesh-row").length===16'),"submesh controls");
    return evaluate(`[...document.querySelectorAll(".mesh-submesh-row")].find(r=>r.querySelector("span").textContent.split(" ")[1]===String(${source})).querySelector("input").click()`);
  };
  await writeFile(path.join(profile,"0x11111111.g1m"),model);
  await connect(database);await open();await defaultReady();
  await t.test("a checked submesh becomes visible even when its group is hidden",async()=>{
    assert.match(await count(),/14 \/ 32 triangles/);
    await sub(4);
    assert.match(await count(),/16 \/ 32 triangles/);
    assert.match(await evaluate('document.querySelector("#mesh-state-custom").getAttribute("aria-pressed")'),/true/);
  });
  await t.test("remembered individual edits survive a reload",async()=>{
    await click("#mesh-state-all");await click("#mesh-group-remember");
    await sub(0);
    assert.match(await count(),/30 \/ 32 triangles/);
    // Wait for the IndexedDB transaction before reloading.
    await waitFor(()=>evaluate(`new Promise(resolve=>{const r=indexedDB.open("eigetsu-mesh-groups-v1");r.onsuccess=()=>{const tx=r.result.transaction("prefs");const q=tx.objectStore("prefs").getAll();q.onsuccess=()=>resolve(q.result.some(v=>v?.name==="Last selection"));};})`),"remembered mask");
    await send("Page.reload",{});
    await waitFor(()=>evaluate('performance.getEntriesByType("navigation")[0]?.type==="reload" && document.querySelector("#folder-input")!==null'),"reload");
    await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("saved index entries")'),"saved index loaded");
    await connect(database);await open();
    await waitFor(async()=>/30 \/ 32 triangles/.test(await count()),"restored individual mask");
  });
  await t.test("switching folders refreshes the inferred selection",async()=>{
    await click("#mesh-state-default");await defaultReady();
    await connect(alternate);
    await waitFor(async()=>/8 \/ 32 triangles/.test(await count()),"new folder default");
    assert.match(await evaluate('document.querySelector("#mesh-state-status").textContent'),/Inferred base/);
    const changed=Buffer.from(model);changed[100]^=1;
    await connect(alternate,changed);
    await waitFor(()=>evaluate('document.querySelector("#mesh-state-status").textContent.includes("differs")'),"different model refused");
    assert.match(await count(),/32 \/ 32 triangles/);
  });
  const sessionAsset=async name=>{
    await click("#files-tab");
    await evaluate(`[...document.querySelectorAll("#library-list .asset-row")].find(b=>b.querySelector(".asset-name").textContent===${JSON.stringify(name)}).click()`);
    await waitFor(()=>evaluate(`document.querySelector("#asset-title").textContent===${JSON.stringify(name)}`),"session asset selected");
  };
  await t.test("returning to an inactive model refreshes its inferred state",async()=>{
    await connect(database);await sessionAsset("0x11111111.g1m");await click("#mesh-state-default");await defaultReady();
    await sessionAsset("Procedural gate");
    await connect(alternate);await sessionAsset("0x11111111.g1m");
    await waitFor(async()=>/8 \/ 32 triangles/.test(await count()),"inactive default refreshed");
    assert.match(await evaluate('document.querySelector("#mesh-state-status").textContent'),/Inferred base/);
  });
  await t.test("returning to an inactive model preserves manual edits",async()=>{
    await click("#mesh-state-all");await sub(0);
    await sessionAsset("Procedural gate");
    await connect(database);await sessionAsset("0x11111111.g1m");
    await waitFor(async()=>/30 \/ 32 triangles/.test(await count()),"manual selection preserved");
    assert.equal(await evaluate('document.querySelector("#mesh-state-custom").getAttribute("aria-pressed")'),"true");
  });
  await t.test("an unmatched inactive model falls back to All",async()=>{
    await click("#mesh-state-default");await defaultReady();
    await sessionAsset("Procedural gate");
    const changed=Buffer.from(model);changed[100]^=1;
    await connect(alternate,changed);await sessionAsset("0x11111111.g1m");
    await waitFor(()=>evaluate('document.querySelector("#mesh-state-status").textContent.includes("differs")'),"inactive mismatch refused");
    assert.match(await count(),/32 \/ 32 triangles/);
  });
  // Hold exactly one digest after the folder is connected. Returning to the
  // already-open model invokes the folder verification, with no file picker.
  const holdVerification=()=>evaluate(`(()=>{
    const subtle=crypto.subtle,original=subtle.digest.bind(subtle);
    window.__digestGate={started:false,finished:false};
    subtle.digest=(...args)=>{
      if(window.__digestGate.started)return original(...args);
      window.__digestGate.started=true;
      return new Promise((resolve,reject)=>{
        window.__digestGate.release=()=>{
          subtle.digest=original;
          return original(...args).then(
            value=>{window.__digestGate.finished=true;resolve(value);},
            error=>{window.__digestGate.finished=true;reject(error);});
        };
      });
    };
  })()`);
  const releaseVerification=async()=>{
    await evaluate('window.__digestGate.release()');
    await waitFor(()=>evaluate('window.__digestGate.finished'),"digest finished");
    await new Promise(resolve=>setTimeout(resolve,100));
  };
  await t.test("interrupted verification resumes inference on return",async()=>{
    await connect(database);await sessionAsset("0x11111111.g1m");
    await click("#mesh-state-default");await defaultReady();
    assert.match(await count(),/14 \/ 32 triangles/);
    await sessionAsset("Procedural gate");await connect(alternate);
    await holdVerification();await sessionAsset("0x11111111.g1m");
    await waitFor(()=>evaluate('window.__digestGate.started'),"verification held");
    await sessionAsset("Procedural gate");await releaseVerification();
    await sessionAsset("0x11111111.g1m");
    await waitFor(async()=>/8 \/ 32 triangles/.test(await count()),"inference resumed");
    assert.match(await evaluate('document.querySelector("#mesh-state-status").textContent'),/Inferred base/);
  });
  await t.test("manual choice wins over a pending verification",async()=>{
    await click("#mesh-state-default");await defaultReady();
    await sessionAsset("Procedural gate");await connect(database);
    await holdVerification();await sessionAsset("0x11111111.g1m");
    await waitFor(()=>evaluate('window.__digestGate.started'),"verification held");
    await click("#mesh-state-all");await sub(0);await releaseVerification();
    assert.match(await count(),/30 \/ 32 triangles/);
    await sessionAsset("Procedural gate");await sessionAsset("0x11111111.g1m");
    assert.match(await count(),/30 \/ 32 triangles/);
    assert.equal(await evaluate('document.querySelector("#mesh-state-custom").getAttribute("aria-pressed")'),"true");
  });
  await t.test("a stale verification cannot overwrite a newer folder or edit",async()=>{
    await click("#mesh-state-default");await defaultReady();
    await sessionAsset("Procedural gate");await connect(database);
    await holdVerification();await sessionAsset("0x11111111.g1m");
    await waitFor(()=>evaluate('window.__digestGate.started'),"verification held");
    await sessionAsset("Procedural gate");await connect(alternate);
    await sessionAsset("0x11111111.g1m");
    await waitFor(async()=>/8 \/ 32 triangles/.test(await count()),"new folder resolved");
    await click("#mesh-state-all");await sub(0);
    await releaseVerification();
    assert.match(await count(),/30 \/ 32 triangles/);
    assert.equal(await evaluate('document.querySelector("#mesh-state-custom").getAttribute("aria-pressed")'),"true");
  });
  await t.test("approved local reference starts without a folder and preserves manual recovery",async()=>{
    syntheticProfile=true;
    const origin="http://127.0.0.1:"+server.address().port;
    await send("Storage.clearDataForOrigin",{origin,storageTypes:"all"});
    await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await send("Page.navigate",{url:origin+"/?case=approved"});
    await waitFor(async()=>{try{return await evaluate('!!document.querySelector("#file-input") && document.querySelector("#folder-tab")?.getAttribute("aria-pressed")==="true"');}catch{return false;}},"fresh viewer");
    await open();
    const ready=()=>waitFor(async()=>/26 \/ 32 triangles/.test(await count()),"approved reference applied");
    await ready();
    assert.match(await evaluate('document.querySelector("#mesh-state-status").textContent'),/MASTER-directed M4.*Inferred/);
    assert.equal(await evaluate('document.querySelector("#mesh-state-default").getAttribute("aria-pressed")'),"true");
    if(process.env.EIGETSU_SYNTHETIC_PRESET_SCREENSHOT){
      await click("#inspector-tab-model");
      await evaluate('document.querySelector("#mesh-state-status").scrollIntoView({block:"center"});true');
      const shot=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
      await writeFile(process.env.EIGETSU_SYNTHETIC_PRESET_SCREENSHOT,Buffer.from(shot.data,"base64"));
    }
    await click("#mesh-state-all");assert.match(await count(),/32 \/ 32 triangles/);
    await sub(0);assert.match(await count(),/30 \/ 32 triangles/);
    await click("#mesh-state-default");await ready();
    await click("#mesh-state-custom");assert.match(await count(),/30 \/ 32 triangles/);
    await click("#mesh-state-reset");await ready();
    await connect(alternate);await ready();
    assert.match(await evaluate('document.querySelector("#mesh-state-status").textContent'),/MASTER-directed M4/);
  });
  await t.test("a mismatched approved reference leaves all geometry visible",async()=>{
    syntheticProfile=2;
    const origin="http://127.0.0.1:"+server.address().port;
    await send("Storage.clearDataForOrigin",{origin,storageTypes:"all"});
    await send("Page.navigate",{url:origin+"/?case=mismatch"});
    await waitFor(async()=>{try{return await evaluate('!!document.querySelector("#file-input") && document.querySelector("#folder-tab")?.getAttribute("aria-pressed")==="true"');}catch{return false;}},"fresh viewer");
    await open();
    await waitFor(()=>evaluate('document.querySelector("#mesh-state-status")?.textContent.includes("identities")'),"mismatch explained");
    assert.match(await count(),/32 \/ 32 triangles/);
    assert.equal(await evaluate('document.querySelector("#mesh-state-all").getAttribute("aria-pressed")'),"true");
  });
});
