# ERRATA - Workstream character consolidation (review by the independent reviewer, applied 2026-12-22)

Original claims are quoted exactly; the reviewer's correction follows. Nothing was silently rewritten.

## 1. CA-07 expected-chance figure and tested set
- **Original:** "expected chance 1e-4..1e-3 per set" for the dialogue -> 602-DB test, with the tested set "(key / setting / model)".
- **Reviewer evidence:** that expectation belongs to the candidate-name-material test (P2 J6). Recomputed for this test: 1,204 key+setting targets over 1,199,715 container words give ~0.34 expected full-u32 hits per set, and the u16 half-word test has ~0 expectation because no target is below 0x10000. Also `25_character_db.cjs` compares only key+setting against container words; the model hashes were compared against G1M fileIds.
- **Correction:** the expected figure and the tested set are corrected as above. The 0-hit result stands as a bounded Verified negative with its corrected strength.

## 2. CA-02 Jaccard and subset details (inherited from P2 FINDINGS; also corrected there)
- **Original:** "7 larger families pairwise Jaccard 0.69-0.92; memberchat (8) is a subset of the others".
- **Reviewer evidence:** the actual minimum among the 7 is 0.556 (stl_eye_chara vs stl_chara_name/text_chara_name); memberchat is a subset of 5 of the 7 (stl_chara_name is missing 38 members, book_chara_icon 1).
- **Correction:** numbers corrected. The Strongly-supported asset-index naming claim does not depend on them.

## 3. CA-15 label precision
- **Original:** the row labelled "Verified negative" covered both the hash join and the positional/order question.
- **Reviewer evidence:** the hash join is a Verified negative, but the positional/order correlation is Unknown (P2 J12: not testable, the DB names are all spaces).
- **Correction:** the label now reads "Verified negative (hash join); Unknown (positional/order correlation)".

## 4. CA-14 wording (Info)
- "at chance level (~2.6 expected)" -> "marginally above chance (6 hits vs ~2.6 expected, z≈2.1)". The conclusion (no verified ADV cross-reference) is unchanged.

## 5. Summary wording
- "the only text list that actually names characters" -> "the only index-addressable character-name list" (1,163 object-DB text objects also name characters).
- The one-speaker-per-block caveat now applies explicitly to the speaker reading, not the index reading.
