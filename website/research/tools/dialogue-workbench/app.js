(function () {
  "use strict";
  const core = globalThis.DialogueCore;
  const demo = globalThis.DialogueDemo;
  const $ = id => document.getElementById(id);
  const PAGE_SIZE = 30;
  const state = {
    collection: demo, indexed: [], chapter: "", scene: "", speaker: "",
    coverage: "", query: "", view: "parallel", page: 0, storage: "sample"
  };
  let selectedFiles = [];
  let candidate = null;
  let previewVersion = 0;
  let committing = false;
  let toastTimer, searchTimer, databasePromise;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "#i-" + name);
    svg.append(use);
    return svg;
  }

  function toast(message) {
    $("toast").textContent = message;
    $("toast").classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("visible"), 3000);
  }

  function openDatabase() {
    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        if (!globalThis.indexedDB) { reject(new Error("Local storage is unavailable.")); return; }
        const request = indexedDB.open("eigetsu-dialogue-archive", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("collections");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("Local storage is blocked."));
      });
    }
    return databasePromise;
  }

  async function readStored() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("collections", "readonly");
      const request = tx.objectStore("collections").get("active");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function writeStored(collection) {
    try {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("collections", "readwrite");
        tx.objectStore("collections").put(collection, "active");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  const number = value => value.toLocaleString();
  const sceneKey = record => JSON.stringify([record.chapter || "", record.scene || ""]);
  const inChapter = record => !state.chapter || record.chapter === state.chapter;
  const inScene = record => !state.scene || sceneKey(record) === state.scene;
  const inSpeaker = record => !state.speaker || record.speaker === state.speaker;

  function setOptions(select, defaultLabel, values) {
    select.replaceChildren(new Option(defaultLabel, ""));
    for (const value of values) select.add(new Option(value, value));
  }

  function unique(values) {
    return Array.from(new Set(values.filter(Boolean)));
  }

  function renderCollection() {
    state.indexed = core.indexEntries(state.collection.entries);
    $("collection-name").textContent = state.collection.name;
    $("collection-count").textContent = number(state.collection.entries.length) + " lines" + (state.collection.sample ? " · Fictional" : "");
    $("sample-notice").hidden = !state.collection.sample;
    $("restore-demo").hidden = !!state.collection.sample;
    $("storage-note").textContent = state.storage === "saved"
      ? "Collection saved on this device"
      : state.storage === "session" ? "Session only · Export to keep a copy" : "Sample data · No import yet";
    resetFilters();
  }

  function renderSidebar() {
    const records = state.collection.entries;
    const chapters = unique(records.map(record => record.chapter));
    if (state.chapter && !chapters.includes(state.chapter)) state.chapter = "";
    setOptions($("chapter-filter"), "All chapters", chapters);
    $("chapter-filter").value = state.chapter;

    const scenes = new Map();
    let chapterCount = 0;
    for (const record of records) {
      if (!inChapter(record)) continue;
      chapterCount++;
      if (!record.scene) continue;
      const key = sceneKey(record);
      if (!scenes.has(key)) scenes.set(key, { record, count: 0 });
      scenes.get(key).count++;
    }
    if (state.scene && !scenes.has(state.scene)) state.scene = "";
    $("scene-total").textContent = number(scenes.size);
    const list = $("scene-list");
    list.replaceChildren();
    function addScene(key, title, count) {
      const button = element("button", "scene-item");
      button.type = "button";
      button.setAttribute("aria-pressed", String(state.scene === key));
      button.append(element("span", "", title), element("span", "", number(count)));
      button.addEventListener("click", () => {
        const scrollTop = list.scrollTop;
        state.scene = key;
        state.speaker = "";
        state.page = 0;
        renderSidebar();
        list.scrollTop = scrollTop;
        const selected = list.querySelector('[aria-pressed="true"]');
        if (selected) selected.focus({ preventScroll: true });
        renderResults();
      });
      list.append(button);
    }
    addScene("", "All scenes", chapterCount);
    for (const [key, scene] of scenes) {
      const record = scene.record;
      const prefix = !state.chapter && chapters.length > 1 && record.chapter ? record.chapter + " · " : "";
      addScene(key, prefix + record.scene, scene.count);
    }
    const speakers = unique(records.filter(record => inChapter(record) && inScene(record)).map(record => record.speaker));
    if (state.speaker && !speakers.includes(state.speaker)) state.speaker = "";
    setOptions($("speaker-filter"), "All speakers", speakers);
    $("speaker-filter").value = state.speaker;
    $("coverage-filter").value = state.coverage;
  }

  function resetFilters() {
    Object.assign(state, { chapter: "", scene: "", speaker: "", coverage: "", query: "", page: 0 });
    $("search").value = "";
    renderSidebar();
    renderResults();
  }

  function matches(record) {
    if (!inChapter(record) || !inScene(record) || !inSpeaker(record)) return false;
    const ja = core.hasText(record.ja), en = core.hasText(record.en);
    if (state.coverage === "missing-ja" && ja) return false;
    if (state.coverage === "missing-en" && en) return false;
    if (state.coverage === "both" && (!ja || !en)) return false;
    return true;
  }

  function highlight(parent, text) {
    const query = state.query.trim();
    if (!query) { parent.textContent = text; return; }
    const escaped = Array.from(query).map(ch => "\\^$.*+?()[]{}|".includes(ch) ? "\\" + ch : ch).join("");
    const expression = new RegExp(escaped, "giu");
    let last = 0, match;
    while ((match = expression.exec(text))) {
      parent.append(document.createTextNode(text.slice(last, match.index)), element("mark", "", match[0]));
      last = match.index + match[0].length;
    }
    parent.append(document.createTextNode(text.slice(last)));
  }

  function languageCell(record, language) {
    const cell = element("div", "language-cell " + language);
    const label = element("span", "language-label", language === "ja" ? "Japanese · 原文" : "English");
    const text = element("p", "line-text");
    text.lang = language === "ja" ? "ja" : "en";
    if (core.hasText(record[language])) highlight(text, record[language]);
    else {
      text.classList.add("missing");
      text.textContent = language === "ja" ? "No Japanese text" : "No English text";
    }
    cell.append(label, text);
    return cell;
  }

  async function copyRecord(record) {
    const text = [
      "ID: " + record.id, record.speaker && "Speaker: " + record.speaker,
      record.chapter && "Chapter: " + record.chapter, record.scene && "Scene: " + record.scene,
      record.source && "Source: " + record.source,
      "English: " + (record.en || ""), "Japanese: " + (record.ja || "")
    ].filter(Boolean).join("\n");
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(text);
      toast("Line copied");
    } catch (_) {
      const input = element("textarea");
      input.value = text;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.append(input);
      input.select();
      let copied = false;
      try { copied = document.execCommand("copy"); } catch (_) { /* Browser may block copying. */ }
      input.remove();
      toast(copied ? "Line copied" : "Clipboard unavailable in this browser");
    }
  }

  function lineCard(item) {
    const record = item.record;
    const card = element("article", "line-card");
    const header = element("div", "line-header");
    const sequence = element("span", "line-number", "#" + String(item.index + 1).padStart(4, "0"));
    const speaker = element("span", "line-speaker", record.speaker || "Unknown speaker");
    const location = [record.chapter, record.scene].filter(Boolean).join(" · ");
    header.append(sequence, speaker);
    if (location) header.append(element("span", "line-meta", location));
    const id = element("span", "line-id", record.id);
    id.title = "Line ID";
    const copy = element("button", "copy-button");
    copy.type = "button";
    copy.title = "Copy line";
    copy.setAttribute("aria-label", "Copy line " + record.id);
    copy.append(icon("copy"));
    copy.addEventListener("click", () => copyRecord(record));
    header.append(id, copy);
    const body = element("div", "line-body" + (state.view === "parallel" ? "" : " single"));
    if (state.view === "parallel" || state.view === "en") body.append(languageCell(record, "en"));
    if (state.view === "parallel" || state.view === "ja") body.append(languageCell(record, "ja"));
    card.append(header, body);
    if (record.source) card.append(element("div", "line-source", "Source · " + record.source));
    return card;
  }

  function renderResults() {
    const query = core.searchKey(state.query.trim());
    const results = state.indexed.filter(item => matches(item.record) && (!query || item.search.includes(query)));
    const pages = Math.ceil(results.length / PAGE_SIZE);
    state.page = Math.max(0, Math.min(state.page, pages - 1));
    $("result-count").textContent = number(results.length);
    const list = $("result-list");
    list.replaceChildren();
    if (!results.length) {
      const empty = element("div", "empty-state");
      empty.append(element("h3", "", "No matching lines"), element("p", "", "Try a different search or clear the filters."));
      const reset = element("button", "button button-outline", "Clear filters");
      reset.type = "button";
      reset.addEventListener("click", resetFilters);
      empty.append(reset);
      list.append(empty);
    } else {
      const fragment = document.createDocumentFragment();
      for (const item of results.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE)) fragment.append(lineCard(item));
      list.append(fragment);
    }
    $("pagination").hidden = pages <= 1;
    $("page-label").textContent = pages ? "Page " + (state.page + 1) + " of " + number(pages) : "";
    $("prev-page").disabled = state.page === 0;
    $("next-page").disabled = state.page >= pages - 1;
  }

  function openImport() {
    selectedFiles = [];
    candidate = null;
    previewVersion++;
    $("file-input").value = "";
    $("encoding").value = "auto";
    $("import-mode").value = "replace";
    $("import-mode").querySelector('[value="merge"]').disabled = !!state.collection.sample;
    setPreview("Select files to validate the records.", "");
    $("import-dialog").showModal();
  }

  function setPreview(message, type) {
    $("import-preview").textContent = message;
    $("import-preview").className = "import-preview" + (type ? " " + type : "");
    $("confirm-import").disabled = !candidate || committing;
  }

  async function previewFiles() {
    const version = ++previewVersion;
    candidate = null;
    if (!selectedFiles.length) { setPreview("Select files to validate the records.", ""); return; }
    setPreview("Reading files…", "");
    try {
      let incoming = [];
      const encodings = [];
      for (const file of selectedFiles) {
        const extension = file.name.split(".").pop().toLowerCase();
        if (!["json", "csv", "tsv"].includes(extension)) throw new Error(file.name + " is not a JSON, CSV or TSV file.");
        try {
          const decoded = core.decodeBytes(await file.arrayBuffer(), $("encoding").value);
          const records = core.parseFile(decoded.text, extension);
          for (const record of records) incoming.push(record);
          encodings.push(decoded.encoding);
        } catch (error) {
          throw new Error(file.name + " · " + error.message);
        }
      }
      const merging = $("import-mode").value === "merge" && !state.collection.sample;
      const entries = core.orderEntries(core.mergeEntries(merging ? state.collection.entries : [], incoming));
      const name = merging ? state.collection.name : selectedFiles.length === 1
        ? selectedFiles[0].name.replace(/\.[^.]+$/, "") : "Imported collection";
      const missingJa = entries.filter(record => !core.hasText(record.ja)).length;
      const missingEn = entries.filter(record => !core.hasText(record.en)).length;
      if (version !== previewVersion) return;
      candidate = { version: 1, name: name || "Imported collection", sample: false, entries };
      const fileNames = selectedFiles.map(file => file.name).join(", ");
      setPreview(
        fileNames + "\n" + number(entries.length) + " unique lines · " + unique(encodings).join(", ") +
        "\n" + number(missingJa) + " missing Japanese · " + number(missingEn) + " missing English" +
        (!merging && !state.collection.sample ? "\nThis replaces the current collection." : ""),
        "ready"
      );
    } catch (error) {
      if (version !== previewVersion) return;
      setPreview(error.message, "error");
    }
  }

  function chooseFiles(files) {
    selectedFiles = Array.from(files);
    previewFiles();
  }

  async function commitImport(event) {
    event.preventDefault();
    if (!candidate || committing) return;
    committing = true;
    $("confirm-import").disabled = true;
    const collection = candidate;
    const saved = await writeStored(collection);
    state.collection = collection;
    state.storage = saved ? "saved" : "session";
    committing = false;
    $("import-dialog").close();
    renderCollection();
    toast(saved ? "Collection imported and saved locally" : "Imported for this session. Export to keep a copy.");
  }

  function exportCollection() {
    const blob = new Blob([JSON.stringify(state.collection, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = element("a");
    link.href = url;
    link.download = (state.collection.name.replace(/[^\p{L}\p{N}_-]+/gu, "-") || "dialogue") + ".json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function restoreDemo() {
    if (!confirm("Restore the fictional sample? The current collection will be removed from local storage. Export it first if you want to keep it.")) return;
    const saved = await writeStored(demo);
    state.collection = demo;
    state.storage = "sample";
    renderCollection();
    toast(saved ? "Sample restored" : "Sample restored for this session. Saved data could not be updated.");
  }

  function bindEvents() {
    $("open-import").addEventListener("click", openImport);
    $("notice-import").addEventListener("click", openImport);
    $("close-import").addEventListener("click", () => { if (!committing) $("import-dialog").close(); });
    $("cancel-import").addEventListener("click", () => { if (!committing) $("import-dialog").close(); });
    $("import-dialog").addEventListener("cancel", event => { if (committing) event.preventDefault(); });
    $("import-dialog").addEventListener("close", () => { previewVersion++; candidate = null; selectedFiles = []; });
    $("file-input").addEventListener("change", event => {
      chooseFiles(event.target.files);
      event.target.value = "";
    });
    $("encoding").addEventListener("change", previewFiles);
    $("import-mode").addEventListener("change", previewFiles);
    const drop = $("drop-zone");
    drop.addEventListener("click", () => $("file-input").click());
    drop.addEventListener("dragover", event => { event.preventDefault(); drop.classList.add("dragging"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("dragging"));
    drop.addEventListener("drop", event => {
      event.preventDefault(); drop.classList.remove("dragging");
      if (!committing) chooseFiles(event.dataTransfer.files);
    });
    $("import-dialog").addEventListener("dragover", event => event.preventDefault());
    $("import-dialog").addEventListener("drop", event => event.preventDefault());
    $("import-form").addEventListener("submit", commitImport);
    $("export-data").addEventListener("click", exportCollection);
    $("restore-demo").addEventListener("click", restoreDemo);
    $("reset-filters").addEventListener("click", resetFilters);
    $("mobile-filter-toggle").addEventListener("click", () => {
      const open = document.querySelector(".sidebar").classList.toggle("is-open");
      $("mobile-filter-toggle").setAttribute("aria-expanded", String(open));
    });
    $("chapter-filter").addEventListener("change", event => {
      state.chapter = event.target.value; state.scene = ""; state.speaker = ""; state.page = 0;
      renderSidebar(); renderResults();
    });
    $("speaker-filter").addEventListener("change", event => {
      state.speaker = event.target.value; state.page = 0; renderResults();
    });
    $("coverage-filter").addEventListener("change", event => {
      state.coverage = event.target.value; state.page = 0; renderResults();
    });
    $("search").addEventListener("input", event => {
      state.query = event.target.value; state.page = 0;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderResults, 120);
    });
    document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => {
      state.view = button.dataset.view;
      document.querySelectorAll("[data-view]").forEach(item => item.setAttribute("aria-pressed", String(item === button)));
      renderResults();
    }));
    function changePage(delta) {
      state.page += delta;
      renderResults();
      document.querySelector(".results").scrollIntoView({ block: "start" });
    }
    $("prev-page").addEventListener("click", () => changePage(-1));
    $("next-page").addEventListener("click", () => changePage(1));
    document.addEventListener("keydown", event => {
      if (event.key === "/" && !$("import-dialog").open && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName) && !document.activeElement.isContentEditable) {
        event.preventDefault(); $("search").focus();
      }
    });
  }

  async function start() {
    try {
      const stored = await readStored();
      if (stored && stored.version === 1 && Array.isArray(stored.entries) && !stored.sample) {
        const entries = core.parseFile(JSON.stringify(stored.entries), "json");
        state.collection = { version: 1, name: String(stored.name || "Imported collection"), sample: false, entries };
        state.storage = "saved";
      }
    } catch (_) {
      state.storage = "sample";
    }
    renderCollection();
    bindEvents();
  }
  start();
})();
