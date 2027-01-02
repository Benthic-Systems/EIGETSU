// SPDX-License-Identifier: GPL-3.0-only
// Pure graph functions for the Character Atlas: integrity, focus constellation
// layout, label text and local file-name matching. No DOM, so Node can test it.

import { CLOSENESS, GROUPS, MARKS } from "./atlas-data.js";
import * as catalogue from "./atlas-data.js";

export function validateAtlas({ characters, relationships, sources, routes, types, focus, scenarios = catalogue.SCENARIOS ?? {} }) {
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
    if (e.scenario !== undefined) {
      const scenario = Object.hasOwn(scenarios, e.scenario) ? scenarios[e.scenario] : null;
      if (!scenario) errors.push(`${e.id} has unknown scenario ${e.scenario}`);
      else if (e.dlc !== scenario.dlc || e.route) errors.push(`${e.id} has conflicting scenario scope`);
    }
    if (e.dlc !== undefined && ![1, 2, 3].includes(e.dlc)) errors.push(`${e.id} has unknown DLC ${e.dlc}`);
    if (e.close !== undefined && ![1, 2, 3].includes(e.close)) errors.push(`${e.id} has unknown closeness ${e.close}`);
    if (e.makeshift !== undefined && (typeof e.makeshift !== "boolean" || e.type !== "contract")) errors.push(`${e.id} has a makeshift flag off a contract`);
    if (e.caveat !== undefined && !e.caveat) errors.push(`${e.id} has an empty caveat`);
    if (!e.label || !e.note) errors.push(`${e.id} lacks a label or note`);
    if (!e.sources?.length || e.sources.some(s => !Object.hasOwn(sources, s))) errors.push(`${e.id} lacks a known source`);
    if (Boolean(e.where) !== Boolean(e.sources?.includes("game-text"))) errors.push(`${e.id} needs a scene with in-game text, and only then`);
    for (const route of e.route ? routesOf(e) : [""]) {
      const key = [[e.a, e.b].sort().join("|"), route, e.dlc ?? "", e.scenario ?? "", e.type].join("|");
      if (seen.has(key)) errors.push(`${e.id} repeats a pair in the same scope`);
      seen.add(key);
    }
  }
  // Integrity is global; a character may exist only in a DLC or branch.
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

export const routesOf = edge => edge.route ? [edge.route].flat() : [];

// No general DLC events are silently attributed to an alternate faction ending.
export const sharedEdge = e => !e.route && !e.dlc && !e.scenario;
export function inScope(relationships, context = "", scenario = "") {
  if (context === "all") return relationships.slice();
  if (!context) return relationships.filter(sharedEdge);
  if (context === "base-events" || context === "boss")
    return relationships.filter(e => !e.route && !e.dlc && e.scenario === (context === "boss" ? "boss" : scenario === "servant-control" ? scenario : "base-events"));
  if (["dlc1", "dlc2", "dlc3"].includes(context)) {
    const dlc = Number(context.at(-1));
    if (dlc === 1 && !scenario) return relationships.filter(e => e.dlc === 1 && !e.route);
    if (scenario && (dlc !== 1 || !/^keian-(saber|rider|berserker|archer|lancer|assassin|caster)$/.test(scenario))) return [];
    return relationships.filter(e => e.dlc === dlc && !e.route && (scenario ? e.scenario === scenario : !e.scenario));
  }
  if (!Object.hasOwn(catalogue.ROUTES, context)) return [];
  return relationships.filter(e => sharedEdge(e) || (!e.dlc && !e.scenario && routesOf(e).includes(context)));
}
export const onRoute = (relationships, route) => inScope(relationships, route);
export function scopeText(edge, routes, scenarios = catalogue.SCENARIOS ?? {}) {
  if (edge.scenario) return scenarios[edge.scenario]?.label ?? edge.scenario;
  if (edge.route) return routesOf(edge).map(route => routes[route]).join(", ");
  return edge.dlc ? `DLC ${edge.dlc}` : "";
}

