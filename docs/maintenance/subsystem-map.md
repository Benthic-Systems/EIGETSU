# Subsystem maintenance map

Paths refer to main at `c5516d85439ca3e4c070ad5458cc59dea9da61f3`.
Checks below are existing entry points, not results of a new test run.
Generated files are committed for static hosting. Update them with their source.

| Area | Source and output | Existing checks and limits |
| --- | --- | --- |
| Asset Viewer | `tools/eigetsu-asset-viewer/src/` → `website/viewer/`, including `eigetsu-source.zip` | Package scripts `test`, `test:browser`, `build:website`, `test:website`. PR #146 reports 1,248 unit/website and 72 browser passes, with 29 and 2 skipped. Real-character acceptance remains open. |
| Dialogue Viewer | `tools/dialogue-viewer/` → `website/dialogue/` | `node tools/dialogue-viewer/build-website.cjs --check` and `node --test tools/dialogue-viewer/tests/*.test.cjs`. Public demo uses fictional data. Local folder features depend on browser permissions. |
| Dialogue Workbench | Workbench source in `tools/dialogue-viewer/` → `website/research/tools/dialogue-workbench/` | Dialogue website checks and Phase G browser smoke. Imported collections stay local. |
| Dialogue research | `research/dialogue-viewer/` contains reports, scripts and manifests | Follow `research/dialogue-viewer/REPRODUCING.md` and workstream manifests. Private records and media are outside this repository. No private corpus is needed for public demos. |
| Translation Workbench | `tools/translation-workbench/` → `website/research/tools/translation/` | `node tools/translation-workbench/build.mjs --check` and `node --test tools/translation-workbench/tests/core.test.mjs`. Review states are local and self-declared. |
| Translation installer | `tools/translation-installer/` is the offline desktop preview | `python -m unittest discover -s tests -v` from that directory. Workflow also checks a Windows portable smoke. Only fictional `fixture-v1` is enabled. |
| Website shell and design | `tools/website/`, `tools/design-system/`, `website/shared/` and `website/pages.json` → static `website/` | Design-system workflow checks shell, accessibility, visual contracts, generated files and responsive smoke. `node tools/website/build-static.mjs --check` checks global generated files. |
| Research publication | `research/` and `research/taxonomy.json` → `website/research/` | `node tools/website/validate-research.mjs`, `node tools/website/build-research.mjs --check` and `tools/website/tests/research-*.test.mjs`. Preserve evidence labels and redaction warnings. |
| Image Archive | `website/archive/` catalogs and gallery; `tools/image-archive/` tools | `node tools/image-archive/verify-hosted.mjs` and `node --test tools/image-archive/archive.test.mjs`. Anniversary image redistribution rights remain unverified in the website README. |
| AA research | `experiments/anti-aliasing/prototype/` and `standalone-lab/`; reports in `research/` | AA workflow compiles the prototype and harness. Standalone results have limited scope. Read the Task 023 provenance and timing audits before interpreting measurements. |
| Timing audit | `tools/timing-audit/` | `python -B -m unittest discover -v` from that directory. CSV summaries cannot establish capture or query attribution. |
| Visual QA Toolkit | `research/visual-qa-toolkit-001.md` describes `tools/qa/` | The reported source directory is absent from this tree. Locate the authoritative implementation and validation record before scheduling work. |
| Resolution Helper | `research/resolution-helper-implementation-001.md` describes `tools/resolution-helper/` | The reported source directory is absent from this tree. Confirm its location and supported release before recreating it. |

## Maintenance boundaries

The viewer build uses an allowlist and a deterministic corresponding-source
archive. Its website test checks parity and archive contents. A source file
matching a deployed copy does not by itself establish runtime compatibility.
Dialogue and translation builds have their own check commands.

Keep generated public examples fictional. Do not copy private game data,
personal paths or contributor records into fixtures, reports or archives.
Review third-party notices and rights for each component. The viewer's GPL
license, font OFL notices and AA third-party notices have distinct scopes.

Character Studio, Asset Studio, Animation Lab, Mod Manager, SDK and companion
ideas remain proposals. Reuse existing capabilities when defining a concrete
workflow before creating another application.
