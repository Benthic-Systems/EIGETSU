# Full-resolution frames: MV00_02 right side vs the animatic's closing frames.
import av, os, json
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
mv = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
byName = {r["mv"]: r["file"] for r in mv["rows"] if r.get("mv")}
targets = [
  ("MV00_03 animatic", "41def5c7.bin", [54.2, 58.9, 63.7, 68.3, 73.1]),
  ("MV00_02", byName["MV00_02"], [59.5, 65.7, 72.0, 78.2, 90.8, 97.0]),
]
TILE = 440
items = []
for name, fname, times in targets:
    c = av.open(os.path.join(INSTALL, fname))
    s = c.streams.video[0]
    wanted = sorted(times)
    ti = 0
    for f in c.decode(video=0):
        t = float(f.time or 0)
        while ti < len(wanted) and t >= wanted[ti]:
            items.append((name + " @" + str(wanted[ti]) + "s", Image.fromarray(f.to_ndarray(format="rgb24"))))
            ti += 1
        if ti >= len(wanted): break
    c.close()
COLS = 3
rows = (len(items) + COLS - 1) // COLS
cell_h = int(TILE * 9 / 16) + 16
sheet = Image.new("RGB", (COLS * (TILE + 6), rows * cell_h), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for i, (label, img) in enumerate(items):
    x = (i % COLS) * (TILE + 6); y = (i // COLS) * cell_h
    th = img.copy(); th.thumbnail((TILE, cell_h - 16))
    sheet.paste(th, (x, y))
    draw.text((x + 2, y + th.height + 2), label, fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "mv00-02-vs-animatic-fullres.png"))
print("saved", sheet.width, "x", sheet.height, "frames", len(items))
