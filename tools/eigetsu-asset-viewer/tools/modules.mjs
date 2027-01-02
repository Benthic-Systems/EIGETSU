// SPDX-License-Identifier: GPL-3.0-only
// Single source of truth for the viewer's deployable files.
//
// build.mjs, preview.mjs and the integration/browser tests derive their file
// lists, MIME types and harness assets from here so that adding a viewer module
// is one edit instead of five. app.js keeps its own import/dispatch chain: that
// is behavior, not a list, and is a separate follow-up.
//
// This lives under tools/ instead of src/ because it is build/test metadata:
// app.js never imports it, so it must not be part of the shipped browser
// payload (src/ is deployed verbatim).

const JS = "text/javascript; charset=utf-8";
const HTML = "text/html; charset=utf-8";
const CSS = "text/css; charset=utf-8";
const TEXT = "text/plain; charset=utf-8";

// Deploy order is meaningful: build.mjs copies and archives in this order.
// test is the module's primary unit test, if it has one; tests covering
// several modules live in sharedTests below.
export const modules = [
  {file: "index.html", mime: HTML, browser: true},
  {file: "style.css", mime: CSS, browser: true},
  {file: "build-profile.js", mime: JS, browser: true, test: "public-build.test.mjs"},
  {file: "app.js", mime: JS, browser: true},
  {file: "iori-native-mounts.js", mime: JS, browser: true, test: "iori-native-mounted.test.mjs"},
  {file: "iori-cloth-follow.js", mime: JS, browser: true},
  {file: "file-types.js", mime: JS, browser: true, test: "catalog-previewability.test.mjs"},
  {file: "formats.js", mime: JS, browser: true, test: "formats.test.mjs"},
  {file: "kidsobjdb.js", mime: JS, browser: true, test: "kidsobjdb.test.mjs"},
  {file: "stage-tree.js", mime: JS, browser: true, test: "stage-tree.test.mjs"},
  {file: "stage-placement.js", mime: JS, browser: true, test: "stage-placement.test.mjs"},
  {file: "stage-bossroom.js", mime: JS, browser: true, test: "stage-bossroom.test.mjs"},
  {file: "materials.js", mime: JS, browser: true, test: "materials.test.mjs"},
  {file: "sampler-policy.js", mime: JS, browser: true, test: "sampler-policy.test.mjs"},
  {file: "mesh-groups.js", mime: JS, browser: true, test: "mesh-groups.test.mjs"},
  {file: "model-state.js", mime: JS, browser: true, test: "model-state.test.mjs"},
  {file: "iori-mounting-core.js", mime: JS, browser: true, test: "iori-mounting-core.test.mjs"},
  {file: "iori-scene-groups.js", mime: JS, browser: true, test: "iori-scene-groups.test.mjs"},
  {file: "iori-approved-import.js", mime: JS, browser: true},
  {file: "iori-charm.js", mime: JS, browser: true, test: "iori-charm.test.mjs"},
  {file: "iori-charm-host.js", mime: JS, browser: true, test: "iori-charm-host.test.mjs"},
  {file: "iori-charm-sidecar.js", mime: JS, browser: true, test: "iori-charm-sidecar.test.mjs"},
  {file: "coherent-preset.js", mime: JS, browser: true, test: "coherent-preset.test.mjs"},
  {file: "mesh-group-store.js", mime: JS, browser: true},
  {file: "autolink.js", mime: JS, browser: true, test: "autolink.test.mjs"},
  {file: "ramp.js", mime: JS, browser: true, test: "ramp.test.mjs"},
  {file: "texture-slices.js", mime: JS, browser: true, test: "texture-slices.test.mjs"},
  {file: "texture-cache.js", mime: JS, browser: true, test: "texture-cache.test.mjs"},
  {file: "iori-appearance-renderer.js", mime: JS, browser: true},
  {file: "iori-appearance-ui.js", mime: JS, browser: true, test: "iori-appearance-integration.test.mjs"},
  {file: "iori-mounting-autolink.js", mime: JS, browser: true, test: "iori-mounting-autolink.test.mjs"},
  {file: "iori-private-review-presets.js", mime: JS, browser: true},
  {file: "iori-private-bundle.js", mime: JS, browser: true, test: "iori-private-bundle.test.mjs"},
  {file: "iori-appearance-source.js", mime: JS, browser: true},
  {file: "iori-appearance.js", mime: JS, browser: true, test: "iori-appearance.test.mjs"},
  {file: "inflight.js", mime: JS, browser: true, test: "inflight.test.mjs"},
  {file: "speculation.js", mime: JS, browser: true, test: "speculation.test.mjs"},
  {file: "joints.js", mime: JS, browser: true, test: "joints.test.mjs"},
  {file: "motion.js", mime: JS, browser: true, test: "motion-blend.test.mjs"},
  {file: "g2a.js", mime: JS, browser: true, test: "g2a.test.mjs"},
  {file: "g1a.js", mime: JS, browser: true, test: "g1a.test.mjs"},
  {file: "g1co.js", mime: JS, browser: true, test: "g1co.test.mjs"},
  {file: "coll.js", mime: JS, browser: true, test: "coll.test.mjs"},
  {file: "nuno.js", mime: JS, browser: true, test: "nuno.test.mjs"},
  {file: "cloth-sim.js", mime: JS, browser: true, test: "cloth-sim.test.mjs"},
  {file: "cloth-anchor.js", mime: JS, browser: true, test: "cloth-anchor.test.mjs"},
  {file: "cloth-reconstruct.js", mime: JS, browser: true, test: "cloth-reconstruct.test.mjs"},
  {file: "ktsr.js", mime: JS, browser: true, test: "ktsr.test.mjs"},
  {file: "movie-link-ui.js", mime: JS, browser: true},
  {file: "movie-links.js", mime: JS, browser: true, test: "movie-links.test.mjs"},
  {file: "movie.js", mime: JS, browser: true, test: "movie.test.mjs"},
  {file: "movie-contact-sheets.js", mime: JS, browser: true, test: "movie-contact-sheets.test.mjs"},
  {file: "local-cinema.js", mime: JS, browser: true, test: "local-cinema.test.mjs"},
  {file: "dialogue-arch-core.js", mime: JS, browser: true},
  {file: "wish-captions.js", mime: JS, browser: true, test: "local-cinema.test.mjs"},
  {file: "wish-caption-manifest.js", mime: JS, browser: true},
  {file: "wish-caption-worker.js", mime: JS, browser: true},
  {file: "dxbc.js", mime: JS, browser: true, test: "dxbc.test.mjs"},
  {file: "dxbc-glsl.js", mime: JS, browser: true, test: "dxbc-glsl.test.mjs"},
  {file: "wasm-service.js", mime: JS, browser: true, test: "wasm-service.test.mjs"},
  {file: "wasm-config.js", mime: JS, browser: true},
  {file: "wasm-host.js", mime: JS, browser: true, test: "wasm-host.test.mjs"},
  {file: "wasm-worker.js", mime: JS, browser: true},
  {file: "g1s.js", mime: JS, browser: true, test: "g1s.test.mjs"},
  {file: "texinfo.js", mime: JS, browser: true, test: "texinfo.test.mjs"},
  {file: "g1e.js", mime: JS, browser: true, test: "g1e.test.mjs"},
  {file: "efpl.js", mime: JS, browser: true, test: "efpl.test.mjs"},
  {file: "grp.js", mime: JS, browser: true, test: "grp.test.mjs"},
  {file: "sid.js", mime: JS, browser: true, test: "sid.test.mjs"},
  {file: "swg.js", mime: JS, browser: true, test: "swg.test.mjs"},
  {file: "g1em.js", mime: JS, browser: true, test: "g1em.test.mjs"},
  {file: "rigbin.js", mime: JS, browser: true, test: "rigbin.test.mjs"},
  {file: "kidsdb.js", mime: JS, browser: true, test: "kidsdb.test.mjs"},
  {file: "ktf2.js", mime: JS, browser: true, test: "ktf2.test.mjs"},
  {file: "oneoffs.js", mime: JS, browser: true, test: "oneoffs.test.mjs"},
  {file: "kts.js", mime: JS, browser: true, test: "kts.test.mjs"},
  {file: "mtl.js", mime: JS, browser: true, test: "mtl.test.mjs"},
  {file: "motion-discovery.js", mime: JS, browser: true, test: "motion-discovery.test.mjs"},
  {file: "provoking.js", mime: JS, browser: true, test: "provoking.test.mjs"},
  {file: "input-layout.js", mime: JS, browser: true, test: "input-layout.test.mjs"},
  {file: "renderer.js", mime: JS, browser: true, test: "renderer.test.mjs"},
  {file: "compare.js", mime: JS, browser: true, test: "compare.test.mjs"},
  {file: "compare-texture-slots.js", mime: JS, browser: true, test: "compare-texture-slots.test.mjs"},
  {file: "compare-visibility.js", mime: JS, browser: true, test: "compare-visibility.test.mjs"},
  {file: "explore-camera.js", mime: JS, browser: true, test: "explore-camera.test.mjs"},
  {file: "skeleton.js", mime: JS, browser: true, test: "skeleton.test.mjs"},
  {file: "demo.js", mime: JS, browser: true, test: "demo-discovery.test.mjs"},
  {file: "obj.js", mime: JS, browser: true, test: "obj.test.mjs"},
  {file: "export-gltf.js", mime: JS, browser: true, test: "gltf.test.mjs"},
  {file: "export-dae.js", mime: JS, browser: true, test: "dae.test.mjs"},
  {file: "export-fbx.js", mime: JS, browser: true, test: "fbx.test.mjs"},
  {file: "png.js", mime: JS, browser: true},
  {file: "catalog.js", mime: JS, browser: true, test: "catalog.test.mjs"},
  {file: "catalog-open.js", mime: JS, browser: true, test: "catalog-open.test.mjs"},
  {file: "catalog-movie-match.js", mime: JS, browser: true, test: "catalog-movie-match.test.mjs"},
  {file: "catalog-inventory.js", mime: JS, browser: true, test: "catalog-inventory.test.mjs"},
  {file: "model-labels.js", mime: JS, browser: true, test: "model-labels.test.mjs"},
  {file: "fdata.js", mime: JS, browser: true, test: "fdata.test.mjs"},
  {file: "fdata-worker.js", mime: JS, browser: true, test: "fdata-worker.test.mjs"},
  {file: "folder-store.js", mime: JS, browser: true, test: "folder-store.test.mjs"},
  {file: "library-query.js", mime: JS, browser: true, test: "library-query.test.mjs"},
  {file: "favorites-recent.js", mime: JS, browser: true, test: "favorites-recent.test.mjs"},
  {file: "texture-thumbnails.js", mime: JS, browser: true, test: "texture-thumbnails.test.mjs"},
  {file: "FData-GPL-3.0.txt", mime: TEXT, browser: false},
  {file: "third-party-notices.txt", mime: TEXT, browser: false},
  {file: "g1mx.js", mime: JS, browser: true, test: "g1mx.test.mjs"},
  {file: "g1p.js", mime: JS, browser: true, test: "g1p.test.mjs"},
  {file: "g1cox.js", mime: JS, browser: true, test: "g1cox.test.mjs"},
  {file: "kscl.js", mime: JS, browser: true, test: "kscl.test.mjs"},
  {file: "kscl-layout.js", mime: JS, browser: true, test: "kscl-layout.test.mjs"}
];

