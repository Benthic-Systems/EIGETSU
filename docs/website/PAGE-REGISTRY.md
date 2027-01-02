# EIGETSU Page Registry

| Field | Value |
|---|---|
| Status | Canonical page inventory; reflects the approved architecture |
| Date | 2026-12-24 |
| Companion | `SITEMAP.md` (overview), `PAGE-OWNERSHIP.md` (roles and procedure), `WEBSITE-ARCHITECTURE.md` |

## 1. Purpose

This registry lists every public page and every non-page public resource, with its URL, title, section, parent, status, owner and source of truth. It is the detailed counterpart of `SITEMAP.md`.

It is **not** `roadmap/PROJECT-REGISTRY.md`. That registry tracks projects; this one tracks what the website actually serves.

Registration is inventory, not permission: a `planned` entry does not authorize building or publishing a page, and a `live` entry does not authorize changing one.

## 2. Machine-readable form

This table is canonical; `website/pages.json` is its machine-readable mirror, validated by `tools/website/tests/site-shell.test.mjs`. The JSON contract:

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes | Stable kebab-case identifier, unique forever |
| `url` | string | yes | Site-relative URL; directory pages end in `/` |
| `title` | string | yes | Canonical `<title>` text |
| `section` | `explore` \| `research` \| `about` \| `global` \| `legacy` | yes | Top-level area |
| `parent` | string or null | yes | ID of the parent hub; null for a section root |
| `status` | `live` \| `planned` \| `redirect` \| `retired` | yes | Target-architecture state |
| `owner` | string | yes | Accountable maintainer role (`PAGE-OWNERSHIP.md`) |
| `source` | string | yes | Hand-authored path or generating source |
| `redirects` | array of strings | no | Legacy URLs that redirect to this page |
| `indexable` | boolean | no | False excludes a live page from the sitemap |

The publication detail URL is a pattern, so it is recorded in the registry's top-level `templates` array (`website/pages.json`) instead of a page row; the build validates each rendered publication against it.

Status meanings:

- **live** - public at the listed URL.
- **planned** - specified, not yet public at the listed URL.
- **redirect** - a static redirect stub, not a content page.
- **retired** - no longer served; the URL stays reserved forever and is never reused.

## 3. Public pages

| Page ID | URL | Title | Section | Parent | Status | Owner | Source |
|---|---|---|---|---|---|---|---|
| `explore-home` | `/` | EIGETSU · Fate/Samurai Remnant Ecosystem | explore | - | live | Website maintainers | `website/index.html` (hand-authored) |
| `asset-viewer` | `/viewer/` | Asset Viewer · EIGETSU | explore | `explore-home` | live | Asset Viewer team | `tools/eigetsu-asset-viewer/src/` -> `website/viewer/` (generated) |
| `dialogue-viewer` | `/dialogue/` | Dialogue Viewer · EIGETSU | explore | `explore-home` | live | Dialogue Viewer team | `tools/dialogue-viewer/` -> `website/dialogue/` (generated) |
| `image-archive` | `/archive/` | Image Archive · EIGETSU | explore | `explore-home` | live | Image Archive maintainer | `website/archive/` (hand-authored + catalog) |
| `character-atlas` | `/atlas/` | Character Atlas · EIGETSU | explore | `explore-home` | planned | Website maintainers | `website/atlas/` (hand-authored) + `tools/website/templates/atlas-main.html` |
| `research-home` | `/research/` | Research · EIGETSU | research | - | live | Research documentation owner | `research/` + `tools/website/build-research.mjs` |
| `research-computer-graphics` | `/research/computer-graphics/` | Computer Graphics · EIGETSU Research | research | `research-home` | live | Research documentation owner | taxonomy + generated hub |
| `research-dialogue-narrative` | `/research/dialogue-narrative/` | Dialogue and Narrative Research · EIGETSU Research | research | `research-home` | live | Research documentation owner | taxonomy + generated hub |
| `research-game-data-formats` | `/research/game-data-formats/` | Game Data and Formats · EIGETSU Research | research | `research-home` | live | Research documentation owner | taxonomy + generated hub |
| `research-community-modding` | `/research/community-modding/` | Community and Modding · EIGETSU Research | research | `research-home` | live | Research documentation owner | taxonomy + generated hub |
| `research-tools` | `/research/tools/` | Development Tools · EIGETSU Research | research | `research-home` | live | Research documentation owner | taxonomy + generated hub |
| `dialogue-workbench` | `/research/tools/dialogue-workbench/` | Dialogue Workbench · EIGETSU | research | `research-tools` | live | Dialogue Viewer team | `tools/dialogue-viewer/build-website.cjs` -> `website/research/tools/dialogue-workbench/` (generated) |
| `publications-index` | `/research/publications/` | Publications · EIGETSU Research | research | `research-home` | live | Publications build owner | `research/publications/` + `build-research.mjs` |
| `publication-detail` | `/research/publications/<publication-id>/` | `<Short title>` · EIGETSU Research | research | `publications-index` | live | Author + Publications build owner | One page per public record |
| `about` | `/about/` | About · EIGETSU | about | - | live | Website maintainers; licensing text approved by MASTER | `tools/website/build-about.mjs` + `tools/website/templates/about-body.html` -> `website/about/index.html` |
| `not-found` | `/404.html` | Page not found · EIGETSU | global | - | live | Website maintainers | `tools/website/build-static.mjs` -> `website/404.html` |
| `legacy-workbench` | `/dialogue/archive.html` | Dialogue Workbench has moved · EIGETSU | legacy | - | redirect | Dialogue Viewer team | Static redirect stub -> `dialogue-workbench` |

