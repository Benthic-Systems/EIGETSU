# End comparison: last non-black frame and final cards.
import av, os
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
A, B = "02bb6fe1.bin", "8d817759.bin"

def tail(name):
    c = av.open(os.path.join(INSTALL, name))
    last = None
    count = 0
    for f in c.decode(video=0):
        a = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((48, 27)), dtype=np.float32)
        if a.mean() > 6:
            last = (float(f.time or 0), Image.fromarray(f.to_ndarray(format="rgb24")))
        count += 1
    c.close()
    return last, count

lA, nA = tail(A); lB, nB = tail(B)
tile_w, tile_h = 420, 236
sheet = Image.new("RGB", (2 * (tile_w + 4), tile_h + 16), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for col, (lbl, (t, img)) in enumerate([(A + " last non-black @" + str(round(lA[0], 2)), lA), (B + " last non-black @" + str(round(lB[0], 2)), lB)]):
    th = img.copy(); th.thumbnail((tile_w, tile_h))
    sheet.paste(th, (col * (tile_w + 4), 0))
    draw.text((col * (tile_w + 4) + 2, tile_h), lbl, fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "op-ends.png"))
print("A frames", nA, "last non-black", round(lA[0], 2), "| B frames", nB, "last non-black", round(lB[0], 2))
