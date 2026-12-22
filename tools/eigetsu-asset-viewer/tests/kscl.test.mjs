// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {parseKSCL,estimateKSCLBytes} from "../src/kscl.js";
import {anchorGrid,layoutKSCL} from "../src/kscl-layout.js";

// Entirely synthetic KSCL bytes built from the verified layout. No game data.
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n>>>0);return b;};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
const ONE=0x3f800000; // f32 1.0
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b.readUInt32LE();};

// A component is opaque to the parser: it only ends with the entry self-index.
function componentWords(k,count){
  const words=new Array(count).fill(0);
  words[0]=7;
  if(count>=4)words[3]=ONE;
  words[count-1]=(k<<16)|k;
  return words;
}

function nameTable(names,{count=null,blockSize=null,offsets=null,reserved=null,terminator=[5,0]}={}){
  const encoded=names.map(name=>Buffer.from(name,"ascii"));
  const realOffsets=[];let cumulative=0;
  for(let i=1;i<names.length;i++){cumulative+=4+encoded[i-1].length;realOffsets.push(cumulative);}
  const body=cat(encoded.map(bytes=>cat(u32(bytes.length),bytes)));
  const realBlockSize=8+4*Math.max(0,names.length-1)+body.length+8;
  return cat(u32(count??names.length),u32(blockSize??realBlockSize),u32(reserved??0),
    ...(offsets??realOffsets).slice(0,Math.max(0,names.length-1)).map(u32),body,u32(terminator[0]),u32(terminator[1]));
}

function record(type,count,a,b,body,{short=0}={}){
  const actual=short?body.subarray(0,body.length-short):body;
  return cat(u32(0x1c+a+b),u32(a),u32(b),u16(type),u16(count),u32(0x1c),
    u32(type===0?0xffffffff:0x1c+a),u32(0),actual);
}

// Builds a whole LCSK file. Default records mirror the corpus order
// (type 0, type 1, two type 2, then the type 8 node table).
function ksclFile({version="1600",names=["NUL_root"],childCounts=[0],componentCounts=[],
  sizes=null,offsets=null,rotations=null,scales=null,anchors=null,trailing=0,records=[0,1,2,2,8],
  lastOvershoot=false,lastEntryShort=0,nameOptions={}}={}){
  assert.equal(names.length,childCounts.length,"fixture names and child counts must pair");
  // Explicit parent pointers as the corpus stores them: preorder tree parent, 0xffff for the root.
  const parentOf=new Array(childCounts.length).fill(0xffff),stack=[];
  childCounts.forEach((children,k)=>{
    while(stack.length&&stack[stack.length-1].remaining===0)stack.pop();
    if(stack.length)parentOf[k]=stack[stack.length-1].index;
    stack.push({index:k,remaining:children});
  });
  const entryWords=[];
  childCounts.forEach((children,k)=>{
    const words=new Array(22).fill(0);
    words[0]=1;
    words[7]=words[8]=words[9]=ONE;
    words[1]=f32(offsets?.[k]?.[0]??0);words[2]=f32(offsets?.[k]?.[1]??0);
    if(rotations?.[k]){words[6]=f32(rotations[k][0]);words[7]=f32(rotations[k][1]);}
    if(scales?.[k]){words[8]=f32(scales[k][0]);words[9]=f32(scales[k][1]);}
    const [width,height]=sizes?.[k]??(k===0?[1920,1080]:[50,50]);
    words[10]=(width&0xffff)|((height&0xffff)<<16);
    words[11]=(parentOf[k]<<16)|(anchors?.[k]??0x1111);
    words[12]=(children<<16)|0;
    const components=componentCounts[k]??0;
    words[13]=0xffff0000|components;
    words[15]=1;words[16]=0x00554400;words[17]=ONE;words[18]=7;
    words[21]=components===0?((k+1)<<16)|(k+1):0;
    entryWords.push(...words);
    for(let c=0;c<components;c++)entryWords.push(...componentWords(k+1,14));
  });
  if(lastEntryShort)entryWords.length-=lastEntryShort;
  const sectionA=cat(entryWords.map(u32));
  const sectionB=cat(nameTable(names,nameOptions),Buffer.alloc(trailing));
  const parts=[];let nodeRecordOffset=null,sectionAOffset=null,sectionBOffset=null;
  for(let i=0;i<records.length;i++){
    const type=records[i],last=i===records.length-1,short=last&&lastOvershoot?4:0;
    const offset=0x50+cat(parts).length;
    let bytes;
    if(type===8){
      nodeRecordOffset=offset;sectionAOffset=offset+0x1c;sectionBOffset=sectionAOffset+sectionA.length;
      bytes=record(8,names.length,sectionA.length,sectionB.length,cat(sectionA,sectionB),{short});
    }else if(type===0)bytes=record(0,1,0x70,0,Buffer.alloc(0x70),{short});
    else if(type===2)bytes=record(2,2,8,8,Buffer.alloc(16),{short});
    else bytes=record(1,0,8,4,Buffer.alloc(12),{short});
    parts.push(bytes);
  }
  const body=cat(parts);
  const header=Buffer.alloc(0x50);
  header.write("LCSK",0,"ascii");
  header.write(version,4,"ascii");
  header.writeUInt32LE(0x50+body.length,8);
  header.writeUInt32LE(records.length,0x0c);
  header.writeUInt32LE(0x00070004,0x10);
  header.writeUInt32LE((0x0b<<16)|names.length,0x14);
  header.writeUInt32LE(0x0005000f,0x18);
  return {bytes:cat(header,body),nodeRecordOffset,sectionAOffset,sectionBOffset};
}

