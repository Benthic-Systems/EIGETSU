# Hosted Dialogue - viewer data interface contract

Status: v1, 2026-12-22. This document is the coordination surface between the
local Dialogue Viewer and the Hosted Dialogue phase (assigned to another agent).
No direct messaging channel between the agents exists in this session, so this
file is the contract; changes to it should be reviewed on both sides.

## What the viewer consumes

The viewer's worker normalizes a container into one payload (sent as the worker
"done" message). Any source adapter - local folder today, hosted API later -
should produce the same fields so the list, search, filters, neighbors and
chapter groupings work unchanged:

- `ids` - stable per-line IDs, `fatesr/<container>/<groupStart>/<line 4-digit>`.
- `groupStarts` - the ARCH entry index of the line's language group.
- `lineNumbers` - the line index inside that group.
- `eventIds` - the attached companion identifier or null.
- `texts` - five arrays in the fixed order ja, en, ko, zh-Hans, zh-Hant.
- `keys` - per-line NFKC-lowercased search keys (texts joined by newlines).
- `languages` - the slot order above.
- `stats` - entries, tables, language groups, lines, identifier-bearing lines,
  distinct identifiers, bytes read and read count.
- `timings` - open, parse, group, key and total milliseconds.

## What the viewer stores

Only preferences (appearance, enabled languages, coverage, technical toggle) in
localStorage, and - for a local folder - a directory handle plus a metadata
record (folder name, container path, size, last-modified, revision) in
IndexedDB. Dialogue text is never persisted. A hosted source must not require
persisting dialogue either.

## Chapter association mapping (already supported)

`schemaVersion: 1` JSON with `source { dialogueGroup, containerBytes,
container }`, `associations[] { kind, id, label, rows: [from, to], status:
verified | strongly-supported | hypothesis | unknown, evidence[] }` and an
optional `unclassified` section. The viewer validates the container identity
and discards the whole file on mismatch. Only verified associations with a
label become chapters; strongly-supported ones are candidates; everything else
stays Unclassified. Provisional groupings (event-ID prefixes) are derived from
the container itself and are never labeled as chapters.

## Requirements for a hosted source

1. Stable line IDs across releases; a manifest with a content version and the
   container identity (name, byte size) so mappings can be validated.
2. All five language slots, even when a language is empty; empty and bare-number
   placeholders must keep their current meaning.
3. Event IDs per line where known, and group starts, so filters and provisional
   groupings keep working.
4. No speaker or chapter names unless independently verified and labeled.
5. Immutable, versioned payload keys with an ETag or content hash; a manifest
   switch for atomic rollout and rollback.
6. Read-only API, no cookies, no user data, no secrets in the client.
7. Compression and cache headers sized for the free tier; payload chunking by
   language group so a view can stream.

## Integration shape

A source abstraction in fatesr.js: `local folder` (default whenever a folder is
selected) or `hosted API`. Hosted payloads arrive already structured, so the
worker parser is only used for local files. Local-file mode remains first-class
for future audio (KTSR Ogg streams) and asset integration, which cannot be
hosted.

## Open points for the hosted agent

- Chunk format: per-group arrays vs per-line records.
- Whether search keys are computed client-side from texts (recommended: yes,
  they are derived and compress poorly).
- Mapping delivery: one file per version or per association kind.
- How the manifest advertises provisional groupings without implying chapters.
