# Workstream C - reproduction commands

All scripts live in `<RESEARCH_ROOT>\workstream-c\` and are run with Node 24 from that folder:

```powershell
cd <RESEARCH_ROOT>\workstream-c
node 01-id-lists.cjs          # identifier-list inventory + group attachment  -> 01-id-lists.json
node 02-tev-structure.cjs     # TEV field inventory, runs, duplicates, inversions
node 03-record-fields.cjs     # w0/w3/w5 field tests (cumulative-offset test)
node 04-ordering.cjs          # archive order vs TEV numeric order vs w0.hi
node 05a-bin-inventory.cjs    # .bin files: only 170b1e1e.bin is ARCH       -> 05a-bin-inventory.json
node 05b-magic-census.cjs     # install file formats and sizes              -> 05b-magic-census.json
node 05c-formats.cjs          # header dump of .fdata / .file / video .bin
node 06-crossref-container.cjs # hashes inside the text container
node 06b-hash-collisions.cjs  # collisions + stray references (fixed groups)
node 07a-small-files.cjs      # json/ini/rdb/rdx inspection
node 07b-rdb-names.cjs        # readable names in root.rdb (none found)
node 07d-install-scan.cjs     # string + KT-hash scan of .fdata/.file/.rdb/.rdx/.exe/.dll -> 07d-install-scan.json
node 08-hash-files.cjs        # per-file analysis of promising hash hits (incl. 2.59 GB chunked file)
node 09-tev-associations.cjs  # TEV <-> line evidence + block list             -> 09-tev-blocks.json
node 09b-w4-function-of-id.cjs # w4 per attached ID for every companion pair
node 10a-hash-invert.cjs      # attempt to name the 0x15f4d409 constant
node 11-build-mapping.cjs     # mapping JSON + conversations JSONL            -> 11-mapping.json, 11-conversations.jsonl
node 11b-attach-reconcile.cjs # exact attachment counts, list vs hash
node 12-authoritative-order.cjs # ordering metrics with hash-named TEV ids
node 13-collection-counts.cjs # collection 31,595 / event lines 21,951
node 14-verify-small.cjs      # five copies identical; 39 multi-w4.lo IDs (34/3/2)
node 14b-hash-count.cjs       # 25,304 identifier strings = 25,304 hashes, no collision
```

Notes:
- `lib.cjs` is the shared loader (container path, tables, groups, identifier index).
- `07c-install-scan.cjs` is an earlier version of the install scan superseded by `07d` (it fails on files above 2 GiB); keep for history only.
- Runtime: the install scan reads ~13.7 GB and takes several minutes; all other scripts run in seconds to a minute.
- The scan skips the 448 video `.bin` files (EBML/Matroska) and the 8 `.bmp` files; this is stated in the findings.
