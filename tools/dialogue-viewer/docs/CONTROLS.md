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
No code is ever applied as formatting unless its structure is verified.

Rendering policy in the viewer: the raw string is the source of truth in
every mode and is always recoverable (Research raw view, copy payloads, the
detail panel). Ruby is the only structure verified and is rendered as native
`<ruby>`/`<rt>`. Every other code is a visible, inspectable marker carrying
its exact `^XX` text, with the registry note in its tooltip; none is dropped
or guessed to be punctuation. The reading is content: it is never normalized,
shortened or substituted.

| Code | Count (ja/en/ko/zh-Hans/zh-Hant) | Languages | Structure | Grade | Rendering |
|---|---|---|---|---|---|
| ^8D | 6003 (2398/0/964/1319/1316) | ja ko zh-Hans zh-Hant (+6 other) | Ruby open: ^8D base ^8E ~ reading ~; balanced, never nested | Structure Verified; function Strongly supported | ruby |
| ^8E | 6003 (2398/0/964/1319/1316) | ja ko zh-Hans zh-Hant (+6 other) | Ruby close (same span as ^8D) | Structure Verified; function Strongly supported | ruby |
| ^50 | 5466 (2584/419/2463/0/0) | ja en ko | Pause token at a phrase boundary; the ja/ko/en form of ^4F | Strongly supported | marker |
| ^4F | 5362 (0/0/0/2773/2589) | zh-Hans zh-Hant | Chinese-slot form of ^50 (same groups and lines) | Strongly supported | marker |
| ^8C | 655 (131/131/131/131/131) | all five | Whole-line wrapper close for ^83/^84 | Unknown | marker |
| ^83 | 640 (128/128/128/128/128) | all five | Whole-line wrapper open | Unknown | marker |
| ^1B | 504 (103/99/101/101/100) | all five | Line-start marker before pause/punctuation | Unknown | marker |
| ^52 | 413 (109/3/107/91/103) | all five | Speech-beat marker; best reading pause/timing variant, ellipsis-like; English localizes it as dots | Hypothesis | marker |
| ^A8 | 268 (54/53/53/54/54) | all five | Inline UI button glyph in help text | Strongly supported | marker |
| ^51 | 166 (0/0/0/78/88) | zh-Hans zh-Hant | Chinese-slot marker; substitutes ^52/^50/ellipsis | Unknown | marker |
| ^78 | 109 (0/109/0/0/0) | en | English emphasis span open (pairs with ^81) | Strongly supported | marker |
| ^81 | 109 (0/109/0/0/0) | en | English emphasis span close | Strongly supported | marker |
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

## ^52 (MASTER's ellipsis observation)

MASTER identifies ^52 as ellipsis-related. The evidence supports the
association at the rendering level but not a literal ellipsis operation:

For: the English slot writes ^52 as dots on 90 of 109 aligned lines (55 nine
dots, 35 three dots), `^52。` becomes nine dots in 50/50 lines, and nine dots
is the English convention also used for Japanese `……` (446 of 505 nine-dot
runs). ^52 stands exactly where an ellipsis would: utterance-initial before
speech, before 。/！, or alone as a silent beat.

Against: ^52 is never adjacent to a literal ellipsis glyph in any language -
the codes that sit next to `…` are ^1B and ^1C, and those are copied 1:1 into
every slot while ^52 substitutes with the pause family (en ^50, zh ^51/^4F).
The nine-dot form is shared with `……`, `^50。` and `^54。`, so it identifies a
silent beat, not ^52. The engine effect stays Unknown.

Verdict: pause/timing variant, **Hypothesis**. The viewer keeps it as an
inspectable marker; no character is inserted or removed.