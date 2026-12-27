# Manual gameplay observation - proposal (NOT executed)

**Date:** 2026-12-22 · **Author:** EIGETSU research

## Purpose

The static research has exhausted every tested field for speaker identity, route structure and true ordering (Verified negatives in workstreams D, ADV, P2 and P3). Normal gameplay displays exactly the missing ground truth: speaker name plates, chapter title screens, scene transitions and choice prompts. A small, bounded observation session would create a labeled validation set for the existing evidence-graded records.

## What would be observed (one bounded segment)

Suggested scope: the prologue plus one chapter, about 1-2 hours of normal play.

1. Chapter title screens as they appear (and transitions between chapters/scenes).
2. For each dialogue line: the speaker name plate (or "none" for narration) - recorded as a running note, in order.
3. Choice prompts and the visible result of each choice (which line follows).
4. Whether menus show a story/progress screen (a possible denominator).
5. The in-game flowchart/journal, if one exists, for chapter names.

## Method

- Normal gameplay only: no mods, no process attach, no memory read, no capture of game internals.
- The human player keeps a timestamped note log; optional screenshots taken by the player (the game's own UI) - kept local and git-ignored, never published.
- Afterwards, the notes are matched to line records locally by text/ID; only the derived labels (line ID -> speaker label, chapter boundary) enter `local-data`, never the dialogue text.
- Output: a small labeled set (expected a few hundred lines) with an evidence label `Verified (observed)`.

## What it would settle

- Whether w2.lo/w3.lo (or any column) track the observed speaker - the first real speaker ground truth.
- Chapter boundaries and their TEV major range (testing the chapter hypothesis directly).
- Whether choices produce branch targets (the first route evidence).
- Whether the dialogue order matches play order.

## What it would NOT settle

- Full-corpus coverage, all routes/endings, optional content completeness, a global progress denominator (one playthrough is one route).
- Any voice association beyond what is already verified.

## Governance

Requires the project owner's explicit approval. Does not authorize game modification, instrumentation, capture tooling, deployment or published data. The game assets and notes stay local and git-ignored.

## Effort estimate

1-2 hours of play plus ~1 hour of local matching per segment; repeatable per chapter if the first segment proves useful.
