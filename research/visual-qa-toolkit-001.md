# FateSR Visual QA Toolkit 001: Screenshot Capture, Visual Comparison, and Performance Analysis

| Field | Value |
|---|---|
| Report ID | research-visual-qa-toolkit-001 |
| Date | 2026-12-16 |
| Game edition/build | Fate/Samurai Remnant, Steam AppID 1902690, installed build 15597839 |
| Platform | Windows PC (Steam), Windows 10/11 64-bit |
| Status | Draft for review |
| Toolkit location | `tools/qa/` |
| Scope | Reusable screenshot capture, visual comparison, and PresentMon performance analysis for Fate/Samurai Remnant visual QA |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**. This report documents a development deliverable, not game research. No game launch, input simulation, game file access, or injection was performed.

## Executive summary

- **Verified** The toolkit is implemented under `tools/qa/` as four Python modules (`common.py`, `capture_game_window.py`, `compare_images.py`, `analyze_performance.py`) plus an example generator (`tools/qa/examples/generate_examples.py`). Only Python 3.14 standard library, Pillow 13.0.0, and NumPy 2.5.5 are required; no new dependencies were installed (Verified by import checks in this environment).
- **Verified** The capture utility identifies a target window by title substring or by auto-detecting the game window (title/process match), captures the window's client area via Pillow's window-aware grab (`ImageGrab.grab(window=hwnd)`), verifies the captured size against the client rectangle, and falls back to a full-screen capture cropped to the client region. Filenames are deterministic (`capture_0001.png`, ...), and a JSON manifest records the timestamp, window handle, window rect, client rect, image size, and capture method (Verified by exercising the tool on a real, non-game window in this environment).
- **Verified** The comparison utility produces a side-by-side image, a difference image (per-channel absolute difference), an overlay image (base with differing pixels marked red), and a metrics JSON with MAD, RMS, and edge-energy measurements (mean and max gradient magnitude) for base, modified, and difference; an ROI restriction (`--roi x,y,width,height`) is supported (Verified by exercising the tool on the synthetic examples).
- **Verified** The performance utility parses PresentMon 1.x- and 2.x-style CSV layouts and computes average FPS, median frame time, P95/P99 frame times, 1% and 0.1% low frame times, frame-time spikes, and CPU/GPU busy time with ratios (Verified by exercising it on a synthetic PresentMon CSV).
- **Unknown** The capture of the actual Fate/Samurai Remnant window is not validated, because the game was not launched, per the task restriction. The sample PresentMon CSV is synthetic; its metrics are valid for that synthetic data only.
- **Hypothesis** A lower edge-energy measurement is a heuristic indicator and not proof of better anti-aliasing; visual inspection of the comparison images remains required.

## 1. Research question and objective

Build a reusable toolkit for capturing, comparing, and measuring Fate/Samurai Remnant's visual quality and performance, to be used to evaluate future graphics modifications (beginning with the AA prototype). The toolkit must not launch the game, automate gameplay, or use injection-based capture tools.

## 2. Scope and exclusions

Included:

- Public/local environment capabilities (Python, Pillow, NumPy, PresentMon, Windows APIs).
- The toolkit source code under `tools/qa/`.
- Synthetic example images and CSV used to exercise the utilities.
- Usage instructions and the output structure.

Excluded:

- Launching the game or any of its processes.
- Simulating keyboard/mouse/controller input.
- Modifying game files, settings, or saves.
- Installing dependencies or using RenderDoc or other injection-based capture tools.
- Legal or licensing conclusions about the game or its assets.

## 3. Method and sources

Environment (verified in this task where noted):

| Item | Value | Evidence |
|---|---|---|
| OS | Windows 11 (build 26100) | Prior environment check |
| Python | 3.14.8 (Miniconda) | Import check |
| Pillow | 13.0.0 | Import check |
| NumPy | 2.5.5 | Import check |
| PresentMon (FrameView SDK) | 1.9.12728.0 | File version check (prior report) |
| ShareX / OBS | 22.5.0 / 33.0.3 | File version check (prior report) |
| Windows Performance Recorder | `wpr.exe` present | Prior report |

Sources read:

| Source | URL |
|---|---|
| Pillow `ImageGrab` documentation / source (window-aware grab) | <https://pillow.readthedocs.io/en/stable/reference/ImageGrab.html> |
| Microsoft Learn, `PrintWindow` (for context only; the toolkit does not assume PrintWindow works) | <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-printwindow> |
| PresentMon CSV column documentation | <https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md> |
| Prior feasibility report | [automated-gameplay-qa-feasibility-001.md](automated-gameplay-qa-feasibility-001.md) |

