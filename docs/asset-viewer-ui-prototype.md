# Asset Viewer first-use prototype

## Scope

The prototype keeps the existing library, preview, inspector and local file
handling. It improves the starting screen and the phone reading order.
It uses the existing First Light and Last Light theme variables.

## Findings and changes

| Problem | Change or next step |
| --- | --- |
| The first screen asks users to understand the folder browser before they know the workflow. | Show Open, Browse and Preview steps next to the source controls. Keep the sample available without folder access. |
| On phones the library, source pane and timeline compete for a small viewport. | Put the source pane first while browsing the folder, scroll the workspace as one surface, and omit the irrelevant timeline in folder and catalog views. |
| Library selection is easy to lose among several views. | Strengthen the selected row marker and keep the existing view controls and search. A future pass can test grouping favorites and recent items. |
| Preview and inspection controls compete with technical information. | Keep the preview and existing controls, clarify the Standard/Research choice, and retain the existing raw-field disclosures. A future pass can evaluate contextual inspector tabs with users. |

## First-use check

1. Choose a local folder or try the procedural sample.
2. Browse or search the library and select an asset.
3. Open Meshes & materials to inspect appearance. Play a motion when one is available.
4. Switch to Research for raw records and return to Standard.

On a phone, use the preview shortcut or select a result, then open the inspector
from the preview. The automated navigation test exercises the sample path at
1920 × 1080 and 390 × 844 using pointer events. The procedural sample has no
motion, so it does not demonstrate animation playback.

## Character appearance

The existing shared-folder render-parts inference selects an inferred default
when its chain resolves. The actual game initialization is unknown. Without
the necessary records the viewer falls back to All with an explanation.
Manual selections and the existing Default, All, Custom and Reset controls remain
available. No Saber-specific submesh mapping is asserted here. A verified
identity and matching local records are needed to validate that appearance.
