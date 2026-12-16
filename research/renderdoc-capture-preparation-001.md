# RenderDoc Capture Preparation 001: Safe DirectX 11 Capture Procedure for Fate/Samurai Remnant (PC)

| Field | Value |
|---|---|
| Report ID | research-renderdoc-preparation-001 |
| Date | 2026-12-16 |
| Game edition/build | Fate/Samurai Remnant, Steam AppID 1902690, installed build 15597839, executable FileVersion 1.0.0.0 |
| Status | Draft for review |
| Companion report | [Rendering and frame-rate investigation 001](rendering-and-frame-rate-investigation-001.md) |
| Scope | Preparation for a RenderDoc DirectX 11 capture of the anti-aliasing toggle at 4K DSR, plus the inspection and recovery procedure |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**. Observations are kept separate from explanations. General RenderDoc capability is labelled separately from compatibility with this specific game.

## Executive summary

- **RenderDoc is suitable in principle.** The current official release is v1.47, published 2026-10-31. Its documentation states that Direct3D 11 is supported up to D3D11.4 and that D3D11 is "well supported, all features" on Windows. **Verified**.
- **The game executable is 64-bit** (PE machine `0x8664`), so the 64-bit RenderDoc build is required. **Verified** by reading the PE header.
- **The hardware is well above RenderDoc's stated requirement.** RenderDoc expects Feature Level 11.0 for D3D11 replay. The RTX 5070 is a Feature Level 12_2 class GPU. **Verified** for the RenderDoc requirement; the GPU's feature level is **Strongly supported** by its specification.
- **Fate/Samurai Remnant compatibility is Unknown.** No public report of a RenderDoc capture of this game was found. General D3D11 support does not demonstrate compatibility with this build, its Steam wrapper, or its Katana Engine renderer.
- **The main practical risk is the Steam DRM wrapper, not DirectX 11.** The install contains `steam_api64.dll` and `steam_appid.txt`. The recommended path is to let RenderDoc launch Steam with `-applaunch 1902690` and enable **Capture Child Processes**, so the game is started through the legitimate Steam path instead of being injected into an already-running process.
- **4K capture size is Unknown until measured.** A single 4K RGBA8 render target is about 33 MB uncompressed, and a frame can reference dozens of screen-sized targets plus shadow maps and buffers. Plan for several GB per capture and keep captures on `E:` (111.2 GB free) rather than in the repository. `C:` has 56.0 GB free.
- **The active 4K DSR configuration is not verified.** The game's stored settings still record 1920x1080, and a read-only display-mode enumeration attempt was inconclusive. The 4K state is user-reported and must be confirmed in the game UI and inside the capture itself.
- **The AA name is not proof of the AA technique.** The registry value is named `FXAA`, but the shader implementation must be identified from the pass bindings and shader code. A shader name is only an indicator.
- **Decision: proceed with a RenderDoc capture attempt on the installed build, after owner approval, starting with a short compatibility capture and then the 4K AA ON/OFF pair.** No installation or capture was performed for this report.

## Research question

**Primary question:** What does the game's anti-aliasing toggle actually do, and how can image quality at 4K be improved without unnecessarily sacrificing performance?

**Preparation questions answered here:**

1. Is RenderDoc the right DirectX 11 capture tool for this game, and what are its limits?
2. What is the safest, most reproducible way to capture the Steam build without modifying game files?
3. How should the 4K AA ON and AA OFF captures be produced and compared?
4. What must be inspected to identify the AA technique rather than guess it?
5. What are the storage, crash-recovery, and uninstallation requirements?

## Scope, exclusions, and constraints

Included:

- RenderDoc version verification and D3D11 capability assessment from official documentation.
- Fate/Samurai Remnant specific compatibility risks, stated honestly as Unknown where undemonstrated.
- A beginner-friendly installation and capture procedure.
- A 4K-focused AA ON/OFF capture protocol and a lower-resolution fallback.
- A detailed inspection checklist with conclusive findings distinguished from indicators.
- Storage planning, recovery, and clean uninstallation.
- An assessment of the alternative tools named in the project brief.

Not performed, by design:

- RenderDoc was not installed.
- The game was not launched through RenderDoc.
- No DLL was injected and no frame was captured.
- The executable, game memory, registry values, save data, and game files were not modified.
- No DRM was removed or bypassed.
- ReShade, Special K, and 3DMigoto were not installed.
- No NVIDIA, Windows, or in-game graphics setting was changed.
- No game shader, texture, or asset was copied into the repository.

Read-only actions taken: WMI hardware and display queries, a PE header read of the game executable, a directory listing, a registry read of the game's stored graphics settings, a display-mode enumeration attempt, a free-space check, and public documentation research. The save data was not opened.

**Runtime injection risk statement:** RenderDoc does not modify game files, but it injects `renderdoc.dll` into the running game process and hooks the D3D11 and DXGI entry points. That can crash the game, interact with the Steam wrapper, or change timing. "No file modification" does not mean "no runtime risk." A capture attempt requires separate owner approval.

## Environment verified on this machine (2026-12-16)

