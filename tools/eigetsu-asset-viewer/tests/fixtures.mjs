// SPDX-License-Identifier: GPL-3.0-only
// Entirely synthetic G1 fixtures. No game data is embedded.
const b=(n)=>Buffer.alloc(n);
function u32(n){const x=b(4);x.writeUInt32LE(n);return x;}
function i32(n){const x=b(4);x.writeInt32LE(n);return x;}
function f32(n){const x=b(4);x.writeFloatLE(n);return x;}
function bytes(s){return Buffer.from(s,"ascii");}
function cat(...x){return Buffer.concat(x.flat());}
export function g1t({format=0x59,blocks,system=0,mips=1,version="0600",widthExp=2,heightExp=2,platform=10,extra=0}={}) {
  if(!blocks)blocks=Buffer.from([0x00,0xf8,0xe0,0x07,0,0,0,0]);
  const hdr=b(32);hdr.write("GT1G"+version);hdr.writeUInt32LE(32,12);hdr.writeUInt32LE(1,16);hdr.writeUInt32LE(platform,20);
  const tex=b(8);tex[0]=(mips<<4)|system;tex[1]=format;tex[2]=(heightExp<<4)|widthExp;tex[7]=extra?1:0;
  const ext=extra?b(extra):b(0);if(extra)ext.writeUInt32LE(extra);
  const out=cat(hdr,u32(4),tex,ext,blocks);out.writeUInt32LE(out.length,8);return out;
}
function section(id,data){return cat(u32(id),u32(data.length+8),data);}
// One original, constant-transform motion for playback UI tests.
export function syntheticG1A(){
  const align=n=>(n+15)&~15, pack=(...parts)=>Buffer.concat(parts.flat(Infinity));
  const curves=[1,1,1,0,0,0,1,0.2,0,0].map(value=>
    pack([f32(0),f32(0),f32(0),f32(value),f32(0),f32(0),f32(0),f32(value),f32(0),f32(1)]));
  const table=align(4+curves.length*8),stride=align(curves[0].length);
  const block=Buffer.alloc(table+stride*curves.length);
  block.writeUInt32LE(6,0);
  curves.forEach((curve,i)=>{
    const at=4+i*8;
    block.writeUInt32LE(2,at);block.writeUInt32LE((table+i*stride)/16,at+4);
    curve.copy(block,table+i*stride);
  });
  const file=Buffer.alloc(0x40+block.length);
  file.write("_A1G2400",0);file.writeFloatLE(1,0x10);
  file.writeUInt16LE(1,0x30);file.writeUInt32LE(0,0x34);file.writeUInt32LE(1,0x38);
  block.copy(file,0x40);return file;
}
// G1MS stores local joint indices in a table indexed by global ID.
function skeletonSection(joints,mapping,version,overrides) {
  const ids=version>=32?(mapping??Array.from({length:joints},(_,i)=>i)):[];
  const tableCount=ids.length, headerLength=(28+tableCount*2+3)&~3, total=headerLength+joints*48;
  const chunk=b(total);
  const versionTag=String(version).padStart(4,"0").split("").reverse().join("");
  chunk.write("SM1G"+versionTag,0);chunk.writeUInt32LE(total,8);chunk.writeUInt32LE(headerLength,12);
  chunk.writeUInt16LE(joints,20);chunk.writeUInt16LE(tableCount,22);
  for(let i=0;i<tableCount;i++)chunk.writeUInt16LE(ids[i],28+i*2);
  for(let i=0;i<joints;i++){
    const at=headerLength+i*48;
    chunk.writeFloatLE(1,at);chunk.writeFloatLE(1,at+4);chunk.writeFloatLE(1,at+8);
    chunk.writeInt32LE(i?i-1:-1,at+12);
    chunk.writeFloatLE(1,at+28);
    const joint=overrides[i];
    if(joint) {
      joint.scale?.forEach((v,k)=>chunk.writeFloatLE(v,at+k*4));
      if(joint.parent!==undefined)chunk.writeInt32LE(joint.parent,at+12);
      joint.rotation?.forEach((v,k)=>chunk.writeFloatLE(v,at+16+k*4));
      joint.translation?.forEach((v,k)=>chunk.writeFloatLE(v,at+32+k*4));
      if(joint.w!==undefined)chunk.writeFloatLE(joint.w,at+44);
    }
  }
  return chunk;
}
export function g1m({start=0,indices=[0,1,2,0,2,3],positions=null,primitive=3,positionType=2,stride=32,normalOffset=12,uvOffset=24,indexBits=16,
  skeleton=0,skeletonVersion=32,mapping=null,jointOverrides={},palettes=0,textureStages=0,materials=0,sockets=0,paletteIndex=0,materialIndex=0,groupIndex=0,submeshFlags=0,params=null,stageIndices=null,stageTypes=null,blend=false,jointValue=0,jointType=5,jointLayer=0,extraBlend=false,extraJointOnly=false,jointOnlyValue=0,extraWeightValues=null,extraWeightOffset=32,submeshes=null,weightValues=[1,0,0,0],weightType=3,extraWeightLayer=1,extraJointLayer=1,mixedUV=false,meshGroups=null,meshGroupList1=null,coll=null,nuno=null,clothStreams=false,clothIndexTypes=[5,5,5,5],clothIndexValues=null,clothDeform=false,tangentOffset=null,uv1Offset=null,g1mm=null}={}) {
  if(clothStreams){
    positionType=3;
    normalOffset=16;
    uvOffset=32;
    stride=clothIndexTypes.some(type=>type===7)?120:104;
  }
  if(blend && stride<48)stride=48;
  if(blend && extraWeightOffset+16>stride)stride=extraWeightOffset+16;
  if(tangentOffset!==null && stride<tangentOffset+16)stride=tangentOffset+16;
  if(uv1Offset!==null && stride<uv1Offset+8)stride=uv1Offset+8;
  const pts=positions??[[0,0,0],[1,0,0],[1,1,0],[0,1,0]];
  const pointCount=pts.length;
  let vertex=b((start+pointCount)*stride);
  pts.forEach((p,i)=>{const at=(i+start)*stride;
    p.forEach((v,j)=>{if(positionType===11)vertex.writeUInt16LE(v?0x3c00:0,at+2*j);else vertex.writeFloatLE(v,at+4*j);});
    if(clothStreams){
      vertex.writeFloatLE(1,at+12); // Anchor with zero second control weights.
      if(clothDeform){
        vertex.writeFloatLE(0,at+12);
        for(let k=0;k<3;k++)vertex.writeFloatLE(k===0?1:0,at+k*4);
        vertex.writeFloatLE(1,at+40);
        vertex.writeFloatLE(1,at+60);vertex.writeFloatLE(-1,at+64);
        vertex.writeFloatLE(1,at+72);vertex.writeFloatLE(-1,at+76);
      }
      if(clothIndexValues)for(let layer=0;layer<4;layer++){
        const wide=stride===120, offset=88+layer*(wide?8:4), type=clothIndexTypes[layer];
        for(let k=0;k<4;k++){
          const value=(typeof clothIndexValues==="function"?clothIndexValues(i):clothIndexValues)[layer][k];
          if(type===7)vertex.writeUInt16LE(value,at+offset+k*2);
          else vertex.writeUInt8(value,at+offset+k);
        }
      }
    }
    if(normalOffset+12<=stride)vertex.writeFloatLE(1,at+normalOffset+8);
    if(uvOffset+8<=stride){vertex.writeFloatLE(p[0],at+uvOffset);vertex.writeFloatLE(p[1],at+uvOffset+4);}
    // Verified tangent-frame shape: xyz unit and orthogonal to the (0,0,1)
    // normal, w = +/-1 handedness. The second UV stays in [0,1] and differs
    // from layer 0.
    if(tangentOffset!==null&&tangentOffset+16<=stride){
      const tan=[[1,0,0,1],[0,1,0,1],[-1,0,0,-1],[0,-1,0,-1]][i];
      for(let k=0;k<4;k++)vertex.writeFloatLE(tan[k],at+tangentOffset+k*4);
    }
    if(uv1Offset!==null&&uv1Offset+8<=stride){vertex.writeFloatLE(0.25+p[0]*0.5,at+uv1Offset);vertex.writeFloatLE(0.75-p[1]*0.5,at+uv1Offset+4);}
    if(blend)for(let k=0;k<4;k++)vertex.writeFloatLE(weightValues[k],at+32+k*4);
    if(blend && extraWeightValues)for(let k=0;k<4;k++)vertex.writeFloatLE(extraWeightValues[k],at+extraWeightOffset+k*4);
  });
  if(mixedUV){
    const duplicate=Buffer.from(vertex);
    for(let i=0;i<pointCount;i++)duplicate.writeFloatLE(NaN,(start+i)*stride+uvOffset);
    vertex=cat(vertex,duplicate);
  }
  const vertexCount=(start+pointCount)*(mixedUV?2:1);
  const jointStride=jointType===7||extraJointOnly?8:4;
  const jointData=blend?Buffer.from(Array.from({length:(start+pointCount)*jointStride},(_,i)=>{
    const slot=i%jointStride;
    if(slot===0)return jointValue;
    if(extraJointOnly && slot===4)return jointOnlyValue;
    return 0;
  })):null;
  if(blend && jointType===7)for(let i=0;i<start+pointCount;i++)jointData.writeUInt16LE(jointValue,i*jointStride);
  const vbRecord=blend
    ?cat(u32(0),u32(stride),u32(vertexCount),u32(0),vertex,u32(0),u32(jointStride),u32(start+pointCount),u32(0),jointData)
    :cat(u32(0),u32(stride),u32(vertexCount),u32(0),vertex);
  const vb=section(0x10004,cat(u32(blend?2:1),vbRecord));
  const attr=(offset,type,semantic,layer=0,ref=0)=>{const x=b(8);x.writeUInt16LE(ref,0);x.writeUInt16LE(offset,2);x.writeUInt16LE(type,4);x[6]=semantic;x[7]=layer;return x;};
  const layout=section(0x10005,clothStreams
    ?cat(u32(1),u32(1),u32(0),u32(10),attr(0,3,0),attr(16,3,3),attr(32,1,5),
      attr(40,3,1),attr(56,3,7),attr(72,3,10,1),
      attr(88,clothIndexTypes[0],2),attr(stride===120?96:92,clothIndexTypes[1],4),
      attr(stride===120?104:96,clothIndexTypes[2],11),attr(stride===120?112:100,clothIndexTypes[3],5,5))
    :blend
    ?cat(u32(1),u32(2),u32(0),u32(1),u32(5+(extraBlend?2:0)+(extraJointOnly?1:0)),attr(0,positionType,0),attr(normalOffset,2,3),attr(uvOffset,1,5),attr(32,weightType,1),attr(0,jointType,2,jointLayer,1),
      extraBlend?[attr(extraWeightOffset,weightType,1,extraWeightLayer),attr(0,5,2,extraJointLayer,1)]:[],
      extraJointOnly?[attr(4,5,2,extraJointLayer,1)]:[])
    :cat(u32(1),u32(1),u32(0),u32(3+(tangentOffset!==null?1:0)+(uv1Offset!==null?1:0)),attr(0,positionType,0),attr(normalOffset,2,3),attr(uvOffset,1,5),
      tangentOffset!==null?attr(tangentOffset,3,6):[],uv1Offset!==null?attr(uv1Offset,1,5,1):[]));
  const extra=[];
  if(sockets)extra.push(section(0x10001,cat(u32(sockets),b(sockets*64))));
  const groups=Array.isArray(materials)?materials:Array.from({length:materials||(textureStages?1:0)},(_,i)=>
    i===0?(Array.isArray(textureStages)?textureStages:Array.from({length:textureStages},(_,j)=>j)):[]);
  if(groups.length) {
    let stageOrdinal=0;
    const records=groups.map(ids=>{
      const stages=ids.map(id=>{const i=stageOrdinal++,x=b(12);x.writeUInt16LE(stageIndices?.[i]??id,0);x.writeUInt16LE(stageTypes?.[i]??1,4);return x;});
      return cat(u32(0x100),u32(ids.length),u32(0),u32(0),stages);
    });
    extra.push(section(0x10002,cat(u32(groups.length),records)));
  }
  const maps=Array.isArray(palettes)?palettes:Array.from({length:palettes},(_,i)=>[i]);
  if(maps.length) {
    let id=0;
    const records=maps.map(joints=>cat(u32(joints.length),joints.map(joint=>
      cat(u32(id++),u32(0),u32(joint)))));
    extra.push(section(0x10006,cat(u32(maps.length),records)));
  }
  if(params!==null)extra.push(section(0x10003,params));
  if(meshGroups) {
    const records=meshGroups.map(group=>{
      const name=b(12);name.write(group.name??"",0,"ascii");
      const indices=group.indices??[];
      return cat(name,u32(0),u32(group.kind??0),u32(group.externalID??0xFFFFFFFF),u32(indices.length),indices.map(u32));
    });
    const first=meshGroupList1??meshGroups.length;
    extra.push(section(0x10009,cat(u32(1),u32(0),u32(0),u32(0),u32(first),u32(meshGroups.length-first),u32(0),u32(0),u32(0xFFFFFFFF),u32(0),records)));
  }
  const idx=b(indices.length*indexBits/8);
  indices.forEach((v,i)=>indexBits===8?idx.writeUInt8(v,i):indexBits===16?idx.writeUInt16LE(v,i*2):idx.writeUInt32LE(v,i*4));
  const padded=cat(idx,b((4-idx.length%4)%4));
  const ib=section(0x10007,cat(u32(1),u32(indices.length),u32(indexBits),u32(0),padded));
  const subRecords=submeshes??[{paletteIndex,materialIndex,primitives:[{primitive,vertexStart:start,vertexCount:pointCount,indexStart:0,indexCount:indices.length}]}];
  const subs=section(0x10008,cat(u32(subRecords.length),subRecords.map(s=>cat(
    u32(s.flags??submeshFlags),u32(0),u32(s.paletteIndex??paletteIndex),u32(0),u32(0),u32(s.groupIndex??groupIndex),u32(s.materialIndex??materialIndex),u32(0),u32(s.primitives.length),
    s.primitives.map(p=>cat(u32(p.primitive??3),u32(p.vertexStart??start),u32(p.vertexCount??4),u32(p.indexStart??0),u32(p.indexCount??indices.length)))
  ))));
  const sections=cat(vb,layout,ib,subs,extra),geo=b(48);geo.write("GM1G5400");geo.writeUInt32LE(48+sections.length,8);
  geo.writeUInt32LE(4+extra.length,44);
  const mmChunk=(()=>{
    if(!g1mm)return b(0);
    const chunk=b(16+g1mm.length*64);
    chunk.write("MM1G0020",0);chunk.writeUInt32LE(chunk.length,8);chunk.writeUInt32LE(g1mm.length,12);
    g1mm.forEach((matrix,index)=>matrix.forEach((value,element)=>chunk.writeFloatLE(value,16+index*64+element*4)));
    return chunk;
  })();
  const header=b(24);header.write("_M1G9300");header.writeUInt32LE(24,12);
  header.writeUInt32LE((skeleton?1:0)+1+(g1mm?1:0)+(Array.isArray(coll)?coll.length:coll?1:0)+(Array.isArray(nuno)?nuno.length:nuno?1:0),20);
  const out=cat(header,skeleton?skeletonSection(skeleton,mapping,skeletonVersion,jointOverrides):b(0),mmChunk,geo,sections,
    ...(coll?(Array.isArray(coll)?coll:[coll]):[]).map(c=>Buffer.from(c)),
    ...(nuno?(Array.isArray(nuno)?nuno:[nuno]):[]).map(c=>Buffer.from(c)));
  out.writeUInt32LE(out.length,8);return out;
}

