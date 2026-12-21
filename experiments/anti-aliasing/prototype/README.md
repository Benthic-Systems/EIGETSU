# FateSR AA Prototype

A reversible post-process anti-aliasing prototype for Fate/Samurai Remnant.

The prototype is a DXGI proxy DLL. It forwards every DXGI export to a local copy
of the system DXGI, then patches the swap chain vtable so that a small D3D11
full-screen pass can run before `Present`. No game file is modified, and removing
two DLLs and one INI restores the game completely.

## Status

- Offline harness: the proxy loads, hooks a real D3D11 swap chain, compiles its
  shaders, and applies the filter. Measured against a 4x supersampled reference,
  the selected filter improves PSNR from 18.54 to 21.75 dB and SSIM from 0.889 to
  0.929 on the synthetic scene.
- In-game: the proxy loaded, hooked the swap chain, and applied the filter in
  Fate/Samurai Remnant at 1920x1080 (swap chain format 91, BGRA8 sRGB). The
  default filter changed only edge pixels, by a mean absolute error of 0.415 of
  255, and was not visible to the operator. Technique 3 was then tested: it
  changed edge pixels by 3.078 of 255 and was visible, but it is a general edge
  softening and has not been validated against a reference.
- CMAA2 (Intel, Apache-2.0) is integrated as `Technique=4` and validated
  offline and in game: on the BGRA8 sRGB swap chain of FateSR it preserves
  detail (gradient-energy ratio 0.985, high-frequency ratio 0.728) with zero
  ringing, matches official SMAA 1x HIGH on the same frames, and stays sharper
  than the game's native FXAA. It is opt-in; the default remains
  `Technique=2`. Median CPU submit time in game was 0.017 ms per frame.
- The remaining in-game questions (cutscenes, 1440p and 4K DSR, overlays)
  are open. See `research/aa-prototype-implementation-001.md`.

The permission review in `research/permission-and-modding-policy-review-001.md`
still applies. This is a local prototype, not an authorized distribution.

## Requirements

- Windows 10 or 11, x64.
- MinGW-w64 with g++ (the project was built with GCC 16.2.0).
- Fate/Samurai Remnant installed through Steam.
- PowerShell 7 for the scripts.

No package is downloaded or installed by the build.

## Build

```powershell
cd experiments\anti-aliasing\prototype
.\build.ps1 -WithHarness
```

`build.ps1` looks for `g++` on `PATH`, then in the WinGet package directory.
Pass `-MinGW <path to mingw64>` if it cannot find the toolchain.

Outputs:

- `build\dxgi.dll`: the proxy.
- `build\test\harness.exe`: the offline D3D11 harness.

## Install

Close the game, then:

```powershell
.\install.ps1 -GameDir '<path to Fate/Samurai Remnant>'
```

`install.ps1` copies `dxgi.dll`, `dxgi_orig.dll` (a local copy of the system
DXGI) and `FateSRAA.ini` into the game directory and writes a small install
manifest. It refuses to overwrite an existing `dxgi.dll` unless `-Force` is
given. `-GameDir` is required; point it at the Fate/Samurai Remnant
installation directory.

Existing files are never destroyed: anything already at a target path
(proxy, original DLL, INI, manifest) is moved to `.fatesraa-backup` first, and
an existing INI is simply kept. If the installation fails part way, the
script rolls the game directory back to its previous state.

## Use

Launch the game normally through Steam.

- `F7` toggles the filter.
- `F8` captures frames. Captures are written next to the DLL as
  `capture_0000_before.bmp` and `capture_0000_after.bmp`.
- `FateSRAA.log` records loading, hooking, shader compilation, and captures.

The INI controls the filter:

| Key | Meaning |
|---|---|
| `Enabled` | Master switch. |
| `Technique` | 2 is the validated step-adaptive cross-edge blend (default). 4 selects CMAA2 (see below). 0 and 1 are comparison modes. |
| `Strength` | Filter amount, 0.0 to 1.0, for techniques 0-3. CMAA2 ignores it (see below). |
| `Threshold` | Luma contrast below which nothing is filtered. |
| `Sharpness` | Optional unsharp amount after filtering. |
| `CaptureFrames` | Capture the first N frames at startup. |
| `CaptureKey`, `ToggleKey` | Virtual-key codes, 0 disables. |

## Uninstall

Close the game, then:

```powershell
.\uninstall.ps1 -GameDir '<path to Fate/Samurai Remnant>' -RemoveLog
```

The script removes only the files recorded by the install manifest and
restores the originals that `install.ps1` backed up. Without a manifest it
removes nothing, including the log. A version 1 manifest cannot prove which
files existed before installation, so its files are moved to a
`.fatesraa-backup-legacy-<timestamp>` folder; pass `-LegacyRemove` to delete
them instead. If a required backup is missing, nothing is changed and the
manifest is kept so the installation can be recovered; restore the backup and
run the script again. Backups are kept until every file has been restored, so
an uninstall that fails part way (for example on a file locked by another
process) can be retried after closing the program: nothing is consumed twice.

## How it works

