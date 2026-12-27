# Workstream CUE-STATE - the KTSR cue/config layer and state containers

**Date:** 2026-12-22
**Assignment:** bounded research assignment (read-only).
**Author:** EIGETSU research
**Research root:** `<RESEARCH_ROOT>\workstream-cue-state\` (git-ignored - nothing committed or published)
**Inputs:** the verified extraction `<EXTRACTION_ROOT>\b6e28c40` (221 `.srsa`, read-only), and the existing workstream F/D/P1/P2 deliverables listed in commands.md. No game process, no instrumentation, no game or repo file modified.

Evidence labels: **Verified** = reproduced directly from the bytes by a script in this folder.
**Strongly supported** = several consistent observations, interpretation not proven.
**Hypothesis** = plausible reading, not confirmed. **Unknown** = no reliable identification - recorded, not guessed.

---

## 0. Findings at a glance

| # | Finding | Evidence |
|---|---|---|
| 1 | A cue chunk (`BD888C36`) is a **config node**: 0x30-byte header, then an obfuscated name, then a table holding exactly **one** child node offset, then the child node tree. The record sizes are 51 distinct values, 224-1,808 bytes, **all multiples of 16**. | **Verified** (CS20, CS14) |
| 2 | The `+0x08` id of every named cue is **ktHash(name)** - 27,916/27,916 named records (and 29,663/29,663 named sound chunks). | **Verified** (CS07) |
| 3 | The name is XOR-obfuscated with the C `rand()` stream seeded by the bank's KTSR audio id (documented scheme; independently reproduced here). Names are event ids of every sound family: TEV 10,791, SCV 6,266, AV 4,235, PV 2,802, STRTG 822, BT 724, SIV* 684, MV 223, ADV 195, bgm 98, ... | **Verified** decryption; family counts **Verified** |
| 4 | The cue layer is a **1:1 lookup onto sound chunks plus a per-event parameter set**: 26,924 named cues resolve to exactly one same-bank sound (name equal or prefix), 946 to 2-24 sounds, 46 to none; 1,481 cue ids match no sound id in the 221 banks (626 unnamed, 855 named; 809 of the named resolve to a same-bank sound by name prefix - only 46 named cues have no name match at all). | **Verified** counts (CS16, CS12) |
| 5 | There is **no cue -> cue graph**: no cue -> cue graph was found for aligned u32 equality; 67 occurrences of *other* cue ids exist, all involving values that are also sound ids (15 of the 30 stored examples sit in named cue records). Non-u32 edges (strings, computed indices, undecoded node fields) are not excluded | **Strongly supported** interpretation (aligned u32 equality **Verified**; CS05, CS12) |
| 6 | The 5 state containers (`A9D23BF1`) are **named BGM parameter tables**: entry names are BGM tracks/DLC collections (bgm, bgm001..bgm096, bgm_dlc1..3), and each entry stores that track's stream duration as an f32 - **91/91 entries with a known stream match within 1e-2** (e.g. 107.475 s, 144.24 s, 302.882 s). | **Verified** (CS15, CS14) |
| 7 | State containers carry **no mixer bus ids**: 0 of the 9 verified bus-name hashes (Bus_Ducking_BGM, Bus_Master, ...) occur in any state word. | **Verified negative** (CS17) |
| 8 | No cue or state word equals a **movie id** (0 vs 0.004 expected), a **character-DB hash** (0 vs 0.01 expected), a **character-name-table hash** (0 vs 0.001) or a **verified mixer bus id**. | **Verified negatives** (CS11, CS17) |
| 9 | The cue/state layer encodes **audio configuration, not narrative order**: bank order follows name order, the state lists tracks in descending track number, and nothing in the layer references a scene, chapter or dialogue line sequence. | **Strongly supported** (CS18, CS15) |

---

## 1. Framing - what a cue chunk is (Verified)

Scripts: CS01 (inventory), CS20 (header census), CS14 (child table).

Container: each `.srsa` is `ASRS` wrapper + `KTSR` header + chunks from KTSR+0x40. Chunk = `{u32 BE type, u32 LE size}`, size includes the 8-byte header.
The walk covers **100% of every bank's bytes** (trailing 0 in 221/221 banks, CS01).

| Chunk type | Count | Location |
|---|---:|---|
| `C5CCCB70` sound | 32,402 | all 221 banks |
| `BD888C36` cue/config | **28,884** (28,692 distinct ids) | all 221 banks |
| `836FBECA` sfx variation | 95 | one bank (`00003eac2d60_8117e7ea.srsa`) |
| `A9D23BF1` state | **5** | 5 banks |

Cue sizes: **51 distinct sizes, min 224, max 1,808, all multiples of 16** (CS20).
Distribution: 224 x11,696; 240 x11,215; 288 x3,577; 432 x727; 272 x379; 256 x285; 320 x216; 352 x105; 512 x77; 464 x76; 656 x73; 816 x53; ... (CS01).

### 1.1 Cue record layout

```
+0x00 u32 type   = 0x368C88BD read LE (bytes BD 88 8C 36)
+0x04 u32 size   = whole record, multiple of 16
+0x08 u32 id     = ktHash(name)                       Verified
+0x0c u32 flags  = bit field (0x200 = name obfuscated, per public doc and consistent with decrypt success)
+0x10 u32        = 0 (28,665), 0x64 (207), 0x1e (12)
+0x14 u32        = 0xffffffff (27,524) or small ints 1..16
+0x18 u32        = 0 in all 28,884
+0x1c u32/f32    = 0xffffffff (23,450) or f32 0.05 (3,317), 0.04 (1,467), 0.02 (620), ~0.06 (26), 0.2 (4)
+0x20 u32 count  = 1 in all 28,884
+0x24 u32 table  = offset of the child-offset table
+0x28 u32 nameOff= offset of the name (0x30 when named)
+0x2c u32        = 0 in all 28,884
+0x30 ... name bytes, obfuscated, NUL-terminated, then padding to +0x24 table
+table: 1 x u32 child offset (always 1 entry)
+child: a typed node tree to the end of the record
```

Field censuses are from CS14 (f10/f14/f18/f1c), CS20 (flags, +0x2c, table), CS07 (names), CS19 (padding, name lengths), CS21 (unnamed records). The name offset is 0x30 in every named record, followed by 0-3 pad bytes before the table (CS19); exactly 968 records have +0x28 = 0 and table=0x30 - no name region at all (CS21) - so the 968 unnamed records are exactly those with no name (**Verified** by direct field census). Config name lengths (CS19): 9 x6,864; 8 x6,266; 12 x4,759; 14 x4,549; 13 x1,881; 10 x1,613; 6 x995; 11 x967; 16 x214; 4 x104; 21 x69; 26 x54.

The child node types (one child per cue): `0x51d25082` 23,118; `0x29feb963` 5,342; `0x562fc4b9` 390; `0xedba4ca1` 11; `0x53cfdf9a` 7; `0x4820efc4` 6; `0x03260199` 5; `0x0bdc8302` 2; `0x61d24597` 2; `0xb27c2398` 1 (**Verified**, CS14).

### 1.2 The child node tree - what is established

The child node is itself a typed node with an internal table pointing to further nodes: e.g. in a 224-byte record the child at +0x40 starts `{0x51d25082, 0x5c, ...}` and contains a nested `{count=1, table=0x58}` pair; a 432-byte record contains four 0x28-byte units of type `0x832d8e30` each holding `{... , 0x6fa00bac, ...}` (CS13 dump). Records of different sizes share long identical sub-sequences (CS04 templates), which is what a recursive tree of default-initialised nodes looks like.

**Strongly supported:** the record is a recursive tree of `{u32 type, ...fields..., u32 count, u32 tableOffset}` nodes, and the table offsets are relative to the record start (they always land inside the record).
**Unknown:** the exact size semantics of a node (whether the size word counts the 8-byte header or not is inconsistent between node types: `0x51d25082` with 0x5c ends 4 bytes before the next node, `0x6282ca29` with 0x40 ends exactly at record end in the 224 template). A byte-exact 100% tiling of a whole record by the recursive rule was **not** achieved, so the per-node schema is not decoded.

---

## 2. Names (Verified)

Scheme (publicly documented in NupExplorer `nupx/ktsr.py` and vgmstream `ktsr.c`; independently reproduced here): name bytes are XOR-ed with the C `rand()` sequence `seed = seed*0x343FD + 0x269EC3; byte ^= (seed>>16)&0xff`, seeded with the KTSR header `audio id` at KTSR+0x0c; the terminating NUL is obfuscated too.

- Sound chunks: 29,663 named, all decrypt to readable names.
- Cue chunks: 27,916 named.
- The names are the event/dialogue ids: `TEV00_00_000`, `SCV...`, `STRTG...`, `ADV...`, `MV00_00`, `bgm092`, `Stage_DLC1_000_elevator_up_loop`, `ADL018_001`, `System_...`, `Event_DLC3_...`.
- **ktHash(name) equals the stored +0x08 id for 100% of named records** in both chunk kinds (29,663/29,663 sounds, 27,916/27,916 cues). This also anchors the hash function: KT polynomial-31 over UTF-8 (signed bytes), the same function used for the dialogue ids.

Cue name families (CS07): TEV 10,791; SCV 6,266; AV 4,235; PV 2,802; unnamed 968; STRTG 822; BT 724; SIV 338; SIVE 248; MV 223; System 215; SIVA 208; ADV 195; Event 148; bgm 98; Stage 95; ADL 84; NR 82; StageObj 58; CV 50; SIVSM 49; SIVVC 48; SIVCN 42; ActHit 32; SP 30; GV 19; CH 7; SIVM 7.

---

## 3. State containers (A9D23BF1)

Five records: 144, 240, 304, 304 and 366,608 bytes (CS01). Names are BGM entries.

| Bank | Size | Entry names |
|---|---:|---|
| `000000441e20_12a6633f.srsa` | 240 | bgm_dlc3, bgm095, bgm096 |
| `000000563540_e9567ebe.srsa` | 144 | bgm_dlc2, bgm094 |
| `0000002b1220_c0069a3d.srsa` | 304 | bgm_dlc1, bgm092, bgm093 |
| `000000000010_c0069a3d.srsa` | 304 | bgm_dlc1, bgm092, bgm093 |
| `00003dee64c0_3a160928.srsa` | 366,608 | bgm, bgm091 ... bgm001 (92 names) |

- `+0x08` id = ktHash(first entry name) (e.g. 0x8e610acd = ktHash("bgm_dlc1")); `+0x10` = ktHash of another entry name (bgm092/bgm094/bgm095/bgm001) (**Verified**, CS16).
- **Duration parameter:** each track entry contains the BGM stream duration as an f32. In the big state every one of the 91 track entries with a known stream (bgm001..bgm091) contains `granule/48000` (91/91, tolerance 1e-2); in the small states bgm092/093/094/095/096 match their streams (5/5 in one duplicate, 2 mismatching values in the duplicated `000000000010_c0069a3d` copy) (**Verified** equality; the mismatch is recorded, not explained).
- Entries are 4,024 bytes apart in the big state; each holds the constant 0xbb80 at entry+0x14 (consistent with 48 kHz; not a verified sample-rate field - CS15's rateIs48000 at entry+8 is 0) and repeats the duration float about 90 times in 28-byte blocks alongside constants 0.25 and 1.0 and a 0x102 marker (**Verified** values; block meaning **Unknown**).
- No mixer bus id occurs in any state word (0 of 9 verified bus ids; see 5.3) (**Verified negative**).
- The big state's track list is in **descending track-number order** (bgm091 ... bgm001) and **not** hash order (CS19: descendingNumeric true, descendingHash false; ktHash("bgm091")=0x842d1600 > ktHash("bgm090")=0x4f46dabf > ktHash("bgm089")=0x29aa1769 but bgm088=0xf4c3dc28 breaks monotonicity) (**Verified**). The small states list their tracks ascending (bgm092, bgm093).

The 95 sfx-variation records (all 96 bytes) are named selectors: `{0xcabe6f83, 0x60, id=ktHash("Selector_AV_044_001"), 0x10500, ...}` with the selector name at +0x38 and a variation label ("001") at +0x4c; id = ktHash(name) in 94/95 (**Verified**, CS17). Their selector ids occur **0 times** in cue or state words (CS18) (**Verified negative**).

---

## 4. Id-space identity tests

Method (CS11): every 4-byte word of every cue record (1,733,132 words, 36,370 distinct) and state record (91,691 words, 555 distinct) is tested against each id space; the baseline is `distinct words x space size / 2^32` expected distinct hits. Name byte regions are excluded from the scan.

| Id space | Size | Cue distinct hits | Expected | State distinct hits | Expected | Reading |
|---|---:|---:|---:|---:|---:|---|
| sound ids | 32,126 | 32,126 | 0.27 | 96 | 0.004 | own id (+0x08) and its repeat; state = bgm names |
| stream event ids | 23,149 | 23,148 | 0.20 | 96 | 0.003 | **not independent**: stream event ids are ktHash of the same event strings that name cues - one shared namespace |
| cue ids | 28,692 | 28,692 | 0.24 | 96 | 0.004 | own id |
| ktHash(bgm001..096) | 96 | 96 | 0.001 | 96 | 0 | bgm cue names; state entry names |
| movie ids (448 records) | 448 | **0** | 0.004 | 0 | 0 | **bounded negative** |
| character-DB hashes (key/setting only, 602 each; model not tested here) | 1,204 | **0** | 0.01 | 0 | 0 | **bounded negative** |
| name table 21247 names used by the texinfo test, UTF-8 + UTF-16LE | 96 | **0** | 0.001 | 0 | 0 | **bounded negative** |
| verified mixer bus ids | 9 | 0 | 0 | **0** | 0 | **bounded negative** |

Why the first rows are not evidence of reference: a cue's id is its own name hash, so membership of sound/stream/cue spaces is guaranteed by construction, not by a cross-reference. The stream-event row is the informative one in a different sense: it shows the config layer covers essentially the entire stream event namespace (23,148 of 23,149), i.e. the cue layer is the parameter layer of the same events.

The state row: the 201 occurrences are the state's own entry names (bgm track ids) - self-identification, not bus routing.

---

## 5. Graph, lookup or parameter set?

### 5.1 Cue -> sound (lookup, Verified counts)

Same-bank name matching (CS16): exactly 1 sound for 26,924 named cues; 2 for 190; 3 for 615; 4 for 84; 5 for 15; 6 for 29; 7 for 5; 8 for 3; 12 for 4; 24 for 1; 0 for 46 named cues (the 968 unnamed are not matchable by name). The id at +0x08 equals a same-bank sound id in 27,403 of 28,884 (CS05). The multi-sound cases are the layered/variation sounds (e.g. `Stage_DLC1_000_elevator_up_loop` -> `_a`..`_e`, 5 Ogg layers).

### 5.2 Cue -> cue (no graph for aligned u32 equality)

- The only repeated id in a cue is its own: 27,403 records repeat their id at a size-dependent position (+0xB4 for 224-byte, +0xBC for 240-byte, ...) (CS05).
- 67 occurrences (44 distinct values) of a *different* cue id exist; every inspected one sits in an unnamed 432-byte container record as part of a repeated 0x28-byte unit `{0x832d8e30, 0x28, ..., <id>, ...}`, and the value is also a sound id. These read as sound references inside a variation list, **not** cue-to-cue edges (**Strongly supported**).
- No child node references another cue by name hash.

### 5.3 Cue -> state / bus (no edges, Verified negatives)

No cue or state word equals a verified mixer bus id. State ids (ktHash("bgm_dlc1")...) do not occur in cue records other than where a cue is itself named bgmNNN.

**Verdict:** the cue layer is a **parameter set** (a typed node tree per event id) plus a **1:1 lookup** onto the sound/wave layer. It is **not** an inter-cue graph. The only graph-like structure is *inside* a cue (its node tree) and the cue->sound fan-out (max 24).

---

## 6. Audio sequencing vs narrative sequencing

What the layer is: a per-event audio configuration catalog. Its keys are the same event ids used by the voice/stream banks (TEV, SCV, STRTG, ADV, MV, bgm, SIV/SIVA/... families), and its values are playback parameters (rate, loop, floats, child node types) - not text, not scene ids, not line numbers.

- Bank order follows name order (families grouped, numbers ascending within a family; e.g. `AV065_001, AV065_002, ...`) - an authoring/index order (CS18: 102/221 banks strictly id-sorted; for the rest, 188 are non-increasing on the first numeric name component - a weak predicate, not a name-order proof). **Verified observation** of id-sortedness only.
- The BGM state lists tracks in descending track number - a catalog order. **Verified.**
- Nothing in the cue/state records references a dialogue line, chapter, route or scene boundary; no field matches a movie id or a character hash. **Verified negatives.**

**Conclusion (Strongly supported):** the layer orders **audio resources by name**, not story. It cannot establish narrative chronology, route order or scene boundaries. It tells us which audio event ids exist and how they are parameterised, not when they play. (The earlier P3 result stands: TEV/movie order agreement is coarse authoring order, not chronology, and this layer adds no ordering evidence either way.)

---

## 7. What this does and does not establish

**Establishes (Verified):**
- The exact chunk framing of the cue/config layer and state containers, and that the banks are 100% covered by the chunk walk.
- The cue header field layout, the name field, the id = ktHash(name) identity (100% of named records), the one-child table, and the child type census.
- The name obfuscation scheme and the full name inventory by family.
- The state containers are BGM track parameter tables whose entries carry each track's stream duration (91/91 within 1e-2) and a 0xbb80 constant consistent with 48 kHz, with no mixer bus ids.
- Cue->sound is essentially 1:1; no cue->cue graph was found for aligned u32 equality; cue and state records contain no movie ids, character-DB hashes, character-name hashes or bus ids.

**Does not establish:**
- The semantics of the parameter fields (+0x10, +0x14, +0x1c and the node-tree fields) - playback behaviour, envelopes, ducking, volume, loop are all **Unknown**; no field is labeled by guess.
- A byte-exact recursive tiling of the node tree (the per-node schema is not decoded).
- Which bus a cue routes to, or whether any cue ducks BGM.
- Any speaker/character identity: the character-index possibility in the small-int fields is untestable by hash equality and is recorded as a bounded **Unknown**.
- Why 1,481 cue ids match no sound id (Hypothesis: sounds not shipped / DLC / stream-only; unverified) and why the duplicated state copy holds different durations.

---

## 8. Top remaining unknowns

1. **The node-tree schema**: the field catalog of each child node type (0x51d25082 dominant) - the parameter meanings (volume, pitch, loop, ducking, randomization, bus send?).
2. The meaning of the cue header fields +0x10/+0x14/+0x1c (floats 0.02-0.2 look like fades but are unverified).
3. Which mixer bus a cue/sound routes to (no id link found; the routing must live in the .sgcbin graph or unparsed node fields).
4. The 1,481 soundless cues and the duplicated state's differing durations.

---

## 9. Files

Scripts CS01-CS20 and JSON/TXT outputs in this folder; reproduction commands in commands.md.