// Synthetic LLOC (COLL) chunk. sets is a list of {usage, entries}; an entry
// is {type, boneId, scale, matrix, color, childSetId, unknown} with the
// surveyed defaults. No game data is embedded.
export function collFixture({sets=[{usage:1,entries:[{}]}],version="4100",objectCount=1,unknown1=0x00020001,dataSize=null}={}) {
  const body=cat(u32(sets.length),sets.map(set=>cat(u32(set.usage),u32(set.entries.length),
    set.entries.map(entry=>cat(i32(entry.type??5),i32(entry.boneId??0),i32(entry.childSetId??-1),i32(entry.unknown??0),
      ...(entry.scale??[1,2,1,0]).map(f32),
      ...(entry.matrix??[1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]).map(f32),
      u32(entry.color??0x00ff00ff),u32(0),u32(0),u32(0))))));
  // 24 header bytes before the body: the body starts with the set count.
  const size=24+body.length;
  return cat(bytes("LLOC"),bytes(version),u32(size),u32(objectCount),u32(unknown1),u32(dataSize??size-16),body);
}

// Synthetic ONUN (NUNO) chunk from sections [{type, subs:[Buffer]}].
export function nunoFixture({version="5300",sections=[]}={}) {
  const body=cat(sections.map(section=>{
    const content=cat(section.subs);
    // Version 5300 NUNO5 sections carry one extra header word after the
    // sub-section count before the first entry (verified on the FSR corpus:
    // the entry walk tiles all 126 NUNO5 sections exactly with it).
    const extra=section.type===0x00030005&&version.charCodeAt(0)>=0x35?u32(0):Buffer.alloc(0);
    return cat(u32(section.type),u32(12+extra.length+content.length),u32(section.subs.length),extra,content);
  }));
  return cat(bytes("ONUN"),bytes(version),u32(16+body.length),u32(sections.length),body);
}


