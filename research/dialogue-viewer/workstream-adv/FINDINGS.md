# Workstream ADV - Do ADV identifier prefixes name speakers or gameplay contexts?

Question from the requester: do ADV identifier prefixes correspond to individual speakers or to gameplay contexts, specifically ADV001 (hypothesized Iori) and ADV006 (hypothesized Saber)?

Research folder: `<RESEARCH_ROOT>\workstream-adv\` (git-ignored). Read-only on the game and repository.
Evidence labels: **Verified** (reproduced from bytes/fields), **Strongly supported** (several consistent signals), **Hypothesis** (plausible, not proven), **Unknown** (no evidence).

**Naming rule applied:** the Iori/Saber attributions are hypotheses. No name is reported as verified here - none reached two independent name-bearing signals.

## 1. ADV identifier structure (Verified)

Source: A01-adv-structure.cjs, A01b-adv-rows.cjs, A02-adv-checks.cjs, A07-summary.cjs.

- The ADV companion list (entries 22424-22428, five identical copies) holds **195 ADV IDs** (`ADV<major>_<minor>`), all distinct. They attach to the **195 rows** of the five-member group 19436-19440 (R=20, pointer word 0, hash word 1). One ID per row: **1:1 with dialogue rows**.
- List order equals hash-named order on all 195 rows.
- **30 distinct majors**, 1..148 with 118 numbers absent (e.g. 2-5, 7-41, 46, 55-62, 67-90, 95, 98-120, 122, 124-142, 144, 146). Minors range 1..62 (ADV123 spans 58-62).
- Every record's word-2 **high u16 equals the row's ADV major** (195/195). Word 2's low u16 takes 25 values and is *mostly* constant per major, but ADV091 has {0,70,324}, ADV094 {0,324}, ADV145 {71,324} - so it is not a clean per-major file counter.
- **No TEV co-occurrence:** no TEV/BT hash occurs in the ADV group (0), and no ADV hash occurs anywhere else in the container (0 outside 19436-19440). ADV IDs are therefore not 1:1 with TEV message IDs and never span TEV groups.
- Word 4 is a **bitfield + index** (high u16 in {0, 1024, 2048, 4096}, low u16 1..11547), not the TEV group's `w4.lo` counter; no identity relation between them was found (Unknown).
- No duplicates, no shape anomalies: all 195 strings match `ADV#_#`.

## 2. Distribution (Verified)

Source: A07-measurements.json (full per-major table), A01b-adv-rows.cjs.

- **29 of 30 majors form one contiguous row block.** The exception is **ADV006**: rows 27-44 plus row 178 (2 runs, 19 rows).
- Block sizes: 13 majors have 2 rows; 17 have 4-19 rows (ADV001 18, ADV006 19, ADV054 18, ADV091 18, ADV094 12, ADV145 14, ADV121 9, ADV096 8, ADV097 6, ADV123 5, ADV143 6, ADV147 8, ADV148 8, ADV064 6, ADV065 6, ADV092 4, ADV093 4).
- **30 minor numbers are reused across majors**: minors 1 and 2 appear in 13 majors, 47 and 51 in 8 majors, 48 and 52 in 4. A minor is therefore not a per-major line serial.
- 16 majors have internal minor gaps (e.g. ADV001 lacks 18-19; ADV006 lacks most values between 1 and 58; ADV042-045 each hold only 47 and 51).
- English coverage: 83 of 195 rows have English text; 112 are empty (Workstream D counted 112 empty-English rows with a sound descriptor).

## 3. Independent signals

### 3.1 Voice resources (reusing Workstream D, not redone)
All 195 ADV rows hash to a KTSR sound chunk and link to a unique Ogg stream (D: 195 lines, `soundIdsMatched` 195, `cueLinked` 195; duration vs text length r = 0.766). The sound data contains no character names, and D's verified conclusion is that speaker identity is Unknown. **The voice side therefore cannot corroborate a name** (Verified negative reused).

### 3.2 Cross-resource reference tables
- `0xc955745d.file`: 4,267 records of the shape `[.., 0x15f4d409, X, <hash>, 0x20, Y, ..]`, and **every one of them references an SCV ID** (A03b-record-shape.cjs). The 6 ADV hash occurrences in this file are outside that structure and at chance level (about 2.6 expected) - **no verified ADV cross-reference**.
- `0x590f6c1f.file`: references STRTG (822 of 823), not ADV (Workstream C).

