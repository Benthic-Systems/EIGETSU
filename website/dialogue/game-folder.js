/* Game folder loading and persistence for the EIGETSU Dialogue Viewer.
   The folder lifecycle follows the approach used by the EIGETSU Asset Viewer:
   a directory handle is stored in IndexedDB next to a revisioned index record,
   startup only queries the handle's permission and a request happens from a
   user gesture. This module is an independent implementation for the dialogue
   viewer. It stores file identities only - never dialogue text. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueGameFolder = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const DATABASE = "eigetsu-dialogue-folder";
  const DATABASE_VERSION = 1;
  const TABLE = "folder";
  const ARCH_HEAD = 0x20;
  const TABLE_HEAD = 16;
  const MAX_SAMPLES = 800;
  const MAX_HITS = 12;
  const MAX_PROFILE_CANDIDATES = 8;

  const pathLike = value => typeof value === "string" && value.length > 0 && value.length <= 4096;
  const countLike = value => Number.isSafeInteger(value) && value >= 0;
  const timeLike = value => typeof value === "number" && Number.isFinite(value) && value >= 0;

  // ---- Saved index (metadata only) ---------------------------------------
  // A saved index names the folder, the container inside it and the file
  // identity used to notice a moved or updated file. Nothing else is kept.
  function readIndex(value) {
    const shaped = value && typeof value === "object" && !Array.isArray(value);
    if (!shaped || value.version !== 1) return null;
    if (!pathLike(value.folderName) || value.folderName.length > 256 || !pathLike(value.containerPath)) return null;
    if (!countLike(value.size) || !timeLike(value.lastModified)) return null;
    return {
      version: 1, folderName: value.folderName, containerPath: value.containerPath,
      size: value.size, lastModified: value.lastModified
    };
  }

  // ---- Permission --------------------------------------------------------
  // Startup reads the current answer; only a click may ask the browser to
  // show a permission prompt.
  async function accessState(handle, ask = false) {
    if (!handle) return "unavailable";
    const method = ask ? "requestPermission" : "queryPermission";
    if (typeof handle[method] !== "function") return "unavailable";
    let answer;
    try { answer = await handle[method]({ mode: "read" }); }
    catch { return "unavailable"; }
    if (answer === "granted" || answer === "prompt" || answer === "denied") return answer;
    return "unavailable";
  }

  // ---- Folder walking ----------------------------------------------------
  // A directory is anything with entries() yielding [name, child] pairs; a
  // child has kind "file" or "directory", getFile() and, for directories,
  // entries(). Native FileSystemDirectoryHandle matches already, and dropped
  // legacy entries are adapted to the same shape.
  function legacyHandle(entry) {
    const adapted = {
      kind: entry.isDirectory ? "directory" : "file",
      name: entry.name,
      getFile: () => new Promise((resolve, reject) => entry.file(resolve, reject))
    };
    if (entry.isDirectory) {
      adapted.entries = async function* () {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
          if (batch.length === 0) return;
          for (const child of batch) yield [child.name, legacyHandle(child)];
        }
      };
      // Exact-name lookup, so one known file can be opened without a walk.
      const open = (method, name) => new Promise((resolve, reject) => {
        if (typeof entry[method] !== "function") { reject(new Error("This browser cannot open files by name in a dropped folder.")); return; }
        entry[method](name, { create: false }, child => resolve(legacyHandle(child)), reject);
      });
      adapted.getDirectoryHandle = name => open("getDirectory", name);
      adapted.getFileHandle = name => open("getFile", name);
    }
    return adapted;
  }

  async function walkFiles(top, { shouldContinue = () => true, maxFiles = 200000, maxDepth = 64 } = {}) {
    if (!top || typeof top.entries !== "function") throw new Error("This browser cannot enumerate the chosen folder.");
    const listing = [];
    const queue = [[top, top.name || "folder", 0]];
    while (queue.length) {
      const [directory, prefix, depth] = queue.shift();
      if (depth > maxDepth) throw new Error("Nested folders go deeper than this viewer supports.");
      for await (const [name, child] of directory.entries()) {
        if (!shouldContinue()) throw new Error("The folder walk was stopped.");
        const childPath = prefix + "/" + name;
        if (child.kind === "directory") { queue.push([child, childPath, depth + 1]); continue; }
        if (child.kind !== "file") continue;
        if (listing.length >= maxFiles) throw new Error("The folder holds more files than this viewer supports.");
        listing.push({ path: childPath, name, file: await child.getFile() });
      }
    }
    return listing;
  }

  // ---- Container discovery -----------------------------------------------
  // A text table starts with [u32 count][u32 string bytes][u32 f8][u32 f12],
  // then count records of R bytes and count NUL-terminated strings, so its
  // header alone predicts the entry size for exactly one record size 4..24.
  function looksLikeTable(head, entrySize) {
    if (!head || head.length < TABLE_HEAD || entrySize < TABLE_HEAD) return false;
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const lines = view.getUint32(0, true);
    const textBytes = view.getUint32(4, true);
    if (lines < 1 || lines > 1000000) return false;
    for (let word = 1; word <= 6; word++) {
      if (TABLE_HEAD + lines * word * 4 + textBytes === entrySize) return true;
    }
    return false;
  }

  // Text tables cluster in the middle of an index, so entries from the middle
  // 80% are sampled: a 16-byte header check is cheap and only plausible
  // entries are parsed in full.
  async function probeContainer(file, { shouldContinue = () => true } = {}) {
    const arch = root.DialogueArch;
    if (!arch) throw new Error("The dialogue parser is missing.");
    const source = arch.openSource(file);
    const archive = await arch.openArchive(source);
    const total = archive.entries.length;
    if (!total) return { entries: 0, samples: 0, plausible: 0, confirmed: 0 };
    const step = Math.max(1, Math.floor(total / MAX_SAMPLES));
    let samples = 0, plausible = 0, confirmed = 0;
    for (let index = Math.floor(total * 0.1); index < total * 0.9 && confirmed < MAX_HITS; index += step) {
      if (!shouldContinue()) throw new Error("Folder reading was stopped.");
      const entry = archive.entries[index];
      if (!entry || entry.size < TABLE_HEAD || entry.size > 8 * 1024 * 1024) continue;
      samples++;
      const head = await source.read(entry.offset, TABLE_HEAD);
      if (!looksLikeTable(head, entry.size)) continue;
      plausible++;
      const bytes = await source.read(entry.offset, entry.size);
      if (arch.parseResource(bytes, entry)) confirmed++;
    }
    return { entries: archive.count, samples, plausible, confirmed };
  }

  // The known relative path is only a hint. Verify the immutable supported
  // ARCH index (not every payload) before choosing it over heuristic scores.
  function catalogueProfileAvailable() {
    return root.DialogueNativeCatalogueIntegration && root.DialogueArch &&
      typeof root.DialogueNativeCatalogueIntegration.isVerifiedCataloguePath === "function" &&
      typeof root.DialogueNativeCatalogue?.verifyCatalogueIndex === "function";
  }

  async function verifiedCatalogueFile(file, shouldContinue) {
    if (!shouldContinue()) throw new Error("Folder reading was stopped.");
    let verified = false;
    try {
      verified = await root.DialogueNativeCatalogue.verifyCatalogueIndex(root.DialogueArch.openSource(file));
    } catch { /* an unsupported or changed archive is not a verified match */ }
    if (!shouldContinue()) throw new Error("Folder reading was stopped.");
    return verified === true;
  }

  async function discoverFromFiles(allFiles, { shouldContinue = () => true, onProgress = () => {} } = {}) {
    const files = allFiles.filter(item => /\.bin$/i.test(item.name));
    if (catalogueProfileAvailable()) {
      const known = files.filter(item => item.file && root.DialogueNativeCatalogueIntegration.isVerifiedCataloguePath(item.path));
      // Refuse a large number of known path copies before doing bounded index
      // reads for each; do not pick one merely because it was enumerated first.
      if (known.length > MAX_PROFILE_CANDIDATES) return { container: null, scanned: 0, archCandidates: 0,
        reason: "ambiguous catalogue paths; select one explicitly" };
      let verified = null, scanned = 0;
      for (const item of known) {
        scanned++;
        if (!await verifiedCatalogueFile(item.file, shouldContinue)) continue;
        if (verified) return { container: null, scanned, archCandidates: 2,
          reason: "ambiguous verified catalogue copies; select one explicitly" };
        verified = item;
      }
      if (verified) return { container: { ...verified, verifiedProfile: true }, scanned, archCandidates: 1 };
    }
    const candidates = [];
    for (let i = 0; i < files.length; i++) {
      if (!shouldContinue()) throw new Error("Folder reading was stopped.");
      onProgress({ phase: "header", done: i, total: files.length, path: files[i].path });
      const file = files[i].file;
      if (file.size < ARCH_HEAD) continue;
      const head = new Uint8Array(await file.slice(0, ARCH_HEAD).arrayBuffer());
      if (String.fromCharCode(head[0], head[1], head[2], head[3]) !== "ARCH") continue;
      const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
      if (view.getUint32(4, true) !== 1) continue;
      candidates.push(files[i]);
    }
    if (!candidates.length) return { container: null, scanned: files.length, archCandidates: 0, reason: "no ARCH container found" };
    let best = null;
    let equallyRanked = 0;
    for (let i = 0; i < candidates.length; i++) {
      if (!shouldContinue()) throw new Error("Folder reading was stopped.");
      onProgress({ phase: "probe", done: i, total: candidates.length, path: candidates[i].path });
      let probe;
      try { probe = await probeContainer(candidates[i].file, { shouldContinue }); }
      catch (error) { probe = { error: error.message, entries: 0, samples: 0, plausible: 0, confirmed: 0 }; }
      const item = { ...candidates[i], ...probe };
      if (!best || item.confirmed > best.confirmed || (item.confirmed === best.confirmed && item.plausible > best.plausible)) {
        best = item;
        equallyRanked = 1;
      } else if (item.confirmed === best.confirmed && item.plausible === best.plausible) {
        equallyRanked++;
      }
    }
    if (best.confirmed === 0 && best.plausible === 0 && candidates.length > 1) {
      return { container: null, scanned: files.length, archCandidates: candidates.length, reason: "none of the ARCH containers looks like dialogue text" };
    }
    // Probe scores are heuristic, not identity. Never resolve a tied score by
    // directory enumeration order or assume two similarly shaped files match.
    if (equallyRanked > 1) {
      return { container: null, scanned: files.length, archCandidates: candidates.length,
        reason: "ambiguous dialogue containers; select one explicitly" };
    }
    return { container: best, scanned: files.length, archCandidates: candidates.length };
  }

  async function discoverContainer(top, options = {}) {
    const shouldContinue = options.shouldContinue || (() => true);
    // Native directory handles can open the exact relative catalogue path
    // without listing the game's other files. Missing or unsupported profiles
    // still use generic content discovery (and never guess on a score tie).
    if (catalogueProfileAvailable() && typeof top?.getDirectoryHandle === "function" && typeof top?.getFileHandle === "function") {
      const relative = root.DialogueNativeCatalogueIntegration.CATALOGUE_PATH;
      const containerPath = (top.name || "folder") + "/" + relative;
      if (!shouldContinue()) throw new Error("Folder reading was stopped.");
      let found;
      try { found = await locateInFolder(top, { containerPath, size: -1, lastModified: -1 }); }
      catch { /* unsupported direct lookup; the generic walk can still work */ }
      if (!shouldContinue()) throw new Error("Folder reading was stopped.");
      if (found?.file && await verifiedCatalogueFile(found.file, shouldContinue)) {
        return { container: { path: containerPath, name: found.file.name, file: found.file, verifiedProfile: true }, scanned: 1, archCandidates: 1 };
      }
    }
    return discoverFromFiles(await walkFiles(top, options), options);
  }

  // Reopens the remembered container inside a remembered folder handle.
  async function locateInFolder(handle, index) {
    const segments = index.containerPath.split("/").filter(Boolean);
    let directory = handle;
    try {
      for (const segment of segments.slice(1, -1)) directory = await directory.getDirectoryHandle(segment);
      const fileHandle = await directory.getFileHandle(segments[segments.length - 1]);
      const file = await fileHandle.getFile();
      if (file.size === index.size && file.lastModified === index.lastModified) return { file };
      return { changed: true, file };
    } catch (error) {
      if (error && (error.name === "NotFoundError" || error.name === "TypeMismatchError")) return { missing: index.containerPath };
      throw error;
    }
  }

  // ---- Persistence -------------------------------------------------------
  // One IndexedDB record holds the saved index and the optional directory
  // handle. Every save and Forget advances a revision and Forget leaves a
  // tombstone, so a suspended tab cannot write a forgotten folder back.
  function openFolderStore(factory) {
    if (!factory) {
      try { factory = root.indexedDB; } catch { factory = null; }
    }

    function connect() {
      if (!factory) return Promise.reject(new Error("Local storage is not available in this browser."));
      return new Promise((resolve, reject) => {
        let request;
        const upgrade = event => {
          if (!event.oldVersion) request.result.createObjectStore(TABLE);
        };
        try { request = factory.open(DATABASE, DATABASE_VERSION); }
        catch (error) { return reject(error); }
        request.onupgradeneeded = upgrade;
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("The local folder index could not be opened."));
        request.onblocked = () => reject(new Error("Local storage is busy in another tab."));
      });
    }

    function revisionOf(entry) {
      if (entry == null || entry.revision === undefined) return 0;
      if (!Number.isSafeInteger(entry.revision) || entry.revision < 0) throw new Error("The saved folder revision is invalid.");
      return entry.revision;
    }

    function keeping(entry) {
      if (typeof entry?.keep === "boolean") return entry.keep;
      return !!readIndex(entry?.index) || revisionOf(entry) === 0;
    }

    function snapshotOf(entry) {
      const revision = revisionOf(entry);
      const keep = keeping(entry);
      const index = keep ? readIndex(entry?.index) : null;
      return { revision, keep, saved: index ? { index, dir: entry.dir ?? null } : null };
    }

    async function readState() {
      const db = await connect();
      return new Promise((resolve, reject) => {
        let entry, tx;
        try { tx = db.transaction(TABLE, "readonly"); }
        catch (error) { db.close(); reject(error); return; }
        tx.onabort = () => { db.close(); reject(tx.error || new Error("The saved folder could not be read.")); };
        tx.oncomplete = () => { db.close(); try { resolve(snapshotOf(entry)); } catch (error) { reject(error); } };
        const request = tx.objectStore(TABLE).get("saved");
        request.onsuccess = () => { entry = request.result; };
      });
    }

    async function readRevision() {
      const db = await connect();
      return new Promise((resolve, reject) => {
        let tx, value, problem;
        try { tx = db.transaction(TABLE, "readonly"); }
        catch (error) { db.close(); reject(error); return; }
        tx.oncomplete = () => {
          db.close();
          if (Number.isSafeInteger(value) && value >= 0) resolve(value);
          else reject(problem || new Error("The saved folder revision is invalid."));
        };
        tx.onabort = () => { db.close(); reject(problem || tx.error || new Error("The saved folder could not be read.")); };
        const table = tx.objectStore(TABLE);
        const revisionRequest = table.get("revision");
        revisionRequest.onsuccess = () => {
          if (revisionRequest.result !== undefined) { value = revisionRequest.result; return; }
          // Older records carry the revision only beside the saved entry.
          const fallback = table.get("saved");
          fallback.onsuccess = () => {
            try { value = revisionOf(fallback.result); }
            catch (error) { problem = error; try { tx.abort(); } catch {} }
          };
        };
      });
    }

    async function mutate(operation, expected, index, dir) {
      if (operation !== "open" && (!Number.isSafeInteger(expected) || expected < 0)) throw new Error("A folder revision is required for this change.");
      const db = await connect();
      return new Promise((resolve, reject) => {
        let tx;
        try { tx = db.transaction(TABLE, "readwrite"); }
        catch (error) { db.close(); reject(error); return; }
        let outcome, problem;
        tx.oncomplete = () => { db.close(); resolve(outcome); };
        tx.onabort = () => { db.close(); reject(problem || tx.error || new Error("The saved folder could not be written.")); };
        const table = tx.objectStore(TABLE);
        const read = table.get("saved");
        read.onsuccess = () => {
          try {
            const previous = read.result;
            const current = revisionOf(previous);
            if (operation !== "open" && current !== expected) { outcome = { ok: false, revision: current }; return; }
            if (current === Number.MAX_SAFE_INTEGER) throw new Error("The folder revision limit was reached.");
            const next = current + 1;
            const keep = operation === "remember";
            let savedDir = keep ? dir : null;
            const revisionWrite = table.put(next, "revision");
            revisionWrite.onerror = () => { problem = revisionWrite.error; };
            let write;
            try {
              write = table.put({ revision: next, keep, index: keep ? index : null, dir: savedDir }, "saved");
            } catch (error) {
              // A handle the browser cannot clone is dropped; the index stays.
              if (error?.name !== "DataCloneError" || !savedDir) throw error;
              savedDir = null;
              write = table.put({ revision: next, keep, index: keep ? index : null, dir: null }, "saved");
            }
            write.onerror = () => { problem = write.error; };
            outcome = { ok: true, revision: next, keptHandle: !!savedDir };
          } catch (error) { problem = error; try { tx.abort(); } catch {} }
        };
      });
    }

    return {
      state: readState,
      revision: readRevision,
      save(index, dir, expected) {
        const clean = readIndex(index);
        if (!clean) throw new Error("The folder index is invalid.");
        return mutate("remember", expected, clean, dir ?? null);
      },
      forget(expected) { return mutate("forget", expected); }
    };
  }

  return {
    readIndex, accessState, legacyHandle, walkFiles, looksLikeTable,
    probeContainer, discoverContainer, discoverFromFiles, locateInFolder, openFolderStore
  };
});
