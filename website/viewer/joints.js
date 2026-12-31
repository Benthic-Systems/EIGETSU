// SPDX-License-Identifier: GPL-3.0-only
// Display-only helpers for the G1M joint panel. World transforms and skinning
// stay in renderer.js; this module only orders and annotates the bind skeleton.

export const JOINT_ROW_LIMIT = 4096;
export const JOINT_DEPTH_LIMIT = 64;

// A G1MS mapping table is global -> local. Reverse it so each local joint can
// report the global ID that references it. 0xFFFF and out-of-range entries are
// holes, and a local joint referenced twice keeps its lowest global ID.
function reverseMapping(mapping, jointCount) {
  const global = new Array(jointCount).fill(null);
  const table = mapping && typeof mapping.length === "number" ? mapping : [];
  for (let g = 0; g < table.length; g++) {
    const local = table[g];
    if (!Number.isInteger(local) || local < 0 || local >= jointCount) continue;
    if (global[local] === null) global[local] = g;
  }
  return global;
}

function vector(value, length) {
  const out = new Array(length);
  for (let i = 0; i < length; i++) {
    const n = value?.[i];
    out[i] = typeof n === "number" ? n : 0;
  }
  return out;
}

// Exact lookup over the decoded IDs a row already carries; joints have no
// decoded names, so there is no text matching. A bare number matches the local
// or the global ID. Returns null for an empty query and undefined for a query
// that is not one of these forms.
export function jointMatcher(query) {
  const text = String(query ?? "").trim().toLowerCase();
  if (!text) return null;
  if (text === "root") return row => row.parent === null;
  if (text === "unmapped") return row => row.globalId === null;
  const match = /^(#|g|parent\s*#?)?\s*(\d+)$/.exec(text);
  if (!match) return undefined;
  const id = Number(match[2]);
  if (!match[1]) return row => row.index === id || row.globalId === id;
  if (match[1] === "#") return row => row.index === id;
  if (match[1] === "g") return row => row.globalId === id;
  return row => row.parent === id;
}

// Parent-first joint rows with hierarchy depth and bind TRS. Parents that are
// negative, out of range, non-integer or the joint itself become roots, and a
// parent cycle is walked once from its lowest index, so malformed skeletons
// stay finite. Rows are capped by `limit` and depths by `depthLimit`.
export function jointRows(skeleton, options = {}) {
  const limit = Number.isInteger(options.limit) && options.limit >= 0 ? options.limit : JOINT_ROW_LIMIT;
  const depthLimit = Number.isInteger(options.depthLimit) && options.depthLimit >= 0 ? options.depthLimit : JOINT_DEPTH_LIMIT;
  const joints = Array.isArray(skeleton?.joints) ? skeleton.joints : [];
  const total = joints.length;
  const globalIds = reverseMapping(skeleton?.mapping, total);

  const parents = joints.map((joint, index) => {
    const parent = joint?.parent;
    return Number.isInteger(parent) && parent >= 0 && parent < total && parent !== index ? parent : null;
  });
  const children = Array.from({length: total}, () => []);
  const roots = [];
  for (let index = 0; index < total; index++) {
    const parent = parents[index];
    if (parent === null) roots.push(index);
    else children[parent].push(index);
  }

  const order = [], depths = new Array(total), seen = new Uint8Array(total);
  const walk = start => {
    const stack = [[start, 0]];
    while (stack.length) {
      const [index, depth] = stack.pop();
      if (seen[index]) continue;
      seen[index] = 1;
      depths[index] = Math.min(depth, depthLimit);
      order.push(index);
      const kids = children[index];
      for (let k = kids.length - 1; k >= 0; k--) stack.push([kids[k], depth + 1]);
    }
  };
  for (const root of roots) walk(root);
  // Joints that sit only in a parent cycle are unreachable from any root.
  for (let index = 0; index < total; index++) if (!seen[index]) walk(index);

  const rows = order.slice(0, limit).map(index => ({
    index,
    globalId: globalIds[index],
    parent: parents[index],
    depth: depths[index],
    translation: vector(joints[index]?.translation, 3),
    rotation: vector(joints[index]?.rotation, 4),
    scale: vector(joints[index]?.scale, 3)
  }));
  return {rows, truncated: rows.length < total, total};
}