| Item | Measured value | Source |
|---|---|---|
| GPU | NVIDIA GeForce RTX 5070 | WMI |
| GPU driver | 32.0.16.2124 Windows driver version; marketing version 621.24 | WMI, `nvidia-smi` |
| CPU | AMD Ryzen 7 5700X3D, 8 cores, 16 logical processors | WMI |
| RAM | 31.9 GB reported by the OS | WMI |
| Primary display | 1920x1080, 143 Hz reported (144 Hz class) | WMI, WinForms screen data |
| Other displays | One 1080x1920 portrait display and one 1920x1080 display | WinForms screen data |
| Game install | `E:\SteamLibrary\steamapps\common\FateSamuraiRemnant` | Steam manifest |
| Steam build | 15597839 | `appmanifest_1902690.acf` |
| Game executable | `FateSamuraiRemnant.exe`, 62,927,488 bytes, PE machine `0x8664` (x64), FileVersion 1.0.0.0 | PE header and version resource |
| Steam runtime files | `steam_api64.dll` (about 0.3 MB), `steam_appid.txt` containing `1902690` | Directory listing |
| Free disk space | `C:` 56.0 GB, `E:` 111.2 GB | `Get-PSDrive` |
| RenderDoc installed | No, at the checked default locations | Path checks |

Notes on the environment:

- The brief states 16 GB RAM. The operating system reports 31.9 GB. This report uses the measured value and bases no conclusion on RAM capacity. The figure should be confirmed before it appears in formal documentation.
- The primary display reports 143 Hz, which is the 144 Hz class mode. A 60 Hz panel is not the current display limitation.
- The game's stored graphics settings currently record `ScreenResolutionW = 1920`, `ScreenResolutionH = 1080`, `WindowMode = 1`, `Vsync = 1`, `FXAA = 1`, `Setting = 4`, and `Resolution = 8`. **Verified** by registry read. The enum meanings are undocumented, and `Vsync = 1` conflicts with the owner's report that V-Sync is off. Do not infer on/off states from these numbers alone.
- **4K DSR availability: Unknown.** The stored resolution is 1080p, and the read-only display-mode enumeration returned no usable mode list, so it neither confirms nor rules out an active 4K DSR mode. Confirm the active resolution in the game UI before capturing, and confirm the actual render resolution inside the capture.
- The game is in Graphics Mode. Its documented 60 FPS maximum is consistent with the observed frame rate. This report does not investigate the frame rate further, per the task scope.

## 1. Current RenderDoc version and official download source

| Item | Value | Evidence |
|---|---|---|
| Current stable version | RenderDoc v1.47 | **Verified** |
| Release date | 2026-10-31 | **Verified** |
| Official download page | <https://renderdoc.org/builds> | **Verified** |
| Official releases | <https://github.com/baldurk/renderdoc/releases> | **Verified** |
| 64-bit Windows installer | `RenderDoc_1.47_64.msi`, about 85 MB | **Verified** |
| 64-bit Windows portable zip | About 97 MB | **Verified** |
| License | MIT | **Verified** |
| Code signing | Windows builds after 2016 are signed with an object-code certificate in the name of Baldur Karlsson | **Verified** |

The 64-bit Windows build is the correct choice. RenderDoc's quick-start documentation notes that a 64-bit process can only be captured by a 64-bit RenderDoc build, while a 32-bit process can be captured by either. The game is 64-bit.

Download only from `renderdoc.org` or the official GitHub releases page. Before installing, check the digital signature of the MSI (right-click, Properties, Digital Signatures, or `Get-AuthenticodeSignature` in PowerShell). Record the exact version used in the capture log, because a later version may behave differently.

As of this report, no RenderDoc installation exists on this machine at `C:\Program Files\RenderDoc`, `C:\Program Files (x86)\RenderDoc`, or `%LOCALAPPDATA%\RenderDoc`. **Verified**.

## 2. Direct3D 11 compatibility assessment

| Requirement | Status for this machine | Evidence |
|---|---|---|
| D3D11 support in RenderDoc | Supported up to D3D11.4 on Windows | **Verified** in official documentation |
| D3D11 maturity | "Well supported, all features", stable and tested | **Verified** in the project README |
| Minimum feature level for replay | 11.0 | **Verified** in the FAQ |
| GPU capability | RTX 5070, a Feature Level 12_2 class GPU | **Verified** GPU model; **Strongly supported** feature level |
| Windows version | Windows 11 platform per the environment | **Verified** |
| 64-bit process support | 64-bit RenderDoc build required | **Verified** |
| NVIDIA API extensions | RenderDoc's D3D11 replay supports NVAPI extensions on NVIDIA hardware | **Verified** in the RenderDoc source and documentation |
| Driver-specific blockers | The v1.47 release notes call out known bugs in AMD's official Windows drivers, not NVIDIA's | **Verified** for what the notes say; no NVIDIA blocker is documented |

DirectX 11 support is not the uncertainty. RenderDoc hooks `D3D11CreateDevice` and `CreateDXGIFactory`, then serialises the frame for offline replay. The documented D3D11 limitations to plan for are:

- **Deferred command lists.** RenderDoc starts capturing deferred command lists only when the capture key is pressed. If the game replays a command list recorded before the capture, the capture can fail with "Failed to capture frame: Uncapped command list." The fix is the **Capture all cmd lists** option, which has significant overhead. **Verified** in the FAQ and capture dialog documentation.
- **Memory overhead.** RenderDoc keeps shadow copies of resources in main memory. The documentation warns about significant memory use, especially for 32-bit processes. The game is 64-bit and the machine has 31.9 GB, but 4K captures can still be heavy. **Verified** for the warning; the exact 4K impact is **Unknown**.
- **Replay portability.** Captures are most reliable when replayed on the same GPU and driver that produced them. Replay on this machine is the intended workflow. **Verified**.

## 3. Fate/Samurai Remnant compatibility risks

