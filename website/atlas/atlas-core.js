// SPDX-License-Identifier: GPL-3.0-only
// Pure graph functions for the Character Atlas: integrity, focus constellation
// layout, label text and local file-name matching. No DOM, so Node can test it.

import { CLOSENESS, GROUPS, MARKS } from "./atlas-data.js";

export function validateAtlas({ characters, relationships, sources, routes, types, focus }) {
  const errors = [];
  const ids = new Set();
  for (const c of characters) {
    if (!/^[a-z][a-z0-9-]*$/.test(c.id)) errors.push(`bad character id ${c.id}`);
    if (ids.has(c.id)) errors.push(`duplicate character ${c.id}`);
    ids.add(c.id);
    for (const field of ["name", "role", "kind", "initials"]) if (!c[field]) errors.push(`${c.id} lacks ${field}`);
    if (!groupOf(c)) errors.push(`${c.id} has unknown kind ${c.kind}`);
    if (c.also && !Object.hasOwn(MARKS, c.also)) errors.push(`${c.id} has unknown mark ${c.also}`);
  }
  if (!ids.has(focus)) errors.push(`unknown focus ${focus}`);
  const edgeIds = new Set();
  const seen = new Set();
  for (const e of relationships) {
    if (edgeIds.has(e.id)) errors.push(`duplicate relationship ${e.id}`);
    edgeIds.add(e.id);
    for (const end of [e.a, e.b]) if (!ids.has(end)) errors.push(`${e.id} names unknown character ${end}`);
    if (e.a === e.b) errors.push(`${e.id} is a self link`);
    if (!Object.hasOwn(types, e.type)) errors.push(`${e.id} has unknown type ${e.type}`);
    if (e.route && e.dlc) errors.push(`${e.id} has both a route and a DLC`);
    for (const route of routesOf(e)) if (!Object.hasOwn(routes, route)) errors.push(`${e.id} has unknown route ${route}`);
    if (e.dlc !== undefined && ![1, 2, 3].includes(e.dlc)) errors.push(`${e.id} has unknown DLC ${e.dlc}`);
    if (e.close !== undefined && ![1, 2, 3].includes(e.close)) errors.push(`${e.id} has unknown closeness ${e.close}`);
    if (e.makeshift !== undefined && (typeof e.makeshift !== "boolean" || e.type !== "contract")) errors.push(`${e.id} has a makeshift flag off a contract`);
    if (e.caveat !== undefined && !e.caveat) errors.push(`${e.id} has an empty caveat`);
    if (!e.label || !e.note) errors.push(`${e.id} lacks a label or note`);
    if (!e.sources?.length || e.sources.some(s => !Object.hasOwn(sources, s))) errors.push(`${e.id} lacks a known source`);
    if (Boolean(e.where) !== Boolean(e.sources?.includes("game-text"))) errors.push(`${e.id} needs a scene with in-game text, and only then`);
    for (const route of e.route ? routesOf(e) : [""]) {
      const key = [[e.a, e.b].sort().join("|"), route, e.type].join("|");
      if (seen.has(key)) errors.push(`${e.id} repeats a pair in the same scope`);
      seen.add(key);
    }
  }
  // Everyone must be reachable without choosing an ending.
  const reached = distances(characters, onRoute(relationships, null), focus);
  for (const id of ids) if (!reached.has(id)) errors.push(`${id} is not connected`);
  return errors;
}

export function distances(characters, relationships, focus) {
  const next = new Map(characters.map(c => [c.id, []]));
  for (const e of relationships) { next.get(e.a)?.push(e.b); next.get(e.b)?.push(e.a); }
  const result = new Map([[focus, 0]]);
  const queue = [focus];
  for (let i = 0; i < queue.length; i++) {
    for (const id of next.get(queue[i]) ?? []) {
      if (result.has(id)) continue;
      result.set(id, result.get(queue[i]) + 1);
      queue.push(id);
    }
  }
  return result;
}

export const routesOf = edge => edge.route ? [edge.route].flat() : [];

