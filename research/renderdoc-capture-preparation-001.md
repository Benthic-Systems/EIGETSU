# DirectX 11 Inspection Routes for Fate/Samurai Remnant (PC): RenderDoc Policy Correction and Alternatives

| Field | Value |
|---|---|
| Report ID | research-renderdoc-preparation-001 |
| Date | 2026-12-16 |
| Revision | 2 (supersedes Revision 1 of 2026-12-16) |
| Game edition/build | Fate/Samurai Remnant, Steam AppID 1902690, installed build 15597839, executable FileVersion 1.0.0.0 |
| Status | Revised, draft for review |
| Companion report | [Rendering and frame-rate investigation 001](rendering-and-frame-rate-investigation-001.md) |
| Scope | DirectX 11 pipeline and anti-aliasing inspection routes under the corrected tool policy. 4K DSR is the primary visual target. |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**. General tool capability is labelled separately from compatibility with this specific game.

## Revision note (2026-12-16)

Revision 2 makes four corrections:

1. **RenderDoc is withdrawn.** On 2026-04-21 the RenderDoc maintainer stated that capturing programs that are not your own is "not endorsed or allowed for any reason." The project's contributing policy also describes capturing copyrighted programs that you do not own the rights to as unacceptable use. Revision 1's recommendation to capture Fate/Samurai Remnant with RenderDoc is withdrawn. Do not install or run RenderDoc against this game.
2. **Nsight Graphics is reassessed, not adopted.** Current NVIDIA documentation places native D3D11 work in the legacy Frame Debugger only, and the current feature matrix marks D3D11 as deprecated. NVIDIA's Graphics Capture activity supports D3D12 and Vulkan, not D3D11. Nsight is also an injecting tool. It is not treated as an automatic RenderDoc replacement.
3. **Non-injecting routes are assessed.** Static shader analysis, visual A/B analysis, and ETW-based frame-time tracing are evaluated for what they can and cannot establish. Static shader data is present in the installation, but none of these routes can conclusively link a shader to the in-game AA toggle.
4. **The DSR assumption is corrected.** The Revision 1 scenario of a 1080p desktop with a 4K internal render is reclassified as unverified for this game. The owner observes that the game's available resolutions follow the active desktop resolution. Actual render-target dimensions are Unknown until independently established.

## Executive summary

- **RenderDoc is technically capable of D3D11 capture, but it must not be used on this game.** The current RenderDoc documentation supports D3D11 up to 11.4, and the game is a 64-bit D3D11 title. That technical fit does not override the maintainer's explicit acceptable-use position. **Verified** from the official issue and contributing policy.
- **The recommendation to capture Fate/Samurai Remnant with RenderDoc is withdrawn.** No RenderDoc installation, launch, injection, or capture should be performed for this project.
- **Nsight Graphics is not a clean replacement.** Its current feature matrix lists Graphics Capture for D3D12 and Vulkan only, while the D3D11 column appears only against the legacy Frame Debugger, marked Deprecated. NVIDIA documents a Steam connection workflow, and the D3D11 Frame Debugger still exists, but it is a deprecated, injection-based path. **Verified** for the documentation; FateSR compatibility is **Unknown**.
- **No fully suitable inspection method currently exists** that is both non-injecting and able to conclusively identify the AA pass. The honest conclusion is to say so rather than escalate to more invasive tools.
- **Static analysis of the installed files is viable but partial.** A read-only scan found 182 header-valid `DXBC` shader containers in `FateSamuraiRemnant.exe`, plus several in data archives. The executable also contains the ASCII strings `FXAA` (80 occurrences), `TAA` (37), `AntiAlias` (5), and `Resolve` (13), but none of the `FXAA` or `TAA` occurrences lie inside a `DXBC` container. These strings are **indicators only**, not proof of the AA implementation.
- **Visual A/B comparison is viable but partial.** It can characterize visible edge smoothing, text softening, ghosting, and relative cost. It cannot identify the shader, sample count, history buffers, or pass order.
- **PresentMon and GPUView are viable for performance only.** They can measure frame time, present mode, sync interval, and GPU and CPU busy time. They cannot identify the AA technique.
- **4K DSR state is unverified.** The game's stored settings record 1920x1080, and a read-only display-mode query was inconclusive. The owner's observation that the resolution list follows the desktop resolution is **Strongly supported** as user experience but was not independently measured here.
- **Revised recommendation:** do not install or run any injector. Continue with non-injecting evidence collection only, and treat a definitive answer as requiring developer documentation or an explicitly authorized, vendor-supported route.

