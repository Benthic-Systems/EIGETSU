# EIGETSU shared theme

Canonical implementation of the First Light / Last Light design system.
The full specification is in `../DESIGN-SYSTEM.md`.

## Files

| File | Purpose |
|---|---|
| `tokens.css` | Primitive anchors and semantic tokens for both themes plus the neutral studio surfaces. |
| `themes.css` | Resolves `data-eigetsu-theme` and `color-scheme`; no-JS fallback. |
| `components.css` | Shared lunar mark, theme control, focus, skip link and status badge. |
| `theme-boot.js` | Synchronous no-flash boot. Load in `<head>` before the first stylesheet. |
| `theme.js` | ES module: preference storage, System changes, cross-tab sync, control state. |
| `moon.svg` | Shared navigation mark (full moon). |
| `favicon.svg` | Slate-backed favicon. |

## Integration

```html
<head>
  <script src="../shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="../shared/theme/favicon.svg">
  <link rel="stylesheet" href="../shared/theme/tokens.css">
  <link rel="stylesheet" href="../shared/theme/themes.css">
  <link rel="stylesheet" href="../shared/theme/components.css">
  <!-- application styles -->
</head>
<body>
  <div class="eigetsu-theme-control" role="group" aria-label="Colour theme">
    <button type="button" data-eigetsu-theme-value="light" aria-pressed="false">Light</button>
    <button type="button" data-eigetsu-theme-value="dark" aria-pressed="false">Dark</button>
    <button type="button" data-eigetsu-theme-value="system" aria-pressed="true">System</button>
  </div>
  <select class="eigetsu-theme-select" data-eigetsu-theme-select aria-label="Colour theme">
    <option value="light">First Light</option>
    <option value="dark">Last Light</option>
    <option value="system">System theme</option>
  </select>
  <script type="module" src="../shared/theme/theme.js"></script>
</body>
```

The pages live at different depths, so adjust the relative paths:
`./shared/theme/` from `website/index.html`, `../shared/theme/` from
`website/<app>/`.

## Rules

- Components use `--eigetsu-*` semantic tokens only.
- One preference for the whole origin: `localStorage["eigetsu-theme"]`.
- Never reload or reinitialise an application on a theme change.
- Inspection surfaces use the `--eigetsu-studio-*` tokens and never the warm palette.
- The dialogue **Paper** reading preference is separate: `eigetsu-dialogue-reading-theme`.
- A new colour requires a change to `tokens.css` and `../DESIGN-SYSTEM.md`, reviewed under the design-system process.
