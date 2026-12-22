# Side-by-side of the same file in the browse sheet (stored thumb) and the hires sheet (current decoder).
import json, os
import numpy as np
from PIL import Image, ImageDraw
PROD = r"<RESEARCH_ROOT>\workstream-production-art"
browse = json.load(open(os.path.join(PROD, "browse-index.json"), encoding="utf8"))
hires = json.load(open(os.path.join(PROD, "browse-hires-index.json"), encoding="utf8"))
hmap = {}
for p in hires:
    if p["bucket"] != "namedArt": continue
    for e in p["entries"]: hmap.setdefault((e["file"], e.get("texture", 0)), (p["sheet"], e["tile"]))
pairs = []
for p in browse:
    if p["bucket"] != "namedArt": continue
    for e in p["entries"]:
        key = (e["file"], e.get("texture", 0))
        if key in hmap: pairs.append((e, p["sheet"], hmap[key]))
        if len(pairs) >= 6: break
    if len(pairs) >= 6: break
T = 180
out = Image.new("RGB", (T * 2 + 12, len(pairs) * (T + 26)), (18, 20, 28))
dr = ImageDraw.Draw(out)
for i, (e, bsheet, (hsheet, htile)) in enumerate(pairs):
    bs = Image.open(os.path.join(PROD, bsheet)).convert("RGB")
    x0 = (e["tile"] % 12) * 100 + 2; y0 = (e["tile"] // 12) * 100 + 2
    btile = bs.crop((x0, y0, x0 + 96, y0 + 96)).resize((T, T), Image.LANCZOS)
    hs = Image.open(os.path.join(PROD, hsheet)).convert("RGB")
    hx = (htile % 8) * 184; hy = (htile // 8) * 184
    htileimg = hs.crop((hx, hy, hx + T, hy + T))
    y = i * (T + 26)
    out.paste(btile, (4, y)); out.paste(htileimg, (T + 8, y))
    dr.text((4, y + T + 2), e["file"].split("\\")[-1] + " tex " + str(e.get("texture", 0)) + "  browse(stored thumb) | hires(current decoder)", fill=(230, 230, 230))
out.save("browse-vs-hires.png")
print("saved", len(pairs))
