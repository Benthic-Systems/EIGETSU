// SPDX-License-Identifier: GPL-3.0-only
// Serialize static geometry with independent OBJ position, UV and normal indices.
export function serializeOBJ(meshes) {
  let vertexBase=1,uvBase=1,normalBase=1;
  const parts=["# Static geometry exported locally from EIGETSU Asset Viewer\n"];
  for(const m of meshes) {
    parts.push("o submesh_"+m.index+"\n");
    const p=m.positions,n=m.normals,uv=m.uvs;
    for(let i=0;i<p.length;i+=3)parts.push("v "+p[i]+" "+p[i+1]+" "+p[i+2]+"\n");
    if(m.hasUV)for(let i=0;i<uv.length;i+=2)parts.push("vt "+uv[i]+" "+(1-uv[i+1])+"\n");
    for(let i=0;i<n.length;i+=3)parts.push("vn "+n[i]+" "+n[i+1]+" "+n[i+2]+"\n");
    for(let i=0;i<m.indices.length;i+=3) {
      const face=[0,1,2].map(j=>{
        const k=m.indices[i+j],v=vertexBase+k,normal=normalBase+k;
        return m.hasUV?v+"/"+(uvBase+k)+"/"+normal:v+"//"+normal;
      });
      parts.push("f "+face.join(" ")+"\n");
    }
    vertexBase+=p.length/3;normalBase+=n.length/3;
    if(m.hasUV)uvBase+=uv.length/2;
  }
  return parts.join("");
}