No game executable was read, no game process was launched, no file under the game directory was touched.

## 4. Architecture

The toolkit is a set of standalone Python command-line scripts plus a shared module. It uses only ctypes against the Win32 API (user32) for window discovery, and Pillow/NumPy for image work.

Directory layout:

```
tools/qa/
├── README.md
├── common.py
├── capture_game_window.py
├── compare_images.py
├── analyze_performance.py
├── examples/
│   ├── base.png
│   ├── modified.png
│   ├── sample_presentmon.csv
│   └── generate_examples.py
└── output/
    ├── Captures/
    ├── Benchmark CSVs/
    ├── Comparison images/
    ├── Test manifests/
    └── Summary reports/
```

`tools/qa/output/Captures/` is excluded from git (see `.gitignore`) because captures are large.

Module roles:

- `common.py` — Win32 window discovery (EnumWindows, GetWindowText, GetWindowRect, GetClientRect, ClientToScreen, process name lookup), image load/save helpers, deterministic capture filename allocation, output layout creation (the five subdirectories above), and JSON read/write helpers.
- `capture_game_window.py` — window targeting (title substring or auto-detect), client-area capture, full-screen fallback with client-region cropping, deterministic naming, and a JSON manifest.
- `compare_images.py` — image loading, optional ROI cropping, MAD/RMS computation, difference and overlay image generation, edge-energy measurement (mean and max gradient magnitude via `np.gradient`), and metrics JSON output.
- `analyze_performance.py` — CSV parsing (PresentMon 1.x and 2.x column aliases), frame-time extraction (frame-time column or timestamp deltas), and metric computation.

Data flow hash:

1. A human launches the game (never done by the toolkit) and, if desired, a window exists.
2. `capture_game_window.py` finds the game window (by `--window` substring or auto-detect) and captures frames.
3. Captures are saved as PNG in `output/Captures/` with a manifest in `output/Test manifests/`.
4. `compare_images.py` compares two capture PNGs (optionally restricted to an ROI) and writes results to `output/Comparison images/`.
5. `analyze_performance.py` reads PresentMon CSV files (e.g., from `PresentMon_x64.exe --output_file ...`) from `output/Benchmark CSVs/` or elsewhere, and writes summaries to `output/Summary reports/`.

## 5. Utilities and usage

### 5.1 `capture_game_window.py`

```
python capture_game_window.py [options]
```

Options:

- `--window TEXT` — target a window whose title contains TEXT (default: auto-detect the game window by title/process).
- `--output DIR` — output directory for PNGs (default: `tools/qa/output/Captures`).
- `--manifest PATH` — manifest JSON path (default: `tools/qa/output/Test manifests/captures_manifest.json`).
- `--count N` — number of captures (default: 1).
- `--name PREFIX` — filename prefix (default: `capture`).
- `--fullscreen` — skip the client-area attempt and always use a full-screen capture.

Behavior:

1. The target window is found (title substring, or auto-detect by title patterns such as "fate/samurai remnant" / "fatesr", falling back to process name containing "fatesr").
2. For each capture, the client area is captured via `ImageGrab.grab(window=hwnd)`; the result is accepted only if its size equals the window's client rectangle.
3. If the client capture fails or mismatches, a full-screen capture is taken and cropped to the client region in screen coordinates.
4. The image is saved as a deterministic PNG (`capture_0001.png`, `capture_0002.png`, ...).
5. A manifest record is appended with: `file`, `timestamp`, `hwnd`, `window_title`, `window_rect`, `client_rect`, `width`, `height`, `capture_method` (`client` or `fullscreen`), and `success`.

Capture failures are recorded in the manifest and printed to stderr; no invalid image is saved.

### 5.2 `compare_images.py`

```
python compare_images.py BASE MODIFIED [options]
```

Options:

- `--out-dir DIR` — output directory (default: `tools/qa/output/Comparison images`).
- `--name PREFIX` — filename prefix (default: `compare`).
- `--roi x,y,width,height` — restrict the comparison to an ROI.
- `--diff-threshold N` — mean per-pixel difference above which an overlay pixel is marked red (default: 30).

Outputs per comparison (named `<name>_side_by_side.png`, `<name>_diff.png`, `<name>_overlay.png`, `<name>_metrics.json`):

