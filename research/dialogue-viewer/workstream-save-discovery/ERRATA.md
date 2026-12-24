# ERRATA - Workstream save discovery (review by the independent reviewer, applied 2026-12-22)

## 1. Slot arithmetic
- **Original:** "Blob A: offset 0 .. 0x0320009D (52,428,958 B used of a 0x03200000 = 50 MiB slot)".
- **Reviewer evidence:** 0x0320009D exceeds 0x03200000 by 158 bytes, so the parenthetical was self-inconsistent.
- **Correction:** now states that blob A runs 158 bytes past the 50 MiB boundary.

## 2. "Matches no known container magic"
- **Reviewer evidence:** the claim is by inspection and not backed by a script.
- **Correction:** qualified as by-inspection; the full-file entropy map remains the primary support for "protected, metadata not readable".

## 3. Bounded scan caveat
- **Reviewer evidence:** the string test covers ASCII and ASCII-only UTF-16LE only (no non-ASCII UTF-16, UTF-16BE, Shift-JIS or short runs).
- **Correction:** the bounded coverage is now stated with the string result.

The overall verdict (protected, metadata not readable - Verified) is unchanged.