// Synthetic NUNO5 entry with a configurable number of control points.
export function wideClothIndices(vertex=0){
  return [[398-vertex,1,2,3],[4,5,6,7],[8,9,10,11],[12,13,14,15]];
}
export function clothNunoFixture(count=399){
  const entry=Buffer.alloc(36+52+count*44);
  entry.writeUInt32LE(1,8); // One LOD.
  entry.writeUInt32LE(count,36);
  entry.writeUInt32LE(4,36+48); // Offset from the offset word to the points.
  for(let i=0;i<count;i++){
    const at=36+52+i*44;
    // The last four points form a square for the wide-index browser fixture.
    const corner=count===399?({398:[0,0],397:[1,0],396:[1,1],395:[0,1]})[i]:null;
    entry.writeFloatLE(corner?corner[0]:i,at);
    entry.writeFloatLE(corner?corner[1]:i%3,at+4);
    entry.writeFloatLE(1,at+20);
  }
  return nunoFixture({sections:[{type:0x30005,subs:[entry]}]});
}

// Combine single-entry synthetic G1T fixtures into one container.
export function g1tCollection(...files){
  if(!files.length)throw new Error("At least one fixture is required.");
  const header=Buffer.alloc(Math.max(32,28+files.length*4)),blocks=files.map(f=>f.subarray(36));
  files[0].copy(header,0,0,32);
  header.writeUInt32LE(header.length,12);header.writeUInt32LE(files.length,16);
  let offset=files.length*4;
  const offsets=files.map((_,i)=>{const at=u32(offset);offset+=blocks[i].length;return at;});
  const out=cat(header,offsets,blocks);out.writeUInt32LE(out.length,8);return out;
}

