# EIGETSU Navigation and Shared Shell

| Field | Value |
|---|---|
| Status | Approved architecture; implemented on the four Explore pages (Phase D); phased rollout continues |
| Date | 2026-12-23 |
| Companion | `WEBSITE-ARCHITECTURE.md`, `URL-AND-METADATA-CONVENTIONS.md`, `website/shared/DESIGN-SYSTEM.md` |
| Applies to | Every page under `website/` |

## 1. Scope

This document specifies the shared header, primary navigation, footer, breadcrumbs, responsive behaviour, component classes, page templates and shell accessibility. The visual identity itself - tokens, themes, typography, the lunar mark - is owned by `website/shared/DESIGN-SYSTEM.md` and is not redefined here.

Markup examples use production base-path URLs (`/EIGETSU/...`) for clarity. In actual page markup, internal links are relative or generated from the site base path; the production domain appears only in canonical and Open Graph metadata.

## 2. Header

### 2.1 Anatomy

```html
<header class="eigetsu-site-header">
  <a class="eigetsu-skip" href="#main">Skip to content</a>
  <div class="eigetsu-site-header__inner">
    <a class="eigetsu-brand" href="/EIGETSU/" aria-label="EIGETSU home">
      <img class="eigetsu-moon" src="/EIGETSU/shared/theme/moon.svg" alt="" width="34" height="34">
      <span class="eigetsu-wordmark">EIGETSU</span>
    </a>
    <button class="eigetsu-menu-toggle" type="button" aria-expanded="false"
            aria-controls="eigetsu-primary-nav" data-eigetsu-menu-toggle>Menu</button>
    <nav class="eigetsu-primary-nav" id="eigetsu-primary-nav" aria-label="Primary">
      <ul>
        <li><a href="/EIGETSU/" aria-current="page">Explore</a></li>
        <li><a href="/EIGETSU/research/">Research</a></li>
        <li><a href="/EIGETSU/about/">About</a></li>
      </ul>
    </nav>
    <div class="eigetsu-theme-slot">
      <!-- the design system's theme control markup (DESIGN-SYSTEM.md 5.2) -->
    </div>
  </div>
</header>
```

The brand is always the moon plus **EIGETSU**. Page identity belongs in the page heading and breadcrumb, never in the header brand. This replaces the current per-page brands ("Asset Viewer", "Dialogue Viewer", "EIGETSU / Research tools").

### 2.2 Desktop

- One row: brand, primary navigation, theme control.
- The active section link carries `aria-current="page"` and a visible non-colour-only indicator (underline or weight).
- Height, spacing and colours come from existing design-system tokens. No new palette.
- The header must not overflow horizontally at any width from 320 px to 1920 px.

### 2.3 Mobile disclosure

- Below `max-width: 720px` the primary navigation collapses into a disclosure under the brand row.
- The toggle is a real `<button>` with `aria-expanded` and `aria-controls`.
- Keyboard behaviour: Enter/Space toggles; Escape closes; focus returns to the toggle; links are reachable in DOM order.
- It is a disclosure, not a modal: no focus trap.
- The navigation is hidden until opened; no destination is removed.
- **Reconciliation with `DESIGN-SYSTEM.md` 5.9:** the design system records the pre-migration landing header collapsing below 640 px with a Menu button controlling `#site-nav`. This shell standardises one disclosure for every page at 720 px controlling `#eigetsu-primary-nav`. The newer approved architecture takes precedence for the shared shell; `DESIGN-SYSTEM.md` 5.9 is updated in the shell phase with MASTER approval. Until the shell is implemented, the landing page keeps its current 640 px behaviour.

### 2.4 Theme control

- Reuse the existing markup: `[data-eigetsu-theme-value]` buttons and `[data-eigetsu-theme-select]` (DESIGN-SYSTEM.md 5.2).
- Breakpoint behaviour is the design system's: buttons above 600 px, native select at or below 600 px. A page never renders both.
- System remains the default; the stored preference is `eigetsu-theme` in `localStorage`.
- Switching never reloads or reinitialises an application.
- `theme-boot.js` is the first script in `<head>`, before any stylesheet.
- Exactly one theme control per page.

### 2.5 Skip link