function patched(bytes,at,value,width=4){
  const copy=Buffer.from(bytes);
  if(width===2)copy.writeUInt16LE(value,at);else copy.writeUInt32LE(value>>>0,at);
  return copy;
}

test("KSCL v1600 decodes the record stream, names and preorder tree",()=>{
  const file=ksclFile({names:["NUL_root","NUL_choice","PIC_base","PIC_icon"],
    childCounts:[2,0,1,0],componentCounts:[0,1,0,0],trailing:8});
  const parsed=parseKSCL(file.bytes);
  assert.equal(parsed.kind,"kscl");
  assert.equal(parsed.format,"KSCL");
  assert.equal(parsed.version,"1600");
  assert.equal(parsed.counts.records,5);
  assert.deepEqual(parsed.typeCensus,{0:1,1:1,2:2,8:1});
  assert.equal(parsed.counts.nodes,4);
  assert.equal(parsed.counts.declaredNodes,4);
  assert.equal(parsed.counts.maxDepth,2);
  assert.deepEqual(parsed.nodes.map(node=>node.name),["NUL_root","NUL_choice","PIC_base","PIC_icon"]);
  assert.deepEqual(parsed.nodes.map(node=>node.depth),[0,1,1,2]);
  assert.deepEqual(parsed.nodes.map(node=>node.childCount),[2,0,1,0]);
  assert.deepEqual(parsed.nodes.map(node=>node.componentCount),[0,1,0,0]);
  assert.equal(parsed.nodes[0].wordCount,22);
  assert.equal(parsed.nodes[1].wordCount,36);
  assert.deepEqual(parsed.nodes[0].size,[1920,1080]);
  assert.deepEqual(parsed.nodes[1].size,[50,50]);
  assert.deepEqual(parsed.roots,[0]);
  assert.deepEqual(parsed.nodes[0].children,[1,2]);
  assert.deepEqual(parsed.nodes[2].children,[3]);
  assert.equal(parsed.nodeTable.trailingBytes,8);
  assert.deepEqual(parsed.nodeTable.nameTerminator,[5,0]);
  assert.deepEqual(parsed.warnings,[]);
  assert.equal(parsed.lastRecordOvershoot,0);
});

test("KSCL v0600 uses the same grammar",()=>{
  const parsed=parseKSCL(ksclFile({version:"0600",names:["NUL_root","WIN_base"],childCounts:[1,0]}).bytes);
  assert.equal(parsed.version,"0600");
  assert.equal(parsed.counts.nodes,2);
  assert.equal(parsed.counts.maxDepth,1);
  assert.deepEqual(parsed.warnings,[]);
});

test("KSCL keeps the last-record 4-byte overshoot as a quirk, not an error",()=>{
  const parsed=parseKSCL(ksclFile({records:[0,1,2,2,8,1],lastOvershoot:true}).bytes);
  assert.equal(parsed.lastRecordOvershoot,4);
  assert.equal(parsed.counts.records,6);
  assert.deepEqual(parsed.warnings,[]);
});

