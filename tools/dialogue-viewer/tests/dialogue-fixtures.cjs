/* Shared synthetic dialogue lines for the cross-mode regression matrix.

   Every viewer mode must present the same source line the same way. All
   strings are independently authored synthetic fixtures - no verbatim game
   dialogue - using the corpus' exact syntax ("^" plus two hex digits).
   The fidelity lines cover the structural cases that have historically
   broken: long readings over short bases, dot-only readings, long bases and
   wide-spaced readings, multiline text, alternative readings, trailing
   whitespace, missing translations, malformed ruby, and the 2026-12-23
   control presentation contract. */
"use strict";

// Every ^XX code in the corpus (text-control-sequences-2026-12-22.md).
// ^8D/^8E are the ruby delimiters, covered by the ruby lines below.
const RUBY_CODES = ["8D", "8E"];
const CONTROL_CODES = [
  "03", "04", "07", "0C", "12", "15", "17", "18", "1B", "1C", "1F",
  "33", "34", "35", "3B", "3D", "3E", "3F", "41", "44", "45", "46", "47",
  "49", "4A", "4B", "4C", "4F", "50", "51", "52", "53", "54", "55", "5C",
  "5E", "5F", "65", "66", "77", "78", "81", "83", "84", "8C", "A8", "AD",
  "AE", "B3", "B7"
];
const ALL_CODES = CONTROL_CODES.concat(RUBY_CODES).sort();
const PAUSE_CODES = new Set(["50", "4F"]);
const UI_GLYPH_CODES = new Set([
  "03", "04", "07", "0C", "12", "33", "34", "35", "3B", "3E", "41", "44",
  "45", "46", "47", "49", "4A", "4B", "4C", "5C", "5E", "5F", "A8"
]);

const LANGUAGES = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];

const expected = (raw, codes, plain, extra = {}) => ({
  codes, uiCodes: codes.filter(code => UI_GLYPH_CODES.has(code)),
  pauses: [], annotations: [], rubies: [], plain,
  ...extra
});

// One line per non-ruby control code: the marker (or supported boundary) in
// every language slot, with text on both sides so its position is visible.
const controlLines = CONTROL_CODES.map(code => {
  const raw = "甲^" + code + "乙";
  const exp = PAUSE_CODES.has(code)
    ? expected(raw, [], "甲乙", { pauses: [{ code, variant: "gap" }] })
    : expected(raw, [code], "甲乙");
  return {
    id: "control-" + code,
    covers: [code],
    texts: [raw, raw, raw, raw, raw],
    expected: { 0: exp, 1: exp, 2: exp, 3: exp, 4: exp }
  };
});

