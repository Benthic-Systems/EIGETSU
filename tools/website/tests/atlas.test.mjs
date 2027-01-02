// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { CHARACTERS, CLOSENESS, DEFAULT_FOCUS, GROUPS, RELATION_TYPES, RELATIONSHIPS, ROUTES, SCENARIOS, SOURCES } from "../../../website/atlas/atlas-data.js";
import { overviewLayout, factionLayoutGroups, networkStats, recordContext, bow, chooseBends, closeness, distances, dyads, groupOf, markOf, matchPortraits, obstruction, inScope, onRoute, partners, pointAt, routesOf, scopeText, trimCurve, validateAtlas } from "../../../website/atlas/atlas-core.js";
import { crop, readPortraits, SHEETS } from "../../../website/atlas/atlas-portraits.js";
import { syntheticArchive } from "./fixtures/atlas-archive.mjs";

const root = new URL("../../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const graph = { characters: CHARACTERS, relationships: RELATIONSHIPS, sources: SOURCES, routes: ROUTES, types: RELATION_TYPES, focus: DEFAULT_FOCUS };
const between = (a, b) => RELATIONSHIPS.filter(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
const direct = (id, route = null) => onRoute(RELATIONSHIPS, route).filter(e => e.a === id || e.b === id);

test("the atlas data is sound", () => {
  assert.deepEqual(validateAtlas(graph), []);
});

test("the integrity check catches broken data", () => {
  const edge = RELATIONSHIPS[0];
  const contract = RELATIONSHIPS.find(e => e.type === "contract");
  const plain = RELATIONSHIPS.find(e => e.type !== "contract");
  const broken = change => validateAtlas({ ...graph, ...change }).join("\n");
  assert.match(broken({ characters: [...CHARACTERS, CHARACTERS[0]] }), /duplicate character iori/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, edge] }), /duplicate relationship/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", b: "nobody" }] }), /unknown character nobody/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", sources: [] }] }), /lacks a known source/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", route: "made-up" }] }), /unknown route/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", close: 4 }] }), /unknown closeness 4/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", sources: ["game-text"] }] }), /needs a scene/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...plain, id: "x", makeshift: true }] }), /makeshift flag off a contract/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...contract, id: "x", makeshift: "yes" }] }), /makeshift flag off a contract/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", caveat: "" }] }), /empty caveat/);
  assert.match(broken({ characters: [...CHARACTERS, { ...CHARACTERS[0], id: "loner" }] }), /loner is not connected/);
});

test("the seven contracts and their makeshift distinction stay exact", () => {
  const pairs = RELATIONSHIPS.filter(e => e.type === "contract" && !e.route && !e.dlc).map(e => `${e.a}:${e.b}`);
  assert.equal(partners(RELATIONSHIPS).size, 14);
  assert.deepEqual(pairs.sort(), ["chiemon:jeanne", "dorothea:saburou", "iori:takeru", "takao:musashi-berserker",
    "yasuhiro:are", "yui:ushi-gozen", "zheng:zhou-yu"]);
  assert.deepEqual(dyads(RELATIONSHIPS).map(d => `${d.a}:${d.b}`), ["iori:takeru", "zheng:zhou-yu", "chiemon:jeanne",
    "yui:ushi-gozen", "yasuhiro:are", "dorothea:saburou", "takao:musashi-berserker"]);
  const makeshift = RELATIONSHIPS.filter(e => e.makeshift).map(e => e.id);
  assert.deepEqual(makeshift, ["contract-berserker"]);
  assert.equal(dyads(RELATIONSHIPS).at(-1).edge.makeshift, true);
  assert.ok(dyads(RELATIONSHIPS).slice(0, -1).every(d => !d.edge.makeshift));
  assert.equal(between("dorothea", "yui")[0].caveat, "Dorothea is alive at that point only if Iori helped her earlier.");
});

test("identities stay distinct", () => {
  const labels = CHARACTERS.map(c => c.short ?? c.name);
  assert.equal(new Set(labels).size, labels.length, "graph labels are unique");
  for (const label of labels) assert.ok(label.length <= 16, label);
  assert.equal(between("iori", "musashi-teacher")[0].type, "family");
  assert.notEqual(between("iori", "musashi-berserker")[0].type, "family");
  assert.equal(between("musashi-teacher", "musashi-berserker")[0].type, "origin");
  assert.deepEqual(between("takao", "musashi-teacher"), []);
  assert.equal(between("kaya", "ototachibana")[0].type, "origin");
  assert.equal(between("takeru", "ototachibana")[0].type, "family");
  assert.deepEqual(between("takeru", "kaya").map(e => e.id), ["takeru-kaya-rescue"]);
  assert.equal(between("takeru", "kaya")[0].directed, true);
  assert.equal(between("takeru", "kaya")[0].type, "bond");
  assert.equal(between("takeru", "kaya")[0].a, "takeru");
});

