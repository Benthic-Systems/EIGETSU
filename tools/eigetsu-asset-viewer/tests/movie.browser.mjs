// SPDX-License-Identifier: GPL-3.0-only
// Runs against an isolated headless Chromium profile with no external packages.
// A tiny WebM is generated in the browser (canvas.captureStream + MediaRecorder)
// so the real movie.js parser and a real <video> element are exercised without
// embedding any game data.
import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {connectCDP, findChromium, waitFor} from "../tools/browser-harness.mjs";

const movieSource = await readFile(new URL("../src/movie.js", import.meta.url), "utf8");
const page = `<!doctype html><meta charset="utf-8"><title>Movie fixture</title>
<script type="module">
import {classifyMovieHeader,parseWebmHeader} from "./movie.js";
window.classifyMovieHeader=classifyMovieHeader;window.parseWebmHeader=parseWebmHeader;window.ready=true;
</script>`;

test("A generated WebM parses and plays through a blob URL", {timeout:120000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-browser-test-"));
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (req.method !== "GET") { res.writeHead(405).end(); return; }
    if (pathname === "/") { res.writeHead(200, {"Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store"}).end(page); return; }
    if (pathname === "/movie.js") { res.writeHead(200, {"Content-Type":"text/javascript; charset=utf-8", "Cache-Control":"no-store"}).end(movieSource); return; }
    res.writeHead(404).end();
  });
  let browser, cdp, exited, spawnError, stderr = "";
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (browser && browser.exitCode === null && browser.signalCode === null) browser.kill();
    if (exited) await Promise.race([exited, delay(3000, undefined, {ref:false})]);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile);
    const parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-browser-test-")) {
      throw new Error("Refusing to remove an unexpected browser profile path.");
    }
    await rm(actual, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  browser = spawn(executable, [
    "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-component-update", "--disable-default-apps",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "about:blank"
  ], {stdio:["ignore", "ignore", "pipe"], windowsHide:true});
  browser.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-2000); });
  browser.on("error", error => { spawnError = error; });
  exited = new Promise(resolve => { browser.once("exit", resolve); browser.once("error", resolve); });
  const endpoint = await waitFor(async () => {
    if (spawnError) throw spawnError;
    if ((browser.exitCode !== null && browser.exitCode !== 0) || browser.signalCode !== null) {
      throw new Error("Chromium exited before starting: " + stderr);
    }
    try {
      const [port, route] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/);
      return /^\d+$/.test(port) && route?.startsWith("/devtools/browser/") ? "ws://127.0.0.1:" + port + route : false;
    } catch { return false; }
  }, "Chromium debugging endpoint", 20000);
  cdp = await connectCDP(endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
  const send = (method, params) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const response = await send("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
    return response.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  const nav = await send("Page.navigate", {url:"http://127.0.0.1:" + server.address().port + "/"});
  if (nav.errorText) throw new Error(nav.errorText);
  await waitFor(async () => { try { return await evaluate("window.ready === true"); } catch { return false; } }, "movie fixture");

  const result = await evaluate(`(async()=>{
    const canvas=document.createElement("canvas");canvas.width=64;canvas.height=48;
    canvas.style.cssText="position:fixed;left:0;top:0";
    document.body.append(canvas);
    const context=canvas.getContext("2d");
    const draw=t=>{context.fillStyle="hsl("+Math.floor(t/5)%360+",80%,50%)";context.fillRect(0,0,64,48);};
    draw(0);
    if(typeof MediaRecorder!=="function"||!MediaRecorder.isTypeSupported("video/webm"))return {supported:false};
    const stream=canvas.captureStream(30);
    const recorder=new MediaRecorder(stream,{mimeType:"video/webm"});
    const chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    const stopped=new Promise(resolve=>{recorder.onstop=resolve;});
    recorder.start();
    const started=performance.now();
    while(performance.now()-started<1200){draw(performance.now()-started);await new Promise(r=>requestAnimationFrame(r));}
    recorder.requestData();
    recorder.stop();await stopped;
    canvas.remove();
    const blob=new Blob(chunks,{type:"video/webm"});
    const bytes=new Uint8Array(await blob.arrayBuffer());
    const movie=window.classifyMovieHeader(bytes);
    const bin=new File([blob],"movie.bin",{type:"application/octet-stream"});
    const url=URL.createObjectURL(bin.slice(0,bin.size,"video/webm"));
    const video=document.createElement("video");
    video.muted=true;video.src=url;document.body.append(video);
    const loaded=await new Promise(resolve=>{
      video.onloadedmetadata=()=>resolve({ok:true});
      video.onerror=()=>resolve({ok:false,code:video.error?.code,message:video.error?.message});
      setTimeout(()=>resolve({ok:false,code:-1,message:"metadata timeout"}),5000);
    });
    const metadata={width:video.videoWidth,height:video.videoHeight,duration:video.duration};
    let advanced=false;
    if(loaded.ok)try{await video.play();const before=video.currentTime;await new Promise(r=>setTimeout(r,300));advanced=video.currentTime>before;}catch{}
    video.pause();URL.revokeObjectURL(url);video.remove();
    return {supported:true,bytes:bytes.length,chunks:chunks.length,blobSize:blob.size,
      magic:Array.from(bytes.slice(0,4)),movie,metadata,advanced,loaded};
  })()`);
  if (!result.supported) { t.skip("MediaRecorder WebM is not available in this browser"); return; }
  assert.ok(result.bytes > 0, JSON.stringify(result));
  assert.equal(result.movie.container, "webm", JSON.stringify(result.movie));
  assert.equal(result.movie.playable, true);
  assert.equal(result.movie.docType, "webm");
  assert.equal(result.movie.width, 64);
  assert.equal(result.movie.height, 48);
  assert.match(result.movie.codecId ?? "", /V_VP[89]/);
  assert.equal(result.loaded.ok, true, "video load failed: " + JSON.stringify({loaded:result.loaded,magic:result.magic,blobSize:result.blobSize,chunks:result.chunks}));
  assert.equal(result.metadata.width, 64);
  assert.equal(result.metadata.height, 48);
  assert.equal(result.advanced, true, "the video element did not advance during playback");
});