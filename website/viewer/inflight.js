// SPDX-License-Identifier: GPL-3.0-only
// One shared read per source key. Every consumer of the same file ID awaits
// the same in-flight promise instead of reading the bytes again. The owner
// clears the entries when the data they serve is no longer retained (a new
// linking run, a folder change), so nothing outlives its consumers. A failed
// read is dropped immediately and retried by the next consumer.
export class InFlight {
  constructor() { this.tasks = new Map(); }
  run(key, read) {
    const existing = this.tasks.get(key);
    if (existing) return existing;
    let task;
    try { task = Promise.resolve(read()); }
    catch (error) { task = Promise.reject(error); }
    this.tasks.set(key, task);
    task.catch(() => { if (this.tasks.get(key) === task) this.tasks.delete(key); });
    return task;
  }
  clear() { this.tasks.clear(); }
  get size() { return this.tasks.size; }
}