# Content near-duplicate scan: 12 normalized luma signatures per movie, pairwise within +-2 s duration.
import av, json, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
inv = json.load(open("movie-inventory.json"))
rows = [r for r in inv if "error" not in r]
sigs = {}
for r in rows:
    c = av.open(os.path.join(INSTALL, r["file"]))
    sig = []
    for k in range(12):
        t = r["duration"] * (k + 0.5) / 12
        c.seek(int(t * 1000000))
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((32, 18)).convert("L"), dtype=np.float32)
                g = (g - g.mean()) / (g.std() + 1e-6)
                sig.append(g.reshape(-1)); break
    c.close()
    if len(sig) == 12: sigs[r["file"]] = np.array(sig)
files = list(sigs)
dur = {r["file"]: r["duration"] for r in rows}
pairs = []
for i in range(len(files)):
    a = files[i]
    for j in range(i + 1, len(files)):
        b = files[j]
        if a == b or abs(dur[a] - dur[b]) > 2: continue
        corr = float(np.mean([np.dot(sigs[a][k], sigs[b][k]) for k in range(12)]))
        if corr > 0.9: pairs.append((round(corr, 3), a, b, round(dur[a], 2), round(dur[b], 2)))
pairs.sort(reverse=True)
json.dump(pairs, open("movie-near-dups.json", "w"), indent=1)
print(len(pairs))
for p in pairs[:40]: print(p)