// Iori's circle is pinned, so a new direct link is a deliberate, sourced change.
test("only supported characters link directly to Iori", () => {
  const distance = distances(CHARACTERS, RELATIONSHIPS, "iori");
  const outer = CHARACTERS.filter(c => distance.get(c.id) > 1).map(c => c.id).sort();
  assert.deepEqual(outer, ["cai-yulian", "jeanne", "samson", "souiken",
    "takatoshi", "ushi-gozen", "yamabuki", "zhao-yun", "zhou-yu"]);
});

test("rogue Servants and every episode are represented", () => {
  assert.equal(CHARACTERS.filter(c => c.kind === "rogue").length, 8);
  for (const dlc of [1, 2, 3]) assert.ok(RELATIONSHIPS.some(e => e.dlc === dlc), `DLC ${dlc}`);
  for (const route of Object.keys(ROUTES)) assert.ok(RELATIONSHIPS.some(e => routesOf(e).includes(route)), route);
  assert.ok(RELATIONSHIPS.some(e => e.directed), "directed links exist");
  assert.equal(RELATIONSHIPS.filter(e => e.route && e.dlc).length, 0, "routes and DLC never mix on one line");
});

test("each ending adds only its own relationships to the shared ones", () => {
  const ids = route => onRoute(RELATIONSHIPS, route).map(e => e.id);
  const shared = ids(null);
  const extra = route => ids(route).filter(id => !shared.includes(id)).sort();
  assert.ok(onRoute(RELATIONSHIPS, null).every(e => !e.route));
  assert.ok(onRoute(RELATIONSHIPS, null).every(e => !e.dlc && !e.scenario), "shared contains no DLC or alternate scenes");
  assert.deepEqual(extra("light"), ["are-takeru-light", "chiemon-yui-light", "dorothea-saburou-light", "iori-are-light", "iori-yui-light", "iori-zheng-light", "takeru-zheng-light", "zheng-are", "zheng-dorothea"]);
  assert.deepEqual(extra("flames"), ["chiemon-jeanne-flames", "dorothea-saburou-flames", "iori-chiemon-flames", "jeanne-yasuhiro", "kaya-jeanne-flames"]);
  assert.deepEqual(extra("darkness"), ["chiemon-are-darkness", "iori-chiemon-darkness", "iori-takeru-darkness", "iori-yui-darkness", "zheng-are"]);
  for (const route of Object.keys(ROUTES)) for (const id of shared) assert.ok(ids(route).includes(id), `${route} keeps ${id}`);
  const yui = route => onRoute(between("iori", "yui"), route).map(e => e.label);
  assert.deepEqual(yui("light"), ["Rival who admires him", "Fights beside him"]);
  assert.deepEqual(yui("flames"), ["Rival who admires him"]);
  assert.deepEqual(yui("darkness"), ["Rival who admires him", "Loses her faith in him"]);
  assert.equal(scopeText({ route: "light" }, ROUTES), ROUTES.light);
  assert.equal(scopeText({ dlc: 2 }, ROUTES), "DLC 2");
});

test("groups and marks cover everyone once", () => {
  const members = group => CHARACTERS.filter(c => groupOf(c) === group).map(c => c.id);
  assert.equal(Object.keys(GROUPS).flatMap(members).length, CHARACTERS.length);
  assert.equal(members("pair").length, 14);
  assert.equal(members("rogue").length, 8);
  assert.deepEqual(members("past").sort(), ["kojirou", "musashi-teacher", "sword-saint", "yagorou"]);
  const mark = id => markOf(CHARACTERS.find(c => c.id === id));
  assert.deepEqual(["iori", "takeru", "circe", "kaya", "ototachibana", "munenori"].map(mark), ["master", "servant", "rogue", null, "servant", "rogue"]);
});