// Tests that span several modules, tooling or the whole viewer.
export const sharedTests = [
  "iori-private-gpu-budget.test.mjs", "iori-local-pose-responder.test.mjs",
  "preview-light.test.mjs",
  "compare.browser.mjs",
  "compare-texture-binding.browser.mjs",
  "compare-visibility-controller.test.mjs",
  "studio-shell.browser.mjs",
  "public-build.browser.mjs",
  "catalog-partial-folder.browser.mjs",
  "renderer-studio-scene.test.mjs",
  "iori-review-candidate.test.mjs",
  "iori-mount-autolink-acceptance.test.mjs",
  "stage-overlay-contrast.test.mjs",
  "preview-lighting.browser.mjs",
  "matte-preview.browser.mjs",
  "point-light.browser.mjs",
  "diagnostics-history.browser.mjs",
  "state-integrity-r6.browser.mjs",
  "welcome-hierarchy.browser.mjs",
  "workspace-modes.browser.mjs",
  "metadata-provenance.test.mjs",
  "metadata-admission.test.mjs",
  "inspector-layout-round6.browser.mjs",
  "more-nav-p0.browser.mjs",
  "inspector-p0-keyboard-visibility.browser.mjs",
  "inspector-p0-regressions.test.mjs",
  "research-tables.browser.mjs",
  "status-bar-259.browser.mjs",
  "timeline-layout-281.browser.mjs",
  "folder-layout-20261229.browser.mjs",
  "folder-disclosure-focus.browser.mjs",
  "saved-catalog-regressions.browser.mjs",
  "category-filter.browser.mjs",
  "catalog-resolution.browser.mjs",
  "catalog-verify-action-p1.browser.mjs",
  "catalog-ui-source.test.mjs",
  "ux-168-173-source.test.mjs",
  "ux-p1-onboarding-library-catalog.test.mjs",
  "ux-249-250-source.test.mjs",
  "ux-219-222-source.test.mjs",
  "ux-259-status-bar-source.test.mjs",
  "catalog-inventory-limits.test.mjs",
  "sampler-policy-app.test.mjs",
  "breakables-app.test.mjs",
  "unviewed-app.test.mjs",
  "cloth-app.test.mjs",
  "cloth-collision.test.mjs",
  "movie-app.test.mjs",
  "movie-contact-sheets.test.mjs",
  "movie-contact-sheets.browser.mjs",
  "wish-caption-autolink.test.mjs",
  "sid-app.test.mjs",
  "kidsobjdb-app.test.mjs",
  "motion-bind-fit.test.mjs",
  "skin-1w2j.test.mjs",
  "g1mm-bind.test.mjs",
  "modules.test.mjs",
  "catalog-focus.browser.mjs",
  "catalog-research-focus-264.browser.mjs",
  "catalog-mobile-navigation.browser.mjs",
  "catalog-split-layout.browser.mjs",
  "folder-workspace-220.browser.mjs",
  "preview-controls-223-224.test.mjs",
  "full-width-browse.browser.mjs",
  "inspector-responsive.browser.mjs",
  "responsive-205-208.browser.mjs",
  "library-session-remove.browser.mjs",
  "session-layout.test.mjs",
  "session-layout.browser.mjs",
  "session-remove-accounting.browser.mjs",
  "session-thumbnail-invalidation.browser.mjs",
  "motion-discovery-authority.browser.mjs",
  "motion-folder-switch-211.browser.mjs",
  "session-restore-race.browser.mjs",
  "phase4-modes.browser.mjs",
  "provoking.browser.mjs",
  "input-layout.browser.mjs",
  "dxbc-glsl.browser.mjs",
  "dxbc-ps.test.mjs",
  "dxbc-ps.browser.mjs",
  "dxbc-lowering.browser.mjs",
  "dxbc-lowering.test.mjs",
  "bitfield-reference.mjs",
  "movie.browser.mjs",
  "local-cinema.browser.mjs",
  "wish-caption-worker.browser.mjs",
  "movie-links.browser.mjs",
  "cloth-indices.test.mjs",
  "cloth-indices.browser.mjs",
  "cloth-mesh.browser.mjs",
  "coherent-preset.browser.mjs",
  "coherent-iori-46.browser.mjs",
  "reference-appearance.browser.mjs",
  "character-visibility.browser.mjs",
  "object-index-race.test.mjs",
  "stage-bossroom.browser.mjs",
  "explore-camera.browser.mjs",
  "explore-camera-defects.test.mjs",
  "dxbc-fixtures.mjs",
  "binding-audit.test.mjs",
  "binding-audit-fixtures.mjs",
  "binding-audit-compiler.test.mjs",
  "fixtures.mjs",
  "archer-4d-gap1.browser.mjs",
  "archer-4d-gap2.browser.mjs",
  "archer-4d-gap3.browser.mjs",
  "archer-4d-favorites-ui.browser.mjs",
  "archer-4e-deep-links.browser.mjs",
  "navigation-regressions.browser.mjs",
  "explore-nav-ux.browser.mjs",
  "visual-refinements.browser.mjs",
  "texture-decode.test.mjs",
  "texture-decode-oracle.mjs",
  "bc7-decode-oracle.mjs",
  "skin-fallback.test.mjs",
  "export-integration.test.mjs",
  "privacy.test.mjs",
  "source-archive.test.mjs",
  "wasm-service.browser.mjs",
  "wasm-translated-render.browser.mjs",
  "website.integration.mjs"
];

