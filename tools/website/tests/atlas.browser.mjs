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
const node = (page, id) => page.locator(`.node[data-id="${id}"]`);

test("desktop: Iori first, refocus, reset, pan, zoom and keyboard", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open();
  assert.equal(await centre(page), "iori");
  const home = await transform(page);
  assert.equal(await page.locator(".node").count(), 39);
  assert.match(await node(page, "kaya").getAttribute("aria-label"), /Adoptive siblings, with Miyamoto Iori/);

  await node(page, "yui").click();
  assert.equal(await centre(page), "yui");
  assert.match(await page.locator("#announce").textContent(), /Yui Shousetsu is now the centre/);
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

  const start = await scale(page);
  await page.locator("#zoom-in").click();
  assert.ok(await scale(page) > start);
  await page.mouse.move(500, 500);
  await page.mouse.wheel(0, 400);
  await page.waitForFunction(s => Number(document.querySelector("#world").style.transform.match(/scale\(([\d.]+)/)[1]) < s, start * 1.2);
  await page.locator("#stage").focus();
  await page.keyboard.press("0");
  assert.equal(await transform(page), home);
  await page.keyboard.press("ArrowRight");
  assert.notEqual(await transform(page), home);

  // Tabbing starts at the centre, and the focused character is on screen.
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.id), "iori");
  for (let i = 0; i < 38; i++) {
    await page.keyboard.press("Tab");
    const hidden = await page.evaluate(() => {
      const box = document.activeElement.getBoundingClientRect(), area = document.querySelector("#stage").getBoundingClientRect();
      const inside = box.left >= area.left && box.right <= area.right && box.top >= area.top && box.bottom <= area.bottom;
      return inside && area.top >= 0 && area.bottom <= innerHeight + 1 ? "" : document.activeElement.dataset.id;
    });
    assert.equal(hidden, "", "every character is brought into view");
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
  await node(page, "chiemon").click();
  await page.waitForFunction(() => !document.querySelector("#stage").classList.contains("is-moving"));
  const [face, area] = [await node(page, "chiemon").locator(".node-face").boundingBox(), await page.locator("#stage").boundingBox()];
  assert.ok(Math.abs(face.x + face.width / 2 - (area.x + area.width / 2)) < 2);
  await context.close();
});

