# EIGETSU Design System

**Canonical document for all EIGETSU styling work**
Version 1.2 - approved by MASTER on 2026-12-22; implementation in progress under ERD-2026-041
Owner: RULER (Edo Research Division), under MASTER authority.

> Every EIGETSU development session must read this document before changing a stylesheet.
> A new colour, theme or shared component requires a change here first - not a private palette in a branch.

---

## 1. Principles

1. **Two horizons, the same stillness.** First Light and Last Light are two expressions of one identity: the aftermath of the story's ending. They differ in warmth and light, not in structure, typography or hierarchy.
2. **Solemnity without obscurity.** Muted colours are an artistic requirement; WCAG 2.2 AA legibility is a functional one. Where they conflict, keep the mood in the surroundings and restore contrast in the text.
3. **Content before chrome.** The atmosphere belongs to the interface. Models, textures, archived artwork and original game dialogue are displayed faithfully on neutral surfaces.
4. **One system, many surfaces.** A new viewer or archive inherits the tokens and components; it does not invent a palette.
5. **Restraint.** No taglines, decorative imagery, extra animations or ornamental grief. Negative space and typography do the work.
6. **Evidence over taste.** Every text/surface pair has a measured contrast ratio recorded in this document or its tests.

---

## 2. Themes

| Theme | Attribute value | Character | Canvas family |
|---|---|---|---|
| **First Light** | `first-light` | Quiet morning after; cool, distant, restrained warmth at the horizon | Faded ivory and warm greys |
| **Last Light** | `last-light` | Solemn sunset; neutral dark surfaces with copper/amber warmth near the horizon | Evening blue and charcoal |

The user preference is `light`, `dark` or `system`; `system` resolves through `prefers-color-scheme` and is the default. `light` selects First Light, `dark` selects Last Light.

**There are exactly two global themes.** A page may not add a third global palette. The dialogue's original warm-paper styling may survive only as a documented, separately stored **Paper** reading preference scoped to the reading canvas (Section 7.2), never as a third site theme.

---

## 3. Architecture

### 3.1 Layers

```
1. Primitive anchors   raw hues from the artistic direction; never used by components
2. Semantic tokens     roles (surface, text, border, accent, status, atmosphere, studio)
3. Theme scopes        [data-eigetsu-theme="first-light" | "last-light"] assigns semantic values
4. Shared components   topbar, nav, theme control, buttons, badges, focus, dialogs
5. Application layout  each app's own structure and functional CSS
6. Temporary bridges   legacy --ink/--paper/... mapped to semantic tokens during migration
```

Components consume **semantic** tokens only. Anchors and one-off hex values must not appear outside `tokens.css` (and the documented studio constants).

### 3.2 Files

```
website/shared/theme/
  tokens.css          anchors + semantic values for both themes + studio scope
  themes.css          resolution of data-eigetsu-theme and color-scheme
  components.css      shared chrome and control patterns
  theme.js            preference, system listener, cross-tab sync, control state
  theme-boot.js       synchronous no-flash boot (load in <head> before CSS)
  README.md           integration notes for app owners

website/shared/DESIGN-SYSTEM.md   (this document)
```

The shared directory lives **outside** the generated `website/viewer/` and `website/dialogue/` trees so that neither build deletes it. Pages link it with `../shared/theme/...` (from a subdirectory) or `./shared/theme/...` (from the landing page). The viewer integration test's URL allowlist must gain a documented exemption for this path.

### 3.3 Link order

```html
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <!-- 1. no-flash boot: inline, before any stylesheet -->
  <script> /* theme-boot.html */ </script>
  <!-- 2. shared design system -->
  <link rel="stylesheet" href="../shared/theme/tokens.css">
  <link rel="stylesheet" href="../shared/theme/themes.css">
  <link rel="stylesheet" href="../shared/theme/components.css">
  <!-- 3. application layout -->
  <link rel="stylesheet" href="./style.css">
  <!-- 4. temporary adapter, removed after migration (currently inside style.css) -->
</head>
```

