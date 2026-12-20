import test from "node:test";
import assert from "node:assert/strict";
import {modelLabelRows, curatedLabels} from "../src/model-labels.js";
import {searchCatalog} from "../src/catalog.js";

test("every curated model label is a valid personal label", () => {
  assert.equal(curatedLabels.length, modelLabelRows.length);
  for (const label of curatedLabels) {
    assert.match(label.sha256, /^[0-9a-f]{64}$/);
    assert.ok(label.name.length > 0);
    assert.equal(label.status, "personal");
    assert.equal(label.builtin, true);
    assert.equal(label.id, "personal-" + label.sha256);
  }
});

test("model label rows are unique by SHA-256 and keep their aliases", () => {
  assert.equal(new Set(modelLabelRows.map(row => row.sha256)).size, modelLabelRows.length);
  const saber = modelLabelRows.find(row => row.name === "Saber");
  assert.deepEqual(saber.aliases, ["Yamato Takeru"]);
});

test("curated labels are searchable by name and alias", () => {
  assert.equal(searchCatalog(curatedLabels, "Yamato Takeru").length, 2);
  assert.ok(searchCatalog(curatedLabels, "Saber").length >= 1);
  assert.equal(searchCatalog(curatedLabels, "no such character").length, 0);
});
