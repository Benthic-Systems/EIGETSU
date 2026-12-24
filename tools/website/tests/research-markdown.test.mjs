// SPDX-License-Identifier: GPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown, lintMarkdown, MarkdownError } from "../lib/markdown.mjs";
import { REDACTION_ERROR_PATTERNS, REDACTION_WARNING_PATTERNS, lintRedactionText } from "../validate-research.mjs";

test("the restricted subset renders the fixed element set with escaped HTML", () => {
  const bt = String.fromCharCode(96).repeat(3);
  const source = [
    "## Heading [日本語]{lang=ja}",
    "",
    "A **strong** and *emphasised* paragraph with [[1]] and `code` and <script>alert(1)</script>.",
    "",
    "---",
    "",
    "> Quoted text",
    "",
    "| Column | Value |",
    "| --- | --- |",
    "| Alpha | 1 |",
    "",
    "- one",
    "- two",
    "",
    "1. first",
    "2. second",
  ].join("\n") + "\n\n" + bt + "js\nconst a = 1 < 2;\n" + bt;
  const { html, headings } = renderMarkdown(source, { references: [{ title: "Ref" }] });
  assert.equal(headings.length, 1);
  assert.match(html, /<h2 id="heading-langja">/);
  assert.match(html, /<span lang="ja">日本語<\/span>/);
  assert.match(html, /<sup class="eigetsu-citation"><a href="#reference-1"/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<table><caption>/);
  assert.match(html, /<th scope="col">/);
  assert.match(html, /<pre tabindex="0" data-language="js"><code>const a = 1 &lt; 2;<\/code><\/pre>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/);
});

test("forbidden Markdown constructs and citation mismatches are rejected", () => {
  assert.match(lintMarkdown("<div>raw</div>").join("; "), /raw HTML/);
  assert.match(lintMarkdown("[link](javascript:alert(1))").join("; "), /disallowed link URL/);
  assert.match(lintMarkdown("[link](file:///etc/passwd)").join("; "), /disallowed link URL/);
  assert.match(lintMarkdown("![alt](https://example.invalid/a.png)").join("; "), /image must be a local public raster asset/);
  assert.match(lintMarkdown("[[3]]").join("; "), /no matching reference/);
  assert.throws(() => renderMarkdown("# Not allowed"), MarkdownError);
  assert.throws(() => renderMarkdown("## A\n\n" + String.fromCharCode(96).repeat(3) + "\nunclosed"), MarkdownError);
});

test("every §12 error-class redaction pattern is detected", () => {
  const samples = [
    "<<<<<<< HEAD",
    "=======",
    ">>>>>>> main",
    "C:\\private\\report.md",
    "D:\\secret",
    "/Users/alyss/private",
    "file:///C:/private",
    "http://localhost:8080/file",
    "api_key: abcdef123456",
    "Bearer eyJhbGciOiJIUzI1NiJ9abcdef",
  ];
  for (const sample of samples) {
    assert.ok(lintRedactionText(sample).errors.length > 0, `undetected error pattern: ${sample}`);
  }
  for (const [label] of REDACTION_ERROR_PATTERNS) assert.ok(label);
});

test("every §12 warning-class redaction pattern is detected", () => {
  const samples = [
    "0x1A2B3C",
    "192.168.1.10",
    "researcher@example.invalid",
    "build 1.2.345",
    "helper.exe",
  ];
  for (const sample of samples) {
    assert.ok(lintRedactionText(sample).warnings.some((w) => w.includes("redaction warning:")), `undetected warning: ${sample}`);
  }
  assert.equal(REDACTION_WARNING_PATTERNS.length, 5);
});