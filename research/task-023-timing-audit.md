# Task 023 timing evidence audit

The preserved CSVs contain two columns per row. Counts by mode index:

| Run | 0 | 1 | 2 | 3 | 4 |
|---|---:|---:|---:|---:|---:|
| 1 | 250 | 145 | 29 | 2 | 120 |
| 2 | 246 | 159 | 25 | 1 | 145 |
| 3 | 279 | 168 | 38 | 1 | 129 |
| Total | 775 | 472 | 92 | 4 | 394 |

The reported aggregate counts match these files. Mode 0 exceeds the
documented 720 measured frames by 55. The source at
`experiments/anti-aliasing/standalone-lab/src/main.cpp` writes
`mode,gpu_ms,cpu_ms` to a relative `gpu_timing.csv` in append mode.
The preserved two-column files therefore need a documented extraction or
version history. The source also uses one timestamp/disjoint query set and
labels results with the current mode after reading them. Attribution across
mode changes is unverified.

Before accepting timing comparisons, retain the raw output and executable
hash, record frame and originating mode with each query, and restrict
aggregation to the measured window. Check per-run counts against the planned
240 frames per mode and report dropped/disjoint samples separately.

These observations do not establish the cause of missing samples or prove
that a particular recorded value is wrong. No new capture was performed.

## Recomputed statistics

Pooling the second column by mode gives medians of 0.021952, 0.033232,
0.074752, 0.113616 and 0.049632 ms. Nearest-rank P95 values are 0.025088,
0.035648, 0.097920, 0.114400 and 0.082112 ms respectively.

The four TAA values are 0.113280, 0.113952, 0.110240 and 0.114400 ms.
The reported TAA P95 of 0.1140 ms does not match nearest-rank P95.
The report does not specify its percentile estimator. Record that estimator
and retain per-run results before interpreting the comparison.


## Per-run check

SSAA median GPU times by run: 0.051376, 0.049472, 0.064416 ms. The third run is higher than the first two. TAA has only 2, 1 and 1 samples respectively, limiting interpretation of per-run percentiles. These are descriptive statistics of the preserved rows; query attribution remains unverified.
