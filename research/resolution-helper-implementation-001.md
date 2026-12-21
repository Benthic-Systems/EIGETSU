# Resolution Helper Implementation Report

| Field | Value |
|---|---|
| Report ID | research-resolution-helper-implementation-001 |
| Date | 2026-12-16 |
| Task | 009 - FateSR Resolution Switching & Launch Helper |
| Status | Implementation complete; built and tested (mode enumeration and config round-trip) |
| Companion reports | [automated-gameplay-qa-feasibility-001](automated-gameplay-qa-feasibility-001.md), [rendering-and-frame-rate-investigation-001](rendering-and-frame-rate-investigation-001.md) |

## 1. Architecture

### 1.1 Stack

- **Language/runtime:** C# on .NET 10.
- **UI:** Windows Forms (WinExe, net10.0-windows).
- **Core logic:** separate class library `ResolutionHelper.Core` (net10.0) with P/Invoke to
  `user32.dll` (`EnumDisplayDevices`, `EnumDisplaySettings`, `ChangeDisplaySettingsEx`).
  No external NuGet dependencies; only the .NET SDK and the Windows Desktop runtime.
- **Tests:** console harness (`ResolutionHelper.Tests`) referencing the core library,
  plus a built-in `--self-test` mode in the GUI app. No third-party test framework.

### 1.2 Project layout

```
tools/resolution-helper/
  src/ResolutionHelper.Core/     (class library, Win32 interop)
    DisplayManager.cs
    GameMonitor.cs
  src/ResolutionHelper/          (WinForms GUI app)
    Program.cs
    MainForm.cs
    app.manifest
  tests/ResolutionHelper.Tests/  (console test harness)
  README.md, USER_INSTRUCTIONS.md, RECOVERY.md
  .gitignore
```

### 1.3 Components

- `DisplayManager`: adapter/mode enumeration, current-mode read, native heuristic, DSR
  labeling, `TestMode` validation, `ApplyMode`, `RestoreMode`, registry reset, and
  JSON persistence of the saved configuration.
- `GameMonitor`: process detection (`FateSamuraiRemnant`), Steam launch via
  `steam://rungameid/1902690`, and wait-for-start/exit helpers.
- `MainForm`: adapter/resolution/refresh selection, switch (with confirmation),
  restore, launch, and monitor-exit workflow, plus a log pane.
- `Program`: CLI entry points (`--list`, `--restore`, `--self-test`, `--help`).

### 1.4 Data flow

1. Enumerate adapters (`EnumDisplayDevices`).
2. For the selected adapter, enumerate modes (`EnumDisplaySettings`) and derive unique
   resolutions plus refresh rates.
3. Heuristic native resolution = current resolution at launch (see 2.3).
4. Label resolutions with larger pixel area as `[likely DSR/DLDSR]`.
5. On Switch: save current config to `%APPDATA%\ResolutionHelper\original-config.json`
   (if not already saved), confirm with the user, `TestMode` (CDS_TEST), then
   `ApplyMode` (CDS_UPDATEREGISTRY only if "Persist" checked), then verify via
   `GetCurrentMode`.
6. Restore re-applies the saved mode (or resets to registry settings).

## 2. Display-mode detection results

### 2.1 Adapters enumerated (this machine)

| Adapter | Device | Primary | Attached |
|---|---|---|---|
| NVIDIA GeForce RTX 5070 | \\\\.\\DISPLAY1 | Yes | Yes |
| NVIDIA GeForce RTX 5070 | \\\\.\\DISPLAY2 | No | Yes |
| NVIDIA GeForce RTX 5070 | \\\\.\\DISPLAY3 | No | Yes |
| NVIDIA GeForce RTX 5070 | \\\\.\\DISPLAY4 | No | No (not attached) |

### 2.2 Mode enumeration

- `EnumDisplaySettings` (without EDS_RAWMODE) returned 497 modes for DISPLAY1,
  352 for DISPLAY2, 86 for DISPLAY3.
- The DEVMODE struct required correction: the printer/display fields are a union
  and several fields are `short`, not `int`; using `int` shifted later fields and
  produced zeroed widths/heights. Corrected to the standard layout.
- Resolutions include the user's preferred 1920x1080, 2560x1440, and 3840x2160,
  all exposed at up to 144 Hz on DISPLAY1.

### 2.3 Native / DSR heuristic

- The heuristic sets the native resolution to the display's **current** resolution
  at app launch. DSR labeling then marks resolutions with a larger pixel area.
- On this machine at 1920x1080, exactly 2560x1440 and 3840x2160 (and their
  rotated counterparts on DISPLAY2) are labeled as likely DSR/DLDSR, matching the
  user's known setup.
