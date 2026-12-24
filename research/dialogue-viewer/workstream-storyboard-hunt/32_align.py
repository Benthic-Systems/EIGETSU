# Align MV03_01 and MV00_05: 1 s signatures, flower localization, offset search.
import av, json, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def sample(fname):
    c = av.open(os.path.join(INSTALL, fname))
    s = c.streams.video[0]
    dur = float(c.duration) / 1e6
    sigs, pinks, times = [], [], []
    next_t = 0.0
    for f in c.decode(video=0):
        t = float(f.time or 0)
        if t < next_t: continue
        img = Image.fromarray(f.to_ndarray(format="rgb24")).resize((48, 27))
        a = np.asarray(img, dtype=np.float32)
        g = a.mean(axis=2)
        g = (g - g.mean()) / (g.std() + 1e-6)
        sigs.append(g.reshape(-1))
        r, gg, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
        white = ((r > 200) & (gg > 200) & (b > 200)).mean()
        pink = ((r > 150) & (gg > 40) & (gg < 190) & (b > 90) & (b < 210) & (r > gg + 30)).mean()
        pinks.append(float(white + pink * 3))
        times.append(round(t, 2))
        next_t += 1.0
    c.close()
    return np.array(times), np.array(sigs), np.array(pinks)

tA, sA, pA = sample("7246e28c.bin")
tB, sB, pB = sample("11a14f85.bin")
np.savez(os.path.join(OUT, "align-signatures.npz"), tA=tA, sA=sA, pA=pA, tB=tB, sB=sB, pB=pB)

flA = tA[pA > 0.4]; flB = tB[pB > 0.4]
best = []
for offset in range(-len(sA) + 4, len(sB) - 4):
    # A[i] aligns with B[i + offset]
    lo = max(0, -offset); hi = min(len(sA), len(sB) - offset)
    if hi - lo < 20: continue
    corr = float(np.mean([np.dot(sA[i], sB[i + offset]) / sA.shape[1] for i in range(lo, hi)]))
    best.append((round(corr, 4), offset))
best.sort(reverse=True)
print(json.dumps({
  "durations": {"MV03_01": round(float(tA[-1]), 2), "MV00_05": round(float(tB[-1]), 2)},
  "flower": {"MV03_01": [round(float(flA.min()), 1), round(float(flA.max()), 1)] if len(flA) else None, "MV00_05": [round(float(flB.min()), 1), round(float(flB.max()), 1)] if len(flB) else None},
  "topOffsets": best[:5],
  "note": "offset>0 means MV03_01[i] matches MV00_05[i+offset]"
}, indent=1))