test("backstory and directed links say only what is supported", () => {
  const link = id => RELATIONSHIPS.find(e => e.id === id);
  assert.deepEqual(between("sword-saint", "musashi-teacher"), [], "the Sword Saint is not identified");
  assert.deepEqual(between("sword-saint", "kojirou"), []);
  for (const [id, a, b] of [["circe-iori-pig", "circe", "iori"], ["kaya-yui", "kaya", "yui"], ["kaya-chiemon", "chiemon", "kaya"],
    ["chiemon-ototachibana", "chiemon", "ototachibana"], ["yagorou-iori", "yagorou", "iori"]]) {
    assert.deepEqual([link(id).a, link(id).b, link(id).directed, link(id).route], [a, b, true, undefined], id);
  }
  assert.deepEqual(between("ototachibana", "yui"), [], "Kaya, not Ototachibana, nurses Shousetsu");
  assert.match(link("kaya-chiemon").note, /hosts the fifteenth Servant/);
});

test("curves trim at portrait discs and the layout is deterministic", () => {
  const once = () => JSON.stringify([...overviewLayout(CHARACTERS, RELATIONSHIPS).position]);
  assert.equal(once(), once());
  const line = bow({ x: 0, y: 0 }, { x: 200, y: 0 }, 0);
  const trimmed = trimCurve(line, 30, 40);
  assert.equal(trimmed.empty, false);
  assert.ok(trimmed.p.x >= 29 && trimmed.q.x <= 161);
  assert.ok(Math.abs(pointAt(line, 0.5).x - 100) < 0.001);
});

test("portrait files match exact names and never guess", () => {
  const { matched, ambiguous } = matchPortraits(CHARACTERS, ["Miyamoto Iori.png", "cu-chulainn.webp", "Cú Chulainn.png",
    "Saber.jpg", "Miyamoto Musashi.png", "musashi-teacher.png", "iori-old.png", "Musashi.png", "notes.txt", "kaya.svg"]);
  assert.deepEqual([...matched], [["iori", "Miyamoto Iori.png"], ["cu-chulainn", "cu-chulainn.webp"], ["takeru", "Saber.jpg"], ["musashi-teacher", "musashi-teacher.png"]]);
  assert.deepEqual(ambiguous, ["Cú Chulainn.png", "Miyamoto Musashi.png"]);
});

test("the game portrait map is complete and names each character once", () => {
  const ids = SHEETS.flatMap(sheet => Object.keys(sheet.sprites));
  assert.equal(new Set(ids).size, ids.length);
  const without = CHARACTERS.filter(c => !ids.includes(c.id)).map(c => c.id).sort();
  assert.deepEqual(without, ["giovanni", "kojirou", "musashi-teacher", "souiken", "sword-saint", "takatoshi", "yagorou"], "only characters with no portrait in the game");
  assert.equal(ids.length + without.length, CHARACTERS.length, "no unknown characters");
  const numbers = SHEETS.flatMap(sheet => Object.values(sheet.sprites).map(([number]) => number));
  assert.equal(new Set(numbers).size, numbers.length);
  for (const sheet of SHEETS) {
    assert.match(sheet.archive, /^0x[0-9a-f]{8}\.fdata$/);
    assert.match(sheet.sha256, /^[0-9a-f]{64}$/);
  }
});

test("game portraits are read by exact archive, and a changed file is refused", async () => {
  const { archive, sheet } = syntheticArchive();
  const read = async (bytes, entry = sheet) => {
    const asked = [], shown = new Map();
    const result = await readPortraits(async name => { asked.push(name); return bytes && new Blob([bytes]); }, (id, image) => shown.set(id, image), [entry]);
    return { ...result, asked, shown };
  };
  const good = await read(archive);
  assert.deepEqual(good.asked, [sheet.archive]);
  assert.deepEqual([good.missing, good.changed], [[], []]);
  assert.equal(good.shown.get("iori").side, 28);
  assert.deepEqual([...good.shown.get("iori").pixels.slice(0, 4)], [200, 0, 0, 255]);
  assert.deepEqual([...good.shown.get("takeru").pixels.slice(-4)], [0, 200, 0, 255]);

  const altered = Buffer.from(archive);
  altered[altered.length - 1] ^= 1;
  for (const bytes of [altered, archive.subarray(0, 200), Buffer.from("short")]) {
    const bad = await read(bytes);
    assert.deepEqual(bad.changed, ["iori", "takeru"]);
    assert.equal(bad.shown.size, 0);
  }
  assert.deepEqual((await read(archive, { ...sheet, fileId: 5 })).changed, ["iori", "takeru"]);
  assert.deepEqual((await read(null)).missing, ["iori", "takeru"]);
  assert.throws(() => crop({ width: 8, height: 8, rgba: new Uint8ClampedArray(256) }, 4, 0, 8, 1), /outside/);
});


