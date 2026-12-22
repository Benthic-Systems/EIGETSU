# ERRATA - Workstream F (independent review by the independent reviewer)

**Date:** 2026-12-22
**Review verdict:** ACCEPT WITH CORRECTIONS
**Scope of this file:** each correction, the reviewer's evidence, what changed, and what remains. Original
claims are quoted so they stay traceable. No conclusion outside these items was changed, and no dialogue
viewer source was touched.

## E1 - BGM bank claim (factual over-claim)

- **Original:** "all 96 BGM streams are in `0x272c6efb.file`" (FINDINGS summary row 4 and section 2.1).
- **Reviewer evidence:** bgm-streams.json shows 91/96 in `0x272c6efb.file`; bgm092/093 in
  `0xad1d0010.file` (#0/#1), bgm094 in `0xd66ce491.file` (#0), bgm095/096 in `0xffbcc912.file` (#0/#1).
- **Re-checked here:** the same tally from bgm-streams.json: `0x272c6efb.file` 91, `0xad1d0010.file` 2,
  `0xd66ce491.file` 1, `0xffbcc912.file` 2.
- **Changed:** FINDINGS.md summary row 4 and section 2.1 now give the four banks, and state that the
  descending-id order (stream 0 = bgm091) is valid only inside `0x272c6efb.file`.
- **Status:** corrected.

## E2 - Misnamed field in stream-ids.json

- **Original:** `tevDirectVsSample.disagree = 643`.
- **Reviewer evidence:** those lines have a direct event-ID reference but no sample-count link; they are
  not conflicting identifications.
- **Changed:** F08_stream_ids.cjs now emits `{both, exactStream, directOnlyNoSample, sampleOnlyNoDirect}`
  and stream-ids.json was regenerated: both 11,727, exactStream 11,727, directOnlyNoSample 676,
  sampleOnlyNoDirect 597. The 676/597 differ from the reviewer's 643 because the test now checks the
  line's ID word against the stream's own event id instead of a first-occurrence line map (which
  undercounted duplicate TEV ids).
- **Status:** renamed and re-run.

## E3 - "10,861/10,861 exact stream" overstated the test

- **Original:** "The D sample-count link and the direct ID link agree on the exact stream in
  10,861 of 10,861 lines where both exist."
- **Reviewer evidence:** F08 compared bank equality only; exact bank#index agreement across all lines
  with both links is 11,727/11,727; the 10,861 figure is the unique-TEV subset from the
  first-occurrence index map.
- **Re-checked here:** for all 11,727 lines with a unique sample-count link, the stream's event id equals
  the line's ID word: 11,727/11,727, 0 mismatches.
- **Changed:** FINDINGS.md summary row 3 and section 6 now state 11,727/11,727 and describe exactly what is
  tested; the earlier figure and its cause are recorded.
- **Status:** corrected.

## E4 - Hash-match range "98-100%"

- **Original:** "equals KTSR sound-chunk ids in 98-100% of cases" (Workstream D findings, two places).
- **Reviewer evidence:** SCV is 97.9% (6,266/6,402), so the range is 97.9-100%.
- **Changed:** workstream-d/findings.md, two occurrences, now "97.9-100% (SCV 97.9%)". The claim does not
  occur in the Workstream F markdown.
- **Status:** corrected.

## E5 - Ambiguity caution for multi-candidate descriptors

- **Reviewer evidence:** for the 1,499 descriptors with several candidate streams, every candidate has
  the same duration.
- **Changed:** added a caution in FINDINGS.md section 6, in shared-event-audio-model.md (voice-of), and
  in workstream-d/findings.md where the 1,499 descriptors are discussed: a consumer must not silently
  pick one candidate as the voice; it must keep all candidates or mark the association Unknown, and only
  a direct event-ID reference resolves the choice.
- **Status:** added.

## Files changed by these corrections

- workstream-f/FINDINGS.md
- workstream-f/shared-event-audio-model.md
- workstream-f/F08_stream_ids.cjs (field rename + explicit exact-stream test)
- workstream-f/stream-ids.json (regenerated)
- workstream-d/findings.md (E4, E5 - same claims, corrected for consistency)
