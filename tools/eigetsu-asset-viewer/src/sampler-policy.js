// SPDX-License-Identifier: GPL-3.0-only
// Viewer sampler approximation policy.
//
// No sampler state (filter, address mode, LOD clamp/bias, border colour or
// comparison function) is recoverable from the static G1S/G1T assets: a
// full-corpus scan found no D3D11_SAMPLER_DESC record in 52,056 G1S files, and
// the G1T entry header stores no filter or address fields. This module defines
// the viewer's OWN, versioned defaults by texture ROLE. They are not
// reconstructed KTGL settings: every default is an "Approximation -
// Hypothesis", and the original engine sampler state is Unknown.
//
// Role classification only uses decoded evidence that exists in the files:
// the engine texture-usage enum (shared by G1S sampler records and G1M texture
// stages) and material parameter names. Anything else stays Unknown - a role
// is never invented.
//
// The comparison function is an explicit assumption (LESS, normalized depth).
// WebGL sampler objects can express compare mode, but a shadow-sampling shader
// is still required; the current preview shader is not one.
import {textureUsageName} from "./g1s.js";

export const SAMPLER_POLICY_VERSION = 1;
export const APPROXIMATION_LABEL = "Approximation - Hypothesis";
export const UNKNOWN_ENGINE_STATE = "Original engine sampler state is Unknown.";
export const COMPARISON_ASSUMPTION =
  "Comparison function is an assumption: LESS with normalized depth in [0, 1] " +
  "(the D3D11 default). The original depth convention and comparison function are Unknown.";

export const ROLES = Object.freeze({
  BASE_COLOUR: "base-colour",
  NORMAL_MAP: "normal-map",
  SURFACE_PARAMETERS: "surface-parameters",
  TOON_RAMP: "toon-ramp",
  DISCRETE_LOOKUP: "discrete-lookup",
  UI_SPRITE: "ui-sprite",
  ENVIRONMENT_CUBE: "environment-cube",
  COMPARISON: "comparison",
  UNKNOWN: "unknown"
});

const ROLE_LABELS = Object.freeze({
  [ROLES.BASE_COLOUR]: "Base colour",
  [ROLES.NORMAL_MAP]: "Normal map",
  [ROLES.SURFACE_PARAMETERS]: "Surface parameters",
  [ROLES.TOON_RAMP]: "Toon ramp",
  [ROLES.DISCRETE_LOOKUP]: "Discrete lookup",
  [ROLES.UI_SPRITE]: "UI / sprite",
  [ROLES.ENVIRONMENT_CUBE]: "Environment cube",
  [ROLES.COMPARISON]: "Comparison texture",
  [ROLES.UNKNOWN]: "Unknown"
});

export function roleLabel(role) {
  return ROLE_LABELS[role] ?? ROLE_LABELS[ROLES.UNKNOWN];
}

// Filter and address values are semantic tokens, not WebGL enums, so the
// policy is unit-testable without a GPU context. "linear-mipmapped" means
// trilinear minification with a linear magnification filter.
export const FILTER_MODES = Object.freeze(["linear-mipmapped", "linear", "nearest"]);
export const ADDRESS_MODES = Object.freeze(["repeat", "clamp", "mirror"]);

// Viewer defaults by texture role. Every entry is a hypothesis, including the
// ones whose role happens to be well supported: the ROLE evidence and the
// SAMPLER STATE are separate claims. Comparison filtering is linear because a
// hardware shadow sampler performs the compare per tap (PCF for linear).
export const SAMPLER_DEFAULTS = Object.freeze({
  [ROLES.BASE_COLOUR]: Object.freeze({filter: "linear-mipmapped", address: "repeat"}),
  [ROLES.NORMAL_MAP]: Object.freeze({filter: "linear-mipmapped", address: "repeat"}),
  [ROLES.SURFACE_PARAMETERS]: Object.freeze({filter: "linear-mipmapped", address: "repeat"}),
  [ROLES.TOON_RAMP]: Object.freeze({filter: "linear", address: "clamp"}),
  [ROLES.DISCRETE_LOOKUP]: Object.freeze({filter: "nearest", address: "clamp"}),
  [ROLES.UI_SPRITE]: Object.freeze({filter: "linear", address: "clamp"}),
  [ROLES.ENVIRONMENT_CUBE]: Object.freeze({filter: "linear-mipmapped", address: "clamp"}),
  [ROLES.COMPARISON]: Object.freeze({filter: "linear", address: "clamp"}),
  [ROLES.UNKNOWN]: Object.freeze({filter: "linear-mipmapped", address: "repeat"})
});

