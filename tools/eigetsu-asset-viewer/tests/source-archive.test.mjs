// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {makeSourceZip, sourceArchiveBytes} from "../source-archive.mjs";

test("public source entries normalize text and reject private or binary content", () => {
  assert.equal(sourceArchiveBytes("example.js", Buffer.from("a\r\nb\r\n")).toString(), "a\nb\n");
  assert.throws(() => sourceArchiveBytes("example.js", Buffer.from([0])), /Private or binary/);
  assert.throws(() => sourceArchiveBytes("example.js", Buffer.from(["Private", "Extraction"].join("-"))), /Private or binary/);
  assert.throws(() => sourceArchiveBytes("example.js", Buffer.from(["C:", "Users", "example"].join("/"))), /Private or binary/);
});

test("standalone preview serves every browser module",async()=>{
  const preview=await readFile(new URL("../preview.mjs",import.meta.url),"utf8");
  const {previewTypes,excluded}=await import("../tools/modules.mjs");
  const source=await readdir(new URL("../src/",import.meta.url));
  assert.match(preview,/from "\.\/tools\/modules\.mjs"/,"Preview must derive its allowlist from the module registry");
  const excludedFiles=new Set(excluded.map(entry=>entry.file));
  for(const file of source.filter(name=>name.endsWith(".js"))){
    if(excludedFiles.has(file))assert.ok(!previewTypes.has(file),"Excluded file is served: "+file);
    else assert.ok(previewTypes.has(file),"Preview allowlist is missing "+file);
  }
});

test("source ZIP has deterministic stored entries and a valid directory",()=>{
  const entries=[["src/a.js",Buffer.from("123456789")],["LICENSE",Buffer.from("license")]];
  const zip=makeSourceZip(entries);
  assert.deepEqual(zip,makeSourceZip(entries));
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  assert.equal(zip.readUInt16LE(8),0);
  assert.equal(zip.readUInt32LE(14),0xcbf43926);
  const end=zip.length-22;
  assert.equal(zip.readUInt32LE(end),0x06054b50);
  assert.equal(zip.readUInt16LE(end+10),2);
  const central=zip.readUInt32LE(end+16);
  assert.equal(zip.readUInt32LE(central),0x02014b50);
  assert.equal(zip.toString("utf8",30,38),"src/a.js");
  assert.equal(zip.toString("utf8",38,47),"123456789");
});

test("source ZIP rejects unsafe and duplicate paths",()=>{
  for(const name of ["../secret","/absolute","a/../b","a//b","C:\\file","a\\b",""]){
    assert.throws(()=>makeSourceZip([[name,Buffer.alloc(0)]]),/Unsafe/);
  }
  assert.throws(()=>makeSourceZip([["a",Buffer.alloc(0)],["a",Buffer.alloc(0)]]),/duplicate/);
});
