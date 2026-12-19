// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read = name => readFile(new URL("../" + name, import.meta.url), "utf8");
const [landing, viewer, archive] = await Promise.all([
  read("website/index.html"),
  read("tools/eigetsu-asset-viewer/src/style.css"),
  read("website/archive/archive.css")
]);

function tokens(css) {
  const root = css.match(/:root\s*\{([^}]+)\}/)?.[1];
  assert.ok(root, "Missing root palette");
  const values = Object.fromEntries([...root.matchAll(/--([\w-]+)\s*:\s*(#[\da-f]{6}|var\(--[\w-]+\))/gi)]
    .map(([, name, value]) => [name, value]));
  const resolve = (name, depth = 0) => {
    assert.ok(depth < 8 && values[name], "Missing or circular token " + name);
    const reference = values[name].match(/^var\(--([\w-]+)\)$/);
    return reference ? resolve(reference[1], depth + 1) : values[name];
  };
  return resolve;
}
function luminance(hex) {
  assert.match(hex, /^#[\da-f]{6}$/i);
  const [r, g, b] = hex.slice(1).match(/../g).map(channel => {
    const v = parseInt(channel, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}
function check(a, b, minimum, label) {
  const ratio = contrast(a, b);
  assert.ok(ratio >= minimum, label + ": " + ratio.toFixed(2) + " < " + minimum);
}

test("viewer and archive share the landing page ink and text palette", () => {
  const home = tokens(landing), view = tokens(viewer), gallery = tokens(archive);
  assert.equal(view("ink"), home("ink"));
  assert.equal(gallery("ink"), home("ink"));
  assert.equal(view("paper"), home("paper"));
  assert.equal(gallery("paper"), home("paper"));
  assert.equal(view("muted"), gallery("muted"));
  for (const [a, b] of [["panel", "panel"], ["panel-raised", "raised"],
    ["selected", "selected"], ["control-line", "control-line"], ["focus", "focus"]]) {
    assert.equal(view(a), gallery(b), a);
  }
});

test("text, controls and focus meet contrast targets on the intended surfaces", () => {
  const view = tokens(viewer), gallery = tokens(archive);
  for (const [name, palette, surfaces] of [
    ["viewer", view, ["ink", "panel", "panel-raised", "selected"]],
    ["archive", gallery, ["ink", "panel", "raised", "selected"]]
  ]) {
    for (const surface of surfaces) {
      for (const foreground of ["paper", "muted"]) {
        check(palette(foreground), palette(surface), 4.5, name + " " + foreground + "/" + surface);
      }
      check(palette("focus"), palette(surface), 3, name + " focus/" + surface);
    }
    check(palette("control-line"), palette(surfaces[2]), 3, name + " control boundary");
  }
  check(view("accent"), view("selected"), 4.5, "viewer small accent text");
  check(view("accent"), view("panel-raised"), 4.5, "viewer stage eyebrow");
  check(view("dim"), view("selected"), 4.5, "viewer secondary text");
  check("#ffffff", view("action"), 4.5, "primary button");
  check("#ffffff", view("action-hover"), 4.5, "primary hover");
  check("#ffffff", gallery("accent"), 4.5, "archive badge");
  check(view("focus"), view("action-hover"), 3, "focus on primary hover");
});

test("secondary page headers reuse the landing crescent and use flat surfaces", async () => {
  const [viewHtml, galleryHtml] = await Promise.all([
    read("tools/eigetsu-asset-viewer/src/index.html"),
    read("website/archive/index.html")
  ]);
  const mask = (html, id) => {
    const start = html.indexOf('<mask id="' + id + '">');
    assert.ok(start >= 0, "Missing crescent mask " + id);
    const end = html.indexOf("</mask>", start);
    assert.ok(end > start);
    return html.slice(html.indexOf(">", start) + 1, end).replace(/\s+/g, "");
  };
  const original = mask(landing, "moon-cutout");
  for (const [html, id] of [[viewHtml, "viewer-moon-cutout"], [galleryHtml, "archive-moon-cutout"]]) {
    assert.equal(mask(html, id), original);
    assert.ok(html.includes('<a class="brand" href="../"'));
    assert.ok(html.includes('EIGETSU home">'));
    assert.ok(html.includes('cx="14" cy="16" r="11" fill="currentColor" mask="url(#' + id + ')"'));
  }
  for (const css of [viewer, archive]) {
    assert.doesNotMatch(css, /(?:linear|radial|conic)-gradient/i);
  }
});
