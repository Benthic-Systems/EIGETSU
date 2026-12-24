# EIGETSU Research Publication Standard v1.0

| Field | Value |
|---|---|
| Status | Approved policy (D1-D5, 2026-12-23); implemented in Phase C (2026-12-24) |
| Owner | Research documentation owner, under MASTER authority (`PAGE-OWNERSHIP.md`) |
| Applies to | Every research document published under `/research/` |
| Companion | `WEBSITE-ARCHITECTURE.md`, `DECISIONS.md`, `URL-AND-METADATA-CONVENTIONS.md` |

## Executive summary

Research should not go public just because it sits in a folder. Each document that becomes a publication gets a small, checkable record: who wrote it, when, what it is about, how strong the evidence is, whether it is approved for release, and where it lives. Drafts and restricted work never reach the public site. A document can be public while still saying "this part is a hypothesis" - that is the point of separating **publication status** from **evidence classification**.

The system is deliberately small: Markdown and JSON in the repository, a Node build script, static pages, and a JSON search index. No server, no database, no accounts, no external search service.

## 1. Purpose and scope

This standard governs research publications on the EIGETSU website: metadata, status, evidence labels, authoring, storage, rendering, search, revisions, validation, governance, redaction and restricted material.

It does not govern:

- the internal research process itself (see `research/README.md`);
- the application code of the Asset Viewer or Dialogue Viewer;
- the Dialogue Workbench's collection format;
- the hosted dialogue dataset (D5 keeps the synthetic dataset on the public Dialogue Viewer);
- the visual identity (see `website/shared/DESIGN-SYSTEM.md`).

## 2. Terms

- **Publication** - a research document approved for public release, with metadata and a permanent URL.
- **Record** - the `publication.json` metadata file for one publication.
- **Revision** - a dated, versioned change to a publication.
- **Status** - where a record is in the release workflow (draft, under review, published, superseded, restricted).
- **Evidence classification** - how strongly the findings are supported (verified, strongly supported, hypothesis, unknown).
- **Public set** - the records with status `published` or `superseded`.
- **Restricted** - not eligible for public release; never built or indexed.

Status and evidence answer different questions: *may this be public?* and *how much should the reader trust it?* They are never merged or translated into each other.

## 3. Publication model

```
research/publications/<publication-id>/
  publication.json      metadata (this standard)
  index.md              body, restricted Markdown subset
  revisions/            optional frozen revision snapshots
    2026-12-23-v1.0.md
```

Build output:

```
website/research/
  index.html
  <category>/index.html
  publications/index.html
  publications/<publication-id>/index.html
  search-index.json
```

Generated files are committed and checked in CI, matching the existing EIGETSU website pattern (`--check` fails when stale).

## 4. Metadata schema

`publication.json` is JSON (no YAML dependency). Unknown top-level fields are rejected so the schema cannot drift silently.

| Field | Type | Required | Rules |
|---|---|---|---|
| `schemaVersion` | integer | yes | `1` |
| `id` | string | yes | `R-YYYY-NNN`, unique forever, never reused. Example `R-2026-001` |
| `title` | string | yes | 5-120 characters, no game text |
| `abstract` | string | yes | 50-400 characters, plain text, no links |
| `authors` | array | yes | At least one `{name, role?}`; role in `author`, `editor`, `contributor` |
| `team` | string | yes | Responsible team, e.g. `Dialogue Viewer team` |
| `category` | string | yes | Must exist in `research/taxonomy.json` |
| `tags` | array of strings | no | Lowercase kebab-case, max 10, unique |
| `status` | string | yes | `draft`, `under-review`, `published`, `superseded`, `restricted` |
| `evidence` | string | yes | `verified`, `strongly-supported`, `hypothesis`, `unknown` |
| `created` | date | yes | `YYYY-MM-DD` |
| `published` | date | no | Required for `published`/`superseded`; `>= created` |
| `updated` | date | yes | `>= created`; equals the latest revision date |
| `supersededBy` | string | no | Required when status is `superseded`; must be a public ID |
| `related` | array of strings | no | Publication IDs that must exist |
| `references` | array | no | `{title, url?, publicationId?}`; at least one of url/publicationId |
| `keywords` | array of strings | no | Free-text search terms, max 20 |
| `revisions` | array | yes | At least one `{version, date, summary, status?}`; newest first |
| `approval` | object | conditional | Required for public status: `{by, date, reference}`; `by` must be `MASTER` |
| `license` | string | conditional | Required for public status; an SPDX id or `project-default`. `project-default` is not licensing clearance (D4) |
| `redactionReview` | object | conditional | Required when automated lint raises warnings: `{by, date, notes}` |
| `restrictedReason` | string | conditional | Required for `restricted`; one of `permission`, `eula`, `privacy`, `credentials`, `offsets`, `legal`, `evidence`, `other` |
| `sourceRef` | string | no | Pointer for material kept outside the public repository |
| `withdrawn` | object | conditional | Required when a previously public record is withdrawn: `{date, reason, notice}`; the status becomes `restricted` |

