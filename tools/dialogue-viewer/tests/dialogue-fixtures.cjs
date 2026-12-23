/* Shared representative dialogue lines for the cross-mode regression matrix.

   Every viewer mode must present the same source line the same way. The
   control lines are synthetic but use the corpus' exact syntax - "^" plus two
   hex digits - one line per code known in the corpus, in all five language
   slots. The fidelity lines are short verbatim excerpts from the user's own
   container (test data only), chosen for the cases that have historically
   broken: unusual readings, emphasis dots, long bases and readings, multiline
   text, alternative readings and missing translations. */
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

const LANGUAGES = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];

// One line per control code: the marker in every language slot, with text on
// both sides so its position inside the line is visible too.
const controlLines = CONTROL_CODES.map(code => {
  const raw = "甲^" + code + "乙";
  const expected = { codes: [code], rubies: [], plain: "甲乙" };
  return {
    id: "control-" + code,
    covers: [code],
    texts: [raw, raw, raw, raw, raw],
    expected: { 0: expected, 1: expected, 2: expected, 3: expected, 4: expected }
  };
});

// A real line: [texts per language] and the expected rendering per language.
const fidelityLines = [
  {
    // MASTER's example: a reading three times the base length. Permanent.
    id: "master-wagatsuma",
    covers: ["8D", "8E"],
    texts: ["^8D我が妻よ^8E~わたしのたいせつなきみ~……", "My beloved...", "나의 소중한 부인이여…", "", ""],
    expected: {
      0: { codes: [], rubies: [["我が妻よ", "わたしのたいせつなきみ"]], plain: "我が妻よ……" },
      1: { codes: [], rubies: [], plain: "My beloved..." },
      2: { codes: [], rubies: [], plain: "나의 소중한 부인이여…" }
    }
  },
  {
    // Unusual reading plus a pause code and a literal newline.
    id: "unusual-muko",
    covers: ["8D", "8E", "50"],
    texts: ["江戸の平穏が乱れ、^8D無辜^8E~むこ~の民草が死ぬ。\nそれは良くない^50だったな、伊織。", "", "", "不能眼看着江户失去安宁，百姓无辜丧命\n^4F你是这么说的吧，伊织？", ""],
    expected: {
      0: { codes: ["50"], rubies: [["無辜", "むこ"]], plain: "江戸の平穏が乱れ、無辜の民草が死ぬ。\nそれは良くないだったな、伊織。" },
      3: { codes: ["4F"], rubies: [], plain: "不能眼看着江户失去安宁，百姓无辜丧命\n你是这么说的吧，伊织？" }
    }
  },
  {
    // Dot-separated reading over a one-character base (11:1 width ratio).
    id: "dot-separated-asahi",
    covers: ["8D", "8E", "50"],
    texts: ["『^8D旭^8E~オン・アロリキヤ~^50", "", "", "“^8D旭^8E~On Arorikya~^4F", "「^8D旭^8E~On Arorikya~^4F"],
    expected: {
      0: { codes: ["50"], rubies: [["旭", "オン・アロリキヤ"]], plain: "『旭" },
      3: { codes: ["4F"], rubies: [["旭", "On Arorikya"]], plain: "“旭" },
      4: { codes: ["4F"], rubies: [["旭", "On Arorikya"]], plain: "「旭" }
    }
  },
  {
    // Longest base and reading: latin base, kana reading with wide spaces,
    // a newline and two ruby spans in one line.
    id: "long-base-reading",
    covers: ["8D", "8E", "50"],
    texts: ["^8DMina ord kommer att vara ditt blod^8E~地は盾に　　　　風は鎧に　　　　空は刃に~\n^50^8DFörstärkning^8E~強化~！", "", "", "", ""],
    expected: {
      0: {
        codes: ["50"],
        rubies: [["Mina ord kommer att vara ditt blod", "地は盾に　　　　風は鎧に　　　　空は刃に"], ["Förstärkning", "強化"]],
        plain: "Mina ord kommer att vara ditt blod\nFörstärkning！"
      }
    }
  },
  {
    // Emphasis dots: a reading made only of the emphasis mark.
    id: "emphasis-dots",
    covers: ["8D", "8E"],
    texts: ["^8Dソ^8E~・~^8Dレ^8E~・~を、水の鞘から抜くな。", "", "", "", ""],
    expected: {
      0: { codes: [], rubies: [["ソ", "・"], ["レ", "・"]], plain: "ソレを、水の鞘から抜くな。" }
    }
  },
  {
    // The same base with two different readings in the corpus.
    id: "alternative-reading-shu",
    covers: ["8D", "8E"],
    texts: ["ひどく大がかりな^8D呪^8E~しゅ~だ。", "", "", "", ""],
    expected: { 0: { codes: [], rubies: [["呪", "しゅ"]], plain: "ひどく大がかりな呪だ。" } }
  },
  {
    id: "alternative-reading-majina",
    covers: ["8D", "8E"],
    texts: ["ではその力、\n^8D呪^8E~まじな~いの類いではなく……", "", "", "", ""],
    expected: { 0: { codes: [], rubies: [["呪", "まじな"]], plain: "ではその力、\n呪いの類いではなく……" } }
  },
  {
    // Mixed unknown wrappers around a pause, as in 20077/1465.
    id: "mixed-controls",
    covers: ["83", "1B", "50", "8C"],
    texts: ["^83^1B^50!^8C", "", "", "", ""],
    expected: { 0: { codes: ["83", "1B", "50", "8C"], rubies: [], plain: "!" } }
  },
  {
    // Punctuation and ellipsis markers.
    id: "ellipsis-markers",
    covers: ["1C", "52"],
    texts: ["^1C..?", "", "^52?", "", ""],
    expected: {
      0: { codes: ["1C"], rubies: [], plain: "..?" },
      2: { codes: ["52"], rubies: [], plain: "?" }
    }
  },
  {
    // Missing translation: the English slot is empty.
    id: "missing-translation",
    covers: [],
    texts: ["よっ、ほっ……", "", "", "", ""],
    expected: { 0: { codes: [], rubies: [], plain: "よっ、ほっ……" } }
  },
  {
    // Malformed ruby: the open code stays a marker, the text is kept.
    id: "malformed-ruby",
    covers: ["8D"],
    texts: ["^8Dbase", "", "", "", ""],
    expected: { 0: { codes: ["8D"], rubies: [], plain: "base" } }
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

module.exports = { LANGUAGES, CONTROL_CODES, RUBY_CODES, ALL_CODES, FIXTURES, slots };