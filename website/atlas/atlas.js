// SPDX-License-Identifier: GPL-3.0-only
// Character Atlas view: draws the graph as buttons over an SVG, and handles
// refocus, pan, zoom and portraits the visitor picks from their own files.
import { CHARACTERS, DEFAULT_FOCUS, GROUPS, MARKS, RELATION_TYPES, RELATIONSHIPS, ROUTES, SOURCES } from "./atlas-data.js";
import { bow, chooseBends, IMAGE_NAME, markOf, matchPortraits, onRoute, partners, pointAt, radialLayout, scopeText } from "./atlas-core.js";

const $ = id => document.getElementById(id);
const stage = $("stage"), world = $("world");
const SVG = "http://www.w3.org/2000/svg";
const byId = new Map(CHARACTERS.map(c => [c.id, c]));
const shortOf = c => c.short ?? c.name;
const nameOf = c => c.tag ? `${c.name} (${c.tag})` : c.name;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const MAX_SCALE = 2.2;

let focus = DEFAULT_FOCUS;
let route = null;               // the chosen ending, or null for what all share
let layout = null;
let shown = new Map();          // positions on screen, also mid-animation
let view = { x: 0, y: 0, scale: 1 };
let home = view;                // the framing used for a fresh layout
let animation = 0;

// ---- Elements -----------------------------------------------------------
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const svg = (tag, attributes) => {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
};

const nodes = new Map(CHARACTERS.map(c => {
  const button = el("button", "node");
  button.type = "button";
  button.dataset.id = c.id;
  const face = el("span", "node-face", c.initials);
  button.append(face, el("span", "node-name", shortOf(c)));
  if (markOf(c)) {
    const mark = el("span", "node-mark");
    mark.dataset.mark = markOf(c);
    button.append(mark);
  }
  button.addEventListener("click", () => refocus(c.id));
  button.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") hover(c.id); });
  button.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") hover(null); });
  button.addEventListener("focus", () => { if (button.matches(":focus-visible")) { reveal(c.id); hover(c.id); } });
  button.addEventListener("blur", () => hover(null));
  return [c.id, { button, face }];
}));

const edges = RELATIONSHIPS.map(data => {
  const scope = scopeText(data, ROUTES);
  const group = svg("g", { class: data.dlc ? "edge is-dlc" : scope ? "edge is-scoped" : "edge", "data-type": data.type, "data-id": data.id });
  const line = svg("path", { class: "edge-line" });
  group.append(line);
  $("edges").append(group);
  const sources = data.sources.map(id => SOURCES[id].title + (id === "game-text" ? ` (${data.where})` : "")).join("; ");
  return { data, scope, group, line, bend: 0, evidence: `${data.note} Source: ${sources}.` };
});
for (const [type, name] of [...Object.entries(RELATION_TYPES), ["scoped", "Chosen ending only"], ["dlc", "DLC"]]) {
  const item = el("li");
  const sample = svg("svg", { "aria-hidden": "true", viewBox: "0 0 32 10" });
  const group = svg("g", { class: type === "scoped" || type === "dlc" ? `is-${type}` : "", "data-type": Object.hasOwn(RELATION_TYPES, type) ? type : "alliance" });
  group.append(svg("path", { class: "edge-line", d: "M2 5H30" }));
  sample.append(group);
  item.append(sample, name);
  $("legend-list").append(item);
}
for (const [mark, name] of Object.entries(MARKS)) {
  const item = el("li"), sample = el("span", "node-mark");
  sample.dataset.mark = mark;
  item.append(sample, name);
  $("legend-marks").append(item);
}

// Each sector of the graph, and a band behind each Master and Servant.
const sectors = new Map(Object.entries(GROUPS).map(([group, { name }]) => {
  const area = svg("path", { class: "sector", "data-group": group });
  const label = el("span", "sector-name", name);
  $("sectors").append(area);
  $("sector-names").append(label);
  return [group, { area, label }];
}));
const pairs = [...partners(RELATIONSHIPS)].filter(([a, b]) => a < b).map(([a, b]) => {
  const band = svg("path", { class: "pair" });
  $("pairs").append(band);
  return { a, b, band };
});

