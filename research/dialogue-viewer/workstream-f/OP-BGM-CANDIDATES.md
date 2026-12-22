# Opening theme BGM candidates - bounded probe

**Date:** 2026-12-22 · Local only · Status: **Hypothesis** (not confirmed)

## Question
Which BGM stream is the animated opening's theme? The OP movie (`02bb6fe1`, 117.12 s) has no audio track, so the theme must be a separately played audio stream.

## Method
- All 23,157 Ogg streams in `stream-ids.csv` (bank, index, family, event id, duration) were filtered for durations within 0.6 s of the opening's 117.12 s.
- The two matches were extracted from their bank with `F11_extract_samples.cjs` and decoded with PyAV.

## Result
| Stream | Bank index | Duration | Decode |
|---|---|---|---|
| `bgm026` | `0x272c6efb.file` #65 | 117.097 s | Vorbis, 48 kHz stereo, no metadata |
| `bgm025` | `0x272c6efb.file` #66 | 117.273 s | Vorbis, 48 kHz stereo, no metadata |

- These are the **only** two streams in the whole inventory within 0.6 s of the OP length.
- They are **different tracks**: normalized envelope correlation 0.178 (best offset), so they are not two versions of one edit.
- Extracted samples: `workstream-f/audio-probe/0x272c6efb-65.ogg` and `-66.ogg` (local, not committed).

## Why it is not confirmed
No audio of the OP itself exists in the game data (the movie is silent), and neither stream carries OGG metadata. Deciding which (if either) is the opening theme requires listening to the two samples, or a config link from the opening event to a BGM id.

## Next step
Listen to the two extracted samples; if one matches the opening, record the mapping in the movie/BGM tables (the other stays a same-length unrelated track).

## Reference scan (bounded negative)

All 460 text records in the research collection were scanned for `bgm025`, `bgm026`, their event-id hashes (`4bd416ab`, `80ba51ec`) and the bank name `0x272c6efb`. Every hit is the audio bank's own name/hash/stream record (`bgm-detail.json`, `bgm-streams.json`, `bgm-mv-hash.json`, `cs07-names-*`, `cs09-big-state-names`, `sound-streams.csv`). **No cue, event, movie or state record references either stream**, so there is no static link from the opening to a BGM id.

Static identification is exhausted at this point: the only two duration-compatible streams cannot be told apart without listening to `audio-probe/0x272c6efb-65.ogg` and `-66.ogg`.