test("KSCL tolerates the overshoot when the node table is last",()=>{
  const parsed=parseKSCL(ksclFile({trailing:8,lastOvershoot:true}).bytes);
  assert.equal(parsed.lastRecordOvershoot,4);
  assert.match(parsed.warnings.join(" "),/declares 4 bytes past the end/);
  assert.equal(parsed.counts.nodes,1);
});

test("KSCL rejects a bad container header",()=>{
  assert.throws(()=>parseKSCL(Buffer.alloc(0)),/KSCL binary range/);
  const valid=ksclFile().bytes;
  assert.throws(()=>parseKSCL(patched(valid,0,0x434b534c)),/Expected a KSCL/);
  const version=Buffer.from(valid);version.write("9999",4,"ascii");
  assert.throws(()=>parseKSCL(version),/Unsupported KSCL version "9999"/);
  assert.throws(()=>parseKSCL(patched(valid,8,valid.length+1)),/does not match the file length/);
  assert.throws(()=>parseKSCL(valid.subarray(0,0x40)),/KSCL binary range/);
});

test("KSCL rejects a malformed record chain",()=>{
  const valid=ksclFile().bytes;
  assert.throws(()=>parseKSCL(patched(valid,0x50,0x20)),/does not match 0x1c \+ 112 \+ 0/);
  assert.throws(()=>parseKSCL(patched(valid,0x0c,6)),/declares 6 records but 5 were walked/);
  assert.throws(()=>parseKSCL(patched(valid,0x50+0x10,0x20)),/record header size 32/);
  // Declared sections run 8 bytes past EOF: not the verified 4-byte quirk.
  const last=ksclFile({records:[0,1],lastOvershoot:true}).bytes;
  const lastOffset=0x50+140;
  const long=patched(patched(last,lastOffset,40+8),lastOffset+4,8+8);
  assert.throws(()=>parseKSCL(long),/runs past the end of the file/);
});

test("KSCL requires exactly one node-table record",()=>{
  assert.throws(()=>parseKSCL(ksclFile({records:[0,1,2]}).bytes),/exactly one KSCL node-table record .* found 0/);
  assert.throws(()=>parseKSCL(ksclFile({records:[8,8]}).bytes),/exactly one KSCL node-table record .* found 2/);
});

test("KSCL validates the node count at header @0x14",()=>{
  const valid=ksclFile().bytes;
  assert.throws(()=>parseKSCL(patched(valid,0x14,2,2)),/node count 2 at header @0x14 does not match/);
});

test("KSCL name block follows the verified formula",()=>{
  const file=ksclFile({names:["NUL_root","PIC_a","PIC_bb"],childCounts:[2,0,0]});
  const parsed=parseKSCL(file.bytes);
  assert.deepEqual(parsed.nodeTable.names,["NUL_root","PIC_a","PIC_bb"]);
  assert.deepEqual(parsed.nodeTable.nameOffsets,[12,21]);
  const blockSize=parsed.nodeTable.nameBlockSize;
  assert.equal(blockSize,8+4*2+(12+9+10)+8);
  assert.throws(()=>parseKSCL(ksclFile({nameOptions:{blockSize:blockSize+4}}).bytes),/name block size .* does not match/);
  assert.throws(()=>parseKSCL(ksclFile({nameOptions:{count:4}}).bytes),/name-table count 4 does not match/);
  assert.throws(()=>parseKSCL(ksclFile({names:["a","b"],childCounts:[1,0],nameOptions:{offsets:[0,999]}}).bytes),/name offset 2 does not match/);
  assert.throws(()=>parseKSCL(ksclFile({nameOptions:{reserved:1}}).bytes),/reserved word is not zero/);
});

test("KSCL rejects a name section shorter than its block",()=>{
  const file=ksclFile();
  const node=file.nodeRecordOffset;
  const b=file.bytes.readUInt32LE(node+8), size=file.bytes.readUInt32LE(node);
  // The node table is the last record: shrink B, the record and the header together.
  const short=patched(patched(patched(file.bytes,node+8,b-4),node,size-4),8,file.bytes.length-4)
    .subarray(0,file.bytes.length-4);
  assert.throws(()=>parseKSCL(short),/name section ends before its terminator/);
});