// How each part of the state can be applied in WebGL 2. Hardware sampler
// objects come first; anything they cannot express stays labelled instead of
// being silently emulated.
export const SAMPLER_EXPRESSIBILITY = Object.freeze({
  filter: "WebGLSampler: exact",
  address: "WebGLSampler: exact",
  comparisonFunction: "WebGLSampler compare mode, but a shadow-sampling shader is required; the preview shader is not one, so it is documented not applied",
  anisotropy: "only through EXT_texture_filter_anisotropic; not part of this policy",
  borderColour: "not expressible in core WebGL 2; would need shader-side emulation"
});

export function normalizeRole(role) {
  return Object.hasOwn(SAMPLER_DEFAULTS, role) ? role : ROLES.UNKNOWN;
}

export function defaultSamplerFor(role) {
  const state = SAMPLER_DEFAULTS[normalizeRole(role)];
  return {...state, evidence: APPROXIMATION_LABEL};
}

// Evidence strength order used when several decoded hints agree.
const EVIDENCE_RANK = Object.freeze({Verified: 3, "Strongly supported": 2, Hypothesis: 1, Unknown: 0});
function strongest(a, b) {
  return (EVIDENCE_RANK[b] ?? 0) > (EVIDENCE_RANK[a] ?? 0) ? b : a;
}

// Engine texture-usage enum -> policy role. The enum names are decoded (see
// g1s.js); assigning a role to a name is still a hypothesis unless noted.
// Usage 3 is a verified normal map (materials.js) and the shadow-map usages are
// the record usages observed at the shader's comparison sampler registers
// (Strongly supported association, not stored comparison state).
const USAGE_ROLES = Object.freeze({
  1: {role: ROLES.BASE_COLOUR, evidence: "Hypothesis"},        // ALBEDO
  56: {role: ROLES.BASE_COLOUR, evidence: "Hypothesis"},       // ALBEDO_RETOUCH_MAP
  73: {role: ROLES.BASE_COLOUR, evidence: "Hypothesis"},       // ALBEDOEMISSIVE_NOISEMAP
  3: {role: ROLES.NORMAL_MAP, evidence: "Verified"},           // NORMALMAP
  21: {role: ROLES.NORMAL_MAP, evidence: "Hypothesis"},        // NORMALMAP2
  10: {role: ROLES.NORMAL_MAP, evidence: "Hypothesis"},        // WATERDROP_NORMALMAP
  24: {role: ROLES.NORMAL_MAP, evidence: "Hypothesis"},        // KIDS_DETAIL_NORMALMAP
  16: {role: ROLES.TOON_RAMP, evidence: "Hypothesis"},         // RAMP
  36: {role: ROLES.TOON_RAMP, evidence: "Hypothesis"},         // RAMP_ADDITIONAL_MASK
  45: {role: ROLES.TOON_RAMP, evidence: "Hypothesis"},         // RAMP_HAIRHIGHLIGHT
  66: {role: ROLES.TOON_RAMP, evidence: "Hypothesis"},         // RAMP_LIGHTING_MASKMAP
  68: {role: ROLES.TOON_RAMP, evidence: "Hypothesis"},         // RAMP_PARAMINDEXMAP
  18: {role: ROLES.DISCRETE_LOOKUP, evidence: "Hypothesis"},   // DITHER_MATRIX
  20: {role: ROLES.DISCRETE_LOOKUP, evidence: "Hypothesis"},   // SPHERICAL_HARMONICS
  32: {role: ROLES.DISCRETE_LOOKUP, evidence: "Hypothesis"},   // IES_LIGHTPROFILE
  54: {role: ROLES.DISCRETE_LOOKUP, evidence: "Hypothesis"},   // GGX_LUT
  63: {role: ROLES.DISCRETE_LOOKUP, evidence: "Hypothesis"},   // SDF
  64: {role: ROLES.DISCRETE_LOOKUP, evidence: "Hypothesis"},   // GLOBAL_SDF
  6: {role: ROLES.ENVIRONMENT_CUBE, evidence: "Hypothesis"},   // ENVIRONMENTMAP
  33: {role: ROLES.COMPARISON, evidence: "Strongly supported"}, // SUB_SHADOWMAP
  46: {role: ROLES.COMPARISON, evidence: "Strongly supported"}, // SUB_POINTLIGHT_SHADOWMAP
  51: {role: ROLES.COMPARISON, evidence: "Strongly supported"}, // SUB_SPOTLIGHT_SHADOWMAP
  134: {role: ROLES.COMPARISON, evidence: "Strongly supported"}, // SHADER6 (placeholder name)
  135: {role: ROLES.COMPARISON, evidence: "Strongly supported"}, // SHADER7 (placeholder name)
  2: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"},  // SPECULARMAP
  5: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"},  // OCCLUSIONMAP
  8: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"},  // HEIGHTMAP
  25: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"}, // GLOSSINESSMAP
  28: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"}, // SSS_TRANSMITMAP
  29: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"}, // COLOR_CONTROLMAP
  53: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"}, // METALNESSMAP
  59: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"}, // ROUGHNESSMAP
  62: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"}, // SSS_STRENGTHMAP
  69: {role: ROLES.SURFACE_PARAMETERS, evidence: "Hypothesis"}  // DARKMAP
});

