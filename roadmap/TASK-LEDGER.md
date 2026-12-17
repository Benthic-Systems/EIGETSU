# FateSR Task Ledger

**Snapshot date:** 2026-12-16  
**Repository:** `Benthic-Systems/FateSR`  
**Base branch:** `main`  
**Working branch:** `docs/task-ledger-2026-12-16`  
**Purpose:** A single, maintained view of completed work, outstanding validation, blockers, and the next engineering sequence.

This ledger reconciles the public repository with the project work records available for this snapshot. A status marked **reported** is based on a project completion report or conversation record that has not necessarily been published to this repository. It is not a claim that the corresponding artifact is present on `main`.

## Status definitions

- **Complete** — acceptance work is reported complete and no known validation remains for that task.
- **Complete — publication check** — work is reported complete, but its final artifact or repository integration has not been confirmed on `main`.
- **Partial** — some acceptance criteria passed; meaningful gaps remain.
- **In progress** — work is actively underway.
- **Awaiting report** — the task was assigned or discussed, but its completion evidence has not been received.
- **Blocked** — cannot responsibly proceed until a prerequisite is resolved.
- **Planned** — recommended future work; not yet assigned or authorized.
- **Unverified** — insufficient evidence to assign a more definite status.

## Executive status

| Area | Current status | Next action |
|---|---|---|
| Repository foundation | Established | Finish contribution/release conventions and platform scope |
| Existing-mod ecosystem research | Substantial research published | Confirm inventory completeness and update compatibility records |
| Shader inventory | Research report published as draft for review | Resolve review status; do not escalate to deeper shader analysis without permission |
| Visual QA toolkit | Reported implemented and validated | Confirm final integration/report publication |
| Resolution Helper | Reported implemented | Confirm final integration/report publication |
| Performance metrics | Synthetic tests reported passing | Obtain reliable real-game capture data |
| Real-game capture | Partial; one capture path validated only in a specific setup | Complete capture reliability work |
| PresentMon | Existing FrameView binary failed; standalone alternative researched but not tested | Obtain approval before downloading/testing standalone build |
| Anti-aliasing solution | No candidate verified as a fix | Establish a reproducible baseline, then run controlled A/B experiments |

## Task register

### Completed or substantially completed

| Task | Workstream | Status | Evidence / qualification |
|---|---|---|---|
| 001–003 | Initial project and technical foundation | **Unverified** | Historical work is referenced in project context, but the individual task scopes and acceptance evidence are not reconstructed in this ledger. |
| 004 | Offline shader inventory and triage | **Complete — publication/review check** | `research/shader-inventory-triage-001.md` is on `main`, marked “Draft for review”. It records 182 header-valid DXBC containers in the executable and 13 further signatures in archives. It did not identify AA shaders with meaningful confidence. |
| 005 | Lyall integration review | **Complete — publication check** | Reported complete in project records; final report/publication on `main` not confirmed in the current repository tree. |
| 008 | Visual QA Toolkit | **Complete — publication check** | Initial implementation, audit, and validation were reported. Confirm final artifact location and repository integration. |
| 009 | Resolution Helper | **Complete — publication check** | Implementation was reported complete. Confirm final artifact location and repository integration. |
| 011 | Performance metrics corrections | **Complete** | Synthetic tests reported passing. Corrected 1%/0.1% lows, timestamp FPS handling, timestamp units, NA alignment, dropped-frame handling, and capture warnings. Real-game performance capture remains a separate gap. |
| 013B | FrameView PresentMon failure investigation | **Complete** | Investigation found the installed FrameView PresentMon binary could not produce a usable CSV. No service or security settings were changed. Root cause remains unconfirmed. |
| 013C | Standalone PresentMon research | **Complete** | Official standalone PresentMon 2.6.1 was identified. It was not downloaded, executed, or validated against the game's capture path. |

### Partial, awaiting evidence, or unresolved

| Task | Workstream | Status | Remaining work / blocker |
|---|---|---|---|
| 010 | Documentation-only integration | **Awaiting report** | Confirm whether the integration was completed and obtain its final report or artifact references. |
| 012 | Human-operated real-game QA | **Partial** | Fullscreen desktop capture produced a genuine game image in the tested borderless 1920×1080 configuration. Client-window capture returned a uniform gray frame and is unreliable in that test. PresentMon produced no usable performance data. |
| 013A | Capture reliability | **Awaiting report** | Obtain the implementation/validation report. Required items include correcting the process-image API binding, detecting suspicious uniform frames without rejecting valid scenes, separating acquisition success from visual validation, and regression tests. |
| AA baseline | Reproducible unmodified image-quality baseline | **Blocked by measurement readiness** | Requires reliable capture and a workable performance-measurement path. Record controlled scenes, settings, camera positions/movement, and image comparisons before interventions. |

