# Compare the MV00_03 animatic against every neighbouring MV00 movie.
import av, os, json
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
mv = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
byName = {r["mv"]: r["file"] for r in mv["rows"] if r.get("mv")}
order = ["MV00_03", "MV00_00", "MV00_01", "MV00_02", "MV00_04", "MV00_05", "MV00_06", "MV00_07", "MV00_08", "MV00_09"]
targets = [(name, byName[name]) for name in order if name in byName]
COLS = 8
tile_w, tile_h, label = 240, 135, 14
sheet = Image.new("RGB", (COLS * (tile_w + 4), len(targets) * (tile_h + label + 4)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, (name, fname) in enumerate(targets):
    fpath = os.path.join(INSTALL, fname)
    if not os.path.exists(fpath):
        draw.text((2, row * (tile_h + label + 4)), name + " " + fname + " MISSING", fill=(255, 120, 120)); continue
    c = av.open(fpath)
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else (float(c.duration) / 1e6 if c.duration else 0)
    draw.text((2, row * (tile_h + label + 4)), name + "  " + fname + "  " + str(round(dur, 1)) + "s", fill=(230, 230, 230))
    for k in range(COLS):
        t = dur * (k + 0.5) / COLS
        c.seek(int(t * 1000000))
        img = None
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                img = Image.fromarray(f.to_ndarray(format="rgb24")); break
        if img:
            th = img.copy(); th.thumbnail((tile_w, tile_h))
            sheet.paste(th, (k * (tile_w + 4), row * (tile_h + label + 4) + label))
    c.close()
sheet.save(os.path.join(OUT, "mv00-family-comparison.png"))
print("rows", len(targets), "saved")
