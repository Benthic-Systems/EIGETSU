// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,mkdir,writeFile,rm,realpath} from "node:fs/promises";
import {createHash} from "node:crypto";
import os from "node:os";
import path from "node:path";
import {checkCatalog,hostedImagePath,imageType,publicURL} from "../../website/archive/archive-core.js";
import {verifyHosted} from "./verify-hosted.mjs";

const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=","base64");
const sha256=createHash("sha256").update(png).digest("hex");
const item={name:"Fixture",filename:"fixture.png",category:"Illustration",character:"",
  size:png.length,sha256,hostedPath:"media/fixture.png",imageUrl:"https://example.com/fixture.png"};
const catalog={version:1,title:"Fixture collection",sourcePage:"https://example.com/page",items:[item]};

test("only site-local raster paths can be displayed",()=>{
  assert.equal(hostedImagePath("media/fixture.png"),"media/fixture.png");
  for(const value of ["https://example.com/a.png","//example.com/a.png","../a.png",
    "media/../a.png","media/a.svg","media/a.png?x=1","media/a%2f.png","media/sub/a.png"])
    assert.throws(()=>hostedImagePath(value),undefined,value);
  assert.equal(imageType(png),"image/png");
  assert.throws(()=>imageType(Buffer.from("<svg/>")));
  assert.throws(()=>publicURL("javascript:alert(1)"));
});
test("catalog validates source records and rejects duplicate hashes",async()=>{
  assert.equal(checkCatalog(catalog),catalog);
  assert.throws(()=>checkCatalog({...catalog,items:[item,item]}),/duplicate/);
  const actual=JSON.parse(await readFile(new URL("../../website/archive/catalog.json",import.meta.url),"utf8"));
  checkCatalog(actual);
  assert.equal(actual.items.length,41);
  assert.ok(actual.items.every(item=>item.hostedPath?.startsWith("media/")));
  assert.equal(actual.sourcePage,"https://vivionblue.com/en/pages/fate2612");
  assert.equal(actual.items.reduce((n,x)=>n+x.size,0),31662817);
});
test("hosted files must match the catalog and cannot include unlisted media",async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"eigetsu-hosted-test-"));
  try{
    await mkdir(path.join(dir,"media"));await writeFile(path.join(dir,item.hostedPath),png);
    assert.deepEqual(await verifyHosted(catalog,dir),{records:1,hosted:1});
    await writeFile(path.join(dir,"media","extra.png"),png);
    await assert.rejects(verifyHosted(catalog,dir),/Uncataloged/);
    await rm(path.join(dir,"media","extra.png"));
    await writeFile(path.join(dir,item.hostedPath),Buffer.from("not an image"));
    await assert.rejects(verifyHosted(catalog,dir));
  }finally{
    const actual=await realpath(dir),temp=await realpath(os.tmpdir());
    if(path.dirname(actual)!==temp||!path.basename(actual).startsWith("eigetsu-hosted-test-"))
      throw new Error("Refusing to remove an unexpected test directory.");
    await rm(actual,{recursive:true,force:true});
  }
});
test("landing page links to a storage-free archive",async()=>{
  const home=await readFile(new URL("../../website/index.html",import.meta.url),"utf8");
  const page=await readFile(new URL("../../website/archive/index.html",import.meta.url),"utf8");
  const script=await readFile(new URL("../../website/archive/archive.js",import.meta.url),"utf8");
  assert.match(home,/href="\.\/archive\/"/);
  assert.doesNotMatch(page,/backup|file-input|type="file"/i);
  assert.doesNotMatch(script,/indexedDB|localStorage|createObjectURL|fetchImage/);
});
