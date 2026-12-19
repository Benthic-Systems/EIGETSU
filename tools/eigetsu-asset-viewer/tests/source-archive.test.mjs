// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {makeSourceZip} from "../source-archive.mjs";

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
