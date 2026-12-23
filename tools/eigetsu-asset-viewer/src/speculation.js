// SPDX-License-Identifier: GPL-3.0-only
// Cooperative speculation: bounded background reads that never outlive the
// state they were started for.
//
// A unit captures the context it was created under and re-checks it after
// every await. Foreground input bumps the foreground epoch, a folder change
// bumps the folder generation, a new object-index run bumps its token and a
// new selection scope bumps the scope token; any mismatch aborts the unit
// before it commits its result. Foreground-priority units ignore the
// foreground epoch: they are the work the user asked for.
export const SPECULATION_BYTES = 32 * 1024 * 1024; // strict sub-cap of the 128 MiB linked-texture budget
export const SPECULATION_PRIORITIES = Object.freeze(["foreground", "interactive", "idle"]);

export class SpeculationContexts {
  constructor() {
    this.foregroundEpoch = 0;
    this.folderGeneration = 0;
    this.objectIndexToken = 0;
    this.scopeToken = 0;
  }
  bumpForeground() { return ++this.foregroundEpoch; }
  bumpFolder() { this.folderGeneration++; this.scopeToken++; return this.folderGeneration; }
  bumpObjectIndex() { return ++this.objectIndexToken; }
  bumpScope() { return ++this.scopeToken; }
  capture() {
    return Object.freeze({foregroundEpoch: this.foregroundEpoch, folderGeneration: this.folderGeneration,
      objectIndexToken: this.objectIndexToken, scopeToken: this.scopeToken});
  }
  valid(context, {foreground = true} = {}) {
    if (!context) return false;
    if (foreground && context.foregroundEpoch !== this.foregroundEpoch) return false;
    return context.folderGeneration === this.folderGeneration &&
      context.objectIndexToken === this.objectIndexToken &&
      context.scopeToken === this.scopeToken;
  }
}

const rank = priority => SPECULATION_PRIORITIES.indexOf(priority) >= 0
  ? SPECULATION_PRIORITIES.length - SPECULATION_PRIORITIES.indexOf(priority) : 0;

// A small priority queue with bounded concurrency and a byte sub-cap. Bytes are
// reserved for the lifetime of a unit, so speculative reads can never exceed
// the sub-cap even when several are in flight.
export class SpeculationScheduler {
  constructor({contexts = new SpeculationContexts(), limit = 2, maxBytes = SPECULATION_BYTES} = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid speculation concurrency.");
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new Error("Invalid speculation byte cap.");
    this.contexts = contexts;
    this.limit = limit;
    this.maxBytes = maxBytes;
    this.queue = [];
    this.active = 0;
    this.bytes = 0;
    this.sequence = 0;
    this.peakActive = 0;
    this.peakBytes = 0;
    this.completed = 0;
    this.aborted = 0;
  }
  schedule(run, {priority = "idle", bytes = 0, context = this.contexts.capture()} = {}) {
    if (!SPECULATION_PRIORITIES.includes(priority)) throw new Error("Invalid speculation priority.");
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error("Invalid speculation byte reservation.");
    return new Promise((resolve, reject) => {
      this.queue.push({run, priority, bytes, context, resolve, reject, sequence: this.sequence++});
      this.pump();
    });
  }
  pump() {
    this.queue.sort((a, b) => rank(b.priority) - rank(a.priority) || a.sequence - b.sequence);
    for (let at = 0; at < this.queue.length && this.active < this.limit;) {
      const task = this.queue[at];
      // Foreground-priority units are the work the user asked for: they are
      // not aborted by foreground input, only by folder/scope changes.
      const watchForeground = task.priority !== "foreground";
      if (!this.contexts.valid(task.context, {foreground: watchForeground})) {
        this.queue.splice(at, 1);
        this.aborted++;
        task.resolve(undefined);
        continue;
      }
      if (this.bytes + task.bytes > this.maxBytes) { at++; continue; }
      this.queue.splice(at, 1);
      this.active++;
      this.bytes += task.bytes;
      this.peakActive = Math.max(this.peakActive, this.active);
      this.peakBytes = Math.max(this.peakBytes, this.bytes);
      const valid = () => this.contexts.valid(task.context, {foreground: watchForeground});
      Promise.resolve().then(() => task.run(valid)).then(value => {
        if (valid()) { this.completed++; task.resolve(value); }
        else { this.aborted++; task.resolve(undefined); }
      }, error => {
        if (valid()) task.reject(error);
        else { this.aborted++; task.resolve(undefined); }
      }).finally(() => {
        this.active--;
        this.bytes -= task.bytes;
        this.pump();
      });
    }
  }
  stats() {
    return {active: this.active, queued: this.queue.length, bytes: this.bytes, maxBytes: this.maxBytes,
      limit: this.limit, peakActive: this.peakActive, peakBytes: this.peakBytes,
      completed: this.completed, aborted: this.aborted};
  }
}