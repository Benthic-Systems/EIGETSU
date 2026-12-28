// SPDX-License-Identifier: GPL-3.0-only
// A bookmark contains only the metadata and optional read-only file handle
// explicitly approved by the user. Media bytes never enter browser storage.
const text = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
// Read only the EBML header's DocType. Bookmarking never inspects tracks.
function isWebm(bytes){
  function vint(at,keep){
    if(at>=bytes.length||bytes[at]===0)return null;
    let length=1,mask=128;
    while(!(bytes[at]&mask)){length++;mask>>=1;}
    if(length>(keep?4:8)||at+length>bytes.length)return null;
    let value=keep?bytes[at]:bytes[at]&(mask-1);
    for(let i=1;i<length;i++)value=value*256+bytes[at+i];
    return Number.isSafeInteger(value)?{value,end:at+length}:null;
  }
  const id=vint(0,true);
  if(id?.value!==0x1a45dfa3)return false;
  const size=vint(id.end,false);
  if(!size||size.value>4096||size.end+size.value>bytes.length)return false;
  const end=size.end+size.value;
  for(let at=size.end;at<end;){
    const field=vint(at,true),len=field&&vint(field.end,false);
    if(!len||len.end+len.value>end)return false;
    if(field.value===0x4282)
      return len.value===4&&String.fromCharCode(...bytes.subarray(len.end,len.end+4))==="webm";
    at=len.end+len.value;
  }
  return false;
}
export function readMovieLink(value) {
  if (!value || value.version !== 1 || !text(value.catalogId, 128) ||
      !text(value.label, 120) || !text(value.name, 512) ||
      !Number.isSafeInteger(value.size) || value.size < 1 ||
      !Number.isSafeInteger(value.lastModified) || value.lastModified < 0 ||
      !/^[0-9a-f]{64}$/.test(value.fingerprint ?? "") ||
      !["webm", "mp4"].includes(value.format)) return null;
  const handle = value.handle?.kind === "file" && value.handle.name === value.name &&
    typeof value.handle.getFile === "function" ? value.handle : null;
  return {version:1,catalogId:value.catalogId,label:value.label,name:value.name,
    size:value.size,lastModified:value.lastModified,fingerprint:value.fingerprint,
    format:value.format,handle};
}

export async function movieIdentity(file) {
  if (!file || !text(file.name,512) || !Number.isSafeInteger(file.size) || file.size < 1 ||
      !Number.isSafeInteger(file.lastModified) || file.lastModified < 0)
    throw new Error("Choose a local movie file.");
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const mp4 = head.length >= 12 && String.fromCharCode(...head.subarray(4,8)) === "ftyp";
  const format = isWebm(head) ? "webm" : mp4 ? "mp4" : null;
  if (!format) throw new Error("Choose a browser-supported WebM or MP4 movie.");
  // A bounded sample detects ordinary changes without reading an entire movie.
  // It is a local freshness check, not proof of a catalog identity.
  const tail = new Uint8Array(await file.slice(Math.max(head.length, file.size - 65536)).arrayBuffer());
  const sample = new Uint8Array(head.length + tail.length);
  sample.set(head); sample.set(tail, head.length);
  if (!globalThis.crypto?.subtle) throw new Error("Local fingerprinting requires a secure browser context.");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", sample));
  const fingerprint = Array.from(hash, b => b.toString(16).padStart(2,"0")).join("");
  return {name:file.name,size:file.size,lastModified:file.lastModified,fingerprint,format,
    movie:{container:format,playable:true}};
}

export function sameMovieIdentity(link, identity) {
  return !!link && !!identity && ["name","size","lastModified","fingerprint","format"]
    .every(key => link[key] === identity[key]);
}

export async function checkMovieHandle(link, handle) {
  if (!link.handle || !handle || typeof link.handle.isSameEntry !== "function") return true;
  return await link.handle.isSameEntry(handle);
}

export function makeMovieLink(catalogId, label, identity, handle = null) {
  const link = readMovieLink({version:1,catalogId,label:label.trim() || catalogId,
    name:identity.name,size:identity.size,lastModified:identity.lastModified,
    fingerprint:identity.fingerprint,format:identity.format,handle});
  if (!link) throw new Error("The movie bookmark is invalid.");
  return link;
}