Example (illustrative only):

```json
{
  "schemaVersion": 1,
  "id": "R-2026-001",
  "title": "Input and controller experience audit",
  "abstract": "An audit of keyboard, controller and Steam Input behaviour in Fate/Samurai Remnant, with open questions listed explicitly.",
  "authors": [{"name": "EIGETSU Research Team", "role": "author"}],
  "team": "Input and Platform Research",
  "category": "game-data-formats",
  "tags": ["input", "controller", "steam-input"],
  "status": "under-review",
  "evidence": "strongly-supported",
  "created": "2026-12-22",
  "updated": "2026-12-23",
  "related": [],
  "references": [],
  "keywords": ["gamepad", "keyboard", "hotplug"],
  "revisions": [
    {"version": "1.0", "date": "2026-12-23", "summary": "Candidate prepared from the internal report."}
  ],
  "license": "project-default"
}
```

No record is authoritative merely because it is in this form; the record plus MASTER's approval is.

## 5. Status model

### 5.1 Definitions

| Status | Meaning | Public? |
|---|---|---|
| `draft` | Internal candidate being written; not reviewed | **No** |
| `under-review` | Independent or technical review in progress | **No** by default |
| `published` | Approved by MASTER and live | **Yes** |
| `superseded` | Replaced by a newer publication; kept for reference | **Yes** (with banner) |
| `restricted` | Not eligible for public release | **Never** |

`under-review` records are not built or indexed. A public "coming soon" listing is not part of v1. These defaults are MASTER's approved decision D1 (2026-12-23), including searchable superseded records and withdrawal notices.

### 5.2 Transitions

```
draft --(author submits)--> under-review
under-review --(review passes + rights/redaction pass + licensing clearance or interim position + MASTER approval)--> published
under-review --(cannot be released)--> restricted
published --(newer publication replaces it)--> superseded
restricted --(MASTER reopens with new evidence/permission)--> draft
```

- Only MASTER can approve `published` or `restricted`; the approval is recorded in `approval`.
- A published record may be revised in place (section 11) without leaving `published`.
- `superseded` requires `supersededBy` and a banner on the page.
- Status never implies evidence quality, and evidence never implies permission to publish.

### 5.3 Visibility matrix

| Status | Built to website | In search index | Linked in navigation |
|---|---|---|---|
| draft | No | No | No |
| under-review | No | No | No |
| published | Yes | Yes | Yes (category and index) |
| superseded | Yes | Yes, marked superseded | Yes, marked superseded |
| restricted | No | No | No |

The validator asserts the built set is exactly the public set. The one approved exception is a withdrawal notice (5.4): a previously public record that MASTER withdraws keeps its permanent URL as a notice page while its status becomes `restricted`.

### 5.4 Withdrawal notices (D1)