## Research question

**Primary question:** What does the game's anti-aliasing toggle actually do, and how can image quality at 4K be improved without unnecessarily sacrificing performance?

**Inspection question:** Which methods can examine the rendering pipeline or identify the AA implementation without modifying the executable or injecting into the game?

The project's resolution priorities are 3840x2160 (4K DSR) as the primary target, 2560x1440 (DSR) as the secondary comparison, and 1920x1080 (native) as the baseline. The visual goal is to preserve the natural 4K appearance while investigating better AA and performance efficiency.

## Scope, exclusions, and constraints

Included:

- The RenderDoc policy finding and its consequence.
- Current Nsight Graphics D3D11 capability and terms.
- Alternative inspection routes and their limits.
- A corrected DSR statement.
- A checklist for any future authorized inspection.
- An updated recommendation.

Not performed in this revision:

- No software was installed.
- RenderDoc was not launched and no DLL was injected.
- The game was not launched, captured, or modified.
- No game executable, memory, save data, or registry value was changed.
- No DRM was removed or bypassed.
- ReShade, Special K, and 3DMigoto were not installed.
- No NVIDIA, Windows, or in-game setting was changed.
- No shader, texture, or game asset was copied into the repository.

Read-only actions taken: WMI hardware and display queries, a PE header read, a directory listing, a registry read of the stored game settings, a display-mode enumeration attempt, a free-space check, and a read-only scan of the installed files for shader container signatures and ASCII identifiers. The save data was not opened. Shader contents were not written to disk or included in this report.

**Runtime injection risk statement:** Tools such as RenderDoc and Nsight Graphics load their own code into the game process and hook D3D11 and DXGI. Even when they do not modify game files, they can crash the game, interact with the Steam wrapper, or change timing. The policy correction removes RenderDoc from consideration; it does not make injection risk-free for any other tool.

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
| Steam runtime files | `steam_api64.dll`, `steam_appid.txt` containing `1902690` | Directory listing |
| Free disk space | `C:` 56.0 GB, `E:` 111.2 GB | `Get-PSDrive` |
| Installed capture tools | RenderDoc not found at the checked default locations | Path checks |

Notes:

- The brief states 16 GB RAM. The OS reports 31.9 GB. This report uses the measured value and bases no conclusion on RAM capacity. The figure should be confirmed before formal documentation.
- The game's stored settings record `ScreenResolutionW = 1920`, `ScreenResolutionH = 1080`, `WindowMode = 1`, `Vsync = 1`, `FXAA = 1`, `Setting = 4`, and `Resolution = 8`. **Verified** by registry read. The enum meanings are undocumented, and `Vsync = 1` conflicts with the owner's report that V-Sync is off. Do not infer on/off states from these numbers alone.
- The game is running in Graphics Mode, whose documented 60 FPS maximum is consistent with the observed frame rate. This report does not investigate that further.

## 1. RenderDoc maintainer position and withdrawal

### 1.1 Verified statement

In GitHub issue #3832, opened 2026-04-21, the RenderDoc maintainer (baldurk) replied:

> "RenderDoc is only intended for capturing your own programs. Capturing programs that are not your own is not endorsed or allowed for any reason, and I will provide absolutely no support for it."

Source: <https://github.com/baldurk/renderdoc/issues/3832>

The project's contributing document has a section titled "Acceptable use of RenderDoc":

> "RenderDoc is a tool intended for debugging your own projects and programs, those to which you have true ownership of. Use and abuse of RenderDoc for illegal or unethical uses including but not limited to capturing copyrighted programs that you do not own the rights to will not be tolerated. Any questions or issues related to any such use will not be answered and no support will be provided."

Source: <https://github.com/baldurk/renderdoc/blob/v1.x/docs/CONTRIBUTING.md#acceptable-use-of-renderdoc>

