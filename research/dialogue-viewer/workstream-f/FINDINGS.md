# Workstream F findings - cutscene audio reconstruction

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Mode:** read-only research. Everything written is under `local-data\research\workstream-f` (git-ignored).
**Deliverables:** this file, shared-event-audio-model.md + .schema.json, poc-MV00_03.md + poc-timeline.json,
assets/ (short local samples), README.md (scripts and commands), JSON/CSV evidence files.

Evidence labels: **Verified** = directly observed and counted, reproducible from the scripts.
**Strongly supported** = consistent multi-way evidence, interpretation not proven.
**Hypothesis** = plausible reading, not confirmed. **Unknown** = no reliable identification - recorded, not guessed.

---

## 0. Findings at a glance

| # | Finding | Evidence |
|---|---|---|
| 1 | Every one of the 23,157 Ogg streams in the 52 `.file` banks carries an event-ID hash at stream-chunk +0x08 (`{type,size,eventId,0x20,oggSize,0,0,0}` then KOVS at +0x20) | **Verified** (23,157/23,157; KOVS at +0x20 in all) |
| 2 | The event-ID families are TEV 11,504, SCV 6,266, unknown 3,252, STRTG 822, SIV 338, SIVE 248, SIVA 208, ADV 195, **bgm 96**, NR 82, SIVSM 49, SIVVC 48, SIVCN 42, SIVM 7 | **Verified** hashes; family names are the ID-list prefixes |
| 3 | The D sample-count link and the direct ID link agree on the exact stream in **11,727 of 11,727** lines where both exist (the earlier 10,861 figure came from a first-occurrence line map that undercounted duplicate TEV ids; F08 now compares the stream's own event id with the line's ID word) | **Verified** |
| 4 | `bgm001`..`bgm096` hash into the sound-id space; the BGM descriptor's +0x44 sample count equals the stream granule in 96/98 records; the 96 BGM streams are in four banks (`0x272c6efb.file` 91, `0xad1d0010.file` 2, `0xd66ce491.file` 1, `0xffbcc912.file` 2) | **Verified** |
| 5 | Group 19712 is a 160-row Japanese music-title list (159 titles); its index alignment with `bgmNNN` is **not** established | titles **Verified**; alignment **Unknown** |
| 6 | Movie file ids are the KT hash of the **two-part** MV name: all 791 MV strings match when reduced to `MVxx_yy`; 54 distinct scene names cover 54 of 451 movie files | **Verified** hash equality; coverage **Verified** |
| 7 | The 448 movie-id records in the ARCH payload are `{movie id, u32}`; the u32 is an ordinal 4..97 for 94 story cutscenes, 0 for 273 records, constant blocks 1536/1792/2048 at the end; its meaning is **Unknown** | records **Verified**; meaning **Unknown** |
| 8 | MV00_03 = `41def5c7.bin`, the only movie with embedded audio: ASF, VC-1 1920x1080 + WMA Pro 2ch 48 kHz, 75.383 s; the audio decodes (10 s WAV extracted locally) | **Verified** (PyAV) |
| 9 | No decoded event script sequences movie, BGM, voice and camera; the cue/state layer has no verified playback/loop/volume/fade semantics | **Verified absence** in the extraction; semantics **Unknown** |
| 10 | Browser playback: the `.file` Ogg Vorbis streams play after de-obfuscation (Chrome/Edge/Firefox); `.srsa` ADPCM and ASF/WMA do not | **Verified** decode; browser support is a platform fact, not tested here |

---

## 1. Inputs and method

Read-only: the install `<GAME_INSTALL>`, the extraction
`<EXTRACTION_ROOT>` (141,499 files), the dialogue container
`ebc8c781\170b1e1e.bin`, the EIGETSU viewer sources (inspected, not copied) and the the project reports.
Workstream C's findings (`local-data\research\workstream-c`) and Workstream D's (`workstream-d`) were
read first and are reused where cited.

For every association the test was a hash match, an identical identifier or a direct record reference.
No association in this report rests on proximity alone.

---

## 2. BGM identifiers

### 2.1 The `bgmNNN` convention (Verified)

KT-hashing lowercase `bgm` + 3-digit number and testing membership in the 32,126 distinct `.srsa`
sound ids gives consecutive hits for **bgm001 through bgm096** (96/96), and none for uppercase
`BGM001`, `BGM_001`, `bgm_001`, `bgm1` or the SE/VOICE/VO/MV forms (2,001 candidates each). Under
chance ~0.015 hits are expected per 2,001 candidates; 96 consecutive hits is a naming convention, not
coincidence (**Verified**).

