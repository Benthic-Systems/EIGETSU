import {manifest} from './wish-caption-manifest.js';

export function captionAt(cues,time){return Number.isFinite(time)?cues.find(c=>time>=c.start&&time<c.end)??null:null;}
export async function hashCaptionFile(file){
 const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
 return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export async function resolveWishCaptions(movie,archive,parser=globalThis.DialogueArch,hashFile=hashCaptionFile){
 if(!movie||!archive)return {status:'files-missing',cues:[]};
 try{
  const [movieHash,archiveHash]=await Promise.all([hashFile(movie),hashFile(archive)]);
  if(movieHash!==manifest.movieSha256)return {status:'movie-mismatch',cues:[]};
  if(archiveHash!==manifest.archiveSha256)return {status:'archive-mismatch',cues:[]};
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

export function createWishCaptionWorkerResolver(){
 let worker=null,seq=0; const pending=new Map();
 function ensure(){
  if(worker)return worker;
  worker=new Worker(new URL('./wish-caption-worker.js',import.meta.url));
  worker.onmessage=e=>{
   const msg=e.data||{}; const entry=pending.get(msg.id);
   if(!entry)return; pending.delete(msg.id); entry.resolve(msg.result||{status:'caption-unreadable',cues:[]});
  };
  worker.onerror=()=>{
   const err=Array.from(pending.values()); pending.clear();
   for(const entry of err) entry.resolve({status:'caption-unreadable',cues:[]});
   try{worker?.terminate();}catch{} worker=null;
  };
  return worker;
 }
 function cancel(){
  for(const entry of pending.values()) entry.resolve({status:'cancelled',cues:[]});
  pending.clear();
  if(worker){try{worker.terminate();}catch{} worker=null;}
 }
 async function resolve(movie,archive){
  if(typeof Worker==='undefined') return resolveWishCaptions(movie,archive);
  const id=++seq; const w=ensure();
  return new Promise(res=>{
   pending.set(id,{resolve:res});
   try{w.postMessage({id,movie,archive,manifest});}
   catch{pending.delete(id); resolveWishCaptions(movie,archive).then(res).catch(()=>res({status:'caption-unreadable',cues:[]}));}
  });
 }
 return {resolve,cancel};
}

export function createWishCaptionController({video,output,status,resolve,makeResolver}){
 let cues=[],enabled=false,request=0;
 const owned = resolve ? null : (makeResolver ? makeResolver() : (typeof Worker !== 'undefined' ? createWishCaptionWorkerResolver() : null));
 const doResolve = resolve || owned?.resolve || resolveWishCaptions;
 function render(){const cue=enabled?captionAt(cues,video.currentTime):null;output.textContent=cue?.text??''; output.hidden=!cue?.text;}
 function abortWork(){ try{owned?.cancel?.();}catch{} }
 function cancel(message='Timed captions cleared.'){
  request++;cues=[];enabled=false;output.textContent='';output.hidden=true;status.textContent=message;
  abortWork();
 }
 async function load(movie,archive){
  const id=++request;cues=[];enabled=false;output.textContent='';output.hidden=true;status.textContent='Checking local file identity.';
  abortWork();
  const result=await doResolve(movie,archive);
  if(id!==request)return {status:'stale',cues:[]};
  if(result.status==='cancelled')return {status:'stale',cues:[]};
  if(result.status!=='observed'){
   status.textContent=({
    'files-missing':'Choose the local movie and dialogue archive.',
    'movie-mismatch':'Movie identity did not match; captions are off.',
    'archive-mismatch':'Dialogue archive identity did not match; captions are off.',
    'parser-unavailable':'Caption parser unavailable; captions are off.',
    'caption-missing':'Expected local caption records were unavailable.',
    'caption-unreadable':'Could not safely read local captions; captions are off.'
   })[result.status]??'Timed captions unavailable.';
   return result;
  }
  cues=result.cues;enabled=true;
  status.textContent=`English timed captions ready (observed runtime; ±${result.uncertaintySeconds??0.06} s).`;
  render();return result;
 }
 for(const event of ['timeupdate','seeked','loadedmetadata','play','pause','ended'])video.addEventListener(event,render);
 video.addEventListener('seeking',render);
 return {load,cancel,render,setEnabled(value){enabled=!!value;render();}};
}
