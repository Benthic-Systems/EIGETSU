# Rendering and Frame-Rate Investigation 001: Apparent 60 FPS Ceiling and DirectX 11 Anti-Aliasing Inspection for Fate/Samurai Remnant (PC)

| Field | Value |
|---|---|
| Report ID | research-rendering-framerate-001 |
| Date | 2026-12-16 |
| Game edition/build | Fate/Samurai Remnant, Steam AppID 1902690, installed build 15597839, executable FileVersion 1.0.0.0 |
| Status | Draft for review |
| Companion report | [Katana Engine ecosystem audit](katana-engine-ecosystem-audit-001.md) |
| Scope | Two questions: the apparent 60 FPS ceiling, and how to inspect the DX11 anti-aliasing and rendering pipeline |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**. Observations are kept separate from explanations.

## Executive summary

- The display is running at 1920x1080 and 143 Hz as reported by Windows WMI (144 Hz class) at the time of this investigation. A 60 Hz desktop refresh is therefore **Disproven** as the explanation for the current 60 FPS observation. The refresh rate during the earlier tests is **Unknown**.
- The game's registry settings contain an anti-aliasing value literally named `FXAA`, a `Vsync` value of `1`, and no explicit frame-rate cap value. The numeric enums are undocumented, and the user reports V-Sync OFF, so the values must be correlated with the in-game UI before any conclusion is drawn.
- Ranked leading explanations for 60 FPS: (1) an in-game 60 FPS mode or cap, documented on PCGamingWiki as a graphics mode with a 60 FPS maximum; (2) an NVIDIA App or driver frame limiter at 60; (3) presentation or synchronization behavior; (4) a misleading FPS counter; (5) a genuine GPU or CPU bottleneck, unlikely at 1080p but not excluded at 4K.
- At 143 Hz active, ordinary V-Sync cannot produce a stable 60 FPS, because 143 is not a multiple of 60. That arithmetic raises the weight of an explicit cap or limiter over a pure synchronization explanation.
- The decisive, non-invasive next step is a PresentMon capture matrix at 1080p, 1440p DSR, and 4K DSR, with anti-aliasing on and off. PresentMon uses ETW and does not inject into the game.
- The in-game anti-aliasing is **Strongly supported** to be FXAA by the game's own setting name, but the shader implementation, temporal behavior, and quality remain **Unknown** until a RenderDoc capture pair (AA on versus off) is analyzed.
- Tool verdict: **RenderDoc** is the primary DX11 inspection tool, with D3D11 support Verified in its documentation. **Nsight Graphics** is the backup, since its D3D11 Frame Debugger is supported but its newer Graphics Capture and GPU Trace paths are D3D12/Vulkan only. **PIX** is D3D12-focused and reaches D3D11 only through D3D11On12, so it is not appropriate as the primary tool. **3DMigoto**, **Special K**, and **ReShade** are higher-risk injectors reserved for a later, separately approved stage.

## Research question

1. Why does Fate/Samurai Remnant appear to remain locked at exactly 60 FPS, even when the rendering resolution changes from 1080p to 1440p DSR and 4K DSR?
2. How can the game's actual DirectX 11 anti-aliasing implementation be identified, and how can its rendering pipeline be inspected safely?

The investigation stays limited to Fate/Samurai Remnant and these two questions. General Katana Engine comparisons are out of scope.

## Scope, exclusions, and constraints observed

Included:

- The user's observed frame-rate behavior and the local machine state.
- Public documentation for frame-rate measurement and DX11 capture tools.
- A ranked set of explanations and a measurement plan.
- An assessment of tools for identifying the AA pass and pipeline structure.

Excluded, and not performed:

- No game executable, memory, or game file was modified.
- No DRM was removed or bypassed.
- No graphics injector or experimental DLL was installed or run.
- No NVIDIA, Windows, or in-game graphics setting was changed.
- No AA replacement was designed or implemented.
- No third-party source code was copied.

The only actions taken were read-only queries: WMI hardware and display data, the Steam manifest, the game's registry settings, a directory listing, the save directory listing, the running process list, and `nvidia-smi`. The game's `SAVEDATA.BIN` was listed but not parsed or modified.

