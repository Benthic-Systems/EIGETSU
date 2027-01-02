// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { CHARACTERS, CLOSENESS, DEFAULT_FOCUS, GROUPS, RELATION_TYPES, RELATIONSHIPS, ROUTES, SOURCES } from "../../../website/atlas/atlas-data.js";
import { chooseBends, closeness, distances, groupOf, markOf, matchPortraits, obstruction, onRoute, partners, radialLayout, routesOf, validateAtlas } from "../../../website/atlas/atlas-core.js";
import { crop, readPortraits, SHEETS } from "../../../website/atlas/atlas-portraits.js";
import { syntheticArchive } from "./fixtures/atlas-archive.mjs";

const root = new URL("../../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const graph = { characters: CHARACTERS, relationships: RELATIONSHIPS, sources: SOURCES, routes: ROUTES, types: RELATION_TYPES, focus: DEFAULT_FOCUS };
const between = (a, b) => RELATIONSHIPS.filter(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));

test("the atlas data is sound", () => {
  assert.deepEqual(validateAtlas(graph), []);
});

test("the integrity check catches broken data", () => {
  const edge = RELATIONSHIPS[0];
  const broken = change => validateAtlas({ ...graph, ...change }).join("\n");
  assert.match(broken({ characters: [...CHARACTERS, CHARACTERS[0]] }), /duplicate character iori/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, edge] }), /duplicate relationship/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", b: "nobody" }] }), /unknown character nobody/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", sources: [] }] }), /lacks a known source/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", route: "made-up" }] }), /unknown route/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", close: 4 }] }), /unknown closeness 4/);
  assert.match(broken({ relationships: [...RELATIONSHIPS, { ...edge, id: "x", sources: ["game-text"] }] }), /needs a scene/);
  assert.match(broken({ characters: [...CHARACTERS, { ...CHARACTERS[0], id: "loner" }] }), /loner is not connected/);
});

test("the seven original pairs are the only unscoped contracts", () => {
  const pairs = RELATIONSHIPS.filter(e => e.type === "contract" && !e.route && !e.dlc).map(e => `${e.a}:${e.b}`);
  assert.equal(partners(RELATIONSHIPS).size, 14);
  assert.deepEqual(pairs.sort(), ["chiemon:jeanne", "dorothea:saburou", "iori:takeru", "takao:musashi-berserker",
    "yasuhiro:are", "yui:ushi-gozen", "zheng:zhou-yu"]);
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
  assert.deepEqual(between("takeru", "kaya"), []);
});

// Iori's circle is pinned, so a new direct link is a deliberate, sourced change.
test("only supported characters link directly to Iori", () => {
  const distance = distances(CHARACTERS, RELATIONSHIPS, "iori");
  const outer = CHARACTERS.filter(c => distance.get(c.id) > 1).map(c => c.id).sort();
  assert.deepEqual(outer, ["are", "cai-yulian", "giovanni", "jeanne", "saburou", "samson", "souiken",
    "takao", "takatoshi", "ushi-gozen", "yamabuki", "yasuhiro", "zhao-yun", "zhou-yu"]);
});

test("rogue Servants and every episode are represented", () => {
  assert.equal(CHARACTERS.filter(c => c.kind === "rogue").length, 8);
  for (const dlc of [1, 2, 3]) assert.ok(RELATIONSHIPS.some(e => e.dlc === dlc), `DLC ${dlc}`);
  for (const route of Object.keys(ROUTES)) assert.ok(RELATIONSHIPS.some(e => routesOf(e).includes(route)), route);
});

