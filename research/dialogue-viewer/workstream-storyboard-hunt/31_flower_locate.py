# Locate the pink-flower sequence: scan every long-form movie near 86 s and 137 s.
import av, os
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"

def pink_score(img):
    a = np.asarray(img.resize((128, 72)), dtype=np.float32)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    white = ((r > 200) & (g > 200) & (b > 200)).mean()
    pink = ((r > 150) & (g > 40) & (g < 190) & (b > 90) & (b < 210) & (r > g + 30)).mean()
    return float(white * 1.0 + pink * 3.0)

hits = []
for name in sorted(os.listdir(INSTALL)):
    if not name.endswith('.bin'): continue
    try:
        c = av.open(os.path.join(INSTALL, name))
        s = c.streams.video[0]
        if s.codec_context.width != 1920: c.close(); continue
        dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
        for t in (86.0, 137.0):
            if t >= dur - 0.5: continue
            c.seek(int(t * 1000000))
            for f in c.decode(video=0):
                if float(f.time or 0) >= t - 0.5:
                    sc = pink_score(Image.fromarray(f.to_ndarray(format='rgb24')))
                    hits.append((round(sc, 3), name, t))
                    break
        c.close()
    except Exception as e:
        pass
hits.sort(reverse=True)
print('top pink-flower candidates:')
for h in hits[:10]: print(h)
