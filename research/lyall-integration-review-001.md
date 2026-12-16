# FateSamuraiRemnantFix Source-Level Integration Review 001

| Field | Value |
|---|---|
| Report ID | research-lyall-integration-review-001 |
| Date | 2026-12-16 |
| Target repository | <https://github.com/Lyall/FateSamuraiRemnantFix> (default branch `master`) |
| Status | Draft for review |
| Constraint | Read-only source-code investigation of the public repository and its documentation only. No repository, game file, or memory was modified. Nothing was compiled or executed. |
| Evidence labels | Follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**. Observations are kept separate from explanations. |

Evidence rules for this report:

- **Verified** means the statement is directly supported by the inspected source, the repository files, or the cited public documentation.
- **Hypothesis** means the statement is inferred from code or documentation but not directly proven.
- **Unknown** means insufficient evidence to state anything.
- Documented loader behaviour is quoted from the Ultimate ASI Loader readme; it is a documentation claim, not a test.

## 1. Executive summary

- FateSamuraiRemnantFix is a small, single-translation-unit C++ ASI plugin (`src/dllmain.cpp`) plus a header-only helper file (`src/helper.hpp`). It is built with xmake for MSVC on Windows and produced as `FateSamuraiRemnantFix.asi` (`xmake.lua:1-23`).
- Its whole behavior is runtime, in-memory patching of the game executable image: byte-pattern scans, `VirtualProtect` based writes, byte patches, and SafetyHook mid hooks. It does not modify the executable on disk, and no Direct3D/D3D API is used anywhere in the plugin source.
- The plugin initializes from `DllMain` (it exports no `InitializeASI`), installs a hook on the game exe's `KERNEL32!MultiByteToWideChar` import, and spawns a high-priority thread that runs `Logging`, `Configuration`, `Resolution`, and `HUD`. The first forwarded `MultiByteToWideChar` call is blocked until that thread finishes, so all initialization completes before the game starts producing output through that path.
- Its resolution feature rewrites one resolution (the configured `Width`/`Height`, or the desktop resolution if either is `<= 0`) in the game's resolution list, NOPs the resolution check code, and rewrites the hardcoded `"3840x2160"` resolution string. Its HUD feature keeps a 16:9 base for HUD geometry and remaps several HUD object coordinates for other aspect ratios.
- There is no anti-aliasing, render-scale, performance, or post-processing integration point in this project. Any such feature would require new engineering (DirectX interop or new pattern discoveries).
- Licensing is permissive at every level: the project is MIT, spdlog is MIT (and depends on fmt, MIT), inipp is MIT, safetyhook is Boost-1.0, Zydis is MIT-style, and the Ultimate ASI Loader is MIT.
- Recommendation (section 9): develop a **separate graphics enhancement plugin** (Option B), using FateSamuraiRemnantFix as the architectural reference. See section 7 for the full comparison.

## 2. Source architecture overview

### 2.1 Files and entry points

Repository root (`master` branch):

| File | Role |
|---|---|
| `README.md` | Project description: ASI plugin for Fate/Samurai Remnant adding custom resolutions and ultrawide support. Credits the Ultimate ASI Loader, spdlog, and safetyhook. |
| `LICENSE.md` | MIT license, Copyright (c) 2025 Lyall. |
| `xmake.lua` | Build description (target, sources, include dirs, syslinks, toolchain flags). |
| `.gitmodules` | Declares `external/spdlog` and `external/inipp` as submodules. |
| `FateSamuraiRemnantFix.ini` | Default configuration shipped with the release. |
| `release_body.md` | Release notes template. |
| `.github/workflows/create_release.yaml` | CI: checkout with submodules, xmake build, download Ultimate ASI Loader zip, assemble release zip. |
| `src/dllmain.cpp` | All plugin logic: `DllMain`, `Main`, logging, config, resolution, HUD hooks. |
| `src/helper.hpp` | `Memory` utilities (write, patch bytes, pattern scan, absolute address resolution, IAT hooking) and `Util` helpers. |
| `src/stdafx.h` | Minimal Windows/std includes (`WIN32_LEAN_AND_MEAN`, windows.h, fstream, filesystem, vector). |
| `external/safetyhook/` | Vendored safetyhook (MIT-style/Boost license file) plus Zydis sources. |
| `external/spdlog/`, `external/inipp/` | Git submodules (not checked in here; required for the build). |

