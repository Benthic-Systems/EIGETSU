// SPDX-License-Identifier: GPL-3.0-only
import {parseG1T,parseG1M,estimateG1MPreviewBytes,parseKTID,parseKidsobjdb,parseOID,decodeTexture,computeNormals} from "./formats.js";
import {readKidsobjdbRecord,buildNameTable,resolveParentChain,referenceHops,readG1SSetName,compactRecord,compactCount,findCompactRecord,byteArrayText,KIDSOBJDB_PROPERTY_NAMES,MAX_KIDSOBJDB_COMPACT_RECORDS} from "./kidsobjdb.js";
import {groupObjectsByStage,stageObjectRows,stageEvidenceText,stageModelFileId,stageDecodeProperties} from "./stage-tree.js";
import {STAGE_PLACEMENT_PROPERTIES,collectDatabasePlacement,mergePlacementScans,findParentInstances,findObjectBounds,buildStagePlacement,stagePlacementSummary,stagePlacementEvidenceText,modelGeometryBounds} from "./stage-placement.js";
import {BOSS_ROOM_DOCUMENTED,bossRoomEvidenceText,bossRoomSummary,loadBossRoom} from "./stage-bossroom.js";
import {ExploreCamera,boxesFromShapes,boundsFromPositions,applyStageCameraControls} from "./explore-camera.js";
import {parseMTL,estimateMTLBytes,readMTLPair} from "./mtl.js";
import {parseG1S,estimateG1SBytes} from "./g1s.js";
import {ModelViewport,decodeBC7,disposeBC7Context,DEFAULT_PREVIEW_LIGHT,DEFAULT_PREVIEW_GLOSS,DEFAULT_PREVIEW_POINT_LIGHT,normalizePreviewLight,normalizePreviewLightPreset,normalizePreviewGloss,normalizePreviewPointLight,resolvePreviewLighting,PREVIEW_LIGHT_PRESETS,PREVIEW_LIGHT_PRESET_IDS} from "./renderer.js";
import {ComparisonController,COMPARE_SLOTS,compareIdentity} from "./compare.js";
import {CompareTextureSlots} from "./compare-texture-slots.js";
import {textureCache,textureCacheKey,folderEntryIdentity} from "./texture-cache.js";
import {createThumbnailManager,createBrowserThumbnailEncoder,ThumbnailCache,peekTextureCache,thumbnailKey,THUMBNAIL_PREFERENCE_KEY} from "./texture-thumbnails.js";
import {InFlight} from "./inflight.js";
import {SpeculationContexts,SpeculationScheduler,SPECULATION_BYTES} from "./speculation.js";
import {demoModel,demoTexture} from "./demo.js";
import {serializeOBJ} from "./obj.js";
import {exportGLTF} from "./export-gltf.js";
import {exportDAE} from "./export-dae.js";
import {exportFBX} from "./export-fbx.js";
import {localCinematicLabel,referenceEntries,researchReferenceEntries,allReferenceEntries,searchCatalog,matchCatalog,makePersonalLabel,readPersonalLabels,fileIdFromName,sha256Bytes,markCatalogSelection,
  hashAssetBytes,parseCatalog,buildCatalogModel,searchAssets,filterAssets,pageSlice,identityLabel,catalogCategory,catalogEntryCategory,CATALOG_PAGE_SIZE} from "./catalog.js";
import {assembleInventoryCatalog,catalogInputKind} from "./catalog-inventory.js";
import {createCatalogOpener,catalogOpenGuidance,catalogSelectionKey} from "./catalog-open.js";
import {mergePersonalLabels} from "./model-labels.js";
import {filterSessionAssets,filterFolderAssets,filterSavedRecords,folderAssetKind,folderDeepLinkIdentity,resolveFolderDeepLink,resolveSavedFolderAsset} from "./library-query.js";
import * as favoritesRecent from "./favorites-recent.js";
import {readFDataEntry} from "./fdata.js";
import {parseMotion,samplePose} from "./g2a.js";
import {estimateMotionBytes,blendPoses,blendFrame,reconcileBlendSelection,sampleCameraTrack,motionBindFit,CAMERA_CHANNEL_NAMES} from "./motion.js";
import {parseG1A} from "./g1a.js";
import {parseG1E,estimateG1EBytes} from "./g1e.js";
import {parseEFPL,estimateEFPLBytes,efplRows,dvsRecord,EFPL_UNKNOWN_NOTE} from "./efpl.js";
import {parseGRP,estimateGRPBytes} from "./grp.js";
import {parseSID,estimateSIDBytes,sidSummary,sidEvidenceLines} from "./sid.js";
import {parseSWG,estimateSWGBytes} from "./swg.js";
import {parseG1EM,estimateG1EMBytes} from "./g1em.js";
import {parseRigbin,estimateRigbinBytes} from "./rigbin.js";
import {parseKidsdb,estimateKidsdbBytes} from "./kidsdb.js";
import {parseKTF2,estimateKTF2Bytes} from "./ktf2.js";
import {parseMNS,parseG1N,parseSE1G,parseSclShape,parsePairWords,estimateOneoffBytes} from "./oneoffs.js";
import {parseTexinfo,estimateTexinfoBytes} from "./texinfo.js";
import {parseKTSR,buildOggStream,estimateKTSRBytes} from "./ktsr.js";
import {parseG1CO,estimateG1COBytes} from "./g1co.js";
import {parseKTS,estimateKTSBytes,categoryLabel,layoutSignature} from "./kts.js";
import {parseG1MX,estimateG1MXBytes} from "./g1mx.js";
import {parseG1P,estimateG1PBytes} from "./g1p.js";
import {parseG1COX,entryCollisionShapes,estimateG1COXBytes} from "./g1cox.js";
import {parseKSCL,estimateKSCLBytes} from "./kscl.js";
import {layoutKSCL,anchorGrid} from "./kscl-layout.js";
import {extractMotionBoneIds,skeletonGlobalBoneIds,heuristicBoneOverlap} from "./motion-discovery.js";
import {createFolderStore,folderSnapshot,folderPermission,collectFolderFiles,matchesFolderSnapshot,isKTSRFile,planFolderReuse,
  sameArchiveFingerprints,sameLooseDatabases,sameDatabaseOrder} from "./folder-store.js";
import {classifyMovieHeader,MOVIE_LIMITS} from "./movie.js";
import {createMovieContactSheets} from "./movie-contact-sheets.js";
import {createLocalCinema} from "./local-cinema.js";
import {createMovieLinkUI} from "./movie-link-ui.js";
import {manifest as WISH_CAPTION_MANIFEST} from "./wish-caption-manifest.js";
import {resolveExactLocalMovie} from "./catalog-movie-match.js";
import {stageAssignments,assignableTargets,stageAssignmentIndex,materialGroupMap,groupMaterialMap} from "./materials.js";
import {jointRows,jointMatcher} from "./joints.js";
import {resolveMounts} from "./iori-native-mounts.js";
import {applyClothFollow} from "./iori-cloth-follow.js";
import {bindPoseMap,computeWorlds,multiply} from "./skeleton.js";
import {materialRampIndices} from "./ramp.js";
import {SAMPLER_POLICY_VERSION,ROLES,UNKNOWN_ENGINE_STATE,MATERIAL_EVIDENCE_ROWS,classifyMaterialRole,classifyTextureRole,roleForTextureSelection,mergeRoleClassifications,resolveSamplerPolicy,policySummary,roleLabel} from "./sampler-policy.js";
import {sliceSelector,texturePngName} from "./texture-slices.js";
import {createObjectIndex,resolveModelTextures,indexFolderAssets,AUTOLINK_LIMITS,
  serializeObjectIndex,restoreObjectIndex,OBJECT_INDEX_VERSION} from "./autolink.js";
import {collOverlayShapes,collColliderShapes,collRows} from "./coll.js";
import {nunoOverlayShapes,nunoRows,clothTopologyShapes} from "./nuno.js";
import {ClothSim,clothGridEntries,restOverlaySegments,rawSolverRows,CLOTH_EVIDENCE,CLOTH_LABEL_LINES,DERIVED_CONSTRAINTS,COLLISION_EVIDENCE,gridMedianRestLength} from "./cloth-sim.js";
import {ANCHOR_MODES,anchorMode,parentAnchorMatrix,perNodeRecordRows,perNodeRecordSummary,PER_NODE_EVIDENCE} from "./cloth-anchor.js";
import {CLOTH_RECONSTRUCTION_EVIDENCE,clothControlPointEntries,reconstructClothMesh} from "./cloth-reconstruct.js";
import {meshGroupRows,rowIndicesForList,presetVisibleKeys,hasMainGroups,triState,visibleGroupIdentities,makeSavedSet,resolveSavedSet,geometryFingerprint,meshModelKey,triangleCount,sourceIsVisible,setSourceVisible,visibleGroupSources} from "./mesh-groups.js";
import {defaultStateHint,modelStateOutcome,nextModelState,MODEL_STATE_ACTIONS,
  REFERENCE_APPEARANCE_LABEL,referenceStateHint,referenceStateSummary,referenceStateFallback,resolveFolderPartsSets,grpPartBlocks,referenceAppearanceVisibility,referenceVisibleKeys,sharedPartsVisibility,sharedPartsSummary,approvedNeutralVisibility,approvedNeutralSummary} from "./model-state.js";
import {coherentPlan,coherentSummary,COHERENT_LABEL,COHERENT_HINT,COHERENT_TAGLINE} from "./coherent-preset.js";
import * as meshGroupStore from "./mesh-group-store.js";
import {createWasmTranslationHost} from "./wasm-host.js";
import {isPreviewableExtension,isKtsrExtension} from "./file-types.js";
import {createSyntheticIoriScene,IoriSceneGroupLifecycle} from "./iori-scene-groups.js";
import {createStudioLinks,completeScan} from "./iori-appearance-ui.js";
import {importApprovedIoriFiles} from "./iori-approved-import.js";
import {PRIVATE_REVIEW_PRESETS,NATIVE_IORI_CONFIG} from "./iori-private-review-presets.js";
import {PRIVATE_BUNDLE_LIMITS,bundleImportFiles,parsePrivateReviewBundle} from "./iori-private-bundle.js";
import {createIoriCharmHost} from "./iori-charm-host.js";
import {readIoriCharmSidecar} from "./iori-charm-sidecar.js";
import {PUBLIC_BUILD} from "./build-profile.js";

const $=id=>document.getElementById(id);
function stripPublicStudioRoute(){
  if(!PUBLIC_BUILD)return;
  for(const id of ["studio-toggle","studio-panel","i-studio","iori-native-panel"])$(id)?.remove();
  try{
    const url=new URL(location.href);
    if(url.searchParams.has("studio")){
      url.searchParams.delete("studio");
      history.replaceState(history.state,"",url.pathname+url.search+url.hash);
    }
  }catch{}
}
stripPublicStudioRoute();
// Standalone previews have no sibling applications. The hosted viewer does.
if(/\/viewer\/(?:index\.html)?$/.test(location.pathname)){ const dl=$("dialogue-link"); if(dl) dl.hidden=false; const al=$("archive-link"); if(al) al.hidden=false; }
const library=[
  {id:"demo-model",name:"Procedural gate",kind:"model",demo:true,data:demoModel()},
  {id:"demo-texture",name:"Wave pattern",kind:"texture",demo:true,data:demoTexture()}
];
let current="", nextId=1, viewport=null, textureIndex=0, textureSlice=0, surface="", surfaceIndex=-1, loading=false, loadGeneration=0, collisionShapes=null, collisionItemId=null, collisionModelId=null;
let comparison=null;
let persistedPreviewLight={...DEFAULT_PREVIEW_LIGHT};
try{const saved=JSON.parse(localStorage.getItem("eigetsu-preview-light")||"null");if(saved)persistedPreviewLight=normalizePreviewLight(saved);}catch{}
let persistedPreviewGloss=DEFAULT_PREVIEW_GLOSS,lastNonZeroGloss=DEFAULT_PREVIEW_GLOSS;
try{const saved=localStorage.getItem("eigetsu-preview-gloss");if(saved!=null){persistedPreviewGloss=normalizePreviewGloss(saved);if(persistedPreviewGloss>0)lastNonZeroGloss=persistedPreviewGloss;}}catch{}
let persistedPreviewPointLight=normalizePreviewPointLight(DEFAULT_PREVIEW_POINT_LIGHT);
try{const saved=JSON.parse(localStorage.getItem("eigetsu-preview-point-light")||"null");if(saved)persistedPreviewPointLight=normalizePreviewPointLight(saved);}catch{}
// EXPERIMENTAL toon ramp: the designated G1T entry is a view setting, and the
// rampIndex->row mapping is unverified (see ramp.js).
let rampItemId="", rampTextureIndex=-1, rampSlice=0;
const LABEL_KEY="eigetsu.personal-labels.v1";
let personal=[];
try{personal=readPersonalLabels(localStorage.getItem(LABEL_KEY));}catch{}
let libraryTab="files",catalogSelection=null,requestedCatalogHash=null;
const completeObjectIndexes=new WeakSet();
let nativeIoriActive=null;
let studioLinks=null,studioObjects=null,studioObjectsGeneration=null,studioActiveScene=null,studioModelGeneration=0,studioImportGeneration=0;
let studioCanvasDesiredHidden=null;
const studioVisibility=new WeakMap();
const studioCharmReviewed=new WeakMap();
let studioCharmHost=null,studioCharmFrame=0,studioCharmLastTime=null,studioCharmGeneration=0;
let studioMode=false,studioBootReady=false,studioMobilePanelBefore=null,studioLifecycle=null,studioCanvasHome=null,studioCanvasMarker=null,studioSceneGeneration=0,studioHistoryExitPending=false,approvedStudioScenes=null,approvedStudioProfile=null,studioSelectedPoseId="pose-neutral";
const libraryViewSearch=new Map();
const libraryViewScroll=new Map();
let catalogListScroll=0;
const catalogOpener=createCatalogOpener();
let catalogOpening=false;
let catalogMovieOpenRequest=0;
let wishManualFallback=false;
let catalogOpenRequest=0;
let restoredCatalogSelection=false;
let navigationGeneration=0,navigationLoadGeneration=null,folderOpenToken=0,folderOpenStatus=null;
const typeFilters={files:"all",folder:"all"};
let inventory=null,assetSelection=null,catalogLimit=CATALOG_PAGE_SIZE,catalogLoadGeneration=0;
const catalogFilters={ext:"",identity:"",duplicatesOnly:false,category:""};
const MAX_CATALOG_BYTES=256*1024*1024;
let folderQuery="",sessionQuery="",folderLimit=100,folderGeneration=0,folderWorker=null,movieContactSheets=null,movieContactCard=null,movieContactKey=null;
let folder={name:"",files:[],archives:[],entries:[],databases:[],movieHeaderFailures:[],hiddenBins:[],indexing:false,indexDone:0,indexTotal:0,status:"Choose your game’s installation folder to index supported files and archives."};
// Automatic texture linking. Linked G1T items are kept apart from the session
// library so they never consume the user's 32-file budget, but they occupy the
// same texture-item path as manually loaded G1T files.
let linkedTextures=[],linkedBytes=0,linkedStageIncomplete=false,autoLinkEnabled=true,autoLinkToken=0,autoLinkIndex=null,autoLinkGeneration=null,autoLinkRun=null;
// One parsed G1T read per file ID for the current linking run: repeated chain
// slots and the restored surface reuse it instead of reading the archive
// again. It is cleared with the linked textures and on a folder change, so the
// same parsed objects the items retain are never kept longer than the items.
const g1tReads=new InFlight();
// Cooperative speculation (see speculation.js): bounded background reads that
// are abandoned when foreground input, a folder change, a new object-index run
// or a new selection scope invalidates them. No speculative pixel decoding.
const speculationContexts=new SpeculationContexts();
const speculationScheduler=new SpeculationScheduler({contexts:speculationContexts,limit:2});
// On-demand thumbnails (4D-3): idle priority, bounded concurrency, memory-only.
// The decode callback never writes to textureCache or uploads to the GPU.
let thumbnailsEnabled=true;
try{thumbnailsEnabled=localStorage.getItem(THUMBNAIL_PREFERENCE_KEY)!=="off";}catch{}
const thumbnailDescriptors=new Map(),thumbnailImages=new Map();
const onThumbnailEvict=key=>{const img=thumbnailImages.get(key);if(img){img.removeAttribute("src");img.hidden=true;thumbnailImages.delete(key);}};
const thumbnailManager=createThumbnailManager({
  cache:new ThumbnailCache(undefined,onThumbnailEvict),
  encode:createBrowserThumbnailEncoder(), scheduler:speculationScheduler,
  contexts:speculationContexts, enabled:()=>thumbnailsEnabled,
  decode:(item,index=0,slice=0)=>{
    if(!item)return null;
    if(item.demo)return item.data?.image??null;
    const entry=item.folderKey?folderEntryForKey(item.folderKey):null;
    const key=textureCacheKey({folderName:folder.name,entry,item,index,slice});
    const cached=peekTextureCache(key);
    if(cached)return cached;
    let img=decodeTexture(item.data,index,slice);
    if(img.compressed)img=decodeBC7(img);
    return img;
  }
});
window.__EIGETSU_THUMBNAILS__={stats:()=>thumbnailManager.stats(),enabled:()=>thumbnailsEnabled,
  cancel:()=>cancelThumbnails(),cancelWork:()=>thumbnailManager.cancel(),
  request:(key,descriptor)=>thumbnailManager.request(key,descriptor)};
for(const type of ["pointerdown","keydown","wheel","input"])
  window.addEventListener(type,()=>speculationContexts.bumpForeground(),{capture:true,passive:true});
const autoLinkKtidCache=new Map(),AUTOLINK_STOP=Symbol("autolink stop");
// Resolved render-parts chains per folder generation and G1M file id. A
// resolution is metadata only (u32 ids and counts), never payload bytes.
const modelStateResolutions=new Map();
const LINKED_TEXTURE_BUDGET=128*1024*1024;
let folderRenderTimer=null,folderOpening=false;
// Counted .file/.bin header pass while it runs ({done,total}), else null. The
// workspace footer shows it so the pass stays honest even when it runs beside
// archive indexing or a session restore.
let looseProgress=null;
const folderStore=createFolderStore();
const movieLinks=createMovieLinkUI({
  store:folderStore,entry:localCinematicLabel,
  changed:()=>{if(libraryTab==="catalog"&&catalogSelection===localCinematicLabel.id)renderCatalog();},
  openMovie:(link,file,movie)=>{
    discardLinkedMovie();
    if(library.filter(x=>!x.demo).length>=MAX_FILES)throw new Error("Session limit reached. Clear the session to open another movie.");
    const item={id:"file-"+nextId++,name:link.label,size:file.size,cost:0,kind:"movie",
      data:movie,file,localMovieLink:link.catalogId,sha256:null};
    library.push(item);current=item.id;textureIndex=0;surface="";
    revealCurrent();setLibraryTab("files");focusPreview();
  },
  discardMovie:()=>discardLinkedMovie()
});
function discardLinkedMovie(){
  const index=library.findIndex(item=>item.localMovieLink===localCinematicLabel.id);
  if(index<0)return;
  const item=library[index];library.splice(index,1);
  if(current===item.id){releaseMovieUrl();current=library[0].id;textureIndex=0;surface="";show();}
}
const favoritesRecentStore=favoritesRecent.createFavoritesRecentStore();
const favoriteIdentities=new Set();
const savedListRead=favoritesRecent.createLatestReadGuard();
const favoriteIdentityRead=favoritesRecent.createFavoriteIdentityReader(favoritesRecentStore,favoriteIdentities);
let folderPaths=new WeakMap(),currentHandle=null,savedRecord=null,rememberEnabled=true;
let persistenceRevision=0,connectAttempt=0,storageVersion=null,storageAuthority=0,forgetFailed=false,storageReady=false,storageRecovery=false,preferencePending=false,forgetConflict=false;
let storageMessage="Save the folder and its index in this browser.";
let folderChannel=null,initialRecord=null,lastLocalSave=null,savedPermission=null;
// Workspace shell state: remembered layout, technical overlay preferences and a
// bounded diagnostics log consolidated from the existing status sources.
const LAYOUT_KEY="eigetsu.workspace-layout.v1", OVERLAY_KEY="eigetsu.overlays.v1", MAX_DIAGNOSTICS=40;
const diagnostics=[];
let overlayPreferences=null,workspaceLayout=null;
// Session restore keeps the last asset, camera, motion and texture selection.
// Its preference lives outside the record so Reset session keeps the choice.
const SESSION_PREFERENCE_KEY="eigetsu.session-restore.v1";
let sessionRestoreEnabled=true,sessionPreferenceStored=false,initialSession=null;
let sessionAuthority=0,sessionRevision=0,sessionSaveTimer=null,sessionRestoreFor="",sessionNotice="";
// The last motion identities survive a reload even when their clips cannot
// be reloaded, so a restore re-save never erases the motion settings.
let pendingMotion=null,pendingBlend=null;
try {
  const preference=localStorage.getItem(SESSION_PREFERENCE_KEY);
  sessionPreferenceStored=true;
  if(preference==="off")sessionRestoreEnabled=false;
} catch {}
let legacyRememberPreference=null;
try { legacyRememberPreference=localStorage.getItem("eigetsu.remember-folder.v1"); } catch { legacyRememberPreference="unavailable"; }
try { if(typeof BroadcastChannel==="function")folderChannel=new BroadcastChannel("eigetsu-folder-changes-v1"); } catch {}
const initialFolderState=folderStore.initialize(legacyRememberPreference).then(state=>{
  storageVersion=Math.max(storageVersion??0,state.revision);
  storageReady=true;rememberEnabled=state.remember;initialRecord=state.record;
  if(!state.remember)storageMessage="Folder remembering is off on this device.";
  // Keep only the revision in the settled promise. The record is consumed
  // during startup so Forget can release the handle and index from memory.
  return state.revision;
},async()=>{
  rememberEnabled=false;
  // A migration write can fail while the old record is still readable.
  // Keep Forget available in that case and prevent automatic saves.
  try{
    const state=await folderStore.state();
    storageVersion=state.revision;storageRecovery=true;savedRecord=state.record;forgetFailed=true;
    storageMessage="Could not migrate saved folder settings. Select Forget to remove saved data, or reload to retry.";
  }catch{
    storageMessage="Browser storage is unavailable. Reload to retry, or clear this site's data in browser settings.";
  }
  return null;
});
// Load the session after the folder migration settles so one database
// upgrade runs at a time. An unreadable session never blocks the viewer.
const initialSessionState=initialFolderState.then(()=>folderStore.loadSession()).catch(()=>null).then(record=>{
  initialSession=record;
  if(!sessionPreferenceStored&&record)sessionRestoreEnabled=record.restoreEnabled;
  $("session-restore").checked=sessionRestoreEnabled;
  updateFolderProgress();
  return record;
}).catch(()=>null);
let storageQueue=initialFolderState.then(()=>{});
const catalogEntries=()=>[
  ...referenceEntries,
  ...(inspectorMode==="research"?researchReferenceEntries:[]),
  localCinematicLabel,
  ...mergePersonalLabels(personal)
];
function savePersonal(){
  try{localStorage.setItem(LABEL_KEY,JSON.stringify(personal));return true;}catch{return false;}
}
// Keep the source pane first on phones in both reading and keyboard order.
// Restore the desktop grid order before leaving the folder view.
const phoneWorkspace=window.matchMedia("(max-width: 600px)");
function syncWorkspaceOrder(tab){
  const workspace=document.querySelector(".workspace"),stage=workspace.querySelector(".stage");
  const before=phoneWorkspace.matches&&tab==="folder"?workspace.querySelector(".library"):$("splitter-inspector");
  if(stage.nextElementSibling===before)return;
  const active=stage.contains(document.activeElement)?document.activeElement:null;
  workspace.insertBefore(stage,before);
  active?.focus({preventScroll:true});
}
phoneWorkspace.addEventListener("change",()=>syncWorkspaceOrder(libraryTab));
// Workspace tools stay visible on wide screens and are disclosed on phones.
const compactToolbar=window.matchMedia("(max-width: 720px)");
let lastToolbarFocus=null;
$("viewer-tools").addEventListener("focusin",event=>{lastToolbarFocus=event.target;});
const syncToolbar=()=>{const tools=$("viewer-tools"),summary=tools.querySelector("summary"),restore=tools.contains(document.activeElement)||(tools.open&&document.activeElement===document.body&&lastToolbarFocus&&tools.contains(lastToolbarFocus));if(restore)summary.focus({preventScroll:true});tools.open=false;if(restore)summary.focus({preventScroll:true});};
syncToolbar();
compactToolbar.addEventListener("change",syncToolbar);
function mountBrowseControls(tab){
  const searchBox=document.querySelector(".search-box");
  const typeLabel=$("type-filter-label");
  const catalogFilters=$("catalog-filters");
  const railHeading=document.querySelector(".rail-heading");
  const list=$("library-list");
  const toasts=$("library-toasts");
  const more=$("folder-more");
  const viewToggle=$("folder-view-toggle");
  const railNote=document.querySelector(".rail-note");
  const countLabel=document.querySelector(".library-count-label");
  const sidebar=document.querySelector(".library");
  const catalogMount=$("catalog-browse-mount");
  const folderMount=$("folder-browse-mount");
  const nodes=[countLabel,searchBox,typeLabel,catalogFilters,railHeading,list,toasts,more,railNote].filter(Boolean);
  const target = tab==="catalog" ? catalogMount : tab==="folder" ? folderMount : null;
  if(target){
    const mounted=tab==="folder"?[countLabel,searchBox,typeLabel,catalogFilters,viewToggle,railHeading,list,toasts,more,railNote].filter(Boolean):nodes;
    for(const n of mounted){ if(n.parentElement!==target) target.append(n); }
    if(tab==="folder"&&viewToggle&&railHeading?.parentElement===target)railHeading.before(viewToggle,document.querySelector(".folder-results-toolbar"));
  } else {
    // restore to sidebar in original-ish order
    const anchor = $("preview-shortcut-sidebar-anchor");
    const ref = anchor || sidebar.querySelector(".library-tabs");
    const after = ref?.nextSibling;
    // Append back into sidebar before rail-note end area: just append in order.
    for(const n of nodes){
      if(sidebar && n.parentElement!==sidebar) sidebar.append(n);
    }
  }
}
function libraryScrollEl(workspace=document.querySelector(".workspace")){
  const narrow=window.matchMedia("(max-width: 600px)").matches;
  // Wide workspaces scroll only the results, so search and filters stay put.
  return narrow?workspace:$("library-list");
}
let timelineCollapsedBeforeBrowse = null;
function setLibraryTab(tab, opts={}){
  if(studioMode&&tab!=="files")leaveStudio({history:"replace",focus:false});
  if(tab!==libraryTab){cancelWishOpen();movieContactSheets?.cancel();}
  const workspace=document.querySelector(".workspace");
  const narrow=window.matchMedia("(max-width: 600px)").matches;
  const prevTab=libraryTab;
  const browse = tab==="catalog"||tab==="folder";
  if(tab!==libraryTab){const scrollEl=libraryScrollEl(workspace);libraryViewScroll.set(libraryTab,scrollEl?scrollEl.scrollTop:0);}
  libraryViewSearch.set(libraryTab,$("search").value);
  if(tab!=="files" && typeof releaseMovieUrl==="function"){releaseMovieUrl();$("movie-wrap").hidden=true;}
  if(tab!=="files")stopMotion();
  notice("");
  if(libraryTab==="folder")folderQuery=$("search").value;
  if(libraryTab==="files")sessionQuery=$("search").value;
  libraryTab=tab;
  refreshStudioToggle();
  if(tab==="catalog")document.querySelector(".catalog-browser-layout").dataset.catalogPanel="list";
  workspace.dataset.libraryView=tab;
  syncWorkspaceOrder(tab);
  mountBrowseControls(tab);
  // Full-width browse workspace: no sidebar/inspector columns.
  const browseMode = (tab==="catalog"||tab==="folder");
  workspace.style.gridTemplateColumns = browseMode ? "minmax(0,1fr)" : "";
  workspace.style.display = browseMode ? "block" : "";
  workspace.dataset.mobilePanel="library";
  setMobileInspector(false);
  const catalog=tab==="catalog",folderView=tab==="folder",favoritesView=tab==="favorites",recentView=tab==="recent";
  $("type-filter-label").hidden=catalog||favoritesView||recentView;
  $("type-filter").value=typeFilters[tab]||"all";
  $("files-tab").setAttribute("aria-pressed",String(!catalog&&!folderView&&!favoritesView&&!recentView));
  $("favorites-tab").setAttribute("aria-pressed",String(favoritesView));
  $("recent-tab").setAttribute("aria-pressed",String(recentView));
  $("catalog-tab").setAttribute("aria-pressed",String(catalog));
  $("folder-tab").setAttribute("aria-pressed",String(folderView));
  refreshPrimaryWorkspaceNav();
  for(const id of ["preview-panel","preview-inspector"])$(id).hidden=catalog||folderView;
  document.querySelector(".library").hidden = catalog||folderView;
  // Full-width browse workspaces expose Preview in the toolbar (and mobile needs it to reach the preview).
  for(const id of ["catalog-panel","catalog-inspector"])$(id).hidden=!catalog;
  for(const id of ["folder-panel"])$(id).hidden=!folderView;
  // Detailed local/read-only notes stay inside the advanced disclosure; keep
  // the inspector notes block from appearing as a separate full-width panel.
  $("folder-inspector").hidden=true;
  $("search").value=folderView?folderQuery:(libraryViewSearch.get(tab)??(catalog||favoritesView||recentView?"":sessionQuery));
  $("search").placeholder=catalog?(inventory?"Search ID, name, archive, extension or SHA-256":"Search names or IDs"):folderView?"Search names or IDs":favoritesView?"Search favorites":recentView?"Search recent assets":"Search files";
  $("search").setAttribute("aria-label",catalog?(inventory?"Search inventory catalog":"Search catalog"):folderView?"Search game folder":"Filter assets");
  $("rail-title").textContent=catalog?(inventory?"INVENTORY CATALOG RESULTS":"CATALOG RESULTS"):folderView?"GAME FOLDER RESULTS":(favoritesView?"FAVORITES":recentView?"RECENT":"SESSION FILES");
  $("clear").hidden=catalog||folderView||favoritesView||recentView;
  $("catalog-filters").hidden=!catalog;
  $("filter-ext-label").hidden=!inventory;
  $("filter-identity-label").hidden=!inventory;
  $("filter-duplicates-label").hidden=!inventory;
  if(!folderView)$("folder-more").hidden=true;
  // The timeline belongs to the asset workspace: folder and catalog views
  // have no animatable asset, so it collapses there too. When a browse
  // round trip returns to the same asset workspace, preserve the user's
  // timeline/layout state so the model viewport geometry stays stable.
  if(!workspaceLayout){}else if(tab!=="files"){
    if(prevTab==="files" && timelineCollapsedBeforeBrowse===null) timelineCollapsedBeforeBrowse = workspaceLayout.timelineCollapsed;
    workspaceLayout.timelineCollapsed=true;applyWorkspaceLayout();
  } else {
    if(opts.restoreTimeline && timelineCollapsedBeforeBrowse!==null){
      workspaceLayout.timelineCollapsed=timelineCollapsedBeforeBrowse;
      timelineCollapsedBeforeBrowse=null;
      applyWorkspaceLayout();
    } else {
      timelineCollapsedBeforeBrowse=null;
      applyTimelineForAsset(selected()?.kind);
    }
  }
  if(folderView&&folder.connected)void refreshFolderRecent();
  if(folderView)$("rail-note").textContent="Search by name, ID or archive. Select a result to decode it locally.";
  else if(catalog)$("rail-note").textContent=inventory?"Filter by extension, identity or duplicates. Results are paged.":"Search names, variants or file IDs. Catalog entries include their evidence level.";
  else $("rail-note").textContent="Open individual .g1m, .g1t, .g1s or .texinfo files.";
  if(catalog||folderView||favoritesView||recentView)list();else {show();focusPreview();}
  syncStudioRoute();
  syncStatusCounts();
  const restoreScroll=libraryViewScroll.get(tab)??0;
  // The rows already exist here. A second pass next frame is only for content that was still too short.
  const scrollEl=libraryScrollEl(workspace);
  if(scrollEl){
    scrollEl.scrollTop=restoreScroll;
    if(scrollEl.scrollTop!==restoreScroll)requestAnimationFrame(()=>{if(libraryTab===tab)scrollEl.scrollTop=restoreScroll;});
  }
}
async function openWishFromConnectedFolder(){
  const request=++catalogMovieOpenRequest, generation=folderGeneration, authority=sessionAuthority;
  const live=()=>request===catalogMovieOpenRequest&&generation===folderGeneration&&authority===sessionAuthority&&
    folder.connected&&folder.finished&&libraryTab==="catalog"&&catalogSelection===localCinematicLabel.id;
  if(!folder.connected){$("catalog-message").textContent="Connect the local game folder, then select A Wish to check its exact file identity.";return;}
  if(!folder.finished||folder.indexing){$("catalog-message").textContent="The local folder index is still being checked.";return;}
  $("catalog-message").textContent="Verifying the complete local movie hash…";
  const candidates=[...folder.entries,...folder.movieHeaderFailures].filter(entry=>entry.ext==="bin"&&(entry.movie||entry.movieHeaderUnreadable));
  const result=await resolveExactLocalMovie(candidates,localCinematicLabel,{
    read:readFolderEntryBytes,hash:sha256Bytes,isLive:live
  });
  if(result.status==="cancelled"||!live())return;
  if(result.status!=="match"){
    wishManualFallback=true;
    $("catalog-open").textContent="Choose local file manually";
    $("catalog-message").textContent=result.status==="ambiguous"?
      "More than one local movie has the audited identity. Choose a local file manually.":
      result.status==="missing"?"The audited movie was not found in this folder. Choose a local file manually.":
      result.status==="unreadable"?"A candidate could not be read. Reconnect the folder or choose a local file manually.":
      "No candidate matched the complete audited SHA-256. The filename or file ID alone is not enough. Choose a local file manually.";
    return;
  }
  const entry=result.entry;
  let bytes,digest;
  try{bytes=await readFolderEntryBytes(entry);if(!live())return;digest=await sha256Bytes(bytes);}
  catch{if(live()){$("catalog-message").textContent="The verified local movie could not be read again. Reconnect the folder or choose a file manually.";wishManualFallback=true;$("catalog-open").textContent="Choose local file manually";}return;}
  if(!live()||digest!==localCinematicLabel.sha256){if(live()){$("catalog-message").textContent="The local file changed during verification. Choose a local file manually to retry.";wishManualFallback=true;$("catalog-open").textContent="Choose local file manually";}return;}
  const movie=classifyMovieHeader(bytes.subarray(0,MOVIE_LIMITS.maxHeaderBytes));
  if(!movie?.playable){$("catalog-message").textContent="The verified movie uses a format this viewer cannot play. Choose a supported local movie manually.";wishManualFallback=true;$("catalog-open").textContent="Choose local file manually";return;}
  let item=library.find(item=>!item.demo&&(item.catalogMovieSha256===digest||item.sha256===digest));
  if(item){
    item.catalogMovieSha256=digest;
    item.sha256=digest;
    if(entry.key)item.folderKey=entry.key;
    item.fileId=entry.fileId??fileIdFromName(entry.name);
    item.name="A Wish";
    item.file=entry.file??new File([bytes],entry.name,{type:movie.container==="mp4"?"video/mp4":"video/webm"});
    item.size=item.file.size;
    item.data=movie;
    item.cost=0;
  }else{
    const pendingLocal=pendingSessionRemovals.filter(r=>!r.item.demo).length;
    if(library.filter(item=>!item.demo).length+pendingLocal>=MAX_FILES){$("catalog-message").textContent=pendingLocal?"Session limit reached. Undo or wait for pending removals to clear before opening another movie.":"Session limit reached. Clear the session before opening another movie.";return;}
    const file=entry.file??new File([bytes],entry.name,{type:movie.container==="mp4"?"video/mp4":"video/webm"});
    item={id:"file-"+nextId++,name:"A Wish",size:file.size,cost:0,kind:"movie",data:movie,file,sha256:digest,catalogMovieSha256:digest,fileId:entry.fileId??fileIdFromName(entry.name),folderKey:entry.key};
    library.push(item);
  }
  if(!live())return;
  current=item.id;textureIndex=0;surface="";revealCurrent();setLibraryTab("files");
  try{void favoritesRecentStore.recordRecent({identity:"file:"+digest,kind:"movie",name:item.name,folderName:folder.name||null,openedAt:Date.now()});}catch{}
  scheduleSessionSave(0);pushDeepLink();focusPreview();
}
function returnToCatalogList(){
  cancelWishOpen();
  const workspace=document.querySelector(".workspace");
  document.querySelector(".catalog-browser-layout").dataset.catalogPanel="list";
  workspace.dataset.mobilePanel="library";
  requestAnimationFrame(()=>{workspace.scrollTop=catalogListScroll;$("catalog-tab").focus({preventScroll:true});});
}
// Narrow screens show one workspace panel at a time. Move focus after an
// explicit preview action so keyboard and screen-reader users arrive there too.
function focusPreview(){
  if(!window.matchMedia("(max-width: 600px)").matches||$("preview-panel").hidden)return;
  notice("");
  document.querySelector(".workspace").dataset.mobilePanel="preview";
  const title=$("asset-title");
  title.focus({preventScroll:true});
  title.closest(".stage-heading").scrollIntoView({block:"start",behavior:"auto"});
}
function setMobileInspector(open){
  document.querySelector(".workspace").dataset.mobileInspector=open?"open":"closed";
  $("mobile-inspector-toggle").setAttribute("aria-expanded",String(open));
  $("mobile-inspector-toggle").textContent=open?"Hide inspector":"Show inspector";
  $("tablet-inspector-back").hidden=!(open&&window.matchMedia("(max-width: 600px)").matches);
}
const workspaceNarrowMedia=window.matchMedia("(max-width: 600px)");
let wasWorkspaceNarrow=workspaceNarrowMedia.matches,lastCatalogFocus=null;
// A CSS breakpoint may hide a focused control before the media event arrives.
document.addEventListener("focusin",event=>{
  if(event.target===document.body && workspaceNarrowMedia.matches!==wasWorkspaceNarrow)return;
  lastCatalogFocus=libraryTab==="catalog"&&(event.target===$("catalog-back")||
    document.querySelector(".catalog-results-pane").contains(event.target))?event.target:null;
});
document.addEventListener("focusout",event=>{
  if(!event.relatedTarget && workspaceNarrowMedia.matches===wasWorkspaceNarrow)lastCatalogFocus=null;
});
workspaceNarrowMedia.addEventListener("change",()=>{
  const narrow=workspaceNarrowMedia.matches,workspace=document.querySelector(".workspace");
  $("tablet-inspector-back").hidden=!(workspace.dataset.mobileInspector==="open"&&narrow);
  refreshPrimaryWorkspaceNav();
  if(studioMode&&narrow)workspace.dataset.mobilePanel="preview";
  if(libraryTab==="catalog"){
    const detail=document.querySelector(".catalog-browser-layout").dataset.catalogPanel==="detail";
    const back=$("catalog-back"),focused=document.activeElement===document.body?lastCatalogFocus:document.activeElement;
    back.hidden=!narrow;
    workspace.dataset.mobilePanel=narrow&&detail?"catalog-detail":"library";
    if(narrow&&detail&&focused&&document.querySelector(".catalog-results-pane").contains(focused)){
      back.focus({preventScroll:true});workspace.scrollTop=0;
    }else if(!narrow&&focused===back){
      (document.querySelector('#library-list .asset-row[aria-current="true"]')||$("catalog-tab")).focus({preventScroll:true});
    }
  }
  wasWorkspaceNarrow=narrow;
});
$("mobile-inspector-toggle").addEventListener("click",()=>setMobileInspector(
  $("mobile-inspector-toggle").getAttribute("aria-expanded")!=="true"));
function openAppearance(){
  setMobileInspector(true);
  inspectorTabSelect?.("model",true);
  $("inspector-tab-model").scrollIntoView({block:"nearest"});
}
$("mobile-appearance").addEventListener("click",openAppearance);
$("preview-shortcut").addEventListener("click",()=>{if(studioMode){leaveStudio({history:"push"});return;}if(libraryTab==="catalog"||libraryTab==="folder"){setLibraryTab("files",{restoreTimeline:true});closeCompare({focus:false});if(window.matchMedia("(max-width: 600px)").matches)focusPreview();else $("asset-title").focus({preventScroll:true});return;}if(closeCompare({focus:false}))$("asset-title").focus({preventScroll:true});focusPreview();});
for(const button of document.querySelectorAll("[data-empty-preview-action]"))button.addEventListener("click",()=>{
  const action=button.dataset.emptyPreviewAction;
  if(action==="demo")openSampleModel();
  else if(action==="folder"){
    setLibraryTab("folder");
    if(!folder.connected)$("viewer-start-choose").click();
  }else $("open").click();
});
$("preview-back").addEventListener("click",()=>{
  notice("");
  document.querySelector(".workspace").dataset.mobilePanel="library";
  setMobileInspector(false);
  $("files-tab").focus({preventScroll:true});
  document.querySelector(".library").scrollIntoView({block:"start",behavior:"auto"});
});
$("catalog-back").addEventListener("click",returnToCatalogList);
$("tablet-inspector-jump").addEventListener("click",()=>{
  const inspector=$("preview-inspector");
  inspector.focus({preventScroll:true});
  inspector.scrollIntoView({block:"start",behavior:"auto"});
});
$("tablet-inspector-back").addEventListener("click",()=>{
  setMobileInspector(false);
  const title=$("asset-title");
  title.focus({preventScroll:true});
  title.closest(".stage-heading").scrollIntoView({block:"start",behavior:"auto"});
});
// Round V catalog: a verified matching local file makes "Open in Preview" primary,
// with "Locate in game folder" and "Open manually" as secondary actions.
function renderCatalog(){
  $("catalog-asset").hidden=true;
  $("catalog-back").hidden=!window.matchMedia("(max-width: 600px)").matches;
  const entry=catalogEntries().find(e=>e.id===catalogSelection);
  $("catalog-content").hidden=!entry;
  $("catalog-title").textContent=entry?entry.name:"Character catalog";
  const tileKind=entry?catalogTileKind(entry):"none";
  syncSelectionTile("catalog-tile",tileKind,CATEGORY_ICONS[tileKind]??"catalog",entry&&catalogEntryPriority(entry)<2?catalogInitial(entry.name):"");
  $("catalog-subtitle").textContent=entry?entry.variant:"Search by character, variant or file ID.";
  if(!entry)return;
  const cinematic=entry.id===localCinematicLabel.id;
  const bookmark=movieLinks.state();
  $("catalog-open-title").textContent=cinematic?"Open a local movie":"Open the model locally";
  $("catalog-movie-clear").hidden=!cinematic||!bookmark.link;
  $("catalog-movie-relink").hidden=!cinematic||!bookmark.link;
  $("catalog-open").disabled=cinematic&&(bookmark.loading||bookmark.busy);
  $("catalog-movie-clear").disabled=bookmark.busy;
  $("catalog-movie-relink").disabled=bookmark.busy;
  if(cinematic){
    const folderMovieCount=folder.connected?folder.entries.filter(entry=>folderAssetKind(entry.ext,entry)==="movie").length:0;
    $("catalog-status").textContent=bookmark.link?"User-selected · identity unverified":"Local cinematic · identity unverified";
    $("catalog-status").dataset.status="reference";
    $("catalog-evidence").textContent="A Wish is tied to file ID da4428a1 and a user-audited full SHA-256. A unique exact match in the connected local folder opens in the existing viewer.";
    const info=$("catalog-info");info.replaceChildren();
    for(const [label,value] of bookmark.link?[["Bookmark",bookmark.link.label],["Local file",bookmark.link.name],
      ["Identity","User-selected · unverified"],["Storage",bookmark.persistent?"Saved in this browser":"This page only"]]:
      [["Media","A Wish · exact-hash verified when opened"]]){
      const row=node("div");row.append(node("dt",label),node("dd",value));info.append(row);
    }
    $("catalog-instructions").textContent=bookmark.link?
      "Open the user-selected linked movie, or clear or relink it. File access may need permission again. Use Verify and open to check the audited folder identity by complete SHA-256.":
      "Select A Wish, then use Verify and open to check the unique local file by its complete SHA-256. If it is unavailable or ambiguous, choose a local file manually or Browse folder movies."+
      (folderMovieCount?" "+fmt(folderMovieCount)+" indexed movie"+(folderMovieCount===1?"":"s")+" can be browsed without linking.":"");
    $("catalog-open").textContent=wishManualFallback?"Choose local file manually":folder.connected?"Verify and open local movie":bookmark.link?"Open linked movie":"Open in viewer";
    $("catalog-open").className="primary";
    $("catalog-open").hidden=false;
    $("catalog-manual").hidden=true;
    $("catalog-folder").hidden=!folder.connected;
    $("catalog-folder").textContent="Browse folder movies";
    $("catalog-remove").hidden=true;
    $("catalog-message").textContent=bookmark.message;
    return;
  }
  $("catalog-folder").textContent="Locate in game folder";
  $("catalog-status").textContent=entry.status==="personal"?"Personal label":entry.status==="candidate"?"DLC candidate · unverified":"Scene reference · unverified";
  $("catalog-status").dataset.status=entry.status;
  $("catalog-evidence").textContent=entry.evidence;
  const info=$("catalog-info");info.replaceChildren();
  for(const [label,value] of [["File ID",entry.fileId||"Unknown"],["SHA-256",entry.sha256],["Other names",entry.aliases.join(", ")||"None"]]) {
    const row=node("div");row.append(node("dt",label),node("dd",value));info.append(row);
  }
  const opened=library.find(x=>!x.demo&&x.kind==="model"&&matchCatalog([entry],x.sha256).length);
  const connectedReady=folder.connected&&folder.finished&&!folder.indexing;
  const knownHashes=(!connectedReady||!entry.sha256)?null:new Map(library.filter(x=>!x.demo&&x.kind==="model"&&x.folderKey&&x.sha256).map(x=>[x.folderKey,x.sha256]));
  const shaVerified=connectedReady&&!!entry.sha256&&folder.entries.some(e=>e.ext==="g1m"&&(e.sha256===entry.sha256||(knownHashes&&knownHashes.get(e.key)===entry.sha256)));
  const verifiedLocal=opened||shaVerified;
  const idCandidate=!verifiedLocal&&connectedReady&&!!entry.sha256&&!!entry.fileId&&folder.entries.some(e=>e.ext==="g1m"&&e.fileId===entry.fileId);
  const canCheck=connectedReady&&!!entry.sha256;
  const canVerify=verifiedLocal||canCheck;
  $("catalog-open").hidden=!canVerify;
  $("catalog-open").className="primary";
  $("catalog-open").textContent=verifiedLocal?"Open in Preview":(idCandidate?"Verify and open":"Check local file");
  $("catalog-manual").hidden=false;
  $("catalog-manual").className=canVerify?"secondary":"primary";
  $("catalog-manual").textContent="Open manually";
  $("catalog-folder").hidden=!entry.fileId;
  $("catalog-folder").className="secondary";
  if(verifiedLocal){
    $("catalog-instructions").textContent=opened
      ?"A verified matching file is already open in Preview."
      :"A verified local match was found in the connected folder. Open it in Preview, or use a fallback action.";
  }else if(idCandidate){
    $("catalog-instructions").textContent="A local candidate was found in the connected folder. Verify and open checks the complete SHA-256 before opening. You can also locate by file ID or open a local file manually.";
  }else if(folder.connected&&!folder.finished){
    $("catalog-instructions").textContent="Indexing is still running. You can locate by file ID now, or open a local file manually. No local match is claimed until verified.";
  }else if(!folder.connected){
    $("catalog-instructions").textContent="Connect a game folder to locate a possible local file by ID, or open a local file manually. No local match is claimed while disconnected.";
  }else{
    $("catalog-instructions").textContent="No verified local match in the connected folder. Locate by file ID or open a local file manually. Matching uses SHA-256.";
  }
  $("catalog-remove").hidden=entry.status!=="personal"||!!entry.builtin;
  $("catalog-message").textContent="";
}
function catalogEntryPriority(entry){
  if(entry?.id===localCinematicLabel.id) return 3; // keep local cinematic accessible but not above identified
  const s=entry?.status;
  if(s==="verified"||s==="personal"||s==="embedded") return 0;
  if(s==="candidate") return 1;
  // scene reference / unknown / research
  return 2;
}
function catalogTileKind(entry){
  const category=catalogEntryCategory(entry);
  return category==="models"?"model":category==="movies"?"movie":category==="textures"?"texture":"other";
}
function listCatalog(){
  if(inventory){listInventory();return;}
  $("folder-more").hidden=true;
  const root=$("library-list");
  const base=searchCatalog(catalogEntries(),$("search").value);
  const filtered=catalogFilters.category?base.filter(e=>catalogEntryCategory(e)===catalogFilters.category):base;
  // Sort identified entries by name; retain evidence order for research and unverified entries.
  const entries=filtered.map((e,i)=>({e,i})).sort((a,b)=>{
    const pa=catalogEntryPriority(a.e), pb=catalogEntryPriority(b.e);
    return pa-pb || (pa===0?(a.e.name.localeCompare(b.e.name,undefined,{sensitivity:"base"})||
      String(a.e.variant??"").localeCompare(String(b.e.variant??""),undefined,{sensitivity:"base"})):0) || a.i-b.i;
  }).map(x=>x.e);
  root.replaceChildren();
  if(!entries.some(e=>e.id===catalogSelection))catalogSelection=entries[0]?.id??null;
  let sawUnverified=false;
  const categoryNames={models:"Model",movies:"Movie",textures:"Texture","other-supported":"Other supported"};
  for(const entry of entries){
    const unverified=catalogEntryPriority(entry)>=2;
    if(unverified && !sawUnverified){
      sawUnverified=true;
      const sep=node("p","Unverified scene / research references","catalog-group-label");
      sep.setAttribute("role","note");
      root.append(sep);
    }
    const b=node("button",undefined,"asset-row");b.type="button";b.setAttribute("aria-current",String(entry.id===catalogSelection));
    const tileKind=catalogTileKind(entry),ico=assetTile(tileKind,CATEGORY_ICONS[tileKind],unverified?"":catalogInitial(entry.name));
    const text=node("span",undefined,"asset-text");
    const categoryLabel=categoryNames[catalogEntryCategory(entry)]||"Asset";
    const showCategoryLabel=!catalogFilters.category && !(filtered.length && filtered.every(e=>catalogEntryCategory(e)===catalogEntryCategory(filtered[0])));
    const meta=[showCategoryLabel?categoryLabel:null, unverified?"Unverified reference":null].filter(Boolean).join(" · ");
    text.append(node("span",entry.name,"asset-name"),node("span",meta,"asset-kind"));
    if(entry.variant&&entry.variant!==categoryLabel)text.append(node("span",entry.variant,"asset-variant"));
    b.append(ico,text);b.addEventListener("click",()=>{
      cancelWishOpen();
      wishManualFallback=false;
      catalogSelection=entry.id;
      // Read before the list gives way to the details, which resets the scroll position.
      const listScroll=document.querySelector(".workspace").scrollTop;
      document.querySelector(".catalog-browser-layout").dataset.catalogPanel="detail";
      markCatalogSelection(root.children,b);
      renderCatalog();
      if(window.matchMedia("(max-width: 600px)").matches){
        catalogListScroll=listScroll;
        document.querySelector(".workspace").dataset.mobilePanel="catalog-detail";
        requestAnimationFrame(()=>{$("catalog-back").focus({preventScroll:true});document.querySelector(".workspace").scrollTop=0;});
      }
    });root.append(b);
  }
  if(!entries.length)root.append(node("p","No matching catalog entries.","empty-list"));
  setLibraryCount(entries.length);
  renderCatalog();
}
function visibleAssets(){
  if(!inventory)return [];
  const model=inventory.model;
  const searched=searchAssets(model.entries,$("search").value,model.identityFor,model.namesFor);
  return filterAssets(searched,catalogFilters,{identityFor:model.identityFor,duplicateGroups:model.duplicateGroups});
}
const inventoryTileKind=asset=>asset.ext==="g1m"?"model":asset.ext==="g1t"||asset.ext==="ktid"?"texture":"other";
function listInventory(){
  const model=inventory.model,root=$("library-list"),matches=visibleAssets(),page=pageSlice(matches,catalogLimit);
  if(restoredCatalogSelection&&assetSelection&&matches.includes(assetSelection)&&!page.items.includes(assetSelection))
    page.items[page.items.length-1]=assetSelection;
  restoredCatalogSelection=false;
  root.replaceChildren();
  // Keep the selection visible after filtering or resetting the page limit.
  if(!assetSelection||!page.items.includes(assetSelection))assetSelection=page.items[0]??null;
  for(const asset of page.items){
    const identity=model.identityFor(asset),name=(!identity.hint&&identity.entry?.name)||"0x"+asset.fileId+"."+asset.ext;
    const b=node("button",undefined,"asset-row");b.type="button";b.setAttribute("aria-current",String(asset===assetSelection));
    const tileKind=inventoryTileKind(asset),ico=assetTile(tileKind,CATEGORY_ICONS[tileKind]);
    const text=node("span",undefined,"asset-text");
    text.append(node("span",name,"asset-name"),node("span",["0x"+asset.fileId,asset.ext.toUpperCase(),
      Number.isFinite(asset.size)?size(asset.size):null].filter(Boolean).join(" · "),"asset-kind"));
    b.title=asset.archive+" · 0x"+asset.fileId+"."+asset.ext;
    b.append(ico,text);b.addEventListener("click",()=>{
      assetSelection=asset;markCatalogSelection(root.children,b);renderAsset();
      // Read before the list gives way to the details, which resets the scroll position.
      const listScroll=document.querySelector(".workspace").scrollTop;
      document.querySelector(".catalog-browser-layout").dataset.catalogPanel="detail";
      if(window.matchMedia("(max-width: 600px)").matches){
        catalogListScroll=listScroll;
        document.querySelector(".workspace").dataset.mobilePanel="catalog-detail";
        requestAnimationFrame(()=>{$("catalog-back").focus({preventScroll:true});document.querySelector(".workspace").scrollTop=0;});
      }
    });root.append(b);
  }
  if(!matches.length)root.append(node("p",inventory.entries.length?"No matching catalog entries.":"No assets in this catalog.","empty-list"));
  setLibraryCount(matches.length);
  $("folder-more").hidden=!page.hasMore;
  $("folder-more").textContent="Show more ("+fmt(page.remaining)+" remaining)";
  renderAsset();
}
function renderAsset(){
  const asset=assetSelection;
  updateResearchIdentity();
  $("catalog-content").hidden=true;
  $("catalog-asset").hidden=!asset;
  if(!asset)return;
  const model=inventory.model,identity=model.identityFor(asset),names=model.namesFor(asset);
  const duplicate=model.duplicateGroups.get(asset.sha256),collision=model.fileIdGroups.get(asset.fileId);
  const archive=inventory.meta.archives.get(asset.archive);
  $("catalog-title").textContent=(!identity.hint&&identity.entry?.name)||"0x"+asset.fileId+"."+asset.ext;
  syncSelectionTile("catalog-tile",inventoryTileKind(asset),CATEGORY_ICONS[inventoryTileKind(asset)]);
  $("catalog-subtitle").textContent=identity.hint?"File ID hint · "+identity.entry.name:identity.entry?.variant??"Inventory asset";
  const identityConfidence=identity.entry?.confidence;
  const identitySummary=identityLabel(identity)+(identityConfidence?" · "+identityConfidence+" confidence":"");
  $("catalog-subtitle").textContent=$("catalog-subtitle").textContent+" · "+identitySummary;
  $("catalog-subtitle").textContent=$("catalog-subtitle").textContent+" · 0x"+asset.fileId;
  const __assetFileId=$("asset-file-id"); if(__assetFileId) __assetFileId.textContent="0x"+asset.fileId;
  $("catalog-back").hidden=!window.matchMedia("(max-width: 600px)").matches;
  const status=$("asset-status");status.textContent=identityLabel(identity);status.dataset.status=identity.kind;
  $("asset-evidence").textContent=identity.hint?
    "Only a file ID hint matched; the SHA-256 differs, so this is not a confirmed identity.":
    identity.entry?.evidence??"No reference entry, personal label or embedded name matches this file ID or SHA-256. The identity is unknown.";
  const primarySource=identity.entry?.source??(identity.entry?.status==="personal"?"personal label":identity.entry?"reference entry":null);
  const sourceText=primarySource?primarySource+(identity.entry?.confidence?" · "+identity.entry.confidence+" confidence":"")+(identity.hint?" · file ID hint":""):"None";
  const info=$("asset-info");info.replaceChildren();
  const rows=[
    ["File ID","0x"+asset.fileId],["Type ID","0x"+asset.typeId],["Extension","."+asset.ext],
    ["Size",fmt(asset.size)+" bytes"],["SHA-256",asset.sha256],["Archive",asset.archive],
    ["Entry offset","0x"+asset.offset.toString(16)+" ("+fmt(asset.offset)+")"],
    ["Archive SHA-256",archive?.sha256??"Unknown"],
    ["Identity source",sourceText],
    ["Duplicate group",duplicate?fmt(duplicate.count)+" entries · "+fmt(duplicate.totalBytes)+" bytes":"Unique SHA-256"],
    ["File ID collisions",collision&&collision.count>1?fmt(collision.count)+" entries share this file ID":"None"]
  ];
  if(identity.entry?.aliases?.length)rows.push(["Other names",identity.entry.aliases.join(", ")]);
  for(const [label,value] of rows){const row=node("div");row.append(node("dt",label),node("dd",value));info.append(row);}
  $("asset-names-card").hidden=!names.length;
  $("asset-names").replaceChildren();
  for(const record of names.slice(0,12)){
    const li=node("li");
    const source=record.source.startsWith("embedded:")?record.source:record.source==="personal"?"personal label":"reference entry";
    li.append(node("span",record.name,"name-value"),
      node("span",[source,record.confidence,record.exact?"":"file ID hint"].filter(Boolean).join(" · "),"name-source"));
    $("asset-names").append(li);
  }
  $("asset-names-more").hidden=names.length<=12;
  $("asset-names-more").textContent="+"+fmt(names.length-12)+" more";
  const previewable=isPreviewableExtension(asset.ext);
  $("asset-open").hidden=!previewable;$("asset-folder").hidden=!previewable;
  $("asset-preview-note").hidden=previewable;
  $("asset-preview-note").textContent=previewable?"":"Metadata only - ."+asset.ext+" cannot be previewed";
  $("asset-message").textContent="";
  if(!previewable){$("asset-instructions").textContent="This entry has metadata only in the viewer.";return;}
  const opened=library.find(x=>!x.demo&&x.sha256===asset.sha256);
  const connectedReady=folder.connected&&folder.finished&&!folder.indexing;
  const knownHashes=(!connectedReady||!asset.sha256)?null:new Map(library.filter(x=>!x.demo&&x.kind==="model"&&x.folderKey&&x.sha256).map(x=>[x.folderKey,x.sha256]));
  const shaVerified=connectedReady&&!!asset.sha256&&folder.entries.some(e=>e.ext===asset.ext&&(e.sha256===asset.sha256||(knownHashes&&knownHashes.get(e.key)===asset.sha256)));
  const verifiedLocal=opened||shaVerified;
  const idCandidateG1m=!verifiedLocal&&asset.ext==="g1m"&&connectedReady&&!!asset.sha256&&!!asset.fileId&&folder.entries.some(e=>e.ext==="g1m"&&e.fileId===asset.fileId);
  const canCheckG1m=asset.ext==="g1m"&&connectedReady&&!!asset.sha256;
  const canVerify=verifiedLocal||idCandidateG1m||canCheckG1m;
  const showOpen=previewable&&(canVerify||asset.ext!=="g1m");
  $("asset-open").hidden=!showOpen;
  $("asset-open").className="primary";
  $("asset-open").textContent=verifiedLocal?"Open in Preview":(idCandidateG1m?"Verify and open":(canCheckG1m?"Check local file":"Open files"));
  $("asset-manual").hidden=!previewable;
  $("asset-manual").className=showOpen&&canVerify?"secondary":"primary";
  $("asset-manual").textContent="Open manually";
  $("asset-folder").className="secondary";
  if(!previewable){
    $("asset-instructions").textContent="This entry has metadata only in the viewer.";
  }else if(verifiedLocal){
    $("asset-instructions").textContent=opened
      ?"A verified matching file is already open in Preview."
      :"A verified local match was found in the connected folder. Open it in Preview, or use a fallback action.";
  }else if(idCandidateG1m){
    $("asset-instructions").textContent="A local candidate was found in the connected folder. Verify and open checks the complete SHA-256 before opening. You can also locate by file ID or open a local file manually.";
  }else if(folder.connected&&!folder.finished){
    $("asset-instructions").textContent="Indexing is still running. You can locate by file ID now, or open a local file manually. No local match is claimed until verified.";
  }else if(!folder.connected){
    $("asset-instructions").textContent="Connect a game folder to locate a possible local file, or open a local file manually. No local match is claimed while disconnected.";
  }else{
    $("asset-instructions").textContent="No verified local match in the connected folder. Locate by file ID or open a local file manually. Matching uses SHA-256.";
  }
}
const MAX_FILE=256*1024*1024;
// Session cap over up to MAX_FILES open files plus motions. The G1M cost
// charges every retained decoded array (formats.js estimateG1MPreviewBytes),
// including the tangent frame and second UV; the largest corpus G1M is ~35 MiB,
// so the cap bounds many large models rather than any single one.
const MAX_SESSION=512*1024*1024,MAX_FILES=32;
function sessionUsage(){
  const pending=pendingSessionRemovals.reduce((n,r)=>n+(r.item?.demo?0:(r.item.cost||0)),0);
  return library.filter(x=>!x.demo).reduce((n,x)=>n+x.cost,0)+motions.reduce((n,m)=>n+m.cost,0)+linkedBytes+pending;
}
const fmt=n=>new Intl.NumberFormat().format(n);
function size(n){return n<1024?fmt(n)+" B":n<1048576?(n/1024).toFixed(1)+" KiB":(n/1048576).toFixed(1)+" MiB";}
function setLibraryCount(count){
  const badge=$("library-count");
  badge.textContent=fmt(count);
  badge.title=fmt(count)+" matching results";
  badge.setAttribute("aria-label",badge.title);
  // Empty states say what to try next; the search glyph adds a way to clear.
  const empty=$("library-list")?.querySelector(".empty-list");
  if(empty)decorateEmptyState(empty);
}
function clearSearchAndFilters(){
  const search=$("search");
  search.value="";
  if(libraryTab==="catalog")resetCatalogFilters();
  else if(libraryTab==="files"||libraryTab==="folder"){
    $("type-filter").value="all";
    typeFilters[libraryTab]="all";
    if(libraryTab==="folder")folderBrowserCategory="all";
  }
  search.dispatchEvent(new Event("input",{bubbles:true}));
  search.focus();
}
function decorateEmptyState(p){
  if(p.dataset.emptyDecorated)return;
  p.dataset.emptyDecorated="1";
  const text=p.textContent||"";
  let glyph="folder",hint="";
  if(/^No matching|^No assets/i.test(text)){glyph="search";hint="Try a shorter name or ID, or clear the filters.";}
  else if(/^No favorites/i.test(text)){glyph="cards";hint="Use the star on an asset in Game folder to keep it here.";}
  else if(/^No recent/i.test(text)){glyph="back";hint="Assets you open appear here on this device.";}
  p.replaceChildren(icon(glyph),node("span",text,"px-empty-message"));
  if(hint)p.append(node("span",hint,"px-hint"));
  if(glyph==="search"){
    const clear=node("button","Clear search and filters","secondary");clear.type="button";
    clear.addEventListener("click",clearSearchAndFilters);
    p.append(clear);
  }
}
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function icon(name){const s=document.createElementNS("http://www.w3.org/2000/svg","svg");s.setAttribute("class","icon");s.setAttribute("aria-hidden","true");
  const u=document.createElementNS("http://www.w3.org/2000/svg","use");u.setAttribute("href","#i-"+name);s.append(u);return s;}
// Type tile shared by every list and details pane. The kind only tints the tile;
// the initial comes from a catalog name and never stands in for a thumbnail.
function assetTile(kind,iconName,initial=""){
  const tile=node("span",undefined,"asset-icon");tile.dataset.kind=kind;
  if(initial)tile.dataset.initial=initial;
  tile.append(icon(iconName));
  return tile;
}
function syncSelectionTile(id,kind,iconName,initial=""){
  const tile=$(id),next=assetTile(kind,iconName,initial);
  tile.dataset.kind=kind;
  if(initial)tile.dataset.initial=initial;else delete tile.dataset.initial;
  tile.replaceChildren(...next.childNodes);
}
const catalogInitial=name=>[...String(name??"").trim()][0]?.toUpperCase()??"";
function selected(){return library.find(x=>x.id===current);}
function revealCurrent(){
  const item=selected();
  if(!item)return;
  if(typeFilters.files!=="all"&&typeFilters.files!==item.kind)typeFilters.files="all";
  if(libraryTab==="files")$("type-filter").value=typeFilters.files;
  if(libraryTab==="files"&&!filterSessionAssets([item],$("search").value).length)$("search").value="";
}
// Only a failure is critical enough for the strip; other messages are
// warnings collected by the compact diagnostics chip.
function noticeSeverity(message){
  return /unsupported|could not|failed|invalid|exceeds|truncated|error|limit|no selected file matched/i.test(String(message))?"error":"warning";
}
// severity may be given by the producer when it knows better than the text.
function notice(message,severity=null,context=undefined){
  const text=message||"",level=text?(severity??noticeSeverity(text)):"info";
  if(text)recordDiagnostic(text,level,context);
  const inPreview=window.matchMedia("(max-width: 600px)").matches&&
    document.querySelector(".workspace").dataset.mobilePanel==="preview";
  for(const id of ["notice","preview-notice"]){
    const show=level==="error"&&id===(inPreview?"preview-notice":"notice");
    $(id).textContent=show?text:"";$(id).hidden=!show;
  }
}
function viewError(message,context=undefined){
  $("view-error").textContent=message||"";$("view-error").hidden=!message;
  if(message)recordDiagnostic(message,"error",context);
}
function list(){
  if(libraryTab==="catalog"){listCatalog();return;}
  if(libraryTab==="folder"){listFolder();return;}
  if(libraryTab==="favorites"){listFavorites();return;}
  if(libraryTab==="recent"){listRecent();return;}
  $("folder-more").hidden=true;
  const root=$("library-list");root.replaceChildren();
  const entries=filterSessionAssets(library,$("search").value,typeFilters.files);
  for(const item of entries){
    const row=node("div",undefined,"asset-row-wrap");row.dataset.sessionId=item.id;row.classList.toggle("is-current",item.id===current);
    const b=node("button",undefined,"asset-row");b.type="button";b.setAttribute("aria-current",String(item.id===current));
    const isModel=item.kind==="model"||item.kind==="model-pack";
    const ico=assetTile(isModel?"model":item.kind==="movie"?"movie":item.kind==="texture"?"texture":"other",isModel?"cube":item.kind==="movie"?"film":item.kind==="texture"?"image":"list");
    const text=node("span",undefined,"asset-text");text.append(node("span",item.name,"asset-name"),node("span",(item.demo?"Synthetic · ":"")+(item.kind==="model"?"G1 model":item.kind==="model-pack"?"G1MX model pack":item.kind==="physics"?"G1P physics parameters":item.kind==="g1cox"?"G1COX compound collision":item.kind==="shader-set"?"G1S shader set":item.kind==="effect"?"G1E effect container":item.kind==="efpl"?"EFPL parameter payload":item.kind==="grp"?"GRP group descriptors":item.kind==="sid"?"SID shader bind table":item.kind==="shader-params"?"SWG shader parameters":item.kind==="effect-meta"?"G1EM effect metadata":item.kind==="rig-table"?"RIGBIN rig table":item.kind==="kids-records"?"KIDS object records":item.kind==="ktf2"?"KTF2 container":item.kind==="texinfo"?"TEXINFO table":item.kind==="texture-slots"?"KTS texture slots":item.kind==="g1co"?"G1CO collision":item.kind==="ktsr"?"KTSR sound bank":item.kind==="movie"?"Movie":item.kind==="ktid"?"KTID bind table":item.kind==="kidsobjdb"?"kidsobjdb records":item.kind==="oid"?"OID object table":item.kind==="mtl"?"MTL material list":item.kind==="kscl"?"KSCL node tree":item.kind==="oneoff"?"one-off FSR family":"G1 texture"),"asset-kind"));
    b.append(ico,text);b.addEventListener("click",()=>{
      sessionSelectionRevision++;
      current=item.id;textureIndex=0;surface="";show();
      renderDiagnostics();
      // Switching assets persists the new selection; the zero delay also
      // replaces any debounced write still holding the previous asset.
      scheduleSessionSave(0);
      const _item=item;
      if(_item?.demo) void favoritesRecentStore.recordRecent({identity:"demo:"+_item.id,kind:"demo",name:_item.name,folderName:null,openedAt:Date.now()});
      if(window.matchMedia("(max-width: 600px)").matches)focusPreview();
      else root.querySelector('[aria-current="true"]')?.focus({preventScroll:true});
    });
    const remove=node("button",undefined,"session-remove");remove.type="button";
    remove.setAttribute("aria-label","Remove "+item.name+" from session");remove.title="Remove from session";
    remove.append(icon("close"));
    remove.addEventListener("click",event=>{event.stopPropagation();removeSessionItem(item.id);});
    row.append(b,remove);root.append(row);
  }
  if(!entries.length)root.append(node("p","No matching files.","empty-list"));
  setLibraryCount(entries.length);$("clear").disabled=!loading&&!library.some(x=>!x.demo);
}
let sessionRemovalSequence=0;
let sessionSelectionRevision=0;
const pendingSessionRemovals=[];
let sessionOrder=[];
function ensureSessionOrder(){
  const live=new Set([...library,...pendingSessionRemovals.map(removal=>removal.item)].map(item=>item.id));
  sessionOrder=sessionOrder.filter(id=>live.has(id));
  for(const item of library)if(!sessionOrder.includes(item.id))sessionOrder.push(item.id);
  for(const removal of pendingSessionRemovals)if(!sessionOrder.includes(removal.item.id))sessionOrder.push(removal.item.id);
}
function renderSessionRemovals(){
  const root=$("library-toasts"),activeId=document.activeElement?.dataset?.undoRemovalId;root.replaceChildren();
  for(const removal of pendingSessionRemovals){
    const toast=node("div",undefined,"library-toast");
    toast.append(node("span","Removed "+removal.item.name+" — undo keeps its session slot reserved."));
    const undo=node("button","Undo","text-button");undo.type="button";undo.setAttribute("aria-label","Undo removal of "+removal.item.name);
    undo.dataset.undoRemovalId=String(removal.id);undo.addEventListener("click",()=>undoSessionRemoval(removal.id));toast.append(undo);root.append(toast);
  }
  if(activeId){
    const restored=root.querySelector(`[data-undo-removal-id="${CSS.escape(activeId)}"]`);
    if(restored)restored.focus({preventScroll:true});
    else ($("library-list").querySelector(".session-remove")??$("files-tab")).focus({preventScroll:true});
  }
}
function removeSessionItem(id){
  const index=library.findIndex(item=>item.id===id&&!item.demo);if(index<0)return;
  ensureSessionOrder();
  const focused= document.activeElement?.closest?.(".asset-row-wrap");
  const focusIndex=focused?[...$("library-list").children].indexOf(focused):index;
  const item=library[index],wasActive=current===id;
  library.splice(index,1);
  const next=library[Math.min(index,library.length-1)]??library[0];
  const removal={id:++sessionRemovalSequence,item,index,order:sessionOrder.indexOf(item.id),wasActive,fallbackId:wasActive?next?.id:null,selectionRevision:sessionSelectionRevision,timer:null};
  pendingSessionRemovals.push(removal);renderSessionRemovals();
  removal.timer=setTimeout(()=>{const at=pendingSessionRemovals.findIndex(entry=>entry.id===removal.id);if(at>=0){pendingSessionRemovals.splice(at,1);ensureSessionOrder();renderSessionRemovals();}},8000);
  if(item.kind==="texture"){cancelThumbnails();textureCache.clear();}
  if(wasActive){releaseMovieUrl();current=next?.id??"";textureIndex=0;textureSlice=0;surface="";surfaceIndex=-1;}
  refreshCompareSources();
  if(current)show();else list();
  const rows=[...$("library-list").querySelectorAll(".asset-row-wrap")];
  (rows[Math.min(Math.max(0,focusIndex),rows.length-1)]?.querySelector(".session-remove")??$("files-tab")).focus({preventScroll:true});
  scheduleSessionSave(0);
}
function undoSessionRemoval(id){
  const at=pendingSessionRemovals.findIndex(removal=>removal.id===id);if(at<0)return;
  ensureSessionOrder();
  const removal=pendingSessionRemovals[at];
  const localCount=library.filter(x=>!x.demo).length;
  const pendingOthers=pendingSessionRemovals.filter((r,i)=>i!==at&&!r.item.demo).length;
  if(!removal.item.demo&&localCount+pendingOthers>=MAX_FILES){notice("Can't undo removal: session file limit reached. Remove or clear another file first.","error");renderSessionRemovals();return;}
  const pendingOtherCost=pendingSessionRemovals.reduce((n,r,i)=>n+(i===at||r.item.demo?0:(r.item.cost||0)),0);
  const usage=library.filter(x=>!x.demo).reduce((n,x)=>n+x.cost,0)+motions.reduce((n,m)=>n+m.cost,0)+linkedBytes+pendingOtherCost;
  if(!removal.item.demo&&usage+(removal.item.cost||0)>MAX_SESSION){notice("Can't undo removal: session memory budget would be exceeded. Remove or clear another file first.","error");renderSessionRemovals();return;}
  pendingSessionRemovals.splice(at,1);
  clearTimeout(removal.timer);
  const insertAt=library.findIndex(item=>sessionOrder.indexOf(item.id)>removal.order);
  library.splice(insertAt<0?library.length:insertAt,0,removal.item);
  if(removal.wasActive&&current===removal.fallbackId&&sessionSelectionRevision===removal.selectionRevision){current=removal.item.id;textureIndex=0;textureSlice=0;surface="";surfaceIndex=-1;}
  renderSessionRemovals();
  refreshCompareSources();
  if(removal.item.kind==="texture"){cancelThumbnails();textureCache.clear();}
  list();if(current)show();
  $("library-list").querySelector(`[data-session-id="${CSS.escape(removal.item.id)}"] .session-remove`)?.focus({preventScroll:true});
  scheduleSessionSave(0);
}
function details(rows){
  const dl=$("file-info");dl.replaceChildren();
  for(const row of rows){
    if(!row) continue;
    const [a,b]=row;
    if(b===undefined||b===null||b===false) continue;
    const pair=node("div");pair.append(node("dt",a),node("dd",String(b)));dl.append(pair);
  }
}
function metrics(rows){
  const el=$("summary-grid");el.replaceChildren();
  for(const [a,b] of rows){const box=node("div",undefined,"metric");box.append(node("span",a),node("strong",String(b)));el.append(box);}
}
// Folder results retain file handles and small descriptors. Payloads are read
// only when a result is opened, and never leave the browser.
const hexId=n=>Number.isInteger(n)?n.toString(16).padStart(8,"0"):null;
const localPath=file=>folderPaths.get(file)||file.webkitRelativePath||file.name;
const looseId=name=>/(?:^|[_-])(?:0x)?([0-9a-f]{8})\.(?:g1mx|g1cox|g1[mts]|g1p|g1e|efpl|g1co|kts|ktid|kidsobjdb|kscl|grp|133d2c3b|bin)$/i.exec(name)?.[1].toLowerCase()??null;
const referencesById=new Map();
for(const entry of allReferenceEntries){
  if(!referencesById.has(entry.fileId))referencesById.set(entry.fileId,[]);
  referencesById.get(entry.fileId).push(entry);
}
function refreshFolderEntryLabels(entry){
  const refs=referencesById.get(entry.fileId)||[];
  const matches=entry.sha256?matchCatalog(catalogEntries(),entry.sha256):[];
  entry.catalogMatch=matches.find(label=>label.status==="personal")??matches[0]??null;
  entry.reference=refs[0]??null;
  entry.searchText=[entry.name,entry.fileId,entry.path,entry.movie?movieKindLabel(entry.movie):"",
    ...[...refs,...matches].flatMap(r=>[r.name,r.variant,...r.aliases])].join(" ").toLowerCase();
}
function refreshFolderLabels(){
  for(const entry of folder.entries)if(entry.sha256)refreshFolderEntryLabels(entry);
}
function addFolderEntry(entry){
  refreshFolderEntryLabels(entry);
  folder.entries.push(entry);
}
// Database payloads support automatic texture linking. They are kept out of
// folder.entries so the visible asset list and its counts stay model/texture only.
function addFolderDatabase(entry){
  folder.databases.push(entry);
}
// Canonical database order: loose entries first (enumeration order), then
// archive entries by archive index and descriptor offset. Texture lookup takes
// the first match for a file ID, so a fresh index and a reuse-only reopen of
// the same folder content must produce the same order.
function sortFolderDatabases(){
  const loose=folder.databases.filter(entry=>!entry.descriptor);
  const archived=folder.databases.filter(entry=>entry.descriptor);
  archived.sort((a,b)=>(a.fileIndex??-1)-(b.fileIndex??-1)||a.descriptor.offset-b.descriptor.offset);
  folder.databases=[...loose,...archived];
}
function pickerAvailable(){return typeof window.showDirectoryPicker==="function";}
// The button names the action it performs: re-selecting is not reconnecting.
function reconnectLabel(){
  if(!savedRecord?.handle)return "Re-select game folder";
  if(savedPermission==="prompt")return "Allow folder access";
  if(savedPermission==="denied"||savedPermission==="unavailable")return "Re-select game folder";
  return "Reconnect folder";
}
function reselectMessage(){
  return pickerAvailable()?"Select the folder again to open assets.":
    "This browser cannot keep folder access between visits. Select the folder again to open assets.";
}
function folderWhyText(){
  const lines=[];
  if(pickerAvailable()){
    if(savedRecord?.handle)lines.push("After a refresh the viewer reconnects when access is still granted; otherwise it asks once.");
    else lines.push("This saved index has no folder handle, so select the folder again to open assets.");
    lines.push("Access across a full browser restart depends on the browser.");
  }else{
    lines.push("This browser cannot keep folder access between visits. The saved index stays searchable, but the folder must be selected again after a refresh.");
    lines.push("In Brave, folder access is optional at brave://flags/#file-system-access-api.");
  }
  lines.push("Saved locally: folder index and session settings only (names, paths, IDs, fingerprints, view state). Game file contents are not saved or uploaded.");
  return lines.join(" ");
}
let folderManagementConnected=false,folderManagementBusyOpen=false,folderRecentRequest=0,folderRecentGeneration=-1;
let folderBrowserCategory="all",folderBrowserSelectionKey=null,folderBrowserLayout="grid";
function setFolderLayout(layout){
  folderBrowserLayout=layout==="list"?"list":"grid";
  const panel=$("folder-panel");
  if(panel)panel.dataset.folderLayout=folderBrowserLayout;
  const list=$("library-list");
  if(list)list.dataset.folderLayout=folderBrowserLayout;
  const toggle=$("folder-view-toggle");
  if(toggle)for(const control of toggle.querySelectorAll("[data-folder-layout]"))control.setAttribute("aria-pressed",String(control.dataset.folderLayout===folderBrowserLayout));
}
function updateFolderProgress(){
  const el=$("folder-progress");
  if(!el)return;
  const busy=!!(folder.indexing||folder.reconnecting);
  el.hidden=!busy;
  const total=Number(folder.indexTotal)||0;
  const done=Number(folder.indexDone)||0;
  const assets=(folder.entries&&folder.entries.length)||0;
  const hasTotal=busy&&total>0;
  const pct=hasTotal?Math.max(0,Math.min(100,Math.round((done/total)*100))):0;
  const bar=$("folder-progress-bar");
  if(bar){
    if(hasTotal)bar.style.width=pct+"%";
    else bar.style.width="";
  }
  const track=el.querySelector(".folder-progress-track");
  if(track){
    track.classList.toggle("indeterminate",busy&&!hasTotal);
    if(hasTotal)track.setAttribute("aria-valuenow",String(pct));
    else track.removeAttribute("aria-valuenow");
    track.setAttribute("aria-valuetext",hasTotal?(fmt(done)+" of "+fmt(total)+" archives indexed"):(busy?"Indexing":"Idle"));
  }
  const label=$("folder-progress-label");
  if(label)label.textContent=folder.reconnecting?"Reconnecting folder":"Indexing folder";
  const text=$("folder-progress-text");
  if(text){
    if(hasTotal)text.textContent=fmt(done)+" / "+fmt(total)+" archives · "+fmt(assets)+" assets found";
    else if(busy)text.textContent=fmt(assets)+" assets found so far";
    else text.textContent="";
  }
  const note=$("folder-progress-note");
  if(note)note.hidden=!busy;
  const top=$("topbar-progress-text");
  if(top)top.textContent=hasTotal?("Indexing "+fmt(done)+" / "+fmt(total)):(busy?"Indexing…":"");
}
function updateFolderResultsMeta(visibleCount){
  const countEl=$("folder-results-count");
  if(countEl)countEl.textContent=fmt(visibleCount)+" result"+(visibleCount===1?"":"s");
  const stateEl=$("folder-results-browse-state");
  if(stateEl){
    if(folder.indexing||folder.reconnecting)stateEl.textContent="Indexing continues — you can browse results already found.";
    else if(folder.connected&&folder.finished)stateEl.textContent="Local index ready.";
    else if(folder.connected)stateEl.textContent="Browsing connected folder.";
    else stateEl.textContent="";
  }
}
let lastFolderManagementConnected=null;
function placeFolderManagement(connected){
  const fm=$("folder-management");
  if(!fm) return;
  const start=$("viewer-start");
  const panel=$("folder-panel");
  if(!panel) return;
  const scrollHost=document.querySelector(".workspace");
  const savedScroll=scrollHost?scrollHost.scrollTop:0;
  const wasConnected=lastFolderManagementConnected;
  const isTransition=wasConnected!==connected;
  lastFolderManagementConnected=connected;
  const active=document.activeElement;
  const focusInDisclosure=!!active && fm.contains(active);
  const focusInWelcome=!!active && !!start && start.contains(active) && !fm.contains(active);
  if(connected && focusInWelcome){
    const summary=fm.querySelector("summary");
    if(summary) setTimeout(()=>summary.focus({preventScroll:true}),0);
  }
  if(focusInDisclosure){
    if(active && document.contains(active)) setTimeout(()=>active.focus({preventScroll:true}),0);
  }
  if(!connected && isTransition && active === $("folder-clear")){
    const summary=fm.querySelector("summary");
    if(summary) setTimeout(()=>summary.focus({preventScroll:true}),0);
  }
  if(connected){
    if(fm.parentElement!==panel){
      const anchor=$("connected-browser");
      if(anchor && anchor.parentElement===panel) panel.insertBefore(fm,anchor);
      else panel.appendChild(fm);
    }
  }else if(start && fm.parentElement!==start){
    start.appendChild(fm);
  }
  if(scrollHost) scrollHost.scrollTop=savedScroll;

}
function updateFolderBrowser(){
  const connected=!!folder.connected;
  const panel=$("folder-panel");
  panel.dataset.connected=String(connected);
  panel.dataset.folderLayout=folderBrowserLayout;
  placeFolderManagement(connected);
  $("connected-browser").hidden=!connected;
  $("folder-browser-layout").hidden=!connected;
  const start=$("viewer-start"); if(start) start.hidden=connected;

  const guide=$("folder-guide"); if(guide) guide.hidden=connected;
  if(folder.indexing||folder.reconnecting){
    $("folder-management").open=true;
    folderManagementBusyOpen=true;
  }else if(folderManagementBusyOpen){
    $("folder-management").open=false;
    folderManagementBusyOpen=false;
  }else if(connected!==folderManagementConnected){
    $("folder-management").open=!connected;
    folderManagementConnected=connected;
    if(!connected){folderRecentGeneration=-1;folderRecentRequest++;}
  }
  folderManagementConnected=connected;
  // A reconnect can finish indexing after the browser first becomes visible.
  // Resolve saved recents once the complete set of entries is available.
  if(connected&&folder.finished&&folderRecentGeneration!==folderGeneration){
    folderRecentGeneration=folderGeneration;
    void refreshFolderRecent();
  }
  updateFolderProgress();
}
async function refreshFolderRecent(){
  const request=++folderRecentRequest,root=$("folder-recent-list");
  const records=await favoritesRecentStore.loadRecent().catch(()=>[]);
  if(request!==folderRecentRequest||!folder.connected)return;
  root.replaceChildren();
  let count=0;
  for(const rec of records){
    if(rec.kind!=="folder"||rec.folderName!==folder.name)continue;
    const entry=savedFolderEntry(rec);
    if(!entry)continue;
    const button=node("button",undefined,"folder-recent-row");button.type="button";
    const bytes=entry.size??entry.descriptor?.raw;
    button.append(node("span",entry.catalogMatch?.name??entry.name,"asset-name"),
      node("span",[entry.ext.toUpperCase(),Number.isFinite(bytes)?size(bytes):null].filter(Boolean).join(" · "),"asset-kind"));
    button.addEventListener("click",()=>void openFolderEntry(entry));
    root.append(button);
    if(++count===5)break;
  }
  $("folder-recent-section").hidden=!count;
}
for(const button of document.querySelectorAll("[data-folder-category]"))button.addEventListener("click",()=>{
  folderBrowserCategory=button.dataset.folderCategory;folderLimit=100;listFolder();
});
$("folder-view-toggle").addEventListener("click",event=>{
  const button=event.target.closest("[data-folder-layout]");if(!button)return;
  setFolderLayout(button.dataset.folderLayout);
});
function folderStatus(){
  studioLinks?.availability();
  updateFolderBrowser();
  $("folder-status").textContent=folder.status;
  const idEl=$("folder-connected-identity");
  if(idEl){
    if(folder.connected&&folder.name) idEl.textContent=folder.name + (folder.finished?" · Local index ready":" · Indexing locally");
    else if(folder.name) idEl.textContent=folder.name;
    else idEl.textContent="Local folder connected.";
  }
  const titleEl=$("folder-connected-title");
  if(titleEl) titleEl.textContent=folder.connected?"Browse assets":"Browse assets";
  $("folder-cancel").hidden=!folder.indexing&&!folder.reconnecting;
  $("folder-clear").hidden=!folder.connected;
  $("folder-choose").textContent=folder.connected?"Choose another folder":"Choose game folder";
  $("folder-remember").checked=rememberEnabled;
  $("folder-remember").disabled=!storageReady||preferencePending;
  $("folder-storage-status").textContent=storageMessage;
  const showReconnect=!storageReady?false:!!savedRecord&&!folder.connected;
  $("folder-reconnect").hidden=!showReconnect;
  $("folder-reconnect").textContent=reconnectLabel();
  // A saved disconnected index should make reconnect the primary action.
  $("folder-reconnect").className=showReconnect?"primary":"secondary";
  // Returning users see the same saved-folder/permission state and the same
  // reconnect/reselect handler above the welcome tiles, without opening settings.
  const savedLine=$("viewer-start-saved");
  if(savedLine){
    savedLine.hidden=!showReconnect;
    if(showReconnect){
      const next=reconnectLabel();
      const state = folder.reconnecting ? "Reconnecting…"
        : folder.indexing ? "Indexing locally…"
        : (savedPermission==="prompt" ? "Permission needed to reconnect."
        : (savedPermission==="denied"||savedPermission==="unavailable") ? "Folder access unavailable. Re-select the folder."
        : "Saved local index ready to reconnect.");
      $("viewer-start-saved-status").textContent="Saved folder: "+savedRecord.snapshot.name+" · "+state;
      const action=$("viewer-start-reconnect");
      action.hidden=false;
      action.className="primary";
      action.textContent=next;
      $("viewer-start-choose").classList.toggle("viewer-entry-tile-primary", false);
      $("viewer-start-choose").querySelector(".viewer-entry-tile-desc").textContent="Choose a different folder or reconnect your saved local index.";
    } else {
      $("viewer-start-choose").classList.toggle("viewer-entry-tile-primary", true);
      $("viewer-start-choose").querySelector(".viewer-entry-tile-desc").textContent="Connect your installed game to organize its assets and discover related files.";
    }
  }
  $("folder-choose").className=(showReconnect&&!folder.connected)?"secondary":"primary";
  $("folder-forget").hidden=!savedRecord&&!(rememberEnabled&&folder.connected)&&!forgetFailed;
  $("folder-forget").disabled=(!storageReady&&!storageRecovery)||preferencePending;
  $("folder-standard").hidden=!pickerAvailable();
  $("folder-picker-help").hidden=!pickerAvailable();
  $("folder-why-text").textContent=folderWhyText();
  $("session-restore").checked=sessionRestoreEnabled;
  $("session-status").textContent=sessionNotice;
  updateMotionDiscoveryControls();
  // Consolidated display of the same folder state; nothing is recomputed.
  updateWorkspaceStatus();
}
function scheduleFolderList(){
  if(libraryTab!=="folder"||folderRenderTimer!==null)return;
  folderRenderTimer=setTimeout(()=>{folderRenderTimer=null;if(libraryTab==="folder")listFolder();},200);
}
// Metadata-only favorite toggles bound to the existing favorites store.
async function refreshFavoriteIdentities(){
  try{await favoriteIdentityRead.loadFavorites();}
  catch{}
}
function favoriteRecordForEntry(entry){
  if(!folder.name||!entry)return null;
  const identity="folder:"+folder.name+"|"+folderEntryIdentity(entry);
  const fields={identity,kind:"folder",name:entry.name,folderName:folder.name,
    ext:entry.ext??null,path:entry.path??null,fileId:entry.fileId??null,
    descriptor:entry.descriptor??null,size:entry.size,lastModified:entry.lastModified,createdAt:Date.now()};
  return favoritesRecent.readFavorite(fields)||favoritesRecent.readFavorite({
    identity,kind:"folder",name:String(entry.name||"").slice(0,512),folderName:folder.name,
    path:entry.path??null,createdAt:Date.now()});
}
// Preserve the currently focused row or toggle across a favorite rebuild.
function captureFavoriteFocus(state,root){
  if(!state)return null;
  const active=document.activeElement,wrap=active?.closest(".asset-row-wrap");
  if(!wrap||!root.contains(wrap))return null;
  return {identity:wrap.dataset.favoriteRow,toggle:active.matches(".fav-toggle"),
    index:[...root.querySelectorAll(".fav-toggle")].indexOf(active),activated:active===state.button};
}
function restoreFavoriteFocus(state,root){
  if(!state)return;
  const wrap=[...root.querySelectorAll(".asset-row-wrap")].find(w=>w.dataset.favoriteRow===state.identity);
  const control=wrap?.querySelector(state.toggle?".fav-toggle":".asset-row:not([disabled])");
  if(control){control.focus();return;}
  if(!state.activated)return;
  const toggles=[...root.querySelectorAll(".fav-toggle")];
  if(toggles.length){toggles[Math.min(Math.max(state.index,0),toggles.length-1)].focus();return;}
  const row=root.querySelector(".asset-row:not([disabled])");
  if(row)row.focus();else $("search").focus();
}
function favoriteToggle(record,after){
  const active=favoriteIdentities.has(record.identity);
  const b=node("button",undefined,"fav-toggle");b.type="button";
  b.dataset.favorite=record.identity;
  b.setAttribute("aria-pressed",String(active));
  const label=active?"Remove from favorites":"Add to favorites";
  b.setAttribute("aria-label",label);b.title=label;b.textContent=active?"★":"☆";
  b.addEventListener("click",async event=>{
    event.stopPropagation();
    try{
      if(active)await favoritesRecentStore.removeFavorite(record.identity);
      else await favoritesRecentStore.saveFavorite(record);
    }catch(error){notice("Favorites update failed: "+error.message);return;}
    await refreshFavoriteIdentities();
    if(after)after({button:b});
  });
  return b;
}
function rowWithFavorite(row,record,after){
  if(!record)return row;
  const wrap=node("div",undefined,"asset-row-wrap");
  wrap.dataset.favoriteRow=record.identity;
  if(row.getAttribute("aria-current")==="true")wrap.classList.add("is-current");
  wrap.append(row,favoriteToggle(record,after));
  return wrap;
}
function addMovieFrameAction(entry,wrap){
  if(movieContactSheets&&movieContactKey===entry.key&&movieContactCard){wrap.append(movieContactCard);return;}
  const card=node("div",undefined,"movie-inline-card");
  const show=node("button","Generate local frames","secondary movie-inline-show");
  show.type="button";
  const content=node("div",undefined,"movie-inline-content");content.hidden=true;
  show.addEventListener("click",()=>{
    if(!folder.connected||!folder.finished){content.hidden=false;content.textContent="Finish indexing the connected folder before generating local frames.";return;}
    movieContactSheets?.destroy();movieContactSheets=null;movieContactCard=card;movieContactKey=entry.key;
    content.hidden=false;
    movieContactSheets=createMovieContactSheets({root:content,entries:[entry],knownLabels:{[localCinematicLabel.fileId]:localCinematicLabel.name,[localCinematicLabel.filename]:localCinematicLabel.name},
      identityFor:item=>String(item.fileId??"").toLowerCase()===localCinematicLabel.fileId||String(item.name??"").toLowerCase()===localCinematicLabel.filename.toLowerCase()?localCinematicLabel:null,
      identityEntries:[...folder.entries,...folder.movieHeaderFailures],read:readFolderEntryBytes,hash:sha256Bytes,
      getFile:async item=>{if(item.file)return item.file;const bytes=await readFolderEntryBytes(item);return new File([bytes],item.name,{type:"video/mp4"});},
      onOpen:async(item,file)=>{clearMovieContactSheets();await openFolderEntry({...item,file});}
    });
    content.querySelector(".movie-contact-actions button")?.click();
  });
  card.append(show,content);wrap.append(card);
}
function clearMovieContactSheets(){
  movieContactSheets?.destroy();movieContactSheets=null;movieContactCard=null;movieContactKey=null;
}
function listFolder(restoreFocus){
  folderStatus();
  const root=$("library-list"),active=document.activeElement;
  const focusedFolderKey=active&&root.contains(active)&&active.matches(".asset-row")?active.dataset.folderKey:null;
  const focus=captureFavoriteFocus(restoreFocus,root);
  const matches=filterFolderAssets(folder.entries,$("search").value,typeFilters.folder);
  syncFolderCategoryRail(matches);
  const visible=matches.filter(entry=>folderBrowserCategory==="all"||folderCategoryForEntry(entry)===folderBrowserCategory);
  if(folderBrowserSelectionKey&&!visible.some(entry=>entry.key===folderBrowserSelectionKey))folderBrowserSelectionKey=null;
  const count=Math.min(visible.length,folderLimit);
  const listed=visible.slice(0,count);
  if(movieContactSheets&&!listed.some(entry=>entry.key===movieContactKey))clearMovieContactSheets();
  root.replaceChildren();
  const groups=new Map();
  const identityRank=entry=>(entry.catalogMatch||entry.reference)?0:1;
  for(const entry of listed){
    const type=entry.movie?"Movies":entry.ext==="g1m"?"Models":entry.ext==="g1t"||entry.ext==="texinfo"?"Textures":"Other supported files";
    if(!groups.has(type))groups.set(type,[]);
    groups.get(type).push(entry);
  }
  for(const [type,entries] of groups){
    entries.sort((a,b)=>identityRank(a)-identityRank(b));
  }
  const idCounts=new Map();
  for(const entry of listed){ if(entry.fileId){ const k=entry.ext+":"+entry.fileId; idCounts.set(k,(idCounts.get(k)||0)+1); } }
  for(const [type,entries] of groups){
    const heading=node("h3",type,"folder-type-heading");
    heading.setAttribute("aria-label",type+", "+fmt(entries.length)+" results");
    root.append(heading);
    for(const entry of entries){
      const b=node("button",undefined,"asset-row");b.type="button";
      b.dataset.folderKey=entry.key;
      const category=folderCategoryForEntry(entry),ico=assetTile(category,CATEGORY_ICONS[category]);
      const text=node("span",undefined,"asset-text");
      const label=entry.catalogMatch??entry.reference,summary=movieSummary(entry.movie);
      const evidence=entry.catalogMatch?"SHA-256 match":entry.reference?"ID hint":null;
      const bytes=entry.size??entry.descriptor?.raw;
      const sizeText=Number.isFinite(bytes)?size(bytes):null;
      const idText=entry.fileId?("ID "+entry.fileId.toUpperCase()):null;
      const dupKey=entry.fileId?(entry.ext+":"+entry.fileId):null;
      const dupCount=dupKey?(idCounts.get(dupKey)||0):0;
      const dupText=dupCount>1?"Duplicate ID ("+dupCount+")":null;
      const secondary=summary??[evidence,entry.ext.toUpperCase(),idText,dupText].filter(Boolean).join(" · ");
      text.append(node("span",label?label.name:entry.name,"asset-name"),node("span",secondary,"asset-kind"));
      if(label)text.append(node("span",entry.name,"asset-filename"));
      b.title=[entry.path??entry.name, idText, dupText].filter(Boolean).join(" · ");
      b.setAttribute("aria-current",String(folderBrowserSelectionKey===entry.key));b.append(ico,text);
      b.append(node("span",sizeText??"—","asset-size"));
      b.addEventListener("click",()=>selectFolderBrowserEntry(entry));
      const wrap=rowWithFavorite(b,favoriteRecordForEntry(entry),(state)=>{if(libraryTab==="folder")listFolder(state);});
      if(entry.movie)addMovieFrameAction(entry,wrap);
      root.append(wrap);
    }
  }
  if(!visible.length)root.append(node("p",folder.name?(folder.indexing?"Indexing archives… assets already found will appear here.":"No matching assets."):"Choose a game folder to begin.","empty-list"));
  setLibraryCount(visible.length);
  updateFolderResultsMeta(visible.length);
  $("folder-more").hidden=count>=visible.length;
  $("folder-more").textContent="Show more ("+fmt(visible.length-count)+" remaining)";
  updateFolderSelectionInspector();
  setFolderLayout(folderBrowserLayout);
  restoreFavoriteFocus(focus,root);
  if(focusedFolderKey)requestAnimationFrame(()=>{
    if(document.activeElement!==document.body)return;
    const rows=[...root.querySelectorAll(".asset-row")];
    const target=rows.find(row=>row.dataset.folderKey===focusedFolderKey)||
      root.querySelector('.asset-row[aria-current="true"]')||rows[0]||
      document.querySelector(`[data-folder-category="${folderBrowserCategory}"]`);
    target?.focus({preventScroll:true});
  });
}
function folderCategoryForEntry(entry){
  if(entry.movie)return "movie";
  if(entry.ext==="g1m")return "model";
  if(entry.ext==="g1t"||entry.ext==="texinfo")return "texture";
  return "other";
}
const CATEGORY_ICONS={model:"cube",texture:"image",movie:"film",other:"list"};
function syncFolderCategoryRail(matches){
  const counts={all:matches.length,model:0,texture:0,movie:0,other:0};
  for(const entry of matches)counts[folderCategoryForEntry(entry)]++;
  for(const category of Object.keys(counts)){
    const button=document.querySelector(`[data-folder-category="${category}"]`);
    if(button){button.setAttribute("aria-pressed",String(folderBrowserCategory===category));$("folder-category-"+category+"-count").textContent=fmt(counts[category]);}
  }
}
function selectFolderBrowserEntry(entry){
  folderBrowserSelectionKey=entry?.key??null;
  updateFolderSelectionInspector();
  listFolder();
  requestAnimationFrame(()=>{
    if(document.activeElement===document.body)
      document.querySelector('#library-list .asset-row[aria-current="true"]')?.focus({preventScroll:true});
  });
}
function updateFolderSelectionInspector(){
  const entry=folder.entries.find(item=>item.key===folderBrowserSelectionKey);
  const button=$("folder-selection-open");
  const tileKind=entry?folderCategoryForEntry(entry):"none";
  syncSelectionTile("folder-selection-tile",tileKind,CATEGORY_ICONS[tileKind]??"folder");
  if(!entry){
    $("folder-selection-title").textContent="Choose an asset";
    $("folder-selection-summary").textContent="Select a result to see its local file details here.";
    $("folder-selection-type").textContent="—";$("folder-selection-size").textContent="—";
    $("folder-selection-path").textContent="—";$("folder-selection-evidence-row").hidden=true;button.disabled=true;return;
  }
  const label=entry.catalogMatch??entry.reference;
  const type=folderCategoryForEntry(entry)==="movie"?"Movie":entry.ext.toUpperCase();
  const bytes=entry.size??entry.descriptor?.raw;
  $("folder-selection-title").textContent=label?.name??entry.name;
  $("folder-selection-summary").textContent=label?entry.name:"Indexed local file";
  $("folder-selection-type").textContent=type;
  $("folder-selection-size").textContent=Number.isFinite(bytes)?size(bytes):"Size unavailable";
  $("folder-selection-path").textContent=entry.path??entry.name;
  const evidence=entry.catalogMatch?"Exact SHA-256 catalog match":entry.reference?"File ID hint":"No catalog match";
  $("folder-selection-evidence").textContent=evidence;
  $("folder-selection-evidence-row").hidden=!label;button.disabled=false;
  button.onclick=()=>openFolderEntry(entry);
}
function savedFolderEntry(rec){
  if(!favoritesRecent.validateFolderIdentity(rec,folder.name,folder.entries))return null;
  return folder.entries.find(entry=>entry.path===rec.path &&
    favoritesRecent.validateFolderIdentity(rec,folder.name,[entry]))??null;
}
function reopenSavedAsset(rec){
  if(rec.kind==="folder"){
    const entry=savedFolderEntry(rec);
    if(entry)void openFolderEntry(entry);
  }else if(rec.kind==="demo"){
    const item=library.find(x=>x.demo&&"demo:"+x.id===rec.identity);
    if(item){
      current=item.id;textureIndex=0;surface="";revealCurrent();
      setLibraryTab("files");scheduleSessionSave(0);focusPreview();
      void favoritesRecentStore.recordRecent({identity:rec.identity,kind:"demo",name:item.name,folderName:null,openedAt:Date.now()});
    }
  }
}
function listFavorites(restoreFocus){
  const request=savedListRead.begin();
  const root=$("library-list");
  if(!restoreFocus){root.replaceChildren();setLibraryCount(0);}
  const query=$("search").value;
  // Resolve stored favorites against the current folder/catalog/demo state.
  favoriteIdentityRead.loadFavorites().then(records=>{
    if(!savedListRead.isCurrent(request)||libraryTab!=="favorites")return;
    const matches=filterSavedRecords(records,query);
    const focus=captureFavoriteFocus(restoreFocus,root);
    root.replaceChildren();
    let count=0;
    for(const rec of matches){
      let available=true;
      if(rec.kind==="folder"){ available=favoritesRecent.validateFolderIdentity(rec, folder.name, folder.entries); }
      if(!available){
        const b=document.createElement("button");b.type="button";b.className="asset-row";b.disabled=true;
        const ico=document.createElement("span");ico.className="asset-icon";ico.dataset.kind="saved";ico.textContent="★";
        const text=document.createElement("span");text.className="asset-text";
        const name=document.createElement("span");name.className="asset-name";name.textContent=rec.name;
        const kind=document.createElement("span");kind.className="asset-kind";kind.textContent="Unavailable";
        text.append(name,kind);b.append(ico,text);
        root.append(rowWithFavorite(b,rec,(state)=>{if(libraryTab==="favorites")listFavorites(state);}));
        count++;
        continue;
      }
      const b=document.createElement("button");b.type="button";b.className="asset-row";
      const ico=document.createElement("span");ico.className="asset-icon";ico.dataset.kind="saved";ico.textContent="★";
      const text=document.createElement("span");text.className="asset-text";
      const name=document.createElement("span");name.className="asset-name";name.textContent=rec.name;
      text.append(name);b.append(ico,text);
      b.addEventListener("click",()=>reopenSavedAsset(rec));
      root.append(rowWithFavorite(b,rec,(state)=>{if(libraryTab==="favorites")listFavorites(state);}));count++;
    }
    if(!matches.length) root.append(Object.assign(document.createElement("p"),{className:"empty-list",textContent:query.trim()&&records.length?"No matching favorites.":"No favorites yet."}));
    setLibraryCount(count);
    restoreFavoriteFocus(focus,root);
  }).catch(()=>{
    if(!savedListRead.isCurrent(request)||libraryTab!=="favorites")return;
    if(restoreFocus&&!root.contains(restoreFocus.button))return;
    if(!restoreFocus&&root.childElementCount)return;
    const focused=restoreFocus&&document.activeElement===restoreFocus.button;
    root.replaceChildren();
    root.append(node("p","Could not load favorites.","empty-list"));setLibraryCount(0);
    if(focused)$("search").focus();
  });
}
function listRecent(){
  const request=savedListRead.begin();
  const root=$("library-list");root.replaceChildren();setLibraryCount(0);
  const query=$("search").value;
  favoritesRecentStore.loadRecent().then(records=>{
    if(!savedListRead.isCurrent(request)||libraryTab!=="recent")return;
    const available=records.filter(rec=>rec.kind!=="folder"||favoritesRecent.validateFolderIdentity(rec,folder.name,folder.entries));
    const matches=filterSavedRecords(available,query);
    root.replaceChildren();
    let count=0;
    for(const rec of matches){
      const b=document.createElement("button");b.type="button";b.className="asset-row";
      const ico=document.createElement("span");ico.className="asset-icon";ico.dataset.kind="other";ico.append(icon(rec.ext==="g1m"||rec.kind==="model"||rec.kind==="demo"?"cube":rec.kind==="movie"||rec.ext==="bin"?"film":"image"));
      const text=document.createElement("span");text.className="asset-text";
      const name=document.createElement("span");name.className="asset-name";name.textContent=rec.name;
      text.append(name);
      b.append(ico,text);
      b.addEventListener("click",()=>reopenSavedAsset(rec));
      root.append(b);count++;
    }
    if(!matches.length) root.append(Object.assign(document.createElement("p"),{className:"empty-list",textContent:query.trim()&&available.length?"No matching recent items.":"No recent items."}));
    setLibraryCount(count);
  }).catch(()=>{ if(!savedListRead.isCurrent(request)||libraryTab!=="recent"||root.childElementCount)return; root.replaceChildren(); root.append(Object.assign(document.createElement("p"),{className:"empty-list",textContent:"Could not load recent items."})); setLibraryCount(0); });
}
function stopFolderWorker(){
  if(folderWorker){folderWorker.terminate();folderWorker=null;}
}
function resetFolder(){
  nativeIoriActive=null;viewport?.clearNativeMounts();const nativePanel=$("iori-native-panel");if(nativePanel)nativePanel.hidden=true;
  clearMovieContactSheets();
  cancelCatalogOpen();
  meshGroupViews.get(previewModelItem)?.invalidateFolder?.();
  studioObjects=null;studioObjectsGeneration=null;studioLinks?.reset();
  folderGeneration++;speculationContexts.bumpFolder();looseProgress=null;stopFolderWorker();
  folderPaths=new WeakMap();currentHandle=null;sessionAsset=null;
  // Decoded textures and the BC7 decoder belong to the previous folder. The
  // cache is memory-only and is never persisted.
  textureCache.clear();disposeBC7Context();cancelThumbnails();
  // Loaded and pending motion identities belong to the previous folder.
  clearMotions();
  folder={name:"",archives:[],entries:[],databases:[],movieHeaderFailures:[],hiddenBins:[],indexing:false,connected:false,finished:false,complete:false,reconnecting:false,reuse:null,archiveFingerprints:null,workerArchives:null,workerIndexMap:null,indexDone:0,indexTotal:0,status:"Choose your game’s installation folder to index supported files and archives."};
  folderLimit=100;folderOpening=false;
  autoLinkToken++;autoLinkIndex=null;autoLinkGeneration=null;autoLinkKtidCache.clear();modelStateResolutions.clear();
  linkedTextures=[];linkedBytes=0;g1tReads.clear();
  motionDiscoveryGeneration++;motionDiscoveryLoading=false;motionDiscoveryResults=[];
  renderMotionDiscovery();motionDiscoveryStatus("");
}
function queueStorage(operation){
  const next=storageQueue.then(operation);
  storageQueue=next.catch(()=>{});
  return next;
}
function announceFolderChange(revision){
  try { folderChannel?.postMessage({revision}); } catch {}
}
function invalidateSavedFolder(revision,conflict=false){
  // Ignore messages until this tab has loaded a known revision; boot reads the
  // latest record from storage and a null-version invalidation would only race it.
  if(!Number.isSafeInteger(revision)||revision<0||storageVersion==null||(!conflict&&revision<=storageVersion))return;
  const authority=++storageAuthority;++persistenceRevision;
  storageReady=false;savedRecord=null;savedPermission=null;
  storageMessage="The saved folder changed in another tab. Checking browser storage.";
  if(!folder.connected)resetFolder();
  folderStatus();
  // Refresh the preference as well as the revision. An ordinary save in a
  // different tab must not silently turn remembering off in this tab.
  void queueStorage(async()=>{
    const state=await folderStore.state();
    if(authority!==storageAuthority)return;
    if(storageRecovery){
      storageVersion=state.revision;savedRecord=state.record;forgetFailed=true;
      storageMessage="Could not migrate saved folder settings. Select Forget to remove saved data, or reload to retry.";
      folderStatus();return;
    }
    storageVersion=state.revision;storageReady=true;rememberEnabled=state.remember;savedRecord=state.record;
    if(!folder.connected&&savedRecord)restoreCachedFolder(savedRecord);
    if(!rememberEnabled)forgetFailed=false;
    storageMessage=forgetConflict?(savedRecord?"The saved folder changed in another tab. The saved folder is "+savedRecord.snapshot.name+". Review it before selecting Forget again.":
      rememberEnabled?"The folder setting changed in another tab. Review it before selecting Forget again.":"Folder remembering was disabled in another tab."):
      forgetFailed?"Could not remove saved browser data. Retry Forget or clear this site's storage in browser settings.":
      conflict&&rememberEnabled&&folder.connected?"This folder was not saved because the saved folder changed in another tab. Choose it again to replace the saved folder.":
      rememberEnabled?"The saved folder changed in another tab."+
      (savedRecord?" The saved folder is "+savedRecord.snapshot.name+".":""):
      "Folder remembering was disabled in another tab.";
    forgetConflict=false;
    if(libraryTab==="folder")listFolder();else folderStatus();
  }).catch(()=>{
    if(authority!==storageAuthority)return;
    rememberEnabled=false;storageReady=false;
    storageMessage="Could not refresh browser storage. Reload to retry folder persistence.";
    folderStatus();
  });
}
if(folderChannel)folderChannel.onmessage=event=>invalidateSavedFolder(event.data?.revision);
function pendingFolderMessage(name,reason="Indexing is in progress."){
  if(!rememberEnabled)return;
  storageMessage=name+" has not been saved. "+reason+
    (savedRecord?" The saved folder remains "+savedRecord.snapshot.name+".":"");
}
async function saveCurrentFolder(){
  if(!folder.connected||!folder.finished||!folder.entries.length)return;
  const revision=++persistenceRevision,authority=storageAuthority,selection=folder,handle=currentHandle;
  try{
    await queueStorage(async()=>{
      if(authority!==storageAuthority||selection!==folder||!rememberEnabled||!storageReady)return;
      const expected=selection.storageRevision??await initialFolderState;
      if(expected===null||storageVersion===null)throw new Error("Browser storage is unavailable.");
      if(expected!==storageVersion){
        storageMessage="This folder was not saved because the saved folder changed in another tab. Choose it again to replace the saved folder.";
        return;
      }
      // An unchanged reconnect needs no write, but a suspended tab may have
      // missed a Forget notification. Check the stored revision before claiming
      // the index is still remembered.
      if(!selection.databaseMigration&&handle&&handle===savedRecord?.handle&&
          matchesFolderSnapshot(savedRecord.snapshot,selection.name,selection.entries,selection.complete,selection.archiveFingerprints,selection.databases)){
        const actual=await folderStore.revision();
        if(authority!==storageAuthority)return;
        if(actual!==storageVersion){invalidateSavedFolder(actual,true);return;}
        if(revision!==persistenceRevision)return;
        storageMessage=selection.name+" and its index are remembered on this device.";
        if(!selection.complete)storageMessage+=" The saved index is partial.";
        return;
      }
      // Database entries are saved beside the assets so a reuse keeps the
      // ktid/kidsobjdb payloads automatic linking needs.
      const snapshot=folderSnapshot(selection.name,selection.entries,selection.complete,selection.archiveFingerprints??null,selection.databases);
      const result=await folderStore.save(snapshot,handle,expected);
      if(!result.saved){
        if(authority===storageAuthority)invalidateSavedFolder(result.revision,true);
        return;
      }
      lastLocalSave={from:expected,to:result.revision};
      storageVersion=Math.max(storageVersion??0,result.revision);
      selection.storageRevision=result.revision;
      announceFolderChange(result.revision);
      if(authority!==storageAuthority)return;
      savedRecord={snapshot,handle:result.handleSaved?handle:null};
      savedPermission=result.handleSaved?"granted":null;
      // A newer selection in this tab can follow our own completed write.
      // Changes from other tabs still require a fresh user selection.
      if(selection!==folder&&folder.storageRevision===expected)folder.storageRevision=result.revision;
      if(revision!==persistenceRevision){
        if(rememberEnabled&&folder.connected)pendingFolderMessage(folder.name,folder.indexing?"Indexing is in progress.":"The current index is not yet saved.");
        return;
      }
      storageMessage=result.handleSaved?snapshot.name+" and its index are remembered on this device. Access may need confirmation after reload.":
        snapshot.name+" index remembered on this device. "+reselectMessage();
      if(!snapshot.complete)storageMessage+=" The saved index is partial.";
    });
  }catch(error){
    if(revision!==persistenceRevision||authority!==storageAuthority)return;
    storageMessage="Could not save the index in browser storage. The current session still works."+
      (savedRecord?" The saved folder remains "+savedRecord.snapshot.name+".":"");
  }
  folderStatus();
}
function restoreCachedFolder(record){
  if(!record)return;
  resetFolder();
  folder.name=record.snapshot.name;
  folder.complete=record.snapshot.complete;
  folder.archiveFingerprints=record.snapshot.archives??null;
  for(const entry of record.snapshot.entries)addFolderEntry({...entry});
  // Database payloads keep texture linking available after the index restore.
  for(const entry of record.snapshot.databases??[])addFolderDatabase({...entry});
  folder.status="Showing "+fmt(folder.entries.length)+" saved index entries"+(folder.complete?"":" (partial index)")+
    ". "+(record.handle?"Reconnect the folder to open assets.":"Re-select the folder to open assets.");
  if(libraryTab==="folder")listFolder();else folderStatus();
}
// ---- Session restore ----
// The saved record holds view settings, never file contents. Restore runs once
// per connected folder, after its index is complete.
function sessionStatus(message){sessionNotice=message||"";$("session-status").textContent=sessionNotice;}
function sessionPreferenceSave(){
  try{localStorage.setItem(SESSION_PREFERENCE_KEY,sessionRestoreEnabled?"on":"off");}catch{}
}
function currentFolderEntry(){
  const item=selected();
  if(!item||item.demo||!item.folderKey)return null;
  return folder.entries.find(entry=>entry.key===item.folderKey)??null;
}
const folderEntryPath=item=>item?.folderKey?
  folder.entries.find(entry=>entry.key===item.folderKey)?.path??null:null;
// Prefer the folder path, then the file ID, then the name. A saved identity
// from a session file has no path and falls back to the latter two.
// A saved surface identity belongs to the folder the session was saved for.
const surfacePathInFolder=saved=>!saved?.path||saved.path===folder.name||saved.path.startsWith(folder.name+"/");
function findSurfaceItem(saved){
  if(!saved)return null;
  const items=allTextureItems();
  if(saved.path){
    // Never fall back to another folder's same-named texture.
    if(!surfacePathInFolder(saved))return null;
    const found=items.find(item=>item.name===saved.name&&folderEntryPath(item)===saved.path);
    if(found)return found;
    const byId=saved.fileId?items.find(item=>item.name===saved.name&&item.fileId===saved.fileId&&folderEntryPath(item)===saved.path):null;
    return byId??null;
  }
  if(saved.fileId){
    const found=items.find(item=>item.name===saved.name&&item.fileId===saved.fileId);
    if(found)return found;
  }
  return items.find(item=>item.name===saved.name)??null;
}
// Find the saved surface in the folder index when it is not in the session.
function folderSurfaceEntry(saved){
  if(!saved)return null;
  const candidates=folder.entries.filter(entry=>entry.ext==="g1t");
  if(saved.path){
    if(!surfacePathInFolder(saved))return null;
    return candidates.find(entry=>entry.path===saved.path&&entry.name===saved.name)??null;
  }
  if(saved.fileId){const found=candidates.find(entry=>entry.fileId===saved.fileId&&entry.name===saved.name);if(found)return found;}
  return candidates.find(entry=>entry.name===saved.name)??null;
}
// Resolve the saved surface after reconnect: the session first, then the folder
// index. A separately loaded texture is read on demand from its archive, kept
// outside the session file budget like automatic linking, and never replaces
// the current asset selection. Returns null when it is genuinely unavailable.
async function restoreSurface(saved,guard=null){
  if(!saved)return null;
  // The record is scoped to its folder; a changed folder drops the surface.
  if(initialSession&&initialSession.folderName!==folder.name)return null;
  const direct=findSurfaceItem(saved);
  if(direct)return direct;
  const entry=folderSurfaceEntry(saved);
  if(!entry)return null;
  // Automatic linking may already hold this texture under the same name and
  // file ID. Reuse that copy: pushing a second one shifts every stage index
  // that follows it, because stages resolve positionally.
  const linkedCopy=()=>entry.fileId?
    linkedTextures.find(x=>x.name===entry.name&&x.fileId===entry.fileId)??null:null;
  const known=linkedCopy();
  if(known)return known;
  if(linkedTextures.length>=AUTOLINK_LIMITS.maxG1T)return null;
  // Capture the folder identity before the asynchronous read. A folder switch
  // or reset while it is pending must neither store nor apply this texture.
  const generation=folderGeneration,authority=sessionAuthority;
  try{
    // Shares the automatic link's read when it already loaded this file.
    const read=await sharedG1TRead(entry);
    if(generation!==folderGeneration||authority!==sessionAuthority||(guard&&!guard()))return null;
    // A link that finished during the read already owns this texture.
    const raced=linkedCopy();
    if(raced)return raced;
    if(linkedBytes+read.size>LINKED_TEXTURE_BUDGET)return null;
    if(guard&&!guard())return null;
    const item={id:"linked-"+(nextId++),name:entry.name,size:read.size,cost:read.size,
      kind:"texture",data:read.data,sha256:null,fileId:entry.fileId??null,folderKey:entry.key,
      sourceKey:folderEntryIdentity(entry),linked:true};
    linkedTextures.push(item);linkedBytes+=read.size;
    return item;
  }catch{return null;}
}
// The last folder asset survives camera-only saves after a demo or session
// file preview, so its identity is not lost.
let sessionAsset=null;
function noteSessionAsset(entry){
  sessionAsset=entry?{path:entry.path,name:entry.name,ext:entry.ext,fileId:entry.fileId??null,
    ...(entry.descriptor?{offset:entry.descriptor.offset}:{})}:null;
}
function sessionRecord(){
  const entry=currentFolderEntry();
  if(entry)noteSessionAsset(entry);
  const item=selected();
  const asset=sessionAsset;
  const camera=viewport?{yaw:viewport.yaw,pitch:viewport.pitch,distance:viewport.distance,pan:[...viewport.pan]}:null;
  const clip=currentMotion();
  const blendTarget=motionBlendSelection>=0&&motionBlendSelection!==motionSelection?motions[motionBlendSelection]:null;
  const blend=blendTarget?{clip:blendTarget.name,source:blendTarget.source??"file",path:blendTarget.folderPath??null}:
    pendingBlend?{clip:pendingBlend.clip,source:pendingBlend.source,path:pendingBlend.path}:null;
  // A blend target that could not be reloaded keeps its stored weight.
  const blendWeight=blendTarget?motionBlendWeight:pendingBlend?.weight??motionBlendWeight;
  const motion=clip?{clip:clip.name,source:clip.source??"file",path:clip.folderPath??null,blend,
    blendWeight,frame:motionFrame,loop:$("motion-loop").checked,camera:cameraMotionEnabled}:
    pendingMotion?{...pendingMotion,blend,blendWeight,loop:$("motion-loop").checked,camera:cameraMotionEnabled}:null;
  // The applied surface is stored by stable identity (folder path, file ID,
  // name, entry index), never by the transient library item ID.
  const surfaceItem=surface?textureItem(surface):null;
  const surfaceEntry=surfaceItem?.folderKey?folder.entries.find(entry=>entry.key===surfaceItem.folderKey):null;
  // Panel size and workspace mode are reserved for a later phase.
  return {version:1,folderName:folder.name,asset,camera,motion,
    texture:item&&(item.kind==="texture"||surfaceItem)?{index:textureIndex,slice:textureSlice,
      ...(surfaceItem&&surfaceMode?{mode:surfaceMode}:{}),
      surface:surfaceItem?{path:surfaceEntry?.path??null,name:surfaceItem.name,
        fileId:surfaceItem.fileId??null,index:surfaceIndex,slice:textureSlice}:null}:null,
    panel:null,workspace:null,restoreEnabled:sessionRestoreEnabled,savedAt:Date.now()};
}
async function saveSession(){
  // A session without a saved folder could never be restored: remembering is
  // off or the folder was forgotten.
  if(!sessionRestoreEnabled||!storageReady||!folder.connected||!rememberEnabled)return;
  const record=sessionRecord();
  // Tie the write to the folder revision this session was captured under.
  const expected=folder.storageRevision??storageVersion??null;
  const authority=sessionAuthority,revision=++sessionRevision;
  await queueStorage(async()=>{
    // A newer save, Forget or Reset supersedes this queued one.
    if(authority!==sessionAuthority||revision!==sessionRevision)return;
    try{
      let result=await folderStore.saveSession(record,expected);
      // This tab's own folder save may have advanced the revision while the
      // session waited in the queue. Rebase onto that save only, never onto
      // another tab's change.
      if(result?.saved===false&&result.reason==="stale"&&
          lastLocalSave?.from===expected&&lastLocalSave.to===result.revision){
        result=await folderStore.saveSession(record,lastLocalSave.to);
      }
      if(result?.saved===false)sessionStatus(result.reason==="newer"?
        "Another tab saved a newer session. This tab's changes were not saved.":
        "The saved folder changed in another tab. This tab's session was not saved.");
    }catch{}
  });
}
function scheduleSessionSave(delay=400){
  if(!sessionRestoreEnabled)return;
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer=setTimeout(()=>{sessionSaveTimer=null;void saveSession();},delay);
}
function flushSessionSave(){
  if(sessionSaveTimer===null)return;
  clearTimeout(sessionSaveTimer);sessionSaveTimer=null;
  void saveSession();
}
// Start the write on explicit texture choices before an immediate navigation.
function saveTextureChoice(){
  scheduleSessionSave(0);
  flushSessionSave();
}
const clampNumber=(value,min,max)=>Math.max(min,Math.min(max,value));
async function restoreSession(){
  const saved=initialSession;
  if(!saved||!sessionRestoreEnabled||saved.folderName!==folder.name||sessionRestoreFor===folder.name)return;
  sessionRestoreFor=folder.name;
  if(!saved.asset)return;
  // Reset or Forget invalidates this restore even while it awaits a file read.
  const authority=sessionAuthority,live=()=>authority===sessionAuthority;
  try{
    const generation=folderGeneration;
    const entry=resolveSavedFolderAsset(folder.entries,saved.asset);
    if(!entry){
      // The asset moved or was removed: drop the record and say so once.
      initialSession=null;
      try{await folderStore.clearSession();}catch{}
      // The folder may have changed during the clear; the message belongs to
      // the folder this restore was for.
      if(!live()||generation!==folderGeneration)return;
      sessionStatus("The saved session asset is no longer in this folder. The session was cleared.");
      return;
    }
    // A linked visit that is browsing with no asset in its link stays there: the
    // restored asset waits in Preview instead of pulling the user out.
    const view=takeDeepLinkBrowseView();
    await openFolderEntry(entry,{save:false,view});
    if(!live()||generation!==folderGeneration)return;
    if(!library.some(x=>x.folderKey===entry.key))return;
    // Opening the model started its automatic texture linking. Wait for that
    // run so the saved surface is restored after the chain is complete and is
    // not overwritten by the automatic assignment. A newer linking run or a
    // different selection abandons this restore instead.
    const linkToken=autoLinkToken,openedId=current;
    await autoLinkRun?.catch(()=>{});
    if(linkToken!==autoLinkToken||current!==openedId||!live()||generation!==folderGeneration)return;
    noteSessionAsset(entry);
    if(saved.camera&&viewport){
      viewport.yaw=saved.camera.yaw;
      viewport.pitch=clampNumber(saved.camera.pitch,-1.5,1.5);
      viewport.distance=clampNumber(saved.camera.distance,.35,35);
      viewport.pan=[...saved.camera.pan];
      viewport.request();
    }
    let missingSurface=false;
    if(saved.texture){
      const item=selected();
      if(item?.kind==="texture"&&item.data.textures.length){
        const textures=item.data.textures;
        textureIndex=Math.min(saved.texture.index,textures.length-1);
        if(!textures[textureIndex]?.supported)textureIndex=textures.findIndex(x=>x.supported);
        if(textureIndex>=0){
          $("texture-entry").value=String(textureIndex);
          textureSlice=Math.max(0,saved.texture.slice);
          try{drawTexture(item,textureIndex,textureSliceOptions(textures[textureIndex]).value);}catch{}
        }
      }
      // Resolve the surface after reconnect by stable identity, keeping the
      // saved texture entry index. A texture loaded separately is reopened from
      // the folder index when possible.
      // Automatic assignment has already rebuilt the per-material GPU maps.
      // Applying its preview surface as a manual selection would clear those
      // maps and paint every mesh with the last texture. Older records have no
      // mode; the automatic preview is the last assigned target, so recognize
      // that identity when possible. Explicit manual selections still win.
      const savedSurface=saved.texture.surface,automatic=textureItem(surface);
      const legacyAuto=!saved.texture.mode&&surfaceMode==="auto"&&automatic&&savedSurface&&
        automatic.name===savedSurface.name&&automatic.fileId===savedSurface.fileId&&
        surfaceIndex===savedSurface.index&&(!savedSurface.path||folderEntryPath(automatic)===savedSurface.path);
      const surfaceItem=saved.texture.mode==="auto"||legacyAuto?null:await restoreSurface(savedSurface,()=>live()&&generation===folderGeneration&&current===openedId&&linkToken===autoLinkToken);
      if(!live()||generation!==folderGeneration||current!==openedId||linkToken!==autoLinkToken)return;
      if(saved.texture.mode!=="auto"&&!legacyAuto&&surfaceItem){
        const textures=surfaceItem.data.textures;
        let index=Number.isSafeInteger(saved.texture.surface.index)?saved.texture.surface.index:0;
        if(!textures[index]?.supported)index=textures.findIndex(x=>x.supported);
        if(index>=0)setSurface(surfaceItem.id,index);
      }else if(saved.texture.mode!=="auto"&&!legacyAuto&&savedSurface)missingSurface=true;
    }
    if(saved.motion){
      // Loading a saved clip awaits folder reads. A selection change during
      // one owns the motion UI, so nothing from this restore is applied after
      // it: the saved settings would otherwise land on the other model and be
      // re-saved under it.
      const motionOwner=current,motionGeneration=folderGeneration;
      const motionLive=()=>current===motionOwner&&linkToken===autoLinkToken&&
        live()&&motionGeneration===folderGeneration;
      // Reload every folder clip the record refers to: the primary clip and
      // the blend target. File-input clips cannot be reloaded: their contents
      // were never stored.
      for(const reference of [saved.motion,...(saved.motion.blend?[saved.motion.blend]:[])]){
        if(motions.some(m=>m.name===reference.clip))continue;
        if(reference.source!=="folder"||!reference.path)continue;
        const motionEntry=folder.entries.find(e=>e.path===reference.path&&e.name===reference.clip&&
          (e.ext==="g1a"||e.ext==="g2a"));
        if(motionEntry){
          await loadDiscoveredMotion(motionEntry);
          if(!motionLive())return;
        }
      }
      $("motion-loop").checked=saved.motion.loop;
      cameraMotionEnabled=saved.motion.camera;
      // Keep the identities when a clip could not be reloaded, so the re-save
      // at the end of this restore does not erase the motion settings.
      pendingMotion=saved.motion;
      pendingBlend=saved.motion.blend?{...saved.motion.blend,weight:saved.motion.blendWeight}:null;
      syncMotionControls();
      const index=motions.findIndex(m=>m.name===saved.motion.clip);
      const blendIndex=saved.motion.blend?motions.findIndex(m=>m.name===saved.motion.blend.clip):-1;
      if(index>=0){
        pendingMotion=null;
        motionSelection=index;
        $("motion-select").value=String(index);
        motionFrame=Math.min(saved.motion.frame,motions[index].motion.length);
        motionBlendSelection=blendIndex>=0&&blendIndex!==index?blendIndex:-1;
        motionBlendWeight=motionBlendSelection>=0?saved.motion.blendWeight:(pendingBlend?.weight??0);
        refreshBlendSelect();applyMotionFrame();syncMotionControls();
        $("motion-time").value=String(Math.floor(motionFrame));
      }
      const notes=[];
      if(index<0)notes.push("Load the motion file again to resume playback.");
      if(saved.motion.blend&&motionBlendSelection<0)notes.push("The blend target must be loaded again to resume blending.");
      if(notes.length)motionStatus(notes.join(" "));
      else pendingBlend=null;
    }
    if(!live())return;
    if(saved.texture?.mode==="auto"&&linkedStageIncomplete){
      sessionStatus("Automatic texture bindings could not be restored. Retry automatic linking.");
      return;
    }
    sessionStatus("Restored the last session"+(saved.asset?" for "+saved.asset.name:"")+"."+
      (missingSurface?" The saved surface texture could not be reopened; select it again.":""));
    void saveSession();
  }catch{}
}
async function resetSession(){
  cancelCatalogOpen();cancelPendingNavigation();
  ++sessionAuthority;++sessionRevision;
  if(sessionSaveTimer!==null){clearTimeout(sessionSaveTimer);sessionSaveTimer=null;}
  initialSession=null;sessionRestoreFor="";
  try{
    // Queued behind any write already in flight: a pre-Reset save must not land
    // after the delete and recreate the record.
    await queueStorage(()=>folderStore.clearSession());
    sessionStatus("Session reset. Nothing will be restored next time.");
  }catch{
    sessionStatus("Could not reset the saved session. Retry or clear this site's storage in browser settings.");
  }
}
// Session capture follows explicit viewer changes, not continuous rendering.
for(const id of ["motion-select","motion-loop","motion-blend-select","motion-camera","texture-entry","texture-slice","surface","surface-entry"])
  $(id).addEventListener("change",()=>scheduleSessionSave());
for(const id of ["motion-time","motion-blend"])$(id).addEventListener("input",()=>scheduleSessionSave());
for(const type of ["pointerup","wheel","keyup"])
  $("model-canvas").addEventListener(type,()=>scheduleSessionSave(),{passive:true});
window.addEventListener("pagehide",flushSessionSave);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")flushSessionSave();});
async function forgetFolder(){
  cancelCatalogOpen();cancelPendingNavigation();
  ++persistenceRevision;++sessionAuthority;++sessionRevision;
  if(sessionSaveTimer!==null){clearTimeout(sessionSaveTimer);sessionSaveTimer=null;}
  initialSession=null;sessionRestoreFor="";
  const authority=++storageAuthority,previousRecord=savedRecord,expected=storageVersion;
  rememberEnabled=false;savedRecord=null;savedPermission=null;forgetFailed=false;forgetConflict=false;preferencePending=true;
  storageMessage="Removing saved folder information from this browser.";
  if(!folder.connected)resetFolder();
  folderStatus();if(libraryTab==="folder")listFolder();
  try{
    const cleared=await queueStorage(async()=>{
      try{
        // A save already in flight in this tab may have committed while
        // Forget waited in the queue. Other tabs still require a fresh review.
        const clearRevision=lastLocalSave?.from===expected&&lastLocalSave.to===storageVersion?lastLocalSave.to:expected;
        const result=await folderStore.clear(clearRevision);
        if(!result.saved){
          forgetConflict=true;invalidateSavedFolder(result.revision,true);return false;
        }
        storageVersion=Math.max(storageVersion??0,result.revision);
        announceFolderChange(result.revision);return true;
      }catch(error){forgetFailed=true;throw error;}
    });
    if(!cleared||authority!==storageAuthority||rememberEnabled)return;
    storageReady=true;storageRecovery=false;forgetFailed=false;
    storageMessage="Saved folder information was removed from this browser.";
    sessionStatus("The saved session was removed with the folder.");
  }catch{
    if(authority===storageAuthority)savedRecord=previousRecord;
    forgetFailed=true;
    storageMessage="Could not remove saved browser data. Retry Forget or clear this site's storage in browser settings.";
  }finally{
    preferencePending=false;folderStatus();
  }
  folderStatus();if(libraryTab==="folder")listFolder();
}
async function enableRemembering(){
  const authority=++storageAuthority;
  ++persistenceRevision;preferencePending=true;folderStatus();
  let enabled=false;
  try{
    await queueStorage(async()=>{
      if(authority!==storageAuthority||!storageReady)return;
      const result=await folderStore.enable(storageVersion);
      if(!result.saved){invalidateSavedFolder(result.revision,true);return;}
      storageVersion=Math.max(storageVersion??0,result.revision);
      announceFolderChange(result.revision);
      if(authority!==storageAuthority)return;
      rememberEnabled=true;forgetFailed=false;forgetConflict=false;enabled=true;
      if(folder.connected)folder.storageRevision=result.revision;
      storageMessage=folder.connected&&!folder.finished?"The index will be saved when indexing finishes.":
        "The index will be saved after a folder is indexed.";
      if(savedRecord)storageMessage+=" The saved folder is "+savedRecord.snapshot.name+".";
    });
  }catch{
    if(authority===storageAuthority){
      rememberEnabled=false;
      storageMessage="Could not enable folder remembering in browser storage. Retry to enable it.";
    }
  }finally{
    preferencePending=false;folderStatus();
  }
  if(enabled)void saveCurrentFolder();
}
async function chooseFolder(files,{name,paths=[],handle=null,storageRevision=storageVersion}={}){
  if(!files.length){folder.status="No supported files were selected.";folderStatus();return;}
  ++persistenceRevision;
  const previousName=folder.name;
  // A re-selection of the same folder relinks the open model (see the reuse
  // branch); keep the selected surface identity to reapply it afterwards.
  const keptSurface=surface?textureItem(surface):null;
  const keptSurfaceIndex=surfaceIndex,keptSurfaceMode=surfaceMode;
  resetFolder();const generation=folderGeneration;
  // The .file header check and the .bin movie classification read every such
  // file on each selection. Count them so the pass is visible instead of
  // leaving a stale status behind; both totals are known up front.
  const looseReadTotal=files.filter(f=>/\.(file|bin)$/i.test(f.name)).length;
  let looseRead=0;
  if(looseReadTotal)looseProgress={done:0,total:looseReadTotal};
  const noteLooseRead=()=>{
    if(!looseReadTotal||generation!==folderGeneration)return;
    looseRead++;
    if(looseProgress)looseProgress.done=looseRead;
    // Only the loose phase owns the status; archive indexing or a reuse
    // message may already have taken it over while a read finishes.
    if(!(folder.status||"").startsWith("Reading loose files"))return;
    folder.status="Reading loose files… "+fmt(looseRead)+" / "+fmt(looseReadTotal);
    $("folder-status").textContent=folder.status;
  };
  if(looseReadTotal){folder.status="Reading loose files… 0 / "+fmt(looseReadTotal);folderStatus();}
  folder.storageRevision=storageRevision;
  currentHandle=handle;
  for(let i=0;i<files.length;i++)if(paths[i])folderPaths.set(files[i],paths[i]);
  folder.name=name||localPath(files[0]).split("/")[0]||"Selected folder";
  if(previousName&&folder.name!==previousName){
    folderQuery="";
    libraryViewSearch.set("folder","");
    typeFilters.folder="all";
    folderBrowserCategory="all";
    folderBrowserSelectionKey=null;
    if(libraryTab==="folder"){
      $("search").value="";
      $("type-filter").value="all";
    }
    try{localStorage.setItem("eigetsu-folder-query-v1","");}catch{}
  }
  folder.connected=true;
  pendingFolderMessage(folder.name);
  const relevant=[];
  for(const file of files){
    if(generation!==folderGeneration)return;
    if(/\.file$/i.test(file.name)){
      const kept=await isKTSRFile(file);
      noteLooseRead();
      if(!kept)continue;
    }
    if(generation!==folderGeneration)return;
    if(/\.(fdata|g1m|g1t|g1s|ktid|kidsobjdb|g1a|g2a|g1e|efpl|g1mx|g1p|g1cox|grp|133d2c3b|swg|g1em|rigbin|kidsrender|kidstask|5b2970fc|texinfo|mtl|g1co|kts|ktsr|srsa|sgcbin|file|kscl|bin|2a7f3f74|g1n|1a6300fd|sclshape|6dbd6ea6)$/i.test(file.name))relevant.push(file);
  }
  if(generation!==folderGeneration)return;
  folder.archives=relevant.filter(f=>/\.fdata$/i.test(f.name));
  folder.archiveFingerprints=folder.archives.map(f=>({path:localPath(f),size:f.size,lastModified:f.lastModified}));
  const allLoose=relevant.filter(f=>/\.(g1[mtas]|g2a|ktid|kidsobjdb|g1e|efpl|g1mx|g1p|g1cox|grp|133d2c3b|swg|g1em|rigbin|kidsrender|kidstask|5b2970fc|texinfo|mtl|g1co|kts|ktsr|srsa|sgcbin|file|kscl|bin|2a7f3f74|g1n|1a6300fd|sclshape|6dbd6ea6)$/i.test(f.name));
  const loose=allLoose.slice(0,100000);
  // Match the saved index against this selection. Only unchanged archives and
  // loose files are reused; changed or new archives are sent to the worker.
  // .bin is a shared extension with an asynchronous movie classification, so
  // .bin files are excluded from reuse and classified on every selection.
  const reuseLoose=loose.filter(f=>!/\.bin$/i.test(f.name));
  const savedSnapshot=savedRecord?.snapshot??null;
  let plan=savedSnapshot?planFolderReuse(savedSnapshot,{name:folder.name,
    files:[...folder.archives,...reuseLoose],
    paths:[...folder.archives.map(localPath),...reuseLoose.map(localPath)]}):null;
  // A version 2 snapshot predates database persistence. Its ktid/kidsobjdb
  // entries cannot be reconstructed without reading every archive header, so
  // one full index rewrites the snapshot as version 3 (after that, reuse is
  // incremental again).
  const migrateDatabases=plan!==null&&savedSnapshot.version<3;
  if(migrateDatabases)plan=null;
  // The migration must rewrite the snapshot even though the entries match.
  folder.databaseMigration=migrateDatabases;
  const archiveIndexByPath=new Map(folder.archives.map((f,index)=>[localPath(f),index]));
  let looseCounter=0;
  const addLooseEntry=async f=>{
    const ext=f.name.toLowerCase().split(".").pop();
    // .bin is a shared extension: keep a loose one only when its header is a
    // movie (WebM or ASF/WMV). ARCH containers and other .bin data stay out.
    const classification=ext==="bin"?await classifyMovieFile(f):null;
    const movie=classification?.movie??null;
    if(ext==="bin")noteLooseRead();
    if(generation!==folderGeneration)return;
    const entry={key:"folder-"+generation+"-loose-"+(looseCounter++),file:f,fileId:looseId(f.name),name:f.name,ext,path:localPath(f),size:f.size,lastModified:f.lastModified};
    if(ext==="bin"&&!movie){
      // Keep non-movie .bin entries out of the visible asset list, but retain
      // them for verified exact-hash auto-linking (e.g. dialogue archives).
      if(classification?.unreadable)folder.movieHeaderFailures.push({...entry,movieHeaderUnreadable:true});
      else folder.hiddenBins.push(entry);
      return;
    }
    if(movie)entry.movie=movie;
    if(["g1m","g1t","g1s","g1e","efpl","g1mx","g1p","g1cox","grp","133d2c3b","swg","g1em","rigbin","kidsrender","kidstask","5b2970fc","texinfo","mtl","g1a","g2a","g1co","kts","ktsr","srsa","sgcbin","file","kscl","bin","2a7f3f74","g1n","1a6300fd","sclshape","6dbd6ea6"].includes(ext))addFolderEntry(entry);else addFolderDatabase(entry);
  };
  if(plan){
    folder.reuse={reusedArchives:plan.reusedArchives,changedArchives:plan.newArchives.length,dropped:plan.dropped};
    plan.reusedLoose.forEach(({entry,file,path},index)=>
      addFolderEntry({...entry,key:"folder-"+generation+"-reused-loose-"+index,file,path}));
    let reused=0;
    for(const entry of plan.reusedArchiveEntries){
      const fileIndex=archiveIndexByPath.get(entry.path);
      if(fileIndex===undefined)continue;
      addFolderEntry({...entry,key:"folder-"+generation+"-reused-archive-"+(reused++),fileIndex});
    }
    // Saved database payloads are routed to the database list, never to the
    // visible asset list, and point at the full archive list.
    let reusedDatabase=0;
    for(const entry of plan.reusedDatabaseEntries){
      const fileIndex=archiveIndexByPath.get(entry.path);
      if(fileIndex===undefined)continue;
      addFolderDatabase({...entry,key:"folder-"+generation+"-reused-db-"+(reusedDatabase++),fileIndex});
    }
    for(const {file} of plan.newLoose) await addLooseEntry(file);
    if(generation!==folderGeneration)return;
    folder.workerArchives=plan.newArchives.map(x=>x.file);
    folder.workerIndexMap=plan.newArchives.map(x=>x.index);
  }else{
    for(const file of loose) if(!/\.bin$/i.test(file.name)) await addLooseEntry(file);
    if(generation!==folderGeneration)return;
    folder.workerArchives=folder.archives;
    folder.workerIndexMap=folder.archives.map((_,index)=>index);
  }
  if(generation!==folderGeneration)return;
  // .bin movie classification reads loose headers only. It is independent of
  // archive indexing and of the session restore, so it runs beside them
  // instead of delaying both (measured: ~0.94 s per selection).
  const binPass=(async()=>{
    try{
      for(const file of loose) if(/\.bin$/i.test(file.name)){
        if(generation!==folderGeneration)return;
        await addLooseEntry(file);
      }
    }finally{
      looseProgress=null;
      updateWorkspaceStatus();
      if(generation===folderGeneration && libraryTab==="folder")listFolder();
    }
  })();
  if(libraryTab!=="folder")setLibraryTab("folder");else listFolder();
  const total=folder.archives.length;
  if(!total){
    await binPass;
    if(generation!==folderGeneration)return;
    folder.status=loose.length?"Found "+fmt(loose.length)+" loose asset, database and motion files. No FData archives were found."+(allLoose.length>loose.length?" Loose-file results reached the limit.":""):"No supported asset, database, motion or FData files found. Choose the game installation folder.";
    folder.finished=loose.length>0;folder.complete=allLoose.length===loose.length;
    if(!folder.finished)pendingFolderMessage(folder.name,"No supported files were found.");
    folderStatus();if(folder.finished)await saveCurrentFolder();retryAutoLink();
    if(folder.finished){scheduleObjectIndexWarm();void onFolderReady();}
    return;
  }
  if(plan&&!plan.newArchives.length){
    // Every archive was reused: no worker pass is needed.
    sortFolderDatabases();
    folder.finished=folder.entries.length>0;
    folder.complete=allLoose.length===loose.length;
    const removed=plan.removedArchives??0;
    folder.status="Reused "+fmt(plan.reusedArchives)+" archives; no archives changed"+
      (removed?" ("+fmt(removed)+" removed)":"")+". Found "+fmt(folder.entries.length)+" models and textures.";
    folderStatus();scheduleFolderList();
    // The saved asset is normally an archive entry that the reuse above has
    // already added. A saved loose movie waits for the .bin pass instead.
    const assetReady=!initialSession?.asset||!!resolveSavedFolderAsset(folder.entries,initialSession.asset);
    const restoreNow=()=>{if(folder.finished){scheduleObjectIndexWarm();void onFolderReady();}};
    if(folder.finished)await saveCurrentFolder();
    retryAutoLink();
    // The retry rebuilds the linked textures with new ids and its final
    // automatic assignment would replace the surface the user or the session
    // restore selected. Reapply a manual surface by its stable identity; an
    // automatic one is regenerated by the retry itself.
    if(keptSurface&&keptSurfaceMode==="manual"&&autoLinkRun){
      const token=autoLinkToken;
      autoLinkRun.then(()=>{
        if(token!==autoLinkToken)return;
        const match=textureItem(keptSurface.id)??linkedTextures.find(x=>x.name===keptSurface.name&&x.fileId===keptSurface.fileId);
        if(match)setSurface(match.id,keptSurfaceIndex);
      }).catch(()=>{});
    }
    // The restore runs while the remaining loose files are classified.
    if(assetReady)restoreNow();
    await binPass;
    if(generation!==folderGeneration)return;
    if(!assetReady)restoreNow();
    return;
  }
  if(typeof Worker!=="function"||total>30000){
    await binPass;
    if(generation!==folderGeneration)return;
    folder.status=total>30000?"This folder exceeds the 30,000-archive limit.":"This browser cannot run the local indexer. Try a current Chrome, Edge or Firefox.";
    pendingFolderMessage(folder.name,"Indexing could not start.");
    folderStatus();return;
  }
  folder.indexing=true;
  folder.indexTotal=(folder.workerArchives||folder.archives||[]).length||total;
  folder.indexDone=0;
  folder.status=migrateDatabases?"The saved index has no texture database entries; indexing once to update it…":
    plan?"Reused "+fmt(plan.reusedArchives)+" archives; indexing "+fmt(plan.newArchives.length)+" changed archives…":
    "Indexing "+fmt(total)+" local archives…";
  folderStatus();
  try{
    const worker=new Worker(new URL("./fdata-worker.js",import.meta.url),{type:"module"});folderWorker=worker;
    worker.onmessage=event=>{
      if(generation!==folderGeneration)return;
      const m=event.data;
      if(m.type==="batch"){
        // The worker indexes only the archives sent to it; map its index back
        // to the full archive list so saved descriptors stay addressable.
        const archiveIndex=folder.workerIndexMap?.[m.fileIndex]??m.fileIndex;
        const file=folder.archives[archiveIndex];if(!file)return;
        for(const descriptor of m.entries){
          const fileId=hexId(descriptor.id),name="0x"+fileId+"."+descriptor.ext;
          const entry={key:"folder-"+generation+"-archive-"+archiveIndex+"-"+descriptor.offset,fileIndex:archiveIndex,descriptor,
            fileId,name,ext:descriptor.ext,path:localPath(file)};
          if(descriptor.ext==="ktid"||descriptor.ext==="kidsobjdb")addFolderDatabase(entry);else addFolderEntry(entry);
        }
        scheduleFolderList();
      }else if(m.type==="progress"){
        folder.indexDone=m.done;
        folder.indexTotal=m.total;
        folder.status="Indexed "+fmt(m.done)+" of "+fmt(m.total)+(plan?" changed":"")+" archives · "+fmt(folder.entries.length)+" assets"+(m.errors?" · "+fmt(m.errors)+" unreadable archives":"")+".";
        const __statusEl=$("folder-status"); if(__statusEl)__statusEl.textContent=folder.status;
        if(m.done%25===0||m.done===m.total)folderStatus();
        else updateFolderProgress();
      }else if(m.type==="done"){
        folder.indexing=false;folder.indexDone=m.done;folder.indexTotal=m.total;stopFolderWorker();
        // Normalize the database order before anything reads or saves it.
        sortFolderDatabases();
        folder.status=plan?
          "Found "+fmt(folder.entries.length)+" models and textures. Reused "+fmt(folder.reuse.reusedArchives)+" archives; indexed "+fmt(m.done)+" changed archives.":
          "Found "+fmt(folder.entries.length)+" models and textures across "+fmt(m.done)+" archives.";
        folder.status+=
          (m.errors?" "+fmt(m.errors)+" archives could not be read. "+(m.failures[0]?.message||""):"")+
          (m.truncated||allLoose.length>loose.length?" Results reached the index limit. Select a smaller folder for the rest.":"");
        folder.finished=folder.entries.length>0;
        folder.complete=!m.errors&&!m.truncated&&allLoose.length===loose.length;
        folderStatus();scheduleFolderList();
        // The remaining loose files are still being classified beside the
        // worker; the follow-up work starts once both are done.
        void (async()=>{
          await binPass;
          if(generation!==folderGeneration)return;
          if(folder.finished)await saveCurrentFolder();
          retryAutoLink();
          if(folder.finished){scheduleObjectIndexWarm();void onFolderReady();}
        })();
      }else if(m.type==="error"){
        folder.indexing=false;folder.indexDone=0;folder.indexTotal=0;stopFolderWorker();folder.status="Indexing stopped: "+m.message;
        pendingFolderMessage(folder.name,"Indexing stopped.");folderStatus();scheduleFolderList();
      }
    };
    worker.onerror=()=>{
      if(generation!==folderGeneration)return;
      folder.indexing=false;folder.indexDone=0;folder.indexTotal=0;stopFolderWorker();folder.status="The archive indexer failed. Try a current browser or open individual files.";
      pendingFolderMessage(folder.name,"Indexing failed.");folderStatus();scheduleFolderList();
    };
    worker.postMessage({type:"index",files:folder.workerArchives});
  }catch(error){folder.indexing=false;stopFolderWorker();folder.status="Unable to start the indexer: "+error.message;
    pendingFolderMessage(folder.name,"Indexing could not start.");folderStatus();}
}
async function openFolderEntry(entry,{save=true,navigation=null,view="files"}={}){
  const request=navigationGeneration;
  const live=()=>request===navigationGeneration&&(!navigation||navigation.live());
  if(!live())return;
  if(!folder.connected){
    if(libraryTab!=="folder")setLibraryTab("folder");
    folder.status=savedRecord&&!savedRecord.handle?"Re-select the saved folder before opening an asset.":
      savedRecord?"Reconnect the saved folder before opening an asset.":"Choose the game folder before opening an asset.";
    folderStatus();
    ($("viewer-start-saved").hidden?$("viewer-start-choose"):$("viewer-start-reconnect")).focus();
    return;
  }
  if((folderOpening&&!navigation)||loading)return;
  const noteRecent=()=>void favoritesRecentStore.recordRecent({identity:"folder:"+folder.name+"|"+folderEntryIdentity(entry),kind:"folder",name:entry.name,folderName:folder.name,ext:entry.ext,path:entry.path,fileId:entry.fileId,descriptor:entry.descriptor,size:entry.size,lastModified:entry.lastModified,openedAt:Date.now()}).then(()=>{if(libraryTab==="folder"&&folder.connected)void refreshFolderRecent();}).catch(()=>{});
  const existing=library.find(x=>x.folderKey===entry.key);
  if(existing){
    if(existing.sha256){entry.sha256=existing.sha256;refreshFolderEntryLabels(entry);}
    current=existing.id;textureIndex=0;surface="";revealCurrent();setLibraryTab(navigation?.view??view);
    if((navigation?.view??view)==="files")focusPreview();
    else if(!navigation)show();
    // Re-selecting an opened asset is a selection change and must persist it.
    noteSessionAsset(entry);if(save)void saveSession();
    noteRecent();
    if(!navigation)pushDeepLink();
    return;
  }
  if(entry.movie){
    if(!entry.file){folder.status="Reconnect the saved folder before opening an asset.";folderStatus();return;}
    if(library.filter(x=>!x.demo).length>=MAX_FILES){folder.status="Session limit of 32 files reached. Clear the session to open another movie.";folderStatus();return;}
    // The video element streams from this file reference; the movie bytes are
    // not retained in the JS heap, so the item costs no session memory.
    const item={id:"file-"+nextId++,name:entry.name,size:entry.file.size,cost:0,kind:"movie",
      data:entry.movie,sha256:null,fileId:entry.fileId??null,folderKey:entry.key,file:entry.file};
    library.push(item);current=item.id;textureIndex=0;surface="";
    revealCurrent();
    if(!navigation&&libraryTab!==view)setLibraryTab(view);else if(libraryTab==="files"){list();show();}
    if(!navigation&&view!=="files")show();
    noteSessionAsset(entry);
    if(save)void saveSession();
    if((navigation?.view??view)==="files")focusPreview();noteRecent();if(!navigation)pushDeepLink();return;
  }
  const token=++folderOpenToken;
  if(!navigation)folderOpening=true;const generation=folderGeneration,authority=sessionAuthority;
  const prior=folder.status,openingStatus="Opening "+entry.name+" locally…";
  if(!navigation)folderOpenStatus={token,prior,openingStatus};
  folder.status=openingStatus;folderStatus();
  try{
    let file=entry.file;
    if(!file){
      const bytes=await readFolderEntryBytes(entry);
      file=new File([bytes],entry.name,{type:"application/octet-stream"});
    }
    if(generation!==folderGeneration||!live())return;
    await openFiles([file],entry.key,null,navigation,live,view);
    // A folder switch during the read/open must not note or save an asset from
    // the previous folder into the new one.
    if(generation!==folderGeneration||!live())return;
    const opened=library.find(x=>x.folderKey===entry.key);
    if(!opened){
      folder.status="Could not open "+entry.name+". Check the file format and session limits.";
    }else{
      if(opened.sha256){entry.sha256=opened.sha256;refreshFolderEntryLabels(entry);}
      if(folder.status===openingStatus)folder.status=prior;
      noteSessionAsset(entry);
      // Reset/Forget during the open also invalidates its save.
      if(save&&authority===sessionAuthority)void saveSession();
      noteRecent();
    }
  }catch(error){if(generation===folderGeneration&&live())folder.status="Could not open "+entry.name+": "+error.message;}
  finally{if(generation===folderGeneration&&token===folderOpenToken){
    if(!navigation){folderOpening=false;folderOpenStatus=null;}
    else if(!live()&&folder.status===openingStatus)folder.status=prior;
    folderStatus();if(!navigation&&live())pushDeepLink();
  }}
}
// Read one indexed folder entry. Loose files and FData entries share this path
// so automatic linking reads exactly what opening the asset would read.
async function readFolderEntryBytes(entry){
  if(entry.file)return new Uint8Array(await entry.file.arrayBuffer());
  return new Uint8Array(await readFDataEntry(folder.archives[entry.fileIndex],entry.descriptor));
}
function folderAssetMap(){
  return indexFolderAssets([...folder.entries,...folder.databases]);
}
function option(value,label,disabled=false){const o=node("option",label);o.value=String(value);o.disabled=disabled;return o;}
// Folder entries by key, rebuilt only when the folder or its entry count
// changes: a texture lookup never scans the whole index.
let folderEntryByKey=null,folderEntryByKeyGeneration=-1,folderEntryByKeyCount=-1;
function folderEntryForKey(key){
  const count=folder.entries.length+folder.databases.length;
  if(folderEntryByKeyGeneration!==folderGeneration||folderEntryByKeyCount!==count){
    folderEntryByKey=new Map();
    for(const entry of folder.entries)folderEntryByKey.set(entry.key,entry);
    for(const entry of folder.databases)if(!folderEntryByKey.has(entry.key))folderEntryByKey.set(entry.key,entry);
    folderEntryByKeyGeneration=folderGeneration;folderEntryByKeyCount=count;
  }
  return folderEntryByKey.get(key)??null;
}
function getTexture(item,index,slice=0){
  if(item.demo)return item.data.image;
  const entry=item.folderKey?folderEntryForKey(item.folderKey):null;
  const key=textureCacheKey({folderName:folder.name,entry,item,index,slice});
  const cached=textureCache.get(key);
  if(cached)return cached;
  let img=decodeTexture(item.data,index,slice);if(img.compressed)img=decodeBC7(img);
  textureCache.set(key,img);
  return img;
}
function ensureViewport(){
  if(!viewport){
    // Docks and Compare change the canvas shape, and the framing follows at the same zoom.
    viewport=new ModelViewport($("model-canvas"),null,{preserveFitOnResize:true});
    viewport.setPreviewLight(persistedPreviewLight);
    viewport.setPreviewGloss(persistedPreviewGloss);
    viewport.setPreviewPointLight(persistedPreviewPointLight);
    syncPreviewLightingUI();
    // Technical overlays follow the remembered preference (off by default).
    viewport.grid=overlayPreference("grid");
    viewport.wire=false;
    $("grid-button").setAttribute("aria-pressed",String(viewport.grid));
  }
  return viewport;
}
function syncPreviewLightingUI() {
  const light = normalizePreviewLight(viewport?.getPreviewLight?.() ?? persistedPreviewLight);
  const resolved = resolvePreviewLighting(light);
  const yaw = Math.round(light.yawDeg * 10) / 10;
  const intensityPct = Math.round(light.intensity * 100);
  const dir = $("light-direction-number");
  const intensity = $("light-intensity");
  if (dir) dir.value = String(yaw);
  if (intensity) intensity.value = String(intensityPct);
  const intensityValue = $("light-intensity-value");
  if (intensityValue) intensityValue.textContent = intensityPct + "%";
  document.querySelectorAll("[data-light-intensity]").forEach(button=>button.setAttribute("aria-pressed",String(Math.abs(Number(button.dataset.lightIntensity)-light.intensity)<0.005)));
  const dial=$("light-dial");
  if(dial){dial.style.setProperty("--dial-angle",yaw+"deg");dial.setAttribute("aria-valuenow",String(yaw));dial.setAttribute("aria-valuetext",yaw+" degrees");}
  document.querySelectorAll("#lighting-popover [data-lighting-preset],#lighting-popover [data-light-preset],#lighting-popover [data-preview-light-preset],#lighting-popover [data-studio-lighting],#lighting-popover [data-preset]").forEach(button=>{
    const value = button.dataset.lightingPreset || button.dataset.lightPreset || button.dataset.previewLightPreset || button.dataset.studioLighting || button.dataset.preset;
    button.setAttribute("aria-pressed", String(normalizePreviewLightPreset(value) === light.preset));
  });
  const gloss = normalizePreviewGloss(viewport?.getPreviewGloss?.() ?? persistedPreviewGloss);
  const glossInput = $("gloss-intensity"), glossValue = $("gloss-intensity-value"), matte = $("matte-preview");
  const glossPct = Math.round(gloss * 100);
  if (glossInput) glossInput.value = String(glossPct);
  if (glossValue) glossValue.textContent = glossPct + "%";
  if (matte) matte.setAttribute("aria-pressed", String(gloss === 0));
  const fill=$("light-fill"), rim=$("light-rim"), ambient=$("light-ambient");
  if (fill) fill.value = String(Math.round(resolved.fillIntensity*100));
  if (rim) rim.value = String(Math.round(resolved.rimIntensity*100));
  if (ambient) ambient.value = String(Math.round(resolved.ambientIntensity*100));
  const fillValue=$("light-fill-value"); if (fillValue) fillValue.textContent = Math.round(resolved.fillIntensity*100)+"%";
  const rimValue=$("light-rim-value"); if (rimValue) rimValue.textContent = Math.round(resolved.rimIntensity*100)+"%";
  const ambientValue=$("light-ambient-value"); if (ambientValue) ambientValue.textContent = Math.round(resolved.ambientIntensity*100)+"%";
  syncPreviewPointLightUI();
}
function syncPreviewPointLightUI() {
  const point = normalizePreviewPointLight(viewport?.getPreviewPointLight?.() ?? persistedPreviewPointLight);
  const enabled = $("point-light-enabled");
  const intensity = $("point-light-intensity");
  const intensityValue = $("point-light-intensity-value");
  const fields = $("point-light-fields");
  if (enabled) enabled.checked = point.enabled;
  if (intensity) {
    intensity.value = String(Math.round(point.intensity * 100));
    intensity.disabled = !point.enabled;
  }
  if (intensityValue) {
    intensityValue.textContent = Math.round(point.intensity * 100) + "%";
    intensityValue.classList.toggle("is-disabled", !point.enabled);
  }
  const color = $("point-light-color");
  const colorValue = $("point-light-color-value");
  const hex = "#" + point.color.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
  if (color) { color.value = hex; color.disabled = !point.enabled; }
  if (colorValue) { colorValue.textContent = hex; colorValue.classList.toggle("is-disabled", !point.enabled); }
  const range = $("point-light-range");
  const rangeValue = $("point-light-range-value");
  if (range) { range.value = String(Math.round(point.range * 10) / 10); range.disabled = !point.enabled; }
  if (rangeValue) { rangeValue.textContent = (Math.round(point.range * 10) / 10).toFixed(1); rangeValue.classList.toggle("is-disabled", !point.enabled); }
  const axes = [["x", 0], ["y", 1], ["z", 2]];
  for (const [axis, index] of axes) {
    const input = $("point-light-" + axis);
    const value = $("point-light-" + axis + "-value");
    if (input) {
      input.value = point.position[index].toFixed(1);
      input.disabled = !point.enabled;
    }
    if (value) {
      value.textContent = point.position[index].toFixed(1);
      value.classList.toggle("is-disabled", !point.enabled);
    }
  }
  if (fields) {
    fields.classList.toggle("is-disabled", !point.enabled);
    fields.setAttribute("aria-disabled", String(!point.enabled));
  }
}
function applyPreviewLighting(patch={}) {
  const vp = ensureViewport();
  const current = vp.getPreviewLight();
  const yawDeg = patch.yawDeg?? (patch.yawDeg===undefined ? Number($("light-direction-number")?.value) : patch.yawDeg);
  const intensity = patch.intensity??(Number($("light-intensity")?.value) / 100);
  const preset = patch.preset ?? patch.lightingPreset ?? patch.lightPreset ?? patch.studioPreset ?? patch.mode ?? patch.lightingMode ?? patch.presetId ?? current.preset;
  const hasPresetPatch = patch.preset != null || patch.lightingPreset != null || patch.lightPreset != null || patch.studioPreset != null || patch.mode != null || patch.lightingMode != null || patch.presetId != null;
  const fillIntensity = (patch.fillIntensity != null || patch.fill != null)
    ? (patch.fillIntensity ?? patch.fill)
    : (hasPresetPatch ? undefined : ($("light-fill") ? Number($("light-fill").value)/100 : current.fillIntensity));
  const rimIntensity = (patch.rimIntensity != null || patch.rim != null)
    ? (patch.rimIntensity ?? patch.rim)
    : (hasPresetPatch ? undefined : ($("light-rim") ? Number($("light-rim").value)/100 : current.rimIntensity));
  const ambientIntensity = (patch.ambientIntensity != null || patch.ambient != null)
    ? (patch.ambientIntensity ?? patch.ambient)
    : (hasPresetPatch ? undefined : ($("light-ambient") ? Number($("light-ambient").value)/100 : current.ambientIntensity));
  const payload = { yawDeg, intensity, preset };
  if (fillIntensity !== undefined) payload.fillIntensity = fillIntensity;
  if (rimIntensity !== undefined) payload.rimIntensity = rimIntensity;
  if (ambientIntensity !== undefined) payload.ambientIntensity = ambientIntensity;
  persistedPreviewLight=vp.setPreviewLight(payload);
  try{localStorage.setItem("eigetsu-preview-light",JSON.stringify(persistedPreviewLight));}catch{}
  syncPreviewLightingUI();
  refreshCompareAppearance();
}
function applyPreviewGloss(value) {
  const vp = ensureViewport();
  persistedPreviewGloss=vp.setPreviewGloss(value);
  if(persistedPreviewGloss>0)lastNonZeroGloss=persistedPreviewGloss;
  try{localStorage.setItem("eigetsu-preview-gloss",String(persistedPreviewGloss));}catch{}
  syncPreviewLightingUI();
  refreshCompareAppearance();
}
function readPointLightPositionInputs() {
  return ["x", "y", "z"].map(axis => {
    const input = $("point-light-" + axis);
    return input ? Number(input.value) : NaN;
  });
}
function readPointLightColorInput() {
  const input = $("point-light-color");
  const hex = String(input?.value || "").trim();
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}
function applyPreviewPointLight(patch={}) {
  const vp = ensureViewport();
  const current = vp.getPreviewPointLight();
  const next = normalizePreviewPointLight({...current, ...patch});
  persistedPreviewPointLight = vp.setPreviewPointLight(next);
  try{localStorage.setItem("eigetsu-preview-point-light",JSON.stringify(persistedPreviewPointLight));}catch{}
  syncPreviewLightingUI();
  refreshCompareAppearance();
}
function resetPreviewLighting() {
  const vp = ensureViewport();
  persistedPreviewLight=vp.resetPreviewLight();
  persistedPreviewGloss=vp.resetPreviewGloss();
  persistedPreviewPointLight=vp.resetPreviewPointLight();
  lastNonZeroGloss=DEFAULT_PREVIEW_GLOSS;
  try{localStorage.removeItem("eigetsu-preview-light");}catch{}
  try{localStorage.removeItem("eigetsu-preview-gloss");}catch{}
  try{localStorage.removeItem("eigetsu-preview-point-light");}catch{}
  syncPreviewLightingUI();
  refreshCompareAppearance();
}
function setLightDialFromPointer(event){
  const dial=$("light-dial"),r=dial.getBoundingClientRect();
  let deg=Math.atan2(event.clientY-(r.top+r.height/2),event.clientX-(r.left+r.width/2))*180/Math.PI;
  deg=Math.round(deg*10)/10;$("light-direction-number").value=String(deg);applyPreviewLighting({yawDeg:deg});
}
function allTextureItems(){return [...linkedTextures,...library.filter(x=>x.kind==="texture")];}
function textureItem(id){return allTextureItems().find(x=>x.id===id)??null;}
function surfaceEntryOptions(){
  const sel=$("surface-entry"),item=textureItem(surface);
  sel.replaceChildren();
  $("surface-entry-label").hidden=!item;
  if(!item){surfaceIndex=-1;return;}
  const textures=item.data.textures;
  if(!textures[surfaceIndex]?.supported)surfaceIndex=textures.findIndex(t=>t.supported);
  textures.forEach((t,i)=>sel.append(option(i,"Texture "+i+" · "+t.width+" × "+t.height+" · "+t.formatName,!t.supported)));
  sel.value=String(surfaceIndex);
}
function surfaceOptions(){
  const sel=$("surface");sel.replaceChildren(option("","None"));
  for(const t of allTextureItems()){
    if(t.data.textures.some(x=>x.supported))sel.append(option(t.id,t.name));
  }
  if(![...sel.options].some(o=>o.value===surface)){surface="";surfaceIndex=-1;}
  sel.value=surface;surfaceEntryOptions();
}
function applySurface(){
  applySurfaceTexture();
  markStageActive();
}
function surfaceWarning(message){
  const warning=$("surface-warning");
  warning.textContent=message||"";warning.hidden=!message;
}
function applySurfaceTexture(){
  if(!viewport)return;
  surfaceWarning("");
  if(!surface){viewport.setTexture(null);return;}
  const item=textureItem(surface);
  const texture=item?.data.textures[surfaceIndex];
  if(!texture?.supported){
    viewport?.setTexture(null);
    surfaceWarning(item?"Texture "+surfaceIndex+" is in an unsupported format and cannot be shown. Pick another entry.":null);
    return;
  }
  const model=previewModelItem??selected(),meshes=model?.kind==="model"?model.data.submeshes:[];
  const materials=new Set(surfaceTargets().map(target=>target.material));
  const missing=meshes.filter(m=>materials.has(m.material??0)&&(m.hasUV===false||!m.uvs));
  if(meshes.length&&!meshes.some(m=>m.hasUV!==false&&m.uvs))
    surfaceWarning("This model has no texture coordinates (UVs), so the texture cannot be displayed or exported.");
  else if(missing.length)
    surfaceWarning("Submesh"+(missing.length===1?" ":"es ")+missing.slice(0,5).map(m=>m.index).join(", ")+
      (missing.length>5?" and "+(missing.length-5)+" more":"")+(missing.length===1?" lacks":" lack")+
      " texture coordinates (UVs). Assigned textures cannot be exported for these submeshes.");
  if(!viewport)return;
  try{
    viewport.setTexture(getTexture(item,surfaceIndex),surfaceRole);
  }
  catch(e){viewport.setTexture(null);surfaceWarning(e.message);}
}
function textureItems(){return [...linkedTextures,...library.filter(x=>x.kind==="texture"&&!x.demo)];}
// The toon ramp is experimental. Its row mapping is unverified, and the
// rampIndex parameter only exists on some materials.
function refreshToonStatus(){
  const item=library.find(x=>x.id===rampItemId),status=$("toon-status");
  if(!status)return;
  status.textContent=rampItemId&&item
    ?"Ramp texture: "+item.name+" · Texture "+rampTextureIndex+(item.data.textures[rampTextureIndex]?.slices>1?" · Face/slice "+(rampSlice+1):"")+" · "+fmt(viewport?.rampHeight||0)+" rows."
    :"No ramp texture designated. Preview a G1T texture and choose Use as toon ramp.";
}
// Role of the manually previewed texture, from the selected stage's decoded
// usage (or the matching stage row) - never a guess.
let surfaceRole=ROLES.UNKNOWN;
// How the current surface was selected: "auto" from Auto-assign textures,
// "manual" from a stage row or dropdown, or null when nothing is previewed.
// Auto-assignment also sets a surface, but its per-material textures - not the
// single preview role - are what the renderer uses.
let surfaceMode=null;
// Roles of the per-material textures Auto-assign actually uploaded. Empty
// whenever the single-texture preview is in effect.
let autoMaterialRoles=new Map();
// Model whose material textures are still on the GPU, so a re-render of the
// same model keeps them instead of falling back to the single preview texture.
let materialTexturesModel=null,materialSurfaces=[];
function recordMaterialAssignment(item, roles, surfaces = []){
  materialTexturesModel=item??null;
  // Duck-typed so a Map from another realm (tests, workers) is accepted.
  autoMaterialRoles=roles&&typeof roles.get==="function"?roles:new Map();
  materialSurfaces=Array.isArray(surfaces)?surfaces:[];
}
// A re-render of the same model can reuse its GPU textures, roles and export
// targets. Any other model starts clean.
function materialAssignmentFor(item){
  const keep=!!item&&item===materialTexturesModel;
  return {keep, roles:keep?autoMaterialRoles:new Map(), surfaces:keep?materialSurfaces:[]};
}
// The role of the texture currently previewed by hand, or null when the
// per-material automatic assignment (or no selection) is in effect.
function currentSurfaceRole(){return surfaceMode==="manual"&&surface?surfaceRole:null;}
// Drop the preview state and refresh the inspector rows that mirror it. The
// GPU material assignments go with the selection: None must render nothing
// from a previous Auto-assign.
function clearSurfaceSelection(nextSurface=""){
  surface=nextSurface;surfaceIndex=-1;surfaceMode=null;surfaceRole=ROLES.UNKNOWN;
  recordMaterialAssignment(null,new Map());
  autoSurfaces=[];
  viewport?.setMaterialTextures(new Map());
  renderSamplerRows();
}
// Manual and automatic assignment share this path, so the renderer always
// receives the same texture state.
function setSurface(itemId,index,usage=null,mode="manual"){
  const item=textureItem(itemId);
  if(!item?.data.textures[index]?.supported)return false;
  // A single-texture selection replaces the per-material automatic assignment;
  // Auto-assign calls back with mode "auto" before uploading its own textures.
  viewport?.setMaterialTextures(new Map());
  recordMaterialAssignment(null,new Map());
  surface=itemId;surfaceIndex=index;surfaceMode=mode;
  surfaceRole=roleForTextureSelection({usage,rows:stageRows,itemId,index}).role;
  renderSamplerRows();
  // Rebuild the dropdown: the item may have just been reopened for a restore
  // and is not listed yet, in which case setting a value would show None.
  surfaceOptions();$("surface-entry").value=String(surfaceIndex);
  applySurface();return true;
}
let stageRows=[],stageModelId=null,autoSurfaces=[];
let selectObjectDatabaseView=null;
const STAGE_LIST_LIMIT=200;
// One row per material stage. Stage indices address the loaded G1T entries in
// load order, and out-of-range entries stay unresolved.
function refreshStagePanel(message){
  const item=previewModelItem??selected(),rows=item?.kind==="model"
    ? stageAssignments({textureStages:item.data.textureStages,materialCount:item.data.materialCount,textureItems:linkedStageIncomplete?[]:textureItems()})
    : [];
  stageRows=rows;
  const textures=textureItems(),note=$("stage-note");
  $("auto-assign").disabled=linkedStageIncomplete||!rows.length||!textures.length;
  $("stage-list").replaceChildren();
  if(linkedStageIncomplete)note.textContent="The linked texture chain is incomplete. Stage indices cannot be resolved safely. Retry automatic linking.";
  else if(!rows.length)note.textContent="This model has no texture-stage entries.";
  else if(!textures.length)note.textContent="Load one or more G1T files to resolve stage indices. Entries are concatenated in load order.";
  else note.textContent="Stage indices address the loaded G1T entries in load order: "+
    textures.slice(0,5).map(x=>x.name).join(", ")+(textures.length>5?" +"+fmt(textures.length-5)+" more":"")+".";
  if(item?.kind==="model"&&Number.isInteger(item.data.materialCount))
    note.textContent+=" "+fmt(item.data.materialCount)+" materials · "+fmt(rows.length)+" stages.";
  if(message)note.textContent=message;
  for(const row of rows.slice(0,STAGE_LIST_LIMIT)){
    const li=node("li"),typeText="Type "+row.stage.type+" · "+row.label+" · "+row.confidence;
    if(row.status==="assigned"){
      const b=node("button",undefined,"stage-row");b.type="button";
      b.append(node("span","Material "+row.material,"stage-material"),
        node("span",typeText,"stage-type"),
        node("span",row.entry.itemName+" · Texture "+row.entry.index,"stage-texture"));
      b.setAttribute("aria-label","Material "+row.material+", "+typeText+", "+row.entry.itemName+" texture "+row.entry.index+". Preview this texture.");
      b.dataset.itemId=row.entry.itemId;b.dataset.index=String(row.entry.index);
      b.addEventListener("click",()=>{
        if(setSurface(row.entry.itemId,row.entry.index,row.stage.type))saveTextureChoice();
      });
      li.append(b);
    }else{
      const div=node("div",undefined,"stage-row stage-unresolved");
      div.append(node("span","Material "+row.material,"stage-material"),
        node("span",typeText,"stage-type"),
        node("span","Unresolved · "+row.reason,"stage-texture"));
      li.append(div);
    }
    $("stage-list").append(li);
  }
  if(rows.length>STAGE_LIST_LIMIT)
    $("stage-list").append(node("li","Showing the first "+STAGE_LIST_LIMIT+" of "+rows.length+" stages. Auto-assign considers every stage.","field-note"));
  markStageActive();
}
function markStageActive(){
  for(const button of $("stage-list").querySelectorAll("button.stage-row")){
    const active=button.dataset.itemId===surface&&Number(button.dataset.index)===surfaceIndex;
    button.setAttribute("aria-current",String(active));
  }
}
function autoAssignTextures(){
  if(!stageRows.length)return;
  const targets=assignableTargets(stageRows);
  // Upload every material's diffuse texture so the preview draws the model the
  // way the export does instead of one texture over every submesh.
  const images=new Map(),roles=new Map(),rowIndex=stageAssignmentIndex(stageRows),assignedTargets=[];
  for(const target of targets){
    const item=textureItem(target.itemId);
    if(!item)continue;
    let decoded=false;
    try{images.set(target.material,getTexture(item,target.index));decoded=true;}catch{ /* unsupported entries were filtered out */ }
    if(!decoded)continue;
    assignedTargets.push(target);
    // The role comes from the bound stage's decoded usage field only; an
    // unmapped usage stays Unknown instead of being guessed.
    const row=rowIndex.get(target.material+":"+target.itemId+":"+target.index);
    const role=classifyTextureRole({usage:row?.stage?.type}).role;
    if(role!==ROLES.UNKNOWN)roles.set(target.material,role);
  }
  // The preview, the inspector and the export read the same successful list.
  autoSurfaces=assignedTargets;
  const last=assignedTargets.at(-1);
  if(last)setSurface(last.itemId,last.index,null,"auto");
  else{
    // Nothing decoded: drop any previous selection so Export cannot fall back
    // to a texture that just failed to decode. surfaceOptions() keeps the
    // dropdowns in sync, so re-selecting the same texture fires a change event.
    clearSurfaceSelection();
    surfaceOptions();
    viewport?.setTexture(null);
  }
  let uploadError="";
  try{
    viewport?.setMaterialTextures(images);
    viewport?.setMaterialRoles(roles);
    // Only a completed upload counts as an assignment.
    recordMaterialAssignment(previewModelItem??selected(),roles,assignedTargets);
  }catch(error){
    // Keep the app-side roles in step with the GPU: a failed upload leaves no
    // assignment behind.
    recordMaterialAssignment(null,new Map());
    try{viewport?.setMaterialTextures(new Map());}catch{}
    uploadError=" "+error.message;
  }
  renderSamplerRows();
  refreshStagePanel(last
    ?"Assigned diffuse textures for "+targets.length+" materials. The preview draws each material with its own texture; select a stage to preview one texture everywhere. Exports include the assigned textures."+uploadError
    :"No diffuse stage indices resolve against the loaded G1T files.");
}
// ---- Automatic texture linking ----
// The object database is scanned once per opened folder and cached. Each
// resolved G1T is loaded in slot order into linkedTextures; a missing slot is
// omitted, so later stage indices shift and the status line says so.
function autolinkStatus(message,state="",context=undefined){
  const el=$("autolink-status");if(!el)return;
  el.textContent=message;el.dataset.state=state;
  if(message&&(state==="warn"||state==="error"))recordDiagnostic(message,state==="error"?"error":"warning",context);
}
function cancelThumbnails(){
  thumbnailObserver?.disconnect();
  thumbnailManager.cancel();
  thumbnailDescriptors.clear();
  thumbnailImages.clear();
}
function clearLinkedTextures(){
  linkedStageIncomplete=false;
  g1tReads.clear();
  cancelThumbnails();
  if(!linkedTextures.length&&!linkedBytes)return;
  linkedTextures=[];linkedBytes=0;
  surfaceOptions();
}
async function readKtidTable(fileId,assets,generation){
  const cached=autoLinkKtidCache.get(fileId);
  if(cached)return cached;
  const entry=assets.get(fileId);
  if(!entry||entry.ext!=="ktid")return null;
  const bytes=await readFolderEntryBytes(entry);
  if(generation!==folderGeneration)return null;
  const table=parseKTID(bytes);
  autoLinkKtidCache.set(fileId,table);
  return table;
}
// One persisted object index: metadata only, bounded, keyed by the folder
// name, the archive fingerprints and the index version.
const OBJECT_INDEX_MAX_BYTES=32*1024*1024;
// Loose database files are not in the archive fingerprints, so their own
// identity is part of the object-index cache key.
function looseDatabaseIdentity(){
  return folder.databases.filter(entry=>!entry.descriptor).map(entry=>({
    path:entry.path,name:entry.name,size:entry.size??null,lastModified:entry.lastModified??null
  }));
}
// The object index only reads kidsobjdb payloads, so only the archives that
// hold one can change it. Comparing these lists exactly still invalidates the
// index when a database archive changes, gains or loses its database entries.
function objectIndexArchiveFingerprints(){
  const paths=new Set(folder.databases.filter(entry=>entry.ext==="kidsobjdb"&&entry.descriptor)
    .map(entry=>entry.path));
  return (folder.archiveFingerprints??[]).filter(entry=>paths.has(entry.path));
}
// Duplicate object hashes resolve by first match, so the database scan ORDER
// is part of the cache identity, not just the set of files.
function databaseOrderIdentity(){
  return folder.databases.map(entry=>entry.descriptor
    ?[entry.path,entry.name,entry.descriptor.id,entry.descriptor.offset].join("|")
    :[entry.path,entry.name,entry.size??"",entry.lastModified??""].join("|"));
}

async function restorePersistedObjectIndex(token){
  if(!folder.connected||!folder.archiveFingerprints)return null;
  let record=null;
  try{record=await folderStore.loadObjectIndex();}catch{return null;}
  // null: an idle warm-up, which belongs to the folder, not to one linking run.
  if(token!==null&&token!==autoLinkToken)return null;
  // Stale data is never served: the version, folder identity and archive
  // fingerprints must all match the current selection.
  // A malformed record is not a match: rebuild instead of throwing.
  let matches=false;
  try{
    matches=!!record&&record.version===OBJECT_INDEX_VERSION&&record.folderName===folder.name&&
      sameArchiveFingerprints(record.archives,objectIndexArchiveFingerprints())&&
      sameLooseDatabases(record.looseDatabases,looseDatabaseIdentity())&&
      sameDatabaseOrder(record.databaseOrder,databaseOrderIdentity());
  }catch{return null;}
  if(!matches)return null;
  const index=restoreObjectIndex(record.index);
  if(!index)return null;
  if(record.completeScan===true&&folder.complete===true&&folder.finished===true&&!folder.indexing&&
      !index.truncated&&!index.skipped)completeObjectIndexes.add(index);
  autolinkStatus("Restored the object database index from this device.","ok");
  // Kept on the element so the outcome stays visible after later status text.
  const status=$("autolink-status");if(status)status.dataset.objectIndex="restored";
  return index;
}
async function persistObjectIndex(index){
  if(!folder.connected||!folder.archiveFingerprints||!rememberEnabled)return;
  const serialized=serializeObjectIndex(index);
  if(!serialized)return;
  // Captured synchronously so a later folder change cannot relabel the record.
  const record={version:OBJECT_INDEX_VERSION,folderName:folder.name,
    archives:objectIndexArchiveFingerprints(),looseDatabases:looseDatabaseIdentity(),
    databaseOrder:databaseOrderIdentity(),index:serialized,completeScan:completeObjectIndexes.has(index),savedAt:Date.now()};
  const expected=folder.storageRevision??storageVersion??null,authority=storageAuthority,generation=folderGeneration;
  try{
    if(JSON.stringify(record).length>OBJECT_INDEX_MAX_BYTES)return;
    // Serialized with the folder writes: a Forget queued after this save still
    // deletes the record, and the store refuses a save invalidated meanwhile.
    await queueStorage(async()=>{
      if(authority!==storageAuthority||generation!==folderGeneration)return;
      let result=await folderStore.saveObjectIndex(record,expected);
      // This tab's own folder save may have advanced the revision while this
      // write waited in the queue; rebase only onto that save.
      if(result?.saved===false&&result.reason==="stale"&&
          lastLocalSave?.from===expected&&lastLocalSave.to===result.revision){
        await folderStore.saveObjectIndex(record,lastLocalSave.to);
      }
    });
  }catch{}
}
// One shared build: automatic texture linking and the model-state resolver
// must not each walk every database when they start together.
let objectIndexTask=null;
// The latest caller's progress handler. The shared build reports through it as
// it runs; the handler itself owns the token check, so a stale run never
// updates the indicator (requirement 6: status ownership stays token-guarded).
let objectIndexProgress=null;
async function objectIndex(token,onProgress=null){
  if(onProgress)objectIndexProgress=onProgress;
  if(autoLinkIndex)return autoLinkIndex;
  const generation=folderGeneration;
  if(objectIndexTask?.token===token&&objectIndexTask.generation===generation)return objectIndexTask.promise;
  const task={token,generation,promise:buildObjectIndex(token)};
  objectIndexTask=task;
  try{return await task.promise;}finally{if(objectIndexTask===task)objectIndexTask=null;}
}
async function buildObjectIndex(token,studioSignal=null){
  // A Studio-only scan never changes Preview progress, caches or assignments.
  const report=progress=>{if(!studioSignal)try{objectIndexProgress?.(progress);}catch{}};
  const restored=studioSignal?null:await restorePersistedObjectIndex(token);
  if(restored){autoLinkIndex=restored;autoLinkGeneration=folderGeneration;report({restored:true});return autoLinkIndex;}
  if(token!==autoLinkToken)return null;
  const cap=AUTOLINK_LIMITS,builder=createObjectIndex(cap);
  const generation=folderGeneration,folderRef=folder;
  // Studio certification requires an idle folder and unchanged ordered database
  // identity from start to end. Ordinary Preview scans still work on incomplete
  // folders and keep base partial in-memory caching.
  const scanState=()=>({folder:folderRef,generation,token,folderGeneration,
    connected:folderRef.connected,complete:folderRef.complete,finished:folderRef.finished,indexing:folderRef.indexing,
    dbCount:folderRef.databases?.length??0,
    databaseOrder:databaseOrderIdentity(),archives:objectIndexArchiveFingerprints(),loose:looseDatabaseIdentity()});
  const idle=s=>s.connected===true&&s.complete===true&&s.finished===true&&!s.indexing;
  const start=scanState();
  if(studioSignal&&(studioSignal.aborted||!studioMode||!autoLinkEnabled||!idle(start)))return null;
  // O(1) check on every await: generation, token, folder identity and database
  // count. Full ordered database identity is compared only at start and end.
  const studioIdle=()=>!studioSignal||(!studioSignal.aborted&&studioMode&&autoLinkEnabled&&
    idle({connected:folderRef.connected,complete:folderRef.complete,finished:folderRef.finished,indexing:folderRef.indexing}));
  const live=()=>token===autoLinkToken&&generation===folderGeneration&&folderRef===folder&&
    (folderRef.databases?.length??0)===start.dbCount&&studioIdle();
  const entries=folderRef.databases.filter(entry=>entry.ext==="kidsobjdb");
  if(!studioSignal)autolinkStatus("Indexing object database… 0/"+fmt(entries.length),"busy");
  report({done:0,total:entries.length});
  let files=0,bytes=0,stopped=false,failed=false;
  // Bounded read-ahead: the next database payload is read while the current
  // one is parsed. Reads are issued and committed in order, and a read that
  // finishes after this run was superseded is never consumed (the speculation
  // context carries the run's scope and the folder generation).
  const context=speculationContexts.capture(),ahead=new Map();
  let issued=0;
  const fill=()=>{
    while(ahead.size<(studioSignal?1:2)&&issued<entries.length){
      const entry=entries[issued],position=issued++;
      const expected=entry.descriptor?.raw??entry.file?.size??0;
      ahead.set(position,speculationScheduler.schedule(async valid=>{
        if(studioSignal&&(!live()||!valid()))return null;
        const data=await readFolderEntryBytes(entry);
        return valid()?data:null;
      },{priority:"foreground",bytes:Math.min(expected,SPECULATION_BYTES),context}).catch(()=>null));
    }
  };
  for(let position=0;position<entries.length;position++){
    const entry=entries[position];
    if(!live())return null;
    if(files>=cap.maxDatabaseFiles){builder.truncate("Object database file cap reached.");break;}
    const expected=entry.descriptor?.raw??entry.file?.size??0;
    if(studioSignal&&(!Number.isSafeInteger(expected)||expected<=0))return null;
    if(bytes+expected>cap.maxDatabaseBytes){builder.truncate("Object database byte cap reached.");break;}
    // Charge attempted reads even when decompression or parsing fails.
    bytes+=expected;
    fill();
    const data=await ahead.get(position);
    ahead.delete(position);
    // Rechecked after the await on success and failure alike.
    if(!live())return null;
    if(studioSignal&&data?.byteLength!==expected)return null;
    if(!data){files++;failed=true;continue;}
    bytes+=Math.max(0,data.byteLength-expected);
    if(bytes>cap.maxDatabaseBytes){builder.truncate("Object database byte cap reached.");break;}
    try{
      const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
      parseKidsobjdb(data,{maxRecords:cap.maxRecords,valuesHex:false,decodeValues:false,onRecord:record=>{
        if(!builder.addRecord(record,view)){stopped=true;throw AUTOLINK_STOP;}
      }});
      files++;
    }catch(error){
      if(!live())return null;
      // An unreadable payload is skipped; the rest of the database can still
      // resolve, but a temporary failure is never persisted as a partial index.
      if(error!==AUTOLINK_STOP){files++;failed=true;}
    }
    if(stopped)break;
    if(!studioSignal&&files%25===0)autolinkStatus("Indexing object database… "+fmt(files)+"/"+fmt(entries.length),"busy");
    if(files%25===0||files===entries.length)report({done:files,total:entries.length});
  }
  const end=scanState();
  report({done:files,total:entries.length});
  const index=builder.finish();
  const complete=completeScan(index,folderRef,{failed,stopped,files,expected:entries.length,start,end});
  if(complete)completeObjectIndexes.add(index);
  if(studioSignal)return complete?index:null;
  // Ordinary Preview keeps its in-memory partial for this session, but never
  // replaces a valid Studio-certified index for this folder/generation.
  if(!complete&&autoLinkGeneration===folderGeneration&&completeObjectIndexes.has(autoLinkIndex))return autoLinkIndex;
  autoLinkIndex=index;autoLinkGeneration=folderGeneration;
  const status=$("autolink-status");if(status)status.dataset.objectIndex="indexed";
  // Base caching rule: complete folders persist even when records were skipped,
  // flagged completeScan:false so Studio never certifies them on restore.
  if(!failed&&folderRef.complete===true&&folderRef.finished===true&&!folderRef.indexing)
    void persistObjectIndex(autoLinkIndex);
  return autoLinkIndex;
}
// Read, inflate and parse one G1T. The result is shared by every consumer of
// the same file ID in this linking run (see g1tReads).
async function readG1T(entry){
  const bytes=await readFolderEntryBytes(entry);
  const data=parseG1T(bytes);
  // Only the parsed data is kept: the raw bytes would otherwise be retained
  // for every shared entry instead of being collected after the parse.
  return {entry,data,size:bytes.byteLength};
}
function sharedG1TRead(entry){
  const fileId=entry?.fileId;
  if(!fileId)return readG1T(entry);
  return g1tReads.run(fileId,()=>readG1T(entry));
}
async function loadLinkedTexture(fileId,assets,token){
  const entry=assets.get(fileId);
  if(!entry||entry.ext!=="g1t")return false;
  if(linkedTextures.length>=AUTOLINK_LIMITS.maxG1T)return false;
  let read;
  try{read=await sharedG1TRead(entry);}catch{return false;}
  // A superseded run never applies a shared result.
  if(token!==autoLinkToken)return false;
  if(linkedBytes+read.size>LINKED_TEXTURE_BUDGET)return false;
  linkedTextures.push({id:"linked-"+(nextId++),name:"0x"+fileId.toString(16).padStart(8,"0")+".g1t",
    size:read.size,cost:read.size,kind:"texture",data:read.data,sha256:null,
    fileId:fileId.toString(16).padStart(8,"0"),folderKey:null,
    sourceKey:folderEntryIdentity(entry),linked:true});
  linkedBytes+=read.size;
  return true;
}
function retryAutoLink(){
  if(autoLinkEnabled&&selected()?.kind==="model")autoLinkRun=autoLinkModel(selected());
}
// ---- Speculative prefetch use (Phase 2C item 3c) ----
// Idle warm-up after the folder is ready: put the persisted object index in
// memory so the first model open skips even the IndexedDB read. A cold database
// is never scanned here - that scan belongs to the linking a model open starts,
// and a background scan could supersede its token.
function scheduleObjectIndexWarm(){
  if(autoLinkIndex||objectIndexTask)return;
  const context=speculationContexts.capture();
  speculationScheduler.schedule(async valid=>{
    if(!valid()||autoLinkIndex||objectIndexTask)return;
    // The token is read when the read starts, not when it was scheduled: a
    // selection that already happened is no reason to drop the warm-up. Only a
    // run that starts during the read invalidates it, and that run restores
    // the index itself.
    const restored=await restorePersistedObjectIndex(null);
    if(!valid()||!restored)return;
    if(!autoLinkIndex){autoLinkIndex=restored;autoLinkGeneration=folderGeneration;}
  },{priority:"idle",context}).catch(()=>{});
}

// ---- Texture assignment progress ----
// Every state below is derived from the running autolink (token, resolution
// result, loaded textures, failures). No timer invents progress; the only
// timer hides the indicator shortly after a successful completion.
let textureRun=0,textureHideTimer=null,textureAssignment=null;
function textureProgress(state,{done=0,total=null,missing=0,message=""}={}){
  const panel=$("texture-progress");
  if(!panel)return;
  panel.hidden=false;
  panel.dataset.state=state;
  $("texture-progress-title").textContent={"object-index":"Indexing the object database…",
    "object-restored":"Object database index restored",
    resolving:"Resolving texture dependencies…",
    loading:"Loading and applying textures…",applying:"Applying textures to materials…",
    complete:"Textures applied",missing:"Textures applied with missing entries",
    error:"Texture linking failed"}[state]??"Texture linking";
  const known=Number.isSafeInteger(total)&&total>=0;
  const percent=known&&total>0?Math.min(100,Math.round(done/total*100)):null;
  $("texture-progress-percent").hidden=percent===null;
  $("texture-progress-percent").textContent=percent===null?"":percent+"%";
  $("texture-progress-fill").style.width=percent===null?"":percent+"%";
  $("texture-progress-track").classList.toggle("indeterminate",percent===null);
  $("texture-progress-spinner").hidden=state==="complete"||state==="missing"||state==="error";
  $("texture-progress-close").hidden=!(state==="missing"||state==="error");
  $("texture-progress-detail").textContent=message||
    (known?fmt(done)+" of "+fmt(total)+" textures applied"+(missing?" · "+fmt(missing)+" missing":""):"Working…");
  if(textureHideTimer){clearTimeout(textureHideTimer);textureHideTimer=null;}
  if(state==="complete")textureHideTimer=setTimeout(()=>{
    if(panel.dataset.state==="complete")panel.hidden=true;
  },1600);
}
// A superseded run or a non-model selection must not leave another run's
// progress on screen. Every run writes only while it owns the token, so hiding
// here can never erase the current run's state.
function hideTextureProgress(){
  if(textureHideTimer){clearTimeout(textureHideTimer);textureHideTimer=null;}
  const panel=$("texture-progress");
  if(!panel)return;
  panel.hidden=true;delete panel.dataset.state;
}
// 4D-3: thumbnails are requested only by IntersectionObserver (row in view)
// or by an explicit click. Rendering a list never generates a thumbnail.
let thumbnailObserver=null;
function requestRowThumbnail(row){
  if(!thumbnailsEnabled||!row?.dataset?.thumbnailKey)return;
  const key=row.dataset.thumbnailKey,descriptor=thumbnailDescriptors.get(key);
  if(!descriptor)return;
  thumbnailManager.request(key,descriptor).then(dataUrl=>{
    if(!dataUrl||!row.isConnected||row.dataset.thumbnailKey!==key)return;
    const img=row.querySelector("img.texture-thumb");
    if(img){img.src=dataUrl;img.hidden=false;thumbnailImages.set(thumbnailKey(key),img);}
  }).catch(()=>{});
}
function observeThumbnailRows(rows){
  if(typeof IntersectionObserver!=="function")return;
  if(!thumbnailObserver)thumbnailObserver=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting)requestRowThumbnail(entry.target);
  });
  thumbnailObserver.disconnect();
  if(thumbnailsEnabled)for(const row of rows)thumbnailObserver.observe(row);
}
function renderTextureAssignment(){
  const info=textureAssignment;
  if(!$("texture-assignment"))return;
  const stateElement=$("texture-assignment-state");
  stateElement.textContent=info?.state??"Not run";
  stateElement.dataset.status=(info?.state??"Not run").toLowerCase();
  $("assignment-required").textContent=Number.isSafeInteger(info?.required)?fmt(info.required):"-";
  $("assignment-linked").textContent=info?fmt(info.linked):"-";
  $("assignment-missing").textContent=info?fmt(info.missing):"-";
  $("texture-assignment-note").textContent=info?.note??"Open a model in the game folder to resolve its textures.";
  const list=$("linked-textures-list");
  list.replaceChildren();
  const rows=[];
  for(const entry of info?.textures??[]){
    const row=node("li");
    // The identifier wraps or ellipsizes inside the panel, with the full text
    // in the tooltip, instead of touching the edge.
    row.title=entry.name+(entry.fileId?" · 0x"+entry.fileId:"");
    if(entry.key){
      row.dataset.thumbnailKey=entry.key;
      const button=document.createElement("button");
      button.type="button";button.className="texture-thumb-request";
      button.title="Generate thumbnail on demand";
      button.setAttribute("aria-label","Thumbnail for "+entry.name);
      button.hidden=!thumbnailsEnabled;
      const img=document.createElement("img");
      img.className="texture-thumb";img.alt="";img.hidden=true;
      button.append(img);
      button.addEventListener("click",()=>requestRowThumbnail(row));
      row.append(button);
    }
    row.append(node("span",entry.name,"mono texture-name"),
      node("span",entry.fileId?"0x"+entry.fileId:"","field-note texture-id"));
    list.append(row);rows.push(row);
  }
  observeThumbnailRows(rows);
  $("linked-textures-count").textContent=String(info?.textures?.length??0);
  $("retry-autolink").disabled=!(selected()?.kind==="model"&&folder.connected);
}
function assignmentRecord(state,{required=null,linked=0,missing=0,note=""}={}){
  textureAssignment={state,required,linked,missing,note,modelId:selected()?.id??null,
    textures:linkedTextures.map(entry=>{
      const folderEntry=entry.folderKey?folderEntryForKey(entry.folderKey):null;
      const key=textureCacheKey({folderName:folder.name,entry:folderEntry,item:entry,index:0,slice:0});
      thumbnailDescriptors.set(key,{item:entry,index:0,slice:0});
      return {id:entry.id,name:entry.name,fileId:entry.fileId??null,key};
    })};
  renderTextureAssignment();
}
// Human-readable catalog identity next to the filename, with its evidence.
function updateIdentityBadge(item){
  const badge=$("identity-badge");
  if(!badge)return;
  const matches=item?.sha256?matchCatalog(catalogEntries(),item.sha256):[];
  const reference=item?.fileId?referencesById.get(item.fileId)?.[0]??null:null;
  const label=matches.find(entry=>entry.status==="personal")??matches[0]??reference;
  if(!label){badge.hidden=true;badge.textContent="";return;}
  const evidence=matches.length?"SHA-256 match":reference?"file ID hint":"";
  badge.hidden=false;
  badge.textContent=label.name+(evidence?" · "+evidence:"");
  badge.dataset.status=label.status??"candidate";
}
async function autoLinkModel(item){
  if(!autoLinkEnabled||item.demo)return;
  const token=++autoLinkToken;
  speculationContexts.bumpScope();
  speculationContexts.bumpObjectIndex();
  // Capture originating asset at async start so late diagnostics are attributed
  // to this model even if the user selects a different asset before completion.
  const origin = {
    assetId: item?.id != null ? String(item.id) : "",
    assetName: item?.name ? String(item.name) : "Unknown asset",
    operation: "Link textures",
    component: "Texture"
  };
  let run = textureRun;
  try{
    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    hideTextureProgress();
    if(!folder.connected){autolinkStatus("Open a game folder to link textures automatically.","",origin);return;}
    if(folder.indexing){
      autolinkStatus("Waiting for the folder index before linking textures.","busy",origin);
      return;
    }
    if(!folder.databases.some(entry=>entry.ext==="kidsobjdb")){
      autolinkStatus("No kidsobjdb payloads are indexed in this folder. Re-open the folder to index them.","",origin);
      return;
    }
    const g1m=item.fileId?parseInt(item.fileId,16):null;
    if(!Number.isSafeInteger(g1m)){autolinkStatus("Automatic linking needs a G1M file ID in the file name.","",origin);return;}
    const generation=folderGeneration,assets=folderAssetMap();
    run=++textureRun;
    clearLinkedTextures();
    autolinkStatus("Resolving textures from the game folder…","busy",origin);
    assignmentRecord("Resolving",{note:"Resolving the model's texture chain."});
    // The panel is not opened for the chain walk yet: the object database phase
    // reports first (with its own state), then the resolution below.
    let objects=await objectIndex(token,progress=>{
      // Requirement 6: only the run that owns the token may update its status.
      if(token!==autoLinkToken||run!==textureRun)return;
      if(progress.restored){
        textureProgress("object-restored",{message:"Object database index restored from this device."});
        return;
      }
      const known=Number.isSafeInteger(progress.total)&&progress.total>=0;
      textureProgress("object-index",{done:progress.done,total:known?progress.total:null,
        message:known?"Object database "+fmt(progress.done)+" / "+fmt(progress.total):"Indexing the object database…"});
    });
    // A shared build can have been cancelled by an earlier selection while
    // this run waited for it. Retry for the current owner after it settles.
    if(!objects&&token===autoLinkToken&&run===textureRun)objects=await objectIndex(token);
    if(!objects){
      if(token===autoLinkToken&&run===textureRun)
        autolinkStatus("Object database scan was not completed. Re-open the folder or select the model again.","warn",origin);
      return;
    }
    if(token!==autoLinkToken||run!==textureRun)return;
    assignmentRecord("Resolving",{note:"Reading the bind tables and object records."});
    // The scan is over: the chain walk has no known total, so it stays
    // indeterminate under its own title.
    textureProgress("resolving",{message:"Resolving the model's texture chain."});
    const result=await resolveModelTextures({
      g1mFileId:g1m,objects,
      ktid:fileId=>readKtidTable(fileId,assets,generation),
      g1t:fileId=>assets.get(fileId)?.ext==="g1t"
    });
    if(token!==autoLinkToken||selected()?.id!==item.id||run!==textureRun)return;
    // The total is genuinely known only from the resolution result.
    const required=result.g1tIds.length;
    let failed=0,applied=0;
    assignmentRecord("Loading",{required,linked:0,missing:result.missing.length,
      note:required?"Loading the resolved textures.":"The chain resolved no textures."});
    textureProgress("loading",{done:0,total:required,missing:result.missing.length});
    for(const fileId of result.g1tIds){
      if(await loadLinkedTexture(fileId,assets,token))applied++;else failed++;
      if(token!==autoLinkToken||run!==textureRun)return;
      textureProgress("loading",{done:applied,total:required,missing:failed});
    }
    if(token!==autoLinkToken||run!==textureRun)return;
    // A missing container has an unknown number of entries. Any later
    // positional index may now refer to the wrong texture, so withhold stage
    // resolution until a complete chain can be loaded.
    linkedStageIncomplete=failed>0||result.missing.length>0||result.truncated;
    textureProgress("applying",{done:applied,total:required,missing:failed});
    surfaceOptions();refreshStagePanel();
    if(comparison?.active)renderCompareState(comparison.state());
    if(stageRows.length&&!linkedStageIncomplete)autoAssignTextures();
    const missing=result.missing.length+failed;
    let message="Linked "+fmt(linkedTextures.length)+" texture"+(linkedTextures.length===1?"":"s")+", "+fmt(missing)+" missing.";
    if(linkedStageIncomplete)message+=" Stage resolution is withheld until the chain is complete.";
    if(result.truncated&&result.reason)message+=" "+result.reason;
    autolinkStatus(message,linkedStageIncomplete?"warn":"ok",origin);
    assignmentRecord(linkedStageIncomplete?"Missing":"Complete",{required,linked:applied,missing,
      note:linkedStageIncomplete?"The texture chain is incomplete; stage resolution is withheld.":"Every required texture was applied."});
    if(comparison?.active)renderCompareState(comparison.state());
    textureProgress(linkedStageIncomplete?"missing":"complete",{done:applied,total:required,missing,
      message:linkedStageIncomplete?message:undefined});
  }catch(error){
    const text="Automatic linking failed: "+String(error?.message||error);
    if(token!==autoLinkToken||run!==textureRun){
      // Stale run: do not touch current UI, but preserve failure evidence
      // attributed to the originating asset (not the current selection).
      recordDiagnostic(text,"error",{...origin, consequence:"The original asset's texture-linking operation did not complete; the current selection was not changed by it."});
      return;
    }
    autolinkStatus(text,"error",origin);
    assignmentRecord("Failed",{note:text});
    textureProgress("error",{message:text});
  }
}
// Joint panel: bind skeleton rows in parent-first order. The list is the one
// focusable element; arrow keys move focus between its rows and the detail
// line mirrors the focused joint's full TRS.
const jointNumber=(value,digits)=>Number.isFinite(value)?value.toFixed(digits):String(value);
const jointVector=(values,digits=3)=>values.map(value=>jointNumber(value,digits)).join(", ");
let jointRowsData=[],jointRowElements=[],jointRowsSkeleton=null,jointRowsTotal=0;
function jointDetail(row){
  return "Joint "+row.index+" · "+(row.globalId===null?"global unmapped":"global "+row.globalId)+
    " · "+(row.parent===null?"root":"parent "+row.parent)+" · depth "+row.depth+
    " · T ("+jointVector(row.translation,6)+") · R ("+jointVector(row.rotation,6)+
    ") · S ("+jointVector(row.scale,6)+")";
}
function setJointActive(position){
  jointRowElements.forEach((row,index)=>row.setAttribute("aria-current",String(index===position)));
  const row=jointRowsData[position];
  $("joints-detail").textContent=row?jointDetail(row):"";
}
function renderJoints(skeleton){
  const panel=$("joints-panel"),list=$("joints-list");
  jointRowsData=[];jointRowElements=[];list.replaceChildren();$("joints-detail").textContent="";
  // The lookup belongs to one skeleton: re-rendering it keeps the query.
  if(skeleton!==jointRowsSkeleton){jointRowsSkeleton=skeleton;$("joints-search").value="";}
  if(!skeleton?.joints?.length){panel.hidden=true;return;}
  const result=jointRows(skeleton);
  jointRowsData=result.rows;jointRowsTotal=result.total;panel.hidden=false;
  $("joints-summary").textContent=fmt(result.total)+" joint"+(result.total===1?"":"s")+
    (result.truncated?" · showing the first "+fmt(result.rows.length):"")+
    " · parent-first order · arrow keys move through the rows";
  for(const [position,row] of result.rows.entries()){
    const item=node("li",undefined,"joint-row");
    item.id="joint-row-"+position;item.tabIndex=-1;
    item.style.setProperty("--depth",String(Math.min(row.depth,20)));
    item.title=jointDetail(row);
    item.append(node("span","#"+row.index,"joint-index"),
      node("span",row.globalId===null?"-":"G"+row.globalId,"joint-global"),
      node("span",row.parent===null?"root":"parent "+row.parent,"joint-parent"),
      node("span","T "+jointVector(row.translation)+" · R "+jointVector(row.rotation),"joint-trs"));
    item.addEventListener("focus",()=>setJointActive(position));
    item.addEventListener("click",()=>item.focus());
    list.append(item);jointRowElements.push(item);
  }
  filterJoints();
}
// Hides non-matching rows; the rows, their order and their values are unchanged.
function filterJoints(){
  const matches=jointMatcher($("joints-search").value),status=$("joints-match");
  let shown=0;
  for(const [position,item] of jointRowElements.entries()){
    item.hidden=!!matches&&!matches(jointRowsData[position]);
    if(!item.hidden)shown++;
  }
  status.hidden=matches===null;
  const scope=jointRowsTotal>jointRowsData.length?"the first "+fmt(jointRowsData.length)+" listed joints":fmt(jointRowsData.length)+" joint"+(jointRowsData.length===1?"":"s");
  status.textContent=matches===null?"":
    matches===undefined?"Not a joint ID search. Try 12, #12, G40, parent 3, root or unmapped.":
    fmt(shown)+" match"+(shown===1?"":"es")+" in "+scope+".";
}
function moveJointFocus(event){
  const rows=jointRowElements.filter(row=>!row.hidden);
  if(!rows.length)return;
  const current=rows.indexOf(document.activeElement);
  let position;
  if(event.key==="ArrowDown")position=current<0?0:Math.min(current+1,rows.length-1);
  else if(event.key==="ArrowUp")position=current<0?rows.length-1:Math.max(current-1,0);
  else if(event.key==="Home")position=0;
  else if(event.key==="End")position=rows.length-1;
  else return;
  event.preventDefault();rows[position].focus();
}
function jointSearchKey(event){
  if(event.key==="Escape"&&event.target.value){
    event.preventDefault();event.stopPropagation();event.target.value="";filterJoints();
  }else if(event.key==="ArrowDown"||event.key==="Enter"){
    event.preventDefault();jointRowElements.find(row=>!row.hidden)?.focus();
  }
}
// Material parameter table: read-only groups from the 0x10003 section. The
// submesh binding pairs groups with materials when present; without it the
// group order is only positionally associated with the material list. Type
// tags are opaque, so rows show the raw name, tag and value bytes (f32
// interpretation alongside hex).
const PARAM_GROUP_LIMIT=64,PARAM_ROW_LIMIT=200;
const f32Text=x=>Number.isFinite(x)?String(Number(x.toPrecision(6))):String(x);
const hexText=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join(" ");
function paramValueText(values,unknown08){
  const parts=[];
  if(unknown08)parts.push("unknown08 0x"+unknown08.toString(16).padStart(8,"0"));
  if(values.length&&values.length%4===0){
    const view=new DataView(values.buffer,values.byteOffset,values.byteLength),floats=[];
    for(let i=0;i<values.length;i+=4)floats.push(f32Text(view.getFloat32(i,true)));
    parts.push("f32 "+floats.join(", "));
  }
  parts.push("hex "+(values.length?hexText(values):"(empty)"));
  return parts.join(" · ");
}
function materialOwnersLabel(materials){
  const shown=materials.slice(0,4).map(m=>"Material "+m);
  if(materials.length>4)shown.push("+"+(materials.length-4)+" more");
  return shown.join(", ");
}
function renderMaterialParams(groups,bindings,materialCount){
  const panel=$("params-panel"),list=$("params-list"),note=$("params-note"),help=$("params-help");
  list.replaceChildren();note.textContent="";
  if(!groups?.length){panel.hidden=true;return;}
  panel.hidden=false;
  const total=groups.reduce((n,g)=>n+g.params.length,0);
  const materialGroups=materialGroupMap(bindings,{materialCount,groupCount:groups.length});
  const groupMaterials=groupMaterialMap(materialGroups);
  const verified=!!materialGroups?.size;
  help.textContent=verified
    ? "Read-only table from the model's material parameter section. Each group is labelled with the material bound to it by the verified submesh binding; the parameter meanings are unknown."
    : "Read-only table from the model's material parameter section. Group order follows the material index, but that association is inferred and the parameter meanings are unknown.";
  $("params-summary").textContent=fmt(groups.length)+" group"+(groups.length===1?"":"s")+" · "+
    fmt(total)+" parameter"+(total===1?"":"s")+" · read-only · "+(verified?"verified binding":"association inferred");
  let shown=0;
  for(const [index,group] of groups.slice(0,PARAM_GROUP_LIMIT).entries()){
    const card=node("section",undefined,"param-group");
    const head=node("h4",undefined,"param-head");
    if(verified){
      const owners=groupMaterials.get(index)??[];
      const ambiguous=owners.find(m=>(materialGroups.get(m)?.length??0)>1);
      head.append(node("span",owners.length?materialOwnersLabel(owners):"Unbound group "+index,"param-material"),
        node("span",ambiguous===undefined?"verified binding":"ambiguous · "+materialGroups.get(ambiguous).length+" groups",
          ambiguous===undefined?"param-verified":"param-inferred"));
      if(ambiguous!==undefined)head.title="Material "+ambiguous+" is bound to parameter groups "+materialGroups.get(ambiguous).join(", ")+".";
    }else{
      head.append(node("span","Material "+index,"param-material"),node("span","association inferred","param-inferred"));
    }
    card.append(head);
    const rows=group.params.slice(0,Math.max(0,PARAM_ROW_LIMIT-shown));
    for(const param of rows){
      const row=node("div",undefined,"param-row");
      row.append(node("span",param.name,"param-name"),
        node("span","0x"+param.typeTag.toString(16).padStart(8,"0"),"param-type"),
        node("span",paramValueText(param.values,param.unknown08),"param-values"));
      card.append(row);shown++;
    }
    if(!group.params.length)card.append(node("p","No parameters in this group.","field-note"));
    else if(rows.length<group.params.length)card.append(node("p","Remaining parameters in this group are not shown.","field-note"));
    list.append(card);
  }
  if(groups.length>PARAM_GROUP_LIMIT||total>PARAM_ROW_LIMIT)
    note.textContent="Showing the first "+fmt(Math.min(groups.length,PARAM_GROUP_LIMIT))+" of "+fmt(groups.length)+
      " groups and "+fmt(shown)+" of "+fmt(total)+" parameters. The rest of the table is not displayed.";
}

// ---- Sampler approximation policy ----
// No sampler state is recoverable from the static assets, so the preview uses
// versioned viewer defaults by texture role (see sampler-policy.js). The
// evidence table keeps Decoded, Attributed and Reconstructed claims separate;
// there is no single overall confidence score.
const SAMPLER_MATERIAL_LIMIT=64;
let samplerOverrides=new Map(),samplerRoles=new Map(),samplerMaterialCount=0,samplerPolicyModel=null;
// A material can own several stages (diffuse, normal, mask ...). The texture
// the viewer actually assigns is the first diffuse stage (assignableTargets),
// otherwise a lone stage; several non-diffuse stages leave the role Unknown
// instead of treating the material's own stage set as conflicting evidence.
function assignedStageType(stages){
  const list=stages??[],diffuse=list.find(stage=>stage.type===1);
  if(diffuse)return diffuse.type;
  return list.length===1?list[0].type:null;
}
// Index stages and parameter names once per model so the inspector stays
// linear in the file size instead of rescanning for every material.
function samplerRoleMap(model){
  const roles=new Map(),count=Number.isSafeInteger(model?.materialCount)?model.materialCount:0;
  const stagesByMaterial=new Map();
  for(const stage of model?.textureStages??[]){
    if(!Number.isSafeInteger(stage?.material))continue;
    const list=stagesByMaterial.get(stage.material);
    if(list)list.push(stage);else stagesByMaterial.set(stage.material,[stage]);
  }
  const groups=model?.materialParams,bindings=model?.materialBindings;
  const groupsByMaterial=Array.isArray(groups)&&groups.length&&Array.isArray(bindings)&&bindings.length
    ?materialGroupMap(bindings,{materialCount:model.materialCount,groupCount:groups.length}):new Map();
  // Classify each parameter group once: many materials share a group, and
  // copying every name per material was quadratic.
  const groupRoles=new Map();
  for(let group=0;group<(Array.isArray(groups)?groups.length:0);group++){
    const names=[];
    for(const param of groups[group]?.params??[]){const name=param?.name;if(name)names.push(name);}
    if(names.length)groupRoles.set(group,classifyMaterialRole({parameterNames:names}));
  }
  // Stage-type evidence is cached too; there are only a handful of types.
  const stageRoles=new Map();
  const stageEvidence=type=>{
    const key=type===null?"none":type;
    if(!stageRoles.has(key))stageRoles.set(key,classifyMaterialRole({stageTypes:type===null?[]:[type]}));
    return stageRoles.get(key);
  };
  for(let material=0;material<count;material++){
    const stage=stageEvidence(assignedStageType(stagesByMaterial.get(material)));
    if(stage.role!==ROLES.UNKNOWN){roles.set(material,stage);continue;}
    const parameter=mergeRoleClassifications((groupsByMaterial.get(material)??[]).map(group=>groupRoles.get(group)));
    roles.set(material,parameter.role!==ROLES.UNKNOWN?parameter:stage);
  }
  return roles;
}
function updateSamplerPolicyLine(){
  const count=samplerOverrides.size;
  $("sampler-policy-line").textContent="Active preview policy v"+SAMPLER_POLICY_VERSION+" · "+
    (count?count+" manual override"+(count===1?"":"s"):"viewer defaults")+" · "+UNKNOWN_ENGINE_STATE;
}
function applySamplerOverrides(){
  viewport?.setSamplerOverrides(samplerOverrides);
  renderSamplerRows();
  updateSamplerPolicyLine();
}
function setSamplerOverride(material,key,value){
  const current={...(samplerOverrides.get(material)??{})};
  if(value)current[key]=value;else delete current[key];
  if(current.filter||current.address)samplerOverrides.set(material,current);else samplerOverrides.delete(material);
  applySamplerOverrides();
}
function restoreSamplerDefaults(material){
  if(material===undefined)samplerOverrides.clear();else samplerOverrides.delete(material);
  applySamplerOverrides();
}
function renderSamplerEvidence(){
  const host=$("sampler-evidence-rows");if(!host)return;
  host.replaceChildren();
  for(const row of MATERIAL_EVIDENCE_ROWS){
    const tr=node("tr");
    tr.append(node("th",row.layer+" · "+row.label),node("td",row.status+(row.detail?" · "+row.detail:"")));
    host.append(tr);
  }
}
// The role the renderer actually uses for this material: an uploaded
// per-material texture role, else the manual preview, else the fallback
// preview texture, else nothing bound (Unknown -> the viewer fallback). The
// model's stage list alone is not evidence once a texture is or is not bound.
function boundSamplerInfo(material){
  const assigned=autoMaterialRoles?.get(material);
  if(assigned)return {role:assigned,source:"assigned texture"};
  const manual=currentSurfaceRole();
  if(manual)return {role:manual,source:"manual preview"};
  if(surface)return {role:surfaceRole??ROLES.UNKNOWN,source:"fallback preview texture"};
  return {role:ROLES.UNKNOWN,source:"no texture bound"};
}
function renderSamplerRows(){
  const host=$("sampler-list");if(!host)return;
  host.replaceChildren();
  for(let material=0;material<Math.min(samplerMaterialCount,SAMPLER_MATERIAL_LIMIT);material++){
    const info=boundSamplerInfo(material);
    const override=samplerOverrides.get(material)??{};
    const state=resolveSamplerPolicy(info.role,override,{mipmaps:false});
    const row=node("div",undefined,"sampler-row");
    row.append(node("span","Material "+material+" · "+roleLabel(info.role)+" ("+info.source+")","sampler-material"));
    const filter=node("select");filter.setAttribute("aria-label","Material "+material+" filter");
    for(const [value,label] of [["","Viewer default"],["linear","Linear"],["linear-mipmapped","Linear mipmapped"],["nearest","Nearest"]])filter.append(option(value,label));
    filter.value=override.filter??"";
    filter.addEventListener("change",()=>setSamplerOverride(material,"filter",filter.value));
    const address=node("select");address.setAttribute("aria-label","Material "+material+" address mode");
    for(const [value,label] of [["","Viewer default"],["repeat","Repeat"],["clamp","Clamp"],["mirror","Mirror"]])address.append(option(value,label));
    address.value=override.address??"";
    address.addEventListener("change",()=>setSamplerOverride(material,"address",address.value));
    const filterField=node("label",undefined,"sampler-field");
    filterField.append(node("span","Filter"),filter);
    const addressField=node("label",undefined,"sampler-field");
    addressField.append(node("span","Address"),address);
    const restore=node("button","Restore viewer defaults","secondary");restore.type="button";
    restore.addEventListener("click",()=>restoreSamplerDefaults(material));
    row.append(filterField,addressField,node("span","Effective: "+policySummary(state),"sampler-effective"),restore);
    host.append(row);
  }
  if(samplerMaterialCount>SAMPLER_MATERIAL_LIMIT)
    host.append(node("p","Showing the first "+SAMPLER_MATERIAL_LIMIT+" of "+samplerMaterialCount+" materials. Overrides are per material.","field-note"));
}
function renderSamplerPolicy(model){
  // Keep manual overrides while the same model is shown again (tab switches,
  // re-renders); a different model starts from the viewer defaults.
  if(model!==samplerPolicyModel){samplerPolicyModel=model;samplerOverrides=new Map();recordMaterialAssignment(null,new Map());}
  samplerRoles=samplerRoleMap(model);
  samplerMaterialCount=Number.isSafeInteger(model?.materialCount)?model.materialCount:0;
  const panel=$("sampler-panel");
  if(panel)panel.hidden=!samplerMaterialCount;
  if(!samplerMaterialCount){viewport?.setSamplerOverrides(samplerOverrides);return;}
  renderSamplerEvidence();renderSamplerRows();updateSamplerPolicyLine();
  viewport?.setSamplerOverrides(samplerOverrides);
  const roles=new Map();
  for(const [material,info] of samplerRoles)if(info.role!==ROLES.UNKNOWN)roles.set(material,info.role);
  viewport?.setMaterialRoles(roles);
}
// ---- end Sampler approximation policy ----
const CLOTH_COLL_LIST_LIMIT=200;
const CLOTH_RECONSTRUCT_BASE=100000;
// Rest-pose reconstruction of the listed NUN cloth submeshes. Returns null
// when there is nothing to reconstruct; otherwise one result per cloth
// submesh with explicit labels (the evidence is in cloth-reconstruct.js).
function clothReconstruction(model,enabled){
  if(!model?.clothSubmeshes?.length||!model.nuno)return null;
  const {entries,complete}=clothControlPointEntries(model.nuno);
  if(!entries.length&&complete)return null;
  const worlds=enabled&&model.skeleton?computeWorlds(model.skeleton.joints):null;
  const results=[];
  for(const mesh of model.clothSubmeshes){
    const entryIndex=Number.isInteger(mesh.externalID)&&mesh.externalID!==0xffffffff?mesh.externalID%10000:null;
    const entry=entryIndex===null?null:entries[entryIndex];
    if(!entry){
      results.push({mesh,ok:false,reason:entryIndex===null?"no mesh external id":"no cloth entry "+fmt(entryIndex+1)+" (the chunk has "+fmt(entries.length)+")"});
      continue;
    }
    if(!mesh.cloth||!entry.controlPoints.length){
      results.push({mesh,ok:false,reason:mesh.cloth?"no control points":"no reconstruction streams"});
      continue;
    }
    if(!enabled){
      results.push({mesh,entryIndex,available:true});
      continue;
    }
    const parentMatrix=entry.parentLocal!==null&&worlds?worlds[entry.parentLocal]:null;
    const result=reconstructClothMesh(mesh,entry,{parentMatrix});
    results.push({mesh,available:true,entryIndex,parentLocal:entry.parentLocal,anchored:!!parentMatrix,ok:!!result.positions,...result});
  }
  return {results,enabled,complete};
}
// Drawable records for the reconstructed surfaces. They are ordinary mesh
// records with skin null, so they never enter the export paths (which read
// model.submeshes) and never animate: rest pose only.
function reconstructedClothMeshes(reconstruction){
  const out=[];
  for(const result of reconstruction?.results??[]){
    if(!result.ok)continue;
    const mesh=result.mesh;
    out.push({index:CLOTH_RECONSTRUCT_BASE+mesh.index,label:"Cloth "+mesh.index+" (reconstructed)",
      positions:result.positions,normals:computeNormals(result.positions,mesh.indices),
      uvs:mesh.uvs,indices:mesh.indices,hasUV:mesh.hasUV,material:mesh.material,
      paletteIndex:mesh.paletteIndex,meshType:1,skin:null,reconstructed:true,sourceIndex:mesh.index});
  }
  return out;
}
// COLL and NUNO listing panels. Every field the survey did not verify keeps an
// explicit Unknown label; the tables are read-only.
function renderClothPanels(coll,nuno,clothSubmeshes,rawCloth=false,reconstruction=null){
  $("coll-panel").hidden=!coll;
  $("nuno-panel").hidden=!nuno;
  // NUN cloth submeshes carry solver reconstruction streams instead of plain
  // vertex positions, so they are listed as unresolved attachments rather than
  // drawn at the model origin. The mesh-kind split is measured (see formats.js).
  const clothMeshes=clothSubmeshes??[];
  $("cloth-mesh-panel").hidden=!clothMeshes.length;
  if(clothMeshes.length){
    const verts=clothMeshes.reduce((n,mesh)=>n+mesh.positions.length/3,0);
    const tris=clothMeshes.reduce((n,mesh)=>n+mesh.indices.length/3,0);
    const resultOf=new Map((reconstruction?.results??[]).map(result=>[result.mesh.index,result]));
    const reconstructed=[...resultOf.values()].filter(result=>reconstruction.enabled?result.ok:result.available).length;
    const drawn=reconstructed&&reconstruction.enabled;
    const preview=rawCloth&&!drawn&&!!$("cloth-mesh-overlay")?.checked;
    $("cloth-mesh-summary").textContent=fmt(clothMeshes.length)+" submesh"+(clothMeshes.length===1?"":"es")+
      " · "+fmt(verts)+" vertices · "+fmt(tris)+" triangles · NUN mesh kind 1 · "+
      (reconstructed?(drawn?fmt(reconstructed)+" reconstructed (approximate rest pose), "+fmt(clothMeshes.length-reconstructed)+" unresolved":"reconstruction available for "+fmt(reconstructed)+" of "+fmt(clothMeshes.length)+" (toggle Cloth surface)"):"attachment unresolved")+
      (preview?" · raw streams previewed (not model geometry)":drawn?"":" · not drawn");
    const tbody=$("cloth-mesh-rows");tbody.replaceChildren();
    for(const mesh of clothMeshes.slice(0,CLOTH_COLL_LIST_LIMIT)){
      const tr=node("tr"),result=resultOf.get(mesh.index);
      tr.append(node("td","Submesh "+mesh.index),node("td",fmt(mesh.positions.length/3)),
        node("td",fmt(mesh.indices.length/3)),
        node("td",result?.available&&!reconstruction.enabled?
          "Reconstruction available for entry "+fmt(result.entryIndex+1):
          result?.ok?
          "Reconstructed (approximate) · entry "+fmt(result.entryIndex+1)+" · parent joint "+(result.parentLocal??"none")+(result.anchored?"":" (no parent transform)")+" · rest pose":
          "Unresolved · solver-driven geometry (Strongly supported)"+(result?.reason?" · "+result.reason:"")+"; ordinary skinning "+(mesh.skin?"present but not valid for this layout":"absent")));
      tbody.append(tr);
    }
    if(clothMeshes.length>CLOTH_COLL_LIST_LIMIT)
      tbody.append(emptyRow(4,"Showing the first "+fmt(CLOTH_COLL_LIST_LIMIT)+" of "+fmt(clothMeshes.length)+" rows."));
    // Evidence rows for the approximate reconstruction: every claim keeps its
    // label, and the viewer-defined parts are named as such.
    const evidence=$("cloth-reconstruct-evidence");
    evidence.replaceChildren();
    if(reconstruction){
      evidence.append(node("p","Cloth surface reconstruction evidence (rest pose, approximate):","field-note"));
      for(const row of CLOTH_RECONSTRUCTION_EVIDENCE){
        const line=node("p",undefined,"field-note");
        line.append(node("strong",row.label+": "),document.createTextNode(row.value));
        evidence.append(line);
      }
      if(!reconstruction.complete)
        evidence.append(node("p","Some NUNO sub-sections could not be parsed, so the control-point list is incomplete and entries may be missing.","field-note"));
    }
  }
  if(coll){
    const usages=new Set(coll.sets.map(set=>set.usage));
    const colours=new Set(), unknownWords=new Set();
    for(const set of coll.sets)for(const primitive of set.primitives){colours.add(primitive.color);if(primitive.unknown)unknownWords.add(primitive.unknown>>>0);}
    $("coll-summary").textContent=fmt(coll.setCount)+" set"+(coll.setCount===1?"":"s")+" · "+
      fmt(coll.primitiveCount)+" primitive"+(coll.primitiveCount===1?"":"s")+" · "+
      fmt(usages.size)+" usage value"+(usages.size===1?"":"s")+" · "+
      fmt(coll.bones.resolved)+" / "+fmt(coll.primitiveCount)+" bone references resolved · "+
      "header unknown 0x"+coll.unknown1.toString(16)+" · colour "+[...colours].slice(0,8).map(x=>"0x"+x.toString(16).padStart(8,"0")).join("/")+(colours.size>8?" … ("+fmt(colours.size)+" values)":"")+
      (unknownWords.size?" · primitive unknown "+[...unknownWords].slice(0,8).map(x=>"0x"+x.toString(16)).join("/")+(unknownWords.size>8?" … ("+fmt(unknownWords.size)+" values)":""):"")+
      " (meanings Unknown)";
    const tbody=$("coll-rows");tbody.replaceChildren();
    const rows=collRows(coll);
    for(const row of rows.slice(0,CLOTH_COLL_LIST_LIMIT)){
      const tr=node("tr");
      tr.append(node("td",row.scope+(row.summary?" · "+row.summary:"")),node("td",String(row.usage)),
        node("td",fmt(row.primitives)),node("td",row.types),node("td",row.bones));
      tbody.append(tr);
    }
    if(!rows.length)tbody.append(emptyRow(5,"This COLL chunk has no sets."));
    else if(rows.length>CLOTH_COLL_LIST_LIMIT)tbody.append(emptyRow(5,"Showing the first "+fmt(CLOTH_COLL_LIST_LIMIT)+" of "+fmt(rows.length)+" rows."));
  }
  if(nuno){
    $("nuno-summary").textContent=fmt(nuno.sectionCount)+" section"+(nuno.sectionCount===1?"":"s")+" · "+
      fmt(nuno.controlPointCount)+" control point"+(nuno.controlPointCount===1?"":"s")+" · "+
      fmt(nuno.gridCount)+" cloth grid"+(nuno.gridCount===1?"":"s")+" ("+fmt(nuno.gridNodeCount)+" nodes, "+fmt(nuno.gridEdgeCount)+" edges) · "+
      fmt(nuno.distanceLimitCount)+" point-pair distance limit"+(nuno.distanceLimitCount===1?"":"s")+" · version "+nuno.version;
    const tbody=$("nuno-rows");tbody.replaceChildren();
    const rows=nunoRows(nuno);
    let lastScope=null;
    for(const row of rows.slice(0,CLOTH_COLL_LIST_LIMIT)){
      if(row.scope!==lastScope){
        const tr=node("tr"),head=node("td",row.scope,"bind-more");
        head.colSpan=2;tr.append(head);tbody.append(tr);lastScope=row.scope;
      }
      const tr=node("tr");
      tr.append(node("td",row.field),node("td",row.value));
      tbody.append(tr);
    }
    if(!rows.length)tbody.append(emptyRow(2,"No NUNO sections in this chunk."));
    else if(rows.length>CLOTH_COLL_LIST_LIMIT)tbody.append(emptyRow(2,"Showing the first "+fmt(CLOTH_COLL_LIST_LIMIT)+" of "+fmt(rows.length)+" rows."));
  }
  updateResearchFieldCounts();
}
function emptyRow(columns,text){
  const row=node("tr"),cell=node("td",text,"bind-more");
  cell.colSpan=columns;row.append(cell);
  return row;
}
// ---- T2a cloth dynamics approximation -------------------------------------
// A viewer-defined XPBD preview over the decoded NUNO5 grid topology. Every
// control is a viewer default; no stored parameter word feeds the solver, and
// the simulated state lives only in line overlays (never in meshes or export
// paths). See verification/cloth-preview-feasibility-2026-12-20.md.
let clothDynamics=null;
const complianceFromSlider=value=>value<=0?0:Math.pow(10,(value/100)*5-8);
const complianceText=value=>value===0?"0 (rigid)":value.toExponential(1);
function clothEntryLabel(entry,index){
  const grid=entry.grid;
  return "Grid "+(index+1)+" · "+grid.width+"×"+grid.rows+" · "+fmt(grid.nodeCount)+" nodes · "+
    (grid.pinnedRows===null?"pinned rows Unknown":fmt(grid.pinnedRows)+" pinned row"+(grid.pinnedRows===1?"":"s")+" (Hypothesis)");
}
function stopClothDynamics(){
  const state=clothDynamics;
  if(!state)return;
  state.playing=false;
  if(state.request)cancelAnimationFrame(state.request);
  state.request=0;state.last=0;
}
function clearClothDynamics(){
  stopClothDynamics();
  clothDynamics=null;
  viewport?.clearClothDynamics();
  $("dynamics-section").hidden=true;$("dynamics-panel").hidden=true;
  $("dynamics-overlay").checked=false;$("approx-badge").hidden=true;
  $("dynamics-grid").replaceChildren();
  $("dynamics-labels").replaceChildren();
  $("dynamics-evidence").replaceChildren();$("dynamics-raw-rows").replaceChildren();
  $("dynamics-record-rows").replaceChildren();
  $("dynamics-records-summary").textContent="";
  $("dynamics-records-note").replaceChildren();
  $("dynamics-distance-rows").replaceChildren();
  $("dynamics-distances-summary").textContent="";
  $("dynamics-distances-note").replaceChildren();
  $("dynamics-shear").checked=false;$("dynamics-bend").checked=false;$("dynamics-tethers").checked=false;
  $("dynamics-collision").checked=false;
  $("dynamics-collision-summary").textContent="";
  $("dynamics-collision-note").replaceChildren();
  $("dynamics-anchoring").value="static";
  $("dynamics-anchoring-note").textContent="";
  $("dynamics-status").textContent="";
  $("dynamics-all-grids").checked=false;
}
function currentClothEntry(){return clothDynamics?.entries[clothDynamics.index]??null;}
function setupClothDynamics(nuno,coll=null){
  clearClothDynamics();
  const entries=clothGridEntries(nuno);
  $("dynamics-section").hidden=!entries.length;
  if(!entries.length)return;
  clothDynamics={entries,index:0,sim:null,playing:false,request:0,last:0,allGrids:false,solverMs:0,
    edgeBuffer:new Float32Array(0),pinBuffer:new Float32Array(0),colliderData:collColliderShapes(coll)};
  $("dynamics-grid").replaceChildren(...entries.map((entry,index)=>option(index,clothEntryLabel(entry,index))));
  $("dynamics-grid").value="0";
  $("dynamics-labels").replaceChildren(...CLOTH_LABEL_LINES.map(line=>node("p",line,"field-note")));
  $("dynamics-evidence").replaceChildren(...CLOTH_EVIDENCE.map(row=>{
    const tr=node("tr");
    tr.append(node("td",row.label),node("td",row.value));
    return tr;
  }));
  buildClothSim();
  syncClothParameterLabels();
}
function buildClothSim(){
  const state=clothDynamics;
  if(!state)return;
  const entry=currentClothEntry();
  if(!entry){state.sim=null;return;}
  const sim=new ClothSim(entry.grid,{
    gravity:Number($("dynamics-gravity").value),
    compliance:complianceFromSlider(Number($("dynamics-compliance").value)),
    dampingHalfLife:Number($("dynamics-damping").value),
    substeps:Number($("dynamics-substeps").value),
    iterations:Number($("dynamics-iterations").value)
  });
  sim.setPinRows($("dynamics-pins").checked);
  sim.setShearEnabled($("dynamics-shear").checked);
  sim.setBendEnabled($("dynamics-bend").checked);
  sim.setTethersEnabled($("dynamics-tethers").checked);
  if(state.colliderData?.shapes.length)sim.setColliders(state.colliderData.shapes);
  try{sim.setCollisionEnabled($("dynamics-collision").checked);}
  catch(error){$("dynamics-collision").checked=false;sim.setCollisionEnabled(false);notice(error.message);}
  state.sim=sim;state.solverMs=0;state.anchorMode=null;
  state.edgeBuffer=new Float32Array(sim.edgeCount*6);
  state.pinBuffer=new Float32Array(sim.pinVertexCapacity*3);
  bindClothOverlayBuffers();
  updateClothAnchoring();
  updateClothOverlays();
  renderClothRaw(entry);
  renderClothRecords(entry);
  renderClothDistances(entry);
  renderDerivedConstraints();
  renderClothCollision();
  syncClothAnchoringNote();
  syncClothControls();
}
function bindClothOverlayBuffers(){
  const state=clothDynamics,sim=state?.sim;
  if(!state||!viewport)return;
  viewport.setDynamicLineOverlay("dynamics",sim?sim.edgeVertexCapacity:0);
  viewport.setDynamicLineOverlay("clothPins",sim?sim.pinVertexCapacity:0);
}
function renderClothRaw(entry){
  const rows=$("dynamics-raw-rows"),data=rawSolverRows(entry?.sub);
  rows.replaceChildren();
  for(const row of data){
    const tr=node("tr");
    tr.append(node("td","0x"+row.offset.toString(16)),node("td",row.raw),node("td",row.f32),node("td",row.u32),node("td",row.meaning));
    rows.append(tr);
  }
  if(!data.length)rows.append(emptyRow(5,"No raw words available for this sub-section."));
}
// C2 anchoring: static pins by default, or pins following the grid's
// stored parent bone through B(t) B(0)^-1. The parent joint comes from the
// Verified G1MS mapping; the pose comes from the viewport's current worlds.
function currentAnchorMode(){
  const value=$("dynamics-anchoring").value;
  return ANCHOR_MODES.some(mode=>mode.id===value)?value:"static";
}
function syncClothAnchoringNote(){
  let info;
  try{info=anchorMode(currentAnchorMode());}catch{return;}
  $("dynamics-anchoring-note").textContent="Anchoring: "+info.label+" · "+info.evidence+". "+info.note+
    (info.id==="parent"&&clothDynamics?.anchorAvailable===false?" Parent bone unavailable for this grid.":"");
}
function updateClothAnchoring({teleportLimit=4}={}){
  const state=clothDynamics,sim=state?.sim;
  if(!state||!sim)return;
  const mode=currentAnchorMode();
  if(state.anchorMode!==mode){
    try{sim.setAnchorMode(mode);state.anchorMode=mode;}
    catch(error){notice(error.message);return;}
  }
  const setAvailable=available=>{
    if(state.anchorAvailable===available)return;
    state.anchorAvailable=available;
    if(!available)stopClothDynamics();
    syncClothAnchoringNote();syncClothControls();
  };
  if(mode!=="parent"){setAvailable(true);return;}
  const parent=currentClothEntry()?.grid?.parentLocal;
  const bindWorld=parent!==null&&parent!==undefined?viewport?.bindWorlds?.[parent]:null;
  const world=parent!==null&&parent!==undefined?viewport?.skinWorlds?.[parent]:null;
  if(!bindWorld||!world){sim.clearParentAnchorMatrix();setAvailable(false);return;}
  try{sim.setParentAnchorMatrix(parentAnchorMatrix(bindWorld,world));}
  catch(error){sim.clearParentAnchorMatrix();setAvailable(false);notice(error.message);return;}
  setAvailable(true);
  const result=sim.updateAnchorTargets({teleportLimit});
  if(result.teleported)notice("Anchor jump detected: the cloth preview paused. Reset, then play again.");
}
// Read-only per-node record table with its evidence labels. The records never
// feed the solver: their index space is Unknown.
function renderClothRecords(entry){
  const summary=$("dynamics-records-summary"),note=$("dynamics-records-note"),rows=$("dynamics-record-rows");
  const grid=entry?.grid;
  summary.textContent=perNodeRecordSummary(grid);
  note.replaceChildren(...PER_NODE_EVIDENCE.map(row=>node("p",row.label+" - "+row.value,"field-note")));
  rows.replaceChildren();
  const data=perNodeRecordRows(grid);
  for(const row of data.rows){
    const tr=node("tr");
    tr.append(node("td",String(row.node)+(row.pinned?" · pin":"")),
      node("td",row.weights.map(w=>w.toFixed(3)).join(" ")),
      node("td",String(row.count)),
      node("td",row.indices.join(" ")));
    rows.append(tr);
  }
  if(!data.rows.length)rows.append(emptyRow(4,"No per-node records decoded for this grid."));
  else if(data.total>data.shown)rows.append(emptyRow(4,"Showing the first "+fmt(data.shown)+" of "+fmt(data.total)+" records."));
}
// C3: the stored distance records are read-only inspected data. The optional
// tether mode reuses them as a geometric upper bound; the table never becomes
// an editable control.
function renderClothDistances(entry){
  const grid=entry?.grid,summary=$("dynamics-distances-summary"),note=$("dynamics-distances-note"),rows=$("dynamics-distance-rows");
  const records=grid?.distance??null;
  rows.replaceChildren();note.replaceChildren();
  if(!records){summary.textContent="No stored distance records decoded for this grid.";return;}
  const scale=gridMedianRestLength(grid);
  summary.textContent=fmt(records.count)+" records · {node, anchor, d} · d = rest geodesic (Strongly supported) · per-run scale factor Unknown and not applied";
  note.append(node("p","The optional tether mode enforces |x_node - x_anchor| <= d. With fully inextensible edges and an anchor-connected graph the bound already follows from the triangle inequality at rest, so it only matters under finite iterations, compliance and numerical error. d is a stored length, never a stiffness.","field-note"));
  const limit=Math.min(records.count,64);
  for(let k=0;k<limit;k++){
    const tr=node("tr");
    tr.append(node("td",String(k)),node("td",String(records.node[k])),node("td",String(records.anchor[k])),
      node("td",shortNumber(records.d[k])),node("td",shortNumber(records.d[k]/scale)));
    rows.append(tr);
  }
  if(records.count>limit)rows.append(emptyRow(5,"Showing the first "+fmt(limit)+" of "+fmt(records.count)+" records."));
}
// C3: the three optional constraints are Viewer-defined toggles, disabled by
// default; this note states what each one is and is not.
function renderDerivedConstraints(){
  $("dynamics-derived-note").replaceChildren(...DERIVED_CONSTRAINTS.map(row=>
    node("p",row.label+" - "+row.evidence+". "+row.note,"field-note")));
}
// C4: the optional collision mode. COLL placement is Strongly supported; the
// response is Viewer-defined and the NUNO3 pair records are never colliders.
function renderClothCollision(){
  const data=clothDynamics?.colliderData;
  const shapes=data?.shapes??[];
  const spheres=shapes.filter(shape=>shape.type==="sphere").length,capsules=shapes.length-spheres;
  $("dynamics-collision-summary").textContent=shapes.length
    ? fmt(spheres)+" sphere"+(spheres===1?"":"s")+" · "+fmt(capsules)+" capsule"+(capsules===1?"":"s")+
      " · skipped: "+fmt(data.unresolved)+" unresolved bone, "+fmt(data.unsupported)+" unsupported shape family"
    : "No COLL sphere or capsule primitive is available for this model.";
  $("dynamics-collision-note").replaceChildren(
    node("p",COLLISION_EVIDENCE.label+" - "+COLLISION_EVIDENCE.evidence+". "+COLLISION_EVIDENCE.note,"field-note"));
}
function updateClothOverlays(){
  const state=clothDynamics;
  if(!state||!viewport||state.allGrids)return;
  const sim=state.sim;
  if(!sim)return;
  sim.fillEdgeSegments(state.edgeBuffer);
  viewport.updateDynamicLineOverlay("dynamics",state.edgeBuffer);
  const vertices=sim.fillPinSegments(state.pinBuffer);
  viewport.updateDynamicLineOverlay("clothPins",vertices?state.pinBuffer.subarray(0,vertices*3):state.pinBuffer.subarray(0,0));
}
function setAllClothGrids(on){
  const state=clothDynamics;
  if(!state)return;
  stopClothDynamics();
  state.allGrids=!!on;
  $("dynamics-all-grids").checked=state.allGrids;
  if(state.allGrids){
    const parts=state.entries.map(entry=>restOverlaySegments(entry.grid));
    const edgeVertices=parts.reduce((sum,part)=>sum+part.edgeVertices,0);
    const pinVertices=parts.reduce((sum,part)=>sum+part.pinVertices,0);
    viewport?.setDynamicLineOverlay("dynamics",edgeVertices);
    viewport?.setDynamicLineOverlay("clothPins",pinVertices);
    const edges=new Float32Array(edgeVertices*3),pins=new Float32Array(pinVertices*3);
    let e=0,p=0;
    for(const part of parts){edges.set(part.edges,e);e+=part.edges.length;pins.set(part.pins,p);p+=part.pins.length;}
    viewport?.updateDynamicLineOverlay("dynamics",edges);
    viewport?.updateDynamicLineOverlay("clothPins",pins);
  }else{
    bindClothOverlayBuffers();
    updateClothOverlays();
    renderClothRaw(currentClothEntry());
  }
  syncClothControls();
}
function toggleClothPlay(){
  const state=clothDynamics;
  if(!state)return;
  if(state.playing){stopClothDynamics();syncClothControls();return;}
  const sim=state.sim;
  if(!sim||state.allGrids||state.anchorAvailable===false)return;
  if(sim.status==="stopped-nonfinite"||sim.status==="paused-teleport")return;
  state.last=0;state.playing=true;
  syncClothControls();
  state.request=requestAnimationFrame(tickCloth);
}
function resetClothDynamics(){
  stopClothDynamics();
  // Refresh the parent transform before resetting the whole grid into its frame.
  updateClothAnchoring({teleportLimit:Infinity});
  clothDynamics?.sim?.reset();
  if(clothDynamics)clothDynamics.solverMs=0;
  updateClothOverlays();syncClothControls();
}
function tickCloth(now){
  const state=clothDynamics;
  if(!state?.playing)return;
  state.request=0;
  const sim=state.sim;
  if(!sim||state.allGrids){stopClothDynamics();syncClothControls();return;}
  const elapsed=state.last?Math.min((now-state.last)/1000,1):0;
  state.last=now;
  const started=performance.now();
  updateClothAnchoring();
  sim.advance(elapsed);
  state.solverMs=performance.now()-started;
  updateClothOverlays();
  viewport?.request();
  syncClothControls();
  if(sim.status==="stopped-nonfinite"||sim.status==="paused-teleport"){stopClothDynamics();syncClothControls();return;}
  state.request=requestAnimationFrame(tickCloth);
}
function syncClothParameterLabels(){
  $("dynamics-gravity-label").textContent="Gravity (viewer units) "+Number($("dynamics-gravity").value).toFixed(2);
  $("dynamics-compliance-label").textContent="Compliance "+complianceText(complianceFromSlider(Number($("dynamics-compliance").value)));
  $("dynamics-damping-label").textContent="Velocity half-life "+Number($("dynamics-damping").value).toFixed(2)+" s";
  $("dynamics-substeps-label").textContent="Substeps per update "+$("dynamics-substeps").value;
  $("dynamics-iterations-label").textContent="Constraint iterations "+$("dynamics-iterations").value;
}
function syncClothControls(){
  const state=clothDynamics,sim=state?.sim,on=$("dynamics-overlay").checked,all=!!state?.allGrids;
  const unusable=!sim||all||state?.anchorAvailable===false||sim.status==="stopped-nonfinite"||sim.status==="paused-teleport";
  $("dynamics-play").disabled=!on||unusable;
  $("dynamics-play").textContent=state?.playing?"Pause":"Play";
  $("dynamics-play").setAttribute("aria-pressed",String(!!state?.playing));
  $("dynamics-reset").disabled=!on||!sim;
  $("dynamics-grid").disabled=!on||all||!state?.entries.length;
  for(const id of ["dynamics-anchoring","dynamics-all-grids","dynamics-gravity","dynamics-compliance","dynamics-damping","dynamics-pins","dynamics-substeps","dynamics-iterations","dynamics-shear","dynamics-bend","dynamics-tethers","dynamics-collision"])
    $(id).disabled=!on||!state?.entries.length||(all&&id!=="dynamics-all-grids");
  if(!state?.colliderData?.shapes.length)$("dynamics-collision").disabled=true;
  $("approx-badge").hidden=!on;
  const status=$("dynamics-status");
  if(!state||!on){status.textContent="";return;}
  if(all){
    let nodes=0,edges=0;
    for(const entry of state.entries){nodes+=entry.grid.nodeCount;edges+=entry.grid.edgeCount;}
    status.textContent="All grids at rest · "+fmt(state.entries.length)+" grid"+(state.entries.length===1?"":"s")+" · "+fmt(nodes)+" nodes · "+fmt(edges)+" edges. Uncheck to simulate one grid.";
    return;
  }
  if(!sim){status.textContent="No grid selected.";return;}
  const label=sim.status==="rest"?"paused at rest":
    sim.status==="running"?(state.playing?"running":"paused"):
    sim.status==="paused-teleport"?"paused: anchor jump detected":
    sim.status==="stopped-nonfinite"?"stopped: non-finite positions":"paused";
  const strain=sim.strainStats(),counts=sim.constraintSummary();
  status.textContent="Grid "+(state.index+1)+" · "+fmt(sim.nodeCount)+" nodes · "+fmt(sim.edgeCount)+" edges · median rest length "+
    shortNumber(sim.scale)+" · "+label+(state.solverMs?" · solver "+state.solverMs.toFixed(1)+" ms":"")+
    " · constraints "+fmt(counts.structural)+(counts.shear?" + "+fmt(counts.shear)+" shear":"")+
    (counts.bend?" + "+fmt(counts.bend)+" bend":"")+(counts.tethers?" + "+fmt(counts.tethers)+" tethers":"")+
    (sim.collisionEnabled?" · colliders "+fmt(sim.colliderCount)+" · "+(sim.collisionContacts?fmt(sim.collisionContacts)+" contacts":"no contacts"):"")+
    " · max strain "+(strain.max*100).toFixed(2)+"%";
}
// Refresh only the displayed geometry. Keep pack navigation, motion,
// materials and the running solver intact when either cloth toggle changes.
function updateModelMeshes(item,vp,keepCamera){
  const model=item.data,meshes=model.submeshes;
  const rawCloth=!meshes.length&&!!model.clothSubmeshes?.length;
  // The reconstructed cloth surface is a labelled approximation, on by
  // default (MASTER request) and rest pose only; it is built from the NUNO
  // control points and the stored cloth streams (see cloth-reconstruct.js).
  const enabled=$("cloth-reconstruct-overlay").checked;
  const reconstruction=clothReconstruction(model,enabled);
  const reconstructed=enabled?reconstructedClothMeshes(reconstruction):[];
  // Raw solver-stream preview explicitly takes precedence over the
  // reconstructed surface (the two toggles are kept mutually exclusive).
  const clothPreview=rawCloth&&$("cloth-mesh-overlay").checked;
  const reconstructOn=!clothPreview&&!!reconstructed.length;
  const drawMeshes=reconstructOn?[...meshes,...reconstructed]:clothPreview?model.clothSubmeshes:meshes;
  const vert=meshes.reduce((n,m)=>n+m.positions.length/3,0),tri=meshes.reduce((n,m)=>n+m.indices.length/3,0);
  metrics([["Submeshes",fmt(meshes.length)],["Vertices",fmt(vert)],["Triangles",fmt(tri)],
    ...(model.clothSubmeshes?.length?[["Cloth solver meshes",fmt(model.clothSubmeshes.length)]]:[]),
    ...(rawCloth?[["Cloth stream preview",clothPreview?"on (raw solver streams)":"off"]]:[])]);
  const select=$("submesh");select.replaceChildren(option(-1,"All submeshes"));
  for(const m of drawMeshes)select.append(option(m.index,m.label??("Submesh "+m.index)));
  vp.setModel(drawMeshes,{demo:!!item.demo,keepCamera});
  vp.setRampIndices(materialRampIndices(model));
  select.value=String(vp.selected);
  const available=reconstruction?.results.some(result=>result.available);
  renderClothPanels(model.coll,model.nuno,model.clothSubmeshes,rawCloth,reconstruction);
  $("cloth-coll-controls").hidden=!model.coll&&!model.nuno&&!model.clothSubmeshes?.length;
  $("cloth-mesh-overlay").disabled=!rawCloth;
  $("cloth-mesh-overlay").title=rawCloth?"":"Only used when an asset has no ordinary geometry.";
  $("cloth-reconstruct-overlay").disabled=!available;
  $("cloth-reconstruct-overlay").title=available?"":"No cloth submesh of this asset could be reconstructed.";
  const invalidSkeleton=!item.demo&&model.skeleton&&!vp.skeleton;
  const previewWarnings=[...(model.warnings??[]),...(model.coll?.warnings??[]),...(model.nuno?.warnings??[])];
  if(previewWarnings.length)notice(previewWarnings.slice(0,3).join(" ") +(previewWarnings.length>3?" Additional warnings omitted.":""));
  if(!item.demo){
    const matches=matchCatalog(catalogEntries(),item.sha256);
    const labels=matches.length?" Catalog match: "+matches.map(e=>e.name+" ("+(e.status==="personal"?"personal label":"unverified reference")+")").join("; ")+".":"";
    const clothNote=model.clothSubmeshes?.length?(reconstructOn?
      fmt(reconstructed.length)+" of "+fmt(model.clothSubmeshes.length)+" cloth solver submesh"+(model.clothSubmeshes.length===1?"":"es")+" drawn as a reconstructed rest-pose approximation (control-point blend plus depth extrusion; the index base is Strongly supported, the formula is approximate). ":
      available&&!enabled&&!clothPreview?
      "Cloth surface reconstruction is available. Enable Cloth surface to preview the approximate rest pose. ":
      rawCloth?
      (clothPreview?
        "Only cloth solver submeshes are present; their raw solver streams are previewed and the NUN attachment is unresolved. ":
        "Only cloth solver submeshes are present; they are not drawn (enable Cloth solver streams to preview the raw data) and the NUN attachment is unresolved. "):
      fmt(model.clothSubmeshes.length)+" cloth solver submesh"+(model.clothSubmeshes.length===1?" is":"es are")+" listed but not drawn: the NUN attachment is unresolved. "):"";
    notice((previewWarnings.length?previewWarnings.slice(0,3).join(" ")+" ":"")+(invalidSkeleton?"Invalid bind pose. ":"")+clothNote+
      (meshes.length?(viewport?.skeleton ? "Bind-pose skinning preview. Load a motion to animate supported joints. " : "Static raw geometry preview. "):"")+
      "Cloth and material effects are not applied."+labels,"warning");
  }
}
// A different asset starts its research tables at the first row and column.
// A browser restores a hidden region's old offset when it is shown again, so
// each region is replaced by a fresh copy holding the same table.
function resetTechScroll(){
  for(const region of document.querySelectorAll(".tech-scroll")){
    const fresh=region.cloneNode();fresh.append(...region.childNodes);region.replaceWith(fresh);
  }
}
function syncModelExports(item=selected()){
  const pack=selected()?.kind==="model-pack";
  const available=!pack&&item?.kind==="model"&&!!item.data?.submeshes?.length;
  for(const id of ["obj-export","gltf-export","dae-export","fbx-export"])
    $(id).disabled=!available;
  const message=available?"Model exports are available for this selection.":!item?
    "Select a model to enable model exports.":pack?
    "Model exports require ordinary G1M geometry. G1MX packs are unsupported.":item.kind==="texture"?
    "Model exports require ordinary model geometry. Use Export PNG in the preview toolbar for this texture.":
    item?.kind==="model"?"This model has no ordinary geometry to export; cloth solver streams are unsupported.":
    "Model exports require ordinary G1M geometry. G1MX packs are unsupported.";
  $("model-export-availability").textContent=message;
}
function showModel(item,{keepCamera=false}={}){
  previewModelItem=item;
  if(!keepCamera)resetTechScroll();
  $("g1mx-entry-label").hidden=true;$("g1mx-entry-note").hidden=true;
  const model=item.data,meshes=model.submeshes;
  syncModelExports(item);
  $("viewport").classList.toggle("demo-preview",!!item.demo);
  $("label-model").hidden=!!item.demo;
  $("label-model").disabled=!item.sha256;
  $("label-model").title=item.sha256?"":"SHA-256 requires a secure browser context.";
  $("kind-label").textContent="Model";$("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" 3D VIEW"));
  $("model-canvas").hidden=false;$("texture-wrap").hidden=true;$("model-controls").hidden=false;$("texture-controls").hidden=true;
  const stageAssignmentPanel=$("stage-assignment-panel"); if(stageAssignmentPanel)stageAssignmentPanel.hidden=false;
  $("grid-button").hidden=false;$("cull-button").hidden=false;$("fit").hidden=false;
  // Consolidated counts for the workspace status bar (context-aware).
  syncStatusCounts();
  $("view-hint").replaceChildren();
  for(const [label,cls] of [["Drag to orbit",""],["Scroll to zoom","desktop-hint"],
      ["Shift + drag to pan","desktop-hint"],["Pinch to zoom · Two fingers to pan","touch-hint"],
      ["Pinch or scroll to zoom · Two fingers or Shift-drag to pan","compact-hint"]]){
    const s=node("span",undefined,cls);if(label==="Drag to orbit")s.append(icon("orbit"));
    s.append(document.createTextNode(label));$("view-hint").append(s);
  }
  if(item.demo)$("view-hint").append(node("span","F to reset","desktop-hint"));
  details([
    ["Format","G1M model"],
    (item.demo && (!model.version || model.version==="Procedural")) ? null : ["Version", model.version || "Unknown"],
    ["Source",item.demo?"Synthetic":"Local file"],
    (item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)],
  ]);
  $("wire").checked=false;surfaceOptions();buildMeshGroups(item);
  try{
    const vp=ensureViewport();vp.wire=false;vp.grid=overlayPreference("grid");$("grid-button").setAttribute("aria-pressed",String(vp.grid));
    $("cull-button").setAttribute("aria-pressed",String(vp.cull));
    // Cloth anchors and motion can use a skeleton even when the mesh has no skin.
    const hasSkeleton=!item.demo && !!model.skeleton;
    vp.setSkeleton(hasSkeleton?model.skeleton:null,hasSkeleton?model.palettes:null,hasSkeleton?model.inverseBinds:null);
    if(nativeIoriActive){
      if(nativeIoriActive.item===item && nativeIoriActive.generation===folderGeneration && !currentMotion()){
        vp.setPose(nativeIoriActive.pose);
      }else{nativeIoriActive=null;vp.clearNativeMounts();const p=$("iori-native-panel");if(p)p.hidden=true;}
    }
    updateModelMeshes(item,vp,keepCamera);
    // Re-rendering the same model keeps its uploaded material textures (and
    // restores their roles); any other model starts clean.
    const assignment=materialAssignmentFor(item);
    vp.setTexture(null);
    if(assignment.keep){autoSurfaces=assignment.surfaces;vp.setMaterialRoles(assignment.roles);}
    else{vp.setMaterialTextures(new Map());recordMaterialAssignment(null,new Map());}
    applySurface();
    vp.setCollisionShapes(collisionShapes);vp.setCollisionVisible($("collision-overlay").checked);
    $("collision-controls").hidden=!collisionShapes;
    const collisionOwner=collisionShapes&&collisionItemId!==null?library.find(x=>x.id===collisionItemId):null;
    $("collision-source").textContent=collisionOwner?"Overlay from "+collisionOwner.name+".":"";
    // COLL and NUNO overlays are independent of the G1CO collision overlay and
    // of each other; each has its own checkbox.
    setupClothDynamics(model.nuno,model.coll);
    for(const [data,build,clear,set,visible,toggle] of [
      [model.coll,collOverlayShapes,"clearClothOverlay","setClothOverlay","setClothVisible","coll-overlay"],
      [model.nuno,nunoOverlayShapes,"clearNunoOverlay","setNunoOverlay","setNunoVisible","nuno-overlay"],
      [model.nuno,clothTopologyShapes,"clearTopologyOverlay","setTopologyOverlay","setTopologyVisible","topology-overlay"]]) {
      try{vp[set](build(data));vp[visible]($(toggle).checked);}
      catch(e){vp[clear]();viewError((toggle==="coll-overlay"?"COLL":toggle==="nuno-overlay"?"NUNO":"cloth topology")+" overlay: "+e.message);}
    }
    vp.request();
  }catch(e){viewError(e.message);}
  refreshStagePanel();
  renderJoints(model.skeleton);
  renderMaterialParams(model.materialParams,model.materialBindings,model.materialCount);
  renderSamplerPolicy(model);
}
function drawTexture(item,index,slice=0){
  const canvas=$("texture-canvas"),image=getTexture(item,index,slice);
  canvas.width=image.width;canvas.height=image.height;
  const ctx=canvas.getContext("2d");ctx.putImageData(new ImageData(image.rgba,image.width,image.height),0,0);
  const zoom=$("texture-zoom").value;canvas.style.width=zoom==="fit"?"":(image.width*Number(zoom))+"px";
  canvas.style.height=zoom==="fit"?"":(image.height*Number(zoom))+"px";
  $("texture-wrap").classList.toggle("native",zoom!=="fit");
  $("png-export").disabled=false;
  const t=item.data.textures[index];
  details([
    ["Format",t.formatName],
    ["Container","G1T"],
    (item.demo && (!item.data.version || item.data.version==="Procedural")) ? null : ["Version", item.data.version || "Unknown"],
    ["Source",item.demo?"Synthetic":"Local file"],
  ]);
  metrics([["Dimensions",t.width+" × "+t.height],["Entries",fmt(item.data.textures.length)],["Mip levels",fmt(t.mips||1)],
    ...(t.slices>1?[["Faces/slices",fmt(t.slices)],["Showing",fmt(slice+1)+" of "+fmt(t.slices)]]:[])]);
}
// The face/slice selector only appears for layered entries (cube/array/volume)
// that store more than one face/slice. The count comes from the parser, never
// from the unreliable extra-header word.
function textureSliceOptions(texture){
  const state=sliceSelector(texture,textureSlice),sel=$("texture-slice");
  textureSlice=state.value;
  $("texture-slice-label").hidden=!state.visible;
  $("texture-slice-note").hidden=!state.capped;
  $("texture-slice-note").textContent=state.capped?"Showing the first "+fmt(state.options.length)+" of "+fmt(state.slices)+" slices.":"";
  sel.replaceChildren(...state.options.map(({value,label})=>option(value,label)));
  sel.value=String(state.value);
  return state;
}
function showTexture(item){
  syncModelExports(item);
  $("viewport").classList.remove("demo-preview");
  // The workspace footer is context-aware; texture preview has no geometry.
  syncStatusCounts();
  const ts=item.data.textures;
  $("kind-label").textContent="Texture";$("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" TEXTURE"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=false;$("model-controls").hidden=true;$("texture-controls").hidden=false;
  const stageAssignmentPanel=$("stage-assignment-panel"); if(stageAssignmentPanel)stageAssignmentPanel.hidden=true;
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;$("view-hint").replaceChildren(node("span","Local texture preview"));
  const sel=$("texture-entry");sel.replaceChildren();
  ts.forEach((t,i)=>sel.append(option(i,"Texture "+i+" · "+t.width+" × "+t.height+" · "+t.formatName,!t.supported)));
  if(!ts[textureIndex]?.supported)textureIndex=ts.findIndex(t=>t.supported);
  sel.value=String(textureIndex);$("texture-zoom").value="fit";$("png-export").disabled=true;
  textureSlice=0;
  if(textureIndex<0){textureSliceOptions(null);viewError("No supported textures in this file.");return;}
  try{drawTexture(item,textureIndex,textureSliceOptions(ts[textureIndex]).value);}catch(e){viewError(e.message);}
}
const BIND_LIST_LIMIT=2000;
function showKTID(item){
  const records=item.data.records;
  $("kind-label").textContent="Bind table";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" BIND TABLE"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;$("bind-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the record table"));
  const slots=new Set(),objects=new Set();
  for(const record of records){slots.add(record.slot);objects.add(record.object);}
  details([["Format","KTID bind table"],["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(records.length)],["Slots",fmt(slots.size)],["Object hashes",fmt(objects.size)]]);
  $("bind-summary").textContent=fmt(records.length)+" bind record"+(records.length===1?"":"s")+
    " · "+fmt(slots.size)+" unique slot"+(slots.size===1?"":"s")+
    " · "+fmt(objects.size)+" unique object hash"+(objects.size===1?"":"es");
  const rows=$("bind-rows");rows.replaceChildren();
  for(const record of records.slice(0,BIND_LIST_LIMIT)){
    const row=node("tr");
    row.append(node("td","0x"+record.slot.toString(16).padStart(8,"0")),node("td","0x"+record.object.toString(16).padStart(8,"0")));
    rows.append(row);
  }
  if(!records.length){
    const row=node("tr"),cell=node("td","This bind table has no records.","bind-more");
    cell.colSpan=2;row.append(cell);rows.append(row);
  }else if(records.length>BIND_LIST_LIMIT){
    const row=node("tr"),cell=node("td","Showing the first "+fmt(BIND_LIST_LIMIT)+" of "+fmt(records.length)+" records.","bind-more");
    cell.colSpan=2;row.append(cell);rows.append(row);
  }
  updateResearchFieldCounts();
}
const OBJDB_PAGE_LIMIT=100;
const hash8=n=>"0x"+n.toString(16).padStart(8,"0");
// kidsobjdb object inspector. The record walk keeps compact metadata (32 bytes
// per record) and decodes one selected record's typed property table on
// demand, so the preview never materialises a whole database. Every field
// carries its evidence label; the header NameKTID and the OID object hash
// space stay Unknown.
function objdbItemNames(item){
  if(!item.objdbNames)item.objdbNames=buildNameTable(item.data.view,item.data.compact??item.data.records);
  return item.objdbNames;
}
function objdbRecordAt(data,index){
  return data.compact?compactRecord(data.compact,index):(data.records[index]??null);
}
function objdbRecordCount(data){
  return data.compact?compactCount(data.compact):data.records.length;
}
function objdbFindRecord(data,predicate){
  if(data.compact)return findCompactRecord(data.compact,predicate);
  return data.records.find(predicate)??null;
}
function objdbValueText(descriptor){
  if(!descriptor.decoded?.length)return descriptor.count?"(not decoded)":"(none)";
  if(descriptor.kind==="Byte"){
    const text=byteArrayText(descriptor.decoded,64);
    if(text)return '"'+text+'"'+(descriptor.truncated?" … ("+fmt(descriptor.count)+" rows)":"");
  }
  const shown=descriptor.decoded.slice(0,16).map(value=>Array.isArray(value)?value.map(n=>floatText(n)).join(", "):String(value));
  return shown.join(", ")+(descriptor.count>shown.length?" … ("+fmt(descriptor.count)+" rows)":"");
}
function objdbPropertyText(name){
  const label=KIDSOBJDB_PROPERTY_NAMES.get(name);
  return hash8(name)+(label?" · "+label:"");
}
let objdbSelection=null,objdbKidsobjdbCache=new Map();
function objdbDatabaseLookup(data){
  return {records:{find:predicate=>objdbFindRecord(data,predicate)??undefined}};
}
async function objdbLoadDatabase(item,fileId,generation){
  if(item.fileId&&parseInt(item.fileId,16)===fileId)return objdbDatabaseLookup(item.data);
  if(!folder.connected)return null;
  const key=generation+":"+fileId;
  if(objdbKidsobjdbCache.has(key))return objdbKidsobjdbCache.get(key);
  const entry=folder.databases.find(e=>e.ext==="kidsobjdb"&&e.fileId===hexId(fileId));
  if(!entry)return null;
  try{
    const bytes=await readFolderEntryBytes(entry);
    if(generation!==folderGeneration)return null;
    const parsed=parseKidsobjdb(bytes,{compact:true,maxRecords:MAX_KIDSOBJDB_COMPACT_RECORDS});
    const lookup=objdbDatabaseLookup(parsed);
    if(objdbKidsobjdbCache.size>8)objdbKidsobjdbCache.clear();
    objdbKidsobjdbCache.set(key,lookup);
    return lookup;
  }catch{return null;}
}
async function objdbShowParent(item,record){
  const host=$("objdb-parent"),generation=folderGeneration;
  host.textContent="Parent file "+hash8(record.parentFile)+" / object "+hash8(record.parentObject)+" · resolving…";
  const database=await objdbLoadDatabase(item,record.parentFile,generation);
  if(generation!==folderGeneration)return;
  const chain=resolveParentChain(record,fileId=>fileId===record.parentFile?database:null);
  host.textContent="Parent chain: "+chain.hops.map(hop=>"file "+hop.fileIdHex+" -> object "+hop.objectHex+
    (hop.found?" = IDOK type "+hash8(hop.typeInfo):" ("+hop.note+")")+" ["+hop.evidence+"]").join(" -> ")+
    (chain.truncated?" · chain truncated":"");
}
async function objdbReferenceContext(item,full,generation){
  const data=item.data,assets=folder.connected?folderAssetMap():new Map();
  const context={objects:new Set(),names:objdbItemNames(item).names,ktidObjects:new Map(),
    ktidObjectsByFile:new Map(),sidRowsByObject:new Map(),g1sByObject:new Map(),
    ktidFiles:new Set(),sidFiles:new Set(),g1sNames:new Map()};
  const total=objdbRecordCount(data);
  for(let i=0;i<total;i++){const record=objdbRecordAt(data,i);if(record.kind==="IDOK")context.objects.add(record.object);}
  if(!folder.connected)return context;
  const values=[];
  for(const descriptor of full.properties){
    if(descriptor.kind!=="Int32"&&descriptor.kind!=="UInt32")continue;
    for(const value of descriptor.decoded??[]){
      if(values.length>=32)break;
      const id=value>>>0;if(!values.includes(id))values.push(id);
    }
  }
  const addSidRow=(object,fileId,shader)=>{
    const list=context.sidRowsByObject.get(object)??[];
    if(list.length<8&&!list.some(row=>row.fileId===fileId&&row.shader===shader))list.push({fileId,shader});
    context.sidRowsByObject.set(object,list);
  };
  const loadKtid=async fileId=>{
    const entry=assets.get(fileId);if(entry?.ext!=="ktid")return null;
    try{const bytes=await readFolderEntryBytes(entry);if(generation!==folderGeneration)return null;return parseKTID(bytes);}catch{return null;}
  };
  const loadSid=async fileId=>{
    const entry=assets.get(fileId);if(entry?.ext!=="133d2c3b")return null;
    try{const bytes=await readFolderEntryBytes(entry);if(generation!==folderGeneration)return null;return parseSID(bytes);}catch{return null;}
  };
  const loadG1sName=async fileId=>{
    const entry=assets.get(fileId);if(entry?.ext!=="g1s")return null;
    // Only the 0x30-byte header is needed; skip payloads too large to read
    // whole and leave the hop Unknown rather than pulling them into memory.
    const expected=entry.descriptor?.raw??entry.file?.size??0;
    if(expected>16*1024*1024)return null;
    try{const bytes=await readFolderEntryBytes(entry);if(generation!==folderGeneration)return null;return readG1SSetName(bytes);}catch{return null;}
  };
  for(const id of values){
    const entry=assets.get(id);if(!entry)continue;
    if(entry.ext==="ktid"){
      const table=await loadKtid(id);if(!table)continue;
      context.ktidFiles.add(id);
      for(const record of table.records.slice(0,8192))context.ktidObjects.set(record.object,{fileId:id,slot:record.slot});
      context.ktidObjectsByFile.set(id,table.records.slice(0,64).map(record=>record.object));
    }else if(entry.ext==="133d2c3b"){
      const table=await loadSid(id);if(!table)continue;
      context.sidFiles.add(id);
      for(const record of table.records){if(record.words.length>1)addSidRow(record.words[1],id,record.words[0]);}
    }else if(entry.ext==="g1s"){
      const name=await loadG1sName(id);if(name)context.g1sNames.set(id,name);
    }
  }
  const follow=new Set();
  for(const id of values)if(context.objects.has(id)&&follow.size<16)follow.add(id);
  for(const id of context.ktidObjects.keys())if(context.objects.has(id)&&follow.size<16)follow.add(id);
  let loads=0;
  for(const object of follow){
    const target=objdbFindRecord(data,record=>record.kind==="IDOK"&&record.object===object);
    if(!target)continue;
    let decoded;try{decoded=readKidsobjdbRecord(data.view,target.offset,
      {decodeOnly:new Set([0xAD260326,0x07AAF542,0x193025DF]),maxValuesPerProperty:64});}catch{continue;}
    for(const descriptor of decoded.properties){
      const ids=(descriptor.decoded??[]).filter(value=>Number.isInteger(value)).map(value=>value>>>0);
      if(descriptor.name===0xAD260326||descriptor.name===0x07AAF542){
        for(const sidId of ids.slice(0,4)){
          if(loads>=8)break;
          loads++;
          const table=await loadSid(sidId);if(!table)continue;
          context.sidFiles.add(sidId);
          for(const record of table.records)if(record.words[1]===object)addSidRow(object,sidId,record.words[0]);
        }
      }else if(descriptor.name===0x193025DF){
        for(const g1sId of ids.slice(0,4)){
          if(loads>=8)break;
          loads++;
          const name=await loadG1sName(g1sId);if(name===null)continue;
          context.g1sNames.set(g1sId,name);
          const list=context.g1sByObject.get(object)??[];
          if(list.length<4)list.push({fileId:g1sId,name});
          context.g1sByObject.set(object,list);
        }
      }
    }
  }
  return context;
}
function objdbHopText(hop,value){
  const target=hop.value===undefined?null:
    typeof hop.value==="string"?'"'+hop.value+'"':hop.valueHex;
  return hop.label+(target?(target===hash8(value)?"":" "+target):"")+
    " ["+hop.evidence+(hop.rate?" · "+hop.rate:"")+"]";
}
async function objdbShowReferences(item,full,cells){
  if(!cells.length)return;
  const generation=folderGeneration,context=await objdbReferenceContext(item,full,generation);
  if(generation!==folderGeneration)return;
  for(const [descriptor,cell] of cells){
    const values=[...new Set(descriptor.decoded.filter(value=>Number.isInteger(value)).map(value=>value>>>0))].slice(0,8);
    cell.replaceChildren(...values.map(value=>{
      const hops=referenceHops(value,context);
      return node("p",hash8(value)+": "+hops.map(hop=>objdbHopText(hop,value)).join(" -> "),"objdb-ref-line");
    }));
    if(!values.length)cell.textContent="(no u32 values)";
  }
}
function objdbSelect(item,index){
  objdbSelection={itemId:item.id,index};
  for(const row of $("objdb-rows").children)row.setAttribute("aria-current",String(row.dataset?.index===String(index)));
  const summary=objdbRecordAt(item.data,index);
  if(!summary){$("objdb-detail-summary").textContent="";$("objdb-parent").textContent="";$("objdb-detail-rows").replaceChildren();return;}
  let full;try{full=readKidsobjdbRecord(item.data.view,summary.offset);}catch(error){
    $("objdb-detail-summary").textContent="Record #"+fmt(index)+" could not be decoded: "+error.message;return;}
  const names=objdbItemNames(item).names;
  $("objdb-detail-summary").textContent=summary.kind+" record #"+fmt(index)+" · object "+hash8(summary.object)+
    (names.has(summary.object)?" ("+names.get(summary.object)+")":"")+
    (summary.kind==="IDOK"?" · type "+hash8(summary.typeInfo):" · parent file "+hash8(summary.parentFile)+" / object "+hash8(summary.parentObject))+
    " · "+fmt(full.columnCount)+" column"+(full.columnCount===1?"":"s")+" · "+fmt(full.size)+" bytes · value size "+
    (full.values.consistent===null?"Unknown":full.values.consistent?"equation Verified":"inconsistent");
  $("objdb-parent").textContent=summary.kind==="RDOK"?"":"IDOK records have no parent chain.";
  if(summary.kind==="RDOK")void objdbShowParent(item,summary);
  const rows=$("objdb-detail-rows"),referenceCells=[];
  rows.replaceChildren();
  for(const descriptor of full.properties){
    const row=node("tr");
    const reference=node("td","·","objdb-ref");
    row.append(node("td",objdbPropertyText(descriptor.name)),
      node("td",descriptor.kind+(descriptor.kind==="Unknown"?" (0x"+descriptor.type.toString(16)+")":" · id "+descriptor.type)),
      node("td",fmt(descriptor.count)),node("td",objdbValueText(descriptor)),reference);
    rows.append(row);
    if(descriptor.decoded?.length&&(descriptor.kind==="Int32"||descriptor.kind==="UInt32"))referenceCells.push([descriptor,reference]);
  }
  if(!full.properties.length){
    const row=node("tr"),cell=node("td","This record declares no property columns.","bind-more");
    cell.colSpan=5;row.append(cell);rows.append(row);
  }
  void objdbShowReferences(item,full,referenceCells);
}
function showKidsobjdb(item){
  const data=item.data,header=data.header,stats=data.stats;
  $("kind-label").textContent="Object database";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" OBJECT INSPECTOR"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;$("bind-wrap").hidden=true;$("objdb-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the record list; select a record for its typed properties"));
  details([["Format","kidsobjdb object database"],
    ["Header",header.present?"_DOK"+header.version+" · "+fmt(header.headerSize)+" bytes":"No header · bare IDOK/RDOK sequence"],
    ["Platform",header.present?(header.platformName==="WinMac"?"10 · WinMac":fmt(header.platform)+" · Unknown"):"n/a"],
    ["Database name id",header.present?hash8(header.nameKtid)+" · Unknown":"n/a"],
    ["Entry count",header.present?fmt(header.entryCount)+" declared · "+fmt(stats.records)+" read":fmt(stats.records)],
    ["Total size",fmt(header.present?header.totalSize:data.view.byteLength)+" bytes"],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(stats.records)],["IDOK / RDOK",fmt(stats.idok)+" / "+fmt(stats.rdok)],
    ["Size equations",stats.sizeErrors?fmt(stats.sizeErrors)+" inconsistent":"0 inconsistent"],
    ["Padding",stats.paddingErrors?fmt(stats.paddingErrors)+" non-zero":"0 non-zero"]]);
  $("objdb-summary").textContent=fmt(stats.records)+" record"+(stats.records===1?"":"s")+
    " · header name id Unknown · OID object hash space Unknown · typed values decode on selection";
  $("objdb-evidence").textContent="Grammar: container, header and record framing Verified; 10 value kinds Verified by exact size equations. "+
    "Name table C69EB271 / C4B9B28D Strongly supported. Header NameKTID and OID object hashes remain Unknown.";
  if(header.warnings.length)notice(header.warnings.join(" "));
  objdbSelection=null;
  pagedList($("objdb-rows"),objdbRecordCount(data),7,"Show more object records",i=>{
    const record=objdbRecordAt(data,i),name=objdbItemNames(item).names.get(record.object),row=node("tr");
    row.dataset.index=String(i);
    row.tabIndex=0;
    if(objdbSelection?.itemId===item.id&&objdbSelection.index===i)row.setAttribute("aria-current","true");
    row.append(node("td",fmt(i)),node("td",record.kind),node("td",hash8(record.object)),
      node("td",record.kind==="IDOK"?"Type "+hash8(record.typeInfo):"Parent "+hash8(record.parentFile)),
      node("td",fmt(record.columnCount)),node("td",fmt(record.size)),node("td",name??"·"));
    const select=()=>objdbSelect(item,i);
    row.addEventListener("click",select);
    row.addEventListener("focus",select);
    $("objdb-rows").append(row);
  },"This object database has no records.");
  $("objdb-detail-rows").replaceChildren();
  $("objdb-detail-summary").textContent="Select a record to decode its typed property table.";
  $("objdb-parent").textContent="";
  showObjdbStages(item);
  updateResearchFieldCounts();
}
// Stage scene tree: named objects grouped by their sNNN stage token, with
// per-object reference rows. Nothing is placed in 3D: transforms are Unknown.
let stageState=null;
function objdbStageState(item){
  if(stageState?.itemId!==item.id)
    stageState={itemId:item.id,groups:groupObjectsByStage([...objdbItemNames(item).names].map(([object,name])=>({object,name}))),stage:null,object:null};
  return stageState;
}
function showObjdbStages(item){
  const state=objdbStageState(item),host=$("stage-rows");
  host.replaceChildren();
  $("stage-summary").textContent=fmt(state.groups.stages.length)+" stage"+(state.groups.stages.length===1?"":"s")+
    " from obj-* names · "+fmt(state.groups.tokened)+" named object"+(state.groups.tokened===1?"":"s")+
    " with a stage token · "+fmt(state.groups.unstaged.length)+" without";
  $("stage-evidence").textContent=stageEvidenceText();
  for(const group of state.groups.stages){
    const row=node("tr");
    row.dataset.stage=group.stage;row.tabIndex=0;
    if(state.stage===group.stage)row.setAttribute("aria-current","true");
    row.append(node("td",group.stage),node("td",fmt(group.objects.length)),node("td",group.objects[0]?.name??"·"));
    const select=()=>objdbSelectStage(item,group.stage);
    row.addEventListener("click",select);row.addEventListener("focus",select);
    host.append(row);
  }
  if(!state.groups.stages.length){
    const row=node("tr"),cell=node("td","No named objects in this database.","bind-more");
    cell.colSpan=3;row.append(cell);host.append(row);
  }
  if(state.groups.unstaged.length){
    const row=node("tr");
    row.append(node("td","(no stage token)"),node("td",fmt(state.groups.unstaged.length)),
      node("td","Not grouped by stage; these names stay in the object record list."));
    host.append(row);
  }
  $("stage-object-rows").replaceChildren();
  $("stage-object-summary").textContent="Select a stage to list its objects.";
  $("stage-detail-rows").replaceChildren();
  $("stage-detail-summary").textContent="Select a stage object to resolve its references.";
  $("stage-placement").hidden=true;
}
function objdbSelectStage(item,stage){
  const state=objdbStageState(item);
  state.stage=stage;state.object=null;
  for(const row of $("stage-rows").children)if(row.dataset)row.setAttribute("aria-current",String(row.dataset.stage===stage));
  const group=state.groups.stages.find(entry=>entry.stage===stage);
  $("stage-object-summary").textContent=group?group.stage+" · "+fmt(group.objects.length)+
    " named object"+(group.objects.length===1?"":"s"):"";
  pagedList($("stage-object-rows"),group?.objects.length??0,4,"Show more stage objects",i=>{
    const entry=group.objects[i],row=node("tr");
    row.dataset.index=String(i);row.tabIndex=0;
    if(state.object===entry.object)row.setAttribute("aria-current","true");
    row.append(node("td",fmt(i)),node("td",entry.name),node("td",hash8(entry.object)),node("td","Select to resolve"));
    const select=()=>{
      state.object=entry.object;
      for(const other of $("stage-object-rows").children)if(other.dataset)other.setAttribute("aria-current",String(other.dataset.index===String(i)));
      void objdbStageDetail(item,entry);
    };
    row.addEventListener("click",select);row.addEventListener("focus",select);
    $("stage-object-rows").append(row);
  },"This stage has no named objects.");
  $("stage-detail-rows").replaceChildren();
  $("stage-detail-summary").textContent="Select a stage object to resolve its references.";
  $("stage-placement").hidden=true;
}
async function objdbStageDetail(item,entry){
  const generation=folderGeneration,decodeOnly=new Set([...stageDecodeProperties(),...Object.values(STAGE_PLACEMENT_PROPERTIES)]);
  const meta=objdbFindRecord(item.data,record=>record.kind==="IDOK"&&record.object===entry.object);
  if(!meta){$("stage-detail-summary").textContent=entry.name+" could not be found in this database.";return;}
  let full;
  try{full=readKidsobjdbRecord(item.data.view,meta.offset,{decodeOnly,maxValuesPerProperty:64,maxValuesTotal:4096});}
  catch(error){$("stage-detail-summary").textContent=entry.name+" could not be decoded: "+error.message;return;}
  const namedProperties=new Map(full.properties.filter(property=>property.decoded?.length).map(property=>[property.name,property.decoded]));
  let objects=null;
  if(folder.connected){
    try{objects=await objectIndex(autoLinkToken);}catch{}
    if(generation!==folderGeneration)return;
  }
  // The model object lives in another database in the corpus, so the shared
  // object index is the normal path; the same-file lookup is the fallback when
  // no folder is open.
  const objectsByHash=objects?.objectsByHash??{get:object=>{
    const record=objdbFindRecord(item.data,row=>row.kind==="IDOK"&&row.object===object);
    if(!record)return undefined;
    try{
      const decoded=readKidsobjdbRecord(item.data.view,record.offset,{decodeOnly,maxValuesPerProperty:64,maxValuesTotal:4096});
      return [{type:decoded.typeInfo,props:new Map(decoded.properties.filter(property=>property.decoded?.length).map(property=>[property.name,property.decoded]))}];
    }catch{return undefined;}
  }};
  const assets=folder.connected?folderAssetMap():null;
  let g1tIds=null;
  const g1tMissing=[];
  if(folder.connected&&objects){
    const g1mId=stageModelFileId(namedProperties,objectsByHash);
    if(g1mId===null)g1tMissing.push("No G1M file id was resolved for the texture chain.");
    else try{
      const result=await resolveModelTextures({g1mFileId:g1mId,objects,
        ktid:fileId=>readKtidTable(fileId,assets,generation),
        g1t:fileId=>assets.get(fileId)?.ext==="g1t"});
      if(generation!==folderGeneration)return;
      g1tIds=result.g1tIds;
      g1tMissing.push(...result.missing.map(missing=>missing.message));
      if(result.reason)g1tMissing.push(result.reason);
    }catch(error){g1tMissing.push("The texture chain failed: "+String(error?.message||error));}
    if(objects.truncated)g1tMissing.push("The object index is incomplete: "+(objects.reason??"a size cap was reached"));
  }
  if(generation!==folderGeneration)return;
  const rows=stageObjectRows({name:entry.name,object:entry.object,namedProperties,objectsByHash,assets,g1tIds,g1tMissing});
  $("stage-detail-summary").textContent=entry.name+" · object "+hash8(entry.object)+" · "+fmt(rows.length)+
    " reference row"+(rows.length===1?"":"s")+" · instance placement inferred below";
  const host=$("stage-detail-rows");host.replaceChildren();
  for(const row of rows){
    const tr=node("tr");
    tr.append(node("td",row.label),
      node("td",row.propertyName?hash8(row.property)+" · "+row.propertyName:"·"),
      node("td",row.value===null||row.value===undefined?"·":typeof row.value==="number"?hash8(row.value):row.value),
      node("td",row.resolution??row.note??""),
      node("td",row.evidence+(row.rate?" · "+row.rate:"")));
    host.append(tr);
  }
  void objdbStagePlacement(item,entry,namedProperties,objects,objectsByHash,generation)
    .catch(error=>stagePlacementText("Instance placement failed: "+(error?.message??String(error)),stagePlacementEvidenceText()));
}
// ---- Stage instance placement overlay ----
// RDOK instances carry the world TRS that places each copy of a stage object.
// The overlay transforms the object's LocalMinMax box by every instance's
// TRS. It is an INFERRED spatial reconstruction: the TRS fields are Verified,
// the composition order and the quaternion order are Hypotheses, and whether
// the transform is parent-relative or absolute is Unknown (drawn as absolute).
let stageInstanceScan=null,stageInstanceScanTask=null,stagePlacementViewport=null,stagePlacementFailure=null;
function stageFileId(value){
  if(value===null||value===undefined)return null;
  const id=typeof value==="number"?value>>>0:parseInt(value,16);
  return Number.isFinite(id)?id>>>0:null;
}
// The placement canvas follows the theme surface. Pale yellow placement boxes
// fall to about 1.1:1 on the light surface, so a deep amber (3.5:1 there, and
// bright on the dark surface through the unchanged default) takes over where
// the computed background is light. Display colour only; no geometry changes.
function stageInstanceOverlayColor(){
  const canvas=$("stage-placement-canvas");
  if(!canvas||typeof getComputedStyle!=="function")return null;
  const match=/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(getComputedStyle(canvas).backgroundColor||"");
  if(!match)return null;
  const channels=[1,2,3].map(i=>Number(match[i])/255)
    .map(channel=>channel<=0.03928?channel/12.92:((channel+0.055)/1.055)**2.4);
  const luminance=0.2126*channels[0]+0.7152*channels[1]+0.0722*channels[2];
  return luminance>0.18?[0.561,0.416,0,1]:null;
}
function stagePlacementView(){
  if(stagePlacementViewport||stagePlacementFailure)return stagePlacementViewport;
  try{
    stagePlacementViewport=new ModelViewport($("stage-placement-canvas"));
    stagePlacementViewport.grid=false;
    stagePlacementViewport.setStageInstanceOverlayColor(stageInstanceOverlayColor());
    // The free exploration camera is the standard navigation for the stage
    // view; the orbit camera stays available in the same viewport.
    stageExploreCamera=new ExploreCamera(stagePlacementViewport,{canvas:$("stage-placement-canvas"),
      shortcutTarget:$("stage-camera")});
    bindStageCameraControls();
  }catch(error){stagePlacementFailure=error?.message??String(error);stagePlacementViewport=null;}
  return stagePlacementViewport;
}
// ---- Stage camera controls (orbit / free-fly / walk) ----
// Collision proxies are the boxes the view already loaded: placed instance
// boxes and the merged boss-room mesh bounds. They are world-space, the same
// space as the stage geometry, and the viewport normalizes them with its own
// center/scale at collision time.
let stageExploreCamera=null,stagePlacementBoxes=[],stageRealMeshBoxes=[],stageRealMeshParts=[];
function refreshStageCollisionBoxes(){
  // Per-mesh AABBs enclose the room interior, so they are a fallback only:
  // when the triangle collider is active, the room is represented by its
  // actual surfaces and the coarse boxes are left out of collision.
  const meshBoxes=stageExploreCamera?.collider?.count?[]:stageRealMeshBoxes;
  stageExploreCamera?.setBoxes([...stagePlacementBoxes,...meshBoxes]);
}
function syncStageCameraControls(){
  if(!stageExploreCamera)return;
  // One authoritative state paints every control, including the noclip and
  // collision checkboxes, so the N shortcut and the checkbox cannot diverge.
  applyStageCameraControls(stageExploreCamera,{
    mode:$("stage-camera-mode"),speed:$("stage-camera-speed"),look:$("stage-camera-sensitivity"),
    collision:$("stage-camera-collision"),noclip:$("stage-camera-noclip"),guide:$("stage-camera-guide")
  });
}
function focusStageCamera(){
  if(!stageExploreCamera)return false;
  const raw=$("stage-camera-object")?.value;
  const index=raw===""||raw==null?-1:Number(raw);
  const part=Number.isInteger(index)&&index>=0?stageRealMeshParts[index]:null;
  const ok=part?stageExploreCamera.focus(part.bounds):stageExploreCamera.focus();
  // focus() writes the reason into the guide; the button also states it so a
  // selection without bounds is never silently ignored.
  if(!ok)notice("Focus: the selected object has no resolvable bounds.");
  return ok;
}
function bindStageCameraControls(){
  if(!stageExploreCamera)return;
  stageExploreCamera.onChange=syncStageCameraControls;
  $("stage-camera-mode")?.addEventListener("change",event=>stageExploreCamera?.setMode(event.target.value));
  $("stage-camera-reset")?.addEventListener("click",()=>stageExploreCamera?.reset());
  $("stage-camera-focus")?.addEventListener("click",focusStageCamera);
  $("stage-camera-object")?.addEventListener("change",focusStageCamera);
  $("stage-camera-speed")?.addEventListener("input",event=>stageExploreCamera?.setSpeed(Number(event.target.value)));
  $("stage-camera-sensitivity")?.addEventListener("input",event=>stageExploreCamera?.setSensitivity(Number(event.target.value)));
  $("stage-camera-collision")?.addEventListener("change",event=>stageExploreCamera?.setCollision(event.target.checked));
  $("stage-camera-noclip")?.addEventListener("change",event=>stageExploreCamera?.setNoclip(event.target.checked));
  syncStageCameraControls();
}
function stagePlacementText(summary,evidence){
  const summaryNode=$("stage-placement-summary"),evidenceNode=$("stage-placement-evidence");
  if(summaryNode)summaryNode.textContent=summary;
  if(evidenceNode)evidenceNode.textContent=evidence;
}
async function stageInstanceIndex(token){
  if(stageInstanceScan?.token===token)return stageInstanceScan;
  if(stageInstanceScanTask?.token===token)return stageInstanceScanTask.task;
  const task=scanStageInstances(token);
  stageInstanceScanTask={token,task};
  try{return await task;}finally{if(stageInstanceScanTask?.task===task)stageInstanceScanTask=null;}
}
// One bounded pass over the folder's object databases collects the RDOK TRS
// rows and WorldPQ LocalMinMax bounds; the result is cached per folder token.
async function scanStageInstances(token){
  const result={token,merged:mergePlacementScans([]),files:0,bytes:0,truncated:false,reason:null,failed:false};
  if(!folder.connected){stageInstanceScan=result;return result;}
  const cap=AUTOLINK_LIMITS,entries=folder.databases.filter(entry=>entry.ext==="kidsobjdb");
  const generation=folderGeneration,live=()=>token===autoLinkToken&&generation===folderGeneration;
  const scans=[];let files=0,bytes=0;
  for(const entry of entries){
    if(!live())return null;
    if(files>=cap.maxDatabaseFiles){result.truncated=true;result.reason="Instance database file cap reached.";break;}
    const expected=entry.descriptor?.raw??entry.file?.size??0;
    if(bytes+expected>cap.maxDatabaseBytes){result.truncated=true;result.reason="Instance database byte cap reached.";break;}
    bytes+=expected;
    try{
      const data=await readFolderEntryBytes(entry);
      if(!live())return null;
      bytes+=Math.max(0,data.byteLength-expected);
      if(bytes>cap.maxDatabaseBytes){result.truncated=true;result.reason="Instance database byte cap reached.";break;}
      const parsed=parseKidsobjdb(data,{compact:true,maxRecords:cap.maxRecords});
      const scan=collectDatabasePlacement(parsed,{fileId:stageFileId(entry.fileId)});
      if(scan.truncated){result.truncated=true;result.reason="Instance record cap reached.";}
      scans.push(scan);
      files++;
    }catch{
      if(!live())return null;
      files++;result.failed=true;
    }
    if(files&&files%25===0)stagePlacementText("Scanning instance databases… "+fmt(files)+"/"+fmt(entries.length),"");
  }
  if(!live())return null;
  result.merged=mergePlacementScans(scans);result.files=files;result.bytes=bytes;
  stageInstanceScan=result;
  return result;
}
async function objdbStagePlacement(item,entry,namedProperties,objects,objectsByHash,generation){
  const fileId=stageFileId(item.fileId);
  const host=$("stage-placement");
  if(host)host.hidden=false;
  const decoded=namedProperties.get(STAGE_PLACEMENT_PROPERTIES.localMinMax);
  let localMinMax=Array.isArray(decoded)&&decoded.length===6?decoded.map(Number):null;
  let boundsSource=localMinMax?"LocalMinMax (Verified local model AABB)":"none";
  // G1M geometry bounds are the fallback when the stage object carries no
  // LocalMinMax; only attempted when the model is cheaply reachable.
  if(!localMinMax&&folder.connected){
    try{
      const g1mId=stageModelFileId(namedProperties,objectsByHash);
      const asset=g1mId===null?null:folderAssetMap().get(g1mId);
      if(asset?.ext==="g1m"){
        const bytes=await readFolderEntryBytes(asset);
        if(generation!==folderGeneration)return;
        const bounds=modelGeometryBounds(parseG1M(bytes));
        if(bounds){localMinMax=bounds;boundsSource="G1M geometry bounds (fallback, no LocalMinMax)";}
      }
    }catch{}
    if(generation!==folderGeneration)return;
  }
  stagePlacementText("Collecting RDOK instance transforms…","");
  const scan=await stageInstanceIndex(autoLinkToken);
  if(generation!==folderGeneration||!scan)return;
  const instances=findParentInstances(scan.merged.instancesByParent,{fileId,object:entry.object});
  const bounds=findObjectBounds(scan.merged.boundsByObject,{fileId,object:entry.object});
  if(!localMinMax&&bounds.bounds){localMinMax=bounds.bounds;boundsSource="LocalMinMax from the database scan (Verified local model AABB)";}
  const placement=buildStagePlacement({localMinMax,instances:instances.instances});
  const view=stagePlacementView();
  stagePlacementBoxes=boxesFromShapes(placement.shapes);
  refreshStageCollisionBoxes();
  if(view){
    try{
      view.setStageInstanceOverlay(placement.shapes);
      view.setStageInstanceOverlayColor(stageInstanceOverlayColor());
      view.setStageInstanceVisible(!!$("stage-placement-toggle")?.checked);
      if(placement.shapes.length)view.frameLineOverlay("stageInstance");
    }catch(error){stagePlacementFailure=error?.message??String(error);}
  }
  stagePlacementText(stagePlacementSummary({...placement,fileMatched:instances.fileMatched,
    otherFiles:instances.otherFiles,boundsSource,scan}),
    stagePlacementEvidenceText()+(stagePlacementFailure?" 3D view unavailable: "+stagePlacementFailure+".":""));
}
$("stage-placement-toggle").addEventListener("change",()=>{
  stagePlacementViewport?.setStageInstanceVisible($("stage-placement-toggle").checked);
});
// ---- Real-geometry stage view (s011 boss-room cluster) ----
// The AABB overlay above stays the verified-bounds view; this adds real G1M
// meshes placed by the same RDOK TRS path. Bounded: exactly the cluster's six
// models, six KTID tables, their G1T textures and one kidsobjdb database.
let stageRealMeshTask=null;
// World-space AABB of one placed object, resolved from the merged mesh data
// (the merged positions already include the instance rotation and scale).
function mergedPartBounds(meshes,name){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const mesh of meshes??[]){
    if(mesh.part!==name)continue;
    for(let i=0;i<mesh.positions.length;i+=3)for(let k=0;k<3;k++){
      const value=mesh.positions[i+k];
      min[k]=Math.min(min[k],value);max[k]=Math.max(max[k],value);
    }
  }
  return Number.isFinite(min[0])?{min,max}:null;
}
// Publish one loaded (or cleared) real-mesh state: collision surfaces, the
// per-object bounds behind the focus selector and the fallback AABB proxies.
function setStageRealMeshState(merged){
  stageRealMeshBoxes=(merged?.meshes??[]).map(mesh=>boundsFromPositions(mesh.positions)).filter(Boolean);
  stageRealMeshParts=(merged?.parts??[]).map(entry=>{
    const bounds=mergedPartBounds(merged.meshes,entry.name);
    return bounds?{name:entry.name,bounds}:null;
  }).filter(Boolean);
  stageExploreCamera?.setGeometry(merged?.meshes??[]);
  const focusSelect=$("stage-camera-object");
  if(focusSelect){
    focusSelect.replaceChildren(new Option("Whole view",""));
    for(const [i,part] of stageRealMeshParts.entries())focusSelect.append(new Option(part.name,String(i)));
  }
  refreshStageCollisionBoxes();
}
function stageRealMeshText(summary,evidence=bossRoomEvidenceText()){
  const summaryNode=$("stage-real-mesh-summary"),evidenceNode=$("stage-real-mesh-evidence");
  if(summaryNode)summaryNode.textContent=summary;
  if(evidenceNode)evidenceNode.textContent=evidence;
}
async function loadStageRealMeshes(){
  const view=stagePlacementView();
  if(!folder.connected){stageRealMeshText("Open the game folder to load the real meshes.");return false;}
  if(folder.indexing){stageRealMeshText("Waiting for the folder index before loading real meshes.");return false;}
  if(stageRealMeshTask)return stageRealMeshTask;
  const generation=folderGeneration,assets=folderAssetMap();
  stageRealMeshText("Loading the boss-room cluster - 6 models, bounded to the cluster's files.","");
  stageRealMeshTask=(async()=>{
    try{
      const index=createObjectIndex();
      for(const name of BOSS_ROOM_DOCUMENTED.databaseFiles){
        const hash=parseInt(name.split("_")[1].split(".")[0],16);
        const entry=assets.get(hash);
        if(!entry)throw new Error("Object database "+name+" is not in this folder.");
        index.addPayload(parseKidsobjdb(await readFolderEntryBytes(entry)));
      }
      const result=await loadBossRoom({
        assetFor:id=>assets.get(id>>>0)??null,
        readAsset:async id=>{const entry=assets.get(id>>>0);return entry?await readFolderEntryBytes(entry):null;},
        objectIndex:index.finish(),
        ktid:fileId=>readKtidTable(fileId,assets,generation),
        g1t:async fileId=>{const entry=assets.get(fileId>>>0);if(!entry)return null;return parseG1T(await readFolderEntryBytes(entry));},
        decode:(data,entryIndex)=>{let image=decodeTexture(data,entryIndex,0);if(image.compressed)image=decodeBC7(image);return image;},
        decodeBC7
      });
      if(generation!==folderGeneration)return false;
      if(!result.ok){
        view?.setModel([]);view?.setMaterialTextures(new Map());
        setStageRealMeshState(null);
        stageRealMeshText(bossRoomSummary(result));
        return false;
      }
      view?.setModel(result.merged.meshes);
      view?.setMaterialTextures(result.merged.materialImages);
      view?.setStageInstanceVisible(!!$("stage-placement-toggle")?.checked);
      // The merged meshes are the room's collision surfaces (bounded BVH);
      // their coarse per-mesh AABBs stay only as a fallback.
      setStageRealMeshState(result.merged);
      stageRealMeshText(bossRoomSummary(result)+" Placed with the RDOK TRS (fields Verified; T*R*S and (x,y,z,w) Hypothesis; parent-relative vs absolute Unknown).");
      return true;
    }catch(error){
      stagePlacementView()?.setModel([]);stagePlacementView()?.setMaterialTextures(new Map());
      setStageRealMeshState(null);
      stageRealMeshText("Real-mesh view failed: "+(error?.message??String(error)));
      return false;
    }finally{stageRealMeshTask=null;}
  })();
  return stageRealMeshTask;
}
$("stage-real-mesh-toggle")?.addEventListener("change",async event=>{
  if(event.target.checked){
    if(!await loadStageRealMeshes()){
      event.target.checked=false;
      stagePlacementView()?.setModel([]);stagePlacementView()?.setMaterialTextures(new Map());
    }
  }else{
    stagePlacementView()?.setModel([],{keepCamera:true});stagePlacementView()?.setMaterialTextures(new Map());
    setStageRealMeshState(null);
    stageRealMeshText("Real-mesh view off.");
  }
});
const OID_LIST_LIMIT=2000;
function showOID(item){
  const entries=item.data.entries;
  $("kind-label").textContent="Object table";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" OBJECT TABLE"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;$("bind-wrap").hidden=true;$("objdb-wrap").hidden=true;$("oid-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the entry table"));
  const objects=new Set();
  for(const entry of entries)objects.add(entry.object);
  details([["Format","OID object table"],["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)],["Schema hash",hash8(item.data.schema)]]);
  metrics([["Entries",fmt(entries.length)],["Declared max index",fmt(item.data.maxIndex)],["Object hashes",fmt(objects.size)]]);
  $("oid-summary").textContent=fmt(entries.length)+" entr"+(entries.length===1?"y":"ies")+
    " · declared max index "+fmt(item.data.maxIndex)+
    " · "+fmt(objects.size)+" unique object hash"+(objects.size===1?"":"es");
  if(item.data.warnings.length)notice(item.data.warnings.join(" "));
  const rows=$("oid-rows");rows.replaceChildren();
  for(const entry of entries.slice(0,OID_LIST_LIMIT)){
    const row=node("tr");
    row.append(node("td",fmt(entry.index)),node("td",hash8(entry.object)));
    rows.append(row);
  }
  if(!entries.length){
    const row=node("tr"),cell=node("td","This object table has no entries.","bind-more");
    cell.colSpan=2;row.append(cell);rows.append(row);
  }else if(entries.length>OID_LIST_LIMIT){
    const row=node("tr"),cell=node("td","Showing the first "+fmt(OID_LIST_LIMIT)+" of "+fmt(entries.length)+" entries.","bind-more");
    cell.colSpan=2;row.append(cell);rows.append(row);
  }
  updateResearchFieldCounts();
}
// Optional WASM shader translation (wasm-host.js). The modules are
// configuration; without them the shader inspector keeps its metadata-only
// behaviour and reports translation as unavailable.
const wasmHost=createWasmTranslationHost();
const G1S_BLOB_PAGE=100;
// Semantic signature text: name+index, register and component masks. The
// chunk header word and component-type numbers stay raw (meaning Unknown).
function signatureText(signature){
  if(!signature||!signature.elements.length)return "none";
  return signature.elements.map(e=>e.name+e.index+" r"+fmt(e.register)+
    (e.mask?"."+e.mask:"")+(e.usedMask&&e.usedMask!==e.mask?" used "+e.usedMask:"")).join(" · ");
}
function resourceTypePrefix(type){
  return type===0?"cb":type===2?"t":type===3?"s":type===4?"u":type+"#";
}
// G1S is a read-only shader-set inspector: the set summary, the metadata
// graph's index table (each entry -> VS/PS/HS/DS program indices and sampler
// table) and the DXBC program listing. Selecting an index entry decodes the
// metadata of its programs; nothing is exported or written.
function showG1S(item){
  const data=item.data,blobs=data.blobs,graph=data.graph,indexEntries=graph?.indexEntries??[];
  $("kind-label").textContent="Shader set";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" SHADER INSPECTOR"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;$("bind-wrap").hidden=true;
  $("objdb-wrap").hidden=true;$("oid-wrap").hidden=true;$("g1s-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the shader inspector"));
  const stageCount=stage=>blobs.filter(blob=>blob.stage===stage).length;
  details([["Format","G1S shader set"],["Version",data.version],["Shader version",data.shaderVersion||"Unknown"],
    ["Permutation",data.name],["Source",item.demo?"Synthetic":"Local file"],
    (item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["DXBC programs",fmt(blobs.length)],
    ["VS / PS",fmt(stageCount("vs"))+" / "+fmt(stageCount("ps"))],
    ["HS / DS / GS / CS",["hs","ds","gs","cs"].map(stage=>fmt(stageCount(stage))).join(" / ")],
    ["Index entries",fmt(indexEntries.length)]]);
  const gridText=graph?graph.settings.map(setting=>fmt(setting.count)).join("×"):"unknown";
  $("g1s-summary").textContent="Version "+data.version+" · shader "+(data.shaderVersion||"Unknown")+
    " · permutation "+data.name+" · "+fmt(blobs.length)+" DXBC program"+(blobs.length===1?"":"s")+
    " · grid "+gridText+" · metadata "+fmt(data.metadataSize)+" byte"+(data.metadataSize===1?"":"s")+
    " · "+fmt(data.metadataStrings.length)+" string"+(data.metadataStrings.length===1?"":"s");
  const shaderTable=(label,table)=>label+" table "+fmt(table.count)+(table.consistent?" (verified)":" (inconsistent)");
  $("g1s-graph").textContent=!graph?"No metadata graph.":graph.indexTableOffset?
    "Index table at 0x"+graph.indexTableOffset.toString(16)+" · "+fmt(graph.indexEntryCount)+" of "+fmt(graph.gridSize)+
    " entries × "+fmt(graph.entrySize)+" bytes"+(graph.indexTruncated?" (truncated)":"")+
    " · "+fmt(graph.samplerTables.length)+" sampler table"+(graph.samplerTables.length===1?"":"s")+
    " · "+shaderTable("VS",graph.shaderTables.vs)+" · "+shaderTable("PS",graph.shaderTables.ps):
    "No index table in the metadata graph.";
  const issues=graph?.issues??[];
  $("g1s-issues").hidden=!issues.length;
  $("g1s-issues").textContent=issues.join(" ");
  const stageProgram=(stage,index)=>{
    const table=graph?.shaderTables?.[stage];
    if(index<0||!table?.consistent)return null;
    const blobIndex=table.programIndices?.[index];
    return blobIndex===null||blobIndex===undefined?null:blobs[blobIndex]??null;
  };
  function programCard(stage,index){
    const blob=stageProgram(stage,index);
    const card=node("li",undefined,"objdb-record"),head=node("div",undefined,"objdb-head");
    head.append(node("span",stage.toUpperCase(),"objdb-kind"),
      node("span",index<0?"not referenced":"program "+fmt(index)+(blob?" · blob "+fmt(blob.index)+" · "+(blob.stageLabel??"unknown stage"):""),"objdb-count"));
    card.append(head);
    if(!blob){
      if(index>=0)card.append(node("p","Program index is outside the stage table.","field-note"));
      return card;
    }
    const table=node("table",undefined,"objdb-props"),body=node("tbody");
    const add=(label,value)=>{const row=node("tr");row.append(node("th",label),node("td",value));body.append(row);};
    add("Instructions",blob.instructionCount===null||blob.instructionCount===undefined?"Unknown":fmt(blob.instructionCount));
    add("Cbuffers",blob.cbuffers.length?blob.cbuffers.map(c=>c.name+" ("+fmt(c.size)+" B, "+fmt(c.variableCount)+" var"+(c.variableCount===1?"":"s")+")").join(" · "):"none");
    const resources=type=>blob.resources.filter(resource=>resource.type===type)
      .map(resource=>resource.name+" ("+resourceTypePrefix(type)+fmt(resource.bindPoint)+")").join(" · ");
    add("Textures",resources(2)||"none");
    add("Samplers",resources(3)||"none");
    add("Inputs",signatureText(blob.inputs));
    add("Outputs",signatureText(blob.outputs));
    if(blob.programErrors.length)add("Errors",blob.programErrors.join(" · "));
    table.append(body);card.append(table);
    if((stage==="vs"||stage==="ps")&&wasmHost.available)card.append(translationBlock(stage,blob));
    return card;
  }
  // Optional WASM translation of one program. The service is created on the
  // first click; requests carry the current generation so a new selection
  // cancels queued work and discards stale results.
  function translationBlock(stage,blob){
    const wrap=node("div",undefined,"g1s-translation");
    const button=node("button","Translate "+stage.toUpperCase()+" program to GLSL");button.type="button";
    const status=node("p","","field-note");status.setAttribute("role","status");
    const output=node("pre");output.className="shader-glsl";output.hidden=true;
    button.addEventListener("click",async()=>{
      const service=wasmHost.service();
      if(!service||!item.dxbcSource){status.textContent="The DXBC source of this shader set is not retained.";return;}
      button.disabled=true;status.textContent="Translating…";
      const result=await service.request(new Uint8Array(item.dxbcSource,blob.offset,blob.size),{generation:wasmHost.generation});
      button.disabled=false;
      if(result.status==="ok"){
        const glsl=new TextDecoder().decode(result.glsl);
        output.hidden=false;output.textContent=glsl.length>200000?glsl.slice(0,200000)+"\n…":glsl;
        status.textContent="Translated "+stage.toUpperCase()+" program "+fmt(blob.index)+" · "+fmt(glsl.length)+" bytes of GLSL ES 300.";
      }else if(result.status==="cancelled"){
        status.textContent="Translation cancelled because the selection changed.";
      }else{
        status.textContent="Translation failed ("+(result.errorClass??"unknown")+(result.stage?" in "+result.stage:"")+"): "+
          (result.msg??"unknown error")+(result.retryable?" Retry is safe.":"");
      }
    });
    wrap.append(button,status,output);
    return wrap;
  }
  function renderEntry(entry){
    wasmHost.cancel();
    const host=$("g1s-detail");host.replaceChildren();
    if(!wasmHost.available)host.append(node("p",wasmHost.reason,"field-note"));
    host.append(node("p","Entry "+fmt(entry.ordinal)+" · sampler table "+
      (entry.samplerTableOffset?"0x"+entry.samplerTableOffset.toString(16):"none")+
      " · "+fmt(entry.samplers.length)+" sampler"+(entry.samplers.length===1?"":"s"),"bind-summary"));
    if(entry.samplers.length){
      const table=node("table",undefined,"objdb-props"),body=node("tbody");
      for(const sampler of entry.samplers){
        const row=node("tr");
        row.append(node("th",sampler.usageName+" ("+fmt(sampler.usage)+")"),
          node("td",sampler.name||"Unknown name"),
          node("td","sampler s"+fmt(sampler.samplerRegister)+" · texcoord "+fmt(sampler.texCoordSet)));
        body.append(row);
      }
      table.append(body);host.append(table);
    }
    const list=node("ol",undefined,"objdb-records");
    for(const stage of ["vs","ps","hs","ds"])list.append(programCard(stage,entry[stage]));
    host.append(list);
  }
  const indexRows=$("g1s-index-rows");
  if(indexEntries.length){
    pagedList(indexRows,indexEntries.length,8,"Show more index entries",i=>{
      const entry=indexEntries[i],row=node("tr"),ref=value=>value<0?"·":fmt(value);
      row.append(node("td",fmt(entry.ordinal)),node("td",ref(entry.vs)),node("td",ref(entry.ps)),
        node("td",ref(entry.hs)),node("td",ref(entry.ds)),
        node("td",entry.samplerTableOffset?"0x"+entry.samplerTableOffset.toString(16):"·"),
        node("td",fmt(entry.samplers.length)));
      const inspect=node("button","Inspect");inspect.type="button";
      inspect.addEventListener("click",()=>renderEntry(entry));
      const cell=node("td");cell.append(inspect);row.append(cell);
      indexRows.append(row);
    },"This shader set has no index entries.");
    renderEntry(indexEntries[0]);
  }else{
    indexRows.replaceChildren();
    $("g1s-detail").replaceChildren();
    if(!wasmHost.available)$("g1s-detail").append(node("p",wasmHost.reason,"field-note"));
  }
  const rows=$("g1s-rows");rows.replaceChildren();
  function appendBlob(blob){
    const row=node("tr");
    const chunkText=blob.chunks.length?blob.chunks.map(c=>c.type+" 0x"+c.offset.toString(16)+"/"+fmt(c.size)).join(" · "):"(none)";
    const instructions=blob.instructionCount===null||blob.instructionCount===undefined?"·":fmt(blob.instructionCount);
    row.append(node("td",fmt(blob.index)),node("td","0x"+blob.offset.toString(16)),
      node("td",blob.stageLabel??"unknown"),node("td",fmt(blob.size)),node("td",instructions),node("td",chunkText));
    rows.append(row);
  }
  let shown=0;
  const moreRow=node("tr"),moreCell=node("td"),more=node("button","Show more shader programs");
  moreCell.colSpan=6;more.type="button";moreCell.append(more);moreRow.append(moreCell);
  function appendPage(){
    moreRow.remove();
    const end=Math.min(shown+G1S_BLOB_PAGE,blobs.length);
    for(;shown<end;shown++)appendBlob(blobs[shown]);
    if(shown<blobs.length)rows.append(moreRow);
  }
  more.addEventListener("click",appendPage);
  appendPage();
  if(!blobs.length){
    const row=node("tr"),cell=node("td","This shader set has no DXBC programs.","bind-more");
    cell.colSpan=6;row.append(cell);rows.append(row);
  }
  $("g1s-strings").textContent=data.metadataStrings.length?
    data.metadataStrings.join(" · ")+(data.metadataStringsTruncated?" · …":""):"No printable metadata strings.";
  updateResearchFieldCounts();
}
function floatText(n){
  if(!Number.isFinite(n))return String(n);
  if(n===0)return "0";
  const a=Math.abs(n);
  return a<1e-4||a>=1e6?n.toExponential(3):String(Number(n.toFixed(4)));
}
function recordPreview(record){
  const parts=[];
  if(record.count!==undefined){
    parts.push("count "+fmt(record.count),"id 0x"+record.id.toString(16),
      fmt(record.components)+" component"+(record.components===1?"":"s"));
  }
  if(record.floats.length)parts.push("["+record.floats.map(floatText).join(", ")+"]");
  return parts.join(" · ");
}
// G1E is a read-only container listing: header summary, the size-prefixed
// block chain and the canonical {size,0,1,type} records grouped by type.
function showG1E(item){
  const data=item.data;
  $("kind-label").textContent="Effect container";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" EFFECT LISTING"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("bind-wrap").hidden=true;$("objdb-wrap").hidden=true;$("oid-wrap").hidden=true;$("g1e-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the effect listing"));
  const groups=data.groups??1;
  details([["Format","G1E effect container"],["Version",data.version],["Source",item.demo?"Synthetic":"Local file"],["Size",size(data.size)]]);
  metrics([["Blocks",fmt(data.blocks.length)],["Records",fmt(data.recordCount)],["Groups",fmt(groups)+" / "+fmt(data.count)]]);
  $("g1e-summary").textContent=fmt(data.blocks.length)+" block"+(data.blocks.length===1?"":"s")+
    " · "+fmt(data.recordCount)+" record"+(data.recordCount===1?"":"s")+
    " · "+fmt(groups)+" of "+fmt(data.count)+" group"+(data.count===1?"":"s")+
    " · directory "+fmt(data.dirSize)+" B";
  $("g1e-matrix").hidden=data.matrixIdentity;
  $("g1e-matrix").textContent=data.matrixIdentity?"":"Transform · "+data.matrix.map(floatText).join(", ");
  const notices=[];
  if(!data.complete)notices.push("Multi-group effect (N = "+fmt(data.count)+"): only "+fmt(groups)+" group"+(groups===1?"":"s")+" could be listed; the remaining "+fmt(data.trailingBytes)+" bytes use an undecoded layout.");
  else if(data.trailingBytes)notices.push("All "+fmt(groups)+" groups are listed; the remaining "+fmt(data.trailingBytes)+
    (data.tail?" bytes are a header-variant tail":" bytes have an undecoded layout")+".");
  if(data.truncated)notices.push("The record listing reached the viewer limit; later records are not displayed.");
  notice(notices.join(" "));
  const rows=$("g1e-blocks");rows.replaceChildren();
  for(const block of data.blocks){
    const row=node("tr");
    row.append(node("td",(block.group>1?"G"+block.group+" · ":"")+"0x"+block.offset.toString(16)),node("td",fmt(block.size)),
      node("td",block.recordCount===null?"not scanned":block.truncated?fmt(block.recordCount)+" (capped)":fmt(block.recordCount)),
      node("td","0x"+block.word1.toString(16)));
    rows.append(row);
  }
  if(!data.blocks.length){
    const row=node("tr"),cell=node("td","This effect container has no blocks.","bind-more");
    cell.colSpan=4;row.append(cell);rows.append(row);
  }
  const types=$("g1e-types");types.replaceChildren();
  for(const block of data.blocks){
    if(!block.types.length)continue;
    const card=node("li",undefined,"objdb-record"),details=node("details"),head=node("summary",undefined,"objdb-head");
    head.append(node("span","Block "+(block.group>1?"G"+block.group+" ":"")+"0x"+block.offset.toString(16),"objdb-kind"),
      node("span",fmt(block.recordCount)+(block.truncated?" (capped)":"")+" record"+(block.recordCount===1?"":"s")+" · "+fmt(block.size)+" B","objdb-count"));
    details.append(head);card.append(details);types.append(card);
    // Build the type table only when requested. Large containers can contain
    // thousands of distinct block/type pairs.
    details.addEventListener("toggle",()=>{
    if(!details.open||details.dataset.loaded)return;
    details.dataset.loaded="true";
    const table=node("table",undefined,"objdb-props"),thead=node("thead"),headRow=node("tr");
    for(const label of ["Type","Count","Preview"]){const th=node("th",label);th.scope="col";headRow.append(th);}
    thead.append(headRow);
    const tbody=node("tbody");
    for(const type of block.types){
      const row=node("tr");
      row.append(node("td",String(type.typeId)),node("td",fmt(type.count)),
        node("td",type.previews.map(recordPreview).filter(Boolean).join(" ; ")||"·"));
      tbody.append(row);
    }
    table.append(thead,tbody);details.append(table);
    });
  }
  if(!types.childNodes.length)types.append(node("li","No canonical records were found in this effect container.","bind-more"));
  updateResearchFieldCounts();
}
const TEXINFO_PAGE_SIZE=100;
const uvText=n=>Number.isFinite(n)?String(Number(n.toFixed(6))):String(n);
function showTexinfo(item){
  const records=item.data.records;
  $("kind-label").textContent="Texture info";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" TEXINFO"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;$("bind-wrap").hidden=true;$("objdb-wrap").hidden=true;$("oid-wrap").hidden=true;$("texinfo-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the record table"));
  const names=new Set(records.map(r=>r.name));
  let minU=Infinity,maxU=-Infinity,minV=Infinity,maxV=-Infinity,invalid=0;
  for(const r of records){
    for(const [u,v] of [[r.uv.u0,r.uv.v0],[r.uv.u1,r.uv.v1]]){
      if(Number.isFinite(u)){minU=Math.min(minU,u);maxU=Math.max(maxU,u);}else invalid++;
      if(Number.isFinite(v)){minV=Math.min(minV,v);maxV=Math.max(maxV,v);}else invalid++;
    }
  }
  const flags=new Map();
  for(const r of records)flags.set(r.flag,(flags.get(r.flag)||0)+1);
  details([["Format","TEXINFO texture-name table"],["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(records.length)],["Unique names",fmt(names.size)],
    ["Flags",[...flags].slice(0,4).map(([f,c])=>fmt(f)+" × "+fmt(c)).join(" · ")+(flags.size>4?" · …":"")||"None"]]);
  $("texinfo-summary").textContent=fmt(records.length)+" record"+(records.length===1?"":"s")+
    " · "+fmt(names.size)+" unique name"+(names.size===1?"":"s")+
    (records.length&&invalid===0?" · UV u "+uvText(minU)+"–"+uvText(maxU)+", v "+uvText(minV)+"–"+uvText(maxV):"")+
    (invalid?" · "+fmt(invalid)+" non-finite UV value"+(invalid===1?"":"s"):"")+
    (item.data.truncated?" · file declares "+fmt(item.data.declared)+" records; showing the first "+fmt(records.length):"");
  const rows=$("texinfo-rows");rows.replaceChildren();
  let shown=0;
  const moreRow=node("tr"),moreCell=node("td"),more=node("button","Show more records");
  moreCell.colSpan=7;more.type="button";moreCell.append(more);moreRow.append(moreCell);
  function appendPage(){
    moreRow.remove();
    const end=Math.min(shown+TEXINFO_PAGE_SIZE,records.length);
    for(;shown<end;shown++){
      const r=records[shown],row=node("tr");
      row.append(node("td",r.name),node("td",fmt(r.index)),node("td",uvText(r.uv.u0)),node("td",uvText(r.uv.v0)),
        node("td",uvText(r.uv.u1)),node("td",uvText(r.uv.v1)),node("td",fmt(r.flag)));
      rows.append(row);
    }
    if(shown<records.length)rows.append(moreRow);
  }
  more.addEventListener("click",appendPage);appendPage();
  if(!records.length){
    const row=node("tr"),cell=node("td","This texture info table has no records.","bind-more");
    cell.colSpan=7;row.append(cell);rows.append(row);
  }
  updateResearchFieldCounts();
}
const MTL_PAGE=100;
function showMTL(item){
  const data=item.data;
  $("kind-label").textContent="Material bindings";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" MATERIAL LIST"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;$("bind-wrap").hidden=true;$("objdb-wrap").hidden=true;$("oid-wrap").hidden=true;$("mtl-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the material list"));
  details([["Format","MTL material binding list"],["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Materials",fmt(data.materialCount)],["Stages",fmt(data.stageCount)],["Trailing pairs",fmt(data.trailingCount)]]);
  $("mtl-summary").textContent=fmt(data.materialCount)+" materials · "+fmt(data.stageCount)+" stages · "+fmt(data.trailingCount)+" trailing pairs ("+fmt(data.trailingFirstCount)+" C + "+fmt(data.trailingSecondCount)+" D)";
  function paginate(host,total,append,empty){
    host.replaceChildren();let shown=0;
    const moreRow=node("tr"),cell=node("td"),button=node("button","Show more");
    cell.colSpan=3;button.type="button";cell.append(button);moreRow.append(cell);
    function page(){moreRow.remove();const end=Math.min(total,shown+MTL_PAGE);for(;shown<end;shown++)append(host,shown);if(shown<total)host.append(moreRow);}
    button.addEventListener("click",page);page();
    if(!total){const row=node("tr"),c=node("td",empty,"bind-more");c.colSpan=3;row.append(c);host.append(row);}
  }
  paginate($("mtl-rows"),data.materials.length,(host,i)=>{
    const m=data.materials[i],row=node("tr"),cell=node("td");
    const details=node("details"),summary=node("summary","Inspect stages");
    details.append(summary);cell.append(details);
    let loaded=false;
    details.addEventListener("toggle",()=>{
      if(!details.open||loaded)return;loaded=true;
      const text=node("div");details.append(text);let shown=0;
      const more=node("button","Show more stages");more.type="button";
      function page(){more.remove();const end=Math.min(m.stages.length,shown+64);text.append(node("p",m.stages.slice(shown,end).join(", ")||"None"));shown=end;if(shown<m.stages.length)details.append(more);}
      more.addEventListener("click",page);page();
    });
    row.append(node("td",m.hashHex),node("td",fmt(m.stages.length)),cell);host.append(row);
  },"This binding list has no material records.");
  paginate($("mtl-trailing-rows"),data.trailingCount,(host,i)=>{
    const p=readMTLPair(data,i),row=node("tr");
    row.append(node("td",p.group),node("td",fmt(p.first)),node("td","0x"+p.second.toString(16).padStart(8,"0")));host.append(row);
  },"No trailing pairs.");
  updateResearchFieldCounts();
}
const fmtVector=vec=>vec.map(x=>fmt(x)).join(", ");
function showG1CO(item){
  const data=item.data,counts=data.counts??{},shapes=data.shapes;
  collisionItemId=item.id;
  collisionShapes=shapes.length?shapes:null;
  $("viewport").classList.remove("demo-preview");
  $("kind-label").textContent="Collision";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(shapes.length?" COLLISION VIEW":" COLLISION SHAPES"));
  $("texture-wrap").hidden=true;$("bind-wrap").hidden=true;$("objdb-wrap").hidden=true;$("oid-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  details([["Format","G1CO collision"],["Variant",data.variant+(data.subtype!==null?" · subtype "+data.subtype:"")],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  if(data.variant==="HLP_3")metrics([["Vertices",fmt(counts.vertices)],["Triangles",fmt(counts.triangles)],["Max index",fmt(counts.maxIndex)]]);
  else if(data.variant==="HVB_2")metrics([["Nodes",fmt(counts.nodes)],["Node stride",fmt(data.header.nodeStride)],["Node table",fmt(data.header.nodeTable)]]);
  else metrics([["Subtype",String(data.subtype)],["Drawable shapes",fmt(data.shapes.length)]]);
  const summary=[data.variant+(data.subtype!==null?" subtype "+data.subtype:"")];
  if(data.variant==="HLP_3")summary.push(fmt(counts.vertices)+" vertices",fmt(counts.triangles)+" triangles",fmt(counts.maxIndex)+" max index");
  if(data.variant==="HVB_2")summary.push(fmt(counts.nodes)+" nodes");
  if(data.bounds)summary.push("bbox diagonal "+fmt(data.bounds.diagonal)+" units");
  $("g1co-summary").textContent=summary.join(" · ");
  $("g1co-panel").hidden=false;
  const rows=$("g1co-rows");rows.replaceChildren();
  const addRow=(name,text)=>{const row=node("tr");row.append(node("td",name),node("td",text));rows.append(row);};
  for(const shape of data.shapes){
    if(shape.type==="hull")addRow("Triangle hull",fmt(counts.vertices)+" vertices · "+fmt(counts.triangles)+" triangles · T = 2V - 4");
    else if(shape.type==="box")addRow("Oriented box","centre ("+fmtVector(shape.center)+") · extents ("+fmtVector(shape.extents)+") · rotation orthonormal, det +1");
    else if(shape.type==="capsule")addRow("Capsule-like","position ("+fmtVector(shape.position)+") · axis ("+fmtVector(shape.axis)+") · scalars "+shape.scalars.map(fmt).join(" / ")+" · radius Unknown");
  }
  if(data.bounds)addRow("Bounds","min ("+fmtVector(data.bounds.min)+") · max ("+fmtVector(data.bounds.max)+") · diagonal "+fmt(data.bounds.diagonal)+" units");
  for(const warning of data.warnings)addRow("Warning",warning);
  for(const unknown of data.unknown)addRow("Unknown",unknown);
  if(!data.shapes.length&&!data.warnings.length){
    const row=node("tr"),cell=node("td",data.variant==="HVB_2"?"HVB_2 internals are Unknown; nothing is drawn.":"No drawable shapes.","bind-more");
    cell.colSpan=2;row.append(cell);rows.append(row);
  }
  if(data.warnings.length)notice(data.warnings.join(" "));
  // A standalone 3D view frames hulls and boxes by themselves; the listing in
  // the summary section keeps the per-shape summary for every variant.
  const standalone=shapes.some(shape=>shape.type==="hull"||shape.type==="box"||shape.type==="capsule");
  if(standalone){
    $("model-canvas").hidden=false;$("g1co-wrap").hidden=true;$("ktsr-wrap").hidden=true;
    $("view-hint").replaceChildren(node("span","Drag to orbit · scroll to zoom · shift + drag to pan · F resets"));
    try{
      const vp=ensureViewport();
      vp.grid=false;$("grid-button").setAttribute("aria-pressed","false");
      if(!collisionModelId)vp.setModel([]);
      vp.setCollisionShapes(shapes);
      vp.setCollisionVisible($("collision-overlay").checked);
      if(!collisionModelId)vp.frameCollision();
    }catch(e){viewError(e.message);}
  }else{
    $("model-canvas").hidden=true;$("g1co-wrap").hidden=false;
    $("g1co-view-note").textContent=data.variant==="HVB_2"?
      "HVB_2 node internals are Unknown; only the verified header constants are listed.":
      "No 3D preview for this variant; the listing below has the decoded fields.";
    $("view-hint").replaceChildren(node("span","Arrow keys scroll the shape table"));
    if(viewport){viewport.setCollisionShapes(collisionShapes);viewport.setCollisionVisible($("collision-overlay").checked);}
  }
  $("collision-controls").hidden=!collisionShapes;
  $("collision-source").textContent=collisionShapes?"Overlay from "+item.name+".":"";
  updateResearchFieldCounts();
}
const LIST_PAGE=100;
function pagedMore(host,total,colspan,label,append,empty){
  host.replaceChildren();
  if(!total){const row=node("tr"),cell=node("td",empty,"bind-more");cell.colSpan=colspan;row.append(cell);host.append(row);return;}
  let shown=0;
  const moreRow=node("tr"),moreCell=node("td"),more=node("button",label);
  more.type="button";moreCell.colSpan=colspan;moreCell.append(more);moreRow.append(moreCell);
  function page(){
    moreRow.remove();
    const end=Math.min(shown+LIST_PAGE,total);
    for(;shown<end;shown++)append(shown);
    if(shown<total)host.append(moreRow);
  }
  more.addEventListener("click",page);
  page();
}
// G1MX is a pack of complete G1M models. One entry is previewed at a time
// through the normal model path; the pack itself stays the selected item.
// Parsed entries are cached on the pack item so mesh-group state survives
// switching entries.
function g1mxView(item,index,entry){
  if(!item.g1mxViews)item.g1mxViews=new Map();
  let view=item.g1mxViews.get(index);
  if(!view){
    const data=parseG1M(entry.view);
    const cost=estimateG1MPreviewBytes(data);
    if(sessionUsage()+cost>MAX_SESSION)throw new Error("Decoded model exceeds the session memory budget.");
    view={...item,kind:"model",name:item.name+" · model "+index,size:entry.size,g1mxModelIndex:index,data};
    item.cost+=cost;
    item.g1mxViews.set(index,view);
  }
  return view;
}
function showG1MX(item){
  const select=$("g1mx-entry");
  select.replaceChildren();
  for(const model of item.data.models)
    select.append(option(model.index,"Model "+model.index+" · _M1G"+model.version+" · "+size(model.size)));
  select.value="0";
  showG1MXEntry(item,0);
}
function showG1MXEntry(item,index){
  const entry=item.data.models[index];
  if(!entry)return;
  $("g1mx-entry-label").hidden=false;$("g1mx-entry-note").hidden=false;
  $("g1mx-entry").value=String(index);
  let view=null,error="";
  try{view=g1mxView(item,index,entry);}catch(e){error=e.message;}
  if(!view){
    viewError(error);
    $("kind-label").textContent="Model pack";
    $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" G1MX MODEL PACK"));
    details([["Format","G1MX model pack"],["Model",index+" of "+item.data.models.length],["Decode error",error],
      ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
    syncStatusCounts();
    return;
  }
  // Each pack entry is a fresh model view: reset the cloth toggles to their
  // defaults (the same reset show() applies when the asset changes).
  $("cloth-mesh-overlay").checked=false;
  $("cloth-reconstruct-overlay").checked=true;
  showModel(view);
  $("g1mx-entry-label").hidden=false;$("g1mx-entry-note").hidden=false;
  $("label-model").hidden=true;
  $("kind-label").textContent="Model pack";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" G1MX MODEL VIEW"));
}
// G1P is a listing: the global word block plus per-part, joint-like and index
// records. Most record fields are Unknown, so only evidence-backed fields are
// named and the raw words stay available.
function showG1P(item){
  const data=item.data;
  $("kind-label").textContent="Physics parameters";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" G1P LISTING"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("g1p-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the parameter tables"));
  details([["Format","G1P physics parameters"],["Container","_P1G0000"],["Source",item.demo?"Synthetic":"Local file"],
    (item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["EP1G records",fmt(data.ep.count)],["JP1G records",fmt(data.jp.count)],["GP1G records",fmt(data.gp.count)]]);
  $("g1p-summary").textContent=fmt(data.ep.count)+" part records · "+fmt(data.jp.count)+" joint-like records · "+
    fmt(data.gp.count)+" index records · record meanings mostly Unknown";
  const gravity=data.sp.words[1];
  $("g1p-note").textContent="SP1G word 1 = "+floatText(gravity.f32)+" ("+gravity.hex+
    "), a gravity-like value decoded as-is and left unnamed. Words are shown as hex, f32 and u32.";
  // .g1p and .g1cox of one breakable share a base name. When both are open
  // their counts can be compared without a join UI.
  const stem=name=>String(name).replace(/\.[^.]+$/,"").toLowerCase();
  const cox=library.find(x=>!x.demo&&x.kind==="g1cox"&&stem(x.name)===stem(item.name));
  if(cox)$("g1p-note").textContent+=" Open .g1cox has "+fmt(cox.data.entryCount)+" entries and EP1G has "+
    fmt(data.ep.count)+" records"+(cox.data.entryCount===data.ep.count?" (equal).":" (different).");
  const sp=$("g1p-sp-rows");sp.replaceChildren();
  for(const word of data.sp.words){
    const row=node("tr");
    row.append(node("td",fmt(word.index)),node("td",word.hex),node("td",floatText(word.f32)),node("td",fmt(word.u32)));
    sp.append(row);
  }
  pagedMore($("g1p-ep-rows"),data.ep.count,5,"Show more part records",i=>{
    const r=data.ep.records[i],row=node("tr");
    row.append(node("td",fmt(i)),node("td","("+fmtVector(r.position)+")"),node("td",floatText(r.kind)),
      node("td",fmt(r.noModel)),node("td",fmt(r.secondIndex)));
    $("g1p-ep-rows").append(row);
  },"This file has no EP1G records.");
  pagedMore($("g1p-jp-rows"),data.jp.count,4,"Show more joint records",i=>{
    const r=data.jp.records[i],row=node("tr");
    row.append(node("td",fmt(i)),node("td",fmt(r.a)),node("td",fmt(r.b)),node("td","("+fmtVector(r.vector)+")"));
    $("g1p-jp-rows").append(row);
  },"This file has no JP1G records.");
  pagedMore($("g1p-gp-rows"),data.gp.count,2,"Show more index records",i=>{
    const row=node("tr");row.append(node("td",fmt(i)),node("td",fmt(data.gp.records[i].value)));
    $("g1p-gp-rows").append(row);
  },"This file has no GP1G records.");
  if(data.warnings.length)notice(data.warnings.join(" "));
  updateResearchFieldCounts();
}
// G1COX is a list of transforms, each followed by an embedded OC1G collision
// blob. The decoded shapes are placed by their entry transform and drawn with
// the same collision overlay as G1CO.
function showG1COX(item){
  const data=item.data;
  const shapes=[];
  for(const entry of data.entries)shapes.push(...entryCollisionShapes(entry));
  collisionItemId=item.id;
  collisionShapes=shapes.length?shapes:null;
  $("viewport").classList.remove("demo-preview");
  $("kind-label").textContent="Compound collision";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(shapes.length?" COLLISION VIEW":" COLLISION LISTING"));
  $("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("g1cox-wrap").hidden=false;
  details([["Format","G1COX compound collision"],["Flags word",fmt(data.flags)+" (Unknown)"],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Entries",fmt(data.entryCount)],["Hull blobs",fmt(data.counts.hulls)],["Primitive blobs",fmt(data.counts.primitives)]]);
  $("g1cox-summary").textContent=fmt(data.entryCount)+" entries · "+fmt(data.counts.hulls)+" hull · "+
    fmt(data.counts.primitives)+" primitive · "+fmt(data.counts.failed)+" undecoded · "+fmt(shapes.length)+" drawable shapes";
  pagedMore($("g1cox-rows"),data.entryCount,5,"Show more entries",i=>{
    const e=data.entries[i],row=node("tr");
    const inner=e.error?"Undecoded":e.variant+(e.subtype!==null?" subtype "+e.subtype:"");
    row.append(node("td",fmt(i)),node("td",inner),node("td",fmt(e.span)),
      node("td","("+fmtVector(e.position)+")"),node("td",e.identity?"identity":"("+fmtVector(e.quaternion)+")"));
    $("g1cox-rows").append(row);
  },"This file has no entries.");
  if(shapes.length){
    $("model-canvas").hidden=false;
    $("view-hint").replaceChildren(node("span","Drag to orbit · scroll to zoom · shift + drag to pan · F resets"));
    try{
      const vp=ensureViewport();
      vp.grid=false;$("grid-button").setAttribute("aria-pressed","false");
      if(!collisionModelId)vp.setModel([]);
      vp.setCollisionShapes(shapes);
      vp.setCollisionVisible($("collision-overlay").checked);
      if(!collisionModelId)vp.frameCollision();
    }catch(e){viewError(e.message);}
  }else{
    $("model-canvas").hidden=true;
    $("view-hint").replaceChildren(node("span","Arrow keys scroll the entry table"));
    if(viewport){viewport.setCollisionShapes(null);viewport.setCollisionVisible($("collision-overlay").checked);}
  }
  $("collision-controls").hidden=!collisionShapes;
  $("collision-source").textContent=collisionShapes?"Overlay from "+item.name+".":"";
  if(data.warnings.length)notice(data.warnings.slice(0,3).join(" ")+(data.warnings.length>3?" More warnings were counted.":""));
  updateResearchFieldCounts();
}
// KSCL is a node-tree inspector: the container, the type-8 node table and the
// inline names are decoded, and the evidence-backed geometry words feed a
// clearly labelled 2D layout preview. Nothing is written back to the data.
function showKSCL(item){
  const data=item.data;
  const kf=v=>fmt(Math.round(v*1000)/1000);
  $("kind-label").textContent="Node tree";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" KSCL NODE TREE"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("kscl-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the node tree"));
  const census=Object.entries(data.typeCensus).sort((a,b)=>Number(a[0])-Number(b[0]))
    .map(([type,count])=>"type "+type+": "+fmt(count)).join(" · ");
  details([["Format","KSCL node tree"],["Version",data.version],["Records",fmt(data.counts.records)+" ("+census+")"],
    ["Nodes",fmt(data.counts.nodes)+" of "+fmt(data.counts.declaredNodes)],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(data.counts.records)],["Nodes",fmt(data.counts.nodes)],["Max depth",fmt(data.counts.maxDepth)]]);
  $("kscl-summary").textContent="LCSK "+data.version+" · "+fmt(data.counts.records)+" records · "+
    fmt(data.counts.nodes)+" nodes · max depth "+fmt(data.counts.maxDepth)+
    " · "+fmt(data.nodeTable.names.length)+" names";
  $("kscl-evidence").textContent="Evidence: child count = entry word [12] high u16 and parent = word [11] high u16 (Verified; the parent matches the preorder tree in the corpus) · "+
    "size (w,h) = word [10] u16 pair (Strongly supported) · "+
    "offset px = words [1]/[2] from the parent anchor, y-up (Strongly supported; y-up rests on naming evidence) · "+
    "rotation = words [6]/[7] sin/cos (sin^2+cos^2=1 Verified; rotation semantics Strongly supported) · "+
    "scale = words [8]/[9] (Strongly supported) · "+
    "anchor = word [11] low u16, 3x3 grid, 0x1111 = center (Strongly supported enum; the exact anchor application is Hypothesis).";
  $("kscl-preview-note").textContent="Preview (Hypothesis): boxes = [10] size, anchor dots and rotation ticks in the centered screen space; "+
    "Raw uses the stored offsets only, Composed accumulates parent rotation and scale. "+
    "Measured confidence: anchor point inside the parent rect in 93.5% of 5,332 pairs; full-rect containment 66-71%. "+
    "The tree, names, parent/child links and the size and offset readings are Verified or Strongly supported; the computed screen rect, anchor application, y sign and rotation/scale composition are Hypothesis.";
  drawKSCL(data);
  // Bound both DOM size and indentation for deeply nested layouts.
  pagedList($("kscl-rows"),data.nodes.length,5,"Show more nodes",i=>{
    const n=data.nodes[i],row=node("tr");
    const indent="\u00a0\u00a0".repeat(Math.min(n.depth,16))+(n.depth>16?"… ":"");
    const anchor=n.anchorCode===null?null:anchorGrid(n.anchorCode);
    row.append(node("td",fmt(n.ordinal)),node("td",indent+(n.name??"")),
      node("td",fmt(n.depth)),
      node("td",n.parent===null?"root":fmt(n.parent)),
      node("td",fmt(n.childCount)),
      node("td",n.size?"("+fmt(n.size[0])+", "+fmt(n.size[1])+")":"Unknown"),
      node("td",n.offset?"("+kf(n.offset[0])+", "+kf(n.offset[1])+")":"Unknown"),
      node("td",n.rotation?"("+kf(n.rotation.sin)+", "+kf(n.rotation.cos)+")":"Unknown"),
      node("td",n.scale?"("+kf(n.scale[0])+", "+kf(n.scale[1])+")":"Unknown"),
      node("td",anchor===null?"Unknown":"0x"+anchor.code.toString(16).padStart(4,"0")+" → ("+anchor.x+", "+anchor.y+")"));
    $("kscl-rows").append(row);
  },"This file has no decodable nodes.");
  if(data.warnings.length)notice(data.warnings.slice(0,3).join(" ")+(data.warnings.length>3?" More warnings were counted.":""));
}
const KSCL_FAMILY_COLORS=[[/^NUL/,"#8a9bb8"],[/^PIC/,"#c9a35b"],[/^TXT/,"#6fa8c9"],[/^WIN/,"#a58bc9"]];
function ksclFamilyColor(name){
  for(const [pattern,color] of KSCL_FAMILY_COLORS)if(pattern.test(name??""))return color;
  return "#9aa7b8";
}
// Canvas 2D approximation: axis-aligned boxes, anchor dots and rotation ticks
// in the centered y-up space, scaled to fit. Exact placement is a Hypothesis.
function drawKSCL(data){
  const canvas=$("kscl-canvas"),ctx=canvas?.getContext?.("2d");
  if(!ctx)return;
  const mode=$("kscl-mode")?.value==="composed"?"composed":"raw";
  const layout=layoutKSCL(data.nodes,{mode});
  const width=canvas.width||960,height=canvas.height||540,pad=14;
  const scale=Math.min((width-pad*2)/Math.max(1,layout.viewport.width),(height-pad*2)/Math.max(1,layout.viewport.height));
  const toX=x=>width/2+x*scale,toY=y=>height/2-y*scale;
  ctx.clearRect(0,0,width,height);
  ctx.lineWidth=1;
  ctx.strokeStyle="#39415a";
  ctx.setLineDash?.([4,4]);
  ctx.strokeRect(toX(-layout.viewport.width/2),toY(layout.viewport.height/2),layout.viewport.width*scale,layout.viewport.height*scale);
  ctx.setLineDash?.([]);
  for(const entry of layout.entries){
    const box=entry.box;
    ctx.globalAlpha=Math.max(0.3,1-entry.depth*0.09);
    ctx.strokeStyle=ksclFamilyColor(entry.name);
    ctx.strokeRect(toX(box.x),toY(box.y+box.height),Math.max(0,box.width*scale),Math.max(0,box.height*scale));
    const px=toX(entry.anchor.x),py=toY(entry.anchor.y);
    ctx.fillStyle="#e8e2d4";
    ctx.beginPath();ctx.arc(px,py,2.5,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle="#e8b04b";
    ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px+entry.rotation.cos*12,py-entry.rotation.sin*12);ctx.stroke();
  }
  ctx.globalAlpha=1;
}
const KTSR_LIST_LIMIT=100;
let ktsrAudio=null,ktsrSource=null,ktsrCache=null,ktsrPlayback=0,ktsrPage=0;
function stopKtsrSource(){
  if(ktsrSource){try{ktsrSource.stop();}catch{}ktsrSource=null;}
}
function stopKtsrAudio(){
  // Invalidate any decode in flight, then release the source.
  ktsrPlayback++;
  stopKtsrSource();
  // Reuse the context without suspending it during selection changes.
}
function ktsrEntryIndex(){const value=$("ktsr-entry").value;const n=Number(value);return value!==""&&Number.isSafeInteger(n)&&n>=0?n:-1;}
function ktsrStatus(message,state=""){
  const el=$("ktsr-play-status");if(!el)return;
  el.textContent=message;el.dataset.state=state;
}
function ktsrSelectedStream(){
  const item=selected();if(item?.kind!=="ktsr")return null;
  const index=ktsrEntryIndex(),key=item.id+":"+index;
  if(index<0||index>=item.data.entries.length){notice("Enter a valid entry index.");return null;}
  if(ktsrCache?.key===key)return ktsrCache.stream;
  try{
    const stream=buildOggStream(item.data,index);
    ktsrCache={key,stream};return stream;
  }catch(error){notice("Could not assemble this Ogg stream: "+(error?.message||error));return null;}
}
async function playKtsrEntry(){
  const stream=ktsrSelectedStream();if(!stream)return;
  if(!stream.playable){notice(stream.reason);return;}
  const Context=window.AudioContext??window.webkitAudioContext;
  if(typeof Context!=="function"){notice("This browser has no Web Audio support.");return;}
  const index=ktsrEntryIndex(),generation=++ktsrPlayback;
  stopKtsrSource();
  try{
    ktsrAudio??=new Context();
    if(ktsrAudio.state==="suspended")await ktsrAudio.resume();
    // decodeAudioData detaches its input, so hand it a copy.
    const buffer=await ktsrAudio.decodeAudioData(stream.bytes.slice().buffer);
    // The selection or a newer play may have superseded this decode.
    if(generation!==ktsrPlayback)return;
    stopKtsrSource();
    const source=ktsrAudio.createBufferSource();
    source.buffer=buffer;source.connect(ktsrAudio.destination);source.start();
    ktsrSource=source;
    source.onended=()=>{if(ktsrSource===source){ktsrSource=null;ktsrStatus("Finished entry "+index+".","ok");}};
    ktsrStatus("Playing entry "+index+" · "+buffer.duration.toFixed(2)+" s · "+buffer.numberOfChannels+" channel"+(buffer.numberOfChannels===1?"":"s")+".","ok");
  }catch(error){
    if(generation!==ktsrPlayback)return;
    ktsrStatus("");
    notice("Could not decode this Ogg stream: "+(error?.message||error));
  }
}
function saveKtsrEntry(){
  const item=selected(),stream=ktsrSelectedStream();
  if(!item||!stream?.blob)return;
  if(!stream.playable){notice(stream.reason);return;}
  saveBlob(stream.blob,item.name.replace(/\.[^.]+$/,"")+"_"+ktsrEntryIndex()+".ogg");
  ktsrStatus("Saved entry "+ktsrEntryIndex()+" as Ogg.","ok");
}
function showKTSR(item){
  const bank=item.data,ogg=bank.family==="ogg";
  stopKtsrAudio();ktsrCache=null;
  $("kind-label").textContent="Sound bank";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(ogg?" OGG BANK":"NODE BANK"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("bind-wrap").hidden=true;$("objdb-wrap").hidden=true;$("oid-wrap").hidden=true;$("ktsr-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span",ogg?"Choose an entry to play or save its Ogg stream":"Arrow keys scroll the entry table"));
  details([["Format","KTSR sound bank"],["Wrapper",bank.wrapper?bank.wrapper+" (SRS)":"None (bare KTSR)"],
    ["Container",bank.container==="idrk"?"IDRK record":bank.container==="srs"?"SRS wrapper":"Raw"],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  if(ogg){
    metrics([["Stream blocks",fmt(bank.entries.length)],["Ogg pages",fmt(bank.pageCount)],
      ["Sample rate",bank.sampleRates.length?bank.sampleRates.map(rate=>fmt(rate)+" Hz").join(", "):"Unknown"],
      ["Blocksizes",bank.blocksizes.length?bank.blocksizes.join(", "):"Unknown"]]);
    $("ktsr-summary").textContent=fmt(bank.entries.length)+" stream block"+(bank.entries.length===1?"":"s")+
      " · "+fmt(bank.pageCount)+" Ogg page"+(bank.pageCount===1?"":"s")+" · "+bank.codecLabel;
    $("ktsr-note").textContent="The first 0x100 bytes of each stream are XOR-obfuscated and are recovered before playback or saving. Header packets may span pages.";
    $("ktsr-controls").hidden=false;
    const input=$("ktsr-entry");input.min="0";input.max=String(Math.max(0,bank.entries.length-1));input.value="0";
    input.disabled=$("ktsr-play").disabled=$("ktsr-save").disabled=bank.entries.length===0;
    const first=bank.entries[0]?.identification;
    ktsrStatus(first?"Entry 0: "+fmt(first.channels)+" channel"+(first.channels===1?"":"s")+" · "+fmt(first.sampleRate)+" Hz · blocksizes "+first.smallBlock+"/"+first.largeBlock+".":"Entry 0 has no identification header.","");
  }else{
    metrics([["Records",fmt(bank.nodeCount)],["Covered",size(bank.covered)],
      ["Sample rate",bank.sampleRateAt===null?"Not found":"48000 at 0x"+bank.sampleRateAt.toString(16)],
      ["Trailing",size(bank.trailing)]]);
    $("ktsr-summary").textContent=fmt(bank.nodeCount)+" record"+(bank.nodeCount===1?"":"s")+" · "+bank.codecLabel;
    $("ktsr-note").textContent="Records are {u32 type, u32 size} nodes whose size includes the 16-byte header. "+
      "The node semantics and any codec parameters are unknown; the codec label is a heuristic, not an identification.";
    $("ktsr-controls").hidden=true;ktsrStatus("");
  }
  if(bank.familyNote)$("ktsr-note").textContent+=" "+bank.familyNote;
  ktsrPage=0;renderKtsrRows(bank);
  updateResearchFieldCounts();
}
function renderKtsrRows(bank){
  const ogg=bank.family==="ogg",rows=$("ktsr-rows");rows.replaceChildren();
  const entries=ogg?bank.entries:bank.records;
  const shown=entries.slice(ktsrPage*KTSR_LIST_LIMIT,(ktsrPage+1)*KTSR_LIST_LIMIT);
  for(const entry of shown){
    const row=node("tr");
    if(ogg){
      const id=entry.identification;
      row.append(node("td",String(entry.index)),node("td","0x"+entry.offset.toString(16)),
        node("td",size(entry.totalSize)),
        node("td",fmt(entry.pages)+" page"+(entry.pages===1?"":"s")+" · seq "+entry.firstSeq+"-"+entry.lastSeq+
          (entry.eos?" · EOS":"")+" · "+(id?fmt(id.channels)+" ch · "+fmt(id.sampleRate)+" Hz · "+id.smallBlock+"/"+id.largeBlock:"headers unverified")));
    }else{
      row.append(node("td",String(entry.index)),node("td","0x"+entry.offset.toString(16)),
        node("td",size(entry.size)),node("td","type "+hash8(entry.type)+" · payload "+size(entry.payload)));
    }
    rows.append(row);
  }
  if(!shown.length){
    const row=node("tr"),cell=node("td","This sound bank has no entries.","bind-more");
    cell.colSpan=4;row.append(cell);rows.append(row);
  }
  if(entries.length>KTSR_LIST_LIMIT){
    const row=node("tr"),cell=node("td",undefined,"bind-more");
    cell.colSpan=4;
    const previous=node("button","Previous"),next=node("button","Next");
    previous.type=next.type="button";
    previous.disabled=ktsrPage===0;next.disabled=(ktsrPage+1)*KTSR_LIST_LIMIT>=entries.length;
    previous.addEventListener("click",()=>{ktsrPage--;renderKtsrRows(bank);});
    next.addEventListener("click",()=>{ktsrPage++;renderKtsrRows(bank);});
    cell.append(previous,document.createTextNode(" "+fmt(ktsrPage*KTSR_LIST_LIMIT+1)+"–"+
      fmt(Math.min((ktsrPage+1)*KTSR_LIST_LIMIT,entries.length))+" of "+fmt(entries.length)+" "),next);
    row.append(cell);rows.append(row);
  }
}
// KTS is a read-only slot listing: the GSTK header, the four fixed prologue
// rows plus extras, and a category reading only where the survey supports one.
let ktsPage=0;
function showKTS(item){
  const data=item.data,records=data.records;
  $("kind-label").textContent="Slot table";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" SLOT TABLE"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("bind-wrap").hidden=true;$("objdb-wrap").hidden=true;$("oid-wrap").hidden=true;
  $("g1s-wrap").hidden=true;$("g1e-wrap").hidden=true;$("kts-wrap").hidden=false;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the slot table"));
  details([["Format","GSTK texture-slot table (KTS)"],["Source",item.demo?"Synthetic":"Local file"],["Size",size(item.size)]]);
  const categories=new Set(records.map(r=>r.a)),cValues=new Set(records.map(r=>r.c));
  metrics([["Slots",fmt(records.length)],["Flagged",fmt(data.flaggedCount)],["Categories",fmt(categories.size)]]);
  $("kts-summary").textContent="GSTK · "+fmt(records.length)+" slot"+(records.length===1?"":"s")+
    " · layout "+layoutSignature(records)+
    " · header 0x"+data.reserved0.toString(16)+" / 0x"+data.countHigh.toString(16)+" / 0x"+data.trailer.toString(16)+
    (records.length&&cValues.size===1?" · c 0x"+[...cValues][0].toString(16).padStart(8,"0"):"");
  // A KTID table is a dense per-slot object list, so a count-matched open
  // table can be shown beside the slots. This is positional only: the KTID
  // hash function is not cracked, so the join is not a verified mapping.
  const candidates=library.filter(x=>!x.demo&&x.kind==="ktid"&&x.data.records.length===records.length);
  const ktid=candidates.length===1?candidates[0]:null;
  $("kts-join").hidden=false;
  $("kts-join").textContent=ktid?
    "KTID object column: count-matched join with "+ktid.name+" ("+fmt(records.length)+" entries) · positional, not a verified mapping.":
    candidates.length?"KTID object column unresolved: "+fmt(candidates.length)+" open KTID tables have "+fmt(records.length)+" entries.":
    "KTID object column unresolved: open a .ktid table with "+fmt(records.length)+" entries to join by count.";
  ktsPage=0;renderKTSRows(records,ktid);
  updateResearchFieldCounts();
}
function renderKTSRows(records,ktid){
  const rows=$("kts-rows");rows.replaceChildren();
  const limit=100,start=ktsPage*limit;
  records.slice(start,start+limit).forEach((record,i)=>{
    const position=start+i;
    const category=categoryLabel(record.a),row=node("tr");
    const indexText=fmt(record.index)+(record.flagged?" (0x"+record.index.toString(16)+") · 0x10000 flag - unknown":"");
    row.append(node("td",fmt(position)),node("td",indexText),node("td",fmt(record.a)),node("td",fmt(record.b)),
      node("td","0x"+record.c.toString(16).padStart(8,"0")),
      node("td",category.label+" · "+category.confidence),
      node("td",ktid?hash8(ktid.data.records[position].object):"·"));
    rows.append(row);
  });
  if(!records.length){
    const row=node("tr"),cell=node("td","This slot table has no records.","bind-more");
    cell.colSpan=7;row.append(cell);rows.append(row);
  }
  if(records.length>limit){
    const row=node("tr"),cell=node("td",undefined,"bind-more");
    cell.colSpan=7;
    const previous=node("button","Previous"),next=node("button","Next");
    previous.type=next.type="button";
    previous.disabled=ktsPage===0;next.disabled=start+limit>=records.length;
    previous.addEventListener("click",()=>{ktsPage--;renderKTSRows(records,ktid);});
    next.addEventListener("click",()=>{ktsPage++;renderKTSRows(records,ktid);});
    cell.append(previous,document.createTextNode(" "+fmt(start+1)+"–"+fmt(Math.min(start+limit,records.length))+" of "+fmt(records.length)+" "),next);
    row.append(cell);rows.append(row);
  }
}
function pagedList(host,total,colspan,label,append,empty){
  host.replaceChildren();
  if(!total){const row=node("tr"),cell=node("td",empty,"bind-more");cell.colSpan=colspan;row.append(cell);host.append(row);return;}
  let start=0;
  const controls=node("tr"),cell=node("td",undefined,"bind-more");cell.colSpan=colspan;
  const previous=node("button","Previous"),next=node("button","Next"),range=node("span");
  previous.type=next.type="button";cell.append(previous,range,next);controls.append(cell);
  function page(){
    host.replaceChildren();
    const end=Math.min(start+LIST_PAGE,total);
    for(let i=start;i<end;i++)append(i);
    if(total>LIST_PAGE){
      previous.disabled=start===0;next.disabled=end===total;
      range.textContent=" "+fmt(start+1)+"–"+fmt(end)+" of "+fmt(total)+" ";
      host.append(controls);
    }
  }
  previous.addEventListener("click",()=>{start=Math.max(0,start-LIST_PAGE);page();(previous.disabled?next:previous).focus();});
  next.addEventListener("click",()=>{start+=LIST_PAGE;page();(next.disabled?previous:next).focus();});
  cell.setAttribute("aria-label",label.replace(/^Show more /,"Browse "));
  page();
}
// GRP is a bare record array: hash, p, n, q, 0, m, q2, 0 per 32-byte record.
// The field meanings are Unknown; q2 != q and m > n are counted as warnings.
function showGRP(item){
  const data=item.data;
  $("kind-label").textContent="Group descriptors";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" GRP LISTING"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("grp-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the descriptor table"));
  const hashes=new Set(data.records.map(r=>r.hash));
  details([["Format","GRP group descriptors"],["Source",item.demo?"Synthetic":"Local file"],
    (item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(data.recordCount)],["Distinct hashes",fmt(hashes.size)],["Warnings",fmt(data.warningCount)]]);
  $("grp-summary").textContent=fmt(data.recordCount)+" record"+(data.recordCount===1?"":"s")+
    " · "+fmt(hashes.size)+" distinct hash"+(hashes.size===1?"":"es")+" · field meanings Unknown";
  if(data.warningCount)notice(data.warnings.join(" ")+
    (data.warningCount>data.warnings.length?" More warnings were counted.":""));
  pagedList($("grp-rows"),data.recordCount,7,"Show more descriptors",i=>{
    const r=data.records[i],row=node("tr");
    row.append(node("td",fmt(i)),node("td",r.hashHex),node("td",fmt(r.p)),node("td",fmt(r.n)),
      node("td",fmt(r.q)),node("td",fmt(r.m)),node("td",fmt(r.q2)));
    $("grp-rows").append(row);
  },"This descriptor table has no records.");
  updateResearchFieldCounts();
}
// SID (.133d2c3b) is a shader bind table: a 12-byte header
// {u32 0, u32 strideWords, u32 count} then count records of strideWords u32
// words. col0 is a shader ID and col1 a kidsobjdb object ID (both Strongly
// supported); any further words are Unknown. The panel only lists structure.
function showSID(item){
  const data=item.data;
  $("kind-label").textContent="Shader bind table";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" SID LISTING"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("sid-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the bind table"));
  details([["Format","SID shader bind table"],["Source",item.demo?"Synthetic":"Local file"],
    ["Stride",data.strideWords+" words ("+data.recordBytes+" bytes per record)"],
    (item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(data.recordCount)],["Stride",data.strideWords+" words"],
    ["Distinct shader IDs",fmt(data.distinct[0])],["Distinct object IDs",fmt(data.distinct[1])]]);
  $("sid-summary").textContent=sidSummary(data);
  $("sid-columns").replaceChildren(...sidEvidenceLines(data).map(line=>node("p",line,"field-note")));
  const head=node("tr");
  head.append(node("th","#"),...data.columns.map(column=>node("th",column.label)));
  $("sid-head").replaceChildren(head);
  pagedList($("sid-rows"),data.recordCount,7,"Show more bind records",i=>{
    const r=data.records[i],row=node("tr");
    row.append(node("td",fmt(i)),...r.words.map(word=>node("td","0x"+word.toString(16).padStart(8,"0"))));
    $("sid-rows").append(row);
  },"This bind table has no records.");
}
// SWG records are packed (id, code) u16 fields, 15 f32 values and 8 raw tail
// bytes. The whole-file endianness is detected from the record count.
function showSWG(item){
  const data=item.data;
  $("kind-label").textContent="Shader parameters";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" SWG LISTING"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("swg-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the parameter table"));
  details([["Format","SWG shader parameters"],["Name field",data.name],
    ["Endianness",data.endianness],["Header word",fmt(data.headerWord)],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(data.recordCount)],["Endianness",data.endianness==="little"?"Little":"Big"],
    ["Header word",fmt(data.headerWord)]]);
  $("swg-summary").textContent=fmt(data.recordCount)+" record"+(data.recordCount===1?"":"s")+
    " · name field \""+data.name+"\" (data) · "+data.endianness+"-endian · parameter meanings Unknown";
  if(data.warnings.length)notice(data.warnings.join(" "));
  pagedList($("swg-rows"),data.recordCount,5,"Show more parameters",i=>{
    const r=data.records[i],row=node("tr");
    row.append(node("td",fmt(i)),node("td",fmt(r.id)),node("td",fmt(r.code)),
      node("td",r.floats.map(floatText).join(", ")),node("td",r.trailing));
    $("swg-rows").append(row);
  },"This shader parameter table has no records.");
  updateResearchFieldCounts();
}
// EFPL is a heterogeneous payload: the extension covers five unrelated data
// shapes. The panel shows the evidence-labelled inspection from efpl.js
// (shape, size law, stream profile, index window and the _DVS record table)
// and never interprets the bytes as an embedded asset or as effect semantics.
function showEFPL(item){
  const data=item.data;
  $("kind-label").textContent="EFPL payload";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" EFPL INSPECTOR"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("efpl-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the classification listing"));
  details([["Format","EFPL parameter/payload"],["Source",item.demo?"Synthetic":"Local file"],
    (item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  const summary=[data.family.label,size(data.size)];
  if(data.header20)summary.push("count "+fmt(data.header20.count),"size law "+(data.header20.sizeLawHolds?"holds":"violated"));
  if(data.dvs)summary.push("_DVS "+(data.dvs.version||"n/a"),"records "+fmt(data.dvs.count??0));
  summary.push("family "+data.family.evidence);
  $("efpl-summary").textContent=summary.join(" · ");
  $("efpl-note").textContent=EFPL_UNKNOWN_NOTE;
  if(data.header20&&!data.header20.sizeLawHolds)notice("EFPL size law does not hold: the file is "+fmt(Math.abs(data.header20.difference))+" B "+
    (data.header20.difference>0?"longer":"shorter")+" than 16 + 4*count + 4156. It still opens read-only.");
  metrics([["Family",data.family.label],["Size",size(data.size)],
    ...(data.header20?[["Count @8",fmt(data.header20.count)],["Size law",data.header20.sizeLawHolds?"Holds":"Violated"]]:[]),
    ...(data.dvs?[["_DVS version",data.dvs.version||"n/a"],["Records",fmt(data.dvs.count??0)]]:[]),
    ["Family evidence",data.family.evidence]]);
  const rows=$("efpl-rows");rows.replaceChildren();
  for(const row of efplRows(data)){
    const tr=node("tr");
    tr.append(node("td",row.label),node("td",row.value),node("td",row.evidence),node("td",row.note));
    rows.append(tr);
  }
  $("efpl-hex").textContent=data.preview.hex||"(empty)";
  const dvs=data.dvs;
  $("efpl-dvs-section").hidden=!(dvs&&dvs.layout&&dvs.readableRecords);
  if(!$("efpl-dvs-section").hidden){
    $("efpl-dvs-note").textContent=dvs.note;
    pagedList($("efpl-dvs-rows"),dvs.readableRecords,7,"Show more _DVS records",i=>{
      const r=dvsRecord(data,i),row=node("tr");
      row.append(node("td",fmt(i)),node("td",r.direction.map(floatText).join(", ")),
        node("td",floatText(r.length)),node("td",floatText(r.distance)),
        node("td","0x"+r.packed.toString(16).padStart(8,"0")+" (low16 0x"+r.low16.toString(16).padStart(4,"0")+" Unknown)"));
      $("efpl-dvs-rows").append(row);
    },"This _DVS table has no records.");
  }
}
// G1EM is a ME1G v1000 entry table. Entry 0 holds a count as data, entries
// 12/14 are offset-shaped, and the payload extent is 0x50 to EOF because the
// format has no file-size field.
function showG1EM(item){
  const data=item.data;
  $("kind-label").textContent="Effect metadata";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" G1EM METADATA"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("g1em-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the entry table"));
  details([["Format","G1EM effect metadata"],["Version",data.version],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Entries",fmt(data.entryCount)],["Entry 0 count",data.recordCount===null?"Unknown":fmt(data.recordCount)],
    ["Payload",size(data.payloadLength)]]);
  $("g1em-summary").textContent=fmt(data.entryCount)+" entr"+(data.entryCount===1?"y":"ies")+
    " · payload 0x"+data.payloadOffset.toString(16)+" to EOF ("+size(data.payloadLength)+")"+
    (data.headerPadding?" · "+fmt(data.headerPadding)+" header byte"+(data.headerPadding===1?"":"s")+" after the table":"")+
    " · no file-size field";
  $("g1em-offsets").textContent=data.offsets.length?
    "Offset-shaped entries: "+data.offsets.map(o=>"["+o.index+"] "+o.hex+(o.inRange?"":" (outside the file)")).join(" · "):
    "No offset-shaped entries.";
  if(data.warnings.length)notice(data.warnings.join(" "));
  const rows=$("g1em-rows");rows.replaceChildren();
  for(const entry of data.entries){
    const note=entry.index===0?(data.recordCount===null?"entry 0 · not (1, count)":"entry 0 · record count (data)"):
      entry.index===12||entry.index===14?"offset-shaped · target Unknown":"";
    const row=node("tr");
    row.append(node("td",fmt(entry.index)),node("td",fmt(entry.key)),node("td",fmt(entry.value)),
      node("td","0x"+entry.word.toString(16).padStart(8,"0")),node("td",note));
    rows.append(row);
  }
  if(!data.entries.length){
    const row=node("tr"),cell=node("td","This entry table is empty.","bind-more");
    cell.colSpan=5;row.append(cell);rows.append(row);
  }
  updateResearchFieldCounts();
}
// RIGBIN is a BGIR header and a table of 16-byte float4 records. The size
// field is the verified length rule; the float4 reading is Strongly supported
// and the column meanings are Unknown.
function showRigbin(item){
  const data=item.data;
  $("kind-label").textContent="Rig metadata";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" RIGBIN TABLE"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("rigbin-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the record table"));
  details([["Format","RIGBIN rig metadata"],["Version",data.version],
    ["Size field",fmt(data.declaredSize)+" bytes · "+data.evidence.container],
    ["ID",data.idHex+" · Unknown"],
    ["Records","16-byte float4 · "+data.evidence.records],
    ["Semantics",data.evidence.semantics+" · rig/bone constraint metadata"],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(data.recordCount)],["Non-finite values",fmt(data.nonFinite)],["Warnings",fmt(data.warnings.length)]]);
  $("rigbin-summary").textContent=fmt(data.recordCount)+" record"+(data.recordCount===1?"":"s")+
    " · 16-byte float4 records ("+data.evidence.records+") · column meanings "+data.evidence.columns;
  if(data.warnings.length)notice(data.warnings.join(" "));
  pagedList($("rigbin-rows"),data.recordCount,6,"Show more records",i=>{
    const r=data.records[i],row=node("tr");
    row.append(node("td",fmt(i)),...r.values.map(value=>node("td",floatText(value))),
      node("td",r.words.map(word=>"0x"+word.toString(16).padStart(8,"0")).join(" ")));
    $("rigbin-rows").append(row);
  },"This rig table has no records.");
}
// KIDS databases share one 32-byte header and INGK record framing. The count
// and size fields are Verified; the record payload grammar is a Hypothesis.
function showKidsdb(item){
  const data=item.data;
  $("kind-label").textContent="KIDS object database";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" KIDS RECORDS"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("kidsdb-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the record table"));
  details([["Format","KIDS object database ("+data.magic+")"],["Family","."+data.family],
    ["Version",data.version],
    ["Size field",fmt(data.declaredSize)+" bytes · "+data.evidence.container],
    ["Header count",fmt(data.declaredCount)+" · "+data.evidence.records+" against the record walk"],
    ["Database ID",data.databaseIdHex+" · Unknown"],
    ["Payload grammar",data.evidence.payloadGrammar+" · semantics "+data.evidence.semantics],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Records",fmt(data.recordCount)],["Distinct object IDs",fmt(data.distinctObjectIds)],["Payload",size(data.payloadBytes)]]);
  $("kidsdb-summary").textContent=fmt(data.recordCount)+" INGK record"+(data.recordCount===1?"":"s")+
    " · "+fmt(data.distinctObjectIds)+" distinct object ID"+(data.distinctObjectIds===1?"":"s")+
    " · framing "+data.evidence.records+" · semantics "+data.evidence.semantics;
  if(data.warnings.length)notice(data.warnings.join(" "));
  pagedList($("kidsdb-rows"),data.recordCount,5,"Show more records",i=>{
    const r=data.records[i],row=node("tr");
    row.append(node("td",fmt(i)),node("td","0x"+r.offset.toString(16)),node("td",fmt(r.size)),
      node("td",r.objectIdHex),node("td",(r.hex||"·")+(r.truncated?" …":"")));
    $("kidsdb-rows").append(row);
  },"This object database has no records.");
}
// KTF2 is a 2FTK header with an embedded _MHK0100 block at the offset in the
// last header word. Both size rules are Verified; the block's meaning is
// Unknown, so every block field is listed as data.
function showKtf2(item){
  const data=item.data;
  $("kind-label").textContent="KTF2 container";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" KTF2 SUMMARY"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("ktf2-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the field table"));
  details([["Format","KTF2 container (2FTK0000)"],["Identity","KTF2 magic reverse-match · "+data.evidence.identity],
    ["Version",data.version],
    ["Size field",fmt(data.declaredSize)+" bytes · "+data.evidence.container],
    ["_MHK0100 block",fmt(data.block.size)+" bytes at "+fmt(data.block.offset)],
    ["Block meaning",data.evidence.block],["Semantics",data.evidence.semantics],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Block version",fmt(data.block.version)],["Pair words",data.block.pairA+" × "+data.block.pairB],
    ["f32 value",floatText(data.block.value)],["Table words = 2",fmt(data.block.twoWords)]]);
  $("ktf2-summary").textContent="2FTK header "+fmt(data.declaredSize)+" bytes · _MHK0100 block at 0x"+
    data.block.offset.toString(16)+" ("+size(data.block.size)+") · identity "+data.evidence.identity+
    " · block meaning "+data.evidence.block;
  if(data.warnings.length)notice(data.warnings.join(" "));
  const rows=$("ktf2-rows");rows.replaceChildren();
  const add=(field,value,evidence)=>{
    const row=node("tr");
    row.append(node("td",field),node("td",value),node("td",evidence));
    rows.append(row);
  };
  const hex=word=>"0x"+word.toString(16).padStart(8,"0");
  add("Magic @0x00",data.magic,"Verified");
  add("Version @0x08",fmt(data.version),data.version===10?"Verified":"Unknown");
  add("Size @0x0C",fmt(data.declaredSize)+" bytes","Verified");
  add("Word @0x10",hex(data.headerWords.at16),"Unknown");
  add("Word @0x14",hex(data.headerWords.at20),"Unknown");
  add("Word @0x18",hex(data.headerWords.at24),"Unknown");
  add("_MHK0100 offset @0x1C",fmt(data.block.offset),"Verified");
  add("_MHK0100 tag","_MHK0100","Verified");
  add("_MHK0100 version",fmt(data.block.version),data.block.version===10?"Verified":"Unknown");
  add("_MHK0100 size",fmt(data.block.size)+" bytes · ends at EOF","Verified");
  add("Pair @block+0x10",data.block.pairA+" × "+data.block.pairB,"Unknown");
  add("f32 @block+0x14",floatText(data.block.value),"Unknown");
  add("Table @block+0x18",fmt(data.block.zeroWords)+" zero · "+fmt(data.block.nonZeroWords)+" non-zero · "+fmt(data.block.twoWords)+" equal 2","Unknown");
  add("Prefix words",fmt(data.prefix.nonZeroWords)+" non-zero · "+fmt(data.prefix.sentinels)+" equal 0xFFFFFFFF","Unknown");
}
function showOneoff(item){
  const data=item.data;
  $("kind-label").textContent="One-off family";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(" "+data.format+" LISTING"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("oneoff-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span","Arrow keys scroll the listing"));
  details([["Format",data.format+" one-off family"],["Source",item.demo?"Synthetic":"Local file"],
    (item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Size",item.size===undefined?"-":size(item.size)],["Fields",fmt(data.fields.length)],["Unknowns",fmt(data.unknown.length)]]);
  $("oneoff-summary").textContent=data.summary;
  $("oneoff-evidence").textContent="Each field carries its own evidence label: Verified, Strongly supported, Hypothesis or Unknown.";
  const fields=$("oneoff-fields");fields.replaceChildren();
  for(const entry of data.fields){
    const row=node("tr");
    row.append(node("td",entry.label),node("td",entry.value),node("td",entry.evidence,"oneoff-evidence-cell"));
    fields.append(row);
  }
  $("oneoff-caption").textContent=data.table.caption;
  const head=$("oneoff-head");head.replaceChildren();
  const headRow=node("tr");
  for(const column of data.table.columns)headRow.append(node("th",column));
  head.append(headRow);
  pagedList($("oneoff-rows"),data.table.rows.length,data.table.columns.length,"Show more rows",i=>{
    const row=node("tr");
    for(const cell of data.table.rows[i])row.append(node("td",cell));
    $("oneoff-rows").append(row);
  },data.table.empty);
  $("oneoff-unknown").textContent=data.unknown.length?"Unknown: "+data.unknown.join(" - "):"";
  $("oneoff-hex").textContent=data.hex.text;
  if(data.warnings.length)notice(data.warnings.join(" "));
}
// Movie preview: one selected movie streams through a blob URL. The URL is
// created on selection and revoked when the selection changes or the page
// unloads, so movie bytes are never kept for every movie at once.
const MOVIE_AUDIO_NOTE="video only - the game's audio is not in these files";
let localCinema=null;
let movieUrl=null,movieFile=null;
let wishCaptionAutoCache=null; // {generation, key, file, status}
async function findVerifiedWishCaptionArchive({isLive=()=>true}={}){
  const expectedArchiveSha=WISH_CAPTION_MANIFEST.archiveSha256;
  const expectedMovieSha=WISH_CAPTION_MANIFEST.movieSha256;
  const key=folderGeneration+"|"+expectedMovieSha+"|"+expectedArchiveSha;
  if(wishCaptionAutoCache?.key===key && wishCaptionAutoCache.status==="match" && wishCaptionAutoCache.file) return wishCaptionAutoCache.file;
  if(wishCaptionAutoCache?.key===key && (wishCaptionAutoCache.status==="missing"||wishCaptionAutoCache.status==="ambiguous"||wishCaptionAutoCache.status==="mismatch")) return null;
  // Search visible entries and hidden non-movie bins; never touch real game media beyond hashing candidates.
  const candidates=[];
  const seen=new Set();
  for(const entry of [...folder.entries,...folder.movieHeaderFailures,...(folder.hiddenBins||[])]){
    const name=String(entry?.name||"");
    const fileId=String(entry?.fileId||fileIdFromName(name)||"").toLowerCase();
    const isNameMatch=name.toLowerCase()==="170b1e1e.bin" || fileId==="170b1e1e";
    // Only consider plausible candidates by id/name to avoid expensive scans.
    if(!isNameMatch) continue;
    const k=entry.key||entry.path||name;
    if(seen.has(k)) continue; seen.add(k);
    candidates.push(entry);
  }
  if(!candidates.length){ wishCaptionAutoCache={key,status:"missing",file:null}; return null; }
  if(candidates.length>1){
    // If multiple name matches exist, verify hashes to find a unique verified one.
    const verified=[];
    for(const entry of candidates){
      if(!isLive()) return null;
      try{
        const bytes=await readFolderEntryBytes(entry);
        if(!isLive()) return null;
        const digest=await sha256Bytes(bytes);
        if(digest===expectedArchiveSha){
          const file=entry.file instanceof File ? entry.file : new File([bytes], entry.name||"170b1e1e.bin", {type:"application/octet-stream"});
          verified.push({entry,file,digest});
        }
      }catch{ /* ignore unreadable candidate; manual fallback remains */ }
    }
    if(verified.length===1){ wishCaptionAutoCache={key,status:"match",file:verified[0].file}; return verified[0].file; }
    wishCaptionAutoCache={key,status:verified.length===0?"missing":"ambiguous",file:null};
    return null;
  }
  const entry=candidates[0];
  try{
    const bytes=await readFolderEntryBytes(entry);
    if(!isLive()) return null;
    const digest=await sha256Bytes(bytes);
    if(digest!==expectedArchiveSha){ wishCaptionAutoCache={key,status:"mismatch",file:null}; return null; }
    const file=entry.file instanceof File ? entry.file : new File([bytes], entry.name||"170b1e1e.bin", {type:"application/octet-stream"});
    wishCaptionAutoCache={key,status:"match",file};
    return file;
  }catch{
    wishCaptionAutoCache={key,status:"missing",file:null};
    return null;
  }
}
function isWishMovieItem(item){
  if(!item) return false;
  const manifest = typeof WISH_CAPTION_MANIFEST !== "undefined" ? WISH_CAPTION_MANIFEST : null;
  const wishLabel = typeof localCinematicLabel !== "undefined" ? localCinematicLabel : null;
  const expectedMovieSha = manifest?.movieSha256;
  const expectedMovieId = String(manifest?.movieId||"da4428a1").toLowerCase();
  const sha=item.catalogMovieSha256||item.sha256;
  if(sha && expectedMovieSha && sha===expectedMovieSha) return true;
  if(wishLabel && item.localMovieLink===wishLabel.id) return true;
  const fid=String(item.fileId||(typeof fileIdFromName==="function"?fileIdFromName(item.name||""): "")||"").toLowerCase();
  return fid === expectedMovieId;
}
function releaseMovieUrl(){
  localCinema?.close();
  if(movieUrl!==null){URL.revokeObjectURL(movieUrl);movieUrl=null;}
  movieFile=null;
  const video=$("movie-video");
  if(video){video.onerror=null;video.removeAttribute("src");try{video.load();}catch{}}
}
// Release the blob URL when the page unloads. Guarded so the preview helpers
// stay usable in a bare context without a DOM.
if(typeof window!=="undefined")window.addEventListener("pagehide",releaseMovieUrl);
if(typeof window!=="undefined")window.addEventListener("pageshow",event=>{
  if(event.persisted){const item=selected();if(item?.kind==="movie")showMovie(item);}
});
function movieDurationLabel(seconds){
  if(typeof seconds!=="number"||!Number.isFinite(seconds)||seconds<0)return "duration Unknown";
  const total=Math.round(seconds*10)/10;
  if(total<60)return total.toFixed(1)+" s";
  const minutes=Math.floor(total/60),rest=total-minutes*60;
  return minutes+" m "+(rest<10?"0":"")+rest.toFixed(1)+" s";
}
function movieResolutionLabel(movie){
  return Number.isSafeInteger(movie?.width)&&Number.isSafeInteger(movie?.height)?
    movie.width+"×"+movie.height:"resolution Unknown";
}
function movieKindLabel(movie){
  return movie?.container==="webm"?"WebM movie":movie?.container==="asf"?"ASF/WMV movie":movie?.container==="mp4"?"MP4 movie":"Movie";
}
function movieSummary(movie){
  if(!movie)return null;
  const parts=[movieKindLabel(movie),movieResolutionLabel(movie),movieDurationLabel(movie.durationSeconds)];
  if(!movie.playable)parts.push("not playable in the browser");
  return parts.join(" · ");
}
async function classifyMovieFile(file){
  try{
    const head=new Uint8Array(await file.slice(0,MOVIE_LIMITS.maxHeaderBytes).arrayBuffer());
    return {movie:classifyMovieHeader(head),unreadable:false};
  }catch{return {movie:null,unreadable:true};}
}
function showMovie(item){
  const movie=item.data??{},video=$("movie-video"),note=$("movie-note");
  if(movieFile!==item.file||!movie.playable)releaseMovieUrl();
  $("kind-label").textContent="Movie";
  $("view-badge").replaceChildren(node("span",undefined,"view-dot"),document.createTextNode(movie.playable?" VIDEO PLAYER":" VIDEO LISTING"));
  $("model-canvas").hidden=true;$("texture-wrap").hidden=true;
  $("model-controls").hidden=true;$("texture-controls").hidden=true;{const _sap=$("stage-assignment-panel");if(_sap)_sap.hidden=true;}
  $("grid-button").hidden=true;$("cull-button").hidden=true;$("fit").hidden=true;
  $("movie-wrap").hidden=false;
  $("view-hint").replaceChildren(node("span",movie.playable?"Use the player controls to watch this movie":"This movie cannot be played in the browser"));
  details([["Format",movieKindLabel(movie)],["Codec",movie.codecId??"Unknown"],
    ["Resolution",movieResolutionLabel(movie)],["Duration",movieDurationLabel(movie.durationSeconds)],
    ["Video tracks",movie.videoTrackCount==null?"Unknown":fmt(movie.videoTrackCount)],
    ["Audio tracks",movie.audioTrackCount==null?"Unknown":fmt(movie.audioTrackCount)],
    ["Source",item.demo?"Synthetic":"Local file"],(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)]]);
  metrics([["Resolution",movieResolutionLabel(movie)],["Duration",movieDurationLabel(movie.durationSeconds)],
    ["Audio tracks",movie.audioTrackCount==null?"Unknown":fmt(movie.audioTrackCount)]]);
  $("movie-summary").textContent=movieSummary(movie);
  if(movie.playable){
    note.textContent=item.localMovieLink?"User-selected local movie · catalog identity unverified.":movie.audioTrackCount>0?"This movie contains an audio track.":MOVIE_AUDIO_NOTE;note.dataset.state="info";
    if(item.file){
      video.hidden=false;
      if(movieFile!==item.file){
        const mime=item.localMovieLink&&movie.container==="mp4"?"video/mp4":"video/webm";
        movieUrl=URL.createObjectURL(item.file.slice(0,item.file.size,mime));movieFile=item.file;
        video.src=movieUrl;
        video.load();
      }
      if(item.localMovieLink){
        // Play the chosen media as-is using the browser's native controls.
        localCinema?.close();video.controls=true;
        video.onerror=()=>{
          if(movieFile===item.file){
            note.textContent="This browser could not play the selected file. Relink a supported movie.";
            note.dataset.state="warning";
          }
        };
      }else{
        localCinema??=createLocalCinema($("movie-wrap"));
        localCinema.open(item.file, isWishMovieItem(item) ? {
          findCaptionArchive: ({isLive}) => findVerifiedWishCaptionArchive({isLive})
        } : undefined);
      }
    }else{
      note.textContent=MOVIE_AUDIO_NOTE+" Reconnect the game folder to load this file.";
      video.hidden=true;
    }
  }else{
    note.textContent="not playable in the browser - this ASF/WMV movie needs an external player.";
    note.dataset.state="warning";
    video.hidden=true;
  }
}
function hideAssetPanels(){
  $("bind-wrap").hidden=true;$("objdb-wrap").hidden=true;$("oid-wrap").hidden=true;$("mtl-wrap").hidden=true;$("g1s-wrap").hidden=true;$("g1e-wrap").hidden=true;$("texinfo-wrap").hidden=true;$("joints-panel").hidden=true;$("params-panel").hidden=true;$("g1co-wrap").hidden=true;$("kts-wrap").hidden=true;$("grp-wrap").hidden=true;$("sid-wrap").hidden=true;$("swg-wrap").hidden=true;$("g1em-wrap").hidden=true;$("rigbin-wrap").hidden=true;$("kidsdb-wrap").hidden=true;$("ktf2-wrap").hidden=true;$("g1p-wrap").hidden=true;$("g1cox-wrap").hidden=true;$("kscl-wrap").hidden=true;$("efpl-wrap").hidden=true;$("oneoff-wrap").hidden=true;
  $("g1co-panel").hidden=true;$("collision-controls").hidden=true;
  $("coll-panel").hidden=true;$("nuno-panel").hidden=true;$("cloth-mesh-panel").hidden=true;$("cloth-coll-controls").hidden=true;
}
// Nothing is chosen. Say so, offer the two explicit ways to start and
// keep the session list, lighting and research state current. This never picks,
// stages or renders a demo item, and it does not create a WebGL context.
function showNoSelection(){
  previewModelItem=null;stageModelId=null;autoSurfaces=[];
  selectObjectDatabaseView?.(0);
  hideAssetPanels();
  releaseMovieUrl();stopKtsrAudio();ktsrCache=null;
  // Back can return here from a staged asset, so release what belonged to it.
  collisionShapes=null;collisionItemId=null;collisionModelId=null;
  viewport?.setCollisionShapes(null);
  viewport?.setClothOverlay(null);viewport?.setNunoOverlay(null);viewport?.setTopologyOverlay(null);
  clearClothDynamics();
  autoLinkToken++;clearLinkedTextures();resetMotion();hideTextureProgress();
  $("viewport").dataset.assetKind="none";
  $("viewport").closest(".stage").dataset.assetKind="none";
  $("viewport").classList.remove("demo-preview");
  $("asset-title").textContent="No asset selected";
  $("asset-subtitle").textContent="Open your own files or try the demo to start a preview.";
  $("kind-label").hidden=true;updateIdentityBadge(null);
  for(const id of ["background-popover-toggle","lighting-popover-toggle"])$(id).hidden=false;
  for(const id of ["model-canvas","texture-wrap","ktsr-wrap","movie-wrap","model-controls","texture-controls","grid-button","cull-button","fit","mobile-appearance"])$(id).hidden=true;
  $("view-hint").replaceChildren();
  notice("");viewError("");details([["Selection","None"]]);metrics([]);list();
  syncPreviewLightingUI();
  syncMotionControls();
  updateResearchFieldCounts();
  syncStatusCounts();
}
function show(){
  wasmHost.cancel();
  const item=selected();syncModelExports(item);if(!item){showNoSelection();return;}
  $("kind-label").hidden=false;
  const hasAppearance=item.kind==="model"||item.kind==="model-pack";
  const isMovie=item.kind==="movie";
  $("viewport").dataset.assetKind=item.kind;
  $("viewport").closest(".stage").dataset.assetKind=item.kind;
  for(const [button,panel] of [["background-popover-toggle","background-popover"],["lighting-popover-toggle","lighting-popover"]]){
    $(button).hidden=isMovie;
    if(isMovie){$(panel).hidden=true;$(button).setAttribute("aria-expanded","false");}
  }

  $("mobile-appearance").hidden=!hasAppearance;
  // The timeline follows the asset kind (remembered per kind).
  applyTimelineForAsset(item.kind);
  $("ktsr-wrap").hidden=true;$("kts-wrap").hidden=true;$("movie-wrap").hidden=true;
  if(!isMovie)releaseMovieUrl();
  stopKtsrAudio();ktsrCache=null;
  previewModelItem=null;
  const changed=stageModelId!==item.id;
  if(changed){
    selectObjectDatabaseView?.(0);
    $("cloth-mesh-overlay").checked=false;
    $("cloth-reconstruct-overlay").checked=true;
    const previous=library.find(x=>x.id===stageModelId);
    collisionModelId=item.kind==="g1co"||item.kind==="g1cox"?
      (previous?.kind==="model"||previous?.kind==="model-pack"?previous.id:collisionModelId):null;
    stageModelId=item.id;autoSurfaces=[];
    const keepCollision=(item.kind==="model"||item.kind==="model-pack")&&!!collisionShapes&&
      ["g1co","g1cox","model","model-pack"].includes(previous?.kind);
    if(!keepCollision){
      collisionShapes=null;collisionItemId=null;viewport?.setCollisionShapes(null);
      $("collision-controls").hidden=true;
    }
    autoLinkToken++;clearLinkedTextures();
    resetMotion();
    hideTextureProgress();
  }
  if(item.kind!=="model")hideTextureProgress();
  notice("");viewError("");list();
  $("asset-title").textContent=item.name;
  updateIdentityBadge(item);
  $("asset-subtitle").textContent=(item.demo?"Synthetic demonstration":"Local file")+" · "+(item.kind==="model"?"Static 3D geometry":item.kind==="model-pack"?"Embedded model pack":item.kind==="physics"?"Physics parameter listing":item.kind==="g1cox"?"Compound collision listing":item.kind==="shader-set"?"Shader set listing":item.kind==="effect"?"Effect container listing":item.kind==="efpl"?"EFPL parameter payload listing":item.kind==="grp"?"Group descriptor listing":item.kind==="sid"?"Shader bind table listing":item.kind==="shader-params"?"Shader parameter listing":item.kind==="effect-meta"?"Effect metadata listing":item.kind==="rig-table"?"Rig metadata listing":item.kind==="kids-records"?"Object database listing":item.kind==="ktf2"?"KTF2 container summary":item.kind==="texinfo"?"Texture info records":item.kind==="texture-slots"?"Texture slot listing":item.kind==="g1co"?"Collision listing":item.kind==="ktsr"?"Sound bank listing":item.kind==="movie"?"Movie player":item.kind==="ktid"?"Texture bind table":item.kind==="kidsobjdb"?"Object database records":item.kind==="oid"?"Object table entries":item.kind==="mtl"?"Material binding entries":item.kind==="kscl"?"Node tree listing":item.kind==="oneoff"?"One-off family listing":"Texture preview");
  hideAssetPanels();
  // The selected G1CO owns the overlay while it stays in the session; any
  // other non-model selection releases it.
  if(item.kind!=="g1co"&&item.kind!=="g1cox"&&item.kind!=="model"&&item.kind!=="model-pack"){
    collisionItemId=null;collisionShapes=null;
    viewport?.setCollisionShapes(null);
  }
  // COLL and NUNO overlays belong to the displayed model, so a non-model
  // selection releases them as well.
  if(item.kind!=="model"){
    viewport?.setClothOverlay(null);viewport?.setNunoOverlay(null);viewport?.setTopologyOverlay(null);
    clearClothDynamics();
  }
  if(item.kind==="model"){
    showModel(item,{keepCamera:!changed});if(currentMotion()||motionApplied)applyMotionFrame();
    // Kept so a session restore can wait for the linking it races.
    if(changed)autoLinkRun=autoLinkModel(item);
  }
  else if(item.kind==="ktid")showKTID(item);
  else if(item.kind==="kidsobjdb")showKidsobjdb(item);
  else if(item.kind==="oid")showOID(item);
  else if(item.kind==="mtl")showMTL(item);
  else if(item.kind==="shader-set")showG1S(item);
  else if(item.kind==="effect")showG1E(item);
  else if(item.kind==="grp")showGRP(item);
  else if(item.kind==="sid")showSID(item);
  else if(item.kind==="shader-params")showSWG(item);
  else if(item.kind==="efpl")showEFPL(item);
  else if(item.kind==="effect-meta")showG1EM(item);
  else if(item.kind==="rig-table")showRigbin(item);
  else if(item.kind==="kids-records")showKidsdb(item);
  else if(item.kind==="ktf2")showKtf2(item);
  else if(item.kind==="oneoff")showOneoff(item);
  else if(item.kind==="texinfo")showTexinfo(item);
  else if(item.kind==="model-pack")showG1MX(item);
  else if(item.kind==="physics")showG1P(item);
  else if(item.kind==="g1cox")showG1COX(item);
  else if(item.kind==="kscl")showKSCL(item);
  else if(item.kind==="g1co"){if(changed)resetTechScroll();showG1CO(item);}
  else if(item.kind==="ktsr")showKTSR(item);
  else if(item.kind==="texture-slots")showKTS(item);
  else if(item.kind==="movie")showMovie(item);
  else showTexture(item);
  refreshMotionDiscoveryForSelection();
  syncMotionControls();
  // Source identifiers follow every selection, not only family assets.
  updateResearchFieldCounts();
  syncStatusCounts();
}
async function openFiles(files,folderKey=null,direct=null,navigation=null,guard=null,view="files"){
  if(loading){if(direct)return "busy";notice("Wait for the current selection to finish, or clear the session.");return;}
  const requestedTarget=direct||navigation||folderKey?null:requestedCatalogHash;
  if(!direct&&!navigation&&!guard&&!requestedTarget)stopMotion();
  const generation=++loadGeneration,errors=[];let opened=false,openedItem=null;loading=true;list();
  if(navigation||guard)navigationLoadGeneration=generation;
  // A folder open belongs to the folder it started in. A folder switch while a
  // read is pending must leave the library, selection and preview untouched.
  const folderGuard=folderKey?folderGeneration:null;
  const folderLive=()=>(folderGuard===null||folderGuard===folderGeneration)&&(!navigation||navigation.live())&&(!guard||guard());
  try {
  for(const file of files){
    if(generation!==loadGeneration||!folderLive())return;
    const ext=file.name.toLowerCase().split(".").pop();
    if(!isPreviewableExtension(ext)){errors.push(file.name+": unsupported file type.");continue;}
    if(file.size>MAX_FILE){errors.push(file.name+": exceeds the 256 MiB limit.");continue;}
    const local=library.filter(x=>!x.demo);
    const pendingLocal=pendingSessionRemovals.filter(r=>!r.item.demo).length;
    if(local.length+pendingLocal>=MAX_FILES){errors.push(pendingLocal?"Session limit of 32 files reached ("+pendingLocal+" pending undo). Undo or wait for removals to clear.":"Session limit of 32 files reached.");break;}
    if(sessionUsage()+file.size>MAX_SESSION){errors.push(file.name+": exceeds the session memory budget.");continue;}
    try{
      const bytes=direct?direct.bytes.slice().buffer:await file.arrayBuffer();
      if(direct&&!direct.live())return "cancelled";
      if(generation!==loadGeneration||!folderLive())return;
      const ktsr=isKtsrExtension(ext);
      const data=ktsr?parseKTSR(bytes):ext==="g1m"?parseG1M(bytes):ext==="g1t"?parseG1T(bytes):ext==="g1s"?parseG1S(bytes):ext==="g1e"?parseG1E(bytes):ext==="efpl"?parseEFPL(bytes):ext==="grp"?parseGRP(bytes):ext==="133d2c3b"?parseSID(bytes):ext==="swg"?parseSWG(bytes):ext==="g1em"?parseG1EM(bytes):ext==="rigbin"?parseRigbin(bytes):(ext==="kidsrender"||ext==="kidstask")?parseKidsdb(bytes):ext==="5b2970fc"?parseKTF2(bytes):ext==="g1mx"?parseG1MX(bytes):ext==="g1p"?parseG1P(bytes):ext==="g1cox"?parseG1COX(bytes):ext==="texinfo"?parseTexinfo(bytes):ext==="mtl"?parseMTL(bytes):ext==="ktid"?parseKTID(bytes):ext==="kidsobjdb"?parseKidsobjdb(bytes,{compact:true,maxRecords:MAX_KIDSOBJDB_COMPACT_RECORDS}):ext==="g1co"?parseG1CO(bytes):ext==="kts"?parseKTS(bytes):ext==="kscl"?parseKSCL(bytes):ext==="2a7f3f74"?parseMNS(bytes):ext==="g1n"?parseG1N(bytes):ext==="1a6300fd"?parseSE1G(bytes):ext==="sclshape"?parseSclShape(bytes):ext==="6dbd6ea6"?parsePairWords(bytes):parseOID(bytes);
      const sha256=direct?direct.sha256:["ktid","kidsobjdb","oid","g1s","g1e","efpl","texinfo","mtl","g1co","g1mx","g1p","g1cox","kts","grp","133d2c3b","swg","g1em","rigbin","kidsrender","kidstask","5b2970fc","kscl","2a7f3f74","g1n","1a6300fd","sclshape","6dbd6ea6"].includes(ext)||ktsr?await sha256Bytes(bytes):await hashAssetBytes(ext,bytes);
      if(generation!==loadGeneration||!folderLive())return;
      if(requestedTarget&&sha256!==requestedTarget)continue;
      const cost=ktsr?estimateKTSRBytes(data):ext==="g1co"?estimateG1COBytes(data):ext==="mtl"?estimateMTLBytes(data):ext==="texinfo"?estimateTexinfoBytes(data):ext==="g1s"?estimateG1SBytes(data):ext==="g1e"?estimateG1EBytes(data):ext==="efpl"?estimateEFPLBytes(data):ext==="kts"?estimateKTSBytes(data):ext==="g1mx"?estimateG1MXBytes(data):ext==="g1p"?estimateG1PBytes(data):ext==="g1cox"?estimateG1COXBytes(data):ext==="grp"?estimateGRPBytes(data):ext==="133d2c3b"?estimateSIDBytes(data):ext==="swg"?estimateSWGBytes(data):ext==="g1em"?estimateG1EMBytes(data):ext==="rigbin"?estimateRigbinBytes(data):(ext==="kidsrender"||ext==="kidstask")?estimateKidsdbBytes(data):ext==="5b2970fc"?estimateKTF2Bytes(data):ext==="kscl"?estimateKSCLBytes(data):["2a7f3f74","g1n","1a6300fd","sclshape","6dbd6ea6"].includes(ext)?estimateOneoffBytes(data):ext==="g1m"?file.size+estimateG1MPreviewBytes(data):file.size+(data.submeshes||[]).reduce((n,m)=>n+m.positions.byteLength+m.normals.byteLength+m.uvs.byteLength+m.indices.byteLength,0);
      // With the WASM translation modules configured, a shader set keeps its
      // source bytes so the inspector can translate a program on demand; the
      // retained bytes are charged to the session budget.
      const retainShaderSource=wasmHost.available&&ext==="g1s";
      if(sessionUsage()+cost+(retainShaderSource?file.size:0)>MAX_SESSION){errors.push(file.name+": exceeds the session memory budget.");continue;}
      const item={id:"file-"+nextId++,name:file.name,size:file.size,cost:cost+(retainShaderSource?file.size:0),kind:data.kind,data,sha256,fileId:fileIdFromName(file.name),folderKey};
      if(retainShaderSource)item.dxbcSource=bytes;
      if(direct||navigation||guard||requestedTarget)stopMotion();
      library.push(item);openedItem=item;opened=true;
    }catch(e){errors.push(file.name+": "+e.message);}
  }
  if(generation===loadGeneration&&folderLive()){
    if(direct&&!openedItem)return "failed";
    if(openedItem){current=openedItem.id;textureIndex=0;surface="";}
    if(opened)refreshCompareSources();
    const target=requestedTarget;if(!direct&&!navigation&&!folderKey)requestedCatalogHash=null;
    const match=target&&library.find(x=>!x.demo&&x.sha256===target);
    if(match){current=match.id;textureIndex=0;surface="";}
    if(opened||match)revealCurrent();
    if(opened&&libraryTab!==view&&!navigation)setLibraryTab(view);else if(libraryTab==="files")show();
    if(opened&&!navigation&&view!=="files")show();
    if((opened||match)&&(navigation?.view??view)==="files")focusPreview();
    if(target&&!match){
      const message="No selected file matched the catalog SHA-256.";
      if(inventory&&libraryTab==="catalog"&&assetSelection)$("asset-message").textContent=message;
      else if(libraryTab==="catalog")$("catalog-message").textContent=message;else notice(message);
    }
    if(errors.length&&!direct)notice(errors.slice(0,4).join(" ") +(errors.length>4?" More files were skipped.":""),"error");
    if(!navigation)pushDeepLink();
    if(direct)return "opened";
  }
  } finally {if(navigationLoadGeneration===generation)navigationLoadGeneration=null;
    if(generation===loadGeneration){loading=false;list();}}
}
function saveBlob(blob,name){
  const url=URL.createObjectURL(blob),a=node("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function exportOBJ(){
  const item=selected();if(item?.kind!=="model")return;
  const meshes=item.data.submeshes.filter(m=>!viewport||viewport.selected<0||m.index===viewport.selected);
  const count=meshes.reduce((n,m)=>n+m.positions.length/3,0);
  const triangles=meshes.reduce((n,m)=>n+m.indices.length/3,0);
  if(count>500000||triangles>500000){notice("OBJ export is limited to 500,000 vertices and triangles per download.");return;}
  saveBlob(new Blob([serializeOBJ(meshes)],{type:"text/plain"}),item.name.replace(/\.[^.]+$/,"")+".obj");
}
// Export automatic diffuse assignments together. A manually selected texture
// applies to matching diffuse stages, or to all materials when it has no stage.
function surfaceTargets(){
  let targets=autoSurfaces;
  if(!targets.length){
    if(!surface||surfaceIndex<0)return [];
    const matches=stageRows.filter(r=>r.status==="assigned"&&r.entry.itemId===surface&&r.entry.index===surfaceIndex);
    const materials=matches.length?matches.filter(r=>r.stage.type===1).map(r=>r.material):
      (selected()?.data?.submeshes??[]).map(m=>m.material??0);
    targets=[...new Set(materials)].map(material=>({material,itemId:surface,index:surfaceIndex}));
  }
  return targets;
}
function exportTextures(){
  const targets=surfaceTargets();
  const images=new Map(),exports=[];let pixels=0;
  for(const target of targets){
    const item=textureItem(target.itemId),entry=item?.data.textures[target.index];
    if(!entry?.supported)continue;
    const key=target.itemId+":"+target.index;
    if(!images.has(key)){
      pixels+=entry.width*entry.height;
      if(pixels>32*1024*1024)throw new Error("Texture export exceeds the 32 Mi-pixel limit.");
      images.set(key,getTexture(item,target.index));
    }
    exports.push({material:target.material,texture:images.get(key)});
  }
  return exports;
}
function exportGLTFModel(){
  const item=selected();if(item?.kind!=="model")return;
  try{
    const gltf=exportGLTF(item.data,{textures:exportTextures(),pose:viewport?.skeleton?viewport.pose:null});
    saveBlob(new Blob([JSON.stringify(gltf)],{type:"model/gltf+json"}),item.name.replace(/\.[^.]+$/,"")+".gltf");
  }catch(e){notice(e.message);}
}
function exportDAEModel(){
  const item=selected();if(item?.kind!=="model")return;
  try{
    const dae=exportDAE(item.data,{textures:exportTextures(),pose:viewport?.skeleton?viewport.pose:null});
    saveBlob(new Blob([dae],{type:"model/vnd.collada+xml"}),item.name.replace(/\.[^.]+$/,"")+".dae");
  }catch(e){notice(e.message);}
}
function exportFBXModel(){
  const item=selected();if(item?.kind!=="model")return;
  try{
    const fbx=exportFBX(item.data,{textures:exportTextures(),pose:viewport?.skeleton?viewport.pose:null});
    saveBlob(new Blob([fbx],{type:"application/octet-stream"}),item.name.replace(/\.[^.]+$/,"")+".fbx");
  }catch(e){notice(e.message);}
}
$("open").addEventListener("click",()=>{requestedCatalogHash=null;$("file-input").click();});
function standardFolderPicker(){
  $("folder-input").value="";$("folder-input").click();
}
async function connectFolderHandle(handle,attempt,storageRevision=storageVersion,statusText="Reading the selected folder locally…"){
  folder.status=statusText;folderStatus();
  try{
    const result=await collectFolderFiles(handle,{shouldContinue:()=>attempt===connectAttempt});
    if(attempt!==connectAttempt)return;
    await chooseFolder(result.files,{name:result.name,paths:result.paths,handle,storageRevision});
  }catch(error){
    if(attempt!==connectAttempt)return;
    folder.status="Could not read the folder: "+error.message+" Try the standard folder picker.";
    folderStatus();
  }
}
async function pickFolder(){
  if(libraryTab!=="folder")setLibraryTab("folder");
  const attempt=++connectAttempt;
  if(typeof window.showDirectoryPicker!=="function"){standardFolderPicker();return;}
  try{
    const handle=await window.showDirectoryPicker({mode:"read",id:"eigetsu-game"});
    if(attempt===connectAttempt)await connectFolderHandle(handle,attempt);
  }catch(error){
    if(attempt!==connectAttempt||error.name==="AbortError")return;
    folder.status="The browser could not open its directory picker. Use the standard folder picker.";
    folderStatus();
    standardFolderPicker();
  }
}
async function reconnectFolder(){
  if(!savedRecord){await pickFolder();return;}
  const handle=savedRecord.handle,storageRevision=storageVersion;
  // Without a handle the button re-selects; in browsers without the picker the
  // standard folder input opens on this same click.
  if(!handle){await pickFolder();return;}
  // A blocked permission cannot be re-prompted usefully; select again.
  if(savedPermission==="denied"||savedPermission==="unavailable"){await pickFolder();return;}
  const attempt=++connectAttempt;
  const permission=await folderPermission(handle,true);
  savedPermission=permission;
  if(attempt!==connectAttempt)return;
  if(permission==="granted"){
    folder.reconnecting=true;folderStatus();
    try{await connectFolderHandle(handle,attempt,storageRevision);}
    finally{folder.reconnecting=false;folderStatus();}
  }else{
    folder.status="Folder access was not granted. Select the folder again to reconnect.";
    folderStatus();
  }
}
async function restoreRememberedFolder(){
  const revision=persistenceRevision,attempt=connectAttempt;
  try{
    const initialRevision=await initialFolderState,record=initialRecord;
    initialRecord=null;
    if(revision!==persistenceRevision||attempt!==connectAttempt||!rememberEnabled||!record||initialRevision!==storageVersion)return;
    savedRecord=record;rememberEnabled=true;
    restoreCachedFolder(record);
    if(record.handle){
      // Query only: a request needs a user gesture, so startup never prompts.
      savedPermission=await folderPermission(record.handle);
      if(revision===persistenceRevision&&attempt===connectAttempt&&savedPermission==="granted"){
        storageMessage="Saved folder found. Reconnecting automatically.";
        folder.reconnecting=true;
        folderStatus();
        try{await connectFolderHandle(record.handle,++connectAttempt,storageVersion,"Reconnecting to "+record.snapshot.name+"…");}
        finally{folder.reconnecting=false;folderStatus();}
        return;
      }
      storageMessage=savedPermission==="prompt"?
        "Saved folder found. Allow folder access to reconnect, or select the folder again.":
        "Saved folder access is blocked. Select the folder again to reconnect.";
    }else{
      storageMessage="Saved index found. "+reselectMessage();
    }
  }catch{ /* Storage is optional and may be disabled. */ }
  folderStatus();
}
$("folder-choose").addEventListener("click",()=>void pickFolder());
$("folder-standard").addEventListener("click",()=>{++connectAttempt;standardFolderPicker();});
$("folder-reconnect").addEventListener("click",()=>void reconnectFolder());
$("viewer-start-reconnect").addEventListener("click",()=>void reconnectFolder());
$("folder-forget").addEventListener("click",()=>{++connectAttempt;void forgetFolder();});
$("folder-remember").addEventListener("change",()=>{
  if(!$("folder-remember").checked){++connectAttempt;void forgetFolder();return;}
  void enableRemembering();
});
$("session-restore").addEventListener("change",()=>{
  sessionRestoreEnabled=$("session-restore").checked;
  sessionPreferenceSave();
  // Never save here: re-enabling after a reload would replace the saved session
  // with the current empty one. Only interactions and asset opens save.
  sessionStatus(sessionRestoreEnabled?"Session restore is on. The saved session is restored after the folder reconnects.":
    "Session restore is off. Saved session settings remain until Reset session.");
});
$("session-reset").addEventListener("click",()=>void resetSession());
$("folder-tab").addEventListener("click",()=>{if(libraryTab!=="folder")setLibraryTab("folder");});
$("viewer-start-choose").addEventListener("click",()=>void pickFolder());
$("viewer-start-open").addEventListener("click",()=>$("open").click());
$("viewer-start-sample").addEventListener("click",openSampleModel);
$("folder-input").addEventListener("change",async e=>{const files=[...e.target.files];e.target.value="";await chooseFolder(files);});
$("folder-cancel").addEventListener("click",()=>{
  const reconnecting=folder.reconnecting;
  ++connectAttempt;folder.reconnecting=false;
  stopFolderWorker();folder.indexing=false;folder.indexDone=0;folder.indexTotal=0;
  if(reconnecting){
    folder.status="Folder reconnection canceled.";
    folderStatus();return;
  }
  folder.status="Indexing canceled. The partial list contains "+fmt(folder.entries.length)+" assets.";
  pendingFolderMessage(folder.name,"Indexing was canceled.");folderStatus();listFolder();
});
$("folder-clear").addEventListener("click",()=>{
  ++connectAttempt;++persistenceRevision;resetFolder();folderQuery="";$("search").value="";
  try{localStorage.setItem("eigetsu-folder-query-v1","");}catch{}
  if(savedRecord)restoreCachedFolder(savedRecord);
  listFolder();
});
$("folder-more").addEventListener("click",()=>{
  if(libraryTab==="catalog"&&inventory){catalogLimit+=CATALOG_PAGE_SIZE;listInventory();}
  else{folderLimit+=100;listFolder();}
});
function syncInventoryControls(){
  const loaded=!!inventory;
  $("catalog-clear").hidden=!loaded;
  $("catalog-load").textContent=loaded?"Load another catalog":"Load catalog";
  $("catalog-filters").hidden=!(libraryTab==="catalog");
  $("filter-ext-label").hidden=!loaded;
  $("filter-identity-label").hidden=!loaded;
  $("filter-duplicates-label").hidden=!loaded;
  for(const id of ["filter-ext","filter-identity","filter-duplicates"])$(id).disabled=!loaded;
}
function resetCatalogFilters(){
  catalogFilters.ext="";catalogFilters.identity="";catalogFilters.duplicatesOnly=false;catalogFilters.category="";
  $("filter-ext").value="";$("filter-identity").value="";$("filter-duplicates").checked=false;
  $("filter-category").value="";syncCatalogCategoryRail();
}
function refreshInventoryModel(){
  if(inventory)inventory.model=buildCatalogModel({entries:inventory.entries,meta:inventory.meta,references:allReferenceEntries,personal:mergePersonalLabels(personal),identities:inventory.identities});
}
async function loadCatalogFiles(files){
  const generation=++catalogLoadGeneration;
  const status=$("catalog-import-status");
  const fail=message=>{status.dataset.status="error";status.textContent=message+(inventory?" The previous catalog is still loaded.":"");};
  if(!files.length)return;
  let total=0;
  for(const file of files){
    if(file.size>MAX_CATALOG_BYTES){fail("Could not load "+file.name+": the file exceeds the 256 MiB limit.");return;}
    total+=file.size;
  }
  if(total>MAX_CATALOG_BYTES){fail("Could not load the selected files: together they exceed the 256 MiB limit.");return;}
  let texts;
  try{texts=await Promise.all(files.map(file=>file.text()));}
  catch(error){if(generation===catalogLoadGeneration)fail("Could not read the selected files: "+error.message);return;}
  if(generation!==catalogLoadGeneration)return;
  try{
    const picked={catalog:[],entries:[],archives:[]};
    texts.forEach((text,index)=>{
      const kind=catalogInputKind(text);
      if(!kind)throw new Error(files[index].name+" is not an eigetsu catalog or FData extraction inventory file.");
      picked[kind].push(index);
    });
    for(const [kind,label] of [["catalog","catalog"],["entries","entries inventory"],["archives","archives inventory"]])
      if(picked[kind].length>1)throw new Error("Select only one "+label+" file.");
    if(picked.catalog.length&&(picked.entries.length||picked.archives.length))throw new Error("Load either an eigetsu catalog or an extraction inventory, not both.");
    if(picked.archives.length&&!picked.entries.length)throw new Error("archives.jsonl needs its matching entries.jsonl.");
    let parsed,label,archiveNote="";
    if(picked.catalog.length){
      parsed=parseCatalog(texts[picked.catalog[0]]);
      label=files[picked.catalog[0]].name;
    }else if(picked.entries.length){
      const assembled=assembleInventoryCatalog({entriesText:texts[picked.entries[0]],archivesText:picked.archives.length?texts[picked.archives[0]]:null});
      parsed={meta:assembled.meta,entries:assembled.entries,identities:assembled.identities,errors:assembled.errors};
      label=files[picked.entries[0]].name+(picked.archives.length?" + "+files[picked.archives[0]].name:"");
      if(!assembled.archivesLoaded)archiveNote=" · archives.jsonl not loaded, archive SHA-256 values are unknown";
    }else throw new Error("Select entries.jsonl, optionally with archives.jsonl.");
    inventory={meta:parsed.meta,entries:parsed.entries,identities:parsed.identities,errors:parsed.errors};
    refreshInventoryModel();
    assetSelection=null;catalogLimit=CATALOG_PAGE_SIZE;resetCatalogFilters();
    const model=inventory.model;
    $("filter-ext").replaceChildren(option("","All extensions"),...model.extensionList.map(x=>option(x.ext,x.ext+" ("+fmt(x.count)+")")));
    const stats=model.stats;
    status.dataset.status="ok";
    status.textContent="Loaded "+label+": "+fmt(stats.entries)+" entries · "+fmt(stats.extensions)+" extensions · "+fmt(stats.archives)+" archives · "+fmt(stats.duplicateGroups)+" duplicate groups"+(stats.identities?" · "+fmt(stats.identities)+" identities":"")+(inventory.errors?" · "+fmt(inventory.errors)+" malformed lines skipped":"")+archiveNote+".";
    syncInventoryControls();
    if(libraryTab==="catalog")list();else setLibraryTab("catalog");
  }catch(error){fail("Could not load "+files.map(file=>file.name).join(" + ")+": "+error.message);}
}
$("catalog-load").addEventListener("click",()=>{$("catalog-input").value="";$("catalog-input").click();});
$("catalog-input").addEventListener("change",async e=>{const files=[...e.target.files];e.target.value="";if(files.length)await loadCatalogFiles(files);});
$("catalog-clear").addEventListener("click",()=>{
  ++catalogLoadGeneration;
  inventory=null;assetSelection=null;catalogLimit=CATALOG_PAGE_SIZE;resetCatalogFilters();
  updateResearchIdentity();
  $("filter-ext").replaceChildren(option("","All extensions"));
  $("catalog-import-status").dataset.status="";
  $("catalog-import-status").textContent="No catalog loaded. Import a local eigetsu-catalog/1 or eigetsu-catalog/2 file, or an FData extraction inventory (entries.jsonl with optional archives.jsonl), to browse the full inventory.";
  syncInventoryControls();
  if(libraryTab==="catalog")list();
});
for(const id of ["filter-ext","filter-identity"])$(id).addEventListener("change",()=>{
  if(id==="filter-ext")catalogFilters.ext=$("filter-ext").value;else catalogFilters.identity=$("filter-identity").value;
  catalogLimit=CATALOG_PAGE_SIZE;listInventory();
});
$("filter-duplicates").addEventListener("change",()=>{
  catalogFilters.duplicatesOnly=$("filter-duplicates").checked;catalogLimit=CATALOG_PAGE_SIZE;listInventory();
});
$("filter-category").addEventListener("change",()=>{
  catalogFilters.category=$("filter-category").value;syncCatalogCategoryRail();
  catalogLimit=CATALOG_PAGE_SIZE;
  if(inventory)listInventory();else listCatalog();
});
$("asset-folder").addEventListener("click",()=>{
  if(!assetSelection)return;
  folderQuery=assetSelection.fileId;setLibraryTab("folder");folderLimit=100;listFolder();
  if(!folder.name)pickFolder();
});
$("asset-open").addEventListener("click",async()=>{
  if(!assetSelection)return;
  const item=library.find(x=>!x.demo&&x.sha256===assetSelection.sha256);
  if(item){current=item.id;textureIndex=0;surface="";setLibraryTab("files");scheduleSessionSave(0);return;}
  if(folder.connected&&assetSelection.ext==="g1m"){
    const status=await openCatalogSelection(assetSelection,"asset-message");
    if(status==="opened"||status==="cancelled"||status==="busy"||status==="ambiguous"||status==="failed")return;
  }
  requestedCatalogHash=assetSelection.sha256;
  $("file-input").value="";$("file-input").click();
});
$("asset-manual").addEventListener("click",()=>{
  if(!assetSelection)return;
  cancelCatalogOpen();
  requestedCatalogHash=assetSelection.sha256;
  $("file-input").value="";$("file-input").click();
});
function cancelWishOpen(){catalogMovieOpenRequest++;}
function cancelCatalogOpen(){
  catalogOpener.cancel();
  catalogOpenRequest++;
  if(catalogOpening){
    catalogOpening=false;
    $("catalog-message").textContent="";$("asset-message").textContent="";
  }
}
async function openCatalogSelection(target,messageId){
  const generation=folderGeneration,authority=sessionAuthority;
  const request=++catalogOpenRequest;
  catalogOpening=true;
  $(messageId).textContent="Checking the local model…";
  // Session folder keys include the folder generation. Never associate a
  // loose session file or an older folder's hash with a current index entry.
  const knownHashes=new Map(library.filter(x=>!x.demo&&x.kind==="model"&&x.folderKey&&x.sha256)
    .map(x=>[x.folderKey,x.sha256]));
  try {
    const status=await catalogOpener.open(target,folder,{
      read:readFolderEntryBytes,hash:sha256Bytes,
      knownHash:entry=>entry.sha256??knownHashes.get(entry.key),
      stillValid:()=>generation===folderGeneration&&authority===sessionAuthority&&folder.connected&&
        folder.finished&&folder.complete&&!folder.indexing,
      commit:async(entry,bytes,sha256,live)=>{
        if(!live())return "cancelled";
        if(loading||folderOpening)return "busy";
        const existing=library.find(x=>!x.demo&&x.kind==="model"&&x.sha256===sha256);
        if(existing){
          existing.folderKey=entry.key;entry.sha256=sha256;refreshFolderEntryLabels(entry);
          current=existing.id;textureIndex=0;surface="";revealCurrent();noteSessionAsset(entry);
          setLibraryTab("files");scheduleSessionSave(0);focusPreview();pushDeepLink();
          return "opened";
        }
        const result=await openFiles([{name:entry.name,size:bytes.byteLength}],entry.key,{bytes,sha256,live});
        if(result!=="opened"||!live())return result??"failed";
        entry.sha256=sha256;refreshFolderEntryLabels(entry);noteSessionAsset(entry);void saveSession();
        void favoritesRecentStore.recordRecent({identity:"folder:"+folder.name+"|"+folderEntryIdentity(entry),kind:"folder",
          name:entry.name,folderName:folder.name,ext:entry.ext,path:entry.path,fileId:entry.fileId,
          descriptor:entry.descriptor,size:entry.size,lastModified:entry.lastModified,openedAt:Date.now()});
        return "opened";
      }
    });
    // A later selection owns the message and preview now.
    if(status==="cancelled"||generation!==folderGeneration||authority!==sessionAuthority||request!==catalogOpenRequest)return status;
    if(status!=="opened")$(messageId).textContent=catalogOpenGuidance[status]??catalogOpenGuidance.failed;
    else $(messageId).textContent="";
    return status;
  } finally {
    if(request===catalogOpenRequest)catalogOpening=false;
  }
}
$("catalog-folder").addEventListener("click",()=>{
  const entry=catalogEntries().find(e=>e.id===catalogSelection);if(!entry)return;
  if(entry.id===localCinematicLabel.id){
    if(!folder.connected){void pickFolder();return;}
    // Generic fallback only: show indexed movie files without linking or
    // claiming that any one of them is the catalog label.
    folderQuery="";libraryViewSearch.set("folder","");typeFilters.folder="all";folderBrowserCategory="movie";folderBrowserSelectionKey=null;folderLimit=100;setLibraryTab("folder");
    return;
  }
  folderQuery=entry.fileId||entry.name;libraryViewSearch.set("folder",folderQuery);typeFilters.folder="model";folderBrowserCategory="model";folderBrowserSelectionKey=null;folderLimit=100;setLibraryTab("folder");
  if(!folder.name)void pickFolder();
});
function openSampleModel(){
  // An explicit demo choice shows the demo, not a Compare session kept behind a
  // browse workspace.
  closeCompare({focus:false});
  current=library.find(item=>item.id==="demo-model").id;
  textureIndex=0;surface="";surfaceIndex=-1;
  revealCurrent();setLibraryTab("files");
  $("asset-title").focus();
}
$("try-sample").addEventListener("click",openSampleModel);
$("viewer-start-sample").addEventListener("click",openSampleModel);
$("files-tab").addEventListener("click",()=>{if(libraryTab!=="files")setLibraryTab("files",{restoreTimeline:true});});
$("favorites-tab").addEventListener("click",()=>{if(libraryTab!=="favorites")setLibraryTab("favorites");});
$("recent-tab").addEventListener("click",()=>{if(libraryTab!=="recent")setLibraryTab("recent");});
$("catalog-tab").addEventListener("click",()=>{if(libraryTab!=="catalog")setLibraryTab("catalog");});
function setCatalogLayout(layout){
  const root=document.querySelector(".catalog-browser-layout");
  if(!root)return;
  root.dataset.catalogView=layout;
  $("catalog-list-view").setAttribute("aria-pressed",String(layout==="list"));
  $("catalog-grid-view").setAttribute("aria-pressed",String(layout==="grid"));
}
// The category rail drives the existing select, which stays the single source.
function syncCatalogCategoryRail(){
  for(const button of document.querySelectorAll("[data-catalog-category]"))
    button.setAttribute("aria-pressed",String(button.dataset.catalogCategory===$("filter-category").value));
}
for(const button of document.querySelectorAll("[data-catalog-category]"))button.addEventListener("click",()=>{
  $("filter-category").value=button.dataset.catalogCategory;
  $("filter-category").dispatchEvent(new Event("change",{bubbles:true}));
});
$("catalog-list-view").addEventListener("click",()=>setCatalogLayout("list"));
$("catalog-grid-view").addEventListener("click",()=>setCatalogLayout("grid"));
$("catalog-open").addEventListener("click",async()=>{
  const entry=catalogEntries().find(e=>e.id===catalogSelection);if(!entry)return;
  if(entry.id===localCinematicLabel.id){
    if(wishManualFallback){catalogMovieOpenRequest++;movieLinks.dialog();return;}
    if(folder.connected){void openWishFromConnectedFolder();return;}
    catalogMovieOpenRequest++;
    if(movieLinks.state().link)void movieLinks.open();else movieLinks.dialog();
    return;
  }
  if(folder.connected&&entry.sha256){
    const status=await openCatalogSelection(entry,"catalog-message");
    if(status==="opened"||status==="cancelled"||status==="busy"||status==="ambiguous"||status==="failed")return;
  }
  const item=library.find(x=>!x.demo&&x.kind==="model"&&x.sha256===entry.sha256);
  if(item){current=item.id;textureIndex=0;surface="";revealCurrent();setLibraryTab("files");scheduleSessionSave(0);focusPreview();return;}
  requestedCatalogHash=entry.sha256;
  $("file-input").value="";$("file-input").click();
});
$("catalog-manual").addEventListener("click",()=>{
  const entry=catalogEntries().find(e=>e.id===catalogSelection);if(!entry)return;
  requestedCatalogHash=entry.sha256;
  $("file-input").value="";$("file-input").click();
});
$("catalog-movie-relink").addEventListener("click",()=>{cancelWishOpen();movieLinks.dialog();});
$("catalog-movie-clear").addEventListener("click",()=>{cancelWishOpen();void movieLinks.clear();});
$("label-model").addEventListener("click",()=>{
  const item=selected();if(!item||item.demo||item.kind!=="model"||!item.sha256)return;
  const prior=personal.find(e=>e.sha256===item.sha256);
  $("label-name").value=prior?.name??"";
  $("label-aliases").value=prior?.aliases.join(", ")??"";
  $("label-variant").value=prior?.variant??"";
  $("label-evidence").value=prior?.evidence??"";
  $("label-dialog").showModal();
});
$("label-close").addEventListener("click",()=>$("label-dialog").close());
$("label-cancel").addEventListener("click",()=>$("label-dialog").close());
$("label-form").addEventListener("submit",e=>{
  e.preventDefault();const item=selected();if(!item||item.demo||!item.sha256)return;
  let label;
  try{label=makePersonalLabel({name:$("label-name").value,aliases:$("label-aliases").value,
    variant:$("label-variant").value,evidence:$("label-evidence").value,sha256:item.sha256,fileId:item.fileId});}
  catch(err){$("label-evidence").setCustomValidity(err.message);$("label-evidence").reportValidity();return;}
  personal=personal.filter(x=>x.sha256!==label.sha256);personal.push(label);
  const saved=savePersonal();$("label-dialog").close();
  catalogSelection=label.id;refreshInventoryModel();refreshFolderLabels();
  if(inventory&&!assetSelection)assetSelection=inventory.entries.find(a=>a.sha256===label.sha256)??null;
  setLibraryTab("catalog");
  if(!saved)$("catalog-message").textContent="Browser storage is unavailable. This label will last for this session only.";
});
$("label-form").addEventListener("input",()=>$("label-evidence").setCustomValidity(""));
// Removing a personal label asks in-app; focus starts on Keep label.
let labelRemoveTarget=null;
function removePersonalLabelById(id){
  const entry=personal.find(x=>x.id===id);if(!entry)return;
  personal=personal.filter(x=>x.id!==entry.id);const saved=savePersonal();catalogSelection=null;refreshInventoryModel();refreshFolderLabels();listCatalog();
  if(!saved)$("catalog-message").textContent="Browser storage is unavailable. The saved label may return after reload.";
}
$("catalog-remove").addEventListener("click",()=>{
  const entry=personal.find(x=>x.id===catalogSelection);if(!entry)return;
  labelRemoveTarget=entry.id;
  $("label-remove-dialog").showModal();
  $("label-remove-keep").focus();
});
$("label-remove-keep").addEventListener("click",()=>{labelRemoveTarget=null;$("label-remove-dialog").close();});
$("label-remove-confirm").addEventListener("click",()=>{const id=labelRemoveTarget;labelRemoveTarget=null;$("label-remove-dialog").close();removePersonalLabelById(id);});
// Escape, Keep and Remove all return focus to the trigger; a hidden trigger simply keeps it.
$("label-remove-dialog").addEventListener("close",()=>$("catalog-remove").focus());
$("file-input").addEventListener("change",async e=>{const files=[...e.target.files];e.target.value="";await openFiles(files);});
$("file-input").addEventListener("cancel",()=>{requestedCatalogHash=null;});
$("type-filter").addEventListener("change",()=>{
  if(libraryTab==="catalog")return;
  typeFilters[libraryTab]=$("type-filter").value;
  if(libraryTab==="folder")folderLimit=100;
  list();
});
$("search").addEventListener("input",()=>{
  if(libraryTab==="folder"){folderQuery=$("search").value;folderLimit=100;try{localStorage.setItem("eigetsu-folder-query-v1",folderQuery);}catch{}}
  else if(libraryTab==="files"){sessionQuery=$("search").value;try{localStorage.setItem("eigetsu-session-query-v1",sessionQuery);}catch{}}
  if(libraryTab==="catalog")catalogLimit=CATALOG_PAGE_SIZE;
  list();
});
$("clear").addEventListener("click",()=>{
  cancelWishOpen();
  loadGeneration++;loading=false;
  for(const removal of pendingSessionRemovals)clearTimeout(removal.timer);
  pendingSessionRemovals.splice(0);renderSessionRemovals();
  for(let i=library.length-1;i>=0;i--)if(!library[i].demo)library.splice(i,1);
  autoLinkToken++;linkedTextures=[];linkedBytes=0;linkedStageIncomplete=false;cancelThumbnails();
  rampItemId="";rampTextureIndex=-1;rampSlice=0;
  collisionShapes=null;collisionItemId=null;viewport?.setCollisionShapes(null);$("collision-controls").hidden=true;
  refreshCompareSources();
  if(viewport){viewport.setRampTexture(null);viewport.toon=false;viewport.setMaterialTextures(new Map());}
  $("toon-toggle").checked=false;refreshToonStatus();
  current=library[0].id;surface="";textureIndex=0;textureCache.clear();show();
});
$("submesh").addEventListener("change",()=>{viewport?.selectSubmesh(Number($("submesh").value));});
$("g1mx-entry").addEventListener("change",()=>{
  const item=selected();
  if(item?.kind==="model-pack")showG1MXEntry(item,Number($("g1mx-entry").value));
});
$("kscl-mode").addEventListener("change",()=>{
  const item=selected();
  if(item?.kind==="kscl")drawKSCL(item.data);
});
// Mesh groups from 0x10009 decide which submeshes are drawn together. The
// inspector merges records sharing a tag into one row and keeps the composite
// identity of every record for saved visibility sets. Group visibility is a
// viewer-only preview setting: it never changes the decoded model and only
// changes which already-uploaded submeshes the renderer submits (no archive
// rescan, texture relink, shader translation or geometry reupload). Exports
// ignore it.
let meshGroupState=[];
// The item whose model controls are on screen. A G1MX pack previews one
// embedded model at a time while the pack stays the selected library item.
let previewModelItem=null;
const meshGroupChecks=new WeakMap();
const meshSubmeshChecks=new WeakMap();
const meshGroupIsolates=new WeakMap();
const meshGroupViews=new WeakMap();
// "Remember last selection" is a user preference, never an engine claim.
const meshGroupRemember={enabled:false};
const MESH_GROUP_PAGE_SIZE=50,MESH_SUBMESH_PAGE_SIZE=50;
const RESOLVING_NOTICE="Resolving the model's render-parts data…";
const UNGROUPED_MESH_KEY=Symbol("Ungrouped");
const meshSource=mesh=>mesh.sourceIndex??mesh.index;

function meshGroupView(item){
  let view=item?meshGroupViews.get(item):null;
  if(!view){
    view={list:"all",query:"",collapsed:new Set(),sets:[],generation:0,lastApplied:false,
      modelState:"all",modelStateNotice:"",stateRequest:0,customSelection:null,initialChecked:false,folderGeneration};
    if(item)meshGroupViews.set(item,view);
  }
  return view;
}
function meshGroupKindLabel(group){
  const kinds=[...(group.kinds??[])].sort((a,b)=>a-b);
  if(!kinds.length)return "";
  const hex=kind=>"0x"+kind.toString(16);
  return kinds.length===1?hex(kinds[0]):"mixed kinds ("+kinds.map(hex).join(", ")+")";
}

// Pure: renderer submesh indices to hide. A submesh hides when every group
// that lists it is unchecked or when it is hidden on its own; an isolated
// submesh is the only one shown. Submeshes no group lists stay visible.
function hiddenSubmeshIndices(submeshes,groups,submeshHidden,isolate=null){
  const grouped=new Set(),groupVisible=new Set();
  for(const group of groups)for(const index of group.indices){
    grouped.add(index);if(group.checked)groupVisible.add(index);
  }
  return submeshes.filter(mesh=>{
    const source=meshSource(mesh);
    if(isolate!==null)return source!==isolate;
    return submeshHidden.has(source)||(grouped.has(source)&&!groupVisible.has(source));
  }).map(mesh=>mesh.index);
}
function applyMeshGroups(){
  const item=previewModelItem??selected(),meshes=item?.data?.submeshes??[];
  const hidden=hiddenSubmeshIndices(meshes,meshGroupState,
    meshSubmeshChecks.get(item)??new Set(),meshGroupIsolates.get(item)??null);
  viewport?.setHidden(hidden);
  updateMeshGroupCounts(meshes,hidden);
}
function updateMeshGroupCounts(meshes,hidden){
  const label=$("mesh-group-visible");
  if(!label)return;
  const counts=triangleCount(meshes,new Set(hidden));
  const on=meshGroupState.filter(group=>group.checked).length;
  label.textContent=on+" / "+meshGroupState.length+" group"+(meshGroupState.length===1?"":"s")+" · "+
    fmt(counts.shown)+" / "+fmt(counts.total)+" triangles visible"+
    (meshGroupIsolates.get(previewModelItem??selected())!==undefined?" · isolate active":"");
}
function applyMeshVisibilityAction(){
  // Visibility controls affect the full model. Exit the explicit framing
  // selection before applying them so the renderer honors the hidden set.
  const select=$("submesh");
  if(select.value!=="-1"){select.value="-1";viewport?.selectSubmesh(-1);}
  applyMeshGroups();
}
// Resolve shared model parts against this folder. The
// result is cached per folder generation and G1M id; a failed chain is not
// cached. Everything is read-only: one kidsobjdb object index and one GRP file.
async function verifyModelInFolder(item,g1m,generation){
  const entry=folderAssetMap().get(g1m);
  if(!entry||entry.ext!=="g1m"||!item.sha256)return "This model cannot be matched to the new folder.";
  try{
    const size=entry.descriptor?.raw??entry.file?.size;
    if(size>MAX_FILE||size!==item.size)return "The model in the new folder differs.";
    const hash=await sha256Bytes(await readFolderEntryBytes(entry));
    if(generation!==folderGeneration||hash!==item.sha256)return "The model in the new folder differs.";
  }catch{return "The model in the new folder could not be verified.";}
  return null;
}
async function resolveModelState(item,{fresh=false,verifyFolder=false}={}){
  const fallback=reason=>({ok:false,reason});
  const approved=approvedNeutralVisibility(item);
  if(approved)return approved;
  if(item?.demo)return fallback("Synthetic demo models have no folder databases.");
  if(item?.g1mxModelIndex!==undefined)return fallback("Embedded G1MX models have no G1M file ID.");
  if(!folder.connected)return fallback("Open the game folder to resolve the model's parts data.");
  const g1m=item?.fileId?parseInt(item.fileId,16):null;
  if(!Number.isSafeInteger(g1m))return fallback("This model has no G1M file ID.");
  const generation=folderGeneration,key="base:"+generation+":"+g1m;
  if(verifyFolder){
    const reason=await verifyModelInFolder(item,g1m,generation);
    if(reason)return fallback(reason);
  }
  if(!fresh&&modelStateResolutions.has(key))return modelStateResolutions.get(key);
  const task=(async()=>{
    let objects=await objectIndex(autoLinkToken);
    if(!objects&&generation===folderGeneration)objects=await objectIndex(autoLinkToken);
    if(generation!==folderGeneration)return fallback("The folder changed while resolving parts data.");
    if(!objects||!objects.records||objects.truncated)return fallback("The object database index is unavailable or incomplete.");
    const sets=resolveFolderPartsSets(objects.objectsByHash,g1m);
    if(!sets.ok)return sets;
    const entry=folderAssetMap().get(sets.grpFileId);
    if(!entry||entry.ext!=="grp")return fallback("The model's GRP group table is not in this folder.");
    let grp;
    try{grp=parseGRP(await readFolderEntryBytes(entry));}
    catch(error){return fallback("The GRP group table could not be read: "+(error?.message||error));}
    if(generation!==folderGeneration)return fallback("The folder changed while resolving parts data.");
    const partition=grpPartBlocks(grp.records,item.data.meshGroups??[]);
    if(!partition.ok)return fallback(partition.reason);
    return sharedPartsVisibility(sets.partsSets,partition.blocks);
  })();
  cacheModelStateResolution(key,task);
  return task;
}
function cacheModelStateResolution(key,task){
  modelStateResolutions.delete(key);
  modelStateResolutions.set(key,task);
  while(modelStateResolutions.size>32)modelStateResolutions.delete(modelStateResolutions.keys().next().value);
  task.then(result=>{if(!result?.ok&&modelStateResolutions.get(key)===task)modelStateResolutions.delete(key);},
    ()=>{if(modelStateResolutions.get(key)===task)modelStateResolutions.delete(key);});
}
// Resolve the separate INFERRED reference appearance: Model -> Folder ->
// PartsSets -> S0/S4 candidate -> exact GRP part blocks (list 1 + list 2).
// Nothing here changes Default, All, Coherent, Custom or Reset.
async function resolveReferenceAppearance(item,{fresh=false,verifyFolder=false}={}){
  const fallback=reason=>({ok:false,reason});
  if(item?.demo)return fallback("Synthetic demo models have no folder databases.");
  if(item?.g1mxModelIndex!==undefined)return fallback("Embedded G1MX models have no G1M file ID.");
  if(!folder.connected)return fallback("Open the game folder to resolve the model's PartsSet data.");
  const g1m=item?.fileId?parseInt(item.fileId,16):null;
  if(!Number.isSafeInteger(g1m))return fallback("This model has no G1M file ID.");
  const generation=folderGeneration,key="ref:"+generation+":"+g1m;
  if(verifyFolder){
    const reason=await verifyModelInFolder(item,g1m,generation);
    if(reason)return fallback(reason);
  }
  if(!fresh&&modelStateResolutions.has(key))return modelStateResolutions.get(key);
  const task=(async()=>{
    let objects=await objectIndex(autoLinkToken);
    if(!objects&&generation===folderGeneration)objects=await objectIndex(autoLinkToken);
    if(generation!==folderGeneration)return fallback("The folder changed while resolving PartsSet data.");
    if(!objects)return fallback("The object database index is unavailable.");
    if(!objects.records)return fallback("No kidsobjdb records are indexed in this folder.");
    if(objects.truncated)return fallback("The object database index is incomplete: "+(objects.reason??"a size cap was reached")+".");
    const folderSets=resolveFolderPartsSets(objects.objectsByHash,g1m);
    if(!folderSets.ok)return folderSets;
    const entry=folderAssetMap().get(folderSets.grpFileId);
    if(!entry||entry.ext!=="grp")return fallback("The model's GRP group table is not in this folder.");
    let bytes;
    try{bytes=await readFolderEntryBytes(entry);}
    catch(error){return fallback("The GRP group table could not be read: "+(error?.message||error));}
    if(generation!==folderGeneration)return fallback("The folder changed while resolving PartsSet data.");
    let grp;
    try{grp=parseGRP(bytes);}
    catch(error){return fallback("The GRP group table is invalid: "+(error?.message||error));}
    const partition=grpPartBlocks(grp.records,item.data.meshGroups??[]);
    if(!partition.ok)return fallback(partition.reason);
    const reference=referenceAppearanceVisibility({partsSets:folderSets.partsSets,blocks:partition.blocks});
    if(!reference.ok)return reference;
    const groupedSources=new Set((item.data.meshGroups??[]).flatMap(group=>group.indices??[]));
    const hiddenSources=new Set([...reference.hiddenSources].filter(index=>groupedSources.has(index)));
    return {ok:true,folderSets,partition,reference,hiddenSources};
  })();
  cacheModelStateResolution(key,task);
  return task;
}
function buildMeshGroups(item){
  const materialOf=new Map();
  for(const mesh of item?.kind==="model"?item.data.submeshes??[]:[])
    if(!materialOf.has(meshSource(mesh)))materialOf.set(meshSource(mesh),mesh.material);
  let checks=meshGroupChecks.get(item);
  if(!checks){checks=new Map();if(item)meshGroupChecks.set(item,checks);}
  let submeshHidden=meshSubmeshChecks.get(item);
  if(!submeshHidden){submeshHidden=new Set();if(item)meshSubmeshChecks.set(item,submeshHidden);}
  // One row per tag (existing behaviour), carrying every underlying record
  // identity. Rows whose submeshes are all skipped are omitted, like before.
  const rows=meshGroupRows(item?.kind==="model"?item.data.meshGroups??[]:[])
    .map(row=>({...row,indices:new Set([...row.indices].filter(index=>materialOf.has(index)))}))
    .filter(row=>row.indices.size);
  const grouped=new Set(rows.flatMap(row=>[...row.indices]));
  // Give drawable sources without a tag their own controls. A symbol avoids
  // collisions with names supplied by a file.
  const ungrouped=[...materialOf.keys()].filter(index=>!grouped.has(index));
  if(ungrouped.length)rows.push({key:UNGROUPED_MESH_KEY,label:"Ungrouped",tag:"",synthetic:true,
    members:[],lists:new Set(),kinds:new Set(),indices:new Set(ungrouped)});
  meshGroupState=rows.map(row=>({...row,checked:checks.get(row.key)??true}));
  for(const row of meshGroupState)checks.set(row.key,row.checked);
  const wrap=$("mesh-groups"),list=$("mesh-group-list");
  list.replaceChildren();wrap.hidden=!meshGroupState.length;
  if(!meshGroupState.length)return applyMeshGroups();
  const view=meshGroupView(item);
  let groupPage=0,visibleRows=[],listControls=[];

  const reportStatus=text=>{$("mesh-group-set-status").textContent=text;};
  const isCollapsed=row=>row.synthetic?view.collapsed.has(0):
    row.lists.size>0&&[...row.lists].every(list=>view.collapsed.has(list));
  const matchesFilter=row=>{
    if(view.list!=="all"&&(row.synthetic||!row.lists.has(Number(view.list))))return false;
    const query=view.query.trim().toLowerCase();
    return !query||String(row.tag||row.label||"").toLowerCase().includes(query);
  };
  const filteredRows=()=>meshGroupState.filter(row=>matchesFilter(row)&&!isCollapsed(row));

  // Preset toolbar: the fresh-load default is All groups.
  const groupLabel=(text,id)=>{const label=node("h4",text,"mesh-control-label");label.id=id;return label;};
  const presetsLabel=groupLabel("Visibility presets","mesh-group-actions-label");
  const toolbar=node("div",undefined,"mesh-group-toolbar");toolbar.id="mesh-group-actions";
  toolbar.setAttribute("role","group");toolbar.setAttribute("aria-labelledby",presetsLabel.id);
  const action=(label,title,handler)=>{
    const button=document.createElement("button");button.type="button";button.textContent=label;
    if(title)button.title=title;button.addEventListener("click",handler);toolbar.append(button);return button;
  };
  action("All groups","Display every mesh group.",()=>void chooseModelState("all"));
  action("Main groups (heuristic)","Selects mesh groups classified as 0x20000. This is a viewer-generated selection, not a recovered in-game visibility preset.",()=>{
    meshGroupIsolates.delete(item);
    const keys=presetVisibleKeys(meshGroupState,"main"),main=hasMainGroups(meshGroupState);
    for(const row of meshGroupState){row.checked=keys.has(row.key);checks.set(row.key,row.checked);}
    renderGroups();syncListControls();applyMeshVisibilityAction();
    markModelStateCustom();
    if(!main)reportStatus("No 0x20000 groups in this model; the heuristic shows all groups instead of blanking the preview.");
  });
  action("Hide all","Hide every mesh group.",()=>{
    meshGroupIsolates.delete(item);
    for(const row of meshGroupState){row.checked=false;checks.set(row.key,false);}
    renderGroups();syncListControls();applyMeshVisibilityAction();
    markModelStateCustom();
  });
  // The visible-group counter sits with the Show control below, not in the
  // preset toolbar.
  const counter=node("span",undefined,"mesh-group-counter");counter.id="mesh-group-visible";

  // Model state: Default resolves shared folder parts, All shows every
  // group, Custom keeps the manual selection and Reset re-applies Default.
  // The resolved set is an Inferred default, never the game default: no
  // initialization evidence exists (see model-state.js).
  const stateBar=node("div",undefined,"mesh-group-toolbar mesh-group-states");stateBar.id="mesh-group-states";
  const stateLabel=groupLabel("Model state","mesh-group-states-label");
  stateBar.setAttribute("role","group");stateBar.setAttribute("aria-labelledby",stateLabel.id);
  const advancedLabel=groupLabel("Advanced inferred","mesh-group-advanced-label");
  const advancedBar=node("div",undefined,"mesh-group-toolbar mesh-group-states");advancedBar.id="mesh-group-advanced";
  advancedBar.setAttribute("role","group");advancedBar.setAttribute("aria-labelledby",advancedLabel.id);
  const stateButtons={};
  let resetButton=null;
  for(const [action,label,title] of [
    ["default","Default","Use the matching approved neutral reference or infer shared folder parts. The game default is Unknown."],
    ["all","All","Show every mesh group."],
    ["custom","Custom","Restore the last manual group and submesh selection, or keep the current one when none was made."],
    ["reset","Reset","Re-apply the inferred Default after manual changes."],
    ["coherent",COHERENT_LABEL,COHERENT_HINT],
    ["reference",REFERENCE_APPEARANCE_LABEL,referenceStateHint()]]) {
    const button=document.createElement("button");button.type="button";
    button.id="mesh-state-"+action;button.textContent=label;button.title=title;
    button.addEventListener("click",()=>void chooseModelState(action));
    if(action==="reset")resetButton=button;
    else {
      button.setAttribute("aria-pressed","false");
      if(action==="custom")button.disabled=!view.customSelection;
      stateButtons[action]=button;
    }
    (action==="coherent"||action==="reference"?advancedBar:stateBar).append(button);
  }
  // The static Default explanation stays in the live status for assistive
  // technology; sighted users get this short line and "How presets work".
  const stateBrief=node("p","Default is Inferred; the game default is Unknown.","field-note mesh-state-brief");
  stateBrief.setAttribute("aria-hidden","true");
  const stateStatus=node("p",undefined,"field-note mesh-state-status");stateStatus.id="mesh-state-status";
  stateStatus.setAttribute("role","status");
  // Coherent preview: the plan is listed before anything is hidden, including
  // the decisions the material guard refused. Nothing is applied until the
  // user confirms; the preset stays an explicit heuristic choice.
  const coherentPreview=node("div",undefined,"coherent-preview");coherentPreview.id="coherent-preview";
  coherentPreview.hidden=true;coherentPreview.setAttribute("role","region");
  coherentPreview.setAttribute("aria-label","Coherent (heuristic) preview");

  function setModelState(state,notice){
    if(state!=="default")view.approvedDefault=false;
    view.modelState=state;view.modelStateNotice=notice??"";
    for(const [action,button] of Object.entries(stateButtons))
      button.setAttribute("aria-pressed",String(action===state));
    stateStatus.textContent=notice||(state==="reference"?referenceStateHint():defaultStateHint());
    stateBrief.hidden=!!notice||state==="reference";
    stateStatus.className="field-note mesh-state-status"+(stateBrief.hidden?"":" visually-hidden");
  }
  // Any manual edit is a new request: it invalidates a pending Default
  // resolution so its late result cannot replace the edit, records the
  // selection Custom restores, and is the only kind of change that updates
  // the "Remember last selection" preference.
  function markModelStateCustom({remember=true}={}){
    view.stateRequest++;view.folderDefaultPending=false;view.pendingFolderAction=null;clearCoherentPreview();
    if(remember)rememberMeshSelection(item);
    view.customSelection={groups:new Set(meshGroupState.filter(row=>row.checked).map(row=>row.key)),
      submeshHidden:new Set(submeshHidden)};
    if(stateButtons.custom)stateButtons.custom.disabled=false;
    const state=nextModelState(view.modelState,"manual-edit");
    if(view.modelState!==state)setModelState(state);
  }
  function restoreCustomSelection(){
    const snapshot=view.customSelection;
    if(!snapshot)return;
    for(const row of meshGroupState){row.checked=snapshot.groups.has(row.key);checks.set(row.key,row.checked);}
    submeshHidden.clear();for(const source of snapshot.submeshHidden)submeshHidden.add(source);
    renderGroups();syncListControls();applyMeshVisibilityAction();
  }
  function setStateBusy(busy){
    stateButtons.default.disabled=busy;
    stateButtons.reference.disabled=busy;
    if(resetButton)resetButton.disabled=busy;
  }
  // Folder-derived selections cannot outlive the folder that supplied them.
  view.invalidateFolder=()=>{
    if(!stateStatus.isConnected)return;
    if(view.modelState==="default"&&view.approvedDefault)return;
    if(view.modelState!=="default"&&!view.folderDefaultPending&&view.modelState!=="reference")return;
    view.folderDefaultPending=view.modelState==="default"||view.folderDefaultPending;
    view.stateRequest++;setAllGroups();setModelState("all","Folder changed. Default can be resolved after indexing.");
  };
  view.resumeFolder=()=>{
    const action=view.pendingFolderAction||(view.folderDefaultPending?"default":null);
    if(!action||!stateStatus.isConnected||(previewModelItem??selected())!==item)return;
    view.folderDefaultPending=false;view.pendingFolderAction=null;
    void chooseModelState(action,{verifyFolder:true});
  };
  function setAllGroups(){
    meshGroupIsolates.delete(item);submeshHidden.clear();
    for(const row of meshGroupState){row.checked=true;checks.set(row.key,true);}
    renderGroups();syncListControls();applyMeshVisibilityAction();
  }
  // Coherent (heuristic): propose hiding submeshes that duplicate another
  // surface at the same depth, keeping at least one surface per bone region and
  // per material. It reads only measured structure (vertex proximity, bone-set
  // containment, material rows and material content) and is never presented as
  // a game-defined default; see coherent-preset.js.
  function clearCoherentPreview(){
    coherentPreview.hidden=true;coherentPreview.replaceChildren();
  }
  function coherentPreviewRow(entry,refused){
    const row=node("div",undefined,"coherent-preview-row"+(refused?" refused":""));
    row.append(node("span","#"+entry.source+" \u2192 #"+entry.keeper,"coherent-preview-pair"));
    row.append(node("span","material "+entry.materials.join("/")+" \u2192 "+entry.keeperMaterials.join("/"),"coherent-preview-material"));
    row.append(node("span",entry.region,"coherent-preview-region"));
    if(refused)row.append(node("span","refused: material content differs or would be lost","coherent-preview-reason"));
    return row;
  }
  function showCoherentPreview(){
    const plan=coherentPlan(item?.data,meshGroupState);
    coherentPreview.replaceChildren();
    const head=node("p",undefined,"field-note");
    head.textContent="Coherent (heuristic) preview: "+plan.hidden.size+" submesh(es) would be hidden, "+
      plan.refused.length+" refused by the material guard. Nothing is hidden yet. "+COHERENT_TAGLINE+".";
    const list=node("div",undefined,"coherent-preview-list");
    for(const entry of plan.applied)list.append(coherentPreviewRow(entry,false));
    for(const entry of plan.refused)list.append(coherentPreviewRow(entry,true));
    const actions=node("div",undefined,"coherent-preview-actions");
    const apply=node("button","Hide anyway","secondary");apply.type="button";apply.id="coherent-preview-apply";
    const cancel=node("button","Cancel","secondary");cancel.type="button";cancel.id="coherent-preview-cancel";
    apply.addEventListener("click",()=>applyCoherentPlan(plan));
    cancel.addEventListener("click",()=>clearCoherentPreview());
    actions.append(apply,cancel);
    coherentPreview.append(head,list,actions);
    coherentPreview.hidden=false;
  }
  function applyCoherentPlan(plan){
    meshGroupIsolates.delete(item);
    submeshHidden.clear();
    for(const source of plan.hidden)submeshHidden.add(source);
    for(const row of meshGroupState){
      const on=row.synthetic||[...row.indices].some(index=>!submeshHidden.has(index));
      row.checked=on;checks.set(row.key,on);
    }
    clearCoherentPreview();
    renderGroups();syncListControls();applyMeshVisibilityAction();
    setModelState(nextModelState(view.modelState,"coherent"),coherentSummary(plan));
  }
  async function chooseModelState(action,{verifyFolder=false}={}){
    if(!MODEL_STATE_ACTIONS.includes(action))return;
    clearCoherentPreview();
    // Any later choice or manual edit invalidates a pending resolution.
    const request=++view.stateRequest;
    view.folderDefaultPending=false;view.pendingFolderAction=null;
    const target=nextModelState(view.modelState,action);
    if(target==="all"){setAllGroups();setModelState("all");return;}
    if(target==="coherent"){showCoherentPreview();return;}
    if(target==="custom"){
      if(!view.customSelection){setModelState(view.modelState,"No manual selection to restore yet.");return;}
      restoreCustomSelection();setModelState("custom");return;
    }
    const isReference=target==="reference";
    // Keep inference pending until it completes on the current inspector.
    view.pendingFolderAction=target;
    // Default and Reset resolve shared folder parts; Reference resolves the
    // separate Folder PartsSet chain. Reset ignores the cache.
    setModelState(target,RESOLVING_NOTICE);
    setStateBusy(true);
    const result=isReference
      ? await resolveReferenceAppearance(item,{fresh:false,verifyFolder:verifyFolder||view.folderGeneration!==folderGeneration})
      : await resolveModelState(item,{fresh:action==="reset",verifyFolder:verifyFolder||view.folderGeneration!==folderGeneration});
    setStateBusy(false);
    // The preview may have moved on while the GRP and database bytes were read;
    // a rebuilt inspector has a new status element, so the old one is detached.
    if(request!==view.stateRequest||!stateStatus.isConnected||(previewModelItem??selected())!==item){
      // A later choice clears or replaces the pending action. Otherwise
      // retain it so the next visit can resume verification.
      return;
    }
    view.pendingFolderAction=null;
    if(isReference){
      if(!result.ok){
        setAllGroups();
        setModelState("all",referenceStateFallback(result.reason));
        return;
      }
      // Exact GRP part membership decides visibility at submesh granularity.
      // Merged tag rows stay on when any of their submeshes is selected;
      // submeshHidden carries the exact exclusions, so expanding a row shows
      // the precise inferred selection and lets the user adjust it manually.
      view.folderGeneration=folderGeneration;
      meshGroupIsolates.delete(item);submeshHidden.clear();
      for(const source of result.hiddenSources)submeshHidden.add(source);
      const keys=referenceVisibleKeys(meshGroupState,result.reference.visibleSources);
      for(const row of meshGroupState){row.checked=keys.has(row.key);checks.set(row.key,row.checked);}
      renderGroups();syncListControls();applyMeshVisibilityAction();
      setModelState("reference",referenceStateSummary(result.reference,result.reference.visibleSources,result.partition.totalSources));
      return;
    }
    const outcome=modelStateOutcome(action,result);
    if(outcome.state==="default"){
      view.folderGeneration=folderGeneration;
      view.approvedDefault=!!result.approvedNeutral;
      meshGroupIsolates.delete(item);submeshHidden.clear();
      for(const source of result.hiddenSources)submeshHidden.add(source);
      const keys=referenceVisibleKeys(meshGroupState,result.visibleSources);
      for(const row of meshGroupState){row.checked=keys.has(row.key);checks.set(row.key,row.checked);}
      renderGroups();syncListControls();applyMeshVisibilityAction();
      setModelState(nextModelState(view.modelState,"default"),result.approvedNeutral?approvedNeutralSummary(result):sharedPartsSummary(result));
    }else{
      setAllGroups();
      setModelState(nextModelState(view.modelState,"all"),outcome.notice);
    }
  }
  setModelState(view.modelState,view.modelStateNotice);

  // Filter toolbar: filtering and tag search never change visibility on
  // their own; Show/Hide filtered are the explicit actions.
  const filters=node("div",undefined,"mesh-group-toolbar mesh-group-filters");
  const listField=node("label",undefined,"mesh-group-field");
  const listSelect=document.createElement("select");listSelect.id="mesh-group-list-filter";
  for(const [value,label] of [["all","All lists"],["1","List 1"],["2","List 2"]]){
    const option=document.createElement("option");option.value=value;option.textContent=label;listSelect.append(option);
  }
  listSelect.value=view.list;listSelect.setAttribute("aria-label","Filter mesh groups by list");
  listSelect.addEventListener("change",()=>{view.list=listSelect.value;groupPage=0;renderGroups();});
  listField.append(node("span","List"),listSelect);
  const search=document.createElement("input");search.id="mesh-group-search";search.type="search";search.value=view.query;
  search.placeholder="Filter by tag";search.setAttribute("aria-label","Filter mesh groups by tag; does not change visibility");
  search.addEventListener("input",()=>{view.query=search.value;groupPage=0;renderGroups();});
  const showFiltered=document.createElement("button");showFiltered.id="mesh-group-show-filtered";showFiltered.type="button";showFiltered.textContent="Show filtered";
  showFiltered.title="Make every group matching the list filter and tag search visible.";
  showFiltered.addEventListener("click",()=>setFilteredVisibility(true));
  const hideFiltered=document.createElement("button");hideFiltered.id="mesh-group-hide-filtered";hideFiltered.type="button";hideFiltered.textContent="Hide filtered";
  hideFiltered.title="Hide every group matching the list filter and tag search.";
  hideFiltered.addEventListener("click",()=>setFilteredVisibility(false));
  filters.append(listField,search,showFiltered,hideFiltered);
  function setFilteredVisibility(visible){
    for(const row of filteredRows()){
      row.checked=visible;checks.set(row.key,visible);
      if(visible)for(const source of row.indices)submeshHidden.delete(source);
    }
    renderGroups();syncListControls();applyMeshVisibilityAction();
    markModelStateCustom();
  }

  // Per-list tri-state parents and collapsible lists.
  const listsBar=node("div",undefined,"mesh-group-toolbar mesh-group-lists");
  function syncListControls(){
    for(const control of listControls){
      control.refresh();
      control.count.textContent=control.rows.filter(row=>row.checked).length+"/"+control.rows.length;
    }
  }
  function renderListControls(){
    listsBar.replaceChildren();listControls=[];
    const sections=[];
    for(const listNumber of [1,2])
      sections.push([listNumber,"List "+listNumber,meshGroupState.filter(row=>!row.synthetic&&row.lists.has(listNumber))]);
    const synthetic=meshGroupState.filter(row=>row.synthetic);
    if(synthetic.length)sections.push([0,"Ungrouped",synthetic]);
    for(const [listNumber,label,rows] of sections){
      if(!rows.length)continue;
      const holder=node("span",undefined,"mesh-list-control");
      const box=document.createElement("input");box.type="checkbox";box.id="mesh-group-list"+(listNumber||"ungrouped");
      box.setAttribute("aria-label",label+" visibility");
      const refresh=()=>{
        const state=triState(rows,row=>row.checked);
        box.checked=state==="on";box.indeterminate=state==="mixed";
      };
      box.addEventListener("change",()=>{
        for(const row of rows){
          row.checked=box.checked;checks.set(row.key,row.checked);
          if(box.checked)for(const source of row.indices)submeshHidden.delete(source);
        }
        renderGroups();syncListControls();applyMeshVisibilityAction();
        markModelStateCustom();
      });
      const toggle=document.createElement("button");toggle.id="mesh-group-list"+(listNumber||"ungrouped")+"-collapse";toggle.type="button";toggle.textContent=label;
      toggle.title="Collapse or expand "+label+".";
      toggle.setAttribute("aria-expanded",String(!view.collapsed.has(listNumber)));
      toggle.addEventListener("click",()=>{
        if(view.collapsed.has(listNumber))view.collapsed.delete(listNumber);else view.collapsed.add(listNumber);
        toggle.setAttribute("aria-expanded",String(!view.collapsed.has(listNumber)));
        groupPage=0;renderGroups();
      });
      const count=node("span",undefined,"mesh-list-count");
      holder.append(box,toggle,count);listsBar.append(holder);
      listControls.push({box,count,rows,refresh});
    }
    syncListControls();
  }

  const content=node("div");content.id="mesh-group-content";
  function renderGroups(){
    content.replaceChildren();visibleRows=[];
    const rows=filteredRows(),offset=groupPage*MESH_GROUP_PAGE_SIZE;
    for(const group of rows.slice(offset,offset+MESH_GROUP_PAGE_SIZE)){
      const host=node("div",undefined,"mesh-group");
      const row=node("label",undefined,"check-row mesh-group-row");
      const box=document.createElement("input");box.type="checkbox";box.checked=group.checked;
      box.addEventListener("change",()=>{
        group.checked=box.checked;checks.set(group.key,group.checked);
        if(group.checked)for(const source of group.indices)submeshHidden.delete(source);
        sync();syncListControls();applyMeshVisibilityAction();
        markModelStateCustom();
      });
      const kind=group.synthetic?"":meshGroupKindLabel(group);
      const label=node("span",(group.label??(group.tag||"Unnamed group"))+(kind?" · "+kind:""));
      label.append(node("span"," · "+fmt(group.indices.size)+" submesh"+(group.indices.size===1?"":"es"),"mesh-group-size"));
      row.append(box,label);
      host.append(row);
      const tree=document.createElement("details");tree.className="mesh-group-tree";
      tree.append(node("summary","Submesh controls"));
      const submeshList=node("div",undefined,"mesh-submesh-list");
      let sources=[],page=0,rows=[],loaded=false;
      const sync=()=>{
        const active=meshGroupIsolates.get(item)??null;
        const shown=visibleGroupSources(meshGroupState);
        for(const {source,box,button} of visibleRows){
          box.checked=sourceIsVisible(source,meshGroupState,submeshHidden,shown);
          button.setAttribute("aria-pressed",String(source===active));
        }
      };
      function renderRows(){
        const old=new Set(rows);visibleRows=visibleRows.filter(r=>!old.has(r));rows=[];
        submeshList.replaceChildren();
        for(const source of sources.slice(page*MESH_SUBMESH_PAGE_SIZE,(page+1)*MESH_SUBMESH_PAGE_SIZE)){
          const subRow=node("div",undefined,"check-row mesh-submesh-row");
          const toggle=node("label",undefined,"mesh-submesh-toggle");
          const subBox=document.createElement("input");subBox.type="checkbox";
          subBox.addEventListener("change",()=>{
            setSourceVisible(group,source,subBox.checked,meshGroupState,submeshHidden);
            checks.set(group.key,group.checked);
            sync();syncListControls();applyMeshVisibilityAction();markModelStateCustom();
          });
          const material=materialOf.get(source);
          toggle.append(subBox,node("span","Submesh "+source+(material===undefined?"":" · Material "+material)));
          const isolate=document.createElement("button");isolate.type="button";isolate.className="isolate-button";
          isolate.textContent="Isolate";isolate.setAttribute("aria-label","Isolate submesh "+source);
          isolate.addEventListener("click",()=>{
            // Isolation is a temporary override: the mask underneath is left
            // untouched, so exiting restores the exact preceding selection.
            if(meshGroupIsolates.get(item)===source)meshGroupIsolates.delete(item);
            else if(item)meshGroupIsolates.set(item,source);
            sync();applyMeshVisibilityAction();
          });
          const ref={source,box:subBox,button:isolate};rows.push(ref);visibleRows.push(ref);
          subRow.append(toggle,isolate);submeshList.append(subRow);
        }
        const nav=pager(submeshList,page,sources.length,MESH_SUBMESH_PAGE_SIZE,"Submesh",p=>{page=p;return renderRows();});
        sync();
        return nav;
      }
      tree.addEventListener("toggle",()=>{if(tree.open&&!loaded){
        loaded=true;
        // A tag merged across lists shows only the submeshes of the list the
        // inspector is filtered to; "All lists" keeps the whole row.
        const scoped=view.list==="all"?group.indices:rowIndicesForList(group,Number(view.list));
        sources=[...scoped].sort((a,b)=>a-b);renderRows();
      }});
      tree.append(submeshList);host.append(tree);content.append(host);
    }
    return pager(content,groupPage,rows.length,MESH_GROUP_PAGE_SIZE,"Mesh group",p=>{groupPage=p;return renderGroups();});
  }

  function pager(parent,page,count,size,label,change){
    if(count<=size)return;
    const nav=node("div",undefined,"mesh-group-toolbar");
    nav.setAttribute("role","group");nav.setAttribute("aria-label",label+" pages");nav.tabIndex=-1;
    nav.append(node("span","Page "+fmt(page+1)+" of "+fmt(Math.ceil(count/size))));
    for(const [label,delta] of [["Previous",-1],["Next",1]]){
      const button=document.createElement("button");button.type="button";button.textContent=label;
      button.disabled=page+delta<0||(page+delta)*size>=count;
      button.addEventListener("click",()=>change(page+delta)?.focus?.({preventScroll:true}));nav.append(button);
    }
    parent.append(nav);return nav;
  }

  // Visibility sets: IndexedDB records per model, kept apart from the decoded
  // metadata. A set stores composite identities, never bare tags, and is only
  // applied to a model with the same geometry fingerprint.
  const setsPanel=node("div",undefined,"mesh-group-sets");
  const setsHead=node("div",undefined,"mesh-group-sets-head");
  const nameInput=document.createElement("input");nameInput.id="mesh-group-set-name";nameInput.type="text";nameInput.maxLength=64;
  nameInput.placeholder="Set name";nameInput.setAttribute("aria-label","Visibility set name");
  const saveButton=document.createElement("button");saveButton.id="mesh-group-set-save";saveButton.type="button";saveButton.textContent="Save set";
  saveButton.addEventListener("click",()=>void saveSet());
  const rememberLabel=node("label",undefined,"check-row");
  const rememberBox=document.createElement("input");rememberBox.id="mesh-group-remember";rememberBox.type="checkbox";rememberBox.checked=meshGroupRemember.enabled;
  rememberBox.addEventListener("change",()=>{
    meshGroupRemember.enabled=rememberBox.checked;
    meshGroupStore.writeMeshGroupPref("rememberLast",rememberBox.checked).catch(()=>{});
    if(!rememberBox.checked)meshGroupStore.writeMeshGroupPref(meshGroupStore.lastSelectionKey(meshModelKey(item)),undefined).catch(()=>{});
  });
  rememberLabel.append(rememberBox,node("span","Remember last selection"));
  setsHead.append(nameInput,saveButton,rememberLabel);
  const setRows=node("div");setRows.id="mesh-group-set-rows";
  const statusLine=node("p",undefined,"field-note");statusLine.id="mesh-group-set-status";statusLine.setAttribute("role","status");
  setsPanel.append(node("h4","Visibility sets"),setsHead,setRows,statusLine);

  function renderSets(){
    setRows.replaceChildren();
    if(!view.sets.length){setRows.append(node("p","No saved sets for this model.","field-note"));return;}
    const fingerprint=geometryFingerprint(item?.data);
    for(const set of view.sets){
      const row=node("div",undefined,"mesh-group-set");
      const compatible=set.geometryFingerprint===fingerprint;
      row.append(node("span",set.name,"mesh-group-set-name"),
        node("span",compatible?fmt(set.visibleGroups.length)+" groups":"different model version",
          compatible?"mesh-group-set-meta":"mesh-group-set-meta warn"));
      const restore=document.createElement("button");restore.type="button";restore.textContent="Restore";
      restore.addEventListener("click",()=>void restoreSet(set));
      const remove=document.createElement("button");remove.type="button";remove.textContent="Delete";
      remove.addEventListener("click",()=>void deleteSet(set));
      row.append(restore,remove);setRows.append(row);
    }
  }
  function applyMask(visible,{remember=true,hiddenSources=[]}={}){
    for(const row of meshGroupState){row.checked=row.synthetic?true:visible.has(row.key);checks.set(row.key,row.checked);}
    submeshHidden.clear();for(const source of hiddenSources)submeshHidden.add(source);meshGroupIsolates.delete(item);
    renderGroups();syncListControls();applyMeshVisibilityAction();markModelStateCustom({remember});
  }
  async function saveSet(){
    const name=nameInput.value.trim();
    if(!name){reportStatus("Name the set before saving.");return;}
    try{
      const record=makeSavedSet({modelKey:meshModelKey(item),geometryFingerprint:geometryFingerprint(item?.data),name,
        visibleGroups:visibleGroupIdentities(meshGroupState,row=>row.checked),hiddenSources:submeshHidden});
      await meshGroupStore.saveMeshGroupSet(record);
      view.sets=await meshGroupStore.listMeshGroupSets(record.modelKey);
      nameInput.value="";renderSets();reportStatus('Saved "'+name+'".');
    }catch(error){reportStatus(error.message);}
  }
  async function restoreSet(set){
    const result=resolveSavedSet(set,meshGroupState,geometryFingerprint(item?.data));
    if(!result.ok){
      reportStatus(result.reason==="fingerprint"?
        "This set was saved for a different model version (geometry fingerprint mismatch) and was not applied.":
        "This set references mesh groups that are not in this model and was not applied.");
      return;
    }
    applyMask(result.visible,{hiddenSources:result.hiddenSources});reportStatus('Restored "'+set.name+'".');
  }
  async function deleteSet(set){
    try{
      await meshGroupStore.deleteMeshGroupSet(set.modelKey,set.name);
      view.sets=view.sets.filter(entry=>entry.id!==set.id);
      renderSets();reportStatus('Deleted "'+set.name+'".');
    }catch(error){reportStatus(error.message);}
  }
  function rememberMeshSelection(owner){
    if(!meshGroupRemember.enabled||!meshGroupStore.meshGroupStorageAvailable())return;
    const record=makeSavedSet({modelKey:meshModelKey(owner),geometryFingerprint:geometryFingerprint(owner?.data),
      name:"Last selection",visibleGroups:visibleGroupIdentities(meshGroupState,row=>row.checked),hiddenSources:submeshHidden});
    meshGroupStore.writeMeshGroupPref(meshGroupStore.lastSelectionKey(record.modelKey),record).catch(()=>{});
  }
  async function refreshSets(){
    if(!meshGroupStore.meshGroupStorageAvailable()){
      view.sets=[];renderSets();reportStatus("Browser storage is unavailable; visibility sets cannot be saved.");
      return;
    }
    const generation=++view.generation;
    try{
      const modelKey=meshModelKey(item);
      const [sets,last,remember]=await Promise.all([
        meshGroupStore.listMeshGroupSets(modelKey),
        meshGroupStore.readMeshGroupPref(meshGroupStore.lastSelectionKey(modelKey)),
        meshGroupStore.readMeshGroupPref("rememberLast")
      ]);
      if(generation!==view.generation)return;
      view.sets=sets;meshGroupRemember.enabled=remember===true;rememberBox.checked=meshGroupRemember.enabled;
      renderSets();
      if(remember===true&&last&&!view.lastApplied){
        view.lastApplied=true;
        const restored=resolveSavedSet(last,meshGroupState,geometryFingerprint(item?.data));
        if(restored.ok){applyMask(restored.visible,{remember:false,hiddenSources:restored.hiddenSources});reportStatus("Restored your last selection for this model.");}
        else reportStatus("A remembered selection was made for a different version of this model and was not applied.");
      }
    }catch(error){if(generation===view.generation)reportStatus(error.message);}
  }

  // Round-2 approved grouping: one Show control with the segmented model
  // state, a More presets fold for the heuristic buttons, the group list and
  // saved sets. Same nodes, ids and handlers as before.
  stateBar.classList.add("px-segment");
  const show=node("section",undefined,"px-group px-show");
  show.append(node("h3","Show","px-group-title"),stateLabel,stateBar,counter,stateBrief);
  const morePresets=node("details",undefined,"px-disc");
  const moreSummary=node("summary");
  moreSummary.append(node("span","More presets"),node("span","Viewer heuristics","px-tag"));
  morePresets.append(moreSummary,presetsLabel,toolbar,advancedLabel,advancedBar);
  show.append(morePresets);
  const groups=node("section",undefined,"px-group px-groups");
  groups.append(node("h3","Mesh groups","px-group-title"),filters,listsBar,content);
  const setsFold=node("details",undefined,"px-disc");
  const setsSummary=node("summary");
  setsSummary.append(node("span","Saved visibility sets"));
  setsFold.append(setsSummary,setsPanel);
  list.append(show,stateStatus,coherentPreview,groups,setsFold);
  renderListControls();renderGroups();applyMeshGroups();
  const initialFolderGeneration=folderGeneration;
  // An inactive model's inspector was detached when the folder changed.
  // Discard only folder-derived visibility on return; manual edits remain owned
  // by the model. Resolve again once the new folder is ready.
  if(!view.approvedDefault&&view.folderGeneration!==folderGeneration&&["default","reference"].includes(view.modelState)){
    view.pendingFolderAction=view.modelState;
    view.stateRequest++;setAllGroups();
    setModelState("all","Folder changed. The selection can be resolved after indexing.");
  }
  void refreshSets().finally(async()=>{
    if((view.pendingFolderAction||view.folderDefaultPending)&&folder.finished){
      if(autoLinkEnabled)await autoLinkRun?.catch(()=>{});
      view.resumeFolder();
    }
    if(view.initialChecked)return;
    view.initialChecked=true;
    // Linking owns the initial database scan. Do not start another scan while
    // a session restore is waiting for its textures and saved surface.
    if(autoLinkEnabled)await autoLinkRun?.catch(()=>{});
    const approved=approvedNeutralVisibility(item);
    if(initialFolderGeneration===folderGeneration&&!view.stateRequest&&!view.lastApplied&&(approved||folder.connected)&&!item?.demo&&
      (approved||!autoLinkEnabled||autoLinkIndex)&&stateStatus.isConnected&&
      (previewModelItem??selected())===item)void chooseModelState("default");
  });
}
$("ktsr-entry").addEventListener("change",()=>{stopKtsrAudio();ktsrCache=null;
  const entry=selected()?.kind==="ktsr"?selected().data.entries[ktsrEntryIndex()]:null;
  if(entry){ktsrPage=Math.floor(entry.index/KTSR_LIST_LIMIT);renderKtsrRows(selected().data);}
  const id=entry?.identification;
  ktsrStatus(id?"Entry "+ktsrEntryIndex()+": "+fmt(id.channels)+" channel"+(id.channels===1?"":"s")+" · "+fmt(id.sampleRate)+" Hz · blocksizes "+id.smallBlock+"/"+id.largeBlock+".":
    entry?"Entry "+ktsrEntryIndex()+" has no identification header.":"",id?"":"warn");});
$("ktsr-play").addEventListener("click",()=>void playKtsrEntry());
$("ktsr-save").addEventListener("click",()=>saveKtsrEntry());
$("wire").addEventListener("change",()=>{if(viewport){viewport.wire=$("wire").checked;viewport.request();}refreshCompareAppearance();});
$("collision-overlay").addEventListener("change",()=>{viewport?.setCollisionVisible($("collision-overlay").checked);});
$("coll-overlay").addEventListener("change",()=>{viewport?.setClothVisible($("coll-overlay").checked);});
$("nuno-overlay").addEventListener("change",()=>{viewport?.setNunoVisible($("nuno-overlay").checked);});
$("topology-overlay").addEventListener("change",()=>{viewport?.setTopologyVisible($("topology-overlay").checked);});
function refreshClothPreview(){
  const item=previewModelItem;
  if(item?.kind!=="model"||!item.data.clothSubmeshes?.length)return;
  try{updateModelMeshes(item,ensureViewport(),true);}
  catch(e){viewError(e.message);}
}
$("cloth-mesh-overlay").addEventListener("change",()=>{
  if($("cloth-mesh-overlay").checked)$("cloth-reconstruct-overlay").checked=false;
  refreshClothPreview();
});
$("cloth-reconstruct-overlay").addEventListener("change",()=>{
  if($("cloth-reconstruct-overlay").checked)$("cloth-mesh-overlay").checked=false;
  refreshClothPreview();
});
// ---- T2a cloth dynamics controls ----
$("dynamics-overlay").addEventListener("change",()=>{
  const on=$("dynamics-overlay").checked;
  $("dynamics-panel").hidden=!on;
  viewport?.setClothDynamicsVisible(on);
  if(!on)stopClothDynamics();
  syncClothControls();
});
$("dynamics-play").addEventListener("click",toggleClothPlay);
$("dynamics-reset").addEventListener("click",resetClothDynamics);
$("dynamics-grid").addEventListener("change",()=>{
  if(!clothDynamics)return;
  stopClothDynamics();
  clothDynamics.index=Number($("dynamics-grid").value);
  buildClothSim();
  updateClothOverlays();
});
$("dynamics-all-grids").addEventListener("change",()=>setAllClothGrids($("dynamics-all-grids").checked));
$("dynamics-anchoring").addEventListener("change",()=>{
  updateClothAnchoring();syncClothAnchoringNote();updateClothOverlays();syncClothControls();
});
$("dynamics-pins").addEventListener("change",()=>{
  clothDynamics?.sim?.setPinRows($("dynamics-pins").checked);
  updateClothOverlays();syncClothControls();
});
// C3 optional constraints: independent toggles, all disabled by default.
for(const [id,setter] of [["dynamics-shear","setShearEnabled"],["dynamics-bend","setBendEnabled"],["dynamics-tethers","setTethersEnabled"]]){
  $(id).addEventListener("change",()=>{
    clothDynamics?.sim?.[setter]($(id).checked);
    updateClothOverlays();syncClothControls();
  });
}
// C4 optional collision: its own toggle, disabled by default.
$("dynamics-collision").addEventListener("change",()=>{
  const sim=clothDynamics?.sim;
  try{sim?.setCollisionEnabled($("dynamics-collision").checked);}
  catch(error){$("dynamics-collision").checked=false;sim?.setCollisionEnabled(false);notice(error.message);}
  updateClothOverlays();syncClothControls();
});
for(const [id,key,read] of [
  ["dynamics-gravity","gravity",Number],
  ["dynamics-compliance","compliance",value=>complianceFromSlider(Number(value))],
  ["dynamics-damping","dampingHalfLife",Number],
  ["dynamics-substeps","substeps",value=>Math.round(Number(value))],
  ["dynamics-iterations","iterations",value=>Math.round(Number(value))]
]){
  $(id).addEventListener("input",()=>{
    const sim=clothDynamics?.sim;
    try{sim?.setParameters({[key]:read($(id).value)});}catch(error){
      if(sim&&key in sim.params)$(id).value=String(sim.params[key]);
      notice(error.message);
    }
    syncClothParameterLabels();syncClothControls();
  });
}
// ---- end T2a cloth dynamics controls ----
$("surface").addEventListener("change",()=>{
  autoSurfaces=[];
  const item=textureItem($("surface").value);
  const index=item?.data.textures.findIndex(t=>t.supported)??-1;
  if(!item||index<0){
    clearSurfaceSelection(item?.id??"");surfaceEntryOptions();applySurface();return;
  }
  setSurface(item.id,index);
});
$("surface-entry").addEventListener("change",()=>{
  autoSurfaces=[];
  if(!setSurface(surface,Number($("surface-entry").value)))$("surface-entry").value=String(surfaceIndex);
});
$("auto-assign").addEventListener("click",()=>{autoAssignTextures();saveTextureChoice();});
// 4D-3: thumbnails on by default; the preference stores only "on"/"off".
$("texture-thumbnails-toggle").checked=thumbnailsEnabled;
$("texture-thumbnails-toggle").addEventListener("change",()=>{
  thumbnailsEnabled=$("texture-thumbnails-toggle").checked;
  try{localStorage.setItem(THUMBNAIL_PREFERENCE_KEY,thumbnailsEnabled?"on":"off");}catch{}
  cancelThumbnails();
  // Re-enable must repopulate thumbnailDescriptors, which cancelThumbnails
  // cleared; assignmentRecord rebuilds them for the currently open model.
  if(thumbnailsEnabled&&textureAssignment)assignmentRecord(textureAssignment.state,{
    required:textureAssignment.required,linked:textureAssignment.linked,
    missing:textureAssignment.missing,note:textureAssignment.note});
  else renderTextureAssignment();
});
// ---- Sampler policy controls ----
$("sampler-restore-all").addEventListener("click",()=>restoreSamplerDefaults());
// ---- end Sampler policy controls ----
$("auto-link").addEventListener("change",()=>{
  autoLinkEnabled=$("auto-link").checked;
  studioLinks?.availability();
  autoLinkToken++;
  if(!autoLinkEnabled){
    clearLinkedTextures();refreshStagePanel();
    autolinkStatus("Automatic texture linking is off.");
  }else{
    const item=selected();
    if(item?.kind==="model")void autoLinkModel(item);
  }
});
$("joints-list").addEventListener("keydown",moveJointFocus);
$("joints-search").addEventListener("input",()=>{$("joints-list").scrollTop=0;filterJoints();});
$("joints-search").addEventListener("keydown",jointSearchKey);
// Research table regions size themselves to the visible inspector pane, which
// is much shorter than the window in the tablet and split layouts.
const inspectorPane=document.querySelector("#preview-inspector>.inspector-content");
new ResizeObserver(()=>inspectorPane.style.setProperty("--pane-height",inspectorPane.clientHeight+"px")).observe(inspectorPane);
$("grid-button").addEventListener("click",()=>{if(viewport){viewport.grid=!viewport.grid;$("grid-button").setAttribute("aria-pressed",String(viewport.grid));viewport.request();}refreshCompareAppearance();});
$("cull-button").addEventListener("click",()=>{if(viewport){viewport.cull=!viewport.cull;$("cull-button").setAttribute("aria-pressed",String(viewport.cull));viewport.request();}refreshCompareAppearance();});
$("fit").addEventListener("click",()=>viewport?.reset());
$("light-direction-number").addEventListener("input",()=>applyPreviewLighting({yawDeg:Number($("light-direction-number").value)}));
$("light-intensity").addEventListener("input", applyPreviewLighting);
$("light-reset").addEventListener("click", resetPreviewLighting);
$("light-dial").addEventListener("pointerdown",event=>{event.currentTarget.setPointerCapture(event.pointerId);setLightDialFromPointer(event);});
$("light-dial").addEventListener("pointermove",event=>{if(event.buttons)setLightDialFromPointer(event);});
$("light-dial").addEventListener("keydown",event=>{const step=event.shiftKey?15:5;let yaw=Number($("light-direction-number").value);if(event.key==="ArrowLeft"||event.key==="ArrowDown")yaw-=step;else if(event.key==="ArrowRight"||event.key==="ArrowUp")yaw+=step;else if(event.key==="Home")yaw=DEFAULT_PREVIEW_LIGHT.yawDeg;else if(event.key==="End")yaw=0;else return;event.preventDefault();yaw=Math.max(-180,Math.min(180,yaw));$("light-direction-number").value=String(yaw);applyPreviewLighting({yawDeg:yaw});});
document.querySelectorAll("[data-light-intensity]").forEach(button=>button.addEventListener("click",()=>applyPreviewLighting({intensity:Number(button.dataset.lightIntensity)})));
document.querySelectorAll("#lighting-popover [data-lighting-preset],#lighting-popover [data-light-preset],#lighting-popover [data-preview-light-preset],#lighting-popover [data-studio-lighting],#lighting-popover [data-preset]").forEach(button=>button.addEventListener("click",()=>applyPreviewLighting({preset:button.dataset.lightingPreset || button.dataset.lightPreset || button.dataset.previewLightPreset || button.dataset.studioLighting || button.dataset.preset})));
["light-fill","light-rim","light-ambient"].forEach(id=>{const el=$(id); if(el) el.addEventListener("input",()=>applyPreviewLighting({}));});
$("gloss-intensity").addEventListener("input",()=>applyPreviewGloss(Number($("gloss-intensity").value)/100));
$("matte-preview").addEventListener("click",()=>applyPreviewGloss(normalizePreviewGloss(viewport?.getPreviewGloss?.() ?? persistedPreviewGloss)>0?0:lastNonZeroGloss));
const pointEnabledInput=$("point-light-enabled");
if(pointEnabledInput)pointEnabledInput.addEventListener("change",event=>applyPreviewPointLight({enabled:event.currentTarget.checked}));
const pointIntensityInput=$("point-light-intensity");
if(pointIntensityInput)pointIntensityInput.addEventListener("input",()=>applyPreviewPointLight({intensity:Number(pointIntensityInput.value)/100}));
const pointColorInput=$("point-light-color");
if(pointColorInput)pointColorInput.addEventListener("input",()=>{const color=readPointLightColorInput(); if(color) applyPreviewPointLight({color});});
const pointRangeInput=$("point-light-range");
if(pointRangeInput)pointRangeInput.addEventListener("input",()=>applyPreviewPointLight({range:Number(pointRangeInput.value)}));
for(const pointAxis of ["x","y","z"]){
  const axisInput=$("point-light-"+pointAxis);
  if(axisInput)axisInput.addEventListener("input",()=>applyPreviewPointLight({position:readPointLightPositionInputs()}));
}
syncPreviewLightingUI();
$("texture-entry").addEventListener("change",()=>{textureIndex=Number($("texture-entry").value);textureSlice=0;viewError("");try{drawTexture(selected(),textureIndex,textureSliceOptions(selected()?.data.textures[textureIndex]).value);}catch(e){viewError(e.message);$("png-export").disabled=true;}});
$("texture-slice").addEventListener("change",()=>{textureSlice=Number($("texture-slice").value);viewError("");try{drawTexture(selected(),textureIndex,textureSlice);}catch(e){viewError(e.message);$("png-export").disabled=true;}});
$("texture-zoom").addEventListener("change",()=>{try{drawTexture(selected(),textureIndex,textureSlice);}catch(e){viewError(e.message);}});
$("png-export").addEventListener("click",()=>{
  const item=selected();if(item?.kind!=="texture")return;
  const name=texturePngName(item.name,textureIndex,textureSlice,item.data.textures[textureIndex]?.slices);
  $("texture-canvas").toBlob(b=>{if(b)saveBlob(b,name);},"image/png");
});
$("toon-toggle").addEventListener("change",()=>{
  if(!viewport){$("toon-toggle").checked=false;return;}
  viewport.toon=$("toon-toggle").checked;
  if(viewport.toon&&!viewport.rampTexture)
    notice("The toon ramp is experimental and needs a ramp texture: preview a G1T texture and choose Use as toon ramp. The row mapping is unverified.");
  else notice("");
  viewport.request();
});
$("ramp-use").addEventListener("click",()=>{
  const item=selected();if(item?.kind!=="texture")return;
  try{
    ensureViewport().setRampTexture(getTexture(item,textureIndex,textureSlice));
    rampItemId=item.id;rampTextureIndex=textureIndex;rampSlice=textureSlice;refreshToonStatus();
    notice("Texture "+textureIndex+" of "+item.name+" is now the experimental toon ramp. The row mapping is unverified.");
  }catch(e){notice(e.message);}
});
$("obj-export").addEventListener("click",exportOBJ);
$("gltf-export").addEventListener("click",exportGLTFModel);
$("dae-export").addEventListener("click",exportDAEModel);
$("fbx-export").addEventListener("click",exportFBXModel);
const dialog=$("help-dialog");$("help").addEventListener("click",()=>dialog.showModal());
for(const id of ["close-help","done-help"])$(id).addEventListener("click",()=>dialog.close());
// Motion playback: G2A/G1A motions attach to the current model's skeleton.
let motions=[],motionSelection=-1,motionBlendSelection=-1,motionBlendWeight=0,motionPlaying=false,motionApplied=false,motionMatched=false,motionFrame=0,motionLast=0,motionRequest=0;
// Camera motion (G1A opcode 102) drives the viewport camera while enabled; the
// orbit state is restored whenever the override is cleared.
let cameraMotionEnabled=true,cameraPreviewViewport=null;
let motionLoading=false,motionLoadGeneration=0;
const motionBindPoses=new WeakMap();
function cachedBindPose(skeleton){
  if(!motionBindPoses.has(skeleton))motionBindPoses.set(skeleton,bindPoseMap(skeleton));
  return motionBindPoses.get(skeleton);
}
// Motion discovery retains only bone-ID arrays and scores, never file bytes.
let motionDiscoveryLoading=false,motionDiscoveryGeneration=0,motionDiscoveryResults=[];
const MOTION_DISCOVERY_LIMIT=500;
const currentMotion=()=>motions[motionSelection]??null;
const currentCameraTrack=()=>currentMotion()?.motion.cameraTracks?.[0]??null;
function motionStatus(message){const el=$("motion-status");if(el.textContent!==(message||""))el.textContent=message||"";}
// Apply the selected camera track at the current frame, or clear the override
// when no camera track is selected, the toggle is off or the sample is invalid.
function clearCameraPreview(){
  if(viewport?.cameraOverride)viewport.setCameraOverride(null);
  if(cameraPreviewViewport?.cameraOverride)cameraPreviewViewport.setCameraOverride(null);
  $("camera-preview").hidden=true;
}
function applyCameraFrame(){
  const motion=currentMotion()?.motion,track=currentCameraTrack();
  if(!track||!cameraMotionEnabled){clearCameraPreview();return false;}
  try{
    const state=sampleCameraTrack(track,motion.length,motionFrame);
    if(!state){clearCameraPreview();return false;}
    if(selected()?.kind==="model"){
      $("camera-preview").hidden=true;
      if(cameraPreviewViewport?.cameraOverride)cameraPreviewViewport.setCameraOverride(null);
      (viewport??ensureViewport()).setCameraOverride(state);
    }else{
      if(viewport?.cameraOverride)viewport.setCameraOverride(null);
      $("camera-preview").hidden=false;
      cameraPreviewViewport??=new ModelViewport($("camera-preview-canvas"));
      cameraPreviewViewport.setCameraOverride(state);
    }
    return true;
  }catch(error){
    clearCameraPreview();
    motionStatus("Could not sample the camera motion: "+error.message);
    return false;
  }
}
function stopMotion(){
  motionPlaying=false;
  if(motionRequest)cancelAnimationFrame(motionRequest);
  motionRequest=0;motionLast=0;
  clearCameraPreview();
  syncMotionControls();
}
function resetMotion(){
  stopMotion();motionFrame=0;
  if(motionApplied)viewport?.setPose(new Map());
  motionApplied=false;motionMatched=false;
  updateClothAnchoring();
  syncMotionControls();
}
function syncMotionControls(){
  const item=selected();
  const applicable=!item || animatableKind(item.kind);
  const timeline=$("timeline");
  if(timeline){
    timeline.dataset.motionApplicable=String(applicable);
    timeline.dataset.motionAvailable=String(motions.length>0);
  }
  $("motion-load-shortcut").disabled=motionLoading||studioMode;
  $("motion-load-shortcut").hidden=!applicable||studioMode;
  const motion=currentMotion(),camera=!!motion?.motion.cameraTracks?.length;
  const canPlay=!!motion&&((item?.kind==="model"&&!!viewport?.skeleton&&motionMatched)||(camera&&cameraMotionEnabled));
  $("motion-camera").checked=cameraMotionEnabled;
  $("motion-camera").disabled=!camera;
  $("motion-play").disabled=!canPlay||motion.motion.length<=0;
  $("motion-play").textContent=motionPlaying?"Pause":"Play";
  $("motion-play").setAttribute("aria-pressed",String(motionPlaying));
  const length=motion?Math.ceil(motion.motion.length):0;
  $("motion-time").max=String(length);
  $("motion-time").value=String(motionFrame>=motion?.motion.length?length:Math.min(Math.floor(motionFrame),length));
  $("motion-time").disabled=!canPlay;
  // Readout derived from the existing frame state; no new behavior.
  const readout=$("motion-frame-readout");
  if(readout)readout.textContent=Math.floor(motionFrame)+" / "+length+
    (motion&&motion.motion.fps?" · "+(motionFrame/motion.motion.fps).toFixed(2)+" s":"");
  $("motion-load").disabled=motionLoading||studioMode;
  $("motion-clear").disabled=!motions.length&&!motionLoading;
  const canBlend=!!motion&&motionBlendSelection>=0&&motionBlendSelection!==motionSelection&&!!motions[motionBlendSelection];
  $("motion-blend-select").disabled=!motion||motions.length<2;
  $("motion-blend").disabled=!canBlend;
  $("motion-blend").value=String(Math.round(motionBlendWeight*100));
  $("motion-blend-label").textContent="Blend "+(canBlend?Math.round(motionBlendWeight*100)+"%":"0%");
}
const shortNumber=value=>{const rounded=Number(value.toPrecision(6));return String(rounded===-0?0:rounded);};
// Unknown G1A blocks are listed read-only for the selected clip. They are
// opaque: no component is labelled or applied as scale, rotation or translation.
function renderUnknownMotionTracks(){
  const host=$("motion-unknown-list"),panel=$("motion-unknown");
  if(!host||!panel)return;
  const blocks=currentMotion()?.motion.unknownBlocks??[];
  host.replaceChildren();panel.hidden=!blocks.length;
  if(!blocks.length)return;
  // Limit live DOM size even when a file contains thousands of blocks.
  let shownBlocks=0;
  const more=node("button","Show more blocks");
  more.type="button";
  function appendPage(){
    more.remove();
    const end=Math.min(shownBlocks+32,blocks.length);
    for(;shownBlocks<end;shownBlocks++) appendBlock(blocks[shownBlocks]);
    if(shownBlocks<blocks.length)host.append(more);
  }
  function appendBlock(block){
    const details=node("details",undefined,"motion-unknown-track");
    const hex="0x"+block.opcode.toString(16).padStart(2,"0");
    const count=block.descriptorCount===null?"components unknown"
      :block.components?block.descriptorCount+" component"+(block.descriptorCount===1?"":"s")
      :block.descriptorCount+" descriptor"+(block.descriptorCount===1?"":"s")+", layout not established";
    details.append(node("summary","Opcode "+hex+" ("+block.opcode+") - "+count+" - semantic unknown - playback unsupported"));
    // Construct curve details only when the user opens this block.
    details.addEventListener("toggle",()=>{
      if(!details.open||details.dataset.loaded)return;
      details.dataset.loaded="true";
    details.append(node("p","Bone "+block.boneId+" - "+block.byteLength+" bytes at offset "+block.offset+" - not applied to the skeleton","field-note"));
    if(!block.components){
      details.append(node("p",block.descriptorCount===null
        ?"Layout not established. Only the block location and size are available."
        :"Descriptor table inferred, but curve data was unavailable. Only block metadata is available.","field-note"));
      return;
    }
    const list=node("ol");
    block.components.forEach((component,index)=>{
      const item=node("li","Component "+index+" - "+component.keyCount+" key"+(component.keyCount===1?"":"s"));
      const shown=Math.min(component.keyCount,3);
      if(shown){
        const keys=node("ul");
        for(let k=0;k<shown;k++)
          keys.append(node("li","t="+shortNumber(component.times[k])+" s - ["+component.keys[k].map(shortNumber).join(", ")+"] (stored c3, c2, c1, c0)"));
        if(component.keyCount>shown)keys.append(node("li","..."+(component.keyCount-shown)+" more key"+(component.keyCount-shown===1?"":"s")));
        item.append(keys);
      }
      list.append(item);
    });
    details.append(list);
    });
    host.append(details);
  }
  more.addEventListener("click",appendPage);
  appendPage();
}
// Camera motion tracks are listed read-only: channel count, duration and key
// count per block, with per-channel key counts. They steer the viewport camera
// only through the Camera motion toggle and are never applied to the skeleton.
function renderCameraMotionTracks(){
  const host=$("motion-camera-list"),panel=$("motion-camera-panel");
  if(!host||!panel)return;
  const motion=currentMotion()?.motion,tracks=motion?.cameraTracks??[];
  host.replaceChildren();panel.hidden=!tracks.length;
  for(const [index,track] of tracks.entries()){
    const details=node("details",undefined,"motion-unknown-track");
    details.append(node("summary","Camera "+(index+1)+" - "+track.channels+" channels - "+
      shortNumber(motion.duration)+" s - "+track.keyCount+" keys"));
    details.append(node("p","Bone "+track.boneId+" - sampled at "+motion.fps+
      " fps - viewport-only, never applied to the skeleton","field-note"));
    const list=node("ol");
    track.componentKeyCounts.forEach((count,channel)=>
      list.append(node("li",CAMERA_CHANNEL_NAMES[channel]+" - "+count+" key"+(count===1?"":"s"))));
    details.append(list);
    host.append(details);
  }
}
// The blend target list mirrors the loaded motions, excluding the primary one.
function refreshBlendSelect(reset=false){
  const blend=reconcileBlendSelection(motionSelection,motionBlendSelection,motionBlendWeight,motions.length,reset);
  motionBlendSelection=blend.selection;
  motionBlendWeight=blend.weight;
  const select=$("motion-blend-select");
  select.replaceChildren(option("","None"),...motions.map((m,i)=>({m,i})).filter(x=>x.i!==motionSelection).map(x=>option(x.i,x.m.name)));
  select.value=motionBlendSelection>=0?String(motionBlendSelection):"";
}
function applyMotionFrame(){
  const motion=currentMotion()?.motion,item=selected();
  // Camera tracks apply independently of the skeleton: they preview on load,
  // on scrubbing and during playback, and never touch the pose.
  const camera=applyCameraFrame();
  if(!motion||item?.kind!=="model"||!item.data.skeleton||!viewport?.skeleton){
    motionMatched=false;
    motionStatus(motion?(camera?"Camera motion sampled.":"Select a model with a supported skeleton."):"No motion selected.");return;
  }
  try{
    const pose=samplePose(motion,item.data.skeleton,motionFrame);
    const blendMotion=motionBlendSelection>=0&&motionBlendSelection!==motionSelection?motions[motionBlendSelection]?.motion:null;
    const blend=blendMotion&&motionBlendWeight>0?samplePose(blendMotion,item.data.skeleton,
      blendFrame(motionFrame,motion.fps,blendMotion.fps,blendMotion.length)):null;
    const final=blend?blendPoses(pose,blend,motionBlendWeight,cachedBindPose(item.data.skeleton)):pose;
    motionMatched=final.size>0;
    if(nativeIoriActive){nativeIoriActive=null;viewport.clearNativeMounts();$("iori-native-panel").hidden=true;}
    motionApplied=viewport.setPose(final);
    updateClothAnchoring();
    const percent=Math.round(motionBlendWeight*100);
    if(!motionMatched)motionStatus(camera?"Camera motion sampled.":"No motion joints match this skeleton.");
    else if(blend&&blend.size===0)motionStatus("The second clip matches no skeleton joints; blending at "+percent+"% fades the primary motion toward the bind pose.");
    else if(blend)motionStatus("Motion blended: "+percent+"% of the second clip.");
    else{
      // A shared global bone ID does not prove the motion belongs to this
      // skeleton. Report the heuristic match count and, when the position
      // tracks sit far outside the bind extent, say so instead of implying
      // the pose is this character's animation.
      const fit=motionBindFit(motion,item.data.skeleton,motionFrame);
      const match="Motion sampled on "+final.size+" of "+motion.bones.length+" bone tracks (heuristic bone-ID match).";
      motionStatus(fit?.likelyForeign
        ? match+" Its translations do not fit this skeleton (median "+fmt(fit.medianDeviation)+" vs a "+fmt(fit.extent)+"-unit bind extent): it likely belongs to another character."
        : match);
    }
    if(!motionMatched&&motionPlaying&&!camera)stopMotion();
  }catch(error){stopMotion();motionStatus("Could not sample this motion: "+error.message);}
}
function tickMotion(now){
  if(!motionPlaying)return;
  motionRequest=0;
  const motion=currentMotion()?.motion,item=selected();
  const camera=!!motion?.cameraTracks?.length&&cameraMotionEnabled;
  if(!motion||((item?.kind!=="model"||!viewport?.skeleton)&&!camera)){stopMotion();return;}
  if(!motionLast)motionLast=now;
  motionFrame+=(now-motionLast)/1000*motion.fps;
  motionLast=now;
  if(motionFrame>=motion.length){
    if($("motion-loop").checked)motionFrame%=Math.max(1,motion.length);
    else{motionFrame=motion.length;motionPlaying=false;}
  }
  applyMotionFrame();
  // A clip that reached its end restores the previous viewport camera.
  if(!motionPlaying){stopMotion();return;}
  syncMotionControls();
  motionRequest=requestAnimationFrame(tickMotion);
}
async function openMotions(files,origin=null){
  if(motionLoading)return;
  stopMotion();motionLoading=true;const generation=++motionLoadGeneration;syncMotionControls();
  const errors=[];
  let last=-1;
  for(const file of files){
    if(generation!==motionLoadGeneration)return;
    const ext=file.name.toLowerCase().split(".").pop();
    if(!["g1a","g2a"].includes(ext)){errors.push(file.name+": unsupported motion type.");continue;}
    if(file.size>MAX_FILE){errors.push(file.name+": exceeds the 256 MiB limit.");continue;}
    if(motions.length>=MAX_FILES){errors.push("Motion limit of 32 files reached.");break;}
    if(sessionUsage()+file.size>MAX_SESSION){errors.push(file.name+": exceeds the session memory budget.");continue;}
    try{
      const bytes=await file.arrayBuffer();
      if(generation!==motionLoadGeneration)return;
      const magic=String.fromCharCode(...new Uint8Array(bytes,0,Math.min(4,bytes.byteLength)));
      const motion=magic==="_A2G"?parseMotion(bytes):magic==="_A1G"?parseG1A(bytes):null;
      if(!motion)throw new Error("Unsupported motion container (expected G2A or G1A).");
      const cost=estimateMotionBytes(motion,file.size);
      if(sessionUsage()+cost>MAX_SESSION){errors.push(file.name+": decoded motion exceeds the session memory budget.");continue;}
      motions.push({name:file.name,size:file.size,cost,motion,
        source:origin?.source??"file",folderPath:origin?.path??null});
      last=motions.length-1;
    }catch(error){errors.push(file.name+": "+error.message);}
  }
  if(generation!==motionLoadGeneration)return;
  motionLoading=false;
  motionStatus(last>=0?(motions[last]?.motion.cameraTracks?.length?"Camera motion loaded.":"Motion loaded. Select a model with a supported skeleton."):motions.length?"Motion selected.":"No motion loaded.");
  if(last>=0){resetMotion();motionSelection=last;refreshBlendSelect(true);applyMotionFrame();}
  else refreshBlendSelect();
  const select=$("motion-select");
  select.replaceChildren(option("","None"),...motions.map((m,i)=>option(i,m.name+" · "+m.motion.fps+" fps · "+m.motion.length+" frames"+(m.motion.cameraTracks?.length?" · camera":""))));
  select.value=motionSelection>=0?String(motionSelection):"";
  renderUnknownMotionTracks();renderCameraMotionTracks();
  if(errors.length)notice(errors.slice(0,3).join(" ")+(errors.length>3?" More motions were skipped.":""));
  syncMotionControls();
}
// ---- Motion discovery from the opened folder ----
// Scans indexed .g1a/.g2a entries with directory-only extractors and scores
// each against the selected model's skeleton. Scores are heuristic and never
// load or apply a motion by themselves.
function motionDiscoveryStatus(message){
  const el=$("motion-discovery-status");
  if(el&&el.textContent!==(message||""))el.textContent=message||"";
}
function motionDiscoverySkeletonIds(){
  const item=selected();
  if(!folder.connected||item?.kind!=="model"||!item.data.skeleton||!viewport?.skeleton)return null;
  return skeletonGlobalBoneIds(item.data.skeleton);
}
function updateMotionDiscoveryControls(){
  const button=$("motion-discover");
  if(button)button.disabled=motionDiscoveryLoading||!motionDiscoverySkeletonIds();
}
function sortMotionDiscovery(){
  motionDiscoveryResults.sort((a,b)=>(b.score?.score??-1)-(a.score?.score??-1)||a.name.localeCompare(b.name));
}
function renderMotionDiscovery(){
  const list=$("motion-discovery-list");
  if(!list)return;
  list.replaceChildren();
  for(const result of motionDiscoveryResults.slice(0,MOTION_DISCOVERY_LIMIT)){
    const li=node("li",undefined,"motion-discovery-row");
    const text=node("span",undefined,"motion-discovery-text");
    if(result.error){
      text.append(node("span",result.name,"asset-name"),
        node("span","Bone IDs unavailable · "+result.error,"asset-kind"));
    }else{
      const score=result.score,pct=Math.round(score.score*100);
      text.append(node("span",result.name,"asset-name"),
        node("span",result.format+" · "+(score.motionBoneCount
          ?"Heuristic: "+fmt(score.matched)+"/"+fmt(score.motionBoneCount)+" motion bones ("+pct+"%)"
          :"No bone data"),"asset-kind"));
    }
    const load=node("button","Load","secondary");
    load.type="button";load.disabled=!!result.error;
    load.setAttribute("aria-label","Load motion "+result.name);
    load.addEventListener("click",()=>void loadDiscoveredMotion(result.entry));
    li.append(text,load);
    list.append(li);
  }
  if(motionDiscoveryResults.length>MOTION_DISCOVERY_LIMIT)
    list.append(node("li","Showing the first "+MOTION_DISCOVERY_LIMIT+" of "+fmt(motionDiscoveryResults.length)+" motions.","field-note"));
}
async function loadDiscoveredMotion(entry){
  const generation=motionDiscoveryGeneration,folderGen=folderGeneration;
  try{
    const bytes=await readFolderEntryBytes(entry);
    if(generation!==motionDiscoveryGeneration||folderGen!==folderGeneration||!folder.connected)return;
    if(bytes.byteLength>MAX_FILE){notice(entry.name+": exceeds the 256 MiB limit.");return;}
    await openMotions([new File([bytes],entry.name,{type:"application/octet-stream"})],
      {source:"folder",path:entry.path});
  }catch(error){
    if(generation!==motionDiscoveryGeneration||folderGen!==folderGeneration||!folder.connected)return;
    notice("Could not open "+entry.name+": "+error.message);
  }
}
async function discoverMotions(){
  if(motionDiscoveryLoading)return;
  const skeletonIds=motionDiscoverySkeletonIds();
  if(!skeletonIds)return;
  const entries=folder.entries.filter(entry=>entry.ext==="g1a"||entry.ext==="g2a");
  if(!entries.length){
    motionDiscoveryResults=[];renderMotionDiscovery();
    motionDiscoveryStatus("No motion files (.g1a/.g2a) were found in the opened folder.");
    return;
  }
  const generation=++motionDiscoveryGeneration;
  motionDiscoveryLoading=true;updateMotionDiscoveryControls();
  motionDiscoveryStatus("Scanning "+fmt(entries.length)+" motion file"+(entries.length===1?"":"s")+"…");
  const results=[];let errors=0;
  for(const entry of entries){
    if(generation!==motionDiscoveryGeneration)return;
    const expected=entry.file?.size??entry.descriptor?.raw??0;
    if(expected>MAX_FILE){
      results.push({entry,name:entry.name,format:null,boneIds:[],score:null,error:"exceeds the 256 MiB limit"});
      errors++;continue;
    }
    try{
      const bytes=await readFolderEntryBytes(entry);
      if(generation!==motionDiscoveryGeneration)return;
      if(bytes.byteLength>MAX_FILE)throw new Error("exceeds the 256 MiB limit");
      const extracted=extractMotionBoneIds(bytes);
      const boneIds=[...new Set(extracted.boneIds)];
      results.push({entry,name:entry.name,format:extracted.format,boneIds,
        score:heuristicBoneOverlap(boneIds,skeletonIds),error:null});
    }catch(error){
      results.push({entry,name:entry.name,format:null,boneIds:[],score:null,error:String(error?.message||error)});
      errors++;
    }
  }
  if(generation!==motionDiscoveryGeneration)return;
  motionDiscoveryLoading=false;motionDiscoveryResults=results;
  sortMotionDiscovery();renderMotionDiscovery();
  motionDiscoveryStatus("Scanned "+fmt(entries.length)+" motion file"+(entries.length===1?"":"s")+": "+
    fmt(results.length-errors)+" scored, "+fmt(errors)+" unreadable."+
    (results.length>MOTION_DISCOVERY_LIMIT?" The list shows the first "+MOTION_DISCOVERY_LIMIT+".":"")+
    " Heuristic overlap, not an exact match.");
  updateMotionDiscoveryControls();
}
function refreshMotionDiscoveryForSelection(){
  if(motionDiscoveryLoading){
    motionDiscoveryGeneration++;motionDiscoveryLoading=false;motionDiscoveryStatus("");
  }
  const skeletonIds=motionDiscoverySkeletonIds();
  if(!skeletonIds){
    if(motionDiscoveryResults.length){motionDiscoveryResults=[];renderMotionDiscovery();}
    motionDiscoveryStatus("");
  }else if(motionDiscoveryResults.length){
    for(const result of motionDiscoveryResults)
      if(!result.error)result.score=heuristicBoneOverlap(result.boneIds,skeletonIds);
    sortMotionDiscovery();renderMotionDiscovery();
  }
  updateMotionDiscoveryControls();
}
$("motion-discover").addEventListener("click",()=>void discoverMotions());
$("motion-load").addEventListener("click",()=>{$("motion-input").value="";$("motion-input").click();});
$("motion-load-shortcut").addEventListener("click",()=>{$("motion-input").value="";$("motion-input").click();});
$("motion-input").addEventListener("change",async e=>{const files=[...e.target.files];e.target.value="";await openMotions(files);});
// Drop every loaded clip and its selection. A folder change invalidates them:
// a clip's identity belongs to the folder it was loaded from.
function clearMotions(status="No motion loaded."){
  ++motionLoadGeneration;motionLoading=false;
  resetMotion();
  motions=[];motionSelection=-1;motionBlendSelection=-1;motionBlendWeight=0;
  pendingMotion=null;pendingBlend=null;
  $("motion-select").replaceChildren(option("","None"));
  refreshBlendSelect();
  motionStatus(status);
  syncMotionControls();
  renderUnknownMotionTracks();renderCameraMotionTracks();
}
$("motion-clear").addEventListener("click",()=>clearMotions());
$("motion-select").addEventListener("change",()=>{
  const value=$("motion-select").value;pendingMotion=null;resetMotion();motionSelection=value===""?-1:Number(value);
  refreshBlendSelect();applyMotionFrame();syncMotionControls();renderUnknownMotionTracks();renderCameraMotionTracks();
});
$("motion-play").addEventListener("click",()=>{
  if(motionPlaying){stopMotion();return;}
  const motion=currentMotion()?.motion,item=selected();
  if(!motion)return;
  if((item?.kind!=="model"||!viewport?.skeleton)&&!(motion.cameraTracks?.length&&cameraMotionEnabled)){
    motionStatus("This model has no supported skeleton to bind the motion to.");return;
  }
  if(motionFrame>=motion.length)motionFrame=0;
  motionLast=0;motionPlaying=true;
  syncMotionControls();motionRequest=requestAnimationFrame(tickMotion);
});
$("motion-time").addEventListener("input",()=>{
  motionFrame=Math.min(Number($("motion-time").value),currentMotion()?.motion.length??0);
  applyMotionFrame();syncMotionControls();
});
$("motion-loop").addEventListener("change",syncMotionControls);
$("motion-blend-select").addEventListener("change",()=>{
  const value=$("motion-blend-select").value;
  pendingBlend=null;
  motionBlendSelection=value===""?-1:Number(value);
  refreshBlendSelect();applyMotionFrame();syncMotionControls();
});
$("motion-blend").addEventListener("input",()=>{
  motionBlendWeight=Number($("motion-blend").value)/100;
  applyMotionFrame();syncMotionControls();
});
$("motion-camera").addEventListener("change",()=>{
  cameraMotionEnabled=$("motion-camera").checked;
  applyMotionFrame();syncMotionControls();
});
let dragDepth=0;
window.addEventListener("dragenter",e=>{e.preventDefault();if(e.dataTransfer?.types.includes("Files")){$("drop-overlay").hidden=false;dragDepth++;}});
window.addEventListener("dragover",e=>e.preventDefault());
window.addEventListener("dragleave",e=>{e.preventDefault();if(--dragDepth<=0){dragDepth=0;$("drop-overlay").hidden=true;}});
window.addEventListener("drop",async e=>{
  e.preventDefault();dragDepth=0;$("drop-overlay").hidden=true;
  const items=[...(e.dataTransfer?.items||[])];
  if(items.some(x=>x.webkitGetAsEntry?.()?.isDirectory)){
    if(libraryTab!=="files")setLibraryTab("files");
    notice("Use Open game folder to select a folder. You can also drop individual G1M, G1T, G1S, G1E, EFPL, G1MX, G1P, G1COX, GRP, SWG, G1EM, RIGBIN, KIDSRENDER, KIDSTASK, KTF2, KTID, kidsobjdb, OID, TEXINFO, MTL, G1CO, KTS, SID, KSCL or one-off FSR files.");return;
  }
  await openFiles([...(e.dataTransfer?.files||[])]);
});
// ---- Workspace shell: layout presets, splitters, overlays and diagnostics ----
// Presets only set panel sizes and collapsed states; they never change what the
// viewer can do. Standard/Research mode (Phase 4) stays independent of them.
const LAYOUT_PRESETS={
  balanced:{library:280,inspector:320,timeline:56,libraryCollapsed:false,inspectorCollapsed:false,timelineCollapsed:false},
  viewport:{library:280,inspector:320,timeline:56,libraryCollapsed:true,inspectorCollapsed:true,timelineCollapsed:true},
  research:{library:300,inspector:440,timeline:56,libraryCollapsed:false,inspectorCollapsed:false,timelineCollapsed:false}
};
const LAYOUT_VERSION=2;
const PANEL_LIMITS={library:[260,420],inspector:[280,520],timeline:[48,260]};
function readWorkspaceLayout(){
  try{
    const saved=JSON.parse(localStorage.getItem(LAYOUT_KEY)||"null");
    if(saved&&typeof saved==="object"){
      // Carry the new defaults forward for values matching the saved preset.
      if(saved.version!==LAYOUT_VERSION){
        const technical=saved.preset==="research";
        const preset=Object.hasOwn(LAYOUT_PRESETS,saved.preset)?LAYOUT_PRESETS[saved.preset]:LAYOUT_PRESETS.balanced;
        if(saved.inspector==null||saved.inspector===(technical?420:274))saved.inspector=preset.inspector;
        if(saved.timeline==null||saved.timeline===(technical?170:150))saved.timeline=preset.timeline;
        saved.version=LAYOUT_VERSION;
      }
      for(const [key,[min,max]] of Object.entries(PANEL_LIMITS))
        if(key in saved)saved[key]=Number.isFinite(saved[key])?Math.max(min,Math.min(max,saved[key])):LAYOUT_PRESETS.balanced[key];
      return {...LAYOUT_PRESETS.balanced,...saved,preset:Object.hasOwn(LAYOUT_PRESETS,saved.preset)?saved.preset:"balanced"};
    }
  }catch{}
  return {...LAYOUT_PRESETS.balanced,preset:"balanced",version:LAYOUT_VERSION};
}
function saveWorkspaceLayout(){
  try{localStorage.setItem(LAYOUT_KEY,JSON.stringify(workspaceLayout));}catch{}
}
function applyWorkspaceLayout(){
  const layout=workspaceLayout;
  document.documentElement.style.setProperty("--library-width",(layout.libraryCollapsed?0:layout.library)+"px");
  document.documentElement.style.setProperty("--inspector-width",(layout.inspectorCollapsed?0:layout.inspector)+"px");
  document.documentElement.style.setProperty("--timeline-height",(layout.timelineCollapsed?44:layout.timeline)+"px");
  document.body.classList.toggle("library-collapsed",layout.libraryCollapsed);
  refreshPrimaryWorkspaceNav();
  document.body.classList.toggle("inspector-collapsed",layout.inspectorCollapsed);
  document.body.classList.toggle("timeline-collapsed",layout.timelineCollapsed);
  const presetValue = layout.preset;
  for (const input of document.querySelectorAll('input[name="layout-preset"]')) {
    const active = input.value === presetValue;
    input.checked = active;
    input.closest('.preset-card')?.classList.toggle('is-active', active);
    input.setAttribute('aria-checked', String(active));
    input.setAttribute('tabindex', active ? '0' : '-1');
  }
  const legacyPreset = $("layout-preset");
  if (legacyPreset && legacyPreset.tagName === 'SELECT') legacyPreset.value = presetValue;
  for(const [id,key] of [["splitter-library","library"],["splitter-inspector","inspector"],["splitter-timeline","timeline"]])
    $(id).setAttribute("aria-valuenow",String(layout[key]));
  $("timeline-collapse").setAttribute("aria-pressed",String(layout.timelineCollapsed));
  $("timeline-collapse").textContent=layout.timelineCollapsed?"▸":"▾";
  $("timeline-collapse").setAttribute("aria-label",layout.timelineCollapsed?"Expand timeline":"Collapse timeline");
  $("collapse-library").setAttribute("aria-controls","library-list");
  $("collapse-library").setAttribute("aria-expanded",String(!layout.libraryCollapsed));
  $("expand-library").setAttribute("aria-controls","library-list");
  $("expand-library").setAttribute("aria-expanded",String(!layout.libraryCollapsed));
  $("collapse-inspector").setAttribute("aria-controls","preview-inspector");
  $("collapse-inspector").setAttribute("aria-expanded",String(!layout.inspectorCollapsed));
  $("expand-inspector").setAttribute("aria-controls","preview-inspector");
  $("expand-inspector").setAttribute("aria-expanded",String(!layout.inspectorCollapsed));
}
function applyPreset(name){
  const preset=LAYOUT_PRESETS[name]??LAYOUT_PRESETS.balanced;
  workspaceLayout={...LAYOUT_PRESETS.balanced,...preset,preset:LAYOUT_PRESETS[name]?name:"balanced",version:LAYOUT_VERSION};
  applyWorkspaceLayout();saveWorkspaceLayout();
}
function setupSplitters(){
  const setup=(element,{key,min,max,axis,pointer,collapse})=>{
    let drag=null;
    element.addEventListener("pointerdown",event=>{
      if(event.button!==0)return;
      drag={start:axis==="x"?event.clientX:event.clientY,value:workspaceLayout[key]};
      element.setPointerCapture(event.pointerId);element.dataset.active="true";event.preventDefault();
    });
    element.addEventListener("pointermove",event=>{
      if(!drag)return;
      const delta=(axis==="x"?event.clientX:event.clientY)-drag.start;
      workspaceLayout[key]=Math.max(min,Math.min(max,drag.value+delta*pointer));
      workspaceLayout[collapse]=false;
      applyWorkspaceLayout();
    });
    const end=()=>{if(!drag)return;drag=null;delete element.dataset.active;saveWorkspaceLayout();};
    element.addEventListener("pointerup",end);
    element.addEventListener("pointercancel",end);
    element.addEventListener("dblclick",()=>{
      const preset=LAYOUT_PRESETS[workspaceLayout.preset]??LAYOUT_PRESETS.balanced;
      workspaceLayout[key]=preset[key];workspaceLayout[collapse]=false;
      applyWorkspaceLayout();saveWorkspaceLayout();
    });
    element.addEventListener("keydown",event=>{
      const step=event.shiftKey?32:8;
      let delta=0;
      if(axis==="x"&&event.key==="ArrowRight")delta=step*pointer;
      else if(axis==="x"&&event.key==="ArrowLeft")delta=-step*pointer;
      else if(axis==="y"&&event.key==="ArrowUp")delta=step;
      else if(axis==="y"&&event.key==="ArrowDown")delta=-step;
      else if(event.key==="Enter"||event.key===" "){
        workspaceLayout[collapse]=!workspaceLayout[collapse];
        applyWorkspaceLayout();saveWorkspaceLayout();event.preventDefault();
        // A collapsed dock takes its splitter with it, so hand focus to the
        // control that brings the dock back.
        if(axis==="x"&&workspaceLayout[collapse])$("expand-"+key).focus({preventScroll:true});
        return;
      }else return;
      event.preventDefault();
      workspaceLayout[key]=Math.max(min,Math.min(max,workspaceLayout[key]+delta));
      workspaceLayout[collapse]=false;applyWorkspaceLayout();saveWorkspaceLayout();
    });
  };
  setup($("splitter-library"),{key:"library",min:PANEL_LIMITS.library[0],max:PANEL_LIMITS.library[1],axis:"x",pointer:1,collapse:"libraryCollapsed"});
  setup($("splitter-inspector"),{key:"inspector",min:PANEL_LIMITS.inspector[0],max:PANEL_LIMITS.inspector[1],axis:"x",pointer:-1,collapse:"inspectorCollapsed"});
  setup($("splitter-timeline"),{key:"timeline",min:PANEL_LIMITS.timeline[0],max:PANEL_LIMITS.timeline[1],axis:"y",pointer:-1,collapse:"timelineCollapsed"});
  for(const [panel,key] of [["library","libraryCollapsed"],["inspector","inspectorCollapsed"]]){
    for(const collapsed of [true,false]){
      const button=$(`${collapsed?"collapse":"expand"}-${panel}`);
      button.addEventListener("click",()=>{
        const wasFocused=document.activeElement===button;
        workspaceLayout[key]=collapsed;
        applyWorkspaceLayout();saveWorkspaceLayout();
        if(wasFocused)$(`${collapsed?"expand":"collapse"}-${panel}`).focus({preventScroll:true});
      });
    }
  }
  const presetInputs = [...document.querySelectorAll('input[name="layout-preset"]')];
  for (const input of presetInputs) {
    input.addEventListener('change', () => { if (input.checked) applyPreset(input.value); });
  }
  // Native radio inputs handle arrow-key navigation within the group.
  const legacyPresetSelect = $("layout-preset");
  if (legacyPresetSelect && legacyPresetSelect.tagName === 'SELECT') legacyPresetSelect.addEventListener("change",()=>applyPreset(legacyPresetSelect.value));
  $("layout-reset").addEventListener("click",()=>applyPreset("balanced"));
}
function overlayPreference(name){
  if(!overlayPreferences){
    try{overlayPreferences=JSON.parse(localStorage.getItem(OVERLAY_KEY)||"{}")||{};}catch{overlayPreferences={};}
  }
  return overlayPreferences[name]===true;
}
function setOverlayPreference(name,value){
  overlayPreference(name);
  overlayPreferences={...overlayPreferences,[name]:value===true};
  try{localStorage.setItem(OVERLAY_KEY,JSON.stringify(overlayPreferences));}catch{}
}
function setupOverlays(){
  for(const [id,name] of [["collision-overlay","collision"],["coll-overlay","coll"],["nuno-overlay","nuno"],
    ["topology-overlay","topology"],["cloth-mesh-overlay","clothStreams"],["cloth-reconstruct-overlay","clothSurface"]]){
    const element=$(id);if(!element)continue;
    element.checked=overlayPreference(name);
    element.addEventListener("change",()=>setOverlayPreference(name,element.checked));
  }
  $("grid-button").setAttribute("aria-pressed",String(overlayPreference("grid")));
  $("grid-button").addEventListener("click",()=>setOverlayPreference("grid",viewport?.grid===true));
}
let diagnosticsScope="current";
let diagnosticSequence=0;
function diagnosticAssetContext(context={}){
  // When a caller explicitly provides asset identity (e.g. captured at async
  // start), trust it even if the user changed selection later. Do not fall back
  // to the then-current selection for explicit contexts, and do not invent an
  // asset identity when the caller marks it unknown.
  const hasExplicitAsset = context && typeof context === "object" && (
    Object.prototype.hasOwnProperty.call(context, "asset") ||
    Object.prototype.hasOwnProperty.call(context, "assetId") ||
    Object.prototype.hasOwnProperty.call(context, "assetName")
  );
  const item = hasExplicitAsset
    ? (context.asset && typeof context.asset === "object" ? context.asset : null)
    : selected();
  const assetId = hasExplicitAsset
    ? (context.assetId != null && context.assetId !== "" ? String(context.assetId) : (item?.id ? String(item.id) : ""))
    : (context.assetId ?? (item?.id ? String(item.id) : ""));
  const assetName = hasExplicitAsset
    ? (context.assetName != null && String(context.assetName) ? String(context.assetName) : (item?.name ? String(item.name) : (assetId ? "Unknown asset" : "Unknown asset")))
    : (context.assetName ?? (item?.name ? String(item.name) : (assetId ? "Unknown asset" : "Workspace")));
  return {assetId, assetName};
}
function diagnosticInfer(message,severity,context={}){
  const text=String(message??"");
  const lower=text.toLowerCase();
  const component=context.component||(
    /texture|ktx2|png|dds|thumbnail/.test(lower)?"Texture" :
    /motion|g1a|animation|clip|pose/.test(lower)?"Motion" :
    /collision|coll|g1co|kscl/.test(lower)?"Collision" :
    /cloth|nuno|sim/.test(lower)?"Cloth" :
    /catalog|inventory/.test(lower)?"Catalog" :
    /folder|archive|index|fdata|permission/.test(lower)?"Folder/Archive" :
    /export|download/.test(lower)?"Export" :
    /movie|video|webm|mp4/.test(lower)?"Movie" :
    /model|g1m|mesh|skeleton|bind/.test(lower)?"Model" :
    "Workspace");
  const operation=context.operation||(
    /export|download/.test(lower)?"Export" :
    /load|open|read|import|scan|index|decode|parse/.test(lower)?"Load/Parse" :
    /save|remember|persist/.test(lower)?"Save" :
    /clear|remove|discard/.test(lower)?"Clear/Remove" :
    "Operation");
  const consequence=context.consequence||(
    severity==="error"?"This action did not complete; the affected result may be missing or unchanged." :
    severity==="warning"?"The viewer continued, but the result may be partial or need review." :
    "Informational notice; no blocking problem was detected.");
  return {component,operation,consequence};
}
function recordDiagnostic(message,severity="info",context={}){
  const text=String(message??"").trim();
  if(!text)return;
  const level=severity==="error"||severity==="warning"||severity==="info"?severity:"info";
  const {assetId,assetName}=diagnosticAssetContext(context);
  const inferred=diagnosticInfer(text,level,context);
  const now=Date.now();
  const operation=context.operation||inferred.operation;
  const component=context.component||inferred.component;
  const consequence=context.consequence||inferred.consequence;
  // Group duplicates by the same technical issue for the same originating
  // asset/operation/component. Keep underlying evidence for each occurrence.
  const key=[level,component,operation,assetId,text].join("\u0000");
  const existing=diagnostics.find(entry=>entry.key===key);
  const occurrence={at:now,assetId,assetName,operation,component,severity:level,text};
  if(existing){
    existing.count=(existing.count??1)+1;
    existing.lastAt=now;
    existing.severity=level==="error"?"error":existing.severity;
    existing.consequence=consequence||existing.consequence;
    existing.occurrences=Array.isArray(existing.occurrences)?existing.occurrences:[];
    existing.occurrences.unshift(occurrence);
    if(existing.occurrences.length>10)existing.occurrences.length=10;
    diagnostics.splice(diagnostics.indexOf(existing),1);
    diagnostics.unshift(existing);
  }else{
    diagnostics.unshift({
      id:"diag-"+(++diagnosticSequence),key,text,severity:level,count:1,
      firstAt:now,lastAt:now,assetId,assetName,operation,component,consequence,
      occurrences:[occurrence]
    });
    if(diagnostics.length>MAX_DIAGNOSTICS)diagnostics.length=MAX_DIAGNOSTICS;
  }
  renderDiagnostics();
}
function diagnosticsForScope(scope=diagnosticsScope){
  if(scope!=="current")return diagnostics.slice();
  const currentId=selected()?.id?String(selected().id):"";
  return diagnostics.filter(entry=>currentId?entry.assetId===currentId:!entry.assetId);
}
function diagnosticSummary(entries){
  let errors=0,warnings=0,info=0,occurrences=0;
  for(const entry of entries){
    const n=Number(entry.count||1);
    occurrences+=n;
    // Count grouped issues by severity (not occurrences) so summaries distinguish
    // "issues" from "occurrences". Occurrences are reported separately.
    if(entry.severity==="error")errors+=1;
    else if(entry.severity==="warning")warnings+=1;
    else info+=1;
  }
  return {errors,warnings,info,occurrences,entries:entries.length};
}
function formatDiagnosticTime(value){
  try{return new Date(value).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"});}catch{return "";}
}
function renderDiagnostics(){
  const session=diagnosticSummary(diagnostics);
  const entries=diagnosticsForScope(diagnosticsScope);
  const scoped=diagnosticSummary(entries);
  // Badge counts grouped warning/error issues in the active scope (not session-wide
  // occurrences) so it matches the visible list and distinguishes issues from repeats.
  const issueCount=entries.filter(entry=>entry.severity==="error"||entry.severity==="warning").length;
  const scopeLabel=diagnosticsScope==="current"?"current asset":"session history";
  for(const id of ["diagnostics-count","diagnostics-count-2"]){
    const element=$(id);if(!element)continue;
    element.textContent=String(issueCount);
    element.hidden=issueCount===0;
    element.title=issueCount?issueCount+" warning/error issue"+(issueCount===1?"":"s")+" in "+scopeLabel:"";
  }
  for(const id of ["diagnostics-button","diagnostics-button-2"]){
    const button=$(id);if(!button)continue;
    button.title=issueCount
      ? "Diagnostics: "+issueCount+" warning/error issue"+(issueCount===1?"":"s")+" in "+scopeLabel+". Open for details."
      : "Diagnostics: no warning/error issues in "+scopeLabel+".";
  }
  const chip=$("stage-warnings");
  if(chip){
    chip.hidden=true; // Diagnostics is available from the toolbar and status bar.
    $("stage-warnings-count").textContent=String(issueCount);
  }
  const list=$("diagnostics-list");
  if(!list)return;
  const scopeCurrent=$("diagnostics-scope-current");
  const scopeSession=$("diagnostics-scope-session");
  if(scopeCurrent)scopeCurrent.setAttribute("aria-pressed",String(diagnosticsScope==="current"));
  if(scopeSession)scopeSession.setAttribute("aria-pressed",String(diagnosticsScope==="session"));
  const summary=$("diagnostics-summary");
  if(summary){
    const scopeHeading=diagnosticsScope==="current"?"Current asset":"Session history";
    const currentName=selected()?.name?String(selected().name):"No asset selected";
    summary.textContent=scopeHeading+(diagnosticsScope==="current"?" ("+currentName+")":"")+": "
      +scoped.errors+" error"+(scoped.errors===1?"":"s")+", "
      +scoped.warnings+" warning"+(scoped.warnings===1?"":"s")+", "
      +scoped.info+" info"
      +" · "+scoped.entries+" grouped issue"+(scoped.entries===1?"":"s")
      +" ("+scoped.occurrences+" occurrence"+(scoped.occurrences===1?"":"s")+")"
      +". Session total: "+session.errors+" error"+(session.errors===1?"":"s")+", "+session.warnings+" warning"+(session.warnings===1?"":"s")+", "+session.info+" info"
      +" ("+session.entries+" grouped, "+session.occurrences+" occurrence"+(session.occurrences===1?"":"s")+").";
  }
  list.replaceChildren();
  for(const entry of entries){
    const row=node("li");
    const head=node("div",undefined,"diagnostics-row-head");
    const severity=node("span",entry.severity+(entry.count>1?" ×"+entry.count:""),"severity");
    severity.dataset.severity=entry.severity;
    severity.title=entry.count>1?entry.count+" occurrences":"1 occurrence";
    head.append(severity,node("span",entry.text,"diagnostics-message"));
    row.append(head);
    const meta=node("div",undefined,"diagnostics-meta");
    meta.append(
      node("span","Originating asset: "+(entry.assetName||"Workspace")),
      node("span","Operation: "+(entry.operation||"Operation")+" · Component: "+(entry.component||"Workspace")),
      node("span","Practical consequence: "+(entry.consequence||"")),
      node("span","Last seen: "+formatDiagnosticTime(entry.lastAt)+(entry.count>1?" · First seen: "+formatDiagnosticTime(entry.firstAt):""))
    );
    row.append(meta);
    const occurrences=Array.isArray(entry.occurrences)?entry.occurrences:[];
    if(occurrences.length>1){
      const details=document.createElement("details");
      details.className="diagnostics-evidence";
      const summaryEl=document.createElement("summary");
      summaryEl.textContent="Underlying technical evidence ("+occurrences.length+" retained)";
      details.append(summaryEl);
      const evidenceList=document.createElement("ul");
      for(const occ of occurrences){
        const li=document.createElement("li");
        li.textContent=formatDiagnosticTime(occ.at)+" — ["+occ.severity+"] "+(occ.assetName||"Workspace")+" / "+(occ.operation||"Operation")+": "+occ.text;
        evidenceList.append(li);
      }
      details.append(evidenceList);
      row.append(details);
    }
    list.append(row);
  }
  const empty=$("diagnostics-empty");
  if(empty){
    if(entries.length>0){empty.hidden=true;empty.textContent="";}
    else if(diagnosticsScope==="current"){
      empty.hidden=false;
      empty.textContent=diagnostics.length?"No diagnostics for the current asset.":"No diagnostics in this session.";
    }else{
      empty.hidden=false;
      empty.textContent="No diagnostics in this session.";
    }
  }
}
function setupDiagnostics(){
  const popover=$("diagnostics-popover");
  let returnFocus=null;
  const setOpen=open=>{
    popover.hidden=!open;
    for(const id of ["diagnostics-button","diagnostics-button-2","stage-warnings"])$(id).setAttribute("aria-expanded",String(open));
    if(open)renderDiagnostics();
  };
  const closeAndRestore=()=>{setOpen(false);returnFocus?.focus({preventScroll:true});returnFocus=null;};
  for(const id of ["diagnostics-button","diagnostics-button-2","stage-warnings"])$(id).addEventListener("click",event=>{
    if(popover.hidden){returnFocus=event.currentTarget;setOpen(true);}else closeAndRestore();
  });
  $("diagnostics-close").addEventListener("click",closeAndRestore);
  $("diagnostics-clear").addEventListener("click",()=>{diagnostics.length=0;renderDiagnostics();});
  const scopeCurrent=$("diagnostics-scope-current");
  const scopeSession=$("diagnostics-scope-session");
  if(scopeCurrent)scopeCurrent.addEventListener("click",()=>{diagnosticsScope="current";renderDiagnostics();});
  if(scopeSession)scopeSession.addEventListener("click",()=>{diagnosticsScope="session";renderDiagnostics();});
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!popover.hidden){event.preventDefault();closeAndRestore();}});
  document.addEventListener("pointerdown",event=>{
    if(popover.hidden)return;
    if(popover.contains(event.target)||event.target.closest("#diagnostics-button,#diagnostics-button-2"))return;
    setOpen(false);returnFocus=null;
  });
  renderDiagnostics();
}
function setDistractionFree(on){
  const was=document.body.classList.contains("distraction-free");
  document.body.classList.toggle("distraction-free",on);
  const button=$("fullscreen-toggle");
  button.setAttribute("aria-pressed",String(on));
  button.setAttribute("aria-label",on?"Exit fullscreen workspace":"Enter fullscreen workspace");
  button.textContent=on?"Exit fullscreen":"Enter fullscreen";
  if(was===on)return;
  const active=document.activeElement;
  if(on)$("exit-fullscreen").focus({preventScroll:true});
  else if(active===$("exit-fullscreen")||active===document.body)$("stage-fullscreen").focus({preventScroll:true});
}
async function toggleFullscreen(){
  const on=!document.body.classList.contains("distraction-free");
  setDistractionFree(on);
  try{
    if(on&&!document.fullscreenElement&&document.documentElement.requestFullscreen)
      await document.documentElement.requestFullscreen();
    else if(!on&&document.fullscreenElement)await document.exitFullscreen();
  }catch{}
}
function setupFullscreen(){
  for(const id of ["fullscreen-toggle","stage-fullscreen","exit-fullscreen"])$(id).addEventListener("click",()=>void toggleFullscreen());
  document.addEventListener("fullscreenchange",()=>{if(!document.fullscreenElement)setDistractionFree(false);});
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&document.body.classList.contains("distraction-free")&&!document.fullscreenElement)
      setDistractionFree(false);
  });
}
function folderProgress(){
  // Both "Indexed N of M archives" and "Reading loose files… N / M".
  const match=/(\d[\d,]*)\s*(?:of|\/)\s*(\d[\d,]*)/.exec(folder.status||"");
  if(!match)return null;
  const done=Number(match[1].replaceAll(",","")),total=Number(match[2].replaceAll(",",""));
  if(!Number.isFinite(done)||!Number.isFinite(total)||total<=0)return null;
  return {done,total,percent:Math.min(100,Math.round(done/total*100))};
}
const savedCountCache=new WeakMap();
function savedBrowsableCount(snapshot){
  if(!savedCountCache.has(snapshot)){
    let count=0;
    for(const entry of snapshot.entries)if(folderAssetKind(entry.ext,entry))count++;
    savedCountCache.set(snapshot,count);
  }
  return savedCountCache.get(snapshot);
}
function syncStatusCounts(){
  const el=$("status-counts"); if(!el) return;
  if(studioMode){
    if(studioActiveScene&&studioLifecycle)renderStudioCounts(studioActiveScene,studioLifecycle.getState().visiblePartIds);
    return;
  }
  // Geometry belongs only to a visible, applicable model preview.
  if(libraryTab==="catalog"||libraryTab==="folder"){
    el.textContent="Preview not active";
    el.removeAttribute("title");
    return;
  }
  const item=selected();
  if(!item){
    el.textContent="Vertices – · Triangles –";
    el.removeAttribute("title");
    return;
  }
  if(item.kind==="texture"){
    el.textContent="Texture preview";
    el.removeAttribute("title");
    return;
  }
  if(item.kind==="movie"){
    el.textContent="Movie preview";
    el.removeAttribute("title");
    return;
  }
  if(item.kind==="model"||item.kind==="model-pack"){
    const view=item.kind==="model-pack"?((previewModelItem&&previewModelItem.kind==="model")?previewModelItem:null):item;
    const meshes=view?.data?.submeshes;
    if(meshes){
      const vertices=meshes.reduce((n,m)=>n+m.positions.length/3,0);
      const triangles=meshes.reduce((n,m)=>n+m.indices.length/3,0);
      el.textContent="Vertices "+fmt(vertices)+" · Triangles "+fmt(triangles);
      el.removeAttribute("title");
      return;
    }
    el.textContent="Vertices – · Triangles –";
    el.removeAttribute("title");
    return;
  }
  el.textContent="No geometry";
  el.removeAttribute("title");
}
function updateWorkspaceStatus(){
  const saved=savedRecord?.snapshot??null,name=folder.name||saved?.name||"No folder";
  const dotClass="status-dot"+(folder.connected?" connected":saved?" saved":"");
  const topbarName=$("topbar-folder-name"); if(topbarName) topbarName.textContent=name;
  const topbarDot=$("topbar-folder-dot"); if(topbarDot) topbarDot.className=dotClass;
  $("status-folder-dot").className=dotClass;
  $("status-folder").textContent=folder.connected?"Folder connected: "+name:saved?"Saved index: "+name:"No folder";
  const progress=folderProgress();
  const topbarProgress=$("topbar-progress"); if(topbarProgress) topbarProgress.hidden=!progress;
  if(progress){
    const fill=$("topbar-progress-fill"); if(fill) fill.style.width=progress.percent+"%";
    const tpt=$("topbar-progress-text"); if(tpt) tpt.textContent=progress.percent+"%";
  }
  // The loose-file pass is index preparation, not a worker pass: it never
  // sets folder.indexing, but it is not "idle" either.
  $("status-indexing").textContent=folder.indexing?
    "Indexing"+(progress?" "+progress.percent+"% ("+fmt(progress.done)+" / "+fmt(progress.total)+")":"…"):
    looseProgress?"Preparing "+fmt(looseProgress.done)+" / "+fmt(looseProgress.total):
    folder.connected?"Indexing: idle":"Indexing: -";
  $("status-indexing").dataset.idle=String(!folder.indexing&&!looseProgress);
  $("status-cache").dataset.idle=String(!saved);
  for(const button of document.querySelectorAll('[data-empty-preview-action="folder"]'))
    button.textContent=folder.connected?"Browse game folder":"Connect game folder";
  // Saved entries may include motion and database files that are not browsable
  // in the folder rail. Count the same kinds as filterFolderAssets, once per snapshot.
  $("status-cache").textContent=saved?"Saved index · "+fmt(savedBrowsableCount(saved))+" browsable files":"Index not saved";
  $("status-cache").title=saved?"Saved snapshot, before current search and filters. "+fmt(saved.entries.length)+" indexed entries, plus "+fmt(saved.databases?.length??0)+" linking databases.":"No saved index";
  $("status-cache-scope").textContent=$("status-cache").textContent+" · "+$("status-cache").title;
}
// Inspector tabs: the existing sections are grouped into four real tab
// panels. Nothing is rewritten, only re-parented, so every control and its
// hidden-state logic keep working.
// Group the model controls into collapsible disclosures inside their tab.
function organizeModelControls(){
  const controls=$("model-controls");
  if(!controls||controls.dataset.organized)return;
  controls.dataset.organized="1";
  // Round-2 approved grouping: the pack entry and submesh stay first, the
  // wireframe joins the shading fold, and the motion controls form their own
  // Motion group. Same nodes, ids and handlers; only placement changes.
  const groupOfId={};
  for(const id of ["g1mx-entry-label","g1mx-entry-note","submesh","submesh-note","mesh-groups"])groupOfId[id]="meshes";
  for(const id of ["wire","surface","surface-entry-label","surface-warning","toon-toggle","toon-note","toon-status","sampler-panel"])groupOfId[id]="materials";
  for(const id of ["motion-actions-group","motion-input","motion-camera-panel","motion-unknown","motion-discover","motion-discovery-status","motion-discovery-list"])groupOfId[id]="animation";
  const groups={meshes:"Meshes & visibility",materials:"Shading and textures",animation:"Motion"};
  const runs=new Map(Object.keys(groups).map(key=>[key,[]]));
  let current=null;
  for(const child of [...controls.children]){
    if(child.id&&groupOfId[child.id])current=groupOfId[child.id];
    if(current)runs.get(current).push(child);
  }
  for(const [key,label] of Object.entries(groups)){
    const nodes=runs.get(key);
    if(!nodes.length)continue;
    const details=document.createElement("details");
    details.className="inspector-disclosure";details.dataset.group=key;
    details.open=key==="meshes"||key==="materials";
    const summary=document.createElement("summary");
    summary.textContent=label;
    details.append(summary);
    nodes[0].before(details);
    for(const node of nodes)details.append(node);
  }
  // The toon ramp folds as Experimental and the sampler defaults note folds
  // like every other disclosure; the tag says what a visitor is looking at.
  const fold=(title,tag,nodes)=>{
    nodes=nodes.filter(Boolean);
    if(!nodes.length)return null;
    const details=document.createElement("details");
    details.className="px-disc";
    const summary=document.createElement("summary");
    const heading=document.createElement("span");
    heading.textContent=title;
    summary.append(heading);
    if(tag){const tagNode=document.createElement("span");tagNode.className="px-tag";tagNode.textContent=tag;summary.append(tagNode);}
    details.append(summary);
    nodes[0].before(details);
    for(const node of nodes)details.append(node);
    return details;
  };
  fold("Toon ramp","Experimental",[$("toon-toggle")?.closest("label"),$("toon-note"),$("toon-status")]);
  fold("About sampler defaults","",[$("sampler-panel")?.querySelector(":scope>.field-note:not([id])")]);
}
let inspectorTabSelect=null;
function setupInspectorTabs(){
  const host=$("preview-inspector");
  if(!host)return;
  organizeModelControls();
  // The raw-data disclosures belong to their Standard tab's panel, after its
  // primary controls, so a cross-link always scrolls inside the visible panel.
  for(const [name,ids] of Object.entries({overview:["file-info-section","inspector-overview"],
    model:["model-controls"],textures:["texture-controls","standard-bindings"],
    more:["collision-controls","cloth-coll-controls","research-disclosure","export-controls","standard-shaders","standard-physics","standard-sound"]}))
    for(const id of ids){
      const element=$(id),panel=$("inspector-panel-"+name);
      if(element&&panel)panel.append(element);
    }
  // The open texture comes first in the Textures tab (round-2 approved).
  const texturesPanel=$("inspector-panel-textures");
  if(texturesPanel&&$("texture-controls"))texturesPanel.prepend($("texture-controls"));
  const tabs=[...host.querySelectorAll('[role="tab"]')];
  const select=(name,focus=false)=>{
    for(const tab of tabs){
      const active=tab.dataset.inspectorTab===name;
      tab.setAttribute("aria-selected",String(active));
      tab.tabIndex=active?0:-1;
      $("inspector-panel-"+tab.dataset.inspectorTab).hidden=!active;
      if(active&&focus)tab.focus();
    }
  };
  inspectorTabSelect=(name,focus=false)=>select(name,focus);
  for(const tab of tabs){
    tab.addEventListener("click",()=>select(tab.dataset.inspectorTab));
    tab.addEventListener("keydown",event=>{
      const index=tabs.indexOf(tab);
      const next=event.key==="ArrowRight"?(index+1)%tabs.length:event.key==="ArrowLeft"?(index-1+tabs.length)%tabs.length:
        event.key==="Home"?0:event.key==="End"?tabs.length-1:null;
      if(next===null)return;
      event.preventDefault();
      select(tabs[next].dataset.inspectorTab,true);
    });
  }
  select("overview");
  setupMoreNav();
}
function moreNavTargetAvailable(target){
  if(!target) return false;
  // Available when the target itself is not hidden. Ancestor tabpanel hidden state
  // is transient (controlled by tab selection) and must not mark the destination unavailable.
  return !target.hidden;
}
function syncMoreNav(){
  const host=$("inspector-panel-more");
  if(!host) return;
  const note=host.querySelector('.more-nav-note');
  const unavailable=[];
  for(const btn of host.querySelectorAll('[data-more-target]')){
    const target=$(btn.dataset.moreTarget);
    const available=moreNavTargetAvailable(target);
    btn.disabled=!available;
    btn.setAttribute('aria-disabled', String(!available));
    btn.classList.toggle('is-unavailable', !available);
    btn.title = available ? '' : 'Not available for the current asset';
    if(!available) unavailable.push((btn.textContent||'').trim());
  }
  if(note){
    note.textContent = unavailable.length
      ? 'Jump to an available section. Unavailable for this asset: ' + unavailable.join(', ') + '.'
      : 'Jump to an existing section. Controls stay in place; use the pinned tabs to return.';
  }
}
function focusMoreNavTarget(target){
  if(!target) return false;
  let focusEl=null;
  if(target.matches('details,summary')) focusEl = target.matches('summary') ? target : target.querySelector('summary');
  if(!focusEl) focusEl = target.querySelector('h2,h3,h4,h5,h6');
  if(focusEl && !focusEl.hasAttribute('tabindex')) focusEl.setAttribute('tabindex','-1');
  if(!focusEl) focusEl = target.querySelector('button:not([disabled]),select:not([disabled]),input:not([disabled]),textarea:not([disabled]),[href],[tabindex]:not([tabindex="-1"])');
  const contentScroller = target.closest('.inspector-content');
  const researchScroller = target.closest('.research-area');
  const inspector = target.closest('.inspector');
  const pickScroller = (el)=>{
    if(!el) return null;
    const oy = getComputedStyle(el).overflowY;
    return (oy==='auto' || oy==='scroll' || oy==='overlay') ? el : null;
  };
  const scroller = pickScroller(contentScroller) || pickScroller(researchScroller) || pickScroller(inspector);
  const topBar = inspector?.querySelector('.inspector-top');
  // When scrolling the outer inspector, keep clear of the sticky top bar.
  // When scrolling an inner pane (content/research), the top bar is a flex sibling outside it.
  const offset = (scroller===inspector && topBar) ? (((topBar.offsetHeight)||0) + 10) : 8;
  if(scroller && scroller.getBoundingClientRect){
    const sRect = scroller.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    if(tRect.top < sRect.top + offset){
      scroller.scrollTop += (tRect.top - (sRect.top + offset));
    } else if(tRect.bottom > sRect.bottom - 8){
      scroller.scrollTop += (tRect.bottom - (sRect.bottom - 8));
    }
  } else {
    try{ target.scrollIntoView({block:'nearest'}); }catch{}
  }
  if(focusEl){
    try{ focusEl.focus({preventScroll:true}); }catch{ try{ focusEl.focus(); }catch{} }
    return true;
  }
  return false;
}
function setupMoreNav(){
  const host=$("inspector-panel-more");
  if(!host) return;
  host.addEventListener("click",(e)=>{
    const btn=e.target.closest("[data-more-target]");
    if(!btn || btn.disabled) return;
    const tab=btn.dataset.moreTab;
    const targetId=btn.dataset.moreTarget;
    const target=$(targetId);
    if(!moreNavTargetAvailable(target)){
      syncMoreNav();
      const note=host.querySelector('.more-nav-note');
      if(note){ note.textContent='That section is not available for the current asset.'; }
      return;
    }
    // Folded targets open first (round-2 approved jump behaviour).
    for(let fold=target?.closest("details");fold;fold=fold.parentElement?.closest("details"))fold.open=true;
    if(tab && inspectorTabSelect) inspectorTabSelect(tab,false);
    // allow layout to settle after tab switch/disclosure
    requestAnimationFrame(()=>{
      requestAnimationFrame(()=>{
        const dest=$(targetId);
        if(!dest) return;
        const panel=dest.closest('[role="tabpanel"]');
        if(panel && panel.hidden) return;
        if(!moreNavTargetAvailable(dest)){ syncMoreNav(); return; }
        focusMoreNavTarget(dest);
      });
    });
  });
  // Refresh availability when asset/model state hides or shows destinations.
  const targets=[...host.querySelectorAll('[data-more-target]')].map(b=>$(b.dataset.moreTarget)).filter(Boolean);
  const seen=new Set();
  for(const target of targets){
    if(seen.has(target)) continue; seen.add(target);
    new MutationObserver(()=>syncMoreNav()).observe(target,{attributes:true,attributeFilter:['hidden','style','class']});
  }
  syncMoreNav();
}
// Round-2 approved: record types the open file lacks fold into one line
// instead of listing empty tables. Present types keep their place; the fold
// re-sorts as the decoded counts arrive.
function foldAbsentRecordTypes(){
  const sections=["standard-bindings","standard-shaders","standard-physics","standard-sound"]
    .map($).concat([...document.querySelectorAll("#inspector-panel-more>.inspector-section,#inspector-panel-more .inspector-section")])
    .filter((x,i,l)=>x&&x.querySelector(":scope>.raw-disclosure")&&l.indexOf(x)===i);
  for(const section of sections){
    const rows=[...section.querySelectorAll(":scope>.raw-disclosure")];
    if(!rows.length)continue;
    const box=document.createElement("details");
    box.className="px-disc px-absent";
    const sum=document.createElement("summary");
    box.append(sum);
    section.append(box);
    const markers=new Map(rows.map(r=>{const c=document.createComment("");r.before(c);return [r,c];}));
    const sort=()=>{
      let n=0;
      for(const r of rows){
        const chip=r.querySelector(".chip");
        const none=/^0 /.test(chip?.textContent.trim()??"");
        if(none){n++;if(r.parentElement!==box)box.append(r);}
        else if(r.parentElement===box)markers.get(r).after(r);
      }
      sum.textContent=n+" record type"+(n===1?"":"s")+" not in this file";
      box.hidden=!n;
      section.dataset.pxEmpty=String(n===rows.length);
    };
    sort();
    for(const r of rows){const c=r.querySelector(".chip");if(c)new MutationObserver(sort).observe(c,{childList:true,characterData:true,subtree:true});}
  }
}
// ---- Round-2 approved layout: research, stage data views, movie, compare, studio ----
// These regroup controls that already exist (same nodes, ids and handlers);
// they add no data and change no playback, decoding or game semantics.
function roundTwoDisc(title,tag,nodes,cls=""){
  nodes=nodes.filter(Boolean);
  if(!nodes.length)return null;
  const d=document.createElement("details");
  d.className="px-disc"+(cls?" "+cls:"");
  const s=document.createElement("summary");
  const heading=document.createElement("span");
  heading.textContent=title;
  s.append(heading);
  if(tag){const t=document.createElement("span");t.className="px-tag";t.textContent=tag;s.append(t);}
  d.append(s);
  nodes[0].before(d);
  for(const n of nodes)d.append(n);
  return d;
}
function openResearchDomain(domain){
  for(const pane of document.querySelectorAll("#research-area .research-domain"))pane.open=pane===domain;
}
// Research: one domain at a time, picked from the sticky list; record cards
// keep their heading with the raw-fields switch and their links below.
function setupResearchDomains(){
  const area=$("research-area");
  if(!area)return;
  const doms=[...area.querySelectorAll(".research-domain")];
  const links=[...area.querySelectorAll(".research-domain-list-items .research-crosslink")];
  const sync=()=>links.forEach(l=>{l.setAttribute("aria-pressed",String(!!$(l.dataset.researchDomain)?.open));});
  for(const d of doms){
    d.querySelector("summary").addEventListener("click",event=>{
      event.preventDefault();
      d.open=!d.open;
    });
    d.addEventListener("toggle",()=>{
      if(d.open)openResearchDomain(d);
      sync();
      area.dataset.pxOpen=String(doms.some(x=>x.open));
    });
  }
  sync();
  for(const r of area.querySelectorAll(".research-hub-row")){
    const h=r.querySelector("h4"),t=r.querySelector(".raw-fields-toggle")?.closest("label");
    if(h&&t){
      const head=document.createElement("div");
      head.className="px-headrow";
      h.before(head);
      head.append(h,t);
    }
    const buttons=[...r.querySelectorAll(":scope>.text-button")];
    if(buttons.length){
      const row=document.createElement("div");
      row.className="px-links";
      buttons[0].before(row);
      for(const b of buttons)row.append(b);
    }
  }
}
// Stage data views: table first, evidence prose folded below; the object
// database gets Records/Stages/Stage view tabs; the stage view gets one
// camera bar and movement only when moving.
function setupStageDataViews(){
  for(const w of document.querySelectorAll(".bind-wrap")){
    if(w.id==="movie-wrap"||w.id==="g1co-wrap")continue;
    const s=w.querySelector(":scope>.bind-summary"),r=w.querySelector(":scope>.stage-research-link");
    if(s&&r){
      const head=document.createElement("div");
      head.className="px-stagehead";
      s.before(head);
      head.append(s,r);
    }
    const notes=[...w.querySelectorAll(":scope>.field-note")].filter(n=>/^kscl-.*note$/.test(n.id)||!/status/.test(n.id)&&(!/note$/.test(n.id)||n.textContent.length>200));
    for(const n of notes){
      if(!/evidence|^kscl/.test(n.id)&&n.textContent.length<140&&n.id)continue;
      const d=roundTwoDisc("Evidence and limits","",[n],"px-evidence");
      if(!d)continue;
      w.append(d);
      if(/^kscl-preview/.test(n.id))d.querySelector("summary>span").textContent="About the layout preview";
    }
  }
  const st=$("stage-block");
  if(st&&$("stage-evidence")){
    const d=roundTwoDisc("Evidence and limits","",[$("stage-evidence")],"px-evidence");
    if(d)st.append(d);
  }
  // Reconstructed stage view.
  const host=$("stage-placement"),mode=$("stage-camera-mode");
  if(host&&mode){
    window.addEventListener("eigetsu:themechange",()=>{
      if(stagePlacementViewport)stagePlacementViewport.setStageInstanceOverlayColor(stageInstanceOverlayColor());
    });
    const title=document.createElement("h3");
    title.className="px-group-title";
    title.textContent="Reconstructed stage view";
    const tag=document.createElement("span");
    tag.className="px-tag";
    tag.textContent="Inferred";
    title.append(tag);
    host.prepend(title);
    const bar=document.createElement("div");
    bar.className="px-stagebar";
    const placementToggle=$("stage-placement-toggle")?.closest("label");
    for(const n of [placementToggle,$("stage-camera")])if(n)bar.append(n);
    $("stage-placement-canvas").before(bar);
    const rows=[...$("stage-camera").querySelectorAll(".stage-camera-row")];
    const movement=roundTwoDisc("Movement","",[rows[1],rows[2]]);
    if(movement){
      const sync=()=>{movement.open=mode.value!=="orbit";};
      mode.addEventListener("change",sync);
      sync();
    }
    $("stage-placement-canvas").after($("stage-camera-guide"));
    roundTwoDisc("Placement evidence","",[$("stage-placement-evidence")],"px-evidence");
    setupObjectDatabase(host);
    roundTwoDisc("Real meshes","Large local load",[$("stage-real-mesh")]);
    roundTwoDisc("Real mesh evidence","",[$("stage-real-mesh-evidence")],"px-evidence");
  }
}
// Object database: records, stage list and stage view each get the full area.
function setupObjectDatabase(view){
  const wrap=$("objdb-wrap"),records=$("objdb-scroll"),block=$("stage-block");
  if(!wrap||!records||!block)return;
  const panels=[["Records",[records,$("objdb-detail")]],["Stages",[block]],["Stage view",[view]]];
  const bar=document.createElement("div");
  bar.className="px-tabs";
  bar.setAttribute("role","group");
  bar.setAttribute("aria-label","Object database view");
  records.before(bar);
  block.after(view);
  const note=node("p","Select an object in Stages to see where it is placed.","field-note");
  let current=0;
  const buttons=panels.map(([name],i)=>{
    const b=document.createElement("button");
    b.type="button";
    b.textContent=name;
    b.addEventListener("click",()=>show(i));
    bar.append(b);
    return b;
  });
  bar.after(note);
  const show=i=>{
    current=i;
    panels.forEach(([,nodes],k)=>{
      buttons[k].setAttribute("aria-pressed",String(k===i));
      for(const n of nodes)n.classList.toggle("px-off",k!==i);
    });
    note.hidden=!(i===2&&view.hidden);
  };
  const go=node("button","Show in Stage view","secondary px-go");
  go.type="button";
  go.addEventListener("click",()=>{show(2);buttons[2].focus();});
  $("stage-detail-summary").after(go);
  const watchView=()=>{go.hidden=view.hidden;note.hidden=!(current===2&&view.hidden);};
  watchView();
  new MutationObserver(watchView).observe(view,{attributes:true,attributeFilter:["hidden"]});
  selectObjectDatabaseView=show;
  show(0);
}
// Movie player: one icon transport row with the same names for screen
// readers; settings grouped by purpose.
function setupMovieTransport(){
  const names={mute:"Mute",restart:"Restart",back:"Back 5 seconds",play:"Play",forward:"Forward 5 seconds","settings-button":"Settings",fullscreen:"Fullscreen"};
  for(const [k,v] of Object.entries(names)){
    const b=$("local-cinema-"+k);
    if(!b)continue;
    b.title=v;
    const sync=()=>{
      b.dataset.px=b.textContent.trim().toLowerCase();
      if(!["back","forward"].includes(k))b.title=b.textContent.trim()||v;
    };
    sync();
    new MutationObserver(sync).observe(b,{childList:true,characterData:true,subtree:true});
  }
  const c=document.querySelector(".local-cinema-controls");
  if(c&&$("local-cinema-time"))c.prepend($("local-cinema-time"));
  const s=$("local-cinema-settings");
  if(!s)return;
  const groupNodes=(title,nodes)=>{
    nodes=nodes.filter(Boolean);
    if(!nodes.length)return null;
    const g=document.createElement("section");
    g.className="px-group";
    const h=document.createElement("h3");
    h.className="px-group-title";
    h.textContent=title;
    nodes[0].before(g);
    g.append(h,...nodes);
    return g;
  };
  const tracks=[...s.querySelectorAll("[data-cinema-track]")].map(i=>i.closest("label"));
  groupNodes("Sound",[$("local-cinema-volume")?.closest("label"),...tracks,$("local-cinema-tracks")]);
  groupNodes("Captions",[$("local-cinema-caption-autolink")?.closest("label"),$("local-cinema-caption-file")?.closest("label")]);
  const note=s.querySelector(":scope>p");
  if(note){
    s.append(note);
    note.classList.add("px-privacy");
  }
}
// Compare: one tool row per pane and a way out of the empty state.
function setupCompareLayout(){
  const d=document.querySelector(".compare-limits");
  if(d)d.querySelector("summary").textContent="Limits";
  for(const k of ["a","b"]){
    const pane=$("compare-pane-"+k);
    if(!pane)continue;
    const tools=document.createElement("div");
    tools.className="px-panetools";
    const nodes=[$("compare-mesh-"+k)?.closest("label"),pane.querySelector(".compare-texture-control"),$("compare-appearance-"+k)].filter(Boolean);
    if(nodes.length){
      for(const n of nodes)tools.append(n);
      pane.append(tools);
    }
    const state=$("compare-state-"+k);
    if(!state)continue;
    const open=document.createElement("button");
    open.type="button";
    open.className="secondary";
    open.textContent="Open files";
    open.addEventListener("click",()=>$("open").click());
    const sync=()=>{
      const none=/No local models/i.test(state.textContent);
      if(none&&!state.contains(open))state.append(open);
    };
    sync();
    new MutationObserver(sync).observe(state,{childList:true,characterData:true,subtree:true});
  }
}
// Studio: pose, parts and view first; local files and physics after.
function setupStudioLayout(){
  if(PUBLIC_BUILD)return;
  const side=document.querySelector(".studio-inspector");
  if(!side)return;
  const cards=[...side.querySelectorAll(":scope>.studio-card")];
  const [pose,charm,links,scene,credit]=cards;
  if(!credit||!pose)return;
  const poseNotes=[...pose.querySelectorAll(":scope>.field-note:not([id])")];
  let filesGroup=null,partsGroup=null;
  const fileNodes=[pose.querySelector('label[for="studio-approved-files"]'),$("studio-approved-files"),$("studio-loaded-state"),$("studio-use-synthetic"),...poseNotes].filter(Boolean);
  if(fileNodes.length){
    const g=document.createElement("section");
    g.className="px-group studio-card";
    const h=document.createElement("h3");
    h.className="px-group-title";
    h.textContent="Local files";
    fileNodes[0].before(g);
    g.append(h,...fileNodes);
    if(poseNotes.length){
      const d=roundTwoDisc("How files are checked","",poseNotes);
      if(d)g.append(d);
    }
    filesGroup=g;
  }
  if($("studio-parts")){
    const g=document.createElement("section");
    g.className="px-group studio-card";
    const h=document.createElement("h3");
    h.className="px-group-title";
    h.textContent="Parts";
    $("studio-parts").before(g);
    g.append(h,$("studio-parts"));
    partsGroup=g;
  }
  side.prepend(pose);
  pose.after(...[partsGroup,scene,filesGroup,charm,links,credit].filter(Boolean));
  const charmNotes=[...charm.querySelectorAll(":scope>.field-note,.studio-charm-controls>.field-note:not([id])")];
  charmNotes.forEach((n,i)=>roundTwoDisc(i?"About this motion":"Sidecar requirements","",[n]));
  const sh=scene.querySelector("h3");
  if(sh)sh.textContent="View";
  const ln=links.querySelector(":scope>.field-note");
  if(ln)roundTwoDisc("What the pin proves","",[ln]);
}
// ---- Inspector mode (Standard / Research) ----
// Presentation only: the mode discloses the research area and its badge; it
// never changes decoding, rendering, exports or parser output. It is separate
// from the workspace layout presets - the "Technical" preset is a layout, not
// this mode.
const INSPECTOR_MODE_KEY="eigetsu.inspector-mode.v1";
const INSPECTOR_MODES=["standard","research"];
let inspectorMode="standard";
function readInspectorMode(){
  try{return localStorage.getItem(INSPECTOR_MODE_KEY)==="research"?"research":"standard";}catch{return "standard";}
}
function saveInspectorMode(){try{localStorage.setItem(INSPECTOR_MODE_KEY,inspectorMode);}catch{}}
function applyInspectorMode({focus=false}={}){
  const research=inspectorMode==="research";
  const compact=window.matchMedia("(max-width: 1000px)").matches;
  const standard=document.querySelector("#preview-inspector>.inspector-content");
  $("mode-research").setAttribute("aria-pressed",String(research));
  $("mode-research").textContent=research?"Hide Research":"Show Research";
  $("research-area").hidden=!research;
  $("mode-badge").hidden=!research;
  $("research-resize").hidden=!research||compact;
  if(standard)standard.hidden=research&&compact;
  document.querySelector(".inspector")?.classList.toggle("research-mode",research);
  if(focus)$("mode-research").focus();
  requestAnimationFrame(()=>syncResearchResize());
}
function setInspectorMode(mode,{focus=false,save=true}={}){
  inspectorMode=mode==="research"?"research":"standard";
  if(save)saveInspectorMode();
  applyInspectorMode({focus});
  if(libraryTab==="catalog"&&!inventory)listCatalog();
}
function setupInspectorMode(){
  $("mode-research").addEventListener("click",()=>setInspectorMode(inspectorMode==="research"?"standard":"research"));
  window.addEventListener("resize",()=>applyInspectorMode());
  // Placeholder backlinks open the Standard counterpart and focus it.
  for(const link of document.querySelectorAll(".research-backlink"))
    link.addEventListener("click",()=>{
      if(document.querySelector("#preview-inspector>.inspector-content")?.hidden)
        setInspectorMode("standard",{save:false});
      inspectorTabSelect?.(link.dataset.standardTab||"overview",true);
      const target=link.dataset.standardTarget?$(link.dataset.standardTarget):null;
      if(!target)return;
      for(let fold=target.closest("details");fold;fold=fold.parentElement?.closest("details"))fold.open=true;
      target.scrollIntoView?.({block:"start"});
      const focusable=target.matches("summary,button,[href],[tabindex]")?target:
        target.querySelector("summary,button,[href],[tabindex]")??target;
      if(!focusable.hasAttribute("tabindex"))focusable.setAttribute("tabindex","-1");
      focusable.focus?.({preventScroll:true});
    });
  setInspectorMode(readInspectorMode(),{save:false});
}
let researchSplitRatio=.42;
function researchResizeBounds(){
  const splitter=$("research-resize"),area=$("research-area"),content=document.querySelector("#preview-inspector>.inspector-content");
  if(!splitter||!area||area.hidden||!content)return null;
  const total=content.getBoundingClientRect().height+area.getBoundingClientRect().height;
  if(total<=0)return null;
  const compact=window.matchMedia("(max-width: 600px)").matches;
  const preferred=compact?96:120;
  const hardMin=compact?56:72;
  const minPane=Math.min(preferred,Math.max(hardMin,Math.floor(total*0.2)));
  const maxPane=Math.max(minPane,total-minPane);
  return {splitter,area,total,min:minPane,max:maxPane};
}
function setResearchSize(size,bounds=researchResizeBounds()){
  if(!bounds)return;
  const {splitter,area,total,min,max}=bounds;
  const value=Math.max(min,Math.min(max,Math.round(size)));
  researchSplitRatio=value/total;
  area.style.flexBasis=value+"px";
  splitter.setAttribute("aria-valuemin",String(min));splitter.setAttribute("aria-valuemax",String(Math.round(max)));splitter.setAttribute("aria-valuenow",String(value));
}
function syncResearchResize(){
  const bounds=researchResizeBounds();
  if(bounds){ setResearchSize(bounds.total*researchSplitRatio,bounds); return; }
  const area=$("research-area");
  if(area&&!area.hidden) requestAnimationFrame(()=>{ const b=researchResizeBounds(); if(b) setResearchSize(b.total*researchSplitRatio,b); });
}
function setupResearchResize(){
  const splitter=$("research-resize"),area=$("research-area");if(!splitter||!area)return;
  let drag=null;
  splitter.addEventListener("pointerdown",event=>{
    if(area.hidden||event.button!==0||drag)return;
    const bounds=researchResizeBounds();if(!bounds)return;
    event.preventDefault();splitter.focus({preventScroll:true});splitter.setPointerCapture(event.pointerId);
    drag={id:event.pointerId,y:event.clientY,size:area.getBoundingClientRect().height,bounds};splitter.dataset.dragging="true";
  });
  splitter.addEventListener("pointermove",event=>{if(drag?.id===event.pointerId)setResearchSize(drag.size+drag.y-event.clientY,drag.bounds);});
  const end=event=>{if(drag?.id!==event.pointerId)return;drag=null;delete splitter.dataset.dragging;};
  splitter.addEventListener("pointerup",end);splitter.addEventListener("pointercancel",end);splitter.addEventListener("lostpointercapture",end);
  splitter.addEventListener("keydown",event=>{
    const bounds=researchResizeBounds();if(!bounds)return;
    const step=event.shiftKey?32:12,delta=event.key==="ArrowUp"?step:event.key==="ArrowDown"?-step:0;
    if(!delta&&event.key!=="Home"&&event.key!=="End")return;
    event.preventDefault();setResearchSize(event.key==="Home"?bounds.min:event.key==="End"?bounds.max:area.getBoundingClientRect().height+delta,bounds);
  });
  window.addEventListener("resize",()=>{drag=null;delete splitter.dataset.dragging;syncResearchResize();});syncResearchResize();
}
// ---- Research raw fields (Phase 4B) ----
// Per-table preference: hide a table's raw fields even in Research. Remembered
// per browser like the layout and inspector-mode preferences.
const RAW_FIELDS_KEY="eigetsu.raw-fields.v1";
const RESEARCH_TABLES=["g1s","g1e","swg","g1em","grp","oid","objdb","g1p","g1cox","g1co","coll","mtl","texinfo","bind","kts","ktsr"];
let rawFields=null;
function readRawFields(){
  try{const saved=JSON.parse(localStorage.getItem(RAW_FIELDS_KEY)||"null");return saved&&typeof saved==="object"?saved:{};}catch{return {};}
}
function saveRawFields(){try{localStorage.setItem(RAW_FIELDS_KEY,JSON.stringify(rawFields));}catch{}}
function rawFieldsShown(table){return rawFields?.[table]!==false;}
function applyRawFields(table){
  const shown=rawFieldsShown(table);
  for(const toggle of document.querySelectorAll('[data-raw-table="'+table+'"]'))toggle.checked=shown;
  const region=document.querySelector('[data-raw-fields="'+table+'"]');
  if(region)region.hidden=!shown;
}
function applyAllRawFields(){for(const table of RESEARCH_TABLES)applyRawFields(table);}
function setRawFields(table,shown){
  rawFields={...(rawFields??{}),[table]:shown};
  saveRawFields();applyRawFields(table);
}
// Which opened asset provides each family's rows. The displayed identifier is
// the existing path or file name of that asset, never a new format.
// A family fed by several assets at once would have no single identity. None
// exists today: each stage data view shows one asset, so the selected asset is
// the source. If that changes, define a combined identity instead of guessing.
const RESEARCH_SOURCE_KINDS={
  g1s:["shader-set"],g1e:["effect"],swg:["shader-params"],g1em:["effect-meta"],
  grp:["grp"],oid:["oid"],objdb:["kidsobjdb"],g1p:["physics"],g1cox:["g1cox"],g1co:["g1co"],
  coll:["model"],mtl:["mtl"],texinfo:["texinfo"],bind:["ktid"],kts:["texture-slots"],ktsr:["ktsr"]
};
function researchRegion(table){
  return table==="coll"?$("coll-panel"):table==="g1co"?$("g1co-panel"):$(table+"-wrap");
}
function researchSource(table){
  const item=selected(),region=researchRegion(table);
  if(!item||!region||region.hidden)return "";
  if(!(RESEARCH_SOURCE_KINDS[table]??[]).includes(item.kind))return "";
  const entry=item.folderKey?
    folder.entries.find(e=>e.key===item.folderKey)??folder.databases.find(e=>e.key===item.folderKey):null;
  return entry?.path??item.name;
}
function updateResearchSources(){
  for(const table of RESEARCH_TABLES){
    const element=$("research-"+table+"-source");
    if(!element)continue;
    const source=researchSource(table);
    element.textContent=source;
    element.hidden=!source;
  }
}
// Verified family relationships: a pair is offered only while both families
// have data in the current context (see the 4C relationship map in the notes).
const RESEARCH_RELATIONS=[
  // The viewer itself pairs a KTID table with a count-matched KTS slot table
  // (showKTS), so the relationship exists when both are loaded in the session.
  {a:"bind",b:"kts",present:()=>{
    const table=library.find(x=>!x.demo&&x.kind==="ktid");
    const slots=library.find(x=>!x.demo&&x.kind==="texture-slots");
    return !!table&&!!slots&&table.data.records.length===slots.data.records.length;
  }},
  // A G1CO asset supplies collision shapes while a model with its own COLL
  // chunk is open: the two describe the same collision context even though the
  // stage shows one panel at a time.
  {a:"g1co",b:"coll",present:()=>!!collisionShapes&&library.some(x=>x.kind==="model"&&x.data.coll)}
];
function updateResearchRelations(){
  for(const {a,b,present} of RESEARCH_RELATIONS){
    const on=present();
    for(const [from,to] of [[a,b],[b,a]]){
      const row=$("research-"+from+"-related");
      if(row)row.hidden=!on;
      const link=$("related-"+from+"-"+to);
      if(link)link.hidden=!on;
    }
  }
}
// The field count is the number of rendered data cells of a table family,
// read from the DOM - never hardcoded.
function researchTableFieldCount(table){
  const wrap=$(table+"-wrap");
  return wrap?wrap.querySelectorAll("tbody td, ol li").length:0;
}
function updateResearchFieldCounts(){
  for(const table of RESEARCH_TABLES){
    const count=researchTableFieldCount(table);
    const chip=$(table+"-field-count");
    if(chip)chip.textContent=fmt(count)+" field"+(count===1?"":"s");
    for(const span of document.querySelectorAll('.research-field-count[data-count-for="'+table+'"]'))
      span.textContent=fmt(count);
    for(const control of document.querySelectorAll('.raw-actions[data-raw-controls="'+table+'"]'))control.hidden=count===0;
  }
  updateResearchIdentity();
}
// ---- Research identity and hash summary (Phase 4D-2, metadata only) ----
// Which opened asset feeds each family. The identifier is the exact stage
// identity (folder path or file name), never a rewritten format. A family fed
// by several assets at once has no single identity; none exists today.
const RESEARCH_IDENTITY_KINDS={
  g1s:["shader-set"],g1e:["effect"],swg:["shader-params"],g1em:["effect-meta"],
  grp:["grp"],oid:["oid"],objdb:["kidsobjdb"],g1p:["physics"],g1cox:["g1cox"],g1co:["g1co"],
  coll:["model"],mtl:["mtl"],texinfo:["texinfo"],bind:["ktid"],kts:["texture-slots"],ktsr:["ktsr"]
};
function researchIdentityRegion(table){
  return table==="coll"?$("coll-panel"):table==="g1co"?$("g1co-panel"):$(table+"-wrap");
}
function researchIdentitySource(item){
  if(!item)return "";
  const entry=item.folderKey?
    folder.entries.find(e=>e.key===item.folderKey)??folder.databases.find(e=>e.key===item.folderKey):null;
  return entry?.path??item.name;
}
// Read-only: display only hashes the viewer already computed from file bytes
// or catalog metadata. Never calls sha256Bytes/hashAssetBytes for the UI.
function researchIdentityHash(item,catalogAsset){
  if(item?.sha256)return {hash:item.sha256,source:"from file bytes"};
  if(catalogAsset?.sha256)return {hash:catalogAsset.sha256,source:"from catalog"};
  return {hash:null,source:"unavailable"};
}
function setResearchIdentityFields(prefix,source,hash,hashSource){
  const container=$(prefix+"-identity");
  if(!container)return;
  const sourceEl=$(prefix+"-source"),hashEl=$(prefix+"-hash"),originEl=$(prefix+"-hash-source");
  for(const item of container.querySelectorAll(".research-identity-item"))item.hidden=!source;
  if(sourceEl){sourceEl.textContent=source;sourceEl.hidden=!source;}
  if(hashEl){hashEl.textContent=hash||"Not computed";hashEl.hidden=!source;}
  if(originEl){originEl.textContent=hash?hashSource:"unavailable";originEl.hidden=!source;}
}
function updateResearchIdentity(){
  const item=selected();
  for(const table of RESEARCH_TABLES){
    const region=researchIdentityRegion(table);
    const active=item&&region&&!region.hidden&&(RESEARCH_IDENTITY_KINDS[table]??[]).includes(item.kind);
    const source=active?researchIdentitySource(item):"";
    const {hash,source:hashSource}=researchIdentityHash(active?item:null,null);
    setResearchIdentityFields("research-"+table,source,hash,hashSource);
  }
  const catalogSource=assetSelection?(assetSelection.name??"0x"+assetSelection.fileId+"."+assetSelection.ext):"None";
  const catalog=researchIdentityHash(null,assetSelection);
  $("research-catalog-source").textContent=catalogSource;
  $("research-catalog-hash").textContent=catalog.hash||"Not computed";
  $("research-catalog-hash-source").textContent=catalog.hash?catalog.source:"unavailable";
  updateResearchRelations();
  updateResearchSources();
}
function setupResearchFields(){
  rawFields=readRawFields();
  for(const toggle of document.querySelectorAll(".raw-fields-toggle"))
    toggle.addEventListener("change",()=>setRawFields(toggle.dataset.rawTable,toggle.checked));
  // The domain row can bring the stage data view into view.
  for(const link of document.querySelectorAll(".research-stage-link"))
    link.addEventListener("click",()=>{
      const target=$(link.dataset.stageTarget);
      // Nothing is shown for a table whose asset is not open: keep focus on
      // the link instead of leaving it on an unrelated control.
      if(!target||target.hidden)return;
      target.scrollIntoView?.({block:"start"});
      const focusTarget=[...target.querySelectorAll("[tabindex]")].find(node=>node.getClientRects().length)??target;
      if(!focusTarget.hasAttribute("tabindex"))focusTarget.setAttribute("tabindex","-1");
      focusTarget.focus?.({preventScroll:true});
    });
  // A related-family link (from a hub row or from a stage data view) opens
  // the matching domain and hub row in place; the asset context is not touched.
  for(const link of document.querySelectorAll(".research-related-link, .stage-research-link"))
    link.addEventListener("click",()=>{
      setInspectorMode("research");
      const domain=$(link.dataset.relatedDomain??link.dataset.researchDomain);
      if(domain)openResearchDomain(domain);
      const head=$("research-"+(link.dataset.relatedFamily??link.dataset.researchFamily)+"-head");
      if(!head)return;
      head.scrollIntoView?.({block:"center"});
      if(!head.hasAttribute("tabindex"))head.setAttribute("tabindex","-1");
      head.focus({preventScroll:true});
    });
  // A raw disclosure's count link opens the matching research domain.
  for(const link of document.querySelectorAll(".research-crosslink"))
    link.addEventListener("click",()=>{
      setInspectorMode("research");
      const domain=$(link.dataset.researchDomain);
      if(!domain)return;
      openResearchDomain(domain);
      domain.scrollIntoView?.({block:"start"});
      // A summary is focusable in current browsers, but tabindex="-1" makes the
      // programmatic focus explicit and observable in every engine.
      const summary=domain.querySelector("summary");
      if(summary){
        if(!summary.hasAttribute("tabindex"))summary.setAttribute("tabindex","-1");
        summary.focus();
      }
    });
  applyAllRawFields();
  updateResearchFieldCounts();
}
// The viewport canvas follows panel and window resizes (the renderer re-reads
// its client size on the next draw).
function setupViewportResize(){
  if(typeof ResizeObserver!=="function")return;
  const observer=new ResizeObserver(()=>viewport?.request());
  observer.observe($("viewport"));
}
// Timeline visibility per asset kind is remembered separately from the preset.
const TIMELINE_KINDS_KEY="eigetsu.timeline-kinds.v1";
function readTimelineKinds(){
  try{return JSON.parse(localStorage.getItem(TIMELINE_KINDS_KEY)||"{}")||{};}catch{return {};}
}
let timelineKinds=readTimelineKinds();
const animatableKind=kind=>kind==="model"||kind==="model-pack";
function applyTimelineForAsset(kind){
  if(!workspaceLayout||!kind)return;
  const remembered=timelineKinds[kind];
  workspaceLayout.timelineCollapsed=typeof remembered==="boolean"?remembered:!animatableKind(kind);
  applyWorkspaceLayout();
}
function rememberTimelineState(){
  const kind=selected()?.kind;
  if(!kind)return;
  timelineKinds={...timelineKinds,[kind]:workspaceLayout.timelineCollapsed};
  try{localStorage.setItem(TIMELINE_KINDS_KEY,JSON.stringify(timelineKinds));}catch{}
}
function initWorkspaceShell(){
  workspaceLayout=readWorkspaceLayout();
  applyWorkspaceLayout();
  setupSplitters();
  setupOverlays();
  setupDiagnostics();
  setupFullscreen();
  setupViewportResize();
  setupInspectorTabs();
  foldAbsentRecordTypes();
  setupResearchDomains();
  setupStageDataViews();
  setupMovieTransport();
  setupCompareLayout();
  setupStudioLayout();
  setupInspectorMode();
  setupResearchFields();
  setupResearchResize();
  const topbarFolderButton=$("topbar-folder-button");
  if(topbarFolderButton) topbarFolderButton.addEventListener("click",()=>{
    // One management surface: the folder panel. The pill only navigates to it.
    setLibraryTab("folder");
    (folder.connected?$("search"):$("folder-choose")).focus({preventScroll:true});
  });
  $("retry-autolink").addEventListener("click",()=>{
    const item=selected();
    if(item?.kind==="model")void autoLinkModel(item);
  });
  $("texture-progress-close").addEventListener("click",()=>{$("texture-progress").hidden=true;});
  $("timeline-collapse").addEventListener("click",()=>{
    workspaceLayout.timelineCollapsed=!workspaceLayout.timelineCollapsed;
    rememberTimelineState();
    applyWorkspaceLayout();saveWorkspaceLayout();
  },{capture:true});
  updateWorkspaceStatus();
}
initWorkspaceShell();
void refreshFavoriteIdentities();
try{const fq=localStorage.getItem("eigetsu-folder-query-v1");if(typeof fq==="string")folderQuery=fq;}catch{}
setLibraryTab("folder");
try{const sq=localStorage.getItem("eigetsu-session-query-v1");if(typeof sq==="string"){sessionQuery=sq;libraryViewSearch.set("files",sq);}}catch{}
folderStatus();
void initialFolderState.then(()=>folderStatus());
void restoreRememberedFolder().then(()=>{if(deepLinkReady)void onFolderReady();});

/* Viewport background and popovers are viewer-only preferences. */
{
  const viewport = document.getElementById("viewport");
  const KEY = "eigetsu-viewport-background";
  const defaults={dark:"#20242d",mid:"#303747",light:"#d8dce3"};
  const color=$("viewport-custom-color"),hex=$("viewport-custom-hex");
  const rgb=["viewport-custom-r","viewport-custom-g","viewport-custom-b"].map(id=>$(id));
  const apply = value => {
    if(!viewport)return;
    if(defaults[value]){viewport.dataset.background=value;viewport.style.removeProperty("--viewport-custom-background");}
    else if(/^#[0-9a-f]{6}$/i.test(value)){viewport.dataset.background="custom";viewport.style.setProperty("--viewport-custom-background",value);value=value.toUpperCase();}
    else return;
    const parsed=defaults[value]?defaults[value]:value;
    const custom=parsed.startsWith("#")?parsed:"#303747";
    color.value=custom;hex.value=custom.toUpperCase();hex.removeAttribute("aria-invalid");
    [1,3,5].forEach((offset,index)=>rgb[index].value=String(parseInt(custom.slice(offset,offset+2),16)));
    try{localStorage.setItem(KEY,defaults[value]?value:custom.toUpperCase());}catch{}
    document.querySelectorAll("[data-background-choice]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.backgroundChoice===value)));
  };
  let saved="mid";try{saved=localStorage.getItem(KEY)||saved;}catch{}
  apply(defaults[saved]?saved:(/^#[0-9a-f]{6}$/i.test(saved)?saved:"mid"));
  document.querySelectorAll("[data-background-choice]").forEach(button=>button.addEventListener("click",()=>apply(button.dataset.backgroundChoice)));
  const fromHex=value=>{if(!/^#[0-9a-f]{6}$/i.test(value))return false;apply(value);return true;};
  color.addEventListener("input",()=>fromHex(color.value));
  hex.addEventListener("change",()=>{if(!fromHex(hex.value))hex.setAttribute("aria-invalid","true");else hex.removeAttribute("aria-invalid");});
  rgb.forEach(input=>input.addEventListener("change",()=>{const nums=rgb.map(x=>Math.max(0,Math.min(255,Number(x.value)||0)));fromHex("#"+nums.map(n=>Math.round(n).toString(16).padStart(2,"0")).join(""));}));
  $("viewport-background-reset").addEventListener("click",()=>apply("mid"));
}
{
  const pairs=[["background-popover-toggle","background-popover"],["lighting-popover-toggle","lighting-popover"]];
  const close=(button,panel,restore=false)=>{panel.hidden=true;button.setAttribute("aria-expanded","false");if(restore)button.focus();};
  for(const [buttonId,panelId] of pairs){const button=$(buttonId),panel=$(panelId);button.addEventListener("click",()=>{const open=panel.hidden;pairs.forEach(([b,p])=>close($(b),$(p)));panel.hidden=!open;button.setAttribute("aria-expanded",String(open));if(open)panel.querySelector("button,input,[tabindex='0']")?.focus();});panel.querySelector(".popover-close").addEventListener("click",()=>close(button,panel,true));}
  document.addEventListener("keydown",event=>{if(event.key!=="Escape")return;for(const [b,p] of pairs)if(!$(p).hidden){close($(b),$(p),true);event.stopPropagation();break;}});
  document.addEventListener("pointerdown",event=>{for(const [b,p] of pairs){const button=$(b),panel=$(p);if(!panel.hidden&&!panel.contains(event.target)&&!button.contains(event.target))close(button,panel);}});
}

// ---- Optional static two-model comparison (#269) ----
// Only already-admitted local models from this session are offered, so no new
// decoded geometry or texture bytes enter the JS heap (MAX_SESSION still caps
// them). Each pane owns one small WebGL2 context that uploads static geometry
// only: no animation, physics or translated shaders. Each pane may upload its
// own selected local material textures from already-decoded G1T entries.
// Exiting disposes both contexts and leaves the single preview untouched.
const compareDom={
  toggle:$("compare-toggle"), panel:$("compare-panel"), sync:$("compare-sync"),
  sharedScale:$("compare-shared-scale"), scaleNote:$("compare-scale-note"),
  reset:$("compare-reset"), exit:$("compare-exit"),
  slots:Object.fromEntries(COMPARE_SLOTS.map(slot=>{
    const id=slot.toLowerCase();
    return [slot,{
      select:$("compare-model-"+id), mesh:$("compare-mesh-"+id),
      name:$("compare-name-"+id), identity:$("compare-identity-"+id),
      state:$("compare-state-"+id), wrap:$("compare-canvas-wrap-"+id),
      visibilityCount:$("compare-visibility-count-"+id), visibilityMode:$("compare-visibility-mode-"+id), groupList:$("compare-group-list-"+id),
      textureSource:$("compare-texture-source-"+id), textureStatus:$("compare-texture-status-"+id),
      groupKey:"", modelKey:"", meshKey:""
    }];
  }))
};
const compareLocalModels=()=>library.filter(item=>!item.demo&&item.kind==="model");
const compareModelById=id=>library.find(item=>String(item.id)===String(id)&&!item.demo&&item.kind==="model")??null;
function refreshCompareAppearance(){comparison?.refreshAppearance();}
function applyCompareAppearance(vp){
  vp.setPreviewLight(viewport?.getPreviewLight?.()??persistedPreviewLight);
  vp.setPreviewGloss(viewport?.getPreviewGloss?.()??persistedPreviewGloss);
  vp.setPreviewPointLight(viewport?.getPreviewPointLight?.()??persistedPreviewPointLight);
  vp.grid=viewport?.grid??overlayPreference("grid");
  vp.cull=viewport?.cull??false;
  vp.wire=viewport?.wire??$("wire")?.checked??false;
  vp.request();
}
function createCompareViewport(slot){
  const wrap=compareDom.slots[slot].wrap;
  const canvas=document.createElement("canvas");
  canvas.id="compare-canvas-"+slot.toLowerCase();
  canvas.className="compare-canvas";
  canvas.tabIndex=0;
  canvas.setAttribute("aria-label","Model "+slot+" interactive 3D preview. Drag to orbit. Scroll to zoom. F resets this view.");
  wrap.append(canvas);
  return new ModelViewport(canvas, null, {preserveFitOnResize: true});
}
function disposeCompareViewport(slot,vp){
  vp.dispose?.();
  compareDom.slots[slot].wrap.querySelector("canvas")?.remove();
}
// Session file additions/removals and texture auto-link completion can change
// the pane texture options without changing the compare model list.
function refreshCompareSources(){
  comparison?.refreshModels();
  if(comparison?.active)renderCompareState(comparison.state());
}
function renderCompareState(state){
  const active=state.active;
  compareDom.panel.hidden=!active;
  $("viewport").classList.toggle("comparing",active);
  compareDom.sync.checked=state.sync;
  compareDom.sharedScale.checked=state.sharedScale;
  compareDom.scaleNote.textContent=state.sharedScale
    ? state.frame
      ? "Shared scale: common model-space reset bound and 45° vertical FOV; ground reference Y = 0. Linked cameras give equal model-unit projection at matching angles and depths, measured relative to pane height (equal pixels at equal heights). Viewer-only aid - not proof of in-game physical scale, orientation or ground verification; no hidden per-model normalization."
      : "Shared scale is waiting for two ready models. Available models use fit-each framing until both are ready."
    : "Fit-each framing (default): each pane frames its own model bounds.";
  const modelKey=state.models.map(m=>encodeURIComponent(m.id)+"|"+encodeURIComponent(m.name)).join(",");
  for(const slot of COMPARE_SLOTS){
    const ui=compareDom.slots[slot],s=state.slots[slot];
    const textureSelection=compareTextureSelections[slot];
    if(textureSelection.modelId&&textureSelection.modelId!==s.modelId){
      compareTextureSlots.clear(slot,"Model changed; pane texture cleared.");
      textureSelection.itemId="";textureSelection.index=-1;textureSelection.modelId=s.modelId;textureSelection.lease=null;textureSelection.committed=null;textureSelection.sourceKey="";
    }
    syncCompareTextureSources(slot,s);
    if(ui.modelKey!==modelKey){
      ui.select.replaceChildren(option("","No model"));
      for(const m of state.models)ui.select.append(option(m.id,m.name));
      ui.modelKey=modelKey;
    }
    // Controller state is authoritative: never preserve a stale DOM value.
    ui.select.value=state.models.some(m=>m.id===s.modelId)?s.modelId:"";
    const message=s.message||"";
    if(ui.message!==message){
      ui.state.textContent=message;
      ui.message=message;
    }
    ui.state.hidden=!s.message;
    ui.name.textContent=s.status==="ready"?s.name:"No local model selected";
    const identity=s.identity;
    ui.identity.hidden=!identity;
    if(identity){ui.identity.textContent=identity.text;ui.identity.title=identity.detail;}
    const meshKey=s.meshes.map(m=>encodeURIComponent(m.index)+"|"+encodeURIComponent(m.label)).join(",");
    if(ui.meshKey!==meshKey){
      ui.mesh.replaceChildren(option("","All meshes"));
      for(const m of s.meshes)ui.mesh.append(option(String(m.index),m.label));
      ui.meshKey=meshKey;
    }
    ui.mesh.value=s.visibleMesh||"";
    ui.mesh.disabled=s.meshes.length===0;
    renderCompareTextureSource(slot,s);
    const groups=s.groups??[],visibleCount=groups.filter(group=>group.visible).length;
    ui.visibilityCount.textContent=groups.length?`${visibleCount}/${groups.length} groups`:"No groups";
    ui.visibilityMode.textContent=s.visibility?.kind==="custom"?"Custom":s.visibility?.kind==="verified"?"Verified":s.visibility?"Default":"Default";
    // Rebuild only when group identity/count changes; visibility updates keep
    // the existing checkbox nodes so keyboard focus survives a Space toggle.
    const groupKey=groups.map(group=>encodeURIComponent(group.key)+"|"+encodeURIComponent(group.label)+"|"+group.count).join(",");
    if(ui.groupKey!==groupKey){
      ui.groupList.replaceChildren();
      for(const group of groups){
        const label=document.createElement("label");label.className="compare-group-toggle";
        const input=document.createElement("input");input.type="checkbox";input.checked=group.visible;input.dataset.groupKey=group.key;input.setAttribute("aria-label",`${group.label} group visibility`);
        input.addEventListener("change",()=>comparison.setGroupVisibility(slot,group.key,input.checked));
        const text=document.createElement("span");text.textContent=group.label;
        const count=document.createElement("small");count.textContent=String(group.count);
        label.append(input,text,count);ui.groupList.append(label);
      }
      if(!groups.length)ui.groupList.append(node("span","No decoded mesh groups","compare-visibility-count"));
      ui.groupKey=groupKey;
    }else for(const input of ui.groupList.querySelectorAll("input[data-group-key]")){
      const group=groups.find(group=>group.key===input.dataset.groupKey);
      if(group&&input.checked!==group.visible)input.checked=group.visible;
    }
  }
  refreshStudioToggle();
}
const compareTextureBudget=64*1024*1024;
const compareTextureSelections=Object.fromEntries(COMPARE_SLOTS.map(slot=>[slot,{itemId:"",index:-1,modelId:"",generation:0,lease:null,committed:null,sourceKey:""}]));
const compareTextureCleanupFailures=[];
let compareTextureDecodeCount=0;
function compareTextureIdentity(slot){
  const s=comparison.slots[slot],selection=compareTextureSelections[slot];
  return JSON.stringify([folderGeneration,slot,s?.modelId??"",selection.itemId,selection.index,selection.generation]);
}
function compareTextureItems(modelId){
  const local=library.filter(item=>item?.kind==="texture"&&!item.demo);
  // Linked G1T entries follow session load order, matching the single preview's
  // Auto-assign list; this is not provenance-verified stage order.
  const modelLinked=textureAssignment?.modelId===modelId&&textureAssignment.state==="Complete"&&!linkedStageIncomplete?linkedTextures:[];
  return [...modelLinked,...local];
}
function compareTextureSourceOptions(slot){
  const s=comparison.slots[slot],model=compareModelById(s?.modelId);
  const items=model?compareTextureItems(model.id):library.filter(item=>item?.kind==="texture"&&!item.demo);
  const rows=model?stageAssignments({textureStages:model.data?.textureStages,materialCount:model.data?.materialCount,textureItems:items}):[];
  const targets=assignableTargets(rows);
  const key=(targets.length?"@model:"+targets.length+";":"")+items.map(item=>item.id+"|"+item.name+"|"+item.data.textures.length).join(";");
  return {items,targets,key};
}
// Byte admission uses parsed G1T dimensions only: no BC7 decompression or GL
// allocation happens until CompareTextureSlots accepts the descriptor. Manual
// selections charge two copies (source decode + GPU upload); model stages
// charge the sum over every resolved material, covering both copies.
function compareTexturePlan(slot,identity){
  if(compareTextureIdentity(slot)!==identity)return null;
  const selected=compareTextureSelections[slot],model=compareModelById(selected.modelId);
  if(!model)return null;
  if(selected.itemId==="@model"){
    const rows=stageAssignments({textureStages:model.data?.textureStages,materialCount:model.data?.materialCount,textureItems:compareTextureItems(model.id)});
    const roles=new Map(),planned=[];let transientBytes=0,bytes=0;
    for(const target of assignableTargets(rows)){
      const meta=textureItem(target.itemId)?.data?.textures?.[target.index];
      if(!meta?.supported||!Number.isSafeInteger(meta.width)||!Number.isSafeInteger(meta.height)||
        meta.width<1||meta.height<1||!Number.isSafeInteger(meta.width*meta.height*4))return null;
      const itemBytes=meta.width*meta.height*4;
      const row=stageAssignmentIndex(rows).get(target.material+":"+target.itemId+":"+target.index);
      const role=classifyTextureRole({usage:row?.stage?.type}).role;
      if(role!==ROLES.UNKNOWN)roles.set(target.material,role);
      planned.push({material:target.material,itemId:target.itemId,index:target.index,bytes:itemBytes});
      transientBytes+=itemBytes;bytes+=itemBytes*2;
      if(!Number.isSafeInteger(transientBytes)||!Number.isSafeInteger(bytes))return null;
    }
    if(!planned.length||bytes<=0)return null;
    return Object.freeze({identity,bytes,evidence:"complete",detail:"Linked session-order G1T stages · "+planned.length+" material texture(s)",
      payload:Object.freeze({planned,roles,transientBytes})});
  }
  const item=textureItem(selected.itemId),meta=item?.data?.textures?.[selected.index];
  if(!item||!Number.isSafeInteger(selected.index)||selected.index<0||!meta?.supported||
    !Number.isSafeInteger(meta.width)||!Number.isSafeInteger(meta.height)||meta.width<1||meta.height<1||
    !Number.isSafeInteger(meta.width*meta.height*4))return null;
  const itemBytes=meta.width*meta.height*4,bytes=itemBytes*2;
  if(!Number.isSafeInteger(bytes)||bytes<=0)return null;
  const rows=stageAssignments({textureStages:model.data?.textureStages,materialCount:model.data?.materialCount,textureItems:compareTextureItems(model.id)});
  const role=roleForTextureSelection({usage:null,rows,itemId:item.id,index:selected.index}).role;
  return Object.freeze({identity,bytes,evidence:"complete",detail:item.name+" · Texture "+selected.index+" · local decoded source",
    payload:Object.freeze({itemId:item.id,index:selected.index,bytes:itemBytes,role,itemName:item.name})});
}
function compareTextureDecode(item,index){
  compareTextureDecodeCount++;
  return getTexture(item,index);
}
function compareTextureImages(payload){
  if(payload.planned){
    const images=new Map();
    for(const target of payload.planned){
      const image=compareTextureDecode(textureItem(target.itemId),target.index);
      if(!image?.rgba||image.rgba.byteLength!==target.bytes)return null;
      images.set(target.material,image);
    }
    return {images,roles:payload.roles,transientBytes:payload.transientBytes};
  }
  const image=compareTextureDecode(textureItem(payload.itemId),payload.index);
  if(!image?.rgba||image.rgba.byteLength!==payload.bytes||!Number.isSafeInteger(image.width)||
    !Number.isSafeInteger(image.height)||image.width<1||image.height<1||
    image.rgba.byteLength!==image.width*image.height*4)return null;
  return {image,role:payload.role,itemName:payload.itemName,index:payload.index};
}
function compareTextureStatusText(slot,state,selection){
  const cleanup=compareTextureCleanupFailures.filter(entry=>entry.slot===slot).length;
  const suffix=cleanup?" · "+cleanup+" cleanup failure(s) quarantined":"";
  return (state.status==="complete"?state.detail:
    state.status==="retained"?"Previous texture remains: "+state.detail:
    state.pendingStatus==="uploading"?"Uploading local texture…":
    state.status==="unresolved"?(selection.itemId?"No assignment. "+state.detail:"No texture assigned. Choose a loaded local G1T entry."):state.detail)+suffix;
}
function syncCompareTextureSources(slot,s){
  const selection=compareTextureSelections[slot],{items,targets,key}=compareTextureSourceOptions(slot);
  const available=selection.itemId==="@model"?targets.length>0:
    selection.itemId?items.some(item=>item.id===selection.itemId&&item.data?.textures?.[selection.index]?.supported):true;
  if(selection.itemId&&!available){
    // Removing the selected G1T (or clearing auto-linked stages) releases that
    // pane's texture and resets its selector; no stale source can be restored.
    compareTextureSlots.clear(slot,"Selected texture source removed; pane texture cleared.");
    selection.itemId="";selection.index=-1;selection.committed=null;selection.lease=null;selection.sourceKey="";selection.modelId=s.modelId;
  }else if(selection.itemId==="@model"&&selection.sourceKey&&selection.sourceKey!==key){
    // Linked G1T order changed while @model was active: re-resolve staged
    // material textures for the same pane selection.
    selection.generation++;
    selection.sourceKey=key;
    void compareTextureSlots.select(slot,compareTextureIdentity(slot));
  }
}
function renderCompareTextureSource(slot,s){
  const ui=compareDom.slots[slot],selection=compareTextureSelections[slot];
  const {items,targets,key}=compareTextureSourceOptions(slot);
  if(ui.textureSource.dataset.itemsKey!==key){
    const keep=ui.textureSource.value;ui.textureSource.replaceChildren(option("","No texture"));
    if(targets.length)ui.textureSource.append(option("@model","Linked session-order G1T stages · "+targets.length+" materials"));
    for(const item of items)for(let index=0;index<(item.data?.textures?.length??0);index++){
      const image=item.data.textures[index];if(!image?.supported)continue;
      ui.textureSource.append(option(item.id+"|"+index,item.name+" · "+index+" · "+image.width+" × "+image.height));
    }
    ui.textureSource.dataset.itemsKey=key;
    if([...ui.textureSource.options].some(x=>x.value===keep))ui.textureSource.value=keep;
  }
  const value=selection.itemId==="@model"?"@model":selection.itemId&&selection.index>=0?selection.itemId+"|"+selection.index:"";
  if(ui.textureSource.value!==value)ui.textureSource.value=value;
  ui.textureSource.disabled=s.status!=="ready"||(items.length===0&&targets.length===0);
  ui.textureStatus.textContent=compareTextureStatusText(slot,compareTextureSlots.state(slot),selection);
}
const compareTextureSlots=new CompareTextureSlots({
  budgetBytes:compareTextureBudget,
  resolve:({slot,identity})=>compareTexturePlan(slot,identity),
  assign:({slot,identity,descriptor,signal})=>{
    const s=comparison.slots[slot],vp=s.viewport,payload=descriptor.payload;
    if(signal.aborted||!vp||vp.disposed||s.status!=="ready")throw Error("Pane is no longer ready.");
    const built=compareTextureImages(payload);
    if(!built)throw Error("Decoded texture size did not match the admitted plan.");
    const selection=compareTextureSelections[slot],lease={};
    const stage=vp.stageMaterialResources({images:built.images,roles:built.roles,
      ...(built.image?{fallbackImage:built.image,fallbackRole:built.role}:{}),
      preflight:plan=>plan.bytes+(built.transientBytes??built.image.rgba.byteLength)===descriptor.bytes?{ok:true}:{ok:false,reason:"Texture size changed after preflight."},
      onCleanupFailure:failure=>{
        selection.cleanupFailed=true;
        if(compareTextureCleanupFailures.length<64)compareTextureCleanupFailures.push({
          slot,texture:String(failure?.texture?.id??failure?.texture),message:String(failure?.error?.message??failure?.error)});
      }});
    if(signal.aborted||!comparison.active||s.modelId!==selection.modelId||compareTextureIdentity(slot)!==identity){
      vp.rollbackMaterialResources(stage);throw Object.assign(Error("Texture selection became stale."),{stale:true});
    }
    if(!vp.commitMaterialResources(stage,{isCurrent:()=>!signal.aborted&&comparison.active&&s.status==="ready"&&s.modelId===selection.modelId})){
      throw Error("Renderer rejected the staged texture.");
    }
    selection.lease=lease;
    selection.committed={itemId:selection.itemId,index:selection.index};
    selection.sourceKey=compareTextureSourceOptions(slot).key;
    return {dispose(){
      if(selection.lease!==lease)return;
      selection.lease=null;
      if(vp.disposed)return;
      try{vp.setMaterialTextures(new Map());vp.setTexture(null);}
      catch(error){
        selection.cleanupFailed=true;
        if(compareTextureCleanupFailures.length<64)compareTextureCleanupFailures.push({
          slot,texture:"pane textures",message:String(error?.message??error)});
        throw error;
      }
    }};
  },
  onChange:state=>{
    const ui=compareDom.slots[state.slot];if(!ui)return;
    ui.textureStatus.textContent=compareTextureStatusText(state.slot,state,compareTextureSelections[state.slot]);
  }
});
function selectCompareTexture(slot,value){
  const selection=compareTextureSelections[slot],s=comparison.slots[slot];
  const [itemId,indexText]=String(value||"").split("|");
  selection.itemId=itemId||"";selection.index=itemId?Number(indexText):-1;selection.modelId=s.modelId;selection.generation++;
  if(!itemId){
    compareTextureSlots.clear(slot,"Pane texture cleared.");
    // Clearing must discard the committed identity so a later failed selection
    // cannot resurrect the cleared option in the dropdown.
    selection.committed=null;selection.lease=null;selection.sourceKey="";
    renderCompareState(comparison.state());return;
  }
  const identity=compareTextureIdentity(slot);
  void compareTextureSlots.select(slot,identity).then(result=>{
    // A rejected selection keeps the previous GPU assignment; roll the DOM and
    // selection state back to that committed assignment while preserving the
    // visible rejection notice.
    if(result?.status&&result.status!=="complete"&&result.status!=="stale"){
      const committed=selection.committed;
      selection.itemId=committed?.itemId??"";selection.index=committed?.index??-1;
      if(comparison.active&&comparison.slots[slot].modelId===selection.modelId)renderCompareState(comparison.state());
    }
  });
}
comparison=new ComparisonController({
  createViewport:createCompareViewport,
  disposeViewport:disposeCompareViewport,
  getModel:compareModelById,
  listModels:compareLocalModels,
  applyAppearance:applyCompareAppearance,
  describeIdentity:item=>compareIdentity(item,{matches:item.sha256?matchCatalog(catalogEntries(),item.sha256):[]}),
  onAdmissionRejected:({reason,rejectedWire,stale})=>{
    if(stale)return;
    if(rejectedWire){
      $("wire").checked=false;
      if(viewport){viewport.wire=false;viewport.request();}
    }
    notice(reason,"warning");
  },
  onChange:renderCompareState,
  yieldTurn:()=>new Promise(resolve=>requestAnimationFrame(resolve))
});
function closeCompare({focus=true}={}){
  if(!comparison?.active)return false;
  for(const slot of COMPARE_SLOTS){
    compareTextureSlots.clear(slot,"Compare closed; pane texture cleared.");
    compareTextureSelections[slot].itemId="";compareTextureSelections[slot].index=-1;compareTextureSelections[slot].modelId="";compareTextureSelections[slot].committed=null;compareTextureSelections[slot].sourceKey="";
  }
  const closed=comparison.close();
  viewport?.request();
  if(focus)compareDom.toggle.focus({preventScroll:true});
  return closed;
}
// The Compare panel lives inside the preview workspace. Browse workspaces, the
// phone library and Studio all hide it, so bring the preview forward first. A
// session kept behind a browse workspace is shown again rather than closed.
compareDom.toggle.addEventListener("click",()=>{
  const narrow=window.matchMedia("(max-width: 600px)").matches;
  const visible=!studioMode&&!$("preview-panel").hidden&&
    (!narrow||document.querySelector(".workspace").dataset.mobilePanel==="preview");
  if(comparison.active&&visible){closeCompare();return;}
  if(studioMode)leaveStudio({history:"push",focus:false});
  if($("preview-panel").hidden)setLibraryTab("files",{restoreTimeline:true});
  focusPreview();
  if(!comparison.active)void comparison.open();
  compareDom.toggle.focus({preventScroll:true});
});
compareDom.sync.addEventListener("change",()=>comparison.setSync(compareDom.sync.checked));
compareDom.sharedScale.addEventListener("change",()=>comparison.setSharedScale(compareDom.sharedScale.checked));
compareDom.reset.addEventListener("click",()=>comparison.reset());
compareDom.exit.addEventListener("click",()=>closeCompare());
compareDom.panel.addEventListener("keydown",event=>{
  if(event.key==="Escape"){event.preventDefault();event.stopPropagation();closeCompare();}
});
for(const button of compareDom.panel.querySelectorAll("[data-visibility-preset]")){
  button.addEventListener("click",()=>comparison.applyVisibilityPreset(button.dataset.slot,button.dataset.visibilityPreset));
}
for(const slot of COMPARE_SLOTS){
  compareDom.slots[slot].select.addEventListener("change",event=>{void comparison.select(slot,event.currentTarget.value);});
  compareDom.slots[slot].mesh.addEventListener("change",event=>comparison.setMeshVisibility(slot,event.currentTarget.value));
  compareDom.slots[slot].textureSource.addEventListener("change",event=>selectCompareTexture(slot,event.currentTarget.value));
}
// Diagnostic budget override lets deterministic synthetic browser tests
// exercise the 128 MiB comparison cap without multi-hundred-megabyte fixtures.
window.__EIGETSU_COMPARE__={state:()=>comparison.state(),cameras:()=>comparison.debugCameraStates(),
  active:()=>comparison.active,sharedScale:()=>comparison.sharedScale,frame:()=>comparison.frame,
  budget:()=>comparison.geometryBudget,
  setBudget:bytes=>{comparison.geometryBudget=bytes;return comparison.geometryBudget;},
  textureState:slot=>compareTextureSlots.state(slot),
  textureBudget:()=>compareTextureSlots.budgetBytes,
  setTextureBudget:bytes=>{compareTextureSlots.budgetBytes=bytes;return compareTextureSlots.budgetBytes;},
  decodes:()=>compareTextureDecodeCount,
  cleanupFailures:()=>compareTextureCleanupFailures.slice()};

// ---- Deep links (Phase 4E, local-only fragment state) ----
// Hash fragments keep deep-link state on this device: unlike a query string,
// fragments are never sent to a server, and they do not trigger a document
// reload on navigation. No new DOM ids or persisted payloads are introduced.
const DEEP_LINK_DOMAINS=["shaders","groups","physics","bindings","sound"];
const DEEP_LINK_VIEWS=["files","folder","catalog","favorites","recent"];
const DEEP_LINK_TABS=["overview","model","textures","more"];
const DEEP_LINK_DISCLOSURES=new Set([
  "research-disclosure","texture-assignment","linked-textures-disclosure",
  "inspector-overview","file-info-section",
  ...RESEARCH_TABLES.map(table=>"standard-raw-"+table)
]);
let deepLinkReady=false,deepLinkActive=false,deepLinkApplying=false,deepLinkSuppress=false;
let deepLinkInitialHash=null,deepLinkInitialState=null;
// A loose local file has no shareable identity, so a hash without an asset does
// not mean "nothing selected". Record that state explicitly for Back/Forward.
const deepLinkHistoryState=()=>selected()?null:{eigetsuNoSelection:true};
// An asset opened without changing the hash makes that record stale.
function clearStaleNoSelection(){
  if(selected()&&history.state?.eigetsuNoSelection)try{history.replaceState(null,"",location.href);}catch{}
}
let deepLinkFamily=null,deepLinkDisclosure=null;
let deepLinkAppliedHash=null,deepLinkLastNotice="",deepLinkPendingAsset=null,deepLinkPendingView=false,deepLinkApplyErrors=0;
// The browse view to keep while a session is restored on a visit that started
// from a link. A link that still names an asset resolves its own view.
function takeDeepLinkBrowseView(){
  const pending=deepLinkPendingView;deepLinkPendingView=false;
  return pending&&libraryTab!=="files"&&!parseDeepLink(location.hash).asset?libraryTab:"files";
}

function studioEvidenceText(){
  if(studioActiveScene?.kind!=="approved-iori-scene/1")
    return "Invented unit boxes only. No Iori geometry or attachment coordinates are represented.";
  const plan=viewport?.studioSceneGroup?.appearance?.active?.plan;
  if(plan?.linked)return "Artist-authored local geometry (54 meshes per pose). "+plan.linked+" of "+plan.ranges.length+
    " map ranges bound from a pinned local map; unsupported or unmapped meshes keep their original colors. Approximate viewer preview only; no game fidelity claim.";
  return "Artist-authored local geometry (54 meshes per pose) only; the two approved JSON files contain no textures. Optional texture ranges require a separately pinned local map. Native mounting semantics and attachment identity remain unverified; no game fidelity claim.";
}
const noopStudioLinks={attach(){},stop(){},reset(){},availability(){},detach(){}};
studioLinks=PUBLIC_BUILD?noopStudioLinks:createStudioLinks({
  $,context:()=>({folder,folderGeneration,autoLinkEnabled,group:viewport?.studioSceneGroup,
    modelGeneration:studioModelGeneration,
    objects:studioObjectsGeneration===folderGeneration?studioObjects:null,
    indexComplete:studioObjectsGeneration===folderGeneration&&completeObjectIndexes.has(studioObjects)}),
  ensureIndex:async signal=>{
    const generation=folderGeneration;
    if(generation===studioObjectsGeneration&&completeObjectIndexes.has(studioObjects))return;
    const index=autoLinkGeneration===generation&&completeObjectIndexes.has(autoLinkIndex)
      ?autoLinkIndex:await buildObjectIndex(autoLinkToken,signal);
    if(!signal.aborted&&generation===folderGeneration&&completeObjectIndexes.has(index)){
      studioObjects=index;studioObjectsGeneration=generation;
    }
  },
  readEntry:readFolderEntryBytes,
  stage:(group,plan,signal)=>viewport.stageStudioAppearance(group,plan,signal,
    PRIVATE_REVIEW_PRESETS.some(p=>p.poseId===plan.poseId && p.map===plan.reviewedSha256)),
  refresh:()=>{if(studioMode){viewport?.request();syncStatusCounts();$("studio-evidence").textContent=studioEvidenceText();}}
});
function studioRouteEnabled(){
  if(PUBLIC_BUILD)return false;
  try{return new URL(location.href).searchParams.get("studio")==="1";}catch{return false;}
}
function writeStudioRoute(enabled,{replace=false}={}){
  if(PUBLIC_BUILD)return;
  try{
    const url=new URL(location.href);
    if(enabled)url.searchParams.set("studio","1");else url.searchParams.delete("studio");
    const next=url.pathname+url.search+url.hash;
    if(next===(location.pathname+location.search+location.hash))return;
    if(replace)history.replaceState(history.state,"",next);else history.pushState(history.state,"",next);
  }catch{}
}
function compareIsActive(){return !!comparison?.active;}
// Single writer for the workspace buttons, so exactly one is ever pressed.
function refreshPrimaryWorkspaceNav(){
  const active=studioMode?"studio":libraryTab==="folder"?"folder":libraryTab==="catalog"?"catalog":compareIsActive()?"compare":"preview";
  for(const [id,key] of [["folder-tab","folder"],["catalog-tab","catalog"],["preview-shortcut","preview"],["compare-toggle","compare"],["studio-toggle","studio"]]){
    const button=$(id);if(!button)continue;
    const selected=key===active;
    button.setAttribute("aria-pressed",String(selected));
    if(selected)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
  }
  $("viewer-workspace-label").textContent=
    {folder:"Game folder",catalog:"Catalog",preview:"Preview",compare:"Compare",studio:"Iori Mounting Studio"}[active];
}
function refreshStudioToggle(){
  const button=$("studio-toggle");
  if(button)button.title=compareIsActive()?"Close Compare and open the synthetic Iori Mounting Studio workspace":"Open the synthetic Iori Mounting Studio workspace";
  refreshPrimaryWorkspaceNav();
}
function attachStudioCanvas(){
  const canvas=$("model-canvas");if(!canvas)return;
  studioCanvasHome??=canvas.parentNode;
  if(!studioCanvasMarker)studioCanvasMarker=document.createComment("model-canvas-home");
  if(!studioCanvasMarker.isConnected)studioCanvasHome.insertBefore(studioCanvasMarker,canvas);
  // While Studio borrows #model-canvas, non-model preview handlers may still
  // write canvas.hidden. Remember the requested state, keep the DOM attribute
  // cleared for Studio, and restore the exact state on exit.
  studioCanvasDesiredHidden=canvas.hidden;
  Object.defineProperty(canvas,"hidden",{configurable:true,
    get:()=>false,
    set:value=>{studioCanvasDesiredHidden=!!value;canvas.removeAttribute("hidden");}
  });
  // Clear only the attribute: assigning canvas.hidden here would overwrite the
  // state just remembered and uncover the canvas on exit.
  canvas.removeAttribute("hidden");
  $("studio-viewport").append(canvas);
}
function restoreStudioCanvas(){
  const canvas=$("model-canvas");
  if(canvas&&studioCanvasMarker?.parentNode)studioCanvasMarker.parentNode.insertBefore(canvas,studioCanvasMarker.nextSibling);
  if(canvas&&studioCanvasDesiredHidden!==null&&Object.hasOwn(canvas,"hidden")){
    delete canvas.hidden;
    canvas.hidden=studioCanvasDesiredHidden;
  }
  studioCanvasDesiredHidden=null;
  viewport?.request();
}
function studioGroupLifecycle(){
  if(studioLifecycle)return studioLifecycle;
  studioCharmHost=createIoriCharmHost(ensureViewport(),scene=>studioCharmReviewed.get(scene)??null);
  studioLifecycle=new IoriSceneGroupLifecycle(studioCharmHost);
  return studioLifecycle;
}
function stopStudioCharmFrames(){if(studioCharmFrame)cancelAnimationFrame(studioCharmFrame);studioCharmFrame=0;studioCharmLastTime=null;}
function syncStudioCharmControls(){
  const current=studioMode?studioCharmHost?.current():null,supported=!!current?.state();
  $("studio-charm-sidecar").disabled=!studioMode||studioActiveScene?.kind!=="approved-iori-scene/1";
  const enabled=$("studio-charm-enabled"),pause=$("studio-charm-pause"),reset=$("studio-charm-reset"),kickX=$("studio-charm-kick-x"),kickZ=$("studio-charm-kick-z");
  if(!enabled)return;
  enabled.disabled=!supported;
  const active=supported&&enabled.checked;
  for(const control of [pause,reset,kickX,kickZ])control.disabled=!active;
  if(!supported){enabled.checked=false;$('studio-charm-label').textContent="No matching local attachment sidecar loaded.";}
  else $("studio-charm-label").textContent=current.label;
  if(pause)pause.textContent=current?.state()?.mode==="paused"?"Resume":"Pause";
}
function runStudioCharmFrame(time){
  studioCharmFrame=0;
  if(!studioMode||!$("studio-charm-enabled").checked)return;
  const motion=studioCharmHost?.current();
  if(!motion){stopStudioCharmFrames();syncStudioCharmControls();return;}
  if(motion.state()?.mode!=="running"){studioCharmLastTime=null;syncStudioCharmControls();return;}
  if(studioCharmLastTime!==null)motion.step(Math.max(0,(time-studioCharmLastTime)/1000));
  studioCharmLastTime=time;
  studioCharmFrame=requestAnimationFrame(runStudioCharmFrame);
}
function startStudioCharmFrames(){stopStudioCharmFrames();studioCharmFrame=requestAnimationFrame(runStudioCharmFrame);}
function offStudioCharm(){stopStudioCharmFrames();studioCharmHost?.current()?.setMode("off");}
function invalidateStudioCharm(){
  ++studioCharmGeneration;offStudioCharm();
  $("studio-charm-enabled").checked=false;$("studio-charm-sidecar").disabled=true;
  for(const id of ["studio-charm-enabled","studio-charm-pause","studio-charm-reset","studio-charm-kick-x","studio-charm-kick-z"])$(id).disabled=true;
}
function renderStudioCounts(scene,visibleIds){
  const visible=new Set(visibleIds);
  const count=parts=>parts.reduce((sum,part)=>({vertices:sum.vertices+part.geometry.positions.length/3,triangles:sum.triangles+part.geometry.indices.length/3}),{vertices:0,triangles:0});
  const total=count(scene.parts),shown=count(scene.parts.filter(part=>visible.has(part.id))),format=value=>new Intl.NumberFormat().format(value);
  const ranges=viewport?.studioSceneGroup?.appearance?.active?.plan.ranges??[];
  for(const r of ranges)if(visible.has(r.part)&&!r.visible){
    shown.vertices-=r.vertices;shown.triangles-=r.indices/3;
  }
  const counts=$("status-counts");
  counts.textContent="Studio total: "+format(total.vertices)+" vertices / "+format(total.triangles)+" triangles · visible: "+format(shown.vertices)+" vertices / "+format(shown.triangles)+" triangles";
}function renderStudioParts(scene,state){
  const list=$("studio-parts");list.replaceChildren();
  for(const part of scene.parts){
    const label=document.createElement("label");label.className="studio-part";
    const input=document.createElement("input");input.type="checkbox";input.checked=state.visiblePartIds.includes(part.id);input.dataset.studioPart=part.id;
    const text=document.createElement("span");text.textContent=part.label??(part.kind==="body"?"Abstract body box":"Detached prop box "+part.id.slice(-1).toUpperCase());
    input.addEventListener("change",async()=>{
      const result=await studioLifecycle?.setPartVisible(part.id,input.checked);
      if(!result?.ok)input.checked=!input.checked;
      else if(studioActiveScene===scene){
        studioVisibility.set(scene,result.state.visiblePartIds);
        renderStudioCounts(scene,result.state.visiblePartIds);
      }
    });
    label.append(input,text);list.append(label);
  }
}
async function showStudioPose(poseId,imported=undefined){
  if(!studioMode)return;
  ++studioImportGeneration;
  invalidateStudioCharm();
  studioLinks.stop();
  const poses=imported===undefined?approvedStudioScenes:imported?.poses;
  const token=++studioSceneGeneration,scene=poses?.find(p=>p.poseId===poseId)??createSyntheticIoriScene(poseId),approved=scene.kind==="approved-iori-scene/1";
  $("studio-status").textContent=approved?"Staging approved local geometry.":"Staging synthetic scene group.";
  const result=await studioGroupLifecycle().replace(scene);
  if(token!==studioSceneGeneration||!studioMode)return;
  if(!result.ok){studioLinks.availability();syncStudioCharmControls();$("studio-status").textContent="Studio scene could not be presented: "+result.reason;return false;}
  if(imported!==undefined){
    studioLinks.reset();
    approvedStudioScenes=poses??null;
    approvedStudioProfile=imported?{...imported.profile,selectedFileCount:imported.selectedFileCount}:null;
  }
  studioActiveScene=scene;
  ++studioModelGeneration;
  const visible=studioVisibility.get(scene);
  if(visible)for(const part of scene.parts)if(!visible.includes(part.id)){
    await studioLifecycle.setPartVisible(part.id,false);
    if(token!==studioSceneGeneration||!studioMode)return;
  }
  const state=studioLifecycle.getState();
  $("studio-pose-title").textContent=poseId==="pose-neutral"?"Neutral":"NP";
  const credit=poseId==="pose-neutral"?approvedStudioProfile?.neutralCredit:approvedStudioProfile?.npCredit;
  $("studio-pose-source").textContent=approved?"Approved local pose · "+(approvedStudioProfile?.version??"v1"):"Synthetic pose example";
  $("studio-loaded-state").textContent=approved?"Approved profile "+(approvedStudioProfile?.version??"v1")+" · "+(approvedStudioProfile?.selectedFileCount??2)+" local JSON files · Current pose: "+(poseId==="pose-neutral"?"Neutral":"NP"):"Synthetic example · Current pose: "+(poseId==="pose-neutral"?"Neutral":"NP");
  $("studio-current-credit").textContent=approved?"Current pose credit: "+credit:"Synthetic example · no artist geometry";
  $("studio-status").textContent=approved?"Approved local prototype preview. Approximate sizing; native mounting semantics unknown. Geometry remains in this browser session.":"Synthetic "+(poseId==="pose-neutral"?"Neutral":"NP")+" box scene — no game geometry or attachment evidence.";
  $("studio-eyebrow").textContent=approved?"Approved local preview · Model mode":"Synthetic workspace · Model preview";
  $("studio-scene-badge").textContent=approved?"Approved local prototype · Approximate sizing":"Synthetic boxes · Model view";
  $("studio-evidence").textContent=studioEvidenceText();
  $("studio-pose-note").textContent=approved?"Neutral and NP use the supplied pretransformed coordinates as authored. The unassigned charm stays separate.":"Pose labels switch invented box layouts. They carry no game pose or mounting evidence.";
  $("studio-use-synthetic").hidden=!approved;
  for(const choice of document.querySelectorAll("[data-studio-preset]"))choice.setAttribute("aria-pressed",String(choice.dataset.studioPreset===poseId));
  studioSelectedPoseId=poseId;
  renderStudioParts(scene,state);renderStudioCounts(scene,state.visiblePartIds);syncStudioCharmControls();
  void studioLinks.attach(scene,approvedStudioProfile?.version,viewport.studioSceneGroup);
  viewport?.request();return true;
}
const nativeIoriHost=()=>!PUBLIC_BUILD && NATIVE_IORI_CONFIG!==null && location.origin===NATIVE_IORI_CONFIG.origin && location.hostname==="127.0.0.1";
const nativeIoriModelSHA=NATIVE_IORI_CONFIG?.modelSha256??null;
const nativeIoriDigests=NATIVE_IORI_CONFIG?.digests??Object.freeze({});
let nativeIoriJob=0,nativeIoriAbort=null;
// Broadside NP reveals the hand and sheath that overlap from the ordinary bind-pose camera.
function frameNativeIori(pose){
  if(!viewport?.box||!nativeIoriActive)return;
  const np=pose==="np-v2",vp=viewport,b=vp.box,center=np?[-1.2,68.5,11.6]:[0,90.7,5.4];
  const aspect=Math.max(.01,(vp.canvas.clientWidth||1)/(vp.canvas.clientHeight||1));
  vp.yaw=np?2.22:.32;vp.pitch=np?.08:.09;
  vp.pan=center.map((x,i)=>(x-b.center[i])*b.scale);
  vp.distance=Math.max(.35,Math.min(35,(Math.max(np?143:187,(np?157:146)/aspect)/(.828*.85)+(np?26:22))*b.scale));
  vp.request();
}
async function openNativeIori(pose="neutral"){
  if(!nativeIoriHost())return false;
  if(!["neutral","np-v2"].includes(pose))return false;
  const pane=$("iori-native-panel"),status=$("iori-native-status"),seq=++nativeIoriJob;
  nativeIoriAbort?.abort();const abort=nativeIoriAbort=new AbortController();
  pane.hidden=false;status.textContent="Opening Iori from your game folder…";
  if(!folder.connected||folder.indexing||!folder.finished||!folder.complete){
    status.textContent="Connect your game folder and wait for indexing. No JSON import is needed.";
    if(!folder.connected)setLibraryTab("folder");return true;
  }
  const gen=folderGeneration;
  try{
    const candidates=folder.entries.filter(e=>e.ext==="g1m"&&(e.fileId||fileIdFromName(e.name))===NATIVE_IORI_CONFIG.modelId);
    if(candidates.length!==1)throw Error("Local Iori model is missing or ambiguous.");
    const entry=candidates[0],res=await fetch("/_private/iori/"+pose,{mode:"same-origin",cache:"no-store",redirect:"error",credentials:"omit",signal:abort.signal,headers:{"X-Eigetsu-Local-Pose":"1"}});
    const size=Number(res.headers.get("Content-Length"));if(!res.ok||!Number.isInteger(size)||size<=0||size>131072)throw Error("The installed pose was not found.");
    const bytes=new Uint8Array(await res.arrayBuffer());
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
    if(size!==bytes.length||hash!==nativeIoriDigests[pose])throw Error("Pose failed its byte check.");
    const data=JSON.parse(new TextDecoder().decode(bytes));
    if(data.schema!=="iori-local-joint-pose/1"||data.sourceSha256!==nativeIoriModelSHA||data.pose!==pose||data.jointCount!==467||!Array.isArray(data.rows)||data.rows.length>467)throw Error("Unexpected pose profile.");
    if(seq!==nativeIoriJob||gen!==folderGeneration)return true;
    if(previewModelItem?.folderKey!==entry.key||libraryTab!=="files")await openFolderEntry(entry,{save:false});
    if(seq!==nativeIoriJob||gen!==folderGeneration)return true;
    const item=previewModelItem,model=item?.data;
    if(item?.folderKey!==entry.key||item?.sha256?.toLowerCase()!==nativeIoriModelSHA||model?.skeleton?.joints?.length!==467)throw Error("The installed body does not match this pose.");
    const p=new Map();
    for(const r of data.rows){
      const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
      if(!Number.isInteger(r.joint)||r.joint<0||r.joint>=467||!Number.isInteger(r.globalId)||model.skeleton.mapping[r.globalId]!==r.joint||p.has(r.joint)||!vector(r.rotation,4)||!vector(r.translation,3)||!vector(r.scale,3))throw Error("Unexpected local bone identity or transform.");p.set(r.joint,r);
    }
    const resM=await fetch("/_private/iori/mounts",{mode:"same-origin",cache:"no-store",redirect:"error",credentials:"omit",signal:abort.signal,headers:{"X-Eigetsu-Local-Pose":"1"}});
    if(!resM.ok||Number(resM.headers.get("Content-Length"))!==NATIVE_IORI_CONFIG.mountSize)throw Error("Mount recipe missing.");
    const bytesM=new Uint8Array(await resM.arrayBuffer());
    if((await sha256Bytes(bytesM)).toLowerCase()!==NATIVE_IORI_CONFIG.mountSha256)throw Error("Mount recipe mismatch.");
    const live=()=>!abort.signal.aborted&&seq===nativeIoriJob&&gen===folderGeneration&&previewModelItem===item;
    const fromFolder=async(ext,id,sha)=>{
      if(!live())throw Error("View changed.");
      const entries=folder.entries.filter(e=>e.ext===ext&&(e.fileId||fileIdFromName(e.name))===id);
      if(entries.length!==1)throw Error("Local "+ext+" "+id+" missing or ambiguous.");
      const e=entries[0],n=e.descriptor?.raw??e.file?.size??e.size;
      if(!Number.isSafeInteger(n)||n<1||n>32*1024*1024)throw Error("Mount source size is invalid.");
      const b=await readFolderEntryBytes(e);if(!live()||b.byteLength!==n||(await sha256Bytes(b)).toLowerCase()!==sha)throw Error("Mount source changed.");return b;};
    const worlds=computeWorlds(model.skeleton.joints,p);
    const parts=await resolveMounts(JSON.parse(new TextDecoder().decode(bytesM)),pose,worlds,fromFolder,decodeBC7,live);
    const delta=worlds.map((w,i)=>multiply(w,viewport.invBind[i]));
    const reco=clothReconstruction(model,true),surfaces=reconstructedClothMeshes(reco);
    if(surfaces.length!==9)throw Error("Iori cloth surface set changed.");
    parts.cloth=surfaces.map(m=>{
      const r=reco.results.find(v=>v.mesh.index===m.sourceIndex);
      // Panel 35 has an independent NP sculpt; moving the unsmoothed panel
      // with its old parent was measurably worse than leaving it at rest.
      if(pose==="np-v2"&&m.sourceIndex===35)return null;
      const positions=applyClothFollow(m.sourceIndex,m.positions,r.parentLocal,delta);
      return {...m,positions,normals:computeNormals(positions,m.indices)};
    }).filter(Boolean);
    if(!live())return true;
    viewport.presentNativeMounts(parts);
    if(!viewport.setPose(p))throw Error("The native skeleton is unavailable.");
    const reframe=nativeIoriActive?.id!==pose;nativeIoriActive={item,generation:gen,pose:p,id:pose};if(reframe)frameNativeIori(pose);
    updateClothAnchoring();viewport.request();
    pane.hidden=false;status.textContent=(pose==="neutral"?"Neutral":"Blackbox NP")+" applied to Iori’s local skeleton. "+p.size+" joint overrides, 467 verified joints. 11 mounted parts from the game folder; all 11 textured. Hakama follows the legs; sculpted folds and strap fit are approximate.";
    for(const el of pane.querySelectorAll("[data-native-pose]"))el.setAttribute("aria-pressed",String(el.dataset.nativePose===pose));
  }catch(e){if(!abort.signal.aborted&&seq===nativeIoriJob)status.textContent="Pose not applied: "+e.message;}
  return true;
}
$("native-iori-frame")?.addEventListener("click",()=>{if(nativeIoriActive)frameNativeIori(nativeIoriActive.id);});
window.addEventListener("pagehide",()=>{++nativeIoriJob;nativeIoriAbort?.abort();});
if(!PUBLIC_BUILD)for(const el of document.querySelectorAll("[data-native-pose]"))el.addEventListener("click",()=>openNativeIori(el.dataset.nativePose));

function enterStudio({focus=true}={}){
  if(PUBLIC_BUILD)return false;
  if(nativeIoriHost()){void openNativeIori();return true;}
  if(compareIsActive()||libraryTab!=="files")return false;
  if(studioMode)return true;
  studioMode=true;
  const workspace=document.querySelector(".workspace");
  const stage=document.querySelector(".stage");
  studioMobilePanelBefore=workspace.dataset.mobilePanel;
  stage.dataset.studioMode="true";workspace.dataset.studioMode="true";
  $("studio-panel").hidden=false;$("studio-panel").scrollTop=0;
  try{ensureViewport();attachStudioCanvas();showStudioPose(studioSelectedPoseId);}
  catch(error){$("studio-status").textContent="Synthetic scene setup failed: "+(error?.message||"unknown error");}
  if(window.matchMedia("(max-width: 600px)").matches)workspace.dataset.mobilePanel="preview";
  refreshStudioToggle();syncMotionControls();
  if(focus)$("studio-title").focus({preventScroll:true});
  return true;
}
function leaveStudio({history="none",focus=true}={}){
  if(PUBLIC_BUILD){studioMode=false;return;}
  if(!studioMode){refreshStudioToggle();return;}
  invalidateStudioCharm();studioMode=false;
  document.querySelector(".stage").removeAttribute("data-studio-mode");
  document.querySelector(".workspace").removeAttribute("data-studio-mode");
  $("studio-panel").hidden=true;
  ++studioSceneGeneration;++studioImportGeneration;++studioModelGeneration;
  studioLinks.detach();studioObjects=null;studioObjectsGeneration=null;studioActiveScene=null;
  const closing=studioLifecycle;studioLifecycle=null;studioCharmHost=null;closing?.close();
  restoreStudioCanvas();syncStatusCounts();
  if(studioMobilePanelBefore!==null){document.querySelector(".workspace").dataset.mobilePanel=studioMobilePanelBefore;studioMobilePanelBefore=null;}
  refreshStudioToggle();
  syncMotionControls();if(history==="push"){writeStudioRoute(false);studioHistoryExitPending=true;}
  else if(history==="replace")writeStudioRoute(false,{replace:true});
  if(focus)$("asset-title").focus({preventScroll:true});
}
function syncStudioRoute(){
  if(PUBLIC_BUILD){
    if(studioMode)leaveStudio({focus:false});
    stripPublicStudioRoute();
    refreshStudioToggle();
    return;
  }
  refreshStudioToggle();
  if(!studioBootReady)return;
  if(!studioRouteEnabled()){if(studioMode)leaveStudio({focus:false});return;}
  if(libraryTab!=="files"){
    if(studioMode)leaveStudio({focus:false});
    notice("Iori Mounting Studio is available from the file preview. The current library view was kept.");
    return;
  }
  if(compareIsActive()){
    if(studioMode)leaveStudio({focus:false});
    notice("Exit Compare to open Iori Mounting Studio. Compare selections are unchanged.");
    return;
  }
  enterStudio();
}
if(!PUBLIC_BUILD){
$("studio-toggle").addEventListener("click",()=>{
  if(studioMode){leaveStudio({history:"push"});return;}
  // Studio borrows the preview canvas: leave Compare and any browse workspace
  // first, and record that preview as the history entry Back returns to.
  closeCompare({focus:false});
  if(libraryTab!=="files"){setLibraryTab("files",{restoreTimeline:true});pushDeepLink();}
  writeStudioRoute(true);
  if(!enterStudio())writeStudioRoute(false,{replace:true});
});
$("studio-return").addEventListener("click",()=>leaveStudio({history:"push"}));
for(const button of document.querySelectorAll("[data-studio-preset]"))button.addEventListener("click",()=>showStudioPose(button.dataset.studioPreset));
$("studio-approved-files").addEventListener("change",async event=>{
  const token=++studioImportGeneration,files=Array.from(event.target.files??[]);
  invalidateStudioCharm();
  event.target.value="";
  $("studio-status").textContent="Validating approved local JSON before scene allocation.";
  const imported=await importApprovedIoriFiles(files);
  if(token!==studioImportGeneration||!studioMode)return;
  if(!imported.ok){syncStudioCharmControls();$("studio-status").textContent="Local import rejected: "+imported.reason;return;}
  await showStudioPose("pose-neutral",imported);
});
// One-click private review: one local bundle file per pose. The bundle is
// untrusted until every component matches a private trusted pin; the pins
// come from configuration, never from the bundle. The folder permission flow
// is untouched: connecting the folder remains the only unavoidable step.
let studioOneClickPreset=null;
// File handles selected by this user live only in this tab. No persistence,
// new permission, upload, or trusted identity is inferred from a filename.
const studioBundleFiles=new Map();
const studioBundleNames=new Map([
  ["iori-private-review-neutral-v1.json","neutral"],
  ["iori-private-review-np-v2.json","np-v2"]
]);
for(const [buttonId,presetId] of [["studio-oneclick-neutral","neutral"],["studio-oneclick-np","np-v2"]]){
  $(buttonId).disabled=!PRIVATE_REVIEW_PRESETS.some(p=>p.id===presetId);
  $(buttonId).addEventListener("click",()=>{
    if(!studioMode||!PRIVATE_REVIEW_PRESETS.some(p=>p.id===presetId))return;
    if(studioBundleFiles.has(presetId)){void loadStudioPrivateFile(presetId,studioBundleFiles.get(presetId));return;}
    studioOneClickPreset=presetId;
    $("studio-oneclick-file").click();
  });
}
$("studio-oneclick-file").addEventListener("change",async event=>{
  const presetId=studioOneClickPreset,files=Array.from(event.target.files??[]);
  studioOneClickPreset=null;
  event.target.value="";
  if(!presetId||!files.length)return;
  if(files.length===1){await loadStudioPrivateFile(presetId,files[0]);return;}
  const candidates=new Map();
  for(const file of files){
    const id=studioBundleNames.get(file.name);
    if(files.length!==2||!id||candidates.has(id)||!file.size||file.size>PRIVATE_BUNDLE_LIMITS.file){
      $("studio-oneclick-status").textContent="Choose the two named local review bundles, or one bundle for this pose.";return;
    }
    candidates.set(id,file);
  }
  // Never trust the second file: it is validated through exactly the same
  // pinned importer when the other preset is first opened.
  for(const [id,file] of candidates)studioBundleFiles.set(id,file);
  await loadStudioPrivateFile(presetId,candidates.get(presetId));
});
async function loadStudioPrivateFile(presetId,file){
  const token=++studioImportGeneration;
  invalidateStudioCharm();
  const status=$("studio-oneclick-status");
  if(!presetId)return;
  if(!file?.size||file.size>PRIVATE_BUNDLE_LIMITS.file){
    status.textContent="One-click bundle rejected: select one local bundle file within the local size cap. Appearance unchanged.";
    return;
  }
  const folderReady=folder.connected===true&&folder.finished===true&&folder.complete===true&&!folder.indexing;
  if(!folderReady){
    status.textContent="One unavoidable step: connect the game folder in the Folder workspace, then press this one-click button again.";
    return;
  }
  if(!autoLinkEnabled){
    status.textContent="One unavoidable step: enable automatic texture linking in Preview, then press this one-click button again.";
    return;
  }
  status.textContent="Checking bundle bytes against private trusted pins…";
  let bundle;
  try{
    bundle=await parsePrivateReviewBundle(new Uint8Array(await file.arrayBuffer()),
      {presets:PRIVATE_REVIEW_PRESETS,expected:presetId});
  }catch(error){
    if(token!==studioImportGeneration||!studioMode)return;
    if(studioBundleFiles.get(presetId)===file)studioBundleFiles.delete(presetId);
    status.textContent="One-click bundle rejected ("+(error?.message||"invalid bundle")+
      "). Appearance unchanged.";
    return;
  }
  if(token!==studioImportGeneration||!studioMode)return;
  studioBundleFiles.set(presetId,file);
  status.textContent="Bundle verified against private pins. Importing the approved profile and linking the pinned candidate map…";
  const imported=await importApprovedIoriFiles(bundleImportFiles(bundle));
  if(token!==studioImportGeneration||!studioMode)return;
  if(!imported.ok){status.textContent="Local import rejected: "+imported.reason;return;}
  // showStudioPose takes one new import generation on entry. A later file
  // selection or pose change must never receive the previous completion.
  const displayedGeneration=token+1;
  const presented=await showStudioPose(bundle.preset.poseId,imported);
  if(!presented||!studioMode||displayedGeneration!==studioImportGeneration)return;
  const started=studioLinks.quickLoad(bundle.map,bundle.preset.map,outcome=>{
    if(displayedGeneration!==studioImportGeneration||!studioMode||studioActiveScene?.poseId!==bundle.preset.poseId)return;
    status.textContent=bundle.preset.label+": "+outcome;
  });
  status.textContent=started?"One-click review loading for "+bundle.preset.label+
    ". See the Model & textures status for the result."
    :"One-click review could not start; the Model & textures status shows why.";
}
$("studio-charm-sidecar").addEventListener("change",async event=>{
  const file=event.target.files?.[0],scene=studioActiveScene;event.target.value="";
  if(!studioMode||scene?.kind!=="approved-iori-scene/1"||!file)return;
  invalidateStudioCharm();
  const token=studioCharmGeneration,importToken=studioImportGeneration,sceneToken=studioSceneGeneration;
  $("studio-status").textContent="Validating local charm sidecar.";
  const imported=await readIoriCharmSidecar(file,scene);
  if(!studioMode||studioActiveScene!==scene||token!==studioCharmGeneration||
     importToken!==studioImportGeneration||sceneToken!==studioSceneGeneration)return;
  if(!imported.ok){
    const retained=!!studioCharmReviewed.get(scene);
    $("studio-status").textContent="Charm sidecar rejected: "+imported.reason+(retained?" Previous matching sidecar retained; motion is off.":"");
    syncStudioCharmControls();return;
  }
  const prior=studioCharmReviewed.get(scene);
  studioCharmReviewed.set(scene,imported.spec);
  const presented=await showStudioPose(scene.poseId);
  if(!studioMode||studioActiveScene!==scene||studioCharmGeneration!==token+1)return;
  if(!presented){
    if(prior)studioCharmReviewed.set(scene,prior);else studioCharmReviewed.delete(scene);
    return;
  }
  $("studio-status").textContent=studioCharmHost?.current()?.state()?
    "Matching local sidecar loaded for this pose. Charm motion remains off until you opt in.":
    "Matching local sidecar loaded, but this renderer could not enable charm motion.";
});
$("studio-charm-enabled").addEventListener("change",event=>{
  const motion=studioCharmHost?.current();
  if(!motion?.state()){event.currentTarget.checked=false;syncStudioCharmControls();return;}
  if(event.currentTarget.checked){motion.setMode("running");startStudioCharmFrames();}
  else offStudioCharm();
  syncStudioCharmControls();
});
$("studio-charm-pause").addEventListener("click",()=>{
  const motion=studioCharmHost?.current();if(!motion)return;
  if(motion.state()?.mode==="paused"){motion.setMode("running");startStudioCharmFrames();}
  else{motion.setMode("paused");stopStudioCharmFrames();}
  syncStudioCharmControls();
});
$("studio-charm-reset").addEventListener("click",()=>{studioCharmHost?.current()?.reset();});
$("studio-charm-kick-x").addEventListener("click",()=>{studioCharmHost?.current()?.kick(.6,0);});
$("studio-charm-kick-z").addEventListener("click",()=>{studioCharmHost?.current()?.kick(0,.6);});
$("studio-use-synthetic").addEventListener("click",()=>showStudioPose("pose-neutral",null));
document.addEventListener("click",event=>{
  if(!studioMode||!(event.target instanceof Element))return;
  if(event.target.closest("#library-list .asset-row, #folder-panel .asset-row, #open, #folder-tab, #catalog-tab, #files-tab"))
    leaveStudio({history:"replace",focus:false});
},true);
}

function cancelPendingNavigation(){
  ++navigationGeneration;
  if(folderOpening){
    folderOpening=false;++folderOpenToken;
    if(folderOpenStatus&&folder.status===folderOpenStatus.openingStatus){folder.status=folderOpenStatus.prior;folderStatus();}
    folderOpenStatus=null;
  }
  if(navigationLoadGeneration!==null&&navigationLoadGeneration===loadGeneration){
    ++loadGeneration;loading=false;navigationLoadGeneration=null;
  }
}

function parseDeepLink(raw){
  const state={active:false,mode:null,tab:null,view:null,domains:[],family:null,disclosure:null,
    folder:null,asset:null,catalog:null,errors:[]};
  const text=String(raw||"").replace(/^#/,"");
  if(!text)return state;
  let params;
  try{params=new URLSearchParams(text);}catch{state.errors.push("invalid URL");return state;}
  const single=(key,value,allowed,label)=>{
    if(!value){state.errors.push("invalid "+label+" (empty)");return null;}
    if(!allowed.includes(value)){state.errors.push("invalid "+label+" '"+value+"'");return null;}
    return value;
  };
  const keys=new Set(params.keys());
  state.active=[...keys].some(key=>["mode","tab","view","domain","family","disclosure","folder","asset","catalog"].includes(key));
  for(const [key,value] of params){
    switch(key){
      case "mode": state.mode=single(key,value,INSPECTOR_MODES,"mode");break;
      case "tab": state.tab=single(key,value,DEEP_LINK_TABS,"inspector tab");break;
      case "view": state.view=single(key,value,DEEP_LINK_VIEWS,"library view");break;
      case "folder": state.folder=value||null;break;
      case "asset": state.asset=value||null;break;
      case "catalog": state.catalog=value||null;break;
      case "family":
        state.family=single(key,value,RESEARCH_TABLES,"research family");break;
      case "disclosure":
        state.disclosure=single(key,value,[...DEEP_LINK_DISCLOSURES],"disclosure");break;
      case "domain":{
        const parts=value?value.split(","):[];
        for(const part of parts){
          if(!DEEP_LINK_DOMAINS.includes(part)){state.errors.push("invalid research domain '"+part+"'");continue;}
          if(!state.domains.includes(part))state.domains.push(part);
        }
        break;
      }
      default: state.errors.push("malformed URL parameter '"+key+"'");
    }
  }
  if(state.disclosure&&!$(state.disclosure))
    state.errors.push("unavailable disclosure '"+state.disclosure+"'");
  // A family belongs to one domain: an inconsistent domain is stale, not fatal.
  const familyDomain=state.family?$("research-"+state.family+"-head")?.closest(".research-domain"):null;
  if(state.family&&familyDomain&&state.domains.length&&!state.domains.includes(familyDomain.id.replace("research-","")))
    state.errors.push("stale domain for family '"+state.family+"'");
  return state;
}

function deepLinkAssetIdentity(item){
  if(!item)return null;
  if(item.demo)return "demo:"+item.id;
  const entry=item.folderKey?folderEntryForKey(item.folderKey):null;
  return folderDeepLinkIdentity(entry);
}

function deepLinkHash(){
  const params=new URLSearchParams();
  params.set("mode",inspectorMode);
  const tab=document.querySelector('.inspector-tabs [role="tab"][aria-selected="true"]')?.dataset.inspectorTab;
  if(tab&&tab!=="overview")params.set("tab",tab);
  if(libraryTab!=="files")params.set("view",libraryTab);
  if(libraryTab==="catalog"){
    const key=inventory?catalogSelectionKey(assetSelection,true):catalogSelectionKey(catalogEntries().find(e=>e.id===catalogSelection));
    if(key)params.set("catalog",key);
  }
  const domains=DEEP_LINK_DOMAINS.filter(domain=>$("research-"+domain)?.open);
  if(domains.length)params.set("domain",domains.join(","));
  if(deepLinkFamily&&RESEARCH_TABLES.includes(deepLinkFamily))params.set("family",deepLinkFamily);
  if(deepLinkDisclosure&&$(deepLinkDisclosure))params.set("disclosure",deepLinkDisclosure);
  if(folder.name)params.set("folder",folder.name);
  const asset=deepLinkAssetIdentity(selected());
  if(asset)params.set("asset",asset);
  return "#"+params.toString();
}

function pushDeepLink({replace=false}={}){
  if(!deepLinkReady||!deepLinkActive||deepLinkApplying||deepLinkSuppress)return;
  const next=deepLinkHash();
  if(location.hash===next){
    // Opening a loose file keeps the same hash, so correct this entry in place.
    clearStaleNoSelection();
    return;
  }
  try{
    // Give the initial plain visit a restorable state before adding navigation.
    if(deepLinkInitialHash!==null){
      if(!location.hash)history.replaceState(deepLinkInitialState,"",location.pathname+location.search+deepLinkInitialHash);
      deepLinkInitialHash=null;
    }
    deepLinkAppliedHash=next;
    const url=location.pathname+location.search+next;
    const coalesceStudioExit=studioHistoryExitPending;
    studioHistoryExitPending=false;
    const state=deepLinkHistoryState();
    if(replace||coalesceStudioExit)history.replaceState(state,"",url);
    else history.pushState(state,"",url);
  }catch{ /* History API can be unavailable in unusual local contexts. */ }
}

function deepLinkNotice(message){
  if(!message)return;
  deepLinkApplyErrors++;
  const key=location.hash+"|"+folderGeneration+"|"+folder.name+"|"+message;
  if(key===deepLinkLastNotice)return;
  deepLinkLastNotice=key;
  notice("Deep link: "+message,"error");
}

function clearDeepLinkNotice(){
  if(!$("notice").textContent.startsWith("Deep link:") &&
     !$("preview-notice").textContent.startsWith("Deep link:"))return;
  deepLinkLastNotice="";
  notice("");
}

function resolveDeepLinkAsset(state){
  const identity=state?.asset;
  if(!identity)return;
  deepLinkPendingAsset=identity;
  const currentIdentity=deepLinkAssetIdentity(selected());
  if(identity.startsWith("demo:")){
    const target=library.find(item=>item.demo&&item.id===identity.slice(5));
    if(!target){
      deepLinkNotice("asset '"+identity+"' is invalid or unavailable.");
      return;
    }
    const wasApplying=deepLinkApplying;deepLinkApplying=true;
    try{
      if(currentIdentity!==identity){current=target.id;textureIndex=0;surface="";}
      revealCurrent();
      setLibraryTab(state.view||"files");
      if(state.view&&state.view!=="files")show();
      else focusPreview();
      deepLinkPendingAsset=null;
    }finally{deepLinkApplying=wasApplying;}
    return;
  }
  if(!folder.finished){
    if(!folder.connected&&!folder.reconnecting&&!folder.indexing)
      deepLinkNotice("folder is not connected; asset '"+identity+"' is unavailable.");
    return;
  }
  // A folder constraint protects against links from another game folder.
  if(state.folder&&folder.name!==state.folder){
    deepLinkNotice("folder '"+state.folder+"' is not the opened folder; asset '"+identity+"' is unavailable.");
    return;
  }
  if(currentIdentity===identity){deepLinkPendingAsset=null;return;}
  const entry=resolveFolderDeepLink(folder.entries,identity);
  if(!entry){
    deepLinkNotice(folder.connected?
      "asset '"+identity+"' is unavailable in this folder.":
      "folder is not connected; asset '"+identity+"' is unavailable.");
    return;
  }
  // The deep-linked asset wins over the remembered session; open it through
  // the same folder-entry path a click uses, never by writing IDB directly.
  sessionRestoreFor=folder.name;
  const token=navigationGeneration,hash=location.hash;
  const navigation={view:state.view??"files",live:()=>token===navigationGeneration&&location.hash===hash};
  return openFolderEntry(entry,{save:false,navigation}).then(()=>{if(navigation.live())showDeepLinkErrors(state);});
}

function showDeepLinkErrors(state){
  if(state?.errors?.length)deepLinkNotice(state.errors.join("; ")+".");
}

function applyDeepLink({fromHistory=false}={}){
  if(!deepLinkReady)return;
  const hash=location.hash;
  if(!fromHistory&&hash===deepLinkAppliedHash)return;
  cancelCatalogOpen();cancelPendingNavigation();
  deepLinkAppliedHash=hash;
  deepLinkApplyErrors=0;
  const state=parseDeepLink(hash);
  deepLinkActive=state.active;
  deepLinkPendingAsset=null;
  deepLinkPendingView=state.active&&(!!state.asset||(state.view??"files")!=="files");
  if(!state.active){clearDeepLinkNotice();syncStudioRoute();return;}
  deepLinkApplying=true;
  try{
    if(state.view==="catalog"&&state.catalog){
      if(inventory){
        const asset=inventory.entries.find(e=>catalogSelectionKey(e,true)===state.catalog);
        if(asset){assetSelection=asset;restoredCatalogSelection=true;resetCatalogFilters();$("search").value="";}
      }else{
        const entry=catalogEntries().find(e=>catalogSelectionKey(e)===state.catalog);
        if(entry){catalogSelection=entry.id;$("search").value="";}
      }
    }
    setInspectorMode(state.mode||readInspectorMode(),{save:false});
    if(fromHistory&&!state.asset&&selected()&&history.state?.eigetsuNoSelection){
      current="";textureIndex=0;surface="";show();
    }
    if((state.view??"files")!==libraryTab)setLibraryTab(state.view??"files");
    else if(state.view==="catalog"&&state.catalog)listCatalog();
    inspectorTabSelect?.(state.tab||"overview");
    const head=state.family?$("research-"+state.family+"-head"):null;
    const activeDomain=head?.closest(".research-domain")?.id??"research-"+state.domains[0];
    for(const domain of DEEP_LINK_DOMAINS){
      const el=$("research-"+domain);
      if(el)el.open=el.id===activeDomain;
    }
    deepLinkFamily=state.family;
    deepLinkDisclosure=state.disclosure;
    if(head){
      head.scrollIntoView?.({block:"center"});
      if(!head.hasAttribute("tabindex"))head.setAttribute("tabindex","-1");
      head.focus?.({preventScroll:true});
    }
    if(state.disclosure){
      const el=$(state.disclosure);
      if(el){
        const panel=el.closest('[role="tabpanel"]');
        if(panel)inspectorTabSelect?.(panel.id.replace("inspector-panel-",""));
        if("open" in el)el.open=true;
        for(let fold=el.parentElement?.closest("details");fold;fold=fold.parentElement?.closest("details"))fold.open=true;
        el.scrollIntoView?.({block:"start"});
      }
    }
    if(state.asset)Promise.resolve(resolveDeepLinkAsset(state)).then(()=>syncStudioRoute());
    showDeepLinkErrors(state);
    if(!deepLinkApplyErrors)clearDeepLinkNotice();
  }finally{
    // <details> toggle events from this state application arrive as a later
    // task; release the guard only after they pass so history is not polluted.
    setTimeout(()=>{deepLinkApplying=false;},0);
  }
  syncStudioRoute();
}

async function onFolderReady(){
  deepLinkSuppress=true;
  try{
    await restoreSession();
    meshGroupViews.get(previewModelItem)?.resumeFolder?.();
    if(deepLinkPendingAsset){
      if(!folder.connected)
        deepLinkNotice("folder is not connected; asset '"+deepLinkPendingAsset+"' is unavailable.");
      else await resolveDeepLinkAsset(parseDeepLink(location.hash));
    }
  }finally{deepLinkSuppress=false;}
  clearStaleNoSelection();
  studioBootReady=true;
  syncStudioRoute();
}

function setupDeepLinks(){
  deepLinkReady=true;
  // User input owns navigation from this point, including clicks on another row.
  for(const type of ["click","keydown","input"])
    document.addEventListener(type,()=>{studioHistoryExitPending=false;cancelCatalogOpen();cancelPendingNavigation();},true);
  window.addEventListener("popstate",()=>applyDeepLink({fromHistory:true}));
  window.addEventListener("hashchange",()=>applyDeepLink({fromHistory:true}));
  // Event delegation observes existing UI actions without altering their
  // handlers, so every deep-link push reflects real user interaction.
  document.addEventListener("click",event=>{
    if(deepLinkApplying||!deepLinkReady)return;
    const target=event.target;
    if(!(target instanceof Element))return;
    const disclosure=target.closest(".raw-disclosure, #research-disclosure, #linked-textures-disclosure");
    if(target.closest("summary")&&disclosure){
      deepLinkDisclosure=disclosure.id;deepLinkFamily=null;
    }else if(target.closest(".research-domain summary")){
      deepLinkDisclosure=null;deepLinkFamily=null;
    }else if(target.closest(".research-backlink")){
      deepLinkDisclosure=target.closest(".research-backlink").dataset.standardTarget||null;
      deepLinkFamily=null;
    }else if(target.closest(".research-related-link, .stage-research-link")){
      deepLinkFamily=target.closest(".research-related-link, .stage-research-link").dataset.researchFamily||null;
      deepLinkDisclosure=null;
    }else if(target.closest(".research-crosslink, [role=tab], #mode-standard, #mode-research, #files-tab, #folder-tab, #catalog-tab, #favorites-tab, #recent-tab")){
      deepLinkDisclosure=null;deepLinkFamily=null;
    }
    pushDeepLink();
  });
  document.addEventListener("keydown",event=>{
    if(deepLinkApplying||!(event.target instanceof Element))return;
    if(event.target.closest('[role="tab"], #mode-switch')){
      pushDeepLink();
    }
  });
  applyDeepLink({fromHistory:true});
  if(!location.hash){
    deepLinkInitialHash=deepLinkHash();deepLinkInitialState=deepLinkHistoryState();
    deepLinkActive=true;
  }
}
setupDeepLinks();
