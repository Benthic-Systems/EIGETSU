// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for the little-endian PC G1S shader-set container
// and its metadata graph.
//
// Container layout (verified over 52,056 files in the FateSR extraction; see
// verification/g1s-format-survey-2026-12-20.md and
// verification/g1s-metadata-graph-2026-12-20.md): magic _S2G at 0, ASCII
// version at 4 ("3000"/"4000"/"5000"), u32 file size at 8, u16 language at
// 0x0C, u16 shader-library version at 0x0E, a zero-padded 32-byte set name at
// 0x10, a 4-char shader version at 0x30, 33 u32 header fields from 0x34,
// the metadata graph from 0xB8, u32 first-DXBC offset at 0xB0 and u32 total
// DXBC bytes at 0xB4 (first + total = file size). The payload is a contiguous
// sequence of DXBC containers ending exactly at EOF, parsed by dxbc.js.
//
// Metadata graph (same source; entry size 20 in v5000, 16 in v3000/v4000):
//   index table at nIndexTableOffset, entryCount = product of the settings
//     counts (each floored at 1) x nPassNum:
//     {i16 vsIndex, i16 psIndex, u32 samplerTableOffset, i16 hsIndex,
//      i16 dsIndex, i16 gsIndex, i16 csIndex, [v5000] i16 unknown x2}
//   shader tables: VS nVS x {u32 relativeOffset, u32 size} at
//     nVSOffsetTableOffset, PS at nPSOffsetTableOffset, then HS pairs, DS
//     pairs (GS/CS order is Unknown);
//   sampler table: {u16 count, u16 unknown, count x {i16 usage,
//     i16 alphaUsage, i16 samplerRegister, i16 texCoordSet,
//     u32 nameOffset}}.
// The settings-record contents and the pre-table descriptor block remain
// partly Unknown; the decoder keeps raw values instead of inventing meanings.
// Problems in the metadata graph are collected in graph.issues so the DXBC
// region stays listable; they are not thrown.

import {parseDxbcBlob, estimateDxbcProgramBytes} from "./dxbc.js";

const MAGIC = "_S2G";
const HEADER = 0xb8;
const METADATA_START = 0x30;
const NAME_LENGTH = 32;
const FIELD_START = 0x34;
// The surveyed corpus tops out at 2,448 blobs in one file; keep slack.
const MAX_BLOBS = 4096;
const MIN_METADATA_STRING = 4;
const MAX_METADATA_STRING = 128;
const MAX_METADATA_STRINGS = 256;
const MAX_INDEX_ENTRIES = 65536;
const MAX_SAMPLER_TABLES = 4096;
const MAX_SAMPLER_RECORDS = 1024;
const MAX_TOTAL_SAMPLER_RECORDS = 65536;

// Header field block 0x34..0xB8, in file order (names from the public
// G1Viewer header schema; offsets and counts re-validated against FSR files).
const HEADER_FIELDS = [
  "nProfileVS", "nProfilePS", "nPassNum", "nOptionalStateFlagsLo", "nOptionalStateFlagsHi",
  "nSceneSettingNum", "nInstancingSettingNum", "nSkinningSettingNum", "nMaterialSettingNum",
  "nTextureBlendSettingNum", "nMRTSettingNum", "nOptionSettingNum", "nOptionDataSize",
  "nVertexShaderNum", "nPixelShaderNum", "nAccessoryNum", "nShaderNameOffset",
  "nSceneSettingOffset", "nInstancingSettingOffset", "nSkinningSettingOffset",
  "nMaterialSettingOffset", "nTextureBlendSettingOffset", "nMRTSettingOffset",
  "nOptionSettingOffset", "nIndexTableOffset", "nVSOffsetTableOffset", "nPSOffsetTableOffset",
  "nAccessoryTableOffset", "nUserDataOffset", "nUserDataSize", "nAnnotationOffset",
  "nShaderProgramOffset", "nShaderProgramTotalSize"
];

