// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseDxbcBlob, estimateDxbcProgramBytes, resourceTypeLabel, componentTypeLabel} from "../src/dxbc.js";

// Entirely synthetic DXBC bytes. No game data is embedded.
const cat = (...parts) => Buffer.concat(parts);
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; }
function u16(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; }

// RDEF with the verified 28-byte header, 32-byte resource bindings,
// 24-byte cbuffer records, 40-byte variable records and 16-byte type
// descriptors.
function rdef({cbuffers = [], resources = [], version = 0xfffe0500} = {}) {
  const RES = 32, CB = 24, VAR = 40, TYPE = 16;
  const resOffset = 28;
  const cbOffset = resOffset + resources.length * RES;
  const varBase = cbOffset + cbuffers.length * CB;
  const totalVars = cbuffers.reduce((n, c) => n + c.variables.length, 0);
  const typeBase = varBase + totalVars * VAR;
  const nameBase = typeBase + totalVars * TYPE;
  const strings = [];
  let nameLength = 0;
  const nameOffset = text => {
    const at = nameBase + nameLength;
    strings.push([text, at]);
    nameLength += Buffer.byteLength(text) + 1;
    return at;
  };
  const resourceNames = resources.map(resource => nameOffset(resource.name));
  const cbufferNames = cbuffers.map(cbuffer => nameOffset(cbuffer.name));
  const variableNames = cbuffers.map(cbuffer => cbuffer.variables.map(variable => nameOffset(variable.name)));
  const creatorOffset = nameOffset("Microsoft (R) HLSL Shader Compiler 6.3.9600.16384");
  const data = Buffer.alloc(nameBase + nameLength);
  data.writeUInt32LE(cbuffers.length, 0);
  data.writeUInt32LE(cbOffset, 4);
  data.writeUInt32LE(resources.length, 8);
  data.writeUInt32LE(resOffset, 12);
  data.writeUInt32LE(version, 16);
  data.writeUInt32LE(0x100, 20);
  data.writeUInt32LE(creatorOffset, 24);
  resources.forEach((resource, i) => {
    const at = resOffset + i * RES;
    data.writeUInt32LE(resourceNames[i], at);
    data.writeUInt32LE(resource.type, at + 4);
    data.writeUInt32LE(resource.returnType ?? 0, at + 8);
    data.writeUInt32LE(resource.dimension ?? 0, at + 12);
    data.writeUInt32LE(resource.unknown ?? 0, at + 16);
    data.writeUInt32LE(resource.bindPoint, at + 20);
    data.writeUInt32LE(resource.bindCount ?? 1, at + 24);
    data.writeUInt32LE(resource.flags ?? 0, at + 28);
  });
  let variableIndex = 0;
  cbuffers.forEach((cbuffer, i) => {
    const at = cbOffset + i * CB;
    data.writeUInt32LE(cbufferNames[i], at);
    data.writeUInt32LE(cbuffer.variables.length, at + 4);
    data.writeUInt32LE(varBase + variableIndex * VAR, at + 8);
    data.writeUInt32LE(cbuffer.size ?? 0, at + 12);
    data.writeUInt32LE(0, at + 16);
    data.writeUInt32LE(0, at + 20);
    cbuffer.variables.forEach((variable, j) => {
      const vb = varBase + (variableIndex + j) * VAR, tb = typeBase + (variableIndex + j) * TYPE;
      data.writeUInt32LE(variableNames[i][j], vb);
      data.writeUInt32LE(variable.start ?? j * 16, vb + 4);
      data.writeUInt32LE(variable.size ?? 16, vb + 8);
      data.writeUInt32LE(0, vb + 12);
      data.writeUInt32LE(tb, vb + 16);
      data.writeUInt16LE(1, tb);
      data.writeUInt16LE(3, tb + 2);
      data.writeUInt16LE(1, tb + 4);
      data.writeUInt16LE(4, tb + 6);
      data.writeUInt16LE(0, tb + 8);
      data.writeUInt16LE(0, tb + 10);
      data.writeUInt32LE(0, tb + 12);
    });
    variableIndex += cbuffer.variables.length;
  });
  for (const [text, at] of strings) data.write(text, at, "latin1");
  return data;
}

// ISGN/OSGN: count, header word, 24-byte elements, name table.
function signature(elements, {headerWord = 8} = {}) {
  let nameLength = 0;
  const strings = [];
  const names = elements.map(element => {
    const at = 8 + elements.length * 24 + nameLength;
    strings.push([element.name, at]);
    nameLength += element.name.length + 1;
    return at;
  });
  const data = Buffer.alloc(8 + elements.length * 24 + nameLength);
  data.writeUInt32LE(elements.length, 0);
  data.writeUInt32LE(headerWord, 4);
  elements.forEach((element, i) => {
    const at = 8 + i * 24;
    data.writeUInt32LE(names[i], at);
    data.writeUInt32LE(element.index ?? 0, at + 4);
    data.writeUInt32LE(element.systemValue ?? 0, at + 8);
    data.writeUInt32LE(element.componentType ?? 3, at + 12);
    data.writeUInt32LE(element.register ?? 0, at + 16);
    data[at + 20] = element.mask ?? 0x0f;
    data[at + 21] = element.usedMask ?? 0x0f;
  });
  for (const [text, at] of strings) data.write(text, at, "latin1");
  return data;
}