### 3.3 Object DB character/text join
Workstream D's 1,163 text objects contain only 70 distinct KTIDs. Checked in A04b-text-object-join.cjs: **0 ADV hashes match a text-object KTID**, 0 text objects contain "ADV", 0 text objects equal an ADV line. **There is no join path from ADV IDs to character entries - Unknown.**

### 3.4 Namespace confinement
The entire ADV namespace lives in one 195-line table. A property of individual speakers would be expected to recur wherever those speakers appear; it does not (0 hits outside). This is structural evidence against a *global* speaker namespace, though it does not rule out "one speaker per block".

## 4. Content clues (Hypothesis only - cannot name anyone)

Source: A05-content-clues.json, A08-adv001-006-lines.cjs.

- Each block is stylistically coherent: shopkeeper greetings (ADV143/145/147/148), power-up quotes (ADV001, 006, 047-053), battle taunts (ADV091-094), companion chatter (ADV006). This supports "one block = one character in one situation" but names nobody.
- On **6 of 19 ADV006 lines** the speaker addresses [game text] by name (e.g. "[game text]", "[game text]", "[game text]"): those lines cannot be spoken by Iori. Extending that to the whole block assumes one speaker per block, which is exactly what is unknown - so the block-level reading is **conditional on the one-speaker hypothesis**. The speaker behaves like a close companion - consistent with Saber but equally with other companions.
- ADV042/044/045 address "[game text]"; ADV050 and ADV064 mention [game text] as a third person.
- **ADV001** (rows 0-17) is a set of sword-maintenance/polishing lines ("[game text]", "[game text]", "[game text]"): no pronouns, no personal names, no English. Nothing ties it to Iori or excludes him.
- Speech style is supporting evidence only; per the assignment it cannot verify a name.

## 5. Verdicts

| claim | verdict | basis |
|---|---|---|
| ADV = speaker | **UNKNOWN** | No name-bearing signal. Blocks are contiguous and the namespace is confined to one table; each block *could* be one speaker's set, but nothing establishes it. Missing: an independently identified speaker field, voice-actor identity or name reference. |
| ADV = gameplay context (script/scene block) | **HYPOTHESIS** (undetermined) | Self-contained subsystem table (0 hits outside); contiguous coherent blocks; word-2 high u16 echoes the major. But contiguity, minor reuse and confinement fit a one-speaker-per-block model equally well, so neither reading is established. The structural facts stay Verified; the scene/script mapping is a Hypothesis; the exact context is Unknown. |
| ADV001 = Iori | **UNKNOWN** | Generic sword-maintenance lines with no pronouns or names; no independent Iori reference exists to compare against (speaker identity Unknown). Neither supported nor contradicted. |
| ADV006 = Saber | **UNKNOWN** | On 6 of 19 ADV006 lines the speaker addresses Iori by name, so those lines cannot be Iori; extending that to the whole block is conditional on the one-speaker hypothesis. The content fits a companion but cannot pick Saber over other companions; archaic phrasing is consistent but not distinctive. Missing: a verified speaker field or voice identity. |

## 6. Contradictions and caveats preserved

- Minor numbers are reused across majors (47 and 51 in eight majors), contradicting a naive `(scene, line)` reading of `ADV<major>_<minor>`.
- ADV006 is the only major with two runs; row 178 (ADV006_058) sits 134 rows away from its block.
- `w2.lo` is not constant per major (ADV091/094/145), so "major = one file with one serial" is not supported as stated.
- The 6 ADV hash hits in `0xc955745d.file` are chance-level; they are not evidence of a reference.

## 7. What evidence would settle it

1. A speaker/character field in the record, or a CH-style character list joined to ADV IDs (none exists in the container so far).
2. Voice-actor identification from the KTSR banks (no name data in the sound resources; D found none).
3. Runtime observation of the ADV lines with the game's own speaker labels.
4. ADV script resources (in .fdata/.file) that reference character names or model IDs - the install scans found no identifier strings outside the text container.

Until then ADV001 and ADV006 stay **Unclassified** in the viewer.

## 8. Deliverables

- This file.
- `A09-verdicts.json` (verdicts + structure), `A07-measurements.json` (per-major table), `A01-adv-structure.json`, `A05-content-clues.json`.
- `ERRATA.md` - reviewer corrections applied to these deliverables (nothing silently rewritten).
- Scripts A01, A01b, A02, A03, A03b, A04, A04b, A05, A06, A06b, A06c, A07, A08, A09 and `commands.md`.
