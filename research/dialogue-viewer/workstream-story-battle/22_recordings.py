# Identify the candidate recordings.
import av, os
from PIL import Image, ImageDraw
files = [r"<HOME>\Videos\first.mp4", r"<HOME>\Videos\second.mp4", r"<HOME>\Videos\Rewind\Clip0\repro-39be3942-6078-49a9-84b3-8efcc8c97e44.mp4"]
OUT = os.path.dirname(os.path.abspath(__file__))
COLS = 12
tile_w, tile_h, label = 160, 90, 13
sheet = Image.new("RGB", (COLS * (tile_w + 3), len(files) * (tile_h + label + 3)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for row, f in enumerate(files):
    c = av.open(f)
    s = c.streams.video[0]
    dur = float(c.duration) / 1e6
    y = row * (tile_h + label + 3)
    draw.text((2, y), os.path.basename(f) + "  " + str(round(dur, 1)) + "s", fill=(220, 220, 220))
    for k in range(COLS):
        t = dur * (k + 0.5) / COLS
        c.seek(int(t * 1000000))
        img = None
        for fr in c.decode(video=0):
            if float(fr.time or 0) >= t - 0.5:
                img = Image.fromarray(fr.to_ndarray(format="rgb24")); break
        if img is None: continue
        th = img.copy(); th.thumbnail((tile_w, tile_h))
        sheet.paste(th, (k * (tile_w + 3), y + label))
        draw.text((k * (tile_w + 3) + 2, y + label + tile_h - 10), str(round(t)), fill=(200, 200, 200))
    c.close()
sheet.save(os.path.join(OUT, "recordings-overview.png"))
print("saved", sheet.width, "x", sheet.height)
