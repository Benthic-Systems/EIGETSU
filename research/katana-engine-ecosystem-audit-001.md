# Katana Engine Ecosystem Audit: Modding Tools, Reverse-Engineering Resources, and the DX11 Anti-Aliasing Landscape for Fate/Samurai Remnant (PC)

| Field | Value |
|---|---|
| Report ID | research-katana-ecosystem-audit-001 |
| Date | 2026-12-16 |
| Game edition/build | PC (Steam, AppID 1902690), release build not inspected |
| Status | Draft for review |
| Scope | Five named public projects; DX11 rendering environment; existing AA options; candidate AA approaches |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**.

## Executive summary

- Of the five audited projects, only two explicitly target Fate/Samurai Remnant. Lyall's ASI fix addresses custom resolutions and ultrawide HUD support, and DeathChaos25's fdata_dump addresses archive extraction. Neither modifies rendering or anti-aliasing.
- The three umin135 projects (Kissaki, Kashira Mod Manager, katanaDOCS) are Dead or Alive 6: Last Round (DOA6LR) first. No FateSR support is claimed, demonstrated, or documented for any of them. Their Katana Engine format knowledge is likely partly transferable, but that is a hypothesis that requires independent verification.
- No public tool in this set improves Fate/Samurai Remnant's anti-aliasing. The currently available options are the in-game AA toggle, post-process injection (ReShade), and supersampling/downsampling, each with unmeasured quality and unresolved compatibility questions.
- The technique used by the in-game AA toggle is not documented publicly (Unknown). Driver-level AA overrides are associated with a cutscene-skipping bug (Strongly supported, community reports) and must not be assumed to work.
- Licensing differs sharply: MIT for Lyall's fix, GPL-3.0 for fdata_dump and Kissaki, and no license at all for Kashira Mod Manager and katanaDOCS (all rights reserved by default).
- No AA implementation is selected in this report. The candidate approaches are listed for later measurement, not as recommendations to adopt.

## Research question

What do the five named projects actually do, how compatible are they with Fate/Samurai Remnant PC, and what is the current state of the game's DirectX 11 rendering and anti-aliasing options? Which approaches could plausibly improve image quality, and what evidence would be needed before claiming compatibility?

## Scope and exclusions

Included:

- Lyall/FateSamuraiRemnantFix
- DeathChaos25/fdata_dump
- umin135/Kissaki
- umin135/KashiraModManager
- umin135/katanaDOCS
- The game's DX11 rendering environment, documented AA options, and candidate AA approaches

Excluded:

- Executing any of the tools against game files.
- Inspecting or modifying game files, executables, or installations.
- Writing executable code.
- Selecting or implementing an AA technique.

## Method and sources

- GitHub REST metadata, README files, repository trees, release notes, and issue trackers were read for each project (accessed 2026-12-16).
- Repository source layout and file names were examined to determine capabilities, dependencies, and supported games. No third-party source code was copied.
- Game-side facts were gathered from PCGamingWiki, the Steam store page, the official Japanese rendering page, Steam discussions, ResetEra, Nexus Mods, the Special K wiki, the RenoDX mod list, and ProtonDB.
- No game installation was available in the audit environment, so no claim in this report is based on direct observation of Fate/Samurai Remnant's files or runtime behavior.

## Compatibility matrix

As of 2026-12-16.

