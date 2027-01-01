# Iori review candidate builder

The Studio can link local textures to the approved poses, but only from an
`iori-appearance/1` map (see [IORI-APPEARANCE.md](../IORI-APPEARANCE.md)).
Before this module only test fixtures produced one. `buildReviewCandidate`
turns explicit exporter records into that map. Its tests use invented geometry.
No Iori correspondence is known or included here.

```js
const result = await buildReviewCandidate(claimBytes, {current, readEntry}, signal);
```

`current` and `readEntry` are the same host boundary the Studio appearance
adapter uses. There is no CLI, file mode or UI. Nothing is written.

## Claim

UTF-8 JSON with closed fields, at most 4 MiB:

- Root: `schema` ("iori-correspondence/1"), `version`, `meshes`, `transforms`,
  `poseId`, `models`, `ranges`. The two hashes are the approved pair.
- `models` is unchanged from the map: G1M, KTID and ordered G1T file IDs and
  SHA-256 pins.
- Each range has `part`, `mesh`, `posedHash` and `choices`. `mesh` is the
  zero-based ordinal within the imported part. `posedHash` is the mesh
  fingerprint, computed by the exporter.
- Each choice has `model`, `submesh`, `material`, `uvSet`, `stage`, `type`,
  `texture`, `entry`, `slice` and `sourceByVertex`.

The builder adds only the importer's offsets and counts, the parsed
`sourceIndex` and `sourceHash`. It then runs the existing Studio consumer over
every claimed choice. Any disagreement returns a fixed reason and no map.

## What a result means

Success is always `UNREVIEWED`. It shows that the records agree with the local
bytes, not that they are true. Two submeshes with the same ordered triangles
both pass, and a test shows this. A reviewer must establish that each record
came from retained source IDs, then hash the file and supply the pin. The
builder deliberately returns no digest.

A choice whose stage is not type 1 can pass here and still need manual
selection in the Studio. Stage labels remain unverified.

## Acceptance gate

For one pose and one body mesh, a local exporter must record the G1M file ID,
submesh index and per-vertex source index **at import time**, carried through
editing as custom attributes. The two approved JSON files hold only `name`,
`color`, `tag`, `v` and `t`, so they cannot supply this.

- **Pass:** the builder accepts the record, a second extractor gives the same
  submesh and index stream, and the Studio links that range.
- **Fail:** `counts`, `topology` or `correspondence`. The mesh was welded,
  split, triangulated differently or reordered. Re-export with attributes
  retained. Do not fit, reorder or match by proximity.

If the artist file no longer holds source indices, that pose stays
untextured until it is rebuilt from an import that does.