## Environment verified on this machine (2026-12-16)

| Item | Measured value | Source |
|---|---|---|
| GPU | NVIDIA GeForce RTX 5070 | WMI |
| GPU driver | 32.0.16.2124 Windows driver version; marketing version 621.24 | WMI, `nvidia-smi` |
| CPU | AMD Ryzen 7 5700X3D, 8 cores, 16 logical processors | WMI |
| RAM | 31.9 GB reported by the OS | WMI |
| Display | 1920x1080 active, 143 Hz reported (144 Hz class) | WMI |
| Game install | `E:\SteamLibrary\steamapps\common\FateSamuraiRemnant` | Steam manifest |
| Steam build | 15597839 | `appmanifest_1902690.acf` |
| Game content size | about 26.6 GB on disk | Steam manifest |
| Graphics API | Direct3D 11 | PCGamingWiki, Steam requirements |
| Save data | `C:\Users\alyss\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\SAVEDATA.BIN` (155,189,688 bytes) | File listing |

Notes on the environment:

- The task brief states 16 GB RAM; the operating system reports 31.9 GB. This report uses the measured value and does not base any conclusion on RAM capacity.
- No RTSS or MSI Afterburner process was running, and their default install paths were absent. **Verified** for the checked paths and process names.
- Steam and NVIDIA Overlay processes were running. The NVIDIA App is installed. **Verified**.
- The Steam launch options for AppID 1902690 are empty. The only `LaunchOptions` entry in `localconfig.vdf` belongs to AppID 3513350. **Verified**.
- The game directory contains `FateSamuraiRemnant.exe`, `steam_api64.dll`, `steam_appid.txt`, and two data directories. No ReShade, ASI loader, or `d3d11.dll` wrapper is present, so the current anti-aliasing is the game's own. **Verified** for the directory listing.

### Registry settings snapshot

Location: `HKCU\Software\KoeiTecmo\FateSamuraiRemnant\Graphic Setting` (read-only).

| Value | Data |
|---|---|
| Setting | 4 |
| Resolution | 8 |
| ScreenResolutionW | 1920 |
| ScreenResolutionH | 1080 |
| WindowMode | 1 |
| Vsync | 1 |
| FXAA | 1 |
| LOD, Terrain, Effect, Shadow, OUTLINE, DOF, SSAO, Decal, Grass, Fog, MipMap, Bloom, PARTICLE, MobCullingDistance | 1 each |
| Display | 0 |

Interpretation limits:

- The enum meanings are **Unknown**. `FXAA = 1` is consistent with anti-aliasing ON, which the user also reports, but `Vsync = 1` conflicts with the user's statement that V-Sync is OFF. Either the enum uses a different convention for some values, the setting changed after the stored value, or the user's recollection is inaccurate. Do not infer on/off from the number alone.
- `ScreenResolutionW/H` currently record 1920x1080, so the DSR runs were either reverted or not persisted.
- No frame-rate cap value exists in this registry key. A cap could still live in the save data, in the executable's defaults, or in a driver profile.

## 1. Findings on the 60 FPS behaviour

### 1.1 What was observed

User observation, not independently reproduced in this investigation:

| Rendering resolution | Reported FPS |
|---|---:|
| 1920x1080 | 60 |
| 2560x1440 (DSR) | 60 |
| 3840x2160 (DSR) | 60 |

The counter showed exactly 60 while standing still and while moving the camera in the same Shinagawa scene, including at 4K. The source of the FPS counter (in-game, NVIDIA overlay, or another tool) has not been recorded. This matters because counters differ in accuracy.

### 1.2 What the environment rules out or constrains

- **60 Hz display limit: Disproven for the current state.** The active mode is 1920x1080 at 143 Hz reported. The state during the earlier tests is Unknown.
- **RTSS or MSI Afterburner limiter: Disproven as installed software.** Neither was running or found at its default path. Other limiters are not excluded.
- **Steam launch options: Disproven.** No launch options exist for AppID 1902690.
- **In-game graphics configuration:** the registry contains no explicit FPS cap key. **Verified** for this key only.
- **NVIDIA App or driver limiter: Unknown.** The NVIDIA App is installed and its overlay is running, but its frame-rate settings could not be read programmatically and were not changed.
- **In-game frame-rate mode: Unknown active state.** PCGamingWiki documents a choice between performance mode (120 FPS maximum) and graphics mode (60 FPS maximum). **Strongly supported** as a feature that exists, not as the currently active setting.