test("the page is registered, linked from Explore and self-contained", async () => {
  const html = await read("website/atlas/index.html");
  const registry = JSON.parse(await read("website/pages.json"));
  const page = registry.pages.find(p => p.url === "/atlas/");
  assert.equal(page.status, "live");
  assert.ok(html.includes(`<title>${page.title}</title>`));
  assert.doesNotMatch(html, /noindex/);
  assert.match(html, /href="\.\.\/atlas\/" aria-current="page"><span class="eigetsu-nav-link-label">Character Atlas</);
  assert.match(html, /<cite>Fate\/Grand Order<\/cite> collaboration is not included yet\./);
  assert.match(html, /<main id="main" class="atlas-page" tabindex="-1">/);
  assert.match(html, /<div id="workspace" class="atlas-workspace is-cast-collapsed">/);
  assert.match(html, /<aside id="cast"/);
  assert.match(html, /<div id="relation" class="atlas-relation" role="group"/);
  assert.match(html, /Arrowheads point to the recipient\./);
  const template = await read("tools/website/templates/atlas-main.html");
  assert.ok(html.includes(template.trim()), "generated Atlas page includes the current template");
  for (const id of ["fit", "cast-toggle", "cast-reopen", "fullscreen", "exit-fullscreen", "cast-search", "cast-focus-name", "stage-status"]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /makeshift Takao–Musashi contract, also written out as/);
  const css = await read("website/atlas/atlas.css");
  assert.match(css, /height: 100dvh/, "Atlas fills the dynamic viewport");
  assert.match(css, /html\.atlas-fullscreen/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.equal((html.match(/class="eigetsu-theme-control"/g) ?? []).length, 1);
  assert.ok((await read("website/sitemap.xml")).includes("/EIGETSU/atlas/"));
  for (const other of ["index", "404", "about/index", "archive/index", "viewer/index", "dialogue/index", "research/index", "research/tools/index", "research/tools/translation/index", "research/tools/dialogue-workbench/index"]) {
    assert.match(await read(`website/${other}.html`), /atlas\/"><span class="eigetsu-nav-link-label">Character Atlas<\/span>/, other);
  }
  assert.match(html, /default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:;/);
  assert.doesNotMatch(html, /<(?:script|link|img)[^>]+(?:src|href)="https?:(?!\/\/benthic-systems\.github\.io\/EIGETSU\/atlas\/")/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i);
  const files = await readdir(new URL("website/atlas/", root));
  assert.deepEqual(files.filter(name => !/\.(?:js|css|html|md)$/.test(name)), [], "no images ship with the page");
});

test("new evidence-backed relationships are directed and distinguish rescue, poison and DLC aid", () => {
  for (const [id, a, b, type, dlc] of [
    ["saburou-iori-poison", "saburou", "iori", "conflict", undefined],
    ["takeru-kaya-rescue", "takeru", "kaya", "bond", undefined],
    ["ibuki-takeru-aid", "ibuki", "takeru", "alliance", 1],
  ]) {
    const e = RELATIONSHIPS.find(e => e.id === id);
    assert.deepEqual([e.a, e.b, e.type, e.dlc, e.directed, e.route], [a, b, type, dlc, true, undefined]);
    assert.ok(e.sources.includes("game-text") && e.where);
  }
  assert.deepEqual(between("takao", "iori").map(e => [e.type, e.scenario]), [["interaction", "base-events"]]);
});

test("each piece of evidence has an exclusive chapter or named ending", () => {
  const visible = (view, option) => inScope(RELATIONSHIPS, view, option);
  assert.equal(visible("").length, 57);
  assert.equal(visible("boss").length, 2);
  assert.equal(visible("base-events").length, 2);
  assert.equal(visible("base-events", "servant-control").length, 10);
  for (const context of ["boss", "base-events"]) assert.ok(visible(context).every(e => e.scenario === context));
  assert.ok(visible("base-events", "servant-control").every(e => e.scenario === "servant-control"));
  for (const [i, count] of [4, 3, 6].entries()) {
    const general = visible("dlc" + (i + 1)).filter(e=>!e.scenario);
    assert.equal(general.length, count);
    assert.ok(general.every(e => e.dlc === i + 1 && !e.scenario && !e.route));
  }
  const winners = Object.keys(SCENARIOS).filter(k => k.startsWith("keian-"));
  assert.equal(winners.length, 7);
  const championship=visible("dlc1");
  assert.deepEqual(networkStats(championship),{records:18,pairs:16,characters:12});
  assert.deepEqual(new Set(championship.filter(e=>e.scenario).map(e=>e.scenario)),new Set(winners));
  assert.ok(championship.every(e=>e.dlc===1&&!e.route));
  assert.equal(new Set(championship.map(e=>e.id)).size,18);
  for (const winner of winners) {
    const edges = visible("dlc1", winner);
    assert.ok(SCENARIOS[winner].outcome && edges.length);
    assert.ok(edges.every(e => e.scenario === winner && e.dlc === 1));
  }
  assert.deepEqual(visible("dlc2", winners[0]), []);
  for (const [scenario, dlc, err] of [["bogus", 1, /unknown scenario/], [winners[0], 2, /conflicting scenario/]]) {
    assert.match(validateAtlas({...graph, relationships: [...RELATIONSHIPS, {...RELATIONSHIPS[0], id:"new", scenario, dlc}]}).join(" "), err);
  }
});


test("overview: scoped endpoints, deterministic positions and distinct-neighbour sizing", () => {
  const scopes=[["all"],[""],...Object.keys(ROUTES).map(k=>[k]),["boss"],["base-events"],["base-events","servant-control"],["dlc1"],["dlc2"],["dlc3"],...Object.keys(SCENARIOS).filter(k=>k.startsWith("keian-")).map(k=>["dlc1",k])];
  for(const args of scopes){
    const edges=inScope(RELATIONSHIPS,...args), active=new Set(edges.flatMap(e=>[e.a,e.b]));
    for(const aspect of [.65,1.85]){
      const map=overviewLayout(CHARACTERS,edges,{aspect});
      assert.deepEqual(new Set(map.position.keys()),active);
      assert.deepEqual(overviewLayout(CHARACTERS,edges,{aspect}).position,map.position);
      for(const [id,p] of map.position){
        const others=new Set(edges.filter(e=>[e.a,e.b].includes(id)).map(e=>e.a===id?e.b:e.a));
        assert.equal(map.degree.get(id),others.size);
        assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y));
        for(const [j,q] of map.position) if(id!==j) assert.ok(Math.hypot(p.x-q.x,p.y-q.y)>map.radii.get(id)+map.radii.get(j),"Portrait separation "+id+" "+j);
      }
    }
  }
  const edges=inScope(RELATIONSHIPS), map=overviewLayout(CHARACTERS,edges);
  assert.ok(map.radii.get("iori")>map.radii.get("sword-saint"));
  assert.deepEqual(overviewLayout(CHARACTERS,[...edges,{...edges[0],id:"duplicate-research-record"}]).radii,map.radii);
});

