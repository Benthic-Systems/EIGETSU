# The differing regions of the two OP versions.
import av, os
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
A, B = "02bb6fe1.bin", "8d817759.bin"
times = [3.0, 3.5, 4.0, 4.5, 110.0, 112.0, 114.0, 116.0]
def at(name, t):
    c = av.open(os.path.join(INSTALL, name))
    img = None
    for f in c.decode(video=0):
        if float(f.time or 0) >= t:
            img = Image.fromarray(f.to_ndarray(format="rgb24")); break
    c.close()
    return img
tile_w, tile_h = 320, 180
sheet = Image.new("RGB", (len(times) * (tile_w + 4), 2 * (tile_h + 14)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for col, t in enumerate(times):
    for row, name in enumerate((A, B)):
        img = at(name, t)
        if img is None: continue
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        x = col * (tile_w + 4); y = row * (tile_h + 14)
        sheet.paste(th, (x, y))
        draw.text((x + 2, y + tile_h), name + " @" + str(t), fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "op-version-differences.png"))
print("saved")
