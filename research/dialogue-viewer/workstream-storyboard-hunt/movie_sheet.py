# Bounded storyboard hunt: sample frames from the 1080p long-form movies.
# Read-only on the install; derived contact sheets stay in this folder.
import av, json, os, re
import numpy as np
from PIL import Image, ImageDraw

INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))

movies = []
for name in sorted(os.listdir(INSTALL)):
    if not name.endswith(".bin"):
        continue
    try:
        c = av.open(os.path.join(INSTALL, name))
        s = c.streams.video[0]
        w, h = s.codec_context.width, s.codec_context.height
        dur = float(s.duration * s.time_base) if s.duration else (float(c.duration) / 1e6 if c.duration else 0.0)
        c.close()
    except Exception:
        continue
    movies.append({"file": name, "w": w, "h": h, "duration": round(dur, 2)})

long = [m for m in movies if m["w"] == 1920]
stats = []
frames = {}
for m in long:
    path = os.path.join(INSTALL, m["file"])
    try:
        c = av.open(path)
        s = c.streams.video[0]
        samples = []
        for frac in (0.25, 0.5, 0.75):
            t = max(0.0, m["duration"] * frac)
            c.seek(int(t * 1000000))
            got = None
            for f in c.decode(video=0):
                if float(f.time or 0) >= t - 0.5:
                    got = f
                    break
            if got is None:
                continue
            arr = got.to_ndarray(format="rgb24")
            samples.append(arr)
        c.close()
        if not samples:
            continue
        mid = samples[len(samples) // 2]
        img = Image.fromarray(mid)
        small = img.resize((256, round(256 * img.height / img.width)))
        frames[m["file"]] = small
        arrs = [a.astype(np.float32) / 255.0 for a in samples]
        lum = float(np.mean([a.mean() for a in arrs]))
        sat = float(np.mean([np.mean(a.max(axis=2) - a.min(axis=2)) for a in arrs]))
        gray = np.mean([np.abs(np.diff(a.mean(axis=2), axis=0)).mean() + np.abs(np.diff(a.mean(axis=2), axis=1)).mean() for a in arrs])
        white = float(np.mean([(a.min(axis=2) > 0.85).mean() for a in arrs]))
        stats.append({"file": m["file"], "duration": m["duration"], "lum": round(lum, 3), "sat": round(sat, 3), "edges": round(float(gray), 4), "white": round(white, 3)})
    except Exception as e:
        stats.append({"file": m["file"], "error": str(e)[:80]})

# Storyboard-likeness: bright paper, low saturation, line detail.
for s in stats:
    if "error" not in s:
        s["score"] = round((s["lum"] * 0.5 + s["white"] * 1.0 + s["edges"] * 8.0) - s["sat"] * 2.0, 3)
ranked = sorted([s for s in stats if "score" in s], key=lambda s: -s["score"])

# Overview sheet: one middle frame per movie, in ranked order, labelled.
tile_w, tile_h, label = 256, 160, 14
cols = 6
rows = (len(ranked) + cols - 1) // cols
sheet = Image.new("RGB", (cols * (tile_w + 4), rows * (tile_h + label + 4)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for i, s in enumerate(ranked):
    img = frames.get(s["file"])
    if img is None:
        continue
    x = (i % cols) * (tile_w + 4)
    y = (i // cols) * (tile_h + label + 4)
    sheet.paste(img, (x, y))
    draw.text((x + 2, y + tile_h), s["file"] + " " + str(int(s["duration"])) + "s sc=" + str(s["score"]), fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "movies-1080p-overview.png"))
json.dump({"movies": len(movies), "longForm": len(long), "stats": stats, "ranked": [s["file"] for s in ranked]}, open(os.path.join(OUT, "movie-stats.json"), "w"), indent=1)
print(json.dumps({"totalMovies": len(movies), "longForm": len(long), "sheet": "movies-1080p-overview.png", "top10": [(s["file"], s["duration"], s["score"]) for s in ranked[:10]], "bottom5": [(s["file"], s["score"]) for s in ranked[-5:]]}, indent=1))
