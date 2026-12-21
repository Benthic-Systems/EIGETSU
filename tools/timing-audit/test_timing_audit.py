import tempfile
import unittest
from pathlib import Path
from timing_audit import summarize, check_counts


class TimingTests(unittest.TestCase):
    def test_statistics_and_invalid_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "gpu_timing_run1.csv"
            path.write_text("0,1\n0,3\n3,4,16\n9,1\n1,nan\n", encoding="utf-8")
            result = summarize([path])
            self.assertEqual(result["modes"][0]["median_ms"], 2)
            self.assertEqual(result["modes"][0]["p95_nearest_rank_ms"], 3)
            self.assertEqual(result["runs"][0]["modes"][0]["median_ms"], 2)
            self.assertEqual(len(result["issues"]), 3)
            self.assertEqual(len(check_counts(result, 2)), 4)

    def test_runs_remain_separate(self):
        with tempfile.TemporaryDirectory() as tmp:
            first = Path(tmp) / "gpu_timing_run1.csv"
            second = Path(tmp) / "gpu_timing_run2.csv"
            first.write_text("0,1\n", encoding="utf-8")
            second.write_text("0,9\n", encoding="utf-8")
            report = summarize([second, first])
            self.assertEqual(report["modes"][0]["median_ms"], 5)
            self.assertEqual(report["runs"][0]["modes"][0]["median_ms"], 1)
            self.assertEqual(report["runs"][1]["modes"][0]["median_ms"], 9)
