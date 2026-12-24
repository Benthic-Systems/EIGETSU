const { test } = require("node:test");
const assert = require("node:assert/strict");
const format = require("../text-format.js");

const kinds = (document, kind) => document.segments.filter(segment => segment.kind === kind);
const roundTrip = document => assert.equal(format.reconstruct(document), document.raw);

test("the registry names only verified structure", () => {
  assert.equal(format.codeInfo("8D").name, "ruby-open");
  assert.equal(format.codeInfo("8E").grade, "Verified");
  // A strongly supported meaning is documented but never applied as a name.
  assert.equal(format.codeInfo("50").name, null);
  assert.equal(format.codeInfo("50").grade, "Strongly supported");
  assert.equal(format.codeInfo("4F").family, "pause");
  // An undocumented code is Unknown with no family.
  assert.equal(format.codeInfo("EE").family, null);
  assert.equal(format.codeInfo("EE").grade, "Unknown");
  assert.equal(format.codeInfo("ee").grade, "Unknown");
});

test("segments tile the raw string exactly", () => {
  const raw = "^83^1B^50^8D鬼事^8E~おにごと~！^8C\n^17[s0]%s^ZZ^5^";
  const document = format.parseText(raw);
  assert.equal(document.raw, raw);
  roundTrip(document);
  // Offsets are contiguous and cover the whole string.
  let at = 0;
  for (const segment of document.segments) {
    assert.equal(segment.start, at);
    assert.ok(segment.end > segment.start);
    at = segment.end;
  }
  assert.equal(at, raw.length);
});

test("ruby spans carry base, reading, offsets and raw source", () => {
  const raw = "前^8D鬼事^8E~おにごと~後";
  const document = format.parseText(raw);
  const ruby = document.ruby;
  assert.equal(ruby.length, 1);
  assert.equal(ruby[0].base, "鬼事");
  assert.equal(ruby[0].reading, "おにごと");
  assert.equal(raw.slice(ruby[0].start, ruby[0].end), "^8D鬼事^8E~おにごと~");
  assert.equal(raw.slice(ruby[0].baseStart, ruby[0].baseEnd), "鬼事");
  assert.equal(raw.slice(ruby[0].readingStart, ruby[0].readingEnd), "おにごと");
  assert.equal(document.commands.length, 0); // both delimiters are consumed by the span
  roundTrip(document);
});

test("deliberate and unusual readings are preserved exactly", () => {
  // The reading is part of the dialogue: it is never normalized or corrected,
  // even when it looks unusual. 無辜 really is read むこ (innocent).
  const cases = [
    ["^8D無辜^8E~むこ~", ["無辜"], ["むこ"]],
    ["^8D愛豚^8E~ピグレット~", ["愛豚"], ["ピグレット"]],
    ["^8D願いし者^8E~マスター~", ["願いし者"], ["マスター"]],
    ["^8D日本^8E~Zipangu~", ["日本"], ["Zipangu"]],
    ["^8D重町、重町^8E~ちょうじょうちょうじょう~", ["重町、重町"], ["ちょうじょうちょうじょう"]],
    ["^8Dソ^8E~・~^8Dレ^8E~・~", ["ソ", "レ"], ["・", "・"]]
  ];
  for (const [raw, bases, readings] of cases) {
    const document = format.parseText(raw);
    assert.deepEqual(document.ruby.map(span => span.base), bases, raw);
    assert.deepEqual(document.ruby.map(span => span.reading), readings, raw);
    assert.equal(format.reconstruct(document), raw);
    // The reading survives every readable policy that keeps it.
    for (const reading of readings) {
      if (reading === "・") continue;
      assert.ok(format.readable(document, "reading").includes(reading), raw);
    }
  }
});
test("synthetic long-reading furigana and control examples are preserved", () => {
  // A synthetic long reading over a short base: never substitute a
  // conventional kanji reading.
  const gloss = format.parseText("^8D蒼穹^8E~あおぞらのはてまでひろがるひかり~……");
  assert.deepEqual(gloss.ruby.map(span => [span.base, span.reading]), [["蒼穹", "あおぞらのはてまでひろがるひかり"]]);
  assert.equal(format.readable(gloss, "base"), "蒼穹……");
  assert.equal(format.readable(gloss, "reading"), "あおぞらのはてまでひろがるひかり……");
  assert.equal(format.reconstruct(gloss), "^8D蒼穹^8E~あおぞらのはてまでひろがるひかり~……");
  // Synthetic controls keep their exact raw source as unnamed markers.
  for (const raw of ["^50ごめん。", "^78Step back! Please!^81", "^78Captain! CAPTAIN!!^81", "^83待て！^8C", "^83...Wait!^8C"]) {
    const document = format.parseText(raw);
    assert.equal(format.reconstruct(document), raw);
    assert.ok(document.commands.length > 0, raw);
    assert.ok(document.commands.every(command => command.name === null), raw);
  }
});
test("adjacent ruby spans stay separate and sequential", () => {
  const document = format.parseText("^8D苍^8E~・~^8D穹^8E~・~");
  assert.equal(document.ruby.length, 2);
  assert.deepEqual(document.ruby.map(span => span.base), ["苍", "穹"]);
  assert.deepEqual(document.ruby.map(span => span.reading), ["・", "・"]);
  assert.equal(kinds(document, "ruby").length, 2);
  assert.equal(kinds(document, "text").length, 0);
  roundTrip(document);
});