// The settings grid, in header order. recordSize is the verified fixed record
// size of each settings table (null where a table has no verified record size).
const GRID = [
  ["nSceneSettingNum", "Scene", 48],
  ["nInstancingSettingNum", "Instancing", null],
  ["nSkinningSettingNum", "Skinning", 16],
  ["nMaterialSettingNum", "Material", 8],
  ["nTextureBlendSettingNum", "Texture blend", 40],
  ["nMRTSettingNum", "MRT", 4],
  ["nOptionSettingNum", "Option", 4],
  ["nPassNum", "Pass", null]
];

// Engine texture-usage enum shared by G1S sampler records and G1M texture
// stages. Values not in the table are shown as Unknown.
const TEXTURE_USAGE_NAMES = {
  0: "NONE", 1: "ALBEDO", 2: "SPECULARMAP", 3: "NORMALMAP", 4: "ALPHASPECULARMAP",
  5: "OCCLUSIONMAP", 6: "ENVIRONMENTMAP", 7: "PATTERNMAP", 8: "HEIGHTMAP",
  9: "ENVIRONMENT_MASKMAP", 10: "WATERDROP_NORMALMAP", 11: "ALPHASPECULAROCC",
  12: "SPECULARDECAY", 13: "TONEMAP", 14: "INVERSE_TONEMAP", 15: "EXPOSURE",
  16: "RAMP", 17: "LIGHTMAP", 18: "DITHER_MATRIX", 19: "EMISSIVEMAP",
  20: "SPHERICAL_HARMONICS", 21: "NORMALMAP2", 22: "KIDS_PRELIGHTMAP1",
  23: "KIDS_PRELIGHTMAP2", 24: "KIDS_DETAIL_NORMALMAP", 25: "GLOSSINESSMAP",
  26: "AMBIENT_DIFFUSEMAP", 27: "AMBIENT_SPECULARMAP", 28: "SSS_TRANSMITMAP",
  29: "COLOR_CONTROLMAP", 30: "MULTIMAP_ARRAY", 31: "MULTI_PATTERNMAP",
  32: "IES_LIGHTPROFILE", 33: "SUB_SHADOWMAP", 34: "SCENE", 35: "DEPTH",
  36: "RAMP_ADDITIONAL_MASK", 37: "HAIRHIGHLIGHT", 38: "SSS_TRANSMITTANCE",
  39: "SHADOW_MASKMAP", 40: "LPV", 41: "REFRACTION_PARAM_ADJUSTMENTMAP",
  42: "LOCAL_AMBIENT_SPECULARMAP", 43: "MULTIMAP_ALBEDOMAP",
  44: "MULTIMAP_NORMALMAP", 45: "RAMP_HAIRHIGHLIGHT", 46: "SUB_POINTLIGHT_SHADOWMAP",
  47: "DIRT_MASKMAP", 48: "DISPLACEMENT", 49: "MULTIMAP_MASKMAP", 50: "DIRT_ARRAY",
  51: "SUB_SPOTLIGHT_SHADOWMAP", 52: "VOLUMETRICFOG", 53: "METALNESSMAP",
  54: "GGX_LUT", 55: "LAYER_THICKNESS", 56: "ALBEDO_RETOUCH_MAP",
  57: "SPHERE_NORMAL_MASKMAP", 58: "CAUSTICS", 59: "ROUGHNESSMAP",
  60: "ILLUSTRATION_GLOBAL_MASKMAP", 61: "OUTLINE_PARAMETER", 62: "SSS_STRENGTHMAP",
  63: "SDF", 64: "GLOBAL_SDF", 65: "AUTO_HDR_SCALE_EXPOSURE",
  66: "RAMP_LIGHTING_MASKMAP", 67: "LIGHTMAP2", 68: "RAMP_PARAMINDEXMAP",
  69: "DARKMAP", 70: "OCCLUSION_RETOUCH_MASKMAP", 71: "OIL_FILM_MASKMAP",
  72: "UVOFFSETMAP", 73: "ALBEDOEMISSIVE_NOISEMAP", 74: "HEIGHTFOG_MASKMAP",
  75: "DEPTH_PREPASSED", 76: "RESERVED_NUM", 128: "SHADER0", 129: "SHADER1",
  130: "SHADER2", 131: "SHADER3", 132: "SHADER4", 133: "SHADER5", 134: "SHADER6",
  135: "SHADER7", 136: "SHADER_END"
};