// Source files deliberately kept out of the viewer registry, with the reason.
// Every src/ entry must be registered above or listed here; the registry test
// fails otherwise so a forgotten module is a test failure, not a runtime 404.
export const excluded = [
  {file: "binding-audit.js", reason: "Offline DXBC binding diagnostic; no viewer module imports it"}
];

// Shared website theme files linked by the viewer page. They live outside
// src/ but are part of the viewer's complete source, so the GPL archive
// includes them under shared/theme/.
export const sharedTheme = [
  "tokens.css",
  "themes.css",
  "components.css",
  "theme-boot.js",
  "theme.js",
  "moon.svg",
  "favicon.svg"
];

// Shared website shell files linked by the merged app header. They are part
// of the complete GPL source archive alongside shared/theme/.
export const sharedShell = [
  "site-shell.css",
  "site-menu.js",
  "release-notes.js"
];

// Fonts are shared with the website and live outside src/.
export const fonts = [
  {file: "CormorantGaramond-Regular.ttf", mime: "font/ttf", browser: true},
  {file: "CormorantGaramond-Bold.ttf", mime: "font/ttf", browser: true},
  {file: "Inter-Regular.ttf", mime: "font/ttf", browser: true},
  {file: "Inter-Bold.ttf", mime: "font/ttf", browser: true},
  {file: "OFL-Cormorant-Garamond.txt", mime: TEXT, browser: false},
  {file: "OFL-Inter.txt", mime: TEXT, browser: false}
];

