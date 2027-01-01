// SPDX-License-Identifier: GPL-3.0-only
// Phase 4A: the Standard | Research mode shell. Presentation only - the mode
// persists, is independent of the layout preset, and changes no rendered or
// exported result.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {mkdir, mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {g1m,g1t,collFixture,ktsrFixture} from "./fixtures.mjs";
import {CHAIN} from "../src/autolink.js";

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
const BASELINE_IDS = ["approx-badge","asset-evidence","asset-folder","asset-info","asset-instructions","asset-message","asset-names","asset-names-card","asset-names-more","asset-open","asset-preview-note","asset-status","asset-subtitle","asset-title","assignment-linked","assignment-missing","assignment-required","auto-assign","auto-link","autolink-status","bind-rows","bind-scroll","bind-summary","bind-wrap","camera-preview","camera-preview-canvas","catalog-asset","catalog-clear","catalog-content","catalog-evidence","catalog-filters","catalog-folder","catalog-import-status","catalog-info","catalog-input","catalog-inspector","catalog-instructions","catalog-load","catalog-message","catalog-open","catalog-panel","catalog-remove","catalog-status","catalog-subtitle","catalog-tab","catalog-title","clear","close-help","cloth-coll-controls","cloth-mesh-overlay","cloth-mesh-panel","cloth-mesh-rows","cloth-mesh-scroll","cloth-mesh-summary","cloth-reconstruct-evidence","cloth-reconstruct-overlay","coll-overlay","coll-panel","coll-rows","coll-scroll","coll-summary","collapse-inspector","collapse-library","collision-controls","collision-overlay","collision-source","cull-button","dae-export","diagnostics-button","diagnostics-button-2","diagnostics-clear","diagnostics-close","diagnostics-count","diagnostics-count-2","diagnostics-empty","diagnostics-list","diagnostics-popover","done-help","drop-overlay","dynamics-all-grids","dynamics-anchoring","dynamics-anchoring-note","dynamics-bend","dynamics-collision","dynamics-collision-note","dynamics-collision-summary","dynamics-compliance","dynamics-compliance-label","dynamics-damping","dynamics-damping-label","dynamics-derived-note","dynamics-distance-rows","dynamics-distances","dynamics-distances-note","dynamics-distances-summary","dynamics-evidence","dynamics-gravity","dynamics-gravity-label","dynamics-grid","dynamics-iterations","dynamics-iterations-label","dynamics-labels","dynamics-overlay","dynamics-panel","dynamics-pins","dynamics-play","dynamics-raw","dynamics-raw-rows","dynamics-record-rows","dynamics-records","dynamics-records-note","dynamics-records-summary","dynamics-reset","dynamics-section","dynamics-shear","dynamics-status","dynamics-substeps","dynamics-substeps-label","dynamics-tethers","efpl-dvs-note","efpl-dvs-rows","efpl-dvs-section","efpl-hex","efpl-note","efpl-rows","efpl-scroll","efpl-summary","efpl-wrap","eigetsu-primary-nav","expand-inspector","expand-library","fbx-export","file-info","file-info-section","file-input","files-tab","filter-duplicates","filter-ext","filter-identity","fit","folder-cancel","folder-choose","folder-clear","folder-forget","folder-input","folder-inspector","folder-more","folder-panel","folder-reconnect","folder-remember","folder-standard","folder-status","folder-storage-status","folder-tab","folder-why","folder-why-text","fullscreen-toggle","g1co-panel","g1co-rows","g1co-scroll","g1co-summary","g1co-view-note","g1co-wrap","g1cox-rows","g1cox-scroll","g1cox-summary","g1cox-wrap","g1e-blocks","g1e-matrix","g1e-scroll","g1e-summary","g1e-types","g1e-wrap","g1em-offsets","g1em-rows","g1em-scroll","g1em-summary","g1em-wrap","g1mx-entry","g1mx-entry-label","g1mx-entry-note","g1p-ep-rows","g1p-gp-rows","g1p-jp-rows","g1p-note","g1p-scroll","g1p-sp-rows","g1p-summary","g1p-wrap","g1s-detail","g1s-graph","g1s-index-rows","g1s-issues","g1s-rows","g1s-scroll","g1s-strings","g1s-summary","g1s-wrap","gltf-export","grid-button","grp-rows","grp-scroll","grp-summary","grp-wrap","help","help-dialog","help-title","i-close","i-cube","i-download","i-film","i-fit","i-folder","i-grid","i-help","i-image","i-open","i-orbit","i-search","identity-badge","inspector-overview","inspector-panel-model","inspector-panel-more","inspector-panel-overview","inspector-panel-textures","inspector-tab-model","inspector-tab-more","inspector-tab-overview","inspector-tab-textures","joints-detail","joints-list","joints-panel","joints-summary","kidsdb-rows","kidsdb-scroll","kidsdb-summary","kidsdb-wrap","kind-label","kscl-canvas","kscl-evidence","kscl-mode","kscl-preview-note","kscl-rows","kscl-scroll","kscl-summary","kscl-wrap","ktf2-rows","ktf2-scroll","ktf2-summary","ktf2-wrap","kts-join","kts-rows","kts-scroll","kts-summary","kts-wrap","ktsr-controls","ktsr-entry","ktsr-note","ktsr-play","ktsr-play-status","ktsr-rows","ktsr-save","ktsr-scroll","ktsr-summary","ktsr-wrap","label-aliases","label-close","label-dialog","label-evidence","label-form","label-model","label-name","label-title","label-variant","layout-preset","layout-reset","library-count","library-list","linked-textures-count","linked-textures-disclosure","linked-textures-list","main","mesh-group-list","mesh-groups","mobile-inspector-toggle","model-canvas","model-controls","motion-blend","motion-blend-label","motion-blend-select","motion-camera","motion-camera-list","motion-camera-panel","motion-clear","motion-discover","motion-discovery-list","motion-discovery-status","motion-frame-readout","motion-input","motion-load","motion-loop","motion-play","motion-select","motion-status","motion-time","motion-unknown","motion-unknown-list","movie-note","movie-summary","movie-video","movie-wrap","mtl-rows","mtl-scroll","mtl-summary","mtl-trailing-rows","mtl-wrap","notice","nuno-overlay","nuno-panel","nuno-rows","nuno-scroll","nuno-summary","obj-export","objdb-detail","objdb-detail-rows","objdb-detail-summary","objdb-evidence","objdb-parent","objdb-rows","objdb-scroll","objdb-summary","objdb-wrap","oid-rows","oid-scroll","oid-summary","oid-wrap","oneoff-caption","oneoff-evidence","oneoff-fields","oneoff-head","oneoff-hex","oneoff-rows","oneoff-scroll","oneoff-summary","oneoff-unknown","oneoff-wrap","open","params-help","params-list","params-note","params-panel","params-summary","png-export","preview-back","preview-inspector","preview-notice","preview-panel","preview-shortcut","rail-note","rail-title","ramp-use","retry-autolink","rigbin-rows","rigbin-scroll","rigbin-summary","rigbin-wrap","sample-note","sampler-evidence-rows","sampler-list","sampler-panel","sampler-policy-line","sampler-restore-all","search","session-reset","session-restore","session-status","sid-columns","sid-head","sid-rows","sid-scroll","sid-summary","sid-wrap","splitter-inspector","splitter-library","splitter-timeline","stage-block","stage-camera","stage-camera-collision","stage-camera-focus","stage-camera-guide","stage-camera-mode","stage-camera-noclip","stage-camera-object","stage-camera-reset","stage-camera-sensitivity","stage-camera-speed","stage-detail","stage-detail-rows","stage-detail-summary","stage-evidence","stage-list","stage-note","stage-object-rows","stage-object-scroll","stage-object-summary","stage-placement","stage-placement-canvas","stage-placement-evidence","stage-placement-summary","stage-placement-toggle","stage-real-mesh","stage-real-mesh-evidence","stage-real-mesh-summary","stage-real-mesh-toggle","stage-rows","stage-scroll","stage-summary","stage-warnings","stage-warnings-count","status-cache","status-counts","status-folder","status-folder-dot","status-indexing","status-loading-slot","submesh","submesh-note","summary-grid","surface","surface-entry","surface-entry-label","surface-warning","swg-rows","swg-scroll","swg-summary","swg-wrap","tablet-inspector-back","tablet-inspector-jump","texinfo-rows","texinfo-scroll","texinfo-summary","texinfo-wrap","texture-assignment","texture-assignment-note","texture-assignment-state","texture-canvas","texture-controls","texture-entry","texture-progress","texture-progress-close","texture-progress-detail","texture-progress-fill","texture-progress-percent","texture-progress-spinner","texture-progress-title","texture-progress-track","texture-slice","texture-slice-label","texture-slice-note","texture-wrap","texture-zoom","timeline","timeline-collapse","toon-note","toon-status","toon-toggle","topology-overlay","try-sample","type-filter","type-filter-label","view-badge","view-error","view-hint","viewport","viewport-background","viewport-background-note","wire"];
// The ids 4A added.
const MODE_IDS = ["mode-switch","mode-research","mode-badge","research-area",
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
  "ktsr-field-count","research-link-ktsr",
  "research-bind-related","research-kts-related","research-g1co-related","research-coll-related",
  "related-bind-kts","related-kts-bind","related-g1co-coll","related-coll-g1co",
  "research-g1s-source","stage-research-g1s",
  "research-g1e-source","stage-research-g1e",
  "research-swg-source","stage-research-swg",
  "research-g1em-source","stage-research-g1em",
  "research-grp-source","stage-research-grp",
  "research-oid-source","stage-research-oid",
  "research-objdb-source","stage-research-objdb",
  "research-g1p-source","stage-research-g1p",
  "research-g1cox-source","stage-research-g1cox",
  "research-g1co-source","stage-research-g1co",
  "research-coll-source","stage-research-coll",
  "research-mtl-source","stage-research-mtl",
  "research-texinfo-source","stage-research-texinfo",
  "research-bind-source","stage-research-bind",
  "research-kts-source","stage-research-kts",
  "research-ktsr-source","stage-research-ktsr",];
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
// Minimal synthetic G1CO payload (same shape as the collision unit fixtures).
const g1coFixtureBytes = () => {
  const bytes = Buffer.alloc(0x11 + 5 * 16);
  bytes.write("OC1G", 0); bytes.writeUInt32LE(50, 4);
  bytes.writeUInt32LE(0x00010000, 8); bytes.writeUInt32LE(bytes.length, 12);
  const vectors = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [2, 3, 4]];
  vectors.forEach((vector, i) => vector.forEach((x, k) => bytes.writeFloatLE(x, 17 + i * 16 + k * 4)));
  return bytes;
};
// Synthetic KTS slots {index, a, b, c} (same layout as the KTS unit tests).
const ktsBytes = (() => {
  const records = [{a: 1, b: 1}, {a: 2, b: 59}];
  const file = Buffer.alloc(16 + records.length * 12);
  file.write("GSTK", 0, "latin1");
  file.writeUInt16LE(records.length, 8);
  file.writeUInt16LE(1, 10);
  file.writeUInt32LE(1, 12);
  records.forEach((record, i) => {
    const at = 16 + i * 12;
    file.writeUInt32LE(i, at);
    file.writeUInt16LE(record.a, at + 4);
    file.writeUInt16LE(record.b, at + 6);
    file.writeUInt32LE(0x00040004, at + 8);
  });
  return file;
})();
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

