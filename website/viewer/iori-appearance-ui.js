// SPDX-License-Identifier: GPL-3.0-only
import {createIoriAppearance, inspectStudioReview} from "./iori-appearance.js";
import {LINK_LIMITS, LinkError} from "./iori-appearance-source.js";
import {resolveMountingSources} from "./iori-mounting-autolink.js";
import {sameArchiveFingerprints,sameDatabaseOrder,sameLooseDatabases} from "./folder-store.js";

const idle = folder => folder?.connected === true && folder.finished === true &&
  folder.complete === true && !folder.indexing;
const idleSnapshot = s => idle(s?.folder) && s.connected === true && s.finished === true &&
  s.complete === true && !s.indexing;
const ready = c => c.autoLinkEnabled && idle(c.folder);
const hex = n => n.toString(16).padStart(8,"0");

// Positive evidence belongs to this exact index, folder, generation and ordered
// database identity. A scan that began or ended while the folder was indexing,
// or that observed databases appearing or reordering, cannot certify it.
export function completeScan(index, folder, {failed, stopped, files, expected, start, end}) {
  return !failed && !stopped && expected > 0 && files === expected &&
    idle(folder) && idleSnapshot(start) && idleSnapshot(end) &&
    start?.folder === folder && end?.folder === folder &&
    start.generation === end.generation && start.token === end.token &&
    start.folderGeneration === end.folderGeneration &&
    sameDatabaseOrder(start.databaseOrder, end.databaseOrder) &&
    sameArchiveFingerprints(start.archives, end.archives) &&
    sameLooseDatabases(start.loose, end.loose) &&
    index?.truncated === false && index.skipped === 0;
}

