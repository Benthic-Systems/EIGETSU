// SPDX-License-Identifier: GPL-3.0-only
// Synthetic-only tests for the DXBC binding audit. No corpus path is read.
import test from "node:test";
import assert from "node:assert/strict";
import {readFile, readdir} from "node:fs/promises";
import {auditShaderBindings, auditShaderStages, describeShaderBindings, BINDING_STATUS} from "../src/binding-audit.js";
import {translateShaderPair} from "../src/dxbc-glsl.js";
import {dxbcInstruction, dxbcDescriptor, dxbcRegisterType as R, dxbcP1Pair, dxbcP3Pair} from "./dxbc-fixtures.mjs";
import {
  INPUT, REFLECTED, SHEX, RETURN, REVIEW_CASES, AGREEING_BINDINGS, p3With, program, richRdef, shex, container, chunksOf,
  replaceRdef, texture, sampler, cbufferBinding, vec4Variable, dclTexture, dclStructured, dclRaw, dclSampler, dclCbuffer,
  readCbuffer, readCbufferRelative, sample, sampleC, sampleRelative, loadStructured, ret
} from "./binding-audit-fixtures.mjs";

const {AGREE, CONTRADICT, SINGLE_SOURCE, UNSUPPORTED, UNKNOWN} = BINDING_STATUS;
const audit = options => auditShaderBindings(program(options));
const register = (report, key) => report.registers.find(entry => entry.key === key) ?? assert.fail("no register " + key);
const check = (report, key, name) => register(report, key).checks.find(entry => entry.check === name) ?? assert.fail("no check " + name + " on " + key);
const programCheck = (report, name) => report.program.find(entry => entry.check === name) ?? assert.fail("no program check " + name);
const statuses = report => Object.fromEntries(report.registers.map(entry => [entry.key, entry.conditionalStatus]));
const simple = (extra = {}, declaration = {}) => audit({rdef: {bindings: [texture(0, extra)]}, code: [dclTexture(0, declaration)]});

test("the agreeing control and all eight reviewer cases", async t => {
  const control = p3With({bindings: AGREEING_BINDINGS});
  const expected = translateShaderPair(control);
  const clean = auditShaderBindings(control.ps, {stage: "ps"});
  assert.equal(clean.conditionalStatus, AGREE);
  assert.deepEqual(statuses(clean), {"ps:t0": AGREE, "ps:s0": AGREE});
  assert.equal(REVIEW_CASES.length, 8);
  const omitted = REVIEW_CASES.filter(entry => entry.check === "presence");
  assert.equal(omitted.length, 3);
  for (const entry of REVIEW_CASES) await t.test(entry.name, () => {
    const pair = p3With(entry);
    // The translator still accepts the pair and emits the same result.
    assert.deepEqual(translateShaderPair(pair), expected);
    const report = auditShaderBindings(pair.ps, {stage: "ps"});
    // A register missing from RDEF is flagged, but not proven wrong.
    const expectedStatus = omitted.includes(entry) ? UNKNOWN : CONTRADICT;
    assert.equal(report.status, UNKNOWN);
    assert.equal(report.conditionalStatus, expectedStatus);
    const failed = check(report, entry.key, entry.check);
    assert.equal(failed.conditionalStatus, expectedStatus);
    assert.equal(failed.undecidable, omitted.includes(entry) ? true : undefined);
    assert.ok(failed.evidence.length);
    assert.deepEqual(report.errors, []);
  });
});

test("a moved binding leaves the reflected register single-source", () => {
  const report = auditShaderBindings(p3With(REVIEW_CASES[2]).ps);
  assert.deepEqual(statuses(report), {"ps:t0": UNKNOWN, "ps:t7": SINGLE_SOURCE, "ps:s0": AGREE});
});

test("dimension enums are compared by name, never by raw code", () => {
  for (const [name, reflected] of Object.entries(REFLECTED)) {
    for (const [other, declared] of Object.entries(SHEX).filter(([, code]) => code <= 10)) {
      const report = simple({dimension: reflected, sampleCount: 0}, {dimension: declared});
      const result = check(report, "ps:t0", "dimension");
      assert.equal(result.conditionalStatus, name === other ? AGREE : CONTRADICT, name + " vs " + other);
    }
  }
  const {evidence} = check(simple(), "ps:t0", "dimension");
  assert.deepEqual(evidence.map(({source, raw, value}) => [source, raw, value]), [["RDEF", 4, "texture2d"], ["SHEX_DECLARATION", 3, "texture2d"]]);
  // Equal raw codes are a contradiction: reflection 3 is texture1darray.
  assert.equal(simple({dimension: 3}, {dimension: 3}).conditionalStatus, CONTRADICT);
  assert.equal(check(simple({dimension: 0}), "ps:t0", "dimension").conditionalStatus, UNKNOWN);
  assert.equal(check(simple({dimension: 77}), "ps:t0", "dimension").conditionalStatus, UNKNOWN);
});

