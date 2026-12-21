// SPDX-License-Identifier: GPL-3.0-only
// glTF 2.0 export for a parsed G1M model. Geometry, skin and inverse bind
// matrices share one embedded binary buffer; textures become embedded PNG data
// URIs. A pose Map is baked into the joint nodes as a static snapshot, never as
// an animation.
import {stageTypeInfo, materialStageMap} from "./materials.js";
import {normalizeQuaternion} from "./motion.js";
import {localRotation} from "./skeleton.js";
import {encodePNG} from "./png.js";

const FLOAT = 5126, UNSIGNED_BYTE = 5121, UNSIGNED_SHORT = 5123, UNSIGNED_INT = 5125;
const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;
const COMPONENTS = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16};
const COMPONENT_BYTES = new Map([[5120, 1], [5121, 1], [5122, 2], [5123, 2], [5125, 4], [5126, 4]]);
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function fail(message) { throw new Error(message); }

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

function bufferBuilder() {
  const chunks = [];
  let length = 0;
  return {
    add(bytes, alignment = 4) {
      const pad = (alignment - (length % alignment)) % alignment;
      if (pad) { chunks.push(new Uint8Array(pad)); length += pad; }
      const offset = length;
      chunks.push(bytes);
      length += bytes.length;
      return offset;
    },
    finish() {
      const out = new Uint8Array(length);
      let at = 0;
      for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
      return out;
    }
  };
}

