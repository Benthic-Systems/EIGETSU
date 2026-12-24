# Voice-stream ASR pilot - findings

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Tooling:** faster-whisper 1.2.1 (small model, Japanese, int8) on CPU; RTX 5070 present but unused (no CUDA/cuDNN runtime installed).

## Pilot (100 of the 3,252 unknown-family streams, stratified by duration)

| Metric | Value |
|---|---|
| Classified speech | 85 |
| Music/SFX (no speech text) | 15 |
| Silence | 0 |
| Corpus match >= 0.8 (whole stream) | 36 |
| Ratio 0.5-0.8 / < 0.5 | 42 / 7 |
| Mean ASR logprob | -0.66 (5 streams below -1.0) |
| Runtime | 283.6 s -> 2.84 s/stream -> ~2.56 h for all 3,252 |

## Segment-level re-match of the long unmatched streams

- `0xd5ab1f60#16` (152.8 s, 20 segments): **10 segments match the SP00_01 monologue** (ratios 0.96, 1.0, 0.89 ...). The stream is a KNOWN scene whose event id is in no companion list - not undiscovered dialogue.
- `0xd5ab1f60#20` (66.0 s): one merged segment, ratio 0.38 - inconclusive (Whisper produced a single 66 s segment).
- `0x9261d6d6#8` (16.6 s): "[game text]" - no corpus match; a credits/thank-you voice, not story dialogue.

## What this establishes

- Unknown-family streams are mostly known dialogue whose hash is not listed; whole-stream matching understates this - per-segment matching recovers it.
- ASR output alone must never be counted as new dialogue: short clips are unreliable (42 mid-ratio), and even confident long transcripts need segment-level corpus comparison.
- Some streams are music/SFX, not speech.

## Accuracy estimate

No ground truth exists for these streams (no subtitles, no speaker labels), so ASR accuracy cannot be measured directly; the corpus match rate (36/85 whole-stream, higher per segment) is a lower bound on intelligibility. A medium model would improve it at roughly 3-5x the time.

## Recommendation for the full run

Feasible at ~2.6 h on CPU with the small model. Before expanding: enable GPU (install the CUDA runtime wheels for ctranslate2) or accept CPU; store per-segment matches rather than whole-stream ratios; keep the "no unmatched stream is new dialogue without manual listening" rule.