General RenderDoc D3D11 support is **Verified**. Compatibility with this specific game is **Unknown**. No public RenderDoc capture report for Fate/Samurai Remnant was found in the sources checked. Absence of a report is not evidence that capture fails; it is also not evidence that it succeeds.

| Risk | Why it matters | Evidence level | Mitigation |
|---|---|---|---|
| Steam DRM wrapper | `steam_api64.dll` and `steam_appid.txt` are present. Launching the executable directly can hand off to Steam or fail if Steam is not running. | **Strongly supported** (standard Steam behavior, files verified) | Launch Steam through RenderDoc with `-applaunch 1902690` and **Capture Child Processes**. Do not bypass Steam. |
| Anti-cheat or tamper protection | None observed, but absence is not proven. | **Unknown** | Stop immediately if the game or Steam reports tampering. Do not use a global hook. |
| Overlay conflicts | Steam and NVIDIA overlay processes were running. Overlays hook the same APIs as RenderDoc. | **Strongly supported** as a common conflict | Disable Steam and NVIDIA overlays for the capture session, then re-enable them. |
| Borderless, multi-monitor, and DSR interaction | Three displays are attached. Borderless 4K DSR may not produce a 4K swapchain. | **Unknown** | Verify swapchain and render-target dimensions inside the capture. Do not assume the configured resolution is used by every pass. |
| 4K capture size and memory | A 4K frame references many large resources. | **Unknown**, planning estimate below | Save to `E:`, close other applications, use the soft memory limit if needed, start with a compatibility capture. |
| Game update during the work | Steam can update the build and change the executable. | **Hypothesis** (normal Steam behavior) | Record build 15597839 and the executable version in the capture log. Re-verify before comparing captures. |
| Save data exposure | The game may write saves while running under RenderDoc. | **Unknown** | Make a read-only backup copy of `SAVEDATA.BIN` before the session. Never edit or parse it. |
| Katana Engine capture behavior | The engine may use deferred contexts, a custom swapchain, or unusual present paths. | **Unknown** | Follow the troubleshooting steps, and stop if capture repeatedly fails. |

The Steam wrapper is a reason to use the Steam launch path, not a reason to avoid RenderDoc. The wrapper is part of the legitimate game installation and must remain intact.

## 4. Beginner-friendly installation and capture procedure

This section is written for the project owner to follow after approving the work. Nothing here was executed.

### 4.1 Before installing

1. Confirm the game launches normally through Steam without RenderDoc, at the intended 4K DSR resolution.
2. Confirm the in-game settings: 3840x2160 if DSR is active, Graphics Mode, borderless, anti-aliasing ON, and the fixed quality settings planned for the comparison.
3. Note the game build (15597839) and executable version (1.0.0.0).
4. Make a read-only backup copy of `C:\Users\alyss\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\SAVEDATA.BIN` to a separate folder. Do not open, parse, or modify the original.
5. Ensure at least 40 GB free on the drive used for captures. `E:` currently has 111.2 GB free.
6. Close other GPU-heavy applications.

### 4.2 Installing RenderDoc

1. Open <https://renderdoc.org/builds> and download `RenderDoc_1.47_64.msi`.
2. Verify the digital signature before running it.
3. Run the installer and accept the default installation location.
4. Launch RenderDoc.
5. Confirm the version in Help, About (v1.47).

No SDK, Visual Studio, or D3D debug layer is required for normal capture and replay. Debug builds of RenderDoc can require the D3D debug layers, but the official release build does not.

### 4.3 Configuring RenderDoc

1. Open the settings window and set an explicit **capture file path template** outside the repository, for example `E:\FateSR-captures\fatesr`. Do not rely on the default temporary location.
2. Confirm the capture hotkey. F12 is the common default in recent builds, but check Settings, Keyboard. Steam's screenshot key is also F12 by default, which is one more reason to disable the Steam overlay.
3. Leave **Allow Fullscreen** and **Allow VSync** at their defaults for the first capture. Changing them changes the presentation path and adds a variable.
4. Do not enable the **Global Process Hook**. It modifies the `AppInit_DLLs` registry value, requires secure boot to be disabled, and is documented as a last resort.

### 4.4 Preparing Steam and the game

1. Exit the game.
2. In Steam, disable the Steam overlay for this game, or globally for the session. Right-click the game, Properties, General, Steam Overlay, or use Steam's In Game settings.
3. Exit or disable the NVIDIA overlay (Alt+Z, Settings, In-Game Overlay) for the session.
4. Fully exit Steam from its menu, and confirm no `steam.exe` process remains.
5. Optionally disable any other overlay or frame limiter that is running.

These are temporary owner-side changes and should be reverted after the session.

### 4.5 Launching the Steam game through RenderDoc

This is the preferred path. It starts the game through Steam, so the DRM wrapper sees a legitimate Steam session, and RenderDoc can hook the child process before D3D11 initialises.

1. In RenderDoc, choose **File, Launch Application**.
2. Set **Executable** to `C:\Program Files (x86)\Steam\steam.exe`. Confirm the path first.
3. Set **Working directory** to `C:\Program Files (x86)\Steam`.
4. Set **Command line** to `-applaunch 1902690`.
5. Enable **Capture Child Processes**. This is essential, because the game runs as a child of Steam.
6. Leave the other options at their defaults and click **Launch**.
7. Steam starts, then the game starts. After a short delay, a RenderDoc overlay appears in the game, usually in a corner.
8. In RenderDoc's Capture Connection window, a list of child processes appears. If the game process is not selected automatically, double-click `FateSamuraiRemnant.exe`.

