// SPDX-License-Identifier: GPL-3.0-only
// Face/slice selector state for layered G1T textures.
//
// Cube faces, array layers and volume depth slices all store one full mip
// chain per face/slice, and parseG1T exposes the stored count as
// textures[i].slices. Which header system (1/2/3) maps to cube, array or
// volume is still a hypothesis, so the selector uses the neutral
// "Face/slice" label and shows every stored face/slice. Pure data only: the
// DOM wiring lives in app.js.

// One option per stored face/slice, numbered 1-based for display. A missing or
// invalid count hides the selector; an out-of-range selection falls back to 0.
// The option list is capped: a crafted entry could claim a huge stored count
// and the real corpus maximum is 555, so the first MAX_SLICE_OPTIONS are
// offered and the selector reports when it is capped.
export const MAX_SLICE_OPTIONS = 1024;
export function sliceSelector(texture, selected = 0) {
  const raw = texture?.slices;
  const slices = Number.isSafeInteger(raw) && raw > 0 ? raw : 0;
  const capped = slices > MAX_SLICE_OPTIONS;
  let value = slices && Number.isSafeInteger(selected) && selected >= 0 && selected < slices ? selected : 0;
  if (capped && value >= MAX_SLICE_OPTIONS) value = 0;
  return {
    visible: slices > 1,
    slices,
    capped,
    value,
    options: Array.from({length: Math.min(slices, MAX_SLICE_OPTIONS)}, (_, i) => ({value: i, label: "Face/slice " + (i + 1) + " of " + slices}))
  };
}

// Keep exports of different stored slices distinct in the download directory.
export function texturePngName(name,index,slice,slices) {
  return String(name).replace(/\.[^.]+$/,"")+"_"+index+(slices>1?"_slice"+(slice+1):"")+".png";
}
