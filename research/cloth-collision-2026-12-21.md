# Cloth collision (C4): experimental COLL collision mode and the NUNO3 relabel

Date: 2026-12-21
Author: ARCHER (Research Specialist, Edo Research Division), bounded ERD child assignment from RULER.
Evidence labels: **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Viewer-defined**
(response choices are not claims about the original game).

## 1. Summary

- The NUNO3 12-byte tail records are **point-pair distance limits**, not spheres: indexA/indexB
  are control-point indices of the same sub-section and the float is the geodesic path length
  between them over the driver-mesh edges (**Verified**: 7,745 of 7,747 corpus entries within
  1e-6 of the path length, all 7,747 index pairs in range; the straight-line chord and the
  half-distance capsule-radius readings are **Disproven**; 2 exceptions stay **Unknown**).
  Full research: `verification/cloth-collision-semantics-2026-12-21.md` in the ERD repository.
- The viewer now parses them as `distanceLimits {indexA, indexB, distance}` and labels them as
  distance limits in the NUNO panel. They are never used as colliders and never drawn as spheres.
- A new optional collision mode projects cloth grid nodes out of the model's decoded COLL
  sphere/capsule primitives, placed with the same `X = W(bone) @ M` composition the COLL overlay
  uses (**Strongly supported** placement). The mode is disabled by default and labelled
  experimental + **Viewer-defined**.

## 2. What the collision mode does

- Colliders: COLL type 6 as a sphere (radius = scale.x over the average frame scale) and type 5
  as a capsule (segment = centre +/- local Y * half-length; radius and half-length exactly as the
  display overlay reads them). Only primitives whose bone resolves get a world frame; unresolved
  and other shape families are counted and skipped, never guessed (`collColliderShapes`).
- Response: frictionless positional projection. A node inside a primitive moves to the nearest
  surface point; after projection the inward normal part of its Verlet velocity is removed, the
  tangential part kept. No restitution, no friction, no thickness, no contact stiffness.
- Zero-distance contacts (node exactly at a sphere centre, or exactly on a capsule axis) have no
  direction in the data. They use a fixed, documented tie-break: +Y for a sphere or a degenerate
  capsule, a deterministic perpendicular of the axis for a capsule.
- Pinned nodes are never moved. The mode is an independent toggle: setting colliders does not
  enable it, and it shares no state with the shear/bend/tether toggles.
- A **Viewer-defined** workload guard limits each fixed update to 2,000,000 estimated
  node/collider tests (nodes × colliders × substeps × iterations). If the estimate exceeds
  the limit, the viewer rejects the entire collision mode or parameter change. Reduce
  substeps or iterations, or use a smaller grid, to bring the estimate within the limit.

## 3. What it does not reproduce

- The game's collision response, friction, restitution, thickness, contact offsets and which
  COLL sets the cloth solver consumes are **Unknown**. The mode is not the game's collision.
- Colliders stay in the bind pose. They do not follow animation or parent-bone anchoring; the
  cloth may move out of their frame in the parent anchoring mode.
- Type 2 (box-like) and the remaining shape families have no verified shape semantics, so they
  are not colliders. Capsule radius vs half-length component roles stay **Hypothesis**.
- No self-collision, no render-submesh binding, no per-node anchoring changes.

## 4. Files

- `src/nuno.js`: NUNO3 records relabelled and renamed (`distanceLimits`, `distanceLimitCount`).
- `src/coll.js`: shared shape interpretation; `collColliderShapes`.
- `src/cloth-sim.js`: `COLLISION_EVIDENCE`, `setColliders`, `setCollisionEnabled`,
  `projectColliders`; projection runs inside the constraint iterations.
- `src/app.js`, `src/index.html`: the collision toggle, collider summary and evidence note.
- `src/formats.js`: preview-byte estimate follows the renamed array.
- Tests: `tests/cloth-collision.test.mjs` (new, registered in `tools/modules.mjs`), extended
  `tests/nuno.test.mjs`, `tests/coll.test.mjs` and `tests/cloth-app.test.mjs`.

## 5. What remains Unknown

- Whether the NUNO3 pair list is a runtime constraint at all, which constraint family it would
  be, and how the second point is selected.
- Which COLL sets (usage 1/3/4) the cloth solver consumes, and the original response model.
- The physical unit of any length.
- The 2 NUNO3 entries whose stored distance is shorter than any path in the stored driver graph.