If the game does not appear as a child process, do not fall back to the global hook. Try the portable RenderDoc build, or stop and document the failure.

**Alternative, less preferred:** File, Inject into Process. This only works if the game has not yet initialised D3D11. Injecting after device creation can crash the game or produce no capture. RenderDoc's documentation explicitly warns about this. It is not the recommended path for a Steam title.

**Attach to Running Instance** is for a process that already has RenderDoc loaded. It does not inject into an ordinary game process.

### 4.6 Capturing a frame

1. Load the save and reach the chosen test location.
2. Let the scene settle for a few seconds, and do not move the camera.
3. Press the capture hotkey. The game pauses briefly while the frame is serialised.
4. Alt-Tab to RenderDoc. The capture appears in the capture list with a thumbnail.
5. Double-click it to open the replay.
6. Check that the capture opened without a replay error and that the event list is populated.

RenderDoc captures a complete frame at a frame boundary, not the exact instant of the key press. For an AA comparison, this is fine as long as the AA state is stable.

### 4.7 Saving and exporting

1. In the replay window, choose **File, Save Capture As** and save the `.rdc` to the dedicated capture folder, for example `E:\FateSR-captures\4k-aa-on\a1.rdc`.
2. Keep the original `.rdc` files as the primary evidence.
3. Optional exports: a texture as PNG, a shader disassembly as text, or the pipeline state as HTML. Export only what the analysis needs.
4. Do not copy game shaders, textures, or assets into the repository. Record shader hashes, resource dimensions, formats, and short factual notes instead.

### 4.8 Do not do these during the first session

- Do not use the global process hook.
- Do not capture at 4K on the first attempt without a smaller compatibility check.
- Do not modify the executable, add a `d3d11.dll` wrapper, or install ReShade, Special K, or 3DMigoto.
- Do not change in-game or driver settings while comparing captures.
- Do not force-kill the game while a capture is being written.

## 5. Recommended 4K AA ON/OFF capture protocol

### 5.1 Preconditions

| Item | Required state | How to confirm |
|---|---|---|
| Resolution | 3840x2160, 4K DSR, if the display configuration supports it | In-game graphics menu, then the swapchain dimensions in the capture |
| Display mode | Borderless, as currently used | In-game menu |
| Game mode | Graphics Mode | In-game menu |
| Quality settings | Fixed and identical for both captures | Screenshot the settings page |
| Anti-aliasing | ON for Capture A, OFF for Capture B | In-game menu, plus the pass difference in the captures |
| Save and location | Same save, same spot, same camera direction | Load the same save, do not move the mouse |
| Overlays | Steam and NVIDIA overlays disabled | Task Manager and in-game check |
| RenderDoc version | v1.47, 64-bit | About window |

**Important:** The active 4K DSR state is currently **Unknown**. The game's stored settings record 1080p, and the display-mode query was inconclusive. Confirm the in-game resolution before capturing. If the game shows 3840x2160, proceed. If it shows 1920x1080, the 4K target is not active, and that must be resolved first rather than silently capturing 1080p.

### 5.2 Capture sequence

The goal is a matched pair, plus a repeatability check.

| Order | Capture | Resolution | AA | Purpose |
|---|---|---|---|---|
| 0 | Smoke test | 1920x1080 | ON | Prove that injection, capture, replay, and the AA pass are visible before spending 4K storage |
| A1 | Primary A | 3840x2160 | ON | Main reference |
| A2 | Repeat A | 3840x2160 | ON | Check that the pass list is stable between frames |
| B1 | Primary B | 3840x2160 | OFF | Compare against A1 |
| B2 | Repeat B | 3840x2160 | OFF | Check repeatability |
| A3 (optional) | Reversal | 3840x2160 | ON | Confirm the difference is caused by the toggle, not by scene drift |

Procedure:

1. Run the 1080p smoke test from Section 6 first. Save it, then close the game.
2. Relaunch at 4K DSR with AA ON, load the save, and stand at the test spot.
3. Capture A1. Wait a few seconds without moving, capture A2.
4. Open the in-game menu, turn AA OFF, close the menu, and return to the exact same spot. Do not move the camera.
5. Capture B1 and B2.
6. Optionally turn AA ON again and capture A3.
7. Save every capture with a consistent name, and record its file size.

If the game requires a restart for the AA change, document that. Restart, load the same save, and accept that transient animation may differ. The pass list and bindings are still comparable, but pixel-exact comparison is weaker.

### 5.3 Capture log template

| Field | A1 | A2 | B1 | B2 |
|---|---|---|---|---|
| Date and time | | | | |
| Game build | 15597839 | 15597839 | 15597839 | 15597839 |
| RenderDoc version | 1.47 | 1.47 | 1.47 | 1.47 |
| In-game resolution | | | | |
| AA state | ON | ON | OFF | OFF |
| Display mode | | | | |
| Quality preset | | | | |
| Save and location | | | | |
| Swapchain dimensions | | | | |
| Swapchain format and samples | | | | |
| `.rdc` path and size | | | | |
| Notes | | | | |

### 5.4 Verifying render-target and backbuffer dimensions

Do not assume that a 3840x2160 setting means every pass renders at 3840x2160. The check is:

1. Open the capture and jump to the final `Present` event in the Event Browser.
2. Open the Pipeline State viewer. The bound render target at Present is the backbuffer.
3. In the Texture Viewer status bar, read the texture's width, height, format, mip count, and MSAA sample count.
4. Repeat for the main opaque pass, the AA candidate pass, the depth target, and the UI pass.
5. Open each texture in the Resource Inspector (Ctrl+G) to see creation details and byte size.

