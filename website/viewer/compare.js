// SPDX-License-Identifier: GPL-3.0-only
// Optional static two-model comparison. The controller is DOM-free so model
// selection races, normalized camera synchronization and renderer disposal can
// be unit-tested without a browser; app.js owns the compare panel markup.

export const COMPARE_SLOTS = ["A", "B"];

// Conservative additive estimate of the GL buffer bytes a comparison pane
// uploads for static geometry (one GPU copy of the decoded typed arrays that
// ModelViewport.upload / wireBuffer pass to gl.bufferData), including the
// fallback UV buffer and optional wireframe line indices when wire is enabled.
// This is an estimate of extra static GPU allocations, NOT actual VRAM usage:
// driver alignment, allocator overhead and shared program or grid resources
// are excluded. The existing MAX_SESSION budget bounds the decoded CPU arrays;
// this cap bounds the two extra static comparison copies, including wireframe.
export const COMPARE_GEOMETRY_BUDGET = 128 * 1024 * 1024;
export function compareGeometryBytes(meshes, {wire = false} = {}) {
  let bytes = 0;
  for (const m of meshes ?? []) {
    if (!m) continue;
    bytes += m.positions?.byteLength ?? 0;
    bytes += m.normals?.byteLength ?? 0;
    // ModelViewport.upload falls back to Float32Array(positions.length / 3 * 2)
    // UVs; compute its byte length without allocating that temporary array.
    bytes += m.uvs?.byteLength ?? Math.floor((m.positions?.length ?? 0) / 3 * 2) * 4;
    bytes += m.indices?.byteLength ?? 0;
    bytes += m.skin?.joints?.byteLength ?? 0;
    bytes += m.skin?.weights?.byteLength ?? 0;
    // ModelViewport.wireBuffer uploads Uint32Array(indices.length * 2).
    if (wire) bytes += (m.indices?.length ?? 0) * 8;
  }
  return bytes;
}
const mib = bytes => (bytes / (1024 * 1024)).toFixed(1) + " MiB";

const clampPitch = value => Math.max(-1.5, Math.min(1.5, value));

// Camera snapshot normalized for differing model bounds: orbit angles and pan
// stay in normalized model space, while zoom is distance / fit distance.
export function cameraState(viewport) {
  const distance = Number(viewport?.distance);
  // Distance still belongs to its recorded fit until a pending resize settles.
  const recorded = viewport?.preserveFitOnResize ? viewport.fitDenominator : 0;
  const fit = Number.isFinite(recorded) && recorded > 0 ? recorded : Number(viewport?.fitDistance?.());
  const base = Number.isFinite(fit) && fit > 0 ? fit : (Number.isFinite(distance) && distance > 0 ? distance : 1);
  return {
    yaw: Number.isFinite(viewport?.yaw) ? viewport.yaw : 0,
    pitch: Number.isFinite(viewport?.pitch) ? viewport.pitch : 0,
    zoom: Number.isFinite(distance) && distance > 0 ? distance / base : 1,
    pan: Array.isArray(viewport?.pan) && viewport.pan.length === 3 && viewport.pan.every(Number.isFinite)
      ? viewport.pan.map(Number) : [0, 0, 0]
  };
}

// Apply a normalized snapshot to another viewport, converting zoom back into
// that viewport's own fit distance so differently sized models frame equally.
export function applyCameraState(viewport, state) {
  if (!viewport || !state) return false;
  const yaw = Number(state.yaw), pitch = Number(state.pitch), zoom = Number(state.zoom);
  const fit = Number(viewport.fitDistance?.());
  const base = Number.isFinite(fit) && fit > 0 ? fit : 1;
  if (Number.isFinite(yaw)) viewport.yaw = yaw;
  if (Number.isFinite(pitch)) viewport.pitch = clampPitch(pitch);
  if (Number.isFinite(zoom) && zoom > 0) {
    viewport.distance = Math.max(.35, Math.min(35, base * zoom));
    // Record the denominator only if this snapshot actually writes distance.
    if (Number.isFinite(fit) && fit > 0) viewport.fitDenominator = fit;
  }
  if (Array.isArray(state.pan) && state.pan.length === 3 && state.pan.every(Number.isFinite)) viewport.pan = state.pan.slice();
  viewport.request?.();
  return true;
}

