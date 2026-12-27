# EIGETSU Shell Integration Plan

| Field | Value |
|---|---|
| Status | Phase D - four Explore pages integrated on `feat/website-explore-shell-v1` (pending independent review) |
| Date | 2026-12-24 |
| Owner | RULER (Edo Research Division) under MASTER authority |
| Companion | `NAVIGATION-AND-SHELL.md`, `PAGE-REGISTRY.md`, `website/shared/site/README.md` |

## 1. Gate and current state

The shared shell exists as a component (`website/shared/site/`, rendered by `tools/website/lib/site-shell.mjs`), but no deployed page uses it yet. Integration into the five existing pages is Phase D work, and two open PRs currently own the application trees:

| PR | Scope | Effect on this plan |
|---|---|---|
| #105 (Dialogue Viewer: final Reader mode) | `tools/dialogue-viewer/**`, `website/dialogue/**` | `/dialogue/` and `/dialogue/archive.html` are frozen until it resolves |
| #122 (Asset viewer: Phase 2C loading) | `tools/eigetsu-asset-viewer/**`, `website/viewer/**` | **Merged 2026-12-23** - the viewer gate is clear; integration is still Phase D |

The landing page and the Image Archive have no blocking PR.

## 2. Integration principles

1. **Build-time HTML.** The shell is rendered into the page; the browser never assembles the navigation with JavaScript.
2. **External assets only.** The strictest page policy (`website/archive/index.html` is `style-src 'self'; script-src 'self'`; the viewer sets its own) allows no inline shell styles or scripts, so the shell ships as the linked `site-shell.css` and `site-menu.js`.
3. **Move the theme control, never add one.** `tools/website-visual.test.mjs` enforces exactly one accessible theme control per deployed page.
4. **Generated pages are rebuilt from source.** `website/viewer/` and `website/dialogue/` are output; editing them by hand is rejected by their build checks.
5. **Preserve application behaviour and state.** Shell work wraps or merges chrome; it never resets a loaded model, dialogue, filter, reading state or collection.
6. **One owner per page.** See `PAGE-OWNERSHIP.md`.
7. **Planned links are explicit.** The footer shows the target architecture, so a link checker must allowlist URLs whose `website/pages.json` status is `planned` and fail on anything unregistered. As each page ships, its entry becomes `live`.

## 3. Recommended order

| Order | Page | Gate | Reason |
|---|---|---|---|
| 1 | Shared shell assets | none | Completed: touches no application tree |
| 2 | `/` landing | none | Hand-authored; validates the header and footer in isolation |
| 3 | `/archive/` | none | Hand-authored and already closest to the target shell |
| 4 | `/viewer/` | after #122 | Most layout-sensitive: pinned body grid and browser geometry tests |
| 5 | `/dialogue/` | after #105 | Generated copy with exact navigation and theme assertions |
| 6 | `/dialogue/archive.html` | after the Workbench move (Phase E) | Becomes a shell-less redirect stub |

## 4. Page-by-page

### 4.1 `/` - landing (`website/index.html`, hand-authored)

- **Now:** the header sits *inside* the hero `<main>`; its navigation has eight project and tool links; the skip link targets `#page-title`; the footer holds repository links and the disclaimer.
- **Attach:** move the canonical header above `<main>` (or restructure the hero), replace the footer with `renderFooter`, point the skip link at `#main`, and move - not duplicate - the existing theme control into the shell slot.
- **Watch:** the hero's horizon starts at the same slate as the chrome in First Light (the Last Light values differ slightly), so the header should look continuous, not bolted on; the in-page anchors and tool links need a new home once the primary navigation is the approved three links; `website/index.html` has its own `.header .nav` rules that assume the old structure.
- **Tests:** `node --test tools/website-visual.test.mjs`, `node --test tools/design-system/`, `node --test tools/image-archive/archive.test.mjs` (the landing's archive link), `node --test tools/dialogue-viewer/tests/website.test.cjs` (the landing's dialogue link).

### 4.2 `/archive/` - Image Archive (`website/archive/index.html`, hand-authored + catalog)

- **Now:** already close to the target: moon-only brand, one theme control, a four-link nav and a one-line footer disclaimer.
- **Attach:** replace the header and footer with the rendered shell, reuse the existing theme markup in the slot, and drop the old `.skip` link if the shell's skip link is present.
- **Watch:** the page CSP forbids inline shell styles or scripts; `archive.css` has global `nav` and `.header` selectors that also match shell markup - check specificity visually; keep the archive's own gallery and dialog untouched.
- **Tests:** `node --test tools/image-archive/archive.test.mjs`, `node tools/image-archive/verify-hosted.mjs`, the archive browser tests, `website-visual` and `design-system`.

### 4.3 `/viewer/` - Asset Viewer (generated from `tools/eigetsu-asset-viewer/src/`)

- **Now:** the app is a full-height workspace. `body` is a pinned four-row grid (`auto auto minmax(0,1fr) auto`) whose rows target direct children - topbar, notice, workspace, statusbar - and `body.distraction-free` hides the statusbar. There is no primary navigation and no skip link.
- **Attach:** a pure wrap will collide with that grid. Merge the shell brand, the three primary links and the theme slot into the existing topbar, keep the app actions in their own group, and decide the footer separately (see 5.2). Add `id="main"` to the stage for the skip link.
- **Watch:** the browser suite asserts preview geometry relative to the topbar; the website integration test asserts the current brand label and hidden tool links; the source ZIP is regenerated with the build. Rebase after #122 rather than editing around it.
- **Tests:** from `tools/eigetsu-asset-viewer`: `npm test`, `npm run test:website`, `npm run test:browser`; plus `website-visual` and `design-system`.

### 4.4 `/dialogue/` - Dialogue Viewer (generated from `tools/dialogue-viewer/`)

