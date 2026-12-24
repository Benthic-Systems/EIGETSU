# Workstream P1 - Narrative structure: decoding `0x590f6c1f.file` and what STRTG references mean

**Date:** 2026-12-22
**Assignment:** bounded research assignment (read-only).
**Research root:** `<RESEARCH_ROOT>\workstream-p1-narrative\` (git-ignored; everything here was written into it, nothing committed)

Evidence labels (same definitions as the other workstream reports):
**Verified** = reproduced directly from bytes/fields by the scripts in this folder.
**Strongly supported** = several consistent observations, interpretation not proven.
**Hypothesis** = plausible reading, not confirmed.
**Unknown** = no evidence - recorded, not guessed.

Every number in this report comes from a script in this folder, run on the installed game files.
No game or repository file was modified; no game process or instrumentation was used.

---

## 0. Findings at a glance

| # | Finding | Evidence |
|---|---|---|
| 1 | `0x590f6c1f.file` is a KTSR Ogg Vorbis sound bank: a 136-byte IDRK/TSRS/KTSR header followed by **822 stream chunks**, and the stream walk covers **100% of the 47,399,368 bytes** (no leftovers, no gaps) | **Verified** (P1-02: walk ends exactly at EOF) |
| 2 | Each stream chunk has a fixed **0x40-byte header** (type `0x09D4F415`, chunk size, event-ID hash, `0x20`, Ogg size, `KOVS`, block size, constant tail) followed by a variable-length Ogg payload and zero padding to a 16-byte boundary | **Verified** (P1-03) |
| 3 | The STRTG hash sits at **+0x08** of the stream chunk header - it is the stream's event ID, one stream per ID | **Verified** (822/822 streams, 822 distinct STRTG IDs) |
| 4 | **822 of the 823 STRTG IDs** land in framed records. The exception, `STRTG00608`, is the only STRTG ID whose dialogue row is empty in all five languages, and it has no sound stream anywhere (workstream D: STRTG 822/823 hash to sound ids) | **Verified**; the explanation is **Strongly supported** |
| 5 | STRTG records **do not reference each other**: no field is another STRTG hash, no field is a record index, all 822 STRTG hash occurrences are in their own record's event-ID field, and the bank is sorted strictly by ID | **Verified negatives** (P1-05) |
| 6 | Therefore there is **no graph** to analyse: no edges exist, so indegree/outdegree, cycles, components and DAG/tree/list questions are vacuous | **Verified absence** |
| 7 | `0xc955745d.file` is the same kind of bank for SCV: 4,267 stream chunks, all SCV, covering all 231,825,032 bytes. It is a key->media map (SCV id -> Ogg stream), not an id->metadata lookup table | **Verified** (P1-06) |
| 8 | Neither file references the other: STRTG occurs 0 times as an event ID in `0xc955745d` and SCV 0 times as an event ID in `0x590f6c1f`; the 9+9 payload occurrences are at chance level | **Verified** (P1-06, P1-10) |
| 9 | The constant `0x15f4d409` that workstream C could not explain is the stream chunk **type** `0x09D4F415` read as a little-endian u32 - not a name hash | **Verified** (byte equality; type already documented in workstream F) |
| 10 | STRTG IDs are the event IDs of voiced dialogue lines: their stream durations correlate with text length at r = 0.887 (shuffled 0.066), and the text spans story/tutorial conversation | **Verified** r; "voiced dialogue family" **Strongly supported**; prefix meaning **Unknown** |

---

## 1. Record structure of `0x590f6c1f.file`

Script: `P1-01-strtg-positions.cjs` -> `P1-01-positions.json`; `P1-02-framing.cjs` -> `P1-02-framing.json`; `P1-03-fields.cjs` -> `P1-03-fields.json`; `P1-04-oggprobe.cjs` -> `P1-04-crc.json`.

### 1.1 Container header (Verified)

```
0x00 "IDRK0000"
0x08 u64 span   = 47,399,368  (= file size)
0x10 u64 packed = 47,399,312  (= payload size; = span - 0x38)
0x18 u64        = 47,399,312  (same value)
0x20 u32 0
0x24 u32 0x590f6c1f          (= the file name / resource id)
0x28 u32 0x0d34474d
0x2c u32 0
0x30 u32 0xdfb8d73b
0x34 u32 0
0x38 "TSRS"
0x3c u32 0
0x40 u64 = 47,399,312        (= file size - 0x38; TSRS spans 0x38..EOF)
0x48 "KTSR"
0x4c u32 0xfcdd9402
0x50 u32 0x05f00001
0x54 u32 0x003331db          (= the Vorbis serial number used by every stream, verified)
0x58 u32 0
0x5c u32 0
0x60 u32 0x02d34180          (= 47,399,296 = file size - 0x48, i.e. the span from the KTSR magic to EOF)
0x64 u32 0x02d34180          (same value)
0x68..0x87 zeros
0x88       first stream chunk
```

There is **no stream count field** anywhere in this header (Verified negative: every KTSR header word was
listed; the only values are the ones above). Streams can only be enumerated by walking the size field.
The meanings of `0x0d34474d`, `0xdfb8d73b`, `0xfcdd9402`, `0x05f00001` are **Unknown**; the serial
number is the one field we can name because it equals the Ogg page serial (Verified).

### 1.2 Stream chunk layout (Verified on all 822)

```
+0x00 u32 type      = 0x09D4F415  (bytes 09 d4 f4 15; as LE u32 = 0x15f4d409)
+0x04 u32 size      = whole chunk, multiple of 16, = 0x40 + blockSize + padding
+0x08 u32 event ID  = KT polynomial-31 hash of the STRTG string   <-- the STRTG hash
+0x0c u32 0x20
+0x10 u32 oggSize   = blockSize + 0x20
+0x14 u32 0
+0x18 u32 0
+0x1c u32 0
+0x20 "KOVS"
+0x24 u32 blockSize = length of the Ogg data
+0x28 u32 0
+0x2c u32 4
+0x30 u32 1
+0x34 u32 0
+0x38 u32 0
+0x3c u32 0
+0x40 Ogg Vorbis data (blockSize bytes, first 0x100 XOR-obfuscated with key i & 0xff)
       zero padding to the next 16-byte boundary