- side-by-side: base on the left, modified on the right.
- diff: per-channel absolute difference (`ImageChops.difference`).
- overlay: base with pixels whose mean per-channel difference exceeds the threshold replaced by red.
- metrics JSON: `base`, `modified`, `roi`, `size`, `mad`, `rms`, `edge_energy` (base/modified/difference mean and max), `diff_threshold`, and output file names.

If no ROI is given, the two images must have the same size.

### 5.3 `analyze_performance.py`

```
python analyze_performance.py CSV [CSV ...] [--json OUT]
```

Accepts PresentMon CSV files (1.x format with columns such as `TimeInSeconds`, `msBetweenPresents`, `msCPUBusy`, `msGPUActive`; 2.x/FrameDataStream format with `TimeInSeconds`, `MsBetweenPresents`, `MsCPUBusy`, `MsGPUBusy`). Frame times can also be derived from timestamps when no frame-time column exists.

Computed metrics:

- average FPS (from timestamps if available, otherwise `1 / mean(frame time)`),
- median frame time,
- 95th and 99th percentile frame times,
- 1% and 0.1% low frame times,
- frame-time spikes (frame time above median + 3 × robust sigma, where sigma = 1.4826 × MAD),
- CPU busy: total, average per frame, and mean busy/frame-time ratio (from `MsCPUBusy`/`CPUBusy`),
- GPU busy: total, average per frame, and mean busy/frame-time ratio (from `MsGPUBusy`/`GPUBusy`/`msGPUActive`/`GPUTime`).

With `--json`, a JSON array of per-file results is written.

## 6. Supported metrics

| Metric | Definition | Measured example value |
|---|---|---|
| Capture image size | client (or fallback-cropped) image dimensions | 1299x1053 (Steam window in this environment) |
| Capture method | `client` or `fullscreen` | `client` for the Steam window; `fullscreen` with `--fullscreen` |
| MAD | mean over all pixels and channels of \|base - modified\| | 1.137457 (synthetic base vs modified) |
| RMS | sqrt(mean((base - modified)^2)) | 12.942090 (synthetic base vs modified) |
| Edge energy (mean) | mean gradient magnitude of the grayscale image | base 1.168905, modified 1.165504, difference 0.312853 (synthetic pair) |
| Edge energy (max) | max gradient magnitude | base 114.198292, modified 113.137084, difference 113.844191 (synthetic pair) |
| Average FPS | frames / timestamp span (or 1 / mean frame time) | 58.6441 (synthetic CSV) |
| Median frame time | median of frame times | 16.6000 ms (synthetic CSV) |
| P95 / P99 frame time | 95th / 99th percentile of frame times | 16.6000 ms / 45.0500 ms (synthetic CSV) |
| 1% / 0.1% low frame time | value at the 1% / 0.1% quantile of sorted frame times | 16.6000 ms / 16.6000 ms (synthetic CSV) |
| Frame-time spikes | frames with time above median + 3 × robust sigma | 2 (indices 50, 51) (synthetic CSV) |
| CPU busy | total, average per frame, mean busy/frame ratio | total 860.9000 ms, avg 8.6090 ms/frame, ratio 0.5000 |
| GPU busy | total, average per frame, mean busy/frame ratio | total 774.8100 ms, avg 7.7481 ms/frame, ratio 0.4500 |

## 7. Validation results

All validation below was performed without launching the game.

Capture utility (against a real, non-game window named "Steam" in this environment):

- **Verified** Window enumeration found 176 titled top-level windows.
- **Verified** Client-area capture of the "Steam" window produced a 1299x1053 image, matching its client rectangle (1299x1053).
- **Verified** With `--fullscreen`, the fallback produced a 1299x1053 image (full-screen capture cropped to the client region).
- **Verified** A manifest record was written with timestamp, hwnd, window title, window rect, client rect, size, capture method, and success.
- **Verified** An unknown window target produced a failure record, a stderr message, and no saved image.

Comparison utility (synthetic `examples/base.png` vs `examples/modified.png`):

- **Verified** Outputs: `compare_base_modified_side_by_side.png` (640x240), `compare_base_modified_diff.png` (320x240), `compare_base_modified_overlay.png` (320x240), and `compare_base_modified_metrics.json`.
- **Verified** Recorded values: MAD 1.137457, RMS 12.942090; edge energies (mean gradient magnitude) base 1.168905, modified 1.165504, difference 0.312853.
- **Verified** ROI comparison (`--roi 100,80,40,30`) cropped both images to 40x30 and produced ROI outputs.

