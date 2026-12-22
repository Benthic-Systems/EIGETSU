# Reproducing the dialogue-viewer research

The scripts in each workstream were written against a local game install and extraction. Before committing they were sanitized: every personal installation path was replaced with a placeholder. Replace the placeholders with your own paths (or edit the constants at the top of each script) before running.

## Path placeholders

| Placeholder | Meaning |
|---|---|
| `<GAME_INSTALL>` | The Fate/Samurai Remnant installation folder (containing `ebc8c781` movies and `b6e28c40` data). |
| `<EXTRACTION_ROOT>` | The extracted payload tree (`payloads`, with `b6e28c40\...` resource paths). |
| `<RESEARCH_ROOT>` | A checkout of this research subtree. |
| `<DIALOGUE_VIEWER>` | The EIGETSU dialogue viewer tool folder. |
| `<FSR_WORKSPACE>` | The local workspace holding the viewer, extraction and research. |
| `<PROJECT_WORKSPACE>` | The EIGETSU development workspace. |
| `<TEMP_WORKSPACE>` | A scratch folder for worktrees and temporary outputs. |
| `<LOCAL_FILES>` | The local agent workspace folder. |
| `<STEAM_LIBRARY>`, `<STEAM_DEFAULT>`, `<STEAM_USERDATA>` | Steam library and userdata locations. |
| `<HOME>` | The user profile folder. |
| `<LOCAL_REFERENCE_IMAGE>` | A locally supplied reference frame used for matching (not committed). |

## Prerequisites

- **Node.js 24** for the `.mjs`/`.cjs` scripts.
- **Python 3** with `av` (PyAV), `Pillow` and `numpy` for the movie and texture analysis scripts.
- The **Asset Viewer's `formats.js`** (in the EIGETSU repository) for G1T parsing and decoding.
- BC7 textures decode only through the Asset Viewer's WebGL BPTC path in a browser; the tool is preserved in `workstream-production-art/bc7-browser-tool/`.

## Where the data lives

Machine-readable records (JSON/JSONL/CSV), contact sheets, movies, audio and other game-derived material are preserved in the private EIGETSU-DATA archive, not here. Each workstream's `MANIFEST.md` lists what is committed and what is not; the scripts regenerate the records from a lawful game installation and extraction.

Scripts that embed game-text lists are not in this repository either - they are preserved in the private archive, so the specific counts that depend on them cannot be reproduced from this checkout alone.

## Evidence labels

Documents use the repository's evidence standards: **Verified** (directly reproduced), **Strongly supported** (multiple independent observations), **Hypothesis** (plausible, untested), **Unknown** (insufficient evidence), **Disproven** (tested and not supported).
