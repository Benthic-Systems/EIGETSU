// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1MNuno,nunoOverlayShapes,nunoRows,clothTopologyShapes} from "../src/nuno.js";
import {nunoFixture} from "./fixtures.mjs";

// Entirely synthetic ONUN bytes built from the surveyed layout. No game data.
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b;};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const i32=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b;};
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
const NUNO3=0x00030003,NUNO4=0x00030004,NUNO5=0x00030005;
const FRAME=[1,0,0, 0,1,0, 0,0,1];

function nuno4Sub({parent=0,parentB=0,headerWords=[1,3,1,1,0,0,0],params=Array.from({length:39},()=>0),
  frame=FRAME,points=null,cpc=null,tail=Buffer.alloc(0)}={}){
  const list=points??Array.from({length:cpc??3},(_,i)=>({position:[i,0,0],weight:1,f4:0,fraction:i/((cpc??3)-1||1),length:i?1:0}));
  const paramBytes=Buffer.alloc(params.length*4);params.forEach((x,i)=>paramBytes.writeFloatLE(x,i*4));
  return cat(u16(parent),u16(parentB),u32(list.length),u32(1),...headerWords.map(u32),u32(paramBytes.length),paramBytes,
    ...frame.map(f32),
    list.map(point=>cat(...point.position.map(f32),f32(point.weight),f32(point.f4),f32(point.fraction),f32(point.length))),
    tail);
}

function typedBlock(entries,{type=3,subtype=4,declared=null}={}){
  return cat(u16(type),u16(declared??16+8*entries.length),u32(subtype),u32(entries.length),
    entries.flatMap(entry=>[u32(entry.index),f32(entry.value)]));
}

function nuno3Sub({parent=0,cpc=2,unknownSections=1,words=[0,0,2,1,0],blockBody=Buffer.alloc(8),
  points=null,influences=null,tail=null}={}){
  // The block span includes its own size word at w10.
  const blockSize=4+blockBody.length;
  const list=points??Array.from({length:cpc},(_,i)=>({position:[i,1,2],weight:1}));
  const inf=influences??Array.from({length:cpc},(_,i)=>({p1:i,p2:-1,p3:i,p4:-1,p5:0,p6:1}));
  const tailBytes=tail??cat(Buffer.alloc(unknownSections*48),Buffer.alloc(words[2]*8),u32(5),u32(0),f32(73.17));
  // w8 is the survey's seek word, w9 is Unknown and w10 is the block size.
  return cat(u16(parent),u16(0),u32(cpc),u32(unknownSections),...words.map(i32),u32(0),u32(0),u32(blockSize),blockBody,
    list.map(point=>cat(...point.position.map(f32),f32(point.weight))),
    inf.map(record=>cat(i32(record.p1),i32(record.p2),i32(record.p3),i32(record.p4),f32(record.p5),f32(record.p6))),
    tailBytes);
}

// Synthetic NUNO5 solver grid: w x r nodes of
// {f32 pos[3], f32 normal[3], i32 left, right, down, up, i32 flag}. The default
// links are the verified rectangle arithmetic; edit() can break them.
function gridRecords({w=2,r=3,flagRows=1,edit=null,position=null,normal=[0,1,0]}={}){
  const nodes=[];
  for(let i=0;i<w*r;i++){
    const row=Math.floor(i/w),col=i%w;
    nodes.push({position:position?position(i,col,row):[col,row,0],normal:[...normal],
      left:col?i-1:-1,right:col<w-1?i+1:-1,down:row?i-w:-1,up:row<r-1?i+w:-1,flag:row<flagRows?1:0});
  }
  edit?.(nodes);
  return cat(nodes.map(n=>cat(...n.position.map(f32),...n.normal.map(f32),
    i32(n.left),i32(n.right),i32(n.down),i32(n.up),i32(n.flag))));
}
function nuno5Sub({parent=0,body=Buffer.alloc(0),words=[2,0,0,0,0]}={}){
  return cat(u16(parent),u16(0),u32(0),u32(0),...words.map(i32),body);
}

test("NUNO parses the container and a NUNO4 section",()=>{
  const sub=nuno4Sub({params:[0.5,...Array.from({length:38},()=>0)]});
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[sub]}]}));
  assert.equal(parsed.kind,"nuno");
  assert.equal(parsed.version,"5300");
  assert.equal(parsed.sectionCount,1);
  assert.equal(parsed.controlPointCount,3);
  const section=parsed.sections[0];
  assert.equal(section.typeName,"NUNO4");
  assert.equal(section.subCount,1);
  const cloth=section.subs[0];
  assert.equal(cloth.parentA,0);
  assert.equal(cloth.controlPointCount,3);
  assert.equal(cloth.paramBlockSize,156);
  assert.equal(cloth.params.length,39);
  assert.equal(cloth.params[0],0.5);
  assert.deepEqual(cloth.frame,FRAME);
  assert.deepEqual(cloth.points.map(point=>point.position),[ [0,0,0],[1,0,0],[2,0,0] ]);
  assert.deepEqual(cloth.points.map(point=>point.weight),[1,1,1]);
  assert.deepEqual(cloth.points.map(point=>point.fraction),[0,0.5,1]);
  assert.deepEqual(cloth.points.map(point=>point.length),[0,1,1]);
  assert.deepEqual(cloth.typedBlocks,[]);
  assert.deepEqual(parsed.warnings,[]);
});

