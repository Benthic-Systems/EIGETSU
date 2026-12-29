// SPDX-License-Identifier: GPL-3.0-only
self.importScripts('./dialogue-arch-core.js');

async function hashFile(file){
 const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
 return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
}

async function resolve(movie, archive, manifest){
 if(!movie||!archive)return {status:'files-missing',cues:[]};
 try{
  const [movieHash,archiveHash]=await Promise.all([hashFile(movie),hashFile(archive)]);
  if(movieHash!==manifest.movieSha256)return {status:'movie-mismatch',cues:[]};
  if(archiveHash!==manifest.archiveSha256)return {status:'archive-mismatch',cues:[]};
  const parser=self.DialogueArch;
  if(!parser?.openSource||!parser?.openArchive||!parser?.parseResource)return {status:'parser-unavailable',cues:[]};
  const opened=await parser.openArchive(parser.openSource(archive));
  const jaEntry=opened.entries[manifest.captionGroup],enEntry=opened.entries[manifest.captionGroup+1];
  if(!jaEntry||!enEntry)return {status:'caption-unreadable',cues:[]};
  const [jaBytes,enBytes]=await Promise.all([opened.readEntry(jaEntry),opened.readEntry(enEntry)]);
  const ja=parser.parseResource(jaBytes,jaEntry),en=parser.parseResource(enBytes,enEntry);
  if(!ja||!en||ja.count!==en.count)return {status:'caption-unreadable',cues:[]};
  const cues=[];
  for(const cue of manifest.cues){
   if(!(cue.start>=0&&cue.end>cue.start&&cue.end<=manifest.durationSeconds))return {status:'caption-unreadable',cues:[]};
   const text=en.strings[cue.row];
   if(typeof text!=='string'||!text.trim())return {status:'caption-missing',cues:[]};
   cues.push({...cue,text});
  }
  return {status:'observed',cues,uncertaintySeconds:manifest.uncertaintySeconds};
 }catch{return {status:'caption-unreadable',cues:[]};}
}

self.onmessage=async e=>{
 const msg=e.data||{};
 const result=await resolve(msg.movie,msg.archive,msg.manifest||{});
 self.postMessage({id:msg.id,result});
};
