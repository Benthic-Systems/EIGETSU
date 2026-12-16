# Offline Shader Inventory and Triage 001: DXBC Metadata from Fate/Samurai Remnant (PC)

| Field | Value |
|---|---|
| Report ID | research-shader-inventory-001 |
| Date | 2026-12-16 |
| Game edition/build | Fate/Samurai Remnant, Steam AppID 1902690, installed build 15597839, executable FileVersion 1.0.0.0 |
| Executable | `FateSamuraiRemnant.exe`, 62,927,488 bytes, PE x64 |
| Status | Draft for review |
| Companion reports | [RenderDoc preparation and policy correction](renderdoc-capture-preparation-001.md), [Rendering and frame-rate investigation](rendering-and-frame-rate-investigation-001.md) |
| Scope | Metadata-only inventory and triage of compiled DXBC shader containers already present in the installed files |

Evidence labels follow [research/README.md](README.md): **Verified**, **Strongly supported**, **Hypothesis**, **Unknown**, **Disproven**.

## Executive summary

- **The shader inventory was re-verified.** The executable contains 182 header-valid DXBC containers, and 13 further DXBC signatures were found in four data archive files. **Verified**.
- **Stage mix:** 111 compute, 59 pixel, 6 geometry, and 6 vertex shaders. 169 are Shader Model 5 and 13 are Shader Model 4. No hull or domain shaders were found. **Verified** from the shader version tokens, with zero disagreements against the RDEF target stage.
- **Duplicate analysis:** 182 containers produced 177 unique SHA-256 hashes, with five exact duplicate pairs (one PS, one VS, one GS, two CS). **Verified**.
- **Pixel-shader metadata does not single out an AA shader.** Of the 59 pixel shaders, 38 have exactly one texture input, 8 have two, 6 have three, 2 have four, and 5 have none. 44 write a single `SV_Target`, 8 write `SV_Depth`, and 7 write multiple render targets. That is a broad structural set, not a signature.
- **No pixel shader has a binding named depth, velocity, motion, history, or temporal.** The depth and velocity named resources found elsewhere in the executable belong to non-pixel stages. **Verified** for the 59 pixel shaders.
- **The `FXAA` and `TAA` strings are not shader evidence.** All 80 `FXAA` and 37 `TAA` ASCII occurrences lie outside the validated DXBC containers. They are **indicators only**.
- **Licensing is a hard constraint.** The official Fate/Samurai Remnant EULA prohibits reverse engineering, decompilation, disassembly, or "otherwise analyze" of the Product. Metadata-only inspection may or may not fall within that wording, which is not for this report to decide. Deeper instruction-level analysis is not authorized.
- **Answer to the central question:** no, the metadata inventory does not identify plausible AA-related shaders with meaningful confidence. It narrows nothing that the AA setting name did not already suggest.
- **Final recommendation:** stop shader-level investigation unless the project owner obtains permission. The one practical next step is a non-invasive visual A/B comparison at the configured resolution.

## 1. Method

Read-only offline inspection of the installed executable and data files. No game process was launched, no DLL was injected, no memory was read or patched, and no setting or file was modified.

Procedure:

1. Scan the executable for the ASCII `DXBC` magic with byte offsets.
2. Validate each candidate against the DXBC header (version 1, sane total size, sane chunk count).
3. Walk each chunk table and record chunk types and sizes.
4. Decode the shader stage and model from the `SHDR` or `SHEX` version token.
5. Parse `RDEF` resource bindings and constant buffers using the documented 28-byte header plus SM5 `RD11` extension, 32-byte binding records, and 24-byte constant-buffer records.
6. Parse `ISGN`, `OSGN`, and `OSG5` signature elements and resolve semantic names from the chunk string table.
7. Compute a SHA-256 hash over each complete container to find exact duplicates.
8. Repeat the magic scan on the data archive files.

No shader bytecode, disassembly, texture, or game asset was copied into the repository. Only counts, offsets, hashes, stage names, and reflection identifiers are recorded.

## 2. Verified shader inventory

