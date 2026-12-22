# Strict self-tile matching at 64x36.
import av, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
REF = r"<LOCAL_REFERENCE_IMAGE>"
ref = Image.open(REF).convert("L")
W, H = ref.size
left = ref.crop((int(W * 0.16), int(H * 0.28), int(W * 0.47), int(H * 0.95))).resize((64, 36))
right = ref.crop((int(W * 0.55), int(H * 0.28), int(W * 0.86), int(H * 0.95))).resize((64, 36))
def prep(img):
    a = np.asarray(img, dtype=np.float32)
    return (a - a.mean()) / (a.std() + 1e-6)
tmplLeft, tmplRight = prep(left), prep(right)

def scan(name, tmpl):
    c = av.open(os.path.join(INSTALL, name))
    dur = float(c.duration) / 1e6
    best = []
    t = 0.0
    while t < dur - 0.3:
        c.seek(int(t * 1000000))
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.3:
                g = prep(Image.fromarray(f.to_ndarray(format="rgb24")).resize((64, 36)).convert("L"))
                best.append((round(float((g * tmpl).mean()), 3), round(float(f.time or 0), 2)))
                break
        t += 0.25
    c.close()
    best.sort(reverse=True)
    return best[:3]

print("7246ccc0 vs left tile:", scan("7246ccc0.bin", tmplLeft))
print("11a14f85 vs right tile:", scan("11a14f85.bin", tmplRight))