// Classify one decoded usage value. Unknown values never get a guessed role.
export function roleFromUsage(usage) {
  if (!Number.isSafeInteger(usage)) {
    return {role: ROLES.UNKNOWN, evidence: "Unknown", detail: "no numeric usage"};
  }
  const name = textureUsageName(usage);
  const hit = USAGE_ROLES[usage];
  if (!hit) return {role: ROLES.UNKNOWN, evidence: "Unknown", detail: "usage " + usage + " (" + name + ") has no policy role"};
  return {role: hit.role, evidence: hit.evidence,
    detail: "usage " + usage + " (" + name + ") -> " + roleLabel(hit.role)};
}

// Material parameter names are text in the 0x10003 section. Matching a name
// keyword is weak evidence and always labelled Hypothesis.
const PARAMETER_ROLE_PATTERNS = Object.freeze([
  [/normal/i, ROLES.NORMAL_MAP],
  [/ramp/i, ROLES.TOON_RAMP],
  [/(?:shadow|depth)/i, ROLES.COMPARISON],
  [/(?:albedo|diffuse|basecolou?r|base_color)/i, ROLES.BASE_COLOUR],
  [/(?:environment|envmap|cubemap|cube_map)/i, ROLES.ENVIRONMENT_CUBE],
  [/(?:sprite|ui_|_ui|gui|hud)/i, ROLES.UI_SPRITE],
  [/(?:lut|dither|ggx|sdf|ies|irradiance|spherical)/i, ROLES.DISCRETE_LOOKUP],
  [/(?:specular|roughness|metal|gloss|occlusion|height|mask|thickness)/i, ROLES.SURFACE_PARAMETERS]
]);

export function classifyParameterName(name) {
  if (typeof name !== "string" || !name) {
    return {role: ROLES.UNKNOWN, evidence: "Unknown", detail: "no parameter name"};
  }
  for (const [pattern, role] of PARAMETER_ROLE_PATTERNS) {
    if (pattern.test(name)) return {role, evidence: "Hypothesis", detail: 'parameter name "' + name + '" -> ' + roleLabel(role)};
  }
  return {role: ROLES.UNKNOWN, evidence: "Unknown", detail: 'parameter name "' + name + '" suggests no known role'};
}

