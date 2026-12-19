// SPDX-License-Identifier: GPL-3.0-only
// Entirely synthetic G1 fixtures. No game data is embedded.
const b=(n)=>Buffer.alloc(n);
function u32(n){const x=b(4);x.writeUInt32LE(n);return x;}
function bytes(s){return Buffer.from(s,"ascii");}
function cat(...x){return Buffer.concat(x.flat());}
export function g1t({format=0x59,blocks,system=0,version="0600",widthExp=2,heightExp=2,platform=10,extra=0}={}) {
  if(!blocks)blocks=Buffer.from([0x00,0xf8,0xe0,0x07,0,0,0,0]);
  const hdr=b(32);hdr.write("GT1G"+version);hdr.writeUInt32LE(32,12);hdr.writeUInt32LE(1,16);hdr.writeUInt32LE(platform,20);
  const tex=b(8);tex[0]=0x10|system;tex[1]=format;tex[2]=(heightExp<<4)|widthExp;tex[7]=extra?1:0;
  const ext=extra?b(extra):b(0);if(extra)ext.writeUInt32LE(extra);
  const out=cat(hdr,u32(4),tex,ext,blocks);out.writeUInt32LE(out.length,8);return out;
}
function section(id,data){return cat(u32(id),u32(data.length+8),data);}
export function g1m({start=0,indices=[0,1,2,0,2,3],primitive=3,positionType=2,stride=32,normalOffset=12,uvOffset=24}={}) {
  const pts=[[0,0,0],[1,0,0],[1,1,0],[0,1,0]];
  const vertex=b((start+4)*stride);
  pts.forEach((p,i)=>{const at=(i+start)*stride;
    p.forEach((v,j)=>{if(positionType===11)vertex.writeUInt16LE(v?0x3c00:0,at+2*j);else vertex.writeFloatLE(v,at+4*j);});
    if(normalOffset+12<=stride)vertex.writeFloatLE(1,at+normalOffset+8);
    if(uvOffset+8<=stride){vertex.writeFloatLE(p[0],at+uvOffset);vertex.writeFloatLE(p[1],at+uvOffset+4);}
  });
  const vb=section(0x10004,cat(u32(1),u32(0),u32(stride),u32(start+4),u32(0),vertex));
  const attr=(offset,type,semantic)=>{const x=b(8);x.writeUInt16LE(offset,2);x.writeUInt16LE(type,4);x[6]=semantic;return x;};
  const layout=section(0x10005,cat(u32(1),u32(1),u32(0),u32(3),attr(0,positionType,0),attr(normalOffset,2,3),attr(uvOffset,1,5)));
  const idx=b(indices.length*2);indices.forEach((v,i)=>idx.writeUInt16LE(v,i*2));
  const padded=cat(idx,b((4-idx.length%4)%4));
  const ib=section(0x10007,cat(u32(1),u32(indices.length),u32(16),u32(0),padded));
  const sub=b(56);[0,0,0,0,0,0,0,0,0,primitive,start,4,0,indices.length].forEach((v,i)=>sub.writeUInt32LE(v,i*4));
  const subs=section(0x10008,cat(u32(1),sub));
  const sections=cat(vb,layout,ib,subs),geo=b(48);geo.write("GM1G5400");geo.writeUInt32LE(48+sections.length,8);
  geo.writeUInt32LE(4,44);
  const header=b(24);header.write("_M1G9300");header.writeUInt32LE(24,12);header.writeUInt32LE(1,20);
  const out=cat(header,geo,sections);out.writeUInt32LE(out.length,8);return out;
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
