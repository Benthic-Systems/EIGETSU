# Phase G verification

The candidate is based on main at `149ec7b447e8102a8f21c3381760152baa76394a`. PRs #114, #137 and #138 were confirmed merged. The candidate awaits independent review and deployment approval.

## Changes

The 404 skip target now accepts focus. Mobile navigation restores focus when the viewport changes and closes when keyboard focus leaves the header. Header focus and the current-section indicator use the existing chrome text token. Translation routes retain their noindex metadata and are excluded from the sitemap.

## Local verification

- Design system, website and visual contract tests passed, 67 of 67.
- Research validation, generated page checks, dialogue website checks and translation build checks passed.
- Asset Viewer tests passed with private corpus access disabled, 1,235 passed and 26 skipped. The website build and integration checks passed.
- Image Archive catalog verification and its 10 unit tests passed.
- The Phase G smoke test uses pinned Playwright Chromium. It passed at 390, 768, 1024 and 1440 pixels for the home page, with application entry points checked at 390 and 1440 pixels. It checks keyboard navigation, both breakpoint focus transitions, theme switching, overflow, the legacy redirect and the 404 skip target. Archive media is blocked in the smoke test.
- The viewer source archive matches the source allowlist and shared shell and rebuilds independently with identical ZIP bytes. Corpus-dependent tests are excluded from the public download.

## Deployment check

The public entry point, Research, Development Tools, Translation Hub and the fictional Translation Workbench demo were visible in Brave during a read-only check. The exact deployed commit could not be established from the pages. The candidate has not been deployed.

Firefox and standalone Chrome were not checked. Full assistive-technology testing, real game imports and runtime validation remain outside this check.