### 1.2 What this means for the project

- The maintainer's position is a project policy statement, not a technical limitation. It is explicit, recent, and directly about capturing third-party programs.
- Fate/Samurai Remnant is a copyrighted commercial game. The owner holds a license to play it, not the copyright rights.
- Revision 1's recommendation to attempt a RenderDoc capture is **withdrawn**. The earlier technical assessment of D3D11 support remains factually accurate, but technical capability is not authorization.
- **Do not install or run RenderDoc against Fate/Samurai Remnant.**
- Any future capture work must use a route that is both technically supported and permitted by the tool vendor and the game's terms.

This is **Verified** from primary sources. It is not a legal opinion, and this report does not characterize the activity beyond what the RenderDoc project itself states.

## 2. NVIDIA Nsight Graphics reassessment

### 2.1 Current documentation findings

Checked against the Nsight Graphics 2026.4 user guide, last updated 2026-10-27, and the current release notes.

| Question | Finding | Evidence |
|---|---|---|
| Does native D3D11 frame capture remain supported? | Only through the legacy Frame Debugger path. D3D11 still appears in the API Inspector documentation and in the NVAPI support list. | **Verified** in the user guide |
| Is the legacy D3D11 Frame Debugger deprecated? | Yes. The current feature matrix places D3D11 in the "OpenGL Frame Debugger" row marked `Deprecated`. | **Verified** in the 2026.4 appendix |
| Does current Graphics Capture support D3D11? | No. Graphics Capture is listed as Yes for D3D12 and Vulkan, with the D3D11 column empty. | **Verified** in the 2026.4 appendix |
| When did this happen? | The 2025.2 notes said the Frame Debugger would continue for OpenGL and D3D11. The 2025.5 notes announced the rename to OpenGL Frame Debugger and said Graphics Capture is only for D3D12 and Vulkan. The rename landed in 2026.1. | **Verified** from release notes |
| Does NVIDIA document Steam workflows? | Yes. The launch documentation has a "Connecting to a Steam Application" section, including launching `steam.exe` through Nsight Graphics. | **Verified** in the user guide |
| How does Nsight load into the game? | It launches the application through its own facilities and injects code. The WebGL section explicitly refers to "the method that Nsight Graphics uses for injecting code into your application." | **Verified** in the user guide |
| Do the license terms permit third-party game capture? | The NVIDIA Software License Agreement governs the tool and does not explicitly prohibit or authorize capturing third-party applications. The documented Steam workflow is evidence that Steam games are an anticipated target. The game's own terms still apply. | **Strongly supported** for the Steam workflow; **Unknown** for the license's intent beyond that |
| Is FateSR compatible? | No public report was found. | **Unknown** |

### 2.2 Assessment

Nsight Graphics is a technically possible D3D11 inspection path, but a weak one:

- Its D3D11 support is confined to a legacy Frame Debugger that NVIDIA now marks deprecated. New development is focused on Graphics Capture for D3D12 and Vulkan.
- It is an injecting tool, with the same class of runtime risk as RenderDoc, and it requires the game to be launched under the tool.
- NVIDIA documents a Steam launch workflow, so the workflow is not categorically unsupported by the vendor. The license does not clearly resolve third-party target use, and the game's own terms remain relevant.
- There is no evidence that FateSR is compatible.

**Verdict: not an acceptable automatic replacement for RenderDoc.** It could only be considered as an explicitly approved last resort, with the owner accepting the deprecated D3D11 path and injection risk. This report does not recommend installing or running it.

## 3. Alternative inspection routes

The question here is narrow: can any method identify the AA implementation without modifying the executable or injecting into the game?

### 3.1 Static analysis of installed game files

**Mechanism:** Read the installed executable and data files, locate compiled shader containers, and analyze their metadata and bytecode offline. No game process is launched.

**What was observed in this revision (read-only):**