test("provenance points at the bytes it quotes", () => {
  const bytes = program({rdef: {bindings: [texture(3)]}, code: [dclTexture(3), dclSampler(0), sample(3, 0)]});
  const report = auditShaderBindings(bytes);
  const [reflected, declared] = check(report, "ps:t3", "dimension").evidence;
  assert.equal(bytes.readUInt32LE(reflected.at + 12), reflected.raw);
  assert.equal((bytes.readUInt32LE(declared.at) >>> 11) & 0x1f, declared.raw);
  const [used] = check(report, "ps:t3", "usage-dimension").evidence;
  assert.equal(bytes.readUInt32LE(used.at) & 0x7ff, 69);
});

test("return types, mixed components and sample counts", () => {
  for (const type of ["unorm", "snorm", "sint", "uint", "float"]) {
    assert.equal(simple({returnType: RETURN[type]}, {type: RETURN[type]}).conditionalStatus, AGREE, type);
  }
  assert.equal(check(simple({returnType: RETURN.mixed}), "ps:t0", "return-type").conditionalStatus, UNSUPPORTED);
  assert.equal(check(simple({returnType: 0}), "ps:t0", "return-type").conditionalStatus, UNKNOWN);
  const ms = (reflected, samples) => check(simple({dimension: REFLECTED.texture2dms, sampleCount: reflected}, {dimension: SHEX.texture2dms, samples}), "ps:t0", "sample-count");
  assert.equal(ms(4, 4).conditionalStatus, AGREE);
  assert.equal(ms(8, 4).conditionalStatus, CONTRADICT);
  assert.equal(ms(0, 4).conditionalStatus, UNKNOWN);
  assert.equal(ms(0, 4).undecidable, true);
});

test("every previously dropped reflection field is exposed", () => {
  const {reflection} = audit({rdef: {
    bindings: [texture(2, {sampleCount: 9, flags: 5, bindCount: 2}), cbufferBinding(1)],
    cbuffers: [{name: "Globals", size: 80, flags: 1, type: 0, variables: [{name: "m", offset: 16, size: 64, flags: 2, classCode: 2, baseType: 3, rows: 4, columns: 4}]}]
  }});
  const [t] = reflection.bindings, [c] = reflection.cbuffers, [v] = c.variables;
  assert.deepEqual([t.returnTypeName, t.dimensionName, t.sampleCount, t.flags, t.textureComponents, t.comparison, t.bindCount],
    ["float", "texture2d", 9, 5, 2, false, 2]);
  assert.deepEqual([c.size, c.flags, c.typeName], [80, 1, "cbuffer"]);
  assert.deepEqual([v.className, v.baseTypeName, v.rows, v.columns, v.elements, v.members, v.offset, v.size, v.flags],
    ["matrix_rows", "float", 4, 4, 0, 0, 16, 64, 2]);
});

test("array ranges cover both endpoints and nothing beyond them", () => {
  const report = audit({rdef: {bindings: [texture(2, {bindCount: 4})]}, code: [1, 2, 5, 6].map(i => dclTexture(i))});
  assert.deepEqual(statuses(report), {"ps:t1": UNKNOWN, "ps:t2": AGREE, "ps:t3": SINGLE_SOURCE, "ps:t4": SINGLE_SOURCE, "ps:t5": AGREE, "ps:t6": UNKNOWN});
  // The last legal slot of the register space, then one past it.
  assert.equal(audit({rdef: {bindings: [texture(120, {bindCount: 8})]}, code: [dclTexture(127)]}).registers.at(-1).conditionalStatus, AGREE);
  const past = audit({rdef: {bindings: [texture(120, {bindCount: 9})]}, code: [dclTexture(127)]});
  assert.match(past.errors[0], /exceeds the SM5\.0 register space/);
  assert.equal(past.conditionalStatus, UNKNOWN);
  assert.equal(audit({rdef: {bindings: [texture(0xffffffff, {bindCount: 2})]}}).errors.length, 1);
  const unbounded = audit({rdef: {bindings: [texture(0, {bindCount: 0})]}, code: [dclTexture(0)]});
  assert.equal(unbounded.conditionalStatus, UNSUPPORTED);
  assert.equal(check(unbounded, "ps:t0", "presence").conditionalStatus, UNKNOWN);
});

