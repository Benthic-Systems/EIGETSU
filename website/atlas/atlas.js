// SPDX-License-Identifier: GPL-3.0-only
// Character Atlas view: a focus constellation beside an anchored cast bank.
// Plain SVG and HTML buttons. Portraits stay in the visitor's browser.
import { CHARACTERS, DEFAULT_FOCUS, GROUPS, MARKS, RELATION_TYPES, RELATIONSHIPS, ROUTES, SOURCES } from "./atlas-data.js";
import {
  bow, chooseBends, constellationLayout, dyads, fileKey, groupOf, IMAGE_NAME, markOf, matchPortraits,
  onRoute, pointAt, scopeText, trimCurve,
} from "./atlas-core.js";

const $ = id => document.getElementById(id);
const stage = $("stage"), world = $("world"), workspace = $("workspace"), castPanel = $("cast");
const nodesLayer = $("nodes"), edgesLayer = $("edges"), bandsLayer = $("bands"), defs = $("edge-defs");
const relation = $("relation"), fitButton = $("fit"), castToggle = $("cast-toggle"), castReopen = $("cast-reopen");
const fullscreenButton = $("fullscreen"), exitFullscreen = $("exit-fullscreen");
const castSearch = $("cast-search"), castFocusName = $("cast-focus-name"), stageStatus = $("stage-status");
const SVG = "http://www.w3.org/2000/svg";
const byId = new Map(CHARACTERS.map(c => [c.id, c]));
const shortOf = c => c.short ?? c.name;
const nameOf = c => c.tag ? `${c.name} (${c.tag})` : c.name;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const MAX_SCALE = 2.6;
const FULLSCREEN_CLASS = "atlas-fullscreen";

// Sizes mirror atlas.css and atlas-core.js: focus, direct neighbour, muted one-hop context.
const RADIUS = { 0: 48, 1: 30, 2: 24 };
const LABEL_HALF = { 0: 80, 1: 70, 2: 56 };
const LABEL_BOTTOM = { 0: 26, 1: 22, 2: 18 };

let focus = DEFAULT_FOCUS;
let route = null;               // chosen ending, or null for what all share
let visible = [];
let layout = null;
let shown = new Map();
let view = { x: 0, y: 0, scale: 1 };
let home = view;
let animation = 0;

// ---- Elements -----------------------------------------------------------
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const svg = (tag, attributes = {}) => {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
};
const sample = (viewBox = "0 0 40 14") => svg("svg", { viewBox, class: "legend-sample", "aria-hidden": "true", focusable: "false" });

for (const type of Object.keys(RELATION_TYPES)) {
  const marker = svg("marker", {
    id: `arrow-${type}`, class: "arrow-marker", "data-type": type, viewBox: "0 0 10 10",
    refX: "9.2", refY: "5", markerWidth: "10.5", markerHeight: "10.5", orient: "auto-start-reverse", markerUnits: "userSpaceOnUse",
  });
  marker.append(svg("path", { d: "M0 0.4 L10 5 L0 9.6 Z" }));
  defs.append(marker);
}

// Channels sit on the line and never change the type's own stroke pattern.
function makeMarks(flags) {
  const g = svg("g", { class: "edge-marks" });
  if (flags.route) g.append(svg("polygon", { class: "edge-mark is-route-mark", points: "0,-5.2 5.2,0 0,5.2 -5.2,0" }));
  else if (flags.dlc) g.append(svg("rect", { class: "edge-mark is-dlc-mark", x: "-4.2", y: "-4.2", width: "8.4", height: "8.4", rx: "1" }));
  if (flags.makeshift) {
    const m = svg("g", { class: "edge-mark is-makeshift-mark" });
    m.append(svg("path", { d: "M-6.5 -1.6 Q-3.2 -5.4 0 -1.6 T6.5 -1.6" }));
    m.append(svg("path", { d: "M-6.5 2.6 Q-3.2 -1.2 0 2.6 T6.5 2.6" }));
    g.append(m);
  }
  return g;
}

const edges = RELATIONSHIPS.map(data => {
  const g = svg("g", { class: "edge", "data-type": data.type, "data-id": data.id, "data-a": data.a, "data-b": data.b });
  if (data.route) g.classList.add("is-route");
  if (data.dlc) g.classList.add("is-dlc");
  if (data.makeshift) g.classList.add("is-makeshift");
  if (data.directed) g.classList.add("is-directed");
  const halo = svg("path", { class: "edge-halo" });
  const line = svg("path", { class: "edge-line" });
  if (data.directed) line.setAttribute("marker-end", `url(#arrow-${data.type})`);
  const marks = makeMarks(data);
  marks.setAttribute("transform", "translate(0 0)");
  g.append(halo, line, marks);
  g.hidden = true;
  edgesLayer.append(g);
  const sources = data.sources.map(id => SOURCES[id].title + (id === "game-text" ? ` (${data.where})` : ""));
  return { data, group: g, g, halo, line, marks, bend: 0, scope: scopeText(data, ROUTES), sources, on: false };
});

// ---- Characters ---------------------------------------------------------
const nodes = new Map(CHARACTERS.map(c => {
  const button = el("button", "node");
  button.type = "button";
  button.dataset.id = c.id;
  const face = el("span", "node-face", c.initials);
  const name = el("span", "node-name", shortOf(c));
  button.append(face, name);
  if (markOf(c)) {
    const mark = el("span", "node-mark");
    mark.dataset.mark = markOf(c);
    button.append(mark);
  }
  button.addEventListener("click", () => refocus(c.id));
  button.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") setHover(c.id); });
  button.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") clearHover(c.id); });
  button.addEventListener("focus", () => { if (button.matches(":focus-visible")) { reveal(c.id); setHover(c.id); } });
  button.addEventListener("blur", () => clearHover(c.id));
  return [c.id, { button, face, name }];
}));