// Broad bands, never an exact order: the nearest link between the two counts,
// and a link that holds on one route or in one DLC only counts one band lower.
export function closeness(edge) {
  return edge.close ?? Math.min(3, CLOSENESS[edge.type] + (edge.route || edge.dlc || edge.scenario ? 1 : 0));
}

export const groupOf = c => Object.keys(GROUPS).find(group => GROUPS[group].kinds.includes(c.kind));
export const markOf = c => c.also ?? (Object.hasOwn(MARKS, c.kind) ? c.kind : null);

// The original seven pairs: contracts that hold on every route.
export function partners(relationships) {
  const pairs = new Map();
  for (const e of relationships) if (e.type === "contract" && sharedEdge(e)) pairs.set(e.a, e.b).set(e.b, e.a);
  return pairs;
}

// The seven displayed Master/Servant dyads, with the contract that joins them.
export function dyads(relationships) {
  const order = new Map();
  const found = [];
  for (const e of relationships) {
    if (e.type !== "contract" || !sharedEdge(e)) continue;
    if (!order.has(e.a)) order.set(e.a, found.length);
    found.push({ a: e.a, b: e.b, edge: e });
  }
  return found.sort((m, n) => order.get(m.a) - order.get(n.a));
}


// Deterministic, topology-first bounded Fruchterman–Reingold-inspired
// layout, not a full ForceAtlas2 or stress-majorization implementation.
// The four fixed seeds keep the settled network stable; crossings and
// footprint-aware packing choose among the candidates. No focal character.
function graphOf(characters, relationships) {
  const active = new Set(relationships.flatMap(e => [e.a, e.b]));
  const cast = characters.filter(c => active.has(c.id));
  const index = new Map(cast.map((c,i) => [c.id,i]));
  const adjacent = cast.map(() => new Set()), pairs = new Map();
  for (const e of relationships) {
    const a=index.get(e.a), b=index.get(e.b);
    if(a===undefined || b===undefined || a===b) continue;
    adjacent[a].add(b); adjacent[b].add(a);
    const key=Math.min(a,b)+":"+Math.max(a,b);
    const weight=e.type==="contract"?1.65:closeness(e)===1?1.28:1;
    if(!pairs.has(key)||pairs.get(key).weight<weight) pairs.set(key,{a,b,weight});
  }
  const radii=cast.map((c,i)=>Math.min(47,19+7.8*(Math.sqrt(adjacent[i].size)-1)));
  return {cast,index,adjacent,pairs:[...pairs.values()],radii};
}
// Class anchors come only from shared-story Master/Servant contract records.
// A nearby unpaired character is not a faction member: unique direct-neighbour
// affinity is a placement heuristic, irrespective of the edge's relationship
// type (including conflict). Ties and characters without a direct tie stay free.
export function factionLayoutGroups(characters, relationships) {
  const shared=relationships.filter(sharedEdge);
  const byId=new Map(characters.map(c=>[c.id,c]));
  const seen=new Set();
  const anchors=dyads(shared).filter(({a,b})=>{
    const key=[a,b].sort().join("|");
    if(seen.has(key)||byId.get(a)?.kind!=="master"||byId.get(b)?.kind!=="servant")return false;
    seen.add(key);
    return true;
  });
  const owner=new Map();
  anchors.forEach(({a,b},i)=>{owner.set(a,i);owner.set(b,i);});
  const graph=graphOf(characters,shared);
  const placement=new Map(owner);
  for(const [i,c] of graph.cast.entries()){
    if(owner.has(c.id))continue;
    const counts=anchors.map(()=>0);
    for(const j of graph.adjacent[i]){
      const group=owner.get(graph.cast[j].id);
      if(group!==undefined)counts[group]++;
    }
    const max=Math.max(0,...counts);
    if(max>0&&counts.filter(n=>n===max).length===1)placement.set(c.id,counts.indexOf(max));
  }
  return {anchors,placement};
}