test("comprehensive view includes each original record and pair once; context labels remain specific",()=>{
  const all=inScope(RELATIONSHIPS,"all");
  assert.deepEqual(all,RELATIONSHIPS);
  assert.deepEqual(networkStats(all),{records:116,pairs:99,characters:39});
  for(const e of all) assert.ok(recordContext(e),e.id);
  assert.equal(recordContext(all.find(e=>e.id==="iori-chiemon-darkness")),"Entreat the Darkness");
  assert.match(recordContext(all.find(e=>e.id==="keian-lancer-final")),/Keian Command Championship.*Lancer faction/);
  const map=overviewLayout(CHARACTERS,all,{aspect:1.65});
  const shared=overviewLayout(CHARACTERS,inScope(RELATIONSHIPS,""),{aspect:1.65,anchor:map});
  for(const [id,p] of shared.position)assert.deepEqual(p,map.position.get(id));
  assert.equal(overviewLayout(CHARACTERS,[]).position.size,0);
  const bends=chooseBends(all,map.position,map.radii);
  const parallels=all.filter(e=>[e.a,e.b].sort().join("|")==="chiemon|iori");
  assert.equal(new Set(parallels.map(e=>bends.get(e.id))).size,parallels.length);
});

test("all parallel record paths occupy separate physical curves, independent of direction", () => {
  const scopes = [["all"], [""], ...Object.keys(ROUTES).map(k=>[k]), ["boss"], ["base-events"], ["base-events","servant-control"], ["dlc1"], ["dlc2"], ["dlc3"], ...Object.keys(SCENARIOS).filter(k=>k.startsWith("keian-")).map(k=>["dlc1",k])];
  for (const aspect of [.65,1.65]) {
    const anchor=overviewLayout(CHARACTERS,RELATIONSHIPS,{aspect});
    for(const scope of scopes){
      const records=inScope(RELATIONSHIPS,...scope);
      const map=overviewLayout(CHARACTERS,records,{aspect,anchor});
      const bends=chooseBends(records,map.position,map.radii);
      const pairs=new Map();
      for(const e of records){
        const key=[e.a,e.b].sort().join("|");
        const control=bow(map.position.get(e.a),map.position.get(e.b),bends.get(e.id)).c;
        const seen=pairs.get(key)??[];
        assert.ok(seen.every(p=>Math.hypot(p.x-control.x,p.y-control.y)>1),e.id+" overlaps a parallel record at "+aspect+" "+scope);
        seen.push(control);pairs.set(key,seen);
      }
    }
  }
});


