# EIGETSU Dialogue Viewer - Roadmap

Reopened 2026-12-22 after MASTER's manual acceptance test. The independently
approved implementation (LANCER review 3: APPROVE) is preserved as the
regression baseline in local-data/baseline-approved-2026-12-22/.

## Workstream A - Folder loading and persistence (implemented; under independent review)
Match the EIGETSU Asset Viewer's game-folder experience by reusing its
mechanisms (directory picker, permission lifecycle, IndexedDB folder record):
drag-and-drop of the whole installation, automatic ARCH container discovery,
restore across refreshes where permissions permit, correct handling of
revoked permissions, moved folders, changed files and Forget, and no
persistence of extracted dialogue.

## Workstream B - Interface improvements (implemented; under independent review)
Light/dark/system appearance in EIGETSU's visual identity; persisted
appearance and language preferences; overflow/clipping fixes for all five
languages; complete dialogue shown by default; variable-height virtualization;
raw identifiers moved into an optional details panel.

## Workstream C - Chapter and event research (research ACCEPT by independent review; viewer integration approved)

Follow-up research on ADV prefixes (speaker vs gameplay context; ADV001
potentially Iori, ADV006 potentially Saber): reviewed ACCEPT WITH CORRECTIONS,
corrections applied by SABER with errata and CONFIRMED by the reviewer (context
verdict now HYPOTHESIS; summary-row wording corrected).
Verified structural facts: 195 ADV IDs 1:1 with rows, 30 majors, no TEV
co-occurrence. Both name hypotheses remain UNKNOWN and no character names are
assigned from hypotheses.
Verified chapter, scene and conversation associations; TEV identifiers, event
scripts and cross-resource references; actual story ordering; main story vs
optional events; chapter navigation from verified mappings only, everything
else under Unclassified.

## Workstream D - Speakers and voice recordings (research ACCEPT by independent review; implementation pending)
Speaker identifiers and character database; comprehensive read-only voice
resource inventory; message-to-voice references and SCV lists; feasibility of
original voice playback from EIGETSU audio research; character filtering and
per-entry playback only when verified; unvoiced vs unknown voice association.

## Workstream E - Hidden, unused and alternate dialogue research (review ACCEPT WITH CORRECTIONS; corrections CONFIRMED; residual nits with SABER)
Added 2026-12-22 by MASTER. Local research catalogue covering:
- Japanese-only and partially untranslated dialogue.
- Orphaned or unreferenced message identifiers.
- Unusual TEV, BT, ADV and other identifier families.
- Missing sequences and potentially unused event groups.
- Duplicate or alternate versions of conversations.
- Developer test strings and debugging remnants.
- Potentially unused voice recordings.
- Hidden events, easter eggs and references to other Fate works.

Catalogue entries carry original text, available translations, source
identifiers, metadata, supporting evidence and confidence classifications.
Confirmed unused content is kept distinct from potentially unused content,
untranslated text and legitimately hidden events: missing translations or
unidentified references alone are never treated as proof that content was cut.
The catalogue also assesses the feasibility of a dedicated Dialogue Research
mode within EIGETSU. All extracted content stays local and git-ignored; no
findings are published without MASTER's approval.

Dispatch note: E shares the container and identifier families with C and D,
so it runs after a researcher frees up (one task per servant).

## Workstream F - Cutscene audio reconstruction (research ACCEPT WITH CORRECTIONS; corrections dispatched to ARCHER)
Added 2026-12-22 by MASTER. Joint research assignment between the EIGETSU
Asset Viewer and Dialogue Viewer teams:
- Group 19712 and all BGM identifiers.
- Relationships between BGM identifiers, KT hashes and audio resources.
- Cutscene and event references to BGM, voice recordings and sound effects.
- Audio timeline commands: playback, looping, stopping, volume and fades.
- TEV dialogue references within cutscene resources.
- Synchronization between camera motions, character animations, dialogue and audio.
- Applicability of existing KTSR/KOVS audio format research to browser-native playback.

Deliverable: a shared event and audio reference model usable by both viewers,
plus one cutscene reconstructed as a proof of concept (original music, dialogue
and voice playback alongside the existing visual playback). Every association
must be independently verified; no guessed music and no fabricated timing may
stand in for original event data. All game assets stay local and git-ignored;
nothing is published or merged without MASTER's approval.

Dispatch note: runs after D (same owner, ARCHER, serialized); it reuses D's
audio findings.

Outcome: the shared model erd-shared-event-audio/1 is documented in
local-data/research/workstream-f/ with a JSON schema. Verified: every Ogg stream
carries an embedded event-ID hash; BGM hashes resolve to streams (96 titles, no
title-to-track assignment); movie IDs are two-part MV name hashes (54 scene
names). Unknown: audio command semantics, cross-track synchronization, BGM
assignment for the PoC cutscene MV00_03. The next implementation round may add
per-line voice badges from verified hash links only - never a speaker - once
this research is reviewed.

