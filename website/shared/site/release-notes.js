// SPDX-License-Identifier: GPL-3.0-only
// Confirmed public releases, newest first. The separate candidate is never displayed as deployed.
(function (root) {
  "use strict";
  var releases = [
    {
      "id": "2027-01-02.1",
      "title": "Asset Viewer workspaces, website navigation and Dialogue Reader fixes",
      "deployedAt": "2027-01-02T06:10:18Z",
      "deployedCommit": "dcee1d1137d9e25a0fcb17572a23aa8b56764344",
      "highlights": [
        "Redesigned Asset Viewer workspaces and toolbar menus for clearer Game folder, Catalog, Preview and Compare navigation.",
        "Refreshed the shared landing page, Explore and Research menus, and responsive viewer shell.",
        "Explore the initial Character Atlas with focused relationship graphs, grouped cast navigation and separate main-story endings.",
        "Kept pending Dialogue Reader searches when switching modes and improved local folder discovery and provenance.",
        "Added bounded synthetic diagnostics for metadata provenance and research replay order; game rendering fidelity remains unverified."
      ],
      "categories": [
        {
          "name": "Asset Viewer",
          "notes": [
            {
              "title": "Workspace and menu redesign",
              "text": "A unified toolbar presents Game folder, Catalog, Preview and Compare with clearer active state and responsive options. Full-width browse workspaces and the preview inspector keep their existing local-file, lighting, model appearance and export controls."
            },
            {
              "title": "Navigation and links",
              "text": "Updated viewer navigation and HTML hash/deep-link handling for browse workspaces, inspector modes and deep-linked assets; saved session and remembered folder behavior are preserved."
            },
            {
              "title": "Synthetic diagnostics",
              "text": "Added a bounded, synthetic metadata-provenance diagnostic for local folder scans and expanded synthetic research diagnostics. These are diagnostic evidence only, not verified in-game appearance or rendering parity."
            }
          ]
        },
        {
          "name": "Dialogue Viewer",
          "notes": [
            {
              "title": "Reader search handoff",
              "text": "A typed Reader query is committed before switching to Research so the pending debounce is not lost, and Clear remains scoped to Reader mode."
            },
            {
              "title": "Local folder discovery",
              "text": "Hardened local archive discovery, source lifecycle cancellation and provenance checks; full local archive acceptance and canonical story order remain unverified."
            }
          ]
        },
        {
          "name": "Character Atlas",
          "notes": [
            {
              "title": "Relationship graph",
              "text": "Explore 39 characters with focus-based relationship links, a grouped cast bank, keyboard and touch navigation, and locally linked portraits. Relationship coverage is a first pass and continues to be reviewed."
            },
            {
              "title": "Story context",
              "text": "Select the shared story or one of the three main endings. Full story and DLC spoilers are indicated; spoiler-safe browsing and the Fate/Grand Order collaboration are future work."
            }
          ]
        },
        {
          "name": "Website",
          "notes": [
            {
              "title": "Landing and shared navigation",
              "text": "Refined the landing sections, shared Explore and Research menus, theme boot, and mobile shell across the website and viewer."
            },
            {
              "title": "Verification scope",
              "text": "Changes were checked with synthetic fixtures across desktop and phone layouts. Experimental shader diagnostics and inferred appearances do not imply verified game rendering."
            }
          ]
        }
      ]
    },
    {
      "id": "2027-01-01.1",
      "title": "Model comparison and a redesigned Dialogue Reader",
      "deployedAt": "2027-01-01T00:26:54Z",
      "deployedCommit": "a180d7749c3b160128b35e86d0007e3900f306e3",
      "highlights": [
        "Compare local models side by side with synchronized views, shared scale, and independent mesh and texture choices.",
        "Browse assets on narrow screens with readable filenames and clearer Appearance controls.",
        "Read dialogue in a continuous, book-like layout with compact reading options and a mobile contents drawer.",
        "Explore observed catalogue entries with better local-source handling, scrolling, and reading-position recovery.",
        "Open Explore and Research menus with smoother pointer and keyboard navigation."
      ],
      "categories": [
        {
          "name": "Asset Viewer",
          "notes": [
            {
              "title": "Model comparison",
              "text": "Choose two static models and synchronize their views or use a shared model-space scale. Each pane has independent mesh visibility and texture controls. Real variant texture provenance and exact in-game appearance remain unverified."
            },
            {
              "title": "Responsive browsing",
              "text": "Narrow-screen folder cards provide room for readable file names, metadata, and favorite controls. The type filter and layout controls are grouped."
            },
            {
              "title": "Appearance controls",
              "text": "Visibility presets, model state, and advanced inferred settings have clearer groups; longer explanations remain accessible without obscuring controls. Default appearance remains inferred, not a verified game default."
            }
          ]
        },
        {
          "name": "Dialogue Viewer",
          "notes": [
            {
              "title": "Book-like Reader",
              "text": "Read a continuous column of serif text with adjustable measure and size, compact options, on-demand translations, and a responsive contents drawer."
            },
            {
              "title": "Local catalogue navigation",
              "text": "The viewer can look for the supported archive in a selected local game folder and show observed menu runs with bounded verified anchor references. Full local archive acceptance, complete scene membership, and canonical story order remain unverified."
            },
            {
              "title": "Reading position and accessibility",
              "text": "Improved scrolling, return navigation, stable line links, keyboard focus, and source-selection cancellation. Source nameplates keep their original casing and are explicitly distinguished from verified speakers."
            }
          ]
        },
        {
          "name": "Website",
          "notes": [
            {
              "title": "Smoother navigation",
              "text": "Explore and Research menus stay open across the pointer transition and retain keyboard and touch controls."
            },
            {
              "title": "Verification scope",
              "text": "The comparison, Reader, and responsive layout changes were tested with synthetic fixtures. Experimental shader diagnostics and unfinished native texture research do not imply verified game rendering."
            }
          ]
        }
      ]
    },
    {
      id: "2026-12-31.1",
      title: "Asset Viewer studio controls and Dialogue Viewer nameplates",
      deployedAt: "2026-12-31T06:28:53Z",
      deployedCommit: "375332e97fa9c239a5c50fa45a6a6308161c63a6",
      highlights: [
        "Adjust matte, gloss and a movable point light for clearer artist references.",
        "Browse and reconnect local assets with clearer controls and more useful catalog actions.",
        "Navigate the Inspector and Research evidence with improved keyboard and narrow-layout behavior.",
        "Read localized in-game nameplates in Dialogue Viewer Reader and Research modes."
      ],
      categories: [
        { name: "Asset Viewer", notes: [
          { title: "Studio lighting", text: "Adjust point-light position, color, intensity and range. Matte and gloss controls are optional; the default preview and reset behavior are preserved. These are viewer-only approximations." },
          { title: "Welcome and browsing", text: "Reconnect remembered game folders more clearly, browse identified assets first, and open verified catalog matches with honest fallback actions." },
          { title: "Inspector navigation", text: "Grouped More navigation and improved placement of controls and evidence make technical details easier to reach; narrow layouts and keyboard focus are improved." },
          { title: "Diagnostics", text: "Repeated issues are grouped while retaining occurrence counts, severity, asset identity and session history." },
          { title: "Motion restore safety", text: "Delayed reads from a previous game folder no longer restore its motion into a new folder's session." }
        ] },
        { name: "Dialogue Viewer", notes: [
          { title: "Localized nameplates", text: "Reader and Research display nameplates resolved from local archive tables, with language-specific labels and provenance. Nameplates are not a claim of canonical speaker identity." },
          { title: "Verified references", text: "Nameplates in two prologue scenes were checked against in-game references. Story ordering remains provisional and Story mode is unchanged." }
        ] }
      ]
    },
    {
      id: "2026-12-30.2",
      title: "Asset Viewer browsing and artist controls",
      deployedAt: "2026-12-30T15:30:18Z",
      deployedCommit: "a67d91545f24dfd1071f4e246586e8c0f9e4c66e",
      highlights: [
        "Start from a redesigned welcome screen and browse local assets in a clearer game-folder workspace.",
        "Open matched catalog items, choose a workspace layout, and inspect current-asset and session diagnostics.",
        "Choose from five preview lighting presets and adjust fill, rim and ambient lighting.",
        "Explore five organized Research domains while keeping the viewport accessible.",
        "Read a clearer What's New journal and distinguish build information from confirmed publication."
      ],
      categories: [
        { name: "Asset Viewer", notes: [
          { title: "Local preview onboarding", text: "Choose a game folder, open individual files, or try the sample model from clear entry points; folder settings stay integrated." },
          { title: "Game folder and Catalog", text: "A compact folder status, persistent asset search, identifiable items, and clearer matched-file actions improve browsing." },
          { title: "Workspace layout", text: "Choose Balanced, Viewport or Technical arrangements, reset the layout, and access Help." },
          { title: "Status and diagnostics", text: "Workspace-specific status, current-asset diagnostics and session history make the viewer easier to inspect. Diagnostic count semantics still need refinement." },
          { title: "Preview lighting", text: "Choose Neutral Studio, Three-Point Studio, Warm, Cool or Unlit, or adjust fill, rim and ambient lights. The previous neutral/reset appearance remains intact in the tested scenes. These are preview lights, not verified in-game lighting." },
          { title: "Research navigation", text: "Five domain entry points organize Shaders and effects, Groups and objects, Physics and collision files, Bindings and texture info, and Sound banks." }
        ] },
        { name: "Website", notes: [
          { title: "Release history", text: "What's New distinguishes candidate, published and earlier releases, with readable release summaries and separate build and publication timestamps." }
        ] }
      ]
    },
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
