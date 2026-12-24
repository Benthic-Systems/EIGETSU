# Workstream D - voice playback feasibility

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Question:** can the existing EIGETSU audio research support original voice playback in the browser?

## Verdict

| Resource family | Verdict | Evidence |
|---|---|---|
| `.file` KTSR Ogg streams (voice/BGM/SE) | **Feasible - yes** | Structure **Verified**, decoded **Verified** |
| `.srsa` KTSR node banks (ADPCM-like samples) | **Not feasible yet** | Codec parameters **Unknown** |
| `.kts` files | **Not audio** | GSTK texture-slot tables |

## 1. What the streams are

Each `.file` bank is an IDRK record whose payload is a TSRS wrapper around a KTSR bank. Inside, a chain
of KOVS blocks holds one Ogg stream each. The first 0x100 bytes of every stream are XORed with their byte
offset (the obfuscation vgmstream reverses); after that the stream is plain Ogg.

Measured on the installed corpus (08_sound_inventory.cjs):

- 52 KTSR banks, 23,157 streams, 493,744 Ogg pages, 9,666,063 packets, 1,993,120,788 stream bytes.
- All 23,157 have a BOS page, an EOS page and a sequential page numbering (0 bad sequence).
- 22,905 have the Vorbis identification, comment and setup headers after de-obfuscation.
- All 23,157 have parseable comment headers (vendor `Xiph.Org libVorbis I 20140122`,
  `ENCODER=AudioFileConv` - no stream names).
- 48 kHz in all streams; channels: mono 22,733, 6-ch 252, stereo 107, 4-ch 65.
- Total duration from granules: 116,987.8 s (~32.5 h); 22,850 streams are shorter than 15 s.

## 2. Independent decode

Five reconstructed streams were decoded with FFmpeg through PyAV (22_extract_ogg.cjs + 22_decode.py,
23_decode_multi.cjs + 23_decode_multi.py):

| Bank#stream | Channels | Rate | Samples decoded | Granule | Seconds | Peak/RMS |
|---|---:|---:|---:|---:|---:|---|
| 0xe43e617e.file#0 (TEV00_00_000) | 1 | 48000 | 244,793 | 244,793 | 5.100 | 0.64 / 0.092 |
| 0x0c6f9cf8.file#11 | 1 | 48000 | 47,830 | 47,830 | 0.996 | 0.55 / 0.106 |
| 0x4f460572.file#25 | 4 | 48000 | 261,120 | 261,120 | 5.440 | 0.50 / 0.057 |
| 0x1bc2ab68.file#0 | 6 | 48000 | 435,968 | 435,968 | 9.083 | 0.84 / 0.057 |
| 0x272c6efb.file#0 | 2 | 48000 | 14,538,341 | 14,538,341 | 302.882 | 0.93 / 0.190 |

Decoded sample counts equal the inventory granules exactly in 5/5 cases. This is a strong verification:
the Ogg pages are complete, the headers are valid, and the payload decodes to real PCM.

## 3. Browser path

- The EIGETSU viewer source already contains `buildOggStream(bank, index)` (ktsr.js, GPL-3.0-only,
  inspected not copied): it de-obfuscates the first 0x100 bytes and returns a playable
  `audio/ogg` Blob after checking BOS, identification/comment/setup headers, page sequence, EOS and CRCs.
- A browser can then play the Blob with `<audio>` or decode it with
  `AudioContext.decodeAudioData`.
- Codec support: Ogg Vorbis is supported in Chrome, Edge and Firefox; Safari does not support Ogg
  Vorbis natively. That is a deployment caveat, not a format problem.
- What does not exist yet: the Fate/Samurai Remnant dialogue viewer does not play audio. Wiring voice
  playback into it is an implementation task outside this read-only assignment; EIGETSU's file is
  GPL-3.0, so reuse versus independent implementation is a licensing decision for the project owner.

## 4. Why .srsa is not playable yet

The 221 `.srsa` node banks hold 32,402 sound chunks; 8,824 are larger than 4 KiB and carry
4-bit ADPCM-like sample data (symmetric, 0-centred nibble histogram; exact codec, step table,
predictor and channel layout **Unknown**). The 112-byte descriptors are metadata; they do not contain
the samples. Without the codec parameters the samples cannot be decoded, and the descriptor layer only
becomes audible through the linked `.file` Ogg streams.

## 5. Residual risks and limits

- 252 streams lack a complete identification/setup header set; their playability is **Unknown**
  (not tested individually).
- Multiplicity: 1,499 of 22,858 descriptors share their sample count with 2-3 streams, so the exact
  stream for those lines is ambiguous (all candidates have the same duration).
- The link from a line to a descriptor relies on the KT hash convention; it is verified for the hash
  equality but the direction "this stream is that line's voice" is Strongly supported, not proven by
  listening or transcription (no speech recognizer was available).
- Browser codec support varies; no browser test was run in this assignment.
