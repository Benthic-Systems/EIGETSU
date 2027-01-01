// SPDX-License-Identifier: GPL-3.0-only
// Opt-in independent compiler evidence for compute, UAV, array, multisample,
// relative-index and typed-return layouts. Loaded by
// ../binding-audit-compiler.test.mjs. Inputs are the original HLSL files in this
// directory; no renderer, GPU or game data. Three oracles that do not use
// the decoder: descriptors written by hand from the HLSL, Microsoft's
// disassembly, and (optionally) Microsoft's D3DReflect.
import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, isAbsolute, join} from "node:path";
import {fileURLToPath} from "node:url";
import {auditShaderBindings, describeShaderBindings} from "../../src/binding-audit.js";
import {chunksOf, container} from "../binding-audit-fixtures.mjs";

const fxc = process.env.EIGETSU_FXC, reflector = process.env.EIGETSU_D3DREFLECT;
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const source = name => fileURLToPath(new URL("./" + name + ".hlsl", import.meta.url));
const run = (file, args) => spawnSync(file, args, {timeout: 30000, windowsHide: true, encoding: "utf8"});

// Hand-written from each HLSL file. Bindings: name, slot, class, then for typed
// resources dimension, return type, components and sample count, or a stride.
// uses: operations on a slot. relative: [slot, base register] of cbN[x + base].
// verdict: conditional audit result; compute is declined, so it has none.
const CASES = [
  {name: "typed-uav-compute", target: "cs", bindings: [
    ["Dispatch", "b2", "cbuffer", 1], ["Source", "t3", "texture", "texture2d", "uint", 4], ["ColorOut", "u1", "uav_rwtyped", "texture2d", "float", 4],
    ["LayerOut", "u2", "uav_rwtyped", "texture2darray", "unorm", 4], ["VolumeOut", "u4", "uav_rwtyped", "texture3d", "snorm", 2],
    ["Counts", "u5", "uav_rwtyped", "buffer", "uint", 1], ["LineOut", "u6", "uav_rwtyped", "texture1d", "sint", 1]],
    coherent: ["u6"], uses: {u1: ["store_uav_typed"], u5: ["imm_atomic_iadd"], u6: ["ld_uav_typed", "store_uav_typed"]}},
  {name: "buffer-uav-compute", target: "cs", bindings: [
    ["CellsIn", "t1", "structured", 24], ["BytesIn", "t6", "byteaddress"], ["CellsOut", "u0", "uav_rwstructured", 24], ["BytesOut", "u2", "uav_rwbyteaddress"],
    ["Appended", "u3", "uav_append_structured", 8], ["Consumed", "u5", "uav_consume_structured", 16], ["Counted", "u7", "uav_rwstructured_with_counter", 4]],
    counter: ["u7"], uses: {u2: ["store_raw"], u3: ["imm_atomic_alloc", "store_structured"], u5: ["imm_atomic_consume", "ld_structured"], u7: ["imm_atomic_alloc", "store_structured"]}},
  {name: "texture-array-pixel", target: "ps", verdict: "AGREE", bindings: [
    ["Line", "t1", "texture", "texture1d", "float", 4], ["Lines", "t2", "texture", "texture1darray", "float", 4], ["Layers", "t4", "texture", "texture2darray", "float", 4],
    ["Volume", "t6", "texture", "texture3d", "float", 4], ["Cube", "t7", "texture", "texturecube", "float", 4], ["Cubes", "t9", "texture", "texturecubearray", "float", 4],
    ["Smp", "s3", "sampler", "default"]], pairs: ["t1 s3", "t2 s3", "t4 s3", "t6 s3", "t7 s3", "t9 s3"]},
  // fxc writes one record per used element, never one record with a count of 4.
  {name: "resource-array-pixel", target: "ps", verdict: "UNKNOWN", unknown: ["b1"], bindings: [
    ["Select", "b1", "cbuffer", 8], ["Maps[0]", "t8", "texture", "texture2d", "float", 4], ["Maps[2]", "t10", "texture", "texture2d", "float", 4],
    ["Samplers[0]", "s5", "sampler", "default"], ["Samplers[1]", "s6", "sampler", "default"]], relative: [["b1", 2]], pairs: ["t10 s5", "t8 s6"]},
  {name: "multisample-pixel", target: "ps", verdict: "AGREE", bindings: [
    ["AnyCount", "t2", "texture", "texture2dms", "float", 4, 0], ["EightCount", "t3", "texture", "texture2dms", "uint", 2, 8],
    ["TwoCountLayers", "t5", "texture", "texture2dmsarray", "float", 4, 2], ["AnyCountLayers", "t6", "texture", "texture2dmsarray", "sint", 1, 0]],
    uses: {t2: ["ld_ms"], t3: ["ld_ms"], t5: ["ld_ms"], t6: ["ld_ms"]}},
  {name: "typed-return-pixel", target: "ps", verdict: "AGREE", bindings: [
    ["UnormImage", "t0", "texture", "texture2d", "unorm", 4], ["SnormImage", "t1", "texture", "texture2d", "snorm", 2], ["SintImage", "t2", "texture", "texture2d", "sint", 3],
    ["UintImage", "t3", "texture", "texture2d", "uint", 1], ["FloatItems", "t4", "texture", "buffer", "float", 3], ["UnormItems", "t5", "texture", "buffer", "unorm", 1]]},
  {name: "uav-pixel", target: "ps", verdict: "UNSUPPORTED", bindings: [
    ["Source", "t2", "texture", "texture2d", "float", 4], ["Log", "u1", "uav_rwbyteaddress"], ["Marks", "u3", "uav_rwtyped", "texture2d", "uint", 1]],
    uses: {u1: ["store_raw"], u3: ["store_uav_typed"]}},
  // fxc drops the ordered bit from u7, an ordered buffer whose counter is used.
  {name: "ordered-uav-pixel", target: "ps", verdict: "UNSUPPORTED", bindings: [
    ["Plain", "u1", "uav_rwtyped", "texture2d", "float", 4], ["OrderedImage", "u2", "uav_rwtyped", "texture2d", "float", 4],
    ["OrderedBytes", "u3", "uav_rwbyteaddress"], ["OrderedCoherent", "u4", "uav_rwtyped", "buffer", "uint", 1], ["OrderedCells", "u5", "uav_rwstructured", 8],
    ["Coherent", "u6", "uav_rwtyped", "texture2d", "float", 4], ["OrderedCounted", "u7", "uav_rwstructured_with_counter", 4]],
    coherent: ["u4", "u6"], ordered: ["u2", "u3", "u4", "u5"], counter: ["u7"]},
  // Held out: source and expectations were fixed before the decoder saw them.
  {name: "heldout-compute", target: "cs", bindings: [
    ["LayersIn", "t11", "texture", "texture2darray", "snorm", 4], ["WideIn", "t13", "structured", 76], ["SharedBytes", "u1", "uav_rwbyteaddress"],
    ["PairOut", "u3", "uav_rwtyped", "texture2d", "uint", 2], ["WideOut", "u4", "uav_rwstructured", 76], ["RowsOut", "u6", "uav_rwtyped", "texture1darray", "float", 1]],
    coherent: ["u1"], uses: {u1: ["imm_atomic_umax"], u3: ["store_uav_typed"], u6: ["store_uav_typed"], t11: ["ld"]}},
  {name: "heldout-dynamic-pixel", target: "ps", verdict: "UNKNOWN", unknown: ["b9"], bindings: [
    ["Table", "b9", "cbuffer", 7], ["Sets[2]", "t23", "texture", "texture2darray", "uint", 4], ["Resolve", "t30", "texture", "texture2dms", "snorm", 4, 4],
    ["Depths[0]", "t40", "texture", "texture2d", "float", 1], ["Depths[1]", "t41", "texture", "texture2d", "float", 1], ["DepthSmp", "s11", "sampler", "comparison"]],
    relative: [["b9", 4]], uses: {t23: ["ld"], t30: ["ld_ms"], t40: ["sample_c_lz"], t41: ["sample_c_lz"]}, pairs: ["t41 s11", "t40 s11"]}
];

