# ERRATA - Workstream chapter sprites (review by the independent reviewer, applied 2026-12-22)

Original claims are quoted exactly; the reviewer's correction follows. Nothing was silently rewritten.

## 1. Copy-count arithmetic
- **Original:** "22 names x 11 + 2 x 10 + 2 x 20 = 278 records".
- **Reviewer evidence:** the distribution is 18 names x 11, 4 x 10, 2 x 20.
- **Correction:** arithmetic line corrected.

## 2. stl_chapter_00_num English
- **Original:** `"en": "Chapter 1"` with note "EN uses an Arabic numeral here but Roman numerals for later chapters".
- **Reviewer evidence:** the image reads "Chapter I"; the note had the direction backwards.
- **Correction:** `"en": "Chapter I"`; note now says EN uses Roman numerals (Chapter I, II, III ...).

## 3. Chapter-index mapping in the Unknowns
- **Original:** the chapter-index -> TEV/dialogue mapping was disclaimed in the text but absent from section 7's Unknowns.
- **Correction:** added "| Chapter index -> TEV major / dialogue block / route / story position | Unknown - no mapping established; XX is a UI chapter-card index only |" so the negative travels with the record.

## 4. Sibling names
- **Original:** "105 distinct movie-thumbnail names" and 6 icon names.
- **Reviewer evidence:** 94 distinct `stl_mov_DLC_*` names; 9 icon names (also `icon_map_dst_sub`, `icon_keyboard_hyphen`, `icon_keyboard_num_hyphen`).
- **Correction:** counts and list corrected.

## 5. BC7 atlas (Info)
- The BC7 atlas holds three textures; the third is not used by chapter records. Noted in the record.

**Status after correction:** the chapter-card labels are Verified sprite text; they establish no TEV, dialogue, route or story mapping.
