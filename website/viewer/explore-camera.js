// SPDX-License-Identifier: GPL-3.0-only
// Free exploration camera for reconstructed stage views.
//
// The orbit camera in renderer.js stays the default and is never modified by
// this module: the free camera keeps its own state (position, yaw, pitch,
// velocity), so switching modes cannot move the scene, change a model
// transform or lose the loaded environment. WASD moves on the horizontal
// plane, Q/E moves vertically, the pointer looks around and the wheel adjusts
// the speed. Walk mode is the first-person variant: the same free camera with
// its height locked to the eye level it was entered at.
//
// Collision is optional and only ever uses geometry that is already loaded:
// the placed instance AABBs / LocalMinMax boxes of the stage view and, for
// the reconstructed boss room, a bounded triangle BVH over the merged meshes.
// There is no physics engine. Noclip disables it, and collision never turns
// itself off while the camera is inside a volume: an overlap is resolved to
// the nearest face, or only movement to shallower overlap is allowed.

export const CAMERA_MODES = Object.freeze({ORBIT: "orbit", FLY: "fly", WALK: "walk"});

export const EXPLORE_DEFAULTS = Object.freeze({
  speed: 1.2,
  minSpeed: 0.05,
  maxSpeed: 8,
  fastMultiplier: 3,
  lookSensitivity: 0.0035, // radians per pixel at the default multiplier
  minSensitivity: 0.2,
  maxSensitivity: 3,
  smoothing: 14, // velocity approach rate, 1/s
  pitchLimit: 1.5,
  // Instance AABBs are coarse, so they keep the camera further away. Merged
  // triangles are the exact surface and only need a small skin: the s011
  // boss-room interior is roughly 0.25 normalized units tall, where a 0.05
  // radius is a fifth of the room height and would count the floor as solid
  // everywhere the camera can stand.
  collisionRadius: 0.05,
  triangleRadius: 0.01
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finite = value => typeof value === "number" && Number.isFinite(value);
const vector3 = value => Array.isArray(value) && value.length === 3 && value.every(finite);
const clockNow = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

// Eye position of the orbit camera in the viewport's normalized space
// (renderer.js draws the orbit camera from exactly this formula).
export function orbitEye({yaw = 0, pitch = 0, distance = 4, pan = [0, 0, 0]} = {}) {
  const cp = Math.cos(pitch);
  return [pan[0] + distance * Math.sin(yaw) * cp, pan[1] + distance * Math.sin(pitch),
    pan[2] + distance * Math.cos(yaw) * cp];
}

// The direction the free camera looks: the orbit offset direction reversed,
// so entering free-fly from the orbit view keeps the same line of sight.
export function flyForward(yaw = 0, pitch = 0) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, -Math.sin(pitch), -Math.cos(yaw) * cp];
}

// Horizontal movement basis: forward and right stay on the ground plane, which
// is what keeps W/S from changing altitude (Q/E does that instead).
export function flyBasis(yaw = 0) {
  return {forward: [-Math.sin(yaw), 0, -Math.cos(yaw)], right: [Math.cos(yaw), 0, -Math.sin(yaw)]};
}

// Apply a pointer drag (in pixels) to the look angles. The sign convention is
// the orbit camera's: dragging right turns right, dragging down looks down.
export function lookDelta(yaw, pitch, dx, dy, sensitivity = EXPLORE_DEFAULTS.lookSensitivity,
  limit = EXPLORE_DEFAULTS.pitchLimit) {
  return {yaw: (finite(yaw) ? yaw : 0) - (finite(dx) ? dx : 0) * sensitivity,
    pitch: clamp((finite(pitch) ? pitch : 0) + (finite(dy) ? dy : 0) * sensitivity, -limit, limit)};
}

// Start a free camera at the current orbit view.
export function createFlyState({yaw = 0, pitch = 0, distance = 4, pan = [0, 0, 0]} = {}) {
  return {position: orbitEye({yaw, pitch, distance, pan}), yaw, pitch, velocity: [0, 0, 0]};
}

// Keys the free camera reads. Lower-case names from event.key.
const MOVEMENT_KEYS = new Set(["w", "a", "s", "d", "q", "e"]);
const keyName = key => String(key ?? "").toLowerCase();

export function movementAxes(keys) {
  const pressed = keys instanceof Set ? keys : new Set(keys ?? []);
  return {
    forward: (pressed.has("w") ? 1 : 0) - (pressed.has("s") ? 1 : 0),
    right: (pressed.has("d") ? 1 : 0) - (pressed.has("a") ? 1 : 0),
    up: (pressed.has("e") ? 1 : 0) - (pressed.has("q") ? 1 : 0),
    fast: pressed.has("shift")
  };
}

