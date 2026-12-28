// SPDX-License-Identifier: GPL-3.0-only
import {readFile,readdir,lstat,realpath} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {checkCatalog,checkCollections,checkCollectionConsistency,hostedImagePath,imageType} from "../../website/archive/archive-core.js";
import {createHash} from "node:crypto";

async function verifyItems(items,root){
  const referenced=new Map(),base=await realpath(root);
  for(const item of items){
    if(item.hostedPath==null)continue;
    const relative=hostedImagePath(item.hostedPath);
    if(referenced.has(relative)){
      const existing=referenced.get(relative);
      if(existing.sha256!==item.sha256||existing.size!==item.size)
        throw new Error("Conflicting hosted identity: "+relative);
      continue;
    }
    referenced.set(relative,item);
    const target=path.join(base,relative),stat=await lstat(target);
    const resolved=await realpath(target);
    if(!stat.isFile()||stat.isSymbolicLink()||path.dirname(resolved)!==path.join(base,"media"))
      throw new Error("Unsafe hosted file: "+relative);
    const bytes=await readFile(target);
    const mime=imageType(bytes),ext=path.extname(relative).toLowerCase();
    const types={".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".gif":"image/gif",".webp":"image/webp"};
    if(mime!==types[ext]||bytes.length!==item.size||
        createHash("sha256").update(bytes).digest("hex")!==item.sha256)
      throw new Error("Hosted image does not match its catalog record: "+relative);
  }
  let files=[];
  try{files=await readdir(path.join(base,"media"),{withFileTypes:true});}
  catch(error){if(error.code!=="ENOENT")throw error;}
  for(const file of files){
    if(!file.isFile()||!referenced.has("media/"+file.name))
      throw new Error("Uncataloged or unsafe media entry: "+file.name);
  }
  return referenced.size;
}
export async function verifyHosted(catalog,root){
  checkCatalog(catalog);
  return {records:catalog.items.length,hosted:await verifyItems(catalog.items,root)};
}
export async function verifyCollections(root){
  const base=await realpath(root);
  const registry=checkCollections(JSON.parse(await readFile(path.join(base,"collections.json"),"utf8")));
  const items=[];
  for(const entry of registry.collections){
    const target=path.join(base,entry.catalog),stat=await lstat(target),resolved=await realpath(target);
    if(!stat.isFile()||stat.isSymbolicLink()||resolved!==target)
      throw new Error("Unsafe collection catalog: "+entry.catalog);
    const catalog=checkCollectionConsistency(entry,checkCatalog(JSON.parse(await readFile(target,"utf8"))));
    items.push(...catalog.items);
  }
  return {collections:registry.collections.length,records:items.length,hosted:await verifyItems(items,base)};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=fileURLToPath(new URL("../../website/archive/",import.meta.url));
  const result=await verifyCollections(root);
  console.log("Verified "+result.hosted+" hosted images across "+result.records+" records in "+result.collections+" collections.");
}