// SPDX-License-Identifier: GPL-3.0-only
import { STATUSES, LABELS, rowKey, groupChapters, countStatuses, filterRows, editTarget,
  transition, advisories, readChapterCSV, writeChapterCSV, makeHandoff, validateCapability, restoreHandoff, singleEdit, createImportedProject } from "./core.mjs";
import { createDemo } from "./demo.mjs";

const $ = id => document.getElementById(id);
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function initTracker() {
  const cards = [...document.querySelectorAll("[data-project-card]")];
  function filter() {
    const q = $("project-search").value.toLocaleLowerCase().trim();
    const kind = $("project-kind").value, method = $("project-method").value;
    let count = 0;
    for (const card of cards) {
      const match = (!kind || card.dataset.kind === kind) && (!method || card.dataset.method === method) &&
        (!q || card.textContent.toLocaleLowerCase().includes(q) || card.dataset.language.toLocaleLowerCase().includes(q));
      card.hidden = !match;
      if (match) count++;
    }
    $("project-count").textContent = count + (count === 1 ? " project" : " projects");
    $("no-projects").hidden = count !== 0;
  }
  for (const id of ["project-search", "project-kind", "project-method"]) $(id).addEventListener("input", filter);
  filter();
}

function openStore() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error("Local database unavailable")); return; }
    const request = indexedDB.open("eigetsu-translation-private", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Local database is blocked"));
  });
}
function loadDraft(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("drafts", "readonly");
    const request = tx.objectStore("drafts").get("active");
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}
function storeDraft(db, project, expectedRevision) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("drafts", "readwrite");
    const store = tx.objectStore("drafts"), request = store.get("active");
    let conflict = false;
    request.onsuccess = () => {
      if ((request.result?.revision || 0) !== expectedRevision) { conflict = true; tx.abort(); return; }
      store.put({ revision: expectedRevision + 1, project }, "active");
    };
    tx.oncomplete = () => resolve(expectedRevision + 1);
    tx.onabort = tx.onerror = () => reject(new Error(conflict ? "Another tab changed this draft. Export a handoff before reloading." : "Local storage failed. Export a handoff to keep your work."));
  });
}
async function showLocalProgress() {
  if (!$("local-progress")) return;
  try {
    const db = await openStore();
    const saved = await loadDraft(db);
    db.close();
    if (!saved?.project?.rows) return;
    const counts = countStatuses(saved.project.rows);
    $("local-progress").textContent = (saved.project.demo ? "Local demo" : "Local draft") +
      " · " + counts.approved + " of " + counts.total + " approved on this browser";
  } catch {
    $("local-progress").textContent = "Local draft storage is unavailable in this browser.";
  }
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = element("a");
  link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fileName = value => value.replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "") || "chapter";
async function readUTF8(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error("Each file must be 25 MB or smaller.");
  return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
}

