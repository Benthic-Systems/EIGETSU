# Focused comparison: the last third of the animatic vs MV00_04.
import av, os, json
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
mv = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
byName = {r["mv"]: r["file"] for r in mv["rows"] if r.get("mv")}
pair = [("MV00_03 (ANIMATIC)", "41def5c7.bin"), ("MV00_04", byName["MV00_04"])]
COLS = 16
tile_w, tile_h, label = 140, 79, 12

def frames(fname, count, lo, hi):
    c = av.open(os.path.join(INSTALL, fname))
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    got = []
    for k in range(count):
        t = lo + (hi - lo) * (k + 0.5) / count
        c.seek(int(t * 1000000))
        img = None
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                img = Image.fromarray(f.to_ndarray(format="rgb24")); break
        got.append((round(t, 1), img))
    c.close()
    return got

sheet = Image.new("RGB", (COLS * (tile_w + 3), len(pair) * (tile_h + label + 3)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, (name, fname) in enumerate(pair):
    y = row * (tile_h + label + 3)
    draw.text((2, y), name + "  last third", fill=(255, 220, 120) if "ANIMATIC" in name else (220, 220, 220))
    for k, (t, img) in enumerate(frames(fname, COLS, 2 / 3, 1.0)):
        if img is None: continue
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        sheet.paste(th, (k * (tile_w + 3), y + label))
        draw.text((k * (tile_w + 3) + 2, y + label + tile_h - 10), str(t), fill=(200, 200, 200))
sheet.save(os.path.join(OUT, "animatic-vs-mv00-04-last-third.png"))
print("saved", sheet.width, "x", sheet.height)
