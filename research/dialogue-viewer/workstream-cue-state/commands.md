# Workstream CUE-STATE - reproduction commands

All scripts are read-only (they read the extraction and write only into this folder).
Run from this folder with Node 24 (any recent Node with BigInt/fetch-free APIs works).

| # | Script | Command | Output |
|---|---|---|---|
| 1 | CS01_inventory.cjs | `node CS01_inventory.cjs "<EXTRACTION_ROOT>" .` | cs01-inventory.json |
| 2 | CS02_hexdumps.cjs | `node CS02_hexdumps.cjs "<EXTRACTION_ROOT>" .` | cs02-hexdumps.txt |
| 3 | CS03_census.cjs | `node CS03_census.cjs "<EXTRACTION_ROOT>" .` | cs03-census.json |
| 4 | CS04_templates.cjs | `node CS04_templates.cjs "<EXTRACTION_ROOT>" .` | cs04-templates.json |
| 5 | CS05_id_positions.cjs | `node CS05_id_positions.cjs "<EXTRACTION_ROOT>" .` | cs05-id-positions.json |
| 6 | CS06_names.cjs | `node CS06_names.cjs "<EXTRACTION_ROOT>" .` | cs06-names.json |
| 7 | CS07_name_census.cjs | `node CS07_name_census.cjs "<EXTRACTION_ROOT>" .` | cs07-name-census.json, cs07-names-sounds.json, cs07-names-configs.json, cs07-sfxv.json |
| 8 | CS08_state_names.cjs | `node CS08_state_names.cjs "<EXTRACTION_ROOT>" .` | cs08-state-names.json |
| 9 | CS09_state_dump.cjs | `node CS09_state_dump.cjs "<EXTRACTION_ROOT>" "<RESEARCH_ROOT>\workstream-cue-state"` | cs09-state-dump.txt, cs09-big-state-names.json |
| 10 | CS10_bigstate_dump.cjs | `node CS10_bigstate_dump.cjs` | (stdout; header of the 366,608-byte state) |
| 11 | CS11_idspace_tests.cjs | `node CS11_idspace_tests.cjs "<EXTRACTION_ROOT>" "<RESEARCH_ROOT>" .` | cs11-idspace-tests.json |
| 12 | CS12_crossrefs.cjs | `node CS12_crossrefs.cjs "<EXTRACTION_ROOT>" "<RESEARCH_ROOT>" .` | cs12-crossrefs.json |
| 13 | CS13_probe_unnamed.cjs | `node CS13_probe_unnamed.cjs` | (stdout; unnamed 432-byte config dump and family profile) |
| 14 | CS14_subnodes_and_state_params.cjs | `node CS14_subnodes_and_state_params.cjs "<EXTRACTION_ROOT>" "<RESEARCH_ROOT>" .` | cs14-subnodes-state-params.json |
| 15 | CS15_bigstate_entries.cjs | `node CS15_bigstate_entries.cjs "<EXTRACTION_ROOT>" "<RESEARCH_ROOT>" .` | cs15-bigstate-entries.json |
| 16 | CS16_coverage_and_edges.cjs | `node CS16_coverage_and_edges.cjs "<EXTRACTION_ROOT>" "<RESEARCH_ROOT>" .` | cs16-coverage-edges.json |
| 17 | CS17_bus_and_sfxv.cjs | `node CS17_bus_and_sfxv.cjs "<EXTRACTION_ROOT>" .` | cs17-bus-sfxv.json |
| 18 | CS18_ordering_selectors.cjs | `node CS18_ordering_selectors.cjs "<EXTRACTION_ROOT>" .` | cs18-ordering.json |
| 19 | CS19_final_checks.cjs | `node CS19_final_checks.cjs "<EXTRACTION_ROOT>" .` | cs19-final-checks.json |
| 20 | CS20_quick_header_census.cjs | `node CS20_quick_header_census.cjs` | (stdout; flags, +0x2c, table offset, size set) |
| 21 | CS21_unnamed.cjs | `node CS21_unnamed.cjs` | (stdout; +0x28 census for the 968 unnamed records) |

Reused inputs (read-only, not re-collected): workstream-f/FINDINGS.md, shared-event-audio-model.md,
stream-ids.csv, movie-table.json, sgcbin-dump.txt; workstream-d/findings.md, inventory-summary.md;
workstream-p2-speaker/P02-texinfo-db-join.json; workstream-p1-narrative/FINDINGS.md.

Public format references consulted (documentation only, no game data sent):
vgmstream src/meta/ktsr.c (KTSR reader), bnnm/vgm-tools docs/FORMATS.md,
lunixxx37/NupExplorer nupx/ktsr.py (chunk ids, name obfuscation).
