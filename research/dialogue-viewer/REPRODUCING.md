# Reproducing the public checks

Run these commands from the repository root with Node.js and Python 3 installed.

    node --test research/dialogue-viewer/tests/local-servers.test.cjs
    node research/dialogue-viewer/workstream-repo-consolidation/32_build_index.mjs research/dialogue-viewer

For JavaScript syntax checks, run the following in PowerShell.

    Get-ChildItem research/dialogue-viewer -Recurse -File | Where-Object { $_.Extension -in '.js', '.cjs', '.mjs' } | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw 'Syntax check failed' } }

For Python syntax checks without generating bytecode files, run the following.

    python -c "import pathlib; files=list(pathlib.Path('research/dialogue-viewer').rglob('*.py')); [compile(p.read_bytes(), str(p), 'exec') for p in files]; print(len(files), 'Python files checked')"

The server tests create synthetic temporary files. They exercise the real server factories and launch both command-line entry points on ephemeral loopback ports. Link tests run when the operating system permits creating links.

## Private prerequisites and limits

The public scripts preserve research methods and identifiers. Many require privately obtained inputs, including a lawful installation, extracted containers, media, intermediate records, and local tools. These inputs and some private preparation scripts are omitted. The placeholder roots in the local servers are intentionally unconfigured. Supply appropriate local roots in a private copy of the configuration before using those servers with private inputs. Never commit private paths or outputs.

The workstream manifests describe the recorded inventory. Private counts and sizes describe the original inventory and cannot be independently reproduced from this repository. The public checkout alone cannot reproduce the underlying game-data analyses, decoded media or private archive. Some scripts refer to omitted inputs or preparation steps and will not run without them.

Quoted game text has been removed from the current files. Earlier public commits may still contain it. This change does not alter repository history or establish that historical copies have been removed.