// One integration step of the free camera. Velocity approaches the input
// target exponentially, so movement starts and stops smoothly; the caller
// caps dt. Walk mode ignores the vertical input and keeps the entered eye
// height. Collision uses axis-aligned boxes already loaded for the stage and
// is skipped while noclip is on (collide: false).
export function integrateFly(state, input = {}, {dt = 0, speed = EXPLORE_DEFAULTS.speed,
  fastMultiplier = EXPLORE_DEFAULTS.fastMultiplier, smoothing = EXPLORE_DEFAULTS.smoothing,
  mode = CAMERA_MODES.FLY, boxes = null, radius = EXPLORE_DEFAULTS.collisionRadius,
  collide = true, collider = null, colliderTransform = null, maxStep = .05, triangleRadius = radius,
  stats = null} = {}) {
  const current = {
    position: vector3(state?.position) ? [...state.position] : [0, 0, 0],
    yaw: finite(state?.yaw) ? state.yaw : 0,
    pitch: finite(state?.pitch) ? state.pitch : 0,
    velocity: vector3(state?.velocity) ? [...state.velocity] : [0, 0, 0]
  };
  if (!(dt > 0) || !Number.isFinite(dt)) return current;
  const basis = flyBasis(current.yaw), walk = mode === CAMERA_MODES.WALK;
  const forward = finite(input.forward) ? input.forward : 0;
  const right = finite(input.right) ? input.right : 0;
  const up = walk ? 0 : finite(input.up) ? input.up : 0;
  const target = [0, 1, 2].map(i => basis.forward[i] * forward + basis.right[i] * right);
  target[1] += up;
  const length = Math.hypot(...target);
  if (length > 1) for (let i = 0; i < 3; i++) target[i] /= length; // no diagonal speedup
  const rate = Math.max(0, finite(speed) ? speed : EXPLORE_DEFAULTS.speed) * (input.fast ? fastMultiplier : 1);
  // Infinity is a valid smoothing value: the velocity snaps to the target.
  const smooth = typeof smoothing === "number" && !Number.isNaN(smoothing) ? Math.max(0, smoothing) : EXPLORE_DEFAULTS.smoothing;
  const alpha = 1 - Math.exp(-smooth * dt);
  const velocity = current.velocity.map((value, i) => value + (target[i] * rate - value) * alpha);
  const delta = velocity.map(value => value * dt);
  if (walk) { velocity[1] = 0; delta[1] = 0; }
  let position = current.position.map((value, i) => value + delta[i]);
  if (collide) {
    if (collider?.count) {
      const result = moveWithProxies(current.position, delta,
        {boxes, collider, radius, triangleRadius, maxStep, transform: colliderTransform});
      position = result.position;
      if (stats) Object.assign(stats, result);
    } else if (Array.isArray(boxes) && boxes.length) {
      position = moveWithCollision(current.position, delta, boxes, radius, maxStep);
    }
  }
  return {position, yaw: current.yaw, pitch: current.pitch, velocity};
}

// Axis-aligned box helpers (min/max corners, same space as the camera).
export function aabbContains(box, point, radius = 0) {
  if (!box?.min || !box?.max || !vector3(point)) return false;
  for (let i = 0; i < 3; i++) {
    if (!(point[i] >= box.min[i] - radius && point[i] <= box.max[i] + radius)) return false;
  }
  return true;
}

export function insideAnyBox(boxes, point, radius = 0) {
  for (const box of boxes ?? []) if (aabbContains(box, point, radius)) return true;
  return false;
}

// How deep a point sits inside the union of the boxes: the largest distance
// to the nearest face of any box that contains it (0 when free). A camera
// that starts inside geometry may only move to a smaller depth.
export function overlapDepth(boxes, point, radius = 0) {
  let depth = 0;
  for (const box of boxes ?? []) {
    if (!aabbContains(box, point, radius)) continue;
    let boxDepth = Infinity;
    for (let i = 0; i < 3; i++) {
      boxDepth = Math.min(boxDepth, point[i] + radius - box.min[i], box.max[i] - (point[i] - radius));
    }
    depth = Math.max(depth, boxDepth);
  }
  return depth;
}

// Push a point that starts inside one or more boxes out through the nearest
// face. Overlapping volumes are handled by repeating: at every step the
// smallest exit across ALL containing boxes is taken, so leaving one box can
// never push the point deeper into another. The displacement is bounded by
// maxPush, and the result reports whether the point ended up free.
export function resolveBoxOverlap(position, boxes, radius = 0, {maxIterations = 12, maxPush = 2} = {}) {
  let p = vector3(position) ? [...position] : [0, 0, 0], pushed = 0, iterations = 0;
  const limit = Number.isFinite(maxPush) && maxPush > 0 ? maxPush : Infinity;
  while (iterations < maxIterations) {
    let best = null;
    for (const box of boxes ?? []) {
      if (!aabbContains(box, p, radius)) continue;
      for (let axis = 0; axis < 3; axis++) {
        const toMin = p[axis] + radius - box.min[axis], toMax = box.max[axis] - (p[axis] - radius);
        const distance = Math.min(toMin, toMax);
        if (!(distance >= 0) || (best && distance >= best.distance)) continue;
        best = {axis, distance, direction: toMin < toMax ? -1 : 1};
      }
    }
    if (!best) return {position: p, resolved: true, pushed, iterations};
    const amount = Math.min(best.distance + 1e-6, limit - pushed);
    if (!(amount > 0)) break;
    p[best.axis] += best.direction * amount;
    pushed += amount;
    iterations++;
  }
  return {position: p, resolved: !insideAnyBox(boxes, p, radius), pushed, iterations};
}

