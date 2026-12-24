# Side-by-side contact sheet: the MV00_03 animatic vs every MV00 movie on one relative timeline.
import av, os, json
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
mv = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
byName = {r["mv"]: r["file"] for r in mv["rows"] if r.get("mv")}
order = ["MV00_03", "MV00_00", "MV00_01", "MV00_02", "MV00_04", "MV00_05", "MV00_06", "MV00_07", "MV00_08", "MV00_09"]
COLS = 10
tile_w, tile_h, label = 180, 101, 13

def frames(fname, count):
    c = av.open(os.path.join(INSTALL, fname))
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    got = []
    for k in range(count):
        t = dur * (k + 0.5) / count
        c.seek(int(t * 1000000))
        img = None
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                img = Image.fromarray(f.to_ndarray(format="rgb24")); break
        got.append(img)
    c.close()
    return got

sheet = Image.new("RGB", (COLS * (tile_w + 3), len(order) * (tile_h + label + 3)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, name in enumerate(order):
    fname = "41def5c7.bin" if name == "MV00_03" else byName.get(name)
    if not fname: continue
    y = row * (tile_h + label + 3)
    draw.text((2, y), name + (" (ANIMATIC)" if name == "MV00_03" else "") + "  " + fname, fill=(255, 220, 120) if name == "MV00_03" else (220, 220, 220))
    for k, img in enumerate(frames(fname, COLS)):
        if img is None: continue
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        sheet.paste(th, (k * (tile_w + 3), y + label))
sheet.save(os.path.join(OUT, "mv00-side-by-side.png"))
print("saved mv00-side-by-side.png", sheet.width, "x", sheet.height)
