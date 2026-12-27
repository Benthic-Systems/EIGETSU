# Workstream D - inventory summary (installed game, read-only)

Date: 2026-12-22. Source: `<GAME_INSTALL>`.
Method: container headers and index entries only; no asset payload was extracted or copied for this table.
Reproduce with `19_install_inventory.cjs` (see README.md in this folder).

## Top-level containers

| Container | Files | Bytes |
|---|---:|---:|
| `.fdata` (PDRK/IDRK archives), under `b6e28c40` | 1,536 | 11,633,639,387 |
| `.file` (IDRK payloads), under `b6e28c40\data` | 53 | 1,995,198,721 |
| `.bin` (media + one ARCH), under `ebc8c781` | 451 | 12,881,291,506 |

`.bin` breakdown by magic: 448 WebM/VP9, 2 ASF, 1 ARCH (`170b1e1e.bin`, the dialogue/text container, 219,845,648 B).
Engine files (exe 62,927,488 B, dlls, logs, capture bmp) are additional and not game assets.

## .fdata entry inventory (141,499 entries parsed, 0 header errors)

The 1,536 archives hold 141,499 IDRK entries - exactly the entry count of the verified extraction.
Entries are counted by type id and mapped to the extraction's extension. Sizes are on-disk entry spans
(compressed size for compressed entries).

| Extension | Entries | On-disk bytes | Archives containing |
|---|---:|---:|---:|
| g1t | 25,971 | 6,578,542,152 | 577 |
| g1s | 52,056 | 2,478,605,280 | 1 |
| g1m | 5,996 | 1,273,730,848 | 623 |
| efpl | 345 | 666,775,757 | 4 |
| g1a | 9,812 | 317,349,519 | 104 |
| srsa | 221 | 171,799,005 | 11 |
| kidsobjdb | 3,775 | 71,899,650 | 336 |
| 5b2970fc | 38 | 24,914,581 | 38 |
| g1em | 18 | 19,729,399 | 17 |
| g1e | 3,250 | 10,369,693 | 17 |
| g1mx | 57 | 8,360,817 | 9 |
| ktid | 12,298 | 2,282,972 | 1,074 |
| oid | 5,186 | 1,878,624 | 622 |
| kts | 4,176 | 496,520 | 436 |
| sgcbin | 1 | 1,486 | 1 |
| ... (remaining extensions) | ... | ... | ... |

Full machine-readable table: `install-inventory.json` (byExtension, byType, archivesForSound).

Sound-related archives: the 221 `.srsa` banks live in 11 `.fdata` archives
(0x14acc903, 0x1bdfea26, 0x2d5ce3a5, 0x30aadfed, 0x3ed9dd24, 0x7ce0390e, 0x8baaa1ce,
0xb9cea42b, 0xd7d084c1, 0xf53cc20c, 0xf5b887d6); the single `.sgcbin` mixer config is in
`0x8baaa1ce.fdata`. The `.kts` files are GSTK texture-slot tables, not sound banks.

## .file sound banks (52 KTSR banks + 1 MP4)

| Measure | Value |
|---|---:|
| IDRK containers | 53 |
| KTSR Ogg banks (TSRS wrapper) | 52 |
| KTSR bytes | 1,994,780,624 |
| Ogg streams (KOVS blocks) | 23,157 |
| Ogg pages | 493,744 |
| Ogg packets | 9,666,063 |
| Stream block bytes | 1,993,120,788 |
| Total granule seconds at 48 kHz | 116,987.8 (about 32.5 h) |
| Channels | mono 22,733; 6-ch 252; stereo 107; 4-ch 65 |
| Sample rate | 48,000 in all 23,157 |
| Streams with identification + comment + setup headers | 22,905 |
| Streams with BOS page / EOS page / sequential pages | 23,157 / 23,157 / 23,157 |

Duration buckets (all streams): <1 s 2,937; 1-5 s 11,920; 5-15 s 7,993; 15-60 s 100; 60-300 s 206; >300 s 1.
Full per-stream table: `sound-streams.csv`.

## .srsa node banks (221 files)

| Measure | Value |
|---|---:|
| Files | 221 |
| Bytes (extracted) | 247,664,736 |
| Bytes (on disk in .fdata) | 171,799,005 |
| KTSR node banks | 221 |
| Sound chunks (C5CCCB70) | 32,402 (239,946,320 B) |
| Distinct sound ids | 32,126 |
| Cue chunks (BD888C36) | 28,884 |
| Distinct cue ids | 28,692 |
| Sfx-variation chunks (836FBECA) | 95 |
| State containers (A9D23BF1) | 5 |

## Dialogue container 170b1e1e.bin (ARCH)

| Measure | Value |
|---|---:|
| Bytes | 219,845,648 |
| Index entries | 77,121 |
| Text tables (verified layout) | 437 |
| Language groups | 97 (85 five-member, 12 singleton) |
| Lines in five-member groups | 92,484 |
| Collection entries (ja/en text) | 31,595 |
| Distinct companion IDs | 25,305 |
| Five-copy ID lists | 12 (ADV 195, TEV 13,000, SP 1,141, SCV 10,005, SIVA 1,080, SIVCN 480, SIV 1,170, SIVE 960, SIVM 35, SIVSM 1,000, SIVVC 360, STRTG 915) |

## Reference: extraction corpus

The verified extraction `<EXTRACTION_ROOT>` has 141,499 files, 36,258,376,893 B -
the same entry count as the install's .fdata inventory, so the installed archive set is fully covered by it.