test("NUNO4 decodes typed blocks and keeps every other trailing byte as an Unknown span",()=>{
  const tail=cat(Buffer.alloc(4),typedBlock([{index:2,value:0.03},{index:3,value:0.15}]),Buffer.alloc(6));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[nuno4Sub({tail})]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.typedBlocks.length,1);
  assert.equal(cloth.typedBlocks[0].declaredSize,32);
  assert.equal(cloth.typedBlocks[0].length,28,"the writer stores 4 bytes fewer than it declares");
  assert.deepEqual(cloth.typedBlocks[0].entries.map(entry=>entry.index),[2,3]);
  cloth.typedBlocks[0].entries.forEach((entry,i)=>assert.ok(Math.abs(entry.value-[0.03,0.15][i])<1e-6));
  const covered=cloth.unknownSpans.reduce((n,entry)=>n+entry.length,0);
  assert.equal(covered,tail.length-cloth.typedBlocks[0].length);
  assert.ok(cloth.unknownSpans.every(entry=>entry.reason.includes("Unknown")));
});

test("NUNO4 finds the next sub-section header and parses every sub",()=>{
  const a=nuno4Sub({parent:1,params:Array.from({length:39},(_,i)=>i)});
  const b=nuno4Sub({parent:2,cpc:2});
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[a,b]}]}));
  const subs=parsed.sections[0].subs;
  assert.equal(subs.length,2);
  assert.equal(subs[0].parentA,1);
  assert.equal(subs[1].parentA,2);
  assert.equal(subs[1].controlPointCount,2);
  assert.equal(parsed.controlPointCount,5);
});

test("NUNO3 decodes points, influences and the exact tail arrays",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[nuno3Sub()]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.section,"NUNO3");
  assert.equal(cloth.points.length,2);
  assert.deepEqual(cloth.points[0].position,[0,1,2]);
  assert.equal(cloth.influences.length,2);
  assert.equal(cloth.distanceLimits.length,1);
  assert.equal(cloth.distanceLimits[0].indexA,5);
  assert.equal(cloth.distanceLimits[0].indexB,0);
  assert.ok(Math.abs(cloth.distanceLimits[0].distance-73.17)<1e-4);
  assert.equal(cloth.tailDecoded,true);
  assert.equal(parsed.distanceLimitCount,1);
  assert.ok(cloth.unknownSpans.some(entry=>entry.reason.includes("parameter block")));
  assert.ok(cloth.unknownSpans.some(entry=>entry.reason.includes("48-byte sections")));
});

test("NUNO3 reads the point-pair records as {index, index, distance}, not the swapped order",()=>{
  // Distinctive words: reading them as {f32, u32, u32} would turn the first
  // index into a denormal distance and the distance bits into a huge index.
  const tail=cat(Buffer.alloc(48),Buffer.alloc(16),u32(9),u32(4),f32(12.5));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[nuno3Sub({tail})]}]}));
  const entry=parsed.sections[0].subs[0].distanceLimits[0];
  assert.deepEqual({...entry},{indexA:9,indexB:4,distance:12.5});
  assert.ok(entry.distance>1,"the distance is the trailing f32 word");
  assert.ok(entry.indexA>entry.indexB,"the ints are the leading words");
});

test("NUNO3 point-pair records are labelled as distance limits, never as spheres",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[nuno3Sub()]}]}));
  const rows=nunoRows(parsed);
  const row=rows.find(entry=>entry.field==="Point-pair distance limits");
  assert.ok(row,"the panel names the records by their verified meaning");
  assert.match(row.value,/geodesic/);
  assert.match(row.value,/not colliders/);
  assert.match(row.value,/engine use Unknown/);
  assert.doesNotMatch(row.value,/radius/i);
  assert.doesNotMatch(row.value,/sphere/i);
  assert.equal(rows.some(entry=>/collision entr/i.test(entry.field)),false);
});

test("NUNO3 flags a tail that does not match the documented array sizes",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[nuno3Sub({tail:Buffer.alloc(13)})]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.tailDecoded,false);
  assert.equal(cloth.distanceLimits.length,0);
  assert.ok(cloth.unknownSpans.some(entry=>entry.reason.includes("does not match")));
});

