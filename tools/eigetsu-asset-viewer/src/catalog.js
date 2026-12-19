// SPDX-License-Identifier: GPL-3.0-only
// Catalog entries contain identifiers and evidence notes only. No game files.
const dlcCandidate = (fileId, sha256, archive, detail, note = "") => ({
  id: "dlc-" + fileId, name: "Saber DLC candidate",
  aliases: ["Yamato Takeru", "Phantasmal Dress"],
  variant: detail + " · " + fileId, status: "candidate", fileId, sha256,
  evidence: "Archive " + archive + " is listed for SteamDB depot 2473120. CharacterEditor links this G1M as a model. " + note + " Character identity and costume slot remain unverified."
});
export const referenceEntries = [
  dlcCandidate("2d442b8d", "4bdf5b3f75cf18504b22d491298f201f077ab2b3ae5bb3a57be423cb2090d61e", "b1f7d825", "Strongest candidate", "Its silhouette resembles the Phantasmal Dress artwork and it shares a LODModel record with 6f1f12e9."),
  dlcCandidate("6f1f12e9", "3088db415c249f4499e8b3ecc5a557124ece770c3192434191d388af7b31ff2f", "b1f7d825", "Linked LOD candidate", "The same LODModel record also references 2d442b8d."),
  dlcCandidate("772ad530", "fe80197f4ac4e65195683796bda1ea8ea91c49a8dc4b5d65d6d335b5727e8af6", "726108c8", "Seated candidate"),
  dlcCandidate("6bdbeeff", "8fa9ab660ebbe53521adebec5eb62bf4c07ac0f6eb009b35ed522016da73d183", "e0946197", "Kneeling candidate"),
{
  id: "scene-284ce16d",
  name: "Saber scene reference",
  aliases: [],
  variant: "DLC scene reference",
  status: "reference",
  fileId: "284ce16d",
  sha256: "eb4389fa70eeba62092791df6d770b1cdd9d784c44d1ee2ab38d91963430ef6a",
  evidence: "Scene object obj-s030-dlc-kyaku-saber-01 links to this G1M. The character identity is unverified."
}];

const hashPattern = /^[0-9a-f]{64}$/;
const clean = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
export const normalizeSearch = value => String(value ?? "").normalize("NFKC").toLowerCase().trim();

export function fileIdFromName(name) {
  return /(?:^|[_-])(?:0x)?([0-9a-f]{8})\.g1m$/i.exec(String(name ?? ""))?.[1].toLowerCase() ?? null;
}

export function searchCatalog(entries, query) {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return entries.filter(entry => {
    const haystack = normalizeSearch([entry.name, ...entry.aliases, entry.variant, entry.fileId, entry.sha256].join(" "));
    return terms.every(term => haystack.includes(term));
  });
}

export function matchCatalog(entries, sha256) {
  if (!hashPattern.test(sha256 ?? "")) return [];
  return entries.filter(entry => entry.sha256 === sha256);
}

export function makePersonalLabel({name, aliases = "", variant = "", evidence = "", sha256, fileId = null}) {
  name = clean(name, 80);
  evidence = clean(evidence, 240);
  if (!name || !evidence || !hashPattern.test(sha256 ?? "")) throw new Error("A name, identification note and SHA-256 are required.");
  const names = [...new Set(String(aliases).split(",").map(x => clean(x, 80)).filter(Boolean))].slice(0, 8);
  return {
    id: "personal-" + sha256, name, aliases: names, variant: clean(variant, 80) || "Unspecified",
    status: "personal", fileId: /^[0-9a-f]{8}$/.test(fileId ?? "") ? fileId : null, sha256, evidence
  };
}

export function readPersonalLabels(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const labels = new Map();
    for (const entry of parsed.slice(0, 500)) {
      try {
        const label = makePersonalLabel({...entry, aliases: Array.isArray(entry.aliases) ? entry.aliases.join(",") : ""});
        labels.set(label.sha256, label);
      } catch {}
    }
    return [...labels.values()];
  } catch { return []; }
}

export async function sha256Bytes(bytes, cryptoApi = globalThis.crypto) {
  if (!cryptoApi?.subtle) return null;
  try {
    const digest = await cryptoApi.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

// Keep the selected button in the DOM so keyboard focus survives selection.
export function markCatalogSelection(rows, selected) {
  for (const row of rows) row.setAttribute("aria-current", String(row === selected));
}
