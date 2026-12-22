# ERRATA - Workstream P2 (review by the independent reviewer, applied 2026-12-22)

Original claims are quoted exactly; the reviewer's correction follows. Nothing was silently rewritten.

## 1. Shared-value argument
- **Original:** "every block-constant column reuses values across blocks" -> "no column supports one distinct speaker per block" (FINDINGS 1.3).
- **Reviewer evidence:** a speaker can recur in several blocks, so shared values (w3.lo 0 on 10 blocks, w4.hi 0 on 26) argue against a *distinct 1:1 block-to-speaker* mapping, not against *one speaker per block*.
- **Correction:** read the shared-value result as evidence against a distinct 1:1 mapping only. The correct statement is the report's own caveat: the one-speaker-per-block hypothesis is unproven.

## 2. w3.hi
- **Original:** w3.hi described as coincidental.
- **Reviewer evidence:** its permutation p is 1e-4 under the stated null (4 constant blocks of sizes 2,6,6,2; mean 0.1, max 3), so it is a real but weaker block signal, not coincidence.
- **Correction:** w3.hi is a weak block signal (Hypothesis-level), not a coincidence; it remains far from a speaker partition.

All numbers reproduced byte-for-byte. Speaker identity stays Unknown; no name is assigned to any line.

## 3. Texinfo family Jaccard and subset numbers (from the independent reviewer's review of the consolidation)
- **Original:** "7 larger families pairwise Jaccard 0.69-0.92; memberchat is a subset of the others".
- **Reviewer evidence:** the actual pairwise minimum among the 7 is 0.556 (stl_eye_chara vs stl_chara_name/text_chara_name); memberchat is a subset of 5 of the 7 (stl_chara_name missing 38, book_chara_icon missing 1).
- **Correction:** numbers corrected. The Strongly-supported asset-index naming verdict does not depend on them.
