# Audit the tile->file association of the thumbnail-based contact sheets.
# The sheets are nearest-neighbour upscales of the stored 24x24 thumbs, so every tile is checkable exactly.
import base64, json, os
import numpy as np
from PIL import Image

THUMBS = {}
for fn in ["texture-features.jsonl", "texture-features-extra.jsonl", "texture-features-bc7.jsonl"]:
    if not os.path.exists(fn): continue
    with open(fn, encoding="utf8") as fh:
        for line in fh:
            r = json.loads(line)
            if r.get("thumb"):
                THUMBS[(r["file"], r.get("texture", 0))] = np.frombuffer(base64.b64decode(r["thumb"]), dtype=np.uint8).reshape(24, 24, 3)

def check(index_file, tile, pad, cols):
    index = json.load(open(index_file, encoding="utf8"))
    total = bad = noThumb = 0
    examples = []
    for page in index:
        img = np.asarray(Image.open(page["sheet"]).convert("RGB")).astype(np.int16)
        for e in page["entries"]:
            th = THUMBS.get((e["file"], e.get("texture", 0)))
            if th is None: noThumb += 1; continue
            total += 1
            i = e["tile"]; x0 = (i % cols) * (tile + pad); y0 = (i // cols) * (tile + pad)
            if y0 + tile > img.shape[0] or x0 + tile > img.shape[1]:
                bad += 1; examples.append((page["sheet"], i, e["file"], "out of bounds")); continue
            sample = img[y0 + 2:y0 + tile:4, x0 + 2:x0 + tile:4, :]
            diff = np.abs(sample - th.astype(np.int16)).max(axis=2)
            mismatched = int((diff > 1).sum())
            if mismatched > 0:
                bad += 1
                if len(examples) < 8: examples.append((page["sheet"], i, e["file"], "pixels " + str(mismatched) + "/576 maxdiff " + str(int(diff.max()))))
    print(index_file, "tiles", total, "bad", bad, "noThumb", noThumb)
    for x in examples: print("   ", x)

check("browse-index.json", 96, 4, 12)

# sheet-index.json is {tier: [entries]} with the sheet named sheet-<tier>.png
index = json.load(open("sheet-index.json", encoding="utf8"))
total = bad = 0
for tier, entries in index.items():
    img = np.asarray(Image.open("sheet-" + tier + ".png").convert("RGB")).astype(np.int16)
    for e in entries:
        th = THUMBS.get((e["file"], e.get("texture", 0)))
        if th is None: continue
        total += 1
        i = e["tile"]; x0 = (i % 12) * 100; y0 = (i // 12) * 100
        sample = img[y0 + 2:y0 + 96:4, x0 + 2:x0 + 96:4, :]
        diff = np.abs(sample - th.astype(np.int16)).max(axis=2)
        if int((diff > 1).sum()) > 0:
            bad += 1
            if bad <= 8: print("   BAD", tier, i, e["file"], int((diff > 1).sum()), int(diff.max()))
print("sheet-index.json tiles", total, "bad", bad)
