# Workstream P2 - Character identification: speaker-column test and texinfo/DB joins

- **Assignment:** bounded research assignment (read-only).
- **Date:** 2026-12-22
- **Author:** EIGETSU research
- **Research root:** `<RESEARCH_ROOT>\workstream-p2-speaker\` (git-ignored - nothing committed or published)
- **Inputs:** installed game container `<GAME_INSTALL>\ebc8c781\170b1e1e.bin`; verified extraction `<EXTRACTION_ROOT>`; prior workstreams ADV and D read-only.
- **Evidence labels:** **Verified** (reproduced from bytes/fields), **Strongly supported** (several consistent signals, interpretation not proven), **Hypothesis** (plausible, not proven), **Unknown** (no evidence).

## 0. At a glance

| # | Result | Evidence |
|---|---|---|
| 1 | Of the 10 u16 columns of the 195 ADV rows, four are block-constant: `w2.hi`, `w2.lo`, `w3.lo`, `w4.hi` (`w0.hi` is constant everywhere). **No column partitions the 30 blocks 1:1 except `w2.hi`, which is the block label itself.** | Verified |
| 2 | `w3.lo` is constant in 30/30 blocks (permutation mean 3.1, p = 1e-4) but has only 21 values - value 0 is shared by 10 blocks. `w2.lo` is constant in 27/30 (perm 1.5). `w4.hi` is 30/30 (perm 18.8) but value 0 is shared by 26 blocks. Shared values argue against one speaker per block. | Verified |
| 3 | `w2.lo` and `w3.lo` are the only columns whose per-block values index the character-name table 21247 (24/25 and 20/21 values; Monte-Carlo p = 0.0026 / 0.0083 under a uniform null). For the two pre-registered blocks the values are 1 = [game text] (ADV001) and 21 = [game text] (ADV006). Consistent with a character index; **not proof of a speaker**. | Hypothesis |
| 4 | The 49 texinfo indices are the union of 8 sprite families and align with the index space of name table 21247: 48/49 are non-empty rows (the one miss, 110, is an empty slot). | Strongly supported |
| 5 | The 602-entry character DB does not join to the texinfo indices: no hash of a 21247 name (UTF-8 or UTF-16LE), no texinfo sprite string and no `chara_<n>` pattern equals a DB value. | Verified negative |
| 6 | The DB's setting and model hashes are KTIDs of real kidsobjdb records (602/602 and 602/602; chance 0.06 hits per set). Record 29's setting array lists the 602 records that each carry one model hash. The key hashes are record KTIDs 0/602. | Verified |
| 7 | Record 29 does **not** contain a 602-entry model array (briefing premise corrected): the 602 model values are 602 single-row columns spread over the corpus. | Verified |

---

## 1. Task 1 - are any u16 half-word columns of the 195 ADV rows speaker-shaped?

### 1.1 Method

`P01-u16-columns.cjs` re-reads the ADV group (entries 19436-19440; 195 rows x 20-byte records) read-only via the existing `../workstream-adv/lib.cjs`, and enumerates all 10 u16 half-words of words 0-4. Blocks are the 30 ADV majors (the 29 contiguous blocks plus ADV006's two runs). For each column:

- distinct values, number of blocks where the column is constant, and whether the block-constant values form a 1:1 partition (every block constant, every value used by exactly one block);
- within-block vs cross-block pair agreement;
- a **permutation control**: 10,000 shuffles of the row order, re-sliced into the observed block sizes (fixed marginals, fixed block sizes), counting constant blocks per shuffle;
- a **reverse test**: for block-constant values, how many blocks share each value;
- an auxiliary name-table membership test against table 21247 (see 3.1 caveat).

### 1.2 Per-column results

| column | distinct | block-constant | permutation mean (95th pct) | p | 1:1 partition | within-block pair agreement | cross-block |
|---|---|---|---|---|---|---|---|
| w0.hi | 1 | 30/30 | 30 (30) | 1 | no | 1 | 1 |
| w0.lo | 189 | 0/30 | 0 (0) | 1 | no | 0.004 | 0.0001 |
| w1.hi | 195 | 0/30 | 0 (0) | 1 | no | 0 | 0 |
| w1.lo | 195 | 0/30 | 0 (0) | 1 | no | 0 | 0 |
| w2.hi | 30 | 30/30 | 0.68 (2) | 0.0001 | **yes (circular)** | 1 | 0 |
| w2.lo | 25 | 27/30 | 1.5 (4) | 0.0001 | no | 0.816 | 0.075 |
| w3.hi | 178 | 4/30 | 0.1 (1) | 0.0001 | no | 0.033 | 0.006 |
| w3.lo | 21 | 30/30 | 3.14 (6) | 0.0001 | no | 1 | 0.189 |
| w4.hi | 4 | 30/30 | 18.76 (21) | 0.0001 | no | 1 | 0.836 |
| w4.lo | 195 | 0/30 | 0 (0) | 1 | no | 0 | 0 |

Notes:

- `w1` is the hash word: 195 distinct values, no block structure - expected if it is `ktHash(ADV id)` (workstream ADV).
- `w2.hi` is the ADV major by definition, so its 30/30 is **circular** and is not evidence of anything.
- `w0.hi` is a single value in all 195 rows: trivially constant, no speaker information.
- `w4.hi` takes only 4 values {0, 1024, 2048, 4096}; its 30/30 is real but carries little discrimination because 0 alone covers 26 blocks.
- `w3.hi`'s 4 constant blocks are coincidental (permutation mean 0.1).

### 1.3 Reverse test - do block-constant values reappear across blocks?

| column | value | blocks using it |
|---|---|---|
| w3.lo | 0 | 91, 92, 93, 94, 96, 97, 143, 145, 147, 148 (10) |
| w4.hi | 0 | 26 blocks |
| w4.hi | 4096 | 65, 66 |
| w2.lo | 0 | 92, 93 |
| w2.lo | 324 | 96, 97, 147, 148 |

Yes: every block-constant column reuses values across blocks, so **none of them supports "one distinct speaker per block"**. `w2.lo` is also not constant in 3 blocks (ADV091 {0,70,324}, ADV094 {0,324}, ADV145 {71,324}).

### 1.4 Auxiliary: membership of column values in name table 21247

21247 is an index-addressable table of 751 slots with 591 non-empty Japanese names (character names such as [game text], [game text], [game text]). Expected hits are the permutation-free Monte-Carlo mean of drawing the same number of distinct values uniformly from 0..max (capped at 750), 20,000 draws:

| column | values in 21247 / distinct | expected | MC p |
|---|---|---|---|
| w2.lo | 24/25 | 18.0 | 0.0026 |
| w3.lo | 20/21 | 15.0 | 0.0083 |
| w2.hi | 26/30 | 19.7 | 0.0085 |
| w3.hi | 21/178 | 140.1 | 1 |
| w0.lo | 0/189 | 148.7 | 1 |
| w1.lo | 2/195 | 153.5 | 1 |
| w4.lo | 139/195 | 153.5 | 0.994 |

Ten correlated columns are tested; under a Bonferroni factor of 10 only `w2.lo` is marginal. The only columns that are both block-structured and name-table-index-shaped are `w2.lo` and `w3.lo`. Their per-block values agree on most blocks (both give 1 for ADV001, 21 for ADV006, 23-38 for ADV042-054) and differ on others (ADV063-066: 221,222,224,225 vs 51,52,53,54; ADV091-148: small values or 0 vs 0), so they are two different character-like encodings, not one duplicated field.

### 1.5 What Task 1 does and does not establish

- **Does establish (Verified):** `w2.lo`, `w3.lo` and `w4.hi` are block-constant far beyond chance; `w2.lo` and `w3.lo` carry small-value character-table-like indices; no column except the block label is a 1:1 block partition.
- **Does not establish:** that any column is the speaker. A block-constant column is consistent with one speaker per block, but equally with one *scene*, one *portrait set*, one *opponent* or one *chapter* per block. The one-speaker-per-block hypothesis is itself unproven (and the ADV006 lines that address [game text] by name show at least that not every line in a block is spoken by Iori, not that a block has a single speaker).
- The ADV001 -> 1 ([game text]) and ADV006 -> 21 ([game text]) values match the two pre-registered hypotheses, but two matches out of 30 blocks and 10 columns is weak, post-selection-prone evidence. They raise `w2.lo`/`w3.lo` to the top of the speaker-candidate list; they do not identify a speaker.

---

## 2. Task 2 - texinfo 49 character indices vs the 602-entry character database

### 2.1 Index spaces

- **T (texinfo):** 49 distinct indices from 8 sprite families, rescanned from the 3,666 `.texinfo` files with the character-names-hunt regexes: `stl_chara_name` 25, `text_chara_name` 25, `stl_eye_chara` 45, `stl_cutin_face` 36, `icon_image_chara` 33, `map_chara_icon` 35, `book_chara_icon` 34, `memberchat_chara_icon` 8. Union = 49, range 1..200.
- **B (character DB):** record 29 (KTID 0x61ad16cf) of `000003207940_6d011726.kidsobjdb`: `CharacterKeyHashArray` 602 values, `CharacterSettingObjectNameHashArray` 602 values, `CharacterNameArray` 1,204 bytes = 602 UTF-16 spaces (verified all-spaces). The briefing's third array, `CharacterModelNameHash`, is **not in this record**: 602 single-row columns elsewhere in the corpus hold 602 distinct model values, one on each of the 602 setting records (see 2.4).
- **N (name table 21247):** 751 slots, 591 non-empty character names, index-addressable.

### 2.2 Join-hypothesis table

| # | Hypothesis | Test | Result | Verdict |
|---|---|---|---|---|
| J1 | T is a subset of DB rows 0..601 | range check | all 49 in 1..200, so yes | Verified but trivial (602 covers almost any small index) |
| J2 | T is the prefix 0..48 | sequence check | no | Verified negative |
| J3 | T is concentrated in a DB sub-range | hypergeometric, 49 of 602 all <= 200 | log10 p = -25.1 | Verified statistic; not evidence of identity (see 3.1) |
| J4 | The 8 families index the same space | pairwise Jaccard | 0.18-0.92; the low pairs all involve the 8-index memberchat family (a subset of the others); the other 7 families overlap 0.69-0.92 (max map/book 0.917; stl vs text chara_name 0.724) | Strongly supported |
| J5 | T indexes name table N | membership | 48/49; miss 110 is an empty slot; MC p = 0.0002 vs uniform 0..750; expected 41.2 hits under uniform 0..601 | Strongly supported |
| J6 | A hash of a character name equals a DB key/setting/model | ktHash joins | 0/591 UTF-8, 0/591 UTF-16LE, 0/366 sprite strings, 0/9,030 patterns (expected 1e-4 .. 1e-3) | Verified negative (bounded) |
| J7 | DB setting hashes are object KTIDs | corpus KTID set (428,664 records) | 602/602 (chance 0.06) | Verified |
| J8 | DB key hashes are object KTIDs | same | 0/602 | Verified negative |
| J9 | The setting record of row i carries model value i | per-record lookup | 601/602 setting records have exactly one model value; 601 distinct in order | Strongly supported |
| J10 | key / setting / model sets overlap | set intersection | 0 / 0 / 0 | Verified negative |
| J11 | DB row index is well defined | duplicates, equality | 602 distinct in each set; key != setting at all 602 positions | Verified (but no equality evidence) |
| J12 | Index order correlates with CharacterKeyHashArray order | sequence comparison | not testable: B has no labels (all-spaces name array), and no name hash matches any B value, so no order can align | Unknown |

Also settled earlier and not repeated here: text-object names hash to 0 DB values (workstream D, `25_character_db.cjs`); 602 model hashes match no G1M fileId; DB hashes occur 0 times in the dialogue container.

### 2.3 Hash joins - details

The engine KT hash (polynomial 31) was applied to 591 name-table names (UTF-8 and UTF-16LE bytes), to the 366 distinct texinfo sprite strings, and to a 9,030-entry pattern dictionary (`chara_<n>`, `chr_<nnn>`, `character_<nnnn>`, `Chara_...`, `character_setting_...` for n = 0..601). **Zero hits in all three of the DB sets.** With 602 values in each set, the expected chance hits are 0.0001-0.0013, so this is a tight negative for these candidate families only - not for arbitrary preimages.

### 2.4 The object-graph join (the one positive join of the DB)

Scanning all 3,775 kidsobjdb files (428,664 records, read-only):

- All 602 `CharacterSettingObjectNameHashArray` values and all 602 model values are KTIDs of existing records (0.06 expected hits per set, so this is not coincidence).
- The 602 setting records carry a `CharacterModelNameHash` column (601 of them, each with exactly one value); the model values are themselves KTIDs of 602 further records.
- Those model records have 166 distinct property IDs and none of the four known G1M-reference properties; the setting records have 8 property IDs and no G1M reference.
- `CharacterKeyHashArray` values are not record KTIDs and are disjoint from both other sets.

So record 29 is a 602-row character table whose rows pair a *key hash* (opaque) with a *setting object* (a real record) that carries a *model object* (another real record). This is a genuine DB-internal object graph, but it names nothing yet: no G1M link was found from these objects in this bounded step. The sample model record's first property is 0x0B6E1578 - the model-reference property the character-names hunt used for environment objects - so a deeper chain is possible and is left as an open join.

### 2.5 What Task 2 does and does not establish

- **Does establish:** the texinfo index space and the 21247 character-name index space align (48/49, Strongly supported); the 8 families agree with each other (Jaccard 0.69-0.92 among the 7 larger families; the 8-index memberchat family is a subset of them); the DB's setting/model hashes resolve to real object records (Verified); there is no hash or positional join between the texinfo indices and the 602 DB rows (Verified negative for the tested families).
- **Does not establish:** that a texinfo index names a speaker, or that name-table entry 21 ([game text]) is the speaker of ADV006. Naming a portrait, cut-in face, eye texture or name sprite identifies a **character asset** - it says which character the asset depicts, not who speaks any dialogue line. A character can appear as an opponent, a topic or a portrait without speaking, and the same character can speak in many blocks.
- The DB join does not make the DB a speaker table either: nothing connects its 602 rows to dialogue lines or to the name table.

---

## 3. Caveats and contradictions preserved

1. **Range-matched chance is fragile for dense small integers.** J3/J5's p-values depend on the assumed null range. Under a null that draws 49 indices uniformly from 0..601, 48/49 name-table hits would be unsurprising (41.2 expected) because the name table's character section covers most low indices. The support for the T-N alignment therefore rests on the qualitative facts (8 independent families agree; the values land on named Fate characters; the one miss is an empty slot), not on a single p-value.
2. **`w2.hi` is the block label,** so including it in any "block-constant" count is circular.
3. **Block-constant does not mean block-unique.** Every block-constant column except `w2.hi` shares values across blocks.
4. **The 602 model array premise is corrected:** record 29 has key and setting arrays of 602; the model values are 602 single-row columns on the setting records.
5. The ADV001=1 / ADV006=21 name matches were noted after the columns were selected; the Iori/Saber hypotheses were pre-registered, but the choice of `w2.lo`/`w3.lo` among 10 columns was not.

## 4. Open unknowns (ranked)

1. **What `w2.lo` / `w3.lo` mean** - the speaking character, a portrait character, the addressed/target character or a scene cast entry. This is the top remaining unknown for speaker identification.
2. Whether one ADV block has exactly one speaker (assumed by every block-level reading).
3. Whether the 602 DB rows are the same characters as any texinfo index or name-table entry.
4. What `CharacterKeyHashArray` hashes (not an object KTID; no name-preimage found).
5. Whether the setting/model object chain reaches a G1M file and any name (property 0x0B6E1578 is the lead).

## 5. Reproduction

Node 24 on Windows, from the research folder:

```powershell
cd <RESEARCH_ROOT>\workstream-p2-speaker
node P01-u16-columns.cjs      # -> P01-u16-columns.json
node P02-texinfo-db-join.cjs  # -> P02-texinfo-db-join.json
node P03-db-object-join.cjs   # -> P03-db-object-join.json (reads P02's JSON)
```

Read-only inputs: the container above, the extraction above, `..\workstream-adv\lib.cjs` (which loads `<DIALOGUE_VIEWER>\arch-core.js`), and for context only `..\workstream-d\` outputs. The scripts write only inside this folder.

## 6. Deliverables

- This file.
- `P01-u16-columns.cjs` / `P01-u16-columns.json` - Task 1 columns, sharing, permutation and name-table controls.
- `P02-texinfo-db-join.cjs` / `P02-texinfo-db-join.json` - Task 2 families, DB arrays, hash/position/KTID joins.
- `P03-db-object-join.cjs` / `P03-db-object-join.json` - bounded characterization of the DB object graph.