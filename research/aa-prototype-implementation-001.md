# Anti-Aliasing Prototype Implementation 001: A Reversible DXGI Post-Process Filter for Fate/Samurai Remnant (PC)

| Field | Value |
|---|---|
| Report ID | research-aa-prototype-001 |
| Date | 2026-12-16 |
| Game edition/build | Fate/Samurai Remnant, Steam AppID 1902690, installed build 15597839, executable FileVersion 1.0.0.0 |
| Status | Prototype built and validated offline; in-game load and application verified at 1080p. The default filter is visually negligible; the stronger comparison mode is visible. CMAA2 (Intel, Apache-2.0) is integrated as the opt-in Technique 4 and validated offline and in game (section 11). |
| Scope | Select an AA approach, build a minimal reversible prototype, validate it outside the game, and define the in-game test |
| Companion reports | [Rendering and frame-rate investigation](rendering-and-frame-rate-investigation-001.md), [Offline shader inventory](shader-inventory-triage-001.md), [FateSamuraiRemnantFix integration review](lyall-integration-review-001.md), [Permission and modding policy review](permission-and-modding-policy-review-001.md) |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**.

## Executive summary

- **Selected approach: a separate DXGI proxy plugin with a spatial D3D11 post-process pass.** It is the least complicated route that can deliver a measurable improvement without modifying any game file, without an ASI loader, and without a new dependency. **Verified** by building and running it.
- **The proxy works in a real D3D11 application.** In the offline harness it loads, forwards DXGI, patches the factory and swap chain vtables, compiles its shaders, and applies the filter before `Present`. **Verified**.
- **The selected filter is a step-adaptive cross-edge blend.** On the synthetic 1080p scene, compared with a 4x supersampled and box-downsampled reference, it raised PSNR from 18.54 to 21.75 dB and SSIM from 0.889 to 0.929. Edge-region PSNR rose from 18.54 to 21.74 dB and flat-region PSNR from 25.88 to 31.47 dB. **Verified** for that scene.
- **The measured GPU cost is small.** At 1080p the AA pass adds roughly 0.04 to 0.10 ms per frame over the copy-only path on the RTX 5070, against a 16.7 ms frame budget. **Verified** in the harness, with run-to-run noise.
- **In-game loading and hooking are verified, but the default filter is visually negligible.** The proxy loaded in Fate/Samurai Remnant, hooked the swap chain, logged 67 `F7` toggles, and wrote capture pairs at 1920x1080 with swap chain format 91 (`B8G8R8A8_UNORM_SRGB`). On the captured frame the filter changed edge pixels by a mean absolute error of 0.415 of 255, and the operator reported no visible difference. UI readability and motion still need judging, but the default setting is not a compelling visible improvement on this content. **Verified** for the captures; generalisation is **Unknown**.
- **CMAA2 is integrated as an opt-in technique and is the strongest candidate so far.** Intel's official CMAA2 2.3 (Apache-2.0, upstream `071c6b0`) runs as `Technique=4` and is not the default. In the proxy harness it beats the existing filter (22.01 dB / SSIM 0.9412 versus 21.75 dB / 0.9352), the sRGB path decodes correctly (21.98 dB / 0.9410), a resize round-trip and 240 presents run cleanly, and a forced failure falls back with an explicit log line. A controlled gameplay comparison found it comparable to official SMAA 1x HIGH, sharper than the game's native FXAA, with zero ringing and a median CPU submit time of 0.017 ms. **Verified** offline and in gameplay; see section 11.
- **Nothing in the game installation was modified by this report.** Installation is an explicit, reversible step that adds `dxgi.dll`, `dxgi_orig.dll`, and `FateSRAA.ini`.
- **Distribution is still governed by the permission position.** This is a local prototype. The EULA question in the permission review is unchanged, and no permission has been granted.

## 1. Selected implementation approach and rationale

The task listed five candidate directions. The comparison below uses the earlier research and the source review.

