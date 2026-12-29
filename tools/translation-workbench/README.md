# Translation Hub and Workbench

The hub tracks independent projects and provides a local human translation workspace. The included demo is fictional/synthetic. Imported CSV files remain in the browser's IndexedDB and are never uploaded.

## CSV and local workflow

- CSV files must be UTF-8 and contain `id`, `dialogue_id`, `ja`, `en` and `es` columns in any order. Filenames identify chapters. A chapter CSV does not include review metadata.
- Export a version 1 handoff JSON before replacing or restoring the active project to preserve its chapter text and review metadata. A chapter CSV export preserves chapter text only.
- **Restore handoff JSON** validates and imports a version 1 handoff, asks for confirmation, then replaces the active project with its chapter data and review metadata.
- Source text and review metadata in handoffs are private working data; handle and share them only through approved channels.
- The bundled demo and offline installer preview are synthetic. The Workbench accepts real private CSV files for local review; imported source text and review metadata stay in browser storage and are not uploaded. This does not make an imported pack approved or runtime validated. Issue #143 remains pending a reviewed Spanish pack and authorized runtime validation.

Build with `node tools/translation-workbench/build.mjs`. Check output with `node tools/translation-workbench/build.mjs --check` and run `node --test tools/translation-workbench/tests/core.test.mjs`.

Serve `website/` on loopback and open Research → Development Tools → Translation Hub. Single-edit ARCH manifests require independently verified coordinates. Runtime validation remains separate.

The project directory is maintained in `projects.json`. External links lead to project information. Local review states are self-declared and do not provide shared authentication or collaboration.
