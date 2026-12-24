# Compare refined samples with the sheet pixels (positions recomputed from the index layout).
import base64, json, os
import numpy as np
from PIL import Image
PROD = r"<RESEARCH_ROOT>\workstream-production-art"
samples = json.load(open("refined-samples.json"))
indexes = {"hires-paper-refined.png": json.load(open(os.path.join(PROD, "hires-paper-refined.json"), encoding="utf8")),
           "hires-color-refined.png": json.load(open(os.path.join(PROD, "hires-color-refined.json"), encoding="utf8"))}
for s in samples:
    rows = indexes[s["sheet"]]
    TILE, COLS, PAD = 300, 4, 6
    heights = [max(1, round(TILE * r["h"] / r["w"])) for r in rows]
    rowsN = (len(rows) + COLS - 1) // COLS
    rowH = [max(heights[r * COLS:(r + 1) * COLS]) for r in range(rowsN)]
    k = s["tile"]; col = k % COLS; row = k // COLS
    x0 = col * (TILE + PAD); y0 = PAD + sum(h + PAD for h in rowH[:row])
    sheet = np.asarray(Image.open(os.path.join(PROD, s["sheet"])).convert("RGB")).astype(np.int16)
    raw = np.frombuffer(base64.b64decode(s["rgb"]), dtype=np.uint8).reshape(s["h"], s["w"], 3).astype(np.int16)
    region = sheet[y0:y0 + s["h"], x0:x0 + s["w"]]
    if region.shape != raw.shape:
        print("SHAPE", s["sheet"], k, region.shape, raw.shape); continue
    diff = np.abs(region - raw)
    print(s["sheet"], "tile", k, s["file"].split("\\")[-1], "mean", round(float(diff.mean()), 2), "max", int(diff.max()), "bad", int((diff.max(axis=2) > 2).sum()), "/", s["w"] * s["h"])