// Build outputs that are not source modules but are served by preview.mjs.
export const generatedOutputs = [
  {file: "LICENSE.txt", mime: TEXT},
  {file: "eigetsu-source.zip", mime: "application/zip"}
];

// Files at the viewer root that go into the GPL source archive.
export const sourceRoots = [
  "LICENSE",
  "README.md",
  "IORI-APPEARANCE.md",
  "iori-charm.md",
  "package.json",
  "build.mjs",
  "preview.mjs",
  "source-archive.mjs",
  "tools/build-catalog.mjs",
  "tools/browser-harness.mjs",
  "tools/iori-review-candidate.mjs",
  "tools/iori-review-candidate.md",
  "tools/model-sheet.mjs",
  "tools/metadata-admission.mjs",
  "tools/metadata-admission.md",
  "tools/metadata-provenance-cli.mjs",
  "tools/metadata-provenance.mjs",
  "tools/scan-metadata-provenance.mjs",
  "tools/modules.mjs"
];

// The hosted viewer is built from the same source with a public build profile
// and without the source-only Studio workspace markup. The source archive
// keeps the source module and markup so standalone builds stay reviewable.
export const publicBuildProfile = `// SPDX-License-Identifier: GPL-3.0-only
// Hosted public build: the source-only Studio review workspace is excluded.
export const PUBLIC_BUILD = true;
`;