Titles are the canonical target titles; all four `live` Explore pages, the built Research pages and the About page carry these exact titles.

Notes on the two Workbench rows:

- The Workbench application lives at `/research/tools/dialogue-workbench/`. The former `/dialogue/archive.html` URL permanently redirects there.
- The old URL is never reused for other content, even after the redirect exists.

Note on `publication-detail`: the URL uses the immutable publication ID (`R-YYYY-NNN` lowercased), never the title. One row covers the pattern; every published record gets exactly one page.

Character Atlas is staged: the page is noindex, left out of the sitemap, and not linked from the shared navigation until it is approved. It becomes `live` in the same change that adds those links.

Translation Hub and Workbench are live application routes from PR #138. Both carry noindex metadata and are excluded from the sitemap.

| Page ID | URL | Title | Section | Parent | Status | Owner | Source |
|---|---|---|---|---|---|---|---|
| `translation-hub` | `/research/tools/translation/` | Translation Hub · EIGETSU | research | `research-tools` | live | Website maintainers | `tools/translation-workbench/build.mjs` |
| `translation-workbench` | `/research/tools/translation/workbench/` | Translation Workbench · EIGETSU | research | `translation-hub` | live | Website maintainers | `tools/translation-workbench/build.mjs` |

## 4. Non-page public resources

| Resource | URL / path | Status | Notes |
|---|---|---|---|
| Robots policy | `/robots.txt` | live | Crawler etiquette only - never access control (see `URL-AND-METADATA-CONVENTIONS.md`); generated by `build-static.mjs` |
| Sitemap | `/sitemap.xml` | live | Generated from the registry; public pages only |
| Search index | `/research/search-index.json` | live | Generated from the public publication set only |
| Redirect registry | `website/_redirects.json` | live | Configuration, not deployed as a page |
| Page registry data | `website/pages.json` | live | Machine-readable mirror of this table |
| Synthetic dialogue data | `/dialogue/demo-api/*` | live | The only public dialogue dataset (D5) |
| Viewer source archive | `/viewer/eigetsu-source.zip` | live | GPL source archive generated with the viewer |

## 5. Registry rules

1. Every generated public page has exactly one entry, and every `live` entry resolves in the built site. The build enforces this in phase B.
2. `id` and `url` are unique and permanent. A retired URL stays recorded as `retired` or `redirect`; it is never reused for different content.
3. `parent` must exist and belong to the same section, except for section roots and `global`/`legacy` entries.
4. `title` follows the templates in `URL-AND-METADATA-CONVENTIONS.md`.
5. Every page is reachable from a hub, the footer or another page. No orphans - the legacy `/dialogue/archive.html` orphan was resolved by the Phase E move and link from `/research/tools/`.
6. A redirect entry must point to a registered target, and the stub must carry a canonical link, `noindex, follow`, a meta refresh and a visible link.
7. Changing a URL requires a MASTER-approved architecture change, a registry update, a redirect and a sitemap update - in that order.
8. Restricted research records never appear here. A publication is registered only when it is in the public set (D1); restricted work has no URL.