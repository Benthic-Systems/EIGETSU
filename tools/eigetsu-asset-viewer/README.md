# EIGETSU Asset Viewer

A browser-local viewer for PC G1M models and G1T textures from Fate/Samurai Remnant. The included gate and wave examples are original procedural fixtures.

## License and source

EIGETSU is distributed under the GNU General Public License, version 3 only
(`GPL-3.0-only`). See [LICENSE](LICENSE) for the full terms and warranty
disclaimer. The FData reader was adapted from `fdata_dump` on 2026-12-19.
Its upstream attribution and license are in `src/third-party-notices.txt` and
`src/FData-GPL-3.0.txt`. Game assets and trademarks remain with their owners.

The public viewer's help dialog links to `eigetsu-source.zip`, containing the
source, synthetic tests and build scripts for the published version. Corpus-dependent
and repository integration tests remain in the repository. `npm run
build` regenerates that deterministic archive in `dist`. The archive contains
only the explicitly listed project files and no game assets.

## Use

**What it shows (and what it does not):** parsing and metadata inspection are separate from model/texture preview and local motion playback. Cloth surface reconstruction is an approximate rest-pose reconstruction; cloth dynamics are a separate viewer-defined approximation, not native cloth simulation. Transparency uses approximate opaque, cutout or blended preview passes and may differ from the game. Load G1T files in the order expected by the model to resolve material stage indices. glTF, COLLADA and FBX exports capture a static pose; OBJ exports raw geometry without the preview pose or cloth reconstruction. Catalog identity is exact only when a decoded SHA-256 matches the catalog entry. Cinematic audio and captions have the limits described below; no dialogue, effects or music matching is inferred from audio or video.

Select **Open game folder** and choose the Fate/Samurai Remnant installation directory. The browser indexes supported `.fdata` archives and loose `.g1m`/`.g1t` files locally. Indexing may take a minute for a large installation. Search **Game folder** by file ID, archive or an available catalog name, then select a result to decode and preview it. Only the chosen archive entry is decompressed. You can also select individual files with **Open files**, or drop individual files onto the page. Drag to orbit a model, scroll to zoom and use Shift-drag to pan. The inspector can frame a selected submesh, toggle wireframe, apply a selected entry from an opened G1T, or export a local OBJ, glTF, COLLADA, FBX or PNG. Mesh groups from the model's 0x10009 section are listed with checkboxes. Records sharing a tag form one group, and drawable submeshes without a tag appear under **Ungrouped**. A fresh model load shows **All groups**. **Main groups (heuristic)** shows only groups whose kind is `0x20000`, or every group when the model has none: it is a viewer-generated selection, not a recovered in-game visibility preset. The list filter and tag search only narrow the inspector; **Show filtered** and **Hide filtered** change those matches explicitly. Per-list parent checkboxes are tri-state, lists collapse, and a counter reports visible groups and triangles. Expand a group to hide or isolate individual submeshes; exiting isolate restores the exact preceding mask. Large lists have page controls. Visibility actions return the inspector to **All submeshes** so the changes appear in the preview. Visibility is viewer-only: the decoded model is never modified, and no archive is rescanned, texture relinked, shader translated or geometry reuploaded. Exports ignore visibility. Named visibility sets are saved per model in this browser (IndexedDB, in a database separate from the folder index) as composite group identities plus a geometry fingerprint. A set is restored only onto a model with the same fingerprint; incompatible records are listed but refused instead of guessed. **Remember last selection** optionally reapplies the last mask for a model; only manual selections update it (Default, All and Reset never overwrite it). Saved sets stay on this device and are never uploaded.

For a model with a supported skeleton, use **Load motion** to select local G1A or G2A files. Choose a clip, play or pause it, scrub its frame, and toggle looping. Choose a second clip under **Blend with** and move the **Blend** slider to cross-fade the two motions: rotations use shortest-arc quaternion interpolation, and a bone animated by only one clip fades toward its bind pose. **Clear motions** releases the loaded clips. Motion-to-skeleton matching uses global bone IDs. G1A timing and mapping assumptions remain subject to verification on additional files. glTF, COLLADA and FBX exports capture the current pose as a static snapshot. OBJ exports raw geometry.

Load G1T files in the order expected by the model to resolve material stage indices. **Auto-assign textures** resolves diffuse stages per material and draws each material with its own texture in the preview. Selecting a surface manually replaces the automatic assignments and previews one selected texture at a time. Normal and other non-diffuse stages are available for inspection and are excluded from automatic base-color assignment. Texture alpha selects the draw pass: fully opaque textures draw in the opaque pass, binary alpha keeps the cutout discard, and textures with partial alpha draw in a blended pass sorted back to front with depth writes disabled. Blended meshes are sorted per submesh by their centroid, so interpenetrating or very long thin meshes can still sort imperfectly, and cutout edges stay hard because the viewer generates no mipmaps.

Renderer integrations that need transactional material replacement can use
`ModelViewport.stageMaterialResources({images, roles, fallbackImage,
fallbackRole, preflight, onCleanupFailure})`, then call
`commitMaterialResources(handle, {isCurrent})` after their liveness and
identity check. IDs are canonical non-negative safe integers; duplicate IDs
that normalize to the same material are rejected before allocation. A
successful commit is the only winner in its renderer generation and rolls
back competing stages. A failed/stale handle can be rolled back with
`rollbackMaterialResources(handle)`. The synchronous preflight receives
`{textureCount, bytes, materials, fallback}` before any GPU allocation and may
refuse by returning `false` or `{ok:false, reason}`; the caller supplies the
cap/ledger policy. Cleanup failures are retained by the renderer and passed to
`onCleanupFailure` for caller-side quarantine. Staging handles are invalidated
by model replacement, disposal and legacy material setters. This API does not
install an application-level resolver.

Compare panes have separate local texture selections. **Linked session-order
G1T stages** uses the same session-order linked G1T list and stage-to-material
assignment rules as Auto-assign (loaded order, not provenance-verified stage
order); choosing one local G1T entry uses the viewer's manual single texture
preview behavior across that pane. Only already-loaded, supported G1T entries
are offered, so Compare does not start a second file read. Admission plans are
computed from parsed G1T dimensions before any BC7 decompression or GPU
upload; rejected plans trigger zero decodes. The separate 64 MiB estimate
covers upload bytes plus the synchronous source-to-GPU decode overlap for both
manual and model-stage selections; it is an admission estimate, not a claim
about driver or actual VRAM use. Failed selections keep the previous pane
assignment, and clearing a pane's selector, removing its selected G1T source,
changing the pane model, or closing Compare releases that pane's resources.

