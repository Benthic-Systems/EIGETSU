// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {motionBindFit, ROTATION, POSITION} from "../src/motion.js";

const joint = (translation, parent = -1) => ({parent, translation, rotation: [0, 0, 0, 1], scale: [1, 1, 1], w: 1});
// One constant segment over the whole clip, so the sample is the given value.
const positionTrack = (value, length = 60) => ({
  channel: POSITION, frames: Float64Array.from([0, length]),
  coefs: [[[...value], [0, 0, 0], [0, 0, 0], [0, 0, 0]]]
});
const rotationTrack = (length = 60) => ({
  channel: ROTATION, frames: Float64Array.from([0, length]),
  coefs: [[[0, 0, 0, 1], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]]
});
const motionOf = (tracks, length = 60) => ({length, bones: tracks.map((track, boneId) => ({boneId, tracks: track ? [track] : []}))});
const skeletonOf = (translations) => ({
  joints: translations.map(value => joint(value)),
  mapping: translations.map((_, index) => index)
});

test("motionBindFit is zero when the motion positions equal the bind translations", () => {
  const skeleton = skeletonOf(Array.from({length: 10}, () => [0, 1, 0]));
  const motion = motionOf(Array.from({length: 10}, () => positionTrack([0, 1, 0])));
  const fit = motionBindFit(motion, skeleton, 0);
  assert.equal(fit.samples, 10);
  assert.equal(fit.medianDeviation, 0);
  assert.equal(fit.likelyForeign, false);
});

test("motionBindFit flags translations far outside the bind extent", () => {
  const skeleton = skeletonOf(Array.from({length: 10}, () => [0, 1, 0]));
  const motion = motionOf(Array.from({length: 10}, () => positionTrack([1000, 1000, 1000])));
  const fit = motionBindFit(motion, skeleton, 0);
  assert.ok(fit.medianDeviation > 1000);
  assert.ok(fit.medianDeviation > fit.limit);
  assert.equal(fit.likelyForeign, true);
});

test("motionBindFit ignores unmapped bones", () => {
  const skeleton = skeletonOf(Array.from({length: 10}, () => [0, 1, 0]));
  skeleton.mapping[2] = 0xFFFF;
  const tracks = Array.from({length: 10}, (_, index) => positionTrack(index === 2 ? [9000, 9000, 9000] : [0, 1, 0]));
  const fit = motionBindFit(motionOf(tracks), skeleton, 0);
  assert.equal(fit.samples, 9);
  assert.equal(fit.medianDeviation, 0);
  assert.equal(fit.likelyForeign, false);
});

test("motionBindFit needs enough samples before calling a motion foreign", () => {
  const skeleton = skeletonOf(Array.from({length: 4}, () => [0, 1, 0]));
  const motion = motionOf(Array.from({length: 4}, () => positionTrack([900, 900, 900])));
  const fit = motionBindFit(motion, skeleton, 0);
  assert.equal(fit.samples, 4);
  assert.equal(fit.likelyForeign, false);
});

test("motionBindFit keeps a single offset bone from flagging the whole motion", () => {
  const skeleton = skeletonOf(Array.from({length: 10}, () => [0, 1, 0]));
  const tracks = Array.from({length: 10}, (_, index) => positionTrack(index === 0 ? [1000, 0, 0] : [0, 1, 0]));
  assert.equal(motionBindFit(motionOf(tracks), skeleton, 0).likelyForeign, false);
});

test("motionBindFit returns null for rotation-only motions", () => {
  const skeleton = skeletonOf(Array.from({length: 10}, () => [0, 1, 0]));
  const motion = motionOf(Array.from({length: 10}, () => rotationTrack()));
  assert.equal(motionBindFit(motion, skeleton, 0), null);
});

test("motionBindFit samples the requested frame", () => {
  const skeleton = skeletonOf(Array.from({length: 10}, () => [0, 1, 0]));
  // x(t) = 1000*t on one segment over [0, 60], so frame 0 is bind and frame 30 is far.
  const varying = {
    channel: POSITION, frames: Float64Array.from([0, 60]),
    coefs: [[[0, 1, 0], [1000, 0, 0], [0, 0, 0], [0, 0, 0]]]
  };
  const motion = motionOf(Array.from({length: 10}, () => varying));
  assert.equal(motionBindFit(motion, skeleton, 0).likelyForeign, false);
  assert.equal(motionBindFit(motion, skeleton, 30).likelyForeign, true);
});

// App-level wiring: the status strings applyMotionFrame builds from the
// sampled pose and the bind fit. The function is sliced out of app.js and run
// in a minimal VM, like the other app tests.
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const appStart = app.indexOf("function applyMotionFrame(){");
const appEnd = app.indexOf("function tickMotion(", appStart);
assert.ok(appStart >= 0 && appEnd > appStart, "the motion frame block is present in app.js");

function frameHarness(tracks) {
  const statuses = [];
  const skeleton = {joints: tracks.map((_, index) => joint([0, 1, 0], index ? 0 : -1)), mapping: tracks.map((_, index) => index)};
  const motion = motionOf(tracks);
  const context = {
    motionBindFit, fmt: String, motionFrame: 0,
    motionBlendSelection: -1, motionBlendWeight: 0, motionSelection: 0,
    motions: [{motion}], currentMotion: () => ({motion}),
    selected: () => ({kind: "model", data: {skeleton}}),
    applyCameraFrame: () => false,
    samplePose: () => new Map([[0, {rotation: [0, 0, 0, 1]}]]),
    blendFrame: () => 0, blendPoses: () => null, cachedBindPose: () => null,
    viewport: {skeleton: {}, setPose: () => true},
    updateClothAnchoring: () => {}, motionStatus: text => statuses.push(text),
    motionPlaying: false, stopMotion: () => {}, cameraMotionEnabled: false,
    motionMatched: false, motionApplied: false
  };
  const run = runInNewContext(app.slice(appStart, appEnd) + ";({applyMotionFrame})", context);
  return {run, statuses};
}

test("the motion status names the heuristic match count", () => {
  const {run, statuses} = frameHarness(Array.from({length: 10}, () => positionTrack([0, 1, 0])));
  run.applyMotionFrame();
  assert.equal(statuses.at(-1), "Motion sampled on 1 of 10 bone tracks (heuristic bone-ID match).");
});

test("the motion status warns when the bind fit is foreign", () => {
  const {run, statuses} = frameHarness(Array.from({length: 10}, () => positionTrack([1000, 1000, 1000])));
  run.applyMotionFrame();
  assert.match(statuses.at(-1), /^Motion sampled on 1 of 10 bone tracks \(heuristic bone-ID match\)\. /);
  assert.match(statuses.at(-1), /Its translations do not fit this skeleton \(median \d+(\.\d+)? vs a 2-unit bind extent\): it likely belongs to another character\.$/);
});
