# Iori portrait page - findings (0xcd9cb3f6\0000035324d0_54a94020.g1t)

**Date:** 2026-12-22 · **Author:** EIGETSU research

## Resource

| Field | Value |
|---|---|
| G1T | `b6e28c40\0xcd9cb3f6\0000035324d0_54a94020.g1t` |
| Textures | 3: t0 2048x2048 BC7 (painted Iori portrait, head/shoulders), t1 1024x512 BC7 (eye region, eyes open), t2 1024x512 BC7 (eye region, eyes closed) |
| Paired texinfo | `000003532430_46662ca5.texinfo` (chapter names only observed: stl_chapter_06_01/06_02 num+title) |
| Name status | The texinfo names are genuine metadata; the page art is a character portrait. Layout-name reuse (already recorded). |

## What the textures are (Verified, decoded and viewed)

- t0 is the base portrait (neutral, eyes open, mouth line).
- t1 and t2 are aligned eye-region overlays: t1 eyes open (highlight state), t2 eyes closed.
- This is the game's expression-layer pattern (base bust + eye/mouth overlays - the same pattern documented for the Saber speech busts in fsr-2d-ui-art), not a standalone illustration.
- It is NOT a duplicate of another catalogued page: the only signature neighbour is a 512x256 unnamed page (weak 24x24 match), and no other page shares the art.

## Iori family

- Iori's speech-bust family is indexed 001 (`stl_eve_speech_001_*`): 136 entries, in `0x6df2ba2a\0000080887c0_ebdbf195.g1t`.
- That G1T failed to decode at t0 in this pass ("Truncated or invalid binary range") - a documented negative, not resolved here.

## Narrative references

- No reference connects the portrait to final-chapter events or a specific ending. The only link is the texinfo name stl_chapter_06_02_* sharing the page - and that name maps to different art in 11 other atlases.
- the project owner's proposal (Entreat the Darkness route / final chapter) stays **Hypothesis**: it rests on the chapter-06 numbering of the co-located names, not on any reference to the portrait.
- Whether the portrait is used, unused or an alternate is **Unknown** - no identifier references the portrait itself.

## Evidence kept

`chapter06-02-bc7-page.png` (t0), `chapter06-02-bc7-numcrop.png` (the named UV region), `iori-portrait-comparison.png` (t0/t1/t2 + bust attempt).


## Update - bust decode resolved (2026-12-22)

- The earlier bust decode failure was NOT a format/data defect: the G1T \`0x6df2ba2a\\0000080887c0_ebdbf195.g1t\` is a clean 5-texture BC7 file (2048x1024 base; 256x64 x2 eye layers; 64x32 x2 mouth layers) and decodes fully in Node and in the browser. The failure came from an absolute Windows path being passed to the browser helper's /payloads route.
- Direct comparison (\`iori-bust-vs-portrait.png\`):
  - The standard bust is a HALF-BODY Iori (teal kimono), 2048x1024, with small eye (256x64) and mouth (64x32) overlays.
  - The recovered portrait is a HEAD-AND-SHOULDERS CLOSE-UP, 2048x2048, with large eye overlays (1024x512, open and closed).
  - They share the character design (hair, teal eyes, palette) and the same expression-layer mechanism, but differ in composition, scale and layer sizes - so the portrait is GENUINELY DISTINCT, not a duplicate of the standard bust (Verified by viewing both).
- Both are finished game artwork. The final-chapter association remains UNCONFIRMED (no reference exists).
- For the Dialogue Viewer team: expression layers are separate G1T textures aligned to the base; animated portrait support in Story Mode can composite base + eye/mouth layers (open/closed at minimum; the mouth layers were not viewed yet).
