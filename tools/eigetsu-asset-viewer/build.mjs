// SPDX-License-Identifier: GPL-3.0-only
import {mkdir, readdir, lstat, copyFile, readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {makeSourceZip} from "./source-archive.mjs";
const root=path.dirname(fileURLToPath(import.meta.url)),src=path.join(root,"src"),dist=path.join(root,"dist");
const files=["index.html","style.css","app.js","formats.js","renderer.js","demo.js","obj.js","catalog.js","fdata.js","fdata-worker.js","FData-GPL-3.0.txt","third-party-notices.txt"];
const tests=["catalog.test.mjs","catalog-focus.browser.mjs","fdata-worker.test.mjs","fdata.test.mjs","fixtures.mjs","formats.test.mjs","obj.test.mjs","privacy.test.mjs","source-archive.test.mjs","website.integration.mjs"];
const sourceFiles=["LICENSE","README.md","package.json","build.mjs","preview.mjs","source-archive.mjs",
  ...files.map(n=>"src/"+n),...tests.map(n=>"tests/"+n)];
const outputs=[...files,"LICENSE.txt","eigetsu-source.zip"];
await mkdir(dist,{recursive:true});
const info=await lstat(dist);
if(!info.isDirectory()||info.isSymbolicLink())throw new Error("Unsafe dist directory.");
for(const entry of await readdir(dist,{withFileTypes:true})) {
  if(!entry.isFile()||!outputs.includes(entry.name))throw new Error("Unexpected deploy file: "+entry.name);
}
async function safeInput(name){
  const input=path.join(root,name),st=await lstat(input);
  if(!st.isFile()||st.isSymbolicLink())throw new Error("Unsafe source: "+name);
  return input;
}
for(const name of outputs){
  const output=path.join(dist,name);
  try{const dest=await lstat(output);if(!dest.isFile()||dest.isSymbolicLink())throw new Error("Unsafe output: "+name);}
  catch(e){if(e.code!=="ENOENT")throw e;}
}
const archiveEntries=[];
for(const name of sourceFiles)archiveEntries.push([name,await readFile(await safeInput(name))]);
for(const name of files)await copyFile(await safeInput("src/"+name),path.join(dist,name));
await copyFile(await safeInput("LICENSE"),path.join(dist,"LICENSE.txt"));
await writeFile(path.join(dist,"eigetsu-source.zip"),makeSourceZip(archiveEntries));
console.log("Built "+outputs.length+" static files in dist, including corresponding source.");


// Copy only the verified static output into the EIGETSU Pages site.
if(process.argv.includes("--website")){
  const website=path.resolve(root,"../../website"),target=path.join(website,"viewer");
  const siteInfo=await lstat(website),home=await lstat(path.join(website,"index.html"));
  if(!siteInfo.isDirectory()||siteInfo.isSymbolicLink()||!home.isFile()||home.isSymbolicLink())
    throw new Error("Unsafe website directory.");
  await mkdir(target,{recursive:true});
  const targetInfo=await lstat(target);
  if(!targetInfo.isDirectory()||targetInfo.isSymbolicLink())throw new Error("Unsafe viewer directory.");
  for(const entry of await readdir(target,{withFileTypes:true})){
    if(!entry.isFile()||!outputs.includes(entry.name))throw new Error("Unexpected website file: "+entry.name);
  }
  for(const name of outputs){
    const dest=path.join(target,name);
    try{const st=await lstat(dest);if(!st.isFile()||st.isSymbolicLink())throw new Error("Unsafe website output: "+name);}
    catch(e){if(e.code!=="ENOENT")throw e;}
    await copyFile(path.join(dist,name),dest);
  }
  console.log("Copied "+outputs.length+" files to website/viewer.");
}