### 1.3 Logical constraints on the explanation

- At 143 Hz, a V-Sync-locked present rate would be a divisor of the refresh, such as 143, about 71.5, about 47.7, or about 35.8 FPS. A stable 60.0 FPS is not among those rates. **Verified arithmetic**, given the 143 Hz premise. This makes a pure V-Sync explanation insufficient unless the presentation path is actually running at 60 Hz or another limiter is present.
- Exactly 60.0 FPS across three very different workloads, and while the camera moves, suggests a fixed cap rather than a GPU limit. **Hypothesis**, high confidence, because a GPU limit would normally vary with load and produce values below 60 with fluctuation.
- The 4K DSR result is the weakest evidence of headroom. 4K DSR is four times the pixels of 1080p, and a 5070 could plausibly sit near 60 FPS at 4K in this scene by coincidence. **Hypothesis** that requires GPU busy-time measurement.
- Maintaining 60 FPS does not prove performance headroom. **Verified** as a measurement principle: a frame cap hides unused GPU capacity.

## 2. Ranked explanations for the observed frame-rate ceiling

| Rank | Explanation | Supporting evidence | Evidence level | How to confirm |
|---|---|---|---|---|
| 1 | In-game 60 FPS mode or cap | PCGamingWiki documents 60 max in graphics mode and 120 max in performance mode; exact 60 at all resolutions | Mode existence **Strongly supported**; active state **Unknown** | Inspect the in-game graphics menu; change mode with approval; re-measure |
| 2 | NVIDIA App or driver frame limiter at 60 | NVIDIA App installed, overlay running; no limiter value was read | **Hypothesis** | Check NVIDIA App and NVIDIA Control Panel Max Frame Rate for global and the game profile |
| 3 | Presentation or synchronization behavior | `Vsync = 1` in the registry while the user reports OFF; borderless window mode; driver-level V-Sync override possible | **Hypothesis** | PresentMon `SyncInterval`, `PresentMode`, and frame-time distribution |
| 4 | Misleading FPS counter | Source of the counter is unrecorded; in-game counters can round or cap their display | **Hypothesis** | Compare the counter against PresentMon `MsBetweenPresents` and `MsBetweenDisplayChange` |
| 5 | Genuine GPU or CPU bottleneck | 4K DSR is a heavy workload; exact 60 at 1080p argues against a 1080p GPU limit | **Hypothesis**, low at 1080p, plausible at 4K | GPU busy and CPU busy metrics; lower settings or resolution and compare |
| 6 | Display, cable, or refresh limitation | 143 Hz is active now | **Disproven** for the current state; **Unknown** historically | Already checked with WMI |

## 3. Recommended measurement procedure

### Phase 0: documentation only (safe, no changes)

1. Photograph or screenshot every in-game graphics page: display mode, resolution, V-Sync, anti-aliasing, quality preset, and any frame-rate or performance/graphics mode option. Do not change anything yet.
2. Open NVIDIA App and NVIDIA Control Panel and record, for both global settings and the `FateSamuraiRemnant.exe` profile: Max Frame Rate, Vertical Sync, Low Latency Mode, Preferred Refresh Rate, and any power or whisper settings. Screenshots are enough.
3. Confirm the Windows display mode under Settings, System, Display, Advanced display: 1920x1080 at 144 Hz. WMI already reports 143 Hz.
4. Record which overlay or counter was used for the original 60 FPS observation.
5. Note the current registry values from the table above, in case a later approved change needs reverting.

### Phase 1: PresentMon capture (safe, no injection)

Recommended tools:

- **CapFrameX**, which wraps Intel PresentMon for capture. Set the overlay renderer to **Off** so that nothing is injected into the game. RTSS is only needed for the overlay, not for capture. The capture service itself is PresentMon-based.
- Alternatively, the **PresentMon** console application from Intel's GitHub release. The exact timed-capture flag depends on the version, so confirm with `PresentMon --help`. A typical invocation starts from `PresentMon --process_name FateSamuraiRemnant.exe --output_file <name>.csv`.
- **NVIDIA FrameView** is another PresentMon-based option if it is already installed.

