// SPDX-License-Identifier: GPL-3.0-only
// Build an EIGETSU inventory catalog (eigetsu-catalog/2 JSONL) from an
// extracted FData inventory, optionally merging embedded-name survey lines.
// Node built-ins only; no game data is embedded. The catalog contains file
// identifiers, sizes, hashes, archive paths and extracted name strings only.
import {createReadStream, createWriteStream} from "node:fs";
import {mkdir} from "node:fs/promises";
import {once} from "node:events";
import {createInterface} from "node:readline";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {MAX_CATALOG_IDENTITIES, MAX_IDENTITY_NAME, MAX_CATALOG_ENTRIES} from "../src/catalog.js";

export const USAGE = "Usage: node tools/build-catalog.mjs --entries <entries.jsonl> --archives <archives.jsonl> [--names <names.jsonl>] --out <catalog.jsonl>";
const hex = (value, length) => typeof value === "string" && new RegExp("^[0-9a-f]{" + length + "}$").test(value);
const fmt = n => new Intl.NumberFormat("en-US").format(n);

export function extensionOf(output) {
  const base = String(output ?? "").split(/[\\/]/).pop();
  const dot = base.lastIndexOf(".");
  if (dot < 0 || dot === base.length - 1) return "bin";
  const ext = base.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]+$/.test(ext) ? ext : "bin";
}

async function eachLine(file, fn) {
  const input = createReadStream(file, {encoding: "utf8"});
  const lines = createInterface({input, crlfDelay: Infinity});
  let number = 0;
  try {
    for await (const line of lines) {
      number++;
      if (line.trim()) await fn(line, number);
    }
  } finally {
    input.destroy();
  }
}

function readEntry(line, number) {
  let entry;
  try { entry = JSON.parse(line); }
  catch (error) { throw new Error("entries line " + number + ": invalid JSON (" + error.message + ")."); }
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("entries line " + number + ": expected an object.");
  if (!hex(entry.file_id, 8)) throw new Error("entries line " + number + ": invalid file_id.");
  if (!hex(entry.type_id, 8)) throw new Error("entries line " + number + ": invalid type_id.");
  if (!hex(entry.sha256, 64)) throw new Error("entries line " + number + ": invalid sha256.");
  if (!Number.isSafeInteger(entry.bytes) || entry.bytes < 0) throw new Error("entries line " + number + ": invalid bytes.");
  if (!Number.isSafeInteger(entry.offset) || entry.offset < 0) throw new Error("entries line " + number + ": invalid offset.");
  if (typeof entry.source !== "string" || !entry.source) throw new Error("entries line " + number + ": missing source archive.");
  if (typeof entry.output !== "string" || !entry.output) throw new Error("entries line " + number + ": missing output path.");
  return entry;
}

// Map one survey line to a catalog identity record. The survey format is
// {sha256,file_id,ext,name,source_format,where,confidence}; only the fields
// used for identity are carried into the catalog.
export function identityFromSurvey(line, number = 0) {
  let value;
  try { value = JSON.parse(line); }
  catch (error) { throw new Error("names line " + number + ": invalid JSON (" + error.message + ")."); }
  if (!hex(value?.sha256, 64)) throw new Error("names line " + number + ": invalid sha256.");
  const fileId = value.file_id ?? null;
  if (fileId !== null && !hex(fileId, 8)) throw new Error("names line " + number + ": invalid file_id.");
  const name = typeof value.name === "string" ? value.name.trim().slice(0, MAX_IDENTITY_NAME) : "";
  if (!name) throw new Error("names line " + number + ": missing name.");
  if (typeof value.source_format !== "string" || !/^[a-z0-9]+$/.test(value.source_format)) throw new Error("names line " + number + ": invalid source_format.");
  if (!["high", "medium", "low"].includes(value.confidence)) throw new Error("names line " + number + ": invalid confidence.");
  return {kind: "identity", sha256: value.sha256, fileId, name, source: "embedded:" + value.source_format, confidence: value.confidence};
}

