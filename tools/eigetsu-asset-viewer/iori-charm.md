# Kaya’s charm in Iori Mounting Studio

This is an optional display simulation for one rigid hanging object. It models
swing relative to an authored rest pose. Native physics, contacts with the
body or sword, cord deformation and twist are outside its scope. There is no
automatic UI activation. The tests use invented boxes only.

## Attachment evidence

Keep motion unavailable by default. Review the separate charm mesh and its
long sword parent **for each exact import and pose**. Verify the scale, rest
orientation and effective pendulum length. Use either a reviewed attachment
point or the explicit estimate workflow below. A local revised NP inspection
confirmed a separate charm parented to the long sword. It did not establish
the attachment point or Kaya attribution. Do not identify it as Kaya’s in
the UI without separate evidence.
The existing importer puts the candidate in `prop-unassigned` and the long
sword in `prop-c`. Group names, proximity, a bounding box, and the existence
of a numbered charm mesh do not establish the attachment. No reviewed pivot,
length, gravity calibration or replacement NP source is supplied here.

Use the existing hash-checked importer first. A revised NP source needs its
own review and importer approval. Never reuse a previous pose's calibration.
Store reviewed records in a session-local WeakMap keyed by the returned scene
object. The resolver is trusted application code, never metadata accepted
from an arbitrary file. Only populate it after checking the reviewed source
identity, mesh grouping, pose and attachment. The adapter checks the object
reference and roles, but cannot independently establish physical identity.

Coordinates are pre-normalization viewer XYZ with +Y up. If converting a
Blender world point, the Studio basis maps (x,y,z) to (x,z,-y). Imported
vertices are already transformed. Do not reapply sidecar world matrices.

## Wiring

In the Studio lifecycle factory, preserve the existing single viewport and
replace the five host callbacks with the wrapper below. Keep the host next
to the lifecycle. Review and binding are separate from the UI.

```js
import {createIoriCharmHost} from "./iori-charm-host.js";
import {IoriSceneGroupLifecycle} from "./iori-scene-groups.js";

const reviewed = new WeakMap();
const host = createIoriCharmHost(ensureViewport(), scene => reviewed.get(scene));
const lifecycle = new IoriSceneGroupLifecycle(host);

// Call only after the local checks above, before lifecycle.replace(scene).
function registerReviewedPose(scene, {pivot, length, gravity, parentKind, parentId}) {
  reviewed.set(scene, {
    scene, poseId:scene.poseId, evidence:"verified-local",
    swordId:"prop-c", charmId:"prop-unassigned", pivot, length, gravity,
    parentKind, parentId, parentConfirmed:true
  });
}
```

For the estimate workflow, use the following alternative registration only
after confirming that the exact approved scene has a separate charm and the
reviewed sword parent. Ask the user to select a hilt point in viewer space
and explicitly opt into an approximate pivot. Never substitute the object
origin, dimensions or a vertex average. Display `motion.label` with the
controls. On revocation, turn motion off, delete that scene’s record and
restage it. A change of pivot also requires restaging.

```js
function registerEstimatedPose(scene, {pivot, length, gravity, parentKind, parentId, parentConfirmed, allowEstimatedPivot}) {
  reviewed.set(scene, {
    scene, poseId:scene.poseId, evidence:"estimated-local",
    swordId:"prop-c", charmId:"prop-unassigned", pivot, length, gravity,
    parentKind, parentId, parentConfirmed, allowEstimatedPivot  // Both flags must be boolean true.
  });
}
```

After a successful replacement, obtain `const motion = host.current()`. A null
result means static display only. Each new binding starts off. Require user
opt-in via `motion.setMode("running")`. A static pose stays exactly at rest
until a hilt movement or explicit `motion.kick(x,z)`. An optional user nudge
is a horizontal change in angular speed capped at 2 rad/s. Label synthetic
demonstrations as synthetic. They require `evidence:"synthetic-demo"` and
two distinct abstract props from a synthetic scene.

Feed `motion.step(elapsedSeconds, hiltXYZ)` from the Studio animation clock.
For static imported poses, omit the second argument. For a moving sword,
apply its actual change in authored viewer space to the reviewed pivot and
pass that point. The host never moves the sword. A pure rotation about the
attachment causes no pivot acceleration. Camera orbit, pan, zoom, normalized
viewport bounds and pointer deltas must never supply the hilt sample.

- `setMode("paused")` freezes swing while the anchor can still follow updates.
  Resume with `setMode("running")` and restart the frame timestamp.
- `reset(currentHiltXYZ)` clears velocity and time history at a discontinuity.
  An omitted point resets to the authored pivot. `setMode("off")` restores
  both original staged streams exactly.