- First focusable element on every page, visually hidden until focused, targeting `#main`.
- `main` carries `id="main"` and `tabindex="-1"` only if needed for focus.

## 3. Primary navigation rules

- Exactly three top-level links: Explore, Research, About, in that order.
- No sub-menus, mega-menu or tool links in the top bar. Section hubs carry sub-navigation.
- The current section is indicated by `aria-current="page"` plus a visual indicator.
- The same navigation appears on every page, including tool pages.

## 4. Footer

```html
<footer class="eigetsu-site-footer">
  <div class="eigetsu-site-footer__about">
    <p>EIGETSU is a community research and tooling project for Fate/Samurai Remnant.</p>
    <p>Not affiliated with TYPE-MOON, Koei Tecmo or Marvelous.</p>
  </div>
  <nav aria-label="Footer">
    <!-- Explore / Research / About columns -->
  </nav>
  <p class="eigetsu-site-footer__legal">
    <a href="/EIGETSU/about/#licensing">Licensing and rights</a> ·
    <a href="https://github.com/Benthic-Systems/EIGETSU">Source on GitHub</a>
  </p>
</footer>
```

Footer columns:

- **Explore:** Asset Viewer, Dialogue Viewer, Image Archive, Character Atlas.
- **Research:** Computer Graphics, Dialogue and Narrative Research, Game Data and Formats, Community and Modding, Development Tools, Searchable Publications.
- **About:** Project Overview, Roadmap, Contributing, Credits and Acknowledgements, Licensing.

The non-affiliation sentence and the licensing link are mandatory on every page. Final legal wording is a MASTER decision (D4; licensing remains pending legal review).

## 5. Breadcrumbs

- Shown on every page except the Explore home.
- Markup:

```html
<nav class="eigetsu-breadcrumbs" aria-label="Breadcrumb">
  <ol>
    <li><a href="/EIGETSU/research/">Research</a></li>
    <li><a href="/EIGETSU/research/tools/">Development Tools</a></li>
    <li aria-current="page">Dialogue Workbench</li>
  </ol>
</nav>
```

- The current page is plain text with `aria-current="page"`.
- The trail mirrors the URL hierarchy exactly and never invents a parent.
- On narrow screens it wraps; it never scrolls horizontally.
- Examples: `Explore / Asset Viewer`; `Research / Computer Graphics / <Publication title>`; `About`.

## 6. Responsive behaviour

| Width | Header | Primary navigation | Theme control |
|---|---|---|---|
| 320-600 px | Compact brand row with menu toggle | Disclosure, hidden until opened | Native select |
| 601-720 px | Compact brand row with menu toggle | Disclosure, hidden until opened | Three buttons |
| 721 px and up | Single row: brand, nav, theme | Inline three links | Three buttons |

- No horizontal overflow anywhere from 320 px to 1920 px.
- Touch targets are at least 44x44 CSS px on coarse pointers.
- Long titles and Japanese text wrap; code blocks scroll inside their own container.
- The mobile disclosure was validated at 390 px and the desktop layout at 1440 px during the architecture review.

## 7. Shared component inventory

Shared classes use the `eigetsu-` prefix to avoid colliding with application CSS.

| Component | Class | Purpose / anatomy |
|---|---|---|
| Page shell | `eigetsu-site-shell` | Header, `main#main`, footer; skip link; breadcrumb slot |
| Header | `eigetsu-site-header` | Brand, primary nav, theme slot, menu toggle |
| Primary nav | `eigetsu-primary-nav` | One `ul`, three top-level links |
| Menu toggle | `eigetsu-menu-toggle` | Disclosure button for narrow screens |
| Breadcrumbs | `eigetsu-breadcrumbs` | `nav > ol > li` trail |
| Page intro | `eigetsu-page-intro` | Eyebrow, `h1`, lede paragraph |
| Prose | `eigetsu-prose` | Long-form measure (about 68ch), headings, lists, tables, code |
| Card grid | `eigetsu-card-grid` | Responsive grid of tool or category cards |
| Tool card | `eigetsu-tool-card` | Title, description, status, link |
| Publication header | `eigetsu-publication-header` | Title, ID, authors, dates, status and evidence badges |
| Status badge | `eigetsu-badge--status` | Text: Draft / Under Review / Published / Superseded / Restricted |
| Evidence badge | `eigetsu-badge--evidence` | Text: Verified / Strongly supported / Hypothesis / Unknown |
| Metadata list | `eigetsu-metadata` | Definition list of ID, team, dates, category, license |
| Table of contents | `eigetsu-toc` | In-page navigation for long publications |
| Search | `eigetsu-search` | Label, input, result count, live region |
| Filter group | `eigetsu-filter-group` | Fieldset of category, evidence and status controls |
| Result list | `eigetsu-result-list` | Publication results with badges and abstracts |
| Pagination | `eigetsu-pagination` | Previous/next with accessible labels |
| Callout | `eigetsu-callout` | Note, warning or restriction message |
| Revision list | `eigetsu-revision-list` | Version, date, summary |
| Reference list | `eigetsu-references` | Ordered citations and related publications |
| Footer | `eigetsu-site-footer` | About, link columns, legal line |

