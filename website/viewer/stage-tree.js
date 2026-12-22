// SPDX-License-Identifier: GPL-3.0-only
// Stage scene tree for kidsobjdb object databases.
//
// Named objects (WorldPQ C4B9B28D records carrying an obj-* name) are grouped
// by the sNNN token in their name and each object's asset families are
// resolved along the established id-space chain:
//   obj-* name -> model object hash (0B6E1578) -> Model record (D40B3C8F)
//   Model -> G1M file id (8AB68B3F) and G1CO collision (1E9DEBBD)
//   Model -> Textures render state (F92C5190) -> KTID bind table (7A1E1EF8)
//   KTID -> texture object -> G1T file id (6C7321D2, resolved by app.js)
// G1E and G1EM are referenced from Effect records (96D20025 / 8D69C872), but
// nothing established joins a stage object to an Effect record, so those rows
// stay Unknown instead of being guessed.
//
// The named record's own TRS is identity (Verified); per-instance placement is
// carried by RDOK records and shown by the inferred placement overlay in
// app.js (fields Verified, composition Hypothesis, absolute-vs-relative Unknown).
//
// Evidence labels follow the object inspector's contract:
//   Verified           = directly counted or observed from the corpus/source
//   Strongly supported = consistent evidence, interpretation not proven
//   partial            = the hop resolves for a measured fraction only
//   Unknown            = no reliable identification

export const STAGE_MODEL_OBJECT = 0x0B6E1578; // DisplaysetObjectNameHash
export const STAGE_MODEL_TYPE = 0xD40B3C8F; // Model
export const STAGE_TEXTURES_STATE = 0xF92C5190; // TexturesRenderStateObjectHash
export const STAGE_BIND_TABLE = 0x7A1E1EF8; // TextureBindTableCSVFileResourceHash
export const STAGE_MAX_MODELS = 4;
export const STAGE_MAX_VALUES = 8;

const STAGE_TOKEN = /(?:^|-)s(\d{3})(?=-|$)/i;

// The stage token from an obj-* name, or null. Case-insensitive because the
// corpus mixes "obj-s510-..." and "obj-gim-S507-..."; the token is normalised
// to lowercase so S507 and s507 group together.
export function stageToken(name) {
  if (typeof name !== "string") return null;
  const match = STAGE_TOKEN.exec(name);
  return match ? "s" + match[1] : null;
}

function byName(a, b) {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : a.object - b.object;
}

// Group name-table entries [{object, name}] by stage token. Objects without a
// token stay listed separately; nothing is dropped. 3,135 of the 5,128 corpus
// name entries carry no token, so the ungrouped list is not an edge case.
export function groupObjectsByStage(entries = []) {
  const stages = new Map(), unstaged = [];
  for (const entry of entries) {
    const object = entry.object >>> 0;
    const name = typeof entry.name === "string" ? entry.name : "";
    const stage = stageToken(name);
    if (stage === null) { unstaged.push({object, name}); continue; }
    const list = stages.get(stage);
    if (list) list.push({object, name});
    else stages.set(stage, [{object, name}]);
  }
  const ordered = [...stages.entries()].sort(([a], [b]) => a < b ? -1 : 1)
    .map(([stage, objects]) => ({stage, objects: objects.sort(byName)}));
  return {stages: ordered, unstaged: unstaged.sort(byName),
    named: entries.length, tokened: entries.length - unstaged.length};
}

// Asset families reachable from a stage object. The property ids and their
// public names are from the kidsobjdb grammar report (External attribution for
// the names); the coverage rates are Verified counts of the corpus scan.
export const STAGE_ASSET_FAMILIES = Object.freeze([
  Object.freeze({family: "g1m", label: "G1M model file", property: 0x8AB68B3F,
    propertyName: "KTGLModelDataResourceHash", ext: "g1m", evidence: "Verified",
    rate: "100% of G1M file ids referenced"}),
  Object.freeze({family: "g1co", label: "G1CO collision", property: 0x1E9DEBBD,
    propertyName: "G1COCollisionResourceNameHash", ext: "g1co", evidence: "Verified",
    rate: "100% of G1CO file ids referenced"}),
  Object.freeze({family: "g1t", label: "G1T texture", property: 0x6C7321D2,
    propertyName: "KTGLTexContextResourceHash", ext: "g1t", evidence: "partial",
    rate: "99.8% of G1T file ids referenced; KTID slots 48.0% unique"}),
  Object.freeze({family: "g1e", label: "G1E effect", property: 0x96D20025,
    propertyName: "KTGLEffectDataResourceHash", ext: "g1e", evidence: "Unknown",
    rate: null}),
  Object.freeze({family: "g1em", label: "G1EM effect mesh", property: 0x8D69C872,
    propertyName: "KTGLEffectMeshDataResourceHash", ext: "g1em", evidence: "Unknown",
    rate: null})
]);
const FAMILY_BY_NAME = new Map(STAGE_ASSET_FAMILIES.map(family => [family.family, family]));
export function stageFamily(name) {
  return FAMILY_BY_NAME.get(name) ?? null;
}

