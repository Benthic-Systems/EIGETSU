// SPDX-License-Identifier: GPL-3.0-only
// Pure graph functions for the Character Atlas: integrity, radial layout,
// label text and local file-name matching. No DOM, so Node can test it.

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

const MIN_ARC = 138;      // space between neighbours on one ring
const FIRST_RADIUS = 165;
const RING_GAP = 115;
const ROUNDNESS = [0.3, 0.7]; // the inner rings stretch less, so near looks near
const TURN = 2 * Math.PI;

// Rings around the focus: its direct relationships by closeness, then everyone
// else. The closest ring uses the whole circle. Beyond it each group keeps to
// its own sector, in a fixed order, and a ring that is full there continues on
// the next. Someone without a link to the focus sits behind a partner who has
// one. `stretch` makes the circles ellipses that suit the shape of the stage.
// `web` is every relationship in any view. Untangling that, rather than the one
// view, keeps characters in place when the ending changes.
// The result is deterministic.
export function radialLayout(characters, relationships, focus, { stretchX = 1, stretchY = 1, web = relationships } = {}) {
  const level = distances(characters, relationships, focus);
  const band = new Map();
  for (const e of relationships) {
    const id = e.a === focus ? e.b : e.b === focus ? e.a : null;
    if (id) band.set(id, Math.min(band.get(id) ?? 3, closeness(e)));
  }
  const pairs = partners(relationships);
  const bands = [...new Set(band.values())].sort();
  const others = characters.filter(c => c.id !== focus);
  const inner = others.filter(c => band.get(c.id) === bands[0]).map(c => c.id);
  const first = Math.max(FIRST_RADIUS, (inner.length * MIN_ARC) / TURN);
  const radiusAt = ring => first + RING_GAP * ring;
  const at = (angle, radius) => {
    const ring = Math.max(0, (radius - first) / RING_GAP), low = Math.floor(ring);
    const ease = (ROUNDNESS[low] ?? 1) + ((ROUNDNESS[low + 1] ?? 1) - (ROUNDNESS[low] ?? 1)) * (ring - low);
    return { x: Math.sin(angle) * radius * (1 + (stretchX - 1) * ease), y: -Math.cos(angle) * radius * (1 + (stretchY - 1) * ease) };
  };

  // The ring each character would like, and who chooses first.
  const wish = id => {
    if (band.has(id)) return bands.indexOf(band.get(id));
    const partner = pairs.get(id);
    return band.has(partner) ? Math.max(1, bands.indexOf(band.get(partner)) + 1) : Math.max(2, bands.length);
  };
  const rank = id => band.get(id) ?? (band.has(pairs.get(id)) ? 4 : 5);
  const pairKey = id => pairs.has(id) ? [id, pairs.get(id)].sort()[0] : id;
  const sectors = Object.keys(GROUPS).map(group => {
    const ids = others.filter(c => groupOf(c) === group && !inner.includes(c.id)).map(c => c.id)
      .sort((m, n) => rank(m) - rank(n) || (pairKey(m) < pairKey(n) ? -1 : pairKey(m) > pairKey(n) ? 1 : 0));
    const close = ids.filter(id => band.has(id) && wish(id) === 1).length;
    return { group, ids, least: (Math.max(1, close) * MIN_ARC) / radiusAt(1) + 0.001, wants: ids.length };
  }).filter(s => s.ids.length);
  // Share the circle by size, but always leave room for the closer ties.
  let free = sectors, left = TURN;
  for (let tight = true; tight;) {
    const total = free.reduce((sum, s) => sum + s.wants, 0);
    for (const s of free) s.width = (left * s.wants) / total;
    const short = free.filter(s => s.width < s.least);
    for (const s of short) { s.width = s.least; left -= s.least; }
    free = free.filter(s => !short.includes(s));
    tight = short.length > 0 && free.length > 0;
  }
  // The largest groups lie along the longer side of the stage.
  let angle = (stretchY > stretchX ? 0 : -TURN / 4) - sectors[0].width / 2;
  for (const s of sectors) { s.from = angle; s.to = angle += s.width; }

  const position = new Map([[focus, { x: 0, y: 0 }]]);
  const rows = [];
  const fill = (ids, count, from, width, radius) => {
    const slots = Array.from({ length: count }, (_, i) => at(from + ((i + 0.5) * width) / count, radius));
    const held = Array.from({ length: count }, () => null);
    for (const id of ids) {
      // Start beside a partner who already has a place.
      const near = position.get(pairs.get(id));
      const open = slots.map((_, i) => i).filter(i => !held[i]);
      const spot = near && id !== pairs.get(focus)
        ? open.reduce((m, n) => span(slots[n].x - near.x, slots[n].y - near.y) < span(slots[m].x - near.x, slots[m].y - near.y) ? n : m) : open[0];
      held[spot] = id;
      position.set(id, slots[spot]);
    }
    rows.push({ slots, held });
  };
  let reach = first;
  const home = new Map();
  for (const s of sectors) {
    const waiting = [...s.ids];
    for (let ring = 1; waiting.length; ring++) {
      const count = Math.max(1, Math.floor((s.width * radiusAt(ring)) / MIN_ARC));
      const ready = waiting.filter(id => wish(id) <= ring).slice(0, count);
      if (!ready.length) continue;
      for (const id of ready) waiting.splice(waiting.indexOf(id), 1);
      fill(ready, count, s.from, s.width, radiusAt(ring));
      reach = Math.max(reach, radiusAt(ring));
    }
  }
  const count = Math.max(inner.length, 3, Math.floor((TURN * first) / MIN_ARC));
  fill(inner, count, -TURN / count / 2, TURN, first);
  for (const c of others) {
    const s = inner.includes(c.id) && sectors.find(entry => entry.group === groupOf(c));
    if (s) home.set(c.id, at((s.from + s.to) / 2, first));
  }
  settle(position, rows, web, focus, pairs, home);
  const outline = s => {
    const pad = 9, near = first + RING_GAP / 2, far = reach + RING_GAP * 0.75, steps = Array.from({ length: 33 }, (_, i) => i / 32);
    const arc = radius => steps.map(t => at(s.from + pad / radius + t * (s.width - (2 * pad) / radius), radius));
    return [...arc(far), ...arc(near).reverse()];
  };
  return { position, level, band, sectors: sectors.map(s => ({ group: s.group, from: s.from, to: s.to, outline: outline(s) })), at, reach };
}

