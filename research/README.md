# Research

This directory contains technical research about Fate/Samurai Remnant and the tools used to inspect or modify it.

## Evidence standards

Every report should distinguish:

- **Verified**: directly reproduced or supported by reliable primary evidence.
- **Strongly supported**: multiple independent observations support the conclusion, but direct verification is incomplete.
- **Hypothesis**: plausible explanation requiring a test.
- **Unknown**: insufficient evidence.
- **Disproven**: tested and not supported under the stated conditions.

Do not present a hypothesis as a fact.

## Report requirements

Where applicable, include:

1. Summary and question investigated.
2. Game edition, build, and relevant configuration.
3. Hardware and operating system.
4. Tools and exact versions.
5. Procedure and reproduction steps.
6. Observations, logs, captures, and source references.
7. Interpretation, confidence, and alternative explanations.
8. Limitations and unanswered questions.
9. Recommended next experiment.

## Report index

Reports are named `<topic>-<nnn>.md` and live at the top level of this directory unless noted.

| Report | Focus |
|---|---|
| [katana-engine-ecosystem-audit-001.md](katana-engine-ecosystem-audit-001.md) | Five named community projects; Katana Engine transferability; DX11 AA landscape. |
| [rendering-and-frame-rate-investigation-001.md](rendering-and-frame-rate-investigation-001.md) | Apparent 60 FPS ceiling; DX11 AA inspection routes. |
| [renderdoc-capture-preparation-001.md](renderdoc-capture-preparation-001.md) | RenderDoc policy correction; non-injecting inspection alternatives. |
| [shader-inventory-triage-001.md](shader-inventory-triage-001.md) | Offline shader inventory and triage. |
| [lyall-integration-review-001.md](lyall-integration-review-001.md) | Source-level integration review of Lyall's fix. |
| [permission-and-modding-policy-review-001.md](permission-and-modding-policy-review-001.md) | Permission and modding policy review. |
| [input-and-controller-experience-audit-001.md](input-and-controller-experience-audit-001.md) | Keyboard and controller experience audit. |
| [automated-gameplay-qa-feasibility-001.md](automated-gameplay-qa-feasibility-001.md) | Feasibility of automated gameplay/visual/performance QA. |
| [resolution-helper-implementation-001.md](resolution-helper-implementation-001.md) | Resolution switching helper implementation. |
| [visual-qa-toolkit-001.md](visual-qa-toolkit-001.md) | Visual QA toolkit: capture, comparison, performance analysis. |

Subdirectories: [assets/](assets/README.md), [existing-mods/](existing-mods/README.md), [rendering/](rendering/README.md).

## Suggested areas

- Rendering and anti-aliasing.
- Runtime and executable behavior.
- Resource containers and file formats.
- Models, textures, materials, and animation.
- Audio and localization.
- Existing community modifications.
- Compatibility and platform behavior.

## Handling game files

Do not commit proprietary game assets, executable files, or extracted copyrighted content. Prefer metadata, hashes, original analysis, small synthetic examples, and references to lawful tools and documentation.

## Dialogue-viewer data research

Completed research from the EIGETSU dialogue/asset workstreams is preserved under [dialogue-viewer/](dialogue-viewer/README.md): documents and scripts for the workstreams (narrative structure, dialogue containers, production art, chapter sprites, movies and audio, voice pilot, contact-sheet audit, and more).

Each workstream folder has a `MANIFEST.md` listing what is committed and what stayed local. Media, imagery, audio, converted movies, game-derived dumps and data records stay in the private EIGETSU-DATA archive; personal installation paths are never committed; documents use placeholders such as `<GAME_INSTALL>` and `<EXTRACTION_ROOT>`.

Research documentation lives in this repository alongside its workstream: when a workstream produces findings, commit its reports, scripts and indexable records here rather than leaving them in local folders.
