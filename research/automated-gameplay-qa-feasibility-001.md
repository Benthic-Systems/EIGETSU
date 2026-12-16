# Automated Gameplay, Visual, and Performance QA Feasibility for Fate/Samurai Remnant (PC)

| Field | Value |
|---|---|
| Report ID | research-automated-gameplay-qa-feasibility-001 |
| Date | 2026-12-16 |
| Game edition/build | Fate/Samurai Remnant, Steam AppID 1902690, installed build 15597839, executable FileVersion 1.0.0.0 (per prior reports) |
| Status | Draft for review |
| Companion reports | [Rendering and frame-rate investigation 001](rendering-and-frame-rate-investigation-001.md), [RenderDoc capture preparation 001](renderdoc-capture-preparation-001.md) |
| Scope | Whether development agents in this environment can perform repeatable gameplay, visual, and performance testing on the Windows PC version, under the stated non-invasive restrictions |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**. Capabilities are additionally tagged **Confirmed** (directly exercised in this task) or **Theoretical** (not exercised, reasoned from documentation or environment inspection).

## Executive summary

- **No dedicated desktop-control or "computer use" tool exists in the agent environment.** The agent has a shell, Python 3.14, and the in-app browser (web pages only). Desktop input and capture are achievable only through general-purpose scripting (Python + `ctypes` against the Win32 API). This is **Confirmed**.
- **Keyboard and mouse input simulation is feasible.** `SendInput` (user32) was invoked successfully and returned success (1 input injected) with a zero-delta mouse move. This is **Confirmed** and non-invasive.
- **Screenshot capture is feasible without injection.** A full virtual-screen capture via `BitBlt` + `GetDIBits` into Pillow succeeded, producing a valid PNG. `PrintWindow` also returned success (1) for a target window. ShareX 22.5 is installed and has produced screenshots in this environment. This is **Confirmed**.
- **Controller input simulation is not available.** No virtual-controller driver (ViGEmBus, vJoy, or equivalent) or emulation software is installed, and `SendInput` does not carry gamepad reports. XInput/DirectInput DLLs exist for reading state only. This is **Confirmed absent** for simulation; reading a physical controller's state is **Theoretical/possible but not tested**.
- **Performance telemetry is available without injection.** NVIDIA FrameView SDK 1.9 ships `PresentMon_x64.exe`, which supports `--process_name`, `--output_file`, `--timed`, `--hotkey`, `--session_name`, and `--terminate_after_timed`. Windows Performance Recorder (`wpr.exe`) is also present. This is **Confirmed**.
- **Visual comparison tooling is partially available.** Pillow 13.0 and NumPy 2.5.5 are installed and can implement pixel difference, SSIM-like metrics, and histograms. No dedicated image-diff or OCR package is installed. This is **Confirmed** for the libraries; the comparison procedure itself is **Theoretical** (not yet implemented).
- **Gameplay automation is not recommended.** It would require the game to be running and foreground, with calibrated input timing and image recognition, and it is prohibited by the task restrictions and by the project's non-invasive policy. It is **Theoretical** at best and high-risk for focus, fullscreen, and input-capture reasons.
- **Visual and performance QA are feasible now** using non-invasive capture and PresentMon, provided a human launches the game and places it in a known state. **Gameplay automation is not feasible or advisable** under the current policy and environment.
- **Multiple agents cannot safely drive the same game instance concurrently.** PresentMon supports distinct `--session_name` values, but there is only one game process and one input queue. Parallel agents should divide *analysis* work, not input control.

## Research questions

1. What desktop-control, observation, and telemetry capabilities do agents in this environment actually have?
2. Can Fate/Samurai Remnant be controlled reliably through ordinary desktop input, including menu navigation and repeatable routes?
3. How can non-invasive screenshots and image comparison be organized for AA and resolution testing?
4. Which performance metrics and tools are available, and what should a standardized performance test look like?
5. What testing architecture separates development changes from independent QA validation, including regression and failure reporting, and can multiple agents share testing safely?