// A real line: [texts per language] and the expected rendering per language.
const fidelityLines = [
  {
    // Synthetic long reading (~3x base width) over a short CJK base.
    id: "long-reading-short-base",
    covers: ["8D", "8E"],
    texts: ["^8D蒼穹^8E~あおぞらのはてまでひろがるひかり~……", "My dearest companion...", "내 소중한 벗이여…", "", ""],
    expected: {
      0: expected("", [], "蒼穹……", { rubies: [["蒼穹", "あおぞらのはてまでひろがるひかり"]] }),
      1: expected("", [], "My dearest companion..."),
      2: expected("", [], "내 소중한 벗이여…")
    }
  },
  {
    // Unusual reading plus a word-adjacent pause and a literal newline.
    id: "multiline-ruby-pause",
    covers: ["8D", "8E", "50", "4F"],
    texts: ["灯台の風が変わり、^8D薄明^8E~はくめい~の雲が広がる。\nこの先は危うい^50と分かっていた。", "", "", "灯塔外的风向转了，远处的云层正在变厚\n^4F你也察觉到了吧，тели？", ""],
    expected: {
      0: expected("", [], "灯台の風が変わり、薄明の雲が広がる。\nこの先は危ういと分かっていた。", {
        pauses: [{ code: "50", variant: "gap" }],
        rubies: [["薄明", "はくめい"]]
      }),
      3: expected("", [], "灯塔外的风向转了，远处的云层正在变厚\n你也察觉到了吧，тели？", {
        pauses: [{ code: "4F", variant: "zero" }]
      })
    }
  },
  {
    // Dot-separated reading over a one-character base (~11:1 width ratio).
    id: "dot-separated-reading",
    covers: ["8D", "8E", "50", "4F"],
    texts: ["『^8D暁^8E~アカツキ・ノ・ヒカリ~^50", "", "", "“^8D暁^8E~Dawn of Lanterns~^4F", "「^8D暁^8E~Dawn of Lanterns~^4F"],
    expected: {
      0: expected("", [], "『暁", { pauses: [{ code: "50", variant: "zero" }], rubies: [["暁", "アカツキ・ノ・ヒカリ"]] }),
      3: expected("", [], "“暁", { pauses: [{ code: "4F", variant: "zero" }], rubies: [["暁", "Dawn of Lanterns"]] }),
      4: expected("", [], "「暁", { pauses: [{ code: "4F", variant: "zero" }], rubies: [["暁", "Dawn of Lanterns"]] })
    }
  },
  {
    // Longest base and reading: latin base, kana reading with wide spaces,
    // a newline and two ruby spans in one line.
    id: "long-base-reading",
    covers: ["8D", "8E", "50"],
    texts: ["^8DEvery word here becomes a shield^8E~every　　word　　a　　shield~\n^50^8DFörstärkning^8E~強化~！", "", "", "", ""],
    expected: {
      0: expected("", [], "Every word here becomes a shield\nFörstärkning！", {
        pauses: [{ code: "50", variant: "zero" }],
        rubies: [["Every word here becomes a shield", "every　　word　　a　　shield"], ["Förstärkning", "強化"]]
      })
    }
  },
  {
    // Emphasis dots: a reading made only of the emphasis mark.
    id: "emphasis-dots",
    covers: ["8D", "8E"],
    texts: ["^8D苍^8E~・~^8D穹^8E~・~を、静かな鞘から抜くな。", "", "", "", ""],
    expected: {
      0: expected("", [], "苍穹を、静かな鞘から抜くな。", { rubies: [["苍", "・"], ["穹", "・"]] })
    }
  },
  {
    // The same base with two different readings.
    id: "alternative-reading-one",
    covers: ["8D", "8E"],
    texts: ["ひどく大がかりな^8D術^8E~じゅつ~だ。", "", "", "", ""],
    expected: { 0: expected("", [], "ひどく大がかりな術だ。", { rubies: [["術", "じゅつ"]] }) }
  },
  {
    id: "alternative-reading-two",
    covers: ["8D", "8E"],
    texts: ["ではその力、\n^8D術^8E~まじな~いの類いではなく……", "", "", "", ""],
    expected: { 0: expected("", [], "ではその力、\n術いの類いではなく……", { rubies: [["術", "まじな"]] }) }
  },
  {
    // Mixed unknown wrappers around a pause.
    id: "mixed-controls",
    covers: ["83", "1B", "50", "8C"],
    texts: ["^83^1B^50?^8C", "", "", "", ""],
    expected: {
      0: expected("", ["83", "1B", "8C"], "?", { pauses: [{ code: "50", variant: "zero" }] })
    }
  },
  {
    // Punctuation and ellipsis markers stay inspectable; no dots invented.
    id: "ellipsis-markers",
    covers: ["1C", "52"],
    texts: ["^1C..?", "", "^52?", "", ""],
    expected: {
      0: expected("", ["1C"], "..?"),
      2: expected("", ["52"], "?")
    }
  },
  {
    // Balanced English annotation span in every language slot (neutral span).
    id: "annotation-span",
    covers: ["78", "81"],
    texts: ["A^78annotated^81B", "A^78annotated^81B", "A^78annotated^81B", "A^78annotated^81B", "A^78annotated^81B"],
    expected: {
      0: expected("", [], "AannotatedB", { annotations: [{ code: "78:81", text: "annotated" }] }),
      1: expected("", [], "AannotatedB", { annotations: [{ code: "78:81", text: "annotated" }] }),
      2: expected("", [], "AannotatedB", { annotations: [{ code: "78:81", text: "annotated" }] }),
      3: expected("", [], "AannotatedB", { annotations: [{ code: "78:81", text: "annotated" }] }),
      4: expected("", [], "AannotatedB", { annotations: [{ code: "78:81", text: "annotated" }] })
    }
  },
  {
    // Annotation preserves internal spaces and newlines exactly.
    id: "annotation-spaces-newline",
    covers: ["78", "81"],
    texts: ["^78 that ^81", "^78line one\nline two^81", "", "", ""],
    expected: {
      0: expected("", [], " that ", { annotations: [{ code: "78:81", text: " that " }] }),
      1: expected("", [], "line one\nline two", { annotations: [{ code: "78:81", text: "line one\nline two" }] })
    }
  },
  {
    // Malformed / unpaired annotation delimiters stay inspectable markers.
    id: "annotation-malformed",
    covers: ["78", "81"],
    texts: ["^78open", "close^81", "^78^81", "^78a^78b^81^81", "^78a^81^81"],
    expected: {
      0: expected("", ["78"], "open"),
      1: expected("", ["81"], "close"),
      2: expected("", ["78", "81"], ""),
      3: expected("", ["78", "78", "81", "81"], "ab"),
      4: expected("", ["81"], "a", { annotations: [{ code: "78:81", text: "a" }] })
    }
  },
  {
    // Pause boundaries: word-adjacent strings use a CSS gap, punctuation or
    // line edges use a zero-width boundary; a pause-only line has a neutral
    // visible fallback and never vanishes.
    id: "pause-boundaries",
    covers: ["50", "4F"],
    texts: ["^50。", "We are^50a team.", "말하면^50협력", "^4F！", "^4F"],
    expected: {
      0: expected("", [], "。", { pauses: [{ code: "50", variant: "zero" }] }),
      1: expected("", [], "We area team.", { pauses: [{ code: "50", variant: "gap" }] }),
      2: expected("", [], "말하면협력", { pauses: [{ code: "50", variant: "gap" }] }),
      3: expected("", [], "！", { pauses: [{ code: "4F", variant: "zero" }] }),
      4: expected("", [], "", { pauses: [{ code: "4F", variant: "only" }] })
    }
  },
  {
    id: "pause-only",
    covers: ["50"],
    texts: ["^50", "^50", "^50", "^50", "^50"],
    expected: {
      0: expected("", [], "", { pauses: [{ code: "50", variant: "only" }] }),
      1: expected("", [], "", { pauses: [{ code: "50", variant: "only" }] }),
      2: expected("", [], "", { pauses: [{ code: "50", variant: "only" }] }),
      3: expected("", [], "", { pauses: [{ code: "50", variant: "only" }] }),
      4: expected("", [], "", { pauses: [{ code: "50", variant: "only" }] })
    }
  },
  {
    // Controls surrounding ruby, adjacent and repeated controls.
    id: "controls-around-ruby",
    covers: ["78", "81", "8D", "8E", "50", "1B", "52"],
    texts: [
      "^78^8D蒼穹^8E~あおぞらのはてまでひろがるひかり~^81",
      "^8D蒼^8E~あお ~^50^8D穹^8E~そら~",
      "^1B^52^50。^52",
      "甲^50^50乙",
      "^78a^81^78b^81"
    ],
    expected: {
      0: expected("", [], "蒼穹", {
        rubies: [["蒼穹", "あおぞらのはてまでひろがるひかり"]],
        annotations: [{ code: "78:81", text: "蒼穹" }]
      }),
      1: expected("", [], "蒼穹", {
        pauses: [{ code: "50", variant: "gap" }],
        rubies: [["蒼", "あお "], ["穹", "そら"]]
      }),
      2: expected("", ["1B", "52", "52"], "。", { pauses: [{ code: "50", variant: "zero" }] }),
      3: expected("", [], "甲乙", { pauses: [{ code: "50", variant: "gap" }, { code: "50", variant: "gap" }] }),
      4: expected("", [], "ab", { annotations: [{ code: "78:81", text: "a" }, { code: "78:81", text: "b" }] })
    }
  },
  {
    // Wrapper structure is verified but its semantics/style remain unknown:
    // both delimiters stay visible markers in every slot.
    id: "wrapper-markers",
    covers: ["83", "8C"],
    texts: ["^83その先へ进むな！^8C", "^83Stand where you are!^8C", "^83거기 더 가지 마!^8C", "^83别再往前走了！^8C", "^83莫再向前行！^8C"],
    expected: {
      0: expected("", ["83", "8C"], "その先へ进むな！"),
      1: expected("", ["83", "8C"], "Stand where you are!"),
      2: expected("", ["83", "8C"], "거기 더 가지 마!"),
      3: expected("", ["83", "8C"], "别再往前走了！"),
      4: expected("", ["83", "8C"], "莫再向前行！")
    }
  },
  {
    // Missing translation: the English slot is empty.
    id: "missing-translation",
    covers: [],
    texts: ["あの灯りが見える…  ", "", "", "", ""],
    expected: { 0: expected("", [], "あの灯りが見える…  ") }
  },
  {
    // Malformed ruby: the open code stays a marker, the text is kept.
    id: "malformed-ruby",
    covers: ["8D"],
    texts: ["^8Dbase", "", "", "", ""],
    expected: { 0: expected("", ["8D"], "base") }
  }
];

const FIXTURES = controlLines.concat(fidelityLines);

// Fixture slots that carry text, with their expected rendering.
function slots(fixture) {
  const out = [];
  for (let l = 0; l < LANGUAGES.length; l++) {
    if (!fixture.texts[l]) continue;
    out.push({ language: l, raw: fixture.texts[l], expected: fixture.expected[l] });
  }
  return out;
}

module.exports = { LANGUAGES, CONTROL_CODES, RUBY_CODES, ALL_CODES, FIXTURES, slots, UI_GLYPH_CODES };