// What one view shows: everything shared, and the chosen ending's own links.
// Endings exclude each other, so no view ever mixes them.
export const onRoute = (relationships, route) => relationships.filter(e => !e.route || routesOf(e).includes(route));

export function scopeText(edge, routes) {
  if (edge.route) return routesOf(edge).map(route => routes[route]).join(", ");
  return edge.dlc ? `DLC ${edge.dlc}` : "";
}

// Broad bands, never an exact order: the nearest link between the two counts,
// and a link that holds on one route or in one DLC only counts one band lower.
export function closeness(edge) {
  return edge.close ?? Math.min(3, CLOSENESS[edge.type] + (edge.route || edge.dlc ? 1 : 0));
}

export const groupOf = c => Object.keys(GROUPS).find(group => GROUPS[group].kinds.includes(c.kind));
export const markOf = c => c.also ?? (Object.hasOwn(MARKS, c.kind) ? c.kind : null);

// The original seven pairs: contracts that hold on every route.
export function partners(relationships) {
  const pairs = new Map();
  for (const e of relationships) if (e.type === "contract" && !e.route && !e.dlc) pairs.set(e.a, e.b).set(e.b, e.a);
  return pairs;
}

// The seven displayed Master/Servant dyads, with the contract that joins them.
export function dyads(relationships) {
  const order = new Map();
  const found = [];
  for (const e of relationships) {
    if (e.type !== "contract" || e.route || e.dlc) continue;
    if (!order.has(e.a)) order.set(e.a, found.length);
    found.push({ a: e.a, b: e.b, edge: e });
  }
  return found.sort((m, n) => order.get(m.a) - order.get(n.a));
}

const TURN = 2 * Math.PI;
const MIN_ARC = 152;          // generous space between neighbours on a closeness ring
const BAND_BASE = [0, 196, 320, 448];
const RING_GAP = 148;
const CONTEXT_GAP = 136;
const CONTEXT_ARC = 140;
const MAX_CONTEXT = 12;
const EDGE_CLEAR = 58;        // keep a focus link clear of unmarked discs
// The sizes below mirror atlas.css: focus, direct neighbour, one-hop context.
// A node occupies its portrait disc and the name strip beneath it.
const SIZES = {
  0: { radius: 48, labelHalf: 80, labelHeight: 26 },
  1: { radius: 30, labelHalf: 70, labelHeight: 22 },
  2: { radius: 24, labelHalf: 56, labelHeight: 18 },
};
export const LOW_DEGREE = 3;

// How far two placed nodes (discs plus name strips beneath them) crowd each other.
function boxGap(ax, ay, ahw, top, bottom, bx, by, bhw, btop, bbottom, margin) {
  const ox = Math.min(ax + ahw, bx + bhw) - Math.max(ax - ahw, bx - bhw);
  const oy = Math.min(bottom, bbottom) - Math.max(top, btop);
  if (ox > -margin && oy > -margin) return Math.max(0, ox + margin) * Math.max(0, oy + margin);
  return 0;
}
function discStripGap(cx, cy, r, x, hw, top, bottom) {
  const nx = Math.max(x - hw, Math.min(cx, x + hw));
  const ny = Math.max(top, Math.min(cy, bottom));
  return Math.hypot(cx - nx, cy - ny) - r;
}
function crowding(a, b) {
  const sa = SIZES[a.level], sb = SIZES[b.level];
  let cost = 0;
  const discs = Math.hypot(a.x - b.x, a.y - b.y) - sa.radius - sb.radius;
  if (discs < 28) cost += (28 - discs) ** 2 * 14;
  const gapA = discStripGap(b.x, b.y, sb.radius, a.x, sa.labelHalf, a.y + sa.radius, a.y + sa.radius + sa.labelHeight);
  if (gapA < 12) cost += (12 - gapA) ** 2 * 16;
  const gapB = discStripGap(a.x, a.y, sa.radius, b.x, sb.labelHalf, b.y + sb.radius, b.y + sb.radius + sb.labelHeight);
  if (gapB < 12) cost += (12 - gapB) ** 2 * 16;
  const strips = boxGap(
    a.x, a.y, sa.labelHalf, a.y + sa.radius, a.y + sa.radius + sa.labelHeight,
    b.x, b.y, sb.labelHalf, b.y + sb.radius, b.y + sb.radius + sb.labelHeight, 10,
  );
  if (strips) cost += strips * 2.2;
  return cost;
}

