# Workstream F - scripts and reproduction

Read-only research on the installed game. All outputs stay in this folder (git-ignored local-data).

## Requirements

- Node.js 24 (no packages).
- Python 3 with `av` and `numpy` for the decode/probe steps (F11_asf_audio.py, F12_poc_probe.py).
- Inputs:
  - `%GAME%` = `<GAME_INSTALL>`
  - `%ARCH%` = `%GAME%\ebc8c781\170b1e1e.bin`
  - `%EXTRACT%` = `<EXTRACTION_ROOT>` (payloads; .srsa, .sgcbin, .kidsobjdb)
  - `%CATALOG%` = `<TEMP_WORKSPACE>\fsr-catalog-unique.jsonl`
  - `%D%` = `<RESEARCH_ROOT>\workstream-d` (D outputs reused:
    sound-streams.csv, links-tev.csv)
  - `F%` = `<RESEARCH_ROOT>\workstream-f`

## Commands in order

```powershell
# 1. Dump name-bearing groups (19712 BGM titles, 19719 quest names, 21231, 18470) + prefix census
node F%\F01_names.cjs
# 2. Hash-preimage probes: bgmNNN/SE/VOICE/MV conventions against sound ids and movie ids
node F%\F02_bgm_hash.cjs
# 3. BGM descriptors: fields, stream links
node F%\F03_bgm_detail.cjs
# 4. Locate the movie-id records in the ARCH payload
node F%\F04_movie_region.cjs
# 5. Decode the full 448-record movie table
node F%\F05_movie_table.cjs
# 6. Join movie table values with real WebM durations/resolutions
node F%\F06_movie_values.cjs
# 7. Context around event-ID hits inside .file banks
node F%\F07_kovs_context.cjs
# 8. Map all 23,157 streams to their event IDs -> stream-ids.json/csv
node F%\F08_stream_ids.cjs
# 9. BGM streams, bank organisation, direct-vs-sample agreement
node F%\F09_bgm_streams.cjs
# 10. Mixer bus table of the one .sgcbin
node F%\F10_sgcbin.cjs
# 11. Extract short local Ogg samples (voice + BGM)
node F%\F11_extract_samples.cjs F%\assets 0xe43e617e.file#0 0x272c6efb.file#1
# 12. Decode 10 s of MV00_03's embedded WMA to WAV (local sample)
python F%\F11_asf_audio.py %GAME%\ebc8c781\41def5c7.bin F%\assets\MV00_03-asf-audio-10s.wav 10
# 13. Probe MV00_03 streams
python F%\F12_poc_probe.py
# 14. Candidate TEV00_03 lines for the PoC
node F%\F12_poc_data.cjs
# 15. MV two-part name coverage of the 451 movies
node F%\F13_mv_coverage.cjs
# 16. Write poc-timeline.json
node F%\F14_poc_timeline.cjs
# 17. KOVS offset distribution (all +0x20)
node F%\F15_kovs_offset.cjs
```

## Script index

| Script | Purpose | Output |
|---|---|---|
| F01_names.cjs | Name-bearing group dumps and ID prefix census | names-dump.txt |
| F02_bgm_hash.cjs | bgmNNN / SE / VOICE / MV hash probes | bgm-mv-hash.json |
| F03_bgm_detail.cjs | BGM descriptor fields and stream links | bgm-detail.json |
| F04_movie_region.cjs | Movie-id clusters in the ARCH payload | movie-region.json |
| F05_movie_table.cjs | Full 448-record movie table | movie-table.json |
| F06_movie_values.cjs | Movie table values vs WebM metadata | movie-values.json |
| F07_kovs_context.cjs | Bytes around event-ID hits in .file banks | kovs-context.txt |
| F08_stream_ids.cjs | Stream -> event-ID mapping and family census | stream-ids.json, stream-ids.csv |
| F09_bgm_streams.cjs | BGM streams and direct-vs-sample agreement | bgm-streams.json |
| F10_sgcbin.cjs | Mixer bus/preset names of the .sgcbin | sgcbin-dump.txt |
| F11_extract_samples.cjs | Short local Ogg samples | assets/*.ogg |
| F11_asf_audio.py | WMA -> WAV sample of MV00_03 | assets/MV00_03-asf-audio-10s.wav |
| F12_poc_probe.py | PyAV probe of MV00_03 streams | (stdout) |
| F12_poc_data.cjs | TEV00_03 candidate lines with streams | (stdout) |
| F13_mv_coverage.cjs | MV two-part name coverage | (stdout) |
| F14_poc_timeline.cjs | PoC timeline document | poc-timeline.json |
| F15_kovs_offset.cjs | KOVS offset distribution | (stdout) |

## Deliverables

- `FINDINGS.md` - evidence-labelled results.
- `shared-event-audio-model.md` + `shared-event-audio-model.schema.json` - the shared model.
- `poc-MV00_03.md` + `poc-timeline.json` - the proof-of-concept cutscene.
- `assets/` - short local samples (git-ignored with the rest of local-data).