test("unused resources are not called wrong", () => {
  const declaredOnlyUnused = audit({rdef: {bindings: [texture(0)]}, code: [dclTexture(0)]});
  assert.equal(register(declaredOnlyUnused, "ps:t0").sources.instruction, 0);
  assert.equal(declaredOnlyUnused.conditionalStatus, AGREE);
  const reflectedOnly = audit({rdef: {bindings: [texture(0)]}});
  assert.equal(reflectedOnly.conditionalStatus, UNKNOWN);
  assert.equal(register(reflectedOnly, "ps:t0").conditionalStatus, SINGLE_SOURCE);
  assert.equal(check(reflectedOnly, "ps:t0", "presence").undecidable, true);
  // D3D_SIF_UNUSED is a known flag; 0x20 is not in the enum.
  const flagged = simple({flags: 0x1c});
  assert.deepEqual([flagged.conditionalStatus, flagged.reflection.bindings[0].unused], [AGREE, true]);
  assert.equal(check(simple({flags: 0x2c}), "ps:t0", "flags").conditionalStatus, UNKNOWN);
  const usedAnyway = audit({rdef: {bindings: [texture(0, {flags: 0x1c}), sampler(0)]}, code: [dclTexture(0), dclSampler(0), sample(0, 0)]});
  assert.equal(check(usedAnyway, "ps:t0", "unused-flag").undecidable, true);
});

test("many-to-many sampler pairings are listed and never inferred", () => {
  const report = audit({
    rdef: {bindings: [texture(0), texture(1), sampler(0), sampler(1)]},
    code: [dclTexture(0), dclTexture(1), dclSampler(0), dclSampler(1), sample(0, 0), sample(0, 1), sample(1, 0), sample(1, 0)]
  });
  assert.equal(report.conditionalStatus, AGREE);
  assert.deepEqual(report.pairings.map(p => [p.resource, p.sampler, p.count, p.conditionalStatus]),
    [["t0", "s0", 1, SINGLE_SOURCE], ["t0", "s1", 1, SINGLE_SOURCE], ["t1", "s0", 2, SINGLE_SOURCE]]);
});

test("conflicting names and registers", () => {
  const two = audit({rdef: {bindings: [texture(0, {name: "a"}), texture(0, {name: "b"})]}, code: [dclTexture(0)]});
  assert.equal(check(two, "ps:t0", "reflection-unique").conditionalStatus, CONTRADICT);
  const overlap = audit({rdef: {bindings: [texture(0, {name: "a", bindCount: 3}), texture(2, {name: "b"})]}, code: [0, 1, 2].map(i => dclTexture(i))});
  assert.deepEqual(statuses(overlap), {"ps:t0": AGREE, "ps:t1": AGREE, "ps:t2": CONTRADICT});
  const repeated = audit({rdef: {bindings: [texture(0), texture(0)]}, code: [dclTexture(0)]});
  assert.equal(repeated.conditionalStatus, UNKNOWN);
  const alias = audit({rdef: {bindings: [texture(0, {name: "a"}), texture(1, {name: "a"})]}, code: [dclTexture(0), dclTexture(1)]});
  assert.deepEqual(statuses(alias), {"ps:t0": UNKNOWN, "ps:t1": UNKNOWN});
  // A texture and a sampler may share a name: the spaces are separate.
  assert.equal(audit({rdef: {bindings: [texture(0, {name: "x"}), sampler(0, {name: "x"})]}, code: [dclTexture(0), dclSampler(0)]}).conditionalStatus, AGREE);
});

test("duplicate and missing declarations", () => {
  const bindings = [texture(0), sampler(0)];
  assert.equal(audit({rdef: {bindings}, code: [dclTexture(0), dclTexture(0), dclSampler(0)]}).conditionalStatus, UNKNOWN);
  assert.equal(check(audit({rdef: {bindings}, code: [dclTexture(0), dclTexture(0, {type: RETURN.uint})]}), "ps:t0", "declaration-unique").conditionalStatus, CONTRADICT);
  assert.equal(check(audit({rdef: {bindings}, code: [dclSampler(0), sample(0, 0)]}), "ps:t0", "usage-declared").conditionalStatus, CONTRADICT);
});

test("comparison samplers across reflection, declaration and instruction", () => {
  const run = (flags, comparison, use) => audit({rdef: {bindings: [texture(0), sampler(0, {flags})]}, code: [dclTexture(0), dclSampler(0, comparison), use(0, 0)]});
  assert.equal(run(2, true, sampleC).conditionalStatus, AGREE);
  assert.equal(check(run(0, true, sampleC), "ps:s0", "sampler-mode").conditionalStatus, CONTRADICT);
  assert.equal(check(run(2, false, sampleC), "ps:s0", "sampler-mode").conditionalStatus, CONTRADICT);
  assert.equal(check(run(0, false, sampleC), "ps:s0", "usage-sampler-mode").conditionalStatus, CONTRADICT);
  const ordinary = check(run(2, true, sample), "ps:s0", "usage-sampler-mode");
  assert.deepEqual([ordinary.conditionalStatus, ordinary.undecidable], [UNKNOWN, true]);
});

