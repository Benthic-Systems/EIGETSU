# Synthetic metadata admission

This is the gate in front of any future local verification for #203. It decides
whether a bundle of metadata is exact and unambiguous enough to study. It does
not verify Iori, and it cannot open a real file. The association audit in
[metadata-provenance.md](metadata-provenance.md) is unchanged and separate.

`admit(documentBytes, documentSha256, host)` in `metadata-admission.mjs` has no
filesystem import, CLI, path argument, network access or viewer integration.
Run the tests with Node 24 from the asset viewer directory:

```sh
node --test tests/metadata-admission.test.mjs
```

## Why #308 cannot be pointed at Iori

- The repository's Iori-shaped chain fixture has 114 slots, 59 distinct
  textures and one texture in 22 slots (`tests/autolink.test.mjs`). #308
  rejects every repeated binding (`REPEATED_BINDING`). Admission instead keeps
  each repeat as its own slot row.
- #308 accepts only a three-section model. Real G1M files also hold skeleton,
  vertex, index, mesh-group and cloth data. Admission steps over the sections
  it does not need, and requires the mesh-group table.
- #308 has no notion of a cloth or physics mesh, and no file identity checks.

## Claim document

The document is canonical JSON: exactly what `JSON.stringify` emits. Its
SHA-256 is supplied separately. Unknown keys are refused. It contains no paths,
names or variant labels, because those would be unchecked assertions.

| Field | Row |
| --- | --- |
| `schema`, `profile`, `target` | `metadata-admission/1`, `synthetic`, G1M file ID |
| `files` | `id`, `type` (resource type hash), `size`, `sha256`, ascending by ID |
| `objects` | `object`, `type`, `file`, `offset`, `size` of each chain record used |
| `slots` | `slot`, `object`, `texture`, `file`, `offset`, `size` (8) |
| `stages` | `material`, `stage`, `slot`, `layer`, `type`, `offset`, `size` (12) |
| `primitives` | `source`, `ordinal`, `topology`, `material`, `group`, `kind`, `firstVertex`, `vertices`, `firstIndex`, `indices`, `offset`, `size` (20) |

Every claim names the exact byte range it came from, relative to its file.
Stage and primitive ranges are in the target G1M. Each field is re-derived from
the admitted bytes and compared. Write the claims with an independent
extraction: copying this module's output would prove nothing.

## Order of checks

1. **Document.** Size cap, digest, canonical form, closed schema.
2. **Plan.** File kinds, IDs, and the file, byte, row and join budgets. All of
   this finishes before the first host call. The record budget is charged from
   each database header before its records are walked.
3. **Files.** Exactly one candidate per ID and type. It must be a direct,
   regular, singly linked file with a stable identity that matches the open
   handle and no other ID. One read with a spare byte, then the digest. Only
   the hashed copy is parsed. All candidates and identities are checked again
   after the last file.
4. **Metadata.** The stored tags must be `_M1G7300`, `GM1G4400` and `GT1G0500`,
   as in #308; any other version is refused. Chunks, sections and records must
   tile. Every model, texture-state, bind-table and texture link must hold
   4-byte values, in every record and not only in the chain. A narrower or wider
   field could hide a second owner. One model object may reference the target. Every table slot must resolve, including unused slots.
5. **Claims.** Same rows, order and values in every field.

An admitted report has scope `SYNTHETIC`, authority `UNVERIFIED` and mount
`UNKNOWN`. Every other outcome returns no rows and one fixed reason code.
Exception messages and host names are never reported.

| Outcome | Meaning |
| --- | --- |
| `AMBIGUOUS` | More than one candidate, owner, definition, slot or mesh kind |
| `CONTRADICT` | A claim or pin differs from the bytes |
| `PARTIAL` | Missing data, an exhausted budget or an unstable file |
| `UNKNOWN` | Unsupported structure, alias or disabled input |

## What stays unresolved by design

- **Default and DLC.** A second database that redefines a chain object is
  `DUPLICATE_OBJECT`. Load precedence is unknown, so none is assumed. A DLC
  model with its own G1M needs its own document.
- **Cloth and physics meshes.** Mesh kinds 1 and 2 keep their texture rows but
  are marked `deformer: "UNRESOLVED"`. Cloth without exactly one NUNO chunk is
  refused. The `externalID % 10000` link to a NUNO5 entry is only strongly
  supported, so it is not used.
- **Instances.** An `RDOK` record whose parent is a chain object is refused
  because inheritance semantics are unknown.
- **Multi-entry textures.** The viewer numbers stages across flattened G1T
  entries. That equals the slot number only when every container has one entry,
  so anything else is refused.
- **Unchecked stage bytes.** A stage row is 12 bytes. Only the first six (slot,
  layer, type) are read and compared. The last six hold tiling and layout words
  and are ignored. So are the material header words other than the stage count,
  and the NUNO chunk's version and contents. An `ADMIT` says nothing about them;
  only the file digest covers them.
- **Ranges.** Primitive ranges are compared with the claims but not with the
  vertex and index buffers, which are never interpreted.

## Real input is disabled

Three independent gates apply: `profile` must be `synthetic`, every file and
database object ID must be at most `0xffff` (real IDs are 32-bit hashes), and
no host is shipped. The disk host in the test file attacks this contract inside
disposable directories. It is not a reviewed real-file host.

Lifting this needs its own design and review, covering at least:

- a host that opens without following reparse points and a statement of which
  filesystems give stable identities. Path and handle facts come from the host;
  this module cannot detect a host that lies consistently;
- calibrated caps. The 1 MiB file and 4 MiB bundle caps suit fixtures only;
- how the candidate search proves it covered every installed package;
- FData archive members, which are packed and are not accepted here.

## Evidence still needed for Iori

Nothing below can be inferred from this repository. Each item is metadata and
can be recorded locally as IDs, counts, offsets and hashes.

1. **Target identity.** The size and SHA-256 of each studied G1M, and the game
   build. The label table lists `30d1683c` and `87ac2d59` (DLC) as
   Iori. A label is a lead, not proof of which one is on screen.
2. **Owner uniqueness.** Every record in every installed database that
   references the target G1M, with database ID, offset, size and type. This
   shows whether exactly one model object owns it, and whether DLC overrides it.
3. **Full bind table.** All KTID rows with offsets, and every definition of
   each referenced texture object. Across the corpus only 48.0% of slots
   resolve uniquely (README), so the Iori result must be measured.
4. **Entry counts.** The texture count in the header of each bound G1T. If any
   is not one, establish from a capture whether a stage number means a slot or
   a flattened entry.
5. **Model tables.** Material stages, submesh and primitive records and mesh
   groups, with offsets, from a second extractor. Record mesh kinds and NUNO
   entry IDs for cloth.
6. **Draw confirmation.** One frame capture that ties a primitive's index range
   to the textures bound for it. Stage types other than 3 (normal map) are
   unverified labels, so file metadata alone cannot prove which texture is the
   body color.
7. **Visible parts.** The parts-set and GRP records for the same model. Which
   set the game applies initially is unknown.
8. **Mounts.** The record that names an attachment bone and transform for the
   sword and scabbard, or a runtime capture of it. No such record is documented
   here. The Studio's transforms are artist-authored and are not evidence.

Items 1 to 5 could support an exact file-level binding. A reliable
body-to-texture statement also needs item 6. Item 8 is independent of both.
