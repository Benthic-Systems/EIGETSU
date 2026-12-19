// SPDX-License-Identifier: GPL-3.0-only
import {computeNormals} from "./formats.js";

// Original procedural examples. No game data is included.
function box(index,center,size,color,angle=0) {
  const [x,y,z]=center,[a,b,c]=size.map(v=>v/2),co=Math.cos(angle),si=Math.sin(angle);
  const raw=[[-a,-b,-c],[a,-b,-c],[a,b,-c],[-a,b,-c],[-a,-b,c],[a,-b,c],[a,b,c],[-a,b,c]];
  const verts=raw.map(([u,v,w])=>[x+u*co-v*si,y+u*si+v*co,z+w]);
  const faces=[[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[3,7,6,2],[0,1,5,4]];
  const p=[],uv=[],ind=[];
  for(const face of faces) {
    const k=p.length/3;for(const n of face)p.push(...verts[n]);
    uv.push(0,0,1,0,1,1,0,1);ind.push(k,k+1,k+2,k,k+2,k+3);
  }
  const positions=Float32Array.from(p),indices=Uint32Array.from(ind);
  return {index,positions,indices,normals:computeNormals(positions,indices),uvs:Float32Array.from(uv),hasUV:true,color};
}
export function demoModel() {
  // A lighter roof retains its silhouette against the preview's slate background.
  const red=[.82,.24,.15,1],dark=[.35,.40,.48,1],gold=[.89,.66,.31,1],m=[];
  const add=(p,s,c,a=0)=>m.push(box(m.length,p,s,c,a));
  for(const x of [-1.25,1.25]){
    add([x,0,0],[.24,2.65,.28],red);
    add([x,-1.28,0],[.34,.32,.38],dark);
    add([x,-1.08,0],[.30,.08,.34],gold);
  }
  add([0,.52,0],[3.5,.20,.26],red);
  add([0,.87,0],[.18,.56,.24],red);
  add([0,1.18,0],[3.75,.28,.34],red);
  add([0,1.40,0],[3.98,.13,.42],dark);
  for(const sign of [-1,1]) {
    add([sign*2.12,1.46,0],[.42,.13,.42],dark,sign*.19);
    add([sign*1.76,1.33,0],[.24,.08,.38],gold);
  }
  return {kind:"model",version:"Procedural",submeshes:m,chunkNames:[],warnings:[]};
}
export function demoTexture() {
  const width=256,height=256,rgba=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const row=Math.floor(y/24),xx=((x+(row%2)*16)%32)-16,yy=(y%24)-22;
    const ring=Math.abs(Math.hypot(xx,yy)-15)<1.5 || Math.abs(Math.hypot(xx,yy)-9)<1.3;
    const k=(y*width+x)*4;rgba.set(ring?[228,178,94,255]:[24+Math.floor(y/10),50+Math.floor(y/12),66+Math.floor(y/10),255],k);
  }
  return {kind:"demoTexture",version:"Procedural",textures:[{index:0,width,height,formatName:"RGBA8",mips:1,supported:true}],image:{width,height,rgba,format:"RGBA8"}};
}
