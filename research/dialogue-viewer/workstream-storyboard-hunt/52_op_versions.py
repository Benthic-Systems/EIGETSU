# The flower frame in both OP versions + alignment of the two versions.
import av, os
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
A, B = "02bb6fe1.bin", "8d817759.bin"

def seq(name, step=1.0):
    c = av.open(os.path.join(INSTALL, name))
    sigs, times = [], []
    next_t = 0.0
    for f in c.decode(video=0):
        t = float(f.time or 0)
        if t < next_t: continue
        g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((48, 27)).convert("L"), dtype=np.float32)
        g = (g - g.mean()) / (g.std() + 1e-6)
        sigs.append(g.reshape(-1)); times.append(round(t, 2)); next_t += step
    c.close()
    return np.array(times), np.array(sigs)

tA, sA = seq(A)
tB, sB = seq(B)
best = []
for off in range(-30, 31):
    lo, hi = max(0, -off), min(len(sA), len(sB) - off)
    if hi - lo < 40: continue
    corr = float(np.mean([np.dot(sA[i], sB[i + off]) / sA.shape[1] for i in range(lo, hi)]))
    best.append((round(corr, 4), off))
best.sort(reverse=True)
corr, off = best[0]
lo, hi = max(0, -off), min(len(sA), len(sB) - off)
per = [(i, float(np.dot(sA[i], sB[i + off]) / sA.shape[1])) for i in range(lo, hi)]
weak = [i for i, v in per if v < 0.5]
print("A", len(sA), "B", len(sB), "best offset", off, "corr", corr, "weak seconds at A:", weak[:30])

# The flower frame at full res from both.
for name in (A, B):
    c = av.open(os.path.join(INSTALL, name))
    for f in c.decode(video=0):
        if float(f.time or 0) >= 58.23:
            Image.fromarray(f.to_ndarray(format="rgb24")).save(os.path.join(OUT, name.replace(".bin", "") + "-flower-58.png"))
            break
    c.close()
print("saved flower frames")
