# Find the flower tile across ALL long-form movies (1 s steps, 64x36 template).
import av, os, json
import numpy as np
from PIL import Image
INSTALL = r"<GAME_INSTALL>\ebc8c781"
REF = r"<LOCAL_REFERENCE_IMAGE>"
ref = Image.open(REF).convert("L")
W, H = ref.size
tile = ref.crop((int(W * 0.16), int(H * 0.28), int(W * 0.47), int(H * 0.95))).resize((64, 36))
tmpl = np.asarray(tile, dtype=np.float32)
tmpl = (tmpl - tmpl.mean()) / (tmpl.std() + 1e-6)

hits = []
log = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "flower-scan.jsonl"), "w", encoding="utf-8")
for name in sorted(os.listdir(INSTALL)):
    if not name.endswith(".bin"): continue
    try:
        c = av.open(os.path.join(INSTALL, name))
        s = c.streams.video[0]
        if s.codec_context.width != 1920: c.close(); continue
        dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
        t = 0.0
        while t < dur - 0.3:
            c.seek(int(t * 1000000))
            for f in c.decode(video=0):
                if float(f.time or 0) >= t - 0.3:
                    g = np.asarray(Image.fromarray(f.to_ndarray(format="rgb24")).resize((64, 36)).convert("L"), dtype=np.float32)
                    g = (g - g.mean()) / (g.std() + 1e-6)
                    hits.append((round(float((g * tmpl).mean()), 3), name, round(float(f.time or 0), 2)))
                    break
            t += 1.0
        c.close()
        if hits:
            best = max(hits[-int(dur):] if int(dur) < len(hits) else hits, key=lambda h: h[0])
            log.write(json.dumps(best, ensure_ascii=False) + "\n"); log.flush()
    except Exception:
        pass
hits.sort(reverse=True)
print("scanned movies, top matches:")
for h in hits[:15]: print(h)