// Slide along the loaded stage AABBs: each axis is tried alone, so a blocked
// axis never cancels the others, and the step is subdivided so a fast frame
// cannot tunnel through a thin box. Starting inside a box never disables
// collision (that let the camera walk through a whole room): while any overlap
// remains only movement that reduces it is accepted, so the camera can always
// escape but never goes deeper.
export function moveWithCollision(position, delta, boxes, radius = 0, maxStep = .1) {
  const start = vector3(position) ? [...position] : [0, 0, 0];
  const step = vector3(delta) ? delta : [0, 0, 0];
  if (!boxes?.length) return start.map((value, i) => value + step[i]);
  const next = [...start], limit = maxStep > 0 && Number.isFinite(maxStep) ? maxStep : Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const total = step[axis];
    if (!total) continue;
    const count = limit === Infinity ? 1 : Math.max(1, Math.ceil(Math.abs(total) / limit));
    const chunk = total / count;
    for (let i = 0; i < count; i++) {
      const candidate = [...next];
      candidate[axis] += chunk;
      if (!insideAnyBox(boxes, candidate, radius)) { next[axis] = candidate[axis]; continue; }
      // Still overlapping: accept the step only when it is not deeper, so the
      // camera can slide along a face and always escape, but never sink in.
      if (overlapDepth(boxes, candidate, radius) <= overlapDepth(boxes, next, radius) + 1e-9) next[axis] = candidate[axis];
      else break;
    }
  }
  return next;
}

// ---- Bounded triangle collision (reconstructed stage geometry) ----
// Per-submesh AABBs of a reconstructed room enclose its interior, so they
// cannot tell a wall from the air inside it (measured on the s011 boss room:
// 126 of 175 sampled interior points counted as inside a box, so collision
// was disabled). The merged mesh triangles are the accurate surface. One BVH
// is built per loaded room; each camera step only visits triangles near the
// camera. Work is bounded by maxTriangles at build time and maxTests per
// query, and truncation is reported instead of hidden.

export function closestPointOnTriangle(p, a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const d1 = ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2];
  const d2 = ac[0] * ap[0] + ac[1] * ap[1] + ac[2] * ap[2];
  if (d1 <= 0 && d2 <= 0) return [...a];
  const bp = [p[0] - b[0], p[1] - b[1], p[2] - b[2]];
  const d3 = ab[0] * bp[0] + ab[1] * bp[1] + ab[2] * bp[2];
  const d4 = ac[0] * bp[0] + ac[1] * bp[1] + ac[2] * bp[2];
  if (d3 >= 0 && d4 <= d3) return [...b];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v];
  }
  const cp = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  const d5 = ab[0] * cp[0] + ab[1] * cp[1] + ab[2] * cp[2];
  const d6 = ac[0] * cp[0] + ac[1] * cp[1] + ac[2] * cp[2];
  if (d6 >= 0 && d5 <= d6) return [...c];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w];
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w];
  }
  const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom;
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
}

function triangleNormal(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const length = Math.hypot(...normal);
  return length > 1e-12 ? normal.map(value => value / length) : null;
}

// Build a median-split BVH over the triangles of the loaded meshes (world
// space, the space the meshes are in). Returns null-sized metadata when there
// is no geometry; skipped degenerate triangles and capped ones are counted.
export function buildTriangleCollider(meshes, {maxTriangles = 400000, leafSize = 8, maxDepth = 48} = {}) {
  const coords = [];
  let count = 0, skipped = 0, capped = 0;
  for (const mesh of meshes ?? []) {
    const positions = mesh?.positions, indices = mesh?.indices;
    if (!positions?.length) continue;
    const indexed = indices?.length ? indices : null;
    const total = indexed ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);
    for (let t = 0; t < total; t++) {
      if (count >= maxTriangles) { capped += total - t; break; }
      const triangle = [];
      let valid = true;
      for (let k = 0; k < 3; k++) {
        const index = indexed ? indices[t * 3 + k] : t * 3 + k, base = index * 3;
        if (base + 2 >= positions.length) { valid = false; break; }
        const x = positions[base], y = positions[base + 1], z = positions[base + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) { valid = false; break; }
        triangle.push(x, y, z);
      }
      if (!valid || !triangleNormal([triangle[0], triangle[1], triangle[2]],
        [triangle[3], triangle[4], triangle[5]], [triangle[6], triangle[7], triangle[8]])) { skipped++; continue; }
      coords.push(...triangle);
      count++;
    }
  }
  const triangles = Float32Array.from(coords);
  const aabb = new Float32Array(count * 6), centroids = new Float32Array(count * 3);
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[t * 9 + k], b = triangles[t * 9 + 3 + k], c = triangles[t * 9 + 6 + k];
      aabb[t * 6 + k] = Math.min(a, b, c);
      aabb[t * 6 + 3 + k] = Math.max(a, b, c);
      centroids[t * 3 + k] = (a + b + c) / 3;
    }
  }
  const order = Uint32Array.from({length: count}, (_, i) => i), nodes = [];
  const build = (start, end, depth) => {
    const id = nodes.length;
    nodes.push(null);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const cMin = [Infinity, Infinity, Infinity], cMax = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      const t = order[i];
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], aabb[t * 6 + k]); max[k] = Math.max(max[k], aabb[t * 6 + 3 + k]);
        cMin[k] = Math.min(cMin[k], centroids[t * 3 + k]); cMax[k] = Math.max(cMax[k], centroids[t * 3 + k]);
      }
    }
    if (end - start <= leafSize || depth >= maxDepth) { nodes[id] = {min, max, start, count: end - start}; return id; }
    const axis = [0, 1, 2].reduce((best, k) => cMax[k] - cMin[k] > cMax[best] - cMin[best] ? k : best, 0);
    order.subarray(start, end).sort((a, b) => centroids[a * 3 + axis] - centroids[b * 3 + axis]);
    const mid = (start + end) >> 1;
    const left = build(start, mid, depth + 1), right = build(mid, end, depth + 1);
    nodes[id] = {min, max, left, right};
    return id;
  };
  const root = count ? build(0, count, 0) : -1;
  return {triangles, count, aabb, centroids, order, nodes, root, skipped, capped, maxTriangles, leafSize};
}