```

- **Verified:** `size` is exactly the distance to the next stream chunk (or to EOF for the last one);
  the walk from 0x88 reaches 47,399,368 exactly. The padding rule
  `size = 0x40 + blockSize + ((16 - ((0x40 + blockSize) % 16)) % 16)` holds for 822/822 streams, every
  padding byte is zero, and every stream starts at offset 8 mod 16.
- **Verified:** the fields `+0x0c` (0x20), `+0x14..+0x1c` (0) and `+0x28..+0x3c` ({0,4,1,0,0,0})
  are identical in all 822 chunks. Their meaning is **Unknown**; they are constants, not per-record data.
- **Verified:** record (chunk) sizes: min 8,016, max 130,288, mean 57,663.3 bytes.
  Ogg payload sizes: min 7,943, max 130,217, mean 57,591.6 bytes.

### 1.3 The Ogg payload (Verified)

- 822 streams, **12,464 Ogg pages** in total (3 to 32 pages per stream). Every stream's pages parse
  exactly to its `blockSize` (822/822, no leftover, no overrun).
- The XOR de-obfuscation of the first 0x100 bytes (key `i & 0xff` relative to the page start) is confirmed
  not only by the `OggS` magic but by the **Ogg CRC32**: the first page's stored CRC matches the
  computed CRC in **822/822** streams (`P1-04-crc.json`).
- The first page (the Vorbis identification header) is byte-identical in all 822 streams
  (Verified): mono, 48,000 Hz, nominal bitrate 110 kbps, blocksizes 256/2048, framing 1.
  All 822 streams share one Vorbis serial number, 0x003331db (also stored in the KTSR header).
- The Vorbis comment packet is identical everywhere: vendor `Xiph.Org libVorbis I 20140122 (Turpakäräjiin)`,
  one comment `ENCODER=AudioFileConv`. No ID, name or reference of any kind is stored in the comments
  (Verified; consistent with workstream D's global count over all 23,157 streams).
- Total audio: 191,384,817 samples = 3,987.18 s (~66.5 min) at 48 kHz.

This is one of the 52 KTSR banks counted in workstream F (23,157 streams install-wide); its 822
streams are part of that census.

### 1.4 The STRTG oracle

- **Verified:** the STRTG ID list holds 823 strings, `STRTG00000`..`STRTG00822`, contiguous, no duplicates, one shape
  (`STRTG` + 5 digits). 822 of them are the event IDs of the 822 streams here.
- **Verified:** `STRTG00608` is absent. Its dialogue row (row 702 of group 22241-22245) is empty in
  **all five languages**, and it is the only STRTG ID with an empty Japanese text. Workstream D
  independently found STRTG 822/823 hash to sound ids. So the one oracle miss is a placeholder line
  with no text and no audio anywhere - not a framing failure.
- The 915-row STRTG dialogue list is 823 IDs + 92 rows with ID `0`; all 92 zero-ID rows carry text
  (**Verified**). What those text-bearing zero rows mean is **Unknown** (continuation lines or unkeyed
  lines are Hypotheses).

### 1.5 What this does and does not establish

- **Establishes:** the file is fully accounted for by a header + 822 variable-length Ogg stream records;
  the STRTG hash is the event-ID field at +0x08; there is no count field and no fixed-size entry table.
- **Does not establish:** what the STRTG prefix means, what the constant fields encode, or why the
  streams share one serial number.

---

## 2. Do STRTG records reference each other?

Script: `P1-05-references.cjs` -> `P1-05-references.json`.

### 2.1 Tests tried (all Verified negatives)

| Test | Result |
|---|---|
| Every occurrence of every STRTG hash in the file: is it in a record's event-ID field (+0x08 after the type word)? | **822 of 822 are** event IDs (822 magic words = 822 streams); **0** occur anywhere else |
| Does any header field (`size, oggSize, blockSize, +0x28..+0x3c`) equal another STRTG hash? | **0** |
| Is any header field index-shaped (value < 822) that could be a record index? | Only the constants 0, 4 and 1 at +0x28/+0x2c/+0x30 - identical in every record, so they cannot index anything |
| Is the stream order a traversal? | No: the stream IDs are strictly ascending (STRTG00000...STRTG00822, **0 descents**; Spearman vs numeric ranks 0.9999987 - the tiny deficit is only the missing ID). A traversal of a graph would not be sorted. |
| Ogg comments as reference carriers? | One key, `ENCODER=AudioFileConv`, in all 822 streams - no IDs |
| Ogg page sequence numbers / serial: record references? | Sequence numbers are 0..pages-1 inside each stream and the serial is shared by all streams - internal Ogg bookkeeping, not record references |
| Cross-file: does `0xc955745d.file` contain STRTG event IDs, or vice versa? | STRTG in B: 0 as event IDs, 9 in payload (expected 11.1 by chance, z = -0.6); SCV in A: 0 as event IDs, 9 in payload (expected 17.7, z = -2.1) |

### 2.2 Graph verdict: no

**Verified:** no field of a STRTG record refers to another STRTG record. With no edges, an
indegree/outdegree analysis, cycle search, connected-component count or DAG/tree/list classification
has nothing to operate on; that is the result, not a skipped step.

### 2.3 What this does and does not establish

- **Establishes:** STRTG records are independent media entries keyed by unique IDs; the file encodes
  no relationships between them.
- **Does not establish:** that STRTG IDs have no relations *elsewhere* in the game. The dialogue
  container pairs them with text rows; no other resource references them as event IDs (workstream C
  scanned the whole install: zero identifier strings outside the text container).

---

## 3. What STRTG is - graph, narrative flow or game system?

### 3.1 Evidence

- **Verified:** STRTG IDs are per-line event IDs of a 915-row dialogue group (22241-22245; hash word 1,
  pointer word 0 - workstream D), each of the 822 present ones mapping to exactly one mono 48 kHz
  Vorbis stream in this bank.
- **Verified:** duration vs Japanese text length over the 822 pairs: r = **0.887** (shuffled control
  0.066). Workstream D measured 0.883 for the same group. This is the signature of voiced text lines.
- **Verified:** the content is conversational story/tutorial dialogue, e.g. row 0-7: an old man explaining
  the map of Yoshiwara to Iori ("By the way, how many days' travel is Yoshiwara from Edo?", "Here, take
  a look at this map"), later battle lines ("Well done! That's every last foe!"), character scenes
  (Aria, Shousetsu) and a shop mention at row 872. Character names appear in the text.
  What the lines *are for* is read from their text - that part is **Hypothesis**.
- **Verified:** `STRTG00608` is the only ID without text or audio - a placeholder.

### 3.2 Alternatives, and what the evidence does to them

| Reading | Status | Basis |
|---|---|---|
| **Graph / reference network between STRTG entries** | **Excluded** (for this file) | 0 fields form edges (Section 2) |
| **Narrative-flow / flowchart table** | **Excluded** for this file | The file holds only Ogg audio streams and is sorted by ID; there is no node/edge/order table. The content is narrative, but no flow structure exists here to decode |
| **Save/flowchart table** | **Excluded** | Records are Vorbis audio, not table entries; no count, no fixed-size entries |
| **Sound cue routing** | **Partially supported, narrowed** | It *is* an audio bank: 822 IDs -> 822 streams. But it holds no cue/command layer, only streams; the cue layer lives in the `.srsa` graphs (workstream F: 28,884 cue records, semantics Unknown) |
| **UI/strategy layer** | **Not supported for the file; open for the prefix** | Nothing here is UI or strategy data. Whether the STRTG *namespace* belongs to some strategy-like game mode cannot be decided from this evidence |
| **Voice/event-ID family for dialogue lines** | **Strongly supported** | 822/823 ids own streams, text-duration correlation, story dialogue content |

### 3.3 Most likely reading

**STRTG is a per-line voice/event ID family for dialogue lines** (Strongly supported), and
`0x590f6c1f.file` is its dedicated audio bank (Verified). The prefix itself is **Unknown**: 
"strategy" is a guess from the letters only, and nothing in the data - structure or content - shows a
strategy, flowchart or progression system. The lines read like ordinary story/tutorial dialogue.

### 3.4 What this does and does not establish

- **Establishes:** STRTG records are audio streams of dialogue lines; there is no inter-record structure.
- **Does not establish:** what STRTG abbreviates, which game subsystem emits these lines, or where they
  appear in the game. Speaker identity remains Unknown (workstream D).

---

## 4. `0xc955745d.file` (directly relevant part of the assignment)

Script: `P1-06-c955745d.cjs` -> `P1-06-c955745d.json`; `P1-09-edgechecks.cjs`; `P1-10-chance.cjs`.

- **Verified:** 231,825,032 bytes; IDRK id `0xc955745d` (= file name); span = file size; the same
  IDRK/TSRS/KTSR header; **4,267 stream chunks**, all with SCV event IDs, 4,267 distinct IDs;
  walk covers 100% of the file; same padding and oggSize rules; same constant sub-header {0,4,1}.
- **Lookup table?** No - it is the SCV audio bank. The A03b-style "records" are stream chunk headers:
  SCV id -> one Ogg stream (plus its sizes). There is no second payload field mapping an ID to
  metadata: the fields after the ID are `0x20`, `oggSize`, zeros, `KOVS`, `blockSize`, constants.
  SCV hash occurrences: 4,267 as event IDs, 73 in payload (expected 86.4 by chance, z = -1.4).
- **Do X/Y relate to the STRTG file's fields?** Yes - they are the same two fields with the same
  meanings: X = chunk `size` (distance to the next record, multiple of 16), Y = `oggSize` (= blockSize + 0x20).
  Both rules hold in both files (**Verified**).
- **Does either file reference the other?** No. Neither contains the other's IDs as event IDs;
  payload occurrences are at chance level (Verified, table in 2.1).
- **Verified gap:** 4,267 SCV streams here vs 6,266 distinct SCV strings that hash to sound ids
  (workstream D). Where the remaining SCV audio lives is **Unknown** (outside this assignment).

### What this does and does not establish

- **Establishes:** both hash-heavy resources found by workstream C are ordinary sound banks whose
  records are stream headers; the "mysterious record" shape `0, 0, 0x15f4d409, X, <hash>, 0x20, Y, 0, 0` is
  the stream chunk header with X = size and Y = Ogg size.
- **Does not establish:** any semantic relation between SCV and STRTG beyond both being voiced ID
  families.

---

## 5. Negative results and corrections preserved

1. **Ogg start offset.** My first probe assumed the Ogg page starts at KOVS+0x08 (stream +0x28). That
   failed (the bytes there are `0,4,1,0,0,0,...`). The page starts at **stream +0x40** (= KOVS + 0x20),
   confirmed by the OggS magic and the Ogg CRC32 in 822/822 streams (`P1-04-oggprobe.cjs`).
2. **`0x15f4d409` is not a name hash** (workstream C tested ~110 candidate names). It is the stream chunk
   type `0x09D4F415` read as a little-endian u32 - the same type workstream F documented at
   stream +0x00. Workstream C's open "Unknown" is thereby closed (**Verified**).
3. **The graph hypothesis failed:** no field of a STRTG record references another (Section 2).
4. **The "record table with metadata" reading failed:** both files are media banks; the only per-record
   payload is compressed audio (Sections 1 and 4).
5. **`STRTG00608` does not land in a framed record.** It is the only STRTG ID with an empty
   five-language text row, and it has no stream anywhere. The oracle is satisfied 822/823 with this
   documented exception (**Strongly supported** explanation).

---

## 6. Open unknowns

1. What the STRTG prefix abbreviates and which subsystem plays these lines.
2. Meaning of the constant stream-header fields (+0x28..+0x3c = {0,4,1,0,0,0}), the +0x0c = 0x20 field,
   and the KTSR header words 0xfcdd9402 / 0x05f00001.
3. Meaning of the 92 text-bearing zero-ID rows in the STRTG group.
4. Why `0xc955745d.file` holds 4,267 of the 6,266 SCV sound ids.
5. Speaker identity and per-line voice identity (workstream D's open question).

---

## 7. Deliverables and reproduction

Files in this folder:

- `FINDINGS.md` (this report), `commands.md` (exact commands)
- Scripts: `P1-01-strtg-positions.cjs`, `P1-02-framing.cjs`, `P1-03-fields.cjs`, `P1-04-oggprobe.cjs`,
  `P1-05-references.cjs`, `P1-06-c955745d.cjs`, `P1-07-strtg-profile.cjs`, `P1-08-extras.cjs`, `P1-09-edgechecks.cjs`,
  `P1-10-chance.cjs`
- JSON outputs: `P1-01-positions.json`, `P1-02-framing.json`, `P1-03-fields.json`, `P1-04-crc.json`, `P1-05-references.json`,
  `P1-06-c955745d.json`, `P1-07-strtg-profile.json`, `P1-08-extras.json`, `P1-09-edgechecks.json`, `P1-10-chance.json`

Run all scripts from this folder with `node <script>` (see `commands.md`). The only inputs are the installed
game files under `<GAME_INSTALL>` and the dialogue container,
loaded through `../workstream-c/lib.cjs`.
