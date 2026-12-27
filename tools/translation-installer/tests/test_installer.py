import copy
import csv
import io
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from eigetsu_installer.adapter import manager
from eigetsu_installer.archive import Archive, parse_text
from eigetsu_installer.cli import demo_handoff
from eigetsu_installer.fixture import SOURCE, fixture_bytes
from eigetsu_installer.packs import (compile_handoff, demo_pack, digest, fixture_hash,
                                     parse_json, validate_pack)
from eigetsu_installer.session import create_session, check_session
from eigetsu_installer.transactions import ARCHIVE, TransactionError, sha256
import eigetsu_installer.transactions as transactions


class FixtureCase(unittest.TestCase):
    def setUp(self):
        self.root = create_session()
        self.addCleanup(self.cleanup_session)
        self.archive = self.root / ARCHIVE
        self.original = self.archive.read_bytes()
        self.manager = manager(self.root)
        self.pack = demo_pack()

    def cleanup_session(self):
        check_session(self.root)
        shutil.rmtree(self.root)

    def test_round_trip_and_unrelated_resources(self):
        self.assertEqual(self.manager.status()["state"], "clean")
        events = []
        self.assertEqual(self.manager.install(self.pack, lambda *a: events.append(a))["state"], "installed")
        self.assertEqual(events[-1][0], 100)
        self.assertNotEqual(sha256(self.archive), fixture_hash())
        with Archive(self.archive) as arc:
            self.assertEqual([s.decode() for s in parse_text(arc.payload(2))[3]],
                             [e["text"] for e in self.pack["entries"]])
            self.assertEqual(arc.payload(3), b"Synthetic opaque resource")
        self.assertEqual(self.manager.install(self.pack)["state"], "installed")
        self.assertEqual(self.manager.uninstall()["state"], "clean")
        self.assertEqual(self.archive.read_bytes(), self.original)
        self.assertEqual(self.manager.uninstall()["state"], "clean")

    def test_unknown_archive_never_overwritten(self):
        self.archive.write_bytes(b"unknown fixture")
        self.assertEqual(self.manager.status()["state"], "unknown")
        with self.assertRaises(TransactionError):
            self.manager.install(self.pack)
        with self.assertRaises(TransactionError):
            self.manager.uninstall()
        self.assertEqual(self.archive.read_bytes(), b"unknown fixture")

    def test_damaged_backup_blocks_restore(self):
        self.manager.install(self.pack)
        installed = self.archive.read_bytes()
        backup = self.manager._backup(fixture_hash())
        backup.write_bytes(b"damaged")
        with self.assertRaises(TransactionError):
            self.manager.uninstall()
        self.assertEqual(self.archive.read_bytes(), installed)

    def test_changed_installed_archive_never_overwritten(self):
        self.manager.install(self.pack)
        self.archive.write_bytes(b"external change")
        with self.assertRaises(TransactionError):
            self.manager.uninstall()
        self.assertEqual(self.archive.read_bytes(), b"external change")
        self.assertTrue(self.manager._backup(fixture_hash()).exists())

    def test_transform_failure_leaves_original(self):
        def fail(*args):
            raise OSError("simulated disk failure")
        self.manager.transform = fail
        with self.assertRaises(OSError):
            self.manager.install(self.pack)
        self.assertEqual(self.archive.read_bytes(), self.original)
        self.assertEqual(self.manager.status()["state"], "clean")

    def test_interruption_before_replace_reconciles_clean(self):
        replace = transactions.os.replace
        def fail(src, dst):
            if Path(dst) == self.archive:
                raise OSError("simulated interruption")
            return replace(src, dst)
        with patch.object(transactions.os, "replace", side_effect=fail):
            with self.assertRaises(OSError):
                self.manager.install(self.pack)
        self.assertEqual(self.archive.read_bytes(), self.original)
        self.assertTrue(self.manager.status()["recovery_needed"])
        self.assertFalse(self.manager.recover()["recovery_needed"])
        self.assertFalse(self.manager.journal.exists())

    def test_interruption_after_install_replace_recovers_installed(self):
        sync = transactions._sync_dir
        def fail(path):
            if path == self.archive.parent:
                raise OSError("simulated interruption")
            return sync(path)
        with patch.object(transactions, "_sync_dir", side_effect=fail):
            with self.assertRaises(OSError):
                self.manager.install(self.pack)
        self.assertTrue(self.manager.status()["recovery_needed"])
        self.assertEqual(self.manager.recover()["state"], "installed")
        self.manager.uninstall()
        self.assertEqual(self.archive.read_bytes(), self.original)

    def test_interrupted_restore_on_both_sides_of_replace(self):
        self.manager.install(self.pack)
        replace = transactions.os.replace
        def fail(src, dst):
            if Path(dst) == self.archive:
                raise OSError("before replacement")
            return replace(src, dst)
        with patch.object(transactions.os, "replace", side_effect=fail):
            with self.assertRaises(OSError):
                self.manager.uninstall()
        self.assertTrue(self.manager.status()["recovery_needed"])
        self.assertEqual(self.manager.recover()["state"], "installed")
        sync = transactions._sync_dir
        def fail_sync(path):
            if path == self.archive.parent:
                raise OSError("after replacement")
            return sync(path)
        with patch.object(transactions, "_sync_dir", side_effect=fail_sync):
            with self.assertRaises(OSError):
                self.manager.uninstall()
        self.assertTrue(self.manager.status()["recovery_needed"])
        self.assertEqual(self.manager.recover()["state"], "clean")
        self.assertEqual(self.archive.read_bytes(), self.original)

    def test_bad_journal_and_busy_guard(self):
        self.manager.install(self.pack)
        self.manager.journal.write_text("{", encoding="utf-8")
        with self.assertRaises(TransactionError):
            self.manager.uninstall()
        self.assertNotEqual(self.archive.read_bytes(), self.original)
        self.manager.running = lambda: True
        with self.assertRaises(TransactionError):
            self.manager.install(self.pack)

    def test_session_rejects_other_paths(self):
        with self.assertRaises((ValueError, FileNotFoundError)):
            manager(Path(__file__).resolve().parent)

    def test_forged_journal_cannot_authorize_unknown_archive(self):
        self.manager.install(self.pack)
        unknown = b"unrecognized synthetic content"
        self.archive.write_bytes(unknown)
        record = json.loads(self.manager.journal.read_text(encoding="utf-8"))
        record["installed_sha256"] = digest(unknown)
        self.manager.journal.write_text(json.dumps(record), encoding="utf-8")
        for operation in (self.manager.status, self.manager.recover, self.manager.uninstall):
            with self.subTest(operation=operation.__name__), self.assertRaises(TransactionError):
                operation()
        self.assertEqual(self.archive.read_bytes(), unknown)
        self.assertEqual(self.manager._backup(fixture_hash()).read_bytes(), self.original)

    def test_journal_pack_and_original_must_reproduce_installed_archive(self):
        self.manager.install(self.pack)
        installed = self.archive.read_bytes()
        record = json.loads(self.manager.journal.read_text(encoding="utf-8"))
        record["pack"]["entries"][0]["text"] = "Una frase diferente."
        record["pack_sha256"] = self.manager._pack_hash(record["pack"])
        self.manager.journal.write_text(json.dumps(record), encoding="utf-8")
        with self.assertRaises(TransactionError):
            self.manager.uninstall()
        self.assertEqual(self.archive.read_bytes(), installed)

    def test_invalid_journal_pack_blocks_even_clean_recovery(self):
        replace = transactions.os.replace
        def fail(src, dst):
            if Path(dst) == self.archive:
                raise OSError("before replacement")
            return replace(src, dst)
        with patch.object(transactions.os, "replace", side_effect=fail):
            with self.assertRaises(OSError):
                self.manager.install(self.pack)
        record = json.loads(self.manager.journal.read_text(encoding="utf-8"))
        record["pack"]["entries"][0]["text"] = "Invalid 😀"
        self.manager.journal.write_text(json.dumps(record), encoding="utf-8")
        with self.assertRaises(TransactionError):
            self.manager.recover()
        self.assertTrue(self.manager.journal.exists())
        self.assertEqual(self.archive.read_bytes(), self.original)

    def test_pack_refused_before_write(self):
        bad = copy.deepcopy(self.pack)
        bad["entries"][0]["source_sha256"] = "0" * 64
        with self.assertRaises(ValueError):
            self.manager.install(bad)
        self.assertEqual(self.archive.read_bytes(), self.original)
        self.assertFalse(self.manager.journal.exists())


