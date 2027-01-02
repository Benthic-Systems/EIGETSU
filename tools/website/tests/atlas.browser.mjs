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
import { CHARACTERS, RELATIONSHIPS, RELATION_TYPES, ROUTES, SCENARIOS } from "../../../website/atlas/atlas-data.js";
import { inScope, onRoute } from "../../../website/atlas/atlas-core.js";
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
  const { spoilerSafe=false,...browserOptions }=options;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...browserOptions });
  if(!spoilerSafe)await context.addInitScript(()=>{if(!localStorage.getItem("eigetsu-atlas-spoilers"))localStorage.setItem("eigetsu-atlas-spoilers","full");});
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", error => problems.push(error.message));
  page.on("console", message => { if (message.type() === "error") problems.push(message.text()); });
  page.on("request", request => { if (!request.url().startsWith(base) && !request.url().startsWith("blob:")) problems.push("external " + request.url()); });
  await page.goto(base + "/atlas/");
  await page.locator("#nodes .node").first().waitFor();
  return { context, page, problems };
}
const centre = page => page.locator(".node.is-map-selected").getAttribute("data-id");
const transform = page => page.locator("#world").evaluate(e => e.style.transform);
const scale = async page => Number((await transform(page)).match(/scale\(([\d.]+)\)/)[1]);
const node = (page, id) => page.locator(`#nodes .node[data-id="${id}"]`);
const cast = (page, id) => page.locator(`#cast-bank .cast-node[data-id="${id}"]`);
const openCast = async page => {
  if (!(await page.locator("#cast").isVisible())) await page.locator("#cast-toggle").click();
};
const chooseCast = async (page,id) => {
  await openCast(page);
  await cast(page,id).click();
};
const drawn = page => page.evaluate(() => [...document.querySelectorAll("#edges .edge:not([hidden])")]
  .map(e => e.dataset.id).sort());
const linksOf = (id, route) => onRoute(RELATIONSHIPS, route).filter(e => e.a === id || e.b === id).map(e => e.id).sort();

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
    await page.locator("#toggle-portraits").click();
    assert.equal(await node(page,"iori").locator("img").isVisible(),false);
    await page.locator("#toggle-portraits").click();
    assert.equal(await node(page,"iori").locator("img").isVisible(),true);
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
    await page.locator("#cancel-remove").click();
    assert.ok(await page.locator("#cast-bank .cast-face img").count()>0,"Cancel keeps portraits");
    await page.locator("#clear-images").click();
    await page.locator("#confirm-remove").click();
    await page.waitForFunction(() => /removed/.test(document.querySelector("#portrait-status").textContent));
    await page.reload();
    await page.locator("#nodes .node").first().waitFor();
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
    await page.locator("#cancel-remove").click();
    assert.ok(await page.locator("#cast-bank .cast-face img").count()>0,"Cancel keeps portraits");
    await page.locator("#clear-images").click();
    await page.locator("#confirm-remove").click();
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


test("touch: tapping a line shows its details inside the stage", { timeout: 30000 }, async () => {
  const { context, page, problems } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const relation = page.locator("#relation");
  await page.locator("#mobile-context").selectOption("boss");
  const line = inScope(RELATIONSHIPS,"boss")[0];
  const [x, y] = await onLine(page,line.id);
  await page.touchscreen.tap(x, y);
  assert.match(await relation.innerText(), /Sources/);
  const [box, area] = [await relation.boundingBox(), await page.locator("#stage").boundingBox()];
  assert.ok(box.x >= area.x && box.x + box.width <= area.x + area.width && box.y >= area.y && box.y + box.height <= area.y + area.height);
  for (const id of [line.a, line.b]) {
    const face = await node(page, id).locator(".node-face").boundingBox();
    assert.ok(face.y >= box.y + box.height || face.y + face.height <= box.y || face.x >= box.x + box.width || face.x + face.width <= box.x, `${id} stays visible`);
  }
  assert.equal(await page.locator(".is-map-selected").count(), 0);
  await chooseCast(page, "takeru");
  assert.equal(await centre(page), "takeru");
  assert.equal(await relation.isVisible(), false);
  assert.deepEqual(problems, []);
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
      await chooseCast(page, "yui");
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

// ---- Wide-page visual refinement ----------------------------------------
const metrics = page => page.evaluate(() => {
  const stage = document.querySelector("#stage").getBoundingClientRect();
  const workspace = document.querySelector("#workspace").getBoundingClientRect();
  const faces = [...document.querySelectorAll("#nodes .node-face")].map(e => e.getBoundingClientRect());
  let minGap = Infinity;
  for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length; j++) {
    minGap = Math.min(minGap, Math.hypot(
      faces[i].x + faces[i].width / 2 - faces[j].x - faces[j].width / 2,
      faces[i].y + faces[i].height / 2 - faces[j].y - faces[j].height / 2) - (faces[i].width + faces[j].width) / 2);
  }
  const names = [...document.querySelectorAll("#nodes .node-name")].map(e => e.getBoundingClientRect());
  const clipped = names.filter(b => b.left < stage.left - 1 || b.right > stage.right + 1
    || b.top < stage.top - 1 || b.bottom > stage.bottom + 1).length;
  return {
    workspacePct: workspace.width / innerWidth,
    stageShare: stage.width / workspace.width,
    stageHeight: stage.height,
    scale: Number(document.querySelector("#world").style.transform.match(/scale\(([\d.]+)\)/)[1]),
    minGap: Math.round(minGap),
    clipped,
  };
});


test("the cast directory searches supported names and classes, collapses, scrolls and labels the makeshift pair", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open();
  await openCast(page);
  const search = page.locator("#cast-search");
  const count = page.locator("#cast-count");
  const visibleCast = () => page.locator("#cast-bank .cast-node:visible").evaluateAll(els => els.map(e => e.dataset.id).sort());

  await search.fill("Koxinga");
  assert.equal(await count.textContent(), "1");
  assert.match(await page.locator(".atlas-cast-meta").textContent(), /1 of 39 found/);
  assert.deepEqual(await visibleCast(), ["zheng"]);
  await search.fill("Rogue Saber");
  assert.deepEqual(await visibleCast(), ["munenori", "yoshinaka"]);
  await search.fill("DLC 2");
  assert.deepEqual(await visibleCast(), ["munenori"]);
  await search.fill("Saber");
  assert.ok((await visibleCast()).includes("takeru"), "alias matches");
  assert.ok((await visibleCast()).includes("yoshinaka"), "class alias matches");
  await search.fill("Koga Saburo");
  assert.deepEqual(await visibleCast(), ["saburou"], "historical alias matches");
  await search.fill("no-such-person");
  assert.equal(await count.textContent(), "0");
  assert.equal(await page.locator(".atlas-cast-empty").isVisible(), true);
  await search.fill("");
  assert.equal(await count.textContent(), "39");
  assert.equal(await (await visibleCast()).length, 39);
  assert.equal(await page.locator(".atlas-cast-empty").isVisible(), false);

  const toggle = page.locator('.cast-group[data-group="pair"] .cast-group-toggle');
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator("#cast-list-pair").isVisible(), false);
  await toggle.click();
  assert.equal(await page.locator("#cast-list-pair").isVisible(), true);

  const makeshift = page.locator('.cast-dyad[data-makeshift="true"]');
  assert.match(await makeshift.locator(".cast-bridge-text").textContent(), /≈ makeshift/);
  assert.match(await makeshift.getAttribute("aria-label"), /makeshift contract/);
  assert.match(await page.locator('.cast-dyad:not([data-makeshift])').first().getAttribute("aria-label"), /formal contract/);

  await search.fill("Koxinga");
  await chooseCast(page, "zheng");
  assert.equal(await centre(page), "zheng");
  assert.equal(await page.locator("#cast-focus-name").textContent(), "Zheng Chenggong");
  assert.equal(await cast(page, "zheng").getAttribute("aria-pressed"), "true");

  await openCast(page);
  await search.fill("");
  await page.locator("#cast").evaluate(e => { e.scrollTop = 240; });
  assert.ok(await page.locator("#cast").evaluate(e => e.scrollTop) > 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollTop), 0, "cast scrolls independently");
  assert.deepEqual(problems, []);
  await context.close();
});

