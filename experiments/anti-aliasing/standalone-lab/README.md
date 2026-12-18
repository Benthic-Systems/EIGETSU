# Standalone AA Research Laboratory

Task 023 — Fate/Samurai Remnant AA Research

## Purpose

A standalone Direct3D 11 application for evaluating anti-aliasing techniques
independently of Fate/Samurai Remnant. Renders a procedural test scene with
aliasing-prone features and applies multiple AA methods interactively.

## Controls

| Key | Action |
|---|---|
| 0 | No AA (control) |
| 1 | FXAA |
| 2 | SMAA |
| 3 | TAA |
| 4 | SSAA 2x |
| Space | Toggle scene animation |
| S | Save screenshot (BMP) |
| Esc | Exit |

## Build

Requirements: MinGW-w64 (g++), Windows 10/11 x64.

```powershell
cd experiments\anti-aliasing\standalone-lab
.\build.ps1
```

Output: `build\standalone-aa-lab.exe`

## Run

```powershell
cd build
.\standalone-aa-lab.exe
```

## AA Modes

1. **No AA (Control)**: Direct passthrough, no post-processing.
2. **FXAA**: Fast approximate anti-aliasing. Luma-directed edge blend.
3. **SMAA**: Subpixel morphological anti-aliasing. 3-pass: edge detection, blending weights, neighborhood blending.
4. **TAA**: Temporal anti-aliasing. History buffer accumulation with neighborhood clamping.
5. **SSAA 2x**: Supersampling at 2x resolution with box downsample.

## Test Scene Features

- Rotated families of thin lines (geometric aliasing)
- Circle outlines (high-contrast silhouettes)
- Fine checkerboard (texture aliasing / moiré)
- Zone plate (concentric rings, subpixel aliasing)
- Colored high-contrast bands (color preservation)
- Hair-like strands (thin geometry)
- Distant textured surface (fine detail)
- Architecture silhouette (building outline with windows)

## Status

- Build: ✅ Compiles with MinGW-w64 g++ 16.2.0
- Run: ✅ Runs on Windows 11
- Screenshots: ✅ All 5 modes produce screenshots
- Performance: Measured via frame timing in-app

## Limitations

- TAA uses simplified motion vectors (zeros = no motion)
- SMAA uses simplified pattern recognition (not full SMAA specification)
- No depth buffer or motion vector generation from scene
- Scene is procedural (not representative of Fate/Samurai Remnant)
- Standalone results do NOT establish compatibility with Fate/Samurai Remnant