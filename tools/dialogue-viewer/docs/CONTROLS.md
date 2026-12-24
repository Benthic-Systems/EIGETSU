# Control registry

Every inline control the stored dialogue uses: `^` followed by exactly two
hexadecimal digits. Counts are occurrences per language slot (one container,
five slots: ja, en, ko, zh-Hans, zh-Hant); twelve single-member tables also
occur and their 6 ruby occurrences are counted as "other" in the Languages
column. From the full-corpus audit
(ERD-2026-051, 2026-12-23) which reproduced the earlier independently
reviewed study exactly: 26,252 carets, 52 codes, 0 carets without two hex
digits.

Evidence labels: **Verified** = directly observed and reproducible from the
bytes; **Strongly supported** = several consistent observations, not proven;
**Hypothesis** = plausible, unconfirmed; **Unknown** = no reliable meaning.
No code is ever applied as formatting unless its structure and role are
verified (strongly supported roles may receive only a minimal non-lexical,
unstyled presentation under the recorded policy below).

Rendering policy in the viewer (updated 2026-12-23): the raw string is the
source of truth in every mode and is always recoverable (Research Raw view,
Copy Raw, the detail panel). Ruby is Verified structure and keeps the accepted
native `<ruby>`/`<rt>` rendering. Two further roles are Strongly supported and
get minimal, non-lexical presentation: `^50`/`^4F` pause/timing boundaries
render as an empty CSS gap (zero-width at edges/punctuation, word-adjacent gap
between words, no inserted character), and balanced `^78...^81` English
annotation/emphasis spans render as a neutral unstyled span with no invented
style. Every other code - including `^52`/`^51`, wrappers `^83/^84/^8C`, the
line markers, numeric prefix, inline spans, UI glyph placeholders and unknown
glyphs - stays a visible, focusable, inspectable marker carrying its exact
`^XX` text, a role label in its accessible name, the registry note in its
tooltip and full grade/family/note in the detail panel (UI glyph placeholders
use a distinct marker class). None is dropped or guessed to be
punctuation; `^52` is never rendered as an ellipsis. The reading is content:
it is never normalized, shortened or substituted.

