// SPDX-License-Identifier: GPL-3.0-only
// Local-only importer for the approved artist-authored Iori prototype JSON.
export const APPROVED_SOURCE_PROFILES = Object.freeze([
  Object.freeze({version:"v1",meshes:"760c5a17ee989104e65cd2d0dc2e9f9b6d0ad1002ed9e7a953c660e548f248db",transforms:"af0cd9492da82c4ee703dfe6aad2167eecc5075de065594e26a1caadc9123bdf",neutralCredit:"Benthic Systems",npCredit:"黑盒 (@blackbox404)"}),
  Object.freeze({version:"v2",meshes:"e2f44fa71a0419918f90a726ebf99f4c34d6cb872c724382b170c237cd00cd34",transforms:"cf5542d42f98dd617f66c747cce9c722da7a66ee49d7e7621f61ea979f104808",neutralCredit:"Benthic Systems",npCredit:"黑盒 (@blackbox404)"})
]);
export const APPROVED_SOURCE_HASHES=APPROVED_SOURCE_PROFILES[0];
export const APPROVED_INPUT_LIMIT = 10 * 1024 * 1024;
const poseKeys=["01 - Neutral (Edited)","02 - Noble Phantasm (Edit)"];
const propDefs=[
  ["prop-a","Long Scabbard",/^Long \| Scabbard(?: #|$)/],
  ["prop-b","Short Scabbard",/^Short \| Scabbard(?: #|$)/],
  ["prop-c","Long Sword",/^Long \| (?:Guard|Hilt|Fittings|Blade)(?: #|$)/],
  ["prop-d","Short Sword",/^Short \| (?:Guard|Hilt|Fittings|Blade)(?: #|$)/]
];
const fail=reason=>({ok:false,reason});
const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).sort().join("|")===keys.slice().sort().join("|");
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const hash=async bytes=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(n=>n.toString(16).padStart(2,"0")).join("");
function validateAndBuild(meshSource,transformSource){
  if(!exact(meshSource,[...poseKeys,"_meta"])||!exact(meshSource._meta,["coord","bounds","format"]))return fail("Unknown approved mesh JSON schema.");
  if(!exact(transformSource,["neutral","np"]))return fail("Unknown approved transform JSON schema.");
  const poses=[];
  for(let pi=0;pi<2;pi++){
    const key=poseKeys[pi],pose=meshSource[key],transforms=transformSource[pi?"np":"neutral"];
    if(!exact(pose,["scene","meshes","count"])||pose.count!==54||!Array.isArray(pose.meshes)||pose.meshes.length!==54||typeof pose.scene!=="string")return fail("Approved pose must contain exactly 54 mesh records.");
    if(!Array.isArray(transforms)||transforms.length!==4)return fail("Each pose needs four approved prop transform records.");
    const suffix=pi?".001":"";
    const wanted=["Long | Scabbard - FSR"+suffix,"Short | Scabbard - FSR"+suffix,"Long | Sword - FSR"+suffix,"Short | Sword - FSR"+suffix];
    if(transforms.some((tr,i)=>!exact(tr,["name","world_matrix","evaluated_scale","local_scale","parent_bone"])||tr.name!==wanted[i]||typeof tr.parent_bone!=="string"||!tr.parent_bone||!Array.isArray(tr.world_matrix)||tr.world_matrix.length!==4||!tr.world_matrix.every(row=>Array.isArray(row)&&row.length===4&&row.every(finite))||!Array.isArray(tr.local_scale)||tr.local_scale.length!==3||!tr.local_scale.every(finite)||!Array.isArray(tr.evaluated_scale)||tr.evaluated_scale.length!==3||!tr.evaluated_scale.every(finite)))return fail("Approved prop transform identity or metadata is malformed.");
    const seen=new Set(), groups=[[],[],[],[],[],[]];let vertices=0,triangles=0;
    for(const mesh of pose.meshes){
      if(!exact(mesh,["name","color","tag","v","t"])||typeof mesh.name!=="string"||!mesh.name||seen.has(mesh.name)||typeof mesh.color!=="string"||!/^#[0-9a-f]{6}$/i.test(mesh.color)||!Array.isArray(mesh.v)||!Array.isArray(mesh.t)||!mesh.v.length||mesh.v.length%3||!mesh.t.length||mesh.t.length%3||!mesh.v.every(finite)||!mesh.t.every(Number.isSafeInteger))return fail("Mesh identity, finite XYZ values, or triangle shape is invalid.");
      seen.add(mesh.name);const vc=mesh.v.length/3;if(mesh.t.some(i=>i<0||i>=vc))return fail("Triangle index is outside its mesh vertex bounds.");
      let group=-1;
      if(mesh.tag==="body")group=0;
      else if(mesh.tag==="prop"){
        for(let i=0;i<propDefs.length;i++)if(propDefs[i][2].test(mesh.name)){group=i+1;break;}
        if(group<0&&/^Long \| Charm #510(?:\.001)?$/.test(mesh.name))group=5;
        if(group<0)return fail("Unknown prop mesh identity; refusing to infer its attachment.");
      }else return fail("Unknown mesh classification.");
      groups[group].push(mesh);vertices+=vc;triangles+=mesh.t.length/3;
      if(vertices>2_000_000||triangles>2_000_000)return fail("Approved geometry exceeds aggregate limits.");
    }
    if(groups[0].length!==43||groups[1].length!==1||groups[2].length!==1||groups[3].length!==4||groups[4].length!==4||groups[5].length!==1)return fail("Approved mesh identities do not match the reviewed grouping.");
    poses.push({id:pi?"pose-np":"pose-neutral",label:pi?"NP":"Neutral",groups,vertices,triangles,
      swordParentBone:transforms[2].parent_bone,swordObjectId:transforms[2].name,charmMeshId:groups[5][0].name});
  }
  return {ok:true,poses};
}
function buildPart(id,kind,label,meshes){
  let vertexCount=0,indexCount=0;for(const m of meshes){vertexCount+=m.v.length/3;indexCount+=m.t.length;}
  const positions=new Float32Array(vertexCount*3),indices=new Uint32Array(indexCount);let vo=0,io=0;
  const meshRanges=[];
  for(const m of meshes){
    meshRanges.push({firstVertex:vo,vertices:m.v.length/3,firstIndex:io,indices:m.t.length});
    positions.set(m.v,vo*3);for(const index of m.t)indices[io++]=index+vo;vo+=m.v.length/3;}
  const normals=new Float32Array(positions.length);
  for(let i=0;i<indices.length;i+=3){const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;const ax=positions[b]-positions[a],ay=positions[b+1]-positions[a+1],az=positions[b+2]-positions[a+2],bx=positions[c]-positions[a],by=positions[c+1]-positions[a+1],bz=positions[c+2]-positions[a+2],nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;for(const j of [a,b,c]){normals[j]+=nx;normals[j+1]+=ny;normals[j+2]+=nz;}}
  for(let i=0;i<normals.length;i+=3){const l=Math.hypot(normals[i],normals[i+1],normals[i+2])||1;normals[i]/=l;normals[i+1]/=l;normals[i+2]/=l;}
  return {id,kind,label,meshRanges,position:[0,0,0],scale:[1,1,1],geometry:{positions,normals,uvs:new Float32Array(vertexCount*2),indices}};
}
export async function importApprovedIoriFiles(files){
  try{
    if(!Array.isArray(files)||files.length!==2)return fail("Select exactly iori-meshes.json and approved-mount-transforms.json.");
    const byName=new Map(files.map(f=>[f.name,f]));const mf=byName.get("iori-meshes.json"),tf=byName.get("approved-mount-transforms.json");
    if(!mf||!tf||byName.size!==2)return fail("Select exactly iori-meshes.json and approved-mount-transforms.json.");
    if(mf.size>APPROVED_INPUT_LIMIT||tf.size>APPROVED_INPUT_LIMIT)return fail("Approved JSON file exceeds the 10 MiB local input cap.");
    const [mb,tb]=await Promise.all([mf.arrayBuffer(),tf.arrayBuffer()]);
    const [meshHash,transformHash]=await Promise.all([hash(mb),hash(tb)]);
    const profile=APPROVED_SOURCE_PROFILES.find(p=>p.meshes===meshHash&&p.transforms===transformHash);
    if(!profile)return fail("The selected files do not match one complete approved source profile.");
    const dec=new TextDecoder("utf-8",{fatal:true});const m=JSON.parse(dec.decode(mb)),t=JSON.parse(dec.decode(tb));
    const checked=validateAndBuild(m,t);if(!checked.ok)return checked;
    const poseScenes=checked.poses.map(p=>({kind:"approved-iori-scene/1",poseId:p.id,mode:"model",evidence:"User-approved local artist-authored prototype geometry. Approximate sizing; native mounting semantics unknown.",
      attachmentSource:Object.freeze({meshSha256:meshHash,transformSha256:transformHash,swordParentBone:p.swordParentBone,swordObjectId:p.swordObjectId,charmMeshId:p.charmMeshId}),
      parts:[buildPart("body","approved-body","Body",p.groups[0]),...propDefs.map((d,i)=>buildPart(d[0],"approved-prop",d[1],p.groups[i+1])),buildPart("prop-unassigned","unassigned-prop","Unassigned prop mesh",p.groups[5])]}));
    return {ok:true,profile:{version:profile.version,neutralCredit:profile.neutralCredit,npCredit:profile.npCredit},selectedFileCount:files.length,poses:poseScenes,aggregate:checked.poses.map(p=>({poseId:p.id,meshes:54,vertices:p.vertices,triangles:p.triangles}))};
  }catch{return fail("Local approved JSON could not be decoded or safely validated.");}
}