// Visit triangles whose AABB is within radius of the world-space point.
// Bounded by maxTests; the result reports the work and whether the budget ran out.
export function queryTriangles(collider, point, radius, visit, {maxTests = 200000} = {}) {
  const result = {tests: 0, hits: 0, exhausted: false};
  if (!collider?.count || collider.root < 0 || !vector3(point)) return result;
  const r2 = Math.max(0, radius) ** 2, stack = [collider.root], data = collider.triangles;
  while (stack.length) {
    if (result.tests >= maxTests) { result.exhausted = true; break; }
    const node = collider.nodes[stack.pop()];
    if (!node) continue;
    let distance2 = 0;
    for (let k = 0; k < 3; k++) {
      const value = point[k] < node.min[k] ? node.min[k] - point[k] : point[k] > node.max[k] ? point[k] - node.max[k] : 0;
      distance2 += value * value;
    }
    if (distance2 > r2) continue;
    if (node.left !== undefined) { stack.push(node.left, node.right); continue; }
    for (let i = node.start; i < node.start + node.count; i++) {
      const t = collider.order[i], base = t * 9;
      const a = [data[base], data[base + 1], data[base + 2]];
      const b = [data[base + 3], data[base + 4], data[base + 5]];
      const c = [data[base + 6], data[base + 7], data[base + 8]];
      const closest = closestPointOnTriangle(point, a, b, c);
      result.tests++;
      if ((point[0] - closest[0]) ** 2 + (point[1] - closest[1]) ** 2 + (point[2] - closest[2]) ** 2 <= r2) {
        result.hits++;
        visit(t, closest, a, b, c);
      }
      if (result.tests >= maxTests) { result.exhausted = true; break; }
    }
  }
  return result;
}

// The deepest triangle penetration of a sphere, in the camera's normalized
// space (the collider is world space, so the query is converted with the
// viewport transform). The normal points from the surface to the centre.
export function nearestTriangleOverlap(point, collider, radius, {transform = null, maxTests = 200000, hint = null} = {}) {
  const scale = transform && finite(transform.scale) && transform.scale !== 0 ? transform.scale : 1;
  const center = transform?.center ?? [0, 0, 0];
  const world = point.map((value, i) => value / scale + (center[i] ?? 0));
  const worldRadius = Math.max(0, radius) / Math.abs(scale);
  const toNormalized = value => value.map((x, i) => (x - (center[i] ?? 0)) * scale);
  let best = null;
  const query = queryTriangles(collider, world, worldRadius, (index, closestWorld, a, b, c) => {
    const closest = toNormalized(closestWorld);
    const offset = [point[0] - closest[0], point[1] - closest[1], point[2] - closest[2]];
    const distance = Math.hypot(...offset);
    let normal;
    if (distance > 1e-9) normal = offset.map(value => value / distance);
    else {
      // The centre lies on the surface: use the triangle's own normal, turned
      // towards where the camera came from so the push never goes inward.
      normal = triangleNormal(toNormalized(a), toNormalized(b), toNormalized(c)) ?? [0, 0, 0];
      if (hint) {
        const direction = point.map((value, i) => value - hint[i]);
        if (normal[0] * direction[0] + normal[1] * direction[1] + normal[2] * direction[2] < 0) normal = normal.map(value => -value);
      }
    }
    const depth = radius - distance;
    if (depth > 0 && (!best || depth > best.depth)) best = {index, depth, normal, distance, closest};
  }, {maxTests});
  return {...(best ?? {index: null, depth: 0, normal: null, distance: Infinity, closest: null}),
    tests: query.tests, exhausted: query.exhausted};
}

// Push a point out of triangle geometry along the nearest surface normal.
// Iterations handle corners where one push enters another triangle; maxPush
// bounds the total displacement. Unresolved means the point is still inside
// after the budget, which the caller must treat as blocked (never as "no
// collision").
export function resolveTriangleOverlap(position, collider, radius, {transform = null,
  maxIterations = 8, maxTests = 200000, maxPush = null, hint = null} = {}) {
  let p = vector3(position) ? [...position] : [0, 0, 0], pushed = 0, tests = 0;
  const limit = Number.isFinite(maxPush) && maxPush > 0 ? maxPush : Infinity;
  for (let i = 0; i < maxIterations; i++) {
    const hit = nearestTriangleOverlap(p, collider, radius, {transform,
      maxTests: Math.max(1, maxTests - tests), hint});
    tests += hit.tests;
    // An exhausted query proves nothing: it is treated as unresolved, never
    // as "no overlap".
    if (hit.index === null || !(hit.depth > 0)) return {position: p, resolved: !hit.exhausted, pushed, tests};
    const amount = Math.min(hit.depth + 1e-5, limit - pushed);
    if (!(amount > 0)) return {position: p, resolved: false, pushed, tests};
    let normal = hit.normal;
    if (hit.distance < 1e-6) {
      // The centre lies exactly on the surface and there is no travel hint:
      // try both sides and keep the one that actually leaves the geometry.
      const forward = p.map((value, k) => value + normal[k] * amount);
      const backward = p.map((value, k) => value - normal[k] * amount);
      const f = nearestTriangleOverlap(forward, collider, radius, {transform, maxTests: Math.max(1, maxTests - tests)});
      const b = nearestTriangleOverlap(backward, collider, radius, {transform, maxTests: Math.max(1, maxTests - tests)});
      tests += f.tests + b.tests;
      normal = f.depth <= b.depth ? normal : normal.map(value => -value);
    }
    p = p.map((value, k) => value + normal[k] * amount);
    pushed += amount;
  }
  const hit = nearestTriangleOverlap(p, collider, radius, {transform, maxTests: Math.max(1, maxTests - tests)});
  return {position: p, resolved: !hit.exhausted && (hit.index === null || !(hit.depth > 0)),
    pushed, tests: tests + hit.tests};
}

