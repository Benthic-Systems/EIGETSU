#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Render a contact sheet of the heaviest models in an extracted game folder by
// driving the real asset viewer (and its WebGL renderer) in headless Chromium.
//
//   node tools/model-sheet.mjs --csv models.csv --extraction <payloads folder> \
//     [--limit 200] [--out %TEMP%/opencode/model-sheet] [--grid 4] [--tile 256]
//
// The CSV is the model inventory (rank,sha256,archive,copies,size,submeshes,
// verts,tris,materials,bones). Models are matched to extracted payloads by
// byte size and SHA-256, so nothing is guessed from file names alone.
//
// The whole extraction is exposed to the viewer as loose files: G1M models,
// G1T textures plus the KTID/kidsobjdb databases the existing automatic
// texture-linking chain reads. The paths are handed to the browser's own file
// input, so payloads are read in place and never copied; every sheet, tile and
// index goes to --out, never into the repository.

import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP, findChromium, launchChromium, waitFor} from "./browser-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEWER = path.resolve(HERE, "..");
const FONTS = path.resolve(VIEWER, "..", "..", "website", "fonts");

// Payloads the sheet needs from the extraction. Motion, shader and effect
// files are left out so the viewer's loose-file index stays under its limit.
const WANTED = new Set(["g1m", "g1t", "ktid", "kidsobjdb"]);

const CONTENT_TYPES = new Map([
  ["index.html", "text/html; charset=utf-8"], ["style.css", "text/css; charset=utf-8"],
  ...["app.js", "formats.js", "materials.js", "autolink.js", "ramp.js", "joints.js", "motion.js", "g2a.js",
    "g1a.js", "g1s.js", "g1e.js", "texinfo.js", "mtl.js", "motion-discovery.js", "renderer.js", "skeleton.js",
    "demo.js", "obj.js", "export-gltf.js", "export-dae.js", "export-fbx.js", "png.js", "catalog.js", "fdata.js",
    "fdata-worker.js", "folder-store.js", "library-query.js"].map(name => [name, "text/javascript; charset=utf-8"]),
  ...["CormorantGaramond-Regular.ttf", "CormorantGaramond-Bold.ttf", "Inter-Regular.ttf", "Inter-Bold.ttf"]
    .map(name => ["fonts/" + name, "font/ttf"])
]);

function usage() {
  return [
    "Usage: node tools/model-sheet.mjs --csv <models.csv> --extraction <payloads> [options]",
    "",
    "  --limit <n>           models to render from the top of the ranking (default 200)",
    "  --out <dir>           output directory (default %TEMP%/opencode/model-sheet)",
    "  --grid <n>            tiles per sheet edge (default 4, so 16 per sheet)",
    "  --tile <px>           tile edge in pixels (default 256)",
    "  --timeout <ms>        per-model open/render timeout (default 30000)",
    "  --autolink-timeout <ms>  texture-linking timeout per model (default 240000)",
    "",
    "CHROMIUM_PATH selects a browser when the default search finds none."
  ].join("\n");
}

function parseArgs(argv) {
  const options = {
    csv: process.env.MODEL_SHEET_CSV ?? null,
    extraction: process.env.MODEL_SHEET_EXTRACTION ?? null,
    limit: 200,
    out: path.join(os.tmpdir(), "opencode", "model-sheet"),
    grid: 4,
    tile: 256,
    timeout: 30000,
    autolinkTimeout: 240000
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i], value = () => argv[++i] ?? "";
    if (arg === "--csv") options.csv = value();
    else if (arg === "--extraction") options.extraction = value();
    else if (arg === "--limit" || arg === "--n") options.limit = Number(value());
    else if (arg === "--out") options.out = path.resolve(value());
    else if (arg === "--grid") options.grid = Number(value());
    else if (arg === "--tile") options.tile = Number(value());
    else if (arg === "--timeout") options.timeout = Number(value());
    else if (arg === "--autolink-timeout") options.autolinkTimeout = Number(value());
    else if (arg === "--help" || arg === "-h") { options.help = true; return options; }
    else throw new Error("Unknown argument: " + arg);
  }
  for (const key of ["limit", "grid", "tile", "timeout", "autolinkTimeout"]) {
    if (!Number.isSafeInteger(options[key]) || options[key] <= 0) throw new Error("--" + key + " must be a positive integer.");
  }
  if (!options.help && !options.csv) throw new Error("Missing --csv.\n\n" + usage());
  if (!options.help && !options.extraction) throw new Error("Missing --extraction.\n\n" + usage());
  return options;
}

