# Subtitle matching method - observed gameplay vs extracted BT/TEV records

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Tool:** `subtitle-matcher.mjs` (validated by `--selftest`).

## Purpose

A targeted method to take observed gameplay subtitles (text, timestamp, speaker plate, scene context) and identify the exact dialogue line IDs in the extracted records, so observed sessions can later anchor battle groups, surrounding story events and chapter sequences.

## Inputs

- Observation record (JSONL), one per subtitle: `{ t, text, speaker?, scene?, phase?, choice? }` - timestamp seconds, the subtitle text exactly as displayed, the speaker name plate if visible, the scene/phase context, and the chosen option for choices.
- Reference corpus: all five-member, non-ID-list dialogue lines (62,143) with five language columns and attached event IDs, built from the container at match time.

## Matching pipeline (each stage only runs if the previous found nothing)

1. **Exact**: the raw text equals a stored language string.
2. **Normalized**: control tags (`<wait>`, `^50`) removed, NFKC, lowercase, whitespace collapsed.
3. **Normalized without punctuation**: additionally strips punctuation and symbols.
4. **Bounded fuzzy**: shared 4-gram ratio >= 0.80 over candidates sharing the first token; reported with its ratio.

Every candidate keeps: line ID, event ID (TEV/BT/SCV/...), group, row, language, and the match class.

## Confidence classes

| Class | Meaning |
|---|---|
| `exact` | one line matches the raw text - Verified identity |
| `normalized` | one line matches after normalization - Strongly supported identity |
| `ambiguous` | several lines share the text (duplicate lines exist: 1,288 duplicate Japanese groups were catalogued) - resolve with the surrounding lines, stream links or the observation order, never by picking one silently |
| `no-match` | the observed text is not in the extracted corpus (cut line, transcription error, or a language/UI string outside the dialogue corpus) |

## What confirmed matches can establish

- **Line identity** (exact/normalized) - anchors the line's group and archive row.
- **Battle group**: a matched BT line names its BT major/minor; a matched TEV line names its TEV block.
- **Surrounding story events**: lines observed immediately before/after a match within the same session can be linked by time proximity and group adjacency - observed co-occurrence (Strongly supported), not a verified event graph.
- **Chapter sequences**: NOT established - there is still no chapter-to-TEV mapping, so a match cannot yet place a line in a chapter. It can only record the observed chapter title screen if the session logs it.

## BT/TEV structural facts (bounded, this phase)

- BT: 730 lines, 94.7% voiced, 13 majors, rows 6456-7187 of the TEV list.
- Sound banks: [["0x0f901fd5.file",691],["(none)",39]] (BT), [["0xe43e617e.file",5968],["0x6a2ef293.file",2591],["0x937ed714.file",1240],["0xbccebb95.file",1235]] (TEV); 2 vs 6 distinct banks.
- BT voice is concentrated in its own bank (`0x0f901fd5.file`: 691 of 730 linked lines) while TEV voice spans 6 banks (led by `0xe43e617e.file`). BT is structurally a distinct voice subsystem (Verified counts).

## Case study - final Iori vs Saber confrontation

**Design (not yet executed - needs an observation session):**
1. Record every subtitle with timestamp, speaker plate, scene, and battle phase (start / phase change / end) during the confrontation.
2. Run the matcher; ambiguous lines are resolved with the next/previous observed lines (the session is sequential).
3. Anchors recovered: BT majors of battle lines, TEV blocks of story lines, and the observed order between them.
4. Chapter placement is recorded only from the game's own title screens, never inferred from TEV numbering.

**What would confirm a relationship:** a matched BT line followed (by timestamp and row adjacency) by matched TEV lines from one TEV block, repeated across sessions.
**What would refute it:** matched lines from unrelated blocks interleaved, or no BT lines in the confrontation.

**Conditional-line caveat:** one playthrough shows one branch. Absence of a line in a recording never proves it is unused; the catalogue must record only what was observed (positive evidence), with the session and branch context.

## Validation

`node subtitle-matcher.mjs --selftest 200`: 200 queries from the real corpus (70% en, 30% ja; exact / punctuation-stripped / tag-mangled variants) - 30 exact, 53 normalized, 13 ambiguous, 0 wrong, 0 unmatched. The ambiguity is expected (duplicate lines) and is reported, never silently resolved.
