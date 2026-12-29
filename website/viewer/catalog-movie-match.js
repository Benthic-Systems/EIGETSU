// SPDX-License-Identifier: GPL-3.0-only
// Resolve only user-audited local media, verifying complete bytes before opening.
export async function resolveExactLocalMovie(entries, identity, {read, hash, isLive = () => true}) {
  const filename = String(identity.filename ?? identity.name).toLowerCase();
  const candidates = entries.filter(entry => entry &&
    (String(entry.fileId ?? "").toLowerCase() === identity.fileId || String(entry.name ?? "").toLowerCase() === filename ||
      String(entry.path ?? "").split(/[\\/]/).at(-1).toLowerCase() === filename));
  if (!isLive()) return {status:"cancelled"};
  if (!candidates.length) return {status:"missing"};
  const matches = [];
  let unreadable = false;
  for (const entry of candidates) {
    if (!isLive()) return {status:"cancelled"};
    let digest;
    try { digest = await hash(await read(entry)); } catch { unreadable = true; continue; }
    if (!isLive()) return {status:"cancelled"};
    if (digest === identity.sha256) matches.push(entry);
  }
  if (!isLive()) return {status:"cancelled"};
  if (unreadable) return {status:"unreadable"};
  if (matches.length === 1) return {status:"match", entry:matches[0]};
  return {status:matches.length ? "ambiguous" : "mismatch"};
}
