// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the viewer sampler approximation policy. Synthetic inputs
// only: no game data is involved.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLER_POLICY_VERSION, APPROXIMATION_LABEL, UNKNOWN_ENGINE_STATE, COMPARISON_ASSUMPTION,
  ROLES, SAMPLER_DEFAULTS, SAMPLER_EXPRESSIBILITY, FILTER_MODES, ADDRESS_MODES, MATERIAL_EVIDENCE_ROWS,
  roleLabel, defaultSamplerFor, roleFromUsage, classifyParameterName, classifyMaterialRole,
  classifyTextureRole, roleForTextureSelection, mergeRoleClassifications, sanitizeOverrides, resolveSamplerPolicy, samplerStateKey, policySummary
} from "../src/sampler-policy.js";

test("the policy is versioned and covers every role with a labelled default", () => {
  assert.equal(SAMPLER_POLICY_VERSION, 1);
  assert.equal(APPROXIMATION_LABEL, "Approximation - Hypothesis");
  assert.match(UNKNOWN_ENGINE_STATE, /Original engine sampler state is Unknown/);
  const roles = Object.values(ROLES);
  assert.equal(roles.length, 9);
  for (const role of roles) {
    const state = SAMPLER_DEFAULTS[role];
    assert.ok(state, "default for " + role);
    assert.ok(FILTER_MODES.includes(state.filter), role + " filter");
    assert.ok(ADDRESS_MODES.includes(state.address), role + " address");
    assert.equal(defaultSamplerFor(role).evidence, APPROXIMATION_LABEL);
  }
  assert.deepEqual(defaultSamplerFor(ROLES.TOON_RAMP), {filter: "linear", address: "clamp", evidence: APPROXIMATION_LABEL});
});

test("the recommended default table maps texture roles to viewer state", () => {
  const table = {
    [ROLES.BASE_COLOUR]: ["linear-mipmapped", "repeat"],
    [ROLES.NORMAL_MAP]: ["linear-mipmapped", "repeat"],
    [ROLES.SURFACE_PARAMETERS]: ["linear-mipmapped", "repeat"],
    [ROLES.TOON_RAMP]: ["linear", "clamp"],
    [ROLES.DISCRETE_LOOKUP]: ["nearest", "clamp"],
    [ROLES.UI_SPRITE]: ["linear", "clamp"],
    [ROLES.ENVIRONMENT_CUBE]: ["linear-mipmapped", "clamp"],
    [ROLES.COMPARISON]: ["linear", "clamp"],
    [ROLES.UNKNOWN]: ["linear-mipmapped", "repeat"]
  };
  for (const [role, [filter, address]] of Object.entries(table)) {
    assert.deepEqual({filter: SAMPLER_DEFAULTS[role].filter, address: SAMPLER_DEFAULTS[role].address}, {filter, address}, role);
  }
});

test("a mipmapped default degrades honestly when the texture has no mips", () => {
  const plain = resolveSamplerPolicy(ROLES.BASE_COLOUR);
  assert.equal(plain.source, "viewer-default");
  assert.equal(plain.filter, "linear", "the effective filter is reported, not the mipmapped request");
  assert.equal(plain.requestedFilter, "linear-mipmapped");
  assert.equal(plain.minFilter, "linear");
  assert.equal(plain.magFilter, "linear");
  assert.equal(plain.wrapS, "repeat");
  assert.equal(plain.evidence, APPROXIMATION_LABEL);
  assert.equal(plain.degraded.length, 1);
  assert.match(plain.degraded[0], /mip 0 only/);
  const withMips = resolveSamplerPolicy(ROLES.BASE_COLOUR, null, {mipmaps: true});
  assert.equal(withMips.minFilter, "linear-mipmap-linear");
  assert.equal(withMips.filter, "linear-mipmapped");
  assert.equal(policySummary(withMips), "Linear mipmapped · Repeat");
  assert.deepEqual(withMips.degraded, []);
});

