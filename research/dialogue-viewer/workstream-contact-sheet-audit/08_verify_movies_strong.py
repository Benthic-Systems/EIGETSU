# 1) Global duplicate scan: exact tile equality across DIFFERENT movie files would indicate buffer reuse.
# 2) Bounded sequential verification: tile must be found inside its own movie near the recorded time.
import av, json, os, hashlib
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
index = json.load(open("movies-verified-index.json"))

# 1) duplicate scan over every tile
seen = {}
dups = []
for s in index:
    sheet = np.asarray(Image.open(s["sheet"]).convert("RGB"))
    for e in s["rows"]:
        for t in e["tiles"]:
            tile = sheet[t["y"]:t["y"] + t["h"], t["x"]:t["x"] + t["w"]]
            if tile.mean() < 8: continue  # black fade frames legitimately repeat
            h = hashlib.sha1(tile.tobytes()).hexdigest()
            if h in seen and seen[h][0] != e["file"]:
                dups.append((seen[h][0], e["file"], t["actual"]))
            seen[h] = (e["file"], t["actual"])
print("tiles hashed:", len(seen), "cross-movie exact duplicates:", len(dups), dups[:5])

# 2) sequential verification of the middle tile for sampled movies (<= 40% decoded)
flat = [(s, e) for s in index for e in s["rows"]]
picks = [flat[0], flat[5], flat[40], flat[100], flat[200], flat[300]]
for s, e in picks:
    sheet = np.asarray(Image.open(s["sheet"]).convert("RGB"))
    t = e["tiles"][2]
    tile = sheet[t["y"]:t["y"] + t["h"], t["x"]:t["x"] + t["w"]].astype(np.int16)
    c = av.open(os.path.join(INSTALL, e["file"]))
    best = (1e9, None)
    stop = t["actual"] + 3.0
    for f in c.decode(video=0):
        ft = float(f.time or 0)
        if ft > stop: break
        small = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((t["w"], t["h"]), Image.LANCZOS), dtype=np.int16)
        d = float(np.abs(small - tile).mean())
        if d < best[0]: best = (d, ft)
    c.close()
    print(e["file"], "tile at", t["actual"], "-> best sequential match", round(best[0], 2), "at", round(best[1], 2) if best[1] is not None else None)