Key source locations:

| Item | Location |
|---|---|
| `exeModule = GetModuleHandle(NULL)` | `src/dllmain.cpp:11` |
| Plugin identity (`sFixName`, `sFixVersion`) | `src/dllmain.cpp:15-17` |
| Config file name | `src/dllmain.cpp:21` |
| Log file name | `src/dllmain.cpp:25` |
| `Logging()` | `src/dllmain.cpp:54-93` |
| `Configuration()` | `src/dllmain.cpp:95-132` |
| `CalculateAspectRatio()` | `src/dllmain.cpp:134-168` |
| `Resolution()` | `src/dllmain.cpp:170-229` |
| `HUD()` | `src/dllmain.cpp:231-469` |
| `Main()` | `src/dllmain.cpp:475-489` |
| `MultiByteToWideChar_Hook()` | `src/dllmain.cpp:495-513` |
| `DllMain()` | `src/dllmain.cpp:515-541` |

Build facts (`xmake.lua:1-23`):

- Project name `FateSamuraiRemnantFix`; target kind `shared`; target extension `.asi` (so the output is an ASI plugin DLL).
- Sources: `src/**.cpp`, `external/safetyhook/safetyhook.cpp`, `external/safetyhook/Zydis.c`.
- Include dirs: `external/spdlog/include`, `external/inipp`, `external/safetyhook`.
- `user32` is linked as a system symlink.
- Languages: `cxxlatest`, `clatest`; optimization: `faster`.
- Windows-only platform block: MSVC toolchain, `/utf-8`; release uses `/MT`, debug uses `/MTd`.

CI (`.github/workflows/create_release.yaml`) checks out with submodules, builds with xmake (`xmake f -m release`, `xmake build -v`), downloads the Ultimate ASI Loader zip, and assembles a release zip containing the built `.asi`, the `.ini`, `dinput8.dll` (the loader proxy copied from the loader download), and `UltimateASILoader_LICENSE.md`.

### 2.2 ASI plugin initialization and DLL lifecycle

- The only entry point is `DllMain` (`src/dllmain.cpp:515-541`). Grep over `src/` finds no `InitializeASI` export and no `dllexport`; the plugin therefore does not follow the Ultimate ASI Loader's current plugin convention. Under the loader, such a plugin is only `LoadLibrary`ed; its work starts in `DllMain`.
- In `DLL_PROCESS_ATTACH`, the plugin:
  1. stores `thisModule = hModule` (`src/dllmain.cpp:519`);
  2. gets `KERNEL32.dll` and resolves the original `MultiByteToWideChar`;
  3. calls `Memory::HookIAT(exeModule, "KERNEL32.dll", MultiByteToWideChar_Fn, MultiByteToWideChar_Hook)` (`src/dllmain.cpp:525`), which replaces the game exe's IAT thunk for `KERNEL32!MultiByteToWideChar` with the plugin's hook (`src/helper.hpp:142-176`; the replacement is `*thunk = detourFunction` at `src/helper.hpp:168`);
  4. creates a thread with `CreateThread(NULL, 0, Main, 0, NULL, 0)` and sets `THREAD_PRIORITY_HIGHEST` (`src/dllmain.cpp:528-532`).