| Observation | Result | Evidence |
|---|---|---|
| `DXBC` magic in `FateSamuraiRemnant.exe` | 182 occurrences, all 182 header-valid containers (version 1, sane size and chunk count) | **Verified** by a read-only scan and header validation |
| Chunk types in those containers | RDEF 182, STAT 182, ISGN 182, OSGN 176, OSG5 6, SHEX 169, SHDR 13 | **Verified** |
| `DXBC` in data archives | Present in several `.bin` files under `ebc8c781` | **Verified** |
| ASCII identifiers in the executable | `FXAA` 80, `TAA` 37, `AntiAlias` 5, `Resolve` 13 | **Verified** |
| Are the `FXAA` or `TAA` strings inside a `DXBC` container? | No. Zero of the 80 `FXAA` and zero of the 37 `TAA` occurrences were inside a validated container. | **Verified** |
| Offline disassembly tools available | `fxc`, `dxc`, and `dumpbin` were not on PATH | **Verified** |

**What this method can establish:**

- That the game ships compiled Shader Model 4 and 5 shaders in its executable and archives.
- The shader stages and reflection metadata that the containers expose.
- If a suitable disassembler is used, the actual instruction patterns of candidate shaders, which can distinguish an FXAA-like edge-directed filter from a temporal resolve, for example.

**What it cannot establish:**

- Which shader the in-game AA toggle actually selects. That requires runtime linkage that static files alone do not provide.
- Pass ordering, render-target dimensions, sample counts, depth or velocity bindings, or history-buffer use at runtime.
- That a string named `FXAA` corresponds to the AA setting. The 80 `FXAA` strings are outside the shader containers and may be configuration names, shader file names, UI text, or unrelated identifiers.

**Limitations and considerations:**

- The game's EULA and reverse-engineering terms should be reviewed before deeper shader extraction. Reading files is non-modifying, but extracting and decompiling shader bytecode can still be governed by the license.
- No shader content was copied into the repository in this revision. Only counts and container metadata are recorded.
- Disassembly requires a tool that is not currently installed. Installing a standalone offline disassembler is a separate decision and is not part of this task.
- Even a perfect shader inventory would not prove which shader produces the AA seen on screen.

**Evidence level:** The presence of shader data is **Verified**. The ability to identify the AA implementation from it is **Hypothesis**, with moderate confidence at best.

### 3.2 Visual A/B comparison (screenshots and video)

**Mechanism:** Use the game's own AA toggle, capture screenshots or video with an external, non-injecting method, and compare the images.

**What it can establish:**

- Whether AA visibly smooths geometry edges, texture detail, or UI text.
- Whether AA softens text, which is an indicator that it may run after UI composition.
- Whether motion produces ghosting or trailing, which is an indicator of temporal accumulation.
- A rough performance cost by comparing frame-time counters with AA on and off.

**What it cannot establish:**

- The shader identity, pass structure, sample count, depth or velocity usage, or history-buffer behavior.
- MSAA versus post-process AA conclusively. MSAA affects geometry edges but not shader aliasing, while a post-process filter can affect everything, but these are indicators rather than proof.
- Internal render-target dimensions.

**Limitations:** Screenshot compression, UI scaling, and scene motion can confound comparisons. The method is non-injecting and uses the game as shipped.

**Evidence level:** **Strongly supported** as a method; its conclusions about AA technique are **indicators only**.

### 3.3 ETW-based performance tracing (PresentMon, GPUView, Windows Performance Recorder)

**Mechanism:** Trace present and GPU queue events through Event Tracing for Windows. No DLL is injected into the game.

**What it can establish:**

- Presented and displayed frame rate, frame-time distribution, present mode, sync interval, GPU busy time, CPU busy time, and dropped frames.
- Whether AA has a measurable GPU cost at 4K.
- Whether the presentation path is behaving as expected.

**What it cannot establish:**

- Shader identity, AA technique, pass order, or render-target contents.
- Why a frame looks a certain way.

**Limitations:** Requires administrator rights for the trace session. PresentMon is the simplest option. GPUView adds queue-level detail but is a heavier Microsoft tool. Both are official, non-injecting, and appropriate.

**Evidence level:** **Verified** for the method; no AA-implementation conclusion follows from it.

### 3.4 Configuration and in-game settings inspection

**Mechanism:** Read the registry and in-game menus.

**What it can establish:**

- That an AA toggle exists, its current stored value, the configured resolution, and the display mode.
- That the setting is stored under a value named `FXAA`.

