# Pass 2: per-frame storyboard-likeness across all movies.
import av, json, os
import numpy as np
from PIL import Image, ImageDraw

INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

def frame_stats(arr):
    a = arr.astype(np.float32) / 255.0
    lum = float(a.mean())
    sat = float(np.mean(a.max(axis=2) - a.min(axis=2)))
    g = a.mean(axis=2)
    edges = float(np.abs(np.diff(g, axis=0)).mean() + np.abs(np.diff(g, axis=1)).mean())
    white = float((a.min(axis=2) > 0.85).mean())
    return {"lum": round(lum,3), "sat": round(sat,3), "edges": round(edges,4), "white": round(white,3),
            "score": round(white*2 + edges*10 + lum*0.5 - sat*3, 3)}

movies = sorted(n for n in os.listdir(INSTALL) if n.endswith(".bin"))
hits = []
for name in movies:
    try:
        c = av.open(os.path.join(INSTALL, name))
        s = c.streams.video[0]
        dur = float(s.duration * s.time_base) if s.duration else (float(c.duration)/1e6 if c.duration else 0.0)
        if dur <= 0: c.close(); continue
        n_samples = 6 if s.codec_context.width == 1920 else 2
        for k in range(n_samples):
            t = dur * (k + 0.5) / n_samples
            c.seek(int(t * 1000000))
            got = None
            for f in c.decode(video=0):
                if float(f.time or 0) >= t - 0.5: got = f; break
            if got is None: continue
            arr = got.to_ndarray(format="rgb24")
            st = frame_stats(arr)
            st.update({"file": name, "t": round(t,1), "w": s.codec_context.width})
            hits.append(st)
        c.close()
    except Exception as e:
        hits.append({"file": name, "error": str(e)[:60]})

ranked = sorted([h for h in hits if "score" in h], key=lambda h: -h["score"])
json.dump({"frames": len(hits), "ranked": ranked[:200]}, open(os.path.join(OUT, "frame-ranking.json"), "w"), indent=1)

# Detail sheet of the top frames at readable size.
top = ranked[:36]
tile_w, tile_h, label = 480, 300, 16
cols = 3
rows = (len(top) + cols - 1) // cols
sheet = Image.new("RGB", (cols*(tile_w+6), rows*(tile_h+label+6)), (24,26,36))
draw = ImageDraw.Draw(sheet)
for i, h in enumerate(top):
    c = av.open(os.path.join(INSTALL, h["file"]))
    c.seek(int(h["t"] * 1000000))
    img = None
    for f in c.decode(video=0):
        if float(f.time or 0) >= h["t"] - 0.5:
            img = Image.fromarray(f.to_ndarray(format="rgb24")); break
    c.close()
    if img is None: continue
    img.thumbnail((tile_w, tile_h))
    x = (i % cols) * (tile_w + 6); y = (i // cols) * (tile_h + label + 6)
    sheet.paste(img, (x, y))
    draw.text((x+2, y+tile_h+2), h["file"] + " @" + str(h["t"]) + "s sc=" + str(h["score"]), fill=(230,230,230))
sheet.save(os.path.join(OUT, "top-frames.png"))
print(json.dumps({"frames": len(hits), "top12": [(h["file"], h["t"], h["score"]) for h in ranked[:12]], "distinctMoviesInTop36": len(sorted(set(h["file"] for h in top)))}, indent=1))