test("NUNO3 warns instead of dropping points whose weight is not 1",()=>{
  const points=[{position:[0,0,0],weight:0},{position:[1,0,0],weight:1}];
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[nuno3Sub({points})]}]}));
  assert.equal(parsed.sections[0].subs[0].points.length,2);
  assert.match(parsed.warnings.join(" "),/weight/);
});

test("NUNO5 exposes the shared prefix and flags the body as Unknown",()=>{
  const sub=cat(u16(3),u16(0),u32(5),u32(1),i32(1),i32(5),i32(1),i32(1),i32(0),Buffer.alloc(8,0xab));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[sub]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.section,"NUNO5");
  assert.equal(cloth.parentA,3);
  assert.equal(cloth.controlPointCount,5);
  assert.equal(cloth.points.length,0);
  // The v5300 extra header word (4 bytes) plus the undecoded body.
  assert.equal(cloth.unknownSpans.length,2);
  assert.equal(cloth.unknownSpans[0].length,4);
  assert.equal(cloth.unknownSpans[1].length,8);
  assert.match(cloth.unknownSpans[0].reason,/Unknown/);
  assert.match(cloth.unknownSpans[1].reason,/Unknown/);
});

test("NUNO5 decodes cloth grids and keeps the object arrays as Unknown spans",()=>{
  const body=cat(Buffer.alloc(4,0x11),gridRecords({w:3,r:4,flagRows:2}),Buffer.alloc(8,0x22),
    gridRecords({w:2,r:3,flagRows:1}),Buffer.alloc(4,0x33));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.grids.length,2);
  const [first,second]=cloth.grids;
  assert.equal(first.width,3);
  assert.equal(first.rows,4);
  assert.equal(first.nodeCount,12);
  assert.equal(first.edgeCount,2*12-3-4,"E = 2V - w - r");
  assert.equal(first.pinnedRows,2);
  assert.equal(second.width,2);
  assert.equal(second.rows,3);
  assert.equal(second.pinnedRows,1);
  assert.deepEqual(first.nodes[4].position,[1,1,0],"row-major: node 4 is row 1 column 1");
  assert.deepEqual(first.nodes[0].normal,[0,1,0]);
  assert.equal(first.nodes[0].flag,1);
  assert.equal(first.nodes[first.width*2].flag,0);
  assert.equal(parsed.gridCount,2);
  assert.equal(parsed.gridNodeCount,18);
  assert.equal(parsed.gridEdgeCount,first.edgeCount+second.edgeCount);
  const covered=cloth.unknownSpans.reduce((n,entry)=>n+entry.length,0);
  assert.equal(covered,4+body.length-(12+6)*44,"every byte outside the grid nodes (and the extra header word) is an Unknown span");
  assert.ok(cloth.unknownSpans.every(entry=>entry.reason.includes("Unknown")));
});

test("NUNO5 rejects grids whose links break the rectangle arithmetic",()=>{
  // The rectangle rule makes reciprocity automatic, so each broken case is
  // either a non-reciprocal link or a reciprocal link that cannot be a w x r grid.
  const cases=[
    nodes=>{nodes[1].left=5;},
    nodes=>{nodes[2].right=-1;},
    nodes=>{nodes[3].left=-1;},
    nodes=>{nodes[3].up=-1;},
    nodes=>{nodes[1].right=2;nodes[2].left=1;}
  ];
  for(const edit of cases){
    const body=gridRecords({w:2,r:3,edit});
    const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]}));
    const cloth=parsed.sections[0].subs[0];
    assert.equal(cloth.grids.length,0,"the invalid grid is not reported");
    assert.equal(cloth.unknownSpans.reduce((n,entry)=>n+entry.length,0),4+body.length);
  }
});

test("NUNO5 grid detection validates bounds, normals, flags and positions",()=>{
  // A grid cut short by the section end is not drawn and does not throw.
  const full=gridRecords({w:2,r:3});
  const truncated=full.subarray(0,full.length-4);
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body:truncated})]}]}));
  assert.equal(parsed.sections[0].subs[0].grids.length,0);
  assert.equal(parsed.sections[0].subs[0].unknownSpans.reduce((n,entry)=>n+entry.length,0),4+truncated.length);
  for(const edit of [nodes=>{nodes[0].normal=[0,0,0];},nodes=>{nodes[0].flag=2;},nodes=>{nodes[0].position=[NaN,0,0];}]){
    const body=gridRecords({w:2,r:3,edit});
    const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]}));
    assert.equal(parsed.sections[0].subs[0].grids.length,0);
  }
});

