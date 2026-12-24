// SPDX-License-Identifier: GPL-3.0-only
// Restricted Markdown subset for research publications (§8).
// Escapes HTML by default and emits only a fixed element set.
import { escapeHtml } from "./site-shell.mjs";

const ALLOWED_TAGS = new Set([
  "h2", "h3", "h4", "p", "em", "strong", "a", "code", "pre",
  "ul", "ol", "li", "blockquote", "table", "thead", "tbody", "tr", "th", "td",
  "hr", "img", "span", "caption", "sup",
]);

export class MarkdownError extends Error {
  constructor(message) {
    super(message);
    this.name = "MarkdownError";
  }
}

function isSafeUrl(url) {
  const trimmed = url.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return /^https?:\/\//i.test(trimmed);
  }
  return !trimmed.startsWith("//") && !trimmed.startsWith("/") && !/^[a-z]:/i.test(trimmed);
}

function inline(text, { references, context }) {
  let value = escapeHtml(text);
  value = value.replace(/\[\[(\d+)\]\]/g, (_, number) => {
    const index = Number(number) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= references.length) {
      throw new MarkdownError(`${context}: citation [[${number}]] has no matching reference`);
    }
    return `<sup class="eigetsu-citation"><a href="#reference-${number}" aria-label="Reference ${number}">[${number}]</a></sup>`;
  });
  value = value.replace(/\[([^\]]+)\]\{lang=([a-z]{2}(?:-[A-Za-z0-9]+)*)\}/g,
    (_, label, lang) => `<span lang="${lang}">${label}</span>`);
  value = value.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
    if (!alt.trim()) throw new MarkdownError(`${context}: image requires alt text`);
    if (!isSafeUrl(src) || /^https?:/i.test(src) || !/\.(?:png|jpe?g|gif|webp)$/i.test(src)) {
      throw new MarkdownError(`${context}: image must be a local public raster asset with a safe relative URL`);
    }
    return `<img src="${src}" alt="${alt}">`;
  });
  value = value.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    if (!isSafeUrl(url)) throw new MarkdownError(`${context}: disallowed link URL "${url}"`);
    return `<a href="${url}">${label}</a>`;
  });
  value = value.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  value = value.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  value = value.replace(/`([^`]+)`/g, "<code>$1</code>");
  return value;
}

function splitRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

export function renderMarkdown(source, { references = [] } = {}) {
  if (typeof source !== "string") throw new MarkdownError("body: must be Markdown text");
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const headings = [];
  const usedIds = new Set();
  let i = 0;
  let context = "body";

  const anchorFor = (text) => {
    const base = text.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-") || "section";
    let id = base;
    let n = 2;
    while (usedIds.has(id)) id = `${base}-${n++}`;
    usedIds.add(id);
    return id;
  };

  const FENCE = "```";
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") { i++; continue; }
    context = `body line ${i + 1}`;

    const fence = line.match(/^```([\w-]*)\s*$/);
    if (fence) {
      const code = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        code.push(lines[i++]);
      }
      if (i >= lines.length) throw new MarkdownError(`${context}: unclosed code fence`);
      i++;
      const language = fence[1] ? ` data-language="${escapeHtml(fence[1])}"` : "";
      out.push(`<pre tabindex="0"${language}><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = line.match(/^(#{2,4})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      const id = anchorFor(text);
      headings.push({ level, text, id });
      out.push(`<h${level} id="${id}">${inline(text, { references, context })}</h${level}>`);
      i++;
      continue;
    }
    if (/^#{1}\s/.test(line) || /^#{5,}\s/.test(line)) {
      throw new MarkdownError(`${context}: body headings must be ## through ####`);
    }

    if (/^(?:---|\*\*\*|___)\s*$/.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote.push(lines[i++].replace(/^>\s?/, ""));
      }
      out.push(`<blockquote>${inline(quote.join(" "), { references, context })}</blockquote>`);
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[i + 1])) {
      const headers = splitRow(line);
      i += 2;
      const caption = `Table: ${headers.join(", ")}`;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        rows.push(splitRow(lines[i++]));
      }
      const thead = `<thead><tr>${headers.map((h) => `<th scope="col">${inline(h, { references, context })}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c, { references, context })}</td>`).join("")}</tr>`).join("")}</tbody>`;
      out.push(`<table><caption>${escapeHtml(caption)}</caption>${thead}${tbody}</table>`);
      continue;
    }

    const unordered = /^[-*+]\s+(.+)$/;
    const ordered = /^\d+\.\s+(.+)$/;
    const listType = unordered.test(line) ? "ul" : ordered.test(line) ? "ol" : null;
    if (listType) {
      const pattern = listType === "ul" ? unordered : ordered;
      const items = [];
      while (i < lines.length && pattern.test(lines[i])) {
        items.push(`<li>${inline(lines[i++].match(pattern)[1], { references, context })}</li>`);
      }
      out.push(`<${listType}>${items.join("")}</${listType}>`);
      continue;
    }

    const paragraph = [line];
    i++;
    while (i < lines.length && lines[i].trim() !== "") {
      const next = lines[i];
      if (/^(?:#{1,6}\s|\x60\x60\x60|>\s?|[-*+]\s|\d+\.\s|(?:---|\*\*\*|___)\s*$)/.test(next)) break;
      if (next.includes("|") && i + 1 < lines.length && /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[i + 1])) break;
      paragraph.push(next);
      i++;
    }
    out.push(`<p>${inline(paragraph.join(" "), { references, context })}</p>`);
  }

  const html = out.join("\n");
  const emitted = [...html.matchAll(/<\/?([a-z0-9]+)/g)].map((m) => m[1]);
  for (const tag of emitted) {
    if (!ALLOWED_TAGS.has(tag)) throw new MarkdownError(`renderer emitted disallowed element <${tag}>`);
  }
  return { html, headings };
}

export function lintMarkdown(source, { references = [] } = {}) {
  const errors = [];
  const lines = String(source).replace(/\r\n/g, "\n").split("\n");
  lines.forEach((line, index) => {
    const where = `body line ${index + 1}`;
    if (/<[a-z!/]/i.test(line)) errors.push(`${where}: raw HTML is not allowed`);
    if (/(?:javascript|file|vbscript):/i.test(line)) errors.push(`${where}: disallowed link scheme`);
    if (/!\[[^\]]*\]\(https?:\/\//i.test(line)) errors.push(`${where}: remote images are not allowed`);
    if (/<iframe|<video|<audio|autoplay/i.test(line)) errors.push(`${where}: embedded or autoplaying media is not allowed`);
  });
  try { renderMarkdown(source, { references }); } catch (error) {
    if (error instanceof MarkdownError) errors.push(error.message);
    else throw error;
  }
  return errors;
}