test("an empty reading is kept as ruby without annotation", () => {
  const document = format.parseText("^8Dbase^8E~~");
  assert.equal(document.ruby.length, 1);
  assert.equal(document.ruby[0].reading, "");
  roundTrip(document);
});

test("malformed ruby falls back to markers and never swallows text", () => {
  const cases = [
    "^8Dbase",                  // no close
    "^8Dbase^8E~reading",        // no closing tilde
    "^8E~orphan~",              // stray close
    "^8D^8Dx^8E~y~",            // nested open
    "^8Dbase^8E~re^50ad~",      // code inside the reading
    "^8Dba~se^8E~reading~",     // tilde inside the base
    "^8Dbase^8E~read\n~"        // newline inside the reading
  ];
  for (const raw of cases) {
    const document = format.parseText(raw);
    roundTrip(document);
    // Every caret outside a matched ruby span survives as a command marker.
    const rubyRanges = document.ruby.map(span => [span.start, span.end]);
    const outside = [...raw.matchAll(/\^[0-9A-Fa-f]{2}/g)]
      .filter(match => !rubyRanges.some(([start, end]) => match.index >= start && match.index < end))
      .map(match => match[0]).join("");
    const markers = document.segments.filter(segment => segment.kind === "command").map(segment => segment.raw).join("");
    assert.equal(markers, outside, raw);
    // No ruby span may start without a complete grammar match.
    for (const span of document.ruby) assert.ok(raw.startsWith("^8D", span.start) && raw[span.end - 1] === "~");
  }
});

test("a caret that is not a two-digit code stays literal text", () => {
  for (const raw of ["^ZZ", "^5", "trailing^", "^^50", "^ 50"]) {
    const document = format.parseText(raw);
    roundTrip(document);
    for (const command of document.commands) assert.match(command.raw, /^\^[0-9A-Fa-f]{2}$/);
  }
  assert.equal(format.parseText("^ZZ").commands.length, 0);
  assert.equal(format.parseText("^^50").commands.length, 1);
});

test("unknown commands are preserved with their code", () => {
  const document = format.parseText("a^50b^83c^8Cd^EEe");
  assert.deepEqual(document.commands.map(command => command.code), ["50", "83", "8C", "EE"]);
  assert.equal(document.commands[0].name, null);
  assert.equal(document.commands[3].grade, "Unknown");
  assert.equal(format.readable(document, "base"), "abcde");
  assert.equal(format.readable(document, "annotated"), "a⟨^50⟩b⟨^83⟩c⟨^8C⟩d⟨^EE⟩e");
});

test("message placeholders are segments, not controls", () => {
  const document = format.parseText("獲得^17[s0]%s と [s10] と [x] %d");
  const placeholders = kinds(document, "placeholder");
  assert.deepEqual(placeholders.map(segment => segment.raw), ["[s0]", "%s", "[s10]"]);
  assert.equal(placeholders[0].index, 0);
  assert.equal(placeholders[2].index, 10);
  assert.equal(document.commands.length, 1);
  roundTrip(document);
});