test("fit and fullscreen frame the canvas, and Cast opens without shrinking it", { timeout: 60000 }, async () => {
  const { context, page, problems } = await open();
  const hostWidth = () => page.locator("#stage").evaluate(e => Math.round(e.getBoundingClientRect().width));
  const baseWidth = await hostWidth();
  assert.match(await page.locator("#stage-status").textContent(), /^35 of 39 shown/);

  await page.locator("#zoom-in").click();
  await page.locator("#zoom-in").click();
  assert.match(await page.locator("#stage-status").textContent(), /offscreen/);
  await page.locator("#fit").click();
  assert.match(await page.locator("#stage-status").textContent(), /^35 of 39 shown/);

  assert.equal(await page.locator("#cast").isVisible(), false, "closed by default");
  await openCast(page);
  assert.equal(await page.locator("#cast").isVisible(), true);
  assert.equal(await page.locator("#cast-toggle").getAttribute("aria-expanded"), "true");
  assert.equal(await hostWidth(), baseWidth, "the cast overlays rather than shrinking the canvas");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#cast").isVisible(), false);
  assert.equal(await page.locator("#cast-toggle").evaluate(el=>el===document.activeElement),true);
  await page.locator("#fullscreen").click();
  assert.equal(await page.locator("html").evaluate(e => e.classList.contains("atlas-fullscreen")), true);
  assert.equal(await page.locator("#fullscreen").getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("#mobile-context").isVisible(),true);
  for(const id of ["#cast-toggle","#legend > summary","#zoom-in","#fit","#reset"])assert.equal(await page.locator(id).isVisible(),true,id+" in full window");
  await page.locator("#cast-toggle").click();
  assert.equal(await page.locator("#cast").isVisible(),true);
  await page.locator("#cast-close").click();
  assert.equal(await page.locator("#cast").isVisible(),false);
  const area=await page.locator("#workspace").boundingBox();
  assert.ok(Math.abs(area.width-1440)<2 && Math.abs(area.y+area.height-900)<2,"full-window graph reaches window edges below compact controls");
  assert.ok(area.y<180,"full-window chrome remains compact");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("html").evaluate(e=>e.classList.contains("atlas-fullscreen")),false);
  await page.locator("#fullscreen").click();
  await page.locator("#fullscreen").click();
  assert.equal(await page.locator("html").evaluate(e=>e.classList.contains("atlas-fullscreen")),false);
  assert.deepEqual(problems, []);
  await context.close();

  // On a phone, offstage characters are counted and Fit reveals them.
  const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.page.locator("#zoom-in").tap();
  await phone.page.locator("#zoom-in").tap();
  assert.match(await phone.page.locator("#stage-status").textContent(), /offscreen/);
  const zoomedScale = await scale(phone.page);
  await phone.page.locator("#fit").tap();
  assert.match(await phone.page.locator("#stage-status").textContent(), /^35 of 39 shown/);
  const fitScaleValue = await scale(phone.page);
  assert.ok(fitScaleValue < zoomedScale, "Fit zooms out to show the whole constellation");
  await openCast(phone.page);
  assert.equal(await phone.page.locator("#cast").isVisible(), true);
  await phone.page.locator("#cast-close").tap();
  assert.equal(await phone.page.locator("#cast").isVisible(), false);
  await phone.page.locator("#fullscreen").tap();
  assert.equal(await phone.page.locator("#mobile-context").isVisible(),true);
  assert.equal(await phone.page.locator("#cast-toggle").isVisible(),true);
  assert.equal(await phone.page.locator("#fit").isVisible(),true);
  await phone.page.locator("#fullscreen").tap();
  assert.deepEqual(phone.problems, []);
  await phone.context.close();
});