const instruction = (opcode, length) => ((length << 24) | opcode) >>> 0;
function shex({version = 0x00000050, tokens = []} = {}) {
  const words = [version, 0, ...tokens];
  words[1] = words.length;
  const data = Buffer.alloc(words.length * 4);
  words.forEach((word, i) => data.writeUInt32LE(word >>> 0, i * 4));
  return data;
}

function dxbc(chunks) {
  const headerSize = 32 + 4 * chunks.length;
  let at = headerSize;
  const entries = chunks.map(({type, data}) => { const entry = {type, at, data}; at += 8 + data.length; return entry; });
  const blob = Buffer.alloc(at);
  blob.write("DXBC", 0, "latin1");
  blob.writeUInt32LE(1, 20);
  blob.writeUInt32LE(at, 24);
  blob.writeUInt32LE(chunks.length, 28);
  entries.forEach((entry, i) => {
    blob.writeUInt32LE(entry.at, 32 + 4 * i);
    blob.write(entry.type, entry.at, "latin1");
    blob.writeUInt32LE(entry.data.length, entry.at + 4);
    entry.data.copy(blob, entry.at + 8);
  });
  return blob;
}

function parse(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return parseDxbcBlob(view, 0, bytes.length, 0);
}

test("DXBC decodes RDEF reflection, signatures and the SHEX instruction walk", () => {
  const bytes = dxbc([
    {type: "RDEF", data: rdef({
      cbuffers: [
        {name: "$Globals", size: 64, variables: [{name: "time"}, {name: "dir"}]},
        {name: "Bones", size: 1024, variables: [{name: "mW2P"}]}
      ],
      resources: [
        {name: "sDiffuse", type: 2, bindPoint: 0},
        {name: "__smpsDiffuse", type: 3, bindPoint: 0},
        {name: "$Globals", type: 0, bindPoint: 0}
      ]
    })},
    {type: "ISGN", data: signature([
      {name: "TEXCOORD", index: 0, register: 0, mask: 0x3, usedMask: 0x3},
      {name: "SV_Position", index: 0, register: 1, mask: 0xf, usedMask: 0xf}
    ])},
    {type: "OSGN", data: signature([{name: "SV_Target", index: 0, register: 0}])},
    {type: "SHEX", data: shex({version: 0x00010050, tokens: [
      instruction(0, 1),        // nop
      instruction(1, 3), 0, 0,  // mov with two operand DWORDs
      instruction(53, 0), 6, 0, 0, 0, 0, // dcl_immediateConstantBuffer: length in operand
      instruction(56, 1)        // mul
    ]})}
  ]);
  const blob = parse(bytes);
  assert.equal(blob.stage, "vs");
  assert.equal(blob.shaderModel, "5.0");
  assert.equal(blob.stageLabel, "vs_5_0");
  assert.equal(blob.shexToken, 0x00010050);
  assert.deepEqual(blob.chunks.map(chunk => chunk.type), ["RDEF", "ISGN", "OSGN", "SHEX"]);
  assert.deepEqual(blob.programErrors, []);
  assert.deepEqual(blob.cbuffers, [
    {name: "$Globals", size: 64, variableCount: 2},
    {name: "Bones", size: 1024, variableCount: 1}
  ]);
  assert.deepEqual(blob.resources.map(resource => [resource.name, resource.typeLabel, resource.bindPoint, resource.bindCount]), [
    ["sDiffuse", "texture", 0, 1],
    ["__smpsDiffuse", "sampler", 0, 1],
    ["$Globals", "cbuffer", 0, 1]
  ]);
  assert.equal(blob.inputs.headerWord, 8);
  assert.deepEqual(blob.inputs.elements.map(element => [element.name, element.index, element.register, element.mask, element.usedMask]), [
    ["TEXCOORD", 0, 0, "xy", "xy"],
    ["SV_Position", 0, 1, "xyzw", "xyzw"]
  ]);
  assert.deepEqual(blob.outputs.elements.map(element => element.name), ["SV_Target"]);
  // nop + mov + dcl_immediateConstantBuffer + mul
  assert.equal(blob.instructionCount, 4);
  assert.equal(blob.shexDwordCount, 13);
  assert.equal(blob.shexDeclaredDwords, 13);
});