test("NUNO5 decodes grids up to the surveyed maximum (31 x 57)",()=>{
  // The uncapped corpus survey verified every structural check up to 31x57;
  // the caps are DoS bounds, so the surveyed maximum is decoded and one wider
  // is kept as an Unknown span.
  const body=gridRecords({w:31,r:57,flagRows:2});
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.grids.length,1);
  const [grid]=cloth.grids;
  assert.equal(grid.width,31);
  assert.equal(grid.rows,57);
  assert.equal(grid.nodeCount,31*57);
  assert.equal(grid.edgeCount,2*31*57-31-57,"E = 2V - w - r");
  assert.equal(grid.pinnedRows,2);
  const wider=gridRecords({w:32,r:15});
  const parsedWider=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body:wider})]}]}));
  assert.equal(parsedWider.sections[0].subs[0].grids.length,0,"a width beyond the surveyed maximum stays Unknown");
});

test("NUNO5 flags a non-prefix pinned pattern without hiding the grid",()=>{
  const body=gridRecords({w:2,r:3,edit:nodes=>{nodes[4].flag=1;nodes[5].flag=1;}});
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]}));
  const grid=parsed.sections[0].subs[0].grids[0];
  assert.equal(grid.pinnedRows,null,"a non-prefix flag pattern has no pinned row count");
  assert.equal(grid.pinnedNodes,4);
  assert.match(parsed.warnings.join(" "),/pinned rows Unknown/);
});

test("NUNO limits the total cloth grid count",()=>{
  const body=Buffer.concat(Array.from({length:1025},()=>gridRecords({w:2,r:3})));
  assert.throws(()=>parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]})),
    /cloth grid count exceeds/);
});

test("cloth topology overlay draws deduplicated grid edges and node markers",()=>{
  const body=cat(gridRecords({w:2,r:3}),gridRecords({w:3,r:4}));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]}));
  const shapes=clothTopologyShapes(parsed);
  assert.equal(shapes.length,2);
  assert.equal(shapes[0].type,"segments");
  assert.equal(shapes[0].points.length,parsed.gridEdgeCount*2,"each undirected edge is stored once");
  assert.equal(shapes[1].points.length,parsed.gridNodeCount*3*2,"three axis segments per node");
  assert.deepEqual(clothTopologyShapes(null),[]);
  assert.deepEqual(clothTopologyShapes({sections:[]}),[]);
});

test("NUNO rows report cloth grid counts, sizes, pinned rows and Unknown arrays",()=>{
  const body=cat(gridRecords({w:2,r:5,flagRows:2}),gridRecords({w:4,r:3,flagRows:1}),gridRecords({w:2,r:5,flagRows:2}));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]}));
  const rows=nunoRows(parsed);
  const value=field=>rows.find(row=>row.field===field)?.value;
  assert.match(value("Cloth grids"),/^3 grids · \d+ nodes · \d+ edges$/);
  assert.equal(value("Grid sizes (w×r)"),"2×5: 2, 4×3: 1");
  assert.equal(value("Pinned rows"),"1 row: 1, 2 rows: 2 · Hypothesis: attachment rows");
  assert.equal(value("Distance records"),"Unknown");
  assert.equal(value("Mixed index arrays"),"Unknown");
});

test("NUNO resolves the parent bone through the mapping table",()=>{
  const sub=nuno4Sub({parent:2});
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[sub]}]}),{mapping:Uint16Array.of(0xffff,1,0)});
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.parentLocal,0);
  assert.equal(cloth.parentState,"resolved");
  const absent=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[nuno4Sub({parent:0})]}]}),{mapping:Uint16Array.of(0xffff)});
  assert.equal(absent.sections[0].subs[0].parentState,"absent");
});

test("NUNO keeps unknown section types as Unknown spans",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:0x00030009,subs:[Buffer.alloc(8)]}]}));
  const section=parsed.sections[0];
  assert.equal(section.typeName,null);
  assert.equal(section.unknownSpans.length,1);
  assert.equal(section.unknownSpans[0].length,8+12-12+0+0,"the 8-byte body after the 12-byte section header");
  assert.match(parsed.warnings.join(" "),/Unknown NUNO section type/);
});

test("NUNO rejects malformed containers and bounds",()=>{
  const good=nunoFixture({sections:[{type:NUNO5,subs:[cat(u16(0),u16(0),u32(1),u32(0),i32(0),i32(0),i32(0),i32(0),i32(0))]}]});
  assert.throws(()=>parseG1MNuno(Buffer.alloc(0)),/NUNO binary range/);
  const badTag=Buffer.from(good);badTag.write("NUNU",0);
  assert.throws(()=>parseG1MNuno(badTag),/G1M NUNO chunk/);
  assert.throws(()=>parseG1MNuno(nunoFixture({version:"6300"})),/Unsupported NUNO version/);
  const badSize=Buffer.from(good);badSize.writeUInt32LE(1,8);
  assert.throws(()=>parseG1MNuno(badSize),/chunk size/);
  const overrun=Buffer.from(good);overrun.writeUInt32LE(1000,0x10+4);
  assert.throws(()=>parseG1MNuno(overrun),/NUNO binary range/);
  const notTiling=Buffer.concat([good,Buffer.alloc(4)]);
  notTiling.writeUInt32LE(notTiling.length,8);
  assert.throws(()=>parseG1MNuno(notTiling),/do not tile/);
  assert.throws(()=>parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[Buffer.alloc(20)]}]})),/NUNO binary range/);
});