// Move with box and triangle collision at once: the step is subdivided to at
// most half the collision radius so a fast frame cannot tunnel, each substep
// is pushed out of any volume it entered, and a substep that cannot be
// resolved is only accepted when it reduces the overlap. The camera therefore
// cannot pass through a wall, cannot be trapped by overlapping volumes and
// cannot be displaced beyond the bounded push. Works are reported, not hidden.
export function moveWithProxies(position, delta, {boxes = null, collider = null,
  radius = EXPLORE_DEFAULTS.collisionRadius, triangleRadius = radius, maxStep = .05, transform = null,
  maxIterations = 8, maxTests = 200000, maxPush = null} = {}) {
  const start = vector3(position) ? [...position] : [0, 0, 0];
  const step = vector3(delta) ? delta : [0, 0, 0];
  const stats = {position: start, pushed: 0, tests: 0, blocked: false, resolved: true, exhausted: false};
  const solidBoxes = Array.isArray(boxes) ? boxes.filter(box => box?.min && box?.max) : [];
  const hasTriangles = !!collider?.count;
  if (!solidBoxes.length && !hasTriangles) { stats.position = start.map((value, i) => value + step[i]); return stats; }
  // Subdivide by the SMALLEST skin in use, not by the box radius: a triangle
  // surface is only 0.01 away, so a 0.025 substep could start more than a
  // radius before a thin wall and end more than a radius past it, which the
  // nearest-face push then completed as a crossing (the camera fell through
  // the boss-room floor at the default speed).
  const skin = Math.min(solidBoxes.length ? radius : Infinity, hasTriangles ? triangleRadius : Infinity);
  const limit = Math.max(1e-4, Math.min(maxStep > 0 ? maxStep : .05,
    Number.isFinite(skin) && skin > 0 ? skin / 2 : .025));
  const parts = Math.max(1, Math.ceil(Math.hypot(...step) / limit));
  const chunk = step.map(value => value / parts);
  let p = [...start], budget = maxTests;
  const resolvePoint = (candidate, hint) => {
    let point = candidate, pushed = 0, tests = 0, blocked = false;
    if (solidBoxes.length && insideAnyBox(solidBoxes, point, radius)) {
      const exit = resolveBoxOverlap(point, solidBoxes, radius,
        {maxIterations, maxPush: maxPush ?? Math.max(radius * 4, .1)});
      pushed += exit.pushed; tests += exit.iterations;
      if (exit.resolved) point = exit.position;
      else if (overlapDepth(solidBoxes, exit.position, radius) < overlapDepth(solidBoxes, p, radius) - 1e-9) point = exit.position;
      else blocked = true;
    }
    if (hasTriangles && !blocked) {
      const hit = nearestTriangleOverlap(point, collider, triangleRadius, {transform, hint, maxTests: Math.max(1, budget)});
      tests += hit.tests;
      if (hit.exhausted) blocked = true;
      else if (hit.index !== null && hit.depth > 0) {
        const exit = resolveTriangleOverlap(point, collider, triangleRadius, {transform, hint,
          maxIterations, maxTests: Math.max(1, budget), maxPush: maxPush ?? Math.max(triangleRadius * 4, .1)});
        pushed += exit.pushed; tests += exit.tests;
        if (exit.resolved) point = exit.position;
        else {
          const before = nearestTriangleOverlap(p, collider, triangleRadius, {transform, maxTests: Math.max(1, budget)});
          const after = nearestTriangleOverlap(exit.position, collider, triangleRadius, {transform, maxTests: Math.max(1, budget)});
          tests += before.tests + after.tests;
          if (after.depth < before.depth - 1e-9) point = exit.position;
          else blocked = true;
        }
      }
    }
    return {point, pushed, tests, blocked};
  };
  for (let i = 0; i < parts; i++) {
    const candidate = p.map((value, k) => value + chunk[k]);
    const hint = p.map((value, k) => value - candidate[k]);
    const resolved = resolvePoint(candidate, hint);
    stats.pushed += resolved.pushed;
    stats.tests += resolved.tests;
    budget = Math.max(0, budget - resolved.tests);
    if (!resolved.blocked) p = resolved.point;
    else { stats.blocked = true; stats.resolved = false; }
    if (budget <= 0) { stats.exhausted = true; break; }
  }
  stats.position = p;
  return stats;
}

// Triangle-only convenience wrapper around moveWithProxies.
export function moveWithCollider(position, delta, collider, radius = EXPLORE_DEFAULTS.collisionRadius, options = {}) {
  return moveWithProxies(position, delta, {...options, collider});
}

// Move a loaded world-space AABB into the viewport's normalized space, where
// the free camera lives. The viewport normalizes its geometry with the same
// center/scale, so collision proxies and the camera stay consistent.
export function normalizeBox(box, {center = [0, 0, 0], scale = 1} = {}) {
  if (!box?.min || !box?.max) return null;
  const min = [0, 1, 2].map(i => (Math.min(box.min[i], box.max[i]) - center[i]) * scale);
  const max = [0, 1, 2].map(i => (Math.max(box.min[i], box.max[i]) - center[i]) * scale);
  return {min: min.map((value, i) => Math.min(value, max[i])), max: max.map((value, i) => Math.max(value, min[i]))};
}

