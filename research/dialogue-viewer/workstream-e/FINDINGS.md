# Workstream E - Hidden, unused and alternate dialogue (Fate/Samurai Remnant)

Research folder: `<RESEARCH_ROOT>\workstream-e\` (git-ignored).
Read-only on the game install and the repository. All numbers are produced by the scripts in this folder (`commands.md`).

## Confidence rules

- **Verified**: the fact is reproduced directly from bytes or fields by a script.
- **Strongly supported**: several independent signals, or a statistic far from its chance baseline.
- **Hypothesis**: plausible reading, not proven.
- **Unknown**: no evidence.

Classification vocabulary for catalogue entries: `CONFIRMED UNUSED`, `POTENTIALLY UNUSED`, `UNTRANSLATED`, `LEGITIMATELY HIDDEN`, `UNKNOWN`.
**Applied rule: missing translations or unidentified references alone are never proof that content was cut.** Every entry carries this rule; no entry is labelled CONFIRMED UNUSED without runtime or code-path evidence, which this research does not have.

## Catalogue summary (E09-catalogue.jsonl, 246 entries)

| classification | entries | what they are |
|---|---|---|
| CONFIRMED UNUSED | 0 | nothing meets the bar |
| POTENTIALLY UNUSED | 109 | 92 debug/developer strings, 11 IDs attached to differing text, 3 unreferenced ID lists (SCV/SIVA/SIV), 3 all-empty groups |
| UNTRANSLATED | 30 | group summaries covering all 7,725 Japanese-without-English lines |
| LEGITIMATELY HIDDEN | 0 | no bonus/easter-egg content could be verified as intentional |
| UNKNOWN | 107 | 48 TEV sequence gaps, 55 row runs without identifiers, 3 cross-work name candidates, 1 unreferenced TEV list (ordering artifact, disposition unproven) |

## 1. Japanese-only and partially untranslated dialogue

**Verified** (E01): 62,143 lines in five-member dialogue groups. Emptiness per language: ja 25,356, en 33,080, ko 33,074, zh-Hans 32,962, zh-Hant 32,957. Presence patterns: all five 29,057; none 25,348; Japanese only 7,607; Japanese + both Chinese 112; Japanese + Korean + both Chinese 6; and a few single lines.
- **Japanese without English** (Japanese present, English empty): **7,725** lines (UNTRANSLATED). Strictly Japanese-only (no Korean or Chinese either) is **7,607**; the remaining 118 also have Korean and/or Chinese text. Largest groups: 21393 (1,358), 21530 (951), 21505 (867), 21515 (819), 21520 (712), 22443 (671), 21231 (464), 21510 (438), 21535 (312), 22450 (309), 21236 (286), 19436 (112).
- **English non-empty with Japanese empty: 1 line** (22419/501), a printf template (`[s1]%s[s0]%s`), not dialogue. 8 lines have Japanese empty while some *other* language is non-empty (masks 4/16/24/28/30: Korean and/or Chinese only, except mask 30, which also has English and is the single English line counted above).
- These are untranslated placeholders, not evidence of cut content: the rows are present in all five language tables and differ only by empty strings (alignment evidence in README). They stay **UNTRANSLATED**.

## 2. Orphaned or unreferenced identifiers

**Verified** (E02, E11): every distinct identifier in every companion list was checked against every non-pointer record word of every dialogue table.
- Unreferenced IDs: TEV **50**, SCV **7**, SIVA **5**, SIV **13**; all other families 0.
- The 50 unreferenced TEV IDs are **exactly** the 50 list strings at rows where the record hash names a different ID (set equality checked). This is consistent with an **ordering-artifact hypothesis**, not a proven disposition: 48 of the 50 hash-named IDs do occur in the same list (mostly 62-63 rows earlier), while 2 name SCV IDs absent from the list (cross-family coincidences). The catalogue entry is UNKNOWN for this reason.
- The 5 SIVA and 13 SIV unreferenced IDs are all in block 069 (`SIVA069_*`, `SIV069_*`) - a candidate unused group, but no proof.
- Rows without an identifier in companion groups: TEV group 402 of 13,000 (23 runs, all rows with ID `0` and empty text), MV/SP/NR/CH group 50 of 1,141, SCV group 3,558 of 10,005, STRTG group 92 of 915. All other companion groups have 0.

## 3. Unusual identifier families

**Verified** (E03): all 17 families have exactly one shape each (`TEV#_#_#`, `BT#_#_#`, `ADV#_#`, `MV#_#_#`, `CH#_#_#`, `SP#_#_#`, `NR#_#`, `SCV#`, `STRTG#`, `SIV*#_#`). Anomalies are in content, not shape:
- The 13,000-row list mixes TEV (11,868), BT (730) and `0` (402); the 1,141-row list mixes MV 790, SP 168, NR 82, CH 51.
- Duplicated IDs in the raw lists: TEV 209 (max 19), CH 12 (max 2), SCV 16 (max 7).
- SCV serials 0..6511 with **110 missing** (block 4119-4199 plus scattered singles). STRTG 0..822 is complete.

