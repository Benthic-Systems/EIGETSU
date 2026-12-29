// SPDX-License-Identifier: GPL-3.0-only
// Confirmed public releases, newest first. The separate candidate is never displayed as deployed.
(function (root) {
  "use strict";
  var releases = [
    {
      id: "2026-12-28.3",
      title: "Asset Viewer and Image Archive updates",
      deployedAt: "2026-12-29T03:17:19.5800187Z",
      deployedCommit: "05e5697d98b1357fc0a2cf47f827e021e1c12b22",
      categories: [
        { name: "Asset Viewer", notes: [
          { title: "Find saved items", text: "Search Favorites and Recent, including entries that are no longer available." },
          { title: "Choose catalog items", text: "Use clearer catalog actions, type filters, and keyboard focus." },
          { title: "Separate research candidates", text: "Unverified Saber DLC candidates stay in Research mode." },
          { title: "Adjust preview lighting", text: "Tune model lighting and reset to the previous default." },
          { title: "See mesh visibility", text: "Saber M4 source submesh 34 starts hidden; its real-model appearance still needs visual verification." }
        ] },
        { name: "Image Archive", notes: [
          { title: "Browse media collections", text: "Official Media and In-Game collections have separate filters and optional metadata." },
          { title: "Check media details", text: "Type, verification, source, and credit fields clarify what each entry contains." },
          { title: "Know what is local", text: "Metadata-only and local-only labels are explicit; production Media API access stays disabled by default." }
        ] },
        { name: "Website", notes: [
          { title: "Manual publishing", text: "Production website updates publish only after a manual run from the main branch." }
        ] }
      ]
    },
    {
      id: "2026-12-28.2",
      title: "Catalog and model preview refinements",
      categories: [{ name: "Asset Viewer", notes: [
        { title: "Earlier catalog update", text: "Refined catalog entry points and Research-mode placement." },
        { title: "Earlier preview update", text: "Added model lighting controls and adjusted the default mesh visibility." }
     ] }]
    },
    {
      id: "2026-12-28.1",
      title: "Asset Viewer 0.2.0 and website updates",
      categories: [
        { name: "Asset Viewer", notes: [
          "Improved cloth previews for models that use larger sets of control points. Iori's final appearance still needs visual verification.",
          "Updated Saber M4's default mesh visibility. Visual and tint accuracy still need verification.",
          "Restored automatic and manual texture choices when reopening a saved workspace, including stage selections.",
          "Added local movie bookmarks. Choose, relink or clear a movie yourself, with no automatic game-file or cue matching.",
          "Catalog models can open directly from a connected folder when their SHA-256 is uniquely verified. Ambiguous matches offer a manual fallback.",
          "Refined viewer navigation, inspector layout and library status, including saved index details on small screens."
       ] },
        { name: "Website", notes: [
          "Added a What's New panel across the website. Open it from the header to review current and earlier releases."
       ] }
      ]
    }
  ];
  releases.candidate = {
    id: "2026-12-29.1",
    title: "Viewer workspace and website refinements",
    basedOn: { releaseId: "2026-12-28.3", deployedCommit: "05e5697d98b1357fc0a2cf47f827e021e1c12b22" },
    categories: [
      { name: "Asset Viewer", notes: [
        { title: "Cleaner workspace", text: "Compact header, clearer Library and Inspector controls, and simpler startup." },
        { title: "Separate Research panel", text: "Open and resize Research without losing the Standard inspector." },
        { title: "Viewport appearance", text: "Set a custom background or adjust model lighting directly in the preview." },
        { title: "Remove and Undo", text: "Remove individual session files and restore them without clearing the session." },
        { title: "Open A Wish directly", text: "Open a unique, exact local movie match from the connected game folder. Audio and captions are separate research." },
        { title: "Correct eye transparency", text: "Model eye overlays no longer pick up the viewport background through incorrect blending." },
        { title: "Movie player appearance", text: "Video playback keeps a neutral surface separate from model appearance controls." }
      ] },
      { name: "Image Archive", notes: [
        { title: "Clearer galleries", text: "Visible collection labels and responsive mobile collection controls." }
      ] },
      { name: "Website", notes: [
        { title: "Readable What's New", text: "Broader, categorized release notes highlight major features and show local build or confirmed publication times." }
      ] }
    ]
  };
  if (typeof module === "object" && module.exports) module.exports = releases;
  else root.EIGETSU_RELEASES = releases;
})(globalThis);
