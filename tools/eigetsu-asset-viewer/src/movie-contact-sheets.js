// SPDX-License-Identifier: GPL-3.0-only
// On-demand contact sheets from files in a user-connected game folder.
// This module never persists frames, media bytes, or generated object URLs.
import {resolveExactLocalMovie} from "./catalog-movie-match.js";

const PAGE_SIZE = 40;
const DEFAULT_FRAME_COUNT = 6;
const MAX_FRAME_COUNT = 6;
const DEFAULT_FRAME_WIDTH = 160;
const MAX_CONTACT_SHEET_BYTES = 512 * 1024;

function knownLabelFor(entry, knownLabels) {
  const keys = [entry?.fileId, entry?.id, entry?.name].filter(value => typeof value === "string");
  for (const key of keys) {
    const value = knownLabels instanceof Map ? knownLabels.get(key) : knownLabels?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return typeof entry?.knownLabel === "string" && entry.knownLabel.trim() ? entry.knownLabel.trim() : null;
}

// Keep identifiers visible even when no verified name mapping is available.
// A filename is an identifier here, never treated as a character or scene name.
export function movieContactRow(entry, knownLabels = {}) {
  const identifier = [entry?.fileId, entry?.id, entry?.name].find(value => typeof value === "string" && value.length);
  return {entry, identifier: identifier ?? "Unknown movie identifier", label: knownLabelFor(entry, knownLabels)};
}

export async function resolveMovieContactFile(entry, {
  entries = [], identity = null, read, hash, isLive = () => true, chooseManual = null
} = {}) {
  if (!isLive()) return {status: "cancelled"};
  if (identity) {
    const exact = await resolveExactLocalMovie(entries, identity, {read, hash, isLive});
    if (exact.status === "match") return {status: "match", entry: exact.entry, exact: true};
    if (exact.status === "cancelled" || !isLive()) return {status: "cancelled"};
    // Ambiguous, missing, unreadable, and mismatched exact candidates all go
    // through an explicit user choice. No filename or ID hint is promoted.
    if (typeof chooseManual !== "function") return {status: exact.status, manualRequired: true};
    const manual = await chooseManual({entry, exactStatus: exact.status});
    if (!isLive()) return {status: "cancelled"};
    return manual ? {status: "manual", entry: manual, exact: false} : {status: "cancelled"};
  }
  // Clicking a row from the connected folder is an explicit local-file choice.
  return {status: "manual", entry, exact: false};
}

function waitFor(target, event, signal, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(() => finish(new Error("Timed out while reading a local movie frame.")), timeoutMs);
    const finish = error => {
      clearTimeout(timer);
      target.removeEventListener(event, onEvent);
      target.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
      error ? reject(error) : resolve();
    };
    const onEvent = () => finish();
    const onError = () => finish(new Error("The browser could not decode this local movie."));
    const onAbort = () => finish(new DOMException("Aborted", "AbortError"));
    target.addEventListener(event, onEvent, {once: true});
    target.addEventListener("error", onError, {once: true});
    signal?.addEventListener("abort", onAbort, {once: true});
  });
}

async function waitForMetadata(video, signal, timeoutMs) {
  if (video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0) return;
  const ready = waitFor(video, "loadedmetadata", signal, timeoutMs);
  video.load();
  await ready;
  if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error("Movie duration is unavailable.");
}

