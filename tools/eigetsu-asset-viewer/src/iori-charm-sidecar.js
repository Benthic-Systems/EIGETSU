// SPDX-License-Identifier: GPL-3.0-only
// Optional user-local descriptor. Never part of the approved two-file importer.
import {createIoriCharm} from "./iori-charm.js";
const COMMON_KEYS = ["schema","meshSha256","transformSha256","poseId","swordId","charmId",
  "charmMeshId","swordParentConfirmed","pivotMethod","pivot","length","gravity"];
const SHA = /^[a-f0-9]{64}$/;
const finite = value => typeof value === "number" && Number.isFinite(value);

export const IORI_CHARM_SIDECAR_LIMIT = 16 * 1024;

export async function readIoriCharmSidecar(file, scene) {
  if (!file || typeof file.size !== "number" || file.size < 1 || file.size > IORI_CHARM_SIDECAR_LIMIT)
    return {ok:false,reason:"Choose one sidecar JSON file no larger than 16 KiB."};
  if (!scene || scene.kind !== "approved-iori-scene/1" || !scene.attachmentSource)
    return {ok:false,reason:"Import the approved mesh and transform JSON pair before selecting a charm sidecar."};
  try {
    const value = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype)
      return {ok:false,reason:"Sidecar fields do not match the supported schema."};
    const source = scene.attachmentSource;
    const hasBone = Object.hasOwn(value,"swordParentBone"), hasObject = Object.hasOwn(value,"swordParentObject");
    const parentKind = hasBone === hasObject ? null : hasBone ? "bone" : "object";
    const expectedKeys = [...COMMON_KEYS,hasBone?"swordParentBone":"swordParentObject"].sort().join("|");
    if (Object.keys(value).sort().join("|") !== expectedKeys)
      return {ok:false,reason:"Sidecar fields do not match the supported schema."};
    const parentId = parentKind === "bone" ? value.swordParentBone : value.swordParentObject;
    const expectedParent = parentKind === "bone" ? source.swordParentBone : source.swordObjectId;
    if (value.schema !== "iori-charm-sidecar/1" || value.meshSha256 !== source.meshSha256 ||
        !SHA.test(value.meshSha256) || !SHA.test(value.transformSha256) ||
        value.transformSha256 !== source.transformSha256 || value.poseId !== scene.poseId ||
        value.swordId !== "prop-c" || value.charmId !== "prop-unassigned" ||
        value.charmMeshId !== source.charmMeshId ||
        parentKind === null || typeof parentId !== "string" || !parentId || parentId !== expectedParent ||
        value.swordParentConfirmed !== true || value.pivotMethod !== "estimated" ||
        !Array.isArray(value.pivot) || value.pivot.length !== 3 || !value.pivot.every(finite))
      return {ok:false,reason:"Sidecar identity, source hashes, pose, mesh, or confirmed parent does not match this import."};
    const solverSpec={pivot:value.pivot,length:value.length,gravity:value.gravity};
    createIoriCharm(solverSpec); // Reject invalid physical values before registration.
    return {ok:true,spec:Object.freeze({scene,poseId:scene.poseId,evidence:"estimated-local",
      swordId:value.swordId,charmId:value.charmId,parentKind,parentId,pivot:Object.freeze(value.pivot.slice()),
      length:value.length,gravity:value.gravity,parentConfirmed:true,allowEstimatedPivot:true})};
  } catch {
    return {ok:false,reason:"Sidecar JSON could not be decoded or validated."};
  }
}
