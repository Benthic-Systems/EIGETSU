# Untranslated and potentially unused dialogue - targeted audit

**Date:** 2026-12-22 · **Author:** EIGETSU research

## 1. The 7,725 Japanese-without-English lines, reconciled by family

Every figure comes from workstream E's mask census (62,143 five-member dialogue lines) and the companion-list map.

| Family | Lines |
|---|---:|
| SIV* script-variable groups (21505/21515/21520/21510/21530/21535/21525/22241) | 4,133 |
| Unknown groups (21393 and others) - sampled text is template keys such as \`[game text]_042\` | 1,710 |
| Developer strings (22443, 22450) | 980 |
| Mixed name list (21231) | 464 |
| MV/SP/NR/CH list (21236) | 286 |
| ADV speech (19436) | 112 |
| TEV/BT main (20077) | 40 |
| STRTG | 6 |

Additionally, ~5,191 of the 7,725 rows are literal bare numbers ("0") - placeholders, not text.

**Conclusion:** of 7,725 Japanese-without-English lines, only **152 are narrative-adjacent** (ADV 112 + TEV 40). The rest are technical strings, template keys, list names or bare numbers. This is not evidence of cut content.

## 2. English slots retaining Japanese text

Full-container scan of all 62,143 English slots for kana: **0**. Bounded: kanji-only strings would be indistinguishable from Chinese text and were not counted separately.

## 3. Lines present in Japanese but absent from other language tables

Mask census: ja only 7,607; ja+zh-Hans+zh-Hant 112; ja+ko+zh-Hans+zh-Hant 6 (= 7,725). Every Japanese-without-English line is also Korean-empty; the 118 exceptions carry Chinese.

## 4. Voiced dialogue without English subtitles

- TEV group: 11,726 voiced rows have English; **1** voiced row has none.
- ADV group: all 195 rows link to Ogg streams; 112 of them have empty English (the training lines in section 5).

## 5. Genuine untranslated character lines (the interesting findings)

ADV group 19436 (speech busts; every row voiced, 179 uniquely linked):
- \`fatesr/170b1e1e.bin/19436/0000\` **ADV001_001** [game text]……[game text] -> "Power surges through me..." (voiced)
- \`fatesr/170b1e1e.bin/19436/0001\` **ADV001_002** [game text] -> "This is going well."
- \`fatesr/170b1e1e.bin/19436/0002\` **ADV001_003** [game text] -> "The training paid off."
- \`fatesr/170b1e1e.bin/19436/0003\` **ADV001_004** [game text] -> "Let's begin."
- \`fatesr/170b1e1e.bin/19436/0004\` **ADV001_005** [game text] -> "Right, let's do this."
These are Iori's sword-training/practice lines (ADV001 block per workstream ADV), not story conversation.

TEV group 20077:
- \`fatesr/170b1e1e.bin/20077/7324\` **TEV400_041_001** [game text] -> "(Audience: Uwoooo!!)"
- \`fatesr/170b1e1e.bin/20077/7336\` **TEV400_041_013** [game text] -> "(Audience: cheering!!)"
Crowd annotations for the arena tournament (the 07_00 Keian Command Championship context), not character dialogue.

## 6. Unusual groups (existing records, no new claims)

Duplicate groups (1,288), all-empty groups (20133, 20490, 21225), unreferenced ID lists (SCV 7, SIVA 5, SIV 13), TEV sequence gaps, and 92 developer strings were catalogued by workstream E. Each is labelled POTENTIALLY UNUSED or UNKNOWN - none is CONFIRMED UNUSED without runtime evidence.

## 7. Base game / update / DLC

The dialogue is one container, so update and DLC text is interleaved: DLC families are identifiable by name (stl_mov_DLC_*, bgm_dlc1-3, chapter 07_XX record fragments), but a per-line base/update/DLC split is **Unknown** without version metadata.

## 8. What would change these conclusions

An event-script or runtime observation that ties an untranslated line to a scene; a versioned container per release (none exists); or a CH-style speaker list.
