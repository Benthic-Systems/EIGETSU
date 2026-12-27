# Workstream - character association consolidation

**Assignment:** bounded research assignment (read-only).
**Date:** 2026-12-22
**Author:** EIGETSU research
**Research root:** <RESEARCH_ROOT>/ (git-ignored - nothing committed or published)
**Deliverables:** CHARACTER-ASSOCIATIONS.md, character-associations.json, README.md

## Sources read

All pre-existing and read-only:

- workstream-p2-speaker: FINDINGS.md, ERRATA.md, P01-u16-columns.json, P02-texinfo-db-join.json, P03-db-object-join.json
- workstream-d: findings.md, inventory-summary.md (and, for spot confirmation of cited facts, name-table-index.txt, name-hits.txt, text-objects.json)
- workstream-adv: FINDINGS.md, ERRATA.md
- <PROJECT_WORKSPACE>/verification/character-names-hunt-2026-12-20.md

## Method

Read-only documentation consolidation. I read the findings, errata and JSON artifacts above and restated the relationships they already record. I did not re-read the game container or the extraction, did not rerun any join (the failed name-hash, sprite-string and 9,030-pattern joins were not repeated), and did not start a new speaker-column investigation. The only writes are the three files in this folder.

## Rule applied

- A character reference is preserved as a reference (name-table slot, texinfo index, DB object) - never as a speaker.
- No character name is written as the speaker of a dialogue line.
- Every row carries one of the four labels: Verified / Strongly supported / Hypothesis / Unknown.
- Where a premise was corrected during research, the corrected fact is recorded (below), not the original briefing.

## Corrected premises recorded

- Record 29 does not contain a 602-entry model array. It holds CharacterKeyHashArray (602), CharacterSettingObjectNameHashArray (602) and CharacterNameArray (602 UTF-16 spaces); the 602 model values are single-row CharacterModelNameHash columns spread over the corpus.
- There is no CH companion list (nor BT, MV or NR five-copy lists). The 12 five-copy lists are ADV, TEV, SP, SCV, SIV*, STRTG; BT strings occur inside the TEV list and MV00_03 in table 21231.
- "ADV = gameplay context" was downgraded from Strongly supported to Hypothesis.
- w3.hi is a weak block signal (permutation p=1e-4 under the stated null), not a coincidence.
- Shared block-constant values argue against a distinct 1:1 block -> speaker mapping only - not against one speaker per block, since a speaker can recur.
- "ADV006 is therefore not Iori" is narrowed to the 6 of 19 ADV006 lines that address Iori by name; the block-level reading is conditional on the one-speaker hypothesis.
- The A05 content-clue scan was kanji-only and missed katakana; it was regenerated and ADV006 reports six matches.
- ADV minors range 1..62 (ADV123 spans 58-62); 118 major numbers are absent.
- .kts is a GSTK texture-slot table, not a sound format.

## Files

- CHARACTER-ASSOCIATIONS.md - the consolidated relationship table (15 rows) and the compact summary.
- character-associations.json - the same table, machine-readable.

## Summary

See section 4 of CHARACTER-ASSOCIATIONS.md: the strongest character reference is name table 21247 (texinfo indices land on it 48/49, Strongly supported); the weakest hypothesis is w2.lo/w3.lo -> 21247 as a speaker index; turning any of it into a speaker association needs an independent ground truth (speaker field with two signals, CH-style list joined to ADV/TEV IDs, runtime labels, or OCR of texinfo name plates plus an index -> dialogue link) and proof of the one-speaker-per-block assumption.