function removeRequiredBlock(html, pattern, label) {
  const match = pattern.exec(html);
  if (!match) throw new Error("Public viewer build could not locate " + label);
  return html.slice(0, match.index) + html.slice(match.index + match[0].length);
}

export function publicViewerHtml(source) {
  let html = String(source);
  html = removeRequiredBlock(html, /^[ \t]*<section id="iori-native-panel"[\s\S]*?<\/section>\n/m, "the private native-pose panel");
  html = removeRequiredBlock(html, /^[ \t]*<symbol id="i-studio"[\s\S]*?<\/symbol>\n/m, "the Studio icon");
  html = removeRequiredBlock(html, /^[ \t]*<button id="studio-toggle"[\s\S]*?<\/button>\n/m, "the Studio toolbar control");
  html = removeRequiredBlock(html, /^[ \t]*<section id="studio-panel"[\s\S]*?^[ \t]*<\/section>\n(?=[ \t]*<\/div>\n[ \t]*<section id="folder-panel")/m, "the Studio workspace");
  for (const id of ["studio-toggle", "studio-panel", "studio-title", "i-studio", "iori-native-panel", "native-iori-frame"]) {
    if (html.includes('id="' + id + '"')) throw new Error("Public viewer build still contains Studio control " + id);
  }
  return html;
}

