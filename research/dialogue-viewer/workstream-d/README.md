# Workstream D - scripts and reproduction

All scripts are read-only on game data and write only into this folder (git-ignored local-data).
Run them from any directory with absolute paths as shown.

## Requirements

- Node.js 24 (no packages).
- Python 3 with `av` and `numpy` - only for the decode checks (22_decode.py, 23_decode_multi.py).
- Inputs used below:
  - `%GAME%` = `<GAME_INSTALL>`
  - `%ARCH%` = `%GAME%\ebc8c781\170b1e1e.bin`
  - `%EXTRACT%` = `<EXTRACTION_ROOT>` (payloads + entries.jsonl)
  - `%CATALOG%` = `<TEMP_WORKSPACE>\fsr-catalog-unique.jsonl`
  - `%PROPS%` = `<TEMP_WORKSPACE>\sid-xref\RDBExplorer\RDBExplorer\Databases\all_properties.csv`
    (public RDBExplorer property names; re-clone https://github.com/MrIkso/RDBExplorer if absent)
- `D%` = `<RESEARCH_ROOT>\workstream-d`

## Commands in order

```powershell
# 1. Text-container table inventory (437 text tables) -> tables.jsonl
node D%\01_tables.cjs %ARCH% D%\tables.jsonl
# 2. Selected tables as UTF-8 text (chapter + name table dumps)
node D%\03_dump2.cjs
# 3. Character-name scan of every text table -> name-hits.txt
node D%\04_namescan.cjs
# 4. Object database: decode 3,775 .kidsobjdb (625,107 records) -> kidsobjdb-properties.json, kidsobjdb-watch.json
node D%\05_kidsobjdb.cjs %EXTRACT%\payloads D%
# 5. The 602-entry character record -> char-record-dump.txt
node D%\06_char_record.cjs
# 6. Column statistics of the 24-byte dialogue groups -> columns-24byte.json
node D%\07_columns.cjs
# 7. Sound-bank inventory (52 KTSR banks) -> sound-inventory.json, sound-streams.csv, sound-ids.txt
node D%\08_sound_inventory.cjs %GAME% D%
# 8. Vorbis comment tally -> ogg-comments.json
node D%\09_ogg_comments.cjs %GAME%
# 9. Hash tests: ID lists vs sound ids -> hash-tests.json
node D%\10_hash_tests.cjs
# 10. Per-line cross-tab -> sound-links.json
node D%\11_sound_links.cjs
# 11. Sound/cue record dump and size distribution -> sound-record-dump.txt
node D%\12_sound_record.cjs
# 12. Descriptor sample count vs Ogg granule -> descriptor-link.json
node D%\13_descriptor_link.cjs
# 13. Multiplicity of the descriptor->stream link -> descriptor-multiplicity.json
node D%\14_descriptor_multiplicity.cjs
# 14. Descriptor field tallies -> descriptor-fields.json
node D%\15_descriptor_fields.cjs
# 15. Text objects (UTF-16) -> text-objects.json   (16c is the working version)
node D%\16c_text_objects.cjs
# 16. Dialogue columns vs text-object KTIDs -> speaker-ref.json
node D%\17_speaker_ref.cjs
# 17. Line -> descriptor -> stream link analysis -> link-analysis.json, links-tev.csv
node D%\18_link_table.cjs
# 18. Installed-game inventory -> install-inventory.json
node D%\19_install_inventory.cjs %GAME% %EXTRACT%\entries.jsonl D%\install-inventory.json
# 19. Character model hashes vs catalog file ids (40-value sample)
node D%\21_char_model_join.cjs
# 20. Reconstruct + decode one stream (TEV00_00_000)
node D%\22_extract_ogg.cjs %GAME%\b6e28c40\data\0xe43e617e.file 0 | python D%\22_decode.py
# 21. Reconstruct + decode five streams across channel layouts
node D%\23_decode_multi.cjs D%\decode-samples.ndjson 0x1bc2ab68.file#0 0x272c6efb.file#0 0x4f460572.file#25 0x0c6f9cf8.file#11 0xe43e617e.file#0
python D%\23_decode_multi.py D%\decode-samples.ndjson
Remove-Item D%\decode-samples.ndjson -Force
# 22. Voice-link validation and voicing cross-tabs -> group-validation.json
node D%\24_group_validation.cjs
# 23. Character DB cross-tests
node D%\25_character_db.cjs
# 24. Which ID list each group's hash word resolves to
node D%\26_w2_families.cjs
# 25. Per-layout ID word discovery -> word-resolve.json
node D%\27_word_resolve.cjs > D%\word-resolve.json
# 26. Voice-link validation for all 12 paired groups -> all-groups.json
node D%\28_all_groups.cjs
# 27. u16 columns vs name tables -> name-table-index.txt
node D%\29_name_table_index.cjs
# 28. Export per-line candidate mappings -> candidate-mappings.jsonl
node D%\30_export_mappings.cjs
```

## Script index

| Script | Purpose | Output |
|---|---|---|
| 01_tables.cjs | Inventory all text tables of the dialogue ARCH | tables.jsonl |
| 03_dump2.cjs | Dump tables 18470 and 21231 as UTF-8 | dump-18470-21231.txt |
| 04_namescan.cjs | Search every table string for FSR character names | name-hits.txt |
| 05_kidsobjdb.cjs | Independent KOD/IDOK/RDOK decoder and property tally | kidsobjdb-properties.json, kidsobjdb-watch.json |
| 06_char_record.cjs | Full dump of character record 0x61ad16cf | char-record-dump.txt |
| 07_columns.cjs | u16/u32 column statistics for 24-byte groups | columns-24byte.json |
| 08_sound_inventory.cjs | KTSR stream inventory (counts, channels, durations) | sound-inventory.json, sound-streams.csv, sound-ids.txt |
| 09_ogg_comments.cjs | Vorbis comment metadata tally | ogg-comments.json |
| 10_hash_tests.cjs | KT hash and controls: ID lists vs sound ids | hash-tests.json |
| 11_sound_links.cjs | Per-line ID -> sound cross-tab | sound-links.json |
| 12_sound_record.cjs | Sound/cue record hex dump and size histogram | sound-record-dump.txt |
| 13_descriptor_link.cjs | Descriptor sample count vs stream granule | descriptor-link.json |
| 14_descriptor_multiplicity.cjs | One-to-one vs ambiguous descriptor links | descriptor-multiplicity.json |
| 15_descriptor_fields.cjs | Descriptor field value tallies | descriptor-fields.json |
| 16c_text_objects.cjs | Decode UTF-16 Text objects in kidsobjdb | text-objects.json |
| 17_speaker_ref.cjs | Dialogue columns vs text-object KTIDs | speaker-ref.json |
| 18_link_table.cjs | Line/stream join and grouping analysis | link-analysis.json, links-tev.csv |
| 19_install_inventory.cjs | Installed-game header inventory | install-inventory.json |
| 21_char_model_join.cjs | Character model hashes vs catalog file ids | (stdout) |
| 22_extract_ogg.cjs + 22_decode.py | Reconstruct and decode one Ogg stream | (stdout) |
| 23_decode_multi.cjs + 23_decode_multi.py | Reconstruct and decode several streams | (stdout) |
| 24_group_validation.cjs | Duration/text validation and voicing cross-tabs | group-validation.json |
| 25_character_db.cjs | Character DB sets and cross-tests | (stdout) |
| 26_w2_families.cjs | ID-list resolution per dialogue group | (stdout) |
| 27_word_resolve.cjs | Find the ID word for every record layout | word-resolve.json |
| 28_all_groups.cjs | Duration validation for all 12 paired groups | all-groups.json |
| 29_name_table_index.cjs | u16 columns vs name tables 21247/21250/21251 | name-table-index.txt |
| 30_export_mappings.cjs | Per-line candidate mapping export | candidate-mappings.jsonl |

Superseded drafts (kept for honesty): 02_dump_table.cjs (console encoding), 16_text_objects.cjs and
16b_text_objects.cjs (wrong Text property type), 24's first version (fixed).

Note: `.file` KTSR banks contain no sound-id chunks (only stream blocks), so 08 writes no
sound-ids.txt; the sound-id space comes from the `.srsa` node banks (scripts 10-13).
