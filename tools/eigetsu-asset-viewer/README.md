# EIGETSU Asset Viewer

A browser-local viewer for PC G1M models and G1T textures from Fate/Samurai Remnant. The included gate and wave examples are original procedural fixtures.

## License and source

EIGETSU is distributed under the GNU General Public License, version 3 only
(`GPL-3.0-only`). See [LICENSE](LICENSE) for the full terms and warranty
disclaimer. The FData reader was adapted from `fdata_dump` on 2026-12-19.
Its upstream attribution and license are in `src/third-party-notices.txt` and
`src/FData-GPL-3.0.txt`. Game assets and trademarks remain with their owners.

The public viewer's help dialog links to `eigetsu-source.zip`, containing the
complete source, tests and build scripts for the published version. `npm run
build` regenerates that deterministic archive in `dist`. The archive contains
only the explicitly listed project files and no game assets.

## Use

Select **Open game folder** and choose the Fate/Samurai Remnant installation directory. The browser indexes supported `.fdata` archives and loose `.g1m`/`.g1t` files locally. Indexing may take a minute for a large installation. Search **Game folder** by file ID, archive or an available catalog name, then select a result to decode and preview it. Only the chosen archive entry is decompressed. You can also select individual files with **Open files**, or drop individual files onto the page. Drag to orbit a model, scroll to zoom and use Shift-drag to pan. The inspector can frame a selected submesh, toggle wireframe, apply a selected entry from an opened G1T, or export a local OBJ, glTF, COLLADA, FBX or PNG. Mesh groups from the model's 0x10009 section are listed with checkboxes. Records sharing a tag form one group, and drawable submeshes without a tag appear under **Ungrouped**. A fresh model load shows **All groups**. **Main groups (heuristic)** shows only groups whose kind is `0x20000`, or every group when the model has none: it is a viewer-generated selection, not a recovered in-game visibility preset. The list filter and tag search only narrow the inspector; **Show filtered** and **Hide filtered** change those matches explicitly. Per-list parent checkboxes are tri-state, lists collapse, and a counter reports visible groups and triangles. Expand a group to hide or isolate individual submeshes; exiting isolate restores the exact preceding mask. Large lists have page controls. Visibility actions return the inspector to **All submeshes** so the changes appear in the preview. Visibility is viewer-only: the decoded model is never modified, and no archive is rescanned, texture relinked, shader translated or geometry reuploaded. Exports ignore visibility. Named visibility sets are saved per model in this browser (IndexedDB, in a database separate from the folder index) as composite group identities plus a geometry fingerprint. A set is restored only onto a model with the same fingerprint; incompatible records are listed but refused instead of guessed. **Remember last selection** optionally reapplies the last mask for a model; only manual selections update it (Default, All and Reset never overwrite it). Saved sets stay on this device and are never uploaded.

For a model with a supported skeleton, use **Load motion** to select local G1A or G2A files. Choose a clip, play or pause it, scrub its frame, and toggle looping. Choose a second clip under **Blend with** and move the **Blend** slider to cross-fade the two motions: rotations use shortest-arc quaternion interpolation, and a bone animated by only one clip fades toward its bind pose. **Clear motions** releases the loaded clips. Motion-to-skeleton matching uses global bone IDs. G1A timing and mapping assumptions remain subject to verification on additional files. glTF, COLLADA and FBX exports capture the current pose as a static snapshot. OBJ exports raw geometry.

Load G1T files in the order expected by the model to resolve material stage indices. **Auto-assign textures** resolves diffuse stages per material and draws each material with its own texture in the preview. Selecting a surface manually replaces the automatic assignments and previews one selected texture at a time. Normal and other non-diffuse stages are available for inspection and are excluded from automatic base-color assignment. Texture alpha selects the draw pass: fully opaque textures draw in the opaque pass, binary alpha keeps the cutout discard, and textures with partial alpha draw in a blended pass sorted back to front with depth writes disabled. Blended meshes are sorted per submesh by their centroid, so interpenetrating or very long thin meshes can still sort imperfectly, and cutout edges stay hard because the viewer generates no mipmaps.

Use the **Asset type** filter in Session files or Game folder to show models or textures. Each view remembers its current type filter while the page is open. Catalog searches show models.

Use **Catalog** to search names, variants, and file IDs. A result shows its evidence level, file ID and SHA-256. **Find in game folder** searches the indexed folder for that ID. An ID is a hint until the decoded model matches the catalog SHA-256. You can also open a corresponding G1M directly to match it by content, even if renamed. The Saber entries are DLC candidates and a scene reference; character identity and costume slots are still unverified. The reference catalog contains metadata only.

After inspecting a local model, choose **Label this model** to save a personal name, variant and identification note in browser storage. These labels remain in that browser and are never uploaded. A personal label records your assessment and does not establish a verified identity.

### Model state presets (Default / All / Custom / Reset)

A model opened from an indexed game folder gets a **Model state** selector next to its mesh-group controls. It has exactly four entries:

- **Default** resolves the model's render-parts chain in the folder's `.kidsobjdb` object databases and shows only the mesh groups it names. The chain is Model (0xD40B3C8F) -> `KTGLModelDataResourceHash` (the G1M file ID) -> `PartsSetTypeContainerObjectNameHash` (0x6C01215E) -> `HiPartsObjectNameHash` -> PartsSet (0xA880E514) -> `PartsNameHashArray`, plus the Model's `KTGLPartsModelGroupBindTableResourceHash` (the `.grp` file). A GRP record covers a contiguous range of list-1 groups in file order: the running sum of its `m` word is the list-1 group count and `n` is the submesh count of the range.
- **All** shows every mesh group (the selector starts here).
- **Custom** restores your last manual group/submesh selection after Default or All - the selection captured by the last manual toggle, Main/Hide preset, filter action or saved-set restore - and keeps the current one when nothing was captured yet. Any of those actions switches the selector to Custom.
- **Reset** re-applies Default after manual changes.

The resolved view is labelled **Inferred default (render-parts Hi set)** - never the game default, the original appearance or similar. Evidence labels shown in the panel: the part IDs and the GRP partition are **Verified**; reading Hi as the ordinary appearance is **Inferred** (Hi is always present, Mid/Low/Coll are optional, but nothing states which set is applied); whether the game actually selects any set initially is **Unknown** (no initialization record exists: `ForcePartsSetObjectNameHash` is 0 wherever it occurs and the LOD distance fields are disabled). If the chain does not resolve - no matching database, a missing parts container, an unresolved PartsSet, a GRP table that does not partition this model's list-1 groups, or no mesh group named by the Hi set - Default shows All groups instead with a notice naming the failed step. List-2 groups are outside the render-parts chain and are not selected by Default (the GRP `q` word tracks list 2 but is not used). A tag merged across both lists keeps its row, but Default leaves that row's list-2 submeshes hidden, and the List filter scopes a merged row's expanded submesh list to the chosen list. Embedded G1MX entries and standalone files have no folder chain and fall back the same way. Resolution is read-only and cached per folder and G1M ID.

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
- Little-endian PC G2A versions 0400 and 0500 and G1A version 2400. Unsupported motion blocks may be skipped. Clips are not exported as animations.
- G1MX model packs preview their embedded G1M models one entry at a time. G1P physics parameters are listed as raw words and records, and G1COX compound collision lists draw their embedded G1CO shapes with each entry's position and quaternion applied. KSCL UI layouts are shown as a preorder node tree with inline names, depths, explicit parent pointers, child counts, (w,h) sizes, pixel offsets, sin/cos rotation, scale and anchor-grid codes, plus a canvas 2D layout preview: node boxes, anchor dots and rotation ticks are drawn in the centered 1920x1080 space (root size from word [10], falling back to 1920x1080) and scaled to fit. Raw mode uses the stored offsets only; Composed mode accumulates parent rotation and scale and is labelled Hypothesis. The tree, names, parent/child links and the size and offset readings are Verified or Strongly supported (y-up rests on naming evidence); the exact anchor application, y sign and transform composition are Hypothesis. The viewer states the measured confidence: anchor point inside the parent rect for 93.5% of 5,332 pairs, full-rect containment 66-71%. Record field meanings that the bytes do not decide stay labelled Unknown.
- G1E effect containers list every group, not only the first: the prologue count is the group count, and each further group is a 0x54-byte header followed by one block. Verified on the full 3,250-file payload set - every file lists all of its groups (0-5 each), and the record, type and scan caps stay unchanged. A prologue variant (11 files) that inserts extra header words is accepted: the matrix, count and pointer directory are shifted by the same amount, the inserted words are recorded as tail offsets, and the undecoded tail after the groups is reported rather than rejected. The tail's layout is Unknown.
- Cloth simulation, full material effects and automatic LOD selection are omitted. Texture transparency uses a simple cutout. Texture colors and rendering may differ from the game.
- Unsupported layouts are rejected or skipped with warnings. File and session limits protect browser memory. GPU limits and browser WebGL support vary.
- The FData reader supports PC entry framing and compression modes 0, 1 and 4 used by the verified installation. It lists known G1M/G1T type IDs, reports unreadable archives and limits indexed results. It does not recover all original filenames or infer character identities.
- The FData reader is derived from [fdata_dump](https://github.com/DeathChaos25/fdata_dump) at `f2daff3af9ba2cf9f341d272eb50388295dee52c` and distributed under GPL-3.0. See `src/FData-GPL-3.0.txt` and `src/third-party-notices.txt`.

### kidsobjdb object inspector

`.kidsobjdb` object databases open in an object inspector instead of a raw hex listing. The container grammar is Verified against 3,775 corpus files (625,107 records): a `_DOK0000` header (28 bytes: header size, platform 10 = WinMac [External attribution for the platform name], entry count, per-file name id, total size) followed by self-sized, 4-byte-aligned `IDOK`/`RDOK` records. Each record declares 12-byte `{type, rows, property id}` descriptors and its values in descriptor order. Ten value kinds occur - Bool, Byte, Int16, UInt16, Int32, UInt32, Float32, Vector2, Vector3 and Vector4 - and their widths solve every record size equation with 0 inconsistent rows. The inspector lists records with their type, object id and size, and decodes the selected record into a typed property table with bounded value previews.

- **Memory bound and the record cap.** The record walk keeps 8 u32 words per record (32 bytes) in one typed array and decodes values only for the selected record, so the compact-mode cap is raised from the old 4,096 to 1,048,576 records (32 MiB of metadata; the largest corpus file has 107,353 records). Full record objects (descriptors plus decoded values) keep the 4,096 cap because their size per record is not bounded; the inspector never uses that mode. The 4,096-property-per-record cap is unchanged.
- **RDOK parent chain.** An `RDOK` record stores the parent file id and parent object id. The parent file id is the filename hash part of the parent `.kidsobjdb` (`<offset>_<hash>.kidsobjdb`); in 54,609/54,609 corpus records the parent object is an `IDOK` record in that file (Verified). The inspector resolves the chain up to 8 hops and labels each hop Verified or Unknown.
- **Name table.** `WorldPQ` (`C4B9B28D`) records carry an `obj-*` name in property `C69EB271` (Byte array); 5,128 name entries were read from the corpus. The strings are Verified; the chain from names to models is Strongly supported. The inspector shows the name next to its object id.
- **Reference resolution per row.** Each integer value is labelled against the id spaces the opened folder provides: `IDOK` object -> name table -> SID bind-table object -> shader id -> G1S set name. Hop labels carry their evidence: KTID object ids are `IDOK` ids in 99.85% of cases (Verified); SID column 1 values are `IDOK` ids in 99.87% (Verified); all 94 distinct `KTGLShaderIDHash` values occur in SID column 0 (94/94, Verified). The object -> G1S hop is partial (71.7% resolve, per the 2026-12-22 grammar report), and SID file ids are only partly referenced (83.3%). Unresolved hops stay visible as Unknown.
- **Stage scene tree.** Named objects are grouped by the `sNNN` token in their `obj-*` names (41 distinct stage ids in the corpus; the grouping is Strongly supported, and the exact meaning of `sNNN` stays a Hypothesis). Objects without a token stay listed separately. Selecting a stage lists its objects and selecting an object resolves the asset families the established id-space chain reaches: `obj-*` name -> model object hash (`0B6E1578`, Strongly supported) -> Model record -> G1M file id (`8AB68B3F`, Verified: 100% of G1M file ids are referenced) and G1CO collision (`1E9DEBBD`, Verified: 100%), plus Textures render state (`F92C5190`) -> KTID bind table (`7A1E1EF8`, Verified: 99.85% of KTID object ids are IDOK ids) -> G1T texture (`6C7321D2`, partial: 99.8% of G1T file ids are referenced and 48.0% of KTID slots are uniquely resolvable). G1E and G1EM are referenced from Effect records (`96D20025` / `8D69C872`, 100% of file ids) but no established link joins a stage object to an Effect record, so those rows stay Unknown. There is no 3D placement, transform or rendering: object transforms are Unknown because no transform property is identified.
- **Unknown fields.** The header `NameKTID` is its own id namespace with no tested match, so the inspector shows it as Unknown. OID object hashes are not resolved either and stay Unknown. Property names from the public schema are External attribution labels, not proof of semantics; `RDOK` semantics remain Unknown.
- Values are decoded with bounded previews (64 values per property, 8,192 per record); full row counts and byte lengths are always shown. No game payload is bundled: the inspector reads the file the user opened, plus sibling files from the folder the user selected.
Use only files you are authorized to inspect. This project does not include game assets or modify the installation.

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

The modules are **configuration, not content**: `src/wasm-config.js` names the glue JS URL and an optional wasm URL or raw bytes per module (`{vkd3d: {glue, wasm}, spirvCross: {glue, wasm}}`), and nothing is fetched or instantiated until a worker starts. No WASM binary or Emscripten glue is vendored in this repository. The viewer runs without them: the shader inspector keeps its metadata-only behaviour and reports shader translation as unavailable. The unit tests use a synthetic worker double, and the browser test uses stub glue modules; a real translation is skipped, never faked, when the optional modules are absent.

Licensing: the optional vkd3d-shader and SPIRV-Cross builds are a **separate package** with their own licenses, and **nothing is distributed** with EIGETSU. EIGETSU itself remains GPL-3.0-only.
### Vertex input layout for translated pairs

A translated pair declares its own vertex input signature. `ModelViewport` accepts the pair's attribute metadata (`new ModelViewport(canvas, {vs, fs, attributes})`, where `attributes` is the array `translateShaderPair` returns) and `src/input-layout.js` maps each input semantic to one of the G1M mesh streams the parser decodes. Without that metadata the preview interface is required exactly as before, so the default preview program path is unchanged.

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