| Item | Result | Evidence |
|---|---|---|
| DXBC magic occurrences in the executable | 182 | **Verified** |
| Header-valid containers | 182 of 182 | **Verified** |
| Container offset range in the executable | 48,728,064 to 54,677,312 | **Verified** |
| Chunk types observed | RDEF 182, STAT 182, ISGN 182, OSGN 176, OSG5 6, SHEX 169, SHDR 13 | **Verified** |
| Unique SHA-256 hashes | 177 | **Verified** |
| Overall container size | 0.5 KB minimum, 151.5 KB maximum, 19.1 KB average | **Verified** |
| DXBC in data archives | 13 occurrences in 4 files | **Verified** |

Data archive locations:

| File | File size | DXBC offsets |
|---|---:|---|
| `ebc8c781\11a14f85.bin` | 195.4 MB | 170,963,925 |
| `ebc8c781\12120b8d.bin` | 162.3 MB | 35,035,752 |
| `ebc8c781\170b1e1e.bin` | 209.7 MB | 192,359,460, 192,360,692, 212,475,928, 212,477,160, 212,480,664, 212,481,896, 212,483,640, 212,484,772, 212,486,048, 212,487,280 |
| `ebc8c781\3ed71c75.bin` | 226.9 MB | 55,916,020 |

The archive containers were located but not parsed for this triage. The executable inventory is therefore not the complete shader set of the game. **Verified** that more shader data exists outside the executable.

## 3. Shader-stage breakdown

| Stage | Count | Container size, min to max | Average | Offset range in executable |
|---|---:|---|---:|---|
| Compute (CS) | 111 | 0.5 to 151.5 KB | 30.3 KB | 48,728,064 to 53,064,528 |
| Pixel (PS) | 59 | 0.6 to 12.3 KB | 1.5 KB | 49,552,384 to 54,674,144 |
| Geometry (GS) | 6 | 0.9 to 4.2 KB | 3.0 KB | 52,850,304 to 53,025,184 |
| Vertex (VS) | 6 | 0.5 to 1.7 KB | 1.1 KB | 52,836,416 to 54,677,312 |
| Hull (HS) | 0 | not applicable | not applicable | not applicable |
| Domain (DS) | 0 | not applicable | not applicable | not applicable |

| Shader model | Count | Evidence |
|---|---:|---|
| Shader Model 5 (`SHEX`) | 169 | **Verified** |
| Shader Model 4 (`SHDR`) | 13 | **Verified** |

The stage was derived independently from the shader version token and from the RDEF target stage. The two agreed for all 182 containers. **Verified**.

The compute-heavy mix is consistent with a game that does a large amount of simulation and particle work on the GPU. It is not, by itself, evidence about anti-aliasing.

## 4. Duplicate and hash analysis

| Hash prefix (SHA-256) | Stage | Container offsets | Size |
|---|---|---|---:|
| `0244C7DF6073` | PS | 52,854,640, 52,868,992 | 1.8 KB |
| `177C6A6527D7` | GS | 52,850,304, 52,870,848 | 4.2 KB |
| `50A1E8C91606` | CS | 51,400,016, 51,549,744 | 146.2 KB |
| `B5E464734D72` | VS | 52,856,496, 52,867,152 | 1.7 KB |
| `D05AA34BFF6A` | CS | 50,961,216, 51,116,368 | 151.5 KB |

182 containers, 177 unique hashes, 5 duplicate pairs. All duplicates are within the same stage. No cross-stage duplicate was found. **Verified**.

The duplicates are exact byte-for-byte repeats. They most likely represent the same compiled shader embedded or referenced more than once, for example across permutations or resource sets. That is an inference, **Hypothesis**, not something the metadata proves. Duplication carries no AA signal.

## 5. Potential post-processing and AA candidates

### 5.1 Pixel-shader structure

| Characteristic | Count | Evidence |
|---|---:|---|
| Inputs `SV_Position + COLOR + TEXCOORD` | 56 | **Verified** |
| Inputs `SV_Position + NORMAL + TANGENT + BINORMAL + TEXCOORD` | 2 | **Verified** |
| Input `SV_POSITION` only | 1 | **Verified** |
| Exactly one texture input | 38 | **Verified** |
| Two texture inputs | 8 | **Verified** |
| Three texture inputs | 6 | **Verified** |
| Four texture inputs | 2 | **Verified** |
| No texture input | 5 | **Verified** |
| Single `SV_Target` output | 44 | **Verified** |
| `SV_Depth` output | 8 | **Verified** |
| Multiple render targets | 7 (3 dual, 2 triple, 2 quadruple) | **Verified** |

