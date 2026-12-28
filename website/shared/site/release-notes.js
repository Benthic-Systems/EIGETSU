// SPDX-License-Identifier: GPL-3.0-only
// Public website releases, newest first. Change the ID for a new release.
(function (root) {
  "use strict";
  var releases = [
    {
      id: "2026-12-28.2",
      title: "Asset Viewer catalog and preview refinements",
      notes: [
        "Improved Favorites and Recent search, unavailable items and keyboard focus.",
        "Aligned supported catalog actions with the local file picker and added catalog type filters.",
        "Moved unverified Saber DLC candidates out of the standard catalog list into Research mode and simplified the inspector.",
        "Added adjustable model preview lighting with a reset to the previous default.",
        "Updated Saber M4 visibility to hide source submesh 34 by default. Real-model appearance remains subject to visual verification."
      ]
    },
    {
      id: "2026-12-28.1",
      title: "Asset Viewer 0.2.0 and website updates",
      notes: [
        "Improved cloth previews for models that use larger sets of control points. Iori’s final appearance still needs visual verification.",
        "Updated Saber M4’s default mesh visibility. Visual and tint accuracy still need verification.",
        "Restored automatic and manual texture choices when reopening a saved workspace, including stage selections.",
        "Added local movie bookmarks. Choose, relink or clear a movie yourself, with no automatic game-file or cue matching.",
        "Catalog models can open directly from a connected folder when their SHA-256 is uniquely verified. Ambiguous matches offer a manual fallback.",
        "Refined viewer navigation, inspector layout and library status, including saved index details on small screens.",
        "Added a What’s New panel across the website. Open it from the header to review current and earlier releases."
      ]
    }
  ];
  if (typeof module === "object" && module.exports) module.exports = releases;
  else root.EIGETSU_RELEASES = releases;
})(globalThis);
