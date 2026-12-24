# Feasibility: a Dialogue Research mode in EIGETSU

Goal: let a user run the Workstream E style investigations from the viewer, with honest evidence labels. Assessment based on the current codebase (`arch-core.js` already runs in the browser worker; the container parses in about 0.43 s on the reference machine).

## 1. Cheap to run in the browser (seconds, no extra data)

These only need the container the viewer already opens:

| investigation | cost | output |
|---|---|---|
| Language coverage / untranslated counts per group | one pass over parsed tables (<10 ms) | counts per language and presence pattern |
| Japanese-only line filter and list | same pass | line IDs + group summaries |
| Duplicate / near-duplicate text (exact, then tag-stripped) | map over 92k strings, tens of ms; near-dup needs a normalisation regex | duplicate groups with row lists |
| Identifier shape / serial / duplicate checks | linear over ID lists (<10 ms) | shape histogram, missing serials |
| TEV sequence gaps (major/minor/zzz) | set arithmetic over 13k IDs | gap list |
| Row runs without identifiers | hash set + one pass | runs per group |
| Hash attachment (which ID a row names) | one pass; already implemented for the collection |
| Cross-work name search | 92k substring tests | candidate lines |
| TEV list order vs archive order (descents, coincidence with w4.lo) | one pass | statistics |

Memory: the parsed text is a few MB; the catalogue index stays small. All of this fits the existing worker architecture.

## 2. Needs local tooling (minutes to hours, disk access)

| task | why | present solution |
|---|---|---|
| Install-wide scans (26.6 GB) for ID strings and KT hashes | needs full-disk reads and a prefilter; 13.7 GB scanned in several minutes in Node | `workstream-c/07d-install-scan.cjs`, `08-hash-files.cjs` |
| Analysing hash-keyed `.file` resources (SCV/STRTG tables) | proprietary record layout, iterative context inspection | `workstream-c/08` |
| Attempting to invert unknown hashes | brute-force candidate dictionaries | `workstream-c/10a` |
| Building the catalogue and evidence JSON | Node scripts, writes files | `workstream-e/E09-catalogue.cjs` |
| Any voice/speaker linkage | needs audio containers and Workstream D results | Workstream D `findings.md` (now present: sound links Strongly supported, speaker identity Unknown) |

A browser mode should therefore do section 1 live and *import* the outputs of section 2 as optional local data (same pattern as the association mapping recommended in Workstream C).

## 3. Data model the catalogue needs

Catalogue entry (already used by `E09-catalogue.jsonl`):

```
id            stable string, e.g. "untranslated/21393", "dev/22450/721"
category      CONFIRMED UNUSED | POTENTIALLY UNUSED | UNTRANSLATED | LEGITIMATELY HIDDEN | UNKNOWN
type          group-summary | debug-string | alternate-text | unreferenced-id-list | sequence-gap | all-empty-group | rows-without-identifier | cross-work-reference
group, line   location (line = null for group-level entries)
lineIds       collection IDs, e.g. fatesr/170b1e1e.bin/21393/0001 (samples when >20)
count         number of affected lines
eventId       attached identifier when known
text          short original text (local only, truncated)
translations  which languages are present
metadata      investigation-specific fields (gaps, duplicates, serials ...)
evidence      one-sentence justification with the script/file that produced it
confidence    Verified | Strongly supported | Hypothesis | Unknown
rule          "missing translations or unidentified references alone are never proof that content was cut"
```

Indexes for the viewer: by category, by group, by line, by event ID, by confidence. The file is a JSONL sidecar loaded on demand; the viewer joins it to the collection by `lineIds` (or by group+line ranges for summaries).

## 4. What would promote POTENTIALLY UNUSED to CONFIRMED UNUSED

No current entry qualifies. A promotion would need at least one of:

1. **Code-path evidence**: a shipped script/executable resource that never references the ID, the line, or the table (requires script analysis, not available today).
2. **Complete reference audit**: the ID is absent from every shipped reference surface (all ID lists, all hash tables in the install, all text) and its text/asset is unreachable by any menu or event - currently impossible to prove exhaustively.
3. **Runtime evidence**: the line/asset never displays across a full playthrough or a debug trace (not available in this read-only research).
4. **For voices**: the recording is absent from the sound banks AND the ID is unreferenced by every dialogue row AND Workstream D confirms the ID-to-voice link (today voice links are Unknown).

Until then the honest label stays POTENTIALLY UNUSED or UNKNOWN, and the viewer must show the rule text next to those badges.