### 5.2 Named resource observations

Most pixel-shader resources carry generic names such as `t0`, `t1`, `s0`, `s1`, `tex`, `smp`, `tTexture`, and `sSampler`. The only semantically distinctive pixel-shader resources observed were:

| Resource | Stage | Indicator |
|---|---|---|
| `tAutoHDRScaleExposureTexture` and `sAutoHDRScaleExposureSampler` | PS, offset 49,568,576 | AutoHDR exposure handling, an identified post-process shader, not AA |
| `tTexture` | PS, several | Generic texture input |
| `tex` | PS, several | Generic texture input |

No pixel shader had a binding whose name matched `depth`, `velocity`, `motion`, `history`, or `temporal`. **Verified** for the 59 pixel shaders. The executable-wide named resources `velocityBuffer` (10 bindings), `texDepth` (5), `smplDepth` (3), `tAlphaDepthTexture` (2), `tOpaqueDepthTexture` (2), and `VelocityArray` (2) therefore occur in other stages, most likely compute or geometry work. They do not establish anything about the AA pass.

### 5.3 Candidate assessment

**No individual shader is proposed as an AA candidate.** The metadata supports only a broad candidate class: pixel shaders with one or two texture inputs and a single color output.

| Candidate class | Supporting evidence | Contradicting or limiting evidence | Information needed to confirm |
|---|---|---|---|
| 38 PS with exactly one texture input and one `SV_Target` | Post-process AA commonly fits this shape | 38 shaders fit, resource names are generic, no depth or velocity names, no pass order | Instruction-level sampling analysis, or runtime pass ordering, both currently blocked |
| PS with `SV_Position + COLOR + TEXCOORD` input | Common full-screen or 2D interface | This is also the shape of UI, particles, sprites, and many effects | Shader code and draw context |
| PS with depth output | Potentially depth-aware effects | `SV_Depth` output is typical of particles or transparency, not AA | Shader code and blend state |
| PS with multiple render targets | Possibly composite or deferred work | AA is usually a single-target resolve | Render-target formats and pass order |

The 8 pixel shaders that write `SV_Depth` are especially unlikely to be a simple post-process AA filter, which normally writes only color. That is an **indicator**, not a proof.

The `FXAA` and `TAA` ASCII strings in the executable remain **indicators only**. They are outside the shader containers, so they say nothing about which compiled shader implements the in-game toggle.

### 5.4 What the metadata cannot do

- It cannot link a shader to the in-game AA setting.
- It cannot establish pass order, draw call, blend state, render-target dimensions, or sample count.
- It cannot distinguish FXAA from SMAA, TAA, a custom edge filter, or a UI blur.
- It cannot prove that any particular shader runs at all.

## 6. Tooling assessment

| Tool or method | Availability | What it can do | What it cannot do |
|---|---|---|---|
| PowerShell and .NET metadata parser | Available and used | Read DXBC headers, chunk tables, RDEF bindings, signatures, and hashes | Decode shader instructions or link shaders to runtime passes |
| Python 3.14.8 | Available | Could host an existing DXBC parsing library if one were installed | No DXBC library was installed or used |
| .NET 10.0.404 | Available | General parsing and hashing | No built-in DXBC disassembler |
| `fxc.exe` | Not on PATH, not found in the checked Windows Kits path | Would disassemble DXBC | Not installed, and disassembly is blocked by licensing |
| `dxc.exe` | Not on PATH | DirectX Shader Compiler for modern shader models | Not installed |
| `dumpbin.exe` | Not on PATH | PE inspection | Not installed |
| DXBC parser source and format documentation | Public | Confirms the RDEF layout used here | Not an installed tool |

No software was installed. The metadata work used only built-in PowerShell and .NET. Any instruction-level step would require a tool that is not present and, more importantly, would require licensing review first.

