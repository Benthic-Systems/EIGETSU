# Side-by-side: stored-thumb tile from the sheet (top) vs current full-res decode (bottom).
import base64, json, os
import numpy as np
from PIL import Image, ImageDraw
PROD = r"<RESEARCH_ROOT>\workstream-production-art"
data = json.load(open("visual-source.json"))
rows = []
for d in data:
    fresh = np.frombuffer(base64.b64decode(d["fresh"]), dtype=np.uint8).reshape(96, 96, 3)
    for loc in d["locate"][:1]:
        sheet = Image.open(os.path.join(PROD, loc["sheet"])).convert("RGB")
        x0 = (loc["tile"] % 12) * 100 + 2; y0 = (loc["tile"] // 12) * 100 + 2
        tile = sheet.crop((x0, y0, x0 + 96, y0 + 96)).resize((192, 192), Image.NEAREST)
        rows.append((d["file"], loc, np.asarray(tile), np.asarray(Image.fromarray(fresh).resize((192, 192), Image.LANCZOS))))
if rows:
    W = 192 * 2 + 12; H = len(rows) * (192 + 30) + 10
    out = Image.new("RGB", (W, H), (18, 20, 28)); dr = ImageDraw.Draw(out)
    for i, (f, loc, stored, fresh) in enumerate(rows):
        y = i * (192 + 30) + 10
        out.paste(Image.fromarray(stored), (4, y)); out.paste(Image.fromarray(fresh), (200, y))
        dr.text((4, y + 192 + 2), f.split("\\")[-1] + "  sheet tile (stored thumb) | fresh decode  " + loc["sheet"] + " tile " + str(loc["tile"]), fill=(230, 230, 230))
    out.save("source-vs-sheet.png")
    print("saved", len(rows), "rows")
else:
    print("no located tiles")
