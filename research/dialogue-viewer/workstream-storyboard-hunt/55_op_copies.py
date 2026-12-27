# Are there more copies of the OP? Compare every 100-135 s movie against 02bb6fe1.
import av, json, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
values = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
targets = [r for r in values["rows"] if r["duration"] and 100 <= r["duration"] <= 135]

def sigs(name, n=8):
    c = av.open(os.path.join(INSTALL, name))
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    out = []
    for k in range(n):
        t = dur * (k + 0.5) / n
        c.seek(int(t * 1000000))
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((32, 18)).convert("L"), dtype=np.float32)
                g = (g - g.mean()) / (g.std() + 1e-6)
                out.append(g.reshape(-1))
                break
    c.close()
    return out

ref = sigs("02bb6fe1.bin")
res = []
for r in targets:
    try:
        s = sigs(r["file"])
        vals = []
        for i in range(min(len(ref), len(s))):
            if ref[i].std() < 1e-3 or s[i].std() < 1e-3: continue
            vals.append(float(np.dot(ref[i], s[i]) / (np.linalg.norm(ref[i]) * np.linalg.norm(s[i]) + 1e-9)))
        res.append((round(float(np.mean(vals)), 3) if vals else 0.0, r["file"], round(r["duration"], 1), r.get("mv")))
    except Exception as e:
        res.append((0.0, r["file"], r["duration"], "ERR:" + str(e)[:70]))
res.sort(reverse=True)
print("movies in 100-135 s:", len(targets))
for x in res[:10]: print(x)
