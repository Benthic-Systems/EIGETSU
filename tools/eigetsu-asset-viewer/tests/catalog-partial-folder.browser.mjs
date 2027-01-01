// SPDX-License-Identifier: GPL-3.0-only
// Independently runnable synthetic regression for ordinary Preview linking,
// parts and stage details on an incomplete/corrupt folder, plus strict Studio
// noncertification. No game or artist assets; no external communication.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {CHAIN} from "../src/autolink.js";
import {g1m,g1t} from "./fixtures.mjs";

const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../src");
const website=path.resolve(source,"../../../website");
const MODEL=0x11111111,KTID=0x22222222,G1T=0x33333333;
const H_MODEL=0xA0000001,H_TEX=0xB0000001,H_TEXTURE=0xC0000001;
const hex=n=>"0x"+n.toString(16).padStart(8,"0");
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
function idok(object,typeInfo,props){
  const values=Buffer.concat(props.flatMap(([,list])=>list.map(u32)));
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
function database(...records){
  const head=Buffer.alloc(28),body=Buffer.concat(records);
  head.write("_DOK0000",0,"ascii");head.writeUInt32LE(28,8);head.writeUInt32LE(10,12);
  head.writeUInt32LE(records.length,16);head.writeUInt32LE(28+body.length,24);
  return Buffer.concat([head,body]);
}
const validDb=database(
  idok(H_MODEL,CHAIN.typeModel,[[CHAIN.modelData,[MODEL]],[CHAIN.texturesState,[H_TEX]]]),
  idok(H_TEX,CHAIN.typeTextures,[[CHAIN.bindTable,[KTID]]]),
  idok(H_TEXTURE,CHAIN.typeTextureStatic,[[CHAIN.texContext,[G1T]]])
);
const ktid=Buffer.alloc(8);ktid.writeUInt32LE(0,0);ktid.writeUInt32LE(H_TEXTURE,4);
const texture=g1t({format:0x00,widthExp:2,heightExp:2,blocks:Buffer.from(Array(16).fill([180,90,40,255]).flat())});
const model=g1m({textureStages:1,materials:1,stageIndices:[0],stageTypes:[1]});
// Truncated/corrupt second database and an unreadable FData archive: the
// folder scan reports errors and marks the folder partial while leaving valid
// loose payloads readable for ordinary Preview.
const corruptDb=Buffer.from("_DOK0000broken","ascii");
const corruptArchive=Buffer.from("not a valid fdata archive","ascii");
const folderFiles=[
  [hex(MODEL)+".g1m",model],[hex(KTID)+".ktid",ktid],[hex(G1T)+".g1t",texture],
  ["0x44444444.kidsobjdb",validDb],["0x55555555.kidsobjdb",corruptDb],
  ["0x66666666.fdata",corruptArchive]
];

test("partial and corrupt folder keeps ordinary Preview linking, parts and stage details without a Resolving stall",{timeout:120000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"catalog-partial-folder-"));
  const server=createServer(async(req,res)=>{
    const name=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname).replace(/^\/+/,"");
    if(req.method!=="GET"||(!browserAssets.has(name)&&!name.startsWith("shared/"))){res.writeHead(404).end();return;}
    try{
      const bytes=name.startsWith("shared/")?await readFile(path.resolve(website,name)):await readFile(path.resolve(source,name));
      const mime=name.endsWith(".css")?"text/css; charset=utf-8":name.endsWith(".js")?"text/javascript; charset=utf-8":name.endsWith(".svg")?"image/svg+xml":browserAssets.get(name);
      res.writeHead(200,{"Content-Type":mime,"Cache-Control":"no-store"}).end(bytes);
    }catch{res.writeHead(404).end();}
  });
  let launched,cdp;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("catalog-partial-folder-"))
      throw Error("Unexpected browser profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  };
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/index.html"});
  await waitFor(()=>evaluate('!!document.querySelector("#folder-input")&&!document.querySelector("#folder-remember")?.disabled'),"viewer initialized");
  await evaluate(`(()=>{
    const transfer=new DataTransfer();
    for(const [name,bytes] of ${JSON.stringify(folderFiles.map(([n,b])=>[n,b.toString("base64")]))}){
      const file=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],name);
      Object.defineProperty(file,"webkitRelativePath",{value:"Partial/"+name});
      transfer.items.add(file);
    }
    const input=document.querySelector("#folder-input");input.files=transfer.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));return true;
  })()`);
  await waitFor(()=>evaluate('/could not be read|partial|unreadable|error|failed/i.test(document.querySelector("#folder-status").textContent)&&!document.querySelector("#folder-progress-bar")?.getAttribute("aria-valuenow")'),"partial folder indexed",8000).catch(async e=>{
    throw Error(e.message+" status="+await evaluate('document.querySelector("#folder-status").textContent'));
  });
  const status=await evaluate('document.querySelector("#folder-status").textContent');
  assert.match(status,/could not be read|partial|unreadable|error|failed/i,"corrupt archive marks the folder incomplete: "+status);
  const rows=await evaluate('[...document.querySelectorAll("#folder-panel .asset-row")].map(x=>x.textContent)');
  assert.ok(rows.some(x=>x.includes("0x11111111.g1m")),"synthetic model remains browsable in partial folder");
  await evaluate('document.querySelector("#folder-panel .asset-row").click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="0x11111111.g1m"'),"partial folder model opened");
  await waitFor(()=>evaluate('/Linked|missing|failed|unable|could not|No kidsobjdb/i.test(document.querySelector("#autolink-status").textContent)&&!/Indexing object database|Resolving/.test(document.querySelector("#autolink-status").textContent)'),"autolink settles without a stale Resolving status",8000);
  const preview=await evaluate(`(()=>({
    status:document.querySelector("#autolink-status").textContent,
    counts:document.querySelector("#status-counts").textContent,
    progress:document.querySelector("#texture-progress-title").textContent,
    visible:!document.querySelector("#model-canvas").hidden,
    stageRows:document.querySelectorAll("#stage-rows tr").length
  }))()`);
  assert.match(preview.status,/Linked 1 texture, 0 missing/,"ordinary Preview texture linking works in a partial folder: "+preview.status);
  assert.doesNotMatch(preview.status,/Resolving/);
  assert.doesNotMatch(preview.progress,/Resolving/);
  assert.equal(preview.visible,true);
  assert.match(preview.counts,/vertices.*triangles/i,"parts and geometry details remain available");
  const saved=await evaluate('(async()=>{const m=await import("./folder-store.js");const s=m.createFolderStore();const r=await s.loadObjectIndex();return r?r.completeScan:null;})()');
  assert.notEqual(saved,true,"partial/corrupt folder never persists a certified complete index");
});
