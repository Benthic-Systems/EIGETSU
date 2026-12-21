// SPDX-License-Identifier: GPL-3.0-only

// Folder entries describe files by extension; session entries already have a kind.
// .bin is shared with the FData inventory, so only an entry whose header was
// classified as a movie is a movie.
export function folderAssetKind(extension, entry = null) {
  switch (String(extension ?? "").toLowerCase()) {
    case "g1m": return "model";
    case "g1t": return "texture";
    case "g1s": return "shader-set";
    case "g1e": return "effect";
    case "efpl": return "efpl";
    case "g1mx": return "model-pack";
    case "g1p": return "physics";
    case "g1cox": return "g1cox";
    case "kscl": return "kscl";
    case "g1co": return "g1co";
    case "ktsr":
    case "srsa":
    case "sgcbin":
    case "file": return "ktsr";
    case "grp": return "grp";
    case "133d2c3b": return "sid";
    case "swg": return "shader-params";
    case "g1em": return "effect-meta";
    case "rigbin": return "rig-table";
    case "kidsrender":
    case "kidstask": return "kids-records";
    case "5b2970fc": return "ktf2";
    case "texinfo": return "texinfo";
    case "mtl": return "mtl";
    case "kts": return "texture-slots";
    case "2a7f3f74":
    case "g1n":
    case "1a6300fd":
    case "sclshape":
    case "6dbd6ea6": return "oneoff";
    case "bin": return entry?.movie ? "movie" : null;
    default: return null;
  }
}

function matchesType(kind, filter) {
  return Boolean(kind) && (filter === "all" || kind === filter);
}

function queryMatcher(query) {
  const terms = String(query ?? "").toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return () => true;
  return text => {
    const haystack = String(text ?? "").toLowerCase();
    return terms.every(term => haystack.includes(term));
  };
}

export function filterSessionAssets(entries, query = "", filter = "all") {
  const matches = queryMatcher(query);
  return entries.filter(entry => matchesType(entry.kind, filter) && matches(entry.name));
}

export function filterFolderAssets(entries, query = "", filter = "all") {
  const matches = queryMatcher(query);
  return entries.filter(entry => matchesType(folderAssetKind(entry.ext, entry), filter) && matches(entry.searchText));
}
