# Potentially unused narrative content - targeted investigation

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Rule applied:** unresolved references never establish unused content; nothing here is called cut or unused without runtime evidence.

## 1. Cross-group duplicate texts (alternative versions)

317 distinct texts (tag-stripped, length >= 4) occur in more than one dialogue group (workstream E counted 460 under its exact rule, 1,288 exact Japanese duplicate groups overall). The largest groups are ellipsis placeholders (\`…………[game text]\`, \`…………[game text]\`) shared by dozens of lines - technical, not narrative.

Two genuinely interesting cases from the TEV group:
- **Same Japanese, different English in one block (TEV02_04):**
  - \`20077/1429\` **TEV02_04_005** - \`^50[game text]\n[game text]\` -> "...How did things go on your end? You said you were to head south."
  - \`20077/1455\` **TEV02_04_031** - same Japanese -> "...So, what did you find out? You said you were going to search to the south, yes?"
  - Context: both sit in a long Iori conversation about an enemy Master near Todoroki Fudoson and Yoshiwara; the second reads as a revised translation of the first. Both rows are in the live block - this is a localization inconsistency, not unused content.
- **Corrupted line:** \`20077/1447\` **TEV02_04_023** English reads \`To summar^50we^50erker^50of^50\` - control codes embedded in the text. Candidate extraction or source glitch; flagged, not explained.

## 2. Alternative English for other UI text

- \`19884/0186\` vs \`19884/0188\`: "Battle Recollections with a new character" vs "new characters" - singular/plural variants of one Japanese line (a game-mode unlock notice).
- \`19884/*\`: money templates where \`^17\` control codes sit inside the numbers ("You acquired ^175,000.") - text control codes, not amounts.

## 3. Unreferenced TEV identifiers (50)

The unattached list strings (e.g. TEV01_09_079, TEV01_11_011, TEV107_06_013) have **no dialogue row**: the row at that list position carries a different TEV id from its hash. Workstream E's ordering-artifact hypothesis stands; nothing indicates unused dialogue.

## 4. The 12 singleton groups - real content the viewer never exposes

The worker only builds lines for five-member groups, so these tables are invisible in the viewer. Their content (Verified by reading the strings):

| Entry | Rows / non-empty | What the text is |
|---|---|---|
| 19651 | 1,001 / 32 | **Quest objectives**: [game text] ("survive after defeating the assassins"), [game text] ("escape with Saber"), [game text] ("defeat the black warrior"), [game text] ("leave Asakusa"), [game text] ("escort the client to the destination") |
| 19731 | 51 / 50 | **Job/mission names**: [game text]("defeat the thugs"), [game text]("deliver the specified item"), [game text]4..14 |
| 20012 | 11 / 3 | **DLC chapter names with ruby**: ^8D[game text]^8E~[game text]~[game text]^8D[game text]^8E~[game text]~ (and [game text], [game text]) |
| 22146 | 101 / 11 | **Spirit-vein tutorial**: instructions for resonance gauge, support attire ([game text]/[game text]), stray Servants, bounded fields |
| 22465 | 381 / 254 | **Takeru animation names**: Takeru_dome00, Takeru_eddy00, Takeru_exp00, ... |
| 22146 others | - | circled-number glyphs, "[game text]" (invalid), printf templates, all-zero rows |

**Interpretation:** these are used by game subsystems (they are plain data tables), but the viewer cannot display them. That is a viewer coverage gap, not evidence of unused content. Their in-game usage is Unknown.

## 5. Lines without event associations

35,904 lines carry no event id; 7,540 of them have English text. Samples are UI and battle commands ("Charge"/"[game text]", "Follow Up"/"[game text]"), not conversations. A "fully localized conversation with no event association" was not found among them.

## 6. Unreferenced voice recordings containing meaningful speech

The 3,252 Ogg streams whose event hashes are in no companion list remain the only candidate family. Without speech recognition their content cannot be established; no claim is made. (All 23,157 streams decode; 8 event ids own more than one stream.)

## 7. Limits

One container, one language set; no runtime evidence; no ASR. The singleton-group contents are exposed only through this record.
