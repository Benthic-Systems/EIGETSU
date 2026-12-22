# Workstream C - Chapter, scene and conversation research (Fate/Samurai Remnant)

Research folder: `<RESEARCH_ROOT>\workstream-c\` (git-ignored).
Read-only: no game file or project source file was modified. Every number below comes from the scripts in this folder (see `commands.md`).

Evidence labels used: **Verified** (reproduced directly from bytes/fields), **Strongly supported** (statistical or multiple independent signals), **Hypothesis** (plausible, not proven), **Unknown** (no evidence).

## 0. Environment

- Text container: `<GAME_INSTALL>\ebc8c781\170b1e1e.bin`, 219,845,648 bytes, 77,121 ARCH index entries, 437 text tables, 97 language groups (85 five-member, 12 singleton), 92,484 lines in five-member groups.
- Install census (05b): 2,063 files, 26.64 GB. By extension: 1,536 `.fdata` (header `PDRK0000`, 11.63 GB), 451 `.bin` (12.88 GB), 53 `.file` (header `IDRK0000`, 2.00 GB), 8 `.bmp`, 5 `.dll`, 2 `.rdb` (`_DRK0000`), 2 `.rdx`, 1 `.exe`, plus ini/json/log/txt.
- **Verified:** of the 451 `.bin` files only `170b1e1e.bin` is an ARCH container. The other 448 are EBML/Matroska video (12.60 GB; magic `1A45DFA3`, encoder tag "TMPGEnc Video Mastering Works"). Two more `.bin` files have a private binary header. So there is exactly one text/ARCH container in the install.
- `.fdata`, `.file`, `.rdb` are Koei Tecmo data blobs (`PDRK0000` / `IDRK0000` / `_DRK0000`). `root.rdb` contains no readable file names (only the literal `data/`); no name table is available for cross-referencing.

## 1. Identifier lists and their companion dialogue groups

Method (01, 06b, 14): parse all 437 tables, keep identifier-list groups (`arch.isIdList`), index every identifier string by its KT name hash, then attach each dialogue row by looking its hash words up in that index.

**Verified:** the container holds 12 identifier-list groups (60 tables; every five-member set is identical string for string). Each pairs with a dialogue group by hash attachment:

| id list (5 copies) | contents | rows | companion dialogue group | rows attached |
|---|---|---|---|---|
| 22424-22428 | ADV 195 | 195 | 19436-19440 (R=20) | 195/195 |
| 22458-22462 | TEV 11,868 + BT 730 + 0 402 | 13,000 | 20077-20081 (R=24) | 12,596/13,000 TEV/BT (+2 SCV coincidences) |
| 22467-22471 | MV 790 + SP 168 + NR 82 + CH 51 | 1,141 | 21236-21240 (R=12) | 1,091/1,141 |
| 22472-22476 | SCV 6,449 | 10,005 | 21470-21474 (R=24) | 6,446/10,005 |
| 22477-22481 | SIVA 1,080 | 1,080 | 21505-21509 (R=20) | 1,080/1,080 |
| 22482-22486 | SIVCN 480 | 480 | 21510-21514 | 480/480 |
| 22487-22491 | SIV 1,170 | 1,170 | 21515-21519 | 1,170/1,170 |
| 22492-22496 | SIVE 960 | 960 | 21520-21524 | 960/960 |
| 22497-22501 | SIVM 35 | 35 | 21525-21529 | 35/35 |
| 22502-22506 | SIVSM 1,000 | 1,000 | 21530-21534 | 1,000/1,000 |
| 22507-22511 | SIVVC 360 | 360 | 21535-21539 | 360/360 |
| 22513-22517 | STRTG 823 | 915 | 22241-22245 (R=24) | 823/915 |

- 25,304 distinct identifier strings, 25,304 distinct hashes, **no hash collision among them** (14b).
- Two 1,000-row groups (20133, 21287) share a count with the SIVSM list but attach nothing (all-empty tables).
- SCV and SIVA hashes also occur twice / once inside the TEV group at rows 1077, 7558 (SCV) and 5568 of the SCV group. With ~2.3 such word coincidences expected by chance for SCV in 390,000 words, these are treated as **coincidences, not references**.

## 2. TEV identifier structure

Shape `TEV<major>_<minor>_<zzz>` (02, 12). The 13,000-row list contains 11,868 TEV strings, 730 BT strings and 402 `0` placeholders.

**Verified:**
- 33 distinct majors: 0-8, 100-108, 200-203, 302, 400-406, 444, 500, 600. 379 distinct minors. 10,990 distinct TEV strings; 209 IDs repeat (max 19 times).
- The list is not sorted: 469 descents between consecutive TEV rows (list strings) / 461 with hash-named IDs. 1.82% of all pairs are inverted relative to numeric order (merge-count).
- Spearman(row index, TEV numeric rank) = **0.9916**: archive order and TEV numeric order agree almost perfectly but not completely.
- 878 duplicate-ID pairs: the Japanese text is identical in 875, English in 877.
- Hash vs list position: 50 rows where the hash names a different ID than the row's list string (e.g., a contiguous block around rows 5721-5740 where the list says `TEV107_06_xx` but the hash says `TEV107_04_xx`). The hash is the authoritative key (README), so the list order is not authoritative.

**Strongly supported:**
- `zzz` behaves like a line counter inside a minor block: for consecutive rows in the same minor run, delta(zzz) equals delta(w4.lo) in 10,659 of 10,960 steps (97.25%).
- TEV block descents coincide with `w4.lo` decreases: 437 of 461 (94.8%), against 18.4 expected by chance and a best non-zero shift of 69 (12).
- Of 908 TEV minor runs in list order: 819 have contiguous zzz sets; run starts at zzz=0 for 404, at 1 for 25, elsewhere for 479 (interrupted runs continue after out-of-order insertions).

**Hypothesis:**
- `major` = story block / category, `minor` = scene, `zzz` = line inside the scene. Only the grouping behaviour is verified; the names are guesses.
- `w0.hi` is a coarse grouping index of roughly 1000-row banks. It has 12 values, 583 changes, **453 coincide with TEV major changes (26.1 expected)** but it is not monotonic (285 decreases, ranges interleaved across majors). It is **not** a verified chapter.

**Unknown:** the meaning of each TEV field, chapter names, speaker, voice, route/ending.

## 3. Candidate chapter / scene / conversation associations

| level | candidate | evidence | status |
|---|---|---|---|
| conversation | TEV/BT ID -> dialogue rows | KT hash of the ID equals record word 2; 12,598 rows attach; duplicate IDs have identical text (875/878 ja) | **Verified** |
| scene | TEV `major_minor` block -> consecutive rows | rows share the minor prefix; zzz and w4.lo step together 97.25%; 819/908 runs contiguous | grouping Verified, "scene" meaning **Hypothesis** |
| chapter | TEV major -> row range | each major occupies a row range; w0.hi changes coincide 453/583 | grouping Verified, "chapter" meaning **Hypothesis** |
| chapter | w0.hi value -> chapter | 12 values, 285 decreases, interleaved across majors | **Unknown / not supported** |

TEV major row ranges (list order, 02/12): TEV000 0-4379, TEV001 424-1077, TEV002 1078-4489, ... TEV500 9988-11325, TEV600 11326-12644. The 0xx block (majors 0-8) and the 4xx block (400-406, 444) are heavily interleaved; 1xx is sequential; 2xx/302 interleave; 5xx and 6xx are contiguous. First appearances are in ascending major order except TEV302 (row 6186) before TEV203 (6334) and TEV444 (7188) before TEV400 (7198).

Rows 12,645-12,999 are entirely empty (identifier `0`, all five languages empty): the explicit **Unclassified** tail. Altogether 402 rows in 23 runs are unclassified (see `11-mapping.json`).

## 4. Ordering: archive order vs story order

- **Verified:** archive order is not TEV numeric order (469 descents, 1.82% inverted pairs) but agrees on 98.18% of pairs (Spearman 0.9916). Neither order is proven to be chronology.
- **Hypothesis:** the list is ordered by event flow and the TEV numbers are a naming scheme that restarts per block; the divergences cluster in the 0xx and 4xx blocks where majors interleave.
- **Unknown:** actual story chronology, route order, chapter numbering. No resource in the install was found that carries ordering or chapter metadata (Section 5).

## 5. Cross-resource references

Method: (a) string search for every known identifier across all `.fdata`/`.file`/`.rdb`/`.rdx`/`.exe`/`.dll` (11.1 GB, chunked so no file is skipped); (b) aligned u32 KT-hash search with a bitmap prefilter over the same data (07d), then per-file analysis of the promising files (08).

**Verified results:**
- **Zero identifier strings** occur outside the text container (0 hits in 13.7 GB; the 448 video `.bin` files were skipped after their formats were identified).
- 34,997 aligned hash hits vs **20,192 expected by chance** in the same bytes. The excess is concentrated in exactly two `.file` resources:
  - `b6e28c40/data/0xc955745d.file` (231,825,032 bytes): 4,596 hits / 4,545 distinct. Families: SCV 4,340 (of 6,449 SCV IDs = 67%, ~50x the 87 expected), TEV 154 (expected 148), SIV 16, SIVA 15, MV 13, SIVE 11, SIVSM 11, BT 10, STRTG 9, ADV 6, SIVVC 6, SIVCN 5.
  - `b6e28c40/data/0x590f6c1f.file` (47,399,368 bytes): 891 hits. STRTG 822 of 823 IDs (~350x the 2.3 expected), TEV 39, SCV 9, SIVSM 5, ...
  - `0x38f972af.fdata` (2.59 GB): 3,546 hits vs 3,817 expected -> chance. `.exe`: 74 vs 92.7 -> chance.
- Hits are scattered, not clustered: no more than 2 hits within 64 bytes anywhere, so there are no ID arrays, only isolated per-record references.
- Around each hit the words look like a record: `0, 0, 0x15f4d409, X, <id hash>, 0x20, Y, 0, 0`. The constant `0x15f4d409` is **not** the KT hash of about 110 simple candidate names (10a) - **Unknown**.

**Interpretation (Hypothesis):** these two `.file` resources are hash-keyed record tables that reference SCV and STRTG identifiers. Their semantics, and what X/Y mean, are unknown. This is the only verified cross-resource ID reference found in the install.

## 6. Text categories

**Verified:** identifier families present are TEV, BT, ADV, MV, SP, NR, CH, SCV, SIV, SIVA, SIVCN, SIVE, SIVM, SIVSM, SIVVC, STRTG. BT IDs form one contiguous block inside the TEV list (rows 6,456-7,187, 730 BT + 2 zeros), so the "battle talk" family is interleaved in the same event list as TEV.

**Hypothesis:** families may name event types (TEV talk event, BT battle talk, ADV adventure, MV movie, CH chapter?, SP special?, NR ?, SIV* script variables?, SCV ?, STRTG strategy?). Prefix meanings are undocumented.

**Unknown:** which lines are main story, optional events, or other categories. Nothing in the text container or the install distinguishes them that this research could verify. The numeric blocks (0xx, 1xx, 2xx, 4xx, 5xx, 6xx) are grouping candidates only.

## 7. Contradictions and caveats preserved

- `w4.lo` is 1:1 with TEV IDs when IDs are taken from list position (0 IDs with several values), but 39 hash-named TEV IDs (34 with two, 3 with three, 2 with five) have several `w4.lo` values (14). The two statements differ only because 50 rows disagree between list position and hash.
- Descent/reset coincidence depends on the ID source: 453 of 469 (list strings) vs 437 of 461 (hash-named) vs the README's 442 of 467. All three agree in substance (94.6-96.6% vs 4% baseline).
- Hash search covers 4-byte aligned occurrences only (string search covers all offsets). One 2.59 GB `.fdata` exceeded Node's 2 GiB buffer limit and was scanned in chunks.
- The two SCV hits inside the TEV group are at chance level and are not treated as references.

## 8. Deliverables

- This report: `FINDINGS.md`.
- Mapping JSON: `11-mapping.json` (companions, ordering evidence, TEV majors/blocks, cross-resource references, Unclassified set).
- Per-ID conversations: `11-conversations.jsonl` (11,672 attached IDs, each with its row list and evidence string).
- Supporting data: `01-id-lists.json`, `05a-bin-inventory.json`, `05b-magic-census.json`, `07d-install-scan.json`, `09-tev-blocks.json`.
- Viewer schema recommendation: `viewer-mapping-schema.md`.
- Scripts and commands: `commands.md`.
