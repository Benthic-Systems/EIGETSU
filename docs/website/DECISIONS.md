# EIGETSU Website Architecture Decisions D1-D10

| Field | Value |
|---|---|
| Status | **Approved by MASTER on 2026-12-23** |
| Institutional record | Edo Research Division decision record, 2026-12-23 entry in `shared-memory/DECISIONS.md`; full specification package `eigetsu-website-architecture-2026-12-23/OUTSTANDING-DECISIONS.md` |
| Applies to | The EIGETSU website architecture and its implementation phases |

## 1. How to read this record

| Class | Meaning |
|---|---|
| **Approved decision** | MASTER has chosen; not reopened without new evidence and a new MASTER record |
| **Technical convention** | A design detail settled by the specification documents (URLs, metadata, components) |
| **Outstanding legal/permission** | Needs a ruling or review outside the project's authority |
| **Future implementation authorization** | Approved in principle, not authorized to start |

Status and evidence are separate in the publication model; the same separation applies here. An approved decision does not mean an implementation is authorized.

## 2. Approved decisions

| ID | Question | Approved decision | Consequence |
|---|---|---|---|
| **D1** | Publication visibility defaults | Adopt the proposed defaults, including **searchable superseded records** and **withdrawal notices** | Draft and under-review are not public; published and superseded are public; restricted is never public; a withdrawn publication leaves a notice at its permanent URL |
| **D2** | Restricted material and redaction | **Move genuinely restricted research to private ERD/EIGETSU-DATA storage.** Require automated redaction checks and manual review | The public repository is no longer treated as a place for confidential material; restricted sources get a public-safe pointer only |
| **D3** | AA prototype publication | **Keep restricted pending documented permission** | No public text, quotes or search entries for the AA prototype until a permission record exists |
| **D4** | Licensing | **Keep pending legal review** | No research record reaches `published` while licensing is pending, unless MASTER approves an interim position; About > Licensing states the pending legal position |
| **D5** | Hosted dialogue dataset | **Retain the synthetic dataset** on the public Dialogue Viewer | `dialogue/demo-api` stays the public source; a real dataset would be a new decision |
| **D6** | Asset Viewer / Image Archive | **Keep separate, permitting cross-linking** | Two tools remain; hub and footer links may connect them; no consolidation |
| **D7** | Story mode | **Keep on hold** | The Story tab stays as-is; no Story redesign or expansion in this migration |
| **D8** | Open pull requests | **Review #105, #114 and #115 individually. No blanket merge authorization** | Each PR needs its own evidence and approval. #115 merged 2026-12-22; #105 and #114 remain open |
| **D9** | Roadmap authority | **Central roadmap is authoritative for cross-project milestones**; project-local roadmaps keep technical detail | About > Roadmap presents the central view and links local detail |
| **D10** | Stale branches and worktrees | **Inventory before deletion or pruning** | The inventory is delivered; nothing was deleted |

## 3. Decision details

- **D1 - Publication visibility.** `published` and `superseded` are the public set; `draft`, `under-review` and `restricted` are never built or indexed. Superseded pages stay searchable with a banner to the successor. Withdrawal removes the body, keeps the permanent URL as a notice with title, ID, withdrawal date and a reason category, and removes the page from the search index. The notice is not a publication and does not restore the withdrawn text.
- **D2 - Restricted storage.** Restricted material moves out of the public repository before it is treated as confidential. A publication record keeps only a public-safe abstract, a `sourceRef` pointer and a `restrictedReason`. Automated lint plus a recorded manual `redactionReview` remain mandatory for anything that could become public.
- **D3 - AA prototype.** It stays `restricted`. This is now a decision, not a pending question; it changes only when a documented permission ruling is recorded.
- **D4 - Licensing.** The publication pipeline may be built and tested with fixtures, but no real record may reach `published` without a license and legal clearance. About > Licensing must say this plainly rather than invent a license.
- **D5 - Hosted dialogue.** The public Dialogue Viewer keeps the synthetic `demo-api` dataset. No game-derived dialogue is published. Changing this would be a new rights-sensitive decision.
- **D6 - Asset Viewer and Image Archive.** They stay separate applications with separate scopes, but may cross-link from Explore, the footer and each other's hubs. No code consolidation is authorized.
- **D7 - Story mode.** Story stays on hold; the existing tab and preliminary outline remain. Final Story design is a separate brief.
- **D8 - Pull requests.** Individual review only. At the date of this record: #115 merged 2026-12-22; #105 (final Reader mode) and #114 (research consolidation, owner approval required) remain open. This record does not authorize merging them.
- **D9 - Roadmap authority.** The central roadmap owns cross-project milestones; tool-local roadmaps keep implementation detail.
- **D10 - Stale branches and worktrees.** The inventory is delivered. Deletion and pruning still need separate authorization.

## 4. Remaining open matters

These are not reopened decisions. Each is the next action an approved decision requires.

| Matter | Why it is still open | Authority needed | Blocks |
|---|---|---|---|
| AA publication permission | D3 keeps it restricted until a documented ruling | MASTER + rights review | AA publication only |
| Licensing and legal wording | D4 requires legal review | MASTER + legal | Research publication (unless an interim position is approved); About > Licensing |
| Implementation authorization | The specification is a plan; only Phase A documentation is authorized | MASTER, phase by phase | Phases B-G |
| PR #105 review | D8 requires individual review | Maintainers | Shared shell work |
| PR #114 review | D8 plus the author's owner-approval requirement | MASTER / owner | Initial research content |
| Branch and worktree cleanup | D10 requires an inventory first | MASTER after review | Nothing |
| Real hosted dialogue dataset | D5 keeps the synthetic dataset | MASTER + rights review | Nothing now |
| Story mode resume | D7 keeps it on hold | MASTER after the Reader work | Viewer roadmap |
| Asset/Image consolidation | D6 keeps them separate | A new decision if ever wanted | Nothing |

## 5. What these decisions do not authorize

- No production website change.
- No restricted-material move.
- No pull-request merge.
- No application rename (the Workbench rename is specified, not performed).
- No URL change.
- No research publication.
- No website deployment.

## 6. Changing a decision

Only MASTER can supersede a decision. A change is a new dated record in this file and in the institutional ERD record; the old decision is kept, marked superseded, never edited away. Affected specification documents are updated in the same change, and implementation still waits for its own authorization.