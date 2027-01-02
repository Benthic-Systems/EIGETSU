// SPDX-License-Identifier: GPL-3.0-only
// Studio borrows the active group's position, normal and element buffers.
// Only new VAOs, UV buffers and private textures belong to this handle.
const GPU_LIMIT = 56 * 1024 * 1024;
const PRIVATE_REVIEW_GPU_LIMIT = 72 * 1024 * 1024;
const COMBINED_GPU_LIMIT = 96 * 1024 * 1024;

// Admission uses the exact per-part UV allocation and one RGBA upload per
// distinct image object. No GPU objects are created until the plan fits.
export function studioGPUAdmission(group, plan, previousGPU = 0, reviewedLargePlan = false) {
  const parts = new Set(), images = new Set();
  let bytes = 0;
  const add = n => {
    requireStage(Number.isSafeInteger(n) && n > 0 && Number.isSafeInteger(bytes + n));
    bytes += n;
  };
  requireStage(Number.isSafeInteger(previousGPU) && previousGPU >= 0);
  for (const r of plan.ranges) {
    if (!parts.has(r.part)) {
      const mesh = group.partMeshes.get(r.part);
      requireStage(r.part !== "prop-unassigned" && Number.isSafeInteger(mesh?.studioVertices) && mesh.studioVertices > 0);
      add(mesh.studioVertices * 8); parts.add(r.part);
    }
    const image = r.visible && r.indices > 0 ? r.binding?.image : null;
    if (image && !images.has(image)) {
      requireStage(Number.isSafeInteger(image.width) && image.width > 0 && Number.isSafeInteger(image.height) && image.height > 0);
      add(4 * image.width * image.height); images.add(image);
    }
  }
  const limit = reviewedLargePlan === true ? PRIVATE_REVIEW_GPU_LIMIT : GPU_LIMIT;
  requireStage(bytes <= limit && bytes <= COMBINED_GPU_LIMIT - previousGPU);
  return bytes;
}
function requireStage(ok) {
  if (!ok) throw new Error("Studio appearance staging failed.");
}

export function stageAppearance(view, group, plan, signal, {decodeBC7, alphaClass, reviewedLargePlan = false}) {
  const gl = view.gl;
  const state = () => !signal.aborted && !group.disposed && !view.disposed &&
    view.studioSceneGroup === group && !gl.isContextLost();
  const check = () => requireStage(state() && gl.getError() === gl.NO_ERROR);
  requireStage(state());
  // Drain GL errors left by the primary preview so only errors caused by this
  // stage can fail it.
  while (gl.getError() !== gl.NO_ERROR) {}
  const previousGPU = group.appearance?.active?.gpuBytes ?? 0;
  requireStage(group.poseId === plan.poseId && !view.inputAttributes &&
    view.attrs.length === 3 && view.attrs.every(a => a >= 0));
  const admitted = studioGPUAdmission(group, plan, previousGPU, reviewedLargePlan);
  const savedVAO = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
  const savedArray = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
  const savedTexture = gl.getParameter(gl.TEXTURE_BINDING_2D);
  const alignment = gl.getParameter(gl.UNPACK_ALIGNMENT);
  const vaos = [], buffers = [], textures = [], images = new Map(), draws = new Map();
  let disposed = false, used = 0;
  function reserve(bytes) {
    requireStage(Number.isSafeInteger(bytes) && bytes > 0 &&
      (used += bytes) <= admitted && used + previousGPU <= COMBINED_GPU_LIMIT);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const vao of vaos) gl.deleteVertexArray(vao);
    for (const buffer of buffers) gl.deleteBuffer(buffer);
    for (const texture of textures) gl.deleteTexture(texture);
    draws.clear();
    images.clear();
  }
  function upload(image) {
    if (images.has(image)) return images.get(image);
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    requireStage(image.width <= max && image.height <= max);
    reserve(4 * image.width * image.height);
    const decoded = image.compressed ? decodeBC7(image) : image;
    requireStage(decoded.rgba?.byteLength === image.width*image.height*4);
    const texture = gl.createTexture();
    requireStage(texture);
    textures.push(texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,decoded.rgba);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    check();
    const result = {studioTexture:texture, studioAlpha:alphaClass(decoded)};
    images.set(image, result);
    return result;
  }
  try {
    const parts = new Set(plan.ranges.map(r => r.part));
    for (const id of parts) {
      const base = group.partMeshes.get(id);
      requireStage(base && id !== "prop-unassigned");
      const ranges = plan.ranges.filter(r => r.part === id).sort((a,b) => a.firstIndex-b.firstIndex);
      reserve(base.studioVertices*8);
      const uv = new Float32Array(base.studioVertices*2);
      const list = [];
      draws.set(base, list);
      const vao = gl.createVertexArray();
      requireStage(vao);
      vaos.push(vao);
      function draw(start, count, binding) {
        if (!count) return;
        const texture = binding ? upload(binding.image) : null;
        list.push({...base, vao, studioBase:base, firstIndex:start, count, hasUV:!!texture,
          studioRole:binding?.role.role, ...texture});
      }
      let end = 0;
      for (const r of ranges) {
        requireStage(r.firstIndex >= end && r.firstIndex+r.indices <= base.count);
        draw(end, r.firstIndex-end, null);
        if (r.visible) {
          if (r.binding) uv.set(r.uvs, 2*r.firstVertex);
          draw(r.firstIndex, r.indices, r.binding);
        }
        end = r.firstIndex+r.indices;
      }
      draw(end, base.count-end, null);
      gl.bindVertexArray(vao);
      const buffer = gl.createBuffer();
      requireStage(buffer);
      buffers.push(buffer);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
      for (const [i, attr] of view.attrs.entries()) {
        gl.bindBuffer(gl.ARRAY_BUFFER, i === 2 ? buffer : base.bufs[i]);
        gl.enableVertexAttribArray(attr);
        gl.vertexAttribPointer(attr, i === 2 ? 2 : 3, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, base.ib);
      check();
    }
    requireStage(used === admitted);
    return {value:{draws, plan, bytes:used, gpuBytes:used}, dispose};
  } catch (error) {
    dispose();
    throw error;
  } finally {
    gl.bindVertexArray(savedVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, savedArray);
    gl.bindTexture(gl.TEXTURE_2D, savedTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, alignment);
  }
}

export function visibleStudioMeshes(group, visibleIds) {
  const appearance = group.appearance?.active;
  return group.meshes.filter(m => visibleIds.has(group.partIdByMesh.get(m)))
    .flatMap(m => appearance?.draws.get(m) ?? [m]);
}
