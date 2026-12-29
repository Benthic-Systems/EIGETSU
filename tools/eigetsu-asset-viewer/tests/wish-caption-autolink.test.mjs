// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {manifest} from "../src/wish-caption-manifest.js";
import {createWishCaptionController} from "../src/wish-captions.js";

test("A Wish auto-link manifest pins the verified movie/archive identities", () => {
  assert.equal(manifest.movieId, "da4428a1");
  assert.equal(manifest.movieSha256, "72c87e7f10fc8742f1aa630ffb26b5dfc883005cf6c508df6cf66591c7fade28");
  assert.equal(manifest.archiveSha256, "1748f2f8dd3fce657b50ec2a8f69af5ee883f6e80849f6ff97b021179e344a1c");
  assert.equal(manifest.captionGroup, 21236);
  assert.equal(manifest.cues.length, 8);
  assert.ok(manifest.cues.every(c => typeof c.id === "string" && Number.isFinite(c.start) && Number.isFinite(c.end)));
});

test("caption controller keeps manual fallback state when auto-link candidate is wrong/missing", async () => {
  const output = {textContent:"", hidden:true};
  const status = {textContent:""};
  const events = new Map();
  const video = {currentTime:0, addEventListener(type, fn){ events.set(type, fn); }};
  let cancelled = 0;
  const controller = createWishCaptionController({
    video, output, status,
    makeResolver: () => ({ async resolve(){ return {status:"archive-mismatch", cues:[]}; }, cancel(){ cancelled++; } })
  });
  const result = await controller.load({name:"movie.bin"}, {name:"170b1e1e.bin"});
  assert.equal(result.status, "archive-mismatch");
  assert.equal(status.textContent, "Dialogue archive identity did not match; captions are off.");
  assert.equal(output.hidden, true);
  assert.equal(cancelled >= 1, true);
});