- Stop scheduling on dismissal, replacement and close. Old controls return
  null outside their active group. Dismissal turns motion off. Visibility
  toggles remain independent. Close via `await lifecycle.close()`.
- The solver exposes copies of anchor, unit direction, tangent velocity and
  a column-major rigid matrix. The rotation takes viewer down to the current
  direction with minimal twist. Translation pins the authored pivot to the
  current hilt. The adapter updates only the charm position and normal
  buffers from immutable staged copies. Bounds remain those of the original
  scene so the camera framing stays stable.

## Limits and checks

The integrator uses fixed 1/120 s steps, linear hilt interpolation, tangent
acceleration from gravity and hilt velocity changes, exponential damping and
an inelastic cone limit. Defaults are 3.5/s damping and a 45° half-angle.
Supply length in viewer units and gravity in those units per second squared.
Length must be within 0.00001–10000, gravity within 0.000001–1000000, and
gravity divided by length within 0.01–1600 per second squared. Damping is
0–30/s and the cone half-angle is 0.01–π/2 radians. Speed is capped at
12 rad/s. Invalid solver inputs throw before changing state. A running frame
over 200 ms, a jump over two lengths or zero-time displacement resets at the
new anchor. No backlog is retained. Each call runs at most 24 steps.

The wrapper expects the existing lifecycle's validated scenes and standard
unskinned WebGL2 layout. Static display remains available if resolution,
validation or buffer snapshot fails. Staging reads two buffers once, capped
at 16,384 charm vertices and absolute coordinates of one million. Four
Float32 XYZ arrays use at most 768 KiB per binding. There is no per-frame
GPU allocation, geometry rebuild or readback of vertex data.

## Optional local sidecar contract

The Studio first accepts only the existing exact two-file import. A separate
one-file selector can then load an attachment descriptor, up to 16 KiB. It is
not appended to or treated as a third import file. The descriptor must match
the imported mesh SHA-256, transform SHA-256, pose, `prop-c` sword, separate
`prop-unassigned` charm group, exact imported charm mesh identifier, and one
parent identity from the approved sword transform. `swordParentObject` names
the imported sword object; `swordParentBone` names its imported parent bone.
Exactly one field is allowed. It must state that the source parent was
confirmed and that the pivot is an estimate. An object-parent match establishes
the object hierarchy only; it does not establish an exact hilt pivot, swing
length, or Kaya attribution. Studio
motion remains unavailable until the user checks **Charm motion (approximate)**.
Each pose needs its own matching sidecar; changing pose turns motion off.
Unknown fields, mismatches, invalid solver values and oversize files fail
closed. No sidecar is persisted or sent to a service.

Exact object-parent JSON shape (invented hashes, names and XYZ values for schema
illustration; these values do not match an import and will be rejected by the app):

```json
{
  "schema": "iori-charm-sidecar/1",
  "meshSha256": "1111111111111111111111111111111111111111111111111111111111111111",
  "transformSha256": "2222222222222222222222222222222222222222222222222222222222222222",
  "poseId": "pose-neutral",
  "swordId": "prop-c",
  "charmId": "prop-unassigned",
  "charmMeshId": "SyntheticCharm",
  "swordParentObject": "Synthetic Sword Object",
  "swordParentConfirmed": true,
  "pivotMethod": "estimated",
  "pivot": [1.25, 2.5, -0.75],
  "length": 0.4,
  "gravity": 9.81
}
```

The bone variant replaces `swordParentObject` with exactly one
`"swordParentBone": "Synthetic rig socket"` field and must match the imported
bone metadata. `pivot` is finite viewer-space XYZ (+Y up); `length` and `gravity`
use viewer units and viewer units per second squared. `swordParentObject` is
only the hierarchy assertion. `pivot` is the independently supplied estimated
viewer-space hilt point; `length` is the separate estimated distance from that
pivot to the charm's effective center of mass. Neither is inferred from the
parent object's origin.
The schema requires the `pivotMethod` estimate plus the explicit Studio
checkbox. The application also checks that an asynchronous sidecar still belongs
to the current import and pose before registration, and turns motion off during
imports, pose switches and Studio exit. The appearance workflow borrows body and
sword buffers only; it never textures or replaces the unassigned charm group. A verified-pivot record is not accepted yet. The approved source pair
hashes remain those enforced by the existing importer; a matching sidecar does
not expand that allowlist.

Run `node --test tests/iori-charm*.test.mjs` from the viewer directory. The
unit host regression uses the real viewport-like methods with a memory-backed
WebGL buffer subset. The Studio browser test substitutes an invented approved-
structure import at its test-only server and exercises the real sidecar UI,
WebGL buffers and opt-in lifecycle. These checks do not establish native physical
behavior, attachment accuracy or rasterized fidelity.
