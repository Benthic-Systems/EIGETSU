// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {serializeOBJ} from "../src/obj.js";

test("OBJ keeps UV indices correct when earlier meshes lack UVs",()=>{
  const mesh={positions:Float32Array.from([0,0,0,1,0,0,0,1,0]),
    normals:Float32Array.from([0,0,1,0,0,1,0,0,1]),uvs:Float32Array.from([0,0,1,0,0,1]),
    indices:Uint32Array.from([0,1,2])};
  const obj=serializeOBJ([{...mesh,index:0,hasUV:false},{...mesh,index:1,hasUV:true}]);
  assert.match(obj,/f 1\/\/1 2\/\/2 3\/\/3/);
  assert.match(obj,/f 4\/1\/4 5\/2\/5 6\/3\/6/);
});
