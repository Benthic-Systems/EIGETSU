// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { CHARACTERS, CLOSENESS, DEFAULT_FOCUS, GROUPS, RELATION_TYPES, RELATIONSHIPS, ROUTES, SOURCES } from "../../../website/atlas/atlas-data.js";
import { bow, chooseBends, closeness, constellationLayout, distances, dyads, groupOf, LOW_DEGREE, markOf, matchPortraits, obstruction, onRoute, partners, pointAt, routesOf, scopeText, trimCurve, validateAtlas } from "../../../website/atlas/atlas-core.js";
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
  assert.deepEqual(outer, ["are", "cai-yulian", "giovanni", "jeanne", "samson", "souiken",
    "takao", "takatoshi", "ushi-gozen", "yamabuki", "yasuhiro", "zhao-yun", "zhou-yu"]);
});

test("rogue Servants and every episode are represented", () => {
  assert.equal(CHARACTERS.filter(c => c.kind === "rogue").length, 8);
  for (const dlc of [1, 2, 3]) assert.ok(RELATIONSHIPS.some(e => e.dlc === dlc), `DLC ${dlc}`);
  for (const route of Object.keys(ROUTES)) assert.ok(RELATIONSHIPS.some(e => routesOf(e).includes(route)), route);
  assert.ok(RELATIONSHIPS.some(e => e.directed), "directed links exist");
  assert.equal(RELATIONSHIPS.filter(e => e.route && e.dlc).length, 0, "routes and DLC never mix on one line");
});

// A portrait disc and the name strip beneath it occupy space around the node point.
const SIZE = { 0: { radius: 48, half: 80, height: 26 }, 1: { radius: 30, half: 70, height: 22 }, 2: { radius: 24, half: 56, height: 18 } };
const strip = (point, size) => ({
  x: point.x, hw: size.half, top: point.y + size.radius, bottom: point.y + size.radius + size.height,
});
const discGap = (p, q, a, b) => Math.hypot(p.x - q.x, p.y - q.y) - a.radius - b.radius;
const discStrip = (centre, radius, stripBox) => {
  const nx = Math.max(stripBox.x - stripBox.hw, Math.min(centre.x, stripBox.x + stripBox.hw));
  const ny = Math.max(stripBox.top, Math.min(centre.y, stripBox.bottom));
  return Math.hypot(centre.x - nx, centre.y - ny) - radius;
};

for (const [shape, aspect] of [["wide", 1.8], ["desktop", 1.5], ["square", 1.2]]) {
  test(`every centre gives a readable ${shape} focus constellation`, { concurrency: true }, () => {
    for (const c of CHARACTERS) {
      const shared = onRoute(RELATIONSHIPS, null);
      const layout = constellationLayout(CHARACTERS, shared, c.id, { aspect });
      const neighbours = new Set(direct(c.id).flatMap(e => [e.a === c.id ? e.b : e.a]));
      assert.equal(layout.position.size, neighbours.size + 1 + layout.context.length, c.id);
      assert.deepEqual(layout.position.get(c.id), { x: 0, y: 0 });
      assert.equal(layout.level.get(c.id), 0);
      for (const [id, level] of layout.level) {
        if (level === 1) assert.ok(direct(c.id).some(e => e.a === id || e.b === id), `${c.id}: ${id} is not a direct link`);
        if (level === 2) assert.ok(layout.context.includes(id), `${c.id}: ${id} is context`);
      }
      const items = [...layout.position].map(([id, point]) => ({ id, point, size: SIZE[layout.level.get(id)] }));
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        assert.ok(discGap(a.point, b.point, a.size, b.size) >= 44, `${c.id}: ${a.id} and ${b.id} discs crowd`);
        assert.ok(discStrip(a.point, a.size.radius, strip(b.point, b.size)) >= 20, `${c.id}: ${a.id} covers ${b.id}'s name`);
        assert.ok(discStrip(b.point, b.size.radius, strip(a.point, a.size)) >= 20, `${c.id}: ${b.id} covers ${a.id}'s name`);
        const sa = strip(a.point, a.size), sb = strip(b.point, b.size);
        const ox = Math.min(sa.x + sa.hw, sb.x + sb.hw) - Math.max(sa.x - sa.hw, sb.x - sb.hw);
        const oy = Math.min(sa.bottom, sb.bottom) - Math.max(sa.top, sb.top);
        assert.ok(ox <= -8 || oy <= -8, `${c.id}: ${a.id} and ${b.id} name strips crowd`);
      }
      const bends = chooseBends(shared.filter(e => e.a === c.id || e.b === c.id), layout.position);
      for (const e of shared.filter(e => e.a === c.id || e.b === c.id)) {
        const depth = obstruction(e, bends.get(e.id), layout.position, 34);
        assert.ok(depth <= 12, `${c.id}: ${e.id} runs ${depth.toFixed(0)}px into another portrait`);
      }
    }
  });
}