test("KSCL handles an empty name table and rejects names extending beyond section B",()=>{
  const empty=parseKSCL(ksclFile({names:[],childCounts:[]}).bytes);
  assert.deepEqual(empty.nodeTable.names,[]);
  assert.deepEqual(empty.nodeTable.nameTerminator,[5,0]);
  assert.deepEqual(empty.warnings,[]);
  const file=ksclFile({names:["a"],childCounts:[0]});
  const tooLong=patched(file.bytes,file.sectionBOffset+12,0xffffffff);
  assert.throws(()=>parseKSCL(tooLong),/name 0 runs past the name section/);
});

test("KSCL tree validation warns instead of throwing",()=>{
  const valid=parseKSCL(ksclFile({names:["a","b","c"],childCounts:[2,0,0]}).bytes);
  assert.equal(valid.roots.length,1);
  assert.deepEqual(valid.warnings,[]);
  const badSum=parseKSCL(ksclFile({names:["a","b","c"],childCounts:[3,0,0]}).bytes);
  assert.match(badSum.warnings.join(" "),/child counts sum to 3, expected 2/);
  const twoRoots=parseKSCL(ksclFile({names:["a","b","c"],childCounts:[1,0,0]}).bytes);
  assert.match(twoRoots.warnings.join(" "),/2 roots, not one/);
  assert.deepEqual(twoRoots.roots,[0,2]);
  const truncated=parseKSCL(ksclFile({names:["a","b"],childCounts:[1,0],lastEntryShort:12}).bytes);
  assert.match(truncated.warnings.join(" "),/is truncated \(10 of 22 core words\)/);
});

test("KSCL exposes only evidence-backed node fields",()=>{
  const parsed=parseKSCL(ksclFile({names:["NUL_root","PIC_a"],childCounts:[1,0],componentCounts:[2,0]}).bytes);
  const root=parsed.nodes[0];
  // (w,h) is the u16 pair at word [10]; [1]/[2], [6]-[9] and [11] are decoded.
  assert.deepEqual(root.size,[1920,1080]);
  assert.equal(root.core[10],(1920)|(1080<<16));
  assert.equal(root.core[0],1);
  assert.equal(root.componentCount,2);
  assert.equal(root.wordCount,22+14+14);
  assert.equal(parsed.nodeTable.nameTerminator[0],5);
  assert.equal(root.parent,null);
  assert.deepEqual(root.offset,[0,0]);
  assert.deepEqual(root.rotation,{sin:0,cos:1});
  assert.deepEqual(root.scale,[1,1]);
  assert.equal(root.anchorCode,0x1111);
});

test("KSCL decodes the parent pointer, offset, rotation, scale and anchor words",()=>{
  const file=ksclFile({names:["NUL_root","PIC_a","WIN_b","TXT_c"],childCounts:[2,0,1,0],
    offsets:[[5,-7],[10,20],[0,0],[1,2]],rotations:[[0.6,0.8],[0,1],[1,0],[0,1]],
    scales:[[2,3],[1,1],[0.5,0.5],[1,1]],anchors:[0x1111,0x1121,0x1100,0x1102]});
  const parsed=parseKSCL(file.bytes);
  // [11].hi is the explicit parent index; the root stores 0xffff.
  assert.deepEqual(parsed.nodes.map(n=>n.parent),[null,0,0,2]);
  assert.deepEqual(parsed.nodes.map(n=>n.anchorCode),[0x1111,0x1121,0x1100,0x1102]);
  const root=parsed.nodes[0];
  assert.deepEqual(root.offset,[5,-7]);
  assert.ok(Math.abs(root.rotation.sin-0.6)<1e-6);
  assert.ok(Math.abs(root.rotation.cos-0.8)<1e-6);
  assert.deepEqual(root.scale,[2,3]);
  assert.deepEqual(parsed.nodes[3].size,[50,50]);
  // A truncated entry only exposes the words it actually has.
  const truncated=parseKSCL(ksclFile({names:["a","b"],childCounts:[1,0],lastEntryShort:12}).bytes);
  assert.equal(truncated.nodes[1].anchorCode,null);
  assert.equal(truncated.nodes[1].parent,null);
});

