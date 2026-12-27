# Workstream E - reproduction commands

Run with Node 24 from `<RESEARCH_ROOT>\workstream-e`:

```powershell
cd <RESEARCH_ROOT>\workstream-e
node E01-languages.cjs             # language coverage matrix              -> E01-languages.json
node E02-orphans.cjs               # unreferenced IDs, rows without IDs    -> E02-orphans.json
node E03-E04-ids.cjs               # ID shapes, serials, sequence gaps      -> E03-E04-ids.json
node E05-duplicates.cjs            # duplicate / alternate text            -> E05-duplicates.json
node E05b-duplicate-detail.cjs     # same ID attached to differing text
node E06-dev-strings.cjs           # developer / debug markers
node E08-crosswork.cjs             # names from other Fate works
node E09-catalogue.cjs            # build the catalogue                   -> E09-catalogue.jsonl
node E10-details.cjs               # supporting details (empty groups, SCV serials, sums)
node E11-mismatch-vs-unattached.cjs # 50 unattached TEV ids == 50 list/hash mismatches
node E13-collection-counts.cjs     # 31,595 collection entries, 21,951 identifier-bearing
```

`lib.cjs` is the shared read-only loader (container path, parsed tables, groups, identifier index).
The install-wide scans referenced in the report are in `..\workstream-c\` (`07d-install-scan.cjs`, `08-hash-files.cjs`, `10a-hash-invert.cjs`).
No script modifies the game install or repository files; all outputs are written inside this folder.