test("NUNO overlay draws control point chains and markers",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[nuno4Sub({cpc:3})]}]}));
  const shapes=nunoOverlayShapes(parsed);
  assert.equal(shapes[0].type,"polyline");
  assert.equal(shapes[0].points.length,3);
  const markers=shapes.find(shape=>shape.type==="segments");
  assert.equal(markers.points.length,3*3*2,"three axis segments per point, two endpoints each");
  assert.deepEqual(nunoOverlayShapes(null),[]);
});

test("NUNO rows label Unknown fields instead of guessing",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[cat(u16(1),u16(0),u32(2),u32(0),i32(1),i32(2),i32(3),i32(4),i32(5),Buffer.alloc(4))]}]}));
  const rows=nunoRows(parsed);
  assert.ok(rows.some(row=>row.field==="Header words"&&row.value.includes("Unknown")));
  assert.ok(rows.some(row=>row.field==="Distance records"&&row.value==="Unknown"));
  assert.ok(rows.some(row=>row.field==="Mixed index arrays"&&row.value==="Unknown"));
  assert.ok(rows.some(row=>row.field==="Cloth grids"&&row.value==="none"));
  assert.deepEqual(nunoRows(null),[]);
});

test("G1M parsing exposes NUNO and tolerates a malformed chunk",async()=>{
  const {parseG1M}=await import("../src/formats.js");
  const {g1m}=await import("./fixtures.mjs");
  const nuno=nunoFixture({sections:[{type:NUNO4,subs:[nuno4Sub()]}]});
  const model=parseG1M(g1m({nuno}));
  assert.ok(model.chunkNames.includes("ONUN"));
  assert.equal(model.nuno.kind,"nuno");
  assert.equal(model.nuno.controlPointCount,3);
  assert.equal(model.coll,null);
  const broken=Buffer.from(nuno);broken.write("XXXX",4);
  const tolerated=parseG1M(g1m({nuno:broken}));
  assert.equal(tolerated.nuno,null);
  assert.ok(tolerated.warnings.some(w=>w.includes("NUNO")));
  assert.ok(tolerated.submeshes.length,"geometry still previews");
});

test("NUNO panel lists sections and labels Unknown fields",async()=>{
  const {readFileSync}=await import("node:fs");
  const {runInNewContext}=await import("node:vm");
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("const CLOTH_COLL_LIST_LIMIT"),end=app.indexOf("function showModel(",start);
  const elements=new Map();
  const element=()=>({hidden:false,textContent:"",children:[],colSpan:0,
    replaceChildren(...x){this.children=[...x];},append(...x){this.children.push(...x);}});
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const makeNode=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text??"";n.className=cls??"";return n;};
  const context={$,node:makeNode,fmt:String,document:{createTextNode:text=>({textContent:text})},collRows:()=>[],nunoRows,updateResearchFieldCounts(){}};
  const render=runInNewContext(app.slice(start,end)+"\nrenderClothPanels",context);
  const sub=cat(u16(1),u16(0),u32(2),u32(0),i32(1),i32(2),i32(3),i32(4),i32(5),Buffer.alloc(4));
  const nuno=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[sub]}]}));
  render(null,nuno);
  assert.equal(elements.get("nuno-panel").hidden,false);
  assert.equal(elements.get("coll-panel").hidden,true);
  assert.match(elements.get("nuno-summary").textContent,/1 section/);
  const tableText=JSON.stringify(elements.get("nuno-rows").children);
  assert.match(tableText,/Header words/);
  assert.match(tableText,/Unknown/);
  render(null,nuno,[{index:0,positions:new Float32Array(9),indices:new Uint32Array([0,1,2]),skin:null}]);
  assert.equal(elements.get("cloth-mesh-panel").hidden,false);
  assert.match(elements.get("cloth-mesh-summary").textContent,/attachment unresolved/);
  assert.match(elements.get("cloth-mesh-summary").textContent,/not drawn/);
  assert.match(JSON.stringify(elements.get("cloth-mesh-rows").children),/Submesh 0/);
  // A cloth-only asset previews the raw streams only when the toggle is on; the
  // summary must say which state it is in.
  const toggle=element();toggle.checked=true;elements.set("cloth-mesh-overlay",toggle);
  render(null,nuno,[{index:0,positions:new Float32Array(9),indices:new Uint32Array([0,1,2]),skin:null}],true);
  assert.match(elements.get("cloth-mesh-summary").textContent,/raw streams previewed \(not model geometry\)/);
});

