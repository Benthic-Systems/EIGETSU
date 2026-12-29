// SPDX-License-Identifier: GPL-3.0-only
// Hosted images must be same-site files under media/, with a catalog hash and size.
export const COLLECTION_KINDS=new Set(["official-media","in-game"]);
export const VERIFICATION_STATES=new Set(["verified","uncertain"]);

export function publicURL(value){
  if(typeof value!=="string"||value.length>2048)throw new Error("Invalid source URL.");
  let url;
  try{url=new URL(value);}catch{throw new Error("Invalid source URL.");}
  if(url.protocol!=="https:"||url.username||url.password)throw new Error("Invalid source URL.");
  return url.href;
}
function optionalString(value,name,max=240){
  if(value==null)return undefined;
  if(typeof value!=="string"||!value.trim()||value.length>max)throw new Error("Invalid "+name+".");
  return value;
}
function optionalKind(value){
  if(value==null)return undefined;
  if(!COLLECTION_KINDS.has(value))throw new Error("Invalid collection kind.");
  return value;
}
function optionalVerification(value){
  if(value==null)return undefined;
  if(!VERIFICATION_STATES.has(value))throw new Error("Invalid verification state.");
  return value;
}
function optionalStringList(value,name,maxItems=24,max=120){
  if(value==null)return undefined;
  if(!Array.isArray(value)||value.length>maxItems)throw new Error("Invalid "+name+".");
  for(const entry of value)optionalString(entry,name,max);
  return value;
}
export function hostedImagePath(value){
  if(typeof value!=="string"||!/^media\/[a-z0-9][a-z0-9._-]*\.(png|jpe?g|gif|webp)$/i.test(value))
    throw new Error("Hosted images must be raster files in media/.");
  return value;
}
export function imageType(bytes){
  if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return "image/png";
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg";
  if(bytes.length>=6&&/^GIF8[79]a$/.test(String.fromCharCode(...bytes.slice(0,6))))return "image/gif";
  if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&
      String.fromCharCode(...bytes.slice(8,12))==="WEBP")return "image/webp";
  throw new Error("Unsupported image format.");
}
export function collectionKindLabel(kind){
  return kind==="in-game"?"In-game":kind==="official-media"?"Official media":"Collection";
}
export function itemVerificationLabel(value){
  return value==="verified"?"Verified":"Uncertain";
}
function checkOptionalItemMetadata(item){
  optionalString(item.title,"title",200);
  optionalString(item.mediaType,"media type",80);
  optionalString(item.date,"date",64);
  optionalStringList(item.characters,"characters");
  if(item.sourceLink!=null)publicURL(item.sourceLink);
  optionalString(item.credits,"credits",280);
  optionalString(item.rights,"rights",280);
  optionalString(item.availability,"availability",280);
  optionalVerification(item.verification);
  optionalString(item.notes,"notes",400);
  if(item.synthetic!=null && typeof item.synthetic!=="boolean")throw new Error("Invalid synthetic flag.");
}
export function checkCatalog(catalog){
  if(!catalog||catalog.version!==1||typeof catalog.title!=="string"||!Array.isArray(catalog.items))
    throw new Error("Invalid image catalog.");
  publicURL(catalog.sourcePage);
  const kind=optionalKind(catalog.kind);
  optionalString(catalog.summary,"summary",400);
  const hashes=new Set();
  for(const item of catalog.items){
    if(!item||typeof item.name!=="string"||typeof item.filename!=="string"||
        typeof item.category!=="string"||!Number.isSafeInteger(item.size)||item.size<1||
        typeof item.sha256!=="string"||!/^[0-9a-f]{64}$/.test(item.sha256)||hashes.has(item.sha256))
      throw new Error("Invalid or duplicate catalog record.");
    hashes.add(item.sha256);
    if(item.imageUrl)publicURL(item.imageUrl);
    if(item.hostedPath!=null)hostedImagePath(item.hostedPath);
    if(kind==="in-game"&&item.hostedPath!=null)throw new Error("In-game catalog items must not include hosted media.");
    if(item.character!=null&&typeof item.character!=="string")throw new Error("Invalid character.");
    checkOptionalItemMetadata(item);
  }
  return catalog;
}

