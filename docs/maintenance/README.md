# Maintenance handoff

This proposal reconciles the roadmap and registry against main at
`c5516d85439ca3e4c070ad5458cc59dea9da61f3`. It records implementation,
review, deployment and user acceptance separately. The historical
[task ledger](../../roadmap/TASK-LEDGER.md) remains a dated record.

**Publication status (2026-12-29, factual):** production is `05e5697` (2026-12-28). PR #201 (`98ca935`) is merged but awaiting Pages publication. A later candidate adds standalone browsing, inline contact sheets, verified caption auto-linking and an overlay; focused checks passed, but integrated review and deployment are pending, so it is not a release. This note does not establish deployment or user acceptance. See [#194](https://github.com/Benthic-Systems/EIGETSU/issues/194), [#140](https://github.com/Benthic-Systems/EIGETSU/issues/140) and [#213](https://github.com/Benthic-Systems/EIGETSU/issues/213); runtime acceptance under #213 remains unverified.

## Evidence and status

| Area | Implementation and review | Deployment and acceptance |
| --- | --- | --- |
| Website | Phase G merged in [#139](https://github.com/Benthic-Systems/EIGETSU/pull/139). | The [Pages run](https://github.com/Benthic-Systems/EIGETSU/actions/runs/52133453329) and [design-system run](https://github.com/Benthic-Systems/EIGETSU/actions/runs/52133453347) succeeded for the baseline. The live site was not inspected for this handoff. |
| Asset Viewer | Navigation merged in [#145](https://github.com/Benthic-Systems/EIGETSU/pull/145); character visibility and recovery merged in [#146](https://github.com/Benthic-Systems/EIGETSU/pull/146). The PRs report synthetic checks. | [#144](https://github.com/Benthic-Systems/EIGETSU/issues/144) remains open for real-character acceptance. A successful site workflow does not establish that acceptance. |
| Translation | [#138](https://github.com/Benthic-Systems/EIGETSU/pull/138) delivered the local workbench. [#142](https://github.com/Benthic-Systems/EIGETSU/pull/142) delivered an offline installer preview for fictional `fixture-v1` only. | [#143](https://github.com/Benthic-Systems/EIGETSU/issues/143) awaits the reviewed Spanish pack and authorized runtime checks. No production installer or release pack is established. |
| Character Studio | Proposed. The viewer supplies inspection and static export, while a separate editing workflow and output contract remain undefined. | Scope and rights approval precede implementation. No release or game-ready replacement is claimed. |

## Next work

1. **Character acceptance** — Use the [checklist](character-acceptance.md).
   Local preparation can proceed with synthetic fixtures. Final appearance,
   material, pose and large-folder acceptance requires an authorized user.
2. **Maintenance and release evidence** - Use the [subsystem map](subsystem-map.md#subsystem-maintenance-map) to locate source, generated files and checks. The source file is absent from this documentation-only stage; confirm its location before recreating anything. Review provenance and licensing before expanding public content.
3. **Character Studio scope** — After acceptance, document one concrete
   editing task, supported inputs and outputs, reversible changes, rights and
   non-goals. Prefer extending the viewer if it already owns that workflow.
   Implementation requires separate approval.

## Validation paths

The [design-system workflow](../../.github/workflows/design-system.yml) runs
design and shell contracts, responsive smoke checks, generated website checks,
dialogue copy checks, viewer website integration, research checks and
translation workbench checks. It installs pinned Chromium for the responsive
smoke test. The [installer workflow](../../.github/workflows/translation-installer.yml)
runs synthetic tests on Windows and Linux and a Windows portable smoke test.
The [AA workflow](../../.github/workflows/aa-prototype.yml) builds the prototype
and harness without running the harness.

For viewer changes, recommend a separately scheduled full regression run.
From `tools/eigetsu-asset-viewer/` with Node 24 and an installed Chromium
browser, run `npm test`, `npm run test:browser`, `npm run build:website` and
`npm run test:website`. Build in an isolated checkout because the website
build writes generated files. Check the resulting diff and source archive.
Keep corpus-dependent checks disabled for public CI and report skips.
Browser and rendering suites can be expensive; reserve them for relevant
changes and release candidates. No new workflow is proposed here.

## Boundaries

The repository contains original synthetic fixtures and documentation of
private research. Keep game-derived data, private paths and contributor
material outside public files and logs. The viewer has GPL-3.0-only notices,
fonts have OFL notices and the AA prototype has separate third-party notices.
No repository-wide license file was identified at this baseline. The
[website README](../../website/README.md) records unverified redistribution
rights for anniversary images. Attribution alone does not establish permission.
Confirm ownership and applicable terms before adding or redistributing media.

The [research standards](../../research/README.md) distinguish verified
observations from hypotheses. Standalone AA results and limited prototype
observations do not establish general game compatibility or native shader
parity. Any future graphics work needs a specific question and trustworthy
measurement provenance.