| Approach | Assessment | Decision |
|---|---|---|
| Runtime graphics plugin (DXGI proxy) | Reaches the swap chain at creation, needs no ASI loader, modifies no game file, and can be removed by deleting files. The game already imports `dxgi.dll`. | **Selected** |
| Shader replacement or modification | Requires identifying the game's AA shader and its pass. The metadata inventory could not do that, instruction-level analysis is not authorized, and a wrong replacement can break rendering. | Rejected for this prototype |
| DirectX 11 post-processing | The prototype is exactly this, hosted in the proxy. It is spatial only and needs no depth or history. | Selected as the filter mechanism |
| Integration with FateSamuraiRemnantFix | The fix has no Direct3D integration point, initializes through `DllMain`, and hooks `MultiByteToWideChar`. Adding graphics work would couple two fragile pattern sets. It also ships a `dinput8.dll` proxy. | Rejected |
| Separate plugin | Keeps the resolution and HUD fix isolated, can follow the loader convention if one is added later, and avoids competing for the same IAT thunk. | Selected, in the proxy form |

Why a DXGI proxy rather than a `dinput8` ASI plugin:

- The game's import table contains `dxgi.dll` and `D3D11.dll` (**Verified** by a read-only PE import dump), so a local `dxgi.dll` is loaded by the game itself.
- FateSamuraiRemnantFix already uses the `dinput8.dll` route. A second `dinput8` proxy would conflict with it.
- The proxy can patch the swap chain vtable as soon as it is created, without an ASI loader or a second plugin host.

The filter is deliberately simple. DLAA and DLSS integration were not attempted: the game exposes no verified motion vectors or depth access, and the earlier reports found no practical vendor-supported path. A spatial filter is the simplest candidate that can improve edges without ghosting.

## 2. Prototype architecture

```
FateSamuraiRemnant.exe
  imports dxgi.dll
    -> local dxgi.dll (this prototype)
         forwards all DXGI exports to dxgi_orig.dll
         CreateDXGIFactory/1/2 patch the factory vtable
         CreateSwapChain* call the original, then patch the swap chain vtable
         Present/Present1 run AaPass::Apply, then call the original Present
         ResizeBuffers releases size-dependent resources, then calls the original

AaPass (D3D11, in the same DLL)
  back buffer -> copy -> shader-readable source texture
  source texture -> full-screen triangle -> AA shader -> intermediate target
  intermediate target -> copy -> back buffer
```

Key details:

- **Forwarding.** `src/dxgi_proxy.def` exports the same 20 names as the system DXGI. All except `CreateDXGIFactory`, `CreateDXGIFactory1`, and `CreateDXGIFactory2` are PE forwarders to `dxgi_orig.dll`. **Verified** by reading the built export table.
- **Hook indices.** Factory `CreateSwapChain` is vtable index 10, `CreateSwapChainForHwnd` 15, `CreateSwapChainForCoreWindow` 16, and `CreateSwapChainForComposition` 24. Swap chain `Present` is 8, `ResizeBuffers` 13, and `Present1` 22. These were read from the MinGW `dxgi.h` and `dxgi1_2.h` declarations and confirmed by a working hook. **Verified** for the interfaces used in the harness.
- **No wrapper objects.** The vtables are patched in place, so the game keeps the real COM identities. The original entries are saved and called from the hooks.
- **Back-buffer read.** A swap chain back buffer normally has only the render-target bind flag, so it cannot be sampled directly. The pass copies it to a shader-readable texture, filters into an intermediate render target, and copies the result back. **Verified** by the harness, which initially failed when it tried to create an SRV on the back buffer itself.
- **State preservation.** The pass saves and restores the viewports, render targets, depth-stencil view, shaders, input layout, topology, rasterizer, depth-stencil, blend, pixel-shader resources, sampler, and constant buffer that it touches.
- **No history.** There is no previous-frame texture, no motion vector, and no depth input, so the pass cannot ghost. It also cannot do temporal reconstruction.
- **Capture.** `FateSRAA.ini` can capture the first N frames or capture on a hotkey. Before and after images are written as 24-bit BMP next to the DLL. This provides visual evidence without RenderDoc.