// Decode one movie at a time, seek to evenly spaced points, draw into one small
// canvas, and retain only one bounded contact-sheet Blob URL. No play() call is
// made; the muted video is used only for local frame seeking and decoding.
export async function sampleLocalMovie(file, {
  documentRef = globalThis.document, URLRef = globalThis.URL,
  frameCount = DEFAULT_FRAME_COUNT, frameWidth = DEFAULT_FRAME_WIDTH,
  maxBytes = MAX_CONTACT_SHEET_BYTES, signal, timeoutMs = 12000,
  onFrame = () => {}
} = {}) {
  if (!file || typeof file.slice !== "function") throw new Error("Choose a local movie file.");
  const count = Number.isSafeInteger(frameCount) ? Math.max(1, Math.min(MAX_FRAME_COUNT, frameCount)) : DEFAULT_FRAME_COUNT;
  const width = Number.isSafeInteger(frameWidth) ? Math.max(64, Math.min(240, frameWidth)) : DEFAULT_FRAME_WIDTH;
  const video = documentRef.createElement("video");
  video.muted = true; video.defaultMuted = true; video.volume = 0;
  video.autoplay = false; video.controls = false; video.preload = "metadata"; video.playsInline = true;
  if (video.audioTracks) for (const track of video.audioTracks) track.enabled = false;
  const sourceUrl = URLRef.createObjectURL(file);
  let sheetUrl = null, released = false;
  try {
    video.src = sourceUrl;
    await waitForMetadata(video, signal, timeoutMs);
    const duration = video.duration;
    const columns = Math.min(3, count), rows = Math.ceil(count / columns);
    const height = Math.max(36, Math.min(135, Math.round(width * video.videoHeight / Math.max(1, video.videoWidth))));
    const gap = 6, caption = 19, pad = 6;
    const canvas = documentRef.createElement("canvas");
    canvas.width = pad * 2 + columns * width + (columns - 1) * gap;
    canvas.height = pad * 2 + rows * (height + caption) + (rows - 1) * gap;
    const context = canvas.getContext("2d", {alpha: false});
    if (!context) throw new Error("Canvas rendering is unavailable.");
    context.fillStyle = "#171a20"; context.fillRect(0, 0, canvas.width, canvas.height);
    const times = Array.from({length: count}, (_, index) => duration * (index + 0.5) / count);
    for (let index = 0; index < times.length; index++) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const seeked = waitFor(video, "seeked", signal, timeoutMs);
      video.currentTime = times[index];
      await seeked;
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const x = pad + (index % columns) * (width + gap);
      const y = pad + Math.floor(index / columns) * (height + caption + gap);
      context.drawImage(video, x, y, width, height);
      context.fillStyle = "#f1f3f5";
      context.font = "12px sans-serif";
      context.fillText(times[index].toFixed(1) + " s", x + 2, y + height + 14);
      onFrame(times[index]);
    }
    video.pause();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.68));
    if (!blob || blob.size > maxBytes) throw new Error("The local contact sheet exceeded its memory limit.");
    sheetUrl = URLRef.createObjectURL(blob);
    const release = () => {
      if (released) return;
      released = true;
      video.pause(); video.removeAttribute("src");
      try { video.load(); } catch {}
      URLRef.revokeObjectURL(sourceUrl);
      if (sheetUrl) URLRef.revokeObjectURL(sheetUrl);
    };
    return {url: sheetUrl, frameTimes: times, width: canvas.width, height: canvas.height, bytes: blob.size, release};
  } catch (error) {
    video.pause(); video.removeAttribute("src");
    try { video.load(); } catch {}
    URLRef.revokeObjectURL(sourceUrl);
    if (sheetUrl) URLRef.revokeObjectURL(sheetUrl);
    throw error;
  }
}