Record a table like this in the analysis notes:

| Pass | Output texture | Width x Height | Format | Samples | Evidence |
|---|---|---:|---|---:|---|
| Main opaque | | | | | |
| Depth | | | | | |
| AA candidate | | | | | |
| UI composite | | | | | |
| Present backbuffer | | | | | |

Why this matters:

- Post-process passes are often half resolution or quarter resolution. Bloom, SSAO, depth of field, and temporal accumulation frequently use different sizes.
- Some engines render the 3D scene at one resolution and composite the UI at another.
- With DSR, the Windows desktop can remain 1920x1080 while the game internally renders at 3840x2160 and the driver downsamples after Present. The capture shows the game's resources, not the driver's final downsample.
- If the backbuffer is 1920x1080 while the menu says 3840x2160, the game is not actually presenting 4K, and that is a major finding for the 4K image-quality goal.

### 5.5 Keeping A and B comparable

- Same save, same location, same camera. Do not touch the mouse between the AA toggle and the next capture.
- Same resolution and display mode. Verify the swapchain size in both captures.
- Same quality settings. Change only the AA toggle.
- Capture at least two frames per state. A single frame can contain a transient effect.
- Note any animation that continues between captures, such as water, particles, or character idle motion.
- If the AA toggle triggers a shader recompile or a level reload, record it. It changes the comparison.

## 6. Lower-resolution fallback procedure

The 4K pair is the primary deliverable. Lower resolutions are supplementary diagnostics, not a replacement.

**Purpose:**

1. Prove that RenderDoc can inject, capture, and replay this game before committing to large 4K files.
2. Identify the AA pass with a smaller, faster capture.
3. Compare how the AA behaves at 1080p, 1440p DSR, and 4K DSR.

**Recommended smoke test:** 1920x1080, AA ON, one frame, same scene. The reason is speed and a small file, not image quality.

**Secondary diagnostic:** 2560x1440 DSR, AA ON and OFF, one frame each. This checks whether the same AA pass appears at a different resolution.

**Decision rules:**

| Situation | Action |
|---|---|
| 1080p capture succeeds and the AA pass is identifiable | Proceed to the 4K pair |
| 1080p capture succeeds but 4K fails due to memory | Close other applications, set the soft memory limit, retry 4K once, then document the limitation |
| 1080p capture succeeds but 4K fails due to disk space | Move captures to a larger drive or free space, then retry 4K |
| 1080p capture fails | Stop. Troubleshoot injection and Steam launch first. Do not proceed to 4K |
| 4K succeeds but replay is too slow | Keep the 4K `.rdc` as evidence and analyze the 1080p copy for pass structure |

If 4K cannot be captured, say so explicitly in the follow-up report. Do not present a 1080p investigation as if it were 4K.

## 7. Detailed inspection checklist

This checklist is for the follow-up analysis session. Each item notes what counts as conclusive and what is only an indicator.

### 7.1 Open and record metadata

- [ ] RenderDoc version, game build, executable version, GPU and driver.
- [ ] Capture resolution and AA state.
- [ ] API is D3D11.
- [ ] Frame number and capture file size.
- [ ] Whether the capture replays without warnings.

### 7.2 Event list and pass ordering

- [ ] Find the final `Present`.
- [ ] Mark the main opaque geometry range.
- [ ] Mark transparent and particle passes.
- [ ] Mark UI draws. UI often uses alpha blending, an orthographic projection, and no depth test.
- [ ] Mark every full-screen pass between the scene and Present.
- [ ] Note any engine debug markers. They may or may not be present.

### 7.3 Identifying the AA pass

Look for a full-screen draw with these properties:

- [ ] Three vertices (`Draw(3)`) or a six-vertex quad, often with no input layout and a pixel shader that generates its own coordinates.
- [ ] Pixel shader only, or a trivial vertex shader.
- [ ] Depth test disabled, depth write disabled.
- [ ] Blending disabled, or a simple blend.
- [ ] One color input, the scene color, and one color output at the same resolution.
- [ ] Optional depth input.
- [ ] No history, velocity, or exposure input for a simple post AA.
- [ ] Shader disassembly shows neighborhood taps and an edge-directed blend if it is FXAA-like.

**Conclusive evidence that the AA toggle controls a pass:** the pass is present with a specific shader hash when AA is ON, absent or different when AA is OFF, and it reads the scene color and writes the post-AA color. The A/B captures demonstrate this directly.

**Indicator, not proof:** the shader or pass is named "FXAA", "AA", or "PostProcess". Names can be stale or generic.

### 7.4 Full-screen post-processing passes

- [ ] List every full-screen pass and its output texture.
- [ ] Classify each as bloom, tone mapping, color grading, depth of field, motion blur, SSAO, upscaling, UI composite, or AA candidate.
- [ ] Check the pass resolution. A half-resolution pass is unlikely to be the final AA.
- [ ] Check whether a pass reads and writes the same texture (in-place) or ping-pongs.
- [ ] Note the order relative to UI and Present.

### 7.5 Depth-buffer usage and availability

- [ ] Record the depth format, dimensions, and sample count.
- [ ] Check whether depth is bound as a shader resource to the AA pass.
- [ ] Check whether depth is used by other post passes, such as SSAO or DOF.
- [ ] Distinguish capture-time availability from runtime availability. RenderDoc sees the depth because it captures the frame. Runtime depth access through ReShade's Generic Depth is a separate question and is **Unknown**.