### 3.4 Resolution

- `<html data-eigetsu-theme="first-light" data-eigetsu-theme-preference="system">`
- `color-scheme: light` for First Light, `dark` for Last Light (set inline by the boot script so native controls match immediately).
- The CSS never reads the preference; it only reads the resolved theme attribute.
- App-local `data-theme` attributes are kept only while a legacy app needs them, and must be synchronised from the same resolver - never a second preference.

---

## 4. Tokens

Names in this document use the production prefix `--eigetsu-`. The implementation is in `website/shared/theme/`.

### 4.1 Primitive anchors

| Token | Hex | Theme |
|---|---|---|
| `--eigetsu-anchor-first-blue` | `#74818B` | First Light |
| `--eigetsu-anchor-first-mist` | `#929B9F` | First Light |
| `--eigetsu-anchor-first-ash` | `#B5B0A8` | First Light |
| `--eigetsu-anchor-first-ivory` | `#D5C8B6` | First Light |
| `--eigetsu-anchor-first-slate` | `#35424B` | First Light |
| `--eigetsu-anchor-last-night` | `#1D252E` | Last Light |
| `--eigetsu-anchor-last-charcoal` | `#34383E` | Last Light |
| `--eigetsu-anchor-last-copper` | `#62453D` | Last Light |
| `--eigetsu-anchor-last-amber` | `#AD7954` | Last Light |
| `--eigetsu-anchor-last-moon` | `#DDD2C3` | Last Light |

### 4.2 Semantic tokens

Values are the prototype's measured set. "Ratio" is against the theme's canvas unless stated.

