// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {isPreviewableExtension, PREVIEWABLE_EXTENSIONS, KTSR_EXTENSIONS} from "../src/file-types.js";

const pickerAccept = readFileSync(new URL("../src/index.html", import.meta.url), "utf8")
  .match(/id="file-input"[^>]*accept="([^"]+)"/)[1]
  .split(",")
  .map((value) => value.trim().replace(/^\./, "").toLowerCase());

test("catalog previewability includes extensions accepted by the local file picker", () => {
  const missing = ["ktsr", "srsa", "sgcbin", "file"];
  for (const ext of missing) {
    assert.equal(isPreviewableExtension(ext), true, ext);
  }
  for (const ext of PREVIEWABLE_EXTENSIONS) {
    assert.equal(isPreviewableExtension(ext), true, ext);
  }
  assert.deepEqual([...PREVIEWABLE_EXTENSIONS], [...new Set(PREVIEWABLE_EXTENSIONS)]);
});

test("file picker and previewable extension registry stay aligned", () => {
  assert.deepEqual([...pickerAccept].sort(), [...PREVIEWABLE_EXTENSIONS].sort());
});

test("synthetic catalog assets for sound-bank extensions show open actions, not metadata-only", () => {
  // Fake catalog metadata only; no bytes or audio data.
  const assets = [
    {fileId: "00001001", typeId: "00000000", ext: "ktsr", size: 128, sha256: "11".repeat(32), archive: "test/0x00000001.fdata", offset: 0},
    {fileId: "00001002", typeId: "00000000", ext: "srsa", size: 128, sha256: "22".repeat(32), archive: "test/0x00000001.fdata", offset: 16},
    {fileId: "00001003", typeId: "00000000", ext: "sgcbin", size: 128, sha256: "33".repeat(32), archive: "test/0x00000001.fdata", offset: 32},
    {fileId: "00001004", typeId: "00000000", ext: "file", size: 128, sha256: "44".repeat(32), archive: "test/0x00000001.fdata", offset: 48},
  ];

  for (const asset of assets) {
    const previewable = isPreviewableExtension(asset.ext);
    assert.equal(previewable, true, asset.ext);
    // Mirrors renderAsset(): previewable assets show Open/Find and no metadata-only note.
    const openHidden = !previewable;
    const folderHidden = !previewable;
    const previewNoteHidden = previewable;
    const previewNote = previewable ? "" : "Metadata only - ." + asset.ext + " cannot be previewed";
    assert.equal(openHidden, false, asset.ext);
    assert.equal(folderHidden, false, asset.ext);
    assert.equal(previewNoteHidden, true, asset.ext);
    assert.equal(previewNote, "");
  }

  assert.deepEqual([...KTSR_EXTENSIONS], ["ktsr", "srsa", "sgcbin", "file"]);
});
