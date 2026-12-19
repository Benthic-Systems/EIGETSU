// SPDX-License-Identifier: GPL-3.0-only
import {indexFData} from "./fdata.js";

// Bound the amount of metadata kept by both the worker and the page.
export const MAX_ARCHIVES = 30000;
export const MAX_CANDIDATES = 100000;
const BATCH_SIZE = 500;
const MAX_FAILURE_DETAILS = 25;

function messageOf(error) {
  return String(error?.message || error || "Unknown archive error").slice(0, 240);
}

// The file index always refers to the original array sent by the page. A failed
// archive contributes no entries. `done` counts attempted archives, including
// failures, and `truncated` makes partial results explicit.
export async function indexFiles(files, emit, indexArchive = indexFData) {
  if (!Array.isArray(files) || files.length > MAX_ARCHIVES) {
    throw new Error(`Select at most ${MAX_ARCHIVES} FData archives.`);
  }
  let done = 0, errors = 0, count = 0, truncated = false;
  const failures = [];
  for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
    if (count >= MAX_CANDIDATES) { truncated = true; break; }
    const file = files[fileIndex];
    try {
      if (!file || typeof file.name !== "string" || !/\.fdata$/i.test(file.name) ||
          !Number.isSafeInteger(file.size) || file.size < 0 || typeof file.slice !== "function") {
        throw new Error("Expected a local .fdata file.");
      }
      const entries = await indexArchive(file);
      if (!Array.isArray(entries)) throw new Error("Invalid archive index.");
      const allowed = Math.min(entries.length, MAX_CANDIDATES - count);
      for (let start = 0; start < allowed; start += BATCH_SIZE) {
        emit({type: "batch", fileIndex, entries: entries.slice(start, Math.min(start + BATCH_SIZE, allowed))});
      }
      count += allowed;
      if (allowed < entries.length) truncated = true;
    } catch (error) {
      errors++;
      if (failures.length < MAX_FAILURE_DETAILS) failures.push({fileIndex, message: messageOf(error)});
    }
    done++;
    emit({type: "progress", done, total: files.length, errors, failures: [...failures]});
    if (truncated) break;
  }
  const result = {type: "done", done, total: files.length, count, errors, failures, truncated};
  emit(result);
  return result;
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  let busy = false;
  self.onmessage = async event => {
    if (event.data?.type !== "index" || busy) {
      self.postMessage({type: "error", message: busy ? "Indexing is already running." : "Unknown worker request."});
      return;
    }
    busy = true;
    try {
      await indexFiles(event.data.files, message => self.postMessage(message));
    } catch (error) {
      self.postMessage({type: "error", message: messageOf(error)});
    } finally {
      busy = false;
    }
  };
}
