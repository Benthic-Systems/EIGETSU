// SPDX-License-Identifier: GPL-3.0-only
// Opt-in independent compiler oracle for the offline binding audit. The only
// inputs are the original HLSL files in compiler-fixtures. No renderer or game
// data. Compute, UAV, array and relative-index cases are in expanded.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {isAbsolute, join} from "node:path";
import {fileURLToPath} from "node:url";
import {auditShaderBindings} from "../src/binding-audit.js";
import "./compiler-fixtures/expanded.mjs";

const fxc = process.env.EIGETSU_FXC;
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const fixture = name => fileURLToPath(new URL("./compiler-fixtures/" + name + ".hlsl", import.meta.url));
// Expected bindings come from the HLSL register and packoffset clauses, not
// from the audit or its hand-built fixture encoder. Microsoft's /dumpbin
// output is separately checked against these expectations.
const cases = [
  {name: "typed-pixel", target: "ps", bindings: [
    ["Params", "b3", "cbuffer", /dcl_constantbuffer CB3\[2\], immediateIndexed/i, ["opcode 56", "opcode 56"]],
    ["ColorImage", "t5", "texture", /dcl_resource_texture2d \(float,float,float,float\) t5\b/, ["sample"]],
    ["LinearSampler", "s2", "sampler", /dcl_sampler s2, mode_default/, ["sample"]]
  ], asm: [/float4 tint;\s*\/\/ Offset:\s*0 Size:\s*16/, /float scale;\s*\/\/ Offset:\s*16 Size:\s*4/,
    /sample_indexable\(texture2d\).*\bt5\.xyzw, s2\b/, /\bcb3\[0\]\.xyzw/i, /\bcb3\[1\]\.xxxx/i],
    pairings: [["t5", "s2", "sample"]]},
  {name: "typed-vertex", target: "vs", bindings: [
    ["VertexParams", "b6", "cbuffer", /dcl_constantbuffer CB6\[1\], immediateIndexed/i, ["opcode 0"]],
    ["HeightImage", "t9", "texture", /dcl_resource_texture2d \(float,float,float,float\) t9\b/, ["ld"]]
  ], asm: [/float4 offset;\s*\/\/ Offset:\s*0 Size:\s*16/, /ld_indexable\(texture2d\).*\bt9\.xyzw/, /\bcb6\[0\]\.xyzw/i],
    pairings: []},
  {name: "comparison-msaa-pixel", target: "ps", bindings: [
    ["ShadowImage", "t7", "texture", /dcl_resource_texture2d \(float,float,float,float\) t7\b/, ["sample_c_lz"]],
    ["MsImage", "t12", "texture", /dcl_resource_texture2dms\(4\) \(float,float,float,float\) t12\b/, ["ld_ms"]],
    ["CompareSampler", "s4", "sampler", /dcl_sampler s4, mode_comparison/, ["sample_c_lz"]]
  ], asm: [/ldms_indexable\(texture2dms\).*\bt12\.xyzw/, /sample_c_lz_indexable\(texture2d\).*\bt7\.xxxx, s4\b/],
    pairings: [["t7", "s4", "sample_c_lz"]]},
  {name: "buffer-pixel", target: "ps", bindings: [
    ["Items", "t10", "structured", /dcl_resource_structured t10, 32\b/, ["ld_structured"]],
    ["RawData", "t16", "byteaddress", /dcl_resource_raw t16\b/, ["ld_raw"]],
    ["TypedData", "t20", "texture", /dcl_resource_buffer \(uint,uint,uint,uint\) t20\b/, ["ld"]]
  ], asm: [/\$Element;\s*\/\/ Offset:\s*0 Size:\s*32/, /ld_structured_indexable\(structured_buffer, stride=32\).*\bt10\.xyzw/,
    /ld_raw_indexable\(raw_buffer\).*\bt16\.xyzw/, /ld_indexable\(buffer\).*\bt20\.xyzw/],
    pairings: []}
];

function expectCbuffer(report, name, size, vars) {
  const record = report.reflection.cbuffers.find(entry => entry.name === name);
  assert.ok(record);
  assert.equal(record.size, size);
  assert.deepEqual(record.variables.map(v => [v.name, v.offset, v.size, v.className, v.baseTypeName, v.rows, v.columns]), vars);
}

