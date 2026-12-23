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

// Every id of index.html at the Phase 4A base commit (c86514b).
const BASELINE_IDS = ["approx-badge","archive-link","asset-evidence","asset-folder","asset-info","asset-instructions","asset-message","asset-names","asset-names-card","asset-names-more","asset-open","asset-preview-note","asset-status","asset-subtitle","asset-title","assignment-linked","assignment-missing","assignment-required","auto-assign","auto-link","autolink-status","bind-rows","bind-scroll","bind-summary","bind-wrap","camera-preview","camera-preview-canvas","catalog-asset","catalog-clear","catalog-content","catalog-evidence","catalog-filters","catalog-folder","catalog-import-status","catalog-info","catalog-input","catalog-inspector","catalog-instructions","catalog-load","catalog-message","catalog-open","catalog-panel","catalog-remove","catalog-status","catalog-subtitle","catalog-tab","catalog-title","clear","close-help","cloth-coll-controls","cloth-mesh-overlay","cloth-mesh-panel","cloth-mesh-rows","cloth-mesh-scroll","cloth-mesh-summary","cloth-reconstruct-evidence","cloth-reconstruct-overlay","coll-overlay","coll-panel","coll-rows","coll-scroll","coll-summary","collapse-inspector","collapse-library","collision-controls","collision-overlay","collision-source","cull-button","dae-export","diagnostics-button","diagnostics-button-2","diagnostics-clear","diagnostics-close","diagnostics-count","diagnostics-count-2","diagnostics-empty","diagnostics-list","diagnostics-popover","dialogue-link","done-help","drop-overlay","dynamics-all-grids","dynamics-anchoring","dynamics-anchoring-note","dynamics-bend","dynamics-collision","dynamics-collision-note","dynamics-collision-summary","dynamics-compliance","dynamics-compliance-label","dynamics-damping","dynamics-damping-label","dynamics-derived-note","dynamics-distance-rows","dynamics-distances","dynamics-distances-note","dynamics-distances-summary","dynamics-evidence","dynamics-gravity","dynamics-gravity-label","dynamics-grid","dynamics-iterations","dynamics-iterations-label","dynamics-labels","dynamics-overlay","dynamics-panel","dynamics-pins","dynamics-play","dynamics-raw","dynamics-raw-rows","dynamics-record-rows","dynamics-records","dynamics-records-note","dynamics-records-summary","dynamics-reset","dynamics-section","dynamics-shear","dynamics-status","dynamics-substeps","dynamics-substeps-label","dynamics-tethers","efpl-dvs-note","efpl-dvs-rows","efpl-dvs-section","efpl-hex","efpl-note","efpl-rows","efpl-scroll","efpl-summary","efpl-wrap","expand-inspector","expand-library","fbx-export","file-info","file-info-section","file-input","files-tab","filter-duplicates","filter-ext","filter-identity","fit","folder-cancel","folder-choose","folder-clear","folder-forget","folder-input","folder-inspector","folder-more","folder-panel","folder-reconnect","folder-remember","folder-standard","folder-status","folder-storage-status","folder-tab","folder-why","folder-why-text","fullscreen-toggle","g1co-panel","g1co-rows","g1co-scroll","g1co-summary","g1co-view-note","g1co-wrap","g1cox-rows","g1cox-scroll","g1cox-summary","g1cox-wrap","g1e-blocks","g1e-matrix","g1e-scroll","g1e-summary","g1e-types","g1e-wrap","g1em-offsets","g1em-rows","g1em-scroll","g1em-summary","g1em-wrap","g1mx-entry","g1mx-entry-label","g1mx-entry-note","g1p-ep-rows","g1p-gp-rows","g1p-jp-rows","g1p-note","g1p-scroll","g1p-sp-rows","g1p-summary","g1p-wrap","g1s-detail","g1s-graph","g1s-index-rows","g1s-issues","g1s-rows","g1s-scroll","g1s-strings","g1s-summary","g1s-wrap","gltf-export","grid-button","grp-rows","grp-scroll","grp-summary","grp-wrap","help","help-dialog","help-title","i-close","i-cube","i-download","i-film","i-fit","i-folder","i-grid","i-help","i-image","i-open","i-orbit","i-search","identity-badge","inspector-overview","inspector-panel-model","inspector-panel-more","inspector-panel-overview","inspector-panel-textures","inspector-tab-model","inspector-tab-more","inspector-tab-overview","inspector-tab-textures","joints-detail","joints-list","joints-panel","joints-summary","kidsdb-rows","kidsdb-scroll","kidsdb-summary","kidsdb-wrap","kind-label","kscl-canvas","kscl-evidence","kscl-mode","kscl-preview-note","kscl-rows","kscl-scroll","kscl-summary","kscl-wrap","ktf2-rows","ktf2-scroll","ktf2-summary","ktf2-wrap","kts-join","kts-rows","kts-scroll","kts-summary","kts-wrap","ktsr-controls","ktsr-entry","ktsr-note","ktsr-play","ktsr-play-status","ktsr-rows","ktsr-save","ktsr-scroll","ktsr-summary","ktsr-wrap","label-aliases","label-close","label-dialog","label-evidence","label-form","label-model","label-name","label-title","label-variant","layout-preset","layout-reset","library-count","library-list","linked-textures-count","linked-textures-disclosure","linked-textures-list","mesh-group-list","mesh-groups","mobile-inspector-toggle","model-canvas","model-controls","motion-blend","motion-blend-label","motion-blend-select","motion-camera","motion-camera-list","motion-camera-panel","motion-clear","motion-discover","motion-discovery-list","motion-discovery-status","motion-frame-readout","motion-input","motion-load","motion-loop","motion-play","motion-select","motion-status","motion-time","motion-unknown","motion-unknown-list","movie-note","movie-summary","movie-video","movie-wrap","mtl-rows","mtl-scroll","mtl-summary","mtl-trailing-rows","mtl-wrap","notice","nuno-overlay","nuno-panel","nuno-rows","nuno-scroll","nuno-summary","obj-export","objdb-detail","objdb-detail-rows","objdb-detail-summary","objdb-evidence","objdb-parent","objdb-rows","objdb-scroll","objdb-summary","objdb-wrap","oid-rows","oid-scroll","oid-summary","oid-wrap","oneoff-caption","oneoff-evidence","oneoff-fields","oneoff-head","oneoff-hex","oneoff-rows","oneoff-scroll","oneoff-summary","oneoff-unknown","oneoff-wrap","open","params-help","params-list","params-note","params-panel","params-summary","png-export","preview-back","preview-inspector","preview-notice","preview-panel","preview-shortcut","rail-note","rail-title","ramp-use","retry-autolink","rigbin-rows","rigbin-scroll","rigbin-summary","rigbin-wrap","sample-note","sampler-evidence-rows","sampler-list","sampler-panel","sampler-policy-line","sampler-restore-all","search","session-reset","session-restore","session-status","sid-columns","sid-head","sid-rows","sid-scroll","sid-summary","sid-wrap","splitter-inspector","splitter-library","splitter-timeline","stage-block","stage-camera","stage-camera-collision","stage-camera-focus","stage-camera-guide","stage-camera-mode","stage-camera-noclip","stage-camera-reset","stage-camera-sensitivity","stage-camera-speed","stage-detail","stage-detail-rows","stage-detail-summary","stage-evidence","stage-list","stage-note","stage-object-rows","stage-object-scroll","stage-object-summary","stage-placement","stage-placement-canvas","stage-placement-evidence","stage-placement-summary","stage-placement-toggle","stage-real-mesh","stage-real-mesh-evidence","stage-real-mesh-summary","stage-real-mesh-toggle","stage-rows","stage-scroll","stage-summary","stage-warnings","stage-warnings-count","status-cache","status-counts","status-folder","status-folder-dot","status-indexing","status-loading-slot","submesh","submesh-note","summary-grid","surface","surface-entry","surface-entry-label","surface-warning","swg-rows","swg-scroll","swg-summary","swg-wrap","tablet-inspector-back","tablet-inspector-jump","texinfo-rows","texinfo-scroll","texinfo-summary","texinfo-wrap","texture-assignment","texture-assignment-note","texture-assignment-state","texture-canvas","texture-controls","texture-entry","texture-progress","texture-progress-close","texture-progress-detail","texture-progress-fill","texture-progress-percent","texture-progress-spinner","texture-progress-title","texture-progress-track","texture-slice","texture-slice-label","texture-slice-note","texture-wrap","texture-zoom","timeline","timeline-collapse","toon-note","toon-status","toon-toggle","topbar-folder-button","topbar-folder-dot","topbar-folder-name","topbar-progress","topbar-progress-fill","topbar-progress-text","topology-overlay","try-sample","type-filter","type-filter-label","view-badge","view-error","view-hint","viewport","viewport-background","viewport-background-note","wire"];
// The only ids 4A adds.
const NEW_IDS = ["mode-switch","mode-standard","mode-research","mode-badge","research-area",
  "research-heading","research-note","research-shaders","research-groups","research-physics",
  "research-bindings","research-sound","research-disclosure"];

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
    assert.equal(placeholders.length,5,"five research domains");
    assert.deepEqual(placeholders.map(entry=>entry.id).sort(),
      ["research-bindings","research-groups","research-physics","research-shaders","research-sound"]);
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
    assert.equal(await evaluate('document.querySelector("#inspector-tab-overview").getAttribute("aria-selected")'),"true");
    assert.equal(await evaluate('document.querySelector("#research-disclosure").open'),true,"the disclosure opens");
    assert.equal(await evaluate('document.activeElement === document.querySelector("#research-disclosure summary")'),true,"focus moves to the target");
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

  await t.test("the id inventory only gained the new mode ids",async()=>{
    const html=await readFile(new URL("../src/index.html",import.meta.url),"utf8");
    const ids=[...html.matchAll(/id="([^"]+)"/g)].map(match=>match[1]);
    const current=new Set(ids);
    const missing=BASELINE_IDS.filter(id=>!current.has(id));
    assert.deepEqual(missing,[],"no existing id was removed");
    const added=[...current].filter(id=>!BASELINE_IDS.includes(id)).sort();
    assert.deepEqual(added,[...NEW_IDS].sort(),"only the additive mode ids are new");
  });
});