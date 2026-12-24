# Animated opening theme - identification and versions

**Date:** 2026-12-22 · **Author:** EIGETSU research
Identified with the project owner's recognition as the starting point; the flower frame was confirmed visually at full resolution.

## Identified resources (Verified by direct frame inspection)

| File | Duration | Movie-table entry | Role |
|---|---|---|---|
| `02bb6fe1.bin` | 117.12 s | registered, u32 value 49 | the animated opening |
| `8d817759.bin` | 117.65 s | **not in the movie table** | a second copy of the same opening |

- Both are 1920x1080 VP9 WebM, video-only (no audio track - only the 41def5c7 animatic has audio anywhere in the inventory).
- The pink flower appears at ~58.23 s in both; the full-resolution frames are identical artwork (`02bb6fe1-flower-58.png`, `8d817759-flower-58.png`).

## Multiple versions - verdict: same edit, two files

- Second-by-second alignment: offset 0, correlation 0.913 over the whole timeline.
- Frame counts: 3,510 vs 3,526; **both have their last non-black frame at 109.14 s** - the 0.53 s difference is trailing black only.
- 69 text/credit frames at identical times in both.
- No further copies exist among the 20 movies in the 100-135 s window (next-best similarity 0.24).

## Music

Neither movie carries audio; the opening theme is a BGM bank stream played over the movie. Which of the 96 `bgmNNN` streams is the opening theme remains **Unknown** (no title alignment exists).

## The contact-sheet misattribution

The early 1080p overview sheet showed flower tiles labelled `7246ccc0` and `11a14f85`; neither file contains the flower at any of the three sampled points (25/50/75 %), so the sheet's frame-to-file association is defective. The overview was generated with seek-based sampling and shared float buffers; the exact root cause was not pinned, but the defect is empirically confirmed (labels do not reproduce on decode). Corrected visual records now come from verified per-file decodes.

## Playable copies

`op-02bb6fe1.webm` and `op-8d817759.webm` in this folder (direct copies - the .bin files are already WebM).
