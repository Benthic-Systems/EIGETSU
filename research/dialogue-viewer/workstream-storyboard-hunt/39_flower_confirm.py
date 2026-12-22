# Confirm the template peaks.
import av, os
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def window(name, lo, hi):
    c = av.open(os.path.join(INSTALL, name))
    out = []
    for f in c.decode(video=0):
        t = float(f.time or 0)
        if t < lo: continue
        if t > hi: break
        out.append((round(t, 2), Image.fromarray(f.to_ndarray(format="rgb24"))))
    c.close()
    return out

X = window("7246ccc0.bin", 16.4, 18.2)
Y = window("11a14f85.bin", 130.4, 132.2)
tile_w, tile_h = 260, 146
n = 6
picksX = [X[int(k * (len(X) - 1) / (n - 1))] for k in range(n)]
picksY = [Y[int(k * (len(Y) - 1) / (n - 1))] for k in range(n)]
sheet = Image.new("RGB", (n * (tile_w + 3), 2 * (tile_h + 14)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, picks in enumerate([picksX, picksY]):
    for col, (t, img) in enumerate(picks):
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        x = col * (tile_w + 3); y = row * (tile_h + 14)
        sheet.paste(th, (x, y))
        draw.text((x + 2, y + tile_h), ("7246ccc0" if row == 0 else "MV00_05") + " @" + str(t), fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "flower-confirm.png"))
print("saved", len(X), len(Y))
