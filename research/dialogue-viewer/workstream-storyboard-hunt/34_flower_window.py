# Exact flower windows: MV03_01 around 86 s, MV00_05 around 137 s.
import av, os
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def window(name, lo, hi):
    c = av.open(os.path.join(INSTALL, name))
    frames = []
    for f in c.decode(video=0):
        t = float(f.time or 0)
        if t < lo: continue
        if t > hi: break
        frames.append((round(t, 2), Image.fromarray(f.to_ndarray(format="rgb24"))))
    c.close()
    return frames

A = window("7246e28c.bin", 85.0, 88.0)
B = window("11a14f85.bin", 135.5, 137.35)
def sig(img):
    return np.asarray(img.resize((32, 18)).convert("L"), dtype=np.float32).reshape(-1)
sA = np.array([sig(i) for _, i in A]); sB = np.array([sig(i) for _, i in B])
best = (0, -2)
for off in range(-len(B) + 8, len(A) - 8):
    lo, hi = max(0, -off), min(len(B), len(A) - off)
    if hi - lo < 8: continue
    c = float(np.mean([np.corrcoef(sB[j], sA[j + off])[0, 1] for j in range(lo, hi)]))
    if c > best[1]: best = (off, c)
off, corr = best
picks = [math_idx for math_idx in range(max(0, -off), min(len(B), len(A) - off), max(1, (min(len(B), len(A) - off) - max(0, -off)) // 8))][:8]
tile_w, tile_h = 300, 169
sheet = Image.new("RGB", (2 * (tile_w + 4), len(picks) * (tile_h + 14)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, j in enumerate(picks):
    tb, ib = B[j]; ta, ia = A[j + off]
    y = row * (tile_h + 14)
    for col, (lbl, img) in enumerate([("MV00_05 @" + str(tb), ib), ("MV03_01 @" + str(ta), ia)]):
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        sheet.paste(th, (col * (tile_w + 4), y))
        draw.text((col * (tile_w + 4) + 2, y + tile_h), lbl, fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "flower-window-alignment.png"))
print("A frames", len(A), "B frames", len(B), "offset", off, "corr", round(corr, 3))