export function textureUsageName(usage) {
  return TEXTURE_USAGE_NAMES[usage] ?? "Unknown";
}

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1S binary range.");
  }
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }
function i16(v, at, end) { span(v, at, 2, end); return v.getInt16(at, true); }
function tag(v, at, end) {
  span(v, at, 4, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
const hex = n => "0x" + n.toString(16);

function readVersion(v) {
  let version = "";
  for (let i = 0; i < 4; i++) {
    const b = v.getUint8(4 + i);
    if (b < 0x30 || b > 0x39) throw new Error("Invalid G1S version.");
    version += String.fromCharCode(b);
  }
  return version;
}

function readName(v) {
  let name = "";
  for (let i = 0; i < NAME_LENGTH; i++) {
    const b = v.getUint8(0x10 + i);
    if (b === 0) return name;
    if (b < 0x20 || b > 0x7e) throw new Error("Invalid G1S permutation name.");
    name += String.fromCharCode(b);
  }
  return name;
}

// Four-character version string at 0x30 ("0000"/"0001"/"0002" in the corpus).
// Non-printable bytes stop the string, so synthetic or future files stay
// listable.
function readShaderVersion(v) {
  let text = "";
  for (let i = 0; i < 4; i++) {
    const b = v.getUint8(0x30 + i);
    if (b < 0x20 || b > 0x7e) break;
    text += String.fromCharCode(b);
  }
  return text;
}

// Printable ASCII runs in the metadata region, deduplicated in first-seen
// order and capped so a malformed file cannot grow the listing without bound.
// Only MAX_METADATA_STRING characters of a run are ever appended; a multi-MiB
// run is scanned but never accumulated, so heap stays flat.
function metadataStrings(v, start, end) {
  const strings = [], seen = new Set();
  let truncated = false, at = start;
  while (at < end) {
    const runStart = at;
    while (at < end) {
      const b = v.getUint8(at);
      if (b < 0x20 || b > 0x7e) break;
      at++;
    }
    const runLength = at - runStart;
    if (runLength >= MIN_METADATA_STRING) {
      if (runLength > MAX_METADATA_STRING) truncated = true;
      const length = Math.min(runLength, MAX_METADATA_STRING);
      let text = "";
      for (let i = 0; i < length; i++) text += String.fromCharCode(v.getUint8(runStart + i));
      if (!seen.has(text)) {
        if (strings.length < MAX_METADATA_STRINGS) { seen.add(text); strings.push(text); }
        else truncated = true;
      }
    }
    at++;
  }
  return {strings, truncated};
}

function readHeaderFields(v) {
  const fields = {};
  for (let i = 0; i < HEADER_FIELDS.length; i++) fields[HEADER_FIELDS[i]] = u32(v, FIELD_START + i * 4, HEADER);
  return fields;
}

// The metadata graph decoder. It never throws on graph problems: every table
// is bounds-checked against the metadata region and a bad table is skipped
// with an entry in issues.
function parseGraph(v, {version, dxbcOffset, blobs}) {
  const fields = readHeaderFields(v);
  const graph = {
    fields,
    settings: GRID.map(([key, label, recordSize]) => ({key, label, count: fields[key], recordSize})),
    gridSize: GRID.reduce((n, [key]) => n * Math.max(1, fields[key]), 1),
    entrySize: version === "5000" ? 20 : 16,
    indexTableOffset: fields.nIndexTableOffset,
    indexEntryCount: 0,
    indexEntries: [],
    indexTruncated: false,
    samplerTables: [],
    shaderTables: {},
    issues: []
  };
  const issue = text => {
    if (graph.issues.length < 16) graph.issues.push(text);
  };
  const fits = (at, size) => Number.isSafeInteger(at) && at >= HEADER && size >= 0 && at + size <= dxbcOffset;
  // Index table and per-entry sampler-table references.
  const indexOffset = fields.nIndexTableOffset;
  if (indexOffset) {
    if (!fits(indexOffset, 0)) {
      issue("Index table offset " + hex(indexOffset) + " is outside the metadata region.");
    } else {
      const available = Math.floor((dxbcOffset - indexOffset) / graph.entrySize);
      const count = Math.min(graph.gridSize, available, MAX_INDEX_ENTRIES);
      if (graph.gridSize > available) {
        issue("The settings grid implies " + graph.gridSize + " index entries but only " + available + " fit before the DXBC region.");
      }
      if (graph.gridSize > MAX_INDEX_ENTRIES) issue("The settings grid exceeds the viewer index-entry limit of " + MAX_INDEX_ENTRIES + ".");
      graph.indexEntryCount = count;
      graph.indexTruncated = graph.gridSize > count;
      const samplerCache = new Map();
      let samplerRecords = 0;
      for (let i = 0; i < count; i++) {
        const at = indexOffset + i * graph.entrySize;
        const entry = {
          ordinal: i,
          vs: i16(v, at, dxbcOffset),
          ps: i16(v, at + 2, dxbcOffset),
          samplerTableOffset: u32(v, at + 4, dxbcOffset),
          hs: i16(v, at + 8, dxbcOffset),
          ds: i16(v, at + 10, dxbcOffset),
          gs: i16(v, at + 12, dxbcOffset),
          cs: i16(v, at + 14, dxbcOffset),
          unknown0: graph.entrySize === 20 ? i16(v, at + 16, dxbcOffset) : null,
          unknown1: graph.entrySize === 20 ? i16(v, at + 18, dxbcOffset) : null,
          samplers: []
        };
        const tableOffset = entry.samplerTableOffset;
        if (tableOffset) {
          let table = samplerCache.get(tableOffset);
          if (!table) {
            if (samplerCache.size >= MAX_SAMPLER_TABLES) {
              issue("More than " + MAX_SAMPLER_TABLES + " sampler tables; later tables are not decoded.");
            } else {
              table = readSamplerTable(v, tableOffset, dxbcOffset, issue, MAX_TOTAL_SAMPLER_RECORDS - samplerRecords);
              if (table) {
                samplerRecords += table.records.length;
                samplerCache.set(tableOffset, table);
              }
            }
          }
          if (table) entry.samplers = table.records;
        }
        graph.indexEntries.push(entry);
      }
      graph.samplerTables = [...samplerCache.values()];
    }
  }

  // Shader tables: VS and PS counts are header fields; HS/DS counts come from
  // the index references and their tables follow the PS pairs (verified order).
  const blobAt = new Map(blobs.map(blob => [blob.offset, blob]));
  const pairTable = (label, offset, count) => {
    if (!count) return {offset, count, resolved: 0, consistent: true, programIndices: []};
    if (count > MAX_BLOBS || !fits(offset, count * 8)) {
      issue(label + " shader table is outside the metadata region.");
      return {offset, count, resolved: 0, consistent: false};
    }
    let resolved = 0;
    const programIndices = [], seen = new Set();
    for (let i = 0; i < count; i++) {
      const relativeOffset = u32(v, offset + i * 8, dxbcOffset);
      const size = u32(v, offset + i * 8 + 4, dxbcOffset);
      const blob = blobAt.get(dxbcOffset + relativeOffset);
      if (blob && blob.size === size && blob.stage === label.toLowerCase() && !seen.has(blob.index)) {
        resolved++;
        seen.add(blob.index);
        programIndices.push(blob.index);
      } else programIndices.push(null);
    }
    if (resolved !== count) issue(label + " shader table does not match the DXBC programs.");
    return {offset, count, resolved, consistent: resolved === count, programIndices};
  };
  graph.shaderTables.vs = pairTable("VS", fields.nVSOffsetTableOffset, fields.nVertexShaderNum);
  graph.shaderTables.ps = pairTable("PS", fields.nPSOffsetTableOffset, fields.nPixelShaderNum);
  const maxReference = stage => graph.indexEntries.reduce((max, entry) => Math.max(max, entry[stage]), -1);
  const hsCount = maxReference("hs") + 1, dsCount = maxReference("ds") + 1;
  if (hsCount || dsCount) {
    if (!graph.shaderTables.ps.consistent) {
      issue("HS/DS shader tables cannot be located without a valid PS table.");
    } else {
      const afterPs = fields.nPSOffsetTableOffset + fields.nPixelShaderNum * 8;
      if (hsCount) graph.shaderTables.hs = pairTable("HS", afterPs, hsCount);
      if (dsCount) graph.shaderTables.ds = pairTable("DS", afterPs + hsCount * 8, dsCount);
    }
  }
  for (const stage of ["vs", "ps", "hs", "ds"]) {
    const table = graph.shaderTables[stage];
    if (graph.indexEntries.some(entry => entry[stage] < -1 ||
        (entry[stage] >= 0 && (!table?.consistent || entry[stage] >= table.count)))) {
      issue(stage.toUpperCase() + " index entries reference programs outside the verified shader table.");
    }
  }
  if (maxReference("gs") >= 0 || maxReference("cs") >= 0) {
    issue("GS/CS shader tables are not decoded: their table order is Unknown.");
  }
  return graph;
}

// Sampler table at an absolute offset. Records past the metadata region or the
// viewer cap are dropped and reported through issue().
function readSamplerTable(v, at, dxbcOffset, issue, remainingRecords) {
  if (!Number.isSafeInteger(at) || at < HEADER || at + 4 > dxbcOffset) {
    issue("Sampler table offset " + hex(at) + " is outside the metadata region.");
    return null;
  }
  const declaredCount = u16(v, at, dxbcOffset);
  const unknown = u16(v, at + 2, dxbcOffset);
  const fit = Math.floor((dxbcOffset - (at + 4)) / 12);
  const count = Math.min(declaredCount, fit, MAX_SAMPLER_RECORDS, remainingRecords);
  if (declaredCount > remainingRecords) issue("Sampler tables exceed the total viewer record limit.");
  if (declaredCount > fit) issue("Sampler table at " + hex(at) + " claims " + declaredCount + " records but only " + fit + " fit.");
  if (declaredCount > MAX_SAMPLER_RECORDS) issue("Sampler table at " + hex(at) + " exceeds the viewer record limit.");
  const records = [];
  for (let i = 0; i < count; i++) {
    const r = at + 4 + i * 12;
    const usage = i16(v, r, dxbcOffset);
    const nameOffset = u32(v, r + 8, dxbcOffset);
    records.push({
      usage,
      usageName: textureUsageName(usage),
      alphaUsage: i16(v, r + 2, dxbcOffset),
      samplerRegister: i16(v, r + 4, dxbcOffset),
      texCoordSet: i16(v, r + 6, dxbcOffset),
      name: readAsciiName(v, nameOffset, dxbcOffset)
    });
  }
  return {offset: at, unknown, declaredCount, count, truncated: declaredCount > count, records};
}

// Printable ASCII name at an absolute offset, bounded to the metadata region.
function readAsciiName(v, at, end) {
  if (!Number.isSafeInteger(at) || at < 0 || at >= end) return "";
  let text = "";
  for (let i = at; i < end && text.length < 128; i++) {
    const b = v.getUint8(i);
    if (b === 0) break;
    if (b < 0x20 || b > 0x7e) return text;
    text += String.fromCharCode(b);
  }
  return text;
}

export function parseG1S(input) {
  const v = viewOf(input);
  span(v, 0, HEADER);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC G1S file.");
  const version = readVersion(v);
  const fileSize = u32(v, 8);
  if (fileSize !== v.byteLength) throw new Error("G1S file size field does not match the data.");
  const flags = u32(v, 0x0c);
  const language = u16(v, 0x0c);
  const shaderLibraryVersion = u16(v, 0x0e);
  const name = readName(v);
  const shaderVersion = readShaderVersion(v);
  const dxbcOffset = u32(v, 0xb0);
  const dxbcSize = u32(v, 0xb4);
  if (dxbcOffset < HEADER || dxbcOffset > fileSize ||
      dxbcSize > fileSize - dxbcOffset || dxbcOffset + dxbcSize !== fileSize) {
    throw new Error("Inconsistent G1S DXBC region.");
  }
  const metadataSize = dxbcOffset - METADATA_START;
  const {strings, truncated} = metadataStrings(v, METADATA_START, dxbcOffset);
  const blobs = [];
  for (let at = dxbcOffset; at < fileSize;) {
    const index = blobs.length;
    if (index + 1 > MAX_BLOBS) throw new Error("DXBC blob count exceeds the viewer limit.");
    const blob = parseDxbcBlob(v, at, fileSize, index);
    blobs.push(blob);
    at += blob.size;
  }
  // Ordinal of each blob within its stage, in file order. This is the order
  // the verified VS/PS (and observed HS/DS) shader tables use.
  const stageOrdinals = {};
  for (const blob of blobs) {
    if (!blob.stage) { blob.stageIndex = -1; continue; }
    blob.stageIndex = stageOrdinals[blob.stage] ?? 0;
    stageOrdinals[blob.stage] = blob.stageIndex + 1;
  }
  const graph = parseGraph(v, {version, dxbcOffset, blobs});
  return {kind: "shader-set", version, name, fileSize, flags,
    language, shaderLibraryVersion, shaderVersion,
    metadataOffset: METADATA_START, metadataSize,
    dxbcOffset, dxbcSize, blobs, graph,
    metadataStrings: strings, metadataStringsTruncated: truncated, view: v};
}

// The source buffer is retained by view. Count it once, then conservatively
// estimate the decoded JS objects and strings retained alongside it.
export function estimateG1SBytes(data) {
  let bytes = (data.view?.byteLength ?? data.fileSize ?? 0) + 512;
  bytes += (data.name?.length ?? 0) * 2;
  for (const text of data.metadataStrings ?? []) bytes += 64 + text.length * 2;
  for (const blob of data.blobs ?? []) {
    bytes += 512;
    for (const chunk of blob.chunks ?? []) bytes += 256 + (chunk.type?.length ?? 0) * 2;
    bytes += estimateDxbcProgramBytes(blob);
  }
  const graph = data.graph;
  if (graph) {
    bytes += 1024;
    for (const setting of graph.settings ?? []) bytes += 64 + (setting.label?.length ?? 0) * 2;
    for (const entry of graph.indexEntries ?? []) bytes += 96;
    for (const table of Object.values(graph.shaderTables ?? {})) bytes += 64 + (table.programIndices?.length ?? 0) * 8;
    for (const table of graph.samplerTables ?? []) {
      bytes += 128;
      for (const record of table.records ?? []) bytes += 64 + (record.name?.length ?? 0) * 2 + (record.usageName?.length ?? 0) * 2;
    }
    for (const issue of graph.issues ?? []) bytes += issue.length * 2;
  }
  return bytes;
}
