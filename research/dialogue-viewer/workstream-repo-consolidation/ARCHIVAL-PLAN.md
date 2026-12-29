# EIGETSU-DATA archival plan - rev. 3 (local-first, zero-cost)

**Historical record (2026-12-22):** The private preservation branch was pushed to EIGETSU-DATA PR #1; the public research branch was pushed to EIGETSU PR #114. Neither was merged at the time of this record.

## Strategy

Local-first and zero-cost. The complete asset archive stays on local storage; paid cloud storage is deferred. Git in this private repository holds the **index**, the **provenance manifests** and the **difficult-to-reproduce material**: research findings, extraction tools, resource mappings, catalogues, annotations and raw records. The API will support a **local storage backend first**, with optional cloud storage later.

The 59.93 GB is the current measured size - a floor, not the final size and not proof of complete game coverage.

## Four archival layers

| Layer | Contents | Measured | Where |
|---|---|---|---|
| **L0 original data** | Packed containers `b6e28c40`, original movies `ebc8c781`, install metadata | 12.70 + 12.00 GB | local storage (metadata in Git) |
| **L1 extracted resources** | `payloads` (141,499 entries, 31 types) + extraction manifests | 33.81 GB | local storage (manifests in Git) |
| **L2 derived media** | Converted movies, audio samples, contact sheets, decoded PNGs | part of 1.42 GB | local storage |
| **L3 research evidence** | Documents, scripts, records, catalogues, annotations | part of 1.42 GB | text/records in Git, media local |
| **Total** | | **59.93 GB** | |

Nothing is de-duplicated: content-identical and unregistered resources (e.g. both opening-theme copies) are preserved as separate entries.

## Provenance and identifiers

- **Game version:** buildid `15597839`, installed 2026-12-16, install 26,585,676,617 bytes; depots 1902696 (main) + DLC 2494230/2494240/2494250/2473120/2473121/2407210/2426931. `LastOwner`, `LastPlayed` and account ids removed.
- **Extraction provenance:** 1,536/1,536 archives, 141,499 entries, 36,258,376,893 bytes, 0 mismatches (`verification.json`, `report.json` in `archive/L1-extracted/manifests/`).
- **Checksums:** SHA-256 per file for every layer (`archive/manifests/archive-files-2026-12-22.jsonl`, generation in progress); manifest file hashes in `archive/L1-extracted/manifests/SHA256SUMS.txt`.
- **Identifier scheme:** `eigetsu://<layer>/<original relative path>` with SHA-256 as content address.

## Repository layout

```
archive/
  L0-original/install/steam-appmanifest-sanitized.json
  L1-extracted/manifests/{entries,archives}.jsonl verification.json report.json SHA256SUMS.txt
  L3-research/local-data/...        complete research collection (text and records)
  manifests/archive-files-2026-12-22.jsonl
docs/ARCHIVE-PLAN.md  docs/REPRODUCIBILITY.md
tools/verify-extraction.mjs
```

## Storage and Git/LFS

- Zero-cost: Git repositories + local disks only. Git LFS is available (git-lfs 3.7.1) but only needed if binary layers are versioned later.
- Bulk binaries stay outside Git on local storage until a free-space or external-drive decision is made.
- If cloud storage is ever approved: private R2 (~US$0.015/GB-month, zero egress) is the natural later tier; the API can switch backends without changing identifiers.

## API direction

- Local storage first: the worker serves a local content store by identifier.
- Later optional cloud backend behind the same interface.
- Private and authenticated only: `GET /v1/assets/<id>`, `GET /v1/metadata?path=...`, `GET /v1/search?name=...`. Never an unauthenticated endpoint, public bucket or asset route in a public deployment.

## Leak prevention

- EIGETSU keeps `local-data/` ignored; a CI/pre-commit guard is proposed to reject asset extensions or files over 1 MB in the public repo.
- The public research consolidation contains documents and scripts only.

## Unaccounted categories (identified)

| Category | Size | Status |
|---|---|---|
| Steam appmanifest / version metadata | < 1 MB | Captured (sanitized) in L0 |
| Game executable + `steam_api64.dll` | 60.3 MB | Decision: include or record hashes only |
| ASI mod files (`dxgi.dll`, `FateSRAA.*`, `.fatesraa-backup/`) | ~2 MB | Third-party mod - recommend record-only |
| Save data / Steam userdata | personal | Excluded; existence recorded |
| `<FSR_WORKSPACE>` workspace outside `local-data` | ~0.27 GB + uncommitted edits | Clone of public `Benthic-Systems/FateSR`; decision needed on archiving uncommitted state |
| DLC depots | - | Accounted (same folders; install size reconciles) |

Nothing has been deleted; local folders remain the working copies.
