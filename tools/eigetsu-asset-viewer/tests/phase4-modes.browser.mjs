// SPDX-License-Identifier: GPL-3.0-only
// Phase 4A: the Standard | Research mode shell. Presentation only - the mode
// persists, is independent of the layout preset, and changes no rendered or
// exported result.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdir, mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {ktsrFixture} from "./fixtures.mjs";

// Every id of index.html at the Phase 4A base commit (c86514b).
const FROZEN_KTSR = {
 "summary": "1 stream block · 3 Ogg pages · Ogg/Vorbis (capture headers XOR-obfuscated, recovered)",
 "note": "The first 0x100 bytes of each stream are XOR-obfuscated and are recovered before playback or saving. Header packets may span pages. Bare KTSR: classified as an Ogg bank from the KOVS block at +0x60.",
 "playStatus": "Entry 0: 1 channel · 48,000 Hz · blocksizes 256/2048.",
 "rows": [
  "00x60186 B3 pages · seq 0-2 · EOS · 1 ch · 48,000 Hz · 256/2048"
 ]
};
const FROZEN_KTID = {
 "summary": "2 bind records · 2 unique slots · 2 unique object hashes",
 "rows": [
  "0x000000000x11111111",
  "0x000000030x22222222"
 ]
};
const FROZEN_G1P = {
 "summary": "0 part records · 0 joint-like records · 0 index records · record meanings mostly Unknown",
 "note": "SP1G word 1 = 1.401e-45 (0x00000001), a gravity-like value decoded as-is and left unnamed. Words are shown as hex, f32 and u32.",
 "sp": [
  "00x0000000000",
  "10x000000011.401e-451",
  "20x000000022.803e-452",
  "30x000000034.204e-453",
  "40x000000045.605e-454",
  "50x000000057.006e-455",
  "60x000000068.408e-456",
  "70x000000079.809e-457",
  "80x000000081.121e-448",
  "90x000000091.261e-449",
  "100x0000000a1.401e-4410",
  "110x0000000b1.541e-4411"
 ],
 "ep": [
  "This file has no EP1G records."
 ],
 "jp": [
  "This file has no JP1G records."
 ],
 "gp": [
  "This file has no GP1G records."
 ]
};
const FROZEN_GRP = {
 "summary": "2 records · 2 distinct hashes · field meanings Unknown",
 "rows": [
  "00x3057221f12323",
  "10x0000002a2542808"
 ]
};
const FROZEN_G1S = {
 "summary": "Version 5000 · shader Unknown · permutation PB2-CAPTURE · 2 DXBC programs · grid 0×0×0×0×0×0×0×0 · metadata 136 bytes · 0 strings",
 "graph": "No index table in the metadata graph.",
 "issues": null,
 "index": [],
 "dxbc": [
  "00xb8vs_5_0136·RDEF 0x34/16 · ISGN 0x4c/8 · OSGN 0x5c/4 · SHEX 0x68/12 · STAT 0x7c/4",
  "10x140ps_5_076·RDEF 0x28/8 · SHEX 0x38/12"
 ],
 "detail": "Shader translation is unavailable in this build: the optional vkd3d-shader and SPIRV-Cross WASM modules are not configured (wasm-config.js).",
 "strings": "No printable metadata strings."
};
const BASELINE_IDS = ["approx-badge","archive-link","asset-evidence","asset-folder","asset-info","asset-instructions","asset-message","asset-names","asset-names-card","asset-names-more","asset-open","asset-preview-note","asset-status","asset-subtitle","asset-title","assignment-linked","assignment-missing","assignment-required","auto-assign","auto-link","autolink-status","bind-rows","bind-scroll","bind-summary","bind-wrap","camera-preview","camera-preview-canvas","catalog-asset","catalog-clear","catalog-content","catalog-evidence","catalog-filters","catalog-folder","catalog-import-status","catalog-info","catalog-input","catalog-inspector","catalog-instructions","catalog-load","catalog-message","catalog-open","catalog-panel","catalog-remove","catalog-status","catalog-subtitle","catalog-tab","catalog-title","clear","close-help","cloth-coll-controls","cloth-mesh-overlay","cloth-mesh-panel","cloth-mesh-rows","cloth-mesh-scroll","cloth-mesh-summary","cloth-reconstruct-evidence","cloth-reconstruct-overlay","coll-overlay","coll-panel","coll-rows","coll-scroll","coll-summary","collapse-inspector","collapse-library","collision-controls","collision-overlay","collision-source","cull-button","dae-export","diagnostics-button","diagnostics-button-2","diagnostics-clear","diagnostics-close","diagnostics-count","diagnostics-count-2","diagnostics-empty","diagnostics-list","diagnostics-popover","dialogue-link","done-help","drop-overlay","dynamics-all-grids","dynamics-anchoring","dynamics-anchoring-note","dynamics-bend","dynamics-collision","dynamics-collision-note","dynamics-collision-summary","dynamics-compliance","dynamics-compliance-label","dynamics-damping","dynamics-damping-label","dynamics-derived-note","dynamics-distance-rows","dynamics-distances","dynamics-distances-note","dynamics-distances-summary","dynamics-evidence","dynamics-gravity","dynamics-gravity-label","dynamics-grid","dynamics-iterations","dynamics-iterations-label","dynamics-labels","dynamics-overlay","dynamics-panel","dynamics-pins","dynamics-play","dynamics-raw","dynamics-raw-rows","dynamics-record-rows","dynamics-records","dynamics-records-note","dynamics-records-summary","dynamics-reset","dynamics-section","dynamics-shear","dynamics-status","dynamics-substeps","dynamics-substeps-label","dynamics-tethers","efpl-dvs-note","efpl-dvs-rows","efpl-dvs-section","efpl-hex","efpl-note","efpl-rows","efpl-scroll","efpl-summary","efpl-wrap","expand-inspector","expand-library","fbx-export","file-info","file-info-section","file-input","files-tab","filter-duplicates","filter-ext","filter-identity","fit","folder-cancel","folder-choose","folder-clear","folder-forget","folder-input","folder-inspector","folder-more","folder-panel","folder-reconnect","folder-remember","folder-standard","folder-status","folder-storage-status","folder-tab","folder-why","folder-why-text","fullscreen-toggle","g1co-panel","g1co-rows","g1co-scroll","g1co-summary","g1co-view-note","g1co-wrap","g1cox-rows","g1cox-scroll","g1cox-summary","g1cox-wrap","g1e-blocks","g1e-matrix","g1e-scroll","g1e-summary","g1e-types","g1e-wrap","g1em-offsets","g1em-rows","g1em-scroll","g1em-summary","g1em-wrap","g1mx-entry","g1mx-entry-label","g1mx-entry-note","g1p-ep-rows","g1p-gp-rows","g1p-jp-rows","g1p-note","g1p-scroll","g1p-sp-rows","g1p-summary","g1p-wrap","g1s-detail","g1s-graph","g1s-index-rows","g1s-issues","g1s-rows","g1s-scroll","g1s-strings","g1s-summary","g1s-wrap","gltf-export","grid-button","grp-rows","grp-scroll","grp-summary","grp-wrap","help","help-dialog","help-title","i-close","i-cube","i-download","i-film","i-fit","i-folder","i-grid","i-help","i-image","i-open","i-orbit","i-search","identity-badge","inspector-overview","inspector-panel-model","inspector-panel-more","inspector-panel-overview","inspector-panel-textures","inspector-tab-model","inspector-tab-more","inspector-tab-overview","inspector-tab-textures","joints-detail","joints-list","joints-panel","joints-summary","kidsdb-rows","kidsdb-scroll","kidsdb-summary","kidsdb-wrap","kind-label","kscl-canvas","kscl-evidence","kscl-mode","kscl-preview-note","kscl-rows","kscl-scroll","kscl-summary","kscl-wrap","ktf2-rows","ktf2-scroll","ktf2-summary","ktf2-wrap","kts-join","kts-rows","kts-scroll","kts-summary","kts-wrap","ktsr-controls","ktsr-entry","ktsr-note","ktsr-play","ktsr-play-status","ktsr-rows","ktsr-save","ktsr-scroll","ktsr-summary","ktsr-wrap","label-aliases","label-close","label-dialog","label-evidence","label-form","label-model","label-name","label-title","label-variant","layout-preset","layout-reset","library-count","library-list","linked-textures-count","linked-textures-disclosure","linked-textures-list","mesh-group-list","mesh-groups","mobile-inspector-toggle","model-canvas","model-controls","motion-blend","motion-blend-label","motion-blend-select","motion-camera","motion-camera-list","motion-camera-panel","motion-clear","motion-discover","motion-discovery-list","motion-discovery-status","motion-frame-readout","motion-input","motion-load","motion-loop","motion-play","motion-select","motion-status","motion-time","motion-unknown","motion-unknown-list","movie-note","movie-summary","movie-video","movie-wrap","mtl-rows","mtl-scroll","mtl-summary","mtl-trailing-rows","mtl-wrap","notice","nuno-overlay","nuno-panel","nuno-rows","nuno-scroll","nuno-summary","obj-export","objdb-detail","objdb-detail-rows","objdb-detail-summary","objdb-evidence","objdb-parent","objdb-rows","objdb-scroll","objdb-summary","objdb-wrap","oid-rows","oid-scroll","oid-summary","oid-wrap","oneoff-caption","oneoff-evidence","oneoff-fields","oneoff-head","oneoff-hex","oneoff-rows","oneoff-scroll","oneoff-summary","oneoff-unknown","oneoff-wrap","open","params-help","params-list","params-note","params-panel","params-summary","png-export","preview-back","preview-inspector","preview-notice","preview-panel","preview-shortcut","rail-note","rail-title","ramp-use","retry-autolink","rigbin-rows","rigbin-scroll","rigbin-summary","rigbin-wrap","sample-note","sampler-evidence-rows","sampler-list","sampler-panel","sampler-policy-line","sampler-restore-all","search","session-reset","session-restore","session-status","sid-columns","sid-head","sid-rows","sid-scroll","sid-summary","sid-wrap","splitter-inspector","splitter-library","splitter-timeline","stage-block","stage-camera","stage-camera-collision","stage-camera-focus","stage-camera-guide","stage-camera-mode","stage-camera-noclip","stage-camera-reset","stage-camera-sensitivity","stage-camera-speed","stage-detail","stage-detail-rows","stage-detail-summary","stage-evidence","stage-list","stage-note","stage-object-rows","stage-object-scroll","stage-object-summary","stage-placement","stage-placement-canvas","stage-placement-evidence","stage-placement-summary","stage-placement-toggle","stage-real-mesh","stage-real-mesh-evidence","stage-real-mesh-summary","stage-real-mesh-toggle","stage-rows","stage-scroll","stage-summary","stage-warnings","stage-warnings-count","status-cache","status-counts","status-folder","status-folder-dot","status-indexing","status-loading-slot","submesh","submesh-note","summary-grid","surface","surface-entry","surface-entry-label","surface-warning","swg-rows","swg-scroll","swg-summary","swg-wrap","tablet-inspector-back","tablet-inspector-jump","texinfo-rows","texinfo-scroll","texinfo-summary","texinfo-wrap","texture-assignment","texture-assignment-note","texture-assignment-state","texture-canvas","texture-controls","texture-entry","texture-progress","texture-progress-close","texture-progress-detail","texture-progress-fill","texture-progress-percent","texture-progress-spinner","texture-progress-title","texture-progress-track","texture-slice","texture-slice-label","texture-slice-note","texture-wrap","texture-zoom","timeline","timeline-collapse","toon-note","toon-status","toon-toggle","topbar-folder-button","topbar-folder-dot","topbar-folder-name","topbar-progress","topbar-progress-fill","topbar-progress-text","topology-overlay","try-sample","type-filter","type-filter-label","view-badge","view-error","view-hint","viewport","viewport-background","viewport-background-note","wire"];
// The ids 4A added.
const MODE_IDS = ["mode-switch","mode-standard","mode-research","mode-badge","research-area",
  "research-heading","research-note","research-shaders","research-groups","research-physics",
  "research-bindings","research-sound","research-disclosure"];
