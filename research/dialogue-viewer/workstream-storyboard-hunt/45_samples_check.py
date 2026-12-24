# All three overview samples (25/50/75 %) for the two labelled movies.
import av, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
targets = ["7246ccc0.bin", "11a14f85.bin"]
tile_w, tile_h = 300, 169
sheet = Image.new("RGB", (3 * (tile_w + 4), len(targets) * (tile_h + 14)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, name in enumerate(targets):
    c = av.open(os.path.join(INSTALL, name))
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    for k, frac in enumerate((0.25, 0.5, 0.75)):
        t = dur * frac
        c.seek(int(t * 1000000))
        img = None
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                img = Image.fromarray(f.to_ndarray(format="rgb24")); at = float(f.time or 0); break
        if img is None: continue
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        x = k * (tile_w + 4); y = row * (tile_h + 14)
        sheet.paste(th, (x, y))
        draw.text((x + 2, y + tile_h), name + " " + str(round(frac * 100)) + "% @" + str(round(at, 1)) + "s", fill=(230, 230, 230))
    c.close()
sheet.save(os.path.join(OUT, "overview-samples-check.png"))
print("saved")
