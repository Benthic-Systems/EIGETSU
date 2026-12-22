// SPDX-License-Identifier: GPL-3.0-only
// Design-system token integrity. Run: node --test tools/design-system/
import test from "node:test";
import assert from "node:assert/strict";
import {readTheme as read, definitions, themeMaps} from "./helpers.mjs";

test("both themes define the same semantic set and never a raw legacy name", async () => {
  const {first, last} = await themeMaps();
  assert.ok(first.size > 40, "First Light token block unexpectedly small");
  assert.deepEqual([...first.keys()].sort(), [...last.keys()].sort(), "Theme blocks differ");
  for (const name of first.keys()) assert.ok(name.startsWith("eigetsu-"), "Semantic token must be namespaced: " + name);
});

test("every --eigetsu-* var used in shared CSS is defined", async () => {
  const {css} = await themeMaps();
  const defined = new Set([...css.matchAll(/--(eigetsu-[a-zA-Z0-9-]+)\s*:/g)].map(match => match[1]));
  for (const file of ["tokens.css", "themes.css", "components.css"]) {
    const cssText = await read(file);
    for (const match of cssText.matchAll(/var\(\s*--(eigetsu-[a-zA-Z0-9-]+)/g)) {
      assert.ok(defined.has(match[1]), file + " uses undefined --" + match[1]);
    }
  }
});

test("no self-referential custom property", async () => {
  for (const file of ["tokens.css", "themes.css", "components.css"]) {
    const css = await read(file);
    for (const match of css.matchAll(/--([a-zA-Z0-9-]+)\s*:\s*var\(\s*--\1\s*[,)]/g)) {
      assert.fail(file + " has a self-reference: " + match[0]);
    }
  }
});

test("shared component CSS contains no raw colours", async () => {
  for (const file of ["themes.css", "components.css"]) {
    const css = await read(file);
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/, file + " must use tokens only");
  }
});

test("studio surfaces are defined once and are equal in both themes", async () => {
  const {css, first, last} = await themeMaps();
  const studio = new Map([...css.matchAll(/--(eigetsu-studio-[a-z-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  assert.ok(studio.size >= 5, "Studio token set missing");
  for (const name of studio.keys()) {
    assert.ok(!first.has(name) && !last.has(name), name + " must not be theme-dependent");
  }
});