1. The game loads `dxgi.dll` from its own directory instead of the system one.
2. The proxy forwards all DXGI exports to `dxgi_orig.dll`.
3. `CreateDXGIFactory`, `CreateDXGIFactory1`, and `CreateDXGIFactory2` patch the
   factory vtable. `CreateSwapChain` and its variants patch the swap chain
   vtable.
4. The `Present` and `Present1` hooks copy the back buffer into a
   shader-readable texture, run a full-screen triangle through the AA shader,
   copy the result back, and restore the D3D11 state they touched.
5. `ResizeBuffers` releases the size-dependent resources first.

The pass is purely spatial. It keeps no history, so it cannot ghost. It runs
after the game has composed its frame, including the UI, which is the main
compatibility trade-off.

## CMAA2 (Technique 4)

`Technique=4` runs Intel's official CMAA2 2.3 at the HIGH quality preset
instead of the custom pixel-shader filter. It is opt-in; `Technique=2` is
still the default.

- **Upstream:** [GameTechDev/CMAA2](https://github.com/GameTechDev/CMAA2) at
  commit `071c6b0857559f4e36f614362e6d2aab1b61938a`, Apache-2.0.
  `src/CMAA2.hlsl` is the official file, used unchanged. See
  `THIRD-PARTY-NOTICES.md`.
- **Embedding:** `build.ps1` embeds the HLSL as a raw string, so the proxy
  stays a single `dxgi.dll` plus the INI.
- **Host-side defines:** HIGH preset, no extra sharpness, luma edge-detection
  path, typed UNORM UAV stores, and linear-to-sRGB conversion on store when
  the swap chain is sRGB. The defines and the dispatch strategy are the only
  prototype-specific parts.
- **sRGB path:** on an sRGB swap chain the working texture is typeless, the
  SRV uses the sRGB format (hardware decode) and the UAV uses the matching
  UNORM format, so CMAA2 works in linear space and converts back on store.
- **Dispatch:** fixed upper-bound direct dispatches. `DispatchIndirect` is
  avoided because this D3D11 driver does not reliably order UAV writes before
  an indirect dispatch.
- **Fallback:** if CMAA2 cannot initialize (unsupported format or feature
  level, missing `d3dcompiler_47.dll`, resource failure), the log records
  `AA: CMAA2 FAILED - falling back to technique 2; the captured result is
  NOT CMAA2` and the technique-2 filter runs instead. Setting the
  `FATESRAA_FORCE_CMAA2_FAIL=1` environment variable exercises this path in
  the harness.
- **Filter controls:** CMAA2 has no strength, threshold or sharpness
  parameter, so `Strength`, `Threshold` and `Sharpness` only affect
  techniques 0-3. CMAA2 runs at the upstream HIGH preset settings.
- **In place:** the back buffer is copied into the working texture, CMAA2
  reads and writes it, and the result is copied back.

## Test harness

`test\harness.cpp` renders a procedural scene at 1080p, renders the identical
geometry at 4x and box downsamples it as ground truth, then presents once so the
proxy can capture before/after images. `test\compare-bmp.ps1` reports PSNR,
MAE, block SSIM, edge-mask metrics, and a Laplacian sharpness proxy. Pass
`-Srgb` to decode the baseline and output images from sRGB to linear before
computing PSNR, MAE and SSIM, matching the harness's sRGB swap-chain path; the
reference is already linear and is not decoded.

```powershell
cd build\test
.\harness.exe 0.08 1.0 0.0 2 1 0
..\..\..\test\compare-bmp.ps1 -Baseline baseline.bmp -After capture_0000_after.bmp -Reference reference.bmp
```

Arguments are threshold, strength, sharpness, technique, capture frames,
debug mode, AA enabled, sRGB swap chain, resize round-trip, and an optional
input BMP path. For example, `0.08 1.0 0.0 4 1 0 1 1 1` runs CMAA2 on an sRGB
swap chain with a 1280x720 resize round-trip.

`harness.exe --dispatch-check` tests the CMAA2 dispatch size calculations
against the D3D11 per-dimension limit without creating a device.

`test\install-tests.ps1` exercises `install.ps1` and `uninstall.ps1` in
throwaway directories: fresh install, pre-existing file preservation, refusal
without `-Force`, rollback after a partial failure, legacy manifests and
`-RemoveLog`. It touches no game installation.

## Known limitations

- The filter runs after UI composition, so text can be softened. This must be
  checked in game.
- The swap chain format must be an 8-bit BGRA/RGBA format for capture. The AA
  pass itself handles other renderable formats but the threshold is tuned for
  SDR content.
- CMAA2 needs feature level 11.0 and `d3dcompiler_47.dll`. Below that, or
  on a non-8-bit swap chain format, it logs the fallback and runs technique 2.
- CMAA2 dispatch dimensions are guarded: the deferred pass needs one group
  per 32 blend locations, and D3D11 allows 65,535 groups per dimension. That
  limit is reached above roughly 12.58 megapixels (for example 5120x2880
  needs 76,800 groups), where the proxy logs the limit and falls back to
  technique 2. 4K (3840x2160, 43,200 groups) is within the limit.
- Overlays that patch the same swap chain vtable after this proxy may replace
  the hook.
- The proxy forwards the DXGI export set observed on this Windows
  installation. A newly added DXGI export would require a rebuild.
- The EULA and permission position are unresolved. See the permission review.
