# Potentially unused narrative content - targeted investigation

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Rule applied:** unresolved references never establish unused content; nothing here is called cut or unused without runtime evidence.

## 1. Cross-group duplicate texts (alternative versions)

317 distinct texts (tag-stripped, length >= 4) occur in more than one dialogue group (workstream E counted 460 under its exact rule, 1,288 exact Japanese duplicate groups overall). The largest groups are ellipsis placeholders (\`…………[game text]\`, \`…………[game text]\`) shared by dozens of lines - technical, not narrative.

Two genuinely interesting cases from the TEV group:
- **Same Japanese, different English in one block (TEV02_04):**
  - 20077/1429 (TEV02_04_005) and 20077/1455 (TEV02_04_031) share Japanese text but differ in English wording.
  - Context: both sit in a long Iori conversation about an enemy Master near Todoroki Fudoson and Yoshiwara; the second reads as a revised translation of the first. Both rows are in the live block - this is a localization inconsistency, not unused content.
- **Corrupted line:** 20077/1447 (TEV02_04_023) contains embedded English control codes. Candidate extraction or source glitch; cause unknown.

## 2. Alternative English for other UI text

- 19884/0186 vs 19884/0188: singular/plural variants of one Japanese game-mode unlock notice.
- 19884/*: money templates contain control codes inside numbers; these do not represent literal amounts.

## 3. Unreferenced TEV identifiers (50)

The unattached list strings (e.g. TEV01_09_079, TEV01_11_011, TEV107_06_013) have **no dialogue row**: the row at that list position carries a different TEV id from its hash. Workstream E's ordering-artifact hypothesis stands; nothing indicates unused dialogue.

## 4. The 12 singleton groups - real content the viewer never exposes

The worker only builds lines for five-member groups, so these tables are invisible in the viewer. Their content (Verified by reading the strings):

| Entry | Rows / non-empty | What the text is |
|---|---|---|
| 19651 | 1,001 / 32 | **Quest objectives**: combat, escape, travel and escort objectives |
| 19731 | 51 / 50 | **Job/mission names**: defeat and delivery objectives |
| 20012 | 11 / 3 | **DLC chapter names** with ruby formatting |
| 22146 | 101 / 11 | **Spirit-vein tutorial**: resonance gauge, support attire, stray Servants and bounded fields |
| 22465 | 381 / 254 | **Animation identifiers** |
| 22146 others | - | Circled-number glyphs, invalid entries, printf templates and zero rows |

**Interpretation:** these are used by game subsystems (they are plain data tables), but the viewer cannot display them. That is a viewer coverage gap, not evidence of unused content. Their in-game usage is Unknown.

## 5. Lines without event associations

35,904 lines carry no event id; 7,540 have English text. Samples are UI and battle commands rather than conversations. No fully localized conversation without an event association was found.

## 6. Unreferenced voice recordings containing meaningful speech

The 3,252 Ogg streams whose event hashes are in no companion list remain the only candidate family. Without speech recognition their content cannot be established; no claim is made. (All 23,157 streams decode; 8 event ids own more than one stream.)

## 7. Limits

One container, one language set; no runtime evidence; no ASR. The singleton-group contents are exposed only through this record.
