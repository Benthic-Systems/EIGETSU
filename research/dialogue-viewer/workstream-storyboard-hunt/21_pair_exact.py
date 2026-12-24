# Exact-time pair sheet: sequential decode (no seeking) of the animatic and MV00_04.
import av, os, json
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
mv = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
byName = {r["mv"]: r["file"] for r in mv["rows"] if r.get("mv")}
COLS = 16
tile_w, tile_h, label = 140, 79, 12

def sample(fname, count):
    c = av.open(os.path.join(INSTALL, fname))
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    targets = [dur * (k + 0.5) / count for k in range(count)]
    got = []
    ti = 0
    for f in c.decode(video=0):
        t = float(f.time or 0)
        while ti < len(targets) and t >= targets[ti]:
            got.append((round(t, 1), Image.fromarray(f.to_ndarray(format="rgb24"))))
            ti += 1
        if ti >= len(targets): break
    c.close()
    return got

pairs = [("MV00_03 (ANIMATIC)", "41def5c7.bin"), ("MV00_04", byName["MV00_04"])]
sheet = Image.new("RGB", (COLS * (tile_w + 3), len(pairs) * (tile_h + label + 3)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, (name, fname) in enumerate(pairs):
    y = row * (tile_h + label + 3)
    draw.text((2, y), name, fill=(255, 220, 120) if "ANIMATIC" in name else (220, 220, 220))
    for k, (t, img) in enumerate(sample(fname, COLS)):
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        sheet.paste(th, (k * (tile_w + 3), y + label))
        draw.text((k * (tile_w + 3) + 2, y + label + tile_h - 10), str(t), fill=(200, 200, 200))
sheet.save(os.path.join(OUT, "animatic-vs-mv00-04-exact.png"))
print("saved", sheet.width, "x", sheet.height)