// ---- Geometry -----------------------------------------------------------
// Half the portrait size in atlas.css: the centre, its direct links, the rest.
const radiusOf = id => [60, 40][layout.level.get(id)] ?? 26;
const curve = edge => bow(shown.get(edge.data.a), shown.get(edge.data.b), edge.bend);

function draw() {
  for (const [id, { button }] of nodes) {
    const { x, y } = shown.get(id);
    // The disc, not the whole button, sits on the graph point.
    button.style.transform = `translate(${x}px, ${y}px) translate(-50%, ${-radiusOf(id)}px)`;
  }
  for (const edge of edges) {
    const { p, q, c } = curve(edge);
    const d = `M${p.x.toFixed(1)} ${p.y.toFixed(1)}Q${c.x.toFixed(1)} ${c.y.toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    edge.line.setAttribute("d", d);
  }
  for (const { a, b, band } of pairs) {
    const p = shown.get(a), q = shown.get(b);
    band.setAttribute("d", `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${q.x.toFixed(1)} ${q.y.toFixed(1)}`);
  }
}

// Sector names go where the opening view has room for them, and then move with
// the graph like everything else.
function drawSectors() {
  const taken = [...layout.position].map(([id, { x, y }]) => {
    const r = radiusOf(id), half = layout.level.get(id) > 1 ? r : Math.max(r, 62);
    return { l: x - half, r: x + half, t: y - r, b: y + r + 28 };
  });
  const cut = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  const seen = { l: -home.x / home.scale, r: (stage.clientWidth - home.x) / home.scale, t: -home.y / home.scale, b: (stage.clientHeight - home.y) / home.scale };
  for (const [group, { area, label }] of sectors) {
    const sector = layout.sectors.find(s => s.group === group);
    area.toggleAttribute("hidden", !sector);
    label.hidden = !sector;
    if (!sector) continue;
    area.setAttribute("d", `M${sector.outline.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`);
    const w = label.offsetWidth / 2 + 6, h = label.offsetHeight / 2 + 4;
    let best = null;
    for (let radius = layout.reach + 40; radius > 220; radius -= 20) for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
      const { x, y } = layout.at(sector.from + t * (sector.to - sector.from), radius);
      const box = { l: x - w, r: x + w, t: y - h, b: y + h };
      const outside = 4 * w * h - cut(box, seen);
      const cost = taken.reduce((sum, other) => sum + cut(box, other), 0) * 4 + outside * 2 + (layout.reach - radius) * 0.5 + Math.abs(t - 0.5) * 60;
      if (!best || cost < best.cost) best = { x, y, cost, box };
    }
    taken.push(best.box);
    label.style.transform = `translate(${best.x}px, ${best.y}px) translate(-50%, -50%)`;
  }
}

// ---- Focus --------------------------------------------------------------
function directEdges(id) {
  return edges.filter(edge => edge.on && (edge.data.a === id || edge.data.b === id));
}
// Without an ending, a link that only some endings have is not shown.
function chooseEdges() {
  const on = new Set(onRoute(RELATIONSHIPS, route));
  for (const edge of edges) {
    edge.on = on.has(edge.data);
    edge.group.toggleAttribute("hidden", !edge.on);
  }
}
const titleOf = ({ a, b, directed }) => `${nameOf(byId.get(a))} ${directed ? "\u2192" : "and"} ${nameOf(byId.get(b))}`;
const spokenOf = ({ a, b, directed }) => `${nameOf(byId.get(a))} ${directed ? "to" : "and"} ${nameOf(byId.get(b))}`;

function describe() {
  for (const [id, { button }] of nodes) {
    const c = byId.get(id);
    const links = directEdges(id).filter(edge => edge.data.a === focus || edge.data.b === focus);
    const detail = id === focus ? "Current centre"
      : links.length ? `${links.map(edge => edge.data.label + (edge.scope ? `, ${shownScope(edge)}` : "")).join("; ")}, with ${nameOf(byId.get(focus))}`
      : `Linked to ${[...new Set(directEdges(id).map(edge => nameOf(byId.get(edge.data.a === id ? edge.data.b : edge.data.a))))].join(", ")}`;
    const full = `${nameOf(c)}, ${c.role}`;
    button.setAttribute("aria-label", `${full.includes(shortOf(c)) ? "" : `${shortOf(c)}: `}${full}. ${detail}`);
    if (links.length) button.setAttribute("aria-description", links.map(edge => edge.evidence).join(" "));
    else button.removeAttribute("aria-description");
    button.classList.toggle("is-focus", id === focus);
    button.classList.toggle("is-outer", !(layout.level.get(id) <= 1));
    if (id === focus) button.setAttribute("aria-current", "true"); else button.removeAttribute("aria-current");
  }
  for (const edge of edges) {
    edge.group.classList.toggle("is-direct", edge.data.a === focus || edge.data.b === focus);
  }
  $("pick-image").textContent = `Choose image for ${shortOf(byId.get(focus))}`;
}

// Tab order follows the graph: the centre, then each ring clockwise.
function orderNodes() {
  const angle = ({ x, y }) => (Math.atan2(x, -y) + 2 * Math.PI) % (2 * Math.PI);
  const active = document.activeElement;
  const order = [...nodes.keys()].sort((m, n) =>
    layout.level.get(m) - layout.level.get(n) || angle(layout.position.get(m)) - angle(layout.position.get(n)));
  $("nodes").append(...order.map(id => nodes.get(id).button));
  if (active?.classList.contains("node")) active.focus({ preventScroll: true });
}

function arrange({ animate = false, keepView = false } = {}) {
  chooseEdges();
  const aspect = stage.clientWidth / stage.clientHeight;
  const clamp = value => Math.max(1, Math.min(1.75, value));
  const visible = onRoute(RELATIONSHIPS, route);
  layout = radialLayout(CHARACTERS, visible, focus, { stretchX: clamp(aspect), stretchY: clamp(1 / aspect), web: RELATIONSHIPS });
  const bends = chooseBends(visible, layout.position);
  for (const edge of edges) edge.bend = bends.get(edge.data.id) ?? 0;
  describe();
  orderNodes();
  pinned = null;
  hover(null);
  home = framing();
  drawSectors();
  const target = keepView ? view : home;
  cancelAnimationFrame(animation);
  const finish = () => {
    shown = new Map(layout.position);
    stage.classList.remove("is-moving");
    setView(target);
    draw();
  };
  if (!animate || reduced.matches) { finish(); return; }
  const from = new Map(shown), start = performance.now(), fromView = view;
  stage.classList.add("is-moving");
  const step = now => {
    const t = Math.max(0, Math.min(1, (now - start) / 420)), ease = 1 - (1 - t) ** 3;
    const mix = (a, b) => a + (b - a) * ease;
    if (t === 1) { finish(); return; }
    for (const [id, to] of layout.position) {
      const old = from.get(id);
      shown.set(id, { x: mix(old.x, to.x), y: mix(old.y, to.y) });
    }
    setView({ x: mix(fromView.x, target.x), y: mix(fromView.y, target.y), scale: mix(fromView.scale, target.scale) });
    draw();
    animation = requestAnimationFrame(step);
  };
  animation = requestAnimationFrame(step);
}

function refocus(id) {
  if (id === focus) return;
  focus = id;
  arrange({ animate: true });
  const count = new Set(directEdges(id).map(edge => edge.data.a === id ? edge.data.b : edge.data.a)).size;
  $("announce").textContent = `${nameOf(byId.get(id))} is now the centre, linked to ${count} ${count === 1 ? "character" : "characters"}.`;
}

// Changing the ending keeps the centre, the zoom and nearly every position.
function chooseRoute(value) {
  route = Object.hasOwn(ROUTES, value) ? value : null;
  arrange({ animate: true, keepView: true });
  const own = directEdges(focus).filter(edge => edge.data.route).map(edge => edge.data.label);
  $("announce").textContent = route
    ? `${ROUTES[route]}. ${own.length ? `For ${nameOf(byId.get(focus))} this ending adds: ${own.join("; ")}.` : `This ending adds nothing for ${nameOf(byId.get(focus))}.`}`
    : "Shared story. Only relationships that hold on every route are shown.";
}
for (const [value, name] of [["", "Shared story"], ...Object.entries(ROUTES)]) {
  const option = el("label", "route"), input = el("input");
  input.type = "radio";
  input.name = "route";
  input.value = value;
  input.checked = input.defaultChecked = !value;
  input.autocomplete = "off";
  input.addEventListener("change", () => chooseRoute(value));
  option.append(input, el("span", "", name));
  $("routes").append(option);
}

// ---- One relationship at a time -----------------------------------------
// Only the centre's own lines are drawn. Pointing at anyone else previews
// theirs. Lines carry no text of their own. Pointing at a line, or at a character
// linked to the centre, names that one relationship. Selecting a line also
// shows its evidence until something else is selected.
const relation = $("relation");
let named = null, pinned = null;

function hover(id, single = null) {
  const between = id && id !== focus
    ? directEdges(id).filter(edge => edge.data.a === focus || edge.data.b === focus).sort((m, n) => Boolean(m.scope) - Boolean(n.scope)) : [];
  const on = pinned ?? single;
  const listed = on ? [on] : between;
  named = listed[0] ?? null;
  stage.classList.toggle("has-hover", Boolean(on || id));
  for (const edge of edges) edge.group.classList.toggle("is-lit", on ? edge === on : edge.on && Boolean(id) && (edge.data.a === id || edge.data.b === id));
  const ends = new Set(edges.filter(edge => edge.group.classList.contains("is-lit")).flatMap(edge => [edge.data.a, edge.data.b]));
  if (id && !on) ends.add(id);
  for (const [other, { button }] of nodes) button.classList.toggle("is-linked", ends.has(other));
  relation.hidden = !named;
  relation.classList.toggle("is-pinned", Boolean(pinned));
  if (!named) return;
  const { data, evidence } = named;
  relation.dataset.type = data.type;
  relation.dataset.id = data.id;
  relation.replaceChildren(...listed.flatMap(edge => [el("strong", "", edge.data.label), ...(edge.scope ? [el("small", "", shownScope(edge))] : [])]));
  if (pinned) relation.prepend(el("span", "", titleOf(data)));
  if (pinned) relation.append(el("p", "", evidence));
  placeRelation();
}
// A link two endings share is named after the one on screen.
const shownScope = edge => edge.data.route ? ROUTES[route] : edge.scope;
function pin(edge) {
  pinned = edge;
  hover(null);
  if (edge) $("announce").textContent = `${spokenOf(edge.data)}: ${edge.data.label}${edge.scope ? `, ${shownScope(edge)}` : ""}. ${edge.evidence}`;
}

// On the line, or beside it for the larger evidence, where it covers the
// fewest portraits and above all not the two it describes. Always on the stage.
function placeRelation() {
  if (!named) return;
  const w = relation.offsetWidth / 2, h = relation.offsetHeight / 2;
  const keep = (value, half, size) => Math.max(half + 8, Math.min(size - half - 8, value));
  let best = null;
  const beside = pinned ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 9], [0, -9]] : []; // the last two reach the stage edges
  for (const t of [0.5, 0.42, 0.58, 0.34, 0.66]) for (const [right, down] of [[0, 0], ...beside]) {
    const at = pointAt(curve(named), t);
    const x = keep(at.x * view.scale + view.x + right * (w + 14), w, stage.clientWidth), y = keep(at.y * view.scale + view.y + down * (h + 14), h, stage.clientHeight);
    let cost = Math.hypot(x - at.x * view.scale - view.x, y - at.y * view.scale - view.y) * 2;
    for (const [id, p] of shown) {
      const r = radiusOf(id) * view.scale;
      const dx = w + r - Math.abs(p.x * view.scale + view.x - x), dy = h + r - Math.abs(p.y * view.scale + view.y - y);
      if (dx > 0 && dy > 0) cost += dx * dy * (id === named.data.a || id === named.data.b ? 8 : 1);
    }
    if (!best || cost < best.cost) best = { x, y, cost };
  }
  relation.style.transform = `translate(${best.x}px, ${best.y}px) translate(-50%, -50%)`;
}

// The drawn line nearest the pointer, with a wider reach for fingers.
function edgeAt(event) {
  const point = local(event), x = (point.x - view.x) / view.scale, y = (point.y - view.y) / view.scale;
  let found = null, nearest = (event.pointerType === "mouse" ? 9 : 22) / view.scale;
  for (const edge of directEdges(focus)) {
    const line = curve(edge);
    let from = line.p;
    for (let i = 1; i <= 24; i++) {
      const to = pointAt(line, i / 24), dx = to.x - from.x, dy = to.y - from.y;
      const t = Math.max(0, Math.min(1, ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy || 1)));
      const gap = Math.hypot(from.x + t * dx - x, from.y + t * dy - y);
      if (gap < nearest) { nearest = gap; found = edge; }
      from = to;
    }
  }
  return found;
}

// ---- Pan and zoom -------------------------------------------------------
function bounds(reach = Infinity) {
  const points = [...layout.position].filter(([id]) => layout.level.get(id) <= reach).map(([, p]) => p);
  return {
    l: Math.min(...points.map(p => p.x)) - 62, r: Math.max(...points.map(p => p.x)) + 62,
    t: Math.min(...points.map(p => p.y)) - 66, b: Math.max(...points.map(p => p.y)) + 76,
  };
}
const fitScale = (box = bounds()) => {
  return Math.min(stage.clientWidth / (box.r - box.l), stage.clientHeight / (box.b - box.t));
};
// The focus always sits in the middle. Everyone shows when names stay readable,
// or else the direct relationships; when even those do not fit, the rest is
// reached by panning or zooming out.
function framing() {
  const readable = stage.clientWidth < 700 ? 0.68 : 0.7;
  const around = ({ l, r, t, b }) => ({ l: Math.min(l, -r), r: Math.max(r, -l), t: Math.min(t, -b), b: Math.max(b, -t) });
  const scale = [bounds(), bounds(1)].map(b => fitScale(around(b))).find(fit => fit >= readable) ?? readable;
  return { scale: Math.min(1.15, scale), x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
}
function setView({ x, y, scale }) {
  const box = bounds(), w = stage.clientWidth, h = stage.clientHeight;
  // Some of the graph always stays within reach of the middle of the stage.
  view = {
    scale,
    x: Math.min(w / 2 - box.l * scale, Math.max(w / 2 - box.r * scale, x)),
    y: Math.min(h / 2 - box.t * scale, Math.max(h / 2 - box.b * scale, y)),
  };
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  placeRelation();
}
function zoom(factor, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) {
  const scale = Math.min(MAX_SCALE, Math.max(Math.min(0.3, fitScale()), view.scale * factor));
  const k = scale / view.scale;
  setView({ scale, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k });
}
const pan = (dx, dy) => setView({ ...view, x: view.x + dx, y: view.y + dy });

// Keyboard focus must never land off screen.
function reveal(id) {
  const box = nodes.get(id).button.getBoundingClientRect(), area = stage.getBoundingClientRect(), pad = 60;
  pan(
    Math.max(0, area.left + pad - box.left) - Math.max(0, box.right - area.right + pad),
    Math.max(0, area.top + pad - box.top) - Math.max(0, box.bottom - area.bottom + pad));
  // The browser may already have scrolled the page toward the old position.
  stage.scrollIntoView({ block: "nearest", behavior: "instant" });
}

const pointers = new Map();
let travelled = 0, dragged = false;
const local = event => { const r = stage.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top }; };
const spread = () => { const [a, b] = [...pointers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

stage.addEventListener("pointerdown", event => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (!pointers.size) { travelled = 0; dragged = false; }
  pointers.set(event.pointerId, local(event));
});
stage.addEventListener("pointermove", event => {
  if (event.pointerType === "mouse" && !event.buttons && !pinned && !event.target.closest(".node") && !stage.classList.contains("is-moving")) {
    const edge = edgeAt(event);
    stage.classList.toggle("on-line", Boolean(edge));
    if (edge !== named) hover(null, edge);
  }
  const before = pointers.get(event.pointerId);
  if (!before || stage.classList.contains("is-moving")) return;
  const now = local(event);
  const old = pointers.size === 2 ? spread() : null;
  pointers.set(event.pointerId, now);
  travelled += Math.hypot(now.x - before.x, now.y - before.y);
  if (travelled < 7) return;
  if (!dragged) { dragged = true; stage.classList.add("is-panning"); }
  for (const id of pointers.keys()) if (!stage.hasPointerCapture(id)) stage.setPointerCapture(id);
  if (old) {
    const next = spread();
    pan(next.x - old.x, next.y - old.y);
    zoom(next.d / old.d, next.x, next.y);
  } else if (pointers.size === 1) pan(now.x - before.x, now.y - before.y);
});
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, event => {
  pointers.delete(event.pointerId);
  if (!pointers.size) stage.classList.remove("is-panning");
});
// A drag that ends on a character is not a selection. Keyboard activation
// has no pointer detail and always counts.
stage.addEventListener("click", event => {
  if (dragged && event.detail > 0) { event.preventDefault(); event.stopPropagation(); }
  dragged = false;
}, true);
stage.addEventListener("click", event => {
  if (event.target.closest(".node, .relation") || stage.classList.contains("is-moving")) return;
  const edge = edgeAt(event);
  pin(edge === pinned ? null : edge);
});
stage.addEventListener("pointerleave", () => { if (!stage.contains(document.activeElement) || !document.activeElement.matches(".node:focus-visible")) hover(null); });
stage.addEventListener("wheel", event => {
  if (stage.classList.contains("is-moving")) return;
  event.preventDefault();
  const { x, y } = local(event);
  zoom(Math.exp(-Math.max(-120, Math.min(120, event.deltaY * (event.deltaMode ? 30 : 1))) * 0.0018), x, y);
}, { passive: false });
stage.addEventListener("keydown", event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const act = {
    ArrowLeft: () => pan(60, 0), ArrowRight: () => pan(-60, 0), ArrowUp: () => pan(0, 60), ArrowDown: () => pan(0, -60),
    "+": () => zoom(1.25), "=": () => zoom(1.25), "-": () => zoom(0.8), "0": reset,
    i: () => { const id = event.target.dataset.id; if (id) { const links = directEdges(id).filter(edge => id !== focus && (edge.data.a === focus || edge.data.b === focus)).sort((m, n) => Boolean(m.scope) - Boolean(n.scope)); pin(links[links.indexOf(pinned) + 1] ?? null); hover(id); } },
  }[event.key];
  if (act) { event.preventDefault(); act(); }
});

function reset() {
  if (focus !== DEFAULT_FOCUS) refocus(DEFAULT_FOCUS);
  else { arrange(); $("announce").textContent = "View reset."; }
}
$("reset").addEventListener("click", reset);
$("zoom-in").addEventListener("click", () => zoom(1.3));
$("zoom-out").addEventListener("click", () => zoom(1 / 1.3));

const menus = [$("portraits"), $("legend")];
document.addEventListener("pointerdown", event => { for (const menu of menus) if (!menu.contains(event.target)) menu.open = false; });
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if (pinned) pin(null);
  for (const menu of menus) if (menu.open) { menu.open = false; menu.querySelector("summary").focus(); }
});

// ---- Local portraits ----------------------------------------------------
// Chosen images are kept as blobs in this browser only.
const MAX_BYTES = 24 * 1024 * 1024, MAX_FILES = 5000, MAX_DEPTH = 4;
const urls = new Map();
const chosen = new Set();       // characters whose image the visitor picked
const say = text => { $("portrait-status").textContent = text; };

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open("eigetsu-atlas", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("portraits");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
database.catch(() => {});       // portraits still work for this visit
async function store(mode, work) {
  const transaction = (await database).transaction("portraits", mode);
  const result = work(transaction.objectStore("portraits"));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(result?.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

function countPortraits() {
  $("clear-images").hidden = urls.size === 0;
  stage.classList.toggle("has-portraits", urls.size > 0);
}
function showInitials(id) {
  nodes.get(id).face.replaceChildren(byId.get(id).initials);
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
  countPortraits();
}
async function showPortrait(id, blob) {
  if (blob.size > MAX_BYTES) return false;
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.alt = "";
  image.draggable = false;
  image.src = url;
  try { await image.decode(); } catch { URL.revokeObjectURL(url); return false; }
  showInitials(id);
  urls.set(id, url);
  nodes.get(id).face.replaceChildren(image);
  countPortraits();
  return true;
}
async function adopt(id, file) {
  if (!await showPortrait(id, file)) return false;
  chosen.add(id);
  try { await store("readwrite", table => table.put(file, id)); return true; } catch { return "visit"; }
}

async function useFolder(files) {
  const named = new Map();
  const repeated = new Set();
  for (const file of files) { if (named.has(file.name)) repeated.add(file.name); else named.set(file.name, file); }
  const { matched, ambiguous } = matchPortraits(CHARACTERS, named.keys());
  let used = 0, failed = 0, visit = false;
  for (const [id, name] of matched) {
    if (repeated.has(name)) { ambiguous.push(name); continue; }
    const done = await adopt(id, named.get(name));
    if (done) used++; else failed++;
    visit ||= done === "visit";
  }
  say([
    used ? `${used} ${used === 1 ? "portrait" : "portraits"} matched by file name.` : "No file names matched a character.",
    ambiguous.length ? `Skipped, could mean more than one image or character: ${ambiguous.slice(0, 4).join(", ")}.` : "",
    failed ? `${failed} could not be read.` : "",
    visit ? "They could not be saved for the next visit." : "",
  ].filter(Boolean).join(" "));
}

// ---- Portraits from the game folder ---------------------------------------
// Kept under "game/<id>", so an image the visitor picked always wins.
const GAME = "game/", REMOVED = "game-removed";
const list = ids => ids.map(id => nameOf(byId.get(id))).join(", ");

async function useGame(open) {
  say("Reading portraits from the game files…");
  const { readPortraits, SHEETS } = await import("./atlas-portraits.js");
  let used = 0, visit = false;
  const { missing, changed } = await readPortraits(open, async (id, { side, pixels }) => {
    const canvas = el("canvas");
    canvas.width = canvas.height = side;
    canvas.getContext("2d").putImageData(new ImageData(pixels, side), 0, 0);
    const blob = await new Promise(done => canvas.toBlob(done));
    if (!chosen.has(id) && !await showPortrait(id, blob)) return;
    used++;
    try { await store("readwrite", table => table.put(blob, GAME + id)); } catch { visit = true; }
  });
  if (used) store("readwrite", table => table.delete(REMOVED)).catch(() => {});
  const known = new Set(SHEETS.flatMap(sheet => Object.keys(sheet.sprites)));
  const without = CHARACTERS.filter(c => !known.has(c.id)).map(c => c.id);
  say(!used && !changed.length ? "No game files were found there. Choose the folder that holds FateSamuraiRemnant.exe." : [
    `${used} of ${CHARACTERS.length} portraits loaded from the game files.`,
    changed.length ? `Skipped, because this game version differs from the one checked: ${list(changed)}.` : "",
    missing.length ? `Not in this folder: ${list(missing)}.` : "",
    `No verified portrait exists for ${list(without)}.`,
    visit ? "They could not be saved for the next visit." : "",
  ].filter(Boolean).join(" "));
  return used;
}
// Opens archives by exact name. The rest of the folder is never listed.
async function archiveOpener(handle) {
  const { ARCHIVE_FOLDER } = await import("./atlas-portraits.js");
  const folder = await handle.getDirectoryHandle(ARCHIVE_FOLDER).catch(() => handle);
  return name => folder.getFileHandle(name).then(file => file.getFile()).catch(() => null);
}
// The game folder the visitor asked the Asset Viewer to remember, if any.
async function rememberedGame() {
  try {
    const { createFolderStore, folderPermission } = await import("../viewer/folder-store.js");
    const handle = (await createFolderStore().state()).record?.handle;
    return handle && await folderPermission(handle) === "granted" ? handle : null;
  } catch { return null; }
}
$("pick-game").addEventListener("click", async () => {
  if (typeof showDirectoryPicker !== "function") { $("game-input").click(); return; }
  try {
    await useGame(await archiveOpener(await showDirectoryPicker({ mode: "read", id: "eigetsu-game" })));
  } catch (error) {
    if (error.name !== "AbortError") say("That folder could not be read.");
  }
});
$("game-input").addEventListener("change", async event => {
  const { ARCHIVE_FOLDER } = await import("./atlas-portraits.js");
  const files = [...event.target.files];
  event.target.value = "";
  await useGame(async name => files.find(file => file.webkitRelativePath.endsWith(`${ARCHIVE_FOLDER}/${name}`)) ?? null);
});

async function folderFiles(handle, depth = 0, found = []) {
  for await (const [name, child] of handle.entries()) {
    if (found.length >= MAX_FILES) break;
    if (child.kind === "directory") { if (depth < MAX_DEPTH) await folderFiles(child, depth + 1, found); }
    else if (IMAGE_NAME.test(name)) found.push(await child.getFile());
  }
  return found;
}

let imageTarget = focus;
$("pick-image").addEventListener("click", () => { imageTarget = focus; $("image-input").click(); });
$("image-input").addEventListener("change", async event => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  const name = nameOf(byId.get(imageTarget));
  const done = await adopt(imageTarget, file);
  say(done === true ? `Portrait set for ${name}.` : done ? `Portrait set for ${name}, for this visit only.` : "That file could not be used as an image.");
});
$("pick-folder").addEventListener("click", async () => {
  if (typeof showDirectoryPicker !== "function") { $("folder-input").click(); return; }
  try {
    const handle = await showDirectoryPicker({ mode: "read", id: "eigetsu-atlas" });
    say("Looking for portraits…");
    await useFolder(await folderFiles(handle));
  } catch (error) {
    if (error.name !== "AbortError") say("That folder could not be read.");
  }
});
$("folder-input").addEventListener("change", async event => {
  const files = [...event.target.files].filter(file => IMAGE_NAME.test(file.name)).slice(0, MAX_FILES);
  event.target.value = "";
  await useFolder(files);
});
$("clear-images").addEventListener("click", async () => {
  for (const id of [...urls.keys()]) showInitials(id);
  chosen.clear();
  try { await store("readwrite", table => { table.clear(); return table.put(true, REMOVED); }); say("Portraits removed."); }
  catch { say("Portraits hidden. Saved copies could not be removed."); }
  $("pick-image").focus();
});

async function restorePortraits() {
  try {
    const keys = await store("readonly", table => table.getAllKeys());
    for (const c of CHARACTERS) {
      const key = [c.id, GAME + c.id].find(k => keys.includes(k));
      const blob = key && await store("readonly", table => table.get(key));
      if (!blob || urls.has(c.id)) continue;
      if (key === c.id) chosen.add(c.id);
      await showPortrait(c.id, blob);
    }
    if (keys.includes(REMOVED) || keys.some(key => key.startsWith(GAME))) return;
    const handle = await rememberedGame();
    if (handle) await useGame(await archiveOpener(handle));
  } catch { /* storage is unavailable; initials remain */ }
}

// ---- Start --------------------------------------------------------------
stage.tabIndex = 0;
shown = new Map(CHARACTERS.map(c => [c.id, { x: 0, y: 0 }]));
arrange();
let size = `${stage.clientWidth}x${stage.clientHeight}`;
new ResizeObserver(() => {
  const next = `${stage.clientWidth}x${stage.clientHeight}`;
  if (next !== size) { size = next; arrange(); }
}).observe(stage);
restorePortraits();
