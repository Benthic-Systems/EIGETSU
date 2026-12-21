// SPDX-License-Identifier: GPL-3.0-only
// COLLADA 1.4.1 export for a parsed G1M model. Geometry is one mesh per
// submesh; skinned submeshes gain a skin controller whose inverse bind
// matrices come from the bind pose. A pose Map is baked into the joint nodes
// as a static snapshot, never as an animation. Textures become embedded PNG
// data URIs, and every name is XML-escaped. Matrices and array data keep the
// viewer's column-major layout.
import {stageTypeInfo, materialStageMap} from "./materials.js";
import {normalizeQuaternion} from "./motion.js";
import {localRotation} from "./skeleton.js";
import {encodePNG} from "./png.js";

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const ENTITIES = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"};
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function fail(message) { throw new Error(message); }

function escapeXML(value) {
  if (typeof value !== "string") fail("Expected a string to XML-escape.");
  // XML 1.0 forbids control characters and unpaired surrogate code units.
  return Array.from(value, character => {
    const cp = character.codePointAt(0);
    if (!(cp === 9 || cp === 10 || cp === 13 || (cp >= 0x20 && cp <= 0xd7ff) ||
          (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff))) return "\ufffd";
    return ENTITIES[character] ?? character;
  }).join("");
}

// COLLADA 1.4.1 name attributes are NCNames. Preserve Unicode letters
// while replacing spaces and punctuation that the schema cannot accept.
function xmlName(value, fallback = "unnamed") {
  let name = value.replace(/[^\p{L}\p{N}\p{M}_.-]+/gu, "_").replace(/^_+|_+$/g, "");
  if (!name) name = fallback;
  if (!/^[\p{L}_]/u.test(name)) name = "_" + name;
  return escapeXML(name);
}

// Six fixed decimals keep the document deterministic; -0 prints as 0.
function format(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) fail("Cannot write a non-finite number to XML.");
  const text = value.toFixed(6);
  return text === "-0.000000" ? "0.000000" : text;
}

function formatAll(values) {
  const out = [];
  for (let i = 0; i < values.length; i++) out.push(format(values[i]));
  return out.join(" ");
}

// COLLADA float4x4 is row-major while the viewer's matrices are column-major,
// so each 16-element matrix is transposed when it is written to XML.
function formatMatrices(values) {
  const out = [];
  for (let at = 0; at + 16 <= values.length; at += 16) {
    for (let row = 0; row < 4; row++) for (let column = 0; column < 4; column++) out.push(format(values[at + column * 4 + row]));
  }
  return out.join(" ");
}

function finite(values, length, label) {
  if (!values || typeof values.length !== "number" || values.length < length) {
    fail(label + " must have " + length + " components.");
  }
  const out = new Array(length);
  for (let i = 0; i < length; i++) {
    const x = Number(values[i]);
    if (!Number.isFinite(x)) fail(label + " has a non-finite component.");
    out[i] = x;
  }
  return out;
}

function base64(bytes) {
  const chunks = [];
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64[a >> 2] + BASE64[((a & 3) << 4) | (b >> 4)] +
      (i + 1 < bytes.length ? BASE64[((b & 15) << 2) | (c >> 6)] : "=") +
      (i + 2 < bytes.length ? BASE64[c & 63] : "=");
    if (out.length >= 16384) { chunks.push(out); out = ""; }
  }
  chunks.push(out);
  return chunks.join("");
}

