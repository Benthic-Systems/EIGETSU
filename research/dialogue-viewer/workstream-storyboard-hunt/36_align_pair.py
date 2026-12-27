# Align 7246ccc0 (86.4 s) and MV00_05 (137.3 s) at 1 s resolution.
import av, json, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def sample(fname):
    c = av.open(os.path.join(INSTALL, fname))
    dur = float(c.duration) / 1e6
    sigs, times = [], []
    next_t = 0.0
    for f in c.decode(video=0):
        t = float(f.time or 0)
        if t < next_t: continue
        g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((48, 27)).convert("L"), dtype=np.float32)
        g = (g - g.mean()) / (g.std() + 1e-6)
        sigs.append(g.reshape(-1)); times.append(round(t, 2)); next_t += 1.0
    c.close()
    return np.array(times), np.array(sigs), dur

tX, sX, durX = sample("7246ccc0.bin")
tY, sY, durY = sample("11a14f85.bin")
best = []
for off in range(-len(sY) + 10, len(sX) - 10):
    lo, hi = max(0, -off), min(len(sX), len(sY) - off)
    if hi - lo < 30: continue
    corr = float(np.mean([np.dot(sX[i], sY[i + off]) / sX.shape[1] for i in range(lo, hi)]))
    best.append((round(corr, 4), off, hi - lo))
best.sort(reverse=True)
corr, off, span = best[0]
# Per-second correlation at the best offset - where does it hold and where does it break?
lo, hi = max(0, -off), min(len(sX), len(sY) - off)
per = [(i, float(np.dot(sX[i], sY[i + off]) / sX.shape[1])) for i in range(lo, hi)]
weak = [p for p in per if p[1] < 0.5]
json.dump({"durations": [durX, durY], "topOffsets": best[:5], "weakSeconds": len(weak), "weakRangeSamples": [w[0] for w in weak][:40]}, open(os.path.join(OUT, "align-7246ccc0.json"), "w"), indent=1)
print(json.dumps({"durations": [round(durX,2), round(durY,2)], "bestOffset": off, "corr": corr, "overlapS": span, "secondsBelow0.5": len(weak), "firstWeak": [w[0] for w in weak][:12]}, indent=1))