## Scope and exclusions

Included:

- Capabilities of the agent environment as it exists on this machine (verified by direct exercise where possible).
- Non-invasive tools already installed or available through the OS.
- A proposed workflow, file organization, and comparison procedure.
- A testing architecture that respects the project's evidence-first, non-invasive policy.

Excluded, and not performed:

- The game was **not launched**. No game process was started, and no gameplay was performed.
- No software, driver, or injector was installed.
- No DLL injection, hooking, memory inspection, or asset extraction was performed.
- No game files, registry values, or save data were modified.
- No system settings were changed.
- No automated gameplay was performed.

All capability claims below are labelled **Confirmed** (exercised in this task) or **Theoretical** (not exercised).

## Environment verified on this machine (2026-12-16)

| Item | Value | Source |
|---|---|---|
| OS | Windows (build 26100) | `Get-ComputerInfo`/WMI (prior report) |
| CPU | AMD Ryzen 7 5700X3D, 8 cores / 16 threads | WMI (prior report) |
| GPU | NVIDIA GeForce RTX 5070, driver 621.24 | WMI, `nvidia-smi` (prior report) |
| Display | 1920x1080 @ 143 Hz reported (144 Hz class); 3 displays attached (virtual desktop 3000x3000) | WMI, WinForms screen data (prior report + this task) |
| Python | 3.14.8 (Miniconda) | `python --version` (this task) |
| Pillow | 13.0.0 | import (this task) |
| NumPy | 2.5.5 | import (this task) |
| ShareX | 22.5.0 | file version (this task) |
| OBS Studio | 33.0.3 | file version (this task) |
| PresentMon (FrameView SDK) | 1.9.12728.0 | file version (this task) |
| Windows Performance Recorder | present (`wpr.exe`) | path check (this task) |
| Game install | `E:\SteamLibrary\steamapps\common\FateSamuraiRemnant` | Steam manifest (prior report) |
| Steam build | 15597839 | appmanifest (prior report) |
| Game settings (registry) | `HKCU\Software\KoeiTecmo\FateSamuraiRemnant\Graphic Setting`: `WindowMode=1`, `Vsync=1`, `FXAA=1`, `ScreenResolutionW/H=1920x1080` | registry read (prior report) |

No game file, memory, or process was touched in this task.

## 1. Agent desktop capabilities

### 1.1 Confirmed capabilities

| Capability | Evidence | Notes |
|---|---|---|
| Shell execution (PowerShell/cmd) | Used throughout this and prior tasks | Working directory `C:\FateSR`; can run arbitrary commands |
| Python 3.14 with ctypes | `ctypes.windll.user32`/`gdi32` loaded; metrics queried | No admin elevation required for basic calls |
| Keyboard/mouse input injection | `SendInput` returned `1` for a zero-delta relative mouse move | Win32 `SendInput`; `INPUT`/`MOUSEINPUT`/`KEYBDINPUT` structures constructed manually |
| Full-screen screenshot | `BitBlt` from `GetDC(0)` to a compatible bitmap, read via `GetDIBits`, saved as PNG with Pillow; virtual screen 3000x3000 captured | **Confirmed**; captures all monitors |
| Window enumeration | `EnumWindows` listed top-level windows including titles | **Confirmed** |
| Foreground-window query | `GetForegroundWindow` returned the active window handle | **Confirmed** |
| Window-targeted capture | `PrintWindow` returned `1` for a target window handle | **Confirmed** mechanism; one test hit a 1x1 client (minimized/hidden window), so real-window validation is still needed |
| File I/O and image processing | Pillow + NumPy available; PNG read/write tested indirectly | **Confirmed** libraries |
| Installed capture tools | ShareX 22.5, OBS 33.0.3, PresentMon 1.9 present and runnable | **Confirmed** by file version and `--help` |

