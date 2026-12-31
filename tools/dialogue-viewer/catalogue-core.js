/* Evidence-aware catalogue primitives shared by future Reader, Story and
   Research adapters. This module contains no game data and infers no order. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueCatalogue = api;
})(globalThis, function () {
  "use strict";

  const SCHEMA_VERSION = 1;
  const MAX_RECORDS = 1000000;
  const MAX_ORDER_EDGES = 1000000;
  const GRADES = new Set(["unknown", "conflicting", "strongly-supported", "verified"]);
  const hasText = value => typeof value === "string" && value.trim().length > 0;
  const isIndex = value => Number.isSafeInteger(value) && value >= 0;
  const fail = message => { throw new Error(message); };

  function stableId(identity) {
    if (!identity || typeof identity !== "object") fail("Identity must be an object.");
    const { profile, resource, row, variant, occurrence } = identity;
    if (!hasText(profile) || !hasText(resource)) fail("Identity needs profile and physical resource.");
    if (!isIndex(row) || !isIndex(variant) || !isIndex(occurrence)) {
      fail("Identity row, variant and occurrence must be non-negative safe integers.");
    }
    // JSON tuple encoding avoids delimiter collisions and is deterministic.
    return "cat:v" + SCHEMA_VERSION + ":" + JSON.stringify([profile, resource, row, variant, occurrence]);
  }

  function validateEvidence(evidence, where) {
    if (!evidence || typeof evidence !== "object" || !GRADES.has(evidence.grade)) {
      fail(where + " needs an explicit evidence grade.");
    }
    if (evidence.locators !== undefined && (!Array.isArray(evidence.locators) || evidence.locators.some(x => !hasText(x)))) {
      fail(where + " evidence locators must be non-empty strings.");
    }
    return evidence;
  }

  function normalizeEntry(input, index) {
    if (!input || typeof input !== "object") fail("Entry " + index + " must be an object.");
    const identity = input.identity;
    const id = stableId(identity);
    if (input.id !== undefined && input.id !== id) fail("Entry " + index + " ID does not match its stable identity.");
    if (input.nativeGroup !== undefined && !isIndex(input.nativeGroup)) fail("Entry " + index + " has an invalid nativeGroup.");
    if (input.titleSourceGroup !== undefined && !isIndex(input.titleSourceGroup)) fail("Entry " + index + " has an invalid titleSourceGroup.");
    if (input.titleRow !== undefined && !isIndex(input.titleRow)) fail("Entry " + index + " has an invalid titleRow.");
    validateEvidence(input.evidence, "Entry " + index);
    return { ...input, id, identity: { ...identity }, evidence: { ...input.evidence,
      locators: input.evidence.locators ? input.evidence.locators.slice() : [] } };
  }

  function buildCatalogue(input) {
    if (!input || input.schemaVersion !== SCHEMA_VERSION) fail("Unsupported catalogue schema version.");
    if (!Array.isArray(input.entries) || !Array.isArray(input.runs || [])) fail("Catalogue entries and runs must be arrays.");
    if (input.entries.length > MAX_RECORDS || (input.runs || []).length > MAX_RECORDS || (input.links || []).length > MAX_RECORDS) {
      fail("Catalogue count exceeds the supported bound.");
    }
    if ((input.entryCount !== undefined && input.entryCount !== input.entries.length) ||
        (input.runCount !== undefined && input.runCount !== (input.runs || []).length)) fail("Declared catalogue count does not match its records.");
    const entries = input.entries.map(normalizeEntry);
    const byId = new Map();
    for (const entry of entries) {
      if (byId.has(entry.id)) fail("Duplicate stable identity: " + entry.id);
      byId.set(entry.id, entry);
    }

    let orderEdgeCount = 0;
    const runs = (input.runs || []).map((run, index) => {
      if (!run || !hasText(run.id) || !hasText(run.observedGroup) || !isIndex(run.sourceGroup)) fail("Run " + index + " has invalid scope.");
      if (!Array.isArray(run.entryIds) || run.entryIds.length < 2) fail("Run " + index + " needs at least two explicit entries.");
      orderEdgeCount += run.entryIds.length - 1;
      if (orderEdgeCount > MAX_ORDER_EDGES) fail("Catalogue order-edge count exceeds the supported bound.");
      validateEvidence(run.evidence, "Run " + index);
      if (run.evidence.grade !== "verified") fail("Only verified observed runs establish order edges.");
      if (new Set(run.entryIds).size !== run.entryIds.length) fail("Run " + index + " repeats an identity; use distinct occurrence identities.");
      for (const id of run.entryIds) if (!byId.has(id)) fail("Run " + index + " references a missing entry.");
      return { ...run, entryIds: run.entryIds.slice(), evidence: { ...run.evidence,
        locators: run.evidence.locators ? run.evidence.locators.slice() : [] } };
    });
    const runScopes = new Map();
    for (const run of runs) {
      const old = runScopes.get(run.observedGroup);
      if (old !== undefined && old !== run.sourceGroup) fail("Observed group mixes source groups.");
      runScopes.set(run.observedGroup, run.sourceGroup);
    }

    const edgeEvidence = new Map();
    for (const run of runs) for (let i = 1; i < run.entryIds.length; i++) {
      const before = run.entryIds[i - 1], after = run.entryIds[i];
      const key = before + "\u0000" + after;
      const reverse = after + "\u0000" + before;
      if (edgeEvidence.has(reverse)) fail("Contradictory verified order edges.");
      if (!edgeEvidence.has(key)) edgeEvidence.set(key, []);
      edgeEvidence.get(key).push(run.id);
    }
    const successors = new Map();
    for (const key of edgeEvidence.keys()) {
      const split = key.indexOf("\u0000");
      const before = key.slice(0, split), after = key.slice(split + 1);
      if (!successors.has(before)) successors.set(before, []);
      successors.get(before).push(after);
    }
    // Kahn's algorithm checks cycles iteratively, so a valid long linear run
    // cannot exhaust the JavaScript call stack. Every vertex and edge is
    // visited at most once; no implicit cross-run edge is added here.
    const indegree = new Map();
    for (const id of byId.keys()) indegree.set(id, 0);
    for (const nextIds of successors.values()) {
      for (const next of nextIds) indegree.set(next, indegree.get(next) + 1);
    }
    const ready = [];
    for (const [id, count] of indegree) if (count === 0) ready.push(id);
    let visitedCount = 0;
    for (let cursor = 0; cursor < ready.length; cursor++) {
      const id = ready[cursor];
      visitedCount++;
      for (const next of successors.get(id) || []) {
        const remaining = indegree.get(next) - 1;
        indegree.set(next, remaining);
        if (remaining === 0) ready.push(next);
      }
    }
    if (visitedCount !== byId.size) fail("Contradictory verified order cycle.");

    const links = (input.links || []).map((link, index) => {
      if (!link || !hasText(link.anchorId) || !hasText(link.entryId)) fail("Link " + index + " needs anchorId and entryId.");
      if (!byId.has(link.entryId)) fail("Link " + index + " references a missing entry.");
      validateEvidence(link.evidence, "Link " + index);
      if (link.scope !== "anchor" && link.scope !== "exact-occurrence") fail("Link " + index + " has an invalid scope.");
      if (link.scope === "exact-occurrence" && link.evidence.grade !== "verified") fail("Exact occurrence scope requires verified evidence.");
      return { ...link, evidence: { ...link.evidence, locators: link.evidence.locators ? link.evidence.locators.slice() : [] } };
    });
    return { schemaVersion: SCHEMA_VERSION, entries, runs, links, byId, edges: edgeEvidence };
  }

  function projectResearch(catalogue, view) {
    if (view !== "raw" && view !== "catalogue") fail("Research view must be raw or catalogue.");
    // Catalogue view adds explicit title-source coordinates but never sorts or
    // collapses records by title, group, row, or resource number.
    return catalogue.entries.map(entry => ({ ...entry, researchView: view,
      titleSource: entry.titleSourceGroup === undefined || entry.titleRow === undefined
        ? null : { group: entry.titleSourceGroup, row: entry.titleRow } }));
  }

  function projectReader(catalogue, anchorId) {
    const linked = catalogue.links.filter(link => link.anchorId === anchorId && link.scope === "exact-occurrence" && link.evidence.grade === "verified");
    if (linked.length) return { state: "verified-lines", entries: linked.map(link => catalogue.byId.get(link.entryId)), links: linked };
    const anchors = catalogue.entries.filter(entry => entry.id === anchorId);
    return { state: "unresolved", entries: anchors, links: [], reason: "No verified exact-occurrence line scope is available." };
  }

  function projectStory(catalogue, entryIds) {
    if (!Array.isArray(entryIds)) fail("Story entryIds must be an array.");
    const entries = entryIds.map(id => catalogue.byId.get(id)).filter(Boolean);
    const selected = new Set(entries.map(entry => entry.id));
    const runs = catalogue.runs.filter(run => run.entryIds.every(id => selected.has(id)));
    return { entries, runs, media: null };
  }

  return { SCHEMA_VERSION, stableId, buildCatalogue, projectResearch, projectReader, projectStory };
});