test("reviewed new relationships are visible, directed and correctly scoped", async () => {
  const { context, page, problems } = await open();
  await page.getByRole("radio",{name:"Shared story",exact:true}).check();
  assert.ok((await drawn(page)).includes("saburou-iori-poison"));
  assert.equal(await page.locator('.edge[data-id="saburou-iori-poison"] .edge-line[marker-end]').count(), 1);
  await chooseCast(page, "takeru");
  assert.ok((await drawn(page)).includes("takeru-kaya-rescue"));
  assert.ok(!(await drawn(page)).includes("ibuki-takeru-aid"));
  await page.getByRole("radio", {name:"Keian Command Championship", exact:true}).check();
  await chooseCast(page, "takeru");
  assert.ok((await drawn(page)).includes("ibuki-takeru-aid"));
  assert.ok(await page.locator(".edge.is-dlc:not([hidden]) .is-dlc-mark").count() > 0, "DLC square marks");
  assert.equal(await page.locator('.edge[data-id="ibuki-takeru-aid"].is-dlc').count(), 1);
  assert.equal(await page.locator('.edge[data-id="takeru-kaya-rescue"].is-route').count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});


test("phone chapter picker mirrors desktop; outcome text and controls fit the viewport", async () => {
  const {context,page,problems} = await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const picker = page.locator("#mobile-context");
  assert.equal(await picker.isVisible(), true);
  assert.equal(await picker.locator("option").count(), 9);
  await picker.selectOption("dlc1");
  assert.equal(await page.locator("#scenario-select").isVisible(),false);
  await page.locator("#championship-outcomes summary").click();
  assert.equal(await page.locator("#championship-outcome-list li").count(),7);
  assert.equal(await page.locator("#map-inspector").isVisible(),false);
  assert.ok((await page.locator("#championship-outcome-list").innerText()).includes(SCENARIOS["keian-archer"].outcome));
  await page.locator("#championship-outcomes summary").click();
  await mkdir(shots,{recursive:true});
  assert.match(await page.locator("#stage-status").innerText(), /^\d+ of 39 shown/);
  await page.screenshot({path:join(shots,"atlas-keian-mobile.png")});
  await page.setViewportSize({width:1440,height:900});
  assert.equal(await page.locator('#routes input[value="dlc1"]').isChecked(),true);
  await page.evaluate(()=>document.querySelector('[data-eigetsu-theme-value="dark"]').click());
  await page.waitForFunction(() => document.documentElement.getAttribute("data-eigetsu-theme") === "last-light");
  await page.screenshot({path:join(shots,"atlas-keian-desktop.png"),animations:"disabled"});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(problems,[]);
  await context.close();
});

test("the Atlas fills the window without page scrolling and keeps the complete network visible", async () => {
  for (const [width,height] of [[3840,2160],[1920,1080],[1440,900],[390,844]]) {
    const {context,page,problems} = await open({viewport:{width,height}});
    const actual = await page.evaluate(() => ({
      x:document.documentElement.scrollWidth - innerWidth,
      y:document.documentElement.scrollHeight - innerHeight,
      width:document.querySelector("#stage").getBoundingClientRect().width,
      bottom:document.querySelector("#stage").getBoundingClientRect().bottom,
      paper:getComputedStyle(document.querySelector("#stage")).backgroundSize,
    }));
    const m=await metrics(page);assert.ok(m.minGap>4,JSON.stringify(m));assert.equal(m.clipped,0,"All names fit");
    assert.equal(actual.x,0); assert.equal(actual.y,0);
    assert.equal(actual.width,width); assert.ok(Math.abs(actual.bottom-height)<1);
    assert.equal(await page.locator("#nodes .node").count(),35);
    assert.equal(actual.paper,"22px 22px");
    assert.equal(await page.locator("#cast").isVisible(),false);
    await openCast(page); await page.keyboard.press("Escape");
    assert.equal(await page.locator("#cast").isVisible(),false);
    assert.deepEqual(problems,[]);
    await context.close();
  }
});

test("overview selection highlights without changing nodes, links, positions or camera",async()=>{
  const {context,page,problems}=await open();
  assert.equal(await page.locator("#layout-overview,#layout-focused").count(),0);
  const visible=inScope(RELATIONSHIPS,""), all=visible.map(e=>e.id).sort();assert.deepEqual(await drawn(page),all);
  const coords=()=>page.locator("#nodes .node").evaluateAll(nodes=>nodes.map(n=>[n.dataset.id,n.style.transform]));
  const lit=()=>page.locator("#edges .edge.is-lit:not([hidden])").evaluateAll(nodes=>nodes.map(n=>n.dataset.id).sort());
  const pos=await coords(), camera=await transform(page);
  const target="yui", other="kaya";
  await node(page,target).click();await page.mouse.move(5,5);
  assert.equal(await node(page,target).getAttribute("aria-pressed"),"true");
  assert.equal(await page.locator("#map-inspector-name").textContent(),"Yui Shousetsu");
  assert.deepEqual(await lit(),linksOf(target,""));
  assert.deepEqual(await drawn(page),all);assert.deepEqual(await coords(),pos);assert.equal(await transform(page),camera);
  const op=await page.locator("#edges .edge:not(.is-lit):not([hidden]) .edge-line").first().evaluate(el=>getComputedStyle(el).opacity);
  assert.ok(Number(op)>0&&Number(op)<=.25,"Muted, still visible: "+op);
  await node(page,other).hover();assert.deepEqual(await lit(),linksOf(other,""));
  await page.mouse.move(5,5);assert.deepEqual(await lit(),linksOf(target,""));
  const row=page.locator("#map-evidence .map-evidence-link").first(),id=await row.getAttribute("data-edge");
  await row.click();assert.equal(await page.locator("#relation").getAttribute("data-id"),id);
  await page.keyboard.press("Escape");assert.equal(await page.locator("#map-inspector").isVisible(),true);
  await page.locator("#clear-map-selection").click();await page.mouse.move(5,5);
  assert.deepEqual(await lit(),[]);assert.deepEqual(await drawn(page),all);assert.deepEqual(await coords(),pos);
  await node(page,"kaya").click();
  assert.equal(await centre(page),"kaya");assert.deepEqual(await drawn(page),all);
  assert.deepEqual(problems,[]);await context.close();
});
test("phone overview includes every scoped edge, without leaking another ending",async()=>{
  const {context,page,problems}=await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  assert.equal(await page.locator("#layout-overview,#layout-focused").count(),0);
  const hitAreas=await page.locator("#nodes .node").evaluateAll(nodes=>nodes.map(n=>{
    const r=n.querySelector(".node-face").getBoundingClientRect(),cx=r.x+r.width/2,cy=r.y+r.height/2;
    return [[11,0],[-11,0],[0,11],[0,-11]].every(([dx,dy])=>document.elementFromPoint(cx+dx,cy+dy)?.closest(".node")===n);
  }));
  assert.ok(hitAreas.every(Boolean),"All overview portraits have usable distinct touch targets at initial fit");
  for(const [route,scenario] of [[""],...Object.keys(ROUTES).map(k=>[k]),["boss"],["base-events"],["base-events","servant-control"],["dlc2"],["dlc3"],["dlc1"]]){
    await page.locator("#mobile-context").selectOption(route);
    if(scenario) await page.locator("#scenario-select").selectOption(scenario);
    const edges=inScope(RELATIONSHIPS,route,scenario);
    assert.deepEqual(await drawn(page),edges.map(e=>e.id).sort());
    assert.equal(await page.locator("#nodes .node").count(),new Set(edges.flatMap(e=>[e.a,e.b])).size);
  }
  await page.locator("#mobile-context").selectOption("boss");
  await node(page,"gilgamesh").tap();assert.equal(await page.locator("#map-inspector").isVisible(),true);
  assert.equal(await page.locator("#map-evidence .map-evidence-link").count(),2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight-innerHeight),0);
  assert.deepEqual(problems,[]);await context.close();
});

