// SPDX-License-Identifier: GPL-3.0-only

// Folder entries describe files by extension; session entries already have a kind.
// .bin is shared with the FData inventory, so only an entry whose header was
// classified as a movie is a movie.
// Archive paths alone identify a container, so include the descriptor offset.
export function folderDeepLinkIdentity(entry) {
  if (!entry) return null;
  return entry.descriptor ? "fdata:" + JSON.stringify([entry.path, entry.descriptor.offset, entry.fileId, entry.ext]) : entry.path;
}

export function resolveFolderDeepLink(entries, identity) {
  const exact = entries.filter(entry => folderDeepLinkIdentity(entry) === identity);
  if (exact.length === 1) return exact[0];
  if (exact.length) return null;
  // Older links used the container path. Accept them only when unambiguous.
  const legacy = entries.filter(entry => entry.path === identity);
  return legacy.length === 1 ? legacy[0] : null;
}

export function resolveSavedFolderAsset(entries, asset) {
  if (!asset) return null;
  const matches=entries.filter(entry=>entry.path===asset.path&&entry.name===asset.name&&
    (asset.offset==null||entry.descriptor?.offset===asset.offset));
  return matches.length===1?matches[0]:null;
}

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
  const normalize = value => String(value ?? "").normalize("NFKC").toLowerCase().trim();
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return () => true;
  return text => {
    const haystack = normalize(text);
    return terms.every(term => haystack.includes(term));
  };
}

export function filterSessionAssets(entries, query = "", filter = "all") {
  const matches = queryMatcher(query);
  return entries.filter(entry => {
    if (!matchesType(entry.kind, filter)) return false;
    // Use only classification metadata already stored on the movie record.
    const extra = entry.kind === "movie" && typeof entry.data?.container === "string" ? entry.data.container : "";
    return matches(extra ? entry.name + " " + extra : entry.name);
  });
}

export function filterFolderAssets(entries, query = "", filter = "all") {
  const matches = queryMatcher(query);
  return entries.filter(entry => matchesType(folderAssetKind(entry.ext, entry), filter) && matches(entry.searchText));
}

export function filterSavedRecords(entries, query = "") {
  const matches = queryMatcher(query);
  return entries.filter(entry => matches([entry.name, entry.ext, entry.ext && folderAssetKind(entry.ext)].filter(Boolean).join(" ")));
}