test("instruction modifiers and opcodes are checked against the declaration", () => {
  const bindings = [texture(0), sampler(0)];
  const use = instruction => audit({rdef: {bindings}, code: [dclTexture(0), dclSampler(0), instruction]});
  assert.equal(check(use(sample(0, 0, {dimension: SHEX.texture3d})), "ps:t0", "usage-dimension").conditionalStatus, CONTRADICT);
  assert.equal(check(use(sample(0, 0, {dimension: 0})), "ps:t0", "usage-dimension").conditionalStatus, UNKNOWN);
  assert.equal(check(use(loadStructured(0)), "ps:t0", "usage-operation").conditionalStatus, CONTRADICT);
  const buffer = audit({rdef: {bindings: [texture(0, {dimension: REFLECTED.buffer}), sampler(0)]},
    code: [dclTexture(0, {dimension: SHEX.buffer}), dclSampler(0), sample(0, 0, {dimension: SHEX.buffer})]});
  assert.equal(check(buffer, "ps:t0", "usage-operation").conditionalStatus, CONTRADICT);
});

test("structured, raw and tbuffer bindings", () => {
  const structured = {type: INPUT.structured, returnType: RETURN.mixed, dimension: REFLECTED.buffer};
  const run = stride => audit({rdef: {bindings: [texture(0, structured)]}, code: [dclStructured(0, 16), loadStructured(0, stride)]});
  assert.equal(run(16).conditionalStatus, AGREE);
  assert.equal(check(run(32), "ps:t0", "usage-stride").conditionalStatus, CONTRADICT);
  assert.equal(audit({rdef: {bindings: [texture(0, {...structured, type: INPUT.raw})]}, code: [dclRaw(0)]}).conditionalStatus, AGREE);
  assert.equal(audit({rdef: {bindings: [texture(0, structured)]}, code: [dclRaw(0)]}).conditionalStatus, CONTRADICT);
  assert.equal(simple({type: INPUT.tbuffer}).conditionalStatus, UNSUPPORTED);
  assert.equal(simple({type: 40}).conditionalStatus, UNSUPPORTED);
});

const cbufferAudit = ({declared = 4, size = 64, variables = [0, 1, 2, 3].map(i => vec4Variable(i)), type = 0, code = [], bindingName = "Globals", name = "Globals"} = {}) =>
  audit({rdef: {bindings: [cbufferBinding(0, bindingName)], cbuffers: [{name, size, type, variables}]}, code: [dclCbuffer(0, declared), ...code]});

test("smaller, equal and larger constant-buffer declarations", () => {
  assert.equal(cbufferAudit({code: [readCbuffer(0, 3)]}).conditionalStatus, AGREE);
  const smaller = check(cbufferAudit({declared: 3}), "ps:b0", "cbuffer-size");
  assert.deepEqual([smaller.conditionalStatus, smaller.undecidable], [UNKNOWN, true]);
  assert.equal(check(cbufferAudit({declared: 5}), "ps:b0", "cbuffer-size").conditionalStatus, CONTRADICT);
  assert.equal(check(cbufferAudit({declared: 0}), "ps:b0", "cbuffer-size").conditionalStatus, UNSUPPORTED);
  // 52 bytes still occupy four registers.
  assert.equal(check(cbufferAudit({size: 52, variables: []}), "ps:b0", "cbuffer-size").conditionalStatus, AGREE);
  assert.equal(check(cbufferAudit({code: [readCbuffer(0, 4)]}), "ps:b0", "usage-extent").conditionalStatus, CONTRADICT);
  const relative = check(cbufferAudit({code: [readCbufferRelative(0, 1)]}), "ps:b0", "usage-extent");
  assert.deepEqual([relative.conditionalStatus, relative.undecidable], [UNKNOWN, true]);
});

test("constant-buffer record and variable types", () => {
  assert.equal(check(cbufferAudit({type: 1}), "ps:b0", "cbuffer-type").conditionalStatus, CONTRADICT);
  assert.equal(check(cbufferAudit({type: 9}), "ps:b0", "cbuffer-type").conditionalStatus, UNSUPPORTED);
  assert.equal(check(cbufferAudit({name: "Other"}), "ps:b0", "cbuffer-record").conditionalStatus, UNKNOWN);
  const variable = extra => check(cbufferAudit({variables: [vec4Variable(0, extra)]}), "ps:b0", "variable-types").conditionalStatus;
  assert.equal(variable({}), AGREE);
  assert.equal(variable({classCode: 0, columns: 1, size: 4}), AGREE);
  assert.equal(variable({classCode: 3, rows: 3, columns: 3, size: 44}), AGREE);
  assert.equal(variable({classCode: 0, columns: 1, elements: 3, size: 36}), AGREE);
  assert.equal(variable({baseType: 19, columns: 2, size: 8}), AGREE);
  assert.equal(variable({columns: 3}), CONTRADICT);
  assert.equal(variable({classCode: 5, members: 2}), UNSUPPORTED);
  assert.equal(variable({baseType: 39}), UNSUPPORTED);
  const overlap = cbufferAudit({variables: [vec4Variable(0), vec4Variable(1, {offset: 8})]});
  assert.equal(check(overlap, "ps:b0", "variable-layout").conditionalStatus, UNKNOWN);
});

