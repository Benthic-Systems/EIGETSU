/* Browser dialogue viewer for the Fate/Samurai Remnant text container.
   Loads the user's own game file through a worker, keeps everything on this
   device and renders a virtualized, multilingual result list. */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const OVERSCAN = 3;
  const ESTIMATED_ROW = 150;
  const PREFERENCES = {
    theme: "eigetsu-dialogue-theme",
    languages: "eigetsu-dialogue-languages",
    coverage: "eigetsu-dialogue-coverage",
    technical: "eigetsu-dialogue-technical",
    remember: "eigetsu-dialogue-remember",
    hosted: "eigetsu-dialogue-hosted-base",
    mode: "eigetsu-dialogue-mode",
    readerLanguage: "eigetsu-dialogue-reader-language"
  };
  const LABELS = {
    ja: "Japanese · 原文", en: "English", ko: "Korean",
    "zh-Hans": "Chinese · Simplified", "zh-Hant": "Chinese · Traditional"
  };
  const state = {
    ids: [], groupStarts: [], lineNumbers: [], eventIds: [], texts: [[], [], [], [], []], keys: [], languages: [],
    enabled: [true, true, false, false, false], coverage: "", query: "",
    filtered: [], searchMs: null, tech: false, chapter: "", sourceSize: 0, sourceName: "",
    groupFilter: "", languageFilter: "", sort: "resource", provisional: new Map(), lastLineId: null, mode: "research", readerLanguage: 1
  };

  // ---- Preferences -------------------------------------------------------
  function readPreference(key) {
    try { return globalThis.localStorage ? localStorage.getItem(key) : null; } catch { return null; }
  }
  function writePreference(key, value) {
    try { if (globalThis.localStorage) localStorage.setItem(key, value); } catch { /* storage may be blocked */ }
  }
  function savedLanguages() {
    const raw = readPreference(PREFERENCES.languages);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length === 5 && parsed.every(value => typeof value === "boolean") && parsed.some(Boolean) ? parsed : null;
    } catch { return null; }
  }
  function savedTheme() {
    const value = readPreference(PREFERENCES.theme);
    return ["system", "light", "dark"].includes(value) ? value : "system";
  }
  function applyTheme(preference) {
    const root = document.documentElement;
    // A page can pin its identity (the EIGETSU website is always dark), so a
    // saved preference or a light system theme never overrides it.
    if (root && root.dataset && root.dataset.themeFixed) return;
    const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
    const dark = preference === "dark" || (preference === "system" && !!media && media.matches);
    if (root) {
      root.setAttribute("data-theme", dark ? "dark" : "light");
      root.setAttribute("data-theme-preference", preference);
    }
    const select = $("theme-select");
    if (select) select.value = preference;
  }

  // ---- Story / Reader / Research modes ----------------------------------
  // The modes share one loaded container and one result list: Story navigates
  // the derived groupings, Reader reads one language at a time, Research
  // searches and inspects the container and its evidence. No mode ever claims
  // more than is verified.
  const MODES = ["story", "reader", "research"];
  const MODE_NOTES = {
    story: "Navigate the derived groupings - provisional unless a verified mapping is loaded.",
    reader: "One language at a time; reveal a line's translation on hover or tap.",
    research: "The complete multilingual viewer: search, filters, statistics and identifiers."
  };
  let storyEntries = null;
  const outlineButtons = new Map();

  function setMode(mode, options) {
    if (!MODES.includes(mode)) mode = "research";
    const previous = state.mode;
    state.mode = mode;
    document.documentElement.dataset.mode = mode;
    for (const name of MODES) {
      const tab = $("mode-tab-" + name);
      if (!tab) continue;
      const active = name === mode;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    const note = $("mode-note");
    if (note) note.textContent = MODE_NOTES[mode];
    if (!options || options.persist !== false) writePreference(PREFERENCES.mode, mode);
    setSourceLabel(!!(hosted && hosted.manifest));
    if (mode === "story") syncStorySelection();
    // Reader rows and research rows have different heights: re-measure.
    if (previous !== mode) {
      metricReset(state.filtered.length);
      renderWindow();
      setSourceLabel(!!hosted.manifest);
      saveReadingState();
    }
  }

  // One pass over the loaded lines gives every navigable association and the
  // unclassified remainder their counts.
  function associationCounts() {
    const counts = new Map();
    let unclassified = 0;
    for (let i = 0; i < state.ids.length; i++) {
      const navigable = navigableAssociations(i);
      if (!navigable.length) { unclassified++; continue; }
      const keys = new Set(navigable.map(a => a.kind + ":" + a.id));
      for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return { counts, unclassified };
  }

  // The grouping model behind both the chapter select and the story outline:
  // verified chapters, candidates, provisional event prefixes and the rest.
  function chapterEntries() {
    const entries = {
      all: { value: "", label: "All lines", count: state.ids.length, note: "All indexed lines, in original resource order." },
      chapters: [], candidates: [], provisional: [], unclassified: null
    };
    if (!state.ids.length) return entries;
    const { counts, unclassified } = associationCounts();
    for (const major of [...state.provisional.keys()].sort(compareEventIds)) {
      entries.provisional.push({
        value: "provisional:" + major, label: major, count: state.provisional.get(major),
        note: "Provisional event grouping from event-ID prefixes - not a verified chapter."
      });
    }
    if (state.provisional.size || associations.mapping) {
      entries.unclassified = {
        value: "unclassified", label: "Unclassified", count: unclassified,
        note: "Lines without a verified or candidate association."
      };
    }
    if (associations.mapping) {
      const seen = new Set();
      for (const association of associations.mapping.associations) {
        if (!NAVIGATION_KINDS.includes(association.kind)) continue;
        const verified = association.status === "verified" && association.label;
        const candidate = association.status === "strongly-supported";
        if (!verified && !candidate) continue;
        const key = association.kind + ":" + association.id;
        if (seen.has(key)) continue;
        seen.add(key);
        const entry = {
          value: key, label: verified ? association.label : association.id + " (candidate)",
          count: counts.get(key) || 0,
          note: verified ? "Verified chapter from the association mapping." : "Candidate chapter - strongly supported, not verified."
        };
        (verified ? entries.chapters : entries.candidates).push(entry);
      }
    }
    return entries;
  }

  function updateStoryHeading(value) {
    if (!storyEntries) return;
    const list = [storyEntries.all, ...storyEntries.chapters, ...storyEntries.candidates,
      ...storyEntries.provisional, ...(storyEntries.unclassified ? [storyEntries.unclassified] : [])];
    const entry = list.find(item => item.value === value) || storyEntries.all;
    const title = $("story-title"), count = $("story-count"), note = $("story-note");
    if (title) title.textContent = entry.label;
    if (count) count.textContent = number(entry.count);
    if (note) note.textContent = entry.note;
  }

  function syncStorySelection() {
    for (const [value, button] of outlineButtons) {
      if (button) button.setAttribute("aria-pressed", String(value === state.chapter));
    }
    updateStoryHeading(state.chapter);
  }

  function selectStory(value) {
    state.chapter = value;
    const select = $("chapter-filter");
    if (select) select.value = value;
    syncStorySelection();
    applyFilters();
  }

  function renderStoryOutline(entries) {
    storyEntries = entries || chapterEntries();
    const root = $("story-outline");
    outlineButtons.clear();
    if (!root) { updateStoryHeading(state.chapter); return; }
    root.replaceChildren();
    if (!state.ids.length) {
      root.append(element("p", "field-note", "Open your game folder to build the story outline from the loaded container."));
      updateStoryHeading(state.chapter);
      return;
    }
    const addSection = (title, note, list) => {
      if (!list || !list.length) return;
      const section = element("section", "outline-section");
      section.append(element("div", "section-kicker", title));
      if (note) section.append(element("p", "field-note", note));
      for (const entry of list) {
        const button = element("button", "outline-entry");
        button.type = "button";
        button.dataset.value = entry.value;
        button.setAttribute("aria-pressed", String(state.chapter === entry.value));
        button.append(element("span", "outline-label", entry.label), element("span", "outline-count", number(entry.count)));
        button.addEventListener("click", () => selectStory(entry.value));
        outlineButtons.set(entry.value, button);
        section.append(button);
      }
      root.append(section);
    };
    addSection("All lines", null, [storyEntries.all]);
    addSection("Chapters", "Verified chapters from the loaded association mapping.", storyEntries.chapters);
    addSection("Candidates", "Strongly supported, not verified.", storyEntries.candidates);
    addSection("Provisional event groupings", "Derived from event-ID prefixes - not verified chapters.", storyEntries.provisional);
    addSection("Unclassified", "Lines without a verified or candidate association.", storyEntries.unclassified ? [storyEntries.unclassified] : []);
    updateStoryHeading(state.chapter);
  }

  // ---- Reader mode (preliminary) -----------------------------------------
  // One primary language at a time; a line's translation is revealed on
  // hover of its control or by tapping it. The final reading layout is a
  // separate design brief.
  const LANGUAGE_ORDER = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];
  const LANGUAGE_SHORT = { ja: "日本語", en: "English", ko: "한국어", "zh-Hans": "简体中文", "zh-Hant": "繁體中文" };
  const revealedTranslations = new Set();

  function readerPrimary() {
    const value = state.readerLanguage;
    return Number.isInteger(value) && value >= 0 && value < LANGUAGE_ORDER.length ? value : 1;
  }

  function translationFor(index, primary) {
    // English first, then Japanese, then any other language - never the primary.
    const order = [1, 0, 2, 3, 4].filter(language => language !== primary);
    for (const language of order) {
      const text = (state.texts[language] && state.texts[language][index]) || "";
      if (!isPlaceholderText(text)) return { language, text };
    }
    return null;
  }

  function renderReaderRow(index) {
    const primary = readerPrimary();
    const card = element("article", "reader-line virtual-row");
    const text = (state.texts[primary] && state.texts[primary][index]) || "";
    const line = element("p", "reader-primary" + (primary === 0 ? " ja" : ""));
    highlight(line, text || "(no text in this language)", searchQuery());
    card.append(line);
    const translation = translationFor(index, primary);
    if (!translation) return card;
    const open = revealedTranslations.has(index);
    if (open) card.classList.add("revealed");
    const control = element("button", "reader-reveal");
    control.type = "button";
    let expanded = open;
    control.setAttribute("aria-expanded", String(expanded));
    const label = () => (expanded ? "Hide " : "Show ") + LANGUAGE_SHORT[LANGUAGE_ORDER[translation.language]];
    control.textContent = label();
    const secondary = element("div", "reader-secondary" + (translation.language === 0 ? " ja" : ""), translation.text);
    control.addEventListener("click", () => {
      const next = !expanded;
      expanded = next;
      control.setAttribute("aria-expanded", String(next));
      control.textContent = label();
      card.classList.toggle("revealed", next);
      if (next) revealedTranslations.add(index); else revealedTranslations.delete(index);
      // The row height changed: keep the virtual index accurate. The Fenwick
      // tree is indexed by filtered position, not by source-line index.
      const height = card.offsetHeight || 0;
      const position = state.filtered.indexOf(index);
      if (height > 0 && position >= 0) metricSet(position, height);
      const spacer = $("virtual-spacer");
      if (spacer) spacer.style.height = metricPrefix(metrics.count) + "px";
    });
    card.append(control, secondary);
    return card;
  }

  // ---- Worker ------------------------------------------------------------
  // A new load terminates the previous worker, so an in-flight parse is
  // cancelled and no stale "done" message can overwrite newer results.
  let worker = null;
  function startWorker() {
    if (worker) worker.terminate();
    let current;
    try {
      current = new Worker("fatesr-worker.js");
    } catch (error) {
      $("progress").hidden = true;
      toast("Worker could not start: " + (error && error.message ? error.message : error));
      return null;
    }
    worker = current;
    // Messages from an older, terminated worker are ignored.
    current.addEventListener("message", event => {
      if (worker !== current) return;
      const data = event.data || {};
      if (data.type === "progress") {
        $("progress-fill").style.width = Math.round((data.read / data.total) * 100) + "%";
      } else if (data.type === "done") {
        Object.assign(state, {
          ids: data.ids, groupStarts: data.groupStarts, lineNumbers: data.lineNumbers, eventIds: data.eventIds,
          texts: data.texts, keys: data.keys, languages: data.languages
        });
        $("progress").hidden = true;
        renderStats(data.stats, data.timings);
        rebuildProvisional();
        applyFilters();
        if ($("drop-zone")) $("drop-zone").hidden = true; // the source area collapses after loading
        toast("Loaded " + number(data.stats.lines) + " lines from " + number(data.stats.entries) + " resources");
      } else if (data.type === "error") {
        $("progress").hidden = true;
        toast("Could not read the container: " + data.message);
      }
    });
    current.addEventListener("error", event => {
      if (worker !== current) return;
      $("progress").hidden = true;
      toast("Worker error: " + (event.message || "the worker could not start"));
    });
    return current;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const number = value => Number(value).toLocaleString("en-US");

  let toastTimer = null;
  function toast(message) {
    const node = $("toast");
    node.textContent = message;
    node.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove("visible"), 3200);
  }

  function loadFile(file, path) {
    if (!file) return;
    // A different container invalidates any loaded association mapping.
    if (associations.mapping && (file.size !== state.sourceSize || file.name !== state.sourceName)) applyAssociations(null);
    if (hosted.manifest) clearHosted();
    state.sourceSize = file.size;
    state.sourceName = file.name;
    $("progress").hidden = false;
    $("progress-fill").style.width = "0%";
    $("source-name").textContent = path || file.name;
    $("source-size").textContent = (file.size / 1048576).toFixed(1) + " MB · read locally";
    if (startWorker()) worker.postMessage({ type: "load", file });
  }

  function renderStats(stats, timings) {
    $("stats").hidden = false;
    $("stat-resources").textContent = number(stats.entries);
    $("stat-tables").textContent = number(stats.tables);
    $("stat-groups").textContent = number(stats.fiveMemberGroups) + " × 5 languages";
    $("stat-lines").textContent = number(stats.lines);
    $("stat-events").textContent = number(stats.eventLinesJaOrEn) + " paired (" + number(stats.distinctEvents) + " ids)";
    $("stat-untranslated").textContent = number(countUntranslated());
    $("stat-load").textContent = Math.round(timings.totalMs) + " ms";
    $("stat-read").textContent = (stats.bytesRead / 1048576).toFixed(1) + " MB in " + stats.reads + " reads";
    updateMemory();
  }

  function updateMemory() {
    const memory = performance.memory;
    $("stat-memory").textContent = memory ? (memory.usedJSHeapSize / 1048576).toFixed(0) + " MB heap" : "not exposed by this browser";
  }

  // Same placeholder rule as the parser: empty or a bare number.
  function isPlaceholderText(text) {
    const trimmed = (text || "").trim();
    return trimmed.length === 0 || /^\d+$/.test(trimmed);
  }

  function countUntranslated() {
    let count = 0;
    const ja = state.texts[0], en = state.texts[1];
    for (let i = 0; i < ja.length; i++) if (!isPlaceholderText(ja[i]) && isPlaceholderText(en[i])) count++;
    return count;
  }

  // ---- Chapter associations (optional, local) ----------------------------
  // A mapping file (Workstream C schema) is evidence-graded: only associations
  // that are verified AND carry a label become chapter navigation. Everything
  // else stays reachable under Unclassified; no chapter name is ever invented.
  const associations = { mapping: null, byLine: new Map() };
  const ASSOCIATION_KINDS = ["conversation", "scene", "chapter", "route", "category", "speaker"];
  const ASSOCIATION_STATUSES = ["verified", "strongly-supported", "hypothesis", "unknown"];
  const NAVIGATION_KINDS = ["chapter", "route", "category"];

  function readAssociations(value, containerSize, containerName) {
    if (!value || typeof value !== "object" || value.schemaVersion !== 1) return null;
    const source = value.source;
    if (!source || !Array.isArray(source.dialogueGroup) || !source.dialogueGroup.length ||
        !source.dialogueGroup.every(Number.isSafeInteger)) return null;
    // A mapping must declare the container it belongs to: an identity-less or
    // mismatched file could otherwise label another container's lines.
    if (containerSize) {
      if (!Number.isSafeInteger(source.containerBytes) || source.containerBytes !== containerSize) return null;
      if (typeof source.container !== "string" || !source.container.length) return null;
      if (containerName && source.container.split("/").pop() !== containerName.split("/").pop()) return null;
    }
    const list = [];
    for (const item of Array.isArray(value.associations) ? value.associations : []) {
      if (!item || !ASSOCIATION_KINDS.includes(item.kind) || !ASSOCIATION_STATUSES.includes(item.status)) continue;
      const rows = item.rows;
      if (!Array.isArray(rows) || rows.length !== 2 || !rows.every(Number.isSafeInteger) || rows[0] < 0 || rows[1] < rows[0]) continue;
      list.push({
        kind: item.kind, id: typeof item.id === "string" ? item.id : String(item.id || ""),
        label: typeof item.label === "string" && item.label.length ? item.label : null,
        status: item.status, from: rows[0], to: rows[1],
        evidence: Array.isArray(item.evidence) ? item.evidence.filter(text => typeof text === "string").slice(0, 8) : []
      });
    }
    return {
      base: source.dialogueGroup[0],
      containerBytes: Number.isSafeInteger(source.containerBytes) ? source.containerBytes : null,
      associations: list
    };
  }

  // Applies a mapping only when every row range exists in the loaded group;
  // otherwise the whole file is discarded, never partially applied.
  function applyAssociations(mapping) {
    let maxRow = -1;
    if (mapping) {
      for (let i = 0; i < state.ids.length; i++) {
        if (state.groupStarts[i] === mapping.base) maxRow = Math.max(maxRow, state.lineNumbers[i]);
      }
      // Ranges may reach past rows this view filters out (placeholders); they
      // are clamped below, not discarded. A range starting past the group is junk.
      if (maxRow < 0 || mapping.associations.some(a => a.from > maxRow)) mapping = null;
    }
    associations.mapping = mapping;
    associations.byLine = new Map();
    if (mapping) {
      for (const association of mapping.associations) {
        for (let row = association.from; row <= Math.min(association.to, maxRow); row++) {
          const key = mapping.base + ":" + row;
          const list = associations.byLine.get(key) || [];
          list.push(association);
          associations.byLine.set(key, list);
        }
      }
    }
    refreshChapterOptions();
    applyFilters();
    const status = $("mapping-status");
    if (status) {
      status.hidden = !mapping;
      if (mapping) {
        const verified = mapping.associations.filter(a => a.status === "verified" && a.label && NAVIGATION_KINDS.includes(a.kind)).length;
        status.textContent = mapping.associations.length + " associations · " + verified +
          " verified chapter labels · everything else stays Unclassified";
      }
    }
    return !!mapping;
  }

  function lineAssociations(index) {
    if (!associations.mapping) return [];
    return associations.byLine.get(state.groupStarts[index] + ":" + state.lineNumbers[index]) || [];
  }

  function navigableAssociations(index) {
    return lineAssociations(index).filter(a => NAVIGATION_KINDS.includes(a.kind) &&
      (a.status === "verified" ? !!a.label : a.status === "strongly-supported"));
  }

  // Provisional groupings come straight from the loaded container: the
  // numeric prefix of each attached event ID. They are navigation aids, not
  // chapters, so they never make a line "classified".
  function majorOf(eventId) {
    const match = eventId && eventId.match(/^([A-Z]+\d+)_/);
    return match ? match[1] : null;
  }

  function rebuildProvisional() {
    state.provisional = new Map();
    for (const eventId of state.eventIds) {
      const major = majorOf(eventId);
      if (major) state.provisional.set(major, (state.provisional.get(major) || 0) + 1);
    }
    refreshChapterOptions();
  }

  function matchesChapter(index) {
    if (state.chapter.startsWith("provisional:")) {
      return majorOf(state.eventIds[index]) === state.chapter.slice("provisional:".length);
    }
    const navigable = navigableAssociations(index);
    if (state.chapter === "unclassified") return navigable.length === 0;
    return navigable.some(a => a.kind + ":" + a.id === state.chapter);
  }

  function refreshChapterOptions() {
    const select = $("chapter-filter");
    const entries = chapterEntries();
    if (select) {
      const current = state.chapter;
      select.replaceChildren();
      const allLines = element("option", null, "All lines");
      allLines.value = "";
      select.append(allLines);
      // Provisional event groupings and mapped chapters live in separate
      // groups so they can never be mistaken for each other.
      if (entries.provisional.length) {
        const provisional = element("optgroup");
        provisional.label = "Provisional event groupings (event-ID prefixes)";
        for (const entry of entries.provisional) {
          const option = element("option", null, entry.label + " · " + entry.count + (entry.count === 1 ? " line" : " lines"));
          option.value = entry.value;
          provisional.append(option);
        }
        select.append(provisional);
      }
      if (entries.unclassified) {
        const unclassified = element("option", null, "Unclassified");
        unclassified.value = "unclassified";
        select.append(unclassified);
      }
      if (entries.chapters.length || entries.candidates.length) {
        const chapters = element("optgroup");
        chapters.label = "Chapters from the association mapping";
        for (const entry of entries.chapters.concat(entries.candidates)) {
          const option = element("option", null, entry.label);
          option.value = entry.value;
          chapters.append(option);
        }
        select.append(chapters);
      }
      // Options live inside optgroups, so the selection is checked against the
      // flattened values before it is restored.
      const values = [];
      for (const child of select.children) {
        if (child.children && child.children.length) {
          // children is an HTMLCollection in a real DOM: iterate, never .map.
          for (const option of child.children) values.push(option.value);
        } else values.push(child.value);
      }
      select.value = current && values.includes(current) ? current : "";
      state.chapter = select.value;
    }
    renderStoryOutline(entries);
  }

  function associationFields(index) {
    if (!associations.mapping) return [];
    const list = lineAssociations(index);
    const fields = [];
    const verified = list.filter(a => a.status === "verified" && a.label);
    const chapters = verified.filter(a => NAVIGATION_KINDS.includes(a.kind));
    const context = verified.filter(a => !NAVIGATION_KINDS.includes(a.kind));
    const candidates = list.filter(a => a.status === "strongly-supported");
    const raw = list.filter(a => a.status !== "strongly-supported" && (!a.label || a.status === "hypothesis" || a.status === "unknown"));
    fields.push(["Chapter", chapters.length ? chapters.map(a => a.label).join(", ") : "Unclassified"]);
    if (context.length) fields.push(["Verified context", context.slice(0, 3).map(a => a.label + " · " + a.kind).join("; ")]);
    if (candidates.length) fields.push(["Candidates", candidates.slice(0, 3).map(a => a.id + " · " + a.kind + " (strongly supported)").join("; ")]);
    if (raw.length) fields.push(["Unverified associations", raw.slice(0, 3).map(a => a.id + " · " + a.kind + " (" + a.status + ")").join("; ")]);
    return fields;
  }

  async function loadAssociations(file) {
    if (!file) return;
    try {
      const mapping = readAssociations(JSON.parse(await file.text()), state.sourceSize, state.sourceName);
      if (!mapping || !applyAssociations(mapping)) { toast("That file is not a valid, current association mapping."); return; }
      toast("Loaded " + mapping.associations.length + " associations");
    } catch (error) {
      toast("Could not read the associations: " + (error && error.message ? error.message : error));
    }
  }

  // ---- Hosted dialogue ---------------------------------------------------
  // A public read-only dataset from the EIGETSU-DATA API: no game files, no
  // uploads, anonymous GET requests only, and dialogue text is never stored.
  // The local folder stays available for future audio and asset integration.
  const hosted = { manifest: null, requests: 0, bytes: 0, hashesVerified: false, droppedLanguages: [], shardsLoaded: 0, shardsTotal: 0, complete: true };

  const hostedApi = () => globalThis.DialogueHosted || null;

  function hostedStatus(message) {
    const node = $("hosted-status");
    if (node) node.textContent = message;
  }

  // The published website points at its demo API with a relative address, so
  // a base without a scheme is resolved against the page before use.
  function resolveHostedBase(value) {
    const raw = String(value || "").trim();
    if (!raw || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return raw;
    if (!/^(\.?\/|\/)/.test(raw)) return raw;
    const page = globalThis.location && globalThis.location.href ? globalThis.location.href : "http://localhost/";
    try { return new URL(raw, page).href; } catch { return raw; }
  }

  function prefillHostedBase() {
    const field = $("hosted-base");
    if (!field) return;
    let value = readPreference(PREFERENCES.hosted) || "";
    // The published website points at its synthetic demo API by default.
    if (!value && typeof globalThis.EIGETSU_HOSTED_BASE === "string") value = globalThis.EIGETSU_HOSTED_BASE;
    try {
      const param = new URL(globalThis.location ? globalThis.location.href : "http://localhost/").searchParams.get("api");
      if (param) value = param;
    } catch { /* an unparsable location is ignored */ }
    field.value = resolveHostedBase(value);
  }

  function setSourceLabel(isHosted) {
    const eyebrow = $("source-eyebrow");
    const title = $("source-title");
    // The eyebrow keeps its decorative dot; only the trailing text changes.
    if (eyebrow && eyebrow.lastChild && typeof eyebrow.lastChild.textContent === "string") {
      const mode = { story: "Story", reader: "Reader", research: "Research" }[state.mode] || "Research";
      eyebrow.lastChild.textContent = " " + mode + " Mode · " + (isHosted ? "Hosted source" : "Local source");
    }
    if (title) title.textContent = isHosted ? "Dialogue from the hosted dataset" : "Dialogue from the game folder";
  }

  function clearHosted() {
    hosted.manifest = null;
    hosted.requests = 0;
    hosted.bytes = 0;
    hosted.hashesVerified = false;
    hosted.droppedLanguages = [];
    hosted.shardsLoaded = 0;
    hosted.shardsTotal = 0;
    hosted.complete = true;
    setSourceLabel(false);
    hostedStatus("No hosted dataset loaded.");
  }

  // Hosted associations are keyed by group:line, exactly like the local
  // mapping, so chapter navigation, coverage and details share one path.
  // Nothing unverified is promoted: the existing UI marks candidates and raw
  // statuses explicitly.
  function applyHostedAssociations(perLine) {
    const byLine = new Map();
    const distinct = new Map();
    (perLine || []).forEach((list, index) => {
      if (!list || !list.length) return;
      byLine.set(state.groupStarts[index] + ":" + state.lineNumbers[index], list);
      for (const association of list) {
        const key = association.kind + ":" + (association.id || association.label || "");
        if (!distinct.has(key)) distinct.set(key, association);
      }
    });
    associations.mapping = distinct.size ? { hosted: true, associations: [...distinct.values()] } : null;
    associations.byLine = byLine;
    refreshChapterOptions();
    applyFilters();
    const status = $("mapping-status");
    if (status) {
      status.hidden = !associations.mapping;
      if (associations.mapping) {
        const verified = [...distinct.values()].filter(a => a.status === "verified" && a.label && NAVIGATION_KINDS.includes(a.kind)).length;
        status.textContent = "Hosted metadata · " + distinct.size + " associations · " + verified +
          " verified chapter labels · everything else stays Unclassified";
      }
    }
  }

  // ---- Shared reading state ---------------------------------------------
  // One bounded record per dataset keeps the selected line, mode and filters
  // so future Story and Reader modes can hand off to Research Mode. Only
  // navigation metadata is stored - never dialogue text.
  const readerApi = () => globalThis.DialogueReaderState || null;

  function datasetIdentity() {
    return hosted.manifest ? { name: hosted.manifest.dataset, version: hosted.manifest.version } : null;
  }

  function saveReadingState() {
    const api = readerApi();
    const dataset = datasetIdentity();
    if (!api || !dataset) return;
    try {
      const languages = state.languages.filter((tag, index) => state.enabled[index]);
      api.save(globalThis.localStorage, {
        ...api.empty(dataset, state.mode),
        lineId: state.lastLineId || null,
        filters: { query: state.query, chapter: state.chapter, coverage: state.coverage, languages },
        progress: state.lastLineId ? { lineId: state.lastLineId, percent: 0, updated: new Date().toISOString() } : null
      });
    } catch { /* reading state must never break the viewer */ }
  }

  function chapterOptionValues() {
    const values = [];
    for (const child of $("chapter-filter").children) {
      if (child.children && child.children.length) for (const option of child.children) values.push(option.value);
      else values.push(child.value);
    }
    return values;
  }

  function restoreReadingState() {
    const api = readerApi();
    const dataset = datasetIdentity();
    if (!api || !dataset) return;
    let storage;
    try { storage = globalThis.localStorage; } catch { return; }
    const saved = api.load(storage, dataset);
    if (!saved) return;
    state.query = saved.filters.query;
    if ($("search")) $("search").value = saved.filters.query;
    state.coverage = saved.filters.coverage;
    if ($("coverage-filter")) $("coverage-filter").value = saved.filters.coverage;
    if (saved.filters.chapter && chapterOptionValues().includes(saved.filters.chapter)) {
      state.chapter = saved.filters.chapter;
      $("chapter-filter").value = saved.filters.chapter;
    }
    state.lastLineId = saved.lineId;
    applyFilters();
    // Bring the saved line back into view when the filters still show it.
    const index = saved.lineId ? state.ids.indexOf(saved.lineId) : -1;
    const position = index >= 0 ? state.filtered.indexOf(index) : -1;
    if (position >= 0) $("result-list").scrollTop = metricPrefix(position);
  }

  function renderHostedStats(started) {
    const manifest = hosted.manifest;
    if (!manifest) return;
    const set = (id, value) => { const node = $(id); if (node) node.textContent = value; };
    if ($("stats")) $("stats").hidden = false;
    let paired = 0;
    for (let i = 0; i < state.ids.length; i++) {
      if ((state.texts[0][i] || "").trim() || (state.texts[1][i] || "").trim()) paired++;
    }
    set("stat-resources", hosted.shardsLoaded + " of " + manifest.shards.length + " shards");
    set("stat-tables", "hosted");
    set("stat-groups", number(new Set(state.groupStarts).size));
    set("stat-lines", number(state.ids.length));
    set("stat-events", number(paired) + " paired (" + number(new Set(state.eventIds.filter(Boolean)).size) + " ids)");
    set("stat-untranslated", number(countUntranslated()));
    set("stat-load", Math.round(performance.now() - started) + " ms");
    set("stat-read", (hosted.bytes / 1048576).toFixed(1) + " MB in " + hosted.requests + " requests");
    updateMemory();
  }

  async function loadHosted() {
    const api = hostedApi();
    if (!api) { toast("Hosted dialogue is unavailable: the client module did not load."); return; }
    const started = performance.now();
    // An optional group range streams only the shards covering it; global
    // search then honestly covers the loaded lines only.
    let range = null;
    const rangeField = $("hosted-groups") ? $("hosted-groups").value.trim() : "";
    if (rangeField) {
      const match = rangeField.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      const from = match ? Number(match[1]) : NaN;
      const to = match && match[2] ? Number(match[2]) : from;
      if (!match || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || to < from) {
        hostedStatus("Group range must be a number or from-to, for example 19436-19440.");
        return;
      }
      range = { from, to };
    }
    hostedStatus("Fetching the hosted dataset…");
    if ($("progress")) { $("progress").hidden = false; $("progress-fill").style.width = "10%"; }
    // A bounded wait: a hung API must not leave the viewer loading forever.
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 60000) : null;
    try {
      const result = await api.fetchDataset({
        baseUrl: $("hosted-base") ? resolveHostedBase($("hosted-base").value) : "",
        fetchImpl: globalThis.fetch ? globalThis.fetch.bind(globalThis) : null,
        verify: true,
        signal: controller ? controller.signal : undefined,
        groups: range,
        onShard: progress => hostedStatus("Reading shard " + (progress.index + 1) + " of " + progress.total + "…")
      });
      const lines = api.toViewerLines(result.records, result.manifest);
      // Hosted text replaces the current line set; a local folder mapping is
      // bound to a different container and must not leak onto it.
      associations.mapping = null;
      associations.byLine = new Map();
      state.ids = lines.ids;
      state.groupStarts = lines.groupStarts;
      state.lineNumbers = lines.lineNumbers;
      state.eventIds = lines.eventIds;
      state.texts = lines.texts;
      state.keys = lines.keys;
      state.languages = lines.languages;
      state.sourceSize = 0;
      state.sourceName = "";
      hosted.manifest = result.manifest;
      hosted.requests = result.requests;
      hosted.bytes = result.bytes;
      hosted.hashesVerified = result.hashesVerified;
      hosted.droppedLanguages = lines.droppedLanguages;
      hosted.shardsLoaded = result.shardsLoaded;
      hosted.shardsTotal = result.shardsTotal;
      hosted.complete = result.complete;
      setSourceLabel(true);
      if ($("source-name")) $("source-name").textContent = "Hosted · " + result.manifest.dataset;
      if ($("source-size")) $("source-size").textContent = result.manifest.version + " · " + result.records.length + " lines · read-only API";
      renderHostedStats(started);
      rebuildProvisional();
      // Container-bound mapping files use the same evidence-graded format as
      // the local viewer, so they take precedence over unbound inline metadata.
      let mapped = false;
      for (const item of result.mappings || []) {
        for (const container of result.manifest.containers || []) {
          const mapping = readAssociations(item.data, container.bytes, container.id);
          if (mapping && applyAssociations(mapping)) { mapped = true; break; }
        }
        if (mapped) break;
      }
      if (!mapped) applyHostedAssociations(lines.associations);
      restoreReadingState();
      if ($("drop-zone")) $("drop-zone").hidden = true;
      hostedStatus("Hosted dataset loaded · " + result.manifest.dataset + " " + result.manifest.version +
        " · " + result.records.length + " lines · " + result.shardsLoaded + " of " + result.shardsTotal + " shards" +
        (result.manifest.source && result.manifest.source.kind === "synthetic" ? " · synthetic demo data" : "") +
        (result.hashesVerified ? " · hashes verified" : " · hashes not verified (no SubtleCrypto)") +
        (lines.droppedLanguages.length ? " · languages not shown: " + lines.droppedLanguages.join(", ") : "") +
        (!result.complete ? " · group range " + range.from + "-" + range.to + " · search covers loaded lines only" : ""));
      toast("Loaded hosted dialogue");
    } catch (error) {
      const message = error && error.name === "AbortError"
        ? "the hosted API did not answer within 60 seconds"
        : error && error.message ? error.message : String(error);
      hostedStatus("Could not load the hosted dataset: " + message);
      toast("Hosted dialogue failed: " + message);
    } finally {
      if (timer) clearTimeout(timer);
      if ($("progress")) $("progress").hidden = true;
    }
  }

  // ---- Search ------------------------------------------------------------
  const searchQuery = () => (state.query.trim() ? state.query.trim().normalize("NFKC").toLowerCase() : "");

  // A group filter is a set of resource group start indices; invalid input
  // matches nothing instead of silently widening the filter.
  function groupFilterSet() {
    const raw = state.groupFilter.trim();
    if (!raw) return null;
    const values = new Set();
    for (const token of raw.split(/[,\s]+/).filter(Boolean)) {
      if (!/^\d+$/.test(token)) return new Set();
      values.add(Number(token));
    }
    return values;
  }

  // Natural order for identifiers such as TEV00_01_010: numeric runs compare
  // as numbers. Lines without an identifier sort after identified ones.
  function compareEventIds(a, b) {
    if (!a && !b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    return a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
  }

  function applyFilters() {
    const query = searchQuery();
    const eventQuery = state.query.trim().toUpperCase();
    const groups = groupFilterSet();
    const languageIndex = ["ja", "en", "ko", "zh-Hans", "zh-Hant"].indexOf(state.languageFilter);
    // A programmatic value the select cannot produce must match nothing.
    const languageUnknown = !!state.languageFilter && languageIndex < 0;
    revealedTranslations.clear();
    const started = performance.now();
    const filtered = [];
    const ja = state.texts[0], en = state.texts[1];
    for (let i = 0; i < state.ids.length; i++) {
      // The search box matches text in any language or an event ID prefix
      // (ADV006 selects every ADV006_* entry).
      if (query && !state.keys[i].includes(query) &&
          !(eventQuery && state.eventIds[i] && state.eventIds[i].toUpperCase().startsWith(eventQuery))) continue;
      if (groups && !groups.has(state.groupStarts[i])) continue;
      if (languageUnknown) continue;
      if (languageIndex >= 0 && isPlaceholderText(state.texts[languageIndex][i])) continue;
      const translated = !isPlaceholderText(en[i]);
      if (state.coverage === "untranslated" && (isPlaceholderText(ja[i]) || translated)) continue;
      if (state.coverage === "translated" && !translated) continue;
      if (state.chapter && !matchesChapter(i)) continue;
      filtered.push(i);
    }
    // Sorting is a display choice only: it never changes line text or which
    // lines match. Ties keep the original resource order.
    if (state.sort === "event") filtered.sort((a, b) => compareEventIds(state.eventIds[a], state.eventIds[b]) || a - b);
    state.filtered = filtered;
    state.searchMs = performance.now() - started;
    $("search-time").textContent = state.searchMs.toFixed(1) + " ms search";
    $("result-count").textContent = number(filtered.length);
    $("result-list").scrollTop = 0;
    metricReset(filtered.length);
    renderWindow();
  }

  // Normalizes like the search keys (NFKC then lowercase) while remembering
  // the original range of every produced character, so highlights are drawn
  // on the untouched original string. Combining marks stay with their base
  // character, so a half-width "ﾊﾞ" normalizes to "バ" as a whole, exactly as
  // the whole-string search key does.
  const COMBINING = /[\p{M}\uFF9E\uFF9F]/u;

  function normalizeWithMap(text) {
    let normalized = "";
    const spans = [];
    let at = 0;
    while (at < text.length) {
      const start = at;
      at += text.codePointAt(at) > 0xffff ? 2 : 1;
      while (at < text.length && COMBINING.test(String.fromCodePoint(text.codePointAt(at)))) {
        at += text.codePointAt(at) > 0xffff ? 2 : 1;
      }
      const piece = text.slice(start, at).normalize("NFKC").toLowerCase();
      for (let k = 0; k < piece.length; k++) spans.push([start, at]);
      normalized += piece;
    }
    return { normalized, spans };
  }

  function highlight(parent, text, query) {
    const needle = query ? query.normalize("NFKC").toLowerCase() : "";
    if (!needle) { parent.textContent = text; return; }
    const { normalized, spans } = normalizeWithMap(text);
    let last = 0;
    let at = 0;
    let found = normalized.indexOf(needle, at);
    while (found >= 0) {
      const start = spans[found][0];
      const end = spans[found + needle.length - 1][1];
      if (start > last) parent.append(document.createTextNode(text.slice(last, start)));
      parent.append(element("mark", null, text.slice(start, end)));
      last = end;
      at = found + needle.length;
      found = normalized.indexOf(needle, at);
    }
    parent.append(document.createTextNode(text.slice(last)));
  }

  // ---- Variable-height virtual list -------------------------------------
  // Row heights are measured after rendering and kept in a Fenwick tree, so
  // offsets, the item at a scroll position and the total height are all
  // O(log n). Unmeasured rows use an estimate.
  const metrics = { count: 0, values: [], tree: [] };

  function metricReset(count) {
    metrics.count = count;
    metrics.values = new Array(count).fill(ESTIMATED_ROW);
    metrics.tree = new Array(count + 1).fill(0);
    for (let i = 1; i <= count; i++) {
      metrics.tree[i] += metrics.values[i - 1];
      const parent = i + (i & -i);
      if (parent <= count) metrics.tree[parent] += metrics.tree[i];
    }
  }

  function metricSet(index, value) {
    if (index < 0 || index >= metrics.count || !(value > 0)) return false;
    const delta = value - metrics.values[index];
    if (!delta) return false;
    metrics.values[index] = value;
    for (let i = index + 1; i <= metrics.count; i += i & -i) metrics.tree[i] += delta;
    return true;
  }

  // Sum of the heights of the first index rows.
  function metricPrefix(index) {
    let sum = 0;
    for (let i = Math.min(index, metrics.count); i > 0; i -= i & -i) sum += metrics.tree[i];
    return sum;
  }

  // Index of the row containing a vertical offset.
  function metricIndexAt(offset) {
    if (!metrics.count) return 0;
    let position = 0, sum = 0;
    for (let step = 1 << Math.floor(Math.log2(metrics.count)); step > 0; step >>= 1) {
      if (position + step <= metrics.count && sum + metrics.tree[position + step] <= offset) {
        position += step;
        sum += metrics.tree[position];
      }
    }
    return Math.min(metrics.count - 1, position);
  }

  function renderWindow() {
    const scroller = $("result-list");
    const total = state.filtered.length;
    const spacer = $("virtual-spacer");
    const windowNode = $("virtual-window");
    if (!total) {
      spacer.style.height = "0px";
      windowNode.replaceChildren();
      $("empty-state").hidden = false;
      scroller.hidden = true;
      return;
    }
    scroller.hidden = false;
    $("empty-state").hidden = true;
    const scrollTop = scroller.scrollTop || 0;
    const first = Math.max(0, metricIndexAt(scrollTop) - OVERSCAN);
    const offset = metricPrefix(first);
    const viewport = scroller.clientHeight || 600;
    let last = first;
    while (last < total && metricPrefix(last) - offset < viewport + OVERSCAN * ESTIMATED_ROW) last++;
    if (last === first) last = first + 1;
    const fragment = document.createDocumentFragment();
    for (let i = first; i < last; i++) fragment.append(renderRow(state.filtered[i], i));
    windowNode.replaceChildren(fragment);
    windowNode.style.transform = "translateY(" + offset + "px)";
    // Measure what was rendered and correct the estimates.
    const rows = windowNode.children || [];
    for (let k = 0; k < rows.length; k++) {
      const height = rows[k].offsetHeight || 0;
      if (height > 0) metricSet(first + k, height);
    }
    spacer.style.height = metricPrefix(total) + "px";
  }

  // ---- Rows --------------------------------------------------------------
  function languageCell(index, languageIndex) {
    const cell = element("div", "language-cell " + (languageIndex === 0 ? "ja" : languageIndex === 1 ? "en" : "extra"));
    cell.append(element("span", "language-label", LABELS[state.languages[languageIndex]]));
    const text = element("p", "line-text");
    const value = (state.texts[languageIndex] && state.texts[languageIndex][index]) || "";
    if (value.trim()) highlight(text, value, state.query.trim());
    else { text.classList.add("missing"); text.textContent = "Untranslated placeholder"; }
    cell.append(text);
    return cell;
  }

  function renderRow(index, position) {
    if (state.mode === "reader") return renderReaderRow(index);
    const card = element("article", "line-card virtual-row");
    const header = element("div", "line-header");
    header.append(
      element("span", "line-number", "#" + String(position + 1).padStart(5, "0")),
      element("span", "line-speaker", "Group " + state.groupStarts[index])
    );
    if (state.tech) {
      header.append(
        element("span", "line-meta", state.eventIds[index] || "line " + state.lineNumbers[index]),
        element("span", "line-id", state.ids[index])
      );
    }
    const expand = element("button", "text-button expand-button", "Expand");
    expand.type = "button";
    expand.dataset.expand = String(index);
    expand.setAttribute("aria-label", "Expand line " + state.ids[index]);
    header.append(expand);
    const body = element("div", "line-body");
    for (let l = 0; l < state.languages.length; l++) if (state.enabled[l]) body.append(languageCell(index, l));
    card.append(header, body);
    return card;
  }

  function detailText(index) {
    const parts = ["ID: " + state.ids[index]];
    if (state.eventIds[index]) parts.push("Event: " + state.eventIds[index]);
    for (let l = 0; l < state.languages.length; l++) {
      if (!state.enabled[l]) continue;
      parts.push(LABELS[state.languages[l]] + ": " + state.texts[l][index]);
    }
    return parts.join("\n");
  }

  function fallbackCopy(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch (_) { /* the browser may block copying */ }
    area.remove();
    toast(copied ? "Line copied" : "Clipboard unavailable in this browser");
  }

  function copyDetail(index) {
    const text = detailText(index);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast("Line copied"), () => fallbackCopy(text));
    } else fallbackCopy(text);
  }

  // Raw identifiers live here, in an on-demand panel, not in the row itself.
  function openDetail(index) {
    const intro = $("detail-id");
    if (intro) intro.textContent = "Group " + state.groupStarts[index] + " · line " + state.lineNumbers[index];
    const tech = $("tech-list");
    if (tech) {
      tech.replaceChildren();
      const fields = [
        ["Line ID", state.ids[index]],
        ["Event ID", state.eventIds[index] || "none"],
        ["Group start", String(state.groupStarts[index])],
        ["Line in group", String(state.lineNumbers[index])]
      ];
      if (hosted.manifest) {
        fields.push(["Dataset", hosted.manifest.dataset + " " + hosted.manifest.version]);
        fields.push(["Dataset schema", hosted.manifest.schema]);
        if (!hosted.hashesVerified) fields.push(["Integrity", "shard hashes not verified by this browser"]);
      }
      for (const [label, value] of associationFields(index)) fields.push([label, value]);
      const major = majorOf(state.eventIds[index]);
      if (major) fields.push(["Provisional grouping", major + " · event-ID prefix, not a verified chapter"]);
      for (const [label, value] of fields) tech.append(element("dt", null, label), element("dd", null, value));
    }
    // Neighbors come from the original resource order, so a line is always
    // shown with its surroundings even when a search hides them.
    const neighbors = $("detail-neighbors");
    if (neighbors) {
      neighbors.replaceChildren();
      const span = 2;
      const from = Math.max(0, index - span), to = Math.min(state.ids.length - 1, index + span);
      for (let i = from; i <= to; i++) {
        const item = element("button", "neighbor" + (i === index ? " current" : ""));
        item.type = "button";
        item.dataset.neighbor = String(i);
        if (i === index) item.setAttribute("aria-current", "true");
        const sample = state.texts[0][i].trim() || state.texts[1][i].trim() || "";
        item.append(
          element("span", "neighbor-position", "Line " + (i + 1) + (state.eventIds[i] ? " · " + state.eventIds[i] : "")),
          element("span", "neighbor-text", sample ? (sample.length > 90 ? sample.slice(0, 90) + "…" : sample) : "No text")
        );
        neighbors.append(item);
      }
    }
    const body = $("detail-body");
    body.replaceChildren();
    for (let l = 0; l < state.languages.length; l++) if (state.enabled[l]) body.append(languageCell(index, l));
    const dialog = $("detail-dialog");
    $("detail-copy").onclick = () => copyDetail(index);
    state.lastLineId = state.ids[index];
    saveReadingState();
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
  }

  // ---- Game folder -------------------------------------------------------
  let folderStore = null;
  let savedFolder = null;
  let storageVersion = null;
  let connectAttempt = 0;

  const folderApi = () => globalThis.DialogueGameFolder || null;

  function folderStatus(message) {
    const node = $("folder-status");
    if (node) node.textContent = message;
  }

  function showRestore(index, note) {
    if (!$("restore-banner")) return;
    $("restore-banner").hidden = false;
    if ($("restore-title")) $("restore-title").textContent = "Saved game folder · " + index.folderName;
    if ($("restore-note")) $("restore-note").textContent = note;
  }

  function hideRestore() {
    if ($("restore-banner")) $("restore-banner").hidden = true;
  }

  async function initFolder() {
    const api = folderApi();
    if (!api) return;
    try {
      folderStore = api.openFolderStore();
      const saved = await folderStore.state();
      storageVersion = saved.revision;
      savedFolder = saved.saved;
      if (!savedFolder) return;
      if ($("forget-folder")) $("forget-folder").hidden = false;
      folderStatus("Saved folder: " + savedFolder.index.folderName);
      if (!savedFolder.dir) {
        folderStatus("Saved folder index found. Choose the game folder again to open it.");
        showRestore(savedFolder.index, "Choose the folder again to restore it - this browser did not keep the folder handle.");
        return;
      }
      // Query only: a permission request needs a user gesture, so startup
      // never prompts.
      const permission = await api.accessState(savedFolder.dir);
      if (permission === "granted") {
        folderStatus("Saved folder found. Reconnecting…");
        await reconnectFolder(true);
      } else if (permission === "prompt") {
        if ($("reconnect-folder")) $("reconnect-folder").hidden = false;
        folderStatus("Saved folder found. Reconnect to allow access.");
        showRestore(savedFolder.index, "The browser needs your permission again. Reconnect to restore the folder.");
      } else {
        if ($("reconnect-folder")) $("reconnect-folder").hidden = false;
        folderStatus("Saved folder access is blocked. Choose the game folder again.");
        showRestore(savedFolder.index, "Access is blocked. Choose the game folder again, or Forget the saved entry.");
      }
    } catch (error) {
      folderStatus("Folder persistence unavailable: " + (error && error.message ? error.message : error));
    }
  }

  async function saveFolder(handle, container) {
    if (!folderStore) return;
    if ($("folder-remember") && !$("folder-remember").checked) {
      folderStatus("The folder was opened but not remembered (Remember is off).");
      return;
    }
    const record = {
      version: 1, folderName: handle.name, containerPath: container.path,
      size: container.file.size, lastModified: container.file.lastModified
    };
    try {
      const result = await folderStore.save(record, handle, storageVersion);
      if (!result.ok) {
        storageVersion = result.revision;
        toast("Another tab changed the saved folder. Choose the folder again.");
        return;
      }
      storageVersion = result.revision;
      savedFolder = { index: record, dir: result.keptHandle ? handle : null };
      if ($("forget-folder")) $("forget-folder").hidden = false;
      folderStatus(result.keptHandle
        ? "Game folder remembered. Access may need confirmation after a refresh."
        : "Folder remembered for this session; this browser cannot keep folder access across refreshes.");
    } catch (error) {
      folderStatus("Could not save the folder: " + (error && error.message ? error.message : error));
    }
  }

  async function connectHandle(handle, { persist = true } = {}) {
    const api = folderApi();
    const attempt = ++connectAttempt;
    if ($("progress")) $("progress").hidden = false;
    folderStatus("Reading " + (handle.name || "the folder") + "…");
    try {
      const result = await api.discoverContainer(handle, {
        shouldContinue: () => attempt === connectAttempt,
        onProgress: p => {
          if (attempt !== connectAttempt || !$("progress-fill")) return;
          const fraction = p.phase === "header" ? (p.total ? p.done / p.total : 0) * 0.7 : 0.7 + (p.total ? p.done / p.total : 0) * 0.3;
          $("progress-fill").style.width = Math.round(fraction * 100) + "%";
        }
      });
      if (attempt !== connectAttempt) return;
      if ($("progress")) $("progress").hidden = true;
      if (!result.container) {
        folderStatus("No dialogue container was found" + (result.reason ? ": " + result.reason : "") + ".");
        toast("No dialogue text container found in this folder");
        return;
      }
      if ($("reconnect-folder")) $("reconnect-folder").hidden = true;
      hideRestore();
      folderStatus("Found the dialogue container: " + result.container.path);
      loadFile(result.container.file, result.container.path);
      if (persist && typeof handle.getFileHandle === "function") await saveFolder(handle, result.container);
      else if (persist) folderStatus("Dialogue container loaded. This browser cannot keep folder access across refreshes.");
    } catch (error) {
      if ($("progress")) $("progress").hidden = true;
      if (attempt !== connectAttempt) return;
      folderStatus("Could not read the folder: " + (error && error.message ? error.message : error));
    }
  }

  async function reconnectFolder(automatic = false) {
    const api = folderApi();
    if (!savedFolder || !savedFolder.dir) { await pickFolder(); return; }
    const handle = savedFolder.dir;
    // A blocked permission cannot be re-prompted usefully; select again.
    const permission = await api.accessState(handle, !automatic);
    if (permission !== "granted") {
      folderStatus(permission === "denied"
        ? "Folder access is blocked. Choose the game folder again."
        : "Folder access was not granted. Choose the game folder again.");
      return;
    }
    try {
      const found = await api.locateInFolder(handle, savedFolder.index);
      if (found.file) {
        loadFile(found.file, savedFolder.index.containerPath);
        folderStatus("Reconnected to the saved game folder.");
        // A moved or updated file is re-indexed under its new identity.
        if (found.changed) await saveFolder(handle, { path: savedFolder.index.containerPath, file: found.file });
        return;
      }
      folderStatus("The saved container is no longer at its old path. Searching the folder again…");
      await connectHandle(handle);
    } catch (error) {
      folderStatus("The saved folder is no longer available. Choose the game folder again.");
    }
  }

  async function pickFolder() {
    if (typeof globalThis.showDirectoryPicker === "function") {
      try {
        const handle = await globalThis.showDirectoryPicker({ mode: "read", id: "eigetsu-dialogue" });
        await connectHandle(handle);
        return;
      } catch (error) {
        if (error && error.name === "AbortError") return;
      }
    }
    const input = $("folder-input");
    if (input && typeof input.click === "function") { input.value = ""; input.click(); }
  }

  function folderInputChanged(files) {
    if (!files || !files.length) return;
    return connectFiles([...files].map(file => ({ path: file.webkitRelativePath || file.name, name: file.name, file })));
  }

  async function connectFiles(listing) {
    const api = folderApi();
    if (!api || !listing || !listing.length) return;
    const attempt = ++connectAttempt;
    if ($("progress")) $("progress").hidden = false;
    try {
      const result = await api.discoverFromFiles(listing, { shouldContinue: () => attempt === connectAttempt });
      if (attempt !== connectAttempt) return;
      if ($("progress")) $("progress").hidden = true;
      if (!result.container) { folderStatus("No dialogue container was found" + (result.reason ? ": " + result.reason : "") + "."); return; }
      folderStatus("Found the dialogue container: " + result.container.path);
      loadFile(result.container.file, result.container.path);
      folderStatus("Loaded from the folder. This browser cannot remember the folder across refreshes; folder restore needs File System Access support.");
    } catch (error) {
      if ($("progress")) $("progress").hidden = true;
      if (attempt !== connectAttempt) return;
      folderStatus("Could not read the folder: " + (error && error.message ? error.message : error));
    }
  }

  async function forgetFolder() {
    if (!folderStore) return;
    try {
      const result = await folderStore.forget(storageVersion);
      if (!result.ok) {
        storageVersion = result.revision;
        toast("The saved folder changed in another tab. Review it and try again.");
        return;
      }
      storageVersion = result.revision;
      savedFolder = null;
      if ($("forget-folder")) $("forget-folder").hidden = true;
      if ($("reconnect-folder")) $("reconnect-folder").hidden = true;
      if ($("folder-remember")) {
        $("folder-remember").checked = false;
        writePreference(PREFERENCES.remember, "off");
      }
      hideRestore();
      folderStatus("Saved folder information was removed from this browser.");
    } catch (error) {
      folderStatus("Could not remove the saved folder: " + (error && error.message ? error.message : error));
    }
  }

  // Dropped items are read synchronously up to the first await: the browser
  // empties a DataTransfer after the event handler yields. Three shapes are
  // accepted: a directory handle (Chromium), a legacy directory entry
  // (Firefox/Safari), or a plain file list.
  async function droppedItem(event) {
    const data = event.dataTransfer || {};
    const items = [...(data.items || [])];
    const files = [...(data.files || [])];
    const api = folderApi();
    const first = items.find(item => item.kind === "file");
    if (api && first && typeof first.getAsFileSystemHandle === "function") {
      try {
        const handle = await first.getAsFileSystemHandle();
        if (handle && handle.kind === "directory") return connectHandle(handle);
        if (handle && handle.kind === "file") return loadFile(await handle.getFile());
      } catch { /* fall through to the other shapes */ }
    }
    if (api && first && typeof first.webkitGetAsEntry === "function") {
      const entry = first.webkitGetAsEntry();
      if (entry && entry.isDirectory) return connectHandle(api.legacyHandle(entry), { persist: false });
      if (entry && entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        return loadFile(file);
      }
    }
    // A folder dropped as a flat file list is searched like a folder instead
    // of guessing the first file.
    if (files.length > 1 && api) {
      return connectFiles(files.map(file => ({ path: file.webkitRelativePath || file.name, name: file.name, file })));
    }
    const bin = files.find(file => /\.bin$/i.test(file.name)) || files[0];
    if (bin) return loadFile(bin);
    toast("Drop the game folder or a .bin container");
  }

  // ---- Events ------------------------------------------------------------
  function bindEvents() {
    $("choose-file").addEventListener("click", () => $("file-input").click());
    $("file-input").addEventListener("change", event => {
      const file = event.target.files[0];
      if (!file) return;
      loadFile(file);
      folderStatus("Single container loaded. It is not remembered after a refresh; open the game folder to restore automatically.");
    });
    if ($("open-folder")) $("open-folder").addEventListener("click", () => void pickFolder());
    if ($("reconnect-folder")) $("reconnect-folder").addEventListener("click", () => void reconnectFolder(false));
    if ($("forget-folder")) $("forget-folder").addEventListener("click", () => void forgetFolder());
    if ($("folder-input")) $("folder-input").addEventListener("change", event => { const files = [...event.target.files]; event.target.value = ""; void folderInputChanged(files); });
    // The whole page is a drop target: dropping a folder anywhere must never
    // navigate away (which would also lose the loaded state).
    const drop = $("drop-zone");
    drop.addEventListener("click", () => void pickFolder());
    let dragDepth = 0;
    // Some browsers report only a vendor type; a file item is just as reliable.
    const hasFiles = event => !!event.dataTransfer &&
      ([...(event.dataTransfer.types || [])].includes("Files") ||
        [...(event.dataTransfer.items || [])].some(item => item.kind === "file"));
    const setDragging = active => {
      if ($("drop-overlay")) $("drop-overlay").hidden = !active;
      if (drop) drop.classList.toggle("dragging", active);
    };
    window.addEventListener("dragenter", event => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth++;
      setDragging(true);
    });
    window.addEventListener("dragover", event => { if (hasFiles(event)) event.preventDefault(); });
    window.addEventListener("dragleave", event => {
      if (!hasFiles(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) setDragging(false);
    });
    window.addEventListener("drop", event => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth = 0;
      setDragging(false);
      void droppedItem(event);
    });
    if ($("folder-remember")) {
      // The Remember choice survives reloads, so opting out is not undone.
      $("folder-remember").checked = readPreference(PREFERENCES.remember) !== "off";
      $("folder-remember").addEventListener("change", event => {
        writePreference(PREFERENCES.remember, event.target.checked ? "on" : "off");
        if (!event.target.checked) void forgetFolder();
        else folderStatus("The folder will be remembered the next time you open it.");
      });
    }
    if ($("mobile-filter-toggle") && $("sidebar")) {
      $("mobile-filter-toggle").addEventListener("click", () => {
        const open = $("sidebar").classList.toggle("is-open");
        $("mobile-filter-toggle").setAttribute("aria-expanded", String(open));
      });
      window.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !$("sidebar").classList.contains("is-open")) return;
        $("sidebar").classList.remove("is-open");
        $("mobile-filter-toggle").setAttribute("aria-expanded", "false");
        if (typeof $("mobile-filter-toggle").focus === "function") $("mobile-filter-toggle").focus();
      });
    }
    if ($("restore-connect")) $("restore-connect").addEventListener("click", () => void reconnectFolder(false));
    if ($("restore-forget")) $("restore-forget").addEventListener("click", () => void forgetFolder());
    if ($("theme-select")) $("theme-select").addEventListener("change", event => {
      applyTheme(event.target.value);
      writePreference(PREFERENCES.theme, event.target.value);
    });
    if (typeof matchMedia === "function") {
      const media = matchMedia("(prefers-color-scheme: dark)");
      if (media && typeof media.addEventListener === "function") {
        media.addEventListener("change", () => { if (savedTheme() === "system") applyTheme("system"); });
      }
    }
    if ($("tech-toggle")) {
      $("tech-toggle").checked = state.tech;
      $("tech-toggle").addEventListener("change", event => {
        state.tech = event.target.checked;
        writePreference(PREFERENCES.technical, state.tech ? "on" : "off");
        renderWindow();
      });
    }
    for (const name of MODES) {
      const tab = $("mode-tab-" + name);
      if (!tab) continue;
      tab.addEventListener("click", () => setMode(name));
      tab.addEventListener("keydown", event => {
        const index = MODES.indexOf(name);
        let next = null;
        if (event.key === "ArrowRight") next = MODES[(index + 1) % MODES.length];
        else if (event.key === "ArrowLeft") next = MODES[(index - 1 + MODES.length) % MODES.length];
        else if (event.key === "Home") next = MODES[0];
        else if (event.key === "End") next = MODES[MODES.length - 1];
        if (!next) return;
        if (event.preventDefault) event.preventDefault();
        setMode(next);
        const target = $("mode-tab-" + next);
        if (target && typeof target.focus === "function") target.focus();
      });
    }
    if ($("reader-language")) {
      $("reader-language").value = String(state.readerLanguage);
      $("reader-language").addEventListener("change", event => {
        const value = Number(event.target.value);
        state.readerLanguage = Number.isInteger(value) && value >= 0 && value < LANGUAGE_ORDER.length ? value : 1;
        writePreference(PREFERENCES.readerLanguage, String(state.readerLanguage));
        metricReset(state.filtered.length);
        renderWindow();
      });
    }
    if ($("group-filter")) $("group-filter").addEventListener("input", event => {
      state.groupFilter = event.target.value;
      applyFilters();
    });
    if ($("language-filter")) $("language-filter").addEventListener("change", event => {
      state.languageFilter = event.target.value;
      applyFilters();
    });
    if ($("sort-order")) $("sort-order").addEventListener("change", event => {
      state.sort = event.target.value;
      applyFilters();
    });
    if ($("chapter-filter")) $("chapter-filter").addEventListener("change", event => {
      state.chapter = event.target.value;
      syncStorySelection();
      applyFilters();
      saveReadingState();
    });
    if ($("load-associations")) $("load-associations").addEventListener("click", () => $("associations-input").click());
    if ($("associations-input")) $("associations-input").addEventListener("change", event => {
      const file = event.target.files[0];
      event.target.value = "";
      if (file) void loadAssociations(file);
    });
    if ($("load-hosted")) $("load-hosted").addEventListener("click", () => void loadHosted());
    if ($("reset-reading-state")) $("reset-reading-state").addEventListener("click", () => {
      const api = readerApi();
      const dataset = datasetIdentity();
      if (!api || !dataset) { toast("Load a hosted dataset first"); return; }
      let cleared = false;
      try { cleared = api.clear(globalThis.localStorage, dataset); } catch { cleared = false; }
      if (!cleared) { toast("Reading state could not be cleared"); return; }
      state.lastLineId = null;
      toast("Reading state cleared");
    });
    if ($("hosted-base")) {
      $("hosted-base").addEventListener("change", () => writePreference(PREFERENCES.hosted, resolveHostedBase($("hosted-base").value)));
      $("hosted-base").addEventListener("keydown", event => {
        if (event.key === "Enter") { event.preventDefault(); void loadHosted(); }
      });
    }
    if ($("coverage-filter")) {
      $("coverage-filter").value = state.coverage;
      $("coverage-filter").addEventListener("change", event => {
        state.coverage = event.target.value;
        writePreference(PREFERENCES.coverage, state.coverage);
        applyFilters();
        saveReadingState();
      });
    }
    let searchTimer = null;
    $("search").addEventListener("input", event => {
      const value = event.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { state.query = value; applyFilters(); saveReadingState(); }, 120);
    });
    document.querySelectorAll("[data-language]").forEach(box => {
      box.checked = !!state.enabled[Number(box.dataset.language)];
      box.addEventListener("change", () => {
        state.enabled[Number(box.dataset.language)] = box.checked;
        if (!state.enabled.some(Boolean)) { box.checked = true; state.enabled[Number(box.dataset.language)] = true; }
        writePreference(PREFERENCES.languages, JSON.stringify(state.enabled));
        renderWindow();
      });
    });
    $("result-list").addEventListener("scroll", () => requestAnimationFrame(renderWindow), { passive: true });
    $("result-list").addEventListener("click", event => {
      const button = event.target.closest("[data-expand]");
      if (button) openDetail(Number(button.dataset.expand));
    });
    $("close-detail").addEventListener("click", () => $("detail-dialog").close());
    $("detail-dialog").addEventListener("click", event => {
      const button = event.target.closest("[data-neighbor]");
      if (button) openDetail(Number(button.dataset.neighbor));
    });
    window.addEventListener("resize", renderWindow);
    setInterval(updateMemory, 2000);
  }

  state.enabled = savedLanguages() || state.enabled;
  const storedCoverage = readPreference(PREFERENCES.coverage);
  state.coverage = ["untranslated", "translated"].includes(storedCoverage) ? storedCoverage : "";
  state.tech = readPreference(PREFERENCES.technical) === "on";
  const storedReaderLanguage = Number(readPreference(PREFERENCES.readerLanguage));
  if (readPreference(PREFERENCES.readerLanguage) !== null && Number.isInteger(storedReaderLanguage) && storedReaderLanguage >= 0 && storedReaderLanguage < 5) state.readerLanguage = storedReaderLanguage;
  applyTheme(savedTheme());
  prefillHostedBase();
  metricReset(0);
  bindEvents();
  setMode(readPreference(PREFERENCES.mode) || "research", { persist: false });
  renderStoryOutline(chapterEntries());
  renderWindow();
  void initFolder();
  // Small surface for the automated tests.
  globalThis.DialogueFatesr = {
    normalizeWithMap, highlight, state, renderWindow, applyFilters, openDetail, droppedItem, rebuildProvisional, forgetFolder, applyTheme,
    readAssociations, applyAssociations, loadHosted, applyHostedAssociations, hosted, prefillHostedBase, resolveHostedBase, restoreReadingState, saveReadingState,
    setMode, chapterEntries, renderStoryOutline, selectStory, syncStorySelection,
    readerPrimary, translationFor,
    metricReset, metricSet, metricPrefix, metricIndexAt, ESTIMATED_ROW
  };
})();
