const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const hosted = require("../hosted-client.js");

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const jsonl = records => records.map(record => JSON.stringify(record)).join("\n") + "\n";

const records = [
  { id: "fixture/1000/0000", group: 1000, line: 0, event: "SYN00_00_000", text: { ja: "合成一", en: "Synthetic one", ko: "합성 하나" }, meta: { chapter: { id: "c1", label: "Fixture Chapter", status: "verified" }, speaker: { id: "s1", status: "hypothesis" } } },
  { id: "fixture/1000/0001", group: 1000, line: 1, event: null, text: { ja: "合成二", en: "Synthetic two" }, meta: { chapter: { id: "c2", status: "strongly-supported" } } },
  { id: "fixture/1001/0000", group: 1001, line: 0, event: "SYN01_00_000", text: { en: "Synthetic three" }, meta: { chapter: { id: "c3", label: "Guess", status: "hypothesis" } } }
];

function fixture() {
  const shardRecords = [records.slice(0, 2), records.slice(2)];
  const shards = shardRecords.map((list, index) => {
    const bytes = Buffer.from(jsonl(list), "utf8");
    const groups = list.map(record => record.group);
    return {
      name: String(index).padStart(4, "0") + ".jsonl",
      path: "shards/" + String(index).padStart(4, "0") + ".jsonl",
      bytes: bytes.length, sha256: sha256(bytes), lines: list.length,
      firstId: list[0].id, lastId: list[list.length - 1].id,
      firstGroup: Math.min(...groups), lastGroup: Math.max(...groups)
    };
  });
  const mappingBytes = Buffer.from(JSON.stringify({ schemaVersion: 1, source: { dialogueGroup: [1000], containerBytes: 12345 }, associations: [] }), "utf8");
  const manifest = {
    schema: "eigetsu-dialogue/1", dataset: "fixture", version: "0.1.0",
    generated: "2026-12-22T00:00:00.000Z", languages: ["ja", "en", "ko"],
    counts: { lines: records.length, shards: shards.length, withEvent: 2 },
    containers: [{ id: "fixture.bin", bytes: 12345 }],
    mappings: [{ kind: "chapter", path: "mappings/chapter.json", sha256: sha256(mappingBytes), bytes: mappingBytes.length }],
    shards: shards.map(shard => ({ ...shard })),
    source: { product: "Representative fixture", kind: "synthetic" }
  };
  return {
    manifest,
    bodies: new Map(shards.map((shard, i) => [shard.path, Buffer.from(jsonl(shardRecords[i]), "utf8")])),
    mappingBytes
  };
}

async function serve(data) {
  const seen = [];
  const server = http.createServer((request, response) => {
    seen.push({ method: request.method, url: request.url, headers: request.headers });
    const version = data.manifest.version;
    let body = null;
    if (request.url === "/v1/manifest") body = Buffer.from(JSON.stringify(data.manifest));
    else {
      const match = request.url.match(new RegExp("^/v1/datasets/" + version.replace(/\./g, "\\.") + "/(shards/[0-9]{4}\\.jsonl)$"));
      if (match) body = data.bodies.get(match[1]);
      if (!body && request.url === "/v1/datasets/" + version + "/mappings/chapter.json") body = data.mappingBytes;
    }
    if (!body) { response.writeHead(404); response.end("missing"); return; }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(body);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  return { base, seen, close: () => new Promise(resolve => server.close(resolve)) };
}

test("the base URL must be http(s) and must not carry credentials", () => {
  assert.equal(hosted.parseBaseUrl("https://api.example/"), "https://api.example");
  assert.equal(hosted.parseBaseUrl("https://api.example/prefix/"), "https://api.example/prefix");
  assert.throws(() => hosted.parseBaseUrl(""), /Enter the address/);
  assert.throws(() => hosted.parseBaseUrl("ftp://api.example"), /http or https/);
  assert.throws(() => hosted.parseBaseUrl("https://user:pass@api.example"), /credentials/);
  assert.throws(() => hosted.parseBaseUrl("not a url"), /not a valid/);
});

test("a hosted dataset is fetched anonymously, verified and mapped", async () => {
  const data = fixture();
  const server = await serve(data);
  try {
    const result = await hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch });
    assert.equal(result.manifest.version, "0.1.0");
    assert.equal(result.records.length, 3);
    assert.equal(result.requests, 4); // manifest, two shards, one mapping
    assert.equal(result.hashesVerified, true);
    assert.equal(result.mappings.length, 1);
    assert.equal(result.mappings[0].kind, "chapter");
    assert.equal(result.mappings[0].data.schemaVersion, 1);
    assert.equal(result.manifest.containers[0].id, "fixture.bin");
    assert.equal(result.manifest.shards[0].firstGroup, 1000);
    for (const request of server.seen) {
      assert.equal(request.method, "GET");
      assert.equal(request.headers.authorization, undefined);
      assert.equal(request.headers.cookie, undefined);
      assert.match(request.url, /^\/v1\//);
    }

    const lines = hosted.toViewerLines(result.records, result.manifest);
    assert.deepEqual(Array.from(lines.languages), ["ja", "en", "ko", "zh-Hans", "zh-Hant"]);
    assert.deepEqual(Array.from(lines.groupStarts), [1000, 1000, 1001]);
    assert.deepEqual(Array.from(lines.lineNumbers), [0, 1, 0]);
    assert.deepEqual(Array.from(lines.eventIds), ["SYN00_00_000", null, "SYN01_00_000"]);
    assert.equal(lines.texts[0][0], "合成一");
    assert.equal(lines.texts[2][0], "합성 하나");
    assert.equal(lines.texts[0][2], ""); // a missing language is empty, never shifted
    assert.equal(lines.keys[0], "合成一\nsynthetic one\n합성 하나");
    assert.deepEqual(lines.associations[0].map(item => item.kind + ":" + item.status), ["chapter:verified", "speaker:hypothesis"]);
  } finally { await server.close(); }
});

test("a group range fetches only the covering shards and reports partial data", async () => {
  const data = fixture();
  const server = await serve(data);
  try {
    const partial = await hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch, groups: { from: 1001, to: 1001 } });
    assert.equal(partial.complete, false);
    assert.equal(partial.shardsLoaded, 1);
    assert.equal(partial.shardsTotal, 2);
    assert.deepEqual(Array.from(partial.records, record => record.id), ["fixture/1001/0000"]);
    assert.equal(partial.mappings.length, 0); // container-bound mappings need the whole container
    const shardRequests = server.seen.filter(request => request.url.includes("/shards/")).map(request => request.url);
    assert.deepEqual(shardRequests, ["/v1/datasets/0.1.0/shards/0001.jsonl"]);
    const full = await hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch });
    assert.equal(full.complete, true);
    await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch, groups: { from: 9, to: 10 } }), /No hosted shards/);
    await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch, groups: { from: 5, to: 1 } }), /group range is invalid/);
  } finally { await server.close(); }
});