The 96 BGM streams sit in four banks: `0x272c6efb.file` holds 91, in descending id order (stream 0 = bgm091), `0xad1d0010.file` holds bgm092/093, `0xd66ce491.file` bgm094 and `0xffbcc912.file` bgm095/096. The descending-order index mapping is valid only inside `0x272c6efb.file`. The BGM
sound descriptor uses a different field packing from the voice descriptors: sample rate at +0x40 and
sample count at +0x44 (voice: +0x48 and +0x4C). +0x44 equals the stream granule in 96 of 98 records
(the 2 exceptions stay Unknown) (**Verified** equality; descriptor reading **Strongly supported**).

### 2.2 Group 19712 (Verified title list, alignment Unknown)

Entry 19712 is a 160-row, 4-byte table: row 0 empty, rows 1-159 Japanese titles
("[game text]", "[game text] (feat.[game text])", "[game text]", ...). It is a music-title list. There is no ID column,
and the number of titles (159) differs from the number of identified bgm ids (96), so **title[i] = bgm(i)
is a Hypothesis only** and is not used anywhere in the mapping. The BGM ids are named by hash, not by title.

### 2.3 What BGM ids reference

`bgmNNN` -> `.srsa` sound descriptor -> `.file` Ogg stream (96 tracks). The cue records that reference
these ids exist (28,884 cue records key on sound ids) but their command semantics are **Unknown**.

---

## 3. Movie naming and the movie table

### 3.1 MV names (Verified)

The text container holds 791 MV strings (in the 1,141-entry mixed list and table 21231). Hashing the
**two-part** prefix (`MV00_00_005` -> `MV00_00`) matches a movie file id for all 791 strings; the full
string matches 1 (`MV00_03`), lowercase 0, no-underscore 0, first-part 0. The 791 strings collapse to
**54 distinct scene names**, covering **54 of the 451** movie files. The other 397 movie ids have no MV
name in this container (**Unknown**).

### 3.2 The 448-record movie table (Verified records, Unknown meaning)

At payload offset ~119.5 MB there are 448 8-byte records `{movie id, u32}` (440 consecutive 8-byte
steps plus a few gaps). The second field has **85 distinct values (0-2202)** and is non-decreasing in
445 of 447 steps. The first 94 story movies carry ordinals increasing one per record in MV order
(4..52, 55..59, 60..74, 90..97); 273 records carry 0 and their movie durations are all 1.2-16.3 s, while
non-zero records span 2.0-243.9 s - so the field is not simply "is this a long cutscene". The tail blocks
are constant 1536 (43 records), 1792 (17) and 2048 (34). No text line, BGM id or stream references these values, so the field's meaning is **Unknown**
(a per-chapter or per-table index is a Hypothesis with no support yet).

---

## 4. Cutscene/event references to audio ids (direct)

The stream chunk header is the direct reference:

```
+0x00 u32 BE type = 0x09D4F415
+0x04 u32 LE size
+0x08 u32    event ID hash        <-- direct reference to the dialogue/sound id space
+0x0C u32    0x20
+0x10 u32    Ogg size (KOVS header + payload)
+0x14 u32    0
+0x18 u32    0
+0x1C u32    0
+0x20 "KOVS" + block size ...
```

This is **Verified** on all 23,157 streams. It is also why workstream C found STRTG hashes in
`0x590f6c1f.file` (822 streams, 822 STRTG ids) and SCV hashes in `0xc955745d.file` (4,267 streams,
4,340 hash occurrences). The reverse direction - a cutscene/movie resource naming an audio id - is
**not** present in any decoded structure.

---

## 5. The audio command layer

| Structure | Count | What is verified | What is Unknown |
|---|---:|---|---|
| Cue records (BD888C36) in `.srsa` | 28,884 | node-tree framing; +0x00 equals a sound id of the same bank; the id repeats at +0xAC/+0xB4 for the dominant forms | playback/loop/stop/volume/fade semantics of every other field |
| State containers (A9D23BF1) | 5 | parameter-like constant tables; one 366,608-byte table holds all 91 sound ids of its bank | schema, command meaning |
| Sfx variations (836FBECA) | 95 | framing | semantics |
| Mixer buses (`.sgcbin`) | 11 buses + 5 preset objects | bus names and stored ids (Bus_Ducking_BGM, Bus_Ducking_SE, Bus_MOVIE, Bus_Reverb, Bus_Master, ...; DuckingComp_BGM/SE, MasterComp, DuckingTrigger, FXEqualizerPreset) | routing and parameter values |
| Scenario bytecode | 0 identified | no event-script resource found in the extraction (`5b2970fc` is KTF2, `g1a` is motion) | - |

**No command structure with verified playback/looping/volume/fade semantics exists in the decoded data.**
The mixer proves a BGM/SE/MOVIE bus architecture (**Verified names**), but nothing shows which bus a
given cutscene uses.

---

## 6. TEV dialogue references within cutscene resources

