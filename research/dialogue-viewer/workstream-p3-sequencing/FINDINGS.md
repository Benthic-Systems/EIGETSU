# Workstream P3 - Narrative sequencing: movie-table ordinals vs TEV major blocks

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Mode:** read-only analysis of existing workstream deliverables; no game process, no instrumentation.
**Deliverables:** this file, `p3-sequencing.cjs`, `p3-sequencing.json`.

Evidence labels: **Verified** = reproduced directly from the data; **Strongly supported** = consistent multi-way evidence, interpretation not proven; **Hypothesis** = plausible, not confirmed; **Unknown** = no reliable identification.

## 1. Inputs (reused, not re-collected)

- `workstream-f\movie-values.json` - 448 movie-table rows `{off, id, value, mv, file, duration, ...}`; `mv` is the KT-hash-verified MV scene name (54 named movies).
- `workstream-c\09-tev-blocks.json` - TEV blocks `{major, minor, rows, lines, zzz, w0hi, w4lo}`.
- Workstream F findings: the movie table is 448 8-byte records `{movie id, u32}`; the first 94 story movies carry ordinals increasing one per record in MV order; 273 records carry 0; tail blocks are constant 1536/1792/2048.

## 2. Method

MV names share TEV's `<major>_<minor>` numbering shape. For every named movie I looked up the TEV block with the same `major_minor` and compared the movie's u32 ordinal with the block's first archive row (Spearman rank correlation, pairwise inversions, per-major checks, duplicate values). No association rests on proximity alone: the MV names are hash-verified, and the block alignment is a same-key join.

## 3. Results

### 3.1 Block alignment (Verified)

- **47 of 54** named movies have a TEV block with the same `major_minor`; 7 have none: `MV03_03, MV06_02, MV06_03, MV08_05, MV08_06, MV501_00, MV601_00`.
- This is a same-key structural correspondence, not a semantic claim: it shows MV scene names and TEV IDs share one event-family numbering.

### 3.2 Order agreement (Strongly supported as a coarse relation)

| Test | Value |
|---|---|
| Spearman(ordinal, TEV block first row), all 47 aligned | **0.831** |
| Spearman(ordinal, TEV block first row), 45 story-range aligned | **0.807** |
| Spearman(ordinal, TEV major first row), 45 story-range aligned | **0.755** |

Within one TEV major, the ordinal never violates the minor order (**0** per-major violations). The overall order agreement is therefore real but coarse.

### 3.3 Inversions and exceptions (Verified)

- **89 pairwise inversions** among the 45 aligned story-range pairs, dominated by `MV00_08` (ordinal 47), `MV00_09` (48) and `MV02_04` (52): these sit late in the movie table but early in the TEV blocks (TEV00 rows 350-423, TEV02 row 1424).
- The ordinal is **not unique**: 1536 appears on 43 rows, 1792 on 17, 2048 on 34 (the tail blocks); named non-story movies carry 1943 (`MV500_00`) and 2201 (`MV600_00`).
- 77 rows carry values in 4..97 (27 of them unnamed); the range is not fully contiguous.

## 4. Verdicts

| Claim | Verdict | Basis |
|---|---|---|
| The movie-table u32 is a per-movie chronological anchor | **Not supported** | Non-unique values, 89 inversions vs TEV order, and the ordinal order itself is a table order |
| The movie table and TEV blocks were authored in one common sequence | **Strongly supported** | rho 0.81 over independent tables; 0 per-major violations |
| The ordinal establishes story chronology | **Unknown** | TEV archive order is itself not proven chronology (Workstream C); correlation cannot settle direction or meaning |
| Route-dependent ordering | **Unknown** | No route field exists in any decoded record; cannot be tested from this data |
| Repeated events | **Unknown** | 54 named movies are unique names; no repetition among named rows; the 273 zero-ordinal rows are unnamed |

**Hypothesis (unverified):** the table was appended in authoring order and later extended for alternate or optional scenes (`MV00_08/09` are the clearest candidates), which would explain the inversions without contradicting the coarse agreement.

## 5. What would settle it

1. A verified chapter/route label source (P1 STRTG decode may provide one).
2. Runtime observation of the movie flow (not authorized).
3. Event scripts that order movies (none identified; Workstream F found no decoded script).

No additional analysis of this table is expected to be productive: the ordinal lead is exhausted at "coarse authoring order, not chronology".