class HandoffCase(unittest.TestCase):
    def test_compile_workbench(self):
        handoff, mapping = demo_handoff()
        pack = compile_handoff(handoff, mapping, {(2, i): s for i, s in enumerate(SOURCE)})
        self.assertEqual(len(pack["entries"]), 2)
        self.assertEqual(pack["channel"], "synthetic-preview")

    def test_imported_workbench_project_with_synthetic_sources(self):
        handoff, mapping = demo_handoff()
        handoff["demo"] = False
        pack = compile_handoff(handoff, mapping, {(2, i): s for i, s in enumerate(SOURCE)})
        self.assertEqual(pack["channel"], "synthetic-preview")

    def test_reject_unapproved_unmapped_and_real(self):
        sources = {(2, i): s for i, s in enumerate(SOURCE)}
        for change in ("review", "map", "source", "real", "duplicate"):
            handoff, mapping = demo_handoff()
            if change == "review":
                handoff["chapters"][0]["review"][0]["status"] = "draft"
            elif change == "map":
                mapping["rows"].pop()
            elif change == "source":
                mapping["rows"][0]["source_sha256"] = "0" * 64
            elif change == "real":
                handoff["language"] = "fr"
            else:
                mapping["rows"].append(mapping["rows"][0])
            with self.subTest(change=change), self.assertRaises(ValueError):
                compile_handoff(handoff, mapping, sources)

    @unittest.skipUnless(shutil.which("node"), "Node is required for the Workbench contract test")
    def test_handoff_round_trip_through_workbench(self):
        handoff, mapping = demo_handoff()
        root = Path(__file__).resolve().parents[3]
        core = (root / "website/research/tools/translation/core.mjs").as_uri()
        script = """
            import { readFileSync } from 'node:fs';
            const { restoreHandoff, makeHandoff } = await import(process.argv[1]);
            const project = restoreHandoff(JSON.parse(readFileSync(0, 'utf8')));
            process.stdout.write(JSON.stringify(makeHandoff(project)));
        """
        result = subprocess.run(["node", "--input-type=module", "-e", script, core],
            input=json.dumps(handoff), capture_output=True, text=True, encoding="utf-8", check=True)
        pack = compile_handoff(json.loads(result.stdout), mapping,
                               {(2, i): text for i, text in enumerate(SOURCE)})
        self.assertEqual(len(pack["entries"]), 2)

    def test_workbench_review_metadata_and_identity(self):
        sources = {(2, i): text for i, text in enumerate(SOURCE)}
        for problem in ("duplicate-id", "note", "reviewNote", "status", "dialogue",
                        "project", "glossary", "capability", "chapter", "unclosed-csv"):
            handoff, mapping = demo_handoff()
            chapter = handoff["chapters"][0]
            if problem == "duplicate-id":
                rows = list(csv.reader(io.StringIO(chapter["csv"], newline="")))
                rows[2][0] = rows[1][0]
                out = io.StringIO(newline="")
                csv.writer(out).writerows(rows)
                chapter["csv"] = out.getvalue()
                chapter["review"][1]["id"] = chapter["review"][0]["id"]
                mapping["rows"][1]["id"] = mapping["rows"][0]["id"]
            elif problem in ("note", "reviewNote"):
                chapter["review"][0][problem] = None
            elif problem == "status":
                chapter["review"][0]["status"] = "unknown"
            elif problem == "dialogue":
                chapter["review"][0]["dialogue_id"] = "wrong"
            elif problem == "project":
                handoff["project"] = " "
            elif problem == "glossary":
                handoff["glossary"] = [{"source": "a", "target": "b"}]
            elif problem == "capability":
                handoff["capability"] = {"schemaVersion": 1, "language": "es"}
            elif problem == "chapter":
                handoff["chapters"].append(copy.deepcopy(chapter))
            else:
                chapter["csv"] += '"unterminated'
            with self.subTest(problem=problem), self.assertRaises(ValueError):
                compile_handoff(handoff, mapping, sources)

    def test_workbench_reordered_columns_and_quoted_fields(self):
        handoff, mapping = demo_handoff()
        chapter = handoff["chapters"][0]
        rows = list(csv.reader(io.StringIO(chapter["csv"], newline="")))
        rows[1][2] = 'Fictional, "quoted"\nfield'
        out = io.StringIO(newline="")
        csv.writer(out).writerows([list(reversed(row)) for row in rows])
        chapter["csv"] = out.getvalue()
        pack = compile_handoff(handoff, mapping, {(2, i): text for i, text in enumerate(SOURCE)})
        self.assertEqual(len(pack["entries"]), 2)

    def test_reject_invalid_pack_and_json(self):
        pack = demo_pack()
        pack["entries"][0]["text"] = "Unsupported 😀"
        with self.assertRaises(ValueError):
            validate_pack(pack)
        with self.assertRaises(ValueError):
            parse_json(b'{"a":1,"a":2}')
        with self.assertRaises(ValueError):
            parse_json(b'{"a":NaN}')
        pack = demo_pack()
        pack["entries"].append(pack["entries"][0])
        with self.assertRaises(ValueError):
            validate_pack(pack)


if __name__ == "__main__":
    unittest.main()
