# Workstream production art - G1T visual classification (reusable catalogue)

**Date:** 2026-12-22 · **Author:** EIGETSU research

## What this is

A classification pass over the whole G1T inventory (25,971 files), built to find production artwork (concept art, design sheets, sketches, storyboards) among ordinary game assets. It reuses the Asset Viewer's own formats.js decoder and the texinfo name map.

## Files (reusable by the Asset Viewer team)

| File | Contents |
|---|---|
| `texture-names.json` | every texinfo sprite name mapped to its archive-paired G1T (3,620 G1T named) |
| `texture-features.jsonl` | per G1T first texture: dimensions, format, alpha/transparency, saturation, luminance, edge density, white/dark fraction, colour count, 24x24 RGB thumbnail (base64) |
| `texture-features-extra.jsonl` | the same features for textures 1..n-1 of the 617 multi-texture containers (2,455 extra textures) |
| `sheet-paperLike.png` / `sheet-colorfulOpaque.png` / `sheet-namedUi.png` / `sheet-transparentUnnamed.png` + `sheet-index.json` | tier overview sheets (96 px tiles; tile -> file/dims/names in the index) |
| `hires-paper-refined.png` / `hires-color-refined.png` + `.json` | high-resolution confirmation sheets (300 px tiles, de-duplicated) with tile indexes |
| `name-families.json` | texinfo name families (digits collapsed) with counts |
| `production-art-candidates.json` | catalogued illustration outliers from the confirmation sheets |

## Coverage and limitations

- 28,421 texture records classified (25,966 first textures + 2,455 extras). The 3,508 first textures and 1,968 extras that are BC7 were decoded through the Asset Viewer's own WebGL BPTC path in a browser (`texture-features-bc7.jsonl`, tool preserved in `bc7-browser-tool`); 5 textures of unsupported formats remain.
- Only texture index 0 was classified in single-texture pass; indices 1..n-1 were covered for multi-texture containers (all of them found in pass 1's metadata).
- Ranking is heuristic (paper-like / colourful scores on thumbnails); only the top candidates were confirmed at high resolution.
- Mips and slices beyond slice 0 are not classified.

## What was found

- No hidden concept-art or storyboard trove among unnamed textures: the high-resolution confirmation sheets are dominated by UI atlases, effect gradients and material/terrain textures.
- The confirmed production artwork lives in the named UI families: the hand-drawn chapter title cards (verified earlier) and character art families (`stl_eve_speech_*` speech busts, `stl_cutin_face_*` cut-in faces, `stl_chara_name_*` name plates).
- Uncertain illustration candidates: see `production-art-candidates.json` (a painted Buddha statue illustration, and a UI atlas with painted oni/daruma motifs).


## Browsable sheets (2026-12-22)

`gallery.html` lists all 22 browse pages; `browse-index.json` maps every tile to its file, texture index, dimensions, format and names.
- `browse-namedArt-*` (21 pages, 2,963 sprites): every sprite of the named artwork families - speech busts, cut-in faces, chapter title cards, name plates, theme song.
- `browse-unnamedArt-*` (1 page, 11 textures): unnamed, opaque, >= 512x512, illustration-like textures after de-duplication (includes the sweets/daruma atlas).

## The five unsupported textures (bounded header peek)

| File | Header | Assessment |
|---|---|---|
| `64e2fa82.g1t` | BGRA8 512x512, system 4, **48 slices**, 1 mip | 2D array (48 slices), uncompressed - runtime frame/probe data, not authored artwork |
| `e4d203ce.g1t` | BGRA8 1024x1024, system 4, **48 slices**, 1 mip | same family, 201 MB - the largest texture in the game |
| `b9da942c.g1t` | BC7 128x128, 3 textures, 6 mips, slice metadata absent | parser slice-layout limitation; ordinary small texture |
| `c62b9142.g1t` | BC5 512x512, 8 mips, slice metadata absent | normal-map-like; same limitation |
| `a1808630.g1t` | format 0x69, 256x256, 1 slice | unknown format id |

Verdict: **not worth a new investigation for artwork purposes.** The only notable item is the 48-slice BGRA8 pair, worth revisiting only in future media research (it may be a 48-frame sequence).

## Other resource families and their realistic art potential

| Family | Potential for development artwork | Why |
|---|---|---|
| Movies (`ebc8c781`) | **Proven** (the opening animatic) | Only place hand-drawn material was found; sparse inserts in unsampled frames remain possible |
| Named UI G1T (texinfo) | **High - catalogued** | Chapter cards, busts, cut-in faces, name plates |
| Unnamed G1T | Low | 28k classified; no concept-art trove |
| `kidsobjdb` | Low | Names/text objects only (UI text), no image payloads |
| `g1mx` | Low | Developer source paths are strings, not artwork |
| `.kts` | None | Texture-slot roles only |
| `srsa` / KTSR / `.file` | None for visual art | Audio (voice takes are audio material, not visual) |
| `efpl` / `g1e` / G1S / shaders | None | Effect/shader definitions |
| `.rdb` / `.rdx` / `5b2970fc` | Unknown | Undecoded tables; no artwork expected |
| 12 singleton text tables | **Unexplored** | Never analyzed; might hold developer text |
| Executable readable sections | Unexplored (deferred) | UTF-16 label scan still deferred |

## Coordination with the Asset Viewer team

There is no direct message channel between agents; the shared records are the coordination surface. This catalogue is written in generic formats (JSONL features with thumbnails, JSON name map and indexes, PNG sheets) so the Asset Viewer team can consume it directly: `texture-names.json`, `texture-features*.jsonl`, `browse-index.json`, `production-art-catalogue.json`. All of it stays local and git-ignored - nothing is published.