const cast = new Map();
const dyadRows = new Map();
const closedGroups = new Set();
let castMatches = new Set(CHARACTERS.map(c => c.id));
const castSections = new Map();
function castButton(c) {
  const button = el("button", "cast-node");
  button.type = "button";
  button.dataset.id = c.id;
  const face = el("span", "cast-face", c.initials);
  const name = el("span", "cast-name", shortOf(c));
  button.append(face, name);
  if (markOf(c)) {
    const mark = el("span", "cast-mark");
    mark.dataset.mark = markOf(c);
    button.append(mark);
  }
  button.addEventListener("click", () => refocus(c.id));
  button.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") setHover(c.id); });
  button.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") clearHover(c.id); });
  button.addEventListener("focus", () => { if (button.matches(":focus-visible")) setHover(c.id); });
  button.addEventListener("blur", () => clearHover(c.id));
  return button;
}
function bridgeSvg(makeshift) {
  const s = svg("svg", { viewBox: "0 0 30 12", "aria-hidden": "true", focusable: "false" });
  s.append(svg("path", { class: "bridge-line", d: "M1 6H29" }));
  if (makeshift) {
    const glyph = svg("text", { class: "bridge-glyph", x: "15", y: "9.6", "text-anchor": "middle" });
    glyph.textContent = "\u2248";
    s.append(glyph);
  }
  return s;
}
function renderCast() {
  const bank = $("cast-bank");
  bank.replaceChildren();
  cast.clear();
  dyadRows.clear();
  castSections.clear();
  for (const [key, group] of Object.entries(GROUPS)) {
    const section = el("section", "cast-group");
    section.dataset.group = key;
    const title = el("h3");
    title.id = `cast-group-${key}`;
    const members = key === "pair" ? dyads(RELATIONSHIPS).flatMap(d => [d.a, d.b])
      : CHARACTERS.filter(x => groupOf(x) === key).map(x => x.id);
    const toggle = el("button", "cast-group-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-controls", `cast-list-${key}`);
    toggle.append(document.createTextNode(group.name), el("span", "cast-group-count", String(members.length)));
    toggle.addEventListener("click", () => {
      if (closedGroups.has(key)) closedGroups.delete(key); else closedGroups.add(key);
      applyCastFilter();
    });
    title.append(toggle);
    section.setAttribute("aria-labelledby", title.id);
    section.append(title);
    let list;
    if (key === "pair") {
      list = el("div", "cast-list cast-dyads");
      for (const { a, b, edge } of dyads(RELATIONSHIPS)) {
        const row = el("div", "cast-dyad");
        row.dataset.dyad = `${a}|${b}`;
        if (edge.makeshift) row.dataset.makeshift = "true";
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", `${nameOf(byId.get(a))} and ${nameOf(byId.get(b))}: ${edge.makeshift ? "makeshift contract" : "formal contract"}`);
        const bridge = el("span", "cast-bridge");
        bridge.setAttribute("aria-hidden", "true");
        bridge.append(bridgeSvg(edge.makeshift));
        const left = castButton(byId.get(a)), right = castButton(byId.get(b));
        row.append(left, bridge, right);
        if (edge.makeshift) row.append(el("span", "cast-bridge-text", "\u2248 makeshift"));
        list.append(row);
        cast.set(a, { button: left, face: left.querySelector(".cast-face"), group: key });
        cast.set(b, { button: right, face: right.querySelector(".cast-face"), group: key });
        dyadRows.set(a, row);
        dyadRows.set(b, row);
      }
    } else {
      list = el("div", "cast-list");
      for (const c of CHARACTERS.filter(x => groupOf(x) === key)) {
        const btn = castButton(c);
        list.append(btn);
        cast.set(c.id, { button: btn, face: btn.querySelector(".cast-face"), group: key });
      }
    }
    list.id = `cast-list-${key}`;
    section.append(list);
    castSections.set(key, { section, toggle, list, members });
    bank.append(section);
  }
  bank.append(el("p", "atlas-cast-empty", "No characters match that search."));
  applyCastFilter();
}

const searchText = c => [
  c.name, c.short, c.id, ...c.aliases, c.role, GROUPS[groupOf(c)].name,
  markOf(c) ? MARKS[markOf(c)] : "",
].filter(Boolean).map(fileKey).join(" ");
const searchIndex = new Map(CHARACTERS.map(c => [c.id, searchText(c)]));

function applyCastFilter() {
  const terms = castSearch.value.normalize("NFKD").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const searching = terms.length > 0;
  const matches = new Set(CHARACTERS.filter(c => terms.every(term => searchIndex.get(c.id).includes(term))).map(c => c.id));
  castMatches = matches;
  for (const [id, entry] of cast) {
    entry.button.hidden = searching && !matches.has(id);
    entry.button.classList.toggle("is-match", searching && matches.has(id));
  }
  for (const [key, { toggle, list, members }] of castSections) {
    const inGroup = searching ? members.some(id => matches.has(id)) : !closedGroups.has(key);
    list.hidden = !inGroup;
    toggle.setAttribute("aria-expanded", String(inGroup));
    toggle.parentElement.hidden = searching && !inGroup;
    if (key === "pair") for (const row of list.querySelectorAll(".cast-dyad")) {
      const [a, b] = row.dataset.dyad.split("|");
      row.hidden = searching && !matches.has(a) && !matches.has(b);
    }
  }
  $("cast-bank").querySelector(".atlas-cast-empty").hidden = !searching || matches.size > 0;
  updateCastCount();
}
function updateCastCount() {
  const total = CHARACTERS.length, shown = castMatches.size;
  const count = $("cast-count");
  count.textContent = String(shown);
  count.parentElement.replaceChildren(count, document.createTextNode(
    castSearch.value.trim() ? ` of ${total} found` : " characters"));
}