test("unordered, overlapping or mis-bounded shards are rejected", async () => {
  const data = fixture();
  const server = await serve(data);
  try {
    const [first, second] = data.manifest.shards;
    data.manifest.shards = [second, first];
    await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch }), /ordered by group/);
    data.manifest.shards = [first, { ...second, firstGroup: first.lastGroup }];
    await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch }), /must not overlap/);
    // A record outside its shard's declared bounds would make ranges lie.
    data.manifest.shards = [first, { ...second, firstGroup: 1002, lastGroup: 1002 }];
    await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch }), /outside its declared group range/);
    // Selecting by range also rejects a manifest whose bounds are wrong.
    data.manifest.shards = [first, { ...second, firstGroup: first.lastGroup, lastGroup: 1001 }];
    await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch, groups: { from: 1001, to: 1001 } }), /must not overlap/);
  } finally { await server.close(); }
});

test("only verified labels are promoted when building an archive collection", () => {
  const data = fixture();
  const collection = hosted.toCollection(records, data.manifest);
  assert.equal(collection.entries[0].chapter, "Fixture Chapter");
  assert.equal(collection.entries[0].speaker, undefined); // hypothesis stays out of the name fields
  assert.equal(collection.entries[1].chapter, "c2 (candidate)");
  assert.equal(collection.entries[2].chapter, undefined); // hypothesis is not a chapter
  assert.equal(collection.entries[0].ja, "合成一");
});

test("tampered shards, wrong sizes, duplicates and schema drift are rejected", async () => {
  {
    const data = fixture();
    data.manifest.shards[0].sha256 = "0".repeat(64);
    const server = await serve(data);
    try { await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch }), /content hash/); }
    finally { await server.close(); }
  }
  {
    const data = fixture();
    data.manifest.shards[0].bytes = 1;
    const server = await serve(data);
    try { await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch }), /wrong size/); }
    finally { await server.close(); }
  }
  {
    const data = fixture();
    data.manifest.schema = "eigetsu-dialogue/2";
    const server = await serve(data);
    try { await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch }), /Unsupported hosted dataset schema/); }
    finally { await server.close(); }
  }
  {
    const data = fixture();
    data.manifest.shards[0].path = "shards/../0000.jsonl";
    const server = await serve(data);
    try { await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch }), /unexpected path/); }
    finally { await server.close(); }
  }
  {
    const data = fixture();
    const key = "shards/0001.jsonl";
    const lines = data.bodies.get(key).toString("utf8").trim().split("\n").map(line => JSON.parse(line));
    lines[0].id = "fixture/1000/0000"; // duplicate ID across shards
    const bytes = Buffer.from(jsonl(lines), "utf8");
    data.bodies.set(key, bytes);
    Object.assign(data.manifest.shards[1], { bytes: bytes.length, sha256: sha256(bytes), firstId: lines[0].id });
    const server = await serve(data);
    try { await assert.rejects(hosted.fetchDataset({ baseUrl: server.base, fetchImpl: fetch }), /repeats a line ID/); }
    finally { await server.close(); }
  }
  {
    const data = fixture();
    const server = await serve(data);
    try { await assert.rejects(hosted.fetchDataset({ baseUrl: server.base + "/missing", fetchImpl: fetch }), /HTTP 404/); }
    finally { await server.close(); }
  }
});

