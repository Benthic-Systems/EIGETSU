# Studio local appearance adapter

This adapter is wired into the Iori Mounting Studio host
(`src/iori-appearance-ui.js`, `src/iori-appearance-renderer.js`, `src/app.js`).
No asset payload or reviewed correspondence map is bundled, and no hash pin
establishes historical review provenance. The CPU tests use invented geometry
and file IDs. They establish no actual Iori match. Run
`node --test tests/iori-appearance.test.mjs` with Node 24.

## Local evidence to collect

Use the exact paired files accepted by `importApprovedIoriFiles`. Obtain a
separately reviewed UTF-8 JSON map **for each profile and pose**. Pin its
SHA-256 outside that map in trusted local configuration. Never derive the
trust pin from an unreviewed candidate. The bytes bind the explicit exporter
correspondence even where symmetric vertices have identical topology. A hash
alone cannot establish historical provenance. The reviewer must verify that
the mapping came from source vertex IDs or an equivalent exact extraction.
A nearest match, color, name, face count or plausible permutation is insufficient.

The closed schema is shown below using field names and types. All numeric IDs,
ordinals, offsets and counts are unsigned integers. Hashes are lower-case hex
SHA-256 over exact bytes. The fixture in the test constructs a working map.

- Root fields are `schema` ("iori-appearance/1"), `version` ("v1" or "v2"),
  `meshes` and `transforms` (both approved file hashes), `poseId`
  ("pose-neutral" or "pose-np"), `models` and `ranges`.
- Each model has `fileId`, `sha256` of the local G1M payload, `table` (the
  KTID pin) and `textures` (G1T pins in ascending KTID slot order, retaining
  repeats). Each pin has only `fileId` and `sha256`. Hash the decoded folder
  entry bytes before parsing. Model identity does not come from a catalog
  label. The original database chain must also resolve uniquely and fully.
- A range has `part`, `mesh`, `firstVertex`, `vertices`, `firstIndex`,
  `indices`, `posedHash` and `choices`. Follow the approved importer's
  grouping, preserving order within each part. Use the zero-based intra-part
  mesh ordinal and cumulative vertex and index counts before that mesh.
  Counts and offsets use vertices or individual triangle indices, never bytes.
  Only body and prop-a through prop-d are eligible. The current profiles
  bound those ordinals by 43, 1, 1, 4 and 4 records respectively. A partial
  map can omit any record. No range can share a vertex with another draw.
- A choice has `model` (G1M file ID), `submesh` and `sourceIndex` (the
  parsed drawable's index and original sourceIndex), `material`, `uvSet`
  (0 or 1), `stage` (ordinal in flattened textureStages), `type` (stage
  type), `texture` (G1T file ID), `entry` within it, `slice`, `sourceHash`
  and `sourceByVertex`. The latter is a complete zero-based array mapping
  posed local vertex to source local vertex. Every mapped corner must equal
  the corresponding parsed G1M triangle index in order, including winding.
  Split seams work with separate vertex IDs. Reject welding, face reordering,
  cloth solver streams, implicit identity maps and many-to-one transfers.
- Use `meshFingerprint` on each exact posed Float32 XYZ range and its
  triangle indices minus firstVertex, omitting UVs. For sourceHash use
  parseG1M positions, expanded indices and the explicitly selected UV stream.
  Encode in little endian order, u32 vertex count, u32 index count, f32 XYZ
  stream, u32 triangle stream, then f32 UV stream only for the source.
  No rounding beyond float32, axis conversion, UV flip or transform is applied.

## Host boundary

```js
const session = createIoriAppearance({
  current: () => ({
    scene, version: imported.profile.version, modelGeneration,
    folder, folderGeneration, objects, indexComplete, autoLinkEnabled
  }),
  readEntry: (entry, signal) => readFolderEntryBytes(entry)
});
const result = await session.replace({review, reviewedSha256: pinnedSha256, overrides}, signal);
if (result.ok) useAppearance(session.active);
```

`reviewedSha256` is the host's independently supplied byte-identity pin
(`pinnedSha256` above). Matching it verifies exact bytes, not human review.

The host supplies trusted snapshots. Use the exact imported pose scene and
the existing connected folder and object index. Supply indexComplete only
after a successful full scan or a matching verified complete cached index.
The app's current in-memory index can survive a failed database read. Its
mere presence is insufficient. Propagate scan success at integration time.
The folder must be complete, finished and connected, with autolink enabled.
The only read capability is the host's existing indexed loose/FData reader.
It must honor current permission, return Uint8Array, and respect cancellation
where possible. No permission prompt, scan, persistence or network access is
initiated here. Keep snapshots immutable. Increment modelGeneration on every
model, review authority or scene change and folderGeneration on folder or
index replacement. Call unlink on disconnection, permission loss, source
replacement or Studio exit, and close on teardown. Late reads are discarded.

Pass review as Uint8Array. Overrides default to an empty array. Each entry is
`{part, mesh, choice, visible}`. Choice is a reviewed zero-based alternative
or null to unlink the range. Multiple choices stay ambiguous until selected.
Only an unambiguous type-1 diffuse stage qualifies for automatic preview.
Manual selections retain stage and role confidence, including unknown.
They cannot override identity, topology, hashes or access controls.
Unmapped regions and ambiguous rows keep their original fallback. Missing
or ambiguous resources fail the entire selected replacement. A successful
partial plan therefore has known links plus omitted or unselected records.
An explicit all-null override can clear links. A wholly ambiguous request
leaves the previous view alone.

## Rendering and lifetime

The default active value is a CPU plan. Each linked range provides its own
UV array, source identity, material, stage, evidence and decoded image or
owned BC7 bytes. Images may be shared. Overlay UVs at firstVertex and draw
the corresponding index interval with the original posed buffers. Preserve
other intervals, normals, matrices, bounds, camera, part visibility and
charm attachment. Apply range visibility in addition to Studio part visibility.
Never replace the parent scene group or write to global preview material maps.
The Studio renderer supports per-range draws and independent texture lifetime;
unmapped, ambiguous or unsupported ranges and meshes keep their original
fallback colors. Linked ranges are an approximate viewer preview, not native
game shaders or a game-fidelity claim.

Optional `stage(plan, signal)` returns a fresh invisible `{value, dispose}`
handle. Allocate within a separately bounded host budget (56 MiB per staged
plan and 96 MiB across active and staged GPU allocations), drain stale GL
errors from the primary preview before staging, dispose partial allocations on
throw, and make dispose synchronous and idempotent. Read session.active at draw
time. Publication is a synchronous pointer swap.
Failures retain the old handle in the same scope. Generation changes evict
it. Cancel stops pending work and retains the last valid appearance. Unlink
also releases the active handle. Close is final. Hosts must settle in-flight
operations even after cancellation. At most one stage and one latest queued
request coexist with the active appearance.

LINK_LIMITS caps reviews at 4 MiB, selected geometry at 500,000 vertices and
3,000,000 indices, models at four, ordered slots at 256 per model, distinct
texture files at 96, local input at 48 MiB per file and 128 MiB total, and each
decoded texture image at 4096 × 4096 pixels (`LINK_LIMITS.pixels`) as well as
the WebGL `MAX_TEXTURE_SIZE`.
The viewer parser's own bounds apply during parsing. The subsequent model
preview estimate is capped at 64 MiB. The existing 16 MiB Studio geometry
budget remains separate. UV and image reservations allow 48 MiB per plan,
96 MiB across active and staged plans. These are payload budgets, excluding
JS overhead, parser scratch and any future host GPU resources.