// Detail strings are shown in the inspector and can be merged once per
// material; keep them bounded so a group with thousands of parameter names
// cannot multiply into megabytes of text.
const MAX_DETAIL_ITEMS = 3;
const MAX_DETAIL_LENGTH = 240;
function boundedText(text) {
  return text.length > MAX_DETAIL_LENGTH ? text.slice(0, MAX_DETAIL_LENGTH - 3) + "..." : text;
}
function summarizeDetails(candidates) {
  const details = candidates.map(candidate => candidate.detail).filter(Boolean);
  const shown = details.slice(0, MAX_DETAIL_ITEMS).map(boundedText);
  if (details.length > MAX_DETAIL_ITEMS) shown.push("(+" + (details.length - MAX_DETAIL_ITEMS) + " more)");
  return boundedText(shown.join("; "));
}
function classifyCandidates(candidates, source) {
  const known = candidates.filter(candidate => candidate.role !== ROLES.UNKNOWN);
  if (!known.length) {
    return {role: ROLES.UNKNOWN, evidence: "Unknown", source, conflict: false,
      detail: boundedText(candidates[0]?.detail ?? "no decoded evidence")};
  }
  const roles = [...new Set(known.map(candidate => candidate.role))];
  if (roles.length > 1) {
    return {role: ROLES.UNKNOWN, evidence: "Unknown", source, conflict: true,
      detail: "conflicting evidence: " + roles.map(roleLabel).join(", ")};
  }
  let evidence = "Unknown";
  for (const candidate of known) evidence = strongest(evidence, candidate.evidence);
  return {role: roles[0], evidence, source, conflict: false,
    detail: summarizeDetails(known)};
}

// Aggregate every decoded hint for one material. Usage evidence wins over
// parameter-name evidence; conflicting hints fall back to Unknown.
export function classifyMaterialRole({stageTypes = [], parameterNames = []} = {}) {
  const usageCandidates = (Array.isArray(stageTypes) ? stageTypes : []).map(roleFromUsage);
  if (usageCandidates.some(candidate => candidate.role !== ROLES.UNKNOWN)) {
    return classifyCandidates(usageCandidates, "usage");
  }
  const nameCandidates = (Array.isArray(parameterNames) ? parameterNames : []).map(classifyParameterName);
  if (nameCandidates.some(candidate => candidate.role !== ROLES.UNKNOWN)) {
    return classifyCandidates(nameCandidates, "parameter-name");
  }
  return {role: ROLES.UNKNOWN, evidence: "Unknown", source: "fallback",
    detail: "no decoded usage or parameter-name evidence"};
}

// Classify one texture binding from an optional usage value and/or a
// parameter name, keeping the same precedence as classifyMaterialRole.
export function classifyTextureRole({usage = null, parameterName = null} = {}) {
  if (Number.isSafeInteger(usage)) {
    const hit = roleFromUsage(usage);
    if (hit.role !== ROLES.UNKNOWN) return {...hit, source: "usage"};
  }
  if (typeof parameterName === "string" && parameterName) {
    const hit = classifyParameterName(parameterName);
    if (hit.role !== ROLES.UNKNOWN) return {...hit, source: "parameter-name"};
  }
  return {role: ROLES.UNKNOWN, evidence: "Unknown", source: "fallback",
    detail: "no decoded usage or parameter-name evidence"};
}

// Pick the policy role for a manually previewed texture. An explicit usage
// value wins; otherwise the matching resolved stage row supplies it. Rows are
// the viewer's stage assignments (status "assigned" with an entry).
export function roleForTextureSelection({usage = null, rows = [], itemId = null, index = null} = {}) {
  if (Number.isSafeInteger(usage)) return classifyTextureRole({usage});
  const matches = (rows ?? []).filter(candidate => candidate?.status === "assigned" &&
    candidate.entry?.itemId === itemId && candidate.entry?.index === index);
  const roles = new Set(matches.map(row => classifyTextureRole({usage: row?.stage?.type}).role));
  // Several stages can share one texture entry. If they disagree, stage order
  // must not decide the default: keep the selection Unknown.
  if (roles.size > 1) {
    return {role: ROLES.UNKNOWN, evidence: "Unknown", source: "usage",
      detail: "ambiguous stage selection: " + [...roles].map(roleLabel).join(", ")};
  }
  return classifyTextureRole({usage: matches[0]?.stage?.type});
}

// Combine role evidence that was classified independently (for example one
// classification per material parameter group) without re-reading the source
// names for every material that shares a group.
export function mergeRoleClassifications(classifications, source = "parameter-name") {
  const list = (classifications ?? []).filter(item => item && typeof item === "object");
  // A group that conflicted internally must not lose that Unknown result just
  // because another group produced a definite role.
  const conflict = list.find(item => item.conflict);
  if (conflict) return {role: ROLES.UNKNOWN, evidence: "Unknown", source, conflict: true,
    detail: boundedText(conflict.detail ?? "conflicting evidence")};
  return classifyCandidates(list.map(item => ({role: item.role, evidence: item.evidence, detail: item.detail})), source);
}

