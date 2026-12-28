# Image Archive Media API integration

The Image Archive remains static by default. The optional Media API uses a separate read-only Worker with a private R2 binding, not the dialogue API. No game assets are uploaded by the Asset Viewer.

## Activation and fallback

`MEDIA_API_PRODUCTION_ENABLED` in `website/archive/archive-media-api.js` is false. Production activation is a separate reviewed change after the dedicated Worker has been authorized, deployed, and its exact HTTPS route validated. The allowed site is the EIGETSU GitHub Pages archive and the sole prospective origin is `https://eigetsu-media-api.throbbing-breeze-6683.workers.dev`; the resolver never takes endpoint URLs from a query string or manifest. It validates the pointer, collection/version and the full static catalog crosswalk, then uses immutable hash routes. If the API is disabled, unreachable or invalid, images remain on the static path. An individual image failure also falls back to its existing static image.

## Local testing

Use a separate loopback-only preview. The local opt-in is `?mediaApi=local` at `localhost` or `127.0.0.1`, with the fixed local API at `http://127.0.0.1:18768`. A developer preview must explicitly allow that loopback endpoint in its own `img-src` and `connect-src` CSP; do not deploy the dev CSP. Use no arbitrary base URLs.

Run `node --test tools/image-archive/archive-media-api.test.mjs`. Committed synthetic fixtures live under `tools/image-archive/media-api-fixtures/`. Optional owner-local metadata fixture copies may be placed under the ignored `tools/image-archive/real-metadata/` directory; never commit those fixtures, raw archive media, account credentials, or private research artifacts. The published site must contain only the resolver and UI code, not test fixtures.