test("closeness bands put Iori's four closest ties on the inner ring", () => {
  assert.deepEqual(Object.keys(CLOSENESS).sort(), Object.keys(RELATION_TYPES).sort());
  assert.equal(closeness({ type: "contract" }), 1);
  assert.equal(closeness({ type: "contract", route: "any" }), 2);
  assert.equal(closeness({ type: "alliance", dlc: 1 }), 3);
  assert.equal(closeness({ type: "alliance", close: 1 }), 1);
  const layout = constellationLayout(CHARACTERS, RELATIONSHIPS, "iori");
  const band = id => [...layout.band].filter(([, b]) => b === id).map(([key]) => key).sort();
  assert.deepEqual(band(1), ["crimson-codex", "kaya", "musashi-teacher", "takeru"]);
  assert.deepEqual(band(2), ["chiemon", "dorothea", "kojirou", "musashi-berserker", "ototachibana", "sukenoshin", "sword-saint", "yui", "zheng"]);
  assert.deepEqual(layout.rings.map(r => r.band), [1, 2, 3]);
  const mean = ids => ids.map(id => Math.hypot(layout.position.get(id).x, layout.position.get(id).y))
    .reduce((sum, n) => sum + n, 0) / ids.length;
  assert.ok(mean(band(1)) < mean(band(2)));
  assert.ok(mean(band(2)) < mean(band(3)));
});

test("low-degree centres gain muted one-hop context", () => {
  for (const id of ["zheng", "arjuna", "samson"]) {
    const layout = constellationLayout(CHARACTERS, onRoute(RELATIONSHIPS, null), id);
    const count = direct(id).length;
    assert.ok(count <= LOW_DEGREE, `${id} is low degree`);
    assert.equal([...layout.level].filter(([, level]) => level === 1).length, count);
    assert.ok(layout.context.length > 0, `${id} gains context`);
    assert.ok(layout.contextRadius > Math.max(...layout.rings.map(r => r.radius)));
    for (const other of layout.context) {
      assert.equal(layout.level.get(other), 2);
      assert.ok(!layout.band.has(other), "context is not assigned a closeness band");
    }
  }
  const rich = constellationLayout(CHARACTERS, onRoute(RELATIONSHIPS, null), "iori");
  assert.equal(rich.context.length, 0, "a well-connected centre has no context ring");
});