### 1.2 Confirmed absent / not available

| Capability | Finding | Basis |
|---|---|---|
| Dedicated "computer use" or desktop-control tool | None in the agent tool catalog; only `shell`, `execute`, and the in-app `browser.*` tools | Tool search and skill review |
| Desktop-control MCP server | None configured in `opencode.json` | Config read |
| Virtual controller / gamepad emulation driver | No ViGEmBus, vJoy, or equivalent; no emulation software; `SendInput` has no gamepad report type | Filesystem and service search |
| OCR library | No Tesseract/EasyOCR installed | Import check |
| Dedicated image-comparison library | No SSIM/OpenCV/scikit-image installed | Import check |
| UI Automation client library | No `comtypes` or `win32com` installed | Import check (UIA is reachable via raw COM, but not tested) |

### 1.3 Theoretical capabilities (not exercised)

| Capability | Status | Notes |
|---|---|---|
| UI Automation via raw COM (`IUIAutomation`) | **Theoretical** | Reachable through `ctypes`/`CoCreateInstance` because Windows ships UIAutomationCore, but no code was written or run. Would be needed for robust control identification. |
| DirectInput/XInput state reading | **Theoretical** | DLLs exist; a Python wrapper could read controller state, but none was tested. |
| Window focus/activation (`SetForegroundWindow`, `ShowWindow`) | **Theoretical** | Standard Win32 calls; not exercised. Needed for targeting the game but may be blocked by focus-stealing prevention. |
| Clipboard-based text entry | **Theoretical** | Not needed; `SendInput` keyboard events cover text. |
| Multi-monitor coordinate targeting | **Theoretical** | Virtual screen is 3000x3000 (3 monitors); game window position must be located per run. |

### 1.4 Permission and environment restrictions

- The agent runs as the interactive user (`alyss`); no elevation was requested or used. PresentMon may require administrator rights for ETW tracing (`--restart_as_admin` is offered by the tool).
- No UAC prompt automation was attempted; an elevated game or tool would block automated input.
- The agent has no persistent "computer use" permission; all desktop actions are improvised through shell/Python and are therefore less reliable than a purpose-built automation stack.
- The in-app browser tool only drives Chromium tabs, not native applications.

## 2. Game testing feasibility

### 2.1 Controlling the game through ordinary desktop input

**Feasible in principle, fragile in practice.** Confirmed pieces: `SendInput` works and screenshots can be read. Unconfirmed pieces: whether Fate/Samurai Remnant accepts injected input while focused, and whether it uses Raw Input/DirectInput that may bypass or alter `SendInput` delivery.

Relevant game state from prior reports:

- Stored mode is `WindowMode = 1` (borderless/windowed-style; exact semantics undocumented).
- The game's resolution list reportedly follows the active desktop resolution.
- V-Sync registry value `1` conflicts with the user's "V-Sync off" report, so the effective presentation state is **Unknown**.
- No anti-cheat was observed in the game directory, but its absence is not proven.

Limitations to expect:

| Limitation | Impact | Evidence level |
|---|---|---|
| Fullscreen-exclusive mode may capture input at a low level and ignore or reorder injected events | High | **Hypothesis** (common for DX11 borderless/fullscreen) |
| Focus stealing / foreground lock | Medium | **Strongly supported** (Windows enforces foreground rules) |
| Input timing and repeat rates | High | **Hypothesis** (game-dependent) |
| Raw Input / DirectInput may bypass `SendInput` translation | Medium | **Hypothesis** (untested for this title) |
| Overlay conflicts (NVIDIA Overlay, Steam Overlay) | Medium | **Verified** that NVIDIA Overlay is running |
| Anti-cheat or DRM interference | High if present | **Unknown** (no anti-cheat observed, not proven absent) |

### 2.2 Menu navigation and repeatable gameplay routes

**Theoretical only.** Reliable menu navigation would require:

