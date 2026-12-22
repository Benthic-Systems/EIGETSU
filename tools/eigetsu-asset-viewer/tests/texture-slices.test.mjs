// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {sliceSelector,texturePngName,MAX_SLICE_OPTIONS} from "../src/texture-slices.js";
import {TextureCache,textureCacheKey} from "../src/texture-cache.js";

test("sliceSelector hides single-face textures and clamps selections", () => {
  const single = sliceSelector({slices: 1}, 3);
  assert.equal(single.visible, false);
  assert.equal(single.value, 0);
  assert.deepEqual(single.options, [{value: 0, label: "Face/slice 1 of 1"}]);
  const layered = sliceSelector({slices: 6}, 2);
  assert.equal(layered.visible, true);
  assert.equal(layered.slices, 6);
  assert.equal(layered.value, 2);
  assert.deepEqual(layered.options.map(option => option.value), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(layered.options.map(option => option.label),
    [1, 2, 3, 4, 5, 6].map(n => "Face/slice " + n + " of 6"));
  for (const selected of [-1, 6, 99, 1.5, NaN, "2", null, undefined])
    assert.equal(sliceSelector({slices: 6}, selected).value, 0, "invalid selection " + String(selected));
});

test("sliceSelector tolerates missing or invalid slice counts", () => {
  for (const slices of [undefined, null, 0, -2, NaN, 1.5, Infinity])
    assert.deepEqual(sliceSelector({slices}), {visible: false, slices: 0, capped: false, value: 0, options: []});
  assert.deepEqual(sliceSelector(), {visible: false, slices: 0, capped: false, value: 0, options: []});
});

// Run one function slice of app.js in a minimal DOM, following the existing
// app-fragment test style (see the mesh group harness in formats.test.mjs).
async function appFunction(startMarker, endMarker, context, expression) {
  const app = await readFile(new URL("../src/app.js", import.meta.url), "utf8");
  const start = app.indexOf(startMarker), end = app.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, startMarker + " is present in app.js");
  return runInNewContext(app.slice(start, end) + ";" + expression, context);
}

function fakeSelect() {
  return {hidden: false, children: [], value: "",
    replaceChildren(...items) { this.children = items; }};
}

test("the texture preview selector shows every face/slice and resets safely", async () => {
  const label = fakeSelect(), select = fakeSelect(), note = fakeSelect();
  const context = {textureSlice: 2, sliceSelector,
    option: (value, text) => ({value: String(value), label: text}),
    fmt:String, $: id => id === "texture-slice" ? select : id === "texture-slice-note" ? note : label};
  const options = await appFunction("function textureSliceOptions(texture){", "\nfunction showTexture", context, "textureSliceOptions");
  const state = options({slices: 3});
  assert.equal(state.visible, true);
  assert.equal(label.hidden, false);
  assert.equal(select.value, "2");
  assert.deepEqual(select.children.map(option => option.label),
    ["Face/slice 1 of 3", "Face/slice 2 of 3", "Face/slice 3 of 3"]);
  options({slices: 2}); // the previous selection is out of range now
  assert.equal(select.value, "0");
  assert.equal(context.textureSlice, 0);
  options({slices: 1});
  assert.equal(label.hidden, true);
});

test("the texture cache key includes the face/slice", async () => {
  const decoded = [];
  const context = {
    folder: {name: "Game", entries: [], databases: []},
    textureCache: new TextureCache(64),
    textureCacheKey,
    decodeTexture: (data, index, slice) => { decoded.push([index, slice]); return {rgba: new Uint8ClampedArray(4)}; },
    decodeBC7: image => image
  };
  const getTexture = await appFunction("function getTexture(item,index,slice=0){", "\nfunction ensureViewport", context, "getTexture");
  const item = {name: "tex.g1t", data: {}};
  getTexture(item, 0, 0);
  getTexture(item, 0, 1);
  getTexture(item, 0, 1);
  assert.deepEqual(decoded, [[0, 0], [0, 1]], "slice 1 is decoded once and then cached");
});

test("the face/slice option list is capped for absurd stored counts",()=>{
  const capped=sliceSelector({slices:1e9},5);
  assert.equal(capped.capped,true);
  assert.equal(capped.options.length,MAX_SLICE_OPTIONS);
  assert.equal(capped.value,5);
  assert.equal(sliceSelector({slices:1e9},5000).value,0);
  assert.equal(sliceSelector({slices:555}).capped,false);
});

test("PNG names distinguish slices without changing single-slice names",()=>{
  assert.equal(texturePngName("sample.g1t",2,0,1),"sample_2.png");
  assert.equal(texturePngName("sample.g1t",2,0,6),"sample_2_slice1.png");
  assert.equal(texturePngName("sample.g1t",2,3,6),"sample_2_slice4.png");
});
test("toon ramp uses the selected slice",async()=>{
  const app=await readFile(new URL("../src/app.js",import.meta.url),"utf8");
  assert.match(app,/setRampTexture\(getTexture\(item,textureIndex,textureSlice\)\)/);
});
