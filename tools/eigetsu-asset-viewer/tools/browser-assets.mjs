// SPDX-License-Identifier: GPL-3.0-only
// Reads a browser-test asset from src/, website/fonts/ or website/shared/.
import { readFile } from "node:fs/promises";

export async function readBrowserAsset(name, base = import.meta.url) {
  const site = new URL("../../../website/", base);
  if (name.startsWith("shared/") || name.startsWith("fonts/")) {
    return readFile(new URL(name, site));
  }
  return readFile(new URL("../src/" + name, base));
}