- `Main` (called on that thread) runs `Logging()`, `Configuration()`, `Resolution()`, `HUD()`, then sets `mainThreadFinished = true` under a mutex/condition variable (`src/dllmain.cpp:475-489`, `471-473`).
- `MultiByteToWideChar_Hook` (`src/dllmain.cpp:495-513`) intercepts the first `MultiByteToWideChar` call from the game: it re-applies the IAT redirect and then waits on the condition variable until `mainThreadFinished` is set, and only then forwards to the original function. Later calls forward immediately.
- Net effect: logging, config parsing, pattern scans, byte patches, and hook installation all complete before the game's first `MultiByteToWideChar` call. Assumption: the game executable imports `KERNEL32!MultiByteToWideChar`; this is not verifiable from the plugin source alone.

### 2.3 Configuration handling

- The plugin derives its own directory from its module file name (`src/dllmain.cpp:56-60`) and looks for `FateSamuraiRemnantFix.ini` there (`src/dllmain.cpp:98`, config file name at line 21).
- The ini contains two sections: `[Custom Resolution]` with `Enabled`, `Width`, `Height`, and `[Fix HUD]` with `Enabled` (default file `FateSamuraiRemnantFix.ini`).
- Parsing uses `inipp`: `ini.parse`, `ini.strip_trailing_comments()`, then `inipp::get_value` for each key (`src/dllmain.cpp:110-123`).
- Missing config file: the plugin logs an error, calls `spdlog::shutdown()`, and exits the DLL thread with `FreeLibraryAndExitThread` (`src/dllmain.cpp:99-108`).
- There is no config reloading; settings are read once at initialization.

### 2.4 Logging and diagnostics