| Project | Category | Explicit FateSR support | FateSR-demonstrated features | Verified only on other Katana titles | License | Maintenance | Reuse outlook |
|---|---|---|---|---|---|---|---|
| [Lyall/FateSamuraiRemnantFix](https://github.com/Lyall/FateSamuraiRemnantFix) | Runtime ASI plugin (C++) | Yes, built specifically for this game | Custom resolution replacement; ultrawide support with 16:9 HUD centering | None claimed | MIT | Low activity; last push 2025-03-23; releases v0.0.1 and v0.0.2 | Reuse/adapt: yes (MIT), for resolution and HUD work |
| [DeathChaos25/fdata_dump](https://github.com/DeathChaos25/fdata_dump) | Asset extraction tool (C#) | Yes, listed under "Currently Confirmed working games" | fdata archive extraction; FateSR-specific decompression fix in v1.7.0 | Also supports many other Katana titles | GPL-3.0 | Active; release 1.7.0 on 2026-12-15 | Reuse as an external tool; code reuse only under GPL terms |
| [umin135/Kissaki](https://github.com/umin135/Kissaki) | Asset viewer (C# WPF) | No | None | Asset preview and export on DOA6LR | GPL-3.0 | Active; v0.3.1 released 2026-11-09 | Adapt only after independent FateSR verification; GPL obligations apply |
| [umin135/KashiraModManager](https://github.com/umin135/KashiraModManager) | Mod manager (C# Avalonia) | No | None | DebugMod patching and authoring on DOA6LR | None declared | Active through 2026-07-22; v0.1.0 | Avoid code reuse until licensing is resolved |
| [umin135/katanaDOCS](https://github.com/umin135/katanaDOCS) | Documentation | No | None | G1M, NUNO, RDB/RDX/FDATA analysis on DOA6LR | None declared | Dormant since 2026-07-22 | Reference only; verify every claim against FateSR independently |

## Project audits

### 1. Lyall/FateSamuraiRemnantFix

**Repository:** <https://github.com/Lyall/FateSamuraiRemnantFix> (PCGamingWiki links a Codeberg mirror at <https://codeberg.org/Lyall/FateSamuraiRemnantFix>; this audit covers the GitHub repository).

#### What it does

A C++ ASI plugin for Windows that loads through an ASI loader (the release uses a `dinput8` proxy) and patches the game executable in memory. It provides:

- A custom-resolution option that replaces the game's 3840x2160 resolution-list entry (and bypasses the associated resolution checks).
- A HUD fix that centers the HUD to 16:9, covering HUD size, health bars, floating markers, HUD objects, pause menu, letterboxing, and related elements.

It does not hook Direct3D or alter rendering, shaders, or anti-aliasing. Its hooks target executable code and one `MultiByteToWideChar` import, using pattern scans.

#### Fate/Samurai Remnant support

**Verified:** explicitly supported. The project exists only for this game and the README describes an ASI plugin for Fate/Samurai Remnant with custom resolutions and ultrawide support.

#### Demonstrated with FateSR

- **Verified (project documentation):** custom resolutions and 16:9 HUD centering, with gameplay and cutscene screenshots in the README.
- **Verified (release history):** v0.0.1 (2025-02-20) and v0.0.2 (2025-03-23, which disabled resolution checks, referencing issue #1).

#### Known only from other Katana Engine games

Not applicable. No other games are claimed.

#### Dependencies, license, maintenance

- Runtime: Ultimate ASI Loader (per README credits).
- Build/vendored components: spdlog, safetyhook (with Zydis), inipp.
- License: MIT for the project itself. Vendored components carry their own licenses and must be reviewed before redistribution.
- Maintenance: low activity. Last push 2025-03-23, 6 stars, 0 forks, 1 open issue as of 2026-12-16.

#### Limitations

- No AA, shader, or rendering features.
- Uses pattern scanning tied to the executable build, so game updates can break it (Hypothesis, supported by the technique used).
- Open issue #2 reports the resolution setting not persisting after a restart (reported by a user, not reproduced here).
- HUD fix targets specific named HUD objects, so untested screens may be incomplete.

#### Reuse assessment

**Reuse or adapt: yes.** MIT licensing is permissive. The resolution feature is directly useful for supersampling experiments, and the codebase is a compact example of runtime patching for this game. It offers no AA functionality itself.

### 2. DeathChaos25/fdata_dump

**Repository:** <https://github.com/DeathChaos25/fdata_dump>

#### What it does

A C# (.NET 6) console tool that extracts Koei Tecmo `.fdata` archives. It reads RDB/RDX index data, auto-detects fdata format variants, performs pre-processing passes (`.name` file discovery, filename derivation, kidssingletondb processing for grouping), and writes extracted files into categorized output folders. It supports resumable "session" dumps and language-folder handling.

#### Fate/Samurai Remnant support

**Verified:** explicitly supported. The README lists Fate/Samurai Remnant under "Currently Confirmed working games". The 1.7.0 release notes also mention a fix for compressed files stored at the same size as their original, described as "common in Fate/Samurai Remnant".

#### Demonstrated with FateSR

- **Verified (project documentation and release notes):** extracting FateSR fdata archives, including the decompression edge case fixed in 1.7.0.

#### Known only from other Katana Engine games

The same tool is confirmed for Fairy Tail 2, Dynasty Warriors: Origins, Rise of the Ronin, Atelier Yumia, Fatal Frame II remake, Attack on Titan 3, Fire Emblem Warriors: Three Hopes, and Nioh 3. Filename recovery quality varies by game; the strongest name recovery is documented for Attack on Titan 3.

#### Dependencies, license, maintenance

- .NET 6 runtime.
- NuGet: CsvHelper 30.0.1, YamlDotNet 9.1.4.
- Bundled native references: `lwio.dll` and `p5spclib.dll` (provenance and license not documented in the repository).
- License: GPL-3.0.
- Maintenance: active. Latest release 1.7.0 on 2026-12-15; 58 stars, 5 forks, 3 open issues as of 2026-12-16.

#### Limitations

- Extraction-oriented; repacking is not documented in the README (Unknown).
- Large dumps can take hours.
- Filename recovery depends on `.name` files and database heuristics; some files remain hash-named.
- GPL-3.0 copyleft applies to code reuse.
- Undocumented provenance of the bundled native DLLs is a redistribution risk.

#### Reuse assessment

**Reuse: yes, as an external tool; extend only with GPL awareness.** It is the strongest FateSR-relevant asset tool in this set. If its code is incorporated into another project, that project must comply with GPL-3.0.

### 3. umin135/Kissaki

**Repository:** <https://github.com/umin135/Kissaki>

#### What it does

A C# WPF (.NET 8) asset viewer for Katana Engine games. It scans Steam libraries for known games, reads RDB/fdata containers, decodes G1T textures and G1M models for preview, performs KTID-based name recovery with bundled name dictionaries, and offers bundle export (work in progress).

#### Fate/Samurai Remnant support

**Verified (absence):** not supported explicitly. The README states the tool is "currently tested against Dead or Alive 6 Last Round". The Steam scanner's known-game table does not include Fate/Samurai Remnant (AppID 1902690). The bundled name dictionaries are DOA6/DOA6LR related; no FateSR dictionary is present.

There is a generic fallback that can open an unknown Katana Engine directory containing `root.rdb` and `root.rdx` (`GameProfile` falls back to `fdata_package`). Whether a FateSR installation matches that layout is **Unknown**, and whether its G1M/G1T versions parse correctly is also **Unknown**.

#### Demonstrated with FateSR

None found.

#### Known only from other Katana Engine games

- **Verified (README):** asset preview and raw export on DOA6LR.
- **Not verified:** other games in the scanner list (Venus Vacation PRISM, Rise of the Ronin, Atelier Yumia, Fatal Frame II remake, Nioh 3) are detected, but the README does not claim they are fully tested.

#### Dependencies, license, maintenance

- .NET 8 Desktop Runtime (Windows 10/11 x64).
- WPF; AdonisUI 1.17.1, BCnEncoder.Net 2.2.0, SixLabors.ImageSharp 3.1.7, CommunityToolkit.Mvvm 8.3.2, Ookii.Dialogs.Wpf 5.0.1, OpenTK 4.9.3, OpenTK.GLWpfControl 4.3.4.
- License: GPL-3.0.
- Maintenance: active. v0.3.1 on 2026-11-09; 2 stars, 0 forks, 1 open issue (an unrelated recompilation request) as of 2026-12-16.

#### Limitations

- Mesh export (OBJ/glTF) is not implemented; only raw asset extraction is supported.
- Bundle export is incomplete for some asset types.
- DOA6LR-oriented dictionaries and game profiles.
- No documented FateSR testing.

#### Reuse assessment

**Adapt only after verification.** GPL-3.0 is compatible with reuse in a GPL-licensed context, but not with closed licensing. For FateSR, the tool would first need a game profile, a name dictionary, and format verification.

### 4. umin135/KashiraModManager

**Repository:** <https://github.com/umin135/KashiraModManager>

#### What it does

A C# (.NET 8, Avalonia) mod manager for Katana Engine games. It detects games via Steam or manual paths, creates a mod folder inside the game directory, and applies mods by patching the RDB index rather than rewriting large fdata files, so reverting is fast. The README states that only DebugMod is currently supported, with a single-file `.ktmod` format planned (v0.1.0 notes say ktmod creation/installation is now possible). It also ships an editor with material/variant authoring for DOA6LR.

#### Fate/Samurai Remnant support

**Verified (absence):** not supported explicitly. The README states development and testing are primarily on DOA6LR. Known game profiles are DOA6LR (verified), Venus Vacation PRISM, and Fatal Frame II remake (unverified). FateSR is not in the profile list.

Detection is generic (presence of `fdata_package/root.rdb`), so a FateSR install could appear as an unknown Katana game if it uses that layout (**Unknown**). Applying mods to it would be unverified and potentially unsafe.

#### Demonstrated with FateSR

None found.

#### Known only from other Katana Engine games

- **Verified by the author:** DebugMod patching on DOA6LR (`Verified = true` in the game profile).
- **Unverified:** VV PRISM and Fatal Frame II profiles.

#### Dependencies, license, maintenance

- .NET 8; Avalonia 12.0.5; CommunityToolkit.Mvvm 8.4.1.
- License: none declared. Under default copyright, all rights are reserved; reuse requires the author's permission.
- Maintenance: active through 2026-07-22. v0.1.0 released 2026-07-22; 9 stars, 1 fork, 0 open issues as of 2026-12-16.

#### Limitations

- DOA6LR-centric; no FateSR profile.
- DebugMod only per README; ktmod still maturing.
- No license.
- Patching semantics are game-specific and unverified elsewhere.

#### Reuse assessment

**Avoid code reuse until licensing is resolved.** It is useful as a reference for how index-level patching is conceived, and as an end-user tool it is unverified for FateSR. Do not test it on a game installation without backups.

### 5. umin135/katanaDOCS

**Repository:** <https://github.com/umin135/katanaDOCS>

#### What it does

A documentation-only knowledge base on Katana Engine asset formats: RDB/RDX/FDATA index and data layers, KTID hashing, G1M containers, skeletons and matrices, geometry, the NUNO cloth system, textures/materials/physics, a ktmod design sketch, and open problems.

#### Fate/Samurai Remnant support

**Verified (absence):** not supported explicitly. The README states the only fully verified game is DOA6: Last Round, and that same-engine relatives (Wo Long, Nioh, Atelier, and others) look similar but are unverified. FateSR is not named as verified.

#### Demonstrated with FateSR

None found.

#### Known only from other Katana Engine games

G1M/NUNO/RDB format analysis verified on DOA6LR.

#### Dependencies, license, maintenance

- No code dependencies.
- License: none declared. The documents are copyrighted by default; they may be read and cited but not republished without permission.
- Maintenance: dormant since 2026-07-22 (single-day publication burst); 1 star.

#### Limitations

- DOA6LR-only verification; the author explicitly warns that the ktmod design is unstable and that some explanations are hypotheses.
- Some problems remain unsolved.

#### Reuse assessment

**Reference only.** It is valuable for building a FateSR-specific verification backlog, but every claim must be re-verified against FateSR data, and its text must not be copied into this repository.

## Fate/Samurai Remnant DirectX 11 rendering environment

### Verified facts

- **API:** Direct3D 11 (PCGamingWiki API table; Steam system requirements).
- **Platform:** Windows 10/11, 64-bit.
- **Engine:** Katana Engine (PCGamingWiki cites the game director; Koei Tecmo describes Katana Engine as proprietary).
- **Developer/publisher:** Omega Force and Kou Shibusawa / Koei Tecmo.
- **Official render limits:** Steam version up to 2160p (4K) and 120 FPS (official Japanese rendering page).
- **Display modes:** Exclusive fullscreen and borderless fullscreen windowed are available (PCGamingWiki).
- **In-game AA:** exposed as a toggle in the graphics settings (PCGamingWiki).
- **Upscaling:** no native DLSS/FSR/XeSS is recorded; PCGamingWiki points to workarounds (High-fidelity upscaling section).
- **HDR:** no native HDR is recorded; workarounds exist (PCGamingWiki).
- **Configuration storage:** graphics settings in `HKCU\Software\KoeiTecmo\FateSamuraiRemnant\Graphic Setting`, saves under `Documents\KoeiTecmo\FateSamuraiRemnant` (PCGamingWiki).

### Not publicly verified

- **Unknown:** which AA technique the in-game toggle uses (FXAA, TAA, SMAA, MSAA, or a hybrid), and whether it is temporal.
- **Unknown:** whether the renderer is forward, deferred, or hybrid, and whether it uses MRT/G-buffer passes. This determines whether MSAA-style forcing has any chance.
- **Unknown:** whether the game exposes a render-scale setting internally, and how the in-game resolution interacts with the HUD.
- **Unknown:** depth-buffer access for ReShade-style shaders.
- **Unknown:** frame-pacing and motion-vector availability, which matter for temporal AA approaches.

## Existing anti-aliasing options

| Option | Mechanism | FateSR evidence | Evidence level |
|---|---|---|---|
| In-game AA toggle | Unknown technique inside the engine | Exists per PCGamingWiki; users still report visible aliasing even at 4K (ResetEra, Steam discussions) | Toggle **Verified**; technique and quality **Unknown** |
| Driver AA override (NVIDIA/AMD control panel) | Forces FXAA/MSAA/SSAA at the driver level | Reports that "Override any application setting" causes pre-rendered cutscenes to be skipped; setting "Application-controlled" or off fixes it for many users. Others fixed the same symptom with VP9 Video Extensions | **Strongly supported** as a risk; quality benefit **Unknown** |
| ReShade post-process (SMAA, FXAA, TAA shaders, sharpening) | Injects into DX11 and applies screen-space effects | ReShade presets for the game exist (Nexus Mods items 2 and 5; a thelazy.net preset that includes SMAA and a temporal AA shader) | ReShade usage **Strongly supported**; per-shader quality and stability **Unknown** |
| Supersampling/downsampling (DSR, DLDSR, VSR) | Render above display resolution, then downscale | Some users report plain DSR not working with the game; one detailed report says 2.25x DLDSR works after hex-editing the executable resolution list (the same 3840x2160 entry Lyall's fix patches). The reported procedure also included removing Steam DRM and editing the exe | **Strongly supported** for DLDSR after a resolution patch; not acceptable as an exe-modification workflow |
| Custom resolution via Lyall's fix | Runtime memory patch of the resolution list | Feature documented in the repository | Feature **Verified**; supersampling benefit **Hypothesis** until measured |
| Special K | DX11 injection framework (HDR retrofit, texture modding, flip model, etc.) | A Nexus texture mod instructs a local Special K install as `d3d11.dll`; the Special K HDR remaster database lists Fate/Samurai Remnant with no confirmed remaster passes | Community use **Strongly supported**; AA capability **Unknown** |
| RenoDX (akuru-q/renodx) | ReShade add-on for HDR/tonemapping | Listed as in progress for Fate/Samurai Remnant | Not an AA option; **Verified** as in progress only |
| Vulkan/DXVK plus vkBasalt (Linux) | Translation layer plus post-process injection | ProtonDB rates the game Gold with 28 reports | **Strongly supported** for running on Linux; AA use **Hypothesis** |

## Candidate approaches for image-quality improvement (not selected)

The list below records possibilities and the evidence they would need. No approach is selected or assumed compatible.

### A. Supersampling by rendering above native resolution

- Idea: use DLDSR/VSR plus a custom in-game resolution (Lyall's fix) so the game renders at a higher internal resolution and the display/driver downscales.
- Current evidence: the resolution patch is Verified; DLDSR use is Strongly supported by one detailed user report; the anti-aliasing improvement itself is a Hypothesis for this game.
- Needs verification: actual internal render resolution achieved, UI scaling behavior, performance cost at 1440p/4K, whether DLDSR works without exe edits, and whether it coexists with the HUD fix.
- Risks: large performance cost, possible HUD distortion, possible interaction with exclusive fullscreen.

### B. Post-process SMAA via ReShade (with optional sharpening)

- Idea: inject ReShade and apply SMAA (optionally with luminance sharpening) as a screen-space pass.
- Current evidence: ReShade use on the game is Strongly supported by published presets; SMAA quality here is Unknown.
- Needs verification: temporal stability, UI and text clarity, performance cost, interplay with the in-game AA toggle (double AA), and no cutscene interaction.
- Risks: blur on text and fine detail; no motion-vector information means no true temporal accumulation.

### C. Post-process temporal AA via ReShade

- Idea: use a TAA-style shader that accumulates previous frames.
- Current evidence: a community preset includes a temporal AA shader, but quality is Unknown.
- Needs verification: ghosting on fast camera and character motion, depth access, UI ghosting, and frame-time cost.
- Risks: motion artifacts and smearing are commonly reported for such shaders.

### D. In-game AA retained with post sharpening

- Idea: keep the game's AA and add a sharpening pass to recover detail.
- Current evidence: the toggle is Verified; the technique is Unknown.
- Needs verification: which artifacts the in-game AA produces, and whether sharpening amplifies them.

### E. Driver-forced MSAA/SGSSAA

- Idea: force multisampling or sparse-grid supersampling via the vendor control panel or profile inspector.
- Current evidence: no FateSR success report found; the renderer type is Unknown; driver override is associated with the cutscene bug.
- Needs verification: renderer type, whether MSAA is honored, image comparison, and cutscene playback.
- Risks: likely ineffective under deferred rendering (Hypothesis), and known cutscene instability.

### F. Engine-level shader analysis and replacement

- Idea: use a DX11 shader interception framework (for example 3DMigoto) to identify the AA and resolve shaders, then study or replace them.
- Current evidence: 3DMigoto is a general-purpose DX11 tool; no FateSR-specific 3DMigoto project was found. Completely unverified for this title.
- Needs verification: shader hunting, stability with the game's DRM and overlays, and legal/ethical constraints (no shader copying from other games).
- Risks: high effort, high breakage risk, and maintenance burden per game version.

### G. DLAA/DLSS injection or native upscaler addition

- Idea: add an upscaler through injection or an engine patch to obtain DLAA-style AA.
- Current evidence: the game has no native DLSS/FSR/XeSS (PCGamingWiki); no public project was found. Unknown feasibility.
- Needs verification: motion vectors, depth, jitter hooks, and vendor constraints.
- Risks: very high complexity; not a first step.

### H. Additional render-scale or resolution controls

- Idea: extend Lyall-style runtime patching with a render-scale option if the engine has one internally.
- Current evidence: Unknown whether a render-scale path exists.
- Needs verification: engine configuration research.

## Licensing considerations

- **MIT (Lyall/FateSamuraiRemnantFix):** reuse and adaptation are allowed with attribution and license retention.
- **GPL-3.0 (fdata_dump, Kissaki):** code reuse requires the resulting distributed work to comply with GPL-3.0. Using the compiled tools as external programs does not, by itself, impose GPL on this repository's documents.
- **No license (KashiraModManager, katanaDOCS):** default copyright applies. Their code and text must not be copied into this repository without explicit permission. Citations and links are fine.
- **Bundled binaries:** fdata_dump ships `lwio.dll` and `p5spclib.dll` with undocumented provenance; Lyall's fix bundles several third-party libraries. Redistribution should be reviewed component by component.
- **This repository:** no license file has been established yet. That decision should precede any incorporation of third-party code.
- **Game assets:** continue to follow the project principle of not distributing copyrighted game assets or extracted content.

## Known limitations of this audit

- No game installation was available, so no claims rest on direct FateSR file inspection.
- No tool was executed; all tool behavior is taken from documentation and source layout.
- GitHub metadata is a snapshot; maintenance status and star counts change.
- Several AA observations come from 2023 community threads and may be outdated after game updates.
- The Lyall GitHub repository may differ from the Codeberg mirror referenced by PCGamingWiki.
- In-game AA technique, renderer type, and depth access remain Unknown; the AA section is therefore a map of options, not a conclusion.

## Unanswered questions

1. Which AA technique does the in-game toggle use, and is it temporal?
2. Is the renderer forward, deferred, or hybrid? Is MSAA feasible at all?
3. Does FateSR use the `fdata_package/root.rdb` layout that Kissaki and Kashira generically detect?
4. Do FateSR G1M/G1T/FDATA structures match the DOA6LR structures documented in katanaDOCS?
5. Does depth-buffer access work for ReShade shaders in this game?
6. Does DLDSR supersampling work through Lyall's custom resolution without exe modification?
7. Do ReShade SMAA/TAA shaders interact badly with the in-game AA or the HUD?
8. Do Lyall's fix, ReShade, and Special K coexist when injected simultaneously?
9. What performance headroom exists for supersampling at 1440p and 4K on current GPUs?
10. Do the bundled native DLLs in fdata_dump have redistributable licenses?
11. Could the umin135 projects be relicensed or contributed to under a clear license?

## Recommended next measurements (no technique selected)

1. Capture a fixed baseline set at 1080p, 1440p, and 4K with the in-game AA on and off, plus HUD and cutscene samples, at identical camera positions.
2. Determine the in-game AA technique through shader/frame capture analysis before attempting any replacement.
3. Test DLDSR plus the Lyall custom-resolution patch, measuring the actual internal resolution, frame time, and UI behavior, without exe modification.
4. Test ReShade SMAA as an isolated post-process pass and measure text clarity, motion stability, and frame time.
5. Re-test cutscene playback with each configuration, given the documented driver-AA interaction.
6. Record the renderer type and depth access, since they gate most of the more ambitious options.
7. Only after those measurements, compare candidate approaches in a separate experiment report.

## References

All URLs accessed 2026-12-16.

- Lyall/FateSamuraiRemnantFix: <https://github.com/Lyall/FateSamuraiRemnantFix>
- PCGamingWiki's linked mirror: <https://codeberg.org/Lyall/FateSamuraiRemnantFix>
- DeathChaos25/fdata_dump: <https://github.com/DeathChaos25/fdata_dump>
- umin135/Kissaki: <https://github.com/umin135/Kissaki>
- umin135/KashiraModManager: <https://github.com/umin135/KashiraModManager>
- umin135/katanaDOCS: <https://github.com/umin135/katanaDOCS>
- PCGamingWiki, Fate/Samurai Remnant: <https://www.pcgamingwiki.com/wiki/Fate/Samurai_Remnant>
- Steam store page: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>
- Official Japanese rendering page: <https://www.gamecity.ne.jp/fate-sr/products/rendering.html>
- Steam discussion, higher resolution/render scaling (DSR and DLDSR reports): <https://steamcommunity.com/app/1902690/discussions/0/3884974596976482234>
- Steam discussion, cutscenes skipping (driver AA interaction): <https://steamcommunity.com/app/1902690/discussions/0/3884974596973702460>
- ResetEra OT, image-quality impressions: <https://www.resetera.com/threads/fate-samurai-remnant-ot-samurai-warriors-769118/>
- Nexus Mods, comic slash cartoony reshade: <https://www.nexusmods.com/fatesamurairemnant/mods/2>
- Nexus Mods, Simple Reshade: <https://www.nexusmods.com/fatesamurairemnant/mods/5>
- ReShade preset for FateSamuraiRemnant: <https://sfx.thelazy.net/games/preset/12676/>
- Special K HDR remaster database: <https://wiki.special-k.info/hdr/remaster>
- Special K local install guide: <https://wiki.special-k.info/specialk/local>
- RenoDX mod list: <https://raw.githubusercontent.com/wiki/clshortfuse/renodx/Mods.md>
- ProtonDB report summary for AppID 1902690: <https://www.protondb.com/app/1902690>
- PCGamingWiki downsampling glossary: <https://www.pcgamingwiki.com/wiki/Glossary:Downsampling>
- 3DMigoto (DX11 modding framework): <https://github.com/bo3b/3Dmigoto>