**What it cannot establish:**

- What the toggle does in the renderer, or which pass implements it.

This route is already exhausted for the AA question. It remains useful for confirming the DSR and resolution state before any visual test.

### 3.5 Developer or publisher documentation

**Mechanism:** Request technical documentation or clarification from the game's developer or publisher.

**What it can establish:** An authoritative answer about the AA implementation, if they provide one.

**What it cannot establish:** Nothing by itself. Availability is **Unknown**, and no such request has been made.

**Assessment:** This is the only route that could produce a definitive answer without injection, but it depends entirely on the vendor's cooperation.

### 3.6 Tools considered and excluded

| Tool | Why it is not used now | Evidence |
|---|---|---|
| RenderDoc | Maintainer explicitly prohibits capture of third-party programs | **Verified** |
| Nsight Graphics | D3D11 path is legacy and deprecated; injection-based; terms for third-party targets are not explicit | **Verified** for the deprecation; compatibility **Unknown** |
| PIX | D3D12-focused. D3D11 is reached only through D3D11On12, which changes the API path. | **Verified** by Microsoft documentation |
| 3DMigoto | D3D11 wrapper and injector. More invasive than the current policy direction supports. | **Verified** as an injector |
| Special K | DXGI/D3D11 injector with broad hooks. Same concern. | **Strongly supported** |
| ReShade | Post-process injector. Community presets exist for FateSR, but injection is still required. | **Strongly supported** |

### 3.7 Conclusion on inspection routes

**No suitable method currently exists that is both non-injecting and able to conclusively identify the AA pass.** The non-injecting methods can narrow the question:

- Static analysis can inventory shaders and potentially classify an FXAA-like candidate.
- Visual analysis can characterize what the AA looks like.
- ETW tracing can measure what it costs.

Only an authorized capture or vendor documentation can establish which shader runs in which pass. Under the corrected policy, the project should not escalate to an injector to close that gap without explicit authorization.

## 4. Corrected DSR assumption

### 4.1 What Revision 1 said

Revision 1 described a possible situation in which "the Windows desktop can remain 1920x1080 while the game internally renders at 3840x2160 and the driver downsamples after Present."

### 4.2 Correction

That statement is **reclassified as unverified for this game**. It was a general DSR possibility, not an observation of Fate/Samurai Remnant.

The owner observes that the game's available resolution choices are constrained by the active Windows desktop resolution in their configuration. That observation is **Strongly supported** as user experience but was not independently measured in this investigation. It implies that the desktop mode and the in-game resolution are coupled in this setup, which is the opposite of the unverified Revision 1 scenario.

Supporting facts:

- The game's stored settings record 1920x1080. **Verified**.
- The primary display is 1920x1080 at 143 Hz. **Verified**.
- A read-only display-mode enumeration attempt returned no usable mode list, so the presence of a 4K DSR mode could neither be confirmed nor excluded. **Unknown**.
- Whether the game is currently configured at 4K DSR, and whether it actually renders and presents at 4K, is **Unknown**.

### 4.3 How actual render-target dimensions could be established independently

| Method | What it shows | Limits |
|---|---|---|
| Windows display settings and NVIDIA DSR control | The desktop mode and whether DSR factors are enabled | Does not show what the game renders |
| In-game resolution menu | The requested resolution | A request, not proof of every pass |
| Registry or config file after changing the setting | The stored request | Can be stale or ignored |
| Screenshot pixel dimensions | The size of the presented image as captured | Depends on the capture method and may be scaled by the desktop compositor |
| PresentMon or GPUView | Presentation timing, present mode, and queue behavior | Does not report render-target dimensions |
| An authorized graphics capture | Swapchain texture dimensions at Present, plus each pass's RTV size, format, and sample count | Requires injection, which is currently not authorized |
| Vendor documentation | Authoritative pipeline description | Availability Unknown |

**Conclusion:** without an authorized capture, per-pass render-target dimensions remain **Unknown**. Do not assume that a 3840x2160 menu setting means every pass is 4K, and do not assume that the desktop stays at 1080p while the game presents 4K. The in-game setting and the desktop mode must each be recorded, and the swapchain dimensions can only be confirmed by a capture.

