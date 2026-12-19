// SPDX-License-Identifier: GPL-3.0-only
import {checkCatalog,hostedImagePath,publicURL} from "./archive-core.js";
const $=id=>document.getElementById(id);
let catalog=null;
function element(tag,text,cls){
  const e=document.createElement(tag);
  if(text!==undefined)e.textContent=text;
  if(cls)e.className=cls;
  return e;
}
function openPreview(item){
  $("preview-title").textContent=item.name;
  $("preview-image").alt=item.name;
  $("preview-image").src="./"+hostedImagePath(item.hostedPath);
  $("preview-meta").textContent=item.filename+" · SHA-256 "+item.sha256;
  $("preview").showModal();
}
$("close-preview").addEventListener("click",()=>$("preview").close());
$("preview").addEventListener("close",()=>$("preview-image").removeAttribute("src"));
function render(){
  if(!catalog)return;
  const query=$("search").value.trim().toLowerCase(),category=$("category").value;
  const matches=catalog.items.filter(item=>(!category||item.category===category)&&
    (!$("hosted-only").checked||item.hostedPath)&&
    [item.name,item.filename,item.category,item.character].join(" ").toLowerCase().includes(query));
  const gallery=$("gallery");gallery.replaceChildren();
  for(const item of matches){
    const card=element("article",undefined,"card"),visual=element("div",undefined,"visual");
    if(item.hostedPath){
      const image=element("img");image.src="./"+hostedImagePath(item.hostedPath);
      image.alt=item.name;image.loading="lazy";
      image.addEventListener("error",()=>{visual.replaceChildren(element("span","Image unavailable","placeholder"));});
      visual.append(image);
    }else visual.append(element("span","Image not hosted","placeholder"));
    const body=element("div",undefined,"card-body");
    body.append(element("h3",item.name),element("p",item.filename,"filename"),
      element("p",item.category,"filename"));
    if(item.hostedPath){
      const button=element("button","Preview","secondary");
      button.type="button";button.addEventListener("click",()=>openPreview(item));body.append(button);
    }
    card.append(visual,body);gallery.append(card);
  }
  const hosted=catalog.items.filter(x=>x.hostedPath).length;
  $("count").textContent=matches.length+" of "+catalog.items.length+" records · "+hosted+" hosted images";
  $("empty").hidden=matches.length>0;
}
$("search").addEventListener("input",render);
$("category").addEventListener("change",render);
$("hosted-only").addEventListener("change",render);
async function initialize(){
  try{
    const response=await fetch("./catalog.json",{credentials:"same-origin"});
    if(!response.ok)throw new Error("The image catalog could not be loaded.");
    catalog=checkCatalog(await response.json());
    $("catalog-title").textContent=catalog.title;
    const categories=[...new Set(catalog.items.map(x=>x.category))].sort();
    for(const name of categories){const o=element("option",name);o.value=name;$("category").append(o);}
    const a=$("source-page");a.href=publicURL(catalog.sourcePage);
    a.textContent="Collection source";
    $("status").textContent=catalog.items.some(x=>x.hostedPath)?"Images are served from the EIGETSU archive.":
      "No images are hosted in this collection yet.";
    render();
  }catch(error){$("status").textContent=error.message||"The image catalog could not be loaded.";}
}
void initialize();