Performance utility (synthetic `examples/sample_presentmon.csv`, 100 frames with frame times of 16.6 ms except frames 50 and 51 which are 45.0 ms and 50.0 ms):

- **Verified** Frames 100; average FPS 58.6441; median 16.6000 ms; P95 16.6000 ms; P99 45.0500 ms; 1% low 16.6000 ms; 0.1% low 16.6000 ms; spikes 2 (indices 50, 51); CPU busy total 860.9000 ms (avg 8.6090 ms/frame, ratio 0.5000); GPU busy total 774.8100 ms (avg 7.7481 ms/frame, ratio 0.4500).

Not validated:

- Capture of the actual game window (game not launched).
- Analysis of a real PresentMon CSV from the game (the sample is synthetic).

## 8. Limitations and unknowns

- The client-area capture of the game window is unvalidated; the mechanism was validated only on a non-game window.
- Whether `ImageGrab.grab(window=hwnd)` captures the game window's client area correctly (DirectX 11 swapchain content) is **Unknown**; the task forbids assuming PrintWindow works, and the toolkit does not use PrintWindow.
- The edge-energy metrics are heuristic indicators of high-frequency detail. A lower edge energy is **not** proof of better anti-aliasing; visual inspection of the comparison images is required.
- The sample PresentMon CSV is synthetic; real CSV parsing (column variants, `NA` values, dropped frames) is supported by design but only exercised on the synthetic file.
- The comparison tool requires equal image sizes unless `--roi` is given.
- No plotting library is installed (matplotlib was not confirmed); frame-time plots are not produced by the toolkit.
- The deterministic capture filenames depend on the output directory contents.

## 9. Test organization and example outputs

Standard output structure (created by `common.ensure_output_layout()`):

```
tools/qa/output/
├── Captures/              # game screenshots (ignored by git; large)
├── Benchmark CSVs/        # PresentMon CSV inputs
├── Comparison images/     # side-by-side, diff, overlay, metrics
├── Test manifests/       # JSON manifests
└── Summary reports/      # performance summaries
```

Example outputs (committed):

- `tools/qa/output/Comparison images/compare_base_modified_side_by_side.png`
- `tools/qa/output/Comparison images/compare_base_modified_diff.png`
- `tools/qa/output/Comparison images/compare_base_modified_overlay.png`
- `tools/qa/output/Comparison images/compare_base_modified_metrics.json`
- `tools/qa/output/Comparison images/compare_base_modified_roi_side_by_side.png`
- `tools/qa/output/Comparison images/compare_base_modified_roi_diff.png`
- `tools/qa/output/Comparison images/compare_base_modified_roi_overlay.png`
- `tools/qa/output/Comparison images/compare_base_modified_roi_metrics.json`
- `tools/qa/output/Summary reports/presentmon_summary.json`
- `tools/qa/output/Benchmark CSVs/sample_presentmon.csv`
- `tools/qa/output/Test manifests/example_test_manifest.json`

Synthetic inputs (committed):

- `tools/qa/examples/base.png`, `tools/qa/examples/modified.png`, `tools/qa/examples/sample_presentmon.csv`, `tools/qa/examples/generate_examples.py`.

## 10. Recommendations

1. Have the human operator launch the game and run `python tools/qa/capture_game_window.py` (optionally with `--window` and `--count`) to validate the client-area capture of the real game window.
2. Record real PresentMon CSVs (e.g., via `PresentMon_x64.exe --process_name FateSamuraiRemnant.exe --output_file ... --timed 120`) into `output/Benchmark CSVs/` and analyze them with `analyze_performance.py`.
3. For AA comparisons, declare pass/fail thresholds in a test plan before running (per the prior feasibility report recommendation), and always review the comparison images; do not treat lower edge energy alone as a pass criterion.
4. Keep large captures in `tools/qa/output/Captures/` (git-ignored) or outside the repository.

## References

- [research/automated-gameplay-qa-feasibility-001.md](automated-gameplay-qa-feasibility-001.md)
- Pillow documentation, ImageGrab: <https://pillow.readthedocs.io/en/stable/reference/ImageGrab.html>
- Microsoft Learn, PrintWindow: <https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-printwindow>
- PresentMon CSV documentation: <https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md>
- Toolkit source is absent from the checked tree; see the [maintenance subsystem map](../docs/maintenance/subsystem-map.md#subsystem-maintenance-map) for current source/check locations.
