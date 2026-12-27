# Manual gameplay observation - session procedure

**Date:** 2026-12-22 · **Author:** EIGETSU research

## What the project owner needs to do

1. Play normally - no mods, no trainers, no process attach, no memory tools. The game's own UI is the instrument.
2. Pick a bounded segment: the prologue plus one chapter (about 1-2 hours).
3. Keep a running note log (any text file), one entry per notable moment, in play order.
4. Optionally take screenshots of the game's own UI (chapter title screens, name plates, choice prompts) - kept local, never published.
5. Stop at the end of the segment and hand over the notes plus screenshot paths. Nothing else is needed.

## What to record (in the note log)

- **Chapter/scene markers:** every chapter title screen or scene transition, as it appears.
- **Dialogue lines:** for each line (or each run of lines), the speaker name plate exactly as shown - or "narration" when there is none. A line identifier: the first ~30 characters of the visible text.
- **Choices:** the prompt text, the options offered, the option chosen, and what followed.
- **Menus:** any story/flowchart/journal screen and its chapter names; any progress indicator.
- **Portraits/backgrounds:** which character portrait and background are on screen during a line, when clearly visible.

## How observations will be matched against existing records

1. The dialogue container is parsed locally with the existing importer (line IDs, text in five slots).
2. Each note line is matched to a record by its text prefix (normalized) within the active TEV block range; ambiguous matches are resolved by sequence alignment (notes are in play order, records are ordered).
3. Output is a labeled set `{lineId, observedSpeaker|null, observedChapter|null, observedChoiceTarget|null, observedPortrait|null, observedBackground|null}`, with matches marked exact / aligned / unmatched.
4. The dialogue text itself never enters the repository; only derived labels do, and the raw notes stay local and git-ignored.

## How each hypothesis is validated

- **Speaker identities:** compare the observed name plate with the block-constant columns (`w2.lo`, `w3.lo`, `w4.hi`) - does a column value track the observed speaker across different blocks, or does a block contain several speakers (killing one-speaker-per-block)? First real ground truth; a column that matches gets Strongly supported, not Verified, until it holds across sessions.
- **Chapter boundaries:** do the observed transitions fall on TEV major changes, and do the chapter-title sprites agree with the observed titles?
- **Choices:** do the chosen branches lead to lines that exist in the container, and do the unchosen options have identifiable target text?
- **Portraits/backgrounds:** does the visible portrait match the `w2.lo`/`w3.lo` index reading from the name table, or a different column?

## How much evidence a short session gives

At a typical reading pace, 1-2 hours yields roughly a few hundred lines - enough to test the column hypotheses on several blocks and capture a handful of chapter boundaries and choices, but not enough for complete routes or a progress denominator. One session can validate or kill the current hypotheses; several sessions across routes would be needed for coverage.

## How existing save progress is protected

- The saves are only read for the session start/end record; nothing in the save folder is modified.
- Before playing, the project owner copies the save folder to a backup (a manual copy; the procedure does not touch the originals).
- Play continues from the existing save or a separate slot if the game offers one; no save editing, no cheats.
- The notes are text; screenshots are of the game's UI only.

## What this would settle and what it would not

Settles (for the observed segment): speaker ground truth, chapter boundary evidence, choice targets, portrait/background association candidates.
Does not settle: full coverage, all routes, optional content, a global progress denominator.

## Governance

Requires the project owner's explicit authorization before execution. No game modification, instrumentation, capture tooling, deployment or published data. Game assets and notes stay local and git-ignored.