- When MASTER withdraws a publication, set status `restricted` and add `withdrawn: {date, reason, notice}`. The record keeps its `id`, `title`, `authors` and original `published` date.
- The build emits a notice page at the permanent URL containing the title, ID, withdrawal date, a reason category and the approved notice text. It contains no research body, is marked `noindex`, and is absent from the search index.
- The notice is not a publication. The withdrawn text is not restored by the notice.
- A withdrawn record can return to `draft` only with MASTER's explicit approval.

## 6. Evidence classification

| Value | Label | Definition |
|---|---|---|
| `verified` | Verified | Reproduced or confirmed against primary evidence with a documented method |
| `strongly-supported` | Strongly supported | Multiple independent lines of evidence agree; some uncertainty remains |
| `hypothesis` | Hypothesis | Plausible and stated as a possibility; not established |
| `unknown` | Unknown | Not determined; the document records an open question |

Rules:

- `evidence` describes the document's central claims. When claims differ, the abstract must say so and body sections state their own level in text.
- The badge reads **Evidence: <label>**; the status badge reads **Status: <label>**. They use different labels, positions and text, never colour alone.
- A published document may contain hypotheses and unknowns; it must label them, not hide them.
- Evidence never blocks or grants publication by itself; status does.

## 7. Categories and tags

`research/taxonomy.json`:

```json
{
  "schemaVersion": 1,
  "categories": [
    {"id": "computer-graphics", "label": "Computer Graphics", "url": "/research/computer-graphics/", "description": "Rendering, shaders, anti-aliasing, performance."},
    {"id": "dialogue-narrative", "label": "Dialogue and Narrative Research", "url": "/research/dialogue-narrative/", "description": "Dialogue, events, speakers, narrative structure."},
    {"id": "game-data-formats", "label": "Game Data and Formats", "url": "/research/game-data-formats/", "description": "Containers, file formats, engine data."},
    {"id": "community-modding", "label": "Community and Modding", "url": "/research/community-modding/", "description": "Existing mods, policies, compatibility."},
    {"id": "development-tools", "label": "Development Tools", "url": "/research/tools/", "description": "Tooling and QA utilities."}
  ]
}
```

- One category per publication; tags carry the finer detail.
- Tags are lowercase kebab-case and free-form within the pattern; they do not create URLs.
- `id` is a metadata key; `url` is the public hub. Renaming a label changes text only; changing `url` requires a redirect and MASTER approval.
- The visible labels are exact. The `id` slugs are implementation details.

## 8. Authoring format

The body is a restricted Markdown subset rendered by a small in-repo renderer:

- Allowed: ATX headings (`##`-`####`), paragraphs, emphasis/strong, links, ordered and unordered lists, fenced code blocks, blockquotes, tables, horizontal rules, images from local public assets with alt text.
- Not allowed: raw HTML, inline HTML, `<script>`, remote images, `javascript:` or `file:` URLs, embedded iframes, autoplaying media.
- The renderer escapes HTML by default and emits only a fixed element set.
- The body starts at `##`; the page supplies the `h1` and abstract.
- Language spans: Japanese text is marked `lang="ja"`; the renderer supports `[text]{lang=ja}` or an equivalent documented syntax.
- Citations use numbered reference markers `[[1]]` mapping to `references`.

## 9. Page rendering and URL model

Permanent URL: `/research/publications/<lowercase-id>/`, for example `/research/publications/r-2026-001/`.

Page anatomy:

1. Breadcrumb (`Research / <Category> / <Title>`).
2. Publication header: title, ID, status badge, evidence badge, authors, team, category, tags, published and updated dates.
3. Abstract.
4. Table of contents (generated from `##`/`###`).
5. Body.
6. References.
7. Related publications.
8. Revision history (version, date, summary).
9. Citation block: suggested citation, permanent URL, version, "accessed" note, copy button as progressive enhancement.
10. Footer with licensing and non-affiliation.

Superseded pages show a banner linking to the successor. Restricted and non-public records have no URL at all.

## 10. Search and indexing