async function initWorkbench() {
  let project = createDemo(), selected = "", db = null, revision = 0;
  let timer = null, saving = false, dirty = false, blocked = false, pendingImport = [], limit = 50;
  const state = $("save-state");
  function saveSoon() {
    dirty = true;
    state.textContent = blocked ? "Draft is in memory only. Export a handoff to keep your changes." : "Saving locally…";
    clearTimeout(timer);
    if (!blocked) timer = setTimeout(save, 180);
  }
  async function save() {
    if (!db || blocked || saving || !dirty) return;
    saving = true; dirty = false;
    try {
      revision = await storeDraft(db, structuredClone(project), revision);
      state.textContent = "Saved in this browser · private local draft";
    } catch (error) {
      blocked = true; dirty = true; state.textContent = error.message;
    } finally {
      saving = false;
      if (dirty && !blocked) { clearTimeout(timer); timer = setTimeout(save, 0); }
    }
  }
  function current() { return project.rows.find(r => rowKey(r) === selected); }
  function matches() {
    return filterRows(project.rows, { chapter: $("chapter-filter").value, status: $("status-filter").value, query: $("line-search").value });
  }
  function progress() {
    const total = countStatuses(project.rows);
    $("progress-text").textContent = total.approved + " of " + total.total + " approved";
    $("project-progress").max = Math.max(1, total.total);
    $("project-progress").value = total.approved;
    $("project-name").textContent = project.name;
    $("project-type").textContent = project.demo ? "Fictional demo" : "Local import";
    const chapterSelect = $("chapter-filter");
    const groups = new Map(groupChapters(project.rows).map(g => [g.name, g]));
    for (const option of chapterSelect.options) {
      const g = groups.get(option.value);
      if (g) option.textContent = g.name + " · " + g.approved + "/" + g.total;
    }
    const group = groups.get(chapterSelect.value);
    $("chapter-progress-note").textContent = group
      ? group.approved + " approved · " + group.translated + " translated of " + group.total
      : groups.size + " chapters · " + total.translated + " translated";
    const list = $("chapter-progress-list");
    list.replaceChildren();
    for (const g of groups.values()) {
      const item = element("div", undefined, "chapter-progress-row");
      item.append(element("span", g.name), element("strong", g.approved + "/" + g.total));
      list.append(item);
    }
  }
  function chapterOptions() {
    const select = $("chapter-filter");
    select.replaceChildren(new Option("All chapters", ""));
    for (const g of groupChapters(project.rows)) select.add(new Option(g.name, g.name));
    progress();
  }
  function list() {
    const rows = matches(), container = $("line-list");
    $("line-count").textContent = rows.length + " matching " + (rows.length === 1 ? "line" : "lines");
    const fragment = document.createDocumentFragment();
    for (const row of rows.slice(0, limit)) {
      const button = element("button", undefined, "line-item");
      button.type = "button";
      if (rowKey(row) === selected) button.setAttribute("aria-current", "true");
      button.append(element("strong", row.id + " · " + row.dialogue_id),
        element("span", row.en || row.ja || "No source text", "line-excerpt"),
        element("span", LABELS[row.status], "line-status"));
      button.addEventListener("click", () => {
        selected = rowKey(row); list(); editor();
        if (matchMedia("(max-width: 760px)").matches) {
          $("browser-details").open = false;
          $("editor-title").scrollIntoView({ block: "start" });
        }
      });
      fragment.append(button);
    }
    container.replaceChildren(fragment);
    $("more-lines").hidden = rows.length <= limit;
    navigation();
  }
  function navigation() {
    const rows = matches(), index = rows.findIndex(r => rowKey(r) === selected);
    $("prev-line").disabled = index <= 0;
    $("next-line").disabled = index < 0 || index >= rows.length - 1;
  }
  function advice() {
    const row = current(), box = $("advisory-list");
    const issues = row ? advisories(row, project.capability) : [];
    box.replaceChildren();
    box.hidden = !issues.length;
    if (issues.length) {
      box.append(element("strong", "Advisory checks"));
      const ul = element("ul");
      for (const issue of issues) ul.append(element("li", issue));
      box.append(ul);
    }
  }
  function actions() {
    const row = current();
    if (!row) return;
    $("row-status").textContent = LABELS[row.status];
    $("submit-review").disabled = !["draft", "changes-requested"].includes(row.status) || !row.es.trim();
    $("approve-review").disabled = row.status !== "in-review";
    $("return-review").disabled = row.status !== "in-review" || !$("review-note").value.trim();
    navigation();
  }
  function editor() {
    const row = current();
    $("editor-fields").hidden = !row; $("empty-editor").hidden = !!row;
    $("row-status").hidden = !row;
    if (!row) { $("row-identity").textContent = ""; return; }
    $("row-identity").textContent = row.chapter + " · ID " + row.id + " · Dialogue " + row.dialogue_id;
    $("source-ja").textContent = row.ja || "No Japanese source";
    $("source-en").textContent = row.en || "No English source";
    $("target-text").value = row.es;
    $("translator-note").value = row.note || "";
    $("review-note").value = row.reviewNote || "";
    advice(); actions();
  }
  function selectFirst() {
    const rows = matches();
    if (!rows.some(r => rowKey(r) === selected)) selected = rows.length ? rowKey(rows[0]) : "";
    list(); editor();
  }
  function glossary() {
    const box = $("glossary-list"); box.replaceChildren();
    if (!project.glossary.length) box.append(element("p", "No terms added yet.", "muted"));
    project.glossary.forEach((term, i) => {
      const row = element("div", undefined, "glossary-row");
      const text = element("div");
      text.append(element("strong", term.source + " → " + term.target));
      if (term.note) text.append(element("p", term.note, "muted"));
      const remove = element("button", "Remove");
      remove.type = "button"; remove.setAttribute("aria-label", "Remove " + term.source);
      remove.onclick = () => { project.glossary.splice(i, 1); glossary(); saveSoon(); };
      row.append(text, remove); box.append(row);
    });
  }
  function capability() {
    const c = project.capability;
    $("capability-state").textContent = c ? "Manifest: " + c.scope + " · verified " + c.verifiedAt : "No scoped capability manifest loaded.";
    $("clear-capability").hidden = !c;
    advice();
  }
  function refresh() {
    chapterOptions(); selectFirst(); glossary(); capability();
  }
  for (const status of STATUSES) $("status-filter").add(new Option(LABELS[status], status));
  for (const id of ["chapter-filter", "status-filter", "line-search"]) $(id).addEventListener("input", () => { limit = 50; progress(); selectFirst(); });
  const narrow = matchMedia("(max-width: 760px)");
  $("browser-details").open = !narrow.matches;
  narrow.addEventListener("change", event => { $("browser-details").open = !event.matches; });
  $("more-lines").onclick = () => { limit += 50; list(); };
  $("target-text").addEventListener("input", () => {
    const row = current(); if (!row) return;
    const oldStatus = row.status;
    editTarget(row, $("target-text").value);
    if (oldStatus !== row.status) $("review-note").value = "";
    progress(); list(); advice(); actions(); saveSoon();
  });
  $("translator-note").addEventListener("input", () => { if (current()) { current().note = $("translator-note").value; saveSoon(); } });
  $("review-note").addEventListener("input", () => { if (current()) { current().reviewNote = $("review-note").value; actions(); saveSoon(); } });
  for (const [id, action] of [["submit-review", "submit"], ["approve-review", "approve"], ["return-review", "return"]]) {
    $(id).onclick = () => {
      const row = current(); if (!row) return;
      transition(row, action, $("review-note").value);
      progress(); selectFirst(); saveSoon();
    };
  }
  for (const [id, delta] of [["prev-line", -1], ["next-line", 1]]) $(id).onclick = () => {
    const rows = matches(), i = rows.findIndex(r => rowKey(r) === selected);
    if (rows[i + delta]) {
      selected = rowKey(rows[i + delta]);
      if (i + delta >= limit) limit += 50;
      list(); editor();
    }
  };
  $("glossary-form").onsubmit = event => {
    event.preventDefault();
    const source = $("term-source").value.trim(), target = $("term-target").value.trim();
    if (!source || !target) return;
    project.glossary.push({ source, target, note: $("term-note").value.trim() });
    event.currentTarget.reset(); glossary(); saveSoon();
  };
  $("import-button").onclick = () => $("csv-input").click();
  $("csv-input").onchange = async event => {
    const files = [...event.target.files]; event.target.value = "";
    if (!files.length) return;
    pendingImport = []; $("import-error").textContent = ""; $("import-preview").replaceChildren();
    try {
      const names = new Set();
      for (const file of files) {
        const name = file.name.replace(/\.csv$/i, "");
        if (names.has(name)) throw new Error("Chapter filenames must be unique.");
        names.add(name);
        const rows = readChapterCSV(await readUTF8(file), name);
        if (!rows.length) throw new Error("Empty chapter: " + name);
        pendingImport.push({ name, rows });
        $("import-preview").append(element("p", name + " · " + rows.length + " lines"));
      }
      $("import-name").value = files.length === 1 ? pendingImport[0].name : "Local translation";
    } catch (error) { pendingImport = []; $("import-error").textContent = error.message; }
    $("import-form").querySelector('[type="submit"]').disabled = !pendingImport.length;
    $("import-dialog").showModal();
  };
  $("cancel-import").onclick = () => $("import-dialog").close();
  $("import-dialog").addEventListener("close", () => { pendingImport = []; });
  $("import-form").onsubmit = event => {
    event.preventDefault(); if (!pendingImport.length) return;
    let candidate;
    try { candidate = createImportedProject($("import-name").value, pendingImport); }
    catch (error) { $("import-error").textContent = error.message; return; }
    project = candidate;
    pendingImport = []; selected = ""; $("line-search").value = ""; $("status-filter").value = "";
    $("import-dialog").close(); refresh(); saveSoon();
  };
  $("export-button").onclick = () => {
    const name = $("chapter-filter").value || current()?.chapter;
    if (!name) return;
    download(fileName(name) + ".csv", writeChapterCSV(project.rows.filter(r => r.chapter === name)), "text/csv;charset=utf-8");
  };
  $("handoff-button").onclick = () => download(fileName(project.name) + "-handoff-v1.json", JSON.stringify(makeHandoff(project), null, 2), "application/json");
  $("restore-handoff").onclick = () => $("handoff-input").click();
  $("handoff-input").onchange = async event => {
    const file = event.target.files[0]; event.target.value = ""; if (!file) return;
    try {
      const restored = restoreHandoff(JSON.parse(await readUTF8(file)));
      if (!confirm("Replace the active local project with this handoff?")) return;
      project = restored; selected = ""; $("line-search").value = ""; $("status-filter").value = "";
      refresh(); saveSoon();
    } catch (error) { state.textContent = "Handoff could not be restored: " + error.message; }
  };
  $("arch-export").onclick = () => {
    try {
      const entry = $("arch-entry").value, row = $("arch-row").value;
      if (entry === "" || row === "") throw new Error("Enter both verified coordinates.");
      const edit = singleEdit(current(), Number(entry), Number(row));
      download("arch-single-edit.json", JSON.stringify(edit, null, 2), "application/json");
      $("arch-message").textContent = "Single-edit manifest exported. Validate with the offline repacker before writing.";
    } catch (error) { $("arch-message").textContent = error.message; }
  };
  $("capability-button").onclick = () => $("capability-input").click();
  $("capability-input").onchange = async event => {
    const file = event.target.files[0]; event.target.value = ""; if (!file) return;
    try {
      project.capability = validateCapability(JSON.parse(await readUTF8(file)), project.language);
      capability(); saveSoon();
    } catch (error) { $("capability-state").textContent = error.message; }
  };
  $("clear-capability").onclick = () => { project.capability = null; capability(); saveSoon(); };
  $("reset-demo").onclick = () => {
    if (!confirm("Replace the active local project with the fictional demo? Export a handoff first if needed.")) return;
    project = createDemo(); selected = ""; $("line-search").value = ""; $("status-filter").value = ""; refresh(); saveSoon();
  };
  addEventListener("beforeunload", event => { if (dirty || saving) { event.preventDefault(); event.returnValue = ""; } });
  try {
    db = await openStore();
    const saved = await loadDraft(db);
    if (saved?.project?.rows && saved.project.language === "es") { project = saved.project; revision = saved.revision; }
    state.textContent = saved ? "Restored local draft · private to this browser" : "Fictional demo · edits save in this browser";
  } catch {
    blocked = true; state.textContent = "Local storage unavailable. Changes remain in memory. Export a handoff to keep them.";
  }
  if (project.demo) {
    const firstDraft = project.rows.find(row => row.status === "draft");
    if (firstDraft) selected = rowKey(firstDraft);
  }
  refresh();
}
if ($("project-search")) { initTracker(); showLocalProgress(); }
if ($("chapter-filter")) initWorkbench();
