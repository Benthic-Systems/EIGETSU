import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createDemo } from "../demo.mjs";
import { readChapterCSV, writeChapterCSV, rowKey, groupChapters, countStatuses, filterRows,
  editTarget, transition, advisories, validateCapability, makeHandoff, restoreHandoff, singleEdit, createImportedProject } from "../core.mjs";

test("chapter grouping preserves order and distinguishes repeated IDs across chapters", () => {
  const { rows } = createDemo();
  const groups = groupChapters(rows);
  assert.deepEqual(groups.map(g => g.total), [5, 3, 2]);
  assert.equal(groups[0].approved, 1);
  assert.notEqual(rowKey(rows[0]), rowKey(rows[5]));
  assert.equal(countStatuses(rows).approved, 2);
  assert.equal(filterRows(rows, { chapter: groups[0].name, status: "draft" }).length, 1);
  assert.equal(filterRows(rows, { query: "obs-03" })[0].id, "003");
});
test("CSV round trip preserves exact IDs, Unicode, whitespace and quoted newlines", () => {
  const csv = 'id,dialogue_id,ja,en,es\r\n"0007","d-01","星🌙","A, ""quote""\r\nnext","¿Sí? é ñ —  "\r\n';
  const rows = readChapterCSV("\uFEFF" + csv, "Chapter A");
  const again = readChapterCSV(writeChapterCSV(rows), "Chapter A");
  assert.deepEqual(again, rows);
  assert.equal(rows[0].id, "0007");
  assert.equal(rows[0].es, "¿Sí? é ñ —  ");
  assert.throws(() => readChapterCSV("id,dialogue_id,ja,en,es\n1,a,b,c,d\n1,e,f,g,h", "A"), /Duplicate/);
  assert.throws(() => readChapterCSV("id,dialogue_id,ja,en,es\n1,a,b,c,\"x", "A"), /Unclosed/);
  assert.throws(() => readChapterCSV("id,ja,en,es\n", "A"), /exactly/);
});
test("review requires text and notes, and edits invalidate approval", () => {
  const row = createDemo().rows[3];
  assert.throws(() => transition(row, "submit"));
  editTarget(row, "Una línea.");
  transition(row, "submit");
  assert.throws(() => transition(row, "return"));
  transition(row, "return", "Check tone");
  assert.equal(row.status, "changes-requested");
  transition(row, "submit"); transition(row, "approve");
  assert.equal(row.status, "approved");
  assert.deepEqual(singleEdit(row, 12, 3), { entryIndex: 12, row: 3, value: "Una línea." });
  editTarget(row, "Otra línea.");
  assert.equal(row.status, "draft");
  assert.throws(() => singleEdit(row, 12, 3));
  assert.throws(() => transition(row, "approve"));
  editTarget(row, "");
  assert.equal(row.status, "unstarted");
});
test("advisories compare tokens and consume only a scoped capability manifest", () => {
  const row = { en: "{name}, ready?", ja: "", es: "¿Listo?" };
  assert.match(advisories(row)[0], /Formatting/);
  const cap = validateCapability({ schemaVersion: 1, language: "es", scope: "Synthetic test font",
    verifiedAt: "2026-12-26", codepoints: [65, 66] }, "es");
  assert.ok(advisories({ en: "A", es: "A" }, cap).length === 0);
  assert.match(advisories({ en: "ñ", es: "ñ" }, cap)[0], /Outside/);
  assert.throws(() => validateCapability({ ...cap, language: "tr" }, "es"));
  assert.match(advisories({ en: "x", es: "\uFFFD" })[0], /Control/);
});
test("versioned handoff restores review, notes, glossary and all exact fields", () => {
  const project = createDemo(), handoff = makeHandoff(project);
  const restored = restoreHandoff(JSON.parse(JSON.stringify(handoff)));
  assert.deepEqual(restored.rows, project.rows);
  assert.deepEqual(restored.glossary, project.glossary);
  handoff.chapters[0].review[0].dialogue_id = "wrong";
  assert.throws(() => restoreHandoff(handoff), /match/);
});

test("import validates the whole candidate before replacing an active project", () => {
  let active = createDemo();
  const original = writeChapterCSV(active.rows);
  const chapters = [{ name: "Sample", rows: readChapterCSV("id,dialogue_id,ja,en,es\n1,d,架空,Example,Ejemplo", "Sample") }];
  assert.throws(() => { active = createImportedProject("   ", chapters); }, /project name/);
  assert.equal(writeChapterCSV(active.rows), original);
  assert.throws(() => { active = createImportedProject("New", [...chapters, chapters[0]]); }, /duplicate/);
  assert.equal(writeChapterCSV(active.rows), original);
  const candidate = createImportedProject("  New  ", chapters);
  assert.equal(candidate.name, "New");
  assert.notEqual(candidate.rows[0], chapters[0].rows[0]);
});
test("tracker manifest keeps external claims attributed and has no direct downloads", async () => {
  const manifest = JSON.parse(await readFile(new URL("../projects.json", import.meta.url)));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.projects.filter(p => p.kind === "eigetsu").length, 1);
  for (const p of manifest.projects) {
    assert.ok(p.author && p.checked && p.basis);
    if (p.source) assert.match(p.source, /^https:\/\//);
    if (p.progress) assert.ok(p.progress.basis && p.progress.translation >= 0 && p.progress.translation <= 100);
  }
});
test("a synthetic 5,576-row project groups and exports without changing IDs", () => {
  const rows = Array.from({ length: 5576 }, (_, i) => ({
    chapter: "Chapter " + Math.floor(i / 100), id: String(i).padStart(6, "0"),
    dialogue_id: "demo-" + i, ja: "架空の文", en: "Fictional line", es: "",
    status: "unstarted", note: "", reviewNote: ""
  }));
  const groups = groupChapters(rows);
  assert.equal(groups.length, 56);
  const first = groups[0];
  const restored = readChapterCSV(writeChapterCSV(first.rows), first.name);
  assert.equal(restored.length, 100);
  assert.equal(restored[0].id, "000000");
  assert.equal(countStatuses(rows).approved, 0);
});
