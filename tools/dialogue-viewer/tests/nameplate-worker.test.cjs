// Issue #162: the worker attaches the nameplate index to every corpus line.
// Synthetic archive only (nameplate-fixtures.cjs); no game data.
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Arch = require("../arch-core.js");
const TextFormat = require("../text-format.js");
const { buildNameplateArchive } = require("./nameplate-fixtures.cjs");

function createWorker() {
  const source = fs.readFileSync(path.resolve(__dirname, "..", "fatesr-worker.js"), "utf8");
  const messages = [];
  const sandbox = {
    DialogueArch: Arch,
    DialogueTextFormat: TextFormat,
    importScripts: () => {},
    postMessage: message => messages.push(message),
    performance: { now: () => Date.now() },
    console
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { messages, load: file => sandbox.onmessage({ data: { type: "load", file } }) };
}

test("worker posts an aligned nameplate table and per-line states", async () => {
  const { bytes } = buildNameplateArchive();
  const worker = createWorker();
  await worker.load(new Blob([bytes]));
  const done = worker.messages.find(message => message.type === "done");
  assert.ok(done, "expected a done message");

  assert.ok(done.nameplateTable, "nameplate table bundle posted");
  assert.equal(done.nameplateTable.slots, 751);
  assert.deepEqual(Array.from(done.nameplateTable.tableIndices), [21247, 21248, 21249, 21250, 21251]);
  assert.equal(done.nameplateInfo.available, true);
  assert.equal(done.nameplateInfo.groupStart, 20077);

  assert.equal(done.nameplates.length, done.ids.length, "one nameplate entry per corpus line");
  // The seven dialogue rows are the first group and all carry text.
  assert.equal(done.nameplates[0].slot, 260);
  assert.equal(done.nameplates[0].code, "ok");
  assert.equal(done.nameplates[2].slot, 1);
  assert.equal(done.nameplates[3].slot, 10);
  assert.equal(done.nameplates[4].slot, 50);
  assert.equal(done.nameplates[5].code, "ambiguous-slot");
  assert.equal(done.nameplates[6].code, "out-of-range");
  // Name-table rows and every other group carry no nameplate state.
  assert.equal(done.nameplates[7], null);

  // The posted table resolves localized labels for the worker's row states.
  assert.equal(Arch.nameplateLabel(done.nameplateTable, done.nameplates[0], 1), "NP EN Guide");
  assert.equal(Arch.nameplateLabel(done.nameplateTable, done.nameplates[2], 0), "NP JA One");
  assert.equal(Arch.nameplateLabel(done.nameplateTable, done.nameplates[4], 1), "NP EN Crowd");
  assert.equal(Arch.nameplateLabel(done.nameplateTable, done.nameplates[5], 1), "");

  // The dialogue event ids are still attached by the existing event path.
  assert.equal(done.eventIds[0], "TEV00_00_000");
  assert.equal(done.eventIds[2], "TEV00_01_000");
});

test("worker keeps working when the nameplate profile does not match", async () => {
  // No name tables: the channel is unavailable but dialogue lines still load.
  const { bytes } = buildNameplateArchive({ omitName: true });
  const worker = createWorker();
  await worker.load(new Blob([bytes]));
  const done = worker.messages.find(message => message.type === "done");
  assert.ok(done);
  assert.equal(done.nameplateTable, null);
  assert.equal(done.nameplateInfo.available, false);
  assert.match(done.nameplateInfo.reason, /name-table/);
  assert.ok(done.ids.length >= 7);
  assert.ok(done.nameplates.every(value => value === null));
});