Capture matrix, 90 to 120 seconds per run:

| Run | Resolution | In-game AA | Purpose |
|---|---|---|---|
| 1 | 1920x1080 | ON | Baseline, current configuration |
| 2 | 1920x1080 | OFF | AA cost and shader difference |
| 3 | 2560x1440 DSR | ON | Higher workload, preferred everyday quality |
| 4 | 2560x1440 DSR | OFF | Compare |
| 5 | 3840x2160 DSR | ON | Heavy workload |
| 6 | 3840x2160 DSR | OFF | Compare |
| 7 (after approval) | 1280x720 or lowest settings | OFF | Control: if FPS stays at 60, a cap is confirmed |

Scene protocol for every run, same save and location:

1. Stand still for 30 seconds.
2. Rotate the camera through a fixed path for 30 seconds.
3. Walk through the same short route for 30 to 60 seconds.

Metrics to read from the CSV:

| Metric | What it answers |
|---|---|
| `MsBetweenPresents` | Rendered frame time and presented FPS |
| `MsBetweenDisplayChange` | Actually displayed FPS |
| `MsCPUBusy` | CPU time per frame before present |
| `MsGPUBusy` | GPU active time per frame |
| `SyncInterval` | Whether the application or driver requested V-Sync-like sync |
| `PresentMode` | Whether presentation is hardware flip, composed flip, or a copy path |
| `AllowsTearing` | Whether tearing is permitted |
| `Dropped` (where available) | Frames dropped before display |

Interpretation:

| Observation | Meaning |
|---|---|
| Presented FPS about 60, frame times flat near 16.7 ms, GPU busy far below 16.7 ms at all resolutions | Explicit cap or limiter |
| `SyncInterval` of 1 or more although in-game V-Sync is off | Driver or engine forcing synchronization |
| `PresentMode` is composed flip (borderless through DWM) | Windowed presentation path; informative for latency but not by itself a 60 cap at 143 Hz |
| GPU busy close to frame time at 4K only | GPU-bound at 4K, not capped there |
| CPU busy close to frame time with low GPU busy, one core near saturation | CPU main-thread bound |
| Counter shows 60 while PresentMon shows more than 60 | Counter artifact |
| Displayed FPS below presented FPS | Presentation or dropped-frame problem |

### Phase 2: utilization and frame-time consistency

- GPU utilization, clocks, and power: NVIDIA overlay (Alt+R) or the CapFrameX sensor log. CapFrameX uses its own hardware monitoring library, not RTSS.
- CPU: per-core utilization from Task Manager or the CapFrameX sensor log. A single saturated thread with low GPU busy indicates a main-thread limit.
- Frame-time consistency: 1 percent and 0.1 percent lows from CapFrameX, plus the frame-time plot. Look for periodic spikes, which indicate stutter rather than a clean cap.

### Phase 3: controlled toggles (requires approval, not performed)

Each item changes the user's configuration, so it must be approved and reverted afterwards:

1. Switch the in-game performance/graphics mode, if present, and re-measure.
2. Switch borderless to exclusive fullscreen and re-measure.
3. Set the NVIDIA Max Frame Rate to off (or 144) and re-measure.
4. Toggle V-Sync in the game and in the driver separately, one at a time.

Do not combine changes in a single run. Record each change and its result.

## 4. Investigation B: DirectX 11 rendering pipeline and AA inspection

### 4.1 Short answer

A DX11 frame capture is the correct method in principle, and it can answer all seven questions. Compatibility with this specific game and its DRM build is **Unknown**, and every capture tool injects a DLL at launch. That injection is why this report proposes captures only after explicit approval, even though no game file would be modified.

### 4.2 Questions and where to look in a capture

