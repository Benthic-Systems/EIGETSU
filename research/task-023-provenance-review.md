# Task 023 capture provenance review

The five preserved BMPs in `research/evidence/task-023-timing/` were
inspected offline. Their sizes are 6,220,854 bytes and their headers report
1920×1080, 24-bit uncompressed images.

None, FXAA and SMAA have identical SHA-256 hashes. Their mean absolute
channel difference is therefore zero. TAA and SSAA differ from None by
approximately 0.000140 and 0.011111 respectively, using all decoded RGB
channels on the 0–255 scale. These results do not reproduce the reported
10.97, 3.33, 13.77 and 8.92 values.

The standalone source uses relative screenshot filenames and captures after
RenderFrame. Mode switches occur after a render, at separate frame counts.
The preserved files cannot establish which run generated the reported metrics.
Stale files, a different working directory or different metric inputs remain
possible explanations. No cause is confirmed.

Before a future authorized capture, record the absolute output directory,
mode, frame number, run identifier and file hash at capture time. Compute
metrics from the exact manifest-listed files and retain the command and output.
The current evidence supports structural validity and byte comparisons only.
