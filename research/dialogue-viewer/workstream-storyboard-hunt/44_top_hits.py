# Top template hits at full resolution, next to the reference tile.
import av, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
REF = r"<LOCAL_REFERENCE_IMAGE>"
OUT = os.path.dirname(os.path.abspath(__file__))
ref = Image.open(REF).convert("RGB")
W, H = ref.size
tile_ref = ref.crop((int(W * 0.16), int(H * 0.28), int(W * 0.47), int(H * 0.95)))
targets = [("0a3b6f2a.bin", 22.72), ("0a579e2c.bin", 44.71), ("7263118e.bin", 88.72), ("41fb24c9.bin", 75.71), ("728d5811.bin", 91.72), ("d9fdc8e8.bin", 30.73)]
frames = [("reference tile", tile_ref)]
for name, t in targets:
    c = av.open(os.path.join(INSTALL, name))
    for f in c.decode(video=0):
        if float(f.time or 0) >= t:
            frames.append((name + " @" + str(t), Image.fromarray(f.to_ndarray(format="rgb24"))))
            break
    c.close()
tile_w, tile_h = 420, 236
cols = 2
rows = (len(frames) + cols - 1) // cols
sheet = Image.new("RGB", (cols * (tile_w + 4), rows * (tile_h + 14)), (24, 26, 36))
draw = ImageDraw.Draw(sheet)
for i, (label, img) in enumerate(frames):
    th = img.copy(); th.thumbnail((tile_w, tile_h))
    x = (i % cols) * (tile_w + 4); y = (i // cols) * (tile_h + 14)
    sheet.paste(th, (x, y))
    draw.text((x + 2, y + tile_h), label, fill=(230, 230, 230))
sheet.save(os.path.join(OUT, "flower-top-hits-fullres.png"))
print("saved", sheet.width, "x", sheet.height)