- A calibrated map of menu positions or image templates (buttons, highlights).
- Deterministic timing (frame pacing, animation durations).
- State detection from screenshots (OCR or template matching), neither of which is installed.
- A way to reset to a known state (save/load or restart) without modifying saves.

Given the policy (no game modification, no saves touched, no automated gameplay), the practical position is:

- **Agents should not perform gameplay.** They can prepare, capture, measure, and analyze.
- **A human operator** drives the game to a designated scene/state, announces it, and the agent captures and measures.
- **Repeatable routes** are defined as *procedures for a human* (which save, which location, which camera path, which settings), recorded in the experiment log, not executed by an agent.

This keeps the work inside the non-invasive boundary while still enabling repeatable visual and performance comparisons.

## 3. Screenshot and visual QA

### 3.1 Non-invasive capture options (confirmed available)

| Method | Invasiveness | Strengths | Limitations |
|---|---|---|---|
| Python `BitBlt`/`PrintWindow` (ctypes) | None (GDI read) | Scriptable, full control over region and filename, multi-monitor aware | Requires window location; may capture compositor scaling; untested on the game window |
| ShareX 22.5 | None | Hotkeys, region/fullscreen/window modes, auto-naming, history DB | GUI-driven; CLI arguments not verified in this task |
| OBS Studio 33.0.3 | None | Video + frame capture, replay buffer | Heavier; not frame-accurate for still comparison |
| Game's own screenshot key (if any) | None | Pixel-perfect final image | Unknown whether the game has one; output location unknown |
| OS Snipping Tool / PrintScreen | None | Built-in | Not scriptable |

Recommendation: use the Python capture script as the primary automated tool (deterministic filenames and regions), with ShareX as a manual fallback and OBS for video evidence.

### 3.2 Proposed capture script capabilities (to be implemented, not in this task)

- Enumerate windows, find the game by title or by executable, record its client rect.
- Capture the client area via `PrintWindow` (client-only) to avoid window chrome and other monitors.
- Save PNG with a deterministic name.
- Optionally capture the full virtual screen for multi-monitor context.
- Log timestamp, window rect, monitor, and game settings alongside the file.

All of these are achievable with the confirmed Win32 calls; none requires injection.

### 3.3 Automatic file naming and test organization

Proposed layout under the repository (captures are already gitignored for media; keep them outside the repo or in an ignored folder):

```
qa/
  captures/
    YYYY-MM-DD/
      <test-id>/
        <run-id>/
          001_1080p_aa-on_baseline.png
          002_1080p_aa-off_baseline.png
          ...
  results/
    <test-id>/
      run-001.csv          # PresentMon output
      summary.json         # metrics + image metrics
      notes.md             # human observations
  templates/
    capture-manifest.json
```

Naming convention: `{seq:03d}_{resolution}_{aa-state}_{scene}_{variant}.png`, for example `003_2560x1440_aa-on_shinagawa-camA.png`. Resolution should reflect the *presented* (swapchain) size where known, otherwise the configured in-game resolution plus a note that it is unverified (per the corrected DSR assumption in the RenderDoc preparation report).

Manifest fields (JSON): test ID, date/time, game build, driver version, display mode, in-game settings snapshot (registry values), scene identifier, camera path description, capture method and tool version, file list, and operator name.

### 3.4 Repeatable image comparison for AA and resolution testing

Available now (confirmed libraries): Pillow + NumPy. Proposed procedure:

1. **Alignment.** Captures must be same resolution and same framing. Use window-client capture to avoid compositor scaling; if resolutions differ, compare only within the same resolution.
2. **Pixel metrics (NumPy).**
   - Mean absolute difference (MAD) and RMS between AA-on/AA-off pairs.
   - Per-channel histograms to detect tonal shifts.
   - Edge-strength metric: gradient magnitude (Sobel via a small NumPy kernel) summed over the image; AA should reduce high-frequency edge energy.
