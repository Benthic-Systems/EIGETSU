# Match the project owner's recovered reference against 41def5c7 (opening storyboard candidate).
import av, os
import numpy as np
from PIL import Image, ImageDraw

INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
REF = r"<LOCAL_REFERENCE_IMAGE>"
TARGET = "41def5c7.bin"

def sig(img, w=32, h=18):
    g = img.convert("L").resize((w, h))
    return np.asarray(g, dtype=np.float32)

ref = sig(Image.open(REF))
c = av.open(os.path.join(INSTALL, TARGET))
s = c.streams.video[0]
frames = []
best = []
n = 0
for f in c.decode(video=0):
    n += 1
    if n % 15: continue
    img = Image.fromarray(f.to_ndarray(format="rgb24"))
    d = float(np.abs(sig(img) - ref).mean())
    best.append((d, float(f.time or 0)))
    frames.append((float(f.time or 0), img))
c.close()
best.sort()
top = best[:5]

# Full sheet: 64 evenly spaced frames with timestamps.
step = max(1, len(frames) // 64)
sel = frames[::step][:64]
tile_w, tile_h, label = 240, 135, 13
cols = 8
rows = (len(sel) + cols - 1) // cols
sheet = Image.new("RGB", (cols*(tile_w+4), rows*(tile_h+label+4)), (24,26,36))
draw = ImageDraw.Draw(sheet)
for i, (t, img) in enumerate(sel):
    th = img.copy(); th.thumbnail((tile_w, tile_h))
    x = (i % cols)*(tile_w+4); y = (i // cols)*(tile_h+label+4)
    sheet.paste(th, (x, y))
    draw.text((x+2, y+tile_h), str(round(t,1)) + "s", fill=(230,230,230))
sheet.save(os.path.join(OUT, "opening-storyboard-sheet.png"))

# Save the best-matching frames at full size.
for rank, (d, t) in enumerate(top):
    img = min(frames, key=lambda fr: abs(fr[0]-t))[1]
    img.save(os.path.join(OUT, "opening-match-" + str(rank) + "-" + str(round(t,1)) + "s.png"))
print("frames sampled:", len(frames), "top matches (distance, time):", [(round(d,2), round(t,1)) for d, t in top])