function parseModels(text) {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(",");
  return lines.slice(1).filter(Boolean).map(line => {
    const values = line.split(","), row = {};
    header.forEach((name, index) => { row[name] = values[index]; });
    for (const key of ["rank", "size", "submeshes", "verts", "tris", "materials", "bones"]) row[key] = Number(row[key]);
    return row;
  });
}

async function* walk(dir) {
  for (const entry of await readdir(dir, {withFileTypes:true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

const toPosix = value => value.split(path.sep).join("/");

// Resolve one inventory row to an extracted payload by exact byte size, then
// confirm the SHA-256 so same-sized models cannot be confused.
async function resolvePayload(row, g1mBySize, hashCache, extraction) {
  const candidates = g1mBySize.get(row.size) ?? [];
  for (const relative of candidates) {
    let digest = hashCache.get(relative);
    if (!digest) {
      digest = createHash("sha256").update(await readFile(path.join(extraction, relative))).digest("hex");
      hashCache.set(relative, digest);
    }
    if (digest === row.sha256) return relative;
  }
  return null;
}

function safeJoin(root, relative) {
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) throw new Error("Path escapes its root: " + relative);
  return resolved;
}

function createViewerServer({out}) {
  return createServer(async (req, res) => {
    try {
      if (req.method !== "GET") { res.writeHead(405).end(); return; }
      const pathname = new URL(req.url, "http://127.0.0.1").pathname;
      if (pathname.startsWith("/out/")) {
        const file = safeJoin(out, decodeURIComponent(pathname.slice(5)));
        res.writeHead(200, {"Content-Type":path.extname(file) === ".png" ? "image/png" : "application/octet-stream", "Cache-Control":"no-store"})
          .end(await readFile(file));
        return;
      }
      const name = pathname.slice(1) || "index.html";
      if (!CONTENT_TYPES.has(name)) { res.writeHead(404).end(); return; }
      const file = name.startsWith("fonts/") ? path.join(FONTS, name.slice(6)) : path.join(VIEWER, "src", name);
      res.writeHead(200, {"Content-Type":CONTENT_TYPES.get(name), "Cache-Control":"no-store"}).end(await readFile(file));
    } catch (error) {
      res.writeHead(error?.code === "ENOENT" ? 404 : 500).end();
    }
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { console.log(usage()); return; }
  const started = Date.now();
  const extraction = path.resolve(options.extraction);
  const out = options.out;

  await mkdir(path.join(out, "tiles"), {recursive:true});
  for (const name of await readdir(out)) if (/^sheet-\d+\.png$/.test(name)) await rm(path.join(out, name));

  console.log("Scanning " + extraction + " …");
  const g1mBySize = new Map();
  const textures = [];
  let payloadFiles = 0;
  for await (const absolute of walk(extraction)) {
    const ext = path.extname(absolute).slice(1).toLowerCase();
    if (!WANTED.has(ext)) continue;
    const relative = toPosix(path.relative(extraction, absolute));
    const size = (await stat(absolute)).size;
    payloadFiles++;
    if (ext === "g1m") {
      if (!g1mBySize.has(size)) g1mBySize.set(size, []);
      g1mBySize.get(size).push(relative);
    } else textures.push({name:path.posix.basename(relative), path:relative, size});
  }

  const rows = parseModels(await readFile(options.csv, "utf8"));
  rows.sort((a, b) => b.tris - a.tris || a.rank - b.rank);
  const models = rows.slice(0, options.limit).map(row => ({...row, payload:null, resolveError:null}));
  const hashCache = new Map();
  for (const model of models) {
    try {
      model.payload = await resolvePayload(model, g1mBySize, hashCache, extraction);
      if (!model.payload) model.resolveError = "No extracted G1M matches size " + model.size + " and SHA-256.";
    } catch (error) {
      model.resolveError = String(error?.message || error);
    }
  }
  const resolved = models.filter(model => model.payload);
  console.log("Resolved " + resolved.length + " of " + models.length + " models (" + payloadFiles + " payload files indexed).");

  const listing = [], seen = new Set();
  const add = (relative, size) => {
    if (seen.has(relative)) return;
    seen.add(relative);
    listing.push({name:path.posix.basename(relative), path:relative, size});
  };
  for (const model of resolved) add(model.payload, model.size);
  for (const texture of textures) add(texture.path, texture.size);

  const server = createViewerServer({out});
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const origin = "http://127.0.0.1:" + server.address().port;

  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-model-sheet-"));
  let launched = null, cdp = null;
  const tiles = new Map();
  const results = [];
  try {
    launched = await launchChromium(executable, profile);
    cdp = await connectCDP(launched.endpoint);
    const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
    const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
    const send = (method, params) => cdp.call(method, params, sessionId);
    const evaluate = async expression => {
      const response = await send("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
      if (response.exceptionDetails) {
        throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
      }
      return response.result.value;
    };

    await send("Page.enable");
    await send("Runtime.enable");
    const side = 768;
    await send("Emulation.setDeviceMetricsOverride", {width:side, height:side, deviceScaleFactor:1, mobile:false});
    const navigation = await send("Page.navigate", {url:origin + "/"});
    if (navigation.errorText) throw new Error(navigation.errorText);
    await waitFor(async () => {
      try { return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed") === "true"'); }
      catch { return false; }
    }, "viewer initialization");

    // Keep the model canvas as the whole frame: fixed positioning removes the
    // surrounding library and inspector from the screenshot without changing
    // the renderer, which sizes itself from the canvas client rect.
    await evaluate(`(()=>{
      const style = document.createElement("style");
      style.textContent = "html,body{background:#101418!important;overflow:hidden!important}" +
        "#model-canvas{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;display:block!important;background:#101418!important;z-index:2147483647!important}";
      document.head.append(style);
      return true;
    })()`);

    // Surface async failures from the viewer while the folder is indexed.
    await evaluate('(()=>{window.__sheetErrors=[];addEventListener("error",e=>window.__sheetErrors.push(String(e.message||e.error)));addEventListener("unhandledrejection",e=>window.__sheetErrors.push("rejection: "+String(e.reason?.stack||e.reason)));return true;})()');

    // Hand the extraction to the viewer's own folder input as real file
    // paths. The browser reads payloads from disk on demand, exactly like a
    // user picking the folder, and the app's change handler indexes them.
    // webkitdirectory makes Chromium ignore programmatic file lists, and the
    // change handler does not depend on it, so the harness drops it first.
    await evaluate('document.querySelector("#folder-input").removeAttribute("webkitdirectory"); true');
    const input = await send("Runtime.evaluate", {expression:'document.querySelector("#folder-input")'});
    await send("DOM.setFileInputFiles", {files:listing.map(item => path.join(extraction, item.path)), objectId:input.result.objectId});
    await waitFor(() => evaluate('document.querySelector("#folder-input").files.length === 0'), "folder input dispatch", 30000);
    console.log("Handed " + listing.length + " files to the viewer folder index.");
    try {
      await waitFor(() => evaluate('document.querySelector("#folder-status").textContent.includes("Found ")'), "folder index", 180000);
    } catch (error) {
      const state = await evaluate('({folder:document.querySelector("#folder-status").textContent, notice:document.querySelector("#notice").textContent, count:document.querySelector("#library-count").textContent, errors:window.__sheetErrors})');
      throw new Error(error.message + " " + JSON.stringify(state));
    }

    const perModel = async (model, index) => {
      const name = path.posix.basename(model.payload);
      const record = {rank:model.rank, sha256:model.sha256, archive:model.archive, tris:model.tris,
        verts:model.verts, submeshes:model.submeshes, materials:model.materials, file:model.payload};
      const began = Date.now();
      const selected = await evaluate(`(()=>{
        if (document.querySelector("#folder-tab").getAttribute("aria-pressed") !== "true") document.querySelector("#folder-tab").click();
        const input = document.querySelector("#search");
        input.value = ${JSON.stringify(name)};
        input.dispatchEvent(new Event("input"));
        const row = [...document.querySelectorAll(".asset-row")].find(button => button.title.includes(${JSON.stringify(name)}));
        if (!row) return false;
        row.click();
        return true;
      })()`);
      if (!selected) throw new Error("The folder index did not list " + name + ".");
      await waitFor(async () => {
        const state = await evaluate(`({
          title: document.querySelector("#asset-title").textContent,
          folder: document.querySelector("#folder-status").textContent
        })`);
        if (state.title === name) return true;
        if (state.folder.startsWith("Could not open ")) throw new Error(state.folder);
        return false;
      }, "open " + name, options.timeout);
      let linking = "";
      try {
        linking = await waitFor(async () => {
          const status = await evaluate('(()=>{const el=document.querySelector("#autolink-status");return {text:el.textContent, state:el.dataset.state||""};})()');
          if (status.state === "busy" || status.text.endsWith("…")) return false;
          return status.text || "no autolink status";
        }, "texture linking for " + name, options.autolinkTimeout);
      } catch (error) {
        linking = "timed out: " + error.message;
        record.linkingTimedOut = true;
      }
      record.linking = linking;
      record.linkedTextures = Number(/Linked (\d+) texture/.exec(linking)?.[1] ?? 0);

      await evaluate('(()=>{const grid=document.querySelector("#grid-button");if(grid.getAttribute("aria-pressed")==="true")grid.click();document.querySelector("#fit").click();return true;})()');
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))');

      const viewError = await evaluate('document.querySelector("#view-error").hidden ? "" : document.querySelector("#view-error").textContent');
      if (viewError) throw new Error("Renderer error: " + viewError);

      const shot = await send("Page.captureScreenshot", {
        format:"png",
        clip:{x:0, y:0, width:side, height:side, scale:options.tile / side},
        captureBeyondViewport:false
      });
      const tile = String(index + 1).padStart(3, "0") + "-" + model.sha256.slice(0, 8) + ".png";
      await writeFile(path.join(out, "tiles", tile), Buffer.from(shot.data, "base64"));
      tiles.set(index, tile);
      record.tile = tile;
      record.elapsed = Date.now() - began;
      record.status = record.linkingTimedOut ? "rendered (linking timed out)" : "rendered";
      return record;
    };

    for (let index = 0; index < models.length; index++) {
      const model = models[index];
      if (!model.payload) {
        results.push({rank:model.rank, sha256:model.sha256, archive:model.archive, tris:model.tris,
          verts:model.verts, submeshes:model.submeshes, materials:model.materials, status:"missing", error:model.resolveError});
        console.log("[" + (index + 1) + "/" + models.length + "] rank " + model.rank + " missing: " + model.resolveError);
        continue;
      }
      try {
        const record = await perModel(model, index);
        results.push(record);
        console.log("[" + (index + 1) + "/" + models.length + "] rank " + model.rank + " " + record.status +
          " · " + record.linkedTextures + " textures · " + record.elapsed + " ms");
      } catch (error) {
        results.push({rank:model.rank, sha256:model.sha256, archive:model.archive, tris:model.tris,
          verts:model.verts, submeshes:model.submeshes, materials:model.materials, status:"failed",
          error:String(error?.message || error)});
        console.log("[" + (index + 1) + "/" + models.length + "] rank " + model.rank + " FAILED: " + error.message);
      } finally {
        try {
          await evaluate('document.querySelector("#clear").click(); true');
          await waitFor(() => evaluate('document.querySelector("#clear").disabled'), "session clear", 15000);
          await waitFor(async () => !(await evaluate('document.querySelector("#folder-status").textContent')).startsWith("Opening "), "folder settle", 15000);
        } catch {}
      }
    }

    const cell = options.grid * options.grid;
    const sheetFiles = [];
    for (let sheet = 0, from = 0; from < results.length; sheet++, from += cell) {
      const batch = results.slice(from, from + cell).map((record, offset) => {
        const index = from + offset;
        return {
          src: tiles.has(index) ? "/out/tiles/" + tiles.get(index) : null,
          label1: "#" + String(index + 1).padStart(3, "0") + " · rank " + record.rank + " · " + record.tris.toLocaleString("en-US") + " tris",
          label2: (record.archive ?? "") + " · " + (record.sha256 ?? "").slice(0, 8)
        };
      });
      const dataUrl = await evaluate(`(async()=>{
        const tiles = ${JSON.stringify(batch)};
        const tile = ${options.tile}, pad = 10, caption = 36, cols = ${options.grid};
        const rows = Math.ceil(tiles.length / cols);
        const canvas = document.createElement("canvas");
        canvas.width = cols * tile + (cols + 1) * pad;
        canvas.height = rows * (tile + caption) + (rows + 1) * pad;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#101418"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < tiles.length; i++) {
          const x = pad + (i % cols) * (tile + pad), y = pad + Math.floor(i / cols) * (tile + caption + pad);
          if (tiles[i].src) {
            const image = new Image(); image.src = tiles[i].src; await image.decode();
            ctx.drawImage(image, x, y, tile, tile);
          } else {
            ctx.fillStyle = "#222a33"; ctx.fillRect(x, y, tile, tile);
            ctx.fillStyle = "#ff8f8f"; ctx.font = "12px sans-serif";
            ctx.fillText("not rendered", x + 8, y + tile / 2);
          }
          ctx.fillStyle = "#d8dde3"; ctx.font = "12px sans-serif";
          ctx.fillText(tiles[i].label1.slice(0, 44), x, y + tile + 14);
          ctx.fillStyle = "#8b98a8"; ctx.font = "11px sans-serif";
          ctx.fillText(tiles[i].label2.slice(0, 52), x, y + tile + 29);
        }
        return canvas.toDataURL("image/png");
      })()`);
      const sheetName = "sheet-" + String(sheet + 1).padStart(3, "0") + ".png";
      await writeFile(path.join(out, sheetName), Buffer.from(dataUrl.split(",")[1], "base64"));
      sheetFiles.push(sheetName);
    }

    const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
    const renderedCount = results.filter(record => record.tile).length;
    const index = [
      "<!doctype html>", "<html lang=\"en\"><head><meta charset=\"utf-8\">",
      "<title>EIGETSU model contact sheet</title>",
      "<style>body{font:14px/1.45 system-ui,sans-serif;background:#101418;color:#d8dde3;margin:24px}",
      "table{border-collapse:collapse}th,td{border-bottom:1px solid #2a3340;padding:4px 10px;text-align:left;vertical-align:middle}",
      "th{position:sticky;top:0;background:#101418}img{width:128px;height:128px;object-fit:contain;background:#161c24}",
      ".ok{color:#9fd7a8}.bad{color:#ff9a9a}.warn{color:#e8cf8f}.mono{font-family:ui-monospace,monospace}",
      "h1{font-size:20px}h2{font-size:16px;margin-top:28px}</style></head><body>",
      "<h1>EIGETSU model contact sheet</h1>",
      "<p>" + renderedCount + " of " + results.length + " models rendered · " +
        escapeHtml(path.basename(options.csv)) + " top " + results.length + " by triangles · " +
        new Date().toISOString() + "</p>",
      "<p>Sheets: " + sheetFiles.map(name => '<a href="' + name + '">' + name + "</a>").join(" · ") + "</p>",
      "<table><thead><tr><th>#</th><th>Tile</th><th>Rank</th><th>SHA-256</th><th>Archive</th><th>Triangles</th>",
      "<th>Vertices</th><th>Submeshes</th><th>Materials</th><th>Textures</th><th>Time</th><th>Status</th></tr></thead><tbody>"
    ];
    results.forEach((record, position) => {
      const tile = tiles.get(position);
      const state = record.status.startsWith("rendered") ? (record.linkingTimedOut ? "warn" : "ok") :
        record.status === "missing" ? "warn" : "bad";
      index.push("<tr><td>" + (position + 1) + "</td><td>" +
        (tile ? '<a href="tiles/' + tile + '"><img src="tiles/' + tile + '" alt=""></a>' : "") + "</td><td>" + record.rank +
        "</td><td class=\"mono\">" + escapeHtml((record.sha256 ?? "").slice(0, 16)) + "</td><td class=\"mono\">" +
        escapeHtml(record.archive) + "</td><td>" + (record.tris ?? "") + "</td><td>" + (record.verts ?? "") +
        "</td><td>" + (record.submeshes ?? "") + "</td><td>" + (record.materials ?? "") + "</td><td>" +
        (record.linkedTextures ?? "") + "</td><td>" + (record.elapsed ? record.elapsed + " ms" : "") +
        "</td><td class=\"" + state + "\">" + escapeHtml(record.status) + "</td></tr>");
    });
    index.push("</tbody></table>",
      ...results.filter(record => record.error).map(record =>
        '<p class="bad">rank ' + record.rank + " · " + escapeHtml(record.sha256?.slice(0, 8)) + " · " + escapeHtml(record.error) + "</p>"),
      "</body></html>");
    await writeFile(path.join(out, "index.html"), index.join("\n"));

    const summary = {
      models: results.length,
      rendered: renderedCount,
      failed: results.filter(record => record.status === "failed").length,
      missing: results.filter(record => record.status === "missing").length,
      sheets: sheetFiles.length,
      seconds: Math.round((Date.now() - started) / 100) / 10,
      out
    };
    console.log(JSON.stringify(summary));
  } finally {
    if (cdp) {
      try { await cdp.call("Browser.close"); } catch {}
      cdp.close();
    }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(resolve => setTimeout(resolve, 3000))]);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(profile, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  }
}

main().catch(error => {
  console.error(error?.stack || String(error));
  process.exitCode = 1;
});