| Question | Where to look | What a result would mean |
|---|---|---|
| 1. Can the pipeline be inspected through a DX11 capture? | RenderDoc D3D11 capture of `FateSamuraiRemnant.exe` | A successful capture lists every draw, dispatch, shader, and resource |
| 2. Can the AA pass or shaders be identified? | Event list after the opaque scene and before UI, full-screen draws, shader hashes, bound textures | A dedicated post pass reading the color buffer is the AA candidate |
| 3. Can passes be compared with AA on and off? | Two captures of the same scene, one per AA state | Added or removed passes and changed shader hashes isolate the AA work |
| 4. Is the depth buffer accessible? | Resource list and bindings in the capture; for runtime, ReShade Generic Depth | In a capture the depth texture is visible by construction. Runtime depth access is a separate question, **Unknown** until tested |
| 5. Are motion vectors available? | Search for screen-size R16G16_FLOAT or similar velocity textures bound to temporal passes | A velocity buffer indicates temporal reprojection |
| 6. Does the game use temporal sampling or accumulation? | History textures, ping-pong color targets, per-frame projection jitter | History plus jitter plus a resolve pass indicates TAA-style accumulation |
| 7. Is the pipeline forward, deferred, or hybrid? | MRT count and formats after the opaque pass, G-buffer contents, lighting pass structure, depth prepass | Multiple large MRT targets with albedo/normal/roughness indicate deferred or hybrid. Repeated per-light draws with a single target indicate forward |

### 4.3 Tool assessment

