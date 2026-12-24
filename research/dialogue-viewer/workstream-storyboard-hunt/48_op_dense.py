# Dense 16-frame samples of two OP-duration candidates.
import av, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
names = ["42419a4e.bin", "727f4090.bin"]
COLS = 8
tile_w, tile_h = 240, 135
sheet = Image.new("RGB", (COLS * (tile_w + 3), len(names) * 2 * (tile_h + 12)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, name in enumerate(names):
    c = av.open(os.path.join(INSTALL, name))
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    draw.text((2, row * 2 * (tile_h + 12)), name + "  " + str(round(dur, 1)) + "s", fill=(255, 220, 120))
    for k in range(16):
        t = dur * (k + 0.5) / 16
        c.seek(int(t * 1000000))
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                th = Image.fromarray(f.to_ndarray(format="rgb24")); th.thumbnail((tile_w, tile_h))
                x = (k % COLS) * (tile_w + 3); y = (row * 2 + k // COLS) * (tile_h + 12) + 12
                sheet.paste(th, (x, y))
                draw.text((x + 2, y + tile_h), str(round(t, 1)), fill=(200, 200, 200))
                break
    c.close()
sheet.save(os.path.join(OUT, "op-candidates-dense.png"))
print("saved")
