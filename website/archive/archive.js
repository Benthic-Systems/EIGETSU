// SPDX-License-Identifier: GPL-3.0-only
import {checkCatalog,checkCollections,checkCollectionConsistency,hostedImagePath,publicURL,previewURL,archiveDisplayName,sortArchiveItems,hasCuratedPortrait,collectionKindLabel,itemVerificationLabel,matchesArchiveFilters,emptyArchiveMessage} from "./archive-core.js";
import {resolveMediaApi} from "./archive-media-api.js";
const $=id=>document.getElementById(id);
let registry=null,catalog=null,activeId=null,activeEntry=null,request=null,visibleImages=[],previewIndex=-1,opener=null,previewRequest=0;
let catalogPositions=new Map(),actualSize=false,mediaByHash=new Map();

function element(tag,text,cls){
  const e=document.createElement(tag);
  if(text!==undefined)e.textContent=text;
  if(cls)e.className=cls;
  return e;
}
function displayName(item){
  return archiveDisplayName(item,catalogPositions.get(item));
}
function status(message){
  $("status").textContent=message;
  $("status").hidden=!message;
}
function setPreviewZoom(enabled,{focus=false}={}){
  actualSize=enabled;
  const viewport=$("preview-viewport");
  $("preview").classList.toggle("is-zoomed",enabled);
  $("fit-preview").hidden=!enabled;
  viewport.classList.toggle("actual",enabled);viewport.tabIndex=enabled?0:-1;
  if(enabled){
    viewport.scrollLeft=(viewport.scrollWidth-viewport.clientWidth)/2;
    viewport.scrollTop=(viewport.scrollHeight-viewport.clientHeight)/2;
    if(focus)viewport.focus();
  }else{viewport.scrollLeft=0;viewport.scrollTop=0;}
}
function clearPreviewImage(){
  previewRequest++;
  setPreviewZoom(false);
  $("zoom-preview").disabled=true;$("preview-viewport").hidden=true;
  const image=$("preview-image");
  image.hidden=true;
  image.removeAttribute("src");
  $("preview-state").hidden=true;
}
function textOrFallback(value,fallback="Not recorded"){
  return value&&String(value).trim()?value:fallback;
}
function displayPreview(index,{retry=false}={}){
  const item=visibleImages[index];
  if(!item)return;
  clearPreviewImage();
  const token=previewRequest;
  previewIndex=index;
  const name=displayName(item),position="Image "+(index+1)+" of "+visibleImages.length;
  $("preview-title").textContent=name;
  $("preview-position").textContent=position;
  $("preview-announcement").textContent=name+", "+position;
  $("preview-display-title").textContent=textOrFallback(item.title||item.name);
  $("preview-media-type").textContent=textOrFallback(item.mediaType||item.category);
  $("preview-date").textContent=textOrFallback(item.date);
  $("preview-filename").textContent=item.filename;
  $("preview-category").textContent=item.category;
  $("preview-character").textContent=item.character||(item.characters?.length?item.characters.join(", "):"Not recorded");
  $("preview-credits").textContent=textOrFallback(item.credits);
  const rights=[item.rights,item.availability].filter(Boolean).join(" ");
  $("preview-rights").textContent=textOrFallback(rights);
  $("preview-verification").textContent=item.verification?itemVerificationLabel(item.verification):"Not recorded";
  $("preview-size").textContent=item.size.toLocaleString()+" bytes";
  $("preview-hash").textContent=item.sha256;
  $("preview-source").href=publicURL(item.sourceLink||catalog.sourcePage);
  $("preview-source").textContent=item.sourceLink?"Source link":"Collection source";
  $("preview-details").open=false;
  $("share-fallback").hidden=true;
  $("share-status").textContent="";
  $("share-url").value=previewURL(location.href,activeId,item.sha256);
  $("previous").disabled=$("next").disabled=visibleImages.length<2;

  // Each request owns its image element. Late events cannot reveal an older image.
  const image=element("img");
  image.id="preview-image";image.alt=name;image.hidden=true;
  $("preview-image").replaceWith(image);
  if(!item.hostedPath){
    $("preview-image-status").textContent="No hosted image for this record. The available metadata is shown in Image details.";
    $("retry-preview").hidden=true;
    $("preview-state").hidden=false;
    $("zoom-preview").disabled=true;
    $("preview-details").open=true;
    return;
  }
  $("preview-image-status").textContent="Loading image…";
  $("retry-preview").hidden=true;
  $("preview-state").hidden=false;
  const staticSrc="./"+hostedImagePath(item.hostedPath)+(retry?"?retry="+Date.now():"");
  const api=mediaByHash.get(item.sha256);
  image.addEventListener("load",()=>{
    if(token!==previewRequest)return;
    image.hidden=false;$("preview-viewport").hidden=false;
    $("zoom-preview").disabled=false;$("preview-state").hidden=true;
  },{once:true});
  image.addEventListener("error",()=>{
    if(token!==previewRequest)return;
    if(api && !image.dataset.fallback){
      image.dataset.fallback="static";
      $("preview-image-status").textContent="Loading image…";
      $("retry-preview").hidden=true;
      $("preview-state").hidden=false;
      image.src=staticSrc;
      return;
    }
    $("preview-image-status").textContent="Image could not be loaded.";
    $("retry-preview").hidden=false;
  });
  image.src=api?api.url+(retry?(api.url.includes("?")?"&":"?")+"retry="+Date.now():""):staticSrc;
}
$("retry-preview").addEventListener("click",()=>{
  if(previewIndex>=0)displayPreview(previewIndex,{retry:true});
  $("close-preview").focus();
});
function openPreview(item,button){
  const index=visibleImages.findIndex(x=>x.sha256===item.sha256);
  if(index<0)return;
  opener=button;
  history.pushState({eigetsuPreview:true},"",previewURL(location.href,activeId,item.sha256));
  displayPreview(index);
  $("preview").showModal();
}
function stepPreview(step){
  if(!visibleImages.length||previewIndex<0)return;
  const index=(previewIndex+step+visibleImages.length)%visibleImages.length;
  history.replaceState(history.state,"",previewURL(location.href,activeId,visibleImages[index].sha256));
  const restoreFocus=document.activeElement===$("fit-preview");
  displayPreview(index);
  if(restoreFocus)$("next").focus();
}
function dismissPreview(){
  const url=new URL(location.href);
  $("preview").close();
  if(!url.searchParams.has("image"))return;
  if(history.state?.eigetsuPreview)history.back();
  else{
    url.searchParams.delete("image");
    history.replaceState(history.state,"",url);
  }
}
// Restore a direct link or a browser history entry after its catalog loads.
function syncPreviewFromURL(){
  if(!catalog)return;
  const url=new URL(location.href),hash=url.searchParams.get("image");
  if(!hash){
    if($("preview").open)$("preview").close();
    return;
  }
  const item=catalog.items.find(x=>x.sha256===hash);
  if(!item){
    if($("preview").open)$("preview").close();
    status("This image link is unavailable in the selected collection.");
    url.searchParams.delete("image");
    history.replaceState(null,"",url);
    return;
  }
  if(!visibleImages.includes(item)){
    $("search").value="";$("category").value="";$("media-type").value="";$("verification").value="";$("hosted-only").checked=false;
    render();
  }
  const index=visibleImages.indexOf(item);
  if(index<0)return;
  if(!$("preview").open){
    opener=[...$("gallery").querySelectorAll("[data-sha256]")].find(b=>b.dataset.sha256===hash)||null;
    displayPreview(index);$("preview").showModal();
  }else displayPreview(index);
}
$("zoom-preview").addEventListener("click",()=>setPreviewZoom(true,{focus:true}));
$("fit-preview").addEventListener("click",()=>{setPreviewZoom(false);$("zoom-preview").focus();});
$("previous").addEventListener("click",()=>stepPreview(-1));
$("next").addEventListener("click",()=>stepPreview(1));
$("close-preview").addEventListener("click",dismissPreview);
$("preview").addEventListener("cancel",event=>{event.preventDefault();dismissPreview();});
$("copy-preview").addEventListener("click",async()=>{
  const input=$("share-url"),value=input.value;
  try{
    if(!navigator.clipboard?.writeText)throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(value);
    if(input.value===value)$("share-status").textContent="Image link copied.";
  }catch{
    if(input.value!==value)return;
    $("share-fallback").hidden=false;
    $("share-status").textContent="Select and copy the image link.";
    input.focus();input.select();
  }
});
$("preview").addEventListener("keydown",event=>{
  if(event.target===$("preview-viewport")&&actualSize)return;
  if(event.target.matches("input,textarea,select,[contenteditable]"))return;
  if(event.key==="ArrowLeft"||event.key==="ArrowRight"){
    event.preventDefault();stepPreview(event.key==="ArrowLeft"?-1:1);
  }
});
$("preview").addEventListener("close",()=>{
  if($("preview").open)return;
  clearPreviewImage();
  $("preview-announcement").textContent="";
  $("preview-details").open=false;
  previewIndex=-1;
  if(opener?.isConnected)opener.focus();
  opener=null;
});