// The view's evidence statement. Every claim keeps its label.
export const STAGE_EVIDENCE = Object.freeze({
  grouping: Object.freeze({evidence: "Strongly supported",
    text: "stage grouping from the sNNN token in obj-* names (41 stage ids in the extraction)"}),
  references: Object.freeze({evidence: "Verified",
    text: "asset references are object-database properties (G1M/G1CO 100% of file ids, G1T 99.8% at file level)"}),
  transforms: Object.freeze({evidence: "Hypothesis",
    text: "instance placement from RDOK WorldPosition/WorldQuaternion/WorldScale (fields Verified, T*R*S composition Hypothesis, parent-relative vs absolute Unknown)"})
});
export function stageEvidenceText() {
  return "Stage grouping: " + STAGE_EVIDENCE.grouping.evidence + " - " + STAGE_EVIDENCE.grouping.text + ". " +
    "Asset references: " + STAGE_EVIDENCE.references.evidence + " - " + STAGE_EVIDENCE.references.text + ". " +
    "Transforms: " + STAGE_EVIDENCE.transforms.evidence + " - " + STAGE_EVIDENCE.transforms.text + ".";
}

// Property ids the stage view decodes for one record: the name -> model
// chain plus every family the Model and Textures records can carry.
export function stageDecodeProperties() {
  return [STAGE_MODEL_OBJECT, ...STAGE_ASSET_FAMILIES.map(family => family.property),
    STAGE_TEXTURES_STATE, STAGE_BIND_TABLE];
}

