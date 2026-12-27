# Character acceptance checklist

Use this for [#144](https://github.com/Benthic-Systems/EIGETSU/issues/144).
The merged synthetic checks cover navigation and selection recovery.
Representative real-character appearance still needs an authorized local
review. Keep game data, screenshots, filenames and personal paths private.
Record results as pass, fail, blocked or not checked. Share only permitted,
non-identifying summaries.

## Preparation

- [ ] Record the viewer revision, browser, platform and permitted game build
  privately. Choose a representative character with optional parts, materials
  and a supported skeleton. Use only an authorized local installation.
- [ ] Note whether the model was opened through an indexed folder or as a
  standalone file. Folder evidence may be unavailable for standalone files.

## Visibility and navigation

- [ ] Open the character from the folder. Check that Default is described as
  Inferred when shared parts resolve and the actual game default is Unknown.
  Inspect the base appearance and note any missing body parts or accessories.
- [ ] Select All and confirm every group is accessible. Hide a group, reveal
  one child and verify only that child returns. Compare the visible triangle
  count with the preview.
- [ ] Make a manual selection, switch to Default and then Custom. Confirm the
  exact manual mask returns. Reset should recalculate Default.
- [ ] Navigate to another model and return through Session files. Confirm
  manual edits persist. Reconnect a folder with different shared parts and
  check that inferred state refreshes. Missing or mismatched evidence should
  fall back with an explanation and leave manual controls available.
- [ ] Check Standard and Research navigation, favorites, recent items and
  deep links. Confirm the selected model and camera remain usable.

## Materials, poses and export

- [ ] Inspect representative opaque and transparent materials. Check linked
  diffuse textures, missing-texture notices and manual surface selection.
  Record visible sorting or shading limitations.
- [ ] Load an authorized compatible motion where supported. Play, pause and
  scrub. Check for obvious joint or pose errors and record unsupported cases.
- [ ] Export a static model and reopen it in a compatible local viewer. Compare
  supported geometry and materials. Visibility is preview-only and exports
  include supported geometry regardless of the visibility mask. glTF,
  COLLADA and FBX capture a static pose; OBJ exports raw geometry. Animation
  and native game appearance are outside this check.

## Reopening and resource use

- [ ] Reload and reconnect the folder. Check restored selection, manual
  visibility and texture linking. Verify clear behavior when access is
  revoked or the folder is unavailable.
- [ ] Switch between several models in a large permitted folder. Observe
  responsiveness and memory over repeated switches. Record sustained growth,
  stalls or failures with the browser and approximate folder size.
- [ ] Report remaining failures with minimal private reproduction steps.
  Leave #144 open until the authorized reviewer accepts the real-character
  results. A passing synthetic suite alone cannot complete this checklist.