export function normalizeBoxes(boxes, transform) {
  return (boxes ?? []).map(box => normalizeBox(box, transform)).filter(Boolean);
}

// World-space AABBs of placed stage instance boxes (each shape carries its
// eight transformed corners). Only proxies that are already loaded are used.
export function boxesFromShapes(shapes = []) {
  const boxes = [];
  for (const shape of shapes ?? []) {
    const corners = shape?.corners;
    if (!Array.isArray(corners) || !corners.length) continue;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    let valid = true;
    for (const corner of corners) {
      if (!vector3(corner)) { valid = false; break; }
      for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], corner[i]); max[i] = Math.max(max[i], corner[i]); }
    }
    if (valid && min.every((value, i) => Number.isFinite(value) && value <= max[i])) boxes.push({min, max});
  }
  return boxes;
}

// AABB of a flat XYZ position array (one loaded mesh), or null when empty.
export function boundsFromPositions(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < (positions?.length ?? 0); i += 3) {
    for (let k = 0; k < 3; k++) {
      const value = positions[i + k];
      if (!Number.isFinite(value)) continue;
      min[k] = Math.min(min[k], value); max[k] = Math.max(max[k], value);
    }
  }
  return Number.isFinite(min[0]) ? {min, max} : null;
}

// Keyboard focus guard: typing in an inspector control must never move the
// camera. Canvas-only listeners already exclude these, but the check lives
// where keys are handled so a delegated listener cannot bypass it.
export function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName ?? "").toUpperCase();
  return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "OPTION";
}

// Text entry is narrower than isEditableTarget: the N and R shortcuts may act
// while a checkbox, radio, range or button has focus, but never while the
// user is typing text (or choosing in a select).
export function isTextEntryTarget(target) {
  if (!target || typeof target !== "object") return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName ?? "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const type = String(target.type ?? "text").toLowerCase();
  return !["checkbox", "radio", "button", "range", "submit", "reset"].includes(type);
}

// ---- Focus framing ----
// Distance that fits a bounding sphere of radius in both the vertical and
// horizontal field of view (renderer.js draws with a 45 degree vertical fov).
export function fitFocusDistance(radius, aspect = 1, {fov = Math.PI / 4, margin = 1.12, min = .35, max = 35} = {}) {
  const halfFov = fov / 2;
  const safeRadius = Math.max(0, finite(radius) ? radius : 0);
  const vertical = safeRadius / Math.sin(halfFov);
  const horizontal = safeRadius / Math.sin(Math.atan(Math.tan(halfFov) * Math.max(aspect, 0.2)));
  return Math.max(min, Math.min(max, Math.max(vertical, horizontal) * margin));
}

// The camera pose that frames a world-space AABB without touching the scene.
// The viewport normalizes geometry by (p - center) * scale, so the target is
// computed in that same space. Orbit keeps its angles and moves its pivot;
// free-fly keeps yaw/pitch and backs away along the view direction.
export function focusPose({bounds, transform = {center: [0, 0, 0], scale: 1}, yaw = 0, pitch = 0,
  mode = CAMERA_MODES.ORBIT, aspect = 1, fov = Math.PI / 4, margin = 1.12} = {}) {
  const normalized = normalizeBox(bounds, transform);
  if (!normalized) return null;
  const center = [0, 1, 2].map(i => (normalized.min[i] + normalized.max[i]) / 2);
  const radius = Math.hypot(...normalized.max.map((value, i) => value - normalized.min[i])) / 2;
  if (!center.every(Number.isFinite) || !Number.isFinite(radius)) return null;
  const distance = fitFocusDistance(radius, aspect, {fov, margin});
  if (mode === CAMERA_MODES.ORBIT) return {mode, center, radius, distance, pan: center, forward: null, position: null};
  const forward = flyForward(yaw, pitch);
  return {mode, center, radius, distance, pan: null, forward,
    position: center.map((value, i) => value - forward[i] * distance)};
}

// ONE authoritative camera-control state. The checkboxes, select and guide
// are painted from this, so the keyboard shortcut and the checkbox can never
// disagree: both change (or read) the ExploreCamera fields only.
export function stageCameraControlState(camera) {
  return {
    mode: camera?.mode ?? CAMERA_MODES.ORBIT,
    speed: camera?.speed ?? EXPLORE_DEFAULTS.speed,
    sensitivity: camera?.sensitivity ?? 1,
    collision: !!camera?.collision,
    noclip: !!camera?.noclip,
    guide: camera?.guideText?.() ?? ""
  };
}

// Paint that state into DOM-like elements (anything with value/checked/
// textContent). Returns the state that was applied.
export function applyStageCameraControls(camera, elements = {}) {
  const state = stageCameraControlState(camera);
  const {mode, speed, look, collision, noclip, guide} = elements;
  if (mode && mode.value !== state.mode) mode.value = state.mode;
  if (speed) speed.value = String(state.speed);
  if (look) look.value = String(state.sensitivity);
  if (collision) collision.checked = state.collision;
  if (noclip) noclip.checked = state.noclip;
  if (guide) guide.textContent = state.guide;
  return state;
}