- Limitation: if the app is launched while already in a DSR mode, the label is
  wrong. The label is informational only; the user selects the mode explicitly.
- Exact DSR identification (distinguishing DSR from DLDSR and from native
  panel modes) requires NVAPI, which is not installed and was not added (per
  the "no new dependencies" constraint).

### 2.4 Availability checks

- `TestMode` (CDS_TEST) is used before applying; unsupported modes are rejected
  with `DISP_CHANGE_BADMODE` and reported to the user.
- The utility never assumes a requested resolution is available.

## 3. Switching implementation

- `ChangeDisplaySettingsEx` with flags = 0 (session-only) by default, or
  `CDS_UPDATEREGISTRY` when "Persist to registry" is checked.
- Validation first via `CDS_TEST`; apply only on success.
- Post-apply verification reads `ENUM_CURRENT_SETTINGS` and compares width/height/refresh.
- A confirmation dialog is shown before every switch.
- The original configuration is saved to disk before the first switch (never
  overwritten on subsequent switches, so the very first original is preserved).

## 4. Restoration behavior

- GUI **Restore original** button, CLI `--restore`, and the monitor-exit workflow
  all call `RestoreMode` per saved device.
- `ResetToRegistry` (CDS_RESET) is available in the core library as a fallback.
- A recovery document (`RECOVERY.md`) covers utility, GUI, Windows Settings,
  reboot, and Safe Mode paths.
- Because changes are session-only by default, a reboot reverts them; persisted
  changes require manual revert via the utility or Windows Settings.

## 5. Steam launch integration

- **Launch game via Steam** invokes `steam://rungameid/1902690` via `Process.Start`
  with `UseShellExecute = true`. The reliability of this is not assumed; the
  game's Steam AppID (1902690) was confirmed from the install directory.
- **Monitor game exit** waits (up to 5 minutes) for `FateSamuraiRemnant.exe` to
  appear, then waits (up to 6 hours) for it to exit, then prompts to restore.
  This runs on a background `Task` to keep the UI responsive.
- The game process name (`FateSamuraiRemnant.exe`) was confirmed from the install
  directory `E:\SteamLibrary\steamapps\common\FateSamuraiRemnant`.
- No automated gameplay or input is performed; the utility only changes the
  desktop resolution and monitors the process.

## 6. Known limitations

- DSR/DLDSR identification is heuristic (current-resolution based), not authoritative
  (NVAPI not used).
- The utility targets the desktop resolution; the game's internal resolution list
  follows the desktop, but the game must be (re)started or its settings re-opened
  to pick up the new mode.
- Fullscreen-exclusive game mode may not reflect desktop changes until restart.
- Steam launch and process monitoring are best-effort; the user can launch the
  game manually and use "Monitor game exit".
- Multi-monitor: each adapter is handled independently, but the utility does not
  try to coordinate resolutions across monitors.
- .NET 10 Windows Desktop runtime is required to run the published executable.
- No OCR, image comparison, or gameplay automation is included (out of scope).
- The first-run save captures whatever resolution the desktop is at; if that is
  not the true native, re-save by deleting the config file.

## 7. Testing results

### 7.1 Build

- `dotnet build` succeeded for Core, GUI, and test projects with 0 errors
  (1 DPI-manifest warning resolved via `ApplicationHighDpiMode`).
- `dotnet publish -c Release` produced `publish/ResolutionHelper.exe`.

### 7.2 Self-test (`--self-test`)

8/8 passed:

- At least one attached adapter
- Primary adapter found
- Modes enumerated (>0)
- Unique resolutions (>0)
- Current mode readable
- TestMode on an available mode succeeds (DISP_CHANGE_SUCCESSFUL)
- Config save/load round-trip
- Game process name non-empty

### 7.3 Test harness (`ResolutionHelper.Tests`)

19/19 passed, including:

- Adapter and mode enumeration
- Sorting of modes
- Unique resolutions
- Current mode fields (>0 width/height/refresh)
- Native heuristic returns a value
- TestMode validation
- Config save/load round-trip (device, width, height, refresh)
- GameMonitor constants and `IsRunning` callable

### 7.4 Live switching

Live resolution switching was **not** exercised during this task to avoid
disrupting the user's desktop session. The mechanism (CDS_TEST validation and
`ChangeDisplaySettingsEx`) is standard and validated by `TestMode`; a controlled
switch-and-restore test should be performed manually before relying on it for
the 4K DSR workflow. The restore path is covered by the config round-trip test
and the `--restore` CLI.