// Synthetic Ogg packets for exercising the sound-bank UI without game data.
export function ktsrFixture(count=1){
  const crc=page=>{
    let value=0;
    for(let i=0;i<page.length;i++){
      value^=(i>=22&&i<26?0:page[i])<<24;
      for(let bit=0;bit<8;bit++)value=(value&0x80000000)?(value<<1)^0x04c11db7:value<<1;
    }
    return value>>>0;
  };
  const page=(seq,flags,packets)=>{
    const out=Buffer.alloc(27+packets.length+packets.reduce((n,p)=>n+p.length,0));
    out.write("OggS");out[5]=flags;out.writeUInt32LE(123,14);out.writeUInt32LE(seq,18);
    out[26]=packets.length;let at=27+packets.length;
    packets.forEach((packet,i)=>{out[27+i]=packet.length;packet.copy(out,at);at+=packet.length;});
    out.writeUInt32LE(crc(out),22);return out;
  };
  const id=Buffer.alloc(30);id[0]=1;id.write("vorbis",1);id[11]=1;
  id.writeUInt32LE(48000,12);id[28]=0xb8;id[29]=1;
  const comment=Buffer.from([3,...Buffer.from("vorbis"),0,0,0,0,0,0,0,0,1]);
  const setup=Buffer.concat([Buffer.from([5]),Buffer.from("vorbis"),Buffer.alloc(8)]);
  const ogg=Buffer.concat([page(0,2,[id]),page(1,0,[comment,setup]),page(2,4,[Buffer.alloc(8)])]);
  for(let i=0;i<Math.min(256,ogg.length);i++)ogg[i]^=i&255;
  const block=Buffer.alloc(32);block.write("KOVS");block.writeUInt32LE(ogg.length,4);
  const parts=[];for(let i=0;i<count;i++)parts.push(block,ogg);
  const header=Buffer.alloc(0x60);header.write("KTSR");
  const size=header.length+parts.reduce((n,p)=>n+p.length,0);
  header.writeUInt32LE(size,0x18);header.writeUInt32LE(size,0x1c);
  return Buffer.concat([header,...parts]);
}