// ---- Legend -------------------------------------------------------------
function renderLegend() {
  for (const [type, name] of Object.entries(RELATION_TYPES)) {
    const item = el("li");
    const s = sample("0 0 36 12");
    const g = svg("g", { "data-type": type });
    g.append(svg("path", { class: "edge-line legend-line", d: "M2 6H34" }));
    s.append(g);
    item.append(s, name);
    $("legend-list").append(item);
  }
  const channel = (label, build) => {
    const item = el("li");
    const s = sample();
    build(s);
    item.append(s, label);
    $("legend-channels").append(item);
  };
  channel("Directed: the arrow points from the one who acts to the one acted on.", s => {
    const g = svg("g", { "data-type": "conflict" });
    g.append(svg("path", { class: "edge-line legend-line", d: "M2 7H29", "marker-end": "url(#arrow-conflict)" }));
    s.append(g);
  });
  channel("Chosen ending only: a diamond sits on the line.", s => {
    const g = svg("g", { "data-type": "bond" });
    g.append(svg("path", { class: "edge-line legend-line", d: "M2 7H38" }));
    const marks = makeMarks({ route: true });
    marks.setAttribute("transform", "translate(20 7)");
    g.append(marks);
    s.append(g);
  });
  channel("DLC only: an outlined square sits on the line.", s => {
    const g = svg("g", { "data-type": "alliance" });
    g.append(svg("path", { class: "edge-line legend-line", d: "M2 7H38" }));
    const marks = makeMarks({ dlc: 1 });
    marks.setAttribute("transform", "translate(20 7)");
    g.append(marks);
    s.append(g);
  });
  channel("Makeshift contract: \u2248 sits on the line and on its cast bridge.", s => {
    const g = svg("g", { "data-type": "contract" });
    g.append(svg("path", { class: "edge-line legend-line", d: "M2 7H38" }));
    const marks = makeMarks({ makeshift: true });
    marks.setAttribute("transform", "translate(20 7)");
    g.append(marks);
    s.append(g);
  });
  channel("Formal contract: a solid bridge in the cast bank.", s => {
    const g = svg("g", { class: "legend-bridge" });
    g.append(svg("path", { class: "bridge-line", d: "M4 7H36" }));
    s.append(g);
  });
  for (const [band, label] of [[1, "Closest ties (inner ring)"], [2, "Close ties (middle ring)"], [3, "Wider ties (outer ring)"]]) {
    const item = el("li");
    const swatch = el("span", "band-swatch");
    swatch.dataset.band = String(band);
    swatch.setAttribute("aria-hidden", "true");
    item.append(swatch, label);
    $("legend-bands").append(item);
  }
  for (const [mark, name] of Object.entries(MARKS)) {
    const item = el("li");
    const dot = el("span", "node-mark");
    dot.dataset.mark = mark;
    dot.setAttribute("aria-hidden", "true");
    item.append(dot, name);
    $("legend-marks").append(item);
  }
}

let hoverId = null, hoverEdge = null, pinned = null, pinnedSource = null, named = null, suppressHover = false;
let adjacency = new Map();
let lastMouse = null;
// Closing details can expose a node or line beneath the stationary pointer.
// Do not re-open details until the visitor intentionally moves or tabs.
document.addEventListener("pointermove", event => {
  if (event.pointerType !== "mouse") return;
  const moved = !lastMouse || lastMouse.x !== event.clientX || lastMouse.y !== event.clientY;
  lastMouse = { x: event.clientX, y: event.clientY };
  if (!suppressHover || !moved) return;
  suppressHover = false;
  const button = event.target.closest?.(".node, .cast-node");
  if (button) setHover(button.dataset.id);
}, true);
document.addEventListener("keydown", event => {
  if (event.key === "Tab") suppressHover = false;
}, true);

const radiusOf = id => RADIUS[layout.level.get(id)] ?? 22;
const shownScope = edge => edge.data.route ? (ROUTES[route] ?? edge.scope) : edge.scope;
const sourceText = edge => edge.sources.join("; ");
const evidenceOf = edge => `${edge.data.note} Source: ${sourceText(edge)}.`;
const titleOf = ({ a, b, directed }) => `${nameOf(byId.get(a))} ${directed ? "\u2192" : "and"} ${nameOf(byId.get(b))}`;
const spokenOf = ({ a, b, directed }) => `${nameOf(byId.get(a))} ${directed ? "to" : "and"} ${nameOf(byId.get(b))}`;
const curve = edge => bow(shown.get(edge.data.a), shown.get(edge.data.b), edge.bend);
function trimmed(edge) {
  return trimCurve(curve(edge), RADIUS[layout.level.get(edge.data.a)] + 3, RADIUS[layout.level.get(edge.data.b)] + 4);
}
const dOf = line => `M${line.p.x.toFixed(1)} ${line.p.y.toFixed(1)}Q${line.c.x.toFixed(1)} ${line.c.y.toFixed(1)} ${line.q.x.toFixed(1)} ${line.q.y.toFixed(1)}`;