function updateFilterState(){
  const count=Number(Boolean($("search").value.trim()))+Number(Boolean($("category").value))+
    Number(Boolean($("media-type").value))+Number(Boolean($("verification").value))+
    Number($("hosted-only").checked);
  $("filter-badge").textContent=count+" active";
  $("filter-badge").hidden=!count;
  $("clear-filters").hidden=!count;
}
$("clear-filters").addEventListener("click",()=>{
  $("search").value="";$("category").value="";$("media-type").value="";$("verification").value="";$("hosted-only").checked=false;
  render();$("search").focus();
});
function render(){
  updateFilterState();
  if(!catalog)return;
  const query=$("search").value.trim().toLowerCase(),category=$("category").value;
  const mediaType=$("media-type").value,verification=$("verification").value;
  const sorted=sortArchiveItems(catalog.items,$("sort").value);
  const matches=sorted.filter(item=>matchesArchiveFilters(item,{query,category,mediaType,verification,hostedOnly:$("hosted-only").checked,displayName:archiveDisplayName(item,catalogPositions.get(item))}));
  visibleImages=matches;
  const gallery=$("gallery"),fragment=document.createDocumentFragment();
  gallery.classList.toggle("portrait-previews",$("portrait-previews").checked);
  for(const item of matches){
    const label=displayName(item);
    const meta=[item.mediaType||item.category,item.verification?itemVerificationLabel(item.verification):null].filter(Boolean).join(" · ");
    if(!item.hostedPath){
      const card=element("article",undefined,"placeholder record-card");
      card.append(element("p",label,"record-title"));
      if(meta)card.append(element("p",meta,"record-meta"));
      const note=item.availability||item.notes||(activeEntry?.localOnly?"Local-only record. No hosted image.":"Metadata record. No hosted image.");
      card.append(element("p",note,"record-note"));
      const details=element("button","View details","secondary record-open");
      details.type="button";details.dataset.sha256=item.sha256;
      details.setAttribute("aria-label","View details for "+label);
      details.addEventListener("click",()=>openPreview(item,details));
      card.append(details);
      fragment.append(card);
      continue;
    }
    const button=element("button",undefined,"tile");
    if(hasCuratedPortrait(item))button.classList.add("portrait-candidate");
    button.type="button";
    button.dataset.sha256=item.sha256;
    button.setAttribute("aria-label","Open preview for "+label);
    const media=element("span",undefined,"tile-media"),image=element("img");
    const staticSrc="./"+hostedImagePath(item.hostedPath);
    const api=mediaByHash.get(item.sha256);
    image.src=api?api.url:staticSrc;
    image.alt="";image.loading=fragment.childElementCount<3?"eager":"lazy";
    image.decoding="async";
    const caption=element("span",label,"tile-caption");
    caption.setAttribute("aria-hidden","true");
    image.addEventListener("error",()=>{
      if(api && !image.dataset.fallback){
        image.dataset.fallback="static";
        image.src=staticSrc;
        return;
      }
      image.remove();
      media.replaceChildren(element("span","Image unavailable","placeholder"));
    });
    media.append(image);button.append(media,caption);
    button.addEventListener("click",()=>openPreview(item,button));
    fragment.append(button);
  }
  gallery.replaceChildren(fragment);
  $("count").textContent=matches.length+" of "+catalog.items.length+" items";
  $("empty").textContent=emptyArchiveMessage({hasItems:catalog.items.length>0,localOnly:Boolean(activeEntry?.localOnly),kind:activeEntry?.kind||catalog.kind||""});
  $("empty").hidden=matches.length>0;
}
$("search").addEventListener("input",render);
$("category").addEventListener("change",render);
$("media-type").addEventListener("change",render);
$("verification").addEventListener("change",render);
$("sort").addEventListener("change",render);
$("hosted-only").addEventListener("change",render);
$("portrait-previews").addEventListener("change",()=>{
  $("gallery").classList.toggle("portrait-previews",$("portrait-previews").checked);
});

