# Classify the movie inventory for the animated opening theme.
# Note on audio: only 41def5c7 carries an audio track at all (Verified, workstream survey),
# so the OP music must play from the BGM banks - movie-audio classification is negative by design.
import av, os
import numpy as np
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

rows = []
for name in sorted(os.listdir(INSTALL)):
    if not name.endswith(".bin"): continue
    try:
        c = av.open(os.path.join(INSTALL, name))
        s = c.streams.video[0]
        if s.codec_context.width != 1920: c.close(); continue
        dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
        imgs = []; sigs = []
        for k in range(8):
            t = dur * (k + 0.5) / 8
            c.seek(int(t * 1000000))
            for f in c.decode(video=0):
                if float(f.time or 0) >= t - 0.5:
                    imgs.append(Image.fromarray(f.to_ndarray(format="rgb24"))); break
        c.close()
        a = [np.asarray(i.resize((64, 36)), dtype=np.float32) / 255.0 for i in imgs]
        lum = [float(x.mean()) for x in a]
        sat = [float((x.max(axis=2) - x.min(axis=2)).mean()) for x in a]
        white = [float((x.min(axis=2) > 0.85).mean()) for x in a]
        textish = [w if l < 0.35 else 0.0 for w, l in zip(white, lum)]
        diffs = [float(np.abs(a[i] - a[i + 1]).mean()) for i in range(len(a) - 1)]
        rows.append({"file": name, "duration": round(dur, 1), "lum": round(np.mean(lum), 3), "sat": round(np.mean(sat), 3),
                     "text": round(max(textish), 3), "shotRate": round(np.mean(diffs), 3),
                     "score": round(max(textish) * 2 + np.mean(diffs) * 2 + np.mean(sat) * 0.5, 3), "imgs": imgs})
    except Exception:
        pass

rows.sort(key=lambda r: -r["score"])
top = rows[:12]
tile_w, tile_h, label = 240, 135, 12
cols = 8
sheet = Image.new("RGB", (cols * (tile_w + 3), len(top) * (tile_h + label + 3)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, r in enumerate(top):
    y = row * (tile_h + label + 3)
    draw.text((2, y), r["file"] + "  " + str(r["duration"]) + "s sc=" + str(r["score"]), fill=(220, 220, 220))
    for k, img in enumerate(r["imgs"]):
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        sheet.paste(th, (k * (tile_w + 3), y + label))
sheet.save(os.path.join(OUT, "opening-candidates.png"))
print([(r["file"], r["duration"], r["score"], r["text"]) for r in top])
