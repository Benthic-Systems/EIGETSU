// SPDX-License-Identifier: GPL-3.0-only
// Pure graph functions for the Character Atlas: integrity, radial layout,
// label text and local file-name matching. No DOM, so Node can test it.

import { CLOSENESS } from "./atlas-data.js";

export function validateAtlas({ characters, relationships, sources, routes, types, focus }) {
  const errors = [];
  const ids = new Set();
  for (const c of characters) {
    if (!/^[a-z][a-z0-9-]*$/.test(c.id)) errors.push(`bad character id ${c.id}`);
    if (ids.has(c.id)) errors.push(`duplicate character ${c.id}`);
    ids.add(c.id);
    for (const field of ["name", "role", "kind", "initials"]) if (!c[field]) errors.push(`${c.id} lacks ${field}`);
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
    if (e.route && !Object.hasOwn(routes, e.route)) errors.push(`${e.id} has unknown route ${e.route}`);
    if (e.dlc !== undefined && ![1, 2, 3].includes(e.dlc)) errors.push(`${e.id} has unknown DLC ${e.dlc}`);
    if (e.close !== undefined && ![1, 2, 3].includes(e.close)) errors.push(`${e.id} has unknown closeness ${e.close}`);
    if (!e.label || !e.note) errors.push(`${e.id} lacks a label or note`);
    if (!e.sources?.length || e.sources.some(s => !Object.hasOwn(sources, s))) errors.push(`${e.id} lacks a known source`);
    if (Boolean(e.where) !== Boolean(e.sources?.includes("game-text"))) errors.push(`${e.id} needs a scene with in-game text, and only then`);
    const key = [e.a, e.b].sort().join("|") + "|" + (e.route ?? "");
    if (seen.has(key)) errors.push(`${e.id} repeats a pair in the same scope`);
    seen.add(key);
  }
  const reached = distances(characters, relationships, focus);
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

export function scopeText(edge, routes) {
  if (edge.route) return routes[edge.route];
  return edge.dlc ? `DLC ${edge.dlc}` : "";
}

// Broad bands, never an exact order: the nearest link between the two counts,
// and a link that holds on one route or in one DLC only counts one band lower.
export function closeness(edge) {
  return edge.close ?? Math.min(3, CLOSENESS[edge.type] + (edge.route || edge.dlc ? 1 : 0));
}

const MIN_ARC = 138;      // space between neighbours on one ring
const FIRST_RADIUS = 165;
const RING_GAP = 115;
const ROUNDNESS = [0.3, 0.7]; // the inner rings stretch less, so near looks near

// Rings around the focus: its direct relationships by closeness, then everyone
// else by number of links away. `stretch` makes the circles ellipses that suit
// the shape of the stage. The result is deterministic.
export function radialLayout(characters, relationships, focus, { stretchX = 1, stretchY = 1 } = {}) {
  const level = distances(characters, relationships, focus);
  const band = new Map();
  for (const e of relationships) {
    const id = e.a === focus ? e.b : e.b === focus ? e.a : null;
    if (id) band.set(id, Math.min(band.get(id) ?? 3, closeness(e)));
  }
  const rings = new Map();
  for (const c of characters) {
    if (c.id === focus) continue;
    const key = band.get(c.id) ?? level.get(c.id) + 2;
    rings.set(key, [...(rings.get(key) ?? []), c.id]);
  }
  const position = new Map([[focus, { x: 0, y: 0 }]]);
  const groups = [];
  let radius = FIRST_RADIUS - RING_GAP;
  [...rings].sort((p, q) => p[0] - q[0]).forEach(([, ids], index) => {
    radius = Math.max(radius + RING_GAP, (ids.length * MIN_ARC) / (2 * Math.PI));
    const ease = ROUNDNESS[index] ?? 1;
    // Spare slots let characters sit near their relations and clear of lines.
    const slotCount = Math.max(ids.length, 3, Math.floor((2 * Math.PI * radius) / MIN_ARC));
    const slots = Array.from({ length: slotCount }, (_, i) => {
      const angle = (i / slotCount) * 2 * Math.PI;
      return { x: Math.sin(angle) * radius * (1 + (stretchX - 1) * ease), y: -Math.cos(angle) * radius * (1 + (stretchY - 1) * ease) };
    });
    const held = Array.from({ length: slotCount }, () => null);
    ids.forEach((id, i) => { held[Math.floor((i * slotCount) / ids.length)] = id; });
    held.forEach((id, i) => { if (id) position.set(id, slots[i]); });
    groups.push({ slots, held });
  });
  settle(position, groups, relationships, focus);
  return { position, level, band };
}

// Swap slots within a ring while that shortens or untangles the web. The lines
// of the focus are always drawn, so keeping those clear matters most.
function settle(position, groups, edges, focus) {
  const weight = e => e.a === focus || e.b === focus ? 6 : 1;
  const touching = new Map();
  for (const e of edges) for (const id of [e.a, e.b]) touching.set(id, [...(touching.get(id) ?? []), e]);
  const local = (ids, all) => {
    const own = new Set(ids.flatMap(id => (id && touching.get(id)) || []));
    let sum = 0;
    for (const e of own) {
      const p = position.get(e.a), q = position.get(e.b);
      sum += span(p.x - q.x, p.y - q.y) + centreDetour(p, q);
      for (const f of edges) if (!own.has(f) || f.id > e.id) sum += crosses(p, q, position.get(f.a), position.get(f.b)) ? 90 : 0;
      sum += passesBehind(p, q, all) * weight(e);
    }
    const moved = ids.filter(Boolean).map(id => position.get(id));
    for (const f of edges) if (!own.has(f)) sum += passesBehind(position.get(f.a), position.get(f.b), moved) * weight(f);
    return sum;
  };
  for (let pass = 0; pass < 5; pass++) {
    let moved = false;
    for (const { slots, held } of groups) {
      for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
        const a = held[i], b = held[j];
        if (!a && !b) continue;
        const before = local([a, b], [...position.values()]);
        const place = (id, slot) => { if (id) position.set(id, slots[slot]); };
        place(a, j); place(b, i);
        if (local([a, b], [...position.values()]) < before - 0.01) { held[i] = b; held[j] = a; moved = true; }
        else { place(a, i); place(b, j); }
      }
    }
    if (!moved) break;
  }
}