test("phone: tap, cast grid, drag, pinch, and the shared menu", { timeout: 45000 }, async () => {
  const { context, page, problems } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await chooseCast(page, "samson");
  assert.equal(await centre(page), "samson");
  assert.deepEqual(await drawn(page),inScope(RELATIONSHIPS,"").map(e=>e.id).sort());
  await page.locator("#reset").tap();
  assert.equal(await page.locator(".is-map-selected").count(),0);

  const touch = await context.newCDPSession(page);
  const send = (type, points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const before = await transform(page);
  await send("touchStart", [[200, 460]]);
  for (const x of [180, 150, 120]) await send("touchMove", [[x, 460]]);
  await send("touchEnd", []);
  assert.notEqual(await transform(page), before);
  assert.equal(await page.locator(".is-map-selected").count(),0);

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


test("keyboard selection, parallel evidence, and changing story context",async()=>{
  const {context,page,problems}=await open();
  await node(page,"circe").focus();await page.keyboard.press("Enter");
  assert.equal(await centre(page),"circe");
  await page.keyboard.press("i");
  const first=await page.locator("#relation").getAttribute("data-id");assert.ok(linksOf("circe","").includes(first));
  await page.keyboard.press("i");
  const second=await page.locator("#relation").getAttribute("data-id");assert.ok(linksOf("circe","").includes(second));assert.notEqual(first,second);
  await page.keyboard.press("Escape");assert.equal(await centre(page),"circe");
  await page.keyboard.press("Escape");assert.equal(await page.locator(".is-map-selected").count(),0);
  for(const route of ["light","flames","darkness","boss","base-events","dlc1","dlc2","dlc3",""]){
    await page.locator('#routes input[value="'+route+'"]').check();
    const shown=inScope(RELATIONSHIPS,route);assert.deepEqual(await drawn(page),shown.map(e=>e.id).sort());
    assert.ok((await page.locator("#stage-status").innerText()).startsWith(new Set(shown.flatMap(e=>[e.a,e.b])).size+" of 39 shown"));
  }
  await page.getByRole("radio",{name:"Boss ending"}).check();await chooseCast(page,"sword-saint");
  assert.equal(await page.locator("#map-count").innerText(),"0 recorded relationships");
  assert.deepEqual(await drawn(page),inScope(RELATIONSHIPS,"boss").map(e=>e.id).sort());
  assert.deepEqual(problems,[]);await context.close();
});

test("directory navigation finds offscreen characters without changing zoom or cutting links",async()=>{
  const {context,page,problems}=await open();
  const all=await drawn(page);
  for(let i=0;i<3;i++)await page.locator("#zoom-in").click();
  const beforeScale=await scale(page),beforeTransform=await transform(page);
  const id=await page.locator("#nodes .node").evaluateAll(ns=>ns.find(n=>{
    const r=n.querySelector(".node-face").getBoundingClientRect(),s=document.querySelector("#stage").getBoundingClientRect();
    return r.right<s.left || r.left>s.right || r.bottom<s.top || r.top>s.bottom;
  }).dataset.id);
  const c=CHARACTERS.find(c=>c.id===id);await openCast(page);await page.locator("#cast-search").fill(c.name);
  await cast(page,id).click();
  assert.equal(await centre(page),id);assert.equal(await scale(page),beforeScale);assert.notEqual(await transform(page),beforeTransform);
  assert.deepEqual(await drawn(page),all);
  assert.equal(await page.locator("#map-role").innerText(),c.role);
  if(c.aliases.length) assert.match(await page.locator("#map-alias").innerText(),/Also known as/);
  const next=page.locator("#map-evidence .map-neighbor").first(),nextId=await next.getAttribute("data-person");
  const view=await transform(page);
  await next.click();assert.equal(await centre(page),nextId);assert.equal(await transform(page),view);
  assert.deepEqual(problems,[]);await context.close();
});

test("shared story defaults, main endings keep the mental map and emphasize only scoped additions",async()=>{
  const {context,page,problems}=await open({viewport:{width:1920,height:1080}});
  assert.equal(await page.locator('#routes input[value=""]').isChecked(),true);
  assert.equal(await page.locator('#routes input[value="all"]').count(),0);
  assert.equal(await page.locator('#mobile-context option[value="all"]').count(),0);
  assert.equal(await page.locator("#mobile-context").inputValue(),"");
  assert.equal(await page.locator(".atlas-tool-label").textContent(),"Character Atlas");
  assert.equal(await page.locator("h1").count(),1);
  assert.ok((await page.locator(".atlas-site-bar").boundingBox()).height<56);
  assert.match(await page.locator("#stage-links").textContent(),/57 records.*56 pairs/);
  const shared=inScope(RELATIONSHIPS,"");
  assert.deepEqual(await drawn(page),shared.map(e=>e.id).sort());
  const coords=()=>page.locator("#nodes .node").evaluateAll(ns=>Object.fromEntries(ns.map(n=>[n.dataset.id,n.style.transform.split(")")[0]])));
  const before=await coords(), camera=await transform(page);
  for(const route of Object.keys(ROUTES)){
    await page.locator('#routes input[value="'+route+'"]').check();
    const scoped=inScope(RELATIONSHIPS,route),specific=scoped.filter(e=>!shared.includes(e));
    assert.deepEqual(await drawn(page),scoped.map(e=>e.id).sort());
    assert.deepEqual(await page.locator(".edge.is-context-record:not([hidden])").evaluateAll(es=>es.map(e=>e.dataset.id).sort()),specific.map(e=>e.id).sort());
    assert.equal(await page.locator(".edge.is-foundation:not([hidden])").count(),shared.length);
    const after=await coords();for(const [id,x] of Object.entries(before))assert.equal(after[id],x,"stable main context "+id);
    assert.equal(await transform(page),camera,"main contexts maintain framing");
    assert.ok(Number(await page.locator(".edge.is-context-record:not([hidden]) .edge-line").first().evaluate(e=>getComputedStyle(e).opacity))>Number(await page.locator(".edge.is-foundation:not([hidden]) .edge-line").first().evaluate(e=>getComputedStyle(e).opacity)));
    assert.match(await page.locator("#aggregate-note").innerText(),new RegExp(specific.length+" ending-specific"));
  }
  await node(page,"iori").click();await page.mouse.move(10,10);
  const record=page.locator('#map-evidence [data-edge="iori-chiemon-darkness"]');
  assert.match(await record.innerText(),/Entreat the Darkness/);
  await record.click();assert.match(await page.locator("#relation .relation-scope").innerText(),/Entreat the Darkness/);
  assert.ok(await page.locator(".parallel-link").count()>=1);
  await page.keyboard.press("Escape");await page.keyboard.press("Escape");
  await page.getByRole("radio",{name:"Boss ending"}).check();await chooseCast(page,"sword-saint");
  assert.equal(await page.locator("#map-stat-records").textContent(),"0");
  await page.locator("#map-evidence").getByRole("button",{name:"Shared story",exact:true}).click();
  assert.equal(await centre(page),"sword-saint");
  assert.deepEqual(await drawn(page),shared.map(e=>e.id).sort());
  await page.getByRole("radio",{name:"Keian Command Championship"}).check();
  const keian=inScope(RELATIONSHIPS,"dlc1");
  assert.deepEqual(await drawn(page),keian.map(e=>e.id).sort());
  assert.equal(await page.locator("#scenario-select").isVisible(),false);
  assert.equal(await page.locator("#nodes .node").count(),12);
  assert.equal(await page.locator(".edge.is-context-record:not([hidden])").count(),14);
  assert.equal(await page.locator(".edge.is-foundation:not([hidden])").count(),4);
  assert.match(await page.locator("#aggregate-note").innerText(),/mutually exclusive/);
  await page.locator("#championship-outcomes summary").click();
  assert.equal(await page.locator("#championship-outcome-list li").count(),7);
  await page.locator("#championship-outcomes summary").click();
  await node(page,"iori").click();
  assert.match(await page.locator("#map-evidence").innerText(),/Saber faction/);
  assert.deepEqual(problems,[]);await context.close();
});

// The dossier and branch controls are additive visual navigation, not filters.
test("dossier scroll keeps identity fixed, records highlight graph in both directions, unaffected camera",async()=>{
  const {context,page,problems}=await open({viewport:{width:1920,height:1080}});
  await node(page,"iori").click();
  const identity=page.locator(".map-identity"), records=page.locator(".map-records");
  const before=await identity.boundingBox(), camera=await transform(page), graph=await drawn(page);
  await records.evaluate(e=>e.scrollTop=e.scrollHeight);
  assert.ok(await records.evaluate(e=>e.scrollTop)>0);
  assert.equal((await identity.boundingBox()).y,before.y);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollTop),0);
  await records.evaluate(e=>e.scrollTop=0);
  const record=page.locator(".map-evidence-link").first(), id=await record.getAttribute("data-edge");
  await record.hover();
  assert.ok(await page.locator('.edge[data-id="'+id+'"]').evaluate(e=>e.classList.contains("is-edge-hover")));
  assert.ok(await record.locator("..").evaluate(e=>e.classList.contains("is-edge-hover")));
  assert.equal(await page.locator("#relation").isVisible(),false,"dossier hover has no redundant tooltip");
  await record.focus();
  assert.equal(await transform(page),camera);
  await record.click();
  assert.equal(await page.locator(".atlas-map-inspector").isVisible(),true);
  assert.ok(await record.locator("..").evaluate(e=>e.classList.contains("is-edge-pinned")));
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#relation").isVisible(),false);
  assert.deepEqual(await drawn(page),graph);
  await page.locator('#routes input[value="light"]').check();
  assert.equal(await page.locator("#map-inspector-name").textContent(),"Miyamoto Iori");
  assert.equal(await transform(page),camera);
  assert.deepEqual(problems,[]);
  await context.close();
});
test("Keian branches emphasize only their outcome records without changing graph or camera; shared portrait sizes remain stable",async()=>{
  const {context,page,problems}=await open({viewport:{width:1920,height:1080}});
  const sizes=()=>page.locator("#nodes .node-face").evaluateAll(es=>Object.fromEntries(es.map(e=>[e.closest(".node").dataset.id,e.getBoundingClientRect().width])));
  const shared=await sizes(),camera=await transform(page);
  for(const v of Object.keys(ROUTES)){
    await page.locator('#routes input[value="'+v+'"]').check();
    const current=await sizes();
    for(const [id,w] of Object.entries(shared))assert.equal(current[id],w,"Shared portrait size for "+id);
    assert.equal(await transform(page),camera);
  }
  await page.locator('#routes input[value="dlc1"]').check();
  const all=await drawn(page),keianCamera=await transform(page),records=inScope(RELATIONSHIPS,"dlc1");
  await page.locator("#championship-outcomes summary").click();
  await page.locator('#championship-outcomes [data-faction="keian-saber"]').click();
  assert.deepEqual(await drawn(page),all);
  assert.equal(await transform(page),keianCamera);
  assert.deepEqual(await page.locator(".edge.is-context-record:not([hidden])").evaluateAll(es=>es.map(e=>e.dataset.id).sort()),records.filter(e=>e.scenario==="keian-saber").map(e=>e.id).sort());
  assert.match(await page.locator("#aggregate-note").innerText(),/all outcomes remain visible/);
  await page.locator("#championship-outcomes summary").click();
  await page.locator("#championship-all").click();
  assert.equal(await page.locator(".edge.is-context-record:not([hidden])").count(),14);
  assert.equal(await transform(page),keianCamera);
  assert.deepEqual(await drawn(page),all);
  assert.deepEqual(problems,[]);
  await context.close();
});

test("Cast visibly marks unavailable characters without adding status text to graph nodes",async()=>{
  for(const [width,height] of [[1920,1080],[2560,1440],[1366,768],[900,1024],[390,844],[320,568]]){
    const {context,page,problems}=await open({viewport:{width,height}});
    const records=await drawn(page);
    assert.equal(await page.locator("#nodes .cast-context-status").count(),0,"no cast markup on graph at "+width);
    assert.equal(await page.locator("#nodes .node > .node-name").count(),35,"direct graph labels at "+width);
    await openCast(page);
    await page.locator("#cast-search").fill("DLC 2");
    const unavailable=cast(page,"munenori"), status=unavailable.locator(".cast-context-status");
    assert.equal(await status.innerText(),"No links here");
    assert.equal(await status.isVisible(),true,"status visible at "+width);
    assert.match(await unavailable.getAttribute("aria-label"),/No recorded links in this context/);
    await unavailable.click();
    assert.equal(await page.locator("#map-stat-records").textContent(),"0");
    assert.match(await page.locator("#map-evidence").innerText(),/No relationship is recorded/);
    assert.deepEqual(await drawn(page),records);
    await page.locator("#map-evidence").getByRole("button",{name:"Yagyu Sword Chronicles",exact:true}).click();
    await openCast(page);
    assert.equal(await status.isVisible(),false,"status clears when context provides a link at "+width);
    assert.deepEqual(problems,[]);
    await context.close();
  }
});


test("layer order, stable mobile canvas, and readable screen-space labels",async()=>{
  const {context,page,problems}=await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const snapshot=()=>page.evaluate(()=>({stage:[document.querySelector("#stage").clientWidth,document.querySelector("#stage").clientHeight],camera:document.querySelector("#world").style.transform,nodes:[...document.querySelectorAll("#nodes .node")].map(n=>[n.dataset.id,n.style.transform,n.style.getPropertyValue("--map-diameter")])}));
  const initial=await snapshot();
  await page.locator("[data-eigetsu-menu-toggle]").click();
  assert.deepEqual(await snapshot(),initial,"site menu must overlay, not relayout");
  await page.keyboard.press("Escape");
  assert.deepEqual(await snapshot(),initial);
  const sizes=await page.locator(".node-name:not(.is-thinned)").evaluateAll(es=>es.map(e=>Number.parseFloat(getComputedStyle(e).fontSize)*new DOMMatrix(getComputedStyle(document.querySelector("#world")).transform).a));
  assert.ok(sizes.length>10);assert.ok(sizes.every(size=>size>=10.95));
  await chooseCast(page,"iori");
  await page.locator("#expand-dossier").click();
  await page.locator(".map-evidence-link").first().click();
  const pin=await page.locator("#relation").getAttribute("data-id");
  assert.ok(await page.locator("#map-evidence #relation.is-inline").count());
  await page.locator("#legend summary").first().click();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#legend").evaluate(e=>e.open),false);
  assert.equal(await page.locator("#relation").getAttribute("data-id"),pin);
  await page.keyboard.press("Escape");assert.equal(await page.locator("#relation").isVisible(),false);
  assert.equal(await page.locator("#map-inspector").isVisible(),true);
  await page.locator("#return-cast").click();assert.equal(await page.locator("#cast").isVisible(),true);
  await page.keyboard.press("Escape");assert.equal(await page.locator("#map-inspector").isVisible(),true);
  await page.locator("#mobile-context").selectOption("dlc1");
  await page.locator("#cast-toggle").click();
  await page.locator("#championship-outcomes summary").click();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#championship-outcomes").evaluate(e=>e.open),false);
  assert.equal(await page.locator("#cast").isVisible(),true);
  assert.deepEqual(problems,[]);await context.close();
});


test("Legend About exposes all five research references without external page requests",async()=>{
  const {context,page,problems}=await open();
  await page.locator("#legend > summary").click();
  await page.locator("#legend .atlas-legend-method > summary").click();
  const links=page.locator("#atlas-references a");
  assert.equal(await links.count(),5);
  assert.deepEqual(await links.evaluateAll(es=>es.map(e=>e.getAttribute("href"))),[
    "https://mathbeveridge.github.io/publication/2016-network-of-thrones",
    "https://doi.org/10.1002/spe.4380211102","https://doi.org/10.1371/journal.pone.0098679",
    "https://arxiv.org/abs/2505.24553","https://arxiv.org/abs/2507.04852"]);
  assert.ok(await links.evaluateAll(es=>es.every(e=>e.target==="_blank"&&e.rel.includes("noopener")&&e.rel.includes("noreferrer"))));
  assert.match(await page.locator("#atlas-references").innerText(),/not the adopted solver/);
  assert.deepEqual(problems,[]);await context.close();
});


test("default spoiler protection preserves the Shared Story graph while masking identity and evidence surfaces",async()=>{
  const {context,page,problems}=await open({spoilerSafe:true});
  const rendered=()=>page.evaluate(()=>[document.body.innerText,...document.querySelectorAll("*")].flatMap(e=>typeof e==="string"?[e]:["aria-label","aria-description","title","alt","data-id","data-a","data-b","data-person","data-edge","data-record","data-dyad","href","src"].map(a=>e.getAttribute(a)||"")).join("\n"));
  const forbidden=/Yamato Takeru|Ototachibana|ototachibana|Raikou|Ushi Gozen|ushi-gozen|Hieda-no-Are|Kouga Saburou|Zhou Yu|Jeanne d.Arc|Kiso Yoshinaka|Samson|Arjuna|C[úu] Chulainn|Tamamo Aria|Circe|Li Shuwen|Gilgamesh|Ibuki-Douji|Munenori|Zhao Yun|Kishimojin|Yagyu Sword Chronicles|Bailong and the Crimson Demon|Entreat the Darkness|Spouses in life|Possession|Tends his poison|Makeshift contract|Rogue Ruler/i;
  assert.equal(await page.locator("#spoiler-toggle").getAttribute("aria-pressed"),"true");
  assert.equal(await page.locator("#mobile-context option").count(),1);
  assert.equal(await page.locator("#routes input").count(),1);
  assert.equal((await drawn(page)).length,57);
  assert.ok((await drawn(page)).every(id=>id.startsWith("safe-record-")));
  assert.equal(await page.locator(".node-face img,.cast-face img").count(),0);
  const hiddenNodes=page.locator('.node[data-id^="hidden-character"]');
  assert.ok(await hiddenNodes.count()>0);
  assert.ok(await hiddenNodes.evaluateAll(es=>es.every(e=>e.querySelector(".node-name").hidden&&e.querySelector(".node-name").textContent===""&&/^Hidden character/.test(e.getAttribute("aria-label"))&&!e.hasAttribute("title"))));
  await page.locator("#cast-toggle").click();
  assert.equal(await page.locator(".cast-node").count(),39);
  assert.ok(await page.locator('.cast-node[data-id^="hidden-character"] .is-obscured').count()>0);
  assert.equal(await page.locator('.cast-node[data-id^="hidden-character"] .cast-mark').count(),0);
  await page.locator("#cast-search").fill("Ototachibana");
  assert.equal(await page.locator("#cast-count").innerText(),"0");
  await page.locator("#cast-search").fill("Yamato Takeru");
  assert.equal(await page.locator("#cast-count").innerText(),"0");
  await page.locator("#clear-cast-search").click();
  assert.equal(await page.locator('.cast-node[data-id="class-saber"] .cast-name').innerText(),"Saber");
  assert.equal(await page.locator('.cast-node[data-id="rogue-saber"] .cast-name').innerText(),"Rogue Saber");
  await page.locator('.cast-node[data-id^="hidden-character"]').first().click();
  assert.match(await page.locator("#map-inspector-name").innerText(),/^Hidden character/);
  assert.ok(await page.locator("#map-portrait.is-obscured").count());
  assert.ok(await page.locator("#map-evidence .map-evidence-link").count()>0);
  assert.ok(await page.locator("#map-evidence .map-record-label").evaluateAll(es=>es.every(e=>e.textContent==="Details withheld")));
  await page.locator("#map-evidence .map-evidence-link").first().click();
  assert.match(await page.locator("#relation").innerText(),/concealed by spoiler protection/);
  assert.equal(await page.locator("#relation a").count(),0);
  await page.keyboard.press("Escape");
  await page.locator("#return-cast").click();
  await page.locator("#cast-bank [data-id=iori]").click();
  await page.locator(".map-evidence-link").first().click();
  assert.match(await page.locator("#relation").innerText(),/Introductory/);
  assert.equal(await page.locator("#relation a").count(),0);
  await page.locator("#legend > summary").click();
  await page.locator("#legend .atlas-legend-method > summary").click();
  assert.match(await page.locator("#legend .atlas-panel").innerText(),/display protection, not a security boundary/);
  assert.doesNotMatch(await rendered(),forbidden);
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("#relation").isVisible(),"dismiss legend without dismissing safe evidence");
  await page.locator("#portraits > summary").click();
  assert.equal(await page.locator("#pick-game").isVisible(),true);
  assert.equal(await page.locator("#pick-image").isVisible(),false);
  assert.match(await page.locator("#portrait-safe-note").innerText(),/stay hidden/);
  assert.equal(await page.locator(".node-face img,.cast-face img").count(),0);
  assert.doesNotMatch(await rendered(),forbidden);
  assert.deepEqual(problems,[]);await context.close();
});