test("readable policies render the ruby and omit controls", () => {
  const raw = "前^8D鬼事^8E~おにごと~^50後";
  assert.equal(format.readable(raw, "base"), "前鬼事後");
  assert.equal(format.readable(raw, "reading"), "前おにごと後");
  assert.equal(format.readable(raw, "base-reading"), "前鬼事 (おにごと)後");
  assert.equal(format.readable(raw), "前鬼事後");
});

test("search keys combine the base text of every language", () => {
  const key = format.searchKey(["^8D鬼事^8E~おにごと~^50", "demon business"]);
  assert.match(key, /鬼事/);
  assert.match(key, /demon business/);
  // The ruby reading and the control are not part of the interpreted key.
  assert.doesNotMatch(key, /おにごと/);
  assert.doesNotMatch(key, /\^/);
  assert.equal(format.searchKey([]), "");
  assert.equal(format.searchKey(["", ""]), "");
});

test("a placeholder index of any length is one segment", () => {
  const document = format.parseText("a[s1234567890]b %s");
  assert.deepEqual(document.segments.filter(segment => segment.kind === "placeholder").map(segment => segment.raw), ["[s1234567890]", "%s"]);
  roundTrip(document);
});
test("control summaries count every code and keep unnamed ones", () => {
  const summary = format.controlSummary("^50^50^8Dx^8E~y~^EE");
  assert.deepEqual(summary.codes, { "50": 2, "EE": 1 });
  assert.deepEqual(summary.unnamed, { "50": 2, "EE": 1 });
});

test("multilingual, multiline and very long strings survive", () => {
  const samples = [
    "川沿い^8D灯り^8E~あかり~は、今夜も^50消えない。",
    "^8D소원을 비는 자^8E~마스터~^50",
    "^8D祈愿者^8E~御主~^4F",
    "^78Lanterns of the East^81",
    "line one\nline two^50\nline three",
    "長".repeat(10000) + "^8D" + "x".repeat(5000) + "^8E~" + "y".repeat(5000) + "~end"
  ];
  for (const raw of samples) {
    const document = format.parseText(raw);
    assert.equal(document.raw, raw);
    roundTrip(document);
  }
});

test("round-trip holds for arbitrary caret-heavy input", () => {
  // Deterministic fuzz: every produced string must reconstruct exactly and
  // parsing must never throw.
  const alphabet = ["^", "8", "D", "E", "5", "0", "F", "~", "\n", "[", "s", "1", "]", "%", "字", "a", " "];
  let seed = 12345;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let round = 0; round < 500; round++) {
    let raw = "";
    const length = Math.floor(random() * 60);
    for (let i = 0; i < length; i++) raw += alphabet[Math.floor(random() * alphabet.length)];
    const document = format.parseText(raw);
    assert.equal(format.reconstruct(document), raw);
  }
});

test("presentation roles are explicit and separate from names", () => {
  assert.equal(format.presentationOf("8D"), "ruby");
  assert.equal(format.presentationOf("50"), "pause");
  assert.equal(format.presentationOf("4F"), "pause");
  assert.equal(format.presentationOf("78"), "annotation");
  assert.equal(format.presentationOf("81"), "annotation");
  assert.equal(format.presentationOf("A8"), "ui-glyph");
  assert.equal(format.presentationOf("83"), "marker");
  assert.equal(format.presentationOf("52"), "marker");
  assert.equal(format.presentationOf("EE"), "marker");
  // Names stay reserved for Verified ruby delimiters.
  assert.equal(format.codeInfo("50").name, null);
  assert.equal(format.codeInfo("78").name, null);
});

