# Master research index

One section per workstream, extracted from the committed documents (no paraphrase). Evidence labels are counted as written in the record. Negative findings and superseded conclusions are preserved in each workstream's ERRATA.md and in the "closed routes" sections of its findings.

Evidence legend: **Verified** (directly reproduced) · **Strongly supported** (multiple independent observations) · **Hypothesis** (plausible, untested) · **Unknown** (insufficient evidence) · **Disproven** (tested and not supported).

| Workstream | Focus |
|---|---|
| [deliverables](deliverables/) | Reader/Story Mode proposals and the narrative research closure roadmap. |
| [workstream-adv](workstream-adv/) | ADV container structure: instruction stream, framing and column layout. |
| [workstream-c](workstream-c/) | Dialogue container mapping: conversation records, TEV blocks and ID lists. |
| [workstream-chapter-sprites](workstream-chapter-sprites/) | Chapter title sprite extraction, naming and pairing. |
| [workstream-character-consolidation](workstream-character-consolidation/) | Character association consolidation across texinfo name tables. |
| [workstream-contact-sheet-audit](workstream-contact-sheet-audit/) | Contact-sheet attribution audit after the movie overview defect; verified sheets and duplicate groups. |
| [workstream-cue-state](workstream-cue-state/) | Cue/state audio configuration layer decode. |
| [workstream-d](workstream-d/) | kIDsobjdb text objects, sound streams and TEV link mapping. |
| [workstream-e](workstream-e/) | Localisation inventory: languages, duplicates, orphans and catalogue. |
| [workstream-evidence-inventory](workstream-evidence-inventory/) | Narrative evidence inventory and the manual observation procedure. |
| [workstream-f](workstream-f/) | Movies, BGM and SRSA audio model; movie table values; MV00_03 proof of concept. |
| [workstream-p1-narrative](workstream-p1-narrative/) | P1: narrative positions, STRTG profile and framing fields. |
| [workstream-p2-speaker](workstream-p2-speaker/) | P2: speaker columns and texinfo/DB joins. |
| [workstream-p3-sequencing](workstream-p3-sequencing/) | P3: sequencing evidence. |
| [workstream-production-art](workstream-production-art/) | G1T production-art classification, BC7 browser path, browse sheets and the Iori portrait page. |
| [workstream-repo-consolidation](workstream-repo-consolidation/) | Repository consolidation: public research preservation, private archive planning and the contact-sheet index. |
| [workstream-save-discovery](workstream-save-discovery/) | Save container discovery (closed: protected container). |
| [workstream-story-battle](workstream-story-battle/) | Story Mode battle subtitle matching method and requirement. |
| [workstream-storyboard-hunt](workstream-storyboard-hunt/) | Opening animatic and animated opening identification, alignment and comparison. |
| [workstream-untranslated-audit](workstream-untranslated-audit/) | Untranslated dialogue reconciliation. |
| [workstream-unused-content](workstream-unused-content/) | Unused narrative content: singleton groups and duplicates. |
| [workstream-voice-pilot](workstream-voice-pilot/) | Voice-stream ASR pilot. |

## deliverables

**Focus:** Reader/Story Mode proposals and the narrative research closure roadmap.

## workstream-adv

**Focus:** ADV container structure: instruction stream, framing and column layout.

**Evidence labels in the record:** Verified ×5 · Strongly supported ×1 · Hypothesis ×3 · Unknown ×6 · Disproven ×0

**Summary:** # Workstream ADV - Do ADV identifier prefixes name speakers or gameplay contexts? Question from the requester: do ADV identifier prefixes correspond to individual speakers or to gameplay contexts, specifically ADV001 (hypothesized Iori) and ADV006 (hypothesized Saber)? Research folder: `<RESEARCH_ROOT>\workstream-adv\` (git-ignored). Read-only on the game and repository. Evidence labels: **Verified** (reproduced from bytes/fields), **Strongly supported** (several consistent signals), **Hypothesis** (plausible, not proven), **Unknown** (no evidence). **Naming rule applied:** the Iori/Saber attributions are hypotheses. No name is reported as verified here - none reached two independent name-bearing signals.

