# Independent verification: re-decode sampled movies and compare each tile with a fresh decode.
import av, json, os, random
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
index = json.load(open("movies-verified-index.json"))
flat = [(s, e) for s in index for e in s["rows"]]
random.seed(7)
picks = random.sample(flat, 10)
worst = []
for s, e in picks:
    sheet = np.asarray(Image.open(s["sheet"]).convert("RGB"))
    c = av.open(os.path.join(INSTALL, e["file"]))
    for t in e["tiles"]:
        want = t["requested"]
        c.seek(int(want * 1000000))
        fresh = None
        for f in c.decode(video=0):
            if float(f.time or 0) >= want - 0.5:
                fresh = Image.fromarray(f.to_ndarray(format="rgb24")).resize((t["w"], t["h"]), Image.LANCZOS)
                break
        if fresh is None:
            worst.append((e["file"], want, "no frame")); continue
        tile = sheet[t["y"]:t["y"] + t["h"], t["x"]:t["x"] + t["w"]]
        diff = float(np.abs(np.asarray(fresh, dtype=np.int16) - tile.astype(np.int16)).mean())
        worst.append((e["file"], round(want, 2), round(diff, 2)))
    c.close()
worst.sort(key=lambda x: -x[2] if isinstance(x[2], float) else 0)
print("checked", len(worst), "tiles across", len(picks), "movies; worst mean abs diffs:")
for x in worst[:8]: print("  ", x)
print("exact matches (diff <= 2):", sum(1 for x in worst if isinstance(x[2], float) and x[2] <= 2), "/", len(worst))