## Follow-ups - Phase 1 closure review (P4, non-blocking)

Documented by the independent LANCER review of the hosted-dialogue closure
and kept here so they are not lost when the PR body is archived:

- Load/reload races: a local worker load can finish after a hosted load and
  overwrite its state, and two concurrent hosted loads have no generation
  guard.
- Reading state restores the line and filters but not the enabled languages,
  and `progress.percent` is always 0 - it is a line ID plus a timestamp, not
  real progress.
- The website visual test does not read the dialogue page yet.
- A manifest `dataset` name that does not match the reading-state key pattern
  silently disables reading state for that dataset.
- Hosted response bodies are size-checked only after `arrayBuffer()`
  completes, so a hostile API can force a large allocation.
- The hosted base URL is stored with whatever userinfo the user typed and is
  rejected only at load time.

## Mode interface follow-ups (preserved for the Reader and Story design briefs)

Recorded 2026-12-22 after the independent review of the three-mode integration.
Story and Reader are preliminary foundations; their final interfaces need
separate design briefs and MASTER's visual approval.

- Story: the heading count shows the grouping's full size while the result
  count reflects active filters; the final interface should pick one meaning
  or label both.
- Story: on narrow screens the outline lives in the collapsed sidebar drawer;
  the final Story interface needs its own navigation surface.
- Reader: the translation reveal is a hover overlay or a tap toggle; hovering
  is CSS-only with no automated test, and typography and spacing await the
  AO3/ebook-style brief.
- Reader: the primary language is a viewer preference, not yet part of the
  shared reading-state schema.
- Shared state: restoring a reading-state record restores the line and
  filters but not its `mode` (the mode comes from its own preference); a
  divergent record would not set the mode.
- Accessibility: the sidebar mode panels are not associated with the mode
  tablist (only the main panels are tabpanels).
- Pre-existing: the `/` key hint in the search box has no shortcut handler.
- Resolved: the virtual window's grid gap is part of the Fenwick metrics
  (measured stride), and it is now read from the stylesheet instead of a
  second hard-coded constant.
- Language identity is positional (PA-12): the five-member order is strongly
  supported, not verified per run, the slots are not script-validated in the
  browser, and the language list exists in several modules.
- Event association is a 32-bit hash lookup over every non-pointer word of
  every table (PA-15). No collision has been observed; a collision would
  attach a wrong event ID, so it must be measured across the corpus before
  the lookup is changed.
- Accessibility (PA-16): virtualized rows expose no set size or position, and
  every control marker is a tab stop.
- An annotation's measured vertical headroom is applied to its paragraph, so
  it protects the paragraph's first visual line; a tall reading on a later
  wrapped line has no reserved headroom (no visible overlap was reproduced).

## Follow-ups - PR #99 review (for the final Story and Reader design)

- The Chapter select puts strongly-supported candidates in the same optgroup
  as verified chapters ("Chapters from the association mapping"), while the
  Story outline keeps Candidates separate. They are suffixed "(candidate)",
  so nothing is presented as verified, but the final design should keep the
  evidence levels visibly separate everywhere.
- Reading-state handoff between modes is incomplete: the record saves the
  active mode, but `restoreReadingState` does not switch mode (the mode comes
  from its own preference). Language restore and `progress.percent` are
  tracked in the P4 follow-ups above.

## Reader Mode implementation (2026-12-22)

The accepted Reader design (`READER-MODE-BRIEF.md`, MASTER-approved prototype)
is implemented in the dialogue viewer.

Closed from the follow-ups above:

- The translation reveal is a real toggle (click, tap, keyboard,
  `aria-expanded` + `aria-controls`); hover is only a desktop overlay preview.
- Primary language, translation preference, reveal mode (on demand / always /
  hidden), text size, measure and distraction-free state persist as
  mode-specific preferences.
- Restoring a reading-state record restores its mode, enabled languages and
  position; `progress.percent` is the real corpus position.
- One reading line drives the section label, contents highlight and corpus
  percentage; at the end 100% always matches the final section. Verified
  narrative completion is a separate metric and is never implied.
- Measured row heights include the 12px list gap in the card layouts (Reader
  has no gap: its paragraph spacing is inside the row).
- Local containers join the reading state, keyed by container file name and
  size, so a reload restores the position without a hosted API.

Still open (unchanged):

- The hover preview remains CSS-only; the toggle path is covered by tests.
- The website visual test still does not read the dialogue page.
- Manual checks on real mobile devices and non-Chromium browsers.
