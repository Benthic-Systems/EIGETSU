# Proof-of-concept cutscene - MV00_03 (41def5c7.bin)

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Machine-readable timeline:** poc-timeline.json · **Extracted local assets:** assets/ (git-ignored)

## 1. Why this cutscene

The movie table in the dialogue container (448 8-byte records) lists `41def5c7` with value 7, and the
two-part MV prefix `MV00_03` hashes to exactly that id (**Verified**: KT hash equality). It is the only
one of the 451 `.bin` movies that carries an audio track of its own (ASF/WMA; re-verified here with
PyAV), so it is the only cutscene whose original music/voice can be reconstructed without guessing.

## 2. Verified timeline (poc-timeline.json, "verified")

| Time | Track | Detail | Evidence |
|---|---|---|---|
| 0 - 75.383 s | video | VC-1, 1920x1080 | ASF stream header + PyAV probe |
| 0 - 75.383 s | audio | WMA Pro, 2 ch, 48 kHz | ASF stream header + PyAV probe |

Both streams report the same duration (75.383 s). The container is ASF, not WebM - browsers cannot play
it in a `<video>` element (the EIGETSU movie module documents this too).

## 3. Extracted local assets

| Asset | Content | Size |
|---|---|---:|
| assets/MV00_03-asf-audio-10s.wav | first 10 s of the embedded WMA, decoded to 48 kHz stereo PCM | 1,920,044 B |
| assets/0xe43e617e-0.ogg | TEV00_00_000 voice stream (5.1 s, mono Vorbis) | 51,554 B |
| assets/0x272c6efb-1.ogg | bgm090 stream (16.6 s, stereo Vorbis) | 396,977 B |

The WAV was produced by decoding the original track - it is not substituted music. The two Ogg files
are short local samples of verified streams (browser-playable after the viewer's de-obfuscation step).

## 4. Candidate dialogue and voice - HYPOTHESIS, not part of the timeline

The TEV block with the same numbering shape (`TEV00_03`) has 9 lines (rows 72-80). Every line's event
id is present as a stream header in `0xe43e617e.file` (#68-76), so the voice files are real and
playable; the association with MV00_03 is **not** established - it rests only on the shared
`major_minor` numbering shape.

| Line | TEV id | Voice stream | Seconds | Japanese (excerpt) |
|---:|---|---|---:|---|
| 72 | TEV00_03_000 | 0xe43e617e.file#68 | 7.226 | [game text]… |
| 73 | TEV00_03_001 | 0xe43e617e.file#69 | 3.749 | [game text] |
| 74 | TEV00_03_002 | 0xe43e617e.file#70 | 1.055 | [game text]……[game text] |
| 75 | TEV00_03_003 | 0xe43e617e.file#71 | 4.003 | [game text] |
| 76 | TEV00_03_004 | 0xe43e617e.file#72 | 3.195 | [game text] |
| 77 | TEV00_03_005 | 0xe43e617e.file#73 | 3.212 | [game text] |
| 78 | TEV00_03_006 | 0xe43e617e.file#74 | 6.037 | [game text]…[game text] |
| 79 | TEV00_03_007 | 0xe43e617e.file#75 | 2.702 | ……[game text] |
| 80 | TEV00_03_008 | 0xe43e617e.file#76 | 8.774 | [game text]……[game text] |

Total voice 39.953 s - about half the movie's length. That is plausible but is not evidence: no
reference between the movie and the TEV block was found.

## 5. BGM

**Unknown.** 96 `bgmNNN` Ogg streams exist and are named by hash (F09), and the 160-row table 19712 is a
music-title list, but no reference from MV00_03 (or any movie) to a bgm id was found, and the title-list
index alignment is unproven. No music is assigned to this cutscene.

## 6. What is impossible and why

- **Event scripts are not in the extraction.** The only unknown large family, `5b2970fc`, is KTF2
  (`2FTK` container), and `g1a` is motion. No scenario bytecode that would sequence movie, BGM, voice
  and camera was found.
- **The KTSR cue/state layer is undecoded.** 28,884 cue records and 5 state containers exist, but no
  field has verified playback/loop/stop/volume/fade semantics.
- **The movie table's u32 field is undecoded** (85 values, 0-2202; ordinal-like for 94 story movies,
  0 for 273 records, constant blocks 1536/1792/2048 at the end).
- **The WMA track is a mixed original track.** Music, voice and effects cannot be separated from it -
  it is one stereo stream, and no stem data exists.
