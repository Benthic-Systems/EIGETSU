// SPDX-License-Identifier: GPL-3.0-only
// Drives the built page over HTTP. Portrait images are generated here.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { RELATIONSHIPS, ROUTES } from "../../../website/atlas/atlas-data.js";
import { onRoute } from "../../../website/atlas/atlas-core.js";
import { syntheticArchive } from "./fixtures/atlas-archive.mjs";

const site = fileURLToPath(new URL("../../../website/", import.meta.url));
const shots = process.env.ATLAS_SHOTS ?? join(process.env.TEMP ?? tmpdir(), "opencode");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".json": "application/json" };
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://local").pathname);
  const file = resolve(site, "." + path + (path.endsWith("/") ? "index.html" : ""));
  try {
    if (!file.startsWith(resolve(site) + sep)) throw new Error("outside");
    const body = await readFile(file);
    response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
test.after(async () => { await browser.close(); server.close(); });

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...options });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", error => problems.push(error.message));
  page.on("console", message => { if (message.type() === "error") problems.push(message.text()); });
  page.on("request", request => { if (!request.url().startsWith(base) && !request.url().startsWith("blob:")) problems.push("external " + request.url()); });
  await page.goto(base + "/atlas/");
  await page.locator(".node.is-focus").waitFor();
  return { context, page, problems };
}
const centre = page => page.locator(".node.is-focus").getAttribute("data-id");
const transform = page => page.locator("#world").evaluate(e => e.style.transform);
const scale = async page => Number((await transform(page)).match(/scale\(([\d.]+)\)/)[1]);
const node = (page, id) => page.locator(`#nodes .node[data-id="${id}"]`);
const cast = (page, id) => page.locator(`#cast-bank .cast-node[data-id="${id}"]`);
const drawn = page => page.evaluate(() => [...document.querySelectorAll("#edges .edge:not([hidden])")]
  .map(e => e.dataset.id).sort());
const linksOf = (id, route) => onRoute(RELATIONSHIPS, route).filter(e => e.a === id || e.b === id).map(e => e.id).sort();

test("desktop: Iori first, cast bank, refocus, reset, pan, zoom and keyboard", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open();
  assert.equal(await centre(page), "iori");
  const home = await transform(page);
  assert.equal(await page.locator("#nodes .node").count(), 25, "Iori and his direct neighbours");
  assert.equal(await page.locator(".cast-node").count(), 39, "every character is in the cast bank");
  assert.equal(await cast(page, "iori").getAttribute("aria-current"), "true");
  assert.equal(await page.locator("#cast-count").textContent(), "39");
  assert.deepEqual(await page.locator(".cast-group").evaluateAll(els => els.map(e => e.dataset.group)),
    ["pair", "rogue", "story", "dlc", "past"]);
  assert.equal(await page.locator(".cast-dyad").count(), 7);
  assert.equal(await page.locator('.cast-dyad[data-makeshift="true"]').getAttribute("data-dyad"), "takao|musashi-berserker");
  assert.match(await node(page, "kaya").getAttribute("aria-label"), /Adoptive siblings, with Miyamoto Iori/);
  assert.equal(await page.locator("#nodes .node.is-context").count(), 0);

  await cast(page, "yui").click();
  assert.equal(await centre(page), "yui");
  assert.match(await page.locator("#announce").textContent(), /Yui Shousetsu is now the centre/);
  assert.deepEqual(await drawn(page), linksOf("yui", null));
  await page.locator("#reset").click();
  assert.equal(await centre(page), "iori");
  assert.equal(await transform(page), home);

  // Dragging from a character pans and does not select it.
  const from = await node(page, "kaya").locator(".node-face").boundingBox();
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x - 60, from.y - 40, { steps: 5 });
  await page.mouse.up();
  assert.equal(await centre(page), "iori");
  assert.notEqual(await transform(page), home);
  await node(page, "kaya").click();
  assert.equal(await centre(page), "kaya", "a click still works after a drag");
  await page.locator("#reset").click();

  const before = await scale(page);
  await page.locator("#zoom-in").click();
  assert.ok(await scale(page) > before);
  await page.mouse.move(500, 500);
  await page.mouse.wheel(0, 400);
  await page.waitForFunction(s => Number(document.querySelector("#world").style.transform.match(/scale\(([\d.]+)/)[1]) < s, before * 1.2);
  await page.locator("#stage").focus();
  await page.keyboard.press("0");
  assert.equal(await transform(page), home);
  await page.keyboard.press("ArrowRight");
  assert.notEqual(await transform(page), home);

  // Tab order follows the centre, then each ring clockwise, and stays on screen.
  await page.keyboard.press("0");
  await page.locator("#stage").focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.id), "iori");
  const count = await page.locator("#nodes .node").count();
  for (let i = 1; i < count; i++) {
    await page.keyboard.press("Tab");
    const hidden = await page.evaluate(() => {
      const box = document.activeElement.getBoundingClientRect(), area = document.querySelector("#stage").getBoundingClientRect();
      return box.left >= area.left - 2 && box.right <= area.right + 2 && box.top >= area.top - 2 && box.bottom <= area.bottom + 2 ? "" : document.activeElement.dataset.id;
    });
    assert.equal(hidden, "", "every centred-stage character is brought into view");
  }
  const chosen = await page.evaluate(() => document.activeElement.dataset.id);
  await page.keyboard.press("Enter");
  assert.equal(await centre(page), chosen);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.id), chosen, "focus survives the refocus");
  assert.deepEqual(problems, []);
  await context.close();
});

