# Project Registry

A living index of ecosystem projects. Status describes the state of the work, not a promise of delivery.

| Project | Area | Status | Description |
|---|---|---|---|
| FateSR Enhanced | Graphics / performance | Research | Spatial AA prototype and standalone lab exist. Results are limited to documented conditions; further compatibility and measurement validation remains open. |
| Research Foundation | Research | Active foundation | Maintain verified technical findings, format notes, and compatibility records. |
| Resolution Helper | Tooling | Reported complete | Implementation report describes enumeration and restoration. Source location is unconfirmed on main; see the maintenance handoff. |
| Visual QA Toolkit | Tooling | Reported complete | Reports describe capture, comparison and performance analysis. The reported tools/qa source directory is absent from main. |
| EIGETSU Website | Community ecosystem | Released | Explore, Research and About are implemented. Production is `05e5697` (2026-12-28). PR #201 (`98ca935`) is merged but awaiting Pages publication. A later candidate adds standalone browsing, inline contact sheets, verified caption auto-linking and an overlay; focused checks passed, but integrated review and deployment are pending, so it is not a release. Live-site acceptance remains separate. See [#194](https://github.com/Benthic-Systems/EIGETSU/issues/194), [#140](https://github.com/Benthic-Systems/EIGETSU/issues/140) and [#213](https://github.com/Benthic-Systems/EIGETSU/issues/213); runtime acceptance under #213 remains unverified. |
| Dialogue Viewer | Dialogue tooling | Released | Viewer and local Dialogue Workbench are available with synthetic public data. |
| Translation Hub and Workbench | Localization | Released | PR #138 delivered local human review and CSV handoff. PR #142 added a synthetic-only installer preview. Issue #143 awaits the reviewed Spanish pack and authorized runtime validation. No production installer or release pack is established. |
| Character Studio | Creative tooling | Proposed | Scope and rights review required before implementation. |
| Asset Viewer | Asset tooling | Released | Inspection and export are available. PRs #145 and #146 merged navigation and character recovery; real-character acceptance remains open under #144. |
| Asset Studio | Asset tooling | Proposed | Inspect and work with supported game asset formats. |
| Rendering Lab | Graphics research | Research | Standalone AA lab and timing audit exist. Capture and timing attribution have documented limits. The Visual QA source location remains unconfirmed. |
| Engine Explorer | Reverse engineering | Proposed | Document runtime behavior and relevant engine structures. |
| Animation Lab | Asset tooling | Proposed | Investigate animation resources and authoring workflows. |
| Mod Manager | Modding infrastructure | Proposed | Install, organize, back up, and check compatibility of modifications. |
| SDK | Modding infrastructure | Proposed | Provide shared interfaces, templates, and development conventions. |
| Game Database | Data tooling | Proposed | Catalogue discovered resources and structured game data. |
| Scenario Creator | Creative tooling | Proposed | Explore user-created scenarios and challenge configurations. |
| World Atlas | Companion application | Proposed | Build an interactive reference for locations and exploration. |
| Servant Archive | Companion application | Proposed | Build a searchable character and lore reference. |

See the [maintenance handoff](../docs/maintenance/README.md) for source locations, validation boundaries and remaining work.

## Status definitions

- **Proposed**: an idea recorded for consideration.
- **Research**: feasibility and requirements are being investigated.
- **Planned**: scope and acceptance criteria are sufficiently defined.
- **In development**: implementation is underway.
- **Testing**: a candidate is undergoing validation.
- **Released**: a version is publicly available.
- **Reported complete**: an implementation is documented, with its current source or release location still to be confirmed.
- **Paused**: work is intentionally suspended.
- **Archived**: no longer maintained.

Projects should receive their own repositories when they have a clear scope, maintainable ownership, and a reason to be developed independently.
