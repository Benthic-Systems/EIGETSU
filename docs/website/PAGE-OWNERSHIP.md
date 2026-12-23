# EIGETSU Page Ownership

| Field | Value |
|---|---|
| Status | Approved architecture; process specification |
| Date | 2026-12-23 |
| Companion | `PAGE-REGISTRY.md` (per-page owners), `DECISIONS.md`, `website/shared/DESIGN-SYSTEM.md` (change classes) |

## 1. Principle

Every public page has one accountable owner. Ownership means responsibility for the page's content correctness, tests and proposed changes. It does not mean unilateral authority over the architecture, the visual identity or publication.

- The **architecture owner** keeps the system coherent across pages.
- The **application owner** keeps an application working.
- The **content owner** keeps a research page accurate.
- **MASTER** decides what may exist publicly, under what name and with what rights.

## 2. Decision rights

| Area | Decides | Must consult or approve |
|---|---|---|
| Identity: palette, moon mark, typography, project name | MASTER | Architecture owner |
| Website architecture: sections, shell, URL scheme, naming | Architecture owner (RULER / ERD) | MASTER for any public URL or naming change |
| Shared design-system tokens and components | Architecture owner | Independent QA; MASTER for identity changes |
| Application layout and behaviour | Application owner | Architecture owner for shell integration |
| Research content | Research author / team | MASTER for public release |
| Publication release, restriction or withdrawal | MASTER | Rights/redaction reviewer, research owner |
| Page registry entry | Page owner proposes | Architecture owner reviews |
| Redirect and URL retirement | Architecture owner | MASTER approves; build owner implements |

This extends the ownership table in `website/shared/DESIGN-SYSTEM.md` section 9 to pages; the design system remains authoritative for visual change classes.

## 3. Owner roles

`PAGE-REGISTRY.md` records one of these roles per page:

| Role | Accountable for |
|---|---|
| **MASTER** | Final authority on identity, product scope, rights, public release and deployment |
| **Architecture owner** (RULER / ERD) | This documentation, the shared shell specification, naming and URL conventions |
| **Website maintainers** | Implementing and testing the shared shell and the non-application pages |
| **Asset Viewer team** | The Asset Viewer application and its generated website output |
| **Dialogue Viewer team** | The Dialogue Viewer and the Dialogue Workbench build output |
| **Image Archive maintainer** | The Image Archive page, catalog and hosted media |
| **Research documentation owner** | Research hubs, category pages and research standards |
| **Publications build owner** | The publication validator, renderer, search index and generated pages |
| **Independent reviewer** | Review with no merge authority over the work being reviewed |

Roles, not individuals, are recorded. A role may be filled by a team.

## 4. Change classes for pages

The design-system classes (A identity, B token, C app bridge/layout, D cleanup) still apply to styling. For page-level changes:

| Class | Examples | Approval |
|---|---|---|
| P1 - architectural | New top-level section, URL change, new application, page retirement | Architecture owner + MASTER |
| P2 - structural | New page in an existing section, shell change, new metadata rule | Architecture owner; independent QA for shell |
| P3 - content | Research text, publication metadata, About copy | Content owner; MASTER for publication |
| P4 - maintenance | Typo, link fix, catalog addition | Page owner |

A change can be more than one class; the highest applies.

## 5. Adding a new application or page

1. **Classify first.** Interactive tool or collection -> Explore. Research output, dataset or development tool -> Research (Development Tools for non-public-facing utilities). Project or process -> About.
2. **Register it.** Add an entry to `PAGE-REGISTRY.md` (later `website/pages.json`): URL, title, section, owner, source, status.
3. **Use the shell.** No page-specific header or footer.
4. **Use the design system.** No new palette, no raw colours, no page-level theme.
5. **Add metadata.** Title, description, canonical URL, breadcrumb.
6. **Link it.** From its hub and the footer as appropriate. No orphans.
7. **Test it.** Unit or integration tests, browser test, visual contract, accessibility smoke check, link check.
8. **Review the data.** Any collection needs rights, privacy and game-data review before publication.
9. **Redirect on moves.** Never silently change a public URL.
10. **Keep application logic untouched.** Shell changes must not alter app behaviour; generated pages are rebuilt from source, never hand-edited.
11. **Do not create placeholder pages** for proposed projects without content.

A new top-level section, a new application or any URL change additionally needs MASTER's approval (P1).

## 6. Adding a research category or publication

- Category labels and hub URLs are approved architecture. A new category or a URL change requires MASTER approval, a registry entry, a redirect where applicable and a taxonomy update.
- A publication follows the workflow in `RESEARCH-PUBLICATION-STANDARD.md`. Only MASTER approves public release; restricted material is never registered and never gets a URL.
- A publication's author owns the text; the publications build owner owns the generated page; MASTER owns the release decision.

## 7. Moving, retiring or consolidating a page

- No page moves or disappears silently. The process is in `URL-AND-METADATA-CONVENTIONS.md` section 2.1.
- Consolidating two applications is a new architecture decision, not a maintenance task (D6 keeps the Asset Viewer and Image Archive separate; the Dialogue Viewer and Workbench stay separate).
- A retired URL stays reserved forever.

## 8. Unclear ownership

- Shell and shared conventions default to the architecture owner.
- Application internals default to the team that builds and ships the application.
- Content disputes default to the research documentation owner.
- MASTER decides when owners disagree or a role is vacant.

## 9. Review requirements

| Change | Independent review |
|---|---|
| Shell, navigation, shared components | Yes - independent QA |
| New page or URL change | Yes - architecture review |
| Publication to `published` | Yes - technical/independent review plus MASTER |
| Restricted-material handling | Yes - rights/redaction review plus MASTER |
| Content typo or link fix | No |