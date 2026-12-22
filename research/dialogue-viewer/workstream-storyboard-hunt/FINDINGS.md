# Workstream storyboard hunt - production artwork in the cinematic resources

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Reference:** the project owner's recovered image (a locally supplied reference image) - Iori seated at the left, Saber standing with a sword at the right, rough monochrome on a grey gradient.

## 1. Extraction coverage reviewed first (no new extraction)

The verified extraction covers all 141,499 `.fdata` entries and all 53 `.file` containers; the 451 `.bin` media files are read in place from `ebc8c781\`. Nothing was re-extracted; the movies were decoded read-only for frame inspection.

## 2. Metadata search (no storyboard-named resources)

Searched all existing string records for [game text], [game text], storyboard, animatic, previs, rough (memory notes, EDO records, workstream dumps, texinfo names, repo docs): **no matching resource name exists**. The texinfo corpus holds 7,448 records; its cinematic names are `stl_mov_AC#_#` (273) and `stl_mov_DLC_AC#_#` (94) - movie thumbnails, plus `image_mov_dummy`.

## 3. The reference matches the opening animatic

All 450 decodable movies in `ebc8c781\` were sampled (1,229 frames with a per-frame paper/line-art score, `frame-ranking.json`). The only hand-drawn material is **41def5c7.bin**; every other high score is a bright rendered frame (explosions, skies). the project owner's reference matches **41def5c7.bin at ~68.0 s** (same composition; saved as `opening-match-0-68.0s.png`).

### Resource record (Verified)

| Field | Value |
|---|---|
| Resource identifier | `41def5c7.bin` |
| MV name | `MV00_03` (KT-hash verified, workstream F) |
| Container | `<GAME_INSTALL>\ebc8c781\41def5c7.bin` |
| Format | ASF: VC-1 video 1920x1080 + WMA Pro 2 ch 48 kHz audio |
| Duration | 75.383 s |
| Extraction method | PyAV decode -> PIL -> PNG contact sheets (`match_opening.py`, `movie_sheet.py`, `scan2.py`) |

## 4. Additional storyboard sequences in the same resource

Yes. The full 75 s sheet (`opening-storyboard-sheet.png`) shows a continuous animatic: landscape and moon establishing sketches, character roughs, red-marked action frames, framed panels with "Pan up" directions around 55-60 s, and closing dialogue sketches. It is not a single still.

## 5. Same-family production materials

- 741 texinfo records (373 texinfo files, 377 signature clusters, 372 sheets) exported via the chapter-sprites pipeline: the `stl_mov_*` thumbnails are rendered cutscene stills, not line art.
- The second ASF (`73a96a10.bin`, WMV3 480x270, 6.4 s) is rendered gameplay; the 448 WebM movies are rendered cutscenes except 41def5c7.
- **Bounded negative:** no second hand-drawn animatic was found in 1,229 sampled frames across 450 movies. Sampling can miss sparse sketch inserts inside otherwise-rendered movies.

## 6. Unknowns

Sparse sketch inserts in unsampled frames; any animatic outside `ebc8c781`; a full grayscale sweep of all 25,971 G1T textures was not performed (texinfo-named cinematic textures were checked).


## Update - finished counterpart of the opening animatic (2026-12-22)

the project owner identified the animatic as the first meeting of Iori and Saber. Side-by-side contact sheets (not image correlation) then compared the animatic with every MV00 movie on one relative timeline.

- **Best candidate: MV00_02 (`d9fdc8e8.bin`, 100.1 s)** - Strongly supported visual correspondence:
  - animatic @68.3 s (Iori seated left, Saber standing with sword right) matches MV00_02 @90.8 s (Iori crouched left, Saber standing with sword right, night courtyard);
  - animatic @73.1 s carries the subtitle [game text] before Saber's face close-up, and MV00_02 @65.7 s is Saber's face close-up.
- **Not Verified as a resource reference:** no hash or record links the animatic to MV00_02; the correspondence is staging and dialogue context, chosen post hoc. The finished scene is longer (100.1 s vs 75.4 s), so it contains material the animatic does not show.
- The animatic (MV00_03, ordinal 7) depicts a scene whose finished version sits in MV00_02 (ordinal 6) - the numbering does not place them in the same slot.
- Correlation was not used as evidence of absence: earlier low numerical correlation was discarded per the project owner's direction.
- Evidence files: `mv00-side-by-side.png`, `animatic-vs-mv00-02-exact.png`, `animatic-vs-mv00-02-candidates.png`.
