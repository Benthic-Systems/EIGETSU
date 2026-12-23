# Shared website shell

The canonical header, primary navigation, mobile disclosure, breadcrumbs and footer for every EIGETSU page. The rules it implements are in `docs/website/NAVIGATION-AND-SHELL.md`.

| File | Purpose |
|---|---|
| `site-shell.css` | Layout and states for the shell. Consumes semantic `--eigetsu-*` tokens only; it defines no palette. |
| `site-menu.js` | The narrow-screen disclosure (Enter/Space, Escape with focus return, no focus trap). Progressive: without JS the navigation stays visible. |
| `../../tools/website/lib/site-shell.mjs` | Node renderer for the same markup, so pages and prototypes are generated rather than hand-copied. |

## Using it on a page

1. Load the design system first (`tokens.css`, `themes.css`, `components.css`), then `site-shell.css`.
2. Render the header and footer with `tools/website/lib/site-shell.mjs`, passing the page depth as `base` (`"."` at the site root, `".."` one level down) and the active `section` (`explore`, `research` or `about`).
3. Put the page content in `<main id="main">` so the skip link works.
4. Load `site-menu.js` at the end of the body (or with `defer`).
5. Keep `theme-boot.js` as the first script in `<head>`; the shell's theme slot reuses the design system's existing control markup.

## Scope

Phase B delivers the shell as a shared component. The five existing pages are re-shelled in Phase D, after the open viewer and dialogue PRs resolve. Pages whose build output is generated (`website/viewer/`, `website/dialogue/`) are never hand-edited; their build scripts call the renderer.