test("spoiler disclosure requires confirmation, persists, preserves the full graph and returns to a clean protected visit",async()=>{
  const {context,page,problems}=await open({spoilerSafe:true});
  await page.locator("#spoiler-toggle").click();
  assert.ok(await page.locator("#spoiler-confirm").isVisible());
  await page.keyboard.press("Escape");assert.equal(await page.locator("#spoiler-confirm").isVisible(),false);
  assert.equal((await drawn(page)).length,57);
  await page.locator("#spoiler-toggle").click();
  await page.locator("#spoiler-cancel").click();
  assert.equal(await page.locator("#spoiler-toggle").getAttribute("aria-pressed"),"true");
  await Promise.all([page.waitForNavigation(),page.locator("#spoiler-toggle").click().then(()=>page.locator("#spoiler-reveal").click())]);
  await page.locator("#nodes .node").first().waitFor();
  assert.equal(await page.locator("#spoiler-toggle").getAttribute("aria-pressed"),"false");
  assert.deepEqual(await drawn(page),inScope(RELATIONSHIPS,"").map(e=>e.id).sort());
  await page.reload();await page.locator("#nodes .node").first().waitFor();
  assert.equal(await page.locator("#spoiler-toggle").getAttribute("aria-pressed"),"false");
  await chooseCast(page,"ototachibana");
  assert.match(await page.locator("#map-inspector-name").innerText(),/Ototachibana/);
  await page.locator('#routes input[value="darkness"]').check();
  await Promise.all([page.waitForNavigation(),page.locator("#spoiler-toggle").click()]);
  await page.locator("#nodes .node").first().waitFor();
  assert.equal(await page.locator("#spoiler-toggle").getAttribute("aria-pressed"),"true");
  assert.equal(await page.locator("#map-inspector").isVisible(),false);
  assert.equal(await page.locator("#relation").isVisible(),false);
  assert.equal(await page.locator("#mobile-context option").count(),1);
  assert.equal(await page.locator('[data-id="ototachibana"]').count(),0);
  await page.reload();await page.locator("#nodes .node").first().waitFor();
  assert.equal(await page.locator("#spoiler-toggle").getAttribute("aria-pressed"),"true");
  assert.deepEqual(problems,[]);await context.close();
});