// The ids the 4D-1 Favorites + Recent personalization adds.
const PERSONALIZATION_IDS = ["favorites-tab","recent-tab",
  "research-bind-related","research-kts-related","research-g1co-related","research-coll-related",
  "related-bind-kts","related-kts-bind","related-g1co-coll","related-coll-g1co",
  "stage-research-g1s","stage-research-g1e","stage-research-swg","stage-research-g1em","stage-research-grp","stage-research-oid","stage-research-objdb","stage-research-g1p","stage-research-g1cox","stage-research-g1co","stage-research-coll","stage-research-mtl","stage-research-texinfo","stage-research-bind","stage-research-kts","stage-research-ktsr"];
// The ids the 4D-2 identity/hash summary adds (4 per family + catalog summary).
const IDENTITY_FAMILIES = ["g1s","g1e","swg","g1em","grp","oid","objdb","g1p","g1cox","g1co","coll","mtl","texinfo","bind","kts","ktsr"];
const IDENTITY_IDS = ["research-identity-summary","research-catalog-source","research-catalog-hash","research-catalog-hash-source",
  ...IDENTITY_FAMILIES.flatMap(f => ["research-"+f+"-identity","research-"+f+"-source","research-"+f+"-hash","research-"+f+"-hash-source"])];
// The ids 4D-3 on-demand texture thumbnails adds.
const CINEMA_IDS = ["local-cinema-mode", "local-cinema-options", "local-cinema-dock", "local-cinema-seek", "local-cinema-time", "local-cinema-mute", "local-cinema-restart", "local-cinema-back", "local-cinema-play", "local-cinema-forward", "local-cinema-settings-button", "local-cinema-fullscreen", "local-cinema-status", "local-cinema-disclosure", "local-cinema-transcript", "local-cinema-lines", "local-cinema-settings", "local-cinema-volume", "local-cinema-tracks", "local-cinema-caption", "local-cinema-caption-autolink", "local-cinema-caption-file", "local-cinema-caption-status", "local-cinema-caption-toggle", "local-cinema-overlay"];
const THUMBNAIL_IDS = ["texture-thumbnails-toggle"];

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
    await waitFor(async()=>{try{return await evaluate(`location.search===${JSON.stringify(query)} && !!document.querySelector("#mode-research") && !document.querySelector("#folder-remember").disabled`);}catch{return false;}},"viewer "+query);
  };
  const checked=()=>evaluate('document.querySelector("#mode-research").getAttribute("aria-pressed")==="true"?"research":"standard"');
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
    assert.equal(await evaluate('document.querySelector("#mode-switch").getAttribute("role")'),null);
    assert.equal(await evaluate('document.querySelector("#mode-research").getAttribute("aria-pressed")'),"false");
    assert.equal(await checked(),"standard");
    assert.equal(await evaluate('document.querySelector("#research-area").hidden'),true);
    assert.equal(await evaluate('document.querySelector("#mode-badge").hidden'),true);
    assert.equal(await evaluate('document.querySelectorAll(".raw-actions:not([hidden])").length'),0,"Standard exposes no raw controls without meaningful table fields");
    await evaluate('document.querySelector("#mode-research").click();true');
    assert.equal(await checked(),"research");
    assert.equal(await evaluate('document.querySelector(".inspector-content").hidden'),false,"Standard remains visible while Research is open");
    assert.equal(await evaluate('document.querySelector("#research-area").hidden'),false);
    assert.equal(await evaluate('document.querySelector("#mode-badge").hidden'),false);
    assert.equal(await evaluate('document.querySelector("#mode-badge").textContent'),"Research");
    assert.equal(await modeKey(),"research");
    await navigate("?modes=2");
    assert.equal(await checked(),"research","the mode is restored after reload");
    assert.equal(await evaluate('document.querySelector("#mode-research").textContent'),"Hide Research");
    // The single toggle follows native button keyboard behavior and retains focus.
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample open for keyboard");
    await evaluate('document.querySelector("#mode-research").focus();true');
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:" ",code:"Space",windowsVirtualKeyCode:32,nativeVirtualKeyCode:32,text:" "});
    await send("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});
    assert.equal(await checked(),"standard");
    assert.equal(await evaluate('document.activeElement.id'),"mode-research");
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
    assert.equal(await evaluate('document.documentElement.style.getPropertyValue("--inspector-width")'),"440px","the Technical preset applies its layout");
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
    assert.match(await evaluate('document.querySelector("#research-note").textContent'),/five domains/i);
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
    await evaluate('document.querySelector("#try-sample").click();true');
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

  await t.test("mode changes preserve the selected asset and camera",async()=>{
    await reset("?modes=camera");
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample for camera");
    const rect=await evaluate('(()=>{const r=document.querySelector("#model-canvas").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1};})()');
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    await send("Input.dispatchMouseEvent",{type:"mousePressed",x,y,button:"left",clickCount:1});
    await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:x+65,y:y+25,button:"left",buttons:1});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:x+65,y:y+25,button:"left",clickCount:1});
    await new Promise(resolve=>setTimeout(resolve,1200));
    const before=(await send("Page.captureScreenshot",{format:"png",clip:rect})).data;
    await evaluate('document.querySelector("#mode-research").click();true');
    await new Promise(resolve=>setTimeout(resolve,200));
    await evaluate('if(document.querySelector("#mode-research").getAttribute("aria-pressed")==="true")document.querySelector("#mode-research").click();true');
    await new Promise(resolve=>setTimeout(resolve,1200));
    const after=(await send("Page.captureScreenshot",{format:"png",clip:rect})).data;
    assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),"Procedural gate");
    assert.equal(after,before,"mode switch preserves the rendered camera view");
  });

  await t.test("the id inventory only gained additive ids",async()=>{
    const html=await readFile(new URL("../src/index.html",import.meta.url),"utf8");
    const ids=[...html.matchAll(/id="([^"]+)"/g)].map(match=>match[1]);
    const current=new Set(ids);
    assert.equal(current.size,ids.length,"every static ID is unique");
    const intentionallyRemovedIds=new Set(["viewport-background","viewport-background-note","movie-contact-disclosure","movie-sheet-root","movie-sheets-cancel","movie-sheets-refresh","folder-search"]);
    const missing=BASELINE_IDS.filter(id=>!intentionallyRemovedIds.has(id)&&!current.has(id));
    assert.deepEqual(missing,[],"no existing id was removed");
    const added=[...current].filter(id=>!BASELINE_IDS.includes(id)).sort();
    // Added after the structured inventory: catalog/movie polish, folder/cache tools,
    // plus the category filter, viewport controls, library and catalog controls.
    const viewerIds=["catalog-movie-clear","catalog-movie-relink","catalog-open-title","movie-link-choose","movie-link-close","movie-link-dialog","movie-link-file","movie-link-form","movie-link-input","movie-link-name","movie-link-reopen-input","movie-link-save","movie-link-title","status-cache-details","status-cache-scope","connected-browser","folder-management","folder-recent-list","folder-recent-section","mobile-appearance","folder-picker-help","viewer-tools","motion-empty","motion-load-shortcut","viewer-start","viewer-start-choose","viewer-start-open","viewer-start-sample","viewer-layout-heading","viewer-workspace-heading","viewer-help-heading","library-toasts","background-popover-toggle","lighting-popover-toggle","background-popover","viewport-custom-color","viewport-custom-hex","viewport-custom-r","viewport-custom-g","viewport-custom-b","viewport-background-reset","lighting-popover","light-dial","light-direction-number","light-intensity","light-intensity-value","light-reset","catalog-back",
      "filter-category-label","filter-category","filter-ext-label","filter-identity-label","filter-duplicates-label","research-resize","joints-search","joints-match",
      "catalog-guide-disclosure","catalog-browse-mount","folder-browse-mount","eigetsu-mobile-theme-options","eigetsu-nav-explore","eigetsu-nav-research",
      "viewer-start-saved","viewer-start-saved-status","viewer-start-reconnect","stage-assignment-panel","export-controls","overview-capabilities","quick-intensity-label","studio-preset-label","matte-preview-label","gloss-intensity","gloss-intensity-value","matte-preview"];
    viewerIds.push("catalog-grid-view","catalog-list-view","folder-browser-layout","folder-category-all-count","folder-category-model-count","folder-category-movie-count","folder-category-other-count","folder-category-rail","folder-category-texture-count","folder-selection-evidence","folder-selection-evidence-row","folder-selection-inspector","folder-selection-open","folder-selection-path","folder-selection-size","folder-selection-summary","folder-selection-title","folder-selection-type","folder-view-toggle");
    // Explicit IDs already shipped at 55e259b (Rounds III-V), previously missing from the inventory;
    // the obsolete duplicate lighting-preset select was intentionally removed in Round VI.
    viewerIds.push("asset-file-id","diagnostics-scope-current","diagnostics-scope-session","diagnostics-summary","diagnostics-title","folder-connected-identity","folder-connected-title","folder-list-header","folder-progress","folder-progress-bar","folder-progress-label","folder-progress-note","folder-progress-text","folder-results-browse-state","folder-results-count","folder-results-meta","light-ambient","light-ambient-value","light-fill","light-fill-value","light-rim","light-rim-value","lighting-preset-aliases");
    // These explicit 54 IDs were already present in main at 460b292 (before Studio).
    // Manual catalog/asset evidence, export availability and motion tools.
    viewerIds.push("asset-manual","catalog-manual","model-export-availability","motion-actions-group");
    // Compare shell, shared scale and the later independent appearance/group controls.
    viewerIds.push("compare-appearance-a","compare-appearance-b","compare-canvas-wrap-a","compare-canvas-wrap-b","compare-exit","compare-group-list-a","compare-group-list-b","compare-identity-a","compare-identity-b","compare-mesh-a","compare-mesh-b","compare-model-a","compare-model-b","compare-name-a","compare-name-b","compare-pane-a","compare-pane-b","compare-panel","compare-reset","compare-scale-note","compare-shared-scale","compare-state-a","compare-state-b","compare-sync","compare-texture-source-a","compare-texture-source-b","compare-texture-status-a","compare-texture-status-b","compare-toggle","compare-visibility-count-a","compare-visibility-count-b","compare-visibility-mode-a","compare-visibility-mode-b");
    // Point-light controls and their individual position/range/intensity labels.
    viewerIds.push("point-light","point-light-color","point-light-color-value","point-light-enabled","point-light-fields","point-light-intensity","point-light-intensity-value","point-light-note","point-light-position-label","point-light-range","point-light-range-value","point-light-x","point-light-x-value","point-light-y","point-light-y-value","point-light-z","point-light-z-value");
    // Explicit Iori Mounting Studio shell, appearance and optional charm controls.
    viewerIds.push("studio-apply","studio-approved-files","studio-bindings","studio-cancel","studio-charm-enabled","studio-charm-kick-x","studio-charm-kick-z","studio-charm-label","studio-charm-pause","studio-charm-reset","studio-charm-sidecar","studio-charm-title","studio-current-credit","studio-evidence","studio-eyebrow","studio-link","studio-link-status","studio-links","studio-links-title","studio-loaded-state","studio-map","studio-panel","studio-parts","studio-pin","studio-pose-note","studio-pose-source","studio-pose-title","studio-return","studio-scene-badge","studio-status","studio-title","studio-toggle","studio-unlink","studio-use-synthetic","studio-viewport");
    // Workspace redesign: switcher label, details tiles, catalog category rail and fullscreen controls.
    viewerIds.push("catalog-category-rail","catalog-tile","exit-fullscreen","folder-selection-tile","stage-fullscreen","viewer-workspace-label",
      ...["back","cards","catalog","compare","cull","dock-left","dock-right","expand","light","list","options","preview","shrink","studio"].map(name=>"i-"+name));
    viewerIds.push("folder-device-heading","folder-session-heading","folder-source-heading","label-cancel","label-remove-confirm",
      "label-remove-dialog","label-remove-keep","label-remove-title","material-finish-disclosure","movie-link-cancel","point-light-disclosure");
    assert.deepEqual(added,[...new Set([...MODE_IDS,...RESEARCH_IDS,...PERSONALIZATION_IDS,...IDENTITY_IDS,...THUMBNAIL_IDS,...CINEMA_IDS,...viewerIds])].filter(id=>!BASELINE_IDS.includes(id)).sort(),"only documented additive ids are new");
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
    assert.equal(await checked(),"standard","the backlink returns to the Standard view");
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
    assert.equal(await checked(),"research","the Standard backlink leaves the Research panel available");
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
      ["#research-groups > .research-backlink","more","research-disclosure"],
      ["#research-physics > .research-backlink","more","research-disclosure"],
      ["#research-bindings > .research-backlink","textures","texture-assignment"],
      ["#research-sound > .research-backlink","more","research-disclosure"]
    ];
    const failures=[],contextBefore=await evaluate('document.querySelector("#asset-title").textContent');
    const assertContext=async key=>assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),contextBefore,"the asset context is preserved for "+key);
    for(const [key,domain] of families){
      const result=await evaluate(`(() => {
        const link=document.querySelector(${JSON.stringify("#research-link-"+key)});
        link.click();
        const domain=document.querySelector(${JSON.stringify("#"+domain)}),hub=document.querySelector(${JSON.stringify("#research-"+key+"-head")});
        return {declared:link.dataset.researchDomain,mode:document.querySelector("#mode-research").getAttribute("aria-pressed"),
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
  });

  // 4D-2: identity/hash summary is read-only over hashes the viewer already has.
  await t.test("Research identity and hash summary reuses existing hashes only",async()=>{
    await reset("?modes=18");
    await evaluate(`(() => {
      window.__digestCalls=0;window.__hashDisabled=false;
      const native=crypto.subtle.digest.bind(crypto.subtle);
      Object.defineProperty(crypto.subtle,"digest",{configurable:true,writable:true,value:(...args)=>{
        window.__digestCalls++;
        return window.__hashDisabled?Promise.reject(new Error("instrumented hash disabled")):native(...args);
      }});
      return true;
    })()`);
    const calls=()=>evaluate('window.__digestCalls');
    const identity=f=>evaluate(`(() => ({
      source:document.querySelector("#research-${f}-source").textContent,
      sourceHidden:document.querySelector("#research-${f}-source").hidden,
      hash:document.querySelector("#research-${f}-hash").textContent,
      hashHidden:document.querySelector("#research-${f}-hash").hidden,
      hashSource:document.querySelector("#research-${f}-hash-source").textContent
    }))()`);
    assert.equal(await calls(),0,"no hash computed before any asset is opened");
    let before=await calls();
    await evaluate('document.querySelector("#mode-research").click();true');
    assert.equal(await calls(),before,"switching to Research computes no hash");
    assert.equal(await evaluate('document.querySelector("#research-catalog-hash").textContent'),"Not computed");
    assert.equal(await evaluate('document.querySelector("#research-catalog-hash-source").textContent'),"unavailable");
    for(const f of IDENTITY_FAMILIES)
      assert.equal((await identity(f)).sourceHidden,true,f+" identity hidden with no source");
    // Verified hash from file bytes.
    const g1s=buildG1S(),expected=createHash("sha256").update(g1s).digest("hex");
    await evaluate(`(() => {
      const data=Uint8Array.from(atob(${JSON.stringify(g1s.toString("base64"))}),c=>c.charCodeAt(0));
      const transfer=new DataTransfer();
      transfer.items.add(new File([data],"0x99999999.g1s"));
      const input=document.querySelector("#file-input");
      input.files=transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="0x99999999.g1s"'),"G1S open for identity");
    await waitFor(()=>evaluate('document.querySelector("#research-g1s-hash").textContent==='+JSON.stringify(expected)),"G1S hash shown");
    const g1sIdentity=await identity("g1s");
    assert.equal(g1sIdentity.source,await evaluate('document.querySelector("#asset-title").textContent'),"identity equals stage identity");
    assert.equal(g1sIdentity.hash,expected,"verified hash from file bytes");
    assert.equal(g1sIdentity.hashSource,"from file bytes");
    assert.equal(g1sIdentity.sourceHidden,false);
    assert.equal(g1sIdentity.hashHidden,false);
    before=await calls();
    assert.ok(before>=1,"openFiles used the existing hash path");
    await evaluate('if(document.querySelector("#mode-research").getAttribute("aria-pressed")!=="true")document.querySelector("#mode-research").click();true');
    await evaluate('document.querySelector("#layout-preset").value="viewport";document.querySelector("#layout-preset").dispatchEvent(new Event("change"));true');
    assert.equal(await calls(),before,"Research identity and mode/preset switches compute no hash");
    // No hash available: explicit "Not computed" and no hash computation.
    await evaluate('window.__hashDisabled=true;true');
    await evaluate(`(() => {
      const data=Uint8Array.from(atob(${JSON.stringify(grpBytes.toString("base64"))}),c=>c.charCodeAt(0));
      const transfer=new DataTransfer();
      transfer.items.add(new File([data],"0x88888888.grp"));
      const input=document.querySelector("#file-input");
      input.files=transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="0x88888888.grp"'),"GRP open for identity");
    await waitFor(()=>evaluate('document.querySelector("#research-grp-hash").textContent==="Not computed"'),"GRP Not computed");
    const grpIdentity=await identity("grp");
    assert.equal(grpIdentity.source,await evaluate('document.querySelector("#asset-title").textContent'),"GRP identity equals stage identity");
    assert.equal(grpIdentity.hash,"Not computed");
    assert.equal(grpIdentity.hashSource,"unavailable");
    before=await calls();
    await evaluate('if(document.querySelector("#mode-research").getAttribute("aria-pressed")!=="true")document.querySelector("#mode-research").click();true');
    await evaluate('document.querySelector("#layout-preset").value="research";document.querySelector("#layout-preset").dispatchEvent(new Event("change"));true');
    assert.equal(await calls(),before,"Not computed never triggers a hash computation");
    // Catalog identity hash ("from catalog") is reused without hashing.
    const catalogHash=createHash("sha256").update("catalog-identity-fixture").digest("hex");
    const catalogText=[
      JSON.stringify({kind:"meta",schema:"eigetsu-catalog/1",generated:"2026-12-23T00:00:00.000Z",
        source:{entries:1,archives:1,extensions:1,bytes:1,duplicateGroups:1,duplicateRows:1},archives:{}}),
      JSON.stringify({kind:"asset",fileId:"99999999",typeId:"00000000",ext:"g1s",size:1,sha256:catalogHash,archive:"test",offset:0})
    ].join("\n");
    before=await calls();
    await evaluate(`(() => {
      const transfer=new DataTransfer();
      transfer.items.add(new File([${JSON.stringify(catalogText)}],"catalog.jsonl"));
      const input=document.querySelector("#catalog-input");
      input.files=transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#research-catalog-hash").textContent==='+JSON.stringify(catalogHash)),"catalog hash shown");
    assert.equal(await evaluate('document.querySelector("#research-catalog-hash-source").textContent'),"from catalog");
    assert.equal(await evaluate('document.querySelector("#research-catalog-source").textContent'),"0x99999999.g1s");
    assert.equal(await calls(),before,"catalog identity hash triggers no hash computation");
  });
  await t.test("related-family links appear only for real relationships",async()=>{
    await reset("?modes=18");
    await evaluate('document.querySelector("#mode-research").click();true');
    // Nothing loaded: no relationship is offered.
    assert.equal(await evaluate('document.querySelector("#research-bind-related").hidden'),true);
    assert.equal(await evaluate('document.querySelector("#research-kts-related").hidden'),true);
    assert.equal(await evaluate('document.querySelector("#research-g1co-related").hidden'),true);
    // Open a KTID table and a KTS slot table: showKTS joins them by count, so
    // the relationship is present in both directions.
    const open = async (name, base64) => {
      await evaluate(`(() => {
        const data = Uint8Array.from(atob(${JSON.stringify(base64)}), c => c.charCodeAt(0));
        const transfer = new DataTransfer();
        transfer.items.add(new File([data], ${JSON.stringify(name)}));
        const input = document.querySelector("#file-input");
        input.files = transfer.files;
        input.dispatchEvent(new Event("change"));
        return true;
      })()`);
      await waitFor(()=>evaluate(`document.querySelector("#asset-title").textContent === ${JSON.stringify(name)}`),name+" open");
    };
    await open("0x22222222.ktid", ktidBytes.toString("base64"));
    await open("0x33334444.kts", ktsBytes.toString("base64"));
    assert.match(await evaluate('document.querySelector("#kts-join").textContent'),/count-matched join/, "the viewer itself pairs the two tables");
    assert.equal(await evaluate('document.querySelector("#research-bind-related").hidden'),false,"the KTID row offers its related family");
    assert.equal(await evaluate('document.querySelector("#research-kts-related").hidden'),false,"the KTS row offers its related family");
    const contextBefore=await evaluate('document.querySelector("#asset-title").textContent');
    // Navigate KTID -> KTS, then back.
    await evaluate('document.querySelector("#related-bind-kts").click();true');
    assert.equal(await evaluate('document.activeElement === document.querySelector("#research-kts-head")'),true,"forward navigation focuses the destination hub row");
    assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),contextBefore,"the asset context is preserved");
    await evaluate('document.querySelector("#related-kts-bind").click();true');
    assert.equal(await evaluate('document.activeElement === document.querySelector("#research-bind-head")'),true,"reverse navigation focuses the destination hub row");
    assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),contextBefore,"the asset context is preserved");
    // A relationship with no data in this context stays hidden.
    assert.equal(await evaluate('document.querySelector("#research-g1co-related").hidden'),true);
    assert.equal(await evaluate('document.querySelector("#research-coll-related").hidden'),true);
  });

  await t.test("research hub rows show their source identifier",async()=>{
    await reset("?modes=18");
    await evaluate('document.querySelector("#mode-research").click();true');
    assert.equal(await evaluate('document.querySelector("#research-bind-source").hidden'),true,"an empty family shows no identifier");
    await evaluate(`(() => {
      const data = Uint8Array.from(atob(${JSON.stringify(ktidBytes.toString("base64"))}), c => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], "0x22222222.ktid"));
      const input = document.querySelector("#file-input");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent === "0x22222222.ktid"'),"KTID open for the source test");
    const identity=await evaluate('document.querySelector("#asset-title").textContent');
    assert.equal(await evaluate('document.querySelector("#research-bind-source").hidden'),false);
    assert.equal(await evaluate('document.querySelector("#research-bind-source").textContent'),identity,"the identifier is the stage identity, unchanged");
    // The stage data view offers the Research control, which focuses its hub row.
    const stageFocus=await evaluate(`(() => {
      const link=document.querySelector("#stage-research-bind");
      link.click();
      const head=document.querySelector("#research-bind-head"),domain=document.querySelector("#research-bindings");
      return {active:document.activeElement.id||document.activeElement.tagName,headVisible:!!head&&!!head.offsetParent,domainOpen:domain.open,linkExists:!!link};
    })()`);
    assert.equal(stageFocus.active,"research-bind-head","the stage control focuses the hub row: "+JSON.stringify(stageFocus));
    assert.equal(stageFocus.domainOpen,true,"the stage control opens the matching domain");
    assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),identity,"the asset context is preserved");
    // A selection change clears the family that is no longer in context.
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"model open for the clear test");
    assert.equal(await evaluate('document.querySelector("#research-bind-source").hidden'),true,"the identifier clears when the family leaves the context");
  });

  await t.test("a G1CO asset and a model's COLL relate in both directions",async()=>{
    await reset("?modes=19");
    const open = async (name, bytes) => {
      await evaluate(`(() => {
        const data = Uint8Array.from(atob(${JSON.stringify(bytes.toString("base64"))}), c => c.charCodeAt(0));
        const transfer = new DataTransfer();
        transfer.items.add(new File([data], ${JSON.stringify(name)}));
        const input = document.querySelector("#file-input");
        input.files = transfer.files;
        input.dispatchEvent(new Event("change"));
        return true;
      })()`);
      await waitFor(()=>evaluate(`document.querySelector("#asset-title").textContent === ${JSON.stringify(name)}`),name+" open");
    };
    await open("0x12345678.g1m", g1m({coll: collFixture({sets:[{usage:1,entries:[{type:5}]}]})}));
    await open("0x87654321.g1co", g1coFixtureBytes());
    assert.equal(await evaluate('document.querySelector("#research-g1co-related").hidden'),false,"the G1CO row offers COLL");
    assert.equal(await evaluate('document.querySelector("#research-coll-related").hidden'),false,"the COLL row offers G1CO");
    const contextBefore=await evaluate('document.querySelector("#asset-title").textContent');
    await evaluate('document.querySelector("#related-g1co-coll").click();true');
    assert.equal(await evaluate('document.activeElement === document.querySelector("#research-coll-head")'),true,"G1CO -> COLL focuses the destination");
    assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),contextBefore,"the asset context is preserved");
    await evaluate('document.querySelector("#related-coll-g1co").click();true');
    assert.equal(await evaluate('document.activeElement === document.querySelector("#research-g1co-head")'),true,"COLL -> G1CO focuses the destination");
    assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),contextBefore,"the asset context is preserved");
  });  // The complete bidirectional loop for all sixteen families:

  await t.test("the full navigation loop holds for all sixteen families",async()=>{
    await reset("?modes=20");
    await evaluate('document.querySelector("#try-sample").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample open for the loop audit");
    const families=[
      ["g1s","research-shaders","more"],["g1e","research-shaders","more"],["swg","research-shaders","more"],["g1em","research-shaders","more"],
      ["grp","research-groups","more"],["oid","research-groups","more"],["objdb","research-groups","more"],
      ["g1p","research-physics","more"],["g1cox","research-physics","more"],["g1co","research-physics","more"],["coll","research-physics","more"],
      ["mtl","research-bindings","textures"],["texinfo","research-bindings","textures"],["bind","research-bindings","textures"],["kts","research-bindings","textures"],
      ["ktsr","research-sound","more"]
    ];
    const sources=()=>evaluate(`JSON.stringify([...document.querySelectorAll('[id$="-source"]')].filter(element=>!element.hidden).map(element=>element.id+"="+element.textContent))`);
    const failures=[];
    for(const [key,domain,tab] of families){
      const contextBefore=await evaluate('document.querySelector("#asset-title").textContent');
      const sourcesBefore=await sources();
      const hop=await evaluate(`(() => {
        document.querySelector("#mode-research").click();
        document.querySelector(${JSON.stringify("#"+domain)}).open=true;
        document.querySelector(${JSON.stringify("#research-"+key+"-head .research-backlink")}).click();
        const panel=document.querySelector(${JSON.stringify("#inspector-panel-"+tab)});
        const target=document.querySelector(${JSON.stringify("#standard-raw-"+key)});
        const box=document.querySelector(".inspector").getBoundingClientRect(),rect=target.getBoundingClientRect();
        const back={inPanel:panel.contains(target),visible:rect.top>=box.top-1&&rect.top<box.bottom,
          focused:document.activeElement===target.querySelector("summary")};
        document.querySelector(${JSON.stringify("#research-link-"+key)}).click();
        const domainElement=document.querySelector(${JSON.stringify("#"+domain)});
        const cross={mode:document.querySelector("#mode-research").getAttribute("aria-pressed"),open:domainElement.open,
          hubInside:domainElement.contains(document.querySelector(${JSON.stringify("#research-"+key+"-head")})),
          focused:document.activeElement===domainElement.querySelector("summary")};
        document.querySelector("#mode-research").click();
        document.querySelector(${JSON.stringify("#stage-research-"+key)}).click();
        const stage={open:domainElement.open,focused:document.activeElement===document.querySelector(${JSON.stringify("#research-"+key+"-head")})};
        return {back,cross,stage,
          relatedHidden:[...document.querySelectorAll('[id$="-related"]')].every(element=>element.hidden)};
      })()`);
      if(!hop.back.inPanel||!hop.back.visible||!hop.back.focused)failures.push({key,kind:"hub-to-standard",...hop.back});
      if(hop.cross.mode!=="true"||!hop.cross.open||!hop.cross.hubInside||!hop.cross.focused)failures.push({key,kind:"standard-to-research",...hop.cross});
      if(!hop.stage.open||!hop.stage.focused)failures.push({key,kind:"stage-to-research",...hop.stage});
      if(!hop.relatedHidden)failures.push({key,kind:"related-shown-without-relationship"});
      assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),contextBefore,"the asset context is preserved for "+key);
      assert.equal(await sources(),sourcesBefore,"the source identifiers do not go stale for "+key);
    }
    assert.deepEqual(failures,[],"every family completes the loop");
  });

// ---- 4D-3 synthetic folder chain for on-demand thumbnail tests ----
const THUMB_G1M=0x11111111, THUMB_G1M2=0x11111112, THUMB_KTID=0x22222222, THUMB_G1T_BASE=0x33333333;
const THUMB_H_MODEL=0xA0000001, THUMB_H_TEXTURES=0xB0000002, THUMB_H_TEX_BASE=0xC0000003;
function thumbChainFiles(count=8){
  const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
  const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
  const valueBytes=props=>cat(...props.flatMap(prop=>(prop.values??[]).map(value=>u32(value))));
  const record=(kind,{object,typeInfo=0,props=[]})=>{
    const head=kind==="IDOK"?24:28;
    const values=valueBytes(props);
    const size=head+props.length*12+values.length;
    const bytes=Buffer.alloc(size+((4-size%4)%4));
    bytes.write(kind,0,"ascii");bytes.write("0100",4,"ascii");
    bytes.writeUInt32LE(size,8);bytes.writeUInt32LE(object>>>0,12);bytes.writeUInt32LE(typeInfo>>>0,16);
    bytes.writeUInt32LE(props.length,head-4);
    props.forEach((prop,i)=>{
      const at=head+i*12;
      bytes.writeUInt32LE(prop.type,at);bytes.writeUInt32LE(prop.values?.length??0,at+4);bytes.writeUInt32LE(prop.name>>>0,at+8);
    });
    values.copy(bytes,head+props.length*12);
    return bytes;
  };
  const database=(...records)=>{
    const header=Buffer.alloc(28),body=Buffer.concat(records);
    header.write("_DOK0000",0,"ascii");header.writeUInt32LE(28,8);header.writeUInt32LE(10,12);
    header.writeUInt32LE(records.length,16);header.writeUInt32LE(28+body.length,24);
    return cat(header,body);
  };
  const db=database(
    record("IDOK",{object:THUMB_H_MODEL,typeInfo:CHAIN.typeModel,props:[
      {type:4,name:CHAIN.modelData,values:[THUMB_G1M]},{type:4,name:CHAIN.texturesState,values:[THUMB_H_TEXTURES]}]}),
    record("IDOK",{object:THUMB_H_MODEL+1,typeInfo:CHAIN.typeModel,props:[
      {type:4,name:CHAIN.modelData,values:[THUMB_G1M2]},{type:4,name:CHAIN.texturesState,values:[THUMB_H_TEXTURES]}]}),
    record("IDOK",{object:THUMB_H_TEXTURES,typeInfo:CHAIN.typeTextures,props:[
      {type:4,name:CHAIN.bindTable,values:[THUMB_KTID]}]}),
    ...Array.from({length:count},(_,i)=>record("IDOK",{object:THUMB_H_TEX_BASE+i,typeInfo:CHAIN.typeTextureStatic,props:[
      {type:4,name:CHAIN.texContext,values:[THUMB_G1T_BASE+i]}]})));
  const ktid=Buffer.alloc(count*8);
  for(let i=0;i<count;i++){ktid.writeUInt32LE(i,i*8);ktid.writeUInt32LE(THUMB_H_TEX_BASE+i,i*8+4);}
  const hex=id=>id.toString(16).padStart(8,"0");
  const files=[
    ["0x"+hex(THUMB_G1M)+".g1m", g1m()],
    ["0x"+hex(THUMB_G1M2)+".g1m", g1m()],
    ["0x"+hex(THUMB_KTID)+".ktid", ktid],
    ["objects.kidsobjdb", db]
  ];
  for(let i=0;i<count;i++){
    const blocks=Buffer.alloc(64*64*4);
    for(let p=0;p<blocks.length;p+=4){blocks[p]=(i*29+13)&255;blocks[p+1]=(i*11+7)&255;blocks[p+2]=(i*7+3)&255;blocks[p+3]=255;}
    files.push(["0x"+hex(THUMB_G1T_BASE+i)+".g1t", g1t({format:0x00,widthExp:6,heightExp:6,blocks})]);
  }
  return files;
}
const median=values=>{const s=[...values].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
const spread=values=>[Math.min(...values),Math.max(...values)];

  await t.test("on-demand texture thumbnails are bounded, cancellable, private and independent",async()=>{
    await reset("?modes=21");
    const stats=()=>evaluate('window.__EIGETSU_THUMBNAILS__.stats()');
    const flushFrames=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    assert.equal(await evaluate('document.querySelector("#texture-thumbnails-toggle").checked'),true,"on by default");
    assert.equal(await evaluate('window.__EIGETSU_THUMBNAILS__.enabled()'),true);
    assert.equal((await stats()).generated,0,"zero thumbnails before any view or request");
    // Instrument storage before any thumbnail work: no thumbnail pixels may be written.
    await evaluate(`(() => {
      window.__STORAGE_WRITES__=[];
      const setItem=localStorage.setItem.bind(localStorage);
      Object.defineProperty(localStorage,"setItem",{configurable:true,value:(k,v)=>{
        window.__STORAGE_WRITES__.push(["localStorage",k,String(v)]);return setItem(k,v);}});
      const put=IDBObjectStore.prototype.put;
      Object.defineProperty(IDBObjectStore.prototype,"put",{configurable:true,value:function(value,key){
        try{window.__STORAGE_WRITES__.push(["indexedDB",this.name,JSON.stringify(value)]);}catch{}
        return put.call(this,value,key);}});
      window.__LONGTASKS__=[];
      try{new PerformanceObserver(list=>{for(const e of list.getEntries())window.__LONGTASKS__.push(Math.round(e.duration*100)/100);})
        .observe({entryTypes:["longtask"]});}catch{}
      return true;
    })()`);
    const files=thumbChainFiles(8);
    await evaluate(`(() => {
      const transfer=new DataTransfer();
      for(const [name,bytes] of ${JSON.stringify(files.map(([name,bytes])=>[name,bytes.toString("base64")]))}){
        transfer.items.add(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],name));
      }
      const input=document.querySelector("#folder-input");input.files=transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#folder-tab").click();[...document.querySelectorAll(".asset-row")].some(x=>x.textContent.includes("0x11111111.g1m"))'),"synthetic folder indexed");
    // Warm the object index once so the three repeats measure the same path.
    await evaluate('document.querySelector("#folder-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("0x11111111.g1m")).click();document.querySelector("#folder-selection-open").click();true');
    await waitFor(()=>evaluate('document.querySelector("#linked-textures-count").textContent==="8"'),"warm model open");
    const openTimes=[];
    for(let i=0;i<3;i++){
      const ms=await evaluate(`(() => {
        const t0=performance.now();
        document.querySelector("#folder-tab").click();
        [...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("0x11111111.g1m")).click();document.querySelector("#folder-selection-open").click();
        return new Promise(resolve=>{
          const check=()=>document.querySelector("#linked-textures-count").textContent==="8"
            ? resolve(Math.round((performance.now()-t0)*100)/100) : performance.now()-t0>3000 ? resolve(null) : setTimeout(check,10);
          check();});
      })()`);
      openTimes.push(ms);
      await flushFrames();
    }
    // Opening the model renders the list but must not generate any thumbnail
    // until a row is brought into view (disclosure closed => zero intersection).
    await flushFrames();
    assert.equal((await stats()).generated,0,"zero thumbnails while the list is closed");
    assert.equal((await stats()).requests,0,"zero requests while the list is closed");
    await evaluate(`(() => {
      // Ensure the preview inspector is expanded/visible so Textures rows can intersect.
      if(document.body.classList.contains("inspector-collapsed")) document.querySelector("#expand-inspector")?.click();
      const mobileToggle=document.querySelector("#mobile-inspector-toggle");
      if(mobileToggle && mobileToggle.getAttribute("aria-expanded")==="false" && getComputedStyle(mobileToggle).display!=="none") mobileToggle.click();
      document.querySelector("#inspector-tab-textures").click();
      const disc=document.querySelector("#linked-textures-disclosure");
      disc.open=true;
      disc.scrollIntoView({block:"nearest"});
      const row=document.querySelector("#linked-textures-list li");
      if(row) row.scrollIntoView({block:"center"});
      return true;
    })()`);
    await new Promise(r=>setTimeout(r, 150));
    await waitFor(()=>evaluate('window.__EIGETSU_THUMBNAILS__.stats().generated>0'),"visible rows generate thumbnails");
    await flushFrames();
    const on=await stats();
    assert.ok(on.generated>0&&on.generated<=8,"only visible rows generated: "+on.generated);
    assert.ok(on.peakActive<=2&&on.scheduler.peakActive<=2,"bounded concurrency: "+JSON.stringify(on));
    assert.ok(on.cache.bytes<=on.cache.maxBytes&&on.cache.entries<=8,"bounded thumbnail cache: "+JSON.stringify(on.cache));
    assert.equal(await evaluate('[...document.querySelectorAll("#linked-textures-list img.texture-thumb")].filter(img=>!img.hidden&&img.src.startsWith("data:image/png")).length'),on.generated,"every generated thumbnail is shown");
    // Explicit requests for all 8 rows: measure end-to-end generation time and
    // long tasks strictly inside the thumbnail window.
    const batch=await evaluate(`(() => {
      const longBefore=window.__LONGTASKS__.length,t0=performance.now();
      document.querySelectorAll(".texture-thumb-request").forEach(b=>b.click());
      return new Promise(resolve=>{
        const check=()=>window.__EIGETSU_THUMBNAILS__.stats().cache.entries===8
          ? resolve({ms:Math.round((performance.now()-t0)*100)/100,
              longTasks:window.__LONGTASKS__.slice(longBefore)})
          : performance.now()-t0>5000 ? resolve(null) : setTimeout(check,5);
        check();});
    })()`);
    assert.ok(batch,"all 8 explicit thumbnail requests completed");
    const full=await stats();
    assert.equal(full.cache.entries,8,"bounded cache holds all 8 thumbnails");
    assert.ok(full.cache.bytes<=full.cache.maxBytes,"thumbnail cache within budget");
    assert.equal(await evaluate('[...document.querySelectorAll("#linked-textures-list img.texture-thumb")].filter(img=>img.src.startsWith("data:image/png")).length'),8,
      "8 <img> src strings present while cache holds 8 thumbnails");
    // Cancel pending work deterministically by requesting all rows then cancelling.
    await evaluate('window.__EIGETSU_THUMBNAILS__.cancelWork();[...document.querySelectorAll(".texture-thumb-request")].forEach(b=>b.click());window.__EIGETSU_THUMBNAILS__.cancelWork();true');
    await flushFrames();
    const cancelled=await stats();
    assert.ok(cancelled.cancelled>0,"obsolete thumbnail work cancelled: "+JSON.stringify(cancelled));
    assert.equal(cancelled.cache.entries,0,"thumbnail cache cleared on cancel");
    assert.equal(cancelled.cache.bytes,0,"thumbnail bytes released on cancel");
    // On-evict DOM cleanup must key <img> elements the same way as ThumbnailCache.
    assert.equal(await evaluate('[...document.querySelectorAll("#linked-textures-list img.texture-thumb")].filter(img=>img.hasAttribute("src")).length'),0,
      "on-evict removes every <img src> when the cache is cleared");
    assert.equal(await evaluate('[...document.querySelectorAll("#linked-textures-list img.texture-thumb")].filter(img=>!img.hidden).length'),0,
      "on-evict hides every <img> when the cache is cleared");
    // Disable option: no generation, preference persisted as metadata only.
    await evaluate('(()=>{const toggle=document.querySelector("#texture-thumbnails-toggle");toggle.checked=false;toggle.dispatchEvent(new Event("change"));return true;})()');
    const beforeDisabled=(await stats()).generated;
    await evaluate('document.querySelector("#linked-textures-disclosure").open=false;document.querySelector("#linked-textures-disclosure").open=true;true');
    await flushFrames();
    assert.equal(await evaluate('window.__EIGETSU_THUMBNAILS__.enabled()'),false);
    assert.equal(await evaluate('localStorage.getItem("eigetsu.texture-thumbnails.v1")'),"off");
    assert.equal(await evaluate('document.querySelector(".texture-thumb-request").hidden'),true,"button hidden when disabled");
    assert.equal((await stats()).generated,beforeDisabled,"no thumbnails generated while disabled");
    assert.equal((await stats()).cache.entries,0);
    const openDisabledMs=[];
    for(let i=0;i<3;i++){
      const ms=await evaluate(`(() => {
        const t0=performance.now();
        document.querySelector("#folder-tab").click();
        [...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("0x11111111.g1m")).click();document.querySelector("#folder-selection-open").click();
        return new Promise(resolve=>{
          const check=()=>document.querySelector("#linked-textures-count").textContent==="8"
            ? resolve(Math.round((performance.now()-t0)*100)/100)
            : performance.now()-t0>3000 ? resolve(null) : setTimeout(check,10);
          check();});
      })()`);
      openDisabledMs.push(ms);
      await flushFrames();
    }
    // Re-enable must restore descriptors and real thumbnails, not just bump the
    // cumulative generated counter (which cancel never resets).
    await evaluate('(()=>{const toggle=document.querySelector("#texture-thumbnails-toggle");toggle.checked=true;toggle.dispatchEvent(new Event("change"));return true;})()');
    assert.equal(await evaluate('document.querySelector(".texture-thumb-request").hidden'),false,
      "request button visible after re-enable");
    const reenabled=await evaluate(`(() => {
      document.querySelectorAll(".texture-thumb-request").forEach(b=>b.click());
      const t0=performance.now();
      return new Promise(resolve=>{
        const check=()=>window.__EIGETSU_THUMBNAILS__.stats().cache.entries===8
          ? resolve(true) : performance.now()-t0>5000 ? resolve(false) : setTimeout(check,5);
        check();});
    })()`);
    assert.equal(reenabled,true,"off->on repopulates descriptors and restores 8 cache entries");
    assert.equal((await stats()).cache.entries,8,"8 cache entries after off->on");
    assert.equal(await evaluate('[...document.querySelectorAll("#linked-textures-list img.texture-thumb")].filter(img=>!img.hidden&&img.src.startsWith("data:image/png")).length'),8,
      "8 rendered <img> data-URL srcs after off->on");
    const beforeMode=await stats();
    await evaluate('document.querySelector("#mode-research").click();document.querySelector("#layout-preset").value="viewport";document.querySelector("#layout-preset").dispatchEvent(new Event("change"));if(document.querySelector("#mode-research").getAttribute("aria-pressed")==="true")document.querySelector("#mode-research").click();true');
    assert.deepEqual(await stats(),beforeMode,"mode and preset switches generate no thumbnails");
    // No thumbnail pixels in any storage write.
    const writes=await evaluate('window.__STORAGE_WRITES__');
    assert.deepEqual(writes.filter(([,...rest])=>rest.some(x=>typeof x==="string"&&(x.includes("data:image/")||x.includes("|thumb64|")))),[],
      "no thumbnail pixels or thumbnail keys persisted");
    // Rapid model switching: switch to a second model while thumbnails load.
    await evaluate('document.querySelector("#folder-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("0x11111112.g1m")).click();document.querySelector("#folder-selection-open").click();true');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="0x11111112.g1m"&&window.__EIGETSU_THUMBNAILS__.stats().cache.entries===0'),"rapid switch cleared prior thumbnails");
    t.diagnostic("THUMBNAIL_PERF "+JSON.stringify({openEnabledMs:openTimes,
      openMedian:median(openTimes),openSpread:spread(openTimes),
      visibleGenerated:on.generated,peakActive:on.peakActive,
      cache:full.cache,generationMs:full.generationMs,batchMs:batch.ms,batchLongTasks:batch.longTasks,
      openDisabledMs,openDisabledMedian:median(openDisabledMs),openDisabledSpread:spread(openDisabledMs),
      longTasks:await evaluate('window.__LONGTASKS__')}));
  });
});
