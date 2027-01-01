// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {movieIdentity,makeMovieLink,readMovieLink,sameMovieIdentity,checkMovieHandle} from "../src/movie-links.js";
import {createMovieLinkUI} from "../src/movie-link-ui.js";

// A synthetic MP4 header is sufficient for the identity checks.
const fixture=(payload=1, name="sample.mp4", lastModified=123)=>
  new File([Uint8Array.from([0,0,0,16,102,116,121,112,109,112,52,50,0,0,0,payload])],
    name,{lastModified,type:"video/mp4"});

test("bookmarks retain only approved metadata and detect changed files",async()=>{
  const identity=await movieIdentity(fixture());
  const link=makeMovieLink("local-cinematic-a-wish","My bookmark",identity);
  assert.equal(link.label,"My bookmark");
  assert.equal(link.handle,null);
  assert.equal("movie" in link,false);
  assert.equal(sameMovieIdentity(link,await movieIdentity(fixture())),true);
  for(const file of [fixture(2),fixture(1,"other.mp4"),fixture(1,"sample.mp4",124)])
    assert.equal(sameMovieIdentity(link,await movieIdentity(file)),false);
  assert.equal(readMovieLink({...link,fingerprint:"bad"}),null);
  await assert.rejects(movieIdentity(new File(["not a movie"],"sample.mp4")),/WebM or MP4/);
});

test("a different file handle is rejected even if its metadata matches",async()=>{
  const selected={kind:"file",name:"sample.mp4"};
  const handle={...selected,getFile:async()=>fixture(),isSameEntry:async other=>other===selected};
  const link=makeMovieLink("local-cinematic-a-wish","Bookmark",await movieIdentity(fixture()),handle);
  assert.equal(await checkMovieHandle(link,selected),true);
  assert.equal(await checkMovieHandle(link,{...selected}),false);
});

test("revoked permission and missing files remain linked and request explicit relinking",async()=>{
  const identity=await movieIdentity(fixture());
  for(const [permission,error,expected] of [
    ["denied",null,/access was not granted or was revoked/],
    ["granted",Object.assign(new Error("missing"),{name:"NotFoundError"}),/missing or its folder changed/]
  ]){
    const handle={kind:"file",name:identity.name,queryPermission:async()=>permission,
      getFile:async()=>{if(error)throw error;return fixture();}};
    const link=makeMovieLink("local-cinematic-a-wish","Bookmark",identity,handle);
    const elements=new Map(),root={querySelector(id){
      if(!elements.has(id))elements.set(id,{addEventListener(){},close(){},showModal(){}});
      return elements.get(id);
    }};
    let opened=false;
    const ui=createMovieLinkUI({root,store:{loadMovieLink:async()=>link},entry:{id:link.catalogId},
      changed(){},openMovie(){opened=true;},discardMovie(){}});
    await ui.ready;await ui.open();
    assert.equal(opened,false);
    assert.equal(ui.state().link.name,identity.name);
    assert.match(ui.state().message,expected);
  }
});

// One black 16x16 VP8 frame in a WebM container, generated locally with
// FFmpeg's color source and -an. No audio or external media is included.
const silentWebm="GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIG7TbuMU6uEElTDZ1OsggEI7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmlSrXsYMPQkBNgIRMYXZmV0GETGF2ZhZUrmvIrgEAAAAAAAA/14EBc8WIAAAAAAAAAAGcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4Q7msoA4JCwgRC6gRCagQJVsIRVuYEBElTDZ6xzc6ljwItjxYgAAAAAAAAAAWfImEWjh0VOQ09ERVJEh4tMYXZjIGxpYnZweB9DtnWo54EAo6OBAACAEAIAnQEqEAAQAABHCIWFiJmEiAICAAwNYAD+/6tQgA==";
const clip=(name="a.webm")=>new File([Buffer.from(silentWebm,"base64")],name,{lastModified:123,type:"video/webm"});
const deferred=()=>{
  let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
};
const handleFor=(file,folder="one")=>({kind:"file",name:file.name,folder,
  getFile:async()=>file,queryPermission:async()=>"granted",
  isSameEntry:async other=>other?.folder===folder&&other?.name===file.name});