test("stage ambiguity", () => {
  const rdef = {bindings: [texture(0)]}, code = [dclTexture(0)];
  const wrongTarget = audit({rdef: {...rdef, target: 0xfffe0500}, code});
  assert.equal(programCheck(wrongTarget, "stage").conditionalStatus, CONTRADICT);
  assert.equal(register(wrongTarget, "ps:t0").conditionalStatus, UNKNOWN);
  assert.equal(programCheck(audit({rdef: {...rdef, target: 0x12340500}, code}), "stage").conditionalStatus, UNKNOWN);
  for (const target of [0xffff0400, 0xffff0501]) assert.equal(audit({rdef: {...rdef, target}, code}).conditionalStatus, CONTRADICT);
  assert.equal(audit({rdef, code, version: 0x00090050}).conditionalStatus, UNSUPPORTED);
  assert.equal(audit({rdef, code, version: 0x00000051}).conditionalStatus, UNSUPPORTED);
  assert.equal(programCheck(auditShaderBindings(program({rdef, code}), {stage: "vs"}), "expected-stage").conditionalStatus, CONTRADICT);
  assert.throws(() => auditShaderBindings(program({}), {stage: "pixel"}), TypeError);

  // vs:t0 and ps:t0 are different registers.
  const vs = program({stage: "vs", rdef: {bindings: [texture(0, {dimension: REFLECTED.texture3d})]}, code: [dclTexture(0, {dimension: SHEX.texture3d})]});
  const ps = program({rdef, code});
  const both = auditShaderStages([{stage: "vs", bytes: vs}, {stage: "ps", bytes: ps}]);
  assert.equal(both.conditionalStatus, AGREE);
  assert.deepEqual(both.stages.flatMap(report => report.registers.map(entry => entry.key)), ["vs:t0", "ps:t0"]);
  assert.equal(auditShaderStages([{bytes: ps}, {bytes: ps}]).conditionalStatus, UNKNOWN);
  assert.equal(auditShaderStages([{stage: "vs", bytes: ps}, {stage: "ps", bytes: vs}]).conditionalStatus, CONTRADICT);
});

test("no verdict is authoritative while the layout is unverified", () => {
  const reports = [...REVIEW_CASES, {bindings: AGREEING_BINDINGS}].map(entry => auditShaderBindings(p3With(entry).ps));
  const agreeing = reports.at(-1);
  assert.deepEqual([agreeing.layoutAuthority, agreeing.status, agreeing.conditionalStatus], ["UNVERIFIED", UNKNOWN, AGREE]);
  assert.match(agreeing.authorityPrerequisite, /compiler-produced/);
  reports.push(auditShaderStages([{bytes: p3With({bindings: AGREEING_BINDINGS}).ps}]));
  assert.equal(reports.at(-1).layoutAuthority, "UNVERIFIED");
  // Every nested `status` is capped too, not only the top one.
  let seen = 0;
  JSON.stringify(reports, (key, value) => {
    if (key === "status") { seen++; assert.ok([UNKNOWN, UNSUPPORTED].includes(value), value); }
    return value;
  });
  assert.ok(seen > 50);
});

test("compiler-produced coverage of every interpreted layout and token field",
  {todo: "PREREQUISITE: independent compiler coverage beyond the bounded tested subset"});

test("nothing compared is UNKNOWN", () => {
  for (const options of [{}, {rdef: null}, {code: [dclTexture(0)]}, {rdef: {bindings: [texture(0)]}}]) {
    const report = audit(options);
    assert.equal(programCheck(report, "registers-compared").conditionalStatus, UNKNOWN);
    assert.deepEqual([report.status, report.conditionalStatus], [UNKNOWN, UNKNOWN]);
  }
});

