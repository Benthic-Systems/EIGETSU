# Plain time-aligned side-by-side of 7246ccc0 (86.4 s) and MV00_05 (137.3 s), first 86.4 s.
import av, os
from PIL import Image, ImageDraw
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
W, H = 640, 360
out = av.open(os.path.join(OUT, "7246ccc0-vs-mv0005-sidebyside.webm"), "w", format="webm")
ost = out.add_stream("libvpx", rate=30)
ost.width, ost.height, ost.pix_fmt = 2 * W, H, "yuv420p"
ost.bit_rate = 1500000
cA = av.open(os.path.join(INSTALL, "7246ccc0.bin"))
cB = av.open(os.path.join(INSTALL, "11a14f85.bin"))
gA, gB = cA.decode(video=0), cB.decode(video=0)
fA, fB = next(gA, None), next(gB, None)
limit = 86.0
written = 0
while fA is not None and float(fA.time or 0) < limit:
    t = float(fA.time)
    while fB is not None and float(fB.time or 0) < t - 1e-3: fB = next(gB, None)
    left = Image.fromarray(fA.to_ndarray(format="rgb24")).resize((W, H))
    right = Image.fromarray(fB.to_ndarray(format="rgb24")).resize((W, H)) if fB is not None else Image.new("RGB", (W, H))
    canvas = Image.new("RGB", (2 * W, H)); canvas.paste(left, (0, 0)); canvas.paste(right, (W, 0))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, 260, 16], fill=(0, 0, 0)); draw.text((4, 2), "7246ccc0  " + ("%.2f" % t) + "s", fill=(255, 230, 120))
    draw.rectangle([W, 0, W + 260, 16], fill=(0, 0, 0)); draw.text((W + 4, 2), "MV00_05  " + ("%.2f" % float(fB.time if fB else 0)) + "s", fill=(255, 230, 120))
    for packet in ost.encode(av.VideoFrame.from_image(canvas)): out.mux(packet)
    written += 1
    fA = next(gA, None)
for packet in ost.encode(): out.mux(packet)
out.close(); cA.close(); cB.close()
print("frames", written, "seconds", round(written / 30, 1))
