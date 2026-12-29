// SPDX-License-Identifier: GPL-3.0-only
// Generates the About page from the shared shell and its content template.
// Usage: node tools/website/build-about.mjs [--check]
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderBreadcrumbs, renderFooter, renderHeader } from "./lib/site-shell.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const check = process.argv.includes("--check");
const template = await readFile(resolve(root, "tools/website/templates/about-body.html"), "utf8");

const base = "..";
const head = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#EDE6DA">
  <script src="${base}/shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="${base}/shared/theme/favicon.svg">
  <link rel="stylesheet" href="${base}/shared/theme/tokens.css">
  <link rel="stylesheet" href="${base}/shared/theme/themes.css">
  <link rel="stylesheet" href="${base}/shared/theme/components.css">
  <link rel="stylesheet" href="${base}/shared/site/site-shell.css">
  <link rel="stylesheet" href="./about.css">
`;

const output = head
  + template
    .replace("<!-- HEADER -->", renderHeader({ section: "about", base, currentPath: "about/" }))
    .replace("<!-- BREADCRUMBS -->", renderBreadcrumbs([{ label: "About" }], { base }))
    .replace("<!-- FOOTER -->", renderFooter({ base }));

const file = resolve(root, "website/about/index.html");
if (check) {
  let current = "";
  try { current = await readFile(file, "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (current.replaceAll("\r\n", "\n") !== output.replaceAll("\r\n", "\n")) {
    console.error("Stale: website/about/index.html - run node tools/website/build-about.mjs");
    process.exitCode = 1;
  } else {
    console.log("About page is current.");
  }
} else {
  await writeFile(file, output);
  console.log("Wrote website/about/index.html");
}
