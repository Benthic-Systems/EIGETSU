# EIGETSU landing page

This directory contains the static project landing page. It needs no build step.

To preview locally, run `python -m http.server 8000` from this directory and open `http://localhost:8000`.

The fonts are bundled in `fonts/` under the SIL Open Font License; see the included license files. The page has no analytics or tracking code.

## Asset viewer

The viewer is served at `viewer/`. Its source and tests live in
`tools/eigetsu-asset-viewer/`. After changing the viewer, run `npm test`
and `npm run build:website` followed by `npm run test:website` from that directory, then commit the updated
`website/viewer/` files with the source changes. The build includes the
corresponding GPL source archive and copies only allowlisted files.

## Image archive

The `archive/` page includes a metadata-only catalog for the Fate/Samurai
Remnant third-anniversary lottery. Its source links and SHA-256 values were
derived from a local download report and the matching files. Artwork is
not shipped with the site. Visitors can import matching files or a folder
into their own browser, add other permitted images, and export or restore
a local backup. Direct URL imports require the source to allow browser
cross-origin access.

To rebuild a catalog from an authorized local folder containing a
`_download_report.txt` with tab-separated OK, byte count, filename and
HTTPS image URL fields, run `tools/image-archive/build-catalog.py --help`.
The script reads image bytes for validation and hashing and writes only
metadata. Run the tests with `node --test tools/image-archive/*.test.mjs` from the repository root.
