# Reader Mode - final design and implementation proposal

**Date:** 2026-12-22 · **Author:** EIGETSU research

## Premise

Reader Mode depends only on established data: 92,484 aligned lines with five verified language slots, stable line IDs, text-only records, and per-line language presence. It is formally independent of narrative reconstruction - no speaker, chapter, route or chronology dependency.

## What exists today (preliminary, PR #99)

A continuous single-language layout (English default) with a per-line translation reveal (hover/tap), sharing the loaded container and the result list with the other modes. Reading state (`eigetsu-reader-state/1`) records line, mode and filters; only Research consumes it.

## Design

- **Reading surface:** one continuous document, generous measure (~65-75 characters), comfortable line height, serif body with the existing bundled fonts. Each line is a block with its primary text; the translation is revealed per line, never forced.
- **Multilingual comparison:** a language selector for the primary slot (any of the five), the reveal showing a chosen secondary language. Optional "compare" toggle shows the secondary inline under the primary for bilingual reading. Empty slots are shown as an explicit "(no text in this language)" placeholder, never silently skipped.
- **Navigation:** by line ID (jump box), by structural group/line, and by provisional event groupings - always labelled provisional, with verified association chapters shown only as candidates if a mapping is loaded. No chapter names are invented.
- **Search:** Reader inherits the active filter from Research today with no visible way to see or clear it. Proposal: a compact filter indicator with a clear button in Reader, and a minimal search field scoped to the reader list (reusing the existing search keys - no new data).
- **Reading-state persistence:** persist `lineId`, filters, **and the primary/reveal languages** in `eigetsu-reader-state/1` (a schema addition - the languages are currently a viewer preference; the roadmap records this gap). Restore on load with graceful fallback for missing lines; keep the Reset button.
- **Verified voice associations:** per-line voice badge from the verified ID links (STRTG/SCV/ADV/TEV families; `eigetsu-$1/1`), playing from local banks when the user has the game folder. Badge shows "voice" - never a speaker. Unlinked lines show nothing.
- **Accessibility:** keyboard next/back, focus retention on reveal, the `/` search shortcut (existing P4 gap), mode panels associated with the tablist.

## Implementation plan (phased; no code in this phase)

1. **R1 - state:** extend the reader state schema with the language choices; Reader consumes and saves it.
2. **R2 - readability:** typography, measure, spacing, long-line handling.
3. **R3 - voice badges:** verified-ID links only, local playback.
4. **R4 - filter/search affordance:** visible inherited filter with clear; reader-scoped search.
5. **R5 - navigation:** jump by ID and structural navigation; candidate chapters from a loaded mapping.
Tests mirror the existing suite: DOM-stub tests for state round-trip, language mapping, badge links and search.

## Non-goals

Speaker names, chapter labels, route structure, chronology, progress percentages - all remain out of Reader Mode until independently established.