test("model selection wires the cloth and NUNO overlay toggles",async()=>{
  const {readFileSync}=await import("node:fs");
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  assert.match(app,/\[model\.coll,collOverlayShapes,/);
  assert.match(app,/\[model\.nuno,nunoOverlayShapes,/);
  assert.match(app,/\$\("coll-overlay"\)\.addEventListener\("change"/);
  assert.match(app,/\$\("nuno-overlay"\)\.addEventListener\("change"/);
  assert.match(app,/\$\("cloth-coll-controls"\)\.hidden=!model\.coll&&!model\.nuno&&!model\.clothSubmeshes\?\.length/);
  assert.match(app,/renderClothPanels\(model\.coll,model\.nuno,model\.clothSubmeshes,rawCloth,reconstruction\)/);
  assert.match(app,/\$\("cloth-mesh-overlay"\)\.addEventListener\("change"/);
  assert.match(app,/\$\("cloth-reconstruct-overlay"\)\.addEventListener\("change"/);
  // The two cloth toggles are mutually exclusive: checking one unchecks the other.
  assert.match(app,/if\(\$\("cloth-mesh-overlay"\)\.checked\)\$\("cloth-reconstruct-overlay"\)\.checked=false/);
  assert.match(app,/if\(\$\("cloth-reconstruct-overlay"\)\.checked\)\$\("cloth-mesh-overlay"\)\.checked=false/);
  assert.match(app,/setModel\(drawMeshes,\{demo:!!item\.demo,keepCamera\}\)/);
  assert.match(app,/\[model\.nuno,clothTopologyShapes,/);
  assert.match(app,/\$\("topology-overlay"\)\.addEventListener\("change"/);
  assert.match(app,/viewport\?\.setTopologyOverlay\(null\)/);
  const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
  assert.match(html,/id="topology-overlay"/);
  assert.match(html,/id="cloth-mesh-overlay"/);
  assert.match(html,/not a simulation/);
});

test("NUNO limits total control points across sections",()=>{
  const sub=nuno4Sub({cpc:32769,params:[]});
  const bytes=nunoFixture({sections:[{type:NUNO4,subs:[sub]},{type:NUNO4,subs:[sub]}]});
  assert.throws(()=>parseG1MNuno(bytes),/total control point count exceeds/);
});

// V 32-byte per-node records: {f32 w[4], u32 field, u8 index[4], 8 zero bytes}.
function skinRecords(V, {weights = () => [1, 0, 0, 0], count = () => 1, indices = () => [0, 0, 0, 0], tail = () => Buffer.alloc(8)} = {}) {
  return cat(Array.from({length: V}, (_, i) => cat(...weights(i).map(f32), u32(count(i)),
    ...indices(i).map(x => Buffer.from([x])), tail(i))));
}

test("NUNO5 decodes the per-node record block after each grid", () => {
  const V = 2 * 3;
  const records = skinRecords(V, {
    weights: i => i % 2 ? [0.25, 0.75, 0, 0] : [1, 0, 0, 0],
    count: i => i % 2 ? 2 : 1,
    indices: i => i % 2 ? [1, 2, 0, 0] : [0, 0, 0, 0]
  });
  const residual = Buffer.alloc(8, 0x22);
  const body = cat(gridRecords({w: 2, r: 3, flagRows: 1}), records, residual);
  const parsed = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs: [nuno5Sub({body})]}]}));
  const cloth = parsed.sections[0].subs[0];
  const [grid] = cloth.grids;
  assert.ok(grid.skin, "the record block is decoded");
  assert.equal(grid.skinOffset, grid.offset + grid.nodeCount * 44);
  assert.equal(grid.skin.weights.length, V * 4);
  assert.ok(Math.abs(grid.skin.weights[4] - 0.25) < 1e-6);
  assert.equal(grid.skin.counts[0], 1);
  assert.equal(grid.skin.counts[1], 2);
  assert.deepEqual([...grid.skin.indices.slice(4, 8)], [1, 2, 0, 0]);
  const covered = cloth.unknownSpans.reduce((n, entry) => n + entry.length, 0);
  assert.equal(covered, 4 + residual.length, "the extra header word and the undecoded tail stay Unknown");
});

test("NUNO5 keeps a record block Unknown when a record breaks the measured structure", () => {
  for (const options of [
    {weights: () => [1.5, 0, 0, 0]},          // weight outside [0, 1]
    {weights: () => [NaN, 0, 0, 0]},          // non-finite weight
    {tail: () => cat(u32(0), u32(1))}         // last 8 bytes are not zero
  ]) {
    const V = 2 * 3;
    const records = skinRecords(V, options);
    const body = cat(gridRecords({w: 2, r: 3}), records);
    const parsed = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs: [nuno5Sub({body})]}]}));
    const cloth = parsed.sections[0].subs[0];
    assert.equal(cloth.grids[0].skin, undefined, "the block is not partially decoded");
    assert.equal(cloth.unknownSpans.reduce((n, entry) => n + entry.length, 0), 4 + records.length);
  }
});

