/* Browser dialogue viewer for the Fate/Samurai Remnant text container.
   Loads the user's own game file through a worker, keeps everything on this
   device and renders a virtualized, multilingual result list. */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const ESTIMATED_ROW = 150;
  const PREFERENCES = {
    languages: "eigetsu-dialogue-languages",
    coverage: "eigetsu-dialogue-coverage",
    technical: "eigetsu-dialogue-technical",
    remember: "eigetsu-dialogue-remember",
    hosted: "eigetsu-dialogue-hosted-base",
    mode: "eigetsu-dialogue-mode",
    readerLanguage: "eigetsu-dialogue-reader-language",
    readerTranslation: "eigetsu-dialogue-reader-translation",
    readerReveal: "eigetsu-dialogue-reader-reveal",
    readerSize: "eigetsu-dialogue-reader-size",
    readerMeasure: "eigetsu-dialogue-reader-measure",
    readerFocus: "eigetsu-dialogue-reader-focus",
    preview: "eigetsu-dialogue-render-preview"
  };
  const LABELS = {
    ja: "Japanese · 原文", en: "English", ko: "Korean",
    "zh-Hans": "Chinese · Simplified", "zh-Hant": "Chinese · Traditional"
  };
  // One label for a slot without text, in every mode.
  const MISSING_TEXT = "(no text in this language)";
  const state = {
    ids: [], groupStarts: [], lineNumbers: [], eventIds: [], texts: [[], [], [], [], []], keys: [], plainKeys: [], languages: [],
    // Verified anchor lines of the committed catalogue. Only that catalogue's
    // lifecycle writes them; the corpus parsers never do.
    nativeAnchorRows: [],
    // Browser-local source nameplate channel (#162): per-line row states and
    // the localized name-table bundle. Empty for hosted data and old payloads.
    nameplates: [], nameplateTable: null, nameplateInfo: null,
    enabled: [true, true, false, false, false], coverage: "", query: "",
    filtered: [], searchMs: null, tech: false, chapter: "", sourceSize: 0, sourceName: "",
    groupFilter: "", languageFilter: "", sort: "resource", provisional: new Map(), lastLineId: null, mode: "research", readerLanguage: 1,
    // Reader presentation and navigation. Preferences are mode-specific
    // state; the position line is part of the shared reading state.
    readerTranslation: "auto", readerReveal: "demand", readerSize: 17, readerMeasure: "68ch", readerFocus: false,
    readerAnchor: null, lastLinePercent: 0, rendered: true,
    // Chapter-scoped Reader: one evidence-graded section at a time, its
    // position remembered by stable line ID. reveal/navTarget are transient
    // navigation state, never filters.
    readerChapter: null, reveal: null, navTarget: null
  };
  // Preserve a Reader link from the original page URL until the selected
  // corpus is ready to resolve it. Startup mode changes must not replace it.
  let pendingReaderDeepLinkHash = (() => {
    try {
      const hash = globalThis.location && globalThis.location.hash;
      return typeof hash === "string" && hash.startsWith("#reader/") ? hash : "";
    } catch { return ""; }
  })();
  let readerDeepLinkNotice = "";
  let readerDeepLinkFailed = false;
  let explicitReaderDeepLinkId = null;
  // The latest local-folder message, kept separately from the active source
  // so a hosted dataset never reports "No game folder selected".
  let localFolderNote = "No game folder selected.";
  // Explicit kind of the active dataset: "hosted", "folder", "file" or "none".
  let activeSourceKind = "none";
  // Persistent local-folder environment detail (saved index, denied access),
  // kept separate from the current selection's pending/failure status so a
  // hosted dataset never hides a blocked local folder.
  let localFolderDetail = "";

  // ---- Transactional source selection -----------------------------------
  // ONE generation token governs every source intent: file, drop, folder
  // discovery/reconnect, hosted import and cancel/empty picker. Candidate
  // metadata stays isolated in pending; only a successful parse or hosted
  // validation of the still-current token commits corpus and metadata
  // together. Stale workers, discovery results and hosted awaits are ignored
  // and can never overwrite the committed source or its durable error.
  const selection = {
    token: 0,
    committed: null,
    pending: null,
    failure: ""
  };

  function isCurrentSelection(token) {
    return token != null && token === selection.token;
  }

  function isPendingSelection(token) {
    return isCurrentSelection(token) && !!(selection.pending && selection.pending.token === token);
  }

  // Folder persistence is coupled to the committed token and candidate: only a
  // validated parse that is still current at commit may remember a folder.
  function isCommittedFolder(token, candidate) {
    const committed = selection.committed;
    return isCurrentSelection(token) && !!committed && committed.token === token &&
      committed.kind === "folder" && (!candidate || (
        committed.name === candidate.file.name &&
        committed.size === candidate.file.size &&
        committed.path === (candidate.path || "")
      ));
  }

  function beginSelection(kind, descriptor = {}) {
    // A superseded hosted fetch must not leave "Fetching…" in the hosted
    // status channel while another source is being selected.
    if (kind !== "hosted" && !hosted.manifest && selection.pending && selection.pending.kind === "hosted") {
      hostedStatus("No hosted dataset loaded.");
    }
    const token = ++selection.token;
    selection.pending = { token, kind, ...descriptor };
    selection.failure = "";
    // A superseded attempt's progress belongs to no committed source;
    // persistent local-folder detail survives a hosted selection.
    hideProgress();
    stopWorker();
    // A selection attempt may only pause a catalogue read still in progress.
    // The committed catalogue belongs to the committed source and stays.
    pauseCatalogueAttempt();
    return token;
  }

  function failSelection(token, message) {
    if (!isCurrentSelection(token)) return;
    selection.pending = null;
    selection.failure = message || "";
    hideProgress(token);
    stopWorker();
    attemptStatus(message, token);
    // The previous source is still the active one: pick up where it was.
    resumeCatalogueAttempt();
  }

  function showProgress(token) {
    if (!isCurrentSelection(token)) return;
    if ($("progress")) $("progress").hidden = false;
    if ($("progress-fill")) $("progress-fill").style.width = "0%";
  }

  function updateProgress(token, fraction) {
    if (!isPendingSelection(token)) return;
    if ($("progress")) $("progress").hidden = false;
    if ($("progress-fill")) $("progress-fill").style.width = Math.round(Math.max(0, Math.min(1, fraction)) * 100) + "%";
  }

  function hideProgress(token) {
    if (token !== undefined && !isCurrentSelection(token)) return;
    if ($("progress")) $("progress").hidden = true;
    if ($("progress-fill")) $("progress-fill").style.width = "0%";
  }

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
  // ---- Story / Reader / Research modes ----------------------------------
  // The modes share one loaded container and one result list: Story navigates
  // the derived groupings, Reader reads one language at a time, Research
  // searches and inspects the container and its evidence. No mode ever claims
  // more than is verified.
  const MODES = ["story", "reader", "research"];
  const MODE_NOTES = {
    story: "Navigate the derived groupings - provisional unless a verified mapping is loaded.",
    reader: "Continuous reading: one primary language, translations on demand, and corpus progress.",
    research: "The complete multilingual viewer: search, filters, statistics and identifiers."
  };
  let storyEntries = null;
  const outlineButtons = new Map();

  // ---- Mode-specific interface state --------------------------------------
  // The corpus, the text layer and the folder connection are shared; queries,
  // filters, enabled languages, the text view, and each mode's scroll/reading
  // position are not. Switching modes snapshots the outgoing mode and restores
  // the incoming one, so Research never filters Story or Reader.
  const savedModes = {};
  let startupEnabled = null;
  let pendingSearch = null;

  function cancelPendingSearch() {
    if (!pendingSearch) return;
    clearTimeout(pendingSearch.timer);
    pendingSearch = null;
  }

  // Commit the input event's value before capturing the outgoing mode.
  // Another filter can render between the input event and the mode switch.
  function flushPendingSearch() {
    if (!pendingSearch) return;
    const { value } = pendingSearch;
    cancelPendingSearch();
    state.query = value;
    if (state.mode === "reader" && $("search")) $("search").value = value;
    clearReveal();
    applyFilters();
  }

  function queueSearch(mode, value) {
    if (state.mode !== mode) return;
    cancelPendingSearch();
    const timer = setTimeout(() => {
      flushPendingSearch();
      saveReadingState();
    }, 120);
    pendingSearch = { value, timer };
  }

  function captureModeState(mode) {
    if (!MODES.includes(mode)) return;
    const explicitReaderIndex = mode === "reader" && state.navTarget ? state.ids.indexOf(state.navTarget) : -1;
    const liveReaderPosition = mode === "reader" ? readingLinePosition() : -1;
    savedModes[mode] = {
      query: state.query, chapter: state.chapter, coverage: state.coverage,
      enabled: state.enabled.slice(), groupFilter: state.groupFilter,
      languageFilter: state.languageFilter, sort: state.sort, rendered: state.rendered,
      scrollTop: listScrollTop(),
      // The first visible line and its offset: the exact view, even though the
      // unmeasured heights around it start again from an estimate.
      view: captureListView(),
      // The live reading line, not only the last value the scroll handler stored.
      anchor: explicitReaderIndex >= 0 ? explicitReaderIndex : liveReaderPosition >= 0 ? state.filtered[liveReaderPosition] : state.readerAnchor
    };
  }

  function modeSnapshot(mode) {
    if (savedModes[mode]) return savedModes[mode];
    // A mode's first visit starts from neutral interface defaults, never from
    // another mode's filters.
    return {
      query: "", chapter: "", coverage: "",
      enabled: (startupEnabled || [true, true, false, false, false]).slice(),
      groupFilter: "", languageFilter: "", sort: "resource", rendered: true,
      scrollTop: 0, anchor: null
    };
  }

  // Positions are indices into the loaded corpus: a new corpus invalidates
  // them, while the filters remain valid.
  function resetModePositions() {
    for (const [mode, snapshot] of Object.entries(savedModes)) {
      if (mode === state.mode) continue;
      snapshot.scrollTop = 0;
      snapshot.anchor = null;
      snapshot.view = null;
    }
  }

  function applyModeSnapshot(saved) {
    state.query = saved.query;
    state.chapter = saved.chapter;
    state.coverage = saved.coverage;
    state.enabled = saved.enabled.slice();
    state.groupFilter = saved.groupFilter;
    state.languageFilter = saved.languageFilter;
    state.sort = saved.sort;
    state.rendered = saved.rendered !== false;
    state.readerAnchor = saved.anchor === undefined ? null : saved.anchor;
  }

  // The mode controls mirror the restored snapshot (the checkboxes, search
  // field and selects are one set of DOM controls over per-mode state).
  function syncModeControls() {
    if ($("search")) $("search").value = state.query;
    if ($("coverage-filter")) $("coverage-filter").value = state.coverage;
    if ($("group-filter")) $("group-filter").value = state.groupFilter;
    if ($("language-filter")) $("language-filter").value = state.languageFilter;
    if ($("sort-order")) $("sort-order").value = state.sort;
    if ($("chapter-filter")) {
      const values = chapterOptionValues();
      if (values.includes(state.chapter)) $("chapter-filter").value = state.chapter;
      else state.chapter = "";
    }
    document.querySelectorAll("[data-language]").forEach(box => { box.checked = !!state.enabled[Number(box.dataset.language)]; });
    if ($("text-view-rendered")) $("text-view-rendered").setAttribute("aria-pressed", String(state.rendered));
    if ($("text-view-raw")) $("text-view-raw").setAttribute("aria-pressed", String(!state.rendered));
    syncStorySelection();
  }

  function setMode(mode, options) {
    if (!MODES.includes(mode)) mode = "research";
    const previous = state.mode;
    if (previous !== mode) {
      flushPendingSearch();
      captureModeState(previous);
    }
    // The snapshot above already holds the reading position behind the anchor
    // view, so leaving the mode closes that view without another restore.
    if (mode !== "reader") closeAnchorView({ restore: false });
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
    setSourceLabel(activeSourceKind);
    if ($("mobile-filter-label")) $("mobile-filter-label").textContent = mode === "reader" ? "Contents and Settings" : "Filters and Settings";
    if ($("results-heading")) $("results-heading").textContent = mode === "reader" ? "Reading" : "Dialogue lines";
    if (previous !== mode) {
      // Each mode reads its own filters and returns to its own position; the
      // loaded corpus is never reloaded.
      state.reveal = null;
      state.navTarget = null;
      const saved = modeSnapshot(mode);
      applyModeSnapshot(saved);
      if (mode === "reader") ensureReaderChapter();
      syncModeControls();
      // Rendering updates the live anchor, so the snapshot's anchor is kept
      // locally and restored after the document has been rebuilt.
      applyFilters();
      // The exact offset is restored for every mode: re-anchoring a line can
      // clamp to the end of a short chapter and lose the position.
      if ($("result-list")) {
        if (!restoreListView(saved.view)) {
          $("result-list").scrollTop = saved.scrollTop || 0;
          renderWindow();
        }
      }
      if (mode === "reader") {
        const anchorPosition = saved.anchor === null || saved.anchor === undefined ? -1 : state.filtered.indexOf(saved.anchor);
        // The window changed size meanwhile: the line matters, not the offset.
        if (anchorPosition >= 0 && saved.view && !sameViewport(saved.view)) scrollToReaderPosition(anchorPosition);
        updateReaderPosition(anchorPosition >= 0 ? anchorPosition : undefined);
      }
      if (!options || !options.silent) saveReadingState();
    }
    if (mode === "story") syncStorySelection();
    if (mode === "reader") { renderReaderToc(); updateChapterNav(); }
  }

  // One pass over the loaded lines gives every navigable association and the
  // unclassified remainder their counts.
  // Counts by the canonical association set (sectionKeysAt), so the outline,
  // the chapter select, the Reader contents and the position bar describe the
  // same sets. A line with two chapter associations counts in both chapters;
  // primarySection records which one the Reader labels it with.
  function associationCounts() {
    const counts = new Map();
    for (let i = 0; i < state.ids.length; i++) {
      for (const key of sectionKeysAt(i)) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return { counts, unclassified: counts.get("unclassified") || 0 };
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
      const count = counts.get("provisional:" + major) || 0;
      // A group whose every line is now a verified chapter has nothing left.
      if (!count) continue;
      entries.provisional.push({
        value: "provisional:" + major, label: major, count,
        note: "Provisional event grouping from event-ID prefixes - not a verified chapter."
      });
    }
    if (state.provisional.size || associations.mapping) {
      entries.unclassified = {
        value: "unclassified", label: "Unclassified", count: unclassified,
        note: "Lines without any association - no chapter, candidate or provisional event group."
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
          note: verified
            ? (association.kind === "chapter"
              ? "Verified chapter from the association mapping."
              : "Verified " + association.kind + " from the association mapping - not a chapter.")
            : "Candidate chapter - strongly supported, not verified."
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
    saveReadingState();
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
    addSection("Unclassified", "Lines without any association - no chapter, candidate or provisional event group.", storyEntries.unclassified ? [storyEntries.unclassified] : []);
    updateStoryHeading(state.chapter);
  }

  // ---- Reader mode -------------------------------------------------------
  // One continuous reading document over the ordered lines: a primary
  // language, translation reveals (on demand, always or hidden), a contents
  // rail and a position bar whose section, TOC highlight and corpus
  // percentage all come from one reading line.
  const LANGUAGE_ORDER = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];
  const LANGUAGE_SHORT = { ja: "日本語", en: "English", ko: "한국어", "zh-Hans": "简体中文", "zh-Hant": "繁體中文" };
  const LANGUAGE_ENGLISH = { ja: "Japanese", en: "English", ko: "Korean", "zh-Hans": "Simplified Chinese", "zh-Hant": "Traditional Chinese" };
  const READER_SIZES = [15, 16, 17, 18, 19, 20, 21];
  const READER_MEASURES = ["58ch", "68ch", "74ch"];
  const REVEAL_MODES = ["demand", "always", "hidden"];
  const revealedTranslations = new Set();
  let readerCatalog = null;
  let readerTocButtons = new Map();
  let readingSaveTimer = null;

  function readerPrimary() {
    const value = state.readerLanguage;
    const index = Number.isInteger(value) && value >= 0 && value < LANGUAGE_ORDER.length ? value : 1;
    // A language the dataset does not carry falls back to English, then
    // Japanese, so the column is never empty just because of a stale choice.
    const present = tag => !state.languages.length || state.languages.includes(tag);
    if (present(LANGUAGE_ORDER[index])) return index;
    if (present("en")) return 1;
    if (present("ja")) return 0;
    return index;
  }

  function translationFor(index, primary = readerPrimary()) {
    // Auto offers English first, then Japanese, then any other language;
    // an explicit preference offers exactly that language. Never the primary.
    const order = state.readerTranslation === "auto" ? [1, 0, 2, 3, 4] : [Number(state.readerTranslation)];
    for (const language of order) {
      if (!Number.isInteger(language) || language < 0 || language >= LANGUAGE_ORDER.length) continue;
      if (language === primary) continue;
      const text = (state.texts[language] && state.texts[language][index]) || "";
      if (!isPlaceholderText(text)) return { language, text };
    }
    return null;
  }

  // The primary section of a line uses the same evidence-graded association
  // list as Story and Research: a verified labelled entry first, then a
  // strongly supported candidate, then the provisional event-ID group, then
  // Unclassified. New association kinds flow in without a Reader change.
  function primarySection(index) {
    const navigable = navigableAssociations(index);
    const verified = navigable.find(a => a.status === "verified" && a.label);
    if (verified) return { key: verified.kind + ":" + verified.id, label: verified.label, chip: "verified", note: "" };
    const candidate = navigable.find(a => a.status === "strongly-supported");
    if (candidate) {
      return { key: candidate.kind + ":" + candidate.id, label: candidate.id + " (candidate)", chip: "candidate", note: "Strongly supported - not a verified chapter." };
    }
    const major = majorOf(state.eventIds[index]);
    if (major) return { key: "provisional:" + major, label: major, chip: "provisional", note: "Provisional event group from event-ID prefixes - not a verified chapter." };
    return { key: "unclassified", label: "Unclassified", chip: "unknown", note: "No verified or candidate association." };
  }

  // Every verified speaker label attached to the line. Anything below
  // verified is never shown as a speaker.
  function verifiedSpeakers(index) {
    return lineAssociations(index)
      .filter(a => a.kind === "speaker" && a.status === "verified" && a.label)
      .map(a => a.label);
  }

  // Compact, keyboard-operable Research-only disclosure. Keep source facts
  // beside the line that owns them and never guess a missing locator/variant.
  function researchEvidenceInspector(index) {
    const associationsForLine = lineAssociations(index);
    const panel = element("details", "research-evidence");
    panel.dataset.evidenceIndex = String(index);
    const summary = element("summary", "research-evidence-summary");
    const primary = primarySection(index);
    summary.append(evidenceChip(primary.chip), element("span", "research-evidence-label", "Evidence"));
    panel.append(summary);
    const body = element("div", "research-evidence-body");
    const add = (label, value) => {
      const row = element("div", "research-evidence-row");
      row.append(element("strong", "", label), element("span", "", value));
      body.append(row);
    };
    add("Grade", primary.chip === "unknown" ? "unknown · Unclassified" : primary.chip);
    const raw = element("details", "research-evidence-raw");
    raw.append(element("summary", "research-evidence-raw-summary", "Raw source identifiers"));
    const rawBody = element("div", "research-evidence-raw-body");
    const addRaw = (label, value) => {
      const row = element("div", "research-evidence-row");
      row.append(element("strong", "", label), element("span", "", value));
      rawBody.append(row);
    };
    addRaw("Raw locator", "group " + state.groupStarts[index] + ", row " + state.lineNumbers[index]);
    addRaw("Line ID", state.ids[index] || "unknown");
    addRaw("Event ID", state.eventIds[index] || "unknown");
    addRaw("Variant", "unknown · not supplied by this source");
    raw.append(rawBody);
    body.append(raw);
    if (associationsForLine.length) {
      for (const association of associationsForLine) {
        const label = association.label ? " · " + association.label : "";
        add(association.kind + " ID", (association.id || "unknown") + label);
        add(association.kind + " grade", association.status === "conflicting" ? "conflicting" : association.status);
        const evidence = Array.isArray(association.evidence) ? association.evidence : [];
        add(association.kind + " evidence", evidence.length ? evidence.join("; ") : "unknown · no evidence locator supplied");
      }
    } else {
      add("Association", "unknown · no association supplied");
    }
    panel.append(body);
    return panel;
  }

  // ---- Source nameplate labels (browser-local ARCH evidence, #162) -------
  // The nameplate is the game's literal name-box string from the aligned
  // localized name tables. It is deliberately separate from verified speaker
  // associations: a nameplate is source text, not a canonical speaker identity,
  // and collective labels (crowd, soldiers, ???) are preserved verbatim.
  function nameplateRowAt(index) {
    const row = state.nameplates && state.nameplates[index];
    return row && typeof row === "object" ? row : null;
  }

  function nameplateLabelAt(index, languageIndex) {
    const row = nameplateRowAt(index);
    const table = state.nameplateTable;
    if (!row || !table || row.code !== "ok") return "";
    const language = Number.isInteger(languageIndex) ? languageIndex : readerPrimary();
    const column = table.strings && table.strings[language];
    const label = column ? column[row.slot] : "";
    return typeof label === "string" && label.trim() ? label : "";
  }

  // Research is multilingual; the header chip follows the first enabled
  // column in the viewer's fixed language order (English first).
  function researchNameplateLanguage() {
    for (const language of [1, 0, 2, 3, 4]) {
      if (state.enabled[language]) return language;
    }
    return 1;
  }

  function nameplateProvenanceTitle(index, language) {
    const row = nameplateRowAt(index);
    const table = state.nameplateTable;
    if (!row) return "Source nameplate from the local text container.";
    const where = table
      ? "name table " + table.tableIndices[language] + ", slot " + row.slot
      : "slot " + row.slot;
    return "Source nameplate (" + where + "). The game's displayed name box from the local container; evidence-backed source label, not a verified audible speaker identity.";
  }

  function readerNameplateNode(index) {
    const primary = readerPrimary();
    const label = nameplateLabelAt(index, primary);
    if (!label) return null;
    const row = nameplateRowAt(index);
    const node = element("p", "reader-nameplate" + (primary === 0 ? " ja" : primary === 1 ? " en" : ""));
    node.append(element("span", "nameplate-eyebrow", "Nameplate"));
    const name = element("span", "nameplate-name", label);
    name.lang = (state.languages && state.languages[primary]) || "";
    node.append(name);
    node.title = nameplateProvenanceTitle(index, primary);
    node.setAttribute("data-nameplate-slot", String(row.slot));
    node.setAttribute("data-nameplate-source", "arch-name-table");
    return node;
  }

  function researchNameplateNode(index) {
    const language = researchNameplateLanguage();
    const label = nameplateLabelAt(index, language);
    if (!label) return null;
    const row = nameplateRowAt(index);
    const node = element("span", "line-nameplate");
    node.append(element("span", "nameplate-kind", "nameplate"));
    const name = element("span", "nameplate-name", label);
    name.lang = (state.languages && state.languages[language]) || "";
    node.append(name);
    node.title = nameplateProvenanceTitle(index, language);
    node.setAttribute("data-nameplate-slot", String(row.slot));
    return node;
  }

  const NAMEPLATE_FAIL_REASONS = {
    "ambiguous-slot": "ambiguous slot 0: the empty name row cannot be distinguished from no name box",
    "out-of-range": "slot is outside the 751 name-table slots",
    "slot-conflict": "the five parallel language records disagree on the slot",
    "bad-word": "the record is too short to carry the nameplate word"
  };

  // Labelled provenance rows for the detail dialog. Returns [] for lines that
  // are outside the verified dialogue group so unrelated tables stay clean.
  function nameplateDetailFields(index) {
    const row = nameplateRowAt(index);
    if (!row) return [];
    const table = state.nameplateTable;
    const fields = [];
    if (row.code === "ok" && table) {
      const language = researchNameplateLanguage();
      const primary = nameplateLabelAt(index, language);
      fields.push(["Source nameplate", primary || "(name slot empty in the selected language)"]);
      const all = table.tableIndices.map((tableIndex, l) => {
        const value = nameplateLabelAt(index, l);
        return (state.languages[l] || ("lang" + l)) + " " + tableIndex + "#" + row.slot + ": " + (value || "—");
      }).join("   ");
      fields.push(["Nameplate · all languages", all]);
      fields.push(["Nameplate slot", String(row.slot) + " (record word 3, low 16 bits) · name tables " +
        table.tableIndices[0] + "–" + table.tableIndices[4] + " (" + table.slots + " slots)"]);
    } else {
      fields.push(["Source nameplate", "Not shown · " + (NAMEPLATE_FAIL_REASONS[row.code] || row.code)]);
      if (Number.isInteger(row.slot)) {
        fields.push(["Nameplate slot", String(row.slot) + " (record word 3, low 16 bits)"]);
      }
    }
    fields.push(["Nameplate event", row.event
      ? row.event + (row.family ? " · " + row.family + " row" : "")
      : "word 2 is not a known event id"]);
    const info = state.nameplateInfo;
    const profileId = (info && info.profileId) || (table && table.profileId) || "verified-pc-layout";
    const evidence = info && Array.isArray(info.evidence) && info.evidence.length
      ? info.evidence.join(", ")
      : "word3-low16 -> aligned localized name tables";
    fields.push(["Nameplate status", "Literal in-game name box read from the local container. This is a source label, not a canonical audible speaker identity; collective labels are preserved. Profile " +
      profileId + ". Evidence: " + evidence + "."]);
    return fields;
  }

  function evidenceChip(level) {
    return element("span", "evidence-chip " + level, level === "unknown" ? "unclassified" : level);
  }

  let sectionKeys = null;

  // The canonical chapter-association set of a line, primary first: every
  // navigable chapter it carries (a line that genuinely belongs to two
  // chapters is not lost from either), else its provisional event group,
  // else "unclassified". Every mode consumes this one set; primarySection
  // names the first entry for the Reader's section label. Cached for the
  // filter pass; invalidated with the catalog.
  function sectionKeysAt(index) {
    if (!sectionKeys || sectionKeys.length !== state.ids.length) sectionKeys = new Array(state.ids.length).fill(undefined);
    if (sectionKeys[index] === undefined) {
      const keys = [];
      const seen = new Set();
      for (const association of navigableAssociations(index)) {
        const key = association.kind + ":" + association.id;
        if (!seen.has(key)) { seen.add(key); keys.push(key); }
      }
      if (!keys.length) {
        const major = majorOf(state.eventIds[index]);
        keys.push(major ? "provisional:" + major : "unclassified");
      } else {
        // The Reader labels the line with its primary association: keep it first.
        const primary = primarySection(index).key;
        const at = keys.indexOf(primary);
        if (at > 0) keys.unshift(...keys.splice(at, 1));
      }
      sectionKeys[index] = keys;
    }
    return sectionKeys[index];
  }

  function readerSectionCatalog() {
    if (readerCatalog) return readerCatalog;
    const order = [];
    const byKey = new Map();
    const add = (key, label, chip, note) => {
      if (!byKey.has(key)) { byKey.set(key, { value: key, label, chip, note, count: 0 }); order.push(key); }
      return byKey.get(key);
    };
    const entries = chapterEntries();
    for (const entry of entries.chapters) add(entry.value, entry.label, "verified", "");
    for (const entry of entries.candidates) add(entry.value, entry.label, "candidate", "Strongly supported - not a verified chapter.");
    for (const entry of entries.provisional) add(entry.value, entry.label, "provisional", "Provisional event group from event-ID prefixes - not a verified chapter.");
    add("unclassified", "Unclassified", "unknown", "No verified or candidate association.");
    for (let i = 0; i < state.ids.length; i++) {
      const section = primarySection(i);
      for (const key of sectionKeysAt(i)) {
        // Every key is normally listed already; the primary's label is the
        // fallback for one that is not.
        const entry = byKey.get(key) || add(key, key === section.key ? section.label : key, key === section.key ? section.chip : "verified", "");
        entry.count++;
      }
    }
    readerCatalog = order.map(key => byKey.get(key));
    return readerCatalog;
  }

  function renderReaderToc() {
    const root = $("reader-toc");
    if (!root) return;
    readerTocButtons = new Map();
    root.replaceChildren();
    if (!state.ids.length) {
      root.append(element("p", "field-note", "Open your game folder to build the contents."));
      return;
    }
    for (const entry of readerSectionCatalog()) {
      if (!entry.count) continue;
      const button = element("button", "reader-toc-entry");
      button.type = "button";
      button.dataset.value = entry.value;
      // Group the evidence badge and its count so they reflow together instead
      // of splitting across two rows when the label needs the whole line.
      const meta = element("span", "reader-toc-meta");
      meta.append(evidenceChip(entry.chip), element("span", "reader-toc-count", number(entry.count)));
      button.append(element("span", "reader-toc-label", entry.label), meta);
      button.addEventListener("click", () => {
        selectReaderChapter(entry.value);
        if (typeof innerWidth !== "number" || innerWidth >= 901) return;
        const drawer = $("sidebar");
        if (!drawer || !drawer.classList.contains("is-open")) return;
        closeDrawer();
        const list = $("result-list");
        if (list && typeof list.focus === "function") list.focus({ preventScroll: true });
      });
      readerTocButtons.set(entry.value, button);
      root.append(button);
    }
  }

  function updateReaderTocCurrent(key) {
    for (const [value, button] of readerTocButtons) button.setAttribute("aria-current", String(value === key));
  }

  function goToReaderSection(value) {
    const position = state.filtered.findIndex(index => primarySection(index).key === value);
    if (position < 0) { toast("That section is not among the current lines."); return; }
    closeAnchorView({ restore: false });
    pendingReaderDeepLinkHash = "";
    scrollToRowTop(position);
    updateReaderPosition();
    updateReaderDeepLink({ type: "section", value });
  }

  // ---- Reading position ---------------------------------------------------
  // The line at the viewport's reading anchor (35% of the list height) is the
  // single source of truth; at the end of the list the last line is the
  // position, so 100% always matches the final section. The percentage is the
  // line's place in the corpus - reading position, never verified narrative
  // completion (which needs a verified story sequence or chapter set).
  function readerAnchorOffset() {
    return Math.round(($("result-list").clientHeight || 600) * 0.35);
  }

  function readingLinePosition() {
    const total = state.filtered.length;
    if (!total) return -1;
    // The list is hidden behind the anchor view, so its geometry is zero. The
    // reading line is the one that was current when the view opened.
    if (anchorView) return state.filtered.indexOf(anchorView.index);
    const scroller = $("result-list");
    const scrollTop = scroller.scrollTop || 0;
    const height = metricPrefix(metrics.count);
    const max = Math.max(0, height - (scroller.clientHeight || 0));
    if (max <= 0 || scrollTop >= max - 2) return total - 1;
    const position = metricIndexAt(scrollTop + readerAnchorOffset());
    return Math.max(0, Math.min(total - 1, position));
  }

  function captureReaderAnchor() {
    if (anchorView) return anchorView.index === null ? null : { index: anchorView.index, atEnd: anchorView.atEnd };
    const position = readingLinePosition();
    if (position < 0) return null;
    const scroller = $("result-list");
    const max = Math.max(0, metricPrefix(metrics.count) - (scroller.clientHeight || 0));
    return { index: state.filtered[position], atEnd: max <= 0 || (scroller.scrollTop || 0) >= max - 2 };
  }

  function listScrollTop() {
    if (anchorView) return anchorView.view ? anchorView.view.scrollTop : 0;
    return $("result-list") ? ($("result-list").scrollTop || 0) : 0;
  }

  function captureListView() {
    if (anchorView) return anchorView.view;
    const scroller = $("result-list");
    if (!scroller || !state.filtered.length) return null;
    const scrollTop = scroller.scrollTop || 0;
    const position = metricIndexAt(scrollTop);
    return {
      index: state.filtered[position], offset: scrollTop - metricPrefix(position), scrollTop,
      width: scroller.clientWidth || 0, height: scroller.clientHeight || 0
    };
  }

  function sameViewport(view) {
    const scroller = $("result-list");
    return !!scroller && view.width === (scroller.clientWidth || 0) && view.height === (scroller.clientHeight || 0);
  }

  // Puts the captured line back at the same offset. Heights are measured as
  // rows render, so a few passes converge on the exact view.
  function restoreListView(view) {
    if (!view) return false;
    const position = state.filtered.indexOf(view.index);
    if (position < 0) return false;
    const scroller = $("result-list");
    for (let pass = 0; pass < 8; pass++) {
      const offset = Math.min(view.offset, Math.max(0, (metrics.values[position] || 0) - 1));
      const target = metricPrefix(position) + offset;
      if (pass && Math.abs((scroller.scrollTop || 0) - target) < 1) break;
      scroller.scrollTop = target;
      renderWindow();
    }
    return true;
  }

  // Sets scrollTop so a filtered position sits at the reading anchor. Row
  // heights are measured as they render, so a few passes converge on the
  // exact position instead of trusting the initial estimates.
  function scrollToReaderPosition(position, offset = readerAnchorOffset()) {
    const scroller = $("result-list");
    for (let pass = 0; pass < 6; pass++) {
      scroller.scrollTop = Math.max(0, metricPrefix(position) - offset);
      renderWindow();
      if (readingLinePosition() === position) break;
    }
  }

  // Puts a row at the top of the list (used by contents navigation), correcting
  // the estimate drift over a few measured passes.
  function scrollToRowTop(position, margin = 8) {
    const scroller = $("result-list");
    for (let pass = 0; pass < 4; pass++) {
      scroller.scrollTop = Math.max(0, metricPrefix(position) - margin);
      renderWindow();
    }
  }

  function restoreReaderAnchor(anchor) {
    if (!anchor || anchor.index === undefined) return;
    const position = state.filtered.indexOf(anchor.index);
    if (position < 0) return;
    if (anchor.atEnd) {
      const scroller = $("result-list");
      scroller.scrollTop = Math.max(0, metricPrefix(metrics.count) - (scroller.clientHeight || 0));
      renderWindow();
    } else {
      scrollToReaderPosition(position);
    }
    updateReaderPosition();
  }

  // A presentation change (language columns, text size, translation mode or
  // visibility, identifiers, resize) changes row heights: re-measure the
  // whole list and keep the Reader's reading line in place, instead of
  // trusting a mix of old and new heights.
  function invalidateMetrics(anchor = undefined) {
    if (anchorView) {
      // The hidden list cannot be measured. It is laid out again on return;
      // the visible anchor lines take the new presentation now.
      anchorView.stale = true;
      metricReset(state.filtered.length);
      refreshAnchorView();
      return;
    }
    const keep = anchor !== undefined ? anchor : state.mode === "reader" ? captureReaderAnchor() : null;
    metricReset(state.filtered.length);
    renderWindow();
    if (keep) restoreReaderAnchor(keep);
    if (state.mode === "reader") updateReaderPosition();
  }

  function narrativeLabel() {
    const verifiedChapters = !!(associations.mapping && associations.mapping.associations.some(a =>
      a.status === "verified" && a.label && a.kind === "chapter"));
    return verifiedChapters
      ? "verified narrative: chapter labels only - not measured"
      : "verified narrative: none loaded";
  }

  // The local percentage names exactly what it measures. Only a verified,
  // labelled chapter association is a chapter; Unclassified, provisional
  // event groups, candidates and other unverified groupings are sections.
  // No speaker or verified narrative identity is inferred from the label.
  function isVerifiedChapterKey(key) {
    if (!key) return false;
    const entry = readerSectionCatalog().find(item => item.value === key);
    if (!entry || entry.chip !== "verified") return false;
    // A verified route or category is a verified association, not a chapter:
    // only an explicit, labelled, verified chapter association may be named
    // "% chapter" or used as verified narrative completion.
    const mapping = associations.mapping;
    return !!(mapping && mapping.associations.some(a =>
      a.status === "verified" && a.label && a.kind === "chapter" && (a.kind + ":" + a.id) === key));
  }

  function readerScopeSuffix() {
    if (!state.readerChapter) return "% corpus";
    return isVerifiedChapterKey(state.readerChapter) ? "% chapter" : "% section";
  }

  function updateReaderPosition(fixedPosition) {
    // Anchor lines are a side view: they never move the reading position.
    if (state.mode !== "reader" || anchorView) return;
    const position = fixedPosition === undefined ? readingLinePosition() : fixedPosition;
    if (position < 0) {
      $("reader-position-label").textContent = "No lines";
      $("reader-position-percent").textContent = "0" + readerScopeSuffix();
      $("reader-position-line").textContent = "Line 0 of 0";
      $("reader-narrative").textContent = narrativeLabel();
      return;
    }
    const index = explicitReaderDeepLinkId && state.ids.includes(explicitReaderDeepLinkId)
      ? state.ids.indexOf(explicitReaderDeepLinkId) : state.filtered[position];
    const section = primarySection(index);
    // The bar measures the current section; the corpus position stays in
    // lastLinePercent for the shared reading state.
    const chapterLocal = state.mode === "reader" && !!state.readerChapter;
    const percent = chapterLocal && state.filtered.length
      ? ((position + 1) / state.filtered.length) * 100
      : state.ids.length ? ((index + 1) / state.ids.length) * 100 : 0;
    $("reader-position-label").textContent = section.label;
    const chip = $("reader-position-chip");
    chip.className = "evidence-chip " + section.chip;
    chip.textContent = section.chip === "unknown" ? "unclassified" : section.chip;
    $("reader-progress-fill").style.width = Math.min(100, percent).toFixed(2) + "%";
    $("reader-position-percent").textContent = Math.round(percent) + (chapterLocal ? readerScopeSuffix() : "% corpus");
    $("reader-position-line").textContent = "Line " + number(position + 1) + " of " + number(state.filtered.length);
    $("reader-narrative").textContent = narrativeLabel();
    updateReaderTocCurrent(section.key);
    if (state.readerChapter) chapterPositions[state.readerChapter] = state.ids[index];
    state.readerAnchor = index;
    state.lastLineId = state.ids[index];
    if (state.navTarget && state.navTarget !== state.lastLineId && !explicitReaderDeepLinkId) state.navTarget = null;
    state.lastLinePercent = state.ids.length ? Math.min(1, Math.max(0, (index + 1) / state.ids.length)) : 0;
    updateReaderDeepLink({ type: "line", value: state.lastLineId });
    scheduleReadingSave();
  }

  function updateReaderDeepLink(target) {
    const api = readerApi();
    if (!api || !globalThis.location || !globalThis.history || typeof globalThis.history.replaceState !== "function") return;
    if (pendingReaderDeepLinkHash) return;
    const hash = api.deepLinkHash(target);
    if (!hash || globalThis.location.hash === hash) return;
    try {
      const url = new URL(globalThis.location.href);
      url.hash = hash;
      globalThis.history.replaceState(null, "", url.href);
    } catch { /* deep links are optional in restricted browser contexts */ }
  }

  function clearPendingReaderDeepLink() {
    pendingReaderDeepLinkHash = "";
    readerDeepLinkFailed = false;
    explicitReaderDeepLinkId = null;
  }

  // The user moved the list. The position now follows the list again instead
  // of the linked line, and a link that could not be resolved stops holding
  // back saves. A link still waiting for its source is left alone.
  function releaseReaderLink() {
    if (state.mode !== "reader" || anchorView) return;
    explicitReaderDeepLinkId = null;
    if (readerDeepLinkFailed && state.ids.length) clearPendingReaderDeepLink();
  }

  // Keys the browser itself turns into scrolling of the focused list.
  function isNativeScrollKey(event, tag) {
    const { key } = event;
    if (event.altKey) return false;
    if (event.ctrlKey || event.metaKey) return ["Home", "End", "ArrowUp", "ArrowDown"].includes(key);
    if (key === " ") return !["BUTTON", "SUMMARY"].includes(tag); // Space presses those
    return ["PageDown", "PageUp", "Home", "End"].includes(key);
  }

  function restoreReaderDeepLink() {
    const api = readerApi();
    if (!pendingReaderDeepLinkHash) return null;
    const fail = message => {
      if (readingSaveTimer) { clearTimeout(readingSaveTimer); readingSaveTimer = null; }
      if (state.mode === "reader") setMode("research", { persist: false, silent: true });
      readerDeepLinkFailed = true;
      readerDeepLinkNotice = message;
      toast(message);
      return false;
    };
    let target;
    try { target = api ? api.parseDeepLink(pendingReaderDeepLinkHash) : null; } catch { target = null; }
    if (!target) return fail("This Reader link is invalid. No record was selected.");
    if (!state.ids.length) return false;
    const index = target.type === "line"
      ? state.ids.indexOf(target.value)
      : state.ids.findIndex((_, i) => sectionKeysAt(i).includes(target.value));
    if (index < 0) return fail("This Reader link target is not present in the loaded dataset. No record was selected.");
    closeAnchorView({ restore: false });
    setMode("reader", { persist: true, silent: true });
    state.readerChapter = primarySection(index).key;
    // A deep link is an explicit navigation request, so filters from a prior
    // session must not hide its stable target.
    state.query = ""; state.coverage = ""; state.groupFilter = "";
    state.languageFilter = ""; state.chapter = ""; state.sort = "resource";
    applyFilters();
    const position = state.filtered.indexOf(index);
    if (position < 0) return false;
    scrollToReaderPosition(position);
    state.navTarget = state.ids[index];
    explicitReaderDeepLinkId = state.ids[index];
    updateReaderPosition(position);
    pendingReaderDeepLinkHash = "";
    updateReaderDeepLink({ type: "line", value: state.ids[index] });
    renderReaderToc();
    updateChapterNav();
    renderWindow();
    return true;
  }

  function scheduleReadingSave() {
    if (readerDeepLinkFailed) return;
    if (readingSaveTimer) clearTimeout(readingSaveTimer);
    readingSaveTimer = setTimeout(() => { readingSaveTimer = null; saveReadingState(); saveChapterPositions(); }, 350);
  }

  // ---- Reader keyboard and navigation ------------------------------------
  function stepReading(delta) {
    const position = readingLinePosition();
    if (position < 0) return;
    const next = Math.max(0, Math.min(state.filtered.length - 1, position + delta));
    clearPendingReaderDeepLink();
    scrollToReaderPosition(next);
    updateReaderPosition();
  }

  function jumpReaderSection(direction) {
    const position = readingLinePosition();
    if (position < 0) return;
    const current = primarySection(state.filtered[position]).key;
    let target = -1;
    if (direction > 0) {
      for (let p = position + 1; p < state.filtered.length; p++) {
        if (primarySection(state.filtered[p]).key !== current) { target = p; break; }
      }
    } else {
      for (let p = position - 1; p >= 0; p--) {
        const key = primarySection(state.filtered[p]).key;
        if (key !== current) {
          let start = p;
          while (start > 0 && primarySection(state.filtered[start - 1]).key === key) start--;
          target = start;
          break;
        }
      }
    }
    if (target < 0) return;
    scrollToRowTop(target);
    updateReaderPosition();
  }

  function toggleReadingLineTranslation() {
    const position = readingLinePosition();
    if (position < 0) return;
    const index = state.filtered[position];
    const row = [...($("virtual-window").children || [])]
      .find(child => child.dataset && child.dataset.index === String(index));
    const control = row && [...(row.children || [])]
      .find(child => String(child.className || "").split(" ").includes("reader-reveal"));
    if (control && typeof control.click === "function") { control.click(); return; }
    if (revealedTranslations.has(index)) revealedTranslations.delete(index);
    else revealedTranslations.add(index);
    renderWindow();
    updateReaderPosition();
  }

  function showReaderContents() {
    if (state.readerFocus) {
      state.readerFocus = false;
      writePreference(PREFERENCES.readerFocus, "off");
      applyReaderPreferences();
      invalidateMetrics();
    }
    const narrow = typeof innerWidth === "number" && innerWidth < 901;
    if (narrow) {
      if ($("sidebar")) $("sidebar").classList.add("is-open");
      if ($("mobile-filter-toggle")) $("mobile-filter-toggle").setAttribute("aria-expanded", "true");
      if ($("reader-contents")) $("reader-contents").setAttribute("aria-expanded", "true");
    }
    const first = [...($("reader-toc").children || [])]
      .find(child => String(child.className || "").includes("reader-toc-entry"));
    if (first && typeof first.focus === "function") first.focus();
    else toast("The contents are empty until dialogue is loaded.");
  }

  function readerKeydown(event) {
    if (state.mode !== "reader") return;
    const target = event.target || {};
    const tag = (target.tagName || "").toUpperCase();
    if (["INPUT", "SELECT", "TEXTAREA"].includes(tag) || target.isContentEditable) return;
    if (isNativeScrollKey(event, tag)) {
      releaseReaderLink();
      // The scroll itself reports the new position. At either end there is
      // none, so the position is read once more here.
      requestAnimationFrame(() => updateReaderPosition());
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return; // browser shortcuts
    const prevent = () => { if (event.preventDefault) event.preventDefault(); };
    const key = event.key;
    if (key === "j" || key === "ArrowDown") { prevent(); stepReading(1); }
    else if (key === "k" || key === "ArrowUp") { prevent(); stepReading(-1); }
    else if (key === "]") { prevent(); stepReaderChapter(1); }
    else if (key === "[") { prevent(); stepReaderChapter(-1); }
    else if (key === "t") { prevent(); toggleReadingLineTranslation(); }
    else if (key === "g") { prevent(); showReaderContents(); }
  }


  // ---- Cross-mode navigation --------------------------------------------
  // Explicit navigation uses stable line IDs, unlike an ordinary mode switch:
  // it opens a mode at one entry and leaves the other modes' sessions intact.

  let storyEntryKeys = null;

  function storyEntryValues() {
    if (!storyEntryKeys) {
      const entries = chapterEntries();
      storyEntryKeys = new Set([
        ...entries.chapters.map(entry => entry.value),
        ...entries.candidates.map(entry => entry.value),
        ...entries.provisional.map(entry => entry.value)
      ]);
    }
    return storyEntryKeys;
  }

  function storyEntryFor(index) {
    const key = primarySection(index).key;
    if (key === "unclassified") return null;
    return storyEntryValues().has(key) ? key : null;
  }

  function readInContext(index) {
    if (index < 0 || index >= state.ids.length) return false;
    closeAnchorView({ restore: false });
    clearPendingReaderDeepLink();
    const lineId = state.ids[index];
    const chapter = primarySection(index).key;
    setMode("reader");
    // Explicit navigation overrides the mode's own restored chapter.
    state.readerChapter = chapter;
    applyFilters();
    if (!state.filtered.includes(index)) {
      // Navigation must land on the entry: Reader's own filters are not
      // user-facing in this mode, so they are neutralised if they exclude it.
      state.query = ""; state.coverage = ""; state.groupFilter = ""; state.languageFilter = ""; state.chapter = ""; state.sort = "resource";
      applyFilters();
    }
    const position = state.filtered.indexOf(index);
    if (position >= 0) scrollToReaderPosition(position);
    state.navTarget = lineId;
    updateReaderPosition();
    renderReaderToc();
    updateChapterNav();
    renderWindow();
    toast("Opened in Reader at " + lineId);
    return true;
  }

  function openInStory(index) {
    const key = storyEntryFor(index);
    if (!key) { toast("No established Story association for this line"); return false; }
    setMode("story");
    selectStory(key);
    const position = state.filtered.indexOf(index);
    if (position >= 0) scrollToRowTop(position);
    state.navTarget = state.ids[index];
    renderWindow();
    toast("Opened in Story");
    return true;
  }

  function inspectInResearch(index) {
    if (index < 0 || index >= state.ids.length) return false;
    setMode("research");
    // The Research session is restored unchanged; an entry its filters
    // exclude is shown as an explicit reveal instead of changing the filters.
    const visible = state.filtered.includes(index);
    state.reveal = visible ? null : index;
    if (!visible) applyFilters();
    const position = state.filtered.indexOf(index);
    if (position >= 0) scrollToRowTop(position);
    state.navTarget = state.ids[index];
    renderWindow();
    // The supplementary catalogue can be far below the virtualized list.
    // Move keyboard focus and the page as well as the list's internal scroll.
    const resultList = $("result-list");
    if (resultList) {
      if (typeof resultList.focus === "function") resultList.focus({ preventScroll: true });
      if (typeof resultList.scrollIntoView === "function") resultList.scrollIntoView({ block: "start", inline: "nearest" });
    }
    toast(visible ? "Opened in Research" : "Opened in Research - outside the current filters");
    return true;
  }
  // ---- Reader preferences ------------------------------------------------
  function applyReaderPreferences() {
    const root = document.documentElement;
    if (root && root.style && typeof root.style.setProperty === "function") {
      root.style.setProperty("--reader-size", state.readerSize + "px");
      root.style.setProperty("--reader-measure", state.readerMeasure);
    }
    if (root && root.dataset) root.dataset.readerFocus = state.readerFocus ? "true" : "false";
    const set = (id, value) => { const node = $(id); if (node) node.value = value; };
    set("reader-language", String(readerPrimary()));
    set("reader-translation", state.readerTranslation);
    set("reader-visibility", state.readerReveal);
    set("reader-measure", state.readerMeasure);
    const focus = $("reader-focus");
    if (focus) focus.setAttribute("aria-pressed", String(state.readerFocus));
    const down = $("reader-size-down"), up = $("reader-size-up");
    if (down) down.disabled = state.readerSize <= READER_SIZES[0];
    if (up) up.disabled = state.readerSize >= READER_SIZES[READER_SIZES.length - 1];
  }

  // Options for languages the loaded dataset does not carry are disabled;
  // the visible selection falls back without overwriting the preference.
  function updateReaderLanguageOptions() {
    const select = $("reader-language");
    if (!select) return;
    const tags = state.languages.length ? state.languages : LANGUAGE_ORDER;
    for (const option of select.children || []) {
      const tag = LANGUAGE_ORDER[Number(option.value)];
      if (tag) option.disabled = !tags.includes(tag);
    }
    select.value = String(readerPrimary());
  }

  // ---- Chapter-scoped reading -------------------------------------------
  // Reader reads one evidence-graded section at a time (verified chapter,
  // candidate, provisional event group or Unclassified). Positions are
  // remembered per chapter as stable line IDs, and the whole corpus stays in
  // memory: changing chapter is a filter, never a reload.
  const CHAPTER_POSITIONS_KEY = "eigetsu-dialogue-reader-chapters";
  let chapterPositions = {};

  // Chapter positions are per dataset: the same chapter key in another
  // container must not inherit a line ID that does not exist there. A legacy
  // flat map (one dataset per install) is adopted for the current dataset.
  function chapterDatasetKey() {
    const dataset = datasetIdentity();
    return dataset ? dataset.name + "@" + dataset.version : "unloaded";
  }

  function loadChapterPositions() {
    try {
      const raw = localStorage.getItem(CHAPTER_POSITIONS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      const store = parsed.datasets && typeof parsed.datasets === "object" ? parsed.datasets[chapterDatasetKey()] : parsed;
      if (!store || typeof store !== "object" || Array.isArray(store)) return {};
      const clean = {};
      for (const [key, value] of Object.entries(store).slice(0, 200)) {
        if (typeof key === "string" && key.length <= 200 && typeof value === "string" && value.length <= 200) clean[key] = value;
      }
      return clean;
    } catch { return {}; }
  }

  function saveChapterPositions() {
    try {
      const raw = localStorage.getItem(CHAPTER_POSITIONS_KEY);
      let parsed = null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
      const datasets = parsed && typeof parsed === "object" && parsed.datasets && typeof parsed.datasets === "object" ? parsed.datasets : {};
      datasets[chapterDatasetKey()] = chapterPositions;
      localStorage.setItem(CHAPTER_POSITIONS_KEY, JSON.stringify({ datasets }));
    } catch { /* blocked storage */ }
  }

  // Swaps in the current dataset's positions without replacing the object
  // other code and the tests hold a reference to.
  function reloadChapterPositions() {
    for (const key of Object.keys(chapterPositions)) delete chapterPositions[key];
    Object.assign(chapterPositions, loadChapterPositions());
  }

  function readerChapterEntries() {
    return readerSectionCatalog().filter(entry => entry.count > 0);
  }

  function readerChapterIndex() {
    return readerChapterEntries().findIndex(entry => entry.value === state.readerChapter);
  }

  function ensureReaderChapter() {
    const entries = readerChapterEntries();
    if (!entries.length) return null;
    if (!entries.some(entry => entry.value === state.readerChapter)) state.readerChapter = entries[0].value;
    return state.readerChapter;
  }

  function updateChapterNav() {
    const entries = readerChapterEntries();
    const at = readerChapterIndex();
    if ($("reader-prev-chapter")) $("reader-prev-chapter").disabled = at <= 0;
    if ($("reader-next-chapter")) $("reader-next-chapter").disabled = at < 0 || at >= entries.length - 1;
  }

  function selectReaderChapter(value, options = {}) {
    const entries = readerChapterEntries();
    if (!entries.some(entry => entry.value === value)) return false;
    // Choosing the current section while anchors are open means "back to it".
    if (state.readerChapter === value && !options.line) { closeAnchorView(); return true; }
    closeAnchorView({ restore: false });
    clearPendingReaderDeepLink();
    // Read the remembered position before applyFilters updates the map for
    // the chapter being entered.
    const remembered = options.line || chapterPositions[value] || null;
    state.readerChapter = value;
    state.navTarget = options.line || null;
    applyFilters();
    const lineId = remembered;
    const index = lineId ? state.ids.indexOf(lineId) : -1;
    const position = index >= 0 ? state.filtered.indexOf(index) : 0;
    if (position >= 0) scrollToReaderPosition(position);
    updateReaderPosition();
    if (!options.line) updateReaderDeepLink({ type: "section", value });
    saveChapterPositions();
    renderReaderToc();
    updateChapterNav();
    return true;
  }

  function stepReaderChapter(delta) {
    const entries = readerChapterEntries();
    if (!entries.length) return false;
    const at = readerChapterIndex();
    const next = at < 0 ? 0 : Math.max(0, Math.min(entries.length - 1, at + delta));
    if (next === at) return false;
    return selectReaderChapter(entries[next].value);
  }

  function updateReaderMeta() {
    const title = $("reader-title");
    if (title) title.textContent = hosted.manifest ? hosted.manifest.dataset + " · Dialogue" : (state.sourceName ? "Fate/Samurai Remnant · Dialogue" : "Dialogue");
    const chip = $("reader-source-chip");
    if (chip) {
      const kind = hosted.manifest && hosted.manifest.source ? hosted.manifest.source.kind : null;
      chip.textContent = hosted.manifest ? "hosted" + (kind === "synthetic" ? " · synthetic" : "") : (state.sourceName ? "local" : "no source");
    }
    const total = $("reader-line-total");
    if (total) total.textContent = number(state.ids.length) + " lines";
    const order = $("reader-order-note");
    if (order) order.textContent = anchorView ? ANCHOR_NOTE : state.sort === "event" ? "Event ID order (display only) · no verified story sequence" : "Resource order · no verified story sequence";
  }

  // The translation of one line: an icon-only control for the row that holds the
  // nameplate, and the text it opens under the paragraph. The control is named
  // in words for assistive technology and in its tooltip.
  function translationParts({ id, tag, language, text, query, expanded, card, onToggle }) {
    const code = LANGUAGE_ORDER[language];
    const control = element("button", "reader-reveal");
    control.type = "button";
    control.setAttribute("aria-controls", id);
    const svg = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(svg, "svg");
    icon.setAttribute("class", "icon");
    icon.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(svg, "use");
    use.setAttribute("href", "#i-translate");
    icon.append(use);
    control.append(icon);
    const sync = () => {
      const label = (expanded ? "Hide " : "Show ") + LANGUAGE_ENGLISH[code] + " translation";
      control.setAttribute("aria-expanded", String(expanded));
      control.setAttribute("aria-label", label);
      control.title = label;
      card.classList.toggle("revealed", expanded);
    };
    sync();
    control.addEventListener("click", () => {
      expanded = !expanded;
      sync();
      onToggle(expanded);
    });
    const secondary = element(tag, "reader-secondary" + (language === 0 ? " ja" : ""));
    secondary.id = id;
    secondary.lang = code;
    const body = element("span", "reader-translation-text");
    appendFormatted(body, text, query, true);
    secondary.append(element("span", "reader-translation-language", LANGUAGE_SHORT[code]), body);
    return { control, secondary };
  }

  function renderReaderRow(index, position) {
    const primary = readerPrimary();
    const card = element("article", "reader-line virtual-row");
    card.dataset.index = String(index);
    if (state.navTarget && state.ids[index] === state.navTarget) card.classList.add("nav-target");
    // A section heading opens each run of lines that share the same section -
    // a named section is never hidden silently.
    const section = primarySection(index);
    const previous = position > 0 ? primarySection(state.filtered[position - 1]) : null;
    if (!previous || previous.key !== section.key) {
      const head = element("header", "reader-section-head");
      head.append(element("h2", "reader-section-title", section.label), evidenceChip(section.chip));
      if (section.note) head.append(element("p", "reader-section-note", section.note));
      card.append(head);
    }
    // Verified speaker labels only; no association means nothing is shown.
    const speakers = verifiedSpeakers(index);
    if (speakers.length) card.append(element("p", "reader-speaker", speakers.join(", ")));
    const nameplate = readerNameplateNode(index);
    if (nameplate) card.append(nameplate);
    if (speakers.length || nameplate) card.classList.add("has-name");
    const text = (state.texts[primary] && state.texts[primary][index]) || "";
    const line = element("p", "reader-primary" + (primary === 0 ? " ja" : ""));
    if (isPlaceholderText(text)) {
      line.classList.add("missing");
      line.textContent = MISSING_TEXT;
    } else {
      line.lang = LANGUAGE_ORDER[primary];
      appendFormatted(line, text, searchQuery(), true);
    }
    const translation = state.readerReveal === "hidden" ? null : translationFor(index, primary);
    if (!translation) { card.append(line); return card; }
    const { control, secondary } = translationParts({
      id: "reader-translation-" + index, tag: "div", language: translation.language, text: translation.text,
      query: searchQuery(), expanded: state.readerReveal === "always" || revealedTranslations.has(index), card,
      onToggle: open => {
        if (open) revealedTranslations.add(index); else revealedTranslations.delete(index);
        // The revealed translation is in flow: its annotations grow the row.
        // The row height changed: keep the Fenwick index accurate at the
        // filtered position, not the source-line index.
        const height = card.offsetHeight || 0;
        const at = state.filtered.indexOf(index);
        if (height > 0 && at >= 0) metricSet(at, height + rowGap());
        const spacer = $("virtual-spacer");
        if (spacer) spacer.style.height = metricPrefix(metrics.count) + "px";
      }
    });
    // Reading and focus order follow the screen: name, control, text, translation.
    card.append(control, line, secondary);
    return card;
  }

  // ---- Worker ------------------------------------------------------------
  // A new selection terminates the previous worker, and every message is
  // additionally gated by the selection token so an obsolete parse can never
  // commit corpus or metadata over a newer selection.
  let worker = null;
  function stopWorker() {
    if (worker) { worker.terminate(); worker = null; }
  }

  function startWorker(token, candidate) {
    if (!isPendingSelection(token)) return null;
    stopWorker();
    let current;
    try {
      current = new Worker("fatesr-worker.js");
    } catch (error) {
      if (isCurrentSelection(token)) {
        toast("Worker could not start: " + (error && error.message ? error.message : error));
        failSelection(token, "Worker could not start: " + (error && error.message ? error.message : error));
      }
      return null;
    }
    worker = current;
    // Messages from an older, terminated worker or superseded token are ignored.
    current.addEventListener("message", event => {
      if (worker !== current || !isPendingSelection(token)) return;
      const data = event.data || {};
      if (data.token !== undefined && data.token !== token) return;
      if (data.type === "progress") {
        updateProgress(token, data.total ? data.read / data.total : 0);
      } else if (data.type === "done") {
        commitLocalSource(token, data, candidate);
      } else if (data.type === "error") {
        toast("Could not read the container: " + data.message);
        failSelection(token, "Could not read the container: " + data.message);
      }
    });
    current.addEventListener("error", event => {
      if (worker !== current || !isPendingSelection(token)) return;
      const message = "Worker error: " + (event.message || "the worker could not start");
      toast(message);
      failSelection(token, message);
    });
    return current;
  }

  // Atomic commit: corpus, source identity, framing, status and reading state
  // change together only after a valid parse of the still-current token.
  function commitLocalSource(token, data, candidate) {
    if (!isPendingSelection(token)) return;
    const file = candidate.file;
    const path = candidate.path || "";
    const kind = candidate.kind;
    closeAnchorView({ restore: false });
    const mappingChanged = !!(associations.mapping &&
      (file.size !== state.sourceSize || file.name !== state.sourceName));
    if (hosted.manifest) clearHosted();
    Object.assign(state, {
      ids: data.ids, groupStarts: data.groupStarts, lineNumbers: data.lineNumbers, eventIds: data.eventIds,
      texts: data.texts, keys: data.keys, plainKeys: data.plainKeys || [], languages: data.languages,
      nameplates: Array.isArray(data.nameplates) ? data.nameplates : [],
      nameplateTable: data.nameplateTable || null,
      nameplateInfo: data.nameplateInfo || null,
      sourceSize: file.size, sourceName: file.name
    });
    if (mappingChanged) applyAssociations(null);
    activeSourceKind = kind;
    localFolderNote = candidate.note || (kind === "file"
      ? "Single container: " + (path || file.name) +
        " loaded. It is not remembered after a refresh; open the local game folder to restore automatically."
      : "Dialogue container loaded from the folder.");
    selection.committed = { token, kind, name: file.name, size: file.size, path };
    selection.pending = null;
    selection.failure = "";
    localFolderDetail = "";
    bindCatalogueToSource(token, kind === "folder" ? "" :
      "No catalogue for this file. A local ARCH archive can be selected here; Story and Reader contents work without one.");
    setSourceLabel(kind);
    renderSourceStatus();
    // Chapter positions belong to this dataset now.
    reloadChapterPositions();
    clearReveal();
    resetModePositions();
    if ($("source-name")) $("source-name").textContent = path || file.name;
    if ($("source-size")) $("source-size").textContent = (file.size / 1048576).toFixed(1) + " MB · read locally";
    hideProgress(token);
    renderStats(data.stats, data.timings);
    rebuildProvisional();
    applyFilters();
    updateReaderMeta();
    updateReaderLanguageOptions();
    if (state.mode === "reader") renderReaderToc();
    restoreReadingState();
    updateReaderPosition();
    if ($("drop-zone")) $("drop-zone").hidden = true; // the source area collapses after loading
    toast("Loaded " + number(data.stats.lines) + " lines from " + number(data.stats.entries) + " resources");
    if (readerDeepLinkNotice) { toast(readerDeepLinkNotice); readerDeepLinkNotice = ""; }
    // Folder persistence is a post-commit consequence of a validated parse.
    // Malformed, canceled, stale or newer selections never reach this point.
    if (candidate.persistence) applyFolderPersistence(token, candidate);
    // The catalogue of this same folder. It is validated on its own, and a
    // failure never disturbs the dialogue that was just committed.
    if (kind === "folder") void autoLoadCatalogue(token, candidate);
  }

  // Every folder route (picker, remembered shortcut, reconnect, file-list
  // fallback, drop) attaches its persistence intent to the pending parse.
  // It is invoked only after commitLocalSource commits that exact candidate.
  function applyFolderPersistence(token, candidate) {
    const intent = candidate.persistence;
    if (!intent || !isCommittedFolder(token, candidate)) return;
    if (intent.mode === "folder") void saveFolder(intent.handle, intent.container, token, candidate);
    else if (intent.mode === "index") void saveIndexOnly(intent.container, intent.folderName, token, candidate);
    else if (intent.note && isCurrentSelection(token)) attemptStatus(intent.note, token);
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---- Shared text interpretation ---------------------------------------
  // text-format.js parses the game's inline control codes. Raw strings are
  // never modified: verified ruby renders as native ruby markup, every
  // unverified command stays a visible, inspectable marker, and Research
  // keeps the raw text.
  const textFormatApi = () => globalThis.DialogueTextFormat || null;

  // Maps query matches over the interpreted text (ruby base, controls
  // omitted; plus the pause-as-space variant) back to [start, end) ranges
  // inside each parsed segment, so a match spanning a control is marked on
  // the visible text on both sides.
  function segmentMatchRanges(segments, query) {
    const ranges = new Map();
    const addOffset = (index, offset) => {
      if (!ranges.has(index)) ranges.set(index, []);
      const list = ranges.get(index);
      const last = list[list.length - 1];
      if (last && offset <= last[1]) {
        if (offset + 1 > last[1]) last[1] = offset + 1;
      } else {
        list.push([offset, offset + 1]);
      }
    };
    for (const spaced of [false, true]) {
      let plain = "";
      const origin = [];
      segments.forEach((segment, index) => {
        let piece = "";
        if (segment.kind === "ruby") piece = segment.base;
        else if (segment.kind === "command") {
          if (spaced && segment.presentation === "pause" && segment.pause && segment.pause.betweenWords) piece = " ";
        } else piece = segment.raw;
        for (let at = 0; at < piece.length; at++) {
          origin.push(segment.kind === "command" ? [index, -1] : [index, at]);
          plain += piece[at];
        }
      });
      for (const [start, end] of matchRanges(plain, query)) {
        for (let at = start; at < end; at++) {
          const [index, offset] = origin[at];
          if (offset >= 0) addOffset(index, offset);
        }
      }
    }
    for (const list of ranges.values()) {
      list.sort((a, b) => a[0] - b[0]);
      let write = 0;
      for (let k = 0; k < list.length; k++) {
        if (write > 0 && list[write - 1][1] >= list[k][0]) {
          if (list[k][1] > list[write - 1][1]) list[write - 1][1] = list[k][1];
        } else {
          list[write++] = list[k];
        }
      }
      list.length = write;
    }
    return ranges;
  }

  function markerLabel(segment) {
    if (segment.presentation === "ui-glyph") {
      return "UI glyph " + segment.raw + ", button or icon identity not verified";
    }
    if (segment.code === "83" || segment.code === "84" || segment.code === "8C") {
      return "control " + segment.raw + ", wrapper " + (segment.code === "8C" ? "end" : "start") + "; meaning not verified";
    }
    if (segment.presentation === "ruby") {
      return "control " + segment.raw + ", unpaired ruby delimiter; meaning not verified";
    }
    return "control " + segment.raw + ", meaning not verified";
  }

  function appendFormatted(parent, text, query, focusable) {
    const api = textFormatApi();
    if (!api) { parent.textContent = text; return; }
    let parsed;
    try { parsed = api.parseText(text); } catch { parsed = null; }
    if (!parsed) { parent.textContent = text; return; }
    // A string without formatting keeps the plain fast path.
    if (parsed.segments.length === 1 && parsed.segments[0].kind === "text") {
      if (query) highlight(parent, text, query);
      else parent.textContent = text;
      return;
    }
    const marked = query ? segmentMatchRanges(parsed.segments, query) : null;
    const containers = [parent];
    const current = () => containers[containers.length - 1];
    parsed.segments.forEach((segment, index) => {
      const ranges = marked && marked.get(index);
      const host = current();
      if (segment.kind === "ruby") {
        const ruby = element("ruby", "dialogue-ruby");
        const base = element("span", "ruby-base");
        renderText(base, segment.base, ranges);
        ruby.append(base);
        if (segment.reading) {
          const rt = element("rt");
          renderText(rt, segment.reading, query ? matchRanges(segment.reading, query) : null);
          ruby.append(rt);
        }
        host.append(ruby);
      } else if (segment.kind === "command") {
        if (segment.annotationRole === "open") {
          const close = parsed.segments[segment.annotationPartner];
          const closeRaw = close ? close.raw : "^81";
          const span = element("span", "dialogue-annotation");
          span.dataset.code = segment.code + ":" + (close ? close.code : "81");
          span.dataset.openCode = segment.code;
          if (close) span.dataset.closeCode = close.code;
          span.title = segment.raw + " ... " + closeRaw + " - annotation/emphasis span; role strongly supported; intended style not verified";
          span.setAttribute("role", "group");
          span.setAttribute("aria-label", "annotation/emphasis span " + segment.raw + " to " + closeRaw + "; intended style not verified");
          host.append(span);
          containers.push(span);
        } else if (segment.annotationRole === "close") {
          if (containers.length > 1) containers.pop();
        } else if (segment.presentation === "pause") {
          const classes = ["text-pause"];
          if (parsed.pauseOnly) classes.push("text-pause-only");
          else if (segment.pause && segment.pause.betweenWords) classes.push("text-pause-gap");
          const pause = element("span", classes.join(" "));
          pause.dataset.code = segment.code;
          pause.title = segment.raw + " - pause/timing boundary; exact effect not verified" + (segment.note ? " (" + segment.note + ")" : "");
          pause.setAttribute("role", "img");
          pause.setAttribute("aria-label", "pause or timing boundary " + segment.raw + "; exact effect not verified");
          host.append(pause);
        } else {
          const marker = element("span", "text-control" + (segment.presentation === "ui-glyph" ? " text-control-ui" : ""), segment.raw);
          marker.dataset.code = segment.code;
          marker.dataset.presentation = segment.presentation || "marker";
          const label = markerLabel(segment);
          marker.title = segment.raw + " - " + label + (segment.note ? " (" + segment.note + ")" : "");
          marker.setAttribute("aria-label", label);
          if (focusable) marker.setAttribute("tabindex", "0");
          host.append(marker);
        }
      } else if (ranges && ranges.length) {
        appendRanges(host, segment.raw, ranges);
      } else {
        host.append(document.createTextNode(segment.raw));
      }
    });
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

  // Requests a local parse for an existing selection token (or starts one).
  // Nothing on the active source changes until the worker commits successfully.
  // `folder` is what this selection itself was given - a directory handle or a
  // file listing - so later reads never borrow another folder's access.
  function loadFile(file, path, sourceKind, token, note, persistence = null, folder = null) {
    if (!file) return;
    const activeToken = token === undefined ? beginSelection(sourceKind || (path ? "folder" : "file")) : token;
    if (!isCurrentSelection(activeToken)) return;
    const kind = sourceKind || (path ? "folder" : "file");
    const candidate = { file, path: path || "", kind, note, persistence, folder };
    selection.pending = { token: activeToken, ...candidate };
    selection.failure = "";
    attemptStatus("Reading " + (path || file.name) + "…", activeToken);
    showProgress(activeToken);
    const current = startWorker(activeToken, candidate);
    if (current) current.postMessage({ type: "load", file, token: activeToken });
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
  const ASSOCIATION_STATUSES = ["verified", "strongly-supported", "hypothesis", "unknown", "conflicting"];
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
    readerCatalog = null;
    storyEntryKeys = null;
    sectionKeys = null;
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
    if (state.mode === "reader") renderReaderToc();
    const status = $("mapping-status");
    if (status) {
      status.hidden = !mapping;
      if (mapping) {
        const verified = mapping.associations.filter(a => a.status === "verified" && a.label && a.kind === "chapter").length;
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
    readerCatalog = null;
    storyEntryKeys = null;
    sectionKeys = null;
    state.provisional = new Map();
    for (const eventId of state.eventIds) {
      const major = majorOf(eventId);
      if (major) state.provisional.set(major, (state.provisional.get(major) || 0) + 1);
    }
    refreshChapterOptions();
  }

  // A chapter filter selects exactly the lines whose canonical association
  // set contains it - the same set the outline counts and the Reader scopes.
  function matchesChapter(index) {
    return sectionKeysAt(index).includes(state.chapter);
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
    const chapters = verified.filter(a => a.kind === "chapter");
    const context = verified.filter(a => a.kind !== "chapter");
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

  // Framing follows the explicit kind of the committed active source:
  // "none", "file", "folder" or "hosted". Never infer a game folder from a
  // standalone file, and never claim a source before an accepted load.
  function setSourceLabel(kind) {
    const active = kind || "none";
    document.documentElement.dataset.dialogueSource = active;
    const isHosted = active === "hosted";
    const synthetic = isHosted && !!(hosted.manifest && hosted.manifest.source && hosted.manifest.source.kind === "synthetic");
    const copy = {
      none: {
        heading: "Choose a source",
        title: "Dialogue source viewer",
        intro: "No source loaded. Open your local game folder, load a single .bin container, or read a public hosted dataset. Read locally; nothing is uploaded."
      },
      folder: {
        heading: "Game folder",
        title: "Dialogue from the game folder",
        intro: "Open your installation once and read every language side by side, without extracting or converting anything."
      },
      file: {
        heading: "Local file",
        title: "Dialogue from the local file",
        intro: "Reading a single .bin container directly. It is not remembered after a refresh; open the local game folder separately to restore automatically. Text only, read locally, nothing is uploaded."
      },
      hosted: {
        heading: synthetic ? "Hosted synthetic dataset" : "Hosted dataset",
        title: "Dialogue from the hosted dataset",
        intro: synthetic
          ? "Read a hosted dataset that its manifest declares synthetic. Text only, read-only; nothing is uploaded."
          : "Read a hosted dataset without game files. Text only, read-only; nothing is uploaded."
      }
    }[active];
    const eyebrow = $("source-eyebrow");
    // The eyebrow keeps its decorative dot; only the trailing text changes.
    if (eyebrow && eyebrow.lastChild && typeof eyebrow.lastChild.textContent === "string") {
      const mode = { story: "Story", reader: "Reader", research: "Research" }[state.mode] || "Research";
      eyebrow.lastChild.textContent = " " + mode + " Mode · " + (isHosted ? "Hosted source" : "Local source");
    }
    const title = $("source-title");
    if (title) title.textContent = copy.title;
    const heading = $("source-heading");
    if (heading) heading.textContent = copy.heading;
    const intro = $("source-intro");
    if (intro) intro.textContent = copy.intro;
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
    activeSourceKind = "none";
    localFolderNote = "No game folder selected.";
    setSourceLabel("none");
    hostedStatus("No hosted dataset loaded.");
    renderSourceStatus();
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
    readerCatalog = null;
    storyEntryKeys = null;
    sectionKeys = null;
    associations.mapping = distinct.size ? { hosted: true, associations: [...distinct.values()] } : null;
    associations.byLine = byLine;
    refreshChapterOptions();
    applyFilters();
    if (state.mode === "reader") renderReaderToc();
    const status = $("mapping-status");
    if (status) {
      status.hidden = !associations.mapping;
      if (associations.mapping) {
        const verified = [...distinct.values()].filter(a => a.status === "verified" && a.label && a.kind === "chapter").length;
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
    if (hosted.manifest) return { name: hosted.manifest.dataset, version: hosted.manifest.version };
    // A local container is a dataset too: the container file name and size
    // survive a reload (the folder itself is remembered separately), so the
    // reading position can be restored for it as well.
    if (state.sourceName) {
      const base = String(state.sourceName).split(/[\\/]/).pop() || "container";
      const clean = (base.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[^A-Za-z0-9]+/, "") || "container").slice(0, 48);
      return { name: "fatesr-local", version: (clean + "-" + Number(state.sourceSize || 0)).slice(0, 64) };
    }
    return null;
  }

  // Interpreted search keys for a line set (used for hosted data, whose
  // client returns texts only; the worker builds its own with the same helper).
  // A transient navigation reveal ends as soon as the user changes a filter.
  function clearReveal() {
    if (state.reveal !== null) state.reveal = null;
  }

  function plainKeysFor(texts) {
    const api = textFormatApi();
    if (!api || !texts || !texts.length) return [];
    return texts[0].map((_, i) => api.searchKey(texts.map(column => column[i] || "")));
  }

  function saveReadingState() {
    const api = readerApi();
    const dataset = datasetIdentity();
    if (!api || !dataset) return;
    try {
      const languages = state.languages.filter((tag, index) => state.enabled[index]);
      const lineId = state.lastLineId || null;
      api.save(globalThis.localStorage, {
        ...api.empty(dataset, state.mode),
        lineId,
        filters: { query: state.query, chapter: state.chapter, coverage: state.coverage, languages },
        // Real progress from the reading line's corpus position, not a placeholder.
        progress: lineId ? { lineId, percent: state.lastLinePercent || 0, updated: new Date().toISOString() } : null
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
    if (!api || !dataset) return false;
    const deepLink = restoreReaderDeepLink();
    if (deepLink !== null) {
      if (deepLink) saveReadingState();
      return deepLink;
    }
    let storage;
    try { storage = globalThis.localStorage; } catch { return false; }
    const saved = api.load(storage, dataset);
    if (!saved) return false;
    // The record is a hand-off for one mode: switch first so its filters land
    // there only, never in the other modes.
    if (saved.mode && saved.mode !== state.mode) setMode(saved.mode, { persist: true, silent: true });
    state.query = saved.filters.query;
    if ($("search")) $("search").value = saved.filters.query;
    state.coverage = saved.filters.coverage;
    if ($("coverage-filter")) $("coverage-filter").value = saved.filters.coverage;
    if (saved.filters.chapter && chapterOptionValues().includes(saved.filters.chapter)) {
      state.chapter = saved.filters.chapter;
      $("chapter-filter").value = saved.filters.chapter;
    }
    // Enabled languages hand off too: the record stores tags, not indices.
    if (saved.filters.languages.length) {
      const enabled = [false, false, false, false, false];
      for (const tag of saved.filters.languages) {
        const at = LANGUAGE_ORDER.indexOf(tag);
        if (at >= 0) enabled[at] = true;
      }
      if (enabled.some(Boolean)) {
        state.enabled = enabled;
        document.querySelectorAll("[data-language]").forEach(box => { box.checked = !!state.enabled[Number(box.dataset.language)]; });
      }
    }
    state.lastLineId = saved.lineId;
    state.lastLinePercent = saved.progress ? saved.progress.percent : 0;
    const index = saved.lineId ? state.ids.indexOf(saved.lineId) : -1;
    // Reader is chapter-scoped: the saved line selects its chapter first.
    if (state.mode === "reader" && index >= 0) state.readerChapter = primarySection(index).key;
    applyFilters();
    // Bring the saved line back into view when the filters still show it.
    const position = index >= 0 ? state.filtered.indexOf(index) : -1;
    if (position >= 0) {
      scrollToReaderPosition(position);
      state.readerAnchor = index;
    }
    syncModeControls();
    updateReaderPosition();
    saveReadingState();
    return true;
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

  // Atomic hosted commit: runs only after fetchDataset validation succeeds
  // for the still-current token, swapping corpus, identity and framing together.
  function commitHostedSource(token, result, lines, started, range) {
    if (!isPendingSelection(token)) return;
    closeAnchorView({ restore: false });
    // Hosted text replaces the current line set; a local folder mapping is
    // bound to a different container and must not leak onto it.
    associations.mapping = null;
    associations.byLine = new Map();
    clearReveal();
    resetModePositions();
    Object.assign(state, {
      ids: lines.ids,
      groupStarts: lines.groupStarts,
      lineNumbers: lines.lineNumbers,
      eventIds: lines.eventIds,
      texts: lines.texts,
      keys: lines.keys,
      plainKeys: plainKeysFor(lines.texts),
      languages: lines.languages,
      // Hosted records carry no local ARCH name tables; the hosted speaker
      // metadata stays a separate, explicitly unverified channel.
      nameplates: [],
      nameplateTable: null,
      nameplateInfo: null,
      sourceSize: 0,
      sourceName: ""
    });
    hosted.manifest = result.manifest;
    // Chapter positions are per dataset: swap in the hosted dataset's own.
    reloadChapterPositions();
    hosted.requests = result.requests;
    hosted.bytes = result.bytes;
    hosted.hashesVerified = result.hashesVerified;
    hosted.droppedLanguages = lines.droppedLanguages;
    hosted.shardsLoaded = result.shardsLoaded;
    hosted.shardsTotal = result.shardsTotal;
    hosted.complete = result.complete;
    activeSourceKind = "hosted";
    localFolderNote = "No game folder selected.";
    selection.committed = { token, kind: "hosted", name: result.manifest.dataset, size: 0, path: "" };
    selection.pending = null;
    selection.failure = "";
    bindCatalogueToSource(token, "The hosted dataset has no catalogue. A local ARCH archive can be selected here; Story and Reader contents work without one.");
    setSourceLabel("hosted");
    renderSourceStatus();
    if ($("source-name")) $("source-name").textContent = "Hosted · " + result.manifest.dataset;
    if ($("source-size")) $("source-size").textContent = result.manifest.version + " · " + result.records.length + " lines · read-only API";
    hideProgress(token);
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
    updateReaderMeta();
    updateReaderLanguageOptions();
    if (state.mode === "reader") renderReaderToc();
    restoreReadingState();
    updateReaderPosition();
    if ($("drop-zone")) $("drop-zone").hidden = true;
    hostedStatus("Hosted dataset loaded · " + result.manifest.dataset + " " + result.manifest.version +
      " · " + result.records.length + " lines · " + result.shardsLoaded + " of " + result.shardsTotal + " shards" +
      (result.manifest.source && result.manifest.source.kind === "synthetic" ? " · synthetic demo data" : "") +
      (result.hashesVerified ? " · hashes verified" : " · hashes not verified (no SubtleCrypto)") +
      (lines.droppedLanguages.length ? " · languages not shown: " + lines.droppedLanguages.join(", ") : "") +
      (!result.complete ? " · group range " + range.from + "-" + range.to + " · search covers loaded lines only" : ""));
    toast("Loaded hosted dialogue");
    if (readerDeepLinkNotice) { toast(readerDeepLinkNotice); readerDeepLinkNotice = ""; }
  }

  async function loadHosted() {
    const api = hostedApi();
    if (!api) { toast("Hosted dialogue is unavailable: the client module did not load."); return; }
    const token = beginSelection("hosted");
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
        const message = "Group range must be a number or from-to, for example 19436-19440.";
        hostedStatus(message);
        failSelection(token, message);
        return;
      }
      range = { from, to };
    }
    hostedStatus("Fetching the hosted dataset…");
    attemptStatus("Fetching the hosted dataset…", token);
    updateProgress(token, 0.1);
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
        onShard: progress => {
          if (!isCurrentSelection(token)) return;
          const message = "Reading shard " + (progress.index + 1) + " of " + progress.total + "…";
          hostedStatus(message);
          attemptStatus(message, token);
        }
      });
      if (!isCurrentSelection(token)) return;
      const lines = api.toViewerLines(result.records, result.manifest);
      commitHostedSource(token, result, lines, started, range);
    } catch (error) {
      if (!isCurrentSelection(token)) return;
      const message = error && error.name === "AbortError"
        ? "the hosted API did not answer within 60 seconds"
        : error && error.message ? error.message : String(error);
      hostedStatus("Could not load the hosted dataset: " + message);
      toast("Hosted dialogue failed: " + message);
      failSelection(token, "Could not load the hosted dataset: " + message);
    } finally {
      if (timer) clearTimeout(timer);
      hideProgress(token);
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
    // Reader is chapter-scoped; the rest of the corpus stays in memory.
    const chapterScope = state.mode === "reader" ? ensureReaderChapter() : null;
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
      if (query && !state.keys[i].includes(query) && !(state.plainKeys[i] && state.plainKeys[i].includes(query)) &&
          !(eventQuery && state.eventIds[i] && state.eventIds[i].toUpperCase().startsWith(eventQuery))) continue;
      if (groups && !groups.has(state.groupStarts[i])) continue;
      if (languageUnknown) continue;
      if (languageIndex >= 0 && isPlaceholderText(state.texts[languageIndex][i])) continue;
      const translated = !isPlaceholderText(en[i]);
      if (state.coverage === "untranslated" && (isPlaceholderText(ja[i]) || translated)) continue;
      if (state.coverage === "translated" && !translated) continue;
      if (state.chapter && state.mode !== "reader" && !matchesChapter(i)) continue;
      if (chapterScope && !sectionKeysAt(i).includes(chapterScope)) continue;
      filtered.push(i);
    }
    // Sorting is a display choice only: it never changes line text or which
    // lines match. Ties keep the original resource order.
    if (state.sort === "event") filtered.sort((a, b) => compareEventIds(state.eventIds[a], state.eventIds[b]) || a - b);
    // An explicitly navigated entry is shown even when the Research filters
    // exclude it - the session itself is never changed by navigation.
    if (state.mode === "research" && state.reveal !== null && !filtered.includes(state.reveal)) {
      const at = filtered.findIndex(value => value > state.reveal);
      if (state.sort === "resource" && at >= 0) filtered.splice(at, 0, state.reveal);
      else filtered.push(state.reveal);
    }
    state.filtered = filtered;
    $("result-count").textContent = number(filtered.length);
    const readerSearch = $("reader-search-input");
    const readerSearchStatus = $("reader-search-status");
    if (readerSearch && state.mode === "reader" && !pendingSearch && readerSearch !== document.activeElement) {
      readerSearch.value = state.query;
    }
    if (readerSearchStatus) {
      readerSearchStatus.textContent = state.mode !== "reader" ? "" : filtered.length
        ? number(filtered.length) + (filtered.length === 1 ? " matching line" : " matching lines")
        : "No matching lines. Clear the search or adjust filters.";
    }
    $("result-list").scrollTop = 0;
    metricReset(filtered.length);
    renderWindow();
    if (state.mode === "reader") updateReaderPosition();
    // Time the whole change: filtering, the height index and rendering.
    state.searchMs = performance.now() - started;
    $("search-time").textContent = state.searchMs.toFixed(1) + " ms filter + render";
    // The list behind the anchor view was filtered too; the anchors follow the
    // same filters and own the visible counts.
    if (anchorView) { anchorView.stale = true; refreshAnchorView(); }
  }

  // Normalizes like the search keys (NFKC then lowercase) while remembering
  // the original range of every produced character, so highlights are drawn
  // on the untouched original string. A cluster stays together when a later
  // code point could compose with it: combining marks with their base, and
  // Hangul jamo with their syllable - so a cluster normalizes exactly as the
  // whole string does, and key matches can always be marked.
  const COMBINING = /[\p{M}\uFF9E\uFF9F]/u;
  const HANGUL_L = /[\u1100-\u115F\uA960-\uA97C]/u;
  const HANGUL_V = /[\u1160-\u11A7]/u;
  const HANGUL_T = /[\u11A8-\u11FF]/u;

  function normalizeWithMap(text) {
    let normalized = "";
    const spans = [];
    let at = 0;
    while (at < text.length) {
      const start = at;
      const first = String.fromCodePoint(text.codePointAt(at));
      at += first.length;
      const hasL = HANGUL_L.test(first);
      let hasV = false;
      while (at < text.length) {
        const next = String.fromCodePoint(text.codePointAt(at));
        if (COMBINING.test(next)) { at += next.length; continue; }
        if (hasL && !hasV && HANGUL_V.test(next)) { hasV = true; at += next.length; continue; }
        if (hasL && hasV && HANGUL_T.test(next)) at += next.length;
        break;
      }
      const piece = text.slice(start, at).normalize("NFKC").toLowerCase();
      for (let k = 0; k < piece.length; k++) spans.push([start, at]);
      normalized += piece;
    }
    return { normalized, spans };
  }

  // Every [start, end) range where the normalized query matches, using the
  // same whole-string normalization as the search keys.
  function matchRanges(text, query) {
    const needle = query ? query.normalize("NFKC").toLowerCase() : "";
    if (!needle) return [];
    const { normalized, spans } = normalizeWithMap(text);
    const ranges = [];
    let at = 0;
    let found = normalized.indexOf(needle, at);
    while (found >= 0) {
      ranges.push([spans[found][0], spans[found + needle.length - 1][1]]);
      at = found + needle.length;
      found = normalized.indexOf(needle, at);
    }
    return ranges;
  }

  // Appends text to a parent that may already have children, wrapping the
  // given ranges in marks and leaving everything else untouched.
  function appendRanges(parent, text, ranges) {
    let last = 0;
    for (const [start, end] of ranges || []) {
      if (start > last) parent.append(document.createTextNode(text.slice(last, start)));
      parent.append(element("mark", null, text.slice(start, end)));
      last = end;
    }
    if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
  }

  // A fresh parent: no ranges means the plain text, exactly as before.
  function renderText(parent, text, ranges) {
    if (!ranges || !ranges.length) { parent.textContent = text; return; }
    appendRanges(parent, text, ranges);
  }

  function highlight(parent, text, query) {
    if (!query) { parent.textContent = text; return; }
    appendRanges(parent, text, matchRanges(text, query));
  }

  // ---- Variable-height virtual list -------------------------------------
  // Row heights are measured after rendering and kept in a Fenwick tree, so
  // offsets, the item at a scroll position and the total height are all
  // O(log n). Unmeasured rows use an estimate.
  const metrics = { count: 0, values: [], tree: [] };
  // A mode's measured average height replaces the fixed estimate after the
  // first render, so unmeasured regions start closer to the truth.
  const estimates = { research: 0, story: 0, reader: 0 };


  // The grid gap between rows is part of each row's stride. It is read from
  // the stylesheet so a CSS change can never desync the measured heights;
  // the per-mode constants are only a fallback for environments without
  // computed styles (the test harness).
  function rowGap() {
    const node = $("virtual-window");
    if (node && typeof getComputedStyle === "function") {
      const value = parseFloat(getComputedStyle(node).rowGap);
      if (Number.isFinite(value)) return value;
    }
    return state.mode === "reader" ? 0 : 12;
  }

  function estimateForMode() {
    return estimates[state.mode] || ESTIMATED_ROW;
  }

  function metricReset(count) {
    metrics.count = count;
    const estimate = estimateForMode();
    metrics.values = new Array(count).fill(estimate);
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

  // Overscan is a pixel buffer (about half a viewport), bounded in rows so the
  // DOM and memory stay bounded - not a blind increase of the row count.
  const OVERSCAN_PX = 360;
  const MAX_OVERSCAN = 12;

  function catalogueDetailActive() {
    return state.mode === "reader" && !!anchorView;
  }

  // Tabbing to a control can scroll the list, and every scroll renders the
  // rows again. The same control in the same row keeps the keyboard focus.
  const ROW_CONTROLS = "button, summary, [tabindex]";
  function focusedRowControl(windowNode) {
    const active = document.activeElement;
    const row = active && typeof active.closest === "function" && active.closest(".virtual-row");
    if (!row || row.parentNode !== windowNode) return null;
    const at = [...row.querySelectorAll(ROW_CONTROLS)].indexOf(active);
    return at < 0 ? null : { index: row.dataset.index, at };
  }

  function restoreRowControl(windowNode, focused) {
    const row = [...windowNode.children].find(item => item.dataset.index === focused.index);
    const control = row && row.querySelectorAll(ROW_CONTROLS)[focused.at];
    if (control) control.focus({ preventScroll: true });
  }

  function renderWindow() {
    const scroller = $("result-list");
    const total = state.filtered.length;
    const spacer = $("virtual-spacer");
    const windowNode = $("virtual-window");
    const detailActive = catalogueDetailActive();
    if (detailActive) document.documentElement.dataset.catalogueReader = "true";
    else delete document.documentElement.dataset.catalogueReader;
    if (detailActive || !total) {
      spacer.style.height = "0px";
      windowNode.replaceChildren();
      $("empty-state").hidden = detailActive || total > 0;
      scroller.hidden = true;
      return;
    }
    scroller.hidden = false;
    $("empty-state").hidden = true;
    const scrollTop = scroller.scrollTop || 0;
    const viewport = scroller.clientHeight || 600;
    const visible = metricIndexAt(scrollTop);
    const estimate = estimateForMode();
    // Half a viewport of buffer above and below, bounded in rows.
    let first = visible;
    let buffer = 0;
    while (first > 0 && visible - first < MAX_OVERSCAN && buffer < OVERSCAN_PX) {
      buffer += metrics.values[first - 1] || estimate;
      first--;
    }
    let last = visible;
    let covered = 0;
    while (last < total && covered < viewport + OVERSCAN_PX) {
      covered += metrics.values[last] || estimate;
      last++;
    }
    if (last <= visible) last = Math.min(total, visible + 1);
    const offset = metricPrefix(first);
    const fragment = document.createDocumentFragment();
    for (let i = first; i < last; i++) fragment.append(renderRow(state.filtered[i], i));
    const focused = focusedRowControl(windowNode);
    windowNode.replaceChildren(fragment);
    if (focused) restoreRowControl(windowNode, focused);
    windowNode.style.transform = "translateY(" + offset + "px)";
    // Measure what was rendered and correct the estimates. The gap between
    // rows is included so a long list's offsets do not drift.
    const rows = windowNode.children || [];
    const gap = rowGap();
    // Annotations are in flow; the height pass measures their expanded lines.
    let correction = 0;
    let measuredCount = 0;
    let measuredSum = 0;
    for (let k = 0; k < rows.length; k++) {
      const height = rows[k].offsetHeight || 0;
      if (height <= 0) continue;
      const index = first + k;
      const previous = metrics.values[index] || estimate;
      if (metricSet(index, height + gap) && index < visible) correction += (height + gap) - previous;
      measuredCount++;
      measuredSum += height + gap;
    }
    if (measuredCount) estimates[state.mode] = Math.round(((estimates[state.mode] || ESTIMATED_ROW) + measuredSum / measuredCount) / 2);
    // The spacer is updated before the correction, so the corrected offset is
    // never clamped against the old scroll height.
    spacer.style.height = metricPrefix(total) + "px";
    // Keep the content under the viewport still when rows above it change.
    if (correction) scroller.scrollTop = scrollTop + correction;
  }

  // ---- Rows --------------------------------------------------------------
  function languageCell(index, languageIndex) {
    const cell = element("div", "language-cell " + (languageIndex === 0 ? "ja" : languageIndex === 1 ? "en" : "extra"));
    cell.append(element("span", "language-label", LABELS[state.languages[languageIndex]]));
    const text = element("p", "line-text");
    const value = (state.texts[languageIndex] && state.texts[languageIndex][index]) || "";
    // The same predicate as the filters and the Reader: a bare number is a
    // placeholder, not dialogue.
    if (state.mode === "research" && !state.rendered) {
      // Raw view shows every stored character verbatim, including empty,
      // whitespace-only and numeric placeholders. No explanatory message is
      // substituted into the raw payload.
      highlight(text, value, state.query.trim());
    } else if (!isPlaceholderText(value)) {
      // One shared rendering for Story, Reader and Research: ruby, pause
      // boundaries and paired neutral annotation spans render; every other
      // control stays an inspectable marker.
      appendFormatted(text, value, state.query.trim(), true);
    } else { text.classList.add("missing"); text.textContent = MISSING_TEXT; }
    cell.append(text);
    return cell;
  }

  function renderRow(index, position) {
    if (state.mode === "reader") return renderReaderRow(index, position);
    const card = element("article", "line-card virtual-row");
    card.dataset.index = String(index);
    const header = element("div", "line-header");
    header.append(element("span", "line-number", "#" + String(position + 1).padStart(5, "0")));
    // Verified speakers are the canonical speaker association (the same one
    // the Reader shows); without one the resource group is kept as a neutral
    // fallback instead of pretending to be a name.
    const speakers = verifiedSpeakers(index);
    header.append(element("span", "line-speaker", speakers.length ? speakers.join(", ") : "Group " + state.groupStarts[index]));
    // The source nameplate is a separate channel from the speaker association:
    // Research shows the literal name-box label with slot/table provenance.
    if (state.mode === "research") {
      const nameplate = researchNameplateNode(index);
      if (nameplate) header.append(nameplate);
      header.append(researchEvidenceInspector(index));
    }
    if (state.tech) {
      header.append(
        element("span", "line-meta", state.eventIds[index] || "line " + state.lineNumbers[index]),
        element("span", "line-id", state.ids[index])
      );
    }
    // Cross-mode navigation is explicit and identity-based; a Story action
    // exists only where an association has been established.
    const nav = (kind, label) => {
      const button = element("button", "text-button nav-button", label);
      button.type = "button";
      button.dataset.nav = kind;
      button.dataset.line = String(index);
      return button;
    };
    if (state.mode === "research") {
      header.append(nav("reader", "Read in context"));
      if (storyEntryFor(index)) header.append(nav("story", "Open in Story"));
    } else if (state.mode === "story") {
      header.append(nav("reader", "Read in context"));
      header.append(nav("research", "Inspect in Research"));
    }
    if (state.reveal !== null && index === state.reveal) {
      card.classList.add("revealed-entry");
      header.append(element("span", "reveal-badge", "selected entry"));
    }
    const expand = element("button", "text-button expand-button", "Expand");
    expand.type = "button";
    expand.dataset.expand = String(index);
    expand.setAttribute("aria-label", "Expand line " + state.ids[index]);
    header.append(expand);
    if (state.navTarget && state.ids[index] === state.navTarget) card.classList.add("nav-target");
    const body = element("div", "line-body");
    for (let l = 0; l < state.languages.length; l++) if (state.enabled[l]) body.append(languageCell(index, l));
    card.append(header, body);
    return card;
  }

  // Exact stored string for one language. Copy Raw uses this directly so no
  // identifier, language label, explanation or formatting is ever added.
  function storedRawText(index, languageIndex) {
    const column = state.texts[languageIndex];
    return (column && column[index]) || "";
  }

  // Detailed labelled overview for the inspection UI. Never used for Copy Raw.
  // The readable mode keeps ruby base and reading and omits control codes.
  function detailText(index, mode = "raw") {
    const parts = ["ID: " + state.ids[index]];
    if (state.eventIds[index]) parts.push("Event: " + state.eventIds[index]);
    const api = textFormatApi();
    for (let l = 0; l < state.languages.length; l++) {
      if (!state.enabled[l]) continue;
      const value = storedRawText(index, l);
      const readable = mode === "readable" && api ? api.readable(value, "copy") : value;
      parts.push(LABELS[state.languages[l]] + ": " + readable);
    }
    return parts.join("\n");
  }

  // Textarea values normalize CR and CRLF to LF per the HTML spec. Never claim
  // an exact copy when the source cannot be represented unchanged. Raw copies
  // must be byte-for-byte identical to the stored string; Readable serialization
  // uses the same helper but has no CR bytes of its own.
  function fallbackCopy(text, label) {
    const area = document.createElement("textarea");
    area.value = text;
    // Deterministic preflight: if the textarea normalizes the source, refuse
    // to attempt a lossy copy and report the failure honestly.
    if (area.value !== text) {
      toast("Exact copy unavailable in this browser (line endings would change)");
      return false;
    }
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const selected = area.value;
    let copied = false;
    try { copied = Boolean(document.execCommand("copy")); } catch (_) { /* the browser may block copying */ }
    area.remove();
    if (!copied) {
      toast("Clipboard unavailable in this browser");
      return false;
    }
    if (selected !== text) {
      toast("Exact copy unavailable in this browser (selected text differs)");
      return false;
    }
    toast((label || "Line") + " copied");
    return true;
  }

  // A bounded preview for the neighbor list: the shared interpretation's
  // base text over the enabled languages, truncated by grapheme so a control
  // code or a surrogate pair is never cut in half.
  function neighborSample(index) {
    const api = textFormatApi();
    let sample = "";
    for (let l = 0; l < state.languages.length; l++) {
      if (!state.enabled[l]) continue;
      const value = (state.texts[l] && state.texts[l][index]) || "";
      if (isPlaceholderText(value)) continue;
      const readable = api ? api.readable(value, "base") : value;
      if (readable.trim()) { sample = readable.trim(); break; }
    }
    if (!sample) return "No text";
    let parts;
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
      parts = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(sample)].map(part => part.segment);
    } else {
      parts = Array.from(sample);
    }
    return parts.length > 90 ? parts.slice(0, 90).join("") + "…" : sample;
  }

  // Copy Raw returns the exact original stored string for one language with
  // no ID, label, explanation or whitespace change. Language identity stays
  // in the surrounding UI (the detail dialog and the language cell).
  function bindingForCopy(index, languageIndex) {
    const cell = languageCell(index, languageIndex);
    const copy = element("button", "text-button copy-language-raw", "Copy raw");
    copy.type = "button";
    copy.dataset.copyIndex = String(index);
    copy.dataset.copyLanguage = String(languageIndex);
    copy.setAttribute("aria-label", "Copy raw " + LABELS[state.languages[languageIndex]] + " line");
    copy.addEventListener("click", () => copyDetail(index, "raw", languageIndex));
    cell.append(copy);
    return cell;
  }

  function copyExact(text, label) {
    const done = () => toast(label + " copied");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, label));
    } else fallbackCopy(text, label);
  }

  function copyDetail(index, mode = "raw", languageIndex = 0) {
    if (mode === "raw") {
      copyExact(storedRawText(index, languageIndex), "Raw line");
      return;
    }
    copyExact(detailText(index, "readable"), "Readable line");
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
      for (const [label, value] of nameplateDetailFields(index)) fields.push([label, value]);
      for (const [label, value] of associationFields(index)) fields.push([label, value]);
      // Every control code per language, unnamed ones included, so nothing is
      // only visible through its rendering.
      const format = textFormatApi();
      const rubyFields = [];
      if (format) {
        for (let l = 0; l < state.languages.length; l++) {
          if (!state.enabled[l]) continue;
          const summary = format.controlSummary(state.texts[l][index] || "");
          const parts = Object.keys(summary.codes).map(code => {
            const info = format.codeInfo(code);
            return "^" + code + " ×" + summary.codes[code] + " — " + info.grade + (info.family ? " " + info.family : "") + "; " + info.note.replace(/\.$/, "");
          });
          if (summary.ruby) parts.push("ruby ×" + summary.ruby);
          if (!parts.length) continue;
          fields.push(["Controls · " + LABELS[state.languages[l]], parts.join(", ")]);
          if (summary.ruby) rubyFields.push({ language: l, spans: format.parseText(state.texts[l][index] || "").ruby });
        }
      }
      const major = majorOf(state.eventIds[index]);
      if (major) fields.push(["Provisional grouping", major + " · event-ID prefix, not a verified chapter"]);
      for (const [label, value] of fields) tech.append(element("dt", null, label), element("dd", null, value));
      // Every ruby association is inspectable: the first pairs inline and all
      // of them in an expandable list. An empty reading is named, and the
      // stored text is never altered to display it.
      for (const { language, spans } of rubyFields) {
        const pairLabel = span => (span.reading ? span.base + " → " + span.reading : span.base + " → (empty reading)");
        const dd = element("dd");
        if (spans.length <= 2) dd.textContent = spans.map(pairLabel).join("; ");
        else {
          dd.textContent = pairLabel(spans[0]) + "; ";
          const details = element("details", "ruby-pairs");
          details.append(element("summary", null, "All " + spans.length + " pairs"));
          const list = element("ol", "ruby-pair-list");
          for (const span of spans) list.append(element("li", null, pairLabel(span)));
          details.append(list);
          dd.append(details);
        }
        tech.append(element("dt", null, "Ruby · " + LABELS[state.languages[language]]), dd);
      }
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
        item.append(
          element("span", "neighbor-position", "Line " + (i + 1) + (state.eventIds[i] ? " · " + state.eventIds[i] : "")),
          element("span", "neighbor-text", neighborSample(i))
        );
        neighbors.append(item);
      }
    }
    const body = $("detail-body");
    body.replaceChildren();
    for (let l = 0; l < state.languages.length; l++) if (state.enabled[l]) body.append(bindingForCopy(index, l));
    const dialog = $("detail-dialog");
    if ($("detail-copy-readable")) $("detail-copy-readable").onclick = () => copyDetail(index, "readable");
    // The shared reading position belongs to Reader navigation: inspecting a
    // line here must not overwrite where the reader actually is.
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
  }

  // ---- Game folder -------------------------------------------------------
  let folderStore = null;
  let savedFolder = null;
  let storageVersion = null;

  const folderApi = () => globalThis.DialogueGameFolder || null;

  // The source status reports the committed dataset actually in use. A hosted
  // dataset, a local game folder and a standalone local file are separate
  // selections: a pending or rejected attempt never claims another is loaded.
  function renderSourceStatus() {
    const node = $("folder-status");
    const attempt = $("local-attempt-status");
    if (!node) return;
    if (activeSourceKind === "hosted" && hosted.manifest) {
      const manifest = hosted.manifest;
      const kind = manifest.source && manifest.source.kind === "synthetic"
        ? "Hosted synthetic dataset" : "Hosted dataset";
      node.textContent = kind + " selected · " + manifest.dataset + " " + manifest.version +
        " · " + number(state.ids.length) + " lines · read-only API, text only, nothing is uploaded." +
        (savedFolder
          ? " No local game folder is selected."
          : " Select a local game folder separately to read from your installation.");
    } else if (activeSourceKind === "folder" && state.sourceName) {
      node.textContent = "Local game folder selected · " + localFolderNote + " Read locally, never uploaded.";
    } else if (activeSourceKind === "file" && state.sourceName) {
      node.textContent = "Local file loaded · " + localFolderNote + " Read locally, never uploaded.";
    } else {
      node.textContent = selection.failure || localFolderDetail || localFolderNote;
    }
    // Pending, failed and canceled attempts use a separate durable channel:
    // they never rewrite the active source's descriptor or status.
    if (attempt) {
      const detail = selection.failure || localFolderDetail;
      const show = !!(detail && detail !== "No game folder selected." && detail !== node.textContent);
      attempt.textContent = show ? detail : "";
      attempt.hidden = !show;
    }
  }

  // Only the current generation's pending/failure attempt may be shown.
  // Persistent saved-folder details (persist = true) survive a hosted dataset
  // but are cleared when a local source commits.
  function attemptStatus(message, token, persist = false) {
    if (token !== undefined && !isCurrentSelection(token)) return;
    selection.failure = message || "";
    if (persist) localFolderDetail = message || "";
    renderSourceStatus();
  }

  // The banner names the action it can actually perform: re-selecting is not
  // reconnecting (the Asset Viewer's wording for Brave).
  let folderReselect = false;

  function updateRestoreAction() {
    const button = $("restore-connect");
    if (!button) return;
    const canReconnect = !!(savedFolder && savedFolder.dir) && !folderReselect;
    button.textContent = canReconnect ? "Reconnect" : "Choose game folder";
  }

  function showRestore(index, note) {
    if (!$("restore-banner")) return;
    $("restore-banner").hidden = false;
    if ($("restore-title")) $("restore-title").textContent = "Saved game folder · " + index.folderName;
    if ($("restore-note")) $("restore-note").textContent = note;
    updateRestoreAction();
  }

  function hideRestore() {
    if ($("restore-banner")) $("restore-banner").hidden = true;
  }

  async function initFolder() {
    const api = folderApi();
    if (!api) return;
    // Startup persistence check inherits the current generation; a user
    // selection made before it finishes supersedes every message below.
    const attempt = selection.token;
    try {
      folderStore = api.openFolderStore();
      const saved = await folderStore.state();
      if (!isCurrentSelection(attempt)) return;
      storageVersion = saved.revision;
      savedFolder = saved.saved;
      if (!savedFolder) return;
      if ($("forget-folder")) $("forget-folder").hidden = false;
      attemptStatus("Saved folder: " + savedFolder.index.folderName, attempt, true);
      if (!savedFolder.dir) {
        attemptStatus("Saved folder index found. Choose the game folder again to open it.", attempt, true);
        showRestore(savedFolder.index, "This browser did not keep folder access. Choose the game folder once - the saved index reopens the container without rescanning.");
        return;
      }
      // Query only: a permission request needs a user gesture, so startup
      // never prompts.
      const permission = await api.accessState(savedFolder.dir);
      if (!isCurrentSelection(attempt)) return;
      if (permission === "granted") {
        attemptStatus("Saved folder found. Reconnecting…", attempt, true);
        await reconnectFolder(true, attempt);
      } else if (permission === "prompt") {
        if ($("reconnect-folder")) $("reconnect-folder").hidden = false;
        attemptStatus("Saved folder found. Reconnect to allow access.", attempt, true);
        showRestore(savedFolder.index, "The browser needs your permission again. Reconnect to restore the folder.");
      } else if (permission === "denied") {
        if ($("reconnect-folder")) $("reconnect-folder").hidden = false;
        attemptStatus("Saved folder access is blocked. Choose the game folder again.", attempt, true);
        showRestore(savedFolder.index, "Access is blocked. Choose the game folder again, or Forget the saved entry.");
      } else {
        if ($("reconnect-folder")) $("reconnect-folder").hidden = false;
        attemptStatus("This browser cannot restore folder access by itself. Choose the game folder again.", attempt, true);
        showRestore(savedFolder.index, "Choose the game folder again - the saved index reopens it without rescanning.");
      }
    } catch (error) {
      attemptStatus("Folder persistence unavailable: " + (error && error.message ? error.message : error), attempt, true);
    }
  }

  async function saveFolder(handle, container, token, candidate) {
    if (!folderStore || !container || !container.file) return;
    const attempt = token === undefined ? selection.token : token;
    if (!isCommittedFolder(attempt, candidate)) return;
    if (candidate && (container.file !== candidate.file || (container.path || "") !== (candidate.path || ""))) return;
    if ($("folder-remember") && !$("folder-remember").checked) {
      attemptStatus("The folder was opened but not remembered (Remember is off).", attempt);
      return;
    }
    const record = {
      version: 1, folderName: handle.name, containerPath: container.path,
      size: container.file.size, lastModified: container.file.lastModified
    };
    try {
      // The store is revisioned: an empty store starts at 0.
      const result = await folderStore.save(record, handle, storageVersion === null ? 0 : storageVersion);
      if (!result.ok) {
        storageVersion = result.revision;
        if (isCommittedFolder(attempt, candidate)) {
          toast("Another tab changed the saved folder. Choose the folder again.");
          attemptStatus("Another tab changed the saved folder. Choose the folder again.", attempt);
        }
        return;
      }
      storageVersion = result.revision;
      // A stale or superseded save may persist its record but never updates
      // the active UI or masks the newer selection / its durable error.
      if (!isCommittedFolder(attempt, candidate)) return;
      savedFolder = { index: record, dir: result.keptHandle ? handle : null };
      folderReselect = false;
      if ($("forget-folder")) $("forget-folder").hidden = false;
      attemptStatus(result.keptHandle
        ? "Game folder remembered. Access may need confirmation after a refresh."
        : "Folder remembered for this session; this browser cannot keep folder access across refreshes.", attempt);
    } catch (error) {
      if (isCommittedFolder(attempt, candidate)) {
        attemptStatus("Could not save the folder: " + (error && error.message ? error.message : error), attempt);
      }
    }
  }

  async function connectHandle(handle, { persist = true, token } = {}) {
    const api = folderApi();
    const attempt = token === undefined ? beginSelection("folder", { handleName: handle.name || "the folder" }) : token;
    if (!isCurrentSelection(attempt)) return;
    attemptStatus("Reading " + (handle.name || "the folder") + "…", attempt);
    showProgress(attempt);
    try {
      // Saved-index reuse (the Asset Viewer's mechanism): a remembered
      // container is reopened directly instead of walking the whole folder.
      if (savedFolder && savedFolder.index) {
        try {
          // The relative path is only a shortcut into this *new* handle.
          // Even unchanged file metadata does not identify a directory handle.
          const prior = savedFolder.index;
          const containerPath = [handle.name || prior.folderName, ...prior.containerPath.split("/").slice(1)].join("/");
          const found = await api.locateInFolder(handle, { ...prior, containerPath });
          if (isPendingSelection(attempt) && found && found.file) {
            hideRestore();
            loadFile(found.file, containerPath, "folder", attempt,
              "Reopened the saved dialogue container: " + containerPath,
              persist && typeof handle.getFileHandle === "function"
                ? { mode: "folder", handle, container: { path: containerPath, file: found.file } }
                : null, { handle });
            return;
          }
        } catch { /* a moved or unreadable file falls back to discovery */ }
      }
      if (!isCurrentSelection(attempt)) return;
      const result = await api.discoverContainer(handle, {
        shouldContinue: () => isCurrentSelection(attempt),
        onProgress: p => {
          const fraction = p.phase === "header" ? (p.total ? p.done / p.total : 0) * 0.7 : 0.7 + (p.total ? p.done / p.total : 0) * 0.3;
          updateProgress(attempt, fraction);
        }
      });
      if (!isCurrentSelection(attempt)) return;
      hideProgress(attempt);
      if (!result.container) {
        failSelection(attempt, "No dialogue container was found" + (result.reason ? ": " + result.reason : "") + ".");
        toast("No dialogue text container found in this folder");
        return;
      }
      if ($("reconnect-folder")) $("reconnect-folder").hidden = true;
      hideRestore();
      attemptStatus("Found the dialogue container: " + result.container.path, attempt);
      const persistence = !persist ? null
        : typeof handle.getFileHandle === "function"
          ? { mode: "folder", handle, container: result.container }
          : { note: "Dialogue container loaded. This browser cannot keep folder access across refreshes." };
      loadFile(result.container.file, result.container.path, "folder", attempt, undefined, persistence, { handle });
    } catch (error) {
      if (!isCurrentSelection(attempt)) return;
      failSelection(attempt, "Could not read the folder: " + (error && error.message ? error.message : error));
    }
  }

  async function reconnectFolder(automatic = false, parentToken) {
    const api = folderApi();
    // No usable handle (or a reconnect that already failed): re-selecting the
    // folder is the recovery action, and the saved index makes it fast.
    if (folderReselect || !savedFolder || !savedFolder.dir) { await pickFolder(); return; }
    const attempt = automatic ? parentToken : beginSelection("folder");
    if (!isCurrentSelection(attempt)) return;
    const handle = savedFolder.dir;
    // A blocked permission cannot be re-prompted usefully; select again.
    const permission = await api.accessState(handle, !automatic);
    if (!isCurrentSelection(attempt)) return;
    if (permission !== "granted") {
      folderReselect = true;
      updateRestoreAction();
      const message = permission === "denied"
        ? "Folder access is blocked. Choose the game folder again."
        : "Folder access was not granted. Choose the game folder again.";
      failSelection(attempt, message);
      localFolderDetail = message;
      renderSourceStatus();
      return;
    }
    attemptStatus("Reading " + (handle.name || "the saved folder") + "…", attempt);
    showProgress(attempt);
    try {
      const found = await api.locateInFolder(handle, savedFolder.index);
      if (!isCurrentSelection(attempt)) return;
      if (found.file) {
        hideProgress(attempt);
        // A moved or updated file is re-indexed under its new identity only
        // after the worker validates it and commits this folder selection.
        loadFile(found.file, savedFolder.index.containerPath, "folder", attempt,
          "Reconnected to the saved game folder.",
          { mode: "folder", handle, container: { path: savedFolder.index.containerPath, file: found.file } }, { handle });
        hideRestore();
        return;
      }
      attemptStatus("The saved container is no longer at its old path. Searching the folder again…", attempt);
      await connectHandle(handle, { token: attempt });
    } catch (error) {
      if (!isCurrentSelection(attempt)) return;
      folderReselect = true;
      updateRestoreAction();
      failSelection(attempt, "The saved folder is no longer available. Choose the game folder again.");
    }
  }

  async function pickFolder() {
    if (typeof globalThis.showDirectoryPicker === "function") {
      try {
        const handle = await globalThis.showDirectoryPicker({ mode: "read", id: "eigetsu-dialogue" });
        await connectHandle(handle);
        return;
      } catch (error) {
        if (error && error.name === "AbortError") {
          const token = beginSelection("cancel");
          failSelection(token, "Local folder selection was canceled.");
          return;
        }
      }
    }
    const input = $("folder-input");
    if (input && typeof input.click === "function") { input.value = ""; input.click(); }
  }

  function folderInputChanged(files) {
    if (!files || !files.length) {
      const token = beginSelection("cancel");
      failSelection(token, "Local folder selection was canceled.");
      return;
    }
    return connectFiles([...files].map(file => ({ path: file.webkitRelativePath || file.name, name: file.name, file })));
  }

  // The saved index names the container, so a re-selected folder reopens it
  // without walking every file (the Asset Viewer's saved-index reuse).
  function findSavedContainer(listing) {
    const saved = savedFolder && savedFolder.index;
    if (!saved || !listing) return null;
    // A file list cannot prove directory identity. Only reuse an unambiguous
    // relative path within that selection, never just a basename, suffix or
    // equal size/timestamp. Missing/duplicate paths require content discovery.
    const relative = value => typeof value === "string" && value.includes("/")
      ? value.split("/").slice(1).join("/") : "";
    const savedRelative = relative(saved.containerPath);
    if (!savedRelative) return null;
    const matches = listing.filter(item => item.file && relative(item.path) === savedRelative);
    return matches.length === 1 ? matches[0] : null;
  }

  // Records the container identity even when the browser kept no directory
  // handle (Brave without File System Access), so the next visit can offer a
  // one-click re-selection instead of a full folder scan.
  async function saveIndexOnly(container, folderName, token, candidate) {
    if (!folderStore || !container || !container.file) return;
    if (!isCommittedFolder(token, candidate)) return;
    if (candidate && (container.file !== candidate.file || (container.path || "") !== (candidate.path || ""))) return;
    if ($("folder-remember") && !$("folder-remember").checked) return;
    // A file list provides no directory handle. A basename or matching file
    // metadata cannot prove it belongs to a previously selected native handle.
    // Persist only the index, so reopening must explicitly reselect the folder.
    const handle = null;
    const record = {
      version: 1,
      folderName: folderName || "Game folder",
      containerPath: container.path,
      size: container.file.size,
      lastModified: container.file.lastModified
    };
    try {
      const result = await folderStore.save(record, handle, storageVersion === null ? 0 : storageVersion);
      if (!result.ok) {
        storageVersion = result.revision;
        if (isCommittedFolder(token, candidate)) attemptStatus("Another tab changed the saved folder. Choose the folder again.", token);
        return;
      }
      storageVersion = result.revision;
      if (!isCommittedFolder(token, candidate)) return;
      savedFolder = { index: record, dir: result.keptHandle ? handle : null };
      folderReselect = false;
      if ($("forget-folder")) $("forget-folder").hidden = false;
      updateRestoreAction();
    } catch (error) {
      // The accepted corpus stays active; storage failure is recorded honestly.
      if (isCommittedFolder(token, candidate)) {
        attemptStatus("Could not remember the folder: " + (error && error.message ? error.message : error), token);
      }
    }
  }

  async function connectFiles(listing, token) {
    const api = folderApi();
    if (!api || !listing || !listing.length) {
      if (token !== undefined) failSelection(token, "The selected folder could not be read in this browser.");
      return;
    }
    const attempt = token === undefined ? beginSelection("folder") : token;
    if (!isCurrentSelection(attempt)) return;
    attemptStatus("Reading " + (listing[0].path || "the selected folder") + "…", attempt);
    showProgress(attempt);
    try {
      const firstPath = listing[0].path || "";
      const folderName = firstPath.includes("/") ? firstPath.split("/")[0] : "Game folder";
      const reused = findSavedContainer(listing);
      if (reused) {
        hideRestore();
        loadFile(reused.file, reused.path, "folder", attempt,
          "Reopened the saved dialogue container: " + reused.path,
          { mode: "index", container: reused, folderName }, { listing });
        return;
      }
      const result = await api.discoverFromFiles(listing, { shouldContinue: () => isCurrentSelection(attempt) });
      if (!isCurrentSelection(attempt)) return;
      hideProgress(attempt);
      if (!result.container) {
        failSelection(attempt, "No dialogue container was found" + (result.reason ? ": " + result.reason : "") + ".");
        toast("No dialogue container was found in that folder");
        return;
      }
      hideRestore();
      attemptStatus("Found the dialogue container: " + result.container.path, attempt);
      const note = ($("folder-remember") && !$("folder-remember").checked)
        ? "Loaded from the folder. Remembering is off, so it will not be restored next time."
        : (savedFolder && savedFolder.dir)
          ? "Loaded from the folder."
          : "Loaded from the folder. This browser cannot remember folder access itself; choose the same folder again to restore it next time.";
      loadFile(result.container.file, result.container.path, "folder", attempt, note,
        { mode: "index", container: result.container, folderName }, { listing });
    } catch (error) {
      if (!isCurrentSelection(attempt)) return;
      failSelection(attempt, "Could not read the folder: " + (error && error.message ? error.message : error));
      toast("Could not read the folder");
    }
  }

  async function forgetFolder() {
    if (!folderStore) return;
    const attempt = selection.token;
    try {
      const result = await folderStore.forget(storageVersion);
      if (!result.ok) {
        storageVersion = result.revision;
        if (isCurrentSelection(attempt)) toast("The saved folder changed in another tab. Review it and try again.");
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
      attemptStatus("Saved folder information was removed from this browser.", attempt, true);
    } catch (error) {
      attemptStatus("Could not remove the saved folder: " + (error && error.message ? error.message : error), attempt, true);
    }
  }

  // Dropped items are read synchronously up to the first await: the browser
  // empties a DataTransfer after the event handler yields. The token is
  // allocated here so a newer intent immediately supersedes this drop even
  // while its handle/file promises are pending.
  async function droppedItem(event) {
    const token = beginSelection("drop");
    const data = event.dataTransfer || {};
    const items = [...(data.items || [])];
    const files = [...(data.files || [])];
    const api = folderApi();
    const first = items.find(item => item.kind === "file");
    if (api && first && typeof first.getAsFileSystemHandle === "function") {
      try {
        const handle = await first.getAsFileSystemHandle();
        if (!isCurrentSelection(token)) return;
        if (handle && handle.kind === "directory") return connectHandle(handle, { token });
        if (handle && handle.kind === "file") return loadFile(await handle.getFile(), "", "file", token);
      } catch { /* fall through to the other shapes */ }
    }
    if (api && first && typeof first.webkitGetAsEntry === "function") {
      const entry = first.webkitGetAsEntry();
      if (entry && entry.isDirectory) return connectHandle(api.legacyHandle(entry), { persist: false, token });
      if (entry && entry.isFile) {
        try {
          const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
          if (!isCurrentSelection(token)) return;
          return loadFile(file, "", "file", token);
        } catch (error) {
          failSelection(token, "Could not read the dropped file: " + (error && error.message ? error.message : error));
          return;
        }
      }
    }
    if (!isCurrentSelection(token)) return;
    // A folder dropped as a flat file list is searched like a folder instead
    // of guessing the first file.
    if (files.length > 1 && api) {
      return connectFiles(files.map(file => ({ path: file.webkitRelativePath || file.name, name: file.name, file })), token);
    }
    const bin = files.find(file => /\.bin$/i.test(file.name)) || files[0];
    if (bin) return loadFile(bin, "", "file", token);
    const message = "Drop the game folder or a .bin container";
    failSelection(token, message);
    toast(message);
  }

  // ---- Events ------------------------------------------------------------
  function bindEvents() {
    $("choose-file").addEventListener("click", () => $("file-input").click());
    $("file-input").addEventListener("change", event => {
      const file = event.target.files && event.target.files[0];
      // Cleared so the same file can be chosen again after a failure.
      event.target.value = "";
      if (!file) {
        const token = beginSelection("cancel");
        failSelection(token, "Local file selection was canceled.");
        return;
      }
      loadFile(file, "", "file");
    });
    if ($("open-folder")) $("open-folder").addEventListener("click", () => void pickFolder());
    if ($("open-local-folder")) $("open-local-folder").addEventListener("click", () => void pickFolder());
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
        else attemptStatus("The folder will be remembered the next time you open it.");
      });
    }
    if ($("mobile-filter-toggle") && $("sidebar")) {
      $("mobile-filter-toggle").addEventListener("click", () => {
        if ($("sidebar").classList.contains("is-open")) { dismissDrawer(); return; }
        $("sidebar").classList.add("is-open");
        $("mobile-filter-toggle").setAttribute("aria-expanded", "true");
      });
      window.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !$("sidebar").classList.contains("is-open")) return;
        dismissDrawer();
      });
    }
    if ($("restore-connect")) $("restore-connect").addEventListener("click", () => void reconnectFolder(false));
    if ($("restore-forget")) $("restore-forget").addEventListener("click", () => void forgetFolder());
    // Research: Rendered is the default view; Raw keeps every stored
    // character visible. Story and Reader always render.
    const syncTextView = () => {
      if ($("text-view-rendered")) $("text-view-rendered").setAttribute("aria-pressed", String(state.rendered));
      if ($("text-view-raw")) $("text-view-raw").setAttribute("aria-pressed", String(!state.rendered));
    };
    const setTextView = value => {
      state.rendered = value !== "raw";
      writePreference(PREFERENCES.preview, state.rendered ? "on" : "off");
      syncTextView();
      // Rows change height with the formatting: keep the reading line in place.
      invalidateMetrics();
    };
    if ($("text-view-rendered")) $("text-view-rendered").addEventListener("click", () => setTextView("rendered"));
    if ($("text-view-raw")) $("text-view-raw").addEventListener("click", () => setTextView("raw"));
    syncTextView();
    // Bundled fonts may settle after the first measurement: re-measure once
    // they are ready, keeping the reading line.
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
      document.fonts.ready.then(() => invalidateMetrics()).catch(() => {});
    }
    if ($("tech-toggle")) {
      $("tech-toggle").checked = state.tech;
      $("tech-toggle").addEventListener("change", event => {
        state.tech = event.target.checked;
        writePreference(PREFERENCES.technical, state.tech ? "on" : "off");
        invalidateMetrics();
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
    // ---- Reader controls -------------------------------------------------
    const options = $("reader-options");
    if (options && typeof options.querySelector === "function") {
      options.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !options.open) return;
        event.preventDefault();
        event.stopPropagation();
        options.open = false;
        options.querySelector("summary").focus();
      });
      document.addEventListener("pointerdown", event => {
        if (options.open && !options.contains(event.target)) options.open = false;
      });
    }
    if ($("catalogue-reader-return")) $("catalogue-reader-return").addEventListener("click", returnToReader);
    if ($("reader-language")) $("reader-language").addEventListener("change", event => {
      const value = Number(event.target.value);
      state.readerLanguage = Number.isInteger(value) && value >= 0 && value < LANGUAGE_ORDER.length ? value : 1;
      writePreference(PREFERENCES.readerLanguage, String(state.readerLanguage));
      revealedTranslations.clear();
      invalidateMetrics();
    });
    if ($("reader-translation")) $("reader-translation").addEventListener("change", event => {
      const value = event.target.value;
      state.readerTranslation = value === "auto" ? "auto" : String(Number(value));
      writePreference(PREFERENCES.readerTranslation, state.readerTranslation);
      revealedTranslations.clear();
      invalidateMetrics();
    });
    if ($("reader-visibility")) $("reader-visibility").addEventListener("change", event => {
      if (!REVEAL_MODES.includes(event.target.value)) return;
      state.readerReveal = event.target.value;
      writePreference(PREFERENCES.readerReveal, state.readerReveal);
      invalidateMetrics();
    });
    if ($("reader-measure")) $("reader-measure").addEventListener("change", event => {
      if (!READER_MEASURES.includes(event.target.value)) return;
      state.readerMeasure = event.target.value;
      writePreference(PREFERENCES.readerMeasure, state.readerMeasure);
      applyReaderPreferences();
      invalidateMetrics();
    });
    const changeReaderSize = delta => {
      const at = READER_SIZES.indexOf(state.readerSize);
      const next = READER_SIZES[Math.max(0, Math.min(READER_SIZES.length - 1, (at < 0 ? 2 : at) + delta))];
      if (next === state.readerSize) return;
      state.readerSize = next;
      writePreference(PREFERENCES.readerSize, String(next));
      applyReaderPreferences();
      invalidateMetrics();
    };
    if ($("reader-size-down")) $("reader-size-down").addEventListener("click", () => changeReaderSize(-1));
    if ($("reader-size-up")) $("reader-size-up").addEventListener("click", () => changeReaderSize(1));
    if ($("reader-focus")) $("reader-focus").addEventListener("click", () => {
      state.readerFocus = !state.readerFocus;
      writePreference(PREFERENCES.readerFocus, state.readerFocus ? "on" : "off");
      applyReaderPreferences();
      invalidateMetrics();
    });
    if ($("reader-prev-chapter")) $("reader-prev-chapter").addEventListener("click", () => stepReaderChapter(-1));
    if ($("reader-next-chapter")) $("reader-next-chapter").addEventListener("click", () => stepReaderChapter(1));
    if ($("reader-inspect")) $("reader-inspect").addEventListener("click", () => {
      const position = readingLinePosition();
      if (position >= 0) inspectInResearch(state.filtered[position]);
    });
    if ($("reader-contents")) $("reader-contents").addEventListener("click", () => {
      showReaderContents();
      $("reader-contents").setAttribute("aria-expanded", "true");
    });
    if ($("group-filter")) $("group-filter").addEventListener("input", event => {
      state.groupFilter = event.target.value;
      clearReveal();
      applyFilters();
    });
    if ($("language-filter")) $("language-filter").addEventListener("change", event => {
      state.languageFilter = event.target.value;
      clearReveal();
      applyFilters();
    });
    if ($("sort-order")) $("sort-order").addEventListener("change", event => {
      state.sort = event.target.value;
      clearReveal();
      applyFilters();
      updateReaderMeta();
    });
    if ($("chapter-filter")) $("chapter-filter").addEventListener("change", event => {
      state.chapter = event.target.value;
      clearReveal();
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
      if (!api || !dataset) { toast("Load dialogue first"); return; }
      let cleared = false;
      try { cleared = api.clear(globalThis.localStorage, dataset); } catch { cleared = false; }
      if (!cleared) { toast("Reading state could not be cleared"); return; }
      state.lastLineId = null;
      // Chapter positions and per-mode scroll snapshots are part of the
      // reading state too.
      for (const key of Object.keys(chapterPositions)) delete chapterPositions[key];
      saveChapterPositions();
      for (const snapshot of Object.values(savedModes)) { snapshot.scrollTop = 0; snapshot.anchor = null; snapshot.view = null; }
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
        clearReveal();
        applyFilters();
        saveReadingState();
      });
    }
    $("search").addEventListener("input", event => queueSearch("research", event.target.value));
    if ($("reader-search-input")) {
      $("reader-search-input").addEventListener("input", event => queueSearch("reader", event.target.value));
    }
    if ($("reader-search-clear")) $("reader-search-clear").addEventListener("click", () => {
      if (state.mode !== "reader") return;
      cancelPendingSearch();
      state.query = "";
      if ($("reader-search-input")) $("reader-search-input").value = "";
      if ($("search")) $("search").value = "";
      clearReveal();
      applyFilters();
      saveReadingState();
      $("reader-search-input")?.focus();
    });
    document.querySelectorAll("[data-language]").forEach(box => {
      box.checked = !!state.enabled[Number(box.dataset.language)];
      box.addEventListener("change", () => {
        state.enabled[Number(box.dataset.language)] = box.checked;
        if (!state.enabled.some(Boolean)) { box.checked = true; state.enabled[Number(box.dataset.language)] = true; }
        writePreference(PREFERENCES.languages, JSON.stringify(state.enabled));
        clearReveal();
        invalidateMetrics();
      });
    });
    // One render per frame, however many scroll events arrive.
    let scrollFrame = 0;
    $("result-list").addEventListener("scroll", () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        renderWindow(); updateReaderPosition();
      });
    }, { passive: true });
    for (const type of ["wheel", "touchstart", "pointerdown"]) {
      $("result-list").addEventListener(type, releaseReaderLink, { passive: true });
    }
    if (globalThis.addEventListener) globalThis.addEventListener("hashchange", () => {
      const hash = globalThis.location && globalThis.location.hash;
      pendingReaderDeepLinkHash = typeof hash === "string" && hash.startsWith("#reader/") ? hash : "";
      readerDeepLinkFailed = false;
      explicitReaderDeepLinkId = null;
      if (pendingReaderDeepLinkHash && state.ids.length) restoreReaderDeepLink();
    });
    $("result-list").addEventListener("keydown", readerKeydown);
    if ($("catalogue-reader-detail")) $("catalogue-reader-detail").addEventListener("keydown", catalogueReaderKeydown);
    $("result-list").addEventListener("click", event => {
      const nav = event.target.closest("[data-nav]");
      if (nav) {
        const index = Number(nav.dataset.line);
        if (nav.dataset.nav === "reader") readInContext(index);
        else if (nav.dataset.nav === "story") openInStory(index);
        else if (nav.dataset.nav === "research") inspectInResearch(index);
        return;
      }
      const button = event.target.closest("[data-expand]");
      if (button) openDetail(Number(button.dataset.expand));
    });
    $("close-detail").addEventListener("click", () => $("detail-dialog").close());
    $("detail-dialog").addEventListener("click", event => {
      const button = event.target.closest("[data-neighbor]");
      if (button) openDetail(Number(button.dataset.neighbor));
    });
    // A resize reflows every row: debounce, then re-measure the whole list.
    // The viewport height has already changed when the event fires, so the
    // reading line is the last known anchor, not a fresh computation.
    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      const anchor = state.mode === "reader" && state.readerAnchor !== null ? { index: state.readerAnchor } : null;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => invalidateMetrics(anchor), 120);
    });
    setInterval(updateMemory, 2000);
  }

  // ---- Verified anchor view ---------------------------------------------
  // A side view over the Reader for one observed menu entry. While it is open
  // the list is hidden and unmeasurable, so everything needed to come back is
  // captured first: the reading line, the exact view and the saved position
  // stay untouched until the view closes.
  let anchorView = null;
  const ANCHOR_NOTE = "Verified anchor lines · not a complete scene";

  function openAnchorView(entry) {
    if (!entry) return false;
    if (state.mode !== "reader") setMode("reader");
    const reopened = anchorView && anchorView.entryId === entry.id;
    if (!anchorView) {
      const anchor = captureReaderAnchor();
      // An explicitly linked or navigated line outranks the geometric one.
      const linked = explicitReaderDeepLinkId || state.navTarget;
      const linkedIndex = linked ? state.ids.indexOf(linked) : -1;
      const view = captureListView();
      const index = linkedIndex >= 0 ? linkedIndex : anchor ? anchor.index : state.readerAnchor;
      anchorView = { entryId: entry.id, index, atEnd: linkedIndex < 0 && !!anchor && anchor.atEnd, view, stale: false };
    }
    anchorView.entryId = entry.id;
    globalThis.EIGETSU_CATALOGUE_READER_SELECTION = entry.id;
    setCatalogueCurrent(entry.id);
    updateReaderTocCurrent(null);
    if ($("catalogue-reader-detail")) $("catalogue-reader-detail").hidden = false;
    if ($("reader-position")) $("reader-position").hidden = true;
    renderWindow();
    renderAnchorView(entry, { keepScroll: reopened });
    updateReaderMeta();
    return true;
  }

  function closeAnchorView({ restore = true } = {}) {
    if (!anchorView) return false;
    const { index, atEnd, view, stale } = anchorView;
    anchorView = null;
    globalThis.EIGETSU_CATALOGUE_READER_SELECTION = null;
    setCatalogueCurrent("");
    if ($("catalogue-reader-detail")) $("catalogue-reader-detail").hidden = true;
    if ($("catalogue-reader-detail-body")) $("catalogue-reader-detail-body").replaceChildren();
    if ($("reader-position")) $("reader-position").hidden = false;
    const status = $("catalogue-reader-status");
    if (status) { status.hidden = true; status.textContent = ""; }
    renderWindow();
    syncListCounts();
    updateReaderMeta();
    if (restore) {
      const position = index === null || index === undefined ? -1 : state.filtered.indexOf(index);
      // Unchanged layout returns to the exact pixel; otherwise the same line
      // returns to the reading position.
      if (!stale && view && sameViewport(view)) restoreListView(view);
      else if (position >= 0) restoreReaderAnchor({ index, atEnd });
      updateReaderPosition(position >= 0 ? position : undefined);
    }
    return true;
  }

  function returnToReader() {
    closeAnchorView();
    const list = $("result-list");
    if (list && typeof list.focus === "function") list.focus({ preventScroll: true });
  }

  function syncListCounts() {
    if ($("result-count")) $("result-count").textContent = number(state.filtered.length);
    const searchStatus = $("reader-search-status");
    if (searchStatus) searchStatus.textContent = state.mode !== "reader" ? "" : state.filtered.length
      ? number(state.filtered.length) + (state.filtered.length === 1 ? " matching line" : " matching lines")
      : "No matching lines. Clear the search or adjust filters.";
  }

  function setCatalogueCurrent(entryId) {
    globalThis.EIGETSU_CATALOGUE_ACTIVE_ID = entryId || "";
    for (const item of document.querySelectorAll("button.catalogue-tree-entry")) {
      item.setAttribute("aria-current", String(!!entryId && item.dataset.entryId === entryId));
    }
  }

  function catalogueEntry(entryId) {
    const shared = globalThis.EIGETSU_SHARED_CATALOGUE;
    return shared && shared.entries.find(item => item.id === entryId) || null;
  }

  function refreshAnchorView() {
    const entry = anchorView && catalogueEntry(anchorView.entryId);
    if (entry) renderAnchorView(entry, { keepScroll: true });
  }

  // Native dialogue row ordinals are physical positions inside one ARCH table;
  // global corpus positions are produced by the worker across all groups. They
  // must never be compared directly. An anchor is aligned only when its exact
  // event ID and all five locale texts identify one unique corpus row whose
  // approved stable ID matches the verified native row identity.
  function anchorCorpusIndex(line) {
    if (!line || typeof line.eventId !== "string" || !Array.isArray(line.texts) || line.texts.length !== 5) return -1;
    const profile = globalThis.DialogueNativeCatalogue && globalThis.DialogueNativeCatalogue.PROFILE;
    const integration = globalThis.DialogueNativeCatalogueIntegration;
    const dialogueStart = integration && integration.dialogueProfile && integration.dialogueProfile.start;
    if (!profile || !Number.isInteger(dialogueStart) || !Number.isInteger(line.lineIndex) || line.lineIndex < 0) return -1;
    if (line.nativeRowIdentity !== profile.id + "/dialogue/" + line.lineIndex) return -1;
    if (!state.texts || state.texts.length < 5) return -1;
    const matches = [];
    for (let index = 0; index < state.ids.length; index++) {
      if (state.eventIds[index] !== line.eventId) continue;
      let same = true;
      for (let language = 0; language < 5; language++) {
        if (state.texts[language][index] !== line.texts[language]) { same = false; break; }
      }
      if (same) matches.push(index);
    }
    if (matches.length !== 1) return -1;
    const rowMatch = /^fatesr\/.+\/(\d+)\/(\d{4,})$/.exec(state.ids[matches[0]] || "");
    if (!rowMatch || Number(rowMatch[1]) !== dialogueStart || Number(rowMatch[2]) !== line.lineIndex) return -1;
    return matches[0];
  }
  function entryAnchors(entry) {
    const matcher = globalThis.DialogueNativeCatalogueIntegration;
    return matcher && entry && entry.kind === "dialogue-title-key"
      ? matcher.matchLocalAnchor("D" + entry.nativeKey, state.nativeAnchorRows) : null;
  }
  function catalogueAnchorMatches(line, query, groups, languageIndex, coverage) {
    const corpusIndex = anchorCorpusIndex(line);
    if (groups && (corpusIndex < 0 || !groups.has(state.groupStarts[corpusIndex]))) return false;
    if (languageIndex >= 0 && isPlaceholderText(line.texts[languageIndex] || "")) return false;
    if (languageIndex < -1) return false;
    if (coverage === "untranslated" && (isPlaceholderText(line.texts[0] || "") || !isPlaceholderText(line.texts[1] || ""))) return false;
    if (coverage === "translated" && isPlaceholderText(line.texts[1] || "")) return false;
    if (!query) return true;
    const needle = query;
    return [line.eventId, ...(line.texts || [])].some(value => typeof value === "string" && value.normalize("NFKC").toLowerCase().includes(needle));
  }
  function renderCatalogueAnchorLine(line, position, query) {
    const index = anchorCorpusIndex(line);
    const primary = readerPrimary();
    const card = element("article", "reader-line catalogue-reader-line");
    card.dataset.anchorPosition = String(position);
    card.dataset.anchorAligned = String(index >= 0);
    card.dataset.eventId = line.eventId || "";
    if (index >= 0) {
      card.dataset.corpusIndex = String(index);
    }
    const tables = (line.languageRows || []).map(row => row.index);
    const source = element("p", "catalogue-line-source");
    source.append(element("span", "", "Row " + line.lineIndex));
    // The table range is repeated provenance: kept in the accessibility tree
    // here and listed in full under "Source and row IDs".
    if (tables.length) source.append(element("span", "catalogue-line-tables", " · tables " + tables[0] + "–" + tables[tables.length - 1]));
    if (index >= 0) {
      const context = element("button", "text-button catalogue-line-context", "Read in context");
      context.type = "button";
      context.setAttribute("aria-label", "Read row " + line.lineIndex + " in context");
      context.addEventListener("click", () => {
        readInContext(index);
        $("result-list").focus({ preventScroll: true });
      });
      source.append(context);
    }
    card.append(source);
    // Source nameplates only: literal localized name-table strings, never
    // inferred speaker names. A missing or ambiguous nameplate stays empty.
    const nameplate = index >= 0 ? readerNameplateNode(index) : null;
    if (nameplate) { card.append(nameplate); card.classList.add("has-name"); }
    const text = line.texts && line.texts[primary] || "";
    const main = element("p", "reader-primary" + (primary === 0 ? " ja" : ""));
    if (isPlaceholderText(text)) { main.classList.add("missing"); main.textContent = MISSING_TEXT; }
    else { main.lang = LANGUAGE_ORDER[primary]; appendFormatted(main, text, query, true); }
    if (state.readerReveal === "hidden") { card.append(main); return card; }
    const order = state.readerTranslation === "auto" ? [1, 0, 2, 3, 4] : [Number(state.readerTranslation)];
    const alternate = order.find(language => language !== primary && !isPlaceholderText(line.texts && line.texts[language] || ""));
    if (alternate === undefined) { card.append(main); return card; }
    const key = index >= 0 ? index : -(position + 1);
    const { control, secondary } = translationParts({
      id: "catalogue-reader-translation-" + position, tag: "p", language: alternate, text: line.texts[alternate],
      query, expanded: state.readerReveal === "always" || revealedTranslations.has(key), card,
      onToggle: open => { if (open) revealedTranslations.add(key); else revealedTranslations.delete(key); }
    });
    card.append(control, main, secondary);
    return card;
  }
  // Says what is missing between two shown anchors instead of closing the gap.
  function anchorGap(before, after, hidden) {
    if (hidden) return number(hidden) + (hidden === 1 ? " verified anchor" : " verified anchors") + " hidden by the current filters";
    if (!before || !after || after.lineIndex - before.lineIndex === 1) return "";
    const from = before.lineIndex + 1, to = after.lineIndex - 1;
    return "Gap · " + (to < from ? "the rows are not adjacent" : from === to ? "row " + from + " is not a verified anchor" : "rows " + from + "–" + to + " are not verified anchors");
  }

  function renderAnchorView(entry, { keepScroll = false } = {}) {
    const shared = globalThis.EIGETSU_SHARED_CATALOGUE;
    const run = shared && shared.runs.find(item => item.entryIds.includes(entry.id));
    const match = entryAnchors(entry);
    const found = match && match.state === "verified-lines" ? match.lines : [];
    const expected = match ? match.expected : 0;
    const query = searchQuery();
    const groups = groupFilterSet();
    const languageIndex = LANGUAGE_ORDER.indexOf(state.languageFilter);
    const languageUnknown = !!state.languageFilter && languageIndex < 0;
    const shown = line => !languageUnknown && catalogueAnchorMatches(line, query, groups, languageIndex, state.coverage);
    const set = (id, value) => { const node = $(id); if (node) node.textContent = value; };
    set("catalogue-reader-detail-title", entry.label || entry.title || entry.id);
    set("catalogue-reader-detail-context", run
      ? [run.chapterLabel, run.label].filter(Boolean).join(" · ") + " · partial menu observation"
      : "Observed entry · menu heading unknown");

    const body = $("catalogue-reader-detail-body");
    // The first visible anchor keeps its place when only the presentation or
    // the filter changed; another entry starts at the top.
    const held = keepScroll && body ? heldAnchor(body) : null;
    let count = 0, hidden = 0, previous = null;
    if (body) {
      body.replaceChildren();
      found.forEach((line, position) => {
        if (!shown(line)) { hidden++; return; }
        const gap = anchorGap(previous, line, hidden);
        if (gap) body.append(element("p", "catalogue-line-gap", gap));
        hidden = 0;
        previous = line;
        count++;
        body.append(renderCatalogueAnchorLine(line, position, query));
      });
      if (count && hidden) body.append(element("p", "catalogue-line-gap", anchorGap(previous, null, hidden)));
      if (!count) body.append(element("p", "catalogue-reader-empty", found.length
        ? "No verified anchors match the current search or filters."
        : match && match.state === "ambiguous" ? "The expected rows are ambiguous in this archive, so none are shown."
          : "No verified lines are known for this entry."));
      else body.append(element("p", "catalogue-line-gap", "End of the verified anchors. What comes before or after them is not established."));
      if (held) restoreHeldAnchor(body, held); else body.scrollTop = 0;
    }
    const missing = match ? match.missing.length : 0;
    const summary = number(count) + " of " + number(found.length) + " verified anchors shown · " + number(expected) + " expected" +
      (missing ? " · " + number(missing) + " missing from this archive" : "");
    set("catalogue-reader-detail-evidence", ANCHOR_NOTE + " · " + summary);
    const source = globalThis.EIGETSU_NATIVE_CATALOGUE_SOURCE;
    set("catalogue-reader-detail-raw", [
      "Archive: " + (source ? source.name + " (" + (source.automatic ? "found in the open game folder" : "selected by hand") + ")" : "unknown"),
      "Profile: " + (source && source.profileId || "unknown"),
      ...found.map(line => {
        const corpusIndex = anchorCorpusIndex(line);
        return line.eventId + " · menu token D" + entry.nativeKey + " · script file " + line.scriptOrdinal + " · row " + line.lineIndex +
          ((line.languageRows || []).length ? " in tables " + line.languageRows.map(row => row.index).join(", ") : "") +
          (corpusIndex >= 0 ? " · open source line " + state.ids[corpusIndex] : " · not matched to a line of the open source");
      }),
      ...(match ? match.missing.map(anchor => anchor.eventId + " · expected, not found in this archive") : []),
      "Only these single rows are verified. No scene extent, order or link between title and script contents is implied."
    ].join("\n"));
    const status = $("catalogue-reader-status");
    if (status) { status.hidden = false; status.textContent = summary + "."; }
    set("result-count", number(count));
    set("reader-search-status", count ? number(count) + (count === 1 ? " matching verified anchor" : " matching verified anchors")
      : "No verified anchors match. Clear the search or adjust filters.");
  }

  function heldAnchor(body) {
    if (typeof body.getBoundingClientRect !== "function" || !body.scrollTop) return null;
    const top = body.getBoundingClientRect().top;
    for (const card of body.querySelectorAll(".catalogue-reader-line")) {
      const box = card.getBoundingClientRect();
      if (box.bottom > top + 1) return { position: card.dataset.anchorPosition, offset: top - box.top, scrollTop: body.scrollTop };
    }
    return { position: null, offset: 0, scrollTop: body.scrollTop };
  }

  function restoreHeldAnchor(body, held) {
    const card = held.position === null ? null
      : [...body.querySelectorAll(".catalogue-reader-line")].find(item => item.dataset.anchorPosition === held.position);
    if (!card) { body.scrollTop = held.scrollTop; return; }
    const box = card.getBoundingClientRect();
    body.scrollTop += box.top - body.getBoundingClientRect().top + Math.min(held.offset, Math.max(0, box.height - 1));
  }

  // Keyboard scrolling for the independent anchor document. Wheel and touch
  // scrolling are native to the overflow container.
  function catalogueReaderKeydown(event) {
    if (!catalogueDetailActive()) return;
    const body = $("catalogue-reader-detail-body");
    const target = event.target || {};
    const tag = (target.tagName || "").toUpperCase();
    if (!body || ["INPUT", "SELECT", "TEXTAREA"].includes(tag) || target.isContentEditable) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return; // browser shortcuts
    const prevent = () => { if (event.preventDefault) event.preventDefault(); };
    const key = event.key;
    // Reader commands work anywhere in the view.
    if (key === "Escape") { prevent(); returnToReader(); return; }
    if (key === "g") { prevent(); showReaderContents(); return; }
    if (key === "]" || key === "[") {
      prevent();
      if (stepReaderChapter(key === "]" ? 1 : -1)) $("result-list").focus({ preventScroll: true });
      return;
    }
    // Space and Enter belong to a focused control.
    if (["BUTTON", "SUMMARY", "A"].includes(tag)) return;
    const step = 56;
    const page = Math.max(120, body.clientHeight - step);
    if (key === "ArrowDown" || key === "j") { prevent(); body.scrollTop += step; }
    else if (key === "ArrowUp" || key === "k") { prevent(); body.scrollTop -= step; }
    else if (key === "PageDown" || (key === " " && !event.shiftKey)) { prevent(); body.scrollTop += page; }
    else if (key === "PageUp" || key === " ") { prevent(); body.scrollTop -= page; }
    else if (key === "Home") { prevent(); body.scrollTop = 0; }
    else if (key === "End") { prevent(); body.scrollTop = body.scrollHeight; }
    else if (key === "t") {
      prevent();
      const box = body.getBoundingClientRect();
      const card = [...body.querySelectorAll(".catalogue-reader-line")].find(item => {
        const rect = item.getBoundingClientRect();
        return rect.bottom > box.top + 8 && rect.top < box.bottom - 8;
      });
      const toggle = card && card.querySelector(".reader-reveal");
      if (toggle) toggle.click();
    }
  }

  // Optional shared catalogue. It adds the observed menu runs beside the Story
  // outline and the Reader contents and never replaces either of them.
  function chooseCatalogueEntry(entry) {
    if (!openAnchorView(entry)) return;
    // The drawer covers the document on narrow screens.
    if (typeof innerWidth === "number" && innerWidth < 901) closeDrawer();
    const body = $("catalogue-reader-detail-body");
    if (body && typeof body.focus === "function") body.focus({ preventScroll: true });
    const panel = $("catalogue-reader-detail");
    if (panel && typeof panel.scrollIntoView === "function") panel.scrollIntoView({ block: "nearest" });
  }

  // Closing the drawer by hand returns focus to whatever opens it again: the
  // Reader hides the drawer's own toggle while it is closed.
  function dismissDrawer() {
    closeDrawer();
    const opener = state.mode === "reader" && $("reader-contents") ? $("reader-contents") : $("mobile-filter-toggle");
    if (opener && typeof opener.focus === "function") opener.focus();
  }

  function closeDrawer() {
    if ($("sidebar")) $("sidebar").classList.remove("is-open");
    for (const id of ["mobile-filter-toggle", "reader-contents"]) if ($(id)) $(id).setAttribute("aria-expanded", "false");
  }

  // The one action an entry really has in a view, or null. An entry without
  // verified lines is information, not a control.
  function catalogueAction(view, entry) {
    const match = entryAnchors(entry);
    if (!match || match.state !== "verified-lines") return null;
    const count = match.lines.length;
    const lines = number(count) + (count === 1 ? " verified line" : " verified lines");
    if (view !== "research") return { label: lines, hint: "Read " + lines + " in the Reader", run: () => chooseCatalogueEntry(entry) };
    const index = match.lines.map(anchorCorpusIndex).find(value => value >= 0);
    // Research inspects lines of the open source, so it links only to those.
    return index === undefined ? null
      : { label: "inspect first verified line", hint: "Open " + state.ids[index] + " in the Research list", run: () => inspectInResearch(index) };
  }

  function renderSharedCatalogue() {
    const shared = globalThis.EIGETSU_SHARED_CATALOGUE;
    const available = !!(shared && globalThis.DialogueCatalogueNavigation);
    const raw = $("catalogue-raw-order") && $("catalogue-raw-order").checked;
    const nativeOrder = $("catalogue-native-order") && $("catalogue-native-order").checked;
    if ($("catalogue-research-options")) $("catalogue-research-options").hidden = !available;
    for (const view of ["story", "reader", "research"]) {
      const container = $("catalogue-" + view + "-nav");
      if (!container) continue;
      container.hidden = !available;
      if (!available) { container.replaceChildren(); continue; }
      globalThis.DialogueCatalogueNavigation.render(container, shared, {
        view, raw: view === "research" && raw, nativeOrder: view === "research" && nativeOrder,
        activeId: anchorView ? anchorView.entryId : "",
        actionFor: entry => catalogueAction(view, entry),
        onSelect: (entryId, entry, action) => {
          action.run();
          globalThis.dispatchEvent(new CustomEvent("eigetsu-catalogue-entry", { detail: { entryId, view } }));
        }
      });
    }
    // An open anchor view follows its catalogue, or closes with it.
    if (anchorView) {
      if (available && catalogueEntry(anchorView.entryId)) refreshAnchorView();
      else closeAnchorView();
    }
  }
  const rawOrderControl = $("catalogue-raw-order");
  const nativeOrderControl = $("catalogue-native-order");
  if (rawOrderControl) rawOrderControl.addEventListener("change", () => {
    if (rawOrderControl.checked && nativeOrderControl) nativeOrderControl.checked = false;
    renderSharedCatalogue();
  });
  if (nativeOrderControl) nativeOrderControl.addEventListener("change", () => {
    if (nativeOrderControl.checked && rawOrderControl) rawOrderControl.checked = false;
    renderSharedCatalogue();
  });
  if (globalThis.addEventListener) globalThis.addEventListener("eigetsu-catalogue-change", renderSharedCatalogue);
  // ---- Catalogue lifecycle ----------------------------------------------
  // A committed catalogue lives exactly as long as the source it was committed
  // with. One attempt at a time may replace it: a newer attempt, or a newly
  // committed source, ends the old one by identity, so a late result has
  // nowhere to land. An attempt that fails changes nothing but the status.
  let catalogueRecord = null;  // { manual, generation, name }
  let catalogueAttempt = null; // { spec, manual, generation, fallback, worker, abandon }
  let cataloguePaused = null;  // the attempt a source selection paused

  function catalogueStatus(message, tone = "info") {
    for (const id of ["catalogue-archive-status", "catalogue-reader-source", "catalogue-research-source"]) {
      const node = $(id);
      if (!node) continue;
      node.textContent = message;
      node.dataset.tone = tone;
    }
  }

  function stopCatalogueAttempt() {
    const attempt = catalogueAttempt;
    catalogueAttempt = null;
    if (attempt && attempt.worker) attempt.worker.terminate();
    if (attempt && attempt.abandon) attempt.abandon();
    return attempt;
  }

  function describeCommittedCatalogue() {
    const source = globalThis.EIGETSU_NATIVE_CATALOGUE_SOURCE;
    return source ? "The catalogue from " + source.name + " stays active." : "";
  }

  function pauseCatalogueAttempt() {
    const attempt = stopCatalogueAttempt();
    if (!attempt) return;
    cataloguePaused = { ...attempt.spec, fallback: attempt.fallback };
    catalogueStatus("Catalogue check paused while another source is selected. " + describeCommittedCatalogue());
  }

  function resumeCatalogueAttempt() {
    const paused = cataloguePaused;
    cataloguePaused = null;
    if (paused) void runCatalogueAttempt(paused);
  }

  // Ends the previous source's catalogue when a new source is committed. An
  // archive picked by hand while that source was still loading was picked for
  // it, so it stays.
  function bindCatalogueToSource(token, message) {
    cataloguePaused = null;
    const current = catalogueAttempt || catalogueRecord;
    if (current && current.manual && current.generation === token) {
      if (catalogueRecord && catalogueRecord.generation !== token) dropCatalogue();
      else renderSharedCatalogue(); // Research links depend on the new lines
      return;
    }
    stopCatalogueAttempt();
    dropCatalogue();
    catalogueStatus(message || "Looking for the catalogue in this folder…");
  }

  function dropCatalogue() {
    catalogueRecord = null;
    state.nativeAnchorRows = [];
    delete globalThis.EIGETSU_SHARED_CATALOGUE;
    delete globalThis.EIGETSU_NATIVE_CATALOGUE_SOURCE;
    renderSharedCatalogue();
  }

  // The archive is read and validated in its own worker, which opens only the
  // tables it needs. Terminating the worker abandons the read.
  function readCatalogueFile(attempt, file) {
    return new Promise((resolve, reject) => {
      attempt.abandon = () => resolve(null);
      const reader = new Worker("native-catalogue-worker.js");
      attempt.worker = reader;
      reader.addEventListener("message", event => {
        const data = event.data || {};
        if (data.type === "done") resolve(data);
        else if (data.type === "error") reject(Object.assign(new Error(data.message || "The archive could not be read."), { name: data.name || "Error" }));
      });
      reader.addEventListener("error", event => reject(new Error(event.message || "The catalogue reader could not start.")));
      reader.addEventListener("messageerror", () => reject(new Error("The catalogue reader returned unreadable data.")));
      reader.postMessage({ type: "load", file });
    });
  }

  function catalogueFailure(error) {
    if (error && ["NotAllowedError", "SecurityError", "NotReadableError"].includes(error.name)) {
      return "The browser was not allowed to read the archive. Reconnect the game folder or select the archive again.";
    }
    if (error && error.name === "NotFoundError") return "The archive is no longer at that location.";
    const reason = String(error && error.message || "unsupported local profile").replace(/\.$/, "");
    return "This archive cannot be used: " + reason + ".";
  }

  // `locate` yields { file, label } or { message }. Every await is followed by
  // the one check that matters: is this still the current attempt?
  // A hand-picked archive always wins over the automatic check. The check it
  // displaced is kept as the fallback and runs again if the pick fails.
  async function runCatalogueAttempt({ manual, locate, lead = "", fallback = null }) {
    const spec = { manual, locate };
    if (!manual && catalogueRecord && catalogueRecord.manual) return false;
    if (!manual && catalogueAttempt && catalogueAttempt.manual) { catalogueAttempt.fallback = spec; return false; }
    const paused = manual ? cataloguePaused : null;
    // A new pick retires whatever a source selection had paused: canceling that
    // selection must not bring an older pick back over this one.
    if (manual) cataloguePaused = null;
    const interrupted = stopCatalogueAttempt() || (paused && { manual: paused.manual, fallback: paused.fallback, spec: paused });
    if (manual && interrupted && !fallback) fallback = interrupted.manual ? interrupted.fallback : interrupted.spec;
    const attempt = { spec, manual, generation: selection.token, fallback, worker: null, abandon: null };
    catalogueAttempt = attempt;
    const current = () => catalogueAttempt === attempt;
    const finish = (message, tone) => {
      if (attempt.worker) attempt.worker.terminate();
      catalogueAttempt = null;
      catalogueStatus((lead ? lead + " " : "") + message, tone);
    };
    catalogueStatus((lead ? lead + " " : "") + (manual ? "Checking the selected archive…" : "Checking this folder's catalogue…"), "busy");
    try {
      const found = await locate();
      if (!current()) return false;
      if (!found.file) { finish(found.message, "warn"); return false; }
      const data = await readCatalogueFile(attempt, found.file);
      if (!current() || !data) return false;
      const integration = catalogueIntegration();
      const expected = integration.confirmedAnchors.length;
      if (!data.parsed || !Array.isArray(data.lines)) throw new Error("the catalogue reader returned an incomplete result");
      // Built and checked before anything is replaced.
      const shared = integration.makeCatalogue(data.parsed);
      globalThis.EIGETSU_SHARED_CATALOGUE = shared;
      globalThis.EIGETSU_NATIVE_CATALOGUE_SOURCE = { name: found.label, profileId: data.parsed.profileId, automatic: !manual };
      state.nativeAnchorRows = data.lines;
      catalogueRecord = { manual, generation: attempt.generation, name: found.label };
      finish((manual ? "Catalogue loaded from the selected archive " : "Catalogue loaded from ") + found.label + ". " +
        number(shared.entries.length) + " observed menu entries; " + number(data.lines.length) + " of " + number(expected) +
        " expected dialogue lines verified. Read locally, never uploaded.", "ok");
      renderSharedCatalogue();
      return true;
    } catch (error) {
      if (!current()) return false;
      const kept = describeCommittedCatalogue();
      const message = catalogueFailure(error) + " " + (kept || "Story and Reader contents still work.");
      finish(message, "warn");
      if (attempt.fallback && !kept) void runCatalogueAttempt({ ...attempt.fallback, lead: message });
      return false;
    }
  }

  function loadNativeCatalogueFromFile(file, label) {
    if (!file) return Promise.resolve(false);
    return runCatalogueAttempt({ manual: true, locate: async () => ({ file, label: label || file.name }) });
  }

  function catalogueIntegration() {
    const integration = globalThis.DialogueNativeCatalogueIntegration;
    if (!integration || !globalThis.DialogueNativeCatalogue) throw new Error("the catalogue modules did not load");
    return integration;
  }

  // The archive belonging to the folder this very selection was given. Another
  // folder's saved handle is never consulted, whatever the two are called.
  async function locateFolderCatalogue(candidate) {
    const integration = catalogueIntegration();
    const label = integration.CATALOGUE_PATH;
    if (integration.isVerifiedCataloguePath(candidate.path)) return { file: candidate.file, label };
    const missing = { message: label + " is not in this folder. Story and Reader contents still work, or select an archive by hand." };
    const folder = candidate.folder || {};
    // The archive sits beside the dialogue container's own directory.
    const segments = String(candidate.path || "").split("/").filter(Boolean);
    if (Array.isArray(folder.listing)) {
      const matches = folder.listing.filter(item => item.file && integration.isVerifiedCataloguePath(item.path));
      const beside = matches.filter(item => String(item.path).toLowerCase() ===
        [...segments.slice(0, -2), label].join("/").toLowerCase());
      const chosen = beside.length === 1 ? beside : matches;
      if (chosen.length > 1) return { message: "This folder holds " + number(chosen.length) + " copies of " + label + ", so none was chosen. Select one by hand." };
      return chosen.length ? { file: chosen[0].file, label } : missing;
    }
    const api = folderApi();
    if (!api || !folder.handle || typeof folder.handle.getDirectoryHandle !== "function") return missing;
    // Paths start with the folder's own name, which is not a step inside it.
    const root = segments[0] || "folder";
    const sibling = [...segments.slice(0, -1), label.split("/").pop()].join("/");
    const paths = new Set([[root, ...segments.slice(1, -2), label].join("/"), root + "/" + label]);
    if (integration.isVerifiedCataloguePath(sibling)) paths.add(sibling);
    for (const containerPath of paths) {
      const found = await api.locateInFolder(folder.handle, { containerPath, size: -1, lastModified: -1 });
      if (found && found.file) return { file: found.file, label };
    }
    return missing;
  }

  function autoLoadCatalogue(token, candidate) {
    const committed = selection.committed;
    if (!committed || committed.token !== token || committed.kind !== "folder") return Promise.resolve(false);
    return runCatalogueAttempt({ manual: false, locate: () => locateFolderCatalogue(candidate) });
  }

  const nativeArchiveInput = $("catalogue-archive-input");
  if (nativeArchiveInput) nativeArchiveInput.addEventListener("change", event => {
    const file = event.target.files && event.target.files[0];
    // Closing the picker without a choice is not a decision about the archive.
    if (!file) { toast("No archive selected. Nothing changed."); return; }
    void loadNativeCatalogueFromFile(file, file.name);
    // Cleared so the same archive can be tried again.
    event.target.value = "";
  });

  state.enabled = savedLanguages() || state.enabled;
  startupEnabled = state.enabled.slice();
  const storedCoverage = readPreference(PREFERENCES.coverage);
  state.coverage = ["untranslated", "translated"].includes(storedCoverage) ? storedCoverage : "";
  state.tech = readPreference(PREFERENCES.technical) === "on";
  // Rendered is the default; only an explicit Raw choice turns it off.
  state.rendered = readPreference(PREFERENCES.preview) !== "off";
  const storedReaderLanguage = Number(readPreference(PREFERENCES.readerLanguage));
  if (readPreference(PREFERENCES.readerLanguage) !== null && Number.isInteger(storedReaderLanguage) && storedReaderLanguage >= 0 && storedReaderLanguage < 5) state.readerLanguage = storedReaderLanguage;
  const storedTranslation = readPreference(PREFERENCES.readerTranslation);
  if (storedTranslation === "auto") state.readerTranslation = "auto";
  else if (storedTranslation !== null && Number.isInteger(Number(storedTranslation)) && Number(storedTranslation) >= 0 && Number(storedTranslation) < 5) state.readerTranslation = String(Number(storedTranslation));
  const storedReveal = readPreference(PREFERENCES.readerReveal);
  if (REVEAL_MODES.includes(storedReveal)) state.readerReveal = storedReveal;
  const storedSize = Number(readPreference(PREFERENCES.readerSize));
  if (READER_SIZES.includes(storedSize)) state.readerSize = storedSize;
  const storedMeasure = readPreference(PREFERENCES.readerMeasure);
  if (READER_MEASURES.includes(storedMeasure)) state.readerMeasure = storedMeasure;
  state.readerFocus = readPreference(PREFERENCES.readerFocus) === "on";
  prefillHostedBase();
  metricReset(0);
  bindEvents();
  renderSharedCatalogue();
  applyReaderPreferences();
  updateReaderMeta();
  setMode(readPreference(PREFERENCES.mode) || "research", { persist: false });
  renderStoryOutline(chapterEntries());
  renderWindow();
  renderSourceStatus();
  void initFolder();
  // Small surface for the automated tests.
  globalThis.DialogueFatesr = {
    normalizeWithMap, highlight, state, renderWindow, applyFilters, openDetail, droppedItem, rebuildProvisional, forgetFolder,
    readAssociations, applyAssociations, loadHosted, applyHostedAssociations, hosted, prefillHostedBase, resolveHostedBase, restoreReadingState, saveReadingState, restoreReaderDeepLink, updateReaderDeepLink, readerDeepLinkPending: () => pendingReaderDeepLinkHash,
    setMode, chapterEntries, renderStoryOutline, selectStory, syncStorySelection, connectFiles,
    appendFormatted, detailText, storedRawText, copyDetail, plainKeysFor,
    readerPrimary, translationFor, primarySection, verifiedSpeakers,
    nameplateRowAt, nameplateLabelAt, nameplateDetailFields, researchNameplateLanguage,
    readerNameplateNode, researchNameplateNode, readerSectionCatalog,
    renderReaderToc, goToReaderSection, readingLinePosition, captureReaderAnchor, restoreReaderAnchor,
    updateReaderPosition, readerKeydown, applyReaderPreferences, updateReaderLanguageOptions, updateReaderMeta,
    stepReading, jumpReaderSection, toggleReadingLineTranslation, datasetIdentity,
    readInContext, openInStory, inspectInResearch, selectReaderChapter, stepReaderChapter,
    readerChapterEntries, readerChapterIndex, storyEntryFor, ensureReaderChapter, updateChapterNav, chapterPositions,
    metricReset, metricSet, metricPrefix, metricIndexAt, ESTIMATED_ROW,
    rowGap, saveChapterPositions, sectionKeysAt,
    sourceSelection: () => ({ ...selection, pending: selection.pending ? { ...selection.pending } : null }), renderSharedCatalogue,
    connectHandle, reconnectFolder, anchorCorpusIndex, catalogueDetailActive, autoLoadCatalogue, loadNativeCatalogueFromFile,
    catalogueState: () => ({ record: catalogueRecord && { ...catalogueRecord }, loading: !!catalogueAttempt, manualLoading: !!(catalogueAttempt && catalogueAttempt.manual) }),
  };
})();
