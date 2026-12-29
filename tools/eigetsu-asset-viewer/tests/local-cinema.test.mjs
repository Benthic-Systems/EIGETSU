// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createLocalCinema} from "../src/local-cinema.js";
import {localCinematicLabel} from "../src/catalog.js";

function fixture() {
  const listeners = new Map(), elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      hidden: true, value: "", paused: true, currentTime: 0, duration: 20,
      classList: {toggle() {}}, setAttribute() {},
      addEventListener(name, fn) { listeners.set(id + ":" + name, fn); },
      pause() { this.paused = true; },
      play() { this.paused = false; return Promise.resolve(); },
      replaceChildren() {}
    });
    return elements.get(id);
  }
  const root = {querySelector: s => element(s.slice(1)), querySelectorAll: () => [], classList: {toggle() {}}};
  const stored = new Map();
  const storage = {getItem: k => stored.get(k), setItem: (k,v) => stored.set(k,v)};
  const player = createLocalCinema(root, storage);
  return {player, element, fire: (id, event, value) => listeners.get(id + ":" + event)({target:{value}}), stored};
}
test("local cinematic mode, seek, volume and close", () => {
  const {player,element,fire,stored} = fixture();
  player.open({});
  assert.equal(element("local-cinema-dock").hidden, false);
  fire("local-cinema-mode","change","classic");
  assert.equal(element("movie-video").controls, true);
  assert.equal(element("local-cinema-dock").hidden, true);
  fire("local-cinema-mode","change","unified");
  fire("local-cinema-seek","input","8");
  assert.equal(element("movie-video").currentTime, 8);
  fire("local-cinema-volume","input","30");
  assert.equal(element("movie-video").volume, 0.3);
  assert.equal(JSON.parse(stored.get("eigetsu.local-cinema.v1")).volume, 0.3);
  player.close();
  assert.equal(element("local-cinema-options").hidden, true);
  assert.equal(element("movie-video").paused, true);
});
test("catalog label carries the user-audited ID and hash without timing", () => {
  const label = localCinematicLabel;
  assert.ok(label);
  assert.equal(label.sha256, "72c87e7f10fc8742f1aa630ffb26b5dfc883005cf6c508df6cf66591c7fade28");
  assert.equal(label.fileId, "da4428a1");
});
test("all local player elements are present in the viewer", async () => {
  const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("../src/local-cinema.js", import.meta.url), "utf8");
  for (const [,id] of js.matchAll(/q\("([^"]+)"\)/g)) assert.ok(html.includes('id="' + id + '"'), id);
});
