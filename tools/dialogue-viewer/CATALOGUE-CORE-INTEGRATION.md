# Catalogue core integration note

`catalogue-core.js` defines schema version 1, deterministic identities, explicit evidence grades, validation, and small projections. `native-catalogue-integration.js` turns the six user-confirmed menu runs into this schema after a local ARCH passes the native parser. The fixture tests use invented labels and carry no game assets or dialogue.

## Identity and evidence

Each identity is the tuple `profile, resource, row, variant, occurrence`. `resource` and `row` identify the physical source location; `variant` and `occurrence` keep route variants and repeated appearances distinct. The encoded ID is deterministic and versioned. Do not replace it with title equality or native group/row numbers.

Every entry, link and observed run has an explicit evidence grade: `unknown`, `conflicting`, `strongly-supported` or `verified`, plus optional locators. Unknown and conflicting facts remain in the catalogue. `nativeGroup` describes the native record. `titleSourceGroup` and `titleRow` describe where a title association came from and stay separate. Equal titles or title coordinates do not merge records.

Only a `verified` run with an explicit `entryIds` sequence creates adjacency edges. Its `observedGroup` must retain one `sourceGroup`. The validator rejects missing members, repeated IDs within a run (represent repeats with distinct occurrence IDs), direct and cyclic contradictions, and unsupported evidence grades. Runs are independent: their endpoints do not imply a bridge or global ordering. No resource, row or group number is used to invent order. Cycle detection is iterative and linear in the validated graph, so long valid runs do not depend on call-stack depth.

The schema accepts at most 1,000,000 entries, 1,000,000 runs, 1,000,000 links, and 1,000,000 explicit adjacent pairs across all runs per catalogue. Each run must contain at least two entries. These are per-catalogue input limits; they do not claim that every maximum-sized catalogue fits in every host's available memory.

## Native fixed-table wrapper

The verified local ARCH profile checks the 16-byte wrapper on exactly three fixed-record tables. It validates the header count, zero string-byte count and zero values in the final two header words, then checks the profile record count, stride and exact resource length before exposing the record slice. Other archive tables and malformed wrappers do not use this path.

## Projection seams

- **Research:** `projectResearch(catalogue, "raw")` retains each source entry. The `"catalogue"` view adds title-source coordinates without sorting or coalescing. Keep raw table/row inspection available alongside catalogue associations.
- **Reader:** `projectReader(catalogue, anchorId)` returns lines only for verified `exact-occurrence` links. The native profile does not establish such dialogue-line links, so Reader keeps scene entries navigable and reports line associations as unknown. An anchor-only association or similar event ID never fills the gap.
- **Story:** `projectStory(catalogue, entryIds)` returns the selected mixed entries and only complete verified runs. `media` is always null: this core does not rebuild scenes or media sequences.

`catalogue-navigation.js` lists the observed menu runs in Story, Reader and Research, beside the Story outline and Reader contents and never instead of them. All 72 entries are listed. Only an entry with verified lines is a control; in Research, only one whose lines are in the open source. Unobserved stretches between runs are marked as gaps. Research names the paired script file for D1, D2 and D500, as a structural check that does not establish which lines belong to a title, only after the verified index has one matching exact hash at the confirmed ordinal, its native summary row matches the supplied fields, and the script block-offset table validates. The D500 script payload also must match its confirmed SHA-256. Reader receives only the 16 confirmed dialogue rows from that same local snapshot, requiring exact raw row ordinal, event hash, low16 key, five-language full word2/word4 agreement and unambiguous identity. It renders only the selected Reader locale from those local strings. The D2 high-word vector is checked per row; D500 high word must be zero. No scene spans, timeline or branch semantics are inferred. Committing another source clears these anchors; canceled and failed selections do not. Story and legacy Reader navigation remain available when an archive is rejected. No archive bytes are uploaded or retained by the catalogue adapter.

The optional local ARCH picker accepts only the validated native profile. An unsupported or malformed archive is reported and changes nothing else. See `docs/NATIVE-CATALOGUE.md` for reading and lifetime rules. The archive index digest validates the index only, not resource payload bytes. Local title text is used for display; title equality does not create dialogue or scene links. Confirmed observed runs stay separate and have no implied order between them. No actual game archive or dialogue text is embedded in the adapter.

## Compatibility

Consumers should check `schemaVersion` and retain the versioned stable ID as an opaque string. New fields can be added compatibly; changing identity tuple semantics or projection meaning requires a schema version increment and an explicit migration. This module does not read private archives or contain corpus data.

## Tests

Run the full suite with `node --test tools/dialogue-viewer/tests/*.test.cjs`. Native parser and adapter tests use synthetic bytes and titles only. They cover identity stability, repeated occurrences, all 72 menu entries, independent run boundaries, ambiguous and missing title keys, unknown Reader line links, malformed input, native row shapes and index mutation. Browser tests (`tests/catalogue-*.browser.mjs`) cover the source page and the generated site; no real game archive is needed for automated checks.
