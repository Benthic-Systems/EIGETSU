# Replay order: evidence and method (#293)

Base: `cc9031a`. This is a research note with a diagnostic. No viewer page loads
it, and it changes no Reader, Research or Story behavior.

**Result.** The evidence in this repository does not establish chapter, scene or
route order beyond the six observed menu runs. It does rule out some ordering
keys, and it shows which observations would separate the rest.

Evidence used: the 72 observed menu tokens and three title bindings in
`native-catalogue-integration.js`, committed research notes, and the numeric
results recorded in #293. No archive, dialogue, image or audio was opened.
`D` is a dialogue title key and `M` is a cinematic title row.

```sh
node tools/dialogue-viewer/diagnostics/replay-order.cjs
node --test tools/dialogue-viewer/tests/replay-order.test.cjs
```

The command takes no input and labels its report `UNVERIFIED`. The screening
functions can judge a proposed anchor, but `CANDIDATE` is their best outcome. A
person still has to confirm it.

## Evidence matrix

"Recomputed" means that the diagnostic derives it from committed data.
"Recorded" means that #293 reports it and this repository cannot reproduce it.

| Question | Evidence | Status |
| --- | --- | --- |
| Is the title number the order within a type? | 40 of 229 pairs are reversed, such as D500 before D3 and M47 before M5 | Ruled out (recomputed) |
| Is the title number the mixed order? | 124 of 237 D/M pairs are reversed and 7 tie | Ruled out (recomputed) |
| Do native rows keep the order within a type? | 114/114 Prologue and 115/115 later pairs agree. The pair counts are recomputed; the agreement is not | Recorded |
| Which native key carries it? | Summary row, native index, script ordinal and first anchor key each agree on the same 3 pairs and lack data for the other 226 | Open: the keys cannot be told apart (recomputed) |
| Do the two type orders give the mixed order? | They allow 497,420 merges for the Prologue run and 15 to 462 for each other run | No; a third source is needed (recomputed) |
| Can a number gap be assigned to the nearest chapter? | Leave-one-out gives 62 right, 5 wrong and 5 tied of 72. D113 is in the Prologue, while D112 and D120 are in the Final Chapter | Not safe (recomputed) |
| Do runs A, B and C join up? | Numbers ascend across all three same-chapter boundaries, but no captured entry overlaps | Open (recomputed) |
| Which runs are Rat and which are Snake? | #293 records both headings in Chapter V and the Final Chapter, but no run is assigned to either | Unknown |
| Does one title mean one record? | #293 records 388 single and 24 multiple-record keys. Of the 72 entries, 63 are unique and 9 ambiguous | Keep every record. Why records repeat is unknown |
| Are native groups 2 to 5 Chapters I to IV? | Groups 1, 6 and 7 have observed headings. Groups 2 to 5 have none | Hypothesis |
| Does the chapter card index match the native group? | The card study reads 04 as Chapter 5, 05 as Final Chapter and 06_00 to 06_02 as Final Chapter parts; the closure note lists only 06 as final | Two indices carry the final label; not used |
| Is the cinematic title row the movie-table ordinal? | See below | Hypothesis, with a cheap test |

### Movie number lead

Two committed counts disagree. `workstream-f` reports ordinals 4 to 97 for 94
story movies, but the ranges it lists (4 to 52, 55 to 74 and 90 to 97) hold only
77 values. `workstream-p3-sequencing` counts 77 rows and says that the range is
not fully contiguous. It also calls the ordinal a coarse authoring order, not
chronology. All 34 observed `M` numbers fall inside the listed ranges, including
both ends. An observed M53, M54 or M75 to M89 would count against the lead.

The second study lists `MV00_08` as 47 and `MV00_09` as 48 and calls them out of
sequence. The Prologue run independently contains M47 and M48, also out of
sequence. `MV00_02` is 6, and M6 is in the Prologue too. `MV00_03` is 7 and is a
development animatic; M7 is absent from that unbroken run.

If 9 of the 34 observed movies are in the Prologue, three chosen at random would
all land there about 1.4% of the time. The pattern was noticed after the fact,
and three cases are few, so this is a lead and not a mapping. It makes one
prediction that can fail: `MV02_04` is 52, so M52 should share a chapter with
the other `MV02` movies and should not appear in the Prologue, Chapter V or the
Final Chapter. Even if the lead holds, `MV` minor numbers are not menu order:
47 (`MV00_08`) comes before 6 (`MV00_02`).

## What separates the fields