// --- Microsoft's disassembly syntax ------------------------------------------
const TABLE_DIMENSIONS = {buffer: "buf", texture1d: "1d", texture1darray: "1darray", texture2d: "2d", texture2darray: "2darray", texture2dms: "2dMS",
  texture2dmsarray: "2darrayMS", texture3d: "3d", texturecube: "cube", texturecubearray: "cubearray"};
const TABLE_BUFFERS = {structured: "texture struct r/o", byteaddress: "texture byte r/o", uav_rwstructured: "UAV struct r/w", uav_rwbyteaddress: "UAV byte r/w",
  uav_append_structured: "UAV struct append", uav_consume_structured: "UAV struct consume", uav_rwstructured_with_counter: "UAV struct r/w+cnt"};
const RETURNS = {1: "unorm", 2: "snorm", 3: "sint", 4: "uint", 5: "float", 6: "mixed"};
const DIMENSIONS = {1: "buffer", 2: "texture1d", 3: "texture2d", 4: "texture2dms", 5: "texture3d", 6: "texturecube", 7: "texture1darray", 8: "texture2darray",
  9: "texture2dmsarray", 10: "texturecubearray", 11: "raw_buffer", 12: "structured_buffer"};
const MNEMONICS = {0: "add", 30: "iadd", 45: "ld", 46: "ldms", 50: "mad", 54: "mov", 56: "mul", 69: "sample", 71: "sample_c_lz", 163: "ld_uav_typed", 164: "store_uav_typed",
  165: "ld_raw", 166: "store_raw", 167: "ld_structured", 168: "store_structured", 178: "imm_atomic_alloc", 179: "imm_atomic_consume", 180: "imm_atomic_iadd", 188: "imm_atomic_umax"};
