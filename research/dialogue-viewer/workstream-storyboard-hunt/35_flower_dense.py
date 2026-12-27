# Dense flower search across all long-form movies.
import av, os
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
hits = []
for name in sorted(os.listdir(INSTALL)):
    if not name.endswith(".bin"): continue
    try:
        c = av.open(os.path.join(INSTALL, name))
        s = c.streams.video[0]
        if s.codec_context.width != 1920: c.close(); continue
        dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
        t = 0.0
        while t < dur - 0.5:
            c.seek(int(t * 1000000))
            img = None
            for f in c.decode(video=0):
                if float(f.time or 0) >= t - 0.5:
                    img = Image.fromarray(f.to_ndarray(format="rgb24")); at = float(f.time or 0); break
            if img is not None:
                a = np.asarray(img.resize((96, 54)), dtype=np.float32)
                r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
                pink = ((r > 160) & (g > 60) & (g < 200) & (b > 110) & (b < 220) & (r > g + 25)).mean()
                if pink > 0.02:
                    hits.append((float(pink), name, round(at, 2), img.copy()))
            t += 2.0
        c.close()
    except Exception:
        pass
hits.sort(key=lambda h: -h[0])
print("flower-like frames:", len(hits))
for h in hits[:12]: print(round(h[0], 3), h[1], h[2])
tile_w, tile_h = 300, 169
top = hits[:24]
cols = 4
rows = (len(top) + cols - 1) // cols
sheet = Image.new("RGB", (cols * (tile_w + 4), rows * (tile_h + 14)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for i, (score, name, at, img) in enumerate(top):
    th = img.copy(); th.thumbnail((tile_w, tile_h))
    x = (i % cols) * (tile_w + 4); y = (i // cols) * (tile_h + 14)
    sheet.paste(th, (x, y))
    draw.text((x + 2, y + tile_h), name + " @" + str(at) + "s p=" + str(round(score, 2)), fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "flower-hits.png"))
