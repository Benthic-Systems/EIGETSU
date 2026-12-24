# Contact-sheet audit - second pass

**Date:** 2026-12-22 · **Author:** EIGETSU research

## Why this pass exists

The old movie overview sheet (`movies-1080p-overview.png`) had a confirmed attribution defect (flower tiles labelled `7246ccc0`/`11a14f85` did not reproduce on decode). Every visual investigation built on contact sheets therefore needs reassessment. Rules followed: inspect existing outputs first, prefer direct visual inspection, treat similarity scores as supporting evidence only, verify resource-to-preview associations before concluding.

## Method

- **Movies:** every file decoded individually; each tile pasted into its sheet immediately after its own decode (no shared buffers); every tile labelled with its **actual** frame timestamp; row labelled with file, movie-table registration, resolution and full duration. No thumbnail crosses a file boundary.
- **Textures:** sampled tiles re-rendered from their source G1T with the Asset Viewer's own decoder (`formats.js`; BC7 through the viewer's WebGL BPTC path in a browser), then compared pixel-exactly with the sheet.
- **Evidence labels:** Verified / Strongly supported / Hypothesis / Unknown.

## Results

| Sheet family | Extent | Check | Verdict |
|---|---|---|---|
| `movies-1080p-overview.png` (old) | 82 HD movies | labels did not reproduce on decode | **Defective - retired** (superseded) |
| `movies-verified-*.png` (new) | 450 movies, 32 sheets | 2,685 non-black tiles hashed: 0 cross-movie duplicates; sequential re-decode exact (diff 0.0) at the recorded timestamps for sampled movies | **Verified** |
| `browse-namedArt/unnamedArt-*.png` | 22 pages, 2,974 tiles | every tile equals the stored thumbnail of its indexed file | **Verified for attribution**; preview fidelity limited (below) |
| tier sheets (`sheet-paperLike` etc.) | 432 tiles | same exact check | **Verified** |
| `hires-browse-*.png` | 49 pages | 12/12 sampled tiles re-rendered exactly from source | **Verified** (sample) |
| `hires-paper/color-refined.png` | 2 sheets | 4/4 sampled tiles exact | **Verified** (sample) |
| chapter sprite sheets | 24 sheets | 4/4 sampled rows exact | **Verified** (sample) |
| BC7 source thumbnails | 6 samples across sizes | fresh WebGL decode vs stored thumb: max diff 0 in all 6 | **Verified** |
| `hires3-namedArt-*.png` | 29 pages | no machine-readable index; labels baked into pixels only | **Unverifiable** - visual reference only, not an index |
| Iori portrait sheets | 2 sheets + 5 PNGs | t0 file is byte-identical to the chapter06_02 page export (same source texture, not a duplicate claim); t1/t2 distinct; labels match images | **Verified** |

## Notes and limits

- **Browse sheets show dim/black tiles for sparse transparent art.** The 24x24 stored thumbnails average only visible pixels onto black, so white-on-transparent text (chapter cards, speech busts) reads as near-black at 96 px. The association is correct; the preview is not faithful. Use the hires pages for visual review.
- **Stored thumbnails do not reproduce with the current decoder** for most compressed formats (3/20 sampled non-BC7 files exact; R32F constants match). Seven different `formats.js` versions exist across active checkouts, so decoder drift between the feature pass and today is the leading explanation (Hypothesis). This is a thumbnail-fidelity issue, not an attribution issue: tile-to-file mapping is exact, and hires renders of the same files are exact.
- `170b1e1e.bin` cannot be decoded by the movie demuxer (recorded, not investigated further).
- The storyboard-hunt analysis sheets derived from the old movie sampling are superseded by the verified sheets; they were not individually re-audited.
- Audio: only `41def5c7.bin` carries an audio track anywhere in the movie inventory (verified earlier).

## Duplicate assets (meaningful differences)

- **Movies:** no byte-identical files (SHA-256 of all 451). Four near-duplicate groups found by 12-frame signature (>= 0.9) and verified by full-length monotonic matching (monotonic 0.76-0.97, quality 0.91-0.97): the same effect sequences at different lengths, not identical files.
- **Textures:** 832 groups of >= 256x256 records share an identical 24x24 thumbnail (supporting evidence only; full-resolution assets are linked in `art-review.html`).

## Deliverables

- Review pages (served on http://localhost:8937): `index.html`, `movies-verified.html`, `art-review.html`, `chapter-art.html`, `portraits.html`.
- Records: `movie-inventory.json`, `movies-verified-index.json`, `movie-hashes.json`, `movie-near-dups-verified.json`, `texture-duplicate-thumbs.json`, `audit-samples.json`.
- Server: `serve-audit.js` (static audit folder + read-only mounts `/art/`, `/chapter/`, `/storyboard/`, `/viewer/`; `/movie/<name>.webm` streams the game movie; `/g1t/<path>` streams the extraction payload).

## Open items

- `hires3` sheets have no index; regenerate from an index if their attribution matters.
- Non-BC7 stored-thumb reproduction is unresolved (decoder drift hypothesis); a re-run of the feature pass with the current decoder would settle it.
