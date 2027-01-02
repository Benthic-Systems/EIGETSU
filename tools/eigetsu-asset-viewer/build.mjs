// SPDX-License-Identifier: GPL-3.0-only
import {mkdir, readdir, lstat, copyFile, readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {makeSourceZip, sourceArchiveBytes} from "./source-archive.mjs";
import {sourceRoots, viewerFiles as files, sourceArchiveTests as tests, fontFiles as fonts, sharedTheme, sharedShell, generatedOutputs, publicBuildProfile, publicViewerHtml} from "./tools/modules.mjs";

const root=path.dirname(fileURLToPath(import.meta.url)), dist=path.join(root,"dist");
const outputs=[...files,...generatedOutputs.map(output=>output.file)];

async function safeFile(file){
  const st=await lstat(file);
  if(!st.isFile()||st.isSymbolicLink())throw new Error("Unsafe file: "+file);
  return file;
}
async function safeDirectory(dir){
  const st=await lstat(dir);
  if(!st.isDirectory()||st.isSymbolicLink())throw new Error("Unsafe directory: "+dir);
  return dir;
}
async function checkOutput(dir,name){
  const file=path.join(dir,name);
  try{await safeFile(file);}catch(e){if(e.code!=="ENOENT")throw e;}
  return file;
}

// A source ZIP contains fonts/ for standalone builds. The repository shares
// its landing-page fonts with the viewer.
let fontRoot=path.join(root,"fonts");
try{await safeDirectory(fontRoot);}
catch(e){
  if(e.code!=="ENOENT")throw e;
  fontRoot=path.resolve(root,"../../website/fonts");
  await safeDirectory(fontRoot);
}
let sharedRoot=path.join(root,"shared");
try{await safeDirectory(sharedRoot);}
catch(e){
  if(e.code!=="ENOENT")throw e;
  sharedRoot=path.resolve(root,"../../website/shared");
  await safeDirectory(sharedRoot);
}
await mkdir(dist,{recursive:true});
await safeDirectory(dist);
for(const entry of await readdir(dist,{withFileTypes:true})){
  if((entry.name==="fonts"||entry.name==="shared")&&entry.isDirectory())continue;
  if(!entry.isFile()||!outputs.includes(entry.name))throw new Error("Unexpected deploy file: "+entry.name);
}
const distFonts=path.join(dist,"fonts");
await mkdir(distFonts,{recursive:true});
await safeDirectory(distFonts);
for(const entry of await readdir(distFonts,{withFileTypes:true})){
  if(!entry.isFile()||!fonts.includes(entry.name))throw new Error("Unexpected font file: "+entry.name);
}
for(const name of outputs)await checkOutput(dist,name);
for(const name of fonts)await checkOutput(distFonts,name);
const distShared=path.join(dist,"shared","theme");
await mkdir(distShared,{recursive:true});
await safeDirectory(path.join(dist,"shared"));
await safeDirectory(distShared);
for(const entry of await readdir(distShared,{withFileTypes:true})){
  if(!entry.isFile()||!sharedTheme.includes(entry.name))throw new Error("Unexpected shared theme file: "+entry.name);
}

const sourceFiles=[...sourceRoots,
  ...files.map(n=>"src/"+n),...tests.map(n=>"tests/"+n)];
const archiveEntries=[];
for(const name of sourceFiles)archiveEntries.push([name,await readFile(await safeFile(path.join(root,name)))]);
for(const name of fonts){
  const file=await safeFile(path.join(fontRoot,name));
  archiveEntries.push(["fonts/"+name,await readFile(file)]);
  await copyFile(file,path.join(distFonts,name));
}
for(const name of sharedTheme){
  const file=await safeFile(path.join(sharedRoot,"theme",name));
  archiveEntries.push(["shared/theme/"+name,await readFile(file)]);
  await copyFile(file,path.join(distShared,name));
}
const distSite=path.join(dist,"shared","site");
await mkdir(distSite,{recursive:true});
await safeDirectory(path.join(dist,"shared"));
await safeDirectory(distSite);
for(const entry of await readdir(distSite,{withFileTypes:true})){
  if(!entry.isFile()||!sharedShell.includes(entry.name))throw new Error("Unexpected shared site file: "+entry.name);
}
for(const name of sharedShell){
  const file=await safeFile(path.join(sharedRoot,"site",name));
  archiveEntries.push(["shared/site/"+name,await readFile(file)]);
  await copyFile(file,path.join(distSite,name));
}

// The website shares ../fonts; a standalone dist keeps its fonts alongside it.
for(const name of files){
  const input=await safeFile(path.join(root,"src",name)),output=path.join(dist,name);
  if(name==="style.css"||name==="index.html"){
    const content=(await readFile(input,"utf8")).replaceAll("../fonts/","./fonts/").replaceAll("../shared/theme/","./shared/theme/").replaceAll("../shared/site/","./shared/site/");
    await writeFile(output,content);
  }else await copyFile(input,output);
}
await copyFile(await safeFile(path.join(root,"LICENSE")),path.join(dist,"LICENSE.txt"));
await writeFile(path.join(dist,"eigetsu-source.zip"),makeSourceZip(archiveEntries.map(([name, bytes]) => [name, sourceArchiveBytes(name, bytes)])));
console.log("Built "+outputs.length+" static files and "+fonts.length+" font files in dist.");

if(process.argv.includes("--website")){
  const website=path.resolve(root,"../../website"),target=path.join(website,"viewer");
  await safeDirectory(website);
  await safeFile(path.join(website,"index.html"));
  await mkdir(target,{recursive:true});
  await safeDirectory(target);
  for(const entry of await readdir(target,{withFileTypes:true})){
    if(!entry.isFile()||!outputs.includes(entry.name))throw new Error("Unexpected website file: "+entry.name);
  }
  for(const name of outputs){
    const dest=await checkOutput(target,name);
    if(name==="build-profile.js"){
      await writeFile(dest,publicBuildProfile);
    }else if(name==="index.html"){
      const input=await safeFile(path.join(root,"src",name));
      await writeFile(dest,publicViewerHtml(await readFile(input,"utf8")));
    }else{
      const input=name==="style.css" ? path.join(root,"src",name) : path.join(dist,name);
      await copyFile(await safeFile(input),dest);
    }
  }
  console.log("Copied "+outputs.length+" files to website/viewer.");
}
