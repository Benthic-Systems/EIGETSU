# Anti-Aliasing Investigation

**Priority:** First engineering investigation  
**Status:** Not yet characterized  
**Implementation status:** No fix selected

## Objective

Identify the source of the game's visible aliasing and temporal image-quality problems, then evaluate safe, reproducible ways to improve them.

## Questions

1. What artifacts are present, and under which scenes and camera movements?
2. Which in-game anti-aliasing options exist, and what do they change?
3. What rendering API and presentation path are active?
4. Which diagnostic resources are accessible (color, depth, motion vectors, history buffers)?
5. Can external post-processing improve the result without unacceptable blur, ghosting, or UI/cutscene regressions?
6. Is temporal reconstruction feasible, and what integration requirements would it have?
7. What are the performance and compatibility costs?

## Required baseline

Before testing interventions, record:
- Game edition and exact build.
- Display resolution, refresh rate, and scaling.
- Graphics settings and in-game AA setting.
- GPU driver version and operating system.
- Hardware configuration.
- Scene, camera position, and repeatable movement path.
- Frame-time and performance measurements.
- Lossless or otherwise controlled image captures.

## Candidate approaches

Candidates to investigate, not presumed solutions:
- In-game settings and configuration.
- Driver-level controls, tested individually.
- External spatial post-processing such as SMAA.
- Temporal anti-aliasing or reconstruction, if required inputs are available.
- Native integration, only if simpler approaches are inadequate and the rendering path is understood.

## Acceptance criteria

A candidate should not be called a fix until it:
- Improves the targeted artifacts in repeatable comparisons.
- Avoids unacceptable blur, ghosting, or instability.
- Has measured performance impact.
- Is tested in gameplay, cutscenes, and UI.
- Can be disabled or removed cleanly.
- Documents supported configurations and known limitations.

## Current findings

No implementation or candidate is currently verified as working. Add dated experiment reports as evidence becomes available.