// The ids the 4B-1 Shaders & effects migration adds.
const RESEARCH_IDS = ["research-g1s-head","research-g1e-head","research-swg-head","research-g1em-head",
  "raw-fields-g1s","raw-fields-g1e","raw-fields-swg","raw-fields-g1em",
  "raw-fields-standard-g1s","raw-fields-standard-g1e","raw-fields-standard-swg","raw-fields-standard-g1em",
  "standard-shaders","standard-raw-g1s","standard-raw-g1e","standard-raw-swg","standard-raw-g1em",
  "g1s-field-count","g1e-field-count","swg-field-count","g1em-field-count",
  "research-grp-head","research-oid-head","research-objdb-head",
  "raw-fields-grp","raw-fields-oid","raw-fields-objdb",
  "raw-fields-standard-grp","raw-fields-standard-oid","raw-fields-standard-objdb",
  "standard-raw-grp","standard-raw-oid","standard-raw-objdb",
  "grp-field-count","oid-field-count","objdb-field-count",
  "research-g1p-head","research-g1cox-head","research-g1co-head","research-coll-head",
  "raw-fields-g1p","raw-fields-g1cox","raw-fields-g1co","raw-fields-coll",
  "raw-fields-standard-g1p","raw-fields-standard-g1cox","raw-fields-standard-g1co","raw-fields-standard-coll",
  "standard-physics","standard-raw-g1p","standard-raw-g1cox","standard-raw-g1co","standard-raw-coll",
  "g1p-field-count","g1cox-field-count","g1co-field-count","coll-field-count",
  "research-mtl-head","research-texinfo-head","research-bind-head","research-kts-head",
  "raw-fields-mtl","raw-fields-texinfo","raw-fields-bind","raw-fields-kts",
  "raw-fields-standard-mtl","raw-fields-standard-texinfo","raw-fields-standard-bind","raw-fields-standard-kts",
  "standard-bindings","standard-raw-mtl","standard-raw-texinfo","standard-raw-bind","standard-raw-kts",
  "mtl-field-count","texinfo-field-count","bind-field-count","kts-field-count",
  // Every Research view link has a stable id and an accessible name.
  "research-link-g1s","research-link-g1e","research-link-swg","research-link-g1em",
  "research-link-grp","research-link-oid","research-link-objdb",
  "research-link-g1p","research-link-g1cox","research-link-g1co","research-link-coll",
  "research-link-mtl","research-link-texinfo","research-link-bind","research-link-kts",
  "research-ktsr-head","raw-fields-ktsr","raw-fields-standard-ktsr","standard-sound","standard-raw-ktsr",
  "ktsr-field-count","research-link-ktsr"];
