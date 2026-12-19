// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {indexFiles, MAX_ARCHIVES, MAX_CANDIDATES} from "../src/fdata-worker.js";

const archive = name => ({name, size: 16, slice() {}});

test("indexes in input order and sends bounded batches with original file indices", async () => {
  const files = [archive("first.fdata"), archive("second.FDATA")];
  const events = [], visited = [];
  const result = await indexFiles(files, event => events.push(event), async file => {
    visited.push(file.name);
    return Array.from({length: file === files[0] ? 502 : 2}, (_, id) => ({id}));
  });
  assert.deepEqual(visited, ["first.fdata", "second.FDATA"]);
  assert.deepEqual(events.map(e => e.type), ["batch", "batch", "progress", "batch", "progress", "done"]);
  const batches = events.filter(e => e.type === "batch");
  assert.deepEqual(batches.map(e => [e.fileIndex, e.entries.length]), [[0, 500], [0, 2], [1, 2]]);
  assert.deepEqual(batches[1].entries, [{id: 500}, {id: 501}]);
  assert.deepEqual(events.filter(e => e.type === "progress").map(e => e.done), [1, 2]);
  assert.deepEqual(result, {type: "done", done: 2, total: 2, count: 504, errors: 0, failures: [], truncated: false});
});

test("a failed archive reports its original index and processing continues", async () => {
  const files = [archive("bad.fdata"), archive("good.fdata"), archive("invalid.fdata")];
  const events = [];
  const result = await indexFiles(files, e => events.push(e), async file => {
    if (file === files[0]) throw new Error("bad header");
    if (file === files[2]) return null;
    return [{id: 7}];
  });
  assert.deepEqual(events.filter(e => e.type === "batch").map(e => e.fileIndex), [1]);
  assert.deepEqual(result.failures, [
    {fileIndex: 0, message: "bad header"},
    {fileIndex: 2, message: "Invalid archive index."}
  ]);
  assert.equal(result.done, 3);
  assert.equal(result.count, 1);
  assert.equal(result.errors, 2);
  assert.equal(result.truncated, false);
  assert.equal(events.at(-1), result);
});

test("invalid local files are counted as failures without calling the reader", async () => {
  const files = [null, archive("wrong.txt"), {...archive("bad.fdata"), size: -1}];
  let calls = 0;
  const result = await indexFiles(files, () => {}, async () => { calls++; return []; });
  assert.equal(calls, 0);
  assert.equal(result.errors, 3);
  assert.deepEqual(result.failures.map(f => f.fileIndex), [0, 1, 2]);
  assert.ok(result.failures.every(f => f.message === "Expected a local .fdata file."));
});

test("candidate limit reports partial results and does not visit subsequent archives", async () => {
  const files = [archive("large.fdata"), archive("next.fdata")];
  const visited = [], batches = [];
  const result = await indexFiles(files, event => {
    if (event.type === "batch") batches.push(event);
  }, async file => {
    visited.push(file.name);
    return Array.from({length: MAX_CANDIDATES + 1}, (_, id) => ({id}));
  });
  assert.deepEqual(visited, ["large.fdata"]);
  assert.equal(result.count, MAX_CANDIDATES);
  assert.equal(result.done, 1);
  assert.equal(result.total, 2);
  assert.equal(result.truncated, true);
  assert.equal(batches.reduce((n, batch) => n + batch.entries.length, 0), MAX_CANDIDATES);
  assert.equal(batches.at(-1).entries.at(-1).id, MAX_CANDIDATES - 1);
});

test("hitting the candidate limit exactly is only truncated when work remains", async () => {
  const entries = Array(MAX_CANDIDATES).fill({id: 0});
  const one = await indexFiles([archive("one.fdata")], () => {}, async () => entries);
  const two = await indexFiles([archive("one.fdata"), archive("two.fdata")], () => {}, async () => entries);
  assert.equal(one.truncated, false);
  assert.equal(two.truncated, true);
  assert.equal(two.done, 1);
});

test("failure details are capped while total error count remains accurate", async () => {
  const files = Array.from({length: 30}, (_, i) => archive(`${i}.fdata`));
  const result = await indexFiles(files, () => {}, async () => { throw new Error("x".repeat(500)); });
  assert.equal(result.errors, 30);
  assert.equal(result.failures.length, 25);
  assert.equal(result.failures[0].message.length, 240);
});

test("invalid requests reject before emitting and empty input completes", async () => {
  const events = [];
  await assert.rejects(indexFiles(null, e => events.push(e)), /Select at most/);
  await assert.rejects(indexFiles(Array(MAX_ARCHIVES + 1), e => events.push(e)), /Select at most/);
  assert.deepEqual(events, []);
  const result = await indexFiles([], e => events.push(e));
  assert.deepEqual(events, [result]);
  assert.deepEqual(result, {type: "done", done: 0, total: 0, count: 0, errors: 0, failures: [], truncated: false});
});
