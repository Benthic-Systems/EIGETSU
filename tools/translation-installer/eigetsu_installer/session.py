"""Disposable, explicitly synthetic sessions under the OS temporary directory."""
from pathlib import Path
import tempfile
from .fixture import fixture_bytes
from .transactions import ARCHIVE, _plain

MARKER = "EIGETSU synthetic preview session v1\n"
PREFIX = "eigetsu-preview-"


def create_session():
    root = Path(tempfile.mkdtemp(prefix=PREFIX)).resolve()
    (root / ARCHIVE).parent.mkdir()
    (root / ARCHIVE).write_bytes(fixture_bytes())
    (root / "preview-session.txt").write_text(MARKER, encoding="utf-8")
    return root


def check_session(root):
    root = Path(root).absolute()
    _plain(root)
    root = root.resolve(strict=True)
    if root.parent != Path(tempfile.gettempdir()).resolve() or not root.name.startswith(PREFIX):
        raise ValueError("Select a synthetic preview session in the temporary directory.")
    marker = root / "preview-session.txt"
    _plain(marker)
    if not marker.is_file() or marker.read_text(encoding="utf-8") != MARKER:
        raise ValueError("Synthetic session marker is missing or invalid.")
    for p in (root / ARCHIVE.parent, root / ARCHIVE):
        _plain(p)
    return root