// Drives the free camera on a ModelViewport. The controller owns the
// keyboard/pointer/wheel input and the movement loop; the viewport keeps
// drawing the scene and its orbit camera is left untouched while exploring.
export class ExploreCamera {
  constructor(viewport, {canvas = viewport?.canvas, windowRef = globalThis.window, shortcutTarget = null} = {}) {
    this.viewport = viewport;
    this.canvas = canvas;
    this.window = windowRef ?? null;
    // A second element (the stage camera panel) whose key events also reach
    // the shortcuts, so N works while a checkbox or slider has focus.
    this.shortcutTarget = shortcutTarget;
    this.mode = CAMERA_MODES.ORBIT;
    this.speed = EXPLORE_DEFAULTS.speed;
    this.sensitivity = 1;
    this.collision = false;
    this.noclip = true;
    this.boxes = [];
    this.collider = null;
    this.geometryError = null;
    this.collisionStats = null;
    this.lastResolve = null;
    this.focusStatus = null;
    this.keys = new Set();
    this.frame = 0;
    this.lastTime = null;
    this.onChange = null;
    this.unbind = [];
    this.bind();
  }

  bind() {
    const canvas = this.canvas;
    if (!canvas?.addEventListener) return;
    const listen = (target, name, handler, options) => {
      if (!target?.addEventListener) return;
      target.addEventListener(name, handler, options);
      this.unbind.push(() => target.removeEventListener?.(name, handler, options));
    };
    listen(canvas, "keydown", event => this.keyDown(event));
    if (this.shortcutTarget && this.shortcutTarget !== canvas)
      listen(this.shortcutTarget, "keydown", event => this.keyDown(event));
    listen(canvas, "keyup", event => this.keys.delete(keyName(event.key)));
    listen(canvas, "blur", () => this.keys.clear());
    listen(canvas, "pointerdown", () => canvas.focus?.());
    listen(canvas, "wheel", event => this.wheel(event), {passive: false});
    // A key released outside the canvas (or a lost window focus) must not stick.
    listen(this.window, "keyup", event => this.keys.delete(keyName(event.key)));
    listen(this.window, "blur", () => this.keys.clear());
  }

  destroy() {
    for (const remove of this.unbind) remove();
    this.unbind = [];
    this.stopLoop();
  }

  emit() { this.onChange?.(this); }

  keyDown(event) {
    const target = event?.target, key = keyName(event?.key);
    // N and R are setting shortcuts: they work from the camera panel's
    // checkboxes, sliders and buttons too, but never while text is typed.
    if (!isTextEntryTarget(target)) {
      if (key === "r") { this.reset(); event?.preventDefault?.(); return true; }
      if (key === "n") { this.setNoclip(!this.noclip); event?.preventDefault?.(); return true; }
    }
    if (isEditableTarget(target)) return false;
    if (!MOVEMENT_KEYS.has(key) && key !== "shift") return false;
    if (this.mode === CAMERA_MODES.ORBIT) return false;
    this.keys.add(key);
    this.startLoop();
    event?.preventDefault?.();
    return true;
  }

  wheel(event) {
    if (this.mode === CAMERA_MODES.ORBIT) return;
    event?.preventDefault?.();
    const delta = Number.isFinite(event?.deltaY) ? event.deltaY : 0;
    if (delta) this.setSpeed(this.speed * Math.exp(-delta * 0.001));
  }

  setMode(mode) {
    const next = mode === CAMERA_MODES.FLY || mode === CAMERA_MODES.WALK ? mode : CAMERA_MODES.ORBIT;
    if (next === this.mode) return this.mode;
    const wasOrbit = this.mode === CAMERA_MODES.ORBIT;
    this.mode = next;
    this.keys.clear();
    this.stopLoop();
    if (next === CAMERA_MODES.ORBIT) this.viewport?.setCameraMode?.(CAMERA_MODES.ORBIT);
    else {
      // Entering exploration starts at the current orbit view. The orbit
      // state itself is never touched, so returning restores the same view.
      if (wasOrbit) this.viewport?.setFlyCamera?.(createFlyState({yaw: this.viewport?.yaw ?? 0,
        pitch: this.viewport?.pitch ?? 0, distance: this.viewport?.distance ?? 4,
        pan: this.viewport?.pan ?? [0, 0, 0]}));
      this.viewport?.setCameraMode?.(next);
      this.viewport?.setFlySensitivity?.(EXPLORE_DEFAULTS.lookSensitivity * this.sensitivity);
    }
    this.emit();
    return this.mode;
  }

  setSpeed(value) {
    const next = Math.round(clamp(Number.isFinite(value) ? value : this.speed,
      EXPLORE_DEFAULTS.minSpeed, EXPLORE_DEFAULTS.maxSpeed) * 100) / 100;
    if (next === this.speed) return this.speed;
    this.speed = next;
    this.emit();
    return this.speed;
  }

  setSensitivity(value) {
    const next = clamp(Number.isFinite(value) ? value : this.sensitivity,
      EXPLORE_DEFAULTS.minSensitivity, EXPLORE_DEFAULTS.maxSensitivity);
    if (next === this.sensitivity) return this.sensitivity;
    this.sensitivity = next;
    this.viewport?.setFlySensitivity?.(EXPLORE_DEFAULTS.lookSensitivity * next);
    this.emit();
    return this.sensitivity;
  }

  setCollision(enabled) {
    const next = !!enabled;
    if (next === this.collision) return this.collision;
    this.collision = next;
    if (this.effectiveCollision()) this.resolveOverlap();
    this.emit();
    return this.collision;
  }

