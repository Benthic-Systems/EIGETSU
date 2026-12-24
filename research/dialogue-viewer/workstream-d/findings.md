# Workstream D findings - speaker identifiers, character DB, voice resources and playback

**Date:** 2026-12-22
**Author:** EIGETSU research
**Scope:** read-only research on the installed game and the dialogue container; no source or game file modified.
**Deliverables:** this file, inventory-summary.md, playback-feasibility.md, mapping-schema.json,
candidate-mappings.jsonl, README.md (scripts and commands), plus the JSON/CSV evidence files in this folder.

Evidence labels: **Verified** = directly observed and counted in the data, reproducible from the scripts.
**Strongly supported** = several consistent observations, interpretation not proven.
**Hypothesis** = plausible reading, not confirmed. **Unknown** = no reliable identification - recorded, not guessed.

---

## 0. Findings at a glance

| # | Finding | Evidence |
|---|---|---|
| 1 | The 52 `.file` KTSR banks are complete Ogg Vorbis streams after XOR-de-obfuscating the first 0x100 bytes; 22,905 of 23,157 have identification + comment + setup headers | **Verified** (5 streams decoded with FFmpeg, sample counts exact) |
| 2 | Dialogue companion IDs are KT name hashes: the hash of TEV/ADV/SCV/STRTG IDs equals KTSR sound-chunk ids in 97.9-100% of cases (SCV 97.9%) | **Verified** counts; name-hash reading **Strongly supported** |
| 3 | The 112-byte sound descriptor carries a sample count (+0x4C) that equals an Ogg stream granule exactly; 21,359 of 22,858 descriptors resolve to exactly one stream | **Verified** equality; reference reading **Strongly supported** |
| 4 | Dialogue line -> event ID -> sound descriptor -> Ogg stream is validated independently by duration vs text length (r = 0.77-0.94 for the main groups; shuffled control ~0) | **Verified** statistic; **Strongly supported** interpretation |
| 5 | Speaker identity is **Unknown**. No CH companion list exists, the object DB has no voice property, and no u16 column is validated as a speaker/character index | **Verified negatives**; column candidates stay **Hypothesis** |
| 6 | The object DB has a 602-entry character setting database, but its name array is 602 UTF-16 spaces and none of its hashes link to dialogue, G1M file ids or text names | **Verified** counts; semantics **Unknown** |
| 7 | Character-name text exists in the object DB (1,163 text objects, e.g. [game text], [game text], [game text]), correcting the earlier "no character names anywhere" report - but it is UI text, not referenced by dialogue records | **Verified** |
| 8 | 62,143 of 92,484 dialogue lines have no companion ID list at all, so their voice association cannot be established from this container | **Verified** count; association **Unknown** |
| 9 | Unvoiced vs unknown: lines with ID `0` never have a sound; text lines with no sound are a mix of narration/ellipsis and possible missing voice and cannot be split per line | **Verified** counts; per-line cause **Unknown** |

---

## 1. Inputs and method

Read-only inputs: the installed game at `<GAME_INSTALL>`
(1,536 `.fdata`, 53 `.file`, 451 `.bin`), the verified extraction
`<EXTRACTION_ROOT>` (141,499 files) for decompressed payloads, the dialogue
viewer's `arch-core.js` and its local-data output, the EIGETSU viewer sources (inspected, not copied),
and the the project verification reports listed in README.md.

All scripts are in this folder and write only here. Nothing was committed, published or sent.

---

## 2. Corrected premises

These briefing/README statements were checked and are not what the data shows:

1. **There is no CH companion list** (nor BT, MV or NR five-copy lists) in `170b1e1e.bin`. The container
   holds exactly 12 five-copy ID lists: ADV, TEV, SP, SCV, SIVA, SIVCN, SIV, SIVE, SIVM, SIVSM, SIVVC,
   STRTG. BT strings occur inside the TEV list (730 of 13,000) and `MV00_03` occurs in the mixed name
   table 21231. Evidence: **Verified** (01_tables.cjs over all 437 text tables).