## 3. Files created

All paths are under `experiments/anti-aliasing/prototype/`.

| File | Role |
|---|---|
| `src/dxgi_proxy.cpp` | DXGI exports, vtable hooks, Present/Present1/ResizeBuffers |
| `src/dxgi_proxy.def` | Export list and forwarders |
| `src/aa_pass.cpp`, `src/aa_pass.h` | D3D11 resources, state save/restore, capture |
| `src/aa_shader.h` | Embedded HLSL, three comparison techniques |
| `src/config.cpp`, `src/config.h` | INI reader and hotkey state |
| `src/log.cpp`, `src/log.h` | File logger |
| `src/common.h` | Shared includes and module paths |
| `FateSRAA.ini` | Default configuration |
| `build.ps1` | MinGW build, optional harness build |
| `install.ps1` | Reversible installation with a manifest |
| `uninstall.ps1` | Removes exactly the recorded files |
| `README.md` | User and developer instructions |
| `test/harness.cpp` | Offline D3D11 scene, 4x reference, present and performance loop |
| `test/compare-bmp.ps1` | PSNR, MAE, SSIM, edge-mask and sharpness metrics |
| `evidence/crop-baseline.png` | Native 1080p crop |
| `evidence/crop-aa.png` | Filtered crop |
| `evidence/crop-reference.png` | 4x reference crop |
| `evidence/offline-metrics.csv` | Final metric values |

`research/aa-prototype-implementation-001.md` is this report. No game file was created, modified, or deleted.

## 4. Build and installation

Environment: Windows, PowerShell 7, MinGW-w64 GCC 16.2.0, NVIDIA GeForce RTX 5070, driver 621.24.

Build:

```powershell
cd experiments\anti-aliasing\prototype
.\build.ps1 -WithHarness
```

The build uses only the installed toolchain. It produces `build\dxgi.dll` and, with `-WithHarness`, `build\test\harness.exe`.

Install (game closed):

```powershell
.\install.ps1
```

The script refuses to overwrite an existing `dxgi.dll` unless `-Force` is passed. It copies the system DXGI to `dxgi_orig.dll`, copies the INI if absent, and writes `.fatesraa-install.json`. Files already at those paths are moved to `.fatesraa-backup` and restored by `uninstall.ps1`; a failed installation rolls back.

For a first run, set `Enabled=0` in `FateSRAA.ini` before launching. That verifies the proxy path without changing the image. Then set `Enabled=1` and relaunch.

## 5. Disable and uninstall

- Runtime disable: press `F7`, or set `Enabled=0` in `FateSRAA.ini`.
- Full removal, with the game closed:

```powershell
.\uninstall.ps1 -RemoveLog
```

The script removes the files recorded by the install manifest. Original game files are untouched, so Steam file verification should find nothing to repair.

## 6. Known limitations and compatibility concerns

- **UI is inside the filter.** The pass runs after the game composes its frame, so text and HUD edges are filtered too. The offline scene does not contain real UI text. UI readability in game is **Unknown** and is the first thing the operator should judge.
- **Spatial only.** No temporal accumulation, no motion vectors, no depth. Fast camera motion can still shimmer, and the filter cannot recover samples that were never rendered.
- **Overlay ordering.** Steam or NVIDIA overlays may patch the same swap chain vtable after the proxy. If they replace the `Present` entry, the AA hook may stop running. The offline harness has no overlay. In-game behaviour is **Unknown**.
- **DXGI export drift.** The proxy forwards the DXGI export set observed on this Windows installation. If a future Windows or driver component imports a newly added DXGI export, the proxy would need to be rebuilt with the updated forwarder list.
- **Format coverage.** The AA pass works on renderable swap chain formats, but the BMP capture supports only 8-bit RGBA/BGRA. The in-game swap chain was 1920x1080 format 91 (`B8G8R8A8_UNORM_SRGB`), so the shader samples linearised sRGB values and the threshold is a linear-luma threshold. HDR or 10-bit output may need different tuning.
- **Present1 dirty rectangles.** The pass filters the whole back buffer and then forwards the original dirty rectangles. A game that updates only part of the back buffer could see unnecessary work or stale regions. FateSR's usage is **Unknown**.
- **DRM and anti-cheat.** No anti-cheat was observed, but its absence is not proven. A proxy DLL is a common modding pattern, yet compatibility with the Steam wrapper is **Unknown** until the game runs.
- **Permission.** The EULA and the project's permission review are unchanged. This prototype is for local testing. Distribution requires the owner's decision and, if pursued, written permission.
- **Resolution state.** The 4K DSR state is still unverified. Confirm the active desktop and in-game resolution before comparing 1440p or 4K results.

