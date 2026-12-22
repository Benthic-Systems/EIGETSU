# EIGETSU viewer modes - architecture

Status: direction, 2026-12-22. Phase 1 implements hosted text with the
complete Research Mode, plus preliminary Story and Reader foundations (a
derived-grouping outline, and single-language reading with a translation
reveal). The final Story and Reader interfaces are separate design briefs and
require MASTER's visual approval.

## The three modes

| Mode | Experience | Primary audience |
|---|---|---|
| **Story Mode** | Immersive visual-novel reading: scene sequence, speakers, backgrounds, characters, voice, music, effects, choices, auto-progress. | Players and story readers |
| **Reader Mode** | Continuous, typographic reading (AO3/ebook-like) with per-line translation revealed on hover or tap. | Translation readers |
| **Research Mode** | The existing multilingual viewer: filters, resource identifiers, coverage, evidence-graded associations and technical details. | Researchers and verifiers |

The modes are views over one corpus, not three products. A line selected in any
mode is the same line in the others.

## Shared data architecture

One dataset, one record model, one identifier space:

- **Line records** (`eigetsu-dialogue/1`): `id`, `group`, `line`, `event`,
  `text` (language map), `meta` (status-graded associations), `ext`
  (namespaced future metadata).
- **Stable line IDs**: `fatesr/<container>/<groupStart>/<line>` for FSR data.
  Every mode navigates by `id`; `group`/`line` correlate with local files.
- **Association mappings**: the viewer's `schemaVersion: 1` evidence-graded
  format, either inline in `meta` or delivered as container-bound mapping files.
- **Future registries** (later schema revision): scenes, speakers, media
  references. Text stays in EIGETSU-DATA; media stays elsewhere.

No mode may mint an association. `verified` is the only status that can drive
navigation with a label; `strongly-supported` entries are candidates;
`hypothesis` and `unknown` stay raw and visibly marked.

## Shared navigation state

Each mode keeps its own presentation state, but navigation is shared through
one bounded, local record:

```json
{
  "schema": "eigetsu-reader-state/1",
  "dataset": { "name": "fatesr-pc", "version": "0.1.0" },
  "mode": "research",
  "lineId": "fatesr/170b1e1e.bin/19436/0001",
  "sceneId": null,
  "filters": { "query": "", "chapter": "", "coverage": "", "languages": ["ja", "en"] },
  "progress": { "lineId": "fatesr/170b1e1e.bin/19436/0001", "percent": 0.42, "updated": "2026-12-22T00:00:00.000Z" }
}
```

Rules:

- Stored per dataset in `localStorage` (or IndexedDB for larger histories),
  bounded and clearable. Never stored in EIGETSU-DATA and never uploaded.
- `lineId` is validated against the loaded dataset before restoring; a missing
  line clears gracefully with a notice.
- Mode-specific state (auto-play, typography, column widths) lives separately
  and cannot corrupt navigation.
- Switching modes preserves `lineId`, dataset identity and filters.
- Current state: Research Mode saves and restores the record. Story and
  Reader do not consume it yet; mode handoff, language restore and real
  progress percentages are open follow-ups (see `ROADMAP.md`).

## Story Mode (preliminary)

A preliminary outline browser exists today. The immersive interface below is
the future design.

Consumes the same records plus `ext["eigetsu/story"]` and `ext["eigetsu/media"]`
references. A story step is a line with optional sequence, scene, branch and
media references. Choices are references with statuses, never invented targets.
Auto-progress and voice playback stay client-side. In Phase 1 audio (KTSR Ogg)
and assets come from the user's local installation, and the hosted dataset
supplies text and references only. A later phase may host verified media in a
separate, explicitly approved media source; the dialogue dataset stays
text-only either way.

## Reader Mode (preliminary)

A preliminary continuous reading layout exists today. The typographic reader
described below is the future design.

A continuous document over the ordered lines with adjustable typography.
Translations are revealed per line on hover/tap; the language map means any
number of languages can be offered. It needs no media and no branching.

## Research Mode (today)

The current `fatesr.html` viewer, extended in Phase 1 with a hosted source.
Local folder mode remains first-class for audio and asset integration.

## Reference study and identity

The reference project (Timo's Arknights Story Reader) shows useful patterns:
a chapter/event library, keyboard-driven reading (next, back, auto, log), text /
playback / sound / look settings, and offline downloads. EIGETSU keeps its own
identity and implementation: its own typography, layout, evidence-graded
metadata, bilingual line cells and technical inspection. No reference code,
art or data is used.

## Phased delivery

1. **Phase 1 (now)**: hosted read-only text API, dataset schema, Research Mode
   integration, local mode preserved, synthetic public tests.
2. **Phase 2**: registries (scenes, speakers), mapping files, shared navigation
   state wired across modes, Reader Mode refinement.
3. **Phase 3**: Story Mode shell with text-only sequencing and branches.
4. **Later**: media references resolved from local files first (audio,
   backgrounds, characters), and eventually from an approved hosted media
   source, only after each association is independently verified.

Non-goals until explicitly approved: hosting media in the dialogue dataset,
publishing extracted dialogue, deploying a production API, cross-device
accounts or paid services.
