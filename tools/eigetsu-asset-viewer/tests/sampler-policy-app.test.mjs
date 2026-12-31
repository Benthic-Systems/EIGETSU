// SPDX-License-Identifier: GPL-3.0-only
// Runs the sampler policy inspector block from app.js in a minimal DOM so the
// panel, evidence rows, per-material overrides and viewport handoff are checked
// without a browser. Synthetic material data only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {materialGroupMap,assignableTargets,stageAssignmentIndex} from "../src/materials.js";
import {ROLES,MATERIAL_EVIDENCE_ROWS,classifyMaterialRole,classifyTextureRole,roleForTextureSelection,mergeRoleClassifications,resolveSamplerPolicy,policySummary,roleLabel,SAMPLER_POLICY_VERSION,UNKNOWN_ENGINE_STATE} from "../src/sampler-policy.js";

const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
const start=app.indexOf("// ---- Sampler approximation policy ----");
const end=app.indexOf("// ---- end Sampler approximation policy ----");
const listenersStart=app.indexOf("// ---- Sampler policy controls ----");
const listenersEnd=app.indexOf("// ---- end Sampler policy controls ----");
assert.ok(start>=0&&end>start,"the sampler policy block is present in app.js");
assert.ok(listenersStart>=0&&listenersEnd>listenersStart,"the sampler policy controls are wired in app.js");
const surfaceStart=app.indexOf("function applySurfaceTexture(){");
const surfaceEnd=app.indexOf("function textureItems(){");
const setStart=app.indexOf("// Role of the manually previewed texture");
const setEnd=app.indexOf("let stageRows=");
assert.ok(surfaceStart>=0&&surfaceEnd>surfaceStart,"the surface preview block is present in app.js");
assert.ok(setStart>=0&&setEnd>setStart,"the manual surface selection block is present in app.js");
const autoStart=app.indexOf("function autoAssignTextures(){");
const autoEnd=app.indexOf("// ---- Automatic texture linking ----");
const surfaceOptionsStart=app.indexOf("function surfaceEntryOptions(){");
const surfaceOptionsEnd=app.indexOf("function applySurface(){");
assert.ok(autoStart>=0&&autoEnd>autoStart,"the auto-assignment block is present in app.js");
assert.ok(surfaceOptionsStart>=0&&surfaceOptionsEnd>surfaceOptionsStart,"the surface option block is present in app.js");

function element(){
  const listeners=new Map();
  return {hidden:false,disabled:false,value:"",textContent:"",children:[],type:"",className:"",
    addEventListener(type,fn){listeners.set(type,fn);},
    dispatch(type){listeners.get(type)?.({type});},
    replaceChildren(...items){this.children=items;},
    append(...items){this.children.push(...items);},
    setAttribute(){},remove(){}};
}
function harness({previewRole = null, assignedRoles = new Map(), surface = "", surfaceMode = null} = {}){
  const elements=new Map(),viewportCalls=[];
  let groupCalls=0;
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const node=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text===undefined?"":String(text);n.className=cls;return n;};
  const option=(value,label)=>{const o=element();o.value=String(value);o.textContent=label;return o;};
  const viewport={
    setSamplerOverrides(overrides){viewportCalls.push(["overrides",[...overrides]]);},
    setMaterialRoles(roles){viewportCalls.push(["roles",[...roles]]);}
  };
  const countedGroupMap=(...args)=>{groupCalls++;return materialGroupMap(...args);};
  const context={$,node,option,fmt:String,viewport,materialGroupMap:countedGroupMap,currentSurfaceRole:()=>surfaceMode==="manual"&&surface?previewRole:null,
    autoMaterialRoles:assignedRoles,surface,surfaceRole:previewRole??ROLES.UNKNOWN,
    ROLES,MATERIAL_EVIDENCE_ROWS,classifyMaterialRole,mergeRoleClassifications,resolveSamplerPolicy,policySummary,roleLabel,
    SAMPLER_POLICY_VERSION,UNKNOWN_ENGINE_STATE};
  const ui=runInNewContext(app.slice(start,end)+app.slice(listenersStart,listenersEnd)+
    ";function recordMaterialAssignment(item,roles){autoMaterialRoles=roles instanceof Map?roles:new Map();};({renderSamplerPolicy,renderSamplerRows,restoreSamplerDefaults,setSamplerOverride,setAssigned:roles=>{autoMaterialRoles=roles;},assigned:()=>autoMaterialRoles,samplerRoles:()=>samplerRoles,samplerOverrides:()=>samplerOverrides})",context);
  return {ui,$,viewportCalls,groupCalls:()=>groupCalls};
}
const model={materialCount:2,
  textureStages:[{material:0,type:3},{material:1,type:1}],
  materialParams:[{params:[{name:"rampIndex"}]}],
  materialBindings:[{material:1,group:0}]};

