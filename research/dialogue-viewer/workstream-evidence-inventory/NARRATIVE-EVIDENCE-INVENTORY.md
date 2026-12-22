# Narrative evidence inventory - what is left to explore

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Scope:** the Fate/Samurai Remnant dialogue/text container (ARCH 170b1e1e.bin, 219,845,648 B) and its companion resources, as researched in `local-data\research\workstream-*` and the EDO verification records.
**Rule:** this is an inventory, not an investigation. No source below is (re)opened here; each classification cites the record that settled or left it open.

## A. Exhausted - settled, do not reopen

| Source | State | Settled by |
|---|---|---|
| Text container layout (ARCH index, 437 tables, record shapes 4-24 B, pointer detection) | Verified | dialogue README |
| Five language slots, line alignment (92,484 lines, non-pointer words identical) | Verified | dialogue README |
| Companion ID lists (12) and the KT polynomial-31 name hash | Verified | workstream C |
| Voice ID chain for ID-bearing groups (line -> event hash -> sound id -> descriptor -> Ogg granule) | Verified id equality; direction strongly supported | workstream D |
| Ogg stream inventory (23,157 streams, 48 kHz, 98.2 % mono) | Verified | workstream D |
| ADV block structure (195 rows, 30 blocks, 1:1, no TEV co-occurrence) | Verified structure; names Unknown | workstream ADV |
| STRTG as a narrative graph / strategy table | Eliminated - it is a KTSR audio bank with no edges | workstream P1 |
| `0xc955745d.file` as anything but the SCV audio bank | Eliminated | workstream P1 |
| Movie-table ordinal as a chronology | Not supported - coarse authoring order only | workstream P3 |
| Texinfo index join to the 602-entry character DB (tested families) | Bounded negative | workstream P2 |
| A 1:1 block-to-speaker column partition | Eliminated | workstream P2 |
| `.kts` as a sound format | Corrected - GSTK texture-slot tables | workstream D |

## B. Partially understood

| Source | Established | Still open |
|---|---|---|
| TEV ID semantics | major/minor/zzz grouping Verified; zzz steps with w4.lo | what major, minor, w0.hi, w4.lo mean |
| ID prefix families | TEV/ADV/SCV/STRTG are per-line voice/event families; BGM ids Verified | SP, SIV* families; prefix abbreviations |
| Dialogue u16 columns | censused; block-constant columns found | w2.lo/w3.lo meaning (speaker? portrait? cast entry?) |
| Movie table | 448 records, u32 non-decreasing in table order; 54/451 named | the u32 meaning; 397 unnamed movies |
| Character DB (602) | internal setting->model KTID graph Verified | what the 602 entries are; names blank |
| BGM | 96 ids Verified; streams mapped | title alignment; which BGM plays where |
| `.srsa` cue/state layer | counts, framing, cue->sound id | semantics - under investigation this phase (SABER) |
| G1A/G2A motion | G1A header partially mapped; camera opcode 102 decoded | bone/curve layout; no link to dialogue |
| G1E effect data | pointer graph Verified (L2) | parameter semantics; which cutscenes use which effects |
| kidsobjdb | 625,107 records parsed; object names for props; character text objects | most property semantics |

## C. Not yet investigated

| Source | Why it could matter | Entry cost |
|---|---|---|
| Chapter-title sprites in `texinfo` (`stl_chapter_XX_title`, Verified name) | chapter labels exist as images; never read | image extraction + OCR/reading |
| Readable executable sections (`.rdata`, `.data`) | only identifier-string and aligned-hash scans were done (0/excess hits); a UTF-16 Japanese label scan was never run | static string scan |
| Save files | story flags / chapter counters could exist; no save was found at the usual locations | locate the save, then static parse |
| The 397 movies without MV names | could be named from other tables | hash tests against remaining id spaces |
| The 3,252 Ogg streams with unknown event families | 14 % of all streams | same hash tests |
| `.rdb`/`.rdx` root tables | no name table found yet | format decode |
| SIV*, SIVCN etc. families | only sound-id overlap tested | reuse D scripts |
| Text objects beyond character names | may hold chapter/scene labels | read all 1,163 |
| Movie payload content | 448 WebM are video-only; frames were never read | video decode + reading |

## D. Requires direct observation of normal gameplay

These cannot be settled by more static analysis of the current data:

1. **Speaker identity per line** - the game's UI shows speaker name plates; no static field carries them.
2. **Route, branch and choice structure with conditions** - needs observed choices.
3. **Whether dialogue order matches playthrough order** - needs a played sequence.
4. **Which lines are optional or missable** - needs a played sequence.
5. **Chapter boundaries as experienced** - the sprite titles could corroborate, but only play confirms.
6. **When STRTG/SCV/ADV lines actually play** (voiced? in which scene?).
7. **A progress denominator** - depends on 1-5.

## Preliminary assessment (final one after this phase's concurrent investigations)

The static space is thinning: two of the strongest remaining leads (cue layer, character consolidation) are running now, and the not-yet-investigated list in C is mostly medium-cost with uncertain payoff. The chapter-title sprites and the save-file structure are the two cheapest static leads that could still produce labels. Speaker and route structure are in D - static analysis has already produced verified negatives for every tested field.

See `MANUAL-OBSERVATION-PROPOSAL.md` for the proposed observation design (not executed).