3. **Region-of-interest (ROI) analysis.** Define ROIs (fences, foliage, text, UI) in a coordinate file; compute metrics per ROI to avoid averaging away localized differences.
4. **Perceptual-ish metrics (without extra libraries).** Implement a simplified SSIM or use mean-structural comparison; document that it is an approximation, not a standard implementation.
5. **Thresholds.** Declare a pass/fail threshold per metric in the test plan before running (e.g., "AA-on edge energy <= 0.85 of AA-off edge energy in ROI-edges"). Avoid post-hoc thresholds.
6. **Reporting.** Store metrics in `summary.json` and a side-by-side montage PNG (Pillow) for human review. Montages are generated, not captured, so they are safe to commit if small.

What this cannot establish (theoretical/limits):

- Which shader or pass produces the difference (requires an authorized capture, currently withdrawn).
- Whether the AA runs before or after UI (needs pixel comparison of UI regions across AA states; feasible with this method, but only an indicator).
- MSAA sample counts (not visible in screenshots).

## 4. Performance measurement

### 4.1 Available tools (confirmed)

| Tool | Type | Use |
|---|---|---|
| PresentMon 1.9 (FrameView SDK) | Non-injecting ETW | Frame times, present mode, sync interval, GPU/CPU busy time, dropped frames |
| Windows Performance Recorder (`wpr.exe`) | Non-injecting ETW | Deeper CPU/GPU queue tracing (heavier) |
| NVIDIA Overlay (running) | Injected overlay | Real-time FPS readout (already present; not controlled by the agent) |
| OBS Studio | Capture | Video evidence; not a metric source |

CapFrameX is **not installed** (confirmed absent). FrameView (consumer overlay app) is **not installed** as a standalone app; only the SDK is present.

### 4.2 Useful metrics

From PresentMon CSV:

- `MsBetweenPresents` (rendered frame time / presented FPS)
- `MsBetweenDisplayChange` (displayed FPS)
- `MsCPUBusy`, `MsGPUBusy`
- `SyncInterval`, `PresentMode`, `AllowsTearing`
- Dropped frames (where available)
- 1% / 0.1% lows (derived)

Derived by the agent: mean/median/P95/P99 frame time, FPS, frame-time variance, stutter count (frames exceeding 1.5x median by more than N consecutive), and GPU/CPU busy ratios.

### 4.3 Standardized performance test (proposed)

Prerequisites (human): game running, known settings, known scene, no other heavy workloads.

1. **Record configuration.** Save registry snapshot and in-game settings photos. Record driver version, display mode, and active monitors.
2. **Warm up.** 60 seconds in the scene; discard.
3. **Capture.** PresentMon:
   ```
   PresentMon_x64.exe --process_name FateSamuraiRemnant.exe --output_file <run>.csv --timed 120 --terminate_after_timed
   ```
   Use `--session_name <test-id>` to allow distinct traces; use `--delay` if a warm-up capture is desired.
4. **Scene protocol (fixed, human-operated).** 30 s stand still, 30 s fixed camera rotation, 60 s fixed walk route. Same save and location every run.
5. **Repeat.** Minimum 3 runs per configuration; report median and spread.
6. **Matrix.** Resolution (1080p, 1440p DSR, 4K DSR if actually active) x AA (on/off) x settings preset, one change per run.
7. **Analysis.** Agent computes metrics, flags anomalies (flat frame times with low GPU busy => cap; spikes => stutter), and writes `summary.json` + a frame-time plot (matplotlib is not installed; use a CSV + a small HTML/SVG or a Python script with Pillow to draw a simple plot, or rely on CapFrameX-style analysis manually). Note: matplotlib is **not confirmed installed**; if plotting is desired, either install it (requires approval) or use a text/CSV report.

