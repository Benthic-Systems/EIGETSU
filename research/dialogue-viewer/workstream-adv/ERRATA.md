# ERRATA - Workstream ADV (review by the independent reviewer, applied 2026-12-22)

Original claims are quoted exactly; the reviewer's evidence and the applied correction follow. Nothing was silently rewritten: the affected scripts were changed and the JSON regenerated. Naming discipline is unchanged - no character name appears in a verified field, and ADV001 = Iori and ADV006 = Saber remain **UNKNOWN**.

## 1. Minor range
- **Original:** "Minors range 1..58." (FINDINGS.md section 1)
- **Reviewer evidence:** the actual maximum is 62 (ADV123 spans 58-62); A07-measurements.json already contains it.
- **Correction:** now "Minors range 1..62 (ADV123 spans 58-62)."

## 2. Absent major numbers
- **Original:** "30 distinct majors, 1..148 with 125 numbers absent ..."
- **Reviewer evidence:** the actual count is 118 (majors span 1..148 with 30 present).
- **Correction:** now "1..148 with 118 numbers absent".

## 3. "ADV = gameplay context" verdict
- **Original:** "ADV = gameplay context (script/scene block) | **STRONGLY SUPPORTED** (family level)" (FINDINGS.md section 5 and A09-verdicts.json).
- **Reviewer evidence:** contiguity, minor reuse and namespace confinement fit a one-speaker-per-block model equally well, so the verdict is not earned.
- **Correction:** downgraded to **HYPOTHESIS** (undetermined) in both FINDINGS.md and A09-verdicts.json, at the same level as the scene/script mapping. The structural facts (30 majors, contiguous blocks, 1:1 rows, no TEV co-occurrence) remain Verified.

## 4. "ADV006 is therefore not Iori"
- **Original:** "ADV006 is therefore **not Iori**." (FINDINGS.md section 4) and "it does exclude Iori as the ADV006 speaker" (A09-verdicts.json).
- **Reviewer evidence:** only 6 of 19 ADV006 lines actually name Iori, and the block-level conclusion assumes one speaker per block - the very thing that is unknown.
- **Correction:** narrowed to the 6 named lines ("those lines cannot be spoken by Iori") and the block-level reading is explicitly stated as conditional on the one-speaker hypothesis, in both files.

## 5. Kanji-only name scan
- **Original:** A05-content-clues.json reported no names for ADV006, because the scan list held only kanji forms (e.g. [game text]) and missed katakana mentions ([game text]).
- **Reviewer evidence:** the name counts are kanji-only; FINDINGS already reported the katakana mentions correctly, but the artifact alone would mislead.
- **Correction:** A05-content-clues.cjs now scans kanji, katakana and mixed forms ([game text], [game text], [game text], [game text], servant classes, ...) and the JSON was regenerated; ADV006 now reports {"[game text]": 6} and ADV001 still reports no names.

## 12. ADV006 summary row wording (final review)
- **Original:** "| ADV006 = Saber | **UNKNOWN** | Content excludes Iori (speaker addresses him) and fits a companion, but cannot pick Saber over other companions ... |" (FINDINGS.md section 5).
- **Reviewer evidence:** the row lacked the 6-of-19 qualifier used in section 4 and A09, and the block-level conclusion assumes one speaker per block.
- **Correction:** the row now reads "On 6 of 19 ADV006 lines the speaker addresses Iori by name, so those lines cannot be Iori; extending that to the whole block is conditional on the one-speaker hypothesis." The verdict stays **UNKNOWN**.

## Files changed
- `FINDINGS.md` (sections 1, 4, 5, deliverables)
- `A05-content-clues.cjs`, `A05-content-clues.json` (regenerated)
- `A09-verdicts.cjs`, `A09-verdicts.json` (regenerated)
- `ERRATA.md` (this file)