// Derived views: consumers use these instead of keeping their own copies.
export const viewerFiles = modules.map(module => module.file);
export const fontFiles = fonts.map(font => font.file);
export const viewerTests = [...new Set([
  ...modules.map(module => module.test).filter(Boolean),
  ...sharedTests
])];
// Corpus-dependent tests stay in the repository. The public source download
// contains only tests that can run without local game files or private paths.
// The binding-audit tests stay too because the excluded module is not shipped.
const repositoryOnlyTests = new Set([
  "kidsobjdb.test.mjs", "stage-tree.test.mjs", "stage-placement.test.mjs",
  "stage-bossroom.test.mjs", "model-state.test.mjs", "coherent-preset.test.mjs",
  "g1a.test.mjs", "dxbc-glsl.test.mjs", "wasm-service.test.mjs", "efpl.test.mjs",
  "skin-1w2j.test.mjs", "g1mm-bind.test.mjs", "input-layout.browser.mjs",
  "dxbc-glsl.browser.mjs", "coherent-iori-46.browser.mjs", "stage-bossroom.browser.mjs",
  "explore-camera-defects.test.mjs", "wasm-translated-render.browser.mjs",
  "modules.test.mjs", "website.integration.mjs", "explore-nav-ux.browser.mjs",
  "binding-audit.test.mjs", "binding-audit-fixtures.mjs", "binding-audit-compiler.test.mjs",
  // Private review-candidate material stays out of the public source archive.
  "iori-private-bundle.test.mjs", "iori-private-gpu-budget.test.mjs", "iori-local-pose-responder.test.mjs"
]);
export const sourceArchiveTests = viewerTests.filter(name => !repositoryOnlyTests.has(name));
const sharedThemeMime = {css: CSS, js: JS, svg: "image/svg+xml"};
export const previewTypes = new Map([
  ...modules.map(({file, mime}) => [file, mime]),
  ...generatedOutputs.map(({file, mime}) => [file, mime]),
  ...fonts.map(({file, mime}) => ["fonts/" + file, mime]),
  ...sharedTheme.map(file => ["shared/theme/" + file, sharedThemeMime[file.split(".").pop()]]),
  ...sharedShell.map(file => ["shared/site/" + file, sharedThemeMime[file.split(".").pop()]])
]);
export const browserAssets = new Map([
  ...modules.filter(module => module.browser).map(({file, mime}) => [file, mime]),
  ...fonts.filter(font => font.browser).map(({file, mime}) => ["fonts/" + file, mime]),
  ...sharedTheme.map(file => ["shared/theme/" + file, sharedThemeMime[file.split(".").pop()]]),
  ...sharedShell.map(file => ["shared/site/" + file, sharedThemeMime[file.split(".").pop()]])
]);