### 7.6 Motion-vector resources

- [ ] Look for screen-sized two-channel float textures, commonly `R16G16_FLOAT`, bound to post passes.
- [ ] Check names for "velocity", "motion", or "reprojection".
- [ ] Check whether the AA candidate reads them.

**Indicator only:** motion vectors can serve motion blur, DLSS, FSR, TAA, or other reprojection. Their presence does not prove TAA. Their absence makes simple TAA less likely but does not disprove it.

### 7.7 Temporal-history buffers

- [ ] Look for textures named "prev", "history", or "temporal".
- [ ] Look for ping-pong pairs that alternate between frames.
- [ ] Compare A1 and A2. If a resource alternates roles, that is a history candidate.
- [ ] Check whether the AA candidate reads the history and writes the current output.

**Do not classify the AA as TAA merely because a previous-frame resource exists.** Bloom, motion blur, exposure adaptation, DLSS, FSR, and simple frame copies can all use previous-frame data. TAA requires a combination of evidence, described in Section 7.8.

### 7.8 Projection jitter or temporal sampling

- [ ] Inspect the projection matrix in the vertex shader constant buffer across two consecutive frames.
- [ ] Look for a sub-pixel offset that changes every frame.
- [ ] Look for a jitter uniform or a Halton sequence table.
- [ ] Check whether the AA candidate uses a jittered sample position.

**Indicator only:** jitter is used by TAA, TAAU, DLSS, FSR, and some dithering or reconstruction techniques. Jitter alone does not identify TAA.

**Strong TAA evidence (still not proof of a specific vendor):** a history buffer plus motion vectors plus per-frame jitter plus a resolve pass that clamps to the current neighborhood, all in the same pass chain.

### 7.9 Backbuffer resolution and sample count

- [ ] Swapchain width, height, format, and sample count at Present.
- [ ] Scene color sample count at the main opaque pass.
- [ ] Depth sample count at the main opaque pass.
- [ ] Any resolve pass.

A swapchain sample count of 1 rules out MSAA on the final presented image. It does not rule out MSAA earlier, followed by a resolve. Check the scene color and depth, not just the backbuffer. A multisampled shadow map is unrelated to scene MSAA and must not be used as evidence for it.

### 7.10 Forward, deferred, or hybrid

- [ ] Count the MRTs after the opaque pass and record their formats.
- [ ] Look for albedo, normal, roughness or metalness, and depth in a G-buffer.
- [ ] Check whether a lighting pass reads those targets.
- [ ] Check for a depth prepass.
- [ ] Check whether transparent objects are drawn forward after the lighting pass.

**Indicators:** multiple large MRTs with G-buffer-like formats suggest deferred. Repeated per-light draws into one HDR target with depth testing suggest forward. A depth prepass plus a lighting pass plus forward transparency suggests hybrid. Reading the shaders makes the classification stronger.

### 7.11 AA before or after UI composition

- [ ] Locate the UI draws in the event list.
- [ ] Locate the AA candidate relative to them.
- [ ] Compare the UI region between AA ON and OFF captures.

If the AA pass runs before the UI, the UI is not processed by it. If it runs after, text and icons may be softened. The event order plus the pixel difference is conclusive for this question.

### 7.12 Conclusive findings versus indicators

| Claim | Conclusive evidence | Indicator only |
|---|---|---|
| The AA toggle controls pass X | X appears only with AA ON and reads the scene color | Shader name contains "AA" |
| The AA is not MSAA on the main scene | Scene color and depth sample counts are 1 | A multisampled resource exists somewhere |
| The AA is FXAA-family | Single color-only pass with edge-directed neighborhood blending | Registry value is named `FXAA` |
| The AA is TAA | History plus velocity plus jitter plus a clamping resolve in one chain | A previous-frame texture exists |
| The AA is temporal | History is read by the AA pass and blended with the current frame | Jitter exists |
| The AA runs before UI | AA event precedes UI draws, and UI pixels do not change with the toggle | UI looks crisp |
| The renderer is deferred | G-buffer MRTs are read by a lighting pass | Many MRTs exist |
| The game renders at 4K | Swapchain and scene targets are 3840x2160 | The menu says 3840x2160 |

### 7.13 A/B diff worksheet

| Question | A (AA ON) | B (AA OFF) | Difference | Interpretation |
|---|---|---|---|---|
| Event count | | | | |
| AA candidate event | | | | |
| AA shader hash | | | | |
| AA input textures | | | | |
| AA output texture and size | | | | |
| Depth bound to AA? | | | | |
| Velocity bound to AA? | | | | |
| History bound to AA? | | | | |
| Backbuffer size and samples | | | | |
| UI before or after AA? | | | | |

## 8. Tool assessment