// A chord through the middle would read as a link to the focused character.
function centreDetour(p, q) {
  const dx = q.x - p.x, dy = q.y - p.y;
  const t = Math.max(0, Math.min(1, -(p.x * dx + p.y * dy) / (dx * dx + dy * dy || 1)));
  const gap = span(p.x + t * dx, p.y + t * dy);
  return gap < 110 ? (110 - gap) * 8 : 0;
}

// Nor should a link run behind a character it does not involve.
function passesBehind(p, q, others) {
  const dx = q.x - p.x, dy = q.y - p.y, square = dx * dx + dy * dy || 1;
  let cost = 0;
  for (const o of others) {
    if (o === p || o === q) continue;
    const t = ((o.x - p.x) * dx + (o.y - p.y) * dy) / square;
    if (t <= 0 || t >= 1) continue;
    const gap = span(p.x + t * dx - o.x, p.y + t * dy - o.y);
    if (gap < 56) cost += (56 - gap) * 5;
  }
  return cost;
}

function crosses(a, b, c, d) {
  if (a === c || a === d || b === c || b === d) return false;
  const side = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

// Much faster than Math.hypot, which the layout would call millions of times.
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

// How deeply a line runs into the portrait discs of uninvolved characters.
export function obstruction(edge, bend, position, radius = 46) {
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
// same pair always bow apart.
export function chooseBends(relationships, position) {
  const pairs = new Map();
  for (const e of relationships) {
    const key = [e.a, e.b].sort().join("|");
    pairs.set(key, [...(pairs.get(key) ?? []), e]);
  }
  const bends = new Map();
  for (const group of pairs.values()) {
    const shifts = [0, 14, -14, 28, -28, 44, -44, 62, -62, 84, -84, 110, -110, 140, -140, 175, -175, 215, -215];
    const offset = i => group.length > 1 ? (i ? 18 : -18) : 0;
    let best = null;
    for (const shift of shifts) {
      const cost = group.reduce((sum, e, i) => sum + obstruction(e, shift + offset(i), position), 0) + Math.abs(shift) * 0.01;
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