test("independently compiled SM5.0 bindings (opt-in EIGETSU_FXC)", {skip: !fxc && "Set EIGETSU_FXC to the absolute path of a locally installed Microsoft fxc.exe"}, async t => {
  assert.ok(isAbsolute(fxc), "EIGETSU_FXC must be an absolute executable path");
  const temp = await mkdtemp(join(tmpdir(), "eigetsu-binding-audit-"));
  try {
    const compilerBytes = await readFile(fxc);
    t.diagnostic("fxc SHA-256: " + sha(compilerBytes));
    for (const spec of cases) await t.test(spec.name, async st => {
      const source = fixture(spec.name), blob = join(temp, spec.name + ".dxbc");
      const input = await readFile(source);
      execFileSync(fxc, ["/nologo", "/T", spec.target + "_5_0", "/E", "main", "/O3", "/Fo", blob, source], {timeout: 30000, windowsHide: true});
      const bytes = await readFile(blob);
      const dump = execFileSync(fxc, ["/nologo", "/dumpbin", blob], {timeout: 30000, windowsHide: true});
      const asm = dump.toString("utf8").replace(/\r\n/g, "\n");
      assert.match(asm, new RegExp("^" + spec.target + "_5_0$", "m"));
      st.diagnostic("source " + sha(input) + "; DXBC " + sha(bytes) + "; dumpbin " + sha(dump));
      const r = auditShaderBindings(bytes, {stage: spec.target});
      assert.equal(r.stage, spec.target);
      assert.equal(r.layoutAuthority, "UNVERIFIED");
      assert.equal(r.status, "UNKNOWN");
      assert.equal(r.conditionalStatus, "AGREE");
      assert.deepEqual(r.errors, []);
      assert.equal(r.reflection.bindings.length, spec.bindings.length);
      assert.equal(r.registers.length, spec.bindings.length);
      for (const [name, slot, type, declaration, operations] of spec.bindings) {
        // HLSL explicitly declared this slot. Microsoft's disassembly independently
        // names the binding as well as exposing its SHEX declaration and usages.
        assert.match(input.toString("utf8"), new RegExp("\\bregister\\(" + slot + "\\)"));
        const asmSlot = slot.replace(/^b/, "cb");
        assert.match(asm, new RegExp("^//\\s*" + name + "\\s+[^\\n]*\\b" + asmSlot + "\\s+1\\s*$", "mi"));
        assert.match(asm, declaration);
        const entry = r.registers.find(entry => entry.key === spec.target + ":" + slot);
        assert.ok(entry, slot);
        assert.deepEqual([entry.status, entry.conditionalStatus, entry.compared], ["UNKNOWN", "AGREE", true]);
        assert.deepEqual(entry.sources, {reflection: 1, declaration: 1, instruction: operations.length});
        assert.deepEqual(entry.reflection.map(b => [b.name, b.typeName, b.bindCount, b.space + b.bindPoint]), [[name, type, 1, slot]]);
        assert.deepEqual(entry.usage.map(u => u.operation), operations);
      }
      for (const instruction of spec.asm) assert.match(asm, instruction);
      assert.deepEqual(r.pairings.map(p => [p.resource, p.sampler, p.operation]), spec.pairings);
      for (const p of r.pairings) assert.deepEqual([p.status, p.conditionalStatus], ["UNKNOWN", "SINGLE_SOURCE"]);
      const binding = name => r.reflection.bindings.find(b => b.name === name);
      const reg = slot => r.registers.find(entry => entry.key === spec.target + ":" + slot);
      if (spec.name === "typed-pixel") {
        expectCbuffer(r, "Params", 32, [["tint", 0, 16, "vector", "float", 1, 4], ["scale", 16, 4, "scalar", "float", 1, 1]]);
        assert.equal(reg("b3").declarations[0].registerCount, 2);
        assert.deepEqual(reg("b3").usage.map(u => u.element.base), [0, 1]);
        assert.deepEqual([binding("ColorImage").dimensionName, binding("ColorImage").returnTypeName, binding("ColorImage").textureComponents], ["texture2d", "float", 4]);
      }
      if (spec.name === "typed-vertex") {
        expectCbuffer(r, "VertexParams", 16, [["offset", 0, 16, "vector", "float", 1, 4]]);
        assert.equal(reg("b6").declarations[0].registerCount, 1);
        assert.equal(reg("b6").usage[0].element.base, 0);
      }
      if (spec.name === "comparison-msaa-pixel") {
        assert.equal(binding("CompareSampler").comparison, true);
        assert.equal(reg("s4").declarations[0].modeName, "comparison");
        assert.deepEqual([binding("MsImage").dimensionName, binding("MsImage").sampleCount], ["texture2dms", 4]);
        assert.equal(reg("t12").declarations[0].sampleCount, 4);
      }
      if (spec.name === "buffer-pixel") {
        assert.equal(binding("Items").sampleCount, 32);
        assert.equal(reg("t10").declarations[0].stride, 32);
        assert.equal(reg("t10").usage[0].stride, 32);
        assert.equal(reg("t16").declarations[0].kind, "raw");
        assert.equal(binding("TypedData").returnTypeName, "uint");
        assert.equal(reg("t20").declarations[0].returnTypeName, "uint");
        assert.deepEqual(r.reflection.cbuffers.map(c => [c.name, c.typeName, c.size]), [["Items", "resource_bind_info", 32]]);
      }
      // Negative control on identical, unmodified compiler output: wrong caller
      // stage must contradict, never silently become authoritative.
      const wrong = auditShaderBindings(bytes, {stage: spec.target === "ps" ? "vs" : "ps"});
      assert.equal(wrong.conditionalStatus, "CONTRADICT");
      assert.equal(wrong.status, "UNKNOWN");
    });
  } finally {
    // Only the unique directory created by mkdtemp above, never a caller path.
    await rm(temp, {recursive: true, force: true});
  }
});