test("spoiler-safe mobile and First Light/Last Light keep the reveal control accessible",async()=>{
  for (const colorScheme of ["light","dark"]){
    const {context,page,problems}=await open({spoilerSafe:true,viewport:{width:320,height:568},colorScheme,isMobile:true,hasTouch:true});
    assert.equal(await page.locator("#spoiler-toggle").isVisible(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight-innerHeight),0);
    await page.locator("#spoiler-toggle").tap();
    assert.ok(await page.locator("#spoiler-confirm").isVisible());
    const bounds=await page.locator("#spoiler-confirm").boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=320&&bounds.y>=0&&bounds.y+bounds.height<=568);
    await page.locator("#spoiler-cancel").tap();
    await page.locator("#cast-toggle").tap();
    assert.equal(await page.locator(".cast-node[data-id^=hidden-character] .is-obscured").first().isVisible(),true);
    assert.equal(await page.locator(".cast-face img").count(),0);
    assert.deepEqual(problems,[]);await context.close();
  }
});


test("protected visits suppress automatic site release notes and never decode a saved hidden portrait",async()=>{
  const {context,page,problems}=await open();
  // Store a synthetic image under a real withheld character ID using the
  // existing private portrait store; never use extracted game imagery.
  await page.evaluate(async()=>{
    const canvas=document.createElement("canvas");canvas.width=canvas.height=32;
    canvas.getContext("2d").fillRect(0,0,32,32);
    const blob=await new Promise(done=>canvas.toBlob(done));
    const db=await new Promise((resolve,reject)=>{const req=indexedDB.open("eigetsu-atlas",1);req.onsuccess=()=>resolve(req.result);req.onerror=reject;});
    await new Promise((resolve,reject)=>{const tx=db.transaction("portraits","readwrite");const store=tx.objectStore("portraits");store.put(blob,"ototachibana");store.put(blob,"game/ototachibana");store.put(blob,"game/iori");store.put(blob,"class-saber");store.put(blob,"takeru");tx.oncomplete=resolve;tx.onerror=reject;});
    db.close();
  });
  await page.reload();await page.locator('#nodes [data-id="ototachibana"] img').waitFor();
  await page.evaluate(()=>{localStorage.setItem("eigetsu-theme","dark");localStorage.setItem("eigetsu-website-release","unseen-release");});
  await Promise.all([page.waitForNavigation(),page.locator("#spoiler-toggle").click()]);
  await page.locator("#nodes .node").first().waitFor();
  await page.waitForTimeout(200);
  assert.equal(await page.locator(".eigetsu-release-dialog").count(),0);
  assert.equal(await page.locator("[data-eigetsu-whats-new]").isVisible(),false);
  await page.locator('#nodes [data-id="iori"] img').waitFor();
  assert.equal(await page.locator(".node-face img,.cast-face img").count(),2);
  assert.equal(await page.locator('[data-id="class-saber"] img').count(),0);
  assert.equal(await page.locator('[data-id="ototachibana"]').count(),0);
  // Set the release marker back to the current ID prior to revealing to
  // isolate portrait restoration from the separately tested release popup.
  await page.evaluate(()=>localStorage.setItem("eigetsu-website-release",window.EIGETSU_RELEASES[0].id));
  await page.locator("#spoiler-toggle").click();
  await Promise.all([page.waitForNavigation(),page.locator("#spoiler-reveal").click()]);
  await page.locator('#nodes [data-id="ototachibana"] img').waitFor();
  assert.equal(await page.locator('#cast-bank [data-id="ototachibana"] img').count(),1);
  assert.deepEqual(problems,[]);await context.close();
});