export async function buildCatalog({entriesPath, archivesPath, namesPath = null, outPath, log = () => {}}) {
  const archives = new Map();
  await eachLine(archivesPath, (line, number) => {
    let archive;
    try { archive = JSON.parse(line); }
    catch (error) { throw new Error("archives line " + number + ": invalid JSON (" + error.message + ")."); }
    if (typeof archive?.source !== "string" || !archive.source) throw new Error("archives line " + number + ": missing source.");
    if (!Number.isSafeInteger(archive.bytes) || archive.bytes < 0) throw new Error("archives line " + number + ": invalid bytes.");
    if (!hex(archive.sha256, 64)) throw new Error("archives line " + number + ": invalid sha256.");
    if (archives.has(archive.source)) throw new Error("archives line " + number + ": duplicate source " + archive.source + ".");
    archives.set(archive.source, {bytes: archive.bytes, sha256: archive.sha256});
  });

  const identities = [], identityKeys = new Set();
  if (namesPath) await eachLine(namesPath, (line, number) => {
    const identity = identityFromSurvey(line, number);
    const key = [identity.sha256, identity.fileId ?? "", identity.name, identity.source, identity.confidence].join("|");
    if (identityKeys.has(key)) return;
    if (identities.length >= MAX_CATALOG_IDENTITIES) throw new Error("names file exceeds the " + fmt(MAX_CATALOG_IDENTITIES) + " identity limit.");
    identityKeys.add(key);
    identities.push(identity);
  });

  // First pass: counts needed for the meta line.
  let entries = 0, bytes = 0;
  const extensions = new Set(), shaCounts = new Map(), missingArchives = new Set();
  await eachLine(entriesPath, (line, number) => {
    const entry = readEntry(line, number);
    entries++;
    if (entries > MAX_CATALOG_ENTRIES) throw new Error("entries file exceeds the " + fmt(MAX_CATALOG_ENTRIES) + " entry limit.");
    bytes += entry.bytes;
    extensions.add(extensionOf(entry.output));
    shaCounts.set(entry.sha256, (shaCounts.get(entry.sha256) ?? 0) + 1);
    if (!archives.has(entry.source)) missingArchives.add(entry.source);
  });
  if (missingArchives.size) throw new Error("entries reference " + missingArchives.size + " archive(s) missing from " + archivesPath + ", e.g. " + [...missingArchives][0] + ".");
  let duplicateGroups = 0, duplicateRows = 0;
  for (const count of shaCounts.values()) if (count > 1) { duplicateGroups++; duplicateRows += count; }

  const source = {entries, archives: archives.size, extensions: extensions.size, bytes, duplicateGroups, duplicateRows};
  if (namesPath) source.identities = identities.length;
  const meta = {
    kind: "meta", schema: "eigetsu-catalog/2", generated: new Date().toISOString(), source,
    archives: Object.fromEntries([...archives].sort(([a], [b]) => a.localeCompare(b)))
  };

  // Second pass: stream the asset lines after the meta line, then identities
  // in survey order so the output is deterministic for a given input.
  await mkdir(path.dirname(path.resolve(outPath)), {recursive: true});
  const output = createWriteStream(outPath, {encoding: "utf8"});
  const write = async line => { if (!output.write(line + "\n")) await once(output, "drain"); };
  await write(JSON.stringify(meta));
  await eachLine(entriesPath, async (line, number) => {
    const entry = readEntry(line, number);
    await write(JSON.stringify({
      kind: "asset", fileId: entry.file_id, typeId: entry.type_id, ext: extensionOf(entry.output),
      size: entry.bytes, sha256: entry.sha256, archive: entry.source, offset: entry.offset
    }));
  });
  for (const identity of identities) await write(JSON.stringify(identity));
  output.end();
  await once(output, "close");

  const summary = {entries, archives: archives.size, extensions: extensions.size, bytes, duplicateGroups, duplicateRows, identities: identities.length};
  log("Wrote " + outPath);
  log("  " + fmt(entries) + " entries · " + fmt(extensions.size) + " extensions · " + fmt(archives.size) + " archives · " + fmt(bytes) + " bytes");
  log("  " + fmt(duplicateGroups) + " duplicate SHA-256 groups (" + fmt(duplicateRows) + " rows)" + (namesPath ? " · " + fmt(identities.length) + " identities" : ""));
  return summary;
}

const self = fileURLToPath(import.meta.url);
const invoked = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invoked && invoked.toLowerCase() === self.toLowerCase()) {
  const args = process.argv.slice(2);
  const option = name => {
    const index = args.indexOf(name);
    if (index < 0) return null;
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error("Missing value for " + name + ".");
    return value;
  };
  try {
    const entriesPath = option("--entries"), archivesPath = option("--archives"), namesPath = option("--names"), outPath = option("--out");
    if (!entriesPath || !archivesPath || !outPath) throw new Error(USAGE);
    await buildCatalog({entriesPath, archivesPath, namesPath, outPath, log: console.log});
  } catch (error) {
    console.error(error.message);
    if (!String(error.message).startsWith("Usage:")) console.error(USAGE);
    process.exitCode = 1;
  }
}
