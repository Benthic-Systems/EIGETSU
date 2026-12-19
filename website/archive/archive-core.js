// SPDX-License-Identifier: GPL-3.0-only
export const LIMITS={image:8*1024*1024,total:64*1024*1024,count:200,backup:90*1024*1024};

export function publicURL(value){
  if(typeof value!=="string"||value.length>2048)throw new Error("Enter a public HTTPS URL.");
  let url;
  try{url=new URL(value);}catch{throw new Error("Enter a public HTTPS URL.");}
  const host=url.hostname.toLowerCase();
  const ip=/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  const privateIP=ip&&(+ip[1]===0||+ip[1]===10||+ip[1]===127||+ip[1]>=224||
    (+ip[1]===169&&+ip[2]===254)||(+ip[1]===172&&+ip[2]>=16&&+ip[2]<=31)||
    (+ip[1]===192&&+ip[2]===168)||(+ip[1]===100&&+ip[2]>=64&&+ip[2]<=127));
  if(url.protocol!=="https:"||url.username||url.password||url.port||!host.includes(".")||
      host.startsWith("[")||host==="localhost"||host.endsWith(".localhost")||
      host.endsWith(".local")||host.endsWith(".internal")||privateIP){
    throw new Error("Use a public HTTPS URL without credentials or a custom port.");
  }
  return url.href;
}
function text(value,max,fallback=""){
  return typeof value==="string"?value.trim().slice(0,max)||fallback:fallback;
}
export function imageType(bytes){
  const b=bytes;
  if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return "image/png";
  if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return "image/jpeg";
  if(b.length>=6&&String.fromCharCode(...b.slice(0,6)).match(/^GIF8[79]a$/))return "image/gif";
  if(b.length>=12&&String.fromCharCode(...b.slice(0,4))==="RIFF"&&
      String.fromCharCode(...b.slice(8,12))==="WEBP")return "image/webp";
  throw new Error("Only PNG, JPEG, GIF and WebP images are supported.");
}
export async function makeRecord(blob,metadata,expectedHash=null){
  if(!blob||!Number.isSafeInteger(blob.size)||blob.size<1||blob.size>LIMITS.image)
    throw new Error("Each image must be at most 8 MiB.");
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const mime=imageType(bytes);
  if(!globalThis.crypto?.subtle)throw new Error("Secure browser storage requires HTTPS or localhost.");
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  const sha256=Array.from(digest,n=>n.toString(16).padStart(2,"0")).join("");
  if(expectedHash&&sha256!==expectedHash.toLowerCase())throw new Error("Image hash does not match the catalog.");
  const sourcePage=publicURL(metadata.sourcePage);
  const imageUrl=metadata.imageUrl?publicURL(metadata.imageUrl):"";
  const filename=text(metadata.filename,255,"image");
  return {sha256,filename,name:text(metadata.name,160,filename),category:text(metadata.category,80,"Other"),
    character:text(metadata.character,80),sourcePage,imageUrl,mime,size:bytes.length,
    addedAt:typeof metadata.addedAt==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(metadata.addedAt)&&
      Number.isFinite(Date.parse(metadata.addedAt))?metadata.addedAt:new Date().toISOString(),blob:new Blob([bytes],{type:mime})};
}
export async function fetchImage(value,fetcher=globalThis.fetch){
  const url=publicURL(value);
  let response;
  try{response=await fetcher(url,{mode:"cors",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});}
  catch{throw new Error("The source did not allow a direct browser request. Save the image yourself and import the file.");}
  if(!response.ok)throw new Error("The image request returned HTTP "+response.status+".");
  if(Number(response.headers.get("content-length"))>LIMITS.image){
    await response.body?.cancel();throw new Error("The image exceeds 8 MiB.");
  }
  if(!response.body?.getReader)throw new Error("This browser cannot read the image response safely.");
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
    for(;;){
      const {done,value:chunk}=await reader.read();if(done)break;
      size+=chunk.byteLength;
      if(size>LIMITS.image){await reader.cancel();throw new Error("The image exceeds 8 MiB.");}
      chunks.push(chunk);
    }
  }finally{reader.releaseLock();}
  return new Blob(chunks);
}
export function createArchiveStore(factory){
  if(arguments.length===0){try{factory=globalThis.indexedDB;}catch{factory=null;}}
  function open(){
    return new Promise((resolve,reject)=>{
      if(!factory){reject(new Error("Browser storage is unavailable."));return;}
      let request;
      try{request=factory.open("eigetsu-image-archive-v1",1);}catch(error){reject(error);return;}
      request.onupgradeneeded=()=>request.result.createObjectStore("images",{keyPath:"sha256"});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error||new Error("Unable to open browser storage."));
      request.onblocked=()=>reject(new Error("Browser storage is blocked."));
    });
  }
  async function transaction(mode,run){
    const db=await open();
    return new Promise((resolve,reject)=>{
      let tx,result,reason;
      try{
        tx=db.transaction("images",mode);
        const store=tx.objectStore("images");
        const fail=error=>{reason=error;try{tx.abort();}catch{}};
        run(store,value=>{result=value;},fail);
        tx.oncomplete=()=>{db.close();resolve(result);};
        tx.onabort=()=>{db.close();reject(reason||tx.error||new Error("Storage transaction failed."));};
        tx.onerror=()=>{};
      }catch(error){try{tx?.abort();}catch{}db.close();reject(error);}
    });
  }
  return {
    list(){return transaction("readonly",(store,done)=>{
      const r=store.getAll();r.onsuccess=()=>done(r.result);
    });},
    add(records){return transaction("readwrite",(store,done,fail)=>{
      const r=store.getAll();r.onsuccess=()=>{
        try{
          const existing=r.result,seen=new Set(existing.map(x=>x.sha256));
          let total=existing.reduce((n,x)=>n+x.size,0),count=existing.length,added=0;
          for(const item of records){
            if(seen.has(item.sha256))continue;
            if(count>=LIMITS.count||total+item.size>LIMITS.total)throw new Error("Local archive limit reached.");
            seen.add(item.sha256);count++;total+=item.size;added++;store.put(item);
          }
          done({added,skipped:records.length-added});
        }catch(error){fail(error);}
      };
    });},
    remove(hash){return transaction("readwrite",(store,done)=>{store.delete(hash);done(true);});}
  };
}
function toBase64(bytes){
  let s="";
  for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return btoa(s);
}
export async function exportBackup(records){
  if(records.length>LIMITS.count||records.reduce((n,r)=>n+r.size,0)>LIMITS.total)
    throw new Error("Archive exceeds the backup limit.");
  const items=[];
  for(const r of records){
    const {blob,...metadata}=r;
    items.push({...metadata,data:toBase64(new Uint8Array(await blob.arrayBuffer()))});
  }
  return new Blob([JSON.stringify({version:1,items})],{type:"application/json"});
}
export async function importBackup(blob){
  if(blob.size>LIMITS.backup)throw new Error("Backup exceeds the size limit.");
  let data;
  try{data=JSON.parse(await blob.text());}catch{throw new Error("Invalid archive backup.");}
  if(data?.version!==1||!Array.isArray(data.items)||data.items.length>LIMITS.count)
    throw new Error("Unsupported archive backup.");
  const records=[];let total=0;
  for(const item of data.items){
    if(!item||typeof item.data!=="string"||item.data.length>Math.ceil(LIMITS.image/3)*4||
        typeof item.sha256!=="string"||!/^[0-9a-f]{64}$/.test(item.sha256))
      throw new Error("Invalid backup entry.");
    let raw;
    try{raw=atob(item.data);}catch{throw new Error("Invalid backup image data.");}
    total+=raw.length;if(total>LIMITS.total)throw new Error("Backup exceeds the size limit.");
    const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    records.push(await makeRecord(new Blob([bytes]),item,item.sha256));
  }
  return records;
}
