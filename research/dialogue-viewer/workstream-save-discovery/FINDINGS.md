# Workstream: save-file discovery (final bounded static sweep)

Date: 2026-12-22 - strictly local, read-only, no game launch. Machine: user's own PC, own saves.

## Task 1 - located save data

The earlier check looked at `<HOME>\Documents\KoeiTecmo` - but Documents on this machine is **redirected to OneDrive** (registry "Personal" = `<HOME>\OneDrive\Documents`), so the save was missed.

Found (exact paths):

| Path | Kind | Size | mtime |
|---|---|---|---|
| `<HOME>\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\SAVEDATA.BIN` | Save container | 155,189,688 B | 2026-12-21 13:12:08 |
| `<HOME>\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\steam_autocloud.vdf` | Steam auto-cloud marker (accountid only) | 52 B | 2026-12-22 05:03 |
| `<HOME>\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\SavesDir\steam_autocloud.vdf` | Steam auto-cloud marker (SavesDir itself is empty) | 52 B | 2026-12-22 05:03 |
| `<STEAM_USERDATA>\284585626\1902690\remotecache.vdf` | Steam Cloud cache manifest tracking the above SAVEDATA.BIN | 346 B | 2026-12-22 05:04 |

Search set checked (all read-only):
- `<HOME>\OneDrive\Documents\KoeiTecmo` - **found** (OneDrive-redirected Documents)
- `<HOME>\Documents\KoeiTecmo` - absent
- `<HOME>\Saved Games` - only `desktop.ini`
- `<HOME>\AppData\Local\KoeiTecmo`, `AppData\Roaming\KoeiTecmo`, `AppData\LocalLow\KoeiTecmo` - absent
- Steam libraries (`<STEAM_DEFAULT>`, `<STEAM_LIBRARY>` per libraryfolders.vdf): app **1902690** "Fate/Samurai Remnant" installed at `<GAME_INSTALL>`; Steam userdata for app 1902690 holds only `remotecache.vdf` (no save files)
- Game install dir: no save files. 451 `.bin` files (12.8 GB) under `ebc8c781\` are EBML-style game assets (install-time mtimes 2026-12-16, header contains "webm"), not saves. `FateSRAA` is an anti-aliasing mod prototype.

## Task 2 - readable metadata assessment

`SAVEDATA.BIN` was analysed statically (see scripts 01-05, outputs 01_inventory.json ... 05_regions.json).

- **No magic / headerless**: first bytes `3a c0 cc 7d 11 c9 a2 da ...` match no known container magic (by inspection - this comparison is not backed by a script); nothing plaintext at offset 0.
- **Entropy** (64 KiB blocks): max 7.998, mean 3.84; 1137 high-entropy blocks, 1231 all-zero blocks, 1 low block.
- **Layout** = two variable-length encrypted/compressed blobs in a fixed-size container:
  - Blob A: offset 0 .. 0x0320009D (52,428,958 B; runs 158 bytes past the 0x03200000 = 50 MiB slot boundary)
  - zero gap 0x0320009D .. 0x07F000BC
  - Blob B: offset 0x07F000BC (133,169,532) .. 0x094001B5 (155,189,685), 22,020,154 B used of 22,020,536 B
  - The two blobs are distinct (different SHA-256), i.e. two different payloads (candidate slots / save + system data) - slot semantics not identifiable statically.
- **Strings**: 129,289 ASCII runs >= 6 chars, longest 17 chars; **0** UTF-16 strings (bounded: ASCII and ASCII-only UTF-16LE were tested; non-ASCII UTF-16, UTF-16BE, Shift-JIS and runs shorter than 6 chars were not); 12 keyword hits (`ver`, `edo`, `flag`) are coincidental substrings inside short random runs, not structured text.
- **Conclusion**: the payload is encrypted and/or compressed; no plaintext chapter, route, flag or progression tables are exposed. Per the hard limits, no decryption/unpacking was attempted. **Protected, metadata not readable.**

## Task 3 - assessment

Can save metadata serve as a chapter/route/progress identifier source for the viewer?

**No, not statically - Verified** (directly observed: no readable identifiers in plaintext; payload is high-entropy with no structure).
Whether the *decrypted* save contains chapter/route flags is **Unknown** - it would require the game's decryption key/logic, which is out of scope for this sweep.

Top remaining unknown: whether the decrypted payload contains chapter/route identifiers at all, and what the two blobs (A/B) represent.

## Files
- `01_inventory.py` / `01_inventory.json` - file stat, header, entropy, byte histogram
- `02_entropy_map.py` / `02_entropy_map.json` - block entropy map + RLE layout
- `03_boundaries.py` - boundary hexdumps (console)
- `04_strings.py` / `04_strings.json` - ASCII/UTF-16 strings + keyword scan (counts only)
- `05_regions.py` / `05_regions.json` - blob extents, SHA-256 comparison