| Code | Count (ja/en/ko/zh-Hans/zh-Hant) | Languages | Structure | Grade | Rendering |
|---|---|---|---|---|---|
| ^8D | 6003 (2398/0/964/1319/1316) | ja ko zh-Hans zh-Hant (+6 other) | Ruby open: ^8D base ^8E ~ reading ~; balanced, never nested | Structure Verified; function Strongly supported | ruby |
| ^8E | 6003 (2398/0/964/1319/1316) | ja ko zh-Hans zh-Hant (+6 other) | Ruby close (same span as ^8D) | Structure Verified; function Strongly supported | ruby |
| ^50 | 5466 (2584/419/2463/0/0) | ja en ko | Pause/timing boundary; ja/ko/en form of the ^4F pause family (not a clean per-line equivalent across every slot) | Strongly supported | pause boundary |
| ^4F | 5362 (0/0/0/2773/2589) | zh-Hans zh-Hant | Chinese-slot pause/timing boundary; same family as ^50, not an exact per-line equivalent across all slots | Strongly supported | pause boundary |
| ^8C | 655 (131/131/131/131/131) | all five | Whole-line wrapper close for ^83/^84 | Unknown | marker |
| ^83 | 640 (128/128/128/128/128) | all five | Whole-line wrapper open | Unknown | marker |
| ^1B | 504 (103/99/101/101/100) | all five | Line-start marker before pause/punctuation | Unknown | marker |
| ^52 | 413 (109/3/107/91/103) | all five | Speech-beat marker; best reading pause/timing variant, ellipsis-like; English localizes it as dots | Hypothesis | marker |
| ^A8 | 268 (54/53/53/54/54) | all five | Inline UI button glyph in help text | Strongly supported | marker |
| ^51 | 166 (0/0/0/78/88) | zh-Hans zh-Hant | Chinese-slot marker; substitutes ^52/^50/ellipsis | Unknown | marker |
| ^78 | 109 (0/109/0/0/0) | en | English annotation/emphasis span open (pairs with ^81); intended style unknown | Strongly supported | annotation span (paired) |
| ^81 | 109 (0/109/0/0/0) | en | English annotation/emphasis span close (paired with ^78) | Strongly supported | annotation span (paired) |
| ^1C | 101 (20/20/20/20/21) | all five | Line-start marker before ellipsis/exclamation | Unknown | marker |
| ^17 | 75 (15/15/15/15/15) | all five | Immediately before a numeric value | Unknown | marker |
| ^B7 | 33 (6/9/6/6/6) | all five | Trails help paragraphs | Unknown | marker |
| ^35 | 20 (4/4/4/4/4) | all five | Inline UI glyph | Strongly supported | marker |
| ^45 | 20 (4/4/4/4/4) | all five | Inline UI glyph | Strongly supported | marker |
| ^34 | 15 (3/3/3/3/3) | all five | Inline UI glyph | Strongly supported | marker |
| ^44 | 15 (3/3/3/3/3) | all five | Inline UI glyph | Strongly supported | marker |
| ^46 | 15 (3/3/3/3/3) | all five | Inline UI glyph | Strongly supported | marker |
| ^49 | 15 (3/3/3/3/3) | all five | Inline UI glyph (first of the ^49^4A^4B^4C combo) | Strongly supported | marker |
| ^4A | 15 (3/3/3/3/3) | all five | Inline UI glyph (second of the combo) | Strongly supported | marker |
| ^4B | 15 (3/3/3/3/3) | all five | Inline UI glyph (third of the combo) | Strongly supported | marker |
| ^4C | 15 (3/3/3/3/3) | all five | Inline UI glyph (fourth of the combo) | Strongly supported | marker |
| ^77 | 15 (3/3/3/3/3) | all five | Inline span close for ^65/^66 | Unknown | marker |
| ^84 | 15 (3/3/3/3/3) | all five | Whole-line wrapper open | Unknown | marker |
| ^AE | 14 (3/2/3/3/3) | all five | Inline glyph | Unknown | marker |
| ^03 | 10 (2/2/2/2/2) | all five | Inline UI glyph | Strongly supported | marker |
| ^04 | 10 (2/2/2/2/2) | all five | Inline UI glyph | Strongly supported | marker |
| ^12 | 10 (2/2/2/2/2) | all five | Inline UI glyph | Strongly supported | marker |
| ^33 | 10 (2/2/2/2/2) | all five | Inline UI glyph | Strongly supported | marker |
| ^47 | 10 (2/2/2/2/2) | all five | Inline UI glyph | Strongly supported | marker |
| ^66 | 10 (2/2/2/2/2) | all five | Inline span open | Unknown | marker |
| ^5F | 9 (2/1/2/2/2) | all five | Inline UI glyph | Strongly supported | marker |
| ^AD | 9 (2/1/2/2/2) | all five | Inline glyph | Unknown | marker |
| ^07 | 5 (1/1/1/1/1) | all five | Inline UI glyph | Strongly supported | marker |
| ^0C | 5 (1/1/1/1/1) | all five | Inline UI glyph | Strongly supported | marker |
| ^15 | 5 (1/1/1/1/1) | all five | Standalone glyph | Unknown | marker |
| ^18 | 5 (1/1/1/1/1) | all five | Standalone glyph | Unknown | marker |
| ^1F | 5 (1/1/1/1/1) | all five | Standalone glyph | Unknown | marker |
| ^3B | 5 (1/1/1/1/1) | all five | Inline UI glyph | Strongly supported | marker |
| ^3D | 5 (1/1/1/1/1) | all five | Standalone glyph | Unknown | marker |
| ^3E | 5 (1/1/1/1/1) | all five | Inline UI glyph | Strongly supported | marker |
| ^3F | 5 (1/1/1/1/1) | all five | Standalone glyph | Unknown | marker |
| ^41 | 5 (1/1/1/1/1) | all five | Inline UI glyph | Strongly supported | marker |
| ^5C | 5 (1/1/1/1/1) | all five | Inline UI glyph | Strongly supported | marker |
| ^5E | 5 (1/1/1/1/1) | all five | Inline UI glyph | Strongly supported | marker |
| ^65 | 5 (1/1/1/1/1) | all five | Inline span open | Unknown | marker |
| ^B3 | 5 (1/1/1/1/1) | all five | Standalone glyph | Unknown | marker |
| ^55 | 4 (1/0/1/1/1) | ja ko zh-Hans zh-Hant | Marker before ！ | Unknown | marker |
| ^53 | 2 (0/0/0/1/1) | zh-Hans zh-Hant | Chinese-slot counterpart of ^54 | Unknown | marker |
| ^54 | 2 (1/0/1/0/0) | ja ko | Marker before 。 | Unknown | marker |

Language-specific behaviour worth knowing: ^4F/^51/^53 occur only in the
Chinese slots; ^78/^81 only in English; English has no ruby at all.

## Rendering update - 2026-12-23 (control sequence evidence)

Full evidence is retained in
`verification/eigetsu-control-rendering-2026-12-23/` (SABER control evidence,
ARCHER independent policy review). Implementation rules:

- **Pause `^50` / `^4F`**: Strongly supported pause/timing boundary; exact
  engine effect (timed pause vs page/subtitle boundary) and visible glyph are
  Unknown. Rendered as an empty CSS gap, never as punctuation, ellipsis, space
  character or raw chip. Zero-width at line start/end and next to punctuation;
  word-adjacent in Latin/Hangul/CJK so words do not fuse; a pause-only line
  shows a neutral two-bar fallback. Copy Readable serializes a word-adjacent
  pause as one ASCII space and omits it at edges/punctuation; Copy Raw remains
  exact.