test("untested stages and UAVs are UNSUPPORTED", () => {
  for (const version of [0x00020050, 0x00030050, 0x00040050, 0x00050050]) {
    const report = audit({rdef: {bindings: [texture(0)]}, code: [dclTexture(0)], version});
    assert.deepEqual([report.status, report.conditionalStatus], [UNSUPPORTED, UNSUPPORTED]);
    assert.deepEqual(report.registers, []);
  }
  const uav = type => ({name: "rw", type, returnType: RETURN.float, dimension: REFLECTED.texture2d, bindPoint: 1});
  const declaration = dxbcInstruction(156 | (SHEX.texture2d << 11), 0x0011e000, 1, 0x5555);
  for (const type of [4, 6, 8, 9, 10, 11]) {
    const report = audit({rdef: {bindings: [texture(0), uav(type)]}, code: [dclTexture(0), declaration]});
    assert.deepEqual([report.status, register(report, "ps:u1").status, register(report, "ps:u1").conditionalStatus], [UNSUPPORTED, UNSUPPORTED, UNSUPPORTED]);
    assert.equal(register(report, "ps:t0").conditionalStatus, AGREE);
  }
});

// Values copied from Windows SDK 10.0.26100.0 d3dcommon.h, not from the
// fixture constants. They prove the code-to-name mapping, not the byte offsets.
test("reflection enums match the SDK literals", () => {
  const reflect = extra => audit({rdef: {bindings: [{name: "x", type: 2, bindPoint: 0, ...extra}]}}).reflection.bindings[0];
  const dimensions = {
    0: null, 1: "buffer", 2: "texture1d", 3: "texture1darray", 4: "texture2d", 5: "texture2darray", 6: "texture2dms",
    7: "texture2dmsarray", 8: "texture3d", 9: "texturecube", 10: "texturecubearray", 11: "raw_buffer" /* BUFFEREX */, 12: null
  };
  for (const [code, name] of Object.entries(dimensions)) assert.equal(reflect({dimension: +code}).dimensionName, name, "D3D_SRV_DIMENSION " + code);
  const returns = {0: null, 1: "unorm", 2: "snorm", 3: "sint", 4: "uint", 5: "float", 6: "mixed", 7: "double", 8: "continued", 9: null};
  for (const [code, name] of Object.entries(returns)) assert.equal(reflect({returnType: +code}).returnTypeName, name, "D3D_RESOURCE_RETURN_TYPE " + code);
  const inputs = ["cbuffer", "tbuffer", "texture", "sampler", "uav_rwtyped", "structured", "uav_rwstructured", "byteaddress",
    "uav_rwbyteaddress", "uav_append_structured", "uav_consume_structured", "uav_rwstructured_with_counter"];
  inputs.forEach((name, code) => assert.equal(reflect({type: code}).typeName, name, "D3D_SHADER_INPUT_TYPE " + code));
  // D3D_SIT_RTACCELERATIONSTRUCTURE and D3D_SIT_UAV_FEEDBACKTEXTURE.
  for (const code of [12, 13]) assert.equal(reflect({type: code}).space, null);
  assert.deepEqual([2, 4, 8, 0xc, 0x10].map(flags => reflect({flags})).map(b => [b.comparison, b.textureComponents, b.unused]),
    [[true, 1, false], [false, 2, false], [false, 3, false], [false, 4, false], [false, 1, true]]);
  const record = (type, variable = {}) => audit({rdef: {cbuffers: [{name: "c", size: 16, type, variables: [vec4Variable(0, variable)]}]}}).reflection.cbuffers[0];
  ["cbuffer", "tbuffer", "interface_pointers", "resource_bind_info", null].forEach((name, code) => assert.equal(record(code).typeName, name));
  ["scalar", "vector", "matrix_rows", "matrix_columns", "object", "struct", "interface_class", "interface_pointer", null]
    .forEach((name, classCode) => assert.equal(record(0, {classCode}).variables[0].className, name));
  for (const [baseType, name] of [[0, "void"], [1, "bool"], [2, "int"], [3, "float"], [19, "uint"], [39, "double"]]) {
    assert.equal(record(0, {baseType}).variables[0].baseTypeName, name);
  }
  // D3D11_SHADER_VERSION_TYPE, d3d11shader.h.
  ["ps", "vs", "gs", "hs", "ds", "cs"].forEach((stage, code) => assert.equal(audit({version: code * 0x10000 + 0x50}).stage, stage));
});

test("absent reflection is single-source, not a contradiction", () => {
  const report = audit({rdef: null, code: [dclTexture(0), dclSampler(0), sample(0, 0)]});
  assert.equal(report.conditionalStatus, UNKNOWN);
  assert.deepEqual(statuses(report), {"ps:t0": SINGLE_SOURCE, "ps:s0": SINGLE_SOURCE});
});

test("relative indices and undecoded instructions block agreement", () => {
  const rdef = {bindings: [texture(0, {bindCount: 2}), sampler(0)]}, code = [dclTexture(0), dclTexture(1), dclSampler(0)];
  const relative = audit({rdef, code: [...code, sampleRelative(1, 0)]});
  assert.deepEqual(statuses(relative), {"ps:t0": AGREE, "ps:t1": UNKNOWN, "ps:s0": AGREE});
  assert.equal(relative.conditionalStatus, UNKNOWN);
  assert.equal(relative.pairings[0].conditionalStatus, UNKNOWN);
  const undecoded = audit({rdef, code: [...code, dxbcInstruction(120, 0, 0)]});
  assert.deepEqual(new Set(Object.values(statuses(undecoded))), new Set([UNSUPPORTED]));
});