export function createStudioLinks({$, context, ensureIndex, readEntry, stage, refresh}) {
  const root = $("studio-links"), file = $("studio-map"), pin = $("studio-pin");
  const message = $("studio-link-status"), controls = $("studio-bindings");
  const link = $("studio-link"), cancel = $("studio-cancel"), unlink = $("studio-unlink");
  const auto = $("studio-source-resolve"), autoStatus = $("studio-source-status");
  const apply = $("studio-apply"), saved = new Map();
  let target = null, session = null, job = null, draft = null, selectors = [];
  const node = (tag, text) => {
    const el = root.ownerDocument.createElement(tag);
    if (text != null) el.textContent = text;
    return el;
  };
  function buttons() {
    const enabled = !!target && ready(context());
    link.disabled = !enabled || !!job;
    if (auto) auto.disabled = !enabled || !!job;
    file.disabled = pin.disabled = !!job;
    cancel.hidden = !job;
    apply.hidden = !draft;
    apply.disabled = !enabled || !!job;
    controls.disabled = !!job;
    controls.hidden = !draft;
    unlink.disabled = !job && !draft && !session?.active;
  }
  function render(data) {
    draft = data;
    selectors = [];
    controls.replaceChildren();
    if (data) for (const part of target.scene.parts) {
      const rows = data.rows.filter(r => r.part === part.id);
      if (!rows.length) continue;
      const group = node("details");
      group.append(node("summary",part.label+" ("+rows.length+")"));
      for (const r of rows) {
        const selected = data.overrides.find(o => o.part === r.part && o.mesh === r.mesh);
        const current = session.active?.plan;
        const active = current?.reviewedSha256 === data.reviewedSha256 &&
          current.ranges.find(o => o.part === r.part && o.mesh === r.mesh);
        const box = node("input"), select = node("select"), label = node("label");
        box.type = "checkbox";
        box.checked = selected?.visible ?? true;
        const title = part.label+" · Mesh "+(r.mesh+1);
        label.append(box,node("span",title));
        select.setAttribute("aria-label",title+" texture");
        function option(value,text) {
          const item = node("option",text);
          item.value = value;
          select.append(item);
        }
        option("auto",r.choices.length === 1 ? "Automatic" : "Unresolved · choose a source");
        option("off","Untextured");
        r.choices.forEach((c,i) => option(String(i),"Model "+hex(c.model)+" · Submesh "+c.submesh+
          " · Material "+c.material+" · Stage "+c.stage+" (type "+c.type+") · "+hex(c.texture)+
          " / "+c.entry+" / "+c.slice));
        select.value = !selected ? "auto" : selected.choice === null ? "off" : String(selected.choice);
        const b = active?.binding;
        const note = node("small", b ? "Submesh "+b.submesh+" · Material "+b.material+" · "+b.label+
          " ("+b.confidence+") · "+b.role.role+" ("+b.role.evidence+") · "+b.sampler :
          active?.status === "unlinked" ? "Untextured" : "Unsupported or unmapped — original colors retained");
        group.append(label,select,note);
        selectors.push({r, box, select});
      }
      controls.append(group);
    }
    buttons();
  }
  function stop() {
    if (job) message.textContent = "Cancelled. Appearance unchanged.";
    if (job && autoStatus) autoStatus.textContent = "Cancelled. Appearance unchanged.";
    job?.abort();
    job = null;
    session?.cancel();
    buttons();
  }
  function clearFields() {
    file.value = "";
    pin.value = "";
  }
  function reset() {
    stop();
    saved.clear();
    session?.unlink();
    clearFields();
    render(null);
    if (autoStatus) autoStatus.textContent = "";
    message.textContent = "Original appearance. Choose a pose map and pinned SHA-256 for this pose.";
    refresh();
  }
  function availability() {
    if (!target) return;
    const c = context();
    if (!ready(c)) {
      if (draft || job || saved.size) reset();
      message.textContent = !c.autoLinkEnabled ? "Enable automatic texture linking in Preview." :
        !c.folder.connected ? "Connect your game folder in Folder, then return to Studio." :
        "A complete folder index is required.";
    } else if (!draft && !job && !session?.active)
      message.textContent = "Ready for a pose map and its independently pinned SHA-256. A hash match checks bytes only, not review provenance.";
    buttons();
  }
  async function replace(input) {
    if (!target || job || !ready(context())) return;
    const controller = job = new AbortController(), {signal} = controller;
    const {scene, version, group} = target, start = context();
    const live = () => {
      const c = context();
      if (signal.aborted || controller !== job || group.disposed || !ready(c) ||
        c.folder !== start.folder || c.folderGeneration !== start.folderGeneration ||
        c.modelGeneration !== start.modelGeneration || c.group !== group) throw new LinkError("stale");
    };
    buttons();
    let candidate;
    try {
      live();
      if (!input) {
        const selected = file.files?.[0], reviewedSha256 = pin.value.trim().toLowerCase();
        if (!selected?.size || selected.size > LINK_LIMITS.review || !/^[a-f0-9]{64}$/.test(reviewedSha256))
          throw new LinkError("select-map-and-reviewed-sha256");
        message.textContent = "Checking map bytes, pin and posed mesh ranges…";
        const review = new Uint8Array(await selected.arrayBuffer());
        live();
        if (review.length !== selected.size) throw new LinkError("invalid-map");
        input = {review, reviewedSha256, overrides:[]};
      }
      const rows = await inspectStudioReview({scene, version},input,live);
      live();
      candidate = {...input, rows};
      message.textContent = "Checking local model and texture assignments…";
      await ensureIndex(signal);
      live();
      if (!context().indexComplete) throw new LinkError("incomplete-index");
      const result = await session.replace(candidate,signal);
      live();
      if (!result.ok) throw new LinkError(result.reason);
      saved.set(scene,candidate);
      clearFields();
      render(candidate);
      message.textContent = "Linked "+result.linked+" of "+rows.length+" map ranges ("+rows.length+
        " of 54 mesh records in this pose). Unsupported or unmapped meshes keep their original colors; viewer preview only, no game fidelity claim.";
      refresh();
    } catch (error) {
      if (signal.aborted || controller !== job) return;
      // A newly reviewed ambiguous map can be resolved manually. Never
      // replace a working view or its controls with a failed selection.
      if (!session.active && candidate && error instanceof LinkError &&
          ["no-unambiguous-links","manual-stage-required"].includes(error.message)) render(candidate);
      else if (draft) render(draft);
      message.textContent = "Could not link ("+(error instanceof LinkError ? error.message : "local read or upload failed")+
        "). "+(session.active ? "Previous appearance retained." : "Original appearance retained.");
    } finally {
      if (controller === job) { job = null; buttons(); }
    }
  }
  // Folder candidate scan. Topology and resource-chain matches remain
  // diagnostic until verified source-to-pose correspondence is available.
  function renderAutoStatus(result) {
    if (!autoStatus) return;
    const counts = new Map();
    for (const row of result.statuses) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
    const scan = result.scanned;
    const notable = result.statuses.filter(row => row.status !== "no-exact-match").map(row =>
      row.part + " mesh " + (row.mesh + 1) + ": " + row.status +
      (row.matches ? " (" + row.matches.join(", ") + ")" : "") +
      (row.detail ? " — " + row.detail : ""));
    autoStatus.textContent = "Local source-candidate scan: scanned " + scan.candidates +
      " referenced models, parsed " + scan.parsed +
      (scan.capped ? ", candidate cap reached" : "") +
      (scan.unreadable ? ", " + scan.unreadable + " unreadable" : "") + ". " +
      [...counts].map(([status, count]) => status + " ×" + count).join(" · ") + ". " +
      (notable.length ? notable.join("; ") + ". " : "") +
      "Topology matches do not prove vertex identity. A verified source-to-pose correspondence is required before automatic mounting can apply.";
  }
  async function resolveAutomatic() {
    if (!target || job || !ready(context())) return;
    const controller = job = new AbortController(), {signal} = controller;
    const {scene, version, group} = target, start = context();
    const live = () => {
      const c = context();
      if (signal.aborted || controller !== job || group.disposed || !ready(c) ||
        c.folder !== start.folder || c.folderGeneration !== start.folderGeneration ||
        c.modelGeneration !== start.modelGeneration || c.group !== group) throw new LinkError("stale");
    };
    buttons();
    if (autoStatus) autoStatus.textContent = "Scanning the indexed game folder for topology and resource candidates…";
    let result;
    try {
      live();
      await ensureIndex(signal);
      live();
      if (!context().indexComplete) throw new LinkError("incomplete-index");
      const c = context();
      result = await resolveMountingSources({scene, version, folder: c.folder, objects: c.objects,
        readEntry, live, signal});
      live();
      if (!result.ok) throw new LinkError(result.reason);
    } catch (error) {
      if (signal.aborted || controller !== job) return;
      if (autoStatus) autoStatus.textContent = "Automatic resolution failed (" +
        (error instanceof LinkError ? error.message : "local read failed") + "). Appearance unchanged.";
      if (controller === job) { job = null; buttons(); }
      return;
    }
    renderAutoStatus(result);
    message.textContent = "Source candidates were scanned. No appearance was changed because verified source-to-pose correspondence is not available.";
    if (controller === job) { job = null; buttons(); }
  }
  if (auto) auto.addEventListener("click",() => resolveAutomatic());
  link.addEventListener("click",() => replace());
  apply.addEventListener("click",() => {
    if (!draft || job) return;
    const overrides = [];
    for (const {r,box,select} of selectors) {
      if (select.value === "auto" && box.checked) continue;
      const choice = select.value === "off" ? null : select.value === "auto" ? "auto" : Number(select.value);
      overrides.push({part:r.part, mesh:r.mesh, choice, visible:box.checked});
    }
    return replace({...draft, overrides});
  });
  cancel.addEventListener("click",() => {
    stop();
    render(draft);
    message.textContent = "Cancelled. Appearance unchanged.";
  });
  unlink.addEventListener("click",reset);
  function attach(scene, version, group) {
    stop();
    session?.close();
    session = null;
    target = null;
    clearFields();
    render(null);
    if (autoStatus) autoStatus.textContent = "";
    message.textContent = "Original appearance. Choose a pose map and pinned SHA-256 for this pose.";
    root.hidden = scene?.kind !== "approved-iori-scene/1";
    if (root.hidden) { saved.clear(); return; }
    target = {scene, version, group};
    session = createIoriAppearance({
      current:() => {
        const c = context();
        return c.group === group && !group.disposed ? {...c,scene,version} : null;
      },
      readEntry, stage:(plan,signal) => stage(group,plan,signal)
    });
    group.appearance = session;
    availability();
    const previous = saved.get(scene);
    if (previous) return replace(previous);
  }
  // One-click private review entry. The host supplies bundle bytes whose pins
  // were already verified against the private trusted configuration; the SHA
  // here comes from that configuration, never from the bundle itself. The
  // normal replace() path keeps its stale, cancel and fallback behavior.
  function quickLoad(reviewBytes, reviewedSha256, onSettled) {
    if (!target || job || !ready(context())) return false;
    clearFields();
    const scope=target;
    void replace({review: reviewBytes, reviewedSha256, overrides: []}).then(()=>{
      if(target===scope && !job && typeof onSettled==="function") onSettled(message.textContent);
    });
    return true;
  }
  return {attach, stop, reset, availability, quickLoad, detach:() => attach(null)};
}