const inside = (p, shape) => shape.reduce((odd, a, i) => {
  const b = shape[(i + 1) % shape.length];
  return (a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
}, false);

for (const [shape, stretch] of [["wide", { stretchX: 1.75, stretchY: 1 }], ["tall", { stretchX: 1, stretchY: 1.65 }]]) {
  test(`every centre gives a readable ${shape} layout`, { concurrency: true }, () => {
    for (const c of CHARACTERS) {
      const shared = onRoute(RELATIONSHIPS, null);
      const { position, level, band, sectors } = radialLayout(CHARACTERS, shared, c.id, { ...stretch, web: RELATIONSHIPS });
      assert.equal(position.size, CHARACTERS.length);
      assert.deepEqual(position.get(c.id), { x: 0, y: 0 });
      const distance = distances(CHARACTERS, shared, c.id);
      const points = [...position];
      for (const [id] of points) assert.equal(level.get(id), distance.get(id));
      // The closest band is always nearest. Outer rings are ellipses, which can
      // overlap in plain distance, so those move outward on average.
      const away = key => points.filter(([id]) => id !== c.id && (band.get(id) ?? 4) === key).map(([, p]) => Math.hypot(p.x, p.y));
      const mean = list => list.reduce((sum, n) => sum + n, 0) / list.length;
      const present = [1, 2, 3].map(away).filter(list => list.length);
      assert.ok(Math.max(...present[0]) < Math.min(Infinity, ...present.slice(1).flat(), ...away(4)), `${c.id}: the closest band is nearest`);
      for (let i = 1; i < present.length; i++) assert.ok(mean(present[i - 1]) < mean(present[i]), `${c.id}: bands move outward`);
      for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
        const gap = Math.hypot(points[i][1].x - points[j][1].x, points[i][1].y - points[j][1].y);
        assert.ok(gap > 110, `${c.id}: ${points[i][0]} and ${points[j][0]} are ${gap.toFixed(0)}px apart`);
      }
      // Beyond the closest ring, everyone stands in their own group's sector,
      // and a Master and Servant are never far apart.
      const nearest = Math.min(...band.values());
      for (const [id, p] of points) if (id !== c.id && band.get(id) !== nearest) {
        assert.ok(inside(p, sectors.find(s => s.group === groupOf(CHARACTERS.find(x => x.id === id))).outline), `${c.id}: ${id} is in its sector`);
      }
      for (const [a, b] of partners(RELATIONSHIPS)) {
        const p = position.get(a), q = position.get(b);
        assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 400, `${c.id}: ${a} and ${b} stand together`);
      }
      // A line through another portrait would suggest a link that is not there.
      const bends = chooseBends(shared, position);
      for (const e of shared.filter(e => e.a === c.id || e.b === c.id)) {
        const depth = obstruction(e, bends.get(e.id), position, 40);
        assert.ok(depth <= 12, `${c.id}: ${e.id} runs ${depth.toFixed(0)}px into another portrait`);
      }
    }
  });
}

test("closeness is a broad editorial band", () => {
  assert.deepEqual(Object.keys(CLOSENESS).sort(), Object.keys(RELATION_TYPES).sort());
  assert.equal(closeness({ type: "contract" }), 1);
  assert.equal(closeness({ type: "contract", route: "any" }), 2);
  assert.equal(closeness({ type: "alliance", dlc: 1 }), 3);
  assert.equal(closeness({ type: "alliance", close: 1 }), 1);
  const { band } = radialLayout(CHARACTERS, RELATIONSHIPS, "iori");
  const inBand = key => [...band].filter(([, b]) => b === key).map(([id]) => id).sort();
  assert.deepEqual(inBand(1), ["crimson-codex", "kaya", "musashi-teacher", "takeru"]);
  assert.deepEqual(inBand(2), ["chiemon", "dorothea", "kojirou", "musashi-berserker", "ototachibana", "sukenoshin", "sword-saint", "yui", "zheng"]);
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
  const places = route => JSON.stringify([...radialLayout(CHARACTERS, onRoute(RELATIONSHIPS, route), "iori", { stretchX: 1.75, web: RELATIONSHIPS }).position]);
  for (const route of Object.keys(ROUTES)) assert.equal(places(route), places(null), route);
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

test("the layout is deterministic", () => {
  const once = () => JSON.stringify([...radialLayout(CHARACTERS, RELATIONSHIPS, "iori").position]);
  assert.equal(once(), once());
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
  assert.match(html, /<main id="main" tabindex="-1">/);
  assert.equal((html.match(/class="eigetsu-theme-control"/g) ?? []).length, 1);
  assert.ok((await read("website/sitemap.xml")).includes("/EIGETSU/atlas/"));
  for (const other of ["index", "404", "about/index", "archive/index", "viewer/index", "dialogue/index", "research/index", "research/tools/index", "research/tools/translation/index", "research/tools/dialogue-workbench/index"]) {
    assert.match(await read(`website/${other}.html`), /atlas\/"><span class="eigetsu-nav-link-label">Character Atlas<\/span>/, other);
  }
  assert.match(html, /default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:;/);
  assert.doesNotMatch(html, /<(?:script|link|img)[^>]+(?:src|href)="https?:(?!\/\/benthic-systems\.github\.io\/EIGETSU\/atlas\/")/);
  const css = await read("website/atlas/atlas.css");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i);
  const files = await readdir(new URL("website/atlas/", root));
  assert.deepEqual(files.filter(name => !/\.(?:js|css|html|md)$/.test(name)), [], "no images ship with the page");
});
