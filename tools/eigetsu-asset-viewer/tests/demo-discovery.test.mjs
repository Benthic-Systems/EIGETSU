// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const html=await readFile(new URL("../src/index.html",import.meta.url),"utf8");
const app=await readFile(new URL("../src/app.js",import.meta.url),"utf8");

test("opening folder panel offers a described sample action",()=>{
  const panel=html.match(/<section id="folder-panel"[\s\S]*?<\/section>/)?.[0];
  assert.ok(panel,"Opening folder panel is present");
  assert.match(panel,/<button id="try-sample"[^>]*type="button"[^>]*aria-describedby="sample-note"[^>]*>Try sample model<\/button>/);
  assert.match(panel,/<p id="sample-note"[^>]*>[^<]*without opening files or granting folder access/);
});

test("sample action resets the preview and focuses its title without a picker",()=>{
  // Run the actual event registration with a minimal DOM stub.
  const start=app.indexOf("function openSampleModel(){");
  const end=app.indexOf('$("files-tab").addEventListener("click",',start);
  assert.ok(start>=0&&end>start,"Sample event registration exists");
  const handlers=new Map();let focused=false;
  const calls=[];
  const context={
    library:[{id:"demo-model"},{id:"demo-texture"}],
    current:"demo-texture",textureIndex:4,surface:"other",surfaceIndex:2,
    $(id){
      if(id==="try-sample"||id==="viewer-start-sample")return {addEventListener:(event,fn)=>{
        assert.equal(event,"click");handlers.set(id,fn);
      }};
      if(id==="asset-title")return {focus:()=>{focused=true;}};
      throw Error("Unexpected DOM access: "+id);
    },
    closeCompare:options=>{assert.equal(options.focus,false);return false;},
    revealCurrent:()=>calls.push("reveal"),
    setLibraryTab:tab=>calls.push(tab)
  };
  runInNewContext(app.slice(start,end),context);
  assert.equal(typeof handlers.get("try-sample"),"function");
  assert.equal(typeof handlers.get("viewer-start-sample"),"function");
  handlers.get("viewer-start-sample")();
  assert.equal(context.current,"demo-model");
  assert.equal(context.textureIndex,0);
  assert.equal(context.surface,"");
  assert.equal(context.surfaceIndex,-1);
  assert.deepEqual(calls,["reveal","files"]);
  assert.equal(focused,true);
});
