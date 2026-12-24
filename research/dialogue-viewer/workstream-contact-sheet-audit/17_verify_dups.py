# Full-length verification of the near-duplicate movie groups.
import av, json, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
groups = json.load(open("movie-near-dups-verified.json"))
def frames(name):
    c = av.open(os.path.join(INSTALL, name))
    out = []
    for f in c.decode(video=0):
        g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((48, 27)).convert("L"), dtype=np.float32)
        g = (g - g.mean()) / (g.std() + 1e-6)
        out.append(g.reshape(-1))
    c.close()
    return np.array(out)
for gi, group in enumerate(groups):
    sigs = {name: frames(name) for name in group}
    ref = group[0]
    print("group", gi, "size", len(group))
    for name in group[1:]:
        a, b = sigs[ref], sigs[name]
        n = min(len(a), len(b))
        vals = [float(np.dot(a[i], b[i]) / a.shape[1]) for i in range(n)]
        print("  ", ref, "vs", name, "frames", len(a), len(b), "mean corr", round(float(np.mean(vals)), 4), "min", round(float(np.min(vals)), 4))