const four = word => "(" + [0, 4, 8, 12].map(shift => RETURNS[(word >>> shift) & 15]).join() + ")";

// Renders decoded records the way fxc prints them, so that whole lines compare.
function tableRow(b) {
  const bind = {b: "cb", t: "t", s: "s", u: "u"}[b.space] + b.bindPoint + " " + b.bindCount;
  if (b.typeName === "cbuffer") return b.name + " cbuffer NA NA " + bind;
  if (b.typeName === "sampler") return b.name + " sampler" + (b.comparison ? "_c" : "") + " NA NA " + bind;
  if (TABLE_BUFFERS[b.typeName]) return b.name + " " + TABLE_BUFFERS[b.typeName] + " " + bind;
  const samples = b.dimensionName?.includes("ms") && b.sampleCount ? b.sampleCount : "";
  return [b.name, b.typeName === "texture" ? "texture" : "UAV", b.returnTypeName + (b.textureComponents > 1 ? b.textureComponents : ""), TABLE_DIMENSIONS[b.dimensionName] + samples, bind].join(" ");
}
function declarationLine(d) {
  const slot = d.space + d.register, suffix = (d.globallyCoherent ? "_glc" : "") + (d.rasterizerOrdered ? "_rov" : "") + (d.hasCounter ? "_opc" : ""), file = d.space === "u" ? "uav" : "resource";
  if (d.kind === "cbuffer") return "dcl_constantbuffer CB" + d.register + "[" + d.registerCount + "], " + (d.dynamicAccess ? "dynamicIndexed" : "immediateIndexed");
  if (d.kind === "sampler") return "dcl_sampler " + slot + ", mode_" + d.modeName;
  if (d.kind === "typed") return "dcl_" + file + (d.space === "u" ? "_typed" : "") + "_" + d.dimensionName + (d.dimensionName.includes("ms") ? "(" + d.sampleCount + ")" : "") + suffix + " " + four(d.returnType) + " " + slot;
  return "dcl_" + file + "_" + d.kind + suffix + " " + slot + (d.kind === "structured" ? ", " + d.stride : "");
}
function usageLines(usages) {
  return usages.flatMap(u => Array(u.count).fill([MNEMONICS[u.opcode] ?? "opcode " + u.opcode, u.dimension === null ? "" : DIMENSIONS[u.dimension] + (u.stride ? " " + u.stride : ""),
    u.returnType === null ? "" : four(u.returnType), u.space + u.register + (u.element ? "[" + (u.element.relative ? "x+" : "") + u.element.base + "]" : "") + (u.dynamic ? " dynamic" : "")].join("|"))).sort();
}
function parseDisassembly(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const table = lines.map(line => /^\/\/ (\S+ +(?:texture|UAV|sampler|sampler_c|cbuffer) +\S+ +\S+ +[a-z]+\d+ +\d+) *$/.exec(line)?.[1].replace(/ +/g, " ")).filter(Boolean);
  const declarations = lines.filter(line => /^dcl_(constantbuffer|sampler|resource|uav)/.test(line)).map(line => line.trim());
  const usages = [];
  for (const line of lines) {
    const match = /^(?!\/\/|dcl_|[a-z]s_5_0)([a-z_]+?)(?:_indexable)?(?:\((\w+)(?:, stride=(\d+))?\))?(\((?:\w+,){3}\w+\))? (.+)$/.exec(line.trim());
    if (!match) continue;
    const [, name, dimension = "", stride, returns = "", operands] = match;
    const refs = [...operands.matchAll(/\bcb(\d+)\[(?:r\d+\.\w(?: \+ (\d+))?|(\d+))\]/gi)].map(m => ["b" + m[1] + "[" + (m[3] ?? "x+" + (m[2] ?? 0)) + "]", false]);
    refs.push(...[...operands.matchAll(/\b([tu]|s)(\d+)\b/g)].map(m => [m[1] + m[2], m[1] !== "s"]));
    for (const [ref, resource] of refs) usages.push([name, resource ? dimension + (stride ? " " + stride : "") : "", resource ? returns : "", ref].join("|"));
  }
  return {table, declarations, usages: usages.sort()};
}
function matchesDisassembly(described, text) {
  const asm = parseDisassembly(text);
  assert.ok(asm.table.length && asm.declarations.length && asm.usages.length, "disassembly was not parsed");
  assert.deepEqual(described.bindings.map(tableRow), asm.table);
  assert.deepEqual(described.declarations.map(declarationLine), asm.declarations);
  assert.deepEqual(usageLines(described.usages), asm.usages);
}