function factionCandidate(pts,g,groupOf,sharedPairs,frameIndices,aspect){
  const box=geometry(pts,g.radii,frameIndices),ratio=box.w/box.h;
  const sx=ratio<aspect?Math.min(1.18,aspect/ratio):1;
  const sy=ratio>aspect?Math.min(1.18,ratio/aspect):1;
  for(const p of pts){p.x*=sx;p.y*=sy;}
  const adjusted=geometry(pts,g.radii,frameIndices);
  let within=0,between=0,wi=0,be=0,overlap=0;
  const active=new Set(sharedPairs.flatMap(e=>[e.a,e.b]));
  for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){
    if(!active.has(i)||!active.has(j))continue;
    const a=pts[i],b=pts[j],dx=Math.abs(a.x-b.x),dy=Math.abs(a.y-b.y),d=Math.hypot(dx,dy);
    if(groupOf[i]>=0&&groupOf[i]===groupOf[j]){within+=d;wi++;}
    else{between+=d;be++;}
    if(dx<144&&dy<g.radii[i]+g.radii[j]+35)overlap++;
  }
  const separation=wi&&be?(between/be)/Math.max(1,within/wi):1;
  const mean=sharedPairs.reduce((s,e)=>s+Math.hypot(pts[e.a].x-pts[e.b].x,pts[e.a].y-pts[e.b].y),0)/Math.max(1,sharedPairs.length);
  // Objective is geometry only: crossings, edge length, footprint, aspect and
  // proximity of the class anchors. No changes to relationship or degree data.
  return crossings(pts,sharedPairs)*2+crossings(pts,g.pairs)*.15+mean*.03
    +Math.sqrt(box.w*box.h)*.02+Math.abs(Math.log(adjusted.w/adjusted.h/aspect))*25
    -35*separation+20*overlap;
}
function geometry(pts,radii,indices=null){
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(let i=0;i<pts.length;i++){
    if(indices&&!indices.has(i))continue;
    const p=pts[i], rad=radii[i], half=Math.max(rad,70);
    l=Math.min(l,p.x-half);r=Math.max(r,p.x+half);t=Math.min(t,p.y-rad);b=Math.max(b,p.y+rad+22);
  }
  return {l,r,t,b,w:r-l,h:b-t};
}
function separate(pts,radii, sweeps=48){
  for(let s=0;s<sweeps;s++){
    let collision=false;
    for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){
      const a=pts[i],b=pts[j],dx=b.x-a.x,dy=b.y-a.y;
      const ox=144-Math.abs(dx),oy=radii[i]+radii[j]+35-Math.abs(dy);
      if(ox<=0||oy<=0)continue;
      collision=true;
      if(ox<oy){const v=(dx<0?-1:1)*(ox+.2)/2;a.x-=v;b.x+=v;}
      else{const v=(dy<0?-1:1)*(oy+.2)/2;a.y-=v;b.y+=v;}
    }
    if(!collision)break;
  }
}
function crossings(pts, pairs) {
  const cross=(a,b,c)=> (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  let hits=0;
  for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++){
    const a=pairs[i],b=pairs[j];
    if(a.a===b.a||a.a===b.b||a.b===b.a||a.b===b.b)continue;
    if(cross(pts[a.a],pts[a.b],pts[b.a])*cross(pts[a.a],pts[a.b],pts[b.b])<0&&cross(pts[b.a],pts[b.b],pts[a.a])*cross(pts[b.a],pts[b.b],pts[a.b])<0)hits++;
  }
  return hits;
}
function seededPositions(n, seed){
  let state=seed>>>0;
  const rnd=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
  const span=105*Math.sqrt(n);
  return Array.from({length:n},()=>({x:(rnd()-.5)*span,y:(rnd()-.5)*span}));
}
function topologicalLayout(characters,relationships,{aspect=1.6}={}){
  const g=graphOf(characters,relationships), {cast,adjacent,pairs,radii}=g,n=cast.length;
  if(!n)return {position:new Map(),radii:new Map(),degree:new Map()};
  if(n===1)return {position:new Map([[cast[0].id,{x:0,y:0}]]),radii:new Map([[cast[0].id,radii[0]]]),degree:new Map([[cast[0].id,0]])};
  // Only dense contexts that contain all seven documented class anchors use
  // this placement. Sparse DLC and optional episodes retain their own layout.
  const factions=factionLayoutGroups(characters,relationships),
    grouped=factions.anchors.length>=7,
    groupOf=cast.map(c=>grouped?(factions.placement.get(c.id)??-1):-1),
    clusters=factions.anchors.map((_,i)=>cast.flatMap((c,j)=>groupOf[j]===i?[j]:[])),
    shared=grouped?graphOf(characters,relationships.filter(sharedEdge)):null,
    sharedPairs=shared?shared.pairs.map(e=>({a:g.index.get(shared.cast[e.a].id),b:g.index.get(shared.cast[e.b].id)})):[],
    frameIndices=grouped?new Set(relationships.filter(e=>!e.dlc&&!e.scenario).flatMap(e=>[g.index.get(e.a),g.index.get(e.b)])):null;
  let best=null;
  const k=n<9?125:138, desiredAspect=n<9?Math.min(1.25,aspect):Math.max(.62,Math.min(1.65,aspect));
  for(let run=0;run<4;run++){
    const pts=seededPositions(n,12345+run*5521);
    for(let tick=0;tick<220;tick++){
      const delta=pts.map(p=>({x:-p.x*.075,y:-p.y*.075}));
      for(let i=0;i<n;i++) for(let j=i+1;j<n;j++){
        const dx=pts[j].x-pts[i].x||.001,dy=pts[j].y-pts[i].y||.001,d=Math.hypot(dx,dy);
        const force=k*k/d;
        delta[i].x-=dx/d*force;delta[i].y-=dy/d*force;
        delta[j].x+=dx/d*force;delta[j].y+=dy/d*force;
      }
      for(const e of pairs){
        const a=pts[e.a],b=pts[e.b],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1;
        const f=d*d/k*e.weight/d;
        delta[e.a].x+=dx*f;delta[e.a].y+=dy*f;delta[e.b].x-=dx*f;delta[e.b].y-=dy*f;
      }
      if(grouped){
        const centers=clusters.map(group=>({
          x:group.reduce((s,i)=>s+pts[i].x,0)/group.length,
          y:group.reduce((s,i)=>s+pts[i].y,0)/group.length
        }));
        for(let a=0;a<clusters.length;a++){
          const center=centers[a];
          for(const i of clusters[a]){
            delta[i].x+=(center.x-pts[i].x)*.7;
            delta[i].y+=(center.y-pts[i].y)*.7;
          }
          for(let b=a+1;b<clusters.length;b++){
            const dx=centers[b].x-center.x||.001,dy=centers[b].y-center.y||.001,d=Math.hypot(dx,dy);
            const force=.3*k*k/d;
            for(const i of clusters[a]){delta[i].x-=dx/d*force;delta[i].y-=dy/d*force;}
            for(const i of clusters[b]){delta[i].x+=dx/d*force;delta[i].y+=dy/d*force;}
          }
        }
      }
      const temp=k*.28*(1-tick/220)+.25;
      for(let i=0;i<n;i++){
        const v=delta[i],d=Math.hypot(v.x,v.y)||1,step=Math.min(temp,d*.08);
        pts[i].x+=v.x/d*step;pts[i].y+=v.y/d*step;
      }
    }
    // Orient rather than stretch: prefer the rotation closest to a compact,
    // screen-aware aspect. A principal axis alone is poor for small graphs.
    const cx=pts.reduce((s,p)=>s+p.x,0)/n,cy=pts.reduce((s,p)=>s+p.y,0)/n;
    for(const p of pts){p.x-=cx;p.y-=cy;}
    let oriented=null;
    for(let j=0;j<12;j++){
      const angle=j*Math.PI/12, cos=Math.cos(angle),sin=Math.sin(angle);
      const p=pts.map(q=>({x:cos*q.x-sin*q.y,y:sin*q.x+cos*q.y}));separate(p,radii,30);
      if(grouped){
        const energy=factionCandidate(p,g,groupOf,sharedPairs,frameIndices,desiredAspect);
        if(!best||energy<best.energy)best={pts:p,energy};
        continue;
      }
      const box=geometry(p,radii);
      const cost=Math.abs(Math.log(box.w/box.h/desiredAspect)) + Math.sqrt(box.w*box.h)/4000;
      if(!oriented||cost<oriented.cost)oriented={p,box,cost};
    }
    if(grouped)continue;
    const pp=oriented.p, box=geometry(pp,radii);
    const cross=crossings(pp,pairs),mean=pairs.reduce((s,e)=>s+Math.hypot(pp[e.a].x-pp[e.b].x,pp[e.a].y-pp[e.b].y),0)/Math.max(1,pairs.length);
    const energy=cross*2+mean*.045+Math.sqrt(box.w*box.h)*.02+oriented.cost*20;
    if(!best||energy<best.energy)best={pts:pp,energy};
  }
  // A small expansion along the shorter screen axis, never a compression.
  // Cap at 18% instead of stretching the graph to the entire viewport.
  const box=geometry(best.pts,radii), goal=Math.max(.62,Math.min(1.65,aspect));
  const sx=!grouped&&box.w/box.h<goal?Math.min(1.18,goal*box.h/box.w):1;
  const sy=!grouped&&box.w/box.h>goal?Math.min(1.18,box.w/(goal*box.h)):1;
  return {position:new Map(cast.map((c,i)=>[c.id,{x:best.pts[i].x*sx,y:best.pts[i].y*sy}])),radii:new Map(cast.map((c,i)=>[c.id,radii[i]])),degree:new Map(cast.map((c,i)=>[c.id,adjacent[i].size]))};
}