function addAccessor(state, {data, type, componentType, target = 0, min = null, max = null, normalized = false}) {
  const components = COMPONENTS[type];
  if (!components) fail("Unsupported accessor type " + type + ".");
  const bytesPer = COMPONENT_BYTES.get(componentType);
  if (!bytesPer) fail("Unsupported accessor component type " + componentType + ".");
  if (!ArrayBuffer.isView(data)) fail("Accessor data must be typed arrays.");
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const elementSize = components * bytesPer;
  if (!bytes.length || bytes.length % elementSize) fail("Accessor data is not a whole number of " + type + " elements.");
  const gltf = state.gltf;
  const offset = state.buffer.add(bytes, 4);
  const view = {buffer: 0, byteOffset: offset, byteLength: bytes.length};
  if (target) view.target = target;
  gltf.bufferViews.push(view);
  const accessor = {bufferView: gltf.bufferViews.length - 1, byteOffset: 0, componentType, count: bytes.length / elementSize, type};
  if (normalized) accessor.normalized = true;
  if (min) accessor.min = min;
  if (max) accessor.max = max;
  gltf.accessors.push(accessor);
  return gltf.accessors.length - 1;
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

export function exportGLTF(model, options = {}) {
  if (!model || typeof model !== "object") fail("Expected a parsed G1M model.");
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
  const materialMap = new Map(materialIndices.map((material, index) => [material, index]));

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
  const parents = [], bindLocals = [], locals = [], worlds = [];
  if (joints) {
    joints.forEach((joint, at) => {
      if (!joint || typeof joint !== "object") fail("Joint " + at + " is invalid.");
      const parent = joint.parent;
      if (Number.isInteger(parent) && parent >= 0 && parent < joints.length) {
        if (parent === at) fail("Joint " + at + " is its own parent.");
        parents.push(parent);
      } else parents.push(-1);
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

  const gltf = {
    asset: {version: "2.0", generator: "EIGETSU Asset Viewer"},
    scene: 0, scenes: [], nodes: [], meshes: [], materials: [],
    accessors: [], bufferViews: [], buffers: []
  };
  const state = {gltf, buffer: bufferBuilder()};

  for (const material of materialIndices) {
    const info = stageTypeInfo(stages.get(material)?.type);
    const output = {
      name: "Material " + material + " - " + info.label + " (" + info.confidence + ")",
      doubleSided: false,
      pbrMetallicRoughness: {baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1}
    };
    const texture = texturesByMaterial.get(material);
    if (texture) {
      const png = encodePNG(texture.rgba, texture.width, texture.height);
      if (!gltf.images) gltf.images = [];
      if (!gltf.textures) gltf.textures = [];
      gltf.images.push({name: "Material " + material, uri: "data:image/png;base64," + base64(png)});
      gltf.textures.push({source: gltf.images.length - 1});
      output.pbrMetallicRoughness.baseColorTexture = {index: gltf.textures.length - 1};
    }
    gltf.materials.push(output);
  }

  const staticPrimitives = [], skinnedPrimitives = [];
  submeshes.forEach((submesh, at) => {
    if (!submesh || typeof submesh !== "object") fail("Submesh " + at + " is invalid.");
    const positions = floatData(submesh.positions, "Submesh " + at + " positions");
    if (!positions.length || positions.length % 3) fail("Submesh " + at + " positions must form complete vertices.");
    const vertexCount = positions.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const x = positions[i + k];
        if (!Number.isFinite(x)) fail("Submesh " + at + " has a non-finite position.");
        if (x < min[k]) min[k] = x;
        if (x > max[k]) max[k] = x;
      }
    }
    const indices = indexData(submesh.indices, at, vertexCount);
    let minIndex = Infinity, maxIndex = 0;
    for (let i = 0; i < indices.length; i++) {
      if (indices[i] > maxIndex) maxIndex = indices[i];
      if (indices[i] < minIndex) minIndex = indices[i];
    }
    const normals = submesh.normals ? normalData(submesh.normals, "Submesh " + at + " normals", vertexCount * 3) : null;
    const uvs = submesh.hasUV !== false && submesh.uvs ? floatData(submesh.uvs, "Submesh " + at + " UVs", vertexCount * 2) : null;
    if (texturesByMaterial.has(submesh.material ?? 0) && !uvs) fail("Submesh " + at + " has an assigned texture but no UVs.");
    let skin = null;
    if (submesh.skin) {
      if (!joints) fail("Submesh " + at + " has skin data but the model has no skeleton.");
      skin = skinAttributes(submesh, at, vertexCount, joints.length, model.palettes);
    }
    const attributes = {};
    attributes.POSITION = addAccessor(state, {data: positions, type: "VEC3", componentType: FLOAT, target: ARRAY_BUFFER, min, max});
    if (normals) attributes.NORMAL = addAccessor(state, {data: normals, type: "VEC3", componentType: FLOAT, target: ARRAY_BUFFER});
    if (uvs) attributes.TEXCOORD_0 = addAccessor(state, {data: uvs, type: "VEC2", componentType: FLOAT, target: ARRAY_BUFFER});
    if (skin) {
      const jointCount = joints.length;
      attributes.JOINTS_0 = addAccessor(state, {
        data: jointCount <= 256 ? Uint8Array.from(skin.joints) : skin.joints,
        type: "VEC4", componentType: jointCount <= 256 ? UNSIGNED_BYTE : UNSIGNED_SHORT, target: ARRAY_BUFFER
      });
      attributes.WEIGHTS_0 = addAccessor(state, {data: skin.weights, type: "VEC4", componentType: FLOAT, target: ARRAY_BUFFER});
    }
    // The maximum value of an index component type is reserved by glTF.
    const indexType = maxIndex < 65535 ? UNSIGNED_SHORT : UNSIGNED_INT;
    const indexValues = indexType === UNSIGNED_SHORT ? Uint16Array.from(indices) : indices;
    const indicesAccessor = addAccessor(state, {
      data: indexValues, type: "SCALAR", componentType: indexType,
      target: ELEMENT_ARRAY_BUFFER, min: [minIndex], max: [maxIndex]
    });
    const primitive = {attributes, indices: indicesAccessor, material: materialMap.get(submesh.material ?? 0), mode: 4};
    (skin ? skinnedPrimitives : staticPrimitives).push(primitive);
  });
  if (joints) {
    if (skinnedPrimitives.length) {
      const inverseBind = new Float32Array(joints.length * 16);
      worlds.forEach((world, at) => inverseBind.set(invertAffine(world), at * 16));
      const inverseBindAccessor = addAccessor(state, {data: inverseBind, type: "MAT4", componentType: FLOAT});
      gltf.skins = [{name: "G1MS skin", joints: joints.map((_, at) => at), inverseBindMatrices: inverseBindAccessor}];
    }
    const children = joints.map(() => []);
    parents.forEach((parent, at) => { if (parent >= 0) children[parent].push(at); });
    gltf.nodes = locals.map((local, at) => {
      const node = {
        name: "Joint " + at,
        translation: local.translation.slice(),
        rotation: local.rotation.slice(),
        scale: local.scale.slice()
      };
      if (children[at].length) node.children = children[at];
      return node;
    });
  }
  let roots = parents.map((parent, at) => parent < 0 ? at : -1).filter(at => at >= 0);
  if (skinnedPrimitives.length) {
    if (roots.length > 1) {
      const root = gltf.nodes.length;
      gltf.nodes.push({name: "G1MS root", children: roots});
      roots = [root];
    }
    gltf.skins[0].skeleton = roots[0];
  }
  const meshNodes = [];
  // A skinned node requires skin attributes on every primitive. Keep static
  // geometry in its own mesh so a pose cannot deform it.
  for (const [name, primitives, skinned] of [
    ["G1M mesh", staticPrimitives, false], ["G1M skinned mesh", skinnedPrimitives, true]
  ]) {
    if (!primitives.length) continue;
    const mesh = gltf.meshes.length;
    gltf.meshes.push({name, primitives});
    const node = {name, mesh};
    if (skinned) node.skin = 0;
    meshNodes.push(gltf.nodes.length);
    gltf.nodes.push(node);
  }
  gltf.scenes.push({nodes: [...roots, ...meshNodes]});

  const binary = state.buffer.finish();
  gltf.buffers.push({byteLength: binary.length, uri: "data:application/octet-stream;base64," + base64(binary)});
  return gltf;
}