Confidence note: the 4K DSR state is **Unknown** (corrected in the RenderDoc preparation report). The test must record both the desktop mode and the in-game resolution and must not assume 4K presentation.

## 5. Testing architecture

### 5.1 Roles

- **Development agent (Dev).** Implements changes (e.g., a mod or config tooling), produces a build/change manifest, and writes a test request describing expected visual/performance impact and regression risks.
- **QA agent (independent).** Does not trust the Dev's claims. Independently captures baseline and post-change data using the standardized procedures, computes metrics, and reports pass/fail with evidence.
- **Human operator.** Launches the game, applies approved changes, places the game in the required state, and confirms no policy violation. Agents never launch the game or change settings themselves.

### 5.2 Workflow

1. Dev opens a change record (git commit/branch + manifest: files changed, settings touched, expected effect).
2. QA creates a test plan from the manifest and the baseline matrix.
3. Human applies the change to a copy/test profile if possible, or to the live install only with approval and a documented revert.
4. Human runs the game to the designated scene; QA agent triggers capture (PresentMon timed capture, screenshot sequence) via shell commands, or instructs the human to press a hotkey.
5. QA computes metrics and image differences, compares against thresholds, and writes a report.
6. If fail, QA files a failure report (see 5.4) and the change is reverted or revised.
7. If pass, results are archived with the change record.

### 5.3 Regression testing

- Maintain a golden baseline set: captures + PresentMon CSVs + metrics for the stock game at each tested configuration, stored with version metadata.
- After any change, re-run the same matrix and diff metrics (frame time, edge energy, ROIs) against the golden set with tolerance bands.
- Re-run on driver/game updates, since the baseline can shift.
- Track the registry settings snapshot; a change in `FXAA`, `Vsync`, `WindowMode`, or resolution invalidates the baseline.

### 5.4 Failure reporting

A failure report should include:

- Test ID, date, operator, game build, driver, display mode.
- Change under test (commit/hash) and whether it was applied.
- Exact steps and scene.
- Captured files (screenshots, CSVs) with paths.
- Metric deltas vs baseline and the threshold that was breached.
- Observed artifacts (with screenshot references).
- Suspected cause (hypothesis, not conclusion) and recommended next step.
- Whether the change was reverted and how.

### 5.5 Multiple agents and separate testing sessions

| Question | Answer |
|---|---|
| Can multiple agents capture simultaneously? | **No for input control.** One game instance, one input queue. Concurrent SendInput would interleave and corrupt the run. |
| Can multiple agents analyze in parallel? | **Yes.** PresentMon CSVs, screenshots, and manifests can be split across agents for metric computation and image comparison. |
| Can multiple PresentMon sessions run? | **Yes, technically** via distinct `--session_name` values, but only one should target the game process; others would duplicate data. |
| Can agents share a machine for testing? | **Not safely for gameplay.** Use one designated tester agent per machine/session; others do analysis. |
| Can separate machines/VMs be used? | **Theoretically better**, but VMs may lack GPU passthrough and would not represent the target hardware. Not tested. |

Recommendation: designate a single "tester" agent per physical machine; all other agents are "analysts" consuming artifacts. Artifacts are exchanged through the repository or a shared folder, never through simultaneous input.

## 6. Practical first testing workflow (recommended)

This is the smallest useful, fully non-invasive workflow that can be executed once the user approves.