test("each ending adds only its own relationships to the shared ones", () => {
  const ids = route => onRoute(RELATIONSHIPS, route).map(e => e.id);
  const shared = ids(null);
  const extra = route => ids(route).filter(id => !shared.includes(id)).sort();
  assert.ok(onRoute(RELATIONSHIPS, null).every(e => !e.route));
  assert.ok(onRoute(RELATIONSHIPS, null).some(e => e.dlc), "DLC links do not depend on the ending");
  assert.deepEqual(extra("light"), ["chiemon-yui-light", "dorothea-saburou-light", "iori-yui-light", "iori-zheng-light", "zheng-are", "zheng-dorothea"]);
  assert.deepEqual(extra("flames"), ["chiemon-jeanne-flames", "dorothea-saburou-flames", "iori-chiemon-flames", "jeanne-yasuhiro", "kaya-jeanne-flames"]);
  assert.deepEqual(extra("darkness"), ["chiemon-are-darkness", "iori-chiemon-darkness", "iori-takeru-darkness", "iori-yui-darkness", "zheng-are"]);
  for (const route of Object.keys(ROUTES)) for (const id of shared) assert.ok(ids(route).includes(id), `${route} keeps ${id}`);
  const yui = route => onRoute(between("iori", "yui"), route).map(e => e.label);
  assert.deepEqual(yui("light"), ["Rival who admires him", "Fights beside him"]);
  assert.deepEqual(yui("flames"), ["Rival who admires him"]);
  assert.deepEqual(yui("darkness"), ["Rival who admires him", "Loses her faith in him"]);
  // Iori's graph does not move when the ending changes.
  const places = route => JSON.stringify([...constellationLayout(CHARACTERS, onRoute(RELATIONSHIPS, route), "iori").position]);
  for (const route of Object.keys(ROUTES)) assert.equal(places(route), places(null), route);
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
  const once = () => JSON.stringify([...constellationLayout(CHARACTERS, RELATIONSHIPS, "iori").position]);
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

test("wide spacing and label clearance hold for every centre on every ending", () => {
  for (const aspect of [0.95, 1.2, 1.5, 1.8]) {
    for (const route of [null, ...Object.keys(ROUTES)]) {
      const rels = onRoute(RELATIONSHIPS, route);
      for (const c of CHARACTERS) {
        const layout = constellationLayout(CHARACTERS, rels, c.id, { aspect });
        const items = [...layout.position].map(([id, point]) => ({ id, point, size: SIZE[layout.level.get(id)] }));
        for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
          const a = items[i], b = items[j];
          assert.ok(discGap(a.point, b.point, a.size, b.size) >= 44, `${route ?? "shared"}/${c.id}/${aspect}: ${a.id},${b.id} discs crowd`);
          assert.ok(discStrip(a.point, a.size.radius, strip(b.point, b.size)) >= 20, `${c.id}: ${a.id} covers ${b.id}'s name`);
          assert.ok(discStrip(b.point, b.size.radius, strip(a.point, a.size)) >= 20, `${c.id}: ${b.id} covers ${a.id}'s name`);
          const sa = strip(a.point, a.size), sb = strip(b.point, b.size);
          const ox = Math.min(sa.x + sa.hw, sb.x + sb.hw) - Math.max(sa.x - sa.hw, sb.x - sb.hw);
          const oy = Math.min(sa.bottom, sb.bottom) - Math.max(sa.top, sb.top);
          assert.ok(ox <= -8 || oy <= -8, `${c.id}: ${a.id},${b.id} name strips crowd`);
        }
        const bends = chooseBends(rels.filter(e => e.a === c.id || e.b === c.id), layout.position);
        for (const e of rels.filter(e => e.a === c.id || e.b === c.id)) {
          assert.ok(obstruction(e, bends.get(e.id), layout.position, 34) <= 12, `${c.id}: ${e.id} crosses a portrait`);
        }
      }
    }
  }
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
  assert.match(html, /<div id="workspace" class="atlas-workspace">/);
  assert.match(html, /<aside id="cast"/);
  assert.match(html, /<div id="relation" class="atlas-relation" role="group"/);
  assert.match(html, /Arrowheads point from the one who acts to the one acted on\./);
  const template = await read("tools/website/templates/atlas-main.html");
  assert.ok(html.includes(template.trim()), "generated Atlas page includes the current template");
  for (const id of ["fit", "cast-toggle", "cast-reopen", "fullscreen", "exit-fullscreen", "cast-search", "cast-focus-name", "stage-status"]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /makeshift Takao–Musashi contract, also written out as/);
  const css = await read("website/atlas/atlas.css");
  assert.match(css, /grid-template-columns: minmax\(0, 3fr\) minmax\(15rem, 1fr\)/, "75/25 workspace split");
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
  assert.deepEqual(between("takao", "iori"), []);
});