test("discrete, ramp and comparison roles resolve to their policy state", () => {
  const lookup = resolveSamplerPolicy(ROLES.DISCRETE_LOOKUP);
  assert.equal(lookup.minFilter, "nearest");
  assert.equal(lookup.magFilter, "nearest");
  assert.equal(lookup.wrapS, "clamp");
  const ramp = resolveSamplerPolicy(ROLES.TOON_RAMP);
  assert.equal(ramp.minFilter, "linear");
  assert.equal(ramp.wrapT, "clamp");
  const comparison = resolveSamplerPolicy(ROLES.COMPARISON);
  assert.equal(comparison.wrapS, "clamp");
  assert.deepEqual(comparison.comparison,
    {mode: "compare-ref-to-texture", func: "less", assumed: true, note: COMPARISON_ASSUMPTION});
  assert.match(comparison.comparison.note, /assumption/i);
});

test("an undocumented role never becomes a specific role", () => {
  for (const role of ["albedo", "", null, undefined, "unknown"]) {
    const state = resolveSamplerPolicy(role);
    assert.equal(state.role, ROLES.UNKNOWN);
    assert.equal(state.wrapS, "repeat");
    assert.equal(state.filter, "linear", "the effective filter is reported");
    assert.equal(state.requestedFilter, "linear-mipmapped");
  }
  assert.equal(roleLabel("not-a-role"), "Unknown");
});

test("manual overrides win over the role default and validate their fields", () => {
  const both = resolveSamplerPolicy(ROLES.TOON_RAMP, {filter: "nearest", address: "mirror"});
  assert.equal(both.source, "manual-override");
  assert.equal(both.filter, "nearest");
  assert.equal(both.address, "mirror");
  assert.equal(both.wrapS, "mirror");
  assert.deepEqual(both.override, {filter: "nearest", address: "mirror"});
  assert.deepEqual(both.defaultState, {filter: "linear", address: "clamp"});
  const filterOnly = resolveSamplerPolicy(ROLES.BASE_COLOUR, {filter: "linear"});
  assert.equal(filterOnly.filter, "linear");
  assert.equal(filterOnly.address, "repeat");
  assert.equal(filterOnly.source, "manual-override");
  const invalid = resolveSamplerPolicy(ROLES.BASE_COLOUR, {filter: "bogus", address: 7});
  assert.equal(invalid.source, "viewer-default");
  assert.equal(invalid.override, null);
  assert.equal(sanitizeOverrides({}), null);
  assert.equal(sanitizeOverrides(null), null);
  assert.deepEqual(sanitizeOverrides({filter: "nearest", address: "nope"}), {filter: "nearest"});
});

test("the sampler cache key separates every effective field", () => {
  const base = resolveSamplerPolicy(ROLES.BASE_COLOUR, null, {mipmaps: true});
  assert.equal(samplerStateKey(base), samplerStateKey({...base}));
  assert.notEqual(samplerStateKey(base), samplerStateKey(resolveSamplerPolicy(ROLES.BASE_COLOUR)));
  assert.notEqual(samplerStateKey(base), samplerStateKey({...base, magFilter: "nearest"}));
  assert.notEqual(samplerStateKey(base), samplerStateKey({...base, wrapS: "clamp"}));
  assert.notEqual(samplerStateKey(base), samplerStateKey(resolveSamplerPolicy(ROLES.COMPARISON)));
});

test("decoded usage values classify only the roles the evidence supports", () => {
  const albedo = roleFromUsage(1);
  assert.equal(albedo.role, ROLES.BASE_COLOUR);
  assert.equal(albedo.evidence, "Hypothesis");
  assert.match(albedo.detail, /ALBEDO/);
  assert.equal(roleFromUsage(3).role, ROLES.NORMAL_MAP);
  assert.equal(roleFromUsage(3).evidence, "Verified");
  assert.equal(roleFromUsage(33).role, ROLES.COMPARISON);
  assert.equal(roleFromUsage(33).evidence, "Strongly supported");
  assert.equal(roleFromUsage(16).role, ROLES.TOON_RAMP);
  assert.equal(roleFromUsage(54).role, ROLES.DISCRETE_LOOKUP);
  for (const usage of [0, 999, -1, 1.5, "3", null]) {
    const result = roleFromUsage(usage);
    assert.equal(result.role, ROLES.UNKNOWN, String(usage));
    assert.equal(result.evidence, "Unknown");
  }
});