| Token | First Light | Last Light | Role / requirement |
|---|---|---|---|
| `--eigetsu-surface-canvas` | `#EDE6DA` | `#1D252E` | page background |
| `--eigetsu-surface-panel` | `#F3EEE5` | `#232B33` | cards, sidebars, dialogs |
| `--eigetsu-surface-raised` | `#E2D8C8` | `#34383E` | hover, wells, chips |
| `--eigetsu-surface-sunken` | `#E8E0D3` | `#171D24` | inputs, inset areas |
| `--eigetsu-surface-chrome` | `#35424B` | `#171D24` | top bars, mode bars |
| `--eigetsu-surface-inverse` | `#35424B` | `#DDD2C3` | inverse blocks |
| `--eigetsu-surface-overlay` | `#F3EEE5` | `#232B33` | menus, dialogs |
| `--eigetsu-text-primary` | `#2E3941` | `#DDD2C3` | body and headings - 9.52 / 10.38 PASS |
| `--eigetsu-text-secondary` | `#4A545B` | `#ABA39A` | labels, subtitles - 6.25 / 6.22 PASS; also passes on raised and selected |
| `--eigetsu-text-tertiary` | `#60696E` | `#908D87` | metadata - canvas only by contract: canvas 4.52 / 4.68, panel 4.85 / 4.33, raised 3.98 / 3.56, selected 3.41 / 3.41, sunken 4.28 / 5.13 |
| `--eigetsu-text-on-inverse` | `#EDE6DA` | `#1D252E` | text on inverse |
| `--eigetsu-text-on-chrome` | `#EDE6DA` | `#DDD2C3` | text on chrome |
| `--eigetsu-text-link` | `#455761` | `#CFA078` | links - 6.07 / 6.60 PASS |
| `--eigetsu-text-disabled` | `#9A948A` | `#6E6B66` | disabled only, never information |
| `--eigetsu-border-subtle` | `#DDD3C4` | `#333C45` | separators |
| `--eigetsu-border-default` | `#C9BEAD` | `#454E57` | panel borders |
| `--eigetsu-border-strong` | `#A79B89` | `#5E676F` | emphasised dividers |
| `--eigetsu-border-control` | `#566068` | `#707980` | input/control boundary and alliance ink - >=3:1 PASS; First Light 5.18 / 5.56 / 4.56 / 4.91 on canvas / panel / raised / sunken |
| `--eigetsu-accent` | `#455761` | `#CFA078` | accent text and icons - 6.07 / 6.60 PASS; 4.58 / 4.82 on selected |
| `--eigetsu-accent-hover` | `#45565F` | `#DDB48F` | accent hover |
| `--eigetsu-accent-soft` | `#DCE2E3` | `#3A302B` | accent wash |
| `--eigetsu-accent-warm` | `#80503A` | `#AD7954` | warm accent, horizon references, contract ink - First Light 5.42 / 5.81 / 4.76 / 5.13 on canvas / panel / raised / sunken |
| `--eigetsu-action-fill` | `#35424B` | `#62453D` | primary button |
| `--eigetsu-action-fill-hover` | `#2A353C` | `#735349` | primary hover |
| `--eigetsu-action-text` | `#EDE6DA` | `#DDD2C3` | primary label - 8.33 / 5.78 PASS |
| `--eigetsu-action-border` | `#35424B` | `#ABA39A` | boundary - Last Light needs the light border (3.46 vs fill, 6.22 vs canvas) |
| `--eigetsu-focus` | `#556771` | `#C99A72` | focus outline - offset from fills |
| `--eigetsu-selected-fill` | `#D5C8B6` | `#3D3A37` | selected row/tab |
| `--eigetsu-selected-text` | `#2E3941` | `#DDD2C3` | 7.18 / 7.58 PASS - primary text only |
| `--eigetsu-selected-border` | `#A79B89` | `#AD7954` | selected outline |
| `--eigetsu-highlight` | `#E8D3B8` | `#6A4E3B` | search match |
| `--eigetsu-status-success-text` | `#3D634A` | `#B4C6AC` | with icon + label; family ink - First Light 5.49 / 5.90 / 4.83 / 5.20 on canvas / panel / raised / sunken |
| `--eigetsu-status-success-surface` | `#E3EADF` | `#29332B` | |
| `--eigetsu-status-success-border` | `#A9BBA4` | `#4C5F4A` | |
| `--eigetsu-status-warning-text` | `#7A5820` | `#DFC09A` | with icon + label; bond ink - First Light 5.22 / 5.60 / 4.59 / 4.94 on canvas / panel / raised / sunken |
| `--eigetsu-status-warning-surface` | `#F0E4D2` | `#332A1F` | |
| `--eigetsu-status-warning-border` | `#CDAF88` | `#6B5638` | |
| `--eigetsu-status-danger-text` | `#7C3A3A` | `#DFAFA7` | with icon + label; conflict ink - First Light 6.71 / 7.20 / 5.90 / 6.35 on canvas / panel / raised / sunken |
| `--eigetsu-status-danger-surface` | `#EFDFDB` | `#332423` | |
| `--eigetsu-status-danger-border` | `#C39A93` | `#6B4440` | |
| `--eigetsu-status-info-text` | `#3F5A70` | `#B4C3C9` | with icon + label; teaching ink - First Light 5.82 / 6.25 / 5.12 / 5.51 on canvas / panel / raised / sunken |
| `--eigetsu-status-info-surface` | `#DFE7E8` | `#243138` | |
| `--eigetsu-status-info-border` | `#A6B8BD` | `#465C66` | |
| `--eigetsu-atmosphere-horizon` | dawn gradient | sunset gradient | hero / horizon only |
| `--eigetsu-atmosphere-hero-text` | `#EDE6DA` | `#DDD2C3` | large display text over the horizon |
| `--eigetsu-atmosphere-scroll-cue` | `#35424B` | `#1D252E` | cue near the horizon |
| `--eigetsu-chrome-muted` | `#C9C2B4` | `#ABA39A` | nav on chrome |
| `--eigetsu-chrome-action-fill` | `#D5C8B6` | `#62453D` | action on chrome |
| `--eigetsu-chrome-action-text` | `#2E3941` | `#DDD2C3` | |
| `--eigetsu-overlay-backdrop` | `#1D252E66` | `#0B1015AA` | modal backdrop |
| `--eigetsu-studio-canvas` | `#262A2C` | `#262A2C` | **same in both themes** - inspection only |
| `--eigetsu-studio-checker-a` | `#2E3235` | `#2E3235` | texture checkerboard |
| `--eigetsu-studio-checker-b` | `#383D40` | `#383D40` | |
| `--eigetsu-studio-line` | `#4A5054` | `#4A5054` | grid / guides |
| `--eigetsu-studio-text` | `#D8D8D4` | `#D8D8D4` | stage labels |

