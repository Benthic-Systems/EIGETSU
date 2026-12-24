# EIGETSU URL and Metadata Conventions

| Field | Value |
|---|---|
| Status | Approved architecture; implemented on the four Explore pages (Phase D); phased rollout continues |
| Date | 2026-12-23 |
| Companion | `PAGE-REGISTRY.md`, `NAVIGATION-AND-SHELL.md`, `RESEARCH-PUBLICATION-STANDARD.md` |

## 1. URL rules

- Lowercase ASCII, words separated by hyphens. No underscores, spaces or dates in content URLs.
- Content pages use directory URLs ending in `/` (`/research/computer-graphics/`) and resolve to `index.html`.
- `.html` URLs are legacy only. The sole remaining legacy content URL is the `/dialogue/archive.html` redirect. `/404.html` is the GitHub Pages not-found convention, not a content URL.
- Publication URLs are permanent and use the immutable publication ID: `/research/publications/r-2026-001/`. The title is displayed on the page; the slug is not part of the permanent URL.
- Query parameters may carry ephemeral UI state (search terms, filters) but never select content. Canonical URLs omit them.
- A public URL is never reused for different content, even after the page is retired.
- Every internal link is relative to the page, or generated from the site base path at build time. The production domain never appears in page markup except in canonical and Open Graph metadata.
- One canonical form per page: the trailing-slash directory URL. Pages are never linked through `index.html`.

## 2. Redirect policy

GitHub Pages serves static files and has no server-side redirects, so a move leaves a stub behind:

- Keep a static redirect stub at the old URL containing a canonical link to the target, `<meta name="robots" content="noindex, follow">`, `<meta http-equiv="refresh" content="0; url=...">` and a visible link.
- Maintain `website/_redirects.json` as the registry:

```json
{
  "from": "/dialogue/archive.html",
  "to": "/research/tools/dialogue-workbench/",
  "reason": "Approved move from a legacy page to Research > Development Tools; product renamed Dialogue Workbench.",
  "since": "2026-12-23",
  "reviewAfter": "never",
  "permanent": true
}
```

- A test resolves every registry entry against the built site and asserts that the target exists and the stub is correct.
- Redirects are never removed without MASTER approval. The Workbench redirect is permanent.
- Redirects point to public pages only. A redirect never exposes a restricted record.
- Chains are not allowed: every entry points directly to the final target.

### 2.1 Moving a page

1. Get the architecture change approved (`PAGE-OWNERSHIP.md`).
2. Add the redirect registry entry.
3. Create the redirect stub at the old URL.
4. Update every internal link, the footer or hub where relevant.
5. Update `PAGE-REGISTRY.md` and `SITEMAP.md`.
6. Add or update the redirect test.
7. Keep the old URL as a stub forever.

### 2.2 Redirect stub example

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Dialogue Workbench has moved · EIGETSU</title>
  <link rel="canonical" href="https://benthic-systems.github.io/EIGETSU/research/tools/dialogue-workbench/">
  <meta name="robots" content="noindex, follow">
  <meta http-equiv="refresh" content="0; url=../../research/tools/dialogue-workbench/">
</head>
<body>
  <p>This page has moved to the <a href="../../research/tools/dialogue-workbench/">Dialogue Workbench</a>.</p>
</body>
</html>
```

The relative target must resolve correctly from the old path; a test loads the stub and asserts the target exists.

## 3. Title templates

| Page type | Template | Example |
|---|---|---|
| Home | `EIGETSU · Fate/Samurai Remnant Ecosystem` | same |
| Section hub | `<Section> · EIGETSU` | `Research · EIGETSU` |
| Tool | `<Tool> · EIGETSU` | `Asset Viewer · EIGETSU` |
| Research category | `<Category> · EIGETSU Research` | `Computer Graphics · EIGETSU Research` |
| Publication | `<Short title> · EIGETSU Research` | `Input and controller audit · EIGETSU Research` |
| About | `About · EIGETSU` | same |
| 404 | `Page not found · EIGETSU` | same |

Rules: one separator style (`·`), no duplicated "EIGETSU", product names in title case, and roughly 60 characters or fewer where possible.

## 4. Required metadata

Every public page includes:

```html
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>...</title>
<meta name="description" content="...">           <!-- unique, 50-160 characters -->
<link rel="canonical" href="https://benthic-systems.github.io/EIGETSU/...">
<meta property="og:title" content="...">
<meta property="og:description" content="...">
<meta property="og:type" content="website">
<meta property="og:url" content="https://benthic-systems.github.io/EIGETSU/...">
<meta name="theme-color" content="...">            <!-- kept in sync by theme.js -->
```

- `<html lang="en">`; Japanese text carries `lang="ja"`.
- Canonical and `og:url` are the only place absolute production URLs are required. They are generated from the site base at build time; internal links stay relative.
- `theme-color` starts at the resolved theme's canvas value and is updated by `theme.js` when the theme changes.
- No tracking scripts, third-party embeds or remote fonts.
- Descriptions are unique per page, plain text, and contain no game text.

## 5. Indexing, robots and the public set

- Public pages are indexable by default and are listed in the generated `sitemap.xml`.
- `robots.txt` is crawler etiquette, never access control. Non-public material must not exist at a public URL at all (D1, D2); no restricted record is protected by a robots rule.
- Redirect stubs use `noindex, follow`.
- The 404 page uses `noindex`.
- Superseded publications stay indexable and are marked superseded with a banner to the successor (D1).
- A withdrawn publication's notice page is `noindex` and is absent from the search index (D1).
- `sitemap.xml` is generated from the public page set only and never lists a redirect stub or a non-public record.

## 6. Publication metadata

Publication pages follow `RESEARCH-PUBLICATION-STANDARD.md` for their header, badges, abstract, body, references, revisions and citation block. The metadata in section 4 still applies to them.

## 7. Validation

The following checks are required in the build phase that introduces them:

- Link check: every internal link and redirect target resolves.
- Metadata check: title, description, canonical and Open Graph tags present and unique.
- Redirect registry check: every entry has a correct stub and an existing target.
- Sitemap check: sitemap pages equal the public registry set.
- Leak check: no non-public ID, restricted path or private path appears in any generated page, the sitemap or the search index.