# The flower windows: 7246ccc0 around 43 s, MV00_05 around 69 s.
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

X = window("7246ccc0.bin", 38, 49)
Y = window("11a14f85.bin", 63, 74)
def sig(img): return np.asarray(img.resize((32, 18)).convert("L"), dtype=np.float32).reshape(-1)
sX = np.array([sig(i) for _, i in X]); sY = np.array([sig(i) for _, i in Y])
best = (0, -2)
for off in range(-len(Y) + 8, len(X) - 8):
    lo, hi = max(0, -off), min(len(Y), len(X) - off)
    if hi - lo < 8: continue
    c = float(np.mean([np.corrcoef(sY[j], sX[j + off])[0, 1] for j in range(lo, hi)]))
    if c > best[1]: best = (off, c)
off, corr = best
picks = list(range(max(0, -off), min(len(Y), len(X) - off), max(1, (min(len(Y), len(X) - off) - max(0, -off)) // 6)))[:6]
tile_w, tile_h = 300, 169
sheet = Image.new("RGB", (2 * (tile_w + 4), len(picks) * (tile_h + 14)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, j in enumerate(picks):
    ty, iy = Y[j]; tx, ix = X[j + off]
    y = row * (tile_h + 14)
    for col, (lbl, img) in enumerate([("7246ccc0 @" + str(tx), ix), ("MV00_05 @" + str(ty), iy)]):
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        sheet.paste(th, (col * (tile_w + 4), y))
        draw.text((col * (tile_w + 4) + 2, y + tile_h), lbl, fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "flower-pair-7246ccc0-vs-mv0005.png"))
print("X frames", len(X), "Y frames", len(Y), "offset", off, "corr", round(corr, 3))
