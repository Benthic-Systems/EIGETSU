// SPDX-License-Identifier: GPL-3.0-only
// Real viewer controls with synthetic metadata and a controllable in-memory store.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {browserAssets} from "../tools/modules.mjs";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";

function installStore(){
  const record=(name,ext)=>({identity:"folder:"+name,kind:"folder",name,ext,
    folderName:"Absent",path:"Absent/"+name});
  const data={favorites:[record("Alpha.g1m","g1m"),record("Beta.g1t","g1t")],
    recent:[{identity:"demo:alpha",kind:"demo",name:"Alpha.g1m",ext:"g1m",folderName:null},
      {identity:"demo:beta",kind:"demo",name:"Beta.g1t",ext:"g1t",folderName:null}]};
  const next={},pending={};
  function read(kind){
    const snapshot=data[kind].map(x=>({...x}));
    if(next[kind]){
      delete next[kind];
      return new Promise((resolve,reject)=>{pending[kind]={resolve:()=>resolve(snapshot),reject:()=>reject(Error("synthetic read failure"))};});
    }
    if(next["fail"+kind]){delete next["fail"+kind];return Promise.reject(Error("synthetic read failure"));}
    return Promise.resolve(snapshot);
  }
  window.__storeControl={data,next,pending};
  window.__testStore={
    loadFavorites:()=>read("favorites"),loadRecent:()=>read("recent"),
    async saveFavorite(rec){data.favorites.push(rec);},
    async removeFavorite(id){
      if(next.failremove){delete next.failremove;throw Error("synthetic write failure");}
      if(next.remove){delete next.remove;await new Promise(resolve=>{pending.remove={resolve};});}
      data.favorites=data.favorites.filter(x=>x.identity!==id);
    },
    async recordRecent(){},async clearRecent(){data.recent=[];}
  };
}

