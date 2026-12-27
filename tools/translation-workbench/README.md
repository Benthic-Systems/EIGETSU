# Translation Hub and Workbench

The hub tracks independent projects and provides a local human translation workspace. The included demo is fictional. Imported CSV files remain in the browser's IndexedDB and are never uploaded.

Build with `node tools/translation-workbench/build.mjs`. Check output with `node tools/translation-workbench/build.mjs --check` and run `node --test tools/translation-workbench/tests/core.test.mjs`.

Serve `website/` on loopback and open Research → Development Tools → Translation Hub. CSV columns are `id,dialogue_id,ja,en,es`. Filenames identify chapters. Export a handoff for backup. Single-edit ARCH manifests require independently verified coordinates. Runtime validation remains separate.

The project directory is maintained in `projects.json`. External links lead to project information. Local review states are self-declared and do not provide shared authentication or collaboration.
