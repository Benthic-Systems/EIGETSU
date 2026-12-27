# Full-res candidate pairs: animatic vs MV00_02.
import av, os, json
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
mv = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
byName = {r["mv"]: r["file"] for r in mv["rows"] if r.get("mv")}
pairs = [
  ("MV00_03 animatic @68.3", "41def5c7.bin", 68.3),
  ("MV00_02 @90.8", byName["MV00_02"], 90.8),
  ("MV00_03 animatic @73.1", "41def5c7.bin", 73.1),
  ("MV00_02 @65.7", byName["MV00_02"], 65.7),
]
frames = {}
for key in {(f, t) for _, f, t in pairs}:
    fname, t = key
    c = av.open(os.path.join(INSTALL, fname))
    img = None
    for f in c.decode(video=0):
        if float(f.time or 0) >= t:
            img = Image.fromarray(f.to_ndarray(format="rgb24")); break
    c.close()
    frames[key] = img
TILE = 640
cell_h = int(TILE * 9 / 16) + 16
sheet = Image.new("RGB", (2 * (TILE + 6), 2 * cell_h), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for i, (label, fname, t) in enumerate(pairs):
    img = frames[(fname, t)]
    x = (i % 2) * (TILE + 6); y = (i // 2) * cell_h
    th = img.copy(); th.thumbnail((TILE, cell_h - 16))
    sheet.paste(th, (x, y))
    draw.text((x + 2, y + th.height + 2), label, fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "animatic-vs-mv00-02-candidates.png"))
print("saved", sheet.width, "x", sheet.height)
