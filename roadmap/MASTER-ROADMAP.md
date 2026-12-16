# Master Roadmap

This roadmap describes the intended direction of the Fate/Samurai Remnant ecosystem. Items are proposals until validated and formally scheduled.

## Stage 0 — Project foundation

- [x] Establish the ecosystem repository.
- [x] Define project scope and working principles.
- [ ] Establish contribution and release conventions.
- [ ] Record the target game version(s) and supported platform scope.
- [ ] Create an initial inventory of existing community tools and modifications.

## Stage 1 — FateSR Enhanced: graphics and performance

**First engineering priority: anti-aliasing and image quality.**

- [ ] Capture a reproducible unmodified baseline.
- [ ] Characterize visible aliasing, shimmering, blur, and temporal instability.
- [ ] Identify the game's rendering API, presentation path, and relevant rendering stages.
- [ ] Determine which diagnostic captures and resources are available.
- [ ] Evaluate external post-processing and driver-level approaches.
- [ ] Evaluate feasibility of temporal reconstruction and native integration.
- [ ] Compare candidate approaches for image quality, performance, stability, and compatibility.
- [ ] Publish a validated solution only when evidence supports it.

Follow-on areas, subject to feasibility:
- Resolution scaling and image reconstruction.
- Texture filtering and level-of-detail behavior.
- Shadow and lighting quality.
- Frame pacing and performance profiling.
- Compatibility with overlays, cutscenes, and other modifications.

## Stage 2 — Technical research foundation

- [ ] Document executable and runtime characteristics.
- [ ] Investigate resource containers and known file formats.
- [ ] Catalogue existing mod loaders, hooks, plugins, and community tools.
- [ ] Establish a versioned game-data and compatibility catalogue.
- [ ] Record findings with confidence levels and reproducible procedures.

## Stage 3 — Asset tooling

Potential projects:
- Asset browser and metadata inspector.
- Texture extraction and conversion workflows.
- Model inspection and conversion workflows.
- Animation inspection tools.
- Material and resource viewers.

Each tool requires a format and rights review before implementation or distribution.

## Stage 4 — Modding infrastructure

Potential projects:
- Shared SDK and plugin conventions.
- Mod manifest and packaging specification.
- Mod manager with profiles, backups, and conflict reporting.
- Compatibility database.
- Developer diagnostics and packaging utilities.

Build only after real mod workflows establish the requirements.

## Stage 5 — Gameplay and creative projects

Potential projects:
- Custom encounter and challenge tools.
- Combat telemetry and practice utilities.
- Scenario and configuration tools.
- Photo mode and camera utilities.
- Interactive world atlas and character archive.
- Story and lore companion applications.

## Stage 6 — Community ecosystem

- [ ] Public documentation site.
- [ ] Searchable mod catalogue or distribution integration.
- [ ] Compatibility reporting and release feeds.
- [ ] Contributor guidelines and review process.
- [ ] Long-term maintenance and archival policy.

## Roadmap governance

Priorities may change as technical discoveries are made. Any major change should be recorded in `decisions/` with its rationale and impact.