// Mutated blobs get a fresh digest, so a stale one cannot explain a result. The
// digest is MD5 over the bytes after it with a non-standard final block; the test first proves
// this function on unmodified compiler output.
const SHIFTS = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
const SINES = Array.from({length: 64}, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));
function containerDigest(blob) {
  const data = blob.subarray(20), full = data.length - data.length % 64, tail = data.subarray(full), bits = data.length * 8;
  const last = Buffer.alloc(tail.length >= 56 ? 128 : 64), body = tail.length >= 56 ? 0 : 4;
  tail.copy(last, body);
  last[body + tail.length] = 0x80;
  last.writeUInt32LE(bits, last.length - 64);
  last.writeUInt32LE(((bits >>> 2) | 1) >>> 0, last.length - 4);
  const message = Buffer.concat([data.subarray(0, full), last]), state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let block = 0; block < message.length; block += 64) {
    let [a, b, c, d] = state;
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const f = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round], k = [i, 5 * i + 1, 3 * i + 5, 7 * i][round] % 16;
      const sum = (a + f + SINES[i] + message.readUInt32LE(block + k * 4)) | 0, shift = SHIFTS[round][i % 4];
      [a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0];
    }
    [a, b, c, d].forEach((value, i) => { state[i] = (state[i] + value) | 0; });
  }
  const digest = Buffer.alloc(16);
  state.forEach((value, i) => digest.writeInt32LE(value, i * 4));
  return digest;
}

