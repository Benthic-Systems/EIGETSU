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
// Collision is optional and only ever uses proxies that are already loaded
// (the placed instance AABBs / LocalMinMax boxes of the stage view); there is
// no physics engine. Noclip disables it.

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
  collisionRadius: 0.05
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
  collide = true} = {}) {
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
  if (collide && Array.isArray(boxes) && boxes.length) position = moveWithCollision(current.position, delta, boxes, radius);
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

// Slide along the loaded stage AABBs: each axis is tried alone, so a blocked
// axis never cancels the others, and the step is subdivided so a fast frame
// cannot tunnel through a thin box. When the camera already starts inside a
// box (for example it was placed in a wall) the step is not collided, so it
// can always escape instead of being trapped.
export function moveWithCollision(position, delta, boxes, radius = 0, maxStep = .1) {
  const start = vector3(position) ? position : [0, 0, 0];
  const step = vector3(delta) ? delta : [0, 0, 0];
  if (!boxes?.length || insideAnyBox(boxes, start, radius)) return start.map((value, i) => value + step[i]);
  const next = [...start], limit = maxStep > 0 && Number.isFinite(maxStep) ? maxStep : Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const total = step[axis];
    if (!total) continue;
    const count = limit === Infinity ? 1 : Math.max(1, Math.ceil(Math.abs(total) / limit));
    const chunk = total / count;
    for (let i = 0; i < count; i++) {
      const candidate = [...next];
      candidate[axis] += chunk;
      if (insideAnyBox(boxes, candidate, radius)) break;
      next[axis] = candidate[axis];
    }
  }
  return next;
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

// Drives the free camera on a ModelViewport. The controller owns the
// keyboard/pointer/wheel input and the movement loop; the viewport keeps
// drawing the scene and its orbit camera is left untouched while exploring.
export class ExploreCamera {
  constructor(viewport, {canvas = viewport?.canvas, windowRef = globalThis.window} = {}) {
    this.viewport = viewport;
    this.canvas = canvas;
    this.window = windowRef ?? null;
    this.mode = CAMERA_MODES.ORBIT;
    this.speed = EXPLORE_DEFAULTS.speed;
    this.sensitivity = 1;
    this.collision = false;
    this.noclip = true;
    this.boxes = [];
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
    if (isEditableTarget(event?.target)) return false;
    const key = keyName(event?.key);
    if (key === "r") { this.reset(); event?.preventDefault?.(); return true; }
    if (key === "n") { this.setNoclip(!this.noclip); event?.preventDefault?.(); return true; }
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

  setCollision(enabled) { this.collision = !!enabled; this.emit(); return this.collision; }
  setNoclip(enabled) { this.noclip = !!enabled; this.emit(); return this.noclip; }

  setBoxes(boxes) {
    this.boxes = Array.isArray(boxes) ? boxes.filter(box => box?.min && box?.max) : [];
    this.emit();
    return this.boxes.length;
  }

  effectiveCollision() { return this.collision && !this.noclip; }

  guideText() {
    if (this.mode === CAMERA_MODES.ORBIT)
      return "Orbit: drag to orbit · scroll to zoom · Shift-drag to pan · double-click to reset.";
    const collision = this.effectiveCollision()
      ? "collision on (" + this.boxes.length + " loaded box" + (this.boxes.length === 1 ? "" : "es") + ")"
      : "noclip";
    return (this.mode === CAMERA_MODES.WALK
      ? "Walk: W A S D move · drag to look · height locked · R reset · N noclip"
      : "Free-fly: W A S D move · Q/E down/up · drag to look · Shift faster · scroll speed · R reset · N noclip")
      + " · " + collision + ".";
  }

  // One movement step. Exposed so tests drive it without animation frames.
  update(dt = 0) {
    if (this.mode === CAMERA_MODES.ORBIT || !this.viewport?.fly) return false;
    // Loaded proxies are world-space; the camera is normalized by the viewport.
    const boxes = this.effectiveCollision() ? normalizeBoxes(this.boxes, this.viewport.box ?? {}) : null;
    const state = integrateFly(this.viewport.fly, movementAxes(this.keys), {
      dt, speed: this.speed, mode: this.mode, boxes
    });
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

  focus() { return this.viewport?.focusCamera?.() ?? false; }
}