test("malformed or duplicated metadata fails closed", async t => {
  const rdef = {bindings: [texture(0), cbufferBinding(0)], cbuffers: [{name: "Globals", size: 16, variables: [vec4Variable(0)]}]};
  const code = [dclTexture(0), dclCbuffer(0, 1)];
  const good = richRdef(rdef);
  assert.equal(audit({rdef: good, code}).conditionalStatus, AGREE);
  assert.equal(audit({rdef: richRdef({...rdef, rd11: false}), code}).conditionalStatus, AGREE);
  const patch = (at, value) => { const copy = Buffer.from(good); copy.writeUInt32LE(value >>> 0, at); return copy; };
  // Header 60, one 24-byte cbuffer at 60, bindings at 84, variable at 148.
  const badRdefs = {
    "short header": good.subarray(0, 24), "cbuffer count": patch(0, 257), "binding count": patch(8, 4097),
    "binding table past the end": patch(12, good.length), "misaligned table": patch(12, 85), "table inside the header": patch(12, 28),
    "overlapping tables": patch(12, 60), "record sizes": patch(36, 20), "type size too small": patch(48, 12), "type size past the end": patch(48, 4096),
    "truncated RD11 block": good.subarray(0, 56), "name past the end": patch(84, good.length),
    "empty name": patch(84, good.length - 1), "wrapping name offset": patch(84, 0xffffffff), "variable count": patch(64, 0xffffffff),
    "variable outside its buffer": patch(152, 16), "type descriptor past the end": patch(164, good.length)
  };
  for (const [name, bad] of Object.entries(badRdefs)) await t.test("RDEF " + name, () => {
    const report = audit({rdef: bad, code});
    assert.equal(report.conditionalStatus, UNKNOWN);
    assert.ok(report.errors.some(error => error.startsWith("RDEF: ")), report.errors.join());
    assert.deepEqual(new Set(Object.values(statuses(report))), new Set([UNKNOWN]));
  });
  const trailing = shex("ps", [ret]);
  trailing.writeUInt32LE(99, 4);
  const badShex = {
    "wrong length": trailing, "no ret": shex("ps", [dclTexture(0)]), "code after the final ret": shex("ps", [ret, dclTexture(0)]), "zero-length instruction": shex("ps", [[54], ret]),
    "instruction past the end": shex("ps", [[0x05000036]]), "declaration length": shex("ps", [dxbcInstruction(88 | (3 << 11), dxbcDescriptor(R.resource, 0)), ret]),
    "declaration dimension": shex("ps", [dclTexture(0, {dimension: 11}), ret]), "declaration return type": shex("ps", [dclTexture(0, {type: 10}), ret]),
    "register space": shex("ps", [dclTexture(128), ret]), "wrong register file": shex("ps", [dxbcInstruction(90, dxbcDescriptor(R.resource, 0)), ret]),
    "truncated operand": shex("ps", [dxbcInstruction(54, 0x001000f2, 0, 0x00107e46), ret]),
    "sample without a sampler": shex("ps", [dxbcInstruction(69, 0x001000f2, 0), ret])
  };
  for (const [name, bad] of Object.entries(badShex)) await t.test("SHEX " + name, () => {
    const report = auditShaderBindings(container([["RDEF", good], ["SHEX", bad]]));
    assert.equal(report.conditionalStatus, UNKNOWN);
    assert.ok(report.errors.some(error => error.startsWith("SHEX: ")), report.errors.join());
    assert.deepEqual(report.registers, []);
  });
  await t.test("containers", () => {
    const chunks = chunksOf(program({rdef: good, code}));
    for (const bytes of [Buffer.alloc(0), Buffer.from("not a shader"), container([...chunks, ["RDEF", good]]), container([...chunks, chunks[1]]),
      container([...chunks, ["SHDR", chunks[1][1]]]), Buffer.concat([container(chunks), Buffer.alloc(4)]), container([...chunks, ["ISGN", Buffer.alloc(2)]])]) {
      const report = auditShaderBindings(bytes);
      assert.equal(report.conditionalStatus, UNKNOWN);
      assert.ok(report.errors.length);
    }
    assert.equal(auditShaderBindings(container([["RDEF", good]])).conditionalStatus, UNSUPPORTED);
    assert.throws(() => auditShaderBindings("bytes"), TypeError);
  });
});

