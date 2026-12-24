# Story Mode - work that can proceed without narrative associations

**Date:** 2026-12-22 · **Author:** EIGETSU research

## Preserve

The approved visual direction (immersive visual-novel reading: scene sequence, speakers, backgrounds, characters, voice, music, effects, choices, auto-progress - as the future design) and the existing preliminary functionality (derived-grouping outline browser, evidence-level headings, filter integration). Nothing here claims an association that is not verified.

## Can proceed independently of missing narrative associations

1. **Navigation surface:** a Story-specific outline for narrow screens (today it lives in the collapsed sidebar drawer - an existing roadmap item).
2. **Count semantics:** the heading count shows the grouping's full size while the result count reflects filters - pick one meaning or label both (roadmap item).
3. **Evidence separation everywhere:** the Chapter select puts strongly supported candidates in the same optgroup as verified chapters; keep Candidates separate and suffixed (roadmap item).
4. **Accessibility:** associate the sidebar mode panels with the mode tablist; keyboard navigation and focus order.
5. **Reading-state sync:** selecting a grouping updates `lineId` (already partially wired); Story saves its state (mode is saved; restore does not switch mode - documented).
6. **Voice badges:** verified-ID voice links only, in the line list.
7. **Performance:** reuse the existing virtualization and worker pipeline.

## Must wait for ground truth (do not fabricate)

Chapter names, speaker names, route structures, chronology, progress percentages, scene descriptions. Each requires the manual observation evidence or a new verified label source.