test("placeholder-only rows are metadata, and keys follow display order", () => {
    const manifest = { languages: ["ja", "en"], version: "0.1.0", dataset: "fixture" };
    const lines = hosted.toViewerLines([
      { id: "a", group: 1, line: 0, event: null, text: { ja: "0", en: "" } },
      { id: "b", group: 1, line: 1, event: null, text: { en: "Hello", ja: "こんにちは" } }
    ], manifest);
    assert.deepEqual(Array.from(lines.ids), ["b"]);
    assert.equal(lines.keys[0], "こんにちは\nhello");
  });

test("manifest and record validation is aligned with the dataset library", () => {
  assert.throws(() => hosted.validateManifest({
    schema: "eigetsu-dialogue/1", dataset: "x", version: "0.1.0", languages: ["ja"],
    counts: { lines: 1 }, shards: [{ name: "0000.jsonl", path: "shards/0000.jsonl", bytes: 1, sha256: "a".repeat(64), lines: 1, firstGroup: 0, lastGroup: 0 }],
    containers: [{ id: "..", bytes: 1 }]
  }), /invalid container identity/);
  assert.throws(() => hosted.validateManifest({
    schema: "eigetsu-dialogue/1", dataset: "x", version: "0.1.0", languages: ["ja"], languageLabels: { fr: "French" },
    counts: { lines: 1 }, shards: [{ name: "0000.jsonl", path: "shards/0000.jsonl", bytes: 1, sha256: "a".repeat(64), lines: 1, firstGroup: 0, lastGroup: 0 }]
  }), /undeclared language: fr/);
  assert.throws(() => hosted.validateRecord({ id: "a", group: 0, line: 0, text: { ja: "   " } }, ["ja"], "line"), /no non-empty text/);
  // The ext bound counts UTF-8 bytes, exactly like the dataset library.
  assert.throws(() => hosted.validateRecord({ id: "a", group: 0, line: 0, text: { ja: "x" }, ext: { "eigetsu/story": "中".repeat(6000) } }, ["ja"], "line"), /too large/);
});

test("records with asset fields or undeclared languages are rejected", () => {
  assert.throws(() => hosted.validateRecord({ id: "a", group: 0, line: 0, text: { ja: "x" }, audio: "voice.ogg" }, ["ja"], "line"), /unsupported field/);
  assert.throws(() => hosted.validateRecord({ id: "a", group: 0, line: 0, text: { fr: "x" } }, ["ja"], "line"), /undeclared language/);
  assert.throws(() => hosted.validateRecord({ id: "a", group: 0, line: 0, text: {} }, ["ja"], "line"), /no text/);
  assert.throws(() => hosted.validateRecord({ id: "a", group: 0, line: 0, text: { ja: "x" }, meta: { chapter: { status: "certain" } } }, ["ja"], "line"), /invalid status/);
  // Forward-compatible ext namespaces are accepted and preserved...
  const withExt = hosted.validateRecord({ id: "a", group: 0, line: 0, text: { ja: "x" }, ext: { "eigetsu/story": { sequence: 2 } } }, ["ja"], "line");
  assert.equal(withExt.ext["eigetsu/story"].sequence, 2);
  // ...but never an unnamespaced or asset-shaped field.
  assert.throws(() => hosted.validateRecord({ id: "a", group: 0, line: 0, text: { ja: "x" }, ext: { Story: {} } }, ["ja"], "line"), /invalid namespace/);
  assert.throws(() => hosted.validateRecord({ id: "a", group: 0, line: 0, text: { ja: "x" }, texture: "x.png" }, ["ja"], "line"), /unsupported field/);
});

test("shipped viewer files contain no repository or API credentials", () => {
  const files = ["fatesr.html", "fatesr.js", "hosted-client.js", "game-folder.js", "arch-core.js", "fatesr-worker.js"];
  const patterns = [/ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /\bBearer\s+[A-Za-z0-9._-]{10,}/, /\bAKIA[0-9A-Z]{16}\b/];
  for (const file of files) {
    const text = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    for (const pattern of patterns) assert.doesNotMatch(text, pattern, file);
    assert.doesNotMatch(text, /authorization\s*:/i, file);
  }
});
