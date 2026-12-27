# Verified movie contact sheets: every tile is drawn immediately after its own file's decode,
# and the index records the actual frame timestamp next to the requested one.
import av, json, os, sys, time
from PIL import Image, ImageDraw

INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
LIMIT = int(sys.argv[1]) if len(sys.argv) > 1 else 0
K = 6

inventory = json.load(open(os.path.join(OUT, "movie-inventory.json")))
rows = [r for r in inventory if "error" not in r]
if LIMIT: rows = rows[:LIMIT]

mv = {}
vals_path = r"<RESEARCH_ROOT>\workstream-f\movie-values.json"
if os.path.exists(vals_path):
    for r in json.load(open(vals_path))["rows"]:
        if r.get("mv"): mv[r["file"]] = r["mv"]

CLASSES = {(1920, 1080): {"tileW": 240, "perSheet": 10}, (480, 270): {"tileW": 160, "perSheet": 16}}
DEFAULT_CLASS = {"tileW": 160, "perSheet": 16}

def thumb(arr, tw, th):
    # arr is a fresh ndarray from this frame; resize immediately and drop the reference.
    return Image.fromarray(arr).resize((tw, th), Image.LANCZOS)

def sample(path, duration, tw, th):
    c = av.open(path)
    times = [duration * (k + 0.5) / K for k in range(K)]
    got = []
    if duration <= 8.0:
        # short movie: decode once, keep only small thumbnails with their timestamps
        small = []
        for f in c.decode(video=0):
            small.append((float(f.time or 0), thumb(f.to_ndarray(format="rgb24"), tw, th).copy()))
        for wt in times:
            if not small: break
            t, im = min(small, key=lambda x: abs(x[0] - wt))
            got.append({"requested": round(wt, 2), "actual": round(t, 2), "img": im})
    else:
        for wt in times:
            c.seek(int(wt * 1000000))
            for f in c.decode(video=0):
                t = float(f.time or 0)
                if t >= wt - 0.5:
                    got.append({"requested": round(wt, 2), "actual": round(t, 2), "img": thumb(f.to_ndarray(format="rgb24"), tw, th)})
                    break
    c.close()
    return got

by_class = {}
for r in rows:
    by_class.setdefault((r["w"], r["h"]), []).append(r)

index = []
started = time.time()
for (w, h), group in sorted(by_class.items(), key=lambda kv: -kv[0][0]):
    cls = CLASSES.get((w, h), DEFAULT_CLASS)
    tw = cls["tileW"]; th = round(tw * h / w)
    per = cls["perSheet"]
    labelh, tsh, pad = 14, 11, 4
    rowH = labelh + th + tsh + pad
    W = K * (tw + pad) + pad
    for page in range(0, len(group), per):
        chunk = group[page:page + per]
        H = len(chunk) * rowH + pad
        sheet = Image.new("RGB", (W, H), (22, 24, 32))
        draw = ImageDraw.Draw(sheet)
        entries = []
        for ri, r in enumerate(chunk):
            y = pad + ri * rowH
            label = r["file"] + ("  " + mv[r["file"]] if r["file"] in mv else "  [unregistered]") + "  " + str(w) + "x" + str(h) + "  " + str(r["duration"]) + "s"
            draw.text((pad, y), label, fill=(255, 220, 120))
            tiles = sample(os.path.join(INSTALL, r["file"]), r["duration"], tw, th)
            tileEntries = []
            for k, t in enumerate(tiles):
                x = pad + k * (tw + pad)
                sheet.paste(t["img"], (x, y + labelh))
                draw.text((x + 1, y + labelh + th), str(t["actual"]), fill=(190, 190, 190))
                tileEntries.append({"x": x, "y": y + labelh, "w": tw, "h": th, "requested": t["requested"], "actual": t["actual"]})
            entries.append({"file": r["file"], "mv": mv.get(r["file"]), "w": w, "h": h, "duration": r["duration"], "tiles": tileEntries})
        name = "movies-verified-" + str(w) + "x" + str(h) + "-" + str(page // per).zfill(2) + ".png"
        sheet.save(os.path.join(OUT, name))
        index.append({"sheet": name, "class": str(w) + "x" + str(h), "rows": entries})
        print(name, len(entries), "movies", round(time.time() - started, 1), "s", flush=True)

if not LIMIT:
    json.dump(index, open(os.path.join(OUT, "movies-verified-index.json"), "w"), indent=1)
print("done", len(index), "sheets", round(time.time() - started, 1), "s")
