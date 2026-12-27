# ERRATA - Workstream cue/state (review by the independent reviewer, applied 2026-12-22)

Original claims are quoted exactly; the reviewer's correction follows. Nothing was silently rewritten.

## 1. "1,481 cues have no sound anywhere"
- **Original:** "1,481 cues (all families) have no sound anywhere in the 221 banks".
- **Reviewer evidence:** CS12 counts cue ids that equal no sound id in any bank - 626 unnamed and 855 named; 809 of the named ones resolve to a same-bank sound by name prefix, and only 46 have no name match at all (CS16).
- **Correction:** now "1,481 cue ids match no sound id", with the breakdown.

## 2. State duration and rate claims
- **Original:** "91/91 entries with a known stream match exactly"; "each stores the sample rate 0xbb80 (48,000)".
- **Reviewer evidence:** CS15 checks |float - seconds| < 0.01, never exact equality; its rateIs48000 field at entry+8 is 0. 0xbb80 is a constant at entry+0x14 in 91/91 entries - consistent with 48 kHz but an interpretation, not a verified sample-rate field.
- **Correction:** tolerance stated; the sample-rate claim is now labelled as an interpretation.

## 3. Id-space sizes in the bounded-negative table
- **Original:** character-DB "key/setting/model, 602 each" = 1,806 with baseline 0.015; name table "1,182" with 0.001.
- **Reviewer evidence:** CS11 tested key+setting only (1,204 hashes; model was never tested against cue/state words), expected baseline 0.01; the name-table test used the 48 texinfo-hit names in two encodings (96 hashes), baseline 0.001. 0.015 belongs to the untested 1,806 size.
- **Correction:** sizes and baselines corrected. Both stay bounded negatives.

## 4. Graph-negative labelling
- **Original:** "the only id occurrence inside a cue is its own id; ... | **Verified**".
- **Reviewer evidence:** 67 other-cue-id occurrences exist (15 of 30 stored examples in named records); Verified holds only for aligned u32 equality, and non-u32 edges are not excluded.
- **Correction:** the interpretation is now Strongly supported with the Verified part named; the heading drops "Verified".

## 5. Ordering claim
- **Original:** "the rest follow name order" (CS18).
- **Reviewer evidence:** 102/221 banks are id-sorted; the 188 figure is a non-increasing predicate on the first numeric name component, not a name-order test.
- **Correction:** restated as a weak predicate; only id-sortedness is a Verified observation.

## 6. Summary name list (Info)
- The at-a-glance line said bgm001..bgm091; the state names are bgm001..bgm096 (092-096 live in the small states). Corrected.
