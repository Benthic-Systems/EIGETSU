// SPDX-License-Identifier: GPL-3.0-only
// Confirmed public releases, newest first. The separate candidate is never displayed as deployed.
(function (root) {
  "use strict";
  var releases = [
    {
      id: "2026-12-30.1",
      title: "Asset Viewer workspaces, browsing, and website",
      deployedAt: "2026-12-30T05:01:04Z",
      deployedCommit: "6a20533a7aebd039fb082b14ec0c57b0271bf94f",
      highlights: [
        "Browse Game Folder and Catalog in dedicated full-width workspaces while keeping the Asset Library compact.",
        "Generate and review local movie contact sheets inside each movie card.",
        "Find assets with clearer categories, compact lists and more useful catalog actions.",
        "See inferred default mesh visibility for Iori base/DLC and Saber DLC; visual parity still needs verification.",
        "Read clearer asset and website updates, including What's New, Translation Hub, and accessible navigation."
      ],
      categories: [
        { name: "Asset Viewer", notes: [
          { title: "Full-width browsing", text: "Game Folder and Catalog have dedicated workspaces; the Asset Library stays compact." },
          { title: "Movie contact sheets", text: "Generate local frames directly inside each movie's card. If a movie cannot be matched or read safely, the viewer offers a manual fallback." },
          { title: "Cinematic player", text: "Playback controls overlay the video and hide when idle. Model lighting and background controls stay separate." },
          { title: "A Wish captions", text: "A verified connected-folder archive can automatically supply observed English timing; manual selection remains available. Dialogue audio, effects, and music are not matched." },
          { title: "Catalog browsing", text: "Browse identified models and variants, view exact file IDs and local file status, and open selected assets in Preview." },
          { title: "Character previews", text: "Improved eye-overlay blending, background and lighting controls, and viewport appearance; real-model fidelity still needs visual confirmation." },
          { title: "Inferred visibility", text: "Default visibility presets are available for Miyamoto Iori, Iori DLC and Saber DLC when the exact local model matches. These are inferred appearances, not verified in-game defaults." },
          { title: "Favorites", text: "Favorite placement and focus are improved." },
          { title: "Cleaner workspace", text: "A compact welcome screen, clearer indexing progress and Cancel control, denser file lists, resizable Research panel, and Undo for removing session files." },
          { title: "Background controls", text: "Choose background presets or expand custom HEX/RGB colors; lighting stays separate." }
        ] },
        { name: "Image Archive", notes: [
          { title: "Clearer galleries", text: "Visible collection labels and responsive mobile collection controls." }
        ] },
        { name: "Website", notes: [
          { title: "Translation Hub", text: "Open it directly from Explore. Human translation is still pending." },
          { title: "Accessible navigation", text: "Shared navigation is accessible across pages." },
          { title: "Publication journal", text: "Release history distinguishes confirmed publication dates from the build date." },
          { title: "What's New", text: "Major changes are highlighted in the What's New panel." }
        ] }
      ]
    },
    {
      id: "2026-12-28.3",
      title: "Asset Viewer and Image Archive updates",
      deployedAt: "2026-12-29T03:17:19.5800187Z",
      deployedCommit: "05e5697d98b1357fc0a2cf47f827e021e1c12b22",
      highlights: [
        "Find saved Favorites and Recent items, including entries that are no longer available.",
        "Use clearer catalog actions, type filters, and keyboard focus.",
        "Browse media collections with clearer source, verification, and local-only details."
      ],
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
  if (typeof module === "object" && module.exports) module.exports = releases;
  else root.EIGETSU_RELEASES = releases;
})(globalThis);
