// SPDX-License-Identifier: GPL-3.0-only
// Artistic follow weights from the private reference rig; not the game's cloth simulation.
export function clothFollowWeights(id,x,y,parent){
 const smooth=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v);};
 if([21,22,23,24].includes(id)){const j=id<23?9:10,a=smooth((87-y)/18),f=smooth((62-y)/19);return [[2,1-a],[j,a*(1-f)],[j+2,a*f]];}
 if(id===25){const a=.46*smooth((93-y)/35),l=smooth((x+11)/22);return [[2,1-a],[9,a*l],[10,a*(1-l)]];}
 if([35,36,37,38].includes(id))return [[parent,1]];
 throw Error("Unrecognized Iori cloth panel.");
}
export function applyClothFollow(id,positions,parent,deltas){
 const out=new Float32Array(positions.length);
 for(let i=0;i<out.length;i+=3){const x=positions[i],y=positions[i+1],z=positions[i+2];
  for(const [j,w] of clothFollowWeights(id,x,y,parent)){if(!w)continue;const a=deltas[j];if(!a)throw Error("Missing cloth follow joint.");
   for(let k=0;k<3;k++)out[i+k]+=w*(a[k]*x+a[4+k]*y+a[8+k]*z+a[12+k]);}}
 return out;
}
