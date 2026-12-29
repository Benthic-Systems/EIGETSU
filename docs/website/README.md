# EIGETSU Website Architecture

Canonical documentation for the EIGETSU website: information architecture, page registry, shared shell, URL and metadata conventions, research publication governance and page ownership.

| Field | Value |
|---|---|
| Status | Approved architecture - Phase A documentation prepared for MASTER review, 2026-12-23 |
| Authority | MASTER decisions D1-D10 (2026-12-23), recorded in `DECISIONS.md` |
| Applies to | Everything under `website/` and every tool or script that generates it |
| Production impact | None - this documentation changes no website code |

## Why this exists

The site began as five pages with four different headers, two applications sharing overlapping "dialogue archive" and "dialogue viewer" names, and one published page that nothing linked to. This documentation fixes one architecture - **Explore / Research / About** - and the conventions that let every future page fit it without inventing a new layout or palette. It does not redesign anything: the First Light / Last Light identity is frozen in `website/shared/DESIGN-SYSTEM.md`.

## Authority order

When documents disagree, the higher row wins:

| Order | Document | Settles |
|---|---|---|
| 1 | MASTER decisions (`DECISIONS.md`) | Product scope, rights, publication permission, URL approval |
| 2 | This documentation | Information architecture, shell structure, naming, metadata conventions, publication governance |
| 3 | `website/shared/DESIGN-SYSTEM.md` | Visual identity, tokens, shared components, theming |
| 4 | Application documentation (`website/README.md`, `tools/*/README.md`) | How each application works |
| 5 | `roadmap/` | Planned work and project records - not the page inventory |

`PAGE-REGISTRY.md` is the canonical list of website pages. `roadmap/PROJECT-REGISTRY.md` is a different record: it tracks projects, not URLs.

## Documents

| Document | Purpose |
|---|---|
| `WEBSITE-ARCHITECTURE.md` | The architecture: goals, sections, page types, principles, invariants |
| `SITEMAP.md` | Current and target site trees, with diagrams |
| `PAGE-REGISTRY.md` | Every page and non-page resource: URL, title, section, parent, status, owner, source |
| `NAVIGATION-AND-SHELL.md` | Canonical header, footer, breadcrumbs, responsive behaviour, page templates, accessibility |
| `URL-AND-METADATA-CONVENTIONS.md` | URL rules, redirects, title templates, required metadata, indexing |
| `RESEARCH-PUBLICATION-STANDARD.md` | Publication metadata, status and evidence models, search, redaction, governance |
| `PAGE-OWNERSHIP.md` | Who owns what, and the rules for adding, moving or retiring a page |
| `DECISIONS.md` | D1-D10 as approved, the remaining legal/permission matters, and the institutional ERD reference |
| `INTEGRATION-PLAN.md` | How the shared shell attaches to each of the five existing pages, its gates, tests and state checks |

## Implementation status

Phases A-G are merged in the repository. Publication, deployment and user acceptance are separate from merge/review status.

| Phase | Work | Status |
|---|---|---|
| A | Canonical architecture documentation | Merged PR #118 |
| B | Shared navigation and page components | Merged PR #125 |
| C | Research section and publication infrastructure | Merged PR #135; synthetic examples only |
| D | Explore integration and existing application links | Merged PR #134 |
| E | Dialogue Workbench relocation and redirect | Merged PR #137 |
| F | About page | Merged PR #136 |
| G | Accessibility, regression testing and deployment verification | Merged PR #139 |

**Publication status (factual):** production is `05e5697` (2026-12-28). PR #201 (`98ca935`) is merged but awaiting Pages publication. A later candidate adds standalone browsing, inline contact sheets, verified caption auto-linking and an overlay; focused checks passed, but integrated review and deployment are pending, so that candidate is not a release. This does not establish live-site acceptance.

PR #114 preserved sanitized dialogue research. PR #138 merged the Translation Hub and local human Workbench. The Spanish candidate remains unpublished, with human review and runtime validation pending.

The Pages publication gate controls publication to the site; it does not control visibility of the public Git repository. Follow the [research publication standard](RESEARCH-PUBLICATION-STANDARD.md). Restricted material belongs in private storage outside the public Git repository; do not name restricted files or describe their contents in public documentation. The owner permission decision remains private. Implementation, publication and deployment require their respective approvals. The architecture does not authorize publication of restricted research or game data.

See `PHASE-G-VERIFICATION.md` for candidate checks and deployment limitations.

## Maintaining this documentation

- Change the architecture here, in review, before changing the site to match it.
- Every rule must agree with the design system (`website/shared/DESIGN-SYSTEM.md`) and with the approved decisions (`DECISIONS.md`); if two documents conflict, report it rather than picking one silently.
- Keep URLs in `PAGE-REGISTRY.md` and `SITEMAP.md` identical; the registry is the detailed record, the sitemap the overview.
- Never record restricted research text, credentials or private paths here. Restricted work stays in private storage (D2).
- Superseding a decision means a new MASTER record; it never means editing the old one.

## Known follow-ups

Tracked from the independent review of this documentation (2026-12-23). Neither blocks the architecture; each is handled in the phase noted.

- [x] Tighten the reachability rule in `SITEMAP.md` section 3 so the 404 page and the legacy redirect stub are explicitly exempt from "appears in the footer or hub" (Phase B, with shell and registry validation).
- [x] Require a structured interim licensing reference in the publication validator (D4). Legal clearance remains pending.