- **Audio -> dialogue (Verified):** a TEV voice stream's event id is the hash of a TEV id, and the dialogue record's companion-ID word is the same hash. 11,504 streams carry TEV ids; the direct and sample-count links agree 11,727/11,727 (F08: the sample-linked stream's own event id equals the line's ID word in every case).
- **Ambiguity caution:** when a descriptor's sample count matches several streams (1,499 of 22,858 descriptors: 720 two-to-two, 16 three-to-three, 11 one-to-two), every candidate has the same duration. A consumer must not silently pick one as "the" voice - only a direct event-ID reference in the stream header resolves the choice.
- **Cutscene -> dialogue (Unknown):** no movie record references a TEV id, and no TEV id references a movie. The only candidate is the shared `major_minor` numbering shape (MV00_03 vs TEV00_03) - a **Hypothesis**, listed with its 9 lines in poc-MV00_03.md but never merged into the verified timeline.

---

## 7. Synchronization and timeline model

The model (shared-event-audio-model.md) separates verified timeline entries from candidates. Verified timing exists only:

1. **inside a movie file** - its own streams share one duration (MV00_03: video and audio both 75.383 s);
2. **per audio stream** - last granule / sample rate (e.g. TEV00_00_000 = 5.100 s).

There is **no verified cross-track ordering**: no timestamp ties a dialogue line, BGM track, camera motion or character animation to a movie. The text lines have archive order but no timestamps; G1A/G2A motions carry their own clip timing but no link to dialogue. A timeline that places TEV00_03 lines inside MV00_03 would be fabrication, so none is produced.

---

## 8. Browser playback applicability

| Format | Browser-native playback | Evidence |
|---|---|---|
| `.file` KTSR Ogg Vorbis | **Yes** after de-obfuscating the first 0x100 bytes (Chrome, Edge, Firefox; not Safari) | Decoded with FFmpeg: 5 streams, 1/2/4/6 channels, 1-303 s, sample counts exact |
| `.srsa` ADPCM sample data | **No** - codec parameters Unknown | 4-bit ADPCM-like statistics only |
| ASF/WMA (MV00_03) | **No** in browsers; the decoded WAV is playable | PyAV decode; EIGETSU movie module documents ASF limits |
| WebM/VP9 movies | video **Yes**, but they have no audio track (448/448) | media survey + EIGETSU movie.js |

The viewer-side path already exists as a GPL-3.0 reference: EIGETSU's `buildOggStream` de-obfuscates, validates the capture headers and returns an `audio/ogg` Blob. Reuse versus reimplementation is a licensing decision for the project owner; this assignment only establishes feasibility.

---

## 9. Limits and unvoiced distinction

- 3,252 streams carry event ids whose name hash is not in any container ID list (**Unknown** family).
- 8 event ids own more than one stream (variants) (**Verified** count).
- 397 movie files have no MV name; 397 vs 54 is a container coverage limit, not a contradiction.
- A line with no stream (e.g. TEV 159 text lines) is **unvoiced or unknown**; a line with a direct stream id is **voiced (Strongly supported)**; a zero-ID line is a placeholder (no event, no voice). The three cases are kept separate in the model.

---

## 10. Contradictions and corrections

- **D report:** ".file KTSR banks contain no sound-id chunks." That was true of the C5CCCB70 sound chunks; it missed that the 09D4F415 **stream chunk header** carries the event id. Corrected here (**Verified** on all streams).
- **D report:** "banks are per-scene." Refined: banks are organised by ID family (0xe43e617e = TEV only, 0xc955745d = SCV only, 0x272c6efb = BGM only) and a TEV block maps to one bank; "per-scene" was an over-reading of the block purity.
- **D report:** the 1,141-entry list was called SP. Workstream C's string census shows it is MV 790 + SP 168 + NR 82 + CH 51 (one mixed list). Corrected.
- **Media survey:** "no Vorbis capture headers in KTSR." The headers exist but are XOR-obfuscated in the first 0x100 bytes; FFmpeg decodes the streams. Corrected (D already noted this).
- **Movie table field:** the earlier doc reported 85 values 0-2202 and non-decreasing in 445 of 447 steps - reproduced exactly. Its meaning remains Unknown in both reports.

---

## 11. Open unknowns

1. Meaning of the movie-table u32 field.
2. Alignment of the 159 music titles in 19712 with the 96 `bgmNNN` ids.
3. Semantics of cue/state records (playback, loop, volume, fade).
4. Speaker identity - no validated field (Workstream D).
5. Identity of the 3,252 unknown stream event ids.
6. Which BGM plays in which cutscene.
7. How a cutscene's voice lines are timed against the movie.

---

## 12. Reproduction

See README.md. Scripts F01-F15 each write their output into this folder; inputs are the install, the extraction and the dialogue container named in each command.