// Column-major 4x4 helpers, matching the viewer's skinning math.
function quatMatrix([x, y, z, w]) {
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, xw = x * w, yw = y * w, zw = z * w;
  return new Float64Array([
    1 - 2 * (yy + zz), 2 * (xy + zw), 2 * (xz - yw), 0,
    2 * (xy - zw), 1 - 2 * (xx + zz), 2 * (yz + xw), 0,
    2 * (xz + yw), 2 * (yz - xw), 1 - 2 * (xx + yy), 0,
    0, 0, 0, 1
  ]);
}
function localMatrix(translation, rotation, scale) {
  const m = quatMatrix(rotation);
  for (let i = 0; i < 3; i++) { m[i] *= scale[0]; m[4 + i] *= scale[1]; m[8 + i] *= scale[2]; }
  m[12] = translation[0]; m[13] = translation[1]; m[14] = translation[2];
  return m;
}
function multiply(a, b) {
  const c = new Float64Array(16);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) c[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return c;
}
function invertAffine(m) {
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det || !Number.isFinite(det)) fail("A joint has a non-invertible bind transform.");
  const s = 1 / det;
  const r00 = A * s, r01 = (c * h - b * i) * s, r02 = (b * f - c * e) * s;
  const r10 = B * s, r11 = (a * i - c * g) * s, r12 = (c * d - a * f) * s;
  const r20 = C * s, r21 = (b * g - a * h) * s, r22 = (a * e - b * d) * s;
  const tx = m[12], ty = m[13], tz = m[14];
  return new Float64Array([
    r00, r01, r02, 0,
    r10, r11, r12, 0,
    r20, r21, r22, 0,
    -(r00 * tx + r10 * ty + r20 * tz), -(r01 * tx + r11 * ty + r21 * tz), -(r02 * tx + r12 * ty + r22 * tz), 1
  ]);
}

// A pose value is either a legacy rotation quaternion or a partial
// {rotation, translation, scale} override, exactly as the viewer accepts.
function poseValue(value, at) {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    return {rotation: normalizeQuaternion(finite(value, 4, "Pose rotation for joint " + at))};
  }
  if (typeof value !== "object") fail("Pose for joint " + at + " is invalid.");
  const out = {};
  if (value.rotation !== undefined) out.rotation = normalizeQuaternion(finite(value.rotation, 4, "Pose rotation for joint " + at));
  if (value.translation !== undefined) out.translation = finite(value.translation, 3, "Pose translation for joint " + at);
  if (value.scale !== undefined) out.scale = finite(value.scale, 3, "Pose scale for joint " + at);
  return out;
}

// Quaternion -> COLLADA rotate values: a unit axis followed by degrees.
function axisAngle(rotation) {
  const [x, y, z, w] = rotation;
  const angle = 2 * Math.acos(Math.min(1, Math.max(-1, w)));
  const sin = Math.sin(angle / 2);
  const axis = sin > 1e-8 ? [x / sin, y / sin, z / sin] : [0, 0, 1];
  return [axis[0], axis[1], axis[2], angle * 180 / Math.PI];
}

function floatData(values, label, length = null) {
  if (!values || typeof values.length !== "number") fail(label + " are missing.");
  if (length !== null && values.length !== length) fail(label + " do not match the vertex count.");
  const out = values instanceof Float32Array ? values : Float32Array.from(values);
  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) fail(label + " contain a non-finite value.");
  return out;
}

// glTF requires unit normals. A degenerate source normal has no defined
// direction, so use a stable fallback for that vertex.
function normalData(values, label, length) {
  const input = floatData(values, label, length), out = new Float32Array(length);
  for (let i = 0; i < length; i += 3) {
    const norm = Math.hypot(input[i], input[i + 1], input[i + 2]);
    if (norm) {
      out[i] = input[i] / norm; out[i + 1] = input[i + 1] / norm; out[i + 2] = input[i + 2] / norm;
    } else out[i + 2] = 1;
  }
  return out;
}

function indexData(values, at, vertexCount) {
  if (!values || typeof values.length !== "number") fail("Submesh " + at + " has no indices.");
  if (!values.length || values.length % 3) fail("Submesh " + at + " indices must form complete triangles.");
  const out = new Uint32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const x = values[i];
    if (!Number.isInteger(x) || x < 0 || x >= vertexCount) fail("Submesh " + at + " has an index outside its vertex buffer.");
    out[i] = x;
  }
  return out;
}

