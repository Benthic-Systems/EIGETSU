# Candidate sheet: top-ranked frames (deduped per movie) from frame-ranking.json.
import av, json, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
data = json.load(open(os.path.join(OUT, "frame-ranking.json")))
best = {}
for h in data["ranked"]:
    if h["file"] not in best: best[h["file"]] = h
    if len(best) >= 12: break
tile_w, tile_h, label = 480, 300, 16
cols = 2
rows = (len(best) + cols - 1) // cols
sheet = Image.new("RGB", (cols*(tile_w+6), rows*(tile_h+label+6)), (24,26,36))
draw = ImageDraw.Draw(sheet)
for i, h in enumerate(best.values()):
    c = av.open(os.path.join(INSTALL, h["file"]))
    c.seek(int(h["t"] * 1000000))
    img = None
    for f in c.decode(video=0):
        if float(f.time or 0) >= h["t"] - 0.5: img = Image.fromarray(f.to_ndarray(format="rgb24")); break
    c.close()
    if img is None: continue
    img.thumbnail((tile_w, tile_h))
    x = (i % cols)*(tile_w+6); y = (i // cols)*(tile_h+label+6)
    sheet.paste(img, (x, y))
    draw.text((x+2, y+tile_h+2), h["file"] + " @" + str(h["t"]) + "s sc=" + str(h["score"]), fill=(230,230,230))
sheet.save(os.path.join(OUT, "candidates-sheet.png"))
print("written", [h["file"] for h in best.values()])