// Collection catalogs live under the archive root. The first catalog may use
// the legacy root path; additional catalogs use collections/<id>/catalog.json.
export function collectionCatalogPath(value){
  if(typeof value!=="string"||!/^(?:catalog\.json|collections\/[a-z0-9]+(?:-[a-z0-9]+)*\/catalog\.json)$/.test(value))
    throw new Error("Invalid collection catalog path.");
  return value;
}
export function checkCollections(registry){
  if(!registry||registry.version!==1||!Array.isArray(registry.collections)||!registry.collections.length)
    throw new Error("Invalid collection registry.");
  const ids=new Set(),paths=new Set();
  for(const entry of registry.collections){
    if(!entry||typeof entry.id!=="string"||entry.id.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.id)||
       typeof entry.title!=="string"||!entry.title.trim()||entry.title.length>160)
      throw new Error("Invalid collection entry.");
    const catalogPath=collectionCatalogPath(entry.catalog);
    if(catalogPath!=="catalog.json"&&catalogPath!=="collections/"+entry.id+"/catalog.json")
      throw new Error("Collection catalog must match its ID.");
    if(ids.has(entry.id)||paths.has(catalogPath))throw new Error("Duplicate collection.");
    optionalKind(entry.kind);
    optionalString(entry.summary,"summary",400);
    if(entry.localOnly!=null && typeof entry.localOnly!=="boolean")throw new Error("Invalid localOnly flag.");
    ids.add(entry.id);paths.add(catalogPath);
  }
  return registry;
}
export function checkCollectionConsistency(entry,catalog){
  if(entry.kind&&catalog.kind&&entry.kind!==catalog.kind)
    throw new Error("Collection kind does not match catalog kind.");
  if((entry.localOnly||entry.kind==="in-game")&&catalog.items.some(item=>item.hostedPath!=null))
    throw new Error("Local-only collections must not include hosted media.");
  return catalog;
}
// Preview links identify a catalog record within a collection and remain on
// the current site, including when the archive is hosted under a subpath.
export function previewURL(base,collectionId,sha256){
  if(typeof collectionId!=="string"||collectionId.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(collectionId)||
     typeof sha256!=="string"||!/^[0-9a-f]{64}$/.test(sha256))throw new Error("Invalid preview identity.");
  const url=new URL(base);
  // Only the archive identity belongs in a shared link.
  url.search="";
  url.searchParams.set("collection",collectionId);
  url.searchParams.set("image",sha256);
  url.hash="";
  return url.href;
}

// Sorting keeps the catalog order as the tie-breaker and never mutates the catalog.
const archiveCollator=new Intl.Collator(undefined,{numeric:true,sensitivity:"base"});
export function archiveDisplayName(item,index){
  return item.category==="Other"&&item.name===item.filename.replace(/\.[^.]+$/,"")
    ? "Collection image "+(index+1) : item.name;
}
export function sortArchiveItems(items,order="original"){
  if(!["name-asc","name-desc","category"].includes(order))return [...items];
  return items.map((item,index)=>({item,index,name:archiveDisplayName(item,index)}))
    .sort((a,b)=>{
      const byName=archiveCollator.compare(a.name,b.name);
      const byCategory=archiveCollator.compare(a.item.category,b.item.category);
      return (order==="category"?byCategory||byName:order==="name-desc"?-byName:byName)||a.index-b.index;
    }).map(entry=>entry.item);
}
export function matchesArchiveFilters(item,{query="",category="",mediaType="",verification="",hostedOnly=false,displayName=""}={}){
  const q=query.trim().toLowerCase();
  if(category && item.category!==category) return false;
  if(mediaType && (item.mediaType||"")!==mediaType) return false;
  if(verification && (item.verification||"")!==verification) return false;
  if(hostedOnly && !item.hostedPath) return false;
  if(!q) return true;
  const hay=[displayName,item.name,item.title,item.filename,item.category,item.character,item.mediaType,item.date,
    ...(item.characters||[]),item.credits,item.rights,item.availability,item.verification,item.notes]
    .filter(Boolean).join(" ").toLowerCase();
  return hay.includes(q);
}
export function emptyArchiveMessage({hasItems=false,localOnly=false,kind=""}={}){
  if(!hasItems){
    if(localOnly||kind==="in-game") return "No in-game media is available here. This collection is local-only; open local game files from a compatible tool when available.";
    return "No items in this collection yet.";
  }
  return "No matching images.";
}

// These seven panels have transparent side margins in their verified originals.
// Match the image identity so future collections never inherit an unreviewed crop.
const curatedPortraitHashes=new Set([
  "5f25c185a173ddfaff8cbc8c425fce5319c8d47d15484108bfd57650c1b89d70",
  "c901ced6384764992d05ee34cd08fca7d2d6a3e9fd5bf6e5bac6513c7e41e028",
  "b943eeac9590366c68497fb0c38a73e31243f6380e526cee7ca78d9bfb6795eb",
  "844e34e6d2dd78daed46481dc40a4024ca64cebe2ebae438285d7fb524df2ac7",
  "27933b36c70b6bc330d5b93d482debfc1b0e901f6e9087a25c3215ff21f27816",
  "e9a06be8e05dea5e3b372e8928b4b0d6ce6d6aba08e95c1b09ee93c643bfd8a2",
  "ded9b8bbe957ead9f39f3e69c53adaa18cb8885535b3536a85f03eed843f118a"
]);
export function hasCuratedPortrait(item){
  return Boolean(item?.hostedPath&&curatedPortraitHashes.has(item.sha256));
}
