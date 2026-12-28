// SPDX-License-Identifier: GPL-3.0-only
// Extensions the viewer can open locally (file picker, folder index and catalog preview).
export const KTSR_EXTENSIONS = Object.freeze(["ktsr", "srsa", "sgcbin", "file"]);

export const PREVIEWABLE_EXTENSIONS = Object.freeze([
  "g1m", "g1t", "g1s", "g1e", "efpl", "g1mx", "g1p", "g1cox", "grp", "133d2c3b",
  "swg", "g1em", "rigbin", "kidsrender", "kidstask", "5b2970fc", "ktid", "kidsobjdb",
  "oid", "texinfo", "mtl", "g1co", "kts",
  ...KTSR_EXTENSIONS,
  "kscl", "2a7f3f74", "g1n", "1a6300fd", "sclshape", "6dbd6ea6"
]);

const PREVIEWABLE_EXTENSION_SET = new Set(PREVIEWABLE_EXTENSIONS);

export function isPreviewableExtension(ext) {
  return PREVIEWABLE_EXTENSION_SET.has(String(ext ?? "").toLowerCase());
}

export function isKtsrExtension(ext) {
  return KTSR_EXTENSIONS.includes(String(ext ?? "").toLowerCase());
}