test("KSCL estimate counts the source buffer and node cores",()=>{
  const parsed=parseKSCL(ksclFile({names:["a","b"],childCounts:[1,0]}).bytes);
  assert.ok(estimateKSCLBytes(parsed)>=parsed.view.byteLength);
  const backing=new ArrayBuffer(parsed.view.byteLength+8192);
  const slice=new Uint8Array(backing,128,parsed.view.byteLength);
  slice.set(new Uint8Array(parsed.view.buffer,parsed.view.byteOffset,parsed.view.byteLength));
  assert.ok(estimateKSCLBytes(parseKSCL(slice))>=backing.byteLength);
});

test("KSCL reads unsigned self-index words for ordinals above 32767",()=>{
  const count=32769;
  const parsed=parseKSCL(ksclFile({names:Array(count).fill("n"),
    childCounts:[count-1,...Array(count-1).fill(0)]}).bytes);
  assert.equal(parsed.nodes.length,count);
  assert.equal(parsed.nodes[32767].selfIndex,true);
  assert.deepEqual(parsed.warnings,[]);
});

// --- panel rendering (app.js showKSCL in a minimal DOM) -----------------
const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
const start=app.indexOf("function showKSCL(item){"),end=app.indexOf("const KTSR_LIST_LIMIT=100;");
assert.ok(start>=0&&end>start,"the KSCL panel block is present in app.js");

function context2d(){
  const calls=[];
  const record=name=>(...args)=>calls.push([name,...args]);
  return {calls,globalAlpha:1,lineWidth:1,strokeStyle:"",fillStyle:"",
    clearRect:record("clearRect"),strokeRect:record("strokeRect"),beginPath:record("beginPath"),
    arc:record("arc"),fill:record("fill"),moveTo:record("moveTo"),lineTo:record("lineTo"),
    stroke:record("stroke"),setLineDash:record("setLineDash")};
}
function element(ctx){
  return {hidden:false,checked:true,value:"",children:[],textContent:"",colSpan:0,width:960,height:540,
    classList:{remove(){},toggle(){}},
    replaceChildren(...x){this.children=x;},append(...x){this.children.push(...x);},
    addEventListener(){},setAttribute(){},remove(){},getContext:()=>ctx};
}
function panel(){
  const elements=new Map(),notices=[],ctx=context2d();
  const $=id=>{if(!elements.has(id))elements.set(id,element(ctx));return elements.get(id);};
  const node=(tag,text,cls)=>{const n=element(ctx);n.tag=tag;n.textContent=text===undefined?"":String(text);n.className=cls;return n;};
  const context={$,node,anchorGrid,layoutKSCL,document:{createTextNode:t=>({text:String(t)}),createElement:tag=>node(tag)},
    details(){},metrics(){},fmt:n=>String(n),size:n=>String(n)+" B",notice:message=>notices.push(message),
    pagedList(host,total,colspan,label,append,empty){
      host.replaceChildren();
      if(!total){const row=node("tr"),cell=node("td",empty);row.append(cell);host.append(row);return;}
      for(let i=0;i<total;i++)append(i);
    }};
  const ui=runInNewContext(app.slice(start,end)+";({showKSCL})",context);
  return {ui,$,notices,ctx};
}

test("KSCL panel renders the indented tree with evidence labels",()=>{
  const {ui,$,notices}=panel();
  const data=parseKSCL(ksclFile({names:["NUL_root","NUL_child","PIC_leaf"],childCounts:[2,0,0]}).bytes);
  ui.showKSCL({name:"layout.kscl",size:data.view.byteLength,data});
  assert.equal($("kscl-wrap").hidden,false);
  assert.equal($("model-canvas").hidden,true);
  assert.equal($("texture-wrap").hidden,true);
  const rows=$("kscl-rows").children;
  assert.equal(rows.length,3);
  assert.deepEqual(rows[0].children.map(cell=>cell.textContent),
    ["1","NUL_root","0","root","2","(1920, 1080)","(0, 0)","(0, 1)","(1, 1)","0x1111 → (0.5, 0.5)"]);
  assert.deepEqual(rows[1].children.map(cell=>cell.textContent),
    ["2","\u00a0\u00a0NUL_child","1","0","0","(50, 50)","(0, 0)","(0, 1)","(1, 1)","0x1111 → (0.5, 0.5)"]);
  assert.match($("kscl-summary").textContent,/LCSK 1600/);
  assert.match($("kscl-summary").textContent,/3 nodes/);
  assert.match($("kscl-evidence").textContent,/Verified/);
  assert.match($("kscl-evidence").textContent,/Strongly supported/);
  assert.deepEqual(notices,[]);
});