test("pause boundaries adapt to context without inserting characters", () => {
  const cases = [
    ["^50", { betweenWords: false, only: true }, "", ""],
    ["^50。", { betweenWords: false, only: false }, "。", "。", /\^/],
    ["^50ごめん。", { betweenWords: false, only: false }, "ごめん。", "ごめん。", /\^/],
    ["We are^50a team.", { betweenWords: true, only: false }, "We area team.", "We are a team.", /\^/],
    ["すべてを^50等しく", { betweenWords: true, only: false }, "すべてを等しく", "すべてを 等しく", /\^/],
    ["^83^1B^50?^8C", { betweenWords: false, only: false }, "?", "⟨^83⟩⟨^1B⟩?⟨^8C⟩", null],
    ["^50^8D由井^8E~ゆい ~", { betweenWords: false, only: false }, "由井", "由井 (ゆい )", /\^/]
  ];
  for (const [raw, flags, base, copy, noCaret] of cases) {
    const document = format.parseText(raw);
    const pause = document.commands.find(command => command.code === "50" || command.code === "4F");
    assert.ok(pause, raw);
    assert.equal(pause.presentation, "pause", raw);
    assert.deepEqual(pause.pause, flags, raw);
    assert.equal(document.pauseOnly, flags.only, raw);
    assert.equal(format.readable(document, "base"), base, raw);
    assert.equal(format.readable(document, "copy"), copy, raw);
    if (noCaret) assert.doesNotMatch(format.readable(document, "copy"), noCaret, raw);
    assert.equal(format.reconstruct(document), raw);
  }
  // copy keeps unknown markers and never invents ellipses or spaces where a
  // pause sits before punctuation or a line edge.
  assert.equal(format.readable("^4F！", "copy"), "！");
  assert.equal(format.readable("A^50\nB", "copy"), "A\nB");
});

test("balanced annotation pairs are neutral spans; malformed input stays markers", () => {
  const raw = "A^78exactly^81B ^78 two ^81C ^78line one\nline two^81D";
  const document = format.parseText(raw);
  const annotations = document.commands.filter(command => command.presentation === "annotation");
  assert.equal(annotations.filter(command => command.annotationRole === "open").length, 3);
  assert.equal(annotations.filter(command => command.annotationRole === "close").length, 3);
  assert.equal(format.readable(document, "base"), "AexactlyB  two C line one\nline twoD");
  assert.equal(format.readable(document, "copy"), "AexactlyB  two C line one\nline twoD");
  assert.equal(format.reconstruct(document), raw);
  // Empty, nested, stray and unclosed delimiters are markers in copy and
  // never swallow surrounding text.
  for (const bad of ["^78open", "close^81", "^78^81", "^78a^78b^81^81"]) {
    const badDocument = format.parseText(bad);
    assert.equal(format.reconstruct(badDocument), bad);
    assert.equal(badDocument.commands.some(command => command.annotationRole), false, bad);
    assert.match(format.readable(badDocument, "copy"), /⟨\^(?:78|81)⟩/, bad);
    assert.doesNotMatch(format.readable(badDocument, "base"), /\^/, bad);
  }
  // A balanced pair followed by a stray close keeps the pair and the stray
  // close stays an inspectable marker.
  const mixed = format.parseText("^78a^81^81");
  assert.equal(format.readable(mixed, "copy"), "a⟨^81⟩");
  assert.equal(format.reconstruct(mixed), "^78a^81^81");
});

test("copy readable keeps unknown and UI markers separate from raw", () => {
  const raw = "^78Note^81: We are^50a team. ^52。 ^83止まれ！^8C ^A8";
  const document = format.parseText(raw);
  assert.equal(format.reconstruct(document), raw);
  assert.equal(format.readable(document, "copy"), "Note: We are a team. ⟨^52⟩。 ⟨^83⟩止まれ！⟨^8C⟩ ⟨^A8⟩");
  assert.equal(format.readable(document, "base"), "Note: We area team. 。 止まれ！ ");
  assert.equal(format.readable(document, "annotated"), "⟨^78⟩Note⟨^81⟩: We are⟨^50⟩a team. ⟨^52⟩。 ⟨^83⟩止まれ！⟨^8C⟩ ⟨^A8⟩");
});

test("search keys index both compact and word-spaced pause forms", () => {
  const key = format.searchKey(["We are^50a team.", "すべてを^50等しく", "^4F！"]);
  assert.match(key, /we area team\./);
  assert.match(key, /we are a team\./);
  assert.match(key, /すべてを等しく/);
  assert.match(key, /すべてを 等しく/);
  assert.match(key, /!/);
  assert.doesNotMatch(key, /\^/);
});