test("revealed and protected Shared Story have identical node geometry and edge paths at matched viewports",async()=>{
  for(const viewport of [{width:1440,height:900},{width:1920,height:1080},{width:2560,height:1440},{width:390,height:844},{width:320,height:568},{width:844,height:390},{width:1020,height:470},{width:601,height:390},{width:844,height:390,touch:true}]){
    const {touch=false,...size}=viewport;
    const {context,page,problems}=await open({spoilerSafe:true,viewport:size,hasTouch:touch});
    const snapshot=async protectedMode=>page.evaluate(async()=>{
      const safe=(await import("../atlas/atlas-spoilers.js")).createSpoilerSafeCatalogue();
      const inverseChars=new Map([...safe.geometry.characterIds].map(([raw,id])=>[id,raw]));
      const inverseEdges=new Map([...safe.geometry.recordIds].map(([raw,id])=>[id,raw]));
      const shownProtected=document.documentElement.classList.contains("atlas-spoiler-safe");
      const chars=shownProtected?id=>inverseChars.get(id):id=>id;
      const links=shownProtected?id=>inverseEdges.get(id):id=>id;
      const rect=selector=>{const {x,y,width,height}=document.querySelector(selector).getBoundingClientRect();return [x,y,width,height];};
      return {stage:rect("#stage"),scopeToolbar:rect(".atlas-routes"),
        nodes:[...document.querySelectorAll("#nodes .node")].map(n=>[chars(n.dataset.id),n.style.transform,n.style.getPropertyValue("--map-diameter")]).sort(),
        edges:[...document.querySelectorAll("#edges .edge:not([hidden])")].map(e=>[links(e.dataset.id),chars(e.dataset.a),chars(e.dataset.b),e.querySelector(".edge-line").getAttribute("d")]).sort(),
        camera:document.querySelector("#world").style.transform};
    });
    const protectedGraph=await snapshot(true);
    assert.equal(protectedGraph.nodes.length,35);assert.equal(protectedGraph.edges.length,57);
    assert.equal(await page.locator('.edge.is-protected:not([hidden])').count(),47);
    assert.ok(await page.locator('#nodes .node[data-id^="hidden-character"] .is-obscured').count()>0);
    await page.locator("#spoiler-toggle").click();
    await Promise.all([page.waitForNavigation(),page.locator("#spoiler-reveal").click()]);
    await page.locator("#nodes .node").first().waitFor();
    const fullGraph=await snapshot(false);
    assert.deepEqual(protectedGraph,fullGraph,"same stage, camera, positions, degree radii, edge endpoints and paths at "+viewport.width);
    assert.deepEqual(problems,[]);await context.close();
  }
});

