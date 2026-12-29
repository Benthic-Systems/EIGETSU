# Master Roadmap

This roadmap describes the intended direction of the Fate/Samurai Remnant ecosystem. Items are proposals until validated and formally scheduled.

## Stage 0: Project foundation

- [x] Establish the ecosystem repository.
- [x] Define project scope and working principles.
- [x] Establish contribution and release conventions (CONTRIBUTING.md, SECURITY.md).
- [x] Record the target game version(s) and supported platform scope (build 15597839, Windows PC; see research reports).
- [x] Create an initial inventory of existing community tools and modifications (see research/katana-engine-ecosystem-audit-001.md and research/existing-mods/).

## Stage 1: FateSR Enhanced (graphics and performance)

**First engineering priority: anti-aliasing and image quality.**

- [ ] Capture a reproducible unmodified baseline.
- [ ] Characterize visible aliasing, shimmering, blur, and temporal instability.
- [ ] Identify the game's rendering API, presentation path, and relevant rendering stages.
- [ ] Determine which diagnostic captures and resources are available.
- [x] Evaluate external post-processing and driver-level approaches. A spatial prototype has limited documented results; broader compatibility and measurement validation remain open.
- [ ] Evaluate feasibility of temporal reconstruction and native integration.
- [ ] Compare candidate approaches for image quality, performance, stability, and compatibility.
- [ ] Publish a validated solution only when evidence supports it.

Follow-on areas, subject to feasibility:
- Resolution scaling and image reconstruction.
- Texture filtering and level-of-detail behavior.
- Shadow and lighting quality.
- Frame pacing and performance profiling.
- Compatibility with overlays, cutscenes, and other modifications.

## Stage 2: Technical research foundation

- [x] Document executable and runtime characteristics (shader inventory, DX11 inspection routes).
- [x] Investigate resource containers and known file formats (Katana/fdata tooling review).
- [x] Catalogue existing mod loaders, hooks, plugins, and community tools.
- [ ] Establish a versioned game-data and compatibility catalogue.
- [x] Record findings with confidence levels and reproducible procedures (evidence labels per research/README.md).

### Completed research reports

See [research/README.md](../research/README.md) for the full index. Reports completed to date:

- Katana Engine ecosystem audit (community tools, DX11 AA landscape).
- Rendering and frame-rate investigation 001 (60 FPS ceiling, AA inspection).
- DirectX 11 inspection routes (RenderDoc policy correction, alternatives).
- Shader inventory triage 001.
- Lyall integration review 001.
- Permission and modding policy review 001.
- Input and controller experience audit 001.
- Automated gameplay QA feasibility 001.
- Resolution helper implementation 001.
- Visual QA toolkit 001.

## Stage 3: Asset tooling

Potential projects:
- Asset browser and metadata inspector.
- Texture extraction and conversion workflows.
- Model inspection and conversion workflows.
- Animation inspection tools.
- Material and resource viewers.

Each tool requires a format and rights review before implementation or distribution.

## Stage 4: Modding infrastructure

Potential projects:
- Shared SDK and plugin conventions.
- Mod manifest and packaging specification.
- Mod manager with profiles, backups, and conflict reporting.
- Compatibility database.
- Developer diagnostics and packaging utilities.

Build only after real mod workflows establish the requirements.

## Stage 5: Gameplay and creative projects

Potential projects:
- Custom encounter and challenge tools.
- Combat telemetry and practice utilities.
- Scenario and configuration tools.
- Photo mode and camera utilities.
- Interactive world atlas and character archive.
- Story and lore companion applications.

## Stage 6: Community ecosystem

- [x] Public documentation site implementation. Publication and live-site acceptance remain separate checks. The Visual QA reference is [the subsystem map](../docs/maintenance/subsystem-map.md#subsystem-maintenance-map); the source file is absent from this documentation-only stage.
  - [x] Phase A - canonical website architecture (PR #118).
  - [x] Phase B - shared navigation and page components (PR #125).
  - [x] Phase C - Research section and publication infrastructure (PR #135). Public examples remain synthetic.
  - [x] Phase D - Explore integration and existing application links (PR #134).
  - [x] Phase E - Dialogue Workbench relocation and legacy redirect (PR #137).
  - [x] Phase F - About page (PR #136).
  - [x] Phase G - accessibility and regression work merged in PR #139. The Pages workflow succeeded at the baseline recorded in the [maintenance handoff](../docs/maintenance/README.md).
  - **Publication status (factual):** production is `05e5697` (2026-12-28). PR #201 (`98ca935`) is merged but awaiting Pages publication. A later candidate adds standalone browsing, inline contact sheets, verified caption auto-linking and an overlay; focused checks passed, but integrated review and deployment are pending, so it is not a release. Live-site acceptance is a separate check. See [#194](https://github.com/Benthic-Systems/EIGETSU/issues/194), [#140](https://github.com/Benthic-Systems/EIGETSU/issues/140) and [#213](https://github.com/Benthic-Systems/EIGETSU/issues/213); runtime acceptance under #213 remains unverified.
- [x] Translation Hub and local human Translation Workbench baseline (PR #138). PR #142 added a fictional, offline installer preview. Issue #143 awaits a reviewed Spanish pack and authorized runtime validation. Release remains separate.
- [ ] Character Studio remains proposed pending separate scope and rights approval.
- [ ] Asset Viewer finish line, issue #144. PR #145 merged Phase 4 navigation and PR #146 merged character visibility and selection recovery. Synthetic checks passed as reported in the PRs. Real-character acceptance remains open.
  - Verify representative character visibility, materials, poses, static exports, folder reopening and bounded resource use using the [acceptance checklist](../docs/maintenance/character-acceptance.md). Stage expansion is outside this finish line.
- [ ] Searchable mod catalogue or distribution integration.
- [ ] Compatibility reporting and release feeds.
- [ ] Contributor guidelines and review process.
- [ ] Long-term maintenance and archival policy.

## Roadmap governance

Priorities may change as technical discoveries are made. Any major change should be recorded in `decisions/` with its rationale and impact.
