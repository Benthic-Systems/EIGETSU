# Hosted Dialogue - phase plan

Status: prepared 2026-12-22, not started. Requires MASTER's approval and access to
the private EIGETSU-DATA repository. No data is published by this document.

## Goal

Deliver the same dialogue experience from a hosted, read-only source, at no cost
on public infrastructure, while keeping local-file mode for audio and asset work.

## Boundaries

- EIGETSU-DATA stays private. It holds the derived dialogue data, the manifest and
  the deployment configuration; the public receives only the viewer and an API.
- Local-file mode remains first-class. Folder handles, ARCH parsing, and future
  voice playback (KTSR Ogg streams) and asset integration all need the installed
  game, so the hosted mode is text-only and additive.
- No game binaries, audio or images are hosted. What derived text may be served
  publicly is MASTER's decision; this plan assumes only dialogue text the client
  already displays locally.

## Architecture options to evaluate

1. **Cloudflare Workers + KV** (primary candidate). The Worker serves the static
   viewer and a JSON API backed by KV namespaces. Free tier: 100,000 requests per
   day, 1 GB KV storage, 100,000 KV reads per day, 25 MiB per KV value.
2. **Workers + R2** as a fallback if the data outgrows KV. Free tier: 10 GB storage,
   Class A/B operations limited but generous for a read-only corpus.
3. **Pages + Functions** if static delivery should be separated from the API.

Evaluation criteria: free-tier headroom, cold-start latency, cache hit ratio,
deploy complexity from a private repo, data versioning and rollback, and how much
of the existing local pipeline can be reused.

## Data model sketch (KV, versioned keys)

- `manifest/v1` -> { version, containers: [{ id, size, lastModified, lineCount }],
  languages, counts, contentHash }
- `group/v1/<container>/<groupStart>` -> the lines of one language group as JSON
- `map/v1/chapters` -> the same evidence-graded association schema the viewer
  already reads, so provisional and verified entries keep their separation
- Values are UTF-8 JSON; immutable keys carry a content hash so responses can be
  cached forever, and a new manifest switches versions atomically.

## Worker sketch

```js
// Read-only public API over KV; the static viewer is served from the same Worker.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const key = apiKey(url.pathname);          // null for static assets
    if (!key) return env.ASSETS.fetch(request); // the viewer itself
    const value = await env.DIALOGUE.get(key);
    if (!value) return new Response("Not found", { status: 404 });
    return new Response(value, {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=31536000, immutable",
        etag: '"' + key.split("/").pop() + '"'
      }
    });
  }
};
```

## Security and privacy

- The viewer holds no secrets; the Worker only reads public data.
- EIGETSU-DATA is private; Cloudflare credentials live in repository secrets and
  Cloudflare environment bindings, never in the client.
- Read-only API, no uploads, no cookies, no user data.
- Abuse is bounded by the free-tier limits plus Cloudflare rate limiting.

## Evaluation plan (spike tasks)

1. Propose the EIGETSU-DATA layout (manifest, per-group payloads, mapping files,
   deployment config) and the export script from the local importer.
2. Build the Worker locally with `wrangler dev` and a local KV binding; reuse the
   existing synthetic fixtures for tests.
3. Measure payload sizes from the current collection (7.25 MB JSON total, so KV
   fits) and decide the chunk size per group.
4. Compare KV vs R2 vs Pages on the criteria above and record the numbers.
5. Go/no-go: latency budget, cache behaviour, and cost at the free tier.

## Viewer integration steps

1. Introduce a source abstraction: `local folder` (today) | `hosted API` (new),
   with local as the default whenever a folder is selected.
2. Hosted mode reuses the same worker parser only for local files; hosted
   payloads arrive already as structured lines, so the list, search, filters,
   neighbors and provisional chapter groupings work unchanged.
3. Keep the folder lifecycle, restore banner and Forget behaviour untouched in
   local mode; hosted mode adds a simple source switch and a status line.

## Open questions for MASTER

- Which languages and ranges may be served publicly?
- Is the public corpus dialogue text only, or also counts and metadata?
- Domain and branding for the hosted viewer.
- Whether hosted mode should read EIGETSU-DATA directly or a published snapshot.