## 7. Testing procedure and results

### 7.1 Offline harness

`test/harness.cpp` creates a hidden 1920x1080 window and a real D3D11 swap chain through the proxy. It renders a procedural scene containing rotated one-pixel line families, circle outlines, a fine checkerboard, a zone plate, and colored edges. The same scene is rendered at 7680x4320 and box-downsampled to 1080p as ground truth. The native 1080p image is presented once so the proxy captures before and after images. A 240-present loop measures GPU time with timestamp queries.

Command:

```powershell
cd build\test
.\harness.exe 0.08 1.0 0.0 2 1 0 1
```

Arguments: threshold, strength, sharpness, technique, capture frames, debug mode, AA enabled.

### 7.2 Results

Final configuration: technique 2, threshold 0.08, strength 1.0, sharpness 0.0.

| Metric | Baseline | After AA | Reference | Direction |
|---|---:|---:|---:|---|
| PSNR, all regions (dB) | 18.544 | 21.753 | n/a | Higher is better |
| MAE, all regions | 13.079 | 9.500 | n/a | Lower is better |
| SSIM, all regions | 0.889 | 0.929 | n/a | Higher is better |
| PSNR, edge mask (dB) | 18.535 | 21.743 | n/a | Higher is better |
| MAE, edge mask | 13.107 | 9.521 | n/a | Lower is better |
| PSNR, flat mask (dB) | 25.881 | 31.474 | n/a | Higher is better |
| MAE, flat mask | 1.873 | 1.382 | n/a | Lower is better |
| Laplacian sharpness proxy | 130.266 | 77.713 | 88.425 | Reference is between |

**Verified** with `test/compare-bmp.ps1` on the final harness run. The metrics are for one synthetic scene, not for the game.

Selection evidence:

| Configuration | PSNR (dB) | Sharpness | Note |
|---|---:|---:|---|
| Technique 0, strength 0.30 | 19.63 | 109.2 | Directional along-edge blend |
| Technique 1, strength 1.00 | 15.97 | 112.8 | Morphological reconstruction; rejected |
| Technique 2, strength 0.70 | 21.79 | 78.7 | Within noise of the selected result |
| Technique 2, strength 1.00 | 21.75 | 77.7 | Selected |
| Technique 2, strength 1.00, sharpness 0.10 | 21.59 | 89.8 | Matches reference sharpness, lower PSNR |

Threshold changes between 0.05 and 0.50 had little effect on this scene because most of the filtered pixels have high contrast. Strength has the larger effect. The filter is slightly softer than the 4x reference at the selected setting; sharpness 0.10 corrects that at a small PSNR cost.

The task warned that raw edge-energy reduction is not sufficient evidence. The table therefore separates edge-region and flat-region error, and the visual crops are retained. The flat-region PSNR improves rather than degrades, which argues against a blanket blur.

### 7.3 In-game test

A first in-game session was run on 2026-12-16 with the prototype installed in the Steam build. The operator launched the game through Steam, toggled the filter with `F7`, and captured pairs with `F8`.

Verified environment and behaviour:

| Item | Result |
|---|---|
| Proxy load | `dxgi_orig.dll` loaded, factory and swap chain hooked |
| Renderer | 1920x1080, swap chain format 91 (`B8G8R8A8_UNORM_SRGB`) |
| Filter initialization | D3D11 device acquired, shaders compiled, targets created |
| `F7` toggles logged | 67 |
| Capture pairs | 6 |

The capture pairs behave as expected. `capture_0000` and `capture_0001` have different before/after images, while `capture_0002` and `capture_0003` are byte-identical because the filter was toggled off when they were taken.

Measured on the sharpest captured pair (12:06, 1080p):

| Metric | Before | After |
|---|---:|---:|
| MAE, all regions | 0 | 0.161 |
| PSNR, all regions (dB) | n/a | 42.249 |
| MAE, edge mask | 0 | 0.415 |
| MAE, flat mask | 0 | 0.000 |
| Laplacian sharpness proxy | 6.940 | 6.500 |

An earlier pair with a softer scene changed even less (MAE 0.014 and 0.027 overall). The changes are confined to edge pixels; flat regions are untouched. The operator's observation was that `F7` produced no visible difference. That is consistent with the measurements.

Interpretation: the proxy, the vtable hooks, the shader, the state save/restore, and the hotkeys all work in the game (**Verified**). The default step-adaptive filter is too conservative to be seen on this content (**Verified** for these captures). Whether a different scene, resolution, or stronger setting would make it worthwhile is **Unknown**.

A second pair was captured after rebuilding with `Technique=3`, the un-gated cross-edge blend. `capture_0001` differs while `capture_0000` is identical (filter off). Measured on `capture_0001`:

| Metric | Before | After |
|---|---:|---:|
| MAE, all regions | 0 | 1.312 |
| PSNR, all regions (dB) | n/a | 30.341 |
| MAE, edge mask | 0 | 3.078 |
| MAE, flat mask | 0 | 0.000 |
| Laplacian sharpness proxy | 8.054 | 8.878 |

The operator reported that the difference was visible with technique 3. The change is a general softening of edge pixels; flat regions are untouched. There is no 4K reference for this frame, so whether it is an improvement rather than a blur is a visual judgement, not a measured result. The rise in the sharpness proxy is likely a side effect of blending, not evidence of restored detail.

The remaining in-game checks are UI text readability, motion stability, cutscene behaviour, and 1440p/4K DSR comparison. They are not covered by this session.

## 8. Visual evidence

The evidence crops are a 480x360 region at (300, 200), scaled 2x with nearest-neighbor sampling:

- `evidence/crop-baseline.png`: hard, stair-stepped circles and line families.
- `evidence/crop-aa.png`: smoothed circles and lines with the selected filter.
- `evidence/crop-reference.png`: the 4x supersampled ground truth.

The filtered crop is visibly closer to the reference than the baseline, with the remaining difference concentrated in the finest line patterns. In-game captures were inspected during the 1080p session and the difference was not visible; they are not stored in the repository.

## 9. Performance measurements

Harness, 1920x1080, RTX 5070, 240 presented frames per run, three runs each, GPU timestamps:

| Configuration | Runs (ms/frame) | Mean |
|---|---|---:|
| AA off (copy only) | 0.178, 0.185, 0.178 | 0.180 |
| AA on | 0.209, 0.243, 0.198 | 0.217 |

The delta is about 0.04 ms/frame in this sample. An earlier pair measured a delta of about 0.10 ms/frame. The copy and presentation work is common to both runs, so the delta is the filter cost. At 1080p this is well under one percent of a 60 FPS frame budget. At 4K, assuming the sample count scales with pixels, the filter remains below about 0.5 ms. These are harness numbers, not in-game numbers. **Verified** for the harness; in-game cost is **Unknown** until measured.

The filter cost is dominated by texture samples, not by state save/restore. Reducing the tap count would be the first optimization if 4K in-game measurements show a problem.

## 10. Recommended next development step