// The focus constellation: the focused character and their direct neighbours,
// on concentric rings by closeness. A focus with at most LOW_DEGREE direct
// links also receives a muted outer ring of one-hop context (characters beyond
// the direct links), so the stage does not read as empty. The result is
// deterministic and covers only characters whose position is returned.
export function constellationLayout(characters, relationships, focus, { aspect = 1.5, contextLimit = MAX_CONTEXT } = {}) {
  const id = new Map(characters.map((c, i) => [c.id, c]));
  const index = new Map(characters.map((c, i) => [c.id, i]));
  const groups = Object.keys(GROUPS);
  const rank = key => {
    const c = id.get(key);
    return c ? groups.indexOf(groupOf(c)) : groups.length;
  };
  const sortIds = ids => [...ids].sort((m, n) => rank(m) - rank(n) || (index.get(m) ?? 0) - (index.get(n) ?? 0));

  const adjacency = new Map(characters.map(c => [c.id, []]));
  for (const e of relationships) {
    if (!id.has(e.a) || !id.has(e.b)) continue;
    adjacency.get(e.a).push(e);
    adjacency.get(e.b).push(e);
  }

  // Each neighbour takes the closest band among its links to the focus.
  const direct = new Map();
  for (const e of adjacency.get(focus) ?? []) {
    const other = e.a === focus ? e.b : e.a;
    if (other === focus || !id.has(other)) continue;
    const band = closeness(e);
    direct.set(other, Math.min(direct.get(other) ?? 3, band));
  }

  const buckets = new Map([1, 2, 3].map(band => [band, []]));
  for (const key of sortIds(direct.keys())) buckets.get(direct.get(key)).push(key);
  const present = [1, 2, 3].filter(band => buckets.get(band).length);

  // A gentle elliptical stretch keeps inner bands nearer than outer bands at
  // every aspect ratio, while still using the width of a full-page canvas.
  const root = Math.max(0.95, Math.min(1.22, 1 + (Math.max(0.72, Math.min(2.2, aspect)) - 1) * 0.18));
  const stretchX = root, stretchY = 1 / root;
  const at = (angle, radius) => ({ x: Math.sin(angle) * radius * stretchX, y: -Math.cos(angle) * radius * stretchY });

  const radii = new Map();
  let reach = 0;
  for (const band of present) {
    const count = buckets.get(band).length;
    const fit = (count * MIN_ARC) / TURN;
    const radius = Math.max(BAND_BASE[band], fit, reach ? reach + RING_GAP : 0);
    radii.set(band, radius);
    reach = radius;
  }

  // Place each ring at the rotation that keeps names clear of each other and
  // the focus-to-ring links clearest of the portraits already placed inside.
  const placed = [{ key: focus, x: 0, y: 0, level: 0 }];
  const position = new Map([[focus, { x: 0, y: 0 }]]);
  const band = new Map();
  const level = new Map([[focus, 0]]);
  const placeRing = (ids, radius, ringLevel = 1) => {
    const count = ids.length;
    let best = null;
    for (let step = 0; step < 72; step++) {
      const start = (step / 72) * TURN;
      const points = ids.map((key, i) => ({ key, level: ringLevel, ...at(start + (i * TURN) / count, radius) }));
      let cost = 0;
      for (let i = 0; i < points.length; i++) {
        const point = points[i];
        for (const other of placed) {
          cost += crowding(point, other);
          if (ringLevel !== 1) continue;
          const length2 = point.x * point.x + point.y * point.y || 1;
          const t = Math.max(0, Math.min(1, (other.x * point.x + other.y * point.y) / length2));
          const gap = Math.hypot(point.x * t - other.x, point.y * t - other.y);
          if (gap < EDGE_CLEAR) cost += (EDGE_CLEAR - gap) ** 2 * 8;
        }
        for (let j = i + 1; j < points.length; j++) cost += crowding(point, points[j]);
      }
      if (!best || cost < best.cost - 1e-6) best = { cost, points };
    }
    for (const point of best.points) {
      position.set(point.key, { x: point.x, y: point.y });
      placed.push(point);
    }
  };
  for (const bandNumber of present) {
    const ids = buckets.get(bandNumber);
    for (const key of ids) { band.set(key, bandNumber); level.set(key, 1); }
    placeRing(ids, radii.get(bandNumber), 1);
  }

  // A sparse focus would leave an empty canvas: show one-hop context, muted.
  let context = [];
  if (direct.size <= LOW_DEGREE) {
    const second = new Map();
    for (const key of direct.keys()) for (const e of adjacency.get(key) ?? []) {
      const other = e.a === key ? e.b : e.a;
      if (other === focus || direct.has(other) || !id.has(other)) continue;
      second.set(other, (second.get(other) ?? 0) + 1);
    }
    const ordered = [...second.keys()].sort((m, n) => second.get(n) - second.get(m) || rank(m) - rank(n) || index.get(m) - index.get(n));
    // Keep the busiest bridges first; ties already fall back to cast order.
    context = ordered.slice(0, Math.max(0, contextLimit));
  }
  let contextRadius = 0;
  if (context.length) {
    const fit = (context.length * CONTEXT_ARC) / TURN;
    contextRadius = Math.max(reach ? reach + CONTEXT_GAP : CONTEXT_GAP, fit, 280);
    let best = null;
    for (let step = 0; step < 72; step++) {
      const start = (step / 72) * TURN;
      const points = context.map((key, i) => ({ key, level: 2, ...at(start + (i * TURN) / context.length, contextRadius) }));
      let cost = 0;
      for (let i = 0; i < points.length; i++) {
        for (const other of placed) cost += crowding(points[i], other);
        for (let j = i + 1; j < points.length; j++) cost += crowding(points[i], points[j]);
      }
      if (!best || cost < best.cost - 1e-6) best = { cost, points };
    }
    for (const point of best.points) {
      position.set(point.key, { x: point.x, y: point.y });
      level.set(point.key, 2);
    }
    reach = Math.max(reach, contextRadius);
  }

  const directOrder = present.flatMap(bandNumber => buckets.get(bandNumber));
  const rings = present.map(bandNumber => ({
    band: bandNumber, radius: radii.get(bandNumber), count: buckets.get(bandNumber).length,
  }));
  return {
    position, level, band, rings, context, contextRadius,
    direct: directOrder, stretchX, stretchY, at, reach, focus,
  };
}