function skinAttributes(submesh, at, vertexCount, jointCount, palettes) {
  const entries = Array.isArray(palettes) ? palettes[submesh.paletteIndex ?? 0] : null;
  if (!Array.isArray(entries) || !entries.length) fail("Submesh " + at + " has skin data but the model has no palette entries.");
  const weightsIn = submesh.skin.weights, jointsIn = submesh.skin.joints;
  if (!weightsIn || weightsIn.length !== vertexCount * 4) fail("Submesh " + at + " skin weights do not match the vertex count.");
  if (!jointsIn || jointsIn.length !== vertexCount * 4) fail("Submesh " + at + " skin joints do not match the vertex count.");
  const jointValues = new Uint16Array(vertexCount * 4), weights = new Float32Array(vertexCount * 4);
  for (let v = 0; v < vertexCount; v++) {
    const influences = [];
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const i = v * 4 + k, weight = weightsIn[i];
      if (!Number.isFinite(weight) || weight < 0) fail("Submesh " + at + " has an invalid skin weight.");
      if (weight === 0) continue;
      const raw = jointsIn[i];
      if (!Number.isInteger(raw) || raw < 0 || raw % 3) fail("Submesh " + at + " has an invalid blend index.");
      const entry = entries[raw / 3];
      if (!entry || !Number.isInteger(entry.joint) || entry.joint < 0 || entry.joint >= jointCount || entry.joint > 65535) {
        fail("Submesh " + at + " references a joint outside the skeleton.");
      }
      // A joint may appear more than once in the source. Merge its weights
      // so the exported vertex has only one nonzero influence per joint.
      const existing = influences.find(influence => influence.joint === entry.joint);
      if (existing) existing.weight += weight;
      else influences.push({joint: entry.joint, weight});
      sum += weight;
    }
    if (!Number.isFinite(sum)) fail("Submesh " + at + " has an invalid skin weight sum.");
    if (!sum) { weights[v * 4] = 1; continue; }
    influences.forEach((influence, k) => {
      jointValues[v * 4 + k] = influence.joint;
      weights[v * 4 + k] = influence.weight / sum;
    });
  }
  return {joints: jointValues, weights};
}

function builder() {
  const lines = [];
  return {
    line(depth, text) { lines.push("  ".repeat(Math.min(depth, 16)) + text); },
    finish() { return lines.join("\n") + "\n"; }
  };
}