// --- one-field mutations -------------------------------------------------------
// Each rewrites one field of compiler output where the decoder says it is. Of
// the decoder's lines, which equal Microsoft's for the unmodified blob, exactly
// one may change, in the predicted way. The last column is the conditional
// verdict expected for pixel programs. Decoder only: malformed DXBC can crash or
// hang fxc, so altered bytes stay in memory and never reach a Microsoft tool.
const low = (shift, width, value) => word => ((word & ~(((1 << width) - 1) << shift)) | (value << shift)) >>> 0;
const MUTATIONS = [
  ["RDEF return type", "typed-return-pixel", "bindings", "t0", 8, () => 3, /UnormImage +texture +sint4/, "CONTRADICT"],
  ["RDEF dimension", "typed-return-pixel", "bindings", "t2", 12, () => 8, /SintImage +texture +sint3 +3d/, "CONTRADICT"],
  ["RDEF bind point", "typed-return-pixel", "bindings", "t3", 20, () => 9, /UintImage .* t9 +1/, "UNKNOWN"],
  ["RDEF bind count", "typed-return-pixel", "bindings", "t5", 24, () => 3, /UnormItems .* t5 +3/, "SINGLE_SOURCE"],
  ["RDEF component count", "typed-return-pixel", "bindings", "t1", 28, low(2, 2, 2), /SnormImage +texture +snorm3/, "AGREE"],
  ["RDEF sample count", "multisample-pixel", "bindings", "t3", 16, () => 4, /EightCount .* 2dMS4 /, "CONTRADICT"],
  ["RDEF comparison flag", "texture-array-pixel", "bindings", "s3", 28, word => word | 2, /Smp +sampler_c /, "CONTRADICT"],
  ["RDEF UAV class", "buffer-uav-compute", "bindings", "u3", 4, () => 10, /Appended +UAV +struct +consume/],
  ["SRV declaration dimension", "typed-return-pixel", "declarations", "t2", 0, low(11, 5, 5), /dcl_resource_texture3d \(sint,sint,sint,sint\) t2/, "CONTRADICT"],
  ["SRV declaration sample count", "multisample-pixel", "declarations", "t5", 0, low(16, 7, 4), /dcl_resource_texture2dmsarray\(4\) .* t5/, "CONTRADICT"],
  ["SRV declaration register", "typed-return-pixel", "declarations", "t3", 8, () => 9, /dcl_resource_texture2d \(uint,uint,uint,uint\) t9/, "CONTRADICT"],
  ["SRV declaration third return nibble", "typed-return-pixel", "declarations", "t0", 12, low(8, 4, 5), /dcl_resource_texture2d \(unorm,unorm,float,unorm\) t0/, "UNSUPPORTED"],
  ["cbuffer register count", "resource-array-pixel", "declarations", "b1", 12, () => 9, /CB1\[9\], dynamicIndexed/, "CONTRADICT"],
  ["cbuffer access bit", "resource-array-pixel", "declarations", "b1", 0, low(11, 1, 0), /CB1\[8\], immediateIndexed/, "UNKNOWN"],
  ["typed UAV dimension", "typed-uav-compute", "declarations", "u4", 0, low(11, 5, 8), /dcl_uav_typed_texture2darray \(snorm,snorm,snorm,snorm\) u4/],
  ["typed UAV coherence bit", "typed-uav-compute", "declarations", "u1", 0, low(16, 1, 1), /dcl_uav_typed_texture2d_glc .* u1/],
  ["raw UAV coherence bit", "buffer-uav-compute", "declarations", "u2", 0, low(16, 1, 1), /dcl_uav_raw_glc u2/],
  ["structured UAV counter bit", "buffer-uav-compute", "declarations", "u0", 0, low(23, 1, 1), /dcl_uav_structured_opc u0, 24/],
  ["structured UAV stride", "buffer-uav-compute", "declarations", "u5", 12, () => 32, /dcl_uav_structured u5, 32/],
  ["instruction dimension", "typed-return-pixel", "usages", "t2", 4, low(6, 5, 5), /^ld\|texture3d\|\(sint,sint,sint,sint\)\|t2$/, "CONTRADICT"],
  ["instruction return type", "typed-return-pixel", "usages", "t3", 8, low(6, 16, 0x3333), /^ld\|texture2d\|\(sint,sint,sint,sint\)\|t3$/, "CONTRADICT"],
  ["instruction stride", "buffer-uav-compute", "usages", "t1", 4, low(11, 12, 28), /^ld_structured\|structured_buffer 28\|[^|]*\|t1$/]
];

