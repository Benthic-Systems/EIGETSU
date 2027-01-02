// SPDX-License-Identifier: GPL-3.0-only
// Character Atlas view: a story-scoped network with a cast directory.
// Plain SVG and HTML buttons. Portraits stay in the visitor's browser.
import * as catalogue from "./atlas-data.js";
import { DEFAULT_FOCUS } from "./atlas-data.js";
import { readSpoilerProtection, saveSpoilerProtection, createSpoilerSafeCatalogue, projectLayout, projectBends } from "./atlas-spoilers.js";
const spoilerSafe=readSpoilerProtection(window);
const safeCatalogue=spoilerSafe?createSpoilerSafeCatalogue():null;
const { CHARACTERS,GROUPS,MARKS,RELATION_TYPES,RELATIONSHIPS,ROUTES,SOURCES }=safeCatalogue??catalogue;
import {
  bow, chooseBends, overviewLayout, dyads, fileKey, groupOf as originalGroupOf, IMAGE_NAME, markOf, matchPortraits,
  inScope, sharedEdge, pointAt, scopeText, trimCurve, networkStats, recordContext,
} from "./atlas-core.js";

const $ = id => document.getElementById(id);
const groupOf=c=>c.masked?"hidden":originalGroupOf(c);
document.documentElement.classList.toggle("atlas-spoiler-safe",spoilerSafe);
const spoilerToggle=$("spoiler-toggle"), spoilerConfirm=$("spoiler-confirm");
spoilerToggle.setAttribute("aria-pressed",String(spoilerSafe));
spoilerToggle.textContent=spoilerSafe?"Show full story":"Hide spoilers";
$("spoiler-caption").textContent=spoilerSafe?"Spoiler protection on":"Full story & DLC spoilers";
spoilerToggle.title=spoilerSafe?"Reveal true names, unabridged story and DLC details":"Return to spoiler-safe overview";
spoilerToggle.addEventListener("click",()=>{
  if(spoilerSafe){$("spoiler-error").hidden=true;spoilerConfirm.showModal();$("spoiler-cancel").focus();}
  else {
    if(saveSpoilerProtection(window,true))location.reload();
    else { const url=new URL(location.href);url.searchParams.set("spoilers","safe");location.replace(url); }
  }
});
$("spoiler-cancel").addEventListener("click",()=>spoilerConfirm.close());
spoilerConfirm.addEventListener("close",()=>spoilerToggle.focus({preventScroll:true}));
$("spoiler-reveal").addEventListener("click",()=>{
  if(saveSpoilerProtection(window,false)){
    const url=new URL(location.href);url.searchParams.delete("spoilers");
    if(url.href!==location.href)location.replace(url);else location.reload();
  }
  else $("spoiler-error").hidden=false;
});
const stage = $("stage"), world = $("world"), workspace = $("workspace"), castPanel = $("cast");
const nodesLayer = $("nodes"), edgesLayer = $("edges"), defs = $("edge-defs");
const relation = $("relation"), fitButton = $("fit"), castToggle = $("cast-toggle"), castReopen = $("cast-reopen");
const fullscreenButton = $("fullscreen"), exitFullscreen = $("exit-fullscreen");
const castSearch = $("cast-search"), castFocusName = $("cast-focus-name"), stageStatus = $("stage-status");
const SVG = "http://www.w3.org/2000/svg";
const byId = new Map(CHARACTERS.map(c => [c.id, c]));
const shortOf = c => c.short ?? c.name;
const nameOf = c => c.tag ? `${c.name} (${c.tag})` : c.name;
const MAX_SCALE = 2.6;
const FULLSCREEN_CLASS = "atlas-fullscreen";

let mapSelection = null;
let route = "";                 // selected top-level context
let scenario = "";              // optional subview, never combined with another
let visible = [];
let layout = null;
let shown = new Map();
const anchors=new Map(), maps=new Map();
const mainContext = value => value === "" || Object.hasOwn(ROUTES,value);
const mainIds = new Set(["", ...Object.keys(catalogue.ROUTES)].flatMap(key=>inScope(catalogue.RELATIONSHIPS,key).flatMap(e=>[e.a,e.b])).map(id=>spoilerSafe?safeCatalogue.geometry.characterIds.get(id):id));
let mainFrame = null;
let view = { x: 0, y: 0, scale: 1 };
let cameraMotion=0, layoutRatio=1, statusTimer=0, size=null;
const gentleMotion=matchMedia("(prefers-reduced-motion: no-preference)");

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
  if (flags.route || (flags.scenario && !flags.dlc)) g.append(svg("polygon", { class: "edge-mark is-route-mark", points: "0,-5.2 5.2,0 0,5.2 -5.2,0" }));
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
  if(data.protected)g.classList.add("is-protected");
  if (data.route || (data.scenario && !data.dlc)) g.classList.add("is-route");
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
// Connector labels identify only documented ritual contract records. Other
// cast members never acquire faction affiliation from layout proximity.
const contractClass=new Map(dyads(catalogue.RELATIONSHIPS).map(({edge})=>[
  spoilerSafe?safeCatalogue.geometry.recordIds.get(edge.id):edge.id,
  edge.id.slice("contract-".length).replace(/^./,char=>char.toUpperCase()),
]));
const connectorLabels=new Map();
const connectorLayer=$("connector-labels");
for(const edge of edges){
  const label=contractClass.get(edge.data.id);
  const outcome=(!spoilerSafe&&edge.data.scenario?.startsWith("keian-"))?catalogue.SCENARIOS[edge.data.scenario]?.label:null;
  if(!label&&!outcome)continue;
  const badge=el("span",label?"connector-label faction-label":"connector-label outcome-label",
    label?label+(edge.data.makeshift?" ≈":""):outcome.replace(/ faction$/,""));
  badge.hidden=true;
  connectorLayer.append(badge);
  connectorLabels.set(edge,{badge,label,outcome});
}
let showOutcomeTags=false;
$("outcome-tags").addEventListener("change",event=>{showOutcomeTags=event.target.checked;updateLabels();});
const nodes = new Map(CHARACTERS.map(c => {
  const button = el("button", "node");
  button.type = "button";
  button.dataset.id = c.id;
  button.dataset.role = groupOf(c);
  const face = el("span", "node-face", c.initials);
  face.dataset.initials=c.initials;
  face.classList.toggle("is-obscured",Boolean(c.masked));
  const name = el("span", "node-name", c.masked ? "" : shortOf(c));
  name.hidden=Boolean(c.masked);
  button.append(face, name);
  if (markOf(c)) {
    const mark = el("span", "node-mark");
    mark.dataset.mark = markOf(c);
    button.append(mark);
  }
  button.addEventListener("click", () => selectOnMap(c.id));
  button.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") setHover(c.id); });
  button.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") clearHover(c.id); });
  button.addEventListener("focus", () => { if (button.matches(":focus-visible")) { reveal(c.id); setHover(c.id); } updateLabels(); });
  button.addEventListener("blur", () => {clearHover(c.id);requestAnimationFrame(updateLabels);});
  return [c.id, { button, face, name }];
}));