| Tool | Mechanism | Usefulness for this game | Compatibility evidence | Risks and limitations | Verdict |
|---|---|---|---|---|---|
| [RenderDoc](https://renderdoc.org/) | Launches or injects `renderdoc.dll`, captures a frame, replays it offline | High: event list, pipeline state, textures, shaders, depth, resource history. D3D11 up to 11.4 is supported | D3D11 support **Verified** by the official FAQ. FateSR compatibility **Unknown** | Injection can crash the game; overlays can conflict; 4K captures are very large; Steam games may need to be launched through Steam with child-process capture | Primary tool, with approval |
| [NVIDIA Nsight Graphics](https://developer.nvidia.com/nsight-graphics) | Injects capture libraries at launch, Frame Debugger and live analysis | High for D3D11: Frame Debugger, pixel history, shader editing, resource inspection | D3D11 Frame Debugger **Verified** by NVIDIA docs. Newer Graphics Capture and GPU Trace are D3D12/Vulkan only. FateSR compatibility **Unknown** | Same injection risks; GPU Trace cannot be used on a D3D11 title | Backup tool, with approval |
| [PIX on Windows](https://devblogs.microsoft.com/pix/) | D3D12 capture and replay; D3D11 only by forcing D3D11On12 | Low for a native DX11 game: forcing D3D11On12 changes the API path and has documented limitations | Microsoft documents that PIX is D3D12-focused and captures D3D11 through D3D11On12 only. **Verified** | The capture no longer reflects the game's native D3D11 path; event mapping is indirect | Not recommended for this investigation |
| [3DMigoto](https://github.com/bo3b/3Dmigoto) | `d3d11.dll` wrapper with frame analysis and shader hunting | Very high for shader-level AA identification once a capture is understood | General D3D11 support **Verified** by the project. FateSR compatibility **Unknown** | Injects into the game; shader hunting can crash or hang; DRM interactions possible; higher effort | Stage 2 only, separate approval |
| [Special K](https://wiki.special-k.info/) | `dxgi`/`d3d11` injector with shader and texture dump, flip model, HDR | Medium: useful for dumping shaders or testing presentation, but heavier than a capture | D3D11 support **Strongly supported** by its documentation. FateSR compatibility **Unknown** | Persistent injection while installed; can change presentation behavior; conflicts with overlays | Not a first step |
| [ReShade](https://reshade.me/) | Post-process injector with add-on support | Medium for runtime depth testing; low for inspecting the game's own pipeline | Generic Depth add-on is included in add-on builds. FateSR depth access **Unknown** | Injects into the game; depth heuristics can fail; not a pipeline inspector | Only if runtime depth access must be answered before a capture |
| PresentMon | ETW capture of present events, no injection | High for the 60 FPS question; none for pipeline inspection | Mechanism **Verified** by its documentation and CapFrameX's description | Needs administrator rights; no shader or resource detail | First step, no approval needed beyond running the tool |
| GPU-Z, HWiNFO64, NVIDIA overlay | Sensor monitoring | Medium for utilization and clocks | Standard tools | Some use kernel drivers; keep to the minimum needed | Optional for Phase 2 |

### 4.4 Capture and analysis checklist (after approval)

1. Capture at 1080p first, not 4K, to keep files manageable.
2. Disable Steam and NVIDIA overlays for the capture session.
3. Load the same save, stand in the same spot, and capture one frame with AA ON.
4. Repeat with AA OFF without moving the camera.
5. In RenderDoc, record the swapchain size, format, and sample count. A sample count above 1 would indicate MSAA.
6. Record the depth-stencil format and size, and whether it is bound during the AA pass.
7. List every screen-size texture and its format. Flag ping-pong color targets, history buffers, and potential velocity buffers.
8. Walk the event list from the opaque scene to the final present. Note each full-screen pass, its pixel shader hash, and its input textures.
9. Diff the ON and OFF captures: added or removed events, changed shader hashes, changed clear or resolve operations.
10. Inspect the G-buffer structure to classify forward, deferred, or hybrid.
11. Compare projection matrices across two consecutive frames to detect jitter.
12. Write the findings into a follow-up report. Do not copy shaders or game assets into the repository.

### 4.5 DRM and runtime safety

The installation has `steam_api64.dll` and `steam_appid.txt`, which indicate the Steam DRM wrapper. No anti-cheat was observed, but its absence is not proven. Capture tools inject at process start and can destabilize a protected or wrapped executable. The safe sequence is: obtain approval, use the legitimate Steam installation, never modify the executable, capture at low resolution first, keep captures outside the repository, and stop if the game or DRM behaves unexpectedly. Running the game with a modified or DRM-stripped executable is out of scope for this project.

## 5. What is known and unknown about the AA implementation

| Statement | Evidence level | Basis |
|---|---|---|
| The game has an in-game anti-aliasing toggle | **Verified** | PCGamingWiki; user comparison showed a subtle difference |
| The setting is stored under the registry value name `FXAA` | **Verified** | Direct read of `HKCU\Software\KoeiTecmo\FateSamuraiRemnant\Graphic Setting` |
| The AA is likely an FXAA-family post-process filter | **Strongly supported** | The game's own setting name, plus the subtle visual difference typical of post-process AA |
| The exact shader implementation, pass count, and vendor variant | **Unknown** | No capture analyzed |
| Whether the AA is temporal or accumulates history | **Unknown** | No history or velocity data inspected |
| Whether the AA uses the depth buffer | **Unknown** | No bindings inspected |
| Whether MSAA is used anywhere | **Unknown** | Backbuffer sample count not inspected |
| Whether motion vectors exist | **Unknown** | No capture analyzed |
| The AA's performance cost | **Unknown** | No AA on/off frame-time comparison yet |
| Whether the AA runs before or after UI composition | **Unknown** | No pass ordering inspected |

Explicit non-claim: this report does not assert that the shader is NVIDIA FXAA, SMAA, TAA, or any other specific technique. The setting name is evidence about intent, not proof about implementation.

## 6. Recommended next experimental steps

1. **Measure first, safely.** Run the PresentMon matrix from Phase 1 at the current settings. This distinguishes a cap from a bottleneck or a counter artifact without injecting anything.
2. **Read the driver settings.** Check NVIDIA App and Control Panel for Max Frame Rate, V-Sync, and refresh preferences, and record the in-game graphics pages.
3. **Locate the cap, if one exists.** If PresentMon shows a flat 60 with low GPU busy, test the identified limiter or mode with approval and re-measure.
4. **Then capture AA.** With approval, take a RenderDoc pair at 1080p, AA ON and OFF, and analyze the pass list, shader hashes, depth binding, history textures, and G-buffer.
5. **Use Nsight Graphics only if RenderDoc fails** on this build or DRM configuration.
6. **Leave 3DMigoto, Special K, and ReShade out of scope for now.** They are only justified if the capture leaves a specific question unanswered.

## 7. Risks and unresolved questions

### Risks

- Capture tools inject code into the game process and can crash it or interfere with Steam DRM. They do not modify game files, but they are not risk-free.
- Large captures at 1440p or 4K can consume many gigabytes. Start at 1080p.
- Changing in-game or driver settings to test a cap alters the user's configuration and needs approval plus a documented revert.
- The `Vsync = 1` registry value may not match the current UI state. Do not change it without a backup.
- The save data file must not be modified. Settings may also live inside it, but it is not safe to parse or edit in this task.
- Public reports about the game may predate the installed build or the current driver. The machine has driver version 621.24, which is recent.
- No anti-cheat was observed, but its absence is not proven.

### Unresolved questions

1. Is there an in-game 60/120 FPS mode in this build, and where is it stored?
2. Does `Vsync = 1` mean on, off, or something else, and what is the effective sync state?
3. Is the NVIDIA App or driver applying a 60 FPS limit?
4. Is the FPS counter accurate, and which counter was used?
5. Is the 4K DSR run GPU-bound at 60, or capped like the others?
6. Is the AA actually NVIDIA FXAA, a custom FXAA-like shader, or another technique?
7. Does the AA pass run before or after the UI?
8. Is depth accessible at runtime through ReShade's Generic Depth?
9. Are motion vectors present, and is there any temporal accumulation?
10. Is the renderer forward, deferred, or hybrid?
11. Does RenderDoc successfully capture this game's DRM-wrapped executable?
12. Did DSR change the effective refresh rate during the earlier tests?

## Final recommendation

Run the **PresentMon capture matrix first**, at the current settings. It is the safest and most informative experiment: no injection, no game modification, no setting changes. It will establish the actual presentation rate, frame-time consistency, GPU busy time, CPU busy time, sync interval, and present mode at each resolution, which is exactly what is needed to decide whether the 60 FPS observation is a genuine cap, a synchronization effect, a bottleneck, or a counter artifact.

Only after those results are reviewed should the project request approval for a RenderDoc capture pair to identify the AA pass. Do not install injectors, do not change settings, and do not implement any AA replacement before the measurements resolve the two questions.

## References

All URLs accessed 2026-12-16 unless stated otherwise.

- PCGamingWiki, Fate/Samurai Remnant: <https://www.pcgamingwiki.com/wiki/Fate/Samurai_Remnant>
- Steam store page, AppID 1902690: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>
- Official Japanese rendering page: <https://www.gamecity.ne.jp/fate-sr/products/rendering.html>
- Steam discussion, higher resolution and render scaling: <https://steamcommunity.com/app/1902690/discussions/0/3884974596976482234/>
- Steam discussion, cutscene skipping with driver AA overrides: <https://steamcommunity.com/app/1902690/discussions/0/3884974596973702460/>
- Companion audit in this repository: [katana-engine-ecosystem-audit-001.md](katana-engine-ecosystem-audit-001.md)
- PresentMon, README and CSV metric definitions: <https://github.com/GameTechDev/PresentMon>
- CapFrameX (uses PresentMon for capture; RTSS only for overlay): <https://github.com/CXWorld/CapFrameX> and <https://www.capframex.com/docs>
- RenderDoc documentation, FAQ and capture dialog: <https://renderdoc.org/docs/getting_started/faq.html> and <https://renderdoc.org/docs/window/capture_attach.html>
- RenderDoc and Steam capture workflow (community write-up): <http://peterhanshawart.blogspot.com/2019/07/renderdoc-and-steam-capturing-steam.html>
- NVIDIA Nsight Graphics documentation: <https://docs.nvidia.com/nsight-graphics/> and <https://developer.nvidia.com/nsight-graphics>
- PIX on Windows, capturing D3D11 apps with D3D11On12: <https://learn.microsoft.com/en-us/windows/pix/gpu-captures/capture-d3d11-apps>
- 3DMigoto: <https://github.com/bo3b/3Dmigoto>
- Special K wiki: <https://wiki.special-k.info/>
- ReShade: <https://reshade.me/>
- ReShade Generic Depth add-on explanation: <https://guides.martysmods.com/reshade/depth/>
- NVIDIA App: <https://www.nvidia.com/en-us/software/nvidia-app/>
- Intel PresentMon metric notes as used by FrameView: <https://images.nvidia.com/content/geforce/technologies/frameview/frameview-2-0-user-guide-web-version.pdf>