test("KSCL panel reports parser warnings and an empty tree",()=>{
  const {ui,$,notices}=panel();
  const data=parseKSCL(ksclFile({names:["a","b"],childCounts:[1,0],lastEntryShort:12}).bytes);
  ui.showKSCL({name:"broken.kscl",size:data.view.byteLength,data});
  assert.ok(notices.length>0);
  const empty=parseKSCL(ksclFile({names:[],childCounts:[]}).bytes);
  ui.showKSCL({name:"empty.kscl",size:empty.view.byteLength,data:empty});
  assert.equal($("kscl-rows").children.length,1);
  assert.match($("kscl-rows").children[0].children[0].textContent,/no decodable nodes/);
});

test("KSCL panel caps indentation for deep trees",()=>{
  const {ui,$}=panel();
  const count=25;
  const data=parseKSCL(ksclFile({names:Array(count).fill("n"),childCounts:[...Array(count-1).fill(1),0]}).bytes);
  ui.showKSCL({name:"deep.kscl",data});
  const label=$("kscl-rows").children[24].children[1].textContent;
  assert.equal(label,"\u00a0".repeat(32)+"… n");
});

test("KSCL panel draws boxes, anchor dots and rotation ticks on the canvas",()=>{
  const {ui,ctx}=panel();
  const data=parseKSCL(ksclFile({names:["NUL_root","PIC_a","TXT_b"],childCounts:[2,0,0]}).bytes);
  ui.showKSCL({name:"draw.kscl",size:data.view.byteLength,data});
  // One viewport outline plus one box per node.
  assert.equal(ctx.calls.filter(call=>call[0]==="strokeRect").length,4);
  assert.equal(ctx.calls.filter(call=>call[0]==="arc").length,3);
  assert.equal(ctx.calls.filter(call=>call[0]==="moveTo").length,3);
  assert.equal(ctx.calls.filter(call=>call[0]==="lineTo").length,3);
  assert.equal(ctx.calls.filter(call=>call[0]==="clearRect").length,1);
});

test("KSCL composed preview moves a rotated child's anchor",()=>{
  const file=ksclFile({names:["NUL_root","PIC_a"],childCounts:[1,0],offsets:[[0,0],[10,0]],rotations:[[1,0],[0,1]]});
  const raw=panel(),composed=panel();
  raw.ui.showKSCL({name:"a.kscl",data:parseKSCL(file.bytes)});
  composed.$("kscl-mode").value="composed";
  composed.ui.showKSCL({name:"a.kscl",data:parseKSCL(file.bytes)});
  const childRect=p=>p.ctx.calls.filter(call=>call[0]==="strokeRect")[2];
  assert.notDeepEqual(childRect(raw),childRect(composed));
});

test("KSCL footer states the measured confidence and evidence levels",()=>{
  const {ui,$}=panel();
  ui.showKSCL({name:"ev.kscl",data:parseKSCL(ksclFile().bytes)});
  const note=$("kscl-preview-note").textContent;
  assert.match(note,/93\.5%/);
  assert.match(note,/66-71%/);
  assert.match(note,/Hypothesis/);
  const evidence=$("kscl-evidence").textContent;
  assert.match(evidence,/parent = word \[11\] high u16 \(Verified/);
  assert.match(evidence,/y-up rests on naming evidence/);
  assert.match(evidence,/anchor application is Hypothesis/);
});

test("KSCL panel only uses element ids that exist in index.html",()=>{
  const ids=new Set([...html.matchAll(/id="([^"]+)"/g)].map(match=>match[1]));
  const used=[...app.slice(start,end).matchAll(/\$\("([^"]+)"\)/g)].map(match=>match[1]);
  assert.ok(used.length>0);
  for(const id of used)assert.ok(ids.has(id),"missing element #"+id);
});
