# Production art catalogue - illustrations, hand-drawn artwork and development materials

**Date:** 2026-12-22 · **Author:** EIGETSU research

Classification: **FINISHED_GAME_ARTWORK** (shipped art), **DEVELOPMENT_MATERIAL** (behind-the-scenes production art), **UNCERTAIN** (needs more evidence), **NOT_FOUND**.

| Family | Kind | Classification | Evidence |
|---|---|---|---|
| `stl_chapter_{00..07}_*` | chapter title cards | **FINISHED_GAME_ARTWORK** | 278 texinfo sprites read by eye (Verified sprite text); hand-drawn calligraphy shipped as UI |
| `stl_eve_speech_#_# (+ _e#/_m#)` | character speech busts with eye/mouth layers | **FINISHED_GAME_ARTWORK** | Saber 021 set inspected by the Asset Viewer team (16 busts 2048x1024, cutin faces 1024x1024); names Verified from texinfo |
| `stl_cutin_face_#_#_e#` | cut-in illustration faces | **FINISHED_GAME_ARTWORK** | texinfo family names (Verified); Saber set inspected by the Asset Viewer team |
| `stl_chara_name_#_#, text_chara_name_#` | name-plate typography | **FINISHED_GAME_ARTWORK** | texinfo names Verified; text_chara_name_01 = 640x120 reproduced against KSCL layout |
| `text_themesong` | theme-song screen illustration (painted Buddha) | **FINISHED_GAME_ARTWORK** | full-res view: 512x512 painted illustration, texture 78 of atlas 23d00aa2; texinfo name Verified |
| `(unnamed) c778f0fc atlas` | sweets/daruma 2D illustration set | **UNCERTAIN** | full-res view: clearly finished illustrations packed in one 512x512 BC1 atlas; no texinfo name, no metadata link |
| `stl_mov_AC#_#, stl_mov_DLC_AC#_#` | movie thumbnails | **FINISHED_GAME_ARTWORK** | 372 sheet families exported; contents are rendered cutscene stills, not sketches |
| `MV00_03 = 41def5c7.bin` | opening-scene storyboard animatic | **DEVELOPMENT_MATERIAL** | hand-drawn frames with red marks, panel frames, 'Pan up' annotations; matched the project owner's reference at ~68 s |
| `(none found)` | concept art, character design sheets, environment sketches | **NOT_FOUND** | no named resource and no visual outlier in the classified inventory yet |

## What distinguishes finished from development material

- Finished artwork is referenced by the shipped UI (a texinfo name, a KSCL layout, a screen), is fully rendered, and appears in the final build's data.
- Development material is unreferenced by the UI, rough or annotated (red marks, panel numbers, direction notes), and often lives in the movie container rather than a UI atlas.
- The only development material confirmed so far is the MV00_03 opening animatic (`41def5c7.bin`). The chapter title cards are hand-drawn but are finished, shipped UI art.

## Metadata that helps classification

- **.kts slot tables**: a per-material texture-slot registry (GSTK 16+N*12 Verified; slot 1 = albedo and 3 = normal/height Strongly supported; KTS entry count equals the paired KTID count 3,864/3,864). It gives texture ROLE, not artwork identity.
- **kidsobjdb**: 1,598 distinct texinfo names match `TexturePackKeyHashArray` exactly (860x chance) - the strongest name-to-texture-pack join. Text objects hold character names as UI text. `TexturePackObjectHashArray` still resolves to no catalogued id space (Unknown).
- **texinfo**: the only name source for UI artwork (7,448 records).

## Coverage

All 25,971 G1T first textures are now classified: 22,458 with the CPU decoder and 3,508 BC7 through the viewer's own WebGL BPTC path in a browser (5 textures of unsupported formats remain). All 2,455 extra textures in the 617 multi-texture containers are classified too (1,968 of them BC7). Decoded records: 28,421.

## Limits

The BC7 pass ran through the browser, not Node; its records are in `texture-features-bc7.jsonl`. Ranking is heuristic on thumbnails; mips and slices beyond slice 0 are not classified. A full manual review of 28k textures was not performed - only ranked candidates were confirmed at high resolution.
