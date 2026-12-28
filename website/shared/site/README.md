# Shared website shell

The canonical header, primary navigation, mobile disclosure, breadcrumbs and footer for every EIGETSU page. The rules it implements are in `docs/website/NAVIGATION-AND-SHELL.md`.

| File | Purpose |
|---|---|
| `site-shell.css` | Layout and states for the shell. Consumes semantic `--eigetsu-*` tokens only; it defines no palette. |
| `site-menu.js` | The narrow-screen disclosure (Enter/Space, Escape with focus return, no focus trap). Progressive: without JS the navigation stays visible. |
| `release-notes.js` | Public website release IDs and concise notes, newest first. |
| `../../tools/website/lib/site-shell.mjs` | Node renderer for the same markup, so pages and prototypes are generated rather than hand-copied. |

## Using it on a page

1. Load the design system first (`tokens.css`, `themes.css`, `components.css`), then `site-shell.css`.
2. Render the header and footer with `tools/website/lib/site-shell.mjs`, passing the page depth as `base` (`"."` at the site root, `".."` one level down) and the active `section` (`explore`, `research` or `about`).
3. Put the page content in `<main id="main">` so the skip link works.
4. Load `site-menu.js` at the end of the body (or with `defer`).
5. Keep `theme-boot.js` as the first script in `<head>`; the shell's theme slot reuses the design system's existing control markup.

## Website releases

For a new public website release, prepend an entry to `release-notes.js` with a
new, unique `id`, a short `title`, and an array of factual public `notes`.
Keep the ID unchanged for corrections that should not trigger another notice.
Do not include private paths, game data or unverified claims. The first entry
is the current release. The header opens its notes at any time. Retain earlier
entries to make them available under **Earlier releases**.

The shared script stores the last shown release in
`eigetsu-website-release` on this origin. A new visitor silently establishes
a baseline. An existing site theme preference also identifies some visitors
from before release notices were introduced. Other visitors without a saved
preference or release ID are treated as new. A changed ID is recorded before
the notice opens, so navigation and refresh do not repeat it. Automatic notices
wait for any open native dialog to close. Opening the notice manually cancels
the pending automatic check. Closing returns focus to the control that opened
that invocation when it still owns focus. If storage reads
or writes fail, automatic notices are skipped and the header remains usable.
No network service or analytics is involved.

After editing the notes or shared shell, rebuild the viewer with
`node tools/eigetsu-asset-viewer/build.mjs --website` and check
`node --test tools/eigetsu-asset-viewer/tests/website.integration.mjs`.
Run `node --test tools/website/tests/whats-new.browser.mjs` for the synthetic
browser checks. Set `CHROMIUM_PATH` if Chromium is installed elsewhere.
Set `EIGETSU_CHANGELOG_EVIDENCE` to a directory to capture screenshots.

## Scope

Phase B delivers the shell as a shared component. The five existing pages are re-shelled in Phase D, after the open viewer and dialogue PRs resolve. Pages whose build output is generated (`website/viewer/`, `website/dialogue/`) are never hand-edited; their build scripts call the renderer.

## Release checklist

- Review the user-facing changes for the release and prepend a dated, unique entry in `release-notes.js`. Keep prior releases.
- Use plain language and distinguish verified behavior from limitations. Never include private evidence or paths.
- Rebuild the affected static pages and viewer source archive from the repository sources.
- Run the synthetic website and viewer checks, including the What’s New dialog and keyboard focus.
- Review the generated changes and the release notice before publishing. The workflow uses the repository’s release notes and makes no external requests.
