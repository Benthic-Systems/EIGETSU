# Shared event and audio reference model - eigetsu-$1/1

**Date:** 2026-12-22 · **Author:** EIGETSU research
**Machine-readable form:** shared-event-audio-model.schema.json
**Intended consumers:** EIGETSU Asset Viewer and EIGETSU Dialogue Viewer (viewer-agnostic; ids and metadata only, never game payloads)

Every entry carries a confidence label from the the project scale: **verified** (directly observed and reproducible),
**strongly-supported**, **hypothesis**, **unknown**. Nothing in this model is named beyond what the bytes show.

## 1. Entity types

| Entity | Key | Fields | Evidence |
|---|---|---|---|
| Event | `eventId` string | `family`, `hash` (u32) | **Verified**: string and KT polynomial-31 hash (validated against the dialogue container and KTSR ids) |
| Dialogue line | `lineKey` | `container`, `group`, `line`, `table`, `eventId`, `text {ja,en,ko,zhHans,zhHant}` | **Verified** strings and layout (dialogue README) |
| Sound descriptor | `soundId` (u32) | `bank`, `chunkOffset`, `size`, `sampleRate`, `sampleCount`, `packageId`, `countField` | **Verified** bytes; `sampleCount` **Verified** to equal an Ogg granule; `packageId` **Verified** field, semantics **Unknown** |
| Audio stream | `bank#index` | `bank`, `index`, `chunkOffset`, `eventIdHash`, `oggSize`, `granule`, `seconds`, `codec`, `channels`, `sampleRate` | **Verified**: event id at stream-chunk +0x08, Ogg Vorbis headers, decoded samples |
| BGM track | `bgmNNN` | `id`, `title|null`, `stream` | id and stream **Verified**; `title` from the 19712 list is **Hypothesis** (index alignment unproven) |
| Movie | 8-hex id | `id`, `mvName|null`, `file`, `container`, `duration`, `resolution`, `tableValue` | id, file, container, duration **Verified**; `mvName` **Verified** hash for 54 files, **Unknown** for 397; `tableValue` **Unknown** |
| Mixer bus | name | `name`, `storedId` | **Verified** names and ids in the one `.sgcbin` |
| Character slot | index 0-601 | `index`, `characterKeyHash`, `modelNameHash`, `settingObjectHash`, `name|null` | **Verified** counts; `name` is **Unknown** (the name array is blank) |
| Text object | KTID | `ktid`, `text` | **Verified** UTF-16 text (UI strings incl. character names) |

## 2. Relation types

| Relation | From -> To | Test that establishes it | Best confidence |
|---|---|---|---|
| `hashed-as` | Event -> u32 | KT polynomial-31 hash equality | **verified** |
| `descriptor-of` | SoundDescriptor -> Event | descriptor id equals event hash | **verified** |
| `stream-of` | AudioStream -> Event | event hash at stream-chunk +0x08 | **verified** |
| `voice-of` | AudioStream -> DialogueLine | event id equals the line's companion ID (direct), and/or descriptor sample count equals stream granule | **verified** (direct id); **strongly-supported** (sample count alone) |
| `bgm-of` | AudioStream -> BgmTrack | event hash equals `ktHash("bgmNNN")` | **verified** for the id; title link **hypothesis** |
| `movie-named-by` | Movie -> MV name | `ktHash(two-part MV name)` equals movie id | **verified** for the 54 named files; **unknown** for the rest |
| `movie-table-entry` | Movie -> u32 field | 8-byte records in the ARCH payload | record **verified**; field meaning **unknown** |
| `candidate-scene-alignment` | Movie MVxx_yy -> TEVxx_yy | identical numbering shape only | **hypothesis** (no direct reference) |
| `speaker-of` | DialogueLine -> CharacterSlot | none validated | **unknown** |

Rule: an association is admitted at `verified` only with a hash match, an identical identifier, or a direct
record reference. Co-occurrence, proximity or matching counts are at most `hypothesis`.

**Ambiguity caution for `voice-of`:** when a sound descriptor's sample count matches several streams
(1,499 of 22,858 descriptors: 720 two-to-two, 16 three-to-three, 11 one-to-two), every candidate has
the same duration. A consumer must not silently choose one candidate; it must keep them all or mark the
association `unknown`. Only a direct event-ID reference in the stream header resolves the choice.

## 3. Timeline model

A timeline entry is `{movieId, track, tStart, tEnd, source, confidence}`. Only two kinds of timing are
currently verifiable:

1. **Embedded movie streams** - start 0, end = stream duration from the container header (MV00_03: video and
   audio both 75.383 s).
2. **Individual voice/BGM streams** - duration = last granule / sample rate; their placement inside a cutscene
   is **Unknown** because no event script or timing table has been decoded.

There is no verified ordering between a movie, a BGM track, a voice line and a camera motion. The model
therefore stores a candidate dialogue list separately from the verified timeline and never merges the two.

## 4. Integration points

**Dialogue Viewer**
- Show a per-line voice badge from `voice-of` (`verified` when the id is direct, `strongly-supported` when only the
  sample count links). Never show a speaker unless a future relation reaches `verified`.
- BGM: no per-line BGM relation exists; do not display one.
- The viewer's existing chapter/scene navigation (Workstream C schema) and this model share `lineKey`.

**EIGETSU Asset Viewer**
- KTSR bank inspector: add each stream's event id/family (verified), and the bgm name for `bgmNNN` streams.
- Movie inspector: show the MV scene name where verified (54 files) and the movie-table value as Unknown.
- Mixer: list the bus names from the .sgcbin.
- No timeline claims; the PoC timeline is a separate local document.

**Both**
- Load the same JSON, validate `schema`, and discard unknown relation kinds. The model contains no game
  payloads - only ids, counts and labels - so it can travel with either viewer's local-data.