The in-game result changes the priority. The default filter works but is not visibly useful at 1080p, and the stronger mode is visible but unvalidated against a reference. The next step is to decide whether the stronger mode is an improvement, and to check 4K DSR.

1. Judge technique 3 on UI text, thin geometry, and a moving camera. It softens edges by design. If it looks like blur rather than cleaner edges, lower `Strength` or return to technique 2.
2. Repeat the capture pair at 4K DSR, where the image is sharper and aliasing is finer.
3. If neither setting produces a convincing improvement, record the negative result and stop pursuing additive post-process AA. The remaining options would be replacing the game's AA pass, which needs pass identification, or temporal reconstruction, which needs motion vectors and depth. Both are outside the current evidence and permission boundary.

If the proxy fails to load in a later build, the log shows which step failed (DXGI forwarding, factory hook, swap chain hook, shader compile, or target creation), and that failure is the next debugging target.


## 11. CMAA2 integration (2026-12-21)

Intel's Conservative Morphological Anti-Aliasing 2 is integrated as the
opt-in `Technique=4`. The default stays `Technique=2`, so existing behaviour
is unchanged unless the INI selects it.

### 11.1 Provenance and licensing

| Field | Value |
|---|---|
| Upstream | [GameTechDev/CMAA2](https://github.com/GameTechDev/CMAA2) |
| Commit | `071c6b0857559f4e36f614362e6d2aab1b61938a` |
| File | `src/CMAA2.hlsl`, official version 2.3, used unchanged |
| File SHA256 | `f11f0965bc0ecde08d9a167346b7083f64eef5d8205e3f0285cf97cc9afc4896` |
| License | Apache-2.0 (Intel Corporation), see `LICENSE-CMAA2.txt` and `THIRD-PARTY-NOTICES.md` |

Only the host-side defines (HIGH preset, typed UNORM UAV stores, sRGB store
conversion, luma edge-detection path), the resource setup and the dispatch
strategy are prototype code. The HLSL is embedded at build time, so the proxy
ships as one DLL plus the INI.

### 11.2 Implementation notes

- The working texture is typeless on 8-bit swap chains. On an sRGB swap chain
  the SRV uses the sRGB format (hardware decode) and the UAV uses the
  matching UNORM format; CMAA2 converts linear results back to sRGB on store.
- Fixed upper-bound direct dispatches are used instead of `DispatchIndirect`,
  because this D3D11 driver does not reliably order UAV writes before an
  indirect dispatch. The official shader bounds-checks against the counters.
- Dispatch dimensions are checked against the D3D11 limit of 65,535 groups
  per dimension before CMAA2 is enabled. The deferred pass needs one group
  per 32 blend locations, so the limit is reached above roughly 12.58
  megapixels: 5120x2880 needs 76,800 groups and falls back to technique 2
  with a log line, while 3840x2160 needs 43,200 and runs.
- CMAA2 filters in place: the back buffer is copied into the working texture,
  CMAA2 reads and writes it, and it is copied back.
- The vertex, hull, domain, geometry, pixel and compute shaders are saved
  with their class instances and restored afterwards (up to 256 instances
  each), and the hull, domain and geometry shaders are unbound for the pass.
  Any of them could otherwise suppress the fullscreen draw and leave a black
  frame, and restoring a dynamically linked shader without its instances can
  disable it.
- Active predication is disabled for the pass and restored afterwards. The
  output-merger UAV bindings (8 slots on feature level 11.0, 64 on 11.1) are
  saved and restored starting after the actual render target count, with
  their counters left unchanged.
- CMAA2 has no strength, threshold or sharpness parameter, so the INI
  `Strength`, `Threshold` and `Sharpness` values only affect techniques 0-3;
  CMAA2 runs at its upstream HIGH preset settings.
- If CMAA2 cannot initialize, the log records
  `AA: CMAA2 FAILED - falling back to technique 2; the captured result is NOT CMAA2`
  and technique 2 runs. `FATESRAA_FORCE_CMAA2_FAIL=1` exercises this path.

### 11.3 Offline regression results

Harness: 1920x1080, 4x SSAA reference. sRGB captures are decoded to linear
before comparison. Every run also executes a 240-present loop.

| Case | PSNR vs reference | SSIM | Notes |
|---|---:|---:|---|
| UNORM, technique 2 | 21.753 dB | 0.9352 | existing default, unchanged |
| UNORM, CMAA2 | **22.013 dB** | **0.9412** | no fallback |
| sRGB, technique 2 | 21.722 dB | 0.9351 | decoded |
| sRGB, CMAA2 | **21.976 dB** | **0.9410** | decoded; logs sRGB conversion |
| sRGB, CMAA2, resize round-trip | n/a | n/a | `ResizeBuffers` 1280x720 and back both succeed; resources recreated; capture identical to the pre-resize capture |
| sRGB, CMAA2, forced failure | n/a | n/a | explicit fallback log; output byte-identical to technique 2 (MAD 0.0) |
| Dispatch boundary math | n/a | n/a | `harness --dispatch-check`: 9/9 pass (5120x2880 needs 76,800 groups and is rejected; 3840x2160 needs 43,200 and fits) |

The UNORM and decoded sRGB CMAA2 results agree, which shows the sRGB
decode/encode path is correct rather than merely active.

### 11.4 Gameplay comparison summary

A controlled comparison on real gameplay (Chapter II Edo street scene: tree
foliage, roof tiles and lattice, HUD and speech-bubble text; 1920x1080
BGRA8 sRGB; native FXAA versus CMAA2 versus official SMAA 1x HIGH on the same
source frames) is summarized here; the full evidence is archived in the Edo
Research Division repository.

| Method | Changed pixels | Gradient-energy ratio | High-frequency ratio | Ringing |
|---|---:|---:|---:|---:|
| CMAA2 | 2.10% | 0.985 | 0.728 | 0 |
| SMAA 1x HIGH | 1.85% | 0.981 | 0.736 | 0 |
| FXAA 3.11 preset 39 | 6.75% | 0.944 | 0.597 | 0 |

CMAA2 keeps UI text crisp and adds no temporal instability on stationary
frames. Each logged timing is the average CPU submit time over a 120-frame
window; across those windows the median was 0.017 ms (p95 0.024 ms) in a
session averaging about 59 FPS. In-game GPU time was not measured.

### 11.5 Remaining limitations

- One synthetic scene offline and one gameplay location; more scenes would strengthen the result.
- In-game GPU time was not measured, and the native-FXAA captures came from a separate session, so there is no like-for-like FXAA timing.
- Motion sequences in the gameplay round were short (three frames), so shimmering was assessed visually, not statistically.
- Overlay and hook compatibility beyond the tested setup is unverified.
- CMAA2 is not bit-reproducible (parallel atomics and list ordering); aggregate metrics vary by at most about 3e-5.

## References

All URLs accessed 2026-12-16.

- [Rendering and frame-rate investigation](rendering-and-frame-rate-investigation-001.md)
- [Offline shader inventory and triage](shader-inventory-triage-001.md)
- [FateSamuraiRemnantFix source-level integration review](lyall-integration-review-001.md)
- [Permission and modding policy review](permission-and-modding-policy-review-001.md)
- [Katana Engine ecosystem audit](katana-engine-ecosystem-audit.md)
- Microsoft, Direct3D 11 documentation: <https://learn.microsoft.com/en-us/windows/win32/direct3d11/atoc-dxgi-overview>
- Microsoft, DXGI documentation: <https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/dx-graphics-dxgi>
- Microsoft, `IDXGISwapChain`: <https://learn.microsoft.com/en-us/windows/win32/api/dxgi/nn-dxgi-idxgiswapchain>
- Microsoft, `IDXGIFactory`: <https://learn.microsoft.com/en-us/windows/win32/api/dxgi/nn-dxgi-idxgifactory>
- MinGW-w64 project: <https://www.mingw-w64.org/>
- Steam store page, AppID 1902690: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>
