# Shared website shell

The canonical header, primary navigation, mobile disclosure, breadcrumbs and footer for every EIGETSU page. The rules it implements are in `docs/website/NAVIGATION-AND-SHELL.md`.

| File | Purpose |
|---|---|
| `site-shell.css` | Layout and states for the shell. Consumes semantic `--eigetsu-*` tokens only; it defines no palette. |
| `site-menu.js` | The narrow-screen disclosure and accessible What's New dialog. |
| `release-notes.js` | Confirmed public releases plus a separate publication candidate. |
| `../../tools/website/lib/site-shell.mjs` | Node renderer for the same markup, so pages and prototypes are generated rather than hand-copied. |

## Website releases

Keep confirmed deployments in the top-level array, newest first. Each confirmed entry needs its unique date-based ID, categorized user-facing notes, exact UTC `deployedAt`, and full deployed commit SHA. Never replace those deployment facts with a build or preparation time. Existing entries remain available under Earlier releases.

The optional-by-JavaScript `candidate` property is separate from that array. Give it a newer ordered ID, a short title, complete categorized notes, and `basedOn` values copied from the latest confirmed release. Do not put deployment time or commit fields on a candidate. In an unstamped source preview, What's New labels the candidate as unconfirmed and shows the last confirmed release separately. A deployed artifact displays its stamped current build, without claiming a confirmed success timestamp. Do not label a build or preparation time as a publication time.

After a manual Pages run succeeds, the owner/operator must inspect the successful run and confirm its exact commit and success timestamp. Then promote the candidate to the confirmed release list with those values, move the former current entry into history, and update the next candidate's `basedOn` identity. The workflow cannot know a future success timestamp in advance and does not automatically write deployment metadata back to the repository. Until that follow-up, the current build is labelled with its build time and the last confirmed deployment remains in history. The browser stores the displayed current release ID for once-per-release notices.

Notes may be legacy strings or `{ title, text }` records. Prefer short titles and one plain-language sentence describing the user benefit. The dialog uses text nodes and semantic `<strong>` elements; never put HTML in notes. Keep technical evidence, detailed limitations, and verification records in the relevant repository or GitHub documentation.

For this source-only scaffold, use `EIGETSU_SOURCE_SCAFFOLD=1` to test its available pages. Set `CHROMIUM_PATH` if Chromium is installed elsewhere. Set `EIGETSU_CHANGELOG_EVIDENCE` to a directory to capture screenshots.

The Pages build runner stamps the artifact with the candidate release ID, commit SHA, workflow run, attempt and UTC build time using existing runner environment values. This operation is local and requires no extra network query or token. A stamped artifact displays those candidate notes as the current build, with a **Built** time in the visitor's time zone. The previously confirmed release remains in history. An unstamped local preview clearly labels candidate notes as not confirmed. The build time is not a claim of deployment success. After the actual Pages deployment completes, record its verified success timestamp and commit in the confirmed release history before preparing the next candidate. The static artifact cannot know its own later completion time. No automatic promotion or second deployment is needed just to expose the current candidate notes.
