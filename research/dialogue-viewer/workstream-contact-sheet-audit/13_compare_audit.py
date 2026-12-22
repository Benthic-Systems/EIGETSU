# Compare the re-rendered samples with the actual sheet pixels.
import base64, json, os
import numpy as np
from PIL import Image

samples = json.load(open("audit-samples.json"))
PROD = r"<RESEARCH_ROOT>\workstream-production-art"
CHAP = r"<RESEARCH_ROOT>\workstream-chapter-sprites"

print("== hires sheets")
cache = {}
for s in samples["hires"]:
    sheetPath = os.path.join(PROD, s["sheet"])
    if sheetPath not in cache: cache[sheetPath] = np.asarray(Image.open(sheetPath).convert("RGB")).astype(np.int16)
    sheet = cache[sheetPath]
    raw = np.frombuffer(base64.b64decode(s["rgb"]), dtype=np.uint8).reshape(s["h"], s["w"], 3).astype(np.int16)
    region = sheet[s["y0"]:s["y0"] + s["h"], s["x0"]:s["x0"] + s["w"]]
    if region.shape != raw.shape:
        print("  SHAPE", s["sheet"], s["tile"], s["file"], region.shape, raw.shape); continue
    diff = np.abs(region - raw)
    print("  ", s["sheet"], "tile", s["tile"], s["format"], s["file"].split("\\")[-1], "mean", round(float(diff.mean()), 2), "max", int(diff.max()), "pixels>2", int((diff.max(axis=2) > 2).sum()), "/", s["w"] * s["h"])

print("== chapter sheets")
for s in samples["chapter"]:
    sheetPath = os.path.join(CHAP, "sheets", s["sheet"])
    sheet = np.asarray(Image.open(sheetPath).convert("RGB")).astype(np.int16)
    raw = np.frombuffer(base64.b64decode(s["rgb"]), dtype=np.uint8).reshape(s["h"], s["w"], 4)[:, :, :3].astype(np.int16)
    region = sheet[s["y0"]:s["y0"] + s["h"], 0:s["w"]]
    if region.shape != raw.shape:
        print("  SHAPE", s["sheet"], region.shape, raw.shape); continue
    diff = np.abs(region - raw)
    print("  ", s["sheet"], s["name"], "cluster", s["cluster"], s["format"], "mean", round(float(diff.mean()), 2), "max", int(diff.max()), "pixels>2", int((diff.max(axis=2) > 2).sum()), "/", s["w"] * s["h"])