function span(x, y) { return Math.sqrt(x * x + y * y); }

// ---- Lines --------------------------------------------------------------
// A positive bend bows the line away from the centre of the graph.
export function bow(p, q, bend) {
  const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
  const length = span(q.x - p.x, q.y - p.y) || 1;
  let nx = -(q.y - p.y) / length, ny = (q.x - p.x) / length;
  const outward = nx * mx + ny * my;
  if (outward < -0.001 || (Math.abs(outward) <= 0.001 && nx + ny / 2 < 0)) { nx = -nx; ny = -ny; }
  return { p, q, c: { x: mx + nx * bend * 2, y: my + ny * bend * 2 } };
}
export const pointAt = ({ p, q, c }, t) => ({
  x: (1 - t) ** 2 * p.x + 2 * t * (1 - t) * c.x + t * t * q.x,
  y: (1 - t) ** 2 * p.y + 2 * t * (1 - t) * c.y + t * t * q.y,
});
const affine = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
function splitCurve(line, t) {
  const a = affine(line.p, line.c, t), b = affine(line.c, line.q, t), mid = affine(a, b, t);
  return { left: { p: line.p, c: a, q: mid }, right: { p: mid, c: b, q: line.q } };
}
// Trim a quadratic curve away from both portrait discs, so the arrowhead at
// the far end is actually visible rather than hidden under a button.
export function trimCurve(line, startPad = 0, endPad = 0) {
  const { p, q } = line;
  const distance = point => span(point.x - p.x, point.y - p.y);
  const toEnd = point => span(point.x - q.x, point.y - q.y);
  const straight = span(q.x - p.x, q.y - p.y);
  if (straight <= startPad + endPad + 1) return { ...line, empty: true };
  let lo = 0, hi = 0.5;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (distance(pointAt(line, mid)) < startPad) lo = mid; else hi = mid;
  }
  const t0 = hi;
  lo = t0; hi = 1;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (toEnd(pointAt(line, mid)) > endPad) lo = mid; else hi = mid;
  }
  const t1 = lo;
  if (t1 <= t0 + 0.02) return { ...line, empty: true };
  const right = splitCurve(line, t0).right;
  const sub = splitCurve(right, (t1 - t0) / (1 - t0)).left;
  return { ...sub, empty: false };
}

