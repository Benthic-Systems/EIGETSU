# Every long movie in the 85-145 s window, 12 frames each, excluding ones already inspected.
import av, json, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
seen = {"41fb24c9.bin", "42419a4e.bin", "727f4090.bin", "02bb6fe1.bin", "da606d6f.bin", "11a14f85.bin", "d9fdc8e8.bin", "721c9c09.bin"}
values = json.load(open(r"<RESEARCH_ROOT>\workstream-f\movie-values.json"))
rows = [r for r in values["rows"] if r["duration"] and 85 <= r["duration"] <= 145 and r["file"] not in seen]
print("movies in window:", [r["file"] for r in rows])
COLS = 12
tile_w, tile_h, label = 160, 90, 12
per = 12
for sheetIndex in range(0, len(rows), 4):
    chunk = rows[sheetIndex:sheetIndex + 4]
    sheet = Image.new("RGB", (COLS * (tile_w + 3), len(chunk) * per * 0 + len(chunk) * (tile_h + label + 3)), (24, 26, 36))
    draw = ImageDraw.Draw(sheet)
    for row, r in enumerate(chunk):
        name = r["file"]
        y = row * (tile_h + label + 3)
        draw.text((2, y), name + "  " + str(round(r["duration"], 1)) + "s" + ("  [" + r["mv"] + "]" if r.get("mv") else ""), fill=(255, 220, 120))
        c = av.open(os.path.join(INSTALL, name))
        s = c.streams.video[0]
        dur = float(s.duration * s.time_base) if s.duration else float(c.duration) / 1e6
        for k in range(COLS):
            t = dur * (k + 0.5) / COLS
            c.seek(int(t * 1000000))
            for f in c.decode(video=0):
                if float(f.time or 0) >= t - 0.5:
                    th = Image.fromarray(f.to_ndarray(format="rgb24")); th.thumbnail((tile_w, tile_h))
                    sheet.paste(th, (k * (tile_w + 3), y + label))
                    break
        c.close()
    sheet.save(os.path.join(OUT, "op-window-" + str(sheetIndex // 4) + ".png"))
print("sheets:", (len(rows) + 3) // 4)
