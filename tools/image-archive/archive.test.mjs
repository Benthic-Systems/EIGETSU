// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {publicURL,imageType,makeRecord,fetchImage,createArchiveStore,exportBackup,importBackup,LIMITS}
  from "../../website/archive/archive-core.js";

const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=","base64");
const meta={name:"Fixture",filename:"fixture.png",sourcePage:"https://example.com/page",imageUrl:"https://example.com/image.png"};
test("URLs require public HTTPS and reject credentials and local addresses",()=>{
  assert.equal(publicURL("https://example.com/page"),meta.sourcePage);
  for(const url of ["http://example.com/a","https://user:pass@example.com/","https://localhost/",
    "https://127.0.0.1/","https://192.168.0.1/","https://172.16.0.1/","https://10.1.1.1/",
    "https://example.local/","https://[::1]/","https://example.com:8080/","javascript:alert(1)"]){
    assert.throws(()=>publicURL(url),undefined,url);
  }
});
test("image signatures reject active formats and preserve bytes",async()=>{
  assert.equal(imageType(png),"image/png");
  assert.equal(imageType(Uint8Array.from([255,216,255])),"image/jpeg");
  assert.equal(imageType(Buffer.from("GIF89a")),"image/gif");
  assert.equal(imageType(Buffer.from("RIFFxxxxWEBP")),"image/webp");
  assert.throws(()=>imageType(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")));
  const record=await makeRecord(new Blob([png]),meta);
  assert.match(record.sha256,/^[0-9a-f]{64}$/);
  assert.equal(record.mime,"image/png");
  assert.deepEqual(Buffer.from(await record.blob.arrayBuffer()),png);
  await assert.rejects(makeRecord(new Blob([png]),meta,"0".repeat(64)),/hash/);
  await assert.rejects(makeRecord(new Blob([new Uint8Array(LIMITS.image+1)]),meta),/8 MiB/);
});
test("URL import uses CORS without credentials or redirects and bounds responses",async()=>{
  let options;
  const blob=await fetchImage(meta.imageUrl,async(url,opts)=>{
    assert.equal(url,meta.imageUrl);options=opts;return new Response(png);
  });
  assert.deepEqual(options,{mode:"cors",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()),png);
  await assert.rejects(fetchImage(meta.imageUrl,async()=>{throw Error("CORS");}),/source did not allow/);
  await assert.rejects(fetchImage(meta.imageUrl,async()=>new Response("x",{headers:{"content-length":String(LIMITS.image+1)}})),/8 MiB/);
  await assert.rejects(fetchImage(meta.imageUrl,async()=>new Response(new Uint8Array(LIMITS.image+1))),/8 MiB/);
});
test("portable backups round trip and reject altered content",async()=>{
  const record=await makeRecord(new Blob([png]),meta);
  const backup=await exportBackup([record]);
  const restored=await importBackup(backup);
  assert.equal(restored[0].sha256,record.sha256);
  assert.equal(restored[0].sourcePage,record.sourcePage);
  assert.deepEqual(Buffer.from(await restored[0].blob.arrayBuffer()),png);
  const changed=JSON.parse(await backup.text());changed.items[0].sha256="0".repeat(64);
  await assert.rejects(importBackup(new Blob([JSON.stringify(changed)])),/hash/);
  await assert.rejects(importBackup(new Blob(["{}"])),/Unsupported/);
  await assert.rejects(createArchiveStore(null).list(),/unavailable/);
});
test("anniversary catalog has unique metadata and links to its source",async()=>{
  const catalog=JSON.parse(await readFile(new URL("../../website/archive/catalog.json",import.meta.url),"utf8"));
  assert.equal(catalog.version,1);assert.equal(catalog.items.length,41);
  assert.equal(new Set(catalog.items.map(x=>x.sha256)).size,41);
  assert.equal(catalog.items.reduce((n,x)=>n+x.size,0),31662817);
  assert.equal(catalog.sourcePage,"https://vivionblue.com/en/pages/fate2612");
  for(const item of catalog.items){
    assert.match(item.sha256,/^[0-9a-f]{64}$/);
    assert.equal(new URL(publicURL(item.imageUrl)).hostname,"vivionblue.com");
    assert.ok(item.size>0&&item.size<=LIMITS.image);
    assert.equal(path.basename(item.filename),item.filename);
  }
  if(process.env.EIGETSU_ARCHIVE_FIXTURE){
    for(const item of catalog.items){
      const bytes=await readFile(path.join(process.env.EIGETSU_ARCHIVE_FIXTURE,item.filename));
      await makeRecord(new Blob([bytes]),{...item,sourcePage:catalog.sourcePage},item.sha256);
      assert.equal(bytes.length,item.size);
    }
  }
});
test("landing page links to the archive and site does not contain copied artwork",async()=>{
  const html=await readFile(new URL("../../website/index.html",import.meta.url),"utf8");
  assert.match(html,/href="\.\/archive\/"/);
  const page=await readFile(new URL("../../website/archive/index.html",import.meta.url),"utf8");
  assert.match(page,/Import matching folder/);
  assert.doesNotMatch(page,/<img[^>]+src=["']https?:/i);
});