First Light relationship inks (contract `accent-warm`, family `status-success-text`, teaching `status-info-text`, alliance `border-control`, bond `status-warning-text`, conflict `status-danger-text`, origin `text-primary`) are measured at 4.5:1 or more on `surface-canvas`, `surface-panel`, `surface-raised` and `surface-sunken`; `tools/design-system/contrast.test.mjs` enforces this. These First Light values were darkened in January 2027 for the Character Atlas redesign without changing Last Light.

The studio values are near-neutral greys (maximum channel spread 10/255 in the prototype; equal-RGB greys are recommended before production). They are identical in both themes so an asset is judged under the same surround regardless of the user's theme.

### 4.3 State composition

States are composed from the semantic tokens rather than redefining colours per component:

| State | Composition | Note |
|---|---|---|
| Hover | `surface-raised` + `text-primary` | No separate hue |
| Active / pressed | `selected-fill` + `selected-text` | Same as selected, plus a 1px `selected-border` |
| Selected | `selected-fill` + `selected-text` | Primary text only - muted text on selected fails AA (Disproven) |
| Focus | 2px `focus` outline, offset 2-3px on the surrounding surface | Never draw the ring on top of the fill it highlights |
| Disabled | `text-disabled` + `opacity: .45` + native `disabled` | Never colour alone; keep the label readable |
| Current page | `text-on-chrome` + 1px `accent-warm` underline | Navigation |
| Overlay / menu / dialog | `surface-overlay` + `border-default`; backdrop `overlay-backdrop` | Elevation via `shadow-overlay` |

Typography, spacing and shape are theme-independent:

| Token | Value |
|---|---|
| `--eigetsu-font-display` | `"Cormorant Garamond", Georgia, "Yu Mincho", serif` |
| `--eigetsu-font-body` | `Inter, "Segoe UI", "Yu Gothic UI", system-ui, sans-serif` |
| `--eigetsu-font-mono` | `ui-monospace, Consolas, "Cascadia Mono", monospace` |
| `--eigetsu-space-1..8` | 4, 8, 12, 16, 24, 32, 48, 64 px |
| `--eigetsu-radius-sm/md/lg/pill` | 6, 10, 16, 999 px |
| `--eigetsu-shadow-1/2/overlay` | theme-tinted soft elevation |

---

## 5. Components

### 5.1 Shared top bar

- Background `surface-chrome`; text `text-on-chrome`; bottom border 1px `accent-warm`. This chrome treatment is the same on every page in both themes: the landing's horizon begins at the same slate, and the viewer, dialogue, dialogue workbench and image archive share the dark bar. Actions placed on chrome use the chrome tokens, never the content action tokens.
- Brand: full moon SVG (Section 5.8) with `aria-label` home link, 44px minimum target. All pages use the same moon; the Dialogue Archive's book mark is retired.
- Navigation: one link list, current page marked `aria-current="page"`, links `chrome-muted` -> `text-on-chrome` on hover with underline.
- Actions on chrome: `chrome-action-fill` / `chrome-action-text` (never the content action tokens - a dark fill on dark chrome disappears).

### 5.2 Theme control

Desktop:

```html
<div class="theme-control" role="group" aria-label="Colour theme">
  <button type="button" data-eigetsu-theme-value="light" aria-pressed="false">Light</button>
  <button type="button" data-eigetsu-theme-value="dark" aria-pressed="false">Dark</button>
  <button type="button" data-eigetsu-theme-value="system" aria-pressed="true">System</button>
</div>
```