export function exportDAE(model, options = {}) {
  if (!model || typeof model !== "object") fail("Expected a parsed G1M model.");
  if (!options || typeof options !== "object") fail("options must be an object.");
  const submeshes = Array.isArray(model.submeshes) ? model.submeshes : [];
  if (!submeshes.length) fail("No geometry to export.");
  const textureList = options.textures ?? [];
  if (!Array.isArray(textureList)) fail("textures must be an array of {material, texture} entries.");
  const pose = options.pose ?? null;
  if (pose !== null && !(pose instanceof Map)) fail("pose must be a Map of joint overrides or null.");

  const materialCount = Number.isInteger(model.materialCount) && model.materialCount >= 0 ? model.materialCount : null;
  const stages = materialStageMap(model.textureStages);
  const materialIndices = [], materialSet = new Set();
  submeshes.forEach((submesh, at) => {
    // Procedural demo meshes carry no material; they share material 0.
    const material = submesh?.material ?? 0;
    if (!Number.isInteger(material) || material < 0) fail("Submesh " + at + " has an invalid material index.");
    if (materialCount !== null && material >= materialCount) {
      fail("Submesh " + at + " references material " + material + " beyond the model's " + materialCount + " materials.");
    }
    if (!materialSet.has(material)) { materialSet.add(material); materialIndices.push(material); }
  });
  materialIndices.sort((a, b) => a - b);

  const texturesByMaterial = new Map();
  let totalPixels = 0;
  textureList.forEach((entry, at) => {
    if (!entry || typeof entry !== "object") fail("Texture entry " + at + " is invalid.");
    const material = entry.material, texture = entry.texture;
    if (!Number.isInteger(material) || material < 0) fail("Texture entry " + at + " has an invalid material index.");
    if (!texture || !Number.isSafeInteger(texture.width) || !Number.isSafeInteger(texture.height) ||
        texture.width <= 0 || texture.height <= 0) fail("Texture entry " + at + " has invalid dimensions.");
    const rgba = texture.rgba;
    if (!ArrayBuffer.isView(rgba) || rgba.BYTES_PER_ELEMENT !== 1 || rgba.length !== texture.width * texture.height * 4) {
      fail("Texture entry " + at + " must carry width \u00d7 height RGBA bytes.");
    }
    if (materialSet.has(material) && !texturesByMaterial.has(material)) {
      totalPixels += texture.width * texture.height;
      if (!Number.isSafeInteger(totalPixels) || totalPixels > 32 * 1024 * 1024) fail("Textures exceed the export pixel limit.");
      texturesByMaterial.set(material, texture);
    }
  });

  const skeleton = model.skeleton ?? null;
  const joints = Array.isArray(skeleton?.joints) ? skeleton.joints : null;
  if (skeleton && (!joints || !joints.length)) fail("The model skeleton has no joints.");
  if (pose && !joints) fail("A pose requires a model skeleton.");
  const parents = [], bindLocals = [], locals = [], worlds = [], jointNames = [];
  if (joints) {
    joints.forEach((joint, at) => {
      if (!joint || typeof joint !== "object") fail("Joint " + at + " is invalid.");
      const parent = joint.parent;
      if (Number.isInteger(parent) && parent >= 0 && parent < joints.length) {
        if (parent === at) fail("Joint " + at + " is its own parent.");
        parents.push(parent);
      } else parents.push(-1);
      if (joint.name !== undefined && typeof joint.name !== "string") fail("Joint " + at + " name must be a string.");
      jointNames.push(xmlName(typeof joint.name === "string" && joint.name ? joint.name : "Joint " + at, "Joint_" + at));
      bindLocals.push({
        translation: finite(joint.translation, 3, "Joint " + at + " translation"),
        rotation: localRotation(finite(joint.rotation, 4, "Joint " + at + " rotation")),
        scale: finite(joint.scale, 3, "Joint " + at + " scale")
      });
    });
    for (const key of pose?.keys() ?? []) {
      if (!Number.isInteger(key) || key < 0 || key >= joints.length) fail("Pose references joint " + key + " outside the skeleton.");
    }
    bindLocals.forEach((local, at) => {
      const override = poseValue(pose?.get(at), at);
      locals.push({
        translation: override?.translation ?? local.translation,
        rotation: override?.rotation ?? local.rotation,
        scale: override?.scale ?? local.scale
      });
    });
    const bindMatrices = bindLocals.map(local => localMatrix(local.translation, local.rotation, local.scale));
    const state = new Uint8Array(joints.length);
    for (let at = 0; at < joints.length; at++) {
      if (worlds[at]) continue;
      const chain = [];
      let index = at;
      while (index >= 0 && !worlds[index] && state[index] === 0) {
        state[index] = 1;
        chain.push(index);
        index = parents[index];
      }
      if (index >= 0 && state[index] === 1) fail("The skeleton joint hierarchy contains a cycle.");
      let parent = index >= 0 ? worlds[index] : null;
      while (chain.length) {
        const joint = chain.pop();
        parent = worlds[joint] = parent ? multiply(parent, bindMatrices[joint]) : bindMatrices[joint];
        state[joint] = 2;
      }
    }
  }
  const inverseBind = new Float64Array(joints ? joints.length * 16 : 0);
  worlds.forEach((world, at) => inverseBind.set(invertAffine(world), at * 16));
  const roots = parents.map((parent, at) => parent < 0 ? at : -1).filter(at => at >= 0);

  const meshes = submeshes.map((submesh, at) => {
    if (!submesh || typeof submesh !== "object") fail("Submesh " + at + " is invalid.");
    const positions = floatData(submesh.positions, "Submesh " + at + " positions");
    if (!positions.length || positions.length % 3) fail("Submesh " + at + " positions must form complete vertices.");
    const vertexCount = positions.length / 3;
    for (let i = 0; i < positions.length; i++) if (!Number.isFinite(positions[i])) fail("Submesh " + at + " has a non-finite position.");
    const indices = indexData(submesh.indices, at, vertexCount);
    const normals = submesh.normals ? normalData(submesh.normals, "Submesh " + at + " normals", vertexCount * 3) : null;
    const uvs = submesh.hasUV !== false && submesh.uvs ? floatData(submesh.uvs, "Submesh " + at + " UVs", vertexCount * 2) : null;
    if (texturesByMaterial.has(submesh.material ?? 0) && !uvs) fail("Submesh " + at + " has an assigned texture but no UVs.");
    let skin = null;
    if (submesh.skin) {
      if (!joints) fail("Submesh " + at + " has skin data but the model has no skeleton.");
      skin = skinAttributes(submesh, at, vertexCount, joints.length, model.palettes);
    }
    return {material: submesh.material ?? 0, positions, normals, uvs, indices, skin};
  });

  const b = builder();
  b.line(0, '<?xml version="1.0" encoding="utf-8"?>');
  b.line(0, '<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">');
  b.line(1, "<asset>");
  b.line(2, "<contributor>");
  b.line(3, "<authoring_tool>EIGETSU Asset Viewer</authoring_tool>");
  b.line(2, "</contributor>");
  const timestamp = new Date().toISOString();
  b.line(2, "<created>" + timestamp + "</created>");
  b.line(2, "<modified>" + timestamp + "</modified>");
  b.line(2, '<unit meter="1" name="meter"/>');
  b.line(2, "<up_axis>Y_UP</up_axis>");
  b.line(1, "</asset>");

  if (texturesByMaterial.size) {
    b.line(1, "<library_images>");
    for (const [material, texture] of texturesByMaterial) {
      const png = encodePNG(texture.rgba, texture.width, texture.height);
      b.line(2, '<image id="image-' + material + '" name="Material_' + material + '">');
      b.line(3, "<init_from>data:image/png;base64," + base64(png) + "</init_from>");
      b.line(2, "</image>");
    }
    b.line(1, "</library_images>");
  }

  b.line(1, "<library_effects>");
  for (const material of materialIndices) {
    const hasTexture = texturesByMaterial.has(material);
    b.line(2, '<effect id="effect-' + material + '" name="Material_' + material + '">');
    b.line(3, "<profile_COMMON>");
    if (hasTexture) {
      b.line(4, '<newparam sid="diffuse-surface-' + material + '">');
      b.line(5, '<surface type="2D">');
      b.line(6, "<init_from>image-" + material + "</init_from>");
      b.line(5, "</surface>");
      b.line(4, "</newparam>");
      b.line(4, '<newparam sid="diffuse-sampler-' + material + '">');
      b.line(5, "<sampler2D>");
      b.line(6, "<source>diffuse-surface-" + material + "</source>");
      b.line(5, "</sampler2D>");
      b.line(4, "</newparam>");
    }
    b.line(4, '<technique sid="common">');
    b.line(5, "<lambert>");
    b.line(6, "<diffuse>");
    if (hasTexture) b.line(7, '<texture texture="diffuse-sampler-' + material + '" texcoord="UVSET0"/>');
    else b.line(7, "<color>1.000000 1.000000 1.000000 1.000000</color>");
    b.line(6, "</diffuse>");
    b.line(5, "</lambert>");
    b.line(4, "</technique>");
    b.line(3, "</profile_COMMON>");
    b.line(2, "</effect>");
  }
  b.line(1, "</library_effects>");

  b.line(1, "<library_materials>");
  for (const material of materialIndices) {
    const info = stageTypeInfo(stages.get(material)?.type);
    const name = "Material " + material + " - " + info.label + " (" + info.confidence + ")";
    b.line(2, '<material id="material-' + material + '" name="' + xmlName(name) + '">');
    b.line(3, '<instance_effect url="#effect-' + material + '"/>');
    b.line(2, "</material>");
  }
  b.line(1, "</library_materials>");

  b.line(1, "<library_geometries>");
  meshes.forEach((mesh, at) => {
    b.line(2, '<geometry id="geometry-' + at + '" name="G1M_submesh_' + at + '">');
    b.line(3, "<mesh>");
    const sources = [["positions", "X Y Z", mesh.positions, 3]];
    if (mesh.normals) sources.push(["normals", "X Y Z", mesh.normals, 3]);
    if (mesh.uvs) sources.push(["uvs", "S T", mesh.uvs, 2]);
    for (const [name, params, values, stride] of sources) {
      b.line(4, '<source id="geometry-' + at + "-" + name + '">');
      b.line(5, '<float_array id="geometry-' + at + "-" + name + '-array" count="' + values.length + '">' + formatAll(values) + "</float_array>");
      b.line(5, "<technique_common>");
      b.line(6, '<accessor source="#geometry-' + at + "-" + name + '-array" count="' + (values.length / stride) + '" stride="' + stride + '">');
      for (const param of params.split(" ")) b.line(7, '<param name="' + param + '" type="float"/>');
      b.line(6, "</accessor>");
      b.line(5, "</technique_common>");
      b.line(4, "</source>");
    }
    b.line(4, '<vertices id="geometry-' + at + '-vertices">');
    b.line(5, '<input semantic="POSITION" source="#geometry-' + at + '-positions"/>');
    b.line(4, "</vertices>");
    b.line(4, '<triangles material="material-symbol-' + mesh.material + '" count="' + (mesh.indices.length / 3) + '">');
    b.line(5, '<input semantic="VERTEX" source="#geometry-' + at + '-vertices" offset="0"/>');
    let inputs = 1;
    if (mesh.normals) { b.line(5, '<input semantic="NORMAL" source="#geometry-' + at + '-normals" offset="' + inputs + '"/>'); inputs++; }
    if (mesh.uvs) { b.line(5, '<input semantic="TEXCOORD" source="#geometry-' + at + '-uvs" offset="' + inputs + '" set="0"/>'); inputs++; }
    const p = [];
    for (let i = 0; i < mesh.indices.length; i++) for (let k = 0; k < inputs; k++) p.push(mesh.indices[i]);
    b.line(5, "<p>" + p.join(" ") + "</p>");
    b.line(4, "</triangles>");
    b.line(3, "</mesh>");
    b.line(2, "</geometry>");
  });
  b.line(1, "</library_geometries>");

  const skinned = meshes.map((mesh, at) => mesh.skin ? at : -1).filter(at => at >= 0);
  if (skinned.length) {
    b.line(1, "<library_controllers>");
    for (const at of skinned) {
      const skin = meshes[at].skin, vertexCount = skin.weights.length / 4;
      b.line(2, '<controller id="controller-' + at + '" name="G1M_submesh_' + at + '_skin">');
      b.line(3, '<skin source="#geometry-' + at + '">');
      b.line(4, "<bind_shape_matrix>" + formatAll(IDENTITY) + "</bind_shape_matrix>");
      b.line(4, '<source id="controller-' + at + '-joints">');
      b.line(5, '<Name_array id="controller-' + at + '-joints-array" count="' + joints.length + '">' + joints.map((_, index) => "joint-" + index).join(" ") + "</Name_array>");
      b.line(5, "<technique_common>");
      b.line(6, '<accessor source="#controller-' + at + '-joints-array" count="' + joints.length + '" stride="1">');
      b.line(7, '<param name="JOINT" type="name"/>');
      b.line(6, "</accessor>");
      b.line(5, "</technique_common>");
      b.line(4, "</source>");
      b.line(4, '<source id="controller-' + at + '-bindposes">');
      b.line(5, '<float_array id="controller-' + at + '-bindposes-array" count="' + inverseBind.length + '">' + formatMatrices(inverseBind) + "</float_array>");
      b.line(5, "<technique_common>");
      b.line(6, '<accessor source="#controller-' + at + '-bindposes-array" count="' + joints.length + '" stride="16">');
      b.line(7, '<param name="TRANSFORM" type="float4x4"/>');
      b.line(6, "</accessor>");
      b.line(5, "</technique_common>");
      b.line(4, "</source>");
      b.line(4, '<source id="controller-' + at + '-weights">');
      b.line(5, '<float_array id="controller-' + at + '-weights-array" count="' + skin.weights.length + '">' + formatAll(skin.weights) + "</float_array>");
      b.line(5, "<technique_common>");
      b.line(6, '<accessor source="#controller-' + at + '-weights-array" count="' + skin.weights.length + '" stride="1">');
      b.line(7, '<param name="WEIGHT" type="float"/>');
      b.line(6, "</accessor>");
      b.line(5, "</technique_common>");
      b.line(4, "</source>");
      b.line(4, "<joints>");
      b.line(5, '<input semantic="JOINT" source="#controller-' + at + '-joints"/>');
      b.line(5, '<input semantic="INV_BIND_MATRIX" source="#controller-' + at + '-bindposes"/>');
      b.line(4, "</joints>");
      b.line(4, '<vertex_weights count="' + vertexCount + '">');
      b.line(5, '<input semantic="JOINT" source="#controller-' + at + '-joints" offset="0"/>');
      b.line(5, '<input semantic="WEIGHT" source="#controller-' + at + '-weights" offset="1"/>');
      b.line(5, "<vcount>" + new Array(vertexCount).fill(4).join(" ") + "</vcount>");
      const v = [];
      for (let i = 0; i < vertexCount * 4; i++) v.push(skin.joints[i], i);
      b.line(5, "<v>" + v.join(" ") + "</v>");
      b.line(4, "</vertex_weights>");
      b.line(3, "</skin>");
      b.line(2, "</controller>");
    }
    b.line(1, "</library_controllers>");
  }

  b.line(1, "<library_visual_scenes>");
  b.line(2, '<visual_scene id="scene" name="G1M_scene">');
  if (joints) {
    const children = joints.map(() => []);
    parents.forEach((parent, at) => { if (parent >= 0) children[parent].push(at); });
    // Use an explicit stack to handle deep hierarchies without overflowing.
    const stack = roots.slice().reverse().map(at => ({at, depth: 3, close: false}));
    while (stack.length) {
      const {at, depth, close} = stack.pop();
      if (close) { b.line(depth, "</node>"); continue; }
      b.line(depth, '<node id="joint-' + at + '" sid="joint-' + at + '" name="' + jointNames[at] + '" type="JOINT">');
      const local = locals[at];
      b.line(depth + 1, "<translate>" + formatAll(local.translation) + "</translate>");
      b.line(depth + 1, "<rotate>" + formatAll(axisAngle(local.rotation)) + "</rotate>");
      b.line(depth + 1, "<scale>" + formatAll(local.scale) + "</scale>");
      stack.push({at, depth, close: true});
      for (let k = children[at].length - 1; k >= 0; k--) stack.push({at: children[at][k], depth: depth + 1, close: false});
    }
  }
  meshes.forEach((mesh, at) => {
    b.line(3, '<node id="mesh-' + at + '" name="G1M_submesh_' + at + '" type="NODE">');
    if (mesh.skin) {
      b.line(4, '<instance_controller url="#controller-' + at + '">');
      for (const root of roots) b.line(5, "<skeleton>#joint-" + root + "</skeleton>");
      b.line(5, "<bind_material>");
      b.line(6, "<technique_common>");
      if (mesh.uvs && texturesByMaterial.has(mesh.material)) {
        b.line(7, '<instance_material symbol="material-symbol-' + mesh.material + '" target="#material-' + mesh.material + '">');
        b.line(8, '<bind_vertex_input semantic="UVSET0" input_semantic="TEXCOORD" input_set="0"/>');
        b.line(7, "</instance_material>");
      } else {
        b.line(7, '<instance_material symbol="material-symbol-' + mesh.material + '" target="#material-' + mesh.material + '"/>');
      }
      b.line(6, "</technique_common>");
      b.line(5, "</bind_material>");
      b.line(4, "</instance_controller>");
    } else {
      b.line(4, '<instance_geometry url="#geometry-' + at + '">');
      b.line(5, "<bind_material>");
      b.line(6, "<technique_common>");
      if (mesh.uvs && texturesByMaterial.has(mesh.material)) {
        b.line(7, '<instance_material symbol="material-symbol-' + mesh.material + '" target="#material-' + mesh.material + '">');
        b.line(8, '<bind_vertex_input semantic="UVSET0" input_semantic="TEXCOORD" input_set="0"/>');
        b.line(7, "</instance_material>");
      } else {
        b.line(7, '<instance_material symbol="material-symbol-' + mesh.material + '" target="#material-' + mesh.material + '"/>');
      }
      b.line(6, "</technique_common>");
      b.line(5, "</bind_material>");
      b.line(4, "</instance_geometry>");
    }
    b.line(3, "</node>");
  });
  b.line(2, "</visual_scene>");
  b.line(1, "</library_visual_scenes>");
  b.line(1, "<scene>");
  b.line(2, '<instance_visual_scene url="#scene"/>');
  b.line(1, "</scene>");
  b.line(0, "</COLLADA>");
  return b.finish();
}
