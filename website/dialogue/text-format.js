/* Shared text interpretation for EIGETSU dialogue.

   Stored dialogue strings carry inline control codes: "^" followed by exactly
   two hexadecimal digits. The only structure verified in the corpus is ruby:

       ^8D base ^8E ~ reading ~

   Every other code keeps its exact raw source. Its meaning is unknown or only
   strongly supported, so it is never applied as formatting. This module is
   DOM-free so the worker, Story, Reader and Research can all use it.

   Invariants:
   - The input string is never modified.
   - Segments tile the raw string exactly:
     segments.map(s => s.raw).join("") === raw
   - A code with no verified meaning is returned as a command segment, never
     dropped. Callers choose how to present it.
*/
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueTextFormat = api;
})(globalThis, function () {
  "use strict";

  const SCHEMA = "eigetsu-text-format/1";
  const CODE = /^[0-9A-Fa-f]{2}$/;

  // Evidence-graded registry (full audit: docs/CONTROLS.md). A name is
  // present only when the code's role is Verified (ruby delimiters);
  // everything else stays unnamed and unapplied as formatting.
  const REGISTRY = Object.freeze({
    "8D": { family: "ruby", name: "ruby-open", grade: "Verified", note: "Opens the ruby base; ^8E ~ reading ~ follows." },
    "8E": { family: "ruby", name: "ruby-close", grade: "Verified", note: "Closes the ruby base; the tilde reading follows." },
    "50": { family: "pause", name: null, grade: "Strongly supported", note: "Pause or timing at a phrase boundary; ja/ko/en form of ^4F; exact effect unknown." },
    "4F": { family: "pause", name: null, grade: "Strongly supported", note: "Chinese-slot form of ^50; exact effect unknown." },
    "52": { family: "pause", name: null, grade: "Hypothesis", note: "Speech beat: English localizes it as dots; pause/timing variant is the best reading, exact effect unknown." },
    "51": { family: "marker", name: null, grade: "Unknown", note: "Chinese-slot marker; substitutes ^52, ^50 or ellipsis; meaning unknown." },
    "78": { family: "emphasis", name: null, grade: "Strongly supported", note: "English-only emphasis span open; exact style unknown." },
    "81": { family: "emphasis", name: null, grade: "Strongly supported", note: "English-only emphasis span close." },
    "83": { family: "style", name: null, grade: "Unknown", note: "Whole-line wrapper open; meaning unknown." },
    "84": { family: "style", name: null, grade: "Unknown", note: "Whole-line wrapper open; meaning unknown." },
    "8C": { family: "style", name: null, grade: "Unknown", note: "Whole-line wrapper close; meaning unknown." },
    "1B": { family: "marker", name: null, grade: "Unknown", note: "Marker before pause or punctuation; meaning unknown." },
    "1C": { family: "marker", name: null, grade: "Unknown", note: "Marker before ellipsis; meaning unknown." },
    "A8": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph in help text; which button is unknown." },
    "17": { family: "marker", name: null, grade: "Unknown", note: "Attached to a numeric value; meaning unknown." },
    "53": { family: "marker", name: null, grade: "Unknown", note: "Chinese-slot counterpart of ^54; meaning unknown." },
    "54": { family: "marker", name: null, grade: "Unknown", note: "Marker before punctuation; meaning unknown." },
    "55": { family: "marker", name: null, grade: "Unknown", note: "Marker before punctuation; meaning unknown." },
    "65": { family: "style", name: null, grade: "Unknown", note: "Inline span open; meaning unknown." },
    "66": { family: "style", name: null, grade: "Unknown", note: "Inline span open; meaning unknown." },
    "77": { family: "style", name: null, grade: "Unknown", note: "Inline span close; meaning unknown." },
    "AE": { family: "glyph", name: null, grade: "Unknown", note: "Inline glyph; not identified." },
    "AD": { family: "glyph", name: null, grade: "Unknown", note: "Inline glyph; not identified." },
    "B3": { family: "glyph", name: null, grade: "Unknown", note: "Standalone glyph; not identified." },
    "B7": { family: "glyph", name: null, grade: "Unknown", note: "Trails help paragraphs; not identified." },
    "15": { family: "glyph", name: null, grade: "Unknown", note: "Standalone glyph; not identified." },
    "18": { family: "glyph", name: null, grade: "Unknown", note: "Standalone glyph; not identified." },
    "1F": { family: "glyph", name: null, grade: "Unknown", note: "Standalone glyph; not identified." },
    "3D": { family: "glyph", name: null, grade: "Unknown", note: "Standalone glyph; not identified." },
    "3F": { family: "glyph", name: null, grade: "Unknown", note: "Standalone glyph; not identified." },
    "03": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "04": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "07": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "0C": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "12": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "33": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "34": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "35": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "3B": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "3E": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "41": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "44": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "45": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "46": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "47": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "49": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "4A": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "4B": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "4C": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "5C": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "5E": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." },
    "5F": { family: "glyph", name: null, grade: "Strongly supported", note: "Inline UI button glyph; which button is unknown." }
  });
  const UNKNOWN = Object.freeze({ family: null, name: null, grade: "Unknown", note: "No verified meaning." });

  // Length of a [sN] or %s placeholder starting at at, or -1. No length limit:
  // a placeholder with a long index is still one segment.
  function placeholderAt(raw, at) {
    if (raw[at] === "%" && raw[at + 1] === "s") return at + 2;
    if (raw[at] !== "[") return -1;
    let i = at + 1;
    if (raw[i] !== "s") return -1;
    i++;
    const digits = i;
    while (i < raw.length && raw[i] >= "0" && raw[i] <= "9") i++;
    if (i === digits || raw[i] !== "]") return -1;
    return i + 1;
  }

  function codeInfo(code) {
    const key = String(code || "").toUpperCase();
    return REGISTRY[key] || UNKNOWN;
  }

  function isCodeAt(raw, at, code) {
    return raw[at] === "^" && raw.slice(at + 1, at + 3).toUpperCase() === code;
  }

  // The verified ruby grammar, starting at a ^8D. Anything else (a missing
  // close, a tilde or code inside the base, a newline, an unterminated
  // reading) is not a ruby span: the caller falls back to a command marker
  // and the text is parsed normally, so nothing is swallowed.
  function matchRuby(raw, open) {
    const baseStart = open + 3;
    let at = baseStart;
    while (at < raw.length && !isCodeAt(raw, at, "8E")) {
      const ch = raw[at];
      if (ch === "^" || ch === "~" || ch === "\n") return null;
      at++;
    }
    if (at >= raw.length || at === baseStart) return null;
    const baseEnd = at;
    const readingOpen = at + 3;
    if (raw[readingOpen] !== "~") return null;
    const readingStart = readingOpen + 1;
    let end = readingStart;
    while (end < raw.length && raw[end] !== "~") {
      if (raw[end] === "^" || raw[end] === "\n") return null;
      end++;
    }
    if (end >= raw.length) return null;
    const readingEnd = end;
    const finish = end + 1;
    const base = raw.slice(baseStart, baseEnd);
    const reading = raw.slice(readingStart, readingEnd);
    return {
      segment: {
        kind: "ruby", raw: raw.slice(open, finish), start: open, end: finish,
        base, reading, baseStart, baseEnd, readingStart, readingEnd
      },
      ruby: { base, reading, start: open, end: finish, baseStart, baseEnd, readingStart, readingEnd }
    };
  }

  function parseText(input) {
    const raw = typeof input === "string" ? input : "";
    const segments = [];
    const commands = [];
    const ruby = [];
    let at = 0;
    while (at < raw.length) {
      const ch = raw[at];
      if (ch === "\n") {
        segments.push({ kind: "break", raw: "\n", start: at, end: at + 1 });
        at++;
        continue;
      }
      if (ch === "^" && CODE.test(raw.slice(at + 1, at + 3))) {
        const code = raw.slice(at + 1, at + 3).toUpperCase();
        if (code === "8D") {
          const span = matchRuby(raw, at);
          if (span) {
            segments.push(span.segment);
            ruby.push(span.ruby);
            at = span.segment.end;
            continue;
          }
        }
        const info = codeInfo(code);
        const command = {
          kind: "command", raw: raw.slice(at, at + 3), start: at, end: at + 3,
          code, family: info.family, name: info.name, grade: info.grade, note: info.note
        };
        segments.push(command);
        commands.push(command);
        at += 3;
        continue;
      }
      // Message placeholders are content markers, not style controls; they
      // keep their raw source like everything else.
      const placeholderEnd = placeholderAt(raw, at);
      if (placeholderEnd > at) {
        const placeholderRaw = raw.slice(at, placeholderEnd);
        const segment = { kind: "placeholder", raw: placeholderRaw, start: at, end: placeholderEnd };
        if (placeholderRaw.startsWith("[s")) segment.index = Number(placeholderRaw.slice(2, -1));
        segments.push(segment);
        at = placeholderEnd;
        continue;
      }
      let next = at + 1;
      while (next < raw.length) {
        const c = raw[next];
        if (c === "^" || c === "\n") break;
        if (placeholderAt(raw, next) > next) break;
        next++;
      }
      segments.push({ kind: "text", raw: raw.slice(at, next), start: at, end: next });
      at = next;
    }
    return { schema: SCHEMA, raw, segments, commands, ruby };
  }

  // Lossless reconstruction: always equal to the original string.
  function reconstruct(document) {
    if (!document || !Array.isArray(document.segments)) return "";
    return document.segments.map(segment => segment.raw).join("");
  }

  // Interpreted text. The raw string is always available separately; these
  // policies only decide what a readable view or key contains.
  //   base         ruby base text, commands omitted (reading default)
  //   reading      ruby reading text, commands omitted
  //   base-reading ruby base followed by its reading in parentheses
  //   annotated    base text with unknown commands shown as <^XX>
  function readable(value, policy = "base") {
    const document = typeof value === "string" ? parseText(value) : value;
    if (!document || !Array.isArray(document.segments)) return "";
    let out = "";
    for (const segment of document.segments) {
      if (segment.kind === "text" || segment.kind === "break" || segment.kind === "placeholder") out += segment.raw;
      else if (segment.kind === "ruby") {
        if (policy === "reading") out += segment.reading;
        else if (policy === "base-reading") out += segment.base + (segment.reading ? " (" + segment.reading + ")" : "");
        else out += segment.base;
      } else if (segment.kind === "command" && policy === "annotated") {
        out += "\u27e8" + segment.raw + "\u27e9";
      }
    }
    return out;
  }

  // Search key for a set of parallel language strings: the base text of every
  // slot, joined, NFKC-normalized and lowercased. Ruby readings stay findable
  // through the raw text, which callers search separately.
  function searchKey(texts) {
    let key = "";
    for (const text of texts || []) if (text) key += readable(text, "base") + "\n";
    return key.normalize("NFKC").toLowerCase();
  }

  // Per-code counts for inspection (the detail panel): every code, with the
  // unnamed ones kept explicitly.
  function controlSummary(value) {
    const document = typeof value === "string" ? parseText(value) : value;
    const codes = {};
    const unnamed = {};
    for (const command of (document && document.commands) || []) {
      codes[command.code] = (codes[command.code] || 0) + 1;
      if (!command.name) unnamed[command.code] = (unnamed[command.code] || 0) + 1;
    }
    return { codes, unnamed, ruby: document && Array.isArray(document.ruby) ? document.ruby.length : 0 };
  }

  return { SCHEMA, REGISTRY, codeInfo, parseText, reconstruct, readable, searchKey, controlSummary };
});