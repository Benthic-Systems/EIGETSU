# Recommended mapping schema for the EIGETSU Dialogue Viewer

The viewer needs chapter/scene navigation without inventing facts. Recommendation: a small, optional, evidence-graded association file that is loaded locally, validated against the collection, and otherwise ignored.

## 1. File and loading

- Default location: `local-data/research/workstream-c/11-mapping.json` (git-ignored game-derived data). Never bundle it in the repository.
- Load only on user action ("Load associations...") through the same file-input path as collections, or through a same-origin fetch when the viewer is served over HTTP (`file://` fetches are blocked in browsers). The viewer must keep working when the file is absent.
- One JSON object, UTF-8, no external references.

## 2. Shape (version 1)

```json
{
  "schemaVersion": 1,
  "generated": "2026-12-22T...",
  "source": {
    "game": "Fate/Samurai Remnant",
    "container": "170b1e1e.bin",
    "containerBytes": 219845648,
    "dialogueGroup": [20077, 20078, 20079, 20080, 20081],
    "idLists": [22458]
  },
  "associations": [
    {
      "kind": "conversation",
      "id": "TEV00_01_000",
      "rows": [20],
      "evidence": ["kt-hash-equals-record-word-2"],
      "status": "verified"
    },
    {
      "kind": "scene",
      "id": "TEV00_01",
      "rows": [20, 51],
      "evidence": ["shared-minor-prefix", "zzz-steps-with-w4lo-97pct"],
      "status": "hypothesis"
    },
    {
      "kind": "chapter",
      "id": "TEV-major-0",
      "label": null,
      "rows": [0, 4379],
      "evidence": ["shared-major-prefix"],
      "status": "hypothesis"
    }
  ],
  "unclassified": [
    { "rows": [12645, 12999], "reason": "identifier 0, empty text in all languages" }
  ]
}
```

Rules:
- `rows` are line indices of the dialogue group in `source.dialogueGroup`; they map to collection lines `fatesr/<container>/<groupStart>/<line 4-digit>`.
- `kind` is one of `conversation`, `scene`, `chapter`, `route`, `category`.
- `status` is mandatory and one of `verified`, `strongly-supported`, `hypothesis`, `unknown`.
- `label` may be `null`. The viewer shows a label only when it is non-null AND status is `verified`.
- `evidence` is a list of short machine-readable strings; the viewer may show them in a tooltip.

## 3. Viewer behaviour

1. Validate `schemaVersion`, `source.containerBytes`, and that every `rows` range is inside a known group. On any mismatch, discard the file (do not partially apply).
2. Build navigation only from `status: "verified"` associations with a non-null label. For `strongly-supported`, show the group with a "candidate" badge. For `hypothesis`/`unknown`, show the raw identifier (e.g. `TEV400_030`) under **Unclassified** - never a human chapter name.
3. Every line not covered by a verified association goes to **Unclassified**; the unclassified set need not be stored in the file (it is the complement), but explicit `unclassified` ranges override.
4. Associations must never change line text, order, or language columns; they are navigation metadata only.
5. Order lines by collection `order` unless the user picks an association order; association order is a display choice, not a chronology claim.

## 4. Fallback

- No mapping file: all lines are Unclassified, browsing by group/line and search still works.
- Mapping present but stale (container updated): fingerprint mismatch -> ignore, show a notice.
- Partial mapping: unlisted lines are Unclassified.

## 5. What must not be stored as fact

Chapter names, route names, speaker and voice associations are Unknown from container evidence alone (see `FINDINGS.md`). The schema allows `label: null` so the mapping can grow later without changing the format.