test("NUNO5 leaves invalid per-node counts in the unknown span",()=>{
  const body=cat(gridRecords({w:2,r:3}),skinRecords(6,{count:()=>5}));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[nuno5Sub({body})]}]}));
  const sub=parsed.sections[0].subs[0];
  assert.equal(sub.grids[0].skin,undefined);
  assert.ok(sub.unknownSpans.some(span=>span.length===6*32));
});
// ---- C3: the object arrays after the per-node records ----
// Structural edge triples, alternating quad diagonals, column bends, then the
// distance records {node, anchor, d}. Synthetic; no game data.
function objectArrays({w = 3, r = 5, flagRows = 1, prefix = Buffer.alloc(0), tail = Buffer.alloc(0),
  breakEdge = -1, withDistance = true} = {}) {
  const V = w * r;
  const edges = [];
  for (let i = 0; i < V; i++) {
    const row = Math.floor(i / w), col = i % w;
    if (col < w - 1) edges.push([i, i + 1, 0]);
    if (row < r - 1) edges.push([i, i + w, 1]);
  }
  const diagonals = [];
  for (let row = 0; row < r - 1; row++) for (let col = 0; col < w - 1; col++) {
    const i = row * w + col;
    diagonals.push(row % 2 ? [i + 1, i + w, 2] : [i, i + w + 1, 2]);
  }
  const bends = [];
  for (let a = 0; a + 2 * w < V; a++) bends.push([a, a + w, a + 2 * w, 1]);
  if (breakEdge >= 0) edges[breakEdge][2] = 3;
  const records = [];
  if (withDistance) for (let k = 0; k < V - flagRows * w; k++) {
    const node = flagRows * w + k;
    records.push([node, (flagRows - 1) * w + node % w, 1 + Math.floor(node / w) - flagRows]);
  }
  return cat(prefix, ...edges.map(t => cat(...t.map(u32))), ...diagonals.map(t => cat(...t.map(u32))),
    ...bends.map(t => cat(...t.map(u32))), ...records.map(([n, a, d]) => cat(u32(n), u32(a), f32(d))), tail);
}
function parsedArrays(options = {}) {
  const {w = 3, r = 5, flagRows = 2} = options;
  const body = cat(gridRecords({w, r, flagRows}), skinRecords(w * r), objectArrays({w, r, flagRows, ...options}));
  const parsed = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs: [nuno5Sub({body})]}]}));
  return {parsed, cloth: parsed.sections[0].subs[0], grid: parsed.sections[0].subs[0].grids[0]};
}

test("NUNO5 decodes the index lists and the distance records", () => {
  const w = 3, r = 5, flagRows = 2, V = w * r;
  const {cloth, grid} = parsedArrays({w, r, flagRows, tail: Buffer.alloc(8, 0x44)});
  assert.ok(grid.distance, "the distance list is decoded");
  assert.equal(grid.distance.count, V - flagRows * w);
  assert.deepEqual([...grid.distance.node], Array.from({length: V - flagRows * w}, (_, k) => flagRows * w + k));
  assert.ok([...grid.distance.anchor].every((anchor, k) => anchor === (flagRows - 1) * w + (flagRows * w + k) % w));
  assert.ok([...grid.distance.d].every(d => d > 0));
  assert.ok(grid.indexLists, "the edge run is decoded");
  assert.equal(grid.indexLists.edgeCount, grid.indexLists.edgeExpected);
  assert.equal(grid.indexLists.edgeExpected, 2 * V - w - r);
  assert.equal(grid.indexLists.diagonalCount, (w - 1) * (r - 1));
  assert.equal(grid.indexLists.bendCount, V - 2 * w);
  const covered = cloth.unknownSpans.reduce((n, entry) => n + entry.length, 0);
  assert.equal(covered, 12, "the extra header word and the undecoded trailer stay Unknown");
});

test("NUNO5 keeps a broken distance sequence Unknown", () => {
  const w = 2, r = 4, V = w * r, m = V - w;
  const records = [];
  for (let k = 0; k < m; k++) records.push([k === 2 ? w + 3 : w + k, k % w, 1 + k]);
  const body = cat(gridRecords({w, r}), skinRecords(V), objectArrays({w, r, withDistance: false}),
    ...records.map(([n, a, d]) => cat(u32(n), u32(a), f32(d))));
  const parsed = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs: [nuno5Sub({body})]}]}));
  const cloth = parsed.sections[0].subs[0], grid = cloth.grids[0];
  assert.equal(grid.distance, undefined);
  const covered = cloth.unknownSpans.reduce((n, entry) => n + entry.length, 0);
  assert.ok(covered >= records.length * 12, "the records stay inside an Unknown span");
});