- **Now:** a topbar with a four-link site navigation, one theme control, a modebar (Story / Reader / Research tabs) and no footer. Layout heights assume a single 76 px bar (`calc(100vh - 76px)`, 66 px on mobile).
- **Attach:** merge the shell into the topbar (the existing site navigation already occupies that role), move the theme control, and append the footer after the workspace in normal flow.
- **Watch:** the height calculations must be updated for any added bar or footer; the modebar stays a tab list and is not a second primary navigation; the page is generated, so all changes go through `build-website.cjs`; #105 owns the tree until it resolves.
- **Tests:** `node --test tools/dialogue-viewer/tests/` (the website test asserts the build is current, exact nav links, one theme control and the moon mark), plus `website-visual`.

### 4.5 `/dialogue/archive.html` - legacy Workbench (Phase E redirect stub)

- **Now (Phase E):** a shell-less permanent redirect stub with a canonical link to `/research/tools/dialogue-workbench/`, `noindex, follow`, a zero-delay meta refresh and a visible link.
- **Attach:** none by design. The Workbench itself is generated at `/research/tools/dialogue-workbench/` with the shared header, breadcrumbs, moon mark and footer.
- **Tests:** the build-current and redirect-stub checks in `tools/dialogue-viewer/tests/website.test.cjs`, `tools/website-visual.test.mjs` and the Phase E contract suite.

## 5. Open questions and proposed resolutions

| # | Question | Proposal | Authority |
|---|---|---|---|
| 5.1 | Wrap the app topbar or merge into it? | Merge for full-screen applications (viewer, dialogue): one header, no stacked bars, pinned grids preserved. The literal "inside the shared header" wording is treated as satisfied by integration into the page header. | RULER; MASTER if the architecture text must change |
| 5.2 | Does the viewer keep its statusbar as the footer? | **Phase D:** statusbar kept; non-affiliation and licensing line placed in the Help dialog (reachable in distraction-free mode), no second footer. | App owner + RULER |
| 5.3 | Where do the landing's in-page anchors go? | **Phase D:** kept as a secondary `.nav` in the hero inside `main#main`, together with the three Explore tool links; primary header carries only the approved three links. | RULER, Phase D |
| 5.4 | Who updates application test assertions? | The application owner, in the same PR as the shell change; a shell PR that breaks their assertions is not complete. | `PAGE-OWNERSHIP.md` |
| 5.5 | Where do breadcrumbs sit on application pages? | A breadcrumb strip directly below the topbar, inside the header region, so the body grid stays intact. Document pages put it above `main`. | RULER |
| 5.6 | Final footer legal wording | Keep the current non-affiliation sentence until legal review; D4 is still pending. | MASTER + legal |
| 5.7 | Which About anchors may the footer link? | The footer uses `#overview`, `#roadmap`, `#contributing`, `#credits` and `#licensing`; Phase F must provide them, or change the footer links in the same change. | RULER, Phase F |

## 6. Per-page integration checklist

1. Rebase on `main` after the blocking PR resolves; do not edit around it.
2. Render the shell from `site-shell.mjs` with the correct depth and active section.
3. Move the theme control; do not add a second one.
4. Keep `theme-boot.js` first in `<head>`.
5. Add `id="main"` where the skip link needs it.
6. Update layout height or grid math for any added bar or footer.
7. Edit the generating source, then rebuild; never hand-edit output.
8. Run the application suites, `website-visual` and `design-system`.
9. Check 390, 768, 1024 and 1440 px in both themes; no horizontal overflow; keyboard pass on the disclosure.
10. Verify state preservation (section 7).
11. Update the page's status in `PAGE-REGISTRY.md` and `website/pages.json`.
12. Independent review before merge.

## 7. State-preservation checks

| Page | Set up | Then verify |
|---|---|---|
| Asset Viewer | Load a folder and a model, select an asset, move the camera | After a theme switch and menu toggle: same model, selection, camera and loaded assets; no reload |
| Dialogue Viewer | Open a collection, set filters and reading state | After a theme switch: same dialogue, filter, reading position and Paper preference; no reload |
| Image Archive | Open a preview, filter and sort | After a theme switch: same image, filters, sort and zoom |
| Dialogue Workbench (Phase E) | Import a collection | Collection still present in IndexedDB after the path move (same origin) |

In every case the theme change is attribute and CSS only: no navigation, no reinitialisation, no cleared state.

## 8. Verification status

### 8.1 Phase D (four Explore pages)

- All four Explore pages now render the shared header, primary navigation, mobile disclosure, breadcrumbs (except the Explore home), footer and exactly one theme control, with `theme-boot.js` first in `<head>`.
- Hand-authored pages (`/`, `/archive/`) are generated by `tools/website/build-explore-pages.mjs --check`; generated pages (`/viewer/`, `/dialogue/`) come from their sources via `npm run build:website` and `node tools/dialogue-viewer/build-website.cjs`.
- `/dialogue/archive.html` is now the Phase E permanent redirect stub; `/research/tools/dialogue-workbench/` carries the shared shell.
- Required CI suite and application suites were run in the Phase D worktree; see the Phase D completion report for exact results.

### 8.2 Phase B PR

- The shell component is covered by `node --test tools/website/tests/site-shell.test.mjs` (header, footer, breadcrumbs, escaping, no raw colours, registry consistency).
- The isolated prototype is `docs/website/prototypes/shell-preview.html` (generated; `--check` verifies it is current).
- `404.html`, `robots.txt` and `sitemap.xml` are generated by `tools/website/build-static.mjs` (`--check` verifies them) from the shell and the registry; the sitemap lists only live public section pages, and robots is a crawler policy, never access control.
- No public page was modified, so the existing application suites are unchanged; they are still run before the PR is opened.