## 4. Missing sequences and unused event groups

**Verified** (E03/E04, E10):
- 33 TEV majors with numeric gaps: 8->100, 108->200, 203->302, 302->400, 406->444, 444->500, 500->600. These are allocation gaps in a naming scheme, not proof of missing events.
- 159 minor gaps inside majors and 48 zzz gaps inside minors (e.g. 2_13 has 22 values 0..21 with one missing).
- Three all-empty five-member groups: 20133 (1,000 lines), 20490 (101), 21225 (401) - tables whose strings are all empty.
- Groups with no attached IDs: the all-empty tables above plus every group without a companion list (the majority; see E02-orphans.json for the full list).

## 5. Duplicate and alternate versions

**Verified** (E05, E05b): across 62,143 rows - 1,288 groups of exactly identical Japanese text (10,797 rows, largest 5,191 rows); 1,276 identical English groups; after removing control tags 1,273 near-identical Japanese groups (5,443 rows), of which 69 differ only by tags (e.g. furigana markers). 460 exact Japanese groups span different dialogue groups; 542 have different (or absent) IDs.
- 11 identifiers are attached to rows with differing text. Examples: an ID on one row with text and one empty row; the same Japanese line with two different English translations; the same line once with ruby tags and once without. These are translation/ruby variants or reuse of a shared event ID - **POTENTIALLY UNUSED** for the alternate variant, never CONFIRMED UNUSED.

## 6. Developer test strings and debugging remnants

**Verified** (E06, E09): 92 distinct strings matching developer markers, in groups 22450 (71), 22443 (19), 21231 (1, the literal `dummy`), 19719 (1). Samples (short): `[Debug] output motions in use`, `[game text]`, `[game text]ASSERT[game text]`, `dummy`. They are real shipped text, probably for debug menus; reachability in the retail build is unknown, so they are **POTENTIALLY UNUSED**, not CONFIRMED UNUSED.

## 7. Potentially unused voice recordings

**Unknown.** The only fact this research established is the ID reference counts in section 2 (SCV 7, SIVA 5, SIV 13 unreferenced identifiers). Whether SCV/SIV identifiers are voice recordings cannot be decided from the text container. Workstream D's `findings.md` now exists (speaker identity is Unknown there; sound links are Strongly supported); no voice-dependent claim is made here and the identifiers stay Unknown for voice. The identifiers are catalogued as POTENTIALLY UNUSED with the voice meaning Unknown.

## 8. Hidden events, easter eggs and references to other Fate works

**Verified** (E08): no occurrences of distinctive names from other Fate works (Gilgamesh, Emiya, Artoria, Mash, Da Vinci, Tsukihime, FGO/Grand Order, Atlantis, Olympus, Hollow). Universe terms are common in this game itself (Servant 287, Master 342, Saber 776, [game text] 198 ...), so they are not cross-work evidence.
- `[game text]` appears on 3 lines in 3 groups (one is a quest objective phrasing). It is a Fate-franchise name from outside this game's core cast, but the context does not decide whether it is a cameo, a DLC opponent or a historical mention: **UNKNOWN** (3 catalogue entries).
- `[game text]` (10 lines) and `[game text]` (6 lines) are used in the game's own text (one line jokes about the Grail War and then corrects to the in-game ritual name): **Hypothesis** at most, not a verified cross-work reference.
- No verified easter egg. The debug text (section 6) is the closest thing to hidden content.

## Contradictions and caveats preserved

- README collection counts (31,595 entries, 21,951 identifier-bearing) reproduce exactly (E13-collection-counts.cjs: 31,595 and 21,951). Bare-number placeholder rows: 5,193 by my trim-based rule vs 5,191 in the README (the README counts bare numbers only; my rule also drops whitespace-only rows, of which there are 2).
- `w4.lo` is 1:1 with IDs when IDs are read from list position, but 39 hash-named TEV IDs have several values (Workstream C).
- Workstream D's findings document now exists (`workstream-d\findings.md`); voice-dependent items in this report are still marked Unknown, not guessed.

## Unknowns

Chapter/scene names, speaker, voice links, route/ending structure, which lines are optional content, and the meaning of every ID prefix and TEV field remain **Unknown**. No content in this container is CONFIRMED UNUSED on the current evidence.

## Deliverables

- `FINDINGS.md` (this file)
- `E09-catalogue.jsonl` - 246 evidence-graded catalogue entries
- `E01-languages.json`, `E02-orphans.json`, `E03-E04-ids.json`, `E05-duplicates.json`
- `FEASIBILITY.md` - EIGETSU Dialogue Research mode assessment
- `commands.md` - scripts and exact commands
- `ERRATA.md` - reviewer corrections applied to this report and the catalogue (nothing silently rewritten)
