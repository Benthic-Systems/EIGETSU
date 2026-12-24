# Chapter-title sprites (`stl_chapter_*`) in the FSR UI texinfo tables

- **Task:** bounded research assignment (read-only).
- **Date:** 2026-12-22
- **Corpus:** `<EXTRACTION_ROOT>` (payloads tree, read in place; nothing copied into a repository).
- **Deliverable root:** `<RESEARCH_ROOT>\workstream-chapter-sprites\` (git-ignored local data).
- **Viewer sources inspected (never modified):** EIGETSU checkout `<PROJECT_WORKSPACE>\worktrees\fatesr-tier2\tools\eigetsu-asset-viewer\src\` - `texinfo.js` (record layout), `formats.js` (`parseG1T`, `decodeTexture`), `png.js`.

## 1. Enumeration

All **3,666** `.texinfo` tables in the extraction were parsed with the viewer's documented layout (u32 count + 104-byte records): **7,448 records**, **3,912 distinct names**, 0 malformed files. Names matching `/chapter/i`: **278 records in 149 texinfo files, 24 distinct names** - all in the `stl_chapter_*` family (Verified):

`stl_chapter_{00,01,02,03,04,05,06_00,06_01,06_02}_{num,title}` - 11 copies each;
`stl_chapter_{07_00,07_02}_{num,title}` - 10 copies each; `stl_chapter_07_01_{num,title}` - 20 copies each.
(12 chapter indices x 2 slots = 24 names; 18 names x 11 + 4 x 10 + 2 x 20 = 278 records.)

No texinfo name contains **prologue/epilogue/ending/opening** - the chapter-card family is `stl_chapter_*` only. The only chapter-adjacent sibling names found (see `sibling-names.json`) are DLC UI assets: `stl_mov_DLC_AC00_00` ... `stl_mov_DLC_AC07_14` (94 distinct movie-thumbnail names), and 9 icon names (`icon_dlc1_point`, `icon_map_dst_dlc1/2/3`, `icon_map_dst_sub`, `icon_eve_sub_gray/red`, `icon_keyboard_hyphen`, `icon_keyboard_num_hyphen`). They are not chapter-title sprites and were not exported.

## 2. Texture resolution

A texinfo record contains **no texture reference at all** (Verified): 104-byte record = `name[64]`, `u32 index`, 8 f32 UV corner values, `u32 flag`. All 278 chapter records have `index = 0` and `flag = 1` (Verified) - the index field does not select a G1T texture page. There is no KTID/G1T id chain for texinfo tables (KTID binds texture-object hashes used by G1M material bindings, not texinfo).

Resolution therefore follows **archive co-location**, the pairing used by the earlier character-names hunt: each texinfo is paired with the nearest G1T sibling in its archive directory (next offset preferred, else previous). **149 texinfo files pair to 139 distinct G1T files; 276 of 278 crops decoded; 2 records (one BC7 atlas, 2048x2048 + 1024x512 + 1024x512) cannot be decoded headless.** Atlas formats: 4096x1024 BC3 (146 records), 2048x512 BC3 (90), 1024x256 BC3 (40), BC7 (2).

**Label: Strongly supported, not Verified.** No field in the data states the texinfo -> G1T link; the evidence is that (a) texinfo/G1T offsets interleave in the archive, and (b) the decoded art matches the sprite names (e.g. `stl_chapter_00_title` shows "Demonic Revelry" / [game text], and `stl_chapter_00_num` shows "Chapter 1" / [game text]).

Two consequences surfaced while resolving:

- The same texinfo layout name is **reused against different atlases**. Copies of `stl_chapter_06_02_title` (and of `stl_chapter_07_*_num`) resolve to 1024x256 character-name strips holding Saber / Rogue Saber / Rider / Miyamoto Iori plates, or to the "Record's Fragment" DLC banner, instead of chapter art. These are real atlas contents, not pairing errors: the texinfo table names the slot, the atlas supplies the art.
- Atlases are **language-specific**: Japanese, English, Korean, Traditional Chinese and Simplified Chinese copies of the same sprite name exist in different archives.

## 3. Recovered labels (per image)

Read by eye from on-black composites (no OCR). Full-resolution representatives: `pngs/<name>__c<cluster>[_onblack].png`; one stacked sheet per name: `sheets/<name>_sheet.png`. Machine-readable: `labels.json`.

| Name | XX | Representative texture (payloads/b6e28c40/...) | Visible text | Style |
|---|---|---|---|---|
| stl_chapter_00_num | 00 | 0x3eaf1152/000000097ea0_2cf69c45.g1t 4096x1024 BC3 | [game text] (JP/ZH) - Chapter 1 (EN) - 1[game text] (KO) | number card |
| stl_chapter_00_title | 00 | 0x2de7ac6f/0000000b7e20_61f673e2.g1t 4096x1024 BC3 | [game text] (JP) - Demonic Revelry (EN) - [game text] [game text] (KO) - [game text] (ZH) | title card |
| stl_chapter_01_num | 01 | 0x3eaf1152/0000000b29f0_b996c746.g1t 4096x1024 BC3 | [game text] (JP/ZH) - Chapter II (EN) - 2[game text] (KO) | number card |
| stl_chapter_01_title | 01 | 0x2de7ac6f/0000000cc350_ee969ee3.g1t 4096x1024 BC3 | [game text] (JP) - Surging Waves (EN) - [game text] [game text] (KO) - [game text] (ZH) | title card |
| stl_chapter_02_num | 02 | 0x3eaf1152/0000000cf4e0_4636f247.g1t 4096x1024 BC3 | [game text] (JP/ZH) - Chapter III (EN) - 3[game text] (KO) | number card |
| stl_chapter_02_title | 02 | 0x2de7ac6f/0000000e3840_7b36c9e4.g1t 4096x1024 BC3 | [game text] (JP) - Hidden Influences (EN) - [game text] [game text] [game text] (KO) - [game text] (ZH-Hant) - [game text] (ZH-Hans) | title card |
| stl_chapter_03_num | 03 | 0x3eaf1152/0000000eb800_d2d71d48.g1t 4096x1024 BC3 | [game text] (JP/ZH) - Chapter IV (EN) - 4[game text] (KO) | number card |
| stl_chapter_03_title | 03 | 0x2de7ac6f/0000000fa090_07d6f4e5.g1t 4096x1024 BC3 | [game text] (JP) - The Gods Stir (EN) - [game text] [game text] (KO) - [game text] (ZH-Hant) - [game text] (ZH-Hans) | title card |
| stl_chapter_04_num | 04 | 0x3eaf1152/000000108a70_5f774849.g1t 4096x1024 BC3 | [game text] (JP/ZH) - Chapter V (EN) - 5[game text] (KO) | number card |
| stl_chapter_04_title | 04 | 0x2de7ac6f/0000001123d0_94771fe6.g1t 4096x1024 BC3 | [game text] (JP) - Divide the Sky (EN) - [game text] [game text] (KO) - [game text] (ZH-Hant) - [game text] (ZH-Hans) | title card |
| stl_chapter_05_num | 05 | 0x3eaf1152/000000120ff0_52d1aa2b.g1t 4096x1024 BC3 | [game text] (JP/ZH-Hant) - Final Chapter (EN) - [game text] (KO) | banner |
| stl_chapter_05_title | 05 | 0x2de7ac6f/000000125450_87d181c8.g1t 4096x1024 BC3 | [game text] (JP) - Flames of Resentment (EN) - [game text] [game text] (KO) - [game text] (ZH-Hant) | title card |
| stl_chapter_06_00_num | 06_00 | 0x3eaf1152/00000013f0c0_15be138a.g1t 4096x1024 BC3 | [game text] (JP/ZH-Hant) - Final Chapter (EN) - [game text] (KO) | banner |
| stl_chapter_06_00_title | 06_00 | 0x2de7ac6f/00000013c740_4abdeb27.g1t 4096x1024 BC3 | [game text] (JP) - A Ray of Light (EN) - [game text] [game text] [game text] (KO) - [game text] (ZH-Hant) | title card |
| stl_chapter_06_01_num | 06_01 | 0x3eaf1152/000000156890_d8aa7ce9.g1t 4096x1024 BC3 | [game text] (JP/ZH-Hant) - Final Chapter (EN) - [game text] (KO) | banner |
| stl_chapter_06_01_title | 06_01 | 0x2de7ac6f/00000014e500_0daa5486.g1t 4096x1024 BC3 | [game text] (JP) - Entreat the Darkness (EN) - [game text] [game text] [game text] (KO) - [game text] (ZH-Hant) | title card |
| stl_chapter_06_02_num | 06_02 | (no dedicated atlas; nearest sibling = 06_01) | [game text] / Final Chapter / [game text] (same art as 06_01); blank crops elsewhere | banner |
| stl_chapter_06_02_title | 06_02 | (no dedicated atlas; nearest sibling = 06_01) | [game text] / Entreat the Darkness / ... (same art as 06_01); Saber plates elsewhere; 1 BC7 copy undecoded | title card (ambiguous) |
| stl_chapter_07_00_num | 07_00 | 0x3601fb27/000000000010_06cc2ee7.g1t 4096x1024 BC3 | [game text] (JP) - Record's Fragment (EN) - partial ZH/KO glyphs only | DLC banner |
| stl_chapter_07_00_title | 07_00 | 0x332402e3/000000000010_1e547ca3.g1t 4096x1024 BC3 | [game text] (JP) - Keian Command Championship (EN) - [game text] [game text] [game text] (KO) - [game text] (ZH-Hant) - [game text] (ZH-Hans) | title card |
| stl_chapter_07_01_num | 07_01 | 0x21a70964/000000006470_1448b5be.g1t 4096x1024 BC3 | [game text] (JP) - Yagyu Sword Chronicles (EN) - [game text] [game text] (KO) - [game text] (ZH-Hans); also [game text] / Record's Fragment | DLC banner / title |
| stl_chapter_07_01_title | 07_01 | 0x21a70964/000000027470_a20e63a5.g1t 4096x1024 BC3 | Yagyu Sword Chronicles (EN) - [game text] (ZH-Hans) - [game text] [game text] (KO); plus Rogue Saber plates | title card |
| stl_chapter_07_02_num | 07_02 | 0x102a0fe5/000000000010_25c84aa7.g1t 4096x1024 BC3 | [game text] (JP) - Record's Fragment (EN) - partial ZH/KO glyphs only | DLC banner |
| stl_chapter_07_02_title | 07_02 | 0x102a0fe5/000000000010_25c84aa7.g1t 4096x1024 BC3 | [game text] (JP/ZH-Hant) - Bailong and the Crimson Demon (EN) - [game text] (KO) - [game text] (ZH-Hans); plus Rider plates | title card |

Notes on the table:

- Where JP and ZH use identical glyphs ([game text] ... [game text], [game text], [game text]) one image serves several languages and is listed once (Verified by the glyphs themselves; the language split of identical glyphs is not observable).
- The JP-vs-ZH-Hant assignment for all-kanji DLC titles (`[game text]` vs `[game text]`) is a wording/script-style inference - **Hypothesis**, the text itself is Verified.
- Korean and some Chinese DLC banner crops are cut by the UV rect (only partial glyphs visible) - listed as partial, not guessed.

## 4. XX correlation

Directly testable from the number art (Verified): **XX is a zero-based chapter index.**

| XX | Num art reads | Implied chapter |
|---|---|---|
| 00 | [game text] / Chapter 1 / 1[game text] | Chapter 1 |
| 01 | [game text] / Chapter II / 2[game text] | Chapter 2 |
| 02 | [game text] / Chapter III / 3[game text] | Chapter 3 |
| 03 | [game text] / Chapter IV / 4[game text] | Chapter 4 |
| 04 | [game text] / Chapter V / 5[game text] | Chapter 5 |
| 05 | [game text] / Final Chapter / [game text] | Final Chapter |
| 06_00, 06_01, 06_02 | [game text] / Final Chapter / [game text] | Final Chapter parts |
| 07_00, 07_01, 07_02 | [game text] / Record's Fragment | DLC episodes |

No other structural correlation is claimed. Nothing here was compared against TEV or mission files; a TEV major mapping is explicitly not asserted. The only further structural observation is directly verifiable in this data: `06_02` and `07_*` share atlas content with their siblings (same G1T sha256 for 06_01/06_02 representatives), i.e. the sub-part suffix does not always imply distinct art.

## 5. Legibility and tooling

Every label above was read by eye from a representative PNG. **No OCR tooling was used or is installed.** What was not legible/readable:

- the 2 records in the BC7 atlas (`0xcd9cb3f6`, textures 2048x2048 + 1024x512 + 1024x512; the third texture is unused by chapter records) - BC7 decoding needs GPU/WebGL in the viewer, unavailable headless;
- partial crops (ZH/KO on the 07 DLC banners, some character plates) - the text is cut by the UV rectangle itself, so no decoder would recover it from these records; a fuller copy elsewhere in the atlas would be needed.

**Smallest tool that would close the gap:** a software BC7 decoder (e.g. the bcdec reference implementation already credited by the viewer) for the single BC7 atlas; nothing else is required - all other atlases are BC3 and decode with existing code. No new dependency was installed.

## 6. Negatives

- **Failed texture resolution:** 2 of 278 records - BC7 atlas `0xcd9cb3f6\0000035324d0_54a94020.g1t` (`stl_chapter_06_02_num`, `stl_chapter_06_02_title`).
- **Blank images:** `stl_chapter_06_02_num` crops from the 1024x256 reuse atlases are empty.
- **No unique art:** `stl_chapter_06_02_title` duplicates `stl_chapter_06_01_title`; several `07_*` slots show the `[game text]` banner instead of a chapter title.
- **Unrelated art under chapter names:** Saber, Rogue Saber, Rider and Miyamoto Iori name plates appear under `stl_chapter_*` names in 1024x256 atlases (layout-name reuse).
- **Partial text:** ZH/KO glyphs cut off on `07_00_num`, `07_02_num`, and character plates.
- **Missing language variants:** no Simplified-Chinese row was observed for `01`, `05`, `06_00`, `06_01`, `06_02` titles (only Traditional observed); whether they exist elsewhere is Unknown.
- **Missing XX numbers:** none - 00 through 05 and every 06_/07_ sub-part has both `num` and `title` entries.
- **No prologue/epilogue/ending/opening names exist** in the texinfo corpus (only the `stl_chapter_*` family was found for chapter cards).

## 7. Evidence summary

| Claim | Label |
|---|---|
| 3,666 texinfo tables, 7,448 records, 278 chapter records, 24 distinct chapter names, per-name copy counts | Verified (parsed from binary tables) |
| TEXINFO record layout (name/index/UV/flag) and index=0, flag=1 for all chapter records | Verified (viewer layout, consistent across all records) |
| texinfo -> G1T pairing by archive adjacency | Strongly supported (content matches names; no reference field exists) |
| Recovered text on each card (JP/EN/KO/ZH) | Verified (read from the images) |
| XX = zero-based chapter index | Verified (the number art states the chapter) |
| Language split where glyphs are identical (JP vs ZH) | Unknown (not observable) |
| Chapter index -> TEV major / dialogue block / route / story position | Unknown - no mapping established; XX is a UI chapter-card index only |
| JP-vs-ZH-Hant assignment of `[game text]` / `[game text]` | Hypothesis (wording inference) |
| `06_02` = alias of `06_01` art | Hypothesis (depends on the pairing rule; the BC7 copy is undecoded) |

## 8. Artefacts

- `FINDINGS.md` - this report
- `labels.json` - 24-name label table (machine-readable)
- `scan-chapter-names.json` - every `stl_chapter_*` record with file, index, UV, flag
- `sibling-names.json` - chapter-adjacent names beyond `chapter` (DLC movie/icon assets)
- `pairing.json` - texinfo -> G1T resolution, G1T header parse (dims/format/mips)
- `export-manifest.json` - all 278 records with crop box, crop sha256, signature cluster
- `sheets.json` - per-name sheet index
- `pngs/` - 106 cluster representatives (raw + on-black preview)
- `sheets/` - 24 per-name contact sheets (one row per cluster)
- `01..05_*.mjs`, `png-zlib.mjs` - scripts; reproduction commands in `README.md`


## Addendum 2026-12-22 - the 2048x2048 BC7 atlas (stl_chapter_06_02_num sighting)

The 2048x2048 atlas `0xcd9cb3f6\0000035324d0_54a94020.g1t` (texture 0, BC7) was decoded through the viewer's WebGL BPTC path and read:

- The page is a large painted **Iori portrait** (head and shoulders), not chapter text.
- The `stl_chapter_06_02_num` UV rect (u0=0.6838, v0=0, u1=0.9119, v1=0.9119 -> 466x1867 px) covers only the **right sliver** of that portrait: the crop shows the left edge of Iori's hair/profile over a transparent field.
- The same texinfo name exists in 10 other files; in the decodable BC3 atlases that region holds the "Final Chapter" / "[game text]" chapter text. So the same name maps to different art depending on the atlas - the layout-name reuse already recorded above.
- The name itself is genuine texinfo metadata (Verified); the atlas packs unrelated UI/art pages. A whole-page tile should be labelled by its G1T page id, not by the first texinfo name.
- Similar portraits under `stl_chapter_*` names were already recorded for Saber, Rogue Saber, Rider and Miyamoto Iori in 1024x256 atlases.
- Saved evidence: `workstream-production-art\chapter06-02-bc7-page.png` and `chapter06-02-bc7-numcrop.png`.
