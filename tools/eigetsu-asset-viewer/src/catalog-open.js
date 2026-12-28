// SPDX-License-Identifier: GPL-3.0-only
// File IDs and previously recorded hashes locate candidates. Only the bytes
// read from the current folder establish identity.
export const MAX_CATALOG_CANDIDATES = 8;
const MAX_MODEL_BYTES = 256 * 1024 * 1024;
export function resolveCatalogModel(target, folder, knownHash = entry => entry.sha256) {
  if (!target || (target.ext && target.ext !== "g1m") || !/^[0-9a-f]{64}$/.test(target.sha256 ?? ""))
    return {status:"unsupported"};
  if (!folder?.connected) return {status:"disconnected"};
  if (!folder.finished || !folder.complete || folder.indexing) return {status:"incomplete"};
  const candidates = folder.entries.filter(entry => entry.ext === "g1m" &&
    (entry.sha256 === target.sha256 || knownHash(entry) === target.sha256 ||
      (target.fileId && entry.fileId === target.fileId)));
  if (!candidates.length) return {status:"missing"};
  if (candidates.length > MAX_CATALOG_CANDIDATES) return {status:"ambiguous"};
  return {status:"ready", candidates, ...(candidates.length === 1 ? {entry:candidates[0]} : {})};
}

export const catalogOpenGuidance = {
  unsupported:"Select a model with a SHA-256 identity, or open a local file explicitly.",
  disconnected:"Connect and index your game folder, or open a local file explicitly.",
  incomplete:"The folder index is incomplete. Finish indexing or select a file explicitly.",
  missing:"No indexed ID or known hash matches. For a renamed file, open it explicitly to verify its SHA-256.",
  ambiguous:"The candidates could not be uniquely verified. Choose the intended file in the folder or open it explicitly.",
  mismatch:"The decoded SHA-256 does not match the catalog. Choose a file explicitly; its identity is unconfirmed.",
  failed:"The model could not be read or decoded. Check folder access and select a file explicitly.",
  busy:"Another file is opening. Try again when it finishes."
};

export function catalogSelectionKey(entry, inventory = false) {
  if (!entry) return null;
  return inventory ? "asset:" + JSON.stringify([entry.sha256, entry.archive, entry.offset]) : "entry:" + entry.id;
}

// Every navigation invalidates the previous request, including while reading or
// hashing. The commit callback must honor live() before changing the session.
export function createCatalogOpener() {
  let generation = 0;
  const cancel = () => { ++generation; };
  async function open(target, folder, {read, hash, commit, knownHash, stillValid = () => true}) {
    const request = ++generation;
    const live = () => request === generation && stillValid();
    const result = resolveCatalogModel(target, folder, knownHash);
    if (result.status !== "ready") return result.status;
    try {
      let match = null, uncertain = false, count = 0;
      for (const entry of result.candidates) {
        if (!live()) return "cancelled";
        try {
          const size = entry.descriptor?.raw ?? entry.file?.size ?? entry.size;
          if (size != null && size > MAX_MODEL_BYTES) throw new Error("Model exceeds size limit.");
          const bytes = await read(entry);
          if (!live()) return "cancelled";
          if (bytes.byteLength > MAX_MODEL_BYTES) throw new Error("Model exceeds size limit.");
          const digest = await hash(bytes);
          if (!live()) return "cancelled";
          if (!/^[0-9a-f]{64}$/.test(digest ?? "")) throw new Error("Hash unavailable.");
          if (digest === target.sha256) {
            count++;
            if (count === 1) match = {entry, bytes, digest};
          }
        } catch {
          if (!live()) return "cancelled";
          uncertain = true;
        }
      }
      if (!live()) return "cancelled";
      if (count > 1 || (uncertain && result.candidates.length > 1)) return "ambiguous";
      if (uncertain) return "failed";
      if (!match) return "mismatch";
      const outcome = await commit(match.entry, match.bytes, match.digest, live);
      return live() ? (outcome ?? "opened") : "cancelled";
    } catch {
      return live() ? "failed" : "cancelled";
    }
  }
  return {open, cancel};
}