test("spoiler-safe projection preserves Shared Story topology while concealing names and protected evidence",async()=>{
  const {createSpoilerSafeCatalogue,projectLayout,projectBends}=await import("../../../website/atlas/atlas-spoilers.js");
  const safe=createSpoilerSafeCatalogue(),shared=inScope(RELATIONSHIPS,"");
  assert.equal(safe.CHARACTERS.length,CHARACTERS.length);
  assert.equal(new Set(safe.CHARACTERS.map(c=>c.id)).size,CHARACTERS.length);
  assert.equal(safe.RELATIONSHIPS.length,shared.length);
  assert.equal(safe.RELATIONSHIPS.filter(e=>e.type==="contract").length,7);
  assert.equal(safe.RELATIONSHIPS.filter(e=>e.protected).length,47);
  const classes=safe.CHARACTERS.filter(c=>c.kind==="servant"||c.kind==="rogue");
  const revealedNames=["Miyamoto Musashi","Arjuna","Cú Chulainn","Tamamo Aria","Circe","Li Shuwen"];
  assert.ok(classes.every(c=>revealedNames.includes(c.name)||/^(Rogue )?(Saber|Archer|Lancer|Rider|Caster|Assassin|Berserker)$/.test(c.name)));
  for(const name of revealedNames)assert.ok(classes.some(c=>c.name===name));
  assert.equal(safe.CHARACTERS.find(c=>c.id==="yasuhiro").name,"Tsuchimikado Yasuhiro");
  assert.ok(safe.CHARACTERS.find(c=>c.id===safe.geometry.characterIds.get("sukenoshin")).masked);
  assert.equal(safe.geometry.portraitIds.size,23);
  assert.ok(!safe.geometry.portraitIds.has("ototachibana")&&!safe.geometry.portraitIds.has("ushi-gozen"));
  assert.ok(safe.CHARACTERS.filter(c=>c.masked).every(c=>c.initials==="?"&&/^hidden-character-/.test(c.id)&&c.aliases.length===0));
  assert.ok(safe.RELATIONSHIPS.every(e=>!e.route&&!e.dlc&&!e.scenario&&!e.where&&!e.makeshift&&!e.directed));
  assert.ok(safe.RELATIONSHIPS.filter(e=>e.protected).every(e=>e.type==="interaction"&&e.label==="Hidden relationship"&&e.sources[0]==="withheld"));
  assert.equal(Object.keys(safe.ROUTES).length,0);
  assert.equal(safe.SOURCES.introductory.url,undefined);
  assert.equal(safe.SOURCES.withheld.url,undefined);
  assert.doesNotMatch(JSON.stringify(safe),/Ototachibana|ototachibana|Yamato Takeru|takeru|Ushi Gozen|Raikou|Gilgamesh|Zhou Yu|Jeanne d.Arc|Possession|Spouses in life/i);
  for(const original of shared){
    const record=safe.RELATIONSHIPS.find(e=>e.id===safe.geometry.recordIds.get(original.id));
    assert.equal(record.a,safe.geometry.characterIds.get(original.a));
    assert.equal(record.b,safe.geometry.characterIds.get(original.b));
  }
  for(const aspect of [.65,1.65]){
    const anchor=overviewLayout(CHARACTERS,RELATIONSHIPS,{aspect});
    const raw=overviewLayout(CHARACTERS,shared,{aspect,anchor});
    const layout=projectLayout(raw,safe.geometry);
    assert.equal(layout.position.size,raw.position.size);
    for(const [id,point] of raw.position){
      const projected=safe.geometry.characterIds.get(id);
      assert.deepEqual(layout.position.get(projected),point);
      assert.equal(layout.radii.get(projected),raw.radii.get(id));
      assert.equal(layout.degree.get(projected),raw.degree.get(id));
    }
    const rawBends=chooseBends(shared,raw.position,raw.radii),mapped=projectBends(rawBends,safe.geometry);
    assert.deepEqual([...rawBends].map(([id,value])=>[safe.geometry.recordIds.get(id),value]),[...mapped]);
  }
});
test("class placement anchors are exactly the documented contract pairs; nearby cast are only placement affinities",()=>{
  const shared=inScope(RELATIONSHIPS), {anchors,placement}=factionLayoutGroups(CHARACTERS,RELATIONSHIPS);
  assert.deepEqual(anchors,dyads(shared));
  assert.equal(anchors.length,7);
  const byId=new Map(CHARACTERS.map(c=>[c.id,c])), owners=new Map();
  anchors.forEach(({a,b,edge},i)=>{
    assert.equal(byId.get(a).kind,"master");assert.equal(byId.get(b).kind,"servant");
    assert.equal(placement.get(a),i);assert.equal(placement.get(b),i);
    assert.equal(Boolean(edge.makeshift),a==="takao");
    owners.set(a,i);owners.set(b,i);
  });
  for(const c of CHARACTERS){
    if(owners.has(c.id))continue;
    const distinct=new Set(shared.filter(e=>e.a===c.id||e.b===c.id).map(e=>e.a===c.id?e.b:e.a));
    const counts=anchors.map(()=>0);
    for(const n of distinct)if(owners.has(n))counts[owners.get(n)]++;
    const max=Math.max(...counts);
    assert.equal(placement.get(c.id),max>0&&counts.filter(v=>v===max).length===1?counts.indexOf(max):undefined);
  }
  assert.deepEqual(factionLayoutGroups(CHARACTERS,[...RELATIONSHIPS,{...shared[0],id:"duplicate"}]).placement,placement);
  assert.equal(factionLayoutGroups(CHARACTERS,inScope(RELATIONSHIPS,"dlc1")).anchors.length,0);
});