## 5. What a future authorized inspection would need to determine

This checklist is retained for a future, explicitly authorized route. It is not executable under the current policy.

### 5.1 AA pass identification

- A full-screen draw, often three vertices with no input layout, pixel shader only.
- Depth test and write disabled, blending usually disabled.
- One color input (the scene color) and one same-size color output.
- Optional depth input.
- No history, velocity, or exposure input for a simple post-process AA.
- The pass appears only when AA is ON, and disappears or changes shader hash when it is OFF.

**Conclusive:** the AA toggle controls pass X, demonstrated by the A/B difference and the bindings.
**Indicator only:** a shader or pass name containing "FXAA" or "AA".

### 5.2 Full-screen post-processing passes

- Enumerate every full-screen pass and its output texture.
- Classify bloom, tone mapping, color grading, depth of field, motion blur, SSAO, upscaling, UI composite, and the AA candidate.
- Record each pass resolution. Half-resolution passes are unlikely to be the final AA.

### 5.3 Depth usage and availability

- Record depth format, dimensions, and sample count.
- Check whether depth is bound as a shader resource to the AA pass.
- Distinguish capture-time visibility from runtime availability. A capture can see depth by construction; runtime depth access through ReShade Generic Depth is a separate, **Unknown** question.

### 5.4 Motion vectors

- Look for screen-sized two-channel float textures, commonly `R16G16_FLOAT`, bound to post passes.
- Check names for "velocity", "motion", or "reprojection".

**Indicator only:** motion vectors also serve motion blur, DLSS, FSR, and other reprojection techniques.

### 5.5 Temporal history

- Look for "prev", "history", or "temporal" textures, and ping-pong pairs that alternate between frames.
- Check whether the AA candidate reads history and writes the current output.

**Do not classify the AA as TAA merely because a previous-frame resource exists.** Bloom, motion blur, exposure adaptation, upscalers, and simple copies can all use previous-frame data.

### 5.6 Projection jitter

- Compare the projection matrix across consecutive frames.
- Look for a sub-pixel offset that changes every frame, or a jitter uniform or Halton table.

**Indicator only:** jitter is used by TAA, TAAU, DLSS, FSR, and some dithering techniques.

**Strong TAA evidence, still not vendor proof:** history plus motion vectors plus per-frame jitter plus a clamping resolve in one pass chain.

### 5.7 Backbuffer resolution and sample count

- Record swapchain width, height, format, and sample count at Present.
- Record scene color and depth sample counts at the main opaque pass.
- Check for resolve passes.

A swapchain sample count of 1 rules out MSAA on the final image, not MSAA earlier followed by a resolve. A multisampled shadow map is unrelated to scene MSAA.

### 5.8 Forward, deferred, or hybrid

- Count MRTs after the opaque pass and record formats.
- Look for albedo, normal, roughness or metalness, and depth in a G-buffer.
- Check whether a lighting pass reads them.
- Check for a depth prepass and forward transparency.

**Indicators only** until the shaders are read.

### 5.9 AA before or after UI

- Locate UI draws in the event list.
- Locate the AA candidate relative to them.
- Compare the UI region between AA ON and OFF.

Event order plus the pixel difference is conclusive for this question.

### 5.10 Conclusive versus indicator summary

| Claim | Conclusive evidence | Indicator only |
|---|---|---|
| The AA toggle controls pass X | X appears only with AA ON and reads the scene color | Shader name contains "AA" |
| Not MSAA on the main scene | Scene color and depth sample counts are 1 | A multisampled resource exists somewhere |
| FXAA family | Single color-only pass with edge-directed neighborhood blending | Registry value named `FXAA` |
| TAA | History plus velocity plus jitter plus clamping resolve | A previous-frame texture exists |
| AA runs before UI | AA event precedes UI draws, and UI pixels do not change with the toggle | UI looks crisp |
| Renderer is deferred | G-buffer MRTs are read by a lighting pass | Many MRTs exist |
| The game renders at 4K | Swapchain and scene targets are 3840x2160 | The menu says 3840x2160 |

## 6. Tool assessment