test("parameter-name keywords are hypothesis-level and unknown names stay unknown", () => {
  assert.equal(classifyParameterName("g_normalMapTexture").role, ROLES.NORMAL_MAP);
  assert.equal(classifyParameterName("rampIndex").role, ROLES.TOON_RAMP);
  assert.equal(classifyParameterName("s_ShadowDepth").role, ROLES.COMPARISON);
  assert.equal(classifyParameterName("albedoDiffuse").role, ROLES.BASE_COLOUR);
  assert.equal(classifyParameterName("ggxLut").role, ROLES.DISCRETE_LOOKUP);
  for (const name of ["mysteryParam", "", null, 7]) {
    const result = classifyParameterName(name);
    assert.equal(result.role, ROLES.UNKNOWN);
    assert.equal(result.evidence, "Unknown");
  }
  assert.equal(classifyParameterName("normalMap").evidence, "Hypothesis");
});

test("material classification aggregates evidence and refuses conflicts", () => {
  const single = classifyMaterialRole({stageTypes: [1]});
  assert.equal(single.role, ROLES.BASE_COLOUR);
  assert.equal(single.source, "usage");
  const strongest = classifyMaterialRole({stageTypes: [3, 21]});
  assert.equal(strongest.role, ROLES.NORMAL_MAP);
  assert.equal(strongest.evidence, "Verified", "the verified mapping outranks a hypothesis that agrees with it");
  const conflict = classifyMaterialRole({stageTypes: [1, 3]});
  assert.equal(conflict.role, ROLES.UNKNOWN);
  assert.match(conflict.detail, /conflicting evidence/);
  const names = classifyMaterialRole({parameterNames: ["shadowMap", "depthTexture"]});
  assert.equal(names.role, ROLES.COMPARISON);
  assert.equal(names.source, "parameter-name");
  const usageWins = classifyMaterialRole({stageTypes: [1], parameterNames: ["normalMap"]});
  assert.equal(usageWins.role, ROLES.BASE_COLOUR);
  const none = classifyMaterialRole({});
  assert.equal(none.role, ROLES.UNKNOWN);
  assert.equal(none.source, "fallback");
});

test("texture classification prefers usage over a parameter name", () => {
  assert.equal(classifyTextureRole({usage: 3}).role, ROLES.NORMAL_MAP);
  assert.equal(classifyTextureRole({parameterName: "rampIndex"}).role, ROLES.TOON_RAMP);
  assert.equal(classifyTextureRole({usage: 1, parameterName: "normalMap"}).role, ROLES.BASE_COLOUR);
  assert.equal(classifyTextureRole({}).role, ROLES.UNKNOWN);
  assert.equal(classifyTextureRole({usage: 999, parameterName: "shadowMap"}).role, ROLES.COMPARISON);
});

test("a manually previewed texture keeps its selected stage's role", () => {
  const rows = [
    {status: "assigned", entry: {itemId: "a", index: 0}, stage: {type: 16}},
    {status: "unresolved", entry: undefined, stage: {type: 1}}
  ];
  assert.equal(roleForTextureSelection({rows, itemId: "a", index: 0}).role, ROLES.TOON_RAMP);
  assert.equal(roleForTextureSelection({usage: 3, rows, itemId: "a", index: 0}).role, ROLES.NORMAL_MAP);
  assert.equal(roleForTextureSelection({rows, itemId: "a", index: 1}).role, ROLES.UNKNOWN);
  assert.equal(roleForTextureSelection({}).role, ROLES.UNKNOWN);
  // The same texture entry can be referenced by a diffuse and a ramp stage.
  const shared = [
    {status: "assigned", entry: {itemId: "b", index: 0}, stage: {type: 16}},
    {status: "assigned", entry: {itemId: "b", index: 0}, stage: {type: 1}}
  ];
  assert.equal(roleForTextureSelection({rows: shared, itemId: "b", index: 0}).role, ROLES.UNKNOWN);
  assert.equal(roleForTextureSelection({rows: [...shared].reverse(), itemId: "b", index: 0}).role, ROLES.UNKNOWN,
    "stage order never decides an ambiguous selection");
  assert.equal(roleForTextureSelection({rows: [shared[0], shared[0]], itemId: "b", index: 0}).role, ROLES.TOON_RAMP);
});