test("class layout preserves dense route coordinates and improves shared-pair crossing and placement separation proxies",()=>{
  const shared=inScope(RELATIONSHIPS);
  const pairs=[...new Map(shared.map(e=>[[e.a,e.b].sort().join("|"),e])).values()];
  const {placement}=factionLayoutGroups(CHARACTERS,RELATIONSHIPS);
  for(const aspect of [.65,1.65]){
    const anchor=overviewLayout(CHARACTERS,RELATIONSHIPS,{aspect});
    const map=overviewLayout(CHARACTERS,shared,{aspect,anchor});
    assert.deepEqual(overviewLayout(CHARACTERS,RELATIONSHIPS,{aspect}).position,anchor.position);
    for(const route of Object.keys(ROUTES)){
      const ending=overviewLayout(CHARACTERS,inScope(RELATIONSHIPS,route),{aspect,anchor});
      for(const [id,p] of ending.position)assert.deepEqual(p,anchor.position.get(id));
    }
    const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
    const points=[...map.position];let crossings=0,inside=0,outside=0,ni=0,no=0;
    for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++){
      const {a,b}=pairs[i],{a:c,b:d}=pairs[j];
      if(new Set([a,b,c,d]).size<4)continue;
      const p=map.position.get(a),q=map.position.get(b),r=map.position.get(c),s=map.position.get(d);
      if(cross(p,q,r)*cross(p,q,s)<0&&cross(r,s,p)*cross(r,s,q)<0)crossings++;
    }
    for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
      const [a,p]=points[i],[b,q]=points[j],d=Math.hypot(p.x-q.x,p.y-q.y);
      if(placement.has(a)&&placement.get(a)===placement.get(b)){inside+=d;ni++;}
      else{outside+=d;no++;}
    }
    // Conservative thresholds below the accepted layout: the prior shared map
    // gave 48/51 straight nonincident pair crossings and 1.48/1.44 ratios.
    assert.ok(crossings<=35,"crossing regression: "+crossings);
    assert.ok((outside/no)/(inside/ni)>1.70,"placement separation regression");
  }
});