// Keep only valid override fields. An empty result means "viewer defaults".
export function sanitizeOverrides(overrides) {
  if (!overrides || typeof overrides !== "object") return null;
  const out = {};
  if (FILTER_MODES.includes(overrides.filter)) out.filter = overrides.filter;
  if (ADDRESS_MODES.includes(overrides.address)) out.address = overrides.address;
  return out.filter || out.address ? out : null;
}

// Resolve one effective sampler state. mipmaps describes whether the bound
// texture actually has more than mip 0; a mipmapped default degrades to a plain
// linear min filter when it does not, and says so instead of sampling black.
export function resolveSamplerPolicy(role, overrides = null, {mipmaps = false} = {}) {
  const resolvedRole = normalizeRole(role);
  const defaults = SAMPLER_DEFAULTS[resolvedRole];
  const manual = sanitizeOverrides(overrides);
  const requestedFilter = manual?.filter ?? defaults.filter;
  const address = manual?.address ?? defaults.address;
  const degraded = [];
  // Report the filter that is actually applied: a mipmapped request without
  // mip levels renders as plain LINEAR, so the inspector must say LINEAR too.
  let filter = requestedFilter, minFilter;
  if (filter === "linear-mipmapped") {
    if (mipmaps) minFilter = "linear-mipmap-linear";
    else {
      filter = "linear";
      minFilter = "linear";
      degraded.push("Mipmapped default needs mip levels; the viewer uploads mip 0 only, so the min filter is LINEAR.");
    }
  } else minFilter = filter === "nearest" ? "nearest" : "linear";
  const magFilter = filter === "nearest" ? "nearest" : "linear";
  const wrap = address === "clamp" ? "clamp" : address === "mirror" ? "mirror" : "repeat";
  return {
    version: SAMPLER_POLICY_VERSION,
    role: resolvedRole,
    requestedRole: role,
    source: manual ? "manual-override" : "viewer-default",
    filter,
    requestedFilter,
    address,
    minFilter,
    magFilter,
    wrapS: wrap,
    wrapT: wrap,
    wrapR: wrap,
    evidence: APPROXIMATION_LABEL,
    override: manual,
    defaultState: {...defaults},
    degraded,
    comparison: resolvedRole === ROLES.COMPARISON
      ? {mode: "compare-ref-to-texture", func: "less", assumed: true, note: COMPARISON_ASSUMPTION}
      : null
  };
}

// Stable cache key for WebGLSampler objects and for tests.
export function samplerStateKey(state) {
  const s = state ?? {};
  return [s.minFilter ?? "linear", s.magFilter ?? "linear", s.wrapS ?? "repeat",
    s.wrapT ?? "repeat", s.comparison ? "compare-" + (s.comparison.func ?? "less") : "no-compare"].join("|");
}

export function filterLabel(filter) {
  return filter === "nearest" ? "Nearest" : filter === "linear-mipmapped" ? "Linear mipmapped" : "Linear";
}
export function addressLabel(address) {
  return address === "clamp" ? "Clamp" : address === "mirror" ? "Mirror" : "Repeat";
}
export function policySummary(state) {
  return filterLabel(state?.filter) + " · " + addressLabel(state?.address);
}

// Inspector evidence rows. Decoded, Attributed and Reconstructed stay
// separate on purpose: there is no single overall confidence score.
export const MATERIAL_EVIDENCE_ROWS = Object.freeze([
  Object.freeze({layer: "Decoded", label: "Geometry", status: "Verified",
    detail: "G1M geometry sections are parsed directly."}),
  Object.freeze({layer: "Decoded", label: "Texture stage types", status: "Decoded",
    detail: "Type codes are read; most meanings are Unverified or Unknown."}),
  Object.freeze({layer: "Attributed", label: "Material stage binding", status: "Attributed",
    detail: "Stage indices resolve against the loaded G1T order; the material association is the file's own binding."}),
  Object.freeze({layer: "Attributed", label: "Shader family", status: "Strongly supported",
    detail: "Family-level attribution only."}),
  Object.freeze({layer: "Attributed", label: "Exact shader set", status: "Unknown",
    detail: "No static selection evidence."}),
  Object.freeze({layer: "Reconstructed", label: "Sampler settings", status: APPROXIMATION_LABEL,
    detail: "Viewer policy defaults. " + UNKNOWN_ENGINE_STATE})
]);