| Field | It can show | It cannot show |
| --- | --- | --- |
| Physical catalogue row | Record identity and possible order within one table | Order against the other table |
| Title key or title row | Which title is displayed | Order, chapter, or a single record |
| Native index | A second order to test against the row | Anything until a pair separates them |
| Native group | The chapter block, where a heading was observed | Rat or Snake, or order inside the block |
| Variant and flag | That sibling records differ | Route, unlock rule or default branch |
| Event hash with its low 16-bit key | One dialogue line | Scene extent or the title it belongs to |
| Script ordinal | The container that holds an event key | Scene order |

The viewer's `makeCatalogue()` joins dialogue titles by title key and does not
compare the native group with the run's group. #293 records that all 72 entries
matched their groups, so no wrong entry is known. A future change could add that
check; the diagnostic reports the case as `WRONG_GROUP` or `GROUP_CONFLICT`.

## Method for a held-out anchor

1. Before looking, write down the title token, the run, and what each competing
   hypothesis predicts. D1, D2 and D500 are training data and cannot be reused.
2. Record the chapter and Rat/Snake heading as displayed. If no heading is
   visible, leave it unknown.
3. Record the neighbors on both sides in the menu. For a boundary, capture at
   least two entries that also appear in the adjoining capture.
4. Replay the scene and note one line locally. Reduce it to numbers: event hash,
   low 16-bit key, native row and script ordinal. Keep the text private.
5. Resolve the title without the line, and resolve the line without the title.
   Compare the two only afterward.
6. Screen the claim. Any contradiction rejects it. Any tie or gap leaves it
   unresolved. Do not choose the first match.
7. Count failures. A confirmed anchor proves that line's link and nothing about
   the remaining lines or the chapter.

| Control | Diagnostic result |
| --- | --- |
| Wrong group, or only some rows in the group | `WRONG_GROUP`, `GROUP_CONFLICT` |
| Duplicate title rows, or a title repeated in the run | `ROW_TIED`, `OCCURRENCE_TIED` |
| Title also captured under another group or heading | `RUN_CONFLICT` |
| Wrong script, or two scripts holding the key | `WRONG_SCRIPT`, `SCRIPT_TIED` |
| Other route, or route not noted | `WRONG_RECORD`, `RECORD_UNKNOWN` |
| Locale rows disagree, or a locale is missing | `LOCALE_MISMATCH`, `LOCALE_INCOMPLETE` |
| Training title reused | `NOT_HELD_OUT` |
| Captures with ascending numbers but no overlap | `OPEN` |

`splitGroups` lists the groups where both headings were seen, currently 6 and 7.
For other groups the diagnostic does not ask about a route, which does not mean
that they have none. In every group, a claim that names a route needs an observed
heading, and a run with an observed heading needs a claim that names it.

The movie check needs two different observed ordinals of one major. With fewer it
returns `NO_EVIDENCE`: the relation stays unknown.

## Next observations, in order

The first two need only numbers from the supported local catalogue. The rest
need the replay menu. The ranking weighs how many open questions one observation
can settle; it is a judgment, not a computed score.

| # | Observation | What it decides |
| ---: | --- | --- |
| 1 | Summary row and native index for D3, D4, D502 and D113 | D500 has native index 174. If D3 is lower, native index is not menu order and the row remains. If D3 is higher, the two stay tied |
| 2 | Group and sort key for M47, M48, M52 and M7 | Tests the movie number lead. M52 in group 1, 6 or 7, or M7 as a titled Prologue entry, counts against it |
| 3 | The heading shown above each of the five Chapter V and Final Chapter runs, for both Rat and Snake | Assigns routes. Every later claim in groups 6 and 7 stays unresolved without it |
| 4 | Overlapping captures for D96/D97, M38/D107 and M43/D112, with two shared entries each | Joins or separates the runs. Also shows whether D102, D111, M44 and M45 appear there |
| 5 | Chapter I: heading, first four and last four entries | First check that group 2 is Chapter I, and the Prologue boundary |
| 6 | Chapter II, then III and IV, recorded the same way; look for M52 | Checks groups 3 to 5 and the movie prediction |
| 7 | One line from D502 | Held-out anchor beside D500. Tests whether keys from 500 up use the `BT` event family |
| 8 | One line from D527 and D528 under a known heading | Held-out chapter and route. These have the most number reversals among unbound dialogue titles |
| 9 | One line from D113, and one from D120 | Out-of-range numbers in two different chapters |
| 10 | One line from D89, an ordinary entry | A plain control, so that the sample is not only exceptions |

For any title with a double-dialogue icon, record each version separately and
note what selected it.

## Limits

- Menu order is the order shown by Lunar Chronicles. It is not proof of story
  chronology, unlock order or the order in which a player meets the scenes.
- Numbers between observed entries, such as D11 to D88, are not assigned to
  Chapters I to IV.
- Synthetic tests show that the screening logic behaves as described. They say
  nothing about the game data.
- The title-table count difference (415 and 412), branch conditions and full
  scene membership remain open. Story reconstruction stays last.
