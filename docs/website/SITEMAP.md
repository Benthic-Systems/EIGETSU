# EIGETSU Sitemap

| Field | Value |
|---|---|
| Status | Approved target architecture; current tree verified 2026-12-23 |
| Base URL | `https://benthic-systems.github.io/EIGETSU/` |
| Companion | `PAGE-REGISTRY.md` (page detail), `WEBSITE-ARCHITECTURE.md` (principles) |

## Executive summary

The site uses Explore, Research and About as its three primary sections. Explore retains the home page and the three application entry points. Research contains the publication and development tool hubs.

## 1. Current sitemap (implemented)

Verified against `main` at `149ec7b` on 2026-12-27. Phase E (2026-12-24) moved the Dialogue Workbench to `/research/tools/dialogue-workbench/` and turned `/dialogue/archive.html` into a permanent redirect stub; the current live page set is reflected in `website/pages.json` and `website/sitemap.xml`.

```
/                                   EIGETSU landing (project overview + tool links)
/about/                             About
/research/                          Research hub
/research/computer-graphics/        Computer Graphics
/research/dialogue-narrative/       Dialogue and Narrative Research
/research/game-data-formats/        Game Data and Formats
/research/community-modding/       Community and Modding
/research/tools/                    Development Tools
/research/tools/dialogue-workbench/ Dialogue Workbench
/research/tools/translation/        Translation Hub (noindex)
/research/tools/translation/workbench/ Translation Workbench (noindex)
/research/publications/              Searchable Publications
/404.html                           Not found
/robots.txt                         Crawler policy
/sitemap.xml                        Sitemap
/viewer/                            Asset Viewer
/dialogue/                          Dialogue Viewer (Story | Reader | Research)
/dialogue/archive.html              Permanent redirect to Dialogue Workbench
/archive/                           Image Archive
/atlas/                             Character Atlas
/shared/theme/*                     Shared design system (not pages)
/fonts/*                            Shared fonts
/dialogue/demo-api/*                Synthetic hosted dialogue data
/viewer/eigetsu-source.zip          Source archive download
```

The site includes `robots.txt`, `sitemap.xml` and `404.html`. Translation routes carry noindex metadata and are excluded from the sitemap.

Development-only HTML (not deployed): `tools/dialogue-viewer/index.html`, `tools/dialogue-viewer/fatesr.html`, `tools/eigetsu-asset-viewer/src/index.html`, `docs/visual-qa/eigetsu-20261219/{preview,review}.html`.

## 2. Target sitemap (approved)

```
/                                             Explore home
/about/                                       About
/research/                                    Research hub
/research/computer-graphics/                  Computer Graphics
/research/dialogue-narrative/                 Dialogue and Narrative Research
/research/game-data-formats/                  Game Data and Formats
/research/community-modding/                  Community and Modding
/research/tools/                              Development Tools
/research/tools/dialogue-workbench/           Dialogue Workbench (moved; redirect from /dialogue/archive.html)
/research/publications/                       Searchable Publications
/research/publications/<publication-id>/      One publication (permanent ID URL)
/research/search-index.json                   Generated public search index (not a page)
/viewer/                                      Asset Viewer
/dialogue/                                    Dialogue Viewer (Story | Reader | Research)
/archive/                                     Image Archive
/atlas/                                       Character Atlas
/404.html                                     Not found
/robots.txt                                   Crawler policy
/sitemap.xml                                  Generated sitemap
/dialogue/archive.html                        Redirect stub (legacy URL)
```

### 2.1 Site tree

```mermaid
graph TD
  Home["/ · Explore home"]
  About["/about/ · About"]
  Research["/research/ · Research hub"]

  Home --> Asset["/viewer/ · Asset Viewer"]
  Home --> Dialogue["/dialogue/ · Dialogue Viewer"]
  Dialogue --> Modes["Modes: Story · Reader · Research"]
  Home --> Images["/archive/ · Image Archive"]
  Home --> Atlas["/atlas/ · Character Atlas"]

  Research --> CG["/research/computer-graphics/"]
  Research --> DN["/research/dialogue-narrative/"]
  Research --> GF["/research/game-data-formats/"]
  Research --> CM["/research/community-modding/"]
  Research --> DT["/research/tools/ · Development Tools"]
  DT --> TH["Translation Hub"]
  TH --> TW["Translation Workbench"]
  DT --> WB["/research/tools/dialogue-workbench/ · Dialogue Workbench"]
  Research --> Pubs["/research/publications/ · Searchable Publications"]
  Pubs --> Pub["/research/publications/r-2026-001/ · one publication"]

  About --> Sections["Overview · Roadmap · Contributing · Credits and Acknowledgements · Licensing"]

  Legacy["/dialogue/archive.html"] -. "permanent redirect" .-> WB
```

### 2.2 Navigation diagram

```
┌──────────────────────────────────────────────────────────────────────┐
│ EIGETSU (moon)          Explore   Research   About      [theme]      │
├──────────────────────────────────────────────────────────────────────┤
│ Breadcrumb: Research / Development Tools / Dialogue Workbench        │
│                                                                      │
│ page content                                                         │
│                                                                      │
├──────────────────────────────────────────────────────────────────────┤
│ Explore          Research               About                        │
│ Asset Viewer     Computer Graphics      Project Overview             │
│ Dialogue Viewer  Dialogue and Narrative Roadmap                      │
│ Image Archive    Game Data and Formats  Contributing                 │
│ Character Atlas  Community and Modding  Credits and Acknowledgements │
│                  Development Tools      Licensing                    │
│                  Searchable Publications                             │
│                                                                      │
│ Community project for Fate/Samurai Remnant · Not affiliated with...  │
│ Licensing and rights · Source on GitHub                              │
└──────────────────────────────────────────────────────────────────────┘
```

## 3. Rules encoded by this sitemap

- Exactly three top-level navigation entries.
- Every public page has a parent hub - or is a section root, a global page or a legacy redirect - and appears in the footer or hub. Error pages and redirect stubs are exempt from the reachability requirement.
- The Dialogue Workbench is under Research > Development Tools, not Explore.
- The Dialogue Viewer and the Dialogue Workbench stay separate applications.
- Publication URLs are ID-based and permanent.
- No URL is removed; moves leave redirects.
- No orphan pages: the current `/dialogue/archive.html` orphan is resolved by the move and link.

## 4. Maintenance

Update this file whenever `PAGE-REGISTRY.md` changes a URL, and only after the architecture review in `PAGE-OWNERSHIP.md`. The registry is the detailed record; this file is the overview.
