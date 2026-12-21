# Cloth anchoring (C2): parent-bone transform validation and the per-node record index space

Date: 2026-12-21
Author: ARCHER (Research Specialist, Edo Research Division), bounded ERD child assignment from RULER
with MASTER authorization. Task: C2 of the cloth ladder, following C1 (T2a preview, PR #69).
Workspace: the `feat/cloth-anchoring` worktree of the EIGETSU asset-viewer repository, branched
from origin/main 469ef17 (includes the #65 topology, #69 T2a and merged C1 code). Payloads read in
place at `E:\FateSR-Private-Extraction-f2daff3\payloads`; no game data copied into the repository.
Scratch: `C:\Users\alyss\AppData\Local\Temp\opencode\cloth-c2` (scan, record-statistics,
index-space, movement and coordinate-space scripts).
Companions: `cloth-preview-feasibility-2026-12-20.md` (sections 5-6), `cloth-binding-2026-12-20.md`,
`cloth-c0-rest-validation-2026-12-21.md`, `chatgpt-research-review-2026-12-21.md` (Part 2, sections 5-7).

Evidence labels: **Verified** (measured over the whole stated set, fully consistent),
**Strongly supported** (several independent measurements agree, interpretation open),
**Hypothesis** (plausible reading, not proven), **Unknown** (the data does not decide),
**Viewer-defined** (an implementation choice, not a claim about the original engine).

## 1. Summary

| Question | Result | Label |
|---|---|---|
| Is the cloth sub-section's stored parent bone id resolvable to a local joint? | Yes, through the G1MS mapping (parentA = 0 in 115 of 122 NUNO5 sub-sections, mapping[0] = 0 = skeleton root) | **Verified** mapping |
| Are stored grid positions and bone world matrices in compatible coordinate spaces? | Yes: grids sit near mesh and joints, and a moved-pose consistency check preserves those distances to f32 noise | **Strongly supported** |
| Is rest identity sufficient to validate the anchor transform? | No: at rest B(0)B(0)^-1 = I for every bone, so it only validates matrix handling | **Verified** (by construction and by test) |
| Is p(t) = B(t)B(0)^-1 p(0) a valid animated anchor? | Yes as a rigid attachment of the whole cloth to the parent bone; the parent is usually the root, so it is a whole-model anchor, not per-garment attachment | Transform **Verified** as skinning algebra; attachment meaning **Hypothesis** |
| What is the 32-byte per-node record? | {f32 w[4], u32 count-like field, u8 index[4], 8 zero bytes}; 45,478 records over 1,292 grids decode in all 222 unique payloads | Weights **Strongly supported**; count field **Hypothesis**; index space **Unknown** |
| Is the "fifth joint slot" a fifth influence? | No evidence: the u32 field is 0..4 in every record while the smallest measured skeleton has 8 joints, so it cannot be a joint index; it equals the nonzero-weight count in 88% | **Strongly supported** (not a joint index); meaning **Unknown** |
| Does isolated bone movement support the u8 values as the mesh's local joint indices? | No: displacement agreement is no better than a random-joint null, and nearby-mesh joint overlap is near zero in 8 of 10 measured payloads | Not supported; index space **Unknown** |

The viewer implements two active anchoring modes - **Static pins** (default, Viewer-defined) and
**Parent-bone following (approximation)** - and exposes the per-node records read-only with
evidence labels. The per-node index space stays Unknown, so those records never drive the preview.

## 2. Corpus and method

- The corpus census was reproduced from the extraction: 5,996 G1M files, 356 ONUN instances,
  222 unique payloads (**Verified**), 117 of them carrying NUNO5 grids under this viewer's grid
  acceptance rules; 1,292 grids and 45,478 grid nodes in total.
- Each unique payload was parsed with the viewer's `parseG1MNuno` and, where a skeleton or mesh
  was needed, with `parseG1M` (skeleton, palettes, submeshes, NUNO) from this worktree.
- The per-node record block was read at `gridOffset + 44 * V` (the 32-byte records immediately
  follow the node block) and validated structurally: finite weights in [0, 1], and zero trailing
  bytes. All 1,292 grids pass, so every grid's record block is decoded rather than left Unknown.
- Bone worlds are the viewer's `computeWorlds` (column-major, translation in elements 12-14).
  A synthetic isolated rotation was applied as a pose override on one joint at a time.
- No payload bytes are reproduced here; only aggregates and small numeric examples.

## 3. Parent-bone anchor validation

### 3.1 What the parent field is

Every NUNO3/4/5 sub-section stores a 16-bit parent bone id and the parser resolves it through
the G1MS mapping (`mapping[globalId] = localJoint`) (**Verified**). Over the 122 NUNO5
sub-sections measured: parentA = 0 in 115 (its mapping entry is 0, the skeleton root), and single
instances of 102->100, 25->25, 131->128, 201->182, 120->117 and 5->5. The parent joint is the
nearest joint to the grid nodes in only 0-42% of nodes (median 0), so it is not a tight
geometric fit; it is a structural bone reference.

### 3.2 Coordinate spaces: rest identity is necessary but not sufficient

At rest the anchor matrix is B(0)B(0)^-1 = I for every bone, so a rest check can only validate
matrix handling, never the joint assignment or the space. The sufficiency evidence used here is a
moved-pose consistency check: apply an isolated 20-degree rotation to the parent joint, and
compare the distance from each grid node to its nearest mesh vertex before and after. If the
stored positions and the bone matrices are in the same space, both the grid (through M) and the
mesh (through its own skinning of the same joint) move by the same rigid motion and every distance
is preserved. Measured on 14 payloads (7,551 grid nodes):

| Statistic | Result |
|---|---|
| M is rigid (column norms 1, last row 0,0,0,1) | 14 / 14 payloads |
| Median rest distance grid node -> nearest mesh vertex | 7.5 .. 70.7 units (payload-dependent) |
| Median moved distance under the isolated rotation | equal to the rest distance |
| Max |moved - rest| drift | 5.2e-9 .. 1.2e-6 (one payload at 1.2e-6, the rest <= 9.4e-8) |

A deliberately foreign point (scaled and shifted) still passes the rest check but breaks the
moved-pose distance in the unit test, so the check does discriminate spaces. Conclusion:
stored grid positions, render-mesh vertices and bone world matrices share one model space
(**Strongly supported**).

### 3.3 The transform

p(t) = B(t) B(0)^-1 p(0) is exactly the shader's skinning of a vertex fully weighted to one bone
(full weight; world * inverseBind), and the viewer's skin matrix uses the identical composition
(**Verified** as algebra). The anchor matrix is rigid in every measured payload. What remains a
**Hypothesis** is that the flagged rows are attachments to that bone at all: the pin meaning of
the flag is unproven, and the parent is usually the root, so following it moves the whole cloth
rigidly with the model rather than deforming it per garment.

## 4. The 32-byte per-node record

Measured over 45,478 records:

| Field | Measurement | Label |
|---|---|---|
| f32 w[0..3] | all finite and in [0, 1]; sum within 1e-4 of 1 for 39,995 (87.9%) | **Strongly supported** blend weights |
| u32 at +16 | values 0..4 only; equals the number of nonzero weights in 40,029 (88.0%); the exceptions are w = [1,0,0,0] with field 0 | **Hypothesis** (count-like); **Strongly supported** that it is not a joint index |
| u8 at +20..23 | 4 index values; when the count field is 4 they are always 4 distinct values (15,310/15,310) | Space **Unknown** |
| bytes +24..31 | zero in 45,478 / 45,478 | **Verified** |

The earlier "five joint slots" reading ([u32 low byte, u8, u8, u8, u8]) uses the same bytes but
treats the u32 as a slot. Treated independently, that u32 can only be 0..4 while every measured
skeleton has at least 8 joints (most have 51-672), so it cannot be a joint index; its count-like
behaviour is the best-supported reading. The layout therefore has four weights and four index
bytes, not five influences. The exact meaning of the count field stays **Unknown**.

## 5. Index-space investigation

### 5.1 Candidates tested

For each record the four u8 values (paired with the weights in stored order) were tested as:

1. **Grid node indices** of the same grid: the weighted node positions do not reconstruct the
   node position (median error 30.3 units; only trivial self-references match).
2. **Local G1MS joint indices**: values are always < the local joint count (**Verified**), but
   the mapping space is identical for these values (mapping[0..26] is the identity in 107/122
   payloads and absent-after-26 in several others), so local vs mapping-table is **Unknown**
   rather than decided.
3. **Palette slots** (resolved through a submesh palette, like the render mesh): nearest-submesh
   palette agreement with the nearby mesh's dominant joint is 7.3% of 5,630 attempts - no better
   than the base rate of a large palette and not supported.
4. **Skeleton joints driving the node** under isolated bone movement (the review's discriminating
   test): for a payload, rotate one joint that actually skins nearby mesh; compute the mesh
   displacement from its decoded skinning (independent evidence) and the node displacement under
   each candidate assignment; compare directions. Across 8 payloads and 8,740 node/joint pairs
   the mean cosine agreement is near zero and often negative (local -0.57 .. 0.98, null -0.33 ..
   0.98), i.e. not distinguishable from random assignment.
5. **Joint-set overlap**: whether the record's index set contains any joint that skins the
   nearest mesh vertices. Ten payloads: 0 hits in 8, 7/55 and 39/674 in 2 (expected 0.2 and 10.5
   by chance). Mixed, not a consistent signal.

### 5.2 Verdict

The u8 values live in a small joint-like index space, but no measured independent evidence ties
them to the render mesh's joints, to a submesh palette, or to the grid itself. The index space and
the driving semantics of the record remain **Unknown**. The proximity result (weighted joint
position closer to the node than random joints, e.g. 18.7 vs 104.3 units in one payload) is
consistent with low indices clustering near the root - which is exactly where many cloth grids
sit - and is not by itself discriminating.

## 6. Viewer implementation

- `src/cloth-anchor.js` (new): column-major matrix helpers, `parentAnchorMatrix` (B(t)B(0)^-1),
  `anchorPositions`, the documented per-node candidate formula `blendAnchorPoint` (not used by the
  preview), the `ANCHOR_MODES` descriptors and the read-only record rows/summary with
  `PER_NODE_EVIDENCE` labels.
- `src/nuno.js`: decodes the V 32-byte records after every grid into
  `grid.skin = {weights, counts, indices}` (plus `grid.skinOffset`); the remaining object arrays
  stay Unknown spans. A record block that breaks the measured structure is kept entirely
  Unknown, never partially decoded.
- `src/cloth-sim.js`: `setAnchorMode`, `setParentAnchorMatrix`, `updateAnchorTargets`; static pins
  are the default, per-node anchoring is refused while its index space is Unknown, and a large
  anchor jump reuses the existing teleport pause.
- `src/app.js` / `src/index.html`: an Anchoring selector (Static pins default; Parent-bone
  following (approximation); Per-node records disabled and labelled Unknown), the mode note with
  its evidence label, and a read-only per-node record table. The parent transform is refreshed
  from the viewport's bind and animated worlds on every motion frame and every solver tick; an
  explicit Reset accepts the current pose as the new baseline.

## 7. Tests

The four required suites run in the viewer package: `npm test` (668 tests, including the new
`cloth-anchor.test.mjs` and the extended `cloth-sim`, `cloth-app` and `nuno` tests),
`npm run test:website` (2), `npm run test:browser` (2), and `node --check` on every changed JS
file. Coverage added for C2: rest identity under the parent anchor, pin tracking under a moved
parent bone, teleport on an anchor jump, refusal of the per-node mode, mode labelling in the DOM,
the coordinate-space validation (including a foreign-space point that passes at rest and fails
under motion), the isolated-movement discrimination, and the record-block parsing/Unknown-span
fallback.

## 8. What remains

- **C3 (derived constraints / tethers)**: decode the distance-record array grammar and decide
  whether stored geodesic distances become optional max-distance tethers; the remaining object
  arrays (index lists, distance records) are still Unknown spans.
- **C4 (collision)**: the NUNO3 collision entries keep their verified field order; collision
  response and the radius unit stay Unknown.
- The per-node index space, the record's driving semantics and the count field's meaning stay
  **Unknown**; a future discriminator would need payloads where the candidate index spaces
  diverge (e.g. a non-identity low-index mapping) or runtime evidence.
- Render-submesh binding (NUNID) is untouched.

## Appendix A - reproduction notes

- Scratch scripts: `scan.mjs` (corpus walk), `records.mjs`/`patterns.mjs`/`count.mjs`
  (record statistics), `indexspace.mjs`/`proximity.mjs`/`overlap.mjs`/`movement.mjs`
  (index-space tests), `space-validation.mjs` (coordinate-space check).
- All are read-only against the payload root; none writes outside the scratch directory.
- Grid counts use this viewer's acceptance rules (widths 2..31, rows >= 3, all structural checks)
  and are a superset basis relative to the earlier w <= 8 surveys; the record count here
  (45,478 over 1,292 grids) differs slightly from the feasibility report's 45,516 over 1,298 for
  that reason.
