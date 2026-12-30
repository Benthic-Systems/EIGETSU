import test from "node:test";
import assert from "node:assert/strict";
import {movieContactRow, resolveMovieContactFile, sampleLocalMovie} from "../src/movie-contact-sheets.js";

class Events {
  listeners = new Map();
  addEventListener(name, fn) { this.listeners.set(name, fn); }
  removeEventListener(name, fn) { if (this.listeners.get(name) === fn) this.listeners.delete(name); }
  dispatch(name) { this.listeners.get(name)?.(); }
}

function syntheticBrowser() {
  const video = Object.assign(new Events(), {
    readyState: 0, duration: 18, videoWidth: 640, videoHeight: 360,
    paused: true, playCalls: 0, muted: false, volume: 1, audioTracks: [{enabled: true}],
    load() { this.readyState = 1; queueMicrotask(() => this.dispatch("loadedmetadata")); },
    pause() { this.paused = true; }, removeAttribute() {},
    play() { this.playCalls++; return Promise.resolve(); }
  });
  Object.defineProperty(video, "currentTime", {
    get() { return this._currentTime ?? 0; },
    set(value) { this._currentTime = value; queueMicrotask(() => this.dispatch("seeked")); }
  });
  const fixture = {frames: [], fills: []};
  const canvas = {
    width: 0, height: 0,
    getContext() {
      return {
        fillStyle: "", font: "",
        fillRect(...args) { fixture.fills.push(args); },
        drawImage(source, ...args) { fixture.frames.push({time: source.currentTime, rect: args}); },
        fillText() {}
      };
    },
    toBlob(callback, type) { callback(new Blob([JSON.stringify({fictional: "silent moonlit harbor", ...fixture})], {type})); }
  };
  const documentRef = {createElement(tag) { return tag === "video" ? video : canvas; }};
  let next = 0;
  const liveUrls = new Set(), revoked = [];
  const URLRef = {
    createObjectURL() { const url = "blob:fixture-" + (++next); liveUrls.add(url); return url; },
    revokeObjectURL(url) { revoked.push(url); liveUrls.delete(url); }
  };
  return {documentRef, URLRef, video, fixture, liveUrls, revoked};
}

test("movie rows preserve known labels and leave unknown identities unnamed", () => {
  const row = movieContactRow({fileId: "0abc1234", name: "0abc1234.bin"}, new Map());
  assert.equal(row.identifier, "0abc1234");
  assert.equal(row.label, null);
  assert.equal(movieContactRow({fileId: "0abc1234"}, {"0abc1234": "Audited fictional label"}).label, "Audited fictional label");
});

test("exact identity wins; failures require an explicit manual fallback", async () => {
  const entry = {fileId: "0abc1234", name: "0abc1234.bin"};
  const identity = {fileId: "0abc1234", filename: entry.name, sha256: "a".repeat(64)};
  const read = async () => new Uint8Array([1, 2, 3]);
  const hash = async () => identity.sha256;
  const exact = await resolveMovieContactFile(entry, {entries: [entry], identity, read, hash});
  assert.equal(exact.status, "match");
  assert.equal(exact.exact, true);
  const mismatch = await resolveMovieContactFile(entry, {entries: [entry], identity, read, hash: async () => "b".repeat(64)});
  assert.equal(mismatch.status, "mismatch");
  assert.equal(mismatch.manualRequired, true);
  const unreadable = await resolveMovieContactFile(entry, {entries: [entry], identity, read: async () => { throw Error("Unreadable local candidate"); }, hash});
  assert.equal(unreadable.status, "unreadable");
  assert.equal(unreadable.manualRequired, true);
  let selected = false;
  const manual = await resolveMovieContactFile(entry, {entries: [entry], identity, read,
    hash: async () => "b".repeat(64), chooseManual: async () => { selected = true; return entry; }});
  assert.equal(selected, true);
  assert.equal(manual.status, "manual");
  assert.equal(manual.exact, false);
});

test("known identity verifies every same-identity candidate and fails closed on duplicates or unreadable bytes", async () => {
  const entry = {fileId: "0abc1234", name: "0abc1234.bin"};
  const duplicate = {fileId: "other", name: "0abc1234.bin"};
  const identity = {fileId: entry.fileId, filename: entry.name, sha256: "a".repeat(64)};
  const read = async () => new Uint8Array([1, 2, 3]);
  const unique = await resolveMovieContactFile(entry, {entries: [entry, {fileId: "unrelated", name: "other.bin"}], identity, read, hash: async () => identity.sha256});
  assert.equal(unique.status, "match");
  const ambiguous = await resolveMovieContactFile(entry, {entries: [entry, duplicate], identity, read, hash: async () => identity.sha256});
  assert.equal(ambiguous.status, "ambiguous");
  assert.equal(ambiguous.manualRequired, true);
  const unreadable = await resolveMovieContactFile(entry, {entries: [entry, duplicate], identity, read: async candidate => {if(candidate===duplicate)throw Error("synthetic unreadable candidate");return new Uint8Array([1,2,3]);}, hash: async () => identity.sha256});
  assert.equal(unreadable.status, "unreadable");
  assert.equal(unreadable.manualRequired, true);
});

test("fictional silent local fixture samples a capped set without playback and releases URLs", async () => {
  const browser = syntheticBrowser();
  const file = {name: "fictional-silent.bin", slice: () => new Blob(["generated fixture; no media"]) };
  const sampled = await sampleLocalMovie(file, {documentRef: browser.documentRef, URLRef: browser.URLRef, frameCount: 99});
  assert.equal(sampled.frameTimes.length, 6);
  assert.equal(browser.fixture.frames.length, 6);
  assert.deepEqual(sampled.frameTimes, [1.5, 4.5, 7.5, 10.5, 13.5, 16.5]);
  assert.equal(browser.video.muted, true);
  assert.equal(browser.video.volume, 0);
  assert.equal(browser.video.audioTracks[0].enabled, false);
  assert.equal(browser.video.playCalls, 0);
  assert.ok(sampled.bytes <= 512 * 1024);
  assert.equal(browser.liveUrls.size, 2);
  sampled.release(); sampled.release();
  assert.equal(browser.liveUrls.size, 0);
  assert.equal(browser.revoked.length, 2);
});

test("cancelled exact matching never proceeds to manual selection", async () => {
  const entry = {fileId: "0abc1234", name: "0abc1234.bin"};
  let live = true, manualCalled = false;
  const result = await resolveMovieContactFile(entry, {
    entries: [entry], identity: {fileId: entry.fileId, filename: entry.name, sha256: "a".repeat(64)},
    read: async () => new Uint8Array([1]), hash: async () => { live = false; return "a".repeat(64); },
    isLive: () => live, chooseManual: async () => { manualCalled = true; return entry; }
  });
  assert.equal(result.status, "cancelled");
  assert.equal(manualCalled, false);
});
