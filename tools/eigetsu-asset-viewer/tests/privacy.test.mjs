// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";

test("browser sources have no upload or remote request APIs",async()=>{
  const dir=new URL("../src/",import.meta.url);
  for(const name of await readdir(dir)){
    if(!name.endsWith(".js"))continue;
    const source=await readFile(new URL(name,dir),"utf8");
    assert.doesNotMatch(source,/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource)\s*\(/,name);
  }
  const html=await readFile(new URL("index.html",dir),"utf8");
  assert.match(html,/connect-src 'none'/);
  // Canonical and Open Graph metadata use the production URL; no asset does.
  assert.doesNotMatch(html,/\bsrc=["']https?:\/\//i);
  assert.doesNotMatch(html,/<link\b(?![^>]*rel="canonical")[^>]*href=["']https?:\/\//i);
  assert.match(html,/<link rel="canonical" href="https:\/\/benthic-systems\.github\.io\/EIGETSU\/viewer\/">/);
  assert.match(html,/<input\s+id="folder-input"\s+type="file"\s+webkitdirectory\s+multiple\s+hidden>/i);
  assert.doesNotMatch(html,/<form\b[^>]*enctype=["']multipart\/form-data/i);
  const accept=html.match(/<input id="file-input"[^>]*accept="([^"]+)"/)?.[1].split(",");
  assert.deepEqual(accept,[".g1m",".g1t",".g1s",".g1e",".efpl",".g1mx",".g1p",".g1cox",".grp",".133d2c3b",".swg",".g1em",".rigbin",".kidsrender",".kidstask",".5b2970fc",".ktid",".kidsobjdb",".oid",".texinfo",".mtl",".g1co",".kts",".ktsr",".srsa",".sgcbin",".file",".kscl",".2a7f3f74",".g1n",".1a6300fd",".sclshape",".6dbd6ea6"]);
});