- The build writes `website/research/search-index.json` containing **only** the public set.
- Indexed fields: `id`, `title`, `abstract`, `keywords`, `tags`, `category`, `authors`, `published`, `updated`, `evidence`, `status`, `url` and normalized section headings. No full body text, no restricted fields, no source paths.
- Search runs client-side on `/research/publications/`: case-insensitive token matching over title/abstract/keywords/tags/headings, ranked title > keywords > abstract > headings. Superseded records remain searchable and are marked superseded (D1).
- Public filters: category, evidence, and status limited to published/superseded.
- Empty queries show the latest publications by date, paginated.
- Search state may live in the URL query string; it is non-canonical and never gates content.
- The validator asserts: index entries equal the public records, no entry contains a non-public ID, and no field blacklisted from the index appears.

## 11. Revision history and citations

- Versions use `MAJOR.MINOR`: MINOR for corrections and clarifications, MAJOR for changed conclusions, evidence level or retractions.
- `revisions` is newest first; each entry has `version`, `date`, `summary` and optionally `status`.
- `updated` equals the latest revision date.
- Optional frozen snapshots live in `revisions/`; Git remains the full record.
- A revision that changes a conclusion must update the abstract if affected.
- Suggested citation:

  `Author. (Year). Title (EIGETSU Research R-YYYY-NNN, Version X.Y). EIGETSU. https://benthic-systems.github.io/EIGETSU/research/publications/<id>/`

- The permanent URL identifies the record; the version identifies the reading. Cite both.

## 12. Validation and build pipeline

Scripts (no external dependencies, Node 24):

| Script | Responsibility |
|---|---|
| `tools/website/lib/publication-schema.mjs` | Field types, enums, patterns, required and conditional rules |
| `tools/website/validate-research.mjs` | Schema plus cross-record and content checks |
| `tools/website/lib/markdown.mjs` | Restricted Markdown renderer |
| `tools/website/build-research.mjs` | Deterministic HTML and search-index generation; `--check` mode |
| `tools/website/lib/search-index.mjs` | Public-only index construction |
| `tools/website/tests/research-*.test.mjs` | Unit and fixture tests |

Validation errors (the build fails):

- Missing or unknown fields, wrong types, invalid enums or dates.
- Duplicate IDs, URLs or slugs; `id` not matching `R-YYYY-NNN`.
- Unknown category, tag pattern violation, duplicate tags.
- `related` or reference IDs that do not exist or are not public.
- Public status without `approval.by === "MASTER"`, `license` or `published` date.
- Public status while licensing clearance is false, unless `approval.reference` records MASTER's interim licensing position. The build keeps one explicit clearance constant (initially false) until the D4 legal review is recorded as complete.
- `superseded` without `supersededBy`; `restricted` without `restrictedReason`.
- Missing body, raw HTML, disallowed link scheme.
- Conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`).
- Absolute local paths (`C:\`, `D:\`, `/Users/`, `file://`), `localhost`, credentials-like patterns.
- Any non-public record appearing in generated output or the search index.
- Stale generated files in `--check` mode.

Warnings (require a recorded `redactionReview`):

- Hexadecimal offsets (`0x...`), IP addresses, email addresses, game build numbers, third-party executable references.

CI: extend the existing website/design-system workflow with `node tools/website/validate-research.mjs`, `node tools/website/build-research.mjs --check` and the research tests. The Pages workflow stays the only deployer.

Determinism: records and index entries are sorted by ID; generated files contain no timestamps other than metadata dates.

## 13. Publication governance workflow

| Step | Action | Responsible | Gate / record |
|---|---|---|---|
| 1 | Research conducted internally | Research team | Internal report, evidence labels |
| 2 | Author prepares a publication candidate | Author | `publication.json` + body, status `draft` |
| 3 | Technical and independent review | Technical reviewer + independent reviewer | Review notes; status `under-review` |
| 4 | Licensing, privacy and redaction review | Rights/redaction reviewer | Checklist; redactions applied; `redactionReview` |
| 5 | MASTER grants publication approval | MASTER | `approval` recorded |
| 6 | Publication becomes publicly accessible | Build owner | Status `published`; build and deploy |
| 7 | Subsequent revisions tracked | Author + reviewer | `revisions`, version bump, re-approval if MAJOR |

