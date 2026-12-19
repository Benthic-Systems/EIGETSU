// SPDX-License-Identifier: GPL-3.0-only
// EXPERIMENTAL toon-ramp helpers for the asset viewer.
//
// The row mapping follows a mechanism reported for Atelier Ryza by external
// research: v = (rampIndex - 0.5) / rampTextureHeight. That mechanism is
// UNPROVEN for Fate/Samurai Remnant, and the row orientation (which end of the
// texture row 0 is) is unverified too. Observed rampIndex values in the sample
// data are {0-6, 8, 10, 18, 20}; the key-light response is an experimental
// horizontal coordinate. A rampIndex of 0 or less means "no ramp".
// The best candidate ramp texture so far (G1T file ID 989a5cef, BC7 256x256)
// is a lead, not a confirmed ramp.

// Sampled v coordinate of one ramp row, clamped to the texture. Returns null
// when there is no ramp or no usable texture height.
export function rampRowV(rampIndex, height) {
  if (!Number.isFinite(rampIndex) || rampIndex <= 0) return null;
  if (!Number.isFinite(height) || height <= 0) return null;
  return Math.min(1, Math.max(0, (rampIndex - 0.5) / height));
}

// Decode a material parameter value as a rampIndex. Kind 5 is int32 and kind 1
// is a single f32 (parser notes, unverified); other kinds are ignored.
function rampIndexValue(param) {
  const values = param?.values;
  if (!values || values.byteLength < 4) return null;
  const view = new DataView(values.buffer, values.byteOffset, values.byteLength);
  if (param.kind === 5) return view.getInt32(0, true);
  if (param.kind === 1) return view.getFloat32(0, true);
  return null;
}

// Per material parameter group, the first parameter named "rampIndex" as a
// number, or null. Group order follows the material list, but the
// group<->material association is INFERRED, not verified, so index i is only a
// best guess for material i.
export function materialRampIndices(model) {
  const groups = model?.materialParams;
  if (!Array.isArray(groups)) return [];
  return groups.map(group => {
    const params = Array.isArray(group?.params) ? group.params : [];
    const param = params.find(p => p?.name === "rampIndex");
    return param ? rampIndexValue(param) : null;
  });
}
