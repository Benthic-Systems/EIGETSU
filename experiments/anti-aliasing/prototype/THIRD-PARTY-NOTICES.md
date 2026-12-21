# Third-party notices

## CMAA2

- **Component:** Conservative Morphological Anti-Aliasing 2 (CMAA2), version 2.3.
- **File:** `src/CMAA2.hlsl` (used unchanged; embedded at build time).
- **Upstream:** <https://github.com/GameTechDev/CMAA2>
- **Commit:** `071c6b0857559f4e36f614362e6d2aab1b61938a`
- **File SHA256:** `f11f0965bc0ecde08d9a167346b7083f64eef5d8205e3f0285cf97cc9afc4896`
- **Copyright:** (c) 2018, Intel Corporation.
- **License:** Apache License 2.0. The full license text is in
  `LICENSE-CMAA2.txt`.

The official HLSL is compiled unchanged. Only the host-side preprocessor
defines (quality preset, UAV store mode, sRGB store conversion), the resource
setup and the dispatch strategy are specific to this prototype.