test("NUNO5 never reports a partial edge run as the edge list", () => {
  const w = 3, r = 4, V = w * r;
  const {grid} = parsedArrays({w, r, flagRows: 1, breakEdge: 5});
  assert.equal(grid.indexLists, undefined, "a run missing an edge is not decoded");
  assert.ok(grid.distance, "the distance list is independent of the edge run");
});

test("NUNO5 does not decode distance records when the pinned rows are Unknown", () => {
  const w = 2, r = 4, V = w * r;
  const irregular = nodes => { nodes[4].flag = 1; nodes[5].flag = 1; };
  const body = cat(gridRecords({w, r, edit: irregular}), skinRecords(V), objectArrays({w, r, flagRows: 1}));
  const parsed = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs: [nuno5Sub({body})]}]}));
  const grid = parsed.sections[0].subs[0].grids[0];
  assert.equal(grid.pinnedRows, null);
  assert.equal(grid.distance, undefined);
});

test("NUNO5 entry walk decodes entries, LODs and LOD0 control points", () => {
  // One entry with one LOD holding a 2x3 control-point grid. Entry header:
  // parent pair, one unknown word, the LOD count, five words, one word.
  const grid = gridRecords({w: 2, r: 3});
  // cpOffset counts from its own word to the first control point (4 = directly after it).
  const lod = cat(u32(6), u32(0), ...Array.from({length: 9}, () => i32(0)), u32(0), u32(4), grid);
  const sub = cat(u16(3), u16(0), u32(0), u32(1), i32(0), i32(0), i32(0), i32(0), i32(0), u32(0), lod);
  const parsed = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs: [sub]}]}));
  const cloth = parsed.sections[0].subs[0];
  assert.equal(cloth.entries.length, 1);
  assert.equal(cloth.entries[0].parentA, 3);
  assert.equal(cloth.entries[0].lodCount, 1);
  assert.equal(cloth.entries[0].lods[0].controlPointCount, 6);
  assert.deepEqual(cloth.entries[0].controlPoints,
    [0,1,2,3,4,5].map(i => [i % 2, Math.floor(i / 2), 0]));
});

test("NUNO5 grids use their own parent across entries and LODs, counting only LOD0 points", () => {
  const lod = () => cat(u32(6), Buffer.alloc(44), u32(4), gridRecords({w: 2, r: 3}));
  const entry = (parent, count) => cat(u16(parent), u16(0), u32(0), u32(count), Buffer.alloc(24),
    Array.from({length: count}, lod));
  const subs = [entry(1, 1), entry(2, 2), entry(0xffff, 1)];
  const parsed = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs}]}), {mapping: [0, 5, 3]});
  const sub = parsed.sections[0].subs[0];
  assert.deepEqual(sub.grids.map(grid => grid.parentLocal), [5, 3, 3, null]);
  assert.equal(parsed.controlPointCount, 18);
  assert.equal(sub.controlPointCount, 18);
  assert.deepEqual(parsed.warnings, []);
  const rows = nunoRows(parsed);
  assert.deepEqual(rows.filter(row => row.field === "Parent bone").map(row => row.value),
    ["1 (joint 5)", "2 (joint 3)", "65535 (absent)"]);
  assert.equal(rows.find(row => row.field === "Control points").value, "18");
});

test("NUNO5 undecoded entries retain the shared parent and boundary warning", () => {
  const subs = [nuno5Sub({parent: 1, body: gridRecords()}), nuno5Sub()];
  const parsed = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs}]}), {mapping: [0, 7]});
  const sub = parsed.sections[0].subs[0];
  assert.equal(sub.entries, null);
  assert.equal(sub.grids[0].parentLocal, 7);
  assert.ok(parsed.warnings.some(message => message.includes("boundaries")));
});

test("NUNO5 version-5300 extra header word is kept as an Unknown span", () => {
  const header = cat(u16(3), u16(0), u32(0), u32(0), i32(0), i32(0), i32(0), i32(0), i32(0), u32(0));
  const modern = parseG1MNuno(nunoFixture({sections: [{type: NUNO5, subs: [header]}]}));
  const span = modern.sections[0].subs[0].unknownSpans.find(entry => entry.offset === 28);
  assert.equal(span?.length, 4);
  assert.match(span.reason, /Unknown/);
  const older = parseG1MNuno(nunoFixture({version: "4300", sections: [{type: NUNO5, subs: [header]}]}));
  assert.equal(older.sections[0].subs[0].unknownSpans.some(entry => entry.offset === 28), false);
});
