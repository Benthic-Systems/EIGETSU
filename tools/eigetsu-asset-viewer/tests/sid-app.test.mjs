// SPDX-License-Identifier: GPL-3.0-only
// Runs the SID preview function from app.js in a minimal DOM so the panel
// wiring (element ids, headers, evidence labels and listing rows) is checked
// without a browser. Synthetic tables only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseSID,sidSummary,sidEvidenceLines} from "../src/sid.js";
import {isPreviewableExtension} from "../src/file-types.js";

const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
const folderStore=readFileSync(new URL("../src/folder-store.js",import.meta.url),"utf8");
const libraryQuery=readFileSync(new URL("../src/library-query.js",import.meta.url),"utf8");
const start=app.indexOf("// SID (.133d2c3b) is a shader bind table"),end=app.indexOf("// SWG records are packed");
assert.ok(start>=0&&end>start,"the SID preview block is present in app.js");

// Synthetic SID payloads. No game data is embedded.
function table(strideWords,records){
  const bytes=Buffer.alloc(12+records.length*strideWords*4);
  bytes.writeUInt32LE(0,0);bytes.writeUInt32LE(strideWords,4);bytes.writeUInt32LE(records.length,8);
  records.forEach((words,i)=>words.forEach((value,w)=>bytes.writeUInt32LE(value>>>0,12+(i*strideWords+w)*4)));
  return bytes;
}

function element(){
  return {hidden:false,checked:true,value:"",children:[],textContent:"",colSpan:0,
    classList:{remove(){},toggle(){}},
    replaceChildren(...x){this.children=x;},append(...x){this.children.push(...x);},
    addEventListener(){},setAttribute(){},remove(){}};
}
function harness(){
  const elements=new Map(),calls={details:[],metrics:[]};
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const node=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text===undefined?"":String(text);n.className=cls;return n;};
  const pagedList=(host,total,colspan,label,append,empty)=>{
    host.replaceChildren();
    if(!total){const row=node("tr"),cell=node("td",empty,"bind-more");cell.colSpan=colspan;row.append(cell);host.append(row);return;}
    for(let i=0;i<total;i++)append(i);
  };
  const context={$,node,document:{createTextNode:t=>({text:String(t)}),createElement:tag=>node(tag)},
    details(rows){calls.details.push(rows);},metrics(rows){calls.metrics.push(rows);},
    fmt:String,size:n=>String(n)+" B",pagedList,sidSummary,sidEvidenceLines};
  const ui=runInNewContext(app.slice(start,end)+";({showSID})",context);
  return {ui,$,calls};
}

test("SID preview only uses element ids that exist in index.html",()=>{
  const ids=new Set([...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]));
  const used=[...app.slice(start,end).matchAll(/\$\("([^"]+)"\)/g)].map(m=>m[1]);
  assert.ok(used.length>0);
  for(const id of used)assert.ok(ids.has(id),"missing element #"+id);
});

test("showSID lists a stride-2 table with the evidence labels of its two columns",()=>{
  const {ui,$,calls}=harness();
  const bytes=table(2,[[0xd933a0c9,0x2c029b1b],[0x00201e6c,0x26f0b2ce]]);
  ui.showSID({id:"s-1",name:"a.133d2c3b",size:bytes.length,data:parseSID(bytes)});
  assert.equal($("sid-wrap").hidden,false);
  assert.equal($("model-canvas").hidden,true);
  assert.match($("view-badge").children.at(-1).text,/SID LISTING/);
  assert.match($("sid-summary").textContent,/^2 records .*2-word stride \(8-byte records\)/);
  const head=$("sid-head").children[0];
  assert.deepEqual(head.children.map(cell=>cell.textContent),["#","Shader ID","Object ID"]);
  const lines=$("sid-columns").children.map(p=>p.textContent);
  assert.equal(lines.length,3);
  assert.match(lines[0],/Header .*Verified/);
  assert.match(lines[1],/col0 Shader ID - Strongly supported/);
  assert.match(lines[2],/col1 Object ID - Strongly supported/);
  assert.equal($("sid-rows").children.length,2);
  assert.deepEqual($("sid-rows").children[0].children.map(cell=>cell.textContent),["0","0xd933a0c9","0x2c029b1b"]);
  const stride=calls.details.at(-1).find(row=>row[0]==="Stride");
  assert.equal(stride[0],"Stride");
  assert.equal(stride[1],"2 words (8 bytes per record)");
  assert.ok(calls.metrics.at(-1).some(row=>row[0]==="Distinct shader IDs"&&row[1]==="2"));
});

test("showSID adds Unknown columns for a stride-4 table",()=>{
  const {ui,$}=harness();
  const bytes=table(4,[[1,2,3,4],[5,6,3,4]]);
  ui.showSID({id:"s-2",name:"b.133d2c3b",size:bytes.length,data:parseSID(bytes)});
  const head=$("sid-head").children[0];
  assert.deepEqual(head.children.map(cell=>cell.textContent),["#","Shader ID","Object ID","Word 2","Word 3"]);
  const lines=$("sid-columns").children.map(p=>p.textContent);
  assert.equal(lines.length,5);
  assert.match(lines[3],/col2 Word 2 - Unknown/);
  assert.match(lines[4],/col3 Word 3 - Unknown/);
  assert.equal($("sid-rows").children.length,2);
  assert.deepEqual($("sid-rows").children[1].children.map(cell=>cell.textContent),["1","0x00000005","0x00000006","0x00000003","0x00000004"]);
});

test("showSID renders the empty message for a zero-record table",()=>{
  const {ui,$}=harness();
  ui.showSID({id:"s-3",name:"c.133d2c3b",size:12,data:parseSID(table(2,[]))});
  assert.equal($("sid-rows").children.length,1);
  assert.equal($("sid-rows").children[0].children[0].textContent,"This bind table has no records.");
});

test(".133d2c3b is wired into the open, drop and folder lists",()=>{
  assert.match(html,/<input id="file-input"[^>]*accept="[^"]*\.133d2c3b[^"]*"/);
  assert.match(html,/<option value="sid">/);
  assert.match(html,/\.133d2c3b, \.swg/,"drop overlay text lists the extension");
  assert.match(app,/ext==="133d2c3b"\?parseSID\(bytes\)/,"open path parses SID");
  assert.match(app,/ext==="133d2c3b"\?estimateSIDBytes\(data\)/,"open path estimates SID cost");
  assert.match(app,/else if\(item\.kind==="sid"\)showSID\(item\);/,"preview dispatch");
  assert.ok(isPreviewableExtension("133d2c3b"),"SID can be opened");
  assert.match(app,/if\(!isPreviewableExtension\(ext\)\)/,"open path uses the shared registry");
  assert.equal((app.match(/"grp","133d2c3b"/g)??[]).length,2,"folder kind list and hash list");
  assert.equal((app.match(/grp\|133d2c3b/g)??[]).length,3,"folder traversal regexes and the loose file id mapping");
  assert.match(folderStore,/"grp", "133d2c3b", "swg"/);
  assert.match(folderStore,/grp\|133d2c3b\|swg/);
  assert.match(libraryQuery,/case "133d2c3b": return "sid";/);
});
