# Template-match the flower tile against the two candidate movies.
import av, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
REF = r"<LOCAL_REFERENCE_IMAGE>"
ref = Image.open(REF).convert("L")
W, H = ref.size
# The crop holds two tiles side by side; take the left tile's inner flower area.
tile = ref.crop((int(W * 0.16), int(H * 0.28), int(W * 0.47), int(H * 0.95))).resize((32, 18))
tmpl = np.asarray(tile, dtype=np.float32)
tmpl = (tmpl - tmpl.mean()) / (tmpl.std() + 1e-6)

def scan(name):
    c = av.open(os.path.join(INSTALL, name))
    best = []
    t = 0.0
    dur = float(c.duration) / 1e6
    while t < dur - 0.5:
        c.seek(int(t * 1000000))
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((32, 18)).convert("L"), dtype=np.float32)
                g = (g - g.mean()) / (g.std() + 1e-6)
                best.append((round(float((g * tmpl).mean()), 3), round(float(f.time or 0), 2)))
                break
        t += 0.5
    c.close()
    best.sort(reverse=True)
    return best[:5]

print("7246ccc0", scan("7246ccc0.bin"))
print("11a14f85", scan("11a14f85.bin"))