test("faction badges attach only to seven verified class connectors, and Keian tags are optional and scoped",async()=>{
  const {context,page,problems}=await open({viewport:{width:1920,height:1080}});
  assert.equal(await page.locator("#connector-labels .faction-label").count(),7);
  const labels=await page.locator("#connector-labels .faction-label").allTextContents();
  assert.deepEqual(labels.sort(),["Archer","Assassin","Berserker ≈","Caster","Lancer","Rider","Saber"]);
  assert.ok(await page.locator("#connector-labels .faction-label:visible").count()>=6);
  await page.locator('#routes input[value="light"]').check();
  assert.match(await page.locator("#aggregate-note").innerText(),/9 ending-specific records · 57 shared records. 5 new pairs, 4 existing pairs with added records/);
  assert.equal(await page.locator("#context-key").isVisible(),true);
  await page.locator('#routes input[value="dlc1"]').check();
  assert.equal(await page.locator("#outcome-tags").isVisible(),true);
  assert.equal(await page.locator(".outcome-label:visible").count(),0);
  const before=await drawn(page);
  await page.locator("#outcome-tags").check();
  assert.ok(await page.locator(".outcome-label:visible").count()>0);
  assert.deepEqual(await drawn(page),before);
  await page.locator('[data-faction="keian-caster"].championship-chip').click();
  assert.deepEqual(await drawn(page),before);
  assert.match(await page.locator("#championship-description").innerText(),/special/i);
  assert.deepEqual(problems,[]);await context.close();
});
test("spoiler-protected edge hover stays silent and pinned evidence is generic; all classes stay searchable",async()=>{
  const {context,page,problems}=await open({spoilerSafe:true});
  await openCast(page);
  for(const [name,count] of [["Arjuna","0"],["Rogue Archer","1"],["Tamamo Aria","0"],["Rogue Rider","1"],["Circe","0"],["Rogue Caster","1"]]){
    await page.locator("#cast-search").fill(name);
    assert.equal(await page.locator("#cast-count").innerText(),count,name);
  }
  await page.locator("#clear-cast-search").click();
  await page.locator("#cast-close").click();
  const id=await page.locator("#edges .edge.is-protected:not([hidden])").first().getAttribute("data-id");
  const spot=await onLine(page,id);
  await page.mouse.move(...spot);
  assert.equal(await page.locator("#relation").isVisible(),false);
  await page.locator('#nodes .node[data-id^="hidden-character"]').first().focus();
  await page.keyboard.press("Enter");await page.keyboard.press("i");
  assert.match(await page.locator("#relation").innerText(),/Protected relationship/);
  assert.doesNotMatch(await page.locator("#relation").innerText(),/Hidden character/);
  assert.deepEqual(problems,[]);await context.close();
});
test("small-viewport node captions avoid other portrait discs and reveal by zoom or focus",async()=>{
  for(const viewport of [{width:320,height:568},{width:844,height:390}]){
    const {context,page,problems}=await open({viewport});
    const overlaps=await page.evaluate(()=>{
      const entries=[...document.querySelectorAll("#nodes .node")];
      let n=0;
      for(const entry of entries){
        const label=entry.querySelector(".node-name"),b=label.getBoundingClientRect();
        if(label.hidden||getComputedStyle(label).visibility==="hidden")continue;
        for(const other of entries){
          if(entry===other)continue;
          const f=other.querySelector(".node-face").getBoundingClientRect(),r=f.width/2,x=f.left+r,y=f.top+r;
          if(Math.hypot(Math.max(b.left-x,0,x-b.right),Math.max(b.top-y,0,y-b.bottom))<r-0.5)n++;
        }
      }
      return n;
    });
    assert.equal(overlaps,0,JSON.stringify(viewport));
    const hidden=page.locator("#nodes .node:has(.node-name.is-thinned)").first();
    if(await hidden.count()){
      const id=await hidden.getAttribute("data-id");await node(page,id).focus();assert.equal(await node(page,id).locator(".node-name").evaluate(e=>getComputedStyle(e).visibility),"visible");
    }
    assert.deepEqual(problems,[]);await context.close();
  }
});

test("connector tags are legible in both themes during graph focus and outcome emphasis",async()=>{
  for(const colorScheme of ["light","dark"]){
    const {context,page,problems}=await open({viewport:{width:1920,height:1080},colorScheme});
    assert.equal(await page.locator("html").getAttribute("data-eigetsu-theme"),colorScheme==="dark"?"last-light":"first-light");
    const contrast=()=>page.evaluate(()=>{
      const parse=color=>color.match(/[\d.]+/g).slice(0,3).map(Number);
      const luminance=color=>parse(color).map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
      return [...document.querySelectorAll('.connector-label:not([hidden])')].map(tag=>{
        const style=getComputedStyle(tag),text=luminance(style.color),bg=luminance(style.backgroundColor);
        return {label:tag.textContent,ratio:(Math.max(text,bg)+.05)/(Math.min(text,bg)+.05),opacity:style.opacity,background:style.backgroundColor};
      });
    });
    async function check(){const tags=await contrast();assert.ok(tags.length>0);for(const tag of tags){assert.equal(tag.opacity,'1',`${colorScheme} ${tag.label} foreground must remain opaque`);assert.match(tag.background,/^rgb\(/);assert.ok(tag.ratio>=4.5,`${colorScheme} ${tag.label}: ${tag.ratio}`);}}
    await check();
    await node(page,'iori').focus();await check();
    await page.locator('#routes input[value="dlc1"]').check();await page.locator('#outcome-tags').check();
    await check();
    await page.locator('[data-faction="keian-caster"].championship-chip').click();
    assert.ok(await page.locator(".outcome-label.is-context-muted:not([hidden])").count()>0);await check();
    assert.deepEqual(problems,[]);await context.close();
  }
});