test("single-byte corruption and truncation never throw", () => {
  const good = p3With({bindings: AGREEING_BINDINGS}).ps;
  const allowed = new Set(Object.values(BINDING_STATUS));
  for (let at = 0; at < good.length; at++) {
    for (const flip of [0x01, 0x80, 0xff]) {
      const bad = Buffer.from(good);
      bad[at] ^= flip;
      assert.ok(allowed.has(auditShaderBindings(bad).conditionalStatus));
    }
    assert.notEqual(auditShaderBindings(good.subarray(0, at)).conditionalStatus, AGREE);
  }
});

test("describing a blob gives no verdict and fails closed", () => {
  const uav = (token, ...tail) => dxbcInstruction(token, dxbcDescriptor(30, 2), tail);
  const compute = program({stage: "cs", rdef: {bindings: [{name: "Out", type: INPUT.uavStructured, returnType: RETURN.mixed, dimension: 1, sampleCount: 16, bindPoint: 2}]},
    code: [uav(158 | 0x810000, 16)]});
  const before = Buffer.from(compute), described = describeShaderBindings(compute);
  assert.deepEqual([described.status, described.stage, described.errors], [UNSUPPORTED, "cs", []]);
  assert.deepEqual(described.declarations.map(d => [d.kind, d.register, d.stride, d.globallyCoherent, d.hasCounter]), [["structured", 2, 16, true, true]]);
  assert.ok(compute.equals(before));
  // The audit itself still declines the same program.
  assert.deepEqual([auditShaderBindings(compute).status, auditShaderBindings(compute).registers], [UNSUPPORTED, []]);
  // Coherence and rasterizer ordering are separate bits on every UAV form.
  for (const [opcode, tail] of [[156 | 3 << 11, [0x5555]], [157, []], [158, [16]]]) {
    for (const flags of [0, 0x10000, 0x20000, 0x30000]) {
      const [d] = describeShaderBindings(program({stage: "cs", rdef: {}, code: [uav(opcode | flags, ...tail)]})).declarations;
      assert.deepEqual([d.globallyCoherent, d.rasterizerOrdered], [(flags & 0x10000) !== 0, (flags & 0x20000) !== 0]);
    }
  }
  const pixel = program({rdef: {bindings: [texture(0)]}, code: [dclTexture(0)]});
  assert.equal(describeShaderBindings(pixel).status, UNKNOWN);
  assert.doesNotMatch(JSON.stringify(describeShaderBindings(pixel)), /AGREE|CONTRADICT/);

  const refused = bytes => {
    const {status, errors, bindings, cbuffers, declarations, usages, pairings} = describeShaderBindings(bytes);
    assert.deepEqual([status, errors.length, bindings, cbuffers, declarations, usages, pairings], [UNSUPPORTED, 1, [], [], [], [], []]);
  };
  refused(program({rdef: null, code: [dclTexture(0)]}));
  refused(program({stage: "gs", rdef: {target: 0x47530500}}));
  refused(program({stage: "cs", rdef: {target: 0xffff0500}}));
  refused(program({rdef: {target: 0xffff0501}}));
  refused(program({version: 0x51}));
  for (const blob of [compute, pixel]) {
    for (let length = 0; length < blob.length; length += 4) refused(blob.subarray(0, length));
    for (let at = 0; at < blob.length; at++) {
      const bad = Buffer.from(blob);
      bad[at] ^= 0xff;
      assert.ok([UNKNOWN, UNSUPPORTED].includes(describeShaderBindings(bad).status));
    }
  }
  assert.throws(() => describeShaderBindings("DXBC"), TypeError);
});

test("offset views, input bytes and existing fixtures", () => {
  const {ps} = p3With({bindings: AGREEING_BINDINGS});
  const before = Buffer.from(ps), shifted = Buffer.concat([Buffer.alloc(7), ps]).subarray(7);
  assert.deepEqual(auditShaderBindings(shifted), auditShaderBindings(ps));
  assert.deepEqual(ps, before);
  // The older fixtures write a vertex target into every RDEF.
  assert.equal(auditShaderBindings(dxbcP1Pair().vs, {stage: "vs"}).conditionalStatus, AGREE);
  assert.equal(programCheck(auditShaderBindings(dxbcP3Pair().ps), "stage").conditionalStatus, CONTRADICT);
  assert.equal(auditShaderBindings(replaceRdef(dxbcP3Pair().ps, richRdef({bindings: AGREEING_BINDINGS}))).conditionalStatus, AGREE);
});

test("no viewer module depends on the audit", async () => {
  const dir = new URL("../src/", import.meta.url);
  for (const name of (await readdir(dir)).filter(name => name.endsWith(".js") && name !== "binding-audit.js")) {
    assert.ok(!(await readFile(new URL(name, dir), "utf8")).includes("binding-audit"), name);
  }
});
