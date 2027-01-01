# Dialogue Workbench

A local-first workbench for bilingual dialogue exports. On the EIGETSU website it is published at [`/research/tools/dialogue-workbench/`](../../website/research/tools/dialogue-workbench/) under Research > Development Tools; [`/dialogue/archive.html`](../../website/dialogue/archive.html) is a permanent redirect to that address. For local development, open [index.html](index.html) in a modern browser to explore the fictional sample collection. No build or network connection is needed.

## Using the workbench

1. Select **Import files** and choose one or more JSON, CSV or TSV exports.
2. Review the line counts and language coverage. Use **Replace collection** for a new corpus or **Merge by line ID** to add to an imported collection.
3. Browse by chapter, scene and speaker. Search English, Japanese, IDs or scene metadata. The **/** key focuses search.
4. Switch between parallel, English and Japanese views. The language coverage filter identifies lines missing either language.
5. Use **Export collection** to save the current normalized data as JSON. **Restore sample** removes the imported collection from local browser storage after confirmation.

Files are read locally. The workbench attempts to save the active collection in IndexedDB (`eigetsu-dialogue-archive`) on the current browser origin; moving from the legacy path to `/research/tools/dialogue-workbench/` keeps the same origin so saved collections survive. Storage availability for local files varies by browser. If saving fails, the workbench remains usable for the session and offers JSON export. Opening the workbench from a different origin can show a different saved collection.

## Import format

Each record needs a globally unique string ID and at least one of **ja** or **en**. The remaining fields are optional. IDs are case sensitive. Strings are shown as plain text, including line breaks and script control tags.

~~~json
{
  "version": 1,
  "entries": [
    {
      "id": "example/river/001",
      "chapter": "Chapter 1",
      "scene": "River crossing",
      "speaker": "Traveler",
      "order": 1,
      "ja": "静かな川だね。",
      "en": "What a quiet river.",
      "source": "example-script"
    }
  ]
}
~~~

JSON may also be an array of records or an object with a **lines** array. CSV and TSV use a header row with the same field names. Common aliases such as **jp**, **original**, **english**, **translation**, **line_id** and **sequence** are accepted.

~~~csv
id,chapter,scene,speaker,order,ja,en
example/river/001,Chapter 1,River crossing,Traveler,1,静かな川だね。,What a quiet river.
~~~

Separate Japanese and English exports can be selected together when they share IDs. Matching records are combined. Conflicting nonempty fields stop the import so the source data can be corrected. Namespace IDs with the scene or source identifier when IDs repeat across files.

The importer recognizes UTF-8, BOM-marked UTF-16 and Shift JIS. Select an encoding explicitly if auto-detection gives the wrong result. CSV and TSV support quoted fields and embedded line breaks.

When every record has an integer **order**, the workbench sorts by that value. Otherwise it preserves input order. This order reflects the supplied export and does not establish a canonical story route.

## Game data and integration

The workbench does not contain game dialogue or decode native game files. Its sample is original fictional text. To browse the full game, supply a permitted export or use the Fate/Samurai Remnant importer below. Preserve stable source IDs and any verified scene, speaker and ordering information when converting.

The viewer is independent of the asset viewer and website. The parsing, validation, merging and indexing functions are in **core.js** and can also be used by a future integration. Keep proprietary game files and extracted scripts out of the repository. Importing a collection into the workbench grants no permission to redistribute game-derived text; collections stay local in the browser and are never uploaded. The local-data directory and *.local.* files are ignored here for that purpose.

## Fate/Samurai Remnant importer

The PC text lives in an **ARCH** container in the game's movie/content folder (on the verified install, `ebc8c781\170b1e1e.bin`, about 210 MB). The importer finds it by signature, so a renamed file after a game update still works:

~~~powershell
node tools/dialogue-viewer/importers/fatesr/import.cjs --game-dir "E:\SteamLibrary\steamapps\common\FateSamuraiRemnant"
~~~

Or point at one file and choose the output:

~~~powershell
node tools/dialogue-viewer/importers/fatesr/import.cjs --arch "…\ebc8c781\170b1e1e.bin" --out collection.json --report report.json --meta lines.jsonl
~~~

Without `--out`, the collection, a lossless metadata sidecar and a coverage report are written to `local-data/`, which is ignored by Git. Open `index.html` and import the collection through **Import files**; it is already in the viewer format.

### Verified container and table layout

- `ARCH` + u32 version 1. The index offset is the u32 at 0x18 and the entry count the u32 at 0x14. The index holds 32-byte entries: u64 resource hash, u64 reserved, u64 size, u64 offset. Every entry was bounds-checked and the index ends exactly at the end of the file.
- A text resource is `[u32 count][u32 string bytes][u32 field8][u32 field12]`, then `count` records of R bytes, then a string area of exactly "string bytes" holding exactly `count` NUL-terminated UTF-8 strings. `R = (size - 16 - string bytes) / count` is a multiple of 4 (4 to 24 observed).
- Every text record holds one u32 that is a self-relative pointer to its own string: `record address + field address + value = string address`. The pointer field is word 0 in 426 of 437 tables, word 1 in ten 24-byte-record tables and word 2 in one 16-byte-record table. The importer detects the pointer by testing it against every record, so it never assumes a fixed position.
- Consecutive text resources with the same count occupy the five language slots of one message set: Japanese, English, Korean, Simplified Chinese, Traditional Chinese. Fifteen groups are byte-identical copies (identifier lists or all-empty tables) rather than translations. A run that is a multiple of five is split into five-member sets (one observed ten-member run was two sets).

### Filtering rules and final counts

The collection keeps lines from five-member groups that are not identifier lists, with Japanese or English text after trimming and not a bare-number placeholder (\`0\` fills many empty slots; those rows stay in the metadata). Identifier lists (TEV, BT, ADV, MV, CH, SP, NR, SIV*, SCV, STRTG...) are recognized when at least 80% of non-empty, non-`0` strings match an ID shape; they stay in the metadata sidecar only. The browser view keeps lines with text in any language, so it shows 8 more on the verified install.

Final counts on the verified install: 437 text tables, 97 groups (85 five-member, 12 singleton), 92,484 lines in five-member groups, and **31,595 collection entries** (browser view 31,603, which keeps lines with text in any language). The reconciliation is 92,484 - 25,355 both-empty - 2 whitespace-only - 19,421 (TEV/BT/ADV/SIV/MV/CH/SP/NR identifier-list groups) - 10,005 (SCV) - 915 (STRTG) - 5,191 bare-number placeholders = 31,595. Of those, 21,951 carry an identifier; the CLI report and the browser worker agree exactly on that number.

### Alignment evidence

Counts being equal is not the evidence by itself. For all 92,484 lines in five-member groups on the verified install, every record word outside the pointer field (including the shared 32-bit identifier and the u16 columns) is identical across all five language variants. Translated text also sits at the same index as its source: English is non-empty where Japanese is empty in 1 of 92,484 positions, untranslated lines are empty English placeholders (7,725), and spot checks show matching translations at the same row ("じゃあね！" / "Bye!").

### What the fields are

- **Verified:** the layouts above; the self-relative string pointer in all 437 tables; the five members of a group being parallel line by line (all 92,484 lines agree outside the pointer field); and the identity of the shared 32-bit word. It is the Koei Tecmo name hash of a per-line ID from a companion list: `h = sum(signedByte · 31^(position+1)) mod 2^32`, no finalization. The algorithm is validated against the published example `bgm001` → `0x74D17869`. `ADV001_001` matches all 195 rows of the 195-line group; `TEV00_00_000` matches 12,548 of the 12,598 rows that have an ID (the other 402 list rows hold `0`); where it disagrees, the hash names a different TEV ID than the list position, so the list order is not authoritative.
- **Strongly supported:** member order (Japanese, English, Korean, Simplified Chinese, Traditional Chinese) from script evidence; empty strings as untranslated placeholders; the TEV/BT/ADV companion lists belonging to their dialogue groups. For the 13,000-line pair this is corroborated independently: Descents of the hash-attached TEV IDs coincide with `w4.lo` decreases in 442 of 467 cases (94.6%, against a 4.0% baseline).
- **Hypothesis:** the u16 columns are context identifiers (speaker, scene) and a voice offset or timing; the ID prefixes (TEV, BT, ADV, MV, CH, SP, NR, SIV...) name event families whose meanings are undocumented.
- **Unresolved:** speaker, chapter, scene, dialogue sequence and voice references; the meaning of field8/field12 and of the u16 columns; the exact meaning of each ID prefix. Most groups have no companion ID list in this container, so their hashes carry no recovered label.

Two u16 columns have a documented status:

- `w4.lo` (word 4 low u16 of 24-byte records) is a **per-ID index, meaning unknown**. On adjacent rows it changes with the attached ID (there is no case where the ID changed and `w4.lo` did not), and it is identical in all five languages - which argues against a per-language voice reference. It is not strictly one-to-one with IDs: 39 TEV IDs appear with more than one `w4.lo` value (34 with two, 3 with three, 2 with five), against 11,721 distinct values. Message, voice and timing identifiers cannot be told apart without audio data, which this install does not contain.
- `w0.hi` is a **grouping/category index, not a verified chapter**. It has 12 values and changes 583 times, and 455 of those changes coincide with a TEV major-prefix change (about 27 expected by chance). It is neither contiguous nor monotonic (285 decreases, ranges interleaved across prefixes), so the "chapter" reading is unsupported.

The importer attaches the matched identifier to each line in the metadata sidecar (`event`): 21,951 collection lines carry one. The sidecar also lists identifier-list rows and empty rows that reference identifiers, so its own total is larger (26,239 lines, 25,305 distinct identifier strings in the container).

### Browser viewer

`fatesr.html` reads the user's own installation directly - no extraction or JSON conversion. Drop the whole game folder (or a single `.bin`), or use Choose game folder: `game-folder.js` walks the folder, identifies ARCH containers by their 32-byte header and confirms the dialogue container by sampling entry headers that exactly match the text-table shape, then hands the container to `fatesr-worker.js`. The worker reads it lazily in 16 MB sliding windows through `File.slice` (the ~210 MB file is never fully loaded), parses tables with the same `arch-core.js` the CLI uses, groups languages and builds search keys. The page renders a variable-height virtualized list (row heights are measured and kept in a Fenwick tree, so only visible rows exist in the DOM), five toggleable language columns side by side, complete line text without clamping, untranslated placeholders and multilingual search. The search box matches text in any language or an event-ID prefix; the sidebar adds resource-group, language-present and chapter filters, coverage, and a sort switch between original resource order and natural event-ID order. The detail dialog always shows the surrounding lines in original order, even during a search. The whole page accepts a dropped folder (it never navigates away), the upload area collapses once a container is loaded, opening the game folder is the primary action, and a single .bin file lives under Advanced source options. Raw identifiers are hidden by default and appear in the expand dialog's technical details (or in rows when Show technical identifiers is on).

The game folder is remembered across refreshes through IndexedDB with the EIGETSU asset viewer's folder lifecycle: only the directory handle and a metadata record (folder name, container path, size, last-modified, revision) are stored - never dialogue text. Access is only queried on startup and requested from a user click; Forget removes the record atomically and leaves a revision tombstone so a stale tab cannot restore it. After a refresh a restore banner reconnects automatically while permission is granted, or asks for one Reconnect click when the browser needs permission renewed; Remember can be turned off, and a moved or updated container is rediscovered or re-saved. Directory handles and permission prompts need Chromium's File System Access API; other browsers load the folder for the session through the standard folder input or drag-and-drop, without persistence - the saved index still reopens the remembered container when the same folder is selected again, without rescanning. A single .bin container is never remembered.

Appearance (System/Light/Dark), language selection, coverage filter and the technical-identifier toggle are saved in localStorage. Dark mode uses the EIGETSU navy palette; Inter and Cormorant Garamond are bundled with their OFL licences.

Chapter groupings are derived from the loaded container itself (the numeric event-ID prefixes, labelled provisional). An optional local association mapping (the Workstream C schema, under Research associations) can add verified chapter labels: only associations marked verified with a label become chapters, strongly supported ones show as candidates, and everything else stays under Unclassified. The mapping is game-derived and is never committed.

`arch-core.test.cjs` checks parser parity between the CLI and the browser core and verifies that opening the container reads only the header and index.

Serve the folder over HTTP (any static server) and open `fatesr.html`; Web Workers do not start from `file://` URLs. `fatesr-worker.test.cjs` runs the real worker source in a VM against synthetic containers (repeated loads, malformed input); `fatesr-viewer.test.cjs` drives the real page script with a DOM stub (worker recreation, stale messages, error handling, normalization, variable-height metrics, five languages, long dialogue, saved preferences, chapter associations); `fatesr-folder.test.cjs` covers the folder record, permission states, revision/tombstone semantics, moved/changed file detection and container discovery with synthetic ARCH fixtures.

Measured baseline (Node 24, same shared code as the worker, verified install): open index 10 ms; parse all 77,121 resources 322 ms; group < 1 ms; build lines and search keys 89 ms; total about 0.43 s. Search: 2 ms (宮本), 3.7 ms (イオリ), 3.8 ms (saber) over the pre-exclusion 67k-line set, so these are conservative. 17 lazy reads totalling 248 MB; JS heap +133 MB. The page reports its own timings and heap size, so browser numbers can be re-measured there.

### Viewer modes

The page groups its tools into three modes that share one loaded container, one result list and one text layer, while each mode keeps its own searches, filters, settings, scroll position and navigation state; the choice is remembered across reloads. All three modes also share one association model: a line belongs to every chapter association it carries (primary first), so the Story outline, the chapter filter, the Reader contents and the Reader scoping always describe the same sets. Cross-mode navigation is explicit: Research rows offer **Read in context** (Reader at that exact entry, in its chapter) and **Open in Story** when an established association exists, and Story rows offer **Read in context** and **Inspect in Research**, which restores the Research session and shows the entry without changing its filters.

- **Story** navigates the derived groupings: verified chapters and strongly supported candidates from a loaded association mapping, the provisional event-ID prefix groups and the unclassified remainder. Selecting a grouping filters the lines, and the heading always states that grouping's evidence level - a provisional group is never presented as a chapter. This is a preliminary foundation; the immersive visual-novel-style interface is a separate design brief.
- **Reader** is the continuous reading document, chapter-scoped: it shows one evidence-graded chapter at a time (verified chapters, candidates, provisional event groups or Unclassified) with previous/next chapter navigation, its own remembered position per chapter, and a chapter-local progress bar. It keeps one primary language (English by default), a translation preference (Automatic, or one explicit language), and translations shown on demand, always or hidden. A source nameplate stands above its paragraph, and an icon at the right of that row opens the translation in place, headed by its language. Its settings bar keeps the reading language, translation mode, text size (15-21px) and measure (58/68/74ch) adjustable while scrolling, and a distraction-free view hides the contents rail. The contents rail mirrors the evidence (verified chapters, candidates, provisional event groups, Unclassified), and the position bar derives the section label, the contents highlight and the chapter-local percentage from one reading line - the line at 35% of the viewport, clamped to the last line at the end. The percentage is reading progress within the chapter, never verified narrative completion (which needs a verified story sequence and is shown separately). Verified speaker labels appear above their lines; nothing is shown when no speaker association is verified. Keys: J/K or arrows step, [ and ] move between chapters, T toggles the line's translation, G shows the contents. Reader rows go through the same variable-height virtual list, so only the visible window is in the DOM.
- **Research** keeps the complete multilingual viewer: the search box, five parallel language columns, language toggles, coverage, resource-group, language and chapter filters, the resource/event sort, technical identifiers, container statistics and the mapping status, plus the association-mapping import and the single-container source option.

### Source nameplates (issue #162)

The local container also carries the game's **source nameplate** - the literal text drawn in the in-game name box - and the viewer shows it in Reader and Research without turning it into a speaker identity. In the verified PC layout the TEV/BT dialogue group is resources **20077-20081** (24-byte rows, six words): record word 2 is the KT name hash of the event id and the low 16 bits of word 3 are a slot into the aligned five-language name tables **21247-21251** (Japanese 21247, English 21248, and so on; 751 slots each). The worker resolves the slot in the selected language column and ships the localized name matrix once; switching the Reader language re-reads the same slot from the aligned column.

A nameplate is **not** the canonical audible speaker. It is source text: a generic or collective label such as a crowd or soldiers, punctuation such as "???", or a repeated display name across several slots is still a valid nameplate and is shown verbatim. The channel is deliberately separate from the optional verified speaker associations, which remain empty unless a verified mapping is loaded.

Resolution fails closed. Slot **0** is an empty name row shared by many narration lines, so it is treated as ambiguous and never labelled; a slot outside the 751-row table, a disagreement between the five parallel language records, or a missing/malformed name or dialogue table disables the label for that line or the whole channel. Rows outside the verified dialogue group receive no nameplate. Research rows show the label as a chip and the detail dialog's Technical details list the table index, slot, event id, profile and evidence codes. The structural mapping was matched against local screenshot observations (15 unique prologue lines); that verification and the real container stay on this machine - no game dialogue or name labels are committed in fixtures, the demo API or the website output.

### Text formatting

Stored lines carry inline control codes (`^` followed by two hex digits). The
shared layer in `text-format.js` parses them without ever changing the raw
string: every segment keeps its exact source and offsets, so the document
reconstructs losslessly. The complete registry - every code with its counts,
structure, evidence grade and language behaviour - is in `docs/CONTROLS.md`.
Story, Reader and Research Rendered share the same interpretation:

- **Ruby** (`^8D base ^8E ~ reading ~`, structure Verified) renders as native
  HTML ruby with no change to the accepted in-flow layout or exact readings.
- **Pause/timing boundaries** (`^50`, `^4F`, Strongly supported; exact engine
  effect unverified) render as an empty CSS gap, never as a character or raw
  chip. The gap is zero-width at line edges and punctuation boundaries, and
  word-adjacent in English/Korean/Japanese/Chinese so adjacent words do not
  fuse; a pause-only line shows a neutral two-bar fallback instead of vanishing.
- **Paired English annotation/emphasis spans** (`^78...^81`, structure
  Verified, annotation role Strongly supported, intended style unverified)
  render as a neutral unstyled span: content, whitespace and newlines are
  preserved and no italic/bold/colour is invented. Unpaired, nested, empty or
  malformed delimiters stay inspectable markers.
- **Every other control** (`^52`, `^51`, wrappers `^83/^84/^8C`, `^1B/^1C`,
  `^17`, inline spans, UI glyph placeholders and unknown glyphs) keeps its
  exact `^XX` text as a focusable, inspectable marker with a role label in its
  accessible name, the registry note in its tooltip and full grade/family/note
  in the detail panel. The 23 UI glyph
  placeholder codes use a distinct solid-border marker class; their button
  identities are not guessed. `^52` is never converted to an ellipsis: English
  localizes it as dots on 90/109 aligned lines, but it is never adjacent to a
  literal ellipsis and its literal meaning is not established.
- **Raw source** is immutable in every mode: Research has Rendered / Raw so the
  exact stored characters (including every `^XX`, whitespace and newline) are
  one click away; Copy Raw is the exact source; Copy Readable is a separate
  serialization (ruby base with reading, word-adjacent pause as a space,
  paired annotation content, unknown/UI controls kept as `⟨^XX⟩` markers so
  nothing is silently dropped).
- **Search** matches the raw key and the interpreted key; the interpreted key
  includes both compact and word-spaced pause variants, so `すべてを等しく`
  and `I am a god` find lines across controls while ruby readings stay
  searchable through the raw text. The line detail lists every control code per
  language with its grade and each ruby base with its reading (an empty reading
  is shown as `(empty reading)`); more than two pairs expand into the complete list.

The layer is mode-independent: Story, Reader and Research Rendered apply the
same interpretation, and the Research Raw toggle never changes stored text.

An annotation sits above its base without resizing it. Native Chromium ruby
alignment stretches base advances to the reading's width (我が妻よ becomes
我 が 妻 よ under a long reading), so each ruby renders as an in-flow
inline-flex column (`flex-direction: column-reverse; align-items: center;
max-width: 100%; vertical-align: bottom`): the base is one `.ruby-base` block
and the reading is an `rt` block above it. Because the reading participates in
normal flow, line boxes include its height and it cannot collide with the
previous line or inline controls. The unit reserves `max(base, reading)` width,
capped at `max-width: 100%`; `rt` uses `white-space: pre-wrap; overflow-wrap:
anywhere; text-align: center`, so long readings wrap inside the unit, trailing
and internal spaces are preserved, and readings never clip or leak into a
neighbouring column. The base keeps `word-break: keep-all; overflow-wrap:
normal` (its inherited `pre-wrap` space handling is untouched), so characters
never split or stretch; a base containing spaces can wrap, and its reading
stays centred over the whole base box. Verified in Brave at 1920, 900 and
480px in Story, Reader and Research: no stretched bases, previous-line or
control overlaps, scroll overflow, or cross-column leakage, with exact
base/reading pairs. The annotation remains real text for assistive
technology; an extremely long unbreakable base (none in the audited corpus)
would overflow because the base intentionally keeps `keep-all` and normal
wrapping.

### Hosted dialogue

The viewer can also read a hosted dataset instead of a local game folder: enter an API base URL (or set `window.EIGETSU_HOSTED_BASE` before the scripts load) and press **Load hosted dialogue**. `hosted-client.js` fetches the manifest and only the declared shards, validates every record and shard size against the manifest, and verifies SHA-256 hashes when SubtleCrypto is available. Requests are anonymous: the client refuses base URLs with credentials, sends no cookies, and sets only the `accept` header and a `no-referrer` policy on each GET.

An optional **Group range** (for example `19436-19440`) streams only the shards covering that group range. The status line reports `N of M shards` and says that search covers the loaded lines only; container-bound mappings are skipped while a load is incomplete, so partial data never produces wrong associations.

The shared reading state (`reading-state.js`, schema `eigetsu-reader-state/1`) records the selected line, mode, filters and real corpus progress per dataset in localStorage so Story, Reader and Research hand off to each other. All three modes save it, and restoring a record restores its mode, enabled languages and position. A local container is a dataset too: its record is keyed by the container file name and size, so the reading position survives a reload of the same game file. It stores navigation metadata only - never dialogue text - and a **Reset reading state** button clears it. `docs/VIEWER-MODES.md` describes the three-mode architecture.

### Website build

The viewer is part of the EIGETSU website at `website/dialogue/`, alongside the asset viewer and image archive - not a separate site. This directory stays the source of truth: edit `fatesr.html`, `styles.css`, `fatesr.css`, `site.css` and the scripts here, then regenerate the website copy from the repository root:

~~~powershell
node tools/dialogue-viewer/build-website.cjs
~~~

The build rewrites the page for the site: the EIGETSU crescent and main navigation replace the standalone brand, the page keeps the landing page's dark identity instead of the saved appearance, and font URLs point at the shared `website/fonts/`. It also generates a static demo API under `website/dialogue/demo-api/` from the fictional sample collection in `demo.js`, so the public preview always shows synthetic, clearly labelled data - never extracted game dialogue. A real hosted dataset is a separate, explicitly approved deployment. `website/dialogue/` is generated - do not edit it by hand. `node tools/dialogue-viewer/build-website.cjs --check` (run by `tests/website.test.cjs`) fails when the committed copy is stale.

### Browser-side extraction

Feasible and read-only. The browser can take the file through a file input or drag-and-drop (or the File System Access API in Chromium) and read it lazily with `File.slice(offset, size)` as an ArrayBuffer: read the 32-byte header, the index at the end, then only the text resources on demand. The container is about 210 MB and the parsed text is a few MB, so the full file never has to be loaded into memory. The ARCH parser is plain byte manipulation with no Node-only calls beyond Buffer, which maps directly onto DataView/Uint8Array, so the same decoding logic can run in the page next to the existing asset viewer.

### Limitations

- The index has no file names. Line IDs are `fatesr/<container>/<resource index>/<line>`.
- Han-only text cannot be assigned to Japanese or either Chinese variant by script alone; language labels are positional for those members.
- Control tags inside lines (for example `^50`) are preserved verbatim in the stored data. Rendering applies only the supported non-lexical interpretations (ruby, pause boundary, paired neutral annotation); every other code remains an inspectable marker and the exact raw source is always available (see Text formatting).
- The browser view keeps every line with text in any language; the CLI collection keeps lines with Japanese or English (the browser shows Japanese and English by default and any of the five can be enabled).
- A game update can change resource positions; re-run the importer and check the report.
- Folder persistence needs Chromium's File System Access API; other browsers load the folder for the session through the standard folder input or drag-and-drop, and a single .bin container is not remembered at all.
- Chapter, scene and speaker associations are optional local mapping files produced by the research workstreams; without one, every line stays under Unclassified.
- Narrow-screen layout, non-Chromium browsers, the real OS folder picker/drop and browser permission renewal still need manual checks; no browser automation is available for them.

## Tests

Run the dependency-free tests from the repository root with Node.js 18 or later.

~~~powershell
node --test tools/dialogue-viewer/tests/*.test.cjs
~~~

The nameplate feature adds three dependency-free files: `nameplate.test.cjs` (the pure resolver against synthetic ARCH tables: language columns, collective/duplicate labels, ambiguous slot 0, out-of-range and cross-language collisions, missing/malformed tables and provenance), `nameplate-worker.test.cjs` (the real worker source in a VM, asserting the per-line array stays aligned after placeholder rows are skipped), and `nameplate-fixtures.cjs` (the shared synthetic archive builder; every label is an invented `NP ...` token).

The real-browser entry drives the actual page in headless Edge/Chrome/Chromium through the asset viewer's CDP harness (no Playwright or network install), injects a synthetic `.bin` as a local File, and checks Research chips, the detail provenance, Reader labels and a live Japanese language switch on both the source page and the parity-built website copy:

~~~powershell
node --test tools/dialogue-viewer/tests/nameplate.browser.mjs
~~~

Set `CHROMIUM_PATH` if the browser is not found automatically; the entry skips cleanly when no supported browser is installed. It serves only loopback and removes its temporary profile.