// Swap slots within one row of a group while that shortens or untangles the
// web. The lines of the focus are always drawn, so keeping those clear matters
// most; then partners stay together, and `home` draws the closest ties toward
// their own group.
function settle(position, rows, edges, focus, pairs, home) {
  const weight = e => e.a === focus || e.b === focus ? 6 : 1;
  const touching = new Map();
  for (const e of edges) for (const id of [e.a, e.b]) touching.set(id, [...(touching.get(id) ?? []), e]);
  const local = (ids, all) => {
    const own = new Set(ids.flatMap(id => (id && touching.get(id)) || []));
    let sum = 0;
    for (const e of own) {
      const p = position.get(e.a), q = position.get(e.b);
      sum += span(p.x - q.x, p.y - q.y) * (pairs.get(e.a) === e.b ? 8 : 0.5) + centreDetour(p, q);
      for (const f of edges) if (!own.has(f) || f.id > e.id) sum += crosses(p, q, position.get(f.a), position.get(f.b)) ? 45 : 0;
      sum += passesBehind(p, q, all) * weight(e);
    }
    for (const id of ids) if (home.has(id)) sum += span(position.get(id).x - home.get(id).x, position.get(id).y - home.get(id).y) * 4;
    const moved = ids.filter(Boolean).map(id => position.get(id));
    for (const f of edges) if (!own.has(f)) sum += passesBehind(position.get(f.a), position.get(f.b), moved) * weight(f);
    return sum;
  };
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (const { slots, held } of rows) {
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
