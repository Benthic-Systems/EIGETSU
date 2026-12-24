# Story Mode research requirement - narrative dialogue during gameplay and combat

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Requirement source:** Story Mode must present narrative lines delivered during gameplay and combat, not only conventional dialogue scenes and cinematics. The Iori/Saber final confrontation is the motivating example.

## What is established (evidence labels per the project's evidence standards)

| Claim | Label | Evidence |
|---|---|---|
| Battle talk is the `BT` family, interleaved in the TEV dialogue group's companion list | Verified | workstream C: 730 BT strings inside the 13,000-row TEV list |
| BT rows are voiced like TEV rows | Verified counts | 730 BT lines: 94.7% carry a KTSR stream link (TEV 93.0%), ~3,050 s of voice total |
| BT has its own numbering (`BT##_##_###`) with 13 majors | Verified | this workstream |
| BT rows occupy one region of the list (rows 6456-7187), not per-scene interleaving | Verified | this workstream |
| Generic combat voice is a much larger shared ID space (SCV 6,449; SP 1,079; SIV* families) served by dedicated sound banks | Verified counts | workstreams C/D/F |
| BT = story battle dialogue and SCV/SP = generic barks | **Hypothesis** | volume and structure only (730 story-list ids vs 6,449 shared ids); no semantic reference exists |

## What is Unknown

- Speakers per line (no validated speaker field anywhere).
- Battle phases and their mapping to BT blocks (no phase field; BT major/minor only mirrors the event-ID scheme).
- Triggering conditions (no scenario bytecode was identified; cue/state layer has no scene references).
- Ordering beyond archive order (no timestamps).
- Which lines belong to the Iori/Saber final confrontation: no chapter-to-TEV mapping exists. Mention density is highest in TEV500 (88 lines naming Iori or Saber) and TEV600 (35), but that is not identification.

## What would resolve it

1. An event-script or flow table referencing BT ids (none decoded yet).
2. Runtime observation during the confrontation (deferred - requires the project owner authorization).
3. A chapter/route label source (still unknown).

## Proposed bounded tasks (not executed)

- T1: graph test - do BT ids share rows or streams with TEV ids of the same scene (co-occurrence in blocks)?
- T2: decode the remaining cue/state semantics for battle cues (audio side).
- T3: during an authorized observation session, log the final confrontation's battle phases and speaker plates (manual observation procedure already prepared).

## Acceptance criteria for Story Mode data

A battle-narrative entry is presentable only when it has: a line id, a verified source (BT or TEV), an evidence-labelled speaker (never invented), an ordering (archive or observed), and a context (chapter/phase) with its confidence. Until then it is shown as an unclassified battle line.