test("independently classified groups merge without re-reading names", () => {
  const group = classifyMaterialRole({parameterNames: ["albedo"]});
  assert.equal(mergeRoleClassifications([group, group]).role, ROLES.BASE_COLOUR);
  const normal = classifyMaterialRole({parameterNames: ["normalMap"]});
  assert.equal(mergeRoleClassifications([group, normal]).role, ROLES.UNKNOWN);
  // A group that conflicts internally must stay Unknown even next to a
  // definite group; normalMap + albedo is not "definitely albedo".
  const conflict = classifyMaterialRole({parameterNames: ["normalMap", "albedo"]});
  assert.equal(conflict.role, ROLES.UNKNOWN);
  assert.equal(conflict.conflict, true);
  assert.equal(mergeRoleClassifications([conflict, group]).role, ROLES.UNKNOWN);
  assert.equal(mergeRoleClassifications([]).role, ROLES.UNKNOWN);
  assert.equal(mergeRoleClassifications([null, undefined]).role, ROLES.UNKNOWN);
});

test("group descriptions stay bounded when many names share a group", () => {
  const names = Array.from({length: 1024}, (_, i) => "albedoMap" + i);
  const group = classifyMaterialRole({parameterNames: names});
  assert.equal(group.role, ROLES.BASE_COLOUR);
  assert.ok(group.detail.length <= 240, "one group summary is bounded: " + group.detail.length);
  assert.match(group.detail, /\(\+1021 more\)/);
  const merged = mergeRoleClassifications([group, group]);
  assert.ok(merged.detail.length <= 240, "merged summary is bounded: " + merged.detail.length);
});

test("the inspector keeps Decoded, Attributed and Reconstructed as separate rows", () => {
  const layers = new Set(MATERIAL_EVIDENCE_ROWS.map(row => row.layer));
  assert.deepEqual([...layers].sort(), ["Attributed", "Decoded", "Reconstructed"]);
  const statuses = MATERIAL_EVIDENCE_ROWS.map(row => row.status);
  for (const expected of ["Verified", "Strongly supported", "Unknown", APPROXIMATION_LABEL]) {
    assert.ok(statuses.includes(expected), expected);
  }
  for (const row of MATERIAL_EVIDENCE_ROWS) {
    assert.ok(row.label && row.detail, "every row is labelled");
    assert.equal(typeof row.status, "string");
    assert.ok(!("score" in row) && !("confidence" in row), "no single overall score");
  }
});

test("inexpressible state is documented, not silently emulated", () => {
  assert.match(SAMPLER_EXPRESSIBILITY.filter, /WebGLSampler/);
  assert.match(SAMPLER_EXPRESSIBILITY.address, /WebGLSampler/);
  assert.match(SAMPLER_EXPRESSIBILITY.comparisonFunction, /shadow-sampling shader/);
  assert.match(SAMPLER_EXPRESSIBILITY.borderColour, /not expressible/);
});

test("the policy summary is plain language", () => {
  assert.equal(policySummary(resolveSamplerPolicy(ROLES.DISCRETE_LOOKUP)), "Nearest · Clamp");
  assert.equal(policySummary(resolveSamplerPolicy(ROLES.BASE_COLOUR)), "Linear · Repeat", "no mip levels means the applied filter is linear");
  assert.equal(policySummary(null), "Linear · Repeat");
});
