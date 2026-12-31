import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { connectCDP, findChromium, launchChromium, waitFor } from "../../eigetsu-asset-viewer/tools/browser-harness.mjs";

const require = createRequire(import.meta.url);
const { buildNameplateArchive } = require("./nameplate-fixtures.cjs");
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..", "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8" };

function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      let target = path.join(root, decodeURIComponent(url.pathname));
      if (!target.startsWith(root + path.sep) && target !== root) return res.writeHead(403).end();
      const isDirectory = await (await import("node:fs/promises")).stat(target).then(s => s.isDirectory()).catch(() => false);
      if (isDirectory) target = path.join(target, "index.html");
      res.writeHead(200, { "Content-Type": MIME[path.extname(target).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(await readFile(target));
    } catch { if (!res.headersSent) res.writeHead(404); res.end("not found"); }
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function checkEntry(t, entry) {
  const executable = await findChromium();
  const server = await serve(repoRoot);
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-evidence-"));
  let cdp, launched;
  t.after(async () => {
    try { if (cdp) await cdp.call("Browser.close"); } catch {}
    try { if (cdp) cdp.close(); } catch {}
    if (launched?.browser && launched.browser.exitCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(resolve => setTimeout(resolve, 3000))]);
    await new Promise(resolve => server.close(resolve));
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  });
  try {
    launched = await launchChromium(executable, profile, { args: ["--disable-crash-reporter", "--disable-dev-shm-usage"] });
  } catch (error) {
    if (/SUID sandbox|chrome_crashpad_handler|sandbox helper/i.test(error.message)) t.skip("the installed Chromium cannot start with its sandbox enabled in this environment");
    throw error;
  }
  cdp = await connectCDP(launched.endpoint);
  const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const boot = async () => {
    await waitFor(() => evaluate("document.readyState === 'complete'"), "document load");
    const state = await evaluate("({url:location.href, ready:document.readyState, title:document.title, body:document.body?.innerText.slice(0,100), api:!!window.DialogueFatesr, scripts:Array.from(document.scripts,s=>s.src).slice(-3)})");
    if (!state.api) throw new Error("viewer script did not initialize: " + JSON.stringify(state));
  };
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}${entry.path}` });
  await boot();
  const fixture = buildNameplateArchive();
  const encoded = fixture.bytes.toString("base64");
  const injectFile = name => evaluate(`(() => { const bytes=Uint8Array.from(atob(${JSON.stringify(encoded)}),c=>c.charCodeAt(0)); const f=new File([bytes],${JSON.stringify(name)}); const i=document.querySelector('#file-input'); const d=new DataTransfer(); d.items.add(f); Object.defineProperty(i,'files',{value:d.files,configurable:true}); i.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await injectFile("synthetic-evidence-first.bin");
  await waitFor(() => evaluate("DialogueFatesr.sourceSelection().committed?.kind === 'file' && DialogueFatesr.state.ids.length > 0"), "first synthetic local source", 30000);
  await evaluate(`(() => { const rows=DialogueFatesr.state.ids.map(()=>[]); rows[0]=[
    {kind:'chapter',id:'fixture-chapter',label:'Fixture chapter',status:'verified',evidence:['fixture source record']},
    {kind:'route',id:'fixture-conflict',label:null,status:'conflicting',evidence:['two incompatible synthetic observations']}
  ]; DialogueFatesr.applyHostedAssociations(rows); })()`);
  const hosted = await evaluate(`(() => { const d=document.querySelector('.research-evidence[data-evidence-index="0"]'); return {summary:d?.querySelector('summary')?.innerText, text:d?.textContent, focusable:d?.querySelector('summary')?.tabIndex}; })()`);
  assert.match(hosted.summary, /verified/i);
  assert.match(hosted.text, /Raw locatorgroup \d+, row 0/i);
  assert.match(hosted.text, /fixture-chapter/);
  assert.match(hosted.text, /conflicting/);
  assert.match(hosted.text, /Variant[\s\S]*unknown/);
  assert.match(hosted.text, /fixture source record/);
  assert.equal(hosted.focusable, 0);
  await evaluate("document.querySelector('.research-evidence summary').focus()");
  assert.equal(await evaluate("document.activeElement.matches('.research-evidence summary')"), true, "summary can receive keyboard focus");
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13 });
  await send("Input.dispatchKeyEvent", { type: "char", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  assert.equal(await evaluate("document.querySelector('.research-evidence').open"), true);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.research-evidence-body')).display !== 'none'"), true, "evidence is visible without hover");
  assert.equal(await evaluate("document.querySelector('.research-evidence-raw').open"), false, "raw identifiers start collapsed");
  await evaluate("document.querySelector('.research-evidence-raw-summary').focus()");
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13 });
  await send("Input.dispatchKeyEvent", { type: "char", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  assert.equal(await evaluate("document.querySelector('.research-evidence-raw').open"), true, "raw identifier toggle activates by keyboard");
  await evaluate("document.getElementById('mode-tab-reader').click()");
  await waitFor(() => evaluate("DialogueFatesr.state.mode === 'reader'"), "Reader mode");
  assert.equal(await evaluate("document.querySelectorAll('.reader-line .research-evidence').length"), 0);
  await evaluate("document.getElementById('mode-tab-story').click()");
  await waitFor(() => evaluate("DialogueFatesr.state.mode === 'story'"), "Story mode");
  assert.equal(await evaluate("document.querySelectorAll('.story-line .research-evidence').length"), 0);
  await evaluate("document.getElementById('mode-tab-research').click()");
  await waitFor(() => evaluate("DialogueFatesr.state.mode === 'research'"), "Research mode");

  await injectFile("synthetic-source-switch.bin");
  await waitFor(() => evaluate("DialogueFatesr.sourceSelection().committed?.kind === 'file' && DialogueFatesr.state.ids.length > 0"), "synthetic local source switch", 30000);
  const switched = await evaluate(`(() => { const d=document.querySelector('.research-evidence'); return { text:d?.innerText, ids:DialogueFatesr.state.ids.length, mapping:DialogueFatesr.state.ids.some((_,i)=>DialogueFatesr.state.ids[i]==='demo/00001') }; })()`);
  assert.ok(switched.text);
  assert.doesNotMatch(switched.text, /fixture-chapter|fixture-conflict/);
  assert.equal(switched.mapping, false, "old hosted identities do not survive a source switch");
}

test("evidence inspector is keyboard accessible and source scoped in the local viewer", { timeout: 120000 }, async t => {
  await checkEntry(t, { path: "/tools/dialogue-viewer/fatesr.html" });
});

test("evidence inspector is keyboard accessible and source scoped in the published viewer", { timeout: 120000 }, async t => {
  await checkEntry(t, { path: "/website/dialogue/" });
});