/** Distinct pairs and documented records are separate quantities. */
export function networkStats(relationships){
  return {records:relationships.length, pairs:new Set(relationships.map(e=>[e.a,e.b].sort().join("|"))).size,
    characters:new Set(relationships.flatMap(e=>[e.a,e.b])).size};
}
export const DLC_LABELS={1:"Keian Command Championship",2:"Yagyu Sword Chronicles",3:"Bailong and the Crimson Demon"};
export function recordContext(edge, routes=catalogue.ROUTES, scenarios=catalogue.SCENARIOS){
  if(edge.scenario) return (edge.dlc?DLC_LABELS[edge.dlc]+" · ":"")+(scenarios[edge.scenario]?.label??edge.scenario);
  if(edge.route) return routesOf(edge).map(route=>routes[route]).join(", ");
  return edge.dlc?DLC_LABELS[edge.dlc]:"Shared story";
}
export function overviewLayout(characters,relationships,{aspect=1.6, anchor=null}={}){
  const g=graphOf(characters,relationships);
  // Dense main-story contexts are the same map with inactive nodes removed.
  // Degrees and sizes are always recalculated from the selected records.
  if(anchor && g.cast.length>=20 && g.cast.every(c=>anchor.position.has(c.id))){
    return {position:new Map(g.cast.map(c=>[c.id,anchor.position.get(c.id)])),
      radii:new Map(g.cast.map((c,i)=>[c.id,g.radii[i]])),degree:new Map(g.cast.map((c,i)=>[c.id,g.adjacent[i].size]))};
  }
  return topologicalLayout(characters,relationships,{aspect});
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
    const reach = radius instanceof Map ? (radius.get(id) ?? 34) + 5 : radius;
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
export function chooseBends(relationships, position, radii = 34) {
  const pairs = new Map();
  for (const e of relationships) {
    if (!position.has(e.a) || !position.has(e.b)) continue;
    const key = [e.a, e.b].sort().join("|");
    pairs.set(key, [...(pairs.get(key) ?? []), e]);
  }
  const bends = new Map();
  for (const group of pairs.values()) {
    const shifts = [0, 10, -10, 20, -20, 30, -30, 42, -42, 56, -56, 72, -72, 90, -90, 112, -112];
    const offset = i => (i - (group.length - 1) / 2) * 24;
    let best = null;
    for (const shift of shifts) {
      const cost = group.reduce((sum, e, i) => sum + obstruction(e, shift + offset(i), position, radii), 0) + Math.abs(shift) * 0.02;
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
