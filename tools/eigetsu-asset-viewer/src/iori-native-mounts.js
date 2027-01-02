// SPDX-License-Identifier: GPL-3.0-only
import {multiply} from "./skeleton.js";
import {parseG1T,parseG1M,decodeTexture,computeNormals} from "./formats.js";

// The browser supplies all meshes and pixels, never the loopback pose service.
export function mountGeometry(g,w,o) {
  const a=multiply(w,o);
  if(!a.every(Number.isFinite)||!g?.positions?.length||!g?.indices?.length)throw Error("Invalid local geometry or frame.");
  const p=new Float32Array(g.positions.length);
  for(let i=0;i<p.length;i+=3){const [x,y,z]=g.positions.subarray(i,i+3);
    for(let j=0;j<3;j++)p[i+j]=a[j]*x+a[4+j]*y+a[8+j]*z+a[12+j];}
  const A=a[0],B=a[4],C=a[8],D=a[1],E=a[5],F=a[9],G=a[2],H=a[6],I=a[10];
  const cof=[E*I-F*H,F*G-D*I,D*H-E*G,C*H-B*I,A*I-C*G,B*G-A*H,B*F-C*E,C*D-A*F,A*E-B*D];
  const det=A*cof[0]+B*cof[1]+C*cof[2];if(Math.abs(det)<1e-8)throw Error("Degenerate mount.");
  const n=new Float32Array(p.length);
  if(g.normals?.length===p.length){
    for(let i=0;i<n.length;i+=3){const x=g.normals[i],y=g.normals[i+1],z=g.normals[i+2];
      for(let j=0;j<3;j++)n[i+j]=(cof[3*j]*x+cof[3*j+1]*y+cof[3*j+2]*z)/det;
      const len=Math.hypot(n[i],n[i+1],n[i+2])||1;for(let j=0;j<3;j++)n[i+j]/=len;}
  }else n.set(computeNormals(p,g.indices));
  return {positions:p,normals:n,uvs:g.uvs,indices:g.indices,index:g.index,hasUV:!!g.uvs,material:g.material};
}
export async function resolveMounts(rows,pose,worlds,get,bc7,live){
 if(rows.length!==11||new Set(rows.map(r=>r.id+":"+r.sub)).size!==11)throw Error("Mount set is incomplete.");
 const models=new Map(),meshes=[];let pixels=0;const imgs=new Map();
 for(const row of rows){
  if(!live())throw Error("Pose selection changed.");
  let model=models.get(row.id);if(!model){model=parseG1M(await get("g1m",row.id,row.sha));models.set(row.id,model);}
  const g=model.submeshes.find(s=>s.index===row.sub),[joint,offset]=row.poses[pose];
  if(!worlds[joint]||offset?.length!==16)throw Error("Unknown socket.");
  const mesh=mountGeometry(g,worlds[joint],offset);
  if(row.tex){const [id,hash,entry,slice,material]=row.tex;if(material!==g.material||!mesh.hasUV)throw Error("Unexpected mount texture assignment.");
   if(!imgs.has(id)){const t=parseG1T(await get("g1t",id,hash)),h=t.textures[entry];if(!h||h.width<1||h.height<1||(pixels+=h.width*h.height*4)>96*1024*1024)throw Error("Local mount texture budget exceeded.");
    let img=decodeTexture(t,entry,slice);if(img.compressed)img=bc7(img);if(!img?.rgba)throw Error("Mount texture failed to decode.");imgs.set(id,img);}
   mesh.nativeMapId=id;}
  meshes.push(mesh);
 }
 if(!live())throw Error("Pose selection changed.");
 return {meshes,imgs};
}
