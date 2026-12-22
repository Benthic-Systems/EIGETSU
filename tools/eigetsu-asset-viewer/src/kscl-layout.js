// SPDX-License-Identifier: GPL-3.0-only
// 2D layout math for KSCL node trees. Read-only over the parsed data.
//
// Evidence (from the KSCL node-grammar research, 319 files):
// - The preorder tree, explicit parent pointer, [10] (w, h), [1]/[2] offsets,
//   [6]/[7] sin/cos and [8]/[9] scale are Verified or Strongly supported.
// - [11].lo is a 3x3 anchor grid enum (Strongly supported; 0x1111 = center).
//   Which nibble is x vs y, and exactly how the anchor offsets the rect, are
//   Hypothesis.
// - y-up rests on naming evidence (Strongly supported, not proven).
// - The exact composition of offsets with parent rotation/scale is Hypothesis.
// Nothing here changes the parser's values; non-finite floats fall back to the
// identity so one corrupt word cannot blank the whole preview.

export const KSCL_FALLBACK_VIEWPORT = [1920, 1080];
export const KSCL_ANCHOR_DEFAULT = 0x1111;
export const KSCL_MODES = ["raw", "composed"];

function finite(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

// [11].lo as a 3x3 grid. The high nibble is read as x and the low nibble as y
// (nibble order is Unknown), 0/1/2 map to the low/middle/high edge and any other
// nibble value stays at the center. Fractions are in the box's y-up space.
export function anchorGrid(code) {
  const value = Number.isInteger(code) && code >= 0 && code <= 0xffff ? code : KSCL_ANCHOR_DEFAULT;
  const byte = value & 0xff;
  return {code: value, x: gridFraction((byte >> 4) & 0xf), y: gridFraction(byte & 0xf)};
}
function gridFraction(nibble) {
  return nibble === 0 ? 0 : nibble === 2 ? 1 : 0.5;
}

// Sanitized per-node fields used by the layout. The sin/cos pair is normalized
// to a unit rotation (the corpus satisfies sin^2+cos^2 = 1 in 346/346 non-zero
// cases); a zero pair falls back to the identity.
export function nodeLayoutFields(node) {
  const size = Array.isArray(node?.size) && node.size.length === 2 ? node.size : null;
  const offset = Array.isArray(node?.offset) ? node.offset : [];
  const scale = Array.isArray(node?.scale) ? node.scale : [];
  const rotation = node?.rotation ?? {};
  let sin = finite(rotation.sin, 0), cos = finite(rotation.cos, 1);
  const length = Math.hypot(sin, cos);
  if (length > 1e-9) { sin /= length; cos /= length; } else { sin = 0; cos = 1; }
  return {
    width: size ? Math.max(0, finite(size[0], 0)) : 0,
    height: size ? Math.max(0, finite(size[1], 0)) : 0,
    offsetX: finite(offset[0], 0), offsetY: finite(offset[1], 0),
    sin, cos, angle: Math.atan2(sin, cos),
    scaleX: finite(scale[0], 1), scaleY: finite(scale[1], 1),
    anchor: anchorGrid(node?.anchorCode)
  };
}

function normalizeAngle(angle) {
  const turn = Math.PI * 2;
  let value = angle % turn;
  if (value > Math.PI) value -= turn;
  if (value <= -Math.PI) value += turn;
  return value;
}

// Lay a preorder node list out in the centered, y-up screen space.
//
// Raw mode: anchor = parent anchor + stored [1]/[2], box = stored [10] size;
// rotation and scale are only reported per node.
// Composed mode (Hypothesis): the stored offset is scaled by the parent's
// cumulative [8]/[9] and rotated by its cumulative [6]/[7]; rotation and scale
// accumulate down the chain and the box is [10] times the cumulative scale
// (the node's own scale included).
//
// Each entry: {index, name, depth, childCount, anchor, box, anchorFraction,
// anchorCode, offset, rotation, scale}. Box x/y is the low corner (left,
// bottom) in y-up space; width/height are never negative.
export function layoutKSCL(nodes, {mode = "raw"} = {}) {
  const resolved = mode === "composed" ? "composed" : "raw";
  const list = Array.isArray(nodes) ? nodes : [];
  const entries = [];
  const stack = [];
  let rootWidth = null, rootHeight = null;
  for (const node of list) {
    while (stack.length && stack[stack.length - 1].remaining <= 0) stack.pop();
    const parent = stack.length ? stack[stack.length - 1].entry : null;
    const fields = nodeLayoutFields(node);
    const depth = parent ? parent.depth + 1 : 0;
    let anchorX = 0, anchorY = 0, angle = fields.angle, scaleX = 1, scaleY = 1;
    if (!parent) {
      rootWidth = fields.width || null;
      rootHeight = fields.height || null;
      if (resolved === "composed") { scaleX = fields.scaleX; scaleY = fields.scaleY; }
    } else if (resolved === "composed") {
      const sx = fields.offsetX * parent.scale.x, sy = fields.offsetY * parent.scale.y;
      anchorX = parent.anchor.x + sx * parent.rotation.cos - sy * parent.rotation.sin;
      anchorY = parent.anchor.y + sx * parent.rotation.sin + sy * parent.rotation.cos;
      angle = normalizeAngle(parent.rotation.angle + fields.angle);
      scaleX = parent.scale.x * fields.scaleX;
      scaleY = parent.scale.y * fields.scaleY;
    } else {
      anchorX = parent.anchor.x + fields.offsetX;
      anchorY = parent.anchor.y + fields.offsetY;
    }
    const width = resolved === "composed" ? fields.width * Math.abs(scaleX) : fields.width;
    const height = resolved === "composed" ? fields.height * Math.abs(scaleY) : fields.height;
    const entry = {
      index: entries.length, name: node?.name ?? null, depth,
      childCount: Math.max(0, Math.floor(finite(node?.childCount, 0))),
      anchor: {x: anchorX, y: anchorY},
      box: {x: anchorX - fields.anchor.x * width, y: anchorY - fields.anchor.y * height, width, height},
      anchorFraction: {x: fields.anchor.x, y: fields.anchor.y},
      anchorCode: fields.anchor.code,
      offset: {x: fields.offsetX, y: fields.offsetY},
      rotation: {sin: Math.sin(angle), cos: Math.cos(angle), angle},
      scale: {x: scaleX, y: scaleY}
    };
    entries.push(entry);
    stack.push({entry, remaining: entry.childCount});
  }
  const viewport = {
    width: rootWidth && rootWidth > 0 ? rootWidth : KSCL_FALLBACK_VIEWPORT[0],
    height: rootHeight && rootHeight > 0 ? rootHeight : KSCL_FALLBACK_VIEWPORT[1]
  };
  let bounds = {minX: 0, minY: 0, maxX: 0, maxY: 0};
  if (entries.length) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const entry of entries) {
      minX = Math.min(minX, entry.box.x); minY = Math.min(minY, entry.box.y);
      maxX = Math.max(maxX, entry.box.x + entry.box.width); maxY = Math.max(maxY, entry.box.y + entry.box.height);
    }
    bounds = {minX, minY, maxX, maxY};
  }
  return {mode: resolved, viewport, entries, bounds};
}
