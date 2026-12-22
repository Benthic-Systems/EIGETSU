# ERRATA - Workstream E (review by the independent reviewer, applied 2026-12-22)

Original claims are quoted exactly; the reviewer's evidence and the applied correction follow. Nothing was silently rewritten: the catalogue was regenerated from `E09-catalogue.cjs`, which now implements the corrections, and the verification numbers are reproduced by `E14-verify-review.cjs`.

Headline results that reproduced and were kept: 246 catalogue entries, 62,143 dialogue-group lines, 7,725 Japanese-without-English lines, 1,288 exact Japanese duplicate groups, 92 developer strings. The classification policy is unchanged.

## 1. Top-level eventId
- **Original:** `FEASIBILITY.md` data model lists `eventId` as a field of every entry, but no catalogue entry had it at top level (`metadata.eventId` existed in 136 entries, non-null in 22).
- **Reviewer evidence:** eventId absent at top level in all 246 entries; metadata.eventId in 136, non-null 22 (reproduced by E14-verify-review.cjs: 0 / 136 / 22 before the fix).
- **Correction:** `base()` now always emits `eventId` (null when unknown) and entries with a known identifier set it. After regeneration: 246/246 entries have the field, 21 non-null (11 alternate-text + 10 group summaries).

## 2. Duplicate catalogue IDs
- **Original:** 12 duplicated IDs, `dev/22443/325-331` and `dev/22450/914-918`, each appearing as a Japanese-only entry and an English+Korean+Chinese entry for the same row.
- **Reviewer evidence:** same (reproduced: 12 duplicate ids before the fix).
- **Correction:** a post-pass appends a language-signature suffix (e.g. `.ja`, `.en-ko-zh-Hans-zh-Hant`) when a base ID repeats. After regeneration: 246 unique IDs for 246 entries.

## 3. otherLanguagesPresent
- **Original:** five UNTRANSLATED group summaries had `translations.otherLanguagesPresent: false`.
- **Reviewer evidence:** groups 19436 (112 lines have zh-Hans), 19706 (1), 20024 (2), 20398 (1), 22419 (2). Reproduced: these groups have Korean/Chinese text (19436 has zh-Hans and zh-Hant on all 195 lines and Korean on 83; the 112 Japanese-without-English lines all have Chinese).
- **Correction:** the flag is now measured from the ko / zh-Hans / zh-Hant columns; it is true for these groups, and `metadata.otherLanguageLines` gives the counts.

## 4. "7,725 Japanese-only"
- **Original:** "Japanese non-empty with English empty: **7,725** lines (UNTRANSLATED)."
- **Reviewer evidence:** strictly Japanese-only is 7,607; 7,725 is Japanese present with English empty, and 118 of those also have Korean and/or Chinese.
- **Correction:** relabelled "Japanese without English"; the report now gives 7,725 and 7,607 explicitly (reproduced exactly).

## 5. "English non-empty with Japanese empty: 8 lines"
- **Original:** "English non-empty with Japanese empty: 8 lines, e.g. 22419/501 ..."
- **Reviewer evidence:** this misreads E01's enWithoutJa field, which counted any other language. The correct count is 1 line (22419/501). The 8 are lines with Japanese empty and some OTHER language non-empty (masks 4/16/24/28/30).
- **Correction:** the report now says 1 English-without-Japanese line and separately 8 lines with Japanese empty but Korean/Chinese present (reproduced: 1 and 8).

## 6. TEV "ordering artifact"
- **Original:** "They are evidence that the list order is not authoritative, not evidence of unused content."
- **Reviewer evidence:** only the 50 list/hash disagreements are verified; 48 of the 50 named IDs do occur in the list (mostly at offsets -63/-62) and 2 do not.
- **Correction:** restated as an ordering-artifact **hypothesis**, not a proven disposition. Verified detail (E14-verify-review.cjs): 48 named IDs present (offsets -63 x17, -62 x14, then scattered), 2 absent (SCV03006, SCV03246 - the cross-family coincidences).

## 7. unreferenced/22458 classification
- **Original:** entry `unreferenced/22458` classified POTENTIALLY UNUSED, while FINDINGS section 2 said the same 50 TEV IDs are not evidence of unused content; its metadata omitted the mismatch fact.
- **Reviewer evidence:** the internal contradiction and the missing mismatch evidence.
- **Correction:** reclassified to **UNKNOWN**; metadata now records 50 mismatch rows, 48 named IDs found elsewhere in the list (typical offset -63/-62), and the 2 absent SCV names. The other three unreferenced lists (SCV 7, SIVA 5, SIV 13) stay POTENTIALLY UNUSED. Resulting counts: POTENTIALLY UNUSED 109 (was 110), UNKNOWN 107 (was 106).

## 8. Stale Workstream D notes
- **Original:** FINDINGS section 7 and FEASIBILITY section 2 said Workstream D "has scripts and intermediate outputs ... but no findings document".
- **Reviewer evidence:** `workstream-d\findings.md` now exists.
- **Correction:** both notes updated. D's findings say sound links are Strongly supported and speaker identity is Unknown; voice claims remain unverified in Workstream E.

## Residual nits (second review, the independent reviewer, confirmed)

### 9. Stale Workstream D note in the contradictions list
- **Original:** "Workstream D has no findings document yet; voice-dependent items are marked Unknown, not guessed." (FINDINGS.md, Contradictions and caveats)
- **Reviewer evidence:** `workstream-d\findings.md` exists.
- **Correction:** the line now states that D's findings document exists and that voice-dependent items here are still Unknown.

### 10. crosswork/21470/1570 eventId disagreement
- **Original:** the entry had `metadata.eventId = SCV01433` but a null top-level `eventId` - the only top/metadata disagreement.
- **Reviewer evidence:** as stated.
- **Correction:** the cross-work entries now set the top-level `eventId` from the attached identifier; after regeneration there are 0 top/metadata disagreements and 22 entries with a non-null eventId.

### 11. Mask 30 parenthetical
- **Original:** "8 lines have Japanese empty while some *other* language is non-empty (masks 4/16/24/28/30: Korean and/or Chinese only)."
- **Reviewer evidence:** mask 30 includes English (the single English line is part of the 8).
- **Correction:** the parenthetical now reads "Korean and/or Chinese only, except mask 30, which also has English and is the single English line counted above."

## Files changed
- `E09-catalogue.cjs` (generator: eventId, unique IDs, measured other-language flag, TEV list reclassification)
- `E09-catalogue.jsonl` (regenerated: 246 entries, 246 unique IDs)
- `FINDINGS.md` (sections 1, 2, 7, catalogue summary table, deliverables, contradictions list, mask parenthetical)
- `FEASIBILITY.md` (section 2 voice row)
- `ERRATA.md` (this file)
- `E14-verify-review.cjs` (new: reproduces the reviewer's numbers)