2. **`.kts` is not a sound format.** The 4,176 `.kts` files are GSTK texture-slot tables (496,520 bytes
   in total - far too small to be audio), documented by the viewer's kts.js and the KTS slot survey.
   The sound banks are KTSR, wrapped in `.file` (TSRS), `.srsa` (ASRS) and `.sgcbin` (CGRS).
3. **The companion-ID hash word is not always word 2.** It is at record word `pointerWord + 1`:
   word 2 for the 24-byte TEV/SCV tables (pointer at word 1), word 1 for 20-byte and 12-byte tables and
   for the 24-byte STRTG table (pointer at word 0). Evidence: **Verified** on all 12 paired groups
   (27_word_resolve.cjs). An earlier STRTG "0/823 hash mismatch" was this layout mistake, not a
   contradiction; with the correct word STRTG resolves 823/823.

---

## 3. Speaker identifiers

### 3.1 What was tested

| Test | Result | Evidence |
|---|---|---|
| A `CH` (character) ID list in the container | absent | **Verified** |
| Object-DB property for voice/speaker/lip/message | none exists among 3,701 used properties; the public property list has Character*, Sound* and Text* names but no Voice* | **Verified** against all_properties.csv |
| Dialogue record words equal a Text-object KTID (1,163 name-bearing text objects) | 0 hits in all columns of all five-member groups | **Verified negative** |
| Character-DB hashes (602 keys / 602 settings / 602 models) occur in the dialogue container (full u32 or u16 halves) | 0 hits | **Verified negative** |
| Texinfo character indices (49 values) vs u16 columns | no column has a matching value set (w0.hi has 12 values 0-11; w5.hi is a bit-flag set 0/16/32/64...) | **Verified negative** (bounded) |
| u16 column values as indices into the 751-entry name table 21247 | overlaps are at the chance rate for a dense table (w4.hi 37 of 38 vs ~30 expected) | **Not established** |
| Text objects' KTIDs vs sound-descriptor fields | 0 hits | **Verified negative** |

### 3.2 Candidate columns, none validated

For the 13,000-line TEV group the non-pointer u16 halves are: w0.hi (12 values), w0.lo (10,714),
w3.hi (44), w3.lo (87), w4.hi (38), w4.lo (11,721), w5.hi (25), w5.lo (68). w4.lo is the per-ID index
already documented; w5.hi is a bit-flag-like set. w3.hi/lo and w4.hi are the most speaker-shaped by
cardinality, but nothing in this data corroborates them. They are recorded as **Hypothesis** only.

**Verdict on speaker: Unknown.** The dialogue container exposes no verified speaker identifier, and the
character database cannot be joined to it.

---

## 4. Character database

The object database (`.kidsobjdb`, 3,775 files, 625,107 records, decoded with the public KOD/IDOK/RDOK
grammar - **Verified**, 0 parse errors) contains one large character-setting record
(`000003207940_6d011726.kidsobjdb`, record 29, KTID 0x61ad16cf, typeInfo 0xdac911d7):

* `CharacterKeyHashArray` - 602 u32 values
* `CharacterSettingObjectNameHashArray` - 602 u32 values
* `CharacterModelNameHash` - 602 records (one value each)
* `CharacterNameArray` - 1,204 bytes = **602 UTF-16LE space characters** (no names)
* `CharacterActionObjectNameHashArray` - 9,384 values across 602 records

Cross-tests (25_character_db.cjs): 0 of the 602 model hashes are G1M file ids in the extraction catalog;
0 of the 602 keys or setting hashes occur in the dialogue container; 0 text names hash to any of the three
602-entry sets. The database exists but its names and its links are **Unknown**.

The 1,163 text objects in `.kidsobjdb` do contain real UTF-16 character names ([game text], [game text], [game text],
[game text]) - **Verified**. They are UI text (name plates, menu labels), not a
speaker table; no dialogue record references them.

---

## 5. Voice resources

The inventory (inventory-summary.md) locates the audio:

* **Playable voice/BGM/SE streams:** 52 KTSR Ogg banks in the 53 `.file` containers (1.99 GB,
  23,157 streams, 48 kHz, 98.2% mono).
* **Sound descriptors and cue layer:** 221 `.srsa` node banks (247.7 MB extracted) with 32,402 sound
  chunks (32,126 distinct ids) and 28,884 cue chunks. 22,992 sound chunks are 112-byte descriptors;
  8,824 are larger (up to 1,004,688 B) and hold the 4-bit ADPCM-like sample data.
* **Mixer config:** one `.sgcbin` (3,504 B) naming the bus table.
* **No audio in `.kts`, `.kidsobjdb`, or the text container.**

---

## 6. Message-to-voice references

The verified chain for a dialogue line:

```
text line (group, line) -> record ID word = ktHash(companion ID)   Verified for TEV/ADV/SCV/STRTG
  -> KTSR sound chunk id (in .srsa)                                  Verified id equality
  -> descriptor +0x4C sample count -> Ogg stream last granule       Verified equality
  -> playable Ogg Vorbis stream in a .file bank                       Verified decode
```

Worked example (TEV group line 0, text "[game text]…"):
`TEV00_00_000` -> 0xf9351aeb -> descriptor sample count 244,793 -> `0xe43e617e.file` stream 0 ->
decoded mono Vorbis 48 kHz, 244,793 samples = 5.0999 s.

Match rates for the event-id step (distinct non-zero strings that hash to a sound id):
ADV 195/195, TEV 11,504/11,720, SCV 6,266/6,402, STRTG 822/823; SP 82/1,079, SIVA 208/1,080,
SIVCN 42/480, SIV 338/1,170, SIVE 248/960, SIVM 7/35, SIVSM 49/1,000, SIVVC 48/360.
The four families at 97.9-100% behave as voice/event ID lists; the SP/SIV families only partly overlap the
sound-id space, so their meaning is **Unknown** (they may name other asset families).

Stream-link step: 32,402 sound chunks; 22,858 carry 48,000 at +0x48; all 22,106 distinct sample counts
among them equal a stream granule; 21,359 descriptors link to exactly one stream, 1,499 are ambiguous
(720 two-to-two, 16 three-to-three, 11 one-to-two), and 22,869 of 23,157 streams are covered.
**Ambiguity caution:** for those 1,499 descriptors every candidate stream has the same duration (they
share the sample count), so a consumer must not silently pick one as "the" voice; it must keep all
candidates or mark the association Unknown.

---

## 7. SCV

SCV is a 10,005-entry five-copy ID list (`SCV00000`... non-sorted, duplicates) paired with the
10,005-line group at 21470. Its record hash equals `ktHash(SCV string)` in 6,435/6,449 non-zero rows
(**Verified**), and 6,266 of 6,402 distinct SCV strings hash to KTSR sound ids (**Verified**).
It is therefore structurally the same kind of per-line ID list as TEV - **not** a separate voice-ID
namespace that could be declared "voice IDs". Whether SCV strings name voice clips, scene events or
something else is **Unknown**; the duration-vs-text validation (r = 0.827) applies to the lines whose
descriptors link, not to the meaning of the prefix.

---

## 8. Validation against dialogue examples

Because speaker labels do not exist, validation used two independent signals per linked line:

1. **Duration vs text length** (a voice line must last longer when the text is longer):
   TEV 0.811 (ja) / 0.835 (en), SCV 0.827, STRTG 0.883, ADV 0.766, SIVA 0.795, SIVCN 0.862,
   SIV 0.777, SIVE 0.785, SIVM 0.675, SIVSM 0.940, SIVVC 0.903, SP 0.388 (77 pairs);
   shuffled controls -0.003 to -0.043. **Verified statistic**.
2. **Direct decode**: five streams across one, two, four and six channels decoded with FFmpeg to
   Vorbis with sample counts exactly equal to their granules (1 s to 303 s). **Verified**.

No example can corroborate a *speaker* because no speaker ground truth exists in this data.

---

## 9. Unvoiced vs unknown