test("layout and themes hold at common sizes", { timeout: 45000 }, async () => {
  await Promise.all([[390, 844], [768, 1024], [1366, 768], [1920, 1080]].map(async ([width, height]) => {
    const { context, page, problems } = await open({ viewport: { width, height } });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => document.querySelector(`[data-eigetsu-theme-value="${value}"]`).click(), theme);
      assert.equal(await page.locator("html").getAttribute("data-eigetsu-theme"), theme === "dark" ? "last-light" : "first-light");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px overflow`);
    }
    // Short lines must stay within reach of a pointer.
    for (const id of ["iori-kaya", "iori-codex", "iori-musashi-teacher", "iori-takeru-darkness"]) assert.ok(await onLine(page, id), `${width}px ${id}`);
    await page.locator("#legend summary").click();
    assert.equal(await page.locator("#legend li").count(), 12);
    const panel = await page.locator("#legend .atlas-panel").boundingBox(), area = await page.locator("#stage").boundingBox();
    assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= width, `${width}px legend`);
    const tools = await page.locator(".atlas-tools").boundingBox();
    assert.ok(tools.x >= 0 && tools.x + tools.width <= width && tools.y + tools.height <= area.y, `${width}px controls stay clear of the graph`);
    // The centre and its closest ties are in view from the start.
    const anchors = ["takeru", "kaya", "crimson-codex", "musashi-teacher"];
    for (const id of ["iori", ...anchors]) {
      const face = await node(page, id).locator(".node-face").boundingBox();
      assert.ok(face.x >= 0 && face.x + face.width <= width && face.y >= area.y && face.y + face.height <= area.y + area.height, `${width}px ${id}`);
    }
    const nearest = await page.evaluate(() => {
      const middle = e => { const b = e.querySelector(".node-face").getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
      const [x, y] = middle(document.querySelector(".node.is-focus"));
      const away = e => { const [p, q] = middle(e); return Math.hypot(p - x, q - y); };
      return [...document.querySelectorAll(".node:not(.is-focus)")].sort((a, b) => away(a) - away(b)).slice(0, 4).map(e => e.dataset.id);
    });
    assert.deepEqual(nearest.sort(), [...anchors].sort(), `${width}px closest ties`);
    const middle = await node(page, "iori").locator(".node-face").boundingBox();
    assert.ok(Math.abs(middle.x + middle.width / 2 - width / 2) < 2, `${width}px Iori is in the middle`);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#legend").evaluate(e => e.open), false);
    assert.deepEqual(problems, []);
    await context.close();
  }));
});

test("phone: tap, drag, pinch, and the shared menu", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await node(page, "takeru").locator(".node-face").tap();
  assert.equal(await centre(page), "takeru");
  await page.locator("#reset").tap();
  assert.equal(await centre(page), "iori");

  const touch = await context.newCDPSession(page);
  const send = (type, points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const before = await transform(page);
  await send("touchStart", [[200, 520]]);
  for (const x of [180, 150, 120]) await send("touchMove", [[x, 520]]);
  await send("touchEnd", []);
  assert.notEqual(await transform(page), before);
  assert.equal(await centre(page), "iori");

  const unpinched = await scale(page);
  await send("touchStart", [[170, 500], [220, 500]]);
  for (const d of [10, 30, 50]) await send("touchMove", [[170 - d, 500], [220 + d, 500]]);
  await send("touchEnd", []);
  assert.ok(await scale(page) > unpinched * 1.3);

  await page.locator("[data-eigetsu-menu-toggle]").tap();
  assert.equal(await page.locator("[data-eigetsu-menu-toggle]").getAttribute("aria-expanded"), "true");
  await page.locator('[data-eigetsu-nav-trigger][aria-controls="eigetsu-nav-explore"]').tap();
  const link = page.locator('#eigetsu-nav-explore a[href="../archive/"]');
  await link.waitFor({ state: "visible" });
  // The open menu must sit above the graph.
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

    assert.equal(await page.locator(".node-face img").count(), 0);
    assert.equal(await node(page, "iori").locator(".node-face").textContent(), "MI");
    await page.locator("#portraits summary").click();
    await page.locator("#image-input").setInputFiles({ name: "anything.png", mimeType: "image/png", buffer: png });
    await node(page, "iori").locator("img").waitFor();

    await page.locator("#folder-input").setInputFiles(folder);
    await node(page, "yui").locator("img").waitFor();
    await page.waitForFunction(() => /matched/.test(document.querySelector("#portrait-status").textContent));
    const status = await page.locator("#portrait-status").textContent();
    assert.match(status, /1 portrait matched/);
    assert.match(status, /Miyamoto Musashi\.png/);
    assert.match(status, /1 could not be read/);
    assert.equal(await node(page, "takao").locator(".node-face").textContent(), "TD");
    assert.equal(await page.locator(".node-face img").count(), 2);

    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll(".node-face img").length === 2);
    await page.locator("#portraits summary").click();
    await page.locator("#clear-images").click();
    await page.waitForFunction(() => /removed/.test(document.querySelector("#portrait-status").textContent));
    await page.reload();
    await page.locator(".node.is-focus").waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".node-face img").count(), 0);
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
    const colour = id => node(page, id).locator("img").evaluate(image => {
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
    assert.equal(await page.locator(".node-face img").count(), 0);

    await mkdir(join(folder, "b6e28c40"));
    await writeFile(join(folder, "b6e28c40", sheet.archive), archive);
    await page.locator("#game-input").setInputFiles(folder);
    await status("2 of 39 portraits loaded");
    await status("No verified portrait exists for");
    assert.equal(await colour("iori"), "200,0,0");
    assert.equal(await colour("takeru"), "0,200,0");
    assert.equal(await node(page, "yui").locator(".node-face").textContent(), "YS");
    assert.equal(await node(page, "yui").locator(".node-face").evaluate(e => getComputedStyle(e).borderTopStyle), "dashed");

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
    await page.waitForFunction(() => document.querySelectorAll(".node-face img").length === 2);
    assert.equal(await colour("iori"), mine);

    // A folder remembered by the Asset Viewer. The browser's private file
    // system gives a real directory handle without a picker.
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
    assert.equal(await page.locator(".node-face img").count(), 0, "removal is remembered");

    await page.evaluate(() => new Promise((done, fail) => {
      const request = indexedDB.deleteDatabase("eigetsu-atlas");
      request.onsuccess = done;
      request.onerror = fail;
      request.onblocked = done;
    }));
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll(".node-face img").length === 2);
    assert.deepEqual(problems, []);
  } finally {
    await rm(folder, { recursive: true, force: true });
    await context.close();
  }
});

// The middle of the part of a line that is clear of portraits, in page
// coordinates, or null when the pointer cannot reach it.
const onLine = (page, id) => page.evaluate(id => {
  const line = document.querySelector(`.edge[data-id="${id}"] path`), matrix = line.getScreenCTM(), length = line.getTotalLength();
  const clear = Array.from({ length: 101 }, (_, i) => line.getPointAtLength(length * i / 100))
    .map(at => [at.x * matrix.a + matrix.e, at.y * matrix.d + matrix.f])
    .filter(at => { const hit = document.elementFromPoint(...at); return hit?.closest("#stage") && !hit.closest(".node"); });
  return clear[clear.length >> 1] ?? null;
}, id);

test("the graph is quiet until one relationship is pointed at or selected", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open();
  const relation = page.locator("#relation");
  const words = () => page.locator("#stage").evaluate(stage => stage.innerText.split("\n").map(t => t.trim()).filter(Boolean).length);
  await page.mouse.move(5, 5);
  const quiet = await words();
  assert.ok(quiet <= 39 * 2 + 1 - 14 + 5, `only names, initials and group names show, not ${quiet} texts`);
  assert.equal(await relation.isVisible(), false);
  assert.equal(await page.locator("#edges text, #edges title").count(), 0);
  assert.equal(await page.locator(".edge.is-scoped:not([hidden])").count(), 0, "no ending is mixed into the shared story");
  assert.ok(await page.locator(".edge.is-dlc:not([hidden])").count() > 5, "DLC lines are marked");

  await node(page, "kaya").locator(".node-face").hover();
  assert.equal(await relation.innerText(), "Adoptive siblings");
  await node(page, "takeru").locator(".node-face").hover();
  assert.equal(await relation.innerText(), "Master and Servant", "the link that holds everywhere comes first");
  await page.mouse.move(5, 5);
  assert.equal(await relation.isVisible(), false);

  const spot = await onLine(page, "iori-kaya");
  await page.mouse.move(...spot);
  assert.equal(await relation.innerText(), "Adoptive siblings");
  await page.mouse.click(...spot);
  assert.match(await relation.innerText(), /Miyamoto Iori and Ogasawara Kaya[\s\S]*adopted by Musashi[\s\S]*Source: /);
  const bubble = await relation.boundingBox();
  for (const id of ["iori", "kaya"]) {
    const face = await node(page, id).locator(".node-face").boundingBox();
    assert.ok(face.x >= bubble.x + bubble.width || face.x + face.width <= bubble.x || face.y >= bubble.y + bubble.height || face.y + face.height <= bubble.y, `${id} stays visible`);
  }
  assert.match(await page.locator("#announce").textContent(), /Adoptive siblings\. .*Source: /);
  await page.mouse.move(5, 5);
  assert.equal(await relation.isVisible(), true, "a selected line keeps its details");
  await page.keyboard.press("Escape");
  assert.equal(await relation.isVisible(), false);

  // Recentring never brings labels back.
  await node(page, "yui").click();
  await page.mouse.move(5, 5);
  assert.equal(await relation.isVisible(), false);
  assert.ok(await words() <= 39 * 2 + 1 + 5);
  await page.locator("#reset").click();

  // Keyboard: focus names the link, I shows its evidence.
  await page.locator("#stage").focus();
  await page.keyboard.press("Tab");
  assert.equal(await relation.isVisible(), false, "the centre has no link to itself");
  await page.keyboard.press("Tab");
  const id = await page.evaluate(() => document.activeElement.dataset.id);
  const named = await relation.locator("strong").innerText();
  const spoken = await node(page, id).evaluate(e => [e.getAttribute("aria-label"), e.getAttribute("aria-description")]);
  assert.ok(spoken[0].includes(named));
  assert.match(spoken[1], /Source: /);
  await page.keyboard.press("i");
  assert.match(await relation.innerText(), /Source: /);
  await page.keyboard.press("i");
  assert.equal(await relation.locator("p").count(), 0);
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
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= area.y && box.y + box.height <= area.y + area.height);
  for (const id of ["iori", "kaya"]) {
    const face = await node(page, id).locator(".node-face").boundingBox();
    assert.ok(face.y >= box.y + box.height || face.y + face.height <= box.y || face.x >= box.x + box.width || face.x + face.width <= box.x, `${id} stays visible`);
  }
  assert.equal(await centre(page), "iori");
  await node(page, "takeru").locator(".node-face").tap();
  assert.equal(await centre(page), "takeru");
  assert.equal(await relation.isVisible(), false);
  assert.deepEqual(problems, []);
  await context.close();
});

test("only the centre's relationships are drawn, and the rest can be discovered", { timeout: 30000 }, async () => {
  const { context, page, problems } = await open();
  const state = () => page.evaluate(() => ({
    drawn: [...document.querySelectorAll("#edges .edge:not([hidden])")].filter(e => getComputedStyle(e.firstChild).opacity > 0.5).map(e => e.dataset.id).sort(),
    visible: [...document.querySelectorAll("#edges .edge:not([hidden])")].filter(e => getComputedStyle(e.firstChild).opacity > 0).length,
    named: [...document.querySelectorAll(".node")].filter(n => getComputedStyle(n.querySelector(".node-name")).visibility === "visible").map(n => n.dataset.id).sort(),
  }));
  const own = id => onRoute(RELATIONSHIPS, null).filter(e => e.a === id || e.b === id);
  const expected = id => ({
    drawn: own(id).map(e => e.id).sort(),
    visible: own(id).length,
    named: [...new Set([id, ...own(id).flatMap(e => [e.a, e.b])])].sort(),
  });
  await page.mouse.move(5, 5);
  assert.deepEqual(await state(), expected("iori"));
  assert.equal(await page.locator(".node").count(), 39, "nobody is removed");

  // Focusing a muted character previews their links without recentring.
  await page.locator("#stage").focus();
  await page.keyboard.press("Tab");
  while (await page.evaluate(() => document.activeElement.dataset.id) !== "samson") await page.keyboard.press("Tab");
  const preview = await state();
  assert.deepEqual(preview.drawn, own("samson").map(e => e.id).sort());
  for (const id of ["samson", "takao"]) assert.ok(preview.named.includes(id), id);
  assert.equal(await centre(page), "iori");

  // Selecting them makes those links the graph.
  await page.keyboard.press("Enter");
  await page.locator("#portraits summary").focus();
  assert.deepEqual(await state(), expected("samson"));
  await page.locator("#reset").click();
  await page.mouse.move(5, 5);
  assert.deepEqual(await state(), expected("iori"));
  assert.deepEqual(problems, []);
  await context.close();
});

const drawn = page => page.evaluate(() => [...document.querySelectorAll("#edges .edge:not([hidden])")]
  .filter(e => getComputedStyle(e.firstChild).opacity > 0.5).map(e => e.dataset.id).sort());
const linksOf = (id, route) => onRoute(RELATIONSHIPS, route).filter(e => e.a === id || e.b === id).map(e => e.id).sort();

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
    if (centred === "iori") { await page.locator("#reset").click(); await node(page, "yui").click(); }
  }
  // One pair, three endings.
  await page.locator("#reset").click();
  for (const [name, text] of [["A Ray of Light", "Fights beside him"], ["Flames of Resentment", ""], ["Entreat the Darkness", "Loses her faith in him"]]) {
    await choose(name).check();
    await node(page, "yui").locator(".node-face").hover();
    assert.deepEqual((await page.locator("#relation strong").allInnerTexts()), ["Rival who admires him", text].filter(Boolean));
    assert.equal((await node(page, "yui").getAttribute("aria-label")).includes("faith"), name === "Entreat the Darkness");
    await page.mouse.move(5, 5);
  }
  // Reset keeps the chosen ending, and arrow keys move between endings.
  await page.locator("#reset").click();
  assert.ok(await choose("Entreat the Darkness").isChecked());
  await choose("Entreat the Darkness").focus();
  await page.keyboard.press("ArrowLeft");
  assert.ok(await choose("Flames of Resentment").isChecked());
  assert.deepEqual(problems, []);
  await context.close();
});

test("pointing at someone isolates them and their direct links", { timeout: 30000 }, async () => {
  const { context, page, problems } = await open();
  const strong = () => page.evaluate(() => [...document.querySelectorAll(".node")].filter(n => getComputedStyle(n).opacity > 0.5).map(n => n.dataset.id).sort());
  const circle = (id, route) => [...new Set([id, ...onRoute(RELATIONSHIPS, route).filter(e => e.a === id || e.b === id).flatMap(e => [e.a, e.b])])].sort();
  const check = async (id, route) => {
    const shown = await strong();
    assert.deepEqual(shown, circle(id, route), id);
    assert.deepEqual(await drawn(page), linksOf(id, route), id);
    return shown;
  };
  await page.mouse.move(5, 5);
  const before = await drawn(page);
  await node(page, "chiemon").locator(".node-face").hover();
  const shown = await check("chiemon", null);
  assert.ok(shown.includes("kaya") && !shown.includes("munenori"));
  assert.ok(await node(page, "munenori").evaluate(n => getComputedStyle(n).opacity <= 0.2));
  await page.mouse.move(5, 5);
  assert.equal((await strong()).length, 39, "leaving restores everyone");
  assert.deepEqual(await drawn(page), before);

  // Someone the centre is not linked to, and someone with one link.
  await node(page, "samson").evaluate(n => n.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" })));
  await check("samson", null);
  await node(page, "samson").evaluate(n => n.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" })));

  // The ending changes who counts as linked.
  await page.getByRole("radio", { name: "Entreat the Darkness" }).check();
  await node(page, "chiemon").locator(".node-face").hover();
  assert.ok((await check("chiemon", "darkness")).includes("are"));
  await page.mouse.move(5, 5);

  // Keyboard focus does the same, and blur restores.
  await page.locator("#stage").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await check(await page.evaluate(() => document.activeElement.dataset.id), "darkness");
  await page.locator("#legend summary").focus();
  assert.equal((await strong()).length, 39);
  assert.deepEqual(problems, []);
  await context.close();
});

test("one person can have two links, and arrows show who acts", { timeout: 30000 }, async () => {
  const { context, page } = await open();
  const relation = page.locator("#relation");
  await node(page, "circe").locator(".node-face").hover();
  assert.deepEqual(await relation.locator("strong").allInnerTexts(), ["Recruitable ally", "Turns him into a pig"]);
  await page.mouse.move(5, 5);
  await page.locator("#stage").focus();
  await page.keyboard.press("Tab");
  while (await page.evaluate(() => document.activeElement.dataset.id) !== "circe") await page.keyboard.press("Tab");
  await page.keyboard.press("i");
  assert.match(await relation.innerText(), /Recruitable ally/);
  await page.keyboard.press("i");
  assert.match(await relation.innerText(), /^Circe \u2192 Miyamoto Iori\s+Turns him into a pig/);
  await page.keyboard.press("i");
  assert.equal(await relation.locator("p").count(), 0);
  await context.close();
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