test("DXBC keeps undecoded fields raw", () => {
  const bytes = dxbc([
    {type: "ISGN", data: signature([{name: "COLOR", index: 2, register: 3, mask: 0x5, usedMask: 0x1, systemValue: 7, componentType: 9}], {headerWord: 9})},
    {type: "SHEX", data: shex({version: 0x00020050, tokens: [instruction(0, 1)]})}
  ]);
  const blob = parse(bytes);
  assert.equal(blob.stage, "gs");
  assert.equal(blob.inputs.headerWord, 9);
  const element = blob.inputs.elements[0];
  assert.equal(element.mask, "xz");
  assert.equal(element.usedMask, "x");
  assert.equal(element.systemValue, 7);
  assert.equal(element.componentType, 9);
  assert.equal(element.componentTypeLabel, "type 9");
  assert.equal(blob.instructionCount, 1);
  assert.equal(resourceTypeLabel(7), "type 7");
  assert.equal(componentTypeLabel(3), "float");
});

test("DXBC collects metadata errors per chunk without dropping the blob", () => {
  const bytes = dxbc([
    {type: "RDEF", data: Buffer.alloc(8)},
    {type: "OSGN", data: Buffer.alloc(4)},
    {type: "SHEX", data: shex({tokens: [instruction(0, 0)]})}
  ]);
  const blob = parse(bytes);
  assert.equal(blob.programErrors.length, 3);
  assert.match(blob.programErrors[0], /^RDEF: RDEF chunk is shorter than its header\./);
  assert.match(blob.programErrors[1], /^OSGN: Signature chunk is shorter than its header\./);
  assert.match(blob.programErrors[2], /^SHEX: SHEX instruction token is invalid at DWORD 2\./);
  assert.deepEqual(blob.cbuffers, []);
  assert.equal(blob.instructionCount, null);
});

test("DXBC enforces reflection limits", () => {
  const tooManyCbuffers = dxbc([{type: "RDEF", data: rdef({
    cbuffers: Array.from({length: 257}, (_, i) => ({name: "c" + i, size: 16, variables: []}))
  })}]);
  assert.match(parse(tooManyCbuffers).programErrors[0], /constant buffer count exceeds the viewer limit/);
  const tooManyResources = dxbc([{type: "RDEF", data: rdef({
    resources: Array.from({length: 4097}, (_, i) => ({name: "r" + i, type: 2, bindPoint: i % 32}))
  })}]);
  assert.match(parse(tooManyResources).programErrors[0], /resource count exceeds the viewer limit/);
  const manyElements = Buffer.alloc(8);
  manyElements.writeUInt32LE(257, 0);
  assert.match(parse(dxbc([{type: "ISGN", data: manyElements}])).programErrors[0], /element count exceeds the viewer limit/);
});

test("DXBC rejects structurally malformed containers", () => {
  assert.throws(() => parse(cat(Buffer.from("NOPE"), Buffer.alloc(60))), /DXBC shader blob/);
  const shortSize = dxbc([{type: "RDEF", data: Buffer.alloc(4)}]);
  shortSize.writeUInt32LE(4, 24);
  assert.throws(() => parse(shortSize), /DXBC shader size/);
  const badOffset = dxbc([{type: "RDEF", data: Buffer.alloc(4)}]);
  badOffset.writeUInt32LE(4, 32);
  assert.throws(() => parse(badOffset), /chunk offset/);
  const overlapping = dxbc([{type: "RDEF", data: Buffer.alloc(8)}, {type: "ISGN", data: Buffer.alloc(8)}]);
  overlapping.writeUInt32LE(overlapping.readUInt32LE(32), 36);
  assert.throws(() => parse(overlapping), /Overlapping DXBC chunks/);
  assert.throws(() => parse(dxbc([{type: "SHEX", data: Buffer.alloc(4)}, {type: "SHEX", data: Buffer.alloc(4)}])), /Duplicate DXBC SHEX/);
  const manyChunks = Array.from({length: 65}, () => ({type: "RDEF", data: Buffer.alloc(0)}));
  assert.throws(() => parse(dxbc(manyChunks)), /chunk count exceeds/);
  const truncated = dxbc([{type: "RDEF", data: Buffer.alloc(8)}]);
  assert.throws(() => parse(truncated.subarray(0, 40)), /binary range/);
});

test("DXBC estimate grows with decoded metadata", () => {
  const bare = {programErrors: [], cbuffers: [], resources: [], inputs: null, outputs: null};
  assert.ok(estimateDxbcProgramBytes(bare) > 0);
  assert.ok(estimateDxbcProgramBytes({...bare, cbuffers: [{name: "$Globals"}]}) > estimateDxbcProgramBytes(bare));
  assert.ok(estimateDxbcProgramBytes({...bare, resources: [{name: "sDiffuse"}]}) > estimateDxbcProgramBytes(bare));
  assert.ok(estimateDxbcProgramBytes({...bare, inputs: {headerWord: 8, elements: [{name: "TEXCOORD", mask: "xy", usedMask: "xy"}]}}) >
    estimateDxbcProgramBytes(bare));
  assert.ok(estimateDxbcProgramBytes({...bare, programErrors: ["RDEF: broken"]}) > estimateDxbcProgramBytes(bare));
});