test("saved lists and catalog actions in the viewer", {timeout:180000}, async t=>{
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"saved-catalog-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{
      let bytes;
      if(name.startsWith("fonts/")||name.startsWith("shared/")){
        try{bytes=await readFile(new URL("../"+name,import.meta.url));}
        catch(error){if(error.code!=="ENOENT")throw error;bytes=await readFile(new URL("../../../website/"+name,import.meta.url));}
      }else bytes=await readFile(new URL("../src/"+name,import.meta.url));
      if(name==="favorites-recent.js"){
        const source=bytes.toString().replace("export function createFavoritesRecentStore(","function createRealFavoritesRecentStore(");
        bytes=source+"\nexport function createFavoritesRecentStore(){return globalThis.__testStore;}\n";
      }
      res.writeHead(200,{"Content-Type":browserAssets.get(name),"Cache-Control":"no-store"}).end(bytes);
    }catch{res.writeHead(500).end();}
  });
  let launched,cdp;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("saved-catalog-"))throw Error("Unexpected profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);
  cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  };
  const wait=(expression,label)=>waitFor(()=>evaluate(expression),label,15000);
  const click=async selector=>{
    const box=await evaluate("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");if(!e||e.disabled||e.hidden)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};})()");
    assert.ok(box?.w&&box.h,"visible "+selector);
    await send("Input.dispatchMouseEvent",{type:"mousePressed",x:box.x,y:box.y,button:"left",clickCount:1});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:box.x,y:box.y,button:"left",clickCount:1});
  };
  const search=async value=>evaluate("(()=>{const e=document.querySelector('#search');e.focus();e.value="+JSON.stringify(value)+";e.dispatchEvent(new Event('input',{bubbles:true}));})()");
  const rows=()=>evaluate("[...document.querySelectorAll('#library-list .asset-name')].map(e=>e.textContent)");
  const count=()=>evaluate("document.querySelector('#library-count').textContent");
  const key=async(key,code)=>{await send("Input.dispatchKeyEvent",{type:"keyDown",key,code:key,windowsVirtualKeyCode:code,text:"\r"});await send("Input.dispatchKeyEvent",{type:"keyUp",key,code:key,windowsVirtualKeyCode:code});};
  await send("Page.enable");await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send("Page.addScriptToEvaluateOnNewDocument",{source:"("+installStore.toString()+")()"});
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
  try{await wait("!!document.querySelector('#folder-remember')&&!document.querySelector('#folder-remember').disabled","viewer ready");}
  catch(error){throw Error(error.message+" "+JSON.stringify(await evaluate("import('./app.js').then(()=>document.title,e=>String(e.stack))")));}

  // Rail tabs are hidden in browse workspaces; return to preview first.
  await click("#preview-shortcut");
  await click("#favorites-tab");
  await wait("document.querySelectorAll('#library-list .fav-toggle').length===2","unavailable favorites");
  assert.deepEqual(await rows(),["Alpha.g1m","Beta.g1t"]);
  assert.equal(await count(),"2");
  assert.equal(await evaluate("document.querySelectorAll('#library-list .asset-row:disabled').length"),2);
  await search("  ＡＬＰＨＡ  ");
  await wait("document.querySelectorAll('#library-list .asset-name').length===1","normalized favorite search");
  assert.deepEqual(await rows(),["Alpha.g1m"]);assert.equal(await count(),"1");
  await search("texture");
  await wait("document.querySelector('#library-list .asset-name')?.textContent==='Beta.g1t'","favorite type search");
  await search("missing");
  await wait("document.querySelector('#library-list .px-empty-message')?.textContent==='No matching favorites.'","no matching favorites");
  assert.equal(await evaluate("document.querySelector('#library-list .empty-list button').textContent"),"Clear search and filters");
  assert.equal(await count(),"0");
  await search("");
  await wait("document.querySelectorAll('#library-list .fav-toggle').length===2","favorites restored");
  await evaluate("window.__storeControl.next.favorites=true");
  await search("alpha");
  await wait("!!window.__storeControl.pending.favorites","held favorite read");
  await search("beta");
  await wait("document.querySelector('#library-list .asset-name')?.textContent==='Beta.g1t'","new favorite result");
  await evaluate("window.__storeControl.pending.favorites.reject()");
  assert.deepEqual(await rows(),["Beta.g1t"]);assert.equal(await count(),"1");
  await search("");
  await wait("document.querySelectorAll('#library-list .fav-toggle').length===2","favorites restored again");
  await evaluate("window.__storeControl.next.failremove=true;document.querySelector('#library-list .fav-toggle').click()");
  await wait("document.querySelector('#notice').textContent.includes('synthetic write failure')","favorite write failure");
  assert.equal(await count(),"2");
  // Keyboard activation restores focus to the remaining toggle.
  await evaluate("document.querySelector('#library-list .fav-toggle').focus()");
  await key("Enter",13);
  await wait("document.querySelectorAll('#library-list .fav-toggle').length===1","favorite removed");
  assert.equal(await count(),"1");
  assert.equal(await evaluate("document.activeElement?.dataset.favorite"),"folder:Beta.g1t");
  // A delayed write must not take focus back from the search field.
  await evaluate("window.__storeControl.next.remove=true;document.querySelector('#library-list .fav-toggle').focus()");
  await key("Enter",13);
  await wait("!!window.__storeControl.pending.remove","delayed removal");
  await search("beta");
  await evaluate("window.__storeControl.pending.remove.resolve()");
  await wait("document.querySelector('#library-list .px-empty-message')?.textContent==='No favorites yet.'","last favorite removed");
  assert.equal(await evaluate("document.activeElement.id"),"search");
  assert.equal(await count(),"0");

  await click("#recent-tab");
  await wait("document.querySelectorAll('#library-list .asset-name').length===2","recent rows");
  await search("G1T");
  await wait("document.querySelector('#library-list .asset-name')?.textContent==='Beta.g1t'","recent type");
  assert.equal(await count(),"1");
  await search("missing");
  await wait("document.querySelector('#library-list .px-empty-message')?.textContent==='No matching recent items.'","recent no matches");
  // Older rejection after a newer successful response must leave it visible.
  await evaluate("window.__storeControl.next.recent=true");
  await search("alpha");
  await wait("!!window.__storeControl.pending.recent","held recent read");
  await search("beta");
  await wait("document.querySelector('#library-list .asset-name')?.textContent==='Beta.g1t'","new recent result");
  await evaluate("window.__storeControl.pending.recent.reject()");
  assert.deepEqual(await rows(),["Beta.g1t"]);assert.equal(await count(),"1");
  await evaluate("window.__storeControl.next.failrecent=true");
  await search("");
  await wait("document.querySelector('#library-list .px-empty-message')?.textContent==='Could not load recent items.'","recent storage failure");
  assert.equal(await count(),"0");
  await evaluate("window.__storeControl.data.recent=[]");
  await search("");
  await wait("document.querySelector('#library-list .px-empty-message')?.textContent==='No recent items.'","empty recent");
  await evaluate("window.__storeControl.next.failfavorites=true");
  await click("#favorites-tab");
  await wait("document.querySelector('#library-list .px-empty-message')?.textContent==='Could not load favorites.'","favorites storage failure");
  assert.equal(await count(),"0");

  // Only JSON metadata is loaded. No sound-bank bytes or audio are supplied.
  const metadata=["ktsr","srsa","sgcbin","file","unknown"].map((ext,i)=>JSON.stringify({
    source:"synthetic.fdata",offset:i*16,file_id:String(i+1).padStart(8,"0"),
    type_id:"00000000",bytes:16,sha256:String(i+1).repeat(64),output:"synthetic."+ext
  })).join("\n");
  await evaluate("(()=>{const dt=new DataTransfer();dt.items.add(new File(["+JSON.stringify(metadata)+"],'entries.jsonl'));const e=document.querySelector('#catalog-input');e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait("document.querySelectorAll('#library-list .asset-row').length===5","synthetic inventory loaded");
  for(const ext of ["ktsr","srsa","sgcbin","file","unknown"]){
    await evaluate("(()=>{const e=[...document.querySelectorAll('#library-list .asset-row')].find(x=>x.textContent.includes("+JSON.stringify("."+ext)+"));if(!e)throw Error('missing row');e.click();})()");
    const state=await evaluate("({open:!document.querySelector('#asset-open').hidden,find:!document.querySelector('#asset-folder').hidden,note:!document.querySelector('#asset-preview-note').hidden})");
    assert.deepEqual(state,ext==="unknown"?{open:false,find:false,note:true}:{open:true,find:true,note:false},ext);
  }
  await evaluate("(()=>{window.__pickerClicks=0;const original=HTMLElement.prototype.click;HTMLElement.prototype.click=function(){if(this.id==='file-input'){window.__pickerClicks++;return;}return original.call(this);};const row=[...document.querySelectorAll('#library-list .asset-row')].find(x=>x.textContent.includes('.ktsr'));row.click();})()");
  await click("#asset-open");
  assert.equal(await evaluate("window.__pickerClicks"),1);
  await click("#asset-folder");
  await wait("document.querySelector('#folder-tab').getAttribute('aria-pressed')==='true'","find navigates to folder");
});