// Synthetic GRP records (same builder as the GRP unit tests).
const grpRecord = ({hash = 0, p = 0, n = 0, q = 0, reserved1 = 0, m = 0, q2 = q, reserved2 = 0} = {}) => {
  const bytes = Buffer.alloc(32);
  [hash, p, n, q, reserved1, m, q2, reserved2].forEach((value, i) => bytes.writeUInt32LE(value >>> 0, i * 4));
  return bytes;
};
const grpBytes = Buffer.concat([grpRecord({hash: 0x3057221f, p: 1, n: 2, q: 3, m: 2}), grpRecord({hash: 0x2a, p: 2, n: 542, q: 8, reserved1: 7, m: 0})]);
// Synthetic G1P payload (same layout as the G1P unit tests).
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const cat = (...parts) => Buffer.concat(parts.flat(Infinity));
const g1pSection = (tag8, body) => cat(Buffer.from(tag8), u32(12 + body.length), body);
const g1pPath = "test/obj.g1p";
const g1pHead = cat(Buffer.from("P1GK"), u32(0x03030303), u32(16), u32(Buffer.from(g1pPath, "ascii").length), Buffer.from(g1pPath, "ascii"));
const g1pSections = cat(g1pSection("SP1G2000", cat(...Array.from({length: 12}, (_, i) => u32(i)))),
  g1pSection("EP1G2000", u32(0)), g1pSection("JP1G2000", u32(0)), g1pSection("GP1G0000", u32(0)));
const g1pBytes = cat(g1pHead, Buffer.alloc((16 - g1pHead.length % 16) % 16), Buffer.from("_P1G0000"),
  u32(32 + g1pSections.length), u32(0x20), Buffer.alloc(16), g1pSections);
// Synthetic KTID records {slot, object}.
const ktidBytes = (() => {
  const bytes = Buffer.alloc(16);
  [[0, 0x11111111], [3, 0x22222222]].forEach(([slot, object], i) => { bytes.writeUInt32LE(slot, i * 8); bytes.writeUInt32LE(object, i * 8 + 4); });
  return bytes;
})();
// Entirely synthetic G1S/DXBC bytes (the same builders as the G1S unit tests).
const CHUNKS = [["RDEF", 16], ["ISGN", 8], ["OSGN", 4], ["SHEX", 12], ["STAT", 4]];
function dxbc({stage = 1, chunks = CHUNKS} = {}) {
  const headerSize = 32 + 4 * chunks.length;
  let at = headerSize;
  const entries = chunks.map(([type, size]) => { const e = {type, at, size}; at += 8 + size; return e; });
  const b = Buffer.alloc(at);
  b.write("DXBC", 0, "latin1");
  b.writeUInt32LE(1, 20);
  b.writeUInt32LE(at, 24);
  b.writeUInt32LE(chunks.length, 28);
  entries.forEach((e, i) => b.writeUInt32LE(e.at, 32 + 4 * i));
  for (const e of entries) {
    b.write(e.type, e.at, "latin1");
    b.writeUInt32LE(e.size, e.at + 4);
    if (e.type === "SHEX" && e.size >= 4) b.writeUInt32LE(((stage & 0xffff) << 16) | 0x50, e.at + 8);
  }
  return b;
}
function buildG1S() {
  const blobs = [dxbc({stage: 1}), dxbc({stage: 0, chunks: [["RDEF", 8], ["SHEX", 12]]})];
  const first = 0xb8, total = blobs.reduce((n, b) => n + b.length, 0);
  const file = Buffer.alloc(first + total);
  file.write("_S2G", 0, "latin1");
  file.write("5000", 4, "latin1");
  file.writeUInt32LE(file.length, 8);
  file.writeUInt32LE(0x00100001, 0x0c);
  file.write("PB2-CAPTURE", 0x10, "latin1");
  file.writeUInt32LE(first, 0xb0);
  file.writeUInt32LE(total, 0xb4);
  let at = first;
  for (const b of blobs) { b.copy(file, at); at += b.length; }
  return file;
}