test("expanded compiler evidence (opt-in EIGETSU_FXC)", {skip: !fxc && "Set EIGETSU_FXC to the absolute path of a locally installed Microsoft fxc.exe"}, async t => {
  assert.ok(isAbsolute(fxc), "EIGETSU_FXC must be an absolute executable path");
  const temp = await mkdtemp(join(tmpdir(), "eigetsu-binding-audit-"));
  const emitted = new Set();
  const compile = (name, target, out, level = "/O3") => {
    const result = run(fxc, ["/nologo", "/T", target + "_5_0", "/E", "main", level, "/Fo", out, source(name)]);
    if (result.status === 0) emitted.add(sha(readFileSync(out)));
    return result;
  };
  const disassemble = blob => {
    assert.ok(emitted.has(sha(readFileSync(blob))), "fxc may only read its own unmodified output");
    const result = run(fxc, ["/nologo", "/dumpbin", blob]);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const built = new Map();
  try {
    t.diagnostic("fxc SHA-256 " + sha(await readFile(fxc)));
    for (const spec of CASES) await t.test(spec.name, async st => {
      const text = await readFile(source(spec.name), "utf8");
      const blob = join(temp, spec.name + ".dxbc"), again = join(temp, "again.dxbc");
      for (const out of [blob, again]) {
        const result = compile(spec.name, spec.target, out);
        assert.equal(result.status, 0, result.stderr);
      }
      const bytes = await readFile(blob), asm = disassemble(blob);
      assert.ok(bytes.equals(await readFile(again)), "recompilation is byte-identical");
      st.diagnostic("source " + sha(text) + "; DXBC " + sha(bytes) + "; dumpbin " + sha(asm));
      assert.deepEqual(containerDigest(bytes), bytes.subarray(4, 20), "container digest");
      built.set(spec.name, {blob, bytes, asm});

      const d = describeShaderBindings(bytes);
      assert.deepEqual([d.errors, d.unsupported, d.stage, d.layoutAuthority], [[], [], spec.target, "UNVERIFIED"]);
      assert.equal(d.status, spec.target === "cs" ? "UNSUPPORTED" : "UNKNOWN");
      // 1. The hand-written descriptors.
      const slots = list => list.map(entry => entry.space + (entry.bindPoint ?? entry.register)).sort();
      assert.deepEqual(slots(d.bindings), spec.bindings.map(([, slot]) => slot).sort());
      assert.deepEqual(slots(d.declarations), slots(d.bindings));
      for (const [name, slot, type, ...rest] of spec.bindings) {
        const b = d.bindings.find(entry => entry.space + entry.bindPoint === slot), c = d.declarations.find(entry => entry.space + entry.register === slot);
        const range = /^(.*)\[(\d+)\]$/.exec(name), base = range ? slot[0] + (slot.slice(1) - range[2]) : slot;
        assert.match(text, new RegExp("\\b" + (range?.[1] ?? name) + "\\b[^;{]*\\bregister\\(" + base + "\\)"));
        assert.deepEqual([b.name, b.typeName, b.bindCount], [name, type, 1]);
        if (type === "cbuffer") assert.equal(c.registerCount, rest[0]);
        else if (type === "sampler") assert.deepEqual([b.comparison, c.modeName], [rest[0] === "comparison", rest[0]]);
        else if (["texture", "uav_rwtyped"].includes(type)) {
          assert.deepEqual([b.dimensionName, b.returnTypeName, b.textureComponents], rest.slice(0, 3));
          assert.deepEqual([c.kind, c.dimensionName, c.returnTypeName], ["typed", ...rest.slice(0, 2)]);
          if (rest.length > 3) assert.deepEqual([b.sampleCount, c.sampleCount], [rest[3], rest[3]]);
        } else if (rest.length) assert.deepEqual([c.kind, b.sampleCount, c.stride], ["structured", rest[0], rest[0]]);
        else assert.equal(c.kind, "raw");
        if (slot[0] === "u") assert.deepEqual([c.globallyCoherent, c.rasterizerOrdered], [(spec.coherent ?? []).includes(slot), (spec.ordered ?? []).includes(slot)]);
        if (slot[0] === "u" && c.kind === "structured") assert.equal(c.hasCounter, (spec.counter ?? []).includes(slot));
      }
      for (const [slot, names] of Object.entries(spec.uses ?? {})) {
        const used = d.usages.filter(u => u.space + u.register === slot).map(u => u.operation.startsWith("opcode ") ? MNEMONICS[u.opcode] : u.operation);
        assert.deepEqual([...new Set(used)].sort(), names, slot);
      }
      assert.deepEqual(d.usages.filter(u => u.element?.relative).map(u => [u.space + u.register, u.element.base]), spec.relative ?? []);
      assert.deepEqual(d.usages.filter(u => u.dynamic), []);
      assert.deepEqual(d.pairings.map(p => p.resource + " " + p.sampler).sort(), [...spec.pairs ?? []].sort());
      // 2. Every table row, declaration and resource operand of the disassembly,
      // also without optimisation.
      matchesDisassembly(d, asm);
      assert.equal(compile(spec.name, spec.target, again, "/Od").status, 0);
      matchesDisassembly(describeShaderBindings(await readFile(again)), disassemble(again));

      // The audit's own verdicts: nothing is authoritative, compute and UAVs are declined.
      const other = spec.target === "ps" ? "vs" : "ps", r = auditShaderBindings(bytes), wrong = auditShaderBindings(bytes, {stage: other});
      if (spec.target === "cs") {
        for (const report of [r, wrong]) assert.deepEqual([report.status, report.conditionalStatus, report.registers], ["UNSUPPORTED", "UNSUPPORTED", []]);
        return;
      }
      assert.deepEqual([r.errors, r.conditionalStatus, r.status], [[], spec.verdict, spec.verdict === "UNSUPPORTED" ? "UNSUPPORTED" : "UNKNOWN"]);
      for (const entry of r.registers) {
        const slot = entry.space + entry.register, expected = entry.space === "u" ? "UNSUPPORTED" : (spec.unknown ?? []).includes(slot) ? "UNKNOWN" : "AGREE";
        assert.deepEqual([slot, entry.conditionalStatus, entry.compared], [slot, expected, entry.space !== "u"]);
      }
      assert.deepEqual([wrong.conditionalStatus, wrong.status], ["CONTRADICT", "UNKNOWN"]);
    });

    await t.test("one-field mutations move only the predicted field", async st => {
      const lines = d => [...d.bindings.map(tableRow), ...d.declarations.map(declarationLine), ...usageLines(d.usages)];
      for (const [label, name, list, slot, offset, change, expected, verdict] of MUTATIONS) await st.test(label, () => {
        const original = built.get(name), d = describeShaderBindings(original.bytes), bytes = Buffer.from(original.bytes);
        const at = d[list].find(entry => entry.space + (entry.bindPoint ?? entry.register) === slot).at + offset;
        const before = bytes.readUInt32LE(at), after = change(before) >>> 0;
        assert.notEqual(after, before);
        bytes.writeUInt32LE(after, at);
        containerDigest(bytes).copy(bytes, 4);
        const described = describeShaderBindings(bytes), left = lines(d), now = lines(described);
        assert.deepEqual(described.errors, []);
        assert.equal(now.length, left.length);
        const changed = now.filter(line => !left.includes(line) || !left.splice(left.indexOf(line), 1));
        assert.equal(changed.length, 1, changed.join("\n"));
        assert.match(changed[0], expected);
        const r = auditShaderBindings(bytes);
        assert.equal(r.conditionalStatus, verdict ?? "UNSUPPORTED");
        assert.ok(["UNKNOWN", "UNSUPPORTED"].includes(r.status));
      });
    });

    await t.test("fxc is never given bytes it did not emit", () => {
      assert.throws(() => disassemble(source("typed-return-pixel")), /only read its own unmodified output/);
    });

    await t.test("wrong-stage and spliced programs are refused", () => {
      const compute = built.get("typed-uav-compute").bytes, pixel = built.get("typed-return-pixel").bytes;
      const splice = (from, rdef) => container(chunksOf(from).map(([type, data]) => [type, type === "RDEF" ? chunksOf(rdef).find(([tag]) => tag === "RDEF")[1] : data]));
      const relabel = (bytes, stage) => container(chunksOf(bytes).map(([type, data]) => {
        const copy = Buffer.from(data);
        if (type === "SHEX") copy.writeUInt16LE(stage, 2);
        return [type, copy];
      }));
      for (const bad of [splice(compute, pixel), splice(pixel, compute), relabel(compute, 0), relabel(pixel, 5), relabel(pixel, 1)]) {
        const d = describeShaderBindings(bad);
        assert.deepEqual([d.status, d.errors, d.bindings, d.declarations], ["UNSUPPORTED", ["RDEF and SHEX describe different targets."], [], []]);
      }
      assert.equal(auditShaderBindings(splice(pixel, compute)).conditionalStatus, "CONTRADICT");
      assert.equal(auditShaderBindings(relabel(pixel, 1)).conditionalStatus, "CONTRADICT");
      assert.match(describeShaderBindings(relabel(pixel, 2)).errors[0], /Only SM5.0/);
    });

    // Decoder only: these altered blobs are never handed to fxc.
    await t.test("a wrong RDEF minor version is refused", () => {
      for (const name of ["typed-return-pixel", "typed-uav-compute"]) {
        const bytes = container(chunksOf(built.get(name).bytes).map(([type, data]) => {
          const copy = Buffer.from(data);
          if (type === "RDEF") copy.writeUInt32LE(copy.readUInt32LE(16) + 1, 16);
          return [type, copy];
        }));
        const d = describeShaderBindings(bytes), r = auditShaderBindings(bytes);
        assert.deepEqual([d.status, d.errors, d.bindings, d.declarations], ["UNSUPPORTED", ["RDEF and SHEX describe different targets."], [], []]);
        assert.notEqual(r.conditionalStatus, "AGREE");
        assert.ok(["UNKNOWN", "UNSUPPORTED"].includes(r.status));
      }
    });

    await t.test("fxc rejects a relative resource-array index", async () => {
      const result = compile("rejected-dynamic-resource-pixel", "ps", join(temp, "rejected.dxbc"));
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /error X3512/);
    });

    await t.test("D3DReflect reads the same binding numbers", {skip: !reflector && "Set EIGETSU_D3DREFLECT to a built compiler-fixtures/reflect.cs"}, () => {
      const names = [...built.keys()];
      const result = run(reflector, [join(dirname(fxc), "d3dcompiler_47.dll"), ...names.map(name => built.get(name).blob)]);
      assert.equal(result.status, 0, result.stderr);
      const expected = names.flatMap(name => ["# " + name, ...describeShaderBindings(built.get(name).bytes).bindings
        .map(b => [b.name, b.type, b.returnType, b.dimension, b.sampleCount, b.bindPoint, b.bindCount, b.flags].join(" "))]);
      assert.deepEqual(result.stdout.trim().split(/\r?\n/), expected);
    });
  } finally {
    await rm(temp, {recursive: true, force: true});
  }
});
