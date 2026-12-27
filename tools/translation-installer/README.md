# EIGETSU translation installer preview

An offline Windows desktop MVP for exercising the installer workflow with
fictional data. It uses Python 3.11 or newer and Tk. No runtime packages,
network access, administrator rights or game installation are required.

## Run

From this directory, double-click `Start EIGETSU.cmd` or run
`python launch.py`. Choose the Spanish preview, review its compatibility and
select Install. Uninstall restores the byte-identical original fixture.
First Light and Last Light use the website's semantic tokens and moon mark.

The app creates a new synthetic session in the operating system's temporary
directory. Its path is printed in the launcher console. To reopen a session,
run `Start EIGETSU.cmd --session "<session directory>"`. Recover reconciles an
interrupted operation. Keep the session and its backup if recovery reports an
unknown archive or damaged backup. After uninstalling and closing the app,
the disposable session can be removed manually.

## Supported profiles

Only the generated `fixture-v1` archive and Spanish preview packs are supported.
No real game build is enabled. The app does not discover Steam installations,
scan processes, change saves or cloud settings, or modify an installed game.
The preview is unsigned and locally editable. Its review metadata is useful
for workflow testing and does not establish release authenticity.

A real translation release requires separately authorized build hashes and
font recipes, verified mapping and runtime testing, rights and review approval,
and an approved signing, key rotation and revocation policy. No production
key, pack or release mechanism is included.

## Workbench handoff

The compiler reads the Workbench version 1 JSON handoff, including its chapter
CSVs and review records. A separate preview map supplies the chapter, CSV ID,
dialogue ID, ARCH entry index, table row and exact UTF-8 source hash. CSV IDs
alone do not identify ARCH coordinates. Every handoff row must have a unique
mapping and approved review. The English source and hash must match the
synthetic fixture exactly. Unsupported characters, changed placeholders,
duplicate chapter IDs, inconsistent review metadata and incomplete mappings are rejected. The generated pack
contains translations and source hashes, without source dialogue.

To exercise this with fictional data from this directory, use new output paths.

```powershell
python -m eigetsu_installer.cli export-demo build/demo-handoff
python -m eigetsu_installer.cli compile --handoff build/demo-handoff/handoff.json --map build/demo-handoff/map.json --out build/demo-handoff/preview.json
python launch.py --pack build/demo-handoff/preview.json
```

Create the parent `build` directory first if it does not exist. Export and
compile refuse to overwrite existing files. The GUI can also open the
compiled preview locally. Workbench projects can export a version 1 handoff
after review. This preview accepts only rows matching the fictional fixture,
including when the Workbench marks an imported project as non-demo.

## Transaction behavior

The installer verifies the exact original hash, creates and verifies a backup,
rebuilds the archive in a temporary file, and verifies the edited resources
and every untouched resource. It writes a journal before atomically replacing
the single fixture archive. Uninstall verifies both the installed archive and
the backup before restoring the original. Unknown changes, corrupt backups,
invalid journals, links and unsupported profiles block writes.

Recovery validates the saved pack and original backup, then reproduces the
installed archive from that backup. The reproduced hash must match the journal
and the current archive must match a recognized original or installed hash.
A journal alone cannot authorize restoration. Recovery reconciles the journal
without changing archive bytes. An unexpected hash or an older journal without
a reproducible pack requires manual review. Abrupt termination can leave temporary files in the
session's installer directory. Preserve the journal and backup until reviewed.
File contents are flushed before replacement. Directory durability on Windows
and behavior under power loss have not been established.

## Checks

```powershell
python -m unittest discover -s tests -v
python launch.py --smoke
python package_preview.py build/portable-preview
Set-Location build/portable-preview
& '.\Start EIGETSU.cmd' --smoke
```

The smoke test uses a new temporary fixture and exercises the same GUI actions
and transaction code as the interactive workflow. It removes its restored
session on success. The portable builder copies an explicit source allowlist
and the website theme files into a new directory. Python and Tk must already
be available on the target machine.

For development-only window screenshots, install Pillow separately and run
`python launch.py --smoke --screenshots <existing-output-directory>` from
the source directory. Capture uses the preview window handle on Windows.
Existing screenshots are never overwritten. No desktop capture is used.

## Verification limits

Tests use synthetic archives exclusively. They cover round trips, unknown
archives, damaged backups, malformed journals and packs, interrupted install
and restore, and Workbench mapping and review rejection. The Workbench contract test uses Node when available. CI runs the synthetic suite on Windows and Linux and the portable GUI smoke on Windows. GUI smoke covers
installation, theme switching and restoration. No real game, runtime glyph
rendering, Steam integration, release signing or power-loss testing has been
verified. The source-only preview is suitable for workflow review.
