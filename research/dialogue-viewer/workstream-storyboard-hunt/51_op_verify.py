# OP verification: 02bb6fe1 flower match + text frames; 8d817759 check.
import av, os, json
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
REF = r"<LOCAL_REFERENCE_IMAGE>"
ref = Image.open(REF).convert("L")
W, H = ref.size
tmpl = np.asarray(ref.crop((int(W * 0.16), int(H * 0.28), int(W * 0.47), int(H * 0.95))).resize((64, 36)), dtype=np.float32)
tmpl = (tmpl - tmpl.mean()) / (tmpl.std() + 1e-6)

def analyze(name):
    c = av.open(os.path.join(INSTALL, name))
    s = c.streams.video[0]
    dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
    best = []
    textFrames = []
    samples = []
    t = 0.0
    while t < dur - 0.3:
        c.seek(int(t * 1000000))
        for f in c.decode(video=0):
            if float(f.time or 0) >= t - 0.3:
                img = Image.fromarray(f.to_ndarray(format="rgb24"))
                at = float(f.time or 0)
                g = np.asarray(img.resize((64, 36)).convert("L"), dtype=np.float32)
                gn = (g - g.mean()) / (g.std() + 1e-6)
                best.append((round(float((gn * tmpl).mean()), 3), round(at, 2)))
                a = np.asarray(img.resize((96, 54)), dtype=np.float32) / 255.0
                dark = a.mean() < 0.35
                bright = (a.min(axis=2) > 0.8).mean()
                if dark and bright > 0.008: textFrames.append(round(at, 2))
                samples.append((at, img))
                break
        t += 0.5
    c.close()
    best.sort(reverse=True)
    return {"duration": round(dur, 2), "topFlower": best[:5], "textFrameTimes": textFrames[:20], "textFrameCount": len(textFrames)}

print(json.dumps({"02bb6fe1": analyze("02bb6fe1.bin"), "8d817759": analyze("8d817759.bin")}, indent=1))
