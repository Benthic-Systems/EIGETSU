"""Crash-aware, hash-guarded single-archive transactions. No save/platform access."""
from __future__ import annotations

import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import tempfile

ARCHIVE = Path("data") / "content.arch"
HEX = re.compile(r"^[0-9a-f]{64}$")


class TransactionError(RuntimeError):
    pass


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _plain(path):
    """Reject symlinks and Windows junctions/reparse points."""
    try:
        info = path.lstat()
    except FileNotFoundError:
        return
    if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
        raise TransactionError(f"Links and junctions are not supported: {path}")


def _sync_dir(path):
    if os.name != "nt":
        fd = os.open(path, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def _copy_durable(source, dest):
    with open(source, "rb") as src, open(dest, "wb") as dst:
        shutil.copyfileobj(src, dst, 1024 * 1024)
        dst.flush()
        os.fsync(dst.fileno())


class TransactionManager:
    def __init__(self, root, expected_builds, transform, is_game_running=None, validate_pack=None):
        self.root = Path(root).absolute()
        _plain(self.root)
        self.root = self.root.resolve(strict=True)
        self.archive = self.root / ARCHIVE
        self.meta = self.root / ".eigetsu-installer"
        self.journal = self.meta / "transaction.json"
        self.expected = {str(k): str(v).lower() for k, v in expected_builds.items()}
        if not self.expected or any(not HEX.fullmatch(v) for v in self.expected.values()):
            raise TransactionError("Invalid supported build hashes.")
        self.transform = transform
        self.running = is_game_running or (lambda: False)
        self.validate_pack = validate_pack

    def _paths(self):
        for p in (self.root, self.archive.parent, self.archive, self.meta,
                  self.journal, self.meta / "lock"):
            _plain(p)
        if not self.archive.is_file():
            raise TransactionError("The game archive was not found in the selected folder.")

    @contextlib.contextmanager
    def _lock(self):
        self._paths()
        self.meta.mkdir(exist_ok=True)
        _plain(self.meta)
        lock = self.meta / "lock"
        _plain(lock)
        with open(lock, "a+b") as f:
            if f.seek(0, os.SEEK_END) == 0:
                f.write(b"0")
                f.flush()
            f.seek(0)
            try:
                if os.name == "nt":
                    import msvcrt
                    msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError as exc:
                raise TransactionError("Another installer operation is in progress.") from exc
            try:
                yield
            finally:
                f.seek(0)
                if os.name == "nt":
                    import msvcrt
                    msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(f.fileno(), fcntl.LOCK_UN)

    def _closed(self):
        if self.running():
            raise TransactionError("Close the application using this archive before continuing.")

    @staticmethod
    def _pack_hash(pack):
        return hashlib.sha256(json.dumps(pack, sort_keys=True, ensure_ascii=False,
            separators=(",", ":"), allow_nan=False).encode("utf-8")).hexdigest()

    def _record(self):
        if not self.journal.exists():
            return None
        _plain(self.journal)
        try:
            from .packs import MAX_BYTES, parse_json
            with self.journal.open("rb") as f:
                r = parse_json(f.read(MAX_BYTES + 1))
            keys = {"phase", "build", "original_sha256", "installed_sha256",
                    "pack_id", "version", "language", "pack_sha256", "pack"}
            if (not isinstance(r, dict) or set(r) != keys
                or r["phase"] not in ("installing", "installed", "restoring")
                or self.expected.get(r["build"]) != r["original_sha256"]
                or not HEX.fullmatch(r["installed_sha256"])
                or r["installed_sha256"] == r["original_sha256"]
                or not HEX.fullmatch(r["pack_sha256"])
                or not all(isinstance(r[k], str) and r[k] for k in ("pack_id", "version", "language"))):
                raise ValueError("invalid record")
            if self.validate_pack is None:
                raise ValueError("pack verification unavailable")
            self.validate_pack(r["pack"])
            pack = r["pack"]
            if (self._pack_hash(pack) != r["pack_sha256"]
                or (pack["build"], pack["archive_sha256"]) != (r["build"], r["original_sha256"])
                or (pack["id"], pack["version"], pack["language"]) !=
                   (r["pack_id"], r["version"], r["language"])):
                raise ValueError("journal pack mismatch")
            return r
        except (ValueError, KeyError, TypeError) as exc:
            raise TransactionError("Installer journal is invalid. Preserve it for recovery.") from exc

    def _backup(self, original):
        return self.meta / ("original-" + original + ".bin")

    def _check_backup(self, original):
        backup = self._backup(original)
        _plain(backup)
        if not backup.is_file() or sha256(backup) != original:
            raise TransactionError("Original backup is missing or damaged. No archive was changed.")
        return backup

    def _verify_record_output(self, record, backup):
        """Never trust a journal's installed hash without reproducing its output."""
        output = self._new_temp()
        try:
            output.unlink()
            self.transform(backup, output, record["pack"], lambda *_: None)
            _plain(output)
            if not output.is_file() or sha256(output) != record["installed_sha256"]:
                raise TransactionError("Journal output cannot be reproduced. Preserve the session.")
        finally:
            output.unlink(missing_ok=True)

    def _write_record(self, record):
        fd, name = tempfile.mkstemp(dir=self.meta, suffix=".json.tmp")
        p = Path(name)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(record, f, sort_keys=True, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(p, self.journal)
            _sync_dir(self.meta)
        finally:
            p.unlink(missing_ok=True)

    def _new_temp(self):
        fd, name = tempfile.mkstemp(dir=self.meta, suffix=".bin.tmp")
        os.close(fd)
        return Path(name)

    def _inspect(self, recover=False):
        self._paths()
        actual = sha256(self.archive)
        r = self._record()
        if r is None:
            build = next((k for k, v in self.expected.items() if v == actual), None)
            return {"state": "clean" if build else "unknown", "build": build,
                    "archive_sha256": actual}
        backup = self._check_backup(r["original_sha256"])
        self._verify_record_output(r, backup)
        self._check_backup(r["original_sha256"])
        actual = sha256(self.archive)
        if actual == r["original_sha256"] and r["phase"] in ("installing", "restoring"):
            if recover:
                self.journal.unlink()
                _sync_dir(self.meta)
            return {"state": "clean", "recovery_needed": not recover, "build": r["build"], "archive_sha256": actual}
        if actual != r["installed_sha256"]:
            return {"state": "unknown", "build": r["build"], "archive_sha256": actual}
        if recover and r["phase"] != "installed":
            r["phase"] = "installed"
            self._write_record(r)
        return {"state": "installed", "recovery_needed": r["phase"] != "installed", "build": r["build"], "pack_id": r["pack_id"],
                "version": r["version"], "language": r["language"], "archive_sha256": actual}

    def status(self):
        if not self.meta.exists():
            return self._inspect()
        with self._lock():
            return self._inspect()

    def recover(self):
        """Reconcile a journal after interruption without changing archive bytes."""
        with self._lock():
            self._closed()
            state = self._inspect(recover=True)
            if state["state"] == "unknown":
                raise TransactionError("Archive changed unexpectedly. Preserve the backup for manual review.")
            return state

    def install(self, pack, progress=lambda percent, message: None):
        with self._lock():
            self._closed()
            if self.validate_pack is None:
                raise TransactionError("Pack verification is not configured. Installation refused.")
            self.validate_pack(pack)
            # Freeze the validated input before building and journaling it.
            pack = json.loads(json.dumps(pack, ensure_ascii=False, allow_nan=False))
            self.validate_pack(pack)
            state = self._inspect(recover=True)
            if state["state"] == "unknown":
                raise TransactionError("Archive is modified or unsupported. Installation refused.")
            try:
                ident, version, language = (pack[k] for k in ("id", "version", "language"))
                if not all(isinstance(x, str) and x for x in (ident, version, language)):
                    raise ValueError()
                target_build = pack["build"]
                target_hash = pack["archive_sha256"]
                pack_hash = self._pack_hash(pack)
            except (KeyError, TypeError, ValueError) as exc:
                raise TransactionError("Invalid pack metadata.") from exc
            build = state["build"]
            if (target_build, target_hash) != (build, self.expected.get(build)):
                raise TransactionError("This pack does not support the detected build.")
            if state["state"] == "installed":
                if self._record().get("pack_sha256") == pack_hash:
                    return state
                raise TransactionError("Uninstall the current language before switching packs.")
            original = state["archive_sha256"]
            backup = self._backup(original)
            _plain(backup)
            if backup.exists():
                self._check_backup(original)
            else:
                tmp = self._new_temp()
                try:
                    _copy_durable(self.archive, tmp)
                    if sha256(tmp) != original:
                        raise TransactionError("Backup verification failed.")
                    os.replace(tmp, backup)
                    _sync_dir(self.meta)
                finally:
                    tmp.unlink(missing_ok=True)
            output = self._new_temp()
            try:
                output.unlink()
                progress(10, "Building and validating archive")
                self.transform(self.archive, output, pack, progress)
                _plain(output)
                with open(output, "rb+") as f:
                    f.flush()
                    os.fsync(f.fileno())
                installed = sha256(output)
                if installed == original or output.stat().st_size == 0:
                    raise TransactionError("The generated archive is empty or unchanged.")
                self._closed()
                if sha256(self.archive) != original:
                    raise TransactionError("Archive changed during preparation. Installation refused.")
                self._check_backup(original)
                record = dict(phase="installing", build=build, original_sha256=original,
                              installed_sha256=installed, pack_id=ident, version=version,
                              language=language, pack_sha256=pack_hash, pack=pack)
                self._write_record(record)
                os.replace(output, self.archive)
                _sync_dir(self.archive.parent)
                if sha256(self.archive) != installed:
                    raise TransactionError("Installed archive verification failed. Preserve the backup.")
                record["phase"] = "installed"
                self._write_record(record)
                progress(100, "Installation complete")
                return self._inspect()
            finally:
                output.unlink(missing_ok=True)

    def uninstall(self, progress=lambda percent, message: None):
        with self._lock():
            self._closed()
            state = self._inspect(recover=True)
            if state["state"] == "clean":
                return state
            if state["state"] != "installed":
                raise TransactionError("Archive has changed unexpectedly. Uninstall refused.")
            record = self._record()
            backup = self._check_backup(record["original_sha256"])
            tmp = self._new_temp()
            try:
                progress(30, "Preparing original archive")
                _copy_durable(backup, tmp)
                if sha256(tmp) != record["original_sha256"]:
                    raise TransactionError("Restoration copy failed verification.")
                self._closed()
                if sha256(self.archive) != record["installed_sha256"]:
                    raise TransactionError("Archive changed during restoration.")
                record["phase"] = "restoring"
                self._write_record(record)
                os.replace(tmp, self.archive)
                _sync_dir(self.archive.parent)
                if sha256(self.archive) != record["original_sha256"]:
                    raise TransactionError("Restored archive failed verification.")
                self.journal.unlink()
                _sync_dir(self.meta)
                progress(100, "Original archive restored")
                return self._inspect()
            finally:
                tmp.unlink(missing_ok=True)