| Tool | Purpose | Assessment | Verdict |
|---|---|---|---|
| RenderDoc | Primary DX11 frame capture and inspection | D3D11 fully supported, 64-bit build available, MIT licensed, offline replay. FateSR compatibility **Unknown**. | **Primary candidate** |
| NVIDIA Nsight Graphics | Backup DX11 frame debugging | D3D11 Frame Debugger is supported per NVIDIA documentation. Newer Graphics Capture and GPU Trace paths are D3D12/Vulkan only, so the D3D11 path is the older debugger. FateSR compatibility **Unknown**. | Backup only |
| PIX | D3D12 capture and analysis | Microsoft documents PIX as D3D12-focused. D3D11 is reached only by forcing D3D11On12, which changes the API path and has limitations. Not appropriate for a native DX11 title. | Not recommended |
| PresentMon | Non-injecting frame-time measurement | Uses ETW. Useful for a performance baseline before and after AA changes, but it reveals nothing about shaders or passes. | Useful for performance, not for this inspection |
| 3DMigoto | Later shader-level investigation | D3D11 wrapper with frame analysis and shader hunting. Powerful but invasive, with crash and DRM-interaction risk. | Later, separate approval |
| Special K | Later graphics diagnostics | DXGI/D3D11 injector with shader and texture dumping, flip model, and HDR features. Heavier than a capture and changes presentation behavior. | Later, separate approval |
| ReShade | Later post-processing and depth-access experiments | Community ReShade presets exist for Fate/Samurai Remnant, which suggests injection is plausible, but that is user evidence, not an official compatibility statement. Generic Depth can test runtime depth access. It is not a pipeline inspector. | Later, separate approval |

Do not install several injectors at once. They hook the same APIs and conflict. RenderDoc remains the preferred tool for this stage because it is the only one in the list that is both a full D3D11 frame inspector and non-persistent after the process exits.

## 9. Expected output files and approximate storage requirements

| Item | Approximate size | Evidence |
|---|---|---|
| RenderDoc 64-bit installer | 85 MB | **Verified** |
| RenderDoc 64-bit portable zip | 97 MB | **Verified** |
| Installed RenderDoc | Not measured. Reserve 1 to 2 GB. | **Hypothesis**, based on the installer and typical Qt application size |
| One 4K `.rdc` capture | **Unknown**. Plan for 1 to 10 GB per frame. | **Hypothesis** from resource math: one 4K RGBA8 target is about 33 MB uncompressed, and a frame references many targets |
| 4K capture pair, with repeats | 4 to 40 GB or more | **Hypothesis**, dependent on the first measurement |
| Exported HTML, PNG, and text files | Kilobytes to tens of MB | **Strongly supported** by the nature of the exports |
| Recommended working reserve | At least 40 GB free, preferably on `E:` | Planning recommendation |

The first 1080p capture will give a real size measurement that can be scaled cautiously. Do not assume the 4K size is exactly four times the 1080p size, because texture counts and formats differ.

Storage recommendations:

- Capture to `E:\FateSR-captures\`, outside the repository. `E:` has 111.2 GB free.
- Do not commit `.rdc` files. The repository's `.gitignore` currently ignores `captures/` but not `*.rdc`. Add `*.rdc` before any capture work, or keep every capture outside the repository.
- Keep only the captures needed for the analysis. Delete failed or duplicate captures after recording their metadata.
- Save in place with Ctrl+S when possible instead of duplicating a multi-GB file.

## 10. Recovery and clean uninstallation

### 10.1 If the game crashes during launch or capture

1. Do not panic-delete anything. RenderDoc injects at runtime and does not modify game files.
2. Close RenderDoc and any hung game process from Task Manager.
3. Restart Steam if needed.
4. Launch the game normally through Steam, without RenderDoc, and confirm it still runs.
5. If it does not, restart the computer and try again. Only then consider Steam's file verification, and note that it may re-download files.
6. Do not attempt the global process hook or a DRM workaround.

### 10.2 If the capture fails

| Symptom | Likely cause | Action |
|---|---|---|
| "Uncapped command list" | Deferred command lists recorded before capture | Enable **Capture all cmd lists**, retry, accept the overhead |
| Game process never appears | Steam launch path or child-process capture not configured | Confirm `-applaunch 1902690`, **Capture Child Processes**, and that Steam was fully restarted |
| Overlay appears but capture key does nothing | Hotkey conflict or focus issue | Change the hotkey, click the game window, check Steam's F12 binding |
| Capture is empty or replay fails | Injection too late or incompatible swapchain | Stop. Try the portable build. Do not inject into a running game |
| Out of memory | 4K resources and shadow copies | Close other apps, set the soft memory limit, try 1440p for diagnosis |
| Disk full | Large 4K capture | Free space or capture to `E:` |
| Game hangs during capture | Large frame or driver interaction | Wait for the capture to finish, then terminate if necessary |

### 10.3 If replay is slow or fails

- Replay on the same machine and GPU that captured the frame.
- Close other GPU-heavy applications.
- Check that the capture was not made with a different driver or GPU.
- A 4K replay can be slow even when it is working. Use the event list and resource views rather than expecting real-time playback.

### 10.4 Clean uninstallation

1. Exit the game, Steam, and RenderDoc.
2. Open Windows Settings, Apps, Installed apps, find RenderDoc, and uninstall it.
3. Alternatively, run the MSI's uninstall option.
4. Delete the capture folder if it is no longer needed.
5. Delete any saved `.cap` launch settings.
6. Confirm the game directory contains no RenderDoc DLLs. The recommended Steam child-process method does not install anything there.
7. Re-enable the Steam and NVIDIA overlays if they were disabled.
8. If the global hook was ever used, restore the `AppInit_DLLs` registry value from the `.reg` backup that RenderDoc writes to `%TEMP%`. This report recommends never using it.

RenderDoc does not remain attached after the game process exits. Uninstallation is mostly removing the application and the captures.

## 11. Unresolved questions

1. Does RenderDoc v1.47 successfully capture Fate/Samurai Remnant build 15597839 through the Steam child-process path?
2. Is the game currently rendering and presenting at 3840x2160 when 4K DSR is selected, or is the swapchain a different size?
3. What is the actual AA shader, and is it a single pass or multiple passes?
4. Is the AA color-only, or does it use depth?
5. Is there any temporal accumulation, history buffer, or jitter?
6. Does the AA run before or after UI composition?
7. What is the AA's GPU cost at 4K, measured as GPU busy time with and without it?
8. Does the game restart or recompile shaders when AA is toggled?
9. Is the renderer forward, deferred, or hybrid?
10. How large is a 4K capture of this game, and can it be replayed comfortably with 31.9 GB RAM?
11. Does the Steam DRM wrapper remain stable under RenderDoc injection?
12. Do the three attached displays or borderless mode change the effective render resolution?
13. Is the in-game AA setting the only AA, or is a driver-level AA override also active? This was not verified.
14. Does ReShade's Generic Depth see the game's depth buffer at runtime? This is only relevant to a later stage.

## 12. Final recommendation

**Decision: the project owner should proceed with a RenderDoc capture attempt on the currently installed build, with the conditions below.**

Reasoning:

- Direct3D 11 is fully supported by RenderDoc, and the RTX 5070, Windows 11 environment, and 64-bit executable meet the documented requirements.
- The game uses DirectX 11 and has no observed anti-cheat. The Steam wrapper is a normal part of the installation and can be kept intact by launching through Steam.
- The remaining uncertainty is game-specific: the Steam wrapper's behavior under injection, Katana Engine's command-list usage, and the size of a 4K capture. These are best resolved by one small, controlled capture, not by more speculation.
- No public evidence indicates that RenderDoc fails on this game, and no public evidence demonstrates success either. The first capture is a test, and it should be treated as one.

**Safest first capture procedure:**

1. Install RenderDoc v1.47, 64-bit, from the official source after approval.
2. Back up the save file read-only, disable the Steam and NVIDIA overlays, and fully exit Steam.
3. In RenderDoc, launch `C:\Program Files (x86)\Steam\steam.exe` with `-applaunch 1902690` and **Capture Child Processes** enabled.
4. Set the game to 1920x1080, AA ON, same scene and save. Capture one frame.
5. Save the `.rdc` to `E:\FateSR-captures\smoke-1080p\`, open it, and confirm that the event list, backbuffer, and an AA candidate pass are visible.
6. Only if the smoke test succeeds, relaunch at 3840x2160 4K DSR and capture the AA ON/OFF pair with the protocol in Section 5.
7. Stop immediately if the game or Steam reports tampering, if capture repeatedly crashes the game, or if the process cannot be captured without a global hook.
8. Analyze the captures, record shader hashes and resource metadata, and write a follow-up report. Do not copy game assets into the repository.

This keeps the first step small, uses the legitimate Steam path, avoids permanent modifications, and still targets the 4K AA question directly once compatibility is established.

## References

All URLs accessed 2026-12-16 unless stated otherwise.

- RenderDoc official site: <https://renderdoc.org/>
- RenderDoc downloads and v1.47 release listing: <https://renderdoc.org/builds>
- RenderDoc v1.47 release notes: <https://github.com/baldurk/renderdoc/releases/tag/v1.47>
- RenderDoc FAQ, API support, feature level requirements, deferred command lists: <https://renderdoc.org/docs/getting_started/faq.html>
- RenderDoc features, D3D11 support: <https://renderdoc.org/docs/getting_started/features.html>
- RenderDoc quick start, 64-bit capture requirement: <https://renderdoc.org/docs/getting_started/quick_start.html>
- RenderDoc gotchas and known issues, memory overhead: <https://renderdoc.org/docs/getting_started/gotchas_known_issues.html>
- RenderDoc capture dialog, child processes, capture options, global hook warning: <https://renderdoc.org/docs/window/capture_attach.html>
- RenderDoc capture connection, child processes: <https://renderdoc.org/docs/window/capture_connection.html>
- RenderDoc Texture Viewer, dimensions and sample count: <https://renderdoc.org/docs/window/texture_viewer.html>
- RenderDoc Pipeline State: <https://renderdoc.org/docs/window/pipeline_state.html>
- RenderDoc API reference, soft memory limit and capture path template: <https://renderdoc.org/docs/python_api/renderdoc/capturing.html>
- RenderDoc how it works, D3D11 hooking and capture serialisation: <https://renderdoc.org/docs/behind_scenes/how_works.html>
- Steam capture through child processes, community write-up: <http://peterhanshawart.blogspot.com/2019/07/renderdoc-and-steam-capturing-steam.html>
- Steam capture with `-applaunch`, community write-up: <https://olegvorontsov.com/?p=4258>
- NVIDIA Nsight Graphics documentation: <https://docs.nvidia.com/nsight-graphics/>
- PIX on Windows, D3D11 capture through D3D11On12: <https://learn.microsoft.com/en-us/windows/pix/gpu-captures/capture-d3d11-apps>
- PresentMon: <https://github.com/GameTechDev/PresentMon>
- 3DMigoto: <https://github.com/bo3b/3Dmigoto>
- Special K wiki: <https://wiki.special-k.info/>
- ReShade: <https://reshade.me/>
- ReShade Generic Depth explanation: <https://guides.martysmods.com/reshade/depth/>
- Fate/Samurai Remnant ReShade presets, community evidence of injection: <https://www.nexusmods.com/fatesamurairemnant/mods/5> and <https://www.nexusmods.com/fatesamurairemnant/mods/2>
- PCGamingWiki, Fate/Samurai Remnant: <https://www.pcgamingwiki.com/wiki/Fate/Samurai_Remnant>
- Steam store page, AppID 1902690: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>
