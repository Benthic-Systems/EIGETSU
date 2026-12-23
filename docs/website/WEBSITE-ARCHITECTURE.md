# EIGETSU Website Architecture v1.0

| Field | Value |
|---|---|
| Status | Approved architecture (D1-D10, 2026-12-23); documentation integrated 2026-12-23 |
| Owner | RULER (Edo Research Division) under MASTER authority |
| Applies to | The public website and every page added to it |
| Companion documents | `SITEMAP.md`, `PAGE-REGISTRY.md`, `NAVIGATION-AND-SHELL.md`, `URL-AND-METADATA-CONVENTIONS.md`, `RESEARCH-PUBLICATION-STANDARD.md`, `PAGE-OWNERSHIP.md`, `DECISIONS.md` |

## Executive summary

EIGETSU is one website with three front doors. **Explore** holds the tools people actually use. **Research** holds what the project has learned and the documents behind it. **About** explains how the project works and how to take part.

This document is the architecture overview. The details live in the companion documents above; where a rule belongs to exactly one subject it is written there once and linked, not repeated here.

## 1. Goals, audiences and non-goals

### 1.1 Goals

- Make **Explore / Research / About** the single, permanent navigation model.
- Give every page the same header, footer, title convention and breadcrumb behaviour.
- Make research publication a governed, searchable system rather than a folder of Markdown.
- Keep the site static, dependency-light and free to operate on GitHub Pages.
- Make adding a tool, a collection or a page a predictable, reviewed act.

### 1.2 Audiences

| Audience | Needs | Primary sections |
|---|---|---|
| Fans exploring Fate/Samurai Remnant | Understand the project, use the viewers, browse artwork | Explore, About |
| Technical researchers | Find evidence-graded findings, formats and tooling | Research, Explore (Asset Viewer, Dialogue Viewer) |
| Translators and dialogue readers | Read dialogue, import and export collections | Explore (Dialogue Viewer), Research > Development Tools (Dialogue Workbench) |
| Contributors | Know where to start, what is published, what is needed | About > Contributing, Research |

### 1.3 Non-goals

- No visual redesign. The First Light / Last Light identity, moon mark, typography and layout character are frozen.
- No new backend, accounts, tracking, analytics or external services.
- No consolidation of the Dialogue Viewer and the Dialogue Workbench.
- This documentation does not publish research, change a URL or edit a production page.

## 2. Information architecture

### 2.1 Top-level sections

| Section | URL | Purpose | Holds |
|---|---|---|---|
| **Explore** | `/` | The interactive tools and collections | Asset Viewer, Dialogue Viewer (Story / Reader / Research), Image Archive |
| **Research** | `/research/` | Evidence-graded findings, formats, community and modding research, development tools, searchable publications | Five category hubs, Dialogue Workbench, Searchable Publications |
| **About** | `/about/` | How the project works and how to take part | Project Overview, Roadmap, Contributing, Credits and Acknowledgements, Licensing |

### 2.2 Navigation model

- The top-level navigation contains exactly three links: **Explore**, **Research**, **About**.
- Sub-navigation lives on section hubs, not in the top bar. There is no mega-menu in v1.
- The Dialogue Workbench is reached through **Research > Development Tools**, not Explore.
- Every public page is reachable from a hub page or the footer. No orphans.
- Breadcrumbs mirror the URL hierarchy exactly; they never invent a parent the URL does not have.

### 2.3 Section behaviour

- **Explore** is the home section. The landing page doubles as the Explore hub and links all three tools.
- **Research** is a hub with five category pages plus Searchable Publications. Categories are metadata keys with a public hub URL; the labels are fixed.
- **About** is a single page with anchored sections in v1.
- The Asset Viewer and the Image Archive remain separate applications but may cross-link from Explore, the footer and each other's hubs (D6).

## 3. Page types

| Page type | Examples | Required elements |
|---|---|---|
| Explore home | `/` | Header, hero/intro, card grid to the three tools, footer; no breadcrumb |
| Tool page | `/viewer/`, `/dialogue/`, `/archive/`, `/research/tools/dialogue-workbench/` | Header, breadcrumb, page intro where the app allows it, the untouched application, footer |
| Section hub | `/research/` | Header, breadcrumb, page intro, card grid, footer |
| Category hub | `/research/computer-graphics/` and the four other categories | Header, breadcrumb, page intro, publication list or card grid, footer |
| Publication index | `/research/publications/` | Header, breadcrumb, search, filters, result list, pagination, live region, footer |
| Publication | `/research/publications/<publication-id>/` | Header, breadcrumb, publication header, abstract, table of contents, body, references, related, revisions, citation, footer |
| About | `/about/` | Header, breadcrumb, intro, anchored sections, footer |
| 404 | `/404.html` | Header, footer, plain explanation and links to the sections; `noindex` |
| Redirect stub | `/dialogue/archive.html` | Canonical link to the target, `noindex, follow`, meta refresh, visible link |

The templates and component classes are specified in `NAVIGATION-AND-SHELL.md`; the URLs are recorded in `PAGE-REGISTRY.md`.

## 4. Principles