function harness(store){
  const elements=new Map();
  const root={querySelector(id){
    if(!elements.has(id)){
      const listeners=new Map();
      // The stub models the DOM surface the module uses, including classList.
      elements.set(id,{disabled:false,open:false,value:"",textContent:"",
        classList:{add(){},remove(){},toggle(){},contains(){return false;}},
        addEventListener(type,fn){listeners.set(type,fn);},
        showModal(){this.open=true;},close(){this.open=false;},focus(){},click(){return this.fire("click");},
        fire(type,event={}){return listeners.get(type)?.({target:this,preventDefault(){},...event});}});
    }
    return elements.get(id);
  }};
  const el=id=>root.querySelector("#"+id),opened=[];
  const ui=createMovieLinkUI({root,store,entry:{id:"local-cinematic-a-wish",name:"A Wish"},
    changed(){},openMovie:(...args)=>opened.push(args),discardMovie(){}});
  return {ui,el,opened};
}
function memoryStore(initial=null){
  let record=initial;
  return {loadMovieLink:async()=>record,saveMovieLink:async(_id,value)=>{record=value;},
    clearMovieLink:async()=>{record=null;},get record(){return record;}};
}
async function withPicker(picker,fn){
  const previous=globalThis.window;
  globalThis.window={showOpenFilePicker:picker};
  try{return await fn();}finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
}

test("a new selection immediately invalidates the previous draft, even while the picker or file read is pending",async()=>{
  const store=memoryStore(),{ui,el}=harness(store);
  const a=handleFor(clip()),b=handleFor(clip("b.webm")),picker=deferred(),file=deferred();
  b.getFile=()=>file.promise;
  let calls=0;
  await withPicker(()=>++calls===1?Promise.resolve([a]):picker.promise,async()=>{
    await ui.ready;ui.dialog();await el("movie-link-choose").click();
    assert.equal(el("movie-link-save").disabled,false);
    const choosing=el("movie-link-choose").click();
    assert.equal(el("movie-link-save").disabled,true);
    await el("movie-link-form").fire("submit");
    assert.equal(store.record,null);
    picker.resolve([b]);await Promise.resolve();
    await el("movie-link-form").fire("submit");
    assert.equal(store.record,null);
    file.resolve(clip("b.webm"));await choosing;
    assert.match(el("movie-link-file").textContent,/b\.webm/);
    await el("movie-link-form").fire("submit");
    assert.equal(store.record.name,"b.webm");
  });
});

test("out-of-order selection, close, cancel and denied picker cannot restore a draft",async()=>{
  const store=memoryStore(),{ui,el}=harness(store),slow=deferred();
  let calls=0;
  await withPicker(()=>++calls===1?slow.promise:Promise.resolve([handleFor(clip("b.webm"))]),async()=>{
    await ui.ready;ui.dialog();
    const first=el("movie-link-choose").click();
    await el("movie-link-choose").click();
    slow.resolve([handleFor(clip())]);await first;
    assert.match(el("movie-link-file").textContent,/b\.webm/);
  });
  for(const end of ["close","cancel"]){
    const pending=deferred();
    await withPicker(()=>pending.promise,async()=>{
      const choosing=el("movie-link-choose").click();
      if(end==="close")await el("movie-link-close").click();
      else await el("movie-link-dialog").fire("cancel");
      ui.dialog();
      pending.resolve([handleFor(clip())]);await choosing;
      assert.equal(el("movie-link-save").disabled,true);
      await el("movie-link-form").fire("submit");assert.equal(store.record,null);
    });
  }
  await withPicker(async()=>{throw Object.assign(new Error("denied"),{name:"NotAllowedError"});},async()=>{
    await el("movie-link-choose").click();
    await el("movie-link-form").fire("submit");
    assert.equal(store.record,null);assert.equal(el("movie-link-save").disabled,true);
  });
});

test("fallback cancellation and a late change after closing cannot save an earlier file",async()=>{
  const store=memoryStore(),{ui,el}=harness(store);
  await withPicker(undefined,async()=>{
    await ui.ready;ui.dialog();await el("movie-link-choose").click();
    const input=el("movie-link-input");input.files=[clip()];await input.fire("change");
    assert.equal(el("movie-link-save").disabled,false);
    await el("movie-link-choose").click();await input.fire("cancel");
    input.files=[clip("b.webm")];await input.fire("change");
    await el("movie-link-form").fire("submit");assert.equal(store.record,null);
    await el("movie-link-choose").click();await el("movie-link-close").click();
    ui.dialog();await input.fire("change");
    assert.equal(el("movie-link-save").disabled,true);
  });
});

test("a cleared or relinked persisted bookmark cannot be opened from a stale tab",async()=>{
  const file=clip(),identity=await movieIdentity(file),handle=handleFor(file);
  const original=makeMovieLink("local-cinematic-a-wish","Bookmark",identity,handle);
  for(const replacement of [null,{...original,label:"New label"},
    {...original,handle:handleFor(file,"other")} ]){
    const store=memoryStore(original),{ui,opened}=harness(store);
    await ui.ready;
    if(replacement)await store.saveMovieLink(original.catalogId,replacement);
    else await store.clearMovieLink(original.catalogId);
    await ui.open();
    assert.equal(opened.length,0);
    assert.match(ui.state().message,/changed in another tab/);
    assert.equal(ui.state().link?.label??null,replacement?.label??null);
  }
});