  setNoclip(enabled) {
    const next = !!enabled;
    if (next === this.noclip) return this.noclip;
    this.noclip = next;
    // Turning noclip off inside geometry must not trap the camera: resolve the
    // overlap now (bounded) instead of waiting for the next movement key.
    if (this.effectiveCollision()) this.resolveOverlap();
    this.emit();
    return this.noclip;
  }

  setBoxes(boxes) {
    this.boxes = Array.isArray(boxes) ? boxes.filter(box => box?.min && box?.max) : [];
    this.emit();
    return this.boxes.length;
  }

  // Loaded merged stage geometry as triangle collision surfaces. Built once
  // and bounded; returns the triangle count (0 when nothing was loaded).
  setGeometry(meshes) {
    this.geometryError = null;
    try {
      this.collider = meshes?.length ? buildTriangleCollider(meshes) : null;
    } catch (error) {
      this.collider = null;
      this.geometryError = error?.message ?? String(error);
    }
    this.emit();
    return this.collider?.count ?? 0;
  }

  clearGeometry() { this.collider = null; this.geometryError = null; this.emit(); }

  effectiveCollision() { return this.collision && !this.noclip; }

  // Push the camera out of loaded geometry when collision becomes effective.
  // Bounded by resolveBoxOverlap / resolveTriangleOverlap, and the result is
  // kept so the UI and tests can report how far it moved and whether it is clear.
  resolveOverlap() {
    this.lastResolve = {pushed: 0, resolved: true};
    if (this.mode === CAMERA_MODES.ORBIT || !this.viewport?.fly || !this.effectiveCollision()) return this.lastResolve;
    const transform = this.viewport.box ?? {}, radius = EXPLORE_DEFAULTS.collisionRadius;
    const boxes = normalizeBoxes(this.boxes, transform);
    let position = [...this.viewport.fly.position], pushed = 0, resolved = true;
    if (boxes.length) {
      const exit = resolveBoxOverlap(position, boxes, radius);
      position = exit.position; pushed += exit.pushed; resolved = resolved && exit.resolved;
    }
    if (this.collider?.count) {
      const exit = resolveTriangleOverlap(position, this.collider, EXPLORE_DEFAULTS.triangleRadius, {transform});
      position = exit.position; pushed += exit.pushed; resolved = resolved && exit.resolved;
    }
    if (pushed > 0) this.viewport.setFlyCamera({...this.viewport.fly, position, velocity: [0, 0, 0]});
    this.lastResolve = {pushed, resolved};
    return this.lastResolve;
  }

  guideText() {
    const focus = this.focusStatus ? " · " + this.focusStatus : "";
    if (this.mode === CAMERA_MODES.ORBIT)
      return "Orbit: drag to orbit · scroll to zoom · Shift-drag to pan · double-click to reset." + focus;
    let collision;
    if (this.effectiveCollision()) {
      const boxes = this.boxes.length, triangles = this.collider?.count ?? 0;
      collision = "collision on (" + boxes + " loaded box" + (boxes === 1 ? "" : "es") +
        (triangles ? ", " + triangles + " triangles" : "") + ")";
    } else collision = "noclip";
    return (this.mode === CAMERA_MODES.WALK
      ? "Walk: W A S D move · drag to look · height locked · R reset · N noclip"
      : "Free-fly: W A S D move · Q/E down/up · drag to look · Shift faster · scroll speed · R reset · N noclip")
      + " · " + collision + "." + focus;
  }

  // One movement step. Exposed so tests drive it without animation frames.
  update(dt = 0) {
    if (this.mode === CAMERA_MODES.ORBIT || !this.viewport?.fly) return false;
    // Loaded proxies are world-space; the camera is normalized by the viewport.
    const transform = this.viewport.box ?? {}, collision = this.effectiveCollision();
    const boxes = collision ? normalizeBoxes(this.boxes, transform) : null;
    const stats = {};
    const state = integrateFly(this.viewport.fly, movementAxes(this.keys), {
      dt, speed: this.speed, mode: this.mode, boxes,
      collider: collision ? this.collider : null, colliderTransform: transform,
      triangleRadius: EXPLORE_DEFAULTS.triangleRadius, stats
    });
    this.collisionStats = stats;
    this.viewport.setFlyCamera(state);
    return this.keys.size > 0 || Math.hypot(...state.velocity) > 0.001;
  }

  startLoop() {
    if (this.frame || typeof requestAnimationFrame !== "function") return;
    const step = () => {
      this.frame = 0;
      const now = clockNow();
      const dt = this.lastTime === null ? 0 : Math.min(0.1, (now - this.lastTime) / 1000);
      this.lastTime = now;
      if (this.update(dt)) this.frame = requestAnimationFrame(step);
      else this.lastTime = null;
    };
    this.lastTime = null;
    this.frame = requestAnimationFrame(step);
  }

  stopLoop() {
    if (this.frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.lastTime = null;
  }

  reset() {
    this.keys.clear();
    this.stopLoop();
    this.viewport?.reset?.();
    this.emit();
  }

  // Frame the current selection, or an explicit world-space AABB. A failed
  // resolution is reported in the guide text instead of pretending success.
  focus(bounds = null) {
    const ok = bounds ? this.viewport?.focusBounds?.(bounds) ?? false : this.viewport?.focusCamera?.() ?? false;
    this.focusStatus = ok ? null : "Focus: the selected object has no resolvable bounds.";
    this.emit();
    return !!ok;
  }
}