async function readJSON(path,signal){
  const response=await fetch("./"+path,{credentials:"same-origin",signal});
  if(!response.ok)throw new Error("The archive could not be loaded.");
  return response.json();
}
function selectedFromURL(){
  const url=new URL(location.href),id=url.searchParams.get("collection");
  const match=registry.collections.find(x=>x.id===id);
  if(id&&!match){
    url.searchParams.delete("collection");url.searchParams.delete("image");
    history.replaceState(null,"",url);
  }
  return match||registry.collections[0];
}
function fillSelect(select,values,allLabel){
  select.replaceChildren(new Option(allLabel,""));
  for(const value of values)select.append(new Option(value,value));
}
async function loadCollection(entry){
  request?.abort();
  const controller=new AbortController();request=controller;
  activeId=entry.id;activeEntry=entry;catalog=null;visibleImages=[];mediaByHash=new Map();
  if($("preview").open)$("preview").close();
  $("collection").value=entry.id;
  $("gallery").replaceChildren();$("count").textContent="";
  $("catalog-title").textContent=entry.title;
  $("collection-info").hidden=true;$("collection-info").open=false;
  $("collection-kind").textContent="";$("collection-summary").textContent="";$("collection-summary").hidden=true;
  $("collection-local-note").hidden=true;
  $("portrait-option").hidden=true;$("portrait-help").hidden=true;
  $("media-type-filter").hidden=true;$("verification-filter").hidden=true;
  $("hosted-filter").hidden=true;
  $("empty").hidden=true;status("Loading collection…");
  $("search").value="";fillSelect($("category"),[],"All categories");fillSelect($("media-type"),[],"All types");
  $("media-type").value="";$("verification").value="";
  $("hosted-only").checked=false;updateFilterState();
  try{
    const result=checkCollectionConsistency(entry,checkCatalog(await readJSON(entry.catalog,controller.signal)));
    if(controller.signal.aborted)return;
    catalog=result;
    catalogPositions=new Map(catalog.items.map((item,index)=>[item,index]));
    mediaByHash=await resolveMediaApi({locationLike:location,staticCatalog:catalog,collectionId:entry.id,fetchImpl:fetch,signal:controller.signal,timeoutMs:2500})||new Map();
    if(controller.signal.aborted)return;
    $("catalog-title").textContent=catalog.title;
    const categories=[...new Set(catalog.items.map(x=>x.category))].sort();
    fillSelect($("category"),categories,"All categories");
    const mediaTypes=[...new Set(catalog.items.map(x=>x.mediaType).filter(Boolean))].sort();
    fillSelect($("media-type"),mediaTypes,"All types");
    $("media-type-filter").hidden=mediaTypes.length===0;
    const hasVerification=catalog.items.some(x=>x.verification);
    $("verification-filter").hidden=!hasVerification;
    $("source-page").href=publicURL(catalog.sourcePage);
    $("hosted-filter").hidden=catalog.items.every(x=>x.hostedPath);
    const hasPortraits=catalog.items.some(hasCuratedPortrait);
    $("portrait-option").hidden=!hasPortraits;$("portrait-help").hidden=!hasPortraits;
    if(!hasPortraits)$("portrait-previews").checked=false;
    $("collection-kind").textContent=collectionKindLabel(entry.kind||catalog.kind);
    $("collection-summary").textContent=entry.summary||catalog.summary||"";
    $("collection-summary").hidden=!(entry.summary||catalog.summary);
    $("collection-local-note").hidden=!entry.localOnly;
    $("collection-info").hidden=false;
    status("");render();syncPreviewFromURL();
  }catch(error){
    if(!controller.signal.aborted)status(error.message||"The collection could not be loaded.");
  }
}
$("collection").addEventListener("change",()=>{
  if(!registry||$("collection").value===activeId)return;
  const entry=registry.collections.find(x=>x.id===$("collection").value);
  if(!entry)return;
  const url=new URL(location.href);
  url.searchParams.set("collection",entry.id);
  url.searchParams.delete("image");
  history.pushState(null,"",url);
  void loadCollection(entry);
});
window.addEventListener("popstate",()=>{
  if(registry){
    const entry=selectedFromURL();
    if(entry.id!==activeId)void loadCollection(entry);
    else syncPreviewFromURL();
  }
});
async function initialize(){
  try{
    registry=checkCollections(await readJSON("collections.json"));
    const select=$("collection");select.replaceChildren();
    for(const entry of registry.collections){
      const label=(entry.kind?collectionKindLabel(entry.kind)+" · ":"")+entry.title;
      select.append(new Option(label,entry.id));
    }
    $("collection-picker").hidden=registry.collections.length<2;
    select.disabled=false;
    await loadCollection(selectedFromURL());
  }catch(error){status(error.message||"The collection list could not be loaded.");}
}
void initialize();
