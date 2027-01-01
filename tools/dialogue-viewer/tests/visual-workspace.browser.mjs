// Synthetic browser regressions: primary dialogue results stay reachable even
// with a long observed catalogue; evidence remains operable and unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { ENTRIES, openPage, delay } from "./catalogue-browser-helper.mjs";

const measure = `(() => {
 const q=s=>document.querySelector(s), r=s=>q(s)?.getBoundingClientRect(), y=s=>r(s)?.top+scrollY;
 return {top:y("#result-list"),height:r("#result-list").height, width:r("#result-list").width,
   main:r(".main-content").width,footer:y(".eigetsu-site-footer"),
   source:document.documentElement.dataset.dialogueSource,
   scrollWidth:document.documentElement.scrollWidth,viewport:innerWidth,
   catalogueOpen:q("#research-catalogue-disclosure")?.open,
   statsOpen:q("#research-container-disclosure")?.open,
   tree:q("#catalogue-research-nav").querySelectorAll(".catalogue-tree-entry").length,
   ids:DialogueFatesr.state.ids.slice(), caveat:q("#mode-research").textContent.includes("identity is never assumed")};
})()`;
for (const entry of ENTRIES) {
 test(`${entry}: results precede long catalogue, are wide and never overlap footer`, async t => {
   const p=await openPage(t,entry,{width:1366,height:768});
   await p.loadFolderA();
   await p.evaluate('DialogueFatesr.setMode("research"); window.scrollTo(0,0)');
   await delay(120);
   const before=await p.evaluate(measure);
   assert.ok(before.top<650,`primary result starts at ${before.top}px`);
   assert.ok(before.height>=300);
   assert.ok(before.tree>40);
   assert.equal(before.catalogueOpen,false);
   assert.equal(before.statsOpen,false);
   assert.equal(before.caveat,true);
   await p.evaluate('document.querySelector("#research-catalogue-disclosure > summary").click(); document.querySelector("#research-container-disclosure > summary").click()');
   await delay(120);
   const expanded=await p.evaluate(measure);
   assert.equal(expanded.catalogueOpen,true); assert.equal(expanded.statsOpen,true);
   assert.equal(expanded.tree,before.tree); assert.deepEqual(expanded.ids,before.ids);
   assert.equal(expanded.top,before.top,"evidence expansion must not displace results");
   // Raw and native order remain opt-in evidence toggles.
   await p.evaluate('document.getElementById("catalogue-raw-order").click()');
   assert.ok(await p.evaluate('document.querySelector("#catalogue-research-nav").textContent.includes("Catalogue evidence by observed run")'));
   await p.evaluate('document.querySelector("#research-catalogue-disclosure > summary").click(); document.querySelector("#research-container-disclosure > summary").click(); DialogueFatesr.setMode("story"); window.scrollTo(0,0)');
   await delay(120);
   const story=await p.evaluate(measure);
   assert.ok(story.width>story.main*0.8,`Story uses ${story.width} of ${story.main}px`);
   assert.ok(story.height>=300);
   if (Number.isFinite(story.footer)) assert.ok(story.footer>=story.top+story.height);
   await p.resize(390,844);
   await p.evaluate('DialogueFatesr.setMode("research"); window.scrollTo(0,0)');
   await delay(120);
   const phone=await p.evaluate(measure);
   assert.ok(phone.top<750,`phone results start at ${phone.top}px`);
   assert.ok(phone.scrollWidth<=phone.viewport,"no horizontal overflow");
   if(Number.isFinite(phone.footer)) assert.ok(phone.footer>=phone.top+phone.height);
   assert.deepEqual(phone.ids,before.ids);
 });
}
for (const entry of ENTRIES) {
 test(`${entry}: collapsed evidence preserves mapping and catalogue status`, async t => {
   const p=await openPage(t,entry,{width:1366,height:768});
   await p.loadFolderA();
   await p.evaluate('DialogueFatesr.setMode("research"); window.scrollTo(0,0)');
   await delay(120);
   const status=await p.evaluate(`(() => {
     const cat=document.getElementById("catalogue-research-source"), map=document.getElementById("mapping-status");
     DialogueFatesr.applyAssociations({base:DialogueFatesr.state.groupStarts[0], associations:[]});
     return {region:cat.closest(".research-supplement").getAttribute("role"), catalogue:cat.checkVisibility(), catalogueText:cat.textContent, mapping:map.checkVisibility(), mappingText:map.textContent, insideDisclosure:!!cat.closest("details")||!!map.closest("details")};
   })()`);
   assert.equal(status.region,"region");
   assert.equal(status.insideDisclosure,false);
   assert.equal(status.catalogue,true); assert.match(status.catalogueText,/loaded/i);
   assert.equal(status.mapping,true); assert.match(status.mappingText,/Unclassified/);
   // Failure statuses are not concealed by a closed catalogue disclosure.
   await p.evaluate('__t.pickArchive("bad:synthetic unsupported profile","broken.bin")');
   await delay(350);
   const failed=await p.evaluate('({closed:!document.getElementById("research-catalogue-disclosure").open, visible:document.getElementById("catalogue-research-source").checkVisibility(), text:document.getElementById("catalogue-research-source").textContent})');
   assert.equal(failed.closed,true); assert.equal(failed.visible,true); assert.match(failed.text,/unsupported|not.*valid|could not|failed/i);
 });
}
for (const entry of ENTRIES) {
 test(`${entry}: inspecting catalogue entry focuses visible results`, async t => {
   const p=await openPage(t,entry,{width:1366,height:768});
   await p.loadFolderA();
   await p.evaluate('DialogueFatesr.setMode("research"); window.scrollTo(0,0)');
   await delay(120);
   await p.evaluate('DialogueFatesr.applyAssociations(null); document.querySelector("#research-catalogue-disclosure > summary").click(); document.querySelectorAll("#catalogue-research-nav details").forEach(d=>d.open=true)');
   await delay(120);
   // Scroll to the exact interactive catalogue entry, then click it normally.
   await p.evaluate('__t.treeButton("D1","research").scrollIntoView({block:"center"})');
   const offscreen=await p.evaluate('document.getElementById("result-list").getBoundingClientRect().top');
   assert.ok(offscreen<0,"catalogue navigation leaves result pane above viewport");
   await p.click('__t.treeButton("D1","research")');
   const inspected=await p.evaluate(`(() => {
     const list=document.getElementById("result-list"), target=list.querySelector(".nav-target"), box=list.getBoundingClientRect();
     return {focused:document.activeElement===list, top:box.top, target:!!target, targetInside:!!target&&target.getBoundingClientRect().top>=box.top-2};
   })()`);
   assert.equal(inspected.focused,true); assert.ok(inspected.top>=-2 && inspected.top<768,`result pane top=${inspected.top}`);
   assert.equal(inspected.target,true); assert.equal(inspected.targetInside,true);
 });
}
