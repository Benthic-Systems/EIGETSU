# ERRATA - Workstream P1 (review by the independent reviewer, notes 2026-12-22)

Verdict ACCEPT; these are wording/method notes, not corrections to conclusions.

## 1. Cross-file chance wording
- **Original:** cross-family occurrences described as chance-level.
- **Reviewer evidence:** SCV hashes in the STRTG bank are 9 vs 17.7 expected (z = -2.1) - a marginal under-count - and STRTG hashes in the SCV bank are 9 vs 11.1 (z = -0.6). The no-reference conclusion is safe because header occurrences are 0 in both directions.
- **Correction:** read as "at or below chance expectation" (with z), not "at chance level".

## 2. Duration shuffle control
- **Reviewer note:** the shuffle baseline is a single ad-hoc permutation (the LCG also loses integer precision in JS). r = 0.887 vs 0.066 is decisive, but a multi-permutation p-value would be stronger, reproducible evidence.