function uniqueValues(values) {
  const seen = new Set(), out = [];
  for (const value of values ?? []) {
    const id = value >>> 0;
    if (!seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

// First G1M file id reachable from a named record through its model object.
export function stageModelFileId(namedProperties, objectsByHash, {maxModels = STAGE_MAX_MODELS} = {}) {
  const modelHashes = uniqueValues(namedProperties?.get?.(STAGE_MODEL_OBJECT) ?? []).slice(0, maxModels);
  for (const modelHash of modelHashes) {
    for (const entry of objectsByHash?.get?.(modelHash) ?? []) {
      if (entry.type !== STAGE_MODEL_TYPE) continue;
      const values = entry.props?.get?.(FAMILY_BY_NAME.get("g1m").property) ?? [];
      if (values.length) return values[0] >>> 0;
    }
  }
  return null;
}

function assetText(assets, id) {
  if (!assets) return "game folder not connected";
  const entry = assets.get(id >>> 0);
  if (!entry) return "not in the opened folder";
  return entry.name ?? entry.path ?? ("0x" + (id >>> 0).toString(16).padStart(8, "0") + "." + (entry.ext ?? "file"));
}

// Reference rows for one selected stage object.
//   namedProperties  Map property id -> decoded values of the name record
//   objectsByHash    Map-like object id -> [{type, props: Map}] (object index)
//   assets           Map file id -> {ext, name} of the opened folder, or null
//   g1tIds           resolved G1T file ids from the KTID chain, or null when
//                    the chain was not resolved (folder closed)
//   g1tMissing       per-hop reasons from the texture resolution
export function stageObjectRows({name = null, object = null, namedProperties = null,
  objectsByHash = null, assets = null, g1tIds = null, g1tMissing = [],
  maxModels = STAGE_MAX_MODELS, maxValues = STAGE_MAX_VALUES} = {}) {
  const rows = [];
  const add = row => rows.push(row);
  add({kind: "name", family: "name", label: "obj-* name", value: name, object,
    evidence: "Strongly supported", rate: "name table C69EB271 / C4B9B28D"});
  const modelHashes = uniqueValues(namedProperties?.get?.(STAGE_MODEL_OBJECT) ?? []).slice(0, maxModels);
  if (!modelHashes.length)
    add({kind: "model", family: "model", label: "Model object", value: null,
      evidence: "Unknown", note: "The name record carries no model object hash (0B6E1578)."});
  for (const modelHash of modelHashes) {
    add({kind: "model", family: "model", label: "Model object", value: modelHash,
      evidence: "Strongly supported", rate: "obj-* name -> model object hash (character-names hunt)"});
    const models = (objectsByHash?.get?.(modelHash) ?? []).filter(entry => entry.type === STAGE_MODEL_TYPE);
    if (!models.length) {
      add({kind: "model", family: "model-record", label: "Model record", value: modelHash,
        evidence: "Unknown", note: "No Model (D40B3C8F) record for this hash in the loaded object index."});
      continue;
    }
    const model = models[0];
    for (const family of ["g1m", "g1co"]) {
      const definition = FAMILY_BY_NAME.get(family);
      const values = uniqueValues(model.props?.get?.(definition.property) ?? []).slice(0, maxValues);
      if (!values.length) {
        add({kind: "family", family, label: definition.label, value: null,
          evidence: "Unknown", note: "No " + definition.propertyName + " value on the Model record."});
        continue;
      }
      for (const value of values)
        add({kind: "family", family, label: definition.label, property: definition.property,
          propertyName: definition.propertyName, value, resolution: assetText(assets, value),
          evidence: definition.evidence, rate: definition.rate});
    }
    const textures = uniqueValues(model.props?.get?.(STAGE_TEXTURES_STATE) ?? []).slice(0, maxValues);
    if (!textures.length)
      add({kind: "textures", family: "textures", label: "Textures render state", value: null,
        evidence: "Unknown", note: "The Model record has no Textures render-state reference (F92C5190)."});
    for (const texturesHash of textures) {
      add({kind: "textures", family: "textures", label: "Textures render state", value: texturesHash,
        evidence: "Strongly supported", rate: "F92C5190 -> Textures object"});
      const textureEntries = objectsByHash?.get?.(texturesHash) ?? [];
      const ktidIds = uniqueValues(textureEntries.flatMap(entry => entry.props?.get?.(STAGE_BIND_TABLE) ?? []));
      if (!ktidIds.length) {
        add({kind: "ktid", family: "ktid", label: "KTID bind table", value: null,
          evidence: "Unknown", note: "Textures object not found or it has no bind-table reference."});
        continue;
      }
      for (const ktidId of ktidIds.slice(0, maxValues))
        add({kind: "ktid", family: "ktid", label: "KTID bind table", value: ktidId,
          evidence: "Verified", rate: "KTID object ids are IDOK ids 99.85%"});
    }
  }
  const g1t = FAMILY_BY_NAME.get("g1t");
  if (g1tIds === null) {
    add({kind: "family", family: "g1t", label: g1t.label, value: null, evidence: "Unknown",
      note: g1tMissing.length ? g1tMissing.slice(0, 3).join(" ")
        : "Open the game folder to resolve the KTID texture chain."});
  } else {
    const ids = uniqueValues(g1tIds);
    if (!ids.length)
      add({kind: "family", family: "g1t", label: g1t.label, value: null, evidence: "Unknown",
        note: g1tMissing.length ? g1tMissing.slice(0, 3).join(" ") : "The texture chain resolved no G1T file."});
    for (const value of ids.slice(0, maxValues))
      add({kind: "family", family: "g1t", label: g1t.label, property: g1t.property,
        propertyName: g1t.propertyName, value, resolution: assetText(assets, value),
        evidence: g1t.evidence, rate: g1t.rate});
  }
  for (const family of ["g1e", "g1em"]) {
    const definition = FAMILY_BY_NAME.get(family);
    add({kind: "family", family, label: definition.label, value: null,
      property: definition.property, propertyName: definition.propertyName,
      evidence: "Unknown",
      note: "No established link from stage objects to Effect records; Effect records reference 100% of " +
        (family === "g1e" ? "G1E" : "G1EM") + " file ids via " + definition.propertyName + "."});
  }
  return rows;
}
