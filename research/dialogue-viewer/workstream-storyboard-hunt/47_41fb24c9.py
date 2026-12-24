# Dense sample of 41fb24c9 (105.3 s).
import av, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
c = av.open(os.path.join(INSTALL, "41fb24c9.bin"))
s = c.streams.video[0]
dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
COLS = 8
tile_w, tile_h = 240, 135
sheet = Image.new("RGB", (COLS * (tile_w + 3), 2 * (tile_h + 12)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for k in range(16):
    t = dur * (k + 0.5) / 16
    c.seek(int(t * 1000000))
    for f in c.decode(video=0):
        if float(f.time or 0) >= t - 0.5:
            th = Image.fromarray(f.to_ndarray(format="rgb24")); th.thumbnail((tile_w, tile_h))
            x = (k % COLS) * (tile_w + 3); y = (k // COLS) * (tile_h + 12)
            sheet.paste(th, (x, y))
            draw.text((x + 2, y + tile_h), str(round(t, 1)) + "s", fill=(230, 230, 230))
            break
c.close()
sheet.save(os.path.join(OUT, "41fb24c9-dense.png"))
print("saved")