test("recheck storage after reading the file and fail closed on storage errors",async()=>{
  const file=clip(),identity=await movieIdentity(file),handle=handleFor(file);
  const original=makeMovieLink("local-cinematic-a-wish","Bookmark",identity,handle);
  const store=memoryStore(original),{ui,opened}=harness(store),reading=deferred(),started=deferred();
  handle.getFile=()=>{started.resolve();return reading.promise;};
  await ui.ready;const opening=ui.open();await started.promise;
  await store.clearMovieLink(original.catalogId);reading.resolve(file);await opening;
  assert.equal(opened.length,0);assert.equal(ui.state().link,null);
  const broken=memoryStore(original),other=harness(broken);
  await other.ui.ready;broken.loadMovieLink=async()=>{throw new Error("Storage unavailable");};
  await other.ui.open();assert.equal(other.opened.length,0);
  assert.match(other.ui.state().message,/Storage unavailable/);
});

test("fallback reopen checks the bookmark after the user picks a file",async()=>{
  const file=clip(),identity=await movieIdentity(file);
  const original=makeMovieLink("local-cinematic-a-wish","Bookmark",identity);
  const store=memoryStore(original),{ui,el,opened}=harness(store);
  await ui.ready;await ui.open();
  await store.clearMovieLink(original.catalogId);
  const input=el("movie-link-reopen-input");input.files=[file];await input.fire("change");
  assert.equal(opened.length,0);assert.equal(ui.state().link,null);
});

test("a late fingerprint cannot replace a newer selection",async()=>{
  const store=memoryStore(),{ui,el}=harness(store),read=deferred(),started=deferred();
  const a=clip(),slow={name:a.name,size:a.size,lastModified:a.lastModified,
    slice(...args){return {async arrayBuffer(){started.resolve();await read.promise;return a.slice(...args).arrayBuffer();}};}};
  let count=0;
  await withPicker(async()=>[handleFor(++count===1?slow:clip("b.webm"))],async()=>{
    await ui.ready;ui.dialog();
    const first=el("movie-link-choose").click();await started.promise;
    await el("movie-link-choose").click();
    read.resolve();await first;
    assert.match(el("movie-link-file").textContent,/b\.webm/);
    await el("movie-link-form").fire("submit");assert.equal(store.record.name,"b.webm");
  });
});

test("a file changed between selection and save requires a new selection",async()=>{
  const store=memoryStore(),{ui,el}=harness(store),handle=handleFor(clip());
  await withPicker(async()=>[handle],async()=>{
    await ui.ready;ui.dialog();await el("movie-link-choose").click();
    handle.getFile=async()=>clip("changed.webm");
    await el("movie-link-form").fire("submit");
    assert.equal(store.record,null);assert.equal(el("movie-link-save").disabled,true);
    assert.match(el("movie-link-file").textContent,/changed or is unavailable/);
  });
});

test("canceling a save already writing to storage leaves the dialog open until completion",async()=>{
  const store=memoryStore(),{ui,el}=harness(store),writing=deferred(),started=deferred();
  const save=store.saveMovieLink;
  store.saveMovieLink=async(...args)=>{started.resolve();await writing.promise;await save(...args);};
  await withPicker(async()=>[handleFor(clip())],async()=>{
    await ui.ready;ui.dialog();await el("movie-link-choose").click();
    const submitting=el("movie-link-form").fire("submit");await started.promise;
    let prevented=false;
    el("movie-link-dialog").fire("cancel",{preventDefault(){prevented=true;}});
    el("movie-link-close").click();assert.equal(prevented,true);
    assert.equal(el("movie-link-dialog").open,true);
    writing.resolve();await submitting;
    assert.equal(el("movie-link-dialog").open,false);assert.equal(store.record.name,"a.webm");
  });
});

test("a cloned handle for the same entry opens, and a clear during fingerprinting prevents playback",async()=>{
  const file=clip(),identity=await movieIdentity(file);
  const original=makeMovieLink("local-cinematic-a-wish","Bookmark",identity,handleFor(file));
  const store=memoryStore(original);
  store.loadMovieLink=async()=>({...original,handle:handleFor(file)});
  const first=harness(store);await first.ui.ready;await first.ui.open();
  assert.equal(first.opened.length,1);

  const read=deferred(),started=deferred();
  const slow={name:file.name,size:file.size,lastModified:file.lastModified,
    slice(...args){return {async arrayBuffer(){started.resolve();await read.promise;return file.slice(...args).arrayBuffer();}};}};
  const changing=makeMovieLink(original.catalogId,original.label,identity,handleFor(slow));
  const secondStore=memoryStore(changing),second=harness(secondStore);
  await second.ui.ready;const opening=second.ui.open();await started.promise;
  await secondStore.clearMovieLink(original.catalogId);read.resolve();await opening;
  assert.equal(second.opened.length,0);assert.equal(second.ui.state().link,null);
});
