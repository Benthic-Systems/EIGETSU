import av, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
def sig(name):
    c = av.open(os.path.join(INSTALL, name)); s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    out = []
    for k in range(12):
        t = dur * (k + 0.5) / 12
        c.seek(int(t * 1000000))
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.5:
                g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((32, 18)).convert("L"), dtype=np.float32)
                g = (g - g.mean()) / (g.std() + 1e-6)
                out.append(g.reshape(-1)); break
    c.close()
    return np.array(out)
for a, b in [("0a6f66c6.bin", "727f4090.bin"), ("4bc4dcb5.bin", "ba5a8985.bin"), ("0a81cee3.bin", "0a81ce3b.bin")]:
    sa, sb = sig(a), sig(b)
    if len(sa) != len(sb):
        print(a, b, "incomplete", len(sa), len(sb)); continue
    corr = float(np.mean([np.dot(sa[k], sb[k]) / 576 for k in range(len(sa))]))
    print(a, b, round(corr, 4))
