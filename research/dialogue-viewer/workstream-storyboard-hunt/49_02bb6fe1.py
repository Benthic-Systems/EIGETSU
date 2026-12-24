# Dense sample of 02bb6fe1.
import av, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
name = "02bb6fe1.bin"
c = av.open(os.path.join(INSTALL, name))
s = c.streams.video[0]
dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
COLS = 8
tile_w, tile_h = 240, 135
sheet = Image.new("RGB", (COLS * (tile_w + 3), 2 * (tile_h + 12)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
draw.text((2, 0), name + "  " + str(round(dur, 1)) + "s", fill=(255, 220, 120))
for k in range(16):
    t = dur * (k + 0.5) / 16
    c.seek(int(t * 1000000))
    for f in c.decode(video=0):
        if float(f.time or 0) >= t - 0.5:
            th = Image.fromarray(f.to_ndarray(format="rgb24")); th.thumbnail((tile_w, tile_h))
            x = (k % COLS) * (tile_w + 3); y = (k // COLS) * (tile_h + 12) + 12
            sheet.paste(th, (x, y))
            draw.text((x + 2, y + tile_h), str(round(t, 1)) + "s", fill=(200, 200, 200))
            break
c.close()
sheet.save(os.path.join(OUT, "02bb6fe1-dense.png"))
print("saved")
