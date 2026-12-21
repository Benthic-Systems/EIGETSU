// SPDX-License-Identifier: GPL-3.0-only
// Oracle test for the block decoders. The expected RGBA bytes were captured
// from src/formats.js at commit fb857e3, BEFORE the direct-write rewrite, by
// building each G1T with tests/fixtures.mjs and recording decodeTexture's
// output. This is a true oracle: it does not come from the new decoder.
// Cases cover BC1 (both format IDs), BC2, BC3 (both IDs), BC4, BC5, BC6H and
// BC7 (compressed view), with zero/equal/ordered endpoints, both alpha modes,
// transparent texels, multiple blocks and odd dimensions with partial blocks.
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1T,decodeTexture} from "../src/formats.js";
import oracle from "./texture-decode-oracle.mjs";
const bytes=item=>item.compressed?Buffer.from(decodeTexture(parseG1T(Buffer.from(item.g1t,"base64")),0,0).compressed)
  :Buffer.from(decodeTexture(parseG1T(Buffer.from(item.g1t,"base64")),0,0).rgba);

test("the oracle covers every block format and edge pattern",()=>{
  assert.ok(oracle.cases.length>=100,oracle.cases.length+" cases");
  const formats=new Set(oracle.cases.map(item=>parseG1T(Buffer.from(item.g1t,"base64")).textures[0].formatName));
  for(const name of ["BC1","BC2","BC3","BC4","BC5","BC6H","BC7"]) assert.ok(formats.has(name),name);
});

test("every block format decodes byte-identically to the pre-rewrite decoder",()=>{
  for(const item of oracle.cases){
    assert.deepEqual(bytes(item),Buffer.from(item.rgba,"base64"),item.name);
  }
});