Narrow screens (<= 600px) use a labelled native select with the same three values:

```html
<select class="theme-select" data-eigetsu-theme-select aria-label="Colour theme">
  <option value="light">First Light</option>
  <option value="dark">Last Light</option>
  <option value="system">System theme</option>
</select>
```

Requirements: 44px touch target under coarse pointers, visible focus, state exposed by `aria-pressed` (buttons) or the selected option (select), no icon-only control without an accessible name. There is exactly one theme control per page.

### 5.3 Buttons

| Variant | Fill | Label | Border |
|---|---|---|---|
| Primary | `action-fill` | `action-text` | `action-border` |
| Secondary | `surface-raised` | `text-primary` | `border-control` |
| Ghost | transparent | `text-secondary` | transparent; hover `surface-raised` |
| Danger | `status-danger-surface` | `status-danger-text` | `status-danger-border` |

Minimum height 40px, 44px on coarse pointers. Disabled uses opacity 0.45 plus the native `disabled` attribute; never relies on colour alone. Focus is a 2px outline with 2-3px offset on the **surrounding surface**.

### 5.4 Panels, tables, badges

- Panels/cards: `surface-panel`, 1px `border-default`, radius md, shadow 1.
- Table header: `surface-raised`, uppercase 11-12px, `text-secondary`.
- Row hover: `surface-raised`. Selected: `selected-fill` + `selected-text` (primary text only) + 3px inset `selected-border` or accent bar.
- Status badge: `status-*-surface/text/border` **plus an icon shape and a word** ("Verified", "Unknown", "Approx."). No status may be conveyed by colour alone.
- Search highlight: `highlight` behind inherited text; verify contrast at use time.

### 5.5 Inputs and dialogs

- Inputs/selects: `surface-sunken`, `border-control`, `text-primary`, placeholder `text-tertiary`.
- Dialog: `surface-overlay`, `border-default`, shadow overlay; backdrop `overlay-backdrop`.
- Menus: `surface-overlay` + `border-default`.

### 5.6 Typography

- Cormorant Garamond: page titles, section headings, large display. Never below 18px.
- Inter: body, labels, buttons, tables, metadata.
- Japanese game text keeps its original serif stack (Yu Mincho / Hiragino / Noto Serif CJK) - this is content presentation, not site chrome.
- Line length 60-75ch for prose. Body 15-16px, line-height 1.5-1.65.

### 5.7 Motion

No transition on theme change. Existing app animations are unchanged. Respect `prefers-reduced-motion`.

### 5.8 Lunar mark

- One mark for the whole site: a minimal full moon, `<circle>` filled with a radial gradient - upper-left `#F1E9DB`, middle `#E6D8C5`, outer `#BFB2A2`.
- No craters, outline, glow, stars or animation. The shading must be barely perceptible at 24-34px.
- Same mark in both themes; it is ivory, not a theme-coloured glyph, so it does not change with `currentColor`.
- Used as the home link icon on every page. The legacy Dialogue Archive book mark is retired.
- Favicon: the slate-backed variant (`#35424B` rounded square, 9.5px moon in a 32 viewBox) is used, because the transparent moon nearly disappears at 16px on light browser chrome. The size evaluation is retained in the ERD proposal `prototypes/eigetsu-first-light-2026-12-22/previews/moon-mark-sizes.png`.

### 5.9 Landing hero and compact header

- The Horizon composition, cloudless gradient, centred title and generous negative space are preserved.
- The "Explore the project" link is a 20px bold text link with a 60%-opacity underline, not a filled rectangle. It keeps a 44px target and measures 3.51:1 (First Light, AA large) / 6.48:1 (Last Light).
- Below 640px the landing header is one compact row: full moon home icon on the left; theme select and a **Menu** button on the right. The Menu button controls `#site-nav` with `aria-expanded` and `aria-controls`; the navigation is hidden until opened and every destination is preserved. The `<select>` keeps First Light / Last Light / System with an accessible label.
- Above 640px the three-way theme group and the full navigation are shown as before.

