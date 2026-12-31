// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFavorite, readRecent, addFavorite, removeFavorite, isFavorite,
  recordRecent, validateFolderIdentity, createFavoritesRecentStore, createLatestReadGuard, createFavoriteIdentityReader, MAX_RECENT_ENTRIES} from "../src/favorites-recent.js";

const base = {identity:"folder:Game|a", kind:"folder", name:"a.g1m", folderName:"Game", path:"Game/a.g1m", ext:"g1m", size:10, lastModified:5};

test("favorite validation rejects malformed and binary payloads", () => {
  assert.ok(readFavorite(base));
  assert.equal(readFavorite({...base, identity:""}), null);
  assert.equal(readFavorite({...base, kind:"nope"}), null);
  assert.equal(readFavorite({...base, folderName:null}), null);
  assert.equal(readFavorite({...base, kind:"catalog", folderName:"Game"}), null);
  assert.equal(readFavorite({...base, ext:"exe"}), null);
  assert.equal(readFavorite({...base, fileId:"zz"}), null);
  const binary = {...base, payload:new Uint8Array([1])};
  assert.equal(readFavorite(binary), null);
});

test("favorite/unfavorite is idempotent and dedups by identity", () => {
  let list = [];
  list = addFavorite(list, base);
  assert.equal(list.length, 1);
  list = addFavorite(list, {...base, name:"renamed"});
  assert.equal(list.length, 1, "duplicate identity not added twice");
  assert.equal(list[0].name, "a.g1m", "first record retained");
  list = removeFavorite(list, base.identity);
  assert.equal(list.length, 0);
  list = removeFavorite(list, base.identity);
  assert.equal(list.length, 0, "unfavorite idempotent");
  assert.equal(isFavorite(list, base.identity), false);
  list = addFavorite(list, base);
  assert.equal(isFavorite(list, base.identity), true);
});

test("recent ordering, reopen-to-top and 20-entry cap", () => {
  let list = [];
  for (let i = 0; i < 25; i++) {
    list = recordRecent(list, {...base, identity:"id-"+i, name:"f"+i+".g1m"});
  }
  assert.equal(list.length, MAX_RECENT_ENTRIES);
  assert.equal(list[0].identity, "id-24");
  // reopen moves to top
  list = recordRecent(list, {...base, identity:"id-5", name:"f5.g1m"});
  assert.equal(list[0].identity, "id-5");
  // dedup: id-5 no longer in old position
  assert.equal(list.filter(x => x.identity === "id-5").length, 1);
});

test("validateFolderIdentity handles unavailable/removed assets", () => {
  const entries = [{path:base.path, name:base.name, size:base.size, lastModified:base.lastModified}];
  assert.equal(validateFolderIdentity(base, "Game", entries), true);
  assert.equal(validateFolderIdentity({...base,name:"Personal label"}, "Game", entries), true);
  assert.equal(validateFolderIdentity({...base,name:"Personal label",size:11}, "Game", entries), false);
  assert.equal(validateFolderIdentity(base, "Other", entries), false);
  assert.equal(validateFolderIdentity(base, "Game", []), false);
  const missing = validateFolderIdentity(base, "Game", [{path:"x", name:"y"}]);
  assert.equal(missing, false);
  // catalog/demo considered available by kind
  assert.equal(validateFolderIdentity({kind:"catalog", identity:"c", name:"c"}, null, null), true);
});

test("storage unavailable fails cleanly", async () => {
  const store = createFavoritesRecentStore(null);
  await assert.rejects(store.loadFavorites(), /unavailable/);
  await assert.rejects(store.saveFavorite(base), /unavailable/);
});

test("a late Favorites or Recent read cannot replace a newer read", async () => {
  const guard = createLatestReadGuard();
  let resolveOlder, resolveNewer;
  const older = new Promise(resolve => { resolveOlder = resolve; });
  const newer = new Promise(resolve => { resolveNewer = resolve; });
  const olderRequest = guard.begin();
  const newerRequest = guard.begin();
  let visible = [];
  const applyWhenCurrent = (request, result) => result.then(records => {
    if (guard.isCurrent(request)) visible = records;
  });
  const olderRender = applyWhenCurrent(olderRequest, older);
  const newerRender = applyWhenCurrent(newerRequest, newer);

  resolveNewer(["new result"]);
  await newerRender;
  assert.deepEqual(visible, ["new result"]);
  resolveOlder(["old result"]);
  await olderRender;
  assert.deepEqual(visible, ["new result"]);
});

test("an older favorite identity refresh cannot overwrite a newer refresh", async () => {
  const guard = createLatestReadGuard();
  const identities = new Set();
  let resolveOlder, resolveNewer;
  const older = new Promise(resolve => { resolveOlder = resolve; });
  const newer = new Promise(resolve => { resolveNewer = resolve; });
  const applyWhenCurrent = (request, result) => result.then(rows => guard.commit(request, () => {
    identities.clear();
    for (const row of rows) identities.add(row.identity);
  }));

  const olderRequest = guard.begin();
  const olderRefresh = applyWhenCurrent(olderRequest, older);
  const newerRequest = guard.begin();
  const newerRefresh = applyWhenCurrent(newerRequest, newer);

  resolveNewer([{identity:"new favorite"}]);
  await newerRefresh;
  resolveOlder([{identity:"old favorite"}]);
  await olderRefresh;
  assert.deepEqual([...identities], ["new favorite"]);
});

test("list and refresh share identity ordering in either start and completion order", async () => {
  for(const first of ["list","refresh"])for(const newestFirst of [true,false]){
    const pending=[], identities=new Set(["initial"]);
    const reader=createFavoriteIdentityReader({
      loadFavorites(){return new Promise((resolve,reject)=>pending.push({resolve,reject}));}
    },identities);
    const paths=[first,first==="list"?"refresh":"list"];
    const reads=paths.map(()=>reader.loadFavorites());
    const finish=async index=>{
      pending[index].resolve([{identity:paths[index]}]);
      await reads[index];
    };
    if(newestFirst){await finish(1);await finish(0);}
    else {await finish(0);assert.deepEqual([...identities],["initial"]);await finish(1);}
    assert.deepEqual([...identities],[paths[1]],first+" first, newestFirst="+newestFirst);
  }
});
