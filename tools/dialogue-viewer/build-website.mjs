#!/usr/bin/env node
/* Publishes the Dialogue Viewer into website/dialogue and generates the
   synthetic demo API it points at by default.

   Everything here is fictional sample text from demo.js - no game data is
   copied, and no hosted dataset from EIGETSU-DATA is needed. Run from the
   repository root:

     node tools/dialogue-viewer/build-website.mjs
*/
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "..", "..");
export const VIEWER = HERE;
export const TARGET = path.join(ROOT, "website", "dialogue");

// Allowlisted files only. fatesr.html becomes the section index; the archive
// shell keeps its own page.
const FILES = [
  ["fatesr.html", "index.html"],
  ["index.html", "archive.html"],
  ["fatesr.js", "fatesr.js"],
  ["fatesr-worker.js", "fatesr-worker.js"],
  ["fatesr.css", "fatesr.css"],
  ["arch-core.js", "arch-core.js"],
  ["game-folder.js", "game-folder.js"],
  ["hosted-client.js", "hosted-client.js"],
  ["reading-state.js", "reading-state.js"],
  ["app.js", "app.js"],
  ["core.js", "core.js"],
  ["demo.js", "demo.js"],
  ["styles.css", "styles.css"]
];

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

export function loadDemoCollection(directory = VIEWER) {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(requireText(path.join(directory, "demo.js")), sandbox);
  if (!sandbox.DialogueDemo || !Array.isArray(sandbox.DialogueDemo.entries)) throw new Error("demo.js did not define a sample collection.");
  return sandbox.DialogueDemo;
}

function requireText(file) {
  // Synchronous read keeps the VM bootstrap simple; the file is tiny.
  return process.getBuiltinModule("node:fs").readFileSync(file, "utf8");
}

/* Builds a hosted-API-shaped demo dataset from the fictional sample. */
export function buildDemoDataset(collection, version = "0.1.0") {
  const records = collection.entries.map((entry, index) => {
    const text = {};
    if (entry.ja) text.ja = entry.ja;
    if (entry.en) text.en = entry.en;
    const record = {
      id: "demo/" + String(index + 1).padStart(5, "0"),
      group: index,
      line: 0,
      event: null,
      text
    };
    const meta = {};
    // The sample's own labels are fictional; they are shown as unverified so
    // the public preview never presents an association as fact.
    if (entry.chapter) meta.chapter = { id: "demo-chapter:" + entry.chapter, label: entry.chapter, status: "unknown" };
    if (entry.speaker) meta.speaker = { id: "demo-speaker:" + entry.speaker, label: entry.speaker, status: "unknown" };
    if (Object.keys(meta).length) record.meta = meta;
    return record;
  });
  const body = Buffer.from(records.map(record => JSON.stringify(record)).join("\n") + "\n", "utf8");
  const groups = records.map(record => record.group);
  const shard = {
    name: "0000.jsonl", path: "shards/0000.jsonl", bytes: body.length, sha256: sha256(body),
    lines: records.length, firstId: records[0].id, lastId: records[records.length - 1].id,
    firstGroup: Math.min(...groups), lastGroup: Math.max(...groups)
  };
  const manifest = {
    schema: "eigetsu-dialogue/1",
    dataset: "eigetsu-demo",
    version,
    generated: "2026-12-22T00:00:00.000Z",
    languages: ["ja", "en"],
    languageLabels: { ja: "Japanese", en: "English" },
    counts: { lines: records.length, shards: 1, withEvent: 0 },
    associations: { chapter: "unverified", speaker: "unverified" },
    shards: [shard],
    source: {
      product: "EIGETSU fictional sample",
      kind: "synthetic",
      note: "Fictional placeholder dialogue from demo.js. Not game content and not derived from any game file."
    }
  };
  return { manifest, shardBody: body };
}

/* Writes the static API layout the hosted client fetches:
   <dir>/v1/manifest and <dir>/v1/datasets/<version>/shards/<name>. */
export async function writeDemoApi(directory, collection, version = "0.1.0") {
  const { manifest, shardBody } = buildDemoDataset(collection, version);
  const datasetDir = path.join(directory, "v1", "datasets", version);
  await mkdir(path.join(datasetDir, "shards"), { recursive: true });
  await writeFile(path.join(directory, "v1", "manifest"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(path.join(datasetDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(path.join(datasetDir, "shards", "0000.jsonl"), shardBody);
  return manifest;
}

export async function buildWebsite({ target = TARGET, viewer = VIEWER } = {}) {
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const [from, to] of FILES) {
    await cp(path.join(viewer, from), path.join(target, to));
  }
  await cp(path.join(viewer, "fonts"), path.join(target, "fonts"), { recursive: true });
  // The public preview defaults to the synthetic demo API and says so.
  const indexPath = path.join(target, "index.html");
  let index = await readFile(indexPath, "utf8");
  const anchor = '  <script src="hosted-client.js"></script>';
  if (index.split(anchor).length - 1 !== 1) throw new Error("hosted-client.js script tag not found exactly once.");
  index = index.replace(anchor, '  <script>window.EIGETSU_HOSTED_BASE = "./demo-api";</script>\n' + anchor);
  await writeFile(indexPath, index);
  const collection = loadDemoCollection(viewer);
  const manifest = await writeDemoApi(path.join(target, "demo-api"), collection);
  return { target, lines: manifest.counts.lines, version: manifest.version };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildWebsite();
  console.log("Dialogue viewer published to " + path.relative(ROOT, result.target) +
    " with " + result.lines + " fictional demo lines (dataset " + result.version + ").");
}