---

## 6. Content-neutral surfaces

Any area whose purpose is to inspect original content opts out of the theme:

```html
<div class="viewport" data-eigetsu-surface="studio"> ... </div>
```

Rules:

1. Use only `--eigetsu-studio-*` tokens; no warm surface may show behind or around a model, texture or artwork.
2. Never apply a CSS filter, overlay, blend mode, tint or gradient over the content.
3. The 3D viewport background is a neutral grey and may be user-configurable (18% / 50% / 82%) independently of the theme.
4. The texture checkerboard is equal-RGB grey.
5. The image preview stage is neutral; the archive chrome around it may be themed.
6. The dialogue's original game asset presentation keeps its own faithful styling and is never re-coloured by EIGETSU themes.

---

## 7. Theming behaviour

### 7.1 Global theme

- **Default:** System.
- **Storage:** one key, `eigetsu-theme`, values `light` | `dark` | `system`. No account, backend or cookie.
- **Persistence:** across navigation, refresh and visits on the same origin; all EIGETSU tools share the origin.
- **System changes:** followed live only while the preference is System.
- **Cross-tab:** a `storage` listener applies the new preference in other open tabs.
- **No flash:** the inline boot script sets the resolved attribute before the first stylesheet.
- **Immediate switch:** attribute + CSS only; no reload, no reinitialisation, no state reset.
- **Failure:** a throwing localStorage (private mode) falls back to the system theme for the session; the page must not break.
- **Event:** `window.dispatchEvent(new CustomEvent("eigetsu:themechange", { detail: { preference, theme } }))` for apps that need to repaint a canvas legend (never to reset camera/selection).
- **API:** `window.EIGETSUTheme.get()`, `.set(preference)`, `.resolve(preference)`.

---

### 7.1 State preservation (non-negotiable)

A theme switch changes attributes and custom properties only. It must never:

- reload or reinitialise a viewer, worker or renderer;
- reset the selected model, dialogue, image or animation;
- interrupt texture loading or rendering;
- clear imported files, restored sessions or folder handles;
- reset playback, camera position, filters, search or scroll;
- modify original game artwork, textures or asset colours;
- introduce a colour cast into a model, texture or archived image.

Apps may listen to `eigetsu:themechange` only to repaint theme-dependent chrome (for example a legend) - never to reset state. The Asset Viewer's viewport background is independent of the theme and may be user-configurable. The Dialogue Viewer's original-asset presentation keeps its own faithful styling. The Image Archive preview stage is neutral.

### 7.2 Reading preferences (independent of the global theme)

A reading tool may offer its own content-level preference - for example the dialogue's warm-paper **Paper** appearance - provided it is cleanly separated:

- It is stored under its own key (`eigetsu-dialogue-reading-theme`), never in `eigetsu-theme`.
- It is scoped to the reading canvas (`[data-eigetsu-reading-theme="paper"]`), not to the site chrome, navigation or any other page.
- The global Light/Dark/System control continues to theme the application shell; the two controls are labelled distinctly ("Site theme" vs "Reading theme").
- It must not affect asset rendering or introduce a third global palette.
- If it cannot be separated this cleanly, it is retired.

## 8. Rules for a new page or application

A new EIGETSU surface must:

1. Link the shared theme CSS and include the boot snippet before its own stylesheet.
2. Add the shared top bar or reuse the existing one; use the full moon brand mark.
3. Add exactly one theme control using the shared markup.
4. Consume semantic tokens; no raw hex outside token files (lint-enforced).
5. Put any inspection area under `data-eigetsu-surface="studio"`.
6. Use icon + word for status.
7. Provide focus-visible styles and 44px touch targets.
8. Add itself to the visual-regression page list and the cross-browser matrix.
9. Document any new component in this file before merging.
10. Not introduce a framework or build step unless a written justification is approved.

