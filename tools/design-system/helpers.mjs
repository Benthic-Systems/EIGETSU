// SPDX-License-Identifier: GPL-3.0-only
import {readFile} from "node:fs/promises";

export const themeDir = new URL("../../website/shared/theme/", import.meta.url);
export const readTheme = name => readFile(new URL(name, themeDir), "utf8");

export function definitions(css, selector) {
  const index = css.indexOf(selector);
  if (index < 0) throw new Error("Missing selector: " + selector);
  const open = css.indexOf("{", index);
  const close = css.indexOf("}", open);
  const map = new Map();
  for (const match of css.slice(open + 1, close).matchAll(/--([a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(match[1], match[2].trim());
  }
  return map;
}

export function themeMaps() {
  return readTheme("tokens.css").then(css => ({
    css,
    first: definitions(css, ':root,\n:root[data-eigetsu-theme="first-light"]'),
    last: definitions(css, ':root[data-eigetsu-theme="last-light"]'),
  }));
}

export function luminance(hex) {
  let value = hex.replace("#", "");
  if (value.length === 3) value = value.split("").map(c => c + c).join("");
  const [r, g, b] = [0, 2, 4].map(i => parseInt(value.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const l1 = luminance(a), l2 = luminance(b);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