- **Annotation `^78...^81`**: pair structure Verified, English-only
  annotation/emphasis role Strongly supported, exact in-game style Unknown.
  Balanced, non-empty, non-nested pairs render as a neutral unstyled inline
  span; no italic/bold/colour/underline is invented; content, spaces and
  newlines are preserved. Unpaired, empty, nested or malformed delimiters stay
  inspectable markers. Copy Readable keeps the content only.
- **Markers stay markers**: `^52`, `^51`, wrappers `^83/^84/^8C`, `^1B/^1C`,
  `^17`, inline spans `^65/^66/^77`, `^54/^53/^55`, all 23 UI glyph
  placeholders and unknown glyphs keep visible, focusable markers with their
  exact `^XX` text, family, grade and note. Copy Readable keeps them as
  `⟨^XX⟩` markers so unknown information is never silently dropped.
- **Zeros/limits**: no rendering path inserts a character for pause or
  annotation; raw source is immutable; Research Raw is exact; search indexes
  both compact and word-spaced pause forms; `^52` is never converted to dots.
  No public or executable-backed control table was found, so no engine style
  or icon identity is claimed.

## ^52 (MASTER's ellipsis observation)

MASTER identifies ^52 as ellipsis-related. The evidence supports the
association at the rendering level but not a literal ellipsis operation:

For: the English slot writes ^52 as dots on 90 of 109 aligned lines (55 nine
dots, 35 in the three-dot family), `^52。` becomes nine dots in 50/50 lines,
and nine dots is the English convention also used for Japanese `……` (446 of
505 nine-dot runs). ^52 stands exactly where an ellipsis would:
utterance-initial before speech, before 。/！, or alone as a silent beat.

Against: ^52 is never adjacent to a literal ellipsis glyph in any language.
Immediate ellipsis adjacency occurs for ^1B (112 next), ^50 (71 prev), ^8D
(61 prev), ^1C (48 next) and ^83 (23 next); ^52 itself is absent. ^1B and ^1C
are not literally copied 1:1 into every slot (^1B: 98/103 all-five-slot lines,
5 partial; ^1C: 20/21 all-five, 1 zh-Hant-only). ^52 substitutes with the
pause family across slots: English keeps ^52 on 3 lines and uses dots on 90
(16 no dots, of which 8 lines contain ^50), Korean keeps it 107/109,
zh-Hans uses ^51 on 18 lines and zh-Hant uses ^51 on 6 + ^4F on 1. The
nine-dot form is shared with `……`, `^50。` and `^54。`, so it identifies a
silent beat, not ^52. The engine effect stays Unknown.

Verdict: positions Verified; pause/beat-class association Strongly supported;
literal ellipsis not established; exact effect Unknown/Hypothesis. The viewer
keeps it as an inspectable marker; no character is inserted or removed.
## Engine-fidelity research (2026-12-24)

Separate research workstream (ERD-2026-057/058). Accepted renderer remains
baseline; no rendering change is recommended from this research.

- ^52 / ^51: literal ellipsis is not established. ^52 is never adjacent to a
  literal ellipsis in any language; English dots are a shared localization
  convention (90/109 lines, 50/50 for ^52.), 16 lines have no dots, and
  Korean/Chinese do not use dots. ^51 is Chinese-only (166) and is both a
  substitute and an independent marker. Grade: ^52 Hypothesis (pause/beat
  association Strongly supported); ^51 Unknown. Both remain inspectable markers.
- ^83 / ^84 / ^8C: structure Verified (640 + 15 = 655 balanced spans,
  identical code sequences in all five slots, all start/end at line
  boundaries), semantics Unknown. 99.5% contain exclamation marks, but this
  is context, not a verified presentation. ^83 vs ^84 cannot be distinguished
  from text or resources. Markers remain.
- UI glyph placeholders: 23 codes, 507 occurrences, help/system only. Roles are
  Strongly supported (button/icon placeholder), identities Unknown. No mapping
  was found in text or in the stripped KTGL executable. Markers remain.
- ^50 / ^4F: pause/timing family; exact per-line equivalence holds only for ja
  vs zh-Hans (2,435 lines), not both Chinese slots (2,423; 248 differing
  lines). Silent deletion remains unsafe.
- Public modding research confirms data extraction only; no authoritative
  control specification exists. Static executable analysis found no readable
  control dispatch or icon mapping. No in-game dialogue captures exist.
- Proposed rendering changes: none. The accepted baseline (shared
  interpretation, native ruby, non-lexical pause gap, neutral ^78/^81 spans,
  inspectable markers, exact raw recovery, documented readable serialization,
  search across control boundaries) remains authoritative. No regression
  impact.
- Settling unknowns requires MASTER-authorized in-game captures of exact
  strings and executable dispatch/icon-atlas research. See
  verification/eigetsu-control-engine-fidelity-2026-12-24/.