| Tool | Purpose | Assessment after Revision 2 | Verdict |
|---|---|---|---|
| RenderDoc | DX11 capture and inspection | Technically supports D3D11, but the maintainer explicitly prohibits capturing third-party programs | **Withdrawn. Do not use.** |
| NVIDIA Nsight Graphics | DX11 frame debugging backup | D3D11 only in the deprecated legacy Frame Debugger. Graphics Capture is D3D12/Vulkan. Injection-based. Steam workflow documented. FateSR compatibility Unknown. | **Not adopted. Explicit owner approval required for any use.** |
| PIX | D3D12 capture | D3D12-focused. D3D11 only through D3D11On12, which changes the API path. | **Not applicable.** |
| PresentMon | Non-injecting frame timing | ETW-based. Good for performance and presentation, not for AA identification. | **Usable for performance.** |
| GPUView / Windows Performance Recorder | Non-injecting queue and frame tracing | Official Microsoft tooling. More detail than PresentMon, still no shader identity. | **Optional for performance.** |
| 3DMigoto | Shader-level investigation | D3D11 wrapper and injector. More invasive than current policy supports. | **Excluded.** |
| Special K | Graphics diagnostics | DXGI/D3D11 injector with broad hooks. | **Excluded.** |
| ReShade | Post-processing and depth access | Injector. Community presets exist, but injection is still required. | **Excluded.** |
| Static shader analysis | Offline file inspection | Non-injecting. Can inventory shaders and classify candidates. Cannot link a shader to the toggle. | **Viable, partial.** |
| Visual A/B analysis | Screenshot and video comparison | Non-injecting. Characterizes appearance and rough cost. Cannot identify the implementation. | **Viable, partial.** |

Do not install several tools at once. They hook the same APIs and conflict.

## 7. Expected outputs and storage requirements

Under the revised recommendation, no capture files are expected.

| Output | Approximate size | Notes |
|---|---|---|
| Research notes and metadata | Kilobytes to a few MB | Shader counts, container metadata, hashes |
| Screenshots | A few MB each | For visual A/B comparison |
| Video clips | Tens to hundreds of MB | Already ignored by the repository's `*.mp4`, `*.mov`, and `*.avi` rules |
| PresentMon CSV logs | A few MB per run | Frame-time data only |
| RenderDoc or Nsight captures | None | Not to be produced under this revision |

If an authorized capture route is ever approved, the earlier planning estimate still applies: 4K captures can range from roughly 1 to 10 GB per frame, so at least 40 GB free would be prudent. `E:` has 111.2 GB free. No `.rdc` file should ever be committed. The repository ignores `captures/` but not `*.rdc`, so add `*.rdc` to `.gitignore` before any capture work, or keep every capture outside the repository.

## 8. Recovery and uninstallation

No tool was installed in this revision, so there is nothing to uninstall.

If a tool is installed later under explicit approval:

- Exit the game, Steam, and the tool before uninstalling.
- Uninstall through Windows Settings, Apps.
- Remove any capture or settings folders that are no longer needed.
- Confirm the game directory contains no added DLLs.
- Re-enable the Steam and NVIDIA overlays if they were disabled.
- Never use a global process hook. If one was ever used, restore the `AppInit_DLLs` registry value from the backup the tool writes to `%TEMP%`.

No game files were changed by this revision.

## 9. Unresolved questions

1. Is 4K DSR actually active, and does the game render and present at 3840x2160?
2. What does the in-game AA toggle actually do, and which shader or pass implements it?
3. Is the AA a single color-only pass, or does it use depth, velocity, or history?
4. Does the AA run before or after UI composition?
5. What is the AA's GPU cost at 4K?
6. Can static shader analysis identify a plausible FXAA-family candidate without runtime linkage?
7. Is deeper shader extraction permitted by the game's EULA?
8. Is there any vendor-supported, non-injecting way to inspect this D3D11 title?
9. Does NVIDIA's license or support position cover third-party game capture beyond the documented Steam workflow?
10. Would the developer or publisher provide rendering documentation?
11. What is the actual MSAA sample count of the scene targets, if any?
12. Is the renderer forward, deferred, or hybrid?

## 10. Final recommendation