// ---- Drawing ------------------------------------------------------------
function draw() {
  for (const [id, point] of shown) {
    const entry = nodes.get(id);
    const level = layout.level.get(id);
    if (!entry || level === undefined) continue;
    entry.button.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px) translate(-50%, -${RADIUS[level]}px)`;
  }
  for (const edge of edges) {
    if (!edge.on) continue;
    const line = trimmed(edge);
    if (line.empty) { edge.line.setAttribute("d", ""); edge.halo.setAttribute("d", ""); edge.marks.style.display = "none"; continue; }
    const d = dOf(line);
    edge.line.setAttribute("d", d);
    edge.halo.setAttribute("d", d);
    const mid = pointAt(line, 0.5);
    edge.marks.style.display = "";
    edge.marks.setAttribute("transform", `translate(${mid.x.toFixed(1)} ${mid.y.toFixed(1)})`);
  }
  updateStatus();
  placeRelation();
}

function drawBands() {
  const ring = (radius, key, extra = "") => svg("ellipse", {
    class: `band${extra}`, "data-band": key, cx: "0", cy: "0",
    rx: (radius * layout.stretchX).toFixed(1), ry: (radius * layout.stretchY).toFixed(1),
  });
  const shapes = layout.rings.map(r => ring(r.radius, String(r.band)));
  if (layout.context.length) shapes.push(ring(layout.contextRadius, "context", " is-context"));
  bandsLayer.replaceChildren(...shapes);
}

// ---- Describing the view ------------------------------------------------
function describe() {
  for (const [id, { button }] of nodes) {
    const c = byId.get(id), level = layout.level.get(id);
    const links = edges.filter(edge => edge.on && (edge.data.a === id || edge.data.b === id));
    let detail;
    if (id === focus) detail = "Current centre";
    else if (level === 1) detail = `${links.map(e => e.data.label + (e.scope ? `, ${shownScope(e)}` : "")).join("; ")}, with ${nameOf(byId.get(focus))}`;
    else if (level === 2) detail = "One step beyond the direct links";
    else detail = "Not on the current stage";
    const full = `${nameOf(c)}, ${c.role}`;
    button.setAttribute("aria-label", `${full.includes(shortOf(c)) ? "" : `${shortOf(c)}: `}${full}. ${detail}`);
    if (links.length) button.setAttribute("aria-description", links.map(evidenceOf).join(" "));
    else button.removeAttribute("aria-description");
    button.classList.toggle("is-focus", id === focus);
    button.classList.toggle("is-direct", level === 1);
    button.classList.toggle("is-context", level === 2);
    if (id === focus) button.setAttribute("aria-current", "true"); else button.removeAttribute("aria-current");
  }
  for (const [id, { button }] of cast) {
    const c = byId.get(id);
    button.setAttribute("aria-label", `${nameOf(c)}, ${c.role}${id === focus ? ". Current centre" : ""}`);
    button.classList.toggle("is-current", id === focus);
    if (id === focus) button.setAttribute("aria-current", "true"); else button.removeAttribute("aria-current");
  }
  castFocusName.textContent = nameOf(byId.get(focus));
  $("pick-image").textContent = `Choose image for ${shortOf(byId.get(focus))}`;
}

function orderNodes() {
  const angle = ({ x, y }) => (Math.atan2(x, -y) + 2 * Math.PI) % (2 * Math.PI);
  const active = document.activeElement;
  const order = [...layout.position.keys()].sort((m, n) =>
    layout.level.get(m) - layout.level.get(n) || angle(layout.position.get(m)) - angle(layout.position.get(n)));
  nodesLayer.replaceChildren(...order.map(id => nodes.get(id).button));
  if (active?.classList?.contains("node")) active.focus({ preventScroll: true });
}

// ---- Focus and arrangement ----------------------------------------------
function arrange({ animate = false, keepView = false } = {}) {
  visible = onRoute(RELATIONSHIPS, route);
  adjacency = new Map(CHARACTERS.map(c => [c.id, new Set()]));
  for (const e of visible) { adjacency.get(e.a).add(e.b); adjacency.get(e.b).add(e.a); }
  const aspect = stage.clientWidth / Math.max(1, stage.clientHeight);
  layout = constellationLayout(CHARACTERS, visible, focus, { aspect });
  const drawn = visible.filter(e => (e.a === focus || e.b === focus) && layout.position.has(e.a) && layout.position.has(e.b));
  const on = new Set(drawn), routeSet = new Set(visible);
  const bends = chooseBends(drawn, layout.position);
  for (const edge of edges) {
    edge.on = on.has(edge.data);
    edge.routeOn = routeSet.has(edge.data);
    edge.group.toggleAttribute("hidden", !edge.on);
    edge.group.classList.toggle("is-direct", edge.on);
    edge.bend = bends.get(edge.data.id) ?? 0;
  }
  pinned = null;
  pinnedSource = null;
  hoverId = null;
  hoverEdge = null;
  named = null;
  relation.hidden = true;
  relation.replaceChildren();
  relation.classList.remove("is-pinned");
  delete relation.dataset.type;
  delete relation.dataset.id;
  drawBands();
  orderNodes();
  describe();
  refreshHighlight();
  home = framing();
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
    const next = new Map();
    for (const [id, to] of layout.position) {
      const old = from.get(id) ?? from.get(focus) ?? to;
      next.set(id, { x: mix(old.x, to.x), y: mix(old.y, to.y) });
    }
    shown = next;
    setView({ scale: mix(fromView.scale, target.scale), x: mix(fromView.x, target.x), y: mix(fromView.y, target.y) });
    draw();
    animation = requestAnimationFrame(step);
  };
  animation = requestAnimationFrame(step);
}

function refocus(id) {
  if (!byId.has(id) || id === focus) return;
  focus = id;
  arrange({ animate: true });
  const count = new Set(edges.filter(e => e.on).map(e => e.data.a === id ? e.data.b : e.data.a)).size;
  $("announce").textContent = `${nameOf(byId.get(id))} is now the centre, linked to ${count} ${count === 1 ? "character" : "characters"}.`;
}

// Changing the ending keeps the centre and the current view.
function chooseRoute(value) {
  route = Object.hasOwn(ROUTES, value) ? value : null;
  arrange({ animate: true, keepView: true });
  const own = edges.filter(e => e.on && e.data.route).map(e => e.data.label);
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

// ---- Framing, pan and zoom ----------------------------------------------
function bounds(reach = Infinity) {
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  for (const [id, p] of layout.position) {
    const level = layout.level.get(id);
    if (level > reach) continue;
    const rad = RADIUS[level] ?? 22, half = Math.max(rad, LABEL_HALF[level] ?? 46);
    l = Math.min(l, p.x - half); r = Math.max(r, p.x + half);
    t = Math.min(t, p.y - rad); b = Math.max(b, p.y + rad + (LABEL_BOTTOM[level] ?? 20));
  }
  if (!Number.isFinite(l)) return { l: -100, r: 100, t: -100, b: 100 };
  return { l: l - 14, r: r + 14, t: t - 14, b: b + 14 };
}
const around = ({ l, r, t, b }) => ({ l: Math.min(l, -r), r: Math.max(r, -l), t: Math.min(t, -b), b: Math.max(b, -t) });
const fitScale = box => Math.min(stage.clientWidth / Math.max(1, box.r - box.l), stage.clientHeight / Math.max(1, box.b - box.t));
// The focus always sits in the middle. Everyone shows when names stay readable,
// otherwise as much as stays readable; Fit, pan or the cast reaches the rest.
function framing() {
  const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
  const readable = w < 520 ? 0.58 : w < 760 ? 0.62 : 0.68;
  const scale = [bounds(), bounds(1)].map(box => fitScale(around(box))).find(fit => fit >= readable) ?? readable;
  return { scale: Math.min(1.5, scale), x: w / 2, y: h / 2 };
}
function setView({ x, y, scale }) {
  const box = bounds(), w = stage.clientWidth, h = stage.clientHeight;
  view = {
    scale,
    x: Math.min(w / 2 - box.l * scale, Math.max(w / 2 - box.r * scale, x)),
    y: Math.min(h / 2 - box.t * scale, Math.max(h / 2 - box.b * scale, y)),
  };
  world.style.transform = `translate(${view.x.toFixed(1)}px, ${view.y.toFixed(1)}px) scale(${view.scale})`;
  updateStatus();
  placeRelation();
}
// Honest stage accounting: offstage characters are never silently missing.
function updateStatus() {
  const area = stage.getBoundingClientRect();
  let visible = 0;
  for (const [id, point] of shown) {
    const level = layout?.level.get(id);
    if (level === undefined) continue;
    const x = point.x * view.scale + view.x, y = point.y * view.scale + view.y;
    if (x >= 0 && x <= area.width && y >= 0 && y <= area.height) visible++;
  }
  const total = shown.size;
  stageStatus.textContent = visible === total
    ? `${total} of ${CHARACTERS.length} on stage`
    : `${visible} of ${total} shown · ${total - visible} beyond stage — use Fit or pan`;
}
function fitAll() {
  setView({ scale: Math.min(MAX_SCALE, fitScale(bounds())), x: stage.clientWidth / 2, y: stage.clientHeight / 2 });
  $("announce").textContent = `Fit ${shown.size} characters on the stage.`;
}
function setCastCollapsed(collapsed) {
  if (workspace.classList.contains("is-cast-collapsed") === collapsed) return;
  if (collapsed && castPanel.contains(document.activeElement)) castToggle.focus({ preventScroll: true });
  workspace.classList.toggle("is-cast-collapsed", collapsed);
  castToggle.setAttribute("aria-expanded", String(!collapsed));
  castToggle.textContent = collapsed ? "Show cast" : "Hide cast";
  castReopen.hidden = !collapsed;
  if (collapsed) castReopen.focus({ preventScroll: true });
  arrange();
}
function setFullscreen(on) {
  if (document.documentElement.classList.contains(FULLSCREEN_CLASS) === on) return;
  document.documentElement.classList.toggle(FULLSCREEN_CLASS, on);
  fullscreenButton.setAttribute("aria-pressed", String(on));
  fullscreenButton.textContent = on ? "Exit fullscreen" : "Fullscreen";
  exitFullscreen.hidden = !on;
  (on ? exitFullscreen : fullscreenButton).focus({ preventScroll: true });
  arrange();
}
function zoom(factor, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) {
  const scale = Math.min(MAX_SCALE, Math.max(Math.min(0.3, fitScale(bounds())), view.scale * factor));
  const k = scale / view.scale;
  setView({ scale, x: cx - (cx - view.x) * k, y: cy - (cy - view.y) * k });
}
const pan = (dx, dy) => setView({ ...view, x: view.x + dx, y: view.y + dy });

// Keyboard focus must never land off screen.
function reveal(id) {
  const entry = nodes.get(id);
  if (!entry || entry.button.parentNode !== nodesLayer) return;
  const box = entry.button.getBoundingClientRect(), area = stage.getBoundingClientRect(), pad = 56;
  pan(
    Math.max(0, area.left + pad - box.left) - Math.max(0, box.right - area.right + pad),
    Math.max(0, area.top + pad - box.top) - Math.max(0, box.bottom - area.bottom + pad));
  stage.scrollIntoView({ block: "nearest", behavior: "instant" });
}
function reset() {
  if (focus !== DEFAULT_FOCUS) refocus(DEFAULT_FOCUS);
  else { arrange(); $("announce").textContent = "View reset."; }
}
$("reset").addEventListener("click", reset);
$("zoom-in").addEventListener("click", () => zoom(1.3));
$("zoom-out").addEventListener("click", () => zoom(1 / 1.3));
fitButton.addEventListener("click", fitAll);
castToggle.addEventListener("click", () => setCastCollapsed(!workspace.classList.contains("is-cast-collapsed")));
castReopen.addEventListener("click", () => setCastCollapsed(false));
fullscreenButton.addEventListener("click", () => setFullscreen(!document.documentElement.classList.contains(FULLSCREEN_CLASS)));
exitFullscreen.addEventListener("click", () => setFullscreen(false));
castSearch.addEventListener("input", applyCastFilter);

// ---- Isolation and the evidence card ------------------------------------
function setHover(id) {
  if (pinned || suppressHover) return;
  if (hoverId === id && !hoverEdge) return;
  hoverId = id;
  hoverEdge = null;
  refreshHighlight();
}
function clearHover(id) {
  if (pinned || hoverId !== id) return;
  hoverId = null;
  refreshHighlight();
}
function setEdgeHover(edge) {
  if (pinned) return;
  if (suppressHover) return;
  if (hoverEdge === edge) return;
  hoverEdge = edge;
  if (edge) hoverId = null;
  refreshHighlight();
}

function refreshHighlight() {
  const single = pinned ?? hoverEdge;
  const isolating = Boolean(single || hoverId);
  for (const host of [stage, castPanel]) {
    host.classList.toggle("has-hover", isolating);
    host.classList.toggle("has-pinned", Boolean(pinned));
  }
  let lit = new Set(), linked = null;
  if (single) {
    lit = new Set([single]);
    linked = new Set([single.data.a, single.data.b]);
  } else if (hoverId) {
    lit = new Set(edges.filter(e => e.on && (e.data.a === hoverId || e.data.b === hoverId)));
    linked = new Set([hoverId, ...(adjacency.get(hoverId) ?? [])]);
  }
  for (const edge of edges) {
    edge.group.classList.toggle("is-lit", lit.has(edge));
    edge.group.classList.toggle("is-pinned", edge === pinned);
    edge.group.classList.toggle("is-edge-hover", edge === hoverEdge);
  }
  for (const [id, { button }] of nodes) {
    button.classList.toggle("is-linked", Boolean(linked?.has(id)));
    button.classList.toggle("is-active", id === hoverId || Boolean(single && (single.data.a === id || single.data.b === id)));
  }
  for (const [id, { button }] of cast) {
    button.classList.toggle("is-linked", Boolean(linked?.has(id)));
    button.classList.toggle("is-active", id === hoverId || Boolean(single && (single.data.a === id || single.data.b === id)));
  }
  let listed = [];
  if (pinned) listed = [pinned];
  else if (hoverEdge) listed = [hoverEdge];
  else if (hoverId && hoverId !== focus) {
    listed = edges.filter(e => e.on && (e.data.a === hoverId || e.data.b === hoverId))
      .sort((m, n) => Number(Boolean(m.scope)) - Number(Boolean(n.scope)));
  }
  named = listed[0] ?? null;
  renderRelation(listed);
  stage.classList.toggle("on-line", Boolean(hoverEdge));
}

function renderRelation(listed) {
  if (!listed.length) {
    relation.hidden = true;
    relation.classList.remove("is-pinned");
    relation.replaceChildren();
    delete relation.dataset.type;
    delete relation.dataset.id;
    return;
  }
  const edge = listed[0], data = edge.data;
  relation.dataset.type = data.type;
  relation.dataset.id = data.id;
  if (pinned) {
    relation.classList.add("is-pinned");
    const head = el("div", "relation-head");
    const title = el("span", "relation-title", titleOf(data));
    const close = el("button", "relation-close", "\u00d7");
    close.type = "button";
    close.setAttribute("aria-label", "Close relationship details");
    close.addEventListener("click", event => { event.stopPropagation(); unpin(true); });
    head.append(title, close);
    const parts = [
      head,
      el("span", "relation-type", RELATION_TYPES[data.type]),
      el("strong", "relation-label", data.label),
    ];
    const scope = shownScope(edge);
    if (scope) parts.push(el("small", "relation-scope", scope));
    if (data.caveat) parts.push(el("p", "relation-caveat", data.caveat));
    parts.push(el("p", "relation-note", data.note));
    const sources = el("p", "relation-sources");
    sources.append("Source: ");
    data.sources.forEach((id, index) => {
      if (index) sources.append("; ");
      const info = SOURCES[id];
      const label = info.title + (id === "game-text" ? ` (${data.where})` : "");
      if (info.url) {
        const link = el("a", "", label);
        link.href = info.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        sources.append(link);
      } else sources.append(label);
    });
    parts.push(sources);
    relation.replaceChildren(...parts);
  } else {
    relation.classList.remove("is-pinned");
    const parts = [];
    for (const item of listed) {
      parts.push(el("strong", "relation-label", item.data.label));
      const scope = shownScope(item);
      if (scope) parts.push(el("small", "relation-scope", scope));
    }
    relation.replaceChildren(...parts);
  }
  relation.hidden = false;
  placeRelation();
}

function pin(edge, source = null) {
  if (!edge || !edge.on) { if (pinned) unpin(false); return; }
  suppressHover = false;
  pinned = edge;
  hoverId = null;
  hoverEdge = null;
  pinnedSource = source ?? (stage.contains(document.activeElement) ? document.activeElement : stage);
  refreshHighlight();
  const data = edge.data, scope = shownScope(edge);
  $("announce").textContent = `${spokenOf(data)}: ${data.label}${scope ? `, ${scope}` : ""}. ${evidenceOf(edge)}`;
}
function unpin(restoreFocus = false) {
  const source = pinnedSource;
  pinned = null;
  pinnedSource = null;
  if (restoreFocus) {
    hoverEdge = null;
    hoverId = null;
    suppressHover = true; // crossing a line on the way to the close button is not a new selection
  }
  refreshHighlight();
  if (restoreFocus && source?.isConnected) source.focus({ preventScroll: true });
  else if (restoreFocus) stage.focus({ preventScroll: true });
}

// Cycles the drawn links that belong to a focused character or a direct link.
function cycleEvidence(id, source = null) {
  if (!id || !layout) return;
  const list = edges.filter(e => e.on && (id === focus || e.data.a === id || e.data.b === id))
    .sort((m, n) => Number(Boolean(m.scope)) - Number(Boolean(n.scope)));
  if (!list.length) { if (pinned) unpin(false); return; }
  const next = list[list.indexOf(pinned) + 1] ?? null;
  if (next) pin(next, source ?? (stage.contains(document.activeElement) ? document.activeElement : stage));
  else unpin(false);
}

// The details card sits on the stage, clear of the two portraits it describes.
function placeRelation() {
  if (!named || relation.hidden || !layout) return;
  const w = relation.offsetWidth / 2, h = relation.offsetHeight / 2;
  if (!w || !h) return;
  const sw = stage.clientWidth, sh = stage.clientHeight;
  const keepValue = (value, half, size) => Math.max(half + 6, Math.min(size - half - 6, value));
  const line = curve(named);
  const spots = [];
  for (const t of [0.5, 0.42, 0.58, 0.34, 0.66]) {
    const at = pointAt(line, t);
    const px = at.x * view.scale + view.x, py = at.y * view.scale + view.y;
    const offsets = pinned ? [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 9], [0, -9]] : [[0, 0]];
    for (const [right, down] of offsets) spots.push([keepValue(px + right * (w + 14), w, sw), keepValue(py + down * (h + 14), h, sh), px, py]);
  }
  // On a narrow stage the largest evidence card may only fit along an edge;
  // search the open space too, so labels and portraits stay clear.
  if (pinned) {
    for (const x of [keepValue(sw / 2, w, sw), keepValue(w + 10, w, sw), keepValue(sw - w - 10, w, sw)]) {
      for (const y of [keepValue(h + 10, h, sh), keepValue(sh - h - 10, h, sh)]) spots.push([x, y, sw / 2, sh / 2]);
    }
    const stepX = Math.max(28, (sw - 2 * w) / 8), stepY = Math.max(28, (sh - 2 * h) / 6);
    for (let x = keepValue(w + 8, w, sw); x <= keepValue(sw - w - 8, w, sw) + 0.1; x += stepX) {
      for (let y = keepValue(h + 8, h, sh); y <= keepValue(sh - h - 8, h, sh) + 0.1; y += stepY) {
        spots.push([x, y, sw / 2, sh / 2]);
      }
    }
  }
  const boxes = [];
  for (const [id, p] of shown) {
    const level = layout.level.get(id);
    if (level === undefined) continue;
    const r = RADIUS[level] * view.scale + 4;
    const nx = p.x * view.scale + view.x, ny = p.y * view.scale + view.y;
    // Include the name strip, not just the portrait disc, in label clearance.
    const halfW = Math.max(r, (LABEL_HALF[level] ?? 56) * view.scale);
    const top = ny - r, bottom = ny + r + (LABEL_BOTTOM[level] ?? 18) * view.scale;
    boxes.push({ id, nx, top, halfW, bottom, weight: id === named.data.a || id === named.data.b ? 60 : 1 });
  }
  let best = null;
  for (const [x, y, px, py] of spots) {
    let cost = Math.hypot(x - px, y - py) * 2;
    for (const box of boxes) {
      const dx = w + box.halfW - Math.abs(box.nx - x);
      const dy = Math.max(0, Math.min(y + h, box.bottom) - Math.max(y - h, box.top));
      if (dx > 0 && dy > 0) cost += dx * dy * box.weight;
    }
    if (!best || cost < best.cost) best = { x, y, cost };
  }
  if (best) relation.style.transform = `translate(${best.x.toFixed(1)}px, ${best.y.toFixed(1)}px) translate(-50%, -50%)`;
}

// The drawn line nearest the pointer, with a wider reach for fingers.
const local = event => { const r = stage.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top }; };
function edgeAt(event) {
  const point = local(event), x = (point.x - view.x) / view.scale, y = (point.y - view.y) / view.scale;
  let found = null, nearest = (event.pointerType === "mouse" ? 10 : 22) / view.scale;
  for (const edge of edges) {
    if (!edge.on) continue;
    const line = trimmed(edge);
    if (line.empty) continue;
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

// ---- Pan, zoom, keyboard and menus --------------------------------------
const pointers = new Map();
let travelled = 0, dragged = false;
const spread = () => {
  const [a, b] = [...pointers.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};

relation.addEventListener("pointerdown", event => event.stopPropagation());
relation.addEventListener("click", event => event.stopPropagation());

stage.addEventListener("pointerdown", event => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (event.target.closest(".atlas-relation, a, summary, input")) return;
  if (!pointers.size) { travelled = 0; dragged = false; }
  pointers.set(event.pointerId, local(event));
});
stage.addEventListener("pointermove", event => {
  if (!pointers.size && event.pointerType === "mouse" && !event.buttons && !stage.classList.contains("is-moving")
    && !event.target.closest(".atlas-relation, button, summary")) {
    setEdgeHover(edgeAt(event));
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
// A drag that ends on a character is not a selection. Keyboard activation has no pointer detail and always counts.
stage.addEventListener("click", event => {
  if (dragged && event.detail > 0) { event.preventDefault(); event.stopPropagation(); }
  dragged = false;
}, true);
stage.addEventListener("click", event => {
  if (event.target.closest(".node, .atlas-relation, a, button, summary") || stage.classList.contains("is-moving")) return;
  const edge = edgeAt(event);
  if (edge && edge === pinned) unpin(false);
  else if (edge) pin(edge, stage);
  else if (pinned) unpin(false);
});
stage.addEventListener("pointerleave", () => {
  if (pinned) return;
  if (!stage.contains(document.activeElement) || !document.activeElement.matches(".node:focus-visible")) {
    hoverId = null;
    hoverEdge = null;
    refreshHighlight();
  }
});
stage.addEventListener("wheel", event => {
  if (stage.classList.contains("is-moving")) return;
  event.preventDefault();
  const { x, y } = local(event);
  zoom(Math.exp(-Math.max(-120, Math.min(120, event.deltaY * (event.deltaMode ? 30 : 1))) * 0.0018), x, y);
}, { passive: false });

function evidenceKeys(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key !== "i" && event.key !== "I") return false;
  const button = event.target.closest?.(".node, .cast-node");
  const id = button ? button.dataset.id : focus;
  cycleEvidence(id, button ?? stage);
  return true;
}
stage.addEventListener("keydown", event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (evidenceKeys(event)) { event.preventDefault(); return; }
  const act = {
    ArrowLeft: () => pan(60, 0), ArrowRight: () => pan(-60, 0),
    ArrowUp: () => pan(0, 60), ArrowDown: () => pan(0, -60),
    "+": () => zoom(1.25), "=": () => zoom(1.25), "-": () => zoom(0.8), "0": reset,
    "f": fitAll, "F": fitAll,
  }[event.key];
  if (act) { event.preventDefault(); act(); }
});
castPanel.addEventListener("keydown", event => {
  if (evidenceKeys(event)) event.preventDefault();
});

const menus = [$("portraits"), $("legend")];
document.addEventListener("pointerdown", event => {
  for (const menu of menus) if (!menu.contains(event.target)) menu.open = false;
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if (pinned) { unpin(true); return; }
  for (const menu of menus) if (menu.open) { menu.open = false; menu.querySelector("summary").focus(); return; }
  if (document.documentElement.classList.contains(FULLSCREEN_CLASS)) setFullscreen(false);
});

// ---- Local portraits ----------------------------------------------------
// Chosen images are kept as blobs in this browser only. Both the stage and
// the cast bank show the same verified portrait or the same dashed initials.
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
function facesOf(id) {
  return [nodes.get(id)?.face, cast.get(id)?.face].filter(Boolean);
}
function countPortraits() {
  $("clear-images").hidden = urls.size === 0;
  for (const host of [stage, workspace, castPanel]) host.classList.toggle("has-portraits", urls.size > 0);
  updateFallbackTitles();
}
function updateFallbackTitles() {
  const any = urls.size > 0;
  for (const c of CHARACTERS) {
    const text = urls.has(c.id) ? ""
      : `Initials for ${nameOf(c)}: ${any ? "no verified portrait exists" : "no portrait loaded"}.`;
    for (const face of facesOf(c.id)) {
      if (text) face.title = text;
      else face.removeAttribute("title");
    }
  }
}
function showInitials(id) {
  for (const face of facesOf(id)) {
    face.classList.remove("has-image");
    face.replaceChildren(byId.get(id).initials);
  }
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
  for (const face of facesOf(id)) {
    const copy = new Image();
    copy.alt = "";
    copy.draggable = false;
    copy.src = url;
    face.classList.add("has-image");
    face.replaceChildren(copy);
  }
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
renderCast();
renderLegend();
countPortraits();
shown = new Map(CHARACTERS.map(c => [c.id, { x: 0, y: 0 }]));
arrange();
let size = `${stage.clientWidth}x${stage.clientHeight}`;
new ResizeObserver(() => {
  const next = `${stage.clientWidth}x${stage.clientHeight}`;
  if (next !== size) { size = next; arrange(); }
}).observe(stage);
restorePortraits();