## 7. Licensing findings

The applicable agreement is the official Fate/Samurai Remnant EULA, linked from the Steam store page:

- <https://store.steampowered.com/eula/1902690_eula_0>
- Steam store page: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>

Section 2, Prohibited Actions, includes:

> "reverse engineer, derive source code, modify, decompile, disassemble or otherwise analyze the Product"

The Japanese version uses the equivalent wording about analysis by reverse-engineering methods ("リバースエンジニアリング等の手法による解析行為").

| Question | Finding | Evidence |
|---|---|---|
| Does the EULA address reverse engineering or decompilation? | Yes, explicitly. | **Verified** |
| Does the wording permit shader analysis? | No permission is stated. The wording prohibits reverse engineering, decompilation, disassembly, and "otherwise analyze." | **Verified** for the text; **Unknown** for how it applies to metadata-only inspection |
| Is there a local EULA file in the game directory? | No EULA or license text file was found in the install directory. | **Verified** for the checked filename patterns |
| Is the EULA accepted through Steam? | The Steam store page requires agreement to a third-party EULA. | **Verified** |

**Assessment:** the EULA restricts analysis of the Product. Whether a metadata-only inventory such as this one falls within "otherwise analyze" is uncertain and requires the project owner's review, with legal advice if desired. This report makes no legal conclusion. Deeper bytecode disassembly, decompilation, or shader extraction is clearly outside what the project should do without permission.

The metadata inventory in this report was completed as a read-only inspection before the EULA was located. No further shader analysis should proceed pending owner review.

## 8. Confidence and limitations

**High confidence:**

- Container counts, offsets, chunk types, hashes, and duplicate pairs. These are deterministic and reproducible.
- Stage and shader-model counts. These came from the version token and agreed with the RDEF stage for all 182 containers.
- The absence of depth, velocity, motion, history, or temporal names among pixel-shader bindings.

**Medium confidence:**

- The interpretation that depth and velocity named resources belong to non-pixel simulation work. The stage of each named binding was not individually tabulated, only the absence from the PS set was.

**Low confidence:**

- Any guess about which pixel shader implements AA. The metadata does not support one.

**Limitations:**

- Only the executable and four data archive files were scanned. Most archive contents were not inventoried.
- No shader instructions were examined.
- No runtime information exists: no pass order, no draw context, no render-target dimensions.
- Resource names may be stripped, generic, or misleading.
- The EULA restricts further analysis.
- The 4K DSR state is still unverified, so even visual comparisons must first confirm the active resolution.

## 9. Recommended next experiment

**Does the offline shader inventory give a sufficiently strong lead to continue investigating the game's anti-aliasing implementation?** No.

Reasons:

- The metadata yields a large, structurally ordinary set of pixel shaders with generic names.
- There is no depth, velocity, history, or temporal signature in the pixel-shader bindings.
- The AA strings are outside the shader containers and cannot be linked to a shader.
- The EULA restricts the instruction-level analysis that would be needed to go further.

**One practical next step:** the project owner should review the EULA and decide whether to seek written permission before any further shader analysis. If permission is not obtained, pivot to a non-invasive visual comparison: capture AA ON and AA OFF screenshots at the confirmed display resolution, compare edges, text, and UI softening, and measure the frame-time cost with PresentMon. That is a small, concrete experiment that does not inspect or modify game code.

Do not install an injector, disassemble further, or extract shader content while the licensing question is unresolved.

## References

All URLs accessed 2026-12-16.

- Fate/Samurai Remnant EULA: <https://store.steampowered.com/eula/1902690_eula_0>
- Steam store page, AppID 1902690: <https://store.steampowered.com/app/1902690/FateSamurai_Remnant/>
- DXBC RDEF layout reference: <https://docs.rs/dxbc/latest/dxbc/chunks/rdef/>
- RenderDoc DXBC container structures: <https://github.com/baldurk/renderdoc/blob/v1.x/renderdoc/driver/shaders/dxbc/dxbc_container.cpp>
- PresentMon: <https://github.com/GameTechDev/PresentMon>
- Companion policy report: [renderdoc-capture-preparation-001.md](renderdoc-capture-preparation-001.md)
