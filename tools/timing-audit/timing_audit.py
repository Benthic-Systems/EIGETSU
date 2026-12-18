"""Summarize Task 023 timing CSVs without changing evidence."""
import argparse
import csv
import json
import math
from pathlib import Path
from statistics import median


def summarize(files):
    groups = {i: [] for i in range(5)}
    issues, runs = [], []
    for file in sorted(files):
        counts = dict.fromkeys(range(5), 0)
        run_values = {i: [] for i in range(5)}
        widths = set()
        with file.open(newline="", encoding="utf-8-sig") as stream:
            for line, row in enumerate(csv.reader(stream), 1):
                try:
                    if len(row) not in (2, 3):
                        raise ValueError()
                    mode, ms = int(row[0]), float(row[1])
                    if mode not in groups or not math.isfinite(ms) or ms < 0:
                        raise ValueError()
                    if len(row) == 3 and (not math.isfinite(float(row[2])) or float(row[2]) < 0):
                        raise ValueError()
                except ValueError:
                    issues.append(f"{file.name}:{line}: invalid row")
                    continue
                widths.add(len(row))
                groups[mode].append(ms)
                run_values[mode].append(ms)
                counts[mode] += 1
        if len(widths) > 1:
            issues.append(f"{file.name}: mixed column counts")
        per_mode = {
            mode: {"median_ms": median(values),
                   "p95_nearest_rank_ms": sorted(values)[math.ceil(.95 * len(values)) - 1]}
            for mode, values in run_values.items() if values
        }
        runs.append({"file": file.name, "counts": counts, "columns": sorted(widths),
                     "modes": per_mode})
    stats = {}
    for mode, values in groups.items():
        if values:
            stats[mode] = {"samples": len(values), "median_ms": median(values),
                           "p95_nearest_rank_ms": sorted(values)[math.ceil(.95 * len(values)) - 1]}
    return {"runs": runs, "modes": stats, "issues": issues}


def check_counts(report, expected):
    """Check recorded rows against a declared per-run measurement window."""
    if expected < 1:
        raise ValueError("Expected count must be positive")
    return [f"{run['file']}: mode {mode}: {count} rows, expected {expected}"
            for run in report["runs"] for mode, count in run["counts"].items()
            if count != expected]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--expected-per-mode", type=int)
    args = parser.parse_args()
    files = list(args.directory.glob("gpu_timing_run*.csv"))
    report = summarize(files)
    if args.expected_per_mode is not None:
        if args.expected_per_mode < 1:
            parser.error("--expected-per-mode must be positive")
        report["count_warnings"] = check_counts(report, args.expected_per_mode)
    print(json.dumps(report, indent=2))
    raise SystemExit(1 if not files or report["issues"] or report.get("count_warnings") else 0)
