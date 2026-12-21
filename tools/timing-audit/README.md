# Offline timing audit

Run `python -B timing_audit.py PATH_TO_EVIDENCE_DIRECTORY` to summarize
`gpu_timing_run*.csv` files. The first two columns are mode index and GPU
milliseconds. An optional third column is CPU milliseconds.

The report includes per-file sample counts, per-run and pooled medians and
nearest-rank P95. Invalid rows and mixed column counts are reported and
produce exit code 1.
The tool does not establish query attribution or whether a sample belongs to
the measurement window. Retain raw files and verify those properties separately.

Run `python -B -m unittest discover -v` from this directory for fixture tests.

Use `--expected-per-mode 240` to check each run against a declared
measurement count. Count mismatches produce warnings and exit code 1.
This strict check includes missing samples and excess rows.
