// SPDX-License-Identifier: GPL-3.0-only
import {publicURL,makeRecord,fetchImage,createArchiveStore,exportBackup,importBackup} from "./archive-core.js";
const $=id=>document.getElementById(id);
const store=createArchiveStore();
let catalog=null,local=[],urls=[],previewURL=null,busy=false;
const status=message=>{$("status").textContent=message;};
function element(tag,text,cls){
  const e=document.createElement(tag);
  if(text!==undefined)e.textContent=text;
  if(cls)e.className=cls;
  return e;
}
function link(label,url){
  const a=element("a",label);a.href=publicURL(url);a.target="_blank";a.rel="noopener noreferrer";return a;
}
function setBusy(value){
  busy=value;
  for(const button of document.querySelectorAll(".actions button, #add-form button"))button.disabled=value;
  $("pick-folder").disabled=value||!catalog;
  $("pick-files").disabled=value||!catalog;
}
function cleanupURLs(){for(const url of urls)URL.revokeObjectURL(url);urls=[];}
function showPreview(record){
  if(previewURL)URL.revokeObjectURL(previewURL);
  previewURL=URL.createObjectURL(record.blob);
  $("preview-title").textContent=record.name;
  $("preview-image").alt=record.name;
  $("preview-image").src=previewURL;
  $("preview-meta").textContent=record.filename+" · SHA-256 "+record.sha256;
  $("preview").showModal();
}
$("close-preview").addEventListener("click",()=>$("preview").close());
$("preview").addEventListener("close",()=>{
  $("preview-image").removeAttribute("src");
  if(previewURL)URL.revokeObjectURL(previewURL);
  previewURL=null;
});
function records(){
  const byHash=new Map(local.map(r=>[r.sha256,r]));
  const known=(catalog?.items||[]).map(item=>({...item,sourcePage:catalog.sourcePage,local:byHash.get(item.sha256)}));
  const hashes=new Set(known.map(x=>x.sha256));
  return [...known,...local.filter(x=>!hashes.has(x.sha256)).map(x=>({...x,local:x}))];
}
function render(){
  cleanupURLs();
  const all=records(),category=$("category"),selected=category.value;
  const categories=[...new Set(all.map(x=>x.category))].sort();
  category.replaceChildren(element("option","All categories"));
  category.firstChild.value="";
  for(const name of categories){const o=element("option",name);o.value=name;category.append(o);}
  category.value=categories.includes(selected)?selected:"";
  const query=$("search").value.trim().toLowerCase();
  const filtered=all.filter(x=>(!category.value||x.category===category.value)&&
    [x.name,x.filename,x.category,x.character,x.sourcePage].join(" ").toLowerCase().includes(query));
  const gallery=$("gallery");gallery.replaceChildren();
  for(const item of filtered){
    const card=element("article",undefined,"card");
    const visual=element("div",undefined,"visual");
    if(item.local){
      const image=element("img");const url=URL.createObjectURL(item.local.blob);urls.push(url);
      image.src=url;image.alt=item.name;image.loading="lazy";visual.append(image);
    }else visual.append(element("span","Source record","placeholder"));
    const body=element("div",undefined,"card-body");
    body.append(element("h3",item.name),element("p",item.filename,"filename"),
      element("p",item.category+" · "+(item.size/1024).toFixed(0)+" KiB","filename"));
    const links=element("div",undefined,"card-links");
    if(item.imageUrl)links.append(link("Original image",item.imageUrl));
    links.append(link("Source page",item.sourcePage));
    if(item.local){
      const preview=element("button","Preview","secondary");preview.type="button";
      preview.addEventListener("click",()=>showPreview(item.local));
      const remove=element("button","Remove local copy","secondary");remove.type="button";
      remove.addEventListener("click",async()=>{
        if(busy||!confirm("Remove this browser’s local copy?"))return;
        await run(async()=>{await store.remove(item.sha256);await reload();status("Local copy removed.");});
      });
      links.prepend(preview);links.append(remove);
    }
    body.append(links);card.append(visual,body);gallery.append(card);
  }
  $("count").textContent=filtered.length+" of "+all.length+" records · "+local.length+" local copies";
  $("empty").hidden=filtered.length>0;
}
async function reload(){local=await store.list();render();}
async function run(action){
  if(busy)return;
  setBusy(true);
  try{await action();}
  catch(error){status(error.message||"The archive operation failed.");}
  finally{setBusy(false);}
}
async function checkPreview(blob){
  const url=URL.createObjectURL(blob);
  try{
    const image=new Image();
    await new Promise((resolve,reject)=>{
      image.onload=resolve;image.onerror=()=>reject(new Error("The image cannot be decoded."));
      image.src=url;
    });
    if(image.naturalWidth>16384||image.naturalHeight>16384||
        image.naturalWidth*image.naturalHeight>40000000)throw new Error("Image dimensions exceed the preview limit.");
  }finally{URL.revokeObjectURL(url);}
}
async function importMatching(files){
  if(!catalog||!files.length)return;
  await run(async()=>{
    const byHash=new Map(catalog.items.map(x=>[x.sha256,x]));
    const records=[];let unmatched=0,invalid=0,total=0,limited=false;
    const images=files.filter(file=>/\.(png|jpe?g|gif|webp)$/i.test(file.name));
    if(images.length>200)throw new Error("Select at most 200 images at a time.");
    for(const file of images){
      status("Checking local image hashes…");
      try{
        const record=await makeRecord(file,{filename:file.name,sourcePage:catalog.sourcePage});
        const item=byHash.get(record.sha256);
        if(!item||item.size!==record.size){unmatched++;continue;}
        await checkPreview(record.blob);
        if(total+record.size>64*1024*1024){limited=true;break;}
        total+=record.size;
        records.push({...record,name:item.name,filename:item.filename,category:item.category,
          character:item.character||"",imageUrl:publicURL(item.imageUrl)});
      }catch{invalid++;}
    }
    const result=await store.add(records);await reload();
    status("Added "+result.added+" matching images. "+result.skipped+" already saved. "+
      unmatched+" unmatched, "+invalid+" invalid or unsupported."+(limited?" Import size limit reached.":""));
  });
}
$("pick-folder").addEventListener("click",()=>$("folder-input").click());
$("pick-files").addEventListener("click",()=>$("files-input").click());
for(const id of ["folder-input","files-input"]){
  $(id).addEventListener("change",e=>{
    const files=[...e.target.files];e.target.value="";void importMatching(files);
  });
}
$("add-form").addEventListener("submit",event=>{
  event.preventDefault();
  void run(async()=>{
    const sourcePage=publicURL($("source").value);
    const imageUrl=$("image-url").value.trim()?publicURL($("image-url").value.trim()):"";
    const file=$("image-file").files[0];
    if(!!file===!!imageUrl)throw new Error("Choose one local file or one direct image URL.");
    status(file?"Checking local image…":"Requesting the image from its source…");
    const blob=file||await fetchImage(imageUrl);
    const filename=file?.name||decodeURIComponent(new URL(imageUrl).pathname.split("/").pop()||"image");
    const record=await makeRecord(blob,{name:$("title").value,filename,sourcePage,imageUrl});
    await checkPreview(record.blob);
    const result=await store.add([record]);await reload();
    if(result.added)$("add-form").reset();
    status(result.added?"Image saved in this browser.":"This image is already in the local archive.");
  });
});
$("export").addEventListener("click",()=>void run(async()=>{
  const backup=await exportBackup(await store.list()),url=URL.createObjectURL(backup);
  const a=element("a");a.href=url;a.download="eigetsu-image-archive.json";document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);status("Backup prepared locally.");
}));
$("restore").addEventListener("click",()=>$("backup-input").click());
$("backup-input").addEventListener("change",e=>{
  const file=e.target.files[0];e.target.value="";if(!file)return;
  void run(async()=>{
    const records=await importBackup(file);
    for(const r of records)await checkPreview(r.blob);
    const result=await store.add(records);await reload();
    status("Restored "+result.added+" images. "+result.skipped+" already saved.");
  });
});
$("search").addEventListener("input",render);
$("category").addEventListener("change",render);
async function initialize(){
  setBusy(true);
  try{
    const response=await fetch("./catalog.json",{credentials:"same-origin"});
    if(!response.ok)throw new Error("The source catalog could not be loaded.");
    const data=await response.json();
    if(data.version!==1||!Array.isArray(data.items))throw new Error("Invalid source catalog.");
    publicURL(data.sourcePage);
    for(const item of data.items){
      publicURL(item.imageUrl);
      if(!/^[0-9a-f]{64}$/.test(item.sha256)||typeof item.name!=="string"||
          typeof item.filename!=="string"||typeof item.category!=="string"||
          !Number.isSafeInteger(item.size))throw new Error("Invalid source catalog entry.");
    }
    catalog=data;document.querySelector("#catalog-title").textContent=data.title;
    try{await reload();status("Source catalog loaded. Import matching files for private previews.");}
    catch{render();status("Browser storage is unavailable. Enable site storage to keep local copies.");}
  }catch(error){status(error.message);try{await reload();}catch{}}
  finally{setBusy(false);}
}
void initialize();