1. **Baseline documentation (no game launch by the agent).** Human photographs the in-game graphics pages and records NVIDIA App/Control Panel settings (per the prior report's Phase 0). Agent stores these references.
2. **Performance baseline.** Human launches the game, goes to the Shinagawa scene, and the agent runs PresentMon with `--timed 120` for at least 3 runs at 1080p with current settings. Agent computes metrics and writes `summary.json`.
3. **AA on/off performance.** Human toggles in-game AA (with approval and documented revert); agent re-runs the timed captures. Agent reports GPU busy delta.
4. **Visual baseline.** Human holds the game in the designated scene; agent captures 5 screenshots via the Python `PrintWindow` script at each AA state. Agent computes edge-energy and ROI metrics and produces a montage.
5. **Review.** Human and agents review metrics and images; decide whether the 60 FPS behavior is a cap, limiter, or bottleneck using the prior report's interpretation table.
6. **Only after** the above is complete and reviewed, consider any approved, vendor-permitted inspection route. Do not install injectors.

No step launches the game from the agent, changes settings automatically, or touches saves.

## 7. Limitations and unknowns

- Whether the game accepts injected input while focused is **Unknown** (not tested; game not launched).
- Whether `PrintWindow` captures the game's client area correctly (DX11 swapchain, overlays) is **Unknown**; BitBlt/PrintWindow can return black frames for some fullscreen or protected content.
- Whether the game has a built-in screenshot key is **Unknown**.
- Whether the game uses Raw Input/DirectInput is **Unknown**.
- The effective fullscreen mode and whether the game runs borderless or exclusive is **Unknown** (registry says windowed-style, but semantics undocumented).
- Controller simulation is **not available** in this environment.
- OCR and dedicated image-diff libraries are **not installed**; comparison is limited to Pillow/NumPy approximations.
- matplotlib is **not confirmed installed**; plotting must be implemented with available libraries or added with approval.
- Multi-agent testing of a single game instance is **not safe** for input control.
- The 4K DSR presentation state is **Unknown** (corrected assumption; must be measured, not assumed).
- No anti-cheat was observed, but its absence is not proven.

## 8. Recommendations

1. **Treat visual and performance QA as feasible now; gameplay automation as not feasible or advisable.** Use agents for capture, measurement, and analysis; use humans for driving the game.
2. **Implement the Python capture script** (BitBlt/PrintWindow + Pillow) with deterministic naming and manifest logging, as the primary screenshot tool. Validate it on the game window before relying on it.
3. **Use PresentMon (already installed)** as the sole performance metric source; derive stutter and lows in the agent. Keep runs human-operated and timed.
4. **Do not install OCR, OpenCV, or controller-emulation drivers** without explicit approval; document the gap and use Pillow/NumPy approximations in the interim.
5. **Adopt the tester/analyst split** for multi-agent work; never let two agents send input to the same game instance.
6. **Keep all work non-invasive.** No injectors, no settings changes without approval, no save access, no automated gameplay. Continue to treat the AA implementation as Unknown.
7. **Record the DSR/display state explicitly** in every test run rather than assuming 4K presentation.

## References

- Prior reports in this repository: [rendering-and-frame-rate-investigation-001.md](rendering-and-frame-rate-investigation-001.md), [renderdoc-capture-preparation-001.md](renderdoc-capture-preparation-001.md).
- Research standards: [research/README.md](README.md).
- PresentMon (Intel/GameTechDev): <https://github.com/GameTechDev/PresentMon>
- NVIDIA FrameView SDK (local): `C:\Program Files\NVIDIA Corporation\FrameViewSDK\bin\PresentMon_x64.exe`
- ShareX (local): `C:\Program Files\ShareX\ShareX.exe`
- OBS Studio (local): `C:\Program Files\obs-studio\bin\64bit\obs64.exe`
- Windows Performance Recorder: `C:\Windows\System32\wpr.exe`
- Python: `C:\Users\alyss\miniconda3\python.exe` (3.14.8), Pillow 13.0.0, NumPy 2.5.5
- Win32 API: `SendInput`, `BitBlt`, `GetDIBits`, `PrintWindow`, `EnumWindows`, `GetForegroundWindow` (user32/gdi32)
- Game: Steam AppID 1902690, build 15597839, `E:\SteamLibrary\steamapps\common\FateSamuraiRemnant`
- PCGamingWiki, Fate/Samurai Remnant: <https://www.pcgamingwiki.com/wiki/Fate/Samurai_Remnant>