test("Standard | Research mode shell", {timeout:600000}, async t => {
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-phase4-test-"));
  const server=createServer(async (req,res)=>{
    const pathname=new URL(req.url,"http://127.0.0.1").pathname;
    const name=pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!assets.has(name)){res.writeHead(404).end();return;}
    try{
      let bytes;
      if(name.startsWith("fonts/")){
        try{bytes=await readFile(new URL("../"+name,import.meta.url));}
        catch(error){if(error.code!=="ENOENT")throw error;bytes=await readFile(new URL("../../../website/"+name,import.meta.url));}
      }else bytes=await readFile(new URL("../src/"+name,import.meta.url));
      res.writeHead(200,{"Content-Type":assets.get(name),"Cache-Control":"no-store"}).end(bytes);
    }catch{res.writeHead(500).end();}
  });
  let cdp,exited,launched=null;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(exited)await Promise.race([exited,new Promise(resolve=>setTimeout(resolve,3000))]);
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-phase4-test-"))
      throw new Error("Refusing to remove an unexpected browser profile path.");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const origin="http://127.0.0.1:"+server.address().port;
  launched=await launchChromium(executable,profile);
  exited=launched.exited;
  cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params)=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const response=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(response.exceptionDetails)throw new Error(response.exceptionDetails.text+" "+(response.exceptionDetails.exception?.description??""));
    return response.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.getFrameTree");
  // Desktop layout: the inspector is hidden below its responsive breakpoint.
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const navigate=async query=>{
    await send("Page.navigate",{url:origin+"/"+query});
    // Wait for initialization, not just the static markup: the mode and tab
    // listeners are attached once storage has settled.
    await waitFor(async()=>{try{return await evaluate(`location.search===${JSON.stringify(query)} && !!document.querySelector("#mode-standard") && !document.querySelector("#folder-remember").disabled`);}catch{return false;}},"viewer "+query);
  };
  const checked=()=>evaluate('document.querySelector("#mode-standard").getAttribute("aria-checked")==="true"?"standard":"research"');
  const modeKey=()=>evaluate('localStorage.getItem("eigetsu.inspector-mode.v1")');
  // Every subtest starts from a known preference state (same origin, same profile).
  const reset=async query=>{
    await navigate(query);
    await evaluate('localStorage.removeItem("eigetsu.inspector-mode.v1");localStorage.removeItem("eigetsu.workspace-layout.v1");true');
    await navigate(query+"b");
  };
  await reset("?modes=0");

  await t.test("mode defaults to Standard and persists across reload",async()=>{
    await reset("?modes=1");
    assert.equal(await evaluate('document.querySelector("#mode-switch").getAttribute("role")'),"radiogroup");
    assert.equal(await evaluate('document.querySelector("#mode-standard").getAttribute("role")'),"radio");
    assert.equal(await checked(),"standard");
    assert.equal(await evaluate('document.querySelector("#research-area").hidden'),true);
    assert.equal(await evaluate('document.querySelector("#mode-badge").hidden'),true);
    await evaluate('document.querySelector("#mode-research").click();true');
    assert.equal(await checked(),"research");
    assert.equal(await evaluate('document.querySelector("#research-area").hidden'),false);
    assert.equal(await evaluate('document.querySelector("#mode-badge").hidden'),false);
    assert.equal(await evaluate('document.querySelector("#mode-badge").textContent'),"Research");
    assert.equal(await modeKey(),"research");
    await navigate("?modes=2");
    assert.equal(await checked(),"research","the mode is restored after reload");
    // Radiogroup keyboard pattern: an arrow selects and focuses the other mode.
    // An asset is open first: the inspector (which holds the switch) is hidden
    // while the preview is empty.
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample open for keyboard");
    await evaluate('document.querySelector("#mode-research").focus();document.querySelector("#mode-research").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true}));true');
    assert.equal(await checked(),"standard");
    assert.equal(await evaluate('document.activeElement.id'),"mode-standard");
    await navigate("?modes=3");
    assert.equal(await checked(),"standard","the keyboard change persisted");
  });

  await t.test("mode and layout preset are independent both ways",async()=>{
    await reset("?modes=2");
    await evaluate('document.querySelector("#layout-preset").value="viewport";document.querySelector("#layout-preset").dispatchEvent(new Event("change"));true');
    const layoutBefore=await evaluate('localStorage.getItem("eigetsu.workspace-layout.v1")');
    await evaluate('document.querySelector("#mode-research").click();true');
    assert.equal(await evaluate('localStorage.getItem("eigetsu.workspace-layout.v1")'),layoutBefore,"mode does not change the layout");
    assert.equal(await evaluate('document.querySelector("#layout-preset").value'),"viewport");
    const modeBefore=await modeKey();
    await evaluate('document.querySelector("#layout-preset").value="research";document.querySelector("#layout-preset").dispatchEvent(new Event("change"));true');
    assert.equal(await modeKey(),modeBefore,"layout does not change the mode");
    assert.equal(await checked(),"research");
    assert.equal(await evaluate('document.documentElement.style.getPropertyValue("--inspector-width")'),"420px","the Technical preset applies its layout");
  });

  await t.test("the Technical preset keeps its stored key",async()=>{
    await reset("?modes=3");
    await evaluate('document.querySelector("#layout-preset").value="research";document.querySelector("#layout-preset").dispatchEvent(new Event("change"));true');
    const label=await evaluate('(()=>{const select=document.querySelector("#layout-preset");return {value:select.value,text:select.selectedOptions[0].textContent};})()');
    assert.equal(label.value,"research");
    assert.equal(label.text,"Technical");
    // A layout saved before the rename still applies: the stored key did not change.
    await evaluate('localStorage.setItem("eigetsu.workspace-layout.v1",JSON.stringify({preset:"research",inspector:377,library:301}));true');
    await navigate("?modes=4");
    assert.equal(await evaluate('document.querySelector("#layout-preset").value'),"research");
    assert.equal(await evaluate('document.querySelector("#layout-preset").selectedOptions[0].textContent'),"Technical");
    assert.equal(await evaluate('document.documentElement.style.getPropertyValue("--inspector-width")'),"377px","saved layout values are kept");
  });

  await t.test("placeholders claim no functionality and link back",async()=>{
    await reset("?modes=4");
    await evaluate('document.querySelector("#mode-research").click();true');
    const placeholders=await evaluate(`[...document.querySelectorAll("[data-research-placeholder]")].map(element=>({
      id:element.id, chip:element.querySelector("summary .chip")?.textContent??null,
      backlink:element.querySelector(".research-backlink")?.dataset.standardTab??null,
      text:element.textContent}))`);
    assert.equal(placeholders.length,0,"every domain is migrated after 4B-5");
    for(const domain of ["research-shaders","research-groups","research-physics","research-bindings","research-sound"]){
      assert.equal(await evaluate(`document.querySelector("#${domain}").dataset.researchMigrated`),domain.replace("research-",""));
      assert.equal(await evaluate(`document.querySelector("#${domain} summary .chip").textContent`),"Migrated");
    }
    for(const placeholder of placeholders){
      assert.equal(placeholder.chip,"Placeholder",placeholder.id+" is labelled a placeholder");
      assert.ok(placeholder.backlink,placeholder.id+" links back to Standard");
      assert.match(placeholder.text,/Will hold/,placeholder.id+" states what it will hold");
      assert.doesNotMatch(placeholder.text,/\bis available\b|\bworks now\b|\bactive now\b|\bmigrated\b/i,placeholder.id+" claims no functionality");
    }
    assert.match(await evaluate('document.querySelector("#research-note").textContent'),/placeholder/i);
    // The backlink opens the Standard counterpart and focuses it.
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample open for backlinks");
    await evaluate('document.querySelector("#research-bindings .research-backlink").click();true');
    assert.equal(await evaluate('document.querySelector("#inspector-tab-textures").getAttribute("aria-selected")'),"true");
    assert.equal(await evaluate('document.querySelector("#research-disclosure").open'),false,"only the clicked domain's target opens");
    await evaluate('document.querySelector("#inspector-tab-overview").click();document.querySelector("#mode-research").click();document.querySelector("#research-shaders .research-backlink").click();true');
    assert.equal(await evaluate('document.querySelector("#inspector-tab-more").getAttribute("aria-selected")'),"true","the migrated domain links to the More tab");
    assert.equal(await evaluate('document.querySelector("#standard-raw-g1s").open'),true,"the raw disclosure opens");
    assert.equal(await evaluate('document.activeElement === document.querySelector("#standard-raw-g1s summary")'),true,"focus moves to the target");
  });

  await t.test("switching mode changes no rendered or exported result",async()=>{
    await reset("?modes=5");
    await evaluate('document.querySelector("#mode-standard").click();document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample model open");
    const snapshot=()=>evaluate(`({
      title:document.querySelector("#asset-title").textContent,
      surfaces:[...document.querySelectorAll("#surface option")].map(option=>option.textContent),
      stages:[...document.querySelectorAll("#stage-list li")].map(row=>row.textContent),
      submeshes:document.querySelector("#submesh")?.options?.length??null,
      summary:document.querySelector("#summary-grid").textContent
    })`);
    const download=async name=>{
      const directory=path.join(profile,"download-"+(++downloads));
      await mkdir(directory);
      await cdp.call("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:directory});
      await evaluate('document.querySelector("#obj-export").click();true');
      return waitFor(async()=>{try{return await readFile(path.join(directory,name),"utf8");}catch{return false;}},name+" download",20000);
    };
    let downloads=0;
    const standard=await snapshot();
    const standardOBJ=await download("Procedural gate.obj");
    await evaluate('document.querySelector("#mode-research").click();true');
    const research=await snapshot();
    const researchOBJ=await download("Procedural gate.obj");
    assert.deepEqual(research,standard,"the mode changes no rendered result");
    assert.equal(researchOBJ,standardOBJ,"the mode changes no exported bytes");
    assert.ok(standardOBJ.startsWith("o ")||standardOBJ.startsWith("#"),"an OBJ was exported");
  });

  await t.test("the id inventory only gained additive ids",async()=>{
    const html=await readFile(new URL("../src/index.html",import.meta.url),"utf8");
    const ids=[...html.matchAll(/id="([^"]+)"/g)].map(match=>match[1]);
    const current=new Set(ids);
    const missing=BASELINE_IDS.filter(id=>!current.has(id));
    assert.deepEqual(missing,[],"no existing id was removed");
    const added=[...current].filter(id=>!BASELINE_IDS.includes(id)).sort();
    assert.deepEqual(added,[...MODE_IDS,...RESEARCH_IDS].sort(),"only the additive mode and research ids are new");
  });

  await t.test("Shaders & effects is migrated with real counts and a remembered toggle",async()=>{
    await reset("?modes=6");
    await evaluate(`(() => {
      const data = Uint8Array.from(atob(${JSON.stringify(buildG1S().toString("base64"))}), c => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], "0x99999999.g1s"));
      const input = document.querySelector("#file-input");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent === "0x99999999.g1s"'),"G1S open");
    await waitFor(()=>evaluate('document.querySelector("#g1s-rows").children.length > 0'),"G1S rows");
    // The table stays the stage data view (its parent is the viewport); the
    // Shaders & effects domain is its research hub, never a second copy.
    assert.equal(await evaluate('document.querySelector("#g1s-wrap").parentElement.id'),"viewport",
      "the G1S table remains the stage data view");
    assert.equal(await evaluate('document.querySelector("#research-g1s-head").closest("#research-shaders")!==null'),true,
      "the domain has a hub row for G1S");
    await evaluate('document.querySelector("#research-g1s-head .research-stage-link").click();true');
    assert.equal(await evaluate('document.querySelector("#g1s-scroll") === document.activeElement'),true,"the stage link focuses the table");
    await evaluate('document.querySelector("#research-g1s-head .research-backlink").click();true');
    assert.equal(await checked(),"standard","the hub backlink returns to Standard");
    // The rendered rows are identical to the frozen control render (164493f).
    const render=await evaluate(`(() => ({
      summary: document.querySelector("#g1s-summary").textContent,
      graph: document.querySelector("#g1s-graph").textContent,
      issues: document.querySelector("#g1s-issues").hidden ? null : document.querySelector("#g1s-issues").textContent,
      index: [...document.querySelectorAll("#g1s-index-rows tr")].map(row => row.textContent),
      dxbc: [...document.querySelectorAll("#g1s-rows tr")].map(row => row.textContent),
      detail: document.querySelector("#g1s-detail").textContent,
      strings: document.querySelector("#g1s-strings").textContent
    }))()`);
    assert.deepEqual(render,FROZEN_G1S,"the migrated tables render the same rows as the control");
    // Every count is computed from the rendered fields.
    const fields=await evaluate('document.querySelector("#g1s-wrap").querySelectorAll("tbody td, ol li").length');
    assert.ok(fields>0);
    assert.equal(await evaluate('document.querySelector("#g1s-field-count").textContent'),fields+" field"+(fields===1?"":"s"));
    assert.equal(await evaluate(`document.querySelector('.research-field-count[data-count-for="g1s"]').textContent`),String(fields));
    // Standard disclosure -> Research view opens the domain.
    await evaluate('document.querySelector("#standard-raw-g1s .research-crosslink").click();true');
    assert.equal(await checked(),"research","the cross-link switches to Research");
    assert.equal(await evaluate('document.querySelector("#research-shaders").open'),true,"the domain is opened");
    // Research domain -> Show in Standard returns to the More tab.
    await evaluate('document.querySelector("#research-g1s-head .research-backlink").click();true');
    assert.equal(await checked(),"standard","the backlink returns to Standard");
    assert.equal(await evaluate('document.querySelector("#inspector-tab-more").getAttribute("aria-selected")'),"true");
    // The raw-fields toggle hides the table and is remembered.
    await evaluate('document.querySelector("#raw-fields-g1s").click();true');
    assert.equal(await evaluate('document.querySelector("#g1s-scroll").hidden'),true);
    assert.equal(await evaluate('document.querySelector("#raw-fields-standard-g1s").checked'),false,"both controls stay in sync");
    await navigate("?modes=7");
    assert.equal(await evaluate('document.querySelector("#g1s-scroll").hidden'),true,"the raw-fields choice is remembered");
    assert.equal(await evaluate('document.querySelector("#raw-fields-g1s").checked'),false);
    await evaluate('document.querySelector("#raw-fields-g1s").click();true');
  });

  await t.test("Groups & objects is migrated with real counts and cross-links",async()=>{
    await reset("?modes=8");
    await evaluate(`(() => {
      const data = Uint8Array.from(atob(${JSON.stringify(grpBytes.toString("base64"))}), c => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], "0x88888888.grp"));
      const input = document.querySelector("#file-input");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent === "0x88888888.grp"'),"GRP open");
    await waitFor(()=>evaluate('document.querySelector("#grp-rows").children.length > 0'),"GRP rows");
    const render=await evaluate(`({
      summary: document.querySelector("#grp-summary").textContent,
      rows: [...document.querySelectorAll("#grp-rows tr")].map(row => row.textContent)
    })`);
    assert.deepEqual(render,FROZEN_GRP,"the migrated GRP table renders the same rows as the control");
    const fields=await evaluate('document.querySelector("#grp-wrap").querySelectorAll("tbody td, ol li").length');
    assert.ok(fields>0);
    assert.equal(await evaluate('document.querySelector("#grp-field-count").textContent'),fields+" field"+(fields===1?"":"s"));
    await evaluate('document.querySelector("#standard-raw-grp .research-crosslink").click();true');
    assert.equal(await checked(),"research","the cross-link switches to Research");
    assert.equal(await evaluate('document.activeElement === document.querySelector("#research-groups summary")'),true,"focus moves to the domain");
    await evaluate('document.querySelector("#raw-fields-grp").click();true');
    assert.equal(await evaluate('document.querySelector("#grp-scroll").hidden'),true);
    await navigate("?modes=9");
    assert.equal(await evaluate('document.querySelector("#grp-scroll").hidden'),true,"the GRP raw-fields choice is remembered");
    await evaluate('document.querySelector("#raw-fields-grp").click();true');
  });

  await t.test("Physics & collision files is migrated with real counts and stage focus",async()=>{
    await reset("?modes=10");
    // An asset is open so the inspector (and its controls) is visible; the G1P
    // table itself stays hidden until a physics asset is opened.
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample open for physics");
    await evaluate('document.querySelector("#mode-research").click();document.querySelector("#research-physics").open=true;true');
    // With no physics asset open the stage link has nothing to show and must
    // keep focus on itself (the observation LANCER's probe saw as a stray focus).
    const stageLink='document.querySelector("#research-g1p-head .research-stage-link")';
    await evaluate(stageLink+'.focus();'+stageLink+'.click();true');
    assert.equal(await evaluate('document.activeElement === '+stageLink),true,"the stage link keeps focus when its table is not shown");
    // Open a synthetic G1P asset.
    await evaluate(`(() => {
      const data = Uint8Array.from(atob(${JSON.stringify(g1pBytes.toString("base64"))}), c => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], "0x77777777.g1p"));
      const input = document.querySelector("#file-input");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent === "0x77777777.g1p"'),"G1P open");
    await waitFor(()=>evaluate('document.querySelector("#g1p-sp-rows").children.length > 0'),"G1P rows");
    const render=await evaluate(`({
      summary: document.querySelector("#g1p-summary").textContent,
      note: document.querySelector("#g1p-note").textContent,
      sp: [...document.querySelectorAll("#g1p-sp-rows tr")].map(row => row.textContent),
      ep: [...document.querySelectorAll("#g1p-ep-rows tr")].map(row => row.textContent),
      jp: [...document.querySelectorAll("#g1p-jp-rows tr")].map(row => row.textContent),
      gp: [...document.querySelectorAll("#g1p-gp-rows tr")].map(row => row.textContent)
    })`);
    assert.deepEqual(render,FROZEN_G1P,"the migrated G1P tables render the same rows as the control");
    const fields=await evaluate('document.querySelector("#g1p-wrap").querySelectorAll("tbody td, ol li").length');
    assert.ok(fields>0);
    assert.equal(await evaluate('document.querySelector("#g1p-field-count").textContent'),fields+" field"+(fields===1?"":"s"));
    // The stage link now focuses the open table.
    await evaluate(stageLink+'.focus();'+stageLink+'.click();true');
    assert.equal(await evaluate('document.activeElement.id'),"g1p-scroll","the stage link focuses the open table");
    // Research view -> mode + domain focus.
    await evaluate('document.querySelector("#standard-raw-g1p .research-crosslink").click();true');
    assert.equal(await checked(),"research","the cross-link switches to Research");
    assert.equal(await evaluate('document.activeElement === document.querySelector("#research-physics summary")'),true,"focus moves to the domain");
    // Remembered raw-fields toggle.
    await evaluate('document.querySelector("#raw-fields-g1p").click();true');
    assert.equal(await evaluate('document.querySelector("#g1p-scroll").hidden'),true);
    await navigate("?modes=11");
    assert.equal(await evaluate('document.querySelector("#g1p-scroll").hidden'),true,"the G1P raw-fields choice is remembered");
    await evaluate('document.querySelector("#raw-fields-g1p").click();true');
  });

  await t.test("Bindings & texture info is migrated and its cross-links are targetable",async()=>{
    await reset("?modes=12");
    await evaluate(`(() => {
      const data = Uint8Array.from(atob(${JSON.stringify(ktidBytes.toString("base64"))}), c => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], "0x22222222.ktid"));
      const input = document.querySelector("#file-input");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent === "0x22222222.ktid"'),"KTID open");
    await waitFor(()=>evaluate('document.querySelector("#bind-rows").children.length > 0'),"KTID rows");
    const render=await evaluate(`({
      summary: document.querySelector("#bind-summary").textContent,
      rows: [...document.querySelectorAll("#bind-rows tr")].map(row => row.textContent)
    })`);
    assert.deepEqual(render,FROZEN_KTID,"the migrated KTID table renders the same rows as the control");
    const fields=await evaluate('document.querySelector("#bind-wrap").querySelectorAll("tbody td, ol li").length');
    assert.ok(fields>0);
    assert.equal(await evaluate('document.querySelector("#bind-field-count").textContent'),fields+" field"+(fields===1?"":"s"));
    // The Research view link is independently targetable with an accessible name.
    assert.equal(await evaluate('document.querySelector("#research-link-bind").getAttribute("aria-label")'),"Research view for KTID bind records");
    await evaluate('document.querySelector("#research-link-bind").click();true');
    assert.equal(await checked(),"research","the cross-link switches to Research");
    assert.equal(await evaluate('document.activeElement === document.querySelector("#research-bindings summary")'),true,"focus moves to the domain");
    await evaluate('document.querySelector("#raw-fields-bind").click();true');
    assert.equal(await evaluate('document.querySelector("#bind-scroll").hidden'),true);
    await navigate("?modes=13");
    assert.equal(await evaluate('document.querySelector("#bind-scroll").hidden'),true,"the KTID raw-fields choice is remembered");
    await evaluate('document.querySelector("#raw-fields-bind").click();true');
  });

  await t.test("Sound banks is migrated and the Research view focus is observable",async()=>{
    await reset("?modes=14");
    await evaluate(`(() => {
      const data = Uint8Array.from(atob(${JSON.stringify(ktsrFixture(1).toString("base64"))}), c => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], "0x66666666.ktsr"));
      const input = document.querySelector("#file-input");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent === "0x66666666.ktsr"'),"KTSR open");
    await waitFor(()=>evaluate('document.querySelector("#ktsr-rows").children.length > 0'),"KTSR rows");
    const render=await evaluate(`({
      summary: document.querySelector("#ktsr-summary").textContent,
      note: document.querySelector("#ktsr-note").textContent,
      playStatus: document.querySelector("#ktsr-play-status").textContent,
      rows: [...document.querySelectorAll("#ktsr-rows tr")].map(row => row.textContent)
    })`);
    assert.deepEqual(render,FROZEN_KTSR,"the migrated KTSR table renders the same rows as the control");
    const fields=await evaluate('document.querySelector("#ktsr-wrap").querySelectorAll("tbody td, ol li").length');
    assert.ok(fields>0);
    assert.equal(await evaluate('document.querySelector("#ktsr-field-count").textContent'),fields+" field"+(fields===1?"":"s"));
    // The Research view link is targetable and the focus result is observable.
    assert.equal(await evaluate('document.querySelector("#research-link-ktsr").getAttribute("aria-label")'),"Research view for KTSR sound banks");
    await evaluate('document.querySelector("#research-link-ktsr").click();true');
    const focus=await evaluate(`(() => { const active=document.activeElement; return {
      id: active.id || null, tag: active.tagName, text: (active.textContent || "").slice(0, 40),
      isDomain: active === document.querySelector("#research-sound summary")}; })()`);
    assert.equal(focus.isDomain,true,"focus moves to the domain summary: "+JSON.stringify(focus));
    assert.equal(await checked(),"research","the cross-link switches to Research");
    await evaluate('document.querySelector("#raw-fields-ktsr").click();true');
    assert.equal(await evaluate('document.querySelector("#ktsr-scroll").hidden'),true);
    await navigate("?modes=15");
    assert.equal(await evaluate('document.querySelector("#ktsr-scroll").hidden'),true,"the KTSR raw-fields choice is remembered");
    await evaluate('document.querySelector("#raw-fields-ktsr").click();true');
  });

  // Every link of the three classes routes to its own destination: the
  // Research view links open their domain and family hub row, the Show in
  // Standard backlinks open their tab and raw disclosure, and the Show in
  // stage links target their own Stage Data view. Table-driven, so an id
  // change cannot silently misroute.
  await t.test("every cross-link of all three classes routes to its own destination",async()=>{
    await reset("?modes=16");
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample open for the link audit");
    // key, research domain, expected Standard tab, expected stage element.
    const families=[
      ["g1s","research-shaders","more","g1s-wrap"],["g1e","research-shaders","more","g1e-wrap"],
      ["swg","research-shaders","more","swg-wrap"],["g1em","research-shaders","more","g1em-wrap"],
      ["grp","research-groups","more","grp-wrap"],["oid","research-groups","more","oid-wrap"],
      ["objdb","research-groups","more","objdb-wrap"],
      ["g1p","research-physics","more","g1p-wrap"],["g1cox","research-physics","more","g1cox-wrap"],
      ["g1co","research-physics","more","g1co-panel","inspector"],["coll","research-physics","more","coll-panel","inspector"],
      ["mtl","research-bindings","textures","mtl-wrap"],["texinfo","research-bindings","textures","texinfo-wrap"],
      ["bind","research-bindings","textures","bind-wrap"],["kts","research-bindings","textures","kts-wrap"],
      ["ktsr","research-sound","more","ktsr-wrap"]
    ];
    // Domain-level backlinks that predate the family hub rows.
    const domainLinks=[
      ["#research-groups > .research-backlink","overview","research-disclosure"],
      ["#research-physics > .research-backlink","overview","research-disclosure"],
      ["#research-bindings > .research-backlink","textures","texture-assignment"],
      ["#research-sound > .research-backlink","overview","research-disclosure"]
    ];
    const failures=[],contextBefore=await evaluate('document.querySelector("#asset-title").textContent');
    const assertContext=async key=>assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),contextBefore,"the asset context is preserved for "+key);
    for(const [key,domain] of families){
      const result=await evaluate(`(() => {
        const link=document.querySelector(${JSON.stringify("#research-link-"+key)});
        link.click();
        const domain=document.querySelector(${JSON.stringify("#"+domain)}),hub=document.querySelector(${JSON.stringify("#research-"+key+"-head")});
        return {declared:link.dataset.researchDomain,mode:document.querySelector("#mode-research").getAttribute("aria-checked"),
          domainOpen:domain.open,hubInside:domain.contains(hub),focused:document.activeElement===domain.querySelector("summary")};
      })()`);
      if(result.declared!==domain||result.mode!=="true"||!result.domainOpen||!result.hubInside||!result.focused)
        failures.push({key,kind:"research",expectedDomain:domain,...result});
      await assertContext(key);
    }
    for(const [key,domain,expectedTab] of families){
      const result=await evaluate(`(() => {
        document.querySelector("#mode-research").click();
        document.querySelector(${JSON.stringify("#"+domain)}).open=true;
        const link=document.querySelector(${JSON.stringify("#research-"+key+"-head .research-backlink")});
        const declaredTab=link.dataset.standardTab,declaredTarget=link.dataset.standardTarget;
        link.click();
        const panel=document.querySelector("#inspector-panel-"+declaredTab),target=document.querySelector("#"+declaredTarget);
        const box=document.querySelector(".inspector").getBoundingClientRect(),rect=target?.getBoundingClientRect();
        return {declaredTab,declaredTarget,inPanel:!!panel&&panel.contains(target),
          visible:!!rect&&rect.top>=box.top-1&&rect.top<box.bottom,
          focused:!!target&&document.activeElement===target.querySelector("summary")};
      })()`);
      if(result.declaredTab!==expectedTab||result.declaredTarget!=="standard-raw-"+key||!result.inPanel||!result.visible||!result.focused)
        failures.push({key,kind:"standard",expectedTab,...result});
      await assertContext(key);
    }
    for(const [selector,expectedTab,expectedTarget] of domainLinks){
      const result=await evaluate(`(() => {
        document.querySelector("#mode-research").click();
        const link=document.querySelector(${JSON.stringify(selector)});
        const declaredTab=link.dataset.standardTab,declaredTarget=link.dataset.standardTarget;
        link.click();
        const panel=document.querySelector("#inspector-panel-"+declaredTab),target=document.querySelector("#"+declaredTarget);
        const box=document.querySelector(".inspector").getBoundingClientRect(),rect=target?.getBoundingClientRect();
        return {declaredTab,declaredTarget,inPanel:!!panel&&panel.contains(target),
          visible:!!rect&&rect.top>=box.top-1&&rect.top<box.bottom};
      })()`);
      if(result.declaredTab!==expectedTab||result.declaredTarget!==expectedTarget||!result.inPanel||!result.visible)
        failures.push({selector,kind:"standard-domain",expectedTab,expectedTarget,...result});
      await assertContext(selector);
    }
    for(const [key,,,expectedStage,stageKind="stage"] of families){
      const result=await evaluate(`(() => {
        const link=document.querySelector(${JSON.stringify("#research-"+key+"-head .research-stage-link")});
        const targetId=link.dataset.stageTarget,target=document.querySelector("#"+targetId);
        const where=target?(target.closest("#viewport")?"stage":target.closest("#preview-inspector")?"inspector":"elsewhere"):null;
        return {targetId,declaredKind:link.dataset.stageKind??"stage",label:link.textContent,where};
      })()`);
      if(result.targetId!==expectedStage||result.where!==stageKind||result.declaredKind!==stageKind)
        failures.push({key,kind:"stage",expectedStage,expectedWhere:stageKind,...result});
      await assertContext(key);
    }
    assert.deepEqual(failures,[],"every link routes to its own destination");
  });

  // Focus destination of a Research view activation at desktop width.
  await t.test("a Research view activation focuses a visible domain summary",async()=>{
    await reset("?modes=17");
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample open for the focus probe");
    const probe=await evaluate(`(() => {
      document.querySelector("#research-link-g1s").click();
      const active=document.activeElement,summary=document.querySelector("#research-shaders summary");
      const rect=active.getBoundingClientRect(),style=getComputedStyle(active);
      return {tag:active.tagName,id:active.id,isSummary:active===summary,
        visible:!!active.offsetParent&&rect.width>0&&rect.height>0,
        focused:active.matches(":focus"),outline:style.outlineStyle+" "+style.outlineWidth+" "+style.outlineColor,
        tabindex:summary.getAttribute("tabindex"),viewport:[innerWidth,innerHeight]};
    })()`);
    assert.deepEqual(probe.viewport,[1440,900],"the probe runs at desktop width");
    assert.equal(probe.isSummary,true,"the domain summary is the focus destination: "+JSON.stringify(probe));
    assert.equal(probe.visible,true,"the focused summary is visible: "+JSON.stringify(probe));
    assert.equal(probe.focused,true,"the summary really has focus: "+JSON.stringify(probe));
    assert.equal(probe.tabindex,"-1","the summary is explicitly focusable");
    assert.notEqual(probe.outline.split(" ")[0],"none","a visible focus indication exists: "+probe.outline);
  });});