test("animated refocus settles on the chosen character", { timeout: 30000 }, async () => {
  const { context, page } = await open({ reducedMotion: "no-preference" });
  await cast(page, "chiemon").click();
  await page.waitForFunction(() => !document.querySelector("#stage").classList.contains("is-moving"));
  const [face, area] = [await node(page, "chiemon").locator(".node-face").boundingBox(), await page.locator("#stage").boundingBox()];
  assert.ok(Math.abs(face.x + face.width / 2 - (area.x + area.width / 2)) < 2);
  await context.close();
});

test("layout, cast bank and themes hold at common sizes", { timeout: 90000 }, async () => {
  await Promise.all([[390, 844], [768, 1024], [1366, 768], [1440, 900], [1920, 1080]].map(async ([width, height]) => {
    const { context, page, problems } = await open({ viewport: { width, height } });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => document.querySelector(`[data-eigetsu-theme-value="${value}"]`).click(), theme);
      assert.equal(await page.locator("html").getAttribute("data-eigetsu-theme"), theme === "dark" ? "last-light" : "first-light");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px overflow`);
    }
    assert.equal(await cast(page, "iori").count(), 1);
    assert.equal(await page.locator(".cast-node").count(), 39);
    await page.locator("#legend summary").click();
    assert.equal(await page.locator("#legend li").count(), 18);
    const panel = await page.locator("#legend .atlas-panel").boundingBox(), area = await page.locator("#stage").boundingBox();
    assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= width, `${width}px legend`);
    const tools = await page.locator(".atlas-tools").boundingBox();
    assert.ok(tools.x >= 0 && tools.x + tools.width <= width, `${width}px controls`);
    // The centre and its four closest ties are in view and their names are not clipped.
    const anchors = ["takeru", "kaya", "crimson-codex", "musashi-teacher"];
    for (const id of ["iori", ...anchors]) {
      const face = await node(page, id).locator(".node-face").boundingBox();
      const name = await node(page, id).locator(".node-name").boundingBox();
      assert.ok(face.x >= area.x && face.x + face.width <= area.x + area.width && face.y >= area.y && face.y + face.height <= area.y + area.height, `${width}px ${id}`);
      assert.ok(name.x >= area.x && name.x + name.width <= area.x + area.width && name.y >= area.y && name.y + name.height <= area.y + area.height, `${width}px ${id} name`);
    }
    const nearest = await page.evaluate(() => {
      const middle = e => { const b = e.querySelector(".node-face").getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const [x, y] = middle(document.querySelector(".node.is-focus"));
      const away = e => { const [p, q] = middle(e); return Math.hypot(p - x, q - y); };
      return [...document.querySelectorAll("#nodes .node:not(.is-focus)")].sort((a, b) => away(a) - away(b)).slice(0, 4).map(e => e.dataset.id);
    });
    assert.deepEqual(nearest.sort(), [...anchors].sort(), `${width}px closest ties`);
    const middle = await node(page, "iori").locator(".node-face").boundingBox();
    assert.ok(Math.abs(middle.x + middle.width / 2 - (area.x + area.width / 2)) < 2, `${width}px Iori is in the middle`);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#legend").evaluate(e => e.open), false);
    assert.deepEqual(problems, []);
    await context.close();
  }));
});

test("phone: tap, cast grid, drag, pinch, and the shared menu", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await cast(page, "takeru").tap();
  assert.equal(await centre(page), "takeru");
  assert.ok(await page.locator("#nodes .node.is-context").count() > 0, "low-degree view has muted one-hop context");
  await page.locator("#reset").tap();
  assert.equal(await centre(page), "iori");

  const touch = await context.newCDPSession(page);
  const send = (type, points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const before = await transform(page);
  await send("touchStart", [[200, 460]]);
  for (const x of [180, 150, 120]) await send("touchMove", [[x, 460]]);
  await send("touchEnd", []);
  assert.notEqual(await transform(page), before);
  assert.equal(await centre(page), "iori");

  const unpinched = await scale(page);
  await send("touchStart", [[170, 440], [220, 440]]);
  for (const d of [10, 30, 50]) await send("touchMove", [[170 - d, 440], [220 + d, 440]]);
  await send("touchEnd", []);
  assert.ok(await scale(page) > unpinched * 1.3);

  await page.locator("[data-eigetsu-menu-toggle]").tap();
  assert.equal(await page.locator("[data-eigetsu-menu-toggle]").getAttribute("aria-expanded"), "true");
  await page.locator('[data-eigetsu-nav-trigger][aria-controls="eigetsu-nav-explore"]').tap();
  const link = page.locator('#eigetsu-nav-explore a[href="../archive/"]');
  await link.waitFor({ state: "visible" });
  const spot = await link.boundingBox();
  assert.ok(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest("#eigetsu-nav-explore")), [spot.x + 20, spot.y + 10]));
  await link.tap();
  await page.waitForURL(base + "/archive/");
  assert.deepEqual(problems.filter(p => !/^external|ERR_|Failed to load/.test(p)), []);
  await context.close();
});

test("desktop navigation opens above the graph", { timeout: 30000 }, async () => {
  const { context, page } = await open();
  await page.locator('[aria-controls="eigetsu-nav-research"]').hover();
  const last = page.locator("#eigetsu-nav-research a").last();
  await last.waitFor({ state: "visible" });
  const box = await last.boundingBox();
  assert.ok(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest("#eigetsu-nav-research")), [box.x + 10, box.y + 10]));
  await context.close();
});
test("local portraits: one image, a folder, bad files, reload and removal", { timeout: 45000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), "eigetsu-atlas-"));
  const { context, page, problems } = await open();
  try {
    const png = Buffer.from((await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      canvas.getContext("2d").fillRect(8, 8, 48, 48);
      return canvas.toDataURL("image/png");
    })).split(",")[1], "base64");
    await Promise.all(["yui.png", "Miyamoto Musashi.png", "stranger.png"].map(name => writeFile(join(folder, name), png)));
    await writeFile(join(folder, "takao.png"), "not an image");

    assert.equal(await page.locator("#nodes .node-face img").count(), 0);
    assert.equal(await page.locator("#cast-bank .cast-face img").count(), 0);
    assert.equal(await node(page, "iori").locator(".node-face").textContent(), "MI");
    assert.equal(await cast(page, "iori").locator(".cast-face").textContent(), "MI");
    await page.locator("#portraits summary").click();
    await page.locator("#image-input").setInputFiles({ name: "anything.png", mimeType: "image/png", buffer: png });
    await node(page, "iori").locator("img").waitFor();
    assert.equal(await cast(page, "iori").locator(".cast-face img").count(), 1, "the cast bank shows the same portrait");

    await page.locator("#folder-input").setInputFiles(folder);
    await node(page, "yui").locator("img").waitFor();
    await page.waitForFunction(() => /matched/.test(document.querySelector("#portrait-status").textContent));
    const status = await page.locator("#portrait-status").textContent();
    assert.match(status, /1 portrait matched/);
    assert.match(status, /Miyamoto Musashi\.png/);
    assert.match(status, /1 could not be read/);
    assert.equal(await cast(page, "takao").locator(".cast-face").textContent(), "TD");
    assert.equal(await cast(page, "takao").locator(".cast-face").evaluate(e => getComputedStyle(e).borderTopStyle), "dashed");
    assert.equal(await page.locator("#nodes .node-face img").count(), 2);
    assert.equal(await page.locator("#cast-bank .cast-face img").count(), 2);

    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll("#cast-bank .cast-face img").length === 2);
    assert.equal(await page.locator("#nodes .node-face img").count(), 2);
    await page.locator("#portraits summary").click();
    await page.locator("#clear-images").click();
    await page.waitForFunction(() => /removed/.test(document.querySelector("#portrait-status").textContent));
    await page.reload();
    await page.locator(".node.is-focus").waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator("#nodes .node-face img").count(), 0);
    assert.equal(await page.locator("#cast-bank .cast-face img").count(), 0);
    assert.deepEqual(problems, []);
  } finally {
    await rm(folder, { recursive: true, force: true });
    await context.close();
  }
});

test("game portraits: folder input, picked image wins, removal, and the Asset Viewer's folder", { timeout: 45000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), "eigetsu-atlas-"));
  const { archive, sheet } = syntheticArchive();
  const { context, page, problems } = await open();
  try {
    // Only the list of sheets is replaced; the reader and the page are real.
    await context.route("**/atlas/atlas-portraits.js", async route => {
      const source = await readFile(join(site, "atlas/atlas-portraits.js"), "utf8");
      await route.fulfill({ contentType: "text/javascript", body: source.replace("export const SHEETS = [", `export const SHEETS = ${JSON.stringify([sheet])};\nexport const REAL = [`) });
    });
    const status = text => page.waitForFunction(t => document.querySelector("#portrait-status").textContent.includes(t), text);
    const colour = id => cast(page, id).locator("img").evaluate(image => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const draw = canvas.getContext("2d");
      draw.drawImage(image, 0, 0, 1, 1);
      return [...draw.getImageData(0, 0, 1, 1).data].slice(0, 3).join();
    });
    await writeFile(join(folder, "other.txt"), "");
    await page.locator("#portraits summary").click();
    await page.locator("#game-input").setInputFiles(folder);
    await status("No game files were found");
    assert.equal(await page.locator("#nodes .node-face img").count(), 0);

    await mkdir(join(folder, "b6e28c40"));
    await writeFile(join(folder, "b6e28c40", sheet.archive), archive);
    await page.locator("#game-input").setInputFiles(folder);
    await status("2 of 39 portraits loaded");
    await status("No verified portrait exists for");
    assert.equal(await colour("iori"), "200,0,0");
    assert.equal(await colour("takeru"), "0,200,0");
    assert.equal(await cast(page, "yui").locator(".cast-face").textContent(), "YS");
    assert.equal(await cast(page, "yui").locator(".cast-face").evaluate(e => getComputedStyle(e).borderTopStyle), "dashed");

    const blue = Buffer.from((await page.evaluate(() => {
      const canvas = document.createElement("canvas"), draw = canvas.getContext("2d");
      draw.fillStyle = "#0000c8";
      draw.fillRect(0, 0, 300, 300);
      return canvas.toDataURL("image/png");
    })).split(",")[1], "base64");
    await page.locator("#image-input").setInputFiles({ name: "mine.png", mimeType: "image/png", buffer: blue });
    await status("Portrait set for Miyamoto Iori");
    await page.locator("#game-input").setInputFiles(folder);
    await status("2 of 39 portraits loaded");
    const mine = await colour("iori");
    assert.notEqual(mine, "200,0,0", "a picked image is not replaced");
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll("#cast-bank .cast-face img").length === 2);
    assert.equal(await colour("iori"), mine);

    await page.evaluate(async ([name, bytes]) => {
      const game = await (await navigator.storage.getDirectory()).getDirectoryHandle("game", { create: true });
      const file = await (await game.getDirectoryHandle("b6e28c40", { create: true })).getFileHandle(name, { create: true });
      const writer = await file.createWritable();
      await writer.write(new Uint8Array(bytes));
      await writer.close();
      const { createFolderStore, folderSnapshot } = await import("../viewer/folder-store.js");
      const store = createFolderStore();
      await store.save(folderSnapshot("game", []), game, (await store.state()).revision);
    }, [sheet.archive, [...archive]]);
    await page.locator("#portraits summary").click();
    await page.locator("#clear-images").click();
    await status("Portraits removed");
    await page.reload();
    await page.waitForTimeout(500);
    assert.equal(await page.locator("#cast-bank .cast-face img").count(), 0, "removal is remembered");

    await page.evaluate(() => new Promise((done, fail) => {
      const request = indexedDB.deleteDatabase("eigetsu-atlas");
      request.onsuccess = done;
      request.onerror = fail;
      request.onblocked = done;
    }));
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll("#cast-bank .cast-face img").length === 2);
    assert.deepEqual(problems, []);
  } finally {
    await rm(folder, { recursive: true, force: true });
    await context.close();
  }
});

// The middle of the part of a line that is clear of portraits, in page coordinates.
const onLine = (page, id) => page.evaluate(id => {
  const line = document.querySelector(`.edge[data-id="${id}"] path`), matrix = line.getScreenCTM(), length = line.getTotalLength();
  const clear = Array.from({ length: 101 }, (_, i) => line.getPointAtLength(length * i / 100))
    .map(at => [at.x * matrix.a + matrix.e, at.y * matrix.d + matrix.f])
    .filter(at => { const hit = document.elementFromPoint(...at); return hit?.closest("#stage") && !hit.closest(".node"); });
  return clear[clear.length >> 1] ?? null;
}, id);

test("the graph is quiet until a line is pointed at or selected, and the evidence card is accessible", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open();
  const relation = page.locator("#relation");
  const words = () => page.locator("#stage").evaluate(stage => stage.innerText.split("\n").map(t => t.trim()).filter(Boolean).length);
  await page.mouse.move(5, 5);
  assert.ok(await words() <= 26 * 2 + 5, `only names on the focused constellation show, not ${await words()} texts`);
  assert.equal(await relation.isVisible(), false);
  assert.equal(await page.locator("#edges text, #edges title").count(), 0);
  assert.equal(await page.locator(".edge.is-route:not([hidden])").count(), 0, "no ending is mixed into the shared story");
  assert.ok(await page.locator(".edge.is-dlc:not([hidden])").count() > 0, "DLC lines are marked");
  assert.equal(await page.locator("#bands .band").count(), 3);
  assert.equal(await relation.getAttribute("aria-hidden"), null, "no permanent aria-hidden");

  await node(page, "kaya").locator(".node-face").hover();
  assert.equal(await relation.innerText(), "Adoptive siblings");
  await cast(page, "takeru").hover();
  assert.equal(await relation.innerText(), "Master and Servant", "the link that holds everywhere comes first");
  await page.mouse.move(5, 5);
  assert.equal(await relation.isVisible(), false);

  const spot = await onLine(page, "iori-kaya");
  await page.mouse.move(...spot);
  assert.equal(await relation.innerText(), "Adoptive siblings");
  await page.mouse.click(...spot);
  assert.match(await relation.innerText(), /Miyamoto Iori and Ogasawara Kaya[\s\S]*adopted by Musashi[\s\S]*Source: /);
  assert.equal(await page.locator(".edge.is-pinned").count(), 1, "the pinned line is emphasised");
  assert.ok(Number(await page.locator(".edge.is-pinned .edge-halo").evaluate(e => getComputedStyle(e).opacity)) > 0.1);
  assert.equal(await relation.locator(".relation-close").isVisible(), true);
  const source = relation.locator(".relation-sources a").first();
  assert.equal(await source.getAttribute("target"), "_blank");
  assert.equal(await source.getAttribute("rel"), "noopener noreferrer");
  const bubble = await relation.boundingBox();
  for (const id of ["iori", "kaya"]) {
    const face = await node(page, id).locator(".node-face").boundingBox();
    assert.ok(face.x >= bubble.x + bubble.width || face.x + face.width <= bubble.x || face.y >= bubble.y + bubble.height || face.y + face.height <= bubble.y, `${id} stays visible`);
  }
  assert.match(await page.locator("#announce").textContent(), /Adoptive siblings\. .*Source: /);
  await page.mouse.move(5, 5);
  assert.equal(await relation.isVisible(), true, "a selected line keeps its details");
  await page.locator(".relation-close").click();
  assert.equal(await relation.isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), "stage", "closing restores focus");

  await page.mouse.click(...spot);
  assert.equal(await relation.isVisible(), true);
  await page.keyboard.press("Escape");
  assert.equal(await relation.isVisible(), false);

  // Recentring never brings labels back.
  await cast(page, "yui").click();
  await page.mouse.move(5, 5);
  assert.equal(await relation.isVisible(), false);
  await page.locator("#reset").click();

  // Keyboard: focus names the link, I shows its evidence in turn.
  await page.locator("#stage").focus();
  await page.keyboard.press("Tab");
  assert.equal(await relation.isVisible(), false, "the centre has no link to itself");
  await page.keyboard.press("Tab");
  const id = await page.evaluate(() => document.activeElement.dataset.id);
  const named = await relation.locator(".relation-label").innerText();
  assert.ok((await node(page, id).getAttribute("aria-label")).includes(named));
  assert.match(await node(page, id).getAttribute("aria-description"), /Source: /);
  await page.keyboard.press("i");
  assert.match(await relation.innerText(), /Source: /);
  await page.keyboard.press("i");
  assert.equal(await relation.locator(".relation-note").count(), 0, "last link unpins");
  assert.match(await node(page, "takeru").getAttribute("aria-label"), /^Saber: Yamato Takeru, Saber\.|^Yamato Takeru, Saber\./);
  assert.deepEqual(problems, []);
  await context.close();
});

test("touch: tapping a line shows its details inside the stage", { timeout: 30000 }, async () => {
  const { context, page, problems } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const relation = page.locator("#relation");
  const [x, y] = await onLine(page, "iori-kaya");
  await page.touchscreen.tap(x + 3, y + 3);
  assert.match(await relation.innerText(), /Source: /);
  const [box, area] = [await relation.boundingBox(), await page.locator("#stage").boundingBox()];
  assert.ok(box.x >= area.x && box.x + box.width <= area.x + area.width && box.y >= area.y && box.y + box.height <= area.y + area.height);
  for (const id of ["iori", "kaya"]) {
    const face = await node(page, id).locator(".node-face").boundingBox();
    assert.ok(face.y >= box.y + box.height || face.y + face.height <= box.y || face.x >= box.x + box.width || face.x + face.width <= box.x, `${id} stays visible`);
  }
  assert.equal(await centre(page), "iori");
  await cast(page, "takeru").tap();
  assert.equal(await centre(page), "takeru");
  assert.equal(await relation.isVisible(), false);
  assert.deepEqual(problems, []);
  await context.close();
});
test("only focus-incident relationships are drawn, with independent style channels", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open();
  await page.mouse.move(5, 5);
  assert.deepEqual(await drawn(page), linksOf("iori", null));
  assert.equal(await page.locator("#nodes .node").count(), 25, "Iori and his direct neighbours");

  await page.locator("#legend summary").click();
  assert.equal(await page.locator("#legend-list li").count(), 7);
  assert.equal(await page.locator("#legend-channels li").count(), 5);
  assert.equal(await page.locator("#legend-bands li").count(), 3);
  assert.equal(await page.locator("#legend-marks li").count(), 3);
  assert.equal(await page.locator("#edge-defs marker").count(), 7, "each relationship type has an arrowhead");
  assert.equal(await page.locator('.cast-dyad[data-makeshift="true"] .bridge-glyph').textContent(), "\u2248");
  assert.equal(await page.locator('.cast-dyad[data-makeshift="true"] .bridge-glyph').count(), 1);
  assert.ok(await page.locator(".edge.is-dlc:not([hidden]) .is-dlc-mark").count() > 0, "DLC square marks");
  assert.ok(await page.locator(".edge.is-directed:not([hidden]) .edge-line[marker-end]").count() > 0, "arrowheads on directed links");
  // Base stroke pattern belongs to the relationship type, not the scope channel.
  const style = type => page.locator(`.edge[data-type="${type}"]:not([hidden]) .edge-line`).first()
    .evaluate(e => getComputedStyle(e).strokeDasharray);
  assert.match(await style("alliance"), /9px[, ]+5px/);
  assert.equal(await style("contract"), "none");
  assert.equal(await style("bond"), "none");
  await page.keyboard.press("Escape");

  await cast(page, "takao").click();
  assert.equal(await page.locator('.edge[data-id="contract-berserker"]:not([hidden]) .is-makeshift-mark').count(), 1);
  assert.equal(await page.locator("#nodes .node.is-context").count(), 0, "takao has many direct links");
  assert.deepEqual(problems, []);
  await context.close();
});

test("hover and keyboard focus isolate one-hop neighbours in both the stage and the cast bank", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open();
  const linked = () => page.evaluate(() => ({
    stage: [...document.querySelectorAll("#nodes .node.is-linked")].map(e => e.dataset.id).sort(),
    bank: [...document.querySelectorAll("#cast-bank .cast-node.is-linked")].map(e => e.dataset.id).sort(),
    edges: [...document.querySelectorAll("#edges .edge.is-lit")].map(e => e.dataset.id).sort(),
  }));
  await node(page, "kaya").locator(".node-face").hover();
  const shown = await linked();
  assert.equal(await page.locator("#stage").evaluate(e => e.classList.contains("has-hover")), true);
  assert.equal(await page.locator("#cast").evaluate(e => e.classList.contains("has-hover")), true);
  assert.ok(shown.stage.includes("iori") && shown.stage.includes("kaya"));
  assert.ok(shown.bank.includes("iori") && shown.bank.includes("kaya") && shown.bank.includes("yui"));
  assert.ok(!shown.bank.includes("munenori"));
  assert.ok(shown.edges.every(id => linksOf("iori", null).includes(id)));
  assert.ok(shown.edges.length > 0);

  await page.mouse.move(5, 5);
  assert.equal(await page.locator("#stage.has-hover, #cast.has-hover").count(), 0, "leaving restores everything");
  assert.equal((await linked()).stage.length, 0);
  assert.equal((await linked()).bank.length, 0);

  // Cast bank hover previews the same one-hop circle.
  await cast(page, "samson").dispatchEvent("pointerenter", { pointerType: "mouse" });
  const sparse = await linked();
  assert.ok(sparse.bank.includes("samson") && sparse.bank.includes("takao"));
  assert.equal(await centre(page), "iori");
  await cast(page, "samson").dispatchEvent("pointerleave", { pointerType: "mouse" });
  assert.equal((await linked()).bank.length, 0);

  // A low-degree centre gains muted one-hop context without mixing in routes.
  await cast(page, "takeru").click();
  assert.ok(await page.locator("#nodes .node.is-context").count() > 0);
  assert.equal(await page.locator("#nodes .node.is-context .node-face").first()
    .evaluate(e => getComputedStyle(e).opacity < 1), true);
  assert.equal(await page.locator("#nodes .node.is-context .node-face").first()
    .evaluate(e => getComputedStyle(e).color !== getComputedStyle(document.querySelector(".node.is-focus .node-face")).color), true);
  assert.deepEqual(await drawn(page), linksOf("takeru", null));
  await page.locator("#reset").click();
  assert.deepEqual(problems, []);
  await context.close();
});

test("each ending is its own view and keeps the centre and the zoom", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open();
  const choose = name => page.getByRole("radio", { name, exact: true });
  assert.ok(await choose("Shared story").isChecked());
  await page.locator("#zoom-in").click();
  const view = await transform(page);
  for (const centred of ["iori", "yui"]) {
    for (const [route, name] of Object.entries(ROUTES)) {
      await choose(name).check();
      await page.mouse.move(5, 5);
      assert.equal(await centre(page), centred);
      assert.deepEqual(await drawn(page), linksOf(centred, route), `${centred}, ${name}`);
      assert.match(await page.locator("#announce").textContent(), new RegExp(`^${name}`));
      if (centred === "iori") assert.equal(await transform(page), view, "the view stays put");
    }
    await choose("Shared story").check();
    await page.mouse.move(5, 5);
    assert.deepEqual(await drawn(page), linksOf(centred, null));
    if (centred === "iori") { await page.locator("#reset").click(); await cast(page, "yui").click(); }
  }
  // One pair, three endings, and a diamond on links unique to the ending.
  await page.locator("#reset").click();
  for (const [name, text] of [["A Ray of Light", "Fights beside him"], ["Flames of Resentment", ""], ["Entreat the Darkness", "Loses her faith in him"]]) {
    await choose(name).check();
    await node(page, "yui").locator(".node-face").hover();
    assert.deepEqual((await page.locator("#relation .relation-label").allInnerTexts()), ["Rival who admires him", text].filter(Boolean));
    assert.ok(await page.locator('.edge.is-route:not([hidden]) .is-route-mark').count() > 0, name);
    await page.mouse.move(5, 5);
  }
  // The source-supported caveat appears on the Dorothea/Yui relationship.
  await cast(page, "yui").click();
  await page.locator("#stage").focus();
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(() => document.activeElement.dataset.id) === "dorothea") break;
    await page.keyboard.press("Tab");
  }
  await page.keyboard.press("i");
  for (let i = 0; i < 20; i++) {
    if (await page.locator("#relation").getAttribute("data-id") === "dorothea-yui") break;
    await page.keyboard.press("i");
  }
  assert.equal(await page.locator("#relation").getAttribute("data-id"), "dorothea-yui");
  assert.match(await page.locator(".relation-caveat").innerText(), /only if Iori helped her earlier/);
  assert.ok((await page.locator(".relation-sources a").count()) >= 2);

  // Reset keeps the chosen ending, and arrow keys move between endings.
  await page.locator("#reset").click();
  assert.ok(await choose("Entreat the Darkness").isChecked());
  await choose("Entreat the Darkness").focus();
  await page.keyboard.press("ArrowLeft");
  assert.ok(await choose("Flames of Resentment").isChecked());
  assert.deepEqual(problems, []);
  await context.close();
});

test("one person can have two links, and arrows show who acts", { timeout: 30000 }, async () => {
  const { context, page } = await open();
  const relation = page.locator("#relation");
  await node(page, "circe").locator(".node-face").hover();
  assert.deepEqual(await relation.locator(".relation-label").allInnerTexts(), ["Recruitable ally", "Turns him into a pig"]);
  await page.mouse.move(5, 5);
  await page.locator("#stage").focus();
  await page.keyboard.press("Tab");
  while (await page.evaluate(() => document.activeElement.dataset.id) !== "circe") await page.keyboard.press("Tab");
  await page.keyboard.press("i");
  assert.match(await relation.innerText(), /Recruitable ally/);
  await page.keyboard.press("i");
  assert.equal(await relation.locator(".relation-title").innerText(), "Circe \u2192 Miyamoto Iori");
  assert.equal(await relation.locator(".relation-label").innerText(), "Turns him into a pig");
  await page.keyboard.press("i");
  assert.equal(await relation.locator(".relation-note").count(), 0);
  await context.close();
});
// Synthetic portraits are generated in the browser and kept only in that
// test context's IndexedDB; no game art or private image is ever read.
async function syntheticPortraits(page) {
  await page.evaluate(async () => {
    const ids = ["iori", "takeru", "kaya", "crimson-codex", "musashi-teacher", "yui", "zheng", "chiemon", "dorothea", "takao", "musashi-berserker", "circe"];
    const palette = ["#80503A", "#455761", "#3D634A", "#7C3A3A", "#7A5820", "#3F5A70", "#566068", "#62453D", "#6A4E3B", "#35424B", "#8F6245", "#4A545B"];
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open("eigetsu-atlas", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("portraits");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const draw = canvas.getContext("2d");
    for (let i = 0; i < ids.length; i++) {
      const gradient = draw.createLinearGradient(0, 0, 128, 128);
      gradient.addColorStop(0, palette[i]);
      gradient.addColorStop(1, "#DDD2C3");
      draw.fillStyle = gradient;
      draw.fillRect(0, 0, 128, 128);
      draw.fillStyle = "#2E3941";
      draw.font = "700 44px Georgia, serif";
      draw.textAlign = "center";
      draw.textBaseline = "middle";
      draw.fillText(ids[i].slice(0, 2).toUpperCase(), 64, 68);
      const blob = await new Promise(done => canvas.toBlob(done, "image/png"));
      await new Promise((resolve, reject) => {
        const tx = database.transaction("portraits", "readwrite");
        tx.objectStore("portraits").put(blob, ids[i]);
        tx.oncomplete = resolve;
        tx.onerror = reject;
      });
    }
  });
}

test("synthetic-portrait screenshots across desktop, tablet and mobile", { timeout: 90000 }, async () => {
  await mkdir(shots, { recursive: true });
  for (const [name, width, height] of [["desktop-1440", 1440, 900], ["desktop-1366", 1366, 768], ["tablet-768", 768, 1024], ["mobile-390", 390, 844]]) {
    const { context, page, problems } = await open({ viewport: { width, height }, deviceScaleFactor: 1 });
    await syntheticPortraits(page);
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll("#cast-bank .cast-face img").length === 12);
    await page.mouse.move(5, 5);
    await page.screenshot({ path: join(shots, `atlas-${name}.png`), fullPage: width < 900 });
    if (width === 1440) {
      const spot = await onLine(page, "iori-kaya");
      await page.mouse.click(...spot);
      await page.screenshot({ path: join(shots, "atlas-desktop-1440-pinned.png") });
      await page.keyboard.press("Escape");
      await cast(page, "yui").click();
      await page.screenshot({ path: join(shots, "atlas-desktop-1440-yui.png") });
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflow`);
    assert.deepEqual(problems, []);
    await context.close();
  }
});

test("Explore leads to the Atlas from every kind of page", { timeout: 60000 }, async () => {
  await Promise.all([[1440, 900], [390, 844]].map(async ([width, height]) => {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    const page = await context.newPage();
    for (const path of ["/", "/viewer/", "/dialogue/", "/archive/", "/research/", "/research/tools/translation/", "/about/"]) {
      await page.goto(base + path, { waitUntil: "load" });
      if (width < 700) await page.locator("[data-eigetsu-menu-toggle]").click();
      const trigger = page.locator('[aria-controls="eigetsu-nav-explore"]');
      if (width < 700) await trigger.click(); else await trigger.hover();
      await page.locator("#eigetsu-nav-explore").getByRole("link", { name: "Character Atlas", exact: true }).click();
      await page.waitForURL(base + "/atlas/");
    }
    const current = page.locator('#eigetsu-nav-explore a[aria-current="page"]');
    assert.equal(await current.count(), 1);
    assert.equal(await current.textContent(), "Character Atlas");
    assert.ok(await page.locator(".eigetsu-nav-group.is-current").textContent().then(t => t.includes("Explore")));
    await context.close();
  }));
});



