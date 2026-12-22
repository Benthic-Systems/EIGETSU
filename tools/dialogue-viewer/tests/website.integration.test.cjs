const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { mkdir, mkdtemp, readFile, writeFile } = require("node:fs/promises");
const hosted = require("../hosted-client.js");

// Minimal static server for the generated demo API layout.
async function serveDirectory(directory) {
  const server = http.createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (pathname.includes("..")) { response.writeHead(400); response.end(); return; }
    try {
      const body = await readFile(path.join(directory, pathname));
      response.writeHead(200);
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end("missing");
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return { base: "http://127.0.0.1:" + server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}

test("the generated demo API feeds the hosted client with fictional data", async () => {
  const { loadDemoCollection, demoApiFiles } = require("../build-website.cjs");
  const collection = loadDemoCollection();
  const directory = await mkdtemp(path.join(os.tmpdir(), "eigetsu-demo-"));
  const { manifest, files } = demoApiFiles(collection);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(directory, name);
    await mkdir(file.replace(/[\\/][^\\/]+$/, ""), { recursive: true });
    await writeFile(file, content);
  }
  const server = await serveDirectory(directory);
  try {
    const result = await hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch });
    assert.equal(result.complete, true);
    assert.equal(result.records.length, collection.entries.length);
    assert.equal(result.manifest.source.kind, "synthetic");
    assert.equal(result.manifest.dataset, "eigetsu-demo");
    assert.ok(result.records.every(record => record.id.startsWith("demo/")));
    // No game identifiers or assets leak into the public preview.
    for (const record of result.records) {
      assert.doesNotMatch(record.id, /fatesr|TEV|ADV\d|\.g1[mtems]/);
      assert.deepEqual(Object.keys(record).filter(key => !["id", "group", "line", "event", "text", "meta"].includes(key)), []);
    }
    // Fictional labels stay explicitly unverified.
    const labelled = result.records.filter(record => record.meta && record.meta.speaker);
    assert.ok(labelled.length > 0);
    assert.ok(labelled.every(record => record.meta.speaker.status === "unknown"));

    const lines = hosted.toViewerLines(result.records, result.manifest);
    assert.equal(lines.ids.length, collection.entries.length);
    assert.deepEqual(Array.from(lines.languages), ["ja", "en", "ko", "zh-Hans", "zh-Hant"]);
    assert.equal(lines.texts[0][10], ""); // demo-011 has no Japanese
    assert.equal(lines.texts[1][11], ""); // demo-012 has no English
  } finally {
    await server.close();
  }
  assert.equal(manifest.source.kind, "synthetic");
});

test("the published website dialogue section uses the synthetic demo API", async () => {
  const root = path.resolve(__dirname, "..", "..", "..");
  const index = await readFile(path.join(root, "website", "dialogue", "index.html"), "utf8");
  const match = index.match(/window\.EIGETSU_HOSTED_BASE = "([^"]+)"/);
  assert.ok(match, "the published page sets a hosted base");
  const manifest = JSON.parse(await readFile(path.join(root, "website", "dialogue", "demo-api", "v1", "manifest"), "utf8"));
  assert.equal(manifest.source.kind, "synthetic");
  assert.match(manifest.source.note, /Fictional/);
  // The injected value is relative, so it must resolve against the page
  // address and load through the hosted client exactly as the site does.
  const server = await serveDirectory(path.join(root, "website"));
  try {
    const page = new URL("/dialogue/index.html", server.base);
    const base = new URL(match[1], page).href;
    const result = await hosted.fetchDataset({ baseUrl: base, fetchImpl: fetch });
    assert.equal(result.complete, true);
    assert.equal(result.manifest.dataset, "eigetsu-demo");
    assert.equal(result.records.length, manifest.counts.lines);
    assert.equal(result.manifest.source.kind, "synthetic");
  } finally {
    await server.close();
  }
});
