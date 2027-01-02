// SPDX-License-Identifier: GPL-3.0-only
// PRIVATE REVIEW CANDIDATE ONLY. One-file local review bundle for the one-click
// Iori Mounting Studio review flow: the approved profile pair plus one candidate
// map, each base64-encoded so the exact original bytes survive the round trip.
//
// Trust model: the bundle is untrusted input. Every decoded component is hashed
// and compared only against the caller-supplied preset pins from the private
// trusted configuration (iori-private-review-presets.js). The schema is closed,
// so a bundle can never declare its own hash pin. A profile pair that matches
// no trusted preset - including a v1/v2 mix - fails closed as one reason.
// No path, directory, network or filesystem access happens here; the host
// obtains the single file through the normal browser file chooser and the
// bundle stays outside the server root.
import {APPROVED_INPUT_LIMIT} from "./iori-approved-import.js";
import {LINK_LIMITS, LinkError, check, digest} from "./iori-appearance-source.js";

const MiB = 1024 * 1024;
export const PRIVATE_BUNDLE_SCHEMA = "iori-private-review-bundle/1";
// The raw bundle file holds two 10 MiB profile caps plus the 4 MiB review cap
// after base64 decoding; ~32 MiB of base64 plus JSON overhead stays under this.
export const PRIVATE_BUNDLE_LIMITS = Object.freeze({
  file: 34 * MiB,
  profile: APPROVED_INPUT_LIMIT,
  map: LINK_LIMITS.review
});
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function closed(object, fields) {
  check(object && typeof object === "object" && !Array.isArray(object) &&
    Object.keys(object).length === fields.length && fields.every(key => Object.hasOwn(object, key)),
    "bundle-schema");
}

function decode(text, cap) {
  check(typeof text === "string" && text.length > 0 && text.length % 4 === 0 && BASE64.test(text),
    "bundle-base64");
  let bytes;
  try { bytes = Uint8Array.from(atob(text), char => char.charCodeAt(0)); }
  catch { throw new LinkError("bundle-base64"); }
  check(bytes.length > 0 && bytes.length <= cap, "bundle-limit");
  return bytes;
}

// input: the raw bundle file bytes. presets: trusted preset array (each with
// id, meshes, transforms and map pins) from the private configuration.
// expected: optional preset id chosen by the user at the labeled button.
// Returns {preset, meshes, transforms, map} with the exact original bytes.
export async function parsePrivateReviewBundle(input, {presets, expected} = {}) {
  try {
    check(input instanceof Uint8Array && input.length > 0 && input.length <= PRIVATE_BUNDLE_LIMITS.file,
      "bundle-limit");
    check(Array.isArray(presets) && presets.length > 0 &&
      presets.every(preset => preset && typeof preset === "object" &&
        typeof preset.id === "string" && typeof preset.meshes === "string" &&
        typeof preset.transforms === "string" && typeof preset.map === "string"), "invalid-host");
    let bundle;
    try { bundle = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(input)); }
    catch { throw new LinkError("bundle-schema"); }
    const declared = bundle?.preset;
    closed(bundle, declared === undefined ? ["schema", "meshes", "transforms", "map"] :
      ["schema", "preset", "meshes", "transforms", "map"]);
    check(bundle.schema === PRIVATE_BUNDLE_SCHEMA, "bundle-schema");
    if (declared !== undefined) check(presets.some(preset => preset.id === declared), "bundle-schema");
    const meshes = decode(bundle.meshes, PRIVATE_BUNDLE_LIMITS.profile);
    const transforms = decode(bundle.transforms, PRIVATE_BUNDLE_LIMITS.profile);
    const map = decode(bundle.map, PRIVATE_BUNDLE_LIMITS.map);
    const [meshesSha, transformsSha, mapSha] = await Promise.all(
      [digest(meshes), digest(transforms), digest(map)]);
    const preset = presets.find(candidate => candidate.meshes === meshesSha &&
      candidate.transforms === transformsSha);
    // An unknown or mixed profile pair is one truthful reason; never guess.
    check(preset, "profile-or-pose");
    check(expected === undefined || preset.id === expected, "preset-mismatch");
    check(declared === undefined || declared === preset.id, "preset-mismatch");
    // Only the trusted independent pin decides; a self-declared pin is
    // impossible because the schema above is closed.
    check(mapSha === preset.map, "unreviewed-map");
    return {preset, meshes, transforms, map};
  } catch (error) {
    if (error instanceof LinkError) throw error;
    throw new LinkError("bundle-schema");
  }
}

// The verified bundle bytes become the exact File inputs the strict approved
// importer expects; names must match its two-file contract.
export function bundleImportFiles({meshes, transforms}) {
  return [
    new File([meshes], "iori-meshes.json", {type: "application/json"}),
    new File([transforms], "approved-mount-transforms.json", {type: "application/json"})
  ];
}