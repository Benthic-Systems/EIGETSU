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