const align16=n=>(n+15)&~15;
export const G1MX_PATH="Plugins\\FieldEditor4\\LAND\\s999-cmn-gim\\MHE_TMD4\\set\\obj-cmn.g1mx";

function outer(pathText=G1MX_PATH,{magic="M1GK",version=0x03030303,headerSize=16,textLength=null}={}){
  const text=Buffer.from(pathText,"ascii");
  return cat(Buffer.from(magic),u32(version),u32(headerSize),u32(textLength??text.length),text);
}
// Build a pack from complete G1M model byte strings. Every structural field can
// be overridden so one invariant can be broken per test.
export function g1mx(models,{pathText=G1MX_PATH,vertexBytes=0,unknown10=0,reserved14=0,outer:outerOptions={},
  blockSize=null,fxmgSize=0x18,fxmgVersion="1000",mxmgVersion="0000",mxmgSize=null,
  offsets=null,count=null,trailing=Buffer.alloc(0)}={}){
  const head=outer(pathText,outerOptions), pad=align16(head.length)-head.length;
  const dataOffset=head.length+pad;
  const n=count??models.length, tableEnd=16+4*n;
  const real=[];let at=tableEnd;
  for(const model of models){real.push(at);at+=model.length;}
  const table=offsets??real;
  const mxmgBody=cat(Buffer.from("MXMG"+mxmgVersion),u32(mxmgSize??at),u32(n),...table.slice(0,n).map(u32),...models);
  const fxm=cat(Buffer.from("FXMG"+fxmgVersion),u32(fxmgSize),u32(vertexBytes),u32(unknown10),u32(reserved14));
  const xm=cat(Buffer.from("XM1G2000"),u32(blockSize??(16+fxm.length+mxmgBody.length)),u32(0x10),fxm,mxmgBody,trailing);
  const file=cat(head,Buffer.alloc(pad),xm);
  return {bytes:file,dataOffset,mxmgOffset:dataOffset+16+fxm.length,offsets:table};
}
