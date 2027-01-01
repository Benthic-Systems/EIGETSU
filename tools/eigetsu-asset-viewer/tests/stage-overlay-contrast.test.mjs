// SPDX-License-Identifier: GPL-3.0-only
// The stage placement boxes keep a verified contrast on both theme surfaces.
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const renderer=await readFile(path.join(root,"src","renderer.js"),"utf8");
const app=await readFile(path.join(root,"src","app.js"),"utf8");

const channel=c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4;
const luminance=rgb=>0.2126*channel(rgb[0])+0.7152*channel(rgb[1])+0.0722*channel(rgb[2]);
const contrast=(a,b)=>{
  const [hi,lo]=luminance(a)>=luminance(b)?[luminance(a),luminance(b)]:[luminance(b),luminance(a)];
  return (hi+0.05)/(lo+0.05);
};

// --eigetsu-surface-raised from the shared theme tokens.
const lightSurface=[0xE2/255,0xD8/255,0xC8/255];
const darkSurface=[0x34/255,0x38/255,0x3E/255];
const paleYellow=[.95,.9,.45];
const deepAmber=[.561,.416,0];

test("the default pale yellow placement colour stays readable on the dark surface",()=>{
  assert.match(renderer,/this\.stageInstanceOverlayColor\|\|\[\.95,\.9,\.45,1\]/);
  assert.ok(contrast(paleYellow,darkSurface)>=3,"pale yellow on the dark surface");
});

test("a deep amber replaces the pale yellow where the surface is light",()=>{
  assert.match(app,/luminance>0\.18\?\[0\.561,0\.416,0,1\]:null/);
  assert.ok(contrast(deepAmber,lightSurface)>=3,"deep amber on the light surface");
  // The faintness this change reports: pale yellow on the light surface.
  assert.ok(contrast(paleYellow,lightSurface)<1.5,"pale yellow on the light surface");
});