1. **One shell.** Every page uses the same header, footer and breadcrumb behaviour. No page keeps a private brand.
2. **One identity.** First Light and Last Light are the only themes; every page consumes the shared semantic tokens.
3. **Three doors, no orphans.** A page exists only if a hub, the footer or another page links it.
4. **Names are part of the interface.** The canonical product names in section 7 are used everywhere, including titles and breadcrumbs.
5. **Status is not evidence.** Whether a document may be public and how much a reader should trust it are different questions, answered separately (`RESEARCH-PUBLICATION-STANDARD.md`).
6. **Static and small.** No server, database, account, tracker or external search service.
7. **Permanent URLs.** Content is addressed by identity, not by title; a move leaves a redirect; a URL is never reused for different content.
8. **Generated pages are rebuilt from source.** Output under `website/` is committed and checked, never hand-edited when it has a source.
9. **Applications are not consolidated.** The Asset Viewer, Dialogue Viewer, Image Archive and Dialogue Workbench keep their own scopes and behaviour; shell work does not change them.
10. **Rights before publication.** Public visibility requires a status and an approval, not just a file in the repository.

## 5. Relationship to the design system

`website/shared/DESIGN-SYSTEM.md` is authoritative for the visual identity: themes, tokens, typography, the lunar mark, shared components, theming behaviour and change classes. This documentation is authoritative for structure: information architecture, page inventory, shell anatomy, naming and metadata.

Both apply to every page. In particular:

- No page introduces a palette, a third theme or a page-level colour scheme.
- Exactly one theme control appears per page, in the shell.
- `theme-boot.js` loads before any stylesheet; System remains the default.
- Paper stays an independent dialogue reading preference and the Asset Viewer viewport background stays independently configurable.
- A new page follows the design system's rules for a new page or application (section 8 there) as well as the ownership rules in `PAGE-OWNERSHIP.md`.

If a visual rule and a structural rule appear to conflict, the design system settles the visual question and this documentation the structural one; a genuine conflict is escalated to MASTER rather than resolved silently.

## 6. Accessibility

The target is **WCAG 2.2 AA**. The detailed requirements are in `NAVIGATION-AND-SHELL.md` (shell and navigation) and `RESEARCH-PUBLICATION-STANDARD.md` (publication pages). The non-negotiables:

- One `h1` per page, ordered headings, distinct landmarks.
- Full keyboard operation with visible focus and no traps.
- A skip link on every page.
- `aria-current="page"` in the primary navigation and breadcrumb.
- Status and evidence conveyed by text, never colour alone.
- Body text meets AA contrast on its actual surface.
- 44x44 CSS px touch targets on coarse pointers.
- 200% zoom and screen-reader checks before deployment.

## 7. Branding and terminology

### 7.1 EIGETSU

All public copy uses **EIGETSU** as the project name. "FateSR Enhanced" is retired from public prose. `FateSR` survives only as a file name, branch name, historical record or explicit shorthand for the game; public prose says **Fate/Samurai Remnant**.

### 7.2 Canonical product names

| Canonical | Never use for the product |
|---|---|
| EIGETSU | FateSR Enhanced, Eigetsu |
| Asset Viewer | Asset viewer, viewer (alone), Asset Studio |
| Dialogue Viewer | Dialogue viewer, dialogue tool, FSR viewer |
| Image Archive | Image archive, gallery, archive (alone) |
| Dialogue Workbench | Dialogue Archive, Dialogue archive, workbench (alone) |
| Research | research section, docs |
| Explore | tools section, home |
| About | project page |

"Archive" alone is ambiguous and must be qualified. The dialogue collection application is a **Workbench**, not an Archive. The old "Dialogue Archive" name refers only to the historical page at `/dialogue/archive.html`.

### 7.3 Modes and section labels

Story, Reader and Research are title-case modes of the Dialogue Viewer, not separate products. The section labels are exactly **Explore**, **Research** and **About**. The research category labels are exactly Computer Graphics, Dialogue and Narrative Research, Game Data and Formats, Community and Modding and Development Tools. Searchable Publications is a separate research hub, not a taxonomy category.

## 8. What must not change

- The First Light / Last Light palettes, the shaded ivory full moon, the slate-backed favicon, the typography and the Horizon composition.
- The semantic token names and the shared theme implementation.
- Existing application functionality, layouts and controls.
- Existing URLs other than the approved Workbench move (with a permanent redirect).
- The System default and cross-page theme persistence.
- Paper as a dialogue reading preference and the independent Asset Viewer viewport background.
- The Dialogue Viewer's synthetic public dialogue dataset (D5).

## 9. Adding future tools and collections

A new tool, collection or page first classifies itself as Explore (interactive), Research (output, dataset or development tool) or About (project and process). It is then registered in `PAGE-REGISTRY.md`, uses the shared shell and design system, gains metadata and a link from its hub, is tested, and passes rights and data review where it carries game data or third-party material.

The complete procedure, with the review each step needs, is in `PAGE-OWNERSHIP.md`.

## 10. Acceptance, decisions and open matters

- MASTER approved the architecture and decisions **D1-D10** on 2026-12-23. They are recorded in `DECISIONS.md` and in the institutional ERD decision record it cites.
- Still open after those decisions: a documented permission ruling for the AA prototype (D3) and the licensing legal review (D4). Neither reopens an approved decision.
- Each implementation phase (B-G) requires separate authorization; this document does not grant it.
- This documentation is accepted when it is consistent across its documents, independently reviewed, and reports no change to application or production functionality.