// Human-readable identity for a comparison pane. Catalog identities keep the
// same personal / unverified wording as the single preview and never promote
// a file-ID hint or an unknown file to a verified reference.
export function compareIdentity(item, { matches = [], reference = null } = {}) {
  const list = Array.isArray(matches) ? matches : [];
  const match = list.find(entry => entry?.status === "personal") ?? list[0] ?? reference ?? null;
  if (!match) {
    return {
      text: "Unknown identity",
      status: "unknown",
      detail: "No catalog match or reference entry matches this local file."
    };
  }
  const name = match.name || "Unnamed reference";
  if (!list.length) {
    return {
      text: name + " · File ID hint (unverified)",
      status: "hint",
      detail: "Only a file ID hint matches; the file SHA-256 was not confirmed against a reference entry."
    };
  }
  const status = match.status ?? "candidate";
  const label = status === "personal" ? "Personal label"
    : status === "reference" ? "Reference · unverified"
    : status === "candidate" ? "DLC candidate · unverified"
    : "Reference · unverified";
  return {
    text: name + " · " + label,
    status,
    detail: "Catalog entry matched by SHA-256 (" + label + ")."
  };
}

export class ComparisonController {
  constructor({
    createViewport,
    disposeViewport = null,
    getModel,
    listModels = () => [],
    applyAppearance = () => {},
    describeIdentity = item => compareIdentity(item),
    onChange = () => {},
    onAdmissionRejected = () => {},
    estimateGeometry = compareGeometryBytes,
    geometryBudget = COMPARE_GEOMETRY_BUDGET,
    yieldTurn = () => Promise.resolve()
  } = {}) {
    if (typeof createViewport !== "function") throw new Error("createViewport is required");
    if (typeof getModel !== "function") throw new Error("getModel is required");
    this.createViewport = createViewport;
    this.disposeViewport = disposeViewport;
    this.getModel = getModel;
    this.listModelEntries = listModels;
    this.applyAppearance = applyAppearance;
    this.describeIdentity = describeIdentity;
    this.onChange = onChange;
    this.onAdmissionRejected = onAdmissionRejected;
    this.estimateGeometry = estimateGeometry;
    this.geometryBudget = Number.isFinite(geometryBudget) && geometryBudget >= 0 ? geometryBudget : 0;
    this.yieldTurn = yieldTurn;
    this.active = false;
    this.sync = true;
    this.generation = 0;
    this.snapshot = null;
    this.applying = false;
    this.slots = Object.fromEntries(COMPARE_SLOTS.map(slot => [slot, this.emptySlot()]));
  }
  emptySlot() {
    return {
      modelId: "", status: "missing", message: "No local model selected.", notice: "",
      name: "", identity: null, meshes: [], visibleMesh: "",
      viewport: null, viewportError: "", geometryBytes: 0, pendingBytes: 0,
      wireReserved: false, currentMeshes: null, pendingMeshes: null, token: 0
    };
  }
  models() {
    try {
      const entries = this.listModelEntries() ?? [];
      return entries.filter(entry => entry && entry.id != null).map(entry => ({
        id: String(entry.id), name: String(entry.name ?? entry.id)
      }));
    } catch {
      return [];
    }
  }
  modelsKey() {
    return this.models().map(m => encodeURIComponent(m.id) + "|" + encodeURIComponent(m.name)).join(",");
  }
  state() {
    const slots = {};
    for (const slot of COMPARE_SLOTS) {
      const s = this.slots[slot];
      slots[slot] = {
        modelId: s.modelId, status: s.status, message: s.notice || s.message, name: s.name,
        identity: s.identity ? { ...s.identity } : null,
        meshes: s.meshes.map(mesh => ({ ...mesh })),
        visibleMesh: s.visibleMesh, viewportError: s.viewportError
      };
    }
    return { active: this.active, sync: this.sync, models: this.models(), slots };
  }
  debugCameraStates() {
    const out = {};
    for (const slot of COMPARE_SLOTS) {
      const vp = this.slots[slot].viewport;
      if (!vp || vp.disposed) { out[slot] = null; continue; }
      out[slot] = {
        ...cameraState(vp),
        fit: Number(vp.fitDistance?.()),
        hidden: [...(vp.hidden ?? [])],
        disposed: !!vp.disposed,
        geometryBytes: this.slots[slot].geometryBytes ?? 0,
        // Read-only diagnostic for cached ModelViewport.wireBuffer buffers
        // (m.lb), which outlive a wire-off toggle until setModel / dispose.
        wireBuffers: (vp.meshes ?? []).filter(mesh => mesh?.lb).length,
        wireBufferBytes: (vp.meshes ?? []).reduce((sum, mesh) => sum + (mesh?.lb ? (mesh.indices?.length ?? 0) * 8 : 0), 0),
        appearance: {
          light: vp.getPreviewLight?.() ?? null,
          gloss: vp.getPreviewGloss?.() ?? null,
          pointLight: vp.getPreviewPointLight?.() ?? null,
          grid: !!vp.grid, cull: !!vp.cull, wire: !!vp.wire
        }
      };
    }
    return out;
  }
  emit() {
    try { this.onChange(this.state()); } catch {}
  }
  ensureViewport(slot) {
    const s = this.slots[slot];
    if (s.viewport && !s.viewport.disposed) return s.viewport;
    if (s.viewportError) return null;
    try {
      const vp = this.createViewport(slot);
      if (!vp) throw new Error("WebGL 2 is unavailable in this browser.");
      s.viewport = vp;
      vp.setCameraChangeListener?.(() => {
        vp.rescaleForResize?.();
        this.handleCameraChange(slot);
      });
      this.applyAppearance(vp);
      return vp;
    } catch (error) {
      s.viewportError = error?.message || String(error);
      return null;
    }
  }
  disposeSlot(slot) {
    const s = this.slots[slot], vp = s.viewport;
    s.viewport = null;
    s.wireReserved = false;
    if (!vp) return;
    try { vp.setCameraChangeListener?.(null); } catch {}
    try {
      if (this.disposeViewport) this.disposeViewport(slot, vp);
      else vp.dispose?.();
    } catch {}
  }
  clearViewport(slot) {
    const s = this.slots[slot], vp = s.viewport;
    s.geometryBytes = 0; s.pendingBytes = 0;
    s.wireReserved = false;
    s.currentMeshes = null; s.pendingMeshes = null;
    if (!vp || vp.disposed) return;
    try { vp.setModel([], { demo: false }); vp.setHidden?.([]); } catch {}
  }
  // Conservative peak static GL footprint of one pane under a prospective
  // viewport wire state. ModelViewport.setModel calls clearMeshes() before
  // upload(), so the old and replacement geometry of a single pane never
  // coexist; max(current, pending) is sufficient for that pane. Current meshes
  // still occupy GPU memory while a replacement is loading, and cached m.lb
  // wire buffers outlive a wire-off toggle; a queued draw also allocates m.lb
  // on the currently uploaded meshes whenever wire is enabled. So the current
  // estimate must include wire whenever reservation or the wire state asks for
  // it, even if the pending replacement is smaller.
  slotFootprint(slot, wire = false) {
    const s = this.slots[slot];
    if (!s) return 0;
    const current = s.currentMeshes?.length
      ? this.estimateGeometry(s.currentMeshes, {wire: !!(s.wireReserved || wire)})
      : 0;
    const pending = s.pendingMeshes?.length
      ? this.estimateGeometry(s.pendingMeshes, {wire: !!wire})
      : 0;
    return Math.max(current, pending);
  }
  admitGeometry(slot, meshes, viewport) {
    const wire = !!viewport?.wire;
    const bytes = this.estimateGeometry(meshes, {wire});
    const own = this.slots[slot];
    const retained = own?.currentMeshes?.length
      ? this.estimateGeometry(own.currentMeshes, {wire: !!(own.wireReserved || wire)})
      : 0;
    let otherBytes = 0;
    for (const other of COMPARE_SLOTS) {
      if (other === slot) continue;
      const o = this.slots[other];
      otherBytes += this.slotFootprint(other, !!o.viewport?.wire);
    }
    const total = Math.max(bytes, retained) + otherBytes, budget = this.geometryBudget;
    if (bytes > budget || retained > budget || total > budget) {
      return {ok:false, bytes, otherBytes, budget,
        reason:"Comparison geometry estimate (" + mib(bytes) + " for this model, " + mib(total) +
          " across both panes) exceeds the " + mib(budget) +
          " comparison allocation budget (estimate, not actual VRAM). The existing comparison view was kept."};
    }
    return {ok:true, bytes};
  }
  async open({ A = "", B = "", auto = true } = {}) {
    if (this.active) return false;
    this.active = true;
    this.generation++;
    this.snapshot = null;
    this.applying = false;
    for (const slot of COMPARE_SLOTS) {
      const s = this.slots[slot];
      const token = s.token + 1;
      this.disposeSlot(slot);
      Object.assign(s, this.emptySlot(), { token });
    }
    for (const slot of COMPARE_SLOTS) this.ensureViewport(slot);
    this.refreshKey = this.modelsKey();
    this.emit();
    const models = this.models();
    const preferredA = models.some(m => m.id === A) ? A : (auto ? (models[0]?.id ?? "") : "");
    const preferredB = models.some(m => m.id === B) ? B : (auto ? (models[1]?.id ?? "") : "");
    await Promise.all([this.select("A", preferredA), this.select("B", preferredB)]);
    return true;
  }
  async select(slot, modelId) {
    const s = this.slots[slot];
    if (!s || !this.active) return false;
    const startToken = s.token, startStatus = s.status;
    const id = modelId == null ? "" : String(modelId);
    if (id && id === s.modelId && (s.status === "loading" || s.status === "ready")) {
      if (s.notice) { s.notice = ""; this.emit(); }
      return true;
    }
    // Admission runs before any state mutation or GL allocation so an
    // over-budget selection leaves the current pane, other pane and primary
    // preview intact and explains the refusal. Emitting on rejection rolls the
    // DOM selector back to the retained controller identity; a rejection
    // superseded by a newer selection must never clobber that selection.
    let preflightBytes = 0, proposed = null;
    if (id) {
      const candidate = this.getModel(id);
      if (candidate) {
        proposed = (candidate.data?.submeshes ?? []).filter(mesh => mesh && mesh.positions?.length && mesh.indices?.length);
        const admission = this.admitGeometry(slot, proposed, s.viewport);
        if (!admission.ok) {
          const stale = s.token !== startToken || startStatus === "loading" || s.status === "loading";
          if (!stale) {
            s.notice = admission.reason;
            this.emit();
          }
          this.onAdmissionRejected?.({slot, modelId:id, stale, ...admission});
          return false;
        }
        preflightBytes = admission.bytes;
      }
    }
    const token = ++s.token, generation = this.generation;
    s.notice = "";
    s.pendingBytes = preflightBytes;
    s.pendingMeshes = proposed;
    s.visibleMesh = ""; s.identity = null; s.meshes = []; s.viewportError = "";
    s.modelId = id;
    if (!id) {
      s.status = "missing"; s.name = "";
      const count = this.models().length;
      s.message = count === 0
        ? "No local models loaded. Open local G1M files in Files, then choose them here."
        : count === 1 && slot === "B"
          ? "Open a second local model to compare."
          : "No local model selected.";
      s.notice = "";
      this.clearViewport(slot);
      this.emit();
      return false;
    }
    const item = this.getModel(id);
    if (!item) {
      s.status = "missing"; s.name = "";
      s.message = "This local model is no longer in the session.";
      s.notice = "";
      this.clearViewport(slot);
      this.emit();
      return false;
    }
    s.name = String(item.name ?? id);
    s.identity = this.describeIdentity(item) ?? null;
    s.status = "loading";
    s.message = "Loading " + s.name + "…";
    this.emit();
    await this.yieldTurn();
    if (!this.active || s.token !== token || generation !== this.generation) return false;
    const current = this.getModel(id);
    if (!current) {
      s.status = "missing"; s.message = "This local model was removed before it could be displayed.";
      s.name = ""; s.identity = null; s.meshes = []; s.visibleMesh = "";
      s.notice = "";
      this.clearViewport(slot);
      this.emit();
      return false;
    }
    try {
      const vp = s.viewport ?? this.ensureViewport(slot);
      if (!vp || vp.disposed) throw new Error(s.viewportError || "WebGL 2 is unavailable in this browser.");
      const meshes = (current.data?.submeshes ?? []).filter(mesh => mesh && mesh.positions?.length && mesh.indices?.length);
      if (!meshes.length) throw new Error("No static mesh geometry is available to compare.");
      const retry = this.admitGeometry(slot, meshes, vp);
      if (!retry.ok) {
        s.pendingBytes = 0;
        s.pendingMeshes = null;
        s.status = "error"; s.message = retry.reason;
        s.meshes = []; s.visibleMesh = "";
        this.clearViewport(slot);
        this.emit();
        this.onAdmissionRejected?.({slot, modelId:id, ...retry});
        return false;
      }
      this.applyAppearance(vp);
      vp.setModel(meshes, { demo: false });
      s.pendingBytes = 0;
      s.pendingMeshes = null;
      s.geometryBytes = retry.bytes;
      // setModel replaced (and deleted) any cached m.lb buffers; the new
      // meshes reserve wire bytes only when wire is currently enabled.
      s.wireReserved = !!vp.wire;
      s.currentMeshes = meshes;
      s.meshes = meshes.map((mesh, index) => ({
        index: mesh.index ?? index,
        label: mesh.label ?? ("Submesh " + (mesh.index ?? index))
      }));
      s.visibleMesh = "";
      vp.setHidden?.([]);
      s.name = String(current.name ?? id);
      s.identity = this.describeIdentity(current) ?? s.identity;
      s.status = "ready"; s.message = ""; s.notice = "";
      if (this.sync) {
        if (this.snapshot) applyCameraState(vp, this.snapshot);
        else vp.reset?.();
        if (!this.snapshot) {
          this.snapshot = cameraState(vp);
          this.applying = true;
          try {
            for (const other of COMPARE_SLOTS) {
              if (other === slot) continue;
              const o = this.slots[other];
              if (o.status === "ready" && o.viewport && !o.viewport.disposed) applyCameraState(o.viewport, this.snapshot);
            }
          } finally { this.applying = false; }
        }
      }
      this.emit();
      return true;
    } catch (error) {
      if (!this.active || s.token !== token || generation !== this.generation) return false;
      s.status = "error";
      s.message = "Could not display " + s.name + ": " + (error?.message || String(error));
      s.meshes = []; s.visibleMesh = "";
      s.notice = "";
      this.clearViewport(slot);
      this.emit();
      return false;
    }
  }
  handleCameraChange(slot) {
    if (!this.active || this.applying) return;
    const s = this.slots[slot];
    if (!s?.viewport || s.status !== "ready" || s.viewport.disposed) return;
    const snapshot = cameraState(s.viewport);
    this.snapshot = snapshot;
    if (!this.sync) return;
    this.applying = true;
    try {
      for (const other of COMPARE_SLOTS) {
        if (other === slot) continue;
        const o = this.slots[other];
        if (o.status === "ready" && o.viewport && !o.viewport.disposed) applyCameraState(o.viewport, snapshot);
      }
    } finally { this.applying = false; }
  }
  setSync(enabled) {
    const next = !!enabled;
    if (this.sync === next) return this.sync;
    this.sync = next;
    if (next) {
      const source = COMPARE_SLOTS.find(slot => this.slots[slot].status === "ready" && this.slots[slot].viewport && !this.slots[slot].viewport.disposed);
      if (source) {
        this.snapshot = cameraState(this.slots[source].viewport);
        this.applying = true;
        try {
          for (const slot of COMPARE_SLOTS) {
            const s = this.slots[slot];
            if (s.status === "ready" && s.viewport && !s.viewport.disposed) applyCameraState(s.viewport, this.snapshot);
          }
        } finally { this.applying = false; }
      }
    }
    this.emit();
    return this.sync;
  }
  reset() {
    if (!this.active) return false;
    // Each reset frames its own model first. Only when sync is on do the
    // normalized angles, zoom ratio and pan get shared across ready panes;
    // with sync off, Reset views must not copy one pane's shared state onto
    // the other.
    this.snapshot = null;
    for (const slot of COMPARE_SLOTS) {
      const s = this.slots[slot];
      if (s.status === "ready" && s.viewport && !s.viewport.disposed) s.viewport.reset?.();
    }
    if (this.sync) {
      const source = COMPARE_SLOTS.find(slot => this.slots[slot].status === "ready" && this.slots[slot].viewport && !this.slots[slot].viewport.disposed);
      if (source) {
        this.snapshot = cameraState(this.slots[source].viewport);
        this.applying = true;
        try {
          for (const slot of COMPARE_SLOTS) {
            const s = this.slots[slot];
            if (s.status === "ready" && s.viewport && !s.viewport.disposed) applyCameraState(s.viewport, this.snapshot);
          }
        } finally { this.applying = false; }
      }
    }
    this.emit();
    return true;
  }
  setMeshVisibility(slot, value) {
    const s = this.slots[slot];
    if (!s) return false;
    const next = value == null ? "" : String(value);
    if (next !== "" && !s.meshes.some(mesh => String(mesh.index) === next)) return false;
    s.visibleMesh = next;
    this.applyVisibility(slot);
    this.emit();
    return true;
  }
  applyVisibility(slot) {
    const s = this.slots[slot], vp = s.viewport;
    if (!vp || vp.disposed) return;
    if (s.visibleMesh === "") { vp.setHidden?.([]); return; }
    vp.setHidden?.(s.meshes.filter(mesh => String(mesh.index) !== s.visibleMesh).map(mesh => mesh.index));
  }
  // Appearance changes can enable wireframe after admission, which makes each
  // viewport upload a second line-index buffer on its next draw. Re-estimate
  // both panes under the requested wire state before applying it; when the
  // estimate would exceed the cap, keep the previous wire state (before any
  // draw allocates a wire buffer) and report an honest rejection.
  refreshAppearance() {
    if (!this.active) return;
    const wasWire = {}, wantWire = {};
    for (const slot of COMPARE_SLOTS) {
      const vp = this.slots[slot].viewport;
      wasWire[slot] = !!vp?.wire;
      if (!vp || vp.disposed) { wantWire[slot] = wasWire[slot]; continue; }
      const candidate = Object.create(vp);
      candidate.request = () => {};
      try { this.applyAppearance(candidate); } catch {}
      wantWire[slot] = !!candidate.wire;
    }
    const wireChange = COMPARE_SLOTS.some(slot => wantWire[slot] !== wasWire[slot]);
    // During a replacement, the old/current meshes remain uploaded and a
    // queued draw can still allocate wire buffers on them before setModel
    // releases them. Reserve both the wire-inclusive current footprint and
    // the pending candidate footprint (max per pane, since setModel clears
    // old geometry before uploading new geometry), never the smaller pending
    // estimate alone.
    let total = 0;
    for (const slot of COMPARE_SLOTS) total += this.slotFootprint(slot, wantWire[slot]);
    const rejected = wireChange && total > this.geometryBudget;
    const hadNotice = COMPARE_SLOTS.some(slot => this.slots[slot].notice);
    let reason = "";
    if (rejected) {
      reason = "Comparison geometry estimate (" + mib(total) +
        " with wireframe across both panes) exceeds the " + mib(this.geometryBudget) +
        " comparison allocation budget (estimate, not actual VRAM). Wireframe was not enabled and the existing comparison view was kept.";
      for (const slot of COMPARE_SLOTS) {
        if (wantWire[slot] !== wasWire[slot]) this.slots[slot].notice = reason;
      }
    } else {
      for (const slot of COMPARE_SLOTS) this.slots[slot].notice = "";
    }
    for (const slot of COMPARE_SLOTS) {
      const s = this.slots[slot], vp = s.viewport;
      if (!vp || vp.disposed) continue;
      try {
        this.applyAppearance(vp);
        if (rejected && !!vp.wire !== wasWire[slot]) vp.wire = wasWire[slot];
        vp.request?.();
      } catch {}
      // Once admitted, wire line buffers are cached on the uploaded meshes and
      // outlive the wire-off toggle until setModel / clear / dispose. Pending
      // meshes do not inherit that reservation: setModel releases old buffers
      // before uploading them, so their wire depends on vp.wire.
      s.wireReserved = s.wireReserved || !!vp.wire;
      if (!rejected && !vp.disposed) {
        if (s.currentMeshes?.length) s.geometryBytes = this.estimateGeometry(s.currentMeshes, {wire: s.wireReserved});
        if (s.pendingMeshes?.length) s.pendingBytes = this.estimateGeometry(s.pendingMeshes, {wire: !!vp.wire});
      }
    }
    if (rejected || hadNotice) this.emit();
    if (rejected) {
      const slot = COMPARE_SLOTS.find(s => wantWire[s] !== wasWire[s]) ?? "A";
      this.onAdmissionRejected?.({slot, rejectedWire: true, wire: true,
        bytes: total, otherBytes: 0, budget: this.geometryBudget, reason});
    }
  }
  refreshModels() {
    if (!this.active) return false;
    let changed = false;
    for (const slot of COMPARE_SLOTS) {
      const s = this.slots[slot];
      if (s.modelId && !this.getModel(s.modelId)) {
        s.token++;
        s.modelId = ""; s.status = "missing";
        s.message = "This local model is no longer in the session.";
        s.name = ""; s.identity = null; s.meshes = []; s.visibleMesh = ""; s.viewportError = "";
        s.notice = "";
        this.clearViewport(slot);
        changed = true;
      }
    }
    // Successful additions and Undo/restores only extend the offered model
    // list. Emit so renderCompareState rebuilds the dropdown options while
    // leaving pane selection, cameras, reserved geometry, notices and in-flight
    // async tokens untouched. No-op updates (failed imports, non-model files)
    // neither emit nor report a change.
    const key = this.modelsKey();
    const optionsChanged = key !== this.refreshKey;
    this.refreshKey = key;
    if (changed || optionsChanged) this.emit();
    return changed || optionsChanged;
  }
  close() {
    if (!this.active) return false;
    this.active = false;
    this.generation++;
    this.snapshot = null;
    this.applying = false;
    for (const slot of COMPARE_SLOTS) {
      const s = this.slots[slot];
      const token = s.token + 1;
      this.disposeSlot(slot);
      Object.assign(s, this.emptySlot(), { token });
    }
    this.emit();
    return true;
  }
}
