import test from "node:test";
import assert from "node:assert/strict";
import {modelLabelRows, curatedLabels, mergePersonalLabels} from "../src/model-labels.js";
import {searchCatalog, makePersonalLabel, buildCatalogModel, searchAssets} from "../src/catalog.js";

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

test("local labels override built-in labels by hash and removal restores them", () => {
  const builtin=curatedLabels[0], local=makePersonalLabel({
    name:"Local name",aliases:"Local alias",evidence:"Local note",sha256:builtin.sha256
  });
  const merged=mergePersonalLabels([local]);
  assert.equal(merged.length,curatedLabels.length);
  assert.equal(merged.find(x=>x.sha256===builtin.sha256),local);
  assert.equal(merged.find(x=>x.sha256===builtin.sha256).builtin,undefined);
  assert.equal(mergePersonalLabels([]).find(x=>x.sha256===builtin.sha256),builtin);
  const asset={fileId:"12345678",typeId:"12345678",ext:"g1m",archive:"test",size:1,sha256:builtin.sha256};
  const model=buildCatalogModel({entries:[asset],personal:merged});
  assert.equal(model.identityFor(asset).entry.name,"Local name");
  assert.equal(searchAssets(model.entries,"Local alias",model.identityFor,model.namesFor).length,1);
});

test("inventory searches aliases of secondary matching identities", () => {
  const builtin=curatedLabels[0];
  const asset={fileId:"12345678",typeId:"12345678",ext:"g1m",archive:"test",size:1,sha256:builtin.sha256};
  const verified={status:"verified",name:"Primary",sha256:builtin.sha256};
  const model=buildCatalogModel({entries:[asset],personal:[builtin],identities:[verified]});
  assert.equal(model.identityFor(asset).kind,"verified");
  assert.deepEqual(searchAssets(model.entries,builtin.aliases[0],model.identityFor,model.namesFor),[asset]);
});

test("curated file IDs survive label construction and catalog resolution", () => {
  const ids = modelLabelRows.map(row => row.fileId);
  assert.ok(ids.length > 0);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}$/);
  assert.equal(new Set(ids).size, ids.length);
  for (const row of modelLabelRows) {
    const label = curatedLabels.find(entry => entry.sha256 === row.sha256);
    assert.equal(label?.fileId, row.fileId);
    const asset = {fileId: row.fileId, sha256: row.sha256, ext: "g1m", archive: "synthetic", size: 1};
    const model = buildCatalogModel({entries: [asset], personal: [label]});
    assert.equal(model.identityFor(asset).entry?.fileId, row.fileId);
  }
});