Across the 12 groups with companion lists (30,341 lines): 19,556 lines (64.5%) link to a unique Ogg
stream, 10,785 do not. Across all 92,484 five-member lines, 62,143 have no companion ID list and their
voice association is **Unknown** (no ID field to test).

Within the TEV group (13,000 lines):

* 402 lines have ID `0`; none has a sound. These are placeholders - **no event, no voice**
  (Strongly supported).
* 529 lines have empty English text: 402 zero-ID without sound, 126 with a real ID and no sound,
  1 with sound. The zero-ID ones are unvoiced placeholders; the 126 real-ID ones are **Unknown**.
* 159 text lines have no sound descriptor. Examples are ".........", narration ("On the morning
  following the monster incident"), diary text - clearly text-only in part - but others are ordinary
  spoken lines, so the set is a mix. **Per-line unvoiced vs missing voice cannot be decided.**
* 1 line has a stream with empty English text (Japanese may be present) - a voice-only or partially
  translated line.

SCV: 3,556 zero-ID lines (none with sound), 72 text lines without sound, 3,620 empty lines.
ADV: all 195 rows carry an ADV ID and 179 link to a unique stream; 112 lines have empty English text but a sound descriptor (untranslated text, voice present).

---

## 10. Playback feasibility (summary)

**Yes for the `.file` KTSR Ogg streams; no for the `.srsa` ADPCM without codec work.** Full reasoning
and evidence in playback-feasibility.md. Short form: the streams are standard Ogg Vorbis after a
reversible XOR of the first 0x100 bytes; FFmpeg decodes them; browsers with Ogg Vorbis support
(Chrome, Edge, Firefox) can play them through `<audio>` or `decodeAudioData`; the EIGETSU viewer already
has a reassembly function (`buildOggStream`) as a GPL reference. The 112-byte descriptors link lines to
streams by sample count. The `.srsa` node graphs' ADPCM sample data cannot be played until its codec
parameters are identified.

---

## 11. Contradictions and corrections preserved

* Briefing: CH/BT/MV/NR companion lists exist. Data: only ADV, TEV, SP, SCV, SIV*, STRTG have
  five-copy lists; BT occurs inside TEV; MV00_03 occurs in table 21231. **Corrected.**
* Briefing: "KTSR/KTS sound banks". Data: KTS is a texture-slot table. **Corrected.**
* README/workstream A: companion list pairing is by equal length. Data: the hash word differs by
  layout; length-equality alone would have mispaired STRTG (0/823 at word 2 vs 823/823 at word 1).
  Length equality held, but the hash test is needed to confirm a pairing.
* character-names-hunt: "no character-name text anywhere". Data: 1,163 UTF-16 Text objects in the
  object DB contain character names. The earlier string scan did not decode the UInt16 Text property.
  **Corrected (the "no names in G1M/texinfo" part is unchanged).**
* media survey: "no Vorbis capture headers in KTSR". Data: the headers exist but the first 0x100 bytes
  are XOR-obfuscated, so the plaintext "vorbis" magic is not visible. **Corrected** by the EIGETSU
  KTSR parser notes and by decoding.
* The sound-id hash function: the same KT polynomial-31 hash as the text container. Prior reports
  called it unknown; this assignment shows TEV/ADV/SCV/STRTG preimages match.

---

## 12. Open unknowns

1. Speaker/character identity of each line - no field validated.
2. Meaning of TEV, SCV, SP, SIV*, STRTG prefixes (only "per-line ID" is evidenced).
3. Whether text lines without a sound descriptor are unvoiced or missing voice.
4. Codec parameters of the `.srsa` ADPCM sample data.
5. Why 1,499 descriptors are ambiguous (same sample count shared by 2-3 streams).
6. Meaning of descriptor package id (+0x1C) - 15 packages over 6 banks for TEV lines.
7. Why the character DB's 602 model hashes match no G1M file id.

---

## 13. Reproduction

See README.md. Every number in this report is produced by the numbered scripts in this folder,
run as `node <script>` with the paths shown there.