// Small reusable catalog-to-folder component. It renders 40 rows at a time,
// samples only after an explicit request, and keeps only the selected sheet.
export function createMovieContactSheets({
  root, entries = [], identityEntries = entries, knownLabels = {}, identityFor = () => null,
  read, hash, getFile = entry => entry.file ?? entry.handle?.getFile?.(),
  chooseManual = null, onOpen = () => {}, documentRef = root?.ownerDocument ?? globalThis.document,
  URLRef = globalThis.URL, frameCount = DEFAULT_FRAME_COUNT, maxRowsPerPage = PAGE_SIZE
} = {}) {
  if (!root || !documentRef) throw new Error("A browser root element is required.");
  let shown = 0, generation = 0, abort = null, current = null, currentEntry = null, activeButton = null, activeRow = null, operationToken = null;
  const rows = entries.map(entry => movieContactRow(entry, knownLabels));
  const candidates = Array.isArray(identityEntries) ? identityEntries : entries;
  const list = documentRef.createElement("div"); list.className = "movie-contact-list";
  // Compatibility status node (tests/selectors); inline row status is authoritative UI.
  const compatStatus = documentRef.createElement("p"); compatStatus.className = "movie-contact-status"; compatStatus.setAttribute("role", "status"); compatStatus.hidden = true;
  const more = documentRef.createElement("button"); more.type = "button"; more.textContent = "Show more movies";
  const resetRow = row => {
    if (!row) return;
    row.status.textContent = "";
    row.status.hidden = true;
    row.sheet.hidden = true; row.sheet.removeAttribute("src");
    row.cancel.hidden = true;
    row.manualButton.hidden = true;
    row.expansion.hidden = true;
  };
  const setRowStatus = (row, message) => {
    compatStatus.textContent = message || "";
    compatStatus.hidden = !message;
    if (!row) return;
    row.status.textContent = message || "";
    row.status.hidden = !message;
    row.expansion.hidden = !message && row.sheet.hidden && row.manualButton.hidden && row.cancel.hidden;
  };
  const clearActive = (message = "") => {
    abort?.abort(); abort = null;
    if (operationToken) restoreOperationButtons(operationToken);
    else if (activeButton) activeButton.disabled = false;
    activeButton = null;
    const row = activeRow;
    activeRow = null;
    current?.release(); current = null; currentEntry = null;
    if (row) {
      row.sheet.hidden = true; row.sheet.removeAttribute("src");
      row.cancel.hidden = true;
      row.manualButton.hidden = true;
      setRowStatus(row, message);
      row.expansion.hidden = !message;
    } else {
      compatStatus.textContent = message || ""; compatStatus.hidden = !message;
    }
  };
  const restoreOperationButtons = token => {
    for (const [button, wasDisabled] of token.buttons) button.disabled = wasDisabled;
  };
  const beginOperation = (row, button) => {
    if (operationToken) return null;
    const buttons = [...root.querySelectorAll(".movie-contact-actions button, .movie-contact-inline-controls button:not(.secondary)")].map(control => [control, control.disabled]);
    const token = {request: ++generation, controller: new AbortController(), row, button, buttons};
    operationToken = token; abort = token.controller; activeButton = button; activeRow = row;
    for (const [control] of buttons) control.disabled = true;
    return token;
  };
  const finishOperation = token => {
    restoreOperationButtons(token);
    if (activeButton === token.button) activeButton = null;
    if (operationToken === token) {
      operationToken = null;
      if (abort === token.controller) abort = null;
    }
  };
  const renderPage = () => {
    const end = Math.min(rows.length, shown + Math.max(1, maxRowsPerPage));
    for (; shown < end; shown++) {
      const row = rows[shown], section = documentRef.createElement("section"); section.className = "movie-contact-row";
      const heading = documentRef.createElement("div");
      const id = documentRef.createElement("strong"); id.textContent = "Identifier: " + row.identifier;
      const label = documentRef.createElement("span"); label.textContent = row.label ? "Known label: " + row.label : "Known label: unavailable";
      heading.append(id, label);
      const actions = documentRef.createElement("div"); actions.className = "movie-contact-actions";
      const sample = documentRef.createElement("button"); sample.type = "button"; sample.textContent = "Generate local frames";
      const open = documentRef.createElement("button"); open.type = "button"; open.textContent = "Open in viewer";
      actions.append(sample, open);
      // Inline expansion beneath header: progress/errors/cancel and local frames.
      const expansion = documentRef.createElement("div"); expansion.className = "movie-contact-expansion"; expansion.hidden = true;
      const status = documentRef.createElement("p"); status.className = "movie-contact-row-status"; status.setAttribute("role", "status"); status.hidden = true;
      const controls = documentRef.createElement("div"); controls.className = "movie-contact-inline-controls";
      const manual = documentRef.createElement("button"); manual.type = "button"; manual.textContent = "Choose local file manually"; manual.hidden = true;
      const cancel = documentRef.createElement("button"); cancel.type = "button"; cancel.className = "secondary"; cancel.textContent = "Cancel"; cancel.hidden = true;
      controls.append(manual, cancel);
      const sheet = documentRef.createElement("img"); sheet.className = "movie-contact-sheet"; sheet.alt = "Local movie contact sheet"; sheet.hidden = true;
      expansion.append(status, controls, sheet);
      row.status = status; row.sheet = sheet; row.manualButton = manual; row.cancel = cancel; row.expansion = expansion; row.section = section;
      sample.addEventListener("click", () => void select(row, sample, false));
      manual.addEventListener("click", () => void select(row, manual, true));
      cancel.addEventListener("click", () => { if (activeRow === row) clearActive("Preview cancelled."); });
      open.addEventListener("click", () => void openInViewer(row, open));
      section.append(heading, actions, expansion); list.append(section);
    }
    more.hidden = shown >= rows.length;
  };
  async function openInViewer(row, button) {
    const token = beginOperation(row, button);
    if (!token) return;
    const live = () => operationToken === token && token.request === generation && !token.controller.signal.aborted;
    setRowStatus(row, "Checking the local movie identity.");
    try {
      const source = await resolveMovieContactFile(row.entry, {entries:candidates, identity:identityFor(row.entry), read, hash, isLive:live});
      if (!live()) return;
      if (source.status === "cancelled") { setRowStatus(row, "Movie selection cancelled."); return; }
      if (source.manualRequired) { setRowStatus(row, "Exact identity was not verified. The movie was not opened."); return; }
      const file = typeof source.entry?.slice === "function" ? source.entry : await getFile(source.entry);
      if (!live()) return;
      if (!file) throw new Error("The local movie is unavailable. Reconnect the game folder or choose it manually.");
      await onOpen(source.entry, file, {exact:!!source.exact});
    } catch (error) {
      if (live()) setRowStatus(row, error.name === "AbortError" ? "Movie selection cancelled." : (error.message || "Could not open this local movie."));
    } finally { finishOperation(token); }
  }
  async function select(row, button, manualChoice = false) {
    const previousRow = activeRow;
    const token = beginOperation(row, button);
    if (!token) return;
    if (previousRow && previousRow !== row) resetRow(previousRow);
    current?.release(); current = null; currentEntry = null;
    row.sheet.hidden = true; row.sheet.removeAttribute("src");
    row.expansion.hidden = false; row.status.hidden = false; row.manualButton.hidden = true; row.cancel.hidden = false;
    setRowStatus(row, "Checking the local movie.");
    const live = () => operationToken === token && token.request === generation && !token.controller.signal.aborted;
    try {
      let source;
      if (manualChoice) {
        // Start the chooser from its click handler so browser file-picker transient activation remains available.
        const chosen = await chooseManual({movie:row.entry, exactStatus:row.exactStatus});
        source = chosen ? {status:"manual", entry:chosen, exact:false} : {status:"cancelled"};
      } else source = await resolveMovieContactFile(row.entry, {entries:candidates, identity:identityFor(row.entry), read, hash, isLive:live});
      if (!live()) return;
      if (source.status === "cancelled") { setRowStatus(row, "Movie selection cancelled."); row.cancel.hidden = true; return; }
      if (source.manualRequired) {
        row.exactStatus = source.status;
        row.manualButton.hidden = typeof chooseManual !== "function";
        row.cancel.hidden = true;
        setRowStatus(row, typeof chooseManual === "function" ?
          "Exact identity was not verified. Choose a local file manually to preview it." :
          "Exact identity was not verified. Use Open in viewer for a manual choice.");
        return;
      }
      const file = typeof source.entry?.slice === "function" ? source.entry : await getFile(source.entry);
      if (!live()) return;
      if (!file) throw new Error("The local movie is unavailable. Reconnect the game folder or choose it manually.");
      setRowStatus(row, "Generating muted local frames.");
      const sampled = await sampleLocalMovie(file, {documentRef, URLRef, frameCount, signal:token.controller.signal});
      if (!live()) { sampled.release(); return; }
      current = sampled; currentEntry = row.entry; row.sheet.src = sampled.url; row.sheet.hidden = false;
      setRowStatus(row, "Local preview ready · " + sampled.frameTimes.length + " frames · audio not played.");
      row.cancel.hidden = true; row.expansion.hidden = false;
    } catch (error) {
      if (live()) {
        setRowStatus(row, error.name === "AbortError" ? "Preview cancelled." : (error.message || "Could not preview this local movie."));
        row.cancel.hidden = true;
      }
    } finally { finishOperation(token); }
  }
  more.addEventListener("click", renderPage);
  root.replaceChildren(list, more, compatStatus);
  renderPage();
  return {
    cancel() { generation++; clearActive("Preview cancelled."); },
    destroy() { generation++; abort?.abort(); abort=null; current?.release(); current = null; if(activeButton)activeButton.disabled=false;activeButton=null;activeRow=null;root.replaceChildren(); },
    state() { return {total: rows.length, shown, selected: currentEntry, hasSheet: !!current}; }
  };
}