test("every sampler panel element exists in index.html",()=>{
  const ids=new Set([...html.matchAll(/id="([^"]+)"/g)].map(match=>match[1]));
  for(const id of ["sampler-panel","sampler-restore-all","sampler-policy-line","sampler-evidence-rows","sampler-list"])
    assert.ok(ids.has(id),"missing #"+id);
  const used=[...app.slice(start,end).matchAll(/\$\("([^"]+)"\)/g)].map(match=>match[1]);
  for(const id of used)assert.ok(ids.has(id),"app.js references missing #"+id);
});

test("the inspector keeps Decoded, Attributed and Reconstructed as separate rows",()=>{
  const {ui,$}=harness();
  ui.renderSamplerPolicy(model);
  const rows=$("sampler-evidence-rows").children;
  assert.equal(rows.length,MATERIAL_EVIDENCE_ROWS.length);
  const text=rows.map(row=>row.children.map(cell=>cell.textContent).join(" | ")).join("\n");
  for(const expected of ["Decoded · Geometry","Attributed · Shader family","Attributed · Exact shader set","Reconstructed · Sampler settings",
    "Verified","Strongly supported","Unknown","Approximation - Hypothesis"])
    assert.ok(text.includes(expected),expected);
  assert.doesNotMatch(text,/overall (score|confidence)/i);
});

test("the active policy line says the original sampler state is Unknown",()=>{
  const {ui,$}=harness();
  ui.renderSamplerPolicy(model);
  assert.match($("sampler-policy-line").textContent,/Active preview policy v1/);
  assert.match($("sampler-policy-line").textContent,/Original engine sampler state is Unknown/);
  assert.equal($("sampler-panel").hidden,false);
});

test("per-material roles come from decoded usage and stay Unknown without evidence",()=>{
  const {ui,viewportCalls}=harness();
  ui.renderSamplerPolicy(model);
  const roles=ui.samplerRoles();
  assert.equal(roles.get(0).role,ROLES.NORMAL_MAP);
  assert.equal(roles.get(0).evidence,"Verified");
  assert.equal(roles.get(1).role,ROLES.BASE_COLOUR);
  assert.deepEqual(JSON.parse(JSON.stringify(viewportCalls.find(call=>call[0]==="roles")[1])),[[0,"normal-map"],[1,"base-colour"]]);
  const unknown=harness();
  unknown.ui.renderSamplerPolicy({materialCount:1,textureStages:[],materialParams:[],materialBindings:null});
  assert.equal(unknown.ui.samplerRoles().get(0).role,ROLES.UNKNOWN);
  assert.equal(unknown.ui.samplerRoles().get(0).source,"fallback");
  assert.equal(unknown.viewportCalls.find(call=>call[0]==="roles")[1].length,0,"an Unknown role is never sent as a guess");
});

test("manual overrides take precedence and restore returns to defaults",()=>{
  const {ui,$}=harness();
  ui.renderSamplerPolicy(model);
  let row=$("sampler-list").children[0];
  let [label,filterField,addressField,effective,restore]=row.children;
  let filter=filterField.children.find(n=>n.tag==="select")||filterField.children[1];
  let address=addressField.children.find(n=>n.tag==="select")||addressField.children[1];
  assert.match(label.textContent,/Material 0/);
  assert.match(effective.textContent,/Effective: Linear · Repeat/);
  filter.value="nearest";filter.dispatch("change");
  assert.deepEqual(JSON.parse(JSON.stringify(ui.samplerOverrides().get(0))),{filter:"nearest"});
  assert.match($("sampler-policy-line").textContent,/1 manual override/);
  row=$("sampler-list").children[0]; effective=row.children[3];
  assert.match(effective.textContent,/Effective: Nearest · Repeat/);
  address=row.children[2].children.find(n=>n.tag==="select")||row.children[2].children[1];
  address.value="mirror";address.dispatch("change");
  assert.deepEqual(JSON.parse(JSON.stringify(ui.samplerOverrides().get(0))),{filter:"nearest",address:"mirror"});
  row=$("sampler-list").children[0]; effective=row.children[3];
  assert.match(effective.textContent,/Nearest · Mirror/);
  restore=row.children[4];
  restore.dispatch("click");
  assert.equal(ui.samplerOverrides().size,0);
  row=$("sampler-list").children[0]; effective=row.children[3];
  assert.match(effective.textContent,/Effective: Linear · Repeat/);
  filter=row.children[1].children.find(n=>n.tag==="select")||row.children[1].children[1];
  filter.value="linear";filter.dispatch("change");
  $("sampler-restore-all").dispatch("click");
  assert.equal(ui.samplerOverrides().size,0);
});

test("a model without materials hides the sampler panel",()=>{
  const {ui,$}=harness();
  ui.renderSamplerPolicy({materialCount:null});
  assert.equal($("sampler-panel").hidden,true);
  assert.equal($("sampler-list").children.length,0);
});

test("a material with diffuse and normal stages reports the assigned texture's role",()=>{
  const {ui}=harness();
  ui.renderSamplerPolicy({materialCount:1,textureStages:[{material:0,type:1},{material:0,type:3}],
    materialParams:[],materialBindings:null});
  const info=ui.samplerRoles().get(0);
  assert.equal(info.role,ROLES.BASE_COLOUR,"the diffuse stage is the assigned texture, not a conflict");
  assert.equal(info.evidence,"Hypothesis");
  ui.renderSamplerPolicy({materialCount:1,textureStages:[{material:0,type:3},{material:0,type:16}],
    materialParams:[],materialBindings:null});
  assert.equal(ui.samplerRoles().get(0).role,ROLES.UNKNOWN,"two non-diffuse stages have no single assigned texture");
});

test("overrides survive re-rendering the same model and reset for another",()=>{
  const {ui}=harness();
  const model={materialCount:1,textureStages:[{material:0,type:1}]};
  ui.renderSamplerPolicy(model);
  ui.setSamplerOverride(0,"filter","nearest");
  assert.equal(ui.samplerOverrides().size,1);
  ui.renderSamplerPolicy(model);
  assert.equal(ui.samplerOverrides().size,1,"the same model keeps its manual override");
  ui.renderSamplerPolicy({materialCount:1,textureStages:[{material:0,type:1}]});
  assert.equal(ui.samplerOverrides().size,0,"a different model starts from the defaults");
});

test("role indexing scans the stage table and bindings once",()=>{
  const {ui,groupCalls}=harness();
  const materialCount=200;
  const model={materialCount,
    textureStages:Array.from({length:materialCount},(_,i)=>({material:i,type:1})),
    materialParams:[{params:[{name:"albedo"}]}],
    materialBindings:Array.from({length:materialCount},(_,i)=>({material:i,group:0}))};
  ui.renderSamplerPolicy(model);
  assert.equal(groupCalls(),1,"materialGroupMap is built once, not once per material");
  assert.equal(ui.samplerRoles().size,materialCount);
  assert.equal(ui.samplerRoles().get(199).role,ROLES.BASE_COLOUR);
});

function surfaceHarness(){
  const elements=new Map(),uploads=[],materialUploads=[];
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const context={
    $,
    viewport:{setTexture:(image,role)=>uploads.push({image,role}),setMaterialTextures(map){materialUploads.push(map.size);}},
    surfaceWarning(){},
    textureItem:id=>id==="a"?{id:"a",data:{textures:[{supported:true}]}}:null,
    getTexture:()=>({rgba:new Uint8Array(4),width:1,height:1}),
    surface:"a",surfaceIndex:0,previewModelItem:null,
    selected:()=>({kind:"texture"}),
    surfaceTargets:()=>[],
    stageRows:[{status:"assigned",entry:{itemId:"a",index:0},stage:{type:16}}],
    roleForTextureSelection,ROLES,
    surfaceOptions(){},applySurface(){},markStageActive(){}
  };
  const ui=runInNewContext(app.slice(surfaceStart,surfaceEnd)+app.slice(setStart,setEnd)+
    ";let refreshCount=0;function renderSamplerRows(){refreshCount++;};({applySurfaceTexture,setSurface,clearSurfaceSelection,recordMaterialAssignment,materialAssignmentFor,role:()=>surfaceRole,current:()=>currentSurfaceRole(),refresh:()=>refreshCount})",context);
  return {ui,uploads,materialUploads};
}

test("a manual preview uploads the selected stage's sampler role",()=>{
  const {ui,uploads}=surfaceHarness();
  assert.equal(ui.setSurface("a",0,16),true);
  assert.equal(ui.role(),ROLES.TOON_RAMP);
  ui.applySurfaceTexture();
  assert.equal(uploads.at(-1).role,ROLES.TOON_RAMP,
    "the renderer receives the toon-ramp role (Clamp), not Unknown (Repeat)");
  ui.setSurface("a",0);
  assert.equal(ui.role(),ROLES.TOON_RAMP,"without an explicit usage the matching stage row supplies the role");
  assert.ok(ui.refresh() >= 2,"selecting a stage refreshes the inspector rows");
});

test("auto-assignment is not labelled as a manual preview",()=>{
  const {ui}=surfaceHarness();
  ui.setSurface("a",0,1,"auto");
  assert.equal(ui.role(),ROLES.BASE_COLOUR);
  assert.equal(ui.current(),null,"auto assignment uses the per-material roles, not the preview role");
  ui.setSurface("a",0,1);
  assert.equal(ui.current(),ROLES.BASE_COLOUR,"a manual selection reports its role");
});

test("clearing the surface refreshes the sampler rows",()=>{
  const {ui}=surfaceHarness();
  ui.setSurface("a",0,16);
  const before=ui.refresh();
  ui.clearSurfaceSelection();
  assert.equal(ui.current(),null);
  assert.equal(ui.role(),ROLES.UNKNOWN);
  assert.ok(ui.refresh()>before,"clearing refreshes the inspector rows");
});

test("clearing the surface releases auto-assigned material textures",()=>{
  const {ui,materialUploads}=surfaceHarness();
  ui.setSurface("a",0,1,"auto");
  const before=materialUploads.length;
  ui.clearSurfaceSelection();
  assert.ok(materialUploads.length>before);
  assert.equal(materialUploads.at(-1),0,"the GPU material assignment is cleared with the selection");
});

test("an unassigned toon-only material reports the fallback texture's role",()=>{
  const fallback=harness({previewRole:ROLES.BASE_COLOUR,surface:"tex"});
  fallback.ui.renderSamplerPolicy({materialCount:1,textureStages:[{material:0,type:16}]});
  const row=fallback.$("sampler-list").children[0];
  assert.match(row.children[0].textContent,/Base colour \(fallback preview texture\)/);
  assert.match(row.children[3].textContent,/Effective: Linear · Repeat/);
  const assigned=harness({surface:"tex"});
  assigned.ui.renderSamplerPolicy({materialCount:1,textureStages:[{material:0,type:16}]});
  assigned.ui.setAssigned(new Map([[0,ROLES.TOON_RAMP]]));
  assigned.ui.renderSamplerRows();
  assert.match(assigned.$("sampler-list").children[0].children[0].textContent,/Toon ramp \(assigned texture\)/);
  assert.match(assigned.$("sampler-list").children[0].children[3].textContent,/Effective: Linear · Clamp/);
});

test("material assignments survive a re-render of the same model",()=>{
  const {ui}=surfaceHarness();
  const model={id:"m"};
  ui.recordMaterialAssignment(model,new Map([[0,ROLES.TOON_RAMP]]),[{material:0,itemId:"a",index:0}]);
  const kept=ui.materialAssignmentFor(model);
  assert.equal(kept.keep,true);
  assert.equal(kept.roles.get(0),ROLES.TOON_RAMP);
  assert.equal(kept.surfaces.length,1,"export targets survive with the textures");
  assert.equal(kept.surfaces[0].material,0);
  const other=ui.materialAssignmentFor({id:"other"});
  assert.equal(other.keep,false);
  assert.equal(other.roles.size,0);
  assert.equal(other.surfaces.length,0);
});

test("the inspector reports the manual preview role, not the material default",()=>{
  const {ui,$}=harness({previewRole:ROLES.TOON_RAMP,surface:"tex",surfaceMode:"manual"});
  ui.renderSamplerPolicy({materialCount:1,textureStages:[{material:0,type:1}]});
  const label=$("sampler-list").children[0].children[0].textContent;
  const effective=$("sampler-list").children[0].children[3].textContent;
  assert.match(label,/Toon ramp \(manual preview\)/);
  assert.match(effective,/Effective: Linear · Clamp/);
});

test("shared parameter groups are classified once",()=>{
  const {ui}=harness();
  let reads=0;
  const param={get name(){reads++;return "albedo";}};
  const materialCount=200;
  const model={materialCount,textureStages:[],materialParams:[{params:[param]}],
    materialBindings:Array.from({length:materialCount},(_,i)=>({material:i,group:0}))};
  ui.renderSamplerPolicy(model);
  assert.ok(reads<=1,"the group's parameter name is read once, not once per material");
  assert.equal(ui.samplerRoles().get(199).role,ROLES.BASE_COLOUR);
});

test("the policy line keeps reporting overrides after a re-render",()=>{
  const {ui,$}=harness();
  const model={materialCount:1,textureStages:[{material:0,type:1}]};
  ui.renderSamplerPolicy(model);
  ui.setSamplerOverride(0,"filter","nearest");
  ui.renderSamplerPolicy(model);
  assert.match($("sampler-policy-line").textContent,/1 manual override/);
  ui.restoreSamplerDefaults();
  assert.match($("sampler-policy-line").textContent,/viewer defaults/);
});

function autoHarness({fail = false, failDecode = false} = {}) {
  const refreshCalls = [], roleUploads = [], elements = new Map();
  const element = () => ({
    hidden: false, value: "", children: [],
    replaceChildren(...items) { this.children = items; },
    append(...items) { this.children.push(...items); },
    get options() { return this.children; }
  });
  const $ = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const option = (value, label) => { const o = element(); o.value = String(value); o.textContent = label; return o; };
  const item = {id: "a", name: "a.g1t", data: {textures: [{supported: true, width: 1, height: 1, formatName: "RGBA8"}]}};
  const textureItem = id => id === "a" ? item : null;
  const surfaceSelect = $("surface");
  surfaceSelect.children = [option("", "None"), option("a", "a.g1t")];
  surfaceSelect.value = "a";
  const context = {
    stageRows: [{status: "assigned", material: 0, stage: {type: 1},
      entry: {itemId: "a", index: 0, itemName: "a.g1t"}}],
    assignableTargets, stageAssignmentIndex, classifyTextureRole, roleForTextureSelection, ROLES,
    textureItem, allTextureItems: () => [item],
    getTexture: () => {
      if (failDecode) throw new Error("decode failed");
      return {rgba: new Uint8Array(4), width: 1, height: 1};
    },
    previewModelItem: null, selected: () => ({}),
    viewport: {
      setTexture() {},
      setMaterialTextures(map) { if (fail && map.size) throw new Error("upload failed"); },
      setMaterialRoles(map) { roleUploads.push(map.size); }
    },
    refreshStagePanel() {}, applySurface() {},
    $, option,
    surface: "", surfaceIndex: -1, autoSurfaces: [],
    renderSamplerRows() { refreshCalls.push(1); }
  };
  const ui = runInNewContext(app.slice(surfaceOptionsStart, surfaceOptionsEnd) + app.slice(setStart, setEnd) + app.slice(autoStart, autoEnd) +
    ";({autoAssignTextures,setSurface,assigned:()=>autoMaterialRoles,surfaces:()=>autoSurfaces,surface:()=>surface,surfaceMode:()=>surfaceMode})", context);
  return {ui, refreshCalls, roleUploads, dropdown: surfaceSelect};
}

test("auto-assignment refreshes the inspector rows",()=>{
  const {ui,refreshCalls,roleUploads}=autoHarness();
  ui.autoAssignTextures();
  assert.equal(roleUploads.length,1);
  assert.ok(refreshCalls.length>=1,"rows refresh after the upload");
  assert.equal(ui.assigned().get(0),ROLES.BASE_COLOUR);
});

test("a decode failure is not recorded as an assignment",()=>{
  const {ui,roleUploads}=autoHarness({failDecode:true});
  ui.autoAssignTextures();
  assert.equal(ui.assigned().size,0);
  assert.equal(roleUploads.at(-1),0,"no role is uploaded for an undecoded texture");
});

test("only successful decodes become export targets",()=>{
  const failed=autoHarness({failDecode:true});
  failed.ui.autoAssignTextures();
  assert.equal(failed.ui.surfaces().length,0,"a failed decode is not kept for Export");
  const ok=autoHarness();
  ok.ui.autoAssignTextures();
  assert.equal(ok.ui.surfaces().length,1);
  assert.equal(ok.ui.surfaces()[0].material,0);
});

test("auto-assignment clears a failed selection when every decode fails",()=>{
  const {ui}=autoHarness({failDecode:true});
  assert.equal(ui.setSurface("a",0,16),true);
  assert.equal(ui.surface(),"a");
  assert.equal(ui.surfaceMode(),"manual");
  ui.autoAssignTextures();
  assert.equal(ui.surface(),"","the failed manual selection is cleared");
  assert.equal(ui.surfaces().length,0);
});

test("clearing a failed selection also resets the surface dropdown",()=>{
  const {ui,dropdown}=autoHarness({failDecode:true});
  assert.equal(ui.setSurface("a",0,16),true);
  assert.equal(dropdown.value,"a");
  ui.autoAssignTextures();
  assert.equal(dropdown.value,"","the dropdown no longer displays the failed texture");
  assert.equal(ui.surface(),"");
});

test("a failed upload is not recorded as an assignment",()=>{
  const {ui,refreshCalls}=autoHarness({fail:true});
  ui.autoAssignTextures();
  assert.equal(ui.assigned().size,0);
  assert.ok(refreshCalls.length>=1,"rows still refresh so the failure is visible");
});

test("assigned roles reset when the model changes",()=>{
  const {ui,$}=harness({surface:"tex"});
  ui.renderSamplerPolicy({materialCount:1,textureStages:[{material:0,type:1}]});
  ui.setAssigned(new Map([[0,ROLES.TOON_RAMP]]));
  assert.equal(ui.assigned().get(0), ROLES.TOON_RAMP);
  ui.renderSamplerRows();
  assert.match($("sampler-list").children[0].children[0].textContent,/Toon ramp \(assigned texture\)/);
  ui.renderSamplerPolicy({materialCount:1,textureStages:[{material:0,type:1}]});
  assert.doesNotMatch($("sampler-list").children[0].children[0].textContent,/assigned texture/);
});