const cast = new Map();
const dyadRows = new Map();
const closedGroups = new Set();
let lastCastPerson=null, onlyUnlinked=false;
let castMatches = new Set(CHARACTERS.map(c => c.id));
const castSections = new Map();
function castButton(c) {
  const button = el("button", "cast-node");
  button.type = "button";
  button.dataset.id = c.id;
  button.dataset.role = groupOf(c);
  const face = el("span", "cast-face", c.initials);
  face.dataset.initials=c.initials;
  face.classList.toggle("is-obscured",Boolean(c.masked));
  const name = el("span", "cast-name", shortOf(c));
  const identity = el("span","cast-identity");
  identity.append(name,el("small","cast-context-status",spoilerSafe?"Details withheld":"No links here"),el("small","cast-match-reason"));
  button.append(face, identity);
  if (markOf(c)) {
    const mark = el("span", "cast-mark");
    mark.dataset.mark = markOf(c);
    button.append(mark);
  }
  button.addEventListener("click", () => { lastCastPerson=c.id; setCastCollapsed(true,false); selectOnMap(c.id); locateCharacter(c.id); $("map-inspector-name").focus({preventScroll:true}); });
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
        row.setAttribute("aria-label", `${contractClass.get(edge.id)} faction: ${nameOf(byId.get(a))} and ${nameOf(byId.get(b))}: ${spoilerSafe?"ritual pairing":edge.makeshift ? "makeshift contract" : "formal contract"}`);
        const bridge = el("span", "cast-bridge");
        bridge.setAttribute("aria-hidden", "true");
        bridge.append(bridgeSvg(edge.makeshift));
        const left = castButton(byId.get(a)), right = castButton(byId.get(b));
        row.append(left, bridge, right);
        row.append(el("span","cast-faction-name",contractClass.get(edge.id)+" faction"));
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
  const searching = terms.length > 0 || onlyUnlinked;
  const matches = new Set(CHARACTERS.filter(c => (!onlyUnlinked||!shown.has(c.id)) && terms.every(term => searchIndex.get(c.id).includes(term))).map(c => c.id));
  castMatches = matches;
  for (const [id, entry] of cast) {
    entry.button.hidden = searching && !matches.has(id);
    const c=byId.get(id), name=[c.name,c.short,c.id,...c.aliases].filter(Boolean).map(fileKey).join(" ");
    const reason=entry.button.querySelector(".cast-match-reason");
    reason.textContent=searching&&matches.has(id)&&!terms.every(t=>name.includes(t)) ? ("Matches: "+[c.role,GROUPS[groupOf(c)].name,markOf(c)?MARKS[markOf(c)]:""].filter(x=>x&&terms.some(t=>fileKey(x).includes(t))).join(" · ")) : "";
    entry.button.classList.toggle("is-match", searching && matches.has(id)&&!reason.textContent);
  }
  for (const [key, { section, toggle, list, members }] of castSections) {
    const inGroup = searching ? members.some(id => matches.has(id)) : !closedGroups.has(key);
    list.hidden = !inGroup;
    toggle.setAttribute("aria-expanded", String(inGroup));
    section.hidden=searching&&!inGroup;
    const count=members.filter(id=>matches.has(id)).length;
    toggle.querySelector(".cast-group-count").textContent=searching?count+" of "+members.length:String(members.length);
    if (key === "pair") for (const row of list.querySelectorAll(".cast-dyad")) {
      const [a, b] = row.dataset.dyad.split("|");
      row.hidden = searching && !matches.has(a) && !matches.has(b);
      row.classList.toggle("is-single",searching&&matches.has(a)!==matches.has(b));
    }
  }
  $("cast-bank").querySelector(".atlas-cast-empty").hidden = !searching || matches.size > 0;
  $("clear-cast-search").hidden=!searching;
  updateCastCount();
}
function updateCastCount() {
  const total = CHARACTERS.length, shown = castMatches.size;
  const count = $("cast-count");
  count.textContent = String(shown);
  count.parentElement.replaceChildren(count, document.createTextNode(
    (castSearch.value.trim()||onlyUnlinked) ? ` of ${total} found` : " characters"));
}