Use the **Asset type** filter in Session files or Game folder to show models or textures. Each view remembers its current type filter while the page is open. Catalog searches show models.

Use **Catalog** to search names, variants, and file IDs. A result shows its evidence level, file ID and SHA-256. **Find in game folder** searches the indexed folder for that ID. An ID is a hint until the decoded model matches the catalog SHA-256. You can also open a corresponding G1M directly to match it by content, even if renamed. Saber DLC candidate identities and costume slots remain unverified. The Saber scene reference is excluded from the Standard Catalog ([#183](https://github.com/Benthic-Systems/EIGETSU/issues/183)). The reference catalog contains metadata only.

For the merged #201 “A Wish” Catalog entry, selecting **A Wish** directly opens the unique playable local file when its complete SHA-256 matches. If folder access is disconnected, reconnect or open the game folder. If the file is unavailable or the exact match is ambiguous, use **Open in viewer** to choose a local file or **Browse folder movies** as the manual fallback. Candidate-only connected-folder caption linking is limited to observed English timings; use Settings → Timed caption archive for the manual fallback. Entered transcripts remain untimed, and user-selected dialogue, effects and music files remain separate. The viewer does not match dialogue, sound effects or background music to the video. See [#183](https://github.com/Benthic-Systems/EIGETSU/issues/183), [#184](https://github.com/Benthic-Systems/EIGETSU/issues/184) and [#213](https://github.com/Benthic-Systems/EIGETSU/issues/213); runtime acceptance for #213 remains unverified.

After inspecting a local model, choose **Label this model** to save a personal name, variant and identification note in browser storage. These labels remain in that browser and are never uploaded. A personal label records your assessment and does not establish a verified identity.

### Model state presets (Default / All / Coherent / Custom / Reset)

When the folder provides at least two distinct sets of parts for this model, Default selects the parts shared by those sets using the validated GRP partition. This is an Inferred starting point. Shared parts may include accessories, and uncovered parts may be needed for a complete character. The game default is Unknown. When the evidence cannot distinguish a shared selection, the viewer shows All and explains why. Standalone files have no folder evidence.

All reveals every group. Custom restores the last manual selection. Reset resolves Default again. Expand groups to recover individual submeshes. Coherent and Reference appearance remain explicit viewer selections. Reference appearance uses its own inferred reference rules. Visibility affects the preview only. Exports include supported geometry regardless of visibility.

**What Coherent (heuristic) does.** It proposes a visibility set that resolves submeshes occupying the same space at the same depth, so you do not have to find them by hand. It uses only the structural signals the clothing/body investigation measured (`verification/clothing-body-investigation-2026-12-22.md`): **surface proximity** - at least 95% of one submesh's vertices have a vertex of the other within 1.5 world units, with a mean nearest distance of at most 0.8 units, searched exactly over every vertex; **bone-set containment** - every joint the hidden submesh animates is also animated by the surface kept; and **material rows** - the inspector rows are material-tag families. A duplicate is hidden only when the kept surface covers every bone region of the hidden one, carries the hidden surface's **material content** (the full material record plus its parameter groups - structural overlap alone is never treated as visual redundancy), and no material row loses its last visible submesh or its last visible representative of a material; refused decisions are counted in the status line, and a work budget bounds the search on very large models (unexamined pairs are reported, never silently dropped). Among coincident surfaces the keeper is preferred by material coverage, then triangle count, then source index. The result is deterministic: the same model always yields the same plan. It never modifies geometry, never touches cloth-solver submeshes and only changes the existing visibility toggles.

Clicking **Coherent (heuristic)** first shows a **preview**: every proposed hide with its material, region and keeper, plus the decisions the material guard refused. Nothing is hidden until you confirm with **Hide anyway**; **Cancel** leaves the current selection untouched. The pre-remediation proximity-only plan is kept exported as `coherentPlanBaseline` so the old behaviour stays reachable for comparison and tests.

Its limits are the extraction's limits: there is no stored body/clothing pairing, no stencil or alpha evidence and no authentic initial appearance, so it cannot know which layer the game would show - it only removes surfaces that occupy the same space. The thresholds are viewer heuristics, not game data; the button is labelled **Coherent (heuristic)**, and its tooltip and the status line say **Heuristic - not a game-defined default**.

## Inventory catalog

The Catalog tab can also browse a full inventory catalog: a local JSONL file listing every entry in an FData extraction, optionally with embedded names found inside the files. Choose **Load catalog** and select a `.jsonl` file, then filter by extension, identity or duplicate SHA-256 and page through the results 100 rows at a time. The same action reads an extraction inventory directly: select `entries.jsonl`, or select it together with `archives.jsonl`. The viewer detects the inventory from its first line and assembles the `eigetsu-catalog/2` model in memory with the same extension, archive and hash rules as `tools/build-catalog.mjs`. `archives.jsonl` is optional; without it the load still succeeds, but archive SHA-256 values show as Unknown instead of being invented. Malformed or truncated lines are skipped and counted, and the 200,000-entry cap still applies. The imported inventory stays in browser memory for the current tab only. It is never saved to browser storage, bundled with the site or uploaded, and **Clear catalog** releases it. Names come from the built-in reference entries, your personal labels and optional embedded-name records. Matching is quality-first: an exact SHA-256 match always outranks a file-ID-only hint, and a hint is never shown as verified or exact.

### Catalog format `eigetsu-catalog/2`

The first line is a meta record. Schema `eigetsu-catalog/1` documents still load (assets only); v2 adds identity records.

```json
{"kind":"meta","schema":"eigetsu-catalog/2","generated":"<ISO timestamp>","source":{"entries":N,"archives":N,"extensions":N,"bytes":N,"duplicateGroups":N,"duplicateRows":N,"identities":N},"archives":{"<archive path>":{"bytes":N,"sha256":"<64 hex>"}}}
```

Each following line is either an inventory entry:

```json
{"kind":"asset","fileId":"<8 hex>","typeId":"<8 hex>","ext":"<lowercase>","size":N,"sha256":"<64 hex>","archive":"<archive path>","offset":N}
```

or an optional embedded-name identity:

```json
{"kind":"identity","sha256":"<64 hex>","fileId":"<8 hex>"|null,"name":"<trimmed name>","source":"embedded:<format>","confidence":"high"|"medium"|"low"}
```

Identity names are extracted strings, not verified character identities; the viewer shows their source format and confidence. Exact matches are ordered verified reference, personal label, embedded name, then reference candidate. A catalog is capped at 200,000 entries and 50,000 identities; malformed lines are skipped and counted.

### Building a catalog

`tools/build-catalog.mjs` converts an extracted inventory (`entries.jsonl` and `archives.jsonl`) using Node built-ins only, and can merge a name survey with `--names`:

```sh
node tools/build-catalog.mjs --entries entries.jsonl --archives archives.jsonl --names names.jsonl --out catalog.jsonl
```

Survey lines are mapped to identity records (`file_id` to `fileId`, `source_format` to `embedded:<format>`), deduplicated and written in input order. The extension is derived from each output path suffix, falling back to `bin`. The tool prints a summary with entry, extension, archive, byte, duplicate and identity counts. The viewer can also read the entries/archives inventory directly, so running this tool is only necessary to merge a name survey or to keep a reusable catalog file. Private inventory data stays on your machine; do not commit generated catalogs or extracted names.

The DLC candidates were selected by comparing the [Saber costume listing](https://store.steampowered.com/app/2473120/) and [SteamDB depot](https://steamdb.info/depot/2473120/subs/) with local archive metadata and CharacterEditor model references. An independent visual or character-slot check is still needed to identify the actual character mesh.

Files are parsed in browser memory. The application has no upload endpoint or network-request API for selected files. The site host can still receive ordinary requests for the website itself.

The viewer remembers the folder and index on this device by default. Turn off **Remember folder and index on this device** to disable it. This preference is retained across visits. The browser stores only names, relative paths, IDs and index metadata, plus a read-only directory handle when supported. It never stores game file contents. A saved index can be searched after reload. Browsers that support directory handles may reconnect automatically or ask you to select **Reconnect folder** (or **Allow folder access**) to restore read access. Other browsers, including configurations where the handle API is unavailable, ask you to select the folder again before opening an asset; the button is then labeled **Re-select game folder**. Brave hides this API by default and it can optionally be enabled at `brave://flags/#file-system-access-api`. Whether folder access survives a full browser restart depends on the browser and is not promised. Browser storage may be cleared or unavailable in private windows. **Forget saved folder** removes the saved record and disables remembering. Changes made in another tab invalidate this tab's saved-folder state. A delayed indexer cannot restore a forgotten record. You can opt in again to save the current session. **Clear session folder** releases the current folder without deleting the saved record. Opened previews remain in the session until cleared separately.

Folder preferences and the saved index are stored together in IndexedDB. The viewer migrates older saved indexes and respects existing Forget actions. If an older preference cannot be read, the viewer leaves the index inactive and offers Forget. Folder remembering starts off when the preference cannot be verified. The database upgrade prevents older viewers from writing forgotten data. Reload older tabs to use the updated viewer. A rollback to an older viewer cannot access the upgraded database. Browser site-data settings can remove it, including the saved index.

Index limits and unreadable archives can produce a partial saved index. The viewer marks partial indexes. Reconnecting re-checks the selected files: when the folder name matches, unchanged archives and loose files reuse their saved descriptors and only changed or new archives are indexed again. A partial saved index is always rebuilt in full.

The viewer also restores the last session by default: the last opened folder asset, the camera, the motion settings and the texture selection. **Restore the last session** turns that off and **Reset session** removes the saved session. Motion contents are never stored, so a motion loaded from a file must be loaded again to resume playback. Session data is metadata only and lives in the same browser database as the folder index. Folder selection requires directory input or a directory picker, Web Workers and, for compressed entries, `DecompressionStream`.

## EFPL effect inspector

`.efpl` is not one format: the same extension covers five unrelated data shapes (0x20-led, `_DVS`, zero-led, other and 0xFF filler). The viewer classifies each file and shows only fields that carry an evidence label - **Verified**, **Strongly supported**, **Hypothesis** or **Unknown** - so a value is never shown without saying how well it is known. The panel is read-only over the parsed bytes.

| Field | What is shown | Evidence |
|---|---|---|
| Shape | 0x20-led / `_DVS` / zero-led / other / 0xFF filler | Verified shape rules (filler bytes, `_DVS` tag, 32,32 header, 16 zero bytes) |
| 0x20-led count @8 | the u32 count | Strongly supported: the exact size law held in 60/60 surveyed files; the element-count reading is not proven |
| 0x20-led size law | `16 + 4*count + 4156` versus the actual size | Verified arithmetic check; a violated file still opens read-only with a warning |
| 0x20-led header float @12 | the float value and its hex word | Unknown meaning; it is always a small float and not a 32-bit id |
| 0x20-led stream profile | float share, index-word share, +inf sentinel count, bit 30/31 shares | Verified counts; what the words mean is Unknown |
| 0x20-led index window | min-max, distinct count, width and whether the window crosses `2^14-1` | Verified values; meaning Unknown |
| 0x20-led fixed tail | 1039 u32 words (4156 B) | Length Verified in 60/60; internal structure Unknown and not guessed |
| `_DVS` header | ASCII version, record count @8, `12 + count*20` size rule | Version Verified; record shape Strongly supported where the rule holds (the v1000 file has 4 trailing bytes, Unknown) |
| `_DVS` record table | first three floats as a unit direction, direction length, non-increasing distance, packed word | Direction and distance Strongly supported; the packed low16 word is Unknown |
| `_DVS` nesting | v2000 row sets are nested subsets of one global row list | Verified on the corpus (15/15 pairs); a corpus-level finding, not re-checked from one file |

**What is not decoded:** the 0x20 stream grammar, the header float @12, the 4156-byte tail, the `_DVS` packed word, and any EFPL-to-resource reference (none was found against eight id spaces). No parameter names, pass lists, type tags or resource links are claimed, because none were decoded.

## Supported formats and limits

- Sampler settings in the preview are viewer approximations. No filter, address mode, LOD or comparison state is recoverable from the static G1S/G1T files, so the viewer applies versioned defaults by texture role (`src/sampler-policy.js`) through WebGL sampler objects. Every default is an Approximation - Hypothesis, per-material overrides in the inspector are viewer settings, and the original engine sampler state is Unknown. The comparison function is an assumption (LESS, normalized depth).
- Little-endian PC G1T, top mip previews for RGBA/BGRA, BC1-BC5, RGBA16F, R32F, RGBA32F and RG8. Non-planar cube, array and volume textures preview their first slice. BC7 requires the browser's optional WebGL BPTC extension.
- Little-endian G1M geometry, common float/half-float vertex layouts and triangle lists or strips. Local indices are preferred, with a warned absolute-index fallback. Supported skeletons use bind-pose skinning and can be posed by locally loaded motions.
- **Provoking vertex for flat varyings**: D3D11 flattens a varying to the leading vertex of each primitive; WebGL 2 flattens to the last. Flat detection strips comments (keeping token separation) and expands simple object-like macros; function-like macros and conditional compilation are not expanded and would stay undetected (Unknown). When the draw program declares flat varyings, the viewer rotates each triangle's indices - a cyclic permutation, so winding and culling are unchanged - so the vertex D3D would have used is last in WebGL. Strip triangles are expanded in winding order first and keep their D3D leading (oldest) vertex, which is not always the first of the GL order. The viewer's own material shader declares no flat varyings, so non-flat draws upload exactly the source indices and existing rendering is pixel-identical. G1M strip expansion also splits at the D3D strip-cut marker (0xFFFF / 0xFFFFFFFF for the 16- and 32-bit index formats D3D defines; an 8-bit buffer has no D3D cut convention and keeps 0xFF as a vertex) and resets the winding parity there, so the leading-vertex record stays correct across restarts. Translated DXBC shaders can declare flat varyings (constant interpolation or integer outputs): ModelViewport accepts a caller-supplied shader pair and derives the correction flag from the program actually in use, so a flat-varying program activates the rotation automatically (the browser test exercises this end-to-end with a hand-written flat program). A custom pair without attribute metadata must declare the viewer's attribute interface (aPosition/aNormal/aUV, plus aJoints/aWeights for skinned meshes). A translated DXBC pair uses its own input signature (a_position0, a_color0, ...); passing the pair's attribute metadata (the attributes array from translateShaderPair) makes ModelViewport bind G1M mesh streams to those locations instead (see Shader-pair translation below). The shader inspector itself does not submit draw calls, so no index stream is consumed there. Evidence: D3D leading vs WebGL last is Verified on ANGLE over D3D11; the correction is Verified for lists (3/3), strips (4/4) and post-restart segments (2/2) on ANGLE; other WebGL backends are Unknown.
- NUN cloth solver submeshes (0x10009 mesh kind 1) stay out of the drawable model mesh by default and out of every export, and are listed under **Cloth solver meshes** with their vertex and triangle counts. Their vertex streams are solver reconstruction inputs, not ordinary positions: 95.4% of 474,984 sampled vertices are control-point weights and 4.6% are position-like, and the type-5 index-layer count is not fixed (of 1,134 records: 4 layers in 911, 5 in 184, 1 in 14, none in 25). Drawing them as ordinary geometry piles them up at the model origin. **Cloth solver streams (raw preview)** in **Cloth & collision** is off by default and can draw the raw streams for a cloth-only asset.
- **Cloth surface (reconstructed, approximate)** reconstructs the kind-1 submeshes at rest from their stored streams: per vertex a 4x4 window over the NUNO5 entry's LOD0 control points (entry = mesh externalID % 10000) is blended with the affine control/centre-of-mass weight sets, the two zero-sum weight sets feed a tangent frame, and the stored depth extrudes along its normal. Vertices whose second control weights are all zero are anchors and keep their stored position. The entry's parent-bone bind transform places the surface in model space. Counts are over 189 unique payloads (G1M content de-duplicated): of 805 cloth submeshes, 637 bind to an entry and reconstruct, 615 of those have every raw index below the LOD0 count and 581 reach exactly LOD0-1 (the 22 exceptions are anchor vertices, whose index layers are never read). The first two weight sets sum to 1 and the second two to 0 (max deviation 4.2e-7 over 418,755 unique non-anchor vertices, Verified), and the anchor rule has 0 violations over 438,122 unique vertices with the weight streams (Verified). The index base is Strongly supported, the parent-bone placement is Strongly supported, and the blend formula itself is a Hypothesis - prior-art-shaped and plausible, but no ground-truth rest positions exist to verify it. The preview is therefore labelled approximate, rest-pose only, and never exported. It is on by default and can be switched off per asset. Unbound submeshes stay listed but are not drawn.
- Little-endian PC G2A versions 0400 and 0500 and G1A version 2400. Unsupported motion blocks may be skipped. Clips are not exported as animations. G1A decoding is bounded by one shared decoded-memory budget per file instead of a raw key count: each decoded key is charged 896 bytes, calibrated to retained heap measured in Node 24 (580-586 B/key on the largest corpus motions, about 834 B/key typical for large disjoint multi-axis curves; tracks of many one-key curves retain more - measured up to 1,481 B/key - and are bounded by the separate curve and coefficient-cell caps), and skeletal, camera and opaque blocks draw on the same 256 MiB total. The 256 MiB total admits 299,593 keys at that charge (exact boundary measured: 299,593 keys decodes, 299,594 is rejected; a boundary-sized disjoint-curve file retains about 227 MiB). Large multi-bone motions open while runaway files still fail safely.
- G1MX model packs preview their embedded G1M models one entry at a time. G1P physics parameters are listed as raw words and records, and G1COX compound collision lists draw their embedded G1CO shapes with each entry's position and quaternion applied. KSCL UI layouts are shown as a preorder node tree with inline names, depths, explicit parent pointers, child counts, (w,h) sizes, pixel offsets, sin/cos rotation, scale and anchor-grid codes, plus a canvas 2D layout preview: node boxes, anchor dots and rotation ticks are drawn in the centered 1920x1080 space (root size from word [10], falling back to 1920x1080) and scaled to fit. Raw mode uses the stored offsets only; Composed mode accumulates parent rotation and scale and is labelled Hypothesis. The tree, names, parent/child links and the size and offset readings are Verified or Strongly supported (y-up rests on naming evidence); the exact anchor application, y sign and transform composition are Hypothesis. The viewer states the measured confidence: anchor point inside the parent rect for 93.5% of 5,332 pairs, full-rect containment 66-71%. Record field meanings that the bytes do not decide stay labelled Unknown.
- G1E effect containers list every group, not only the first: the prologue count is the group count, and each further group is a 0x54-byte header followed by one block. Verified on the full 3,250-file payload set - every file lists all of its groups (0-5 each), and the record, type and scan caps stay unchanged. A prologue variant (11 files) that inserts extra header words is accepted: the matrix, count and pointer directory are shifted by the same amount, the inserted words are recorded as tail offsets, and the undecoded tail after the groups is reported rather than rejected. The tail's layout is Unknown.
- Cloth simulation, full material effects and automatic LOD selection are omitted. Transparency is previewed as opaque, cutout, or blended passes (approximate; may differ from the game). Texture colors and rendering may differ from the game.
- Unsupported layouts are rejected or skipped with warnings. File and session limits protect browser memory. GPU limits and browser WebGL support vary.
- The FData reader supports PC entry framing and compression modes 0, 1 and 4 used by the verified installation. It lists known G1M/G1T type IDs, reports unreadable archives and limits indexed results. It does not recover all original filenames or infer character identities.
- The FData reader is derived from [fdata_dump](https://github.com/DeathChaos25/fdata_dump) at `f2daff3af9ba2cf9f341d272eb50388295dee52c` and distributed under GPL-3.0. See `src/FData-GPL-3.0.txt` and `src/third-party-notices.txt`.

### kidsobjdb object inspector

`.kidsobjdb` object databases open in an object inspector instead of a raw hex listing. The container grammar is Verified against 3,775 corpus files (625,107 records): a `_DOK0000` header (28 bytes: header size, platform 10 = WinMac [External attribution for the platform name], entry count, per-file name id, total size) followed by self-sized, 4-byte-aligned `IDOK`/`RDOK` records. Each record declares 12-byte `{type, rows, property id}` descriptors and its values in descriptor order. Ten value kinds occur - Bool, Byte, Int16, UInt16, Int32, UInt32, Float32, Vector2, Vector3 and Vector4 - and their widths solve every record size equation with 0 inconsistent rows. The inspector lists records with their type, object id and size, and decodes the selected record into a typed property table with bounded value previews.

- **Memory bound and the record cap.** The record walk keeps 8 u32 words per record (32 bytes) in one typed array and decodes values only for the selected record, so the compact-mode cap is raised from the old 4,096 to 1,048,576 records (32 MiB of metadata; the largest corpus file has 107,353 records). Full record objects (descriptors plus decoded values) keep the 4,096 cap because their size per record is not bounded; the inspector never uses that mode. The 4,096-property-per-record cap is unchanged.
- **RDOK parent chain.** An `RDOK` record stores the parent file id and parent object id. The parent file id is the filename hash part of the parent `.kidsobjdb` (`<offset>_<hash>.kidsobjdb`); in 54,609/54,609 corpus records the parent object is an `IDOK` record in that file (Verified). The inspector resolves the chain up to 8 hops and labels each hop Verified or Unknown.
- **Name table.** `WorldPQ` (`C4B9B28D`) records carry an `obj-*` name in property `C69EB271` (Byte array); 5,128 name entries were read from the corpus. The strings are Verified; the chain from names to models is Strongly supported. The inspector shows the name next to its object id.
- **Reference resolution per row.** Each integer value is labelled against the id spaces the opened folder provides: `IDOK` object -> name table -> SID bind-table object -> shader id -> G1S set name. Hop labels carry their evidence: KTID object ids are `IDOK` ids in 99.85% of cases (Verified); SID column 1 values are `IDOK` ids in 99.87% (Verified); all 94 distinct `KTGLShaderIDHash` values occur in SID column 0 (94/94, Verified). The object -> G1S hop is partial (71.7% resolve, per the 2026-12-22 grammar report), and SID file ids are only partly referenced (83.3%). Unresolved hops stay visible as Unknown.
- **Stage scene tree.** Named objects are grouped by the `sNNN` token in their `obj-*` names (41 distinct stage ids in the corpus; the grouping is Strongly supported, and the exact meaning of `sNNN` stays a Hypothesis). Objects without a token stay listed separately. Selecting a stage lists its objects and selecting an object resolves the asset families the established id-space chain reaches: `obj-*` name -> model object hash (`0B6E1578`, Strongly supported) -> Model record -> G1M file id (`8AB68B3F`, Verified: 100% of G1M file ids are referenced) and G1CO collision (`1E9DEBBD`, Verified: 100%), plus Textures render state (`F92C5190`) -> KTID bind table (`7A1E1EF8`, Verified: 99.85% of KTID object ids are IDOK ids) -> G1T texture (`6C7321D2`, partial: 99.8% of G1T file ids are referenced and 48.0% of KTID slots are uniquely resolvable). G1E and G1EM are referenced from Effect records (`96D20025` / `8D69C872`, 100% of file ids) but no established link joins a stage object to an Effect record, so those rows stay Unknown. The named record's own TRS is identity (Verified); per-instance placement comes from `RDOK` records and is shown by the inferred overlay described next.
- **Stage instance placement overlay (inferred).** Selecting a stage object collects the `RDOK` instances whose parent file/object is that stage object and draws each instance's `LocalMinMax` box transformed by its `WorldPosition` / `WorldQuaternion` / `WorldScale` in a small orbitable 3D view (`renderer.setLineOverlay`; display-only and never exported). The TRS fields are **Verified** (RDOK records; quaternions are unit length in 42,896/42,896) and `LocalMinMax` is the local model AABB (**Verified**). The `T*R*S` composition order and the `(x,y,z,w)` quaternion order are **Hypothesis**, and whether the transform is parent-relative or absolute is **Unknown**: every WorldPQ stage object stores the identity TRS, so both readings coincide today and the overlay draws it as absolute. The boxes are therefore an **INFERRED spatial reconstruction, never the exact game placement**. The panel states every label, has a show/hide toggle, and counts instances whose TRS fields were missing (identity defaults). If a stage object has no `LocalMinMax`, the G1M geometry bounds are used when the model is available in the opened folder; otherwise the boxes are skipped with a count. Instances live in separate RDOK-only databases, so the first selection scans the folder's object databases once per folder (same file/byte caps as the object index) and caches the result in memory.
- **Stage camera (orbit, free-fly, walk).** The stage view keeps the original orbit camera and adds a free exploration camera as the standard navigation for reconstructed stages. **Free-fly** moves with W A S D on the horizontal plane, Q/E down/up, Shift for a faster move, drag to look and the mouse wheel to adjust speed; **Walk (first-person)** is the same camera with its height locked to the eye level it was entered at. Movement speed, look sensitivity, camera collision, noclip, reset and focus are adjustable. Camera collision uses the placed instance boxes and, for the real boss-room meshes, a bounded triangle BVH over the merged geometry (no physics engine): it never turns itself off while the camera is inside a volume - the overlap is resolved to the nearest face or only movement to shallower overlap is allowed. Noclip is one authoritative state shared by its checkbox and the N shortcut; turning it off inside geometry pushes the camera out (bounded) instead of trapping it. **Focus** frames the selection in orbit or free-fly from its resolved world-space bounds while keeping the current angles, and the **Object** selector offers each of the six placed boss-room parts. A selection without resolvable bounds is reported, not silently ignored. Switching modes keeps the loaded scene and the orbit view exactly as they were, and the camera never changes a model transform or an object placement. Click the view first: keyboard movement only listens while the canvas has focus, so typing in an inspector control never moves the camera.
- **Real-mesh stage view (s011 boss-room cluster).** Next to the box overlay, a bounded real-geometry view loads the six s011 boss-room models and draws their actual meshes at the six `RDOK` instance transforms, with diffuse textures resolved through the `Model -> Textures -> KTID -> texture object -> G1T` chain. It reads exactly the cluster's files: 18.1 MB of G1M, 90 G1T files (12.1 MB), six KTID bind tables and one kidsobjdb database (193 KB); nothing else is scanned at render time. A missing model or texture **file** fails the whole load with a message instead of drawing a partial cluster; a texture that exists but cannot be decoded stays empty and is counted. The rubble part uses the nearest of its 63 corpus instances to the boss origin - that inclusion is a **Hypothesis**. The TRS fields are **Verified**; the `T*R*S` composition and `(x,y,z,w)` quaternion order are **Hypothesis**; parent-relative vs absolute is **Unknown** (drawn as absolute). Lighting is not taken from stage data - the viewer's studio rig is used - and material -> G1S shader selection is **Unknown**. The castle exterior is **NOT reconstructable** from the current extraction: its 64 G1M/G1CO/KTID files belong to package `0x4fc531d3`, which is not installed or extracted.
- **Unknown fields.** The header `NameKTID` is its own id namespace with no tested match, so the inspector shows it as Unknown. OID object hashes are not resolved either and stay Unknown. Property names from the public schema are External attribution labels, not proof of semantics; `RDOK` semantics remain Unknown.
- Values are decoded with bounded previews (64 values per property, 8,192 per record); full row counts and byte lengths are always shown. No game payload is bundled: the inspector reads the file the user opened, plus sibling files from the folder the user selected.
Use only files you are authorized to inspect. This project does not include game assets or modify the installation.

### Iori Mounting Studio metadata/state core

Iori Mounting Studio keeps its synthetic examples and supports a local-only
import of the approved Neutral and NP prototype JSON. In Studio, select
`iori-meshes.json` and `approved-mount-transforms.json` together. The browser
checks the approved file hashes, schema, identities, finite coordinates,
triangle indices, aggregate geometry bounds and transform metadata before GPU
allocation. Those two JSON files contain geometry only (54 mesh records per
pose); they do not include textures. The geometry stays in the browser
session; no local path is hardcoded and no data is uploaded or persisted. The
authored vertex positions are used as supplied. Approximate sizing and unknown
native mounting semantics remain explicit. A charm mesh with no definite
attachment identity is shown in its own unassigned group.

A separate local pose-map workflow can bind texture ranges from the connected
game folder when the map's independently pinned SHA-256 matches its bytes. A
hash match establishes byte identity only, not human review or historical
provenance. Map rows are a subset of the 54 meshes in this pose; unsupported
or unmapped meshes keep their original colors. Rendering is an approximate
viewer preview, not a reconstruction of native shaders or game fidelity.
Silhouette, X-ray and export remain unavailable. Native game physics is not reconstructed.
An optional pose-specific local charm sidecar can enable an approximate rigid swing
for the unassigned mesh after matching the approved import hashes, pose, separate
mesh and identified sword parent. Motion defaults to off and requires explicit
opt-in. The pivot is estimated; the original attachment identity and exact game
physics remain unknown. See [the charm contract](iori-charm.md).

The synthetic fallback uses the isolated metadata/state module and a bounded
scene-group transaction coordinator. Both synthetic and approved scenes use a
separate `ModelViewport` group, staged offscreen in the existing WebGL context
and disposed independently. The primary preview meshes, selection, orbit camera
state (`yaw`, `pitch`, `distance`, `pan`) and preview overlays remain owned and
unchanged across Studio attach and exit; Studio draws its own scene from the
same angles with the demo camera override suppressed, and individual images are
capped at 4096 × 4096 pixels. Body, four named props and the unassigned mesh
group have separate visibility controls. The detailed contract and limitations
are documented in [`IORI-APPEARANCE.md`](IORI-APPEARANCE.md). Browser rendering
requires WebGL 2; `tests/studio-shell.browser.mjs` exercises the Studio shell,
route history, canvas ownership and responsive layout in headless Chromium,
while CPU tests cover the local map, staging and disposal paths.

### Shader-pair translation

The viewer translates a vertex/pixel DXBC pair from the supported P0/P1 instruction subsets to WebGL2 GLSL ES 3.00 (`src/dxbc-glsl.js`). Stages link by semantic name and index, never by register. A pixel input may declare more components than the vertex output writes; the pair is then reconciled instead of rejected: both stages declare the vertex output's type and the pixel prologue rebuilds the register, filling the unwritten components with the viewer's compatibility fill (0 for x/y/z, 1 for w). A pixel input that the vertex stage never writes is filled entirely the same way, and pairs whose masks already match are untouched.

Filling the unwritten components is a compatibility policy, not a measured default. D3D11 leaves missing interstage components **undefined**: the Direct3D 11.3 Functional Specification, section 4.4.3.2 (Stage-to-Stage Interface), states that if fewer Elements or components within Elements are output than are expected or declared for input by the subsequent Stage, "the missing data is undefined" (**Verified** - specification; provenance: the external review filed at `verification/chatgpt-review-2026-12-22-shader-effect-research.md`, section 2, in the Edo Research Division repository). The 0-for-xyz/1-for-w fill is therefore a deterministic viewer compatibility policy (**Verified** deterministic), not a reproduction of D3D11 or original-console behaviour (**Unknown**). The 0/1 defaults that D3D does document apply to memory-to-stage fetches (sections 4.4.3.1 and 19.1.3.3), not to shader-to-shader interfaces.

Other evidence: the mask mismatches are **Verified** in the corpus (oracle5: VS baaa42b0 / PS 23e5f916 writes TEXCOORD3 and TEXCOORD4 as xyz but the pixel stage reads them as xyzw, and writes TEXCOORD5 only as w while the pixel stage reads xyzw), and the reconciled interface links and executes in WebGL2 (**Verified**, `tests/dxbc-ps.browser.mjs`). The one covered pair is insensitive to w within the tested conditions - supporting evidence only, since the synthetic vertex shader that D3D rejected and the native pairs that render nothing are inconclusive, not proof.

Fidelity caveat: a missing component the pixel shader declares but never reads is dead - the fill is eliminated and there is no fidelity concern. A read missing component is only documented-insensitive when observable output is proven independent of it, which currently holds only for w of that one covered pair within the tested conditions. Every other read missing component gets the deterministic fill but remains an undefined-input caveat: D3D11 does not define the value, and original hardware behaviour is **Unknown**.

The real pairs also need opcodes outside the subset, so the WebGL test uses their interface masks with synthetic instruction bodies. Unsupported opcodes, masks and encodings still throw instead of being approximated.

### WASM shader translation service

`src/wasm-service.js` is an optional second translation path that runs DXBC through WebAssembly instead of the JavaScript subset translator: vkd3d-shader translates DXBC to SPIR-V and SPIRV-Cross translates SPIR-V to GLSL ES 300. Both modules live in one module worker (`src/wasm-worker.js`), so a translation never overlaps with itself. The worker starts lazily on the first request, receives DXBC through transferred buffers, processes requests by asset generation (newest generation first, FIFO within one) and is recycled when its heap crosses a budget; the host-side translation cache survives recycling. Re-selecting an asset cancels queued requests, releases their buffers and discards a stale in-flight result.

Validated memory budgets, per module: **32 MiB** initial heap, **128 MiB** soft recycle threshold and **256 MiB** hard cap, with a **2 MiB stack**. Emscripten linear memory grows but never shrinks, so a worker at the soft threshold is recycled only while idle, and one at the hard cap always. Explicit `malloc`/`free` per request is tracked by bounded heap accountants, and every allocation is released on success and failure paths.

Out-of-memory is **transient and never negative-cached**. vkd3d reports an internal allocation failure as rc -3 (`VKD3D_ERROR_INVALID_ARGUMENT`) rather than an OOM code, so an rc -3 observed at memory exhaustion is retryable: after the memory is released, a retry gets a fresh translation attempt instead of a cached failure. Deterministic translation errors are negative-cached; a WASM trap or broken instance is a fault that recreates the worker.

The modules are **configuration, not content**: `src/wasm-config.js` names the glue JS URL and an optional wasm URL or raw bytes per module (`{vkd3d: {glue, wasm}, spirvCross: {glue, wasm}}`), and nothing is fetched or instantiated until a worker starts. No WASM binary or Emscripten glue is vendored in this repository. The viewer runs without them: the shader inspector keeps its metadata-only behaviour and reports shader translation as unavailable. The unit tests use a synthetic worker double, and the browser test uses stub glue modules. `tests/wasm-translated-render.browser.mjs` additionally translates a real G1S VS/PS pair with the real package modules, links it in WebGL 2 and draws a real G1M submesh when the optional package and the game extraction are present; otherwise it skips. A real translation is skipped, never faked, when the optional modules are absent.

Licensing: the optional vkd3d-shader and SPIRV-Cross builds are a **separate package** with their own licenses, and **nothing is distributed** with EIGETSU. EIGETSU itself remains GPL-3.0-only.
### Vertex input layout for translated pairs

A translated pair declares its own vertex input signature. `ModelViewport` accepts the pair's attribute metadata (`new ModelViewport(canvas, {vs, fs, attributes})`, where `attributes` is the array `translateShaderPair` returns) and `src/input-layout.js` maps each input semantic to one of the G1M mesh streams the parser decodes. The WASM path names its inputs by SPIR-V location (`a_0`, `a_1`, ...) because vkd3d does not preserve the DXBC semantic as a name; `wasmInputAttributes` merges SPIRV-Cross's reflection (location and GLSL name) with the DXBC input signature (semantic, index, mask) so the same stream table applies to both translation paths. Without that metadata the preview interface is required exactly as before, so the default preview program path is unchanged.

| DXBC input | G1M stream | Evidence |
|---|---|---|
| POSITION0 | positions (semantic 0, layer 0) | **Verified** - `formats.js` decodes semantic 0 as the vertex position |
| NORMAL0 | normals (semantic 3, layer 0) | **Verified** - `formats.js` decodes semantic 3 as the normal (computed when absent) |
| TEXCOORD0 | UV layer 0 (semantic 5, layer 0) | **Verified** - `formats.js` decodes semantic 5 layer 0 as the 2-component UV |
| TEXCOORD1 | UV layer 1 (semantic 5, layer 1) | **Verified** second UV - f32x2 values in [0,1], distinct from layer 0, in the 7 corpus files that carry it (`verification/g1m-color-semantics-2026-12-22.md` section 3.5); a contract error when the submesh has no layer 1 |
| TANGENT0 | tangent frame (semantic 6, layer 0) | **Strongly supported** - xyz unit and orthogonal to the normal, w = +/-1 (`verification/g1m-color-semantics-2026-12-22.md` section 3.6); a contract error when the submesh has no semantic 6 |
| BLENDWEIGHT0 | blend weights (semantic 1 layers) | **Verified** - `formats.js` merges semantic 1 layers into four float weights |
| BLENDINDICES0 | blend indices (semantic 2 layers) | **Verified** - `formats.js` merges semantic 2 layers into four ubyte palette slots |
| COLOR0-3 | none | **Contract error.** Semantic 4 is **Disproven** as COLOR0 (a cloth index layer or tangent-plane offsets) and semantic 10 layer 0 is **Unknown** (4-byte packed type 13), so no G1M colour stream is safe (`verification/g1m-color-semantics-2026-12-22.md` sections 3.3-3.4) |
| TEXCOORD2+ | none | **Contract error** - no semantic 5 layer 2 or above exists in the corpus (`verification/g1m-color-semantics-2026-12-22.md` section 3.5) |
| BINORMAL0 | none | Semantic 7 occupies the BINORMAL0 slot by the D3D9 enum, but on cloth it carries zero-sum weights, not a binormal (`verification/g1m-color-semantics-2026-12-22.md` section 3.6) |
| BLENDWEIGHT1+, BLENDINDICES1+ | none | **Verified** absence - at most two blend layers are merged into one four-influence set |
| PSIZE0, FOG0, DEPTH0, SAMPLE0 | none | **Verified** absence - no counterpart in the mesh record |
| SV_* | none | **Verified** - system values are not mesh streams |

Component counts follow the D3D11 memory-to-stage rules: an Element always provides four components, and the missing ones default to 0 for x/y/z and 1 for w (**Verified**, Direct3D 11.3 Functional Specification sections 4.4.3.1 and 19.1.3.3; WebGL's `vertexAttribPointer` and `vertexAttribIPointer` apply the same fill). A vec4 POSITION input over a 3-float G1M position therefore reads (x,y,z,1), and a vec4 TEXCOORD0 reads (u,v,0,1). For an Element absent from the input layout D3D11 defines no default - the draw reports an IA-to-VS linkage error - so an active attribute with no stream is a contract error naming the semantic, never a silently dropped stream. Attributes the GL compiler eliminated are skipped. Float inputs read the ubyte joint stream through the float pointer; uint/sint inputs use `vertexAttribIPointer`, which only the ubyte joint stream can feed (an integer input over the float weight stream is a contract error).

Corpus census of the 52,056 G1S files (5,785 distinct VS programs, 349,241 distinct VS/PS pairs): **245** VS programs (68,918 pair uses, 8.6%) map fully, **5,517** (694,448 pair uses, 87.1%) map partially and **23** (34,113 pair uses, 4.3%) map nothing (all are `SV_VERTEXID`-only vertex shaders that need no mesh stream but cannot be bound as one); 31,016 distinct VS/PS pairs (8.9%) have a fully mapping VS. No corpus VS fails the signature name/uniqueness/component-type checks, so the limit is the decoded G1M stream set, not the signature shape: the most frequent missing inputs are COLOR0 (459,490 pair uses), TEXCOORD2 (370,481), COLOR1 (358,905), BLENDWEIGHT1 and BLENDINDICES1 (320,760 each), BINORMAL0 (312,766), PSIZE0 (310,813), FOG0 (307,396) and TEXCOORD5 (288,387). The census classifies input signatures only; the separate SHEX translation gates still decide whether a given pair translates at all.

## Development

Supported development runtime is Node.js 24.x. No packages are installed. The browser regression test requires an installed Edge, Chrome or Chromium browser.

```sh
npm test
npm run test:browser
npm run build
npm run preview
```

The preview serves the built static files at `http://127.0.0.1:4173`. Tests use synthetic fixtures. The build copies an explicit allowlist of web files and creates the corresponding source archive in `dist`.

The browser test launches an isolated headless Chromium profile and checks keyboard focus while selecting Catalog entries. Set `CHROMIUM_PATH` to the browser executable if it is not found automatically. The test uses a loopback-only server and removes its temporary profile afterward.


## EIGETSU website

From this directory, run `npm run build:website` to build the viewer and
copy its allowlisted static files and corresponding source archive into
`website/viewer/`. Commit the generated files alongside the source changes.
The regular `npm run build` still produces a standalone `dist/` build.

The viewer uses the landing page's Inter and Cormorant Garamond fonts.
Website builds share `website/fonts/`. Standalone builds include the fonts
and their SIL Open Font License texts in `dist/fonts/`; the source archive
includes the same files for reproducible builds.

## Local cinematic player

Select a playable WebM from a local folder. The Cinematic player provides
play, seek, restart, volume, settings and fullscreen controls. Select Classic
in the player menu to use the browser's video controls. Switching away from
the preview releases the local media resources.

In Settings, optionally select local audio files for Dialogue, Effects and
Music as a manual local fallback. These are synchronized to the video clock on a best-effort basis.
The player does not discover, decode or download game audio. Audio support
depends on the browser's codecs and playback permissions. Track files and
transcripts are session-only. Entered transcripts are explicitly untimed.
The published player provides no timed subtitle timestamps. The local candidate adds observed English timed captions for the verified A Wish movie; these are observations, not native game cue timing. No dialogue, effects, music or shader-fidelity association is claimed.

In merged #201 (awaiting publication), select **A Wish** in Catalog to open the unique playable local movie whose full SHA-256 matches. Reconnect the game folder if necessary; use **Open in viewer** or browse the folder movies if direct opening cannot verify a unique match. To create a manual bookmark, select **Open in viewer**, choose an authorized local movie with **Choose local movie**, enter a bookmark name, and select **Link movie**. **Open linked movie** opens that user-selected file; the bookmark association remains unverified. **Relink movie** replaces it after confirmation; **Clear link** removes it. The local candidate additionally attempts exact connected-folder caption auto-linking; Settings → Timed caption archive is the manual fallback. Untimed transcripts and optional user-selected audio remain separate.

The viewer stores file metadata and, where supported, a read-only file handle
in its browser database. It never stores media bytes. The handle follows the
selected file independently of the game-folder index. If a browser cannot
retain a handle, opening requires selecting the file again. The viewer compares
the name, size, modification time and a bounded content fingerprint. The
fingerprint samples up to 64 KiB from each end of the file. Changes confined
to the unsampled middle can go undetected. It cannot establish a catalog
identity. A standard file input cannot verify folder identity, so another file
with matching metadata and sampled content may be accepted. Where a handle
supports entry comparison, the viewer also checks the selected entry.
Missing files, denied access and detected changes require relinking.

Choosing another file immediately disables linking until that selection has
been checked. Opening a saved bookmark checks its current stored metadata and
file handle before playback. If another tab cleared or relinked it, review the
updated bookmark before opening. A page-only bookmark cannot be checked across
tabs and disappears on reload.

Run `node --test tests/movie-links.test.mjs` for deterministic selection,
permission and stale-bookmark checks with synthetic silent video. The optional
browser test `node --test tests/movie-links.browser.mjs` generates silent canvas video and
uses an isolated Chromium profile. Set `EIGETSU_MOVIE_EVIDENCE_DIR` to save
screenshots of the linked and stale states.

The player follows the accepted cinematic viewport and interaction design
from the earlier EIGETSU implementation. This integration uses a local
HTML media interface and does not include the earlier game-specific
reference registry, audio decoding, cue data or reconstruction presets.
Real-media synchronization and canonical subtitle timing remain unverified.


### Synthetic cinematic synchronization checks

Run `node --test tests/local-cinema.browser.mjs` with a supported Chromium
browser installed, or set `CHROMIUM_PATH` to its executable. The test starts
the actual viewer on loopback and creates a neutral flashing canvas clip and
three local WAV files containing short, non-musical pulses. No media is
downloaded or included in the source archive.

Select the generated movie and load one WAV per channel in Settings. The
browser check compares media element clocks at 1x and 1.5x, allowing 250 ms
for sampled differences. It also exercises pause, resume, seeking, channel
switches and gain, 0.5x rate changes, classic fallback, fullscreen, end of
stream and reload. The 120 ms correction threshold is a best-effort clock
threshold. Browser scheduling and audio output latency can differ.

Tracks start at zero offset. There is no per-track offset control or
automatic cue matching. Clock checks do not measure physical speaker latency
or establish synchronization of real game media.
