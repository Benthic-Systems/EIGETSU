# Frame-level check of the shared flower shot, plus opening/ending frames.
import av, os
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def frames(name, lo, hi):
    c = av.open(os.path.join(INSTALL, name))
    got = []
    for f in c.decode(video=0):
        t = float(f.time or 0)
        if t < lo: continue
        if t > hi: break
        got.append((round(t, 2), Image.fromarray(f.to_ndarray(format="rgb24"))))
    c.close()
    return got

def sig(img):
    g = np.asarray(img.resize((32, 18)).convert("L"), dtype=np.float32)
    return (g - g.mean()) / (g.std() + 1e-6)

A = frames("7246e28c.bin", 80, 92)
B = frames("11a14f85.bin", 130, 137.4)
sA = np.array([sig(i) for _, i in A]).reshape(len(A), -1)
sB = np.array([sig(i) for _, i in B]).reshape(len(B), -1)
# best offset in frames: B[j] == A[j + offset]
best = (0, -10**9)
for offset in range(-len(B) + 5, len(A) - 5):
    lo = max(0, -offset); hi = min(len(B), len(A) - offset)
    if hi - lo < 10: continue
    corr = float(np.mean([np.dot(sB[j], sA[j + offset]) / sA.shape[1] for j in range(lo, hi)]))
    if corr > best[1]: best = (offset, corr)
offset, corr = best
pairs = []
for j in range(max(0, -offset), min(len(B), len(A) - offset), max(1, (min(len(B), len(A) - offset) - max(0, -offset)) // 6)):
    pairs.append((B[j], A[j + offset]))
# Comparison strip and opening/ending frames.
tile_w, tile_h = 320, 180
sheet = Image.new("RGB", (2 * (tile_w + 4), len(pairs) * (tile_h + 14)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, ((tb, ib), (ta, ia)) in enumerate(pairs):
    y = row * (tile_h + 14)
    for col, (tlabel, img) in enumerate([("MV00_05 @" + str(tb), ib), ("MV03_01 @" + str(ta), ia)]):
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        sheet.paste(th, (col * (tile_w + 4), y))
        draw.text((col * (tile_w + 4) + 2, y + tile_h), tlabel, fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "flower-shot-alignment.png"))
edges = {}
for name in ("7246e28c.bin", "11a14f85.bin"):
    c = av.open(os.path.join(INSTALL, name))
    dur = float(c.duration) / 1e6
    first = next(c.decode(video=0))
    Image.fromarray(first.to_ndarray(format="rgb24")).save(os.path.join(OUT, name.replace(".bin", "") + "-first.png"))
    c.seek(int((dur - 1.5) * 1000000))
    last = None
    for f in c.decode(video=0): last = f
    if last is not None: Image.fromarray(last.to_ndarray(format="rgb24")).save(os.path.join(OUT, name.replace(".bin", "") + "-last.png"))
    edges[name] = round(dur, 2)
    c.close()
import json as _json
print(_json.dumps({"offsetFrames": offset, "meanCorr": round(corr, 3), "A_frames": len(A), "B_frames": len(B), "durations": edges}))
