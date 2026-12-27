# Structural composition match: the animatic vs each finished MV00 movie.
import av, os, json
import numpy as np
INSTALL = r"<GAME_INSTALL>\ebc8c781"
mv = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
byName = {r["mv"]: r["file"] for r in mv["rows"] if r.get("mv")}
names = ["MV00_00", "MV00_01", "MV00_02", "MV00_04", "MV00_05", "MV00_06", "MV00_07", "MV00_08", "MV00_09"]

def sigs(fname, step=0.5, grid=(32, 18)):
    c = av.open(os.path.join(INSTALL, fname))
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    out = []
    t = 0.0
    while t < dur:
        c.seek(int(t * 1000000))
        img = None
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.3:
                img = f.to_ndarray(format="gray")
                break
        if img is not None:
            from PIL import Image
            g = np.asarray(Image.fromarray(img).resize(grid), dtype=np.float32)
            g = (g - g.mean()) / (g.std() + 1e-6)
            out.append(g)
        t += step
    c.close()
    return np.array(out)

base = sigs("41def5c7.bin")
print("animatic frames", len(base))
results = {}
for name in names:
    if name not in byName: continue
    cand = sigs(byName[name])
    n = min(len(base), len(cand))
    if n < 8: continue
    # Resample both to the same relative timeline, then correlate.
    idx_b = (np.linspace(0, len(base) - 1, 64)).astype(int)
    idx_c = (np.linspace(0, len(cand) - 1, 64)).astype(int)
    b = base[idx_b].reshape(64, -1)
    c = cand[idx_c].reshape(64, -1)
    per = [float(np.corrcoef(b[i], c[i])[0, 1]) for i in range(64)]
    # Best lag over +-8 relative steps.
    best = (float(np.mean(per)), 0)
    for lag in range(-8, 9):
        if lag == 0: continue
        pairs = [(i, i + lag) for i in range(64) if 0 <= i + lag < 64]
        v = float(np.mean([np.corrcoef(b[i], c[j])[0, 1] for i, j in pairs]))
        if v > best[0]: best = (v, lag)
    results[name] = {"meanCorr": round(float(np.mean(per)), 4), "bestLagCorr": round(best[0], 4), "lag": best[1], "frames": len(cand)}
print(json.dumps(dict(sorted(results.items(), key=lambda kv: -kv[1]["bestLagCorr"])), indent=1))
json.dump(results, open("animatic-match.json", "w"), indent=1)
