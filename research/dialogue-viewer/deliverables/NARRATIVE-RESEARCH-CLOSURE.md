# Narrative reconstruction - research closure

**Date:** 2026-12-22 · **Author:** EIGETSU research

## Established findings

- Text container: ARCH layout, 437 text tables, five aligned language slots (92,484 lines), stable line IDs - Verified.
- Companion ID lists (12) and the KT polynomial-31 name hash - Verified.
- Voice ID chain for ID-bearing groups (line -> event hash -> sound id -> descriptor -> Ogg granule) - Verified id equality; direction strongly supported. Ogg streams decode.
- BGM: 96 ids Verified; movie MV names 54/451 Verified; ADV block structure Verified.
- Character assets: texinfo index space -> name table 21247 (Strongly supported); 602-entry DB -> kidsobjdb KTIDs (Verified); no dialogue -> character link (Verified negative).
- Cue layer = audio parameter set + 1:1 sound lookup; state containers = BGM parameter tables - Verified, no narrative references.
- Movie-table ordinal = coarse authoring order (rho 0.81), not chronology.
- STRTG = per-line voice/event family in an audio bank; no graph.
- Chapter-card titles: 278 texinfo sprites (24 names, 4 languages) - Verified sprite text; the XX index is a UI chapter-card index only, with no mapping to dialogue.

## Closed investigations

STRTG narrative graph; `0x590f6c1f` strategy table; movie ordinal as chronology; texinfo -> 602-DB join (tested families); 1:1 speaker-column partition; cue/state narrative references; character association consolidation. Each ended with a verified result or a documented bounded negative.

## Deferred investigations

- Executable label scan (UTF-16) - explicitly deferred.
- Node-tree parameter semantics (volume/envelope/loop/ducking) - audio, not narrative.
- 397 unnamed movies; 3,252 unknown stream event families; SIV* family meanings; `.rdb`/`.rdx` tables; G1E parameter semantics.
- Chapter labels from texinfo sprites: final bounded sweep complete - 278 chapter-card sprites, 24 names, titles recovered in JP/EN/KO/ZH for chapters 00-05, 06 (final chapter) and 07 (DLC/record fragments). Verified sprite text; there is no chapter-to-TEV/dialogue/route mapping.
- Save metadata: final bounded sweep complete - the save container is protected and high-entropy; no readable chapter/route/progress identifiers exist statically (Verified).

## Questions requiring gameplay observation

Speaker identity per line; route/branch/choice structure; true play order; optional/missable lines; chapter boundaries as experienced; progress denominator. See `workstream-evidence-inventory\MANUAL-OBSERVATION-PROCEDURE.md` (prepared, not authorized).

## Application development no longer blocked

- **Reader Mode** - formally independent; all its data dependencies are resolved (see `deliverables\READER-MODE-PROPOSAL.md`).
- **Story Mode** - the visual/navigation shell can proceed without narrative associations (see `deliverables\STORY-MODE-INDEPENDENT-WORK.md`).
- **Hosted dialogue Phase 1** - complete and merged.
- **Voice badges** - can use verified ID links today, never speakers.

Blocked on observation: speaker labels, chapter labels, route/choice navigation, progress.