---

## 9. Ownership and change process

| Area | Owner | Approval |
|---|---|---|
| Palette, horizon, identity | MASTER | MASTER |
| Shared tokens, theme JS, this document | RULER | RULER review; LANCER QA for shared changes |
| Application layout CSS and bridges | The session/agent owning that app | RULER review |
| New shared component | Proposing session | RULER + QA |

Change classes:

- **Class A - identity:** anchors, horizon, typography. Requires MASTER approval and a decision record.
- **Class B - token addition/change:** requires a contrast measurement, this document updated, and LANCER verification.
- **Class C - app bridge/layout:** app-scoped; no shared token edits.
- **Class D - cleanup:** removal of dead tokens/bridges; verified by lint and visual regression.

No session may fork a private palette. If a page needs a colour that does not exist, it proposes a token here.

---

## 10. Migration bridges

During migration an app may load a bridge that maps its legacy names to the semantic tokens, for example:

```css
/* TEMPORARY BRIDGE - viewer. Remove after Phase 3. */
body.fl-page-viewer {
  --ink: var(--eigetsu-surface-canvas);
  --paper: var(--eigetsu-text-primary);
  --panel: var(--eigetsu-surface-panel);
  --accent: var(--eigetsu-accent);
}
```

Rules: every bridge is scoped to one page body, carries a removal marker, never defines new raw colours, and is deleted in Phase 5. The root semantic names are written with `--eigetsu-` so a bridge can never create a self-referential cycle (the prototype had to fix exactly such an `--accent: var(--accent)` cycle).

---

## 11. Testing gates

1. **Token lint:** no hex/rgb/hsl outside `tokens.css` (allowlist: documented studio constants and data-URI previews).
2. **Undefined-var lint:** every `var(--x)` is defined in the document scope or has a fallback.
3. **Contrast test:** every semantic text/surface pair in a machine-readable table is >= its required ratio.
4. **Theme resolution test:** light/dark/system, persistence, system change, cross-tab sync, storage failure.
5. **No-flash test:** attribute correct at first paint.
6. **State-preservation test:** sentinel + representative app state unchanged after switching; no navigation.
7. **Visual regression:** 5 pages x 2 themes x 2 viewports.
8. **Studio neutrality test:** sampled pixels achromatic in both themes.
9. **Cross-browser:** Chrome, Edge, Brave, Firefox; document untested browsers.

A change that fails a gate is not merged.

---

## 12. Migration sequence

1. **Foundation (this proposal):** new files + tests + this document. No page changes.
2. **Landing + Image Archive:** hand-written, low churn.
3. **Asset Viewer:** after open viewer PRs merge; update source, build allowlist, integration test, regenerate.
4. **Dialogue Viewer + Dialogue Workbench:** both carry the shared shell; the Workbench lives at `/research/tools/dialogue-workbench/` and the legacy `/dialogue/archive.html` is a redirect stub.
5. **Cleanup:** delete bridges and dead tokens, extend lint/visual tests to all pages, update the cross-browser matrix.

Branches touching an app's stylesheet are rebased after the foundation lands and before that app's migration PR. No app migration runs concurrently with another PR in the same files.

---

## 13. Decisions

### 13.1 Confirmed by MASTER (2026-12-22)

- First Light is the official light theme; Last Light - Copper Vigil the official dark theme.
- Full moon navigation mark; slate-backed favicon.
- Minimal hero link; compact mobile navigation; System default; AA-large hero.
- Dialogue Paper reading preference preserved; asset-viewport backgrounds independently configurable.
- CI enforcement introduced alongside production migration.
- The artistic direction is frozen. The architecture is approved; production integration awaits MASTER's go-ahead after the viewer/archive preview inspection.

### 13.2 Out of scope

Website organisation, navigation hierarchy and future page structure are a separate assignment.



*End of design system v1.2. Proposed by RULER, approved by MASTER on 2026-12-22. Implementation: website/shared/theme/.*
