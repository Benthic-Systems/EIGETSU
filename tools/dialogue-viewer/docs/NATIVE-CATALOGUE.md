# Native catalogue parser integration

`native-catalogue.js` is a metadata-only adapter for the validated local ARCH
profile. The archive comes from the open game folder (`ebc8c781/170b1e1e.bin`) or
from the optional file picker in Story. It reads native summary and movie-title
tables for the catalogue view; the bridge below adds 16 confirmed dialogue rows.
The dialogue source stays independent. No archive is uploaded, and audio and
media are never handled.

## Reading and lifetime

`native-catalogue-worker.js` reads the archive off the page's thread through
`readCatalogue()`. The file size must match the profile before anything is read.
Then only the header, the index, six catalogue tables, three script containers
and five dialogue tables are read: at most 48 MiB in total, refused before the
first table if the index asks for more. `parseArchive()` below is the older
whole-buffer entry point, kept with the same checks.

A loaded catalogue belongs to the committed source:

- Committing another source of any kind clears the catalogue, its lines, its
  navigation and its status. A folder then gets its own check. An archive picked
  by hand while that source was still loading was picked for it, and stays.
- A canceled or failed selection, or a rejected archive, changes only the status.
  A check that the attempt interrupted runs again on the source that remains.
- A hand-picked archive wins over the automatic check in either order. If it is
  rejected and nothing is loaded, the automatic check runs again.
- The newest hand-picked archive wins. A new pick retires an older one that a
  source selection had paused, so canceling that selection cannot revive it.
- The automatic check looks only in the folder that was just committed: its own
  handle, or its own file list. A saved handle of another folder is not used.
  Several copies in one folder are refused rather than guessed.

## Resource mapping

For `parseArchive()`, use `DialogueArch.parseArch()` to open the local ARCH, then await
`DialogueNativeCatalogue.parseArchive(archive, titleColumns,
cinematicTitleStrings)`. The adapter verifies the ARCH version, count, offset,
exact index bytes and SHA-256 before using ordinals. It also checks that the
verified ordinal mappings are derived from a private copy of the header and
index, so caller-owned parsed entries and mutations during WebCrypto cannot
change routing. SHA-256 is computed with browser WebCrypto; if SHA-256 is
unavailable, parsing fails closed. The index digest authenticates the index
bytes only; it does not authenticate resource payload bytes. Reads use the
captured source byte view and the exact offsets and lengths from the verified
index snapshot. The
adapter's `PROFILE` fixes the native entry ordinals and exact byte shapes:

The accepted ARCH header has 77,121 entries and index offset `0x0cf4ebf0`.
`parseArchive()` rejects a different version, entry count, index offset, or
index digest. The expected SHA-256 for those exact native index bytes is
`9bcec7c3c12cac55a60f93416787a130563b7f95e5ea1478dfecc2f98ec1dc98`.
This value alone does not identify arbitrary payload bytes; runtime validation
hashes the copied index from the supplied ARCH container and checks its copied
header and index-derived entry mappings.

| Resource | ARCH entry ordinal | Shape |
| --- | ---: | --- |
| Summary metadata | 20352 | 457 rows × 28 bytes |
| English summary titles | 20141 | Generic string table; 415 populated titles observed |
| Summary title set | 20341 | Generic string table; 412 populated titles observed |
| Cinematic metadata | 20345 | 201 rows × 12 bytes |
| Cinematic title pointers | 21224 | 601 rows × 8 bytes |
| Cinematic English titles | 21232 | Generic string table, 601 rows |

The generic tables can be opened with the existing `DialogueArch.parseTable()`
path. Build `titleColumns` from validated localized tables, carrying an explicit
`language`, `titleSourceGroup`, and `strings` array for each column. Keep title
source groups distinct from native metadata `nativeGroup` values. Supply the
cinematic title strings separately to `parseArchive(archive, titleColumns,
cinematicTitleStrings)`.

## Bounded D1, D2 and D500 bridge

The integration verifies only three title rows and their exact script index
entries: summary rows 1, 2 and 3; script ordinals 22877, 22880 and 23513. Each
summary row must retain its expected native index, title key, zero category and
reserved word, group 1, variant 0 and flag 9. Each script hash must occur once
at its confirmed ordinal in the already fingerprint-verified index. Its
container must have a nonzero block count at byte 0, an offset list at byte
48, sorted unique in-bounds offsets, and first block offset equal to
`48 + 4 * blockCount`. D500 also checks its confirmed payload SHA-256.

The five dialogue tables at ordinals 20077–20081 must each parse as 13,000
six-word rows of 24 bytes. The existing self-relative string pointer detector
must not identify word2 (event hash) or word4 (reference key) as a pointer.
All rows must have matching full word2 and word4 values across the five tables.
Only the 16 user-confirmed pairs are exposed: D1 rows 0–9, D2 rows 20–24, and
D500 row 6456. Each event hash and low16 reference key must be unique at the
specified row. Text comes from the same local table snapshot through the
existing bounds-checked UTF-8 parser. No wider script, chronology or route
interpretation is added.

## Output and limits

Every result row retains its table-local native index and resource identity.
Summary entries remain separate even when they share a title key. Rows with a
zero raw flag remain present and are marked `flagged: false`. Missing title
keys and empty cinematic title rows stay visible as unmatched rows. Cinematic
title links use only the validated low byte of the pointer record at +4; bad
record indices and duplicate links among titled rows are rejected.

The 415 populated English labels and 412-title set are reported independently.
The parser does not reconcile those counts, merge summary and cinematic rows,
or derive a canonical story order, route, unlock condition, or progression.
Consumers should render each native table in its own raw table order and treat
any cross-table relation as an explicit adapter decision with its own evidence.
The current cross-mode view uses the user's six explicit menu runs, preserves
each boundary, and does not infer a total chronology. Dialogue line links stay
unknown because native title rows do not prove exact scene-to-line membership.

`tests/native-catalogue.test.cjs` and `tests/native-catalogue-read.test.cjs` use synthetic bytes and fabricated labels
only. Its test-only fingerprint is generated from each synthetic index and
never stands in for the native profile. The exact game archive is not bundled
or exported by this change.

## Screenshot chapter labels

The user-confirmed Lunar Chronicles headings map only the explicitly observed menu runs: Group 1 run A to Prologue, Group 6 runs A and B to Chapter V, and Group 7 runs A, B and C to Final Chapter. Each run keeps its original native group number, stable identity and separate run label. Screenshot evidence is scoped to these observed runs; it does not label every native group member or create adjacency between runs.