// How deeply a line runs into the portrait discs of uninvolved characters.
export function obstruction(edge, bend, position, radius = 34) {
  if (!position.has(edge.a) || !position.has(edge.b)) return 0;
  const line = bow(position.get(edge.a), position.get(edge.b), bend);
  let sum = 0;
  for (const [id, o] of position) {
    if (id === edge.a || id === edge.b) continue;
    const reach = o.x === 0 && o.y === 0 ? radius + 20 : radius;
    let nearest = Infinity;
    for (let i = 1; i < 40; i++) {
      const at = pointAt(line, i / 40);
      nearest = Math.min(nearest, span(at.x - o.x, at.y - o.y));
    }
    sum += Math.max(0, reach - nearest);
  }
  return sum;
}

// The gentlest curve that clears everyone else. Two relationships between the
// same pair always bow apart, and the shift stays modest so links never read
// as detours through a third character.
export function chooseBends(relationships, position) {
  const pairs = new Map();
  for (const e of relationships) {
    if (!position.has(e.a) || !position.has(e.b)) continue;
    const key = [e.a, e.b].sort().join("|");
    pairs.set(key, [...(pairs.get(key) ?? []), e]);
  }
  const bends = new Map();
  for (const group of pairs.values()) {
    const shifts = [0, 10, -10, 20, -20, 30, -30, 42, -42, 56, -56, 72, -72, 90, -90, 112, -112];
    const offset = i => group.length > 1 ? (i ? 14 : -14) : 0;
    let best = null;
    for (const shift of shifts) {
      const cost = group.reduce((sum, e, i) => sum + obstruction(e, shift + offset(i), position), 0) + Math.abs(shift) * 0.02;
      if (!best || cost < best.cost) best = { cost, shift };
    }
    group.forEach((e, i) => bends.set(e.id, best.shift + offset(i)));
  }
  return bends;
}

// ---- Local portraits ----------------------------------------------------
export const IMAGE_NAME = /\.(?:png|jpe?g|webp|avif)$/i;

export const fileKey = value => value.normalize("NFKD").toLowerCase().replace(IMAGE_NAME, "").replace(/[^a-z0-9]+/g, "");

// File names resolve by exact id, name or alias only. A name that fits two
// characters (for example "Miyamoto Musashi") is reported, never guessed.
export function matchPortraits(characters, names) {
  const owners = new Map();
  for (const c of characters) {
    for (const key of new Set([c.id, c.name, ...c.aliases].map(fileKey))) {
      if (!owners.has(key)) owners.set(key, new Set());
      owners.get(key).add(c.id);
    }
  }
  const matched = new Map();
  const ambiguous = [];
  for (const name of names) {
    if (!IMAGE_NAME.test(name)) continue;
    const found = owners.get(fileKey(name));
    if (!found) continue;
    const [id] = found;
    if (found.size > 1 || matched.has(id)) ambiguous.push(name);
    else matched.set(id, name);
  }
  return { matched, ambiguous };
}
