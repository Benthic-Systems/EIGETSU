/* Shared text interpretation for EIGETSU dialogue.

   Stored dialogue strings carry inline control codes: "^" followed by exactly
   two hexadecimal digits. The corpus-verified ruby grammar is:

       ^8D base ^8E ~ reading ~

   Two additional roles are Strongly supported with a minimal, non-lexical
   presentation (2026-12-23 control evidence):
   - pause/timing boundary: ^50 and ^4F -> an empty boundary element whose CSS
     gap keeps adjacent words from fusing; no character is inserted;
   - paired annotation/emphasis span: ^78 ... ^81 -> a neutral, unstyled span
     (exact style unverified); malformed or unpaired delimiters stay markers.

   Every other code keeps its exact raw source and remains an inspectable
   marker. This module is DOM-free so the worker, Story, Reader and Research
   all use one interpretation.

   Invariants:
   - The input string is never modified.
   - Segments tile the raw string exactly:
     segments.map(s => s.raw).join("") === raw
   - A code with no verified/strongly supported presentation is returned as a
     command segment, never dropped. Callers choose how to present it.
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
    "50": { family: "pause", name: null, grade: "Strongly supported", note: "Pause/timing boundary; ja/ko/en form of ^4F; exact effect unverified (timed pause or page boundary)." },
    "4F": { family: "pause", name: null, grade: "Strongly supported", note: "Chinese-slot pause/timing boundary; form of ^50; exact effect unverified." },
    "52": { family: "pause", name: null, grade: "Hypothesis", note: "Speech-beat/pause-class marker; English localization often writes dots; literal ellipsis not established; exact effect unknown." },
    "51": { family: "marker", name: null, grade: "Unknown", note: "Chinese-slot marker; pause/beat-family substitute; meaning unknown." },
    "78": { family: "emphasis", name: null, grade: "Strongly supported", note: "English-only paired annotation/emphasis span open; intended style unverified." },
    "81": { family: "emphasis", name: null, grade: "Strongly supported", note: "English-only paired annotation/emphasis span close." },
    "83": { family: "style", name: null, grade: "Unknown", note: "Whole-line wrapper start; pairing structure verified, function and style unknown." },
    "84": { family: "style", name: null, grade: "Unknown", note: "Whole-line wrapper start; pairing structure verified, function and style unknown." },
    "8C": { family: "style", name: null, grade: "Unknown", note: "Whole-line wrapper end; pairing structure verified, function and style unknown." },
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

  // Presentation is a renderer contract, separate from the semantic grade:
  //   ruby        native ruby (accepted, unchanged)
  //   pause       non-lexical pause boundary, no inserted character
  //   annotation  paired ^78...^81 neutral unstyled span (when balanced)
  //   ui-glyph    Strongly supported UI button/icon placeholder; identity unknown
  //   marker      exact ^XX inspectable marker
  const PRESENTATION = Object.freeze({
    "8D": "ruby", "8E": "ruby",
    "50": "pause", "4F": "pause",
    "78": "annotation", "81": "annotation",
    "03": "ui-glyph", "04": "ui-glyph", "07": "ui-glyph", "0C": "ui-glyph",
    "12": "ui-glyph", "33": "ui-glyph", "34": "ui-glyph", "35": "ui-glyph",
    "3B": "ui-glyph", "3E": "ui-glyph", "41": "ui-glyph", "44": "ui-glyph",
    "45": "ui-glyph", "46": "ui-glyph", "47": "ui-glyph", "49": "ui-glyph",
    "4A": "ui-glyph", "4B": "ui-glyph", "4C": "ui-glyph", "5C": "ui-glyph",
    "5E": "ui-glyph", "5F": "ui-glyph", "A8": "ui-glyph"
  });

  function presentationOf(code) {
    const key = String(code || "").toUpperCase();
    return PRESENTATION[key] || "marker";
  }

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

  const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

  function isWordCharValue(ch) {
    return typeof ch === "string" && ch.length > 0 && WORD_CHAR.test(ch);
  }

  // The character immediately before/after a segment in rendered reading
  // order. Pause segments have no lexical character (skipped); any other
  // marker is a visible non-word boundary; ruby contributes its base text.
  function neighborVisibleChar(segments, from, direction) {
    for (let i = from; i >= 0 && i < segments.length; i += direction) {
      const segment = segments[i];
      if (segment.kind === "text" || segment.kind === "placeholder") {
        const raw = segment.raw || "";
        if (!raw) continue;
        return direction < 0 ? raw[raw.length - 1] : raw[0];
      }
      if (segment.kind === "ruby") {
        const base = segment.base || segment.reading || "";
        if (!base) continue;
        return direction < 0 ? base[base.length - 1] : base[0];
      }
      if (segment.kind === "break") return "\n";
      if (segment.kind === "command") {
        if (segment.presentation === "pause") continue;
        return "\u0000";
      }
    }
    return null;
  }

  // ^78 ... ^81 is a paired English annotation span. Only properly balanced,
  // non-nested, non-empty pairs are marked for neutral rendering; malformed,
  // nested, empty or unpaired delimiters stay inspectable markers.
  function annotateEmphasisPairs(segments) {
    let run = [];
    const stack = [];
    let malformed = false;
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      if (segment.kind !== "command" || segment.presentation !== "annotation") continue;
      if (segment.code === "78") {
        if (stack.length === 0) { run = []; malformed = false; }
        stack.push(i);
        run.push(i);
        if (stack.length > 1) malformed = true;
      } else if (segment.code === "81") {
        if (stack.length === 0) {
          if (run.length) { run.push(i); malformed = true; }
          continue;
        }
        stack.pop();
        run.push(i);
        if (stack.length === 0) {
          if (!malformed && run.length === 2) {
            const open = run[0], close = run[1];
            if (close > open + 1) {
              segments[open].annotationRole = "open";
              segments[open].annotationPartner = close;
              segments[close].annotationRole = "close";
              segments[close].annotationPartner = open;
            }
          }
          run = [];
          malformed = false;
        }
      }
    }
  }

  function hasVisibleNonPauseContent(segments) {
    for (const segment of segments) {
      if (segment.kind === "text") {
        if (/\S/.test(segment.raw || "")) return true;
      } else if (segment.kind === "placeholder" || segment.kind === "ruby") {
        return true;
      } else if (segment.kind === "command" && segment.presentation !== "pause") {
        return true;
      }
    }
    return false;
  }

  function decorateSegments(segments) {
    annotateEmphasisPairs(segments);
    const content = hasVisibleNonPauseContent(segments);
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      if (segment.kind !== "command" || segment.presentation !== "pause") continue;
      const before = neighborVisibleChar(segments, i - 1, -1);
      const after = neighborVisibleChar(segments, i + 1, 1);
      segment.pause = {
        betweenWords: isWordCharValue(before) && isWordCharValue(after),
        only: !content
      };
    }
    return { pauseOnly: !content };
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
          code, family: info.family, name: info.name, grade: info.grade, note: info.note,
          presentation: presentationOf(code)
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
    const decoration = decorateSegments(segments);
    return { schema: SCHEMA, raw, segments, commands, ruby, pauseOnly: decoration.pauseOnly };
  }

  // Lossless reconstruction: always equal to the original string.
  function reconstruct(document) {
    if (!document || !Array.isArray(document.segments)) return "";
    return document.segments.map(segment => segment.raw).join("");
  }

  // Interpreted text. The raw string is always available separately; these
  // policies only decide what a readable view or key contains.
  //   base         ruby base text, commands omitted (search default)
  //   reading      ruby reading text, commands omitted
  //   base-reading ruby base followed by its reading in parentheses
  //   base-spaced  base text; a word-adjacent pause boundary becomes a space
  //                only so interpreted searches can match spaced words
  //   annotated    base text with every command shown as <^XX>
  //   copy         readable copy: ruby base (reading); pause boundary becomes
  //                a space only between word characters; balanced annotation
  //                delimiters are omitted; every other control keeps a
  //                <^XX> marker so unknown information is never dropped
  function commandReadable(segment, policy) {
    if (policy === "annotated") return "\u27e8" + segment.raw + "\u27e9";
    if (segment.presentation === "pause") {
      if ((policy === "base-spaced" || policy === "copy") && segment.pause && segment.pause.betweenWords) return " ";
      return "";
    }
    if (policy === "copy") {
      if (segment.presentation === "annotation" &&
          (segment.annotationRole === "open" || segment.annotationRole === "close")) return "";
      return "\u27e8" + segment.raw + "\u27e9";
    }
    return "";
  }

  function readable(value, policy = "base") {
    const document = typeof value === "string" ? parseText(value) : value;
    if (!document || !Array.isArray(document.segments)) return "";
    let out = "";
    for (const segment of document.segments) {
      if (segment.kind === "text" || segment.kind === "break" || segment.kind === "placeholder") out += segment.raw;
      else if (segment.kind === "ruby") {
        if (policy === "reading") out += segment.reading;
        else if (policy === "base-reading" || policy === "copy") out += segment.base + (segment.reading ? " (" + segment.reading + ")" : "");
        else out += segment.base;
      } else if (segment.kind === "command") {
        out += commandReadable(segment, policy);
      }
    }
    return out;
  }

  // Search key for a set of parallel language strings: the base text of every
  // slot, joined, NFKC-normalized and lowercased. A word-adjacent pause
  // boundary also indexes with a space variant so both "is you" and "isyou"
  // remain findable; the raw key still matches exact source and readings.
  function searchKey(texts) {
    let key = "";
    for (const text of texts || []) {
      if (!text) continue;
      const document = typeof text === "string" ? parseText(text) : text;
      const base = readable(document, "base");
      key += base + "\n";
      const spaced = readable(document, "base-spaced");
      if (spaced !== base) key += spaced + "\n";
    }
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

  return { SCHEMA, REGISTRY, codeInfo, presentationOf, parseText, reconstruct, readable, searchKey, controlSummary };
});