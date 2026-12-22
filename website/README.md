# EIGETSU landing page

This directory contains the static project landing page. It needs no build step.

To preview locally, run `python -m http.server 8000` from this directory and open `http://localhost:8000`.

The fonts are bundled in `fonts/` under the SIL Open Font License; see the included license files. The page has no analytics or tracking code.

The asset viewer, dialogue viewer and archive use a flat dark ink and slate
palette and reuse the landing page's crescent in their home links. The viewer offers mobile shortcuts
between the library and preview, with pinch zoom and two-finger pan. Archive
tiles preserve the full image, and touch layouts show compact titles.
Run `node --test tools/website-visual.test.mjs` to check palette contrast.

## Asset viewer

The viewer is served at `viewer/`. Its source and tests live in
`tools/eigetsu-asset-viewer/`. After changing the viewer, run `npm test`
and `npm run build:website` followed by `npm run test:website` from that directory, then commit the updated
`website/viewer/` files with the source changes. The build includes the
corresponding GPL source archive and copies only allowlisted files.

## Dialogue viewer

The dialogue viewer is served at `dialogue/`. Its source and tests live in
`tools/dialogue-viewer/`. After changing the viewer, run
`node tools/dialogue-viewer/build-website.cjs` from the repository root and
commit the updated `website/dialogue/` files with the source changes.
`node --test tools/dialogue-viewer/tests/website.test.cjs` verifies the
committed copy is current and that the page uses this site's navigation.

The public preview uses only the fictional sample collection from
`demo.js`, exposed through a static demo API under `dialogue/demo-api/`. It
never contains extracted game dialogue.

## Image archive

The archive page serves cataloged raster images from `archive/media/` on the
same site. The 41 anniversary files were recovered from the recorded viviON
BLUE URLs and matched against the original local inventory by size and SHA-256.
Source URLs remain in the catalog for attribution. The images retain their
respective owners' rights. No independent redistribution license has been verified.
The page has no browser storage, backup, upload, or remote image-fetching workflow.

To add an image, place it under `website/archive/media/` and set its catalog
record's `hostedPath` to a relative path such as `media/example.png`. The
recorded size and SHA-256 must match the file. Record its source and any
applicable license or permission alongside the change.

Use **Sort by** to browse in collection order, by name, or by category.
Previous and Next follow the current sort and filters. Use **Zoom to actual size**
to inspect details and scroll the preview, and **Fit image** to restore the full view.

Open an image and select **Copy image link** to share that preview. The link
includes its collection and image identity and opens directly in the gallery.
Previous and Next update the link, and browser Back and Forward restore the
preview. If clipboard access is unavailable, select and copy the displayed
link manually. Unavailable image links show a message in the gallery.

### Adding a collection

Add an entry to 'website/archive/collections.json' with a unique lowercase
hyphenated ID, a title, and a catalog path such as
'collections/another-event/catalog.json'. Place that catalog at the specified
path using the same version 1 schema as 'website/archive/catalog.json'.
The first registry entry is the default. Collection links use
'?collection=another-event' and support browser back and forward navigation.

Put hosted raster files directly in 'website/archive/media/' and reference
them with 'media/filename.ext' in any collection. The path is relative to the
archive root even for nested catalogs. Shared paths must have the same size
and SHA-256 in every collection. Keep source attribution and rights records
with each collection.

Run `node tools/image-archive/verify-hosted.mjs` to check the catalog and
hosted files. Run `node --test tools/image-archive/*.test.mjs` for unit tests
and `node --test tools/image-archive/archive.browser.mjs` for the isolated
browser test. The catalog generator accepts a local download report and
writes metadata only. See `python tools/image-archive/build-catalog.py --help`.
