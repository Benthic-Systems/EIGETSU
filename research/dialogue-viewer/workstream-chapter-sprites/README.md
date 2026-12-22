# Workstream: chapter-title sprites - scripts and reproduction

Read-only on game data; every output is written into this folder (git-ignored local data).
See `FINDINGS.md` for the results.

## Requirements

- Node.js 24 (no packages; `png-zlib.mjs` uses Node's built-in `zlib`).
- `%PAYLOADS%` = `<EXTRACTION_ROOT>`
- `%EIGETSU%` = an EIGETSU checkout root, e.g. `<PROJECT_WORKSPACE>\worktrees\fatesr-tier2`
  (the scripts import `tools/eigetsu-asset-viewer/src/formats.js` read-only; set `EIGETSU_ROOT` to override the default).

## Commands in order (PowerShell, from this folder)

```powershell
$env:EIGETSU_ROOT = "<PROJECT_WORKSPACE>\worktrees\fatesr-tier2"

# 1. Every texinfo name matching /chapter/: 278 records, 24 distinct names
node 01_scan_chapter_names.mjs "$env:PAYLOADS" > scan-chapter-names.json
#    (with $env:PAYLOADS = "<EXTRACTION_ROOT>")

# 2. Resolve each texinfo to its sibling G1T (next offset, else previous) and parse the G1T header
node 02_pair_and_inspect.mjs scan-chapter-names.json pairing.json

# 3. Decode atlases, crop the texinfo UV rect, cluster copies, write representatives
node 03_export_chapter_pngs.mjs pairing.json .
#    optional: --threshold N (signature distance, default 12)

# 4. One stacked contact sheet per sprite name (row = cluster, ascending id)
node 04_contact_sheets.mjs export-manifest.json .

# 5. Chapter-adjacent names beyond /chapter/ (DLC movie thumbnails, icons)
node 05_sibling_name_scan.mjs "$env:PAYLOADS" > sibling-names.json
```

## Script index

| Script | Purpose | Output |
|---|---|---|
| 01_scan_chapter_names.mjs | Parse all 3,666 texinfo tables, collect /chapter/ names | scan-chapter-names.json |
| 02_pair_and_inspect.mjs | Pair texinfo with sibling G1T; parse G1T header via the viewer's parseG1T | pairing.json |
| 03_export_chapter_pngs.mjs | Crop UV rects, signature + cluster, write one PNG per cluster (raw and on-black) | export-manifest.json, pngs/ |
| 04_contact_sheets.mjs | Stack cluster representatives per name into one sheet | sheets.json, sheets/ |
| 05_sibling_name_scan.mjs | Find chapter-adjacent names (DLC movie/icon assets) | sibling-names.json |
| png-zlib.mjs | Minimal RGBA8 PNG encoder using Node's built-in zlib | - |

## Method notes

- TEXINFO layout follows `tools/eigetsu-asset-viewer/src/texinfo.js`: u32 count, then 104-byte
  records (`name[64]`, u32 index, 8 f32 UV corners, u32 flag); the UV rect is u0=uv[0], v0=uv[1],
  u1=uv[2], v1=uv[5], interpreted top-down (v=0 at the first stored row).
- A texinfo record carries no texture reference; pairing is by archive co-location
  (nearest G1T sibling in the same archive directory), validated by the decoded content
  matching the sprite names.
- G1T decode uses the viewer's `parseG1T`/`decodeTexture` (BC1/BC2/BC3/BC4/BC5/BC6H/RGBA
  formats). BC7 needs WebGL and is reported as `bc7-needs-gpu` instead of being decoded.
- Clustering is a reading aid only: 24x24 alpha-weighted grey signatures, greedy per name,
  mean absolute distance threshold 12. It can merge visually similar layouts (e.g. `[game text]`
  with `[game text]`); the labels in FINDINGS.md were read from every member where that happened.