- Logging uses spdlog: a `basic_logger` writing to `<game exe directory>/FateSamuraiRemnantFix.log` (`src/dllmain.cpp:71`), `spdlog::set_default_logger`, and `spdlog::flush_on(spdlog::level::debug)` (`src/dllmain.cpp:72-73`).
- The log records the version, log file path, module name, module path, module address, and module timestamp (the executable's NT header `TimeDateStamp`, exposed by `Memory::ModuleTimestamp`) (`src/dllmain.cpp:75-84`).
- Config parse results are logged via the `spdlog_confparse` macro (`src/dllmain.cpp:9`, `src/dllmain.cpp:126-129`).
- If spdlog logger creation throws, the plugin falls back to console (AllocConsole + `freopen_s` to `CONOUT$`) and exits (`src/dllmain.cpp:86-92`).
- Many operations log pattern-match addresses (offsets relative to the module base) or log `Pattern scan failed` when a pattern is not found; failures are logged but do not abort.

### 2.5 Memory patching approach

All in `src/helper.hpp`:

- `Memory::Write` (`src/helper.hpp:5-12`): `VirtualProtect` with `PAGE_EXECUTE_WRITECOPY` for `sizeof(T)`, write the value, restore the previous protection.
- `Memory::PatchBytes` (`src/helper.hpp:14-20`): `VirtualProtect` with `PAGE_EXECUTE_READWRITE`, `memcpy` the replacement bytes, restore protection.
- `pattern_to_byte` (`src/helper.hpp:22-40`): converts a hex string into bytes; `?` is a wildcard (two consecutive `?` are consumed as one wildcard byte).
- `PatternScan` (`src/helper.hpp:42-68`): walks the loaded module image (from the DOS header `e_lfanew` to `OptionalHeader.SizeOfImage`) and returns the first match.
- `PatternScanAll` / `MultiPatternScan` / `MultiPatternScanAll` exist (`src/helper.hpp:70-122`) but are not used by `dllmain.cpp`.
- `GetAbsolute` (`src/helper.hpp:131-140`): reads an `int32` at the given address and returns `address + 4 + offset` (RIP-relative displacement resolution).
- `HookIAT` (`src/helper.hpp:142-176`): walks import descriptors, finds the target module by name, walks the first-thunk entries, finds the entry whose import matches the target function, and replaces that thunk pointer with the detour.

### 2.6 Function hooking and SafetyHook usage

- safetyhook is vendored in `external/safetyhook` and used through the easy API, `safetyhook::create_mid(target, destination_fn)`; the target is a pattern-scan result address in the game executable.
- The destination receives a `SafetyHookContext` (x64 layout: `xmm0`-`xmm15`, integer registers, `rax`, `r12`, etc.). Hooks in this project modify context values such as `ctx.rax`, `ctx.xmm0`..`ctx.xmm7`, `ctx.xmm3`..`ctx.xmm5`, and memory through the `Memory::Write` helper.
- Semantics used: the mid hook point is replaced by a stub/trampoline; the destination runs with the original register state; modifications to the context registers are visible to the resumed original code.
- No inline hooks and no VMT/VM hooks are used in this project.

### 2.7 Dependencies and build requirements

Direct dependencies (from `xmake.lua:8-10` and `.gitmodules`):

| Dependency | Source | License |
|---|---|---|
| spdlog | git submodule `external/spdlog` | MIT (plus note: spdlog depends on fmt, MIT) |
| inipp | git submodule `external/inipp` | MIT |
| safetyhook (incl. Zydis sources) | vendored in `external/safetyhook` | Boost Software License 1.0 (safetyhook); Zydis is MIT-style |
| Ultimate ASI Loader + `dinput8.dll` proxy | external download (see `.github/workflows/create_release.yaml`) | MIT |

Build requirements: xmake, MSVC (Windows), C++ latest, Windows-only code (`windows.h`). Release flags: `/MT` + `/utf-8`; debug: `/MTd`.

## 3. Resolution modification implementation

### 3.1 What is modified

All of this happens in `Resolution()` (`src/dllmain.cpp:170-229`), and only when the `[Custom Resolution] Enabled` setting is true.

`Resolution()` first obtains the desktop resolution via `EnumDisplaySettings` (`Util::GetPhysicalDesktopDimensions`, `src/helper.hpp:181-187`), unconditionally. If the configured `Width` or `Height` is `<= 0`, both are replaced by the desktop resolution (`src/dllmain.cpp:177-180`).

Then, when custom resolution is enabled, three things are done to the game executable image:

1. **Resolution list values.** Pattern `C0 03 00 00 00 04 00 00 60 04 00 00 00 05 00 00` is scanned (`src/dllmain.cpp:183`). The first match is the base. The plugin then writes the custom X at `base + 0x24` and the custom Y at `base + 0x54` via `Memory::Write` (`src/dllmain.cpp:188-189`). Comment in source: `// Overwrite 3840x2160`.
2. **Resolution check code NOPed.** Pattern `72 ?? 41 ?? ?? ?? ?? ?? ?? ?? 72 ?? FF ?? 41 ?? ?? 0F 82 ?? ?? ?? ??` is scanned; two 2-byte `0x90` patches are written at the match address and at `match + 0xA` (`src/dllmain.cpp:196-200`). This disables the code path that would reject the custom resolution.
3. **Resolution string rewritten.** Pattern `48 8B ?? 45 33 ?? 4D ?? ?? 49 ?? ?? 41 ?? ?? ?? E8 ?? ?? ?? ?? 45 33 ??` is scanned, and a SafetyHook mid hook is created at the match (`src/dllmain.cpp:207-223`). In the hook, if the string pointer in `ctx.rax` starts with the hardcoded old literal `"3840x2160"`, and the new string (built from the configured X and Y) is no longer than `"3840x2160"`, the new string is `memcpy`'d into the same buffer (the code copies `newRes.size() + 1` bytes).

### 3.2 How supported resolutions are discovered or replaced

- There is no resolution table and no enumeration of supported resolutions. Exactly one custom resolution is supported: the configured `Width`/`Height` (or the desktop resolution if those are `<= 0`).
- The pattern match base is the first match in the module image; all subsequent offsets are hardcoded relative to that base.
- Only the hardcoded literal `"3840x2160"` is rewritten. If the computed `WxH` string is longer than `"3840x2160"` (11 characters), the replacement is silently skipped (`src/dllmain.cpp:217-220`).

### 3.3 When the changes happen

- `Resolution()` runs once, during initialization, from `Main()` (called on the spawned high-priority thread). It is not re-run when the game's resolution changes at runtime.
- The changes are runtime memory changes in the loaded executable image; the executable file on disk is not touched.

### 3.4 Disk versus runtime

- Pattern scanning reads the loaded module image (in-memory bytes of the executable).
- All modifications are performed through `VirtualProtect`-based write or patch on runtime addresses (`src/helper.hpp:5-20`). No code path opens the executable file for writing.

### 3.5 Memory layout assumptions

- Byte patterns are hardcoded for the x64 game executable; the pattern match base offset and the write offsets (`+0x24`, `+0x54`, `+0xA`, `+0xC`, `+0x4`) are assumed to be correct for that build.
- The resolution string code is assumed to pass the string pointer in `RAX` at the hook point.
- HUD absolute addresses are derived from the startup pattern match plus `0xC` and `0x4`, then resolved with `GetAbsolute` (`src/dllmain.cpp:242-243`).
- The register usage in the hooks (`xmm0`/`xmm1` for resolution, `rax`/`r12` for HUD objects) implies an x64 code path; the source contains no architecture check.

## 4. Available integration points

### 4.1 Existing capabilities

| Capability | Mechanism | Evidence |
|---|---|---|
| Custom resolution override | resolution list integer writes; resolution string rewrite; resolution check NOP | `src/dllmain.cpp:183-223` |
| HUD kept at a 16:9 base | HUD size addresses written via `Memory::Write`; `ctx.xmm6`/`ctx.xmm7` adjusted; aspect ratio recalculated from the current resolution observed in the HUD hook (`xmm0`/`xmm1`) | `src/dllmain.cpp:235-281`, `src/dllmain.cpp:245-277` |
| HUD health bar, floating marker, and HUD object remapping | mid hooks that modify XMM registers / `ctx.rax` packing for named objects (capture planes, maps, damage frames, fades, pause menu, letterboxing, gradient) according to `fAspectRatio` / `fAspectMultiplier` | `src/dllmain.cpp:288-331`, `src/dllmain.cpp:338-463` |
| Initialization synchronization | IAT hook on `MultiByteToWideChar` plus a condition-variable wait before the original is called | `src/dllmain.cpp:495-513` |
| Generic runtime patching primitives | `Memory::Write`, `Memory::PatchBytes`, `PatternScan`, `GetAbsolute`, `HookIAT` | `src/helper.hpp:5-176` |
| Logging and ini configuration | spdlog file logger; inipp | `src/dllmain.cpp:54-132` |
| Byte-pattern and availability diagnostics | pattern match addresses are logged; `Pattern scan failed` is logged on miss | `src/dllmain.cpp:185-209`, `src/dllmain.cpp:237-239`, `src/dllmain.cpp:291-312` |

Grep over `src/` for `d3d`, `dxgi`, `DirectX`, `Present`, `Swap`, `shader`, and `Render` returns no matches. The plugin therefore has no Direct3D, swapchain, shader, present, anti-aliasing, frame-time, or utilization integration.

### 4.2 What is missing for graphics enhancement

| Requested capability | Current status | What would be required |
|---|---|---|
| Anti-aliasing diagnostics | Not supported | DirectX device enumeration and frame/present inspection (new engineering); no existing hook point. |
| Rendering configuration options | Only the two booleans plus resolution width/height | New ini keys and new code paths. |
| Graphics settings overrides | Only the resolution override and the resolution-check bypass | Other game settings are untouched; no other override mechanism exists. |
| Performance diagnostics | Not supported | Frame-time/Utilization collection via Windows APIs or DirectX queries (new engineering). |
| Future post-processing integration | Not supported | DirectX/D3D interop and new pattern/hook discoveries. |
| Optional graphics features with independent configuration | Partially: the inipp config could host new sections, but there is no feature registry or plugin API | New feature modules, config keys, and activation flags. |

## 5. Plugin coexistence assessment

### 5.1 Documented ASI loader behaviour (Ultimate ASI Loader readme)

Documented facts (from <https://github.com/ThirteenAG/Ultimate-ASI-Loader/blob/master/readme.md>):

- "An ASI plugin is a DLL renamed to `.asi`. The loader loads it with `LoadLibrary`, then calls its exported `InitializeASI` function."
- "Put ASI files in the game's root directory or in the `scripts`, `plugins`, or `update` folder."
- "Plugins are loaded when the game's own code starts running (`[GlobalSets] DontLoadFromDllMain=1`, the default)."
- The loader supports multiple plugins (`LoadExtraPlugins`, `LoadRecursively`, folder order: `LoadExtraPlugins`, loader's folder, `scripts`, `plugins`).
- "Do the plugin's work there [InitializeASI], not in `DllMain`: `DllMain` runs under the Windows loader lock, where showing a window, waiting for a thread, loading DLLs or using COM can deadlock the game."

FateSamuraiRemnantFix exports no `InitializeASI` (grep over `src/` finds none). Its whole init runs from `DllMain`, on a spawned thread, with a condition-variable wait before the first forwarded `MultiByteToWideChar`.

### 5.2 Coexistence of two `.asi` plugins

- Documented loader behavior allows several `.asi` files in the searched folders, so installing a second `.asi` next to `FateSamuraiRemnantFix.asi` in the game root is not excluded by the loader design.
- The fix's own release already ships the loader proxy (`dinput8.dll`) plus its `.asi`, so the loader infrastructure is present in the game folder once the fix release is installed. A second plugin would need its own `.asi` (and optionally its own loader proxy/license if the loader is not otherwise installed).

### 5.3 Conflict analysis

Each conflict below is inferred from the source; none has been tested.

| Shared resource | Conflict potential | Evidence |
|---|---|---|
| Game exe `KERNEL32!MultiByteToWideChar` IAT thunk | High: `HookIAT` replaces the single IAT thunk pointer, so a second plugin's detour would overwrite the first | `src/helper.hpp:157-170` |
| Resolution list offsets (`+0x24`, `+0x54`) | High: both plugins would write their own values to the same addresses | `src/dllmain.cpp:188-189` |
| Resolution check NOP bytes | High: both would overwrite the same 2 bytes at the same address | `src/dllmain.cpp:199-200` |
| Resolution string buffer | Medium: both may rewrite the same string literal if they target the same pattern | `src/dllmain.cpp:211-223` |
| Mid hook target addresses | Medium: two mid hooks at the same target address would compete for the stub; not directly evidenced in the source | `safetyhook` mid-hook design in vendored `external/safetyhook` |
| Byte patterns | Medium: `PatternScan` returns the first match only; an earlier plugin's modification can change or destroy a later pattern's match | `src/helper.hpp:54-68` |

The only directly evidenced conflict is the IAT thunk and the fixed-offset writes: `HookIAT` writes a single detour pointer, and the resolution writes use hardcoded offsets.

### 5.4 DLL loading order

Documented order: early plugins, then the normal pass in the order `LoadExtraPlugins`, the loader's own folder, `scripts`, `plugins` (subfolders included when `LoadRecursively=1`). Not verified for this specific case.

## 6. Dependency and licensing review

### 6.1 Component licence table

| Component | License (as found in the repository or upstream) | Redistribution requirement |
|---|---|---|
| FateSamuraiRemnantFix | MIT, Copyright (c) 2025 Lyall (`LICENSE.md`) | Retain the copyright and license notice. Permissive; no copyleft. |
| spdlog | MIT (Copyright (c) 2016 - present, Gabi Melman and spdlog contributors) | Retain the notice. spdlog also notes a dependency on fmt (MIT). |
| inipp | MIT (Copyright (c) 2017-2026 Matthias C. M. Troffaes) | Retain the notice. |
| safetyhook | Boost Software License 1.0 (file `external/safetyhook/LICENSE`) | Retain the copyright and license notice. Permissive; no copyleft. |
| Zydis / Zycore | MIT-style permission notice embedded in `external/safetyhook/Zydis.h` | Retain the notice. |
| Ultimate ASI Loader | MIT | Retain the notice. |
| `dinput8.dll` proxy | Part of the Ultimate ASI Loader distribution | MIT. |
| Game executable and game assets | Proprietary | Not redistributed (constraint of this task). |

Forking or modifying FateSamuraiRemnantFix is permitted by its MIT license, subject to retaining the copyright and license notice.

### 6.2 Maintenance status

- Repository created 2025-02-01; last push 2025-03-23; releases v0.0.1 (2025-02-20) and v0.0.2 (2025-03-23).
- Not archived; 0 forks reported; 1 open issue as of 2026-08-01 (`[Bug]: patch can't save resolution setting`), and issue #1 (resolution not changing) was closed.
- CI is limited to the release workflow; there are no automated tests.
- Technique risk: all patterns and offsets are hardcoded for a specific game executable build, so a game update can break the plugin (consistent with the technique used; this is a **Hypothesis** framed by the code).

## 7. Comparison of the two architectural options

### Option A — Extend the existing project

Reuse available today: the same ASI loader setup (the fix's release already ships `dinput8.dll`), the same ini/config conventions, spdlog/inipp, vendored safetyhook, and the xmake build.

Costs:

- The project's scope is narrow (one custom resolution and one HUD aspect fix); the code is a single file with many hardcoded patterns.
- The project shows low maintenance activity (last push March 2025), so merging new graphics work would inherit its fragility.
- The project initializes via `DllMain`, while the current loader documentation recommends `InitializeASI`; extending it would keep that weakness.

### Option B — Separate graphics enhancement plugin

Reuse available today: the Ultimate ASI Loader infrastructure, the MIT-licensed libraries (spdlog, inipp, safetyhook, Zydis), and the existing project as an architectural reference (read-only).

Costs:

- Requires a second `.asi`, second ini/log, and validation that the two plugins do not fight over the same memory (section 5.3).
- The loader proxy (`dinput8.dll`) must be present if not already installed.

### Comparison table

| Dimension | Option A: extend FateSamuraiRemnantFix | Option B: separate plugin |
|---|---|---|
| Loader integration | Already installed via the fix's release | Must ensure the loader/`dinput8.dll` is installed (usually already present) |
| Shared code | Reuses vendored safetyhook/spdlog/inipp in one target | Must decide what to share: re-vendor MIT libraries or extract a common helper library |
| Config | One ini file already | Two ini files (or one shared) |
| Lifecycle | Inherits `DllMain`-based init | Can follow the loader's `InitializeASI` convention |
| Coexistence | Single plugin, no cross-plugin conflicts by construction | Possible conflicts if patches overlap (section 5.3) |
| Maintainability | Coupling: resolution + HUD + new graphics in one codebase | Separation: resolution/HUD fix stays as is; graphics work is isolated |
| Risk from project maturity | Inherits low activity and hardcoded patterns | New plugin can be built/tested independently; the existing project's fragility does not block new work |
| License constraints | MIT, fork allowed with notice retention | MIT-licensed components can be reused with notice retention |

### Recommendation

**Option B — develop a separate graphics enhancement plugin**, using FateSamuraiRemnantFix as the architectural reference. Rationale: the existing project is a narrow, hard-coded, low-activity fix; the loader documentation recommends the `InitializeASI` entry point for new plugins; and the permissive licenses allow reusing the memory-patching and hook patterns without forking the existing project.

## 8. Risks and unresolved questions

Risks:

- All resolution and HUD behavior depends on hardcoded byte patterns and offsets for a specific game executable build; a game update can break pattern matches or offsets (the code logs `Pattern scan failed`, but the affected features then silently do nothing).
- Several hooks rewrite register values (`ctx.rax`, XMM registers) for specific named objects; if the game build changes, those hooks stop firing and the affected UI may regress.
- The resolution string replacement only handles the literal `"3840x2160"`; other custom resolutions are not rewritten (and longer strings are skipped).
- The IAT hook on `MultiByteToWideChar` plus the condition-variable wait means the game blocks on its first wide-char conversion until initialization completes; if initialization hangs, the game can hang at startup.
- The plugin assumes the game exe imports `KERNEL32!MultiByteToWideChar`.
- Coexistence with another plugin is unverified; the known conflict points are the IAT thunk and the fixed-offset resolution writes.

Unresolved questions:

1. Does the game executable import `KERNEL32!MultiByteToWideChar`, and is the assumed code path correct?
2. What is the exact structure behind the resolution list pattern, and why the values are written at `+0x24` and `+0x54`?
3. Which game builds do the byte patterns and offsets match, and how fragile is that mapping?
4. What do the HUD size address computations (`+0xC`, `+0x4`) actually point to, and what are the correct semantics for `HUDSizeXAddr`/`HUDSizeYAddr` in each aspect branch?
5. Do the mid hooks on health bars, floating markers, and HUD objects produce correct results for aspect ratios other than 16:9 and ultrawide?
6. Would a second `.asi` plugin conflict in practice, and which conflict is worse?
7. Are there public, maintained sources for the game exe patterns (symbols, disassembly) that would reduce the fragility?
8. Is any DirectX/D3D integration point discoverable without executing or injecting anything?

## 9. Recommended implementation direction

The most maintainable route for a long-term Fate/Samurai Remnant graphics enhancement project is:

**Develop a separate graphics enhancement plugin (Option B), using FateSamuraiRemnantFix as the architectural reference.**

Concretely:

- Reuse, without forking: the MIT-licensed memory utilities (`Memory::Write`, `PatchBytes`, pattern scanning, `GetAbsolute`, `HookIAT`) as a starting point for a clean helper library, with license notices retained.
- Reuse, with attribution: spdlog, inipp, safetyhook, Zydis, following their licenses.
- Model the new plugin on the loader's current convention: export `InitializeASI` instead of relying on `DllMain`, per the Ultimate ASI Loader documentation.
- Keep the resolution/HUD behavior of FateSamuraiRemnantFix isolated from the new graphics features, because the two touch overlapping game memory (see section 5.3).
- Treat anti-aliasing, render-scale, performance, and post-processing features as new engineering: none of them has an existing integration point in FateSamuraiRemnantFix (section 4.2).

Final recommendation answer: **Develop a separate graphics enhancement plugin (Option B). FateSamuraiRemnantFix is used only as an architectural reference, not extended.**

## References

All URLs accessed 2026-12-16 unless stated otherwise.

- FateSamuraiRemnantFix repository: <https://github.com/Lyall/FateSamuraiRemnantFix>
- FateSamuraiRemnantFix source files: `src/dllmain.cpp`, `src/helper.hpp`, `src/stdafx.h`, `xmake.lua`, `.gitmodules`, `FateSamuraiRemnantFix.ini`, `.github/workflows/create_release.yaml`
- Ultimate ASI Loader readme: <https://github.com/ThirteenAG/Ultimate-ASI-Loader/blob/master/readme.md>
- spdlog: <https://github.com/gabime/spdlog>
- inipp: <https://github.com/mcmtroffaes/inipp>
- safetyhook: <https://github.com/cursey/safetyhook>
- Zydis: <https://github.com/zyantific/zydis>
- Related repository study: [katana-engine-ecosystem-audit-001.md](katana-engine-ecosystem-audit-001.md), [rendering-and-frame-rate-investigation-001.md](rendering-and-frame-rate-investigation-001.md)
