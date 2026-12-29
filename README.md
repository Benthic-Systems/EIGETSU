# EIGETSU

A community-driven collection of research, tools, enhancements, and creative projects for **Fate/Samurai Remnant**.

This repository is the central home for the initiative: its vision, roadmap, project registry, technical research, and shared development standards.

## Status

Research and tooling initiative. The [master roadmap](roadmap/MASTER-ROADMAP.md) tracks planned work and milestones.

**Website publication (factual):** production is `05e5697` (2026-12-28). PR #201 (`98ca935`) is merged but awaiting publication. Any later candidate is not a release.

## Focus areas

- **Graphics and performance**: image quality, anti-aliasing, rendering behavior, frame pacing, and performance analysis.
- **Reverse engineering**: documented investigation of game systems, resource containers, file formats, and runtime behavior.
- **Asset tooling**: inspection, extraction, conversion, and authoring workflows for supported game assets.
- **Modding infrastructure**: shared libraries, plugin interfaces, packaging conventions, compatibility information, and mod management.
- **Gameplay and creative projects**: experiments and tools that expand how players explore and enjoy the game.
- **Documentation**: reproducible research, technical specifications, guides, and project records.

## First engineering priority

The first flagship effort is **FateSR Enhanced**, beginning with a measured investigation of the game's anti-aliasing and image-quality limitations. The initial work will establish a reproducible baseline, identify the rendering path and available intervention points, evaluate candidate approaches, and validate any proposed fix against image quality, performance, and compatibility.

No particular technique or implementation is assumed in advance.

## Repository map

| Path | Purpose |
|---|---|
| `roadmap/` | Ecosystem direction, milestones, and project registry |
| `research/` | Technical findings about the game and existing tooling |
| `experiments/` | Reproducible graphics and performance investigations |
| `architecture/` | Shared technical designs and conventions |
| `decisions/` | Architecture decision records |
| `specifications/` | Project and feature specifications |
| `templates/` | Reusable formats for reports and experiments |
| `website/` | Static project landing page |

## Working principles

1. **Evidence before conclusions.** Distinguish verified behavior from hypotheses and untested proposals.
2. **Reproducibility.** Record game version, system configuration, settings, tools, steps, and results.
3. **Preserve the original experience.** Enhancements should respect the game's artistic direction and provide clear ways to disable or revert changes.
4. **Measure trade-offs.** Visual improvements must be evaluated alongside performance, stability, and compatibility.
5. **Build interoperable tools.** Prefer shared formats and documented interfaces over isolated solutions.
6. **Respect ownership and rights.** Do not distribute copyrighted game assets or proprietary game files. Tools and documentation should be designed around lawful user-owned copies and permitted use.

## Getting started

- Read [the project vision](VISION.md).
- Review the [master roadmap](roadmap/MASTER-ROADMAP.md).
- Browse the [project registry](roadmap/PROJECT-REGISTRY.md).
- See the [research standards](research/README.md) before adding technical findings.
- Use the [experiment template](templates/EXPERIMENT-TEMPLATE.md) when recording tests.

## Documentation

- [Vision](VISION.md)
- [Master roadmap](roadmap/MASTER-ROADMAP.md)
- [Project registry](roadmap/PROJECT-REGISTRY.md)
- [Research standards](research/README.md)
- [Website architecture](docs/website/README.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Scope

This repository coordinates the ecosystem. Individual tools and applications may receive their own repositories when their scope, implementation, and maintenance needs are clear.

## Disclaimer

This is an independent fan project and is not affiliated with, endorsed by, or sponsored by TYPE-MOON, Koei Tecmo, or any other rights holder. All trademarks and game-related intellectual property remain the property of their respective owners.