// ---- Legend -------------------------------------------------------------
function renderLegend() {
  for (const [type, name] of Object.entries(RELATION_TYPES)) {
    if(spoilerSafe&&!RELATIONSHIPS.some(edge=>edge.type===type))continue;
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
  if(!spoilerSafe)channel("Alternate ending or other base-game event: a diamond marks its scope.", s => {
    const g = svg("g", { "data-type": "bond" });
    g.append(svg("path", { class: "edge-line legend-line", d: "M2 7H38" }));
    const marks = makeMarks({ route: true });
    marks.setAttribute("transform", "translate(20 7)");
    g.append(marks);
    s.append(g);
  });
  if(!spoilerSafe)channel("DLC only: an outlined square sits on the line.", s => {
    const g = svg("g", { "data-type": "alliance" });
    g.append(svg("path", { class: "edge-line legend-line", d: "M2 7H38" }));
    const marks = makeMarks({ dlc: 1 });
    marks.setAttribute("transform", "translate(20 7)");
    g.append(marks);
    s.append(g);
  });
  if(!spoilerSafe)channel("Makeshift contract: \u2248 sits on the line and on its cast bridge.", s => {
    const g = svg("g", { "data-type": "contract" });
    g.append(svg("path", { class: "edge-line legend-line", d: "M2 7H38" }));
    const marks = makeMarks({ makeshift: true });
    marks.setAttribute("transform", "translate(20 7)");
    g.append(marks);
    s.append(g);
  });
  channel(spoilerSafe?"Ritual pairing: a solid bridge in Cast.":"Formal contract: a solid bridge in the cast bank.", s => {
    const g = svg("g", { class: "legend-bridge" });
    g.append(svg("path", { class: "bridge-line", d: "M4 7H36" }));
    s.append(g);
  });
  for (const [mark, name] of Object.entries(MARKS)) {
    const item = el("li");
    const dot = el("span", "node-mark");
    dot.dataset.mark = mark;
    dot.setAttribute("aria-hidden", "true");
    item.append(dot, name);
    $("legend-marks").append(item);
  }
}

let branchEmphasis = "", edgeFromDossier = false;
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

const radiusOf = id => layout.radii.get(id) ?? 22;
const shownScope = edge => spoilerSafe?"Shared story · protected":recordContext(edge.data);
const sourceText = edge => edge.sources.join("; ");
const evidenceOf = edge => `${shownScope(edge)}. ${edge.data.note} Source: ${sourceText(edge)}.`;
const titleOf = ({ a, b, directed }) => `${nameOf(byId.get(a))} ${directed ? "\u2192" : "and"} ${nameOf(byId.get(b))}`;
const spokenOf = ({ a, b, directed }) => `${nameOf(byId.get(a))} ${directed ? "to" : "and"} ${nameOf(byId.get(b))}`;
const curve = edge => bow(shown.get(edge.data.a), shown.get(edge.data.b), edge.bend);
function trimmed(edge) {
  return trimCurve(curve(edge), radiusOf(edge.data.a) + 3, radiusOf(edge.data.b) + 4);
}
const dOf = line => `M${line.p.x.toFixed(1)} ${line.p.y.toFixed(1)}Q${line.c.x.toFixed(1)} ${line.c.y.toFixed(1)} ${line.q.x.toFixed(1)} ${line.q.y.toFixed(1)}`;

// ---- Drawing ------------------------------------------------------------
function draw() {
  for (const [id, point] of shown) {
    const entry = nodes.get(id);
    if (!entry) continue;
    entry.button.style.setProperty("--map-diameter", (2*radiusOf(id))+"px");
    entry.button.style.transform = `translate(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px) translate(-50%, -${radiusOf(id)}px)`;
  }
  for (const edge of edges) {
    if (!edge.on) continue;
    const line = edge.geometry = trimmed(edge);
    if (line.empty) { edge.line.setAttribute("d", ""); edge.halo.setAttribute("d", ""); edge.marks.style.display = "none"; continue; }
    const d = dOf(line);
    edge.line.setAttribute("d", d);
    edge.halo.setAttribute("d", d);
    const mid = pointAt(line, 0.5);
    edge.marks.style.display = "";
    edge.marks.setAttribute("transform", `translate(${mid.x.toFixed(1)} ${mid.y.toFixed(1)})`);
  }
  updateLabels();updateStatus();
  placeRelation();
}

// ---- Describing the view ------------------------------------------------
function describe(scopeChanged = true) {
  for (const [id, { button }] of nodes) {
    const c = byId.get(id);
    if (scopeChanged) {
    const links = edges.filter(edge => edge.on && (edge.data.a === id || edge.data.b === id));
    const detail = !layout.position.has(id) ? "Not on the current stage." : (layout.degree.get(id) || 0) + " distinct connections in this view. Choose to highlight them.";
    const full = `${nameOf(c)}, ${c.role}`;
    button.setAttribute("aria-label", `${full.includes(shortOf(c)) ? "" : `${shortOf(c)}: `}${full}. ${detail}`);
    if (links.length) button.setAttribute("aria-description", links.map(evidenceOf).join(" "));
    else button.removeAttribute("aria-description");
    if(c.masked)button.removeAttribute("title");
    else button.title = `${nameOf(c)} · ${layout.degree.get(id) ?? 0} connections`;
    }
    button.classList.toggle("is-map-selected",id===mapSelection);
    button.setAttribute("aria-pressed",String(id===mapSelection));
  }
  for (const [id, { button }] of cast) {
    const c=byId.get(id);
    const unavailable=!shown.has(id);
    button.classList.toggle("is-unlinked",unavailable);
    button.setAttribute("aria-label", nameOf(c)+", "+c.role+(unavailable?(spoilerSafe?". Details withheld by spoiler protection.":". No recorded links in this context; select for other contexts."):""));
      button.classList.toggle("is-current",id===mapSelection);
    button.setAttribute("aria-pressed",String(id===mapSelection));
  }
  castFocusName.textContent = mapSelection ? nameOf(byId.get(mapSelection)) : "None";
  $("pick-image").textContent = "Choose image for "+shortOf(byId.get(mapSelection || DEFAULT_FOCUS));
}

function orderNodes() {
  const angle = ({ x, y }) => (Math.atan2(x, -y) + 2 * Math.PI) % (2 * Math.PI);
  const active = document.activeElement;
  const order = [...layout.position.keys()].sort((m, n) =>
    angle(layout.position.get(m)) - angle(layout.position.get(n)));
  nodesLayer.replaceChildren(...order.map(id => nodes.get(id).button));
  if (active?.classList?.contains("node")) active.focus({ preventScroll: true });
}

// ---- Story network arrangement ----------------------------------------------
function arrange(keepView = false, preservePin=false) {
  const oldPinned=preservePin?pinned:null, oldSource=pinnedSource;
  visible = inScope(RELATIONSHIPS, route, scenario);
  adjacency = new Map(CHARACTERS.map(c => [c.id, new Set()]));
  for (const e of visible) { adjacency.get(e.a).add(e.b); adjacency.get(e.b).add(e.a); }
  // Keep one settled canonical map for each device orientation. Main
  // endings and Shared story use its positions, with scoped degrees; sparse
  // episodes get an independent compact map. Resizing within a class only fits.
  const stageRatio=layoutRatio;
  const aspect=stageRatio<.9?.65:1.65;
  const wide=stageRatio>=1.6, anchorKey=aspect+":"+wide;
  if(!anchors.has(anchorKey)){
    const anchor=overviewLayout(catalogue.CHARACTERS,catalogue.RELATIONSHIPS,{aspect});
    // The desktop frame had unused horizontal space; retain relative topology
    // while adding measured separation without reducing the vertical fit.
    if(wide)for(const point of anchor.position.values())point.x*=1.15;
    anchors.set(anchorKey,anchor);
  }
  const canonicalRaw=anchors.get(anchorKey);
  const canonical=spoilerSafe?projectLayout(canonicalRaw,safeCatalogue.geometry):canonicalRaw;
  mainFrame=mainContext(route)?{position:new Map([...canonical.position].filter(([id])=>mainIds.has(id))),radii:canonical.radii}:null;
  const key=anchorKey+":"+route+":"+scenario;
  if(!maps.has(key)){
    if(spoilerSafe){
      // Protected Shared Story retains the revealed graph's exact geometry;
      // only presentation records and IDs are replaced.
      const raw=inScope(catalogue.RELATIONSHIPS,"","");
      const rawMap=overviewLayout(catalogue.CHARACTERS,raw,{aspect,anchor:canonicalRaw});
      maps.set(key,{map:projectLayout(rawMap,safeCatalogue.geometry),bends:projectBends(chooseBends(raw,rawMap.position,rawMap.radii),safeCatalogue.geometry)});
    }else{
      const map=overviewLayout(CHARACTERS,visible,{aspect,anchor:canonical});
      if(mainContext(route)){
        const shared=overviewLayout(CHARACTERS,inScope(RELATIONSHIPS,"",""),{aspect,anchor:canonical});
        for(const [id,radius] of shared.radii)if(map.radii.has(id))map.radii.set(id,radius);
      }
      maps.set(key,{map,bends:chooseBends(visible,map.position,map.radii)});
    }
  }
  const cached=maps.get(key);layout=cached.map;
  const drawn = visible;
  const on = new Set(drawn), routeSet = new Set(visible);
  const bends = cached.bends;
  const emphasized=Object.hasOwn(ROUTES,route)||route==="dlc1";
  const specific = isSpecific;
  const emphasisIds=new Set(visible.filter(specific).flatMap(e=>[e.a,e.b]));
  stage.classList.toggle("has-context-emphasis",emphasized);
  for(const [id,{button}] of nodes)button.classList.toggle("is-context-node",emphasized&&emphasisIds.has(id));
  for (const edge of edges) {
    edge.on = on.has(edge.data);
    edge.routeOn = routeSet.has(edge.data);
    edge.group.classList.toggle("is-foundation", emphasized && !specific(edge.data));
    edge.group.classList.toggle("is-context-record", emphasized && specific(edge.data));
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
  stage.append(relation); relation.classList.remove("is-inline","is-pinned");
  delete relation.dataset.type;
  delete relation.dataset.id;
  $("stage-name").textContent = contextLabels.get(route);
  updateReadout();
  $("no-links").hidden = drawn.length > 0;
  const note=$("aggregate-note");
  note.hidden=false;
  const specificCount=visible.filter(specific).length;
  const keyPanel=$("context-key");
  keyPanel.hidden=!(Object.hasOwn(ROUTES,route)||route==="dlc1");
  $("key-foundation").textContent=route==="dlc1"?"Common setup":"Shared story";
  $("key-specific").textContent=route==="dlc1"?"Outcome records":"Ending-specific";

  note.textContent=spoilerSafe?"Names and details hidden; links can still hint at spoilers.":route==="dlc1" ? championshipMessage(specificCount) :
    Object.hasOwn(ROUTES,route) ? endingComparisonText(visible) :
    route==="boss" ? "Optional ending, shown on its own." : route==="base-events" ? "Not assigned to a main ending." : route.startsWith("dlc") ? "Separate DLC story." : "Choose an ending to highlight what it adds.";
  $("fullscreen-context").textContent=route==="dlc1" ? championshipFullscreen() :
    Object.hasOwn(ROUTES,route) ? contextLabels.get(route)+" — "+specificCount+" ending-specific records emphasized" :
    (scenario?catalogue.SCENARIOS[scenario]?.label:contextLabels.get(route));
  shown = new Map(layout.position);
  renderMapInspector();
  orderNodes();
  describe();
  refreshHighlight();
  setView(keepView ? view : framing());
  draw();updateLabels();
  size={w:stage.clientWidth,h:stage.clientHeight};
  if(oldPinned?.on)pin(oldPinned,oldSource?.isConnected?oldSource:null);
}

function endingComparisonText(records){
  const shared=records.filter(sharedEdge), local=records.filter(e=>!sharedEdge(e));
  const foundation=networkStats(shared),specific=networkStats(local);
  const pairs=edges=>new Set(edges.map(e=>[e.a,e.b].sort().join("|")));
  const existing=pairs(shared),localPairs=pairs(local);
  const newlyLinked=[...localPairs].filter(k=>!existing.has(k)).length;
  return specific.records+" ending-specific records · "+foundation.records+" shared records. "+newlyLinked+" new pairs, "+(specific.pairs-newlyLinked)+" existing pairs with added records.";
}
function updateReadout(){
  const stat=networkStats(visible);
  $("stage-links").textContent=
    stat.records+" records · "+stat.pairs+" pairs";
  $("stage-links").title=stat.records+" documented relationship records between "+stat.pairs+" unique connected character pairs.";
}
function isSpecific(e){
  return route==="dlc1" ? Boolean(e.scenario)&&(!branchEmphasis||e.scenario===branchEmphasis) : !sharedEdge(e);
}
function placeDossier(){
  // Keep a stable right dock (bottom sheet on phones), not a moving tooltip.
  $("map-inspector").classList.remove("dock-left");
  updateStatus();
}
function dossierOcclusion(id){
  const panel=$("map-inspector"), node=nodes.get(id)?.button;
  if(panel.hidden||!node?.isConnected||!workspace.classList.contains("is-cast-collapsed"))return null;
  const d=panel.getBoundingClientRect(), n=node.getBoundingClientRect();
  if(n.right+8<=d.left||n.left-8>=d.right||n.bottom+8<=d.top||n.top-8>=d.bottom)return null;
  const dx=d.left-n.right-14, dy=d.top-n.bottom-14;
  return phoneSheet()?{x:0,y:dy}:{x:dx,y:0};
}
function ensureDossierVisible(id){
  const delta=dossierOcclusion(id);
  if(delta)setView({...view,x:view.x+delta.x,y:view.y+delta.y});
}
function renderMapInspector() {
  const panel=$("map-inspector");
  panel.hidden=!mapSelection;
  if(panel.hidden) return;
  const links=edges.filter(e=>e.on && [e.data.a,e.data.b].includes(mapSelection));
  const character=byId.get(mapSelection);
  $("map-inspector-name").textContent=nameOf(character);
  $("map-role").textContent=character.role;
  $("map-alias").textContent=character.aliases.length ? "Also known as "+character.aliases.join(", ") : "";
  $("map-alias").hidden=!character.aliases.length;
  const connections=adjacency.get(mapSelection)?.size || 0;
  $("map-scope").textContent=(scenario ? scenarioSelect.selectedOptions[0]?.textContent+" · " : "")+contextLabels.get(route);
  $("map-stat-connections").textContent=connections;
  $("map-stat-records").textContent=links.length;
  updateInspectorPortrait();
  $("map-count").textContent=links.length+" recorded "+(links.length===1?"relationship":"relationships");
  const groups=[];
  for(const [type,label] of Object.entries(RELATION_TYPES)){
    const members=links.filter(e=>e.data.type===type);
    if(!members.length)continue;
    const section=el("section","map-group");
    section.append(el("h3","",label+" · "+members.length));
    for(const edge of members) {
      const key=edge.data.a===mapSelection?edge.data.b:edge.data.a, other=byId.get(key);
      const row=el("div","map-row"),neighbor=el("button","map-neighbor");
      const portrait=el("span","map-neighbor-face");portrait.dataset.personFace=key;portrait.setAttribute("aria-hidden","true");
      paintDossierFace(portrait,key);
      neighbor.append(portrait,el("span","map-neighbor-name",shortOf(other)));
      neighbor.type="button";neighbor.dataset.person=key;neighbor.title="Select "+nameOf(other);
      neighbor.addEventListener("click",()=>{selectOnMap(key);$("map-inspector-name").focus({preventScroll:true});});
      const btn=el("button","map-evidence-link");
      const direction=edge.data.directed?(edge.data.a===mapSelection?"Outgoing · ":"Incoming · "):"";
      btn.append(el("span","map-record-label",spoilerSafe&&edge.data.protected?"Details withheld":edge.data.label),el("small","map-record-scope",direction+shownScope(edge)));
      btn.type="button";btn.dataset.edge=edge.data.id;btn.title=spoilerSafe&&edge.data.protected?"Protected record":"Inspect source: "+edge.data.label;
      btn.addEventListener("click",()=>{pin(edge,btn);relation.querySelector(".relation-close")?.focus({preventScroll:true});});
      row.dataset.record=edge.data.id;
      row.dataset.type=type;
      row.classList.toggle("is-context-record",(Object.hasOwn(ROUTES,route)||route==="dlc1")&&isSpecific(edge.data));
      row.addEventListener("pointerenter",event=>{if(event.pointerType==="mouse")setEdgeHover(edge,true);});
      row.addEventListener("pointerleave",event=>{if(event.pointerType==="mouse"&&hoverEdge===edge&&edgeFromDossier)setEdgeHover(null,true);});
      row.addEventListener("focusin",()=>setEdgeHover(edge,true));
      row.addEventListener("focusout",event=>{if(!row.contains(event.relatedTarget)&&hoverEdge===edge&&edgeFromDossier)setEdgeHover(null,true);});
      row.append(neighbor,btn);btn.setAttribute("aria-expanded","false");section.append(row);
    }
    groups.push(section);
  }
  if(!links.length){
    const empty=el("div","map-empty");
    empty.append(el("p","",spoilerSafe?"No links are shown here; later details remain concealed.":"No relationship is recorded for this character in this context."));
    const choices=spoilerSafe?[]:[["",""],...Object.keys(ROUTES).map(k=>[k,""]),["boss",""],["base-events",""],["base-events","servant-control"],["dlc1",""],["dlc2",""],["dlc3",""]];
    for(const [key,variant] of choices){
      if(key===route&&variant===scenario)continue;
      if(!inScope(RELATIONSHIPS,key,variant).some(e=>e.a===mapSelection||e.b===mapSelection))continue;
      const btn=el("button","context-suggestion",variant?(catalogue.SCENARIOS[variant]?.label??variant):contextLabels.get(key));
      btn.type="button";btn.addEventListener("click",()=>{
        const id=mapSelection;chooseRoute(key,variant);selectOnMap(id);locateCharacter(id);
      });
      empty.append(btn);
    }
    groups.push(empty);
  }
  if(relation.parentElement!==stage)stage.append(relation);
  $("map-evidence").replaceChildren(...groups);
  placeDossier();
}
function selectOnMap(id) {
  cancelAnimationFrame(cameraMotion);cameraMotion=0;
  if (pinned) unpin(false);
  const changed=mapSelection!==id;
  mapSelection=id; hoverId=null; hoverEdge=null; edgeFromDossier=false;
  $("stage-name").textContent=contextLabels.get(route);
  updateReadout();
  $("map-details").open=true;
  describe(false); renderMapInspector(); refreshHighlight();
  if(changed){$("map-evidence").parentElement.parentElement.scrollTop=0;setSheet(id&&!shown.has(id)?"half":"peek");}
  updateStatus();
  if(id)ensureDossierVisible(id);
  $("announce").textContent=id ? nameOf(byId.get(id))+" selected. Other characters and relationships remain on the map." : "Selection cleared.";
}
$("clear-map-selection").addEventListener("click",()=>{
  const prev=mapSelection; selectOnMap(null);
  (nodes.get(prev)?.button.isConnected ? nodes.get(prev).button : stage).focus({preventScroll:true});
  hoverId=null;refreshHighlight();
});
// A story context is a single choice, not a set of additive filters.
const contexts = spoilerSafe?[["Story",[["","Shared story"]]]]:[
  ["Story", [["", "Shared story"], ["base-events", "Other events"]]],
  ["Endings", [...Object.entries(ROUTES), ["boss", "Boss ending"]]],
  ["DLC", [["dlc1", "Keian Command Championship"], ["dlc2", "Yagyu Sword Chronicles"], ["dlc3", "Bailong and the Crimson Demon"]]],
];
const contextLabels = new Map(contexts.flatMap(([, rows]) => rows));
const factions = ["saber", "archer", "lancer", "rider", "berserker", "assassin", "caster"];
const storedVariants = new Map();
for(const faction of (spoilerSafe?[]:factions)){
  const entry=catalogue.SCENARIOS["keian-"+faction];
  const item=el("li","");
  const branch=el("button","championship-emphasis",entry.label);
  branch.type="button";branch.dataset.faction="keian-"+faction;branch.setAttribute("aria-pressed","false");
  branch.addEventListener("click",()=>chooseBranch(branch.dataset.faction));
  item.append(branch,el("p","",(faction==="caster"?"Special Caster scenario, not an ordinary victory. ":"")+entry.outcome));
  $("championship-outcome-list").append(item);
}
function championshipMessage(count){
  return "Seven mutually exclusive faction outcomes; "+(branchEmphasis?(catalogue.SCENARIOS[branchEmphasis]?.label+" emphasized ("+count+(count===1?" record":" records")+"); all outcomes remain visible."):(count+" outcome records emphasized."))+" Not a single timeline.";
}
function championshipFullscreen(){
  return branchEmphasis?"Championship - "+catalogue.SCENARIOS[branchEmphasis]?.label+" emphasized; all outcomes visible":"Championship - seven mutually exclusive faction outcomes";
}
function chooseBranch(value,restoreFocus=true){
  branchEmphasis=value===branchEmphasis?"":value;
  if(relation.parentElement!==stage)stage.append(relation);
  const focusIds=new Set(visible.filter(isSpecific).flatMap(e=>[e.a,e.b]));
  for(const [id,{button}] of nodes)button.classList.toggle("is-context-node",focusIds.has(id));
  for(const edge of edges){
    edge.group.classList.toggle("is-foundation",!isSpecific(edge.data));
    edge.group.classList.toggle("is-context-record",isSpecific(edge.data));
  }
  for(const b of document.querySelectorAll("[data-faction]"))b.setAttribute("aria-pressed",String(b.dataset.faction===branchEmphasis));
  const count=visible.filter(isSpecific).length;
  $("aggregate-note").textContent=championshipMessage(count);
  $("championship-description").textContent=branchEmphasis?(branchEmphasis==="keian-caster"?"Special Caster scenario, not an ordinary victory. ":"")+catalogue.SCENARIOS[branchEmphasis]?.outcome:"";
  $("championship-description").hidden=!branchEmphasis;
  if(mapSelection)renderMapInspector();refreshHighlight();updateLabels();
  $("fullscreen-context").textContent=championshipFullscreen();
  $("championship-outcomes").open=false;
  if(restoreFocus&&!document.activeElement?.closest("#championship-chips"))$("championship-outcomes").querySelector("summary").focus({preventScroll:true});
}
$("championship-all").addEventListener("click",()=>chooseBranch(""));
for(const faction of (spoilerSafe?[]:["",...factions.map(f=>"keian-"+f)])){
  const b=el("button","championship-chip",faction?faction.slice(6).replace(/^./,x=>x.toUpperCase())+(faction==="keian-caster"?" (special)":""):"All seven");
  b.type="button";b.dataset.faction=faction;b.setAttribute("aria-pressed",String(!faction));
  const count=RELATIONSHIPS.filter(e=>e.dlc===1&&e.scenario&&(faction?e.scenario===faction:true)).length;
  b.title=count+" outcome records";
  b.append(el("small","outcome-count",String(count)));
  b.addEventListener("click",()=>chooseBranch(faction));$("championship-chips").append(b);
}
const mobileContext = $("mobile-context"), scenarioSelect = $("scenario-select");
const optionEl = (value, text) => { const o = el("option", "", text); o.value = value; return o; };
function renderVariants() {
  const tournament = route === "dlc1", events = route === "base-events";
  const boss = route === "boss";
  $("chapter-detail").hidden = !tournament && !events;
  $("championship-chips").hidden=!tournament;
  $("championship-description").hidden=true;
  $("outcome-tags-control").hidden=!tournament;
  $("variant-label").hidden = scenarioSelect.hidden = !events;
  $("championship-outcomes").hidden=!tournament;
  $("championship-outcomes").open=false;
  for(const b of document.querySelectorAll("[data-faction]"))b.setAttribute("aria-pressed",String(b.dataset.faction===branchEmphasis));
  $("outcome").hidden=true;
  if(tournament || !events)return;
  const variants = [["", "Other encounters"], ["servant-control", "Servant control"]];
  $("variant-label").textContent = tournament ? "Faction ending" : "Scene";
  scenarioSelect.replaceChildren(...variants.map(([id, name]) => optionEl(id, name)));
  scenarioSelect.value = scenario;
  const detail = spoilerSafe?"":catalogue.SCENARIOS?.[boss ? "boss" : scenario]?.outcome ?? "";
  $("outcome").hidden = !detail;
  $("outcome").textContent = detail;
}
function chooseRoute(value, variant = null) {
  if (!contextLabels.has(value) || (spoilerSafe&&value!=="")) return;
  closeAtlasMenus();
  const keepView=mainContext(route)&&mainContext(value);
  const previousSelection=mapSelection;
  branchEmphasis="";
  route = value;
  scenario = variant ?? storedVariants.get(route) ?? "";
  storedVariants.set(route, scenario);
  mapSelection=inScope(RELATIONSHIPS,route,scenario).some(e=>e.a===previousSelection||e.b===previousSelection)?previousSelection:null;
  mobileContext.value = route;
  for (const input of $("routes").querySelectorAll("input")) input.checked = input.value === route;
  renderVariants();
  arrange(keepView);
  const name = contextLabels.get(route);
  $("announce").textContent = `${name}. ${scenario ? scenarioSelect.selectedOptions[0].textContent + ". " : ""}${visible.length} recorded links.`;
}
for (const [group, rows] of contexts) {
  const section = el("div", "scope-set"), optgroup = el("optgroup");
  section.setAttribute("role", "group");
  section.setAttribute("aria-label", group);
  section.append(el("span", "scope-group-title", group));
  optgroup.label = group;
  for (const [value, name] of rows) {
    const option = el("label", "route"), input = el("input");
    input.type = "radio";
    input.name = "route";
    input.value = value;
    input.checked = input.defaultChecked = value === route;
    input.autocomplete = "off";
    input.addEventListener("change", () => chooseRoute(value));
    const tab=el("span","",name);tab.dataset.short=({dlc1:"Keian",dlc2:"Yagyu",dlc3:"Bailong"})[value]||name;
    if(value.startsWith("dlc"))tab.classList.add("has-short-label");
    input.setAttribute("aria-label",name);option.title=name;option.append(input,tab);
    section.append(option);
    optgroup.append(optionEl(value, name));
  }
  $("routes").append(section);
  mobileContext.append(optgroup);
}
mobileContext.value=route;
mobileContext.addEventListener("change", () => chooseRoute(mobileContext.value));
scenarioSelect.addEventListener("change", () => chooseRoute(route, scenarioSelect.value));

// ---- Framing, pan and zoom ----------------------------------------------
function bounds() {
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
  for (const [id, p] of (mainFrame??layout).position) {
    const rad = (mainFrame??layout).radii.get(id), half = Math.max(rad, 70);
    l = Math.min(l, p.x - half); r = Math.max(r, p.x + half);
    t = Math.min(t, p.y - rad); b = Math.max(b, p.y + rad + 22);
  }
  if (!Number.isFinite(l)) return { l: -100, r: 100, t: -100, b: 100 };
  return { l: l - 14, r: r + 14, t: t - 14, b: b + 14 };
}
const phoneSheet=()=>matchMedia("(max-width:600px) and (min-height:531px)").matches;
function safeArea() {
  let w=stage.clientWidth,h=stage.clientHeight;
  const dock=!workspace.classList.contains("is-cast-collapsed")?castPanel:!$("map-inspector").hidden?$("map-inspector"):null;
  if(dock && dock.getClientRects().length){if(phoneSheet())h=Math.max(80,dock.getBoundingClientRect().top-stage.getBoundingClientRect().top);else w=Math.max(80,dock.getBoundingClientRect().left-stage.getBoundingClientRect().left);}
  return {w,h:Math.max(60,h-42)};
}
const fitScale = (box,area={w:stage.clientWidth,h:stage.clientHeight}) => Math.min(area.w / Math.max(1, box.r - box.l), area.h / Math.max(1, box.b - box.t));
function framing() {
  const box=bounds(),scale=Math.min(1.6,fitScale(box,{w:Math.max(100,stage.clientWidth-12),h:Math.max(100,stage.clientHeight-42)}));
  return {scale,x:stage.clientWidth/2-(box.l+box.r)*scale/2,y:(stage.clientHeight-42)/2-(box.t+box.b)*scale/2};
}
function setView({ x, y, scale }, moving=false) {
  if(!moving){cancelAnimationFrame(cameraMotion);cameraMotion=0;}
  const box = bounds(), w = stage.clientWidth, h = stage.clientHeight;
  view = {
    scale,
    x: Math.min(w / 2 - box.l * scale, Math.max(w / 2 - box.r * scale, x)),
    y: Math.min(h / 2 - box.t * scale, Math.max(h / 2 - box.b * scale, y)),
  };
  world.style.setProperty("--map-hit-diameter", 28 / scale + "px");
  world.style.transform = `translate(${view.x.toFixed(1)}px, ${view.y.toFixed(1)}px) scale(${view.scale})`;
  updateLabels();updateStatus();
  placeRelation();
}
// Honest stage accounting: offstage characters are never silently missing.
function updateLabels(){
  if(!layout)return;
  const font=Math.max(11,Math.min(14,12.8*view.scale));
  world.style.setProperty("--screen-label-size",font/view.scale+"px");
  world.style.setProperty("--screen-label-gap",3/view.scale+"px");
  world.style.setProperty("--screen-label-padding",4/view.scale+"px");
  const active=document.activeElement,focusId=active?.classList.contains("node")?active.dataset.id:null;
  const rank=id=>(id===mapSelection?1000:0)+(id===focusId?2000:0)+(adjacency.get(mapSelection)?.has(id)?100:0)+(layout.degree.get(id)||0);
  const accepted=[],writes=[];
  const w=stage.clientWidth,h=stage.clientHeight;
  const facePoints=[...shown].map(([id,point])=>({id,x:point.x*view.scale+view.x,y:point.y*view.scale+view.y,r:radiusOf(id)*view.scale}));
  const overlap=(a,b)=>a.l<b.r+2&&a.r>b.l-2&&a.t<b.b+2&&a.b>b.t-2;
  const overlapFace=(box,id)=>facePoints.some(p=>p.id!==id&&Math.hypot(
    Math.max(box.l-p.x,0,p.x-box.r),Math.max(box.t-p.y,0,p.y-box.b))<p.r+2);
  const inside=box=>box.l>=2&&box.r<=w-2&&box.t>=2&&box.b<=h-2;
  const labelBox=(x,y,half,h)=>({l:x-half,r:x+half,t:y,b:y+h});
  // Read dimensions in one batch, after exposing candidate connector badges,
  // then calculate all placements and write once. Avoid repeated style/layout
  // flushes during zoom or pan, which would make the readable labels costly.
  const badges=[...connectorLabels].map(([edge,record])=>{
    const {badge,label,outcome}=record;
    const visible=edge.on&&(label||(route==="dlc1"&&showOutcomeTags&&outcome))&&shown.has(edge.data.a)&&shown.has(edge.data.b);
    badge.hidden=!visible;
    return {edge,badge,outcome,visible};
  });
  const badgeSizes=badges.map(r=>({...r,half:r.visible?r.badge.offsetWidth/2:0,height:r.visible?r.badge.offsetHeight:0}));
  const names=[...shown].sort(([a],[b])=>rank(b)-rank(a)||a.localeCompare(b)).map(([id,point])=>{
    const entry=nodes.get(id),label=entry.name;
    return {id,point,entry,label,half:label.hidden?0:label.offsetWidth*view.scale/2,height:label.hidden?0:label.offsetHeight*view.scale,hidden:label.hidden};
  });
  // Give selected and keyboard-focused names first refusal.
  const placeName=({id,point,entry,label,half,height,hidden})=>{
    const x=point.x*view.scale+view.x;
    const nearest=Math.min(...facePoints.filter(p=>p.id!==id).map(p=>Math.hypot(p.x-x,p.y-(point.y*view.scale+view.y))));
    const hit=Math.max(0,Math.min(28,nearest-1))/view.scale+"px";
    writes.push(()=>entry.button.style.setProperty("--map-hit-diameter",hit));
    if(hidden)return;
    const y=(point.y+radiusOf(id))*view.scale+view.y+3;
    const shift=Math.max(0,half+4-x)-Math.max(0,x+half+4-w);
    const candidates=[[shift,0],[shift,-2*radiusOf(id)*view.scale-height-7]];
    const forced=id===mapSelection||id===focusId;
    const picked=candidates.find(([dx,dy])=>{
      const box=labelBox(x+dx,y+dy,half,height);
      return inside(box)&&!overlapFace(box,id)&&!accepted.some(a=>overlap(box,a));
    });
    const [dx,dy]=picked??candidates[0];
    writes.push(()=>{
      label.style.translate=(dx/view.scale)+"px "+(dy/view.scale)+"px";
      label.classList.toggle("is-thinned",!picked&&!forced);
    });
    if(picked||forced)accepted.push(labelBox(x+dx,y+dy,half,height));
  };
  names.filter(({id})=>rank(id)>=1000).forEach(placeName);
  // Class/outcome labels sit on the actual connector, not cast regions.
  for(const {edge,badge,outcome,visible,half,height} of badgeSizes){
    if(!visible)continue;
    const line=trimmed(edge);
    if(line.empty){writes.push(()=>badge.hidden=true);continue;}
    let spot=null;
    for(const t of [.5,.38,.62,.24,.76,.12,.88]){
      const at=pointAt(line,t),x=at.x*view.scale+view.x,y=at.y*view.scale+view.y;
      const box=labelBox(x,y-height/2,half,height);
      if(inside(box)&&!overlapFace(box)&&!accepted.some(a=>overlap(box,a))){spot={x,y,box};break;}
    }
    if(spot)accepted.push(spot.box);
    writes.push(()=>{
      badge.hidden=!spot;
      if(spot){badge.style.left=spot.x+"px";badge.style.top=spot.y+"px";}
      badge.classList.toggle("is-context-muted",route==="dlc1"&&branchEmphasis&&edge.data.scenario!==branchEmphasis&&Boolean(outcome));
    });
  }
  names.filter(({id})=>rank(id)<1000).forEach(placeName);
  writes.forEach(write=>write());
}
function updateStatus() {
  const area=stage.getBoundingClientRect();
  const dock=!workspace.classList.contains("is-cast-collapsed")?castPanel:!$("map-inspector").hidden?$("map-inspector"):null;
  const dockBox=dock?.getBoundingClientRect();
  const controls=document.querySelector(".canvas-controls").getBoundingClientRect();
  const inside=(x,y,r)=>r&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
  let count=0,offscreen=0,behind=0;
  for(const point of shown.values()){
    const x=point.x*view.scale+view.x+area.left,y=point.y*view.scale+view.y+area.top;
    if(!inside(x,y,area))offscreen++;
    else if(inside(x,y,dockBox)||inside(x,y,controls))behind++;else count++;
  }
  const total=shown.size,unlinked=CHARACTERS.length-total;
  const message=count+" of "+CHARACTERS.length+" shown"+(offscreen?" · "+offscreen+" offscreen":"")+(behind?" · "+behind+" behind panel":"");
  stageStatus.textContent=message;
  stageStatus.title=spoilerSafe?total+" characters have Shared Story links shown; identities and details may be withheld.":total+" of "+CHARACTERS.length+" cast members have a recorded link in this story.";
  $("unlinked-cast").hidden=!unlinked;$("unlinked-cast").textContent=unlinked+(spoilerSafe?" not shown here":" not linked here");
  clearTimeout(statusTimer);statusTimer=setTimeout(()=>{stageStatus.setAttribute("aria-label",message);},180);
}
function fitAll() {
  const box=bounds(),area=safeArea(),scale=Math.min(MAX_SCALE,fitScale(box,area));
  setView({scale,x:area.w/2-(box.l+box.r)*scale/2,y:area.h/2-(box.t+box.b)*scale/2});
  $("announce").textContent="Fit graph to unobstructed area.";
}
function setCastCollapsed(collapsed,restoreFocus=true) {
  if (workspace.classList.contains("is-cast-collapsed") === collapsed) return;
  workspace.classList.toggle("is-cast-collapsed", collapsed);
  castToggle.setAttribute("aria-expanded", String(!collapsed));
  castReopen.hidden = !collapsed || !document.documentElement.classList.contains(FULLSCREEN_CLASS);
  if(collapsed&&restoreFocus)(mapSelection?$("return-cast"):castToggle).focus({preventScroll:true});
  else if(!collapsed){if(lastCastPerson&&cast.get(lastCastPerson)?.button.getClientRects().length)cast.get(lastCastPerson).button.focus({preventScroll:true});else castSearch.focus({preventScroll:true});}
  updateStatus();
  clearHover(hoverId);
  if(pinned)refreshHighlight();

}
function setFullscreen(on) {
  if (document.documentElement.classList.contains(FULLSCREEN_CLASS) === on) return;
  document.documentElement.classList.toggle(FULLSCREEN_CLASS, on);
  fullscreenButton.setAttribute("aria-pressed", String(on));
  fullscreenButton.textContent = on ? "Exit full window" : "Full window";
  fullscreenButton.setAttribute("aria-label",fullscreenButton.textContent);
  exitFullscreen.hidden = !on;
  castReopen.hidden = !on || !workspace.classList.contains("is-cast-collapsed");
  fullscreenButton.focus({ preventScroll: true });
}
function zoom(factor, cx = safeArea().w / 2, cy = safeArea().h / 2) {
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
// Only a deliberate directory selection may pan. Clicking a drawn portrait never does.
function locateCharacter(id){
  const p=shown.get(id);if(!p)return;
  const x=p.x*view.scale+view.x,y=p.y*view.scale+view.y,pad=42;
  if(x>=pad&&x<=stage.clientWidth-pad&&y>=pad&&y<=stage.clientHeight-pad){ensureDossierVisible(id);return;}
  const panel=$("map-inspector"), mobile=window.matchMedia("(max-width:600px)").matches;
  const safeX=(!panel.hidden&&!mobile?stage.clientWidth-panel.offsetWidth:stage.clientWidth)/2;
  const safeY=(!panel.hidden&&mobile?stage.clientHeight-panel.offsetHeight:stage.clientHeight)/2;
  const initial={...view},target={scale:view.scale,x:safeX-p.x*view.scale,y:safeY-p.y*view.scale};
  if(!gentleMotion.matches){setView(target);return;}
  cancelAnimationFrame(cameraMotion);
  const start=performance.now();
  function step(time){
    const t=Math.min(1,(time-start)/180),f=1-(1-t)**3;
    setView({scale:initial.scale,x:initial.x+(target.x-initial.x)*f,y:initial.y+(target.y-initial.y)*f},true);
    cameraMotion=t<1?requestAnimationFrame(step):0;
  }
  cameraMotion=requestAnimationFrame(step);
}
function reset() {
  selectOnMap(null);
  if(route==="dlc1"&&branchEmphasis)chooseBranch("",false);
  setView(framing());
  $("announce").textContent="Map reset.";
}
$("reset").addEventListener("click", reset);
$("zoom-in").addEventListener("click", () => zoom(1.3));
$("zoom-out").addEventListener("click", () => zoom(1 / 1.3));
fitButton.addEventListener("click", fitAll);
castToggle.addEventListener("click", () => setCastCollapsed(!workspace.classList.contains("is-cast-collapsed")));
$("cast-close").addEventListener("click", () => setCastCollapsed(true));
castReopen.addEventListener("click", () => setCastCollapsed(false));
fullscreenButton.addEventListener("click", () => setFullscreen(!document.documentElement.classList.contains(FULLSCREEN_CLASS)));
exitFullscreen.addEventListener("click", () => setFullscreen(false));
castSearch.addEventListener("input",()=>{onlyUnlinked=false;applyCastFilter();});
$("clear-cast-search").addEventListener("click",()=>{onlyUnlinked=false;castSearch.value="";applyCastFilter();castSearch.focus();});
$("unlinked-cast").addEventListener("click",()=>{onlyUnlinked=true;castSearch.value="";applyCastFilter();setCastCollapsed(false);});
$("return-cast").addEventListener("click",()=>setCastCollapsed(false));
function setSheet(mode){const panel=$("map-inspector");panel.dataset.sheet=mode;$("expand-dossier").textContent=mode==="peek"?"Expand":mode==="half"?"Full":"Collapse";$("expand-dossier").setAttribute("aria-expanded",String(mode!=="peek"));updateStatus();requestAnimationFrame(updateStatus);}
$("expand-dossier").addEventListener("click",()=>setSheet(({peek:"half",half:"full",full:"peek"})[$("map-inspector").dataset.sheet]||"half"));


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
function setEdgeHover(edge, fromDossier=false) {
  if (pinned) return;
  if(spoilerSafe&&edge?.data.protected&&!fromDossier)edge=null;
  if (suppressHover && !fromDossier) return;
  if (hoverEdge === edge && edgeFromDossier===fromDossier) return;
  hoverEdge = edge;
  edgeFromDossier=fromDossier;
  if (edge) hoverId = null;
  refreshHighlight();
}

function refreshHighlight() {
  const single = pinned ?? hoverEdge;
  const litId = shown.has(hoverId)?hoverId:shown.has(mapSelection)?mapSelection:null;
  const isolating = Boolean(single || litId);
  for (const host of [stage, castPanel]) {
    host.classList.toggle("has-hover", isolating);
    host.classList.toggle("has-pinned", Boolean(pinned));
  }
  let lit = new Set(), linked = null;
  if (single) {
    lit = new Set([single]);
    linked = new Set([single.data.a, single.data.b]);
  } else if (litId) {
    lit = new Set(edges.filter(e => e.on && (e.data.a === litId || e.data.b === litId)));
    linked = new Set([litId, ...(adjacency.get(litId) ?? [])]);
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
  for(const row of $("map-evidence").querySelectorAll("[data-record]")){
    row.classList.toggle("is-edge-hover",row.dataset.record===hoverEdge?.data.id);
    row.classList.toggle("is-edge-pinned",row.dataset.record===pinned?.data.id);
  }
  let listed = [];
  if (pinned) listed = [pinned];
  else if (hoverEdge&&!edgeFromDossier&&!spoilerSafe) {
    const key=[hoverEdge.data.a,hoverEdge.data.b].sort().join("|");
    listed=[hoverEdge,...edges.filter(e=>e.on&&e!==hoverEdge&&[e.data.a,e.data.b].sort().join("|")===key)];
  }
  named = listed[0] ?? null;
  renderRelation(listed);
  updateLabels();
  stage.classList.toggle("on-line", Boolean(hoverEdge));
}

function renderRelation(listed) {
  for(const btn of $("map-evidence").querySelectorAll(".map-evidence-link"))btn.setAttribute("aria-expanded","false");
  const row=pinned&&workspace.classList.contains("is-cast-collapsed")&&$("map-evidence").querySelector('[data-record="'+pinned.data.id+'"]');
  if(row){row.append(relation);relation.classList.add("is-inline");row.querySelector(".map-evidence-link").setAttribute("aria-expanded","true");if(phoneSheet()&&$("map-inspector").dataset.sheet==="peek")setSheet("half");}
  else{if(relation.parentElement!==stage)stage.append(relation);relation.classList.remove("is-inline");}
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
    const title = el("span", "relation-title", (spoilerSafe&&data.protected)?"Protected relationship":[data.a,data.b].map(id=>{const c=byId.get(id);return shortOf(c)===c.name?c.name:shortOf(c)+" ("+c.name+")";}).join(data.directed?" → ":" and "));
    const close = el("button", "relation-close", "\u00d7");
    close.type = "button";
    close.setAttribute("aria-label", "Close relationship details");
    close.addEventListener("click", event => { event.stopPropagation(); unpin(true); });
    head.append(title, close);
    const parts = [head];
    if(!(spoilerSafe&&data.protected))parts.push(el("span","relation-type",RELATION_TYPES[data.type]),el("strong","relation-label",data.label));
    const scope = shownScope(edge);
    if (scope) parts.push(el("small", "relation-scope", scope));
    if (data.caveat) parts.push(el("p", "relation-caveat", data.caveat));
    parts.push(el("p", "relation-note", data.note));
    const sources = el("div", "relation-sources");
    sources.append(el("strong","","Sources"));
    data.sources.forEach((id, index) => {
      const line=el("div","relation-source");
      const info = SOURCES[id];
      const label = info.title + (id === "game-text" ? ` (${data.where})` : "");
      if (info.url) {
        const link = el("a", "", label);
        link.href = info.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent+=" ↗";line.append(link);
      } else line.append(label);
      line.append(el("small","",info.level||""));sources.append(line);
    });
    parts.push(sources);
    const key=[data.a,data.b].sort().join("|");
    const parallels=edges.filter(e=>e.on&&e!==edge&&[e.data.a,e.data.b].sort().join("|")===key);
    if(parallels.length&&!(spoilerSafe&&data.protected)){
      const section=el("div","parallel-records");
      section.append(el("strong","","Other records between these characters"));
      for(const item of parallels){
        const btn=el("button","parallel-link",item.data.label+" · "+shownScope(item));btn.type="button";
        btn.addEventListener("click",()=>{pin(item,pinnedSource);relation.querySelector(".relation-close")?.focus({preventScroll:true});});
        section.append(btn);
      }
      parts.push(section);
    }
    relation.replaceChildren(...parts);
  } else {
    relation.classList.remove("is-pinned");
    const parts = [el("span","relation-title",titleOf(data))];
    for (const item of listed) {
      parts.push(el("strong", "relation-label", RELATION_TYPES[item.data.type]+" · "+item.data.label));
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
  if(!source?.closest(".map-records")){
    const scroller=$("map-details").parentElement, row=$("map-evidence").querySelector(".is-edge-pinned");
    if(row&&!$("map-inspector").hidden){
      const rr=row.getBoundingClientRect(), sr=scroller.getBoundingClientRect();
      if(rr.top<sr.top)scroller.scrollTop+=rr.top-sr.top;
      else if(rr.bottom>sr.bottom)scroller.scrollTop+=rr.bottom-sr.bottom;
    }
  }
  const data = edge.data, scope = shownScope(edge);
  $("announce").textContent = spoilerSafe&&data.protected?"Relationship details are concealed by spoiler protection.":`${spokenOf(data)}: ${data.label}${scope ? `, ${scope}` : ""}. ${evidenceOf(edge)}`;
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
  const list = edges.filter(e => e.on && (e.data.a === id || e.data.b === id))
    .sort((m, n) => Number(Boolean(m.scope)) - Number(Boolean(n.scope)));
  if (!list.length) { if (pinned) unpin(false); return; }
  const next = list[list.indexOf(pinned) + 1] ?? null;
  if (next) pin(next, source ?? (stage.contains(document.activeElement) ? document.activeElement : stage));
  else unpin(false);
}

// The details card sits on the stage, clear of the two portraits it describes.
function placeRelation() {
  if (!named || relation.hidden || !layout || relation.classList.contains("is-inline")) return;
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
    const r = radiusOf(id) * view.scale + 4;
    const nx = p.x * view.scale + view.x, ny = p.y * view.scale + view.y;
    // Include the name strip, not just the portrait disc, in label clearance.
    const halfW = Math.max(r, 70 * view.scale);
    const top = ny - r, bottom = ny + r + 22 * view.scale;
    boxes.push({ id, nx, top, halfW, bottom, weight: id === named.data.a || id === named.data.b ? 60 : 1 });
  }
  let best = null;
  for (const [x, y, px, py] of spots) {
    let cost = Math.hypot(x - px, y - py) * 2;
    const dossier=$("map-inspector");
    if(!dossier.hidden&&stage.clientWidth>600&&workspace.classList.contains("is-cast-collapsed")){
      const d=dossier.getBoundingClientRect(),s=stage.getBoundingClientRect();
      cost+=Math.max(0,Math.min(x+w,d.right-s.left)-Math.max(x-w,d.left-s.left))*Math.max(0,Math.min(y+h,d.bottom-s.top)-Math.max(y-h,d.top-s.top))*120;
    }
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
    const line = edge.geometry ?? trimmed(edge);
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
  if (!pointers.size && event.pointerType === "mouse" && !event.buttons
    && !event.target.closest(".atlas-relation, button, summary")) {
    setEdgeHover(edgeAt(event));
  }
  const before = pointers.get(event.pointerId);
  if (!before) return;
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
  if(dismissedMenu){dismissedMenu=false;return;}
  if (event.target.closest(".node, .atlas-relation, a, button, summary")) return;
  const edge = edgeAt(event);
  if (edge && edge === pinned) unpin(false);
  else if (edge) pin(edge, stage);
  else if (pinned) unpin(false);
  else if(mapSelection) selectOnMap(null);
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
  event.preventDefault();
  const { x, y } = local(event);
  zoom(Math.exp(-Math.max(-120, Math.min(120, event.deltaY * (event.deltaMode ? 30 : 1))) * 0.0018), x, y);
}, { passive: false });

function evidenceKeys(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key !== "i" && event.key !== "I") return false;
  const button = event.target.closest?.(".node, .cast-node");
  const id = button ? button.dataset.id : mapSelection;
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

const menus=[$("portraits"),$("legend"),$("championship-outcomes")];
function closeAtlasMenus(except=null){for(const menu of menus)if(menu!==except)menu.open=false;}
function shellTrigger(){return [...document.querySelectorAll(".atlas-site-bar [data-eigetsu-nav-trigger][aria-expanded=true],.atlas-site-bar [data-eigetsu-theme-toggle][aria-expanded=true],.atlas-site-bar [data-eigetsu-menu-toggle][aria-expanded=true]")].find(e=>e.getClientRects().length);}
for(const menu of menus)menu.addEventListener("toggle",()=>{if(menu.open){closeAtlasMenus(menu);const trigger=shellTrigger();if(trigger)trigger.click();}else if(menu.id==="portraits")cancelRemoval(false);});
let dismissedMenu=false;
document.addEventListener("pointerdown",event=>{dismissedMenu=false;for(const menu of menus)if(menu.open&&!menu.contains(event.target)){dismissedMenu=stage.contains(event.target);menu.open=false;}});
document.addEventListener("click",event=>{if(event.target.closest(".atlas-site-bar"))closeAtlasMenus();});
document.addEventListener("keydown",event=>{
  if(event.key!=="Escape"||document.querySelector("dialog[open]"))return;
  const shell=shellTrigger();
  if(shell){shell.click();shell.focus({preventScroll:true});if(shell.getAttribute("aria-expanded")==="true")shell.click();}
  else {
    const menu=menus.find(m=>m.open);
    if(menu){menu.open=false;menu.querySelector("summary").focus({preventScroll:true});}
    else if(pinned)unpin(true);
    else if(!workspace.classList.contains("is-cast-collapsed"))setCastCollapsed(true);
    else if(mapSelection){const prev=mapSelection;selectOnMap(null);(nodes.get(prev)?.button.isConnected?nodes.get(prev).button:stage).focus({preventScroll:true});}
    else if(document.documentElement.classList.contains(FULLSCREEN_CLASS))setFullscreen(false);
    else return;
  }
  event.preventDefault();event.stopImmediatePropagation();
},true);

// ---- Local portraits ----------------------------------------------------
// Chosen images are kept as blobs in this browser only. Both the stage and
// the cast bank show the same verified portrait or the same dashed initials.
const MAX_BYTES = 24 * 1024 * 1024, MAX_FILES = 5000, MAX_DEPTH = 4;
const urls = new Map();
const chosen = new Set();       // characters whose image the visitor picked
const say = text => { $("portrait-status").textContent = text; };

const publicPortraits=safeCatalogue?.geometry.portraitIds;
const publicPortraitIds=new Set(publicPortraits?.values());
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open("eigetsu-atlas", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("portraits");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
database?.catch(() => {});       // portraits still work for this visit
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
let usePortraits=true;
function paintDossierFace(holder,id){
  const character=byId.get(id),url=usePortraits&&urls.get(id);
  holder.classList.toggle("is-obscured",Boolean(character?.masked));
  if(!url){holder.replaceChildren(character?.initials??"?");return;}
  const img=new Image();img.alt="";img.src=url;holder.replaceChildren(img);
}
function updateInspectorPortrait(){
  if(!mapSelection)return;
  paintDossierFace($("map-portrait"),mapSelection);
  for(const holder of $("map-evidence").querySelectorAll("[data-person-face]"))paintDossierFace(holder,holder.dataset.personFace);
}
$("toggle-portraits").addEventListener("click",()=>{
  usePortraits=!usePortraits;
  workspace.classList.toggle("hide-portraits",!usePortraits);
  $("toggle-portraits").setAttribute("aria-pressed",String(usePortraits));
  $("toggle-portraits").textContent="Show portraits — "+(usePortraits?"On":"Off");
  updateInspectorPortrait();
});
function countPortraits() {
  $("portrait-count").textContent=spoilerSafe?`${urls.size} public portraits loaded`:urls.size?urls.size+" of "+CHARACTERS.length+" portraits loaded":"No portraits loaded";
  $("toggle-portraits").hidden=urls.size===0;
  updateInspectorPortrait();
  $("clear-images").hidden = spoilerSafe || urls.size === 0;
  for (const host of [stage, workspace, castPanel]) host.classList.toggle("has-portraits", urls.size > 0);
  updateFallbackTitles();
}
function updateFallbackTitles() {
  const any = urls.size > 0;
  for (const c of CHARACTERS) {
    const text = spoilerSafe ? (urls.has(c.id)?"":publicPortraitIds.has(c.id)?"No verified public portrait loaded":c.masked?"Character concealed by spoiler protection":"Portrait withheld by spoiler protection") : urls.has(c.id) ? ""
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
  if(spoilerSafe&&!publicPortraitIds.has(id))return false;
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
  if(spoilerSafe)return;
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
  const sheets=spoilerSafe?SHEETS.map(sheet=>({...sheet,sprites:Object.fromEntries(Object.entries(sheet.sprites).filter(([id])=>publicPortraits.has(id)))})).filter(sheet=>Object.keys(sheet.sprites).length):SHEETS;
  const { missing, changed } = await readPortraits(open, async (id, { side, pixels }) => {
    const displayId=spoilerSafe?publicPortraits.get(id):id;
    const canvas = el("canvas");
    canvas.width = canvas.height = side;
    canvas.getContext("2d").putImageData(new ImageData(pixels, side), 0, 0);
    const blob = await new Promise(done => canvas.toBlob(done));
    if (!chosen.has(id) && !await showPortrait(displayId, blob)) return;
    used++;
    try { await store("readwrite", table => table.put(blob, GAME + id)); } catch { visit = true; }
  },sheets);
  if (used) store("readwrite", table => table.delete(REMOVED)).catch(() => {});
  if(spoilerSafe){say(`${used} verified public portraits loaded. Unreviewed and custom images remain withheld.`);return used;}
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

let imageTarget = DEFAULT_FOCUS;
$("pick-image").addEventListener("click", () => { if(spoilerSafe)return;imageTarget = mapSelection || DEFAULT_FOCUS; $("image-input").click(); });
$("image-input").addEventListener("change", async event => {
  if(spoilerSafe){event.target.value="";return;}
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  const name = nameOf(byId.get(imageTarget));
  const done = await adopt(imageTarget, file);
  say(done === true ? `Portrait set for ${name}.` : done ? `Portrait set for ${name}, for this visit only.` : "That file could not be used as an image.");
});
$("pick-folder").addEventListener("click", async () => {
  if(spoilerSafe)return;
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
  if(spoilerSafe){event.target.value="";return;}
  const files = [...event.target.files].filter(file => IMAGE_NAME.test(file.name)).slice(0, MAX_FILES);
  event.target.value = "";
  await useFolder(files);
});
function cancelRemoval(focus=true){$("confirm-removal").hidden=true;$("clear-images").hidden=urls.size===0;if(focus)$("clear-images").focus();}
$("clear-images").addEventListener("click",()=>{$("clear-images").hidden=true;$("confirm-removal").hidden=false;$("removal-message").textContent="Remove "+urls.size+" saved "+(urls.size===1?"image?":"images?");$("cancel-remove").focus();});
$("cancel-remove").addEventListener("click",()=>cancelRemoval());
$("confirm-remove").addEventListener("click",async () => {
  if(spoilerSafe)return;
  $("confirm-removal").hidden=true;
  for (const id of [...urls.keys()]) showInitials(id);
  chosen.clear();
  try { await store("readwrite", table => { table.clear(); return table.put(true, REMOVED); }); say("Portraits removed."); }
  catch { say("Portraits hidden. Saved copies could not be removed."); }
  $("pick-image").focus();
});

async function restorePortraits() {
  try {
    if(spoilerSafe){
      if(await store("readonly",table=>table.get(REMOVED)))return;
      for(const [raw,id] of publicPortraits){
        const blob=await store("readonly",table=>table.get(GAME+raw));
        if(blob&&!urls.has(id))await showPortrait(id,blob);
      }
      if(!urls.size){const handle=await rememberedGame();if(handle)await useGame(await archiveOpener(handle));}
      return;
    }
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
if(spoilerSafe){
  $("atlas-help").textContent="This spoiler-protected graph keeps the Shared Story topology, with publicly promoted Master and supporting cast names, class-only Servants, and withheld identities and relationship details. Connectivity itself can imply spoilers. Select a character to highlight connections. Cast includes neutral placeholders. Select a line for permitted introductory notes or a concealed record; I cycles links. Arrow keys pan, plus and minus zoom, F fits, and Escape dismisses the topmost layer. Reveal full story explicitly to explore later details.";
  const about=$("legend").querySelector(".atlas-legend-method");
  for(const paragraph of about.querySelectorAll("p"))paragraph.remove();
  const intro=el("p","","Spoiler protection preserves the full Shared Story graph and its connections, but uses Master and supporting cast names and appearances reviewed from official pre-release marketing, class-only Servant names, and neutral placeholders. The layout groups the seven public ritual pairings around their contract connectors; nearby independent characters are positioned by graph affinity, not identified as faction members. Only reviewed local game portrait crops can appear; custom images are withheld. Protected relationship details, identities, routes and DLC are withheld. The visible topology can still imply spoilers. This is display protection, not a security boundary; the static full dataset and other pages are not protected.");
  about.insertBefore(intro,about.querySelector("h3"));
  about.append(el("p","","Research references inform layout and evidence review; they are not sources for individual game claims."));
  const legal=el("p","","Not affiliated with TYPE-MOON, Koei Tecmo or Marvelous. ");const link=el("a","","Licensing and rights");link.href="../about/#licensing";legal.append(link);about.append(legal);
  $("legend").querySelector('.atlas-role-key [data-role="dlc"]').remove();
  const hiddenKey=el("span","","Hidden characters");hiddenKey.dataset.role="hidden";$("legend").querySelector(".atlas-role-key").append(hiddenKey);
  $("portrait-safe-note").hidden=false;
  for(const id of ["pick-folder","pick-image","toggle-portraits","clear-images"])$(id).hidden=true;
  for(const paragraph of $("portraits").querySelectorAll(".atlas-panel > p"))if(paragraph.id!=="portrait-safe-note"&&paragraph.id!=="portrait-status")paragraph.hidden=true;
  $("portrait-count").textContent="0 public portraits loaded";
}
countPortraits();
layoutRatio=stage.clientWidth/Math.max(1,stage.clientHeight);arrange();
let viewport={w:innerWidth,h:innerHeight};
const layoutClass=r=>r<.9?"portrait":r>=1.6?"wide":"landscape";
new ResizeObserver(()=>{
  const next={w:stage.clientWidth,h:stage.clientHeight};
  if(next.w===size.w&&next.h===size.h)return;
  const previous=size;size=next;
  const resized=viewport.w!==innerWidth||viewport.h!==innerHeight;viewport={w:innerWidth,h:innerHeight};
  const ratio=next.w/Math.max(1,next.h);
  if(resized&&layoutClass(ratio)!==layoutClass(layoutRatio)){layoutRatio=ratio;arrange(false,true);}
  else setView({...view,x:view.x+(next.w-previous.w)/2,y:view.y+(next.h-previous.h)/2});
}).observe(stage);
restorePortraits();
