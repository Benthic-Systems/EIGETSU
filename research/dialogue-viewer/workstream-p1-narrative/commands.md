# Commands - workstream P1

All commands are run from this folder (Windows, PowerShell, Node.js 24):

```powershell
cd <RESEARCH_ROOT>\workstream-p1-narrative
node P1-01-strtg-positions.cjs   # 823 STRTG hashes in 0x590f6c1f.file: positions, spacing, context  -> P1-01-positions.json
node P1-02-framing.cjs           # stream walk: framing covers 100% of the file                        -> P1-02-framing.json
node P1-03-fields.cjs           # header chain, chunk fields, Ogg pages, Vorbis comments             -> P1-03-fields.json
node P1-04-oggprobe.cjs         # Ogg start at +0x40 and Ogg CRC32 verification of the XOR           -> P1-04-crc.json
node P1-05-references.cjs       # reference/graph tests, order tests, duration-vs-text cross-check  -> P1-05-references.json
node P1-06-c955745d.cjs         # same decode for 0xc955745d.file + cross-file occurrences           -> P1-06-c955745d.json
node P1-07-strtg-profile.cjs    # STRTG id shape, dialogue rows, text samples, languages             -> P1-07-strtg-profile.json
node P1-08-extras.cjs           # content sample, missing-ID row, Vorbis parameters, sizes           -> P1-08-extras.json
node P1-09-edgechecks.cjs       # duplicate event ids, identical Vorbis ID page                      -> P1-09-edgechecks.json
node P1-10-chance.cjs           # expected-by-chance vs observed hash occurrences per family         -> P1-10-chance.json
```

Inputs (read-only):

- Installed game: `<GAME_INSTALL>` - in particular
  `b6e28c40\data\0x590f6c1f.file` and `b6e28c40\data\0xc955745d.file`.
- Dialogue container `ebc8c781\170b1e1e.bin`, loaded through `../workstream-c/lib.cjs`
  (which uses `<DIALOGUE_VIEWER>/arch-core.js`).

No game or repository file is written; each script only writes its JSON output in this folder.