**Decision: do not install or run RenderDoc against Fate/Samurai Remnant, and do not adopt Nsight Graphics as a substitute at this time.**

Reasoning:

- RenderDoc's maintainer explicitly prohibits capturing third-party programs. The project's policy is recent, direct, and unambiguous. Technical D3D11 support does not change that.
- Nsight Graphics retains only a deprecated legacy D3D11 Frame Debugger, while its current Graphics Capture path is D3D12 and Vulkan only. It is still an injecting tool, and its terms for third-party targets are not explicit. NVIDIA does document Steam workflows, so it is not categorically excluded, but it is not a clean or durable replacement.
- No non-injecting method can conclusively identify the AA pass. Static shader analysis, visual A/B comparison, and ETW tracing can narrow the question but cannot answer it definitively.
- Escalating to 3DMigoto, Special K, or ReShade would increase invasiveness without resolving the policy question.

**Recommended next steps:**

1. Confirm the active desktop resolution and the in-game resolution, and record both. Do not assume the 4K DSR state.
2. If further work is desired, continue with non-injecting evidence: visual A/B screenshots at the configured resolution, PresentMon logs with AA ON and OFF, and optionally a metadata-only static shader inventory.
3. If a definitive answer is required, seek it through developer or publisher documentation, or obtain explicit written authorization for a specific tool and workflow before any injection.
4. Until such authorization exists, treat the AA implementation as **Unknown** and do not install any injector.

This keeps the project within a defensible evidence and permission boundary while still allowing useful, non-invasive work on the 4K visual goal.

## References

All URLs accessed 2026-12-16.

- RenderDoc issue #3832, maintainer statement of 2026-04-21: <https://github.com/baldurk/renderdoc/issues/3832>
- RenderDoc contributing policy, acceptable use: <https://github.com/baldurk/renderdoc/blob/v1.x/docs/CONTRIBUTING.md#acceptable-use-of-renderdoc>
- RenderDoc FAQ, D3D11 support: <https://renderdoc.org/docs/getting_started/faq.html>
- RenderDoc feature list: <https://renderdoc.org/docs/getting_started/features.html>
- RenderDoc v1.47 release notes: <https://github.com/baldurk/renderdoc/releases/tag/v1.47>
- Nsight Graphics 2026.4 user guide, feature matrix: <https://docs.nvidia.com/nsight-graphics/UserGuide/appendix.html>
- Nsight Graphics user guide, launching and Steam connection: <https://docs.nvidia.com/nsight-graphics/UserGuide/launch-application-overview.html>
- Nsight Graphics 2025.2 release notes, Frame Debugger support for D3D11: <https://developer.nvidia.com/nsight-graphics-2025_2>
- Nsight Graphics 2025.5 release notes, Frame Debugger rename: <https://developer.nvidia.com/nsight-graphics/get-started/release-note-v2025.5>
- Nsight Graphics 2026.1 release notes, OpenGL Frame Debugger rename: <https://developer.nvidia.com/nsight-graphics/get-started/release-note-v2026.1>
- Nsight Graphics 2026.4 release notes: <https://developer.nvidia.com/nsight-graphics/get-started/release-note-v2026.4>
- Nsight Graphics copyright and licenses, NVIDIA Software License Agreement: <https://docs.nvidia.com/nsight-graphics/CopyrightAndLicenses/index.html>
- Microsoft, PIX D3D11 capture through D3D11On12: <https://learn.microsoft.com/en-us/windows/pix/gpu-captures/capture-d3d11-apps>
- PresentMon: <https://github.com/GameTechDev/PresentMon>
- Microsoft, GPUView and Windows Performance Toolkit: <https://learn.microsoft.com/en-us/windows-hardware/drivers/display/gpuview>
- 3DMigoto: <https://github.com/bo3b/3Dmigoto>
- Special K wiki: <https://wiki.special-k.info/>
- ReShade: <https://reshade.me/>
- ReShade Generic Depth explanation: <https://guides.martysmods.com/reshade/depth/>
- PCGamingWiki, Fate/Samurai Remnant: <https://www.pcgamingwiki.com/wiki/Fate/Samurai_Remnant>
- Steam store page, AppID 1902690: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>