Rules:

- A record in Git is **not** authorization to publish. Status plus `approval` is.
- Licensing gate (D4): while licensing is pending legal review, no real record reaches `published` unless MASTER records an interim position in `approval.reference`. `license: project-default` alone is not that approval; the build's clearance constant enforces this.

- **Structured interim-position reference (machine-checkable):** while `LICENSING_CLEARANCE` is `false`, `approval.reference` must be exactly `MASTER-INTERIM-LICENSING:<YYYY-MM-DD>/<MASTER-ID>` (for example `MASTER-INTERIM-LICENSING:2026-12-24/MASTER-D4-001`) paired with `approval.by === "MASTER"`. A free-text mention of an interim position is not accepted. Synthetic demonstration fixtures use the separate, explicitly non-authoritative marker `SYNTHETIC-FIXTURE:ERD-2026-091;interim-licensing-position=pending-MASTER-record` on records clearly labelled synthetic; that marker declares the fixture convention and pending MASTER record rather than claiming MASTER approval. Neither marker changes the D4 licensing decision.
- MASTER can reject, restrict or defer any candidate.
- An approved publication can be withdrawn by MASTER: the status becomes `restricted` and the permanent URL becomes a withdrawal notice (5.4).
- Reviews are recorded in the pull request or review record and linked from `approval.reference`.

## 14. Redaction and restricted material

Must be removed or replaced before any public build:

- Private game extraction details (paths, tool output, hashes tied to private data).
- Personal machine paths, user names, drive letters.
- Credentials, tokens, keys, cookies, session data.
- Executable offsets and restricted technical material, unless MASTER explicitly approves and the research is not EULA-sensitive.
- EULA-sensitive details.
- Unapproved AA prototype findings.

Checklist:

1. Automated lint (paths, credentials, offsets, localhost, conflict markers).
2. Manual read of the diff and the rendered page.
3. Reviewer signs `redactionReview`.
4. MASTER approves the final text.

**Repository visibility caveat (important):** the EIGETSU repository is public. A document committed there is already publicly readable even if the website never links it. Genuinely restricted material must therefore not live in the public repository at all: keep it in private storage outside it (the ERD/EIGETSU-DATA workspace, D2) and record only a non-sensitive pointer (`sourceRef`) plus a public-safe abstract in `publication.json`. No material was moved as part of this documentation.

## 15. AA prototype hold

`research/aa-prototype-implementation-001.md` remains **restricted** pending a documented permission ruling (D3, approved 2026-12-23). It may not be published, quoted in public copy, or surfaced in search. Its status can change only after MASTER records a documented permission decision.

## 16. Roles

- **Author** - prepares the candidate and revisions.
- **Technical reviewer** - checks correctness and reproducibility.
- **Independent reviewer** - a reviewer with no merge authority over the work; reviews independently.
- **Rights/redaction reviewer** - licensing, privacy, EULA, redaction.
- **MASTER** - sole approver of public release and restriction.
- **Build owner** - maintains the scripts, CI and generated output.

Role assignments and the page-level owners are in `PAGE-OWNERSHIP.md`.

## 17. Migration of existing documents

Existing files keep their paths until a publication is created from them. A migration creates a `publication.json`, moves the approved text into the restricted Markdown body, assigns an ID and URL, and leaves the original file unchanged until the publication is approved. No file is moved by this documentation.

## 18. Acceptance criteria

- A sample publication renders from metadata and Markdown with all required elements.
- Validation rejects every error case in section 12 with a clear message.
- Restricted, draft and under-review records produce no output and no index entry.
- Search returns only public records and filters by category and evidence.
- The build is deterministic and `--check` passes in CI.
- No backend, account, tracker or external service is introduced.
- Independent review and MASTER's publication approvals are recorded.
- D1-D5 are reflected: public set only, restricted storage, AA blocked, the licensing gate enforced while legal review is pending, synthetic dataset retained.