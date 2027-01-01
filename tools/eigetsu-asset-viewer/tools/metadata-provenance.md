# Synthetic material association audit

This source-only experiment for #203 checks one declared model against a
separately specified reference. It has no viewer imports from the UI and no
runtime integration. It cannot establish character identity, native mesh
identity, visibility, attachment math, texture fidelity or rendering parity.

Use Node 24 from the asset viewer directory. `scan-metadata-provenance.mjs`
is the entry point and always runs, including through a directory junction or
symlink alias. The runner and fixtures are in `metadata-provenance-cli.mjs`,
which does nothing on import.

```sh
node tools/scan-metadata-provenance.mjs --synthetic agree
node tools/scan-metadata-provenance.mjs --synthetic slot-gap
node tools/scan-metadata-provenance.mjs --synthetic large
node --test tests/metadata-provenance.test.mjs
```

The CLI accepts exactly one built-in synthetic case. The test file lists the
cases. The fixture writer generates all bytes locally. It accepts no paths,
stdin, serialized callbacks, external catalogs, environment-based corpus
settings or output options. The internal producer functions are trusted
source code and must never come from input. The scanner assembles one JSON
report in private process memory and writes it only when stdout is a terminal
or pipe. It rejects regular-file stdout after the process starts. A shell
performs `>` redirection first: it opens and may create or truncate the target
before Node runs. The scanner cannot prevent that shell-side effect; the
redirection test therefore uses only a disposable temporary file.
No scratch directory, filesystem walk, cache or report file exists. This
keeps filesystem input and output outside the scanner. A persistent sink or
real input adapter would require separate design and review.

## Evidence

The reader reuses the viewer's object type and property IDs and bounded
kidsobjdb reader. It accepts a narrow synthetic subset.

* The model contains a single metadata chunk with material stages, empty
  parameter groups and submesh headers with primitive records. It has no
  geometry streams. Sections must tile the chunk. The first primitive uses
  its source index and extras follow the source index range as in
  `src/formats.js`. A list (3) or strip (4) is topology, never an ordinal.
  The scanner does not validate geometry or draw fidelity: model bounds,
  material flags, stage tiling/layout, index-buffer IDs and ranges,
  vertex-buffer IDs and ranges, and other model fields do not establish
  fidelity or affect the comparison. Numeric stage and material metadata is
  only association data.
* A unique model object references the target and a textures state. The state
  points to a KTID table. Each slot references a static texture object that
  identifies a single-entry G1T header stub. There is no pixel data. The
  profile requires IDOK 0100 and one UInt32 per link. RDOK inheritance,
  duplicate IDs or properties, multiple candidates, sparse slots, repeated
  containers, multi-entry bindings and conflicting material groups are
  unresolved. No first-match or positional fallback applies.
* Only the declared target is joined. All inventory descriptors are checked
  before resolution. Extra resources do not establish any other model's
  associations. Each output row records synthetic numeric IDs, database
  offsets, primitive and stage identity, group, material and entry. Types
  and property IDs are shared across rows. Stage type is a raw code with no
  visual interpretation.
* Reference equality reads exactly the `FIELDS` array in
  `tools/metadata-provenance.mjs`: `target`, `modelId`, `modelDb`,
  `modelOffset`, `stateId`, `stateDb`, `stateOffset`, `tableId`, `source`,
  `ordinal`, `topology`, `viewerIndex`, `material`, `group`, `stage`, `slot`,
  `layer`, `stageType`, `textureId`, `fileId`, `entry`, `textureDb` and
  `textureOffset`. Structural checks and resource resolution still enforce
  the documented closed profile, but values outside those checks and fields
  are ignored. In particular, `nameKtid` does not imply an association.
* The exact comparison key is (target, source, ordinal, stage). Every key
  must occur exactly once on each side. All remaining fields must match.
  The ordered inventory digest covers one LF-terminated
  `kind/id/size/sha256` line per validated snapshot. This is a reproducibility
  check within the synthetic fixture, with no independent source authority.

## Outcomes and bounds

Every report has authority `UNVERIFIED`. Only a complete nonempty synthetic
`AGREE` returns 0. `CONTRADICT` identifies the differing fields on each
affected row. `PARTIAL`, `AMBIGUOUS` and `UNKNOWN` suppress all rows and
provide a fixed reason code. These four outcomes return 2. Invalid CLI usage
or a regular-file stdout returns 64. An internal CLI or output failure
returns 70. Consumers must require a complete document and check exit status.

The scanner reserves bytes before invoking the producer and hashes and
parses the same private copy. There is one producer call per accepted
descriptor, even for identical content. Nothing is reopened or cached.
Counters describe reserved work, including failed attempts. Record counts
are reserved per database against a single run-wide budget before decoding.
A failed reservation leaves the previous total intact.

`LIMIT` in `tools/metadata-provenance.mjs` caps the whole run, including
1,100,000 inventory entries, 128 MiB of input, 1,000,000 database records,
2,000,000 descriptors and 4,096 joined rows. Individual snapshots are
limited to 16 MiB and individual records to 256 columns. The CLI caps the
encoded report at 2 MiB. Peak process memory also includes indexes, buffers and runtime overhead.
Tests exercise 1,000,006 inventory entries, a duplicate at the last entry,
exact and exceeded aggregate record budgets, a forbidden read past the
byte budget and a primitive-stage expansion past the join budget.