## 8. Page templates

- **Hub** - header, breadcrumb (except a section root if it has no parent), `main#main`, page intro (eyebrow, `h1`, lede), card grid, optional latest-publication list, footer.
- **Tool** - header, breadcrumb, `main#main`, the existing application markup untouched, footer. Exactly one `h1` on the page, supplied by the app or the shell but never both.
- **Publication** - header, breadcrumb, publication header (title, ID, status and evidence badges, authors, team, category, tags, dates), abstract, table of contents, body, references, related publications, revision history, citation block, footer.
- **Index/search** - header, breadcrumb, intro, search form, filter group, result list, pagination, `aria-live="polite"` result count, footer.
- **About** - header, breadcrumb, intro, anchored prose sections, footer.
- **404** - header, footer, a short explanation and links to Explore, Research and About; `noindex`.
- **Redirect stub** - intentionally minimal: canonical link, `noindex, follow`, meta refresh and a visible link. It is not a content page and carries no site header or footer.

## 9. Accessibility requirements

Target: **WCAG 2.2 AA**.

- One `h1` per page; headings in order; landmarks (`header`, `nav`, `main`, `footer`) with distinct labels where repeated.
- Every control is keyboard-operable with visible focus from the design system; no keyboard traps; the disclosure follows section 2.3.
- A skip link on every page.
- `aria-current="page"` in the primary navigation and breadcrumb.
- Status and evidence are conveyed by text, not colour alone; badges always include the label.
- Body text meets AA contrast on its actual surface. The AA-large exception applies only to the hero, never to research metadata or body copy.
- Touch targets at least 44x44 CSS px on coarse pointers.
- Forms have labels, instructions and error messages tied with `aria-describedby`.
- Tables have captions and header cells; code blocks are keyboard-scrollable.
- `prefers-reduced-motion` is respected; nothing autoplays.
- Images have appropriate `alt`; decorative marks are empty-alt.
- Japanese and other language spans carry `lang`.
- Search result counts are announced in an `aria-live="polite"` region.
- Manual screen-reader and 200% zoom checks are part of phase G.

## 10. Application boundaries

- Shell work must not change application JavaScript, markup structure or behaviour. The application is wrapped, not rewritten.
- Generated pages are rebuilt from source; the output is never hand-edited.
- Existing hidden tool links and application navigation stay intact until the owning team migrates them.
- The Asset Viewer, Dialogue Viewer, Image Archive and Dialogue Workbench keep their own layouts inside the shared shell.
- The full viewer, dialogue and archive test suites must pass after any shell change.

## 11. Integration checklist for a new page

1. Classify it (Explore / Research / About) and register it in `PAGE-REGISTRY.md`.
2. Load the shell: skip link, header, `main#main`, footer, breadcrumb where required.
3. Add exactly one theme control with the design system markup.
4. Use only `--eigetsu-*` semantic tokens; no raw colours.
5. Follow the title and metadata templates.
6. Link it from its hub and the footer as appropriate.
7. Add tests: links, metadata, keyboard, mobile disclosure, visual contract.
8. Run the accessibility smoke checks and the application suites where the page hosts an app.
9. Review rights and data if it carries game-derived or third-party material.
10. Record the change in the registry and the sitemap before merging.