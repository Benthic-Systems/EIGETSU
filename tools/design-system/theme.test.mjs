// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
import {readPreference, resolveTheme, applyTheme, syncControls, STORAGE_KEY} from "../../website/shared/theme/theme.js";

const storageWith = value => ({getItem: key => key === STORAGE_KEY ? value : null});

test("resolveTheme maps preferences and System correctly", () => {
  assert.equal(resolveTheme("light", true), "first-light");
  assert.equal(resolveTheme("dark", false), "last-light");
  assert.equal(resolveTheme("system", false), "first-light");
  assert.equal(resolveTheme("system", true), "last-light");
});

test("readPreference accepts only the three stored values", () => {
  assert.equal(readPreference(storageWith("light")), "light");
  assert.equal(readPreference(storageWith("dark")), "dark");
  assert.equal(readPreference(storageWith("system")), "system");
  assert.equal(readPreference(storageWith("purple")), "system");
  assert.equal(readPreference(storageWith(null)), "system");
  assert.equal(readPreference({getItem() { throw new Error("private mode"); }}), "system");
});

test("applyTheme writes the resolved attributes and legacy compatibility", () => {
  const attributes = {};
  const root = {setAttribute: (key, value) => { attributes[key] = value; }, style: {}};
  assert.equal(applyTheme(root, "system", true), "last-light");
  assert.equal(attributes["data-eigetsu-theme"], "last-light");
  assert.equal(attributes["data-eigetsu-theme-preference"], "system");
  assert.equal(attributes["data-theme"], "dark");
  assert.equal(root.style.colorScheme, "dark");
  applyTheme(root, "light", true);
  assert.equal(attributes["data-eigetsu-theme"], "first-light");
  assert.equal(attributes["data-theme"], "light");
});

test("syncControls exposes the preference on buttons and selects", () => {
  const buttons = ["light", "dark", "system"].map(value => ({
    attrs: {"data-eigetsu-theme-value": value},
    getAttribute(name) { return this.attrs[name]; },
    setAttribute(name, v) { this.attrs[name] = v; },
  }));
  const select = {value: ""};
  const toggle = {attrs: {}, setAttribute(name, v) { this.attrs[name] = v; }};
  const document = {
    documentElement: {getAttribute: name => name === "data-eigetsu-theme" ? "last-light" : null},
    querySelectorAll: selector => selector.includes("select") ? [select] : selector.includes("toggle") ? [toggle] : buttons,
  };
  syncControls(document, "dark");
  assert.deepEqual(buttons.map(b => b.attrs["aria-pressed"]), ["false", "true", "false"]);
  assert.equal(select.value, "dark");
  assert.equal(toggle.attrs["aria-label"], "Colour theme: Last Light");
  assert.equal(toggle.attrs.title, "Colour theme: Last Light");
  assert.equal(toggle.attrs["data-theme-preference"], "dark");
  assert.equal(toggle.attrs["data-theme-resolved"], "last-light", "falls back to the document theme");
  syncControls(document, "system", "first-light");
  assert.equal(toggle.attrs["aria-label"], "Colour theme: System");
  assert.equal(toggle.attrs["data-theme-resolved"], "first-light");
});

async function runBoot({stored, prefersDark}) {
  const source = await readFile(new URL("../../website/shared/theme/theme-boot.js", import.meta.url), "utf8");
  const attributes = {};
  const sandbox = {
    window: {
      localStorage: {getItem: () => stored},
      matchMedia: () => ({matches: prefersDark}),
    },
    document: {documentElement: {setAttribute: (k, v) => { attributes[k] = v; }, style: {}}},
  };
  vm.runInNewContext(source, sandbox);
  return attributes;
}

test("theme-boot resolves before paint and survives unavailable storage", async () => {
  assert.equal((await runBoot({stored: "dark", prefersDark: false}))["data-eigetsu-theme"], "last-light");
  assert.equal((await runBoot({stored: "light", prefersDark: true}))["data-eigetsu-theme"], "first-light");
  assert.equal((await runBoot({stored: "system", prefersDark: true}))["data-eigetsu-theme"], "last-light");
  assert.equal((await runBoot({stored: null, prefersDark: false}))["data-eigetsu-theme"], "first-light");
});
