// SPDX-License-Identifier: GPL-3.0-only
import {createIoriCharm} from "./iori-charm.js";

const MAX_VERTICES = 16384;
const LABELS = {
  "estimated-local":"Approximate charm swing · estimated hilt pivot",
  "verified-local":"Approximate charm swing · reviewed hilt pivot",
  "synthetic-demo":"Synthetic demonstration · invented attachment"
};

function attachment(scene, spec) {
  // resolve() is the trusted local evidence boundary. A mesh name, a pose ID
  // or a record from another import cannot establish the attachment alone.
  if (!spec || spec.scene !== scene || spec.poseId !== scene.poseId ||
      spec.swordId === spec.charmId) return null;
  const sword = scene.parts.find(p => p.id === spec.swordId);
  const charm = scene.parts.find(p => p.id === spec.charmId);
  if (!sword || !charm || charm.geometry.positions.length > 3*MAX_VERTICES) return null;
  if (scene.kind === "approved-iori-scene/1") {
    const source = scene.attachmentSource;
    const parentOk = spec.parentConfirmed === true && !Object.hasOwn(spec,"swordParentBone") &&
      !Object.hasOwn(spec,"swordParentObject") && typeof spec.parentId === "string" && !!spec.parentId &&
      ((spec.parentKind === "bone" && spec.parentId === source?.swordParentBone) ||
       (spec.parentKind === "object" && spec.parentId === source?.swordObjectId));
    const pivotOk = spec.evidence === "estimated-local" ? parentOk && spec.allowEstimatedPivot === true :
      spec.evidence === "verified-local" && parentOk;
    if (!pivotOk ||
        sword.id !== "prop-c" || sword.kind !== "approved-prop" ||
        charm.id !== "prop-unassigned" || charm.kind !== "unassigned-prop") return null;
  } else if (scene.kind !== "synthetic-iori-scene/1" || spec.evidence !== "synthetic-demo" ||
             sword.kind !== "abstract-prop" || charm.kind !== "abstract-prop") return null;
  return charm;
}

function transform(source, out, m, translate) {
  const tx = translate ? m[12] : 0, ty = translate ? m[13] : 0, tz = translate ? m[14] : 0;
  for (let i=0;i<source.length;i+=3) {
    const x = source[i], y = source[i+1], z = source[i+2];
    out[i]   = m[0]*x + m[4]*y + m[8]*z  + tx;
    out[i+1] = m[1]*x + m[5]*y + m[9]*z  + ty;
    out[i+2] = m[2]*x + m[6]*y + m[10]*z + tz;
  }
}

function preservingBinding(gl, fn) {
  const previous = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
  try { return fn(); }
  finally { gl.bindBuffer(gl.ARRAY_BUFFER,previous); }
}

function bind(view, group, scene, spec) {
  const charm = attachment(scene,spec);
  if (!charm || view.inputAttributes) return null;
  const mesh = group.partMeshes.get(charm.id);
  // Only ModelViewport.upload's ordinary, unskinned three-stream layout.
  if (!mesh || mesh.skinned || mesh.bufs.length !== 3 || group.partIdByMesh.get(mesh) !== charm.id)
    return null;
  const gl = view.gl, [positions,normals] = mesh.bufs;
  if (!positions || !normals || positions === normals) return null;
  const solver = createIoriCharm(spec);
  const size = charm.geometry.positions.length;

  // Snapshot the exact staged streams once, including per-part scale and
  // translation. Keep the authored CPU arrays and all other buffers untouched.
  function read(buffer) {
    const data = new Float32Array(size);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    if (gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE) !== data.byteLength)
      throw new Error("Unexpected Studio stream size.");
    data.fill(NaN);
    gl.getBufferSubData(gl.ARRAY_BUFFER,0,data);
    if (!data.every(n => Number.isFinite(n) && Math.abs(n) <= 1e6))
      throw new Error("Invalid Studio stream.");
    return data;
  }
  const [restP,restN] = preservingBinding(gl,() => [read(positions),read(normals)]);
  const p = new Float32Array(size), n = new Float32Array(size);
  const identity = solver.state().matrix;
  let last = identity;
  function display(state) {
    const m = state.matrix;
    if (m.every((v,i) => v === last[i])) return state;
    const rest = m.every((v,i) => v === identity[i]);
    if (!rest) {
      transform(restP,p,m,true);
      transform(restN,n,m,false);
    }
    preservingBinding(gl,() => {
      gl.bindBuffer(gl.ARRAY_BUFFER,positions);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,rest ? restP : p);
      gl.bindBuffer(gl.ARRAY_BUFFER,normals);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,rest ? restN : n);
    });
    last = m.slice();
    view.request();
    return state;
  }

  function active() {
    return !view.disposed && view.studioSceneVisible && view.studioSceneGroup === group &&
      !group.disposed && group.partMeshes.get(charm.id) === mesh && !gl.isContextLost();
  }
  const control = fn => (...args) => active() ? display(fn(...args)) : null;
  return Object.freeze({
    evidence:spec.evidence, label:LABELS[spec.evidence],
    state:() => active() ? solver.state() : null,
    setMode:control(solver.setMode), reset:control(solver.reset),
    step:control(solver.step), kick:control(solver.kick)
  });
}

// Pass the returned host directly to IoriSceneGroupLifecycle. No timer, UI,
// preview or Compare hooks. The caller owns time and supplies hilt samples.
export function createIoriCharmHost(view, resolve=() => null) {
  const bindings = new WeakMap();
  function current() {
    return view.studioSceneVisible && !view.disposed ? bindings.get(view.studioSceneGroup) ?? null : null;
  }
  return {
    current,
    stage(scene) {
      const group = view.stageStudioScene(scene);
      try {
        const binding = bind(view,group,scene,resolve(scene));
        if (binding) bindings.set(group,binding);
      } catch {
        // Optional metadata or an unsupported GPU layout must never prevent
        // the original static group from being presented.
      }
      return group;
    },
    present:(group,ids) => view.presentStudioScene(group,ids),
    dismiss(group) {
      if (view.studioSceneGroup === group) current()?.setMode("off");
      view.dismissStudioScene(group);
    },
    setPartVisible:(group,id,visible) => view.setStudioScenePartVisible(group,id,visible),
    dispose(group) {
      bindings.delete(group);
      view.disposeStudioScene(group);
    }
  };
}