### Unnumbered project work still required

These are roadmap-level gaps, not claims that a numbered task has already been assigned.

| Work item | Status | Notes |
|---|---|---|
| Contribution and release conventions | **Planned** | Roadmap Stage 0 remains unchecked. |
| Exact supported game build/platform scope | **Planned** | Record game edition/build and supported Windows/platform scope. |
| Existing community-tool inventory | **In progress / verify completeness** | Ecosystem audit exists; confirm coverage and turn findings into a maintained catalogue. |
| Executable/runtime characteristics | **Partial** | Rendering and shader reports contain some executable/build information; a dedicated maintained runtime record is still needed. |
| Resource containers and file formats | **Planned** | Investigate only within applicable permissions and project policy; document evidence and format uncertainty. |
| Versioned game-data and compatibility catalogue | **Planned** | No maintained catalogue is identified in the current repository tree. |
| Public documentation and contributor process | **Planned** | Roadmap Stage 6 remains open. |
| Repository licensing decision | **Open decision** | The research audit notes that this repository has no established license file. Decide before incorporating or distributing third-party code. |

## Immediate execution queue

The following order minimizes rework and keeps the original anti-aliasing objective in focus.

1. **Close Task 013A.** Obtain and review the capture-reliability report. Do not treat a successful API call as proof that the captured pixels contain the game.
2. **Review Task 010 and the missing publication artifacts.** Confirm which completed tools and reports are actually integrated into the repository.
3. **Decide whether to authorize standalone PresentMon testing.** Task 013C only researched the official release; it did not authorize or perform a download or execution. Verify provenance and test in a controlled manner after approval.
4. **Complete Task 012 real-game validation.** Validate screenshot capture and performance measurement together in the user's actual game configuration.
5. **Run the unmodified AA baseline.** Capture repeatable gameplay, HUD, and cutscene samples with documented settings. Compare the in-game AA toggle on/off before applying external interventions.
6. **Start controlled AA candidate experiments.** Test one candidate at a time, with image quality, blur, temporal stability, performance, cutscene, and UI criteria. No candidate is a fix until it passes the acceptance criteria in `experiments/anti-aliasing/README.md`.

## Anti-aliasing experiment gates

The following gates prevent premature solution claims:

- **Gate A — Capture validity:** images must be visually confirmed as genuine, fresh game captures; suspicious uniform frames must be flagged.
- **Gate B — Measurement validity:** performance data must be attributable to the game and have understood units, timestamps, and dropped-frame behavior.
- **Gate C — Baseline reproducibility:** game build, display mode, resolution, refresh rate, scaling, graphics settings, driver, scene, and camera path are recorded.
- **Gate D — Candidate comparison:** each intervention is isolated and compared against the same baseline.
- **Gate E — Compatibility:** gameplay, HUD, cutscenes, stability, and clean disable/revert behavior are checked.
- **Gate F — Publication:** only a repeatable, measured, documented candidate may be described as a working solution.

## Roadmap alignment

The repository roadmap at `roadmap/MASTER-ROADMAP.md` remains the strategic plan. This ledger is the operational task view; it does not silently change roadmap commitments or mark broad milestones complete.

In particular, the AA investigation remains open. The shader inventory did **not** identify a specific AA shader, and no candidate AA implementation has been verified. The next meaningful milestone is a trustworthy baseline, not deeper shader speculation.

## Maintenance rules

1. Update this ledger when a task is assigned, completed, blocked, or superseded.
2. Every completion must link to a report, implementation, test result, or other durable evidence.
3. Distinguish repository-published evidence from reports that exist only in local/project records.
4. Do not mark a task complete solely because code exists; record its validation level.
5. Preserve failed and inconclusive experiments. They prevent repeated work and are useful findings.
6. Keep public project records focused on technical work, evidence, and reproducibility.

## Sources used for this snapshot

- `roadmap/MASTER-ROADMAP.md`
- `roadmap/PROJECT-REGISTRY.md`
- `experiments/anti-aliasing/README.md`
- `research/README.md`
- `research/shader-inventory-triage-001.md`
- `research/rendering-and-frame-rate-investigation-001.md`
- `research/katana-engine-ecosystem-audit.md`
- Project completion and validation records available for Tasks 005, 008–013.