**ERRATA (8 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream ADV (review by the independent reviewer, applied 2026-12-22); 1. Minor range; 2. Absent major numbers; 3. "ADV = gameplay context" verdict; 4. "ADV006 is therefore not Iori"; 5. Kanji-only name scan; 12. ADV006 summary row wording (final review); Files changed

## workstream-c

**Focus:** Dialogue container mapping: conversation records, TEV blocks and ID lists.

**Evidence labels in the record:** Verified ×10 · Strongly supported ×2 · Hypothesis ×7 · Unknown ×6 · Disproven ×0

**Summary:** # Workstream C - Chapter, scene and conversation research (Fate/Samurai Remnant) Research folder: `<RESEARCH_ROOT>\workstream-c\` (git-ignored). Read-only: no game file or project source file was modified. Every number below comes from the scripts in this folder (see `commands.md`). Evidence labels used: **Verified** (reproduced directly from bytes/fields), **Strongly supported** (statistical or multiple independent signals), **Hypothesis** (plausible, not proven), **Unknown** (no evidence).

## workstream-chapter-sprites

**Focus:** Chapter title sprite extraction, naming and pairing.

**Evidence labels in the record:** Verified ×12 · Strongly supported ×2 · Hypothesis ×3 · Unknown ×3 · Disproven ×0

**Summary:** # Chapter-title sprites (`stl_chapter_*`) in the FSR UI texinfo tables - **Corpus:** `<EXTRACTION_ROOT>` (payloads tree, read in place; nothing copied into a repository). - **Deliverable root:** `<RESEARCH_ROOT>\workstream-chapter-sprites\` (git-ignored local data). - **Viewer sources inspected (never modified):** EIGETSU checkout `<PROJECT_WORKSPACE>\worktrees\fatesr-tier2\tools\eigetsu-asset-viewer\src\` - `texinfo.js` (record layout), `formats.js` (`parseG1T`, `decodeTexture`), `png.js`.

**ERRATA (6 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream chapter sprites (review by the independent reviewer, applied 2026-12-22); 1. Copy-count arithmetic; 2. stl_chapter_00_num English; 3. Chapter-index mapping in the Unknowns; 4. Sibling names; 5. BC7 atlas (Info)

## workstream-character-consolidation

**Focus:** Character association consolidation across texinfo name tables.

**ERRATA (6 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream character consolidation (review by the independent reviewer, applied 2026-12-22); 1. CA-07 expected-chance figure and tested set; 2. CA-02 Jaccard and subset details (inherited from P2 FINDINGS; also corrected there); 3. CA-15 label precision; 4. CA-14 wording (Info); 5. Summary wording

## workstream-contact-sheet-audit

**Focus:** Contact-sheet attribution audit after the movie overview defect; verified sheets and duplicate groups.

## workstream-cue-state

**Focus:** Cue/state audio configuration layer decode.

**Evidence labels in the record:** Verified ×28 · Strongly supported ×6 · Hypothesis ×2 · Unknown ×5 · Disproven ×0

**Summary:** # Workstream CUE-STATE - the KTSR cue/config layer and state containers **Research root:** `<RESEARCH_ROOT>\workstream-cue-state\` (git-ignored - nothing committed or published) **Inputs:** the verified extraction `<EXTRACTION_ROOT>\b6e28c40` (221 `.srsa`, read-only), and the existing workstream F/D/P1/P2 deliverables listed in commands.md. No game process, no instrumentation, no game or repo file modified. Evidence labels: **Verified** = reproduced directly from the bytes by a script in this folder. **Strongly supported** = several consistent observations, interpretation not proven. **Hypothesis** = plausible reading, not confirmed. **Unknown** = no reliable identification - recorded, not guessed. ---

**ERRATA (7 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream cue/state (review by the independent reviewer, applied 2026-12-22); 1. "1,481 cues have no sound anywhere"; 2. State duration and rate claims; 3. Id-space sizes in the bounded-negative table; 4. Graph-negative labelling; 5. Ordering claim; 6. Summary name list (Info)

## workstream-d

**Focus:** kIDsobjdb text objects, sound streams and TEV link mapping.

**Evidence labels in the record:** Verified ×28 · Strongly supported ×5 · Hypothesis ×3 · Unknown ×12 · Disproven ×0

**Summary:** # Workstream D findings - speaker identifiers, character DB, voice resources and playback **Scope:** read-only research on the installed game and the dialogue container; no source or game file modified. **Deliverables:** this file, inventory-summary.md, playback-feasibility.md, mapping-schema.json, candidate-mappings.jsonl, README.md (scripts and commands), plus the JSON/CSV evidence files in this folder. Evidence labels: **Verified** = directly observed and counted in the data, reproducible from the scripts. **Strongly supported** = several consistent observations, interpretation not proven. **Hypothesis** = plausible reading, not confirmed. **Unknown** = no reliable identification - recorded, not guessed. ---

## workstream-e

**Focus:** Localisation inventory: languages, duplicates, orphans and catalogue.

**Evidence labels in the record:** Verified ×8 · Strongly supported ×2 · Hypothesis ×2 · Unknown ×7 · Disproven ×0

**Summary:** # Workstream E - Hidden, unused and alternate dialogue (Fate/Samurai Remnant) Research folder: `<RESEARCH_ROOT>\workstream-e\` (git-ignored). Read-only on the game install and the repository. All numbers are produced by the scripts in this folder (`commands.md`).

**ERRATA (14 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream E (review by the independent reviewer, applied 2026-12-22); 1. Top-level eventId; 2. Duplicate catalogue IDs; 3. otherLanguagesPresent; 4. "7,725 Japanese-only"; 5. "English non-empty with Japanese empty: 8 lines"; 6. TEV "ordering artifact"; 7. unreferenced/22458 classification

## workstream-evidence-inventory

**Focus:** Narrative evidence inventory and the manual observation procedure.

## workstream-f

**Focus:** Movies, BGM and SRSA audio model; movie table values; MV00_03 proof of concept.

**Evidence labels in the record:** Verified ×24 · Strongly supported ×3 · Hypothesis ×4 · Unknown ×16 · Disproven ×0

**Summary:** # Workstream F findings - cutscene audio reconstruction **Deliverables:** this file, shared-event-audio-model.md + .schema.json, poc-MV00_03.md + poc-timeline.json, assets/ (short local samples), README.md (scripts and commands), JSON/CSV evidence files. Evidence labels: **Verified** = directly observed and counted, reproducible from the scripts. **Strongly supported** = consistent multi-way evidence, interpretation not proven. **Hypothesis** = plausible reading, not confirmed. **Unknown** = no reliable identification - recorded, not guessed. ---

**ERRATA (7 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream F (independent review by the independent reviewer); E1 - BGM bank claim (factual over-claim); E2 - Misnamed field in stream-ids.json; E3 - "10,861/10,861 exact stream" overstated the test; E4 - Hash-match range "98-100%"; E5 - Ambiguity caution for multi-candidate descriptors; Files changed by these corrections

## workstream-p1-narrative

**Focus:** P1: narrative positions, STRTG profile and framing fields.

**Evidence labels in the record:** Verified ×36 · Strongly supported ×6 · Hypothesis ×2 · Unknown ×10 · Disproven ×0

**Summary:** # Workstream P1 - Narrative structure: decoding `0x590f6c1f.file` and what STRTG references mean **Research root:** `<RESEARCH_ROOT>\workstream-p1-narrative\` (git-ignored; everything here was written into it, nothing committed) Evidence labels (same definitions as the other workstream reports): **Verified** = reproduced directly from bytes/fields by the scripts in this folder. **Strongly supported** = several consistent observations, interpretation not proven. **Hypothesis** = plausible reading, not confirmed. **Unknown** = no evidence - recorded, not guessed. Every number in this report comes from a script in this folder, run on the installed game files. No game or repository file was modified; no game process or instrumentation was used. ---

**ERRATA (3 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream P1 (review by the independent reviewer, notes 2026-12-22); 1. Cross-file chance wording; 2. Duration shuffle control

## workstream-p2-speaker

**Focus:** P2: speaker columns and texinfo/DB joins.

**Evidence labels in the record:** Verified ×17 · Strongly supported ×6 · Hypothesis ×3 · Unknown ×2 · Disproven ×0

**Summary:** # Workstream P2 - Character identification: speaker-column test and texinfo/DB joins - **Research root:** `<RESEARCH_ROOT>\workstream-p2-speaker\` (git-ignored - nothing committed or published) - **Inputs:** installed game container `<GAME_INSTALL>\ebc8c781\170b1e1e.bin`; verified extraction `<EXTRACTION_ROOT>`; prior workstreams ADV and D read-only. - **Evidence labels:** **Verified** (reproduced from bytes/fields), **Strongly supported** (several consistent signals, interpretation not proven), **Hypothesis** (plausible, not proven), **Unknown** (no evidence).

**ERRATA (4 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream P2 (review by the independent reviewer, applied 2026-12-22); 1. Shared-value argument; 2. w3.hi; 3. Texinfo family Jaccard and subset numbers (from the independent reviewer's review of the consolidation)

## workstream-p3-sequencing

**Focus:** P3: sequencing evidence.

**Evidence labels in the record:** Verified ×3 · Strongly supported ×3 · Hypothesis ×2 · Unknown ×4 · Disproven ×0

**Summary:** # Workstream P3 - Narrative sequencing: movie-table ordinals vs TEV major blocks **Deliverables:** this file, `p3-sequencing.cjs`, `p3-sequencing.json`. Evidence labels: **Verified** = reproduced directly from the data; **Strongly supported** = consistent multi-way evidence, interpretation not proven; **Hypothesis** = plausible, not confirmed; **Unknown** = no reliable identification.

**ERRATA (2 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream P3 (review by the independent reviewer, applied 2026-12-22); 1. Wording - ordinal vs inversion count

## workstream-production-art

**Focus:** G1T production-art classification, BC7 browser path, browse sheets and the Iori portrait page.

## workstream-repo-consolidation

**Focus:** Repository consolidation: public research preservation, private archive planning and the contact-sheet index.

## workstream-save-discovery

**Focus:** Save container discovery (closed: protected container).

**Evidence labels in the record:** Verified ×1 · Strongly supported ×0 · Hypothesis ×0 · Unknown ×1 · Disproven ×0

**Summary:** # Workstream: save-file discovery (final bounded static sweep)

**ERRATA (4 headings - corrections and superseded notes kept deliberately):** ERRATA - Workstream save discovery (review by the independent reviewer, applied 2026-12-22); 1. Slot arithmetic; 2. "Matches no known container magic"; 3. Bounded scan caveat

## workstream-story-battle

**Focus:** Story Mode battle subtitle matching method and requirement.

## workstream-storyboard-hunt

**Focus:** Opening animatic and animated opening identification, alignment and comparison.

**Evidence labels in the record:** Verified ×2 · Strongly supported ×1 · Hypothesis ×0 · Unknown ×0 · Disproven ×0

**Summary:** # Workstream storyboard hunt - production artwork in the cinematic resources **Reference:** the project owner's recovered image (a locally supplied reference image) - Iori seated at the left, Saber standing with a sword at the right, rough monochrome on a grey gradient.

## workstream-untranslated-audit

**Focus:** Untranslated dialogue reconciliation.

**Evidence labels in the record:** Verified ×0 · Strongly supported ×0 · Hypothesis ×0 · Unknown ×2 · Disproven ×0

**Summary:** # Untranslated and potentially unused dialogue - targeted audit

## workstream-unused-content

**Focus:** Unused narrative content: singleton groups and duplicates.

**Evidence labels in the record:** Verified ×1 · Strongly supported ×0 · Hypothesis ×0 · Unknown ×1 · Disproven ×0

**Summary:** # Potentially unused narrative content - targeted investigation **Rule applied:** unresolved references never establish unused content; nothing here is called cut or unused without runtime evidence.

## workstream-voice-pilot

**Focus:** Voice-stream ASR pilot.

**Evidence labels in the record:** Verified ×0 · Strongly supported ×0 · Hypothesis ×0 · Unknown ×1 · Disproven ×0

**Summary:** # Voice-stream ASR pilot - findings **Tooling:** faster-whisper 1.2.1 (small model, Japanese, int8) on CPU; RTX 5070 present but unused (no CUDA/cuDNN runtime installed).

