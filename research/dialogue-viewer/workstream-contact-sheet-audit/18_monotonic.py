# Monotonic-match test: is the longer movie a stretched version of the shorter?
import av, json, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
groups = json.load(open("movie-near-dups-verified.json"))
def frames(name):
    c = av.open(os.path.join(INSTALL, name)); out = []
    for f in c.decode(video=0):
        g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((48, 27)).convert("L"), dtype=np.float32)
        g = (g - g.mean()) / (g.std() + 1e-6); out.append(g.reshape(-1))
    c.close(); return np.array(out)
for gi, group in enumerate(groups):
    sigs = {n: frames(n) for n in group}
    for ref in group[:1]:
        for name in group[1:]:
            a, b = sigs[ref], sigs[name]
            short, long_ = (a, b) if len(a) <= len(b) else (b, a)
            sim = short @ long_.T / short.shape[1]
            best = sim.argmax(axis=1)
            mono = float(np.mean(np.diff(best) >= 0))
            quality = float(np.mean(sim.max(axis=1)))
            print("group", gi, os.path.basename(ref), "vs", name, "short", len(short), "long", len(long_), "monotonic", round(mono, 3), "match quality", round(quality, 3))
